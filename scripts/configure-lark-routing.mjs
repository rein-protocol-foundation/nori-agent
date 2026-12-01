import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { validateRouterConfig } from '../plugins/rein-router/policy.mjs';
import { larkDevelopmentGroupIds, MAX_LARK_DEVELOPMENT_GROUPS, projectLarkDevelopmentGroups } from '../plugins/rein-router/lark-development.mjs';
import { assertRuntimeConfig } from '../plugins/rein-router/runtime.mjs';
import { isLarkChatId, isLarkSenderId } from '../plugins/rein-router/scoped-policy.mjs';

const roles = { community: 'nori-community', internal: 'main' };
const accountId = role => `lark-${role}`;
const fail = reason => { throw new Error(`lark_routing_${reason}`); };
const developmentGuidance = 'Delegate repository work to the nori-development sandbox with sessions_spawn, ' +
  'runtime="subagent", agentId="nori-development", mode="run" and sandbox="require". Give the worker the complete ' +
  'authorized scope, requested workspace skill, checks and any publication permission. Report the actual worker result in this conversation.';

function validateAccount(source) {
  if (!source || !/^cli_[0-9a-f]{16}$/.test(source.appId) ||
      !/^[A-Z][A-Z0-9_]{0,127}$/.test(source.appSecretEnv) ||
      !Array.isArray(source.groupIds) || !source.groupIds.length || source.groupIds.length > 64 ||
      !source.groupIds.every(isLarkChatId) || new Set(source.groupIds).size !== source.groupIds.length)
    fail('invalid_account');
}

/** Prepare an explicit shared Gateway candidate. No credentials, deploy or state mutation. */
export function configureLarkRouting({ original, consoleSettings, workspaceId, community, internal, developmentGroupId }) {
  validateAccount(community);
  validateAccount(internal);
  if (community.appId === internal.appId || community.appSecretEnv === internal.appSecretEnv)
    fail('account_overlap');
  if (community.groupIds.some(id => internal.groupIds.includes(id))) fail('group_overlap');
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(workspaceId ?? '')) fail('workspace_required');
  if (!Array.isArray(internal.senderIds) || !internal.senderIds.length ||
      !internal.senderIds.every(isLarkSenderId) || new Set(internal.senderIds).size !== internal.senderIds.length)
    fail('trusted_internal_senders_required');

  const config = structuredClone(original);
  const settings = structuredClone(consoleSettings);
  if (!config?.agents?.entries?.main || !config.agents.entries['nori-community'] ||
      !config.channels?.slack?.enabled || !config.channels.discord?.enabled ||
      !config.bindings?.some(binding => binding.agentId === 'nori-community' && binding.match?.channel === 'discord') ||
      !config.bindings.some(binding => binding.agentId === 'main' && binding.match?.channel === 'slack') ||
      config.channels?.feishu || config.bindings.some(binding => binding.match?.channel === 'feishu'))
    fail('shared_gateway_baseline_required');
  const router = config.plugins?.entries?.['rein-router']?.config;
  const policy = router?.scopedPolicies?.['nori-community'];
  const consolePolicy = settings?.scopedPolicies?.['nori-community'];
  if (!router?.enabled || !policy?.usageLimits || !consolePolicy?.usageLimits ||
      JSON.stringify(policy.allowedRoutes) !== JSON.stringify(consolePolicy.allowedRoutes) ||
      [policy, consolePolicy].some(entry => !Array.isArray(entry.origins) ||
        entry.origins.some(origin => origin.platform === 'feishu')))
    fail('community_router_baseline_required');

  const origin = { platform: 'feishu', accountId: accountId('community'), workspaceId, channelIds: [...community.groupIds] };
  policy.origins.push(origin);
  consolePolicy.origins.push(structuredClone(origin));

  config.channels.feishu = {
    enabled: true, domain: 'lark', connectionMode: 'websocket', defaultAccount: accountId('community'),
    dmPolicy: 'disabled', groupPolicy: 'allowlist', requireMention: true,
    allowBots: false, historyLimit: 0, contextVisibility: 'allowlist', groupSessionScope: 'group_topic_sender',
    // The native Typing reaction on the admitted message acknowledges a mention until delivery.
    configWrites: false, resolveSenderNames: false, typingIndicator: true, renderMode: 'raw',
    reactionNotifications: 'off',
    streaming: { mode: 'off' },
    tools: { doc: false, chat: false, wiki: false, drive: false, perm: false, scopes: false, bitable: false },
    // No broad Lark group inherits native Main tools or cross-platform recall.
    groups: { '*': { tools: { allow: ['rein_status', 'rein_route_status'] } } },
    accounts: {},
  };
  for (const [role, source] of Object.entries({ community, internal })) {
    config.channels.feishu.accounts[accountId(role)] = {
      enabled: true, appId: source.appId,
      appSecret: { source: 'env', provider: 'default', id: source.appSecretEnv },
      groupAllowFrom: [...source.groupIds],
      ...(role === 'internal' ? { groupSenderAllowFrom: [...source.senderIds] } : {}),
    };
    config.bindings.push({ agentId: roles[role], match: { channel: 'feishu', accountId: accountId(role) } });
  }
  config.plugins.entries.feishu = { enabled: true };
  config.plugins.allow = [...new Set([...(config.plugins.allow ?? []), 'feishu'])];
  const memory = config.plugins.entries['memory-core'];
  if (memory && memory.enabled !== false) {
    memory.config ??= {};
    memory.config.memoryPolicy ??= {};
    const exclusions = memory.config.memoryPolicy.excludeSessions ??= {};
    exclusions.channels = [...new Set([...(exclusions.channels ?? []), 'feishu'])];
  }
  // A candidate config must also pass the trusted Slack scheduling checks (rein-slack-scheduling, #264).
  { const { schedulingRefused } = assertRuntimeConfig(validateRouterConfig(router), config); if (schedulingRefused) throw new Error(schedulingRefused); }
  return { config: developmentGroupId === undefined ? config : configureLarkDevelopment(config, developmentGroupId),
    consoleSettings: settings };
}

/**
 * Prepare an opt-in upgrade for an existing dual-account Gateway. `groups` is the complete
 * list of development groups (or one chat ID). It may add groups to an existing opt-in;
 * removing one means restoring the previous config.
 */
export function configureLarkDevelopment(original, groups) {
  const config = structuredClone(original);
  const router = config.plugins?.entries?.['rein-router']?.config;
  const groupIds = Array.isArray(groups) ? [...groups] : [groups];
  if (!groupIds.length || groupIds.length > MAX_LARK_DEVELOPMENT_GROUPS || !groupIds.every(isLarkChatId))
    fail('development_groups_invalid');
  const existing = larkDevelopmentGroupIds(router);
  if (!router?.enabled || new Set(groupIds).size !== groupIds.length ||
      existing.some(id => !groupIds.includes(id)))
    fail('development_router_conflict');
  const added = groupIds.filter(id => !existing.includes(id));
  if (added.length) {
    projectLarkDevelopmentGroups(config, added, existing);
    // One group keeps the original single-group field; more use the list.
    delete router.larkDevelopmentGroup;
    delete router.larkDevelopmentGroups;
    if (groupIds.length === 1) router.larkDevelopmentGroup = groupIds[0];
    else router.larkDevelopmentGroups = [...existing, ...added];
  }
  // A candidate config must also pass the trusted Slack scheduling checks (rein-slack-scheduling, #264).
  { const { schedulingRefused } = assertRuntimeConfig(validateRouterConfig(router), config); if (schedulingRefused) throw new Error(schedulingRefused); }
  for (const groupId of groupIds) {
    const group = config.channels.feishu.accounts[accountId('internal')].groups[groupId];
    const existingPrompt = group.systemPrompt;
    if (existingPrompt !== undefined && typeof existingPrompt !== 'string') fail('development_prompt_invalid');
    if (!existingPrompt?.includes(developmentGuidance))
      group.systemPrompt = [existingPrompt, developmentGuidance].filter(Boolean).join('\n\n');
  }
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [groupId, input, output, ...extra] = process.argv.slice(2);
  try {
    if (!groupId || !input || !output || extra.length) fail('expected_group_id_input_and_new_output');
    // One chat ID, or a comma-separated list of every development group.
    const config = configureLarkDevelopment(JSON.parse(await readFile(input, 'utf8')), groupId.includes(',') ? groupId.split(',').map(id => id.trim()) : groupId.trim());
    await writeFile(output, JSON.stringify(config, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  } catch (error) {
    const message = /^(lark_(routing|development)_[a-z_]+)$/.test(error?.message) ? error.message : 'lark_routing_candidate_failed';
    process.stderr.write(message + '\n');
    process.exitCode = 1;
  }
}
