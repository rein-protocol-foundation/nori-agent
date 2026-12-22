import test from 'node:test';
import assert from 'node:assert/strict';
import { schedulingTurn } from '../packages/slack-trust/slack-queued-turn.mjs';
import { scheduleChannelFor } from '../packages/slack-trust/slack-development.mjs';
import { scheduleInThread } from '../packages/slack-trust/scheduled-development.mjs';
import presentation from '../plugins/rein-reply-presentation/index.mjs';

const slack = { channels: { '*': {}, CFIXTURE1: {} } };
const raw = { runId: 'first', trigger: 'user', agentId: 'main', channel: 'slack', accountId: 'default',
  messageProvider: 'slack', senderId: 'UOWNER01', chatId: 'cfixture1:thread:123.456',
  sessionKey: 'agent:main:slack:channel:cfixture1:thread:123.456' };
const scopes = [{ channelId: '*', agentId: 'main', accountId: 'default', workspaceId: 'TTEST01' }];
const job = { name: 'Reminder', sessionTarget: 'current', schedule: { kind: 'at', at: '2099-03-14T10:30:00-07:00' },
  payload: { kind: 'agentTurn', message: 'Remind the owner to share the approved text manually.' } };

test('queued user keeps the exact Slack thread through schedule selection and isolated delivery', () => {
  assert.equal(scheduleChannelFor(scopes, raw), null);
  for (const config of [slack, { channels: { '*': {} } }, { channels: { CFIXTURE1: {} } }]) {
    const source = schedulingTurn(raw, config);
    assert.equal(scheduleChannelFor(scopes, source).channelId, 'CFIXTURE1');
    const result = scheduleInThread({ source, job, action: 'add' });
    assert.equal(result.sessionTarget, 'isolated');
    assert.deepEqual(result.payload.toolsAllow, []);
    assert.deepEqual(result.delivery, { mode: 'announce', channel: 'slack', accountId: 'default',
      to: 'channel:CFIXTURE1', threadId: '123.456' });
    for (const patch of [{ delivery: { to: 'channel:COTHER01' } }, { sessionTarget: 'main' },
      { payload: { ...job.payload, toolsAllow: ['exec'] } }, { schedule: { kind: 'every' } }]) {
      assert.throws(() => scheduleInThread({ source, job: { ...job, ...patch }, action: 'add' }));
    }
  }
  assert.equal(schedulingTurn(raw, { channels: {} }), raw);
  for (const patch of [{ trigger: 'cron' }, { inputProvenance: { kind: 'internal_system' } },
    { messageProvider: 'discord' }, { channelContext: { chat: { teamId: 'TOTHER' } } }, { senderId: undefined }, { agentId: 'other' }, { accountId: 'other' },
    { chatId: 'cfixture1:thread:123.555' }, { channelContext: { chat: { id: 'COTHER01' } } }]) {
    assert.equal(scheduleChannelFor(scopes, schedulingTurn({ ...raw, ...patch }, slack)), null);
  }
});

for (const channel of ['slack', 'discord', 'feishu', 'lark']) {
  test(channel + ' keeps concurrent conversations, threads and consecutive requests separate', () => {
    const hooks = {}, logs = [];
    presentation.register({ config: { channels: { [channel]: {} }, plugins: { entries: {
      'rein-reply-presentation': { hooks: { allowConversationAccess: true } } } } },
      on: (name, fn) => { hooks[name] = fn; }, logger: { warn: line => logs.push(line) } });
    const inputs = ['room1', 'room2', 'room1:thread:111', 'room1:thread:222', 'room1:thread:111'].map((id, i) => ({
      trigger: 'user', channel, sessionKey: 'agent:main:' + channel + ':channel:' + id, runId: 'run' + i, accountId: 'first' }));
    for (const ctx of inputs) {
      const messages = Object.freeze([{ role: 'user', content: 'UNTRUSTED PREVIOUS TASK' }]);
      const { prependContext } = hooks.before_prompt_build({ messages }, ctx);
      assert.match(prependContext, /latest user request/);
      assert.equal(prependContext.includes(' thread.'), ctx.sessionKey.includes(':thread:'));
      assert.doesNotMatch(prependContext, /UNTRUSTED PREVIOUS TASK/);
    }
    for (const ctx of inputs.reverse()) {
      const event = { ...ctx, kind: 'final', payload: { text: 'reply' } };
      const dest = { ...ctx, channelId: channel };
      assert.equal(hooks.reply_payload_sending(event, dest), undefined);
      for (const patch of [{ sessionKey: 'different' }, { channelId: channel === 'slack' ? 'discord' : 'slack' },
        { accountId: 'other' }, { runId: 'unexpected' }]) {
        assert.equal(hooks.reply_payload_sending(event, { ...dest, ...patch }).cancel, true);
      }
      assert.equal(hooks.before_prompt_build({}, { ...ctx, trigger: 'cron' }), undefined);
      assert.equal(hooks.reply_payload_sending({ kind: 'final', sessionKey: ctx.sessionKey }, { channelId: channel }), undefined);
    }
    assert.equal(logs.length, 20);
    assert.doesNotMatch(logs.join(' '), /room1|room2|UNTRUSTED/);
  });
}

test('native room and explicit thread conflicts stop delivery even when the run and session agree', () => {
  for (const [channel, session, target, wrong] of [
    ['slack', 'channel:cfixture1:thread:123.456', 'channel:CFIXTURE1', 'channel:COTHER01'],
    ['slack', 'channel:cfixture1:thread:123.456', 'channel:CFIXTURE1:thread:123.456', 'channel:CFIXTURE1:thread:123.457'],
    ['discord', 'channel:111111111111111111', 'channel:111111111111111111', 'channel:222222222222222222'],
    ['feishu', 'group:oc_fixture:topic:om_topic:sender:ou_member', 'chat:oc_fixture', 'chat:oc_other'],
  ]) {
    const hooks = {};
    presentation.register({ config: { channels: { [channel]: {} }, plugins: { entries: {
      'rein-reply-presentation': { hooks: { allowConversationAccess: true } } } } },
      on: (name, fn) => { hooks[name] = fn; } });
    const sessionKey = 'agent:main:' + channel + ':' + session;
    hooks.before_prompt_build({}, { trigger: 'user', channel, sessionKey, runId: 'native' });
    const send = conversationId => hooks.reply_payload_sending({ kind: 'block', runId: 'native', sessionKey, channel },
      { channelId: channel, conversationId, sessionKey, runId: 'native' });
    assert.equal(send(target), undefined);
    assert.equal(send(wrong).cancel, true);
  }
});
