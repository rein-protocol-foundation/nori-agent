import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { validateAcpConfig } from '../plugins/rein-acp/runtime.mjs';
import { fixture, actor, channel, draft, id, message, pageInfo, peerUrl, policy, project, raw, repo, team, uuid } from './fixtures/assignment-intake.mjs';

test('authorized ordinary assignment writes Linear first, replies in the original thread, then verifies the official mirror', async t => {
  const f = fixture(t);
  const outcome = await f.run({ thread: '1779999999.111111' });
  assert.equal(outcome.status, 'paired');
  assert.equal(outcome.githubIssue, 42);
  assert.equal(outcome.delivered, true);
  assert.equal(f.posts.length, 1);
  assert.ok(f.order.indexOf('AssignmentCandidates') < f.order.indexOf('RegisterAssignment'));
  assert.ok(f.order.indexOf('thread') < f.order.indexOf(repo + '/issues/42'));
  assert.equal(f.posts[0].id, f.issues[0].id);
  assert.equal(f.posts[0].projectId, policy.projectId);
  assert.equal(f.posts[0].teamId, policy.teamId);
  assert.equal(f.replies[0].thread, '1779999999.111111');
  assert.equal(f.replies[0].channelId, channel.channelId);
  assert.ok(f.replies[0].text.includes(outcome.url));
  for (const field of ['goal', 'criteria', 'nextStep']) {
    assert.ok(f.posts[0].description.includes(draft[field]));
    assert.ok(f.replies[0].text.includes(draft[field]));
  }
  assert.ok(f.posts[0].description.includes(draft.constraints));
  assert.ok(!JSON.stringify(f.posts).includes(actor));
});

test('Nori membership refusal prevents registration and a fresh authorized assignment gets the Nori thread notice', async t => {
  const f = fixture(t);
  f.member = false;
  const refusal = await f.run();
  assert.equal(refusal.outcome, 'block');
  assert.equal(refusal.message, 'Nori could not verify your current membership in this trusted private channel.');
  assert.equal(f.reviews, 0);
  assert.deepEqual(f.order, []);
  assert.deepEqual(f.replies, []);
  f.member = true;
  const eventId = '1780000002.000001';
  assert.equal((await f.run({ eventId })).status, 'paired');
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
  assert.equal(f.replies[0].thread, eventId);
  assert.match(f.replies[0].text, /^Nori · Linear DEM-7 /);
});

test('multiline assignments preserve the complete message for review without admitting commands, private or oversized input', async t => {
  const f = fixture(t);
  for (const CommandBody of ['\n  /stop\n' + message, message + '\nprivate material',
    message + '\ndo not\npublish', 'a'.repeat(600) + '\n' + 'b'.repeat(600)]) {
    assert.equal((await f.run({ dispatch: { CommandBody } })).block, true);
  }
  assert.equal(f.reviews, 0);
  f.expectedMessage = message.replace(' and ', '\r\nand ');
  const outcome = await f.run({ dispatch: { CommandBody: f.expectedMessage } });
  assert.equal(outcome.status, 'paired');
  assert.equal(f.reviews, 1);
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
});

test('absent policy removes the action and invalid grants cannot enable it', () => {
  const config = validateAcpConfig({ ...raw, assignmentIntake: undefined });
  const tool = createTaskLoop({ config }).toolFactory.create({ agentId: 'main' });
  assert.ok(!tool.parameters.properties.action.enum.includes('register_assignment'));
  assert.ok(!tool.parameters.properties.action.enum.includes('resolve_assignment'));
  for (const delta of [{ senders: [] }, { publicSyncApproved: false }, { channelId: 'CELSE001' },
    { publicTerms: ['*'] }, { repository: '../other' }, { projectId: '' }])
    assert.throws(() => validateAcpConfig({ ...raw, assignmentIntake: { ...policy, ...delta } }));
});

test('questions, discussion and untrusted, stale, private or mismatched Slack ingress cannot trigger lookup or writes', async t => {
  const f = fixture(t);
  for (const dispatch of [{ SenderIsBot: true }, { SenderId: 'UOTHER00' }, { InboundAccessAuthorized: false },
    { AccountId: 'other' }, { GroupSpace: 'TOTHER00' }, { InputProvenance: { kind: 'inter_session' } },
    { CommandBody: 'private material' }, { CommandBody: 'Use DEM-7 for this' }, { CommandBody: 'Where is the report?' },
    { CommandBody: 'Maybe we could add a date column' }]) await f.run({ dispatch });
  await f.run({ written: 'unrelated' });
  await f.run({ delivery: '1779999999.000001' });
  await f.run({ eventId: '1779900000.111111' });
  assert.equal(f.reviews, 2);
  assert.deepEqual(f.order, []);
  assert.deepEqual(f.replies, []);
  const result = await f.run();
  assert.equal(result.status, 'paired');
});

test('tool cannot choose a destination or export arbitrary text, and billing switch and current audience remain authoritative', async t => {
  const f = fixture(t);
  for (const extra of [{ repository: 'other/project' }, { criteria: 'phone numbers' }, { goal: 'https://example.org' },
    { nextStep: '' }, { goal: '@everyone' }, { goal: '   ' }])
    assert.equal((await f.run({ args: { ...draft, ...extra } })).status, 'unavailable');
  f.host.plugins.entries['rein-router'].config.decision.allowPaidJev = false;
  assert.equal((await f.run()).status, 'unavailable');
  f.host.plugins.entries['rein-router'].config.decision.allowPaidJev = true;
  f.host.plugins.entries['rein-acp'].config.assignmentIntake.senders = [];
  assert.equal((await f.run()).status, 'unavailable');
  assert.equal(f.reviews, 0);
  assert.deepEqual(f.order, []);
});

test('membership revocation after lookup prevents the mutation and link', async t => {
  const f = fixture(t);
  f.onLookup = () => { f.member = false; };
  assert.equal((await f.run()).status, 'unavailable');
  assert.ok(f.order.includes('AssignmentCandidates'));
  assert.deepEqual(f.posts, []);
  assert.deepEqual(f.replies, []);
});

test('concurrent dispatch, restart and repeated event share the durable creation and delivery claims', async t => {
  const f = fixture(t);
  const started = Promise.withResolvers(), proceed = Promise.withResolvers();
  f.onCreate = async () => { started.resolve(); await proceed.promise; };
  const first = f.run();
  await started.promise;
  assert.equal((await f.run()).status, 'write_unknown');
  assert.equal((await f.run({ eventId: '1780000001.000000' })).status, 'write_unknown');
  proceed.resolve();
  assert.equal((await first).status, 'paired');
  assert.equal((await f.run()).status, 'paired');
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
  assert.equal((await f.run({ args: { ...draft, goal: 'Add second date column' } })).status, 'clarify');
  assert.equal(f.posts.length, 1);
});

test('lost response recovers the exact source, delayed mirror is read-only, unknown outcomes never repeat', async t => {
  const f = fixture(t);
  f.lost = true;
  f.delay = 4; // Recovery read plus three mirror observations.
  const pending = await f.run();
  assert.equal(pending.status, 'sync_pending');
  assert.equal(pending.identifier, 'DEM-7');
  assert.equal(f.replies.length, 1);
  assert.equal((await f.run()).status, 'paired');
  assert.equal(f.posts.length, 1);
  const unknown = fixture(t);
  unknown.noEffect = true;
  for (let i = 0; i < 2; i++) assert.equal((await unknown.run()).status, 'write_unknown');
  assert.equal(unknown.posts.length, 1);
  assert.equal(unknown.replies.length, 0);
});

test('scoped discovery reuses one exact match. Incomplete, ambiguous and title-only matches block creation', async t => {
  const original = fixture(t);
  await original.run();
  const f = fixture(t);
  f.incomplete = true;
  assert.equal((await f.run()).status, 'unavailable');
  f.incomplete = false;
  f.issues.push({ ...original.issues[0], description: 'Something else' });
  assert.equal((await f.run()).status, 'clarify');
  f.issues = [...original.issues, { ...original.issues[0], id: uuid(8) }];
  assert.equal((await f.run()).status, 'clarify');
  f.issues = original.issues;
  assert.equal((await f.run()).status, 'paired');
  assert.equal(f.posts.length, 0);
});

test('manual issue, duplicate mirror and multiple attachments never prove native synchronization', async t => {
  const f = fixture(t);
  f.wrongBot = true;
  assert.equal((await f.run()).status, 'conflict');
  f.wrongBot = false; f.duplicate = true;
  assert.equal((await f.run()).status, 'conflict');
  f.duplicate = false;
  f.issues[0].attachments.nodes.push({ url: peerUrl + '1' });
  assert.equal((await f.run()).status, 'conflict');
  assert.equal(f.posts.length, 1);
});

test('account or repository mismatch refuses before any project issues are read', async t => {
  for (const flag of ['wrongRepo', 'wrongActor']) {
    const f = fixture(t);
    f[flag] = true;
    assert.equal((await f.run()).status, 'unavailable');
    assert.ok(!f.order.includes('AssignmentCandidates'));
    assert.equal(f.posts.length, 0);
  }
});

test('an uncertain Slack send never counts as delivery or triggers a second adapter write', async t => {
  const f = fixture(t);
  f.noReceipt = true;
  for (let i = 0; i < 2; i++) {
    const result = await f.run();
    assert.equal(result.status, 'paired');
    assert.equal(result.delivered, false);
    assert.equal(result.url, f.issues[0].url);
  }
  assert.equal(f.replies.length, 1);
  assert.equal(f.posts.length, 1);
});

test('different drafting of the same unconfirmed assignment in another thread cannot bypass the durable claim', async t => {
  const f = fixture(t);
  f.noEffect = true;
  assert.equal((await f.run()).status, 'write_unknown');
  const changed = { ...draft, goal: 'Weekly report date column', criteria: 'Sample includes date column' };
  assert.equal((await f.run({ eventId: '1780000001.000001', args: changed })).status, 'clarify');
  assert.equal(f.posts.length, 1);
});

const second = '1780000002.000002', third = '1780000003.000003';
function similar(issue) {
  return { ...issue, id: uuid(8), identifier: 'DEM-8', url: 'https://linear.app/demo/issue/DEM-8/second',
    title: 'Add second date column', description: 'Goal: Add second date column\n\nAcceptance: Sample includes second date column',
    attachments: { nodes: [], pageInfo } };
}

test('links and identifiers come only from fresh Slack text and the GitHub path requires the unique official pair', async t => {
  const f = fixture(t);
  await f.run();
  const issue = f.issues[0];
  f.order.length = 0;
  for (const text of [issue.url, '<' + peerUrl + '>', 'DEM-7', '继续 https://linear.app/demo/issue/DEM-7']) {
    const result = await f.lookup(text);
    assert.equal(result.status, 'resolved');
    assert.equal(result.url, issue.url);
  }
  assert.ok(f.order.includes(repo + '/issues/42'));
  for (const flag of ['wrongBot', 'duplicate']) {
    f[flag] = true;
    assert.equal((await f.lookup(peerUrl, second)).status, 'clarify');
    f[flag] = false;
  }
  f.issues.push({ ...similar(issue), attachments: issue.attachments });
  assert.equal((await f.lookup(peerUrl, second)).status, 'clarify');
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
  assert.equal(f.comparison, undefined);
});

test('rejects forged, mixed, stale and private references without reading issues or accepting tool-selected IDs', async t => {
  const f = fixture(t);
  for (const text of ['DEM-7 DEM-8', 'OTHER-7', 'private DEM-7', peerUrl + '?foo', peerUrl.replace('public', 'other'),
    'https://linear.app/other/issue/DEM-7/sample', 'https://example.org/DEM-7', '<' + peerUrl + '|DEM-7>']) {
    assert.equal((await f.lookup(text)).block, true, text);
  }
  assert.equal((await f.lookup('DEM-7', '1779900000.111111')).block, true);
  assert.equal((await f.lookup('DEM-7', second, second, { delivery: third })).status, 'unavailable');
  assert.equal((await f.lookup('DEM-7', second, second, { args: draft })).status, 'unavailable');
  assert.equal((await f.lookup('Continue', second, second, { args: { action: 'resolve_assignment', task: 'DEM-7' } })).status, 'unavailable');
  assert.deepEqual(f.order, []);
  assert.equal(f.reviews, 0);
});

test('original thread survives restart and cannot be retargeted by a conflicting event or reference', async t => {
  const f = fixture(t);
  await f.run();
  f.issues.push(similar(f.issues[0]));
  assert.equal((await f.lookup('继续昨天的任务', second, id)).identifier, 'DEM-7');
  assert.equal((await f.lookup('DEM-8', third, id)).status, 'clarify');
  assert.equal((await f.lookup('DEM-8', second)).status, 'clarify');
  assert.equal(f.comparison, undefined);
  assert.equal(f.posts.length, 1);
});

test('a clear cross-thread paraphrase reuses the authorized source even when proposed as a new draft', async t => {
  const f = fixture(t);
  await f.run();
  f.matches = ['same'];
  f.expectedMessage = '继续昨天的周报日期列，先给我看样例';
  const result = await f.lookup(f.expectedMessage);
  assert.equal(result.status, 'resolved');
  assert.equal(result.identifier, 'DEM-7');
  assert.equal(f.comparison.message, f.expectedMessage);
  assert.deepEqual(f.comparison.candidates, [{ goal: draft.goal, acceptance: draft.criteria, constraints: draft.constraints }]);
  const changed = { ...draft, goal: 'Weekly report date column', criteria: 'Sample includes date column' };
  assert.equal((await f.run({ dispatch: { CommandBody: f.expectedMessage }, args: changed, eventId: second })).url, result.url);
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
});

test('two plausible deliverables require a fresh choice, then only the selected source is bound', async t => {
  const f = fixture(t);
  await f.run();
  f.issues.push(similar(f.issues[0]));
  f.matches = ['same', 'possible'];
  const result = await f.lookup('What about yesterday’s report?', second);
  assert.equal(result.status, 'clarify');
  assert.deepEqual(result.choices.map(c => c.identifier), ['DEM-7', 'DEM-8']);
  assert.equal((await f.lookup('DEM-8', third, second)).identifier, 'DEM-8');
  assert.equal((await f.lookup('Continue', '1780000004.000004', second)).identifier, 'DEM-8');
  assert.equal((await f.lookup('DEM-7', third, second)).status, 'clarify');
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
});

test('closed and archived follow-ups report only safe recorded results and cannot restart, register or reopen', async t => {
  const f = fixture(t);
  await f.run();
  const issue = f.issues[0];
  issue.state.type = 'completed';
  assert.equal((await f.run()).status, 'closed');
  issue.description += '\n\nResult: Sample includes date column';
  const result = await f.lookup('DEM-7 was returned');
  assert.equal(result.status, 'closed');
  assert.equal(result.result, 'Sample includes date column');
  assert.equal(result.url, issue.url);
  issue.archivedAt = issue.createdAt;
  issue.state.type = 'started';
  issue.description += '\nResult: private material';
  const archived = await f.lookup('Continue', second, id);
  assert.equal(archived.status, 'closed');
  assert.equal(archived.result, null);
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
});

test('foreign project and team never reach matching, output or issue reads, even by ID', async t => {
  const f = fixture(t);
  await f.run();
  const other = { ...similar(f.issues[0]), description: 'Goal: second group\nAcceptance: second sample' };
  f.issues.push({ ...other, project: { id: uuid(9) } }, { ...other, team: { id: uuid(9) } });
  f.order.length = 0;
  assert.equal((await f.lookup('DEM-8')).status, 'clarify');
  assert.ok(!f.order.includes('AssignmentIssue'));
  f.matches = ['same'];
  f.confidence = 0.65;
  const result = await f.lookup('Which report?', second);
  assert.equal(result.status, 'clarify');
  assert.equal(result.choices.length, 1);
  assert.doesNotMatch(JSON.stringify([result, f.comparison]), /second group|DEM-8/);
  f.onRead = () => { f.member = false; };
  const revoked = await f.lookup('DEM-7', third);
  assert.equal(revoked.status, 'unavailable');
  assert.doesNotMatch(JSON.stringify(revoked), /DEM-7/);
});

test('incomplete evidence, missing binding target and low confidence never trigger fallback creation', async t => {
  const f = fixture(t);
  await f.run();
  f.incomplete = true;
  assert.equal((await f.lookup('DEM-7')).status, 'unavailable');
  f.incomplete = false;
  f.issues = [similar(f.issues[0])];
  f.matches = ['same'];
  assert.equal((await f.lookup('Continue', second, id)).status, 'clarify');
  f.confidence = 0.7;
  assert.equal((await f.lookup('Continue', third)).status, 'clarify');
  assert.equal(f.posts.length, 1);
});

test('a differently worded concurrent assignment cannot overtake a pending project write', async t => {
  const f = fixture(t);
  const started = Promise.withResolvers(), proceed = Promise.withResolvers();
  f.onCreate = async () => { started.resolve(); await proceed.promise; };
  const first = f.run();
  await started.promise;
  f.expectedMessage = 'Prepare a sample weekly export with a date field';
  const args = { ...draft, goal: 'Weekly report date column', criteria: 'Sample includes date column' };
  f.onCreate = undefined;
  try {
    const concurrent = await f.run({ eventId: second, dispatch: { CommandBody: f.expectedMessage }, args });
    assert.equal(concurrent.status, 'clarify');
  } finally { proceed.resolve(); await first; }
  f.matches = ['same'];
  assert.equal((await f.run({ eventId: third, dispatch: { CommandBody: f.expectedMessage }, args })).status, 'resolved');
  assert.equal(f.posts.length, 1);
});

test('a fresh independent deliverable can still register after a negative comparison, but uncertain evidence cannot', async t => {
  const f = fixture(t);
  f.issues.push({ ...similar({ team, project, state: { type: 'started' }, createdAt: '2026-05-27T10:00:00Z' }),
    description: 'Goal: Prepare a group report\nAcceptance: Sample includes group' });
  f.matches = ['different'];
  f.confidence = 0.6;
  assert.equal((await f.run()).status, 'clarify');
  assert.equal(f.posts.length, 0);
  f.confidence = 0.99;
  assert.equal((await f.run({ eventId: second })).status, 'paired');
  assert.equal(f.posts.length, 1);
  assert.equal(f.issues.length, 2);
});

test('unapproved issue text stays out of decisions and choices, with explicit lookup still available', async t => {
  const f = fixture(t);
  await f.run();
  f.issues[0].description = 'Goal: private material\nAcceptance: Sample includes date column';
  const result = await f.lookup('Continue yesterday’s task');
  assert.equal(result.status, 'clarify');
  assert.equal(f.comparison, undefined);
  const explicit = await f.lookup('DEM-7', second);
  assert.equal(explicit.status, 'resolved');
  assert.doesNotMatch(JSON.stringify([result, explicit]), /private material/);
  assert.equal(f.posts.length, 1);
});

test('short Slack replies resolve the original thread but cannot register a draft', async t => {
  const f = fixture(t);
  await f.run();
  for (const [text, event] of [['继续', second], ['继续吧', third]]) {
    assert.equal((await f.lookup(text, event, id)).identifier, 'DEM-7');
    assert.match(f.prompt, /resolve_assignment/);
    assert.doesNotMatch(f.prompt, /register_assignment/);
    assert.equal((await f.lookup(text, event, id, { args: draft })).status, 'unavailable');
  }
  assert.equal((await f.lookup('   ')).block, true);
  assert.equal((await f.lookup('/go')).block, true);
  assert.equal(f.posts.length, 1);
  assert.equal(f.reviews, 1);
});

test('a three-character Linear identifier can select a scoped ticket', async t => {
  const f = fixture(t, 'A');
  f.issues.push({ ...similar({ team: { ...team, key: 'A' }, project, state: { type: 'started' },
    createdAt: '2026-05-27T10:00:00Z' }), identifier: 'A-1', url: 'https://linear.app/demo/issue/A-1/second' });
  assert.equal((await f.lookup('A-1')).identifier, 'A-1');
  assert.equal(f.posts.length, 0);
});

test('Linear app attribution is explicit, exclusive and independent of the read credential', () => {
  const { syncBotId, ...base } = policy;
  const validate = fields => validateAcpConfig({ ...raw, assignmentIntake: { ...base, ...fields } });
  assert.equal(validate({ syncBotId }).assignmentIntake.syncBotId, syncBotId);
  assert.equal(validate({ syncLinearAppAuthorId: '56' }).assignmentIntake.syncLinearAppAuthorId, '56');
  for (const fields of [{}, { syncBotId, syncLinearAppAuthorId: '56' },
    ...[null, '', '0', '056', '56 ', 'synthetic', 56, ['56'], '9007199254740993'].map(syncLinearAppAuthorId => ({ syncLinearAppAuthorId }))])
    assert.throws(() => validate(fields), /assignment_policy_invalid/);
});

test('Linear app on behalf of the configured author pairs once, recovers and resolves via GitHub', async t => {
  const f = fixture(t);
  f.useLinearApp();
  f.lost = true;
  const pair = await f.run();
  assert.equal(pair.status, 'paired');
  assert.equal(pair.githubIssue, 42);
  assert.equal((await f.run()).status, 'paired');
  assert.equal((await f.lookup(peerUrl)).identifier, pair.identifier);
  assert.equal(f.posts.length, 1);
  assert.equal(f.replies.length, 1);
  assert.deepEqual(f.githubWrites, []);
  assert.doesNotMatch(JSON.stringify([pair, f.replies]), /linear-code|synthetic|1658531/);
});

test('app and author identity must match on both reads, even with the same title, login and attachment', async t => {
  const f = fixture(t);
  f.useLinearApp();
  const good = f.detail;
  for (const side of ['detail', 'listed']) {
    for (const patch of [
      { user: null }, { user: { ...good.user, type: 'Bot' } }, { user: { ...good.user, id: 12 } },
      { user: { ...good.user, id: '56' } }, { user: { ...good.user, id: [56] } },
      { performed_via_github_app: null }, { performed_via_github_app: undefined },
      ...[{ id: 1658531 }, { slug: 'linear-code' }, { id: 1658531, slug: 'other' },
        { id: 99, slug: 'linear-code' }, { id: '1658531', slug: 'linear-code' }].map(performed_via_github_app => ({ performed_via_github_app })),
      { created_at: '2026-05-28T09:59:59Z' }, { pull_request: {} }, { repository_url: repo + '-other' },
      { html_url: peerUrl + '1' },
    ]) {
      f[side] = { ...good, ...patch };
      assert.notEqual((await f.run()).status, 'paired', side + JSON.stringify(patch));
      assert.equal((await f.lookup(peerUrl)).status, 'clarify');
    }
    f[side] = good;
  }
  f.duplicate = true;
  assert.equal((await f.run()).status, 'conflict');
  f.duplicate = false;
  f.issues[0].attachments.nodes.push({ url: peerUrl + '1' });
  assert.equal((await f.run()).status, 'conflict');
  assert.equal(f.posts.length, 1);
  assert.deepEqual(f.githubWrites, []);
  const legacy = fixture(t);
  legacy.detail = legacy.listed = { ...good, user: { ...good.user, id: Number(policy.syncBotId) } };
  assert.equal((await legacy.run()).status, 'conflict');
});
