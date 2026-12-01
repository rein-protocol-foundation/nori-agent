import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import plugin from '../plugins/rein-acp/index.ts';

const owner = 'agent:main:slack:channel:cfixture1';
const origin = { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1.001' };
const nativeFlow = { flowId: 'native-1', syncMode: 'managed', ownerKey: owner, controllerId: 'rein/task-continuation', requesterOrigin: origin,
  revision: 4, status: 'succeeded', goal: 'g', stateJson: { version: 1, phase: 'complete', attempts: [] }, createdAt: Date.now() - 1000, updatedAt: Date.now(), endedAt: Date.now() };

// Registers the real plugin entry against a synthetic host API and runs its gateway_start hook.
async function register(t, storage) {
  const stateDir = await mkdtemp(join(tmpdir(), 'rein-acp-selection-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const nativeCalls = [], hooks = {};
  const binding = { list: async () => { nativeCalls.push('list'); return [structuredClone(nativeFlow)]; }, get: async () => undefined };
  const api = {
    pluginConfig: { enabled: true, taskLoop: true, harnessAgentId: 'codex', cwd: join(stateDir, 'workspace'),
      channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', botTokenEnvVar: 'SELECTION_SLACK' },
      continuation: { enabled: true, ...(storage ? { storage } : {}) } },
    config: { plugins: { entries: { 'rein-acp': { hooks: { allowConversationAccess: true } } } }, tools: { sessions: { visibility: 'tree' } },
      agents: { entries: { main: { sandbox: { mode: 'off' } } } }, acp: { enabled: true, backend: 'acpx', allowedAgents: ['codex'] } },
    runtimeSource: fileURLToPath(new URL('../plugins/rein-acp/index.ts', import.meta.url)),
    logger: { info() {}, warn() {} },
    runtime: {
      state: { resolveStateDir: () => stateDir },
      config: { current: () => ({}) },
      tasks: { async: { managedFlows: { bindSession: () => binding, fromToolContext: () => binding }, runs: {} }, runs: {} },
      subagent: {}, system: {}, events: {},
      agent: { session: { listSessionEntries: () => [{ sessionKey: owner, entry: { sessionId: 's' } }] } },
    },
    registerTool() {},
    on(name, handler) { hooks[name] = handler; },
  };
  plugin.register(api);
  await hooks.gateway_start({}, {});
  await hooks.gateway_stop({}, {});
  return { stateDir, nativeCalls, database: join(stateDir, 'rein-acp', 'continuation.sqlite') };
}

test('continuation stays on native TaskFlow unless storage=sqlite is configured', async t => {
  for (const storage of [undefined, 'taskflow']) {
    const f = await register(t, storage);
    assert.ok(f.nativeCalls.length > 0); assert.equal(existsSync(f.database), false);
  }
});

test('storage=sqlite opens the plugin database and imports native continuation Flows once', async t => {
  const f = await register(t, 'sqlite');
  assert.deepEqual(f.nativeCalls, ['list'], 'native TaskFlow is read once, for the import');
  const db = new DatabaseSync(f.database);
  const row = db.prepare('SELECT flow_id, revision, status, origin FROM flows').get();
  assert.deepEqual({ ...row }, { flow_id: 'native-1', revision: 4, status: 'succeeded', origin: 'taskflow_import' });
  assert.equal(JSON.parse(db.prepare("SELECT value FROM meta WHERE key='taskflow_import_v1'").get().value).imported, 1);
  db.close();
});

test('an invalid storage value is refused at registration', async t => {
  await assert.rejects(register(t, 'keyed'), /rein_continuation_storage_invalid/);
});
