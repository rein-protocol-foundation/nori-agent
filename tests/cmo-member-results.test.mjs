import test from 'node:test';
import assert from 'node:assert/strict';
import { delegateText, replyLanguage, supervisionText } from '../plugins/rein-cmo/member-results.mjs';
import { projectToolResult } from '../plugins/rein-cmo/tool-results.mjs';

const body = '详细正文。'.repeat(120);
const row = { id: 'internal-id', version: 3, currentVersion: 3, body, status: 'editorial_review',
  sourceUrl: 'https://github.com/rein-protocol-foundation/nori-agent/pull/409' };

test('supervision returns full editorial copy and the reason for review in plain language', () => {
  const data = { drafts: [row] };
  const args = { section: 'drafts' };
  const details = projectToolResult('status', data, args);
  const message = supervisionText('status', args, data, details);
  assert.ok(message.includes(body));
  assert.ok(message.includes(row.sourceUrl));
  assert.doesNotMatch(message, /internal-id|source_invalid|version|runId/);
  assert.equal(details.rows[0].id, row.id);
  assert.equal(details.rows[0].version, 3);
  assert.equal(supervisionText('status', {}, { drafts: [] }, {}), '编辑队列里没有稿件。');
  const account = { accountId: '12345', lastScanAt: null };
  const section = { section: 'account' };
  const accountText = supervisionText('status', section, account, projectToolResult('status', account, section));
  assert.match(accountText, /已绑定账号/);
  assert.ok(!accountText.includes(account.accountId));
});

test('completion and failure text distinguish a saved draft from worker commentary', () => {
  const result = { status: 'completed', runId: 'internal-run', drafts: [row], summary: 'runId: internal-run' };
  assert.equal(delegateText(result), '稿件已保存。\n\n' + body + '\n\n' + row.sourceUrl);
  assert.doesNotMatch(delegateText({ ...result, drafts: [{ ...row, currentVersion: 4 }] }), /详细正文/);
  assert.doesNotMatch(delegateText({ ...result, status: 'failed', drafts: [], errorCode: 'draft_not_saved' }),
    /internal-run|draft_not_saved|稿件已保存/);
  const failure = { ...result, status: 'failed', drafts: [], errorCode: 'agent_runtime_failed' };
  assert.match(delegateText(failure, 'en'), /stopped before saving/);
  assert.match(delegateText({ ...failure, errorCode: 'model_rate_limited' }, 'en'), /usage limit/);
  assert.match(delegateText({ ...failure, drafts: [row] }), /未全部完成[\s\S]*详细正文/);
  assert.equal(delegateText({ status: 'completed', drafts: [], summary: 'A LinkedIn post.' }), 'A LinkedIn post.');
});

test('X is the only platform: replies never ask for a platform and the queue still asks for review', () => {
  // A legacy row may still carry the retired flag; it must not bring the platform question back.
  const legacy = { ...row, ownerConfirmationRequired: true };
  const receipt = delegateText({ status: 'completed', drafts: [legacy] });
  assert.doesNotMatch(receipt, /发在 X 上|审核正文/);
  const queue = supervisionText('status', {}, { drafts: [legacy] }, {});
  for (const message of [receipt, queue]) {
    assert.ok(message.includes(body));
    assert.doesNotMatch(message, /平台|internal-id|ownerConfirmationRequired/);
  }
  assert.match(queue, /（待审）。请审阅正文/);
});

test('a draft whose last line already carries its source link does not repeat it', () => {
  const url = 'https://github.com/rein-protocol-foundation/nori-agent/pull/409';
  const once = (text, link) => text.split(link).length - 1;
  for (const ending of [`Fix: <${url}>`, `Fix: ${url}`, `Fix: <${url}|PR 409>`, `Fix: ${url}/`]) {
    const draft = { ...row, body: 'Fixed a duplicate reply.\n' + ending, sourceUrl: url };
    for (const text of [supervisionText('status', {}, { drafts: [draft] }, {}),
      supervisionText('status', {}, { drafts: [draft] }, {}, 'en'),
      supervisionText('correct_draft', {}, draft, {})]) {
      assert.equal(once(text, url), 1, text);
    }
  }
  const unlinked = { ...row, body: 'Fixed a duplicate reply.', sourceUrl: url };
  assert.equal(once(supervisionText('status', {}, { drafts: [unlinked] }, {}), url), 1);
  const otherPull = { ...row, body: `Related: ${url}0`, sourceUrl: url };
  assert.ok(supervisionText('status', {}, { drafts: [otherPull] }, {}).split('\n').includes(url));
});

test('a pending assignment promises a thread return only when registered', () => {
  assert.match(delegateText({ status: 'accepted', followup: 'on_settlement' }), /自动发回本线程/);
  assert.doesNotMatch(delegateText({ status: 'accepted', followup: 'unavailable' }), /自动/);
});

test('queue topics and member decisions precede source details', () => {
  const other = { ...row, body: '第二份稿件。完整正文。', status: 'editorial_review' };
  const text = supervisionText('status', {}, { drafts: [row, other] }, {});
  assert.ok(text.indexOf('第二份稿件') < text.indexOf(row.sourceUrl));
  assert.match(text, /第二份稿件（待审）。请审阅正文/);
});

test('English member replies keep the original draft, verified credits and publication conditions', () => {
  assert.equal(replyLanguage('<@UFIXTURE> Draft a post about “修复”.'), 'en');
  const pending = { ...row, credits: {
    initiator: 'slack:TFIXTURE:UMEMBER', coAuthor: 'CMO Nori', models: ['recorded-model'],
  } };
  for (const text of [
    delegateText({ status: 'completed', drafts: [pending] }, 'en'),
    supervisionText('status', {}, { accountId: '123', drafts: [pending] }, {}, 'en'),
  ]) {
    assert.ok(text.includes(body));
    assert.ok(text.includes('Requested by <@UMEMBER> · Co-author: CMO Nori · Model: recorded-model'));
    assert.doesNotMatch(text, /发起人|待审|绑定账号|稿件已保存|platform/);
  }
  assert.doesNotMatch(delegateText({ status: 'completed', drafts: [pending] }, 'en'), /This draft is for X/);
  assert.match(delegateText({ status: 'failed', errorCode: 'draft_not_saved' }, 'en'),
    /No draft was saved.*in this thread/);
});

test('an event plan in announcement notes reaches members with all five separate posts', () => {
  const plan = Array.from({ length: 10 }, (_, i) => (i + 1) + '. Decision ' + (i + 1)).join('\n');
  const drafts = ['T-14', 'T-7', 'T-1', 'T-0', 'T+1'].map((stage, index) => ({
    version: 1, currentVersion: 1, kind: 'original', body: stage + ' copy',
    notes: index === 0 ? plan : undefined,
  }));
  const text = delegateText({ status: 'completed', drafts, summary: 'internal summary' });
  assert.equal(text.split(plan).length, 2);
  assert.ok(text.indexOf(plan) > text.indexOf(drafts[0].body));
  assert.ok(text.indexOf(plan) < text.indexOf(drafts[1].body));
  assert.deepEqual(text.match(/T[+-]\d+ copy/g), drafts.map(draft => draft.body));
  assert.doesNotMatch(text, /internal summary/);
});

test('Slack queue separates owner reports from verified receipts in counts, summaries and full copy', () => {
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
    assert.equal(zh.match(/已发布（负责人报告）/g).length, args.section ? 2 : 3);
    assert.equal(en.match(/published \(owner-reported\)/g).length, args.section ? 2 : 3);
    if (!args.section) {
      assert.match(zh, /已发布（负责人报告） 1，已发布 1/);
      assert.match(en, /1 published \(owner-reported\), 1 published\./);
    }
  }
});
