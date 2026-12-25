import { marketingStatus, weeklyQuestion } from '../plugins/rein-cmo/marketing-status.mjs';
import { audit, withStore } from '../plugins/rein-cmo/state.mjs';
import { createHash, createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runAction } from '../plugins/rein-cmo/store.mjs';
import { previousWeek } from '../plugins/rein-cmo/weekly-updates.mjs';
import { readProposal } from '../scripts/lib/weekly-revisions.mjs';
import { weeklyEmail } from '../scripts/cmo-weekly-updates.mjs';

const item = { date: '2026-03-08', title: 'Work & progress', summary: 'Open & try a sample project.',
  sourceUrl: 'https://github.com/rein-protocol-foundation/sample/releases/tag/v1', excerpt: 'internal evidence' };
import { communityMembers } from '../scripts/lib/weekly-members.mjs';
import { slackReview } from '../scripts/lib/weekly-slack.mjs';
const providerId = '32345678-1234-1234-1234-123456789012';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'weekly-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dbPath = join(root, 'cmo.sqlite');
  const now = new Date('2026-03-09T16:00:00Z');
  const calls = [];
  const fetchImpl = async (url, request) => {
    if (url.endsWith('/email-exclusions')) return Response.json({ stamp: request.headers['X-Review-Time'], excluded: [] });
    if (url.startsWith('https://www.rein-protocol.org/api/community/unsubscribe?t=')) {
      return new Response('<button name="confirm" value="yes">Unsubscribe</button>');
    }
    calls.push({ url, request });
    return Response.json({ object: 'broadcast', id: providerId });
  };
  const members = { list: async () => ['test@example.org'], active: async () => true };
  const slack = { scope: { approver: 'UOWNER' }, revision: async () => undefined, post: async () => '123.456', decision: async () => 'approved' };
  const mail = (options = {}) => weeklyEmail({ dbPath, clock: () => now, members, slack, unsubscribeKey: '12'.repeat(32),
    apiKey: 'synthetic', fetchImpl, delay: async () => {}, ...options });
  const act = (action, args, runId = 'one') => runAction(dbPath, action, args,
    { role: 'cmo', id: 'cmo-nori', origin: { runId } }, { now: () => now });
  const save = (items = [item], runId = 'one', community) => {
    act('start_run', { runId, job: 'weekly_updates' }, runId);
    act('save_weekly_update', { items, gaps: 'internal notes', community }, runId);
    act('finish_run', { runId, outcome: 'success' }, runId);
  };
  return { dbPath, calls, mail, act, save, slack, members };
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
  assert.equal((await mail()).copy, null);
  await assert.rejects(mail({ mode: 'review' }), /blocked/);
  assert.equal(calls.length, 0);
});

const review = { mode: 'review' }, check = { mode: 'check' };
test('old CLI approval, missing review, stale edition, changed list, expired and paused runs cannot send', async t => {
  const { save, mail, calls, dbPath, members } = fixture(t);
  save();
  await assert.rejects(mail({ mode: 'send', approval: 'digest' }), /blocked/);
  await assert.rejects(mail(check), /review_required/);
  await mail(review);
  await assert.rejects(mail({ ...check, clock: () => new Date('2026-03-10T16:00:00Z') }), /expired/);
  const original = members.list;
  members.list = async () => ['different@example.org'];
  await assert.rejects(mail(check), /review_required/);
  members.list = original;
  save([{ ...item, title: 'New edition' }], 'two');
  await assert.rejects(mail(check), /review_required/);
  await mail(review);
  runAction(dbPath, 'pause', { reason: 'hold' }, { role: 'operator', id: 'fixture' });
  await assert.rejects(mail(check), /blocked/);
  assert.equal(calls.length, 0);
});

test('approval check binds exact Slack card, workspace, and designated Slack admin account', async t => {
  const { save, mail, calls } = fixture(t);
  save();
  let blocks, edited = false, reactor = 'UOTHER';
  const slack = slackReview({ workspace: 'TTEAM', approver: 'UOWNER', channel: 'CTEAM', token: 'fake',
    fetchImpl: async (url, request) => {
      const respond = body => Response.json({ ok: true, ...body });
      switch (url.pathname.split('/').pop()) {
        case 'auth.test': return respond({ team_id: 'TTEAM', bot_id: 'BBOT', user_id: 'UBOT' });
        case 'chat.postMessage':
          if (JSON.parse(request.body).thread_ts) return respond({ channel: 'CTEAM', ts: '124.456',
            message: { thread_ts: '123.456' } });
          const card = JSON.parse(request.body);
          assert.match(card.text, /待管理员审核.*周报审批.*审批通过.*本期编号/s);
          assert.doesNotMatch(card.text, /仅供审核|internal evidence|发件人|订阅的邮箱/);
          assert.equal(card.mrkdwn, false);
          blocks = card.blocks;
          assert.match(request.body, /Work & progress/);
          assert.doesNotMatch(request.body, /test@example.org/);
          return respond({ channel: 'CTEAM', ts: '123.456' });
        case 'conversations.info': return respond({ channel: { id: 'CTEAM', is_private: true, is_member: true } });
        case 'conversations.members': return respond({ members: ['UOWNER'] });
        case 'conversations.replies':
          return respond({ messages: [{ ts: '123.456', user: 'UBOT', bot_id: 'B1', blocks }] });
        case 'conversations.history':
          assert.equal(url.searchParams.get('oldest'), '123.456');
          assert.equal(url.searchParams.get('latest'), '123.456');
          return respond({ messages: [{ ts: '123.456', user: 'UBOT', blocks,
          edited, reactions: [{ name: 'white_check_mark', users: [reactor] }] }] });
        default: throw Error('unexpected');
      }
    } });
  assert.equal((await mail({ ...review, slack })).status, 'pending');
  const savedBlocks = structuredClone(blocks);
  for (const block of blocks) {
    block.text.text = block.text.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }
  assert.notDeepEqual(blocks, savedBlocks);
  assert.equal((await mail({ ...check, slack })).status, 'pending');
  const encodedHeader = blocks[0].text.text;
  blocks[0].text.text = encodedHeader.replace('&lt;', '&amp;lt;');
  await assert.rejects(mail({ ...check, slack }), /card_changed/);
  blocks[0].text.text = encodedHeader.replace('nori@', 'other@');
  await assert.rejects(mail({ ...check, slack }), /card_changed/);
  blocks = savedBlocks;
  assert.equal((await mail({ ...check, slack })).status, 'pending');
  const header = blocks[0].text.text;
  blocks[0].text.text = header.replace('<', '&lt;').replace('>', '&gt;');
  assert.notEqual(blocks[0].text.text, header);
  assert.equal((await mail({ ...check, slack })).status, 'pending');
  const original = blocks[1].text.text;
  blocks[1].text.text += ' changed';
  await assert.rejects(mail({ ...check, slack }), /card_changed/);
  blocks[1].text.text = original;
  reactor = 'UOWNER';
  edited = true;
  await assert.rejects(mail({ ...check, slack }), /card_changed/);
  edited = false;
  assert.equal(calls.length, 0);
  const results = await Promise.allSettled([mail({ ...check, slack }), mail({ ...check, slack })]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(calls.length, 1);
  const { url, request } = calls[0];
  const body = JSON.parse(request.body);
  assert.equal(url, 'https://api.resend.com/emails');
  assert.deepEqual(body.to, ['test@example.org']);
  assert.match(body.html, /Open &amp; try a sample project/);
  assert.doesNotMatch(body.html, /Work &amp; progress|Source ·|github.com|<h2>/);
  assert.match(body.html, /rein-mark-header.png/);
  assert.match(body.html, /welcome-golden-gate-cover.jpg/);
  assert.match(body.html, /March 9, 2026/);
  assert.doesNotMatch(body.subject + body.html, /week of|2026-03-02/i);
  assert.equal(body.html.match(/Unsubscribe from community emails/g)?.length, 1);
  assert.doesNotMatch(body.html, /admin\/email-templates|mailto:|仅供审核/);
  assert.doesNotMatch(body.html, /internal|test@example|\{\{/);
  assert.equal(body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(body.html.includes(body.headers['List-Unsubscribe'].slice(1, -1)));
  assert.match(request.headers['Idempotency-Key'], /^weekly\//);
  await assert.rejects(mail({ ...check, slack }), /blocked/);
});

test('rejection remains final and unsubscribe after review skips delivery', async t => {
  const { save, mail, calls, slack, members } = fixture(t);
  save();
  await mail(review);
  slack.decision = async () => 'rejected';
  assert.equal((await mail(check)).status, 'rejected');
  slack.decision = async () => 'approved';
  assert.equal((await mail(check)).status, 'rejected');
  save([item], 'two');
  await mail(review);
  members.active = async () => false;
  assert.equal((await mail(check)).skipped, 1);
  assert.equal(calls.length, 0);
});

test('lost response blocks a repeat even on restart', async t => {
  const { save, mail, calls } = fixture(t);
  save();
  await mail(review);
  await assert.rejects(mail({ ...check, fetchImpl: async (url, request) => {
    if (url.endsWith('/email-exclusions')) return Response.json({ stamp: request.headers['X-Review-Time'], excluded: [] });
    if (url.startsWith('https://www.rein-protocol.org')) return new Response('name="confirm" value="yes"');
    throw Error('private');
  } }), /unconfirmed/);
  await assert.rejects(mail(check), /blocked/);
  assert.equal(calls.length, 0);
});

test('only the scoped website supplies recipients and a fresh ID check precedes each send', async () => {
  let active = true;
  const row = { id: 'fixture', email: 'ONE@community.fixture' };
  const members = communityMembers({ callerId: 'fixture', credential: 'test', workspace: 'TTEST', channel: 'CTEST',
    fetchImpl: async (url, request) => {
      assert.equal(url, 'https://www.rein-protocol.org/api/community/weekly-recipients');
      assert.equal(request.headers['x-rein-caller-id'], 'fixture');
      const { id, offset, channel } = JSON.parse(request.body);
      assert.equal(channel, 'CTEST');
      if (id === 'fixture') return Response.json(active ? { rows: [row], total: 1 } : { rows: [], total: 0 });
      assert.ok(offset < 2);
      return Response.json({ rows: [row], total: 2 });
    } });
  assert.deepEqual(await members.list(), ['one@community.fixture']);
  assert.equal(await members.active('one@community.fixture'), true);
  active = false;
  assert.equal(await members.active('one@community.fixture'), false);
});

test('scheduled checks wait for an approval and a working unsubscribe page', async t => {
  const { save, mail, calls, slack } = fixture(t);
  const tick = { mode: 'tick' };
  assert.equal((await mail(tick)).status, 'idle');
  save();
  assert.equal((await mail(tick)).status, 'pending');
  slack.decision = async () => 'pending';
  assert.equal((await mail(tick)).status, 'pending');
  slack.decision = async () => 'approved';
  await assert.rejects(mail({ ...tick, fetchImpl: async (url, request) => url.endsWith('/email-exclusions') ? Response.json({ stamp: request.headers['X-Review-Time'], excluded: [] }) : new Response('missing', { status: 404 }) }), /unsubscribe_unavailable/);
  assert.equal(calls.length, 0);
  assert.equal((await mail(tick)).accepted, 1);
  assert.equal((await mail(tick)).status, 'claimed');
  assert.equal(calls.length, 1);
});

test('honors historical Resend opt-outs without sending addresses or sender credentials to the site', async t => {
  const { save, mail, calls } = fixture(t);
  save();
  await assert.rejects(mail({ ...review, fetchImpl: async (url, request) => {
    assert.equal(url, 'https://www.rein-protocol.org/api/community/email-exclusions');
    assert.doesNotMatch(JSON.stringify(request), /synthetic|example.org/);
    const stamp = request.headers['X-Review-Time'];
    const mac = value => createHmac('sha256', Buffer.from('12'.repeat(32), 'hex')).update(value).digest('hex');
    assert.equal(request.headers.Authorization, 'Bearer ' + mac('exclusions-v1:' + stamp));
    return Response.json({ stamp, excluded: [mac('address-v1:' + stamp + ':test@example.org')] });
  } }), /no_subscribers/);
  assert.equal(calls.length, 0);
});

test('an older thread can revise the current run, replacing subject and body before a new approval', async t => {
  const { mail, save, calls, slack, members } = fixture(t);
  save();
  let proposal;
  const cards = [], decisions = [], notices = [], actions = [];
  slack.notice = async (thread, subject, count) => {
    notices.push([thread,subject,count]);
    return '1773071998.000001';
  };
  slack.post = async lines => {
    cards.push(lines);
    return cards.length + '.000001';
  };
  slack.revision = async (roots, replies) => {
    replies.push(...actions);
    assert.equal(roots[0].ts, '1.000001');
    return proposal;
  };
  slack.decision = async ts => { decisions.push(ts); return 'approved'; };
  await mail(review);
  members.list = async () => ['other@example.org'];
  await mail(review);
  proposal = { owner: 'UOWNER', thread: '1.000001', request: '2.000001' };
  const holds = [];
  slack.hold = async ts => holds.push(ts);
  assert.equal((await mail(check)).status, 'awaiting_revision');
  assert.equal((await mail(check)).status, 'awaiting_revision');
  assert.deepEqual(holds, ['1.000001']);
  assert.equal((await mail()).copy, null);
  proposal = { ...proposal, reply: '1773071997.000001', letter: { subject: 'Our first letter', body: 'Try the new library.\n\nSee photos & notes.' } };
  await assert.rejects(mail(check), /review_required/);
  assert.deepEqual(decisions, []);
  assert.equal((await mail({ mode: 'tick' })).status, 'pending');
  assert.equal(cards.length, 2);
  assert.deepEqual(notices, [['1.000001','Our first letter',1]]);
  actions.push({ thread: proposal.thread, draft: proposal.reply, ts: '1773071997.500000', decision: 'approved' });
  assert.equal((await mail(check)).status, 'pending');
  assert.equal(calls.length, 0);
  assert.equal((await mail()).copy.subject, 'Our first letter');
  const saved = proposal;
  proposal = undefined;
  await assert.rejects(mail(check), /revision_changed/);
  proposal = saved;
  actions.push({ thread: proposal.thread, draft: proposal.reply, ts: '1773071999.000001', decision: 'approved' });
  assert.equal((await mail(check)).accepted, 1);
  assert.deepEqual(decisions, []);
  const email = JSON.parse(calls[0].request.body);
  assert.equal(email.subject, 'Our first letter');
  assert.match(email.html, /<p>Try the new library.<\/p><p>See photos &amp; notes.<\/p>/);
  assert.doesNotMatch(email.html, /Work &amp; progress|internal evidence|Source ·|Warmly|<h2/);
  assert.equal(email.html.match(/Unsubscribe from community emails/g).length, 1);
  assert.equal((await mail({ mode: 'tick' })).status, 'claimed');
});

test('a new edit during an approval lookup blocks the send claim', async t => {
  const { save, mail, slack, calls } = fixture(t);
  save();
  await mail(review);
  slack.decision = async () => {
    slack.revision = async () => ({ owner: 'UOWNER', thread: '123.456', request: '124.123' });
    return 'approved';
  };
  await assert.rejects(mail(check), /edition_changed/);
  assert.equal(calls.length, 0);
});

test('the LA batch date follows actual approval without changing the week or renewing an old card', async t => {
  const { save, mail, calls } = fixture(t);
  save();
  await mail(review);
  const nextDay = () => new Date('2026-03-10T07:30:00Z');
  const preview = await mail({ clock: nextDay });
  assert.equal(preview.record.week, '2026-03-02');
  assert.match(preview.copy.html, /March 10, 2026/);
  assert.equal((await mail({ ...check, clock: nextDay })).accepted, 1);
  assert.equal(JSON.parse(calls[0].request.body).html.replace(/https:\/\/www.rein-protocol.org\/api\/community\/unsubscribe\?t=[^"]+/, '{{unsubscribe}}'), preview.copy.html);
});

test('one connected email is reviewed and sent, with all supporting links confined to review', async t => {
  const { act, mail, calls, slack } = fixture(t);
  act('start_run', { runId: 'one', job: 'weekly_updates' });
  const items = [item, { ...item, sourceUrl: item.sourceUrl + '2' }];
  const save = emailBody => act('save_weekly_update', { items, gaps: '', emailBody });
  for (const invalid of ['a'.repeat(1601), '{{unsubscribe}}', '<b>text</b>', 'https://example.org']) assert.throws(() => save(invalid));
  const copy = 'You can now suggest a topic and review the resulting draft in one place.';
  save(copy);
  act('finish_run', { runId: 'one', outcome: 'success' });
  let card;
  slack.post = async lines => { card = lines.join('\n'); return '123.456'; };
  await mail(review);
  assert.match(card, /Warmly,\nCMO Nori[\s\S]*仅供审核[\s\S]*admin\/email-templates#weekly-updates/);
  assert.ok(card.includes(copy) && card.indexOf(item.sourceUrl) > card.indexOf('仅供审核'));
  await mail(check);
  const { html } = JSON.parse(calls[0].request.body);
  assert.ok(html.includes(copy));
  assert.doesNotMatch(html, /sample project|github|evidence|<h2>/);
});

test('legacy summaries keep the full five-item allowance and fit Slack review blocks', async t => {
  const { save, mail, slack, calls } = fixture(t);
  const items = Array.from({ length: 5 }, (_, i) => ({
    ...item, summary: String(i).repeat(600), sourceUrl: item.sourceUrl + i,
  }));
  const full = items.map(entry => entry.summary).join(' ');
  save(items);
  let card;
  slack.post = async lines => { card = lines; return '123.456'; };
  await mail(review);
  assert.ok(card.every(line => line.length <= 3000));
  assert.equal(card.slice(1, card.findIndex(line => line.startsWith('Warmly,\nCMO Nori'))).join(' '), 'Hi everyone,\n\n' + full);
  await mail(check);
  assert.ok(JSON.parse(calls[0].request.body).html.includes(full));
});

function discussion(t, community) {
  const { save, mail, slack, calls, members } = fixture(t);
  save([item], 'one', community);
  const thread = '1773071900.000001';
  const messages = [], notices = [];
  let stamp = 1773071900;
  const add = (user, text, extra = {}) => messages.push({
    user, thread_ts: thread, ts: ++stamp + '.000001', text, ...extra,
  });
  const owner = (text, extra) => add('UOWNER', text, extra);
  const letter = subject => add('UBOT', 'Subject: ' + subject + '\n\nHi everyone,\n\nHere is our news.\n\nNori', { bot_id: 'B1' });
  slack.post = async lines => {
    assert.equal(messages.length, 0, 'no duplicate top-level card');
    messages.push({ ts: thread, user: 'UBOT', bot_id: 'B1', blocks: [{ text: { text: lines.at(-1) } }] });
    return thread;
  };
  slack.notice = async (root, subject, count) => {
    notices.push({ root, subject, count });
    return ++stamp + '.000001';
  };
  slack.revision = (roots, actions) => readProposal(async () => ({ messages }), roots, 'UBOT', 'UOWNER', actions);
  slack.decision = async () => 'pending';
  return { owner, letter, add, messages, calls, mail, notices, members, slack, tick: () => mail({ mode: 'tick' }) };
}

test('a direct admin reply approves the latest revision in the original thread even before the next tick', async t => {
  const { tick, owner, letter, calls, notices, slack, add } = discussion(t);
  await tick();
  owner('Rewrite');
  letter('Old version');
  owner('审批通过');
  owner('One more change');
  letter('Final version');
  add('UOTHER', '审批通过');
  add('UOWNER', '审批通过', { bot_id: 'B3' });
  slack.decision = async () => { throw Error('never consult old reactions for a revision'); };
  assert.equal((await tick()).status, 'pending');
  assert.equal(calls.length, 0);
  owner('审批通过', { blocks: [{ type: 'rich_text', elements: [{ type: 'rich_text_section',
    elements: [{ type: 'text', text: '审批通过' }] }] }] });
  assert.equal((await tick()).accepted, 1);
  assert.equal(JSON.parse(calls[0].request.body).subject, 'Final version');
  assert.equal((await tick()).status, 'claimed');
  assert.equal(calls.length, 1);
  assert.equal(notices.length, 0);
});

test('an immediate reply after the revised letter needs no intermediate notice or reaction', async t => {
  const { tick, owner, letter, notices } = discussion(t);
  await tick();
  owner('Rewrite');
  letter('New version');
  owner('审批通过');
  assert.equal((await tick()).accepted, 1);
  assert.deepEqual(notices, []);
});

test('initial full draft accepts text, while explicit rejection takes priority and stays final', async t => {
  const first = discussion(t);
  await first.tick();
  first.owner('审批通过');
  assert.equal((await first.tick()).accepted, 1);
  const second = discussion(t);
  await second.tick();
  second.owner('Rewrite');
  second.letter('Revised');
  second.owner('拒绝发送');
  second.owner('审批通过');
  assert.equal((await second.tick()).status, 'rejected');
  second.messages.splice(-2, 1);
  assert.equal((await second.tick()).status, 'rejected');
  assert.equal(second.calls.length, 0);
});

test('a deletion during the final approval read or a changed audience prevents reusing approval', async t => {
  const { tick, owner, letter, slack, calls, messages, members, notices } = discussion(t);
  await tick();
  owner('Rewrite');
  letter('One');
  owner('审批通过');
  const revision = slack.revision;
  let reads = 0;
  slack.revision = (...args) => {
    if (++reads === 2) messages.pop();
    return revision(...args);
  };
  await assert.rejects(tick(), /edition_changed/);
  assert.equal(calls.length, 0);
  owner('审批通过');
  members.list = async () => ['new@example.org'];
  assert.equal((await tick()).status, 'pending');
  assert.equal((await tick()).status, 'pending');
  assert.equal(notices.length, 1);
  assert.equal(calls.length, 0);
  owner('审批通过');
  assert.equal((await tick()).accepted, 1);
});

test('reserved domains never enter the reviewed community list', async () => {
  const rows = ['ONE@community.fixture', 'test@example.com', 'info@EXAMPLE.ORG', 'user@qa.example.net',
    'one@example.invalid', 'two@host.test', 'three@localhost', 'four@qa.example', 'user@notexample.com'].map(
    (email, index) => ({ id: String(index), email }));
  const members = communityMembers({ callerId: 'fixture', credential: 'test', workspace: 'TTEST', channel: 'CTEST',
    fetchImpl: async () => Response.json({ rows, total: rows.length }) });
  assert.deepEqual(await members.list(), ['one@community.fixture', 'user@notexample.com']);
  assert.equal(await members.active('test@example.com'), false);
});

test('partial delivery reports accepted, skipped, rejected and untouched addresses in the original thread', async t => {
  const { save, mail, slack, members, dbPath } = fixture(t);
  save();
  members.list = async () => ['one', 'two', 'three', 'four'].map(s => s + '@community.fixture');
  members.active = async email => !email.startsWith('two@');
  const notes = [];
  slack.started = async (ts, total) => notes.push([ts, total]);
  slack.report = async (ts, result) => notes.push([ts, result]);
  let requests = 0;
  const fetchImpl = async (url, request) => {
    if (url.endsWith('/email-exclusions')) return Response.json({ stamp: request.headers['X-Review-Time'], excluded: [] });
    if (url.startsWith('https://www.rein-protocol.org')) return new Response('name="confirm" value="yes"');
    return ++requests === 1 ? Response.json({ id: 'first' })
      : Response.json({ message: 'private validation details' }, { status: 422 });
  };
  await mail(review);
  assert.deepEqual(notes, []);
  await assert.rejects(mail({ ...check, fetchImpl }), /weekly_send_rejected_422/);
  assert.deepEqual(notes, [['123.456', 4], ['123.456', { accepted: 1, skipped: 1, interrupted: true,
    rejected: 1, unconfirmed: 0, remaining: 1, deliveryVerified: false }]]);
  assert.equal((await mail({ mode: 'tick', fetchImpl })).status, 'claimed');
  assert.match(marketingStatus(dbPath, ['email'], '2026-03-09T17:00:00Z'), /发送中断.*受理 1 封.*拒绝 1.*未尝试 1.*跳过 1/);
  assert.equal(requests, 2);
  assert.equal(notes.length, 2);
});

test('a lost provider response and a Slack outage retry only the original status message', async t => {
  const { save, mail, slack, calls } = fixture(t);
  save();
  await mail(review);
  slack.report = async () => { throw Error('simulated Slack outage'); };
  let requests = 0;
  await assert.rejects(mail({ ...check, fetchImpl: async (url, request) => {
    if (url.endsWith('/email-exclusions')) return Response.json({ stamp: request.headers['X-Review-Time'], excluded: [] });
    if (url.startsWith('https://www.rein-protocol.org')) return new Response('name="confirm" value="yes"');
    requests++;
    throw Error('transport timeout');
  } }), /weekly_send_unconfirmed/);
  const notes = [];
  slack.report = async (ts, result) => notes.push([ts, result]);
  const tick = { mode: 'tick' };
  await assert.rejects(mail({ ...tick, slack: { ...slack, scope: { approver: 'UOTHER' } } }), /scope_changed/);
  await mail(tick);
  await mail(tick);
  assert.deepEqual(notes, [['123.456', { accepted: 0, skipped: 0, interrupted: true,
    rejected: 0, unconfirmed: 1, remaining: 0, deliveryVerified: false }]]);
  assert.equal(requests, 1);
  assert.equal(calls.length, 0);
});

function weeklyStatus(path, at, query, thread) {
  return marketingStatus(path, ['email'], at, query, thread);
}

test('Slack send questions use this mailing week, never X activity or approval alone', async t => {
  const { dbPath, save, mail, calls } = fixture(t);
  const query = weeklyQuestion('<@UFIXTURE01> 这周的Weekly update 发出去了吗');
  const at = '2026-03-09T16:01:00Z';
  const status = () => weeklyStatus(dbPath, at, query);
  assert.throws(status, /status_unavailable/);
  withStore(dbPath, false, () => {});
  assert.match(status(), /没有已保存/);
  save();
  await mail(review);
  assert.match(status(), /已提交 Slack 审批/);
  await mail(check);
  assert.match(status(), /2026-03-09.*已发送.*受理 1 封.*实际送达数尚未核实/);
  assert.match(weeklyStatus(dbPath, at, weeklyQuestion('Did this week’s Weekly Update go out?')), /was sent.*accepted 1/);
  assert.match(weeklyStatus(dbPath, '2026-03-16T07:01:00Z', query), /没有已保存/);
  assert.match(weeklyStatus(dbPath, '2026-03-16T07:01:00Z', weeklyQuestion('上周的周报发了吗')), /已发送/);
  assert.match(weeklyStatus(dbPath, at, weeklyQuestion('Weekly Update #7 发了吗？')), /不能按/);
  for (const date of ['November 30', 'Nov. 30th', '30 May', 'Sept 5', '11/30/2026', '2026-11-30']) {
    const dated = weeklyQuestion(`Was the ${date} weekly update sent?`);
    assert.match(weeklyStatus(dbPath, at, dated, '123.456'), /can’t verify that edition/);
  }
  const later = '2026-03-23T16:00:00Z';
  assert.match(weeklyStatus(dbPath, later, weeklyQuestion('这期周报发了吗？'), '123.456'), /已发送/);
  assert.match(weeklyStatus(dbPath, later, query, '123.456'), /没有已保存/);
  assert.equal(calls.length, 1);
});

test('an interrupted batch with a provider receipt never claims a completed mailing', async t => {
  const { dbPath, save, mail, members } = fixture(t);
  members.list = async () => ['one@example.org', 'two@example.org'];
  let i = 0;
  members.active = async () => { if (i++) throw Error('offline'); return true; };
  save();
  await mail(review);
  await assert.rejects(mail(check));
  const answer = weeklyStatus(dbPath, '2026-03-09T16:01:00Z', weeklyQuestion('本周周报邮件发送了吗？'));
  assert.match(answer, /发送中断.*受理 1 封/);
  assert.doesNotMatch(answer, /已发送|example.org/);
});

test('Slack status follows the sender ledger through review, acceptance, history and legacy delivery verification', async t => {
  const { save, mail, calls, dbPath } = fixture(t);
  const at = '2026-03-09T17:00:00Z';
  const query = (date = at) => marketingStatus(dbPath, ['history'], date);
  save();
  assert.match(query(), /已存草稿/);
  await mail(review);
  assert.match(query(), /已提交 Slack 审批/);
  assert.match(query('2026-03-10T16:00:00Z'), /审批已过期/);
  await mail(check);
  assert.match(query(), /2026-03-09.*已发送.*受理 1 封.*实际送达数尚未核实/);
  assert.doesNotMatch(query(), /example|internal|32345678|2026-03-02/);
  assert.match(query('2026-03-16T07:00:00Z'), /本周还没有.*\n最近的其他发送记录\n2026-03-09.*已发送/);
  withStore(dbPath, false, db => db.exec('DROP TABLE weekly_reports'));
  assert.match(query(), /尚未确认发送完成/);
  withStore(dbPath, false, db => {
    const { digest, runId } = db.prepare('SELECT digest,runId FROM weekly_broadcasts').get();
    const receipts = createHash('sha256').update(JSON.stringify([providerId])).digest('hex');
    audit(db, 'verify_weekly_delivery', 'operator', at, JSON.stringify({ digest, receipts,
      delivered: 1, bounced: 0, suppressed: 0, skipped: 0, rejected: 0 }), runId);
  });
  assert.match(query(), /受理 1 封.*1 封已送达/);
  assert.match(weeklyStatus(dbPath, at, weeklyQuestion('Was the weekly email delivered?')), /accepted 1 message.*1 delivered/);
  withStore(dbPath, false, db => db.exec("UPDATE weekly_deliveries SET providerId='other'"));
  assert.doesNotMatch(query(), /已送达/);
  withStore(dbPath, false, db => db.exec('DELETE FROM weekly_deliveries'));
  assert.match(query(), /尚未确认发送完成。尚无 Resend 受理回执/);
  assert.equal(calls.length, 1);
});

const community = { english: 'Try the new Nori sample.', wechat: 'Nori 的新示例上线啦，大家可以试试。' };
function publisher(sent) {
  return { targets: { Discord: 'guild/news', Slack: 'team/announcements', Lark: 'app/community' },
    async Discord(title, text) { sent.push(text); return '123'; },
    async Slack(title, text) { sent.push(text); throw Error('timeout'); },
    async Lark(title, text) { sent.push(text); return 'om_1'; } };
}

test('community approval binds destinations and copy, isolates uncertain sends and retries only the private report', async t => {
  const { save, mail, calls, slack } = fixture(t);
  save([item], 'one', community);
  const sent = [], reports = [];
  const pub = publisher(sent);
  const tick = () => mail({ mode: 'tick', publisher: pub });
  slack.post = async lines => {
    for (const value of [...Object.values(community), ...Object.values(pub.targets)]) assert.ok(lines.join('\n').includes(value));
    return '123.456';
  };
  slack.report = async (thread, report) => {
    assert.equal(thread, '123.456');
    reports.push(report);
    if (reports.length === 1) throw Error('offline');
  };
  await tick();
  await assert.rejects(mail({ ...check, publisher: { ...pub, targets: { ...pub.targets, Slack: 'other' } } }), /review_required/);
  assert.deepEqual(sent, []);
  await assert.rejects(tick(), /offline/);
  assert.equal((await tick()).status, 'claimed');
  await tick();
  assert.deepEqual(sent, Array(3).fill(community.english));
  assert.equal(reports.length, 2);
  assert.deepEqual(reports[0].community, { Discord: '已发布', Slack: '待核对', Lark: '已发布' });
  assert.equal(reports[1].wechat, community.wechat);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0].request.body, /Try the new Nori sample|新示例/);
});

test('a revised letter never reuses stale posts and the admin approves both revised versions', async t => {
  const { mail, owner, add, letter, calls } = discussion(t, community);
  const sent = [], pub = publisher(sent);
  const tick = () => mail({ mode: 'tick', publisher: pub });
  await tick();
  owner('Change the story');
  letter('New letter');
  owner('审批通过');
  await tick();
  assert.equal((await tick()).status, 'awaiting_community_copy');
  assert.deepEqual(sent, []);
  owner('Update both');
  add('UBOT', 'English: New task\nWeChat: 微信新稿\n\nSubject: New letter\n\nHi everyone,\n\nLatest story.\n\nNori', { bot_id: 'B1' });
  await tick();
  owner('审批通过');
  assert.equal((await tick()).accepted, 1);
  assert.deepEqual(sent, Array(3).fill('New task'));
  assert.doesNotMatch(calls[0].request.body, /新进展|New task/);
});

test('unsafe, missing and wrong-language social drafts fail validation', t => {
  const { act } = fixture(t);
  act('start_run', { runId: 'one', job: 'weekly_updates' });
  assert.throws(() => act('save_weekly_update', { items: [item], gaps: '',
    community: { ...community, wechat: community.english } }), /invalid_weekly_language/);
  for (const english of ['@everyone', 'https://example.org', community.wechat, '', 'x'.repeat(801)]) {
    assert.throws(() => act('save_weekly_update', { items: [item], gaps: '', community: { ...community, english } }));
  }
});

test('old platform-specific revisions cannot authorize a shared publication', async t => {
  const { mail, owner, add, calls } = discussion(t, community);
  const sent = [], pub = publisher(sent);
  const tick = () => mail({ mode: 'tick', publisher: pub });
  await tick();
  owner('Please revise');
  add('UBOT', 'Discord: Older story\nSlack: Other story\nLark: 旧稿\nWeChat: 微信稿\n\nSubject: Old letter\n\nHi everyone,\n\nStory.\n\nNori', { bot_id: 'B1' });
  owner('审批通过');
  await tick();
  assert.equal((await tick()).status, 'awaiting_community_copy');
  assert.deepEqual(sent, []);
  assert.deepEqual(calls, []);
});

test('weekly email and community copy enforce marketing names without censoring evidence', t => {
  const { act } = fixture(t);
  act('start_run', { runId: 'one', job: 'weekly_updates' });
  const draft = { items: [{ ...item, excerpt: 'OpenClaw evidence' }], gaps: '', emailBody: 'Nori added search.',
    community: { english: 'Nori added search.', wechat: 'Nori 新增搜索功能。' } };
  const save = args => act('save_weekly_update', { ...draft, ...args });
  assert.throws(() => save({ emailBody: 'Built on OPENCLAW.' }), /restricted terms/);
  assert.throws(() => save({ community: { ...draft.community, wechat: '我们的 OpenClaw 技术。' } }), /restricted terms/);
  assert.equal(save({}).status, 'draft');
});

for (const term of ['sample project', 'Foundation | Weekly updates', 'Rein Weekly']) {
  test(`a new restriction on "${term}" stops a reviewed edition before publication`, async t => {
    const { save, mail, calls, dbPath } = fixture(t);
    const sent = [];
    const pub = publisher(sent);
    save([item], 'one', community);
    await mail({ ...review, publisher: pub });
    const runId = 'standards';
    const standardsOwner = 'slack:TEXAMPLE:UOWNER1';
    runAction(dbPath, 'start_run', { runId, job: 'delegation', deliverable: 'marketing_standards' },
      { role: 'cmo', id: standardsOwner });
    runAction(dbPath, 'save_marketing_standards', { revision: 0, avoid: ['OpenClaw', term] },
      { role: 'cmo', id: 'cmo-run:' + runId, origin: { runId }, standardsOwner });
    await assert.rejects(mail({ ...check, publisher: pub }), /restricted terms/);
    assert.deepEqual(sent, []);
    assert.equal(calls.length, 0);
  });
}
