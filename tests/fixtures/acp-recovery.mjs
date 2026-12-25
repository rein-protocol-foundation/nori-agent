import assert from 'node:assert/strict';
import { createTaskContinuation } from '../../plugins/rein-acp/continuation.mjs';
import { createSqliteWorkerBackend } from '../../plugins/rein-acp/flow-store-backend.mjs';
import { createSqliteFlowStore } from '../../plugins/rein-acp/flow-store-sqlite.mjs';
import { createNativeRunControl } from '../../plugins/rein-acp/run-control.mjs';

const channel = { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' };
export const owner = 'agent:main:slack:channel:cfixture1';
const human = { sessionKey: owner, sessionId: 'source', runId: 'parent', trigger: 'user', agentId: 'main',
  channel: 'slack', accountId: 'default', chatId: channel.channelId, senderId: 'UALICE01', requesterSenderId: 'UALICE01',
  deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1.001' },
  assertInvocationCurrent() {} };

export async function openRecovery(stateDir, { waitForRun = async () => ({ status: 'timeout' }), authorize = async () => true } = {}) {
  const clock = () => 1000;
  const store = createSqliteFlowStore({ stateDir, clock,
    backendModuleUrl: new URL('../../plugins/rein-acp/flow-store-backend.mjs', import.meta.url),
    openSqliteWorkerStore: async ({ databasePath }) => createSqliteWorkerBackend(null, { databasePath }) });
  const runControl = createNativeRunControl({ ledger: store.spawns, clock, subagent: { waitForRun } });
  const wakes = [];
  let emit, calls = 0;
  const runtime = createTaskContinuation({ config: { channel, harnessAgentId: 'codex', cwd: stateDir,
    continuation: { maxActiveFlows: 16, maxRuntimeMs: 3600000, maxAttempts: 4, maxNoProgress: 2 } },
    flowStore: store, runControl, clock, authorize, isNativeChild: () => false,
    events: { onAgentEvent(listener) { emit = listener; return () => { emit = undefined; }; } },
    session: { listSessionEntries: () => [{ sessionKey: owner, entry: { sessionId: human.sessionId } }] },
    waker: { wake(event) { wakes.push(event); } } });
  await runtime.beforeAgentRun({}, human);
  async function call(args) {
    const toolCallId = `call-${++calls}`;
    const gate = await runtime.beforeToolCall({ toolName: 'rein_continuation', params: args }, { ...human, toolCallId });
    if (gate?.block) throw Error(gate.blockReason);
    return (await runtime.toolFactory.create(human).execute(toolCallId, args)).details;
  }
  return { store, call, wakes, close: () => runtime.gatewayStop(),
    async launch(runId) {
      const { flowId: flow } = await call({ action: 'begin', goal: 'Check fixture', criteria: 'Tests pass', runtime: 'acp' });
      const prepared = await call({ action: 'delegate', flow, instruction: 'Run synthetic checks' });
      const ctx = { ...human, toolCallId: `spawn-${runId}` };
      const event = { toolName: 'sessions_spawn', params: { runtime: 'acp', task: prepared.spawnTask } };
      assert.equal((await runtime.beforeToolCall(event, ctx))?.block, undefined);
      const accepted = { ...event, result: { details: { status: 'accepted', runId, childSessionKey: `agent:codex:acp:${runId}` } } };
      await runControl.recordSpawn(accepted, ctx);
      await runtime.afterToolCall(accepted, ctx);
      return flow;
    },
    settle(runId) {
      emit({ runId, stream: 'lifecycle', sessionKey: `agent:codex:acp:${runId}`, agentId: 'codex',
        data: { phase: 'end', executionSettled: true, endedAt: 1000 } });
    },
  };
}
