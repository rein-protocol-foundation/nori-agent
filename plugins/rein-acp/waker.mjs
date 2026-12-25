// Wakes an owner session so its next model turn reconciles continuation state.
// The host path is chosen by feature detection on every call, never by version:
// - OpenClaw 2026.9.5: enqueueSystemEvent + requestHeartbeat (source background-task).
// - Later OpenClaw (requestHeartbeat removed upstream): enqueueSessionEvent, which
//   admits the follow-up through the session's normal queue.

// A 2026.9.5 heartbeat wake starts an internal_system turn with source background-task.
export const isHeartbeatWake = ctx => ctx?.inputProvenance?.kind === 'internal_system' && ctx.inputProvenance.sourceTool === 'background-task';
// Later OpenClaw marks every plugin session event (including Slack button clicks and modals)
// as source plugin. Such a turn is this Waker's wake only if it consumes a wake issued here.
export const WAKE_TTL_MS = 5 * 60_000;
// A run's verdict outlives the pending-wake TTL so every hook and every retried attempt of that
// run (same runId; agent_end fires per attempt) gets the same answer. Run ids are unique, so
// this only bounds memory.
export const VERDICT_TTL_MS = 3_600_000;

const settleQuietly = (value, onError) => {
  if (value && typeof value.then === 'function') value.then(undefined, onError);
};

export function createWaker(system, { logger, clock = Date.now } = {}) {
  // Session-event wakes issued and not yet consumed, by session; and each run's verdict, so
  // every hook of one turn agrees and a wake is consumed exactly once.
  const pending = new Map(), verdicts = new Map();
  const prune = now => {
    for (const [sessionKey, records] of pending) {
      const live = records.filter(record => now - record.at < WAKE_TTL_MS);
      if (live.length) pending.set(sessionKey, live); else pending.delete(sessionKey);
    }
    for (const [runId, verdict] of verdicts) if (now - verdict.at >= VERDICT_TTL_MS) verdicts.delete(runId);
  };
  // Remove one specific pending wake (by identity), e.g. when the host refused it.
  const release = (sessionKey, record) => {
    const records = pending.get(sessionKey);
    const index = records?.indexOf(record) ?? -1;
    if (index < 0) return;
    records.splice(index, 1);
    if (!records.length) pending.delete(sessionKey);
  };
  return {
    /** True for a turn this Waker started: a heartbeat wake, or a plugin turn that consumes a pending wake. */
    admits(ctx) {
      if (isHeartbeatWake(ctx)) return true;
      const provenance = ctx?.inputProvenance;
      if (provenance?.kind !== 'internal_system' || provenance.sourceTool !== 'plugin' ||
          typeof ctx.sessionKey !== 'string' || typeof ctx.runId !== 'string' || !ctx.runId) return false;
      const now = clock();
      prune(now);
      const known = verdicts.get(ctx.runId);
      if (known) return known.sessionKey === ctx.sessionKey && known.admitted;
      const records = pending.get(ctx.sessionKey), admitted = !!records?.length;
      const wake = admitted ? records.shift() : undefined;
      if (admitted && !records.length) pending.delete(ctx.sessionKey);
      verdicts.set(ctx.runId, { sessionKey: ctx.sessionKey, admitted, at: now, wake });
      return admitted;
    },
    /** The wake a plugin turn consumed in admits(): its contextKey and Flow ids, or undefined. */
    wakeOf(runId) {
      const wake = verdicts.get(runId)?.wake;
      return wake && { contextKey: wake.contextKey, flowIds: [...wake.flowIds] };
    },
    /**
     * Withdraw pending session-event wakes that no longer have work: same session, same contextKey,
     * naming flowId. A wake the host still holds is cancelled through its receipt and released; one
     * that already started a turn cannot be withdrawn (receipt.cancel() returns false) and stays
     * claimable, so that turn is still recognised and the caller rechecks it when it runs.
     * Returns how many were withdrawn.
     */
    cancelWakes({ sessionKey, contextKey, flowId }) {
      let withdrawn = 0;
      for (const record of [...(pending.get(sessionKey) ?? [])]) {
        if (record.contextKey !== contextKey || !record.flowIds.includes(flowId) || typeof record.receipt?.cancel !== 'function') continue;
        let cancelled = false;
        try { cancelled = record.receipt.cancel() === true; } catch { cancelled = false; }
        if (cancelled) { record.withdrawn = true; release(sessionKey, record); withdrawn++; }
      }
      return withdrawn;
    },
    /** Which host path the next wake() would use. */
    mode: () => typeof system?.requestHeartbeat === 'function' ? 'heartbeat'
      : typeof system?.enqueueSessionEvent === 'function' ? 'session_event' : 'none',
    wake({ agentId, sessionKey, contextKey, deliveryContext, message, flowIds = [], onFailure }) {
      if (typeof system?.requestHeartbeat !== 'function' && typeof system?.enqueueSessionEvent === 'function') {
        // A synchronous refusal throws to the caller, as the heartbeat path does. Admission and
        // the woken turn's outcome resolve later; a refusal or failure there is logged once.
        const now = clock();
        prune(now);
        const record = { at: now, contextKey, flowIds: [...flowIds] };
        pending.set(sessionKey, [...(pending.get(sessionKey) ?? []), record]);
        let receipt;
        try { receipt = system.enqueueSessionEvent(message, { agentId, sessionKey, contextKey, deliveryContext }); }
        catch (error) { release(sessionKey, record); throw error; }
        record.receipt = receipt;
        let reported = false;
        const failed = reason => {
          // A wake we withdrew ourselves settles as cancelled; that is not a failure.
          if (reported || record.withdrawn) return;
          reported = true;
          if (onFailure) return onFailure(); // The durable reviewer logs only a fixed cause.
          logger?.warn?.(`Continuation wake ${contextKey} for ${sessionKey} did not complete: ${reason?.message ?? reason}`);
        };
        // A wake the host refused, or that never started a turn, must not stay claimable
        // by some other plugin-provenance turn (for example a Slack button click).
        const refused = reason => { release(sessionKey, record); failed(reason); };
        settleQuietly(receipt?.accepted?.then?.(result => { if (result?.ok === false) refused(result.error ?? 'not admitted'); }), refused);
        settleQuietly(receipt?.settled?.then?.(outcome => {
          if (outcome?.executionStarted === false) release(sessionKey, record);
          if (outcome?.status && outcome.status !== 'completed') failed(outcome.error ?? outcome.status);
        }), refused);
        return receipt;
      }
      system.enqueueSystemEvent(message, { sessionKey, agentId, contextKey, deliveryContext });
      system.requestHeartbeat({ source: 'background-task', intent: 'immediate', reason: contextKey, agentId, sessionKey });
    },
  };
}
