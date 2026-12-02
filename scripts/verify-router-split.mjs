// #264/#354: the pinned OpenClaw validates a migrated config (the moved fields removed from rein-router,
// plus rein-slack-participation and rein-slack-scheduling) and loads all three plugins without errors.
// Synthetic config only; no gateway, channel, model or network call.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { environment, root, upstream, requireSource } from './runtime-env.mjs';
import { buildOpenClawFragment } from '../plugins/rein-router/policy.mjs';
import { migrateRouterSplit, MOVED_ROUTER_FIELDS, PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID } from './router-split-config.mjs';
requireSource();

const scope = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'main' };
// The pre-split shape of the live router entry: participation and scheduling fields in rein-router.
const preSplit = { enabled: true, gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_SPLIT_FIXTURE_KEY' },
  routes: [{ id: 'general', provider: 'fixture', gatewayModel: 'fixture/model', billingSource: 'fixture',
    billingMode: 'subscription', billingVerified: true, purpose: 'General assistance', effort: 'low',
    contextWindow: 16000, maxTokens: 4000 }], defaultRoute: 'general', decision: { allowPaidJev: true },
  participation: { enabled: true, version: 'fixture-v1', duties: 'Help with deployments.', channels: [scope],
    timeoutMs: 5000, minProbability: 0.8, maxMessageChars: 4000, recordEvidence: true },
  scheduleInPublicChannels: true,
  trustedSlackChannels: [{ ...scope, channelId: '*', botTokenEnvVar: 'SLACK_BOT_TOKEN' }] };
const temp = mkdtempSync(join(tmpdir(), 'rein-router-split-'));
try {
  const routerOnly = Object.fromEntries(Object.entries(preSplit).filter(([field]) => !MOVED_ROUTER_FIELDS.includes(field)));
  const host = buildOpenClawFragment(routerOnly, resolve(root, 'plugins/rein-router'));
  host.plugins.entries['rein-router'].config = preSplit;
  // A pre-split host had only the router entry; the current fragment also generates the scheduling plugin.
  delete host.plugins.entries[SCHEDULING_PLUGIN_ID];
  host.plugins.allow = host.plugins.allow.filter(id => id !== SCHEDULING_PLUGIN_ID);
  host.plugins.load.paths = host.plugins.load.paths.filter(path => !path.endsWith(`/${SCHEDULING_PLUGIN_ID}`));
  const migrated = migrateRouterSplit(host, root);
  assert.deepEqual(migrated.plugins.entries['rein-router'], { ...host.plugins.entries['rein-router'], config: routerOnly },
    'the migration removes only the moved fields from the router entry');
  assert.deepEqual(migrated.plugins.load.paths.map(path => path.split('/').at(-1)), ['rein-router', PARTICIPATION_PLUGIN_ID, SCHEDULING_PLUGIN_ID]);
  const configPath = join(temp, 'openclaw.json');
  mkdirSync(join(temp, 'state'), { mode: 0o700 });
  writeFileSync(configPath, JSON.stringify(migrated, null, 2));
  const env = { ...environment(), OPENCLAW_STATE_DIR: join(temp, 'state'), OPENCLAW_CONFIG_PATH: configPath,
    REIN_SPLIT_FIXTURE_KEY: 'sk-magpie-key-synthetic-router-split-000000' };
  const run = args => {
    const result = spawnSync(process.execPath, [join(upstream, 'openclaw.mjs'), ...args], { cwd: upstream, env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    if (result.error) throw result.error;
    return result;
  };
  const validation = run(['config', 'validate', '--json']);
  assert.equal(validation.status, 0, `${validation.stdout}\n${validation.stderr}`);
  const report = JSON.parse(validation.stdout);
  assert.equal(report.valid, true, validation.stdout);
  console.log('PASS: pinned OpenClaw validates the migrated config (moved fields removed from rein-router, both new entries).');
  // name:priority as registered by the real loader. rein-router's fail-closed fallbacks sit one step
  // below the moved gates (109, 199) and stand down when the owning gate ran in the same dispatch.
  const expectedHooks = {
    'rein-router': ['after_tool_call:0', 'before_agent_run:100', 'before_agent_run:109', 'before_agent_run:300', 'before_model_resolve:100',
      'before_tool_call:100', 'before_tool_call:109', 'llm_output:0', 'reply_dispatch:199'],
    [PARTICIPATION_PLUGIN_ID]: ['llm_output:0', 'message_sent:0', 'reply_dispatch:200', 'reply_payload_sending:0'],
    [SCHEDULING_PLUGIN_ID]: ['agent_end:0', 'before_agent_run:110', 'before_tool_call:110'],
  };
  for (const [id, hooks] of Object.entries(expectedHooks)) {
    const inspected = run(['plugins', 'inspect', id, '--runtime', '--json']);
    assert.equal(inspected.status, 0, `${inspected.stdout}\n${inspected.stderr}`);
    const details = JSON.parse(inspected.stdout);
    assert.equal(details.plugin.id, id);
    assert.equal(details.plugin.imported, true, `${id} runtime module was not imported`);
    assert.notEqual(details.plugin.status, 'error', details.plugin.error);
    assert.deepEqual(details.diagnostics.filter(item => item.level === 'error'), [], id);
    const registered = (details.typedHooks ?? details.hooks ?? []).map(hook => `${hook.name ?? hook.hookName}:${hook.priority ?? 0}`).sort();
    assert.deepEqual(registered, hooks, `${id} hooks`);
    console.log(`PASS: ${id} imported by the real loader with hooks ${registered.join(', ')}; no plugin errors.`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
