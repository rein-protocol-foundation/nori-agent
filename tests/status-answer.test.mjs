import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlackParticipation } from '../plugins/rein-slack-participation/slack-participation.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';

const channel = 'CFIXTURE1', runId = 'fixture-run';
const ctx = { trigger: 'user', agentId: 'main', accountId: 'default', channel: 'slack', chatId: channel,
  senderId: 'UFIXTURE1', runId, sessionKey: 'agent:main:slack:channel:cfixture1:thread:1.1' };
const config = { channel: { accountId: 'default', channelId: 'CTEST001', agentId: 'main' }, additionalChannelIds: [channel], selfStatus: { timeZone: 'America/Los_Angeles' },
  // These cases cover grounded status presentations only; development-turns.test.mjs covers the answered-turn rule.
  developmentTurns: { completionCheck: 'native', hostToolCalls: 0 } };
const data = details => ({ role: 'toolResult', toolName: 'dispatch_action', __openclaw: { runId },
  details: { tool: { id: 'openclaw:rein-acp:rein_self_status' }, result: { details } } });
const event = (question, result, answer) => ({ runId, supportsFinalPresentation: true, lastAssistantMessage: answer,
  messages: [{ role: 'user', content: question }, result, { role: 'assistant', content: answer }] });
const clock = () => Date.parse('2026-12-02T12:00:00-08:00');
const timeZone = config.selfStatus.timeZone;
const usage = data({ action: 'usage_summary', timeZone, from: '2026-12-01', to: '2026-12-01', totals: { promptTokens: 1200, output: 34 } });

test('the admitted interactive turn finalizes its grounded answer before the native plan check', async () => {
  const runtime = createTaskLoop({ config, clock, authorize: async () => true });
  const e = event('Nori, 昨天 token 用了多少？', usage, '昨天用了 1,234 tokens。');
  assert.equal(runtime.beforeAgentFinalize(e, ctx), undefined);
  await runtime.beforeAgentRun({}, ctx);
  assert.match(runtime.beforeAgentFinalize(e, ctx).finalPresentation.blocks[0].text, /1,234 tokens/);
  const mention = event('<@UFIXTURE1> (Nori)，昨天 token 用了多少？', usage, '输入 1200');
  assert.match(runtime.beforeAgentFinalize(mention, ctx).finalPresentation.blocks[0].text, /1,234 tokens/);
  for (const other of [event('昨天 token 用了多少？然后帮我排查原因', usage, e.lastAssistantMessage),
    event('今天 token 用了多少？', usage, '昨天用了 1,234 tokens'),
    event('昨天 token 用了多少？', { ...usage, __openclaw: { runId: 'older' } }, e.lastAssistantMessage),
    event('昨天 token 用了多少？', { ...usage, isError: true }, e.lastAssistantMessage)])
    assert.equal(runtime.beforeAgentFinalize(other, ctx), undefined);
});

test('compact list dispatch with truncated details yields only names, schedules and enablement', async () => {
  const discarded = [];
  const runtime = createTaskLoop({ config, clock, authorize: async () => true, cronReplies: { discard: id => discarded.push(id) } });
  await runtime.beforeAgentRun({}, ctx);
  const jobs = [{ name: 'daily', schedule: { kind: 'cron', expr: '0 9 * * *', tz: 'America/Los_Angeles' },
    enabled: true, lastRunError: 'private diagnostic' }];
  const result = { ...usage, details: { persistedDetailsTruncated: true }, content: [{ type: 'text', text: JSON.stringify({
    tool: { id: 'openclaw:core:automations' }, result: { content: [{ text: JSON.stringify({ jobs, offset: 0, hasMore: false }) }] },
  }) }] };
  const e = event('Nori，现在都有哪些定时任务？', result, '每天执行 daily。');
  const reply = runtime.beforeAgentFinalize(e, ctx);
  assert.equal(reply.action, 'finalize');
  assert.deepEqual(reply.finalPresentation.blocks[0].rows, [['daily', '0 9 * * * America/Los_Angeles', '启用']]);
  assert.deepEqual(discarded, [runId]);
  assert.equal(runtime.beforeAgentFinalize(event('为什么 daily 失败？', result, 'daily'), ctx), undefined);
});

test('a receipt request needs current same-date evidence; unapproved destinations see the original delivery status', async () => {
  const runtime = createTaskLoop({ config, clock, authorize: async () => true });
  await runtime.beforeAgentRun({}, ctx);
  const fact = { action: 'receipt_status', date: '2026-12-01', timeZone, receipts: [{ status: 'sent', channelId: 'CORIGIN01', imageAvailable: true }] };
  const make = result => event('怎么不把 token 小票发我？', result, '这就发图');
  assert.equal(runtime.beforeAgentFinalize(make(usage), ctx), undefined);
  const outcome = runtime.beforeAgentFinalize(make(data(fact)), ctx);
  assert.match(outcome.finalPresentation.blocks[0].text, /CORIGIN01.*当前线程未附图/);
  assert.equal(runtime.beforeAgentFinalize(make(data({ ...fact, date: '2026-11-30' })), ctx), undefined);
});

test('uncertain development usage question starts a turn while conversation and mentions stay silent', async () => {
  const scope = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: channel, agentId: 'main' };
  const gate = createSlackParticipation({ policy: { enabled: true, duties: 'Development support', channels: [scope] },
    isDevelopmentChannel: () => true, allowPaidJev: true, decisions: { evaluate: async () => ({
      status: 'ok', result: { answers: { dutyRelevant: { type: 'boolean', probabilityTrue: .55 },
        helpful: { type: 'boolean', probabilityTrue: .58 } } },
    }) } });
  const input = { Provider: 'slack', Surface: 'slack', AccountId: 'default', GroupSpace: scope.workspaceId,
    NativeChannelId: channel, AgentId: 'main', ChatType: 'channel', ChatId: channel, SenderId: ctx.senderId,
    WasMentioned: false, SessionKey: ctx.sessionKey, InboundAccessAuthorized: true };
  const decide = (id, CommandBody, extra) => gate.evaluate({ ...input, MessageSid: id, CommandBody, ...extra });
  assert.equal((await decide('1.1', '昨天 token 用了多少？')).action, 'native');
  assert.equal((await decide('1.2', '基本没用多少 token')).action, 'silence');
  assert.equal((await decide('1.4', '昨天 token 用了多少？', { MentionedUserIds: ['UOTHER01'] })).action, 'silence');
  assert.equal((await decide('1.3', '昨天 token 用了多少？', { ChannelContext: { chat: { mentionStripPatterns: ['other'] } } })).action, 'silence');
});
