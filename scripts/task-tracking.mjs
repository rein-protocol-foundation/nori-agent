import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { resolve, join, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTrackingClient } from './task-tracking-client.mjs';

const fail = code => { throw Error(`tracking_${code}`); };
const text = (v, max = 200) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= max;
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const terminal = receipt => ['synchronized', 'conflict'].includes(receipt.status);

export function validateTrackingConfig(raw) {
  if (!object(raw) || raw.version !== 1 || raw.nativeSync !== true || typeof raw.stateDir !== 'string' || !isAbsolute(raw.stateDir)) fail('config_invalid');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const shared = resolve(root, 'workspace');
  const stateDir = resolve(raw.stateDir);
  if (stateDir === shared || stateDir.startsWith(`${shared}/`) || stateDir === resolve(root)) fail('state_must_be_private');
  let ancestor = stateDir;
  while (!existsSync(ancestor) && ancestor !== dirname(ancestor)) ancestor = dirname(ancestor);
  const actual = realpathSync(ancestor);
  const actualShared = realpathSync(shared);
  if (actual === actualShared || actual.startsWith(`${actualShared}/`)) fail('state_must_be_private');
  if (!object(raw.actor) || !['nori', 'delegated'].includes(raw.actor.mode)) fail('actor_required');
  if (raw.actor.mode === 'delegated' && (!text(raw.actor.grantId) || !text(raw.actor.principalId) ||
      !Number.isFinite(Date.parse(raw.actor.expiresAt)))) fail('delegation_required');
  for (const p of ['github', 'linear']) {
    if (!object(raw[p]) || !/^[A-Z][A-Z0-9_]{0,127}$/.test(raw[p].tokenEnv ?? '') || !text(raw[p].actorId)) fail('account_invalid');
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(raw.github.repository ?? '') || !/^\d+$/.test(raw.github.actorId) ||
      !uuid(raw.linear.actorId) || !uuid(raw.linear.teamId) || !['api-key', 'oauth'].includes(raw.linear.auth)) fail('account_invalid');
  if (!object(raw.statuses) || !Object.keys(raw.statuses).length || Object.keys(raw.statuses).length > 30) fail('statuses_invalid');
  const stateIds = new Set();
  for (const [name, s] of Object.entries(raw.statuses)) {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name) || !uuid(s?.linearStateId) || stateIds.has(s.linearStateId) ||
        !['open', 'closed'].includes(s.githubState) ||
        (s.githubState === 'closed' && !['completed', 'not_planned'].includes(s.githubReason)) ||
        (s.githubState === 'open' && s.githubReason != null)) fail('statuses_invalid');
    stateIds.add(s.linearStateId);
  }
  if (!Array.isArray(raw.tasks) || !raw.tasks.length || raw.tasks.length > 1000) fail('tasks_invalid');
  const ids = new Set(), gh = new Set(), li = new Set();
  for (const t of raw.tasks) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(t?.id ?? '') || !uuid(t.linearIssue) ||
        !Number.isSafeInteger(t.githubIssue) || t.githubIssue < 1 || t.audienceApproved !== true ||
        ids.has(t.id) || gh.has(t.githubIssue) || li.has(t.linearIssue)) fail('task_pair_invalid');
    ids.add(t.id); gh.add(t.githubIssue); li.add(t.linearIssue);
  }
  const timeoutMs = raw.timeoutMs ?? 10000, pollAttempts = raw.pollAttempts ?? 3, pollIntervalMs = raw.pollIntervalMs ?? 1000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000 ||
      !Number.isInteger(pollAttempts) || pollAttempts < 1 || pollAttempts > 10 ||
      !Number.isInteger(pollIntervalMs) || pollIntervalMs < 0 || pollIntervalMs > 5000) fail('bounds_invalid');
  return { ...raw, stateDir, timeoutMs, pollAttempts, pollIntervalMs };
}

export function desiredStatus(config, name) {
  const status = Object.hasOwn(config.statuses, name) ? config.statuses[name] : undefined;
  if (!status) fail('unknown_status');
  return { linear: { state: status.linearStateId }, github: { state: status.githubState, reason: status.githubReason ?? null } };
}
const matches = (side, wanted) => side.state === wanted.state && (!('reason' in wanted) || side.reason === wanted.reason);
const unchanged = (side, original) => JSON.stringify(side) === JSON.stringify(original);

// A durable receipt is not an alternative task scheduler. Native tasks/runs remain authoritative.
export function openTrackingStore(directory) {
  if (existsSync(directory) && lstatSync(directory).isSymbolicLink()) fail('state_symlink');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory() || (lstatSync(directory).mode & 0o077) !== 0) fail('state_permissions');
  const lock = join(directory, '.writer-lock');
  const file = join(directory, 'receipts.json');
  if (existsSync(file) && (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile())) fail('state_symlink');
  if (existsSync(file) && (lstatSync(file).mode & 0o077) !== 0) fail('state_permissions');
  try { mkdirSync(lock, { mode: 0o700 }); } catch { fail('store_locked'); }
  let records;
  try {
    records = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    if (!object(records)) fail('store_invalid');
    records = Object.assign(Object.create(null), records);
  } catch (error) { rmSync(lock, { recursive: true }); throw error; }
  return {
    records,
    save(receipt) {
      records[receipt.operationId] = receipt;
      const temp = join(directory, `.receipts-${randomUUID()}.tmp`);
      try { writeFileSync(temp, JSON.stringify(records, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); renameSync(temp, file); }
      finally { rmSync(temp, { force: true }); }
    },
    close() { rmSync(lock, { recursive: true }); },
  };
}

export async function trackTask({ config, client, store, action, taskId, status, source = 'linear', operationId,
  sleep = ms => new Promise(r => setTimeout(r, ms)), clock = () => new Date().toISOString() }) {
  if (!['inspect', 'set', 'reconcile', 'retry'].includes(action) || !['linear', 'github'].includes(source)) fail('action_invalid');
  const task = config.tasks.find(t => t.id === taskId);
  if (!task) fail('unknown_task');
  await client.authorize();
  const binding = digest({ task, github: config.github, linear: config.linear, actor: config.actor, statuses: config.statuses });
  if (action === 'inspect') {
    const observed = await client.read(task);
    const name = Object.keys(config.statuses).find(k => config.statuses[k].linearStateId === observed.linear.state);
    return { taskId, status: name && matches(observed.github, desiredStatus(config, name).github) ? 'synchronized' : 'drift',
      linearStatus: name ?? 'unmapped', observed, precision: 'github-open-closed; detailed-workflow-remains-in-linear' };
  }
  if (!text(operationId, 128) || !/^[a-zA-Z0-9_-]+$/.test(operationId)) fail('operation_id_required');
  let receipt = Object.hasOwn(store.records, operationId) ? store.records[operationId] : undefined;
  if (action === 'set') {
    const desired = desiredStatus(config, status);
    // Github's open state cannot specify which of several Linear active states to choose.
    if (source === 'github' && Object.keys(config.statuses).filter(k =>
      matches(desiredStatus(config, k).github, desired.github)).length > 1) fail('ambiguous_github_status_use_linear');
    if (receipt) {
      if (receipt.binding !== binding || receipt.statusName !== status || receipt.source !== source) fail('operation_id_reused');
      // Repeating the same operation only observes; it never repeats an uncertain write.
      action = 'reconcile';
    } else {
      if (Object.values(store.records).some(r => r.taskId === taskId && !terminal(r))) fail('pending_operation_exists');
      receipt = { operationId, taskId, binding, source, statusName: status, desired,
        before: await client.read(task), status: 'prepared', createdAt: clock(), updatedAt: clock() };
      store.save(receipt);
    }
  } else if (!receipt || receipt.binding !== binding || receipt.taskId !== taskId) fail('receipt_scope_mismatch');
  if (terminal(receipt)) return receipt;
  if (action === 'set' || action === 'retry') {
    const now = await client.read(task);
    const opposite = receipt.source === 'linear' ? 'github' : 'linear';
    if ((!matches(now[receipt.source], receipt.desired[receipt.source]) && !unchanged(now[receipt.source], receipt.before[receipt.source])) ||
        (!matches(now[opposite], receipt.desired[opposite]) && !unchanged(now[opposite], receipt.before[opposite]))) {
      receipt = { ...receipt, status: 'conflict', observed: now, updatedAt: clock() }; store.save(receipt); return receipt;
    }
    if (!matches(now[receipt.source], receipt.desired[receipt.source])) {
      // Save intent before networking so crashes/timeouts can be reconciled without blind replay.
      receipt = { ...receipt, status: 'write_unknown', updatedAt: clock() }; store.save(receipt);
      try { await client.write(task, receipt.source, receipt.desired); }
      catch (error) {
        receipt.error = /^tracking_[a-z0-9_]+$/.test(error.message) ? error.message : 'tracking_write_unconfirmed';
        store.save(receipt); return receipt;
      }
    }
  }
  for (let i = 0; i < config.pollAttempts; i++) {
    let observed;
    try { observed = await client.read(task); }
    catch {
      receipt = { ...receipt, status: 'observation_unavailable', updatedAt: clock() }; store.save(receipt); return receipt;
    }
    const done = matches(observed.linear, receipt.desired.linear) && matches(observed.github, receipt.desired.github);
    const conflict = ['linear', 'github'].some(p => !matches(observed[p], receipt.desired[p]) && !unchanged(observed[p], receipt.before[p]));
    receipt = { ...receipt, observed, status: done ? 'synchronized' : conflict ? 'conflict' : 'sync_pending', updatedAt: clock() };
    delete receipt.error;
    store.save(receipt);
    if (done || conflict) return receipt;
    if (i + 1 < config.pollAttempts) await sleep(config.pollIntervalMs);
  }
  return receipt;
}

export async function main(args = process.argv.slice(2)) {
  if (args.includes('--help')) {
    console.log('task-tracking <inspect|set|reconcile|retry> --config PRIVATE.json --task ID [--status NAME --source linear|github --operation ID --apply]\nset/retry require --apply. reconcile only reads remote state. Native Linear/GitHub Issue Sync must already be configured.');
    return;
  }
  const action = args.shift(), options = {};
  while (args.length) {
    const key = args.shift();
    if (!['--config', '--task', '--status', '--source', '--operation', '--apply'].includes(key) || Object.hasOwn(options, key)) fail('arguments_invalid');
    options[key] = key === '--apply' ? true : args.shift();
    if (options[key] === undefined) fail('arguments_invalid');
  }
  if (!options['--config']) fail('config_required');
  const config = validateTrackingConfig(JSON.parse(readFileSync(resolve(options['--config']), 'utf8')));
  if (['set', 'retry'].includes(action) && options['--apply'] !== true) fail('apply_required');
  const store = openTrackingStore(config.stateDir);
  try {
    const result = await trackTask({ config, client: createTrackingClient(config), store, action,
      taskId: options['--task'], status: options['--status'], source: options['--source'], operationId: options['--operation'] });
    console.log(JSON.stringify(result, null, 2));
    if (!['synchronized'].includes(result.status)) process.exitCode = 2;
  } finally { store.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(/^tracking_[a-z0-9_]+$/.test(error.message) ? error.message : 'tracking_failed'); process.exitCode = 1; });
}
