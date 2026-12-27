import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createUsageLedger } from '../plugins/rein-router/usage-limits.mjs';
import { validateRouterConfig, buildOpenClawFragment } from '../plugins/rein-router/policy.mjs';
import { assertRuntimeConfig, createRouter } from '../plugins/rein-router/runtime.mjs';
import { reserveSlackDecision } from '../plugins/rein-router/slack-text-window.mjs';
import { validateParticipationConfig } from '../plugins/rein-slack-participation/config.mjs';
import routerEntry from '../plugins/rein-router/index.ts';
import participationEntry from '../plugins/rein-slack-participation/index.ts';

const scope = { channelId: 'CFIXTURE1', workspaceId: 'TFIXTURE1', agentId: 'main', accountId: 'default' };
const sender = 'UALICE01';
const sessionKey = 'agent:main:slack:channel:cfixture1:thread:1800000000.001000';
const epoch = 1800000000000;
const trial = (now = epoch) => ({ channelId: scope.channelId, workspaceId: scope.workspaceId, senderIds: [sender],
  startsAt: now - 10000, expiresAt: now + 60000, maxDecisions: 1, maxGatewayRequestsPerDay: 2 });
const baseUrl = 'http://127.0.0.1:3425/v1';
const config = (now = epoch) => ({ enabled: true, gateway: { baseUrl, apiKeyEnvVar: 'GENERAL_KEY', subscriptionOnly: false },
  routes: ['general', 'paid'].map(id => ({ id, gatewayModel: 'fixture/' + id, provider: 'Fixture', purpose: 'Fixture',
    gatewayKeyEnvVar: 'SINGLE_KEY', billingSource: 'Synthetic', billingVerified: true,
    billingMode: id === 'general' ? 'subscription' : 'pay-as-you-go', effort: 'high', maxTokens: 4096, contextWindow: 8192 })),
  allowPaidUsage: true, defaultRoute: 'general', decision: { allowPaidJev: true }, slackTextWindow: trial(now) });
function host(now = epoch) {
  const h = buildOpenClawFragment(config(now), '/fixture');
  h.channels = { slack: { enabled: true, channels: { [scope.channelId]: { enabled: true, users: [sender] } } } };
  h.agents.defaults.decisionModel = 'typesafe/jev-1.13.0';
  h.agents.list = [{ id: 'main' }];
  h.plugins.entries.typesafe = { enabled: true };
  h.plugins.entries['rein-slack-participation'] = { enabled: true, config: { boundedChannelId: scope.channelId,
    policy: { enabled: true, recordEvidence: true, duties: 'Help volunteers.', channels: [scope] } } };
  return h;
}
function state(t, clock = () => epoch) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-text-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const open = () => createUsageLedger({ stateDir: dir, clock });
  const usage = open();
  t.after(() => usage.close());
  return { dir, usage, open };
}
function event(now = epoch) {
  return { sendPolicy: 'deny', ctx: { Provider: 'slack', Surface: 'slack', AccountId: 'default', AgentId: 'main',
    ChatType: 'channel', NativeChannelId: scope.channelId, ChatId: scope.channelId, GroupSpace: scope.workspaceId,
    InboundAccessAuthorized: true, SenderId: sender, SessionKey: sessionKey, WasMentioned: false,
    MessageSid: ((now - 1000) / 1000).toFixed(6), CommandBody: '¿Qué formato sirve para imprimir este cartel?' } };
}
const context = () => ({ dispatcher: { getQueuedCounts: () => ({}) }, recordProcessed() {}, markIdle() {} });
const source = () => ({ sessionKey, agentId: 'main', sessionId: 'session', runId: 'run', chatId: scope.channelId,
  channel: 'slack', accountId: 'default', senderId: sender, messageProvider: 'slack', trigger: 'user',
  modelProviderId: 'rein-magpie', modelId: 'auto' });

test('opt-in requires one exact reviewed room, explicit senders, expiry and one verified subscription', () => {
  const h = host(), c = validateRouterConfig(config());
  assert.doesNotThrow(() => assertRuntimeConfig(c, h));
  h.channels.slack.channels[scope.channelId].users.push('UBOB0001');
  assert.throws(() => assertRuntimeConfig(c, h));
  h.channels.slack.channels[scope.channelId].users = ['UBOB0001'];
  assert.throws(() => assertRuntimeConfig(c, h));
  for (const delta of [{ startsAt: -1 }, { startsAt: 86399999, expiresAt: 86400001 }, { expiresAt: epoch + 900000 }, { senderIds: [] }, { senderIds: [sender, sender] },
    { workspaceId: '*' }, { channelId: '*' }, { maxDecisions: 0 }, { maxGatewayRequestsPerDay: 33 }, { unknown: true }])
    assert.throws(() => validateRouterConfig({ ...config(), slackTextWindow: { ...trial(), ...delta } }));
  for (const change of [r => { r.defaultRoute = 'paid'; }, r => { r.fallbackRoutes = ['paid']; },
    r => { delete r.routes[0].gatewayKeyEnvVar; }, r => { r.routes[0].gatewayKeyEnvVar = 'GENERAL_KEY'; },
    r => { r.routes[0].billingVerified = false; }, r => { r.routes[0].access = 'admin-complex-coding'; }]) {
    const raw = config(); change(raw); assert.throws(() => validateRouterConfig(raw));
  }
  const entry = h.plugins.entries['rein-slack-participation'].config;
  assert.throws(() => validateParticipationConfig({ ...entry, boundedChannelId: 'COTHER01' }));
  assert.throws(() => validateParticipationConfig({ ...entry, policySource: 'review-store' }));
});

test('the original two hooks use the native rubric and consume one durable reservation only on a fresh passive dispatch', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  const now = Date.now(), h = host(now), { dir } = state(t);
  const handlers = [], dispose = [], requests = [];
  t.after(() => dispose.reverse().forEach(f => f()));
  for (const entry of [routerEntry, participationEntry]) entry.register({
    config: h, pluginConfig: h.plugins.entries[entry.id].config, logger: { warn() {}, info() {} },
    runtime: { config: { current: () => h }, state: { resolveStateDir: () => dir },
      events: { onAgentEvent: () => () => {} }, decisions: { evaluate: async (batch, options) => {
        requests.push({ batch, options }); options.assertCurrent();
        const yes = { type: 'boolean', probabilityTrue: .97 };
        return { status: 'ok', result: { answers: { dutyRelevant: yes, helpful: yes } } };
      } } },
    lifecycle: { onDispose: f => dispose.push(f) }, registerProvider() {}, registerTool() {},
    on(name, fn, opts) { if (name === 'reply_dispatch') handlers.push([opts.priority, fn]); },
  });
  const hook = priority => handlers.find(([n]) => n === priority)[1];
  const dispatch = async (e, includeRouter = true) => {
    const ctx = context();
    if (includeRouter) await hook(201)(e, ctx);
    return await hook(200)(e, ctx) ?? await hook(199)(e, ctx);
  };
  // A missing or detached binding can leave a receipt request to native dispatch.
  // Explicit intent stays native. A passive attachment cannot spend the text slot.
  for (const mentioned of [true, false]) {
    const receipt = event(now - (mentioned ? 4000 : 3000));
    Object.assign(receipt.ctx, { WasMentioned: mentioned, CommandBody: 'Please confirm receipt.',
      MediaPath: 'fixture.txt', MediaPaths: ['fixture.txt'], MediaType: 'text/plain' });
    const result = await dispatch(receipt);
    if (mentioned) assert.equal(result, undefined);
    else assert.equal(result.handled, true);
    assert.equal(requests.length, 0);
  }
  const command = event(now - 5000);
  command.ctx.CommandBody = ' /partnership prepare-test';
  assert.equal(await dispatch(command), undefined);
  assert.equal(requests.length, 0);
  const mention = event(now); mention.ctx.WasMentioned = true;
  assert.equal(await dispatch(mention), undefined);
  assert.equal((await dispatch(event(now - 2000), false)).handled, true);
  const other = event(now - 1000); other.ctx.SenderId = 'UBOB0001';
  assert.equal((await dispatch(other)).handled, true);
  assert.equal(requests.length, 0);
  assert.equal(await dispatch(event(now)), undefined);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.purpose, 'rein-router.participation');
  assert.equal(requests[0].batch.state.currentMessage, event(now).ctx.CommandBody);
  assert.equal((await dispatch(event(now + 100))).handled, true);
  assert.equal(requests.length, 1);
});

test('malformed, stale, changed and unpriced sources fail before reservation, expiry and retries revoke the grant', t => {
  let now = epoch;
  const { usage, open } = state(t, () => now), h = host();
  const reserve = (e, db = usage) => reserveSlackDecision(trial(), e, context(), db, () => h, () => now);
  for (const patch of [{ SenderId: 'UBOB0001' }, { SenderIsBot: true }, { MediaPaths: ['private'] }, { GroupSpace: 'TOTHER01' },
    { NativeChannelId: 'COTHER01' }, { MessageSid: '1799999000.000001' }, { MessageSid: '1800000001.000001' },
    { MessageSidFull: '1799999999.000001' },
    { SessionKey: 'agent:main:slack:channel:cfixture123' }, { InboundAccessAuthorized: false }]) {
    const e = event(); Object.assign(e.ctx, patch); assert.equal(reserve(e), undefined);
  }
  h.agents.defaults.decisionModel = 'typesafe/jev-latest';
  assert.equal(reserve(event()), undefined);
  h.agents.defaults.decisionModel = 'typesafe/jev-1.13.0';
  const check = reserve(event());
  const second = open();
  try {
    assert.throws(() => reserve(event(), second));
    assert.throws(() => reserve(event(epoch + 100), second));
  } finally { second.close(); }
  for (let i = 0; i < 32; i++) check();
  assert.throws(check);
  now += 60000;
  assert.equal(reserve(event()), undefined);
});

const key = 'sk-magpie-key-fixture-singleton-00000000';
const model = { id: 'general', provider: 'rein-magpie', baseUrl, api: 'openai-completions' };
function worker(t, options = {}) {
  const clock = options.clock ?? (() => epoch);
  const { usage } = state(t, clock);
  const attempted = [], routed = [];
  const router = createRouter({ config: config(), usage, clock, hostConfig: options.hostConfig ?? (() => host()),
    decisions: { evaluate: async () => { routed.push(true); return { status: 'unavailable' }; } },
    environment: options.environment ?? { GENERAL_KEY: 'sk-magpie-key-fixture-general-00000000', SINGLE_KEY: key },
    fetchImpl: options.fetchImpl ?? (async (url, init) => {
      if (url !== baseUrl + '/models' || init.headers.Authorization !== 'Bearer ' + key ||
          init.headers.Origin !== 'null' || init.redirect !== 'error') throw new Error('unexpected request');
      return Response.json({ data: [{ id: 'fixture/general' }] });
    }) });
  const invoke = simpleCompletion => router.wrapStreamFn({ agentId: 'main', simpleCompletion, streamFn: async (m, _context, opts) => {
    const payload = await opts.onPayload({ tools: [{}], functions: [{}], tool_choice: 'auto', max_tokens: 9900 });
    attempted.push({ id: m.id, key: opts.apiKey, payload });
    const message = { role: 'assistant', content: [], stopReason: 'error', status: 503, errorMessage: '503 fixture' };
    return { async *[Symbol.asyncIterator]() { yield { type: 'error', reason: 'error', error: message }; },
      result: async () => message };
  } });
  const call = (simple = false, m = model) => invoke(simple)(m, {}, { sessionId: 'session' });
  return { router, attempted, routed, call };
}
async function admit(r) {
  const x = source();
  const selected = await r.beforeModelResolve({ prompt: '¿Qué formato sirve?' }, x);
  assert.equal(selected?.modelOverride, 'general');
  assert.equal(r.beforeAgentRun({}, { ...x, modelId: 'general' }).outcome, 'pass');
}
async function drain(output) { for await (const _ of output) { /* wait for stream settlement, including silent rejection */ } }

test('native worker reuses singleton admission, strips tools, blocks direct and compact tools, and cannot fall back', async t => {
  const { router, routed, attempted, call } = worker(t);
  await admit(router);
  assert.equal(routed.length, 0);
  for (const toolName of ['decision_evaluate', 'exec', 'dispatch_action', 'web_search', 'sessions_spawn', 'cron'])
    assert.equal((await router.beforeToolCall({ toolName }, source())).block, true);
  assert.throws(() => call(true), /origin_required/);
  assert.throws(() => call(false, { ...model, id: 'paid' }), /origin_required/);
  await drain(call());
  assert.deepEqual(attempted, [{ id: 'fixture/general:high', key, payload: { model: 'fixture/general:high', max_tokens: 2048 } }]);
  await drain(call());
  await drain(call());
  assert.equal(attempted.length, 2);
  router.lifecycleEvent({ stream: 'lifecycle', runId: 'run', data: { phase: 'end', executionSettled: true } });
  assert.throws(() => call(), /origin_required/);
  assert.equal((await router.beforeToolCall({ toolName: 'exec' }, source())).block, true);
});

test('expired or mismatched turns, native wakes and a forced paid preference cannot reach the selected model', async t => {
  const { router, routed } = worker(t);
  for (const [i, patch] of [{ trigger: 'cron', senderId: undefined }, { accountId: 'other' },
    { modelId: 'paid' }, { channelContext: { sender: { id: 'UBOB0001' } } },
    { inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' }, senderId: undefined },
    { sessionKey: 'agent:main:other' }].entries()) {
    const turn = { ...source(), ...patch, runId: 'run-' + i };
    assert.equal(await router.beforeModelResolve({}, turn), undefined);
    assert.equal(router.beforeAgentRun({}, { ...turn, modelId: 'general' }).outcome, 'block');
  }
  assert.equal(routed.length, 0);
  const expired = worker(t, { clock: () => epoch + 60000 });
  assert.equal(expired.router.beforeAgentRun({}, { ...source(), modelId: 'general' }).outcome, 'block');
});

test('gateway key scope and expiry checked again across the asynchronous lookup', async t => {
  for (const expire of [true, false]) {
    let now = epoch;
    const { router, call, attempted } = worker(t, { clock: () => now, fetchImpl: async () => {
      if (expire) now += 60000;
      return Response.json({ data: expire ? [{ id: 'fixture/general' }] : [{ id: 'fixture/general' }, { id: 'fixture/paid' }] });
    } });
    await admit(router); await drain(call());
    assert.equal(attempted.length, 0);
  }
});

test('normal routing and tools survive outside the selected user and room', async t => {
  const { router, routed } = worker(t);
  for (const patch of [{ senderId: 'UBOB0001' }, { chatId: 'COTHER01', sessionKey: 'agent:main:slack:channel:cother01' }]) {
    const ctx = { ...source(), ...patch, runId: 'other-' + routed.length, sessionId: 'other-session' };
    await router.beforeModelResolve({ prompt: 'ordinary request' }, ctx);
    assert.equal(await router.beforeToolCall({ toolName: 'exec' }, ctx), undefined);
  }
  assert.equal(routed.length, 2);
});

test('revocation, model drift, audience expansion and expiry cancel the existing native grant', t => {
  for (const revoke of [
    h => { h.plugins.entries['rein-router'].config.decision.allowPaidJev = false; },
    h => { h.plugins.entries['rein-slack-participation'].enabled = false; },
    h => { Object.assign(h.plugins.entries['rein-slack-participation'].config, { policySource: 'review-store', reviewScope: scope }); },
    h => { h.plugins.entries.typesafe.config = { baseUrl: 'https://fixture.invalid' }; },
    h => { h.agents.defaults.decisionModel = 'typesafe/jev-1.16.0'; },
    h => { h.channels.slack.channels[scope.channelId].users.push('UBOB0001'); },
    (_h, controller) => controller.abort(),
  ]) {
    const h = structuredClone(host()), { usage } = state(t), controller = new AbortController();
    const check = reserveSlackDecision(trial(), event(), { abortSignal: controller.signal }, usage, () => h, () => epoch);
    check();
    revoke(h, controller);
    assert.throws(check);
  }
  let now = epoch;
  const check = reserveSlackDecision(trial(), event(), context(), state(t).usage, host, () => now);
  now += 60000;
  assert.throws(check);
});

test('a changed key or retired window cannot send after admission, even if the lookup succeeds', async t => {
  for (const change of ['key', 'marker', 'audience']) {
    const h = structuredClone(host()), environment = { SINGLE_KEY: key };
    const { router, call, attempted } = worker(t, { environment, hostConfig: () => h, fetchImpl: async () => {
      if (change === 'key') environment.SINGLE_KEY = key + 'rotated';
      if (change === 'marker') delete h.plugins.entries['rein-slack-participation'].config.boundedChannelId;
      if (change === 'audience') h.channels.slack.channels[scope.channelId].users = [];
      return Response.json({ data: [{ id: 'fixture/general' }] });
    } });
    await admit(router);
    await drain(call());
    assert.equal(attempted.length, 0);
  }
});

test('locked models still require a real user source and a fresh lease, including queued Slack peers', async t => {
  const { router, call, attempted } = worker(t);
  const locked = { ...source(), modelId: 'general', chatId: sessionKey.slice('agent:main:slack:channel:'.length) };
  for (const patch of [{ inputProvenance: { kind: 'internal_system' } }, { messageProvider: 'teams' },
    { trigger: 'heartbeat' }, { sessionId: undefined }, { modelProviderId: 'other' }])
    assert.equal(router.beforeAgentRun({}, { ...locked, ...patch, runId: 'bad' }).outcome, 'block');
  assert.equal(router.beforeAgentRun({}, locked).outcome, 'pass');
  // No attribution while another run in this session is still unsettled.
  assert.throws(() => call(), /origin_required/);
  router.lifecycleEvent({ stream: 'lifecycle', runId: 'bad', data: { phase: 'end', executionSettled: true } });
  await drain(call());
  assert.equal(attempted.length, 1);
  assert.equal(router.beforeAgentRun({}, { ...locked, senderId: 'UBOB0001' }).outcome, 'block');
  assert.throws(() => call(), /origin_required/);
});
