// The one read-only source for trusted Slack configuration that a plugin needs from outside its own
// entry. The channels are operator configuration of the `rein-router` plugin entry today
// (`developmentChannels`, `trustedSlackChannels`, `scheduleInPublicChannels`). Plugins never read
// that entry themselves; when the configuration moves to its own plugin, only this module changes.
// Selecting a channel grants nothing: every caller still runs the live Slack membership check.

/** Plugin entry that owns the trusted Slack channel configuration. */
export const SLACK_TRUST_CONFIG_PLUGIN_ID = 'rein-router';

/**
 * @typedef {object} TrustedSlackChannel
 * @property {string} channelId Native Slack channel ID, or '*' for a workspace-wide scheduling scope.
 * @property {string} workspaceId Slack team ID.
 * @property {string} accountId OpenClaw Slack account ID.
 * @property {string} agentId Agent the channel is approved for.
 * @property {string} botTokenEnvVar Environment variable naming the bot token used for membership checks.
 */

const entryOf = host => host?.plugins?.entries?.[SLACK_TRUST_CONFIG_PLUGIN_ID];

/**
 * Configured development channels, whether or not their owning plugin is enabled. Used to refuse a
 * configuration in which another plugin's controller agent doubles as the sandboxed development agent.
 * @returns {TrustedSlackChannel[] | undefined}
 */
export function configuredDevelopmentChannels(host) {
  return entryOf(host)?.config?.developmentChannels;
}

/**
 * Trusted channels for creating schedules from public Slack channels. Defined only when the owning
 * plugin and its config are enabled and `scheduleInPublicChannels` is exactly true.
 * @returns {{ developmentChannels: TrustedSlackChannel[], trustedSlackChannels: TrustedSlackChannel[] } | undefined}
 */
export function publicChannelScheduling(host) {
  const entry = entryOf(host);
  if (!(entry?.enabled && entry.config?.enabled && entry.config.scheduleInPublicChannels === true)) return undefined;
  return { developmentChannels: entry.config.developmentChannels ?? [], trustedSlackChannels: entry.config.trustedSlackChannels ?? [] };
}
