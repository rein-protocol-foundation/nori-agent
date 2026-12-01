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
function register(order: string[]) {
  const hooks: Registration[] = [];
  for (const pluginId of order) {
    entries[pluginId].register({
      id: pluginId, config: host, pluginConfig: host.plugins.entries[pluginId].config,
      runtime: { state: { resolveStateDir: () => stateDir }, config: { current: () => host },
        decisions: { evaluate: async () => assert.fail('no Jev call in this fixture') }, events: { onAgentEvent: () => () => {} } },
      logger: { info() {}, warn: (message: string) => warnings.push(message), error() {}, debug() {} },
      lifecycle: { onDispose() {} },
      on: (hookName: string, handler: Registration['handler'], options: Record<string, any> = {}) =>
        hooks.push({ pluginId, hookName, handler, ...options }),
      registerProvider() {}, registerTool() {}, registerService() {},
    });
  }
  return hooks;
}

// 1. The registration table: the same hooks, priorities, timeouts and dispatch kinds as the single
//    pre-split rein-router (recorded from origin/main e5117b8 with the same configuration).
const describe = (hooks: Registration[]) => hooks.map(({ pluginId, hookName, priority, timeoutMs, eligibleDispatchKinds }) =>
  [hookName, priority ?? 0, timeoutMs ?? '-', eligibleDispatchKinds?.join(',') ?? '-', pluginId].join(' ')).sort();
const expected = [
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
const table = describe(register(['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID]));
assert.deepEqual(table, expected.sort());
console.log('PASS: three plugins register the pre-split hook table (names, priorities, timeouts, dispatch kinds).');

// 2. Execution through OpenClaw's hook runner is the same in every load order.
const restart = { agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1:thread:1.001', runId: 'resume-1',
  inputProvenance: { kind: 'internal_system', sourceTool: 'restart' } };
const wildcardTurn = { agentId: 'main', sessionKey: 'agent:main:slack:channel:cnew00001', sessionId: 's1', runId: 'user-1',
  channel: 'slack', trigger: 'user', accountId: 'default', senderId: 'UALICE01', chatId: 'CNEW00001',
  modelProviderId: 'rein-magpie', modelId: 'auto' };
const cronCreate = { toolName: 'automations', params: { action: 'add', job: { name: 'fixture' } } };
const cronCtx = { runId: 'user-2', sessionId: 's2', sessionKey: 'agent:main:slack:channel:cfixture1', agentId: 'main',
  channelId: 'channel:CFIXTURE1', requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } };
const orders = [
  ['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID],
  [SCHEDULING_PLUGIN_ID, PARTICIPATION_PLUGIN_ID, 'rein-router'],
  [PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID, 'rein-router'],
];
const outcomes = [];
for (const order of orders) {
  createRestartResumeHolds({ stateDir }).hold(restart.sessionKey, 'operator');
  const calls: string[] = [];
  const hooks = register(order).map(hook => ({ ...hook, conversationAccessAllowed: true as const,
    handler: (...args: any[]) => { calls.push(`${hook.hookName}:${hook.pluginId}:${hook.priority ?? 0}`); return hook.handler(...args); } }));
  const runner = createHookRunner(createMockPluginRegistry(hooks), { catchErrors: false });
  const held = await runner.runBeforeAgentRun({}, restart as never);
  const heldCalls = calls.splice(0);
  const gated = await runner.runBeforeAgentRun({}, wildcardTurn as never);
  const gatedCalls = calls.splice(0);
  const tool = await runner.runBeforeToolCall(cronCreate as never, cronCtx as never);
  const toolCalls = calls.splice(0);
  outcomes.push({ held: [held?.pluginId, held?.decision.reason], heldCalls, gated: [gated?.pluginId, gated?.decision.reason], gatedCalls,
    tool: tool?.block === true, toolCalls });
}
for (const outcome of outcomes.slice(1)) assert.deepEqual(outcome, outcomes[0]);
const [first] = outcomes;
// The restart-resume hold (300) wins before the scheduling gate (110) or routing (100) runs.
assert.deepEqual(first.held, ['rein-router', 'rein_router_restart_resume_held']);
assert.deepEqual(first.heldCalls, ['before_agent_run:rein-router:300']);
// A non-member in a channel admitted by the Slack wildcard is stopped by scheduling (110) before routing (100).
assert.deepEqual(first.gated, [SCHEDULING_PLUGIN_ID, 'rein_scheduler_membership_required']);
assert.deepEqual(first.gatedCalls, ['before_agent_run:rein-router:300', `before_agent_run:${SCHEDULING_PLUGIN_ID}:110`]);
// Cron creation from an unverified Slack turn is blocked by scheduling (110) before the router's tool gate (100).
assert.equal(first.tool, true);
assert.deepEqual(first.toolCalls, [`before_tool_call:${SCHEDULING_PLUGIN_ID}:110`]);
console.log('PASS: hold 300, scheduling 110 and routing 100 run in the same order and decide the same way in every load order.');
assert.ok(!warnings.some(message => message.startsWith('rein_router_deprecated_config')), 'a migrated-only config carries no deprecated router fields');
rmSync(stateDir, { recursive: true, force: true });
console.log('PASS: router split composition.');
