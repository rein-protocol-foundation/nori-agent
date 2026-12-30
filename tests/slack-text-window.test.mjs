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

function registeredPassive(t, h, dir, evaluate, evidence = {}) {
  const handlers = new Map(), dispose = [];
  t.after(() => dispose.reverse().forEach(fn => fn()));
  for (const entry of [routerEntry, participationEntry]) entry.register({
    config: h, pluginConfig: h.plugins.entries[entry.id].config, logger: { warn() {}, info() {} },
    runtime: { config: { current: () => h }, state: { resolveStateDir: () => dir },
      events: { onAgentEvent: () => () => {} }, decisions: { evaluate } },
    lifecycle: { onDispose: fn => dispose.push(fn) }, registerProvider() {}, registerTool() {},
    on(name, fn, opts) {
      if (name === 'reply_dispatch') handlers.set(opts.priority, fn);
      else if (entry === participationEntry) evidence[name] = fn;
    },
  });
  return async (e, includeRouter = true) => {
    const ctx = context();
    if (includeRouter) handlers.get(201)(e, ctx);
    return await handlers.get(200)(e, ctx) ?? await handlers.get(199)(e, ctx);
  };
}
const positive = () => {
  const yes = { type: 'boolean', probabilityTrue: .97 };
  return { status: 'ok', result: { answers: { dutyRelevant: yes, helpful: yes } } };
};

test('the original two hooks use the native rubric and consume one durable reservation only on a fresh passive dispatch', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  const now = Date.now(), h = host(now), { dir } = state(t);
  const requests = [];
  const dispatch = registeredPassive(t, h, dir, async (batch, options) => {
    requests.push({ batch, options });
    options.assertCurrent();
    return positive();
  });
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
  assert.equal(requests[0].options.agentId, 'main');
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
  const router = createRouter({ config: options.config ?? config(), usage, clock, hostConfig: options.hostConfig ?? (() => host()),
    decisions: { evaluate: async () => { routed.push(true); return { status: 'unavailable' }; } },
    environment: options.environment ?? { GENERAL_KEY: 'sk-magpie-key-fixture-general-00000000', SINGLE_KEY: key },
    fetchImpl: options.fetchImpl ?? (async (url, init) => {
      if (url !== baseUrl + '/models' || init.headers.Authorization !== 'Bearer ' + key ||
          init.headers.Origin !== 'null' || init.redirect !== 'error') throw new Error('unexpected request');
      return Response.json({ data: [{ id: 'fixture/general' }] });
    }) });
  const invoke = simpleCompletion => router.wrapStreamFn({ agentId: 'main', simpleCompletion, streamFn: async (m, _context, opts) => {
    const payload = await opts.onPayload({ tools: options.tools ?? [{}], functions: [{}], tool_choice: 'auto', max_tokens: 9900 });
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

function assignmentWorker(t, tools) {
  const h = structuredClone(host());
  const c = config();
  const { startsAt, expiresAt, maxDecisions } = c.slackTextWindow;
  const decisionWindow = { startsAt, expiresAt, maxDecisions, model: h.agents.defaults.decisionModel };
  c.slackAssignmentWindow = { ...c.slackTextWindow, ...decisionWindow };
  delete c.slackTextWindow;
  h.plugins.entries['rein-router'].config = structuredClone(c);
  delete h.plugins.entries['rein-slack-participation'];
  h.plugins.entries['rein-acp'] = { enabled: true, config: { enabled: true, taskLoop: true, channel: scope,
    assignmentIntake: { channelId: scope.channelId, senders: [sender], publicSyncApproved: true, progressComments: true, decisionWindow } } };
  const room = h.channels.slack.channels[scope.channelId];
  room.requireMention = true;
  room.users.push(...Array.from({ length: 6 }, (_, i) => 'UOTHER0' + i));
  const w = worker(t, { config: c, hostConfig: () => h, tools });
  function dispatch(patch = {}, written) {
    const e = event();
    Object.assign(e.ctx, { WasMentioned: true }, patch);
    w.router.assignmentSources.dispatched(e);
    w.router.assignmentSources.written({ message: { role: 'user', __openclaw: { transport: {
      messageId: written ?? e.ctx.MessageSid } } } }, source());
  }
  return { ...w, h, c, room, dispatch };
}

test('mentioned assignment routes to the singleton with only native assignment actions, including compact dispatch', async t => {
  const actions = ['register_assignment', 'resolve_assignment', 'record_blocker', 'record_unblock'];
  const tools = ['rein_task', 'exec', 'dispatch_action', 'decision_evaluate'].map(name => ({ type: 'function', function: {
    name, parameters: { type: 'object', properties: name === 'dispatch_action' ? { id: {}, args: {} }
      : { action: { enum: ['stop', ...actions] } } } } }));
  const { router, attempted, routed, call, dispatch, c, h } = assignmentWorker(t, tools);
  assert.doesNotThrow(() => assertRuntimeConfig(validateRouterConfig(c), h));
  dispatch();
  await admit(router);
  assert.equal(routed.length, 0);
  const tool = (toolName, params) => router.beforeToolCall({ toolName, params }, source());
  for (const action of actions) {
    assert.equal(await tool('rein_task', { action }), undefined);
    assert.equal(await tool('dispatch_action', { id: 'openclaw:rein-acp:rein_task', args: { action } }), undefined);
  }
  for (const name of ['exec', 'sessions_spawn', 'web_search', 'decision_evaluate', 'cron', 'rein_continuation'])
    assert.ok((await tool(name, {})).block);
  for (const params of [{ id: 'rein_task', args: { action: 'change' } },
    { id: 'rein_task', args: { action: actions[0] }, 'args.action': 'stop' },
    { id: 'dispatch_action', args: { id: 'rein_task', args: { action: actions[0] } } }])
    assert.ok((await tool('dispatch_action', params)).block);
  assert.ok((await tool('rein_task', { action: 'create_agent' })).block);
  assert.throws(() => call(true), /origin_required/);
  await drain(call());
  assert.equal(attempted.length, 1);
  const payload = attempted[0].payload;
  assert.equal(attempted[0].key, key);
  assert.deepEqual(payload.tools.map(t => t.function.name), ['rein_task', 'dispatch_action']);
  assert.deepEqual(payload.tools[0].function.parameters.properties.action.enum, actions);
  assert.deepEqual(payload.tools[1].function.parameters.properties.args.properties.action.enum, actions);
  assert.equal(payload.functions, undefined);
  assert.equal(tools[0].function.parameters.properties.action.enum[0], 'stop');
  h.plugins.entries['rein-acp'].config.assignmentIntake.progressComments = false;
  assert.ok((await tool('rein_task', { action: 'record_blocker' })).block);
  h.plugins.entries['rein-acp'].config.assignmentIntake.decisionWindow.maxDecisions++;
  assert.ok((await tool('rein_task', { action: actions[0] })).block);
  await drain(call());
  assert.equal(attempted.length, 1);
});

test('assignment ingress requires a fresh matching write and never reuses a source after settlement', async t => {
  const { router, dispatch, routed } = assignmentWorker(t);
  const gate = runId => router.beforeAgentRun({}, { ...source(), runId, modelId: 'general' }).outcome;
  assert.equal(gate('absent'), 'block');
  for (const [i, delta] of [{ WasMentioned: false }, { SenderId: 'UOTHER01' }, { MediaPaths: ['private'] },
    { MessageSid: '1799999989.000000' }, { MessageSid: '1800000001.000001' }].entries()) {
    dispatch(delta);
    assert.equal(gate('stale' + i), 'block');
  }
  dispatch({}, '1799999998.000001');
  assert.equal(gate('wrong-write'), 'block');
  dispatch();
  await admit(router);
  router.lifecycleEvent({ stream: 'lifecycle', runId: 'run', data: { phase: 'end', executionSettled: true } });
  dispatch();
  assert.equal(gate('replay'), 'block');
  dispatch({ MessageSid: '1800000000.000000' });
  assert.equal(gate('fresh'), 'pass');
  assert.equal(routed.length, 0);
});

test('assignment windows never replace passive windows or change unrelated Slack routing', async t => {
  const { c, h, room, router, routed } = assignmentWorker(t);
  for (const delta of [{ slackTextWindow: trial() }, { fallbackRoutes: ['paid'] }, { decision: { allowPaidJev: false } },
    { slackAssignmentWindow: { ...c.slackAssignmentWindow, model: 'typesafe/jev-latest' } }])
    assert.throws(() => validateRouterConfig({ ...c, ...delta }));
  const other = { ...source(), chatId: 'COTHER01', sessionKey: 'agent:main:slack:channel:cother01' };
  await router.beforeModelResolve({ prompt: 'ordinary request' }, other);
  assert.equal(await router.beforeToolCall({ toolName: 'exec' }, other), undefined);
  assert.equal(routed.length, 1);
  room.requireMention = false;
  assert.throws(() => assertRuntimeConfig(validateRouterConfig(c), h));
});

test('assignment mode cannot silently fall back to a tool-free request or a native wake', async t => {
  const { router, dispatch, call, attempted } = assignmentWorker(t, [{ type: 'function', function: { name: 'exec' } }]);
  dispatch();
  await admit(router);
  await drain(call());
  assert.equal(attempted.length, 0);
  const wake = { ...source(), runId: 'background', trigger: 'cron', senderId: undefined };
  assert.equal(await router.beforeModelResolve({}, wake), undefined);
  assert.equal(router.beforeAgentRun({}, { ...wake, modelId: 'general' }).outcome, 'block');
});

async function agentScope() {
  const { createRequire } = await import('node:module');
  const sdk = createRequire(new URL('../plugins/rein-router/package.json', import.meta.url));
  return import(sdk.resolve('openclaw/plugin-sdk/agent-scope-runtime'));
}

test('a paired assignment window uses a distinct native decision role without changing main or passive routing', async t => {
  const { resolveAgentConfig } = await agentScope();
  const { h, c } = assignmentWorker(t);
  const reviewAgentId = 'nori-assignment-review';
  const model = c.slackAssignmentWindow.model;
  delete h.agents.list;
  h.agents.ownership = 'explicit';
  h.agents.entries = { main: {}, [reviewAgentId]: { decisionModel: model, tools: { deny: ['*'] }, skills: [] } };
  h.agents.defaults.decisionModel = 'typesafe/jev-latest';
  const entries = h.plugins.entries;
  const decision = entries['rein-acp'].config.assignmentIntake.decisionWindow;
  c.slackAssignmentWindow.reviewAgentId = reviewAgentId;
  entries['rein-router'].config = structuredClone(c);
  assert.throws(() => assertRuntimeConfig(validateRouterConfig(c), h));
  decision.reviewAgentId = reviewAgentId;
  assert.doesNotThrow(() => assertRuntimeConfig(validateRouterConfig(c), h));
  assert.equal(resolveAgentConfig(h, reviewAgentId).decisionModel, model);
  assert.equal(resolveAgentConfig(h, 'main').decisionModel ?? h.agents.defaults.decisionModel, 'typesafe/jev-latest');
  delete h.agents.entries[reviewAgentId].decisionModel;
  assert.throws(() => assertRuntimeConfig(validateRouterConfig(c), h));
  c.slackAssignmentWindow.reviewAgentId = 'main';
  assert.throws(() => validateRouterConfig(c));
  const passive = config();
  passive.slackTextWindow.reviewAgentId = reviewAgentId;
  assert.throws(() => validateRouterConfig(passive));
});

const reviewer = 'nori-participation-review';
const pin = 'typesafe/jev-1.13.0';
function dedicated() {
  const h = structuredClone(host());
  delete h.agents.list;
  h.agents.ownership = 'explicit';
  h.agents.defaults.decisionModel = 'typesafe/jev-latest';
  h.agents.entries = { main: {}, [reviewer]: { decisionModel: pin, skills: [], tools: { deny: ['*'] } } };
  const c = h.plugins.entries['rein-router'].config;
  const w = Object.assign(c.slackTextWindow, { reviewAgentId: reviewer, model: pin });
  return { h, c, w };
}

test('only an isolated passive decision owner can opt in, with no assignment role or shared fallback', async t => {
  const { resolveAgentConfig } = await agentScope();
  const { h, c } = dedicated();
  assert.doesNotThrow(() => assertRuntimeConfig(validateRouterConfig(c), h));
  assert.equal(resolveAgentConfig(h, reviewer).decisionModel, pin);
  assert.equal(resolveAgentConfig(h, 'main').decisionModel ?? h.agents.defaults.decisionModel, 'typesafe/jev-latest');
  for (const bad of [{ reviewAgentId: reviewer }, { model: pin }, { model: pin, reviewAgentId: 'main' },
    { model: pin, reviewAgentId: 'nori-assignment-review' }, { model: 'typesafe/jev-latest', reviewAgentId: reviewer },
    { model: 'typesafe/jev-1.16.0', reviewAgentId: reviewer }])
    assert.throws(() => validateRouterConfig({ ...config(), slackTextWindow: { ...trial(), ...bad } }));
  const { usage } = state(t);
  const full = dedicated();
  const five = [sender, 'UOTHER01', 'UOTHER02', 'UOTHER03', 'UOTHER04'];
  full.w.senderIds = five;
  full.h.channels.slack.channels[scope.channelId].users = five.toReversed();
  assert.doesNotThrow(() => assertRuntimeConfig(validateRouterConfig(full.c), full.h));
  assert.throws(() => validateRouterConfig({ ...full.c, developmentChannels: [scope] }));
  full.h.channels.slack.channels[scope.channelId].users[0] = 'UOTHER05';
  assert.throws(() => assertRuntimeConfig(validateRouterConfig(full.c), full.h));
  for (const alter of [
    x => { delete x.agents.entries[reviewer]; },
    x => { x.agents.entries[reviewer].decisionModel = 'typesafe/jev-latest'; },
    x => { x.agents.entries[reviewer].skills = ['extra']; },
    x => { x.agents.entries[reviewer].tools.allow = ['exec']; },
    x => { x.agents.entries[reviewer].default = true; },
    x => { x.agents.defaults.systemAgent = { agentId: reviewer }; },
    x => { x.agents.entries[reviewer.toUpperCase()] = {}; },
    x => { x.agents.list = []; },
    x => { x.agents.ownership = 'implicit'; },
    x => { x.bindings = [{ agentId: reviewer }]; },
    x => { x.plugins.entries['rein-slack-participation'].config.policySource = 'review-store'; },
    x => { x.plugins.entries['rein-slack-participation'].config.reviewScope = scope; },
    x => { x.plugins.entries['rein-router'].config.developmentChannels = [scope]; },
    x => { x.plugins.entries['rein-router'].config.scopedPolicies = { main: {} }; },
    x => { x.plugins.entries['rein-router'].config.decision.allowPaidJev = false; },
    x => { x.plugins.entries['rein-router'].config.slackAssignmentWindow = {}; },
    x => { x.channels.slack.channels = { '*': { enabled: true, users: [sender] } }; },
    x => { x.channels.slack.channels[scope.channelId].users.push('UOTHER01'); },
  ]) {
    const { h, c, w } = dedicated();
    const registered = validateRouterConfig(c);
    h.agents.defaults.decisionModel = pin; // A failed owner must not fall back even to pinned main.
    alter(h);
    assert.throws(() => assertRuntimeConfig(registered, h));
    assert.equal(reserveSlackDecision(w, event(), context(), usage, () => h, () => epoch), undefined);
  }
});

test('concurrent registries share one slot, only the decision changes owner and ordinary scopes stay on main', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  const { h, c } = dedicated(), { dir } = state(t);
  const other = 'COTHER01';
  h.plugins.entries['rein-slack-participation'].config.policy.channels.push({ ...scope, channelId: other });
  const calls = [];
  const evaluate = async (input, options) => {
    calls.push(options);
    options.assertCurrent?.();
    return positive();
  };
  const first = registeredPassive(t, h, dir, evaluate), next = registeredPassive(t, h, dir, evaluate);
  const e = event(), copy = structuredClone(e);
  const results = await Promise.all([first(e), next(event(epoch - 200))]);
  assert.equal(results.filter(result => result === undefined).length, 1);
  assert.equal(results.filter(result => result?.handled).length, 1);
  assert.deepEqual(e, copy);
  assert.deepEqual(calls.map(o => [o.agentId, o.purpose]), [[reviewer, 'rein-router.participation']]);
  assert.throws(calls[0].assertCurrent);
  const dev = event();
  Object.assign(dev.ctx, { NativeChannelId: other, ChatId: other, SessionKey: 'agent:main:slack:channel:cother01' });
  assert.equal(await first(dev), undefined);
  assert.deepEqual(calls.map(o => o.agentId), [reviewer, 'main']);
  const { router, routed, call, attempted } = worker(t, { config: c, hostConfig: () => h });
  await admit(router);
  assert.equal((await router.beforeToolCall({ toolName: 'exec' }, source())).block, true);
  await drain(call());
  assert.equal(attempted.length, 1);
  assert.equal(attempted[0].key, key);
  assert.equal(routed.length, 0);
});

test('removing the owner restores the main pin requirement without resetting the spent window', t => {
  const { h, w } = dedicated(), { usage } = state(t);
  const reserve = (window, e) => reserveSlackDecision(window, e, context(), usage, () => h, () => epoch);
  const grant = reserve(w, event());
  grant.assertCurrent();
  const legacy = trial();
  h.plugins.entries['rein-router'].config.slackTextWindow = legacy;
  delete h.agents.entries[reviewer];
  assert.throws(grant.finish);
  assert.equal(reserve(legacy, event(epoch - 100)), undefined);
  h.agents.defaults.decisionModel = pin;
  assert.throws(() => reserve(legacy, event(epoch - 100)));
});

test('discard positive decisions after expiry, omitted checks, exhausted checks or revoked authority', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  for (const fault of ['omitted', 'revoked', 'drift', 'exhausted', 'expired']) {
    const { h } = dedicated(), { dir } = state(t);
    let calls = 0, guard;
    const dispatch = registeredPassive(t, h, dir, async (_input, options) => {
      calls++;
      guard = options.assertCurrent;
      if (fault !== 'omitted') guard();
      if (fault === 'expired') t.mock.timers.tick(60000);
      if (fault === 'drift') delete h.agents.entries[reviewer];
      if (fault === 'revoked') {
        h.bindings = [{ agentId: reviewer }];
        try { guard(); } catch { /* provider swallowed revocation */ }
        delete h.bindings;
      }
      if (fault === 'exhausted') {
        for (let i = 1; i < 32; i++) guard();
        try { guard(); } catch { /* provider swallowed the retry limit */ }
      }
      return positive();
    });
    assert.equal((await dispatch(event())).handled, true, fault);
    assert.equal(calls, 1);
    assert.throws(guard);
  }
});

async function evidenceFor(t, h, dir, e) {
  const { openParticipationEvidence } = await import('../plugins/rein-slack-participation/slack-participation-evidence.mjs');
  const ledger = openParticipationEvidence({ stateDir: dir });
  t.after(() => ledger.close());
  const policy = h.plugins.entries['rein-slack-participation'].config.policy;
  return () => ledger.read({ policy, scope }).find(row => row.messageId === e.ctx.MessageSid);
}

test('the original evidence distinguishes revocation before inference from a negative passive decision', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  for (const revoke of [true, false]) {
    const { h, c } = dedicated(), { dir } = state(t);
    const e = event();
    e.ctx.CommandBody = 'Ya quedó resuelto, gracias.';
    let calls = 0;
    const evaluate = async (input, options) => {
      calls++;
      assert.equal(input.state.currentMessage, e.ctx.CommandBody);
      assert.equal(options.agentId, reviewer);
      options.assertCurrent();
      const answer = positive();
      answer.result.answers.helpful = { type: 'boolean', probabilityTrue: .01 };
      return answer;
    };
    const dispatch = registeredPassive(t, h, dir, evaluate);
    const read = await evidenceFor(t, h, dir, e);
    const result = dispatch(e);
    // The synchronous claim precedes the microtask that would invoke the SDK.
    if (revoke) c.decision.allowPaidJev = false;
    assert.equal((await result).handled, true);
    const row = read();
    assert.equal(row.reason, revoke ? 'decision-unavailable' : 'passive');
    assert.equal(row.classifierCalls, revoke ? 0 : 1);
    assert.equal(row.delivery, 'gate-silence');
    assert.equal(row.actualModel, null);
    c.decision.allowPaidJev = true;
    const reloaded = registeredPassive(t, h, dir, evaluate);
    assert.equal((await reloaded(event(epoch + 100))).handled, true);
    assert.equal(calls, revoke ? 0 : 1);
  }
});

test('the passive timeout retires the grant before an uncooperative SDK finishes', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: epoch });
  const { h } = dedicated(), { dir } = state(t), e = event();
  const late = Promise.withResolvers(), started = Promise.withResolvers();
  const dispatch = registeredPassive(t, h, dir, (_input, options) => {
    options.assertCurrent();
    started.resolve(options);
    return late.promise;
  });
  const read = await evidenceFor(t, h, dir, e);
  const result = dispatch(e);
  const options = await started.promise;
  t.mock.timers.tick(options.timeoutMs);
  assert.equal((await result).handled, true);
  assert.equal(options.signal.aborted, true);
  assert.throws(options.assertCurrent);
  late.resolve(positive());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(read().failure, 'timeout');
  assert.equal(read().delivery, 'gate-silence');
});

test('synthetic final and sent hooks bind only the main worker, never the passive reviewer', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  const { h } = dedicated(), { dir } = state(t), hooks = {};
  const dispatch = registeredPassive(t, h, dir, async (_input, options) => {
    assert.equal(options.agentId, reviewer);
    options.assertCurrent();
    return positive();
  }, hooks);
  const e = event(), runId = 'worker-one', messageId = e.ctx.MessageSid;
  const read = await evidenceFor(t, h, dir, e);
  assert.equal(await dispatch(e), undefined);
  const ctx = { runId, sessionKey, messageId, channelId: 'slack', accountId: 'default',
    senderId: sender, conversationId: scope.channelId };
  const final = agentId => hooks.reply_payload_sending({ kind: 'final', channel: 'slack', sessionKey, runId,
    usageState: { agentId, resolvedRef: 'mock/general' } }, ctx);
  final(reviewer);
  assert.equal(read().actualModel, null);
  final('main');
  const sent = { runId, messageId: '1800000000.002000', to: scope.channelId, success: true };
  hooks.message_sent({ ...sent, runId: 'other' }, ctx);
  assert.equal(read().delivery, 'unobserved');
  hooks.message_sent(sent, ctx);
  hooks.message_sent(sent, ctx);
  const row = read();
  assert.equal(row.workerAgentId, 'main');
  assert.equal(row.workerRunId, runId);
  assert.equal(row.actualModel, 'mock/general');
  assert.equal(row.classifierCalls, 1);
  assert.deepEqual(row.replyMessageIds, [sent.messageId]);
  assert.equal(row.delivery, 'slack-sent');
});
