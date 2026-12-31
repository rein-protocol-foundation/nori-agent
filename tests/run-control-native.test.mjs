// Native RunControl: the backend used when OpenClaw has no `api.runtime.tasks` (v2026.11.5 and later).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createNativeRunControl, terminalFromWait, MODEL_CANCEL_REQUIRED, EVIDENCE_WINDOW_MS } from '../plugins/rein-acp/run-control.mjs';
import { createSqliteWorkerBackend } from '../plugins/rein-acp/flow-store-backend.mjs';
import { createSqliteFlowStore } from '../plugins/rein-acp/flow-store-sqlite.mjs';
import { createTaskContinuation } from '../plugins/rein-acp/continuation.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { createWakeGuard, isBackgroundWake } from '../plugins/rein-acp/wake-guard.mjs';
import { createWaker, WAKE_TTL_MS } from '../plugins/rein-acp/waker.mjs';
import { sqliteFlowBinding } from './fixtures/sqlite-flow-binding.mjs';
import plugin from '../plugins/rein-acp/index.ts';

const ownerA = 'agent:main:slack:channel:cfixture1', ownerB = 'agent:main:slack:channel:cother01';
const origin = { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1.001' };
const child = 'agent:research:subagent:child-1';
const inProcessWorker = async ({ databasePath }) => {
  const backend = createSqliteWorkerBackend(null, { databasePath });
  return { execute: async operation => structuredClone(backend.execute(structuredClone(operation))), close: async () => backend.close() };
};
async function stateDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'rein-native-runs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
function openStore(t, dir) {
  const store = createSqliteFlowStore({ stateDir: dir, openSqliteWorkerStore: inProcessWorker,
    backendModuleUrl: new URL('../plugins/rein-acp/flow-store-backend.mjs', import.meta.url) });
  t.after(() => store.close());
  return store;
}
const spawned = (runId = 'run-1', childSessionKey = child, params = {}) => ({ toolName: 'sessions_spawn',
  params: { task: 'Research three tools', runtime: 'subagent', agentId: 'research', ...params },
  result: { details: { status: 'accepted', runId, childSessionKey } } });
const controls = (store, wait, clock = () => 500) => {
  const calls = [];
  const runControl = createNativeRunControl({ ledger: store.spawns, clock,
    subagent: { waitForRun: async args => { calls.push(args); return typeof wait === 'function' ? wait(args) : wait; } } });
  return { runControl, calls };
};

test('the spawn ledger survives restart and the first terminal observation is kept', async t => {
  const dir = await stateDir(t);
  let store = openStore(t, dir), { runControl, calls } = controls(store, { status: 'timeout' });
  await runControl.recordSpawn(spawned(), { sessionKey: ownerA, agentId: 'main' });
  // Only accepted receipts are ledgered.
  await runControl.recordSpawn({ ...spawned('run-x'), result: { details: { status: 'error' } } }, { sessionKey: ownerA, agentId: 'main' });
  const running = { id: 'run-1', runId: 'run-1', childSessionKey: child, ownerKey: ownerA, scope: 'session', runtime: 'subagent',
    agentId: 'research', title: 'Research three tools', status: 'running', startedAt: 500 };
  assert.deepEqual(await runControl.forOwner(ownerA, 'main').resolve('run-1'), running);
  assert.deepEqual(calls, [{ runId: 'run-1', timeoutMs: 0 }]);
  assert.equal(await runControl.forOwner(ownerA, 'main').resolve('run-x'), undefined);
  await store.close();

  store = openStore(t, dir);
  ({ runControl } = controls(store, { status: 'ok', endedAt: 900, stopReason: 'stop', livenessState: 'finished',
    terminalReply: { disposition: 'visible', text: 'Three sourced tools' } }));
  const settled = await runControl.forOwner(ownerA, 'main').resolve(child);
  assert.deepEqual(settled, { ...running, status: 'succeeded', endedAt: 900, terminalSummary: 'Three sourced tools' });
  await store.close();

  // A later, contradictory observation after another restart never replaces the saved terminal state.
  store = openStore(t, dir);
  ({ runControl, calls } = controls(store, { status: 'error', stopReason: 'aborted', endedAt: 950 }));
  assert.deepEqual(await runControl.fromToolContext({ sessionKey: ownerA, agentId: 'main' }).get('run-1'), settled);
  assert.equal(calls.length, 0, 'a terminal run is not waited on again');
  // A second receipt for the same run cannot move it to another owner.
  await runControl.recordSpawn(spawned(), { sessionKey: ownerB, agentId: 'main' });
  assert.equal(await runControl.forOwner(ownerB, 'main').resolve('run-1'), undefined);
});

test('lookups are owner-scoped: another owner, agent or tool context never resolves the run', async t => {
  const store = openStore(t, await stateDir(t)), { runControl, calls } = controls(store, { status: 'ok', endedAt: 900 });
  await runControl.recordSpawn(spawned(), { sessionKey: ownerA, agentId: 'main' });
  for (const token of ['run-1', child]) {
    assert.equal(await runControl.forOwner(ownerB, 'main').resolve(token), undefined);
    assert.equal(await runControl.forOwner(ownerA, 'other-agent').resolve(token), undefined);
    assert.equal(await runControl.fromToolContext({ sessionKey: ownerB, agentId: 'main' }).get(token), undefined);
    assert.equal(await runControl.fromToolContext({ sessionKey: ownerA + ':thread:1.001', agentId: 'main' }).resolve(token), undefined);
  }
  for (const token of [undefined, '', 'unknown-run']) assert.equal(await runControl.forOwner(ownerA, 'main').resolve(token), undefined);
  assert.equal(calls.length, 0, 'no run state is read for a foreign or unknown token');
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-1')).status, 'succeeded');
});

test('agent.wait maps conservatively: terminal only with an end time, cancellation from abort/stop reasons', async t => {
  const cases = [
    [undefined, undefined], [{ status: 'pending' }, undefined], [{ status: 'timeout' }, undefined],
    [{ status: 'ok' }, undefined], [{ status: 'error', error: 'gateway unavailable' }, undefined],
    [{ status: 'ok', endedAt: 9, yielded: true }, undefined], [{ status: 'error', endedAt: 9, pendingError: true }, undefined],
    [{ status: 'error', endedAt: 9, retryableTransportError: true }, undefined],
    [{ status: 'ok', endedAt: 9, runId: 'other-run' }, undefined], [{ status: 'unknown', endedAt: 9 }, undefined],
    [{ status: 'ok', endedAt: 9, stopReason: 'stop' }, 'succeeded'],
    [{ status: 'ok', endedAt: 9, runId: 'run-1' }, 'succeeded'],
    [{ status: 'error', endedAt: 9, stopReason: 'aborted' }, 'cancelled'],
    [{ status: 'error', endedAt: 9, stopReason: 'rpc' }, 'cancelled'],
    [{ status: 'error', endedAt: 9, stopReason: 'stop' }, 'cancelled'],
    [{ status: 'error', endedAt: 9, stopReason: 'restart' }, 'cancelled'],
    [{ status: 'error', endedAt: 9, error: 'tool failed' }, 'failed'],
    [{ status: 'timeout', endedAt: 9, timeoutPhase: 'provider' }, 'timed_out'],
    [{ status: 'error', endedAt: 9, livenessState: 'blocked' }, 'succeeded'],
    [{ status: 'ok', endedAt: 9, livenessState: 'abandoned' }, 'failed'],
    [{ status: 'timeout', endedAt: 9, stopReason: 'restart' }, 'cancelled'],
    [{ status: 'ok', endedAt: 9, stopReason: 'restart' }, 'cancelled'],
  ];
  for (const [wait, status] of cases) assert.equal(terminalFromWait(wait, 'run-1')?.status, status, JSON.stringify(wait));
  assert.equal(terminalFromWait({ status: 'error', endedAt: 9, livenessState: 'blocked' }, 'run-1').terminalOutcome, 'blocked');

  const store = openStore(t, await stateDir(t));
  const { runControl } = controls(store, () => { throw Error('agent run was not found'); });
  await runControl.recordSpawn(spawned(), { sessionKey: ownerA, agentId: 'main' });
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-1')).status, 'running', 'an unavailable wait is not terminal');
});

test('settled lifecycle facts settle a ledgered run, including one that arrives before its receipt', async t => {
  // The receipt is ledgered at 800, after the run already ended at 700.
  const store = openStore(t, await stateDir(t)), { runControl } = controls(store, { status: 'timeout' }, () => 800);
  const fact = (runId, outcome, sessionKey = child, extra = {}) => ({ runId, outcome, endedAt: 700, identities: [{ runId, sessionKey }, extra] });
  // As continuation checks it: every identity must name this run, child and owner.
  const matches = f => task => f.identities.every(identity => (identity.runId ?? task.runId) === task.runId &&
    (identity.sessionKey ?? task.childSessionKey) === task.childSessionKey && (identity.ownerKey ?? task.ownerKey) === task.ownerKey);
  const observe = f => runControl.observeLifecycle(f, matches(f));
  // A held fact is checked against the receipt when it arrives.
  await observe(fact('run-1', 'failed'));
  await runControl.recordSpawn(spawned(), { sessionKey: ownerA, agentId: 'main' });
  assert.deepEqual((({ status, endedAt, startedAt }) => ({ status, endedAt, startedAt }))(await runControl.forOwner(ownerA, 'main').resolve('run-1')),
    { status: 'failed', endedAt: 700, startedAt: undefined }, 'the receipt was recorded after the run ended');
  await runControl.recordSpawn(spawned('run-2', 'agent:codex:acp:two', { runtime: 'acp' }), { sessionKey: ownerA, agentId: 'main' });
  await observe(fact('run-2', 'cancelled', 'agent:codex:acp:foreign'));
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-2')).status, 'running', 'a fact for another child is ignored');
  await observe(fact('run-2', 'succeeded', 'agent:codex:acp:two', { ownerKey: ownerB }));
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-2')).status, 'running', 'a fact naming another owner is ignored');
  await runControl.observeLifecycle(fact('run-2', 'succeeded', 'agent:codex:acp:two'));
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-2')).status, 'running', 'without a matcher nothing settles');
  await observe(fact('run-4', 'succeeded', 'agent:codex:acp:four', { ownerKey: ownerB }));
  await runControl.recordSpawn(spawned('run-4', 'agent:codex:acp:four'), { sessionKey: ownerA, agentId: 'main' });
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-4')).status, 'running', 'a held foreign fact is refused at receipt');
  await observe(fact('run-2', 'blocked', 'agent:codex:acp:two'));
  const blocked = await runControl.forOwner(ownerA, 'main').resolve('agent:codex:acp:two');
  assert.deepEqual([blocked.status, blocked.terminalOutcome, blocked.runtime, blocked.agentId], ['succeeded', 'blocked', 'acp', 'codex']);
});

test('a run settled by a lifecycle fact backfills its reply and error from agent.wait once, keeping the verdict', async t => {
  const store = openStore(t, await stateDir(t));
  let wait = { status: 'timeout' }, now = 800;
  const { runControl, calls } = controls(store, () => wait, () => now);
  const matches = () => async () => true;
  const owner = () => runControl.forOwner(ownerA, 'main');
  await runControl.recordSpawn(spawned('run-1', 'agent:codex:acp:one', { runtime: 'acp' }), { sessionKey: ownerA, agentId: 'main' });
  await runControl.observeLifecycle({ runId: 'run-1', outcome: 'succeeded', endedAt: 700, identities: [] }, matches());
  // No final wait snapshot yet: the verdict stands without evidence and the lookup tries again later.
  let task = await owner().resolve('run-1');
  assert.deepEqual([task.status, task.terminalSummary], ['succeeded', undefined]);
  // The snapshot arrives: its reply is saved, the verdict and end time are unchanged.
  wait = { status: 'ok', endedAt: 705, stopReason: 'end_turn', terminalReply: { disposition: 'visible', text: 'Actual deliverable' } };
  task = await owner().resolve('run-1');
  assert.deepEqual([task.status, task.endedAt, task.terminalSummary], ['succeeded', 700, 'Actual deliverable']);
  assert.equal(task.evidenceChecked, undefined, 'bookkeeping stays out of the task record');
  const before = calls.length;
  await owner().resolve('run-1');
  assert.equal(calls.length, before, 'evidence is read once');
  // A disagreeing snapshot never changes the verdict and contributes no evidence.
  await runControl.recordSpawn(spawned('run-2', 'agent:codex:acp:two', { runtime: 'acp' }), { sessionKey: ownerA, agentId: 'main' });
  await runControl.observeLifecycle({ runId: 'run-2', outcome: 'failed', endedAt: 700, identities: [] }, matches());
  wait = { status: 'ok', endedAt: 705, stopReason: 'end_turn', terminalReply: { disposition: 'visible', text: 'Other text' } };
  task = await owner().resolve('run-2');
  assert.deepEqual([task.status, task.terminalSummary], ['failed', undefined]);
  // An error snapshot backfills the error; a missing record ends the attempt without evidence.
  await runControl.recordSpawn(spawned('run-3', 'agent:codex:acp:three', { runtime: 'acp' }), { sessionKey: ownerA, agentId: 'main' });
  await runControl.observeLifecycle({ runId: 'run-3', outcome: 'failed', endedAt: 700, identities: [] }, matches());
  wait = { status: 'error', endedAt: 705, error: 'Harness exited 1' };
  const errored = await owner().resolve('run-3');
  // Backfilled error text stays out of task.error, which continuation's settlement key hashes.
  assert.deepEqual([errored.error, errored.evidenceError], [undefined, 'Harness exited 1']);
  // 11.13 answers an expired run like a running one; reading stops after the evidence window,
  // and a thrown wait is retried rather than ending the attempt.
  await runControl.recordSpawn(spawned('run-4', 'agent:codex:acp:four', { runtime: 'acp' }), { sessionKey: ownerA, agentId: 'main' });
  await runControl.observeLifecycle({ runId: 'run-4', outcome: 'succeeded', endedAt: 700, identities: [] }, matches());
  wait = () => { throw Error('gateway busy'); };
  const throwing = createNativeRunControl({ ledger: store.spawns, clock: () => now, subagent: { waitForRun: async () => wait() } });
  now = 700 + EVIDENCE_WINDOW_MS + 1;
  await throwing.forOwner(ownerA, 'main').resolve('run-4');
  wait = { status: 'timeout' };
  await owner().resolve('run-4');
  const after = calls.length;
  await owner().resolve('run-4');
  assert.equal(calls.length, after, 'a run past the evidence window is not polled again');
});

test('cancel never throws and asks the model to cancel the exact run', async t => {
  const store = openStore(t, await stateDir(t)), { runControl } = controls(store, { status: 'timeout' });
  const expected = { found: true, cancelled: false, reason: MODEL_CANCEL_REQUIRED, runId: 'run-1',
    instruction: 'Call the native subagents tool with action="cancel" and runId="run-1".' };
  assert.deepEqual(await runControl.forOwner(ownerA, 'main').cancel({ taskId: 'run-1', cfg: {} }), expected);
  assert.deepEqual(await runControl.fromToolContext({ sessionKey: ownerA }).cancel({ taskId: 'run-1' }), expected);
  assert.equal((await runControl.fromToolContext({}).cancel()).cancelled, false);
});

// Continuation on the native RunControl: stop, the model's exact cancel and settlement.
const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' },
  continuation: { maxActiveFlows: 16, maxRuntimeMs: 3600000, maxAttempts: 4, maxNoProgress: 2 }, harnessAgentId: 'codex', cwd: '/tmp/continuation' };
const human = { runId: 'human-run', agentId: 'main', sessionKey: ownerA, sessionId: 'source-session', channel: 'slack', accountId: 'default',
  chatId: 'CFIXTURE1', senderId: 'UALICE01', trigger: 'user', deliveryContext: origin, requesterSenderId: 'UALICE01', assertInvocationCurrent() {} };
function continuation(t, { waker = { wake() {} }, reportTransport } = {}) {
  let now = 1000, wait = { status: 'timeout' }, calls = 0;
  const clock = () => now;
  const sqlite = sqliteFlowBinding({ owner: ownerA, origin, clock });
  const runControl = createNativeRunControl({ ledger: sqlite.flowStore.spawns, clock,
    subagent: { waitForRun: async args => typeof wait === 'function' ? wait(args) : wait } });
  const make = () => createTaskContinuation({ config, flowStore: sqlite.flowStore, runControl, clock, waker, reportTransport,
    session: { listSessionEntries: () => [{ sessionKey: ownerA, entry: { sessionId: 'source-session' } }] },
    authorize: async () => true, isNativeChild: () => false });
  let runtime = make();
  t.after(() => sqlite.flowStore.close());
  const f = {
    get runtime() { return runtime; }, runControl, sqlite, setWait(value) { wait = value; }, setNow(value) { now = value; },
    async restart(ctx = human) { runtime = make(); await runtime.beforeAgentRun({}, ctx); },
    async call(args, ctx = human) {
      const toolCallId = `call-${++calls}`;
      await f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: args }, { ...ctx, toolCallId });
      return (await f.runtime.toolFactory.create(ctx).execute(toolCallId, args)).details;
    },
    gate: (toolName, params, ctx = human) => f.runtime.beforeToolCall({ toolName, params }, { ...ctx, toolCallId: `gate-${++calls}` }),
    async launch(runId = 'run-1', childSessionKey = child) {
      const begun = await f.call({ action: 'begin', goal: 'Compare tools', criteria: 'Three tools with sources', runtime: 'subagent' });
      const prepared = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Research the tools' });
      const ctx = { ...human, toolCallId: `spawn-${++calls}` }, event = { toolName: 'sessions_spawn', params: { task: prepared.task } };
      assert.equal((await f.runtime.beforeToolCall(event, ctx))?.block, undefined);
      const accepted = { ...event, result: { details: { status: 'accepted', runId, childSessionKey } } };
      // index.ts ledgers the receipt before continuation reconciles it.
      await runControl.recordSpawn(accepted, ctx);
      await f.runtime.afterToolCall(accepted, ctx);
      return begun.flowId;
    },
  };
  return f;
}

test('a stop keeps the Flow in cancellation_pending until the model cancels the exact run, then settles', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch();
  assert.equal((await f.call({ action: 'status', flow: flowId })).phase, 'running');
  // No stop yet: every managed cancel stays blocked.
  assert.equal((await f.gate('subagents', { action: 'cancel', runId: 'run-1' })).block, true);

  const stopped = await f.call({ action: 'stop', flow: flowId });
  assert.equal(stopped.phase, 'cancellation_pending'); assert.equal(stopped.notice, MODEL_CANCEL_REQUIRED);
  assert.deepEqual((({ status, reason, runId }) => ({ status, reason, runId }))(stopped.attempts[0].cancellation),
    { status: 'pending', reason: MODEL_CANCEL_REQUIRED, runId: 'run-1' });
  assert.match(stopped.attempts[0].cancellation.instruction, /subagents tool with action="cancel" and runId="run-1"/);
  const next = { ...human, runId: 'next-run' };
  await f.runtime.beforeAgentRun({}, next);
  assert.match(f.runtime.beforePromptBuild({}, next).prependContext, /Stop is pending for managed runs run-1\. .*action="cancel" and runId/);

  // Exactly this run, with runId as the only selector, is allowed.
  assert.equal(await f.gate('subagents', { action: 'cancel', runId: 'run-1' }), undefined);
  for (const params of [{ action: 'cancel', runIds: ['run-1'] }, { action: 'cancel', taskId: 'run-1' }, { action: 'cancel', runId: 'run-1', runIds: ['run-1'] },
    { action: 'cancel', runId: 'run-1', taskIds: ['other'] }, { action: 'cancel' }])
    assert.equal((await f.gate('subagents', params)).block, true, JSON.stringify(params));
  assert.equal((await f.gate('subagents', { action: 'cancel', runId: 'run-1' }, { ...human, sessionKey: ownerB })), undefined,
    'another owner has no managed Flow here; its own native ownership check applies');
  assert.equal((await f.gate('rein_task', { action: 'stop', task: 'run-1' })).block, true);
  assert.equal((await f.gate('sessions_send', { sessionKey: child, message: 'stop' })).block, true);
  assert.equal(await f.runControl.forOwner(ownerA, 'main').resolve('run-1').then(task => task.status), 'running');

  // The model cancelled natively; settlement is observed through agent.wait.
  f.setWait({ status: 'error', stopReason: 'aborted', endedAt: 2000, livenessState: 'finished' });
  const settled = await f.call({ action: 'status', flow: flowId });
  assert.equal(settled.phase, 'stopped'); assert.equal(settled.nativeStatus, 'failed');
  assert.equal(settled.attempts[0].cancellation.status, 'confirmed'); assert.equal(settled.attempts[0].settlement.source, 'native_wait');
  assert.equal((await f.gate('subagents', { action: 'cancel', runId: 'run-1' })).block, true, 'the allowance ends with the stop');
});

test('a managed run completes and is reviewed with native wait settlement', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch();
  f.setWait({ status: 'ok', endedAt: 1500, stopReason: 'stop', livenessState: 'finished', terminalReply: { disposition: 'visible', text: 'Three tools' } });
  const status = await f.call({ action: 'status', flow: flowId });
  assert.equal(status.phase, 'review'); assert.equal(status.attempts[0].taskId, 'run-1');
  assert.equal(status.attempts[0].evidence.result, 'Three tools');
  const reviewed = await f.call({ action: 'review', flow: flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Three sourced tools verified', effects: 'none', progress: true });
  assert.equal(reviewed.phase, 'complete'); assert.equal(reviewed.attempts[0].settlement.source, 'native_wait');
});

test('a run timeout with an end time settles; a wait deadline without one does not', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch();
  f.setWait({ status: 'timeout' });
  assert.equal((await f.call({ action: 'status', flow: flowId })).phase, 'running');
  f.setWait({ status: 'timeout', endedAt: 1500, timeoutPhase: 'provider' });
  assert.equal((await f.call({ action: 'status', flow: flowId })).phase, 'review');
  const blocked = await f.call({ action: 'review', flow: flowId, scopeRevision: 1, outcome: 'blocked', evidence: 'Timed out', gaps: 'All', effects: 'none' });
  assert.equal(blocked.phase, 'limited'); assert.equal(blocked.attempts[0].settlement.source, 'native_wait');
});

test('a blocked run settles on later OpenClaw but can only be reported as blocked', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch();
  f.setWait({ status: 'error', endedAt: 1500, livenessState: 'blocked', error: 'Permission denied' });
  await assert.rejects(f.call({ action: 'review', flow: flowId, scopeRevision: 1, outcome: 'complete', evidence: 'x', effects: 'none' }),
    /complete_native_outcome_invalid/);
  const blocked = await f.call({ action: 'review', flow: flowId, scopeRevision: 1, outcome: 'blocked', evidence: 'Blocked by permissions', gaps: 'Access', effects: 'none' });
  assert.equal(blocked.phase, 'limited');
});

// rein_task on the native RunControl, in a development channel where subagents cancel is otherwise denied.
test('rein_task stop and change ask for the exact native cancel, which the development channel then allows', async t => {
  const store = openStore(t, await stateDir(t));
  let wait = { status: 'timeout' };
  const runControl = createNativeRunControl({ ledger: store.spawns, subagent: { waitForRun: async () => wait } });
  const options = { channel: config.channel, harnessAgentId: 'codex', cwd: '/tmp/task-loop', additionalChannelIds: ['CDEV0001'] };
  const owner = 'agent:main:slack:channel:cdev0001';
  const src = { ...human, sessionKey: owner, chatId: 'CDEV0001' };
  const runtime = createTaskLoop({ config: options, authorize: async () => true, runControl, timeoutMs: 10 });
  const tool = runtime.toolFactory.create({ agentId: 'main', sessionKey: owner, requesterSenderId: src.senderId, deliveryContext: { ...origin, to: 'channel:' + src.chatId }, config: {}, assertInvocationCurrent() {} });
  const ctx = { runId: src.runId, agentId: 'main', sessionKey: owner, requester: { channel: 'slack', accountId: 'default', senderId: src.senderId } };
  let n = 0;
  const call = async args => {
    const toolCallId = `call-${++n}`, gate = await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, { ...ctx, toolCallId });
    return gate?.block ? gate : (await tool.execute(toolCallId, args)).details;
  };
  const cancel = params => runtime.beforeToolCall({ toolName: 'subagents', params }, { ...ctx, toolCallId: `cancel-${++n}` });
  await runControl.recordSpawn(spawned(), { sessionKey: owner, agentId: 'main' });
  await runControl.recordSpawn(spawned('run-2', 'agent:research:subagent:child-2'), { sessionKey: owner, agentId: 'main' });
  await runtime.beforeAgentRun({}, src);
  assert.equal((await cancel({ action: 'cancel', runId: 'run-1' })).block, true, 'denied before any stop');

  const pending = await call({ action: 'stop', task: 'run-1' });
  assert.deepEqual([pending.ok, pending.status, pending.reason, pending.replacementAllowed], [true, 'cancellation_pending', MODEL_CANCEL_REQUIRED, false]);
  assert.match(pending.message, /action="cancel" and runId="run-1".*rein_task stop again/);
  assert.equal(await cancel({ action: 'cancel', runId: 'run-1' }), undefined);
  for (const params of [{ action: 'cancel', runId: 'run-2' }, { action: 'cancel', runIds: ['run-1'] }, { action: 'cancel', runId: 'run-1', taskId: 'run-1' }])
    assert.equal((await cancel(params)).block, true, JSON.stringify(params));
  // #396: listing and waiting on its own children are read-only and allowed in the development channel.
  assert.equal(await cancel({ action: 'list' }), undefined);

  wait = { status: 'error', stopReason: 'aborted', endedAt: 2000, livenessState: 'finished' };
  const stopped = await call({ action: 'stop', task: 'run-1' });
  assert.deepEqual([stopped.status, stopped.settled], ['cancelled', true]);

  // change: pending first, then confirmed by a second change call in the same turn.
  wait = { status: 'timeout' };
  const changing = await call({ action: 'change', task: 'run-2', goal: 'New goal', criteria: 'New criteria' });
  assert.equal(changing.status, 'cancellation_pending'); assert.match(changing.message, /rein_task change again.*replacement task/);
  assert.equal(await cancel({ action: 'cancel', runId: 'run-2' }), undefined);
  wait = { status: 'error', stopReason: 'aborted', endedAt: 2100, livenessState: 'finished' };
  const changed = await call({ action: 'change', task: 'run-2', goal: 'New goal', criteria: 'New criteria' });
  assert.deepEqual([changed.status, changed.replacementAllowed], ['cancelled', true]);
  assert.match(changed.replacementTask, /^Goal: New goal/);
});

test('a plugin session event is a native wake only when it consumes a wake this Waker issued, exactly once', async t => {
  const plugin = { kind: 'internal_system', sourceTool: 'plugin' }, sent = [];
  const waker = createWaker({ enqueueSessionEvent: (text, options) => { sent.push(options); return {}; } });
  // A Slack button click or modal submit in the controller channel: same provenance, no wake issued.
  const click = { runId: 'click-run', agentId: 'main', sessionKey: ownerA, sessionId: 'source-session', inputProvenance: plugin };
  assert.equal(waker.admits(click), false);
  const guard = createWakeGuard({ limit: 20000, applies: () => true, admitsWake: waker.admits });
  const messages = [{ role: 'assistant', usage: { input: 30000 } }];
  assert.equal(guard({ messages }, click), undefined, 'the wake guard leaves a foreign plugin turn alone');
  assert.equal(isBackgroundWake(click), false);
  assert.equal(isBackgroundWake({ inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } }), true);

  const f = continuation(t, { waker });
  await f.runtime.beforeAgentRun({}, click);
  assert.equal(f.runtime.beforePromptBuild({}, click), undefined, 'not admitted as a continuation turn');

  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'rein-continuation-review', message: 'Review' });
  assert.equal(sent.length, 1);
  const wake = { ...click, runId: 'wake-run' };
  // Every hook of the woken turn agrees; the wake is consumed once.
  assert.equal(guard({ messages }, wake).reason, 'rein_wake_context_limit');
  await f.runtime.beforeAgentRun({}, wake);
  assert.match(f.runtime.beforePromptBuild({}, wake).prependContext, /Native continuation is enabled/);
  const loop = createTaskLoop({ config: { ...config, additionalChannelIds: ['CDEV0001'] }, authorize: async () => true,
    runControl: f.runControl, admitsNativeWake: waker.admits });
  const dev = { ...wake, sessionKey: 'agent:main:slack:channel:cdev0001:thread:1.001' };
  const later = { ...click, runId: 'later-run' };
  assert.equal(waker.admits(later), false, 'a consumed wake admits no second turn');
  await f.runtime.beforeAgentRun({}, later);
  assert.equal(f.runtime.beforePromptBuild({}, later), undefined);
  // The development-channel review prompt follows the same rule.
  waker.wake({ agentId: 'main', sessionKey: dev.sessionKey, contextKey: 'rein-continuation-review', message: 'Review' });
  const devWake = { ...dev, runId: 'dev-wake-run' };
  assert.match((await loop.beforePromptBuild({}, devWake)).prependContext, /For a settled ACP flow/);
  assert.doesNotMatch((await loop.beforePromptBuild({}, { ...dev, runId: 'dev-click-run' })).prependContext, /For a settled ACP flow/);
  // Pending wakes expire.
  let now = 0; const timed = createWaker({ enqueueSessionEvent: () => ({}) }, { clock: () => now });
  timed.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  now = WAKE_TTL_MS;
  assert.equal(timed.admits({ ...click, runId: 'late-run' }), false);
});

test('#350 the Waker withdraws a pending wake by context and Flow, and reports what a turn consumed', () => {
  const receipts = [];
  const waker = createWaker({ enqueueSessionEvent: () => { const receipt = { started: false, cancel: () => !receipt.started }; receipts.push(receipt); return receipt; } });
  const plugin = runId => ({ sessionKey: ownerA, runId, inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } });
  waker.wake({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowIds: ['flow-1'], message: 'review flow-1' });
  waker.wake({ sessionKey: ownerA, contextKey: 'rein-continuation-recovery', flowIds: ['flow-1'], message: 'recover' });
  waker.wake({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowIds: ['flow-2'], message: 'review flow-2' });
  // Only the matching context and Flow are withdrawn: Flow A's review wake goes, while the recovery
  // wake and Flow B's review wake in the same session stay pending (their receipts are untouched).
  receipts.forEach((receipt, i) => { receipt.cancelCalls = 0; const cancel = receipt.cancel; receipt.cancel = () => { receipt.cancelCalls++; return cancel(); }; });
  assert.equal(waker.cancelWakes({ sessionKey: ownerB, contextKey: 'rein-continuation-review', flowId: 'flow-1' }), 0);
  assert.equal(waker.cancelWakes({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowId: 'flow-1' }), 1);
  assert.deepEqual(receipts.map(receipt => receipt.cancelCalls), [1, 0, 0]);
  assert.equal(waker.cancelWakes({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowId: 'flow-1' }), 0);
  // The remaining wakes are consumed in order, and each turn reports what it consumed.
  assert.equal(waker.admits(plugin('turn-1')), true);
  assert.deepEqual(waker.wakeOf('turn-1'), { contextKey: 'rein-continuation-recovery', flowIds: ['flow-1'] });
  // A wake whose turn already started cannot be withdrawn and stays claimable.
  receipts[2].started = true;
  assert.equal(waker.cancelWakes({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowId: 'flow-2' }), 0);
  assert.equal(waker.admits(plugin('turn-2')), true);
  assert.deepEqual(waker.wakeOf('turn-2'), { contextKey: 'rein-continuation-review', flowIds: ['flow-2'] });
  assert.equal(waker.admits(plugin('turn-3')), false); assert.equal(waker.wakeOf('turn-3'), undefined);
});

test('#350 a wake withdrawn by cancelWakes settles as cancelled without a failure warning', async () => {
  const warnings = [];
  let settle;
  const waker = createWaker({ enqueueSessionEvent: () => ({ cancel: () => true, accepted: Promise.resolve({ ok: true }),
    settled: new Promise(resolve => { settle = resolve; }) }) }, { logger: { warn: message => warnings.push(message) } });
  const failing = createWaker({ enqueueSessionEvent: () => ({ accepted: Promise.resolve({ ok: true }),
    settled: Promise.resolve({ status: 'cancelled', executionStarted: false }) }) }, { logger: { warn: message => warnings.push(`other: ${message}`) } });
  waker.wake({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowIds: ['flow-1'], message: 'review' });
  assert.equal(waker.cancelWakes({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowId: 'flow-1' }), 1);
  settle({ status: 'cancelled', executionStarted: false });
  failing.wake({ sessionKey: ownerA, contextKey: 'rein-continuation-review', flowIds: ['flow-1'], message: 'review' });
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  // Only the wake that was not withdrawn by us reports that it did not complete.
  assert.equal(warnings.length, 1); assert.match(warnings[0], /^other: .*did not complete/);
});

test('a turn keeps its wake verdict for the whole run, and a refused or unstarted wake is released', async () => {
  const plugin = { kind: 'internal_system', sourceTool: 'plugin' };
  let now = 0, receipt;
  const waker = createWaker({ enqueueSessionEvent: () => receipt }, { clock: () => now });
  const turn = runId => ({ runId, agentId: 'main', sessionKey: ownerA, inputProvenance: plugin });
  // A button turn refused at its start stays refused at a later hook, even after a new wake arrives.
  receipt = {};
  assert.equal(waker.admits(turn('click-run')), false);
  now = WAKE_TTL_MS + 1000;
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  assert.equal(waker.admits(turn('click-run')), false, 'the old verdict holds past the pending-wake TTL');
  assert.equal(waker.admits(turn('wake-run')), true, 'the real wake turn still gets its wake');
  // A long-running or retried wake run (same runId; agent_end fires per attempt) keeps its verdict,
  // and a refused run stays refused across attempts even when a new wake is pending.
  now += 30 * 60_000;
  assert.equal(waker.admits(turn('wake-run')), true);
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  assert.equal(waker.admits(turn('click-run')), false, 'a retried attempt of the refused click run cannot take the new wake');
  assert.equal(waker.admits(turn('second-wake-run')), true);
  // A wake the host refuses after enqueueing is released.
  receipt = { accepted: Promise.resolve({ ok: false, error: 'busy' }), settled: new Promise(() => {}) };
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(waker.admits(turn('click-after-refusal')), false);
  // So is one that settled without starting a turn.
  receipt = { accepted: Promise.resolve({ ok: true }), settled: Promise.resolve({ status: 'cancelled', executionStarted: false }) };
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(waker.admits(turn('click-after-unstarted')), false);
  // A started wake is not released by its settlement; only its own turn consumed it.
  receipt = { accepted: Promise.resolve({ ok: true }), settled: Promise.resolve({ status: 'completed', executionStarted: true }) };
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  assert.equal(waker.admits(turn('started-wake')), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(waker.admits(turn('started-wake')), true);
});

test('a change rejects a late success from the old run and the stop allowance survives a restart', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch();
  const changed = await f.call({ action: 'change', flow: flowId, goal: 'Compare five tools', criteria: 'Five tools with sources' });
  assert.equal(changed.phase, 'cancellation_pending'); assert.equal(changed.scopeRevision, 2);
  await f.restart();
  assert.equal(await f.gate('subagents', { action: 'cancel', runId: 'run-1' }), undefined, 'the allowance survives a restart');
  assert.match(f.runtime.beforePromptBuild({}, human).prependContext, /Stop is pending for managed runs run-1/);
  // The old run finishes successfully before the model's cancel lands.
  f.setWait({ status: 'ok', endedAt: 1500, stopReason: 'stop', terminalReply: { disposition: 'visible', text: 'Three tools' } });
  const settled = await f.call({ action: 'status', flow: flowId });
  assert.equal(settled.phase, 'ready'); assert.equal(settled.goal, 'Compare five tools');
  assert.equal(settled.attempts[0].cancellation.status, 'not_needed');
  await assert.rejects(f.call({ action: 'review', flow: flowId, scopeRevision: 2, outcome: 'complete', evidence: 'Old result', effects: 'none' }),
    /current_scope_review_required/);
  assert.equal((await f.gate('subagents', { action: 'cancel', runId: 'run-1' })).block, true);
  const next = await f.call({ action: 'delegate', flow: flowId, instruction: 'Research five tools' });
  assert.equal(next.attempts.length, 2); assert.equal(next.attempts[1].scopeRevision, 2);
});

test('a stop on a run whose wait record is gone ends as outcome_unknown after the deadline grace', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch();
  f.setWait(() => { throw Error('agent run was not found'); });
  const stopped = await f.call({ action: 'stop', flow: flowId });
  assert.equal(stopped.phase, 'cancellation_pending');
  f.setNow(stopped.deadlineAt + 15 * 60_000 - 1); await f.restart();
  assert.equal((await f.call({ action: 'status', flow: flowId })).phase, 'cancellation_pending');
  f.setNow(stopped.deadlineAt + 15 * 60_000); await f.restart();
  const ended = await f.call({ action: 'status', flow: flowId });
  assert.deepEqual([ended.phase, ended.nativeStatus, ended.attempts[0].nativeStatus, ended.attempts[0].cancellation.status],
    ['outcome_unknown', 'failed', 'lost', 'unconfirmed']);
  assert.equal((await f.gate('subagents', { action: 'cancel', runId: 'run-1' })).block, true);
  assert.equal((await f.call({ action: 'status', flow: flowId })).phase, 'outcome_unknown', 'stable on later status');
});

async function missingWaitFlow(t, { priorStop = false, direct = true, firstPost } = {}) {
  const posts = [], wakes = [];
  const f = continuation(t, {
    waker: { wake: wake => wakes.push(wake), wakeOf: runId => runId === 'recovery' ? wakes.at(-1) : undefined },
    reportTransport: direct ? { post: async args => {
      posts.push(args);
      return posts.length === 1 && firstPost ? firstPost : { ts: '17.001' };
    } } : undefined,
  });
  t.after(() => f.runtime.gatewayStop());
  await f.runtime.beforeAgentRun({}, human);
  const flow = await f.launch();
  f.setWait(() => { throw Error('agent run was not found'); });
  const { deadlineAt } = await f.call({ action: priorStop ? 'stop' : 'status', flow });
  const restart = async () => {
    await f.runtime.gatewayStop();
    await f.restart();
    await f.runtime.gatewayStart({}, {});
  };
  return { f, flow, deadlineAt, restart, posts, wakes };
}

for (const priorStop of [false, true]) {
  const kind = priorStop ? 'repeated' : 'first';
  test(`missing native wait after grace: ${kind} human stop records uncertainty without sending`, async t => {
    const { f, flow, deadlineAt, restart, posts, wakes } = await missingWaitFlow(t, { priorStop });
    f.setNow(deadlineAt + 15 * 60_000);
    await restart();
    const stopped = await f.call({ action: 'stop', flow });
    assert.deepEqual([stopped.stopRequested.reason, stopped.phase, stopped.nativeStatus,
      stopped.attempts[0].nativeStatus, stopped.attempts[0].cancellation.status],
      ['stop', 'outcome_unknown', 'failed', 'lost', 'unconfirmed']);
    assert.equal(posts.length, 0);
    assert.equal(stopped.slackReport, undefined);
    await restart();
    await f.runtime.checkDeadlines();
    assert.equal((await f.call({ action: 'status', flow })).phase, 'outcome_unknown');
    assert.equal(posts.length, 0);
    assert.equal(wakes.length, 0);
  });

  test(`missing native wait at expiry: ${kind} human stop keeps cancellation available without a timeout report`, async t => {
    const { f, flow, deadlineAt, restart, posts, wakes } = await missingWaitFlow(t, { priorStop });
    f.setNow(deadlineAt + 1);
    await restart();
    const pending = await f.call({ action: 'stop', flow });
    assert.equal(pending.phase, 'cancellation_pending');
    assert.equal(pending.stopRequested.reason, 'stop');
    await f.runtime.checkDeadlines();
    await restart();
    await f.runtime.checkDeadlines();
    assert.equal(wakes.length, 0);
    assert.equal(f.sqlite.flows.get(flow).stateJson.deadlineNotice, undefined);
    assert.equal(await f.gate('subagents', { action: 'cancel', runId: 'run-1' }), undefined);
    assert.equal((await f.call({ action: 'status', flow })).phase, 'cancellation_pending');
    f.setNow(deadlineAt + 15 * 60_000);
    await f.runtime.checkDeadlines();
    assert.equal((await f.call({ action: 'status', flow })).phase, 'outcome_unknown');
    assert.equal(posts.length, 0);
    assert.equal(wakes.length, 0);
  });
}

test('missing native wait without a human stop keeps the deadline notice and final uncertainty report', async t => {
  const { f, flow, deadlineAt, restart, posts, wakes } = await missingWaitFlow(t);
  const sibling = await f.launch('run-2', 'agent:research:subagent:child-2');
  await f.call({ action: 'stop', flow: sibling });
  f.setNow(deadlineAt + 1);
  await restart();
  await f.runtime.checkDeadlines();
  await f.runtime.checkDeadlines();
  assert.deepEqual(wakes.map(wake => wake.contextKey), ['rein-continuation-timeout']);
  assert.deepEqual(wakes[0].flowIds, [flow]);
  assert.match(wakes[0].message, /Report the available work/);
  assert.ok(wakes[0].message.includes(flow));
  assert.ok(!wakes[0].message.includes(sibling));
  assert.ok(f.sqlite.flows.get(flow).stateJson.deadlineNotice);
  assert.equal(posts.length, 0);
  f.setNow(deadlineAt + 15 * 60_000);
  await f.runtime.checkDeadlines();
  await restart();
  const ended = await f.call({ action: 'status', flow });
  assert.equal(ended.stopRequested.reason, 'deadline');
  assert.equal(ended.phase, 'outcome_unknown');
  assert.equal(ended.slackReport.receipt.ts, '17.001');
  assert.equal(posts.length, 1);
  assert.equal(wakes.length, 1);
});

for (const retry of [false, true]) {
  test(`missing native wait on upgrade: a legacy human-stop report waits for explicit ${retry ? 'retry' : 'closure'}`, async t => {
    const { f, flow, deadlineAt, restart, posts } = await missingWaitFlow(t, {
      firstPost: retry ? { rejected: 'channel_not_found' } : { retryAfter: 60 },
    });
    f.setNow(deadlineAt + 15 * 60_000);
    await restart();
    await f.runtime.checkDeadlines();
    const state = f.sqlite.flows.get(flow).stateJson;
    assert.equal(state.slackReport.terminalPhase, 'outcome_unknown');
    // The old controller queued this same report even when the stop came from a human.
    state.stopRequested.reason = 'stop';
    f.setNow(deadlineAt + 17 * 60_000);
    await restart();
    const waiting = await f.call({ action: 'status', flow });
    assert.equal(waiting.phase, 'awaiting_slack_receipt');
    assert.equal(posts.length, 1);
    const result = await f.call({ action: retry ? 'retry_delivery' : 'stop', flow });
    assert.equal(posts.length, retry ? 2 : 1);
    assert.equal(retry ? result.delivery.ts : result.delivery, retry ? '17.001' : 'unconfirmed_closed');
  });
}

test('restart hint for a human stop only asks for private cancellation checks, even without direct delivery', async t => {
  const { f, flow, deadlineAt, restart, wakes } = await missingWaitFlow(t, { priorStop: true, direct: false });
  f.setNow(deadlineAt + 1);
  await restart();
  await restart();
  assert.equal(wakes.length, 1);
  assert.deepEqual(wakes[0].flowIds, [flow]);
  assert.match(wakes[0].message, /rein_continuation status/);
  assert.match(wakes[0].message, /cancellation/);
  assert.doesNotMatch(wakes[0].message, /Report available results/);
  assert.match(wakes[0].message, /NO_REPLY/);
  assert.equal(await f.gate('subagents', { action: 'cancel', runId: 'run-1' }), undefined);
});

test('mixed restart hint keeps a pending human stop separate from reportable work', async t => {
  const { f, flow, restart, wakes, posts } = await missingWaitFlow(t, { priorStop: true });
  const ordinary = await f.launch('run-2', 'agent:research:subagent:child-2');
  await restart();
  assert.equal(wakes.length, 1);
  const wake = wakes[0];
  assert.deepEqual(new Set(wake.flowIds), new Set([flow, ordinary]));
  assert.ok(wake.message.includes('Check cancellation privately for flows ' + flow + '.'));
  assert.ok(wake.message.includes('Report available results only for flows ' + ordinary + '.'));
  assert.equal(await f.gate('subagents', { action: 'cancel', runId: 'run-1' }), undefined);
  assert.equal((await f.gate('subagents', { action: 'cancel', runId: 'run-2' })).block, true);
  // A silent development wake can otherwise post the stopped child's PR through its fallback.
  f.setWait(({ runId }) => ({ runId, status: 'ok', endedAt: 1500,
    terminalReply: { disposition: 'visible', text: 'https://github.com/example/repo/pull/' + (runId === 'run-1' ? 1 : 2) } }));
  assert.equal((await f.call({ action: 'status', flow })).phase, 'stopped');
  assert.equal((await f.call({ action: 'status', flow: ordinary })).phase, 'review');
  assert.deepEqual(await f.runtime.unreportedChildLinks('recovery', ownerA), ['https://github.com/example/repo/pull/2']);
  assert.equal(posts.length, 0);
});

test('an attempt accepted under 2026.9.5 resolves natively: an old pinned task id and no ledger row', async t => {
  const f = continuation(t);
  await f.runtime.beforeAgentRun({}, human);
  const flowId = await f.launch('legacy-run', 'agent:codex:acp:legacy');
  const flow = f.sqlite.flows.get(flowId);
  flow.stateJson.runtime = 'acp'; flow.stateJson.attempts[0].taskId = 'legacy-9.5-task-id';
  const db = new DatabaseSync(join(f.sqlite.stateDir, 'rein-acp', 'continuation.sqlite'));
  db.prepare('DELETE FROM spawns').run(); db.close();
  f.setWait({ status: 'ok', endedAt: 1500, stopReason: 'end_turn' });
  const status = await f.call({ action: 'status', flow: flowId });
  assert.equal(status.phase, 'review'); assert.notEqual(status.notice, 'Accepted run has no current owner-bound native task backing; no retry.');
  assert.equal(status.attempts[0].taskId, 'legacy-run');
  const adopted = await f.runControl.forOwner(ownerA, 'main').resolve('agent:codex:acp:legacy');
  assert.deepEqual([adopted.runtime, adopted.agentId, adopted.status], ['acp', 'codex', 'succeeded']);
  assert.equal(await f.runControl.forOwner(ownerB, 'main').resolve('legacy-run'), undefined);
});

test('without api.runtime.tasks the plugin selects the native RunControl and ledgers accepted spawns', async t => {
  const dir = await stateDir(t), hooks = {}, warnings = [];
  const api = {
    pluginConfig: { enabled: true, taskLoop: true, harnessAgentId: 'codex', cwd: join(dir, 'workspace'),
      channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', botTokenEnvVar: 'SELECTION_SLACK' },
      continuation: { enabled: true } },
    config: { plugins: { entries: { 'rein-acp': { hooks: { allowConversationAccess: true } } } }, tools: { sessions: { visibility: 'tree' } },
      agents: { entries: { main: { sandbox: { mode: 'off' } } } }, acp: { enabled: true, backend: 'acpx', allowedAgents: ['codex'] } },
    runtimeSource: fileURLToPath(new URL('../plugins/rein-acp/index.ts', import.meta.url)),
    logger: { info() {}, warn: message => warnings.push(message) },
    runtime: { state: { resolveStateDir: () => dir }, config: { current: () => ({}) },
      subagent: { waitForRun: async () => ({ status: 'timeout' }) }, system: {}, events: {},
      agent: { session: { listSessionEntries: () => [] } } },
    registerTool() {},
    on(name, handler) { hooks[name] = handler; },
  };
  plugin.register(api);
  assert.ok(warnings.some(message => /using the plugin sqlite FlowStore/.test(message)));
  await hooks.after_tool_call(spawned(), { sessionKey: ownerA, agentId: 'main', toolCallId: 'spawn-1' });
  await hooks.after_tool_call(spawned('run-other'), { sessionKey: ownerA, agentId: 'other-agent', toolCallId: 'spawn-2' });
  await hooks.gateway_stop({}, {});
  const db = new DatabaseSync(join(dir, 'rein-acp', 'continuation.sqlite'));
  assert.deepEqual(db.prepare('SELECT run_id, owner_key, child_session_key, runtime, status FROM spawns').all().map(row => ({ ...row })),
    [{ run_id: 'run-1', owner_key: ownerA, child_session_key: child, runtime: 'subagent', status: null }]);
  db.close();
});

function reinTask(runControl) {
  const options = { channel: config.channel, harnessAgentId: 'codex', cwd: '/tmp/task-loop', additionalChannelIds: ['CDEV0001'] };
  const owner = 'agent:main:slack:channel:cdev0001', src = { ...human, sessionKey: owner, chatId: 'CDEV0001' };
  const runtime = createTaskLoop({ config: options, authorize: async () => true, runControl, timeoutMs: 10 });
  const tool = runtime.toolFactory.create({ agentId: 'main', sessionKey: owner, requesterSenderId: src.senderId, deliveryContext: { ...origin, to: 'channel:' + src.chatId }, config: {}, assertInvocationCurrent() {} });
  const ctx = { runId: src.runId, agentId: 'main', sessionKey: owner, requester: { channel: 'slack', accountId: 'default', senderId: src.senderId } };
  let n = 0;
  return { owner, src, runtime,
    async call(args) {
      const toolCallId = `call-${++n}`, gate = await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, { ...ctx, toolCallId });
      return gate?.block ? gate : (await tool.execute(toolCallId, args)).details;
    },
    cancel: params => runtime.beforeToolCall({ toolName: 'subagents', params }, { ...ctx, toolCallId: `cancel-${++n}` }) };
}

test('rein_task stop on a run that already ended reports it instead of asking for a cancel again', async t => {
  const store = openStore(t, await stateDir(t));
  const waits = { 'run-1': { status: 'ok', endedAt: 900, stopReason: 'stop', livenessState: 'finished' },
    'run-2': { status: 'error', endedAt: 900, stopReason: 'aborted', livenessState: 'finished' } };
  const runControl = createNativeRunControl({ ledger: store.spawns, subagent: { waitForRun: async ({ runId }) => waits[runId] } });
  const r = reinTask(runControl);
  await runControl.recordSpawn(spawned(), { sessionKey: r.owner, agentId: 'main' });
  await runControl.recordSpawn(spawned('run-2', 'agent:research:subagent:child-2'), { sessionKey: r.owner, agentId: 'main' });
  await r.runtime.beforeAgentRun({}, r.src);
  for (let attempt = 0; attempt < 2; attempt++) {
    const ended = await r.call({ action: 'stop', task: 'run-1' });
    assert.deepEqual([ended.status, ended.nativeStatus, ended.replacementAllowed], ['cancellation_failed', 'succeeded', false]);
    assert.match(ended.reason, /already ended \(succeeded\); nothing was cancelled/);
  }
  assert.equal((await r.cancel({ action: 'cancel', runId: 'run-1' })).block, true, 'no cancel is requested for an ended run');
  const cancelled = await r.call({ action: 'stop', task: 'run-2' });
  assert.deepEqual([cancelled.status, cancelled.settled], ['cancelled', true]);
});

test('2026.9.5: a second change in one turn is still refused when the first had no run identity', async () => {
  const owner = 'agent:main:slack:channel:cfixture1', src = { ...human, sessionKey: owner };
  const task = { id: 'task-1', ownerKey: owner, scope: 'session', runtime: 'subagent', status: 'running' };
  const binding = { resolve: async () => ({ ...task }), get: async () => ({ ...task }), cancel: async () => assert.fail('no cancel without a run id') };
  const runtime = createTaskLoop({ config: { channel: config.channel, harnessAgentId: 'codex', cwd: '/tmp/task-loop' }, authorize: async () => true,
    tasks: { async: { runs: { fromToolContext: () => binding, bindSession: () => binding } }, runs: { fromToolContext: () => binding } },
    subagent: { waitForRun: async () => ({ status: 'timeout' }) }, timeoutMs: 10 });
  const tool = runtime.toolFactory.create({ agentId: 'main', sessionKey: owner, requesterSenderId: src.senderId, deliveryContext: { ...origin, to: 'channel:' + src.chatId }, config: {}, assertInvocationCurrent() {} });
  const ctx = { runId: src.runId, agentId: 'main', sessionKey: owner, requester: { channel: 'slack', accountId: 'default', senderId: src.senderId } };
  await runtime.beforeAgentRun({}, src);
  const statuses = [];
  for (const toolCallId of ['c1', 'c2']) {
    const args = { action: 'change', task: 'task-1', goal: 'New goal', criteria: 'New criteria' };
    await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, { ...ctx, toolCallId });
    statuses.push((await tool.execute(toolCallId, args)).details.status);
  }
  assert.deepEqual(statuses, ['cancellation_failed', 'change_already_requested']);
});

test('terminal evidence stays intact across the former summary and error limits', () => {
  const text = 'Partial draft. '.repeat(920) + 'Last paragraph.';
  const error = 'Correction. '.repeat(125) + 'Last reason.';
  const snapshot = terminalFromWait({ status: 'error', endedAt: 5, runId: 'one', error, terminalReply: { disposition: 'visible', text } }, 'one');
  assert.equal(snapshot.status, 'failed');
  assert.equal(snapshot.terminalSummary, text);
  assert.equal(snapshot.error, error);
});
