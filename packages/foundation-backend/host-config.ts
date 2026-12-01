// The one read-only source for the Foundation backend configuration that a plugin needs from outside
// its own entry. The `foundationDb` block and the per-agent backend profiles are operator
// configuration of the `rein-operations` plugin entry. Other plugins never read that entry
// themselves; they resolve it here and then parse it with `parseBackendConfig` or
// `resolveBackendRuntimeConfig`, which refuse anything malformed.

/** Plugin entry that owns the Foundation backend configuration. */
export const FOUNDATION_BACKEND_CONFIG_PLUGIN_ID = 'rein-operations';

export interface FoundationBackendPluginEntry {
  enabled?: boolean;
  config?: Record<string, any>;
  [key: string]: unknown;
}

/** The owning plugin entry as configured, enabled or not. Callers check `enabled` themselves. */
export function foundationBackendPluginEntry(host: any): FoundationBackendPluginEntry | undefined {
  return host?.plugins?.entries?.[FOUNDATION_BACKEND_CONFIG_PLUGIN_ID];
}

/** The owning plugin's config when its entry is explicitly enabled, otherwise undefined. */
export function enabledFoundationBackendConfig(host: any): Record<string, any> | undefined {
  const entry = foundationBackendPluginEntry(host);
  return entry?.enabled === true ? entry.config : undefined;
}
