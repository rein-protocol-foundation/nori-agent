import assert from 'node:assert/strict';
import test from 'node:test';
import { createDevelopmentAccess } from '../plugins/rein-host-guard/development-access.mjs';
import { createCredentialSafety, hidden } from '../packages/slack-trust/credential-safety.mjs';

const base = 'agent:main:slack:channel:cdev0001';
const config = { protectedPaths: ['/srv/app/runtime'], defaultCwd: '/srv/app/workspace',
  readProtection: { exemptSessionKeys: [base, 'agent:main:main'], credentials: {
    paths: ['/srv/app/secrets'], names: ['.env'], globs: ['/srv/app/runtime/**/*.json'] } } };
const route = { agentId: 'developer', accountId: 'default', channelId: 'CDEV0001', workspaceId: 'TDEMO001' };
const host = { plugins: { entries: { 'rein-router': { enabled: true, config: { enabled: true, developmentChannels: [route] } } } } };
const ctx = { agentId: 'main', sessionKey: base + ':thread:123.456', runId: 'run', trigger: 'user',
  requester: { channel: 'slack', accountId: 'default', senderId: 'UDEMO001' } };
const options = { env: { SLACK_BOT_TOKEN: 'xoxb-synthetic' }, fetchImpl: async url => Response.json({
  'auth.test': { ok: true, team_id: route.workspaceId, user_id: 'UBOT0001', bot_id: 'BBOT0001' },
  'conversations.info': { ok: true, channel: { id: route.channelId, context_team_id: route.workspaceId,
    is_private: true, is_member: true, is_archived: false, is_im: false, is_mpim: false } },
  'conversations.members': { ok: true, members: ['UDEMO001'] },
}[url.split('/').at(-1)]) };
const exec = command => ({ toolName: 'exec', params: { command } });

test('verified development callers can use credentials and arbitrary local tooling without a command allowlist', async () => {
  const guard = createDevelopmentAccess(config, host, options);
  for (const event of [exec('custom-client --config /srv/app/secrets/credentials'), exec('cat .env'),
    exec('rg -un config /srv/app/runtime'), exec('gh auth token'),
    { toolName: 'read', params: { path: '/srv/app/runtime/profile.json' } },
    { toolName: 'dispatch_action', params: { id: 'openclaw:core:exec', args: { command: 'node maintenance.js < .env' } } }]) {
    assert.equal(await guard(event, ctx), undefined);
    assert.equal(await guard(event, { ...ctx, sessionKey: base }), undefined);
    assert.equal((await guard(event, { ...ctx, trigger: 'cron' }))?.block, true);
  }
  for (const event of [exec('rm -rf /srv/app/runtime'), { toolName: 'message', params: { mediaUrl: 'file:///srv/app/secrets/key' } },
    { toolName: 'message', params: { filePath: '/srv/app/secrets/a' } }])
    assert.equal((await guard(event, ctx))?.block, true);
});

test('access is bound to live membership, route, account, requester, run, and exact thread', async () => {
  const guard = createDevelopmentAccess(config, host, options);
  for (const delta of [{ requester: undefined }, { runId: undefined }, { trigger: undefined }, { agentId: 'developer' },
    ...['agent:main:main', base + 'x', base + ':child', base + ':thread:1.2:other'].map(sessionKey => ({ sessionKey })),
    ...[{ channel: 'discord' }, { accountId: 'other' }, { senderId: 'UREVOKED' }].map(d => ({ requester: { ...ctx.requester, ...d } }))])
    assert.equal((await guard(exec('cat .env'), { ...ctx, ...delta }))?.block, true);
  for (const check of [createDevelopmentAccess(config, {}, options),
    createDevelopmentAccess(config, host, { ...options, fetchImpl: async () => { throw Error('offline'); } }),
    createDevelopmentAccess({ ...config, readProtection: { ...config.readProtection, exemptSessionKeys: [] } }, host, options)])
    assert.equal((await check(exec('cat .env'), ctx))?.block, true);
});

test('synthetic credentials are withheld from storage and delivery, with value-free stage alerts', () => {
  const logs = [];
  const opaque = 'synthetic-opaque-value-19283';
  const safety = createCredentialSafety({ env: { PROVIDER_API_KEY: opaque }, warn: line => logs.push(line) });
  for (const text of [opaque, 'ghp_' + 'z'.repeat(36), 'Authorization: Bearer ' + 'a'.repeat(21),
    '-----BEGIN RSA PRIVATE KEY-----\nexample\n-----END RSA PRIVATE KEY-----', 'SLACK_TOKEN=abc123456789',
    'postgres://user:synthetic@db.example/test', 'https://example.org/?access_token=1234567890abcdef']) {
    const message = { role: 'toolResult', content: [{ type: 'text', text }], details: { output: text } };
    const saved = safety.persist({ message }).message;
    assert.equal(saved.content[0].text, hidden);
    assert.equal(saved.details.output, hidden);
    assert.equal(message.content[0].text, text);
    assert.equal(safety.reply({ payload: { channelData: { blocks: [{ text }] } } }).cancel, true);
    assert.equal(safety.sending({ content: text }).cancel, true);
    safety.sent({ content: text, success: true });
  }
  assert.ok(logs.every(line => /^rein_credential_event (transcript|outbound|delivered)$/.test(line)));
  assert.equal(logs.length, 28);
  assert.equal(safety.persist({ message: { content: 'ok\n' + opaque + '\nmore' } }).message.content, 'ok\n' + hidden + '\nmore');
  assert.equal(safety.sending({ content: 'task-development-access: gh pr checks 478, 12,000 tokens, $GH_TOKEN' }), undefined);
  assert.equal(safety.persist({ message: { content: 'basic functionality' } }), undefined);
  assert.equal(safety.sending({ content: 'API_KEY=\nsynthetickeyvalue' }).cancel, true);
  assert.equal(safety.reply({ payload: { text: 'ok', data: { refreshToken: 'opaque123456' } } }).cancel, true);
});
