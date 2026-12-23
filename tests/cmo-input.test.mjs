import { review } from './cmo-review-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createEditorialRuntime } from '../plugins/rein-cmo/runtime.mjs';
import { readStatus, runAction } from '../plugins/rein-cmo/store.mjs';
import { delegateText } from '../plugins/rein-cmo/member-results.mjs';

const scope = { agentId: 'main', workspaceId: 'TTESTCMO', channelId: 'CTESTCMO',
  accountId: 'default', botTokenEnvVar: 'SLACK_SYNTHETIC' };
const question = '修复记录的公开链接是什么？';
const draft = { kind: 'original', body: 'Draft based on known evidence.', sourceUrl: 'https://public.example.invalid/initial',
  audience: 'Developers', cta: 'Try the example.' };
const noop = () => {};
function fixture(t, worker, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-input-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = { dbPath: join(dir, 'editorial.sqlite'), slackMemberChannels: [scope] };
  const launches = [];
  const access = { sandbox: true };
  const runtime = createEditorialRuntime({ currentConfig: () => config, runAction, warn: noop,
    ...options, authorizeSlack: () => true, memberWorkerSandboxed: () => access.sandbox,
    subagent: { waitForRun: async () => ({ status: 'ok', endedAt: Date.now() }) } });
  async function member(runId, senderId = 'UTESTCMO', threadId = '1000.101') {
    const ctx = { agentId: 'main', runId, sessionId: 'sdk-session-' + threadId,
      sessionKey: 'agent:main:slack:channel:ctestcmo:thread:' + threadId, accountId: 'default',
      channel: 'slack', trigger: 'user', chatId: scope.channelId, inputProvenance: { kind: 'external_user' },
      senderId, requesterSenderId: senderId, nativeChannelId: scope.channelId, messageChannel: 'slack',
      agentAccountId: 'default', assertInvocationCurrent: noop };
    await runtime.beforeAgentRun({}, ctx);
    return ctx;
  }
  async function launch(req) {
    launches.push(req);
    const ctx = { agentId: 'cmo-nori', runId: req.idempotencyKey, sessionKey: req.sessionKey, assertInvocationCurrent: noop };
    assert.equal(await runtime.beforeAgentRun({}, ctx), undefined);
    const { actor } = await runtime.editorialCaller(ctx);
    const editorial = (action, args) => {
      const result = runAction(config.dbPath, action, args, actor);
      runtime.editorialActionCompleted(ctx);
      return result;
    };
    await worker(editorial, launches.length, req);
    runtime.executionSettled({ agentId: 'cmo-nori', runId: ctx.runId, sessionKey: ctx.sessionKey,
      stream: 'lifecycle', data: { phase: 'end', executionSettled: true } });
    await new Promise(resolve => setImmediate(resolve));
    return { runId: ctx.runId, sessionKey: req.sessionKey };
  }
  const ask = (ctx, count, task = 'Prepare drafts.') => runtime.delegateSlack(ctx, task, launch, 'x_draft', undefined, count);
  const answer = ctx => runtime.delegateSlack(ctx, 'The verified PR: https://public.example.invalid/pull/42',
    launch, 'other', { question });
  return { runtime, member, ask, answer, launches, access, dbPath: config.dbPath };
}

test('CMO asks Main for evidence and uses one supplement in the original private session on the exact saved draft', async t => {
  let saved;
  const f = fixture(t, (edit, attempt, req) => {
    if (attempt === 1) {
      saved = edit('create_draft', draft);
      assert.equal(edit('needs_input', { question }).status, 'needs_input');
      assert.throws(() => edit('create_draft', draft), { code: 'waiting_for_editorial_input' });
    } else {
      assert.ok(req.message.includes(question) && req.message.includes('/pull/42'));
      assert.throws(() => edit('create_draft', draft), { code: 'use_original_draft' });
      edit('update_draft', { draftId: saved.id, expectedVersion: 1, body: 'Verified fix and public reproduction steps.',
        sourceUrl: 'https://public.example.invalid/pull/42', reason: 'Member provided the change.' });
      assert.throws(() => edit('update_draft', { draftId: saved.id, expectedVersion: 2, body: 'Again', reason: 'Retry' }),
        { code: 'supplement_already_applied' });
    }
  });
  const original = await f.member('request');
  const pending = await f.ask(original);
  assert.equal(pending.status, 'needs_input');
  assert.equal(pending.question, question);
  assert.ok(delegateText(pending).includes(question));
  assert.equal(f.launches.length, 1, 'Asking for evidence must not trigger automatic draft correction.');
  assert.ok((await f.runtime.inputPrompt({}, original)).prependContext.includes(question));
  for (const wrong of [await f.member('other-member', 'UOTHERC'), await f.member('other-thread', 'UTESTCMO', '1000.222')]) {
    assert.equal(await f.runtime.inputPrompt({}, wrong), undefined);
    await assert.rejects(f.answer(wrong), { code: 'ambiguous_or_missing_input' });
  }
  const response = await f.member('member-answer');
  const finished = await f.answer(response);
  assert.equal(finished.status, 'completed');
  assert.equal(finished.drafts[0].id, saved.id);
  assert.equal(finished.drafts[0].version, 2);
  assert.equal(f.launches[1].sessionKey, f.launches[0].sessionKey);
  assert.equal((await f.answer(response)).runId, finished.runId);
  await assert.rejects(f.answer(await f.member('extra')), { code: 'ambiguous_or_missing_input' });
  assert.equal(f.launches.length, 2);
  assert.equal(readStatus(f.dbPath).drafts.length, 1);
});

test('a second information gap is handed to an editor and cannot start a third run', async t => {
  const f = fixture(t, (edit, attempt) => edit('needs_input', { question: attempt === 1 ? question : '记录仍未公开，谁可以核实？' }));
  const ctx = await f.member('parent');
  assert.equal((await f.ask(ctx)).status, 'needs_input');
  const outcome = await f.answer(ctx);
  assert.equal(outcome.errorCode, 'supplement_exhausted');
  assert.match(delegateText(outcome), /编辑判断/);
  assert.equal(f.launches.length, 2);
  assert.equal(readStatus(f.dbPath).drafts.length, 0);
});

test('a missing sandbox preserves the supplement, which can create the first draft once restored', async t => {
  const f = fixture(t, (edit, attempt) => {
    if (attempt === 1) edit('needs_input', { question });
    else {
      edit('create_draft', draft);
      assert.throws(() => edit('create_draft', draft), { code: 'supplement_already_applied' });
    }
  });
  const root = await f.ask(await f.member('parent'));
  const reply = await f.member('answer');
  f.access.sandbox = false;
  await assert.rejects(f.answer(reply), /sandbox/);
  f.access.sandbox = true;
  const result = await f.answer(reply);
  assert.equal(result.status, 'completed');
  const aggregate = runAction(f.dbPath, 'delegation_result', { runId: root.runId }, { role: 'operator', id: 'test' });
  assert.equal(aggregate.drafts[0].body, draft.body);
  assert.equal(aggregate.drafts[0].platform, 'x');
  assert.equal(aggregate.threadReturn.state, 'continued');
  assert.equal(f.launches.length, 2);
});

test('a member supplement cannot overwrite a more recent human edit', async t => {
  let saved;
  const f = fixture(t, edit => {
    saved = edit('create_draft', draft);
    edit('needs_input', { question });
  });
  await f.ask(await f.member('parent'));
  runAction(f.dbPath, 'correct_draft', { draftId: saved.id, expectedVersion: 1,
    body: 'New copy from an editor.', reason: 'Editorial correction.' }, { role: 'supervisor', id: 'editor' });
  await assert.rejects(f.answer(await f.member('answer')), { code: 'version_conflict' });
  assert.equal(f.launches.length, 1);
  assert.equal(readStatus(f.dbPath).drafts[0].body, 'New copy from an editor.');
});

for (const before of [0, 1, 2]) {
  test(`a three-draft assignment with ${before} saves before needs_input fills only the remaining slots`, async t => {
    const bodies = ['One', 'Two', 'Three'];
    const f = fixture(t, (edit, attempt, req) => {
      const save = body => edit('create_draft', { ...draft, body });
      if (attempt === 1) {
        bodies.slice(0, before).forEach(save);
        edit('needs_input', { question });
        return;
      }
      assert.ok(req.message.includes(`Save ${3 - before} remaining`));
      if (before) assert.throws(() => save('One'), { code: 'draft_already_saved' });
      bodies.slice(before).forEach(save);
      assert.throws(() => save('Extra'), { code: 'draft_already_saved' });
    });
    assert.equal((await f.ask(await f.member('request'), 3)).status, 'needs_input');
    const result = await f.answer(await f.member('answer'));
    assert.equal(result.status, 'completed');
    assert.deepEqual(result.drafts.map(row => row.body), bodies);
    assert.equal(readStatus(f.dbPath).drafts.length, 3);
  });
}

test('one save after needs_input cannot complete a three-draft assignment', async t => {
  const f = fixture(t, (edit, attempt) => attempt === 1 ? edit('needs_input', { question }) : edit('create_draft', draft));
  await f.ask(await f.member('request'), 3);
  const result = await f.answer(await f.member('answer'));
  assert.equal(result.status, 'failed');
  assert.equal(result.errorCode, 'draft_batch_incomplete');
  assert.equal(result.drafts.length, 1);
  assert.match(delegateText(result, 'en'), /unfinished/);
});

test('a thread and a long Article each count once and reach Main in full', async t => {
  const posts = ['字'.repeat(140), 'Second post.'];
  const body = '## Section\n' + 'a'.repeat(24989);
  const title = 'T'.repeat(100);
  const f = fixture(t, edit => {
    const { sourceUrl, audience, cta } = draft;
    const thread = { kind: 'thread', posts, sourceUrl, audience, cta };
    edit('create_draft', thread);
    assert.throws(() => edit('create_draft', thread), { code: 'draft_already_saved' });
    edit('create_draft', { ...draft, kind: 'article', title, body });
  });
  const result = await f.ask(await f.member('request'), 2);
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.drafts[0].posts, posts);
  assert.equal(result.drafts[1].title, title);
  const reply = delegateText(result, 'en');
  assert.ok(reply.includes('1. X thread\n' + posts.join('\n\n')));
  assert.ok(reply.includes('2. X Article\n' + title + '\n' + body));
});

test('a rejected supplement can revise its own draft once and returns work even when review still fails', async t => {
  const reasons = ['Check who supplied the component and who implemented the integration before thanking the contributor.', 'Remove unsupported claims.'];
  const f = fixture(t, (edit, attempt) => {
    if (attempt === 1) return edit('needs_input', { question });
    const reject = row => review((...args) => runAction(f.dbPath, ...args), row, undefined, { verdict: 'REJECT', reasons });
    const saved = reject(edit('create_draft', { ...draft, kind: 'manual_reply', notes: 'Private evidence',
      sourceUrl: 'https://x.com/example/status/42' }));
    const change = { draftId: saved.id, expectedVersion: 1, body: 'Thanks for sharing our work.', reason: 'Fix attribution' };
    const revised = reject(edit('update_draft', change));
    assert.throws(() => edit('update_draft', { ...change, expectedVersion: revised.version }), { code: 'supplement_already_applied' });
  });
  await f.ask(await f.member('first'), 1);
  const outcome = await f.answer(await f.member('supplement'));
  assert.equal(outcome.errorCode, 'draft_review_rejected');
  const text = delegateText(outcome);
  for (const line of [...reasons, '原稿上做了修改', 'Thanks for sharing our work.', '请勿发布']) assert.ok(text.includes(line), text);
  assert.doesNotMatch(text, /Private evidence|手动发布/);
});

test('paired partner handoff includes copy and advice even with a separate original card', () => {
  const row = { version: 2, currentVersion: 2, aiReview: { verdict: 'PASS' }, notes: 'Private evidence' };
  const drafts = [{ ...row, kind: 'manual_reply', status: 'needs_context', body: 'A direct reply.', topicReason: 'Reply first.' },
    { ...row, kind: 'original', status: 'editorial_review', manualCard: 'sent', body: 'An independent post.', topicReason: 'Share a demo.' }];
  for (const result of [{ status: 'completed' }, { status: 'needs_input', question },
    { status: 'failed', errorCode: 'supplement_exhausted', question }]) {
    const text = delegateText({ ...result, drafts });
    for (const d of drafts) for (const value of [d.body, d.topicReason]) assert.equal(text.split(value).length, 2, text);
    if (result.question) assert.ok(text.includes(question));
    assert.doesNotMatch(text, /Private evidence/);
  }
});

test('reviewed collaboration returns the corrected pair, advice and review progress in the same assignment', async t => {
  const f = fixture(t, (edit, attempt, req) => {
    assert.match(req.message, /manual_reply then original/);
    const act = (...args) => runAction(f.dbPath, ...args);
    const reply = edit('create_draft', { ...draft, kind: 'manual_reply', sourceUrl: undefined,
      body: 'We built it together.', notes: 'Example thanked Rein for adding search.', topicReason: '先回复原帖。' });
    review(act, reply, undefined, { verdict: 'REJECT', reasons: ['Unsupported joint work.'] });
    review(act, edit('update_draft', { draftId: reply.id, expectedVersion: 1, reason: 'Correct attribution',
      body: 'Thanks for sharing how we added search.' }));
    review(act, edit('create_draft', { ...draft, body: 'We added search to our agent.', topicReason: '附一个使用示例。' }));
  });
  const result = await f.ask(await f.member('pair'), 2, '给出完整的 X 商务合作的回复和帖子，并给一些营销建议。');
  assert.equal(result.partnerPair, true);
  assert.doesNotMatch(result.blockers.join(' '), /还缺少/);
  assert.equal(result.outcome, 'blocked_with_partial_output');
  assert.match(result.next_action, /原帖链接/);
  assert.equal(result.drafts.length, 2);
  const text = delegateText(result);
  for (const part of ['原稿上做了修改', 'Thanks for sharing', 'We added search', '先回复原帖', '附一个使用示例']) assert.ok(text.includes(part), text);
  assert.doesNotMatch(text, /built it together|Example thanked|Unsupported joint work/);
});

test('lost launch acknowledgement preserves a partial save and does not resubmit the task', async t => {
  const f = fixture(t, edit => {
    edit('create_draft', draft);
    throw Error('private launch diagnostics');
  });
  const result = await f.ask(await f.member('partial'), 2);
  assert.equal(result.outcome, 'blocked_with_partial_output');
  assert.equal(f.launches.length, 1);
  assert.ok(result.deliverable.includes(draft.body));
  assert.match(result.blockers.join(' '), /启动.*2 项/);
  assert.doesNotMatch(delegateText(result), /private launch/);
});

test('an interrupted Main turn with no dispatch returns saved work once to the original owner', async t => {
  const wakes = [];
  const f = fixture(t, edit => edit('create_draft', draft), { system: {
    captureSessionEventTarget: async () => 'pinned-target',
    enqueueSessionEvent(message, options) {
      const answer = f.runtime.returnPrompt({ currentUserMessage: message }, { ...ctx, runId: 'recovery',
        inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } });
      wakes.push({ options, answer });
      return { settled: Promise.resolve({ status: 'completed', delivered: true }) };
    },
  } });
  const ctx = await f.member('missing-final');
  ctx.deliveryContext = { channel: 'slack', accountId: 'default', to: 'channel:' + scope.channelId, threadId: '1000.101' };
  const result = await f.ask(ctx);
  f.runtime.rememberMemberReply(ctx, lang => delegateText(result, lang), 'en', result.drafts, ctx);
  const event = { runId: ctx.runId, lastAssistantMessage: 'NO_REPLY' };
  assert.equal(f.runtime.beforeAgentFinalize(event, ctx).action, 'revise');
  assert.equal(f.runtime.beforeAgentFinalize(event, ctx), undefined);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const end = { stream: 'lifecycle', runId: ctx.runId, sessionKey: ctx.sessionKey, agentId: ctx.agentId,
    data: { phase: 'error', executionSettled: true } };
  f.runtime.executionSettled(end);
  f.runtime.executionSettled(end);
  t.mock.timers.tick(60001);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].options.expectedTarget, 'pinned-target');
  assert.equal(wakes[0].options.deliveryContext.threadId, '1000.101');
  assert.ok(wakes[0].answer.prependContext.includes(draft.body));
});

test('a failed save and a successful sibling save return both drafts, the question and the worker findings', async t => {
  const preview = 'Unstored reply with a complete ending.';
  const f = fixture(t, (edit, attempt, req) => {
    const ctx = { runId: req.idempotencyKey, sessionKey: req.sessionKey, agentId: 'cmo-nori' };
    f.runtime.rememberPreview(ctx, { kind: 'manual_reply', body: preview });
    edit('create_draft', draft);
    f.runtime.rememberPreview(ctx, draft, { saved: true });
    edit('needs_input', { question });
    const report = { outcome: 'blocked_with_partial_output', deliverable: 'A verified company finding.',
      execution_summary: ['I checked the company profile.'], blockers: ['The project URL is missing.'], next_action: question };
    f.runtime.llmOutput({ runId: ctx.runId, lastAssistant: { stopReason: 'stop',
      content: [{ type: 'text', text: JSON.stringify(report) }] } }, ctx);
  });
  const result = await f.ask(await f.member('partial-save'), 2);
  assert.equal(result.status, 'needs_input');
  assert.equal(result.outcome, 'blocked_with_partial_output');
  assert.match(result.deliverable, /未存稿/);
  for (const item of [preview, draft.body, 'A verified company finding.']) assert.ok(result.deliverable.includes(item));
  assert.ok(result.blockers.includes('The project URL is missing.'));
  assert.ok(result.next_action.includes(question));
  const rendered = delegateText(result);
  assert.match(rendered, /Unstored reply[\s\S]*处理经过[\s\S]*未完成[\s\S]*下一步/);
});

test('a corrective worker retires only the previews whose exact copies it saves', async t => {
  for (const remaining of [true, false]) {
    const sibling = { ...draft, body: 'Another unsaved original.' };
    const f = fixture(t, (edit, attempt, req) => {
      const ctx = { runId: req.idempotencyKey, sessionKey: req.sessionKey };
      if (attempt === 1) {
        for (const item of [draft, sibling]) f.runtime.rememberPreview(ctx, { ...item, sourceUrl: undefined });
        return;
      }
      for (const item of remaining ? [draft] : [draft, sibling]) {
        edit('create_draft', item);
        f.runtime.rememberPreview(ctx, item, { saved: true });
      }
    });
    const result = await f.ask(await f.member('correction'), 2);
    assert.equal(f.launches.length, 2);
    assert.equal(result.status, remaining ? 'failed' : 'completed');
    assert.equal(result.drafts.length, remaining ? 1 : 2);
    for (const item of [draft, sibling]) assert.equal(result.deliverable.split(item.body).length, 2);
    assert.equal(result.deliverable.includes('未存稿'), remaining);
    const stored = runAction(f.dbPath, 'delegation_result', { runId: result.runId }, { role: 'operator', id: 'test' });
    if (remaining) assert.ok(stored.threadReturn.summary.includes(sibling.body));
    else assert.equal(stored.threadReturn.summary, null);
  }
});

test('a partner reply and post cannot be satisfied by two originals without advice', async t => {
  const f = fixture(t, edit => {
    edit('create_draft', draft);
    edit('create_draft', { ...draft, body: 'A second original post.' });
  });
  const result = await f.ask(await f.member('partner'), 2, 'Write a partner reply and a separate X post with marketing advice.');
  assert.equal(result.errorCode, 'partner_pair_incomplete');
  assert.equal(result.outcome, 'blocked_with_partial_output');
  assert.ok(result.deliverable.includes(draft.body) && result.deliverable.includes('A second original post.'));
  assert.match(delegateText(result, 'en'), /X reply is missing[\s\S]*Marketing advice is missing/);
});
