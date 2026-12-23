import assert from 'node:assert/strict';
import test from 'node:test';
import { slackBroadcast, larkBroadcast } from '../plugins/rein-router/group-broadcasts.mjs';

const slack = (content, patch = {}, channelId = 'slack') =>
  slackBroadcast({ channel: channelId, content, isGroup: true, ...patch }, { channelId });

test('Slack everyone and channel broadcasts claim a group turn without any reply text', () => {
  for (const token of ['<!everyone>', '<!everyone|@everyone>', '<!channel>', '<!channel|channel>']) {
    assert.deepEqual(slack(token), { handled: true });
    assert.deepEqual(slack('Notice\n' + token + ' <@UBOT> stop', { replyToId: 'parent' }), { handled: true });
  }
});

test('Slack preserves here, direct messages, bot mentions, code, literal references and ordinary replies', () => {
  for (const text of ['<!here>', '<!subteam^TEAM>', '<@UBOT> hello', 'mention @everyone or @channel',
    '&lt;!everyone&gt;', '`<!channel>`', '```\n<!everyone>\n```', '<!channel-extra>', undefined])
    assert.equal(slack(text, { replyToBody: '<!everyone>', body: '<!channel>' }), undefined);
  assert.equal(slack('<!everyone>', { isGroup: false }), undefined);
  assert.equal(slack('<!channel>', {}, 'discord'), undefined);
});

function lark(raw, extra = {}) {
  const effects = [];
  const ctx = { Provider: 'feishu', Surface: 'feishu', ChatType: 'group', RawBody: raw,
    CommandBody: 'Notice', WasMentioned: true, ReplyToBody: '<at user_id="all">All</at>', ...extra };
  const result = larkBroadcast({ ctx }, {
    recordProcessed: status => effects.push(status), markIdle: reason => effects.push(reason),
    dispatcher: { getQueuedCounts: () => ({ final: 0, block: 0, tool: 0 }) },
  });
  assert.deepEqual(effects, result ? ['completed', 'message_completed'] : []);
  return result;
}

test('Lark all-member mentions take precedence over bot mentions and topic replies on both accounts', () => {
  for (const AccountId of ['lark-internal', 'lark-community'])
    for (const mention of ['<at user_id="all">All</at>', '@_all', '@all', '@Everyone', '@所有人', '@全体成员'])
      assert.deepEqual(lark('<at user_id="ou_bot">Nori</at> ' + mention + ' Notice', { AccountId, RootMessageId: 'topic' }),
        { handled: true, queuedFinal: false, counts: { final: 0, block: 0, tool: 0 } });
});

test('Lark ignores quoted history, DMs and lookalikes when deciding whether to suppress', () => {
  for (const text of ['<at user_id="ou_bot">Nori</at>', '<at user_id="ou_user">@all</at>', 'Contact me@example.com',
    'person@all.example', '@allison', '@here', 'Use `@all`', '`<at user_id="all">All</at>`', undefined])
    assert.equal(lark(text, { BodyForAgent: '[Replying to: "@all"]' }), undefined);
  for (const patch of [{ ChatType: 'direct' }, { Provider: 'slack' }, { Surface: 'discord' }])
    assert.equal(lark('<at user_id="all">All</at>', patch), undefined);
});
