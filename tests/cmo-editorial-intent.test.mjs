import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createEditorialRuntime } from '../plugins/rein-cmo/runtime.mjs';
import { requestsXCopy } from '../plugins/rein-cmo/platform-intent.mjs';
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

test('only an explicit X writing brief attests the platform', () => {
  for (const text of ['推', '推文', '发推', 'tweet', 'X 帖子', '<@UFIXTUREBOT> 帮我把这周 iMessage 修复写成一条给开发者看的推\n*Sent using* <@UFIXTUREAPP|ChatGPT>', '<@UFIXTUREBOT> 帮我把这周 iMessage 修复写成一条给开发者看的推 *Sent using* <@UFIXTUREAPP>', '帮我把这周 iMessage 修复写成一条给开发者看的推', '写一条推文', '帮我把 https://github.com/example/project/pull/9 写成一条推',
    '把 <https://github.com/org/pr/9|查看 PR> 改写成一条推文',
    '请在 X 上发一条动态', 'Draft an X post about the update', 'Turn the release notes into a tweet']) {
    assert.equal(requestsXCopy(text), true, text);
  }
  for (const text of [undefined, '写条动态 *Sent using* <@UFIXTUREAPP|写一条推>', '不要发推 *Sent using* <@UFIXTUREAPP>', '<@UFIXTUREBOT> 发个动态\n*Sent using* <@UFIXTUREAPP|发推>', '帮我写一条动态', '消息来源 https://x.com/test', '写点东西 https://x.com/status/123', '发条动态 <https://x.com/post/1|发推文>', '请写一条动态，参考这条推',
    '不要发到 X', '请帮忙解读「帮我写条推」', 'Draft an X post or a LinkedIn post',
    'Write a Mastodon post about Twitter', '把宽泛的内容改得更接近示例：“发一条推”', 'What is ready for X?']) {
    assert.equal(requestsXCopy(text), false, text);
  }
});

for (const binding of ['member channel', 'independent owner']) test(binding + ' requires the owner to confirm the exact edition', async t => {
  const { runtime, turn, dbPath } = fixture(t, () => true, binding === 'independent owner');
  const body = 'Synthetic original copy to review.';
  const draft = runAction(dbPath, 'create_draft', { kind: 'original', body,
    sourceUrl: 'https://public.example.invalid/source', audience: 'Developers', cta: 'Read the change.' },
    { role: 'cmo', id: 'cmo-nori' });
  async function request(run, raw, isOwner) {
    const ctx = { ...turn('owner-' + run, '1000.' + run, raw), senderIsOwner: isOwner };
    await runtime.beforeAgentRun({}, ctx);
    const caller = await runtime.supervisorCaller(ctx, 'confirm_platform');
    return { ctx, caller };
  }
  function prepare(req) {
    const text = runtime.platformConfirmation(req.ctx, 'prepare_platform_confirmation', {}, req.caller);
    assert.ok(text.includes(body));
    return text.match(/「(确认这版用于 X [0-9a-f]{16})」/u)[1];
  }
  const ordinary = await request(313, '让我确认平台', false);
  assert.equal(runtime.platformOwner(ordinary.ctx), false);
  assert.throws(() => prepare(ordinary), /所有者/);
  const issuer = await request(314, '哪些稿需要我确认平台？', true);
  const phrase = prepare(issuer);
  // A model can see the phrase. Passing it in tool arguments does not attest a human reply.
  assert.throws(() => runtime.platformConfirmation(issuer.ctx, 'confirm_platform', { phrase }, issuer.caller), /先查看/);
  const reviewer = await request(315, phrase, true);
  const foreign = { ...reviewer.ctx, requesterSenderId: 'UOTHERCMO' };
  assert.equal(await runtime.supervisorCaller(foreign, 'confirm_platform'), undefined);
  runAction(dbPath, 'correct_draft', { draftId: draft.id, expectedVersion: 1, body: body + ' Revised.',
    reason: 'Fixture change' }, { role: 'supervisor', id: 'synthetic-reviewer' });
  assert.throws(() => runtime.platformConfirmation(reviewer.ctx, 'confirm_platform', {}, reviewer.caller), /稿件已修改/);
  prepare(await request(316, '看最新版', true));
  const authorized = await request(317, '确认发到 X\n' + body + ' Revised.', true);
  assert.match(runtime.platformConfirmation(authorized.ctx, 'confirm_platform', {}, authorized.caller), /已确认/);
  const checked = runAction(dbPath, 'get_draft', { draftId: draft.id }, authorized.caller.actor);
  assert.equal(checked.platformConfirmed, true);
  assert.equal(checked.ownerConfirmationRequired, false);
});
