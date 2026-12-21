import test from 'node:test';
import assert from 'node:assert/strict';
import { DISCORD_RETRY_NOTICE, communityDiscordIngress, filterDiscordRouterBlock } from '../plugins/rein-router/discord-policy.mjs';
import { resolveScopedPolicy } from '../plugins/rein-router/scoped-policy.mjs';

const origin = { platform: 'discord', workspaceId: 'GUILD', accountId: 'default', channelIds: ['HELP', 'CHAT'] };
const ingress = communityDiscordIngress([origin]);
const context = { channelId: 'discord', accountId: 'default' };
const broadcast = { id: 'NOTICE', guild_id: 'GUILD', channel_id: 'PROJECTS', type: 0,
  mention_everyone: true, content: '@everyone Welcome!', mentions: [] };
const reply = { type: 19, message_reference: { message_id: 'POST' },
  referenced_message: { author: { id: 'BOT', bot: true } }, mentions: [{ id: 'BOT', bot: true }] };

test('guild broadcast refuses raw admission before native ack, even in a reply or unenrolled room', () => {
  for (const patch of [{}, reply, { ...reply, content: '<@BOT> @everyone' },
    { channel_id: 'HELP', content: 'Notice\n@everyone!' }, { content: '@here @everyone' }]) {
    const event = Object.freeze({ ...broadcast, ...patch });
    assert.throws(() => ingress({ event }, context), /community_discord_broadcast/);
  }
});

test('other messages retain native admission, including quoted broadcasts and @here', () => {
  for (const patch of [{ guild_id: undefined }, { guild_id: 'OTHER' }, { mention_everyone: false },
    { mention_everyone: undefined }, { content: '@here' }, { content: '@here `@everyone`' },
    { content: '@here \\@everyone' }, { content: '@here @everyoneElse' },
    { ...reply, mention_everyone: false, content: 'Thanks!', referenced_message: broadcast },
    { content: '<@BOT> hello', mentions: reply.mentions, mention_everyone: false }])
    assert.equal(ingress({ event: Object.freeze({ ...broadcast, ...patch }) }, context), undefined);
  for (const patch of [{ accountId: 'other' }, { channelId: 'slack' }])
    assert.equal(ingress({ event: broadcast }, { ...context, ...patch }), undefined);
  assert.equal(communityDiscordIngress([])({ event: broadcast }, context), undefined);
});

test('community route requires an enrolled channel even when Discord accepted the message', () => {
  const policies = { community: { origins: [origin], allowedRoutes: ['included'], platforms: {}, channels: [],
    default: { primary: 'included', fallbacks: [] } } };
  const turn = chatId => ({ agentId: 'community', channel: 'discord', chatId, accountId: 'default',
    sessionKey: 'agent:community:discord:channel:' + chatId, runId: 'run', senderId: 'person',
    sessionId: 'session', trigger: 'user', modelId: 'auto' });
  assert.equal(resolveScopedPolicy(policies, turn('PROJECTS')), null);
  assert.equal(resolveScopedPolicy(policies, turn('HELP')).primary, 'included');
});

test('only Discord router block envelopes are suppressed, including queued old diagnostics', () => {
  const old = 'Your message could not be sent: Check the route configuration. (blocked by rein-router)';
  for (const text of [old, 'Your message could not be sent: blocked by rein-router', old + '\nUsage: 0'])
    assert.deepEqual(filterDiscordRouterBlock(text, 'discord'), { cancel: true });
  for (const text of [undefined, 'Hello', 'Quoted: ' + old, old.replace('rein-router', 'another-plugin')])
    assert.equal(filterDiscordRouterBlock(text, 'discord'), undefined);
  assert.equal(filterDiscordRouterBlock(old, 'slack'), undefined);
});

test('a quota refusal keeps only the public retry notice', () => {
  const text = `Your message could not be sent: ${DISCORD_RETRY_NOTICE} (blocked by rein-router)`;
  assert.deepEqual(filterDiscordRouterBlock(text, 'discord'), { content: DISCORD_RETRY_NOTICE });
  assert.equal(filterDiscordRouterBlock(DISCORD_RETRY_NOTICE, 'discord'), undefined);
  assert.equal(filterDiscordRouterBlock(text, 'slack'), undefined);
});
