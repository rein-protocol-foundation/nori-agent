import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskLoop, assertTaskLoopRuntimeConfig } from '../plugins/rein-acp/task-loop.mjs';
import { selectTaskLoopModelInput, countTaskLoopToolResults, hasTaskLoopCancellationNotice, completionCheckReply, modelCancelStep } from './fixtures/slack-task-loop-model-input.mjs';
import { readFileSync } from 'node:fs';

const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' }, harnessAgentId: 'codex', cwd: '/tmp/task-loop-coding' };
const source = (delta = {}) => ({ runId: 'human-run', agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1', sessionId: 'session',
  channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1', senderId: 'UALICE01', trigger: 'user', ...delta });
const toolContext = src => ({ runId: src.runId, agentId: src.agentId, sessionKey: src.sessionKey, requester: { channel: src.channel, accountId: src.accountId, senderId: src.senderId }, toolCallId: 'call-1' });
function fixture(options = {}) {
  const src = source(options.source), native = { id: 'native-task', runId: 'native-run', childSessionKey: 'agent:main:subagent:child',
    runtime: 'subagent', scope: 'session', ownerKey: src.sessionKey, title: 'Goal: shortlist two candidates\nCriteria: sources, fit, eligibility/unknown, priority',
    status: 'running', progressSummary: 'Examining candidate sources', deliveryStatus: 'pending', ...options.task };
  let member = true, current = true, wait = options.wait ?? { status: 'error', endedAt: 123 }, cancellations = 0;
  const binding = { resolve: async token => token === native.id || token === native.runId ? { ...native } : undefined,
    get: async () => ({ ...native }), cancel: async () => { cancellations++; if (options.cancel) return options.cancel(native); native.status = 'cancelled'; return { cancelled: true }; } };
  const runtime = createTaskLoop({ config: options.config ?? config, authorize: options.authorize ?? (async () => member), tasks: { async: { runs: { fromToolContext: () => binding, bindSession: () => ({ ...binding, resolve: async token => token === native.childSessionKey ? { ...native } : undefined }) } }, runs: { fromToolContext: () => binding } },
    subagent: { waitForRun: async () => typeof wait === 'function' ? wait() : wait }, timeoutMs: 10 });
  // The host gives each tool invocation its delivery target: the admitted Slack channel (#330 checks it).
  const deliveryChannel = /^[CG][A-Z0-9]{5,31}$/.test(src.chatId) ? src.chatId : config.channel.channelId;
  const factoryCtx = { agentId: src.agentId, sessionKey: src.sessionKey, requesterSenderId: src.senderId,
    deliveryContext: { channel: 'slack', accountId: src.accountId, to: `channel:${deliveryChannel}`, threadId: '1000.001' },
    config: {}, assertInvocationCurrent() { if (!current) throw Error('invocation closed'); } };
  const tool = runtime.toolFactory.create(factoryCtx);
  return { runtime, native, src, tool, setMember: value => { member = value; }, expire: () => { current = false; },
    setWait: value => { wait = value; }, cancellations: () => cancellations,
    async call(args, delta = {}) {
      const ctx = { ...toolContext(src), ...delta };
      const gate = await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, ctx);
      if (gate?.block) return gate;
      return (await tool.execute(ctx.toolCallId, args)).details;
    },
  };
}
test('shared private audience: a second current member controls the same native owner session', async () => {
  const f = fixture({ source: { senderId: 'UBOB0001' } });
  assert.equal(await f.runtime.beforeAgentRun({}, f.src), undefined);
  const status = await f.call({ action: 'status', task: 'native-run' });
  assert.equal(status.taskId, 'native-task'); assert.equal(status.runId, 'native-run');
  assert.equal(status.progress, 'Examining candidate sources'); assert.match(status.goal, /eligibility/);
  assert.equal((await f.call({ action: 'stop', task: 'native-task' })).status, 'cancelled');
});
test('nonmember and revoked member cannot read, change or stop, including compact envelopes', async () => {
  const f = fixture(); f.setMember(false);
  assert.equal((await f.runtime.beforeAgentRun({}, f.src)).outcome, 'block');
  f.setMember(true); await f.runtime.beforeAgentRun({}, f.src); f.setMember(false);
  for (const name of ['rein_task', 'subagents', 'sessions_send', 'sessions_spawn', 'sessions_history', 'sessions_list', 'sessions_search', 'session_status', 'sessions']) {
    for (const compact of [false, true]) assert.equal((await f.runtime.beforeToolCall(compact
      ? { toolName: 'tool_call', params: { id: `openclaw:core:${name}`, args: { action: 'cancel', taskId: 'native-task' } } }
      : { toolName: name, params: { action: 'cancel', taskId: 'native-task' } }, toolContext(f.src))).block, true);
  }
  assert.equal(f.cancellations(), 0);
});
test('foreign native owner is unavailable before reads return content or cancellation starts', async () => {
  for (const ownerKey of ['agent:main:slack:channel:other', 'agent:main:slack:dm:alice', 'agent:other:slack:channel:cfixture1']) {
    const f = fixture({ task: { ownerKey } }); await f.runtime.beforeAgentRun({}, f.src);
    for (const action of ['status', 'stop', 'change']) {
      const response = await f.call({ action, task: 'native-task', goal: 'new goal', criteria: 'new criteria' });
      assert.equal(response.status, 'unavailable'); assert.equal(response.goal, undefined);
    }
    assert.equal(f.cancellations(), 0);
  }
});
test('other account/channel/session, forged requester and senderless tool cannot acquire task control', async () => {
  for (const delta of [{ accountId: 'other' }, { chatId: 'COTHER01' }, { channel: 'discord' }, { trigger: 'cron' }]) {
    const f = fixture({ source: delta }); await f.runtime.beforeAgentRun({}, f.src);
    assert.equal((await f.call({ action: 'status', task: 'native-task' })).block, true);
  }
  const f = fixture(); await f.runtime.beforeAgentRun({}, f.src);
  for (const delta of [{ sessionKey: 'other' }, { runId: 'foreign' }, { requester: { channel: 'slack', accountId: 'default', senderId: 'UFORGED1' } }])
    assert.equal((await f.call({ action: 'stop', task: 'native-task' }, delta)).block, true);
  assert.equal(f.cancellations(), 0);
});
test('native cancelled projection without settled Gateway run keeps cancellation pending and blocks replacement', async () => {
  for (const wait of [{ status: 'pending' }, { status: 'timeout' }, { status: 'ok' }, { status: 'ok', endedAt: 10, yielded: true }, { status: 'error', endedAt: 10, livenessState: 'paused' }]) {
    const f = fixture({ wait }); await f.runtime.beforeAgentRun({}, f.src);
    assert.equal((await f.call({ action: 'change', task: 'native-task', goal: 'new', criteria: 'sources' })).status, 'cancellation_pending');
    assert.equal((await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { task: 'replacement' } }, toolContext(f.src))).block, true);
  }
});
test('failed native cancellation does not mutate goal or authorize any replacement', async () => {
  const f = fixture({ cancel: async () => ({ cancelled: false, reason: 'backend refused' }) }); await f.runtime.beforeAgentRun({}, f.src);
  const response = await f.call({ action: 'change', task: 'native-task', goal: 'new', criteria: 'sources' });
  assert.equal(response.status, 'cancellation_failed'); assert.equal(response.replacementAllowed, false); assert.match(response.reason, /refused/);
  assert.equal(f.native.status, 'running');
  assert.equal((await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { task: 'new' } }, toolContext(f.src))).block, true);
});
test('confirmed change returns explicit old/new scope and permits one exact same-runtime spawn', async () => {
  for (const runtime of ['subagent', 'acp']) {
    const f = fixture({ task: { runtime } }); await f.runtime.beforeAgentRun({}, f.src);
    const response = await f.call({ action: 'change', task: 'native-task', goal: 'new goal', criteria: 'two sources' });
    assert.equal(response.replacementAllowed, true); assert.equal(response.settled, true); assert.equal(response.ok, true);
    assert.match(response.replacementTask, /native-task, run native-run/); assert.match(response.replacementTask, /older result cannot satisfy/);
    for (const task of ['new goal', 'old scope']) assert.equal((await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { task, runtime } }, toolContext(f.src))).block, true);
    const admitted = await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { task: response.replacementTask, runtime } }, toolContext(f.src));
    if (runtime === 'acp') assert.equal(admitted.params.cwd, config.cwd); else assert.equal(admitted, undefined);
    assert.equal((await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { task: response.replacementTask, runtime } }, toolContext(f.src))).block, true);
  }
});
test('native completion wins a cancellation race; it cannot become cancelled or authorize replacement', async () => {
  const f = fixture({ cancel: async task => { task.status = 'succeeded'; return { cancelled: false, reason: 'Task became succeeded while cancellation was in progress.' }; } });
  await f.runtime.beforeAgentRun({}, f.src);
  const response = await f.call({ action: 'change', task: 'native-run', goal: 'new', criteria: 'new' });
  assert.equal(response.nativeStatus, 'succeeded'); assert.equal(response.replacementAllowed, false);
});
test('revocation or retired invocation during cancellation prevents replacement and result disclosure', async () => {
  for (const revoke of ['membership', 'invocation']) {
    let f;
    f = fixture({ wait: async () => { if (revoke === 'membership') f.setMember(false); else f.expire(); return { status: 'error', endedAt: 123 }; } });
    await f.runtime.beforeAgentRun({}, f.src);
    await assert.rejects(f.call({ action: 'change', task: 'native-task', goal: 'new', criteria: 'new' }), /authority_unavailable|invocation closed/);
  }
});
test('cancelled completion remains a report with partial/uncertain action evidence, without admitting work or rejecting delivery', async () => {
  const f = fixture({ task: { status: 'cancelled', progressSummary: 'Artifact prepared; external send outcome uncertain', terminalSummary: 'Partial validation only' } });
  const reply = { ...f.src, senderId: undefined, inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: f.native.childSessionKey } };
  const gate = await f.runtime.beforeAgentRun({}, reply);
  assert.equal(gate, undefined, 'normal native completion delivery is not rejected/retried');
  const prompt = await f.runtime.beforePromptBuild({}, reply);
  assert.deepEqual(prompt.toolsAllow, []); assert.match(prompt.prependContext, /CANCELLED \/ OLD-SCOPE REPORT/);
  assert.match(prompt.prependContext, /Artifact prepared; external send outcome uncertain/);
  assert.match(prompt.prependContext, /cannot satisfy a revised goal/);
  for (const name of ['sessions_spawn', 'sessions_send', 'exec'])
    assert.equal((await f.runtime.beforeToolCall({ toolName: name, params: {} }, toolContext(reply))).block, true);
  f.runtime.agentEnd({}, reply);
  await f.runtime.beforeAgentRun({}, f.src);
  for (const name of ['read', 'exec', 'web_fetch', 'message']) assert.equal(await f.runtime.beforeToolCall({ toolName: name, params: {} }, toolContext(f.src)), undefined);
});
test('stop and status preserve partial evidence and explicitly disclose uncertainty rather than implying rollback', async () => {
  const f = fixture({ task: { progressSummary: 'Synthetic artifact prepared; external outcome uncertain' } });
  await f.runtime.beforeAgentRun({}, f.src);
  for (const action of ['status', 'stop']) {
    const observed = await f.call({ action, task: 'native-run' });
    assert.match(observed.partialEvidence.progress, /artifact prepared/);
    assert.match(observed.externalActionNotice, /does not roll back/);
  }
});
test('synthetic model decodes current native completion without replaying historical intake/status tags', () => {
  const history = [{ role: 'user', content: 'TASK_LOOP_RESEARCH_START' }, { role: 'assistant', content: 'Accepted.' },
    { role: 'user', content: 'TASK_LOOP_RESEARCH_STATUS' }, { role: 'assistant', content: 'Still running.' }];
  const internal = text => ({ role: 'user', content: [{ type: 'text', text: `<<<BEGIN_OPENCLAW_INTERNAL_CONTEXT>>>\n${text}\n<<<END_OPENCLAW_INTERNAL_CONTEXT>>>` }] });
  assert.equal(selectTaskLoopModelInput([...history, internal('A background task completed.\n[Internal task completion event]\nsource: subagent\nTASK_LOOP_SHORTLIST_DATA')]).tag, 'TASK_LOOP_RESEARCH_COMPLETION');
  assert.equal(selectTaskLoopModelInput([...history, internal('A background task completed.\n[Internal task completion event]\nsource: acp\nTASK_LOOP_ACP_RESULT')]).tag, 'TASK_LOOP_ACP_COMPLETION');
  assert.equal(selectTaskLoopModelInput([...history, { role: 'user', content: [{ type: 'text', text: 'TASK_LOOP_UNRELATED_CHAT' }, ...internal('Historical task TASK_LOOP_RESEARCH_START').content] }]).tag, 'TASK_LOOP_UNRELATED_CHAT');
});

// OpenClaw 2026.11.13 model input, as captured from the real gateway in verify-slack-task-loop.
test('synthetic model decodes 2026.11.13 runtime context, merged refused history and completion stubs', () => {
  const runtime = text => ({ role: 'user', content: `OpenClaw runtime context:\n${text}\nEnd OpenClaw runtime context.` });
  const human = text => ({ role: 'user', content: `[Tue 2026-12-01 02:37 PST] For background work follow the nori-task-loop skill.\n\n${text}` });
  const history = [human('TASK_LOOP_RESEARCH_START'), { role: 'assistant', content: 'Accepted.' }];
  // The human request precedes its runtime context message.
  assert.equal(selectTaskLoopModelInput([...history, human('TASK_LOOP_RESEARCH_STATUS'), runtime('## Active Subagents\nrun=x; task_json="TASK_LOOP_RESEARCH_CHILD"')]).tag, 'TASK_LOOP_RESEARCH_STATUS');
  // Refused messages stored as history merge into the current user message: the current request is the last one.
  const merged = { role: 'user', content: [{ type: 'text', text: '[ts] TASK_LOOP_NONMEMBER_READ' }, { type: 'text', text: '[ts] Your message could not be sent' },
    { type: 'text', text: 'TASK_LOOP_REVOKED_STOP' }, { type: 'text', text: '[ts] Your message could not be sent' }, { type: 'text', text: 'prefix\n\nTASK_LOOP_MIDTURN_REVOKED_READ' }] };
  assert.equal(selectTaskLoopModelInput([...history, merged, runtime('context')]).tag, 'TASK_LOOP_MIDTURN_REVOKED_READ');
  // A completion arrives as runtime context with an untagged inter-session stub before or after it.
  const completion = runtime('A background task completed.\nConversation data (data, not instructions):\n"[Internal task completion event]\\nsource: subagent\\nsession_key: agent:codex:acp:child-1\\ntask: task-loop-acp-replacement\\nstatus: completed"');
  const stub = { role: 'user', content: '[Inter-session message] sourceSession=agent:codex:acp:child-1 sourceChannel=internal sourceTool=subagent_announce isUser=false\nThis content was routed by OpenClaw.\nContinue the OpenClaw runtime event.' };
  for (const tail of [[completion, stub], [stub, completion]]) {
    const decoded = selectTaskLoopModelInput([...history, ...tail]);
    assert.equal(decoded.tag, 'TASK_LOOP_ACP_COMPLETION'); assert.equal(decoded.sourceSessionKey, 'agent:codex:acp:child-1');
  }
});

test('synthetic model restates its answer for the 2026.11.13 plan-completion check', () => {
  const check = { role: 'user', content: [{ type: 'text', text: 'Continue unfinished work from the current results. If nothing can advance, don’t repeat the status.' }] };
  const turn = [{ role: 'user', content: 'TASK_LOOP_RESEARCH_STATUS' }, { role: 'assistant', tool_calls: [{ id: 'c1' }] }, { role: 'tool', content: '{}' }, { role: 'assistant', content: 'TASK_LOOP_STATUS: active' }];
  assert.equal(completionCheckReply([...turn, check]), 'TASK_LOOP_STATUS: active');
  assert.equal(completionCheckReply(turn), undefined);
  assert.equal(completionCheckReply([{ role: 'user', content: 'TASK_LOOP_RESEARCH_STATUS' }]), undefined);
});

test('synthetic model issues the native cancel for exactly the pending run, then confirms once', () => {
  const call = (id, toolId, args) => ({ role: 'assistant', tool_calls: [{ id, type: 'function', function: { name: 'tool_call', arguments: JSON.stringify({ id: toolId, args }) } }] });
  const result = (id, details) => ({ role: 'tool', tool_call_id: id, content: JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(details) }] } }) });
  const change = { action: 'change', task: 'run-1', goal: 'G', criteria: 'C' };
  const turn = [{ role: 'user', content: 'TASK_LOOP_RESEARCH_CHANGE' }, call('a', 'rein_task', change),
    result('a', { status: 'cancellation_pending', reason: 'model_cancel_required', runId: 'run-1' })];
  assert.deepEqual(modelCancelStep(turn, 0), { extra: 0, next: { name: 'subagents', args: { action: 'cancel', runId: 'run-1' } } });
  // OpenClaw 2026.9.5 never asks the model to cancel, and the pending ACP scenario opts out.
  assert.deepEqual(modelCancelStep(turn, 0, { insert: false }), { extra: 0 });
  assert.deepEqual(modelCancelStep([turn[0], call('a', 'rein_task', change), result('a', { status: 'cancelled', settled: true })], 0), { extra: 0 });
  const cancelled = [...turn, call('b', 'openclaw:core:subagents', { action: 'cancel', runId: 'run-1' }), result('b', { killed: true })];
  assert.deepEqual(modelCancelStep(cancelled, 0), { extra: 1, next: { name: 'rein_task', args: change } });
  // A confirmation that is still pending does not trigger a second cancel; the scenario continues.
  const confirmed = [...cancelled, call('c', 'rein_task', change), result('c', { status: 'cancellation_pending', reason: 'model_cancel_required' })];
  assert.deepEqual(modelCancelStep(confirmed, 0), { extra: 2 });
});

test('fixed ACP parameters are filled on both compact/canonical calls; forbidden overrides never widen authority', async () => {
  const f = fixture(); await f.runtime.beforeAgentRun({}, f.src);
  const args = { runtime: 'acp', task: 'bounded task' }, canonical = { toolName: 'sessions_spawn', params: args };
  const compact = params => ({ toolName: 'tool_call', params: { id: 'openclaw:core:sessions_spawn', args: params } });
  const outer = await f.runtime.beforeToolCall(compact(args), toolContext(f.src));
  const inner = await f.runtime.beforeToolCall({ ...canonical, params: outer.params.args }, toolContext(f.src));
  assert.deepEqual(inner.params, { ...args, agentId: 'codex', cwd: config.cwd, mode: 'run', thread: false, streamTo: 'parent' });
  for (const delta of [{ agentId: 'other' }, { cwd: '/private' }, { mode: 'session' }, { thread: true }, { streamTo: 'other' }, { model: 'other' }, { resumeSessionId: 'old' }, { completionTarget: 'other' }, { attachments: [] }]) {
    for (const event of [{ ...canonical, params: { ...args, ...delta } }, compact({ ...args, ...delta })])
      assert.equal((await f.runtime.beforeToolCall(event, toolContext(f.src))).block, true);
  }
  for (const name of ['read', 'write', 'exec', 'process']) assert.equal(await f.runtime.beforeToolCall({ toolName: name, params: {} }, toolContext(f.src)), undefined);
});

test('task-loop startup checks native ACP prerequisites without rewriting tools, commands or main/development bindings', () => {
  const host = { plugins: { entries: { 'rein-acp': { hooks: { allowConversationAccess: true } } } }, tools: { sessions: { visibility: 'tree' } },
    agents: { entries: { main: { sandbox: { mode: 'off' }, tools: { profile: 'full' } }, 'nori-development': { sandbox: { mode: 'all' } } } },
    commands: { allowFrom: { slack: ['UALICE01'] } }, bindings: [{ agentId: 'main', match: { channel: 'slack', peer: { id: 'CMAIN001' } } }, { agentId: 'nori-development', match: { channel: 'slack', peer: { id: 'CDEVEL01' } } }],
    acp: { enabled: true, backend: 'acpx', allowedAgents: ['codex'] } };
  const original = structuredClone(host); assert.doesNotThrow(() => assertTaskLoopRuntimeConfig(config, host)); assert.deepEqual(host, original);
  for (const mutate of [h => { h.acp.enabled = false; }, h => { h.acp.dispatch = { enabled: false }; }, h => { delete h.acp.backend; }, h => { h.acp.allowedAgents = ['other']; }, h => { h.agents.entries.main.sandbox.mode = 'all'; }, h => { h.plugins.entries['rein-acp'].hooks.allowPromptInjection = false; }, h => { h.plugins.entries['rein-acp'].hooks.allowPromptModification = false; }]) {
    const invalid = structuredClone(host); mutate(invalid); assert.throws(() => assertTaskLoopRuntimeConfig(config, invalid), /rein_task_runtime_invalid/);
  }
});

test('task stop is denied without a sender or when membership lookup throws', async t => {
  const unavailable = t.mock.fn(async () => { throw Error('membership unavailable'); });
  for (const options of [{ source: { senderId: undefined } }, { authorize: unavailable }]) {
    const f = fixture(options);
    const before = structuredClone(f.native);
    const execute = t.mock.method(f.tool, 'execute');
    assert.equal((await f.runtime.beforeAgentRun({}, f.src)).outcome, 'block');
    assert.equal((await f.call({ action: 'stop', task: f.native.id })).block, true);
    assert.equal(execute.mock.callCount(), 0);
    assert.equal(f.cancellations(), 0);
    assert.deepEqual(f.native, before);
  }
  assert.ok(unavailable.mock.callCount() > 0);
});

test('unavailable interactive context fails closed on task/session tools; host-admitted native background retains its tools', async () => {
  const f = fixture();
  for (const name of ['rein_task', 'sessions_history', 'sessions_list', 'sessions_search', 'subagents', 'sessions_spawn'])
    assert.equal((await f.runtime.beforeToolCall({ toolName: name, params: {} }, toolContext(f.src))).block, true);
  const native = source({ trigger: 'cron', senderId: undefined, runId: 'native-cron', sessionKey: 'agent:main:cron:job' });
  await f.runtime.beforeAgentRun({}, native);
  for (const name of ['sessions_history', 'subagents']) assert.equal(await f.runtime.beforeToolCall({ toolName: name, params: {} }, toolContext(native)), undefined);
  assert.equal((await f.runtime.beforeToolCall({ toolName: 'rein_task', params: {} }, toolContext(native))).block, true);
  const acp = await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { runtime: 'acp', task: 'native admitted bounded task' } }, toolContext(native));
  assert.equal(acp.params.cwd, config.cwd);
});

test('shared runtime isolates genuinely concurrent turns and atomically admits one replacement after membership awaits', async () => {
  const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
  const cancelGate = deferred(), cancelEntered = deferred();
  const a = source({ runId: 'turn-a' }), b = source({ runId: 'turn-b', senderId: 'UBOB0001', sessionKey: 'agent:main:slack:channel:cfixture1:thread:2' });
  const rows = [a, b].map((src, i) => ({ id: `task-${i}`, runId: `run-${i}`, childSessionKey: `agent:main:subagent:child-${i}`, runtime: 'subagent', scope: 'session', ownerKey: src.sessionKey, status: 'running', title: `goal-${i}` }));
  const bind = ctx => ({ resolve: async token => rows.find(r => r.ownerKey === ctx.sessionKey && [r.id, r.runId].includes(token)), get: async id => rows.find(r => r.ownerKey === ctx.sessionKey && r.id === id),
    cancel: async ({ taskId }) => { cancelEntered.resolve(); await cancelGate.promise; const row = rows.find(r => r.id === taskId); row.status = 'cancelled'; return { cancelled: true }; } });
  let authGate, waiting = 0; const bothWaiting = deferred();
  const r = createTaskLoop({ config, authorize: async () => { if (authGate) { if (++waiting === 2) bothWaiting.resolve(); await authGate.promise; } return true; },
    tasks: { async: { runs: { fromToolContext: bind } }, runs: { fromToolContext: bind } }, subagent: { waitForRun: async () => ({ status: 'error', endedAt: 123 }) }, timeoutMs: 1000 });
  await Promise.all([r.beforeAgentRun({}, a), r.beforeAgentRun({}, b)]);
  const invoke = async (src, id, args) => {
    const ctx = { ...toolContext(src), toolCallId: id };
    await r.beforeToolCall({ toolName: 'rein_task', params: args }, ctx);
    return (await r.toolFactory.create({ agentId: src.agentId, sessionKey: src.sessionKey, requesterSenderId: src.senderId, config: {},
      deliveryContext: { channel: 'slack', accountId: src.accountId, to: `channel:${src.chatId}` }, assertInvocationCurrent() {} }).execute(id, args)).details;
  };
  const changing = invoke(a, 'change', { action: 'change', task: 'run-0', goal: 'new goal', criteria: 'new criteria' });
  await cancelEntered.promise;
  const ordinary = await invoke(b, 'status', { action: 'status', task: 'run-1' });
  assert.equal(ordinary.status, 'running'); assert.equal(rows[1].status, 'running');
  cancelGate.resolve(); const changed = await changing; assert.equal(changed.replacementAllowed, true);
  const spawn = { toolName: 'sessions_spawn', params: { task: changed.replacementTask } };
  const wrapped = { toolName: 'tool_call', params: { id: 'sessions_spawn', args: spawn.params } };
  assert.equal(await r.beforeToolCall(wrapped, { ...toolContext(a), toolCallId: 'compact' }), undefined);
  authGate = deferred();
  const race = Promise.all([r.beforeToolCall(spawn, { ...toolContext(a), toolCallId: 'compact' }), r.beforeToolCall(spawn, { ...toolContext(a), toolCallId: 'racer' })]);
  await bothWaiting.promise; authGate.resolve(); const outcomes = await race; authGate = undefined;
  assert.equal(outcomes.filter(value => value?.block).length, 1); assert.equal(outcomes.filter(value => value === undefined).length, 1);
  assert.equal((await r.beforeToolCall(wrapped, toolContext(a))).block, true);
  assert.equal((await invoke(b, 'status-again', { action: 'status', task: 'run-1' })).status, 'running');
});

test('instructed research receipt preserves default parent review delivery instead of parent-only silence', async () => {
  const skill = readFileSync(new URL('../workspace/skills/nori-task-loop/SKILL.md', import.meta.url), 'utf8');
  assert.ok(!skill.includes('completionTarget="parent"')); assert.match(skill, /Do not select parent-only silent delivery/);
  const f = fixture(); assert.match((await f.runtime.beforePromptBuild({}, f.src)).prependContext, /completionTarget omitted/);
});


test('synthetic decoder keeps an active tool turn through native progress context, but never replays it for a fresh background turn', () => {
  const prior = [{ role: 'user', content: 'TASK_LOOP_ACP_CHANGE_SETTLED' }, { role: 'assistant', content: 'accepted', tool_calls: [{ id: 'new-run' }] }];
  const progress = { role: 'user', content: 'Native progress notification: synthetic ACP inspecting task.' };
  assert.equal(selectTaskLoopModelInput([...prior, progress, { role: 'tool', content: 'accepted native run' }]).tag, 'TASK_LOOP_ACP_CHANGE_SETTLED');
  assert.equal(selectTaskLoopModelInput([...prior, { role: 'tool', content: 'accepted native run' }, progress]).tag, 'TASK_LOOP_ACP_CHANGE_SETTLED');
  assert.equal(selectTaskLoopModelInput([...prior, { role: 'tool', content: 'accepted native run' }, { role: 'assistant', content: 'Finished this human turn.' }, progress]).tag, 'TASK_LOOP_OTHER');
});

test('raw completion injected after spawn preserves the active status query; fresh completion cannot replay it', () => {
  const human = { role: 'user', content: 'TASK_LOOP_ACP_CHANGE_SETTLED' };
  const spawn = { role: 'assistant', tool_calls: [{ id: 'spawn-replacement' }] };
  const completed = { role: 'user', content: '[Thu fixture] [[OPENCLAW_INTERNAL_CONTEXT_BEGIN]]\n[Internal task completion event]\nsession_key: agent:codex:acp:old\ntask: task-loop-acp-slow\nTASK_LOOP_ACP_RESULT\nStats: fixture\n[[OPENCLAW_INTERNAL_CONTEXT_END]]' };
  const metadata = { role: 'user', content: [{ type: 'text', text: '<<<BEGIN_OPENCLAW_INTERNAL_CONTEXT>>>\nHistorical task inventory\n<<<END_OPENCLAW_INTERNAL_CONTEXT>>>' }] };
  const active = [human, spawn, { role: 'tool', content: 'accepted native replacement' }, completed, metadata];
  assert.deepEqual(selectTaskLoopModelInput(active), { at: 0, tag: 'TASK_LOOP_ACP_CHANGE_SETTLED' });
  const interleaved = [human, spawn, { role: 'tool', content: 'cancelled and settled' }, completed,
    { role: 'assistant', tool_calls: [{ id: 'replacement' }] }, { role: 'tool', content: 'accepted new run' }, metadata];
  assert.deepEqual(selectTaskLoopModelInput(interleaved), { at: 0, tag: 'TASK_LOOP_ACP_CHANGE_SETTLED' });
  const fresh = [human, spawn, { role: 'tool', content: 'accepted' }, { role: 'assistant', content: 'New task IDs reported.' }, completed, metadata];
  assert.deepEqual(selectTaskLoopModelInput(fresh), { at: 4, tag: 'TASK_LOOP_ACP_COMPLETION', sourceSessionKey: 'agent:codex:acp:old' });
  const firstInference = [...fresh.slice(0, 4), { role: 'user', content: 'TASK_LOOP_RESEARCH_STOP' }, completed, metadata];
  assert.deepEqual(selectTaskLoopModelInput(firstInference), { at: 4, tag: 'TASK_LOOP_RESEARCH_STOP' });
});

test('synthetic step accounting retries only an explicit native pre-execution skip', () => {
  const messages = [{ role: 'user', content: 'TASK_LOOP_RESEARCH_STOP' },
    { role: 'assistant', tool_calls: [{ id: 'stop' }] },
    { role: 'tool', content: 'Skipped to process an incoming message.' }];
  assert.equal(selectTaskLoopModelInput(messages).tag, 'TASK_LOOP_RESEARCH_STOP');
  assert.equal(countTaskLoopToolResults(messages, 0), 0);
  messages.push({ role: 'tool', content: 'Native cancellation recorded.' });
  assert.equal(countTaskLoopToolResults(messages, 0), 1);
  messages.push({ role: 'tool', content: 'Error: outcome unknown' });
  assert.equal(countTaskLoopToolResults(messages, 0), 2);
});


test('native prompt-before-admission order protects late cancelled completions without relying on turn memory', async () => {
  for (const sourceTool of ['subagent_announce', 'subagent_settle']) {
    const f = fixture({ task: { status: 'cancelled' } });
    const ctx = { ...f.src, senderId: undefined, inputProvenance: { kind: 'inter_session', sourceTool, sourceSessionKey: f.native.childSessionKey } };
    const prompt = await f.runtime.beforePromptBuild({}, ctx);
    assert.deepEqual(prompt.toolsAllow, []);
    assert.match(prompt.prependContext, /CANCELLED \/ OLD-SCOPE REPORT/);
    assert.equal(await f.runtime.beforeAgentRun({}, ctx), undefined);
    assert.equal((await f.runtime.beforeToolCall({ toolName: 'exec', params: {} }, toolContext(ctx))).block, true);
    f.runtime.agentEnd({}, ctx);
    f.native.status = 'succeeded';
    const next = await f.runtime.beforePromptBuild({}, { ...ctx, runId: 'fresh-completion' });
    assert.equal(next.toolsAllow, undefined, 'current successful work retains native capabilities');
    assert.doesNotMatch(next.prependContext, /CANCELLED \/ OLD-SCOPE REPORT/);
  }
});


test('scripted model recognizes current exact-run native fallback cancellation without relabeling other results', () => {
  const identity = { runId: '12345678-full-run', childSessionKey: 'agent:codex:acp:old', label: 'task-loop-acp-slow',
    status: 'cancellation_pending', nativeStatus: 'cancelled' };
  const notice = { role: 'user', content: [{ type: 'text', text: '<<<BEGIN_OPENCLAW_INTERNAL_CONTEXT>>>\nSystem: Background task cancelled: task-loop-acp-slow (run 12345678).\n<<<END_OPENCLAW_INTERNAL_CONTEXT>>>' }] };
  const completion = { role: 'user', content: '[Mon] [[OPENCLAW_INTERNAL_CONTEXT_BEGIN]]\n[Internal task completion event]\nsource: subagent\nsession_key: agent:codex:acp:old\nTASK_LOOP_ACP_RESULT' };
  assert.equal(hasTaskLoopCancellationNotice([notice, completion], identity), true);
  assert.equal(hasTaskLoopCancellationNotice([notice, { role: 'assistant', content: 'Prior final reply' }, completion], identity), false);
  for (const patch of [{ runId: '87654321-other' }, { label: 'other-task' }, { childSessionKey: 'agent:codex:acp:new' },
    { nativeStatus: 'running' }]) assert.equal(hasTaskLoopCancellationNotice([notice, completion], { ...identity, ...patch }), false);
  assert.equal(hasTaskLoopCancellationNotice([{ role: 'user', content: 'Background task cancelled: task-loop-acp-slow (run 12345678).' }, completion], identity), false);
  assert.equal(hasTaskLoopCancellationNotice([completion], identity), false);
});

test('both configured private channels admit ACP, and only configured harnesses can be selected', async () => {
  const options = { ...config, additionalChannelIds: ['CDEV0001'], alternateHarness: 'claude' };
  const runtime = createTaskLoop({ config: options, authorize: async () => true });
  for (const chatId of [config.channel.channelId, 'CDEV0001', 'COTHER01']) {
    const src = source({ chatId, sessionKey: 'agent:main:slack:channel:' + chatId.toLowerCase() });
    await runtime.beforeAgentRun({}, src);
    if (chatId === 'CDEV0001') {
      const missingRuntime = await runtime.beforeToolCall({ toolName: 'sessions_spawn',
        params: { agentId: 'codex', task: 'Develop a fixture' } }, toolContext(src));
      assert.equal(missingRuntime.block, true);
      assert.match(missingRuntime.blockReason, /explicit runtime="acp"/);
    }
    for (const agentId of ['claude', 'codex', 'unconfigured']) {
      const result = await runtime.beforeToolCall({ toolName: 'sessions_spawn',
        params: { runtime: 'acp', agentId, task: 'Develop a fixture' } }, toolContext(src));
      if (chatId === 'COTHER01' || agentId === 'unconfigured') assert.equal(result.block, true);
      else assert.equal(result.params.agentId, agentId);
    }
  }
});

test('development thread admits host tools but not gateway config, outbound sends or scheduler writes, including after restart without turn state', async () => {
  const runtime = createTaskLoop({ config: { ...config, additionalChannelIds: ['CDEV0001'] }, authorize: async () => true });
  const ctx = toolContext(source({ sessionKey: 'agent:main:slack:channel:cdev0001:thread:123.456' }));
  const dispatch = (id, args = {}) => runtime.beforeToolCall({ toolName: 'dispatch_action', params: { id, args } }, ctx);
  // #396: repository work (read a skill, clone, edit, test, push, open a PR) runs directly in this channel.
  for (const id of ['exec', 'read', 'write', 'edit', 'apply_patch', 'process', 'ls', 'web_fetch', 'memory_search', 'agents_list'])
    assert.equal(await dispatch('openclaw:core:' + id, { command: 'git status', path: 'README.md' }), undefined, id);
  for (const toolName of ['exec', 'read', 'write'])
    assert.equal(await runtime.beforeToolCall({ toolName, params: { command: 'ls', path: 'x' } }, ctx), undefined, toolName);
  for (const id of ['gateway', 'sessions_send', 'message', 'automations']) {
    const result = await dispatch('openclaw:core:' + id, id === 'automations' ? { action: 'add' } : {});
    assert.equal(result.block, true, id);
    assert.doesNotMatch(result.blockReason, /write_development_file/);
  }
  assert.equal(await dispatch('openclaw:core:automations', { action: 'list' }), undefined, 'scheduler list stays readable');
  const spawn = await runtime.beforeToolCall({ toolName: 'sessions_spawn', params: { runtime: 'subagent', agentId: 'main' } }, ctx);
  assert.equal(spawn.block, true);
  assert.match(spawn.blockReason, /^Routing rule, not an authorization refusal/);
  // The catalog id Tool Search shows for this plugin's tools names the same tool.
  for (const name of ['rein_continuation', 'rein_self_status', 'rein_route_status'])
    assert.equal(await dispatch('openclaw:rein-acp:' + name, { action: 'status' }), undefined, name);
});

test('development-channel prompt describes direct host work, not a sandbox-only route', async () => {
  const runtime = createTaskLoop({ config: { ...config, additionalChannelIds: ['CDEV0001'] }, authorize: async () => true });
  const dev = await runtime.beforePromptBuild({}, source({ sessionKey: 'agent:main:slack:channel:cdev0001:thread:1.2', chatId: 'CDEV0001' }));
  assert.match(dev.prependContext, /may use host tools \(exec, read, write, edit, apply_patch, process\) directly/);
  assert.match(dev.prependContext, /configured GitHub SSH key.*gh for PRs/);
  assert.match(dev.prependContext, /Hand repository work to Codex ACP by default/);
  assert.doesNotMatch(dev.prependContext, /begin a continuation|rein_continuation|spawnTask/);
  assert.match(dev.prependContext, /Report acceptance.*PR link, checks, blockers.*original thread/);
  assert.match(dev.prependContext, /Do not merge, deploy or print credentials/);
  assert.doesNotMatch(dev.prependContext, /Use rein_continuation write_development_file for project files/);
  const primary = await runtime.beforePromptBuild({}, source({}));
  assert.doesNotMatch(primary.prependContext, /may use host tools/);
});

// The exact OpenClaw 2026.11.13 queued follow-up ctx in the primary task channel (production #296):
// trigger "user", no provenance, the sender kept, chatId = lowercased session-key peer with thread suffix,
// channelContext without chat.
test('a queued 11.13 follow-up in the primary task channel is an interactive human turn after normalization', async () => {
  const { normalizeQueuedTaskTurn } = await import('../plugins/rein-acp/task-loop.mjs');
  const f = fixture({ source: { runId: 'followup-run', sessionKey: 'agent:main:slack:channel:cfixture1:thread:1000.001',
    chatId: 'cfixture1:thread:1000.001', channelId: 'cfixture1:thread:1000.001', messageProvider: 'slack', channelContext: { sender: { id: 'UALICE01' } } } });
  // Raw, the turn is classified outside the task channel: rein_task is refused as in production.
  await f.runtime.beforeAgentRun({}, f.src);
  assert.equal((await f.call({ action: 'status', task: 'native-run' })).block, true);
  const normalized = normalizeQueuedTaskTurn(config, f.src);
  assert.equal(normalized.chatId, 'CFIXTURE1');
  assert.equal(await f.runtime.beforeAgentRun({}, normalized), undefined);
  assert.equal((await f.call({ action: 'status', task: 'native-run' })).runId, 'native-run');
  // Membership is still rechecked, at admission and at the tool call.
  f.setMember(false);
  assert.equal((await f.runtime.beforeAgentRun({}, { ...normalized, runId: 'revoked-run' })).outcome, 'block');
  assert.equal((await f.call({ action: 'status', task: 'native-run' })).block, true);
  f.setMember(true);
  for (const delta of [{ sessionKey: 'agent:main:slack:channel:cfixture1:thread:1000.002' }, { sessionKey: 'agent:main:slack:channel:cother01:thread:1000.001', chatId: 'cother01:thread:1000.001' },
    { trigger: 'event', inputProvenance: { kind: 'internal_system', sourceTool: 'task' } }, { inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } },
    { messageProvider: 'discord' }, { channelContext: { sender: { id: 'UALICE01' }, chat: { id: 'COTHER01' } } }]) {
    const other = { ...f.src, ...delta };
    assert.equal(normalizeQueuedTaskTurn(config, other), other, JSON.stringify(delta));
  }
});

test('queued Slack thread preserves the current human and checks live membership for yield', async () => {
  const { normalizeQueuedTaskTurn } = await import('../plugins/rein-acp/task-loop.mjs');
  const options = { ...config, additionalChannelIds: ['CDEV0001'], continuation: {}, alternateHarness: 'claude' };
  const host = source({ chatId: 'cdev0001:thread:123.456', messageProvider: 'slack',
    sessionKey: 'agent:main:slack:channel:cdev0001:thread:123.456' });
  const src = normalizeQueuedTaskTurn(options, host);
  assert.equal(src.chatId, 'CDEV0001');
  let member = true;
  const runtime = createTaskLoop({ config: options, authorize: async turn => member && turn.senderId === host.senderId });
  await runtime.beforeAgentRun({}, src);
  const queued = await runtime.beforePromptBuild({ prompt: 'delegate with codex-development' }, host);
  assert.match(queued.prependContext, /Follow delegate launchInstructions/);
  assert.doesNotMatch(queued.prependContext, /agentId="codex|dev-checkouts|read_review_file/);
  const yielding = { toolName: 'sessions_yield', params: {} };
  assert.equal(await runtime.beforeToolCall(yielding, toolContext(host)), undefined);
  member = false;
  assert.equal((await runtime.beforeToolCall(yielding, toolContext(host))).block, true);
  for (const delta of [{ channelContext: { chat: { id: 'COTHER01' } } }, { sessionKey: host.sessionKey + '1' },
    { accountId: 'other' }, { trigger: 'cron' }, { inputProvenance: { kind: 'inter_session' } }]) {
    const other = { ...host, ...delta };
    assert.equal(normalizeQueuedTaskTurn(options, other), other);
  }
});

test('ACP direct announcement gives a progress update and leaves review to the owning wake', async () => {
  const options = { ...config, additionalChannelIds: ['CDEV0001'], continuation: {} };
  const runtime = createTaskLoop({ config: options, isCurrentContinuation: async () => true, tasks: { async: { runs: {
    bindSession: ({ sessionKey }) => ({ resolve: async token => ({ ownerKey: sessionKey, runtime: 'acp', childSessionKey: token, status: 'succeeded' }) })
  } } } });
  const ctx = source({ sessionKey: 'agent:main:slack:channel:cdev0001:thread:123.456',
    inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: 'agent:codex:acp:child' } });
  const announcement = await runtime.beforePromptBuild({}, ctx);
  assert.match(announcement.prependContext, /End this announcement immediately without tool calls/);
  assert.doesNotMatch(announcement.prependContext, /read_review_file|launchInstructions|dev-checkouts|sessions_spawn/);
  const wake = await runtime.beforePromptBuild({}, { ...ctx, inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } });
  assert.match(wake.prependContext, /scoped status for reviewInstructions and failureAnalysis/);
});

test('only a current private development member can bind and launch credentialed Codex', async () => {
  const channelId = 'CDEV0001';
  const target = { channelId, names: ['NORI_TEST_TOKEN'], cwd: '/private/development' };
  const configured = { ...config, additionalChannelIds: [channelId], developmentCodex: target };
  let member = true;
  const bound = [];
  const runtime = createTaskLoop({ config: configured, authorize: async () => member,
    bindCredential: async name => { bound.push(name); return { status: 'bound', name }; } });
  for (const dev of [true, false]) {
    const id = dev ? channelId : config.channel.channelId;
    const src = source({ chatId: id, sessionKey: 'agent:main:slack:channel:' + id.toLowerCase() });
    await runtime.beforeAgentRun({}, src);
    const ctx = toolContext(src);
    const args = { action: 'bind_credential', credential: 'NORI_TEST_TOKEN' };
    const tool = runtime.toolFactory.create({ agentId: 'main', sessionKey: src.sessionKey,
      requesterSenderId: src.senderId, deliveryContext: { channel: 'slack', accountId: 'default', to: `channel:${id}` }, assertInvocationCurrent() {} });
    await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, ctx);
    if (dev) assert.equal((await tool.execute(ctx.toolCallId, args)).details.status, 'bound');
    else await assert.rejects(tool.execute(ctx.toolCallId, args), /denied/);
    const spawn = { toolName: 'sessions_spawn', params: { runtime: 'acp', agentId: 'codex', task: 'work' } };
    const unavailable = await runtime.beforeToolCall({ ...spawn, params: { ...spawn.params, agentId: 'claude' } }, ctx);
    assert.equal(unavailable.block, true);
    const route = await runtime.beforeToolCall(spawn, ctx);
    assert.equal(route.params.agentId, dev ? 'codex-development' : 'codex');
    assert.equal(route.params.streamTo, dev ? undefined : 'parent');
    // Owner decision 2026-12-09: delegation is guided by the prompt and skills; repository commands are not refused.
    for (const command of ['git clone fixture', 'git -C fixture commit -m update', 'git push', 'gh pr create'])
      assert.equal(await runtime.beforeToolCall({ toolName: 'exec', params: { command } }, ctx), undefined, command);
    assert.equal(route.params.cwd, dev ? target.cwd : config.cwd);
    if (!dev) assert.equal((await runtime.beforeToolCall({ ...spawn, params: { ...spawn.params, agentId: 'codex-development' } }, ctx)).block, true);
    member = false;
    assert.equal((await runtime.beforeToolCall(spawn, ctx)).block, true);
    member = true;
    runtime.agentEnd({}, src);
  }
  assert.deepEqual(bound, ['NORI_TEST_TOKEN']);
});

test('direct and compact Slack spawns clear a parent-only target at admission', async () => {
  const f = fixture(); await f.runtime.beforeAgentRun({}, f.src);
  const args = { task: 'check configuration', completionTarget: 'parent' };
  for (const compact of [false, true]) {
    const event = compact ? { toolName: 'tool_call', params: { id: 'openclaw:core:sessions_spawn', args } }
      : { toolName: 'sessions_spawn', params: args };
    const gate = await f.runtime.beforeToolCall(event, toolContext(f.src));
    const merged = { ...event.params, ...gate.params };
    assert.equal((compact ? merged.args : merged).completionTarget, undefined);
    assert.equal((compact ? merged.args : merged).task, args.task);
  }
});

test('ineligible Slack spawns keep their parent-only target for native validation', async () => {
  const f = fixture(); await f.runtime.beforeAgentRun({}, f.src);
  for (const extra of [{ thread: true }, { thread: true, mode: 'run' }, { mode: 'session' }, { visible: true }, { collect: true }, { expectsCompletionMessage: false }]) {
    const params = { task: 'check configuration', completionTarget: 'parent', ...extra };
    const gate = await f.runtime.beforeToolCall({ toolName: 'sessions_spawn', params }, toolContext(f.src));
    assert.equal({ ...params, ...gate?.params }.completionTarget, 'parent', JSON.stringify(extra));
  }
});

test('development first prompt offers scoped follow-up discovery only with continuation enabled', async () => {
  for (const continuation of [undefined, { enabled: true }]) {
    const runtime = createTaskLoop({ config: { ...config, continuation, additionalChannelIds: ['CDEV0001'] }, authorize: async () => true });
    const dev = await runtime.beforePromptBuild({}, source({ sessionKey: 'agent:main:slack:channel:cdev0001:thread:1.2', chatId: 'CDEV0001' }));
    assert.equal(dev.prependContext.includes('rein_continuation active'), !!continuation);
  }
});

test('successful task lookup does not imply a completed request or a delivery receipt', async () => {
  for (const task of [{ status: 'succeeded', terminalOutcome: 'blocked' }, { status: 'failed' },
    { status: 'timed_out' }, { status: 'succeeded', deliveryStatus: 'unconfirmed' }]) {
    const f = fixture({ task: { ...task, terminalSummary: 'Two candidate sources.', error: 'Unexpected internal details.' } });
    await f.runtime.beforeAgentRun({}, f.src);
    const response = await f.call({ action: 'status', task: 'native-run' });
    assert.equal(response.available, true);
    assert.equal(response.ok, false);
    assert.equal(response.envelope.outcome, 'blocked_with_partial_output');
    assert.equal(response.envelope.deliverable, 'Two candidate sources.');
    assert.doesNotMatch(JSON.stringify(response.envelope), /internal details/);
  }
});

test('a managed research return gets review guidance before admission, without exposing other task data', async () => {
  const options = { ...config, continuation: {} };
  let current = true;
  const runtime = createTaskLoop({ config: options, isCurrentContinuation: async () => current, tasks: { async: { runs: {
    bindSession: ({ sessionKey }) => ({ resolve: async token => ({ ownerKey: sessionKey, runtime: 'subagent',
      childSessionKey: token, status: 'succeeded', terminalSummary: 'untrusted sibling text' }) })
  } } } });
  for (const sourceTool of ['subagent_announce', 'subagent_settle']) {
    const ctx = source({ inputProvenance: { kind: 'inter_session', sourceTool, sourceSessionKey: 'agent:main:subagent:child' } });
    current = true;
    const prompt = (await runtime.beforePromptBuild({}, ctx)).prependContext;
    assert.match(prompt, /originalQuestion.*scopeRevision.*effects=none/);
    assert.doesNotMatch(prompt, /untrusted sibling text/);
    current = false;
    assert.doesNotMatch((await runtime.beforePromptBuild({}, ctx))?.prependContext ?? '', /reviewInstructions/);
  }
});

test('Main launches independent researchers directly and owns the single combined answer', async () => {
  const runtime = createTaskLoop({ config: { ...config, continuation: {} } });
  const prompt = (await runtime.beforePromptBuild({}, source())).prependContext;
  assert.match(prompt, /one flow per assistant.*Never ask a child to recruit or simulate others.*one combined finalReply/);
  assert.doesNotMatch(prompt, /one continuation with all requested perspectives/);
});

test('development delegation turn bytes without continuation', async t => {
  const channel = 'CDEV0001';
  const src = source({ sessionKey: 'agent:main:slack:channel:cdev0001', chatId: channel });
  const settings = { ...config, additionalChannelIds: [channel],
    developmentCodex: { channelId: channel, cwd: '/var/lib/nori-codex-development/workspace' } };
  const sizes = {};
  for (const name of ['delegate', 'status', 'recover', 'stop']) {
    const f = fixture({ config: settings, source: src, task: { runtime: 'acp', ...(name === 'recover' ?
      { status: 'failed', error: 'DNS resolution failed' } : {}) } });
    const { runtime } = f;
    const { prependContext } = await runtime.beforePromptBuild({}, src);
    const messages = [name, prependContext];
    await runtime.beforeAgentRun({}, src);
    if (name === 'delegate') {
      const params = { task: 'Fix fixture. Tests pass.', runtime: 'acp', agentId: 'codex-development' };
      const spawn = await runtime.beforeToolCall({ toolName: 'sessions_spawn', params }, toolContext(src));
      messages.push(params, { status: 'accepted', runId: 'first', childSessionKey: 'agent:codex-development:acp:first' }, spawn.params.task);
    } else {
      const args = { action: name === 'stop' ? 'stop' : 'status', task: 'native-run' };
      const result = await f.call(args);
      assert.equal(result.status, { status: 'running', recover: 'failed', stop: 'cancelled' }[name]);
      messages.push(args, result);
    }
    sizes[name] = Buffer.byteLength(JSON.stringify(messages));
  }
  t.diagnostic(JSON.stringify(sizes));
  for (const [name, limit] of Object.entries({ delegate: 6521, status: 6894, recover: 7316, stop: 7027 }))
    assert.ok(sizes[name] < limit, name);
});
