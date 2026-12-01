import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteFlowStore, flowStoreBackendUrlForRuntime, FLOW_RETENTION_MS, TASKFLOW_IMPORT_MARKER } from '../plugins/rein-acp/flow-store-sqlite.mjs';
import { FLOW_CONTROLLER } from '../plugins/rein-acp/flow-store.mjs';
import { flowStoreContract, ownerA, ownerB, origin } from './fixtures/flow-store-contract.mjs';

const sdk = process.env.REIN_TEST_SQLITE_SDK ?? new URL('../vendor/openclaw/dist/plugin-sdk/sqlite-runtime.js', import.meta.url).href;
const backendModuleUrl = new URL('../plugins/rein-acp/flow-store-backend.mjs', import.meta.url);
const ctx = (sessionKey = ownerA) => ({ sessionKey, deliveryContext: { ...origin, channel: ' Slack ', accountId: 'Default', to: ' channel:CFIXTURE1 ', extra: 'dropped' } });

async function setup(t, options = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), 'rein-flow-store-'));
  const { openSqliteWorkerStore } = await import(sdk);
  const time = { now: 1_000_000 }, logs = [];
  const stores = [];
  const open = (extra = {}) => {
    const store = createSqliteFlowStore({ stateDir, openSqliteWorkerStore, backendModuleUrl, clock: () => time.now,
      logger: { info: m => logs.push(m), warn: m => logs.push(m) }, ...options, ...extra });
    stores.push(store); return store;
  };
  t.after(async () => { for (const store of stores) await store.close(); await rm(stateDir, { recursive: true, force: true }); });
  return { stateDir, time, logs, open, database: () => join(stateDir, 'rein-acp/continuation.sqlite') };
}

// Synthetic native TaskFlow list source; records every call so the import is shown read-only.
function nativeSource(rows) {
  const calls = [];
  return { calls, store: {
    list: async owner => { calls.push(['list', owner]); return structuredClone(rows.filter(row => row.ownerKey === owner)); },
    apply: () => { calls.push(['apply']); throw Error('import must not write the source'); },
    create: () => { calls.push(['create']); throw Error('import must not write the source'); },
  } };
}
const nativeRow = (flowId, overrides = {}) => ({ flowId, syncMode: 'managed', ownerKey: ownerA, controllerId: FLOW_CONTROLLER,
  requesterOrigin: origin, revision: 7, status: 'succeeded', goal: 'g', currentStep: 'complete',
  stateJson: { version: 1, phase: 'complete', attempts: [{ runId: 'r1', linked: true }] },
  createdAt: 900_000, updatedAt: 990_000, endedAt: 990_000, ...overrides });

test('sqlite FlowStore meets the FlowStore contract through the real worker', async t => {
  const f = await setup(t), store = f.open();
  assert.equal(store.backend, 'sqlite');
  await flowStoreContract(store);
  assert.equal((await stat(join(f.stateDir, 'rein-acp'))).mode & 0o777, 0o700);
  assert.equal((await stat(f.database())).mode & 0o777, 0o600);
});

test('sqlite FlowStore follows native TaskFlow field rules and list order', async t => {
  const f = await setup(t), store = f.open();
  const a = await store.create(ctx(), { goal: 'a', stateJson: { version: 1, n: 1 } });
  // Only the route fields are kept, normalized as native TaskFlow stores requesterOrigin.
  assert.deepEqual(a.requesterOrigin, origin);
  f.time.now += 10;
  const b = await store.create(ctx(), { goal: 'b', stateJson: { version: 1, n: 2 } });
  const c = await store.create(ctx(), { goal: 'c', stateJson: { version: 1, n: 3 } });
  // Newest first, then flow_id, as the native async TaskFlow list orders them.
  const tied = [b, c].sort((x, y) => x.flowId < y.flowId ? -1 : 1).map(flow => flow.goal);
  assert.deepEqual((await store.list(ownerA)).map(flow => flow.goal), [...tied, 'a']);
  let flow = (await store.apply(ownerA, a.flowId, 1, { status: 'waiting', stateJson: { n: 1 }, currentStep: 'prepared', waitJson: { reason: 'prepared' } })).flow;
  assert.equal(flow.currentStep, 'prepared'); assert.deepEqual(flow.waitJson, { reason: 'prepared' }); assert.equal(flow.updatedAt, f.time.now);
  // Omitted (or undefined) fields keep their value.
  flow = (await store.apply(ownerA, a.flowId, 2, { status: 'waiting', stateJson: { n: 2 }, currentStep: undefined })).flow;
  assert.equal(flow.currentStep, 'prepared'); assert.deepEqual(flow.waitJson, { reason: 'prepared' });
  // finish/fail end the Flow (endedAt defaults to now) and clear waitJson; setWaiting reopens it.
  flow = (await store.apply(ownerA, a.flowId, 3, { status: 'failed', stateJson: { n: 3 } })).flow;
  assert.equal(flow.status, 'failed'); assert.equal(flow.endedAt, f.time.now); assert.equal(flow.waitJson, undefined);
  // An explicit endedAt also stamps updatedAt, as native finish/fail do.
  flow = (await store.apply(ownerA, b.flowId, 1, { status: 'succeeded', stateJson: {}, endedAt: 5 })).flow;
  assert.equal(flow.endedAt, 5); assert.equal(flow.updatedAt, 5);
  flow = (await store.apply(ownerA, a.flowId, 4, { status: 'waiting', stateJson: { n: 4 }, waitJson: null })).flow;
  assert.equal(flow.status, 'waiting'); assert.equal(flow.endedAt, undefined); assert.equal(flow.waitJson, undefined);
  assert.equal(flow.revision, 5); assert.equal(flow.createdAt, a.createdAt);
  assert.equal(c.status, 'waiting');
  await assert.rejects(store.create({}, { goal: 'x', stateJson: {} }), /session_required/);
});

test('sqlite FlowStore compare-and-set admits exactly one of concurrent writers, across store instances', async t => {
  const f = await setup(t), first = f.open(), second = f.open();
  const flow = await first.create(ctx(), { goal: 'g', stateJson: { version: 1 } });
  const results = await Promise.all([
    ...Array.from({ length: 5 }, (_, n) => first.apply(ownerA, flow.flowId, 1, { status: 'waiting', stateJson: { writer: `a${n}` } })),
    ...Array.from({ length: 5 }, (_, n) => second.apply(ownerA, flow.flowId, 1, { status: 'waiting', stateJson: { writer: `b${n}` } })),
  ]);
  const applied = results.filter(result => result.applied);
  assert.equal(applied.length, 1);
  assert.ok(results.filter(result => !result.applied).every(result => result.code === 'revision_conflict'));
  assert.deepEqual((await second.get(ownerA, flow.flowId)).stateJson, applied[0].flow.stateJson);
  assert.equal((await first.get(ownerA, flow.flowId)).revision, 2);
});

test('a write waits for another connection holding the database write lock, then applies once', async t => {
  const f = await setup(t), store = f.open();
  const flow = await store.create(ctx(), { goal: 'g', stateJson: { version: 1 } });
  const other = new DatabaseSync(f.database());
  other.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
  other.prepare("UPDATE flows SET goal='held' WHERE flow_id=?").run(flow.flowId);
  const started = Date.now();
  const pending = store.apply(ownerA, flow.flowId, 1, { status: 'waiting', stateJson: { version: 1, after: 'lock' } });
  await new Promise(resolve => setTimeout(resolve, 300));
  other.exec('COMMIT'); other.close();
  const result = await pending;
  assert.equal(result.applied, true); assert.ok(Date.now() - started >= 250, 'the write waited for the lock');
  assert.equal(result.flow.goal, 'held'); assert.equal(result.flow.revision, 2);
  // A second connection's stale compare-and-set loses.
  const late = new DatabaseSync(f.database());
  assert.equal(late.prepare('UPDATE flows SET revision=revision+1 WHERE flow_id=? AND revision=1').run(flow.flowId).changes, 0);
  late.close();
});

test('sqlite FlowStore survives restart with revisions intact', async t => {
  const f = await setup(t), first = f.open();
  const flow = await first.create(ctx(), { goal: 'g', stateJson: { version: 1, attempts: [{ runId: 'r' }] } });
  await first.apply(ownerA, flow.flowId, 1, { status: 'waiting', stateJson: { version: 1, recoveryWake: { at: 5 } } });
  await first.close();
  const second = f.open(), saved = await second.get(ownerA, flow.flowId);
  assert.equal(saved.revision, 2); assert.deepEqual(saved.stateJson, { version: 1, recoveryWake: { at: 5 } });
  assert.equal((await second.apply(ownerA, flow.flowId, 1, { status: 'failed', stateJson: {} })).code, 'revision_conflict');
});

test('terminal Flows expire seven days after they end; waiting Flows never expire', async t => {
  const f = await setup(t), store = f.open();
  const waiting = await store.create(ctx(), { goal: 'w', stateJson: {} });
  const done = await store.create(ctx(), { goal: 'd', stateJson: {} });
  await store.apply(ownerA, done.flowId, 1, { status: 'succeeded', stateJson: {}, endedAt: f.time.now });
  f.time.now += FLOW_RETENTION_MS - 1; await store.close();
  const later = f.open();
  assert.deepEqual((await later.list(ownerA)).map(flow => flow.goal).sort(), ['d', 'w']);
  f.time.now += 2; await later.close();
  const pruned = f.open();
  assert.deepEqual((await pruned.list(ownerA)).map(flow => flow.flowId), [waiting.flowId]);
  // A Flow reopened by setWaiting loses its expiry.
  const reopened = await pruned.create(ctx(), { goal: 'r', stateJson: {} });
  await pruned.apply(ownerA, reopened.flowId, 1, { status: 'failed', stateJson: {} });
  await pruned.apply(ownerA, reopened.flowId, 2, { status: 'waiting', stateJson: {} });
  f.time.now += 30 * FLOW_RETENTION_MS; await pruned.close();
  assert.equal((await f.open().list(ownerA)).length, 2);
});

test('one-time import copies native continuation Flows exactly, read-only and idempotently', async t => {
  const rows = [
    nativeRow('native-done'),
    nativeRow('native-waiting', { status: 'waiting', endedAt: undefined, stateJson: { version: 1, phase: 'running', recoveryWake: { at: 1 } }, waitJson: { reason: 'running' } }),
    nativeRow('native-expired', { endedAt: 1_000_000 - FLOW_RETENTION_MS - 1 }),
    nativeRow('other-controller', { controllerId: 'someone/else' }),
    nativeRow('mirrored', { syncMode: 'task_mirrored' }),
    nativeRow('native-b', { ownerKey: ownerB, requesterOrigin: { ...origin, to: 'channel:COTHER001' } }),
    nativeRow('malformed', { stateJson: undefined }),
  ];
  const source = nativeSource(rows);
  const f = await setup(t, { importFrom: { store: source.store, owners: () => [ownerA, ownerB, ownerA] } });
  const store = f.open();
  const listed = await store.list(ownerA);
  assert.deepEqual(listed.map(flow => flow.flowId).sort(), ['native-done', 'native-waiting']);
  for (const flow of listed) {
    const original = rows.find(row => row.flowId === flow.flowId);
    for (const key of ['flowId', 'ownerKey', 'controllerId', 'revision', 'status', 'goal', 'currentStep', 'stateJson', 'waitJson', 'requesterOrigin', 'createdAt', 'updatedAt', 'endedAt'])
      assert.deepEqual(flow[key], original[key], `${flow.flowId}.${key}`);
  }
  assert.deepEqual((await store.list(ownerB)).map(flow => flow.flowId), ['native-b']);
  assert.deepEqual(source.calls, [['list', ownerA], ['list', ownerB]]);
  const marker = await store.importStatus();
  assert.deepEqual({ ...marker, at: undefined }, { at: undefined, imported: 3, existing: 0, expired: 1, malformed: 1, owners: 2 });
  assert.match(f.logs.join('\n'), /3 imported, 0 already present, 1 past retention, 1 malformed \(left in TaskFlow\), from 2 owner sessions/);
  // The imported revision keeps fencing writes.
  assert.equal((await store.apply(ownerA, 'native-waiting', 6, { status: 'failed', stateJson: {} })).code, 'revision_conflict');
  assert.equal((await store.apply(ownerA, 'native-waiting', 7, { status: 'waiting', stateJson: { version: 1, moved: true } })).applied, true);
  await store.close();
  // The marker stops a second import, even after a restart.
  f.open(); const again = f.open();
  await again.list(ownerA);
  assert.deepEqual(source.calls, [['list', ownerA], ['list', ownerB]]);
  // Without the marker a re-run never overwrites a row that already exists.
  const db = new DatabaseSync(f.database());
  db.prepare('DELETE FROM meta WHERE key=?').run(TASKFLOW_IMPORT_MARKER); db.close();
  await again.close(); const rerun = f.open();
  assert.deepEqual((await rerun.get(ownerA, 'native-waiting')).stateJson, { version: 1, moved: true });
  assert.deepEqual({ ...(await rerun.importStatus()), at: undefined }, { at: undefined, imported: 0, existing: 3, expired: 1, malformed: 1, owners: 2 });
});

test('a row SQLite refuses is counted as malformed without aborting the import, and an empty inventory warns', async t => {
  const rows = [nativeRow('good'), nativeRow('object-goal', { goal: { text: 'g' } }), nativeRow('nan-time', { updatedAt: NaN, endedAt: NaN }), nativeRow('also-good')];
  const f = await setup(t, { importFrom: { store: nativeSource(rows).store, owners: () => [ownerA] } });
  const store = f.open();
  assert.deepEqual((await store.list(ownerA)).map(flow => flow.flowId).sort(), ['also-good', 'good']);
  assert.deepEqual({ ...(await store.importStatus()), at: undefined }, { at: undefined, imported: 2, existing: 0, expired: 0, malformed: 2, owners: 1 });
  const levels = [];
  const empty = await setup(t, { importFrom: { store: nativeSource([]).store, owners: () => [] } });
  await empty.open({ logger: { info: m => levels.push(['info', m]), warn: m => levels.push(['warn', m]) } }).list(ownerA);
  assert.deepEqual(levels.map(([level]) => level), ['warn']);
  assert.match(levels[0][1], /from 0 owner sessions/);
});

test('a failed import serves nothing and retries on the next operation', async t => {
  let fail = true;
  const rows = [nativeRow('native-done')];
  const store = { list: async owner => { if (fail) throw Error('native list unavailable'); return structuredClone(rows.filter(row => row.ownerKey === owner)); } };
  const f = await setup(t, { importFrom: { store, owners: () => [ownerA] } });
  const flows = f.open();
  await assert.rejects(flows.list(ownerA), /native list unavailable/);
  await assert.rejects(flows.create(ctx(), { goal: 'x', stateJson: {} }), /native list unavailable/);
  assert.equal(f.logs.filter(line => /import failed; no Flow operation is served/.test(line)).length, 2);
  fail = false;
  assert.deepEqual((await flows.list(ownerA)).map(flow => flow.flowId), ['native-done']);
});

test('without native TaskFlow and without a marker the store warns and imports nothing', async t => {
  const f = await setup(t, { importFrom: { unavailable: true } }), store = f.open();
  assert.deepEqual(await store.list(ownerA), []);
  assert.equal(await store.importStatus(), null);
  assert.match(f.logs.join('\n'), /native TaskFlow is unavailable/);
});

test('unsafe storage paths and backend URLs are refused', async t => {
  const f = await setup(t);
  const outside = await mkdtemp(join(tmpdir(), 'rein-flow-store-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await symlink(outside, join(f.stateDir, 'rein-acp'));
  await assert.rejects(f.open().list(ownerA), /unsafe_directory/);
  await rm(join(f.stateDir, 'rein-acp'));
  await mkdir(join(f.stateDir, 'rein-acp'), { mode: 0o700 });
  await symlink(join(outside, 'x.sqlite'), f.database());
  await assert.rejects(f.open().list(ownerA), /unsafe_file/);
  for (const url of ['https://example.invalid/x.mjs', 'not a url', 'file:///x.mjs?query'])
    assert.throws(() => f.open({ backendModuleUrl: url }), /backend_module_url_required/);
  for (const runtimeSource of [undefined, 'relative/index.ts', '/abs/\0/index.ts'])
    assert.throws(() => flowStoreBackendUrlForRuntime(runtimeSource), /runtime_source_required/);
  assert.equal(flowStoreBackendUrlForRuntime('/opt/rein/plugins/rein-acp/index.ts').href, 'file:///opt/rein/plugins/rein-acp/flow-store-backend.mjs');
});
