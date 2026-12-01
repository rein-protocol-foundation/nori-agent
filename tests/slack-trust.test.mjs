// Package-level coverage for packages/slack-trust: its explicit exports, how each consumer plugin
// resolves it, the read-only trusted Slack configuration resolver and the dispatcher name set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { configuredDevelopmentChannels, publicChannelScheduling, SLACK_TRUST_CONFIG_PLUGIN_ID } from '../packages/slack-trust/host-config.mjs';
import { DISPATCH_TOOL_NAMES, isDispatchEnvelope } from '../packages/slack-trust/tool-search-dispatch.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../packages/slack-trust/package.json', import.meta.url), 'utf8'));
const channel = (channelId, agentId = 'nori-development') =>
  ({ channelId, agentId, workspaceId: 'T00000001', accountId: 'default', botTokenEnvVar: 'SLACK_BOT_TOKEN' });
const host = entry => ({ plugins: { entries: { [SLACK_TRUST_CONFIG_PLUGIN_ID]: entry } } });

test('every export and shipped file exists, and the exports are explicit subpaths', () => {
  assert.equal(pkg.name, '@rein-protocol/slack-trust');
  assert.deepEqual(Object.keys(pkg.exports).sort(), ['./cron-ingress', './host-config', './scheduled-development', './slack-development', './slack-queued-turn']);
  for (const [subpath, target] of Object.entries(pkg.exports)) {
    assert.ok(!subpath.includes('*') && !target.includes('*'), `${subpath} must be explicit`);
    assert.ok(pkg.files.includes(target.slice(2)), `${target} must ship`);
  }
  for (const file of pkg.files) assert.ok(existsSync(new URL(`../packages/slack-trust/${file}`, import.meta.url)), file);
});

test('each consumer plugin declares and resolves the package to the shared source', { skip: !existsSync(new URL('../plugins/rein-acp/node_modules', import.meta.url)) && 'workspace dependencies are not installed' }, async () => {
  for (const plugin of ['rein-acp', 'rein-partnership', 'rein-router']) {
    const manifest = JSON.parse(readFileSync(new URL(`../plugins/${plugin}/package.json`, import.meta.url), 'utf8'));
    assert.equal(manifest.dependencies['@rein-protocol/slack-trust'], 'workspace:*', plugin);
    const require = createRequire(new URL(`../plugins/${plugin}/package.json`, import.meta.url));
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      const resolved = realpathSync(require.resolve(`@rein-protocol/slack-trust/${subpath.slice(2)}`));
      assert.equal(resolved, realpathSync(`${root}packages/slack-trust/${target.slice(2)}`), `${plugin} ${subpath}`);
    }
  }
  // Non-exported internals stay private.
  const require = createRequire(new URL('../plugins/rein-acp/package.json', import.meta.url));
  assert.throws(() => require.resolve('@rein-protocol/slack-trust/tool-search-dispatch'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
});

test('development channels are read from the owning entry whether or not it is enabled', () => {
  const channels = [channel('C00000001')];
  assert.equal(configuredDevelopmentChannels(host({ enabled: false, config: { developmentChannels: channels } })), channels);
  assert.equal(configuredDevelopmentChannels(host({ enabled: true, config: {} })), undefined);
  assert.equal(configuredDevelopmentChannels({}), undefined);
  assert.equal(configuredDevelopmentChannels(undefined), undefined);
  assert.equal(configuredDevelopmentChannels({ plugins: { entries: { 'rein-acp': { config: { developmentChannels: channels } } } } }), undefined);
});

test('public-channel scheduling needs the entry, its config and scheduleInPublicChannels all on', () => {
  const developmentChannels = [channel('C00000001')];
  const trustedSlackChannels = [channel('*', 'main')];
  const config = { enabled: true, scheduleInPublicChannels: true, developmentChannels, trustedSlackChannels, routes: {} };
  assert.deepEqual(publicChannelScheduling(host({ enabled: true, config })), { developmentChannels, trustedSlackChannels });
  // Only the two channel lists leave the resolver, never the rest of the owner's configuration.
  assert.ok(!('routes' in publicChannelScheduling(host({ enabled: true, config }))));
  assert.equal(publicChannelScheduling(host({ enabled: false, config })), undefined);
  assert.equal(publicChannelScheduling(host({ enabled: true, config: { ...config, enabled: false } })), undefined);
  assert.equal(publicChannelScheduling(host({ enabled: true, config: { ...config, scheduleInPublicChannels: 'true' } })), undefined);
  assert.equal(publicChannelScheduling(host({ enabled: true, config: { ...config, scheduleInPublicChannels: undefined } })), undefined);
  assert.equal(publicChannelScheduling({}), undefined);
  assert.deepEqual(publicChannelScheduling(host({ enabled: true, config: { enabled: true, scheduleInPublicChannels: true } })),
    { developmentChannels: [], trustedSlackChannels: [] });
});

test('every copy of the Tool Search dispatcher name set agrees with the package', () => {
  const copies = [];
  const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.name === 'node_modules' || entry.name.startsWith('.') ? []
      : entry.isDirectory() ? walk(`${dir}/${entry.name}`)
      : /\.(?:mjs|ts)$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
  for (const file of [...walk(`${root}plugins`), ...walk(`${root}packages`)]) {
    for (const match of readFileSync(file, 'utf8').matchAll(/DISPATCH_TOOL_NAMES(?::[^=]+)?\s*=\s*new Set\(\[([^\]]*)\]\)/g))
      copies.push({ file: file.slice(root.length), names: [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]).sort() });
  }
  assert.ok(copies.length >= 7, `expected the known copies, found ${copies.map(c => c.file).join(', ')}`);
  for (const copy of copies) assert.deepEqual(copy.names, [...DISPATCH_TOOL_NAMES].sort(), copy.file);
  assert.equal(isDispatchEnvelope({ toolName: 'dispatch_action' }), true);
  assert.equal(isDispatchEnvelope({ toolName: 'cron' }), false);
  assert.equal(isDispatchEnvelope(undefined), false);
});
