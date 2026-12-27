import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { deliveryConfig, openDelivery } from './activity-delivery.mjs';

const activityUuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const HOUR = 3600000;
const WINDOW = 90000;
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(value);
const digest = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const requireValid = condition => {
  if (!condition) throw new Error('activity_reminder_invalid');
};

// Calculate elapsed hours before the event, then use the event's wall clock for quiet hours.
// A fixed UTC offset would move the end of quiet hours on a daylight-saving transition.
function clockFor(zone) {
  requireValid(typeof zone === 'string' && /^(UTC|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/.test(zone));
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit' });
  return ms => {
    const hour = Number(clock.format(ms));
    return hour >= 9 && hour < 21;
  };
}

function nextAllowed(at, allowed) {
  if (allowed(at)) return at;
  let minute = at - at % 60000;
  for (let n = 0; n < 1440; n++) {
    minute += 60000;
    if (allowed(minute)) return minute;
  }
  throw new Error('activity_reminder_time_unresolved');
}

const canonicalTime = value => typeof value === 'string' && new Date(value).toISOString() === value;

function plan(state, snapshot, now) {
  const { startsAt, timeZone, spaceId, leadId, snooze } = snapshot;
  requireValid(snapshot.approved === true && snapshot.authorized === true &&
    snapshot.activeContributor === true && id(leadId) && snapshot.acceptedLeadId === leadId &&
    id(spaceId) && (!state.spaceId || spaceId === state.spaceId) &&
    canonicalTime(startsAt));
  const start = Date.parse(startsAt);
  const allowed = clockFor(timeZone);
  const rebuild = !state.slots || state.start !== start || state.zone !== timeZone;
  if (rebuild) {
    state.spaceId = spaceId;
    state.start = start;
    state.zone = timeZone;
    state.slots = [24, 2].map(hours => {
      const original = start - hours * HOUR;
      const due = nextAllowed(original, allowed);
      // Never enroll a past offset on initial activation or date changes.
      return { hours, due, skipped: original < now || due >= start };
    });
  }
  if (state.snooze) requireValid(snooze !== null);
  if (snooze !== null) {
    requireValid(id(snooze?.id) && snooze.minutes === 60 && snooze.authorized === true &&
      id(snooze.leadId) && [24, 2].includes(snooze.hours) && canonicalTime(snooze.startsAt));
    if (snooze.timeZone !== timeZone) clockFor(snooze.timeZone);
    // The backend attests the actor at authorization. Only the current accepted
    // lead can receive a dispatch, even if both changes happened between polls.
    const fingerprint = digest(snooze.id, snooze.hours, snooze.leadId, snooze.startsAt, snooze.timeZone);
    requireValid(!state.snooze || state.snooze === fingerprint);
    if ((rebuild || !state.snooze) && snooze.startsAt === startsAt && snooze.timeZone === timeZone) {
      const slot = state.slots.find(item => item.hours === snooze.hours);
      const delayed = nextAllowed(slot.due + HOUR, allowed);
      requireValid(delayed < start);
      slot.due = delayed;
    }
    // Changing the schedule does not restore the one-use allowance.
    state.snooze = fingerprint;
  }
  return state.slots.find(slot => !slot.skipped && now >= slot.due &&
    now < slot.due + WINDOW && now < start && allowed(now));
}

// Both the latest authority revision and the pre-I/O claim commit under one writer lock.
// After an uncertain send we only query the provider by key, never blindly repeat dispatch.
function claim(db, scope, snapshot, now, requiresProof) {
  requireValid(snapshot?.ok === true && Object.entries(scope).every(([k, v]) => snapshot[k] === v) &&
    Number.isSafeInteger(snapshot.revision) && snapshot.revision > 0);
  const key = digest(scope.workspaceId, scope.pilotId, scope.activityId);
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT data FROM activities WHERE key=?').get(key);
    let state = row ? JSON.parse(row.data) : {};
    const version = snapshot.revision;
    requireValid(!row || version >= state.version);
    const signature = digest(snapshot.status, snapshot.startsAt, snapshot.timeZone, snapshot.spaceId,
      snapshot.leadId, snapshot.acceptedLeadId, snapshot.authorized, snapshot.activeContributor,
      snapshot.approved, snapshot.snooze === null, snapshot.snooze?.id, snapshot.snooze?.leadId,
      snapshot.snooze?.hours, snapshot.snooze?.authorized, snapshot.snooze?.minutes,
      snapshot.snooze?.startsAt, snapshot.snooze?.timeZone);
    requireValid(state.version !== version || state.signature === signature);
    state.version = version;
    state.signature = signature;
    if (snapshot.status === 'cancelled') state.cancelled = true;
    let dispatch, invalid;
    if (!state.cancelled && snapshot.status === 'active') {
      // A denial must still advance the revision fence. Never persist a partially
      // calculated schedule or let an older authorized response undo a newer denial.
      const candidate = structuredClone(state);
      let slot;
      try {
        slot = plan(candidate, snapshot, now);
        state = candidate;
      } catch (error) { invalid = error; }
      if (slot) {
        // Reassigning a lead or updating metadata cannot resend an already claimed offset.
        const deliveryKey = digest(key, state.start, slot.hours);
        const result = db.prepare(`INSERT INTO deliveries(key,activity,status,claimed)
          VALUES(?,?,'uncertain',?) ON CONFLICT(key) DO NOTHING`).run(deliveryKey, key, now);
        if (result.changes) {
          if (requiresProof) db.prepare('INSERT INTO reminder_attempts(key) VALUES(?)').run(deliveryKey);
          dispatch = { ...scope, revision: version, spaceId: state.spaceId, leadId: snapshot.leadId,
            hours: slot.hours, dueAt: slot.due, expiresAt: Math.min(slot.due + WINDOW, state.start), deliveryKey };
        }
      }
    }
    const data = JSON.stringify(state);
    if (row?.data !== data) db.prepare('INSERT OR REPLACE INTO activities(key,data) VALUES(?,?)').run(key, data);
    db.exec('COMMIT');
    return { dispatch, invalid, activeState: !invalid && !state.cancelled && snapshot.status === 'active' ? data : undefined };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function record(db, deliveryKey, reply) {
  requireValid(reply?.ok === true && reply.deliveryKey === deliveryKey && id(reply.receiptId) &&
    ['accepted', 'delivered', 'rejected'].includes(reply.status));
  // A delayed acceptance cannot overwrite delivery or change the bound provider receipt.
  const result = db.prepare(`UPDATE deliveries SET status=?, receipt=?
    WHERE key=? AND status IN ('uncertain','accepted') AND (receipt IS NULL OR receipt=?)`)
    .run(reply.status, reply.receiptId, deliveryKey, reply.receiptId);
  requireValid(result.changes === 1);
}

export async function openReminderWorker({ stateDir, scopes, request, now, signal, warn, deliveryConfig }) {
  requireValid(isAbsolute(stateDir));
  const { DatabaseSync } = await import('node:sqlite');
  const dir = join(stateDir, 'rein-operations');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'activity-reminders.sqlite'));
  let transport;
  try {
    db.exec(`PRAGMA busy_timeout=1000;
    CREATE TABLE IF NOT EXISTS activities(key TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS deliveries(key TEXT PRIMARY KEY, activity TEXT NOT NULL,
      status TEXT NOT NULL, claimed INTEGER NOT NULL, receipt TEXT);
    CREATE TABLE IF NOT EXISTS reminder_attempts(key TEXT PRIMARY KEY, attempt TEXT UNIQUE, data TEXT);`);
    if (deliveryConfig) transport = await openDelivery({ db, config: deliveryConfig, request, now, signal });
  } catch (error) {
    db.close();
    throw error;
  }
  async function scan(scope) {
    const { workspaceId, pilotId, activityId } = scope;
    const key = digest(workspaceId, pilotId, activityId);
    const pending = db.prepare(`SELECT key FROM deliveries WHERE activity=?
      AND status IN ('uncertain','accepted') AND claimed >= ?`).all(key, now() - 24 * HOUR);
    const enabled = deliveryConfig?.activityId === activityId;
    let snapshot, latest;
    const current = revision => snapshot?.revision === revision &&
      latest !== undefined && db.prepare('SELECT data FROM activities WHERE key=?').get(key)?.data === latest;
    try {
      snapshot = await request('snapshot', scope);
      if (signal.aborted) return;
      const { dispatch: delivery, invalid, activeState } = claim(db, scope, snapshot, now(), enabled);
      if (invalid) throw invalid;
      latest = activeState;
      if (delivery && !signal.aborted && now() < delivery.expiresAt) {
        const reply = await request('dispatch', delivery);
        requireValid(!enabled || reply?.status !== 'delivered');
        record(db, delivery.deliveryKey, reply);
        if (enabled && reply.status === 'accepted') {
          const confirmed = await transport.deliver(scope, delivery, reply, current, clockFor(snapshot.timeZone));
          record(db, delivery.deliveryKey, confirmed);
        }
      }
    } catch { warn('Activity reminder authority or dispatch needs review'); }
    for (const { key: deliveryKey } of pending) {
      if (signal.aborted) return;
      try {
        const reply = await request('receipt', { ...scope, deliveryKey });
        const proof = db.prepare('SELECT data FROM reminder_attempts WHERE key=?').get(deliveryKey);
        if (!proof || (!proof.data && reply?.status !== 'delivered')) {
          record(db, deliveryKey, reply);
        } else if (enabled && proof.data && latest) {
          requireValid(reply?.ok === true && reply.deliveryKey === deliveryKey &&
            ['accepted', 'delivered'].includes(reply.status));
          record(db, deliveryKey, await transport.reconcile(scope, reply, current));
        }
      } catch { warn('Activity reminder receipt unresolved'); }
    }
  }
  return {
    async run() {
      if (signal.aborted) return;
      // The configured pilot is bounded. A slow receipt lookup for one activity
      // must not consume another activity's send window.
      await Promise.all(scopes.map(async scope => {
        try { await scan(scope); } catch { warn('Activity reminder ledger unavailable'); }
      }));
    },
    close() { db.close(); },
  };
}

// Only an operator-selected internal Slack profile supplies the origin. No agent tool,
// channel message or public event listing can enroll an activity or choose a recipient.
export function registerActivityReminders(api) {
  const config = api.pluginConfig?.activityReminders;
  if (config?.enabled !== true) return;
  const { profileId, workspaceId, pilotId, activityIds } = config;
  const profiles = api.pluginConfig.agentProfiles;
  const profile = profiles?.[profileId];
  const backend = profile?.foundationDb;
  requireValid(id(profileId) && profile?.capabilities === 'internal' && profile.platform === 'slack' &&
    backend?.enabled === true && id(workspaceId) && id(pilotId) &&
    backend.workspaces.some(w => w.platform === 'slack' && w.workspaceId === workspaceId) &&
    Array.isArray(activityIds) && activityIds.length > 0 && activityIds.length <= 10 &&
    activityIds.every(activityUuid) && new Set(activityIds).size === activityIds.length);
  const origin = new URL(process.env[backend.backendApiBaseUrlEnvVar]);
  requireValid(origin.protocol === 'https:' && !origin.username && !origin.password &&
    origin.pathname === '/' && !origin.search && !origin.hash);
  const caller = process.env.NORI_ACTIVITY_REMINDER_CALLER;
  const credential = process.env.NORI_ACTIVITY_REMINDER_CREDENTIAL;
  requireValid(id(caller) && credential?.trim().length >= 16 && Object.values(profiles).every(p =>
    process.env[p.foundationDb.agentCallerIdEnvVar]?.trim() !== caller &&
    process.env[p.foundationDb.agentCredentialEnvVar]?.trim() !== credential.trim() &&
    process.env[p.foundationDb.proposalConfirmationKeyEnvVar]?.trim() !== credential.trim()));
  const delivery = deliveryConfig(config, profiles, caller, credential.trim());
  const scopes = activityIds.map(activityId => ({ workspaceId, pilotId, activityId }));
  let worker, lifetime;
  api.registerService({
    apiVersion: 2,
    id: 'rein-activity-reminders',
    reload: { configPrefixes: ['plugins.entries.rein-operations'] },
    async start({ scheduler, stateDir, logger }) {
      if (worker) return;
      lifetime = scheduler.scope();
      const { signal } = lifetime;
      async function request(action, payload) {
        const attest = action === 'claim' || action === 'confirm';
        const response = await fetch(new URL('/api/agent/activity-reminders/' + action, origin), {
          method: 'POST', redirect: 'error', cache: 'no-store',
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
          headers: { 'content-type': 'application/json', 'x-rein-caller-id': attest ? delivery.actor : caller,
            authorization: 'Bearer ' + (attest ? delivery.secret : credential.trim()) },
          body: JSON.stringify(payload),
        });
        if (!response.ok || (attest && response.status !== 200)) {
          await response.body?.cancel();
          throw new Error('activity_reminder_unavailable');
        }
        return response.json();
      }
      try {
        worker = await openReminderWorker({ stateDir, scopes, signal, request, deliveryConfig: delivery,
          now: () => scheduler.now(), warn: message => logger.warn(message) });
        lifetime.schedule({ id: 'activity-reminders', delayMs: 0, everyMs: 30000, run: worker.run });
      } catch (error) {
        await lifetime.stop();
        worker?.close();
        worker = lifetime = undefined;
        throw error;
      }
    },
    async stop() {
      await lifetime?.stop();
      worker?.close();
      worker = lifetime = undefined;
    },
  });
}
