// Host configuration for the rein-router split (#264): Slack participation and Slack scheduling are
// their own plugins. This module adds their plugin entries and migrates a live config. It never
// removes or rewrites the rein-router entry: the moved router fields stay in place, deprecated and
// ignored by the new release, so the previous release keeps working against the migrated config.
//
//   node scripts/router-split-config.mjs <openclaw.json> <repository root> > migrated.json
//
// Reads the given config and prints the migrated config. It never writes a file; the operator
// reviews the diff and installs it under the updater lock.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

export const ROUTER_PLUGIN_ID = 'rein-router';
export const PARTICIPATION_PLUGIN_ID = 'rein-slack-participation';
export const SCHEDULING_PLUGIN_ID = 'rein-slack-scheduling';

/**
 * Add one split plugin: allow it, load it right after rein-router (same-priority hooks of the
 * plugins keep their pre-split relative order, which follows load order), and set its entry.
 * Every split plugin registers conversation hooks, so its entry grants conversation access.
 */
export function addSplitPlugin(config, id, pluginPath, entryConfig) {
  config.plugins ??= {};
  const plugins = config.plugins;
  // Keep the order rein-router, rein-slack-participation, rein-slack-scheduling.
  const order = [ROUTER_PLUGIN_ID, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID];
  const anchors = order.slice(0, Math.max(0, order.indexOf(id)));
  if (plugins.allow !== undefined && !plugins.allow.includes(id)) {
    const at = Math.max(-1, ...plugins.allow.map((allowed, index) => anchors.includes(allowed) ? index : -1));
    plugins.allow.splice(at < 0 ? plugins.allow.length : at + 1, 0, id);
  }
  plugins.load ??= {};
  const paths = plugins.load.paths ??= [];
  if (!paths.includes(pluginPath)) {
    const last = Math.max(-1, ...paths.map((path, index) =>
      anchors.some(anchor => path.replace(/\/+$/, '').endsWith(`/${anchor}`)) ? index : -1));
    paths.splice(last < 0 ? paths.length : last + 1, 0, pluginPath);
  }
  plugins.entries ??= {};
  plugins.entries[id] = { enabled: true, hooks: { allowConversationAccess: true }, config: structuredClone(entryConfig) };
  return config;
}

/** The two new entries' configuration derived from the rein-router entry's pre-split fields. */
export function splitEntries(router) {
  const config = router?.config ?? {};
  const entries = {};
  if (config.participation !== undefined)
    entries[PARTICIPATION_PLUGIN_ID] = { policy: config.participation,
      ...(config.participationPolicySource !== undefined ? { policySource: config.participationPolicySource } : {}) };
  // Before the split the scheduling hooks were always on with an enabled router.
  if (router?.enabled === true && config.enabled === true)
    entries[SCHEDULING_PLUGIN_ID] = { enabled: true,
      ...(config.trustedSlackChannels !== undefined ? { trustedSlackChannels: config.trustedSlackChannels } : {}),
      ...(config.scheduleInPublicChannels !== undefined ? { scheduleInPublicChannels: config.scheduleInPublicChannels } : {}) };
  return entries;
}

/**
 * Migrate a host config. Adds only the new allow ids, load paths and entries; the rein-router entry
 * is left byte-for-byte equal. Idempotent: a second run returns an equal config. A pre-existing new
 * entry that differs from the derived one is refused rather than overwritten.
 */
export function migrateRouterSplit(host, root) {
  const out = structuredClone(host);
  const router = host?.plugins?.entries?.[ROUTER_PLUGIN_ID];
  if (!router) throw new Error('router_split_no_router_entry');
  const routerPath = (host.plugins.load?.paths ?? []).find(path => path.replace(/\/+$/, '').endsWith(`/${ROUTER_PLUGIN_ID}`));
  const pluginRoot = routerPath ? resolve(routerPath, '..') : join(root, 'plugins');
  for (const [id, entryConfig] of Object.entries(splitEntries(router))) {
    const existing = host.plugins.entries[id];
    const wanted = { enabled: true, hooks: { allowConversationAccess: true }, config: entryConfig };
    if (existing && !isDeepStrictEqual(existing, wanted)) throw new Error(`router_split_entry_conflict: ${id}`);
    addSplitPlugin(out, id, join(pluginRoot, id), entryConfig);
  }
  if (!isDeepStrictEqual(out.plugins.entries[ROUTER_PLUGIN_ID], router)) throw new Error('router_split_router_changed');
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [configPath, root] = process.argv.slice(2);
  if (!configPath || !root) {
    console.error('Usage: node scripts/router-split-config.mjs <openclaw.json> <repository root>');
    process.exit(2);
  }
  process.stdout.write(JSON.stringify(migrateRouterSplit(JSON.parse(readFileSync(configPath, 'utf8')), resolve(root)), null, 2) + '\n');
}
