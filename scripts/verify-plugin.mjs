import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { environment, root, upstream, requireSource } from './runtime-env.mjs';
requireSource();

function inspectPlugin(env, pluginId = 'rein-operations') {
  const result = spawnSync('pnpm', ['--silent', 'openclaw', 'plugins', 'inspect', pluginId, '--runtime', '--json'], {
    cwd: upstream, env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout);
  return { report: JSON.parse(result.stdout), stdout: result.stdout };
}

// The default development entry registers the status and synthetic simulation tools. This check
// runs against an isolated, explicit config so it never depends on local runtime state: a developer
// who has enabled the foundationDb block in the gitignored runtime config must not change this result.
const baseTemp = mkdtempSync(join(tmpdir(), 'rein-openclaw-default-tools-'));
try {
  const baseConfigPath = join(baseTemp, 'openclaw.json');
  writeFileSync(baseConfigPath, JSON.stringify({
    plugins: {
      allow: ['rein-operations'],
      load: { paths: [resolve(root, 'plugins/rein-operations')] },
      entries: { 'rein-operations': { enabled: true } },
    },
  }, null, 2));
  const { report } = inspectPlugin({
    ...environment(),
    OPENCLAW_STATE_DIR: baseTemp,
    OPENCLAW_CONFIG_PATH: baseConfigPath,
  });
  assert.equal(report.plugin.id, 'rein-operations');
  assert.equal(report.plugin.imported, true, 'Runtime module was not imported');
  assert.notEqual(report.plugin.status, 'error', report.plugin.error);
  assert.deepEqual(report.tools.flatMap(tool => tool.names), ['rein_status', 'rein_simulate_vote', 'rein_simulate_proposal']);
  assert.equal(report.diagnostics.filter(item => item.level === 'error').length, 0);
  console.log('Verified real OpenClaw loader: rein-operations imported; status and synthetic simulation tools registered; no plugin errors.');
} finally {
  rmSync(baseTemp, { recursive: true, force: true });
}

// The backend-backed slice registers only from explicit configuration, and that block names an
// authenticated backend service by environment variable: the Agent holds no database credential.
// The dummy values below never leave this process; no live call is made.
const BACKEND_URL_ENV = 'REIN_TEST_GOVERNANCE_LOADER_BACKEND_URL';
const CALLER_ENV = 'REIN_TEST_GOVERNANCE_LOADER_CALLER_ID';
const CREDENTIAL_ENV = 'REIN_TEST_GOVERNANCE_LOADER_CREDENTIAL';
const CREDENTIAL = 'loader-test-agent-credential-0000000000000000';
// The proposal confirmation signing key is a server-only secret the write slices need; the loader
// check injects a dummy value so registration can complete without touching a real secret.
const GOVERNANCE_CONFIRM_ENV = 'REIN_TEST_GOVERNANCE_LOADER_CONFIRMATION_KEY';
const GOVERNANCE_CONFIRM_KEY = 'loader-test-proposal-confirmation-key-0001';
const temp = mkdtempSync(join(tmpdir(), 'rein-openclaw-governance-read-tools-'));
try {
  const configPath = join(temp, 'openclaw.json');
  writeFileSync(configPath, JSON.stringify({
    plugins: {
      allow: ['rein-operations'],
      load: { paths: [resolve(root, 'plugins/rein-operations')] },
      entries: {
        'rein-operations': {
          enabled: true,
          config: {
            foundationDb: {
              enabled: true,
              workspaces: [
                {
                  platform: 'slack',
                  workspaceId: 'T0123456ABC',
                  nativeChannelIds: ['C_PROPOSAL', 'C_BOARD'],
                },
              ],
              proposalChannelIds: ['C_PROPOSAL'],
              boardChannelIds: ['C_BOARD'],
              backendApiBaseUrlEnvVar: BACKEND_URL_ENV,
              agentCallerIdEnvVar: CALLER_ENV,
              agentCredentialEnvVar: CREDENTIAL_ENV,
              proposalConfirmationKeyEnvVar: GOVERNANCE_CONFIRM_ENV,
            },
          },
        },
      },
    },
  }, null, 2));
  const governance = inspectPlugin({
    ...environment(),
    OPENCLAW_STATE_DIR: temp,
    OPENCLAW_CONFIG_PATH: configPath,
    [BACKEND_URL_ENV]: 'https://backend.rein.example',
    [CALLER_ENV]: 'rein-agent',
    [CREDENTIAL_ENV]: CREDENTIAL,
    [GOVERNANCE_CONFIRM_ENV]: GOVERNANCE_CONFIRM_KEY,
  });
  assert.equal(governance.report.plugin.imported, true);
  assert.notEqual(governance.report.plugin.status, 'error', governance.report.plugin.error);
  assert.deepEqual(
    governance.report.tools.flatMap(tool => tool.names),
    [
      'rein_resources_search', 'rein_resource_get', 'rein_events_search', 'rein_event_get',
      'rein_member_status', 'rein_funds', 'rein_poll_candidates', 'rein_vote_type_resolve',
      'rein_governance_proposal_submit', 'rein_poll_open', 'rein_poll_vote', 'rein_poll_result',
      'rein_proposal_collect',
      'rein_proposal_comment_suggest', 'rein_revision_approve', 'rein_revision_apply',
      'rein_identity_bind_start', 'rein_identity_bind_status', 'rein_identity_bind_complete',
      'rein_status',
    ],
  );
  assert.equal(governance.report.diagnostics.filter(item => item.level === 'error').length, 0);
  assert.ok(!governance.stdout.includes(CREDENTIAL), 'the Agent credential must never appear in loader output');
  assert.ok(!governance.stdout.includes(GOVERNANCE_CONFIRM_KEY), 'the confirmation key must never appear in loader output');
  console.log('Verified real OpenClaw loader: the configured backend-backed reads, writes, field collection, post-result feedback and identity binding tools registered; simulators and legacy proposal tools hidden; no plugin errors.');
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// M0 shared registration must pass the actual loader/schema, not only a mock API.
const scopedTemp = mkdtempSync(join(tmpdir(), 'rein-openclaw-agent-profiles-'));
try {
  const foundation = (platform, suffix) => ({ enabled: true,
    workspaces: [{ platform, workspaceId: 'FIXTURE_WORKSPACE', nativeChannelIds: ['FIXTURE_ROOM'] }],
    proposalChannelIds: ['FIXTURE_ROOM'], boardChannelIds: ['FIXTURE_ROOM'],
    backendApiBaseUrlEnvVar: BACKEND_URL_ENV, agentCallerIdEnvVar: `${CALLER_ENV}_${suffix}`,
    agentCredentialEnvVar: `${CREDENTIAL_ENV}_${suffix}`, proposalConfirmationKeyEnvVar: GOVERNANCE_CONFIRM_ENV });
  const configPath = join(scopedTemp, 'openclaw.json');
  writeFileSync(configPath, JSON.stringify({ plugins: { allow: ['rein-operations', 'rein-member-introductions'],
    load: { paths: [resolve(root, 'plugins/rein-operations'), resolve(root, 'plugins/rein-member-introductions')] }, entries: {
      'rein-operations': { enabled: true, config: { agentProfiles: {
        main: { platform: 'slack', accountId: 'default', capabilities: 'internal', foundationDb: foundation('slack', 'MAIN') },
        'nori-community': { platform: 'discord', accountId: 'default', capabilities: 'community', foundationDb: foundation('discord', 'COMMUNITY') },
      } } },
      'rein-member-introductions': { enabled: true, config: { enabled: true, agentId: 'nori-community', accountId: 'default',
        guildId: '100000000000000001', introductionsChannelId: '100000000000000002',
        statePath: join(scopedTemp, 'private', 'members.sqlite'), linkedProfiles: ['main', 'nori-community'] } },
    } } }, null, 2));
  const scoped = inspectPlugin({ ...environment(), OPENCLAW_STATE_DIR: scopedTemp,
    OPENCLAW_CONFIG_PATH: configPath, [BACKEND_URL_ENV]: 'https://backend.rein.example',
    [`${CALLER_ENV}_MAIN`]: 'fixture-internal', [`${CALLER_ENV}_COMMUNITY`]: 'fixture-community',
    [`${CREDENTIAL_ENV}_MAIN`]: `${CREDENTIAL}-main`, [`${CREDENTIAL_ENV}_COMMUNITY`]: `${CREDENTIAL}-community`,
    [GOVERNANCE_CONFIRM_ENV]: GOVERNANCE_CONFIRM_KEY });
  assert.equal(scoped.report.plugin.imported, true);
  assert.notEqual(scoped.report.plugin.status, 'error', scoped.report.plugin.error);
  const names = scoped.report.tools.flatMap(tool => tool.names);
  assert.equal(new Set(names).size, names.length, 'each tool has one registration owner');
  assert.equal(names.length, 20);
  assert.equal(scoped.report.diagnostics.filter(item => item.level === 'error').length, 0);
  assert.ok(!scoped.stdout.includes(CREDENTIAL));
  assert.ok(!scoped.stdout.includes(GOVERNANCE_CONFIRM_KEY));
  const linked = inspectPlugin({ ...environment(), OPENCLAW_STATE_DIR: scopedTemp,
    OPENCLAW_CONFIG_PATH: configPath, [BACKEND_URL_ENV]: 'https://backend.rein.example',
    [`${CALLER_ENV}_MAIN`]: 'fixture-internal', [`${CALLER_ENV}_COMMUNITY`]: 'fixture-community',
    [`${CREDENTIAL_ENV}_MAIN`]: `${CREDENTIAL}-main`, [`${CREDENTIAL_ENV}_COMMUNITY`]: `${CREDENTIAL}-community`,
    [GOVERNANCE_CONFIRM_ENV]: GOVERNANCE_CONFIRM_KEY }, 'rein-member-introductions');
  assert.equal(linked.report.plugin.imported, true);
  assert.notEqual(linked.report.plugin.status, 'error', linked.report.plugin.error);
  assert.deepEqual(linked.report.tools.flatMap(tool => tool.names), ['rein_my_introduction']);
  // Usage rules live in the tool contract; the plugin needs no prompt hook or hook permission.
  assert.deepEqual(linked.report.typedHooks, []);
  assert.equal(linked.report.diagnostics.filter(item => item.level === 'error').length, 0);
  assert.ok(!linked.stdout.includes(CREDENTIAL));
  console.log('Verified native linked introduction registration using separate Discord and Slack backend profiles.');
  console.log('Verified real OpenClaw loader: scoped backend profiles register once without credentials in output.');
} finally { rmSync(scopedTemp, { recursive: true, force: true }); }

// Optional introduction recall registers through the pinned public plugin loader.
const introductionTemp = mkdtempSync(join(tmpdir(), 'rein-member-introductions-loader-'));
try {
  for (const enabled of [false, true]) {
    const configPath = join(introductionTemp, `config-${enabled}.json`);
    writeFileSync(configPath, JSON.stringify({ plugins: { allow: ['rein-member-introductions'],
      load: { paths: [resolve(root, 'plugins/rein-member-introductions')] }, entries: {
        'rein-member-introductions': { enabled: true, config: { enabled, agentId: 'nori-community',
          accountId: 'default', guildId: '100000000000000001', introductionsChannelId: '100000000000000002',
          statePath: join(introductionTemp, 'private', 'members.sqlite') } },
      } } }));
    const { report } = inspectPlugin({ ...environment(), OPENCLAW_CONFIG_PATH: configPath,
      OPENCLAW_STATE_DIR: introductionTemp }, 'rein-member-introductions');
    assert.equal(report.plugin.imported, true);
    assert.notEqual(report.plugin.status, 'error', report.plugin.error);
    assert.deepEqual(report.tools.flatMap(tool => tool.names), enabled ? ['rein_my_introduction'] : []);
    assert.deepEqual(report.typedHooks, []);
    assert.equal(report.diagnostics.filter(item => item.level === 'error').length, 0);
  }
  console.log('Verified native member-introduction plugin enable/disable and optional registration.');
} finally { rmSync(introductionTemp, { recursive: true, force: true }); }

// CMO runs against the same pinned loader and a synthetic loopback gateway.
await import('./verify-cmo-native.mjs');


// Exercise both public integration paths with isolated config and no external accounts.
const bridgeTemp = mkdtempSync(join(tmpdir(), 'nori-tool-bridge-'));
try {
  const configPath = join(bridgeTemp, 'openclaw.json');
  const pluginDir = resolve(root, 'plugins/rein-tool-bridge');
  const { plugins, agents } = JSON.parse(readFileSync(join(pluginDir, 'example.openclaw.json'), 'utf8'));
  plugins.load.paths = [pluginDir];
  const env = { ...environment(), OPENCLAW_CONFIG_PATH: configPath, OPENCLAW_STATE_DIR: bridgeTemp };
  writeFileSync(configPath, JSON.stringify({ plugins, agents }));
  const { report } = inspectPlugin(env, 'rein-tool-bridge');
  assert.equal(report.plugin.imported, true);
  assert.notEqual(report.plugin.status, 'error', report.plugin.error);
  assert.deepEqual(report.tools.flatMap(tool => tool.names), ['rein_tool_bridge_read']);
  assert.equal(report.diagnostics.filter(item => item.level === 'error').length, 0);

  const catalog = { command: process.execPath, args: [join(root, 'tests/fixtures/tool-bridge-mcp.mjs')] };
  writeFileSync(configPath, JSON.stringify({ mcp: { servers: { catalog } } }));
  const probe = spawnSync(process.execPath, [join(upstream, 'openclaw.mjs'), 'mcp', 'probe', 'catalog', '--json'],
    { cwd: bridgeTemp, env, encoding: 'utf8', timeout: 60000 });
  if (probe.error) throw probe.error;
  assert.equal(probe.status, 0, probe.stderr);
  assert.equal(JSON.parse(probe.stdout).servers.catalog.tools, 1);
  console.log('Verified native REST bridge registration and local MCP catalog discovery.');
} finally { rmSync(bridgeTemp, { recursive: true, force: true }); }

// This registration must be discoverable without exposing a sender to a regular session.
const newsTemp = mkdtempSync(join(tmpdir(), 'rein-ai-news-loader-'));
try {
  const configPath = join(newsTemp, 'openclaw.json');
  writeFileSync(configPath, JSON.stringify({ plugins: {
    allow: ['rein-ai-news'], load: { paths: [resolve(root, 'plugins/rein-ai-news')] },
    entries: { 'rein-ai-news': { enabled: true, config: {
      runtimeDirectory: newsTemp, daily: '11111111-1111-4111-8111-111111111111',
      weekly: '22222222-2222-4222-8222-222222222222',
    } } },
  } }));
  const { report } = inspectPlugin({ ...environment(), OPENCLAW_STATE_DIR: newsTemp,
    OPENCLAW_CONFIG_PATH: configPath }, 'rein-ai-news');
  assert.equal(report.plugin.imported, true);
  assert.notEqual(report.plugin.status, 'error', report.plugin.error);
  assert.deepEqual(report.tools.flatMap(tool => tool.names), ['rein_ai_news']);
  assert.equal(report.diagnostics.filter(item => item.level === 'error').length, 0);
} finally {
  rmSync(newsTemp, { recursive: true, force: true });
}
