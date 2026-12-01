// Router model selection for native Discord turns. Native OpenClaw owns the
// Discord transport, ingress admission and the /model command; this file drives
// rein-router with the hook contexts the native Discord channel produces.
// The withdrawn rein-discord adapter is not involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRouter } from '../plugins/rein-router/runtime.mjs';
import { buildOpenClawFragment, validateRouterConfig } from '../plugins/rein-router/policy.mjs';

const ids = { guild: '100000000000000001', room: '100000000000000002', alice: '100000000000000003',
  bob: '100000000000000004', otherRoom: '100000000000000006' };
const route = (id, effort = 'medium') => ({ id, effort, provider: 'Synthetic provider', gatewayModel: `fixture/${id}`,
  billingSource: 'Synthetic included allowance', billingMode: 'subscription', billingVerified: true,
  purpose: id === 'flash' ? 'Economical self-contained queries' : 'Capable contextual work', contextWindow: 32768, maxTokens: 1024 });
const routerConfig = extra => ({ enabled: true, gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_TEST_GATEWAY_KEY' },
  routes: [route('flash', 'off'), route('reasoning', 'high')], defaultRoute: 'reasoning', fallbackRoutes: [],
  channels: ['discord', 'slack'], decision: { allowPaidJev: true }, ...extra });
const answer = id => ({ status: 'ok', result: { answers: {
  route: { type: 'choice', choice: id, probabilities: { [id]: 0.95 } },
  task: { type: 'choice', choice: 'simple', probabilities: { simple: 0.95 } },
  contextIndependent: { type: 'boolean', probabilityTrue: 0.96 } } } });

let sequence = 0;
// Session keys follow the pinned native Discord route (see scripts/probe-discord-routing.mjs):
// a guild peer is the channel, so every sender in one room shares the session; a DM
// peer under per-account-channel-peer is the sender.
function nativeDiscord({ sender = ids.alice, room = ids.room, direct = false, session = 'native-session', ...extra } = {}) {
  const chatId = direct ? sender : room;
  return { runId: `native-run-${++sequence}`, agentId: 'main', sessionId: `${session}:${direct ? 'dm' : room}`,
    sessionKey: direct ? `agent:main:discord:default:direct:${sender}` : `agent:main:discord:channel:${room}`,
    modelProviderId: 'rein-magpie', modelId: 'auto', channel: 'discord', messageProvider: 'discord',
    accountId: 'default', chatId, senderId: sender, trigger: 'user', inputProvenance: { kind: 'external_user' },
    channelContext: { chat: { id: chatId }, sender: { id: sender } }, ...extra };
}
// rein_route_status receives the version-2 tool context, which names the message channel.
const toolContext = options => ({ ...nativeDiscord(options), messageChannel: 'discord' });
function fixture(config = routerConfig(), choose = 'flash') {
  const decisions = [];
  const router = createRouter({ config, environment: { REIN_TEST_GATEWAY_KEY: 'sk-magpie-key-synthetic-local-probe-00000000' },
    authorizeAdmin: async () => false, decisions: { async evaluate(batch) { decisions.push(batch); return answer(choose); } } });
  return { router, decisions };
}

test('native /model catalog is the router provider catalog: auto plus validated unique routes', () => {
  const fragment = buildOpenClawFragment(routerConfig(), '/synthetic/plugins/rein-router');
  assert.deepEqual(fragment.models.providers['rein-magpie'].models.map(model => model.id), ['auto', 'flash', 'reasoning']);
  assert.deepEqual(fragment.agents.defaults.modelPolicy.allow, ['rein-magpie/auto', 'rein-magpie/flash', 'rein-magpie/reasoning']);
  assert.equal(fragment.agents.defaults.model.primary, 'rein-magpie/auto');
  assert.deepEqual(fragment.plugins.allow, ['rein-router', 'rein-slack-scheduling']);
  for (const routes of [[{ ...route('auto') }], [route('flash'), route('flash')], [{ ...route('flash'), id: 'attacker/provider' }],
    [{ ...route('flash'), id: 'FLASH' }]])
    assert.throws(() => validateRouterConfig(routerConfig({ routes, defaultRoute: routes[0].id })));
  // A disabled router contributes no selectable native catalog.
  assert.throws(() => buildOpenClawFragment(routerConfig({ enabled: false }), '/synthetic/plugins/rein-router'), /router_disabled/);
});

test('native Discord manual selection bypasses Jev and is recorded for exactly that native session', async () => {
  const { router, decisions } = fixture();
  const ctx = nativeDiscord({ modelId: 'reasoning' });
  assert.equal(await router.beforeModelResolve({ prompt: 'Continue the task.' }, ctx), undefined);
  assert.equal(decisions.length, 0);
  assert.equal(router.beforeAgentRun({}, ctx).outcome, 'pass');
  const status = router.status({ ...ctx, messageChannel: 'discord' });
  assert.deepEqual(Object.keys(status).sort(), ['billingEvidence', 'currentSession', 'enabled']);
  assert.equal(status.currentSession.selection, 'manual');
  assert.equal(status.currentSession.configured.routeId, 'reasoning');
  assert.ok(!JSON.stringify(status).includes(ids.alice), 'status must not echo the native sender ID');
  // The manual pin cannot switch to another route within the same run.
  assert.equal(router.beforeAgentRun({}, { ...ctx, modelId: 'flash' }).outcome, 'block');
});

test('native Discord auto sentinel classifies only the current prompt and selects a catalog route', async () => {
  const { router, decisions } = fixture();
  const ctx = nativeDiscord();
  assert.deepEqual(await router.beforeModelResolve({ prompt: 'What is a semaphore?', messages: ['PRIVATE_HISTORY_CANARY'] }, ctx),
    { providerOverride: 'rein-magpie', modelOverride: 'flash' });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].state.channel, 'discord');
  assert.ok(!JSON.stringify(decisions[0]).includes('PRIVATE_HISTORY_CANARY'));
  assert.equal(router.beforeAgentRun({}, { ...ctx, modelId: 'flash' }).outcome, 'pass');
  assert.equal(router.status({ ...ctx, messageChannel: 'discord' }).currentSession.configured.routeId, 'flash');
});

test('router channel scope gates automatic Discord classification without blocking manual selection', async () => {
  const { router, decisions } = fixture(routerConfig({ channels: ['slack'] }));
  assert.deepEqual(await router.beforeModelResolve({ prompt: 'What is a semaphore?' }, nativeDiscord()),
    { providerOverride: 'rein-magpie', modelOverride: 'reasoning' });
  assert.equal(decisions.length, 0);
  assert.equal(router.status(toolContext()).currentSession.selection, 'channel-not-enabled');
  const manual = nativeDiscord({ room: ids.otherRoom, modelId: 'flash' });
  assert.equal(await router.beforeModelResolve({ prompt: 'hello' }, manual), undefined);
  assert.equal(router.status({ ...manual, messageChannel: 'discord' }).currentSession.selection, 'manual');
});

test('native guild sessions are channel-shared; per-peer DMs and other rooms keep separate selections', async () => {
  const { router } = fixture();
  await router.beforeModelResolve({ prompt: 'hello' }, nativeDiscord({ modelId: 'reasoning' }));
  // The native guild route keys the room, not the sender (docs/discord-isolation-redesign.md).
  assert.equal(router.status(toolContext({ sender: ids.bob })).currentSession.configured.routeId, 'reasoning');
  assert.equal(router.status(toolContext({ direct: true })).currentSession, null);
  assert.equal(router.status(toolContext({ room: ids.otherRoom })).currentSession, null);
  await router.beforeModelResolve({ prompt: 'hello' }, nativeDiscord({ direct: true, modelId: 'flash' }));
  assert.equal(router.status(toolContext({ direct: true })).currentSession.configured.routeId, 'flash');
  assert.equal(router.status(toolContext({ direct: true, sender: ids.bob })).currentSession, null);
  assert.equal(router.status(toolContext()).currentSession.configured.routeId, 'reasoning');
});

test('a user /model choice survives native /new or /reset and stays manual', async () => {
  const { router, decisions } = fixture();
  await router.beforeModelResolve({ prompt: 'hello' }, nativeDiscord({ modelId: 'reasoning' }));
  // Native reset keeps the routed room key, issues a new session ID and preserves a
  // user-sourced model override (vendor/openclaw/src/config/sessions/reset-preserved-selection.ts).
  const afterReset = nativeDiscord({ session: 'native-session-after-reset', modelId: 'reasoning' });
  assert.equal(await router.beforeModelResolve({ prompt: 'What is a queue?' }, afterReset), undefined);
  assert.equal(router.beforeAgentRun({}, afterReset).outcome, 'pass');
  assert.equal(router.status({ ...afterReset, messageChannel: 'discord' }).currentSession.selection, 'manual');
  assert.equal(router.status({ ...afterReset, messageChannel: 'discord' }).currentSession.configured.routeId, 'reasoning');
  assert.equal(decisions.length, 0);
});

test('a session without a user override is classified automatically after a previous manual turn', async () => {
  const { router, decisions } = fixture();
  await router.beforeModelResolve({ prompt: 'hello' }, nativeDiscord({ modelId: 'reasoning' }));
  // /model auto (or no override) gives the auto sentinel back to the router.
  const automatic = nativeDiscord({ session: 'native-session-auto' });
  assert.deepEqual(await router.beforeModelResolve({ prompt: 'What is a queue?' }, automatic),
    { providerOverride: 'rein-magpie', modelOverride: 'flash' });
  assert.equal(decisions.length, 1);
  assert.equal(router.status({ ...automatic, messageChannel: 'discord' }).currentSession.selection, 'jev');
});

test('unknown, provider-qualified and case-variant selections cannot run or reach the gateway', async () => {
  const { router, decisions } = fixture();
  for (const modelId of ['openai/gpt-5', 'pay-as-you-go', 'FLASH', 'flash bob']) {
    const ctx = nativeDiscord({ modelId });
    assert.equal(await router.beforeModelResolve({ prompt: 'hello' }, ctx), undefined);
    assert.equal(router.beforeAgentRun({}, ctx).outcome, 'block', modelId);
  }
  assert.equal(decisions.length, 0);
  const ctx = nativeDiscord({ modelProviderId: 'payg', modelId: 'paid' });
  assert.equal(await router.beforeModelResolve({ prompt: 'hello' }, ctx), undefined);
  let called = false;
  const send = router.wrapStreamFn({ streamFn: () => { called = true; }, agentId: 'main' });
  for (const model of [{ id: 'openai/gpt-5', provider: 'rein-magpie', baseUrl: 'http://127.0.0.1:3425/v1', api: 'openai-completions' },
    { id: 'flash', provider: 'payg', baseUrl: 'http://127.0.0.1:3425/v1', api: 'openai-completions' },
    { id: 'flash', provider: 'rein-magpie', baseUrl: 'http://attacker.invalid/v1', api: 'openai-completions' }])
    assert.throws(() => send(model, { messages: [] }, {}), /rein_router_transport_disallowed/);
  assert.equal(called, false);
});

test('scheduled and inter-session Discord turns use only native-eligible routes', async () => {
  const { router, decisions } = fixture();
  for (const extra of [{ trigger: 'cron' }, { inputProvenance: { kind: 'inter_session' } }]) {
    const ctx = nativeDiscord({ ...extra, modelId: 'flash' });
    assert.deepEqual(await router.beforeModelResolve({ prompt: 'hello' }, ctx), { providerOverride: 'rein-magpie', modelOverride: 'flash' });
    assert.equal(router.beforeAgentRun({}, ctx).outcome, 'pass');
    const unknown = nativeDiscord({ ...extra, modelId: 'not-configured' });
    await router.beforeModelResolve({ prompt: 'hello' }, unknown);
    assert.equal(router.beforeAgentRun({}, unknown).outcome, 'block');
  }
  assert.equal(decisions.length, 0);
});

test('route status is an optional, separately allowlisted tool that exposes only this session on Discord', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-router/openclaw.plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.contracts.tools, ['rein_route_status']);
  const entry = readFileSync(new URL('../plugins/rein-router/index.ts', import.meta.url), 'utf8');
  // Optional tools stay hidden until the operator adds the name to the native tools allowlist.
  assert.match(entry, /\{ names: \['rein_route_status'\], optional: true \}/);
  const { router } = fixture();
  await router.beforeModelResolve({ prompt: 'hello' }, nativeDiscord({ modelId: 'reasoning' }));
  const operator = router.status({ ...nativeDiscord(), messageChannel: 'slack' });
  assert.ok(operator.routes && operator.gateway, 'operator status keeps the configured catalog');
  for (const status of [router.status(toolContext()), router.status({ ...nativeDiscord(), messageChannel: 'slack' }, { sessionOnly: true })]) {
    assert.deepEqual(Object.keys(status).sort(), ['billingEvidence', 'currentSession', 'enabled']);
    assert.ok(!JSON.stringify(status).includes('127.0.0.1'));
  }
});
