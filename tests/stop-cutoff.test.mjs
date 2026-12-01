import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStopCutoff, STOP_CUTOFF_NOTICE, STOP_CUTOFF_PRIORITY, STOP_SEEN_PRIORITY, STOP_CUTOFF_IDLE_MS } from '../plugins/rein-acp/stop-cutoff.mjs';
import { validateAcpConfig, validateStopCutoff, STOP_CUTOFF_DEFAULTS } from '../plugins/rein-acp/runtime.mjs';

// #330 item 2: human turns queued before "@Nori stop" are cancelled by rein-acp itself. Shapes follow the
// OpenClaw 2026.11.13 gateway (verify-slack-task-loop probe, December 1, 2026): before_agent_run history excludes
// the current turn, and a stored user turn carries its Slack message ID in __openclaw.transport.messageId.
const base = { enabled: true, taskLoop: true, channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1',
  botTokenEnvVar: 'SLACK_TOKEN' }, harnessAgentId: 'codex', cwd: '/tmp/stop-cutoff' };
const sessionKey = 'agent:main:slack:channel:cfixture1:thread:1000.001';
const members = new Set(['UALICE01', 'UBOB0001', 'UCAROL01']);
const stopWords = new Set(['stop', 'abort', '停止']);

function harness({ options, authorize = async source => members.has(source.senderId) && source.chatId === 'CFIXTURE1', running = true } = {}) {
  let now = 1_000_000, active = running;
  const logs = [];
  const config = validateAcpConfig({ ...base, ...(options ? { stopCutoff: options } : {}) });
  const cutoff = createStopCutoff({ config, options: config.stopCutoff, authorize, isAbortRequestText: text => stopWords.has(text.toLowerCase()),
    hasActiveRun: () => active, hasControlCommand: text => /^\/\w+/.test(text ?? ''), clock: () => now, timeoutMs: 20,
    logger: { info: line => logs.push(line) } });
  const stored = [];
  const h = {
    cutoff, logs, stored, setRunning(value) { active = value; }, advance(ms) { now += ms; },
    dispatched(senderId, sid, extra = {}) {
      cutoff.reachedDispatch({ sessionKey, ctx: { Provider: 'slack', Surface: 'slack', AccountId: 'default', NativeChannelId: 'CFIXTURE1', SenderId: senderId,
        MessageSid: sid, InboundEventKind: 'user_request', CommandBody: 'change the research', ...extra } });
      now += 10;
    },
    stop(senderId, sid, { content = '<@UNORI001> stop', accountId = 'default', isGroup = true } = {}) {
      const result = cutoff.beforeDispatch({ content, isGroup, channel: 'slack', sessionKey, senderId, messageId: sid },
        { channelId: 'slack', accountId, sessionKey, senderId, messageId: sid });
      now += 10;
      return result;
    },
    /** A turn starts; `ran` lists message IDs already stored in history. */
    async turn(runId, senderId, { ran = stored, collected = false } = {}) {
      const ctx = { runId, sessionKey, agentId: 'main', trigger: 'user', ...(collected ? {} : { senderId }) };
      const messages = ran.map(id => ({ role: 'user', content: 'x', __openclaw: { transport: { channel: 'slack', messageId: id } } }));
      const cancelled = await cutoff.beforeAgentRun({ prompt: 'p', messages }, ctx);
      cutoff.runStarted(ctx);
      now += 10;
      return cancelled;
    },
    end(runId) { cutoff.runEnded({ runId, sessionKey }); now += 10; },
  };
  return h;
}

test('#330 stop cutoff options: the owner\'s defaults, both values of each, unknown values and keys rejected (fail closed)', () => {
  // Owner decision (#330 Q2, Q3): requester scope and a one-line notice.
  assert.deepEqual(STOP_CUTOFF_DEFAULTS, { scope: 'requester', cancelledTurn: 'notice' });
  assert.deepEqual(validateAcpConfig(base).stopCutoff, { scope: 'requester', cancelledTurn: 'notice' });
  for (const scope of ['requester', 'session']) for (const cancelledTurn of ['notice', 'silent'])
    assert.deepEqual(validateAcpConfig({ ...base, stopCutoff: { scope, cancelledTurn } }).stopCutoff, { scope, cancelledTurn });
  assert.deepEqual(validateStopCutoff({ scope: 'session' }), { scope: 'session', cancelledTurn: 'notice' });
  assert.deepEqual(validateStopCutoff({ cancelledTurn: 'silent' }), { scope: 'requester', cancelledTurn: 'silent' });
  // The earlier "sender" value is gone, with no alias.
  for (const bad of [{ scope: 'sender' }, { scope: 'thread' }, { scope: 'SESSION' }, { cancelledTurn: 'drop' }, { cancelledTurn: '' }, { scope: null },
    { enabled: true }, null, [], 'session', 1])
    assert.throws(() => validateAcpConfig({ ...base, stopCutoff: bad }), /rein_stop_cutoff_invalid/, JSON.stringify(bad));
  // The cutoff belongs to the task loop; the Director has no queued task turns to cancel.
  assert.throws(() => validateAcpConfig({ ...base, taskLoop: undefined, stopCutoff: {} }), /rein_stop_cutoff_requires_task_loop/);
  assert.equal(validateAcpConfig({ ...base, taskLoop: undefined }).stopCutoff, undefined);
  // The plugin schema offers the same two options with the same defaults.
  const schema = JSON.parse(readFileSync(new URL('../plugins/rein-acp/openclaw.plugin.json', import.meta.url), 'utf8')).configSchema.properties.stopCutoff;
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual([schema.properties.scope.enum, schema.properties.scope.default], [['requester', 'session'], 'requester']);
  assert.deepEqual([schema.properties.cancelledTurn.enum, schema.properties.cancelledTurn.default], [['notice', 'silent'], 'notice']);
});

test('#330 scope "session" + "notice": every member\'s turn queued before the stop is cancelled; later messages run', async () => {
  const h = harness({ options: { scope: 'session' } });
  h.dispatched('UALICE01', '1000.010'); assert.equal(await h.turn('run-a', 'UALICE01', { ran: [] }), false);
  h.stored.push('1000.010');
  // While Alice's run is active, Bob and Alice queue follow-ups; Carol stops the thread.
  h.dispatched('UBOB0001', '1000.020'); h.dispatched('UALICE01', '1000.030');
  assert.equal(h.stop('UCAROL01', '1000.040'), undefined, 'the observer never claims');
  // Bob sends again after the stop.
  h.dispatched('UBOB0001', '1000.050');
  h.end('run-a');
  assert.equal(await h.turn('run-b', 'UBOB0001'), true);
  assert.equal(await h.turn('run-c', 'UALICE01'), true);
  assert.equal(await h.turn('run-d', 'UBOB0001'), false, 'Bob\'s message after the stop runs normally');
  // The cancelled turn: no tools, one fixed line.
  const built = h.cutoff.beforePromptBuild({ runId: 'run-b' });
  assert.deepEqual(built.toolsAllow, []);
  assert.ok(built.prependContext.includes(STOP_CUTOFF_NOTICE) && /Do not call any tool/.test(built.prependContext), built.prependContext);
  assert.equal(h.cutoff.beforePromptBuild({ runId: 'run-d' }), undefined);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-b' }).block, true);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-d' }), undefined);
  // Where the host passes the run ID, the reply is exactly the notice, once.
  assert.deepEqual(h.cutoff.replyPayloadSending({ runId: 'run-b', kind: 'final', payload: { text: 'Sure, changing it now' } }), { payload: { text: STOP_CUTOFF_NOTICE } });
  assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-b', kind: 'final', payload: { text: 'more' } }).cancel, true);
  assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-d', kind: 'final', payload: { text: 'ok' } }), undefined);
  assert.ok(h.logs.some(line => line.includes('"phase":"cancelled"') && line.includes('run-b')));
});

test('#330 owner decision: the default "requester" scope cancels only the stopper\'s queued turns; "session" cancels both', async () => {
  assert.equal(STOP_CUTOFF_NOTICE, '已被 stop 取消，如仍需要请重发');
  for (const scope of [undefined, 'requester', 'session']) {
    const h = harness(scope ? { options: { scope } } : {});
    h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
    // While Carol's run is active, B (Bob) and A (Alice) queue follow-ups; then A sends stop.
    h.dispatched('UBOB0001', '1000.020'); h.dispatched('UALICE01', '1000.030');
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    const bob = await h.turn('run-b', 'UBOB0001'), alice = await h.turn('run-a', 'UALICE01');
    if (scope === 'session') {
      // (c) Session-wide, like native fast abort: both are cancelled.
      assert.deepEqual([bob, alice], [true, true]);
      continue;
    }
    // (a) B's queued turn from before the stop runs normally, with tools.
    assert.equal(bob, false, `${scope ?? 'default'}: B runs`);
    assert.equal(h.cutoff.beforePromptBuild({ runId: 'run-b' }), undefined);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-b' }), undefined);
    assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-b', kind: 'final', payload: { text: 'done' } }), undefined);
    // (b) A's own queued turn from before the stop is cancelled and gets the one-line notice.
    assert.equal(alice, true, `${scope ?? 'default'}: A is cancelled`);
    const built = h.cutoff.beforePromptBuild({ runId: 'run-a' });
    assert.deepEqual(built.toolsAllow, []);
    assert.ok(built.prependContext.endsWith('Reply with exactly this one line and nothing else: "已被 stop 取消，如仍需要请重发"'), built.prependContext);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-a' }).block, true);
    assert.deepEqual(h.cutoff.replyPayloadSending({ runId: 'run-a', kind: 'final', payload: { text: 'Changing it now' } }),
      { payload: { text: '已被 stop 取消，如仍需要请重发' } });
  }
});

test('#330 "silent": a cancelled turn gets no tools and its reply is dropped', async () => {
  const h = harness({ options: { cancelledTurn: 'silent' } });
  h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] }); h.stored.push('1000.010');
  h.dispatched('UBOB0001', '1000.020'); h.stop('UBOB0001', '1000.030'); h.end('run-a');
  assert.equal(await h.turn('run-b', 'UBOB0001'), true);
  const built = h.cutoff.beforePromptBuild({ runId: 'run-b' });
  assert.deepEqual(built.toolsAllow, []);
  assert.match(built.prependContext, /Reply with exactly NO_REPLY\.$/);
  assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-b', kind: 'final', payload: { text: 'anything' } }).cancel, true);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-b' }).block, true);
});

test('#330 a message already stored (steered into the stopped run, or already run) is not a queued candidate', async () => {
  const h = harness({ options: { scope: 'session' } });
  h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] });
  // Bob's message was steered into Alice's run: 11.13 stored it in that run, so it is in history.
  h.dispatched('UBOB0001', '1000.020'); h.stored.push('1000.010', '1000.020');
  h.stop('UCAROL01', '1000.030'); h.end('run-a');
  h.dispatched('UBOB0001', '1000.040');
  assert.equal(await h.turn('run-b', 'UBOB0001'), false, 'Bob\'s new message is not mistaken for the steered one');
});

test('#330 a collected turn without a sender is cancelled when it may carry an in-scope pre-stop message (fail closed)', async () => {
  const h = harness();
  h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] }); h.stored.push('1000.010');
  h.dispatched('UBOB0001', '1000.020'); h.dispatched('UALICE01', '1000.030');
  h.stop('UALICE01', '1000.040'); h.end('run-a');
  // Alice stopped, and her own queued message may be inside it.
  assert.equal(await h.turn('run-b', undefined, { collected: true }), true);
  // Both records were drained into it; nothing is left to match a later turn.
  h.dispatched('UBOB0001', '1000.050');
  assert.equal(await h.turn('run-c', 'UBOB0001'), false);
});

test('#330 no cutoff without a claimed stop, an active run, a group Slack message or a stop word', async () => {
  for (const [label, act] of [
    ['not claimed: the stop reached reply_dispatch', h => { h.stop('UCAROL01', '1000.040');
      h.cutoff.stopReachedDispatch({ sessionKey, ctx: { MessageSid: '1000.040' } }); }],
    ['nothing running', h => { h.setRunning(false); h.stop('UCAROL01', '1000.040'); }],
    ['not a stop word', h => h.stop('UCAROL01', '1000.040', { content: 'stop the research and summarize' })],
    ['a DM', h => h.stop('UCAROL01', '1000.040', { isGroup: false })],
    ['another account', h => h.stop('UCAROL01', '1000.040', { accountId: 'other' })],
  ]) {
    const h = harness({ options: { scope: 'session' } });
    h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] }); h.stored.push('1000.010');
    h.dispatched('UBOB0001', '1000.020');
    act(h);
    h.end('run-a');
    assert.equal(await h.turn('run-b', 'UBOB0001'), false, label);
  }
  // A stop in a session with no recorded human message has nothing to cancel.
  const empty = harness();
  empty.stop('UCAROL01', '1000.040');
  assert.equal(empty.cutoff.cutoffFor(sessionKey), undefined);
});

test('#330 the stopper must be a current member: refusal, error or timeout means no cutoff', async () => {
  for (const authorize of [async () => false, async () => { throw Error('slack down'); }, () => new Promise(() => {})]) {
    const h = harness({ authorize, options: { scope: 'session' } });
    h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] }); h.stored.push('1000.010');
    h.dispatched('UBOB0001', '1000.020'); h.stop('UCAROL01', '1000.030'); h.end('run-a');
    assert.equal(await h.turn('run-b', 'UBOB0001'), false);
    assert.equal(h.cutoff.cutoffFor(sessionKey), undefined);
  }
  // A non-native stopper ID never passes.
  const h = harness({ options: { scope: 'session' } });
  h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] }); h.stored.push('1000.010');
  h.dispatched('UBOB0001', '1000.020'); h.stop('carol', '1000.030'); h.end('run-a');
  assert.equal(await h.turn('run-b', 'UBOB0001'), false);
});

test('#330 the cutoff ends once the session has been idle, so a lost record cannot cancel a later turn', async () => {
  const h = harness({ options: { scope: 'session' } });
  h.dispatched('UALICE01', '1000.010'); await h.turn('run-a', 'UALICE01', { ran: [] }); h.stored.push('1000.010');
  h.dispatched('UBOB0001', '1000.020'); h.stop('UCAROL01', '1000.030'); h.end('run-a');
  h.advance(STOP_CUTOFF_IDLE_MS);
  h.dispatched('UBOB0001', '1000.040');
  assert.equal(await h.turn('run-b', 'UBOB0001'), false);
  assert.equal(h.cutoff.cutoffFor(sessionKey), undefined);
});

test('#330 index.ts wires the stop cutoff ahead of rein-run-stop, before admission, with one reply hook', () => {
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  const runStop = readFileSync(new URL('../plugins/rein-run-stop/index.ts', import.meta.url), 'utf8');
  assert.equal(Number(/api\.on\('before_dispatch', stop\.beforeDispatch, \{ priority: (\d+) \}\)/.exec(runStop)[1]), 1000);
  assert.equal(STOP_CUTOFF_PRIORITY, 1001);
  assert.equal(STOP_SEEN_PRIORITY, 10_000);
  for (const pattern of [
    /api\.on\('before_dispatch', \(event, ctx\) => \{ stopCutoff\.beforeDispatch\(event, ctx\); \}, \{ priority: STOP_CUTOFF_PRIORITY \}\)/,
    /api\.on\('reply_dispatch', event => \{ stopCutoff\.stopReachedDispatch\(event\); \}, \{ priority: STOP_SEEN_PRIORITY \}\)/,
    /stopCutoff\.reachedDispatch\(event\); \}, \{ priority: -1001, eligibleDispatchKinds: \['agent'\] \}\)/,
    /await stopCutoff\.beforeAgentRun\(event, ctx\);\n\s+const admitted = await runtime\.beforeAgentRun\(event, ctx\);/,
    /const stopped = stopCutoff\.beforeToolCall\(ctx\);\n\s+if \(stopped\) return stopped;/,
    /isAbortRequestText: text => isAbortRequestText\(text\)/, /stopCutoff\.runEnded\(ctx\); \}\);/])
    assert.match(source, pattern);
  assert.equal([...source.matchAll(/api\.on\('reply_payload_sending'/g)].length, 1);
  // No state is shared with rein-run-stop: rein-acp never imports from it.
  assert.doesNotMatch(source, /from '[^']*rein-run-stop/);
});
