// Native RunControl: the backend used when OpenClaw has no `api.runtime.tasks` (v2026.11.5 and later).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createNativeRunControl, terminalFromWait, MODEL_CANCEL_REQUIRED } from '../plugins/rein-acp/run-control.mjs';
import { createSqliteWorkerBackend } from '../plugins/rein-acp/flow-store-backend.mjs';
import { createSqliteFlowStore } from '../plugins/rein-acp/flow-store-sqlite.mjs';
import { createTaskContinuation } from '../plugins/rein-acp/continuation.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { createWakeGuard, isBackgroundWake } from '../plugins/rein-acp/wake-guard.mjs';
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
  const fact = (runId, outcome, sessionKey = child) => ({ runId, outcome, endedAt: 700, identities: [{ runId, sessionKey }, {}] });
  await runControl.observeLifecycle(fact('run-1', 'failed'));
  await runControl.recordSpawn(spawned(), { sessionKey: ownerA, agentId: 'main' });
  assert.deepEqual((({ status, endedAt, startedAt }) => ({ status, endedAt, startedAt }))(await runControl.forOwner(ownerA, 'main').resolve('run-1')),
    { status: 'failed', endedAt: 700, startedAt: undefined }, 'the receipt was recorded after the run ended');
  await runControl.recordSpawn(spawned('run-2', 'agent:codex:acp:two', { runtime: 'acp' }), { sessionKey: ownerA, agentId: 'main' });
  await runControl.observeLifecycle(fact('run-2', 'cancelled', 'agent:codex:acp:foreign'));
  assert.equal((await runControl.forOwner(ownerA, 'main').resolve('run-2')).status, 'running', 'a fact for another child is ignored');
  await runControl.observeLifecycle(fact('run-2', 'blocked', 'agent:codex:acp:two'));
  const blocked = await runControl.forOwner(ownerA, 'main').resolve('agent:codex:acp:two');
  assert.deepEqual([blocked.status, blocked.terminalOutcome, blocked.runtime, blocked.agentId], ['succeeded', 'blocked', 'acp', 'codex']);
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
function continuation(t) {
  const sqlite = sqliteFlowBinding({ owner: ownerA, origin, clock: () => 1000 });
  let wait = { status: 'timeout' }, calls = 0;
  const runControl = createNativeRunControl({ ledger: sqlite.flowStore.spawns, clock: () => 1000, subagent: { waitForRun: async () => wait } });
  const runtime = createTaskContinuation({ config, flowStore: sqlite.flowStore, runControl, clock: () => 1000,
    waker: { wake() {} }, session: { listSessionEntries: () => [{ sessionKey: ownerA, entry: { sessionId: 'source-session' } }] },
    authorize: async () => true, isNativeChild: () => false });
  t.after(() => sqlite.flowStore.close());
  const f = {
    runtime, runControl, setWait(value) { wait = value; },
    async call(args, ctx = human) {
      const toolCallId = `call-${++calls}`;
      await runtime.beforeToolCall({ toolName: 'rein_continuation', params: args }, { ...ctx, toolCallId });
      return (await runtime.toolFactory.create(ctx).execute(toolCallId, args)).details;
    },
    gate: (toolName, params, ctx = human) => runtime.beforeToolCall({ toolName, params }, { ...ctx, toolCallId: `gate-${++calls}` }),
    async launch(runId = 'run-1', childSessionKey = child) {
      const begun = await f.call({ action: 'begin', goal: 'Compare tools', criteria: 'Three tools with sources', runtime: 'subagent' });
      const prepared = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Research the tools' });
      const ctx = { ...human, toolCallId: `spawn-${++calls}` }, event = { toolName: 'sessions_spawn', params: { task: prepared.task } };
      assert.equal((await runtime.beforeToolCall(event, ctx))?.block, undefined);
      const accepted = { ...event, result: { details: { status: 'accepted', runId, childSessionKey } } };
      // index.ts ledgers the receipt before continuation reconciles it.
      await runControl.recordSpawn(accepted, ctx);
      await runtime.afterToolCall(accepted, ctx);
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

// rein_task on the native RunControl, in a development channel where subagents is otherwise denied.
test('rein_task stop and change ask for the exact native cancel, which the development channel then allows', async t => {
  const store = openStore(t, await stateDir(t));
  let wait = { status: 'timeout' };
  const runControl = createNativeRunControl({ ledger: store.spawns, subagent: { waitForRun: async () => wait } });
  const options = { channel: config.channel, harnessAgentId: 'codex', cwd: '/tmp/task-loop', additionalChannelIds: ['CDEV0001'] };
  const owner = 'agent:main:slack:channel:cdev0001';
  const src = { ...human, sessionKey: owner, chatId: 'CDEV0001' };
  const runtime = createTaskLoop({ config: options, authorize: async () => true, runControl, timeoutMs: 10 });
  const tool = runtime.toolFactory.create({ agentId: 'main', sessionKey: owner, requesterSenderId: src.senderId, config: {}, assertInvocationCurrent() {} });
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
  for (const params of [{ action: 'cancel', runId: 'run-2' }, { action: 'cancel', runIds: ['run-1'] }, { action: 'cancel', runId: 'run-1', taskId: 'run-1' }, { action: 'list' }])
    assert.equal((await cancel(params)).block, true, JSON.stringify(params));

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

test('plugin session-event wakes are admitted like background-task wakes, and the wake guard covers them', async t => {
  const plugin = { kind: 'internal_system', sourceTool: 'plugin' };
  assert.equal(isBackgroundWake({ inputProvenance: plugin }), true);
  assert.equal(isBackgroundWake({ inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } }), true);
  assert.equal(isBackgroundWake({ inputProvenance: { kind: 'internal_system', sourceTool: 'cron' } }), false);
  const guard = createWakeGuard({ limit: 20000, applies: () => true });
  const messages = [{ role: 'assistant', usage: { input: 30000 } }];
  assert.equal(guard({ messages }, { inputProvenance: plugin }).reason, 'rein_wake_context_limit');

  const f = continuation(t);
  const wake = { runId: 'wake-run', agentId: 'main', sessionKey: ownerA, sessionId: 'source-session', inputProvenance: plugin };
  await f.runtime.beforeAgentRun({}, wake);
  assert.match(f.runtime.beforePromptBuild({}, wake).prependContext, /Native continuation is enabled/);
  const other = { ...wake, runId: 'other-run', inputProvenance: { kind: 'internal_system', sourceTool: 'cron' } };
  await f.runtime.beforeAgentRun({}, other);
  assert.equal(f.runtime.beforePromptBuild({}, other), undefined);

  const options = { ...config, additionalChannelIds: ['CDEV0001'] };
  const loop = createTaskLoop({ config: options, authorize: async () => true, runControl: f.runControl });
  const ctx = { ...wake, sessionKey: 'agent:main:slack:channel:cdev0001:thread:1.001' };
  assert.match((await loop.beforePromptBuild({}, ctx)).prependContext, /For a settled ACP flow/);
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
