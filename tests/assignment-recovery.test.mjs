import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { draft, fixture, peerUrl, policy, repo, uuid } from './fixtures/assignment-intake.mjs';

const ledger = f => join(f.stateDir, 'assignment-intake', 'intents.sqlite');
function claims(f) {
  const db = new DatabaseSync(ledger(f), { readOnly: true });
  try {
    return db.prepare('SELECT marker, source, peer FROM intents').all().map(row => ({ ...row }));
  } finally { db.close(); }
}

test('an inventory timeout leaves no claim, a dropped creation commits first and cannot be repeated', async t => {
  const f = fixture(t);
  f.onLookup = () => { throw new DOMException('inventory timeout', 'TimeoutError'); };
  assert.equal((await f.run()).status, 'unavailable');
  assert.deepEqual(claims(f), []);
  assert.equal(f.posts.length, 0);
  f.onLookup = undefined;
  f.noEffect = true;
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  f.onCreate = () => { started.resolve(); return resume.promise; };
  const first = f.run();
  await started.promise;
  try {
    const pending = [{ marker: f.posts[0].id, source: null, peer: null }];
    assert.deepEqual(claims(f), pending);
    f.onCreate = undefined;
    const duplicates = await Promise.all([f.run(), f.run({ eventId: '1780000002.000001' })]);
    assert.deepEqual(duplicates.map(r => r.status), ['write_unknown', 'write_unknown']);
    assert.deepEqual(claims(f), pending);
  } finally { resume.resolve(); }
  assert.equal((await first).status, 'write_unknown');
  assert.equal((await f.run()).status, 'write_unknown');
  assert.equal(f.posts.length, 1);
  assert.deepEqual([f.issues, f.githubWrites, f.replies], [[], [], []]);
});

test('a tool timeout after Linear commit suppresses the expired reply and leaves recovery to fresh authority', async t => {
  const f = fixture(t);
  const controller = new AbortController();
  f.signal = controller.signal;
  f.afterCreate = () => controller.abort(new DOMException('late response', 'TimeoutError'));
  assert.equal((await f.run()).status, 'unavailable');
  assert.deepEqual(f.replies, []);
  assert.deepEqual(claims(f), [{ marker: f.issues[0].id, source: null, peer: null }]);
  f.signal = undefined;
  f.afterCreate = undefined;
  await f.run({ eventId: '1779900000.111111' });
  assert.deepEqual(f.replies, []);
  const fresh = await f.run({ eventId: '1780000002.000001' });
  assert.equal(fresh.status, 'paired');
  assert.equal(fresh.url, f.issues[0].url);
  assert.equal(f.replies.length, 1);
  assert.equal(f.replies[0].thread, '1780000002.000001');
  assert.equal(f.posts.length, 1);
  assert.deepEqual(f.githubWrites, []);
});

function interrupted(f) {
  const script = fileURLToPath(new URL('./fixtures/assignment-interruption.mjs', import.meta.url));
  const child = spawnSync(process.execPath, [script, f.stateDir], { timeout: 10000, encoding: 'utf8' });
  assert.equal(child.status, 17, child.error?.message ?? child.stderr);
  const { issues, posts, githubWrites } = JSON.parse(child.stdout);
  assert.equal(posts.length, 1);
  assert.equal(issues.length, 1);
  assert.deepEqual(githubWrites, []);
  assert.equal(posts[0].id, issues[0].id);
  assert.deepEqual(claims(f), [{ marker: issues[0].id, source: null, peer: null }]);
  return issues[0];
}

test('after writer exit, delayed Linear visibility and delayed official sync converge on one pair', async t => {
  const f = fixture(t);
  const original = interrupted(f);
  f.mirrors = [];
  assert.equal((await f.run()).status, 'write_unknown');
  f.issues.push(original);
  f.member = false;
  const count = f.order.length;
  await f.run();
  assert.equal(f.order.length, count);
  assert.deepEqual(f.replies, []);
  f.member = true;
  const pending = await f.run();
  assert.equal(pending.status, 'sync_pending');
  assert.equal(pending.url, original.url);
  assert.equal(f.order.filter(op => op === 'AssignmentIssue').length, 4);
  assert.deepEqual(claims(f), [{ marker: original.id, source: original.id, peer: null }]);
  // Only the simulated official integration supplies a GitHub record.
  original.attachments.nodes.push({ url: peerUrl });
  f.mirrors.push({ number: 42, title: original.title, html_url: peerUrl, repository_url: repo,
    user: { type: 'Bot', id: 34 }, created_at: '2026-05-28T10:00:01Z' });
  const results = await Promise.all([f.run(), f.run()]);
  for (const result of results) {
    assert.equal(result.status, 'paired');
    assert.equal(result.url, original.url);
    assert.equal(result.githubIssue, 42);
  }
  assert.deepEqual(claims(f), [{ marker: original.id, source: original.id, peer: '55/42' }]);
  assert.equal(f.replies.length, 1);
  assert.equal(f.issues.length, 1);
  assert.equal(f.mirrors.length, 1);
  assert.deepEqual([f.posts, f.githubWrites], [[], []]);
});

const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

function legacyLedger(f) {
  const original = interrupted(f);
  // Older ledgers have event, thread, request and acceptance bindings only.
  const db = new DatabaseSync(ledger(f));
  try {
    db.exec('DROP TABLE selections');
    const latest = digest('latest-creation', digest(policy.teamId, policy.projectId));
    assert.equal(db.prepare('DELETE FROM bindings WHERE key=?').run(latest).changes, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM bindings').get().n, 4);
  } finally { db.close(); }
  return original;
}

test('an unknown legacy write blocks a paraphrase even if recovery finishes during a stale scan', async t => {
  const f = fixture(t);
  const original = legacyLedger(f);
  f.expectedMessage = 'Prepare a sample weekly export with a date field';
  const args = { ...draft, goal: 'Weekly report date column', criteria: 'Sample includes date column' };
  const other = { eventId: '1780000002.000002', dispatch: { CommandBody: f.expectedMessage }, args };
  assert.equal((await f.run(other)).status, 'clarify');
  assert.equal(f.posts.length, 0);
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  f.onLookup = () => { started.resolve(); return resume.promise; };
  const stale = f.run(other);
  await started.promise;
  f.onLookup = undefined;
  f.expectedMessage = undefined;
  original.attachments.nodes.push({ url: peerUrl });
  f.issues.push(original);
  try { assert.equal((await f.run()).status, 'paired'); }
  finally { resume.resolve(); }
  assert.equal((await stale).status, 'clarify');
  f.expectedMessage = other.dispatch.CommandBody;
  f.matches = ['same'];
  assert.equal((await f.run(other)).url, original.url);
  assert.equal(f.posts.length, 0);
  assert.equal(f.issues.length, 1);
});

test('an unknown legacy write from a different project stays intact and does not block a fresh assignment', async t => {
  const f = fixture(t);
  await f.lookup('Check the report');
  const foreign = digest(policy.teamId, uuid(9));
  const task = digest(foreign, 'other'), fingerprint = digest('other', '');
  const db = new DatabaseSync(ledger(f));
  try {
    db.prepare('INSERT INTO intents(task,marker,fingerprint) VALUES (?,?,?)').run(task, uuid(8), fingerprint);
    db.prepare('INSERT INTO bindings VALUES (?,?)').run(digest('acceptance', foreign, fingerprint), task);
  } finally { db.close(); }
  assert.equal((await f.run()).status, 'paired');
  assert.equal(f.posts.length, 1);
  assert.deepEqual(claims(f).find(row => row.marker === uuid(8)), { marker: uuid(8), source: null, peer: null });
});
