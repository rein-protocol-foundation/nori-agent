// The one read-only source for rein-router configuration that another plugin needs from outside its
// own entry. Plugins never read the rein-router entry themselves; when ownership moves, only this
// module changes. Trusted Slack development channels have their own resolver in
// `@rein-protocol/slack-trust/host-config`.

/** Plugin entry that owns model routing and the router console's Jev decision setting. */
export const ROUTER_CONFIG_PLUGIN_ID = 'rein-router';

/**
 * Whether separately billed Jev decisions are allowed. The router console writes this as
 * `decision.allowPaidJev` from its "dynamic" switch, so one switch governs every paid Jev caller:
 * routing decisions and Slack participation decisions. True only while rein-router and its config are
 * enabled and the flag is exactly true.
 * @returns {boolean}
 */
export function routerAllowsPaidJev(host) {
  const entry = host?.plugins?.entries?.[ROUTER_CONFIG_PLUGIN_ID];
  return entry?.enabled === true && entry.config?.enabled === true && entry.config.decision?.allowPaidJev === true;
}

/** Plugin entry that owns the Slack participation policy (split from rein-router in #264). */
export const PARTICIPATION_CONFIG_PLUGIN_ID = 'rein-slack-participation';

/**
 * The participation owner's enabled policy scopes, whether or not its entry is enabled. rein-router keeps
 * passive turns silent in these channels while the participation gate does not run, so a policy that
 * relies on native `requireMention: false` never answers every message. Unvalidated operator input.
 * @returns {unknown[]}
 */
export function configuredParticipationScopes(host) {
  const policy = host?.plugins?.entries?.[PARTICIPATION_CONFIG_PLUGIN_ID]?.config?.policy;
  return policy?.enabled === true && Array.isArray(policy.channels) ? policy.channels : [];
}
