// Runs the continuation suite's fake TaskFlow binding on the real sqlite FlowStore.
// Selected by CONTINUATION_FLOW_STORE=sqlite (tests/task-continuation-sqlite.test.mjs).
//
// - `binding` keeps the fake's method names, so tests can still wrap setWaiting/finish/fail;
//   every call goes to createSqliteFlowStore with the in-process backend.
// - `flowStore` is what the controller receives: the sqlite store, reached through the
//   binding, with no linkRun (a plugin-owned Flow has no native projection).
// - `flows` is a synchronous Map-like view of the table. Objects handed out by get() and
//   values() behave like the fake's live records: a test's edits are written back before
//   the next store call, and untouched objects are refreshed after it.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteWorkerBackend, toRecord } from '../../plugins/rein-acp/flow-store-backend.mjs';
import { createSqliteFlowStore } from '../../plugins/rein-acp/flow-store-sqlite.mjs';
import { FLOW_CONTROLLER } from '../../plugins/rein-acp/flow-store.mjs';

export const sqliteFlowStoreMode = process.env.CONTINUATION_FLOW_STORE === 'sqlite';
const created = [];
process.once('exit', () => { for (const { db, stateDir } of created) { try { db.close(); } catch {} rmSync(stateDir, { recursive: true, force: true }); } });

const inProcessWorker = async ({ databasePath }) => {
  const backend = createSqliteWorkerBackend(null, { databasePath });
  return { execute: async operation => structuredClone(backend.execute(structuredClone(operation))), close: async () => backend.close() };
};

export function sqliteFlowBinding({ owner, origin, clock }) {
  const stateDir = mkdtempSync(join(tmpdir(), 'rein-continuation-sqlite-'));
  mkdirSync(join(stateDir, 'rein-acp'), { mode: 0o700 });
  const databasePath = join(stateDir, 'rein-acp', 'continuation.sqlite');
  createSqliteWorkerBackend(null, { databasePath }).close(); // schema for the synchronous view
  const store = createSqliteFlowStore({ stateDir, openSqliteWorkerStore: inProcessWorker,
    backendModuleUrl: new URL('../../plugins/rein-acp/flow-store-backend.mjs', import.meta.url), clock });
  const db = new DatabaseSync(databasePath);
  created.push({ db, stateDir });
  const handouts = new Map();
  const write = flow => db.prepare(`INSERT INTO flows (flow_id, owner_key, controller_id, revision, status, goal, current_step,
      state_json, wait_json, requester_origin_json, created_at, updated_at, ended_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(flow_id) DO UPDATE SET owner_key=excluded.owner_key,
      controller_id=excluded.controller_id, revision=excluded.revision, status=excluded.status, goal=excluded.goal,
      current_step=excluded.current_step, state_json=excluded.state_json, wait_json=excluded.wait_json,
      requester_origin_json=excluded.requester_origin_json, created_at=excluded.created_at,
      updated_at=excluded.updated_at, ended_at=excluded.ended_at, expires_at=NULL`)
    .run(flow.flowId, flow.ownerKey, flow.controllerId ?? FLOW_CONTROLLER, flow.revision, flow.status, flow.goal ?? null,
      flow.currentStep ?? null, JSON.stringify(flow.stateJson ?? null), flow.waitJson === undefined ? null : JSON.stringify(flow.waitJson),
      flow.requesterOrigin === undefined ? null : JSON.stringify(flow.requesterOrigin), flow.createdAt ?? 0,
      flow.updatedAt ?? flow.createdAt ?? 0, flow.endedAt ?? null);
  const read = id => toRecord(db.prepare('SELECT * FROM flows WHERE flow_id=?').get(id));
  const handOut = record => {
    if (!record) return undefined;
    const known = handouts.get(record.flowId);
    if (known && JSON.stringify(known.object) === known.snapshot) {
      const text = JSON.stringify(record);
      if (text !== known.snapshot) { replace(known.object, record); known.snapshot = text; }
      return known.object;
    }
    handouts.set(record.flowId, { object: record, snapshot: JSON.stringify(record) });
    return record;
  };
  const replace = (target, source) => { for (const key of Object.keys(target)) delete target[key]; Object.assign(target, source); };
  const flush = () => {
    for (const handout of handouts.values()) {
      const text = JSON.stringify(handout.object);
      if (text !== handout.snapshot) { write(handout.object); handout.snapshot = text; }
    }
  };
  const refresh = () => {
    for (const [id, handout] of handouts) {
      if (JSON.stringify(handout.object) !== handout.snapshot) continue;
      const current = read(id), text = current && JSON.stringify(current);
      // Like the fake, an unchanged record keeps its nested objects (tests hold references into them).
      if (current && text !== handout.snapshot) { replace(handout.object, current); handout.snapshot = text; }
    }
  };
  const through = run => async (...args) => { flush(); try { return await run(...args); } finally { refresh(); } };
  const flows = {
    get: id => handOut(read(id)),
    set: (id, flow) => { write({ ...flow, flowId: id }); handouts.set(id, { object: flow, snapshot: JSON.stringify(flow) }); },
    has: id => !!read(id),
    delete: id => { handouts.delete(id); return db.prepare('DELETE FROM flows WHERE flow_id=?').run(id).changes > 0; },
    clear: () => { handouts.clear(); db.prepare('DELETE FROM flows').run(); },
    values: () => db.prepare('SELECT * FROM flows ORDER BY seq').all().map(row => handOut(toRecord(row))).values(),
    get size() { return db.prepare('SELECT COUNT(*) AS n FROM flows').get().n; },
  };
  const binding = {
    list: through((ownerKey = owner) => store.list(ownerKey)),
    get: through((id, ownerKey = owner) => store.get(ownerKey, id)),
    createManaged: through((args, ctx = { sessionKey: owner, deliveryContext: origin }) => store.create(ctx, args)),
    runTask: async () => { throw Error('A plugin-owned Flow has no native run projection to link'); },
  };
  for (const [method, status] of [['setWaiting', 'waiting'], ['finish', 'succeeded'], ['fail', 'failed']])
    binding[method] = through(({ flowId, expectedRevision, ...change }, ownerKey = owner) =>
      store.apply(ownerKey, flowId, expectedRevision, { status, ...change }));
  const writers = { waiting: 'setWaiting', succeeded: 'finish', failed: 'fail' };
  const flowStore = {
    backend: 'sqlite',
    create: (ctx, { goal, stateJson }) => binding.createManaged({ goal, stateJson }, ctx),
    get: (ownerKey, id) => binding.get(id, ownerKey),
    list: ownerKey => binding.list(ownerKey),
    async apply(ownerKey, flowId, expectedRevision, { status, ...change }) {
      if (!writers[status]) throw Error(`rein_flow_store_status_unsupported: ${status}`);
      return binding[writers[status]]({ flowId, expectedRevision, ...change }, ownerKey);
    },
    close: () => store.close(),
    spawns: store.spawns,
  };
  return { flows, binding, flowStore, stateDir };
}
