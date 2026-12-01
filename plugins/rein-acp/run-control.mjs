// Native run status and control for continuation and rein_task.
//
// Interface:
//   backend                                'tasks' or 'native'
//   forOwner(sessionKey, agentId)          { resolve(token), cancel({ taskId, cfg }) } for one owner session
//   fromToolContext(ctx)                   { resolve(token), get(taskId), cancel({ taskId, cfg }) } for a tool call
//   waitForRun({ runId, timeoutMs })       native agent.wait snapshot
//   recordSpawn(event, ctx)                'native' only: ledger an accepted sessions_spawn receipt
//   observeLifecycle(fact)                 'native' only: record a settled lifecycle fact for a ledgered run
//
// Tokens are a task id, run id or child session key. Results are native task
// records; callers still check owner, scope, run and child identity themselves.

/** OpenClaw 2026.9.5 `api.runtime.tasks` backend. */
export function createTaskRunControl({ tasks, subagent }) {
  // Resolve host bindings per call so a binding is never reused across owners.
  const ownerRuns = (sessionKey, agentId) => tasks.async.runs.bindSession({ sessionKey, agentId });
  return {
    backend: 'tasks',
    forOwner: (sessionKey, agentId) => ({
      resolve: token => ownerRuns(sessionKey, agentId).resolve(token),
      cancel: args => tasks.runs.bindSession({ sessionKey, agentId }).cancel(args),
    }),
    fromToolContext(ctx) {
      const runs = tasks.async.runs.fromToolContext(ctx);
      return { resolve: token => runs.resolve(token), get: taskId => runs.get(taskId),
        cancel: args => tasks.runs.fromToolContext(ctx).cancel(args) };
    },
    waitForRun: args => subagent.waitForRun(args),
  };
}

// Without native Tasks (OpenClaw v2026.11.5 removed `api.runtime.tasks`) a plugin can no longer
// cancel a run. The model cancels with the native subagents tool instead (openclaw/openclaw#209813
// asks for a plugin cancel API).
export const MODEL_CANCEL_REQUIRED = 'model_cancel_required';
export const modelCancelInstruction = runId =>
  `Call the native subagents tool with action="cancel" and runId=${JSON.stringify(runId)}.`;

// How long after a run's end its agent.wait snapshot is still read for evidence (11.13 holds an
// error result for a 15 s retry grace, then keeps the snapshot for a while).
export const EVIDENCE_WINDOW_MS = 10 * 60_000;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
// Non-success stop reasons that upstream classifies as cancellation (aborted, rpc, stop, restart, superseded).
const CANCEL_STOP_REASONS = new Set(['aborted', 'rpc', 'stop', 'restart', 'superseded', 'cancelled', 'killed']);

/**
 * Terminal status from an agent.wait snapshot, or undefined while there is no terminal evidence.
 * A wait timeout or pending run has no endedAt; yielded, pending-error and transport failures never count.
 */
export function terminalFromWait(wait, runId) {
  if (!wait || !Number.isFinite(wait.endedAt) || wait.yielded || wait.pendingError || wait.retryableTransportError ||
      (wait.runId != null && wait.runId !== runId)) return;
  let status, terminalOutcome;
  // A restart abort is cancellation whatever the status says, as upstream classifies it.
  if (wait.stopReason === 'restart') status = 'cancelled';
  else if (wait.status === 'ok') status = wait.livenessState === 'abandoned' ? 'failed' : 'succeeded';
  else if (wait.status === 'timeout') status = 'timed_out';
  else if (wait.status !== 'error') return;
  else if (CANCEL_STOP_REASONS.has(wait.stopReason)) status = 'cancelled';
  // A clean exit with a blocked deliverable, as the 2026.9.5 task record reported it.
  else if (wait.livenessState === 'blocked') { status = 'succeeded'; terminalOutcome = 'blocked'; }
  else status = 'failed';
  const reply = wait.terminalReply;
  return { status, endedAt: wait.endedAt, terminalOutcome,
    terminalSummary: reply?.disposition === 'visible' && typeof reply.text === 'string' ? reply.text.slice(0, 4000) : undefined,
    error: typeof wait.error === 'string' ? wait.error.slice(0, 1000) : undefined };
}

/** Terminal status from a settled lifecycle fact as continuation captures it (outcome already validated). */
const terminalFromLifecycle = fact => {
  if (!['succeeded', 'failed', 'cancelled', 'timed_out', 'blocked'].includes(fact?.outcome) || !Number.isFinite(fact.endedAt)) return;
  return fact.outcome === 'blocked' ? { status: 'succeeded', terminalOutcome: 'blocked', endedAt: fact.endedAt }
    : { status: fact.outcome, endedAt: fact.endedAt };
};

/**
 * Backend for OpenClaw without `api.runtime.tasks`. Run records come from a durable spawn ledger
 * (accepted sessions_spawn receipts) plus run state from agent.wait and settled lifecycle facts.
 * A terminal observation is saved once, so it survives restart and later observations cannot change it.
 * @param ledger { record(entry), find(ownerKey, token, ownerAgentId), get(runId), settle({ runId, ownerKey?, childSessionKey?, ...terminal }) }
 */
export function createNativeRunControl({ ledger, subagent, clock = Date.now, logger, statusWaitMs = 0 }) {
  // A lifecycle fact can arrive before after_tool_call ledgers its receipt.
  const early = new Map();
  const record = row => row && Object.fromEntries(Object.entries({
    id: row.runId, runId: row.runId, childSessionKey: row.childSessionKey, ownerKey: row.ownerKey, scope: 'session',
    runtime: row.runtime, agentId: row.agentId, title: row.title, status: row.status ?? 'running',
    // The ledger time is when the receipt was recorded, not the run's start. A run can end before
    // that, so the time is not reported as a start once it postdates the end.
    startedAt: Number.isFinite(row.endedAt) && row.startedAt > row.endedAt ? undefined : row.startedAt,
    endedAt: row.endedAt, terminalOutcome: row.terminalOutcome,
    // Backfilled reply text is not part of any settlement key; backfilled error text stays in
    // evidenceError because continuation's settlement key hashes the verdict's own error.
    terminalSummary: row.terminalSummary ?? row.evidenceSummary, error: row.error, evidenceError: row.evidenceError,
  }).filter(([, value]) => value !== undefined));
  const waitForRun = args => subagent.waitForRun(args);
  async function lookup(ownerKey, ownerAgentId, token) {
    if (!text(ownerKey, 1024) || !text(token, 1024)) return;
    let row = await ledger.find(ownerKey, token, ownerAgentId);
    if (!row) return;
    // waitMissing: agent.wait threw or returned nothing (no run record, or unavailable). It is
    // never terminal evidence; continuation uses it only to end a stop that can no longer settle.
    let waitMissing = false;
    if (!row.status) {
      let wait;
      try { wait = await waitForRun({ runId: row.runId, timeoutMs: statusWaitMs }); } catch { /* unavailable is not terminal */ }
      waitMissing = !wait || typeof wait !== 'object';
      const terminal = terminalFromWait(wait, row.runId);
      if (terminal) row = (await ledger.settle({ runId: row.runId, ownerKey, ...terminal })) ?? row;
    } else if (!row.evidenceChecked && row.terminalSummary === undefined && row.evidenceSummary === undefined &&
        row.error === undefined && row.evidenceError === undefined && ledger.evidence) {
      // Settled from a lifecycle fact, which carries no reply or error text. Read agent.wait for
      // that evidence; the saved verdict stays as it is. Evidence is taken only from a terminal
      // snapshot that agrees with the verdict. 11.13 holds an error result for a short retry grace
      // and answers an expired run like a running one (status timeout), so the attempt ends by
      // time, not by response; a thrown wait is retried on a later lookup.
      let wait, threw = false;
      try { wait = await waitForRun({ runId: row.runId, timeoutMs: statusWaitMs }); } catch { threw = true; }
      const terminal = threw ? undefined : terminalFromWait(wait, row.runId);
      const expired = Number.isFinite(row.endedAt) && clock() - row.endedAt > EVIDENCE_WINDOW_MS;
      if (terminal || (expired && !threw)) {
        const agrees = terminal && terminal.status === row.status && terminal.terminalOutcome === row.terminalOutcome;
        try {
          row = (await ledger.evidence({ runId: row.runId, ownerKey, checked: !!terminal || expired,
            terminalSummary: agrees ? terminal.terminalSummary : undefined, error: agrees ? terminal.error : undefined })) ?? row;
        } catch (error) { logger?.warn?.(`Spawn ledger did not save evidence for run ${row.runId}: ${error.message}`); }
      }
    }
    const result = record(row);
    if (waitMissing && !row.status) result.waitMissing = true;
    return result;
  }
  // Never throws: the caller keeps the Flow in cancellation_pending and the model cancels natively.
  const cancel = async ({ taskId } = {}) => ({ found: typeof taskId === 'string', cancelled: false, reason: MODEL_CANCEL_REQUIRED,
    runId: taskId, instruction: modelCancelInstruction(taskId) });
  const bound = (ownerKey, ownerAgentId) => ({ resolve: token => lookup(ownerKey, ownerAgentId, token),
    get: token => lookup(ownerKey, ownerAgentId, token), cancel });
  return {
    backend: 'native',
    forOwner: (sessionKey, agentId) => bound(sessionKey, agentId),
    fromToolContext: ctx => bound(ctx?.sessionKey, ctx?.agentId),
    waitForRun,
    /** Ledger a run from a receipt that a Flow attempt already holds (an attempt accepted before
     * the ledger existed, e.g. under 2026.9.5). The first record for a run id wins. */
    async adoptAttempt(entry) {
      if (!text(entry?.runId, 512) || !text(entry.childSessionKey, 1024) || !text(entry.ownerKey, 1024)) return;
      try {
        await ledger.record({ ...entry, agentId: /^agent:([^:]+):/.exec(entry.childSessionKey)?.[1],
          startedAt: Number.isFinite(entry.startedAt) ? entry.startedAt : clock() });
      } catch (error) { logger?.warn?.(`Spawn ledger did not adopt run ${entry.runId}: ${error.message}`); }
    },
    async recordSpawn(event, ctx) {
      const receipt = event?.result?.details, params = event?.params ?? {};
      if (event?.toolName !== 'sessions_spawn' || receipt?.status !== 'accepted' || !text(receipt.runId, 512) ||
          !text(receipt.childSessionKey, 1024) || !text(ctx?.sessionKey, 1024)) return;
      try {
        const entry = { runId: receipt.runId, ownerKey: ctx.sessionKey, ownerAgentId: ctx.agentId, childSessionKey: receipt.childSessionKey,
          agentId: /^agent:([^:]+):/.exec(receipt.childSessionKey)?.[1] ?? params.agentId, runtime: params.runtime ?? 'subagent',
          title: typeof params.task === 'string' ? params.task.slice(0, 8000) : undefined, startedAt: clock() };
        const row = await ledger.record(entry);
        const held = early.get(entry.runId);
        if (held && row) {
          early.delete(entry.runId);
          if (!row.status && await held.matches(record(row))) await ledger.settle({ runId: row.runId, ownerKey: row.ownerKey, childSessionKey: row.childSessionKey, ...held.terminal });
        }
      } catch (error) { logger?.warn?.(`Spawn ledger did not record run ${receipt.runId}: ${error.message}`); }
    },
    /** matches(record) must confirm every identity the fact carries before it can settle the run. */
    async observeLifecycle(fact, matches = () => false) {
      const terminal = terminalFromLifecycle(fact);
      if (!terminal || !text(fact.runId, 512)) return;
      // Hold the fact first: a receipt ledgered concurrently either sees this row or takes the fact.
      if (early.size >= 256) early.delete(early.keys().next().value);
      early.set(fact.runId, { terminal, matches });
      try {
        const row = await ledger.get(fact.runId);
        if (!row || early.get(fact.runId)?.matches !== matches) return;
        early.delete(fact.runId);
        if (!row.status && await matches(record(row))) await ledger.settle({ runId: row.runId, ownerKey: row.ownerKey, childSessionKey: row.childSessionKey, ...terminal });
      } catch (error) { logger?.warn?.(`Spawn ledger did not record lifecycle for run ${fact.runId}: ${error.message}`); }
    },
  };
}
