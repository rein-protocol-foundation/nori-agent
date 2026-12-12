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
  assert.equal(delegateText(result), '稿件已保存。\n\n' + body);
  assert.doesNotMatch(delegateText({ ...result, drafts: [{ ...row, currentVersion: 4 }] }), /详细正文/);
  assert.doesNotMatch(delegateText({ ...result, status: 'failed', drafts: [], errorCode: 'draft_not_saved' }),
    /internal-run|draft_not_saved|稿件已保存/);
  assert.equal(delegateText({ status: 'completed', drafts: [], summary: 'A LinkedIn post.' }), 'A LinkedIn post.');
});

test('both the writing receipt and queue view explain the outstanding owner decision', () => {
  const pending = { ...row, ownerConfirmationRequired: true };
  for (const message of [
    delegateText({ status: 'completed', drafts: [pending] }),
    supervisionText('status', {}, { drafts: [pending] }, {}),
  ]) {
    assert.ok(message.includes(body));
    assert.match(message, /所有者确认.*平台.*正文/);
    assert.doesNotMatch(message, /internal-id|ownerConfirmationRequired/);
  }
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
  const pending = { ...row, ownerConfirmationRequired: true, credits: {
    initiator: 'slack:TFIXTURE:UMEMBER', coAuthor: 'CMO Nori', models: ['recorded-model'],
  } };
  for (const text of [
    delegateText({ status: 'completed', drafts: [pending] }, 'en'),
    supervisionText('status', {}, { accountId: '123', drafts: [pending] }, {}, 'en'),
  ]) {
    assert.ok(text.includes(body));
    assert.ok(text.includes('Requested by <@UMEMBER> · Co-author: CMO Nori · Model: recorded-model'));
    assert.ok(text.includes('the account owner needs to confirm'));
    assert.doesNotMatch(text, /发起人|待审|绑定账号|稿件已保存/);
  }
  assert.match(delegateText({ status: 'failed', errorCode: 'draft_not_saved' }, 'en'),
    /No draft was saved.*in this thread/);
});
