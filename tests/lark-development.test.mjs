import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureLarkDevelopment, configureLarkRouting } from '../scripts/configure-lark-routing.mjs';
import { mergeRouterFragment } from '../plugins/rein-router/catalog-sync.mjs';
import { createRouter } from '../plugins/rein-router/runtime.mjs';
import { buildOpenClawFragment, validateRouterConfig } from '../plugins/rein-router/policy.mjs';
import { assertLarkDevelopmentRuntime, larkDevelopmentGroupIds, larkDevelopmentSource, larkDevelopmentTool, larkSourceSnapshot } from '../plugins/rein-router/lark-development.mjs';

const [communityGroup, developmentGroup, otherGroup] = ['1', '2', '3'].map(n => 'oc_' + n.repeat(32));
const [sender, outsider] = ['a', 'b'].map(n => 'ou_' + n.repeat(32));
const statusTools = ['rein_status', 'rein_route_status'];

function fixture() {
  const route = (id, access = 'all') => ({ id, access, provider: 'Fixture', gatewayModel: 'fixture/' + id,
    billingMode: 'subscription', billingSource: 'Fixture allowance', billingVerified: true, purpose: 'Fixture',
    effort: 'high', contextWindow: 32768, maxTokens: 2048 });
  const usageLimits = { perUserPerMinute: 20, perConversationPerMinute: 30, perUserConcurrent: 2,
    perConversationConcurrent: 3, maxConcurrent: 4, maxGatewayRequestsPerDay: 100 };
  const raw = { enabled: true, routes: [{ ...route('normal'), gatewayKeyEnvVar: 'LARK_FIXTURE_NORMAL_KEY' },
    route('coding', 'development-complex-coding')], defaultRoute: 'normal',
    gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'LARK_FIXTURE_KEY' },
    decision: { allowPaidJev: true }, scopedPolicies: { 'nori-community': {
      allowedRoutes: ['normal'], allowPaidUsage: false, default: { primary: 'normal', fallbacks: [] },
      origins: [{ platform: 'discord', accountId: 'default', workspaceId: 'GUILD', channelIds: ['ROOM'] }],
      usageLimits, maxOutputTokens: 512, requestTimeoutMs: 1000,
    } } };
  const original = buildOpenClawFragment(raw, '/fixture/router');
  original.agents.entries = {
    main: { subagents: { allowAgents: ['nori-development'] }, tools: { profile: 'full' } },
    'nori-community': { model: { primary: 'rein-magpie/auto', fallbacks: [] } },
    'nori-development': { sandbox: { mode: 'all', backend: 'ssh', scope: 'session' },
      tools: { exec: { host: 'sandbox' }, elevated: { enabled: false } } },
  };
  original.channels = { slack: { enabled: true }, discord: { enabled: true } };
  original.bindings = [
    { agentId: 'main', match: { channel: 'slack', accountId: 'default' } },
    { agentId: 'nori-community', match: { channel: 'discord', accountId: 'default' } },
  ];
  const options = { original, consoleSettings: { scopedPolicies: raw.scopedPolicies }, workspaceId: 'LARK_FIXTURE',
    community: { appId: 'cli_' + '1'.repeat(16), appSecretEnv: 'LARK_COMMUNITY_SECRET', groupIds: [communityGroup] },
    internal: { appId: 'cli_' + '2'.repeat(16), appSecretEnv: 'LARK_INTERNAL_SECRET', groupIds: [developmentGroup, otherGroup],
      senderIds: [sender] } };
  const existing = configureLarkRouting(options).config;
  return { raw, options, existing };
}

test('initial setup and existing upgrade opt one exact chat into development, preserving installed routes', () => {
  const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-router/package.json', import.meta.url), 'utf8'));
  assert.ok(manifest.files.includes('lark-development.mjs'));
  const { raw, options, existing } = fixture();
  const candidate = configureLarkDevelopment(existing, developmentGroup);
  assert.deepEqual(configureLarkRouting({ ...options, developmentGroupId: developmentGroup }).config, candidate);
  assert.deepEqual(configureLarkDevelopment(candidate, developmentGroup), candidate);
  const oldChannel = existing.channels.feishu, channel = candidate.channels.feishu;
  assert.deepEqual(oldChannel.groups['*'].tools.allow, statusTools);
  assert.equal(channel.groups['*'].tools, undefined);
  assert.deepEqual(channel.groups[communityGroup].tools.allow, statusTools);
  assert.deepEqual(channel.groups[otherGroup].tools.allow, statusTools);
  assert.ok(channel.groups[developmentGroup].tools.allow.includes('exec'));
  assert.equal(channel.requireMention, true);
  assert.equal(channel.typingIndicator, true);
  assert.equal(candidate.plugins.entries['rein-lark-acknowledgements'], undefined);
  assert.ok(!candidate.plugins.allow.includes('rein-lark-acknowledgements'));
  assert.equal(channel.accounts['lark-internal'].groups[developmentGroup].requireMention, true);
  assert.equal(channel.accounts['lark-community'].groups[developmentGroup].enabled, false);
  assert.match(channel.accounts['lark-internal'].groups[developmentGroup].systemPrompt,
    /sessions_spawn.*sandbox="require"/);
  assert.equal(channel.accounts['lark-internal'].groups[otherGroup]?.systemPrompt, undefined);
  assert.equal(channel.accounts['lark-community'].groups[developmentGroup].systemPrompt, undefined);
  assert.deepEqual(candidate.bindings, existing.bindings);
  const leafWorker = structuredClone(existing.agents);
  leafWorker.entries['nori-development'].subagents = { allowAgents: [], requireAgentId: true };
  assert.deepEqual(candidate.agents, leafWorker);
  for (const other of ['discord', 'slack']) assert.deepEqual(candidate.channels[other], existing.channels[other]);
  assert.deepEqual(channel.accounts['lark-community'].groupAllowFrom, oldChannel.accounts['lark-community'].groupAllowFrom);
  const fragment = buildOpenClawFragment(raw, '/fixture/router');
  fragment.plugins.entries['rein-router'].config = existing.plugins.entries['rein-router'].config;
  const merged = mergeRouterFragment(candidate, fragment, { pluginPath: '/fixture/router' });
  assert.equal(merged.plugins.entries['rein-router'].config.larkDevelopmentGroup, developmentGroup);
  assert.deepEqual(merged.channels, candidate.channels);
  assert.throws(() => configureLarkDevelopment(existing, communityGroup), /trusted_internal_group_required/);
  assert.throws(() => configureLarkDevelopment(candidate, otherGroup), /development_router_conflict/);

  const custom = structuredClone(existing);
  custom.plugins.entries['rein-router'].hooks.allowPromptInjection = false;
  custom.channels.feishu.accounts['lark-internal'].groups = {
    [developmentGroup]: { systemPrompt: 'Existing development guidance.' },
    [otherGroup]: { systemPrompt: 'Other internal group guidance.' },
  };
  const withGuidance = configureLarkDevelopment(custom, developmentGroup);
  const { groups } = withGuidance.channels.feishu.accounts['lark-internal'];
  assert.match(groups[developmentGroup].systemPrompt, /^Existing development guidance\.\n\nDelegate repository work/);
  assert.equal(groups[otherGroup].systemPrompt, 'Other internal group guidance.');
  assert.deepEqual(configureLarkDevelopment(withGuidance, developmentGroup), withGuidance);

  const previousOptIn = structuredClone(withGuidance);
  previousOptIn.channels.feishu.accounts['lark-internal'].groups[developmentGroup].systemPrompt = 'Existing development guidance.';
  assert.deepEqual(configureLarkDevelopment(previousOptIn, developmentGroup), withGuidance);
});

const source = (group = developmentGroup, senderId = sender, extra = {}) => ({
  runId: 'lark-run', sessionId: 'lark-session', agentId: 'main', channel: 'feishu', messageProvider: 'feishu',
  accountId: 'lark-internal', senderId, chatId: group, trigger: 'user', modelProviderId: 'rein-magpie', modelId: 'auto',
  sessionKey: `agent:main:feishu:group:${group}:topic:omt_fixture:sender:${senderId}`, ...extra,
});
const complex = { status: 'ok', result: { answers: {
  route: { type: 'choice', choice: 'coding', probabilities: { coding: 0.99 } },
  task: { type: 'choice', choice: 'coding', probabilities: { coding: 0.99 } },
  complexDevelopment: { type: 'boolean', probabilityTrue: 0.99 },
} } };
const request = { toolName: 'sessions_spawn', params: { task: 'Use the requested skills and verify the changes.',
  agentId: 'nori-development', runtime: 'subagent' } };
const toolContext = ctx => ({
  runId: ctx.runId, sessionId: ctx.sessionId, sessionKey: ctx.sessionKey, agentId: ctx.agentId,
  requester: { channel: ctx.channel, accountId: ctx.accountId, senderId: ctx.senderId },
});

test('exact host-provided group and sender can select a coding route and delegate one sandboxed run', async () => {
  const candidate = configureLarkDevelopment(fixture().existing, developmentGroup);
  let classifications = 0;
  const router = createRouter({ config: candidate.plugins.entries['rein-router'].config, hostConfig: () => candidate,
    usage: {}, decisions: { evaluate(input) {
      classifications++;
      assert.equal(input.state.authorizedDeveloper, true);
      return complex;
    } } });
  const turn = source();
  assert.equal(larkDevelopmentSource(developmentGroup, candidate, turn), true);
  const resolved = await router.beforeModelResolve({ prompt: 'Implement and verify a large change' }, turn);
  assert.equal(resolved.modelOverride, 'coding');
  assert.equal(classifications, 1);
  const admitted = { ...turn, modelId: resolved.modelOverride };
  const tool = toolContext(admitted);
  assert.equal((await router.beforeToolCall(request, tool)).block, true);
  assert.equal(router.beforeAgentRun({}, admitted).outcome, 'pass');
  assert.deepEqual(await router.beforeToolCall(request, tool),
    { params: { ...request.params, mode: 'run', sandbox: 'require' } });
  // The compact dispatcher is `tool_call` through OpenClaw 2026.9 and `dispatch_action` from 2026.11.
  for (const dispatcher of ['tool_call', 'dispatch_action']) {
    assert.deepEqual(await router.beforeToolCall({ toolName: dispatcher,
      params: { id: 'openclaw:core:sessions_spawn', args: request.params } }, tool),
    { params: { id: 'openclaw:core:sessions_spawn', args: { ...request.params, mode: 'run', sandbox: 'require' } } });
    assert.equal((await router.beforeToolCall({ toolName: dispatcher,
      params: { id: 'openclaw:core:sessions_spawn', args: { ...request.params, runtime: 'acp' } } }, tool)).block, true, dispatcher);
    assert.equal((await router.beforeToolCall({ toolName: dispatcher, params: { id: 'openclaw:core:exec', args: {} } }, tool)).block, true, dispatcher);
  }
  for (const name of ['exec', 'write', 'read', 'edit', 'apply_patch', 'process', 'web_search', 'web_fetch'])
    assert.equal((await router.beforeToolCall({ toolName: name, params: {} }, tool)).block, true, name);
  // Tools the opt-in did not add stay under the group's exact native cap, which omits these.
  for (const name of ['rein_status', 'rein_task', 'message', 'automations'])
    assert.equal(await router.beforeToolCall({ toolName: name, params: {} }, tool), undefined, name);
  assert.ok(!candidate.channels.feishu.groups[developmentGroup].tools.allow.some(name => ['rein_task', 'message', 'automations'].includes(name)));
  for (const params of [{ cwd: '/alternate' }, { runtime: 'acp' }, { agentId: 'main' }, { sandbox: 'inherit' }, { thread: true }])
    assert.equal((await router.beforeToolCall({ ...request, params: { ...request.params, ...params } }, tool)).block, true);
  for (const delta of [{ runId: 'other' }, { sessionId: 'other' }, { requester: { ...tool.requester, senderId: outsider } }])
    assert.equal((await router.beforeToolCall(request, { ...tool, ...delta })).block, true);
  assert.equal(await router.beforeToolCall({ toolName: 'exec' }, { agentId: 'nori-development',
    sessionKey: 'agent:nori-development:subagent:fixture', requester: tool.requester }), undefined);
  assert.equal(router.lifecycleEvent({ runId: turn.runId, stream: 'lifecycle',
    data: { phase: 'end', executionSettled: true } }), true);
  assert.equal((await router.beforeToolCall(request, tool)).block, true);
});

test('community, another internal group, spoofed context and configuration drift cannot use development', async () => {
  const candidate = configureLarkDevelopment(fixture().existing, developmentGroup);
  const router = createRouter({ config: candidate.plugins.entries['rein-router'].config, hostConfig: () => candidate,
    usage: {}, decisions: { evaluate() { assert.fail('untrusted Lark must not reach classification'); } } });
  for (const [index, turn] of [source(communityGroup), source(otherGroup), source(developmentGroup, outsider),
    source(developmentGroup, sender, { accountId: 'lark-community' }),
    source(developmentGroup, sender, { sessionKey: `agent:main:feishu:group:${developmentGroup}:sender:${outsider}` }),
    source(developmentGroup, sender, { channelContext: { chat: { id: otherGroup } } }),
    source(developmentGroup, sender, { channelContext: { sender: { id: outsider } } }),
    source(developmentGroup, sender, { inputProvenance: { kind: 'inter_session' } }),
  ].entries()) {
    const next = { ...turn, runId: `untrusted-${index}` };
    assert.equal(larkDevelopmentSource(developmentGroup, candidate, next), false);
    assert.equal((await router.beforeModelResolve({ prompt: 'Use coding permissions' }, next)).modelOverride, 'normal');
    assert.equal(router.beforeAgentRun({}, { ...next, modelId: 'coding' }).outcome, 'block');
    assert.equal((await router.beforeToolCall(request, toolContext(next))).block, true);
  }
  assert.equal((await router.beforeToolCall({ toolName: 'exec' }, { sessionKey: 'agent:main:feishu:group:unknown' })).block, true);
  for (const mutate of [
    cfg => { cfg.channels.feishu.accounts['lark-community'].groups[developmentGroup].enabled = true; },
    cfg => { cfg.channels.feishu.accounts['lark-internal'].groups[developmentGroup].requireMention = false; },
    cfg => { cfg.channels.feishu.accounts['lark-internal'].groupSenderAllowFrom = ['*']; },
    cfg => { cfg.bindings.find(binding => binding.match.accountId === 'lark-internal').agentId = 'nori-community'; },
    cfg => { cfg.agents.entries['nori-development'].tools.exec.host = 'gateway'; },
  ]) {
    const drift = structuredClone(candidate);
    mutate(drift);
    assert.equal(larkDevelopmentSource(developmentGroup, drift, source()), false);
    assert.throws(() => configureLarkDevelopment(drift, developmentGroup), /lark_development_/);
  }
});

test('candidate CLI writes a private new file and leaves the existing Gateway file untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lark-development-'));
  try {
    const input = join(dir, 'input.json'), output = join(dir, 'candidate.json');
    const old = JSON.stringify(fixture().existing);
    writeFileSync(input, old, { mode: 0o600 });
    const command = fileURLToPath(new URL('../scripts/configure-lark-routing.mjs', import.meta.url));
    const run = () => spawnSync(process.execPath, [command, developmentGroup, input, output], { encoding: 'utf8' });
    const created = run();
    assert.equal(created.status, 0, created.stderr);
    assert.equal(statSync(output).mode & 0o777, 0o600);
    const generated = readFileSync(output, 'utf8');
    assert.equal(JSON.parse(generated).plugins.entries['rein-router'].config.larkDevelopmentGroup, developmentGroup);
    assert.equal(run().status, 1);
    assert.equal(readFileSync(output, 'utf8'), generated);
    assert.equal(readFileSync(input, 'utf8'), old);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pinned native Feishu policy resolves scoped tools, child inheritance and explicit thread mentions', { timeout: 55000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lark-native-development-'));
  try {
    const path = join(dir, 'candidate.json');
    writeFileSync(path, JSON.stringify(configureLarkDevelopment(fixture().existing, developmentGroup)), { mode: 0o600 });
    const cwd = fileURLToPath(new URL('../vendor/openclaw', import.meta.url));
    const script = fileURLToPath(new URL('./fixtures/lark-development-native.ts', import.meta.url));
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs', script, path,
      developmentGroup, communityGroup, otherGroup, sender, outsider], {
      cwd, env: { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: dir, TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 50000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// The live layout (#278): every admitted group has its own exact cap. Internal groups also
// allow the Lark workspace tools from the separately loaded rein-lark-workspace plugin.
const workspaceTools = [...statusTools, 'feishu_doc', 'feishu_chat', 'feishu_wiki', 'feishu_drive',
  'feishu_bitable_get_meta', 'feishu_bitable_list_fields', 'feishu_bitable_list_records', 'feishu_bitable_get_record',
  'feishu_bitable_create_record', 'feishu_bitable_update_record', 'feishu_bitable_create_app', 'feishu_bitable_create_field',
  'nori_lark_sheets', 'nori_lark_calendar', 'nori_lark_tasks', 'nori_lark_base'];
const developmentAdditions = ['sessions_spawn', 'sessions_yield', 'tool_describe',
  'read', 'write', 'edit', 'apply_patch', 'exec', 'process', 'web_search', 'web_fetch'];
function perGroupFixture() {
  const { existing } = fixture();
  const channel = existing.channels.feishu;
  const cap = allow => ({ tools: { allow: [...allow] } });
  channel.groups = { '*': {}, [communityGroup]: cap(statusTools), [developmentGroup]: cap(workspaceTools), [otherGroup]: cap(workspaceTools) };
  channel.accounts['lark-community'].groups = { '*': {}, [communityGroup]: cap(statusTools) };
  channel.accounts['lark-internal'].groups = { '*': {}, [developmentGroup]: cap(workspaceTools), [otherGroup]: cap(workspaceTools) };
  return existing;
}

test('per-group exact caps: the development group adds only development tools and every other group keeps its cap', async () => {
  const existing = perGroupFixture();
  const candidate = configureLarkDevelopment(existing, developmentGroup);
  assert.deepEqual(configureLarkDevelopment(candidate, developmentGroup), candidate);
  const before = existing.channels.feishu, after = candidate.channels.feishu;
  assert.deepEqual(after.groups[developmentGroup].tools.allow, [...workspaceTools, ...developmentAdditions]);
  for (const id of ['*', communityGroup, otherGroup]) assert.deepEqual(after.groups[id], before.groups[id], id);
  // Account-level entries are ingress settings; only the development group's mention and the
  // community account's explicit refusal change.
  const internal = structuredClone(before.accounts['lark-internal'].groups);
  internal[developmentGroup].requireMention = true;
  internal[developmentGroup].systemPrompt = after.accounts['lark-internal'].groups[developmentGroup].systemPrompt;
  assert.deepEqual(after.accounts['lark-internal'].groups, internal);
  assert.deepEqual(after.accounts['lark-community'].groups,
    { ...before.accounts['lark-community'].groups, [developmentGroup]: { enabled: false } });
  assert.deepEqual(candidate.agents.entries['nori-development'].subagents, { allowAgents: [], requireAgentId: true });
  assert.equal(candidate.plugins.entries['rein-router'].config.larkDevelopmentGroup, developmentGroup);

  const router = createRouter({ config: candidate.plugins.entries['rein-router'].config, hostConfig: () => candidate,
    usage: {}, decisions: { evaluate: () => complex } });
  const turn = source();
  await router.beforeModelResolve({ prompt: 'Implement and verify a large change' }, turn);
  assert.equal(router.beforeAgentRun({}, { ...turn, modelId: 'coding' }).outcome, 'pass');
  const development = toolContext(turn);
  const internalTurn = toolContext({ ...source(otherGroup), runId: 'other-run' });
  const communityTurn = toolContext({ ...source(communityGroup), agentId: 'nori-community', runId: 'community-run',
    accountId: 'lark-community', sessionKey: `agent:nori-community:feishu:group:${communityGroup}:sender:${sender}` });
  // Lark workspace tools keep working in the development group and in other internal groups.
  for (const ctx of [development, internalTurn])
    for (const name of ['feishu_doc', 'nori_lark_sheets', 'rein_status']) {
      assert.equal(await router.beforeToolCall({ toolName: name, params: {} }, ctx), undefined, name);
      assert.equal(await router.beforeToolCall({ toolName: 'dispatch_action',
        params: { id: `openclaw:rein-lark-workspace:${name}`, args: {} } }, ctx), undefined, name);
    }
  // Community calls still pass through the community usage ledger; the opt-in adds nothing there.
  for (const name of statusTools)
    assert.equal(larkDevelopmentTool(developmentGroup, candidate, { toolName: name, params: {} }, communityTurn), undefined);
  assert.deepEqual(await router.beforeToolCall(request, development),
    { params: { ...request.params, mode: 'run', sandbox: 'require' } });
  for (const ctx of [development, internalTurn, communityTurn])
    for (const name of ['exec', 'write', 'web_fetch'])
      assert.equal((await router.beforeToolCall({ toolName: name, params: {} }, ctx)).block, true, name);
  for (const ctx of [internalTurn, communityTurn])
    assert.equal((await router.beforeToolCall(request, ctx)).block, true);

  const dir = mkdtempSync(join(tmpdir(), 'lark-native-per-group-'));
  try {
    const path = join(dir, 'candidate.json');
    writeFileSync(path, JSON.stringify(candidate), { mode: 0o600 });
    const cwd = fileURLToPath(new URL('../vendor/openclaw', import.meta.url));
    const script = fileURLToPath(new URL('./fixtures/lark-development-native.ts', import.meta.url));
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs', script, path, developmentGroup,
      communityGroup, otherGroup, sender, outsider, JSON.stringify({ developmentBase: workspaceTools, other: workspaceTools,
        community: statusTools })], {
      cwd, env: { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: dir, TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 50000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the opt-in refuses group caps it cannot preserve exactly, and the runtime refuses drift', () => {
  for (const [mutate, reason] of [
    [cfg => { cfg.channels.feishu.groups['*'].tools = { allow: statusTools }; }, /exact_group_tool_caps_required/],
    [cfg => { delete cfg.channels.feishu.groups[otherGroup]; }, /exact_group_tool_caps_required/],
    [cfg => { cfg.channels.feishu.groups[otherGroup].tools.alsoAllow = ['exec']; }, /exact_group_tool_caps_required/],
    [cfg => { cfg.channels.feishu.groups[otherGroup].tools.deny = ['exec']; }, /exact_group_tool_caps_required/],
    [cfg => { cfg.channels.feishu.groups[otherGroup].tools.allow.push('group:runtime'); }, /exact_group_tool_caps_required/],
    [cfg => { cfg.channels.feishu.groups[otherGroup].tools.allow.push('*'); }, /exact_group_tool_caps_required/],
    [cfg => { cfg.channels.feishu.groups['oc_' + '9'.repeat(32)] = { tools: { allow: statusTools } }; }, /exact_group_tool_caps_required/],
    [cfg => { cfg.channels.feishu.groups[otherGroup].tools.allow.push('exec'); }, /development_tools_already_granted/],
    [cfg => { cfg.channels.feishu.groups[developmentGroup].tools.allow.push('read'); }, /development_tools_already_granted/],
    [cfg => { cfg.agents.entries['nori-development'].subagents = { allowAgents: ['main'] }; }, /worker_delegation_unbounded/],
    [cfg => { cfg.agents.entries['nori-development'].subagents = { requireAgentId: false }; }, /worker_delegation_unbounded/],
    [cfg => { cfg.agents.defaults.model.fallbacks = ['openai/gpt-fixture']; }, /sandboxed_worker_required/],
  ]) {
    const drift = perGroupFixture();
    mutate(drift);
    assert.throws(() => configureLarkDevelopment(drift, developmentGroup), reason, String(mutate));
  }
  const candidate = configureLarkDevelopment(perGroupFixture(), developmentGroup);
  for (const mutate of [
    cfg => { cfg.channels.feishu.groups[otherGroup].tools.allow.push('sessions_spawn'); },
    cfg => { cfg.channels.feishu.groups[developmentGroup].tools.allow = workspaceTools; },
    cfg => { cfg.channels.feishu.groups['*'].tools = { allow: statusTools }; },
    cfg => { delete cfg.agents.entries['nori-development'].subagents; },
    cfg => { cfg.agents.entries['nori-development'].subagents.allowAgents = ['nori-development']; },
    cfg => { delete cfg.agents.entries['nori-development'].subagents.requireAgentId; },
  ]) {
    const drift = structuredClone(candidate);
    mutate(drift);
    assert.throws(() => assertLarkDevelopmentRuntime(drift, developmentGroup), /lark_development_/, String(mutate));
    assert.equal(larkDevelopmentSource(developmentGroup, drift, source()), false);
  }
});

test('compact dispatcher calls must be exactly { id, args } in every Lark session', async () => {
  const candidate = configureLarkDevelopment(perGroupFixture(), developmentGroup);
  const router = createRouter({ config: candidate.plugins.entries['rein-router'].config, hostConfig: () => candidate,
    usage: {}, decisions: { evaluate: () => complex } });
  const turn = source();
  await router.beforeModelResolve({ prompt: 'Implement and verify a large change' }, turn);
  router.beforeAgentRun({}, { ...turn, modelId: 'coding' });
  const contexts = [toolContext(turn), toolContext({ ...source(otherGroup), runId: 'other-run' }),
    { agentId: 'nori-development', sessionKey: 'agent:nori-development:subagent:fixture', requester: toolContext(turn).requester }];
  const id = 'openclaw:core:sessions_spawn', args = request.params;
  // 2026.11.13 names the dispatcher `dispatch_action`; `tool_call` remains a policy alias.
  for (const toolName of ['dispatch_action', 'tool_call'])
    for (const params of [{ id, args, name: 'exec' }, { id, args, toolId: 'openclaw:core:exec' }, { id, args, 'args.thread': true },
      { id, args, cwd: '/alternate' }, { id, input: args }, { id: 'openclaw:core:feishu_doc', args, name: 'exec' },
      { id: ' exec', args: {} }, { id: 'exec\n', args: {} }, { id: 42, args }, { id, args: [] }, { id, args: null }, { args },
      { name: 'exec', args: {} }, null, 'exec'])
      for (const ctx of contexts)
        assert.equal((await router.beforeToolCall({ toolName, params }, ctx))?.block, true, `${toolName} ${JSON.stringify(params)}`);
  assert.deepEqual(await router.beforeToolCall({ toolName: 'dispatch_action', params: { id, args } }, contexts[0]),
    { params: { id, args: { ...args, mode: 'run', sandbox: 'require' } } });
  // `{ id }` alone is a call with no arguments: it reaches non-development tools, and a spawn still needs its task.
  for (const ctx of contexts.slice(0, 2))
    assert.equal(await router.beforeToolCall({ toolName: 'tool_call', params: { id: 'openclaw:rein-lark-workspace:feishu_chat' } }, ctx), undefined);
  assert.equal((await router.beforeToolCall({ toolName: 'dispatch_action', params: { id } }, contexts[0])).block, true);
});

test('a Lark-requested sandbox worker is a leaf: its own tools pass, further delegation is refused', async () => {
  const candidate = configureLarkDevelopment(perGroupFixture(), developmentGroup);
  const router = createRouter({ config: candidate.plugins.entries['rein-router'].config, hostConfig: () => candidate,
    usage: {}, decisions: { evaluate: () => complex } });
  const worker = { agentId: 'nori-development', sessionKey: 'agent:nori-development:subagent:fixture',
    requester: { channel: 'feishu', accountId: 'lark-internal', senderId: sender } };
  for (const name of ['exec', 'write', 'read', 'process', 'web_fetch', 'rein_route_status'])
    assert.equal(await router.beforeToolCall({ toolName: name, params: {} }, worker), undefined, name);
  // The inherited development cap also lists the group's Lark workspace tools; the worker keeps only its own.
  for (const event of [{ toolName: 'feishu_doc', params: {} }, { toolName: 'nori_lark_sheets', params: {} },
    { toolName: 'feishu_bitable_create_record', params: {} }, { toolName: 'message', params: {} },
    { toolName: 'dispatch_action', params: { id: 'openclaw:rein-lark-workspace:feishu_doc', args: {} } }])
    assert.equal((await router.beforeToolCall(event, worker)).block, true, JSON.stringify(event));
  const spawn = { task: 'Nested work', agentId: 'nori-development' };
  for (const event of [{ toolName: 'sessions_spawn', params: spawn },
    { toolName: 'dispatch_action', params: { id: 'openclaw:core:sessions_spawn', args: spawn } },
    { toolName: 'tool_call', params: { id: 'sessions_spawn', args: spawn } }])
    assert.equal((await router.beforeToolCall(event, worker)).block, true);
  // A worker started from Slack is outside the Lark opt-in.
  assert.equal(await router.beforeToolCall({ toolName: 'sessions_spawn', params: spawn },
    { ...worker, requester: { channel: 'slack', accountId: 'default', senderId: 'U1' } }), undefined);
});

test('the retained Lark source holds only the host-provided turn fields', async () => {
  const turn = source(developmentGroup, sender, { channelContext: { chat: { id: developmentGroup, name: 'Private name' },
    sender: { id: sender, name: 'Private sender' }, history: ['private'] }, prompt: 'private prompt',
    inputProvenance: { kind: 'external_user', detail: 'private' } });
  const snapshot = larkSourceSnapshot(turn);
  assert.deepEqual(Object.keys(snapshot).sort(), ['accountId', 'agentId', 'channel', 'channelContext', 'chatId',
    'inputProvenance', 'messageProvider', 'runId', 'senderId', 'sessionId', 'sessionKey', 'trigger']);
  assert.deepEqual(snapshot.channelContext, { chat: { id: developmentGroup }, sender: { id: sender } });
  assert.deepEqual(snapshot.inputProvenance, { kind: 'external_user' });
  const candidate = configureLarkDevelopment(perGroupFixture(), developmentGroup);
  assert.equal(larkDevelopmentSource(developmentGroup, candidate, snapshot), true);
  for (const extra of [{ inputProvenance: { kind: 'inter_session' } }, { inputProvenance: null },
    { channelContext: { sender: { id: outsider } } }, { channelContext: { chat: { id: otherGroup } } }])
    assert.equal(larkDevelopmentSource(developmentGroup, candidate, larkSourceSnapshot({ ...turn, ...extra })), false);
  turn.channelContext.sender.id = outsider;
  assert.equal(snapshot.channelContext.sender.id, sender);
});

test('Router Console refresh keeps the opt-in with router-owned fallback routes', () => {
  const { raw } = fixture();
  const candidate = configureLarkDevelopment(perGroupFixture(), developmentGroup);
  const { scopedPolicies: _scoped, ...unscoped } = raw;
  const settings = { ...unscoped, routes: [...raw.routes, { ...raw.routes[0], id: 'backup', gatewayModel: 'fixture/backup',
    gatewayKeyEnvVar: undefined }], fallbackRoutes: ['backup'] };
  const fragment = buildOpenClawFragment(settings, '/fixture/router');
  const merged = mergeRouterFragment(candidate, fragment, { pluginPath: '/fixture/router' });
  assert.deepEqual(merged.agents.defaults.model, { primary: 'rein-magpie/auto', fallbacks: ['rein-magpie/backup'] });
  assert.equal(merged.plugins.entries['rein-router'].config.larkDevelopmentGroup, developmentGroup);
  assert.deepEqual(merged.channels, candidate.channels);
  assertLarkDevelopmentRuntime(merged, developmentGroup);
  const foreign = structuredClone(merged);
  foreign.agents.defaults.model.fallbacks.push('openai/gpt-fixture');
  assert.throws(() => assertLarkDevelopmentRuntime(foreign, developmentGroup), /sandboxed_worker_required/);
});

// Several development groups (#278 follow-up): a list, with `larkDevelopmentGroup` kept as the single-group alias.
const secondGroup = 'oc_' + '4'.repeat(32);
function twoGroupFixture() {
  const existing = perGroupFixture();
  const channel = existing.channels.feishu;
  channel.accounts['lark-internal'].groupAllowFrom.push(secondGroup);
  channel.groups[secondGroup] = { tools: { allow: [...workspaceTools] } };
  channel.accounts['lark-internal'].groups[secondGroup] = { tools: { allow: [...workspaceTools] } };
  return existing;
}

test('two development groups: each gains the development tools, every other group keeps its cap', async () => {
  const existing = twoGroupFixture();
  const both = configureLarkDevelopment(existing, [developmentGroup, secondGroup]);
  const router = both.plugins.entries['rein-router'].config;
  assert.deepEqual(router.larkDevelopmentGroups, [developmentGroup, secondGroup]);
  assert.equal(router.larkDevelopmentGroup, undefined);
  assert.deepEqual(configureLarkDevelopment(both, [developmentGroup, secondGroup]), both);
  assertLarkDevelopmentRuntime(both, [developmentGroup, secondGroup]);
  const before = existing.channels.feishu, after = both.channels.feishu;
  for (const id of [developmentGroup, secondGroup]) {
    assert.deepEqual(after.groups[id].tools.allow, [...workspaceTools, ...developmentAdditions], id);
    assert.equal(after.accounts['lark-internal'].groups[id].requireMention, true);
    assert.match(after.accounts['lark-internal'].groups[id].systemPrompt, /sessions_spawn/);
    assert.deepEqual(after.accounts['lark-community'].groups[id], { enabled: false });
  }
  for (const id of ['*', communityGroup, otherGroup]) assert.deepEqual(after.groups[id], before.groups[id], id);
  assert.deepEqual(after.accounts['lark-internal'].groups[otherGroup], before.accounts['lark-internal'].groups[otherGroup]);

  // Adding a group to a single-group opt-in gives the same config as opting both in at once.
  const single = configureLarkDevelopment(existing, developmentGroup);
  assert.equal(single.plugins.entries['rein-router'].config.larkDevelopmentGroup, developmentGroup);
  assert.equal(single.plugins.entries['rein-router'].config.larkDevelopmentGroups, undefined);
  assert.deepEqual(single.channels.feishu.groups[secondGroup], before.groups[secondGroup]);
  assert.deepEqual(configureLarkDevelopment(single, [developmentGroup, secondGroup]), both);
  // Removing a group is a config restore, not a candidate.
  assert.throws(() => configureLarkDevelopment(both, developmentGroup), /development_router_conflict/);
  assert.throws(() => configureLarkDevelopment(single, secondGroup), /development_router_conflict/);
  assert.throws(() => configureLarkDevelopment(existing, [developmentGroup, developmentGroup]), /development_router_conflict/);
  assert.throws(() => configureLarkDevelopment(existing, [developmentGroup, communityGroup]), /trusted_internal_group_required/);
  assert.throws(() => configureLarkDevelopment(existing, [developmentGroup, 'oc_' + '9'.repeat(32)]), /trusted_internal_group_required/);
  for (const groups of [[], ['oc_bad'], [developmentGroup, ' ' + secondGroup], ['5', '6', '7', '8', '9'].map(n => 'oc_' + n.repeat(32))])
    assert.throws(() => configureLarkDevelopment(existing, groups), /development_groups_invalid/, JSON.stringify(groups));

  const routerRuntime = createRouter({ config: router, hostConfig: () => both, usage: {}, decisions: { evaluate: () => complex } });
  const turns = {};
  for (const [index, group] of [developmentGroup, secondGroup].entries()) {
    const turn = { ...source(group), runId: `run-${index}`, sessionId: `session-${index}` };
    assert.equal(larkDevelopmentSource([developmentGroup, secondGroup], both, turn), true);
    await routerRuntime.beforeModelResolve({ prompt: 'Implement and verify a large change' }, turn);
    assert.equal(routerRuntime.beforeAgentRun({}, { ...turn, modelId: 'coding' }).outcome, 'pass');
    turns[group] = toolContext(turn);
    assert.deepEqual(await routerRuntime.beforeToolCall(request, turns[group]),
      { params: { ...request.params, mode: 'run', sandbox: 'require' } }, group);
    for (const name of ['feishu_doc', 'nori_lark_sheets'])
      assert.equal(await routerRuntime.beforeToolCall({ toolName: name, params: {} }, turns[group]), undefined);
    assert.equal((await routerRuntime.beforeToolCall({ toolName: 'exec', params: {} }, turns[group])).block, true);
  }
  // One group's authorized run never authorizes a session in the other group.
  const crossed = { ...turns[secondGroup], runId: turns[developmentGroup].runId, sessionId: turns[developmentGroup].sessionId };
  assert.equal((await routerRuntime.beforeToolCall(request, crossed)).block, true);
  const crossedSession = { ...turns[developmentGroup], sessionKey: turns[secondGroup].sessionKey };
  assert.equal((await routerRuntime.beforeToolCall(request, crossedSession)).block, true);
  assert.equal(larkDevelopmentSource([developmentGroup, secondGroup], both, source(otherGroup)), false);
  assert.equal(larkDevelopmentSource(developmentGroup, both, source(secondGroup)), false);
  // A turn whose session names one development group and whose chat names the other is refused.
  for (const extra of [{ chatId: secondGroup }, { channelContext: { chat: { id: secondGroup } } }])
    assert.equal(larkDevelopmentSource([developmentGroup, secondGroup], both, source(developmentGroup, sender, extra)), false);
  // Each group's own sender list applies to its own turns only.
  const [senderA, senderB] = ['c', 'd'].map(n => 'ou_' + n.repeat(32));
  const perSender = structuredClone(both);
  const internalAccount = perSender.channels.feishu.accounts['lark-internal'];
  internalAccount.groupSenderAllowFrom = [senderA, senderB];
  internalAccount.groups[developmentGroup].allowFrom = [senderA];
  internalAccount.groups[secondGroup].allowFrom = [senderB];
  for (const [group, actor, expected] of [[developmentGroup, senderA, true], [developmentGroup, senderB, false],
    [secondGroup, senderA, false], [secondGroup, senderB, true]])
    assert.equal(larkDevelopmentSource([developmentGroup, secondGroup], perSender, source(group, actor)), expected, `${group} ${actor}`);
  const other = toolContext({ ...source(otherGroup), runId: 'other-run' });
  assert.equal((await routerRuntime.beforeToolCall(request, other)).block, true);
  assert.equal(await routerRuntime.beforeToolCall({ toolName: 'feishu_doc', params: {} }, other), undefined);

  for (const mutate of [
    cfg => { cfg.channels.feishu.groups[secondGroup].tools.allow = workspaceTools; },
    cfg => { cfg.plugins.entries['rein-router'].config.larkDevelopmentGroups = [developmentGroup]; },
    cfg => { cfg.plugins.entries['rein-router'].config.larkDevelopmentGroup = developmentGroup; },
    cfg => { cfg.channels.feishu.accounts['lark-community'].groups[secondGroup].enabled = true; },
    cfg => { cfg.channels.feishu.accounts['lark-internal'].groups[secondGroup].requireMention = false; },
    cfg => { cfg.channels.feishu.groups[otherGroup].tools.allow.push('exec'); },
    cfg => { cfg.channels.feishu.groups[communityGroup].tools.allow.push('sessions_spawn'); },
  ]) {
    const drift = structuredClone(both);
    mutate(drift);
    assert.equal(larkDevelopmentSource([developmentGroup, secondGroup], drift, source()), false, String(mutate));
    assert.throws(() => assertLarkDevelopmentRuntime(drift, larkDevelopmentGroupIds(drift.plugins.entries['rein-router'].config)),
      /lark_development_|router_config/, String(mutate));
  }

  const { raw } = fixture();
  const merged = mergeRouterFragment(both, buildOpenClawFragment(raw, '/fixture/router'), { pluginPath: '/fixture/router' });
  assert.deepEqual(merged.plugins.entries['rein-router'].config.larkDevelopmentGroups, [developmentGroup, secondGroup]);
  assert.equal(merged.plugins.entries['rein-router'].config.larkDevelopmentGroup, undefined);
  assert.deepEqual(merged.channels, both.channels);

  const dir = mkdtempSync(join(tmpdir(), 'lark-native-two-groups-'));
  try {
    const input = join(dir, 'input.json'), path = join(dir, 'candidate.json');
    writeFileSync(input, JSON.stringify(single), { mode: 0o600 });
    const command = fileURLToPath(new URL('../scripts/configure-lark-routing.mjs', import.meta.url));
    const created = spawnSync(process.execPath, [command, `${developmentGroup}, ${secondGroup}`, input, path], { encoding: 'utf8' });
    assert.equal(created.status, 0, created.stderr);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), both);
    const cwd = fileURLToPath(new URL('../vendor/openclaw', import.meta.url));
    const script = fileURLToPath(new URL('./fixtures/lark-development-native.ts', import.meta.url));
    for (const group of [developmentGroup, secondGroup]) {
      const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs', script, path, group,
        communityGroup, otherGroup, sender, outsider, JSON.stringify({ developmentBase: workspaceTools, other: workspaceTools,
          community: statusTools })], {
        cwd, env: { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: dir, TSX_DISABLE_CACHE: '1' },
        encoding: 'utf8', timeout: 50000,
      });
      assert.equal(result.status, 0, `${group}\n${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('router config accepts the development group list or its single-group alias, not both', () => {
  const { raw } = fixture();
  const ids = [developmentGroup, secondGroup];
  assert.deepEqual(validateRouterConfig({ ...raw, larkDevelopmentGroups: ids }).larkDevelopmentGroups, ids);
  assert.equal(validateRouterConfig({ ...raw, larkDevelopmentGroup: developmentGroup }).larkDevelopmentGroup, developmentGroup);
  for (const bad of [{ larkDevelopmentGroups: ids, larkDevelopmentGroup: developmentGroup }, { larkDevelopmentGroups: [] },
    { larkDevelopmentGroups: [developmentGroup, developmentGroup] }, { larkDevelopmentGroups: developmentGroup },
    { larkDevelopmentGroups: ['oc_1', 'oc_2', 'oc_3', 'oc_4', 'oc_5'].map(id => id.padEnd(35, 'a')) },
    { larkDevelopmentGroups: ['oc_bad'] }])
    assert.throws(() => validateRouterConfig({ ...raw, ...bad }), /larkDevelopmentGroups/, JSON.stringify(Object.keys(bad)));
  assert.deepEqual(larkDevelopmentGroupIds({ larkDevelopmentGroups: ids }), ids);
  assert.deepEqual(larkDevelopmentGroupIds({ larkDevelopmentGroup: developmentGroup }), [developmentGroup]);
  assert.deepEqual(larkDevelopmentGroupIds({}), []);
});
