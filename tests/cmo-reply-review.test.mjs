import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { delegateText } from '../plugins/rein-cmo/member-results.mjs';
import { replyChecks, reviewReply } from '../plugins/rein-cmo/reply-review.mjs';
import { runAction } from '../plugins/rein-cmo/store.mjs';

const ACCOUNT = '9007199254740993101';
const POST = '9007199254740993103';
const SOURCE = 'https://example.org/public/safety-case';
const HOST = { id: 'host:uid:1000', role: 'operator' };
const WORKER = { id: 'cmo-run:fixture', role: 'cmo' };
const MONDAY = '2026-12-07T20:00:00.000Z';
const reply = { kind: 'trend_reply', accountId: ACCOUNT, parentPostId: POST, sourceUrl: SOURCE,
  audience: 'agent builders', cta: 'none', expiresAt: '2026-12-18T20:00:00.000Z',
  body: 'We hit this running Nori: the agent kept a token past its task. Scoping tokens per task fixed it.' };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-reply-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private', 'store.sqlite');
  const act = (action, args = {}, actor = HOST) => runAction(path, action, args, actor, { now: () => new Date(MONDAY) });
  act('set_account', { accountId: ACCOUNT, reason: 'fixture' });
  act('import_posts', { accountId: ACCOUNT, source: 'watchlist', envelope: { ok: true, schema_version: '1',
    data: [{ id: POST, text: 'Synthetic public lead', author: { id: '9007199254740993102', screenName: 'sample' } }],
    pagination: {} } });
  act('start_run', { runId: 'fixture', job: 'delegation', deliverable: 'x_draft', draftCount: 3 });
  act('review_lead', { accountId: ACCOUNT, postId: POST, projectUrl: SOURCE, projectEvidence: 'Same project' }, WORKER);
  return { dir, act };
}

const passing = { verdict: 'PASS', reasons: ['adds a lived example'], model: 'gemini-3.8-flash' };

test('a passing AI review approves the exact trend reply edition as the reviewer, not the worker', t => {
  const { act } = fixture(t);
  const draft = act('create_draft', reply, WORKER);
  assert.equal(draft.status, 'editorial_review');
  assert.equal(draft.aiReview, null);
  const ref = { draftId: draft.id, expectedVersion: 1 };
  assert.throws(() => act('record_reply_review', ref, WORKER), { code: 'forbidden' });
  assert.throws(() => act('record_reply_review', ref, { ...WORKER, id: 'cmo-nori', replyReview: passing }), { code: 'forbidden' });
  const approved = act('record_reply_review', ref, { ...WORKER, replyReview: passing });
  assert.equal(approved.approvedVersion, 1);
  assert.equal(approved.status, 'manual_publish');
  assert.equal(approved.aiReview.verdict, 'PASS');
  const events = act('status').audit.filter(event => event.target === draft.id).map(event => [event.action, event.actor]);
  assert.deepEqual(events.slice(0, 2), [['approve_draft', 'ai-review:gemini-3.8-flash'], ['ai_review_pass', 'ai-review:gemini-3.8-flash']]);
  assert.throws(() => act('record_reply_review', ref, { ...WORKER, replyReview: passing }), { code: 'invalid_input' });
  const { drafts } = act('delegation_result', { runId: 'fixture' });
  assert.equal(drafts[0].aiReview.sendable, true);
  assert.match(delegateText({ status: 'completed', drafts }), /AI 审核通过/);
  act('set_account', { accountId: '9007199254740993199', reason: 'rebound account revokes approval' });
  const revoked = act('get_draft', ref);
  assert.equal(revoked.approvedVersion, null);
  assert.deepEqual([revoked.aiReview.verdict, revoked.aiReview.sendable], ['PASS', false]);
  const stale = act('delegation_result', { runId: 'fixture' }).drafts;
  assert.match(delegateText({ status: 'completed', drafts: stale }), /AI 审核曾通过，但这条回复目前不能发送/);
  assert.doesNotMatch(delegateText({ status: 'completed', drafts: stale }), /可以直接作为回复发出/);
  act('set_account', { accountId: ACCOUNT, reason: 'restore fixture account' });
  const revised = act('update_draft', { ...ref, body: 'Scoped per-task tokens fixed it for us.', reason: 'tighter' }, WORKER);
  assert.equal(revised.approvedVersion, null);
  assert.equal(revised.aiReview, null);
});

test('a rejected or ineligible reply stays with the owner and only replies can be reviewed', t => {
  const { act } = fixture(t);
  const draft = act('create_draft', reply, WORKER);
  const ref = { draftId: draft.id, expectedVersion: 1 };
  const rejected = act('record_reply_review', ref, { ...WORKER, replyReview: { verdict: 'REJECT', reasons: ['unsourced number'], model: 'gemini-3.8-flash' } });
  assert.equal(rejected.approvedVersion, null);
  assert.deepEqual(rejected.aiReview.reasons, ['unsourced number']);
  assert.match(delegateText({ status: 'completed', drafts: [{ ...rejected, currentVersion: 1 }] }), /AI 审核未通过.*unsourced number/);
  const sensitive = act('create_draft', { ...reply, body: 'A different take.', sensitive: true }, WORKER);
  const held = act('record_reply_review', { draftId: sensitive.id, expectedVersion: 1 }, { ...WORKER, replyReview: passing });
  assert.equal(held.approvedVersion, null);
  assert.equal(held.aiReview.verdict, 'REJECT');
  const original = act('create_draft', { kind: 'original', body: 'An original', sourceUrl: SOURCE, audience: 'a', cta: 'b' }, WORKER);
  assert.throws(() => act('record_reply_review', { draftId: original.id, expectedVersion: 1 }, { ...WORKER, replyReview: passing }),
    { code: 'invalid_input' });
});

test('the reviewer applies local rules first, then a JSON verdict from the model', async t => {
  assert.deepEqual(replyChecks({ ...reply, body: 'Runtime control matters — a lot. Agree?' }), ['em or en dash', 'engagement bait']);
  const dir = mkdtempSync(join(tmpdir(), 'cmo-reply-key-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = join(dir, 'providers.json');
  writeFileSync(store, JSON.stringify({ providers: [{ id: 'google', key: 'synthetic' }] }), { mode: 0o600 });
  let calls = 0;
  let answer = '{"verdict":"PASS","reasons":["specific"]}';
  const deps = { fetch: async (url, options) => {
    calls += 1;
    assert.match(url, /gemini-3\.8-flash:generateContent$/);
    const body = JSON.parse(options.body);
    assert.equal(JSON.parse(body.contents[0].parts[0].text).reply, reply.body);
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer }] } }] });
  } };
  assert.equal((await reviewReply(store, { ...reply, body: 'Nice — agree?' }, null, undefined, deps)).model, 'rules');
  assert.equal(calls, 0);
  assert.deepEqual(await reviewReply(store, reply, { body: 'parent' }, undefined, deps),
    { verdict: 'PASS', reasons: ['specific'], model: 'gemini-3.8-flash' });
  answer = 'not json';
  await assert.rejects(reviewReply(store, reply, null, undefined, deps), { code: 'reply_review_unavailable' });
});
