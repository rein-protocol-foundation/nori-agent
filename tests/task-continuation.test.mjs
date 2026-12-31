import { createHash } from 'node:crypto';
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { createTaskContinuation, unescapeFinalReply } from '../plugins/rein-acp/continuation.mjs';
import { link, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRetainedSummaries } from '../plugins/rein-acp/retained-summaries.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { sqliteFlowStoreMode, sqliteFlowBinding } from './fixtures/sqlite-flow-binding.mjs';
import { nativeRunControlMode, nativeRunControlFixture, nativeAwareTest } from './fixtures/native-run-control.mjs';
import { combinedToolTests } from './fixtures/combined-tools.mjs';

// Identical to node:test except in native RunControl mode (see the fixture's skip list).
const test = nativeAwareTest(nodeTest);

const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' },
  continuation: { maxActiveFlows: 16, maxRuntimeMs: 3600000, maxAttempts: 4, maxNoProgress: 2 },
  harnessAgentId: 'codex', cwd: '/tmp/continuation' };
const src = { runId: 'human-run', agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1', sessionId: 'source-session',
  channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1', senderId: 'UALICE01', trigger: 'user' };
const origin = { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1.001' };

function fixture() {
  // CONTINUATION_FLOW_STORE=sqlite runs the same suite on the plugin-owned sqlite FlowStore.
  const sqlite = sqliteFlowStoreMode ? sqliteFlowBinding({ owner: src.sessionKey, origin, clock: () => dependencies.clock() }) : undefined;
  const flows = sqlite?.flows ?? new Map(), native = new Map();
  let member = true, number = 0, runtime, cancellations = 0;
  const copy = value => value && structuredClone(value);
  const binding = sqlite?.binding ?? {
    list: async () => [...flows.values()].map(copy), get: async id => copy(flows.get(id)),
    createManaged: async args => {
      const flow = { ...args, flowId: `flow-${flows.size + 1}`, syncMode: 'managed', ownerKey: src.sessionKey,
        requesterOrigin: origin, revision: 1 };
      flows.set(flow.flowId, flow); return copy(flow);
    },
    runTask: async () => ({ created: true }),
  };
  if (!sqlite) for (const [method, status] of [['setWaiting', 'waiting'], ['fail', 'failed'], ['finish', 'succeeded']]) binding[method] = async args => {
    const flow = flows.get(args.flowId);
    if (flow.revision !== args.expectedRevision) return { applied: false, code: 'revision_conflict' };
    Object.assign(flow, { stateJson: copy(args.stateJson), revision: flow.revision + 1, status,
      ...Object.fromEntries(['currentStep', 'waitJson', 'endedAt'].filter(key => key in args).map(key => [key, copy(args[key])])) });
    return { applied: true, flow: copy(flow) };
  };
  const runs = { resolve: async token => copy([...native.values()].find(task => [task.runId, task.childSessionKey, task.id].includes(token))) };
  const tasks = { async: { managedFlows: { bindSession: () => binding, fromToolContext: () => binding }, runs: { bindSession: () => runs } },
    runs: { bindSession: () => ({ cancel: async args => {
      cancellations++;
      const task = native.get(args.taskId);
      Object.assign(task, { status: 'cancelled', error: 'Cancelled by operator.' });
      return { found: true, cancelled: true, task: copy(task) };
    } }) } };
  // CONTINUATION_RUN_CONTROL=native: run state comes from the spawn ledger and waitForRun, as without native Tasks.
  const nativeRuns = nativeRunControlMode ? nativeRunControlFixture({ ledger: sqlite.flowStore.spawns, native, clock: () => dependencies.clock(),
    waitForRun: args => dependencies.subagent.waitForRun(args) }) : undefined;
  const dependencies = { config, tasks, subagent: { waitForRun: nativeRuns?.waitFromTasks ?? (async () => ({ status: 'error', endedAt: 100 })) },
    session: { listSessionEntries: () => [{ sessionKey: src.sessionKey, entry: { sessionId: src.sessionId } }] },
    system: {}, authorize: async () => member, isNativeChild: () => false, clock: () => 1000,
    ...(sqlite ? { flowStore: sqlite.flowStore } : {}), ...(nativeRuns ? { runControl: nativeRuns.runControl } : {}) };
  const context = { ...src, deliveryContext: origin, requesterSenderId: src.senderId, assertInvocationCurrent() {} };
  const f = { flows, native, tasks, dependencies, context, setMember(value) { member = value; }, cancellations: () => cancellations,
    get runtime() { return runtime; },
    async restart() { runtime = nativeRuns?.wrap(createTaskContinuation(dependencies)) ?? createTaskContinuation(dependencies); await runtime.beforeAgentRun({}, context); },
    async call(args, toolCallId = `call-${++number}`) {
      await runtime.beforeToolCall({ toolName: 'rein_continuation', params: args }, { ...context, toolCallId });
      return (await runtime.toolFactory.create(context).execute(toolCallId, args)).details;
    },
    async prepare() {
      const flow = await f.call({ action: 'begin', goal: 'Compare nonprofit tools', criteria: 'Three tools with sources', runtime: 'subagent' });
      return f.call({ action: 'delegate', flow: flow.flowId, instruction: 'Research the tools' });
    },
    // ACP delegate results carry only the short spawnTask; the full assignment stays in the durable record.
    storedTask: prepared => prepared.task ?? flows.get(prepared.flowId)?.stateJson.attempts.at(-1).task,
    async spawn(prepared, params = {}) {
      const event = { toolName: 'sessions_spawn', params: { task: f.storedTask(prepared), ...params } };
      const ctx = { ...context, toolCallId: `spawn-${++number}` };
      return { gate: await runtime.beforeToolCall(event, ctx), event, ctx };
    },
    async accept(prepared, delta = {}) {
      const spawn = await f.spawn(prepared);
      const task = { id: 'native-task', ownerKey: src.sessionKey, scope: 'session', runtime: 'subagent', runId: 'native-run',
        childSessionKey: 'agent:main:subagent:child', status: 'cancelled', endedAt: 100, title: prepared.task, ...delta };
      native.set(task.id, task);
      await runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: task.runId, childSessionKey: task.childSessionKey } } }, spawn.ctx);
      return task;
    },
  };
  return f;
}

combinedToolTests(test, fixture);

for (const reason of ['missing sender', 'membership unavailable after admission']) {
  test(`continuation begin is denied: ${reason}`, async t => {
    const f = fixture();
    const begin = { action: 'begin', goal: 'Compare tools', criteria: 'Three sources', runtime: 'subagent' };
    const create = t.mock.method(f.tasks.async.managedFlows.bindSession(), 'createManaged');
    if (reason === 'missing sender') {
      delete f.context.senderId;
      delete f.context.requesterSenderId;
      await f.restart();
      const gate = await f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: begin },
        { ...f.context, toolCallId: 'begin' });
      assert.equal(gate.block, true);
    } else {
      await f.restart();
      // The Slack authorizer returns false on a lookup error. Lose confirmation after admission.
      f.setMember(false);
      await assert.rejects(f.call(begin), /rein_continuation_authority_unavailable/);
    }
    assert.equal(create.mock.callCount(), 0);
    assert.equal(f.flows.size, 0);
    assert.equal(f.native.size, 0);
  });
}

// OpenClaw 2026.11.13 runs a human Slack message that arrives during an active run (an ACP relay turn,
// or after steering is refused with model-fallback-changed) as a queued follow-up. Its before_agent_run
// ctx keeps trigger "user", no provenance and the sender, but reports the lowercased session-key peer as
// chatId and drops channelContext.chat. This replays that captured shape.
test('a queued 11.13 Slack follow-up keeps human continuation authority; membership is still rechecked', async () => {
  const { normalizeQueuedTaskTurn } = await import('../plugins/rein-acp/task-loop.mjs');
  const f = fixture(); await f.restart();
  const flow = await f.call({ action: 'begin', goal: 'Compare nonprofit tools', criteria: 'Three tools with sources', runtime: 'subagent' });
  const followup = { ...src, runId: 'followup-run', chatId: 'cfixture1', channelId: 'cfixture1', messageProvider: 'slack',
    channelContext: { sender: { id: src.senderId } } };
  const gate = async (ctx, toolCallId) => f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: { action: 'stop', flow: flow.flowId } },
    { ...f.context, ...ctx, toolCallId });
  // Unnormalized, the follow-up is not a human turn: this is the production refusal.
  await f.runtime.beforeAgentRun({}, followup);
  assert.equal((await gate(followup, 'raw-stop')).block, true);
  const normalized = normalizeQueuedTaskTurn(config, followup);
  assert.equal(normalized.chatId, 'CFIXTURE1');
  await f.runtime.beforeAgentRun({}, normalized);
  assert.equal(await gate(normalized, 'followup-stop'), undefined);
  const stopped = (await f.runtime.toolFactory.create({ ...f.context, ...normalized }).execute('followup-stop', { action: 'stop', flow: flow.flowId })).details;
  assert.ok(stopped.stopRequested, JSON.stringify(stopped));
  // authorize() still decides: a follow-up from a sender who is no longer a member gets nothing.
  f.setMember(false);
  const revoked = normalizeQueuedTaskTurn(config, { ...followup, runId: 'revoked-run' });
  await f.runtime.beforeAgentRun({}, revoked);
  assert.equal((await gate(revoked, 'revoked-stop')).block, true);
  f.setMember(true);
  // A host event turn with the same peer shape is not a human turn and is never renamed.
  const relay = { ...followup, runId: 'relay-run', trigger: 'event', senderId: undefined, channelContext: undefined,
    inputProvenance: { kind: 'internal_system', sourceTool: 'task' } };
  assert.equal(normalizeQueuedTaskTurn(config, relay), relay);
  await f.runtime.beforeAgentRun({}, relay);
  assert.equal((await gate(relay, 'relay-stop')).block, true);
});

test('invalid native task names leave launch custody prepared and permit one corrected spawn', async () => {
  const f = fixture(); await f.restart(); const prepared = await f.prepare();
  for (const taskName of ['GrantResearch', 'all', 'last', 'bad handle', 'a'.repeat(65)]) {
    for (const compact of [false, true]) {
      const params = { task: prepared.task, taskName }, event = compact
        ? { toolName: 'tool_call', params: { id: 'openclaw:core:sessions_spawn', args: params } }
        : { toolName: 'sessions_spawn', params };
      const gate = await f.runtime.beforeToolCall(event, { ...f.context, toolCallId: `invalid-${taskName}` });
      assert.equal(gate.block, true); assert.match(gate.blockReason, /remains prepared/);
      assert.equal(f.flows.get(prepared.flowId).stateJson.phase, 'prepared');
    }
  }
  await f.restart();
  assert.equal((await f.spawn(prepared, { taskName: 'grant_research' })).gate.block, undefined);
  assert.equal(f.flows.get(prepared.flowId).stateJson.phase, 'launching');
  assert.equal((await f.spawn(prepared, { taskName: 'grant_research' })).gate.block, true);
});

test('restart provisional cancellation needs native cancel confirmation, then durable review permits a bounded supplement', async () => {
  const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  await f.restart(); const prepared = await f.prepare();
  await f.accept(prepared, { error: 'Subagent run killed.' });
  assert.equal(f.cancellations(), 1);
  const saved = f.flows.get(prepared.flowId).stateJson;
  assert.equal(saved.attempts[0].settlement.source, 'native_cancel');
  const deadline = saved.deadlineAt;
  await f.restart();
  const reviewed = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
    outcome: 'continue', evidence: 'Interrupted before research completed', gaps: 'Three sourced comparisons', effects: 'none', progress: false });
  assert.equal(reviewed.phase, 'ready'); assert.equal(f.cancellations(), 1);
  const supplement = await f.call({ action: 'delegate', flow: prepared.flowId, instruction: 'Complete the missing comparisons' });
  assert.equal(supplement.attempts.length, 2); assert.equal(supplement.deadlineAt, deadline);
  assert.equal((await f.spawn(supplement)).gate.block, undefined);
});

test('persisted strong wait evidence remains usable after native wait cache expires', async () => {
  const f = fixture(); await f.restart(); const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Three sourced tools' });
  assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement.source, 'native_wait');
  f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  await f.restart();
  const reviewed = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'All three tools and sources verified', effects: 'none', progress: true });
  assert.equal(reviewed.phase, 'complete'); assert.equal(f.cancellations(), 0);
});

const terminalWait = (overrides = {}) => ({ runId: 'native-run', status: 'ok', startedAt: 10, endedAt: 100,
  stopReason: 'stop', livenessState: 'working', terminalReceipt: { runId: 'native-run', sessionId: 'child-session',
    turnId: 'child-terminal-turn', terminalDisposition: 'visible', successfulToolNames: ['web_search'] },
  terminalReply: { disposition: 'visible', text: 'Three sourced nonprofit tools' }, ...overrides });

test('published exact-run receipt settles successful native work despite stale working liveness', async () => {
  for (const disposition of ['visible', 'silent', 'empty']) {
    const f = fixture(), wait = terminalWait();
    if (disposition !== 'visible') {
      wait.terminalReceipt.terminalDisposition = 'not-visible';
      wait.terminalReply = { disposition };
    }
    f.dependencies.subagent.waitForRun = async () => wait;
    await f.restart(); const prepared = await f.prepare();
    await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Three sourced tools' });
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement.source, 'native_terminal_receipt');
    // The receipt was persisted; subsequent process-local wait cache loss cannot
    // strand the completed attempt or trigger another native launch.
    f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
    await f.restart();
    const reviewed = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'All three tools and sources verified', effects: 'none', progress: true });
    assert.equal(reviewed.phase, 'complete'); assert.equal(f.cancellations(), 0);
    assert.equal(reviewed.report.delivery, 'pending_or_uncertain');
    assert.equal((await f.spawn(prepared)).gate.block, true);
  }
});

test('complete review rejects every nonempty gaps value without consuming review or budgets, then accepts a correction', async () => {
  for (const correctedGaps of [undefined, '', '   ']) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Three sourced tools' });
    f.flows.get(prepared.flowId).stateJson.noProgress = 1;
    const before = structuredClone(f.flows.get(prepared.flowId));
    const review = { action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'All requested comparisons are present', effects: 'none', progress: true };
    for (const gaps of ['无未完成项；各国用户上限、验证合作方、审核时长与免费升级期限均标为未知。', 'none', 'No gaps', 'Missing sources']) {
      await assert.rejects(f.call({ ...review, gaps }), /omit gaps or use an empty string.*choose outcome=continue/);
      assert.deepEqual(f.flows.get(prepared.flowId), before);
    }
    await f.restart();
    const corrected = await f.call({ ...review, ...(correctedGaps === undefined ? {} : { gaps: correctedGaps }) });
    assert.equal(corrected.phase, 'complete'); assert.equal(corrected.nativeStatus, 'succeeded');
    assert.equal(corrected.noProgress, 0); assert.equal(corrected.attempts.length, 1);
    assert.equal(corrected.deadlineAt, before.stateJson.deadlineAt);
    assert.equal(corrected.report.gaps, null); assert.equal(corrected.report.outcome, 'complete');
  }
});

test('unsupported complete outcomes leave review intact for a truthful blocked or continuing review', async () => {
  for (const variation of ['unknown-effects', 'failed', 'cancelled', 'blocked']) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    await f.accept(prepared, { status: ['failed', 'cancelled'].includes(variation) ? variation : 'succeeded',
      terminalSummary: 'Available partial result', ...(variation === 'blocked' ? { terminalOutcome: 'blocked' } : {}) });
    const before = structuredClone(f.flows.get(prepared.flowId));
    const review = { action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
      evidence: 'Available result only', effects: variation === 'unknown-effects' ? 'unknown' : 'none', progress: true };
    await assert.rejects(f.call(review), /complete_effects_unknown|complete_native_outcome_invalid/);
    assert.deepEqual(f.flows.get(prepared.flowId), before);
    assert.equal(before.stateJson.phase, 'review'); assert.equal(before.stateJson.report, null);
    const corrected = await f.call({ ...review, outcome: 'blocked', gaps: 'Completion cannot be established' });
    assert.equal(corrected.phase, variation === 'unknown-effects' ? 'outcome_unknown' : 'limited');
    assert.equal(corrected.report.outcome, 'blocked'); assert.equal(corrected.nativeStatus, 'failed');
  }
});

test('working liveness still blocks mismatched, partial, yielded and unpublished terminal receipts', async () => {
  const cases = [
    { runId: 'foreign-run' }, { status: 'pending' }, { status: 'timeout' }, { status: 'error' },
    { endedAt: undefined }, { yielded: true }, { pendingError: true }, { stopReason: 'sessions_yield' },
    { livenessState: 'blocked' }, { terminalReceipt: undefined }, { terminalReply: undefined },
    { terminalReply: { disposition: 'visible', text: '' } }, { terminalReply: { disposition: 'silent' } },
    ...[{ runId: 'foreign-run' }, { sessionId: '' }, { turnId: '' }, { terminalDisposition: 'not-visible' }]
      .map(receipt => ({ terminalReceipt: { ...terminalWait().terminalReceipt, ...receipt } })),
  ];
  for (const overrides of cases) {
    const f = fixture(); f.dependencies.subagent.waitForRun = async () => terminalWait(overrides);
    await f.restart(); const prepared = await f.prepare();
    await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Three sourced tools' });
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'Available result', effects: 'none', progress: true }), /run_not_settled/);
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement, undefined);
    assert.equal((await f.spawn(prepared)).gate.block, true);
    assert.equal(f.cancellations(), 0);
  }
  for (const task of [{ status: 'running' }, { status: 'failed' }, { status: 'cancelled' }, { status: 'succeeded', endedAt: undefined }]) {
    const f = fixture(); f.dependencies.subagent.waitForRun = async () => terminalWait();
    await f.restart(); const prepared = await f.prepare(); await f.accept(prepared, task);
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'Only a receipt', effects: 'none' }), /current_scope_review_required|run_not_settled/);
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement, undefined);
  }
});

test('failed, incomplete and mismatched cancellation cannot establish durable settlement', async () => {
  for (const cancellation of ['failed', 'throws', 'provisional', 'foreign-receipt', 'missing-endedAt']) {
    const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
    f.tasks.runs.bindSession = () => ({ cancel: async () => {
      const task = f.native.get('native-task');
      if (cancellation === 'throws') throw Error('transport lost');
      if (cancellation === 'failed') return { found: true, cancelled: false, reason: 'descendant still active' };
      if (!['provisional', 'foreign-receipt'].includes(cancellation)) task.error = 'Cancelled by operator.';
      if (cancellation === 'missing-endedAt') delete task.endedAt;
      return { found: true, cancelled: true, task: { ...task, ...(cancellation === 'foreign-receipt' ? { runId: 'other-run' } : {}) } };
    } });
    await f.restart(); const prepared = await f.prepare(); await f.accept(prepared, { error: 'Subagent run killed.' });
    await f.restart();
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'continue', evidence: 'No settled execution proof', gaps: 'Research incomplete', effects: 'none' }), /run_not_settled/);
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement, undefined);
    assert.equal((await f.spawn(prepared)).gate.block, true);
  }
});

test('native success committed during drain survives restart before review or wait proof is saved', async () => {
  for (const observation of [undefined, { status: 'timeout' }, { runId: 'native-run', status: 'timeout' }]) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    const task = await f.accept(prepared, { status: 'running', endedAt: undefined });
    // The native execution owner commits success during drain. No parent status
    // or review runs before the process ends, and the new wait cache is empty.
    Object.assign(task, { status: 'succeeded', endedAt: 100, terminalSummary: null, terminalOutcome: null });
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement, undefined);
    f.dependencies.subagent.waitForRun = async () => observation;
    await f.restart();
    const reviewed = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'continue',
      evidence: 'Native execution ended; comparison still needs eligibility', gaps: 'Eligibility evidence', effects: 'none', progress: true });
    assert.equal(reviewed.phase, 'ready'); assert.equal(reviewed.attempts[0].settlement.source, 'native_succeeded_record');
    const supplement = await f.call({ action: 'delegate', flow: prepared.flowId, instruction: 'Supply the missing eligibility evidence' });
    const launch = await f.spawn(supplement);
    Object.assign(task, { runId: 'supplement-run', childSessionKey: 'agent:main:subagent:supplement', terminalSummary: 'Eligibility verified' });
    await f.runtime.afterToolCall({ ...launch.event, result: { details: { status: 'accepted', runId: task.runId, childSessionKey: task.childSessionKey } } }, launch.ctx);
    f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
    const complete = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
      evidence: 'All requested criteria verified across retained results and supplement', effects: 'none', progress: true });
    assert.equal(complete.phase, 'complete'); assert.equal(complete.attempts.length, 2);
    assert.equal(complete.deadlineAt, reviewed.deadlineAt); assert.equal(f.cancellations(), 0);
  }
});

test('durable native success can complete directly without relaunch while retaining scope and effects guards', async () => {
  const f = fixture(); await f.restart(); const prepared = await f.prepare();
  const task = await f.accept(prepared, { status: 'running', endedAt: undefined });
  Object.assign(task, { status: 'succeeded', endedAt: 100, terminalSummary: null, terminalOutcome: null });
  f.dependencies.subagent.waitForRun = async () => ({ runId: task.runId, status: 'timeout' });
  await f.restart();
  const review = { action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Native result meets all current criteria', effects: 'none', progress: true };
  await assert.rejects(f.call({ ...review, scopeRevision: 2 }), /current_scope_review_required/);
  await assert.rejects(f.call({ ...review, effects: 'unknown' }), /complete_effects_unknown/);
  assert.equal(f.flows.get(prepared.flowId).stateJson.phase, 'review');
  const complete = await f.call(review);
  assert.equal(complete.phase, 'complete'); assert.equal(complete.attempts.length, 1);
  assert.equal(complete.attempts[0].settlement.source, 'native_succeeded_record');
  assert.equal(complete.report.delivery, 'pending_or_uncertain');
  assert.equal((await f.spawn(prepared)).gate.block, true); assert.equal(f.cancellations(), 0);
});

test('durable success never overrides contradictory wait evidence or unbound native task backing', async () => {
  for (const wait of [{ status: 'pending' }, { status: 'error' }, { status: 'timeout', yielded: true },
    { status: 'timeout', pendingError: true }, { status: 'timeout', livenessState: 'working' },
    { status: 'timeout', livenessState: 'paused' }, { status: 'timeout', timeoutPhase: 'queue' },
    { status: 'timeout', providerStarted: true }, { status: 'timeout', startedAt: 10 },
    { status: 'timeout', error: 'retry pending' }, { status: 'timeout', runId: 'other-run' }]) {
    const f = fixture(); f.dependencies.subagent.waitForRun = async () => wait;
    await f.restart(); const prepared = await f.prepare(); await f.accept(prepared, { status: 'succeeded' });
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'Only a conflicting native projection', effects: 'none' }), /run_not_settled/);
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement, undefined);
  }
  for (const patch of [{ status: 'failed' }, { status: 'lost' }, { status: 'cancelled' }, { endedAt: undefined },
    { ownerKey: 'agent:main:other' }, { childSessionKey: 'agent:main:subagent:foreign' }, { runtime: 'acp' }]) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    const task = await f.accept(prepared, { status: 'running', endedAt: undefined });
    Object.assign(task, { status: 'succeeded', endedAt: 100 }, patch);
    f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
    await f.restart();
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'No bound durable success proof', effects: 'none' }), /run_not_settled|current_scope_review_required/);
    assert.equal(f.flows.get(prepared.flowId).stateJson.attempts[0].settlement, undefined);
  }
});

test('persisted native cancellation closes the crash gap before Flow settlement receipt is written', async () => {
  const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  await f.restart(); const prepared = await f.prepare(); await f.accept(prepared, { error: 'Subagent run killed.' });
  // Native cancel committed, but the process died before our Flow write.
  delete f.flows.get(prepared.flowId).stateJson.attempts[0].settlement;
  await f.restart();
  const reviewed = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
    outcome: 'continue', evidence: 'Native run tree is cancelled', gaps: 'Missing research', effects: 'none' });
  assert.equal(reviewed.phase, 'ready');
  assert.equal(reviewed.attempts[0].settlement.source, 'native_cancel_record');
  assert.equal(f.cancellations(), 1);
});

test('terminal task status and yielded, pending or unavailable wait results never suffice alone', async () => {
  for (const wait of [{ status: 'timeout' }, { status: 'pending' }, { status: 'error' },
    { status: 'error', endedAt: 100, yielded: true }, { status: 'error', endedAt: 100, pendingError: true },
    { status: 'ok', endedAt: 100, livenessState: 'blocked' }]) {
    const f = fixture(); f.dependencies.subagent.waitForRun = async () => wait;
    await f.restart(); const prepared = await f.prepare(); await f.accept(prepared);
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'continue', evidence: 'Only terminal task projection', gaps: 'Missing research', effects: 'none' }), /run_not_settled/);
    assert.equal(f.cancellations(), 0);
  }
});

test('missing receipt and arbitrary native errors remain uncertain across restart', async () => {
  for (const result of [undefined, { details: { status: 'error', error: 'network failure after acceptance' } }]) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    const spawn = await f.spawn(prepared);
    await f.runtime.afterToolCall({ ...spawn.event, result }, spawn.ctx);
    await f.restart();
    assert.equal((await f.call({ action: 'status', flow: prepared.flowId })).phase, 'outcome_unknown');
    assert.equal((await f.spawn(prepared)).gate.block, true);
  }
});

test('M1 preserves tools for verified current managed cancellation but keeps stopped and old scopes report-only', async () => {
  for (const variation of ['current', 'stopped', 'old-scope', 'foreign-run', 'revoked', 'disabled']) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare(), task = await f.accept(prepared);
    const state = f.flows.get(prepared.flowId).stateJson;
    if (variation === 'stopped') state.stopRequested = { at: 1000, reason: 'stop' };
    if (variation === 'old-scope') state.scopeRevision++;
    if (variation === 'foreign-run') state.attempts.at(-1).runId = 'different-run';
    if (variation === 'revoked') f.setMember(false);
    await f.restart();
    const loop = createTaskLoop({ ...f.dependencies,
      isCurrentContinuation: variation === 'disabled' ? undefined : (native, ctx) => f.runtime.isCurrentAttempt(native, ctx) });
    const completion = { ...src, runId: 'completion', trigger: 'heartbeat', senderId: undefined,
      inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: task.childSessionKey } };
    // The real host builds the prompt before the run-admission hook.
    const prompt = await loop.beforePromptBuild({}, completion);
    await loop.beforeAgentRun({}, completion);
    const gate = await loop.beforeToolCall({ toolName: 'rein_continuation', params: { action: 'status' } }, completion);
    if (variation === 'current') { assert.equal(prompt.toolsAllow, undefined); assert.equal(gate, undefined); }
    else { assert.deepEqual(prompt.toolsAllow, []); assert.equal(gate.block, true); }
  }
});

test('stop records failed and pending cancellation across restart, then confirms actual settlement', async () => {
  for (const failure of ['refused', 'throws', 'accepted', 'finalizing']) {
    const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
    f.tasks.runs.bindSession = () => ({ cancel: async () => {
      if (failure === 'throws') throw Error('unavailable');
      return { found: true, cancelled: failure === 'accepted', reason: failure === 'finalizing' ? 'Subagent completion is still being finalized.' : 'Native work still active' };
    } });
    await f.restart(); const p = await f.prepare();
    const task = await f.accept(p, { status: 'running', endedAt: undefined });
    const stopped = await f.call({ action: 'stop', flow: p.flowId });
    assert.equal(stopped.phase, 'cancellation_pending');
    assert.equal(stopped.attempts[0].cancellation.status, ['accepted', 'finalizing'].includes(failure) ? 'pending' : 'failed');
    assert.ok(stopped.stopRequested); assert.equal(stopped.attempts[0].settlement, undefined);
    await f.restart();
    await assert.rejects(f.call({ action: 'delegate', flow: p.flowId, instruction: 'Do more' }), /not_ready/);
    assert.equal((await f.spawn(p)).gate.block, true);
    Object.assign(task, { status: 'cancelled', endedAt: 1200, error: 'Cancelled by operator.' });
    const terminal = (await f.call({ action: 'status' })).flows[0];
    assert.equal(terminal.phase, 'stopped'); assert.equal(terminal.attempts[0].cancellation.status, 'confirmed');
    assert.equal(terminal.deadlineAt, stopped.deadlineAt); assert.equal(terminal.attempts.length, 1);
    Object.assign(task, { status: 'succeeded', terminalSummary: 'Late result' });
    const late = await f.call({ action: 'review', flow: p.flowId, scopeRevision: 1, outcome: 'complete', evidence: 'late', effects: 'none' });
    assert.equal(late.operation, 'terminal_no_restart'); assert.equal(late.phase, 'stopped');
  }
});

test('changed scope rejects old late success, retains budgets, and permits only the new assignment', async () => {
  const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  f.tasks.runs.bindSession = () => ({ cancel: async () => ({ cancelled: false, reason: 'Still executing' }) });
  await f.restart(); const p = await f.prepare(); const task = await f.accept(p, { status: 'running', endedAt: undefined });
  const changed = await f.call({ action: 'change', flow: p.flowId, goal: 'Compare local grants', criteria: 'Two local grants' });
  assert.equal(changed.scopeRevision, 2); assert.equal(changed.phase, 'cancellation_pending');
  await f.restart();
  Object.assign(task, { status: 'succeeded', endedAt: 1500, terminalSummary: 'OLD three tools' });
  const status = (await f.call({ action: 'status' })).flows[0];
  assert.equal(status.phase, 'ready'); assert.equal(status.goal, 'Compare local grants');
  assert.equal(status.attempts[0].cancellation.status, 'not_needed');
  for (const scopeRevision of [1, 2]) await assert.rejects(f.call({ action: 'review', flow: p.flowId,
    scopeRevision, outcome: 'complete', evidence: 'Old result', effects: 'none' }), /current_scope_review_required/);
  assert.equal((await f.spawn(p)).gate.block, true);
  const next = await f.call({ action: 'delegate', flow: p.flowId, instruction: 'Find two local grants' });
  assert.equal(next.attempts.length, 2); assert.equal(next.deadlineAt, p.deadlineAt);
  assert.match(next.task, /scope revision 2/); assert.match(next.task, /Compare local grants/);
  assert.equal((await f.spawn(next)).gate.block, undefined);
});

test('change history survives restart, replay and late settlement only in authorized detail', async t => {
  const f = fixture(); f.dependencies.retainedSummaries = await actualSummaryStore(t);
  let cancels = 0, now = 1000;
  f.dependencies.clock = () => now;
  f.tasks.runs.bindSession = () => ({ cancel: async () => { cancels++; return { cancelled: false }; } });
  await f.restart(); const p = await f.prepare(), flow = p.flowId;
  const task = await f.accept(p, { status: 'running', endedAt: undefined });
  const request = { action: 'change', flow, goal: 'New goal', criteria: 'New criteria', scopeRevision: 1, reason: '  private rationale  ' };
  const detail = () => f.call({ action: 'status', flow });
  const hidden = value => assert.doesNotMatch(JSON.stringify(value), /private rationale|changeHistory/);
  const changed = await f.call(request, 'trusted-call');
  hidden(changed); assert.equal(changed.phase, 'cancellation_pending');
  now = 1100; await f.restart();
  hidden(f.runtime.beforePromptBuild({}, f.context) ?? {});
  const before = [cancels, f.flows.get(flow).revision];
  assert.equal((await f.call(request, 'trusted-call')).operation, 'change_replay');
  await assert.rejects(f.call({ ...request, reason: 'different' }, 'trusted-call'), /request_conflict/);
  assert.deepEqual([cancels, f.flows.get(flow).revision], before);
  const pending = await detail();
  assert.equal(pending.goal, p.goal);
  const [record] = pending.changeHistory;
  assert.match(record.requestRef, /^[a-f0-9]{64}$/);
  assert.deepEqual(record, { fromRevision: 1, toRevision: 2, requestedAt: 1000, status: 'requested',
    requestRef: record.requestRef, reason: 'private rationale' });
  await assert.rejects(f.call({ action: 'delegate', flow, instruction: 'too early' }), /not_ready/);
  hidden(await f.call({ action: 'active' })); hidden(await f.call({ action: 'status' }));
  now = 1600; Object.assign(task, { status: 'succeeded', endedAt: 1500, terminalSummary: 'OLD' });
  const effective = await detail();
  assert.equal(effective.goal, request.goal);
  assert.deepEqual(effective.changeHistory, [{ ...record, status: 'effective', resolvedAt: now }]);
  hidden(await f.call({ action: 'change', flow, goal: 'Final goal', criteria: 'Final criteria' }));
  await f.restart(); hidden(await f.call(request, 'trusted-call'));
  const final = await detail();
  assert.equal(final.scopeRevision, 3); assert.equal(final.goal, 'Final goal');
  assert.equal(final.changeHistory.length, 2); assert.equal(final.changeHistory[1].status, 'effective');
  assert.equal(final.changeHistory[1].reason, undefined); assert.equal(final.attempts.length, 1);
  assert.equal(final.attempts[0].nativeStatus, 'succeeded'); assert.equal(final.deadlineAt, p.deadlineAt);
  const human = { ...f.context };
  Object.assign(f.context, { runId: 'background', trigger: 'heartbeat', senderId: undefined, requesterSenderId: undefined,
    inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } });
  await f.runtime.beforeAgentRun({}, f.context);
  hidden(await detail());
  await assert.rejects(f.call(request), /human_control_required/);
  Object.assign(f.context, human, { inputProvenance: undefined });
  hidden(await f.call({ action: 'delegate', flow, instruction: 'Do final work' }));
  hidden(await f.call({ action: 'stop', flow }));
  f.flows.clear(); await f.restart();
  await assert.rejects(detail(), /unavailable/);
  const saved = await f.call({ action: 'read_summary', flow });
  assert.equal(saved.summary.goal, 'Final goal'); hidden(saved);
});

test('change history distinguishes superseded and stopped requests after late success', async () => {
  const f = fixture(); f.tasks.runs.bindSession = () => ({ cancel: async () => ({ cancelled: false }) });
  await f.restart(); const p = await f.prepare(), flow = p.flowId;
  const task = await f.accept(p, { status: 'running', endedAt: undefined });
  for (const goal of ['First', 'Second']) await f.call({ action: 'change', flow, goal, criteria: goal, reason: goal });
  await f.call({ action: 'stop', flow }); await f.restart();
  Object.assign(task, { status: 'succeeded', endedAt: 1200, terminalSummary: 'Old work' });
  const detail = await f.call({ action: 'status', flow });
  assert.deepEqual(detail.changeHistory.map(r => [r.fromRevision, r.toRevision, r.status, r.reason]),
    [[1, 2, 'superseded', 'First'], [2, 3, 'stopped', 'Second']]);
  assert.equal(detail.phase, 'stopped'); assert.equal(detail.goal, p.goal); assert.equal(detail.pendingChange, null);
  assert.equal(detail.attempts.length, 1); assert.equal(f.native.size, 1); assert.equal((await f.spawn(p)).gate.block, true);
});

test('change history records withdrawal when stop first observes the old run has settled', async () => {
  const f = fixture(); f.tasks.runs.bindSession = () => ({ cancel: async () => ({ cancelled: false }) });
  await f.restart(); const p = await f.prepare(), flow = p.flowId;
  const task = await f.accept(p, { status: 'running', endedAt: undefined });
  await f.call({ action: 'change', flow, goal: 'Withdrawn', criteria: 'Unused' });
  Object.assign(task, { status: 'succeeded', endedAt: 1200 });
  await f.call({ action: 'stop', flow });
  const detail = await f.call({ action: 'status', flow });
  assert.equal(detail.changeHistory[0].status, 'stopped');
  assert.equal(detail.goal, p.goal); assert.equal(detail.phase, 'stopped');
  assert.equal(detail.attempts[0].nativeStatus, 'succeeded');
});

test('change history and intent share one revision fence, including denial, failed writes and races', async () => {
  const f = fixture(); await f.restart(); const { flowId: flow } = await f.prepare();
  const binding = f.tasks.async.managedFlows.bindSession(), save = binding.setWaiting;
  const request = { action: 'change', flow, goal: 'Grant', criteria: 'Eligible', reason: 'Grant', scopeRevision: 1 };
  const before = structuredClone(f.flows.get(flow));
  for (const reason of [' ', 1, 'x'.repeat(513)]) await assert.rejects(f.call({ ...request, reason }), /invalid_reason/);
  await f.call({ action: 'status', flow, reason: 'ignored' });
  f.setMember(false); await assert.rejects(f.call(request), /authority_unavailable/); f.setMember(true);
  binding.setWaiting = async () => { throw Error('failed write'); };
  await assert.rejects(f.call(request), /failed write/);
  assert.deepEqual(f.flows.get(flow), before);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  binding.setWaiting = async args => {
    if (args.stateJson.pendingChange?.goal === 'Grant') { entered.resolve(); await release.promise; }
    return save(args);
  };
  const loser = f.call(request); await entered.promise;
  try { await f.call({ ...request, goal: 'Won', reason: 'Winner' }); } finally { release.resolve(); }
  await assert.rejects(loser, /revision_conflict/);
  await assert.rejects(f.call(request), /revision_conflict/);
  const detail = await f.call({ action: 'status', flow });
  assert.deepEqual(detail.changeHistory.map(r => r.reason), ['Winner']);
  assert.equal(detail.scopeRevision, 2); assert.equal(detail.goal, 'Won'); assert.equal(f.native.size, 0);
  f.setMember(false); await assert.rejects(f.call({ action: 'status', flow }), /authority_unavailable/);
});

test('change history trims oldest entries and never fabricates reasons for legacy pending changes', async () => {
  const f = fixture(); await f.restart();
  const { flowId: flow } = await f.call({ action: 'begin', goal: 'Original', criteria: 'Initial', runtime: 'subagent' });
  const state = f.flows.get(flow).stateJson;
  Object.assign(state, { scopeRevision: 2, pendingChange: { goal: 'Legacy', criteria: 'Legacy' },
    stopRequested: { at: 900, reason: 'change' }, phase: 'cancellation_pending' });
  const legacy = await f.call({ action: 'status', flow });
  assert.equal(legacy.goal, 'Legacy'); assert.equal(legacy.changeHistory, undefined);
  for (let i = 0; i < 18; i++) await f.call({ action: 'change', flow, goal: 'Goal ' + i, criteria: 'Current', reason: 'x'.repeat(512) });
  const detail = await f.call({ action: 'status', flow });
  assert.equal(detail.changeHistoryTrimmed, 2); assert.equal(detail.changeHistory.length, 16);
  assert.equal(detail.changeHistory[0].fromRevision, 4); assert.equal(detail.changeHistory.at(-1).toRevision, 20);
  assert.equal(detail.attempts.length, 0);
});

test('stop between native admission and receipt retains intent and cancels the accepted work', async () => {
  const f = fixture(); await f.restart(); const p = await f.prepare(); const spawn = await f.spawn(p);
  const stopped = await f.call({ action: 'stop', flow: p.flowId });
  assert.equal(stopped.phase, 'outcome_unknown'); assert.ok(stopped.stopRequested);
  f.native.set('late-task', { id: 'late-task', ownerKey: src.sessionKey, scope: 'session', runtime: 'subagent',
    runId: 'late-run', childSessionKey: 'late-child', status: 'running', endedAt: 100 });
  await f.runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: 'late-run', childSessionKey: 'late-child' } } }, spawn.ctx);
  const status = await f.call({ action: 'status', flow: p.flowId });
  assert.equal(status.phase, 'stopped'); assert.equal(f.cancellations(), 1);
  assert.equal(status.attempts[0].cancellation.status, 'confirmed');
  assert.equal((await f.spawn(p)).gate.block, true);
});

test('pre-admission stop or deadline releases known-unlaunched custody without fabricating unknown effects', async () => {
  for (const race of ['stop', 'deadline']) {
    const f = fixture(); await f.restart(); const p = await f.prepare();
    const original = f.dependencies.authorize; let raced = false, now = 1000;
    f.dependencies.clock = () => now;
    f.dependencies.authorize = async source => {
      if (!raced && f.flows.get(p.flowId).stateJson.attempts[0].phase === 'launching') {
        raced = true;
        if (race === 'stop') await f.call({ action: 'stop', flow: p.flowId });
        else now = p.deadlineAt - 500;
      }
      return original(source);
    };
    await f.restart();
    const spawn = await f.spawn(p);
    assert.equal(spawn.gate.block, true);
    const status = f.flows.get(p.flowId).stateJson;
    assert.equal(status.phase, 'stopped'); assert.ok(status.stopRequested);
    assert.equal(status.attempts[0].runId, undefined); assert.equal(f.cancellations(), 0);
  }
});

test('prepared deadlines and unknown external effects survive restart without a new attempt', async () => {
  for (const variation of ['deadline', 'effects', 'missing-backing']) {
    const f = fixture(); let now = 1000; f.dependencies.clock = () => now;
    await f.restart(); const p = await f.prepare();
    if (variation === 'deadline') now = p.deadlineAt;
    else {
      const task = await f.accept(p, { status: 'succeeded', terminalSummary: 'Effect may have occurred' });
      if (variation === 'missing-backing') f.native.delete(task.id);
      else await f.call({ action: 'review', flow: p.flowId, scopeRevision: 1, outcome: 'blocked',
        evidence: 'No external receipt', gaps: 'Reconcile effect', effects: 'unknown' });
    }
    await f.restart();
    const status = (await f.call({ action: 'status' })).flows[0];
    assert.equal(status.phase, variation === 'deadline' ? 'stopped' : 'outcome_unknown');
    assert.equal(status.deadlineAt, p.deadlineAt); assert.equal(status.attempts.length, 1);
    assert.equal((await f.spawn(p)).gate.block, true);
  }
});

test('restart recovery groups authorized same-audience tasks and excludes foreign or changed sessions', async () => {
  const f = fixture(), events = [], wakes = [];
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat: ctx => wakes.push(ctx) };
  await f.restart(); const first = await f.prepare(), second = await f.prepare();
  const foreign = structuredClone(f.flows.get(first.flowId)); foreign.flowId = 'foreign'; foreign.requesterOrigin.to = 'channel:OTHER';
  f.flows.set(foreign.flowId, foreign);
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(events.length, 1); assert.equal(wakes.length, 1);
  assert.ok(events[0].text.includes(first.flowId) && events[0].text.includes(second.flowId));
  assert.ok(!events[0].text.includes('foreign'));
  f.dependencies.session.listSessionEntries = () => [{ sessionKey: src.sessionKey, entry: { sessionId: 'replaced' } }];
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(events.length, 1);
  await assert.rejects(f.call({ action: 'status', flow: first.flowId }), /session_changed/);
});

test('a waiting Flow gets at most one restart recovery wake in its lifetime', async () => {
  const f = fixture(), events = [];
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
  await f.restart(); const prepared = await f.prepare();
  const before = structuredClone(f.flows.get(prepared.flowId));
  for (let start = 0; start < 4; start++) { await f.restart(); await f.runtime.gatewayStart({}, {}); }
  assert.equal(events.length, 1); assert.ok(events[0].text.includes(prepared.flowId));
  const marked = f.flows.get(prepared.flowId);
  assert.deepEqual(marked.stateJson.recoveryWake, { at: 1000 });
  assert.equal(marked.status, 'waiting'); assert.equal(marked.currentStep, before.currentStep);
  assert.deepEqual(marked.waitJson, before.waitJson);
  // Later progress does not re-enter the wake set; the owner's next turn reconciles it.
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Three sourced tools' });
  for (let start = 0; start < 4; start++) { await f.restart(); await f.runtime.gatewayStart({}, {}); }
  assert.equal(events.length, 1);
});

test('completed Flows never wake on gateway start and startup cost stays flat as they accumulate', async () => {
  for (const count of [1, 50]) {
    const f = fixture(), events = [];
    let mutations = 0, reads = 0;
    f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
    await f.restart(); const prepared = await f.prepare();
    const template = f.flows.get(prepared.flowId); f.flows.clear();
    for (let index = 0; index < count; index++) {
      const flow = structuredClone(template), status = ['succeeded', 'failed', 'cancelled'][index % 3];
      Object.assign(flow, { flowId: `done-${index}`, status, endedAt: 900, revision: 1 });
      flow.stateJson.report = { scopeRevision: 1, outcome: 'complete', evidence: 'x', gaps: null, effects: 'none', at: 900, delivery: 'pending_or_uncertain' };
      f.flows.set(flow.flowId, flow);
    }
    const binding = f.tasks.async.managedFlows.bindSession();
    for (const method of ['setWaiting', 'finish', 'fail']) { const original = binding[method]; binding[method] = async args => { mutations++; return original(args); }; }
    // Startup must not even authorize completed Flows' sources; admission turns are not counted here.
    f.dependencies.authorize = async () => { reads++; return true; };
    for (let start = 0; start < 5; start++) { await f.restart(); reads = 0; await f.runtime.gatewayStart({}, {}); assert.equal(reads, 0); }
    assert.equal(events.length, 0, `${count} completed flows`); assert.equal(mutations, 0);
    assert.equal((await f.call({ action: 'status' })).flows.length, count);
  }
});

test('a recovered Flow stays out of the wake set after later waiting-state writes, and non-waiting states never wake', async () => {
  const f = fixture(), events = [];
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
  await f.restart(); const prepared = await f.prepare();
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(events.length, 1);
  // A later controller write (here a bounded supplement after review) must carry the marker forward.
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Partial results' });
  await f.restart();
  await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'continue', evidence: 'Two of three', gaps: 'One more tool', effects: 'none', progress: true });
  const flow = f.flows.get(prepared.flowId);
  assert.equal(flow.status, 'waiting'); assert.ok(flow.stateJson.recoveryWake);
  for (let start = 0; start < 3; start++) { await f.restart(); await f.runtime.gatewayStart({}, {}); }
  assert.equal(events.length, 1);
  const other = await f.prepare();
  for (const status of ['queued', 'running', 'blocked']) {
    f.flows.get(other.flowId).status = status;
    await f.restart(); await f.runtime.gatewayStart({}, {});
  }
  assert.equal(events.length, 1);
});

test('restart recovery skips a never-recovered waiting Flow past the window but status still reports it', async () => {
  const f = fixture(), events = [];
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
  await f.restart(); const prepared = await f.prepare();
  const deadline = f.flows.get(prepared.flowId).stateJson.deadlineAt;
  f.dependencies.clock = () => deadline + 86_400_001;
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(events.length, 0);
  assert.equal(f.flows.get(prepared.flowId).stateJson.recoveryWake, undefined);
  const status = await f.call({ action: 'status' });
  assert.ok(status.flows.some(flow => flow.flowId === prepared.flowId));
});

test('an unsaved recovery marker is logged and still wakes, bounded by the window', async () => {
  const f = fixture(), events = [], warnings = [];
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
  f.dependencies.logger = { warn: message => warnings.push(message) };
  await f.restart(); const prepared = await f.prepare();
  const binding = f.tasks.async.managedFlows.bindSession(), original = binding.setWaiting;
  binding.setWaiting = async args => args.stateJson.recoveryWake ? { applied: false, code: 'revision_conflict' } : original(args);
  await f.restart(); await f.runtime.gatewayStart({}, {});
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(events.length, 2);
  assert.ok(warnings.some(message => /recovery wake marker not saved: revision_conflict/.test(message)));
  f.dependencies.clock = () => f.flows.get(prepared.flowId).stateJson.deadlineAt + 86_400_001;
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(events.length, 2);
});

test('attempt and no-progress limits survive controller restart and configuration increases', async () => {
  for (const bound of ['maxAttempts', 'maxNoProgress']) {
    const f = fixture();
    f.dependencies.config = { ...config, continuation: { ...config.continuation, [bound]: 1 } };
    await f.restart(); const p = await f.prepare(); await f.accept(p, { status: 'succeeded', terminalSummary: 'Missing eligibility' });
    f.dependencies.config.continuation[bound] = 10;
    await f.restart();
    const report = await f.call({ action: 'review', flow: p.flowId, scopeRevision: 1, outcome: 'continue',
      evidence: 'Only a partial comparison', gaps: 'Eligibility absent', effects: 'none', progress: false });
    assert.equal(report.phase, 'limited'); assert.equal(report[bound], 1);
    assert.equal(report.report.gaps, 'Eligibility absent'); assert.equal(report.attempts.length, 1);
    assert.equal((await f.spawn(p)).gate.block, true);
    await f.restart();
    const again = await f.call({ action: 'delegate', flow: p.flowId, instruction: 'Try again' });
    assert.equal(again.operation, 'terminal_no_restart'); assert.equal(again.deadlineAt, p.deadlineAt);
  }
});

test('ACP cancellation projection and observation timeout remain pending until real terminal wait evidence', async () => {
  const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  f.tasks.runs.bindSession = () => ({ cancel: async () => ({ found: true, cancelled: true }) });
  await f.restart();
  const flow = await f.call({ action: 'begin', goal: 'Fixture code change', criteria: 'Checked diff', runtime: 'acp' });
  const p = await f.call({ action: 'delegate', flow: flow.flowId, instruction: 'Make checked diff' });
  const spawn = await f.spawn(p, { runtime: 'acp' }); assert.equal(spawn.gate, undefined);
  const task = { id: 'acp-task', ownerKey: src.sessionKey, scope: 'session', runtime: 'acp', runId: 'acp-run',
    childSessionKey: 'acp-child', status: 'running' }; f.native.set(task.id, task);
  await f.runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: task.runId, childSessionKey: task.childSessionKey } } }, spawn.ctx);
  await f.call({ action: 'stop', flow: flow.flowId });
  Object.assign(task, { status: 'cancelled', error: 'Cancelled by operator.', endedAt: 100 });
  await f.restart();
  assert.equal((await f.call({ action: 'status', flow: flow.flowId })).phase, 'cancellation_pending');
  f.dependencies.subagent.waitForRun = async () => ({ status: 'error', endedAt: 100, livenessState: 'finished' });
  const stopped = await f.call({ action: 'status', flow: flow.flowId });
  assert.equal(stopped.phase, 'stopped'); assert.equal(stopped.attempts[0].settlement.source, 'native_wait');
});

test('finished wait observations for a different run never confirm stopping this task', async () => {
  for (const conflict of [{ runId: 'foreign-run' }, { terminalReceipt: { runId: 'foreign-run' } }]) {
    const f = fixture();
    f.dependencies.subagent.waitForRun = async () => ({ status: 'error', endedAt: 100, livenessState: 'finished', ...conflict });
    await f.restart(); const p = await f.prepare(); await f.accept(p, { status: 'failed' });
    const stopped = await f.call({ action: 'stop', flow: p.flowId });
    assert.equal(stopped.phase, 'cancellation_pending'); assert.equal(stopped.attempts[0].settlement, undefined);
    await f.restart();
    assert.equal((await f.call({ action: 'status', flow: p.flowId })).phase, 'cancellation_pending');
  }
});

test('stopping a supplement does not inherit the previous attempts known external effects', async () => {
  const f = fixture(); await f.restart(); const p = await f.prepare();
  await f.accept(p, { status: 'succeeded', terminalSummary: 'No effects; missing sources' });
  await f.call({ action: 'review', flow: p.flowId, scopeRevision: 1, outcome: 'continue',
    evidence: 'Read-only initial research', gaps: 'Sources', effects: 'none', progress: true });
  const supplement = await f.call({ action: 'delegate', flow: p.flowId, instruction: 'Verify sources' });
  await f.accept(supplement, { id: 'supplement-task', runId: 'supplement-run', childSessionKey: 'supplement-child', status: 'running' });
  const stopped = await f.call({ action: 'stop', flow: p.flowId });
  assert.equal(stopped.phase, 'stopped'); assert.equal(stopped.report.effects, 'unknown');
  assert.notEqual(stopped.report.evidence, 'Read-only initial research');
});

test('stop reports the promoted native cancellation evidence rather than the provisional kill snapshot', async () => {
  const f = fixture(); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  let calls = 0;
  f.tasks.runs.bindSession = () => ({ cancel: async () => {
    const task = f.native.get('native-task');
    Object.assign(task, { status: 'cancelled', endedAt: 100,
      error: ++calls === 1 ? 'Subagent run killed.' : 'Cancelled by operator.' });
    return { found: true, cancelled: true, task: structuredClone(task) };
  } });
  await f.restart(); const p = await f.prepare(); await f.accept(p, { status: 'running', endedAt: undefined });
  const stopped = await f.call({ action: 'stop', flow: p.flowId });
  assert.equal(stopped.phase, 'stopped');
  assert.equal(stopped.attempts[0].cancellation.status, 'confirmed');
  assert.equal(stopped.attempts[0].evidence.error, 'Cancelled by operator.');
});

test('status racing pre-admission authorization releases both attempt and flow custody for a safe retry', async () => {
  const f = fixture(); await f.restart(); const p = await f.prepare();
  const original = f.dependencies.authorize; let raced = false;
  f.dependencies.authorize = async source => {
    if (!raced && f.flows.get(p.flowId).stateJson.attempts[0].phase === 'launching') {
      raced = true;
      const status = (await f.call({ action: 'status' })).flows[0];
      assert.equal(status.phase, 'outcome_unknown');
    }
    return original(source);
  };
  await f.restart();
  assert.equal((await f.spawn(p)).gate.block, true);
  const released = f.flows.get(p.flowId).stateJson;
  assert.equal(released.phase, 'prepared'); assert.equal(released.notice, undefined);
  assert.equal(released.attempts[0].phase, 'prepared'); assert.equal(released.attempts[0].runId, undefined);
  assert.equal(released.deadlineAt, p.deadlineAt); assert.equal(released.attempts.length, 1);
  await f.restart();
  const retry = await f.call({ action: 'delegate', flow: p.flowId, instruction: 'Reuse the unlaunched assignment' });
  assert.equal(retry.task, p.task); assert.equal(retry.attempts.length, 1);
  assert.equal((await f.spawn(retry)).gate.block, undefined); assert.equal(f.cancellations(), 0);
});

async function actualSummaryStore(t) {
  const stateDir = await mkdtemp(join(tmpdir(), 'rein-summary-controller-'));
  // The test runner may use the original checkout's pinned public dist for this
  // dependency-free worktree; no native internal database APIs are imported.
  const sdk = process.env.REIN_TEST_SQLITE_SDK ?? new URL('../vendor/openclaw/dist/plugin-sdk/sqlite-runtime.js', import.meta.url).href;
  const { openSqliteWorkerStore } = await import(sdk);
  const store = createRetainedSummaries({ stateDir, openSqliteWorkerStore, backendModuleUrl: new URL('../plugins/rein-acp/retained-summaries-backend.mjs', import.meta.url) });
  t.after(async () => { await store.close(); await rm(stateDir, { recursive: true, force: true }); });
  return store;
}
async function finishedSummaryFixture(t) {
  const f = fixture(); f.dependencies.retainedSummaries = await actualSummaryStore(t);
  await f.restart(); const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Three sourced tools; file /synthetic/missing-report.md' });
  const finished = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'Three tools compared; /synthetic/missing-report.md', effects: 'none', progress: true });
  return { f, finished };
}

test('opt-in terminal summary survives worker/controller restart and simulated native seven-day cleanup', async t => {
  const { f, finished } = await finishedSummaryFixture(t);
  assert.equal(finished.summaryRetention.status, 'retained');
  assert.equal(finished.retainedSummaryOptIn, true);
  await f.dependencies.retainedSummaries.close();
  f.flows.clear(); f.native.clear(); // Native expiry no longer supplies any Flow/Task.
  f.dependencies.clock = () => 9 * 86400000; await f.restart();
  const listed = await f.call({ action: 'list_summaries' });
  assert.equal(listed.summaries.length, 1);
  const { summary } = await f.call({ action: 'read_summary', flow: finished.flowId });
  assert.equal(summary.goal, finished.goal); assert.equal(summary.criteria, finished.criteria);
  assert.equal(summary.runs[0].runId, 'native-run'); assert.equal(summary.retention.expiresAt, null);
  assert.equal(summary.artifactAvailability, 'not_verified'); assert.match(summary.artifactNotice, /do not verify/);
  assert.equal(summary.attempts, undefined); assert.equal(summary.source.runId, undefined);
});

test('retained summary index preserves pagination across 51 long reports and reads only the selected flow', async t => {
  const f = fixture(), store = await actualSummaryStore(t);
  const reads = [];
  f.dependencies.retainedSummaries = { ...store, read(source, id) { reads.push(id); return store.read(source, id); } };
  await f.restart();
  const records = Array.from({ length: 51 }, (_, i) => ({
    version: 1, flowId: `summary-${i}`, ownerKey: src.sessionKey, source: src, origin, nativeRevision: 2,
    nativeStatus: 'succeeded', scopeRevision: i + 1, outcome: 'complete', createdAt: 100 + i, endedAt: 200 + i,
    goal: i ? '案'.repeat(159) + '👩‍💻' : '短目标', criteria: 'private criteria',
    report: { evidence: 'x'.repeat(8000) }, runs: [{ runId: 'run', taskId: 'task', childSessionKey: 'child' }],
  }));
  for (const record of records) await store.put(record);
  assert.equal((await f.call({ action: 'list_summaries', view: 'index' })).summaries.length, 20);
  await assert.rejects(f.call({ action: 'list_summaries', view: 'index', limit: 51 }), /limit_invalid/);
  const ids = [];
  let cursor, fullBytes = 0, indexBytes = 0;
  do {
    const args = { action: 'list_summaries', limit: 50, cursor };
    const full = await f.call(args), index = await f.call({ ...args, view: 'index' });
    assert.deepEqual(await f.call({ ...args, view: 'full' }), full);
    assert.equal(index.nextCursor, full.nextCursor);
    assert.match(index.notice, /history.*unverified/);
    assert.equal(full.summaries.length, cursor ? 1 : 50);
    assert.deepEqual(index.summaries, full.summaries.map(({ flowId, scopeRevision, outcome, createdAt, endedAt }) => ({
      flowId, goalPreview: flowId === 'summary-0' ? '短目标' : '案'.repeat(159) + '…',
      goalTruncated: flowId !== 'summary-0', scopeRevision, outcome, createdAt, endedAt,
    })));
    ids.push(...index.summaries.map(row => row.flowId));
    fullBytes += Buffer.byteLength(JSON.stringify(full));
    indexBytes += Buffer.byteLength(JSON.stringify(index));
    cursor = index.nextCursor;
  } while (cursor);
  assert.equal(cursor, null);
  assert.deepEqual(new Set(ids), new Set(records.map(row => row.flowId)));
  t.diagnostic(`51 summaries, UTF-8 JSON bytes: full ${fullBytes}, index ${indexBytes}`);
  assert.ok(indexBytes < fullBytes / 10);
  assert.deepEqual(reads, []);
  const selected = ids[50];
  assert.deepEqual((await f.call({ action: 'read_summary', flow: selected })).summary,
    records.find(row => row.flowId === selected));
  assert.deepEqual(reads, [selected]);
  await assert.rejects(f.call({ action: 'list_summaries', view: 'unknown' }), /view_invalid/);
});

test('retained summary index authorizes the whole page before projection and rejects cross-account calls', async t => {
  const { f, finished } = await finishedSummaryFixture(t), store = f.dependencies.retainedSummaries;
  const args = { action: 'list_summaries', view: 'index' };
  const saved = await store.read(src, finished.flowId);
  for (const mismatch of [{ ownerKey: 'foreign' }, { source: { ...src, accountId: 'other' } },
    { origin: { ...origin, to: 'channel:COTHER01' } }]) {
    store.list = async () => ({ summaries: [
      { ...saved, get goal() { assert.fail('projected before checking the second record'); } },
      { ...saved, ...mismatch },
    ], nextCursor: null });
    await assert.rejects(f.call(args), /continuation_unavailable/);
  }
  store.list = async () => { f.setMember(false); return { summaries: [saved], nextCursor: null }; };
  await assert.rejects(f.call(args), /authority_unavailable/);
  f.setMember(true);
  store.list = async () => assert.fail('foreign account reached storage');
  f.context.accountId = 'other';
  await assert.rejects(f.call(args), /continuation_unavailable/);
  await f.restart();
  await assert.rejects(f.call(args), /current_invocation_required/);
});

test('retained-copy deletion preserves native records and its tombstone blocks status/restart resurrection', async t => {
  const { f, finished } = await finishedSummaryFixture(t);
  const nativeBefore = structuredClone([...f.native]);
  const deleted = await f.call({ action: 'delete_summary', flow: finished.flowId });
  assert.equal(deleted.retainedCopy, 'deleted'); assert.equal(deleted.fullDeletion, false);
  assert.match(deleted.deletionBoundary, /Native Flow\/Task records, Slack chat, external files and backups were not deleted/);
  assert.deepEqual([...f.native], nativeBefore); assert.equal(f.flows.size, 1);
  assert.equal((await f.call({ action: 'status', flow: finished.flowId })).summaryRetention.status, 'deleted');
  await f.dependencies.retainedSummaries.close();
  f.dependencies.system = { enqueueSystemEvent() {}, requestHeartbeat() {} }; await f.restart();
  await f.runtime.gatewayStart({}, {});
  assert.equal((await f.call({ action: 'list_summaries' })).summaries.length, 0);
  assert.equal((await f.call({ action: 'list_summaries', view: 'index' })).summaries.length, 0);
  assert.equal((await f.call({ action: 'read_summary', flow: finished.flowId })).summary, null);
});

test('retained summary reads/deletes reject revoked, changed-session and background callers', async t => {
  const { f, finished } = await finishedSummaryFixture(t);
  f.setMember(false);
  await assert.rejects(f.call({ action: 'list_summaries', view: 'index' }), /authority_unavailable/);
  for (const action of ['list_summaries', 'read_summary', 'delete_summary'])
    await assert.rejects(f.call({ action, flow: finished.flowId }), /authority_unavailable/);
  f.setMember(true);
  f.dependencies.session.listSessionEntries = () => [{ sessionKey: src.sessionKey, entry: { sessionId: 'replaced-session' } }];
  await assert.rejects(f.call({ action: 'delete_summary', flow: finished.flowId }), /session_changed/);
  await assert.rejects(f.call({ action: 'list_summaries', view: 'index' }), /session_changed/);
  f.dependencies.session.listSessionEntries = () => [{ sessionKey: src.sessionKey, entry: { sessionId: src.sessionId } }];
  f.context.trigger = 'heartbeat'; delete f.context.senderId; delete f.context.requesterSenderId;
  f.context.inputProvenance = { kind: 'internal_system', sourceTool: 'background-task' }; await f.restart();
  await assert.rejects(f.call({ action: 'delete_summary', flow: finished.flowId }), /human_control_required/);
  await assert.rejects(f.call({ action: 'list_summaries', view: 'index' }), /human_control_required/);
  assert.ok(await f.dependencies.retainedSummaries.read(src, finished.flowId));
});

test('read and delete recheck asynchronous authority after store access', async t => {
  const { f, finished } = await finishedSummaryFixture(t), store = f.dependencies.retainedSummaries;
  const originalRead = store.read;
  store.read = async (...args) => { const value = await originalRead(...args); f.setMember(false); return value; };
  await assert.rejects(f.call({ action: 'read_summary', flow: finished.flowId }), /authority_unavailable/);
  f.setMember(true); store.read = originalRead;
  const originalDelete = store.delete;
  store.delete = async (...args) => { const value = await originalDelete(...args); f.setMember(false); return value; };
  await assert.rejects(f.call({ action: 'delete_summary', flow: finished.flowId }), /authority_unavailable/);
  // Operation already linearized, but no success or summary content is disclosed after revocation.
  assert.equal(await store.read(src, finished.flowId), null);
});

test('retention failure is visible and next authorized status retries; unmarked old flows are never imported', async t => {
  const f = fixture(), store = await actualSummaryStore(t); let fail = true;
  f.dependencies.retainedSummaries = { ...store, put: async summary => { if (fail) throw Error('synthetic disk failure'); return store.put(summary); } };
  await f.restart(); const prepared = await f.prepare(); await f.accept(prepared, { status: 'succeeded' });
  const finished = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete', evidence: 'Done', effects: 'none' });
  assert.equal(finished.nativeStatus, 'succeeded'); assert.equal(finished.summaryRetention.status, 'failed');
  fail = false; assert.equal((await f.call({ action: 'status', flow: finished.flowId })).summaryRetention.status, 'retained');
  await store.delete(src, finished.flowId, 1000);
  const saved = f.flows.get(finished.flowId); delete saved.stateJson.retainedSummaryOptIn;
  saved.flowId = 'unmarked-old-flow'; f.flows.set(saved.flowId, saved);
  await f.call({ action: 'status', flow: saved.flowId });
  assert.equal(await store.read(src, saved.flowId), null);
});

test('disabling retained summaries preserves existing copies and ordinary continuation', async t => {
  const { f, finished } = await finishedSummaryFixture(t), store = f.dependencies.retainedSummaries;
  delete f.dependencies.retainedSummaries; await f.restart();
  assert.equal((await f.call({ action: 'status', flow: finished.flowId })).nativeStatus, 'succeeded');
  await assert.rejects(f.call({ action: 'list_summaries' }), /retention_disabled/);
  await assert.rejects(f.call({ action: 'list_summaries', view: 'index' }), /retention_disabled/);
  assert.ok(await store.read(src, finished.flowId));
  const next = await f.call({ action: 'begin', goal: 'Another task', criteria: 'Evidence', runtime: 'subagent' });
  assert.equal(next.retainedSummaryOptIn, undefined);
});


test('terminal summary persistence cannot disclose success after the current human is revoked mid-write', async t => {
  const f = fixture(), store = await actualSummaryStore(t);
  f.dependencies.retainedSummaries = { ...store, put: async summary => {
    const value = await store.put(summary); f.setMember(false); return value;
  } };
  await f.restart(); const prepared = await f.prepare(); await f.accept(prepared, { status: 'succeeded' });
  await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'Synthetic done', effects: 'none' }), /authority_unavailable/);
  assert.equal(f.flows.get(prepared.flowId).status, 'succeeded');
});


test('current authorized human can recall the same owner/audience summary after native reset without changing provenance', async t => {
  const { f, finished } = await finishedSummaryFixture(t);
  f.flows.clear(); f.context.sessionId = 'new-authorized-window';
  f.dependencies.session.listSessionEntries = () => [{ sessionKey: src.sessionKey, entry: { sessionId: f.context.sessionId } }];
  await f.restart();
  const { summary } = await f.call({ action: 'read_summary', flow: finished.flowId });
  assert.equal(summary.source.sessionId, src.sessionId); assert.equal(summary.ownerKey, src.sessionKey);
  assert.equal((await f.call({ action: 'list_summaries', limit: 1 })).summaries.length, 1);
  const index = await f.call({ action: 'list_summaries', view: 'index' });
  assert.equal(index.summaries[0].flowId, finished.flowId);
  assert.equal((await f.call({ action: 'delete_summary', flow: finished.flowId })).retainedCopy, 'deleted');
});


test('terminal run before first reconciliation keeps exact references without creating an active projection', { skip: sqliteFlowStoreMode && 'native TaskFlow run projection linking; a plugin-owned Flow has none' }, async () => {
  for (const runtime of ['subagent', 'acp']) {
    const f = fixture(); let links = 0;
    const binding = f.tasks.async.managedFlows.bindSession();
    binding.runTask = async () => { links++; return { created: false, reason: 'Task backing ownership could not be verified.' }; };
    await f.restart();
    const begun = await f.call({ action: 'begin', goal: 'Synthetic fast task', criteria: 'Actual completed evidence', runtime });
    const prepared = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Complete the synthetic task' });
    const spawn = await f.spawn(prepared, { runtime });
    const task = { id: 'native-fast-task', ownerKey: src.sessionKey, scope: 'session', runtime, runId: 'fast-run',
      childSessionKey: `agent:main:${runtime}:fast`, status: 'succeeded', endedAt: 100, terminalSummary: 'Synthetic completed result' };
    f.native.set(task.id, task);
    f.dependencies.subagent.waitForRun = async () => ({ runId: task.runId, status: 'ok', endedAt: 100 });
    // Keep the actual admission receipt; the first native observation is terminal.
    await f.runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: task.runId,
      childSessionKey: task.childSessionKey } } }, spawn.ctx);
    const observed = await f.call({ action: 'status', flow: begun.flowId });
    assert.equal(links, 0); assert.equal(observed.phase, 'review');
    assert.equal(observed.attempts[0].taskId, task.id);
    assert.equal(observed.attempts[0].linkage, 'terminal_reference_only');
    assert.notEqual(observed.attempts[0].linked, true);
    assert.equal(observed.attempts[0].settlement.source, 'native_wait');
    await f.restart();
    const reviewed = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'Synthetic result verified', effects: 'none', progress: true });
    assert.equal(reviewed.phase, 'complete'); assert.equal(reviewed.report.runId, task.runId);
    assert.equal(links, 0); assert.equal(f.native.size, 1);
  }
});

test('terminal reference-only path rejects foreign owner/scope/run/child/runtime and unavailable ACP settlement', async () => {
  for (const delta of [{ ownerKey: 'foreign-owner' }, { scope: 'agent' }, { runId: 'foreign-run' },
    { childSessionKey: 'foreign-child' }, { runtime: 'acp' }]) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    // Persist the genuine captured receipt, then let the native scoped resolver
    // return a conflicting record during status (it cannot authorize a link).
    await f.accept(prepared, { status: 'running' });
    const task = f.native.get('native-task'); Object.assign(task, { status: 'succeeded', endedAt: 100 }, delta);
    const flow = f.flows.get(prepared.flowId); delete flow.stateJson.attempts[0].linked;
    const observed = await f.call({ action: 'status', flow: prepared.flowId });
    assert.equal(observed.phase, 'outcome_unknown');
    assert.notEqual(observed.attempts[0].linkage, 'terminal_reference_only');
    await assert.rejects(f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'Untrusted projection', effects: 'none' }), /current_scope_review_required/);
  }
  for (const wait of [{ status: 'timeout' }, { runId: 'foreign-run', status: 'ok', endedAt: 100 },
    { runId: 'native-run', status: 'ok', endedAt: 100, livenessState: 'working' }]) {
    const f = fixture(); await f.restart();
    const begun = await f.call({ action: 'begin', goal: 'ACP task', criteria: 'Settled native result', runtime: 'acp' });
    const prepared = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Synthetic coding task' });
    const spawn = await f.spawn(prepared, { runtime: 'acp' });
    f.native.set('native-task', { id: 'native-task', ownerKey: src.sessionKey, scope: 'session', runtime: 'acp',
      runId: 'native-run', childSessionKey: 'agent:main:acp:fast', status: 'succeeded', endedAt: 100 });
    f.dependencies.subagent.waitForRun = async () => wait;
    await f.runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: 'native-run',
      childSessionKey: 'agent:main:acp:fast' } } }, spawn.ctx);
    await f.restart();
    await assert.rejects(f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'ACP task says succeeded but wait is unavailable or contradictory', effects: 'none' }), /run_not_settled/);
    assert.equal(f.flows.get(begun.flowId).stateJson.attempts[0].settlement, undefined);
  }
});

test('active backing link refusal remains an error and is never converted to terminal reference-only success', { skip: sqliteFlowStoreMode && 'native TaskFlow run projection linking; a plugin-owned Flow has none' }, async () => {
  const f = fixture(); await f.restart(); const prepared = await f.prepare();
  f.tasks.async.managedFlows.bindSession().runTask = async () => ({ created: false, reason: 'Task backing ownership could not be verified.' });
  await assert.rejects(f.accept(prepared, { status: 'running' }), /rein_continuation_link_Task backing ownership could not be verified/);
  const saved = f.flows.get(prepared.flowId).stateJson.attempts[0];
  assert.notEqual(saved.linked, true); assert.equal(saved.linkage, undefined);
});


const missingBackingNotice = 'Accepted run has no current owner-bound native task backing; no retry.';
async function missingBackingFixture(runtime = 'subagent') {
  const f = fixture(); await f.restart();
  const begun = await f.call({ action: 'begin', goal: 'Synthetic recovered task', criteria: 'Verified result', runtime });
  const prepared = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Perform bounded synthetic work' });
  const spawn = await f.spawn(prepared, { runtime });
  await f.runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: 'recovered-run',
    childSessionKey: `agent:main:${runtime}:recovered` } } }, spawn.ctx);
  assert.equal(f.flows.get(begun.flowId).stateJson.notice, missingBackingNotice);
  const task = { id: 'recovered-task', ownerKey: src.sessionKey, scope: 'session', runtime, runId: 'recovered-run',
    childSessionKey: `agent:main:${runtime}:recovered`, status: 'succeeded', endedAt: 100,
    terminalSummary: 'Synthetic verified result' };
  return { f, begun, task };
}

test('exact recovered backing supersedes only its missing-backing notice and completion preserves the recovery receipt', async () => {
  for (const runtime of ['subagent', 'acp']) {
    const { f, begun, task } = await missingBackingFixture(runtime);
    const pending = await f.call({ action: 'status', flow: begun.flowId });
    assert.equal(pending.launchInstructions, undefined);
    await assert.rejects(f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Retry' }), /not_ready/);
    f.native.set(task.id, task); await f.restart();
    const status = await f.call({ action: 'status', flow: begun.flowId });
    assert.equal(status.phase, 'review'); assert.equal(status.notice, undefined);
    assert.equal(status.attempts[0].backingRecovery.notice, missingBackingNotice);
    assert.equal(status.attempts[0].backingRecovery.taskId, task.id);
    assert.equal(status.attempts[0].backingRecovery.runId, task.runId);
    assert.equal(status.attempts[0].backingRecovery.childSessionKey, task.childSessionKey);
    assert.equal(status.attempts[0].backingRecovery.runtime, runtime);
    const complete = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'Recovered actual task result checked', effects: 'none', progress: true });
    assert.equal(complete.phase, 'complete'); assert.equal(complete.notice, undefined);
    assert.deepEqual(complete.attempts[0].backingRecovery, status.attempts[0].backingRecovery);
  }
});

test('legacy terminal complete view labels the superseded notice historical without mutating saved state', async () => {
  const f = fixture(); await f.restart(); const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded' });
  await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Synthetic native result verified', effects: 'none', progress: true });
  const saved = f.flows.get(prepared.flowId); saved.stateJson.notice = missingBackingNotice;
  const before = structuredClone(saved);
  // Native backing may have expired; the view describes persisted review evidence,
  // never a new current-backing observation or an inferred execution result.
  f.native.clear(); await f.restart();
  const prompt = f.runtime.beforePromptBuild({}, f.context);
  assert.doesNotMatch(prompt.prependContext, /historicalNotice|Compare nonprofit tools/);
  assert.deepEqual(await f.call({ action: 'active' }), { flows: [] });
  const status = await f.call({ action: 'status', flow: saved.flowId });
  assert.equal(status.notice, undefined); assert.equal(status.phase, 'complete');
  assert.equal(status.historicalNotice.text, missingBackingNotice);
  assert.equal(status.historicalNotice.status, 'superseded_by_settled_complete_review');
  assert.deepEqual(f.flows.get(saved.flowId), before);
  const listed = await f.call({ action: 'status' });
  assert.equal(listed.flows[0].historicalNotice.text, missingBackingNotice);
  assert.deepEqual(f.flows.get(saved.flowId), before);
});

test('foreign backing and insufficient ACP settlement never authorize a completion or a historical complete notice', async () => {
  for (const delta of [{ ownerKey: 'foreign' }, { scope: 'agent' }, { runId: 'foreign' },
    { childSessionKey: 'foreign' }, { runtime: 'acp' }]) {
    const { f, begun, task } = await missingBackingFixture();
    f.native.set(task.id, { ...task, ...delta });
    const status = await f.call({ action: 'status', flow: begun.flowId });
    assert.equal(status.notice, missingBackingNotice); assert.equal(status.phase, 'outcome_unknown');
    assert.equal(status.attempts[0].backingRecovery, undefined);
  }
  const { f, begun, task } = await missingBackingFixture('acp');
  f.native.set(task.id, task); f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  const status = await f.call({ action: 'status', flow: begun.flowId });
  assert.equal(status.phase, 'review'); assert.equal(status.attempts[0].settlement, undefined);
  assert.equal(status.historicalNotice, undefined);
  await assert.rejects(f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'ACP projection alone is insufficient', effects: 'none' }), /run_not_settled/);
});

test('legacy terminal warning is preserved when current-scope settled completion proof is absent or contradictory', async () => {
  for (const variation of ['no-settlement', 'foreign-report-run', 'old-scope', 'unreviewed', 'unknown-effects', 'missing-criteria', 'not-succeeded']) {
    const f = fixture(); await f.restart(); const prepared = await f.prepare();
    await f.accept(prepared, { status: 'succeeded' });
    await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
      evidence: 'Synthetic verified result', effects: 'none' });
    const state = f.flows.get(prepared.flowId).stateJson, attempt = state.attempts[0];
    state.notice = missingBackingNotice;
    if (variation === 'no-settlement') delete attempt.settlement;
    if (variation === 'foreign-report-run') state.report.runId = 'foreign-run';
    if (variation === 'old-scope') state.scopeRevision++;
    if (variation === 'unreviewed') attempt.reviewed = false;
    if (variation === 'unknown-effects') state.report.effects = 'unknown';
    if (variation === 'missing-criteria') state.report.gaps = 'Actual unresolved gap';
    if (variation === 'not-succeeded') attempt.nativeStatus = 'cancelled';
    const status = await f.call({ action: 'status', flow: prepared.flowId });
    assert.equal(status.notice, missingBackingNotice, variation); assert.equal(status.historicalNotice, undefined, variation);
  }
});

test('recovered backing cannot clear unrelated uncertainty or override expiry and cancellation evidence', async () => {
  for (const notice of ['Native launch returned no validated accepted receipt; effects are uncertain. No automatic retry.',
    'Native cancellation failed; execution may still be active.', 'deadline']) {
    const { f, begun, task } = await missingBackingFixture();
    f.flows.get(begun.flowId).stateJson.notice = notice; f.native.set(task.id, task);
    const status = await f.call({ action: 'status', flow: begun.flowId });
    assert.equal(status.notice, notice); assert.equal(status.attempts[0].backingRecovery, undefined);
  }
  const { f, begun, task } = await missingBackingFixture();
  f.native.set(task.id, task); f.dependencies.clock = () => 4_000_000; await f.restart();
  const stopped = await f.call({ action: 'status', flow: begun.flowId });
  assert.equal(stopped.phase, 'stopped'); assert.equal(stopped.stopRequested.reason, 'deadline');
  assert.equal(stopped.attempts[0].cancellation.status, 'not_needed');
  assert.equal(stopped.notice, stopped.attempts[0].cancellation.reason);
  assert.equal(stopped.historicalNotice, undefined);
  assert.equal(stopped.attempts[0].backingRecovery.notice, missingBackingNotice);
});


async function acpEventFixture(t, { accepted = true, development = false, system, reportTransport, clock, handoff } = {}) {
  const f = fixture(), listeners = new Set();
  if (development) f.dependencies.config = { ...config, channel: { ...config.channel, channelId: 'CTEST001' }, additionalChannelIds: [src.chatId] };
  f.dependencies.events = { onAgentEvent(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
  f.dependencies.system = system ?? { enqueueSystemEvent() {}, requestHeartbeat() {} };
  if (reportTransport) f.dependencies.reportTransport = reportTransport;
  if (handoff) f.dependencies.readFileWithinRoot = handoff.read;
  if (clock) f.dependencies.clock = clock;
  f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  f.dependencies.session.listSessionEntries = ({ agentId }) => agentId === 'codex'
    ? ['event-child', 'event-child-2'].map(name => ({ sessionKey: `agent:codex:acp:${name}`, entry: { sessionId: `${name}-uuid` } }))
    : [{ sessionKey: src.sessionKey, entry: { sessionId: src.sessionId } }];
  await f.restart();
  const begun = await f.call({ action: 'begin', goal: 'ACP lifecycle evidence', ...handoff?.requirements, criteria: 'Verified settled coding result', runtime: 'acp' });
  const prepared = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Perform synthetic bounded coding work' });
  const spawn = await f.spawn(prepared, { runtime: 'acp' });
  const task = { id: 'event-task', runId: 'event-run', ownerKey: src.sessionKey, scope: 'session', runtime: 'acp',
    agentId: 'codex', childSessionKey: 'agent:codex:acp:event-child', status: 'running', startedAt: 10 };
  f.native.set(task.id, task);
  const receipt = { ...spawn.event, result: { details: { status: 'accepted', runId: task.runId, childSessionKey: task.childSessionKey } } };
  if (accepted) await f.runtime.afterToolCall(receipt, spawn.ctx);
  const event = { runId: task.runId, stream: 'lifecycle', sessionKey: task.childSessionKey, sessionId: 'event-child-uuid',
    agentId: 'codex', data: { phase: 'end', executionSettled: true, endedAt: 100 } };
  t.after(async () => { await f.runtime.gatewayStop(); });
  return { f, begun, task, receipt, spawn, event, listeners,
    emit(value = event) { for (const listener of [...listeners]) listener(value); },
    settle(status = 'succeeded') { Object.assign(task, { status, endedAt: 100 }); },
  };
}

// Launch and settle one more ACP run on the probe's session: `flowId` names an existing Flow (a
// supplement after a continue review) or is omitted to begin a second Flow.
async function settleAnotherAcpRun(probe, { flowId } = {}) {
  const { f } = probe;
  const flow = flowId ?? (await f.call({ action: 'begin', goal: 'Second ACP goal', criteria: 'Second verified result', runtime: 'acp' })).flowId;
  const prepared = await f.call({ action: 'delegate', flow, instruction: 'Perform the second synthetic bounded work' });
  const spawn = await f.spawn(prepared, { runtime: 'acp' });
  const task = { id: 'event-task-2', runId: 'event-run-2', ownerKey: src.sessionKey, scope: 'session', runtime: 'acp',
    agentId: 'codex', childSessionKey: 'agent:codex:acp:event-child-2', status: 'running', startedAt: 10 };
  f.native.set(task.id, task);
  await f.runtime.afterToolCall({ ...spawn.event, result: { details: { status: 'accepted', runId: task.runId, childSessionKey: task.childSessionKey } } }, spawn.ctx);
  Object.assign(task, { status: 'succeeded', endedAt: 100 });
  probe.emit({ ...probe.event, runId: task.runId, sessionKey: task.childSessionKey, sessionId: 'event-child-2-uuid' });
  return { flowId: flow, task };
}
const untilWakes = async (wakes, count) => { for (let i = 0; i < 200 && wakes.length < count; i++) await new Promise(resolve => setImmediate(resolve)); };

// #350 (OpenClaw 2026.11.13): the completion turn reviewed and reported the Flow; the settled-run review
// wake it had already queued ran two minutes later behind ACP relay follow-ups and posted the result again.
async function lateReviewWake(t, { cancellable, clock, terminalSummary }) {
  const wakes = [], sends = [];
  const system = { enqueueSessionEvent(text, options) {
    const receipt = { cancelled: 0, cancel() { receipt.cancelled++; return cancellable; }, accepted: Promise.resolve({ ok: true }), settled: new Promise(() => {}) };
    wakes.push({ text, options, receipt }); return receipt;
  } };
  const probe = await acpEventFixture(t, { system, clock, reportTransport: { post: async args => { sends.push(args); return { ts: '20.001' }; } } });
  if (terminalSummary) probe.task.terminalSummary = terminalSummary;
  probe.settle(); probe.emit();
  for (let i = 0; i < 200 && !wakes.length; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(wakes.length, 1); assert.equal(wakes[0].options.contextKey, 'rein-continuation-review');
  const wakeTurn = { ...src, runId: 'late-review-wake', trigger: 'event', senderId: undefined,
    inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } };
  const review = { action: 'review', flow: probe.begun.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Synthetic current-scope result verified', finalReply: 'ACP result for the thread.', effects: 'none' };
  return { ...probe, wakes, sends, wakeTurn, review };
}

test('#350 a review recorded in the completion turn withdraws the queued review wake before it runs', async t => {
  const { f, wakes, sends, wakeTurn, review } = await lateReviewWake(t, { cancellable: true });
  assert.equal((await f.call(review)).phase, 'complete');
  assert.equal(sends.length, 1); assert.equal(wakes[0].receipt.cancelled, 1);
  // The withdrawn wake is no longer claimable: a later plugin turn is not admitted as a wake.
  await f.runtime.beforeAgentRun({ prompt: wakes[0].text }, wakeTurn);
  assert.equal(f.runtime.beforePromptBuild({}, wakeTurn), undefined);
  assert.equal((await f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: { action: 'status' } }, { ...wakeTurn, toolCallId: 'w1' })).block, true);
  assert.equal(sends.length, 1);
});

test('#350 a review wake that already started after the review stays silent: NO_REPLY, no tools, no post', async t => {
  const { f, wakes, sends, wakeTurn, review } = await lateReviewWake(t, { cancellable: false });
  assert.equal((await f.call(review)).phase, 'complete');
  // Each settled write tries to withdraw it; the host had already started the turn, so it stays.
  assert.ok(wakes[0].receipt.cancelled >= 1);
  await f.runtime.beforeAgentRun({ prompt: wakes[0].text }, wakeTurn);
  const prompt = f.runtime.beforePromptBuild({}, wakeTurn);
  assert.deepEqual(prompt.toolsAllow, []); assert.match(prompt.prependContext, /Reply with exactly NO_REPLY/);
  for (const toolName of ['rein_continuation', 'sessions_spawn', 'exec', 'message'])
    assert.equal((await f.runtime.beforeToolCall({ toolName, params: {} }, { ...wakeTurn, toolCallId: `w-${toolName}` })).block, true, toolName);
  const slack = { channelId: 'slack', sessionKey: src.sessionKey, accountId: 'default', conversationId: 'channel:CFIXTURE1' };
  // Direct session-event dispatch on 11.13 passes the wake's runId to reply_payload_sending.
  for (const kind of ['final', 'block'])
    assert.equal((await f.runtime.reviewedReplySending({ kind, runId: wakeTurn.runId, payload: { text: 'ACP result for the thread, restated.' } }, slack)).cancel, true);
  // A wake queued behind an active run is delivered through routeReply without a runId: no per-run
  // cancel is possible there, so only the NO_REPLY prompt and the blocked tools apply.
  assert.equal(await f.runtime.reviewedReplySending({ kind: 'final', payload: { text: 'No runId on the queued path.' } }, slack), undefined);
  // message_sending carries a runId on 11.13 only inside a group-thread dispatch (future-proofing).
  assert.equal((await f.runtime.reportedFollowUpSending({ content: 'ACP result for the thread, restated.' }, { ...slack, runId: wakeTurn.runId })).cancel, true);
  // Exactly one delivery: the reviewed report.
  assert.equal(sends.length, 1);
  // Another run in the session is unaffected.
  assert.equal(await f.runtime.reviewedReplySending({ kind: 'final', runId: 'other-run', payload: { text: 'Unrelated answer.' } }, slack), undefined);
});

test('#350 two Flows in one session: reviewing A withdraws only A\'s wake; a wake naming unreviewed B is never silenced', async t => {
  const probe = await lateReviewWake(t, { cancellable: true });
  const { f, wakes, sends, wakeTurn, review } = probe;
  const second = await settleAnotherAcpRun(probe);
  await untilWakes(wakes, 2);
  assert.equal(wakes.length, 2); assert.ok(wakes[1].text.includes(second.flowId));
  assert.equal((await f.call(review)).phase, 'complete');
  assert.deepEqual(wakes.map(wake => wake.receipt.cancelled), [1, 0], 'only Flow A\'s wake is withdrawn');
  assert.equal(sends.length, 1);
  // B's own wake still runs normally and can review B.
  await f.runtime.beforeAgentRun({ prompt: wakes[1].text }, wakeTurn);
  assert.equal(f.runtime.beforePromptBuild({}, wakeTurn).toolsAllow, undefined);
  assert.equal(await f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: { action: 'status', flow: second.flowId } },
    { ...f.context, ...wakeTurn, toolCallId: 'b-status' }), undefined);
});

test('#350 a host-merged wake turn naming reviewed A and unreviewed B is not silenced', async t => {
  const probe = await lateReviewWake(t, { cancellable: false });
  const { f, wakes, wakeTurn, review } = probe;
  await settleAnotherAcpRun(probe);
  await untilWakes(wakes, 2);
  assert.equal((await f.call(review)).phase, 'complete');
  // The host merged both wakes into one turn, which consumes A's record (first in, first out).
  await f.runtime.beforeAgentRun({ prompt: `${wakes[0].text}\n${wakes[1].text}` }, wakeTurn);
  assert.equal(f.runtime.beforePromptBuild({}, wakeTurn).toolsAllow, undefined);
  assert.equal(await f.runtime.reviewedReplySending({ kind: 'final', runId: wakeTurn.runId, payload: { text: 'Review of B.' } },
    { channelId: 'slack', sessionKey: src.sessionKey, accountId: 'default' }), undefined);
});

test('#350 a wake turn whose prompt carries anything besides our review-wake lines runs normally', async t => {
  const { f, wakes, wakeTurn, review } = await lateReviewWake(t, { cancellable: false });
  assert.equal((await f.call(review)).phase, 'complete');
  await f.runtime.beforeAgentRun({ prompt: `${wakes[0].text}\nPlease also tell me the weather.` }, wakeTurn);
  assert.doesNotMatch(f.runtime.beforePromptBuild({}, wakeTurn).prependContext, /stale/);
});

test('#350 a deadline after an earlier continue sends a partial report before withdrawing its review wake', async t => {
  let now = 1000;
  const probe = await lateReviewWake(t, { cancellable: true, clock: () => now });
  const { f, wakes, begun, wakeTurn } = probe;
  assert.equal((await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1, outcome: 'continue',
    evidence: 'Partial result', gaps: 'Add the missing validation', effects: 'none', progress: true })).phase, 'ready');
  await settleAnotherAcpRun(probe, { flowId: begun.flowId });
  await untilWakes(wakes, 2);
  assert.equal(wakes.length, 2);
  // The deadline passes and another turn's status reconciles the Flow to a stop.
  now = 1000 + 3_600_001;
  await f.runtime.beforeAgentRun({}, f.context);
  const stopped = await f.call({ action: 'status', flow: begun.flowId });
  assert.ok(f.flows.get(begun.flowId).stateJson.report, 'the earlier continue review is still the Flow report');
  assert.equal(stopped.attempts.at(-1).review, undefined);
  assert.equal(probe.sends.length, 1);
  assert.match(probe.sends[0].text, /time limit/);
  assert.equal(stopped.nativeStatus, 'failed');
  assert.equal(stopped.delivery.ts, '20.001');
  assert.equal(wakes[1].receipt.cancelled, 1, 'the durable report now owns the answer');
  await f.runtime.beforeAgentRun({ prompt: wakes[1].text }, { ...wakeTurn, runId: 'deadline-wake' });
  assert.equal(f.runtime.beforePromptBuild({}, { ...wakeTurn, runId: 'deadline-wake' }), undefined);
});

test('#350 without prompt text the wake turn fails open and runs normally', async t => {
  const { f, wakeTurn, review } = await lateReviewWake(t, { cancellable: false });
  assert.equal((await f.call(review)).phase, 'complete');
  await f.runtime.beforeAgentRun({}, wakeTurn);
  assert.doesNotMatch(f.runtime.beforePromptBuild({}, wakeTurn)?.prependContext ?? '', /stale/);
});

test('#350 a continue review leaves the review wake in place: the supplement still needs the owner turn', async t => {
  const { f, wakes, sends, wakeTurn, begun } = await lateReviewWake(t, { cancellable: true });
  const continued = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1, outcome: 'continue',
    evidence: 'Partial result', gaps: 'Add the missing validation', effects: 'none', progress: true });
  assert.equal(continued.phase, 'ready');
  assert.equal(wakes[0].receipt.cancelled, 0, 'a continue review does not withdraw the wake');
  await f.runtime.beforeAgentRun({ prompt: wakes[0].text }, wakeTurn);
  assert.doesNotMatch(f.runtime.beforePromptBuild({}, wakeTurn).prependContext, /stale/);
  const ctx = { ...f.context, ...wakeTurn, toolCallId: 'wake-delegate' };
  const delegate = { action: 'delegate', flow: begun.flowId, instruction: 'Add the missing validation' };
  assert.equal(await f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: delegate }, ctx), undefined);
  assert.equal(sends.length, 0);
});

test('#350 a review wake that runs before any review still reviews and reports normally', async t => {
  const { f, wakes, sends, wakeTurn, review } = await lateReviewWake(t, { cancellable: true });
  await f.runtime.beforeAgentRun({ prompt: wakes[0].text }, wakeTurn);
  const prompt = f.runtime.beforePromptBuild({}, wakeTurn);
  assert.equal(prompt.toolsAllow, undefined); assert.doesNotMatch(prompt.prependContext, /stale/);
  const ctx = { ...f.context, ...wakeTurn, toolCallId: 'wake-review' };
  assert.equal(await f.runtime.beforeToolCall({ toolName: 'rein_continuation', params: review }, ctx), undefined);
  assert.equal((await f.runtime.toolFactory.create(ctx).execute('wake-review', review)).details.phase, 'complete');
  assert.equal(sends.length, 1);
  // The wake was already running, so nothing pending was withdrawn.
  assert.equal(wakes[0].receipt.cancelled, 0);
});

test('ACP settled lifecycle persists without parent review and survives restart with native wait unavailable', async t => {
  const { f, begun, task, emit, settle } = await acpEventFixture(t);
  settle(); emit(); await f.runtime.gatewayStop();
  const saved = f.flows.get(begun.flowId).stateJson;
  assert.equal(saved.phase, 'running'); assert.equal(saved.report, null);
  assert.equal(saved.attempts[0].settlement.source, 'native_acp_lifecycle');
  assert.equal(saved.attempts[0].settlement.taskId, task.id);
  assert.equal(saved.attempts[0].settlement.nativeStatus, 'succeeded');
  await f.restart();
  const reviewed = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'Synthetic current-scope result verified after restart', effects: 'none' });
  assert.equal(reviewed.phase, 'complete'); assert.equal(reviewed.attempts[0].settlement.source, 'native_acp_lifecycle');
});

test('settled ACP work requests one native review wake for the exact original thread', async t => {
  const probe = await acpEventFixture(t);
  const events = [], wakes = [];
  probe.f.dependencies.system.enqueueSystemEvent = (text, options) => events.push({text, options});
  probe.f.dependencies.system.requestHeartbeat = options => wakes.push(options);
  probe.settle(); probe.emit(); await new Promise(resolve => setImmediate(resolve));
  probe.emit(); await probe.f.runtime.gatewayStop();
  assert.equal(events.length, 1);
  assert.equal(events[0].options.sessionKey, src.sessionKey);
  assert.deepEqual(events[0].options.deliveryContext, origin);
  assert.ok(events[0].text.includes(probe.begun.flowId));
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].source, 'background-task');
  assert.equal(wakes[0].sessionKey, src.sessionKey);
  assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.report, null);
});

test('ACP lifecycle before accepted receipt survives capture replacement and is consumed by the original hook', async t => {
  const probe = await acpEventFixture(t, { accepted: false });
  const { f, begun, task, receipt, spawn, listeners } = probe;
  probe.settle(); probe.emit();
  // Let the first scan observe the still-launching attempt with no accepted run.
  await new Promise(resolve => setImmediate(resolve));
  const replacement = createTaskContinuation(f.dependencies);
  t.after(() => replacement.gatewayStop());
  assert.equal(listeners.size, 1);
  await replacement.beforeAgentRun({}, f.context);
  await f.runtime.afterToolCall(receipt, spawn.ctx);
  assert.equal(f.flows.get(begun.flowId).stateJson.attempts[0].settlement.source, 'native_acp_lifecycle');
  assert.equal(f.flows.get(begun.flowId).stateJson.attempts[0].settlement.runId, task.runId);
  await f.runtime.gatewayStop(); assert.equal(listeners.size, 1);
});

test('ACP early lifecycle pending scan is rechecked after acceptance rather than lost', async t => {
  const probe = await acpEventFixture(t, { accepted: false });
  probe.settle(); probe.emit();
  // Deliberately do not drain the scan before receipt persistence.
  await probe.f.runtime.afterToolCall(probe.receipt, probe.spawn.ctx);
  assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement.source, 'native_acp_lifecycle');
});

test('ACP event rejects untrusted routing, active tasks and contradictory or unsettled lifecycle facts', async t => {
  const variants = [
    { stream: 'assistant' }, { runId: 'foreign-run' }, { sessionKey: 'agent:codex:acp:foreign' },
    { agentId: 'foreign-agent' }, { sessionId: 'foreign-session' },
    { data: { executionSettled: false } }, { data: { executionSettled: undefined } },
    { data: { phase: 'start' } }, { data: { endedAt: NaN } }, { data: { phase: 'error' } },
    { data: { phase: 'error', status: 'completed' } }, { data: { livenessState: 'working' } },
    { data: { stopReason: 'toolUse' } }, { data: { yielded: true } }, { data: { pendingError: true } },
    { data: { childSessionKey: 'agent:codex:acp:foreign' } }, { data: { taskId: 'foreign-task' } },
    { data: { ownerKey: 'foreign-owner' } },
  ];
  for (const delta of variants) {
    const probe = await acpEventFixture(t); probe.settle();
    const event = { ...probe.event, ...delta, data: { ...probe.event.data, ...delta.data } };
    probe.emit(event); await probe.f.runtime.gatewayStop();
    assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement, undefined, JSON.stringify(delta));
  }
  for (const variation of ['revoked-member', 'reset-parent-session']) {
    const probe = await acpEventFixture(t); probe.settle();
    if (variation === 'revoked-member') probe.f.setMember(false);
    else {
      const inventory = probe.f.dependencies.session.listSessionEntries;
      probe.f.dependencies.session.listSessionEntries = options => options.agentId === 'codex' ? inventory(options)
        : [{ sessionKey: src.sessionKey, entry: { sessionId: 'reset-parent-uuid' } }];
    }
    probe.emit(); await probe.f.runtime.gatewayStop();
    assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement, undefined, variation);
  }
  for (const delta of [{ status: 'running', endedAt: undefined }, { ownerKey: 'foreign-owner' }, { scope: 'agent' },
    { runtime: 'subagent' }, { runId: 'foreign-run' }, { childSessionKey: 'agent:codex:acp:foreign' },
    { endedAt: undefined }, { id: 'foreign-task' }]) {
    const probe = await acpEventFixture(t); probe.settle(); Object.assign(probe.task, delta);
    probe.emit(); await probe.f.runtime.gatewayStop();
    assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement, undefined, JSON.stringify(delta));
  }
});

test('ACP failed, cancelled, timed-out and blocked lifecycle proof cannot complete a goal', async t => {
  for (const [status, data, terminalOutcome] of [
    ['failed', { phase: 'error' }], ['cancelled', { phase: 'end', status: 'cancelled', aborted: true, stopReason: 'stop' }],
    ['timed_out', { phase: 'error', status: 'timed_out', aborted: true, stopReason: 'timeout' }],
    ['succeeded', { phase: 'error', livenessState: 'blocked' }, 'blocked'],
    ['succeeded', { phase: 'end', status: 'completed' }, 'blocked'],
  ]) {
    const probe = await acpEventFixture(t); probe.settle(status);
    if (terminalOutcome) probe.task.terminalOutcome = terminalOutcome;
    probe.emit({ ...probe.event, data: { ...probe.event.data, ...data } }); await probe.f.runtime.gatewayStop();
    assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement.source, 'native_acp_lifecycle');
    await probe.f.restart();
    await assert.rejects(probe.f.call({ action: 'review', flow: probe.begun.flowId, scopeRevision: 1,
      outcome: 'complete', evidence: 'A terminal lifecycle is not success', effects: 'none' }), /complete_native_outcome_invalid/);
  }
});

test('development parent reads only its assigned settled ACP text and rechecks authority after I/O', async t => {
  const probe = await acpEventFixture(t, { development: true });
  const { f, begun, task } = probe;
  const attempt = f.flows.get(begun.flowId).stateJson.attempts[0];
  assert.match(attempt.reviewFile, /^acp-review-[a-f0-9]{64}\.md$/);
  assert.ok(attempt.task.includes(attempt.reviewFile));
  const reads = [];
  const contents = Buffer.from('Actual candidate list');
  f.dependencies.readFileWithinRoot = async args => { reads.push(args); return { buffer: contents }; };
  await f.restart();
  const request = { action: 'read_review_file', flow: begun.flowId, scopeRevision: 1 };
  await assert.rejects(f.call(request), /requires_terminal_task/);
  probe.settle();
  await assert.rejects(f.call({ ...request, scopeRevision: 2 }), /review_file_unavailable/);
  const result = await f.call(request);
  assert.equal(result.content, contents.toString());
  assert.equal(result.runId, task.runId);
  assert.equal(result.bytes, contents.length);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(reads, [{rootDir: config.cwd, relativePath: attempt.reviewFile, maxBytes: 65536,
    allowSymlinkTargetWithinRoot: false, rejectHardlinks: true, nonBlockingRead: true}]);
  const assigned = attempt.reviewFile;
  attempt.reviewFile = '../foreign.md';
  await assert.rejects(f.call(request), /review_file_unavailable/);
  delete attempt.reviewFile;
  await assert.rejects(f.call(request), /review_file_unavailable/);
  attempt.reviewFile = assigned;
  f.dependencies.readFileWithinRoot = async () => { f.setMember(false); return { buffer: contents }; };
  await f.restart();
  await assert.rejects(f.call(request), /authority_unavailable/);
});

async function reviewFixture(t, text) {
  const probe = await acpEventFixture(t, { development: true });
  const { f, begun } = probe;
  const source = { buffer: Buffer.from(text) };
  f.dependencies.readFileWithinRoot = async () => source;
  await f.restart();
  probe.settle();
  const read = options => f.call({ action: 'read_review_file', flow: begun.flowId, scopeRevision: 1, ...options });
  return { ...probe, source, read };
}

test('review views select exact multilingual lines and sections in a 60 KiB original', async t => {
  const lines = ['# Report', 'HEAD', '## Results', '你好 🌏', '### Nested', 'résumé', '## Results', 'before',
    'ordinary needle', 'after', 'UNRELATED', '', ...Array(1024).fill('正文 🌐 multilingual text. 日本語 العربية'), 'TAIL', ''];
  lines[11] = 'x'.repeat(60 * 1024 - Buffer.byteLength(lines.join('\r\n')));
  const original = lines.join('\r\n');
  const { read, source, f } = await reviewFixture(t, original);
  const schema = f.runtime.toolFactory.create(f.context).parameters.properties;
  for (const view of ['outline', 'section', 'range', 'match']) assert.ok(schema.view.enum.includes(view));
  for (const name of ['query', 'startLine', 'endLine', 'expectedSha256']) assert.ok(schema[name]);
  const full = await read(), outline = await read({ view: 'outline' });
  assert.equal(full.content, original);
  assert.equal(full.bytes, 61440);
  assert.deepEqual(await read({ view: 'full' }), full);
  assert.equal(outline.sha256, createHash('sha256').update(source.buffer).digest('hex'));
  assert.equal(outline.lineCount, lines.length);
  assert.deepEqual(outline.head, [{ line: 1, text: '# Report' }, { line: 2, text: 'HEAD' }]);
  assert.deepEqual(outline.tail, [{ line: lines.length - 1, text: 'TAIL' }, { line: lines.length, text: '' }]);
  assert.deepEqual(outline.headings.map(h => [h.level, h.startLine, h.endLine, h.title]),
    [[1, 1, lines.length, 'Report'], [2, 3, 6, 'Results'], [3, 5, 6, 'Nested'], [2, 7, lines.length, 'Results']]);
  await f.restart();
  const follow = options => read({ expectedSha256: outline.sha256, ...options });
  const hit = await follow({ view: 'match', query: 'Results' });
  assert.deepEqual(hit.heading, outline.headings[1]);
  assert.equal((await follow({ view: 'match', query: 'Results', startLine: 4 })).heading.startLine, 7);
  const section = await follow({ view: 'section', startLine: 3 });
  const nearby = await follow({ view: 'match', query: 'needle' });
  const range = await follow({ view: 'range', startLine: 4, endLine: 5 });
  for (const [result, from, to] of [[section, 3, 6], [nearby, 8, 10], [range, 4, 5]]) {
    assert.deepEqual([result.startLine, result.endLine], [from, to]);
    assert.equal(result.content, lines.slice(from - 1, to).join('\n'));
    assert.equal(result.contentBytes, Buffer.byteLength(result.content));
  }
  const sizes = [full, outline, hit, section, nearby, range].map(r => Buffer.byteLength(JSON.stringify(r)));
  t.diagnostic('UTF-8 JSON bytes (full, outline, heading hit, section, nearby, range) ' + sizes.join(', '));
  for (const result of [outline, hit, section, nearby, range]) {
    assert.equal(result.sha256, full.sha256);
    assert.equal(result.bytes, full.bytes);
    assert.doesNotMatch(JSON.stringify(result), /UNRELATED/);
    assert.ok(Buffer.byteLength(JSON.stringify(result)) < 1024);
  }
  source.buffer[lines[0].length + 2] = 88;
  for (const view of ['full', 'outline', 'match', 'range', 'section'])
    await assert.rejects(follow({ view }), /digest_mismatch/);
});

test('review views ignore fenced headings, page dense outlines and support plain text', async t => {
  const { read, source } = await reviewFixture(t, '  # First ###\n````js\n# inside\n```\n## still inside\n````\n~~~\n# code\n~~~\n# Last\n```\n# hidden');
  const outline = await read({ view: 'outline' });
  assert.deepEqual(outline.headings.map(h => [h.title, h.startLine, h.endLine]), [['First', 1, 9], ['Last', 10, 12]]);
  const expectedSha256 = outline.sha256;
  for (const options of [{ view: 'section', startLine: 3 }, { view: 'range', startLine: 1, endLine: 13 },
    { view: 'range', startLine: 3, endLine: 2 }, { view: 'range', startLine: 0, endLine: 1 },
    { view: 'outline', startLine: 1.1 }, { view: 'match', query: '' }, { view: 'index' }, { startLine: 1 }])
    await assert.rejects(read({ expectedSha256, ...options }), /view_invalid/);
  await assert.rejects(read({ view: 'range', startLine: 1, endLine: 2 }), /digest_required/);
  source.buffer = Buffer.from('一\r\n二\n');
  const plain = await read({ view: 'outline' });
  assert.deepEqual(plain.headings, []);
  assert.equal((await read({ view: 'range', startLine: 2, endLine: 3, expectedSha256: plain.sha256 })).content, '二\n');
  assert.equal((await read({ view: 'match', query: 'absent' })).matchLine, null);
  source.buffer = Buffer.from('🌏'.repeat(16384));
  const long = await read({ view: 'outline' });
  assert.ok(JSON.stringify(long).length < 1024);
  assert.doesNotMatch(JSON.stringify(long), /�/);
  source.buffer = Buffer.from('# A\n'.repeat(100));
  let page = await read({ view: 'outline' });
  const headings = [...page.headings];
  assert.ok(page.nextLine);
  while (page.nextLine) {
    assert.ok(page.nextLine > headings.at(-1).startLine && page.nextLine <= 100);
    page = await read({ view: 'outline', startLine: page.nextLine, expectedSha256: page.sha256 });
    headings.push(...page.headings);
  }
  assert.deepEqual(headings.map(h => h.startLine), Array.from({ length: 100 }, (_, i) => i + 1));
});

test('review views recheck revision, settlement and authority after reading', async t => {
  for (const race of ['revision', 'settlement', 'revocation']) {
    const { f, begun, task, read, source } = await reviewFixture(t, '# Private');
    // Native RunControl freezes the first terminal fact. Inject a conflicting
    // second observation at its public boundary instead of rewriting the ledger.
    const control = f.dependencies.runControl;
    let changed = false;
    if (race === 'settlement' && control) {
      const forOwner = control.forOwner;
      control.forOwner = (...args) => {
        const runs = forOwner(...args);
        return { ...runs, async resolve(token) {
          const run = await runs.resolve(token);
          return changed ? { ...run, endedAt: run.endedAt + 1 } : run;
        } };
      };
    }
    f.dependencies.readFileWithinRoot = async () => {
      changed = true;
      if (race === 'revision') f.flows.get(begun.flowId).revision++;
      if (race === 'settlement' && !control) task.endedAt++;
      if (race === 'revocation') f.setMember(false);
      return source;
    };
    await f.restart();
    await assert.rejects(read({ view: 'outline' }), race === 'revocation' ? /authority_unavailable/ : /review_file_changed/);
  }
});

test('pinned SDK confines the native owner wake to one bounded regular review file', async t => {
  const sqliteSdk = process.env.REIN_TEST_SQLITE_SDK;
  const sdkDir = sqliteSdk ? (sqliteSdk.startsWith('file:') ? sqliteSdk : pathToFileURL(sqliteSdk))
    : new URL('../vendor/openclaw/dist/plugin-sdk/sqlite-runtime.js', import.meta.url);
  const { readFileWithinRoot } = await import(new URL('file-access-runtime.js', sdkDir));
  const root = await mkdtemp(join(tmpdir(), 'rein-review-file-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { f, begun, settle } = await acpEventFixture(t, { development: true });
  f.dependencies.config = { ...f.dependencies.config, cwd: root };
  f.dependencies.readFileWithinRoot = readFileWithinRoot;
  const file = join(root, f.flows.get(begun.flowId).stateJson.attempts[0].reviewFile);
  const other = join(root, 'other.md');
  Object.assign(f.context, { runId: 'owner-wake', trigger: 'heartbeat', senderId: undefined,
    requesterSenderId: undefined, inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } });
  await f.restart(); settle();
  const request = { action: 'read_review_file', flow: begun.flowId, scopeRevision: 1 };
  const outline = { ...request, view: 'outline' };
  const rejectBoth = async () => {
    await assert.rejects(f.call(request));
    await assert.rejects(f.call(outline));
  };
  await writeFile(other, 'Unrelated file');
  await assert.rejects(f.call({ ...request, relativePath: 'other.md' }), /fixed_path/);
  await rejectBoth();
  await symlink(other, file); await rejectBoth(); await rm(file);
  await link(other, file); await rejectBoth(); await rm(file);
  await writeFile(file, Buffer.alloc(65537)); await rejectBoth();
  await writeFile(file, Buffer.from([255])); await rejectBoth();
  await writeFile(file, '正文'); assert.equal((await f.call(request)).content, '正文');
  assert.equal((await f.call(outline)).head[0].text, '正文');
  await assert.rejects(f.call({ ...outline, relativePath: 'other.md' }), /fixed_path/);
  f.setMember(false); await assert.rejects(f.call(request), /authority_unavailable/);
});

test('ACP lifecycle CAS retries preserve concurrent stop/change and never review or reset bounds', async t => {
  const probe = await acpEventFixture(t), binding = probe.f.tasks.async.managedFlows.bindSession();
  const original = binding.setWaiting; let raced = false;
  const initial = structuredClone(probe.f.flows.get(probe.begun.flowId).stateJson);
  binding.setWaiting = async args => {
    if (args.stateJson.attempts[0].settlement?.source === 'native_acp_lifecycle' && !raced) {
      raced = true; const current = probe.f.flows.get(probe.begun.flowId); current.revision++;
      current.stateJson.scopeRevision++;
      current.stateJson.pendingChange = { goal: 'New goal', criteria: 'New criteria' };
      current.stateJson.stopRequested = { at: 900, reason: 'change' }; current.stateJson.phase = 'cancellation_pending';
      return { applied: false, code: 'revision_conflict' };
    }
    return original(args);
  };
  probe.settle(); probe.emit(); await probe.f.runtime.gatewayStop();
  const saved = probe.f.flows.get(probe.begun.flowId).stateJson;
  assert.equal(raced, true); assert.equal(saved.scopeRevision, 2); assert.equal(saved.phase, 'cancellation_pending');
  assert.deepEqual(saved.pendingChange, { goal: 'New goal', criteria: 'New criteria' });
  assert.equal(saved.stopRequested.reason, 'change'); assert.equal(saved.report, null);
  assert.equal(saved.deadlineAt, initial.deadlineAt); assert.equal(saved.maxAttempts, initial.maxAttempts);
  assert.equal(saved.attempts[0].scopeRevision, 1); assert.equal(saved.attempts[0].settlement.source, 'native_acp_lifecycle');
});

test('ACP lifecycle duplicates share one pending write; shutdown unsubscribes then drains and start is idempotent', async t => {
  const probe = await acpEventFixture(t), binding = probe.f.tasks.async.managedFlows.bindSession();
  const original = binding.setWaiting; let release, enter, writes = 0;
  const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  binding.setWaiting = async args => {
    // Count only the transition into settlement. Retry reservations preserve the same proof.
    if (args.stateJson.attempts[0].settlement?.source === 'native_acp_lifecycle' &&
        !probe.f.flows.get(args.flowId).stateJson.attempts[0].settlement) { writes++; enter(); await gate; }
    return original(args);
  };
  probe.settle(); for (let index = 0; index < 20; index++) probe.emit();
  await entered;
  let stopped = false; const stopping = probe.f.runtime.gatewayStop().then(() => { stopped = true; });
  assert.equal(probe.listeners.size, 0); await Promise.resolve(); assert.equal(stopped, false);
  release(); await stopping;
  assert.equal(writes, 1); assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement.source, 'native_acp_lifecycle');
  await probe.f.runtime.gatewayStart({}, {}); await probe.f.runtime.gatewayStart({}, {});
  assert.equal(probe.listeners.size, 1);
  probe.emit(); await probe.f.runtime.gatewayStop(); assert.equal(writes, 1);
});


test('ACP lifecycle rejects a terminal task fingerprint changed by the second public scoped resolve', async t => {
  const probe = await acpEventFixture(t), runs = probe.f.tasks.async.runs.bindSession();
  const original = runs.resolve; let reads = 0;
  runs.resolve = async token => {
    const task = await original(token);
    if (token === probe.task.id && ++reads === 2) return { ...task, endedAt: task.endedAt + 1 };
    return task;
  };
  probe.settle(); probe.emit(); await probe.f.runtime.gatewayStop();
  assert.equal(reads, 2);
  assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.attempts[0].settlement, undefined);
});


async function parentObserverRace(t, action = 'status', afterProof) {
  const probe = await acpEventFixture(t); probe.settle();
  if (action === 'review') {
    await probe.f.call({ action: 'status', flow: probe.begun.flowId });
    let waits = 0;
    probe.f.dependencies.subagent.waitForRun = async () => ++waits === 1 ? { status: 'timeout' }
      : { runId: probe.task.runId, status: 'ok', endedAt: 100 };
  }
  const binding = probe.f.tasks.async.managedFlows.bindSession(), runs = probe.f.tasks.async.runs.bindSession();
  const originalResolve = runs.resolve;
  let releaseProof, injected = false, reads = 0;
  const proofWritten = new Promise(resolve => { releaseProof = resolve; }), attempts = [];
  for (const method of ['setWaiting', 'finish']) {
    const original = binding[method];
    binding[method] = async args => {
      const result = await original(args), proof = args.stateJson.attempts[0].settlement?.source;
      attempts.push({ method, applied: result.applied, expectedRevision: args.expectedRevision, proof });
      if (result.applied && proof === 'native_acp_lifecycle') releaseProof();
      return result;
    };
  }
  runs.resolve = async token => {
    const task = await originalResolve(token);
    if (token === probe.task.id && !injected && ++reads === (action === 'review' ? 2 : 1)) {
      injected = true; probe.emit(); await proofWritten; await afterProof?.(probe);
    }
    return task;
  };
  const args = action === 'review' ? { action, flow: probe.begun.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'Current-scope synthetic coding result verified', effects: 'none' }
    : { action, flow: probe.begun.flowId };
  return { probe, binding, attempts, args };
}

test('explicit status and review transparently retry one receipt-only observer CAS race', async t => {
  for (const action of ['status', 'review']) {
    const { probe, args, attempts } = await parentObserverRace(t, action);
    const result = await probe.f.call(args);
    assert.equal(result.phase, action === 'status' ? 'review' : 'complete');
    assert.equal(result.attempts[0].settlement.source, 'native_acp_lifecycle');
    assert.equal(attempts.filter(attempt => !attempt.applied).length, 1);
    assert.equal(probe.f.flows.get(probe.begun.flowId).stateJson.scopeRevision, 1);
    assert.equal(probe.f.cancellations(), 0);
  }
});

test('observer conflict retry rejects concurrent scope, stop, bounds, report and owner changes', async t => {
  for (const variation of ['scope', 'stop', 'bounds', 'report', 'owner']) {
    const { probe, args, attempts } = await parentObserverRace(t, 'status', async probe => {
      const binding = probe.f.tasks.async.managedFlows.bindSession(), flow = probe.f.flows.get(probe.begun.flowId);
      const state = structuredClone(flow.stateJson);
      if (variation === 'scope') { state.scopeRevision++; state.pendingChange = { goal: 'New scope', criteria: 'New criteria' }; }
      if (variation === 'stop') state.stopRequested = { at: 1000, reason: 'stop' };
      if (variation === 'bounds') state.deadlineAt++;
      if (variation === 'report') state.report = { outcome: 'blocked', gaps: 'Concurrent handoff' };
      await binding.setWaiting({ flowId: flow.flowId, expectedRevision: flow.revision, stateJson: state });
      if (variation === 'owner') flow.ownerKey = 'foreign-owner';
    });
    // Owner-scoped stores (native TaskFlow, sqlite) report a Flow moved to another owner as not_found.
    await assert.rejects(probe.f.call(args), sqliteFlowStoreMode && variation === 'owner' ? /rein_continuation_not_found/ : /rein_continuation_revision_conflict/, variation);
    assert.equal(attempts.filter(attempt => !attempt.applied).length, 1, variation);
    const state = probe.f.flows.get(probe.begun.flowId).stateJson;
    if (variation === 'scope') assert.equal(state.scopeRevision, 2);
    if (variation === 'stop') assert.equal(state.stopRequested.reason, 'stop');
    assert.notEqual(state.phase, 'complete');
  }
});

test('observer conflict retry rechecks authority, source session, unchanged arguments and exact native fingerprint', async t => {
  for (const variation of ['authority', 'source-session', 'native-fingerprint', 'arguments']) {
    let request;
    const { probe, args } = await parentObserverRace(t, 'status', async probe => {
      if (variation === 'authority') probe.f.setMember(false);
      if (variation === 'source-session') {
        const original = probe.f.dependencies.session.listSessionEntries;
        probe.f.dependencies.session.listSessionEntries = options => options.agentId === 'codex' ? original(options)
          : [{ sessionKey: src.sessionKey, entry: { sessionId: 'reset-uuid' } }];
      }
      if (variation === 'native-fingerprint') probe.task.terminalSummary = 'Changed after the parent observation';
      if (variation === 'arguments') request.flow = 'another-flow';
    });
    request = args;
    await assert.rejects(probe.f.call(args), /revision_conflict|authority_unavailable|session_changed/, variation);
    assert.equal(probe.f.flows.get(probe.begun.flowId).status, 'waiting');
  }
});

test('observer conflict is not retried for all-flow status, stop, change or delegate', async t => {
  for (const action of ['all-status', 'stop', 'change', 'delegate']) {
    const { probe, args, attempts } = await parentObserverRace(t, action === 'all-status' ? 'status' : action);
    if (action === 'all-status') delete args.flow;
    if (action === 'change') { args.goal = 'New goal'; args.criteria = 'New criteria'; }
    if (action === 'delegate') args.instruction = 'Must not be replayed';
    await assert.rejects(probe.f.call(args), /rein_continuation_revision_conflict/, action);
    assert.equal(attempts.filter(attempt => !attempt.applied).length, 1, action);
    const state = probe.f.flows.get(probe.begun.flowId).stateJson;
    assert.equal(state.stopRequested, null); assert.equal(state.scopeRevision, 1); assert.equal(state.report, null);
  }
});

test('receipt-only observer conflict permits at most one automatic recomputation', async t => {
  const { probe, args, attempts, binding } = await parentObserverRace(t);
  const original = binding.setWaiting; let secondConflict = false;
  binding.setWaiting = async request => {
    if (!secondConflict && request.stateJson.phase === 'review' &&
        request.stateJson.attempts[0].settlement?.source === 'native_acp_lifecycle') {
      secondConflict = true;
      const current = probe.f.flows.get(probe.begun.flowId);
      await original({ flowId: current.flowId, expectedRevision: current.revision, stateJson: structuredClone(current.stateJson) });
    }
    return original(request);
  };
  await assert.rejects(probe.f.call(args), /rein_continuation_revision_conflict/);
  assert.equal(secondConflict, true);
  assert.equal(attempts.filter(attempt => !attempt.applied).length, 2);
  assert.equal(probe.f.flows.get(probe.begun.flowId).status, 'waiting');
});

test('development file writes require an authorized development source and matching delivery audience', async () => {
  const f = fixture(), writes = [];
  f.dependencies.config = { ...config, channel: { ...config.channel, channelId: 'CTEST001' }, additionalChannelIds: [src.chatId] };
  f.dependencies.writeFileWithinRoot = async args => { writes.push(args); };
  await f.restart();
  const request = { action: 'write_development_file', relativePath: 'src/test.py', content: 'pass\n' };
  for (const relativePath of ['../runtime/openclaw.json', '/etc/file', '.git/config', 'src/../../escape'])
    await assert.rejects(f.call({ ...request, relativePath }), /development_file_invalid/);
  const result = await f.call(request);
  assert.match(result.relativePath, /^development\/[a-f0-9]{64}\/src\/test\.py$/);
  assert.equal(writes[0].rootDir, config.cwd);
  f.context.deliveryContext = { ...origin, to: 'channel:CTEST001' };
  await assert.rejects(f.call(request), /development_channel_required/);
  assert.equal(writes.length, 1);
});

test('short ACP assignment reference expands only at canonical launch for its prepared scope and attempt', async () => {
  const f = fixture(); await f.restart();
  const flow = await f.call({ action: 'begin', runtime: 'acp', goal: 'Build fixture', criteria: 'Run four tests' });
  const assignment = await f.call({ action: 'delegate', flow: flow.flowId, instruction: 'Implement and test' });
  assert.equal((await f.call({ action: 'delegate', flow: flow.flowId })).spawnTask, assignment.spawnTask);
  const params = { runtime: 'acp', task: assignment.spawnTask, agentId: 'codex' };
  const wrapper = { toolName: 'tool_call', params: { id: 'openclaw:core:sessions_spawn', args: params } };
  assert.equal(await f.runtime.beforeToolCall(wrapper, f.context), undefined);
  for (const task of [assignment.spawnTask + ':stale', assignment.spawnTask + ' extra']) {
    assert.equal((await f.spawn(assignment, { ...params, task })).gate.block, true);
  }
  assert.equal((await f.spawn(assignment, { ...params, runtime: 'subagent' })).gate.block, true);
  assert.equal(assignment.task, undefined);
  assert.deepEqual((await f.spawn(assignment, params)).gate.params, { ...params, task: f.storedTask(assignment) });
  assert.equal((await f.spawn(assignment, params)).gate.block, true);
});

test('ACP lifecycle saves and wakes when run lookup switches to a linked projection', async t => {
  const probe = await acpEventFixture(t);
  const { f, task, begun } = probe;
  const runs = f.tasks.async.runs.bindSession(), original = runs.resolve;
  runs.resolve = async token => token === task.runId
    ? { ...task, id: 'managed-projection' } : original(token);
  const wakes = [];
  f.dependencies.system.requestHeartbeat = event => wakes.push(event);
  probe.settle(); probe.emit();
  await f.runtime.gatewayStop();
  const receipt = f.flows.get(begun.flowId).stateJson.attempts[0].settlement;
  assert.equal(receipt?.taskId, task.id);
  assert.equal(wakes.length, 1);
  await f.restart();
  const result = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1,
    outcome: 'complete', evidence: 'Checked the completed coding assignment', effects: 'confirmed' });
  assert.equal(result.phase, 'complete');
  assert.equal(result.attempts[0].taskId, task.id);
});

test('native spawn argument overlay clears parent-only delivery and preserves the admitted thread', async () => {
  const f = fixture(); await f.restart();
  const prepared = await f.prepare();
  const { gate, event } = await f.spawn(prepared, { completionTarget: 'parent' });
  const nativeParams = { ...event.params, ...gate.params };
  assert.equal(nativeParams.completionTarget, undefined);
  assert.equal(nativeParams.task, prepared.task);
  assert.deepEqual(f.flows.get(prepared.flowId).requesterOrigin, origin);
});

async function reviewedSlackFlow(reportTransport) {
  const f = fixture();
  f.dependencies.reportTransport = reportTransport;
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Research finished' });
  const review = { action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Internal reviewer evidence', finalReply: 'The three verified options are A, B and C.', effects: 'none' };
  return { f, review };
}

test('review finishes with a Slack receipt for the original thread', async () => {
  const sends = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => { sends.push(args); return { ts: '12.123' }; } });
  await assert.rejects(f.call({ ...review, finalReply: undefined }), /final_reply_required/);
  const done = await f.call(review);
  assert.equal(done.nativeStatus, 'succeeded');
  assert.equal(sends.length, 1);
  assert.equal(sends[0].text, review.finalReply);
  assert.equal(done.envelope.outcome, 'completed');
  assert.deepEqual(done.delivery, { channel: src.chatId, thread: origin.threadId, ts: '12.123' });
});

test('#380: a finalReply with only escaped line breaks reaches Slack with real ones; code and real line breaks are kept', async () => {
  // The 2026-12-01 report: every line break arrived as a literal backslash-n, with inline code in the text.
  const incident = '已在本地排查已生成的 Token 消耗报告：\\n\\n1. **本地未发现报告**：检索了工作区。\\n2. **原因**：任务（`nori-daily-agent-receipt`）每天运行。\\r\\n结束。';
  assert.equal(unescapeFinalReply(incident),
    '已在本地排查已生成的 Token 消耗报告：\n\n1. **本地未发现报告**：检索了工作区。\n2. **原因**：任务（`nori-daily-agent-receipt`）每天运行。\n结束。');
  // A fence escaped together with the rest of the reply is restored; inline code is kept.
  assert.equal(unescapeFinalReply('Run:\\n\\n```js\\nconst a = 1;\\nconsole.log("x")\\n```\\n- Done with `\\n` kept.'),
    'Run:\n\n```js\nconst a = 1;\nconsole.log("x")\n```\n- Done with `\\n` kept.');
  assert.equal(unescapeFinalReply('Steps:\\n- one\\n- two'), 'Steps:\n- one\n- two', 'an escaped list');
  assert.equal(unescapeFinalReply('Escaped backslash \\\\n stays\\n\\nNext'), 'Escaped backslash \\\\n stays\n\nNext', 'an even run of backslashes is not a line break');
  for (const kept of [
    'Split lines with `\\n` in JavaScript.',                 // inline code that shows the escape
    'Saved to C:\\new\\notes.txt',                            // a Windows path
    'The gradient is $\\nabla f$ and \\neq 0.',                // LaTeX
    'Send {"a":"x\\ny"} as the body.',                        // a JSON string
    'Use /\\n+/g to split.',                                   // a regex
    'Run:\\n```\nprintf "a\\nb"\n```',                         // has a real line break: left alone
    'Line one\nLine two mentions \\n literally.',              // real line breaks: left alone
    'No escapes at all.',
  ]) assert.equal(unescapeFinalReply(kept), kept, kept);
  const sends = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => { sends.push(args); return { ts: '12.124' }; } });
  await assert.rejects(f.call({ ...review, finalReply: '\\n\\n' }), /final_reply_required/, 'a reply that is only escaped line breaks is empty');
  const done = await f.call({ ...review, finalReply: incident });
  assert.equal(sends.length, 1);
  assert.equal(sends[0].text, unescapeFinalReply(incident), 'Slack receives real line breaks');
  assert.ok(!sends[0].text.includes('\\n'));
  assert.equal(done.slackReport.text, sends[0].text, 'the stored report matches what was sent, so a retry resends the same text');
});

test('restart reconciles a lost thread acknowledgement without sending the report again', async () => {
  const sends = [];
  let found = false;
  const { f, review } = await reviewedSlackFlow({
    post: async args => { sends.push(args); throw Error('lost ack'); },
    lookup: async args => { assert.equal(args.id, sends[0].id); return found ? { ts: '13.123' } : {}; },
  });
  assert.equal((await f.call(review)).nativeStatus, 'waiting');
  await f.runtime.gatewayStop();
  await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal((await f.call({ action: 'status', flow: review.flow })).phase, 'awaiting_slack_receipt');
  found = true;
  await Promise.all([f.call({ action: 'status', flow: review.flow }), f.call({ action: 'status', flow: review.flow })]);
  assert.equal(sends.length, 1);
  assert.equal(f.flows.get(review.flow).status, 'succeeded');
  await f.runtime.gatewayStop();
});

test('an explicit channel rejection is retained and cannot finish the Super Agent flow', async () => {
  const sends = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => {
    sends.push(args); return args.thread ? { threadRejected: true } : { rejected: 'not_in_channel' };
  } });
  const result = await f.call(review);
  assert.equal(result.nativeStatus, 'waiting');
  assert.equal(result.delivery, 'not_in_channel');
  assert.deepEqual(sends.map(s => [s.channelId, s.thread]), [[src.chatId, origin.threadId], [src.chatId, null]]);
  assert.equal(sends[0].id, sends[1].id);
});

test('a fresh controller resumes the durable channel route after a crash before fallback I/O', async () => {
  const destinations = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => {
    destinations.push(args.thread);
    return args.thread ? { threadRejected: true } : { ts: '14.123' };
  } });
  const binding = f.tasks.async.managedFlows.bindSession();
  const save = binding.setWaiting;
  let crashed = false;
  binding.setWaiting = async args => {
    const result = await save(args);
    if (!crashed && args.stateJson.slackReport?.thread === null) {
      crashed = true;
      throw Error('fixture process stopped after route commit');
    }
    return result;
  };
  // The review itself succeeds: the report is durable and recovery owns the rest.
  assert.equal((await f.call(review)).phase, 'awaiting_slack_receipt');
  assert.ok(crashed);
  assert.deepEqual(destinations, [origin.threadId]);
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.deepEqual(destinations, [origin.threadId, null]);
  assert.equal(f.flows.get(review.flow).status, 'succeeded');
  await f.runtime.gatewayStop();
});

test('only an explicit rejection can be retried after access to the channel is restored', async () => {
  let restored = false;
  const sends = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => {
    sends.push(args); return restored ? { ts: '14.456' } : { rejected: 'not_in_channel' };
  } });
  await f.call(review);
  restored = true;
  const result = await f.call({ action: 'retry_delivery', flow: review.flow });
  assert.equal(result.nativeStatus, 'succeeded');
  assert.equal(sends.length, 2);
  assert.equal(sends[0].id, sends[1].id);
  const event = { kind: 'final', runId: f.context.runId, payload: { text: review.finalReply } };
  const ctx = { sessionKey: src.sessionKey, accountId: origin.accountId, conversationId: origin.to, channelId: 'slack' };
  assert.equal((await f.runtime.reviewedReplySending(event, ctx)).cancel, true);
  assert.equal(await f.runtime.reviewedReplySending({ ...event, runId: 'different' }, ctx), undefined);
  assert.equal(await f.runtime.reviewedReplySending({ ...event, payload: { ...event.payload, mediaUrl: 'asset' } }, ctx), undefined);
  assert.equal(await f.runtime.reviewedReplySending(event, { ...ctx, conversationId: 'channel:OTHER' }), undefined);
});

test('a report awaiting its Slack receipt is reconciled on start without a model wake or recovery marker', async () => {
  const sends = [], events = [];
  let lookups = 0, found = false;
  const { f, review } = await reviewedSlackFlow({
    post: async args => { sends.push(args); throw Error('lost ack'); },
    lookup: async () => { lookups++; return found ? { ts: '15.123' } : {}; },
  });
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
  assert.equal((await f.call(review)).phase, 'awaiting_slack_receipt');
  for (let start = 0; start < 3; start++) {
    await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  }
  const pending = f.flows.get(review.flow);
  assert.equal(pending.status, 'waiting');
  assert.equal(pending.stateJson.recoveryWake, undefined);
  assert.equal(events.length, 0);
  assert.equal(lookups, 3);
  found = true;
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(f.flows.get(review.flow).status, 'succeeded');
  assert.equal(sends.length, 1);
  assert.equal(events.length, 0);
  await f.runtime.gatewayStop();
});

test('a failed authorization check before posting never strands an unsent claim', async () => {
  const sends = [];
  let denyAfterClaim = true;
  const { f, review } = await reviewedSlackFlow({
    post: async args => { sends.push(args); f.setMember(true); return { ts: '16.123' }; },
    lookup: async () => { throw Error('lookup must not run without a send'); },
  });
  const binding = f.tasks.async.managedFlows.bindSession();
  const save = binding.setWaiting;
  binding.setWaiting = async args => {
    const result = await save(args);
    // Authority lapses right after the claim is saved, before the platform call.
    if (denyAfterClaim && args.stateJson.slackReport?.attemptedAt != null) { denyAfterClaim = false; f.setMember(false); }
    return result;
  };
  const done = await f.call(review);
  assert.equal(sends.length, 1);
  assert.equal(done.nativeStatus, 'succeeded');
});

test('a human can resend an unconfirmed report or close it without sending', async () => {
  for (const action of ['retry_delivery', 'stop']) {
    const sends = [];
    let fail = true;
    const { f, review } = await reviewedSlackFlow({
      post: async args => { sends.push(args); if (fail) throw Error('lost ack'); return { ts: '17.123' }; },
      lookup: async () => { throw Error('history scope missing'); },
    });
    assert.equal((await f.call(review)).phase, 'awaiting_slack_receipt');
    assert.equal((await f.call({ action: 'status', flow: review.flow })).slackReport.waitingReason, 'slack_history_unavailable');
    fail = false;
    if (action === 'retry_delivery')
      await assert.rejects(f.call({ action, flow: review.flow }), /acceptDuplicateRisk/);
    const result = await f.call({ action, flow: review.flow, ...(action === 'retry_delivery' ? { acceptDuplicateRisk: true } : {}) });
    if (action === 'retry_delivery') {
      assert.equal(result.nativeStatus, 'succeeded');
      assert.equal(sends.length, 2);
      assert.equal(sends[0].id, sends[1].id);
      assert.equal(result.slackReport.retries.length, 1);
    } else {
      assert.equal(result.nativeStatus, 'failed');
      assert.equal(result.phase, 'report_unconfirmed');
      assert.equal(result.delivery, 'unconfirmed_closed');
      assert.equal(sends.length, 1);
    }
  }
});

test('another authorized member can inspect and close a report after the requester loses access', async () => {
  const sends = [];
  let aliceAllowed = true;
  const f = fixture();
  f.dependencies.authorize = async source => source.senderId === 'UBOB0001' || aliceAllowed;
  f.dependencies.reportTransport = {
    post: async args => { sends.push(args); throw Error('lost ack'); },
    lookup: async () => ({}),
  };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Research finished' });
  await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Internal reviewer evidence', finalReply: 'The three verified options are A, B and C.', effects: 'none' });
  aliceAllowed = false;
  Object.assign(f.context, { runId: 'bob-run', senderId: 'UBOB0001', requesterSenderId: 'UBOB0001' });
  await f.runtime.beforeAgentRun({}, f.context);
  assert.equal((await f.call({ action: 'status', flow: prepared.flowId })).phase, 'awaiting_slack_receipt');
  const before = structuredClone(f.flows.get(prepared.flowId));
  await assert.rejects(f.call({ action: 'retry_delivery', flow: prepared.flowId, acceptDuplicateRisk: true }), /authority_unavailable/);
  assert.deepEqual(f.flows.get(prepared.flowId), before);
  const closed = await f.call({ action: 'stop', flow: prepared.flowId });
  assert.equal(closed.phase, 'report_unconfirmed');
  assert.equal(sends.length, 1);
});

test('stop after access returns closes a due Slack retry without posting it', async t => {
  const sends = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => {
    sends.push(args);
    return sends.length === 1 ? { retryAfter: 60 } : { ts: '17.234' };
  } });
  const waiting = await f.call(review);
  f.dependencies.clock = () => waiting.slackReport.retryAt + 1;
  f.setMember(false);
  await f.restart();
  await f.runtime.gatewayStart({}, {});
  t.after(() => f.runtime.gatewayStop());
  assert.equal(sends.length, 1);
  f.setMember(true);
  Object.assign(f.context, { runId: 'bob-run', senderId: 'UBOB0001', requesterSenderId: 'UBOB0001' });
  await f.runtime.beforeAgentRun({}, f.context);
  const closed = await f.call({ action: 'stop', flow: review.flow });
  assert.equal(sends.length, 1);
  assert.equal(closed.delivery, 'unconfirmed_closed');
  assert.equal(closed.slackReport.id, waiting.slackReport.id);
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal((await f.call({ action: 'status', flow: review.flow })).phase, 'report_unconfirmed');
  assert.equal(sends.length, 1);
});

test('stop after access returns closes expired work before delegation without a deadline post', async () => {
  const f = fixture(), sends = [];
  let now = 1000;
  f.dependencies.clock = () => now;
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '17.236' }; } };
  await f.restart();
  const flow = await f.call({ action: 'begin', goal: 'Compare tools', criteria: 'Three sources', runtime: 'acp' });
  f.setMember(false);
  now = flow.deadlineAt + 1;
  await f.runtime.checkDeadlines();
  f.setMember(true);
  f.context.runId = 'stop-before-delegation';
  await f.runtime.beforeAgentRun({}, f.context);
  const stopped = await f.call({ action: 'stop', flow: flow.flowId });
  assert.equal(sends.length, 0);
  assert.equal(stopped.phase, 'stopped');
  assert.equal(stopped.stopRequested.reason, 'stop');
  assert.equal(stopped.attempts.length, 0);
});

for (const status of ['succeeded', 'failed']) {
  test(`stop after access returns suppresses the deadline report for a late ACP run that ${status}`, async t => {
    const sends = [], wakes = [];
    let now = 1000;
    const { f, begun, task } = await acpEventFixture(t, {
      clock: () => now,
      system: { enqueueSystemEvent: text => wakes.push(text), requestHeartbeat() {} },
      reportTransport: { post: async args => { sends.push(args); return { ts: '17.235' }; } },
    });
    f.setMember(false);
    now = begun.deadlineAt + 1;
    Object.assign(task, { status, endedAt: now, terminalSummary: 'Late work' });
    f.dependencies.subagent.waitForRun = async () => ({
      runId: task.runId, status: status === 'succeeded' ? 'ok' : 'error', endedAt: task.endedAt,
    });
    await f.runtime.checkDeadlines();
    assert.equal(sends.length, 0);
    f.setMember(true);
    f.context.runId = 'stop-after-restore';
    await f.runtime.beforeAgentRun({}, f.context);
    const stopped = await f.call({ action: 'stop', flow: begun.flowId });
    assert.equal(sends.length, 0);
    assert.equal(stopped.stopRequested.reason, 'stop');
    assert.equal(stopped.phase, 'stopped');
    assert.equal(stopped.attempts.length, 1);
    assert.equal(stopped.attempts[0].nativeStatus, status);
    assert.equal(stopped.attempts[0].cancellation.status, 'not_needed');
    await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
    await f.runtime.checkDeadlines();
    assert.equal(sends.length, 0);
    assert.equal(wakes.length, 0);
  });
}

test('a Slack receipt survives a concurrent write to the same Flow', async () => {
  let f;
  const { f: fx, review } = await reviewedSlackFlow({ post: async () => {
    // Another writer (for example a lifecycle fact) bumps the revision mid-post.
    const flow = f.flows.get(review.flow);
    Object.assign(flow, { revision: flow.revision + 1, stateJson: { ...flow.stateJson, lifecycleNote: 'concurrent' } });
    return { ts: '18.123' };
  } });
  f = fx;
  const done = await f.call(review);
  assert.equal(done.nativeStatus, 'succeeded');
  assert.equal(f.flows.get(review.flow).stateJson.lifecycleNote, 'concurrent');
  assert.deepEqual(done.delivery, { channel: src.chatId, thread: origin.threadId, ts: '18.123' });
});

test('gateway start wakes only the ordinary waiting Flow when the same owner also has a pending report', async () => {
  const events = [];
  let lookups = 0;
  const { f, review } = await reviewedSlackFlow({
    post: async () => { throw Error('lost ack'); },
    lookup: async () => { lookups++; return {}; },
  });
  f.dependencies.system = { enqueueSystemEvent: (text, ctx) => events.push({ text, ctx }), requestHeartbeat() {} };
  await f.call(review);
  const ordinary = await f.call({ action: 'begin', goal: 'Draft a volunteer schedule', criteria: 'One week, two shifts', runtime: 'subagent' });
  for (let start = 0; start < 2; start++) {
    await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  }
  assert.equal(events.length, 1);
  assert.ok(events[0].text.includes(ordinary.flowId));
  assert.ok(!events[0].text.includes(review.flow));
  assert.ok(f.flows.get(ordinary.flowId).stateJson.recoveryWake);
  assert.equal(f.flows.get(review.flow).stateJson.recoveryWake, undefined);
  assert.equal(lookups, 2);
  await f.runtime.gatewayStop();
});

async function reportedSession(transport = { post: async () => ({ ts: '19.123' }), lookup: async () => ({}) }) {
  const time = { now: 1000 };
  const f = fixture();
  f.dependencies.clock = () => time.now;
  f.dependencies.reportTransport = transport;
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Research finished' });
  // The requester's turn ends; the completion arrives in a native announce turn.
  f.runtime.agentEnd({}, f.context);
  time.now = 2000;
  Object.assign(f.context, { runId: 'native-announce', trigger: 'heartbeat', senderId: undefined, requesterSenderId: undefined,
    inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: 'agent:main:subagent:child' } });
  await f.runtime.beforeAgentRun({}, f.context);
  const review = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Internal reviewer evidence', finalReply: 'The three verified options are A, B and C.', effects: 'none' }).catch(error => error);
  f.runtime.agentEnd({}, f.context);
  const ctx = { channelId: 'slack', accountId: origin.accountId, conversationId: origin.to, sessionKey: src.sessionKey };
  const send = (content = 'First heartbeat alert: ... the results, restated.', over = {}) =>
    f.runtime.reportedFollowUpSending({ to: origin.to, content }, { ...ctx, ...over });
  return { f, time, prepared, review, ctx, send };
}

test('a wake reply after a delivered managed report is suppressed while the report owns the conclusion', async () => {
  const { f, time, review, send } = await reportedSession();
  assert.equal(review.nativeStatus, 'succeeded', String(review));
  time.now = 3000;
  assert.equal((await send()).cancel, true);
  // Other sessions, accounts and conversations are untouched.
  assert.equal(await send(undefined, { sessionKey: 'agent:main:slack:channel:other' }), undefined);
  assert.equal(await send(undefined, { accountId: 'other' }), undefined);
  assert.equal(await send(undefined, { conversationId: 'channel:OTHER' }), undefined);
  assert.equal(await send(undefined, { channelId: 'discord' }), undefined);
  // The ownership window ends.
  time.now = 2000 + 10 * 60_000;
  assert.equal(await send(), undefined);
  // A restarted controller never suppresses for a report it did not create.
  time.now = 3000;
  await f.restart();
  f.runtime.agentEnd({}, f.context);
  assert.equal(await send(), undefined);
});

test('any human message after the task began keeps later replies visible, including one injected into a running turn', async () => {
  const { f, time, send } = await reportedSession();
  time.now = 2500;
  // OpenClaw injected a follow-up question into the active run: no new run starts.
  f.runtime.messageReceived({ content: 'can you also check X?' }, { channelId: 'slack', accountId: origin.accountId, sessionKey: src.sessionKey });
  time.now = 3000;
  assert.equal(await send('Here is X.'), undefined);
});

test('an active or just-ended human turn keeps its reply visible', async () => {
  const { f, time, send } = await reportedSession();
  time.now = 2500;
  Object.assign(f.context, { runId: 'human-again', trigger: 'user', senderId: src.senderId, requesterSenderId: src.senderId, inputProvenance: undefined });
  await f.runtime.beforeAgentRun({}, f.context);
  assert.equal(await send('Answer to a new question'), undefined);
  f.runtime.agentEnd({}, f.context);
  assert.equal(await send('Late final delivery of that answer'), undefined);
});

test('a pending report suppresses wakes; a rejected one and other unreported Flows do not', async () => {
  const pending = await reportedSession({ post: async () => { throw Error('lost ack'); }, lookup: async () => ({}) });
  assert.equal(pending.review.phase, 'awaiting_slack_receipt');
  pending.time.now = 3000;
  assert.equal((await pending.send()).cancel, true);
  const rejected = await reportedSession({ post: async () => ({ rejected: 'not_in_channel' }), lookup: async () => ({}) });
  rejected.time.now = 3000;
  assert.equal(await rejected.send(), undefined);
  const mixed = await reportedSession();
  const binding = mixed.f.tasks.async.managedFlows.bindSession();
  await binding.createManaged({ controllerId: 'rein/task-continuation', goal: 'Another task', status: 'waiting',
    stateJson: { ...structuredClone(mixed.f.flows.get(mixed.prepared.flowId).stateJson), slackReport: undefined, phase: 'running', createdAt: 1500 } });
  mixed.time.now = 3000;
  assert.equal(await mixed.send('Another task finished'), undefined);
});

test('the continuation plugin registers the follow-up hooks', async () => {
  const source = await import('node:fs').then(fs => fs.readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8'));
  assert.match(source, /api\.on\('message_sending', continuation\.reportedFollowUpSending\)/);
  assert.match(source, /api\.on\('message_received', continuation\.messageReceived\)/);
});

test('an early human message in a long task is remembered after activity elsewhere', async () => {
  const { f, time, send } = await reportedSession();
  time.now = 2500;
  f.runtime.messageReceived({}, { channelId: 'slack', accountId: origin.accountId, sessionKey: src.sessionKey });
  // Twenty minutes of activity in another session would have pruned a 10-minute map.
  time.now = 2500 + 20 * 60_000;
  f.runtime.messageReceived({}, { channelId: 'slack', accountId: origin.accountId, sessionKey: 'agent:main:slack:channel:other' });
  time.now = 2600;
  assert.equal(await send('Sending X as requested'), undefined);
});

test('the reviewing human turn cannot post a native waiting placeholder after the managed report', async () => {
  const placeholder = 'I’m continuing this work and will send the result when it is ready.';
  const ctx = { sessionKey: src.sessionKey, accountId: origin.accountId, conversationId: origin.to, channelId: 'slack' };
  const final = (runId, payload = { text: placeholder }) => ({ kind: 'final', runId, payload });
  // Delivered: the human run that reviewed returns NO_REPLY, then OpenClaw adds its placeholder.
  const delivered = await reviewedSlackFlow({ post: async () => ({ ts: '22.123' }) });
  assert.equal((await delivered.f.call(delivered.review)).nativeStatus, 'succeeded');
  const reviewRun = delivered.f.context.runId;
  assert.equal((await delivered.f.runtime.reviewedReplySending(final(reviewRun), ctx)).cancel, true);
  // The shape OpenClaw actually delivers (reply-delivery.ts rebuilds empty media fields).
  const realistic = { text: placeholder, mediaUrls: undefined, mediaUrl: undefined, replyToId: undefined,
    replyToTag: undefined, replyToCurrent: undefined, audioAsVoice: false };
  assert.equal((await delivered.f.runtime.reviewedReplySending(final(reviewRun, structuredClone(realistic)), ctx)).cancel, true);
  assert.equal((await delivered.f.runtime.reviewedReplySending(final(reviewRun, { ...realistic, mediaUrls: [] }), ctx)).cancel, true);
  assert.equal(await delivered.f.runtime.reviewedReplySending(final(reviewRun, { ...realistic, mediaUrls: ['asset'] }), ctx), undefined);
  assert.equal(await delivered.f.runtime.reviewedReplySending(final(reviewRun, { ...realistic, audioAsVoice: true }), ctx), undefined);
  // Other runs, media payloads, other conversations and other channels are untouched.
  assert.equal(await delivered.f.runtime.reviewedReplySending(final('another-run'), ctx), undefined);
  assert.equal(await delivered.f.runtime.reviewedReplySending(final(reviewRun, { text: placeholder, mediaUrl: 'asset' }), ctx), undefined);
  assert.equal(await delivered.f.runtime.reviewedReplySending(final(reviewRun), { ...ctx, conversationId: 'channel:OTHER' }), undefined);
  assert.equal(await delivered.f.runtime.reviewedReplySending(final(reviewRun), { ...ctx, channelId: 'discord' }), undefined);
  assert.equal(await delivered.f.runtime.reviewedReplySending({ ...final(reviewRun), kind: 'block' }, ctx), undefined);
  // A report still awaiting its receipt also owns the answer.
  const pending = await reviewedSlackFlow({ post: async () => { throw Error('lost ack'); }, lookup: async () => ({}) });
  assert.equal((await pending.f.call(pending.review)).phase, 'awaiting_slack_receipt');
  assert.equal((await pending.f.runtime.reviewedReplySending(final(pending.f.context.runId), ctx)).cancel, true);
  // A rejected report does not: the run's own reply may be the only visible answer.
  const rejected = await reviewedSlackFlow({ post: async () => ({ rejected: 'not_in_channel' }) });
  await rejected.f.call(rejected.review);
  assert.equal(await rejected.f.runtime.reviewedReplySending(final(rejected.f.context.runId), ctx), undefined);
});

test('a human follow-up injected into the reviewing run after the report keeps its answer', async () => {
  let now = 1000;
  const f = fixture();
  f.dependencies.clock = () => now;
  f.dependencies.reportTransport = { post: async () => ({ ts: '23.123' }), lookup: async () => ({}) };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'Research finished' });
  now = 2000;
  await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Internal reviewer evidence', finalReply: 'The three verified options are A, B and C.', effects: 'none' });
  const ctx = { sessionKey: src.sessionKey, accountId: origin.accountId, conversationId: origin.to, channelId: 'slack' };
  const reply = text => f.runtime.reviewedReplySending({ kind: 'final', runId: f.context.runId, payload: { text } }, ctx);
  assert.equal((await reply('I’m continuing this work and will send the result when it is ready.')).cancel, true);
  now = 2500; // OpenClaw injects "can you also check X?" into the same run
  f.runtime.messageReceived({}, { channelId: 'slack', accountId: origin.accountId, sessionKey: src.sessionKey });
  assert.equal(await reply('Here is X.'), undefined);
});

// 2026-12-12: a development Codex run stopped on gh authentication, sandbox DNS and an unwritable checkout parent,
// yet ended natively "succeeded"; the parent then redid the work itself and reviewed it complete.
const ENVIRONMENT_REPORT = 'The GitHub CLI has no authenticated session, and the public GitHub requests failed DNS resolution. ' +
  'The required `$HOME/dev-checkouts` directory is also absent, and this process cannot create it. Blocked before branch creation. No PR was opened.';

test('an environment-blocked ACP run shows its failure analysis and can only be reviewed blocked', async t => {
  const probe = await acpEventFixture(t);
  const { f, begun, task } = probe;
  task.terminalSummary = ENVIRONMENT_REPORT;
  probe.settle(); probe.emit();
  await f.runtime.gatewayStop(); await f.restart();
  const status = await f.call({ action: 'status', flow: begun.flowId });
  assert.equal(status.failureAnalysis.category, 'environment');
  assert.match(status.failureAnalysis.next, /outcome=blocked.*Do not retry/);
  assert.deepEqual(status.failureAnalysis.signals, ['github_auth', 'network', 'filesystem']);
  // Views name the assignment's size instead of resending it.
  assert.equal(status.attempts[0].task, undefined);
  assert.equal(status.attempts[0].taskChars, f.storedTask(status).length);
  for (const outcome of ['complete', 'continue'])
    await assert.rejects(f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1, outcome,
      evidence: 'Parent finished the change in its own checkout', gaps: outcome === 'continue' ? 'Retry' : undefined, effects: 'confirmed' }),
    /rein_continuation_environment_blocked: .*github_auth, network, filesystem.*outcome=blocked.*--sync-gh/s);
  const blocked = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1, outcome: 'blocked',
    evidence: 'Codex stopped before editing: no gh authentication, no DNS, no writable checkout', effects: 'none' });
  assert.equal(blocked.report.outcome, 'blocked');
  assert.notEqual(blocked.phase, 'review');
});

test('a task-level ACP shortfall keeps the corrected supplement path', async t => {
  const probe = await acpEventFixture(t);
  const { f, begun, task } = probe;
  task.terminalSummary = 'Tests failed: 2 failing tests in tests/people.test.ts after the change; no PR opened.';
  probe.settle(); probe.emit();
  await f.runtime.gatewayStop(); await f.restart();
  assert.equal((await f.call({ action: 'status', flow: begun.flowId })).failureAnalysis.category, 'task');
  const reviewed = await f.call({ action: 'review', flow: begun.flowId, scopeRevision: 1, outcome: 'continue',
    evidence: 'Two people tests fail', gaps: 'Fix the failing people tests', effects: 'none', progress: true });
  assert.equal(reviewed.phase, 'ready');
  const supplement = await f.call({ action: 'delegate', flow: begun.flowId, instruction: 'Fix the two failing tests, then rerun them' });
  assert.match(supplement.spawnTask, /^assignment:/);
  assert.equal(supplement.task, undefined);
});

test('development handoff survives lost ACK and restart, then requires independent file and PR evidence', async t => {
  const calls = [], reports = [];
  let visible = false;
  const transport = {
    async stageFile({ name }) { calls.push(name); return 'F' + calls.length; },
    async shareFiles({ channelId, thread, files }) {
      assert.equal(channelId, src.chatId);
      assert.equal(thread, origin.threadId);
      assert.deepEqual(files.map(x => x.fileId), ['F1', 'F2']);
      calls.push('share');
      throw Error('lost response');
    },
    async lookup({ fileId }) { return fileId === 'F1' || visible ? { ts: '2.01' } : {}; },
    async post({ text }) { reports.push(text); return { ts: '3.01' }; },
  };
  const probe = await acpEventFixture(t, { development: true, reportTransport: transport, handoff: {
    requirements: { artifacts: ['zh.jpg', 'en.jpg'], requiresPr: true },
    read: async args => {
      if (args.relativePath.endsWith('.pr.json')) return { buffer: Buffer.from(JSON.stringify({
        url, headRefOid: 'a'.repeat(40), mergeable: 'MERGEABLE', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }],
      })) };
      assert.match(args.relativePath, /^acp-review-[a-f0-9]{64}-files\/(zh|en)\.jpg$/);
      assert.equal(args.rejectHardlinks, true);
      assert.equal(args.allowSymlinkTargetWithinRoot, false);
      return { buffer: Buffer.from('ffd8ffe0ffd9', 'hex') };
    },
  } });
  const { f, begun } = probe;
  const send = { action: 'deliver_artifacts', flow: begun.flowId, scopeRevision: 1 };
  const url = 'https://github.com/example/demo/pull/8';
  const review = { ...send, action: 'review', evidence: 'checked', outcome: 'complete', effects: 'confirmed', finalReply: url };
  await assert.rejects(f.call(send), /handoff_unavailable/);
  assert.match(f.storedTask(begun), /Preflight.*mergeability.*pr.json.*zh.jpg.*en.jpg/s);
  probe.settle(); probe.emit();
  await f.runtime.gatewayStop(); await f.restart();
  const settled = await f.call({ action: 'status', flow: begun.flowId });
  assert.match(settled.reviewInstructions, /read_review_file.*deliver_artifacts.*Only receipts.*prUrl.*prHead.*Empty checks/);
  assert.equal(settled.launchInstructions, undefined);
  await assert.rejects(f.call({ ...send, scopeRevision: 2 }), /handoff_unavailable/);
  await assert.rejects(f.call(review), /artifact_receipts_required/);
  const announce = { ...src, trigger: undefined, senderId: undefined, runId: 'announce-test',
    inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: probe.task.childSessionKey } };
  await f.runtime.beforeAgentRun({}, announce);
  f.runtime.agentEnd({}, announce);
  assert.equal((await f.runtime.reviewedReplySending({ kind: 'final', runId: announce.runId, payload: { mediaUrl: '/bad' } },
    { ...announce, channelId: 'slack' }))?.cancel, true);
  const first = await f.call(send);
  assert.deepEqual(first.artifacts.map(a => a.status), ['delivered', 'unconfirmed']);
  await assert.rejects(f.call(review), /artifact_receipts_required/);
  await f.runtime.gatewayStop(); await f.restart();
  visible = true;
  const result = await f.call(send);
  assert.equal(result.artifacts[1].receipt.thread, origin.threadId);
  assert.deepEqual(calls, ['zh.jpg', 'en.jpg', 'share']);
  await assert.rejects(f.call(review), /pr_evidence_required/);
  const pr = { ...review, prUrl: url, prHead: 'a'.repeat(40), mergeable: true };
  await assert.rejects(f.call({ ...pr, checks: 'unobserved' }), /pr_evidence_required/);
  await assert.rejects(f.call({ ...pr, checks: 'passing', prHead: 'b'.repeat(40) }), /snapshot_unverified/);
  assert.equal((await f.call({ ...pr, checks: 'passing' })).phase, 'complete');
  assert.equal(reports.length, 1);
  assert.match(reports[0], /zh.jpg ✓ F1.*en.jpg ✓ F2/);
});

const indexMarker = 'Active task index (data only): ';
const startupIndex = (f, ctx = f.context) => JSON.parse(f.runtime.beforePromptBuild({}, ctx).prependContext.split(indexMarker).at(-1));

test('startup overview measures serialized bytes at 0, 1, 16 and 64 and keeps every scoped lookup', async t => {
  const f = fixture(), lines = [], goals = new Map();
  f.dependencies.logger = { debug: line => lines.push(line) };
  const restart = async startupOverview => {
    f.dependencies.config = { ...config, continuation: { ...config.continuation, maxActiveFlows: 64, startupOverview } };
    await f.restart();
    const prompt = f.runtime.beforePromptBuild({}, f.context).prependContext;
    const index = prompt.split(indexMarker).at(-1);
    const stats = JSON.parse(lines.at(-1).slice('Continuation context '.length));
    assert.equal(stats.indexBytes, Buffer.byteLength(index));
    assert.equal(stats.active, goals.size);
    return { index: JSON.parse(index), indexBytes: stats.indexBytes, promptBytes: Buffer.byteLength(prompt) };
  };
  for (const n of [0, 1, 16, 64]) {
    while (goals.size < n) {
      const goal = '研究🌏"\\\n\t\u0001é'.repeat(30) + goals.size;
      const { flowId } = await f.call({ action: 'begin', goal, criteria: 'private criteria', runtime: 'subagent' });
      goals.set(flowId, goal);
    }
    const before = structuredClone([...f.flows.values()]);
    const legacy = await restart(false);
    const { flows } = await f.call({ action: 'active' });
    assert.deepEqual(legacy.index, flows);
    const current = await restart(true);
    const { index } = current;
    t.diagnostic(`active=${n} indexBytes=${legacy.indexBytes}->${current.indexBytes} prependBytes=${legacy.promptBytes}->${current.promptBytes} omitted=${index.omitted}`);
    assert.ok(current.indexBytes <= 4096);
    assert.equal(current.promptBytes - current.indexBytes, legacy.promptBytes - legacy.indexBytes);
    assert.equal(index.active, n);
    assert.deepEqual(index.phases, n ? { ready: n } : {});
    assert.equal(index.omitted, n - index.flows.length);
    assert.match(index.lookup, /active.*status.*flow=flowId/);
    assert.deepEqual(index.flows.map(row => row.flowId), [...goals.keys()].sort().slice(0, index.flows.length));
    if (n) assert.match(index.flows[0].goalPreview, /^研究🌏/);
    if (n === 64) {
      assert.ok(index.omitted > 0 && current.promptBytes < legacy.promptBytes);
      await assert.rejects(f.call({ action: 'begin', goal: 'extra', criteria: 'c', runtime: 'subagent' }), /capacity/);
    }
    assert.deepEqual(await restart(true), current);
    assert.deepEqual([...f.flows.values()], before);
    assert.deepEqual((await f.call({ action: 'active' })).flows, flows);
    assert.deepEqual(new Set(flows.map(row => row.flowId)), new Set(goals.keys()));
    for (const { flowId } of flows) {
      const details = await f.call({ action: 'status', flow: flowId });
      assert.equal(details.goal, goals.get(flowId));
      assert.equal(details.criteria, 'private criteria');
    }
  }
  assert.doesNotMatch(lines.join(''), /研究|private criteria/);
});

test('startup overview prioritizes coalesced exact reviews, controls and missing receipts over prose', async t => {
  const probe = await lateReviewWake(t, { cancellable: false });
  const { f, wakes, wakeTurn, begun } = probe;
  const second = await settleAnotherAcpRun(probe);
  await untilWakes(wakes, 2);
  const seed = await f.call({ action: 'begin', goal: 'URGENT stop now', criteria: 'private', runtime: 'acp' });
  const add = (flowId, patch, delta = {}) => {
    const flow = structuredClone(f.flows.get(seed.flowId));
    Object.assign(flow.stateJson, patch);
    f.flows.set(flowId, { ...flow, flowId, ...delta });
  };
  add('change', { stopRequested: { at: 1200 }, pendingChange: { goal: '修订', criteria: 'secret' }, scopeRevision: 2 });
  add('terminal', { stopRequested: { at: 1300 }, attempts: [{ runId: 'live', nativeStatus: 'running' }] }, { status: 'failed' });
  add('waiting', { phase: 'awaiting_slack_receipt', slackReport: { attemptedAt: 1400, text: 'secret' } });
  add('file', { artifacts: [{ status: 'unconfirmed', name: 'secret' }] });
  add('delivered', { slackReport: { receipt: { ts: '1.123' } }, createdAt: 1500 });
  add('hidden', { phase: 'hidden', source: { ...src, sessionId: 'replaced' }, stopRequested: { at: 1600 } });
  add('old', { createdAt: 1, recoveryWake: { at: 9999 } }, { updatedAt: 9999 });
  const before = structuredClone([...f.flows.values()]);
  await f.runtime.beforeAgentRun({ prompt: wakes.map(w => w.text).join('\n') }, wakeTurn);
  const index = startupIndex(f, wakeTurn);
  assert.deepEqual(index.flows.map(row => row.flowId), [
    ...[begun.flowId, second.flowId].sort(), 'terminal', 'change', 'waiting', 'file', 'delivered', seed.flowId, 'old',
  ]);
  assert.equal(index.active, 9);
  assert.equal(index.namedReviews, 2);
  assert.equal(index.stopsOrChanges, 2);
  assert.equal(index.unconfirmedDelivery, 2);
  assert.equal(index.flows[0].change, 'settlement recorded');
  assert.equal(index.flows[2].control, 'stop');
  assert.equal(index.flows[3].goalPreview, '修订');
  assert.equal(index.flows[4].change, 'delivery attempted');
  assert.doesNotMatch(JSON.stringify(index), /hidden|secret|private/);
  assert.deepEqual([...f.flows.values()], before);
  assert.equal(f.cancellations(), 0);
  assert.equal(probe.sends.length, 0);
});

test('startup overview never counts a revoked source on a background turn or exposes an index to a denied caller', async () => {
  const f = fixture();
  const lines = [];
  f.dependencies.logger = { debug: line => lines.push(line) };
  f.dependencies.authorize = async ctx => ctx.senderId === src.senderId;
  await f.restart();
  const seed = await f.prepare();
  const revoked = structuredClone(f.flows.get(seed.flowId));
  revoked.flowId = 'revoked';
  revoked.stateJson.source.senderId = 'UREVOKED';
  revoked.stateJson.phase = 'awaiting_slack_receipt';
  revoked.stateJson.slackReport = { text: 'private' };
  f.flows.set(revoked.flowId, revoked);
  const wake = { ...src, runId: 'background', trigger: 'heartbeat', senderId: undefined,
    inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } };
  await f.runtime.beforeAgentRun({}, wake);
  const index = startupIndex(f, wake);
  assert.equal(index.active, 1);
  assert.deepEqual(index.phases, { prepared: 1 });
  assert.equal(index.unconfirmedDelivery, 0);
  assert.equal(index.omitted, 0);
  assert.equal(JSON.parse(lines.at(-1).slice('Continuation context '.length)).active, 1);
  const denied = { ...f.context, senderId: 'UREVOKED', runId: 'denied' };
  await f.runtime.beforeAgentRun({}, denied);
  assert.equal(f.runtime.beforePromptBuild({}, denied)?.prependContext, undefined);
});

test('startup overview keeps mandatory cancellation controls outside the serialized budget', async t => {
  const f = fixture();
  f.dependencies.runControl = { backend: 'native' };
  await f.restart();
  const fixedBytes = Buffer.byteLength(f.runtime.beforePromptBuild({}, f.context).prependContext) -
    Buffer.byteLength(JSON.stringify(startupIndex(f)));
  const seed = await f.prepare();
  const template = structuredClone(f.flows.get(seed.flowId));
  f.flows.clear();
  for (let i = 0; i < 64; i++) {
    const flow = structuredClone(template);
    flow.flowId = 'terminal-' + i;
    flow.status = 'failed';
    flow.stateJson.stopRequested = { at: 1000 };
    flow.stateJson.attempts = [{ runId: 'pending-run-' + i, nativeStatus: 'running', cancellation: { status: 'pending', reason: 'model_cancel_required' } }];
    f.flows.set(flow.flowId, flow);
  }
  await f.restart();
  const prompt = f.runtime.beforePromptBuild({}, f.context).prependContext;
  const index = startupIndex(f);
  assert.ok(index.omitted > 0);
  assert.equal(index.stopsOrChanges, 64);
  assert.ok(index.flows.every(row => row.cancellation === 'pending'));
  const indexBytes = Buffer.byteLength(JSON.stringify(index)), prependBytes = Buffer.byteLength(prompt);
  const controlBytes = prependBytes - indexBytes - fixedBytes;
  t.diagnostic(`64 stops indexBytes=${indexBytes} controlBytes=${controlBytes} fixedBytes=${fixedBytes} prependBytes=${prependBytes}`);
  assert.ok(indexBytes <= 4096);
  assert.ok(controlBytes > 0);
  for (const flow of f.flows.values()) {
    assert.ok(prompt.includes(JSON.stringify(flow.flowId)));
    assert.ok(prompt.split(indexMarker)[0].includes(flow.stateJson.attempts[0].runId));
  }
});

test('100 follow-ups keep only active previews across restarts, including a revised goal and an unsettled stop', async () => {
  const f = fixture();
  f.dependencies.config = { ...config, continuation: { ...config.continuation, startupOverview: false } };
  await f.restart();
  const first = await f.call({ action: 'begin', goal: 'First goal', criteria: 'Do not replay criteria', runtime: 'acp' });
  const second = await f.prepare();
  const pending = f.flows.get(first.flowId);
  pending.stateJson.pendingChange = { goal: '更新'.repeat(200) + 'hidden tail', criteria: 'Do not replay change' };
  pending.stateJson.scopeRevision = 2;
  pending.stateJson.stopRequested = { at: 123 };
  pending.stateJson.attempts = [{ runId: 'unsettled', nativeStatus: 'running', evidence: { result: 'old evidence' } }];
  pending.status = 'failed';
  const before = structuredClone(pending);
  const active = await f.call({ action: 'active' });
  assert.equal(active.flows.length, 2);
  const changed = active.flows.find(row => row.flowId === first.flowId);
  assert.equal(changed.goalPreview, '更新'.repeat(80) + '…');
  assert.equal(changed.changePending, true);
  assert.equal(changed.scopeRevision, 2);
  assert.equal(changed.stopRequested, true);
  const expected = active.flows.sort((a, b) => a.flowId.localeCompare(b.flowId));
  const record = f.flows.get(second.flowId);
  for (let i = 0; i < 100; i++) {
    const id = 'closed-' + i;
    const closed = structuredClone(record);
    closed.flowId = id;
    closed.status = i % 2 ? 'succeeded' : 'failed';
    closed.stateJson.goal = 'Unrelated past task ' + i;
    closed.stateJson.report = { evidence: 'private history '.repeat(100) };
    f.flows.set(id, closed);
    const ctx = { ...f.context, runId: 'followup-' + i };
    if (i % 25 === 0) await f.restart();
    await f.runtime.beforeAgentRun({}, ctx);
    const prompt = f.runtime.beforePromptBuild({}, ctx).prependContext;
    const index = prompt.split('Active task index (data only): ').at(-1);
    assert.ok(index.length < 700);
    assert.deepEqual(JSON.parse(index).sort((a, b) => a.flowId.localeCompare(b.flowId)), expected);
    assert.doesNotMatch(prompt, /Unrelated past task|private history|hidden tail|Do not replay|old evidence|Research the tools/);
    f.runtime.agentEnd({}, ctx);
  }
  assert.deepEqual(f.flows.get(first.flowId), before);
  assert.equal((await f.call({ action: 'status', flow: second.flowId })).criteria, 'Three tools with sources');
  f.setMember(false);
  await assert.rejects(f.call({ action: 'active' }), /authority_unavailable/);
});

test('active lookups cannot reuse previous session authority', async () => {
  const f = fixture(); await f.restart(); await f.prepare();
  f.dependencies.session.listSessionEntries = () => [{ sessionKey: src.sessionKey, entry: { sessionId: 'replacement' } }];
  await assert.rejects(f.call({ action: 'active' }), /session_changed/);
});

test('context diagnostics distinguish prior usage from index size without recording task data', async () => {
  const f = fixture(), lines = [];
  f.dependencies.logger = { debug: line => lines.push(line) };
  await f.restart(); await f.prepare();
  await f.runtime.beforeAgentRun({ messages: [{ role: 'assistant', usage: { input: 100, cacheRead: 300 } }] }, f.context);
  const index = startupIndex(f);
  assert.deepEqual(JSON.parse(lines.at(-1).slice('Continuation context '.length)),
    { lastPromptTokens: 400, active: 1, indexBytes: Buffer.byteLength(JSON.stringify(index)) });
});

test('a timed-out review returns every available paragraph, the gap and next step even without finalReply', async () => {
  const f = fixture(), sends = [];
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '91.001' }; } };
  await f.restart();
  const prepared = await f.prepare();
  const draft = 'Verified sources. '.repeat(470) + 'Last source.';
  await f.accept(prepared, { status: 'timed_out', terminalSummary: draft, error: 'unsafe internal detail' });
  const result = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'blocked',
    evidence: 'Checked first two tools', effects: 'none', gaps: 'The third tool is unverified.' });
  assert.equal(result.envelope.outcome, 'blocked_with_partial_output');
  assert.equal(result.envelope.deliverable, draft);
  assert.equal(sends.length, 1);
  assert.ok(sends[0].text.startsWith(draft));
  assert.match(sends[0].text, /timed out[\s\S]*third tool[\s\S]*Next ·/);
  assert.doesNotMatch(sends[0].text, /Process ·|I checked .*delegated attempt/);
  assert.ok(result.envelope.execution_summary.length);
  assert.doesNotMatch(sends[0].text, /unsafe internal/);
});

test('a clean child exit with a rejected draft cannot be reviewed as complete', async () => {
  const f = fixture(), sends = [];
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '91.002' }; } };
  await f.restart();
  const prepared = await f.prepare();
  const reason = 'The comparison needs source citations. '.repeat(10) + 'Last reason.';
  const child = { outcome: 'blocked_with_partial_output', deliverable: 'Full comparison preview.',
    execution_summary: ['I reviewed the data.', 'Two sources were unavailable.'], blockers: [reason], next_action: 'Add URLs.' };
  await f.accept(prepared, { status: 'succeeded', terminalSummary: JSON.stringify(child) });
  const review = { action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'I inspected the report', effects: 'none', finalReply: 'I checked the comparison.' };
  await assert.rejects(f.call(review), /complete_native_outcome_invalid/);
  assert.equal(sends.length, 0);
  const result = await f.call({ ...review, outcome: 'blocked', gaps: 'Missing sources.' });
  assert.equal(result.envelope.outcome, 'blocked_with_partial_output');
  assert.ok(sends[0].text.includes(child.deliverable) && sends[0].text.includes(reason));
  assert.doesNotMatch(sends[0].text, /"outcome"/);
});

test('restart returns a recent missed result once to its original Slack thread alongside stale work', async t => {
  for (const age of [1, 86_400_000]) {
    const f = fixture(), sends = [], wakes = [];
    let now = 1000;
    f.dependencies.clock = () => now;
    f.dependencies.system = { enqueueSystemEvent: text => wakes.push(text), requestHeartbeat() {} };
    f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '91.005' }; } };
    await f.restart();
    const old = await f.prepare();
    now += 3 * 86_400_000;
    await f.restart();
    const recent = await f.prepare();
    await f.accept(recent, { status: 'succeeded', terminalSummary: 'Recovered answer for the current request.' });
    now += config.continuation.maxRuntimeMs + age;
    await f.restart();
    t.after(() => f.runtime.gatewayStop());
    await f.runtime.gatewayStart({}, {});
    await f.runtime.checkDeadlines();
    await f.runtime.checkDeadlines();
    const status = await f.call({ action: 'status', flow: recent.flowId });
    assert.equal(status.attempts.length, 1);
    assert.equal(status.delivery?.ts, '91.005');
    assert.equal(sends.length, 1);
    assert.equal(sends[0].channelId, src.chatId);
    assert.equal(sends[0].thread, origin.threadId);
    assert.match(sends[0].text, /Recovered answer for the current request/);
    assert.equal(f.flows.get(old.flowId).stateJson.slackReport, undefined);
    assert.equal(wakes.length, 0);
  }
});

test('an upgrade reconciles expired work without a recovery wake, timeout turn or Slack backfill', async t => {
  for (const age of [86_400_001, 14 * 86_400_000]) {
    const f = fixture(), sends = [], wakes = [];
    let now = 1000;
    f.dependencies.clock = () => now;
    f.dependencies.system = { enqueueSystemEvent: text => wakes.push(text), requestHeartbeat() {} };
    f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '91.001' }; } };
    await f.restart();
    const prepared = await f.prepare();
    await f.accept(prepared, { status: 'failed', terminalSummary: 'Historic result' });
    now += config.continuation.maxRuntimeMs + age;
    await f.restart();
    t.after(() => f.runtime.gatewayStop());
    await f.runtime.gatewayStart({}, {});
    await f.runtime.checkDeadlines();
    const status = await f.call({ action: 'status', flow: prepared.flowId });
    assert.equal(status.attempts.length, 1);
    assert.equal(status.nativeStatus, 'failed');
    assert.equal(sends.length, 0);
    assert.equal(wakes.length, 0);
  }
});

for (const recent of [true, false]) test(`pending cancellation after restart ${recent ? 'wakes the owner once' : 'stays silent for historical work'}`, async t => {
  const f = fixture(), wakes = [], posts = [];
  let now = 1000;
  f.dependencies.clock = () => now;
  f.dependencies.subagent.waitForRun = async () => ({ status: 'timeout' });
  f.tasks.runs.bindSession = () => ({ cancel: async () => ({ found: true, cancelled: true }) });
  f.dependencies.system = { enqueueSystemEvent: text => wakes.push(text), requestHeartbeat() {} };
  f.dependencies.reportTransport = { post: async args => { posts.push(args); return { ts: '91.004' }; } };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'running', endedAt: undefined });
  now += config.continuation.maxRuntimeMs + (recent ? 1 : 86_400_001);
  await f.restart();
  t.after(() => f.runtime.gatewayStop());
  await f.runtime.gatewayStart({}, {});
  await f.runtime.checkDeadlines();
  await f.runtime.checkDeadlines();
  const state = f.flows.get(prepared.flowId).stateJson;
  assert.equal(state.phase, 'cancellation_pending');
  assert.equal(Boolean(state.deadlineNotice), recent);
  assert.equal(wakes.length, recent ? 1 : 0);
  if (recent) assert.match(wakes[0], /Do not retry/);
  assert.equal(posts.length, 0);
});

test('without direct delivery a recent deadline retains one owner recovery wake', async () => {
  const f = fixture(), wakes = [];
  f.dependencies.system = { enqueueSystemEvent: text => wakes.push(text), requestHeartbeat() {} };
  await f.restart();
  const prepared = await f.prepare();
  f.dependencies.clock = () => prepared.deadlineAt + 1000;
  for (let i = 0; i < 2; i++) {
    await f.restart();
    await f.runtime.gatewayStart({}, {});
    await f.runtime.gatewayStop();
  }
  assert.equal(wakes.length, 1);
  assert.ok(wakes[0].includes(prepared.flowId));
});

test('a scheduled Slack retry survives a short outage but needs a fresh request after the window', async t => {
  for (const recent of [true, false]) {
    const sends = [];
    const { f, review } = await reviewedSlackFlow({ post: async args => {
      sends.push(args);
      return sends.length === 1 ? { retryAfter: 60 } : { ts: '91.006' };
    } });
    const waiting = await f.call(review);
    f.dependencies.clock = () => waiting.slackReport.createdAt + (recent ? 60_001 : 86_400_001);
    await f.restart();
    t.after(() => f.runtime.gatewayStop());
    await f.runtime.gatewayStart({}, {});
    const status = await f.call({ action: 'status', flow: review.flow });
    if (!recent) {
      assert.equal(sends.length, 1);
      assert.equal(status.slackReport.waitingReason, 'automatic_delivery_expired');
      await f.call({ action: 'retry_delivery', flow: review.flow });
    }
    assert.equal(sends.length, 2);
    assert.deepEqual(sends[1], sends[0]);
  }
});

test('old uncertain Slack writes stay silent until an explicit duplicate-aware retry', async t => {
  let posts = 0, lookups = 0;
  const { f, review } = await reviewedSlackFlow({
    post: async () => { if (++posts === 1) throw Error('lost ack'); return { ts: '91.002' }; },
    lookup: async () => { lookups++; },
  });
  await f.call(review);
  f.dependencies.clock = () => 14 * 86_400_000;
  await f.restart();
  t.after(() => f.runtime.gatewayStop());
  await f.runtime.gatewayStart({}, {});
  await assert.rejects(f.call({ action: 'retry_delivery', flow: review.flow }), /acceptDuplicateRisk/);
  assert.equal(posts, 1);
  assert.equal(lookups, 0);
  const result = await f.call({ action: 'retry_delivery', flow: review.flow, acceptDuplicateRisk: true });
  assert.equal(result.delivery.ts, '91.002');
  assert.equal(posts, 2);
});

test('deadline sweeper returns work without a status request and never bypasses revoked access', async () => {
  const f = fixture(), sends = [];
  let now = 1000;
  f.dependencies.clock = () => now;
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '91.003' }; } };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'failed', terminalSummary: 'Only two sources were verified.' });
  now += config.continuation.maxRuntimeMs + 1;
  f.setMember(false);
  await f.runtime.checkDeadlines();
  assert.equal(sends.length, 0);
  f.setMember(true);
  await f.runtime.checkDeadlines();
  await f.runtime.checkDeadlines();
  assert.equal(sends.length, 1);
  assert.match(sends[0].text, /two sources[\s\S]*time limit[\s\S]*Next ·/);
});

test('long answers have a distinct receipt for each page including the final process summary', async () => {
  const sends = [];
  const { f, review } = await reviewedSlackFlow({ post: async args => {
    sends.push(args); return { ts: '92.00' + sends.length };
  } });
  const long = 'A'.repeat(9999) + '🌐' + 'B'.repeat(12000) + ' Last line.';
  const done = await f.call({ ...review, finalReply: long });
  assert.equal(done.envelope.deliverable, long);
  assert.equal(sends.length, 3);
  assert.ok(sends.every(s => s.text.isWellFormed() && s.thread === origin.threadId));
  assert.equal(sends.map(s => s.text).join(''), done.slackReport.text);
  assert.equal(new Set(sends.map(s => s.id)).size, 3);
  assert.deepEqual(done.slackReport.sent.map(s => s.id), sends.map(s => s.id));
  assert.equal(done.delivery.ts, '92.003');
});

test('uncertain second page is looked up after restart without repeating any acknowledged text', async () => {
  const sends = [], lookups = [];
  const { f, review } = await reviewedSlackFlow({
    post: async args => { sends.push(args); if (sends.length === 2) throw Error('lost ack'); return { ts: '93.00' + sends.length }; },
    lookup: async args => { lookups.push(args); return { ts: '93.002' }; },
  });
  const waiting = await f.call({ ...review, finalReply: 'Long answer. '.repeat(1800) });
  assert.equal(waiting.envelope.outcome, 'blocked_with_partial_output');
  assert.equal(waiting.slackReport.sent.length, 1);
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  try {
    const done = await f.call({ action: 'status', flow: review.flow });
    assert.equal(done.delivery.ts, '93.003');
    assert.deepEqual(lookups.map(s => s.id), [sends[1].id]);
    assert.equal(sends.map(s => s.text).join(''), done.slackReport.text);
  } finally { await f.runtime.gatewayStop(); }
});

test('a retry budget exit reports the safe partial answer without waiting for another message', async () => {
  const f = fixture(), sends = [];
  f.dependencies.config = { ...config, continuation: { ...config.continuation, maxAttempts: 1 } };
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '94.001' }; } };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'failed', terminalSummary: 'Two verified results.' });
  const result = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'continue',
    evidence: 'Two results', gaps: 'Third source missing.', effects: 'none', progress: false });
  assert.equal(result.envelope.outcome, 'blocked_with_partial_output');
  assert.equal(sends.length, 1);
  assert.match(sends[0].text, /Two verified results[\s\S]*retry limit[\s\S]*Third source missing[\s\S]*Next ·/);
});

test('three definite Slack retry refusals hand delivery back to the originating owner once', async () => {
  const f = fixture(), wakes = [], sends = [];
  let now = 1000;
  f.dependencies.clock = () => now;
  f.dependencies.waker = { wake: args => wakes.push(args) };
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { retryAfter: 1 }; } };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: 'The first source was verified.' });
  let result = await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Checked all three sources', finalReply: 'The three tools are A, B and C.', effects: 'none' });
  for (let i = 0; i < 3; i++) {
    now += 1100;
    result = await f.call({ action: 'status', flow: prepared.flowId });
  }
  assert.equal(sends.length, 3);
  assert.equal(new Set(sends.map(s => s.id)).size, 1);
  assert.equal(result.envelope.outcome, 'blocked_with_partial_output');
  assert.equal(result.delivery, 'retry_exhausted');
  assert.equal(wakes.filter(w => w.contextKey === 'rein-continuation-delivery').length, 1);
  assert.match(wakes.at(-1).message, /The three tools are A, B and C/);
  assert.equal(wakes.at(-1).sessionKey, src.sessionKey);
  assert.deepEqual(wakes.at(-1).deliveryContext, origin);
});

test('a failed parent review wake reports the settled attempt once without waiting for the deadline', async t => {
  const { f, wakes, sends, wakeTurn, begun } = await lateReviewWake(t, {
    cancellable: false, terminalSummary: 'The child completed an intermediate verification.' });
  await f.runtime.beforeAgentRun({ prompt: wakes[0].text }, wakeTurn);
  const failure = { success: false, error: 'private review exception', messages: [] };
  await f.runtime.agentEnd(failure, wakeTurn);
  await f.runtime.agentEnd(failure, wakeTurn);
  assert.equal(sends.length, 1);
  assert.match(sends[0].text, /intermediate verification[\s\S]*parent review[\s\S]*Next ·/);
  assert.doesNotMatch(sends[0].text, /private review exception/);
  const result = await f.call({ action: 'status', flow: begun.flowId });
  assert.equal(result.delivery.ts, '20.001');
  assert.equal(result.envelope.outcome, 'blocked_with_partial_output');
});

const inboundTrace = { traceId: 'a'.repeat(32), parentSpanId: 'b'.repeat(16) };
const slackRequest = (body, overrides = {}) => ({ sessionKey: src.sessionKey, ctx: {
  Provider: 'slack', Surface: 'slack', InboundEventKind: 'user_request', SenderId: src.senderId,
  NativeChannelId: src.chatId, GroupSpace: config.channel.workspaceId, AccountId: src.accountId,
  MessageSid: '1.001', CommandBody: body, ...overrides } });

test('the exact Slack dispatch anchors delegation before admission and later review without room history', async () => {
  const f = fixture(), request = '开源实验为什么也能算研究成果？';
  f.dependencies.dispatchTrace = async () => inboundTrace;
  await f.restart();
  Object.assign(f.context, { runId: 'new-request', trace: inboundTrace });
  await f.runtime.questionDispatched(slackRequest(request));
  const prompt = f.runtime.beforePromptBuild({ prompt: 'other thread', currentUserMessage: 'unrelated history' }, f.context);
  assert.ok(prompt.appendContext.includes(request));
  assert.doesNotMatch(prompt.appendContext, /other thread|unrelated history/);
  await f.runtime.beforeAgentRun({}, f.context);
  const prepared = await f.prepare();
  assert.equal(prepared.originalQuestion, request);
  assert.ok(!f.storedTask(prepared).includes(request));
  assert.ok(!JSON.stringify(f.flows.get(prepared.flowId)).includes(request));
  assert.equal(f.runtime.beforePromptBuild({}, { ...f.context, runId: 'next' })?.appendContext, undefined);
});

test('no fallback to room history, unrelated dispatches, ambiguous traces or non-human turns', async () => {
  const f = fixture();
  f.dependencies.dispatchTrace = async () => inboundTrace;
  await f.restart();
  const ctx = { ...f.context, trace: inboundTrace };
  const focus = overrides => f.runtime.beforePromptBuild({ prompt: 'other thread' }, { ...ctx, ...overrides })?.appendContext;
  await f.runtime.questionDispatched(slackRequest('wrong workspace', { GroupSpace: 'TANOTHER' }));
  assert.equal(focus({}), undefined);
  await f.runtime.questionDispatched(slackRequest('first request'));
  for (const change of [{ senderId: 'UBOB1234' }, { sessionKey: src.sessionKey + ':thread:2.002' },
    { trace: { ...inboundTrace, parentSpanId: 'c'.repeat(16) } }, { inputProvenance: { kind: 'inter_session' } },
    { accountId: 'another' }, { trigger: 'cron' }]) assert.equal(focus(change), undefined);
  await f.runtime.questionDispatched(slackRequest('second request', { MessageSid: '2.002' }));
  assert.equal(focus({}), undefined);
  assert.equal((await f.prepare()).originalQuestion, undefined);
});

const receivedQuestion = (content, extra = {}) => ({
  content, messageId: '1.001', senderId: src.senderId, metadata: { guildId: config.channel.workspaceId }, ...extra,
});
const receivedContext = { channelId: 'slack', sessionKey: src.sessionKey, accountId: src.accountId };

test('embedded Slack without native question or trace matches the inbound message before admission', async () => {
  const f = fixture(), request = '开源实验 也能算研究成果吗？', prompt = '开源实验\n也能算研究成果吗？ <@UASSIST1>';
  await f.restart();
  f.context.runId = 'embedded';
  f.runtime.messageReceived(receivedQuestion(request), receivedContext);
  f.runtime.messageReceived(receivedQuestion('later question', { messageId: '2.002' }), receivedContext);
  const { appendContext } = f.runtime.beforePromptBuild({ prompt, messages: [] }, f.context);
  assert.ok(appendContext.includes(JSON.stringify(prompt)));
  assert.ok(!appendContext.includes('later question'));
  await f.runtime.beforeAgentRun({}, f.context);
  const prepared = await f.prepare();
  assert.equal(prepared.originalQuestion, prompt);
  assert.ok(!f.storedTask(prepared).includes(prompt));
  assert.ok(!JSON.stringify(f.flows.get(prepared.flowId)).includes(prompt));
  assert.ok(!f.runtime.beforePromptBuild({ prompt, messages: [] }, { ...f.context, runId: 'another' }).appendContext.includes(JSON.stringify(prompt)));
});

test('a prompt receipt cannot import projected room history or cross thread, sender, workspace or expiry', async () => {
  const f = fixture(), request = 'specific request';
  let time = 0;
  f.dependencies.clock = () => time;
  await f.restart();
  const sessionKey = src.sessionKey + ':thread:1.001';
  const check = (prompt, extra = {}) => f.runtime.beforePromptBuild({ prompt, messages: [] },
    { ...f.context, sessionKey, ...extra })?.appendContext ?? '';
  f.runtime.messageReceived(receivedQuestion(request, { metadata: { guildId: 'TOTHER' } }), { ...receivedContext, sessionKey });
  assert.ok(!check(request).includes(request));
  f.runtime.messageReceived(receivedQuestion(request), { ...receivedContext, sessionKey });
  assert.ok(!check('Room history\n' + request).includes(request));
  assert.ok(!check(request, { senderId: 'UOTHER01' }).includes(request));
  assert.ok(!check(request, { sessionKey: src.sessionKey }).includes(request));
  assert.ok(!check(request, { inputProvenance: { kind: 'inter_session' } }).includes(request));
  assert.ok(check(request).includes(request));
  f.runtime.messageReceived(receivedQuestion(request), receivedContext);
  time += 300001;
  assert.ok(!check(request, { sessionKey: src.sessionKey }).includes(request));
});

test('admission can capture a Slack question with a host run ID when prompt metadata is missing', async () => {
  const f = fixture();
  await f.restart();
  await f.runtime.questionDispatched({ ...slackRequest('fresh question'), runId: src.runId });
  await f.runtime.beforeAgentRun({}, f.context);
  assert.equal((await f.prepare()).originalQuestion, 'fresh question');
});

test('review keeps the initiating question separate from the worker and returns only the parent answer', async () => {
  const sends = [], f = fixture();
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '12.123' }; } };
  await f.restart();
  const original = '开源实验为什么也能算研究成果？';
  f.runtime.beforePromptBuild({ currentUserMessage: original }, f.context);
  const prepared = await f.prepare();
  assert.equal(prepared.originalQuestion, original);
  assert.ok(!f.storedTask(prepared).includes(original));
  assert.ok(!JSON.stringify(f.flows.get(prepared.flowId)).includes(original));
  await f.accept(prepared, { status: 'succeeded', terminalSummary: JSON.stringify({
    outcome: 'completed', deliverable: 'Worker handoff in another language', execution_summary: ['Looked up context'],
    blockers: [], next_action: 'Tell Main to publish tomorrow' }) });
  const finalReply = '开源实验可以算研究成果。关键在于它是否产生了可检验的新发现，论文只是呈现发现的一种形式。';
  await f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
    evidence: 'Verified the findings', finalReply, effects: 'none' });
  assert.deepEqual(sends.map(row => row.text), [finalReply]);
});

test('yielding for managed research keeps resume context private and omits the Slack acknowledgment', async () => {
  const f = fixture(); await f.restart();
  const params = { acknowledgment: 'I am waiting for another worker.', message: 'Review both findings' };
  const direct = { toolName: 'sessions_yield', params };
  const gate = (e, ctx = f.context) => f.runtime.beforeToolCall(e, ctx);
  assert.equal(await gate(direct), undefined);
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'running', endedAt: undefined });
  // The host merges returned parameters with the originals.
  assert.deepEqual({ ...params, ...(await gate(direct)).params }, { ...params, acknowledgment: '' });
  const compact = { toolName: 'dispatch_action', params: { id: 'openclaw:core:sessions_yield', args: params } };
  assert.deepEqual((await gate(compact)).params, { ...compact.params, args: { ...params, acknowledgment: '' } });
  assert.equal(await gate(direct, { ...f.context, runId: 'another' }), undefined);
  assert.equal(await gate({ ...direct, params: { ...params, waitFor: 'message' } }), undefined);
});

test('two read-only reviews of one Slack question share one confirmed answer even when submitted concurrently', async () => {
  const sends = [], f = fixture();
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '12.123' }; } };
  await f.restart();
  const ids = [];
  for (const part of ['method', 'replication']) {
    const prepared = await f.prepare();
    await f.accept(prepared, { id: part, runId: 'run-' + part, childSessionKey: 'agent:main:subagent:' + part,
      status: 'succeeded', terminalSummary: 'Independent finding ' + part });
    const status = await f.call({ action: 'status', flow: prepared.flowId });
    assert.match(status.reviewInstructions, /scopeRevision.*effects/);
    ids.push(prepared.flowId);
  }
  const finalReply = '开源实验也算研究成果。公开的方法和复现记录能让同行检验结论。';
  const request = { action: 'review', scopeRevision: 1, outcome: 'complete', evidence: 'Checked both findings', finalReply };
  await assert.rejects(f.call({ ...request, flow: ids[0] }), /scopeRevision.*effects/);
  const results = await Promise.all(ids.map(flow => f.call({ ...request, flow, effects: 'none' })));
  assert.deepEqual(sends.map(row => row.text), [finalReply]);
  for (const result of results) {
    assert.equal(result.nativeStatus, 'succeeded');
    assert.equal(result.slackReport.receipt.ts, '12.123');
    assert.equal(result.report.runId, result.attempts[0].runId);
  }
  assert.equal(results.filter(result => result.slackReport.sharedWith).length, 1);
});

test('research receipts never cross questions, replace a distinct answer or turn an uncertain send into success', async () => {
  for (const scenario of ['different question', 'different answer', 'uncertain']) {
    const f = fixture(), sends = [];
    f.dependencies.reportTransport = {
      post: async args => {
        sends.push(args);
        if (scenario === 'uncertain') throw Error('lost response');
        return { ts: '12.12' + sends.length };
      }, lookup: async () => ({}),
    };
    await f.restart();
    const results = [];
    for (const part of ['a', 'b']) {
      const prepared = await f.prepare();
      await f.accept(prepared, { id: part, runId: 'run-' + part, childSessionKey: 'agent:main:subagent:' + part,
        status: 'succeeded', terminalSummary: 'Finding ' + part });
      if (scenario === 'different question' && part === 'b') {
        f.flows.get(prepared.flowId).stateJson.source.runId = 'other-question';
      }
      const pending = f.call({ action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'complete',
        evidence: 'Checked the results', effects: 'none',
        finalReply: scenario === 'different answer' ? 'Result ' + part : 'Open experiments can count.' });
      if (scenario === 'uncertain' && part === 'b') await assert.rejects(pending, /combined_answer_pending/);
      else results.push(await pending);
    }
    assert.equal(sends.length, scenario === 'uncertain' ? 1 : 2);
    assert.equal(results.some(r => r.slackReport.sharedWith), false);
    if (scenario === 'uncertain') assert.equal(results[0].slackReport.receipt, undefined);
  }
});

test('research references select one prepared sibling and expand to the original assignment only at admission', async () => {
  const f = fixture(); await f.restart();
  const a = await f.prepare(), b = await f.prepare();
  assert.ok(a.spawnTask && b.spawnTask && a.spawnTask !== b.spawnTask);
  const compact = { toolName: 'dispatch_action', params: {
    id: 'openclaw:core:sessions_spawn', args: { task: b.spawnTask, runtime: 'subagent' } } };
  assert.equal(await f.runtime.beforeToolCall(compact, { ...f.context, toolCallId: 'outer' }), undefined);
  assert.equal(f.flows.get(b.flowId).stateJson.phase, 'prepared');
  assert.equal((await f.spawn(b, { task: b.spawnTask + ':stale' })).gate.block, true);
  assert.equal((await f.spawn(b, { task: b.spawnTask, runtime: 'acp' })).gate.block, true);
  f.setMember(false);
  await assert.rejects(f.spawn(b, { task: b.spawnTask }), /authority/);
  f.setMember(true);
  const gate = (await f.spawn(b, { task: b.spawnTask })).gate;
  assert.equal(gate.params.task, b.task);
  assert.equal(f.flows.get(a.flowId).stateJson.phase, 'prepared');
  assert.equal((await f.spawn(b, { task: b.spawnTask })).gate.block, true);
  assert.equal((await f.spawn(a)).gate.params.task, a.task);
});

test('missing supplement gaps do not leak a worker handoff or consume a review', async () => {
  const f = fixture(), sends = [];
  f.dependencies.reportTransport = { post: async args => { sends.push(args); return { ts: '12.123' }; } };
  await f.restart();
  const prepared = await f.prepare();
  await f.accept(prepared, { status: 'succeeded', terminalSummary: JSON.stringify({
    outcome: 'blocked_with_partial_output', deliverable: 'Internal comparison for Main', execution_summary: ['I tried to delegate'],
    blockers: ['Independent confirmation incomplete'], next_action: null }) });
  const review = { action: 'review', flow: prepared.flowId, scopeRevision: 1, outcome: 'continue',
    effects: 'none', evidence: 'One source available' };
  for (const gaps of [undefined, '   ']) {
    await assert.rejects(f.call({ ...review, gaps }), /gaps_required/);
    const status = await f.call({ action: 'status', flow: prepared.flowId });
    assert.equal(status.phase, 'review');
    assert.equal(status.report, null);
    assert.equal(status.attempts.length, 1);
    assert.equal(status.noProgress, 0);
  }
  const corrected = await f.call({ ...review, gaps: 'An independent replication check' });
  assert.equal(corrected.phase, 'ready');
  assert.equal(corrected.deadlineAt, prepared.deadlineAt);
  assert.deepEqual(sends, []);
});

test('outstanding ACP review survives a crash after persistence and after enqueue, but not after commit', async t => {
  const events = [], sends = [];
  const probe = await acpEventFixture(t, {
    system: { enqueueSessionEvent(text, options) { events.push({ text, options }); return {}; } },
    reportTransport: { post: async args => { sends.push(args); return { ts: '20.001' }; } },
  });
  const { f, begun, task } = probe, flow = begun.flowId;
  // An earlier ordinary startup hint must not consume this future settlement.
  await f.runtime.gatewayStart({}, {});
  assert.equal(events.shift().options.contextKey, 'rein-continuation-recovery');
  const binding = f.tasks.async.managedFlows.bindSession(), original = binding.setWaiting;
  let interrupted = false, commits = 0;
  binding.setWaiting = async args => {
    const before = f.flows.get(flow).stateJson.attempts[0].review;
    const result = await original(args);
    const attempt = args.stateJson.attempts[0];
    if (result.applied && !before && attempt.review) commits++;
    if (result.applied && !interrupted && attempt.settlement) {
      interrupted = true;
      throw Error('simulated loss of process after durable settlement');
    }
    return result;
  };
  const restart = async () => { await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {}); };
  probe.settle(); probe.emit();
  await restart();
  assert.ok(interrupted);
  assert.equal(events.length, 1, 'restart recovers the persisted settlement even after the one ordinary hint');
  assert.equal(events[0].options.contextKey, 'rein-continuation-review');
  await restart(); // queue accepted, no review committed
  assert.equal(events.length, 2);
  assert.deepEqual(events[1].options.deliveryContext, origin);
  probe.emit(); probe.emit();
  const review = { action: 'review', flow, scopeRevision: 1, outcome: 'complete',
    evidence: 'Synthetic evidence', effects: 'none', finalReply: 'Complete.' };
  await f.call(review);
  await restart(); probe.emit(); await f.call(review); await restart();
  assert.deepEqual([events.length, commits, sends.length], [2, 1, 1]);
  assert.equal(f.flows.get(flow).stateJson.attempts[0].review.runId, task.runId);
});

test('review recovery isolates sibling settlements and never replays a committed Slack report', async t => {
  const probe = await lateReviewWake(t, { cancellable: false });
  const { f, wakes, sends, review } = probe;
  const second = await settleAnotherAcpRun(probe);
  await untilWakes(wakes, 2);
  const record = id => f.flows.get(id).stateJson.attempts.at(-1).settlement.reviewWake;
  assert.notEqual(record(review.flow).eventId, record(second.flowId).eventId);
  await f.call(review);
  assert.deepEqual(record(review.flow).consumed, { transition: 'consumed', cause: 'review_commit', at: 1000 });
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(wakes.length, 3);
  assert.ok(wakes[2].text.includes(second.flowId));
  assert.ok(!wakes[2].text.includes(review.flow));
  assert.equal(record(second.flowId).consumed, undefined);
  assert.equal(sends.length, 1);
  await Promise.allSettled([f.call({ ...review, flow: second.flowId }), f.call({ ...review, flow: second.flowId })]);
  assert.equal(record(second.flowId).consumed.cause, 'review_commit');
  assert.equal(sends.length, 2);
});

test('review wake rejection retries on a timer, persists exhaustion and never logs raw causes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [], warnings = [];
  const probe = await acpEventFixture(t, { system: { enqueueSessionEvent(text) {
    events.push(text);
    if (events.length === 1) throw Error('private queue details');
    return { accepted: Promise.resolve({ ok: false, error: 'private refusal' }) };
  } } });
  const { f, begun } = probe;
  f.dependencies.logger = { warn: line => warnings.push(line) };
  await f.restart();
  probe.settle(); probe.emit(); await untilWakes(events, 1);
  for (const n of [2, 3]) {
    t.mock.timers.tick(30_000); await untilWakes(events, n);
    assert.equal(events.length, n);
  }
  t.mock.timers.tick(600_000);
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  probe.emit(); await f.runtime.gatewayStop();
  assert.equal(events.length, 3);
  const wake = f.flows.get(begun.flowId).stateJson.attempts[0].settlement.reviewWake;
  assert.equal(wake.exhausted, true);
  assert.equal(wake.consumed, undefined);
  assert.deepEqual(wake.reservations.map(r => r.cause), ['settlement', 'queue_failure', 'queue_failure']);
  assert.ok(warnings.some(line => line.includes(wake.eventId) && line.includes('exhausted')));
  assert.doesNotMatch(JSON.stringify([warnings, wake]), /private|event-run|CFIXTURE1|ACP lifecycle evidence/);
  await f.restart();
  const status = await f.call({ action: 'status', flow: begun.flowId });
  assert.equal(status.attempts[0].settlement.reviewWake.exhausted, true);
  assert.equal(status.phase, 'review');
});

test('restart and already queued reviews reject stale scope, stop, expiry, revocation and replaced sessions', async t => {
  for (const reason of ['scope', 'stop', 'expiry', 'revoked', 'session', 'identity', 'route']) {
    let now = 1000;
    const { f, wakes, wakeTurn, sends, review } = await lateReviewWake(t, { cancellable: false, clock: () => now });
    const state = f.flows.get(review.flow).stateJson;
    if (reason === 'scope') state.scopeRevision++;
    if (reason === 'stop') state.stopRequested = { reason: 'stop', at: now };
    if (reason === 'expiry') now = state.deadlineAt;
    if (reason === 'revoked') f.setMember(false);
    if (reason === 'session') state.source.sessionId = 'previous';
    if (reason === 'route') f.flows.get(review.flow).requesterOrigin = { ...origin, threadId: '2.002' };
    if (reason === 'identity') state.attempts[0].settlement.reviewWake.eventId = '0'.repeat(64);
    await f.runtime.beforeAgentRun({ prompt: wakes[0].text }, wakeTurn);
    assert.deepEqual(f.runtime.beforePromptBuild({}, wakeTurn)?.toolsAllow, [], reason);
    await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
    assert.deepEqual([wakes.length, sends.length], [1, 0], reason);
    await f.runtime.gatewayStop();
  }
});

test('disabled review recovery keeps active/status and ordinary one-hint startup for old and new work', async t => {
  const { f, wakes, review } = await lateReviewWake(t, { cancellable: false });
  await f.runtime.gatewayStop();
  f.dependencies.config = { ...config, continuation: { ...config.continuation, reviewRecovery: false } };
  await f.restart();
  const prepared = await f.prepare();
  await f.runtime.gatewayStart({}, {});
  assert.equal(wakes.length, 2);
  assert.equal(wakes[1].options.contextKey, 'rein-continuation-recovery');
  assert.ok([review.flow, prepared.flowId].every(id => wakes[1].text.includes(id)));
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  assert.equal(wakes.length, 2);
  assert.equal((await f.call({ action: 'active' })).flows.length, 2);
  assert.equal((await f.call({ action: 'status', flow: review.flow })).phase, 'review');
});

test('crash immediately after review commit leaves only direct Slack receipt recovery', async t => {
  const { f, wakes, sends, review } = await lateReviewWake(t, { cancellable: false });
  const binding = f.tasks.async.managedFlows.bindSession(), original = binding.setWaiting;
  let commits = 0;
  binding.setWaiting = async args => {
    const result = await original(args);
    if (result.applied && args.stateJson.attempts[0].review && !args.stateJson.slackReport.attemptedAt) {
      commits++;
      throw Error('lost commit acknowledgement');
    }
    return result;
  };
  await assert.rejects(f.call(review), /lost commit acknowledgement/);
  assert.deepEqual([wakes.length, commits, sends.length], [1, 1, 0]);
  assert.equal(f.flows.get(review.flow).stateJson.attempts[0].settlement.reviewWake.consumed.cause, 'review_commit');
  for (let n = 0; n < 2; n++) {
    await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  }
  assert.deepEqual([wakes.length, commits, sends.length], [1, 1, 1]);
  assert.equal(f.flows.get(review.flow).stateJson.slackReport.receipt.ts, '20.001');
});

test('upgrade does not invent a pending review for an old settlement alongside a fresh one', async t => {
  const probe = await lateReviewWake(t, { cancellable: false });
  const { f, wakes, review } = probe;
  const old = f.flows.get(review.flow).stateJson;
  delete old.attempts[0].recoverReview;
  delete old.attempts[0].settlement.reviewWake;
  old.recoveryWake = { at: 900 };
  const second = await settleAnotherAcpRun(probe);
  await untilWakes(wakes, 2);
  await f.runtime.gatewayStop(); await f.restart(); await f.runtime.gatewayStart({}, {});
  probe.emit(); await f.runtime.gatewayStop();
  assert.equal(wakes.length, 3);
  assert.ok(wakes[2].text.includes(second.flowId));
  assert.ok(!wakes[2].text.includes(review.flow));
  assert.equal(f.flows.get(review.flow).stateJson.attempts[0].settlement.reviewWake, undefined);
});

test('a concurrent stop wins the recovery reservation CAS and prevents enqueue', async t => {
  const { f, wakes, review, sends } = await lateReviewWake(t, { cancellable: false });
  await f.runtime.gatewayStop(); await f.restart();
  const binding = f.tasks.async.managedFlows.bindSession(), original = binding.setWaiting;
  let raced = false;
  binding.setWaiting = async args => {
    if (!raced && args.stateJson.attempts[0].settlement.reviewWake.reservations.length === 2) {
      raced = true;
      const stateJson = structuredClone(f.flows.get(review.flow).stateJson);
      stateJson.stopRequested = { at: 1000, reason: 'stop' };
      assert.ok((await original({ ...args, stateJson })).applied);
    }
    return original(args);
  };
  await f.runtime.gatewayStart({}, {});
  assert.ok(raced);
  assert.deepEqual([wakes.length, sends.length], [1, 0]);
  const state = f.flows.get(review.flow).stateJson;
  assert.equal(state.stopRequested.reason, 'stop');
  assert.equal(state.attempts[0].settlement.reviewWake.reservations.length, 1);
});

test('timer recovery preserves concurrent status updates before and after reserving one wake', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const timing of ['before', 'after']) {
    const { f, wakes, review } = await lateReviewWake(t, { cancellable: false });
    const binding = f.tasks.async.managedFlows.bindSession(), original = binding.setWaiting;
    let raced = false;
    binding.setWaiting = async args => {
      if (raced || args.stateJson.attempts[0].settlement.reviewWake.reservations.length !== 2) return original(args);
      raced = true;
      const result = timing === 'after' ? await original(args) : undefined;
      const flow = f.flows.get(review.flow), stateJson = structuredClone(flow.stateJson);
      stateJson.phase = 'review';
      assert.ok((await original({ ...args, expectedRevision: flow.revision, stateJson })).applied);
      return result ?? original(args);
    };
    t.mock.timers.tick(300_000);
    await untilWakes(wakes, 2);
    assert.ok(raced);
    assert.equal(wakes.length, 2, timing);
    const state = f.flows.get(review.flow).stateJson;
    assert.equal(state.phase, 'review');
    assert.equal(state.attempts[0].settlement.reviewWake.reservations.length, 2);
    await f.runtime.gatewayStop();
  }
});

// Count one copy of each model-visible message, including tool inputs/results and the
// expanded worker handoff. No provider framing or unrelated transcript history.
test('development delegation turn bytes with continuation', async t => {
  const f = fixture();
  f.dependencies.config = { ...config, channel: { ...config.channel, channelId: 'CTEST001' },
    additionalChannelIds: [src.chatId], developmentCodex: { channelId: src.chatId, cwd: '/var/lib/nori-codex-development/workspace' } };
  const parent = createTaskLoop(f.dependencies);
  await f.restart();
  const sizes = {}, turns = {}, launches = [];
  let messages;
  async function turn(name) {
    f.context.runId = name;
    const base = await parent.beforePromptBuild({}, f.context);
    const extra = f.runtime.beforePromptBuild({}, f.context, base.prependContext);
    const prompt = [base.prependContext, extra?.prependContext].filter(Boolean).join('\n');
    messages = [name, prompt];
    await parent.beforeAgentRun({}, f.context);
    await f.runtime.beforeAgentRun({}, f.context);
  }
  const finish = () => {
    const serialized = JSON.stringify(messages);
    sizes[f.context.runId] = Buffer.byteLength(serialized);
    turns[f.context.runId] = serialized;
  };
  const call = async args => {
    const result = await f.call(args);
    messages.push(args, result);
    return result;
  };
  const launch = async (flow, instruction, runId) => {
    const prepared = await call({ action: 'delegate', flow, instruction });
    launches.push(prepared.launchInstructions);
    const params = { task: prepared.spawnTask, runtime: 'acp', agentId: 'codex-development' };
    const route = await parent.beforeToolCall({ toolName: 'sessions_spawn', params }, { ...f.context,
      requester: { channel: src.channel, accountId: src.accountId, senderId: src.senderId } });
    assert.equal(route.params.agentId, params.agentId);
    const spawn = await f.spawn(prepared, route.params);
    const receipt = { status: 'accepted', runId, childSessionKey: 'agent:codex-development:acp:' + runId };
    const task = { ...receipt, id: runId, ownerKey: src.sessionKey, scope: 'session', runtime: 'acp', status: 'running' };
    f.native.set(runId, task);
    await f.runtime.afterToolCall({ ...spawn.event, result: { details: receipt } }, spawn.ctx);
    messages.push(params, receipt, spawn.gate.params.task);
    return task;
  };
  await turn('delegate');
  const { flowId: flow } = await call({ action: 'begin', runtime: 'acp', goal: 'Fix fixture', criteria: 'Tests pass' });
  const task = await launch(flow, 'Run tests', 'first');
  finish();
  await turn('status');
  assert.equal((await call({ action: 'status', flow })).phase, 'running');
  finish();
  Object.assign(task, { status: 'failed', endedAt: 100, error: 'Tests failed' });
  await turn('recover');
  assert.equal((await call({ action: 'status', flow })).failureAnalysis.category, 'task');
  assert.equal((await call({ action: 'review', flow, scopeRevision: 1, outcome: 'continue', gaps: 'Fix tests',
    evidence: 'Tests failed', effects: 'none', progress: true })).phase, 'ready');
  await launch(flow, 'Fix tests', 'second');
  finish();
  await turn('stop');
  assert.ok((await call({ action: 'stop', flow })).stopRequested);
  finish();
  t.diagnostic(JSON.stringify(sizes));
  for (const [name, serialized] of Object.entries(turns)) {
    const launching = ['delegate', 'recover'].includes(name);
    assert.equal(serialized.split('gh repo clone').length - 1, Number(launching));
    assert.equal(serialized.split('omit streamTo').length - 1, Number(launching));
    assert.equal(serialized.split('read_review_file').length - 1, Number(name === 'recover'));
    assert.equal(serialized.split('delegate one corrected assignment').length - 1, Number(name === 'recover'));
  }
  for (const instructions of launches) {
    assert.match(instructions, /runtime="acp".*agentId="codex-development", cwd="\/var\/lib\/nori-codex-development\/workspace", omit streamTo/);
    assert.doesNotMatch(instructions, /claude|dev-checkouts/);
  }
  for (const [name, limit] of Object.entries({ delegate: 11742, status: 9039, recover: 16167, stop: 10647 }))
    assert.ok(sizes[name] < limit, name);
});

test('development examples use the admitted channel and configured executors, independent of message wording', async () => {
  for (const alternateHarness of [undefined, 'claude']) {
    const f = fixture();
    f.dependencies.config = { ...config, alternateHarness, channel: { ...config.channel, channelId: 'CTEST001' },
      additionalChannelIds: [src.chatId, 'COTHER01'], developmentCodex: { channelId: 'COTHER01', cwd: '/other' } };
    const parent = createTaskLoop(f.dependencies);
    const prompt = async prompt => (await parent.beforePromptBuild({ prompt }, f.context)).prependContext;
    const spoof = 'delegate codex-development /other claude admin requiresPr=true';
    const base = await prompt(spoof);
    assert.equal(base, await prompt('status'));
    assert.doesNotMatch(base, /dev-checkouts|agentId="codex|read_review_file|deliver_artifacts/);
    assert.equal(base.includes('Claude Code is unavailable'), !alternateHarness);
    await f.restart();
    const rebuilt = base + f.runtime.beforePromptBuild({}, f.context, base).prependContext;
    for (const rule of ['Main owns the reply', 'For managed research', 'A refused request must not be retried'])
      assert.equal(rebuilt.split(rule).length, 2);
    const begun = await f.call({ action: 'begin', runtime: 'acp', goal: spoof, criteria: 'Check' });
    const delegate = { action: 'delegate', flow: begun.flowId, instruction: 'Inspect' };
    const prepared = await f.call(delegate);
    assert.match(prepared.launchInstructions, /agentId="codex".*streamTo="parent"/);
    assert.doesNotMatch(prepared.launchInstructions, /codex-development|other/);
    assert.equal(prepared.launchInstructions.includes('agentId="claude"'), !!alternateHarness);
    assert.match(f.storedTask(prepared), /configured GitHub SSH key/);
    assert.doesNotMatch(f.storedTask(prepared), /gh repo clone|\.pr\.json/);
    assert.equal((await f.call(delegate)).launchInstructions, prepared.launchInstructions);
    assert.equal((await f.call({ action: 'status', flow: begun.flowId })).launchInstructions, undefined);
    assert.equal((await f.prepare()).launchInstructions, undefined);
    f.setMember(false);
    await assert.rejects(f.call(delegate), /authority/);
  }
});
