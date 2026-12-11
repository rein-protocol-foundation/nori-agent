// Validation and host assertions for trusted Slack channel lists. Both owners use them: rein-router
// for `developmentChannels` (the development route) and rein-slack-scheduling for
// `trustedSlackChannels` and `scheduleInPublicChannels` (schedule creation). One parser keeps
// the two plugins from disagreeing about which entries are well formed.

import { assertTrustedSlackBoundaries } from './cron-ingress.mjs';

import { parseTrustedSlackChannels } from './channel-scope.mjs';
export { parseTrustedSlackChannels } from './channel-scope.mjs';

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
