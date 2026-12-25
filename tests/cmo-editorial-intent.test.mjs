import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createEditorialRuntime } from '../plugins/rein-cmo/runtime.mjs';
import { PLATFORM, unsupportedPlatformText } from '../plugins/rein-cmo/platform-intent.mjs';
import { runAction } from '../plugins/rein-cmo/store.mjs';

const scope = { agentId: 'main', workspaceId: 'TTESTCMO', channelId: 'CTESTCMO',
  accountId: 'default', botTokenEnvVar: 'SLACK_SYNTHETIC' };

function fixture(t, authorizeSlack, independentOwner = false) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-intent-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = { dbPath: join(dir, 'editorial.sqlite'), slackMemberChannels: [scope] };
  if (independentOwner) {
    delete config.slackMemberChannels;
    config.supervisors = [{ agentId: 'main', channel: 'slack', accountId: scope.accountId,
      conversationId: scope.channelId, senderId: 'USYNTHCMO' }];
  }
  const runtime = createEditorialRuntime({ currentConfig: () => config, runAction,
    authorizeSlack, memberWorkerSandboxed: () => true });
  const turn = (runId, messageId, commandBody) => {
    const ctx = { runId, sessionId: 'fixture-session', sessionKey: 'agent:main:slack:channel:ctestcmo:thread:1000.111',
      agentId: 'main', accountId: scope.accountId, channel: 'slack', trigger: 'user', chatId: scope.channelId,
      inputProvenance: { kind: 'external_user' }, senderId: 'USYNTHCMO', requesterSenderId: 'USYNTHCMO',
      nativeChannelId: scope.channelId, messageChannel: 'slack', agentAccountId: scope.accountId,
      assertInvocationCurrent() {} };
    runtime.replyDispatch({ sessionKey: ctx.sessionKey, runId, originatingThreadId: '1000.111',
      ctx: { Provider: 'slack', Surface: 'slack', InboundEventKind: 'user_request', AccountId: ctx.accountId,
        NativeChannelId: scope.channelId, GroupSpace: scope.workspaceId, SenderId: ctx.senderId,
        MessageSid: messageId, CommandBody: commandBody, BodyForAgent: 'unrelated thread history' } });
    return ctx;
  };
  return { runtime, turn, dbPath: config.dbPath };
}

test('a queue lookup latches before async membership checks, including overlapping delegate calls and retried admission', async t => {
  const check = Promise.withResolvers();
  const { runtime, turn } = fixture(t, () => check.promise);
  const ctx = turn('inspect', '1000.200', '现在有哪些稿子等我看？');
  await runtime.beforeAgentRun({}, ctx);
  const pending = runtime.supervisorCaller(ctx, 'status');
  const delegate = () => runtime.delegateSlack(ctx, 'Draft a new post', () => assert.fail('unexpected child'), 'x_draft');
  await assert.rejects(delegate, /只查稿件/);
  check.resolve(true);
  assert.ok(await pending);
  await runtime.beforeAgentRun({}, ctx);
  await assert.rejects(delegate, /只查稿件/);
  for (const action of ['prepare_correction', 'correct_draft', 'pause']) {
    await assert.rejects(runtime.supervisorCaller(ctx, action), /只查稿件/);
  }
  const correction = turn('correction', '1000.201', '把标题里的周三改为周四。');
  await runtime.beforeAgentRun({}, correction);
  for (const action of ['prepare_correction', 'draft_history', 'correct_draft']) {
    assert.ok(await runtime.supervisorCaller(correction, action));
  }
});

test('a fresh mixed request delegates once with its authenticated text, without forwarding channel history', async t => {
  const { runtime, turn } = fixture(t, () => true);
  const prior = turn('before', '1000.210', '看一下上一条');
  await runtime.beforeAgentRun({}, prior);
  assert.ok(await runtime.supervisorCaller(prior, 'draft_history'));
  const request = '先看现有的稿，再为明天准备一条推。';
  const ctx = turn('mixed', '1000.211', request);
  await runtime.beforeAgentRun({}, ctx);
  const launches = [];
  const launch = async message => {
    launches.push(message);
    return { runId: message.idempotencyKey, sessionKey: message.sessionKey };
  };
  const submission = runtime.delegateSlack(ctx, 'Review queue and stage one post', launch, 'x_draft');
  assert.ok(await runtime.supervisorCaller(ctx, 'status'));
  await submission;
  assert.equal(launches.length, 1);
  assert.ok(launches[0].message.includes(request));
  assert.doesNotMatch(launches[0].message, /unrelated thread history|看一下上一条/);
});

test('X is the only platform and other platforms receive a fixed reply', () => {
  assert.equal(PLATFORM, 'x');
  assert.match(unsupportedPlatformText('zh'), /目前只支持 X/);
  assert.match(unsupportedPlatformText('en'), /Only X is supported for now/);
});

for (const binding of ['member channel', 'independent owner']) test(binding + ' sees an unattested draft as an X draft awaiting review', async t => {
  const { runtime, turn, dbPath } = fixture(t, () => true, binding === 'independent owner');
  const body = 'Synthetic original copy to review.';
  runAction(dbPath, 'create_draft', { kind: 'original', body,
    sourceUrl: 'https://public.example.invalid/source', audience: 'Developers', cta: 'Read the change.' },
    { role: 'cmo', id: 'cmo-nori' });
  const ctx = { ...turn('owner-313', '1000.313', '哪些稿等我看？'), senderIsOwner: true };
  await runtime.beforeAgentRun({}, ctx);
  assert.equal(runtime.platformConfirmation, undefined);
  const caller = await runtime.supervisorCaller(ctx, 'status');
  assert.equal(caller.actor.role, 'supervisor');
  assert.equal(Object.hasOwn(caller.actor, 'senderIsOwner'), false);
  const [draft] = runAction(dbPath, 'status', {}, caller.actor).drafts;
  assert.equal(draft.body, body);
  assert.equal(draft.platform, 'x');
  assert.equal(draft.status, 'editorial_review');
  assert.throws(() => runAction(dbPath, 'confirm_platform', { draftId: draft.id, expectedVersion: 1, platform: 'x' },
    { ...caller.actor, senderIsOwner: true }), { code: 'unknown_action' });
});

test('video operations rely on current member text and cannot reuse a past video request', async t => {
  const { runtime, turn } = fixture(t, async () => true);
  const ctx = turn('video', '1000.112', '本周视频选题和发布提醒，周四、周日各一期。');
  await runtime.beforeAgentRun({}, ctx);
  assert.equal(runtime.videoTurn(ctx), true);
  assert.equal(runtime.videoTurn({ ...ctx, sessionKey: 'another-thread' }), false);
  const next = turn('post', '1000.113', '给这条 YouTube 视频写一条 X 推文');
  await runtime.beforeAgentRun({}, next);
  assert.equal(runtime.videoTurn(next), false);
  assert.ok(await runtime.supervisorCaller(next, 'status'));
});

test('a question about a draft stays read-only and a new explicit rewrite remains available', async t => {
  const { runtime, turn } = fixture(t, () => true);
  for (const [i, request] of ['为什么说这份草稿没有研究价值？请解释一下。', 'Why does the draft call this routine work?', '为什么这么说？“改写这条”是引用。',
    '为什么这样写？不要重写这条。', 'Why is this necessary? Do not rewrite the post.'].entries()) {
    const ctx = turn('question-' + i, '1000.40' + i, request);
    await runtime.beforeAgentRun({}, ctx);
    for (const op of ['prepare_correction', 'correct_draft']) await assert.rejects(runtime.supervisorCaller(ctx, op), /No draft change/);
    await assert.rejects(runtime.delegateSlack(ctx, 'Rewrite it', () => assert.fail('unexpected child'), 'x_draft'), /No draft change/);
    assert.equal((await runtime.supervisorCaller(ctx, 'status')).queueRequested, false);
  }
  for (const [i, request] of ['为什么这样写？请改写这条。', '为什么这样写？重写这条推文。',
    'Why is this necessary? Rewrite the post.', 'Why is this necessary?\nRevise the draft.'].entries()) {
    const ctx = turn('mixed-' + i, '1000.50' + i, request);
    await runtime.beforeAgentRun({}, ctx);
    assert.ok(await runtime.supervisorCaller(ctx, 'prepare_correction'));
    assert.ok(await runtime.supervisorCaller(ctx, 'correct_draft'));
    const verified = runtime.rememberMemberReply(ctx, () => 'Verified copy.');
    const text = 'Because the evidence is public.\n\n' + verified;
    const sent = await runtime.finalPayload({ kind: 'final', channel: 'slack', payload: { text } }, { ...ctx, channelId: 'slack' });
    assert.equal(sent.payload.text, text);
  }
});
