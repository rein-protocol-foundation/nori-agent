// The one read-only source for trusted Slack configuration that a plugin needs from outside its own
// entry. Two plugin entries own it:
// - `rein-router` owns `developmentChannels`: the private channels whose verified members get the
//   development route. The router console writes them with the rest of the routing config.
// - `rein-slack-scheduling` owns `trustedSlackChannels` and `scheduleInPublicChannels`: where
//   verified members may create schedules.
// Plugins never read those entries themselves; when ownership moves again, only this module changes.
// Selecting a channel grants nothing: every caller still runs the live Slack membership check.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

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
 * Whether rein-slack-scheduling will actually load and gate schedule creation: plugins are on, its
 * entry and config are enabled, the allow list (when present) names it, the deny list does not, and a
 * configured load path for it holds a plugin manifest. rein-router keeps its default-deny fallback gate
 * whenever this is false, so no configuration is more open than before the split (#264).
 * @returns {boolean}
 */
export function slackSchedulingActive(host, exists = existsSync) {
  const plugins = host?.plugins;
  if (plugins?.enabled === false || !enabledConfigOf(host, SLACK_TRUST_CONFIG_PLUGIN_ID)) return false;
  if (Array.isArray(plugins.allow) && !plugins.allow.includes(SLACK_TRUST_CONFIG_PLUGIN_ID)) return false;
  if (Array.isArray(plugins.deny) && plugins.deny.includes(SLACK_TRUST_CONFIG_PLUGIN_ID)) return false;
  const paths = Array.isArray(plugins.load?.paths) ? plugins.load.paths : [];
  return paths.some(path => typeof path === 'string' && path.replace(/\/+$/, '').split('/').at(-1) === SLACK_TRUST_CONFIG_PLUGIN_ID &&
    exists(join(path, 'openclaw.plugin.json')));
}
