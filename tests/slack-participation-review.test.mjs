import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSlackParticipation } from '../plugins/rein-slack-participation/slack-participation.mjs';
import { openParticipationEvidence, participationPolicyDigest } from '../plugins/rein-slack-participation/slack-participation-evidence.mjs';
import { ingestParticipationFeedback, inspectParticipationThread } from '../scripts/slack-participation-feedback.mjs';
import { readParticipationRelease } from '../plugins/rein-slack-participation/slack-participation-review-store.mjs';
import { openParticipationReviewStore } from '../scripts/slack-participation-review-store.mjs';
import { compareParticipationReview, runParticipationReview } from '../scripts/slack-participation-review.mjs';

const scope = { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'main' };
const policy = { enabled: true, version: 'fixture-v1', duties: 'Help with deployments.',
  recordEvidence: true, channels: [scope], minProbability: .8 };
const senderId = 'UALICE01';
const payload = (messageId, currentMessage) => ({ ctx: {
  Provider: 'slack', Surface: 'slack', AccountId: scope.accountId, GroupSpace: scope.workspaceId,
  NativeChannelId: scope.channelId, ChatId: scope.channelId, AgentId: scope.agentId,
  ChatType: 'channel', SenderId: senderId, WasMentioned: false, InboundAccessAuthorized: true,
  SessionKey: 'agent:main:slack:channel:cfixture1', MessageSid: messageId,
  CommandBody: currentMessage, RawBody: 'PRIVATE-ATTACHMENT', MediaPath: '/private/file',
} });
const host = { dispatcher: { getQueuedCounts: () => ({ tool: 0, block: 0, final: 0 }) },
  recordProcessed() {}, markIdle() {} };

async function fixture(t) {
  const stateDir = mkdtempSync(join(tmpdir(), 'rein-participation-evidence-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const writer = openParticipationEvidence({ stateDir });
  const answer = (gate, helpfulness) => createSlackParticipation({ policy: gate, allowPaidJev: true,
    decisions: { evaluate: async () => ({ status: 'ok', result: { answers: {
      dutyRelevant: { type: 'boolean', probabilityTrue: .99 },
      helpful: { type: 'boolean', probabilityTrue: helpfulness },
    } } }) }, writeEvidence: record => writer.record(record, gate) });
  try {
    for (const [messageId, score] of [['1000.001', .76], ['1000.002', .78], ['1000.003', .89]]) {
      const gate = answer(policy, score);
      await gate.replyDispatch(payload(messageId, 'PRIVATE-ORIGINAL'), host);
      gate.close();
    }
    const replayed = answer(policy, .99);
    await replayed.replyDispatch(payload('1000.001', 'PRIVATE-REPLAY'), host);
    replayed.close();
  } finally { writer.close(); }
  const read = openParticipationEvidence({ stateDir, readOnly: true });
  t.after(() => read.close());
  const decisions = read.read({ policy, scope });
  const [missed, correct, wrong] = ['1000.001', '1000.002', '1000.003'].map(id => decisions.find(item => item.messageId === id));
  const review = { schemaVersion: 1, scope, policyDigest: participationPolicyDigest(policy), candidateVersion: 'fixture-v2',
    reviews: [{ decisionId: missed.id, messageId: missed.messageId, actorId: senderId,
      signal: 'missed-wake', sourceMessageId: '1010.001', split: 'calibration' }] };
  return { stateDir, read, decisions, missed, correct, wrong, review };
}

test('private native decision evidence survives restart; original decision is immutable and scope-bound', async t => {
  const { stateDir, read, decisions, missed, wrong } = await fixture(t);
  assert.equal(decisions.length, 3);
  assert.equal(missed.helpfulnessProbability, .76);
  assert.equal(missed.delivery, 'gate-silence');
  assert.equal(wrong.delivery, 'unobserved');
  assert.equal(wrong.actualModel, null);
  assert.equal(wrong.classifierCalls, 1);
  assert.ok(wrong.elapsedMs >= 0);
  assert.doesNotMatch(JSON.stringify(decisions), /PRIVATE|\/private\//);
  assert.throws(() => read.read({ policy, scope: { ...scope, workspaceId: 'TOTHER01' } }));
  assert.deepEqual(read.read({ policy: { ...policy, duties: 'Edited duties' }, scope }), []);
  const directory = join(stateDir, 'rein-router-participation');
  assert.equal(statSync(directory).mode & 0o777, 0o700);
  assert.equal(statSync(join(directory, 'evidence.sqlite')).mode & 0o777, 0o600);
});

test('operator author feedback replays a threshold with fixed controls; a held-out regression blocks staging', async t => {
  const { read, review, correct, wrong } = await fixture(t);
  const compare = review => compareParticipationReview({ policy, review, evidence: read });
  assert.equal(compare(review).candidate.threshold, .76);
  assert.equal(compare(review).active.calibration.missedWakes, 1);
  assert.equal(compare(review).candidate.calibration.missedWakes, 0);
  assert.equal(compare(review).eligibleForStaging, true);
  const withHoldout = { ...review, reviews: [...review.reviews,
    { decisionId: correct.id, messageId: correct.messageId, actorId: senderId, signal: 'correct-silence',
      sourceMessageId: '1010.002', split: 'holdout' }] };
  const holdout = compare(withHoldout);
  assert.equal(holdout.eligibleForStaging, false);
  assert.deepEqual(holdout.holdoutRegressions, [correct.id]);
  const wrongAnswer = { decisionId: wrong.id, messageId: wrong.messageId, actorId: senderId,
    signal: 'wrong-answer', sourceMessageId: '1010.003', split: 'calibration' };
  assert.throws(() => compare({ ...review, reviews: [...review.reviews, wrongAnswer] }));
  const rated = compare({ ...review, reviews: [...review.reviews,
    { ...wrongAnswer, reply: { messageId: '1005.001', actualModel: 'synthetic/mock' } }] });
  assert.equal(rated.quality.observedWrongAnswers, 1);
  assert.equal(rated.quality.candidateAnswerQuality, null);
  assert.equal(rated.cost.replayClassifierCalls, 0);
  assert.equal(rated.cost.replayWorkerCalls, 0);
  assert.equal(rated.cost.billedCost, null);
});

test('feedback author, scope, decision, source and policy version must all match', async t => {
  const { read, review } = await fixture(t);
  const compare = review => compareParticipationReview({ policy, review, evidence: read });
  for (const changes of [{ actorId: 'UOTHER01' }, { messageId: '1000.002' },
    { decisionId: 'unknown' }, { signal: 'false-wake' }, { sourceMessageId: '1000.001' }])
    assert.throws(() => compare({ ...review, reviews: [{ ...review.reviews[0], ...changes }] }));
  assert.throws(() => compare({ ...review, reviews: [...review.reviews, ...review.reviews] }));
  assert.throws(() => compare({ ...review, scope: { ...scope, channelId: 'COTHER01' } }));
  assert.throws(() => compare({ ...review, policyDigest: 'stale' }));
  assert.throws(() => compareParticipationReview({ policy: { ...policy,
    channels: [scope, { ...scope, channelId: 'COTHER01' }] }, review, evidence: read }));
});

test('review CLI exports private proposal and rollback receipts without mutating the input policy', async t => {
  const { stateDir, review, correct } = await fixture(t);
  function create(name, value, mode = 0o600) {
    const path = join(stateDir, name);
    writeFileSync(path, JSON.stringify(value), { mode, flag: 'wx' });
    return path;
  }
  const policyPath = create('policy.json', policy);
  const reviewPath = create('review.json', review);
  const scopePath = create('scope.json', scope);
  const report = join(stateDir, 'report.json');
  const base = ['--state-dir', stateDir, '--policy-file', policyPath, '--output', report];
  runParticipationReview(['inspect', ...base, '--scope-file', scopePath]);
  assert.equal(JSON.parse(readFileSync(report)).decisions.length, 3);
  assert.equal(statSync(report).mode & 0o777, 0o600);
  assert.throws(() => runParticipationReview(['stage', ...base, '--review-file', reviewPath]));
  const stage = join(stateDir, 'stage.json');
  const stageArgs = ['stage', ...base.slice(0, -1), stage, '--review-file'];
  const rejectedPath = create('rejected.json', { ...review, reviews: [...review.reviews,
    { decisionId: correct.id, messageId: correct.messageId, actorId: senderId,
      signal: 'correct-silence', sourceMessageId: '1010.003', split: 'holdout' }] });
  assert.throws(() => runParticipationReview([...stageArgs, rejectedPath]));
  const publicPath = create('public.json', review, 0o644);
  assert.throws(() => runParticipationReview([...stageArgs, publicPath]));
  const alias = join(stateDir, 'alias.json');
  symlinkSync(reviewPath, alias);
  assert.throws(() => runParticipationReview([...stageArgs, alias]));
  runParticipationReview([...stageArgs, reviewPath]);
  const staged = JSON.parse(readFileSync(stage));
  assert.equal(staged.disposition, 'operator-staged-config-proposal');
  assert.equal(staged.activePolicyDigest, participationPolicyDigest(policy));
  assert.deepEqual(staged.candidatePolicy, { ...staged.rollbackPolicy, version: 'fixture-v2', minProbability: .76 });
  assert.deepEqual(JSON.parse(readFileSync(policyPath)), policy);
});

test('evidence ledger refuses a storage path with group access', t => {
  const stateDir = mkdtempSync(join(tmpdir(), 'rein-participation-evidence-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  mkdirSync(join(stateDir, 'rein-router-participation'), { mode: 0o755 });
  assert.throws(() => openParticipationEvidence({ stateDir }), /router_participation_evidence_unavailable/);
});

const botUser = 'UNORIBOT', botId = 'BNORIBOT', reader = 'UREADER1';
const config = { schemaVersion: 1, enabled: true, scope, readerUserId: reader, noriBotUserId: botUser, noriBotId: botId };
const token = ['xoxp', 'synthetic', 'no-network'].join('-');
const feedbackId = '1010.001';
const source = decision => ({ type: 'message', user: senderId, ts: decision.messageId, text: 'PRIVATE SOURCE' });
const note = (decision, signal = 'missed-wake', ts = feedbackId, replyId = '') => ({
  type: 'message', user: senderId, ts, thread_ts: decision.messageId,
  text: `nori-feedback ${signal} ${decision.messageId}${replyId ? ` ${replyId}` : ''}`,
});
const request = (decision, ts = feedbackId, split = 'calibration') => ({
  schemaVersion: 1, decisionId: decision.id, threadId: decision.messageId, feedbackMessageId: ts, split,
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
function slackApi(decision, { feedback = note(decision), originMessage = source(decision),
  team = scope.workspaceId, readingUser = reader, channel = scope.channelId,
  members = [senderId, reader, botUser], userFields = {}, otherMessages = [], repliesUnavailable,
  memberPagination = false, threadPagination = false, latest = feedback.ts, omitFeedback = false } = {}) {
  const calls = [];
  async function fetchImpl(url, options) {
    assert.equal(new URL(url).origin, 'https://slack.com');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, `Bearer ${token}`);
    const method = new URL(url).pathname.slice('/api/'.length);
    const body = Object.fromEntries(options.body);
    calls.push({ method, body });
    if (method === 'auth.test') return json({ ok: true, team_id: team, user_id: readingUser });
    if (method === 'conversations.info' || method === 'conversations.members' || method === 'conversations.replies')
      assert.equal(body.channel, scope.channelId);
    if (method === 'conversations.info') return json({ ok: true, channel: { id: channel, is_channel: true } });
    if (method === 'conversations.replies') {
      if (repliesUnavailable) return json({ ok: false, error: 'ratelimited' }, 429);
      assert.equal(body.ts, decision.threadId ?? decision.messageId);
      assert.equal(body.oldest, decision.messageId);
      assert.equal(body.latest, latest);
      assert.equal(body.inclusive, 'true');
      if (threadPagination && !body.cursor) return json({ ok: true, messages: [originMessage, ...otherMessages],
        has_more: true, response_metadata: { next_cursor: 'more-thread' } });
      return json({ ok: true, messages: threadPagination ? [feedback] : [originMessage, ...otherMessages, ...(omitFeedback ? [] : [feedback])] });
    }
    if (method === 'users.info') {
      assert.equal(body.user, senderId);
      return json({ ok: true, user: { id: senderId, deleted: false, is_bot: false, team_id: scope.workspaceId, ...userFields } });
    }
    if (method === 'conversations.members') {
      if (memberPagination && !body.cursor) return json({ ok: true, members: [reader],
        response_metadata: { next_cursor: 'more-members' } });
      return json({ ok: true, members });
    }
    assert.fail('Only official Slack read methods are supported');
  }
  return { fetchImpl, calls };
}

function privateFiles(stateDir) {
  const write = (name, value) => {
    const path = join(stateDir, name);
    writeFileSync(path, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    return path;
  };
  const load = path => JSON.parse(readFileSync(path, 'utf8'));
  return { write, load };
}

test('official read transport captures explicit feedback, verifies paginated access and durably deduplicates', async t => {
  const { stateDir, read, missed } = await fixture(t);
  const { write, load } = privateFiles(stateDir);
  const policyPath = write('policy.json', policy);
  const configPath = write('slack.json', config);
  const requestPath = write('request.json', request(missed));
  const api = slackApi(missed, { threadPagination: true, memberPagination: true });
  const options = { environment: { REIN_PARTICIPATION_FEEDBACK_SLACK_TOKEN: token }, fetchImpl: api.fetchImpl };
  const capture = name => {
    const path = join(stateDir, name);
    return runParticipationReview(['ingest', '--state-dir', stateDir, '--policy-file', policyPath,
      '--feedback-config', configPath, '--feedback-request', requestPath, '--output', path], options).then(() => load(path));
  };
  const results = await Promise.all([capture('first.json'), capture('second.json')]);
  assert.deepEqual(results.map(result => result.disposition).sort(), ['duplicate', 'stored']);
  assert.deepEqual(results[0].receipt, results[1].receipt);
  assert.equal(results[0].receipt.source, 'slack-web-api');
  assert.equal(results[0].receipt.actorId, senderId);
  assert.equal(results[0].receipt.sourceMessageId, feedbackId);
  assert.equal(results[0].receipt.decisionId, missed.id);
  assert.equal(api.calls.filter(call => call.body.cursor === 'more-thread').length, 2);
  assert.equal(api.calls.filter(call => call.body.cursor === 'more-members').length, 2);
  const store = openParticipationReviewStore({ stateDir, readOnly: true });
  try {
    assert.deepEqual(store.feedback(policy), [results[0].receipt]);
    assert.deepEqual(store.feedback({ ...policy, version: 'other' }), []);
  } finally { store.close(); }
  const path = join(stateDir, 'rein-router-participation/review.sqlite');
  assert.doesNotMatch(readFileSync(path).toString(), /PRIVATE SOURCE|nori-feedback|synthetic-no-network/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(join(stateDir, 'first.json')).mode & 0o777, 0o600);

  const conflicting = slug => ({ ...request(missed), split: slug });
  const writer = openParticipationReviewStore({ stateDir });
  try {
    await assert.rejects(ingestParticipationFeedback({ policy, config, request: conflicting('holdout'),
      evidence: read, store: writer, token, fetchImpl: api.fetchImpl }), /router_participation_feedback_conflict/);
  } finally { writer.close(); }
});

test('Slack feedback rejects wrong audience, current access, author, bot attribution, thread and label', async t => {
  const { stateDir, read, missed } = await fixture(t);
  const store = openParticipationReviewStore({ stateDir });
  t.after(() => store.close());
  for (const changes of [
    { team: 'TOTHER01' },
    { readingUser: 'UOTHER01' },
    { channel: 'COTHER01' },
    { members: [reader, botUser] },
    { userFields: { deleted: true } },
    { userFields: { team_id: 'TOTHER01' } },
    { originMessage: { ...source(missed), user: 'UOTHER01' } },
    { feedback: { ...note(missed), user: 'UOTHER01' } },
    { feedback: { ...note(missed), bot_id: 'BOTHER01' } },
    { feedback: { ...note(missed), app_id: 'AOTHER01' } },
    { feedback: { ...note(missed), edited: {} } },
    { feedback: { ...note(missed), thread_ts: '1000.002' } },
    { feedback: { ...note(missed), text: 'nori-feedback missed-wake 1000.002' } },
    { feedback: { ...note(missed), text: ' nori-feedback missed-wake 1000.001 ' } },
    { feedback: note(missed, 'false-wake') },
    { repliesUnavailable: true },
  ]) {
    const { fetchImpl } = slackApi(missed, changes);
    await assert.rejects(ingestParticipationFeedback({
      policy, config, request: request(missed), evidence: read, store, token, fetchImpl,
    }), /router_participation_feedback_(?:invalid|slack_unavailable)/);
  }
  await assert.rejects(ingestParticipationFeedback({ policy, config: { ...config, enabled: false },
    request: request(missed), evidence: read, store, token, fetchImpl: () => assert.fail('opt-in required') }));
  await assert.rejects(ingestParticipationFeedback({ policy, config: { ...config, scope: { ...scope, agentId: 'other' } },
    request: request(missed), evidence: read, store, token, fetchImpl: () => assert.fail('scope must be exact') }));
  assert.deepEqual(store.feedback(policy), []);
});

test('wrong-answer captures only a native same-thread Nori bot reply and replay keeps model unobserved', async t => {
  const { stateDir, read, wrong } = await fixture(t);
  const store = openParticipationReviewStore({ stateDir });
  t.after(() => store.close());
  const answer = { type: 'message', user: botUser, bot_id: botId,
    ts: '1005.001', thread_ts: wrong.messageId, text: 'PRIVATE ANSWER' };
  const feedback = note(wrong, 'wrong-answer', feedbackId, answer.ts);
  for (const changes of [{ bot_id: 'BOTHER01' }, { user: 'UOTHER01' }, { thread_ts: '1000.001' }]) {
    const bad = slackApi(wrong, { feedback, otherMessages: [{ ...answer, ...changes }] });
    await assert.rejects(ingestParticipationFeedback({
      policy, config, request: request(wrong), evidence: read, store, token, fetchImpl: bad.fetchImpl,
    }), /router_participation_feedback_invalid/);
  }
  const api = slackApi(wrong, { feedback, otherMessages: [answer] });
  await ingestParticipationFeedback({
    policy, config, request: request(wrong), evidence: read, store, token, fetchImpl: api.fetchImpl,
  });
  const [record] = store.feedback(policy);
  assert.deepEqual(record.reply, { messageId: answer.ts, actualModel: null });
  const { write, load } = privateFiles(stateDir);
  const output = join(stateDir, 'comparison.json');
  runParticipationReview(['compare-captured', '--state-dir', stateDir, '--policy-file', write('policy.json', policy),
    '--candidate-version', 'fixture-v2', '--output', output]);
  const report = load(output);
  assert.equal(report.authorization, 'slack-verified-author');
  assert.equal(report.quality.slackVerifiedReplies, 1);
  assert.equal(report.quality.observedWrongAnswers, 1);
  assert.equal(report.quality.candidateAnswerQuality, null);
  assert.equal(report.eligibleForStaging, false);
});

test('captured feedback stages a candidate and competing processes apply exactly one fenced policy', async t => {
  const { stateDir, read, missed } = await fixture(t);
  const { write, load } = privateFiles(stateDir);
  const original = write('policy.json', policy);
  const args = (command, name, ...opts) => [command, '--state-dir', stateDir, '--output', join(stateDir, name), ...opts];
  const run = (command, name, ...opts) => {
    runParticipationReview(args(command, name, ...opts));
    return load(join(stateDir, name));
  };
  const initial = run('init-policy', 'init.json', '--policy-file', original);
  assert.equal(initial.generation, 0);
  const store = openParticipationReviewStore({ stateDir });
  try {
    const api = slackApi(missed);
    await ingestParticipationFeedback({ policy, config, request: request(missed),
      evidence: read, store, token, fetchImpl: api.fetchImpl });
  } finally { store.close(); }
  const status = name => run('status-policy', name);
  const stage = (version, name) => run('stage-policy', name, '--candidate-version', version);
  const a = stage('fixture-v2', 'stage-a.json');
  assert.equal(stage('fixture-v2', 'stage-a-retry.json').id, a.id);
  const b = stage('fixture-v3', 'stage-b.json');
  assert.equal(a.report.candidate.threshold, .76);
  assert.equal(a.baseGeneration, 0);
  assert.equal(a.report.authorization, 'slack-verified-author');
  const cli = fileURLToPath(new URL('../scripts/slack-participation-review.mjs', import.meta.url));
  const execute = promisify(execFile);
  const apply = (proposal, name) => execute(process.execPath, [cli, ...args('apply-policy', name, '--stage-id', proposal.id)]);
  const [left, right] = await Promise.allSettled([apply(a, 'applied-a.json'), apply(b, 'applied-b.json')]);
  assert.deepEqual([left.status, right.status].sort(), ['fulfilled', 'rejected']);
  const winner = left.status === 'fulfilled' ? a : b;
  const loser = left.status === 'fulfilled' ? b : a;
  assert.match((left.status === 'rejected' ? left : right).reason.stderr, /router_participation_policy_stale/);
  const applied = status('status-applied.json');
  assert.equal(applied.active.generation, 1);
  assert.equal(applied.active.digest, winner.report.candidatePolicyDigest);
  assert.equal(applied.transitions.length, 1);
  assert.equal(applied.transitions[0].operation, 'apply');
  assert.throws(() => run('rollback-policy', 'bad-rollback.json', '--stage-id', loser.id), /router_participation_policy_stale/);
  const rolled = run('rollback-policy', 'rollback.json', '--stage-id', winner.id);
  assert.equal(rolled.generation, 2);
  assert.equal(rolled.activeDigest, initial.digest);
  assert.deepEqual(rolled.policy, initial.policy);
  assert.throws(() => run('apply-policy', 'aba.json', '--stage-id', loser.id), /router_participation_policy_stale/);
  assert.throws(() => run('rollback-policy', 'repeat.json', '--stage-id', winner.id), /router_participation_policy_stale/);
  assert.throws(() => stage(winner.report.candidate.version, 'reuse-version.json'), /router_participation_policy_stale/);
  assert.deepEqual(status('status-rolled.json').transitions.map(row => row.operation), ['apply', 'rollback']);
  assert.deepEqual(load(original), policy);
  assert.equal(statSync(join(stateDir, 'rollback.json')).mode & 0o777, 0o600);
});

test('project-policy narrows an existing policy to one exact tuple and refuses a foreign store', async t => {
  const { stateDir } = await fixture(t);
  const { write, load } = privateFiles(stateDir);
  const others = [{ ...scope, accountId: 'other' }, { ...scope, workspaceId: 'TOTHER01' },
    { ...scope, channelId: 'COTHER01' }, { ...scope, agentId: 'other' }];
  const baseline = { ...policy, channels: [...others, scope] };
  const full = write('full.json', baseline);
  const target = join(stateDir, 'projected.json');
  const project = file => runParticipationReview(['project-policy', '--policy-file', full,
    '--scope-file', file, '--output', target]);
  assert.throws(() => project(write('absent.json', { ...scope, agentId: 'absent' })));
  assert.throws(() => project(write('partial.json', { channelId: scope.channelId })));
  project(write('target.json', scope));
  assert.equal(statSync(target).mode & 0o777, 0o600);
  assert.equal(participationPolicyDigest(load(target)), participationPolicyDigest(policy));
  runParticipationReview(['init-policy', '--state-dir', stateDir, '--policy-file', target,
    '--output', join(stateDir, 'initial.json')]);
  assert.throws(() => readParticipationRelease({ stateDir, baseline }));
  for (const reviewScope of others)
    assert.throws(() => readParticipationRelease({ stateDir, baseline, reviewScope }), /policy_stale/);
  const release = readParticipationRelease({ stateDir, baseline, reviewScope: scope });
  assert.deepEqual(release, readParticipationRelease({ stateDir, baseline: policy }));
  assert.deepEqual(load(full), baseline);
});

test('a scoped registration keeps worker, final and delivery evidence on the correct policy', async t => {
  const { stateDir, read } = await fixture(t);
  const other = { ...scope, channelId: 'COTHER01' };
  const configured = { ...policy, channels: [other, scope] };
  const digest = participationPolicyDigest(configured);
  const candidate = { ...policy, version: 'candidate', minProbability: .76 };
  const registration = { registrationId: 'registration-a', generation: 1, configuredDigest: digest };
  const ledger = openParticipationEvidence({ stateDir, registration, reviewPolicy: candidate });
  t.after(() => ledger.close());
  const sessionKey = payload('1.0', '').ctx.SessionKey;
  const context = { agentId: scope.agentId, accountId: scope.accountId, channel: 'slack', sessionKey };
  const rows = (target, active) => read.read({ scope: target, policy: active });
  for (const [target, active] of [[other, configured], [scope, candidate]]) {
    const gate = createSlackParticipation({ policy: active, allowPaidJev: true,
      decisions: { evaluate: async () => ({ status: 'ok', result: { answers: {
        dutyRelevant: { type: 'boolean', probabilityTrue: .99 }, helpful: { type: 'boolean', probabilityTrue: .99 },
      } } }) }, writeEvidence: record => ledger.record(record, configured) });
    try {
      for (const [messageId, runId] of [['1200.001', target.channelId], ['1200.002', 'collision']]) {
        const event = payload(messageId, 'question');
        event.ctx.NativeChannelId = event.ctx.ChatId = target.channelId;
        await gate.replyDispatch({ ...event, runId }, host);
      }
    } finally { gate.close(); }
  }
  ledger.observeWorker({ runId: 'collision', resolvedRef: 'mock/ambiguous' }, context, digest);
  for (const [target, active] of [[other, configured], [scope, candidate]]) {
    const runId = target.channelId;
    const ctx = { channelId: 'slack', accountId: scope.accountId, conversationId: runId, runId, sessionKey,
      messageId: '1200.001', senderId };
    ledger.observeWorker({ runId, resolvedRef: 'mock/' + runId }, context, digest);
    ledger.observeFinalPayload({ channel: 'slack', kind: 'final', runId, sessionKey,
      usageState: { agentId: scope.agentId, resolvedRef: 'mock/' + runId } }, ctx, configured, digest);
    ledger.observeSent({ success: true, messageId: '1300.001', to: runId }, ctx, digest);
    const records = rows(target, active);
    const record = records.find(row => row.messageId === '1200.001');
    assert.equal(record.actualModel, 'mock/' + runId);
    assert.equal(record.workerOutputs[0].model, record.actualModel);
    assert.equal(record.delivery, 'slack-sent');
    assert.equal(record.registrationId, target === scope ? registration.registrationId : undefined);
    assert.equal(record.generation, target === scope ? 1 : undefined);
    assert.equal(records.find(row => row.messageId === '1200.002').workerOutputs, undefined);
  }
  assert.deepEqual(rows(scope, configured), []);
  const restarted = openParticipationEvidence({ stateDir, reviewPolicy: candidate,
    registration: { ...registration, registrationId: 'registration-b' } });
  try { restarted.observeWorker({ runId: scope.channelId, resolvedRef: 'mock/late' }, context, digest); }
  finally { restarted.close(); }
  assert.equal(rows(scope, candidate).find(row => row.messageId === '1200.001').workerOutputs.length, 1);
});

test('verify-policy binds a fresh threshold probe to the loaded registration across apply and rollback',
  t => exerciseRollout(t, false));
test('only the selected test tuple adopts the candidate while development and sibling scopes keep their configuration',
  t => exerciseRollout(t, true));

async function exerciseRollout(t, multi) {
  const { default: entry } = await import('../plugins/rein-slack-participation/index.ts');
  const { stateDir, read, missed } = await fixture(t);
  const { write, load } = privateFiles(stateDir);
  const development = { ...scope, channelId: 'CDEV001' };
  const siblings = [development, { ...scope, workspaceId: 'TOTHER01' }, { ...scope, agentId: 'other' },
    { ...scope, accountId: 'other' }];
  const configured = multi ? { ...policy, channels: [...siblings, scope] } : policy;
  const baseline = write('baseline.json', configured);
  const projected = multi ? join(stateDir, 'projected.json') : baseline;
  if (multi) runParticipationReview(['project-policy', '--policy-file', baseline,
    '--scope-file', write('scope.json', scope), '--output', projected]);
  let file = 0;
  const run = (command, ...flags) => {
    const output = join(stateDir, `result-${++file}.json`);
    runParticipationReview([command, '--state-dir', stateDir, '--output', output, ...flags]);
    return load(output);
  };
  const verify = (log, decision, phase = 'before', filePath = baseline) => run('verify-policy', '--policy-file', filePath,
    '--registration-file', write(`log-${file}.json`, log), '--decision-id', decision.id, '--stage-id', staged.id, '--phase', phase);
  const pluginConfig = { policy: configured, policySource: 'review-store', ...(multi ? { reviewScope: scope } : {}) };
  const router = { enabled: true, decision: { allowPaidJev: true }, developmentChannels: [development] };
  const cfg = { plugins: { entries: { 'rein-router': { enabled: true, config: router },
    'rein-slack-participation': { enabled: true, config: pluginConfig } } } };
  let dispose, dispatch, log, score = .76;
  t.after(() => dispose?.());
  function restart() {
    dispose?.();
    log = dispatch = undefined;
    const prefix = 'rein_router_participation_policy ';
    entry.register({ config: cfg, pluginConfig: cfg.plugins.entries['rein-slack-participation'].config,
      runtime: { state: { resolveStateDir: () => stateDir }, decisions: { evaluate: async () => ({ status: 'ok',
        result: { answers: { dutyRelevant: { type: 'boolean', probabilityTrue: .99 },
          helpful: { type: 'boolean', probabilityTrue: score } } } }) } },
      logger: { info(line) { if (line.startsWith(prefix)) log = JSON.parse(line.slice(prefix.length)); }, warn() {} },
      lifecycle: { onDispose(fn) { dispose = fn; } }, on(name, fn) { if (name === 'reply_dispatch') dispatch = fn; } });
    return log;
  }
  async function probe(messageId, active, silent, target = scope) {
    const event = payload(messageId, 'deployment help');
    Object.assign(event.ctx, { AccountId: target.accountId, GroupSpace: target.workspaceId, NativeChannelId: target.channelId,
      ChatId: target.channelId, AgentId: target.agentId, SessionKey: `agent:${target.agentId}:slack:channel:${target.channelId.toLowerCase()}` });
    const result = await dispatch({ ...event, sendPolicy: 'deny' }, { ...host, cfg });
    assert.equal(result?.handled ?? false, silent);
    const decision = read.read({ policy: active, scope: target }).find(row => row.messageId === messageId);
    assert.ok(decision);
    return decision;
  }
  async function checkOthers(messageId) {
    if (!multi) return;
    for (const target of siblings) {
      const decision = await probe(messageId, configured, true, target);
      assert.equal(decision.reason, 'passive');
      assert.equal(decision.version, configured.version);
      for (const key of ['generation', 'registrationId', 'configuredDigest']) assert.ok(!Object.hasOwn(decision, key));
    }
  }

  run('init-policy', '--policy-file', projected);
  const store = openParticipationReviewStore({ stateDir });
  try {
    await ingestParticipationFeedback({ policy, config, request: request(missed),
      evidence: read, store, token, fetchImpl: slackApi(missed).fetchImpl });
  } finally { store.close(); }
  const staged = run('stage-policy', '--candidate-version', 'fixture-v2');
  const first = restart();
  const before = await probe('1100.001', policy, true);
  assert.equal(verify(first, before).generation, 0);
  await checkOthers(before.messageId);
  assert.throws(() => verify(first, missed), /review_invalid/);
  assert.throws(() => verify({ ...first, source: 'config' }, before), /review_invalid/);
  assert.throws(() => verify({ ...first, digest: 'different' }, before), /review_invalid/);
  assert.throws(() => verify({ ...first, configuredDigest: 'wrong-host' }, before), /review_invalid/);
  assert.throws(() => verify(restart(), before), /review_invalid/);
  const applied = run('apply-policy', '--stage-id', staged.id);
  const stale = await probe('1100.002', policy, true);
  assert.throws(() => verify(log, stale), /policy_stale/);
  assert.throws(() => verify(log, stale, 'candidate'), /review_invalid/);
  const candidate = restart();
  const [admitted] = await Promise.all([probe('1100.003', applied.policy, false), checkOthers('1100.003')]);
  assert.throws(() => verify(candidate, admitted), /policy_stale/);
  const receipt = verify(candidate, admitted, 'candidate');
  assert.equal(receipt.generation, 1);
  assert.equal(receipt.digest, staged.report.candidatePolicyDigest);
  assert.equal(receipt.minProbability, .76);
  assert.doesNotMatch(JSON.stringify(receipt), /UALICE|1100\.003|deployment/);
  if (multi) {
    assert.equal(receipt.configuredDigest, participationPolicyDigest(configured));
    assert.throws(() => verify(candidate, admitted, 'candidate', projected), /review_invalid/);
    const dev = read.read({ policy: configured, scope: development }).find(row => row.messageId === admitted.messageId);
    assert.throws(() => verify(candidate, dev, 'candidate'), /review_invalid/);
    // The store still holds the candidate. A different target or an active development room must fall back.
    for (const target of [siblings[1], development]) {
      pluginConfig.reviewScope = target;
      const fallback = restart();
      assert.deepEqual(fallback, { source: 'config', generation: null, version: configured.version,
        digest: participationPolicyDigest(configured) });
      const messageId = target === development ? '1100.007' : '1100.006';
      assert.equal((await probe(messageId, configured, true)).registrationId, undefined);
      await checkOthers(messageId);
    }
    pluginConfig.reviewScope = scope;
    router.developmentChannels.push(scope);
    assert.equal(restart().source, 'config');
    router.developmentChannels.pop();
    assert.equal(restart().source, 'review-store');
    router.slackTextWindow = { channelId: scope.channelId };
    const blocked = await probe('1100.008', applied.policy, true);
    assert.equal(blocked.classifierCalls, 0);
    assert.throws(() => verify(log, blocked, 'candidate'), /review_invalid/);
    delete router.slackTextWindow;
  }
  score = .99;
  const unchanged = await probe('1100.005', applied.policy, false);
  assert.throws(() => verify(log, unchanged, 'candidate'), /review_invalid/);
  score = .76;
  run('rollback-policy', '--stage-id', staged.id);
  assert.throws(() => verify(candidate, admitted, 'candidate'), /policy_stale/);
  const restored = restart();
  assert.throws(() => verify(restored, before, 'restored'), /review_invalid/);
  assert.throws(() => verify({ ...first, generation: 2 }, before, 'restored'), /review_invalid/);
  const after = verify(restored, await probe('1100.004', policy, true), 'restored');
  await checkOthers('1100.004');
  assert.equal(after.generation, 2);
  assert.equal(after.digest, first.digest);
  assert.equal(after.minProbability, .8);
}

test('an independent feedback addition invalidates an already staged policy and prevents a regressing replacement', async t => {
  const { stateDir, read, missed, correct } = await fixture(t);
  const { write } = privateFiles(stateDir);
  const transact = (operation, name, ...options) => {
    const output = join(stateDir, name);
    runParticipationReview([operation, '--state-dir', stateDir, '--output', output, ...options]);
    return JSON.parse(readFileSync(output, 'utf8'));
  };
  const store = openParticipationReviewStore({ stateDir });
  t.after(() => store.close());
  transact('init-policy', 'init.json', '--policy-file', write('original.json', policy));
  await ingestParticipationFeedback({ policy, config, request: request(missed),
    evidence: read, store, token, fetchImpl: slackApi(missed).fetchImpl });
  const staged = transact('stage-policy', 'stage.json', '--candidate-version', 'fixture-v2');
  const holdoutId = '1010.002';
  const holdout = slackApi(correct, { feedback: note(correct, 'correct-silence', holdoutId) });
  await ingestParticipationFeedback({ policy, config, request: request(correct, holdoutId, 'holdout'),
    evidence: read, store, token, fetchImpl: holdout.fetchImpl });
  assert.throws(() => transact('apply-policy', 'stale.json', '--stage-id', staged.id), /router_participation_policy_stale/);
  assert.throws(() => transact('stage-policy', 'regressed.json', '--candidate-version', 'fixture-v3'), /router_participation_review_invalid/);
  assert.deepEqual(transact('status-policy', 'status.json').transitions, []);
});

test('only exact scoped run receipts enrich admitted decisions across restart and same-thread concurrency', async t => {
  const { stateDir } = await fixture(t);
  const sessionKey = payload('1.0', '').ctx.SessionKey;
  const writer = openParticipationEvidence({ stateDir });
  const gate = admittedGate(writer);
  try {
    await Promise.all(['a', 'b'].map((runId, i) =>
      gate.replyDispatch({ ...payload(`1100.00${i}`, 'question'), runId }, host)));
  } finally { gate.close(); writer.close(); }

  const observer = openParticipationEvidence({ stateDir });
  t.after(() => observer.close());
  const ctx = { sessionKey, channel: 'slack', agentId: scope.agentId, accountId: scope.accountId };
  const digest = participationPolicyDigest(policy);
  observer.observeWorker({ runId: 'a', provider: 'mock', model: 'one', assistantTexts: ['NO_REPLY'] }, ctx, digest);
  observer.observeWorker({ runId: 'b', resolvedRef: 'mock/failed', assistantTexts: [] }, ctx, digest);
  observer.observeWorker({ runId: 'b', resolvedRef: 'mock/two', assistantTexts: ['PRIVATE'] }, ctx, digest);
  observer.observeWorker({ runId: 'a', resolvedRef: 'mock/wrong' }, { ...ctx, agentId: 'other' }, digest);
  const sent = { success: true, messageId: '1200.002', to: scope.channelId, runId: 'b' };
  const destination = { channelId: 'slack', accountId: scope.accountId, sessionKey, conversationId: scope.channelId };
  observer.observeSent({ ...sent, messageId: '1200.001', runId: 'a' }, destination, participationPolicyDigest({ ...policy, version: 'another' }));
  observer.observeSent(sent, destination, digest);
  observer.observeSent(sent, destination, digest);
  observer.observeSent({ ...sent, runId: undefined }, destination, digest);
  observer.observeSent({ ...sent, runId: 'a' }, { ...destination, accountId: 'other' }, digest);
  observer.observeSent({ ...sent, runId: 'a' }, { ...destination, sessionKey: 'other' }, digest);
  const rows = observer.read({ policy, scope });
  const a = rows.find(row => row.workerRunId === 'a'), b = rows.find(row => row.workerRunId === 'b');
  assert.equal(a.actualModel, null);
  assert.deepEqual(a.workerOutputs, [{ model: 'mock/one', requestedSilence: true }]);
  assert.equal(a.delivery, 'unobserved');
  assert.equal(b.actualModel, null);
  assert.deepEqual(b.workerOutputs, [{ model: 'mock/failed', requestedSilence: null },
    { model: 'mock/two', requestedSilence: false }]);
  assert.equal(b.delivery, 'slack-sent');
  assert.deepEqual(b.replyMessageIds, [sent.messageId]);
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE/);
});

function admittedGate(ledger) {
  return createSlackParticipation({ policy, allowPaidJev: true,
    decisions: { evaluate: async () => ({ status: 'ok', result: { answers: {
      dutyRelevant: { type: 'boolean', probabilityTrue: .99 }, helpful: { type: 'boolean', probabilityTrue: .99 },
    } } }) }, writeEvidence: (record, dispatcher) => ledger.record(record, policy, dispatcher) });
}

test('native final payload binds the selected model to its source when ingress lacks a run ID', async t => {
  const { stateDir, wrong: stale } = await fixture(t);
  const ledger = openParticipationEvidence({ stateDir });
  const gate = admittedGate(ledger);
  t.after(() => { gate.close(); ledger.close(); });
  await gate.replyDispatch(payload('1100.001', 'fresh'), host);
  const fresh = ledger.read({ policy, scope }).find(row => row.messageId === '1100.001');
  const sessionKey = payload(fresh.messageId, '').ctx.SessionKey, runId = 'worker-final';
  const event = { channel: 'slack', kind: 'final', runId, sessionKey,
    usageState: { agentId: scope.agentId, resolvedRef: 'mock/winner' } };
  const ctx = { channelId: 'slack', accountId: scope.accountId, conversationId: 'channel:' + scope.channelId,
    messageId: fresh.messageId, senderId, runId, sessionKey };
  const digest = participationPolicyDigest(policy);
  const read = () => ledger.read({ policy, scope }).find(row => row.id === fresh.id);
  ledger.observeFinalPayload(event, { ...ctx, messageId: stale.messageId }, policy, digest);
  assert.deepEqual(ledger.readDecision({ policy, scope, decisionId: stale.id }).decision, stale);
  for (const override of [{ messageId: '999.888' }, { senderId: 'UWRONG01' }, { sessionKey: 'wrong' }])
    ledger.observeFinalPayload(event, { ...ctx, ...override }, policy, digest);
  assert.equal(read().actualModel, null);
  ledger.observeFinalPayload(event, ctx, policy, digest);
  assert.equal(read().actualModel, 'mock/winner');
  assert.equal(read().workerRunId, runId);
  assert.equal(read().delivery, 'unobserved');
});


test('root-thread inspection returns a bounded readback, including ambiguity and unavailable transport', async t => {
  const { wrong, read } = await fixture(t);
  const inspect = options => inspectParticipationThread({ policy, config, decisionId: wrong.id, evidence: read, token,
    fetchImpl: slackApi(wrong, { latest: '2000.000000', omitFeedback: true, ...options }).fetchImpl,
    clock: () => new Date(2000000) });
  const empty = await inspect({});
  assert.equal(empty.slackThread.outcome, 'no-bot-reply-visible');
  assert.equal(empty.decision.delivery, 'unobserved');
  const reply = { type: 'message', thread_ts: wrong.messageId, ts: '1010.003', user: botUser, bot_id: botId };
  const visible = await inspect({ otherMessages: [reply, note(wrong)] });
  assert.deepEqual(visible.slackThread.botReplyIds, [reply.ts]);
  assert.equal(visible.slackThread.otherReplyCount, 1);
  assert.doesNotMatch(JSON.stringify(visible), /PRIVATE SOURCE|nori-feedback/);
  await assert.rejects(inspect({ repliesUnavailable: true }));
  await assert.rejects(inspect({ originMessage: { ...source(wrong), thread_ts: '999.001' } }));
});

test('native dispatcher settles only its own visible final without a send run ID', { timeout: 15000 }, async t => {
  const sdk = createRequire(new URL('../plugins/rein-slack-participation/package.json', import.meta.url));
  const { createReplyDispatcher } = await import(sdk.resolve('openclaw/plugin-sdk/reply-runtime'));
  const { stateDir, read } = await fixture(t);
  const ledger = openParticipationEvidence({ stateDir });
  const gate = admittedGate(ledger);
  t.after(() => { gate.close(); ledger.close(); });
  const digest = participationPolicyDigest(policy);
  const rows = () => read.read({ policy, scope });
  const threadId = '900.001';
  const cases = ['visible', 'hidden', 'partial', 'cancelled', 'multiple', 'rerouted', 'pending'];
  const turns = [];
  for (const [i, kind] of cases.entries()) {
    const messageId = '1200.00' + i, runId = 'worker-' + kind;
    const incoming = payload(messageId, 'PRIVATE');
    incoming.ctx.MessageThreadId = threadId;
    const sessionKey = incoming.ctx.SessionKey;
    const ctx = { channelId: 'slack', accountId: scope.accountId, conversationId: scope.channelId,
      messageId, senderId, sessionKey, runId };
    const dispatcher = createReplyDispatcher({
      beforeDeliver: reply => {
        const event = { channel: 'slack', kind: 'final', runId, sessionKey, payload: reply,
          usageState: { agentId: scope.agentId, resolvedRef: 'mock/' + kind } };
        ledger.observeFinalPayload(event, ctx, policy, digest);
        return kind === 'cancelled' ? null : reply;
      },
      deliver: async () => {
        if (kind === 'partial') return { ambiguous: true };
        if (kind === 'pending') return { suppression: { reason: 'adapter_returned_no_identity' } };
        return { visibleReplySent: kind !== 'hidden' };
      },
    });
    await gate.replyDispatch({ ...incoming, sendPolicy: 'allow', shouldRouteToOriginating: kind === 'rerouted' },
      { ...host, dispatcher });
    turns.push({ dispatcher, kind });
  }
  await Promise.all(turns.reverse().map(async ({ dispatcher, kind }) => {
    dispatcher.sendFinalReply({ text: 'PRIVATE' });
    if (kind === 'multiple') dispatcher.sendFinalReply({ text: 'PRIVATE' });
    dispatcher.markComplete();
    await dispatcher.waitForIdle();
  }));
  await new Promise(resolve => setImmediate(resolve));
  for (const kind of cases) {
    const row = rows().find(item => item.workerRunId === 'worker-' + kind);
    assert.equal(row.workerAgentId, scope.agentId);
    assert.equal(row.actualModel, 'mock/' + kind);
    assert.equal(row.threadId, threadId);
    assert.equal(row.delivery, kind === 'visible' ? 'slack-visible' : 'unobserved', kind);
    assert.equal(row.replyMessageIds, undefined);
  }
  const visible = rows().find(row => row.delivery === 'slack-visible');
  const reply = { type: 'message', thread_ts: threadId, ts: '1300.001', bot_id: botId };
  const inspect = () => inspectParticipationThread({ policy, config, decisionId: visible.id, evidence: read, token,
    fetchImpl: slackApi(visible, { originMessage: { ...source(visible), thread_ts: threadId },
      latest: '2000.000000', omitFeedback: true, otherMessages: [reply, { ...reply, ts: '1300.002' }] }).fetchImpl,
    clock: () => new Date(2000000) });
  assert.deepEqual((await inspect()).slackThread.verifiedReplyIds, []);
  ledger.observeSent({ success: true, messageId: reply.ts, to: scope.channelId, runId: visible.workerRunId },
    { channelId: 'slack', accountId: scope.accountId, sessionKey: payload('1.0', '').ctx.SessionKey,
      conversationId: scope.channelId }, digest);
  const report = await inspect();
  assert.deepEqual(report.slackThread.verifiedReplyIds, [reply.ts]);
  assert.equal(report.decision.finalDelivery, 'slack-visible');
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

test('rejected and late settlement never change delivery or revive a disposed ledger', async t => {
  const { stateDir, read } = await fixture(t);
  let warnings = 0;
  const ledger = openParticipationEvidence({ stateDir, evidenceUnavailable: () => { warnings++; } });
  const gate = admittedGate(ledger);
  const late = Promise.withResolvers();
  for (const [messageId, waitForIdle] of [['1400.001', async () => { throw new Error('unavailable'); }],
    ['1400.002', () => late.promise]]) {
    const incoming = payload(messageId, 'PRIVATE'), sessionKey = incoming.ctx.SessionKey;
    await gate.replyDispatch({ ...incoming, sendPolicy: 'allow' },
      { ...host, dispatcher: { supportsSettledReceipt: true, waitForIdle } });
    const runId = 'run-' + messageId;
    ledger.observeFinalPayload({ channel: 'slack', kind: 'final', runId, sessionKey,
      usageState: { agentId: scope.agentId, resolvedRef: 'mock/worker' } },
    { channelId: 'slack', accountId: scope.accountId, conversationId: scope.channelId,
      messageId, senderId, sessionKey, runId }, policy, participationPolicyDigest(policy));
  }
  await new Promise(resolve => setImmediate(resolve));
  gate.close();
  ledger.close();
  late.resolve({ anyVisibleDelivered: true, counts: { final: { delivered: 1, deliveredNotVisible: 0,
    cancelled: 0, failedBeforeSend: 0, failedAfterSend: 0 } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warnings, 1);
  assert.deepEqual(read.read({ policy, scope }).filter(row => row.workerRunId).map(row => row.delivery),
    ['unobserved', 'unobserved']);
});
