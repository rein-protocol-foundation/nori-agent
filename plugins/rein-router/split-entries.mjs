// The plugin entries split from rein-router in #264, derived from a router entry's pre-split fields.
// Used by scripts/router-split-config.mjs to migrate a host that was never migrated. Since #354 the
// router no longer accepts those fields, so the console publish and the generated fragment only ever see
// a migrated router: for them this yields the scheduling default alone.

export const PARTICIPATION_PLUGIN_ID = 'rein-slack-participation';
export const SCHEDULING_PLUGIN_ID = 'rein-slack-scheduling';
/** Router fields that moved to the split plugins (#264) and are no longer accepted by the router (#354). */
export const MOVED_ROUTER_FIELDS = ['participation', 'participationPolicySource', 'trustedSlackChannels', 'scheduleInPublicChannels'];

/** `{ [pluginId]: entryConfig }` for the split plugins, from a rein-router plugin entry. */
export function splitEntries(router) {
  const config = router?.config ?? {};
  const entries = {};
  if (config.participation !== undefined)
    entries[PARTICIPATION_PLUGIN_ID] = { policy: structuredClone(config.participation),
      ...(config.participationPolicySource !== undefined ? { policySource: config.participationPolicySource } : {}) };
  // Before the split the scheduling hooks were always on with an enabled router.
  if (router?.enabled === true && config.enabled === true)
    entries[SCHEDULING_PLUGIN_ID] = { enabled: true,
      ...(config.trustedSlackChannels !== undefined ? { trustedSlackChannels: structuredClone(config.trustedSlackChannels) } : {}),
      ...(config.scheduleInPublicChannels !== undefined ? { scheduleInPublicChannels: config.scheduleInPublicChannels } : {}) };
  return entries;
}

/** A split plugin's entry: every split plugin registers conversation hooks. */
export const splitEntry = config => ({ enabled: true, hooks: { allowConversationAccess: true }, config });
