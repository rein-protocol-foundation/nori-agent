// Runs the continuation suite on the native RunControl (no `api.runtime.tasks`), selected by
// CONTINUATION_RUN_CONTROL=native together with the sqlite FlowStore whose spawn ledger it uses
// (tests/task-continuation-native.test.mjs).
//
// - Accepted sessions_spawn receipts are ledgered before the controller sees them, as index.ts does.
// - The suite's synthetic native task records stand in for the host's run state: unless a test
//   overrides waitForRun, agent.wait reports each run from its task record.
import { createNativeRunControl } from '../../plugins/rein-acp/run-control.mjs';

export const nativeRunControlMode = process.env.CONTINUATION_RUN_CONTROL === 'native';

const waitFromTask = task => {
  if (!task || !Number.isFinite(task.endedAt) || !['succeeded', 'failed', 'cancelled', 'timed_out'].includes(task.status))
    return { status: 'timeout' };
  const base = { endedAt: task.endedAt, livenessState: 'finished',
    ...(task.terminalSummary ? { terminalReply: { disposition: 'visible', text: task.terminalSummary } } : {}) };
  // Later OpenClaw reports a blocked deliverable as an error with blocked liveness.
  if (task.terminalOutcome === 'blocked') return { ...base, status: 'error', livenessState: 'blocked' };
  if (task.status === 'succeeded') return { ...base, status: 'ok', stopReason: 'stop' };
  if (task.status === 'timed_out') return { ...base, status: 'timeout', timeoutPhase: 'provider' };
  return { ...base, status: 'error', ...(task.status === 'cancelled' ? { stopReason: 'aborted' } : { error: task.error ?? 'failed' }) };
};

export function nativeRunControlFixture({ ledger, native, clock, waitForRun }) {
  const runControl = createNativeRunControl({ ledger, subagent: { waitForRun }, clock });
  return {
    runControl,
    waitFromTasks: async ({ runId }) => waitFromTask([...native.values()].find(task => task.runId === runId)),
    wrap(runtime) {
      const afterToolCall = runtime.afterToolCall;
      runtime.afterToolCall = async (event, ctx) => { await runControl.recordSpawn(event, ctx); return afterToolCall(event, ctx); };
      return runtime;
    },
  };
}

// Tests whose premise only exists with native Task records. Each still runs with native Tasks
// (tests/task-continuation.test.mjs and -sqlite). tests/run-control-native.test.mjs covers the
// native counterparts: ledger identity, first terminal observation, model cancellation.
const identity = 'a native run record is identified by its run id; there is no separate task id or task record to diverge from it';
const durable = 'run state comes only from agent.wait and lifecycle facts; there is no task record that is terminal on its own';
const modelCancel = 'the plugin cannot cancel; the stop stays cancellation_pending until the model cancels the exact run';
const lifecycle = 'a settled lifecycle fact is the run state itself, so it cannot contradict a separate task record';
const binding = 'the test injects its race into the native Tasks run binding';
const SKIPS = {
  'restart provisional cancellation needs native cancel confirmation, then durable review permits a bounded supplement': modelCancel,
  'failed, incomplete and mismatched cancellation cannot establish durable settlement': modelCancel,
  'persisted native cancellation closes the crash gap before Flow settlement receipt is written': modelCancel,
  'stop records failed and pending cancellation across restart, then confirms actual settlement': modelCancel,
  'changed scope rejects old late success, retains budgets, and permits only the new assignment': modelCancel,
  'stop between native admission and receipt retains intent and cancels the accepted work': modelCancel,
  'stopping a supplement does not inherit the previous attempts known external effects': modelCancel,
  'stop reports the promoted native cancellation evidence rather than the provisional kill snapshot': modelCancel,
  'working liveness still blocks mismatched, partial, yielded and unpublished terminal receipts': durable,
  'native success committed during drain survives restart before review or wait proof is saved': durable,
  'durable native success can complete directly without relaunch while retaining scope and effects guards': durable,
  'durable success never overrides contradictory wait evidence or unbound native task backing': durable,
  'terminal task status and yielded, pending or unavailable wait results never suffice alone': durable,
  'prepared deadlines and unknown external effects survive restart without a new attempt': durable,
  'development parent reads only its assigned settled ACP text and rechecks authority after I/O': durable,
  'pinned SDK confines the native owner wake to one bounded regular review file': durable,
  'terminal reference-only path rejects foreign owner/scope/run/child/runtime and unavailable ACP settlement': identity,
  'exact recovered backing supersedes only its missing-backing notice and completion preserves the recovery receipt': identity,
  'foreign backing and insufficient ACP settlement never authorize a completion or a historical complete notice': identity,
  'recovered backing cannot clear unrelated uncertainty or override expiry and cancellation evidence': identity,
  'ACP settled lifecycle persists without parent review and survives restart with native wait unavailable': identity,
  'ACP lifecycle saves and wakes when run lookup switches to a linked projection': identity,
  'ACP lifecycle rejects a terminal task fingerprint changed by the second public scoped resolve': identity,
  'ACP event rejects untrusted routing, active tasks and contradictory or unsettled lifecycle facts': lifecycle,
  'ACP failed, cancelled, timed-out and blocked lifecycle proof cannot complete a goal': lifecycle,
  'explicit status and review transparently retry one receipt-only observer CAS race': binding,
  'observer conflict retry rejects concurrent scope, stop, bounds, report and owner changes': binding,
  'observer conflict retry rechecks authority, source session, unchanged arguments and exact native fingerprint': binding,
  'observer conflict is not retried for all-flow status, stop, change or delegate': binding,
  'receipt-only observer conflict permits at most one automatic recomputation': binding,
};

/** Wraps node:test so the tests above are skipped, with their reason, in native mode only. */
export const nativeAwareTest = test => !nativeRunControlMode ? test : (name, ...rest) => {
  if (!SKIPS[name]) return test(name, ...rest);
  const options = typeof rest[0] === 'object' ? rest.shift() : {};
  return test(name, { ...options, skip: `native RunControl: ${SKIPS[name]}` }, ...rest);
};
