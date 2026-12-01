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
// A turn's verdict lives for the whole run (dropped at agent_end); this cap only bounds memory.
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
      if (admitted) { records.shift(); if (!records.length) pending.delete(ctx.sessionKey); }
      verdicts.set(ctx.runId, { sessionKey: ctx.sessionKey, admitted, at: now });
      return admitted;
    },
    /** Forget a finished run's verdict (agent_end). */
    endRun(ctx) { if (typeof ctx?.runId === 'string') verdicts.delete(ctx.runId); },
    /** Which host path the next wake() would use. */
    mode: () => typeof system?.requestHeartbeat === 'function' ? 'heartbeat'
      : typeof system?.enqueueSessionEvent === 'function' ? 'session_event' : 'none',
    wake({ agentId, sessionKey, contextKey, deliveryContext, message }) {
      if (typeof system?.requestHeartbeat !== 'function' && typeof system?.enqueueSessionEvent === 'function') {
        // A synchronous refusal throws to the caller, as the heartbeat path does. Admission and
        // the woken turn's outcome resolve later; a refusal or failure there is logged once.
        const now = clock();
        prune(now);
        const record = { at: now };
        pending.set(sessionKey, [...(pending.get(sessionKey) ?? []), record]);
        let receipt;
        try { receipt = system.enqueueSessionEvent(message, { agentId, sessionKey, contextKey, deliveryContext }); }
        catch (error) { release(sessionKey, record); throw error; }
        let reported = false;
        const failed = reason => {
          if (reported) return;
          reported = true;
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
