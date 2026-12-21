import { resolve } from 'node:path';

/** Enable the configured production router without importing Slack authority or private state. */
export function withProductionDiscordRouter(source, target, root) {
  const entry = source.plugins?.entries?.['rein-router'];
  if (entry?.enabled !== true || entry.config?.enabled !== true ||
      !source.models?.providers?.['rein-magpie'] || entry.config.gateway?.managed?.mode !== 'console') {
    throw new Error('production_discord_router_source_unavailable');
  }
  const result = structuredClone(target);
  const router = structuredClone(entry);
  router.config.channels = ['discord'];
  router.config.adminSenders = [];
  router.config.developmentChannels = [];
  router.hooks = { ...router.hooks, allowConversationAccess: true };
  result.plugins ??= {};
  result.plugins.allow = [...new Set([...(result.plugins.allow ?? []), 'rein-router', 'typesafe'])];
  result.plugins.load ??= {};
  result.plugins.load.paths = [...new Set([...(result.plugins.load.paths ?? []),
    resolve(root, 'plugins/rein-router'), resolve(root, 'vendor/openclaw/extensions/typesafe')])];
  result.plugins.entries ??= {};
  result.plugins.entries['rein-router'] = router;
  if (source.plugins.entries.typesafe) result.plugins.entries.typesafe = structuredClone(source.plugins.entries.typesafe);
  result.models ??= {};
  result.models.providers ??= {};
  result.models.providers['rein-magpie'] = structuredClone(source.models.providers['rein-magpie']);
  result.agents ??= {};
  result.agents.defaults ??= {};
  result.agents.defaults.model = {
    primary: 'rein-magpie/auto',
    fallbacks: (router.config.fallbackRoutes ?? []).map(id => 'rein-magpie/' + id),
  };
  if (source.agents?.defaults?.decisionModel)
    result.agents.defaults.decisionModel = source.agents.defaults.decisionModel;
  return result;
}
