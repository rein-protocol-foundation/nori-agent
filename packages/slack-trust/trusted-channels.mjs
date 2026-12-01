// Validation and host assertions for trusted Slack channel lists. Both owners use them: rein-router
// for `developmentChannels` (the development route) and rein-slack-scheduling for
// `trustedSlackChannels` and `scheduleInPublicChannels` (schedule creation). One parser keeps
// the two plugins from disagreeing about which entries are well formed.

import { assertTrustedSlackBoundaries } from './cron-ingress.mjs';

const ENV_NAME = /^[A-Z][A-Z0-9_]{0,127}$/;
const RESERVED_ENV = /^(?:HOME|USERPROFILE|PATH|SHELL|PWD|OLDPWD|USER|LOGNAME|LANG|TZ|TMP|TEMP|TMPDIR|APPDATA|LOCALAPPDATA|CODEX_HOME|CLAUDE_CONFIG_DIR|GEMINI_CLI_HOME|ENV|BASH_ENV|ZDOTDIR|MAGPIE_ADDR|MAGPIE_NO_ACCOUNTS|MAGPIE_TRUST_PROXY|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|SYSTEMROOT|COMSPEC|PATHEXT)$|^(?:XDG_|NODE_|NPM_|PNPM_|OPENCLAW_|DYLD_|LD_)/;
const credentialName = value => typeof value === 'string' && ENV_NAME.test(value) && !RESERVED_ENV.test(value);
const text = (value, maxLength) => typeof value === 'string' && Boolean(value) && value === value.trim() &&
  value.length <= maxLength && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);

/**
 * Parse one trusted Slack channel list. `invalid(field)` must throw; it receives only a
 * schema-controlled field name, never a configured value.
 * - `allowMain`: the `main` agent may be listed (scheduling); development channels never allow it.
 * - `allowWorkspace`: a `*` channel selects every member channel of the workspace (public scheduling).
 */
export function parseTrustedSlackChannels(input, { field, maxLength, allowMain = false, allowWorkspace = false, invalid }) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > maxLength) invalid(field);
  for (let index = 0; index < input.length; index++) if (!Object.hasOwn(input, index)) invalid(field);
  const allowed = ['accountId', 'workspaceId', 'channelId', 'agentId', 'botTokenEnvVar'];
  return input.map((entry, index) => {
    const at = `${field}[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(entry)) ||
        Object.keys(entry).some(key => !allowed.includes(key))) invalid(at);
    const botTokenEnvVar = entry.botTokenEnvVar ?? 'SLACK_BOT_TOKEN';
    for (const [key, value, max] of [['accountId', entry.accountId, 128], ['workspaceId', entry.workspaceId, 32],
      ['channelId', entry.channelId, 32], ['agentId', entry.agentId, 128], ['botTokenEnvVar', botTokenEnvVar, 128]])
      if (!text(value, max)) invalid(`${at}.${key}`);
    const result = { accountId: entry.accountId, workspaceId: entry.workspaceId, channelId: entry.channelId,
      agentId: entry.agentId, botTokenEnvVar };
    const workspaceSchedule = allowWorkspace && result.channelId === '*';
    if (!/^T[A-Z0-9]{5,31}$/.test(result.workspaceId) || (!workspaceSchedule && !/^[CG][A-Z0-9]{5,31}$/.test(result.channelId)) ||
        !/^[a-z][a-z0-9_-]*$/.test(result.agentId) || (!allowMain && result.agentId === 'main') ||
        !credentialName(result.botTokenEnvVar)) invalid(at);
    return result;
  });
}

/**
 * Normalize the scheduling owner's fields. Without its own list, scheduling uses the development
 * channels (the pre-split default). A `*` channel needs `scheduleInPublicChannels`.
 */
export function parseSlackScheduling(raw, developmentChannels, invalid) {
  const scheduleInPublicChannels = raw?.scheduleInPublicChannels === undefined ? false : raw.scheduleInPublicChannels;
  if (typeof scheduleInPublicChannels !== 'boolean') invalid('scheduleInPublicChannels');
  const trustedSlackChannels = raw?.trustedSlackChannels === undefined ? developmentChannels :
    parseTrustedSlackChannels(raw.trustedSlackChannels, { field: 'trustedSlackChannels', maxLength: 512, allowMain: true,
      allowWorkspace: scheduleInPublicChannels, invalid });
  if (new Set(trustedSlackChannels.map(entry => entry.channelId === '*' ? `${entry.accountId}/*/${entry.agentId}` : `${entry.accountId}/${entry.channelId}`)).size !== trustedSlackChannels.length)
    invalid('trustedSlackChannels');
  return { trustedSlackChannels, scheduleInPublicChannels };
}

const agentOf = (host, id) => host.agents?.entries?.[id] ?? host.agents?.list?.find(agent => agent.id === id);

/**
 * Every agent that can act in a trusted channel must run sandboxed with elevated tools off.
 * `channels` are the listed (non-wildcard) channels whose agents get development or scheduling work.
 */
export function assertTrustedSlackSandboxes(channels, host, code) {
  for (const entry of channels) {
    const agent = agentOf(host, entry.agentId);
    if (!agent || agent.sandbox?.mode !== 'all' || !['ssh', 'docker', 'podman', 'openshell'].includes(agent.sandbox.backend) ||
        agent.tools?.elevated?.enabled !== false)
      throw new Error(`${code}: development agent requires sandbox and elevated disabled`);
  }
}

/** A workspace-wide scheduling scope may delegate development only to a native session sandbox. */
export function assertScheduledDevelopment(trustedSlackChannels, developmentChannels, host, code) {
  for (const scope of trustedSlackChannels.filter(entry => entry.channelId === '*')) {
    const parent = agentOf(host, scope.agentId);
    for (const channel of developmentChannels.filter(entry => entry.accountId === scope.accountId &&
        entry.workspaceId === scope.workspaceId && entry.agentId !== scope.agentId)) {
      const worker = agentOf(host, channel.agentId);
      if (!parent?.subagents?.allowAgents?.includes(channel.agentId) || worker?.tools?.exec?.host !== 'sandbox' ||
          worker?.sandbox?.scope !== 'session' || host.cron?.triggers?.enabled === false)
        throw new Error(`${code}: scheduled development requires native delegated session sandbox execution`);
    }
  }
}

/**
 * Host checks for the whole trusted Slack configuration, run by every plugin that acts on it so a
 * failure refuses that plugin rather than leaving a partial gate: development and listed public
 * scheduling agents are sandboxed, workspace scopes delegate only to session sandboxes, and no
 * public (Discord) binding reaches a trusted agent.
 */
export function assertTrustedSlackRuntime({ developmentChannels, trustedSlackChannels, scheduleInPublicChannels }, host, code) {
  assertTrustedSlackSandboxes(scheduleInPublicChannels
    ? [...developmentChannels, ...trustedSlackChannels.filter(entry => entry.channelId !== '*')] : developmentChannels, host, code);
  assertScheduledDevelopment(trustedSlackChannels, developmentChannels, host, code);
  assertTrustedSlackBoundaries(trustedSlackChannels, host);
}
