import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, open, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FLOW_CONTROLLER } from './flow-store.mjs';

// Plugin-owned continuation FlowStore on `openclaw/plugin-sdk/sqlite-runtime`.
// It implements the FlowStore interface in flow-store.mjs, with its own revision
// column for compare-and-set. The database is <stateDir>/rein-acp/continuation.sqlite,
// separate from retained summaries so Flow retention and summary deletion stay independent.

// Native TaskFlow prunes terminal Flows 7 days after they end; keep the same window.
export const FLOW_RETENTION_MS = 7 * 24 * 60 * 60_000;
export const TASKFLOW_IMPORT_MARKER = 'taskflow_import_v1';
const PRUNE_INTERVAL_MS = 60 * 60_000;

// The host-selected physical runtime entry stays stable across native loader capture copies.
export function flowStoreBackendUrlForRuntime(runtimeSource) {
  if (typeof runtimeSource !== 'string' || !isAbsolute(runtimeSource) || runtimeSource.includes('\0'))
    throw Error('rein_flow_store_runtime_source_required');
  return pathToFileURL(join(dirname(runtimeSource), 'flow-store-backend.mjs'));
}

// Only the delivery route fields the controller reads are stored, trimmed and with the channel and
// account ID lowercased as native normalizeDeliveryContext does for TaskFlow's requesterOrigin.
const origin = context => {
  if (!context) return undefined;
  const text = value => typeof value === 'string' ? value.trim() : value;
  const route = { channel: text(context.channel)?.toLowerCase?.(), to: text(context.to),
    accountId: text(context.accountId)?.toLowerCase?.(), threadId: text(context.threadId) };
  return Object.fromEntries(Object.entries(route).filter(([, value]) => value != null && value !== ''));
};

/**
 * @param importFrom optional { store, owners } — a FlowStore to copy from once (the native
 *   TaskFlow store) and a function returning the owner session keys to read. The import
 *   runs before the first operation, is guarded by a marker row, never overwrites a row
 *   and never writes to the source.
 */
export function createSqliteFlowStore({ stateDir, openSqliteWorkerStore, backendModuleUrl, clock = Date.now, logger, importFrom }) {
  let moduleUrl;
  try {
    moduleUrl = new URL(backendModuleUrl);
    if (moduleUrl.protocol !== 'file:' || moduleUrl.search || moduleUrl.hash) throw Error('invalid_backend_url');
    fileURLToPath(moduleUrl);
  } catch { throw Error('rein_flow_store_backend_module_url_required'); }
  let opening, ready, lastPrune = 0;
  async function connect() {
    if (!opening) opening = (async () => {
      const root = await realpath(stateDir);
      const directory = join(root, 'rein-acp');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      if ((await lstat(directory)).isSymbolicLink() || await realpath(directory) !== directory)
        throw Error('rein_flow_store_unsafe_directory');
      await chmod(directory, 0o700);
      const databasePath = join(directory, 'continuation.sqlite');
      let file;
      try { file = await open(databasePath, 'wx', 0o600); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      finally { await file?.close(); }
      const info = await lstat(databasePath);
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw Error('rein_flow_store_unsafe_file');
      await chmod(databasePath, 0o600);
      return openSqliteWorkerStore({ moduleUrl, databasePath, input: null });
    })().catch(error => { opening = undefined; throw error; });
    return opening;
  }
  const raw = async (type, input) => (await connect()).execute({ type, input });
  async function importOnce() {
    if (await raw('marker', { marker: TASKFLOW_IMPORT_MARKER })) return;
    if (!importFrom?.store) {
      // No native TaskFlow to read (a later OpenClaw): existing Flows were never imported.
      if (importFrom?.unavailable) logger?.warn?.('Continuation FlowStore has no import marker and native TaskFlow is unavailable; Flows from before the switch are not visible. Enable sqlite storage on a build with TaskFlow first.');
      return;
    }
    const owners = [...new Set(importFrom.owners())];
    const flows = [];
    for (const owner of owners)
      for (const flow of await importFrom.store.list(owner))
        if (flow.controllerId === FLOW_CONTROLLER && flow.syncMode === 'managed' && flow.ownerKey === owner) flows.push(flow);
    const result = await raw('import', { flows, owners: owners.length, marker: TASKFLOW_IMPORT_MARKER,
      now: clock(), retentionMs: FLOW_RETENTION_MS });
    // No owner sessions means nothing could be read; that is worth a warning, as malformed rows are.
    logger?.[result.malformed || !owners.length ? 'warn' : 'info']?.(`Continuation FlowStore imported native TaskFlow rows: ${result.imported} imported, ${result.existing} already present, ${result.expired} past retention, ${result.malformed} malformed (left in TaskFlow), from ${owners.length} owner sessions.`);
  }
  // Every operation waits for the one-time import, so no caller sees a partial store.
  // A failed import is retried by the next operation; nothing is served until it succeeds.
  const execute = async (type, input) => {
    if (!ready) ready = importOnce().catch(error => {
      ready = undefined;
      logger?.warn?.(`Continuation FlowStore import failed; no Flow operation is served until it succeeds: ${error.message}`);
      throw error;
    });
    await ready;
    if (clock() - lastPrune >= PRUNE_INTERVAL_MS) {
      lastPrune = clock();
      try { await raw('prune', { now: lastPrune }); } catch (error) { logger?.warn?.(`Continuation FlowStore prune deferred: ${error.message}`); }
    }
    return raw(type, input);
  };
  return {
    backend: 'sqlite',
    async create(ctx, { goal, stateJson, controllerId = FLOW_CONTROLLER, flowId = randomUUID() }) {
      const owner = typeof ctx?.sessionKey === 'string' ? ctx.sessionKey.trim() : '';
      if (!owner) throw Error('rein_flow_store_session_required');
      const now = clock();
      return execute('create', { retentionMs: FLOW_RETENTION_MS, flow: { flowId, ownerKey: owner,
        controllerId, revision: 1, status: 'waiting', goal, stateJson,
        requesterOrigin: origin(ctx.deliveryContext), createdAt: now, updatedAt: now } });
    },
    get: async (owner, flowId) => (await execute('get', { owner, flowId })) ?? undefined,
    list: owner => execute('list', { owner }),
    async apply(owner, flowId, expectedRevision, { status, ...patch }) {
      if (!['waiting', 'succeeded', 'failed'].includes(status)) throw Error(`rein_flow_store_status_unsupported: ${status}`);
      return execute('apply', { owner, flowId, expectedRevision, now: clock(), retentionMs: FLOW_RETENTION_MS, patch: { status, ...patch } });
    },
    // No native projection exists for a plugin-owned Flow. Attempts keep their exact
    // run and child references in stateJson.
    linkRun: undefined,
    importStatus: () => execute('marker', { marker: TASKFLOW_IMPORT_MARKER }),
    // Spawn ledger for the native RunControl (run-control.mjs). It shares this database but not
    // the Flow import gate: a failed TaskFlow import never hides run state.
    spawns: {
      record: entry => raw('spawn_record', entry),
      find: async (ownerKey, token, ownerAgentId) => (await raw('spawn_find', { ownerKey, token, ownerAgentId })) ?? undefined,
      // Unscoped read by run id, only to check a lifecycle fact's identities against its row.
      get: async runId => (await raw('spawn_get', { runId })) ?? undefined,
      settle: async input => (await raw('spawn_settle', input)) ?? undefined,
      evidence: async input => (await raw('spawn_evidence', input)) ?? undefined,
    },
    async close() {
      const pending = opening;
      opening = undefined; ready = undefined;
      const store = await pending?.catch(() => undefined);
      await store?.close();
    },
  };
}
