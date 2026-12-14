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
function fixture(t, worker) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-input-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = { dbPath: join(dir, 'editorial.sqlite'), slackMemberChannels: [scope] };
  const launches = [];
  const access = { sandbox: true };
  const runtime = createEditorialRuntime({ currentConfig: () => config, runAction, warn: noop,
    authorizeSlack: () => true, memberWorkerSandboxed: () => access.sandbox,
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
  const ask = (ctx, count) => runtime.delegateSlack(ctx, 'Prepare drafts.', launch, 'x_draft', undefined, count);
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
