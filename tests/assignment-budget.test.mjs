import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { channel, fixture, id, openIntake, pageInfo, project, team } from './fixtures/assignment-intake.mjs';

const startsAt = 1780000000000;
const model = 'typesafe/jev-1.13.0';
const next = '1780000001.000001';
const blocker = { action: 'record_blocker', detail: 'Date column group', nextStep: 'Prepare a sample' };
function limit(f, maxDecisions = 1, patch = {}) {
  f.setDecisionWindow({ startsAt, expiresAt: startsAt + 60000, model, maxDecisions, ...patch });
  f.calls = [];
  f.onDecision = ({ purpose, assertCurrent }, state) => {
    assertCurrent();
    f.calls.push(state.candidates?.length ?? purpose);
  };
  return f;
}

function candidate(i) {
  return { team, project, state: { type: 'started' },
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000' + i, identifier: 'DEM-' + i,
    createdAt: '2026-05-27T10:00:00Z', url: 'https://linear.app/demo/issue/DEM-' + i + '/other',
    title: 'Group', description: 'Goal: Prepare a group report\nAcceptance: Sample includes group',
    attachments: { nodes: [], pageInfo } };
}

test('a synthetic registration, every 64-item batch and progress share the same pre-call cap', async t => {
  for (const cap of [2, 3, 4]) {
    const f = fixture(t);
    f.enableProgress();
    limit(f, cap);
    f.matches = Array(64).fill('different');
    for (let i = 100; i < 165; i++) f.issues.push(candidate(i));
    assert.equal((await f.run()).status, cap === 2 ? 'unavailable' : 'paired');
    assert.equal(f.posts.length, cap === 2 ? 0 : 1);
    if (cap > 2) assert.equal((await f.call(blocker)).status, cap === 3 ? 'unavailable' : 'blocked');
    assert.equal(f.comments.length, cap === 4 ? 1 : 0);
    assert.deepEqual(f.calls, ['rein-acp.assignment', 64, 1, 'rein-acp.assignment-progress'].slice(0, cap));
    assert.deepEqual(f.githubWrites, []);
  }
});

test('a lost result is never refunded, duplicated on reload or reset by editing an overlapping window', async t => {
  const f = limit(fixture(t), 2);
  let late;
  f.onDecision = ({ assertCurrent }) => { late = assertCurrent; throw Error('timeout'); };
  assert.equal((await f.run()).status, 'unavailable');
  assert.throws(late);
  for (const patch of [{ startsAt: startsAt + 1 }, { model: 'typesafe/jev-1.16.0' }, { maxDecisions: 3 }]) {
    const changed = limit(openIntake(f.stateDir), 2, patch);
    assert.equal((await changed.run({ eventId: next })).status, 'unavailable');
    assert.equal(changed.calls.length, 0);
  }
  const reloaded = limit(openIntake(f.stateDir), 2);
  assert.equal((await reloaded.run()).status, 'unavailable');
  assert.equal((await reloaded.run({ eventId: next })).status, 'paired');
  assert.equal((await reloaded.run({ eventId: '1780000002.000001' })).status, 'unavailable');
  assert.deepEqual(reloaded.calls, ['rein-acp.assignment']);
  assert.equal(reloaded.posts.length, 1);
  assert.equal((await reloaded.lookup('DEM-7', '1780000003.000001')).identifier, 'DEM-7');
  assert.equal(reloaded.calls.length, 1);
});

test('a second worker cannot reuse a pending event or spend the last slot', async t => {
  const first = limit(fixture(t));
  const other = limit(openIntake(first.stateDir));
  const pending = Promise.withResolvers(), done = Promise.withResolvers();
  first.onDecision = ({ assertCurrent }) => { assertCurrent(); pending.resolve(); return done.promise; };
  const inflight = first.run();
  await pending.promise;
  try {
    for (const eventId of [id, next]) assert.equal((await other.run({ eventId })).status, 'unavailable');
    assert.equal(other.calls.length, 0);
  } finally { done.resolve(); }
  assert.equal((await inflight).status, 'paired');
});

test('only fresh mentioned user text can spend and only with the pinned hosted model', async t => {
  const f = limit(fixture(t));
  for (const dispatch of [{ WasMentioned: false }, { MediaUrl: 'fixture' }, { MessageSidFull: next },
    { GroupSpace: 'TOTHER01' }, { SenderId: 'UOTHER01' }, { NativeChannelId: 'COTHER01' }])
    await f.run({ dispatch });
  for (const eventId of ['1779999999.999999', '1780000006.000001']) await f.run({ eventId });
  f.tail = true; await f.run({ eventId: next }); f.tail = false;
  f.host.agents.defaults.decisionModel = 'typesafe/jev-latest';
  await f.run();
  f.host.agents.defaults.decisionModel = model;
  f.host.plugins.entries.typesafe.config = { baseUrl: 'https://synthetic.invalid' };
  await f.run();
  delete f.host.plugins.entries.typesafe.config;
  assert.equal(f.calls.length + f.requests.length, 0);
  assert.equal((await f.run()).status, 'paired');
});

test('each decision uses the remaining window and keeps an earlier native timeout', async t => {
  const f = fixture(t);
  f.enableProgress();
  limit(f, 3);
  f.now = startsAt + 5000;
  f.matches = ['different'];
  f.issues.push(candidate(100));
  f.onDecision = ({ purpose, timeoutMs, assertCurrent }) => {
    assertCurrent();
    f.calls.push([purpose, timeoutMs]);
    f.now = startsAt + (f.calls.length === 1 ? 55000 : 58000);
  };
  assert.equal((await f.run()).status, 'paired');
  assert.equal((await f.call(blocker)).status, 'blocked');
  assert.deepEqual(f.calls, [['rein-acp.assignment', 8000], ['rein-acp.assignment-match', 5000],
    ['rein-acp.assignment-progress', 2000]]);
});

test('window cancellation interrupts a delayed first send or resend even without another SDK check', async t => {
  for (const sent of [0, 1]) {
    const f = limit(fixture(t));
    f.now = startsAt + 59970; // Hold the fixture clock still to isolate cancellation from result checks.
    const attempts = [];
    let cancelled;
    f.onDecision = async ({ assertCurrent, signal, timeoutMs }) => {
      assertCurrent();
      if (sent) attempts.push('first');
      try {
        await delay(250, undefined, { signal });
        attempts.push(sent ? 'resend' : 'first');
      } catch (error) { cancelled = [error.name, signal.reason.name, timeoutMs]; }
      // Return nominal success even if the transport swallowed cancellation.
    };
    assert.equal((await f.run()).status, 'unavailable');
    assert.deepEqual(cancelled, ['AbortError', 'TimeoutError', 30]);
    assert.equal(attempts.length, sent);
    assert.equal(f.requests.length, 0);
    const again = limit(openIntake(f.stateDir));
    assert.equal((await again.run({ eventId: next })).status, 'unavailable');
    assert.deepEqual(again.calls, []);
  }
});

test('a result check can reject expiry but cannot undo two sends between callbacks', async t => {
  const f = limit(fixture(t));
  f.now = startsAt + 59999;
  const attempts = [];
  f.onDecision = ({ assertCurrent, signal }) => {
    assertCurrent();
    // Simulate a transport retry without yielding to the deadline timer.
    const send = () => { if (!signal.aborted) attempts.push(f.now); };
    send();
    f.now++;
    send();
  };
  assert.equal((await f.run()).status, 'unavailable');
  assert.deepEqual(attempts, [startsAt + 59999, startsAt + 60000]);
  assert.equal(f.requests.length, 0);
});

test('the original caller can still cancel a windowed review', async t => {
  const f = limit(fixture(t));
  const caller = new AbortController(), reason = Error('synthetic cancellation');
  f.signal = caller.signal;
  let observed;
  f.onDecision = ({ assertCurrent, signal }) => {
    assertCurrent();
    caller.abort(reason);
    observed = signal.reason;
  };
  assert.equal((await f.run()).status, 'unavailable');
  assert.equal(observed, reason);
  assert.equal(f.requests.length, 0);
});

test('excess SDK checks, revocation, expiry and drift invalidate even an apparently successful response', async t => {
  for (const change of [
    f => { f.host.plugins.entries['rein-router'].config.decision.allowPaidJev = false; },
    f => { f.host.plugins.entries['rein-acp'].config.assignmentIntake.projectId = 'changed'; },
    f => { f.now = startsAt + 60000; },
    f => { f.host.agents.defaults.decisionModel = 'typesafe/jev-1.16.0'; },
    (_f, check) => { for (let i = 0; i < 32; i++) check(); },
  ]) {
    const f = limit(fixture(t));
    let refused = false;
    f.onDecision = ({ assertCurrent }) => {
      change(f, assertCurrent);
      try { assertCurrent(); } catch { refused = true; }
    };
    assert.equal((await f.run()).status, 'unavailable');
    assert.ok(refused);
    assert.equal(f.requests.length, 0);
  }
});

test('invalid windows and unavailable ledgers fail before evaluation, older intents remain usable', async t => {
  for (const patch of [{ maxDecisions: 0 }, { maxDecisions: 13 }, { model: 'typesafe/jev-latest' },
    { expiresAt: startsAt }, { expiresAt: startsAt + 900001 }, { unknown: true }])
    await assert.rejects(limit(fixture(t), 1, patch).run(), /assignment_policy_invalid/);
  const f = fixture(t);
  assert.equal((await f.run()).status, 'paired');
  limit(f);
  assert.equal((await f.lookup('DEM-7')).identifier, 'DEM-7');
  const db = new DatabaseSync(join(f.stateDir, 'assignment-intake', 'intents.sqlite'));
  try { db.exec('CREATE TABLE assignment_decisions (broken TEXT)'); } finally { db.close(); }
  assert.equal((await f.run({ eventId: next })).status, 'unavailable');
  assert.equal(f.calls.length, 0);
  assert.equal(f.posts.length, 1);
});

test('process death during evaluation does not restore the last slot or prevent a later independent window', async t => {
  const f = limit(fixture(t));
  const script = fileURLToPath(new URL('./fixtures/assignment-interruption.mjs', import.meta.url));
  const w = f.host.plugins.entries['rein-acp'].config.assignmentIntake.decisionWindow;
  const child = spawnSync(process.execPath, [script, f.stateDir, JSON.stringify(w)], { timeout: 10000, encoding: 'utf8' });
  assert.equal(child.status, 18, child.error?.message ?? child.stderr);
  assert.equal((await f.run({ eventId: next })).status, 'unavailable');
  assert.equal(f.calls.length, 0);
  limit(f, 1, { startsAt: w.expiresAt, expiresAt: w.expiresAt + 60000 });
  f.now = w.expiresAt + 5000;
  assert.equal((await f.run({ eventId: next })).status, 'unavailable');
  assert.equal((await f.run({ eventId: '1780000061.000001' })).status, 'paired');
  assert.equal(f.calls.length, 1);
});

function pairWindow(f) {
  const entries = f.host.plugins.entries;
  const routing = entries['rein-router'].config;
  const { decisionWindow, senders } = entries['rein-acp'].config.assignmentIntake;
  f.host.agents.entries = { main: { model: { primary: 'rein-magpie/auto', fallbacks: [] } } };
  f.host.channels = { slack: { enabled: true, channels: {
    [channel.channelId]: { enabled: true, users: [...senders], requireMention: true },
  } } };
  routing.defaultRoute = 'general';
  routing.slackAssignmentWindow = { ...decisionWindow, channelId: channel.channelId, workspaceId: channel.workspaceId,
    senderIds: [...senders], maxGatewayRequestsPerDay: 3 };
  return routing;
}

test('losing a matched subscription window during an assignment cancels further checks and writes', async t => {
  const f = limit(fixture(t));
  const routing = pairWindow(f);
  let entered = false;
  f.onDecision = ({ assertCurrent }) => {
    assertCurrent();
    entered = true;
    delete routing.slackAssignmentWindow;
    assertCurrent();
  };
  assert.equal((await f.run()).status, 'unavailable');
  assert.ok(entered);
  assert.equal(f.requests.length, 0);
});

test('question, progress inquiry and idea still reach the assignment veto without a tracker mutation', async t => {
  const f = limit(fixture(t), 3);
  for (const [index, CommandBody] of ['Where can I download the weekly report?', 'How is the report coming along?',
    'Maybe a date column would be useful.'].entries()) {
    assert.equal((await f.run({ eventId: '178000000' + index + '.000001', dispatch: { CommandBody } })).status, 'unavailable');
  }
  assert.deepEqual(f.calls, Array(3).fill('rein-acp.assignment'));
  assert.deepEqual([f.posts, f.githubWrites, f.requests], [[], [], []]);
});

test('a decision response without the native preflight cannot authorize a write or refund a slot', async t => {
  const f = limit(fixture(t));
  f.onDecision = undefined;
  assert.equal((await f.run()).status, 'unavailable');
  assert.equal((await f.run({ eventId: next })).status, 'unavailable');
  assert.equal(f.reviews, 1);
  assert.equal(f.requests.length, 0);
});

const reviewAgentId = 'nori-assignment-review';
const terms = 'add date column to weekly report export sample includes by Friday prepare a Test assignment links One matching issue for Nori only Check'.split(' ');
function dedicated(f, publicTerms = terms) {
  f.useLinearApp();
  f.setPublicTerms(publicTerms);
  limit(f, 2, { reviewAgentId });
  pairWindow(f);
  f.host.agents.defaults.decisionModel = 'typesafe/jev-latest';
  f.host.agents.ownership = 'explicit';
  f.host.agents.entries[reviewAgentId] = { decisionModel: model, tools: { deny: ['*'] }, skills: [] };
  f.issues.push({ team, project, state: { type: 'completed' }, identifier: 'DEM-8',
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000008', url: 'https://linear.app/demo/issue/DEM-8/other',
    title: 'Test assignment links', createdAt: '2026-05-27T10:00:00Z',
    description: 'Goal: Test assignment links\nAcceptance: One matching issue for Nori only\nNext: Check links',
    attachments: { nodes: [], pageInfo } });
  f.owners = [];
  f.onDecision = ({ purpose, agentId, assertCurrent }) => { assertCurrent(); f.owners.push([purpose, agentId]); };
  return f;
}

test('a dedicated decision owner reviews and compares a closed candidate before one new registration', async t => {
  const f = dedicated(fixture(t));
  f.matches = ['different'];
  const original = structuredClone(f.host.agents);
  assert.equal((await f.run()).status, 'paired');
  assert.deepEqual(f.owners, [['rein-acp.assignment', reviewAgentId], ['rein-acp.assignment-match', reviewAgentId]]);
  assert.deepEqual(f.comparison.candidates, [{ goal: 'Test assignment links', acceptance: 'One matching issue for Nori only' }]);
  assert.deepEqual(f.host.agents, original);
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies[0].thread, id);
  assert.deepEqual(f.githubWrites, []);
  assert.equal((await f.run({ eventId: next })).status, 'unavailable');
  assert.equal(f.owners.length, 2);
});

test('withheld history, uncertain matches and a confirmed closed match never authorize another write', async t => {
  for (const match of ['withheld', 'possible', 'same']) {
    const f = dedicated(fixture(t), match === 'withheld' ? terms.filter(word => word !== 'matching') : terms);
    f.matches = [match];
    assert.equal((await f.run()).status, match === 'same' ? 'closed' : 'clarify');
    assert.equal(f.owners.length, match === 'withheld' ? 1 : 2);
    assert.equal(f.posts.length, 0);
  }
});

test('the review owner cannot inherit main, alias a role, use a channel binding or outlive its paired window', async t => {
  for (const change of [
    f => { delete f.host.agents.entries[reviewAgentId]; },
    f => { delete f.host.agents.entries[reviewAgentId].decisionModel; },
    f => { f.host.agents.entries[reviewAgentId].decisionModel = 'typesafe/jev-latest'; },
    f => { f.host.agents.entries[reviewAgentId.toUpperCase()] = {}; },
    f => { f.host.agents.entries[reviewAgentId].tools.deny = []; },
    f => { f.host.agents.entries[reviewAgentId].skills = ['other']; },
    f => { f.host.bindings = [{ agentId: reviewAgentId }]; },
    f => { f.host.models = { providers: { typesafe: {} } }; },
    f => { delete f.host.plugins.entries['rein-router'].config.slackAssignmentWindow; },
    f => { delete f.host.plugins.entries['rein-router'].config.slackAssignmentWindow.reviewAgentId; },
  ]) {
    const f = dedicated(fixture(t));
    f.host.agents.defaults.decisionModel = model;
    change(f);
    assert.equal((await f.run()).status, 'unavailable');
    assert.equal(f.owners.length + f.requests.length, 0);
  }
  await assert.rejects(limit(fixture(t), 1, { reviewAgentId: 'main' }).run(), /assignment_policy_invalid/);
});

test('revoking a dedicated reviewer blocks retry without switching to main or refunding the claim', async t => {
  const f = dedicated(fixture(t));
  f.onDecision = ({ assertCurrent }) => {
    assertCurrent();
    delete f.host.agents.entries[reviewAgentId];
    assert.throws(assertCurrent);
  };
  assert.equal((await f.run()).status, 'unavailable');
  assert.equal(f.reviews, 1);
  assert.equal(f.requests.length, 0);
  const again = dedicated(openIntake(f.stateDir));
  assert.equal((await again.run()).status, 'unavailable');
  assert.deepEqual(again.owners, []);
});

test('only the bounded decision calls change owner, including an authorized progress review', async t => {
  const f = fixture(t);
  f.enableProgress();
  dedicated(f, [...terms, 'group']);
  f.issues.length = 0;
  assert.equal((await f.run()).status, 'paired');
  assert.equal((await f.call(blocker)).status, 'blocked');
  assert.deepEqual(f.owners, [['rein-acp.assignment', reviewAgentId], ['rein-acp.assignment-progress', reviewAgentId]]);
  const regular = fixture(t);
  let owner;
  regular.onDecision = options => { owner = options.agentId; };
  assert.equal((await regular.run()).status, 'paired');
  assert.equal(owner, 'main');
});

test('a provider failure during comparison never falls back to the shared model or permits creation', async t => {
  const f = dedicated(fixture(t));
  const owners = [];
  f.onDecision = ({ agentId, purpose, assertCurrent }) => {
    assertCurrent();
    owners.push(agentId);
    if (purpose === 'rein-acp.assignment-match') throw Error('synthetic timeout');
  };
  assert.equal((await f.run()).status, 'unavailable');
  assert.equal((await f.run({ eventId: next })).status, 'unavailable');
  assert.deepEqual(owners, [reviewAgentId, reviewAgentId]);
  assert.deepEqual([f.posts, f.githubWrites, f.replies], [[], [], []]);
});
