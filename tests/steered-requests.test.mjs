import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createSteeredRequests, STEERED_NOTICE_QUIET_MS, STEERED_NOTICE_MAX_MS } from '../plugins/rein-acp/steered-requests.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';

// #329: OpenClaw 2026.11.13 steers a Slack message into the session's active run. Collaborative steering
// is on by default, so any member's message can land in a completion announce or ACP relay turn, where task
// control is refused. A message counts only if it reached agent dispatch: index.ts records it from a
// lowest-priority reply_dispatch observer, after every hook that can consume it.
const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' },
  harnessAgentId: 'codex', cwd: '/tmp/steered' };
const sessionKey = 'agent:main:slack:channel:cfixture1:thread:1000.001';
const announce = { runId: 'announce-run', agentId: 'main', sessionKey, trigger: 'user', channel: 'slack', accountId: 'default',
  inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: 'agent:main:subagent:child' } };
const relay = { ...announce, runId: 'relay-run', trigger: 'event', inputProvenance: { kind: 'internal_system', sourceTool: 'task' } };
// As on 11.13: a background run's tool context has a requester without a sender.
const toolCtx = (run = announce, requester = { channel: 'slack', accountId: 'default' }) => ({ runId: run.runId, agentId: 'main', sessionKey, toolCallId: 'call-1', requester });
// The reply_dispatch event the host builds for an inbound Slack message (host fields only).
const dispatched = (senderId = 'UALICE01', delta = {}) => ({ sessionKey, ctx: { Provider: 'slack', Surface: 'slack', AccountId: 'default',
  SessionKey: sessionKey, SenderId: senderId, NativeChannelId: 'CFIXTURE1', MessageThreadId: '1000.001', InboundEventKind: 'user_request',
  CommandBody: 'please stop the research', ...delta } });
const humanTurn = (runId, senderId = 'UALICE01') => ({ ...announce, runId, inputProvenance: undefined, senderId, chatId: 'CFIXTURE1',
  messageProvider: 'slack', channelContext: { chat: { id: 'CFIXTURE1' }, sender: { id: senderId } } });
const stop = { toolName: 'rein_task', params: { action: 'stop', task: 'run-1' } };
// The host's control-command classifier as plugins get it (openclaw/plugin-sdk/command-detection); a stand-in here.
const hasControlCommand = text => /^\/(stop|status|new|reset)\b/.test(text ?? '');

function harness() {
  let now = 1000;
  const timers = [], sends = [];
  const setTimer = (fn, ms) => { const timer = { fn, at: now + ms, cancelled: false }; timers.push(timer); return () => { timer.cancelled = true; }; };
  const steered = createSteeredRequests({ config, clock: () => now, setTimer, hasControlCommand,
    send: async args => { sends.push(args); return { channel: 'slack', messageId: '1000.009' }; } });
  const runtime = createTaskLoop({ config, authorize: async () => true, steered, clock: () => now,
    runControl: { backend: 'native', fromToolContext: () => ({}), forOwner: () => ({ resolve: async () => undefined }) } });
  // Advance the clock and fire due timers, as the host scheduler would.
  const advance = async ms => {
    const target = now + ms;
    // Fire due timers in time order, each at its own time.
    for (;;) {
      const next = timers.filter(item => !item.cancelled && !item.fired && item.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at; next.fired = true; await next.fn();
    }
    now = target;
  };
  // What index.ts does at before_agent_run and agent_end.
  const blocked = new Set();
  const start = async ctx => {
    steered.humanTurn(ctx);
    const admitted = blocked.has(ctx.runId) ? { outcome: 'block' } : await runtime.beforeAgentRun({}, ctx);
    if (admitted?.outcome !== 'block') steered.runStarted(ctx, { human: runtime.turnKind(ctx.runId) === 'interactive' });
    return admitted;
  };
  const end = ctx => { runtime.agentEnd({}, ctx); steered.runEnded(ctx); };
  // A model of 11.13's inbound order (prepare-operation, then choose-route): fast abort and fast approval
  // first; then before_dispatch and reply_dispatch, each a claiming hook run by descending priority that
  // stops at the first claim. The observer index.ts registers is the last reply_dispatch handler.
  const inbound = async (event, { fastAbort = false, beforeDispatch = [], replyDispatch = [] } = {}) => {
    if (fastAbort) return 'fast_abort';
    for (const hook of [...beforeDispatch].sort((a, b) => b.priority - a.priority)) if ((await hook.handler(event))?.handled) return 'before_dispatch';
    const observer = { priority: -1001, handler: async ev => { steered.reachedDispatch(ev); } };
    for (const hook of [...replyDispatch, observer].sort((a, b) => b.priority - a.priority)) if ((await hook.handler(event))?.handled) return 'reply_dispatch';
    return 'agent';
  };
  return { steered, runtime, sends, advance, start, end, blocked, inbound };
}
// Hooks of this repository, by their registered priorities.
const runStop = { priority: 1000, handler: async event => event.ctx.CommandBody === '<@UNORI001> stop' ? { handled: true, text: 'Stopped.' } : undefined };
const participationSilent = { priority: 200, handler: async event => event.ctx.CommandBody?.startsWith('chat:') ? { handled: true } : undefined };
const participationFallback = { priority: 199, handler: async () => undefined };
const acknowledgements = { priority: -1000, handler: async () => undefined };

test('#329 a steered stop is refused; after the run ends and the session stays idle, the person is asked once to resend', async () => {
  const h = harness();
  await h.start(announce);
  await h.advance(10); h.steered.reachedDispatch(dispatched());
  const denied = await h.runtime.beforeToolCall(stop, toolCtx());
  assert.equal(denied.block, true);
  assert.match(denied.blockReason, /^A person's message arrived.*Do not retry and do not report this refusal/);
  assert.doesNotMatch(denied.blockReason, /<@/);
  assert.equal((await h.runtime.beforeToolCall({ toolName: 'rein_task', params: { action: 'change', task: 'run-1', goal: 'g', criteria: 'c' } }, toolCtx())).block, true);
  // Nothing is sent while the run is active, or before the quiet window has passed.
  await h.advance(STEERED_NOTICE_QUIET_MS * 2); assert.equal(h.sends.length, 0);
  h.end(announce);
  await h.advance(STEERED_NOTICE_QUIET_MS - 1); assert.equal(h.sends.length, 0);
  await h.advance(1);
  assert.equal(h.sends.length, 1, 'one notice per run per person');
  assert.deepEqual([h.sends[0].channelId, h.sends[0].thread, h.sends[0].accountId], ['CFIXTURE1', '1000.001', 'default']);
  assert.equal(h.sends[0].text, '<@UALICE01> your message arrived while I was finishing a background update, so it wasn\'t handled. Please send it again.');
  await h.advance(STEERED_NOTICE_MAX_MS); assert.equal(h.sends.length, 1);
});

test('#329 a queued message whose turn starts late (after relay turns, +40 s) gets no notice', async () => {
  const h = harness();
  await h.start(announce);
  await h.advance(10); h.steered.reachedDispatch(dispatched());
  assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).block, true);
  h.end(announce);
  // Relay turns keep the session busy; each start disarms the quiet window.
  // Each relay ends before the previous quiet window would have expired; the window restarts from it.
  for (let i = 0; i < 4; i++) {
    await h.advance(STEERED_NOTICE_QUIET_MS - 10_000);
    const turn = { ...relay, runId: `relay-${i}` };
    await h.start(turn); await h.advance(5000); h.end(turn);
  }
  await h.advance(10_000);
  // Her queued follow-up starts 40 s+ after the run ended and is a human turn: the notice is cancelled.
  const followup = humanTurn('followup-run');
  await h.start(followup);
  assert.equal(h.runtime.turnKind(followup.runId), 'interactive');
  h.end(followup);
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.equal(h.sends.length, 0);
});

test('#329 a follow-up of hers refused at before_agent_run still counts as reaching her turn', async () => {
  const h = harness();
  h.blocked.add('blocked-run');
  await h.start(announce);
  await h.advance(10); h.steered.reachedDispatch(dispatched());
  await h.runtime.beforeToolCall(stop, toolCtx());
  h.end(announce);
  assert.equal((await h.start(humanTurn('blocked-run'))).outcome, 'block');
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.equal(h.sends.length, 0);
});

test('#329 only a refused stop/change/spawn leads to a notice, never status or other refusals', async () => {
  const h = harness();
  await h.start(announce);
  await h.advance(10); h.steered.reachedDispatch(dispatched());
  const status = await h.runtime.beforeToolCall({ toolName: 'rein_task', params: { action: 'status', task: 'run-1' } }, toolCtx());
  assert.equal(status.blockReason, 'Task control requires a current trusted Slack request.');
  h.end(announce);
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.equal(h.sends.length, 0); assert.equal(h.steered.pendingCount(), 0);
});

test('#329 no authority is widened and unrelated cases keep the plain refusal', async () => {
  const h = harness();
  await h.start(announce);
  // Child output asks for control with no human message during the run.
  assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).blockReason, 'Task control requires a current trusted Slack request.');
  // Only host fields decide: another channel, account, provider, a bot or self, a non-native sender id,
  // a non-user event, a host-internal provenance, or a command turn is never recorded.
  for (const delta of [{ NativeChannelId: 'COTHER01' }, { AccountId: 'other' }, { Provider: 'discord', Surface: 'discord' }, { SenderId: 'alice' },
    { SenderIsBot: true }, { SenderIsSelf: true }, { InboundEventKind: 'room_event' }, { InputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } },
    { CommandSource: 'native', CommandBody: '/status' }, { CommandTurn: { kind: 'text-slash', source: 'text' } }, { CommandBody: '/stop' }])
    h.steered.reachedDispatch(dispatched('UALICE01', delta));
  assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).blockReason, 'Task control requires a current trusted Slack request.');
  // A message from before the run started is not inside it.
  const early = harness();
  early.steered.reachedDispatch(dispatched());
  await early.advance(10); await early.start(announce);
  assert.equal((await early.runtime.beforeToolCall(stop, toolCtx())).blockReason, 'Task control requires a current trusted Slack request.');
  // A human turn is never treated as steered.
  const human = harness();
  const turn = humanTurn('human-run');
  await human.start(turn); await human.advance(5); human.steered.reachedDispatch(dispatched());
  assert.equal(await human.steered.refused({ ...toolCtx(turn) }, { control: true }), undefined);
});

test('#329 a steered non-requester gets exactly one notice; people whose messages were consumed get none', async () => {
  const h = harness();
  // Alice started the task; this is her completion announce. Collaborative steering is the 11.13 default.
  await h.start(announce);
  const hooks = { beforeDispatch: [runStop], replyDispatch: [participationSilent, participationFallback, acknowledgements] };
  await h.advance(5);
  // Consumed before agent dispatch: Carol's chat kept silent by Slack participation, Dan's "@Nori stop" by
  // rein-run-stop, Erin's native fast abort. None reaches the observer.
  assert.equal(await h.inbound(dispatched('UCAROL01', { CommandBody: 'chat: nice work' }), hooks), 'reply_dispatch');
  assert.equal(await h.inbound(dispatched('UDAN0001', { CommandBody: '<@UNORI001> stop' }), hooks), 'before_dispatch');
  assert.equal(await h.inbound(dispatched('UERIN001', { CommandBody: 'stop' }), { ...hooks, fastAbort: true }), 'fast_abort');
  // Frank's native slash command reaches dispatch but is resolved as a command, never a turn: not recorded.
  assert.equal(await h.inbound(dispatched('UFRANK01', { CommandSource: 'native', CommandBody: '/status' }), hooks), 'agent');
  // Bob, not the requester, asks to stop; it reaches dispatch and is steered into Alice's announce run.
  await h.advance(5);
  assert.equal(await h.inbound(dispatched('UBOB0001'), hooks), 'agent');
  assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).block, true);
  assert.equal((await h.runtime.beforeToolCall({ toolName: 'rein_task', params: { action: 'change', task: 'run-1', goal: 'g', criteria: 'c' } }, toolCtx())).block, true);
  h.end(announce);
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.deepEqual(h.sends.map(send => send.text.slice(0, 11)), ['<@UBOB0001>'], 'exactly one notice, for the steered person only');
});

test('#329 a collected follow-up turn without a sender cancels every pending notice in the session (fail-safe miss)', async () => {
  const h = harness();
  await h.start(announce);
  await h.advance(5); h.steered.reachedDispatch(dispatched('UBOB0001')); h.steered.reachedDispatch(dispatched('UCAROL01'));
  assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).block, true);
  assert.equal(h.steered.pendingCount(), 2);
  h.end(announce);
  // 11.13 queue/drain.ts resolveCollectedRun: one user turn for several senders, with no sender.
  await h.start({ ...humanTurn('collected-run'), senderId: undefined, channelContext: undefined });
  assert.equal(h.steered.pendingCount(), 0);
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.equal(h.sends.length, 0);
  // A sender-less host event turn (not trigger user) cancels nothing.
  const other = harness();
  await other.start(announce);
  await other.advance(5); other.steered.reachedDispatch(dispatched('UBOB0001'));
  await other.runtime.beforeToolCall(stop, toolCtx());
  other.end(announce);
  await other.start({ ...relay, runId: 'relay-after' });
  assert.equal(other.steered.pendingCount(), 1);
});

// #363 may set messages.queue.allowCollaborativeSteering: false. Then 11.13 steers only the run's own requester:
// another sender hits requester-mismatch and falls back to a queued follow-up (agent-runner-steer-adoption.ts,
// collaborativeSteeringFallback defaults to follow-up). That follow-up is that person's own human turn.
test('#329 with collaborative steering off, a queued non-requester gets no notice, even late or refused', async () => {
  for (const variant of ['late', 'refused']) {
    const h = harness();
    await h.start(announce);
    // Bob's stop reaches dispatch, but 11.13 queues it behind the announce run. The run refuses task
    // control on its own (from child output), so Bob is a candidate until his own turn arrives.
    await h.advance(5); h.steered.reachedDispatch(dispatched('UBOB0001'));
    assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).block, true);
    h.end(announce);
    // Relay turns keep the session busy before his follow-up starts.
    for (let i = 0; i < 3; i++) {
      await h.advance(STEERED_NOTICE_QUIET_MS - 10_000);
      const turn = { ...relay, runId: `relay-${variant}-${i}` };
      await h.start(turn); await h.advance(5000); h.end(turn);
    }
    if (variant === 'refused') h.blocked.add('bob-followup');
    await h.start(humanTurn('bob-followup', 'UBOB0001'));
    await h.advance(STEERED_NOTICE_MAX_MS);
    assert.equal(h.sends.length, 0, variant);
  }
});

test('#329 with collaborative steering off, the requester\'s own steered request still gets exactly one notice', async () => {
  const h = harness();
  // Alice started the task; her stop matches the announce run's requester, so 11.13 still steers it.
  await h.start(announce);
  await h.advance(5); h.steered.reachedDispatch(dispatched('UALICE01'));
  // Bob's message reaches dispatch too but is queued; his own turn will come.
  h.steered.reachedDispatch(dispatched('UBOB0001'));
  assert.equal((await h.runtime.beforeToolCall(stop, toolCtx())).block, true);
  h.end(announce);
  await h.start(humanTurn('bob-followup', 'UBOB0001')); h.end(humanTurn('bob-followup', 'UBOB0001'));
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.deepEqual(h.sends.map(send => send.text.slice(0, 11)), ['<@UALICE01>']);
});

test('#329 gateway_stop cancels pending notices; a restart loses them', async () => {
  const h = harness();
  await h.start(announce);
  await h.advance(10); h.steered.reachedDispatch(dispatched());
  await h.runtime.beforeToolCall(stop, toolCtx());
  h.end(announce);
  assert.equal(h.steered.pendingCount(), 1);
  h.steered.stop();
  assert.equal(h.steered.pendingCount(), 0);
  await h.advance(STEERED_NOTICE_MAX_MS);
  assert.equal(h.sends.length, 0);
});

test('#329 continuation refuses human-only control from a background turn with the same guidance', async () => {
  const { createTaskContinuation } = await import('../plugins/rein-acp/continuation.mjs');
  const h = harness();
  const continuation = createTaskContinuation({ config: { ...config, continuation: { maxActiveFlows: 16, maxRuntimeMs: 3600000, maxAttempts: 4, maxNoProgress: 2 } },
    tasks: { async: { managedFlows: { bindSession: () => ({ list: async () => [] }) }, runs: { bindSession: () => ({ resolve: async () => undefined }) } }, runs: { bindSession: () => ({}) } },
    subagent: { waitForRun: async () => ({}) }, system: {}, session: { listSessionEntries: () => [] }, authorize: async () => true,
    isNativeChild: () => false, clock: () => 1000, steered: h.steered });
  await h.start(announce);
  await h.advance(10); h.steered.reachedDispatch(dispatched());
  const gate = await continuation.beforeToolCall({ toolName: 'rein_continuation', params: { action: 'stop', flow: 'flow-1' } }, toolCtx());
  assert.equal(gate.block, true); assert.match(gate.blockReason, /^A person's message arrived/);
  const status = await continuation.beforeToolCall({ toolName: 'rein_continuation', params: { action: 'status' } }, { ...toolCtx(), runId: 'unknown-run' });
  assert.match(status.blockReason, /A current authorized continuation turn is required/);
});

test('#329 index.ts wires the steered-request hooks and sends through the host Slack adapter', () => {
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  for (const pattern of [/steered\.humanTurn\(ctx\)/, /const interactive = runtime\.turnKind\(ctx\.runId\) === 'interactive';\n\s+steered\.runStarted\(ctx, \{ human: interactive \}\)/,
    // The observer: lowest-priority reply_dispatch for agent dispatch; it returns nothing, so it never claims.
    /api\.on\('reply_dispatch', event => \{ steered\.reachedDispatch\(event\); stopCutoff\.reachedDispatch\(event\); \}, \{ priority: -1001, eligibleDispatchKinds: \['agent'\] \}\)/,
    /createSteeredRequests\(\{ config, logger: api\.logger, hasControlCommand,/, /steered\.runEnded\(ctx\);\s+stopCutoff\.runEnded\(ctx\);/,
    /await continuation\?\.agentEnd\(event, ctx\);\s+await runtime\.agentEnd\(event, ctx\);/,
    /api\.on\('gateway_stop', async \(event, ctx\) => \{ steered\.stop\(\); await continuation\?\.gatewayStop\(event, ctx\); \}\)/, /outbound\.loadAdapter\('slack'\)/, /adapter\.sendPayload\(/])
    assert.match(source, pattern);
  // The notice never goes through the managed-report transport.
  assert.doesNotMatch(source, /createSteeredRequests\(\{[^}]*transport/);
});

test('#329 the dispatch observer has the lowest reply_dispatch priority of every plugin here', () => {
  const root = new URL('../plugins/', import.meta.url);
  const priorities = [];
  for (const dir of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== 'node_modules')) {
    for (const file of readdirSync(new URL(`${dir.name}/`, root)).filter(name => /\.(ts|mjs)$/.test(name))) {
      const source = readFileSync(new URL(`${dir.name}/${file}`, root), 'utf8');
      for (const match of source.matchAll(/api\.on\('reply_dispatch',[\s\S]*?priority: (-?\d+)/g)) priorities.push({ at: `${dir.name}/${file}`, priority: Number(match[1]) });
    }
  }
  const ours = priorities.filter(item => item.at === 'rein-acp/index.ts');
  // rein-acp registers the #361 observer (-1001) and, since #330, the dispatch guard (-999); the observer is lowest.
  assert.equal(Math.min(...ours.map(item => item.priority)), -1001);
  assert.equal(ours.filter(item => item.priority === -1001).length, 1);
  // Slack participation (200), the router fallback (199) and acknowledgements (-1000) all run before it.
  assert.ok(priorities.length > 1);
  for (const item of priorities.filter(item => !(item.at === 'rein-acp/index.ts' && item.priority === -1001))) assert.ok(item.priority > -1001, JSON.stringify(item));
});

test('every relative module index.ts and its plugin modules import is listed in the package files', () => {
  const dir = new URL('../plugins/rein-acp/', import.meta.url);
  const files = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8')).files;
  const seen = new Set(), queue = ['index.ts'];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    for (const [, spec] of readFileSync(new URL(name, dir), 'utf8').matchAll(/from '\.\/([^']+)'/g)) queue.push(spec);
  }
  for (const name of seen) assert.ok(files.includes(name), `${name} is missing from plugins/rein-acp/package.json files`);
});
