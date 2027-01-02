import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { buildManagedEnvironment, ensureManagedDirectories } from '../plugins/rein-router/managed-gateway.mjs';
import { verifyMagpieInstallation } from '../scripts/magpie-dependency.mjs';
import { refreshNoriUsage } from '../scripts/nori-usage-sources.mjs';

test('native reported usage prices historical models and deduplicates after restart', {
  skip: process.env.REIN_RUN_NATIVE_USAGE_SOURCES !== '1', timeout: 45000,
}, async t => {
  const { binaryPath } = await verifyMagpieInstallation();
  const temp = await mkdtemp(join(tmpdir(), 'nori-native-reported-'));
  let child;
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await exited; } finally { clearTimeout(timer); }
  }
  t.after(async () => { await stop(); await rm(temp, { recursive: true, force: true }); });
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const env = buildManagedEnvironment({ homeDir: join(temp, 'home'), baseUrl: `${origin}/v1`,
    environment: { PATH: process.env.PATH, LANG: 'C.UTF-8' } });
  Object.assign(env, { MAGPIE_ADDR: `127.0.0.1:${port}`, MAGPIE_NO_ACCOUNTS: '1',
    HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1',
    ALL_PROXY: 'http://127.0.0.1:1', NO_PROXY: '' });
  await ensureManagedDirectories(env);
  const config = join(env.XDG_CONFIG_HOME, 'magpie'), cache = join(env.XDG_CACHE_HOME, 'magpie');
  await mkdir(config, { recursive: true }); await mkdir(cache, { recursive: true });
  await writeFile(join(config, 'settings.json'), JSON.stringify({ noAutoUpdate: true,
    noAccountDiscovery: true, noStats: true, noUsageStats: true, quotaReads: 'asked' }));
  await writeFile(join(config, 'providers.json'), JSON.stringify({ noAutoGroups: true, providers: [{
    id: 'fixture', name: 'Synthetic', key: 'synthetic-only', chat: 'http://127.0.0.1:1/v1',
    catalog: 'fixture', models: ['current-model'],
  }] }));
  // Historical model deliberately absent from the provider's selectable inventory.
  await writeFile(join(cache, 'models.json'), JSON.stringify({ fixture: { id: 'fixture', models: {
    'historical-model': { id: 'historical-model', cost: { input: 1, output: 4, cache_read: 0.1 } },
  } } }));
  async function start() {
    child = spawn(binaryPath, ['serve'], { env, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error('Native fixture exited');
      try { if ((await fetch(`${origin}/v1/models`, { signal: AbortSignal.timeout(100) })).ok) return; } catch {}
      await delay(50);
    }
    throw new Error('Native fixture did not become ready');
  }
  const row = { t: new Date().toISOString(), agent: 'nori-fixture', provider: 'fixture',
    model: 'historical-model', rid: `nori-usage:${'a'.repeat(64)}`, in: 1_000_000,
    out: 100_000, cache_read: 2_000_000, cache_write: 0, reasoning: 50_000, status: 200, ms: 0 };
  const bounds = { start: new Date(Date.now() - 60_000).toISOString(), end: new Date(Date.now() + 60_000).toISOString() };
  const importPath = join(temp, 'owned-export.json');
  const { ms, ...exportRow } = row;
  await writeFile(importPath, JSON.stringify({ schemaVersion: 1, sourceId: 'nori-fixture',
    exportedAt: new Date().toISOString(), exporterUid: process.getuid?.() ?? 0, interval: bounds,
    rows: [{ ...exportRow, cache_write_1h: 0, priced: false, cost: 0 }], coverage: { complete: true } }), { mode: 0o600 });
  const sourceConfig = { imports: [{ id: 'nori-fixture', path: importPath, expectedUid: process.getuid?.() ?? 0, maxAgeHours: 1 }] };
  const exportConfigPath = join(temp, 'export-config.json');
  await writeFile(exportConfigPath, JSON.stringify({ ...sourceConfig, sourceId: 'nori-fixture-export' }), { mode: 0o600 });
  const program = await readFile(new URL('../scripts/nori-usage-sources.mjs', import.meta.url), 'utf8');
  const exported = spawnSync(process.execPath, ['--input-type=module', '-', 'export',
    '--export-config', exportConfigPath, '--start', bounds.start, '--end', bounds.end], {
    cwd: '/', input: program, encoding: 'utf8', timeout: 10000,
    env: { PATH: process.env.PATH, LANG: 'C.UTF-8' },
  });
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(JSON.parse(exported.stdout).rows.length, 1, 'fixed exporter works over stdin without checkout access');
  const refresh = () => refreshNoriUsage({ config: sourceConfig, bounds, magpieUrl: origin });
  await start();
  const models = await (await fetch(`${origin}/v1/models`)).json();
  assert.equal(models.data.some(m => m.id === 'fixture/historical-model'), false);
  assert.equal((await refresh()).refresh.accepted, 1);
  assert.equal((await refresh()).refresh.skipped, 1);
  // Exercise a guarded physical ID against the native append-only store.
  const root = join(temp, 'acp');
  await mkdir(join(root, 'sessions'), { recursive: true });
  const journal = [
    { type: 'session_meta', payload: { id: 'synthetic', originator: 'acpx', source: 'vscode', model_provider: 'fixture' } },
    { type: 'turn_context', payload: { turn_id: 'turn', model: row.model } },
    { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 8, output_tokens: 2 } } } },
  ];
  const snapshot = (ms, input_tokens, output_tokens) => ({
    timestamp: new Date(Date.parse(row.t) + ms).toISOString(), type: 'event_msg',
    payload: { type: 'token_count', info: { total_token_usage: { input_tokens, output_tokens } } },
  });
  const physical = [journal[0], journal[1], snapshot(-2000, 8, 2), snapshot(-1000, 0, 0), snapshot(0, 4, 1), snapshot(-1, 4, 1)];
  await writeFile(join(root, 'sessions', 'test.jsonl'), physical.map(event =>
    JSON.stringify({ timestamp: physical[2].timestamp, ...event })).join('\n') + '\n');
  const checkpoint = () => refreshNoriUsage({ config: { codexRoots: [{ id: 'acp', root }] }, bounds, magpieUrl: origin });
  const first = await checkpoint();
  assert.equal(first.refresh.accepted, 2);
  // A mixed journal must retain its provider response ID even when a
  // second refresh sees just the call. Check the qualifier after restart.
  const mixed = [structuredClone(journal[0]), journal[1],
    { type: 'token_usage_record', payload: { response_id: 'native-mixed', turn_id: 'turn',
      usage: { input_tokens: 8, output_tokens: 2 } } }, snapshot(0, 4, 1), journal[2]];
  mixed[0].payload.id = 'mixed-thread';
  const writeMixed = events => writeFile(join(root, 'sessions', 'mixed.jsonl'), events.map(event =>
    JSON.stringify({ ...event, timestamp: event.type === 'token_usage_record' ? new Date(Date.parse(row.t) + 1).toISOString() : row.t })).join('\n') + '\n');
  await writeMixed(mixed);
  const both = await checkpoint();
  assert.equal(both.refresh.accepted, 1);
  const call = both.rows.find(entry => !first.rows.some(previous => entry.rid === previous.rid));
  assert.equal(call.agent, 'nori:acp:codex');
  await stop(); await start();
  await writeMixed(mixed.slice(0, 3));
  assert.equal((await refresh()).refresh.skipped, 1);
  const retry = await checkpoint();
  assert.equal(retry.refresh.skipped, 3);
  assert.deepEqual(retry.rows.map(r => r.rid).sort(), both.rows.map(r => r.rid).sort());
  // Rotation can remove the call but leave both checkpoints. The
  // terminal step still has a predecessor, so the origin guard alone
  // cannot prevent the second charge.
  await writeMixed(mixed.filter(event => event.type !== 'token_usage_record'));
  await assert.rejects(checkpoint(), /Conflicting native reported usage identity/);
  const page = await (await fetch(`${origin}/v1/magpie/usage/requests?period=all&via=reported`)).json();
  assert.equal(page.total, 4);
  const historical = page.rows.find(entry => entry.rid === row.rid);
  assert.equal(historical.priced, true);
  assert.equal(historical.cost, 1.6);
  assert.equal(historical.source, 'reported');
  assert.match(page.rows.find(entry => entry.in === 4).agent, /^nori:acp:codex:acp-end-[a-f0-9]{24}\.-1000\.r$/);
  const marker = page.rows.find(entry => entry.rid === call.rid).agent;
  assert.match(marker, /^nori:acp:codex:acp-step-[a-f0-9]{64}:acp-end-[a-f0-9]{24}\.-1$/);
  assert.match(page.rows.find(entry => entry.rid !== row.rid && entry.rid !== call.rid).rid, /^nori-usage:g1\.[A-Za-z0-9_-]{59}$/);
});
