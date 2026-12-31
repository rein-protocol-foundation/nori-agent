import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createTrackingClient } from './task-tracking-client.mjs';
import { completeBaseline, matchesTrackingStatus, observedReceipt, openTrackingStore, readTrackingConfig, terminal, trackingBinding } from './task-tracking.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = code => { throw Error(`tracking_observer_${code}`); };
const destinations = ['unverified', 'sync_pending', 'observation_unavailable', 'conflict', 'synchronized'];
const fingerprint = status => hash(['task-sync', status]);

function optionsFor(args) {
  const [action, ...rest] = args;
  const extra = { subscribe: ['transitions', 'expires-at'], check: [], replay: [], ack: ['event'], cancel: [] };
  if (!Object.hasOwn(extra, action)) fail('action_invalid');
  const keys = ['config', 'task', 'operation', ...(action === 'subscribe' ? [] : ['subscription']), ...extra[action]];
  const { values } = parseArgs({ args: rest, options: Object.fromEntries(keys.map(k => [k, { type: 'string', multiple: true }])) });
  if (keys.some(k => values[k]?.length !== 1 || !values[k][0])) fail('arguments_invalid');
  return { action, ...Object.fromEntries(keys.map(k => [k, values[k][0]])) };
}

function subscribe(options, receipt) {
  const transitions = options.transitions.split(',');
  if (transitions.some(state => !destinations.includes(state)) || new Set(transitions).size !== transitions.length)
    fail('transitions_invalid');
  const expiresAt = options['expires-at'];
  if (!Number.isFinite(Date.parse(expiresAt)) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/.test(expiresAt)) fail('expiry_invalid');
  if (receipt.observer) {
    if (expiresAt !== receipt.observer.expiresAt || hash(transitions) !== hash(receipt.observer.transitions))
      fail('subscription_exists');
    return receipt.observer;
  }
  if (terminal(receipt)) fail('already_terminal');
  return { id: randomUUID(), binding: receipt.binding, transitions, expiresAt,
    cursor: receipt.history.length + 1, status: receipt.status, fingerprint: fingerprint(receipt.status),
    events: [], acknowledged: 0 };
}

// History consists of superseded snapshots. The current snapshot occupies the next slot.
// Start after the subscription baseline, including changes committed by ordinary reconcile.
function advance(receipt) {
  const observer = receipt.observer;
  const snapshots = [...receipt.history, receipt];
  if (observer.cursor > snapshots.length) fail('history_truncated');
  while (observer.cursor < snapshots.length) {
    const snapshot = snapshots[observer.cursor++];
    const after = snapshot.status === 'synchronized' && !completeBaseline(receipt.before)
      ? 'unverified' : snapshot.status;
    const next = fingerprint(after);
    if (observer.fingerprint === next) continue;
    const before = observer.status;
    if (observer.transitions.includes(after)) {
      const id = hash([observer.id, observer.binding, receipt.operationId, observer.cursor, before, after]);
      const evidence = ['observation_unavailable', 'unverified'].includes(after) ? { available: false } : {
        available: true,
        githubMatches: matchesTrackingStatus(snapshot.observed.github, receipt.desired.github),
        linearMatches: matchesTrackingStatus(snapshot.observed.linear, receipt.desired.linear),
      };
      observer.events.push({ id, before, after, observedAt: snapshot.at ?? snapshot.updatedAt, evidence });
    }
    observer.status = after;
    observer.fingerprint = next;
  }
}

export async function runSyncObserver(args, { fetchImpl, env } = {}) {
  const options = optionsFor(args);
  const { action, operation, task: taskId } = options;
  const path = resolve(options.config);
  const config = readTrackingConfig(path);
  const task = config.tasks.find(item => item.id === taskId);
  if (!task) fail('unknown_task');
  const store = openTrackingStore(config.stateDir);
  try {
    let receipt = store.records[operation];
    if (!receipt || receipt.operationId !== operation || receipt.taskId !== taskId ||
        receipt.binding !== trackingBinding(config, task)) fail('scope_mismatch');
    const observer = structuredClone(action === 'subscribe' ? subscribe(options, receipt) : receipt.observer);
    if (!observer || observer.binding !== receipt.binding ||
        (action !== 'subscribe' && observer.id !== options.subscription)) fail('subscription_mismatch');

    const checkAuthority = () => {
      if (hash(readTrackingConfig(path)) !== hash(config)) fail('authority_changed');
      if (action !== 'cancel' && Date.now() >= Date.parse(observer.expiresAt)) fail('expired');
    };
    checkAuthority();
    if (action === 'cancel') {
      observer.cancelled = true;
      store.save({ ...receipt, observer }, { checkAuthority });
      return { stopped: 'cancelled' };
    }
    if (observer.cancelled) return { stopped: 'cancelled' };
    if (action === 'check' && terminal(observer)) return { stopped: 'terminal', events: [] };

    // Only expose the adapter's two read capabilities. No polling or mutation path.
    const { authorize, read } = createTrackingClient(config, { checkAuthority, fetchImpl, env });
    await authorize();
    checkAuthority();
    if (action === 'subscribe') {
      if (!receipt.observer) store.save({ ...receipt, observer }, { checkAuthority });
      return { subscription: observer.id, expiresAt: observer.expiresAt };
    }
    if (action === 'replay') {
      // Already queued events bypass advance(). Keep the original ID and
      // position for ack without rewriting a legacy queue or its subscription.
      const events = observer.events.slice(observer.acknowledged);
      if (completeBaseline(receipt.before)) return { events };
      return { events: events.map(event => event.after === 'synchronized'
        ? { ...event, after: 'unverified', evidence: { available: false } } : event) };
    }
    if (action === 'ack') {
      const index = observer.events.findIndex(event => event.id === options.event);
      if (index < 0 || index > observer.acknowledged) fail('ack_out_of_order');
      if (index === observer.acknowledged) {
        observer.acknowledged++;
        store.save({ ...receipt, observer }, { checkAuthority });
      }
      return { acknowledged: observer.acknowledged };
    }

    if (!terminal(receipt)) {
      const observed = await read(task, { allowUnavailable: true, withHistory: true, baseline: receipt.before });
      receipt = observedReceipt(receipt, observed, new Date().toISOString());
    }
    checkAuthority();
    const start = observer.events.length;
    store.save({ ...receipt, observer }, { finalize: advance, checkAuthority });
    return { status: observer.status, stopped: terminal(observer) ? 'terminal' : null,
      events: observer.events.slice(start), unread: observer.events.length - observer.acknowledged };
  } finally { store.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runSyncObserver(process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(error => {
    console.error(/^tracking_[a-z0-9_]+$/.test(error.message) ? error.message : 'tracking_observer_failed');
    process.exitCode = 1;
  });
}
