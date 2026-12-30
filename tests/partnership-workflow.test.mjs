import { adminTestMailbox, unsubscribeFooter } from '../plugins/rein-partnership/mail.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createPartnershipWorkflow, validatePartnershipConfig, assertPartnershipRuntimeConfig } from '../plugins/rein-partnership/workflow.mjs';
import { createNativeLobster } from '../plugins/rein-partnership/native.mjs';
import { createPartnershipStore } from '../plugins/rein-partnership/store.mjs';
import { createSlackControlPublisher, partnershipControls } from '../plugins/rein-partnership/slack-controls.mjs';

const base = { enabled: true, channel: { accountId: 'default', workspaceId: 'TTEST001', channelId: 'CTEST001', agentId: 'main', botTokenEnvVar: 'SLACK_BOT_TOKEN' },
  from: 'noreply@example.org', testRecipients: ['test@example.org'], approvalTtlMs: 60_000 };
const source = { runId: 'run-1', agentId: 'main', sessionKey: 'agent:main:slack:default:channel:ctest001', senderId: 'UALICE01',
  accountId: 'default', channel: 'slack', chatId: 'CTEST001', trigger: 'user', messageProvider: 'slack', inputProvenance: { kind: 'external_user' } };
const args = { action: 'prepare', sourceTaskId: 'native-research-1', entry: 'Selected institution: example partner; eligibility unverified.',
  to: 'test@example.org', subject: 'Partnership discussion', text: 'Hello,\nDraft text with literal $(not-executed), `not-run`, $HOME and ${material}.\nThank you.' };

async function fixture(t, options = {}) {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'partnership-test-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  let now = 1_000_000, member = true, posts = [], previews = [], gets = [];
  const config = validatePartnershipConfig({ ...base, ...options.config });
  const mail = options.mail ?? {
    async send(material, key) { posts.push({ material, key }); return { id: 'receipt-1', provider: 'resend', accepted: true, deliveryVerified: false }; },
    async retrieve(id) { gets.push(id); return { id, from: base.from, to: [args.to], subject: args.subject, text: args.text + unsubscribeFooter, last_event: 'delivered' }; },
  };
  const lobster = options.lobster ?? createNativeLobster({ stateDir: path.join(stateDir, 'lobster') });
  const make = (changes = {}) => createPartnershipWorkflow({ config, authorize: async () => member, stateDir, lobster, mail, clock: () => now,
    publishControls: options.publishControls, ...changes });
  let runtime = make();
  async function invoke(input, context = {}, toolContext = {}) {
    const ctx = { ...source, ...context, runId: randomUUID() };
    await runtime.beforeAgentRun({}, ctx);
    const toolCallId = randomUUID();
    const hook = { ...ctx, toolCallId, requester: { senderId: ctx.senderId, channel: ctx.channel, accountId: ctx.accountId } };
    const blocked = await runtime.beforeToolCall({ toolName: 'rein_partnership', params: input }, hook);
    if (blocked?.block) throw Error(blocked.blockReason);
    const tool = runtime.toolFactory.create({ ...ctx, requesterSenderId: ctx.senderId, sandboxed: false, assertInvocationCurrent() {},
      deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:CTEST001', threadId: '1000.001' },
      delivery: { async send(value) { previews.push(value); } }, ...toolContext });
    return tool.execute(toolCallId, input);
  }
  async function prepare(input = {}, context, toolContext) {
    return (await invoke({ ...args, ...input }, context, toolContext)).details;
  }
  async function report(command, context = {}) {
    return runtime.command({ ...source, args: command.replace(/^\/partnership\s+/, ''), to: 'channel:CTEST001', isAuthorizedSender: true,
      messageThreadId: '1000.001', commandBody: command, ...context });
  }
  async function command(command, context) {
    return (await report(command, context)).details;
  }
  return { stateDir, config, lobster, mail, posts, gets, previews, prepare, command, invoke, report,
    restart(changes) { runtime = make(changes); return runtime; }, get runtime() { return runtime; },
    setMember(value) { member = value; }, advance(ms) { now += ms; } };
}

test('real native approval preserves exact material, requires designated approver, and dispatches once', async t => {
  const f = await fixture(t);
  const draft = await f.prepare();
  assert.equal(draft.status, 'awaiting_approval'); assert.equal(f.posts.length, 0);
  assert.ok(f.previews[0].text.includes(draft.material.text));
  assert.ok(f.previews[0].text.includes(draft.approveCommand));
  assert.ok(f.previews[0].text.includes(`Test recipient: ${draft.material.to}`));
  assert.equal(draft.material.text, args.text + unsubscribeFooter); assert.match(draft.digest, /^[a-f0-9]{64}$/);
  const denied = await f.report(draft.approveCommand, { senderId: 'UBOB0001' });
  assert.deepEqual(denied.details, { status: 'unavailable', error: 'partnership_unavailable' });
  assert.match(denied.text, /^Nori .*access.*original thread/);
  for (const value of [draft.taskId, draft.digest, args.to]) assert.ok(!denied.text.includes(value));
  const accepted = await f.command(draft.approveCommand);
  assert.equal(accepted.status, 'accepted'); assert.equal(accepted.receipt.deliveryVerified, false);
  assert.deepEqual(f.posts[0].material, draft.material); assert.match(f.posts[0].key, /^partnership\//);
  assert.equal((await f.command(draft.approveCommand)).status, 'accepted'); assert.equal(f.posts.length, 1);
  const reconciled = await f.command(`/partnership reconcile ${draft.taskId}`);
  assert.equal(reconciled.receipt.deliveryVerified, true); assert.deepEqual(f.gets, ['receipt-1']); assert.equal(f.posts.length, 1);
  assert.equal((await stat(path.join(f.stateDir, `${draft.taskId}.json`))).mode & 0o777, 0o600);
});

test('Nori signs the preview without rewriting the draft or echoing it in a refusal', async t => {
  const f = await fixture(t);
  const subject = 'OpenClaw and Nori', text = 'OpenClaw is quoted here.\nSigned, Nori';
  const draft = await f.prepare({ subject, text });
  assert.equal(draft.material.subject, subject);
  assert.equal(draft.material.text, text + unsubscribeFooter);
  assert.match(f.previews[0].text, /^Nori · Partnership test draft — /);
  assert.ok(f.previews[0].text.includes(`Subject: ${subject}\n\n${draft.material.text}\n`));
  const refusal = await f.report(`/partnership reconcile ${draft.taskId}`);
  assert.deepEqual(refusal.details, { status: 'unavailable', error: 'partnership_no_receipt' });
  assert.match(refusal.text, /^Nori .*receipt.*Do not resend/);
  for (const value of [subject, text, draft.taskId, args.to, 'partnership_']) assert.ok(!refusal.text.includes(value));
  assert.equal(f.posts.length, 0); assert.equal(f.gets.length, 0);
});

test('restart recovers the identical native checkpoint and decision association', async t => {
  const f = await fixture(t), draft = await f.prepare();
  f.restart({ lobster: createNativeLobster({ stateDir: path.join(f.stateDir, 'lobster') }) });
  const recovered = await f.command(`/partnership status ${draft.taskId}`);
  assert.equal(recovered.digest, draft.digest); assert.equal(recovered.checkpointId, draft.checkpointId); assert.deepEqual(recovered.material, draft.material);
  assert.equal((await f.command(recovered.approveCommand)).status, 'accepted'); assert.equal(f.posts.length, 1);
});

test('denial and duplicate denial never send or reopen the workflow', async t => {
  const f = await fixture(t), draft = await f.prepare();
  assert.equal((await f.command(draft.cancelCommand)).status, 'cancelled');
  assert.equal((await f.command(draft.approveCommand)).status, 'cancelled');
  assert.equal((await f.command(draft.cancelCommand)).status, 'cancelled'); assert.equal(f.posts.length, 0);
});

test('supersession rejects the old material and checkpoint; only exact new draft can send', async t => {
  const f = await fixture(t), old = await f.prepare();
  const revised = await f.prepare({ taskId: old.taskId, expectedVersion: old.version, text: 'Revised exact version.' });
  assert.equal(revised.version, 2); assert.notEqual(revised.digest, old.digest); assert.notEqual(revised.checkpointId, old.checkpointId);
  f.restart();
  assert.equal((await f.command(old.approveCommand)).error, 'partnership_decision_stale');
  assert.equal((await f.command(revised.approveCommand)).status, 'accepted'); assert.equal(f.posts.length, 1);
  f.advance(base.approvalTtlMs);
  f.restart();
  const accepted = await f.report(`/partnership status ${revised.taskId}`);
  assert.equal(accepted.details.status, 'accepted');
  assert.match(accepted.text, /Delivery is not verified/);
  assert.equal((await f.command(revised.approveCommand)).status, 'accepted');
  assert.equal(f.posts.length, 1);
  assert.equal(f.posts[0].material.text, 'Revised exact version.' + unsubscribeFooter);
});

test('expiry, changed approver configuration, and membership revocation block sending', async t => {
  const expired = await fixture(t), draft = await expired.prepare(); expired.advance(60_000);
  assert.equal((await expired.command(draft.approveCommand)).status, 'expired'); assert.equal(expired.posts.length, 0);
  const changed = await fixture(t), original = await changed.prepare();
  changed.restart({ config: { ...changed.config, approverId: 'UBOB0001' } });
  assert.equal((await changed.command(original.approveCommand)).error, 'partnership_approver_changed'); assert.equal(changed.posts.length, 0);
  const revoked = await fixture(t), paused = await revoked.prepare(); revoked.setMember(false);
  assert.equal((await revoked.command(paused.approveCommand)).error, 'partnership_authority_unavailable'); assert.equal(revoked.posts.length, 0);
});

test('authority revoked while native resume runs prevents mail dispatch', async t => {
  const f = await fixture(t), draft = await f.prepare();
  f.restart({ lobster: { ...f.lobster, async resume(value) { const result = await f.lobster.resume(value); f.setMember(false); return result; } } });
  assert.equal((await f.command(draft.approveCommand)).status, 'blocked'); assert.equal(f.posts.length, 0);
});

test('wrong thread, session, channel, sender, authorization and command binding fail closed', async t => {
  const f = await fixture(t), draft = await f.prepare();
  for (const changed of [{ messageThreadId: '1000.002' }, { messageThreadId: undefined }, { sessionKey: 'another-session' },
    { to: 'channel:COTHER01' }, { channel: 'discord' }, { isAuthorizedSender: false }, { accountId: 'another' }, { agentId: 'community' }]) {
    const result = await f.command(draft.approveCommand, changed); assert.equal(result.status, 'unavailable');
  }
  for (const command of [draft.approveCommand.replace(draft.digest, 'a'.repeat(64)), draft.approveCommand.replace(draft.checkpointId, 'invalid'),
    `${draft.approveCommand} extra`, draft.approveCommand.replace(' approve ', ' APPROVE '), `/partnership approve ${draft.taskId}`])
    assert.equal((await f.command(command)).status, 'unavailable');
  f.restart({ config: { ...f.config, channel: { ...f.config.channel, workspaceId: 'TOTHER01' } } });
  assert.equal((await f.command(draft.approveCommand)).error, 'partnership_unavailable');
  assert.equal(f.posts.length, 0);
});

test('missing native checkpoint blocks without replaying prepare or sending', async t => {
  const f = await fixture(t), draft = await f.prepare();
  await rm(path.join(f.stateDir, 'lobster'), { recursive: true, force: true });
  f.restart();
  const result = await f.command(draft.approveCommand);
  assert.equal(result.status, 'blocked'); assert.match(result.blocker, /checkpoint missing/); assert.equal(f.posts.length, 0);
  assert.equal((await f.command(draft.approveCommand)).status, 'blocked');
});

test('missing or tampered durable template blocks resume without recreating or overwriting it', async t => {
  for (const operation of ['remove', 'tamper']) {
    const f = await fixture(t), draft = await f.prepare();
    const record = JSON.parse(await readFile(path.join(f.stateDir, `${draft.taskId}.json`), 'utf8'));
    const template = path.join(f.stateDir, 'lobster', 'templates', `${record.checkpoint.templateDigest}.lobster`);
    if (operation === 'remove') await rm(template); else await writeFile(template, 'tampered workflow');
    f.restart({ lobster: createNativeLobster({ stateDir: path.join(f.stateDir, 'lobster') }) });
    assert.equal((await f.command(draft.approveCommand)).status, 'blocked'); assert.equal(f.posts.length, 0);
    if (operation === 'remove') await assert.rejects(readFile(template), /ENOENT/);
    else assert.equal(await readFile(template, 'utf8'), 'tampered workflow');
  }
});

test('unknown provider outcome persists and cannot be retried after restart or repeated approval', async t => {
  let attempted = 0;
  const f = await fixture(t, { mail: { async send() { attempted++; throw Error('connection lost after dispatch'); } } });
  const draft = await f.prepare(); assert.equal((await f.command(draft.approveCommand)).status, 'unknown');
  f.restart(); assert.equal((await f.command(draft.approveCommand)).status, 'unknown');
  assert.equal((await f.command(`/partnership reconcile ${draft.taskId}`)).error, 'partnership_no_receipt'); assert.equal(attempted, 1);
});

test('concurrent runtime instances acquire one durable send claim', async t => {
  const f = await fixture(t), draft = await f.prepare(), first = f.runtime;
  const second = f.restart();
  const command = { ...source, args: draft.approveCommand.replace('/partnership ', ''), to: 'channel:CTEST001',
    isAuthorizedSender: true, messageThreadId: '1000.001', commandBody: draft.approveCommand };
  const results = await Promise.all([first.command(command), second.command(command)]);
  assert.equal(results.filter(result => result.details.status === 'accepted').length, 1);
  assert.equal(results.filter(result => result.details.error === 'partnership_locked').length, 1); assert.equal(f.posts.length, 1);
});

test('orphan locks and interrupted dispatch/resume states require explicit resolution', async t => {
  const f = await fixture(t), draft = await f.prepare();
  const recordPath = path.join(f.stateDir, `${draft.taskId}.json`), lockPath = `${recordPath}.lock`;
  await mkdir(lockPath);
  assert.equal((await f.command(draft.approveCommand)).error, 'partnership_locked');
  await rm(lockPath, { recursive: true });
  const record = JSON.parse(await readFile(recordPath, 'utf8'));
  for (const status of ['dispatching', 'resuming', 'pending_preview', 'preparing']) {
    await writeFile(recordPath, JSON.stringify({ ...record, status })); f.restart();
    assert.equal((await f.command(draft.approveCommand)).status, status);
    const observed = await f.command(`/partnership status ${draft.taskId}`);
    assert.equal(observed.status, status); assert.match(observed.blocker, /No automatic retry/);
  }
  assert.equal(f.posts.length, 0);
});

test('filesystem claim excludes a separate process', async t => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'partnership-lock-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const id = randomUUID(), module = new URL('../plugins/rein-partnership/store.mjs', import.meta.url).href;
  const program = `import {createPartnershipStore} from ${JSON.stringify(module)}; await createPartnershipStore(process.argv[1]).locked(process.argv[2],async()=>{process.stdout.write('locked\\n'); await new Promise(resolve=>process.stdin.once('data',resolve));});`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program, stateDir, id], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  await once(child.stdout, 'data');
  await assert.rejects(createPartnershipStore(stateDir).locked(id, async () => {}), /partnership_locked/);
  child.stdin.end('release'); await once(child, 'exit');
  await createPartnershipStore(stateDir).locked(id, async () => {});
});

test('failed exact-preview delivery leaves the workflow blocked without usable approval', async t => {
  const f = await fixture(t);
  const draft = await f.prepare({}, {}, { delivery: { async send() { throw Error('Slack reply failed'); } } });
  assert.equal(draft.status, 'blocked'); assert.equal(draft.approveCommand, undefined); assert.equal(f.posts.length, 0);
  assert.match(draft.blocker, /preview delivery/);
});

test('tool custody, sandbox, background provenance, and fixed recipient configuration are enforced', async t => {
  const f = await fixture(t);
  assert.equal(f.runtime.toolFactory.create({ agentId: 'main', sandboxed: true }), null);
  assert.equal(f.runtime.toolFactory.create({ agentId: 'community', sandboxed: false }), null);
  await assert.rejects(f.prepare({}, { trigger: 'cron' }), /current trusted Slack/);
  await assert.rejects(f.prepare({}, { inputProvenance: { kind: 'inter_session' } }), /current trusted Slack/);
  await assert.rejects(f.prepare({ to: 'real-partner@example.org' }), /material_invalid/);
  await assert.rejects(f.prepare({ approverId: 'UBOB0001' }), /material_invalid/);
  await assert.rejects(f.prepare({}, {}, { deliveryContext: { channel: 'slack', to: 'channel:COTHER01', accountId: 'default' } }), /delivery_scope/);
  await assert.rejects(f.prepare({}, {}, { assertInvocationCurrent() { throw Error('stale host invocation'); } }), /stale host/);
  await assert.rejects(f.runtime.toolFactory.create({ agentId: 'main', assertInvocationCurrent() {} }).execute('forged', args), /authority_unavailable/);
  assert.equal(f.posts.length, 0);
});

test('compact tool_call and dispatch_action envelopes get the same custody gate as the bare tool', async t => {
  // The compact dispatcher is `tool_call` through OpenClaw 2026.9 and `dispatch_action` from 2026.11.
  const f = await fixture(t);
  const ctx = { ...source, runId: randomUUID() };
  const hook = { ...ctx, toolCallId: randomUUID(), requester: { senderId: ctx.senderId, channel: ctx.channel, accountId: ctx.accountId } };
  for (const toolName of ['tool_call', 'dispatch_action']) {
    for (const id of ['rein_partnership', 'openclaw:core:rein_partnership'])
      assert.equal((await f.runtime.beforeToolCall({ toolName, params: { id, args } }, hook))?.block, true, `${toolName} ${id} before admission`);
  }
  await f.runtime.beforeAgentRun({}, ctx);
  for (const toolName of ['tool_call', 'dispatch_action']) {
    assert.equal(await f.runtime.beforeToolCall({ toolName, params: { id: 'rein_partnership', args } }, hook), undefined, toolName);
    assert.equal((await f.runtime.beforeToolCall({ toolName, params: { id: 'rein_partnership', args } }, { ...hook, sessionKey: 'other' }))?.block, true, toolName);
  }
  assert.equal(f.posts.length, 0);
});

test('disabled configuration is inert and runtime prerequisites fail closed', () => {
  assert.deepEqual(validatePartnershipConfig(), { enabled: false });
  const disabled = createPartnershipWorkflow({ config: { enabled: false }, stateDir: '/unused', authorize: async () => true });
  assert.equal(disabled.toolFactory.create({ agentId: 'main' }), null);
  assert.throws(() => validatePartnershipConfig({ ...base, from: 'Nori <noreply@example.org>' }), /config_invalid/);
  assert.throws(() => assertPartnershipRuntimeConfig(validatePartnershipConfig(base), {}), /runtime_invalid/);
  assert.doesNotThrow(() => assertPartnershipRuntimeConfig(validatePartnershipConfig(base), { plugins: { entries: { 'rein-partnership': { hooks: { allowConversationAccess: true } } } }, agents: { entries: { main: { sandbox: { mode: 'off' } } } } }));
});

test('native shell receives no ambient Slack or mail credentials', async t => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'partnership-env-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const templatePath = path.join(stateDir, 'env.lobster');
  await writeFile(templatePath, `name: env-probe\nsteps:\n  - id: inspect\n    command: >-\n      "$PARTNERSHIP_NODE" -e 'console.log(JSON.stringify({slack:process.env.PARTNERSHIP_TEST_SLACK_SECRET,mail:process.env.PARTNERSHIP_TEST_MAIL_SECRET}))'\n`);
  process.env.PARTNERSHIP_TEST_SLACK_SECRET = 'synthetic-slack-secret'; process.env.PARTNERSHIP_TEST_MAIL_SECRET = 'synthetic-mail-secret';
  t.after(() => { delete process.env.PARTNERSHIP_TEST_SLACK_SECRET; delete process.env.PARTNERSHIP_TEST_MAIL_SECRET; });
  const native = createNativeLobster({ stateDir: path.join(stateDir, 'checkpoints'), templatePath });
  const result = await native.prepare({ material: args, initiator: 'UALICE01', approver: 'UALICE01' });
  assert.equal(result.status, 'ok'); assert.deepEqual(result.output, [{}]);
});

test('native engine enforces the saved approver identity independently', async t => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'partnership-identity-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const native = createNativeLobster({ stateDir });
  const prepared = await native.prepare({ material: args, initiator: 'UALICE01', approver: 'UBOB0001' });
  const refused = await native.resume({ checkpoint: prepared.requiresApproval, approve: true, actor: 'UALICE01' });
  assert.equal(refused.ok, false);
  assert.equal((await native.resume({ checkpoint: prepared.requiresApproval, approve: true, actor: 'UBOB0001' })).status, 'ok');
  assert.ok((await readdir(stateDir)).length >= 0);
});


test('native Slack lowercase command identity retains exact approver and current membership checks', async t => {
  const seen = [];
  const f = await fixture(t), draft = await f.prepare();
  f.restart({ authorize: async ctx => { seen.push(ctx.senderId); return ctx.senderId === 'UALICE01'; } });
  for (const senderId of ['ubob0001', 'ualice01 ', 'slack:ualice01', 'ualıce01']) {
    assert.equal((await f.command(draft.approveCommand, { senderId })).status, 'unavailable');
    assert.equal(f.posts.length, 0);
  }
  assert.equal((await f.command(draft.approveCommand, { senderId: 'ualice01', isAuthorizedSender: false })).status, 'unavailable');
  const approved = await f.command(draft.approveCommand, { senderId: 'ualice01' });
  assert.equal(approved.receipt.accepted, true);
  assert.equal(f.posts.length, 1);
  assert.equal(seen.at(-1), 'UALICE01');
  await f.command(draft.approveCommand, { senderId: 'ualice01' });
  assert.equal(f.posts.length, 1);
});

async function buttonFixture(t, config) {
  const cards = [], updates = [], errors = [];
  const f = await fixture(t, { config, publishControls: async ({ details, nonce, source }) => {
    const messageId = `2000.${cards.length + 1}`;
    cards.push({ details, nonce, messageId, threadId: source.threadId, ...partnershipControls(details, nonce) }); return messageId;
  } });
  const click = async (card, action = 'approve', changes = {}) => f.runtime.interactive({ channel: 'slack', accountId: 'default',
    conversationId: 'CTEST001', senderId: 'UALICE01', threadId: card.threadId, auth: { isAuthorizedSender: true },
    interaction: { namespace: 'rein-partnership', kind: 'button', messageTs: card.messageId,
      payload: `${action}:${card.details.taskId}:${card.nonce}` },
    respond: { editMessage: async value => updates.push(value), reply: async value => errors.push(value) }, ...changes });
  return { ...f, cards, updates, errors, click };
}

for (const mode of ['commands', 'buttons']) {
  test(`read-only approval status at the expiry boundary across restart (${mode})`, async t => {
    const f = await (mode === 'buttons' ? buttonFixture(t) : fixture(t));
    const draft = await f.prepare();
    const { taskId } = draft;
    const ledger = path.join(f.stateDir, `${taskId}.json`);
    const original = await readFile(ledger);
    const cards = structuredClone(f.cards);
    const store = createPartnershipStore(f.stateDir);
    const write = t.mock.method(store, 'write');
    const resume = t.mock.method(f.lobster, 'resume');
    f.restart({ store });
    const query = { action: 'status', taskId };
    const command = `/partnership status ${taskId}`;
    f.advance(base.approvalTtlMs - 1);
    for (const offset of [-1, 0, 1]) {
      if (offset === 0) f.restart({ store });
      const tool = await f.invoke(query);
      const report = await f.report(command);
      assert.deepEqual(tool.details, report.details);
      assert.deepEqual(JSON.parse(tool.content[0].text), JSON.parse(JSON.stringify(report.details)));
      assert.match(report.text, /^Nori · Partnership test draft — /);
      assert.ok(report.text.includes(draft.material.text));
      if (offset < 0) {
        assert.deepEqual(tool.details, draft);
        if (mode === 'buttons') assert.match(report.text, /批准并发送测试邮件/);
        else assert.ok(report.text.includes(draft.approveCommand) && report.text.includes(draft.cancelCommand));
      } else {
        assert.equal(tool.details.status, 'expired');
        assert.match(report.text, /draft — expired/);
        assert.doesNotMatch(report.text, /Proposed action|批准并发送测试邮件|按钮|\/partnership (approve|cancel)/);
        for (const key of ['approveCommand', 'cancelCommand', 'proposedAction']) assert.ok(!(key in tool.details));
        for (const key of ['taskId', 'version', 'digest', 'checkpointId', 'material', 'approverId', 'expiresAt', 'approvalMode'])
          assert.deepEqual(tool.details[key], draft[key]);
      }
      f.advance(1);
    }
    assert.equal((await f.command(command, { messageThreadId: '1000.002' })).error, 'partnership_unavailable');
    await assert.rejects(f.invoke(query, {}, { deliveryContext: { channel: 'slack', accountId: 'default',
      to: 'channel:CTEST001', threadId: '1000.002' } }), /partnership_unavailable/);
    assert.equal(write.mock.callCount(), 0);
    assert.deepEqual(await readFile(ledger), original);
    assert.deepEqual(f.cards, cards);
    assert.equal(f.previews.length, 1);
    if (mode === 'buttons') {
      assert.deepEqual(f.updates, []);
      await f.click(f.cards[0]);
      assert.match(f.updates.at(-1).text, /已过期/);
    } else {
      assert.equal((await f.command(draft.approveCommand)).status, 'expired');
    }
    assert.equal(resume.mock.callCount(), 0);
    assert.deepEqual(f.posts, []);
    assert.deepEqual(f.gets, []);
  });
}

test('Slack buttons approve exact draft after restart, replace actions, reconcile delivery, and never resend', async t => {
  const f = await buttonFixture(t), draft = await f.prepare();
  assert.equal(draft.approvalMode, 'buttons'); assert.match(f.previews[0].text, /无需输入命令/);
  assert.ok(!f.previews[0].text.includes('/partnership approve'));
  const card = f.cards[0]; assert.deepEqual(card.blocks.at(-1).elements.map(b => b.text.text), ['批准并发送测试邮件', '取消']);
  f.restart();
  assert.equal((await f.click(card)).handled, true);
  assert.equal(f.errors.length, 0); assert.equal(f.posts.length, 1); assert.deepEqual(f.posts[0].material, draft.material);
  assert.deepEqual(f.updates.at(-1).blocks.at(-1).elements.map(b => b.text.text), ['刷新送达状态']);
  await f.click(card); assert.equal(f.posts.length, 1);
  await f.click(card, 'reconcile'); assert.equal(f.gets.length, 1); assert.match(f.updates.at(-1).text, /已确认送达/);
});

test('Slack button binding rejects wrong native authority, message, scope, namespace, user, and nonce', async t => {
  const f = await buttonFixture(t); await f.prepare(); const card = f.cards[0];
  for (const changes of [{ senderId: 'UBOB0001' }, { accountId: 'other' }, { conversationId: 'COTHER01' },
    { threadId: '1000.999' }, { threadId: undefined }, { channel: 'discord' }, { auth: { isAuthorizedSender: false } },
    { interaction: { namespace: 'rein-partnership', kind: 'button', messageTs: '9999.1', payload: `approve:${card.details.taskId}:${card.nonce}` } },
    { interaction: { namespace: 'other', kind: 'button', messageTs: card.messageId, payload: `approve:${card.details.taskId}:${card.nonce}` } },
    { interaction: { namespace: 'rein-partnership', kind: 'button', messageTs: card.messageId, payload: `approve:${card.details.taskId}:${randomUUID()}` } }]) {
    const before = f.errors.length; await f.click(card, 'approve', changes); assert.equal(f.errors.length, before + 1);
    assert.match(f.errors.at(-1).text, /^Nori 未能完成操作/);
    for (const value of [card.nonce, card.details.taskId, args.to, args.text]) assert.ok(!f.errors.at(-1).text.includes(value));
  }
  f.setMember(false); await f.click(card); assert.match(f.errors.at(-1).text, /未通过审批权限检查/);
  assert.equal(f.posts.length, 0); assert.equal(f.updates.length, 0);
});

test('Slack stale and cancelled cards cannot send, expiry updates card without active approval buttons', async t => {
  const f = await buttonFixture(t), old = await f.prepare();
  await f.prepare({ taskId: old.taskId, expectedVersion: old.version, text: 'New draft' });
  await f.click(f.cards[0]); assert.equal(f.posts.length, 0); assert.match(f.errors.at(-1).text, /此卡片不可用/);
  await f.click(f.cards[1], 'cancel'); await f.click(f.cards[1]); assert.equal(f.posts.length, 0);
  assert.match(f.updates.at(-1).text, /已取消/); assert.ok(!f.updates.at(-1).blocks.some(b => b.type === 'actions'));
  await f.prepare(); f.advance(60_000); await f.click(f.cards[2]); assert.match(f.updates.at(-1).text, /已过期/);
  assert.equal(f.posts.length, 0);
});

test('Slack publication failure and UI update failure never authorize a retry', async t => {
  const failed = await fixture(t, { publishControls: async () => { throw Error('transport'); } });
  const blocked = await failed.prepare(); assert.equal(blocked.status, 'blocked');
  assert.equal((await failed.command(`/partnership approve ${blocked.taskId} ${blocked.version} ${blocked.digest} ${blocked.checkpointId}`)).status, 'blocked');
  assert.equal(failed.posts.length, 0);
  const f = await buttonFixture(t); await f.prepare();
  await f.click(f.cards[0], 'approve', { respond: { editMessage: async () => { throw Error('transport'); }, reply: async value => f.errors.push(value) } });
  assert.equal(f.posts.length, 1); assert.match(f.errors.at(-1).text, /^Nori · 操作已记录，卡片更新失败。当前状态：邮件服务已接受；发送回执：receipt-1/);
  await f.click(f.cards[0]); assert.equal(f.posts.length, 1);
});

test('Slack control publisher uses native account/thread, custody hooks and an accepted message receipt', async () => {
  let sent, checks = 0;
  const publish = createSlackControlPublisher({ config: { channels: { slack: {} } }, runtime: { channel: { outbound: {
    loadAdapter: async channel => { assert.equal(channel, 'slack'); return { sendPayload: async ctx => {
      sent = ctx; ctx.assertDirectAdapterHandoff(); await ctx.onPlatformSendDispatch(); return { channel: 'slack', messageId: '2000.1' };
    } }; },
  } } } });
  assert.equal(await publish({ details: { status: 'awaiting_approval', taskId: randomUUID(), version: 1, material: args }, nonce: randomUUID(),
    source: { ...source, threadId: '1000.001' }, current: async () => checks++, assertInvocationCurrent: () => checks++ }), '2000.1');
  assert.equal(checks, 3); assert.equal(sent.threadId, '1000.001'); assert.equal(sent.to, 'channel:CTEST001');
  assert.equal(sent.accountId, 'default'); assert.equal(sent.payload.channelData.slack.blocks.at(-1).type, 'actions');
  assert.match(sent.text, /^Nori · 合作邮件测试 · 等待审批/);
  assert.equal(sent.text, sent.payload.text);
  assert.equal(sent.text, sent.payload.channelData.slack.blocks[0].text.text);
});

const syntheticConfig = { approverId: 'UALICE01', syntheticDraftThreadId: '1800000000.000123' };
const syntheticContext = {
  messageThreadId: syntheticConfig.syntheticDraftThreadId, senderId: 'ualice01',
  sessionKey: 'agent:main:slack:channel:ctest001:thread:1800000000.000123',
};
const testCommand = '/partnership prepare-test';

test('synthetic command is off by default and requires one recipient, a user and a pinned channel thread', async t => {
  for (const change of [{ approverId: undefined }, { approverId: 'BBOT0001' },
    { testRecipients: [args.to, 'second@example.invalid'] }, { syntheticDraftThreadId: '*' },
    { syntheticDraftThreadId: 1800000000 }, { channel: { ...base.channel, channelId: 'DTEST001' } }])
    assert.throws(() => validatePartnershipConfig({ ...base, ...syntheticConfig, ...change }), /config_invalid/);
  const off = await buttonFixture(t);
  assert.equal((await off.command(testCommand, syntheticContext)).status, 'unavailable');
  const noButtons = await fixture(t, { config: syntheticConfig });
  assert.equal((await noButtons.command(testCommand, syntheticContext)).status, 'unavailable');
  const f = await buttonFixture(t, syntheticConfig);
  for (const change of [{ messageThreadId: undefined }, { messageThreadId: '1800000000.000124' },
    { sessionKey: source.sessionKey }, { sessionKey: syntheticContext.sessionKey + '1' },
    { channelId: 'discord' }, { threadParentId: 'COTHER01' },
    { senderId: 'UBOB0001' }, { senderId: undefined }, { gatewayClientScopes: ['operator.admin'] },
    { isAuthorizedSender: false }, { channel: 'discord' }, { agentId: 'other' },
    { accountId: 'other' }, { to: 'channel:COTHER01' }])
    assert.equal((await f.command(testCommand, { ...syntheticContext, ...change })).status, 'unavailable');
  const invalid = await f.report(testCommand + ' other@example.invalid', syntheticContext);
  assert.deepEqual(invalid.details, { status: 'unavailable', error: 'partnership_command_invalid' });
  assert.match(invalid.text, /^Nori .*command/);
  assert.doesNotMatch(invalid.text, /other@example|partnership_/);
  f.setMember(false);
  const denied = await f.report(testCommand, syntheticContext);
  assert.deepEqual(denied.details, { status: 'unavailable', error: 'partnership_authority_unavailable' });
  assert.match(denied.text, /^Nori .*permission.*thread/);
  assert.doesNotMatch(denied.text, /partnership_|UALICE01|@example/);
  for (const run of [off, noButtons, f]) assert.deepEqual(await readdir(run.stateDir), []);
  assert.equal(f.cards.length, 0);
});

test('synthetic command posts the exact fixed draft once across concurrent requests and restart, cancel is button-only', async t => {
  const f = await buttonFixture(t, syntheticConfig);
  const responses = await Promise.all([f.report(testCommand, syntheticContext), f.report(testCommand, syntheticContext)]);
  assert.equal(responses.filter(r => r.suppressReply).length, 1);
  assert.equal(f.cards.length, 1);
  const card = f.cards[0], draft = card.details;
  assert.equal(card.threadId, syntheticContext.messageThreadId);
  assert.match(card.text, /^Nori · 合作邮件测试 · 等待审批/);
  assert.equal(card.text, card.blocks[0].text.text);
  assert.equal(draft.material.subject, 'Nori email approval test');
  assert.equal(draft.material.text, 'This is a synthetic test of the Slack email approval buttons. No reply or action is needed.' + unsubscribeFooter);
  assert.deepEqual(card.blocks.at(-1).elements.map(b => [b.action_id, b.value]), ['approve', 'cancel'].map(action =>
    [`openclaw:callback_button:${action}`, `rein-partnership:${action}:${draft.taskId}:${card.nonce}`]));
  assert.equal(draft.status, 'awaiting_approval');
  assert.equal(draft.material.to, args.to);
  for (const value of [base.from, args.to, draft.material.subject, draft.material.text, draft.approverId])
    assert.ok(card.blocks[0].text.text.includes(value));
  assert.match(draft.material.text, /synthetic test/);
  assert.ok(draft.material.text.endsWith(unsubscribeFooter));
  assert.equal(draft.approveCommand, undefined);
  assert.deepEqual(f.posts, []);
  f.restart();
  const tail = [draft.taskId, draft.version, draft.digest, draft.checkpointId].join(' ');
  for (const action of ['approve', 'cancel'])
    assert.equal((await f.command('/partnership ' + action + ' ' + tail, syntheticContext)).error, 'partnership_unavailable');
  await assert.rejects(f.prepare({ taskId: draft.taskId, expectedVersion: 1 }, { sessionKey: syntheticContext.sessionKey },
    { deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:CTEST001', threadId: card.threadId } }), /supersession_unavailable/);
  await f.click(card, 'cancel');
  assert.match(f.updates.at(-1).text, /^Nori · 合作邮件测试 · 已取消/);
  await f.click(card);
  assert.deepEqual(f.posts, []);
  assert.equal((await f.command(testCommand, syntheticContext)).error, 'partnership_task_conflict');
  assert.equal(f.cards.length, 1);
  const saved = await createPartnershipStore(f.stateDir).read(draft.taskId);
  assert.equal(saved.decision.action, 'cancel');
  assert.equal(saved.intent, undefined);
  assert.equal(saved.receipt, undefined);
});

test('synthetic approval and refresh recheck scope, preserve the receipt and never resend', async t => {
  const f = await buttonFixture(t, syntheticConfig);
  const draft = await f.command(testCommand, syntheticContext);
  const card = f.cards[0];
  for (const overrides of [{ syntheticDraftThreadId: undefined }, { approverId: undefined },
    { testRecipients: [args.to, 'new@example.invalid'] }]) {
    f.restart({ config: { ...f.config, ...overrides } });
    await f.click(card);
    assert.equal(f.posts.length, 0);
  }
  f.restart();
  f.setMember(false); await f.click(card); f.setMember(true);
  await f.click(card, 'approve', { threadId: '1800000000.000124' });
  assert.equal(f.posts.length, 0);
  await f.click(card);
  assert.match(f.updates.at(-1).text, /^Nori · 合作邮件测试 · 邮件服务已接受/);
  assert.match(f.updates.at(-1).blocks[1].text.text, /receipt-1.*尚未确认送达/s);
  assert.deepEqual(f.posts[0].material, draft.material);
  f.restart({ mail: { send: f.mail.send, async retrieve(id) {
    f.gets.push(id);
    const { from, to, subject, text } = f.posts[0].material;
    return { id, from, to: [to], subject, text, last_event: 'delivered' };
  } } });
  assert.equal((await f.command('/partnership reconcile ' + draft.taskId, syntheticContext)).status, 'unavailable');
  await f.click(card);
  await f.click(card, 'reconcile');
  assert.match(f.updates.at(-1).text, /^Nori · 合作邮件测试 · 已确认送达/);
  assert.match(f.updates.at(-1).blocks[1].text.text, /receipt-1.*不代表收件人已阅读/s);
  assert.deepEqual(f.gets, ['receipt-1']);
  assert.equal(f.posts.length, 1);
});

test('missing synthetic card receipt blocks preparation without replaying the card', async t => {
  let attempts = 0;
  const f = await fixture(t, { config: syntheticConfig, publishControls: async () => { attempts++; } });
  const blocked = await f.report(testCommand, syntheticContext);
  assert.equal(blocked.details.status, 'blocked');
  assert.match(blocked.text, /^Nori .*已阻止发送/);
  f.restart();
  const duplicate = await f.report(testCommand, syntheticContext);
  assert.deepEqual(duplicate.details, { status: 'unavailable', error: 'partnership_task_conflict' });
  assert.match(duplicate.text, /^Nori .*saved status/);
  assert.equal(attempts, 1);
  assert.deepEqual(f.posts, []);
});

test('synthetic draft interrupted after checkpoint cannot publish or restart', async t => {
  const f = await buttonFixture(t, syntheticConfig);
  const original = f.lobster.prepare.bind(f.lobster);
  const prepare = t.mock.method(f.lobster, 'prepare', async input => {
    const envelope = await original(input);
    f.setMember(false);
    return envelope;
  });
  assert.equal((await f.command(testCommand, syntheticContext)).error, 'partnership_authority_unavailable');
  f.setMember(true);
  f.restart();
  assert.equal((await f.command(testCommand, syntheticContext)).error, 'partnership_task_conflict');
  assert.equal(prepare.mock.callCount(), 1);
  assert.deepEqual(f.cards, []);
  assert.deepEqual(f.posts, []);
});

const adminContext = { ...syntheticContext, messageThreadId: '1800000000.000124',
  sessionKey: 'agent:main:slack:channel:ctest001:thread:1800000000.000124' };
const adminConfig = { approverId: source.senderId, syntheticAdminDraftThreadId: adminContext.messageThreadId };
function adminHost(config) {
  return { commands: { ownerAllowFrom: ['slack:' + source.senderId] },
    agents: { entries: { [config.channel.agentId]: { sandbox: { mode: 'off' } } } },
    plugins: { entries: { 'rein-partnership': { enabled: true, hooks: { allowConversationAccess: true }, config: structuredClone(config) } } } };
}

test('administrator pin requires a distinct thread, live owner, exact approver and current channel', async t => {
  for (const change of [{ approverId: undefined }, { syntheticAdminDraftThreadId: '*' },
    { syntheticDraftThreadId: adminConfig.syntheticAdminDraftThreadId }])
    assert.throws(() => validatePartnershipConfig({ ...base, ...adminConfig, ...change }), /config_invalid/);
  const f = await buttonFixture(t, adminConfig);
  assert.equal((await f.command(testCommand, adminContext)).status, 'unavailable');
  const host = adminHost(f.config);
  f.restart({ liveConfig: () => host });
  for (const ctx of [syntheticContext, { ...adminContext, senderId: 'UBOB0001' }, { ...adminContext, isAuthorizedSender: false }])
    assert.equal((await f.command(testCommand, ctx)).status, 'unavailable');
  assert.equal((await f.command(testCommand + ' other@example.invalid', adminContext)).status, 'unavailable');
  host.commands.ownerAllowFrom = ['*'];
  assert.equal((await f.command(testCommand, adminContext)).status, 'unavailable');
  host.commands.ownerAllowFrom = ['slack:' + source.senderId];
  host.plugins.entries['rein-partnership'].config.channel.accountId = 'other';
  assert.equal((await f.command(testCommand, adminContext)).status, 'unavailable');
  assert.deepEqual(await readdir(f.stateDir), []);
  assert.deepEqual(f.cards, []);
});

test('administrator thread does not change tool or existing draft recipients, including during rollback', async t => {
  const f = await buttonFixture(t, syntheticConfig);
  const existing = await f.prepare();
  const pinned = validatePartnershipConfig({ ...f.config, ...adminConfig });
  const host = adminHost(pinned);
  const runtime = f.restart({ config: pinned, liveConfig: () => host });
  assert.deepEqual(runtime.toolFactory.create({ ...source, sandboxed: false }).parameters.properties.to.enum, [args.to]);
  await assert.rejects(f.prepare({ to: adminTestMailbox }), /material_invalid/);
  await assert.rejects(f.prepare({ to: adminTestMailbox }, { sessionKey: adminContext.sessionKey },
    { deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:CTEST001', threadId: adminContext.messageThreadId } }), /material_invalid/);
  assert.equal((await f.command(testCommand, syntheticContext)).material.to, args.to);
  const admin = await f.command(testCommand, adminContext);
  assert.ok(admin.material.to === adminTestMailbox);
  const adminCard = f.cards[2];
  await f.click(f.cards[0]);
  assert.deepEqual(f.posts.map(p => p.material), [existing.material]);
  delete host.plugins.entries['rein-partnership'].config.syntheticAdminDraftThreadId;
  await f.click(adminCard);
  f.restart({ config: { ...f.config, syntheticDraftThreadId: adminCard.threadId, testRecipients: [adminTestMailbox] },
    liveConfig: () => host });
  await f.click(adminCard);
  assert.equal((await createPartnershipStore(f.stateDir).read(admin.taskId)).status, 'awaiting_approval');
  f.restart();
  await f.click(f.cards[1]);
  assert.deepEqual(f.posts.map(p => p.material.to), [args.to, args.to]);
  assert.deepEqual(f.config.testRecipients, [args.to]);
});

test('two fresh administrator threads restore independently after cancellation and single-send refresh', async t => {
  const f = await buttonFixture(t, { approverId: source.senderId, testRecipients: [args.to, 'second@example.invalid'] });
  const saved = structuredClone(f.config);
  const pin = context => {
    const config = validatePartnershipConfig({ ...saved, syntheticAdminDraftThreadId: context.messageThreadId });
    const host = adminHost(config);
    f.restart({ config, liveConfig: () => host, mail: { send: f.mail.send, async retrieve(id) {
      f.gets.push(id);
      const { from, to, subject, text } = f.posts[0].material;
      return { id, from, to: [to], subject, text, last_event: 'delivered' };
    } } });
    return host;
  };
  pin(syntheticContext);
  const first = await f.command(testCommand, syntheticContext);
  await f.click(f.cards[0], 'cancel');
  assert.equal((await createPartnershipStore(f.stateDir).read(first.taskId)).status, 'cancelled');
  f.restart();
  assert.equal((await f.command(testCommand, syntheticContext)).status, 'unavailable');
  assert.deepEqual(f.posts, []);
  pin(adminContext);
  const second = await f.command(testCommand, adminContext);
  assert.ok(first.material.to === adminTestMailbox && second.material.to === adminTestMailbox);
  const card = f.cards[1];
  await f.click(card, 'approve', { senderId: 'UBOB0001' });
  await f.click(card, 'approve', { threadId: syntheticContext.messageThreadId });
  assert.deepEqual(f.posts, []);
  await f.click(card);
  pin(adminContext);
  await f.click(card);
  await f.click(card, 'reconcile');
  assert.match(f.updates.at(-1).text, /已确认送达/);
  f.restart();
  await f.click(card, 'reconcile');
  assert.equal((await f.command(testCommand, adminContext)).status, 'unavailable');
  assert.deepEqual(f.gets, ['receipt-1']);
  assert.equal(f.posts.length, 1);
  assert.ok(f.posts[0].material.to === adminTestMailbox);
  assert.deepEqual(f.config, saved);
});

test('revoking owner or runtime permission blocks an existing administrator card', async t => {
  const f = await buttonFixture(t, adminConfig);
  const host = adminHost(f.config);
  f.restart({ liveConfig: () => host });
  const draft = await f.command(testCommand, adminContext);
  host.commands.ownerAllowFrom = [];
  await f.click(f.cards[0]);
  host.commands.ownerAllowFrom = ['slack:' + source.senderId];
  host.plugins.entries['rein-partnership'].hooks.allowConversationAccess = false;
  await f.click(f.cards[0], 'cancel');
  assert.equal((await createPartnershipStore(f.stateDir).read(draft.taskId)).status, 'awaiting_approval');
  assert.deepEqual(f.posts, []);
});

test('removing the administrator pin during checkpoint resume prevents dispatch', async t => {
  const f = await buttonFixture(t, adminConfig);
  const host = adminHost(f.config);
  f.restart({ liveConfig: () => host, lobster: { ...f.lobster, async resume(input) {
    const resumed = await f.lobster.resume(input);
    delete host.plugins.entries['rein-partnership'].config.syntheticAdminDraftThreadId;
    return resumed;
  } } });
  const draft = await f.command(testCommand, adminContext);
  await f.click(f.cards[0]);
  assert.equal((await createPartnershipStore(f.stateDir).read(draft.taskId)).status, 'blocked');
  assert.deepEqual(f.posts, []);
});
