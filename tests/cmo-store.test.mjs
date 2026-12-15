import { review } from './cmo-review-fixture.mjs';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createPublicationCoordinator, readStatus, runAction } from '../plugins/rein-cmo/store.mjs';

const execFileAsync = promisify(execFile);
const HOST = { id: 'host:uid:1000', role: 'operator' };
const CMO = { id: 'cmo-nori', role: 'cmo' };
const SUPERVISOR = { id: 'editorial-supervisor', role: 'supervisor' };
const ACCOUNT = '9007199254740993101';
const AUTHOR = '9007199254740993102';
const POST = '9007199254740993103';
const QUOTE = '9007199254740993104';
const REPLY = '9007199254740993105';
const SOURCE = 'https://example.org/public/safety-case';
const MONDAY = '2026-12-07T20:00:00.000Z';
const CONFIG_REASON = 'Configured for the synthetic fixture';
const draftArgs = { body: 'See the synthetic case and inspect the test.', sourceUrl: SOURCE,
  audience: 'AI safety developers', cta: 'Inspect the case', expiresAt: '2026-12-18T20:00:00.000Z' };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'nori-cmo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private', 'store.sqlite');
  let at = MONDAY;
  const now = () => new Date(at);
  return { dir, path, now, at: value => { at = value; },
    act: (action, args = {}, actor = HOST) => runAction(path, action, args, actor, { now }) };
}

function ready(act) {
  act('set_account', { accountId: ACCOUNT, reason: CONFIG_REASON });
}

function original(act, overrides = {}) {
  const draft = review(act, act('create_draft', { kind: 'original', ...draftArgs, ...overrides }, CMO));
  const request = { draftId: draft.id, expectedVersion: draft.version };
  act('approve_draft', { ...request, reason: 'Approved exact original' });
  return { draft, request };
}

function batch(data, nextCursor) {
  return { ok: true, schema_version: '1', data, pagination: { nextCursor } };
}

function importedPost(extra = {}) {
  return { id: POST, text: 'Synthetic public lead', author: { id: AUTHOR, screenName: 'sample' }, ...extra };
}

test('host CLI can bootstrap an offline database and a read-only projection leaves no files', t => {
  const { path } = fixture(t);
  assert.equal(readStatus(path).connection, 'account_not_bound');
  assert.equal(existsSync(dirname(path)), false);
  const result = spawnSync(process.execPath, ['scripts/cmo-nori.mjs', '--db', path, 'set_account', '--input', '-'], {
    input: JSON.stringify({ accountId: ACCOUNT, reason: CONFIG_REASON, actor: 'forged' }), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).accountId, ACCOUNT);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  chmodSync(path, 0o640);
  assert.equal(readStatus(path).audit[0].actor, `host:uid:${process.geteuid()}`);
  chmodSync(path, 0o660);
  assert.throws(() => readStatus(path), { code: 'invalid_state_file' });
});

test('twitter-cli v1 import preserves large IDs, missing context, cursor and project-specific review', t => {
  const { act } = fixture(t);
  ready(act);
  const input = { accountId: ACCOUNT, source: 'agent safety' };
  const lead = importedPost({ quotedStatusId: QUOTE });
  const initial = { ...input, envelope: batch([lead, lead], 'next') };
  assert.deepEqual(act('import_posts', initial), { status: 'imported', inserted: 1, updated: 0, cursor: 'next' });
  assert.equal(act('import_posts', initial).inserted, 0);
  act('review_lead', { accountId: ACCOUNT, postId: POST, projectUrl: SOURCE, projectEvidence: 'Matches case A' }, CMO);
  assert.equal(act('status').leads[0].status, 'needs_context');
  assert.throws(() => act('import_posts', { ...input, previousCursor: 'next',
    envelope: batch([importedPost({ id: Number(POST) })], 'lost') }), { code: 'invalid_input' });
  assert.equal(act('import_posts', { ...input, envelope: { ok: false, schema_version: '1',
    error: { code: 'rate_limited', message: 'Synthetic provider payload' } } }).errorCode, 'rate_limited');
  assert.equal(act('status').scans[0].cursor, 'next');
  assert.throws(() => act('import_posts', { ...input, previousCursor: 'stale',
    envelope: batch([lead], 'newer') }), { code: 'cursor_conflict' });
  const resolved = { ...lead, quotedTweet: { id: QUOTE, text: 'Full quote', author: { id: AUTHOR } } };
  const second = importedPost({ id: REPLY });
  act('import_posts', { ...input, previousCursor: 'next', envelope: batch([resolved, second], 'tail') });
  act('review_lead', { accountId: ACCOUNT, postId: REPLY, skipReason: 'No applicable public case' }, CMO);
  const { leads } = act('status');
  const linked = leads.find(item => item.postId === POST);
  assert.equal(linked.authorId, AUTHOR);
  assert.equal(linked.quoteBody, 'Full quote');
  assert.equal(linked.quoteId, QUOTE);
  assert.equal(linked.status, 'ready');
  assert.equal(leads.find(item => item.postId === REPLY).status, 'skipped');
  act('import_posts', { ...input, previousCursor: 'tail', envelope: batch([lead], null) });
  assert.equal(act('status').leads.find(item => item.postId === POST).quoteBody, 'Full quote');
});

test('a fresh attended search advances coverage even when posts repeat or remain empty', t => {
  const { act, at } = fixture(t);
  ready(act);
  for (const [source, data] of [['empty search', []], ['unchanged search', [importedPost()]]]) {
    const request = { accountId: ACCOUNT, source, envelope: batch(data, null) };
    at(MONDAY);
    act('record_search', request);
    at('2026-12-08T20:00:00.000Z');
    act('import_posts', request);
    const scanTime = () => act('status').scans.find(scan => scan.source === source).importedAt;
    assert.equal(scanTime(), MONDAY);
    assert.equal(act('record_search', request).inserted, 0);
    assert.equal(scanTime(), '2026-12-08T20:00:00.000Z');
  }
});

test('offline status reports the bound account’s most recent batch and preserves terminal errors', t => {
  const { act } = fixture(t);
  ready(act);
  act('record_search', { accountId: ACCOUNT, source: 'fixture', envelope: batch([], null) });
  assert.equal(act('status').lastScanAt, MONDAY);
  act('set_account', { accountId: AUTHOR, reason: 'Switch fixture account' });
  assert.equal(act('status').lastScanAt, null);
  act('pause', { reason: 'authentication_failed' });
  const status = act('status');
  assert.equal(status.connection, 'account_bound');
  assert.equal(status.sessionCheck, 'not_performed');
  assert.equal(status.pauseReason, 'authentication_failed');
});

test('a persisted pause blocks new CMO work while supervisors can correct and active runs can settle', t => {
  const { act } = fixture(t);
  ready(act);
  const { draft, request } = original(act);
  assert.deepEqual(act('delegation_state', { runId: 'in-flight' }, CMO), { paused: false, run: null });
  act('start_run', { runId: 'in-flight', job: 'delegation' }, CMO);
  act('pause', { reason: 'Review the campaign' }, SUPERVISOR);
  const state = act('delegation_state', { runId: 'in-flight' }, CMO);
  assert.equal(state.paused, true);
  assert.equal(state.run.outcome, 'running');
  for (const action of ['create_draft', 'update_draft', 'start_run', 'review_lead', 'weekly_review']) {
    assert.throws(() => act(action, {}, CMO), { code: 'cmo_paused' });
  }
  act('finish_run', { runId: 'in-flight', outcome: 'interrupted' }, CMO);
  assert.equal(act('status', {}, SUPERVISOR).runs[0].outcome, 'interrupted');
  const corrected = act('correct_draft', { ...request, patch: { body: 'Revised during review.' },
    reason: 'Correct a public claim' }, SUPERVISOR);
  assert.equal(corrected.version, draft.version + 1);
  act('resume', { reason: 'Review complete' });
  assert.equal(act('start_run', { runId: 'next', job: 'delegation' }, CMO).outcome, 'running');
});

test('editorial approval follows the draft version and ordinary callers cannot inherit supervisor permissions', t => {
  const { act } = fixture(t);
  ready(act);
  const { draft, request } = original(act);
  assert.equal(act('get_draft', { draftId: request.draftId }).status, 'ready_to_publish');
  assert.equal(act('publish_due', request).status, 'connection_pending');
  assert.throws(() => act('pause', { reason: 'Injected', actor: SUPERVISOR }, CMO), { code: 'forbidden' });
  act('pause', { reason: 'Editorial review' }, SUPERVISOR);
  assert.equal(act('publish_due', request).status, 'paused');
  assert.throws(() => act('resume', { reason: 'Try unauthorized restart' }, SUPERVISOR), { code: 'forbidden' });
  act('resume', { reason: 'Administrator resumed' });
  assert.throws(() => act('correct_draft', { ...request, kind: 'trend_reply', reason: 'Preserve the original' }, SUPERVISOR),
    { code: 'immutable_draft_origin' });
  const edited = act('correct_draft', { ...request, reason: 'Clarify evidence', body: 'Revised draft' }, SUPERVISOR);
  assert.equal(edited.version, 3);
  assert.equal(edited.status, 'editorial_review');
  assert.throws(() => act('publish_due', request), { code: 'version_conflict' });
  assert.throws(() => act('correct_draft', request, CMO), { code: 'forbidden' });
  assert.equal(act('draft_history', { draftId: draft.id }).versions[1].body, draft.body);
  assert.equal(act('status').audit.find(event => event.action === 'correct_draft').actor, SUPERVISOR.id);
});

test('an editorial revision preserves sensitive review and records the editing action', t => {
  const { act } = fixture(t);
  const draft = act('create_draft', { kind: 'original', ...draftArgs, sensitive: true }, CMO);
  const revision = { draftId: draft.id, expectedVersion: 1, body: 'Refined evidence', reason: 'Clarified the result' };
  assert.throws(() => act('update_draft', { ...revision, sensitive: false }, CMO), { code: 'sensitive_review' });
  const updated = act('update_draft', revision, CMO);
  assert.equal(updated.version, 2);
  assert.equal(updated.sensitive, true);
  const [audit] = act('status').audit;
  assert.deepEqual([audit.actor, audit.action, audit.version], [CMO.id, 'update_draft', 2]);
});

test('automatic replies require proof of the exact parent, account and edition and preserve unknown metrics', async t => {
  const { act, path, at, now } = fixture(t);
  ready(act);
  act('import_posts', { accountId: ACCOUNT, source: 'watchlist', envelope: batch([importedPost()]) });
  act('review_lead', { accountId: ACCOUNT, postId: POST, projectUrl: SOURCE, projectEvidence: 'Same project' }, CMO);
  const draft = act('create_draft', { ...draftArgs, kind: 'trend_reply', accountId: ACCOUNT, parentPostId: POST }, CMO);
  const request = { draftId: draft.id, expectedVersion: 1 };
  assert.throws(() => act('approve_draft', { ...request, reason: 'Bypass' }), { code: 'independent_review_required' });
  request.expectedVersion = review(act, draft).version;
  const proof = { postId: REPLY, authorId: ACCOUNT, parentPostId: POST, body: draft.body, publishedAt: MONDAY };
  let observed = { ...proof, parentPostId: QUOTE };
  const coordinator = createPublicationCoordinator(path, {
    identify: () => ACCOUNT, send: () => ({ status: 'accepted', postId: REPLY }), readPost: () => observed,
  }, { now });
  const pending = await coordinator.publish(request, HOST);
  assert.equal(pending.errorCode, 'receipt_mismatch');
  observed = { ...proof, authorId: AUTHOR };
  assert.equal((await coordinator.readback(pending.publicationId, HOST)).errorCode, 'account_mismatch');
  act('resume', { reason: 'Restored identity' });
  observed = { ...proof, body: 'Different body' };
  assert.equal((await coordinator.readback(pending.publicationId, HOST)).errorCode, 'receipt_mismatch');
  observed = proof;
  assert.equal((await coordinator.readback(pending.publicationId, HOST)).status, 'published');
  assert.equal((await coordinator.publish(request, HOST)).status, 'published');
  assert.throws(() => act('record_metric', { postId: REPLY, window: '24h' }), { code: 'metric_not_due' });
  at('2026-12-08T20:01:00.000Z');
  assert.equal(act('status').dueMetrics[0].window, '24h');
  const observation = act('record_metric', { postId: REPLY, window: '24h', impressions: 0, publicViews: 6,
    source: 'Synthetic sample' });
  assert.equal(observation.impressions, 0);
  assert.equal(observation.publicViews, 6);
  assert.equal(observation.clicks, null);
  assert.deepEqual(act('record_metric', { postId: REPLY, window: '24h' }), observation);
  const enriched = act('record_metric', { postId: REPLY, window: '24h', publicViews: 9, returningParticipants: 3, source: 'Registrations' });
  assert.equal(enriched.publicViews, 6);
  assert.equal(enriched.returningParticipants, 3);
  assert.deepEqual(enriched.supplements[0].fields, ['returningParticipants']);
  assert.equal(enriched.supplements[0].source, 'Registrations');
  at('2026-12-14T20:02:00.000Z');
  assert.equal(act('due_metrics')[0].window, '7d');
  const missing = act('record_metric', { postId: REPLY, window: '7d' });
  assert.equal(missing.impressions, null);
  const report = act('weekly_review', { week: '2026-12-07', experiment: 'Ask one question',
    hypothesis: 'A focused question raises case visits', successMeasure: 'Two attributable visits' }, CMO);
  assert.equal(report.verifiedAttemptRate, 1);
  assert.equal(report.publications[0].measurements.length, 2);
  assert.deepEqual(readStatus(path, { now }), act('status'));
});

test('run evidence survives reopening and recovers only expired running leases', t => {
  const { act, at } = fixture(t);
  act('start_run', { runId: 'old', job: 'scan', leaseSeconds: 10 }, CMO);
  act('start_run', { runId: 'new', job: 'scan', leaseSeconds: 60 }, CMO);
  act('start_run', { runId: 'success', job: 'scan' }, CMO);
  at('2026-12-07T20:00:20.000Z');
  const success = act('finish_run', { runId: 'success', outcome: 'success',
    usage: { input: 80, cached: 20, output: 0 } }, CMO);
  assert.equal(success.durationMs, 20_000);
  assert.deepEqual(act('recover_runs'), { interrupted: ['old'] });
  assert.deepEqual(act('recover_runs'), { interrupted: [] });
  const report = act('status');
  assert.equal(report.lastSuccessAt, success.finishedAt);
  assert.equal(report.runs.find(run => run.runId === 'new').outcome, 'running');
  assert.equal(report.runs.find(run => run.runId === 'old').durationMs, null);
  assert.equal(report.runs.find(run => run.runId === 'old').usage.output, null);
  assert.equal(report.runs.find(run => run.runId === 'success').usage.output, 0);
  assert.throws(() => act('finish_run', { runId: 'new', outcome: 'success', usage: { input: 2, cached: 3 } }, CMO),
    { code: 'invalid_input' });
});

function childRequest(path, request, log, postId, mode) {
  const snippet = `
    import { appendFileSync } from 'node:fs';
    import { createPublicationCoordinator } from './plugins/rein-cmo/store.mjs';
    const [path, serialized, log, postId, mode] = process.argv.slice(1);
    const options = { now: () => new Date(Date.parse('${MONDAY}') + (postId === '${POST}' ? 3600000 : 0)) };
    let sent;
    const coordinator = createPublicationCoordinator(path, {
      async identify() { return '${ACCOUNT}'; },
      async send(intent) {
        appendFileSync(log, intent.id + '\\n');
        if (mode === 'crash') process.exit(55);
        sent = intent;
        return { status: 'accepted', postId };
      },
      async readPost() { return { postId, authorId: '${ACCOUNT}', body: sent.body, publishedAt: '${MONDAY}' }; },
    }, options);
    const result = await coordinator.publish(JSON.parse(serialized), { role: 'operator', id: 'host:child' });
    console.log(JSON.stringify(result));
  `;
  return execFileAsync(process.execPath, ['--input-type=module', '--eval', snippet, path, JSON.stringify(request), log, postId, mode]);
}

test('separate publication processes claim the same draft at most once and a crash blocks replay', async t => {
  const { act, path, dir } = fixture(t);
  ready(act);
  const log = join(dir, 'transport-calls');
  const first = original(act);
  const result = await Promise.all([
    childRequest(path, first.request, log, REPLY, 'normal'),
    childRequest(path, first.request, log, REPLY, 'normal'),
  ]);
  assert.ok(result.some(out => JSON.parse(out.stdout).status === 'published'));
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 1);
  const next = original(act);
  await assert.rejects(childRequest(path, next.request, log, POST, 'crash'), { code: 55 });
  const resumed = await childRequest(path, next.request, log, POST, 'normal');
  assert.equal(JSON.parse(resumed.stdout).status, 'reconcile_pending');
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2);
  const pending = act('status').drafts.find(draft => draft.id === next.draft.id);
  assert.equal(pending.status, 'reconcile_pending');
  assert.throws(() => act('correct_draft', { ...next.request, reason: 'Try revise' }, SUPERVISOR),
    { code: 'publication_locked' });
  act('reconcile_publication', { publicationId: pending.publication.id,
    outcome: 'confirmed_absent', reason: 'Checked the test account timeline' });
  assert.equal(act('publish_due', next.request).status, 'editorial_review');
  assert.throws(() => act('approve_draft', { ...next.request, reason: 'Try approve old version' }),
    { code: 'editorial_review' });
});

test('pause wins before a claim, and accepted posts with failed readback stay protected', async t => {
  const { act, path, now } = fixture(t);
  ready(act);
  const { request, draft } = original(act);
  let calls = 0;
  let paused = true;
  let verified = false;
  const coordinator = createPublicationCoordinator(path, {
    async identify() {
      if (paused) act('pause', { reason: 'Pause during identity check' }, SUPERVISOR);
      return ACCOUNT;
    },
    async send() { calls += 1; return { status: 'accepted', postId: POST }; },
    async readPost() {
      return { postId: POST, authorId: ACCOUNT, body: verified ? draft.body : 'Edited elsewhere', publishedAt: MONDAY };
    },
  }, { now });
  assert.equal((await coordinator.publish(request, HOST)).status, 'paused');
  assert.equal(calls, 0);
  paused = false;
  act('resume', { reason: 'Test resumed' });
  const waiting = await coordinator.publish(request, HOST);
  assert.equal(waiting.status, 'reconcile_pending');
  assert.equal(waiting.errorCode, 'receipt_mismatch');
  const attempted = await coordinator.publish(request, HOST);
  assert.equal(attempted.status, 'reconcile_pending');
  verified = true;
  assert.equal((await coordinator.readback(waiting.publicationId, HOST)).status, 'published');
  assert.equal(calls, 1);
});

test('three original publications consume the Los Angeles daily allowance and mismatch pauses the account', async t => {
  const { act, path, at, now } = fixture(t);
  ready(act);
  let account = AUTHOR;
  let sent;
  let count = 0;
  const coordinator = createPublicationCoordinator(path, {
    async identify() { return account; },
    async send(intent) { sent = intent; count += 1; return { status: 'accepted', postId: String(800 + count) }; },
    async readPost(postId) { return { postId, authorId: ACCOUNT, body: sent.body, publishedAt: now().toISOString() }; },
  }, { now });
  const first = original(act);
  assert.equal((await coordinator.publish(first.request, HOST)).errorCode, 'account_mismatch');
  assert.equal(count, 0);
  act('resume', { reason: 'Identity fixed' });
  account = ACCOUNT;
  assert.equal((await coordinator.publish(first.request, HOST)).status, 'published');
  for (let index = 0; index < 2; index += 1) {
    assert.equal((await coordinator.publish(original(act).request, HOST)).status, 'frequency_limited');
    at(new Date(Date.parse(MONDAY) + (index + 1) * 3600000).toISOString());
    assert.equal((await coordinator.publish(original(act).request, HOST)).status, 'published');
  }
  const fourth = original(act);
  at('2026-12-08T07:59:00.000Z');
  assert.equal((await coordinator.publish(fourth.request, HOST)).status, 'frequency_limited');
  at('2026-12-08T08:01:00.000Z');
  assert.equal((await coordinator.publish(fourth.request, HOST)).status, 'published');
  assert.equal(count, 4);
});

test('legacy revoked and expired links remain visible for ordinary draft review', t => {
  const { act, path } = fixture(t);
  ready(act);
  const db = new DatabaseSync(path);
  try {
    db.prepare('INSERT INTO sources (sourceUrl,expiresAt,revoked) VALUES (?,?,1)').run(SOURCE, '2000-01-01');
  } finally { db.close(); }
  const { draft } = original(act);
  const reviewed = act('get_draft', { draftId: draft.id });
  assert.equal(reviewed.sourceUrl, SOURCE);
  assert.equal(reviewed.status, 'ready_to_publish');
});

test('a host can confirm the previewed account and leave readback pending without logging a failure', async t => {
  const { act, path, now, at } = fixture(t);
  ready(act);
  const { request, draft } = original(act);
  let calls = 0;
  let readbacks = 0;
  const coordinator = createPublicationCoordinator(path, {
    async identify() { return ACCOUNT; },
    async send() { calls += 1; return { status: 'accepted', postId: POST }; },
    async readPost() {
      readbacks += 1;
      return { postId: POST, authorId: ACCOUNT, body: draft.body, publishedAt: MONDAY };
    },
  }, { now, autoReadback: false });
  await assert.rejects(coordinator.publish({ ...request, expectedAccountId: AUTHOR }, HOST), { code: 'account_changed' });
  assert.equal(calls, 0);
  at('2026-12-07T20:00:00.766Z');
  const result = await coordinator.publish({ ...request, expectedAccountId: ACCOUNT }, HOST);
  const pending = act('get_publication', { publicationId: result.publicationId });
  assert.equal(result.status, 'reconcile_pending');
  assert.equal(pending.postId, POST);
  assert.equal(pending.errorCode, null);
  assert.equal(readbacks, 0);
  assert.equal((await coordinator.publish(request, HOST)).status, 'reconcile_pending');
  assert.equal(calls, 1);
  assert.equal((await coordinator.readback(result.publicationId, HOST)).status, 'published');
  assert.equal(readbacks, 1);
});

test('a definite rejection with a retry time can retry once the window opens', async t => {
  const { act, path, now, at } = fixture(t);
  ready(act);
  const { draft, request } = original(act);
  const retryAt = '2026-12-07T20:10:00.000Z';
  let attempts = 0;
  const coordinator = createPublicationCoordinator(path, {
    async identify() { return ACCOUNT; },
    async send() {
      attempts += 1;
      return attempts === 1 ? { status: 'rejected', errorCode: 'temporary', retryAt }
        : { status: 'accepted', postId: POST };
    },
    async readPost() { return { postId: POST, authorId: ACCOUNT, body: draft.body, publishedAt: retryAt }; },
  }, { now });
  const rejected = await coordinator.publish(request, HOST);
  assert.equal(rejected.status, 'retry_later');
  assert.equal(act('get_publication', { publicationId: rejected.publicationId }).retryAt, retryAt);
  assert.equal((await coordinator.publish(request, HOST)).status, 'retry_later');
  assert.equal(attempts, 1);
  at(retryAt);
  assert.equal((await coordinator.publish(request, HOST)).status, 'published');
  assert.equal(attempts, 2);
});

test('host CLI verifies public receipts through the editor terminal', () => {
  for (const action of ['reconcile_publication']) {
    const result = spawnSync(process.execPath, ['scripts/cmo-nori.mjs', '--db', '/unused.sqlite', action, '--input', '-'], {
      input: JSON.stringify({outcome: 'published'}), encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /interactive twitter-cli editor/);
  }
});

test('every draft targets X, legacy platform-pending editions need no platform choice, and the owner still approves each edition', async t => {
  const { act, path, now } = fixture(t);
  ready(act);
  const draft = act('create_draft', { kind: 'original', ...draftArgs, platformAttested: false }, CMO);
  const request = { draftId: draft.id, expectedVersion: 1 };
  assert.equal(draft.platform, 'x');
  assert.equal(draft.status, 'editorial_review');
  assert.equal(Object.hasOwn(draft, 'platformAttested'), false);
  assert.equal(Object.hasOwn(draft, 'ownerConfirmationRequired'), false);
  assert.throws(() => act('confirm_platform', { ...request, platform: 'x' }, SUPERVISOR), { code: 'unknown_action' });

  // An edition written before X became the only platform carries platformAttested=false.
  const legacy = new DatabaseSync(path);
  try {
    legacy.prepare("UPDATE draft_versions SET edition=json_set(edition,'$.platformAttested',json('false')) WHERE draftId=?").run(draft.id);
  } finally { legacy.close(); }
  let sends = 0;
  const coordinator = createPublicationCoordinator(path, {
    async identify() { return ACCOUNT; },
    async send() { sends += 1; return { status: 'accepted', postId: POST }; },
    async readPost() { return { postId: POST, authorId: ACCOUNT, body: draft.body, publishedAt: MONDAY }; },
  }, { now });
  // Owner approval remains the publication gate.
  assert.equal((await coordinator.publish(request, HOST)).status, 'editorial_review');
  assert.equal(sends, 0);
  assert.equal(act('get_draft', request).platform, 'x');
  assert.throws(() => act('approve_draft', { ...request, reason: 'No review' }), { code: 'independent_review_required' });
  request.expectedVersion = review(act, draft).version;
  assert.equal(act('approve_draft', { ...request, reason: 'Owner approved the exact text' }).status, 'ready_to_publish');
  const updated = act('correct_draft', { ...request, body: 'Updated edition', reason: 'Member edit' }, SUPERVISOR);
  assert.equal(updated.approvedVersion, null);
  assert.equal(updated.status, 'editorial_review');
  const version2 = { ...request, expectedVersion: updated.version };
  assert.equal((await coordinator.publish(version2, HOST)).status, 'editorial_review');
  assert.equal(sends, 0);
  assert.equal(act('draft_history', request).versions.some(row => Object.hasOwn(row, 'platformAttested')), false);
});

test('a delegated X draft and its correction save directly to the X queue', t => {
  const { act } = fixture(t);
  ready(act);
  const submitter = { role: 'cmo', id: 'slack:TFIXTURE:UFIXTURE' };
  function start(runId) {
    act('start_run', { runId, job: 'delegation', deliverable: 'x_draft' }, submitter);
  }
  function stage(runId) {
    return act('create_draft', { kind: 'original', ...draftArgs }, { role: 'cmo', id: 'cmo-run:' + runId });
  }
  start('brief');
  const saved = stage('brief');
  assert.equal(saved.platform, 'x');
  assert.equal(act('approve_draft', { draftId: saved.id, expectedVersion: review(act, saved).version, reason: 'Content approved' }).status, 'ready_to_publish');
  start('ambiguous');
  act('finish_run', { runId: 'ambiguous', outcome: 'success' }, submitter);
  assert.equal(act('request_x_draft_revision', { runId: 'ambiguous', correctionRunId: 'ambiguous-correct' }), true);
  start('ambiguous-correct');
  const corrected = stage('ambiguous-correct');
  assert.equal(corrected.status, 'editorial_review');
  const [result] = act('delegation_result', { runId: 'ambiguous' }).drafts;
  assert.equal(result.platform, 'x');
  assert.equal(Object.hasOwn(result, 'ownerConfirmationRequired'), false);
  assert.equal(act('status').audit.some(row => ['x_platform_attested', 'confirm_x_platform'].includes(row.action)), false);
});

test('Article and thread validation survives edits and keeps both out of single-post publishing', t => {
  const { act } = fixture(t);
  ready(act);
  const { sourceUrl, audience, cta } = draftArgs;
  const save = fields => act('create_draft', { sourceUrl, audience, cta, ...fields }, CMO);
  const article = { kind: 'article', title: 'A deep dive', body: '## Results\n' + '字'.repeat(5000) };
  const thread = { kind: 'thread', posts: ['First', 'x'.repeat(280)] };
  for (const fields of [
    { ...article, title: undefined }, { ...article, title: 'Two\nlines' }, { ...article, title: 'x'.repeat(101) },
    { ...article, body: 'x'.repeat(25001) }, { ...article, body: '' }, { ...thread, posts: ['One'] },
    { ...thread, posts: ['A', ' '] }, { ...thread, body: 'Ambiguous' }, { ...thread, posts: ['A', '字'.repeat(141)] },
    { ...article, kind: 'original' },
  ]) assert.throws(() => save(fields), { code: 'invalid_input' });
  for (const copy of [article, thread]) {
    const draft = save(copy);
    const request = { draftId: draft.id, expectedVersion: 1, reason: 'Test revision' };
    const update = fields => act('update_draft', { ...request, ...fields }, CMO);
    if (copy.kind === 'article') {
      assert.throws(() => update({ body: 'x'.repeat(25001) }), /25000/);
      assert.equal(update({ title: 'New title' }).body, article.body);
    } else {
      assert.throws(() => update({ posts: ['A', 'x'.repeat(281)] }), /280 weighted/);
      assert.equal(update({ posts: ['New', 'Order'] }).body, 'New\n\nOrder');
    }
    request.expectedVersion = 2;
    assert.equal(act('approve_draft', request).status, 'format_pending');
    assert.throws(() => act('publish_due', request), { code: 'wrong_publication_path' });
  }
});

test('replies have separate spacing and a daily ceiling, with at most one send per parent', async t => {
  const { act, path, now, at } = fixture(t);
  ready(act);
  let sent;
  let count = 0;
  const coordinator = createPublicationCoordinator(path, {
    identify: () => ACCOUNT,
    send(intent) { sent = intent; return { status: 'accepted', postId: String(500 + ++count) }; },
    readPost(postId) { return { postId, authorId: ACCOUNT, body: sent.body, parentPostId: sent.parentPostId, publishedAt: now().toISOString() }; },
  }, { now });
  function replyTo(id) {
    const postId = String(id);
    act('import_posts', { accountId: ACCOUNT, source: 'topic', envelope: batch([{ ...importedPost(), id: postId }]) });
    act('review_lead', { accountId: ACCOUNT, postId, projectUrl: SOURCE, projectEvidence: 'Same project' }, CMO);
    const draft = review(act, act('create_draft', { ...draftArgs, kind: 'trend_reply', accountId: ACCOUNT, parentPostId: postId }, CMO));
    return coordinator.publish({ draftId: draft.id, expectedVersion: draft.version }, HOST);
  }
  assert.equal((await coordinator.publish(original(act).request, HOST)).status, 'published');
  assert.equal((await replyTo(100)).status, 'published');
  assert.equal((await replyTo(101)).status, 'frequency_limited');
  for (let i = 1; i <= 20; i++) {
    at(new Date(Date.parse(MONDAY) + i * 1800000).toISOString());
    assert.equal((await replyTo(100 + i)).status, i < 20 ? 'published' : 'frequency_limited');
  }
  at('2026-12-08T08:01:00.000Z');
  assert.equal((await replyTo(100)).status, 'frequency_limited');
  assert.equal((await replyTo(120)).status, 'published');
});
