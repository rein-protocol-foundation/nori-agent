// Host configuration for the rein-router split (#264): Slack participation and Slack scheduling are
// their own plugins. This module adds their plugin entries and migrates a config that was never
// migrated. Since #354 the router no longer accepts the moved fields, so the migration also removes
// them from the rein-router entry after copying them; nothing else in that entry changes.
//
//   node scripts/router-split-config.mjs <openclaw.json> <repository root> > migrated.json
//
// Reads the given config and prints the migrated config. It never writes a file; the operator
// reviews the diff and installs it under the updater lock.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

import { MOVED_ROUTER_FIELDS, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID, splitEntries, splitEntry } from '../plugins/rein-router/split-entries.mjs';

export { MOVED_ROUTER_FIELDS, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID, splitEntries };
export const ROUTER_PLUGIN_ID = 'rein-router';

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
  plugins.entries[id] = splitEntry(structuredClone(entryConfig));
  return config;
}

/**
 * Migrate a host config. Adds the new allow ids, load paths and entries, then removes the moved fields
 * from the rein-router entry (#354); everything else in that entry is unchanged. Idempotent: a second
 * run returns an equal config. A pre-existing new entry that differs from the derived one is refused
 * rather than overwritten.
 */
export function migrateRouterSplit(host, root) {
  const out = structuredClone(host);
  const router = host?.plugins?.entries?.[ROUTER_PLUGIN_ID];
  if (!router) throw new Error('router_split_no_router_entry');
  // OpenClaw resolves a per-plugin `llm` policy by plugin id; copying it silently would change who it
  // limits. Refuse so the operator decides (the live entry has none).
  if (Object.hasOwn(router, 'llm')) throw new Error('router_split_llm_policy_unhandled');
  const routerPath = (host.plugins.load?.paths ?? []).find(path => path.replace(/\/+$/, '').endsWith(`/${ROUTER_PLUGIN_ID}`));
  const pluginRoot = routerPath ? resolve(routerPath, '..') : join(root, 'plugins');
  // A router entry without any moved field was already migrated (#354): its existing split entries stand.
  const unmigrated = MOVED_ROUTER_FIELDS.some(field => Object.hasOwn(router.config ?? {}, field));
  const derived = splitEntries(router);
  const disabledEntries = new Set();
  // A disabled router derives no scheduling entry, but its workspace scope must not be dropped with the
  // moved fields: keep it in a disabled scheduling entry, which the router's fallbacks still read (#354).
  if (unmigrated && !derived[SCHEDULING_PLUGIN_ID] &&
      ['trustedSlackChannels', 'scheduleInPublicChannels'].some(field => Object.hasOwn(router.config, field))) {
    derived[SCHEDULING_PLUGIN_ID] = { enabled: true,
      ...(router.config.trustedSlackChannels !== undefined ? { trustedSlackChannels: structuredClone(router.config.trustedSlackChannels) } : {}),
      ...(router.config.scheduleInPublicChannels !== undefined ? { scheduleInPublicChannels: router.config.scheduleInPublicChannels } : {}) };
    disabledEntries.add(SCHEDULING_PLUGIN_ID);
  }
  // A partly migrated host (some split entries present, the router still carrying moved fields) is refused:
  // re-creating a deleted entry would turn a feature back on, and skipping it would drop that scope.
  if (unmigrated) {
    const present = [PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID].filter(id => host.plugins.entries?.[id]);
    if (present.length && (present.length !== Object.keys(derived).length || present.some(id => !derived[id])))
      throw new Error('router_split_partial');
  }
  for (const [id, entryConfig] of Object.entries(derived)) {
    const existing = host.plugins.entries[id];
    if (existing && !unmigrated) continue;
    const wanted = { ...splitEntry(entryConfig), ...(disabledEntries.has(id) ? { enabled: false } : {}) };
    if (existing && !isDeepStrictEqual(existing, wanted)) throw new Error(`router_split_entry_conflict: ${id}`);
    addSplitPlugin(out, id, join(pluginRoot, id), entryConfig);
    if (disabledEntries.has(id)) out.plugins.entries[id].enabled = false;
  }
  if (!isDeepStrictEqual(out.plugins.entries[ROUTER_PLUGIN_ID], router)) throw new Error('router_split_router_changed');
  if (unmigrated) {
    const moved = { ...router, config: { ...router.config } };
    for (const field of MOVED_ROUTER_FIELDS) delete moved.config[field];
    out.plugins.entries[ROUTER_PLUGIN_ID] = moved;
  }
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
