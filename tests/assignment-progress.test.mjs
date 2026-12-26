import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { channel, fixture, id, openIntake } from './fixtures/assignment-intake.mjs';

const blocker = { action: 'record_blocker', detail: 'Date column group', nextStep: 'Prepare a sample' };
const answer = { action: 'record_unblock', detail: 'Second group', nextStep: 'Prepare a second group sample' };
const message = 'DEM-7 use the second group for the date column, please continue with a sample';
const event = '1780000002.000001';
const admin = 'UDEMO002';

async function blocked(t) {
  const f = fixture(t);
  f.enableProgress();
  assert.equal((await f.run({ runId: 'first-native' })).status, 'paired');
  assert.match(f.prompt, /record_blocker/);
  assert.equal((await f.call(blocker)).status, 'blocked');
  return f;
}

function restart(first) {
  const f = openIntake(first.stateDir);
  f.enableProgress();
  f.issues = first.issues;
  f.expectedMessage = message;
  f.env = { TEST_URL: 'http://127.0.0.1:9999', TEST_CALLER: 'fixture', TEST_CREDENTIAL: 'synthetic' };
  f.host.plugins.entries['rein-operations'] = { enabled: true, config: { foundationDb: {
    enabled: true, workspaces: [{ platform: 'slack', workspaceId: channel.workspaceId, nativeChannelIds: [channel.channelId] }],
    proposalChannelIds: [channel.channelId], boardChannelIds: [channel.channelId], backendApiBaseUrlEnvVar: 'TEST_URL',
    agentCallerIdEnvVar: 'TEST_CALLER', agentCredentialEnvVar: 'TEST_CREDENTIAL',
  } } };
  f.admin = true;
  f.transportForProfile = () => ({
    async relayIngress(tuple) {
      f.sender = tuple.platform_user_id;
      return { ok: true, body: { ok: true, assertion: 'synthetic' } };
    },
    async resolveIdentity() {
      f.onIdentity?.();
      return { ok: true, body: { ok: true, status: 'resolved', contact_id: 'verified', is_administrator: f.admin } };
    },
  });
  f.resolve = (thread = event, runId = 'second-native') => f.lookup(message, event, thread, { sender: admin, runId });
  return f;
}

test('two fresh parent turns across restart append verifiable progress to the same pair and retain human edits', async t => {
  const first = await blocked(t);
  const f = restart(first);
  const issue = f.issues[0];
  issue.description += '\n\nHuman note: CANARY';
  issue.comments.nodes.unshift({ id: 'human', body: 'CANARY', user: { id: 'human' } });
  const resolved = await f.resolve();
  assert.equal(resolved.progress.blocker, blocker.detail);
  assert.equal(resolved.progress.previousNextStep, blocker.nextStep);
  assert.equal(resolved.progress.goal, 'Add date column to weekly report export');
  assert.match(f.prompt, /record_unblock/);
  f.commentLost = true;
  const result = await f.call(answer);
  assert.equal(result.status, 'unblocked');
  assert.equal(result.githubIssue, 42);
  assert.equal(result.nextStep, answer.nextStep);
  assert.equal(f.sender, admin);
  assert.equal(f.comments.length, 1);
  assert.equal(f.comments[0].issueId, issue.id);
  assert.ok(f.comments[0].body.includes(first.comments[0].id));
  assert.match(f.comments[0].body, /Next: Prepare a second group sample/);
  assert.match(issue.description, /CANARY/);
  assert.equal(issue.comments.nodes[1].id, 'human');
  assert.doesNotMatch(JSON.stringify([resolved, result, f.comments, first.comments]), /CANARY|native|UDEMO|TSAMPLE/);
  const db = new DatabaseSync(join(f.stateDir, 'assignment-intake/intents.sqlite'), { readOnly: true });
  try {
    assert.deepEqual(db.prepare('SELECT run,comment,source FROM progress ORDER BY phase').all().map(r => [r.run,r.comment,r.source]),
      [['first-native', first.comments[0].id, issue.id], ['second-native', f.comments[0].id, issue.id]]);
  } finally { db.close(); }
  assert.equal(f.posts.length + f.githubWrites.length, 0);
  assert.equal((await f.resolve()).progress, undefined);
  assert.equal((await f.call(answer)).status, 'conflict');
  assert.equal(f.comments.length, 1);
});

test('fresh backend authority, current pair, session, approved fields and review are mandatory', async t => {
  const first = await blocked(t);
  for (const change of [
    f => { f.admin = false; }, f => { f.wrongBot = true; }, f => { f.trusted = false; },
    f => { f.host.plugins.entries['rein-operations'].enabled = false; },
    f => { f.host.plugins.entries['rein-operations'].config.foundationDb.workspaces[0].workspaceId = 'TOTHER'; },
    f => { f.onIdentity = () => { f.host.plugins.entries['rein-operations'].enabled = false; }; },
    f => { f.member = false; }, f => { f.host.plugins.entries['rein-acp'].config.assignmentIntake.progressComments = false; },
  ]) {
    const f = restart(first);
    await f.resolve();
    change(f);
    assert.notEqual((await f.call(answer)).status, 'unblocked');
    assert.equal(f.comments.length, 0);
  }
  const f = restart(first);
  await f.resolve(id);
  assert.equal((await f.call(answer)).status, 'conflict');
  await f.resolve(event, 'first-native');
  assert.equal((await f.call(answer)).status, 'conflict');
  await f.resolve();
  for (const extra of [{ detail: 'private' }, { task: 'DEM-7' }, { runId: 'fake' }])
    assert.equal((await f.call({ ...answer, ...extra })).status, 'unavailable');
  assert.equal(f.comments.length, 0);
});

test('human edits during review stop dispatch, edits during append survive and prevent automatic continuation', async t => {
  const f = restart(await blocked(t));
  await f.resolve();
  f.onReview = () => { f.issues[0].comments.nodes.push({ id: 'new', body: 'human change' }); };
  assert.equal((await f.call(answer)).status, 'conflict');
  assert.equal(f.comments.length, 0);
  delete f.onReview;
  await f.resolve();
  f.onComment = issue => { issue.state.type = 'completed'; };
  assert.equal((await f.call(answer)).status, 'conflict');
  assert.equal(f.issues[0].comments.nodes.at(-1).body, 'human change');
  assert.equal((await f.resolve()).status, 'closed');
  assert.equal(f.comments.length, 1);
});

test('concurrent administrators and lost writes leave one claim, never a replay after restart', async t => {
  const first = await blocked(t);
  const a = restart(first), b = restart(first);
  await Promise.all([a.resolve(), b.lookup(message, '1780000003.000001', undefined, { sender: admin, runId: 'other-run' })]);
  a.dropComment = b.dropComment = true;
  const results = await Promise.all([a.call(answer), b.call(answer)]);
  assert.deepEqual(results.map(x => x.status).sort(), ['conflict', 'write_unknown']);
  assert.equal(a.comments.length + b.comments.length, 1);
  const after = restart(first);
  await after.resolve();
  assert.equal((await after.call(answer)).status, 'conflict');
  assert.equal(after.comments.length, 0);
});

test('legacy pair, redelivery and stale traffic cannot acquire a new blocker on upgrade', async t => {
  const first = fixture(t);
  assert.equal((await first.run()).status, 'paired');
  assert.doesNotMatch(first.prompt, /record_blocker/);
  Object.assign(first.issues[0], { updatedAt: first.issues[0].createdAt, comments: { nodes: [], pageInfo: { hasNextPage: false } } });
  const f = restart(first);
  delete f.expectedMessage;
  assert.equal((await f.run()).status, 'paired');
  assert.equal((await f.call(blocker)).status, 'conflict');
  assert.equal((await f.lookup(message, '1779990000.000001')).block, true);
  assert.equal(f.comments.length, 0);
});

test('a human revision to the accepted goal or the original blocker requires reconciliation', async t => {
  const f = restart(await blocked(t));
  const issue = f.issues[0], original = issue.description;
  issue.description = original.replace('weekly report', 'second report');
  assert.equal((await f.resolve()).progressStatus, 'unconfirmed');
  assert.equal((await f.call(answer)).status, 'conflict');
  issue.description = original;
  issue.comments.nodes[0].body += ' changed';
  assert.equal((await f.resolve()).progressStatus, 'unconfirmed');
  assert.equal((await f.call(answer)).status, 'conflict');
  assert.equal(f.comments.length, 0);
});

test('progress survives restart only under the same verified Linear app and author', async t => {
  const first = fixture(t);
  first.useLinearApp();
  first.enableProgress();
  assert.equal((await first.run({ runId: 'first-native' })).status, 'paired');
  assert.equal((await first.call(blocker)).status, 'blocked');
  for (const author of [null, '57']) {
    const changed = restart(first);
    if (author) changed.useLinearApp(author);
    assert.equal((await changed.resolve()).progressStatus, 'unconfirmed');
    assert.equal(changed.comments.length, 0);
  }
  const f = restart(first);
  f.useLinearApp();
  assert.ok((await f.resolve()).progress);
  f.detail = { ...f.detail, performed_via_github_app: null };
  assert.equal((await f.call(answer)).status, 'conflict');
  assert.equal(f.comments.length, 0);
  const same = restart(first);
  same.useLinearApp();
  assert.ok((await same.resolve()).progress);
  assert.equal((await same.call(answer)).status, 'unblocked');
  assert.equal(same.comments.length, 1);
  assert.deepEqual(same.githubWrites, []);
});
