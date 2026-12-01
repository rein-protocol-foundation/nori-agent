// The one read-only source for trusted Slack configuration that a plugin needs from outside its own
// entry. Two plugin entries own it:
// - `rein-router` owns `developmentChannels`: the private channels whose verified members get the
//   development route. The router console writes them with the rest of the routing config.
// - `rein-slack-scheduling` owns `trustedSlackChannels` and `scheduleInPublicChannels`: where
//   verified members may create schedules.
// Plugins never read those entries themselves; when ownership moves again, only this module changes.
// Selecting a channel grants nothing: every caller still runs the live Slack membership check.

/** Plugin entry that owns `developmentChannels`. */
export const SLACK_DEVELOPMENT_CONFIG_PLUGIN_ID = 'rein-router';
/** Plugin entry that owns the trusted Slack scheduling channels. */
export const SLACK_TRUST_CONFIG_PLUGIN_ID = 'rein-slack-scheduling';

/**
 * @typedef {object} TrustedSlackChannel
 * @property {string} channelId Native Slack channel ID, or '*' for a workspace-wide scheduling scope.
 * @property {string} workspaceId Slack team ID.
 * @property {string} accountId OpenClaw Slack account ID.
 * @property {string} agentId Agent the channel is approved for.
 * @property {string} botTokenEnvVar Environment variable naming the bot token used for membership checks.
 */

const entryOf = (host, id) => host?.plugins?.entries?.[id];
const enabledConfigOf = (host, id) => {
  const entry = entryOf(host, id);
  return entry?.enabled === true && entry.config?.enabled === true ? entry.config : undefined;
};

/**
 * Configured development channels, whether or not their owning plugin is enabled. Used to refuse a
 * configuration in which another plugin's controller agent doubles as the sandboxed development agent.
 * @returns {TrustedSlackChannel[] | undefined}
 */
export function configuredDevelopmentChannels(host) {
  return entryOf(host, SLACK_DEVELOPMENT_CONFIG_PLUGIN_ID)?.config?.developmentChannels;
}

/**
 * Development channels that are in force: their owning plugin and its config are enabled. Unvalidated
 * operator input; callers parse it with `parseTrustedSlackChannels` before use.
 * @returns {TrustedSlackChannel[]}
 */
export function enabledDevelopmentChannels(host) {
  return enabledConfigOf(host, SLACK_DEVELOPMENT_CONFIG_PLUGIN_ID)?.developmentChannels ?? [];
}

/**
 * Trusted channels for creating schedules from public Slack channels. Defined only when the scheduling
 * plugin and its config are enabled and `scheduleInPublicChannels` is exactly true. The development
 * channels are present only while their owner (rein-router) is enabled as well.
 * @returns {{ developmentChannels: TrustedSlackChannel[], trustedSlackChannels: TrustedSlackChannel[] } | undefined}
 */
export function publicChannelScheduling(host) {
  const config = enabledConfigOf(host, SLACK_TRUST_CONFIG_PLUGIN_ID);
  if (config?.scheduleInPublicChannels !== true) return undefined;
  return { developmentChannels: enabledDevelopmentChannels(host), trustedSlackChannels: config.trustedSlackChannels ?? [] };
}

/**
 * The scheduling owner's raw fields while it and its config are enabled, otherwise undefined.
 * Unvalidated operator input; callers parse it with `parseSlackScheduling` before use.
 * @returns {{ trustedSlackChannels?: unknown, scheduleInPublicChannels?: unknown } | undefined}
 */
export function enabledSlackScheduling(host) {
  const config = enabledConfigOf(host, SLACK_TRUST_CONFIG_PLUGIN_ID);
  return config && { trustedSlackChannels: config.trustedSlackChannels, scheduleInPublicChannels: config.scheduleInPublicChannels };
}

/**
 * The scheduling owner's configured `trustedSlackChannels`, whether or not it is enabled (like
 * `configuredDevelopmentChannels`). rein-router uses the workspace (`*`) scopes to keep refusing
 * unverified wildcard turns while the scheduling plugin is not running. Unvalidated operator input.
 * @returns {unknown}
 */
export function configuredSchedulingChannels(host) {
  return entryOf(host, SLACK_TRUST_CONFIG_PLUGIN_ID)?.config?.trustedSlackChannels;
}
