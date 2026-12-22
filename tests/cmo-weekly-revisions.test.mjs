import assert from 'node:assert/strict';
import test from 'node:test';
import { weeklyHtml } from '../scripts/lib/weekly-layout.mjs';
import { scienceProgram, parseLetter, readProposal, repository } from '../scripts/lib/weekly-revisions.mjs';

const letter = 'Revised version:\n\n*Subject: Our news #7*\n\nHi everyone,\n\nNew stories &amp; photos.\n\nNori';
const root = { ts: '10.000001', user: 'UBOT', bot_id: 'B1', blocks: [{ text: { text: '本期编号 0123456789abcdef' } }] };
const owner = { ts: '11.000001', thread_ts: root.ts, user: 'UADMIN', text: 'Please rewrite.' };
const reply = { ts: '12.000001', thread_ts: root.ts, user: 'UBOT', bot_id: 'B1', text: letter };
const roots = [{ ts: root.ts, digest: '0123456789abcdef0123' }];
const read = messages => readProposal(async () => ({ messages }), roots, 'UBOT', 'UADMIN');

test('parse only one complete letter, strip chat, preserve paragraph breaks and allow the repo at the end', () => {
  assert.deepEqual(parseLetter(letter), { subject: 'Our news #7', body: 'New stories & photos.' });
  const label = repository.slice(8);
  const linked = letter.replace('photos.', 'photos.\n\nSee <http://' + label + '|' + label + '>');
  assert.equal(parseLetter(linked).body, 'New stories & photos.\n\nSee ' + repository);
  for (const bad of ['Hi everyone,', letter + '\nInternal note', letter + letter, letter.replace('New stories', '{{unsubscribe}}'),
    letter.replace('New stories', '<https://example.org|official>'), letter.replace('New stories', '邮件内容'),
    letter.replace('New stories', 'https://example.org'), letter.replace('New stories', 'someone@example.org')]) {
    assert.equal(parseLetter(bad), undefined);
  }
});

test('bind proposal to the unedited card, designated human request and the same bot replying in that thread', async () => {
  assert.equal((await read([root, owner, reply])).letter.subject, 'Our news #7');
  assert.equal(await read([root, { ...owner, user: 'UOTHER' }, reply]), undefined);
  assert.equal(await read([root, reply]), undefined);
  for (const bad of [{ user: 'UOTHER' }, { bot_id: 'B2' }, { edited: {} }, { text: 'Subject: partial' }]) {
    assert.equal((await read([root, owner, { ...reply, ...bad }])).letter, undefined);
  }
  await assert.rejects(read([{ ...root, edited: {} }, owner, reply]), /card_changed/);
  await assert.rejects(read([root, owner, { ...reply, thread_ts: '99.000001' }]), /thread_unavailable/);
  await assert.rejects(read([{ ...root, bot_id: undefined }, owner, reply]), /card_changed/);
  const edited = { ...owner, edited: { ts: '15.000001' } };
  assert.equal((await read([root, edited, reply])).letter, undefined);
  const later = { ...owner, ts: '13.000001' };
  assert.equal((await read([root, owner, reply, later])).letter, undefined);
});

test('page through replies and choose the newest admin request across replacement cards', async () => {
  const second = { ...root, ts: '15.000001' };
  const next = { ...owner, thread_ts: second.ts, ts: '16.000001' };
  const api = async (method, { ts, cursor }) => {
    assert.equal(method, 'conversations.replies');
    if (ts === second.ts) return { messages: [second, next] };
    return cursor ? { messages: [reply] } : { messages: [root, owner], has_more: true, response_metadata: { next_cursor: 'two' } };
  };
  assert.equal((await readProposal(api, roots, 'UBOT', 'UADMIN')).letter.subject, 'Our news #7');
  const result = await readProposal(api, [{ ...roots[0], ts: second.ts }, ...roots], 'UBOT', 'UADMIN');
  assert.equal(result.request, next.ts);
  assert.equal(result.letter, undefined);
  await assert.rejects(readProposal(async () => ({ messages: [root], has_more: true }), roots, 'UBOT', 'UADMIN'), /incomplete/);
});

test('render the mailing date and the reviewed program link, rejecting other destinations', () => {
  const message = letter.replace('New stories', 'Kimi for Science (<' + scienceProgram + '>)');
  const edit = { letter: parseLetter(message) };
  const html = weeklyHtml({ edit }, '2026-12-22T07:59:59Z');
  assert.match(html, /December 21, 2026/);
  assert.ok(html.includes('href="' + scienceProgram + '">Kimi for Science</a>'));
  assert.equal(parseLetter(message.replace(scienceProgram, scienceProgram + '?redirect=elsewhere')), undefined);
  assert.equal(parseLetter(message.replace(scienceProgram, scienceProgram + '|other label')), undefined);
});

test('only a standalone human decision in the matching thread is actionable', async () => {
  const action = { ...owner, ts: '14.000001', text: '审批通过' };
  for (const extra of [{ text: '审批通过？' }, { text: '我回复审批通过可以吗' }, { text: '审批通过\n再修改' },
    { text: '> 审批通过' }, { edited: { ts: '15.000001' } }, { subtype: 'thread_broadcast' },
    { attachments: [{}] }, { files: [{}] }, { user: 'UOTHER' }, { bot_id: 'B1' },
    { blocks: [{ type: 'rich_text', elements: [{ type: 'rich_text_quote' }] }] }]) {
    const actions = [];
    await readProposal(async () => ({ messages: [root, owner, reply, { ...action, ...extra }] }), roots, 'UBOT', 'UADMIN', actions);
    assert.deepEqual(actions, []);
  }
});

test('a standalone delivery question neither edits nor approves a pending letter', async () => {
  for (const text of ['发了吗？', '<@UBOT> 这周的Weekly update 发出去了吗', '周报发送状态是什么？']) {
    const actions = [];
    const question = { ...owner, ts: '13.000001', text };
    const proposal = await readProposal(async () => ({ messages: [root, owner, reply, question] }), roots, 'UBOT', 'UADMIN', actions);
    assert.equal(proposal.letter.subject, 'Our news #7');
    assert.deepEqual(actions, []);
    for (const extra of [{ text: text + ' 先别发' }, { text: text + ' 审批通过' }, { files: [{}] }, { edited: { ts: '14.000001' } }]) {
      assert.equal((await read([root, owner, reply, { ...question, ...extra }])).letter, undefined);
    }
  }
});
