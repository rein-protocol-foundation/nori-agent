import { DatabaseSync } from 'node:sqlite';

// Worker-side SQLite backend for the plugin-owned continuation FlowStore.
// This database holds only rein-acp continuation Flows and the native RunControl's
// spawn ledger, never native Task/Flow state or retained summaries. Every Flow query
// is scoped to one owner key. The spawns table is additive, so the schema version
// stays 1 and older plugin code still opens the file.
const SCHEMA_VERSION = 1;
const TERMINAL = ['succeeded', 'failed', 'cancelled', 'lost'];
// Ledger rows outlive any Flow that can reference them (Flows expire 7 days after they end).
const SPAWN_RETENTION_MS = 30 * 24 * 60 * 60_000;

const parse = text => text == null ? undefined : JSON.parse(text);
const json = value => value === undefined ? null : JSON.stringify(value);
export const toRecord = row => row && Object.fromEntries(Object.entries({
  flowId: row.flow_id, syncMode: 'managed', ownerKey: row.owner_key, requesterOrigin: parse(row.requester_origin_json),
  controllerId: row.controller_id, revision: row.revision, status: row.status, goal: row.goal ?? undefined,
  currentStep: row.current_step ?? undefined, stateJson: parse(row.state_json), waitJson: parse(row.wait_json),
  createdAt: row.created_at, updatedAt: row.updated_at, endedAt: row.ended_at ?? undefined,
}).filter(([, value]) => value !== undefined));
const toSpawn = row => row && Object.fromEntries(Object.entries({
  runId: row.run_id, ownerKey: row.owner_key, ownerAgentId: row.owner_agent_id ?? undefined, childSessionKey: row.child_session_key,
  agentId: row.agent_id ?? undefined, runtime: row.runtime, title: row.title ?? undefined, startedAt: row.started_at,
  status: row.status ?? undefined, endedAt: row.ended_at ?? undefined, ...parse(row.terminal_json),
}).filter(([, value]) => value !== undefined));

export function createSqliteWorkerBackend(_input, { databasePath }) {
  const db = new DatabaseSync(databasePath);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS flows (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      flow_id TEXT NOT NULL UNIQUE, owner_key TEXT NOT NULL, controller_id TEXT NOT NULL,
      revision INTEGER NOT NULL, status TEXT NOT NULL, goal TEXT, current_step TEXT,
      state_json TEXT NOT NULL, wait_json TEXT, requester_origin_json TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ended_at INTEGER,
      expires_at INTEGER, origin TEXT NOT NULL DEFAULT 'plugin'
    );
    CREATE INDEX IF NOT EXISTS flows_owner ON flows(owner_key, status);
    CREATE INDEX IF NOT EXISTS flows_expiry ON flows(expires_at) WHERE expires_at IS NOT NULL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spawns (
      run_id TEXT PRIMARY KEY, owner_key TEXT NOT NULL, owner_agent_id TEXT, child_session_key TEXT NOT NULL,
      agent_id TEXT, runtime TEXT NOT NULL, title TEXT, started_at INTEGER NOT NULL,
      status TEXT, ended_at INTEGER, terminal_json TEXT
    );
    CREATE INDEX IF NOT EXISTS spawns_owner ON spawns(owner_key, child_session_key);`);
  const version = db.prepare(`SELECT value FROM meta WHERE key='schema_version'`).get()?.value;
  if (version === undefined) db.prepare(`INSERT INTO meta VALUES ('schema_version', ?)`).run(String(SCHEMA_VERSION));
  else if (Number(version) !== SCHEMA_VERSION) throw Error(`rein_flow_store_schema_unsupported: ${version}`);
  const read = (owner, flowId) => db.prepare('SELECT * FROM flows WHERE owner_key=? AND flow_id=?').get(owner, flowId);
  const insert = db.prepare(`INSERT INTO flows (flow_id, owner_key, controller_id, revision, status, goal, current_step,
      state_json, wait_json, requester_origin_json, created_at, updated_at, ended_at, expires_at, origin)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(flow_id) DO NOTHING`);
  const expiry = (status, endedAt, updatedAt, retentionMs) =>
    TERMINAL.includes(status) ? (endedAt ?? updatedAt) + retentionMs : null;
  const transaction = run => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = run(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const put = (flow, origin, retentionMs) => insert.run(flow.flowId, flow.ownerKey, flow.controllerId, flow.revision,
    flow.status, flow.goal ?? null, flow.currentStep ?? null, json(flow.stateJson), json(flow.waitJson),
    json(flow.requesterOrigin), flow.createdAt, flow.updatedAt ?? flow.createdAt, flow.endedAt ?? null,
    expiry(flow.status, flow.endedAt, flow.updatedAt ?? flow.createdAt, retentionMs), origin).changes === 1;
  return {
    execute({ type, input }) {
      if (type === 'create') {
        if (!put(input.flow, 'plugin', input.retentionMs)) throw Error('rein_flow_store_exists');
        return toRecord(read(input.flow.ownerKey, input.flow.flowId));
      }
      if (type === 'get') return toRecord(read(input.owner, input.flowId)) ?? null;
      // Same order as the native async TaskFlow list: newest first, then flow_id.
      if (type === 'list') return db.prepare('SELECT * FROM flows WHERE owner_key=? ORDER BY created_at DESC, flow_id ASC')
        .all(input.owner).map(toRecord);
      if (type === 'apply') return transaction(() => {
        // Compare-and-set inside one write transaction: the revision check and the
        // update see the same row, so concurrent writers cannot both apply.
        const row = read(input.owner, input.flowId);
        if (!row) return { applied: false, code: 'not_found' };
        if (row.revision !== input.expectedRevision) return { applied: false, code: 'revision_conflict', current: toRecord(row) };
        const patch = input.patch, now = input.now;
        const terminal = patch.status !== 'waiting';
        // Same field rules as native managed TaskFlow setWaiting/finish/fail.
        const endedAt = terminal ? (patch.endedAt ?? now) : null;
        // Native finish/fail stamp updatedAt with endedAt; setWaiting uses now.
        const next = {
          status: patch.status,
          // undefined keeps the stored value; null clears it.
          current_step: patch.currentStep === undefined ? row.current_step : patch.currentStep || null,
          state_json: patch.stateJson === undefined ? row.state_json : json(patch.stateJson ?? undefined) ?? 'null',
          wait_json: terminal ? null : patch.waitJson === undefined ? row.wait_json : json(patch.waitJson ?? undefined),
          ended_at: endedAt, updated_at: terminal ? endedAt : now,
        };
        db.prepare(`UPDATE flows SET revision=revision+1, status=?, current_step=?, state_json=?, wait_json=?, ended_at=?,
            updated_at=?, expires_at=? WHERE owner_key=? AND flow_id=? AND revision=?`)
          .run(next.status, next.current_step, next.state_json, next.wait_json, next.ended_at, next.updated_at,
            expiry(next.status, next.ended_at, next.updated_at, input.retentionMs), input.owner, input.flowId, input.expectedRevision);
        return { applied: true, flow: toRecord(read(input.owner, input.flowId)) };
      });
      if (type === 'import') return transaction(() => {
        let imported = 0, existing = 0, expired = 0, malformed = 0;
        for (const flow of input.flows) {
          // A row the controller could never read is counted and left in native TaskFlow.
          if (typeof flow?.flowId !== 'string' || !flow.flowId || typeof flow.ownerKey !== 'string' ||
              !Number.isSafeInteger(flow.revision) || flow.revision < 0 || typeof flow.status !== 'string' ||
              flow.stateJson == null || typeof flow.stateJson !== 'object' || !Number.isFinite(flow.createdAt)) { malformed++; continue; }
          const expiresAt = expiry(flow.status, flow.endedAt, flow.updatedAt ?? flow.createdAt, input.retentionMs);
          if (expiresAt != null && expiresAt <= input.now) { expired++; continue; }
          // A row SQLite refuses (a non-text goal, a NaN time) fails only its own statement,
          // not the transaction: count it and keep importing the others.
          try { if (put(flow, 'taskflow_import', input.retentionMs)) imported++; else existing++; } catch { malformed++; }
        }
        db.prepare(`INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
          .run(input.marker, JSON.stringify({ at: input.now, imported, existing, expired, malformed, owners: input.owners }));
        return { imported, existing, expired, malformed };
      });
      if (type === 'marker') return parse(db.prepare('SELECT value FROM meta WHERE key=?').get(input.marker)?.value) ?? null;
      if (type === 'prune') {
        db.prepare('DELETE FROM spawns WHERE COALESCE(ended_at, started_at) <= ?').run(input.now - SPAWN_RETENTION_MS);
        return { pruned: Number(db.prepare('DELETE FROM flows WHERE expires_at IS NOT NULL AND expires_at <= ?').run(input.now).changes) };
      }
      // Spawn ledger. The first accepted receipt for a run wins; every read is scoped to its owner.
      if (type === 'spawn_record') {
        db.prepare(`INSERT INTO spawns (run_id, owner_key, owner_agent_id, child_session_key, agent_id, runtime, title, started_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(run_id) DO NOTHING`).run(input.runId, input.ownerKey, input.ownerAgentId ?? null,
          input.childSessionKey, input.agentId ?? null, input.runtime, input.title ?? null, input.startedAt);
        return toSpawn(db.prepare('SELECT * FROM spawns WHERE run_id=? AND owner_key=?').get(input.runId, input.ownerKey)) ?? null;
      }
      if (type === 'spawn_find') return toSpawn(db.prepare(`SELECT * FROM spawns WHERE owner_key=?1
          AND (?2 IS NULL OR owner_agent_id IS NULL OR owner_agent_id=?2) AND (run_id=?3 OR child_session_key=?3)
          ORDER BY run_id=?3 DESC, started_at DESC, run_id LIMIT 1`).get(input.ownerKey, input.ownerAgentId ?? null, input.token)) ?? null;
      if (type === 'spawn_get') return toSpawn(db.prepare('SELECT * FROM spawns WHERE run_id=?').get(input.runId)) ?? null;
      if (type === 'spawn_settle') {
        // The first terminal observation is kept; a later one never changes it.
        const terminal = Object.fromEntries(['terminalOutcome', 'terminalSummary', 'error']
          .filter(key => input[key] !== undefined).map(key => [key, input[key]]));
        const scope = 'run_id=?1 AND (?2 IS NULL OR owner_key=?2) AND (?3 IS NULL OR child_session_key=?3)';
        const args = [input.runId, input.ownerKey ?? null, input.childSessionKey ?? null];
        db.prepare(`UPDATE spawns SET status=?4, ended_at=?5, terminal_json=?6 WHERE ${scope} AND status IS NULL`)
          .run(...args, input.status, input.endedAt, JSON.stringify(terminal));
        return toSpawn(db.prepare(`SELECT * FROM spawns WHERE ${scope}`).get(...args)) ?? null;
      }
      if (type === 'spawn_evidence') {
        // Backfill reply/error evidence on a settled run. The terminal verdict (status, endedAt,
        // terminalOutcome) never changes, and evidence already saved is never overwritten.
        const row = db.prepare('SELECT * FROM spawns WHERE run_id=? AND owner_key=? AND status IS NOT NULL').get(input.runId, input.ownerKey);
        if (!row) return null;
        const terminal = parse(row.terminal_json) ?? {};
        // Separate fields: continuation's settlement key hashes the verdict's own error, so
        // backfilled text must not alter it.
        for (const [key, from] of [['evidenceSummary', 'terminalSummary'], ['evidenceError', 'error']])
          if (terminal[key] === undefined && typeof input[from] === 'string') terminal[key] = input[from];
        if (input.checked) terminal.evidenceChecked = true;
        db.prepare('UPDATE spawns SET terminal_json=? WHERE run_id=? AND owner_key=?').run(JSON.stringify(terminal), input.runId, input.ownerKey);
        return toSpawn(db.prepare('SELECT * FROM spawns WHERE run_id=? AND owner_key=?').get(input.runId, input.ownerKey)) ?? null;
      }
      throw Error('rein_flow_store_operation_invalid');
    },
    close() { db.close(); },
  };
}
