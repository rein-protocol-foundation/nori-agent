import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import plugin from '../plugins/rein-operations/index.ts';
import { openReminderWorker } from '../plugins/rein-operations/activity-reminders.mjs';

const hour = 3600000;
const start = Date.parse('2030-01-11T02:00:00.000Z'); // 18:00 PST
const scope = { workspaceId: 'team', pilotId: 'pilot', activityId: '20000000-0000-4000-8000-000000000001' };
const active = { ...scope, ok: true, revision: 1, approved: true, status: 'active', authorized: true,
  leadId: 'U1', acceptedLeadId: 'U1', activeContributor: true, spaceId: 'space',
  startsAt: new Date(start).toISOString(), timeZone: 'America/Los_Angeles', snooze: null };
const receipt = ({ deliveryKey }, status = 'delivered') => ({ ok: true, deliveryKey, receiptId: 'r1', status });
const snooze = { id: 's1', hours: 24, minutes: 60, leadId: 'U1', authorized: true,
  startsAt: active.startsAt, timeZone: active.timeZone };

function directory(t) {
  const path = mkdtempSync(join(tmpdir(), 'synthetic-reminders-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function rows(dir) {
  const db = new DatabaseSync(join(dir, 'rein-operations', 'activity-reminders.sqlite'), { readOnly: true });
  try { return db.prepare('SELECT key, status, receipt FROM deliveries ORDER BY claimed').all(); }
  finally { db.close(); }
}
async function fixture(t, initial = {}) {
  const dir = directory(t);
  const calls = [], warnings = [];
  const f = {
    dir, warnings, calls, snapshot: { ...active, ...initial }, now: start - 30 * hour,
    deliver: payload => receipt(payload), lookup: payload => receipt(payload),
    sent: () => calls.filter(([method]) => method === 'dispatch').map(([, body]) => body),
    revise(fields) { Object.assign(f.snapshot, fields); f.snapshot.revision++; },
    async open() {
      return openReminderWorker({ scopes: [scope], stateDir: dir, now: () => f.now,
        signal: new AbortController().signal, warn: m => warnings.push(m),
        async request(action, data) {
          calls.push([action, data]);
          if (action === 'snapshot') return structuredClone(f.snapshot);
          if (action === 'dispatch') return f.deliver(data);
          assert.equal(action, 'receipt');
          return f.lookup(data);
        } });
    },
    async restart() { f.worker?.close(); f.worker = await f.open(); },
    async at(ms) { f.now = ms; await f.worker.run(); },
  };
  await f.restart();
  t.after(() => f.worker.close());
  return f;
}

test('one approved activity automatically gets both offsets, with stable keys across workers and restarts', async t => {
  const f = await fixture(t);
  await f.at(start - 25 * hour);
  await f.at(start - 24 * hour - 1);
  assert.equal(f.sent().length, 0);
  const other = await f.open();
  try { await Promise.all([f.at(start - 24 * hour), other.run()]); } finally { other.close(); }
  await f.restart();
  await f.at(start - 24 * hour + 30000);
  await f.at(start - 2 * hour - 1);
  assert.equal(f.sent().length, 1);
  await f.at(start - 2 * hour);
  // Shared Foundation fixture, also exercised against its disposable PostgreSQL schema.
  assert.equal(f.sent()[0].deliveryKey, '8a78a5de524734e820e3151437f84d48488acde5fc688f5adb512651cd836bb6');
  const hash = (...v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
  for (const [i, hours] of [24, 2].entries()) {
    const dueAt = start - hours * hour;
    assert.deepEqual(f.sent()[i], { ...scope, hours, revision: 1, spaceId: active.spaceId, leadId: active.leadId,
      dueAt, expiresAt: dueAt + 90000, deliveryKey: hash(hash(scope.workspaceId, scope.pilotId, scope.activityId), start, hours) });
  }
  assert.deepEqual(rows(f.dir).map(row => row.status), ['delivered', 'delivered']);
  assert.deepEqual(f.warnings, []);
});

test('21:00 starts quiet, 09:00 ends it in the activity zone, including a DST transition', async t => {
  // First offset at 21:00 PST the night before spring forward, end of quiet at 09:00 PDT.
  const due = Date.parse('2030-03-10T05:00:00Z');
  const resume = Date.parse('2030-03-10T16:00:00Z');
  const f = await fixture(t, { startsAt: new Date(due + 24 * hour).toISOString() });
  await f.at(due - hour);
  await f.at(due);
  await f.at(resume - 1);
  assert.equal(f.sent().length, 0);
  await f.restart();
  await f.at(resume);
  assert.equal(f.sent()[0].dueAt, resume);
  const tokyo = await fixture(t, { timeZone: 'Asia/Tokyo' });
  await tokyo.at(start - 25 * hour);
  await tokyo.at(start - 24 * hour);
  assert.equal(tokyo.sent().length, 1);
});

test('quiet slot that would wake at or after start expires without backfill', async t => {
  const f = await fixture(t, { startsAt: '2030-01-11T16:00:00.000Z' });
  for (const time of ['13:00', '14:00', '16:00', '17:00']) await f.at(Date.parse('2030-01-11T' + time + ':00Z'));
  assert.deepEqual(f.sent(), []);
});

test('one verified one-hour snooze survives restart and cannot be repeated on either slot', async t => {
  const f = await fixture(t);
  await f.at(start - 26 * hour);
  f.revise({ snooze });
  await f.at(start - 25 * hour);
  await f.restart();
  await f.at(start - 24 * hour);
  await f.at(start - 23 * hour - 1);
  assert.deepEqual(f.sent(), []);
  await f.at(start - 23 * hour);
  assert.equal(f.sent()[0].dueAt, start - 23 * hour);
  f.revise({ snooze: { ...snooze, id: 's2', hours: 2 } });
  await f.at(start - 2 * hour);
  await f.at(start - hour);
  assert.equal(f.sent().length, 1);
  assert.ok(f.warnings.length);
});

test('absent authority, cross-scope snapshots, invalid zones and malformed snoozes cannot dispatch', async t => {
  for (const bad of [{ approved: false }, { authorized: false }, { activeContributor: false },
    { acceptedLeadId: 'U_B' }, { spaceId: null }, { workspaceId: 'T_OTHER' }, { pilotId: 'other' },
    { activityId: 'other' }, { ok: false }, { timeZone: 'unknown' }, { startsAt: '2030-01-11' },
    { snooze: undefined }, { snooze: { ...snooze, minutes: 30 } }, { snooze: { ...snooze, leadId: '' } },
    { snooze: { ...snooze, startsAt: undefined } }, { snooze: { ...snooze, timeZone: 'unknown' } },
    { snooze: { ...snooze, authorized: false } }]) {
    const f = await fixture(t, bad);
    await f.at(start - 25 * hour);
    await f.at(start - 24 * hour);
    await f.at(start - 23 * hour);
    assert.deepEqual(f.sent(), [], JSON.stringify(bad));
    assert.ok(f.warnings.length);
  }
});

test('a cancellation tombstone survives restart, stale reads and a later active snapshot', async t => {
  const f = await fixture(t);
  await f.at(start - 25 * hour);
  await f.at(start - 24 * hour);
  f.revise({ status: 'cancelled' });
  await f.at(start - 3 * hour);
  await f.restart();
  f.snapshot = { ...active };
  await f.at(start - 2 * hour);
  f.snapshot.revision = 3;
  await f.at(start - 2 * hour + 1000);
  assert.deepEqual(f.sent().map(d => d.hours), [24]);
});

test('pending handoff and stale revisions stop work until the verified replacement accepts', async t => {
  const f = await fixture(t);
  await f.at(start - 25 * hour);
  f.revise({ status: 'handoff_pending' });
  await f.at(start - 24 * hour);
  f.snapshot = { ...active };
  await f.at(start - 24 * hour + 1000);
  f.snapshot = { ...active, revision: 3, leadId: 'U_B' };
  await f.at(start - 3 * hour);
  f.revise({ acceptedLeadId: 'U_B' });
  await f.at(start - 2 * hour);
  assert.deepEqual(f.sent().map(d => [d.hours, d.leadId]), [[2, 'U_B']]);
});

test('older active reads stay blocked after access is revoked or the space binding changes', async t => {
  for (const change of [{ authorized: false }, { spaceId: 'G_OTHER' }]) {
    const f = await fixture(t);
    await f.at(start - 25 * hour);
    f.revise(change);
    await f.at(start - 24 * hour);
    await f.restart();
    f.snapshot = { ...active };
    await f.at(start - 24 * hour + 1000);
    assert.deepEqual(f.sent(), []);
  }
});

test('rescheduling removes obsolete offsets, initial late reads and missed windows do not replay', async t => {
  const f = await fixture(t);
  await f.at(start - 25 * hour);
  f.revise({ startsAt: new Date(start + 48 * hour).toISOString() });
  await f.at(start - 24 * hour);
  await f.at(start - 2 * hour);
  await f.at(start + 24 * hour);
  assert.deepEqual(f.sent().map(d => d.hours), [24]);
  const late = await fixture(t);
  await late.at(start - 24 * hour + 1);
  await late.at(start - 2 * hour + 90000);
  await late.at(start + hour);
  assert.deepEqual(late.sent(), []);
});

test('uncertain dispatch and acceptance use receipt lookup only, including after cancellation', async t => {
  const f = await fixture(t);
  f.deliver = () => { throw new Error('private transport error'); };
  await f.at(start - 25 * hour);
  await f.at(start - 24 * hour);
  assert.equal(rows(f.dir)[0].status, 'uncertain');
  await f.restart();
  f.lookup = p => receipt({ ...p, deliveryKey: 'wrong' });
  await f.at(start - 24 * hour + 10000);
  assert.equal(rows(f.dir)[0].status, 'uncertain');
  f.lookup = p => receipt(p, 'accepted');
  await f.at(start - 24 * hour + 20000);
  assert.equal(rows(f.dir)[0].status, 'accepted');
  f.revise({ status: 'cancelled' });
  f.lookup = p => ({ ...receipt(p), receiptId: 'unrelated' });
  await f.at(start - 24 * hour + 30000);
  assert.equal(rows(f.dir)[0].status, 'accepted');
  f.lookup = receipt;
  await f.at(start - 24 * hour + 40000);
  assert.equal(rows(f.dir)[0].status, 'delivered');
  assert.equal(f.sent().length, 1);
  assert.ok(!JSON.stringify(f.warnings).includes('private'));
});

function register(t, changes = {}) {
  const env = {
    PILOT_BACKEND: 'https://backend.invalid', PILOT_CALLER: 'internal', PILOT_CREDENTIAL: 'synthetic-internal-credential',
    PILOT_SIGN: 'synthetic-proposal-signing-credential',
    NORI_ACTIVITY_REMINDER_CALLER: 'fixture-service',
    NORI_ACTIVITY_REMINDER_CREDENTIAL: 'synthetic-reminder-credential',
    ...changes.env,
  };
  for (const [key, value] of Object.entries(env)) {
    const prior = process.env[key];
    process.env[key] = value;
    t.after(() => { if (prior === undefined) delete process.env[key]; else process.env[key] = prior; });
  }
  const services = [], tools = [];
  const profile = { platform: 'slack', accountId: 'default', capabilities: 'internal',
    foundationDb: { enabled: true, backendApiBaseUrlEnvVar: 'PILOT_BACKEND', agentCallerIdEnvVar: 'PILOT_CALLER',
      agentCredentialEnvVar: 'PILOT_CREDENTIAL', proposalConfirmationKeyEnvVar: 'PILOT_SIGN',
      workspaces: [{ platform: 'slack', workspaceId: scope.workspaceId, nativeChannelIds: ['C_TEST'] }],
      proposalChannelIds: ['C_TEST'], boardChannelIds: ['C_TEST'] }, ...changes.profile };
  const activityReminders = { enabled: true, profileId: 'main', workspaceId: scope.workspaceId, pilotId: scope.pilotId,
    activityIds: [scope.activityId], ...changes.config };
  plugin.register({ pluginConfig: { agentProfiles: { main: profile }, activityReminders,
    proposalReviewPilot: changes.review },
    registerTool(tool, options) { tools.push(...options.names); changes.observe?.(tool); },
    registerService(service) { services.push(service); }, on() {} });
  assert.equal(tools.some(name => /remind|simulate/.test(name)), false);
  return services;
}

test('disabled service registers nothing and rejects shared credentials, community or unapproved scope', t => {
  assert.deepEqual(register(t, { config: { enabled: false } }), []);
  for (const changes of [{ env: { NORI_ACTIVITY_REMINDER_CREDENTIAL: '' } },
    { env: { NORI_ACTIVITY_REMINDER_CREDENTIAL: 'synthetic-internal-credential' } },
    { env: { NORI_ACTIVITY_REMINDER_CALLER: 'internal' } },
    { config: { workspaceId: 'T_OTHER' } }, { config: { pilotId: '' } },
    { config: { activityIds: [] } }, { config: { activityIds: ['a', 'a'] } },
    { profile: { capabilities: 'community' } }]) {
    assert.throws(() => register(t, changes), /activity_reminder_invalid/);
  }
});

test('real profile registration binds the gateway scheduler, authenticated API and durable lookup', async t => {
  const dir = directory(t);
  let registration;
  const [service] = register(t, { observe: tool => { registration = tool; } });
  const status = registration.create({ agentId: 'main', messageChannel: 'slack', agentAccountId: 'default',
    nativeChannelId: 'C_TEST', requesterSenderId: 'U1', assertInvocationCurrent() {} })
    .find(tool => tool.name === 'rein_status');
  const { details } = await status.execute('fixture', {});
  assert.equal(details.activityReminders, 'configured-only');
  assert.equal(details.automationEnabled, true);
  assert.ok(!JSON.stringify(details).includes(scope.activityId));
  assert.equal(service.apiVersion, 2);
  const calls = [], warnings = [];
  const controller = new AbortController();
  let now = start - 25 * hour, task;
  const scheduler = { now: () => now, signal: controller.signal, scope() { return this; },
    schedule(options) { task = options; }, async stop() { controller.abort(); } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: url.href, body, init });
    const response = url.pathname.endsWith('/snapshot') ? active :
      receipt(body, url.pathname.endsWith('/dispatch') ? 'accepted' : 'delivered');
    return Response.json(response);
  });
  await service.start({ stateDir: dir, scheduler, logger: { warn: m => warnings.push(m) } });
  assert.equal(task.everyMs, 30000);
  await task.run();
  now = start - 24 * hour;
  await task.run();
  assert.equal(rows(dir)[0].status, 'accepted');
  await task.run();
  assert.equal(rows(dir)[0].status, 'delivered');
  await service.stop();
  await task.run();
  assert.deepEqual(calls.map(c => c.url), ['snapshot', 'snapshot', 'dispatch', 'snapshot', 'receipt']
    .map(path => 'https://backend.invalid/api/agent/activity-reminders/' + path));
  assert.deepEqual(calls[0].body, scope);
  assert.deepEqual(calls[4].body, { ...scope, deliveryKey: calls[2].body.deliveryKey });
  for (const { init } of calls) {
    assert.equal(init.headers['x-rein-caller-id'], 'fixture-service');
    assert.equal(init.headers.authorization, 'Bearer synthetic-reminder-credential');
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'POST');
    assert.equal(init.signal.aborted, true);
  }
  assert.deepEqual(warnings, []);
});

test('shutdown while a snapshot is in flight cannot start a new dispatch', async t => {
  const [service] = register(t);
  const dir = directory(t), controller = new AbortController();
  let run, now = start - 25 * hour;
  const scheduler = { now: () => now, signal: controller.signal, scope() { return this; },
    schedule(opts) { run = opts.run; }, async stop() { controller.abort(); } };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 2) controller.abort();
    return Response.json(active);
  });
  await service.start({ stateDir: dir, scheduler, logger: { warn() {} } });
  await run();
  now = start - 24 * hour;
  await run();
  assert.equal(calls, 2);
  assert.deepEqual(rows(dir), []);
  await service.stop();
});

test('an approved snooze observed just after the deadline still delays once and respects quiet hours', async t => {
  const f = await fixture(t, { startsAt: '2030-01-11T04:00:00.000Z' }); // 20:00 PST
  const due = Date.parse('2030-01-10T04:00:00.000Z');
  await f.at(due - 10000);
  f.revise({ snooze: { ...snooze, startsAt: f.snapshot.startsAt } });
  await f.at(due + 10000);
  await f.at(due + hour);
  await f.at(due + 13 * hour - 1);
  assert.deepEqual(f.sent(), []);
  await f.at(due + 13 * hour);
  assert.equal(f.sent()[0].dueAt, due + 13 * hour);
});

test('a provider rejection is terminal and never requeued by handoff, retry or restart', async t => {
  const f = await fixture(t);
  f.deliver = p => receipt(p, 'rejected');
  await f.at(start - 25 * hour);
  await f.at(start - 24 * hour);
  await f.restart();
  f.revise({ leadId: 'U_B', acceptedLeadId: 'U_B' });
  await f.at(start - 24 * hour + 1);
  assert.equal(f.sent().length, 1);
  assert.equal(rows(f.dir)[0].status, 'rejected');
  assert.ok(f.calls.every(([method]) => method !== 'receipt'));
});

test('a snooze first seen after a date or zone change consumes the allowance without delaying new slots', async t => {
  for (const change of [{ startsAt: new Date(start + 48 * hour).toISOString() }, { timeZone: 'America/Denver' }]) {
    const f = await fixture(t);
    await f.at(start - 28 * hour);
    f.revise({ snooze, ...change });
    await f.at(start - 27 * hour);
    await f.restart();
    const next = Date.parse(f.snapshot.startsAt);
    await f.at(next - 24 * hour);
    assert.deepEqual(f.sent().map(d => d.dueAt), [next - 24 * hour]);
    f.revise({ snooze: { ...snooze, ...change, id: 'another', hours: 2 } });
    await f.at(next - 3 * hour);
    await f.at(next - hour);
    assert.equal(f.sent().length, 1);
    assert.ok(f.warnings.length);
  }
});

test('an unseen authorized snooze remains on the same schedule after an accepted handoff', async t => {
  const f = await fixture(t);
  await f.at(start - 27 * hour);
  f.revise({ snooze, leadId: 'U_B', acceptedLeadId: 'U_B' });
  await f.at(start - 25 * hour);
  await f.restart();
  await f.at(start - 24 * hour);
  assert.deepEqual(f.sent(), []);
  await f.at(start - 23 * hour);
  await f.at(start - 2 * hour);
  assert.deepEqual(f.sent().map(d => [d.dueAt, d.leadId]), [[start - 23 * hour, 'U_B'], [start - 2 * hour, 'U_B']]);
  assert.deepEqual(f.warnings, []);
});

test('proposal review and activity reminders can be configured independently on one internal profile', t => {
  const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-operations/openclaw.plugin.json', import.meta.url)));
  for (const key of ['proposalReviewPilot', 'activityReminders']) {
    assert.equal(manifest.configSchema.properties[key].properties.enabled.type, 'boolean');
  }
  const review = { enabled: true, workspaceId: scope.workspaceId, voteType: 'event_budget',
    opensAt: '2030-01-01T10:00:00Z', closesAt: '2030-01-04T10:00:00Z' };
  for (const enabled of [false, true]) {
    let registration;
    const services = register(t, { review, config: { enabled }, observe: tool => { registration = tool; } });
    assert.deepEqual(services.map(s => s.id), enabled ? ['rein-activity-reminders'] : []);
    const tools = registration.create({ agentId: 'main', messageChannel: 'slack', agentAccountId: 'default',
      nativeChannelId: 'C_TEST', requesterSenderId: 'U1', assertInvocationCurrent() {} });
    for (const name of ['rein_governance_proposal_submit', 'rein_proposal_collect']) {
      assert.ok(tools.find(tool => tool.name === name).parameters.properties.eventMaterials);
    }
  }
});
