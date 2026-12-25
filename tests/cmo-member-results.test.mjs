import test from 'node:test';
import assert from 'node:assert/strict';
import { delegateEnvelope, delegateText, replyLanguage, supervisionText } from '../plugins/rein-cmo/member-results.mjs';
import { projectToolResult } from '../plugins/rein-cmo/tool-results.mjs';

const body = '详细正文。'.repeat(120);
const row = { kind: 'original', id: 'internal-id', version: 3, currentVersion: 3, body, status: 'editorial_review',
  sourceUrl: 'https://github.com/rein-protocol-foundation/nori-agent/pull/409' };

test('supervision returns full editorial copy and the reason for review in plain language', () => {
  const data = { drafts: [row] };
  const args = { section: 'drafts', view: 'copy' };
  const details = projectToolResult('status', data, args);
  const message = supervisionText('status', args, data, details);
  assert.ok(message.includes(body));
  assert.ok(message.includes(row.sourceUrl));
  assert.doesNotMatch(message, /internal-id|source_invalid|version|runId/);
  assert.equal(details.rows[0].id, row.id);
  assert.equal(details.rows[0].version, 3);
  assert.equal(supervisionText('status', {}, { drafts: [] }, {}), '我看过了，暂时没有需要你审核的稿子。');
  const account = { accountId: '12345', lastScanAt: null };
  const section = { section: 'account' };
  const accountText = supervisionText('status', section, account, projectToolResult('status', account, section));
  assert.match(accountText, /已绑定账号/);
  assert.ok(!accountText.includes(account.accountId));
});

test('completion and failure text distinguish a saved draft from worker commentary', () => {
  const result = { status: 'completed', runId: 'internal-run', drafts: [row], summary: 'runId: internal-run' };
  const supplied = delegateText(result);
  assert.ok(supplied.startsWith('[还没审完]\n' + body + '\n\n' + row.sourceUrl));
  assert.match(supplied, /处理经过.*稿子还没审完/);
  assert.doesNotMatch(delegateText({ ...result, drafts: [{ ...row, currentVersion: 4 }] }), /详细正文/);
  assert.doesNotMatch(delegateText({ ...result, status: 'failed', drafts: [], errorCode: 'draft_not_saved' }),
    /internal-run|draft_not_saved|稿件已保存/);
  const failure = { ...result, status: 'failed', drafts: [], errorCode: 'agent_runtime_failed' };
  assert.match(delegateText(failure, 'en'), /stopped before saving/);
  assert.match(delegateText({ ...failure, errorCode: 'model_rate_limited' }, 'en'), /usage limit/);
  assert.match(delegateText({ ...failure, drafts: [row] }), /详细正文[\s\S]*编辑任务意外中断/);
  assert.equal(delegateText({ status: 'completed', drafts: [], summary: 'A LinkedIn post.' }), 'A LinkedIn post.');
});

test('X is the only platform: replies never ask for a platform and the queue still asks for review', () => {
  // A legacy row may still carry the retired flag; it must not bring the platform question back.
  const legacy = { ...row, ownerConfirmationRequired: true };
  const receipt = delegateText({ status: 'completed', drafts: [legacy] });
  assert.doesNotMatch(receipt, /发在 X 上|审核正文/);
  const queue = supervisionText('status', {}, { drafts: [legacy] }, {});
  for (const message of [receipt, queue]) {
    assert.ok(message.includes('还没审完'));
    assert.doesNotMatch(message, /平台|internal-id|ownerConfirmationRequired/);
  }
  assert.doesNotMatch(queue, /请审阅正文|approve|internal-id/);
});

test('a draft whose last line already carries its source link does not repeat it', () => {
  const url = 'https://github.com/rein-protocol-foundation/nori-agent/pull/409';
  const once = (text, link) => text.split(link).length - 1;
  for (const ending of [`Fix: <${url}>`, `Fix: ${url}`, `Fix: <${url}|PR 409>`, `Fix: ${url}/`]) {
    const draft = { ...row, body: 'Fixed a duplicate reply.\n' + ending, sourceUrl: url };
    for (const text of [supervisionText('status', { section: 'drafts', view: 'copy' }, { drafts: [draft] }, {}),
      supervisionText('status', { section: 'drafts', view: 'copy' }, { drafts: [draft] }, {}, 'en'),
      supervisionText('correct_draft', {}, draft, {})]) {
      assert.equal(once(text, url), 1, text);
    }
  }
  const unlinked = { ...row, body: 'Fixed a duplicate reply.', sourceUrl: url };
  assert.equal(once(supervisionText('status', { section: 'drafts', view: 'copy' }, { drafts: [unlinked] }, {}), url), 1);
  const otherPull = { ...row, body: `Related: ${url}0`, sourceUrl: url };
  assert.ok(supervisionText('status', { section: 'drafts', view: 'copy' }, { drafts: [otherPull] }, {}).split('\n').includes(url));
});

test('a pending assignment promises a thread return only when registered', () => {
  assert.match(delegateText({ status: 'accepted', followup: 'on_settlement' }), /写好就回在这里/);
  assert.doesNotMatch(delegateText({ status: 'accepted', followup: 'unavailable' }), /回在这里/);
});

test('mobile queue leads with decisions and only expands the selected item on request', () => {
  const other = { ...row, body: '第二份稿件。\n完整正文。', manualCard: 'sent', aiReview: { verdict: 'PASS' },
    alternatives: ['other candidate'], notes: 'editor notes'.repeat(100), imageBrief: { prompt: 'image instructions' } };
  const data = { drafts: [row, other, { ...row, aiReview: { verdict: 'REJECT', reasons: ['private reason'] } }] };
  const text = supervisionText('status', {}, data, {});
  assert.match(text, /^我看了 3 篇稿子，有 1 篇需要你看一下。\n\n• #2 第二份稿件。\n  如果你决定手动发布/);
  assert.doesNotMatch(text, /你需要做|Nori 已/);
  assert.ok(text.length < 260);
  assert.doesNotMatch(text, /approve|完整正文|other candidate|editor notes|image instructions|private reason|https:|internal-id/);
  const selected = view => supervisionText('status', { section: 'drafts', view, offset: 1 }, data, {});
  assert.match(selected('copy'), /完整正文。[\s\S]*手动发布.*回复新帖链接/);
  assert.doesNotMatch(selected('copy'), /approve|批准/);
  assert.ok(selected('copy').includes(other.body));
  assert.doesNotMatch(selected('copy'), /other candidate|editor notes|image instructions|详细正文/);
  assert.match(selected('details'), /other candidate[\s\S]*editor notes[\s\S]*image instructions/);
  assert.doesNotMatch(supervisionText('status', { section: 'drafts', view: 'copy', offset: 1 }, { ...data, paused: true }, {}), /approve /);
});

test('pending receipts never prompt a resend and only approved editions prompt manual posting', () => {
  const pass = { ...row, aiReview: { verdict: 'PASS' }, approvedVersion: row.version };
  const drafts = [{ ...pass, status: 'reconcile_pending' }, { ...pass, status: 'scheduled' },
    { ...pass, status: 'expired' }, { ...pass, approvedVersion: null, status: 'manual_only' }];
  const text = supervisionText('status', {}, { drafts }, {});
  assert.match(text, /2 篇需要你看一下[\s\S]*别重复发[\s\S]*手动发布/);
  assert.doesNotMatch(text, /已排期|approve/);
  const many = [...Array(6).fill(row), drafts[1]];
  assert.match(supervisionText('status', {}, { drafts: many }, {}), /#7 [\s\S]*手动发布/);
  assert.doesNotMatch(supervisionText('status', { section: 'drafts', offset: 5 }, { drafts: many }, {}), /#7 /);
});

test('English member replies keep the original draft, verified credits and publication conditions', () => {
  assert.equal(replyLanguage('<@UFIXTURE> Draft a post about “修复”.'), 'en');
  const pending = { ...row, credits: {
    initiator: 'slack:TFIXTURE:UMEMBER', coAuthor: 'CMO Nori', models: ['recorded-model'],
  } };
  for (const text of [
    delegateText({ status: 'completed', drafts: [pending] }, 'en'),
    supervisionText('status', { section: 'drafts', view: 'copy' }, { accountId: '123', drafts: [pending] }, {}, 'en'),
  ]) {
    assert.ok(text.includes(body));
    assert.doesNotMatch(text, /Requested by|recorded-model/);
    assert.doesNotMatch(text, /发起人|待审|绑定账号|稿件已保存|platform/);
  }
  assert.match(supervisionText('status', { section: 'drafts', view: 'details' }, { drafts: [pending] }, {}, 'en'),
    /Requested by <@UMEMBER> · Co-author: CMO Nori · Model: recorded-model/);
  assert.match(delegateText({ status: 'failed', errorCode: 'draft_not_saved' }, 'en'),
    /No draft was saved.*in this thread/);
});

test('a five-post delivery keeps the event plan available on demand', () => {
  const plan = Array.from({ length: 10 }, (_, i) => (i + 1) + '. Decision ' + (i + 1)).join('\n');
  const drafts = ['T-14', 'T-7', 'T-1', 'T-0', 'T+1'].map((stage, index) => ({
    version: 1, currentVersion: 1, kind: 'original', body: stage + ' copy',
    notes: index === 0 ? plan : undefined,
  }));
  const text = delegateText({ status: 'completed', drafts, summary: 'internal summary' });
  assert.ok(!text.includes(plan));
  assert.ok(supervisionText('status', { section: 'drafts', view: 'details' }, { drafts }, {}).includes(plan));
  assert.deepEqual(text.match(/T[+-]\d+ copy/g), drafts.map(draft => draft.body));
  assert.doesNotMatch(text, /internal summary/);
});

test('Slack queue separates owner reports from verified receipts in queue summaries', () => {
  const published = { ...row, status: 'published', publishedUrl: 'https://x.com/reinfoundation/status/123' };
  const owner = { ...published, publication: { verification: 'owner_reported', accountId: 'private' } };
  const verified = { ...published, publication: { verification: 'reconciled' } };
  const data = { drafts: [owner, verified], leads: [], runs: [] };
  for (const args of [{}, { section: 'drafts' }]) {
    const result = projectToolResult('status', data, args);
    const drafts = result.rows ?? result.recentDrafts;
    assert.deepEqual(drafts.map(d => d.publication), [{ verification: 'owner_reported' }, { verification: 'reconciled' }]);
    const zh = supervisionText('status', args, data, result);
    const en = supervisionText('status', args, data, result, 'en');
    assert.equal(zh.match(/负责人说已经发了，我还没核实/g).length, 1);
    assert.equal(en.match(/published \(owner-reported\)/g).length, 1);
    assert.match(zh, /暂时没有需要你审核的内容/);
    assert.doesNotMatch(zh, /approve|请审阅/);
  }
});

test('review requests keep the copy, timing, rationale and question separate', () => {
  const draft = { ...row, kind: 'article', body: '正文。', topicReason: '读者可以直接照着做。',
    scheduledAt: '2099-12-22T17:00:00Z', notes: 'internal evidence' };
  const text = delegateText({ status: 'completed', drafts: [draft] });
  assert.ok(text.startsWith([draft.body, '建议在洛杉矶时间 2099年12月22日 09:00（PST）发布。',
    draft.topicReason, row.sourceUrl].join('\n\n')));
  assert.match(text, /你看这样写合适吗？$/);
  assert.doesNotMatch(text, /处理经过|下一步/);
  for (const status of ['expired', 'paused', 'sensitive_review', 'reconcile_pending', 'published']) {
    const reply = supervisionText('status', { view: 'copy' }, { drafts: [{ ...draft, status }] }, {});
    assert.doesNotMatch(reply, /建议在|internal evidence|手动发布|你看这样写/);
  }
  assert.match(delegateText({ status: 'needs_input', question: '报名几点截止？' }), /处理经过[\s\S]*下一步 · 报名几点截止？$/);
});

test('one reviewed post returns only the saved edition, reason and future local recommendation', () => {
  const post = { ...row, body: 'Lights off.\n\nHappy holidays!', aiReview: { verdict: 'PASS' },
    topicReason: '用节日问候感谢值班的同事。', scheduledAt: '2099-12-25T02:30:00Z',
    imageBrief: { prompt: 'Private brief' }, image: { sha256: 'fixture' }, alternatives: ['Alternate'] };
  const summary = JSON.stringify({ outcome: 'completed', deliverable: 'Lights off.\n\nAlternate\n\nImage description',
    execution_summary: ['Reviewed and queued'], blockers: [], next_action: 'None needed' });
  for (const manualCard of ['queued', 'sent', 'unconfirmed', undefined]) {
    const result = { status: 'completed', drafts: [{ ...post, manualCard }], summary };
    assert.equal(delegateEnvelope(result).outcome, 'completed');
    assert.equal(delegateText(result), post.body + '\n\n' + post.topicReason + '\n\n建议在洛杉矶时间 2099年12月24日 18:30（PST）发布。');
  }
  for (const change of [{ sensitive: true }, { currentVersion: 4 }]) {
    assert.ok(!delegateText({ status: 'completed', drafts: [{ ...post, ...change }], summary }).includes(post.body));
  }
});

test('missing artwork has a short localized explanation without the brief or a guessed cause', () => {
  const post = { ...row, body: 'Happy holidays!', aiReview: { verdict: 'PASS' }, manualCard: 'queued' };
  const render = (extra, lang) => delegateText({ status: 'completed', drafts: [
    { ...post, imageBrief: { prompt: 'Private brief', generate: true }, ...extra }] }, lang);
  assert.equal(render({ imageFailure: 'limit' }), post.body + '\n\n图片生成达到用量上限，未能生成配图。');
  assert.equal(render({}, 'en'), post.body + '\n\nNo reviewed image was available to attach.');
  assert.equal(render({ imageBrief: { prompt: 'Brief only', generate: false } }), post.body);
  assert.equal(render({ imageBrief: null }), post.body);
});

test('one reviewed post preserves an unfinished requirement and the specific input needed', () => {
  const post = { ...row, body: 'Join us on Friday.', aiReview: { verdict: 'PASS' }, manualCard: 'sent' };
  const worker = { outcome: 'blocked_with_partial_output', deliverable: post.body + '\n\nAlternate post',
    execution_summary: ['Internal routing'], blockers: ['Registration URL is missing.'], next_action: 'Please share the signup link.' };
  for (const status of ['completed', 'failed']) {
    const result = { status, errorCode: 'worker_blocked', drafts: [post], summary: JSON.stringify(worker) };
    assert.equal(delegateEnvelope(result, 'en').outcome, 'blocked_with_partial_output');
    assert.equal(delegateText(result, 'en'), [post.body, ...worker.blockers, worker.next_action].join('\n\n'));
  }
});
