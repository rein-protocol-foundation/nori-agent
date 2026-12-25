import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { delegateText } from '../plugins/rein-cmo/member-results.mjs';
import { cardBlocks, manualPosts } from '../plugins/rein-cmo/manual-post.mjs';
import { runAction } from '../plugins/rein-cmo/store.mjs';
import { review } from './cmo-review-fixture.mjs';

const scope = { channelId: 'CMARKETING', accountId: 'default', workspaceId: 'TEXAMPLE', agentId: 'main', botTokenEnvVar: 'SYNTHETIC' };
const worker = { role: 'cmo', id: 'cmo-run:fixture' };
const source = 'https://example.org/advisory';
const post = { kind: 'original', body: 'A & B\nTry a smaller scope.', notes: 'New advisory today. ' + source,
  sourceUrl: source, audience: 'builders', cta: 'read' };
const url = 'https://x.com/reinfoundation/status/999';
const now = () => '2026-12-07T18:00:00.000Z';
const image = { mimeType: 'image/jpeg', buffer: Buffer.from('ffd8ff00ffd9', 'hex') };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-card-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const dbPath = join(dir, 'state.sqlite');
  const act = (action, args = {}, actor = { role: 'operator', id: 'fixture' }) =>
    runAction(dbPath, action, args, actor, { now: () => new Date(now()) });
  act('set_account', { accountId: '1234', reason: 'fixture' });
  act('start_run', { runId: 'fixture', job: 'delegation', deliverable: 'x_draft', draftCount: 2 });
  const calls = [];
  const config = { dbPath, slackMemberChannels: [scope], manualPostChannelId: scope.channelId };
  const deps = { now, authorize: async () => true, fetchImpl: async (endpoint, options) => {
    const host = new URL(endpoint).hostname;
    assert.ok(['slack.com', 'files.slack.com'].includes(host));
    assert.equal(options.redirect, 'error');
    if (host === 'files.slack.com') {
      assert.equal(options.headers.authorization, undefined);
      assert.deepEqual(options.body, image.buffer);
    }
    calls.push([endpoint.split('/').pop(), typeof options.body === 'string' && JSON.parse(options.body)]);
    return Response.json({ ok: true, channel: scope.channelId, ts: '123.456', upload_url: 'https://files.slack.com/upload', file_id: 'FTEST' });
  } };
  const cards = () => manualPosts(() => config, () => ({ commands: { ownerAllowFrom: ['slack:UOWNER1'] } }), deps);
  const inbound = (content, senderId = 'UOWNER1', thread = '123.456') => cards().beforeDispatch({ isGroup: true, content },
    { channelId: 'slack', accountId: 'default', sessionKey: 'agent:main:slack:channel:cmarketing:thread:' + thread, senderId });
  const direct = (draft, overrides) => review((action, args, actor) =>
    act(action, args, { ...actor, manualRoute: cards().route(scope.channelId) }), draft, draft.body, overrides);
  return { act, calls, cards, inbound, config, deps, direct };
}

test('reviewed original skips the command, attaches saved pixels, records only the matching thread once', async t => {
  const { act, calls, cards, inbound, direct } = fixture(t);
  const draft = act('create_draft', { ...post, topicReason: '读者可以用这个例子检查权限范围。',
    scheduledAt: '2026-12-08T17:00:00.000Z', imageBrief: { prompt: 'A scope' } }, worker);
  const edition = direct(act('attach_reviewed_image', { draftId: draft.id, expectedVersion: 1 }, { ...worker, reviewedImage: image }));
  assert.equal(edition.approvedVersion, null);
  assert.equal(edition.manualCard, 'queued');
  assert.equal(await inbound('approve abcdef123456'), undefined);
  const result = delegateText({ ...act('delegation_result', { runId: 'fixture' }), status: 'completed' });
  assert.match(result, /要求交付 2 项/); // This fixture still owes a second draft.
  assert.doesNotMatch(result, /approve|批准/);
  assert.ok(result.includes(post.body), 'the requesting thread retains copy even while the card is pending');
  await Promise.all([cards().deliver(), cards().deliver()]);
  assert.deepEqual(calls.map(x => x[0]), ['chat.postMessage', 'files.getUploadURLExternal', 'upload', 'files.completeUploadExternal', 'chat.update']);
  assert.equal(calls[3][1].thread_ts, '123.456');
  const card = calls.at(-1)[1];
  assert.equal(card.blocks[1].text.text, post.body);
  assert.equal(card.blocks[0].text.text, '这条推文审过了，你看这样发合适吗？');
  assert.equal(card.blocks[2].text.text, '建议在洛杉矶时间 2026年12月8日 09:00（PST）发布。');
  assert.equal(card.blocks[3].text.text, draft.topicReason);
  assert.equal(card.blocks.at(-1).text.text, card.text);
  assert.equal(edition.topicReason, draft.topicReason);
  assert.equal(act('delegation_result', { runId: 'fixture' }).drafts[0].topicReason, draft.topicReason);
  assert.match(card.text, /手动发帖.*回复新帖链接/);
  assert.doesNotMatch(JSON.stringify(card), /New advisory|你需要做|Nori 已完成/);
  assert.equal(JSON.stringify(card).split(source).length, 2);
  assert.equal(card.unfurl_links, false);
  const delivered = act('get_draft', { draftId: draft.id });
  assert.equal(delivered.manualCard, 'sent');
  assert.equal(delivered.publishedUrl, null);
  assert.equal(delivered.approvedVersion, null);
  assert.equal(act('status').audit.some(event => event.action === 'approve_draft'), false);
  assert.doesNotMatch(JSON.stringify(card), /批准|approve|获批/);
  assert.equal(await inbound(url, 'UOTHER1'), undefined);
  assert.equal(await inbound(url, undefined, '999.123'), undefined);
  assert.equal(await inbound('https://x.com/other/status/123'), undefined);
  for (let i = 0; i < 2; i++) assert.match((await inbound('<' + url + '?s=20>')).text, /已发布/);
  const saved = act('get_draft', { draftId: draft.id });
  assert.equal(saved.publishedUrl, url);
  assert.equal(saved.publication.verification, 'owner_reported');
  const assignment = act('delegation_result', { runId: 'fixture' });
  assert.match(delegateText({ ...assignment, status: 'completed' }), /负责人说已经发了，我还没核实/);
  assert.equal(act('status').audit.filter(a => a.action === 'manual_publish').length, 1);
  const summary = act('weekly_review', { week: '2026-12-07', experiment: 'test', hypothesis: 'test', successMeasure: 'test' });
  assert.equal(summary.verified, 0);
  assert.equal(summary.ownerReported, 1);
});

test('web reply includes target and rejects stale receipts, disabled route and revoked membership', async t => {
  const { act, calls, cards, inbound, config, deps } = fixture(t);
  const sourceUrl = 'https://x.com/maintainer/status/111';
  const draft = review(act, act('create_draft', { ...post, kind: 'manual_reply', sourceUrl }, worker));
  config.manualPostChannelId = undefined;
  await cards().deliver();
  config.manualPostChannelId = scope.channelId;
  deps.authorize = async () => false;
  await assert.rejects(cards().deliver(), { code: 'slack_authority_unavailable' });
  assert.equal(calls.length, 0);
  deps.authorize = async () => true;
  await cards().deliver();
  assert.equal(calls[0][1].blocks[2].text.text, '回复目标\n' + sourceUrl);
  assert.equal(JSON.stringify(calls[0][1]).split(sourceUrl).length, 2);
  assert.match((await inbound(url.replace('999', '111'))).text, /未能登记/);
  act('update_draft', { draftId: draft.id, expectedVersion: draft.version, body: 'Changed', reason: 'edit' }, worker);
  assert.match((await inbound(url)).text, /未能登记/);
  assert.equal(act('get_draft', { draftId: draft.id }).publishedUrl, null);
});

test('uncertain Slack sends do not repeat on restart', async t => {
  const { act, cards, deps } = fixture(t);
  review(act, act('create_draft', { ...post, kind: 'manual_reply', sourceUrl: 'https://x.com/example/status/123' }, worker));
  let count = 0;
  deps.fetchImpl = async () => { count++; throw new Error('Lost acknowledgement'); };
  await assert.rejects(cards().deliver(), /Lost acknowledgement/);
  await cards().deliver();
  assert.equal(count, 1);
});

test('old, rejected, paused and rebound originals do not enter the delivery channel', async t => {
  const { act, calls, cards, direct } = fixture(t);
  const first = act('create_draft', post, worker);
  review(act, first); // Existing PASS without a new host handoff.
  const other = act('create_draft', { ...post, body: 'New text' }, worker);
  direct(other, { verdict: 'REJECT', reasons: ['missing evidence'] });
  await cards().deliver();
  assert.equal(calls.length, 0);
  const edit = act('update_draft', { draftId: other.id, expectedVersion: 1, body: 'Revised text', reason: 'fix' }, worker);
  direct(edit);
  act('pause', { reason: 'pause' });
  await cards().deliver();
  act('resume', { reason: 'resume' });
  act('set_account', { accountId: '999', reason: 'change' });
  act('set_account', { accountId: '1234', reason: 'restore' });
  await cards().deliver();
  assert.equal(calls.length, 0);
});

test('direct original card stays bound to its exact route, version and owner', async t => {
  const { act, calls, config, cards, direct, inbound } = fixture(t);
  const edition = direct(act('create_draft', post, worker));
  assert.equal(cards().route('COTHER'), undefined);
  config.slackMemberChannels = [{ ...scope, workspaceId: 'TOTHER' }];
  await cards().deliver();
  assert.equal(calls.length, 0);
  config.slackMemberChannels = [scope];
  await cards().deliver();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].blocks[1].text.text, edition.body);
  act('update_draft', { draftId: edition.id, expectedVersion: edition.version, body: 'New copy', reason: 'edit' }, worker);
  assert.match((await inbound(url)).text, /未能登记/);
  assert.equal(act('get_draft', { draftId: edition.id }).publishedUrl, null);
});

test('a lost original card acknowledgement stays unconfirmed and is not sent again', async t => {
  const { act, cards, direct, deps } = fixture(t);
  const edition = direct(act('create_draft', post, worker));
  let attempts = 0;
  deps.fetchImpl = async () => { attempts++; throw new Error('lost receipt'); };
  await assert.rejects(cards().deliver(), /lost receipt/);
  await cards().deliver();
  assert.equal(attempts, 1);
  assert.equal(act('get_draft', { draftId: edition.id }).manualCard, 'unconfirmed');
});

test('cards never turn delivery time or internal notes into a recommendation', t => {
  const { act } = fixture(t);
  for (const topicReason of ['line one\nline two', '<!channel>', 'x'.repeat(241)]) {
    assert.throws(() => act('create_draft', { ...post, topicReason }, worker), { code: 'invalid_input' });
  }
  for (const scheduledAt of [null, undefined, now(), '2026-12-06T01:00:00Z']) {
    const blocks = cardBlocks({ ...post, scheduledAt }, now());
    assert.doesNotMatch(JSON.stringify(blocks), /建议|New advisory|PST|PDT/);
  }
  const summer = cardBlocks({ ...post, scheduledAt: '2027-07-02T02:00:00Z' }, now());
  assert.match(summer[2].text.text, /2027年7月1日 19:00（PDT）/);
});

test('discovery mentions only the verified owner, keeps text inert and accepts a manual receipt once', async t => {
  const { act, calls, cards, inbound } = fixture(t);
  const id = '12345';
  const sourceUrl = 'https://x.com/example/status/' + id;
  act('start_run', { runId: 'search', job: 'discovery' });
  const actor = { role: 'cmo', id: 'cmo-nori', origin: { runId: 'search' },
    discovery: { posts: new Map([[sourceUrl, { id, evidence: 'Indexed evidence', expiresAt: '2026-12-08T18:00:00.000Z' }]]) } };
  const draft = act('create_draft', { ...post, kind: 'manual_reply', sourceUrl, notes: '相关话题 <@UOTHER1>' }, actor);
  await cards().deliver();
  assert.equal(calls.length, 0);
  review(act, draft);
  await cards().deliver();
  await cards().deliver();
  assert.equal(calls.length, 1);
  const card = calls[0][1];
  assert.match(card.text, /^<@UOWNER1>/);
  assert.equal(card.blocks[0].text.type, 'mrkdwn');
  assert.ok(card.blocks[0].text.text.includes('<' + sourceUrl + '|@example'));
  assert.match(card.blocks[0].text.text, /^<@UOWNER1>/);
  assert.ok(card.blocks.slice(1).every(b => b.text.type === 'plain_text'));
  assert.equal(card.blocks[1].text.text, post.body);
  assert.equal(card.blocks[2].text.text, '相关话题 <@UOTHER1>');
  assert.doesNotMatch(JSON.stringify(card), /Indexed evidence|建议在|PST|PDT|Nori 已完成/);
  const timed = cardBlocks({ ...draft, scheduledAt: '2026-12-08T17:00:00Z' }, now(), 'UOWNER1');
  assert.equal(timed[1].text.text, post.body);
  assert.match(timed[2].text.text, /2026年12月8日 09:00（PST）/);
  assert.equal(timed[3].text.text, card.blocks[2].text.text);
  assert.match(card.blocks.at(-1).text.text, /手动回复原帖.*回复新帖链接/);
  assert.equal(card.unfurl_links, false);
  assert.equal(card.unfurl_media, false);
  assert.equal(await inbound(url, 'UOTHER1'), undefined);
  assert.match((await inbound(url)).text, /已发布/);
});

test('owner can trace a scheduled report only to a matching bot parent and successful run', async t => {
  const { act, deps, config, inbound } = fixture(t);
  const { withStore } = await import('../plugins/rein-cmo/state.mjs');
  const { recordReport } = await import('../plugins/rein-cmo/report-threads.mjs');
  const runId = 'plan';
  act('start_run', { runId, job: 'planning' });
  withStore(config.dbPath, false, db => recordReport(db, runId, '- **Online** host an open discussion about safety'));
  act('finish_run', { runId, outcome: 'success' });
  const ts = Math.floor(Date.parse(now()) / 1000) + '.101';
  const parent = { ts, user: 'UBOT', text: '• *Online* host an open discussion about safety' };
  const prior = process.env.SYNTHETIC;
  process.env.SYNTHETIC = 'synthetic';
  t.after(() => { if (prior === undefined) delete process.env.SYNTHETIC; else process.env.SYNTHETIC = prior; });
  deps.fetchImpl = async url => Response.json(url.pathname.endsWith('auth.test')
    ? { ok: true, team_id: scope.workspaceId, bot_id: 'BBOT', user_id: 'UBOT' } : { ok: true, messages: [parent] });
  const ask = () => inbound('这是什么？来自哪个任务？', undefined, ts);
  assert.match((await ask()).text, /09:30.*planning/);
  assert.equal(await inbound('继续写吧', undefined, ts), undefined);
  assert.equal(await inbound('哪个任务', 'UOTHER1', ts), undefined);
  parent.user = 'UOTHER';
  assert.equal(await ask(), undefined);
  parent.user = 'UBOT';
  parent.text += ' Another request';
  assert.equal(await ask(), undefined);
});

test('marketing owner gets one scoped answer based on this message, never the previous topic', async t => {
  const { act, inbound, cards, deps, config, calls, direct } = fixture(t);
  const actor = { role: 'cmo', id: 'cmo-nori', origin: { runId: 'plan' } };
  const plan = { week: '2026-12-07', experiment: 'Case discussion <!channel>', hypothesis: 'Private',
    successMeasure: 'Three questions', evidence: ['private URL'] };
  act('start_run', { job: 'planning', runId: 'plan' }, actor);
  act('weekly_review', plan, actor);
  act('finish_run', { runId: 'plan', outcome: 'success' }, actor);
  act('weekly_review', { ...plan, experiment: 'Friday recap' });
  const draft = direct(act('create_draft', post, worker));
  await cards().deliver();
  act('create_draft', { ...post, body: 'Review this submission' }, worker);
  const review = await inbound('目前有哪些投稿需要审核？');
  assert.equal(review.handled, true);
  assert.match(review.text, /1 篇\n• #1 Review this submission/);
  assert.match(review.text, /已通过初审.*1 篇\n• #2 A & B/);
  assert.doesNotMatch(review.text, /New advisory|Case discussion|周报/);
  const planning = await inbound('目前的 marketing planning 是什么？');
  assert.match(planning.text, /Case discussion.*\n衡量目标\nThree questions/);
  assert.doesNotMatch(planning.text, /<!channel>|投稿|Friday recap|Private|private URL/);
  const email = '<@UBOT123> 这周的Weekly update 发出去了吗';
  assert.match((await inbound('Was the November 30 weekly update sent?')).text, /can’t verify that edition/);
  assert.match((await inbound('Did you send the weekly update?')).text, /no verified send record/);
  const answer = await inbound(email);
  assert.equal(answer.handled, true);
  assert.match(answer.text, /周报邮件/);
  assert.doesNotMatch(answer.text, /投稿|X|Case discussion/);
  assert.equal(act('get_draft', { draftId: draft.id }).approvedVersion, null);
  assert.equal(calls.length, 1);
  assert.equal(await inbound(email, 'UOTHER'), undefined);
  const root = { channelId: 'slack', accountId: 'default', sessionKey: 'agent:main:slack:channel:cmarketing', senderId: 'UOWNER1' };
  const event = { isGroup: true, content: email };
  assert.deepEqual(await cards().beforeDispatch(event, root), answer);
  for (const change of [{ channelId: 'discord' }, { sessionKey: root.sessionKey + 'x' }, { accountId: 'other' }]) {
    assert.equal(await cards().beforeDispatch(event, { ...root, ...change }), undefined);
  }
  deps.authorize = async () => false;
  assert.match((await inbound(email)).text, /无法核实/);
  deps.authorize = async () => { config.dbPath += '.other'; return true; };
  assert.match((await inbound('本周营销计划是什么？')).text, /无法核实/);
});

test('status lookups leave approvals, weekly edits, social actions and video assignments to their handlers', async t => {
  const { inbound } = fixture(t);
  for (const input of ['审批通过', '拒绝发送', '把周报改写一下，可以吗？', '请帮我写一条 weekly update 的推文',
    '这周有哪些开发进展可以写进周报？', 'Has the weekly newsletter post on X gone out?', '周报邮件的 X 宣传推文发出去了吗？',
    'X 上的 weekly update 发出去了吗', '视频运营，周四周日发布，选题、提醒、视频复盘，B 站 YouTube X', 'Show marketing planning for videos analytics', '请安排视频选题提醒，哪些投稿需要审核？', '请修改营销计划', '查看第 2 篇',
    '请列出需要审核的投稿，然后再写一篇', 'Please draft a weekly update', 'weekly review']) {
    assert.equal(await inbound(input), undefined, input);
  }
  for (const input of ['Weekly updates email 的状态是什么，以及已发送的 weekly email 记录等。', 'Show weekly email history']) {
    assert.match((await inbound(input)).text, /历史发送记录/);
  }
  for (const input of ['有哪些需要审阅的帖子内容', 'Which submissions need review?', '有哪些推文待审？']) {
    assert.match((await inbound(input)).text, /投稿/);
  }
  assert.match((await inbound('本周营销计划是什么？')).text, /没有查到/);
});

test('control instructions mixed with status requests reach the normal action handler intact', async t => {
  const { inbound, cards, deps } = fixture(t);
  let lookups = 0;
  deps.authorize = async () => { lookups++; return true; };
  const root = { channelId: 'slack', accountId: 'default', sessionKey: 'agent:main:slack:channel:cmarketing', senderId: 'UOWNER1' };
  for (const content of ['Stop CMO and show pending posts', '停止发送周报，查看发送状态', '请停一下，哪些投稿需要审核？',
    '目前的 marketing planning 是什么？取消这个计划', 'Show weekly email history and cancel the newsletter',
    'Weekly updates email 状态是什么？先暂缓发送', '列出待审稿，然后恢复发布', 'Show pending posts and publish them']) {
    assert.equal(await inbound(content), undefined, content);
    assert.equal(await cards().beforeDispatch({ isGroup: true, content }, root), undefined, content);
  }
  assert.equal(lookups, 0);
});

test('only the verified owner can register one public YouTube release, without unrelated links or retries', async t => {
  const { inbound, deps, calls } = fixture(t);
  const message = '<@UBOT> 视频已发布 <https://www.youtube.com/watch?v=abcdefghijk&tracking=ignored|video> https://x.com/example/status/123';
  assert.equal(await inbound(message, 'UOTHER'), undefined);
  assert.equal(await inbound('视频复盘 https://youtu.be/abcdefghijk'), undefined);
  assert.match((await inbound('视频已发布 https://youtube.com.evil.example/watch?v=abcdefghijk')).text, /唯一/);
  assert.match((await inbound(message + ' https://youtu.be/abcdefghijl')).text, /唯一/);
  deps.authorize = async () => false;
  assert.match((await inbound(message)).text, /无法登记/);
  deps.authorize = async () => true;
  assert.match((await inbound(message)).text, /已登记/);
  assert.match((await inbound('视频已发布：https://youtu.be/abcdefghijk?si=ignore')).text, /首次/);
  assert.equal(calls.length, 0);
});

test('a verified image error survives review and is scoped to its worker edition', t => {
  const { act, direct } = fixture(t);
  const draft = act('create_draft', { ...post, imageBrief: { prompt: 'Lights' } }, worker);
  const ref = { draftId: draft.id, expectedVersion: draft.version };
  assert.throws(() => act('record_image_failure', ref, { ...worker, imageFailure: 'raw provider text' }), { code: 'forbidden' });
  act('record_image_failure', ref, { ...worker, imageFailure: 'limit' });
  direct(draft);
  const result = () => act('delegation_result', { runId: 'fixture' }).drafts[0];
  assert.equal(result().imageFailure, 'limit');
  act('update_draft', { ...ref, expectedVersion: 2, imageBrief: { prompt: 'Replacement' }, reason: 'Change art' }, worker);
  assert.equal(result().imageFailure, undefined);
});

test('a newly restricted name blocks an old reviewed card without changing its history', async t => {
  const { act, calls, cards, direct } = fixture(t);
  const edition = direct(act('create_draft', post, worker));
  assert.equal(edition.manualCard, 'queued');
  const runId = 'preferences';
  const standardsOwner = 'slack:TEXAMPLE:UOWNER1';
  act('start_run', { runId, job: 'delegation', deliverable: 'marketing_standards' }, { role: 'cmo', id: standardsOwner });
  act('save_marketing_standards', { revision: 0, avoid: ['OpenClaw', 'smaller scope'] },
    { role: 'cmo', id: 'cmo-run:' + runId, origin: { runId }, standardsOwner });
  await cards().deliver();
  assert.deepEqual(calls, []);
  assert.equal(act('get_draft', { draftId: edition.id }).version, edition.version);
  assert.match(delegateText({ ...act('delegation_result', { runId: 'fixture' }), status: 'completed' }), /营销规范已更新/);
});

function revise(act, draft, changes) {
  return act('update_draft', { draftId: draft.id, expectedVersion: draft.version, reason: 'edit', ...changes }, worker);
}

const reply = { ...post, kind: 'manual_reply', sourceUrl: 'https://x.com/example/status/123' };

test('a notes-only re-review keeps one reply card and records the current edition on its original thread', async t => {
  const { act, cards, calls, inbound } = fixture(t);
  const first = review(act, act('create_draft', reply, worker));
  await cards().deliver();
  const edit = revise(act, first, { notes: 'Additional internal context' });
  assert.match((await inbound(url)).text, /未能登记/);
  const current = review(act, edit);
  await Promise.all([cards().deliver(), cards().deliver()]);
  assert.equal(calls.length, 1);
  for (let i = 0; i < 2; i++) assert.match((await inbound(url)).text, /已发布/);
  const events = act('status').audit.filter(a => a.action === 'manual_publish');
  assert.equal(events.length, 1);
  assert.equal(events[0].version, current.version);
});

test('unconfirmed cards survive identical re-review without blocking fresh work', async t => {
  const { act, cards, calls, deps } = fixture(t);
  const first = review(act, act('create_draft', reply, worker));
  const send = deps.fetchImpl;
  deps.fetchImpl = async () => { throw Error('lost receipt'); };
  await assert.rejects(cards().deliver(), /lost receipt/);
  deps.fetchImpl = send;
  review(act, revise(act, first, { notes: 'Updated context' }));
  review(act, act('create_draft', { ...reply, body: 'Fresh work' }, worker));
  await cards().deliver();
  assert.deepEqual(calls.map(([, card]) => card.blocks[1].text.text), ['Fresh work']);
});

test('originals reuse confirmed cards but changes to visible instructions require a new thread', async t => {
  const { act, cards, direct, calls, inbound, deps } = fixture(t);
  const first = direct(act('create_draft', post, worker));
  await cards().deliver();
  const same = direct(revise(act, first, { notes: 'Additional internal context' }));
  assert.equal(same.manualCard, 'sent');
  await cards().deliver();
  assert.equal(calls.length, 1);
  const changed = direct(revise(act, same, { scheduledAt: '2026-12-08T17:00:00.000Z' }));
  assert.equal(changed.manualCard, 'queued');
  assert.match((await inbound(url)).text, /未能登记/);
  deps.fetchImpl = async () => Response.json({ ok: true, channel: scope.channelId, ts: '123.789' });
  await cards().deliver();
  assert.match((await inbound(url, undefined, '123.789')).text, /已发布/);
});

test('re-review during a pending Slack call reuses its eventual receipt', async t => {
  const { act, cards, inbound, deps } = fixture(t);
  const first = review(act, act('create_draft', reply, worker));
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  let attempts = 0;
  deps.fetchImpl = async () => {
    assert.equal(++attempts, 1);
    started.resolve();
    return response.promise;
  };
  const delivery = cards().deliver();
  await started.promise;
  review(act, revise(act, first, { notes: 'New evidence' }));
  await cards().deliver();
  response.resolve(Response.json({ ok: true, channel: scope.channelId, ts: '123.456' }));
  await delivery;
  await cards().deliver();
  assert.match((await inbound(url)).text, /已发布/);
  assert.equal(attempts, 1);
});

test('new target, restored target and changed copy each need their own reviewed reply card', async t => {
  const { act, cards, inbound, deps } = fixture(t);
  let sent = 0;
  deps.fetchImpl = async () => Response.json({ ok: true, channel: scope.channelId, ts: '123.' + ++sent });
  let draft = review(act, act('create_draft', reply, worker));
  await cards().deliver();
  for (const changes of [{ sourceUrl: 'https://x.com/example/status/456' }, { sourceUrl: reply.sourceUrl }, { body: 'Revised copy' }]) {
    draft = review(act, revise(act, draft, changes));
    assert.match((await inbound(url, undefined, '123.' + sent)).text, /未能登记/);
    await cards().deliver();
  }
  assert.equal(sent, 4);
  assert.match((await inbound(url, undefined, '123.4')).text, /已发布/);
});
