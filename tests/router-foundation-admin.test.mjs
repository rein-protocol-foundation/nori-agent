import test from 'node:test';
import assert from 'node:assert/strict';
import { createFoundationAdminAuthorizer, createProfileAdminAuthorizer } from '../plugins/rein-router/foundation-admin.ts';

const config = { enabled: true, workspaces: [{ platform: 'slack', workspaceId: 'T_FIXTURE', nativeChannelIds: ['C_FIXTURE'] }],
  proposalChannelIds: ['C_FIXTURE'], boardChannelIds: ['C_FIXTURE'], backendApiBaseUrlEnvVar: 'TEST_BACKEND_URL',
  agentCallerIdEnvVar: 'TEST_CALLER_ID', agentCredentialEnvVar: 'TEST_CALLER_CREDENTIAL' };
const env = { TEST_BACKEND_URL: 'http://127.0.0.1:9999', TEST_CALLER_ID: 'fixture', TEST_CALLER_CREDENTIAL: 'PRIVATE_CREDENTIAL_CANARY' };
const context = { runId: 'run-one', agentId: 'main', sessionKey: 'agent:main:slack:isolated-alice', accountId: 'default',
  channel: 'slack', messageProvider: 'slack', senderId: 'U_ALICE', chatId: 'C_FIXTURE', channelId: 'isolated-alice',
  trigger: 'user', inputProvenance: { kind: 'external_user' } };
const success = body => ({ ok: true, httpStatus: 200, body });
const member = extra => ({ ok: true, status: 'resolved', contact_id: 'PRIVATE_CONTACT_CANARY', is_administrator: true, ...extra });

test('shared Gateway keeps main authority and selects only the matching agent/platform/account backend', async () => {
  const calls = [];
  const discordConfig = { ...config, workspaces: [{ platform: 'discord', workspaceId: 'G_FIXTURE', nativeChannelIds: ['D_FIXTURE'] }],
    proposalChannelIds: ['D_FIXTURE'], boardChannelIds: ['D_FIXTURE'], agentCallerIdEnvVar: 'DISCORD_CALLER', agentCredentialEnvVar: 'DISCORD_CREDENTIAL' };
  const transportForProfile = id => ({
    relayIngress: async tuple => { calls.push({ id, tuple }); return success({ ok: true, assertion: `proof-${id}` }); },
    resolveIdentity: async proof => { assert.equal(proof.assertion, `proof-${id}`); return success(member()); },
  });
  const check = createProfileAdminAuthorizer({ env: { ...env, DISCORD_CALLER: 'community', DISCORD_CREDENTIAL: 'SYNTHETIC_OTHER' },
    operationsConfig: { agentProfiles: {
      main: { platform: 'slack', accountId: 'default', foundationDb: config },
      'nori-community': { platform: 'discord', accountId: 'default', foundationDb: discordConfig },
    } }, transportForProfile });
  assert.equal(await check(context), true);
  const community = { ...context, agentId: 'nori-community', sessionKey: 'agent:nori-community:discord:channel:D_FIXTURE',
    channel: 'discord', messageProvider: 'discord', chatId: 'D_FIXTURE' };
  assert.equal(await check(community), true);
  for (const patch of [{ agentId: 'unknown' }, { agentId: 'main' }, { accountId: 'other' }, { channel: 'slack' }])
    assert.equal(await check({ ...community, ...patch }), false);
  assert.deepEqual(calls.map(call => call.id), ['main', 'nori-community']);
  const legacy = createProfileAdminAuthorizer({ operationsConfig: { foundationDb: config }, env, transportForProfile });
  assert.equal(await legacy(context), true);
  const noFallback = createProfileAdminAuthorizer({ operationsConfig: { agentProfiles: {}, foundationDb: config }, env, transportForProfile });
  assert.equal(await noFallback(context), false);
});

test('Foundation admin proof is derived from trusted native ingress and checked anew for each request', async () => {
  const calls = [];
  const check = createFoundationAdminAuthorizer({ config, env, transport: {
    relayIngress: async tuple => { calls.push(tuple); return success({ ok: true, assertion: 'PRIVATE_ASSERTION_CANARY' }); },
    resolveIdentity: async proof => { assert.deepEqual(proof, { kind: 'assertion', assertion: 'PRIVATE_ASSERTION_CANARY' }); return success(member()); },
  } });
  assert.equal(await check(context), true);
  assert.equal(await check({ ...context, runId: 'run-two' }), true);
  assert.equal(await check({ ...context, runId: 'run-three', inputProvenance: undefined }), true);
  assert.equal(await check(context), true);
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls.map(call => call.event_id)).size, 4, 'Repeated tool checks in one run must not replay an assertion event');
  assert.notEqual(calls[0].event_id, calls[1].event_id);
  assert.deepEqual(Object.keys(calls[0]).sort(), ['channel_id','event_id','event_ts','platform','platform_user_id','workspace_id']);
  assert.equal(calls[0].platform_user_id, 'U_ALICE');
  assert.equal(calls[0].workspace_id, 'T_FIXTURE');
  assert.equal(calls[0].channel_id, 'C_FIXTURE');
  assert.ok(!JSON.stringify(calls).includes('PRIVATE_'));
});

test('missing, conflicting, unenrolled and non-human contexts cannot query backend authority', async () => {
  let calls = 0;
  const transport = { relayIngress: async () => { calls++; throw new Error('must not query'); } };
  for (const delta of [{ senderId: undefined }, { runId: undefined }, { sessionKey: undefined }, { accountId: undefined },
    { chatId: undefined }, { chatId: 'C_OTHER' }, { channel: 'discord' }, { messageProvider: 'discord' },
    { trigger: undefined }, { inputProvenance: { kind: 'internal_system' } },
    { inputProvenance: { kind: 'inter_session' } }, { trigger: 'cron' },
    { channelContext: { sender: { id: 'U_BOB' } } }, { channelContext: { chat: { id: 'C_OTHER' } } }]) {
    assert.equal(await createFoundationAdminAuthorizer({ config, env, transport })({ ...context, ...delta }), false);
  }
  const ambiguous = { ...config, workspaces: [...config.workspaces, { ...config.workspaces[0], workspaceId: 'T_OTHER' }] };
  for (const c of [undefined, { enabled: false }, ambiguous])
    assert.equal(await createFoundationAdminAuthorizer({ config: c, env, transport })(context), false);
  assert.equal(calls, 0);
});

test('only explicit current backend administrator authority is accepted', async () => {
  for (const body of [member({ is_administrator: false }), member({ is_administrator: 'true' }),
    member({ is_administrator: undefined, is_director: true, roles: ['admin'] }), member({ status: 'identity_revoked' }),
    member({ status: 'identity_not_linked' }), member({ contact_id: null }), member({ ok: false }), null]) {
    const check = createFoundationAdminAuthorizer({ config, env, transport: {
      relayIngress: async () => success({ ok: true, assertion: 'fixture' }), resolveIdentity: async () => success(body),
    } });
    assert.equal(await check(context), false);
  }
  for (const stage of ['relayIngress', 'resolveIdentity']) {
    for (const outcome of [async () => ({ ok: false, reason: 'auth_error' }), async () => { throw new Error('PRIVATE_CANARY'); }]) {
      const transport = { relayIngress: async () => success({ ok: true, assertion: 'fixture' }), resolveIdentity: async () => success(member()), [stage]: outcome };
      assert.equal(await createFoundationAdminAuthorizer({ config, env, transport })(context), false);
    }
  }
});

test('development authority accepts only resolved current Contributor or Director roles', async () => {
  const { createFoundationDeveloperAuthorizer } = await import('../plugins/rein-router/foundation-admin.ts');
  let body;
  const check=createFoundationDeveloperAuthorizer({config,env,transport:{relayIngress:async()=>success({ok:true,assertion:'fixture'}),resolveIdentity:async()=>success(body)}});
  for(const role of ['is_active_contributor','is_director']){
    body=member({is_administrator:false,[role]:true});assert.equal(await check(context),true);
    body[role]=false;assert.equal(await check(context),false);
    body[role]='true';assert.equal(await check(context),false);
    body[role]=true;body.status='identity_revoked';assert.equal(await check(context),false);
  }
  body=member({is_administrator:true});assert.equal(await check(context),false);
  body=member({is_administrator:true,is_director:true});assert.equal(await check(context),true);
});

test('normal production identity latency above 1.25 seconds still permits fresh role checks', async t => {
  const { createServer } = await import('node:http');
  const { createFoundationDeveloperAuthorizer } = await import('../plugins/rein-router/foundation-admin.ts');
  const server=createServer(async(req,res)=>{
    for await(const _chunk of req) { /* Drain the synthetic request. */ }
    if(req.url==='/api/identity/resolve')await new Promise(resolve=>setTimeout(resolve,1500));
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify(req.url==='/api/ingress/relay'?{ok:true,assertion:'synthetic-latency-proof'}:member({is_administrator:false,is_active_contributor:true})));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();});
  const check=createFoundationDeveloperAuthorizer({config,env:{...env,TEST_BACKEND_URL:`http://127.0.0.1:${server.address().port}`}});
  assert.equal(await check(context),true);
});

// #339: OpenClaw 2026.11 runs a Slack message that arrives while the previous run in the same session
// is finishing as a queued follow-up. Its context keeps the sender but reports the lowercased session
// peer as chatId and no channelContext.chat (#324). The authorizer accepts exactly that shape.
test('a queued 2026.11 Slack follow-up keeps administrator authority for its configured channel only', async () => {
  const { canonicalQueuedSlackChannel } = await import('../packages/slack-trust/slack-queued-turn.mjs');
  const real = { ...config, workspaces: [{ platform: 'slack', workspaceId: 'T0FIXTURE1', nativeChannelIds: ['C0FIXTURE1'] }],
    proposalChannelIds: ['C0FIXTURE1'], boardChannelIds: ['C0FIXTURE1'] };
  const calls = [];
  const check = createFoundationAdminAuthorizer({ config: real, env, transport: {
    relayIngress: async tuple => { calls.push(tuple); return success({ ok: true, assertion: 'proof' }); },
    resolveIdentity: async () => success(member()),
  } });
  const queued = { runId: 'queued-run', agentId: 'main', accountId: 'default', channel: 'slack', messageProvider: 'slack',
    senderId: 'U_ALICE', trigger: 'user', chatId: 'c0fixture1', sessionKey: 'agent:main:slack:channel:c0fixture1',
    channelContext: { sender: { id: 'U_ALICE' } } };
  assert.equal(await check(queued), true);
  assert.equal(calls.at(-1).channel_id, 'C0FIXTURE1', 'the relay sees the configured channel ID, never the session peer');
  const thread = { ...queued, chatId: 'c0fixture1:thread:1764590000.000100', sessionKey: 'agent:main:slack:channel:c0fixture1:thread:1764590000.000100' };
  assert.equal(await check(thread), true);
  assert.equal(calls.at(-1).channel_id, 'C0FIXTURE1');
  const before = calls.length;
  for (const delta of [
    { sessionKey: 'agent:main:slack:channel:c0other001' },            // the peer must be this session's
    { sessionKey: 'agent:other:slack:channel:c0fixture1' },           // and this agent's
    { chatId: 'c0other001', sessionKey: 'agent:main:slack:channel:c0other001' }, // unconfigured channel
    { trigger: 'event' }, { inputProvenance: { kind: 'internal_system', sourceTool: 'restart' } },
    { messageProvider: undefined }, { channelContext: { chat: { id: 'C0OTHER001' } } },
    { channelContext: { sender: { id: 'U_BOB' } } }, { senderId: undefined },
  ]) assert.equal(await check({ ...queued, ...delta }), false, JSON.stringify(delta));
  assert.equal(calls.length, before, 'rejected shapes never reach the relay');
  // The helper never names a workspace wildcard and leaves fresh turns alone.
  assert.equal(canonicalQueuedSlackChannel(queued, ['*']), undefined);
  assert.equal(canonicalQueuedSlackChannel({ ...queued, chatId: 'C0FIXTURE1' }, ['C0FIXTURE1']), undefined);
});
