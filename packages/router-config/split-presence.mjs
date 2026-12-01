// Runtime handshake between rein-router and the plugins split from it (#264). A split plugin announces
// the gates it actually registered; rein-router's fail-closed fallbacks stand down only for what is
// announced. Configuration can say a plugin is enabled while it failed to import or register, or while
// the host blocked its conversation hooks, so the router never trusts configuration for this.
//
// Plugins share one JavaScript realm in the gateway process, so a global registry keyed by a
// registered symbol reaches every plugin generation. Each announcement is withdrawn when its plugin
// generation is disposed (hot reload, shutdown).

const KEY = Symbol.for('rein-protocol.router-split.presence');
const registry = () => (globalThis[KEY] ??= new Map());

/** Announce gates registered by `pluginId`. Returns the withdrawal for the plugin's dispose hook. */
export function announceSplitGates(pluginId, gates) {
  const token = Symbol(pluginId);
  const byPlugin = registry();
  if (!byPlugin.has(pluginId)) byPlugin.set(pluginId, new Map());
  byPlugin.get(pluginId).set(token, Object.freeze({ ...gates }));
  return () => { byPlugin.get(pluginId)?.delete(token); };
}

/** Every live announcement of `pluginId`. */
export function announcedSplitGates(pluginId) {
  return [...(registry().get(pluginId)?.values() ?? [])];
}
