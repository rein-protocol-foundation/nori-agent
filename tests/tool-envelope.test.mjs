// The Tool Search dispatch envelope is tool_call on OpenClaw 2026.9.5 and dispatch_action on v2026.11.13.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DISPATCH_TOOL_NAMES, isDispatchEnvelope, unwrapToolEvent } from '../plugins/rein-acp/tool-envelope.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { createTaskContinuation } from '../plugins/rein-acp/continuation.mjs';

const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' }, harnessAgentId: 'codex', cwd: '/tmp/envelope' };
const owner = 'agent:main:slack:channel:cfixture1';
const human = { runId: 'human-run', agentId: 'main', sessionKey: owner, sessionId: 'source-session', channel: 'slack', accountId: 'default',
  chatId: 'CFIXTURE1', senderId: 'UALICE01', trigger: 'user' };
const toolContext = { runId: 'human-run', agentId: 'main', sessionKey: owner, toolCallId: 'call-1',
  requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } };

test('both dispatch names unwrap to the dispatched core tool; other tools are left as they are', () => {
  assert.deepEqual([...DISPATCH_TOOL_NAMES], ['tool_call', 'dispatch_action']);
  for (const toolName of DISPATCH_TOOL_NAMES) {
    const event = { toolName, params: { id: 'openclaw:core:sessions_spawn', args: { task: 't' } } };
    assert.equal(isDispatchEnvelope(event), true);
    assert.deepEqual(unwrapToolEvent(event), { name: 'sessions_spawn', params: { task: 't' } });
    assert.deepEqual(unwrapToolEvent({ toolName, params: { id: 'skills_read', args: {} } }), { name: 'skills_read', params: {} });
    assert.deepEqual(unwrapToolEvent({ toolName, params: { id: 42 } }), { name: undefined, params: undefined });
  }
  assert.equal(isDispatchEnvelope({ toolName: 'sessions_spawn' }), false);
  assert.deepEqual(unwrapToolEvent({ toolName: 'exec', params: { command: 'ls' } }), { name: 'exec', params: { command: 'ls' } });
});

test('task-loop fixes ACP arguments inside either envelope and keeps the envelope shape', async () => {
  const runtime = createTaskLoop({ config, authorize: async () => true });
  await runtime.beforeAgentRun({}, human);
  for (const toolName of DISPATCH_TOOL_NAMES) {
    const result = await runtime.beforeToolCall({ toolName, params: { id: 'openclaw:core:sessions_spawn', args: { runtime: 'acp', task: 'Develop' } } }, toolContext);
    assert.equal(result.params.id, 'openclaw:core:sessions_spawn');
    assert.deepEqual(result.params.args, { runtime: 'acp', task: 'Develop', agentId: 'codex', cwd: config.cwd, mode: 'run', thread: false, streamTo: 'parent' });
    const denied = await runtime.beforeToolCall({ toolName, params: { id: 'openclaw:core:sessions_spawn', args: { runtime: 'acp', task: 'x', cwd: '/elsewhere' } } }, toolContext);
    assert.equal(denied.block, true);
  }
});

test('continuation reserves launch custody only at the canonical hook, never at either envelope', async () => {
  for (const toolName of DISPATCH_TOOL_NAMES) {
    let flow;
    const flowStore = {
      backend: 'memory',
      create: async (_ctx, { goal, stateJson }) => (flow = { flowId: 'f1', syncMode: 'managed', controllerId: 'rein/task-continuation', ownerKey: owner,
        requesterOrigin: { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1' }, revision: 1, status: 'waiting', goal, stateJson }, structuredClone(flow)),
      get: async () => structuredClone(flow), list: async () => (flow ? [structuredClone(flow)] : []),
      apply: async (_owner, _id, revision, { status, stateJson }) => revision !== flow.revision ? { applied: false, code: 'revision_conflict' }
        : (Object.assign(flow, { status, stateJson: structuredClone(stateJson), revision: revision + 1 }), { applied: true, flow: structuredClone(flow) }),
    };
    const runtime = createTaskContinuation({ config: { ...config, continuation: { maxActiveFlows: 4, maxRuntimeMs: 3_600_000, maxAttempts: 2, maxNoProgress: 2 } },
      flowStore, waker: { wake() {} }, runControl: { backend: 'tasks', forOwner: () => ({ resolve: async () => undefined }) },
      session: { listSessionEntries: () => [{ sessionKey: owner, entry: { sessionId: 'source-session' } }] },
      authorize: async () => true, isNativeChild: () => false, clock: () => 1000 });
    const ctx = { ...human, deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1' }, requesterSenderId: 'UALICE01', assertInvocationCurrent() {} };
    await runtime.beforeAgentRun({}, ctx);
    let n = 0;
    const call = async args => {
      const toolCallId = `c${++n}`;
      await runtime.beforeToolCall({ toolName: 'rein_continuation', params: args }, { ...ctx, toolCallId });
      return (await runtime.toolFactory.create(ctx).execute(toolCallId, args)).details;
    };
    const begun = await call({ action: 'begin', goal: 'g', criteria: 'c', runtime: 'subagent' });
    const prepared = await call({ action: 'delegate', flow: begun.flowId, instruction: 'i' });
    const envelope = await runtime.beforeToolCall({ toolName, params: { id: 'openclaw:core:sessions_spawn', args: { task: prepared.task } } }, { ...ctx, toolCallId: 'spawn-1' });
    assert.equal(envelope, undefined, toolName);
    assert.equal(flow.stateJson.phase, 'prepared', `${toolName} reserves nothing`);
    const canonical = await runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { task: prepared.task } }, { ...ctx, toolCallId: 'spawn-1' });
    assert.equal(canonical.params.mode, 'run');
    assert.equal(flow.stateJson.phase, 'launching');
  }
});
