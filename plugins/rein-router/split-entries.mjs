// The plugin entries split from rein-router in #264, derived from the router entry's pre-split fields.
// Shared by the router console publish (catalog-sync.mjs) and scripts/router-split-config.mjs so both
// produce the same entries: a console publish on a host that was not migrated yet keeps participation
// and scheduling exactly as the router ran them.

export const PARTICIPATION_PLUGIN_ID = 'rein-slack-participation';
export const SCHEDULING_PLUGIN_ID = 'rein-slack-scheduling';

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
