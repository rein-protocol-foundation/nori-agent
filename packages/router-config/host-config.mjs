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
