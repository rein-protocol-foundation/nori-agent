import assert from 'node:assert/strict';
import test from 'node:test';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { validateAcpConfig } from '../plugins/rein-acp/runtime.mjs';
import { answeredDevelopmentTurn, COMPLETION_CHECK_TYPE, validateDevelopmentTurns } from '../plugins/rein-acp/development-turns.mjs';
import { supervisionText } from '../plugins/rein-cmo/member-results.mjs';
import { projectToolResult } from '../plugins/rein-cmo/tool-results.mjs';

const channel = 'CDEVELOP1', senderId = 'UMEMBER01', runId = 'run-1';
const base = { channel: { channelId: 'CTEST001', accountId: 'default', agentId: 'main' }, additionalChannelIds: [channel],
  harnessAgentId: 'codex', cwd: '/srv/dev' };
const source = (chatId = channel) => ({ trigger: 'user', agentId: 'main', accountId: 'default', channel: 'slack', chatId, senderId,
  runId, sessionId: 's', sessionKey: `agent:main:slack:channel:${chatId.toLowerCase()}:thread:100.01` });
const call = (src, toolName, params = {}) => [{ toolName, params }, { ...src, toolCallId: 'c',
  requester: { channel: 'slack', accountId: 'default', senderId } }];
const finalEvent = (answer, extra = []) => ({ runId, supportsFinalPresentation: true, lastAssistantMessage: answer, messages: [
  { role: 'user', content: '现在有哪些稿子等我看？' },
  { role: 'assistant', content: [{ type: 'toolCall', name: 'dispatch_action', arguments: { id: 'rein_cmo_supervise', args: { action: 'status' } } }] },
  { role: 'toolResult', toolName: 'dispatch_action', __openclaw: { runId } },
  ...extra,
  { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: answer }] },
] });

async function admitted(config = base, chatId = channel) {
  const runtime = createTaskLoop({ config, authorize: async () => true });
  const src = source(chatId);
  await runtime.beforeAgentRun({}, src);
  return { runtime, src };
}

test('development turn bounds default to an answered-turn finalize and six host calls, and reject unknown settings', () => {
  assert.deepEqual(validateDevelopmentTurns(undefined), { completionCheck: 'answered', hostToolCalls: 6, wakeHostToolCalls: 2 });
  assert.deepEqual(validateDevelopmentTurns({ completionCheck: 'native' }), { completionCheck: 'native', hostToolCalls: 6, wakeHostToolCalls: 2 });
  assert.deepEqual(validateDevelopmentTurns({ hostToolCalls: 0 }), { completionCheck: 'answered', hostToolCalls: 0, wakeHostToolCalls: 2 });
  for (const bad of [null, [], { completionCheck: 'off' }, { hostToolCalls: -1 }, { hostToolCalls: 65 }, { hostToolCalls: 1.5 }, { other: 1 }])
    assert.throws(() => validateDevelopmentTurns(bad), /rein_development_turns_invalid/);
  const loop = validateAcpConfig({ enabled: true, taskLoop: true, ...base,
    channel: { ...base.channel, workspaceId: 'TWORK0001', botTokenEnvVar: 'SLACK_BOT_TOKEN' } });
  assert.deepEqual(loop.developmentTurns, { completionCheck: 'answered', hostToolCalls: 6, wakeHostToolCalls: 2 });
  assert.throws(() => validateAcpConfig({ enabled: true, ...base, additionalChannelIds: [],
    channel: { ...base.channel, workspaceId: 'TWORK0001', botTokenEnvVar: 'SLACK_BOT_TOKEN' }, developmentTurns: {} }),
  /rein_development_turns_requires_task_loop/);
});

test('an answer is accepted; a progress promise, silence, a saved plan or an earlier check keep the native follow-up', () => {
  assert.equal(answeredDevelopmentTurn(finalEvent('目前队列里有 2 份稿子等你审：……')), true);
  for (const promise of ['我正在查队列，稍后回复。', '这就发图', "I'll check the queue and follow up.", 'Let me look at the drafts.'])
    assert.equal(answeredDevelopmentTurn(finalEvent(promise)), false, promise);
  assert.equal(answeredDevelopmentTurn(finalEvent('NO_REPLY')), false);
  assert.equal(answeredDevelopmentTurn(finalEvent('')), false);
  const plan = { role: 'assistant', content: [{ type: 'toolCall', name: 'progress_card', arguments: { steps: [] } }] };
  const dispatchedPlan = { role: 'assistant', content: [{ type: 'toolCall', name: 'dispatch_action', arguments: { id: 'openclaw:core:progress_card' } }] };
  const check = { role: 'custom', customType: COMPLETION_CHECK_TYPE, content: 'Continue unfinished work…' };
  for (const extra of [plan, dispatchedPlan, check])
    assert.equal(answeredDevelopmentTurn(finalEvent('队列里有 2 份稿子。', [extra])), false);
});

test('the development task loop finalizes an answered human turn unless configured native or outside the channel', async () => {
  const answer = finalEvent('队列里有 2 份稿子等你审。');
  const { runtime, src } = await admitted();
  assert.deepEqual(runtime.beforeAgentFinalize(answer, src), { action: 'finalize' });
  assert.equal(runtime.beforeAgentFinalize(finalEvent('我正在查，稍后回复。'), src), undefined);
  const native = await admitted({ ...base, developmentTurns: { completionCheck: 'native', hostToolCalls: 6 } });
  assert.equal(native.runtime.beforeAgentFinalize(answer, native.src), undefined);
  // The primary task channel is not a development session; its turns keep the native check.
  const primary = await admitted(base, 'CTEST001');
  assert.equal(primary.runtime.beforeAgentFinalize(answer, primary.src), undefined);
});

test('one development request may use a bounded number of host tool calls; other tools and channels are unaffected', async () => {
  const { runtime, src } = await admitted();
  for (let index = 0; index < 6; index++)
    assert.equal(await runtime.beforeToolCall(...call(src, 'exec', { command: 'git log -5' })), undefined);
  assert.equal(await runtime.beforeToolCall(...call(src, 'tool_search', { query: 'cmo' })), undefined);
  const refused = await runtime.beforeToolCall(...call(src, 'read', { path: 'README.md' }));
  assert.equal(refused.block, true);
  assert.match(refused.blockReason, /not an authorization refusal.*6 host tool calls.*Codex ACP.*rein_cmo_delegate/s);
  // A dispatched host call fires the envelope and then the canonical hook; only the canonical call counts.
  const dispatched = await admitted();
  for (let index = 0; index < 6; index++) {
    assert.equal(await dispatched.runtime.beforeToolCall(...call(dispatched.src, 'dispatch_action', { id: 'openclaw:core:exec', args: { command: 'ls' } })), undefined);
    assert.equal(await dispatched.runtime.beforeToolCall(...call(dispatched.src, 'exec', { command: 'ls' })), undefined);
  }
  assert.equal((await dispatched.runtime.beforeToolCall(...call(dispatched.src, 'exec', { command: 'ls' }))).block, true);
  // A new run of the same thread starts a fresh budget.
  await runtime.beforeAgentRun({}, { ...src, runId: 'run-2' });
  assert.equal(await runtime.beforeToolCall(...call({ ...src, runId: 'run-2' }, 'exec', { command: 'ls' })), undefined);
  const off = await admitted({ ...base, developmentTurns: { completionCheck: 'answered', hostToolCalls: 0 } });
  for (let index = 0; index < 10; index++)
    assert.equal(await off.runtime.beforeToolCall(...call(off.src, 'exec', { command: 'ls' })), undefined);
});

test('the development prompt states the call budget and the one-call fact lookup', async () => {
  const { runtime, src } = await admitted();
  const { prependContext } = await runtime.beforePromptBuild({}, src);
  assert.match(prependContext, /at most 6 host tool calls/);
  assert.match(prependContext, /gh pr list --state merged --search <topic>/);
  assert.match(prependContext, /rein_cmo_delegate once/);
  const off = await admitted({ ...base, developmentTurns: { completionCheck: 'answered', hostToolCalls: 0 } });
  assert.doesNotMatch((await off.runtime.beforePromptBuild({}, off.src)).prependContext, /host tool calls\)/);
});

test('the default CMO status view answers a queue question in one call', () => {
  const row = status => ({ id: 'internal', version: 1, currentVersion: 1, body: `正文 ${status}`, status,
    sourceUrl: 'https://github.com/rein-protocol-foundation/nori-agent/pull/409' });
  const raw = { accountId: '12345', lastScanAt: null, paused: false, leads: [], runs: [],
    drafts: [row('published'), row('published'), row('editorial_review')] };
  const text = supervisionText('status', {}, raw, projectToolResult('status', raw, {}));
  assert.match(text, /^我看了 3 篇稿子，暂时没有需要你审核的内容。/);
  assert.doesNotMatch(text, /你需要做|Nori 已/);
  assert.equal(text.match(/· 已发布/g)?.length, 2);
  assert.match(text, /正文 editorial_review · 还没审完/);
  assert.doesNotMatch(text, /请审阅|approve|授权来源|已绑定账号|12345|internal|https:|下一页/);
  // Queue views share a compact summary. Account details have their own view.
  const page = supervisionText('status', { section: 'drafts' }, raw, projectToolResult('status', raw, { section: 'drafts' }));
  assert.equal(page, text);
  const last = supervisionText('status', { offset: 2 }, raw, {});
  assert.match(last, /#3 正文 editorial_review/);
  assert.doesNotMatch(last, /正文 published/);
  assert.equal(supervisionText('status', {}, { ...raw, drafts: [] }, {}), '我看过了，暂时没有需要你审核的稿子。');
  const account = supervisionText('status', { section: 'account' }, raw, {});
  assert.match(account, /已绑定账号，本次没有检查在线登录/);
  assert.doesNotMatch(account, /12345|正文/);
});
