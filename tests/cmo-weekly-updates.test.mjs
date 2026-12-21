import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runAction } from '../plugins/rein-cmo/store.mjs';
import { previousWeek } from '../plugins/rein-cmo/weekly-updates.mjs';
import { weeklyEmail } from '../scripts/cmo-weekly-updates.mjs';

const item = { date: '2026-03-08', title: 'Work & progress', summary: 'Opened a sample project.',
  sourceUrl: 'https://github.com/rein-protocol-foundation/sample/releases/tag/v1', excerpt: 'internal evidence' };
const audience = { from: 'weekly@example.org', segmentId: '12345678-1234-1234-1234-123456789012',
  topicId: '22345678-1234-1234-1234-123456789012' };
const providerId = '32345678-1234-1234-1234-123456789012';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'weekly-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dbPath = join(root, 'cmo.sqlite');
  const now = new Date('2026-03-09T16:00:00Z');
  const calls = [];
  const fetchImpl = async (url, request) => {
    calls.push({ url, request });
    return Response.json({ object: 'broadcast', id: providerId });
  };
  const mail = (options = {}) => weeklyEmail({ dbPath, now, audience, apiKey: 'synthetic', fetchImpl, ...options });
  const act = (action, args, runId = 'one') => runAction(dbPath, action, args,
    { role: 'cmo', id: 'cmo-nori', origin: { runId } }, { now: () => now });
  const save = (items = [item], runId = 'one') => {
    act('start_run', { runId, job: 'weekly_updates' }, runId);
    act('save_weekly_update', { items, gaps: 'internal notes' }, runId);
    act('finish_run', { runId, outcome: 'success' }, runId);
  };
  return { dbPath, calls, mail, act, save };
}

test('LA weeks use local calendar boundaries through both DST changes', () => {
  assert.deepEqual(previousWeek('2026-03-09T07:00:00Z'), { start: '2026-03-02', end: '2026-03-09' });
  assert.deepEqual(previousWeek('2026-11-02T07:59:59Z'), { start: '2026-10-19', end: '2026-10-26' });
  assert.deepEqual(previousWeek('2026-11-02T08:00:00Z'), { start: '2026-10-26', end: '2026-11-02' });
});

test('rejects out-of-range, injected or unrelated evidence and suppresses empty weeks', async t => {
  const { act, save, mail, calls } = fixture(t);
  await assert.rejects(mail(), /no_weekly_update/);
  act('start_run', { runId: 'one', job: 'weekly_updates' });
  for (const change of [{ date: '2026-03-09' }, { date: '2026-03-01' }, { summary: 'https://example.org' }, { title: '{{{contact.email}}}' },
    { sourceUrl: 'https://github.com/other/sample' }, { sourceUrl: 'https://rein-protocol.org/?secret=1' }]) {
    assert.throws(() => act('save_weekly_update', { items: [{ ...item, ...change }], gaps: '' }));
  }
  save([]);
  assert.equal((await mail()).digest, null);
  await assert.rejects(mail({ approval: 'bad' }), /blocked/);
  assert.equal(calls.length, 0);
});

test('preview binds exact evidence, edition and audience and keeps editorial notes private', async t => {
  const { save, mail, calls, dbPath } = fixture(t);
  save();
  assert.equal((await mail({ audience: undefined })).digest, null);
  const { digest: approval, copy } = await mail();
  assert.match(copy.html, /Work &amp; progress/);
  assert.doesNotMatch(copy.html, /internal/);
  assert.match(copy.html, /{{{RESEND_UNSUBSCRIBE_URL}}}/);
  await assert.rejects(mail({ approval, apiKey: '' }), /key_missing/);
  await assert.rejects(mail({ approval, audience: { ...audience, segmentId: providerId } }), /blocked/);
  save([{ ...item, title: 'New edition' }], 'two');
  await assert.rejects(mail({ approval }), /blocked/);
  const updated = await mail();
  runAction(dbPath, 'pause', { reason: 'hold' }, { role: 'operator', id: 'fixture' });
  await assert.rejects(mail({ approval: updated.digest }), /blocked/);
  assert.equal(calls.length, 0);
});

test('concurrent attempts and reruns share one durable weekly claim and verify the provider receipt', async t => {
  const { save, mail, calls } = fixture(t);
  save();
  const { digest: approval } = await mail();
  const results = await Promise.allSettled([mail({ approval }), mail({ approval })]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
  assert.deepEqual(results[0].value, { week: '2026-03-02', providerId, accepted: true, deliveryVerified: false });
  assert.equal(calls[0].url, 'https://api.resend.com/broadcasts');
  const body = JSON.parse(calls[0].request.body);
  assert.equal(body.send, true);
  assert.equal(body.segment_id, audience.segmentId);
  assert.equal(body.topic_id, audience.topicId);
  assert.equal(body.from, audience.from);
  assert.equal(calls[0].request.redirect, 'error');
  save([item], 'second');
  assert.equal((await mail()).record.claim.providerId, providerId);
  await assert.rejects(mail({ approval }), /blocked/);
  assert.equal(calls.length, 1);
});

test('lost response stays unconfirmed across database reopen with no automatic resend', async t => {
  const { save, mail, calls } = fixture(t);
  save();
  const { digest: approval } = await mail();
  await assert.rejects(mail({ approval, fetchImpl: async () => { throw Error('sensitive'); } }), /unconfirmed/);
  assert.equal((await mail()).record.claim.providerId, null);
  await assert.rejects(mail({ approval }), /blocked/);
  assert.equal(calls.length, 0);
});

test('failed runs, missing audience and malformed provider receipts cannot authorize a retry', async t => {
  const { act, mail, save, calls } = fixture(t);
  act('start_run', { runId: 'one', job: 'weekly_updates' });
  act('save_weekly_update', { items: [item], gaps: '' });
  assert.equal((await mail()).digest, null);
  act('finish_run', { runId: 'one', outcome: 'failed' });
  assert.equal((await mail()).digest, null);
  save([item], 'two');
  const { digest: approval } = await mail();
  await assert.rejects(mail({ approval, audience: undefined }), /blocked/);
  await assert.rejects(mail({ approval, fetchImpl: async () => Response.json({ id: 'bogus' }) }), /unconfirmed/);
  await assert.rejects(mail({ approval }), /blocked/);
  assert.equal(calls.length, 0);
});
