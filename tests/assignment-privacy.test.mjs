import assert from 'node:assert/strict';
import test from 'node:test';
import { draft, fixture, id, message, peerUrl, policy, repo } from './fixtures/assignment-intake.mjs';

const canary = 'VioletOrchard';
const privateMessage = message + '\nPrivate notes: ' + canary;
const outsider = 'UOTHER01';
const approved = { eventId: '1780000002.000001', thread: id, dispatch: { CommandBody: message } };

test('private source stays out of both trackers through approval, lost response and redelivery', async t => {
  const f = fixture(t);
  f.mirrors = [];
  // Only the simulated integration copies committed Linear content. Never derive it from the expected draft.
  f.afterCreate = () => {
    const source = f.issues.at(-1);
    f.mirrors.push({ number: 42, title: source.title, body: source.description, html_url: peerUrl,
      repository_url: repo, user: { type: 'Bot', id: Number(policy.syncBotId) }, created_at: '2026-05-28T10:00:01Z' });
  };

  f.expectedMessage = privateMessage;
  const refused = await f.run({ dispatch: { CommandBody: privateMessage } });
  assert.equal(refused.block, true);
  assert.equal(f.reviews, 0);
  f.expectedMessage = message;
  // Even with a clean current message, no field may carry over a private term.
  for (const field of ['goal', 'criteria', 'constraints', 'nextStep']) {
    const result = await f.run({ ...approved, args: { ...draft, [field]: canary } });
    assert.equal(result.status, 'unavailable');
  }
  assert.equal(f.reviews, 0);
  f.vetoPublication = true;
  const veto = await f.run({ eventId: '1780000001.000001', thread: id });
  assert.equal(veto.status, 'unavailable');
  assert.equal(f.reviews, 1);
  assert.deepEqual([f.requests, f.posts, f.issues, f.mirrors, f.replies], [[], [], [], [], []]);

  f.vetoPublication = false;
  f.lost = true;
  // Hide the attachment during recovery and the first sync check.
  f.delay = 2;
  const first = await f.run(approved);
  assert.ok(f.order.filter(op => op === 'AssignmentIssue').length >= 3);
  const retry = await f.run({ ...approved, runId: 'redelivery' });
  for (const result of [first, retry]) {
    assert.equal(result.status, 'paired');
    assert.equal(result.identifier, 'DEM-7');
    assert.equal(result.githubIssue, 42);
    assert.equal(result.delivered, true);
  }
  assert.equal(f.issues.length, 1);
  const [source] = f.issues;
  assert.match(source.id, /^[a-f0-9-]{36}$/);
  const title = draft.goal + ' [nori:' + source.id + ']';
  const description = ['Goal: ' + draft.goal, 'Acceptance: ' + draft.criteria,
    'Constraints: ' + draft.constraints, 'Next: ' + draft.nextStep].join('\n\n');
  assert.deepEqual(f.posts, [{ id: source.id, projectId: policy.projectId, teamId: policy.teamId, title, description }]);
  assert.deepEqual([source.title, source.description], [title, description]);
  assert.deepEqual(source.attachments.nodes, [{ url: peerUrl }]);
  assert.deepEqual(f.mirrors.map(m => [m.html_url, m.title, m.body]), [[peerUrl, title, description]]);
  assert.deepEqual(f.githubWrites, []);
  assert.deepEqual(f.replies.map(r => r.thread), [id]);
  const observed = JSON.stringify([f.requests, f.issues, f.mirrors, f.replies, refused, veto, first, retry]);
  for (const text of [canary, message]) assert.ok(!observed.includes(text));
});

test('a member without a sender grant and a wrong delivery audience cannot create or update the original', async t => {
  const f = fixture(t);
  f.enableProgress();
  const denied = [
    { sender: outsider },
    { delivery: '1779999999.000001' },
  ];
  for (const options of denied) {
    const result = await f.run({ ...options, dispatch: { CommandBody: message } });
    if (options.sender) assert.equal(result.block, true);
    else assert.equal(result.status, 'unavailable');
  }
  assert.equal(f.reviews, 0);
  assert.deepEqual([f.requests, f.replies, f.posts, f.comments], [[], [], [], []]);

  assert.equal((await f.run(approved)).status, 'paired');
  const original = structuredClone(f.issues);
  const count = f.requests.length;
  for (const options of denied) {
    const result = await f.lookup('DEM-7 use the second group', '1780000003.000001', id, options);
    const update = await f.call({ action: 'record_blocker', detail: 'Date column group', nextStep: draft.nextStep });
    for (const response of [result, update]) {
      if (options.sender) assert.equal(response.block, true);
      else assert.equal(response.status, 'unavailable');
      assert.doesNotMatch(JSON.stringify(response), /DEM-7|weekly report|githubIssue|linear\.app/);
    }
  }
  assert.equal(f.requests.length, count);
  assert.deepEqual(f.issues, original);
  assert.deepEqual([f.comments, f.githubWrites], [[], []]);
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
});
