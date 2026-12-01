import { isLarkChatId, isLarkSenderId, resolveLarkGroupTurn } from './scoped-policy.mjs';
import { isDispatchEnvelope } from './tool-search-dispatch.mjs';

const accounts = { 'lark-internal': 'main', 'lark-community': 'nori-community' };
export const LARK_DEVELOPMENT_AGENT = 'nori-development';
const statusTools = ['rein_status', 'rein_route_status'];
// The native child inherits the parent policy. The tool hook below prevents the
// parent from exercising the sandbox worker's file, shell and network tools.
const workerTools = ['read', 'write', 'edit', 'apply_patch', 'exec', 'process', 'web_search', 'web_fetch'];
const parentTools = ['sessions_spawn', 'sessions_yield', 'tool_describe'];
// The opt-in adds only these to the development group's existing exact cap; this
// hook gates exactly these. Every other tool stays under its group's native cap.
const additions = [...parentTools, ...workerTools];
const developmentTools = [...statusTools, ...additions];
const fail = reason => { throw new Error(`lark_development_${reason}`); };
const exactList = (values, valid) => Array.isArray(values) && values.length > 0 &&
  values.length <= 64 && Array.from(values).every(valid) && new Set(values).size === values.length;
const sameList = (actual, expected) => Array.isArray(actual) && actual.length === expected.length && expected.every(value => actual.includes(value));
// One exact native cap: an `allow` list of plain tool names, with no globs, tool groups,
// `alsoAllow` or `deny`, so that membership checks here match the native matcher.
const exactCap = tools => tools !== null && typeof tools === 'object' && !Array.isArray(tools) &&
  sameList(Object.keys(tools), ['allow']) && exactList(tools.allow, name => typeof name === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(name));
const peerPattern = /^agent:[^:]+:feishu:group:/;
const workerPattern = new RegExp(`^agent:${LARK_DEVELOPMENT_AGENT}:subagent:`);
export const MAX_LARK_DEVELOPMENT_GROUPS = 4;
// One or more development groups: a chat ID or a list of them.
const groupList = groups => (Array.isArray(groups) ? [...groups] : groups ? [groups] : []);
/** The configured development groups: `larkDevelopmentGroups`, or the single-group alias `larkDevelopmentGroup`. */
export function larkDevelopmentGroupIds(config) {
  return groupList(config?.larkDevelopmentGroups ?? config?.larkDevelopmentGroup);
}
const routerModel = id => typeof id === 'string' && id.startsWith('rein-magpie/') && id !== 'rein-magpie/auto';

function nativeLayout(host, groups) {
  const developmentIds = groupList(groups);
  const channel = host.channels?.feishu;
  if (!exactList(developmentIds, isLarkChatId) || developmentIds.length > MAX_LARK_DEVELOPMENT_GROUPS ||
      channel?.enabled !== true || channel?.appId || channel?.appSecret ||
      !Object.hasOwn(accounts, channel?.defaultAccount ?? 'lark-community') ||
      !sameList(Object.keys(channel?.accounts ?? {}), Object.keys(accounts)) ||
      developmentIds.some(id => host.broadcast?.[id]) || channel?.dynamicAgentCreation?.enabled)
    fail('dual_account_layout_required');
  const bindings = (host.bindings ?? []).filter(binding => binding.match?.channel === 'feishu');
  for (const [accountId, agentId] of Object.entries(accounts)) {
    const account = channel.accounts[accountId];
    const ownBindings = bindings.filter(binding => binding.match.accountId === accountId);
    const effective = { ...channel, ...account };
    if (account?.enabled !== true || !exactList(account.groupAllowFrom, isLarkChatId) ||
        effective.domain !== 'lark' || (effective.connectionMode ?? 'websocket') !== 'websocket' ||
        effective.dmPolicy !== 'disabled' || effective.groupPolicy !== 'allowlist' ||
        effective.requireMention !== true || effective.allowBots === true ||
        effective.groupSessionScope !== 'group_topic_sender' ||
        ownBindings.length !== 1 || ownBindings[0].type === 'acp' || ownBindings[0].agentId !== agentId ||
        Object.keys(ownBindings[0].match).length !== 2)
      fail('exact_mention_only_accounts_required');
  }
  const internal = channel.accounts['lark-internal'], community = channel.accounts['lark-community'];
  if (bindings.length !== 2 || !internal.appId || !community.appId || internal.appId === community.appId ||
      developmentIds.some(id => !internal.groupAllowFrom.includes(id)) ||
      internal.groupAllowFrom.some(id => community.groupAllowFrom.includes(id)) ||
      !exactList(internal.groupSenderAllowFrom, isLarkSenderId))
    fail('trusted_internal_group_required');

  const agent = id => host.agents?.entries?.[id] ?? host.agents?.list?.find(entry => entry.id === id);
  const main = agent('main'), worker = agent(LARK_DEVELOPMENT_AGENT);
  const mainModel = main?.model ?? host.agents?.defaults?.model;
  const primary = typeof mainModel === 'string' ? mainModel : mainModel?.primary;
  // Router-owned fallbacks stay on rein-magpie, where the Router gates every attempt;
  // assertRuntimeConfig requires them to equal the configured ladder.
  const fallbacks = mainModel?.fallbacks ?? host.agents?.defaults?.model?.fallbacks;
  if (primary !== 'rein-magpie/auto' || !Array.isArray(fallbacks) || !fallbacks.every(routerModel) ||
      !main?.subagents?.allowAgents?.includes(LARK_DEVELOPMENT_AGENT) ||
      worker?.sandbox?.mode !== 'all' || !['ssh', 'docker', 'podman', 'openshell'].includes(worker.sandbox.backend) ||
      worker.sandbox.scope !== 'session' || worker.tools?.exec?.host !== 'sandbox' || worker.tools?.elevated?.enabled !== false)
    fail('sandboxed_worker_required');

  return { channel, internal, community, worker, developmentIds, groupIds: [...internal.groupAllowFrom, ...community.groupAllowFrom] };
}

export function assertLarkDevelopmentRuntime(host, developmentGroups) {
  const { channel, internal, community, worker, developmentIds, groupIds } = nativeLayout(host, developmentGroups);
  const groups = channel.groups ?? {};
  const developmentGroup = id => {
    const development = internal.groups?.[id];
    return community.groups?.[id]?.enabled === false && development && development.enabled !== false &&
      development.requireMention === true && (development.groupSessionScope ?? 'group_topic_sender') === 'group_topic_sender' &&
      (!development.allowFrom?.length || exactList(development.allowFrom, sender => internal.groupSenderAllowFrom.includes(sender)));
  };
  // Every admitted group keeps its own exact native cap. Only the development groups
  // hold the development tools; the tool hook gates those in every Lark session.
  if (groups['*']?.tools !== undefined ||
      Object.keys(groups).some(id => id !== '*' && !groupIds.includes(id)) ||
      groupIds.some(id => !exactCap(groups[id]?.tools) || (developmentIds.includes(id)
        ? developmentTools.some(tool => !groups[id].tools.allow.includes(tool))
        : groups[id].tools.allow.some(tool => additions.includes(tool)))) ||
      !developmentIds.every(developmentGroup) ||
      Object.keys(community.groups ?? {}).some(id => id !== '*' && !developmentIds.includes(id) && !community.groupAllowFrom.includes(id)) ||
      Object.keys(internal.groups ?? {}).some(id => id !== '*' && !internal.groupAllowFrom.includes(id)))
    fail('native_group_policy_invalid');
  // The worker is a leaf. An empty allowAgents refuses every explicit target, and
  // requireAgentId refuses the implicit self-spawn that OpenClaw otherwise approves
  // before reading allowAgents. Native spawn depth is global
  // (agents.defaults.subagents.maxSpawnDepth), so the tool hook also refuses a
  // Lark-requested worker's own sessions_spawn.
  if (!Array.isArray(worker.subagents?.allowAgents) || worker.subagents.allowAgents.length !== 0 ||
      worker.subagents.requireAgentId !== true)
    fail('worker_delegation_unbounded');
  const router = host.plugins?.entries?.['rein-router'];
  if (router?.enabled !== true || router.config?.enabled !== true || router.hooks?.allowConversationAccess !== true ||
      (router.config.larkDevelopmentGroup !== undefined && router.config.larkDevelopmentGroups !== undefined) ||
      !sameList(larkDevelopmentGroupIds(router.config), developmentIds) ||
      router.config?.scopedPolicies?.main)
    fail('router_required');
}

/**
 * Add the development tools to new development groups' exact native caps. Every other
 * admitted group, including a group already opted in (`existing`), keeps its cap unchanged. Accepts the per-group exact layout (each admitted
 * group has its own `tools.allow`) and the original wildcard-only layout, which is
 * first projected onto each admitted group with the same status-only cap.
 */
export function projectLarkDevelopmentGroups(host, added, existing = []) {
  const addedIds = groupList(added), existingIds = groupList(existing);
  if (!addedIds.length || addedIds.some(id => existingIds.includes(id))) fail('development_groups_invalid');
  const { channel, internal, community, worker, groupIds } = nativeLayout(host, [...existingIds, ...addedIds]);
  const wildcard = channel.groups?.['*'];
  if (!existingIds.length && sameList(Object.keys(channel.groups ?? {}), ['*']) && wildcard?.tools !== undefined) {
    if (!exactCap(wildcard.tools) || !sameList(wildcard.tools.allow, statusTools))
      fail('legacy_group_policy_required');
    // Feishu checks scoped sender/topic keys first. A wildcard tools policy
    // would win before the lookup reaches the base group. Keep its behavioral
    // defaults, and retain the same cap at each group's exact native ID.
    const { tools: _wildcardTools, ...defaults } = wildcard;
    channel.groups = { '*': defaults, ...Object.fromEntries(groupIds.map(id =>
      [id, { ...defaults, tools: { allow: [...statusTools] } }])) };
    // An explicit group entry can independently admit the chat on an account.
    // Keep account ingress maps separate from the root native tool lookup.
    for (const account of [internal, community])
      account.groups ??= { '*': { ...defaults } };
  }

  const groups = channel.groups ?? {};
  if (groups['*']?.tools !== undefined || Object.keys(groups).some(id => id !== '*' && !groupIds.includes(id)) ||
      groupIds.some(id => !exactCap(groups[id]?.tools)))
    fail('exact_group_tool_caps_required');
  // Groups already opted in hold all development tools; no other group holds any.
  if (groupIds.some(id => existingIds.includes(id)
    ? developmentTools.some(tool => !groups[id].tools.allow.includes(tool))
    : groups[id].tools.allow.some(tool => additions.includes(tool))))
    fail('development_tools_already_granted');
  if ((worker.subagents?.allowAgents !== undefined &&
      (!Array.isArray(worker.subagents.allowAgents) || worker.subagents.allowAgents.length !== 0)) ||
      worker.subagents?.requireAgentId === false)
    fail('worker_delegation_unbounded');

  worker.subagents = { ...worker.subagents, allowAgents: [], requireAgentId: true };
  internal.groups ??= {};
  community.groups ??= {};
  for (const groupId of addedIds) {
    const allow = groups[groupId].tools.allow;
    groups[groupId] = { ...groups[groupId], tools: { allow: [...allow, ...developmentTools.filter(tool => !allow.includes(tool))] } };
    internal.groups[groupId] = { ...(internal.groups[groupId] ?? internal.groups['*']), requireMention: true };
    community.groups[groupId] = { enabled: false };
  }
}

/** The host-provided turn fields larkDevelopmentSource and larkDevelopmentTool read, and nothing else. */
export function larkSourceSnapshot(ctx) {
  const { runId, sessionId, sessionKey, agentId, channel, messageProvider, accountId, senderId, chatId, trigger } = ctx;
  return { runId, sessionId, sessionKey, agentId, channel, messageProvider, accountId, senderId, chatId, trigger,
    ...(ctx.inputProvenance === undefined ? {} : { inputProvenance: { kind: ctx.inputProvenance?.kind } }),
    channelContext: { chat: { id: ctx.channelContext?.chat?.id }, sender: { id: ctx.channelContext?.sender?.id } } };
}

export function larkDevelopmentSource(developmentGroups, host, ctx) {
  const developmentIds = groupList(developmentGroups);
  const groupId = ctx && resolveLarkGroupTurn(ctx);
  if (!developmentIds.includes(groupId) || ctx?.agentId !== 'main' || ctx.accountId !== 'lark-internal' || !ctx.runId || !ctx.sessionId ||
      (ctx.messageProvider !== undefined && ctx.messageProvider !== 'feishu') ||
      (ctx.channelContext?.sender?.id !== undefined && ctx.channelContext.sender.id !== ctx.senderId))
    return false;
  try { assertLarkDevelopmentRuntime(host, developmentIds); } catch { return false; }
  const account = host.channels.feishu.accounts['lark-internal'];
  const senders = account.groups[groupId].allowFrom;
  return (senders?.length ? senders : account.groupSenderAllowFrom).includes(ctx.senderId);
}

const block = { block: true, blockReason: 'This Lark tool requires an authorized development-group mention.' };
const envelopeBlock = { block: true, blockReason: 'Call the Tool Search dispatcher with exactly { id, args }.' };
const leafBlock = { block: true, blockReason: 'The nori-development sandbox worker cannot delegate further.' };
const workerBlock = { block: true, blockReason: 'The nori-development sandbox worker can use only its sandbox tools.' };
// The native dispatcher also reads `toolId`, `name`, `input`, dotted `args.*` keys and
// flattened arguments, and trims the selector. Accept only the canonical envelope;
// `{ id }` alone is a call with no arguments.
const exactEnvelope = params => params !== null && typeof params === 'object' && !Array.isArray(params) &&
  (sameList(Object.keys(params), ['id', 'args']) || sameList(Object.keys(params), ['id'])) &&
  typeof params.id === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(params.id) &&
  (!Object.hasOwn(params, 'args') || (params.args !== null && typeof params.args === 'object' && !Array.isArray(params.args)));
// The worker inherits the development group's cap, which also lists that group's other
// tools (for example the Lark workspace tools). It keeps only its own.
const workerOwnTools = [...statusTools, ...workerTools, 'sessions_yield'];

export function larkDevelopmentTool(developmentGroups, host, event, ctx, source) {
  const sessionKey = ctx.sessionKey ?? '';
  const peer = peerPattern.test(sessionKey);
  if (!groupList(developmentGroups).length || (!peer && ctx.requester?.channel !== 'feishu')) return;
  // `tool_call` (an alias in 2026.11) and `dispatch_action` carry the same envelope.
  const compact = isDispatchEnvelope(event);
  if (compact && !exactEnvelope(event.params)) return envelopeBlock;
  const name = compact ? event.params.id.split(':').pop() : event.toolName;
  // A Lark-requested sandbox worker keeps only its own tools, at depth 1.
  if (!peer && workerPattern.test(sessionKey))
    return name === 'sessions_spawn' ? leafBlock : workerOwnTools.includes(name) ? undefined : workerBlock;
  // Each group's exact native cap governs every tool the opt-in did not add.
  if (!additions.includes(name)) return;
  if (!source || ctx.sessionKey !== source.sessionKey || ctx.sessionId !== source.sessionId ||
      ctx.agentId !== source.agentId || ctx.requester?.channel !== source.channel ||
      ctx.requester?.accountId !== source.accountId || ctx.requester?.senderId !== source.senderId ||
      !larkDevelopmentSource(developmentGroups, host, source) || !parentTools.includes(name))
    return block;
  if (name !== 'sessions_spawn') return;
  const args = compact ? event.params.args : event.params;
  if (!args || Object.keys(args).some(key => !['runtime', 'agentId', 'mode', 'thread', 'task', 'label', 'sandbox'].includes(key)) ||
      args.agentId !== LARK_DEVELOPMENT_AGENT || (args.runtime ?? 'subagent') !== 'subagent' ||
      (args.mode ?? 'run') !== 'run' || (args.thread ?? false) !== false ||
      (args.sandbox !== undefined && args.sandbox !== 'require') ||
      typeof args.task !== 'string' || !args.task.trim() || args.task.length > 32000)
    return { block: true, blockReason: 'Delegate one run to the configured nori-development sandbox.' };
  const params = { ...args, runtime: 'subagent', mode: 'run', sandbox: 'require' };
  return { params: compact ? { id: event.params.id, args: params } : params };
}

export function isLarkDevelopmentSession(developmentGroups, ctx) {
  // Never authorize with a session key alone. This only identifies a turn
  // that must be denied when its full host-provided source does not match.
  return groupList(developmentGroups).some(groupId => ctx.sessionKey?.startsWith(`agent:main:feishu:group:${groupId}:`));
}
