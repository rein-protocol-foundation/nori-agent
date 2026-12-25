// #264: rein-router, rein-slack-participation and rein-slack-scheduling loaded together. Registers the
// real plugin entries, then runs their hooks through OpenClaw's own hook runner in every load order.
// Synthetic config; no network (no Slack bot token is set, so every live membership check fails closed).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBlockMessage } from '../../vendor/openclaw/src/plugins/hook-decision-types.js';
import { createHookRunner } from '../../vendor/openclaw/src/plugins/hooks.js';
import { createMockPluginRegistry } from '../../vendor/openclaw/src/plugins/hooks.test-helpers.js';
import routerEntry from '../../plugins/rein-router/index.ts';
import participationEntry from '../../plugins/rein-slack-participation/index.ts';
import schedulingEntry from '../../plugins/rein-slack-scheduling/index.ts';
import { buildOpenClawFragment } from '../../plugins/rein-router/policy.mjs';
import { createRestartResumeHolds } from '../../plugins/rein-router/restart-resume-holds.mjs';
import { expectedSplitHooks } from '../../scripts/router-split-hooks.mjs';
import { addSplitPlugin, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID } from '../../scripts/router-split-config.mjs';
import { readFileSync } from 'node:fs';
import { isAbortRequestText } from '../../vendor/openclaw/src/plugin-sdk/command-primitives-runtime.js';
import { createRunStop } from '../../plugins/rein-run-stop/run-stop.mjs';
import { createSteeredRequests } from '../../plugins/rein-acp/steered-requests.mjs';
import { TASK_MEMBERSHIP_REFUSAL } from '../../plugins/rein-acp/runtime.mjs';
import { createDispatchGuard } from '../../plugins/rein-acp/dispatch-guard.mjs';
import { createStopCutoff, STOP_CUTOFF_PRIORITY, STOP_SEEN_PRIORITY } from '../../plugins/rein-acp/stop-cutoff.mjs';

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
// Registers real plugin entries against `config` as one plugin generation. A plugin whose
// registration throws is left out, as the host does. `drop` removes hooks the host would refuse to
// register (for example conversation hooks without `allowConversationAccess`). `with` adds hooks carried
// over from another generation (a partial reload keeps unchanged plugins).
function register(order: string[], config: Record<string, any> = host,
  { drop = () => false, with: carried = [], current = () => config }: { drop?: (hook: Registration) => boolean, with?: Registration[], current?: () => Record<string, any> } = {}) {
  const hooks: Registration[] = [];
  const failed: string[] = [];
  for (const pluginId of order) {
    const mine: Registration[] = [];
    try {
      entries[pluginId].register({
        id: pluginId, config, pluginConfig: config.plugins.entries[pluginId]?.config,
        runtime: { capabilities: ['channel-ingress-transform-v1'], state: { resolveStateDir: () => stateDir }, config: { current },
          decisions: { evaluate: async () => ({ status: 'unavailable' }) }, events: { onAgentEvent: () => () => {} } },
        logger: { info() {}, warn: (message: string) => warnings.push(message), error() {}, debug() {} },
        lifecycle: { onDispose() {} },
        on: (hookName: string, handler: Registration['handler'], options: Record<string, any> = {}) =>
          mine.push({ pluginId, hookName, handler, ...options }),
        registerProvider() {}, registerTool() {}, registerService() {},
      });
      hooks.push(...mine.filter(hook => !drop(hook)));
    } catch { failed.push(pluginId); }
  }
  const calls: string[] = [];
  const traced = [...hooks, ...carried].map(hook => ({ ...hook, conversationAccessAllowed: true as const,
    handler: (...args: any[]) => { calls.push(`${hook.hookName}:${hook.pluginId}:${hook.priority ?? 0}`); return hook.handler(...args); } }));
  return { hooks, failed, calls, runner: createHookRunner(createMockPluginRegistry(traced), { catchErrors: false }) };
}

// 1. Verify the full registration table, including timeouts and dispatch kinds.
const describe = (hooks: Registration[]) => hooks.map(({ pluginId, hookName, priority, timeoutMs, eligibleDispatchKinds }) =>
  [hookName, priority ?? 0, timeoutMs ?? '-', eligibleDispatchKinds?.join(',') ?? '-', pluginId].join(' ')).sort();
assert.deepEqual(describe(register(['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID]).hooks),
  [...expectedSplitHooks, 'before_dispatch 1100 - - rein-router'].sort());
console.log('PASS: three plugins register the pre-split hook table plus the three router fallbacks and the reminder prompt.');

// 2. Execution through OpenClaw's hook runner is the same in every load order.
const restart = { agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1:thread:1.001', runId: 'resume-1',
  inputProvenance: { kind: 'internal_system', sourceTool: 'restart' } };
const wildcardTurn = () => ({ agentId: 'main', sessionKey: 'agent:main:slack:channel:cnew00001', sessionId: 's1', runId: 'user-1',
  channel: 'slack', trigger: 'user', accountId: 'default', senderId: 'UALICE01', chatId: 'CNEW00001',
  modelProviderId: 'rein-magpie', modelId: 'auto' });
const cronCreate = () => ({ toolName: 'automations', toolCallId: 'call-1', params: { action: 'add', job: { name: 'fixture' } } });
const cronCtx = (extra: Record<string, unknown> = {}) => ({ runId: 'user-2', sessionId: 's2', sessionKey: 'agent:main:slack:channel:cfixture1', agentId: 'main',
  channelId: 'channel:CFIXTURE1', requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' }, ...extra });
const orders = [
  ['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID],
  [SCHEDULING_PLUGIN_ID, PARTICIPATION_PLUGIN_ID, 'rein-router'],
  [PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID, 'rein-router'],
];
const outcomes = [];
for (const order of orders) {
  createRestartResumeHolds({ stateDir }).hold(restart.sessionKey, 'operator');
  const generation = register(order);
  const prompt = generation.hooks.find(hook => hook.hookName === 'before_prompt_build' && hook.pluginId === SCHEDULING_PLUGIN_ID);
  assert.ok(prompt);
  const queued = { ...wildcardTurn(), messageProvider: 'slack', chatId: 'cnew00001:thread:1.001',
    sessionKey: 'agent:main:slack:channel:cnew00001:thread:1.001', runId: 'queued-1' };
  assert.match((await prompt.handler({}, queued)).prependContext, /sessionTarget="isolated".*original thread/);
  assert.equal(await prompt.handler({}, wildcardTurn()), undefined);
  assert.equal(await prompt.handler({}, { ...queued, messageProvider: 'discord' }), undefined);
  const denied = await generation.runner.runBeforeAgentRun({}, queued as never);
  assert.deepEqual([denied?.pluginId, denied?.decision.reason], [SCHEDULING_PLUGIN_ID, 'rein_scheduler_membership_required']);
  generation.calls.splice(0);
  const held = await generation.runner.runBeforeAgentRun({}, { ...restart } as never);
  const heldCalls = generation.calls.splice(0);
  const gated = await generation.runner.runBeforeAgentRun({}, wildcardTurn() as never);
  const gatedCalls = generation.calls.splice(0);
  const tool = await generation.runner.runBeforeToolCall(cronCreate() as never, cronCtx() as never);
  const toolCalls = generation.calls.splice(0);
  const read = await generation.runner.runBeforeToolCall({ toolName: 'cron', toolCallId: 'call-3', params: { action: 'list' } } as never, cronCtx() as never);
  const readCalls = generation.calls.splice(0);
  outcomes.push({ held: [held?.pluginId, held?.decision.reason], heldCalls, gated: [gated?.pluginId, gated?.decision.reason], gatedCalls,
    tool: [tool?.block === true, tool?.blockReason], toolCalls, read: read?.block === true, readCalls });
}
for (const outcome of outcomes.slice(1)) assert.deepEqual(outcome, outcomes[0]);
const [first] = outcomes;
// The restart-resume hold (300) wins before anything at 110, 109 or 100 runs.
assert.deepEqual(first.held, ['rein-router', 'rein_router_restart_resume_held']);
assert.deepEqual(first.heldCalls, ['before_agent_run:rein-router:300']);
// A non-member in a channel admitted by the Slack wildcard is stopped by scheduling's live check (110);
// the router fallback (109) and routing (100) never run.
assert.deepEqual(first.gated, [SCHEDULING_PLUGIN_ID, 'rein_scheduler_membership_required']);
assert.deepEqual(first.gatedCalls, ['before_agent_run:rein-router:300', `before_agent_run:${SCHEDULING_PLUGIN_ID}:110`]);
// Cron creation from an unverified turn is refused once, by scheduling (110).
assert.equal(first.tool[0], true);
assert.deepEqual(first.toolCalls, [`before_tool_call:${SCHEDULING_PLUGIN_ID}:110`]);
// A read passes scheduling, then the router fallback (109) stands down because scheduling decided it.
assert.equal(first.read, false);
assert.deepEqual(first.readCalls, [`before_tool_call:${SCHEDULING_PLUGIN_ID}:110`, 'before_tool_call:rein-router:109', 'before_tool_call:rein-router:100']);
assert.ok(!warnings.some(message => message.startsWith('rein_router_deprecated_config')), 'a migrated-only config carries no deprecated router fields');
assert.ok(!warnings.some(message => message.startsWith('rein_router_scheduling_absent')), 'with scheduling present the router never refused for it');
console.log('PASS: hold 300, scheduling 110 and routing 100 run in the same order and decide the same way in every load order.');

// 3. Fail closed. Whenever the scheduling gate is not in the active dispatch, the router refuses.
const wrapped = (id: string) => ({ toolName: 'tool_call', toolCallId: id, params: { id: 'cron', args: { action: 'add', job: { name: 'fixture' } } } });
const refusesCreation = async (generation: ReturnType<typeof register>, name: string) => {
  for (const extra of [{}, { agentId: 'nori-development' }, { requester: undefined, channelId: undefined }]) {
    assert.equal((await generation.runner.runBeforeToolCall(cronCreate() as never, cronCtx(extra) as never))?.block, true, `${name}: add refused`);
    assert.equal((await generation.runner.runBeforeToolCall({ toolName: 'cron', toolCallId: 'u', params: { action: 'update', jobId: 'j1', job: { schedule: 'x' } } } as never, cronCtx(extra) as never))?.block, true, `${name}: update refused`);
    assert.equal((await generation.runner.runBeforeToolCall(wrapped('w') as never, cronCtx(extra) as never))?.block, true, `${name}: dispatcher-wrapped add refused`);
    assert.equal((await generation.runner.runBeforeToolCall({ ...wrapped('a'), toolName: 'dispatch_action' } as never, cronCtx(extra) as never))?.block, true, `${name}: dispatch_action-wrapped add refused`);
    assert.notEqual((await generation.runner.runBeforeToolCall({ toolName: 'cron', toolCallId: 'l', params: { action: 'list' } } as never, cronCtx(extra) as never))?.block, true, `${name}: reads pass`);
    assert.notEqual((await generation.runner.runBeforeToolCall({ toolName: 'cron', toolCallId: 'd', params: { action: 'update', jobId: 'j1', job: { enabled: false } } } as never, cronCtx(extra) as never))?.block, true, `${name}: disable-only update passes`);
    assert.notEqual((await generation.runner.runBeforeToolCall({ toolName: 'read', toolCallId: 'r', params: { path: 'x' } } as never, cronCtx(extra) as never))?.block, true, `${name}: other tools pass`);
  }
};
const refusesWildcard = async (generation: ReturnType<typeof register>, name: string) => {
  const result = await generation.runner.runBeforeAgentRun({}, wildcardTurn() as never);
  assert.deepEqual([result?.pluginId, result?.decision.reason], ['rein-router', 'rein_scheduler_membership_required'], name);
};
const variant = (mutate: (config: Record<string, any>) => void) => { const config = structuredClone(host); mutate(config); return config; };
const cases: Array<[string, ReturnType<typeof register>, boolean]> = [
  ['router only', register(['rein-router'], variant(config => { delete config.plugins.entries[SCHEDULING_PLUGIN_ID]; delete config.plugins.entries[PARTICIPATION_PLUGIN_ID]; })), false],
  ['scheduling configured but not loaded', register(['rein-router', PARTICIPATION_PLUGIN_ID]), true],
  ['scheduling entry config disabled', register(['rein-router', SCHEDULING_PLUGIN_ID], variant(config => { config.plugins.entries[SCHEDULING_PLUGIN_ID].config.enabled = false; })), true],
  ['scheduling registration fails', register(['rein-router', SCHEDULING_PLUGIN_ID], variant(config => { config.plugins.entries[SCHEDULING_PLUGIN_ID].config.unknown = true; })), true],
  // A scheduling config both plugins check and refuse (a workspace scope without scheduleInPublicChannels):
  // scheduling does not start, the router stays up and its fallbacks refuse.
  ['scheduling config the router also refuses', register(['rein-router', SCHEDULING_PLUGIN_ID], variant(config => { config.plugins.entries[SCHEDULING_PLUGIN_ID].config.scheduleInPublicChannels = false; })), true],
];
for (const [name, generation, scoped] of cases) {
  if (['scheduling registration fails', 'scheduling config the router also refuses'].includes(name)) assert.deepEqual(generation.failed, [SCHEDULING_PLUGIN_ID], name);
  await refusesCreation(generation, name);
  if (scoped) await refusesWildcard(generation, name);
  else assert.notEqual((await generation.runner.runBeforeAgentRun({}, wildcardTurn() as never))?.decision.reason, 'rein_scheduler_membership_required', `${name}: no configured scope, native admission as before`);
}
assert.ok(warnings.some(message => message.startsWith('rein_router_scheduling_refused')), 'the router reports the refused scheduling config');
console.log(`PASS: without the scheduling gate in the dispatch (${cases.map(([name]) => name).join('; ')}) the router refuses cron creation at 109, wrapped calls included, and unverified wildcard turns.`);

// Hot reload: an older generation whose scheduling was never disposed does not help a newer generation
// whose scheduling failed to register; that generation's dispatches still refuse. A partial reload that
// carries the unchanged scheduling hooks into the new registry is served by them.
{
  const older = register(['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID]);
  const newer = register(['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID],
    variant(config => { config.plugins.entries[SCHEDULING_PLUGIN_ID].config.unknown = true; }));
  assert.deepEqual(newer.failed, [SCHEDULING_PLUGIN_ID]);
  await refusesCreation(newer, 'newer generation, scheduling failed, older not disposed');
  await refusesWildcard(newer, 'newer generation, scheduling failed, older not disposed');
  // The older generation's own dispatches still run its own scheduling gate.
  assert.equal((await older.runner.runBeforeAgentRun({}, wildcardTurn() as never))?.pluginId, SCHEDULING_PLUGIN_ID);
  const carried = register(['rein-router'], host, { with: older.hooks.filter(hook => hook.pluginId === SCHEDULING_PLUGIN_ID) });
  const read = await carried.runner.runBeforeToolCall({ toolName: 'cron', toolCallId: 'c', params: { action: 'list' } } as never, cronCtx() as never);
  assert.notEqual(read?.block, true);
  assert.equal((await carried.runner.runBeforeAgentRun({}, wildcardTurn() as never))?.pluginId, SCHEDULING_PLUGIN_ID, 'carried-over scheduling still gates');
}
// Conversation hooks blocked for scheduling (no allowConversationAccess): the host refuses its
// before_agent_run, so the router's wildcard fallback refuses; its cron gate still refuses creation.
{
  const config = variant(config => { delete config.plugins.entries[SCHEDULING_PLUGIN_ID].hooks; });
  const generation = register(['rein-router', SCHEDULING_PLUGIN_ID], config,
    { drop: hook => hook.pluginId === SCHEDULING_PLUGIN_ID && ['before_agent_run', 'agent_end'].includes(hook.hookName) });
  assert.ok(warnings.some(message => message.startsWith('rein_slack_scheduling_conversation_access_missing')));
  await refusesWildcard(generation, 'conversation hooks blocked');
  await refusesCreation(generation, 'conversation hooks blocked');
}
console.log('PASS: across hot-reload generations and with blocked conversation hooks the router refuses unless the active dispatch ran the scheduling gate.');

// The pass lives in a module-private WeakMap keyed by the host's ctx object (split-presence.mjs), never
// as a property of ctx or event, so nothing a model, tool argument, message or event field can carry
// sets it. Forged look-alike fields on ctx and event leave the router refusing.
{
  const generation = register(['rein-router', PARTICIPATION_PLUGIN_ID]);
  const forgedKey = Symbol.for('rein-protocol.router-split.gate-pass');
  const forge = (target: Record<string | symbol, unknown>) => Object.assign(target, {
    'rein-protocol.router-split.gate-pass': true, gatePass: true, cron: true, passes: ['cron'],
    [forgedKey]: new Set(['cron\u0000call-1\u0000automations', 'wildcard\u0000user-1\u0000default']) });
  const event = forge({ ...cronCreate(), params: forge({ action: 'add', job: { name: 'fixture' } }) });
  assert.equal((await generation.runner.runBeforeToolCall(event as never, forge(cronCtx()) as never))?.block, true, 'forged cron pass refused');
  const forged = await generation.runner.runBeforeAgentRun(forge({}) as never, forge(wildcardTurn()) as never);
  assert.equal(forged?.decision.reason, 'rein_scheduler_membership_required', 'forged wildcard pass refused');
}
// An owner gate that throws or times out records no pass: the router refuses (fail closed).
{
  const base = register(['rein-router', SCHEDULING_PLUGIN_ID]);
  const sabotage = (mode: 'throw' | 'hang') => base.hooks.map(hook => hook.pluginId !== SCHEDULING_PLUGIN_ID ? hook : {
    ...hook, timeoutMs: 50, handler: mode === 'throw' ? () => { throw new Error('owner failed'); } : () => new Promise(() => {}) });
  for (const mode of ['throw', 'hang'] as const) {
    const runner = createHookRunner(createMockPluginRegistry(sabotage(mode).map(hook => ({ ...hook, conversationAccessAllowed: true as const }))), { catchErrors: true });
    const tool = await runner.runBeforeToolCall(cronCreate() as never, cronCtx() as never);
    assert.equal(tool?.block, true, `${mode}: cron creation refused`);
    // before_agent_run fails closed in the host runner itself; either way the turn does not run.
    let turnRefused: boolean;
    try { turnRefused = (await runner.runBeforeAgentRun({}, wildcardTurn() as never))?.decision.outcome === 'block'; }
    catch { turnRefused = true; }
    assert.equal(turnRefused, true, `${mode}: wildcard turn refused`);
    const read = await runner.runBeforeToolCall({ toolName: 'cron', toolCallId: 'l', params: { action: 'list' } } as never, cronCtx() as never);
    assert.notEqual(read?.block === true && read.blockReason?.includes('Automation creation'), true, `${mode}: reads are not refused by the router`);
  }
}
console.log('PASS: forged pass fields and failing or hanging owner gates leave the router refusing.');

// Values read from another plugin's entry follow the current host config without re-registration
// (a hot reload re-registers only plugins whose own entry changed).
{
  // A workspace scope added to rein-slack-scheduling later reaches the router's fallback at once.
  let live = variant(config => { config.plugins.entries[SCHEDULING_PLUGIN_ID].config = { enabled: true }; });
  const generation = register(['rein-router'], live, { current: () => live });
  assert.notEqual((await generation.runner.runBeforeAgentRun({}, wildcardTurn() as never))?.decision.reason, 'rein_scheduler_membership_required');
  live = variant(() => {});
  await refusesWildcard(generation, 'scope added after the router registered');
  // Scheduling re-validates the router's development channels on each change, with the host checks:
  // an unsandboxed development agent is refused (no channels used) instead of trusted.
  const developer = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CDEVEL001', agentId: 'nori-development', botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' };
  let hostNow = variant(() => {});
  const scheduling = register([SCHEDULING_PLUGIN_ID], hostNow, { current: () => hostNow });
  hostNow = variant(config => { config.plugins.entries['rein-router'].config.developmentChannels = [developer]; });
  const before = warnings.length;
  await scheduling.runner.runBeforeAgentRun({}, wildcardTurn() as never);
  assert.ok(warnings.slice(before).some(message => message.startsWith('rein_slack_scheduling_channels_refused')),
    'an unsandboxed development agent is refused at the live re-read');
}
  // If this plugin's own trusted channels fail the live host checks too, it trusts none of them:
  // an explicitly listed public channel whose agent lost its sandbox stops admitting anything.
  const ops = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'COPS00001', agentId: 'ops', botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' };
  const sandboxed = (config: Record<string, any>, safe: boolean) => {
    config.plugins.entries[SCHEDULING_PLUGIN_ID].config.trustedSlackChannels.push(ops);
    config.agents = { list: [{ id: 'ops', sandbox: { mode: 'all', backend: 'docker' }, tools: { elevated: { enabled: !safe } } }] };
  };
  let opsHost = variant(config => sandboxed(config, true));
  const opsGeneration = register(['rein-router', SCHEDULING_PLUGIN_ID], opsHost, { current: () => opsHost });
  assert.deepEqual(opsGeneration.failed, []);
  assert.equal((await opsGeneration.runner.runBeforeAgentRun({}, wildcardTurn() as never))?.pluginId, SCHEDULING_PLUGIN_ID, 'scheduling gates while its channels are safe');
  opsHost = variant(config => sandboxed(config, false));
  await refusesWildcard(opsGeneration, 'own trusted channel lost its sandbox');
console.log('PASS: cross-plugin values follow the current host config without re-registration, with the host checks.');

// #354: the router keeps no copy of the workspace scope. The scope comes from the scheduling entry even when
// the scheduling plugin is not in the dispatch, and a router config still carrying the moved fields is refused.
{
  const generation = register(['rein-router'], host);
  await refusesWildcard(generation, 'scheduling entry scope, plugin not loaded');
  assert.notEqual((await generation.runner.runBeforeAgentRun({}, { ...wildcardTurn(), accountId: 'other' } as never))?.decision.reason, 'rein_scheduler_membership_required');
  const explicit = structuredClone(host); explicit.channels.slack.channels.CNEW00001 = { enabled: true };
  assert.notEqual((await register(['rein-router'], explicit).runner.runBeforeAgentRun({}, wildcardTurn() as never))?.decision.reason, 'rein_scheduler_membership_required',
    'an explicitly configured channel keeps native admission');
  for (const [field, value] of [['trustedSlackChannels', [{ ...scope, channelId: '*', botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' }]],
    ['scheduleInPublicChannels', true], ['participation', { enabled: true, duties: 'Help.', channels: [scope] }], ['participationPolicySource', 'review-store']] as const) {
    const unmigrated = register(['rein-router'], variant(config => { config.plugins.entries['rein-router'].config[field] = value; }));
    assert.deepEqual(unmigrated.failed, ['rein-router'], `a router config with ${field} is refused`);
  }
}
console.log('PASS: the wildcard fallback reads the scheduling entry\'s scope; a router config with a moved field is refused (#354).');

// A host that cannot have Slack participation registers no reply_dispatch fallback: any such hook moves
// every agent dispatch onto OpenClaw's claiming-hook path.
{
  const noSlack = register(['rein-router'], variant(config => { delete config.channels; delete config.plugins.entries[PARTICIPATION_PLUGIN_ID]; }));
  assert.ok(!noSlack.hooks.some(hook => hook.hookName === 'reply_dispatch'));
}
console.log('PASS: a host without Slack or participation scopes gets no reply_dispatch fallback.');

// 4. Participation fails closed too: the participation entry's policy without the participation gate in
//    the dispatch keeps unmentioned messages silent; mentions and other channels keep native handling.
{
  const hostCtx = () => { const effects: unknown[] = []; return { effects, cfg: {}, dispatcher: { getQueuedCounts: () => ({ final: 0 }) },
    recordProcessed: (...args: unknown[]) => effects.push(args), markIdle: (value: unknown) => effects.push(value), abortSignal: new AbortController().signal }; };
  const passive = (extra: Record<string, unknown> = {}) => ({ ctx: { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1',
    NativeChannelId: 'CFIXTURE1', ChatId: 'CFIXTURE1', AgentId: 'main', WasMentioned: false, CommandBody: 'anyone around?', MessageSid: '1000.001',
    SenderId: 'UALICE01', InboundAccessAuthorized: true, SessionKey: 'agent:main:slack:channel:cfixture1', ...extra } });
  const alone = register(['rein-router', SCHEDULING_PLUGIN_ID], host);
  const fallback = alone.hooks.find(hook => hook.pluginId === 'rein-router' && hook.hookName === 'reply_dispatch')!;
  assert.equal(fallback.priority, 199);
  assert.deepEqual(fallback.eligibleDispatchKinds, ['agent', 'acp']);
  const silenced = hostCtx();
  assert.deepEqual(await alone.runner.runReplyDispatch(passive() as never, silenced as never), { handled: true, queuedFinal: false, counts: { final: 0 } });
  assert.deepEqual(silenced.effects, [['completed', { reason: 'rein_router_passive_silence' }], 'message_completed']);
  for (const event of [passive({ WasMentioned: true }), passive({ CommandBody: '/status' }), passive({ NativeChannelId: 'COTHER001' })])
    assert.equal(await alone.runner.runReplyDispatch(event as never, hostCtx() as never), undefined);
  // A channel configured only in the new participation entry is covered too while the plugin is absent.
  const newOnly = register(['rein-router'], variant(config => { config.plugins.entries[PARTICIPATION_PLUGIN_ID].config.policy.channels = [{ ...scope, channelId: 'CNEWONLY1' }]; }));
  assert.equal((await newOnly.runner.runReplyDispatch(passive({ NativeChannelId: 'CNEWONLY1', ChatId: 'CNEWONLY1' }) as never, hostCtx() as never))?.handled, true);
  // With the participation plugin in the dispatch, its decision stands: a mention passes to native
  // handling (the router stands down), a passive message is silenced by participation itself.
  const both = register(['rein-router', PARTICIPATION_PLUGIN_ID], variant(config => { config.plugins.entries['rein-router'].config.decision.allowPaidJev = false; }));
  assert.equal(await both.runner.runReplyDispatch(passive({ WasMentioned: true, MessageSid: '1000.002' }) as never, hostCtx() as never), undefined);
  const passiveCalls = both.calls.splice(0);
  assert.ok(passiveCalls.includes('reply_dispatch:rein-router:199'), 'the router fallback ran after participation and stood down');
  const handled = await both.runner.runReplyDispatch(passive({ MessageSid: '1000.003' }) as never, hostCtx() as never);
  assert.equal(handled?.handled, true);
  assert.deepEqual(both.calls.splice(0), [`reply_dispatch:${PARTICIPATION_PLUGIN_ID}:200`], 'participation silenced it; the router was not needed');
}
console.log('PASS: without the participation gate in the dispatch the router keeps unmentioned messages silent in the participation entry\'s channels.');

// 5. #329: rein-acp's steered-request observer, composed with the real participation, router fallback and
//    rein-run-stop handlers on OpenClaw's own hook runner. It is registered exactly as rein-acp/index.ts does
//    (priority and dispatch kinds read from that source) with the real steered-requests handler. It must not
//    see a message participation silenced or rein-run-stop claimed, and must see one that reaches the agent.
{
  const index = readFileSync(join(root, 'plugins/rein-acp/index.ts'), 'utf8');
  const registered = /api\.on\('reply_dispatch', event => \{ steered\.reachedDispatch\(event\); stopCutoff\.reachedDispatch\(event\); \}, \{ priority: (-?\d+), eligibleDispatchKinds: \[([^\]]*)\] \}\)/.exec(index);
  assert.ok(registered, 'rein-acp registers the reply_dispatch observer');
  const steered = createSteeredRequests({ config: { channel: { ...scope, botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' }, additionalChannelIds: [] },
    send: async () => {}, setTimer: () => () => {} });
  const observed: string[] = [];
  const observer = { pluginId: 'rein-acp', hookName: 'reply_dispatch', priority: Number(registered[1]),
    eligibleDispatchKinds: [...registered[2].matchAll(/'(\w+)'/g)].map(match => match[1]),
    handler: (event: any) => { observed.push(event.ctx.MessageSid); return steered.reachedDispatch(event); } };
  const runStop = createRunStop({ channels: ['slack'], isAbortRequestText: (text: string) => isAbortRequestText(text),
    resolveActiveSessionId: () => 'active-session', abortRun: () => true, defer: () => {}, log: () => {} });
  const stopHook = { pluginId: 'rein-run-stop', hookName: 'before_dispatch', priority: 1000, handler: runStop.beforeDispatch };
  const generation = register(['rein-router', PARTICIPATION_PLUGIN_ID], variant(config => { config.plugins.entries['rein-router'].config.decision.allowPaidJev = false; }),
    { with: [observer, stopHook] });
  const hostCtx = () => ({ cfg: {}, dispatcher: { getQueuedCounts: () => ({ final: 0 }) }, recordProcessed() {}, markIdle() {}, abortSignal: new AbortController().signal });
  const message = (extra: Record<string, unknown> = {}) => ({ ctx: { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1',
    NativeChannelId: 'CFIXTURE1', ChatId: 'CFIXTURE1', AgentId: 'main', WasMentioned: false, CommandBody: 'anyone around?', MessageSid: '2000.001',
    SenderId: 'UBOB0001', InboundAccessAuthorized: true, InboundEventKind: 'user_request', SessionKey: 'agent:main:slack:channel:cfixture1', ...extra },
    sessionKey: 'agent:main:slack:channel:cfixture1' });
  // A passive message participation keeps silent: claimed at 200, the observer never runs.
  assert.equal((await generation.runner.runReplyDispatch(message() as never, hostCtx() as never))?.handled, true);
  // "@Nori stop" during an active run: rein-run-stop claims it in before_dispatch, which ends the dispatch
  // (dispatch-from-config.choose-route.ts), so reply_dispatch is never run for it.
  const stopped = await generation.runner.runBeforeDispatch({ content: '<@UNORI001> stop', isGroup: true, channel: 'slack' } as never,
    { channelId: 'slack', sessionKey: 'agent:main:slack:channel:cfixture1', senderId: 'UBOB0001', messageId: '2000.002' } as never);
  assert.equal(stopped?.handled, true);
  // A mention reaches the agent: participation and the router fallback decline, so the observer records it.
  assert.equal(await generation.runner.runReplyDispatch(message({ WasMentioned: true, MessageSid: '2000.003', CommandBody: 'please stop the research' }) as never, hostCtx() as never), undefined);
  assert.deepEqual(observed, ['2000.003']);
  assert.ok(generation.calls.indexOf('reply_dispatch:rein-acp:-1001') > generation.calls.lastIndexOf('reply_dispatch:rein-router:199'), 'the observer runs last');
}
console.log('PASS: the steered-request observer sees only messages that reach the agent.');

// 6. #330: rein-acp's dispatch guard refuses a non-member at reply_dispatch, before the message is stored.
//    Registered exactly as rein-acp/index.ts does (priority and kinds read from that source), with the real
//    guard, next to the real participation, router fallback, rein-run-stop and #361 observer. Participation
//    keeps passive traffic silent first (no visible refusal), a command or "@Nori stop" is never pre-empted,
//    and a refused message never reaches the steered-request observer.
{
  const index = readFileSync(join(root, 'plugins/rein-acp/index.ts'), 'utf8');
  const guardPriority = Number(/export const DISPATCH_GUARD_PRIORITY = (-?\d+);/.exec(readFileSync(join(root, 'plugins/rein-acp/dispatch-guard.mjs'), 'utf8'))![1]);
  assert.match(index, /api\.on\('reply_dispatch', dispatchGuard\.replyDispatch, \{ priority: DISPATCH_GUARD_PRIORITY, eligibleDispatchKinds: \['agent'\]/);
  const observerRegistration = /api\.on\('reply_dispatch', event => \{ steered\.reachedDispatch\(event\); stopCutoff\.reachedDispatch\(event\); \}, \{ priority: (-?\d+)/.exec(index)!;
  const acpConfig = { channel: { ...scope, botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' }, additionalChannelIds: [] };
  const members = new Set(['UALICE01']);
  const guard = createDispatchGuard({ config: acpConfig, authorize: async (source: any) => members.has(source.senderId), channels: 'task',
    hasControlCommand: (text: string) => /^\/(status|stop)\b/.test(text ?? ''), message: TASK_MEMBERSHIP_REFUSAL });
  const observed: string[] = [];
  const steered = createSteeredRequests({ config: acpConfig, send: async () => {}, setTimer: () => () => {} });
  const acpHooks = [
    { pluginId: 'rein-acp', hookName: 'reply_dispatch', priority: guardPriority, eligibleDispatchKinds: ['agent'], handler: guard.replyDispatch },
    { pluginId: 'rein-acp', hookName: 'reply_dispatch', priority: Number(observerRegistration[1]), eligibleDispatchKinds: ['agent'],
      handler: (event: any) => { observed.push(event.ctx.MessageSid); return steered.reachedDispatch(event); } },
  ];
  const runStop = createRunStop({ channels: ['slack'], isAbortRequestText: (text: string) => isAbortRequestText(text),
    resolveActiveSessionId: () => 'active-session', abortRun: () => true, defer: () => {}, log: () => {} });
  const generation = register(['rein-router', PARTICIPATION_PLUGIN_ID], variant(config => { config.plugins.entries['rein-router'].config.decision.allowPaidJev = false; }),
    { with: [...acpHooks, { pluginId: 'rein-run-stop', hookName: 'before_dispatch', priority: 1000, handler: runStop.beforeDispatch }] });
  const replies: unknown[] = [];
  const hostCtx = () => ({ cfg: {}, dispatcher: { getQueuedCounts: () => ({ final: replies.length }), sendFinalReply: (payload: unknown) => { replies.push(payload); return true; } },
    recordProcessed() {}, markIdle() {}, abortSignal: new AbortController().signal });
  const message = (extra: Record<string, unknown> = {}) => ({ ctx: { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1',
    NativeChannelId: 'CFIXTURE1', ChatId: 'CFIXTURE1', AgentId: 'main', WasMentioned: false, CommandBody: 'anyone around?', MessageSid: '3000.001',
    SenderId: 'UOUTSIDE1', InboundAccessAuthorized: true, InboundEventKind: 'user_request', SessionKey: 'agent:main:slack:channel:cfixture1', ...extra },
    sessionKey: 'agent:main:slack:channel:cfixture1' });
  // Passive non-member chatter: participation keeps it silent first; no refusal is posted.
  generation.calls.splice(0);
  assert.equal((await generation.runner.runReplyDispatch(message() as never, hostCtx() as never))?.handled, true);
  assert.deepEqual(generation.calls, [`reply_dispatch:${PARTICIPATION_PLUGIN_ID}:200`]);
  assert.deepEqual(replies, []);
  // A non-member mentions Nori: participation and the router fallback decline, the guard refuses and claims,
  // and the steered-request observer never sees it.
  generation.calls.splice(0);
  assert.equal((await generation.runner.runReplyDispatch(message({ WasMentioned: true, MessageSid: '3000.002', CommandBody: 'stop the research' }) as never, hostCtx() as never))?.handled, true);
  assert.deepEqual(generation.calls, [`reply_dispatch:${PARTICIPATION_PLUGIN_ID}:200`, 'reply_dispatch:rein-router:199', `reply_dispatch:rein-acp:${guardPriority}`]);
  assert.deepEqual(replies, [{ text: 'Nori could not verify your current membership in this trusted private channel.' }]);
  // A member's mention passes the guard and reaches the observer, last.
  assert.equal(await generation.runner.runReplyDispatch(message({ WasMentioned: true, MessageSid: '3000.003', SenderId: 'UALICE01' }) as never, hostCtx() as never), undefined);
  assert.deepEqual(observed, ['3000.003']);
  // A non-member's command is left to the host, as before.
  assert.equal(await generation.runner.runReplyDispatch(message({ WasMentioned: true, MessageSid: '3000.004', CommandBody: '/status' }) as never, hostCtx() as never), undefined);
  // "@Nori stop" is claimed by rein-run-stop in before_dispatch, which ends the dispatch before reply_dispatch.
  assert.equal((await generation.runner.runBeforeDispatch({ content: '<@UNORI001> stop', isGroup: true, channel: 'slack' } as never,
    { channelId: 'slack', sessionKey: 'agent:main:slack:channel:cfixture1', senderId: 'UOUTSIDE1', messageId: '3000.005' } as never))?.handled, true);
  assert.equal(replies.length, 1);
}
console.log('PASS: the dispatch guard refuses after participation and never pre-empts a command or a stop.');

// 7. #330 item 2: rein-acp's stop cutoff sees "@Nori stop" in before_dispatch just ahead of rein-run-stop, never
//    claims, and lets rein-run-stop answer. Without a claim (no rein-run-stop) the stop message reaches
//    reply_dispatch, where rein-acp's highest-priority observer runs first and discards the cutoff.
{
  const index = readFileSync(join(root, 'plugins/rein-acp/index.ts'), 'utf8');
  assert.match(index, /api\.on\('before_dispatch', \(event, ctx\) => \{ stopCutoff\.beforeDispatch\(event, ctx\); \}, \{ priority: STOP_CUTOFF_PRIORITY \}\)/);
  assert.match(index, /api\.on\('reply_dispatch', event => \{ stopCutoff\.stopReachedDispatch\(event\); \}, \{ priority: STOP_SEEN_PRIORITY, eligibleDispatchKinds: \['agent'\] \}\)/);
  const acpConfig = { channel: { ...scope, botTokenEnvVar: 'FIXTURE_SLACK_TOKEN' }, additionalChannelIds: [] };
  const sessionKey = 'agent:main:slack:channel:cfixture1';
  const make = () => createStopCutoff({ config: acpConfig, authorize: async () => true, isAbortRequestText: (text: string) => isAbortRequestText(text),
    hasActiveRun: () => true, hasControlCommand: () => false });
  const hooksFor = (cutoff: ReturnType<typeof createStopCutoff>) => [
    { pluginId: 'rein-acp', hookName: 'before_dispatch', priority: STOP_CUTOFF_PRIORITY, handler: (event: any, ctx: any) => { cutoff.beforeDispatch(event, ctx); } },
    { pluginId: 'rein-acp', hookName: 'reply_dispatch', priority: STOP_SEEN_PRIORITY, eligibleDispatchKinds: ['agent'], handler: (event: any) => { cutoff.stopReachedDispatch(event); } },
    { pluginId: 'rein-acp', hookName: 'reply_dispatch', priority: -1001, eligibleDispatchKinds: ['agent'], handler: (event: any) => { cutoff.reachedDispatch(event); } },
  ];
  const queued = { ctx: { Provider: 'slack', Surface: 'slack', ChatType: 'channel', AccountId: 'default', GroupSpace: 'TFIXTURE1', NativeChannelId: 'CFIXTURE1',
    ChatId: 'CFIXTURE1', AgentId: 'main', WasMentioned: true, CommandBody: 'change the research', MessageSid: '4000.001', SenderId: 'UBOB0001',
    InboundAccessAuthorized: true, InboundEventKind: 'user_request', SessionKey: sessionKey }, sessionKey };
  const stopEvent = { content: '<@UNORI001> stop', isGroup: true, channel: 'slack', sessionKey, senderId: 'UALICE01', messageId: '4000.002' };
  const stopCtx = { channelId: 'slack', accountId: 'default', sessionKey, senderId: 'UALICE01', messageId: '4000.002' };
  const hostCtx = () => ({ cfg: {}, dispatcher: { getQueuedCounts: () => ({ final: 0 }), sendFinalReply: () => true }, recordProcessed() {}, markIdle() {},
    abortSignal: new AbortController().signal });
  // With rein-run-stop: rein-acp (1001) observes, rein-run-stop (1000) claims and answers.
  const cutoff = make();
  const runStop = createRunStop({ channels: ['slack'], isAbortRequestText: (text: string) => isAbortRequestText(text),
    resolveActiveSessionId: () => 'active-session', abortRun: () => true, defer: () => {}, log: () => {} });
  const generation = register(['rein-router', PARTICIPATION_PLUGIN_ID], variant(config => { config.plugins.entries['rein-router'].config.decision.allowPaidJev = false; }),
    { with: [...hooksFor(cutoff), { pluginId: 'rein-run-stop', hookName: 'before_dispatch', priority: 1000, handler: runStop.beforeDispatch }] });
  generation.calls.splice(0);
  assert.equal(await generation.runner.runReplyDispatch(queued as never, hostCtx() as never), undefined);
  assert.equal(generation.calls[0], `reply_dispatch:rein-acp:${STOP_SEEN_PRIORITY}`);
  assert.equal(generation.calls.at(-1), 'reply_dispatch:rein-acp:-1001');
  generation.calls.splice(0);
  const claimed = await generation.runner.runBeforeDispatch(stopEvent as never, stopCtx as never);
  assert.equal(claimed?.handled, true);
  assert.match(String(claimed?.text), /Stopping the current run/);
  assert.deepEqual(generation.calls, ['before_dispatch:rein-router:1100', `before_dispatch:rein-acp:${STOP_CUTOFF_PRIORITY}`, 'before_dispatch:rein-run-stop:1000']);
  assert.equal(cutoff.cutoffFor(sessionKey)?.messageId, '4000.002');
  // Without rein-run-stop nobody claims the stop: it reaches reply_dispatch and the cutoff is discarded first.
  const unclaimed = make();
  const plain = register(['rein-router', PARTICIPATION_PLUGIN_ID], variant(config => { config.plugins.entries['rein-router'].config.decision.allowPaidJev = false; }),
    { with: hooksFor(unclaimed) });
  await plain.runner.runReplyDispatch(queued as never, hostCtx() as never);
  assert.equal((await plain.runner.runBeforeDispatch(stopEvent as never, stopCtx as never))?.handled, undefined);
  assert.ok(unclaimed.cutoffFor(sessionKey));
  plain.calls.splice(0);
  await plain.runner.runReplyDispatch({ ...queued, ctx: { ...queued.ctx, MessageSid: '4000.002', SenderId: 'UALICE01', CommandBody: '<@UNORI001> stop' } } as never, hostCtx() as never);
  assert.equal(plain.calls[0], `reply_dispatch:rein-acp:${STOP_SEEN_PRIORITY}`);
  assert.equal(unclaimed.cutoffFor(sessionKey), undefined);
}
console.log('PASS: the stop cutoff observes a stop ahead of rein-run-stop and is discarded when nobody claims it.');
// A broadcast wins over the stop hook and participation, including an explicit bot mention.
{
  const both = variant(config => { config.channels.feishu = { enabled: true }; });
  const { runner, calls, failed } = register(['rein-router', PARTICIPATION_PLUGIN_ID], both);
  assert.deepEqual(failed, []);
  assert.deepEqual(await runner.runBeforeDispatch({ channel: 'slack', isGroup: true, content: '<!everyone> stop' },
    { channelId: 'slack' }), { handled: true });
  const ctx = { Provider: 'feishu', Surface: 'feishu', ChatType: 'group', WasMentioned: true,
    RawBody: '<at user_id="all">All</at> <at user_id="ou_bot">Nori</at> Notice', CommandBody: 'Notice' };
  for (const dispatchKind of ['agent', 'acp']) {
    const result = await runner.runReplyDispatch({ ctx } as never, { dispatchKind, cfg: {},
      dispatcher: { getQueuedCounts: () => ({ final: 0 }) }, recordProcessed() {}, markIdle() {} } as never);
    assert.deepEqual(result, { handled: true, queuedFinal: false, counts: { final: 0 } });
  }
  assert.deepEqual(calls, ['before_dispatch:rein-router:1100', 'reply_dispatch:rein-router:1100', 'reply_dispatch:rein-router:1100']);
}

// The Discord-only hooks must be registered by the real entry, leaving the Slack table above unchanged.
{
  const discord = variant(config => {
    config.channels.discord = { enabled: true };
    config.agents.entries = { 'nori-community': { model: { primary: 'rein-magpie/auto', fallbacks: [] } } };
    const policy = config.plugins.entries['rein-router'].config;
    policy.routes[0].gatewayKeyEnvVar = 'FIXTURE_ROUTE_KEY';
    policy.scopedPolicies = { 'nori-community': {
      allowedRoutes: ['general'], allowPaidUsage: false, default: { primary: 'general', fallbacks: [] },
      origins: [{ platform: 'discord', accountId: 'default', workspaceId: 'GUILD', channelIds: ['HELP'] }],
      maxOutputTokens: 512, requestTimeoutMs: 1000, usageLimits: { perUserPerMinute: 10, perConversationPerMinute: 20,
        perUserConcurrent: 2, perConversationConcurrent: 3, maxConcurrent: 4, maxGatewayRequestsPerDay: 100 },
    } };
  });
  const { runner, failed } = register(['rein-router'], discord);
  assert.deepEqual(failed, []);
  const ctx = { channelId: 'discord', accountId: 'default', signal: new AbortController().signal };
  const event = { guild_id: 'GUILD', channel_id: 'PROJECTS', id: 'NOTICE', content: '@everyone', mention_everyone: true };
  await assert.rejects(runner.runBeforeChannelIngress({ event }, ctx), /Channel ingress transform failed/);
  const next = { ...event, id: 'NEXT', content: '@here' };
  assert.deepEqual((await runner.runBeforeChannelIngress({ event: next }, ctx))?.event, next);
  const text = resolveBlockMessage({ outcome: 'block', reason: 'private' }, { blockedBy: 'rein-router' });
  assert.equal((await runner.runReplyPayloadSending({ payload: { text, isError: true }, kind: 'final' }, ctx))?.cancel, true);
  assert.equal((await runner.runMessageSending({ to: 'PROJECTS', content: text }, ctx))?.cancel, true);
}
rmSync(stateDir, { recursive: true, force: true });
console.log('PASS: router split composition.');
