// Package-level coverage for packages/foundation-backend: its explicit exports, how each consumer
// plugin resolves it, and the read-only resolver for the rein-operations backend configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { enabledFoundationBackendConfig, foundationBackendPluginEntry, FOUNDATION_BACKEND_CONFIG_PLUGIN_ID } from '../packages/foundation-backend/host-config.ts';
import { parseBackendConfig, resolveTrustedWorkspace } from '../packages/foundation-backend/backend-config.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../packages/foundation-backend/package.json', import.meta.url), 'utf8'));
const host = entry => ({ plugins: { entries: { [FOUNDATION_BACKEND_CONFIG_PLUGIN_ID]: entry } } });

test('every export and shipped file exists, and the exports are explicit subpaths', () => {
  assert.equal(pkg.name, '@rein-protocol/foundation-backend');
  assert.deepEqual(Object.keys(pkg.exports).sort(), ['./authority', './backend-config', './backend-db-adapter', './backend-runtime',
    './backend-transport', './foundation-db-reader', './foundation-db-writer', './host-config']);
  for (const [subpath, target] of Object.entries(pkg.exports)) {
    assert.ok(!subpath.includes('*') && !target.includes('*'), `${subpath} must be explicit`);
    assert.ok(pkg.files.includes(target.slice(2)), `${target} must ship`);
  }
  for (const file of pkg.files) assert.ok(existsSync(new URL(`../packages/foundation-backend/${file}`, import.meta.url)), file);
  assert.equal(pkg.dependencies, undefined, 'the backend client carries no runtime dependency');
});

test('each consumer plugin declares and resolves the package to the shared source', { skip: !existsSync(new URL('../plugins/rein-operations/node_modules', import.meta.url)) && 'workspace dependencies are not installed' }, () => {
  for (const plugin of ['rein-acp', 'rein-operations', 'rein-router', 'rein-member-introductions']) {
    const manifest = JSON.parse(readFileSync(new URL(`../plugins/${plugin}/package.json`, import.meta.url), 'utf8'));
    assert.equal(manifest.dependencies['@rein-protocol/foundation-backend'], 'workspace:*', plugin);
    const require = createRequire(new URL(`../plugins/${plugin}/package.json`, import.meta.url));
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      const resolved = realpathSync(require.resolve(`@rein-protocol/foundation-backend/${subpath.slice(2)}`));
      // Resolved through the workspace link to the package source, never into a node_modules copy,
      // so Node type stripping and the OpenClaw loader both accept the TypeScript source.
      assert.equal(resolved, realpathSync(`${root}packages/foundation-backend/${target.slice(2)}`), `${plugin} ${subpath}`);
      assert.ok(!resolved.split('/').includes('node_modules'), resolved);
    }
  }
});

test('the plugin entry is returned as configured; the config only when explicitly enabled', () => {
  const config = { foundationDb: { enabled: true }, agentProfiles: { main: {} } };
  const entry = { enabled: true, config };
  assert.equal(foundationBackendPluginEntry(host(entry)), entry);
  assert.equal(enabledFoundationBackendConfig(host(entry)), config);
  const disabled = { enabled: false, config };
  assert.equal(foundationBackendPluginEntry(host(disabled)), disabled);
  assert.equal(enabledFoundationBackendConfig(host(disabled)), undefined);
  assert.equal(enabledFoundationBackendConfig(host({ config })), undefined);
  assert.equal(enabledFoundationBackendConfig(host({ enabled: 'true', config })), undefined);
  assert.equal(foundationBackendPluginEntry({}), undefined);
  assert.equal(foundationBackendPluginEntry(undefined), undefined);
  assert.equal(enabledFoundationBackendConfig({ plugins: { entries: { 'rein-router': entry } } }), undefined);
});

test('the shared config contract is the one rein-operations, rein-router and member introductions parse', () => {
  const error = message => { throw new Error(message); };
  assert.equal(parseBackendConfig({ config: undefined, env: {}, error }), null);
  assert.equal(parseBackendConfig({ config: { enabled: false }, env: {}, error }), null);
  assert.throws(() => parseBackendConfig({ config: { enabled: true, supabaseUrlEnvVar: 'X' }, env: {}, error }), /no longer accepted/);
  assert.equal(typeof resolveTrustedWorkspace, 'function');
});
