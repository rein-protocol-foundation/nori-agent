import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../plugins/rein-router/runtime.mjs';

// #344: OpenClaw 2026.11 runs ACP parent-relay follow-ups (sourceTool "task") and plugin wakes
// (sourceTool "plugin") as internal session events with no sender, on the session's stored runtime
// model. Production stored a Magpie member name there, so the router refused every such turn and
// OpenClaw posted the refusal into the Slack thread.
const KEY = 'sk-magpie-key-synthetic-local-probe-00000000';
const route = (id, extra = {}) => ({ id, provider: `Synthetic ${id}`, gatewayModel: `fixture/${id}`, billingSource: 'synthetic',
  billingMode: 'pay-as-you-go', billingVerified: true, purpose: id, effort: 'medium', contextWindow: 131072, maxTokens: 2048, ...extra });
const config = extra => ({ enabled: true, allowPaidUsage: true, channels: ['slack'], defaultRoute: 'general', fallbackRoutes: [],
  gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_TEST_GATEWAY_KEY', subscriptionOnly: false },
  adminSenders: [{ channel: 'slack', accountId: 'default', senderId: 'U_ADMIN' }],
  routes: [route('general'), route('code', { access: 'development-complex-coding' }), route('premium', { access: 'admin-complex-coding' })], ...extra });
const make = (c = config(), extra = {}) => {
  const observed = [];
  const router = createRouter({ config: c, environment: { REIN_TEST_GATEWAY_KEY: KEY }, observe: o => observed.push(o),
    decisions: { evaluate: async () => assert.fail('internal turns never consult Jev') }, ...extra });
  return { router, observed };
};
const internal = (runId, sourceTool, modelId) => ({ runId, agentId: 'main', sessionId: `s-${runId}`,
  sessionKey: 'agent:main:slack:channel:c0c4l0yn814:thread:1796130168.748369', channel: 'slack', messageProvider: 'slack',
  accountId: 'default', modelProviderId: 'rein-magpie', modelId, inputProvenance: { kind: 'internal_system', sourceTool } });
const model = id => ({ provider: 'rein-magpie', id, api: 'openai-completions', baseUrl: 'http://127.0.0.1:3425/v1' });
const drain = async stream => { for await (const _ of stream); return stream.result(); };

async function turn(router, ctx) {
  const resolved = await router.beforeModelResolve({ prompt: 'relay' }, ctx);
  const runCtx = { ...ctx, modelId: resolved?.modelOverride ?? ctx.modelId };
  return { resolved, gate: router.beforeAgentRun({ prompt: 'relay' }, runCtx), runCtx };
}

test('ACP relay follow-ups and plugin wakes run on a native route, never an inherited restricted one', async () => {
  for (const [sourceTool, stored] of [['task', 'bailian-token-plan/deepseek-v4.1-flash:high'], ['plugin', 'google/models/gemini-3.8-flash:high'],
    ['task', 'auto'], ['task', 'code'], ['plugin', 'premium'], ['task', 'general']]) {
    const { router } = make();
    const { resolved, gate } = await turn(router, internal(`${sourceTool}-${stored}`, sourceTool, stored));
    assert.deepEqual(resolved, { providerOverride: 'rein-magpie', modelOverride: 'general' }, `${sourceTool} on ${stored}`);
    assert.deepEqual(gate, { outcome: 'pass' }, `${sourceTool} on ${stored}`);
  }
});

test('a native turn keeps a stored route that native turns may use', async () => {
  const c = config({ routes: [route('general'), route('quick'), route('code', { access: 'development-complex-coding' })] });
  const { router } = make(c);
  const { resolved, gate } = await turn(router, internal('keep', 'task', 'quick'));
  assert.equal(resolved.modelOverride, 'quick');
  assert.equal(gate.outcome, 'pass');
});

test('human turns gain nothing: a stored restricted route still needs authority, and refusals stay visible', async () => {
  const { router } = make();
  // A sender's own turn on a stored admin route is not native and still needs verified admin authority.
  const human = { ...internal('human', undefined, 'premium'), inputProvenance: { kind: 'external_user' }, trigger: 'user', senderId: 'U_ALICE', chatId: 'C0C4L0YN814' };
  await router.beforeModelResolve({ prompt: 'implement it' }, human);
  const gate = router.beforeAgentRun({ prompt: 'implement it' }, human);
  assert.equal(gate.outcome, 'block');
  assert.equal(gate.reason, 'rein_router_admin_complex_coding_required');
  // A human turn on an unknown model id keeps the visible refusal (no silent pass).
  const unknown = { ...human, runId: 'human-unknown', modelId: 'bailian-token-plan/deepseek-v4.1-flash:high' };
  await router.beforeModelResolve({ prompt: 'hi' }, unknown);
  assert.equal(router.beforeAgentRun({ prompt: 'hi' }, unknown).outcome, 'block');
});

test('an internal turn that still cannot route ends silently with no model or gateway call', async () => {
  // No route is allowed for native turns of this agent: the gate would refuse, and OpenClaw would post it.
  const { router, observed } = make(config({ nativeAgentRoutes: { main: [] } }));
  const ctx = internal('unroutable', 'plugin', 'auto');
  await router.beforeModelResolve({ prompt: 'wake' }, ctx);
  assert.deepEqual(router.beforeAgentRun({ prompt: 'wake' }, ctx), { outcome: 'pass' });
  assert.ok(observed.some(o => o.event === 'internal-turn-silenced' && /^rein_router_(native_)?route_disallowed$/.test(o.reason) && o.sourceTool === 'plugin'));
  let calls = 0;
  const wrapped = router.wrapStreamFn({ agentId: 'main', streamFn: async () => { calls++; throw new Error('must not call the gateway'); } });
  const final = await drain(await wrapped(model('general'), { messages: [] }, { apiKey: KEY, sessionId: ctx.sessionId }));
  assert.equal(final.content[0].text, 'NO_REPLY', 'OpenClaw delivers nothing for its silent reply token');
  assert.equal(final.usage.input, 0);
  assert.equal(calls, 0);
  // The same refusal for a human turn stays visible, and a human turn is never silenced.
  const human = { ...ctx, runId: 'unroutable-human', sessionId: 's-human', modelId: 'general',
    inputProvenance: { kind: 'external_user' }, trigger: 'user', senderId: 'U_ALICE', chatId: 'C0C4L0YN814' };
  const before = observed.length;
  const gate = router.beforeAgentRun({ prompt: 'hi' }, human);
  assert.ok(gate.outcome === 'block' || observed.length === before, 'no silent pass for human turns');
  assert.equal(observed.slice(before).filter(o => o.event === 'internal-turn-silenced').length, 0);
});

test('only ACP relay follow-ups and plugin wakes are host continuations; cron and restart keep visible refusals', async () => {
  for (const sourceTool of ['cron_execution', 'restart', 'exec', undefined]) {
    const { router, observed } = make();
    const ctx = internal(`other-${sourceTool}`, sourceTool, 'bailian-token-plan/deepseek-v4.1-flash:high');
    const resolved = await router.beforeModelResolve({ prompt: 'work' }, ctx);
    const gate = router.beforeAgentRun({ prompt: 'work' }, { ...ctx, modelId: resolved?.modelOverride ?? ctx.modelId });
    assert.equal(gate.outcome, 'block', String(sourceTool));
    assert.equal(observed.filter(o => o.event === 'internal-turn-silenced').length, 0, String(sourceTool));
  }
  // A continuation-shaped turn that carries a sender is not a host continuation.
  const { router } = make();
  const withSender = { ...internal('sender', 'task', 'premium'), senderId: 'U_ADMIN' };
  const resolved = await router.beforeModelResolve({ prompt: 'x' }, withSender);
  assert.notEqual(resolved?.modelOverride, 'general');
  assert.equal(router.beforeAgentRun({ prompt: 'x' }, { ...withSender, modelId: resolved?.modelOverride ?? 'premium' }).outcome, 'block');
});

// #346 review B1: with no native route, a stored restricted route must never pass the gate, and a
// silenced turn must stay unable to reach a model even if the wrapper cannot find its run (OpenClaw
// 2026.11 can rotate a run's session id mid-run).
test('no native route: a stored restricted route is refused visibly; a silenced turn cannot reach a model', async () => {
  for (const stored of ['premium', 'code']) {
    const { router, observed } = make(config({ nativeAgentRoutes: { main: [] } }));
    const ctx = internal(`b1-${stored}`, 'task', stored);
    assert.equal(await router.beforeModelResolve({ prompt: 'relay' }, ctx), undefined);
    const gate = router.beforeAgentRun({ prompt: 'relay' }, ctx);
    assert.equal(gate.outcome, 'block', stored);
    assert.equal(observed.filter(o => o.event === 'internal-turn-silenced').length, 0, stored);
  }
  const { router } = make(config({ nativeAgentRoutes: { main: [] } }));
  const ctx = internal('b1-unknown', 'plugin', 'bailian-token-plan/deepseek-v4.1-flash:high');
  await router.beforeModelResolve({ prompt: 'wake' }, ctx);
  assert.deepEqual(router.beforeAgentRun({ prompt: 'wake' }, ctx), { outcome: 'pass' });
  let calls = 0;
  const wrapped = router.wrapStreamFn({ agentId: 'main', streamFn: async () => { calls++; throw new Error('must not call the gateway'); } });
  // Lookup misses (rotated session id): the wrapper's own route check still refuses the unknown model.
  await assert.rejects(async () => drain(await wrapped(model('bailian-token-plan/deepseek-v4.1-flash:high'), { messages: [] },
    { apiKey: KEY, sessionId: 'rotated-session' })), /rein_router_transport_disallowed/);
  assert.equal(calls, 0);
});

test('an unavailable console gateway never silences a continuation whose stored model is a restricted route', async () => {
  // Console mode: the native branch returns before choosing a route, and the wrapper does not throw,
  // so only an unknown or natively allowed model may be silenced (#346 re-check).
  const c = config({ gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_TEST_GATEWAY_KEY', subscriptionOnly: false,
    managed: { binaryPath: '/opt/fixture/magpie', homeDir: '/var/lib/fixture', mode: 'console' } } });
  const down = async () => ({ ok: false, status: 503, body: { cancel: async () => {} } });
  for (const [stored, silenced] of [['code', false], ['premium', false], ['general', true], ['bailian-token-plan/deepseek-v4.1-flash:high', true]]) {
    const { router, observed } = make(c, { fetchImpl: down });
    const ctx = internal(`gw-${stored}`, 'task', stored);
    assert.equal(await router.beforeModelResolve({ prompt: 'relay' }, ctx), undefined, stored);
    const gate = router.beforeAgentRun({ prompt: 'relay' }, ctx);
    assert.equal(observed.some(o => o.event === 'internal-turn-silenced'), silenced, stored);
    assert.equal(gate.outcome, silenced ? 'pass' : 'block', stored);
  }
});

test('a continuation that moved off the Magpie provider is refused, never silenced (#346 re-review N1)', async () => {
  const { router, observed } = make(config({ nativeAgentRoutes: { main: [] } }));
  const ctx = { ...internal('n1', 'plugin', 'gpt-fallback'), modelProviderId: 'openai' };
  await router.beforeModelResolve({ prompt: 'wake' }, { ...ctx, modelProviderId: 'rein-magpie', modelId: 'auto' });
  const gate = router.beforeAgentRun({ prompt: 'wake' }, ctx);
  assert.equal(gate.outcome, 'block');
  assert.equal(observed.filter(o => o.event === 'internal-turn-silenced').length, 0);
});
