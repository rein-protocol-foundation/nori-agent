import assert from 'node:assert/strict';
import test from 'node:test';
import { communityPublisher } from '../scripts/lib/weekly-community.mjs';
import { slackReview } from '../scripts/lib/weekly-slack.mjs';

const env = { NORI_WEEKLY_DISCORD_GUILD: '123456789012345678', NORI_WEEKLY_DISCORD_CHANNEL: '234567890123456789',
  NORI_WEEKLY_DISCORD_TOKEN: 'synthetic', NORI_WEEKLY_SLACK_COMMUNITY: 'CNEWS', NORI_WEEKLY_LARK_CHAT: 'oc_news',
  NORI_WEEKLY_LARK_APP_ID: 'cli_test', NORI_WEEKLY_LARK_APP_SECRET: 'synthetic' };

function fixture({ guild = env.NORI_WEEKLY_DISCORD_GUILD, external = false, chat = 'oc_news' } = {}) {
  const posts = [];
  const fetchImpl = async (url, request) => {
    assert.equal(request.redirect, 'error');
    const path = new URL(url).pathname;
    const body = request.body && JSON.parse(request.body);
    if (path.endsWith('/auth.test')) return Response.json({ ok: true, team_id: 'TTEAM', user_id: 'UBOT', bot_id: 'B1' });
    if (path.endsWith('/conversations.info')) {
      const id = url.searchParams.get('channel');
      return Response.json({ ok: true, channel: { id, is_member: true, is_channel: true, is_private: id === 'CREVIEW', is_ext_shared: external } });
    }
    if (path.endsWith('/conversations.members')) return Response.json({ ok: true, members: ['UOWNER'] });
    if (path.endsWith('/tenant_access_token/internal')) return Response.json({ code: 0, tenant_access_token: 'synthetic' });
    if (!body) return Response.json({ id: env.NORI_WEEKLY_DISCORD_CHANNEL, guild_id: guild, type: 5 });
    posts.push(body);
    if (path.endsWith('/chat.postMessage')) return Response.json({ ok: true, channel: body.channel,
      ts: '123.001', message: { thread_ts: body.thread_ts } });
    if (path.endsWith('/im/v1/messages')) {
      assert.equal(new URL(url).searchParams.get('receive_id_type'), 'chat_id');
      return Response.json({ code: 0, data: { chat_id: chat, message_id: 'om_test' } });
    }
    assert.equal(path, '/api/v10/channels/' + env.NORI_WEEKLY_DISCORD_CHANNEL + '/messages');
    return Response.json({ channel_id: env.NORI_WEEKLY_DISCORD_CHANNEL, id: '345678901234567890' });
  };
  const slack = slackReview({ workspace: 'TTEAM', token: 'synthetic', approver: 'UOWNER', channel: 'CREVIEW', fetchImpl });
  return { posts, slack, pub: communityPublisher(env, slack, fetchImpl) };
}

test('one native post per public destination and a private manual WeChat reminder', async () => {
  const { posts, slack, pub } = fixture();
  assert.equal(await pub.Discord('Title', 'Question?'), '345678901234567890');
  assert.equal(await pub.Slack('Title', 'Next step'), '123.001');
  assert.equal(await pub.Lark('Title', 'Next step'), 'om_test');
  await slack.report('100.001', { accepted: 1, skipped: 0, community: { Slack: '待核对' }, wechat: '手动转发稿' });
  assert.equal(posts.length, 4);
  assert.deepEqual(posts[0], { content: '**Title**\nQuestion?', allowed_mentions: { parse: [] } });
  assert.equal(posts[1].channel, 'CNEWS');
  assert.equal(posts[1].blocks[1].text.text, 'Next step');
  assert.equal(posts[1].thread_ts, undefined);
  assert.equal(posts[2].receive_id, 'oc_news');
  assert.deepEqual(JSON.parse(posts[2].content).en_us, { title: 'Title', content: [[{ tag: 'text', text: 'Next step' }]] });
  assert.equal(posts[3].channel, 'CREVIEW');
  assert.equal(posts[3].thread_ts, '100.001');
  assert.match(posts[3].text, /Slack 待核对\n<@UOWNER> 请手动在微信.*\n\n手动转发稿/);
});

test('no implicit destinations, private review reuse, other guild, shared Slack or wrong Lark receipt', async () => {
  const { pub, slack, posts } = fixture({ guild: 'other', external: true, chat: 'oc_other' });
  assert.equal(communityPublisher({}, slack), undefined);
  assert.throws(() => communityPublisher({ ...env, NORI_WEEKLY_SLACK_COMMUNITY: 'CREVIEW' }, slack), /invalid_community/);
  assert.throws(() => communityPublisher({ ...env, NORI_WEEKLY_LARK_CHAT: '' }, slack), /invalid_community/);
  await assert.rejects(pub.Discord('Title', 'Text'), /wrong_channel/);
  await assert.rejects(pub.Slack('Title', 'Text'), /wrong_channel/);
  assert.equal(posts.length, 0);
  await assert.rejects(pub.Lark('Title', 'Text'), /unconfirmed/);
});
