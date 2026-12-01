// Package-level coverage for packages/slack-trust: its explicit exports, how each consumer plugin
// resolves it, the read-only trusted Slack configuration resolver and the dispatcher name set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { configuredDevelopmentChannels, enabledDevelopmentChannels, enabledSlackScheduling, publicChannelScheduling, slackSchedulingActive,
  SLACK_DEVELOPMENT_CONFIG_PLUGIN_ID, SLACK_TRUST_CONFIG_PLUGIN_ID } from '../packages/slack-trust/host-config.mjs';
import { parseSlackScheduling, parseTrustedSlackChannels, assertTrustedSlackRuntime } from '../packages/slack-trust/trusted-channels.mjs';
import { DISPATCH_TOOL_NAMES, isDispatchEnvelope } from '../packages/slack-trust/tool-search-dispatch.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../packages/slack-trust/package.json', import.meta.url), 'utf8'));
const channel = (channelId, agentId = 'nori-development') =>
  ({ channelId, agentId, workspaceId: 'T00000001', accountId: 'default', botTokenEnvVar: 'SLACK_BOT_TOKEN' });
// #264: rein-router owns developmentChannels; rein-slack-scheduling owns the scheduling channels.
const host = (development, scheduling) => ({ plugins: { entries: {
  ...(development ? { [SLACK_DEVELOPMENT_CONFIG_PLUGIN_ID]: development } : {}),
  ...(scheduling ? { [SLACK_TRUST_CONFIG_PLUGIN_ID]: scheduling } : {}) } } });
const fail = field => { throw new Error(`invalid ${field}`); };

test('every export and shipped file exists, and the exports are explicit subpaths', () => {
  assert.equal(pkg.name, '@rein-protocol/slack-trust');
  assert.deepEqual(Object.keys(pkg.exports).sort(), ['./cron-ingress', './host-config', './scheduled-development', './slack-development', './slack-queued-turn', './trusted-channels']);
  for (const [subpath, target] of Object.entries(pkg.exports)) {
    assert.ok(!subpath.includes('*') && !target.includes('*'), `${subpath} must be explicit`);
    assert.ok(pkg.files.includes(target.slice(2)), `${target} must ship`);
  }
  for (const file of pkg.files) assert.ok(existsSync(new URL(`../packages/slack-trust/${file}`, import.meta.url)), file);
});

test('each consumer plugin declares and resolves the package to the shared source', { skip: !existsSync(new URL('../plugins/rein-acp/node_modules', import.meta.url)) && 'workspace dependencies are not installed' }, async () => {
  for (const plugin of ['rein-acp', 'rein-partnership', 'rein-router', 'rein-slack-scheduling']) {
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

test('the two owners are rein-router (development) and rein-slack-scheduling (scheduling)', () => {
  assert.equal(SLACK_DEVELOPMENT_CONFIG_PLUGIN_ID, 'rein-router');
  assert.equal(SLACK_TRUST_CONFIG_PLUGIN_ID, 'rein-slack-scheduling');
});

test('development channels are read from the owning entry whether or not it is enabled', () => {
  const channels = [channel('C00000001')];
  assert.equal(configuredDevelopmentChannels(host({ enabled: false, config: { developmentChannels: channels } })), channels);
  assert.equal(configuredDevelopmentChannels(host({ enabled: true, config: {} })), undefined);
  assert.equal(configuredDevelopmentChannels({}), undefined);
  assert.equal(configuredDevelopmentChannels(undefined), undefined);
  assert.equal(configuredDevelopmentChannels({ plugins: { entries: { 'rein-acp': { config: { developmentChannels: channels } } } } }), undefined);
  // The scheduling owner never supplies development channels.
  assert.equal(configuredDevelopmentChannels(host(undefined, { enabled: true, config: { developmentChannels: channels } })), undefined);
});

test('development channels in force need rein-router and its config enabled', () => {
  const channels = [channel('C00000001')];
  assert.equal(enabledDevelopmentChannels(host({ enabled: true, config: { enabled: true, developmentChannels: channels } })), channels);
  assert.deepEqual(enabledDevelopmentChannels(host({ enabled: false, config: { enabled: true, developmentChannels: channels } })), []);
  assert.deepEqual(enabledDevelopmentChannels(host({ enabled: true, config: { enabled: false, developmentChannels: channels } })), []);
  assert.deepEqual(enabledDevelopmentChannels(undefined), []);
});

test('public-channel scheduling needs the scheduling entry, its config and scheduleInPublicChannels all on', () => {
  const developmentChannels = [channel('C00000001')];
  const trustedSlackChannels = [channel('*', 'main')];
  const router = { enabled: true, config: { enabled: true, developmentChannels, routes: {} } };
  const config = { enabled: true, scheduleInPublicChannels: true, trustedSlackChannels, routes: {} };
  assert.deepEqual(publicChannelScheduling(host(router, { enabled: true, config })), { developmentChannels, trustedSlackChannels });
  // Only the two channel lists leave the resolver, never the rest of either owner's configuration.
  assert.ok(!('routes' in publicChannelScheduling(host(router, { enabled: true, config }))));
  assert.equal(publicChannelScheduling(host(router, { enabled: false, config })), undefined);
  assert.equal(publicChannelScheduling(host(router, { enabled: true, config: { ...config, enabled: false } })), undefined);
  assert.equal(publicChannelScheduling(host(router, { enabled: true, config: { ...config, scheduleInPublicChannels: 'true' } })), undefined);
  assert.equal(publicChannelScheduling(host(router, { enabled: true, config: { ...config, scheduleInPublicChannels: undefined } })), undefined);
  assert.equal(publicChannelScheduling(host(router)), undefined);
  assert.equal(publicChannelScheduling({}), undefined);
  // Development channels follow their own owner: a disabled router contributes none.
  assert.deepEqual(publicChannelScheduling(host({ ...router, enabled: false }, { enabled: true, config })),
    { developmentChannels: [], trustedSlackChannels });
  // Scheduling fields left in the router entry (deprecated) are never read.
  assert.equal(publicChannelScheduling(host({ enabled: true, config: { enabled: true, scheduleInPublicChannels: true, trustedSlackChannels } })), undefined);
  assert.deepEqual(publicChannelScheduling(host(undefined, { enabled: true, config: { enabled: true, scheduleInPublicChannels: true } })),
    { developmentChannels: [], trustedSlackChannels: [] });
});

test('enabled scheduling exposes only the two scheduling fields of an enabled owner', () => {
  const trustedSlackChannels = [channel('*', 'main')];
  assert.deepEqual(enabledSlackScheduling(host(undefined, { enabled: true, config: { enabled: true, scheduleInPublicChannels: true, trustedSlackChannels, extra: 1 } })),
    { trustedSlackChannels, scheduleInPublicChannels: true });
  assert.equal(enabledSlackScheduling(host(undefined, { enabled: false, config: { enabled: true } })), undefined);
  assert.equal(enabledSlackScheduling(host(undefined, { enabled: true, config: { enabled: false } })), undefined);
  assert.equal(enabledSlackScheduling(host({ enabled: true, config: { enabled: true, trustedSlackChannels } })), undefined);
});

test('scheduling is active only when the plugin will load: enabled, allowed, not denied and on a load path', () => {
  const path = '/srv/nori/plugins/rein-slack-scheduling';
  const active = { plugins: { allow: ['rein-router', SLACK_TRUST_CONFIG_PLUGIN_ID], load: { paths: ['/srv/nori/plugins/rein-router', path] },
    entries: { [SLACK_TRUST_CONFIG_PLUGIN_ID]: { enabled: true, config: { enabled: true } } } } };
  const present = candidate => candidate === `${path}/openclaw.plugin.json`;
  assert.equal(slackSchedulingActive(active, present), true);
  assert.equal(slackSchedulingActive(active, () => false), false, 'no manifest on the load path');
  const variants = [
    host => { host.plugins.enabled = false; },
    host => { host.plugins.entries[SLACK_TRUST_CONFIG_PLUGIN_ID].enabled = false; },
    host => { host.plugins.entries[SLACK_TRUST_CONFIG_PLUGIN_ID].config.enabled = false; },
    host => { host.plugins.allow = ['rein-router']; },
    host => { host.plugins.deny = [SLACK_TRUST_CONFIG_PLUGIN_ID]; },
    host => { host.plugins.load.paths = ['/srv/nori/plugins/rein-router']; },
    host => { delete host.plugins.entries[SLACK_TRUST_CONFIG_PLUGIN_ID]; },
  ];
  for (const mutate of variants) { const host = structuredClone(active); mutate(host); assert.equal(slackSchedulingActive(host, present), false, String(mutate)); }
  const noAllow = structuredClone(active); delete noAllow.plugins.allow;
  assert.equal(slackSchedulingActive(noAllow, present), true, 'an absent allow list admits every configured plugin');
  assert.equal(slackSchedulingActive({ plugins: { ...active.plugins, load: { paths: [`${path}/`] } } }, candidate => candidate === `${path}/openclaw.plugin.json`), true);
  assert.equal(slackSchedulingActive(undefined), false);
});

test('one parser validates development and scheduling channel lists', () => {
  const dev = parseTrustedSlackChannels([{ ...channel('C00000001'), botTokenEnvVar: undefined }], { field: 'developmentChannels', maxLength: 16, invalid: fail });
  assert.equal(dev[0].botTokenEnvVar, 'SLACK_BOT_TOKEN');
  assert.throws(() => parseTrustedSlackChannels([channel('C00000001', 'main')], { field: 'developmentChannels', maxLength: 16, invalid: fail }), /developmentChannels\[0\]/);
  assert.throws(() => parseTrustedSlackChannels([channel('*')], { field: 'developmentChannels', maxLength: 16, invalid: fail }));
  assert.throws(() => parseTrustedSlackChannels([{ ...channel('C00000001'), botTokenEnvVar: 'PATH' }], { field: 'x', maxLength: 16, invalid: fail }));
  assert.throws(() => parseTrustedSlackChannels([{ ...channel('C00000001'), extra: 1 }], { field: 'x', maxLength: 16, invalid: fail }));
  // Scheduling: defaults to the development channels; `*` needs scheduleInPublicChannels; no duplicates.
  assert.deepEqual(parseSlackScheduling(undefined, dev, fail), { trustedSlackChannels: dev, scheduleInPublicChannels: false });
  assert.throws(() => parseSlackScheduling({ trustedSlackChannels: [channel('*', 'main')] }, dev, fail));
  assert.equal(parseSlackScheduling({ scheduleInPublicChannels: true, trustedSlackChannels: [channel('*', 'main')] }, dev, fail).trustedSlackChannels[0].channelId, '*');
  assert.throws(() => parseSlackScheduling({ scheduleInPublicChannels: 'yes' }, dev, fail));
  assert.throws(() => parseSlackScheduling({ trustedSlackChannels: [channel('C00000002', 'main'), channel('C00000002', 'other')] }, dev, fail));
});

test('the trusted Slack runtime assertion carries the caller code', () => {
  const dev = [channel('C00000001')];
  assert.throws(() => assertTrustedSlackRuntime({ developmentChannels: dev, trustedSlackChannels: dev, scheduleInPublicChannels: false }, {}, 'rein_x_runtime_invalid'),
    /^Error: rein_x_runtime_invalid: development agent requires sandbox/);
  const sandboxed = { agents: { list: [{ id: 'nori-development', sandbox: { mode: 'all', backend: 'ssh' }, tools: { elevated: { enabled: false } } }] } };
  assert.doesNotThrow(() => assertTrustedSlackRuntime({ developmentChannels: dev, trustedSlackChannels: dev, scheduleInPublicChannels: false }, sandboxed, 'c'));
  // A workspace scope delegating to the development agent needs a native session sandbox.
  const scope = [channel('*', 'main')];
  assert.throws(() => assertTrustedSlackRuntime({ developmentChannels: dev, trustedSlackChannels: scope, scheduleInPublicChannels: true }, sandboxed, 'c'),
    /c: scheduled development requires native delegated session sandbox execution/);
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
