// #264: rein-router split into model routing, Slack participation and Slack scheduling.
// Config migration, the read-only resolvers the new plugins use, and the deprecated router fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMagpieCatalog, compileCatalog, mergeRouterFragment, ROUTER_HOST_POLICIES } from '../plugins/rein-router/catalog-sync.mjs';
import { validateRouterConfig } from '../plugins/rein-router/policy.mjs';
import { routerAllowsPaidJev, ROUTER_CONFIG_PLUGIN_ID } from '../packages/router-config/host-config.mjs';
import participationEntry from '../plugins/rein-slack-participation/index.ts';
import { addSplitPlugin, migrateRouterSplit, splitEntries, MOVED_ROUTER_FIELDS, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID } from '../scripts/router-split-config.mjs';

const scope = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'main' };
const policy = { enabled: true, version: 'development-v2', duties: 'Help with development.', channels: [scope],
  timeoutMs: 5000, minProbability: 0.8, maxMessageChars: 4000, recordEvidence: true };
const trusted = [{ ...scope, agentId: 'nori-development', botTokenEnvVar: 'SLACK_BOT_TOKEN' },
  { ...scope, channelId: '*', botTokenEnvVar: 'SLACK_BOT_TOKEN' }];
// The live 2026-12-01 shape: Magpie stopgap routes (#280), run budget (#294), context cap (#291).
const liveRouter = () => ({ enabled: true, hooks: { allowConversationAccess: true }, config: {
  contextTokens: 200000, participation: policy, enabled: true,
  gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_MAGPIE_GATEWAY_KEY', subscriptionOnly: false },
  routes: [['general', 'google/models/gemini-3.8-flash'], ['quick', 'google/models/gemini-3.8-flash'],
    ['research', 'google/models/gemini-3.8-flash'], ['code', 'openai/gpt-6.2-astra']].map(([id, gatewayModel]) => ({ id,
    provider: 'fixture', gatewayModel, billingSource: 'fixture', billingMode: 'pay-as-you-go', billingVerified: true,
    purpose: id, effort: 'medium', contextWindow: 200000, maxTokens: 8192 })),
  defaultRoute: 'general', fallbackRoutes: [], allowPaidUsage: true, channels: ['discord', 'slack'],
  adminSenders: [{ channel: 'slack', accountId: 'default', senderId: 'UADMIN001' }],
  developmentChannels: [trusted[0]], trustedSlackChannels: trusted, scheduleInPublicChannels: true,
  decision: { timeoutMs: 3000, minProbability: 0.8, maxPromptChars: 4000, allowPaidJev: true },
  runBudget: { enabled: true, maxToolCalls: 30, maxPromptTokens: 1500000, toolCallsAfterToolFrameworkError: 6, finalModelCalls: 1,
    maxConsecutiveExecRead: 20, agents: { 'nori-development': { maxToolCalls: 80, maxPromptTokens: 4000000, maxConsecutiveExecRead: 0 } } } } });
const liveHost = () => ({ plugins: {
  allow: ['rein-operations', 'slack', 'rein-router', 'typesafe', 'rein-acp'],
  load: { paths: ['/srv/nori/plugins/rein-operations', '/srv/nori/plugins/rein-router', '/srv/nori/vendor/openclaw/extensions/typesafe', '/srv/nori/plugins/rein-acp'] },
  entries: { 'rein-router': liveRouter(), 'rein-acp': { enabled: true } } } });

test('migration adds the two plugins after rein-router and removes only the moved fields from the router (#354)', () => {
  const host = liveHost();
  const migrated = migrateRouterSplit(host, '/unused');
  const expectedRouter = structuredClone(host.plugins.entries['rein-router']);
  for (const field of MOVED_ROUTER_FIELDS) delete expectedRouter.config[field];
  assert.deepEqual(migrated.plugins.entries['rein-router'], expectedRouter, 'every other router field unchanged');
  validateRouterConfig(migrated.plugins.entries['rein-router'].config);
  assert.deepEqual(migrated.plugins.allow, ['rein-operations', 'slack', 'rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID, 'typesafe', 'rein-acp']);
  assert.deepEqual(migrated.plugins.load.paths, ['/srv/nori/plugins/rein-operations', '/srv/nori/plugins/rein-router',
    `/srv/nori/plugins/${PARTICIPATION_PLUGIN_ID}`, `/srv/nori/plugins/${SCHEDULING_PLUGIN_ID}`,
    '/srv/nori/vendor/openclaw/extensions/typesafe', '/srv/nori/plugins/rein-acp']);
  assert.deepEqual(migrated.plugins.entries[PARTICIPATION_PLUGIN_ID],
    { enabled: true, hooks: { allowConversationAccess: true }, config: { policy } });
  assert.deepEqual(migrated.plugins.entries[SCHEDULING_PLUGIN_ID],
    { enabled: true, hooks: { allowConversationAccess: true }, config: { enabled: true, trustedSlackChannels: trusted, scheduleInPublicChannels: true } });
  // Magpie stopgap routes (#280) and the live run budget (#294) are not touched.
  const routes = migrated.plugins.entries['rein-router'].config.routes;
  assert.deepEqual(routes.map(route => [route.id, route.gatewayModel]), [['general', 'google/models/gemini-3.8-flash'],
    ['quick', 'google/models/gemini-3.8-flash'], ['research', 'google/models/gemini-3.8-flash'], ['code', 'openai/gpt-6.2-astra']]);
  assert.equal(migrated.plugins.entries['rein-router'].config.runBudget.agents['nori-development'].maxPromptTokens, 4000000);
  // Nothing else in the host changes.
  const { plugins: _a, ...restMigrated } = migrated; const { plugins: _b, ...restHost } = host;
  assert.deepEqual(restMigrated, restHost);
  assert.equal(host.plugins.entries[PARTICIPATION_PLUGIN_ID], undefined, 'the input is not mutated');
  assert.deepEqual(host.plugins.entries['rein-router'].config.participation, policy, 'the input router keeps its fields');
});

test('migration is idempotent and refuses to overwrite a different new entry', () => {
  const once = migrateRouterSplit(liveHost(), '/unused');
  assert.deepEqual(migrateRouterSplit(once, '/unused'), once);
  // Once migrated (#354: the router keeps no moved field), the host owns its split entries.
  const edited = structuredClone(once);
  edited.plugins.entries[SCHEDULING_PLUGIN_ID].config.scheduleInPublicChannels = false;
  assert.deepEqual(migrateRouterSplit(edited, '/unused'), edited);
  // An unmigrated router with a differing split entry is still refused rather than overwritten.
  const conflicting = liveHost();
  conflicting.plugins.entries[PARTICIPATION_PLUGIN_ID] = { enabled: true, hooks: { allowConversationAccess: true }, config: { policy } };
  conflicting.plugins.entries[SCHEDULING_PLUGIN_ID] = { enabled: true, hooks: { allowConversationAccess: true }, config: { enabled: true, scheduleInPublicChannels: false } };
  assert.throws(() => migrateRouterSplit(conflicting, '/unused'), /router_split_entry_conflict: rein-slack-scheduling/);
  assert.throws(() => migrateRouterSplit({ plugins: { entries: {} } }, '/unused'), /router_split_no_router_entry/);
});

test('migration copies only fields that exist and adds scheduling only for an enabled router', () => {
  const bare = liveRouter();
  for (const field of ['participation', 'trustedSlackChannels', 'scheduleInPublicChannels']) delete bare.config[field];
  assert.deepEqual(splitEntries(bare), { [SCHEDULING_PLUGIN_ID]: { enabled: true } });
  assert.deepEqual(splitEntries({ ...bare, enabled: false }), {});
  const sourced = liveRouter(); sourced.config.participationPolicySource = 'review-store';
  assert.deepEqual(splitEntries(sourced)[PARTICIPATION_PLUGIN_ID], { policy, policySource: 'review-store' });
});

test('#354: the live shape (router copies plus identical split entries) is stripped and nothing else changes', () => {
  const host = migrateRouterSplit(liveHost(), '/unused');
  // Re-add the identical router copies, as on the live host before the field removal.
  Object.assign(host.plugins.entries['rein-router'].config, { participation: structuredClone(policy), trustedSlackChannels: structuredClone(trusted), scheduleInPublicChannels: true });
  const again = migrateRouterSplit(structuredClone(host), '/unused');
  const expected = structuredClone(host);
  for (const field of MOVED_ROUTER_FIELDS) delete expected.plugins.entries['rein-router'].config[field];
  assert.deepEqual(again, expected);
});

test('#354: a disabled router keeps its workspace scope in a disabled scheduling entry', () => {
  for (const [entryEnabled, configEnabled] of [[true, false], [false, true]]) {
    const host = liveHost();
    host.plugins.entries['rein-router'].enabled = entryEnabled;
    host.plugins.entries['rein-router'].config.enabled = configEnabled;
    delete host.plugins.entries['rein-router'].config.participation;
    const migrated = migrateRouterSplit(host, '/unused');
    assert.deepEqual(migrated.plugins.entries[SCHEDULING_PLUGIN_ID],
      { enabled: false, hooks: { allowConversationAccess: true }, config: { enabled: true, trustedSlackChannels: trusted, scheduleInPublicChannels: true } },
      `entry ${entryEnabled} config ${configEnabled}`);
    for (const field of MOVED_ROUTER_FIELDS) assert.ok(!Object.hasOwn(migrated.plugins.entries['rein-router'].config, field), field);
    assert.deepEqual(migrateRouterSplit(migrated, '/unused'), migrated, 'idempotent');
  }
});

test('#354: a partly migrated host is refused instead of re-creating or dropping a split entry', () => {
  const deleted = migrateRouterSplit(liveHost(), '/unused');
  delete deleted.plugins.entries[PARTICIPATION_PLUGIN_ID];
  Object.assign(deleted.plugins.entries['rein-router'].config, { participation: structuredClone(policy), trustedSlackChannels: structuredClone(trusted), scheduleInPublicChannels: true });
  assert.throws(() => migrateRouterSplit(deleted, '/unused'), /router_split_partial/);
  const disabled = migrateRouterSplit(liveHost(), '/unused');
  disabled.plugins.entries[PARTICIPATION_PLUGIN_ID].enabled = false;
  Object.assign(disabled.plugins.entries['rein-router'].config, { participation: structuredClone(policy), trustedSlackChannels: structuredClone(trusted), scheduleInPublicChannels: true });
  assert.throws(() => migrateRouterSplit(disabled, '/unused'), /router_split_entry_conflict: rein-slack-participation/);
  // A router entry without a config block is left exactly as it is.
  const bare = { plugins: { entries: { 'rein-router': { enabled: false } } } };
  assert.deepEqual(migrateRouterSplit(bare, '/unused').plugins.entries['rein-router'], { enabled: false });
});

test('a host without an allow list or load paths still gets loadable entries', () => {
  const config = addSplitPlugin({}, SCHEDULING_PLUGIN_ID, '/x/rein-slack-scheduling', { enabled: true });
  assert.equal(config.plugins.allow, undefined, 'an absent allow list stays absent (it would otherwise deny every other plugin)');
  assert.deepEqual(config.plugins.load.paths, ['/x/rein-slack-scheduling']);
});

test('#354: rein-router no longer accepts the moved fields; the console no longer preserves them', () => {
  assert.deepEqual(MOVED_ROUTER_FIELDS, ['participation', 'participationPolicySource', 'trustedSlackChannels', 'scheduleInPublicChannels']);
  const migrated = { ...liveRouter().config };
  for (const field of MOVED_ROUTER_FIELDS) delete migrated[field];
  validateRouterConfig(migrated);
  for (const field of MOVED_ROUTER_FIELDS) {
    assert.ok(!ROUTER_HOST_POLICIES.includes(field), field);
    assert.throws(() => validateRouterConfig({ ...migrated, [field]: field === 'scheduleInPublicChannels' ? true : field === 'participationPolicySource' ? 'review-store' : field === 'participation' ? policy : trusted }), /router_config_unknown_field/, field);
  }
  const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-router/openclaw.plugin.json', import.meta.url), 'utf8'));
  assert.equal(manifest.configSchema.additionalProperties, false);
  for (const field of MOVED_ROUTER_FIELDS) {
    assert.ok(!Object.hasOwn(manifest.configSchema.properties, field), field);
    assert.ok(!Object.hasOwn(manifest.uiHints ?? {}, field), field);
  }
});

// The console's "dynamic" switch is rein-router decision.allowPaidJev. Participation reads it through the
// router-config resolver, so one switch still governs paid Jev for routing and participation.
const metadata = () => ({ providers: [{ id: 'test', name: 'Test subscription', ready: true, models: [
  { id: 'pro', name: 'Pro', on: true, efforts: ['low', 'medium', 'high'], context: 131072, output: 16384 }] }] });
const gateway = { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_MAGPIE_GATEWAY_KEY', subscriptionOnly: true };
const consolePublish = (host, dynamic) => {
  const fragment = compileCatalog({ catalog: readMagpieCatalog(metadata()), gateway, pluginPath: '/synthetic/plugins/rein-router',
    settings: { enabled: true, dynamic, allowPaidUsage: false, funding: { test: { mode: 'subscription', confirmed: true } }, policy: {}, fallbacks: [] } }).fragment;
  return mergeRouterFragment(host, fragment, { pluginPath: '/synthetic/plugins/rein-router', typesafePath: '/synthetic/typesafe' });
};
function participationJev(host) {
  let allowPaidJev;
  const api = { config: host, pluginConfig: host.plugins.entries[PARTICIPATION_PLUGIN_ID].config,
    runtime: { state: { resolveStateDir: () => '/nonexistent-participation-state' }, decisions: { evaluate: async () => ({ status: 'unavailable' }) } },
    logger: { info() {}, warn() {} }, lifecycle: { onDispose() {} }, on() {} };
  // Observe the flag the entry passes to the participation core: with it off, a passive message is never classified.
  const decisions = [];
  api.runtime.decisions.evaluate = async (...args) => { decisions.push(args); return { status: 'unavailable' }; };
  let dispatch;
  api.on = (name, handler) => { if (name === 'reply_dispatch') dispatch = handler; };
  participationEntry.register(api);
  allowPaidJev = routerAllowsPaidJev(host);
  return { allowPaidJev, dispatch, decisions };
}

test('the router console dynamic switch governs paid Jev for Slack participation', async () => {
  assert.equal(ROUTER_CONFIG_PLUGIN_ID, 'rein-router');
  let host = { plugins: { entries: {} } };
  addSplitPlugin(host, PARTICIPATION_PLUGIN_ID, '/synthetic/plugins/rein-slack-participation', { policy: { ...policy, recordEvidence: false } });
  const passive = { ctx: { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1',
    NativeChannelId: 'CFIXTURE1', ChatId: 'CFIXTURE1', AgentId: 'main', SenderId: 'UALICE01', MessageSid: '1000.001',
    WasMentioned: false, InboundAccessAuthorized: true, CommandBody: 'can someone help with the deployment?',
    BodyForAgent: 'can someone help with the deployment?', SessionKey: 'agent:main:slack:channel:cfixture1' }, sendPolicy: 'allow' };
  const hostCtx = { cfg: {}, dispatcher: { getQueuedCounts: () => ({}) }, recordProcessed() {}, markIdle() {} };
  const evaluated = async current => {
    const run = participationJev(current);
    await run.dispatch?.(structuredClone(passive), hostCtx);
    return { flag: run.allowPaidJev, classified: run.decisions.length > 0 };
  };
  host = consolePublish(host, true);
  assert.equal(host.plugins.entries['rein-router'].config.decision.allowPaidJev, true);
  assert.deepEqual(await evaluated(host), { flag: true, classified: true });
  host = consolePublish(host, false);
  assert.equal(host.plugins.entries['rein-router'].config.decision.allowPaidJev, false);
  assert.deepEqual(await evaluated(host), { flag: false, classified: false });
  host = consolePublish(host, true);
  assert.deepEqual(await evaluated(host), { flag: true, classified: true });
  // The console publish keeps the participation entry as it was.
  assert.deepEqual(host.plugins.entries[PARTICIPATION_PLUGIN_ID].config.policy, { ...policy, recordEvidence: false });
  // A disabled router (entry or config) allows no paid Jev.
  const off = structuredClone(host); off.plugins.entries['rein-router'].enabled = false;
  assert.equal(routerAllowsPaidJev(off), false);
  const configOff = structuredClone(host); configOff.plugins.entries['rein-router'].config.enabled = false;
  assert.equal(routerAllowsPaidJev(configOff), false);
  assert.equal(routerAllowsPaidJev(undefined), false);
});

test('generated configs keep the cron creation gate; a console publish keeps the host scheduling entry', () => {
  // A fresh host: the console adds the scheduling plugin right after the router.
  const fresh = consolePublish({ plugins: { allow: ['slack'], load: { paths: ['/synthetic/plugins/rein-operations'] }, entries: {} } }, false);
  assert.deepEqual(fresh.plugins.load.paths, ['/synthetic/plugins/rein-operations', '/synthetic/plugins/rein-router', `/synthetic/plugins/${SCHEDULING_PLUGIN_ID}`]);
  assert.ok(fresh.plugins.allow.includes(SCHEDULING_PLUGIN_ID));
  assert.deepEqual(fresh.plugins.entries[SCHEDULING_PLUGIN_ID], { enabled: true, hooks: { allowConversationAccess: true }, config: { enabled: true } });
  // A migrated host: its scheduling entry (channels) and load order survive every publish.
  const migrated = migrateRouterSplit(liveHost(), '/unused');
  const published = consolePublish(structuredClone(migrated), true);
  assert.deepEqual(published.plugins.entries[SCHEDULING_PLUGIN_ID], migrated.plugins.entries[SCHEDULING_PLUGIN_ID]);
  assert.deepEqual(published.plugins.entries[PARTICIPATION_PLUGIN_ID], migrated.plugins.entries[PARTICIPATION_PLUGIN_ID]);
  assert.equal(published.plugins.load.paths.filter(path => path.endsWith(`/${SCHEDULING_PLUGIN_ID}`)).length, 1);
  // A deliberate disable is the host's choice, not repaired by the console.
  const disabled = structuredClone(migrated); disabled.plugins.entries[SCHEDULING_PLUGIN_ID] = { enabled: false };
  assert.deepEqual(consolePublish(disabled, false).plugins.entries[SCHEDULING_PLUGIN_ID], { enabled: false });
});

test('#354: a console publish refuses a host that was never migrated, and keeps a migrated host\'s split entries', () => {
  // The pre-migration shape (router fields not moved yet) would lose participation and the workspace scope.
  assert.throws(() => consolePublish(liveHost(), true), /router_split_unmigrated/);
  const migrated = migrateRouterSplit(liveHost(), '/unused');
  const published = consolePublish(structuredClone(migrated), true);
  for (const id of [PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID])
    assert.deepEqual(published.plugins.entries[id], migrated.plugins.entries[id], id);
  assert.deepEqual(published.plugins.entries[SCHEDULING_PLUGIN_ID].config.trustedSlackChannels, trusted, 'the workspace scope survives');
  // The migration script then agrees with what the console wrote: no conflict.
  assert.deepEqual(migrateRouterSplit(structuredClone(published), '/unused').plugins.entries, published.plugins.entries);
});

test('a gate pass is per dispatch object and decision, and is consumed once', async () => {
  const { recordGatePass, takeGatePass, gateKeys } = await import('../packages/router-config/split-presence.mjs');
  const ctx = {}, other = {};
  const event = { toolName: 'cron', toolCallId: 'call-1', params: {} };
  assert.equal(takeGatePass('cron', ctx, gateKeys.cron(event)), false);
  recordGatePass('cron', ctx, gateKeys.cron(event));
  assert.equal(takeGatePass('cron', other, gateKeys.cron(event)), false, 'another dispatch has no pass');
  assert.equal(takeGatePass('cron', ctx, gateKeys.cron({ ...event, toolCallId: 'call-2' })), false, 'another call has no pass');
  assert.equal(takeGatePass('wildcard', ctx, gateKeys.cron(event)), false, 'another gate has no pass');
  assert.equal(takeGatePass('cron', ctx, gateKeys.cron(event)), true);
  assert.equal(takeGatePass('cron', ctx, gateKeys.cron(event)), false, 'a pass is consumed once');
  recordGatePass('cron', undefined, 'x');
  assert.equal(takeGatePass('cron', undefined, 'x'), false);
});

test('#354: an old-style router config no longer builds a fragment; a migrated one generates only the scheduling default', async () => {
  const { buildOpenClawFragment } = await import('../plugins/rein-router/policy.mjs');
  assert.throws(() => buildOpenClawFragment(liveRouter().config, '/srv/nori/plugins/rein-router'), /router_config_unknown_field/);
  const router = migrateRouterSplit(liveHost(), '/unused').plugins.entries['rein-router'].config;
  const fragment = buildOpenClawFragment(router, '/srv/nori/plugins/rein-router');
  assert.equal(fragment.plugins.entries[PARTICIPATION_PLUGIN_ID], undefined);
  assert.deepEqual(fragment.plugins.entries[SCHEDULING_PLUGIN_ID].config, { enabled: true });
  assert.deepEqual(fragment.plugins.allow, ['rein-router', SCHEDULING_PLUGIN_ID]);
});

test('participation reads the console switch from the current host config on every decision (no re-registration)', async () => {
  let current = { plugins: { entries: {} } };
  addSplitPlugin(current, PARTICIPATION_PLUGIN_ID, '/synthetic/plugins/rein-slack-participation', { policy: { ...policy, recordEvidence: false } });
  current = consolePublish(current, true);
  const decisions = [];
  let dispatch;
  participationEntry.register({ config: current, pluginConfig: current.plugins.entries[PARTICIPATION_PLUGIN_ID].config,
    runtime: { state: { resolveStateDir: () => '/nonexistent-participation-state' }, config: { current: () => current },
      decisions: { evaluate: async (...args) => { decisions.push(args); return { status: 'unavailable' }; } } },
    logger: { info() {}, warn() {} }, lifecycle: { onDispose() {} }, on: (name, handler) => { if (name === 'reply_dispatch') dispatch = handler; } });
  const message = id => ({ ctx: { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1',
    NativeChannelId: 'CFIXTURE1', ChatId: 'CFIXTURE1', AgentId: 'main', SenderId: 'UALICE01', MessageSid: id, WasMentioned: false,
    InboundAccessAuthorized: true, CommandBody: 'can someone help with the deployment?', SessionKey: 'agent:main:slack:channel:cfixture1' }, sendPolicy: 'allow' });
  const hostCtx = { cfg: {}, dispatcher: { getQueuedCounts: () => ({}) }, recordProcessed() {}, markIdle() {} };
  await dispatch(message('1000.001'), hostCtx);
  assert.equal(decisions.length, 1, 'dynamic on: classified');
  current = consolePublish(current, false); // A hot reload re-registers only rein-router.
  await dispatch(message('1000.002'), hostCtx);
  assert.equal(decisions.length, 1, 'dynamic off: not classified, without re-registering participation');
  current = consolePublish(current, true);
  await dispatch(message('1000.003'), hostCtx);
  assert.equal(decisions.length, 2, 'dynamic on again: classified');
});

test('cron ingress reads trusted and development channels on every call when given functions', async () => {
  const { createCronIngress } = await import('../packages/slack-trust/cron-ingress.mjs');
  const channel = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'main', botTokenEnvVar: 'SLACK_BOT_TOKEN' };
  let channels = [channel];
  const ingress = createCronIngress({ channels: () => channels, developmentChannels: () => [], authorize: async () => true, readJobs: async () => [] });
  const ctx = { runId: 'r1', agentId: 'main', sessionId: 's', sessionKey: 'agent:main:slack:channel:cfixture1', channel: 'slack', trigger: 'user',
    accountId: 'default', senderId: 'UALICE01', chatId: 'CFIXTURE1' };
  const tool = { runId: 'r1', agentId: 'main', sessionId: 's', sessionKey: ctx.sessionKey, channelId: 'channel:CFIXTURE1',
    requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } };
  const add = { toolName: 'cron', params: { action: 'add', job: { name: 'fixture' } } };
  ingress.observe({}, ctx);
  assert.notEqual((await ingress.beforeToolCall(add, tool))?.block, true, 'trusted channel may create');
  channels = []; // revoked in the current host config, no re-registration
  ingress.observe({}, { ...ctx, runId: 'r2' });
  assert.equal((await ingress.beforeToolCall(add, { ...tool, runId: 'r2' }))?.block, true, 'revoked channel is refused');
});

test('migration refuses a router entry with a per-plugin llm policy instead of silently changing who it limits', () => {
  const host = liveHost();
  host.plugins.entries['rein-router'].llm = { allowedCompletionModels: ['x/y'] };
  assert.throws(() => migrateRouterSplit(host, '/unused'), /router_split_llm_policy_unhandled/);
});

test('a console publish leaves a denied split plugin denied, unlisted and without an entry', () => {
  const host = migrateRouterSplit(liveHost(), '/unused');
  delete host.plugins.entries[SCHEDULING_PLUGIN_ID];
  host.plugins.allow = host.plugins.allow.filter(id => id !== SCHEDULING_PLUGIN_ID);
  host.plugins.deny = [SCHEDULING_PLUGIN_ID];
  const published = consolePublish(host, false);
  assert.ok(!published.plugins.allow.includes(SCHEDULING_PLUGIN_ID));
  assert.equal(published.plugins.entries[SCHEDULING_PLUGIN_ID], undefined);
  assert.ok(published.plugins.entries[PARTICIPATION_PLUGIN_ID], 'the other split plugin keeps its entry');
});

test('after scheduling refuses every channel, a run admitted earlier keeps its per-thread cron restriction (review C3)', async t => {
  // Isolate OpenClaw state for the cron store this test seeds and reads.
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const state = mkdtempSync(join(tmpdir(), 'scheduling-refused-'));
  const previousState = process.env.OPENCLAW_STATE_DIR;
  process.env.OPENCLAW_STATE_DIR = state;
  const realFetch = globalThis.fetch;
  process.env.FIXTURE_SLACK_TOKEN = 'xoxb-fixture-token';
  t.after(() => {
    globalThis.fetch = realFetch; delete process.env.FIXTURE_SLACK_TOKEN;
    if (previousState === undefined) delete process.env.OPENCLAW_STATE_DIR; else process.env.OPENCLAW_STATE_DIR = previousState;
    rmSync(state, { recursive: true, force: true });
  });
  const { default: schedulingEntry } = await import('../plugins/rein-slack-scheduling/index.ts');
  const { takeGatePass, gateKeys } = await import('../packages/router-config/split-presence.mjs');
  const sdk = createRequire(new URL('../plugins/rein-slack-scheduling/package.json', import.meta.url)).resolve('openclaw/plugin-sdk/cron-store-runtime');
  const { saveCronStore } = await import(pathToFileURL(sdk).href);
  // A synthetic Slack API: the bot sees a public member channel whose members include the sender.
  globalThis.fetch = async url => {
    const method = String(url).split('/').at(-1);
    const body = method === 'auth.test' ? { ok: true, team_id: 'TFIXTURE1', user_id: 'UBOT00001', bot_id: 'BBOT00001' }
      : method === 'conversations.info' ? { ok: true, channel: { id: 'CPUBLIC01', context_team_id: 'TFIXTURE1', is_private: false, is_channel: true,
        is_member: true, is_archived: false, is_im: false, is_mpim: false } }
      : { ok: true, members: ['UALICE01'] };
    return Response.json(body);
  };
  const sessionKey = 'agent:main:slack:channel:cpublic01:thread:1.1';
  const store = join(state, 'cron', 'jobs.json');
  // This thread's own job; other-job belongs to nobody here.
  await saveCronStore(store, { version: 1, jobs: [{ id: 'own-job', name: 'own', enabled: true, createdAtMs: 1, updatedAtMs: 1,
    schedule: { kind: 'at', at: '2099-01-01T00:00:00Z' }, sessionTarget: 'main', wakeMode: 'now', payload: { kind: 'systemEvent', text: 'x' },
    state: {}, owner: { agentId: 'main', accountId: 'default', sessionKey } }] });
  const scope = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: '*', agentId: 'main', botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' };
  // CPUBLIC01 is admitted by the Slack wildcard, not configured explicitly.
  const base = { cron: { store }, channels: { slack: { channels: { '*': { enabled: true } } } }, agents: { list: [{ id: 'main' }] },
    plugins: { allow: [SCHEDULING_PLUGIN_ID], entries: { [SCHEDULING_PLUGIN_ID]: { enabled: true, hooks: { allowConversationAccess: true },
      config: { enabled: true, scheduleInPublicChannels: true, trustedSlackChannels: [scope] } } } } };
  const refusedHost = { ...base, bindings: [{ agentId: 'main', match: { channel: 'discord' } }], channels: { ...base.channels, discord: { enabled: true } } };
  let current = base;
  const hooks = {};
  const warnings = [];
  schedulingEntry.register({ config: base, pluginConfig: base.plugins.entries[SCHEDULING_PLUGIN_ID].config,
    runtime: { config: { current: () => current } }, logger: { info() {}, warn: message => warnings.push(message) },
    lifecycle: { onDispose() {} }, on: (name, handler) => { hooks[name] ??= handler; } });
  const ctx = { runId: 'r1', agentId: 'main', sessionId: 's1', sessionKey,
    channel: 'slack', trigger: 'user', accountId: 'default', senderId: 'UALICE01', chatId: 'CPUBLIC01' };
  assert.equal(await hooks.before_agent_run({}, ctx), undefined, 'a verified member is admitted and the run observed');
  const tool = { runId: 'r1', agentId: 'main', sessionId: 's1', sessionKey, channelId: 'channel:CPUBLIC01',
    requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } };
  let call = 0;
  const decide = async (action, jobId) => (await hooks.before_tool_call({ toolName: 'cron', toolCallId: `c${++call}`,
    params: { action, jobId, ...(['add', 'update'].includes(action) ? { job: { name: 'x' } } : {}) } }, tool))?.block === true;
  // Trusted: the thread's own job is reachable, another thread's is not.
  assert.equal(await decide('get', 'own-job'), false, 'own job while trusted');
  assert.equal(await decide('remove', 'other-job'), true, 'other job while trusted');
  // A public Discord binding to the trusted agent fails the live host check for this plugin's own channels.
  current = refusedHost;
  for (const [action, jobId] of [['get', 'own-job'], ['list'], ['get', 'other-job'], ['remove', 'other-job'], ['run', 'other-job'], ['add'], ['update', 'own-job']])
    assert.equal(await decide(action, jobId), true, `${action} ${jobId ?? ''} is refused while the configuration is refused`);
  assert.ok(warnings.some(message => message.includes('trusts no channel until the configuration passes again')), 'the full refusal, not only stage 1');
  // A new wildcard turn while refused records no wildcard pass, so rein-router's 109 fallback refuses it.
  const fresh = { ...ctx, runId: 'r2', sessionKey: 'agent:main:slack:channel:cpublic01:thread:2.2' };
  await hooks.before_agent_run({}, fresh);
  assert.equal(takeGatePass('wildcard', fresh, gateKeys.wildcard(fresh)), false);
  // Recovery restores exactly the trusted behavior.
  current = { ...base };
  assert.equal(await decide('get', 'own-job'), false, 'own job again after recovery');
  assert.equal(await decide('get', 'other-job'), true, 'other job still refused after recovery');
});
