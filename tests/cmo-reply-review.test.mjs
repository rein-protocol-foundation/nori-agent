import { review } from './cmo-review-fixture.mjs';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readdirSync, symlinkSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  assert.throws(() => act('record_reply_review', ref, { ...WORKER, replyReview: passing }), { code: 'forbidden' });
  const approved = review(act, draft, 'Nori kept a token after its task ended. Per-task tokens fixed it.');
  assert.equal(approved.version, 2);
  assert.notEqual(approved.body, draft.body);
  assert.equal(approved.approvedVersion, 2);
  assert.equal(approved.status, 'ready_to_publish');
  assert.equal(approved.aiReview.verdict, 'PASS');
  const events = act('status').audit.filter(event => event.target === draft.id).map(event => [event.action, event.actor]);
  assert.deepEqual(events.slice(0, 2), [['approve_draft', 'cmo-reviewer:gemini-3.8-flash'], ['ai_review_pass', 'cmo-reviewer:gemini-3.8-flash']]);
  assert.throws(() => review(act, draft), { code: 'version_conflict' });
  ref.expectedVersion = 2;
  const { drafts } = act('delegation_result', { runId: 'fixture' });
  assert.equal(drafts[0].body, approved.body);
  assert.equal(drafts[0].aiReview.sendable, true);
  assert.ok(delegateText({ status: 'completed', drafts }).includes(approved.body));
  act('set_account', { accountId: '9007199254740993199', reason: 'rebound account revokes approval' });
  const revoked = act('get_draft', ref);
  assert.equal(revoked.approvedVersion, null);
  assert.deepEqual([revoked.aiReview.verdict, revoked.aiReview.sendable], ['PASS', false]);
  const stale = act('delegation_result', { runId: 'fixture' }).drafts;
  assert.match(delegateText({ status: 'completed', drafts: stale }), /这条回复之前审过了，现在还不能发/);
  assert.doesNotMatch(delegateText({ status: 'completed', drafts: stale }), /可以直接作为回复发出/);
  act('set_account', { accountId: ACCOUNT, reason: 'restore fixture account' });
  const revised = act('update_draft', { ...ref, body: 'Scoped per-task tokens fixed it for us.', reason: 'tighter' }, WORKER);
  assert.equal(revised.approvedVersion, null);
  assert.equal(revised.aiReview, null);
});

test('rejection blocks approval and original rewrites still require owner approval', t => {
  const { act } = fixture(t);
  const draft = act('create_draft', reply, WORKER);
  const ref = { draftId: draft.id, expectedVersion: 1 };
  const rejected = review(act, draft, undefined, { verdict: 'REJECT', reasons: ['unsourced number'] });
  assert.equal(rejected.approvedVersion, null);
  assert.deepEqual(rejected.aiReview.reasons, ['unsourced number']);
  const preview = delegateText({ status: 'completed', drafts: [{ ...rejected, currentVersion: 1 }] });
  assert.match(preview, /这版没通过审核.*请勿发布[\s\S]*处理经过[\s\S]*unsourced number/);
  assert.ok(preview.includes(reply.body));
  const sensitive = act('create_draft', { ...reply, body: 'A different take.', sensitive: true }, WORKER);
  const held = review(act, sensitive);
  assert.equal(held.approvedVersion, null);
  assert.equal(held.aiReview.verdict, 'REJECT');
  assert.ok(!delegateText({ status: 'completed', drafts: [{ ...held, currentVersion: 1 }] }).includes(held.body));
  const original = act('create_draft', { kind: 'original', body: 'An original', sourceUrl: SOURCE, audience: 'a', cta: 'b' }, WORKER);
  const rewritten = review(act, original, 'New original');
  assert.equal(rewritten.approvedVersion, null);
  assert.equal(rewritten.status, 'editorial_review');
  assert.equal(act('approve_draft', { draftId: original.id, expectedVersion: 2, reason: 'Owner' }).status, 'ready_to_publish');
});

test('the reviewer rewrites filler and fails closed on changed facts or malformed output', async t => {
  assert.deepEqual(replyChecks({ ...reply, sensitive: true }), ['marked sensitive']);
  const dir = mkdtempSync(join(tmpdir(), 'cmo-reply-key-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = join(dir, 'providers.json');
  writeFileSync(store, JSON.stringify({ providers: [{ id: 'google', key: 'synthetic' }] }), { mode: 0o600 });
  let calls = 0;
  let answer = JSON.stringify({ verdict: 'PASS', reasons: ['specific'], finalText: 'Nori kept a token past its task.' });
  const deps = { fetch: async (url, options) => {
    calls += 1;
    assert.match(url, /gemini-3\.8-flash:generateContent$/);
    const body = JSON.parse(options.body);
    assert.match(body.systemInstruction.parts[0].text, JSON.parse(body.contents[0].parts[0].text).finalText ? /Independently compare/ : /翻译腔/);
    assert.ok(JSON.parse(body.contents[0].parts[0].text).draft);
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer }] } }] });
  } };
  assert.equal((await reviewReply(store, { ...reply, body: 'Nice — agree?' }, null, undefined, deps)).model, 'rules');
  assert.equal(calls, 0);
  const check = () => reviewReply(store, reply, { body: 'parent' }, undefined, deps);
  assert.equal((await check()).finalText, 'Nori kept a token past its task.');
  const reasons = ['The first claim; needs a source. '.repeat(25) + 'End of evidence.', 'Second', 'Third', 'Fourth'];
  answer = JSON.stringify({ verdict: 'REJECT', reasons });
  const result = await check();
  assert.deepEqual(result.reasons, reasons);
  const { act } = fixture(t);
  const draft = act('create_draft', reply, WORKER);
  review(act, draft, undefined, result);
  assert.deepEqual(act('delegation_result', { runId: 'fixture' }).drafts[0].aiReview.reasons, reasons);
  for (const finalText of ['Nori failed 3 times.', 'Great point! Nori', '值得注意的是，Nori', 'New name', undefined]) {
    answer = JSON.stringify({ verdict: 'PASS', finalText });
    assert.equal((await check()).verdict, 'REJECT');
  }
  answer = JSON.stringify({ verdict: 'PASS', finalText: 'Nori 重试了 2 次。' });
  assert.equal((await reviewReply(store, { kind: 'original', body: '值得注意的是，Nori 重试了 2 次。' }, null, undefined, deps)).verdict, 'PASS');
  // Run sample edits through both reviewer requests. The responses are synthetic.
  for (const [body, finalText] of [
    ['值得注意的是，我觉得这次可能只省了 2 分钟。', '我觉得这次可能只省了 2 分钟。'],
    ['In our test, 2 of 12 reminders still arrived twice.', 'In our test, 2 of 12 reminders still arrived twice.'],
  ]) {
    const before = calls;
    answer = JSON.stringify({ verdict: 'PASS', finalText });
    const result = await reviewReply(store, { kind: 'original', body }, null, undefined, deps);
    assert.equal(result.finalText, finalText);
    assert.equal(calls - before, 2, 'Even unchanged copy needs the evidence check');
  }
  answer = JSON.stringify({ verdict: 'PASS', finalText: 'same request id on retry?' });
  assert.equal((await reviewReply(store, { kind: 'trend_reply', body: 'Did it reuse the same request ID?' },
    { body: 'We retried.' }, undefined, deps)).verdict, 'PASS');
  let round = 0;
  const reject = await reviewReply(store, reply, { body: 'parent' }, undefined, { fetch: async () => {
    const verdict = ++round === 1 ? { verdict: 'PASS', finalText: 'Nori always fixes it.' }
      : { verdict: 'REJECT', reasons: ['unsupported generalization'] };
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(verdict) }] } }] });
  } });
  assert.equal(reject.verdict, 'REJECT');
  assert.equal(round, 2);
  answer = 'not json';
  await assert.rejects(check(), { code: 'reply_review_unavailable' });
});

test('public web replies require evidence without a CLI import and stay manual after review', t => {
  const { act } = fixture(t);
  const args = { kind: 'manual_reply', sourceUrl: 'https://x.com/example/status/12345',
    body: 'Test each permission separately.', audience: 'builders', cta: 'none' };
  assert.throws(() => act('create_draft', args, WORKER), { code: 'invalid_input' });
  args.notes = 'The original author asks how to test tool permissions.';
  assert.throws(() => act('create_draft', { ...args, sourceUrl: SOURCE }, WORKER), { code: 'invalid_input' });
  const draft = review(act, act('create_draft', args, WORKER));
  assert.equal(draft.approvedVersion, draft.version);
  assert.equal(draft.status, 'manual_only');
  assert.equal(draft.aiReview.sendable, false);
  const { drafts } = act('delegation_result', { runId: 'fixture' });
  const result = delegateText({ status: 'completed', drafts });
  assert.ok(result.includes(draft.body));
  assert.doesNotMatch(result, /还没发|处理经过|下一步/);
  assert.ok(result.includes(args.sourceUrl));
});

test('isolated plugin can review a post without a repository workspace', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cmo-package-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = new URL('../plugins/rein-cmo/', import.meta.url);
  const pkg = join(root, 'node_modules', 'rein-cmo');
  mkdirSync(pkg, { recursive: true });
  for (const file of readdirSync(source).filter(name => name.endsWith('.mjs'))) {
    copyFileSync(new URL(file, source), join(pkg, file));
  }
  symlinkSync(new URL('node_modules/', source), join(pkg, 'node_modules'), 'dir');
  const reviewer = await import(join(pkg, 'reply-review.mjs'));
  const store = join(root, 'providers.json');
  writeFileSync(store, JSON.stringify({ providers: [{ id: 'bailian-token-plan', key: 'fixture' }] }), { mode: 0o600 });
  const body = 'How do you revoke access?';
  const prompts = [];
  const review = await reviewer.reviewReply(store, { kind: 'original', body }, null, undefined, {
    model: 'qwen3.8-flash', fetch: async (_url, options) => {
      prompts.push(JSON.parse(options.body).messages[0].content);
      const content = JSON.stringify({ verdict: 'PASS', finalText: body });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    },
  });
  assert.equal(review.verdict, 'PASS');
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /independent reviewer/);
  assert.match(prompts[0], /Keep natural copy unchanged/);
  assert.match(prompts[1], /Independently compare/);
  assert.match(prompts[1], /test scope, comparison, conditions or commitments/);
});

test('pasted partner text supports review and preview, but only a linked, re-reviewed reply is approvable', t => {
  const { act } = fixture(t);
  const args = { kind: 'manual_reply', body: 'Thanks for sharing our integration.',
    notes: 'Example says Rein added its search engine.', audience: 'builders', cta: 'none',
    topicReason: '先在原帖回复，让对方的读者看到具体用法。' };
  assert.throws(() => act('create_draft', { ...args, notes: null }, WORKER), { code: 'invalid_input' });
  assert.throws(() => act('create_draft', { ...args, kind: 'original' }, WORKER), { code: 'invalid_input' });
  const preview = review(act, act('create_draft', args, WORKER));
  assert.equal(preview.status, 'needs_context');
  assert.equal(preview.approvedVersion, null);
  const ref = { draftId: preview.id, expectedVersion: preview.version, reason: 'Add parent' };
  assert.throws(() => act('approve_draft', ref), { code: 'needs_context' });
  const text = delegateText({ status: 'completed', ...act('delegation_result', { runId: 'fixture' }) });
  for (const line of [args.body, args.topicReason, '原帖链接']) assert.ok(text.includes(line), text);
  const linked = act('update_draft', { ...ref, sourceUrl: 'https://x.com/example/status/42' }, WORKER);
  assert.equal(linked.aiReview, null);
  assert.equal(review(act, linked).status, 'manual_only');
});
