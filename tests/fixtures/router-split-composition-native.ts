// #264: rein-router, rein-slack-participation and rein-slack-scheduling loaded together. Registers the
// real plugin entries, then runs their hooks through OpenClaw's own hook runner in every load order.
// Synthetic config; no network (no Slack bot token is set, so every live membership check fails closed).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHookRunner } from '../../vendor/openclaw/src/plugins/hooks.js';
import { createMockPluginRegistry } from '../../vendor/openclaw/src/plugins/hooks.test-helpers.js';
import routerEntry from '../../plugins/rein-router/index.ts';
import participationEntry from '../../plugins/rein-slack-participation/index.ts';
import schedulingEntry from '../../plugins/rein-slack-scheduling/index.ts';
import { buildOpenClawFragment } from '../../plugins/rein-router/policy.mjs';
import { createRestartResumeHolds } from '../../plugins/rein-router/restart-resume-holds.mjs';
import { addSplitPlugin, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID } from '../../scripts/router-split-config.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const stateDir = mkdtempSync(join(tmpdir(), 'router-split-'));
const scope = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'main' };
const router = { enabled: true, gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'FIXTURE_MAGPIE_KEY' },
  routes: [{ id: 'general', provider: 'fixture', gatewayModel: 'fixture/model', billingSource: 'fixture',
    billingMode: 'subscription', billingVerified: true, purpose: 'General assistance', effort: 'low',
    contextWindow: 16000, maxTokens: 4000 }], defaultRoute: 'general', decision: { allowPaidJev: true } };
const host = buildOpenClawFragment(router, join(root, 'plugins/rein-router')) as Record<string, any>;
addSplitPlugin(host, PARTICIPATION_PLUGIN_ID, join(root, 'plugins', PARTICIPATION_PLUGIN_ID),
  { policy: { enabled: true, duties: 'Help with deployments.', channels: [scope], timeoutMs: 5000, recordEvidence: true } });
addSplitPlugin(host, SCHEDULING_PLUGIN_ID, join(root, 'plugins', SCHEDULING_PLUGIN_ID),
  { enabled: true, scheduleInPublicChannels: true, trustedSlackChannels: [{ ...scope, channelId: '*', botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' }] });
host.channels = { slack: { channels: { '*': { enabled: true } } } };
assert.deepEqual(host.plugins.load.paths.map((path: string) => path.split('/').at(-1)), ['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID]);

type Registration = { pluginId: string; hookName: string; handler: (...args: any[]) => any; priority?: number; timeoutMs?: number; eligibleDispatchKinds?: string[] };
const entries = { 'rein-router': routerEntry, [PARTICIPATION_PLUGIN_ID]: participationEntry, [SCHEDULING_PLUGIN_ID]: schedulingEntry } as Record<string, any>;
const warnings: string[] = [];
// Registers real plugin entries against `config`. Each call is one plugin generation; `dispose`
// runs the generation's dispose hooks as OpenClaw does on hot reload or shutdown.
function register(order: string[], config: Record<string, any> = host) {
  const hooks: Registration[] = [];
  const disposers: Array<() => unknown> = [];
  for (const pluginId of order) {
    entries[pluginId].register({
      id: pluginId, config, pluginConfig: config.plugins.entries[pluginId]?.config,
      runtime: { state: { resolveStateDir: () => stateDir }, config: { current: () => config },
        decisions: { evaluate: async () => assert.fail('no Jev call in this fixture') }, events: { onAgentEvent: () => () => {} } },
      logger: { info() {}, warn: (message: string) => warnings.push(message), error() {}, debug() {} },
      lifecycle: { onDispose: (cleanup: () => unknown) => disposers.push(cleanup) },
      on: (hookName: string, handler: Registration['handler'], options: Record<string, any> = {}) =>
        hooks.push({ pluginId, hookName, handler, ...options }),
      registerProvider() {}, registerTool() {}, registerService() {},
    });
  }
  const calls: string[] = [];
  const traced = hooks.map(hook => ({ ...hook, conversationAccessAllowed: true as const,
    handler: (...args: any[]) => { calls.push(`${hook.hookName}:${hook.pluginId}:${hook.priority ?? 0}`); return hook.handler(...args); } }));
  return { hooks, calls, runner: createHookRunner(createMockPluginRegistry(traced), { catchErrors: false }),
    dispose: async () => { for (const cleanup of disposers.splice(0)) await cleanup(); } };
}

// 1. The registration table: the pre-split rein-router's 13 hooks (recorded from origin/main e5117b8
//    with the same configuration), plus rein-router's two fail-closed fallbacks at the same priority
//    (cron creation, and wildcard admission because a workspace scope is configured). The fallbacks
//    stand down while the scheduling plugin's announcement is live (sections 2 and 3).
const describe = (hooks: Registration[]) => hooks.map(({ pluginId, hookName, priority, timeoutMs, eligibleDispatchKinds }) =>
  [hookName, priority ?? 0, timeoutMs ?? '-', eligibleDispatchKinds?.join(',') ?? '-', pluginId].join(' ')).sort();
const preSplit = [
  'agent_end 0 - - rein-slack-scheduling',
  'after_tool_call 0 - - rein-router',
  'before_agent_run 100 - - rein-router',
  'before_agent_run 110 9000 - rein-slack-scheduling',
  'before_agent_run 300 - - rein-router',
  'before_model_resolve 100 18500 - rein-router',
  'before_tool_call 100 9000 - rein-router',
  'before_tool_call 110 9000 - rein-slack-scheduling',
  'llm_output 0 - - rein-router',
  'llm_output 0 - - rein-slack-participation',
  'message_sent 0 - - rein-slack-participation',
  'reply_dispatch 200 6000 agent,acp rein-slack-participation',
  'reply_payload_sending 0 - - rein-slack-participation',
];
const fallbacks = ['before_agent_run 110 9000 - rein-router', 'before_tool_call 110 9000 - rein-router'];
{
  const all = register(['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID]);
  assert.deepEqual(describe(all.hooks), [...preSplit, ...fallbacks].sort());
  await all.dispose();
}
console.log('PASS: three plugins register the pre-split hook table (names, priorities, timeouts, dispatch kinds) plus the two router fallbacks.');

// 2. Execution through OpenClaw's hook runner decides the same way in every load order.
const restart = { agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1:thread:1.001', runId: 'resume-1',
  inputProvenance: { kind: 'internal_system', sourceTool: 'restart' } };
const wildcardTurn = { agentId: 'main', sessionKey: 'agent:main:slack:channel:cnew00001', sessionId: 's1', runId: 'user-1',
  channel: 'slack', trigger: 'user', accountId: 'default', senderId: 'UALICE01', chatId: 'CNEW00001',
  modelProviderId: 'rein-magpie', modelId: 'auto' };
const cronCreate = { toolName: 'automations', params: { action: 'add', job: { name: 'fixture' } } };
const cronCtx = { runId: 'user-2', sessionId: 's2', sessionKey: 'agent:main:slack:channel:cfixture1', agentId: 'main',
  channelId: 'channel:CFIXTURE1', requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } };
const decide = async (generation: ReturnType<typeof register>) => {
  const held = await generation.runner.runBeforeAgentRun({}, restart as never);
  const heldCalls = generation.calls.splice(0);
  const gated = await generation.runner.runBeforeAgentRun({}, wildcardTurn as never);
  const gatedCalls = generation.calls.splice(0);
  const tool = await generation.runner.runBeforeToolCall(cronCreate as never, cronCtx as never);
  const toolCalls = generation.calls.splice(0);
  return { held: [held?.pluginId, held?.decision.reason], heldCalls, gated: [gated?.pluginId, gated?.decision.reason], gatedCalls,
    tool: [tool?.block === true, tool?.blockReason], toolCalls };
};
const orders = [
  ['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID],
  [SCHEDULING_PLUGIN_ID, PARTICIPATION_PLUGIN_ID, 'rein-router'],
  [PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID, 'rein-router'],
];
for (const order of orders) {
  createRestartResumeHolds({ stateDir }).hold(restart.sessionKey, 'operator');
  const generation = register(order);
  const outcome = await decide(generation);
  // The restart-resume hold (300) wins before anything at 110 or 100 runs.
  assert.deepEqual(outcome.held, ['rein-router', 'rein_router_restart_resume_held'], order.join());
  assert.deepEqual(outcome.heldCalls, ['before_agent_run:rein-router:300'], order.join());
  // A non-member in a channel admitted by the Slack wildcard is stopped by scheduling's live check (110),
  // never by the router's fallback, and routing (100) never runs.
  assert.deepEqual(outcome.gated, [SCHEDULING_PLUGIN_ID, 'rein_scheduler_membership_required'], order.join());
  assert.ok(!outcome.gatedCalls.includes('before_agent_run:rein-router:100'), order.join());
  // Cron creation from an unverified turn is refused once, by scheduling (110), before the router's tool gate (100).
  assert.equal(outcome.tool[0], true, order.join());
  assert.notEqual(outcome.tool[1], undefined);
  assert.ok(!outcome.toolCalls.includes('before_tool_call:rein-router:100'), order.join());
  assert.equal(outcome.toolCalls.at(-1), `before_tool_call:${SCHEDULING_PLUGIN_ID}:110`, order.join());
  await generation.dispose();
}
assert.ok(!warnings.some(message => message.startsWith('rein_router_deprecated_config')), 'a migrated-only config carries no deprecated router fields');
assert.ok(!warnings.some(message => message.startsWith('rein_router_scheduling_absent')), 'a registered scheduling plugin needs no router fallback');
console.log('PASS: hold 300, scheduling 110 and routing 100 run in the same order and decide the same way in every load order.');

// 3. Fail closed. The router's fallbacks act whenever the scheduling plugin has not registered its gates,
//    whatever the configuration says, and stand down for exactly what it announced.
const wrapped = { toolName: 'tool_call', params: { id: 'cron', args: { action: 'add', job: { name: 'fixture' } } } };
const refusesCreation = async (generation: ReturnType<typeof register>, name: string) => {
  for (const ctx of [cronCtx, { ...cronCtx, agentId: 'nori-development' }, { ...cronCtx, requester: undefined, channelId: undefined }]) {
    assert.equal((await generation.runner.runBeforeToolCall(cronCreate as never, ctx as never))?.block, true, `${name}: add refused`);
    assert.equal((await generation.runner.runBeforeToolCall({ toolName: 'cron', params: { action: 'update', jobId: 'j1', job: { schedule: 'x' } } } as never, ctx as never))?.block, true, `${name}: update refused`);
    assert.equal((await generation.runner.runBeforeToolCall(wrapped as never, ctx as never))?.block, true, `${name}: dispatcher-wrapped add refused`);
    assert.notEqual((await generation.runner.runBeforeToolCall({ toolName: 'cron', params: { action: 'list' } } as never, ctx as never))?.block, true, `${name}: reads pass`);
    assert.notEqual((await generation.runner.runBeforeToolCall({ toolName: 'cron', params: { action: 'update', jobId: 'j1', job: { enabled: false } } } as never, ctx as never))?.block, true, `${name}: disable-only update passes`);
    assert.notEqual((await generation.runner.runBeforeToolCall({ toolName: 'read', params: { path: 'x' } } as never, ctx as never))?.block, true, `${name}: other tools pass`);
  }
};
const variant = (mutate: (config: Record<string, any>) => void) => { const config = structuredClone(host); mutate(config); return config; };
const cases: Array<[string, Record<string, any>, string[]]> = [
  ['router only', variant(config => { delete config.plugins.entries[SCHEDULING_PLUGIN_ID]; delete config.plugins.entries[PARTICIPATION_PLUGIN_ID]; }), ['rein-router']],
  ['scheduling configured but not loaded (failed import, missing path, not allowed or denied)', host, ['rein-router', PARTICIPATION_PLUGIN_ID]],
  ['scheduling entry config disabled', variant(config => { config.plugins.entries[SCHEDULING_PLUGIN_ID].config.enabled = false; }), ['rein-router', SCHEDULING_PLUGIN_ID]],
];
for (const [name, config, order] of cases) {
  const generation = register(order, config);
  await refusesCreation(generation, name);
  // A configured workspace scope (rein-slack-scheduling's own list, enabled or not) keeps wildcard turns refused.
  const wildcardResult = await generation.runner.runBeforeAgentRun({}, wildcardTurn as never);
  const expectWildcard = name !== 'router only';
  if (expectWildcard) assert.deepEqual([wildcardResult?.pluginId, wildcardResult?.decision.reason], ['rein-router', 'rein_scheduler_membership_required'], name);
  else assert.notEqual(wildcardResult?.decision.reason, 'rein_scheduler_membership_required', `${name}: no configured scope, native admission as before`);
  await generation.dispose();
}
console.log(`PASS: without a registered scheduling plugin (${cases.map(([name]) => name).join('; ')}) the router refuses cron creation at 110, wrapped calls included, and unverified wildcard turns.`);

// Conversation hooks blocked for scheduling: its cron gate (before_tool_call) still refuses creation,
// so the router's cron fallback stands down; its wildcard gate cannot run, so the router's stays on.
{
  const config = variant(config => { delete config.plugins.entries[SCHEDULING_PLUGIN_ID].hooks; });
  const generation = register(['rein-router', SCHEDULING_PLUGIN_ID], config);
  const gated = await generation.runner.runBeforeAgentRun({}, wildcardTurn as never);
  // The mock runner does not enforce hook policy, so the router's wildcard fallback must win before
  // scheduling's gate would; it registers first in this order and both sit at 110.
  assert.equal(gated?.decision.reason, 'rein_scheduler_membership_required');
  assert.ok(warnings.some(message => message.startsWith('rein_slack_scheduling_conversation_access_missing')));
  const routerWildcard = generation.hooks.find(hook => hook.pluginId === 'rein-router' && hook.hookName === 'before_agent_run' && hook.priority === 110)!;
  assert.equal((await routerWildcard.handler({}, wildcardTurn))?.reason, 'rein_scheduler_membership_required', 'router fallback stays on');
  const routerCron = generation.hooks.find(hook => hook.pluginId === 'rein-router' && hook.hookName === 'before_tool_call' && hook.priority === 110)!;
  assert.equal(await routerCron.handler(cronCreate, cronCtx), undefined, 'scheduling cron gate is registered, so the router stands down');
  await generation.dispose();
  // After the scheduling generation is disposed the announcement is gone and the router refuses again.
  const router = register(['rein-router'], config);
  await refusesCreation(router, 'scheduling disposed');
  await router.dispose();
}
console.log('PASS: blocked conversation hooks keep the router wildcard fallback on; a disposed scheduling generation hands every gate back to the router.');

// The deprecated router copy of the workspace scope also counts (a host not yet migrated).
{
  const config = variant(config => {
    delete config.plugins.entries[SCHEDULING_PLUGIN_ID];
    Object.assign(config.plugins.entries['rein-router'].config, { scheduleInPublicChannels: true,
      trustedSlackChannels: [{ ...scope, channelId: '*', botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' }] });
  });
  const generation = register(['rein-router'], config);
  assert.equal((await generation.runner.runBeforeAgentRun({}, wildcardTurn as never))?.decision.reason, 'rein_scheduler_membership_required');
  assert.notEqual((await generation.runner.runBeforeAgentRun({}, { ...wildcardTurn, accountId: 'other' } as never))?.decision.reason, 'rein_scheduler_membership_required');
  const explicit = structuredClone(config); explicit.channels.slack.channels.CNEW00001 = { enabled: true };
  await generation.dispose();
  const explicitGeneration = register(['rein-router'], explicit);
  assert.notEqual((await explicitGeneration.runner.runBeforeAgentRun({}, wildcardTurn as never))?.decision.reason, 'rein_scheduler_membership_required',
    'an explicitly configured channel keeps native admission');
  await explicitGeneration.dispose();
}
console.log('PASS: with a deprecated workspace scope and no scheduling plugin the router refuses unverified wildcard turns.');

// 4. Participation fails closed too: deprecated router participation without the participation plugin
//    keeps unmentioned messages silent in its channels; mentions and other channels keep native handling.
{
  const config = variant(config => {
    delete config.plugins.entries[PARTICIPATION_PLUGIN_ID];
    config.plugins.entries['rein-router'].config.participation = { enabled: true, duties: 'Help.', channels: [scope] };
  });
  const generation = register(['rein-router', SCHEDULING_PLUGIN_ID], config);
  const fallback = generation.hooks.find(hook => hook.pluginId === 'rein-router' && hook.hookName === 'reply_dispatch')!;
  assert.equal(fallback.priority, 200);
  assert.deepEqual(fallback.eligibleDispatchKinds, ['agent', 'acp']);
  const effects: unknown[] = [];
  const hostCtx = { cfg: {}, dispatcher: { getQueuedCounts: () => ({ final: 0 }) }, recordProcessed: (...args: unknown[]) => effects.push(args), markIdle: (value: unknown) => effects.push(value) };
  const passive = { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1',
    NativeChannelId: 'CFIXTURE1', AgentId: 'main', WasMentioned: false, CommandBody: 'anyone around?' };
  assert.deepEqual(await fallback.handler({ ctx: passive }, hostCtx), { handled: true, queuedFinal: false, counts: { final: 0 } });
  assert.equal(await fallback.handler({ ctx: { ...passive, WasMentioned: true } }, hostCtx), undefined);
  assert.equal(await fallback.handler({ ctx: { ...passive, CommandBody: '/status' } }, hostCtx), undefined);
  assert.equal(await fallback.handler({ ctx: { ...passive, NativeChannelId: 'COTHER001' } }, hostCtx), undefined);
  assert.equal(await fallback.handler({ ctx: passive, isTailDispatch: true }, hostCtx), undefined);
  assert.deepEqual(effects, [['completed', { reason: 'rein_router_passive_silence' }], 'message_completed']);
  // With the participation plugin registered for that scope, the router stands down.
  const withPlugin = variant(config => { config.plugins.entries['rein-router'].config.participation = { enabled: true, duties: 'Help.', channels: [scope] }; });
  const both = register(['rein-router', PARTICIPATION_PLUGIN_ID], withPlugin);
  const standing = both.hooks.find(hook => hook.pluginId === 'rein-router' && hook.hookName === 'reply_dispatch')!;
  assert.equal(await standing.handler({ ctx: passive }, hostCtx), undefined);
  await both.dispose();
  assert.ok((await standing.handler({ ctx: passive }, hostCtx))?.handled, 'disposed participation hands passive silence back to the router');
  await generation.dispose();
}
console.log('PASS: without a registered participation plugin the router keeps unmentioned messages silent in the deprecated participation channels.');
rmSync(stateDir, { recursive: true, force: true });
console.log('PASS: router split composition.');
