import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discordAccountPolicies, effectiveDiscordDmScopes } from './discord-dm-scopes.mjs';

// Audit the pinned runtime's configuration; this is not a security certification.
// In this pin groupScope supports only per-group/main. dmScope never adds a
// sender to a guild/channel session key (see OpenClaw routing/session-key.ts).
// The replacement adapter was removed from the repository. Reject a profile that
// still asks for it by plugin ID, whether or not the plugin directory exists.
export const WITHDRAWN_DISCORD_PLUGIN_IDS = Object.freeze(['rein-discord']);

export function requestsWithdrawnDiscordPlugin(config) {
  const plugins = config.plugins ?? {};
  const paths = Array.isArray(plugins.load?.paths) ? plugins.load.paths : [];
  return WITHDRAWN_DISCORD_PLUGIN_IDS.some(id =>
    (plugins.entries?.[id] !== undefined && plugins.entries[id]?.enabled !== false) ||
    (Array.isArray(plugins.allow) && plugins.allow.includes(id)) ||
    (plugins.installs?.[id] !== undefined && plugins.installs[id] !== null) ||
    // A load path may name the plugin directory or a file inside it.
    paths.some(path => typeof path === 'string' && path.split(/[\\/]+/).includes(id)));
}

export function inspectDiscordPrivacy(config) {
  const discord = config.channels?.discord;
  const enabled = Boolean(discord) && discord.enabled !== false;
  if (requestsWithdrawnDiscordPlugin(config)) return {
    enabled, routingImplementation: 'withdrawn-adapter', isolatedAdapterConfigured: false,
    groupSessionIncludesSender: false, perUserPersistentMemoryImplemented: false,
    findings: [{ code: 'isolation_adapter_withdrawn', severity: 'critical',
      detail: 'rein-discord was withdrawn and removed from the repository. Restore a reviewed native Discord profile; native guild sessions remain channel-shared. See docs/agent/requirements/discord-isolation-redesign.md.' }],
  };
  const effectiveDmScopes = !enabled ? [] : effectiveDiscordDmScopes(config);
  const dmEnabled = enabled && effectiveDmScopes.length > 0;
  const roomsEnabled = enabled && discordAccountPolicies(discord).some(([,policy]) => policy.groupPolicy !== 'disabled');
  const dmScope = config.session?.dmScope ?? 'main';
  const groupScope = config.session?.groupScope ?? 'per-group';
  const configuredRecall = config.memory?.search?.rememberAcrossConversations;
  // This pin deliberately treats ANY binding override as a multi-user signal,
  // including unrelated platforms. Preserve the actual native default below;
  // report reliance on that heuristic separately from explicit disabling.
  // vendor/openclaw/packages/memory-host-sdk/src/host/config-utils.ts
  const bindingDmOverride = (config.bindings ?? []).some(b => b.session?.dmScope !== undefined);
  const defaultRecall = dmScope === 'main' && !bindingDmOverride;
  // Canonical entries take precedence over the legacy list, as in the pinned
  // memory host. Aggregate conservatively over the roster without printing IDs.
  const roster = config.agents?.entries ? Object.values(config.agents.entries)
    : Array.isArray(config.agents?.list) ? config.agents.list.filter(Boolean) : [];
  const recallPolicies = (roster.length ? roster : [{}]).map(agent => {
    const override = agent?.memory?.search?.rememberAcrossConversations;
    const explicit = override ?? configuredRecall;
    return { override, explicit, enabled: explicit ?? defaultRecall };
  });
  const recall = recallPolicies.some(policy => policy.enabled);
  const findings = [];
  if (roomsEnabled) findings.push({ code: 'guild_session_shared', severity: 'critical',
    detail: 'Guild conversations use a channel/group key without sender ID. Per-user public-channel sessions are not implemented by dmScope.' });
  if (dmEnabled && effectiveDmScopes.includes('main')) findings.push({ code: 'dm_session_shared', severity: 'critical',
    detail: 'An enabled Discord DM route uses a shared main session after applying matching binding overrides and precedence.' });
  if (enabled && config.tools?.fs?.workspaceOnly !== true) findings.push({ code: 'filesystem_unconfined', severity: 'warning',
    detail: 'Filesystem confinement is not explicitly enabled; an available read tool can reach files outside the shared workspace.' });
  if (enabled && config.tools?.sessions?.visibility !== 'self') findings.push({ code: 'session_tool_scope', severity: 'warning',
    detail: 'Session tools, if available, are not restricted to self. Self still means the shared room when room routing is shared.' });
  if (enabled && recall) findings.push({ code: 'private_recall_default', severity: 'warning',
    detail: 'At least one configured agent can recall private transcripts through its effective policy. This is a configured potential, not evidence it ran; default group sessions have separate recall guards.' });
  if (enabled && recallPolicies.some(policy => policy.explicit === undefined && !policy.enabled) && effectiveDmScopes.includes('main')) findings.push({ code: 'private_recall_implicit_policy', severity: 'warning',
    detail: 'Private recall is currently off through the pinned host heuristic, but an effective Discord DM route is shared and recall is not explicitly disabled. Set memory.search.rememberAcrossConversations=false instead of relying on unrelated bindings.' });
  if (enabled && recallPolicies.some(policy => policy.override === true)) {
    findings.push({ code: 'agent_recall_override', severity: 'warning', detail: 'An agent explicitly enables private cross-conversation recall.' });
  }
  return { enabled, dmEnabled, roomsEnabled, dmScope, effectiveDmScopes, groupScope,
    routingImplementation: 'native-or-invalid-profile', isolatedAdapterConfigured: false,
    groupSessionIncludesSender: false, perUserPersistentMemoryImplemented: false,
    safeguards: { filesystemWorkspaceOnly: config.tools?.fs?.workspaceOnly === true,
      sessionToolsSelfOnly: config.tools?.sessions?.visibility === 'self',
      privateRecallExplicitlyDisabled: recallPolicies.every(policy => policy.explicit === false),
      privateRecallEnabledByConfig: recall }, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) throw new Error('Usage: node scripts/discord-privacy.mjs <openclaw-config.json>');
  // Print only the selected policy fields and findings, never credential-bearing config.
  const result = inspectDiscordPrivacy(JSON.parse(readFileSync(path, 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  if (result.findings.some(f => f.severity === 'critical')) process.exitCode = 1;
}
