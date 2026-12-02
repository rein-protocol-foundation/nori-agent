import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStopCutoff, STOP_CUTOFF_NOTICE, STOP_CUTOFF_PRIORITY, STOP_SEEN_PRIORITY, STOP_CUTOFF_IDLE_MS, STOP_CUTOFF_MAX_MS,
  STOP_CUTOFF_REPLY_GRACE_MS, STOP_CUTOFF_REPLY_MAX_MS, STOP_CUTOFF_PENDING_MS, COLLECTED_PROMPT_TITLE, STOP_CUTOFF_RECOVERY_MS } from '../plugins/rein-acp/stop-cutoff.mjs';
import { validateAcpConfig, validateStopCutoff, STOP_CUTOFF_DEFAULTS } from '../plugins/rein-acp/runtime.mjs';

// #330 item 2: human turns queued before "@Nori stop" are cancelled by rein-acp itself. Shapes follow the
// OpenClaw 2026.11.13 gateway (verify-slack-task-loop probe, December 1, 2026): turn history excludes the
// current turn, and a stored user turn carries its Slack message ID in __openclaw.transport.messageId.
// Hooks are called in the host's order: before_prompt_build first (attempt-prompt-phase.ts), then
// before_agent_run, then tools and the reply.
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
  const stored = [], builds = new Map(), senders = new Map();
  const h = {
    cutoff, logs, stored, builds, setRunning(value) { active = value; }, advance(ms) { now += ms; },
    dispatched(senderId, sid, extra = {}) {
      senders.set(sid, senderId);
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
    /**
     * A turn in the host's order. `ran` lists message IDs already stored in history; `promptBuild: false`
     * skips before_prompt_build (the before_agent_run fallback). Returns whether the turn was cancelled.
     */
    async turn(runId, senderId, { ran = stored, collected = false, promptBuild = true, trigger = 'user', prompt = 'p', written, start = true, provenance } = {}) {
      const ctx = { runId, sessionKey, agentId: 'main', trigger, ...(collected ? {} : { senderId }), ...(provenance ? { inputProvenance: provenance } : {}) };
      // Stored direct turns carry their Slack ID and sender (11.13 __openclaw.transport.messageId / senderId).
      const event = { prompt, messages: ran.map(id => ({ role: 'user', content: 'x',
        __openclaw: { senderId: senders.get(id), transport: { channel: 'slack', messageId: id } } })) };
      // 11.13 writes the turn's user message (before_message_write) just before its prompt build.
      if (written !== undefined) cutoff.messageWritten({ message: { role: 'user', __openclaw: { transport: written ? { messageId: written } : undefined } } },
        { agentId: 'main', sessionKey });
      if (promptBuild) builds.set(runId, await cutoff.beforePromptBuild(event, ctx));
      const cancelled = await cutoff.beforeAgentRun(event, ctx);
      if (start) cutoff.runStarted(ctx);
      now += 10;
      return cancelled;
    },
    end(runId) { cutoff.runEnded({ runId, sessionKey }); now += 10; },
    /** Alice's run is active with her message stored; Bob and Alice queue follow-ups. */
    async busy() {
      h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); stored.push('1000.010');
      h.dispatched('UBOB0001', '1000.020'); h.dispatched('UALICE01', '1000.030');
    },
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

test('#330 the verdict is made in before_prompt_build, which 11.13 runs first; retries and the fallback reuse it', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  const ctx = { runId: 'run-a', sessionKey, agentId: 'main', trigger: 'user', senderId: 'UALICE01' };
  const event = { prompt: 'p', messages: [{ role: 'user', __openclaw: { transport: { messageId: '1000.010' } } }] };
  // before_prompt_build: no tools, only the cancellation prompt, before the model sees anything.
  const built = await h.cutoff.beforePromptBuild(event, ctx);
  assert.deepEqual(built.toolsAllow, []);
  assert.ok(built.prependContext.endsWith('Reply with exactly this one line and nothing else: "已被 stop 取消，如仍需要请重发"'));
  // An attempt retry rebuilds the prompt: same verdict, and Alice's record is not consumed twice.
  assert.deepEqual(await h.cutoff.beforePromptBuild(event, ctx), built);
  assert.equal(await h.cutoff.beforeAgentRun(event, ctx), true);
  assert.equal(h.cutoff.beforeToolCall(ctx).block, true);
  // A turn with no prompt build (or a timed-out one) is decided at before_agent_run, the fallback.
  const late = harness();
  await late.busy();
  late.stop('UALICE01', '1000.040'); late.end('run-c');
  assert.equal(await late.turn('run-a', 'UALICE01', { promptBuild: false }), true);
  assert.equal(late.cutoff.beforeToolCall({ runId: 'run-a' }).block, true);
});

test('#330 scope "session" + "notice": every member\'s turn queued before the stop is cancelled; later messages run', async () => {
  const h = harness({ options: { scope: 'session' } });
  await h.busy();
  assert.equal(h.stop('UCAROL01', '1000.040'), undefined, 'the observer never claims');
  h.dispatched('UBOB0001', '1000.050');
  h.end('run-c');
  assert.equal(await h.turn('run-b', 'UBOB0001'), true);
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  assert.equal(await h.turn('run-d', 'UBOB0001'), false, 'Bob\'s message after the stop runs normally');
  assert.deepEqual(h.builds.get('run-b').toolsAllow, []);
  assert.equal(h.builds.get('run-d'), undefined);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-d' }), undefined);
  assert.ok(h.logs.some(line => line.includes('"phase":"cancelled"') && line.includes('run-b')));
});

test('#330 owner decision: the default "requester" scope cancels only the stopper\'s queued turns; "session" cancels both', async () => {
  assert.equal(STOP_CUTOFF_NOTICE, '已被 stop 取消，如仍需要请重发');
  for (const scope of [undefined, 'requester', 'session']) {
    const h = harness(scope ? { options: { scope } } : {});
    // While Carol's run is active, B (Bob) and A (Alice) queue follow-ups; then A sends stop.
    await h.busy();
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    const bob = await h.turn('run-b', 'UBOB0001'), alice = await h.turn('run-a', 'UALICE01');
    if (scope === 'session') {
      // (c) Session-wide, like native fast abort: both are cancelled.
      assert.deepEqual([bob, alice], [true, true]);
      continue;
    }
    // (a) B's queued turn from before the stop runs normally, with tools.
    assert.equal(bob, false, `${scope ?? 'default'}: B runs`);
    assert.equal(h.builds.get('run-b'), undefined);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-b' }), undefined);
    assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-b', kind: 'final', payload: { text: 'done' } }, {}), undefined);
    // (b) A's own queued turn from before the stop is cancelled and gets the one-line notice.
    assert.equal(alice, true, `${scope ?? 'default'}: A is cancelled`);
    assert.deepEqual(h.builds.get('run-a').toolsAllow, []);
    assert.ok(h.builds.get('run-a').prependContext.includes('"已被 stop 取消，如仍需要请重发"'));
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-a' }).block, true);
    assert.deepEqual(h.cutoff.replyPayloadSending({ runId: 'run-a', kind: 'final', payload: { text: 'Changing it now' } }, {}),
      { payload: { text: '已被 stop 取消，如仍需要请重发' } });
    assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-a', kind: 'final', payload: { text: 'more' } }, {}).cancel, true, 'one notice only');
    assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-a', kind: 'block', payload: { text: 'partial' } }, {}).cancel, true, 'a block payload is cancelled');
  }
});

test('#330 the cancelled turn\'s reply is enforced without a runId: by its message ID, or by session and requester on routeReply', async () => {
  for (const path of ['inbound', 'routeReply']) {
    const h = harness();
    await h.busy();
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    assert.equal(await h.turn('run-a', 'UALICE01'), true);
    // A stop acknowledgement or another message's reply (its own message ID) is untouched.
    assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: '⚙️ Stopping the current run.' }, sessionKey }, { messageId: '1000.040', sessionKey }), undefined);
    const ctx = path === 'inbound' ? { messageId: '1000.030', sessionKey } : { sessionKey, senderId: 'UALICE01' };
    assert.deepEqual(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'Sure, changing it' }, sessionKey }, ctx), { payload: { text: STOP_CUTOFF_NOTICE } }, path);
    assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'again' }, sessionKey }, ctx).cancel, true, path);
    if (path === 'routeReply') {
      // Another requester's routeReply in the session is not this turn's.
      assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'x' }, sessionKey }, { sessionKey, senderId: 'UBOB0001' }), undefined);
      // Once the next turn in the session starts, a routeReply without a runId is no longer this turn's.
      await h.turn('run-b', 'UBOB0001');
      assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'Bob answer' }, sessionKey }, { sessionKey, senderId: 'UALICE01' }), undefined);
    }
  }
});

test('#330 "silent": a cancelled turn gets no tools and its reply is dropped on every path', async () => {
  const h = harness({ options: { cancelledTurn: 'silent' } });
  await h.busy();
  h.stop('UBOB0001', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-b', 'UBOB0001'), true);
  assert.deepEqual(h.builds.get('run-b').toolsAllow, []);
  assert.match(h.builds.get('run-b').prependContext, /Reply with exactly NO_REPLY\.$/);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-b' }).block, true);
  for (const ctx of [{ runId: 'run-b' }, { messageId: '1000.020', sessionKey }, { sessionKey, senderId: 'UBOB0001' }])
    assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'anything' }, sessionKey }, ctx).cancel, true, JSON.stringify(ctx));
});

test('#330 a later stop word never replaces or removes a member\'s cutoff (non-member stop, then an unclaimed stop)', async () => {
  const authorize = async source => source.senderId !== 'UMALLORY' && members.has(source.senderId);
  const h = harness({ authorize });
  await h.busy();
  h.stop('UALICE01', '1000.040');
  // A non-member's stop word: its own membership check fails and removes only its own cutoff.
  h.stop('UMALLORY', '1000.041');
  // Bob's stop word that nobody claimed: it reaches reply_dispatch and removes only its own cutoff.
  h.stop('UBOB0001', '1000.042');
  h.cutoff.stopReachedDispatch({ sessionKey, ctx: { MessageSid: '1000.042' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.cutoff.cutoffsFor(sessionKey).map(cutoff => cutoff.stopper), ['UALICE01']);
  h.end('run-c');
  assert.equal(await h.turn('run-b', 'UBOB0001'), false);
  assert.equal(await h.turn('run-a', 'UALICE01'), true, 'Alice\'s verified cutoff still cancels her queued turn');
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

test('#330 records seen in history are consumed at every controller turn; records from before the busy period never match', async () => {
  const h = harness({ options: { scope: 'session' } });
  // Bob's message 1000.020 ran and was stored; a later turn's (truncated) history no longer shows it.
  h.dispatched('UBOB0001', '1000.020'); await h.turn('run-b', 'UBOB0001', { ran: [] }); h.end('run-b');
  h.dispatched('UALICE01', '1000.030'); await h.turn('run-w', undefined, { ran: ['1000.020'], trigger: 'heartbeat' }); h.end('run-w');
  // Carol's message was refused by the host after reply_dispatch: recorded, never stored, never run.
  h.dispatched('UCAROL01', '1000.035');
  // The session goes idle for 30 s; a new busy period starts.
  h.advance(STOP_CUTOFF_IDLE_MS);
  h.dispatched('UALICE01', '1000.050'); await h.turn('run-a', 'UALICE01', { ran: [] });
  h.dispatched('UBOB0001', '1000.060');
  h.stop('UALICE01', '1000.070'); h.end('run-a');
  // Truncated history: none of the earlier messages is visible any more.
  assert.equal(await h.turn('run-c', 'UCAROL01', { ran: [] }), false, 'Carol\'s refused record is from before the busy period');
  assert.equal(await h.turn('run-b2', 'UBOB0001', { ran: [] }), true, 'Bob\'s queued 1000.060 is the candidate, not the consumed 1000.020');
});

test('#330 a collected turn without a sender is cancelled when it may carry an in-scope pre-stop message (fail closed)', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  // Alice stopped, and her own queued message may be inside it.
  assert.equal(await h.turn('run-x', undefined, { collected: true }), true);
  // Both records were drained into it; nothing is left to match a later turn.
  h.dispatched('UBOB0001', '1000.050');
  assert.equal(await h.turn('run-y', 'UBOB0001'), false);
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
    await h.busy();
    act(h);
    h.end('run-c');
    assert.equal(await h.turn('run-b', 'UBOB0001'), false, label);
  }
  const empty = harness();
  empty.stop('UCAROL01', '1000.040');
  assert.equal(empty.cutoff.cutoffFor(sessionKey), undefined);
});

test('#330 the stopper must be a current member: refusal, error or timeout means no cutoff', async () => {
  for (const authorize of [async () => false, async () => { throw Error('slack down'); }, () => new Promise(() => {})]) {
    const h = harness({ authorize, options: { scope: 'session' } });
    await h.busy();
    h.stop('UCAROL01', '1000.040'); h.end('run-c');
    assert.equal(await h.turn('run-b', 'UBOB0001'), false);
    assert.equal(h.cutoff.cutoffFor(sessionKey), undefined);
  }
  const h = harness({ options: { scope: 'session' } });
  await h.busy();
  h.stop('carol', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-b', 'UBOB0001'), false, 'a non-native stopper ID never passes');
});

test('#330 N4: a cutoff lasts until the turns it covers have started (a slow drain, an idle gap), up to a 6 h memory cap', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  // Bob's 31-minute run is ahead of Alice's queued turn, and the session then sits idle for a minute.
  assert.equal(await h.turn('run-b', 'UBOB0001'), false);
  h.advance(31 * 60_000); h.end('run-b'); h.advance(60_000);
  assert.ok(h.cutoff.cutoffFor(sessionKey), 'still covering Alice\'s queued turn');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // Every record it covered has been consumed: the cutoff ends.
  assert.equal(h.cutoff.cutoffFor(sessionKey), undefined);
  h.dispatched('UALICE01', '1000.050');
  assert.equal(await h.turn('run-a2', 'UALICE01'), false, 'Alice\'s resend runs');
  // The memory cap.
  const capped = harness();
  await capped.busy();
  capped.stop('UALICE01', '1000.040'); capped.end('run-c');
  capped.advance(STOP_CUTOFF_MAX_MS);
  assert.equal(await capped.turn('run-a', 'UALICE01'), false);
  assert.equal(capped.cutoff.cutoffFor(sessionKey), undefined);
});

test('#330 N1: the routeReply fallback needs a sender, and ends with the cancelled run plus a short grace', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // A private command route or a reset reply: no runId, no message ID, no sender. Never touched.
  for (const ctx of [{ sessionKey, channelId: 'slack', conversationId: 'user:UALICE01' }, { sessionKey, channelId: 'slack' }])
    assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'Session reset.' }, sessionKey }, ctx), undefined);
  // The cancelled turn's own routeReply (with its requester) is enforced while it runs and briefly after.
  h.end('run-a');
  h.advance(STOP_CUTOFF_REPLY_GRACE_MS - 1_000);
  assert.deepEqual(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'x' }, sessionKey }, { sessionKey, senderId: 'UALICE01' }),
    { payload: { text: STOP_CUTOFF_NOTICE } });
  h.advance(2_000);
  assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'later answer' }, sessionKey }, { sessionKey, senderId: 'UALICE01' }), undefined,
    'after the grace a routeReply is no longer the cancelled turn\'s');
});

test('#330 N2: a runId the plugin does not know falls back to the message ID; a run decided not cancelled is never touched', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-b', 'UBOB0001'), false);
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // An unknown runId (another host run id for the same reply) with the cancelled message's ID: enforced.
  assert.deepEqual(h.cutoff.replyPayloadSending({ runId: 'host-run-9', kind: 'final', payload: { text: 'x' }, sessionKey }, { messageId: '1000.030', sessionKey }),
    { payload: { text: STOP_CUTOFF_NOTICE } });
  // Bob's run was decided not cancelled: even a message ID that matched would not touch it.
  assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-b', kind: 'final', payload: { text: 'Bob' }, sessionKey }, { messageId: '1000.030', sessionKey }), undefined);
});

test('#330 N2: the turn\'s actual message ID (written by the host before prompt build) beats the oldest-candidate guess', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040');
  h.dispatched('UALICE01', '1000.050');
  h.end('run-c');
  // The host runs Alice's post-stop 1000.050 as a direct turn first and writes its Slack ID: it runs.
  assert.equal(await h.turn('run-a2', 'UALICE01', { written: '1000.050' }), false);
  // Her pre-stop 1000.030 then runs as a queued follow-up (written under a source-turn hash): cancelled.
  assert.equal(await h.turn('run-a1', 'UALICE01', { written: 'channel-user:v1:abc' }), true);
  // The override is keyed on that record's own message ID.
  assert.deepEqual(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'x' }, sessionKey }, { messageId: '1000.030', sessionKey }),
    { payload: { text: STOP_CUTOFF_NOTICE } });
  assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'y' }, sessionKey }, { messageId: '1000.050', sessionKey }), undefined);
});

test('#330 N3: a same-sender collected prompt takes all of that sender\'s queued records, so the resend runs', async () => {
  const h = harness();
  h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
  h.dispatched('UALICE01', '1000.020'); h.dispatched('UALICE01', '1000.030');
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  // 11.13 collects Alice's two queued messages into one turn that keeps her as sender.
  assert.equal(await h.turn('run-a', 'UALICE01', { prompt: `${COLLECTED_PROMPT_TITLE}\n---\nQueued #1\nchange it\n---\nQueued #2\nand this` }), true);
  h.dispatched('UALICE01', '1000.050');
  assert.equal(await h.turn('run-a2', 'UALICE01'), false, 'her post-stop resend is not mistaken for the second queued message');
});

test('#330 every human turn consumes its record even without a cutoff (queued turns are stored under a hash, not the Slack ID)', async () => {
  const h = harness({ options: { scope: 'session' } });
  h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
  // Bob's message queues, runs (no stop yet) and is stored under a source-turn hash, so history never shows 1000.020.
  h.dispatched('UBOB0001', '1000.020'); h.end('run-c');
  assert.equal(await h.turn('run-b', 'UBOB0001', { written: 'channel-user:v1:def' }), false);
  // Later in the same busy period Alice stops while Bob's new message is queued.
  h.dispatched('UBOB0001', '1000.030');
  h.stop('UALICE01', '1000.040'); h.end('run-b');
  assert.equal(await h.turn('run-b2', 'UBOB0001'), true, 'the queued 1000.030 is the one cancelled');
  h.dispatched('UBOB0001', '1000.050');
  assert.equal(await h.turn('run-b3', 'UBOB0001'), false, 'and Bob\'s resend runs');
});

test('#330 F1: the busy-period floor advances at the verdict, so a dropped record does not cancel a direct turn after 30+ min idle', async () => {
  const h = harness();
  h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
  // Alice's 1000.030 is dropped by the host (recorded, never run); she stops Carol's run.
  h.dispatched('UALICE01', '1000.030');
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  // More than the 30-minute idle bound, then her direct 1000.060 arrives; the host wrote no Slack ID this time.
  h.advance(31 * 60_000);
  h.dispatched('UALICE01', '1000.060');
  assert.equal(await h.turn('run-a', 'UALICE01'), false, 'not cancelled by the dropped 1000.030');
  // F3: the dropped record is below the new floor, so it no longer keeps the cutoff alive.
  assert.equal(h.cutoff.cutoffFor(sessionKey), undefined);
});

test('#330 F2: a cancelled queued turn re-run under a new runId reuses its verdict instead of consuming another record', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040');
  h.dispatched('UALICE01', '1000.050');
  h.end('run-c');
  // 1000.030 is cancelled as run-a1, then 11.13 re-adopts it as run-a1-retry before run-a1 ever started.
  assert.equal(await h.turn('run-a1', 'UALICE01', { start: false }), true);
  assert.equal(await h.turn('run-a1-retry', 'UALICE01'), true, 'the retry is cancelled too, with tools blocked');
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-a1-retry' }).block, true);
  // Her post-stop 1000.050 was not consumed by the retry: its own turn runs.
  assert.equal(await h.turn('run-a2', 'UALICE01'), false);
  // A cancelled verdict refused at admission is settled: the sender's next turn consumes normally.
  const refused = harness();
  await refused.busy();
  refused.stop('UALICE01', '1000.040'); refused.dispatched('UALICE01', '1000.050'); refused.end('run-c');
  assert.equal(await refused.turn('run-a1', 'UALICE01', { start: false }), true);
  refused.cutoff.runRefused({ runId: 'run-a1', sessionKey });
  assert.equal(await refused.turn('run-a2', 'UALICE01'), false);
  // A pending verdict that never started expires.
  const stale = harness();
  await stale.busy();
  stale.stop('UALICE01', '1000.040'); stale.dispatched('UALICE01', '1000.050'); stale.end('run-c');
  assert.equal(await stale.turn('run-a1', 'UALICE01', { start: false }), true);
  stale.advance(STOP_CUTOFF_PENDING_MS);
  assert.equal(await stale.turn('run-a2', 'UALICE01'), false);
});

test('#330 F5: without agent_end the routeReply fallback still ends after its cap', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  h.advance(STOP_CUTOFF_REPLY_MAX_MS);
  assert.equal(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'much later' }, sessionKey }, { sessionKey, senderId: 'UALICE01' }), undefined);
});

test('#330 item 1: a queued pre-stop turn behind a long preflight compaction (under 30 min) is still cancelled', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  // 11.13 compacts for 25 minutes before Alice's queued turn reaches prompt build.
  h.advance(25 * 60_000);
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // Past the 30-minute idle bound the same turn would run (documented fail-open limit).
  const late = harness();
  await late.busy();
  late.stop('UALICE01', '1000.040'); late.end('run-c');
  late.advance(31 * 60_000);
  assert.equal(await late.turn('run-a', 'UALICE01'), false);
});

// 11.13's recovery run keeps the stalled turn's sender (transcript-followup-run.ts spreads the source run) and is
// marked internal_system / stalled-turn-recovery.
const recovery = { kind: 'internal_system', sourceTool: 'stalled-turn-recovery' };
const stalledCancel = async (h, runId = 'run-a') => {
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn(runId, 'UALICE01'), true);
  h.end(runId); // stalled before any output: no notice delivered
};

test('#330 B1: a stalled cancelled turn\'s recovery (same sender) is cancelled once; another sender\'s later recovery is not', async () => {
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    await stalledCancel(h);
    assert.equal(await h.turn('run-ra', 'UALICE01', { provenance: recovery }), true, cancelledTurn);
    assert.deepEqual(h.builds.get('run-ra').toolsAllow, []);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-ra' }).block, true);
    const reply = h.cutoff.replyPayloadSending({ runId: 'run-ra', kind: 'final', payload: { text: 'Continuing the change…' }, sessionKey }, {});
    assert.deepEqual(reply, cancelledTurn === 'notice' ? { payload: { text: STOP_CUTOFF_NOTICE } } : { cancel: true, reason: 'Turn cancelled by a stop (silent).' });
    h.end('run-ra');
    // Ten minutes later Bob's own, unstopped request stalls; its recovery is his answer and must run.
    h.advance(10 * 60_000);
    h.dispatched('UBOB0001', '1000.060');
    assert.equal(await h.turn('run-b', 'UBOB0001', { ran: ['1000.010'] }), false);
    h.end('run-b');
    assert.equal(await h.turn('run-rb', 'UBOB0001', { provenance: recovery }), false, `${cancelledTurn}: Bob's recovery runs`);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-rb' }), undefined);
    // The source was used once: a second recovery for Alice finds nothing.
    assert.equal(await h.turn('run-ra2', 'UALICE01', { provenance: recovery }), false);
  }
  // A silent-cancelled turn that finished normally is not the source of Alice's own later stalled request.
  const s = harness({ options: { cancelledTurn: 'silent' } });
  await stalledCancel(s);
  s.dispatched('UALICE01', '1000.070');
  assert.equal(await s.turn('run-a2', 'UALICE01', { ran: ['1000.010'] }), false);
  s.end('run-a2');
  assert.equal(await s.turn('run-ra', 'UALICE01', { provenance: recovery }), false, 'the most recently started run was not cancelled');
  // Recovery of a turn that was never cancelled runs normally.
  const plain = harness();
  plain.dispatched('UALICE01', '1000.010'); await plain.turn('run-a', 'UALICE01', { ran: [] }); plain.end('run-a');
  assert.equal(await plain.turn('run-r', 'UALICE01', { provenance: recovery }), false);
});

test('#330 N1: only a delivered notice counts as delivered; a cancelled block or second payload does not', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // rein-acp cancels a block payload of the cancelled turn; the user still saw nothing, and the turn then stalls.
  assert.equal(h.cutoff.replyPayloadSending({ runId: 'run-a', kind: 'block', payload: { text: 'partial' }, sessionKey }, {}).cancel, true);
  h.end('run-a');
  assert.equal(await h.turn('run-ra', 'UALICE01', { provenance: recovery }), true);
  // Once the notice itself went out, a recovery is not cancelled.
  const d = harness();
  await d.busy();
  d.stop('UALICE01', '1000.040'); d.end('run-c');
  assert.equal(await d.turn('run-a', 'UALICE01'), true);
  d.cutoff.replyPayloadSending({ runId: 'run-a', kind: 'final', payload: { text: 'x' }, sessionKey }, {});
  d.end('run-a');
  assert.equal(await d.turn('run-ra', 'UALICE01', { provenance: recovery }), false);
});

test('#330 N2: the recovery window starts when the cancelled turn ended, not at its verdict', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // The stall abort takes 40 minutes; the recovery's compaction another 15.
  h.advance(40 * 60_000); h.end('run-a'); h.advance(15 * 60_000);
  assert.equal(await h.turn('run-ra', 'UALICE01', { provenance: recovery }), true);
  // Past the window after the end, it no longer matches.
  const late = harness();
  await stalledCancel(late);
  late.advance(STOP_CUTOFF_RECOVERY_MS);
  assert.equal(await late.turn('run-ra', 'UALICE01', { provenance: recovery }), false);
});

test('#330 N4: the cancelled recovery\'s routeReply is enforced too', async () => {
  const h = harness();
  await stalledCancel(h);
  assert.equal(await h.turn('run-ra', 'UALICE01', { provenance: recovery }), true);
  assert.deepEqual(h.cutoff.replyPayloadSending({ kind: 'final', payload: { text: 'Continuing…' }, sessionKey }, { sessionKey, senderId: 'UALICE01' }),
    { payload: { text: STOP_CUTOFF_NOTICE } });
});

test('#330 C1: a steered pre-stop record and a stalled post-stop request do not cancel that request\'s recovery', async () => {
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
    // Alice's pre-stop 1000.030 is steered into Carol's run: written, never consumed by a turn of its own.
    h.dispatched('UALICE01', '1000.030');
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    // Her post-stop 1000.050 is written, then stalls before its prompt build; its recovery is her answer.
    h.dispatched('UALICE01', '1000.050');
    assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.030', '1000.050'] }), false, cancelledTurn);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r' }), undefined);
    // No stalled cancelled source exists here (the last started run, Carol's, was not cancelled), so this half
    // never reaches the B-1 rule; the variant below does.
    assert.ok(!h.logs.some(line => line.includes('recovery_cancelled')), cancelledTurn);
  }
  // Variant: Alice also has a cancelled turn X that stalls, so a recovery source exists. The steered pre-stop
  // 1000.030 (dispatched before X ended) and the post-stop 1000.050 (after) both first appear in the recovery's
  // history. Only 1000.050 can exempt the recovery, and it does: the recovery is her post-stop request's answer.
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
    h.dispatched('UALICE01', '1000.025');
    h.dispatched('UALICE01', '1000.030');
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    assert.equal(await h.turn('run-x', 'UALICE01', { ran: ['1000.010'] }), true, `${cancelledTurn}: X (1000.025) is cancelled`);
    h.end('run-x');
    // With only the steered 1000.030 newly stored, the recovery of X is cancelled (B-1).
    const steeredOnly = harness({ options: { cancelledTurn } });
    steeredOnly.dispatched('UCAROL01', '1000.010'); await steeredOnly.turn('run-c', 'UCAROL01', { ran: [] });
    steeredOnly.dispatched('UALICE01', '1000.025'); steeredOnly.dispatched('UALICE01', '1000.030');
    steeredOnly.stop('UALICE01', '1000.040'); steeredOnly.end('run-c');
    assert.equal(await steeredOnly.turn('run-x', 'UALICE01', { ran: ['1000.010'] }), true);
    steeredOnly.end('run-x');
    assert.equal(await steeredOnly.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.030'] }), true, `${cancelledTurn}: steered only`);
    // With the post-stop 1000.050 as well, the recovery runs.
    h.dispatched('UALICE01', '1000.050');
    assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.030', '1000.050'] }), false, `${cancelledTurn}: post-stop`);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r' }), undefined);
  }
});

test('#330 A2: after a cancelled turn without a notice, a later same-sender request that stalls before prompt build recovers normally', async () => {
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    await h.busy();
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    // Her cancelled turn X ends without a returned notice (always so in silent mode).
    assert.equal(await h.turn('run-x', 'UALICE01'), true);
    h.end('run-x');
    // Her post-stop 1000.070 is written and stalls before its prompt build; the last started run is still X.
    h.dispatched('UALICE01', '1000.070');
    assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.070'] }), false, cancelledTurn);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r' }), undefined);
    // For the right reason: X is a valid source (the B-1 rule was reached), and 1000.070 postdates its end.
    assert.ok(!h.logs.some(line => line.includes('recovery_cancelled')), cancelledTurn);
    const counter = harness({ options: { cancelledTurn } });
    await counter.busy();
    counter.stop('UALICE01', '1000.040'); counter.end('run-c');
    assert.equal(await counter.turn('run-x', 'UALICE01'), true);
    counter.end('run-x');
    assert.equal(await counter.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010'] }), true,
      `${cancelledTurn}: without the post-end record the same source's recovery is cancelled`);
  }
});

test('#330 B-1: a same-sender message steered into the stalled cancelled turn does not exempt its recovery', async () => {
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    await h.busy();
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    // Alice's cancelled pre-stop turn X starts and hangs; her own 1000.050 is steered into X.
    assert.equal(await h.turn('run-x', 'UALICE01'), true);
    h.dispatched('UALICE01', '1000.050');
    // X stalls without delivering; 11.13 queues a dedicated recovery. 1000.050 first appears in its history.
    h.end('run-x');
    assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.050'] }), true, cancelledTurn);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r' }).block, true);
  }
  // With no observed end for X, a newly stored same-sender record never exempts the recovery (fail closed).
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-x', 'UALICE01'), true);
  h.dispatched('UALICE01', '1000.070');
  assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.070'] }), true);
});

test('#330 review: a cancelled turn that stalls after its verdict, before before_agent_run, still has its recovery cancelled', async () => {
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    await h.busy();
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    // X gets its cancel verdict at prompt build, then stalls before before_agent_run (runStarted never runs).
    assert.equal(await h.turn('run-x', 'UALICE01', { start: false }), true);
    h.end('run-x');
    // Its recovery: the history does not show X's own Slack ID (lastStarted alone must carry it).
    assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010'] }), true, cancelledTurn);
    assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r' }).block, true);
  }
});

test('#330 review: any run between the stall and the recovery does not unmatch it when X\'s own message is newest for its sender', async () => {
  for (const cancelledTurn of ['notice', 'silent']) {
    const h = harness({ options: { cancelledTurn } });
    await h.busy();
    h.stop('UALICE01', '1000.040'); h.end('run-c');
    assert.equal(await h.turn('run-x', 'UALICE01'), true); // X takes Alice's 1000.030
    h.end('run-x');
    // Under queue mode "interrupt" Bob's own request runs before X's recovery and becomes lastStarted.
    h.dispatched('UBOB0001', '1000.060');
    assert.equal(await h.turn('run-b', 'UBOB0001', { ran: ['1000.010', '1000.030'] }), false);
    h.end('run-b');
    // X's recovery: Bob's 1000.060 is the newest message overall, Alice's 1000.030 the newest of hers.
    assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010', '1000.030', '1000.060'] }), true, cancelledTurn);
    // Bob's own later stall recovers normally (his newest message is not a cancelled run's).
    assert.equal(await h.turn('run-rb', 'UBOB0001', { provenance: recovery, ran: ['1000.010', '1000.030', '1000.060'] }), false, cancelledTurn);
  }
});

test('#330 review: the source must be the last started run, not merely the latest cancelled one', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-x', 'UALICE01'), true);
  h.end('run-x');
  // A non-human run (a wake) starts and stalls; its senderless recovery is not X's.
  assert.equal(await h.turn('run-w', undefined, { trigger: 'heartbeat', ran: ['1000.010'] }), false);
  h.end('run-w');
  assert.equal(await h.turn('run-rw', undefined, { collected: true, provenance: recovery, ran: ['1000.010'] }), false);
});

test('#330 review: a used handoff is not offered again after its turn was refused at admission', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.dispatched('UALICE01', '1000.050'); h.dispatched('UALICE01', '1000.060'); h.end('run-c');
  assert.equal(await h.turn('run-x', 'UALICE01'), true);
  h.end('run-x');
  // The handoff turn is neutralised, then refused at admission: it never starts, so X stays the last started run.
  assert.equal(await h.turn('run-a2', 'UALICE01', { start: false }), false);
  assert.match(h.builds.get('run-a2').prependContext, /cancelled by a stop.*handle it as a new request/s);
  h.cutoff.runRefused({ runId: 'run-a2', sessionKey });
  // Her next turn is not neutralised again, and a recovery of X now finds a used source.
  assert.equal(await h.turn('run-a3', 'UALICE01', { start: false }), false);
  assert.equal(h.builds.get('run-a3'), undefined);
  assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010'] }), false);
});

test('#330 review: a cancelled recovery re-adopted under a new runId before it started is cancelled again', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  assert.equal(await h.turn('run-x', 'UALICE01'), true);
  h.end('run-x');
  assert.equal(await h.turn('run-r', 'UALICE01', { provenance: recovery, ran: ['1000.010'], start: false }), true);
  assert.equal(await h.turn('run-r2', 'UALICE01', { provenance: recovery, ran: ['1000.010'] }), true);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r2' }).block, true);
  // Once a recovery started, a later recovery-shaped run is not reused.
  assert.equal(await h.turn('run-r3', 'UALICE01', { provenance: recovery, ran: ['1000.010'] }), false);
});

test('#330 N-a: a recovery without a sender fails closed against a stalled cancelled turn', async () => {
  const h = harness();
  await stalledCancel(h);
  assert.equal(await h.turn('run-r', undefined, { collected: true, provenance: recovery }), true);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-r' }).block, true);
  // No stalled cancelled source: a senderless recovery runs.
  const plain = harness();
  plain.dispatched('UALICE01', '1000.010'); await plain.turn('run-a', 'UALICE01', { ran: [] }); plain.end('run-a');
  assert.equal(await plain.turn('run-r', undefined, { collected: true, provenance: recovery }), false);
});

test('#330 N-c: the handoff counter-instruction does not depend on agent_end', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.dispatched('UALICE01', '1000.050'); h.end('run-c');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  // agent_end for the stalled cancelled turn is never observed.
  assert.equal(await h.turn('run-a2', 'UALICE01'), false);
  assert.match(h.builds.get('run-a2').prependContext, /cancelled by a stop/);
});

test('#330 handoff: the sender\'s next real request is neutralised once, keeps its tools; others are untouched', async () => {
  const h = harness();
  await h.busy();
  h.stop('UALICE01', '1000.040'); h.dispatched('UALICE01', '1000.050'); h.end('run-c');
  assert.equal(await h.turn('run-a', 'UALICE01'), true);
  h.end('run-a');
  // 11.13 attaches the guidance to her post-stop request's inbound context, which hooks do not see.
  assert.equal(await h.turn('run-a2', 'UALICE01'), false, 'her new request is real');
  assert.equal(h.builds.get('run-a2').toolsAllow, undefined);
  assert.match(h.builds.get('run-a2').prependContext, /cancelled by a stop.*do not continue, retry or investigate it/s);
  assert.equal(h.cutoff.beforeToolCall({ runId: 'run-a2' }), undefined);
  // Used once: her following turn is not neutralised, and a later recovery finds no source either.
  h.end('run-a2');
  h.dispatched('UALICE01', '1000.060');
  await h.turn('run-a3', 'UALICE01');
  assert.equal(h.builds.get('run-a3'), undefined);
  // Bob's turn is never neutralised by Alice's cancel.
  const o = harness();
  await o.busy();
  o.stop('UALICE01', '1000.040'); o.end('run-c');
  assert.equal(await o.turn('run-a', 'UALICE01'), true);
  o.end('run-a');
  await o.turn('run-b', 'UBOB0001');
  assert.equal(o.builds.get('run-b'), undefined);
});

test('#330 item 3: a collected turn never reuses another sender\'s pending verdict; a same-sender collected prompt reuses its own', async () => {
  const h = harness();
  h.dispatched('UCAROL01', '1000.010'); await h.turn('run-c', 'UCAROL01', { ran: [] }); h.stored.push('1000.010');
  h.dispatched('UALICE01', '1000.020'); h.dispatched('UBOB0001', '1000.030');
  h.stop('UALICE01', '1000.040'); h.end('run-c');
  // Alice's queued turn is cancelled but has not started (pending).
  assert.equal(await h.turn('run-a', 'UALICE01', { start: false }), true);
  // A mixed collected turn carrying Bob's message: requester scope, Bob did not stop. Not cancelled.
  assert.equal(await h.turn('run-x', undefined, { collected: true }), false);
  // scope "session": Alice's own same-sender collected prompt reuses her pending verdict.
  const s2 = harness({ options: { scope: 'session' } });
  s2.dispatched('UCAROL01', '1000.010'); await s2.turn('run-c', 'UCAROL01', { ran: [] }); s2.stored.push('1000.010');
  s2.dispatched('UALICE01', '1000.020'); s2.dispatched('UALICE01', '1000.030');
  s2.stop('UCAROL01', '1000.040'); s2.end('run-c');
  assert.equal(await s2.turn('run-a', 'UALICE01', { start: false }), true);
  assert.equal(await s2.turn('run-a-collected', 'UALICE01', { prompt: `${COLLECTED_PROMPT_TITLE}\n---\nQueued #1\nx` }), true);
  // Her post-stop message is still hers to run.
  s2.dispatched('UALICE01', '1000.050');
  assert.equal(await s2.turn('run-a2', 'UALICE01'), false);
});

test('#330 index.ts wires the stop cutoff ahead of rein-run-stop, in prompt build first, with one reply hook', () => {
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  const runStop = readFileSync(new URL('../plugins/rein-run-stop/index.ts', import.meta.url), 'utf8');
  assert.equal(Number(/api\.on\('before_dispatch', stop\.beforeDispatch, \{ priority: (\d+) \}\)/.exec(runStop)[1]), 1000);
  assert.equal(STOP_CUTOFF_PRIORITY, 1001);
  assert.equal(STOP_SEEN_PRIORITY, 10_000);
  for (const pattern of [
    /api\.on\('before_dispatch', \(event, ctx\) => \{ stopCutoff\.beforeDispatch\(event, ctx\); \}, \{ priority: STOP_CUTOFF_PRIORITY \}\)/,
    /api\.on\('reply_dispatch', event => \{ stopCutoff\.stopReachedDispatch\(event\); \}, \{ priority: STOP_SEEN_PRIORITY, eligibleDispatchKinds: \['agent'\] \}\)/,
    /stopCutoff\.reachedDispatch\(event\); \}, \{ priority: -1001, eligibleDispatchKinds: \['agent'\] \}\)/,
    // before_prompt_build decides first, before any other prompt work.
    /api\.on\('before_prompt_build', async \(event, ctx\) => \{\n(\s+\/\/.*\n)+\s+const stopped = ctx\.agentId === config\.channel\.agentId \? await stopCutoff\.beforePromptBuild\(event, ctx\) : undefined;\n\s+if \(stopped\?\.toolsAllow\) return stopped;/,
    /await stopCutoff\.beforeAgentRun\(event, ctx\);\n\s+const admitted = await runtime\.beforeAgentRun\(event, ctx\);/,
    /const stopped = stopCutoff\.beforeToolCall\(ctx\);\n\s+if \(stopped\) return stopped;/,
    /isAbortRequestText: text => isAbortRequestText\(text\)/, /stopCutoff\.runEnded\(ctx\); \}\);/])
    assert.match(source, pattern);
  assert.equal([...source.matchAll(/api\.on\('reply_payload_sending'/g)].length, 1);
  // The turn's written Slack ID is only noted (sync, never changes or blocks the write).
  assert.match(source, /api\.on\('before_message_write', \(event, ctx\) => \{ stopCutoff\.messageWritten\(event, ctx\); \}\);/);
  // N5: the task-loop prompt build keeps the host's default timeout (15 s): a dropped result would fail open.
  const promptBuild = source.slice(source.indexOf("api.on('before_prompt_build', async (event, ctx) => {"));
  assert.match(promptBuild.slice(0, promptBuild.indexOf("api.on('before_message_write'")), /\n      \}\);\n/);
  assert.doesNotMatch(promptBuild.slice(0, promptBuild.indexOf("api.on('before_message_write'")), /timeoutMs/);
  // No state is shared with rein-run-stop: rein-acp never imports from it.
  assert.doesNotMatch(source, /from '[^']*rein-run-stop/);
});
