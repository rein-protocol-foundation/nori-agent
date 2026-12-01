import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskFlowStore, FLOW_CONTROLLER } from '../plugins/rein-acp/flow-store.mjs';
import { createWaker } from '../plugins/rein-acp/waker.mjs';
import { createTaskRunControl } from '../plugins/rein-acp/run-control.mjs';
import { createTaskContinuation } from '../plugins/rein-acp/continuation.mjs';

const ownerA = 'agent:main:slack:channel:cfixture1', ownerB = 'agent:main:slack:channel:cother001';
const origin = { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1.001' };
const copy = value => value && structuredClone(value);

// Synthetic native managed-Flow runtime with per-owner bindings and revision checks.
function nativeTasks() {
  const flows = new Map(), calls = [];
  let next = 0;
  const binding = (owner, requesterOrigin) => {
    const own = () => [...flows.values()].filter(flow => flow.ownerKey === owner);
    const write = status => async args => {
      calls.push({ owner, status, args: copy(args) });
      const flow = flows.get(args.flowId);
      if (!flow || flow.ownerKey !== owner) return { applied: false, code: 'not_found' };
      if (flow.revision !== args.expectedRevision) return { applied: false, code: 'revision_conflict', current: copy(flow) };
      // Native rules: setWaiting clears endedAt; finish/fail keep a supplied endedAt and clear waitJson.
      Object.assign(flow, { status, stateJson: copy(args.stateJson), revision: flow.revision + 1,
        ...Object.fromEntries(['currentStep', 'waitJson'].filter(key => key in args).map(key => [key, copy(args[key])])),
        endedAt: status === 'waiting' ? undefined : args.endedAt ?? 5000, ...(status === 'waiting' ? {} : { waitJson: undefined }) });
      return { applied: true, flow: copy(flow) };
    };
    return {
      get: async id => copy(own().find(flow => flow.flowId === id)), list: async () => own().map(copy),
      createManaged: async args => {
        const flow = { ...copy(args), flowId: `flow-${++next}`, syncMode: 'managed', ownerKey: owner, requesterOrigin: copy(requesterOrigin), revision: 1 };
        flows.set(flow.flowId, flow); calls.push({ owner, create: copy(args) }); return copy(flow);
      },
      setWaiting: write('waiting'), finish: write('succeeded'), fail: write('failed'),
      runTask: async args => { calls.push({ owner, runTask: copy(args) }); return { created: true }; },
    };
  };
  const tasks = { async: { managedFlows: { bindSession: ({ sessionKey }) => binding(sessionKey), fromToolContext: ctx => binding(ctx.sessionKey, ctx.deliveryContext) } } };
  return { tasks, flows, calls };
}

// Contract every FlowStore backend must meet. PR-2's sqlite backend runs the same checks.
async function flowStoreContract(store) {
  const stateJson = { version: 1, goal: 'Compare tools', phase: 'ready' };
  const created = await store.create({ sessionKey: ownerA, deliveryContext: origin }, { goal: 'Compare tools', stateJson });
  assert.equal(created.status, 'waiting'); assert.equal(created.controllerId, FLOW_CONTROLLER);
  assert.equal(created.ownerKey, ownerA); assert.equal(created.revision, 1); assert.deepEqual(created.stateJson, stateJson);
  assert.equal(created.syncMode, 'managed'); assert.deepEqual(created.requesterOrigin, origin);
  // Owner isolation: another owner neither lists nor reads the Flow.
  assert.deepEqual((await store.list(ownerA)).map(flow => flow.flowId), [created.flowId]);
  assert.deepEqual(await store.list(ownerB), []);
  assert.equal(await store.get(ownerB, created.flowId), undefined);
  const other = await store.apply(ownerB, created.flowId, 1, { status: 'failed', stateJson: { ...stateJson, phase: 'foreign' } });
  assert.equal(other.applied, false); assert.equal(other.code, 'not_found');
  assert.deepEqual(await store.get(ownerA, created.flowId), created, 'a foreign write changes nothing');
  // Compare-and-set.
  const waiting = await store.apply(ownerA, created.flowId, 1, { status: 'waiting', stateJson: { ...stateJson, phase: 'prepared' }, currentStep: 'prepared', waitJson: { reason: 'prepared' } });
  assert.equal(waiting.applied, true); assert.equal(waiting.flow.revision, 2); assert.equal(waiting.flow.currentStep, 'prepared');
  const stale = await store.apply(ownerA, created.flowId, 1, { status: 'succeeded', stateJson });
  assert.equal(stale.applied, false); assert.equal(stale.code, 'revision_conflict');
  assert.equal((await store.get(ownerA, created.flowId)).stateJson.phase, 'prepared');
  const done = await store.apply(ownerA, created.flowId, 2, { status: 'succeeded', stateJson: { ...stateJson, phase: 'complete' }, endedAt: 1234 });
  assert.equal(done.applied, true); assert.equal(done.flow.status, 'succeeded'); assert.equal(done.flow.revision, 3);
  assert.equal(done.flow.endedAt, 1234); assert.equal(done.flow.waitJson, undefined);
  // Same-status writes on a terminal Flow (lifecycle receipts) keep the supplied endedAt.
  const receipt = await store.apply(ownerA, created.flowId, 3, { status: 'succeeded', stateJson: { ...stateJson, phase: 'complete', receipt: 1 }, endedAt: done.flow.endedAt });
  assert.equal(receipt.applied, true); assert.equal(receipt.flow.endedAt, 1234); assert.equal(receipt.flow.stateJson.receipt, 1);
  await assert.rejects(store.apply(ownerA, created.flowId, 4, { status: 'lost', stateJson }), /status_unsupported/);
  return created;
}

test('TaskFlow FlowStore meets the FlowStore contract', async () => {
  const native = nativeTasks();
  const store = createTaskFlowStore(native.tasks);
  assert.equal(store.backend, 'taskflow');
  await flowStoreContract(store);
});

test('TaskFlow FlowStore forwards exactly the native managed-Flow calls', async () => {
  const native = nativeTasks(), store = createTaskFlowStore(native.tasks);
  const flow = await store.create({ sessionKey: ownerA, deliveryContext: origin }, { goal: 'g', stateJson: { version: 1 } });
  assert.deepEqual(native.calls[0], { owner: ownerA, create: { controllerId: 'rein/task-continuation', goal: 'g', status: 'waiting', stateJson: { version: 1 } } });
  // Only the supplied optional keys reach the native writer; an explicit undefined stays present.
  await store.apply(ownerA, flow.flowId, 1, { status: 'waiting', stateJson: {}, currentStep: 'a', waitJson: { reason: 'a' } });
  await store.apply(ownerA, flow.flowId, 2, { status: 'failed', stateJson: {}, endedAt: undefined });
  await store.apply(ownerA, flow.flowId, 3, { status: 'succeeded', stateJson: {} });
  assert.deepEqual(native.calls.slice(1).map(call => [call.status, Object.keys(call.args).sort()]), [
    ['waiting', ['currentStep', 'expectedRevision', 'flowId', 'stateJson', 'waitJson']],
    ['failed', ['endedAt', 'expectedRevision', 'flowId', 'stateJson']],
    ['succeeded', ['expectedRevision', 'flowId', 'stateJson']],
  ]);
  assert.deepEqual(await store.linkRun(ownerA, { flowId: flow.flowId, runId: 'r' }), { created: true });
  assert.deepEqual(native.calls.at(-1), { owner: ownerA, runTask: { flowId: flow.flowId, runId: 'r' } });
});

test('Waker uses requestHeartbeat when present, with the unchanged 2026.9.5 calls', () => {
  const events = [], wakes = [];
  const waker = createWaker({ enqueueSystemEvent: (text, options) => events.push({ text, options }), requestHeartbeat: options => wakes.push(options),
    enqueueSessionEvent: () => assert.fail('session events must not be used while heartbeat exists') });
  assert.equal(waker.mode(), 'heartbeat');
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'rein-continuation-recovery', deliveryContext: origin, message: 'Reconcile flows' });
  assert.deepEqual(events, [{ text: 'Reconcile flows', options: { sessionKey: ownerA, agentId: 'main', contextKey: 'rein-continuation-recovery', deliveryContext: origin } }]);
  assert.deepEqual(wakes, [{ source: 'background-task', intent: 'immediate', reason: 'rein-continuation-recovery', agentId: 'main', sessionKey: ownerA }]);
});

test('Waker falls back to enqueueSessionEvent when requestHeartbeat is gone', async () => {
  const sent = [], warnings = [];
  const system = { enqueueSystemEvent: () => assert.fail('passive system events do not wake the owner'),
    enqueueSessionEvent: (text, options) => { sent.push({ text, options }); return { id: 'e1', accepted: Promise.resolve({ ok: true }), settled: Promise.resolve({ status: 'completed' }) }; } };
  const waker = createWaker(system, { logger: { warn: message => warnings.push(message) } });
  assert.equal(waker.mode(), 'session_event');
  const receipt = waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'rein-continuation-review', deliveryContext: origin, message: 'Review' });
  assert.equal(receipt.id, 'e1');
  assert.deepEqual(sent, [{ text: 'Review', options: { agentId: 'main', sessionKey: ownerA, contextKey: 'rein-continuation-review', deliveryContext: origin } }]);
  // A refused or failed follow-up is logged once per wake and never becomes an unhandled rejection.
  system.enqueueSessionEvent = () => ({ id: 'e2', accepted: Promise.resolve({ ok: false, error: 'session missing' }), settled: Promise.reject(Error('run failed')) });
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  system.enqueueSessionEvent = () => ({ id: 'e3', accepted: Promise.resolve({ ok: true }), settled: Promise.resolve({ status: 'failed', error: 'model error' }) });
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  system.enqueueSessionEvent = () => ({ id: 'e4', accepted: Promise.reject(Error('closed')), settled: Promise.reject(Error('closed')) });
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warnings.length, 3, warnings.join('\n'));
  assert.match(warnings[0], /session missing/); assert.match(warnings.join('\n'), /model error/); assert.match(warnings.join('\n'), /closed/);
  // A synchronous refusal reaches the caller, as on the heartbeat path.
  system.enqueueSessionEvent = () => { throw Error('agent unknown'); };
  assert.throws(() => waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' }), /agent unknown/);
  assert.equal(createWaker({}).mode(), 'none');
  // Detection happens per call, so a host that regains heartbeat uses it again.
  const wakes = [];
  Object.assign(system, { enqueueSystemEvent() {}, requestHeartbeat: options => wakes.push(options) });
  waker.wake({ agentId: 'main', sessionKey: ownerA, contextKey: 'k', message: 'm' });
  assert.equal(waker.mode(), 'heartbeat'); assert.equal(wakes.length, 1);
});

test('RunControl binds native run lookups and cancellation to the owner or tool context', async () => {
  const calls = [];
  const tasks = {
    async: { runs: {
      bindSession: scope => ({ resolve: async token => (calls.push(['resolve', scope, token]), { id: 't' }) }),
      fromToolContext: ctx => ({ resolve: async token => (calls.push(['ctx-resolve', ctx.sessionKey, token]), { id: 't' }),
        get: async id => (calls.push(['ctx-get', ctx.sessionKey, id]), { id }) }),
    } },
    runs: {
      bindSession: scope => ({ cancel: async args => (calls.push(['cancel', scope, args]), { cancelled: true }) }),
      fromToolContext: ctx => ({ cancel: async args => (calls.push(['ctx-cancel', ctx.sessionKey, args]), { cancelled: true }) }),
    },
  };
  const control = createTaskRunControl({ tasks, subagent: { waitForRun: async args => (calls.push(['wait', args]), { status: 'ok' }) } });
  assert.equal(control.backend, 'tasks');
  await control.forOwner(ownerA, 'main').resolve('run-1');
  await control.forOwner(ownerA, 'main').cancel({ taskId: 't', cfg: {} });
  const bound = control.fromToolContext({ sessionKey: ownerB });
  await bound.resolve('run-2'); await bound.get('t2'); await bound.cancel({ taskId: 't2' });
  assert.deepEqual(await control.waitForRun({ runId: 'run-1', timeoutMs: 1000 }), { status: 'ok' });
  assert.deepEqual(calls, [
    ['resolve', { sessionKey: ownerA, agentId: 'main' }, 'run-1'], ['cancel', { sessionKey: ownerA, agentId: 'main' }, { taskId: 't', cfg: {} }],
    ['ctx-resolve', ownerB, 'run-2'], ['ctx-get', ownerB, 't2'], ['ctx-cancel', ownerB, { taskId: 't2' }],
    ['wait', { runId: 'run-1', timeoutMs: 1000 }],
  ]);
  // Construction alone never touches the host runtime (it can be absent).
  assert.doesNotThrow(() => createTaskRunControl({}));
});

// Continuation wired only through adapters, with no native Tasks runtime: restart recovery
// marks and wakes a waiting Flow once, skips completed Flows, and wakes via session events.
test('continuation restart recovery runs through FlowStore and a session-event Waker without native Tasks', async () => {
  const native = nativeTasks(), store = createTaskFlowStore(native.tasks), applied = [];
  const flowStore = { ...store, apply: (...args) => (applied.push(args[3].status), store.apply(...args)) };
  const sent = [];
  const system = { enqueueSessionEvent: (text, options) => { sent.push({ text, options }); return { accepted: Promise.resolve({ ok: true }), settled: Promise.resolve({}) }; } };
  const source = { sessionKey: ownerA, sessionId: 'source-session', agentId: 'main', channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1', senderId: 'UALICE01' };
  const state = phase => ({ version: 1, source, goal: 'g', criteria: 'c', runtime: 'subagent', scopeRevision: 1, phase,
    createdAt: 1, deadlineAt: 10_000, attempts: [], stopRequested: null, pendingChange: null, report: null });
  const waiting = await flowStore.create({ sessionKey: ownerA, deliveryContext: origin }, { goal: 'g', stateJson: state('ready') });
  const done = await flowStore.create({ sessionKey: ownerA, deliveryContext: origin }, { goal: 'g', stateJson: state('complete') });
  await store.apply(ownerA, done.flowId, 1, { status: 'succeeded', stateJson: state('complete') });
  const make = () => createTaskContinuation({
    config: { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' },
      continuation: { maxActiveFlows: 4, maxRuntimeMs: 3_600_000, maxAttempts: 2, maxNoProgress: 2 }, harnessAgentId: 'codex', cwd: '/tmp/c' },
    flowStore, waker: createWaker(system), runControl: createTaskRunControl({}),
    session: { listSessionEntries: () => [{ sessionKey: ownerA, entry: { sessionId: 'source-session' } }] },
    authorize: async () => true, isNativeChild: () => false, clock: () => 1000 });
  for (let restart = 0; restart < 2; restart++) {
    const runtime = make();
    await runtime.gatewayStart({}, {});
    await runtime.gatewayStop();
  }
  assert.equal(sent.length, 1, 'a waiting Flow wakes at most once across restarts');
  assert.equal(sent[0].options.contextKey, 'rein-continuation-recovery');
  assert.equal(sent[0].options.sessionKey, ownerA); assert.deepEqual(sent[0].options.deliveryContext, origin);
  assert.match(sent[0].text, new RegExp(waiting.flowId)); assert.doesNotMatch(sent[0].text, new RegExp(`${done.flowId}\\b`));
  assert.deepEqual(applied, ['waiting'], 'only the recovery marker was written');
  assert.deepEqual((await flowStore.get(ownerA, waiting.flowId)).stateJson.recoveryWake, { at: 1000 });
  assert.equal((await flowStore.get(ownerA, done.flowId)).revision, 2, 'a completed Flow is never touched');
});
