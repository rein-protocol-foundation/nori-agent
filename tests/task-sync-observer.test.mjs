import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTrackingStore, trackTask } from '../scripts/task-tracking.mjs';
import { runSyncObserver } from '../scripts/task-sync-observer.mjs';

async function fixture(t, transitions = 'sync_pending,observation_unavailable,conflict,synchronized', delegated = false) {
  const directory = fs.mkdtempSync(join(tmpdir(), 'sync-observer-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const config = JSON.parse(fs.readFileSync(new URL('../config/task-tracking.example.json', import.meta.url)));
  config.stateDir = directory;
  if (delegated) Object.assign(config.actor, { mode: 'delegated', principalId: 'example', grantId: 'grant',
    expiresAt: '2099-01-01T00:00:00Z', writeSources: ['linear'] });
  const task = config.tasks[0];
  const path = join(directory, 'config.json');
  const saveConfig = () => fs.writeFileSync(path, JSON.stringify(config), { mode: 0o600 });
  saveConfig();
  const snapshot = { github: { state: 'open', reason: null, revision: '1' },
    linear: { state: config.statuses.todo.linearStateId, revision: '1' } };
  const client = {
    authorize: async () => {},
    read: async () => ({ ...structuredClone(snapshot), activity: {
      github: { head: null, complete: true, changes: snapshot.github.state === 'open' ? [] : [snapshot.github] },
      linear: { head: null, complete: true, changes: snapshot.linear.state === config.statuses.todo.linearStateId
        ? [] : [{ ...snapshot.linear, from: config.statuses.todo.linearStateId }] },
    } }),
    write: async () => { snapshot.linear = { state: config.statuses.done.linearStateId, revision: '2' }; },
  };
  async function track(action) {
    const store = openTrackingStore(directory);
    try {
      return await trackTask({ config, client, store, action, taskId: task.id, operationId: 'op', status: 'done', sleep: async () => {} });
    } finally { store.close(); }
  }
  assert.equal((await track('set')).status, 'sync_pending');
  const receipt = () => JSON.parse(fs.readFileSync(join(directory, 'receipts.json'))).op;
  assert.equal(receipt().observer, undefined);
  const calls = [];
  const api = { githubActor: Number(config.github.actorId), team: config.linear.teamId };
  async function fetchImpl(url, init) {
    const query = init.body && JSON.parse(init.body).query;
    calls.push({ url, method: init.method, query });
    let data;
    const createdAt = '2025-01-01T00:00:00Z';
    if (url.endsWith('/user')) data = { id: api.githubActor };
    else if (query?.includes('TrackingActor')) data = { data: { viewer: { id: config.linear.actorId } } };
    else if (query?.includes('TrackingIssue')) {
      if (api.linearOutage) return { ok: false, status: api.linearOutage };
      data = { data: { issue: { id: task.linearIssue, team: { id: api.team }, state: { id: snapshot.linear.state },
        history: { nodes: api.linear ?? [{ id: 'linear', createdAt, fromStateId: config.statuses.todo.linearStateId,
          toStateId: snapshot.linear.state }], pageInfo: { hasNextPage: false } },
        updatedAt: snapshot.linear.revision, attachments: api.attachments ?? {
          nodes: [{ url: `https://github.com/${config.github.repository}/issues/1` }], pageInfo: { hasNextPage: false } } } } };
    } else {
      await api.onRead?.();
      if (api.outage) return { ok: false, status: api.outage };
      const nodes = api.github ?? (snapshot.github.state === 'open' ? [] : [
        { __typename: 'ClosedEvent', id: 'github', createdAt, stateReason: snapshot.github.reason.toUpperCase() }]);
      data = { data: { repository: { issue: { url: `https://github.com/${config.github.repository}/issues/1`,
        number: 1, updatedAt: snapshot.github.revision, state: snapshot.github.state.toUpperCase(),
        stateReason: snapshot.github.reason?.toUpperCase(), timelineItems: { nodes, pageInfo: { hasPreviousPage: false } },
        body: 'sensitive body' } } } };
    }
    return { ok: true, json: async () => data };
  }
  const deps = { fetchImpl, env: { NORI_GITHUB_TOKEN: 'secret', NORI_LINEAR_TOKEN: 'secret' } };
  const base = ['--config', path, '--task', task.id, '--operation', 'op'];
  const subscribe = () => runSyncObserver(['subscribe', ...base, '--transitions', transitions, '--expires-at', '2099-01-01T00:00:00Z'], deps);
  if (transitions === null) return { track, snapshot, receipt };
  const { subscription } = await subscribe();
  calls.length = 0;
  const run = (action = 'check', ...args) => runSyncObserver([action, ...base, '--subscription', subscription, ...args], deps);
  t.after(() => {
    for (const { url, method, query } of calls) {
      if (url === 'https://api.github.com/graphql') {
        assert.equal(method, 'POST');
        assert.match(query, /^query TrackingTimeline/);
        assert.doesNotMatch(query, /mutation|body|actor/);
      } else if (url.startsWith('https://api.github.com/')) assert.equal(method, 'GET');
      else {
        assert.equal(url, 'https://api.linear.app/graphql');
        assert.equal(method, 'POST');
        assert.match(query, /^query Tracking(Actor|IssueHistory)\b/);
        assert.doesNotMatch(query, /mutation/);
      }
    }
  });
  return { run, subscribe, config, saveConfig, calls, api, snapshot, receipt, track, subscription };
}

test('pending twice then conflict and duplicate check yield just one private event, no polling or retry', async t => {
  const f = await fixture(t);
  for (let n = 0; n < 2; n++) assert.deepEqual((await f.run()).events, []);
  f.snapshot.github = { state: 'closed', reason: 'not_planned', revision: 'private-revision' };
  const { events, stopped } = await f.run();
  assert.equal(stopped, 'terminal');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { id: events[0].id, before: 'sync_pending', after: 'conflict',
    observedAt: f.receipt().updatedAt, evidence: { available: true, githubMatches: false, linearMatches: true } });
  assert.match(events[0].id, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(events), /secret|private|sensitive|example/);
  assert.deepEqual((await f.run()).events, []);
  assert.equal(f.calls.length, 12);
  assert.deepEqual((await f.run('replay')).events, events);
  assert.deepEqual((await f.run('replay')).events, events);
  for (let n = 0; n < 2; n++) assert.deepEqual(await f.run('ack', '--event', events[0].id), { acknowledged: 1 });
  assert.deepEqual((await f.run('replay')).events, []);
  assert.equal(f.receipt().observer.events.length, 1);
  await assert.rejects(f.run('retry'), /action_invalid/);
  await assert.rejects(f.run('check', '--apply'));
});

test('concurrent checks serialize and synchronized is final', async t => {
  const f = await fixture(t, 'synchronized');
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '2' };
  const first = f.run();
  await assert.rejects(f.run(), /store_locked/);
  assert.equal((await first).status, 'sync_pending');
  const result = await f.run();
  assert.equal(result.events[0].after, 'synchronized');
  assert.equal((await f.run()).stopped, 'terminal');
  assert.equal(f.calls.length, 8);
  assert.deepEqual(f.receipt().observer.events, result.events);
});

test('outage recurrence after recovery has its own ID and acknowledgement cannot skip an event', async t => {
  const f = await fixture(t);
  for (const outage of [503, 503, null, 429]) {
    f.api.outage = outage;
    await f.run();
  }
  assert.equal(f.calls.length, 16);
  const { events } = await f.run('replay');
  assert.deepEqual(events.map(e => e.after), ['observation_unavailable', 'sync_pending', 'observation_unavailable']);
  assert.equal(new Set(events.map(e => e.id)).size, 3);
  await assert.rejects(f.run('ack', '--event', events[1].id), /out_of_order/);
  await f.run('ack', '--event', events[0].id);
  assert.deepEqual((await f.run('replay')).events, events.slice(1));
});

test('interrupted atomic replacement leaves old cursor and resumes with the same event ID', async t => {
  const f = await fixture(t);
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '2' };
  assert.equal((await f.run()).status, 'sync_pending');
  const before = f.receipt();
  let staged;
  const rename = t.mock.method(fs, 'renameSync', temp => {
    staged = JSON.parse(fs.readFileSync(temp)).op;
    throw Error('interrupted');
  });
  syncBuiltinESMExports();
  try { await assert.rejects(f.run(), /interrupted/); }
  finally { rename.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(f.receipt(), before);
  const result = await f.run();
  assert.equal(result.events[0].id, staged.observer.events[0].id);
  assert.deepEqual((await f.run('replay')).events, result.events);
  assert.equal(f.receipt().observer.cursor, staged.observer.cursor);
  assert.equal(f.receipt().observer.fingerprint, staged.observer.fingerprint);
});

test('ordinary reconcile can finish between checks, filtered history is consumed only once', async t => {
  const f = await fixture(t, 'synchronized');
  f.api.outage = 503;
  assert.deepEqual((await f.run()).events, []);
  await f.track('reconcile');
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '3' };
  const final = await f.track('reconcile');
  const result = await f.run();
  assert.equal(f.calls.length, 6);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].before, 'sync_pending');
  assert.equal(result.events[0].observedAt, final.updatedAt);
  assert.deepEqual((await f.run()).events, []);
});

test('cancel and expiry survive reopen and prevent any further checks', async t => {
  const f = await fixture(t);
  assert.equal((await f.subscribe()).subscription, f.subscription);
  await f.run('cancel');
  assert.equal((await f.run()).stopped, 'cancelled');
  assert.equal((await f.subscribe()).stopped, 'cancelled');
  assert.equal(f.calls.length, 2);
  const g = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2099-01-01T00:00:00Z') });
  await assert.rejects(g.run(), /expired/);
  assert.equal(g.calls.length, 0);
});

test('changed binding, wrong principal, unverified pair and forbidden reads fail closed', async t => {
  const f = await fixture(t);
  const before = f.receipt();
  f.api.githubActor++;
  await assert.rejects(f.run(), /actor_mismatch/);
  f.api.githubActor--;
  f.api.team = 'other';
  await assert.rejects(f.run(), /pair_mismatch/);
  f.api.team = f.config.linear.teamId;
  f.api.outage = 403;
  await assert.rejects(f.run(), /http_403/);
  f.config.actor.outputAudience = 'different';
  f.saveConfig();
  await assert.rejects(f.run(), /scope_mismatch/);
  await assert.rejects(f.run('replay'), /scope_mismatch/);
  await assert.rejects(f.subscribe(), /scope_mismatch/);
  assert.equal(f.calls.length, 10);
  assert.deepEqual(f.receipt(), before);
});

test('in-flight authority change prevents committing even an unavailable observation', async t => {
  const f = await fixture(t);
  const before = f.receipt();
  f.api.onRead = () => { f.config.actor.requester = 'different'; f.saveConfig(); };
  f.api.outage = 503;
  await assert.rejects(f.run(), /authority_changed/);
  assert.deepEqual(f.receipt(), before);
});

test('baseline without subscription retains receipt history but no consumer position', async t => {
  const f = await fixture(t, null);
  for (let n = 0; n < 2; n++) assert.equal((await f.track('reconcile')).status, 'sync_pending');
  f.snapshot.github = { state: 'closed', reason: 'not_planned', revision: '3' };
  for (let n = 0; n < 2; n++) assert.equal((await f.track('reconcile')).status, 'conflict');
  assert.equal(f.receipt().history.at(-1).status, 'sync_pending');
  assert.equal(f.receipt().observer, undefined);
});

test('a fast outage cannot hide a refusal or a pair change from the other provider', async t => {
  const f = await fixture(t);
  const before = f.receipt();
  f.api.linearOutage = 503;
  f.api.outage = 401;
  await assert.rejects(f.run(), /http_401/);
  f.api.linearOutage = undefined;
  f.api.outage = 503;
  f.api.team = 'different';
  await assert.rejects(f.run(), /pair_mismatch/);
  assert.deepEqual(f.receipt(), before);
});

test('delegation revoked after the temporary file is flushed prevents replacement', async t => {
  const f = await fixture(t, 'synchronized', true);
  const before = f.receipt();
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '3' };
  const flush = fs.fsyncSync;
  const hook = t.mock.method(fs, 'fsyncSync', fd => {
    flush(fd);
    f.config.actor.revoked = true;
    f.saveConfig();
  });
  syncBuiltinESMExports();
  try { await assert.rejects(f.run(), /delegation_revoked/); }
  finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(f.receipt(), before);
  await assert.rejects(f.run('replay'), /delegation_revoked/);
  assert.equal(f.calls.length, 4);
});

test('observer reports a superseded close even when both snapshots match and Linear evidence is late', async t => {
  const f = await fixture(t);
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '2' };
  f.api.linear = [];
  assert.equal((await f.run()).status, 'observation_unavailable');
  f.api.github = ['NOT_PLANNED', 'COMPLETED'].map(stateReason => ({
    __typename: 'ClosedEvent', id: 'private-' + stateReason, createdAt: '2025-01-01T00:00:00Z', stateReason,
  }));
  const { events, stopped } = await f.run();
  assert.equal(stopped, 'terminal');
  assert.equal(events[0].after, 'conflict');
  assert.deepEqual(events[0].evidence, { available: true, githubMatches: true, linearMatches: true });
  assert.doesNotMatch(JSON.stringify(events), /private|NOT_PLANNED|example/);
  assert.deepEqual((await f.run()).events, []);
  assert.equal(f.receipt().observed.activity.github.changes[0].reason, 'not_planned');
});

test('operator retirement stops the observer and emits no success or additional issue reads', async t => {
  const f = await fixture(t, 'unverified,synchronized');
  f.api.linear = [];
  assert.equal((await f.run()).status, 'observation_unavailable');
  assert.equal((await f.track('retire')).status, 'unverified');
  const result = await f.run();
  assert.equal(result.stopped, 'terminal');
  assert.deepEqual(result.events.map(e => e.after), ['unverified']);
  assert.deepEqual(result.events[0].evidence, { available: false });
  assert.equal(f.calls.length, 6);
});

test('legacy replay downgrades only unverified success, retaining the immutable queue and ordered ack', async t => {
  const f = await fixture(t);
  f.api.outage = 503;
  await f.run();
  f.api.outage = null;
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '2' };
  await f.run();
  await f.run();
  const old = f.receipt();
  const [outage, pending, success] = old.observer.events;
  assert.equal(success.after, 'synchronized');
  assert.equal(success.evidence.available, true);
  // Simulate the on-disk queue left by the snapshot-only writer on upgrade.
  delete old.before.activity;
  delete old.observed.activity;
  delete old.sourceObserved;
  old.observer.acknowledged = 1;
  const file = join(f.config.stateDir, 'receipts.json');
  fs.writeFileSync(file, JSON.stringify({ op: old }));
  const bytes = fs.readFileSync(file);
  const downgraded = { ...success, after: 'unverified', evidence: { available: false } };
  const start = f.calls.length;
  assert.deepEqual((await f.run('replay')).events, [pending, downgraded]);
  assert.deepEqual((await f.run('replay')).events, [pending, downgraded]);
  assert.equal(f.calls.length - start, 4);
  assert.equal((await f.run()).stopped, 'terminal');
  await assert.rejects(f.run('ack', '--event', success.id), /out_of_order/);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal((await f.run('ack', '--event', outage.id)).acknowledged, 1);
  await f.run('ack', '--event', pending.id);
  assert.deepEqual((await f.run('replay')).events, [downgraded]);
  f.api.githubActor++;
  await assert.rejects(f.run('replay'), /actor_mismatch/);
  f.api.githubActor--;
  await f.run('ack', '--event', success.id);
  assert.deepEqual((await f.run('replay')).events, []);
  assert.deepEqual(f.receipt().observer.events, old.observer.events);
});

test('observer outage resets confirmation without losing prior source success', async t => {
  const f = await fixture(t);
  f.snapshot.github = { state: 'closed', reason: 'completed', revision: '2' };
  await f.run();
  assert.ok(f.receipt().confirming);
  f.api.linearOutage = 503;
  assert.equal((await f.run()).status, 'observation_unavailable');
  assert.equal(f.receipt().confirming, undefined);
  assert.equal(f.receipt().sourceObserved, true);
  f.api.linearOutage = null;
  assert.equal((await f.run()).status, 'sync_pending');
  assert.equal((await f.run()).status, 'synchronized');
});

test('ambiguous or incomplete issue links cannot advance an observer, even during a peer outage', async t => {
  const f = await fixture(t);
  const before = f.receipt();
  const expected = { url: 'https://github.com/example/nori-agent/issues/1' };
  for (const outage of [null, 503]) {
    f.api.outage = outage;
    for (const attachments of [
      { nodes: [expected, expected], pageInfo: { hasNextPage: false } },
      { nodes: [expected, { url: expected.url + '2' }], pageInfo: { hasNextPage: false } },
      { nodes: [expected], pageInfo: { hasNextPage: true } },
      { nodes: [expected] },
    ]) {
      f.api.attachments = attachments;
      await assert.rejects(f.run(), /tracking_pair_mismatch/);
      assert.deepEqual(f.receipt(), before);
    }
  }
});
