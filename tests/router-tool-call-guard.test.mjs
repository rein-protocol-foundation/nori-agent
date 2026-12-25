import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRouter } from '../plugins/rein-router/runtime.mjs';
import { validateRouterConfig, buildOpenClawFragment } from '../plugins/rein-router/policy.mjs';
import { mergeRouterFragment } from '../plugins/rein-router/catalog-sync.mjs';
import { createToolCallIdAliases, aliasAssistantMessage, restoreToolCallIdsInPayload,
  TOOL_CALL_ID_PASSTHROUGH_MAX } from '../plugins/rein-router/tool-call-ids.mjs';
import { LIMIT_FIELDS, LIMIT_RANGES, RUN_BUDGET_DEFAULTS, RUN_BUDGET_OFF, isToolFrameworkError, sessionOverrideFor, validateRunBudget } from '../plugins/rein-router/run-budget.mjs';

// OpenClaw caps nested tool activity correlation ids (parentToolCallId) at 1,024 chars.
const OPENCLAW_CORRELATION_ID_MAX = 1024;
const KEY = 'sk-magpie-key-synthetic-local-probe-00000000';
// Shape Magpie gives a Gemini call: <id>__ts<n>__<thought signature, base64url>.
const signedId = (chars, seed = 'a') => {
  const signature = seed.repeat(chars);
  return `call_${seed}${seed}${seed}__ts${signature.length}__${signature}`;
};
const route = id => ({ id, effort: 'medium', provider: 'Synthetic provider', gatewayModel: `fixture/${id}`,
  billingSource: 'Synthetic included allowance', billingMode: 'subscription', billingVerified: true,
  purpose: 'Synthetic', contextWindow: 1_000_000, maxTokens: 1024 });
const config = extra => ({ enabled: true, gateway: { baseUrl: 'http://127.0.0.1:3425/v1', apiKeyEnvVar: 'REIN_TEST_GATEWAY_KEY' },
  routes: [route('general')], defaultRoute: 'general', fallbackRoutes: [], ...extra });
const ctx = extra => ({ runId: 'r1', agentId: 'main', sessionKey: 'agent:main:slack:alice', sessionId: 's1',
  modelProviderId: 'rein-magpie', modelId: 'general', channel: 'slack', accountId: 'default', senderId: 'alice', ...extra });
const model = { provider: 'rein-magpie', id: 'general', api: 'openai-completions', baseUrl: 'http://127.0.0.1:3425/v1' };
const makeRouter = (c = config(), observed = []) => createRouter({ config: c, decisions: { evaluate: async () => assert.fail('no Jev') },
  environment: { REIN_TEST_GATEWAY_KEY: KEY }, observe: entry => observed.push(entry) });
const assistant = (content, usage = { input: 1000, output: 10, cacheRead: 0, cacheWrite: 0 }) =>
  ({ role: 'assistant', content, usage, stopReason: content.some(block => block.type === 'toolCall') ? 'toolUse' : 'stop' });
const streamOf = (events, final) => ({ async *[Symbol.asyncIterator]() { yield* events; }, result: async () => final });
const drain = async stream => { const events = []; for await (const event of stream) events.push(event); return { events, final: await stream.result() }; };

test('long Magpie tool-call ids get short deterministic aliases and come back intact', () => {
  const aliases = createToolCallIdAliases();
  const short = 'call_abc123';
  assert.equal(aliases.alias(short), short);
  for (const length of [3230, 6076, 8238]) {
    const original = signedId(length, String(length).at(-1));
    const alias = aliases.alias(original);
    assert.match(alias, /^callr[0-9a-f]{32}$/);
    assert.ok(alias.length <= 40 && /^[A-Za-z0-9]+$/.test(alias), 'survives OpenClaw strict replay sanitizing (alphanumeric, <= 40)');
    assert.ok(alias.length <= OPENCLAW_CORRELATION_ID_MAX);
    assert.equal(aliases.alias(original), alias, 'deterministic across stream events');
    assert.equal(aliases.restore(alias), original);
  }
  assert.equal(aliases.restore('callr' + '0'.repeat(32)), 'callr' + '0'.repeat(32), 'unknown alias passes through');
  assert.equal(aliases.restore(short), short);
  assert.equal(aliases.alias('x'.repeat(TOOL_CALL_ID_PASSTHROUGH_MAX)), 'x'.repeat(TOOL_CALL_ID_PASSTHROUGH_MAX));
});

test('alias memory stays bounded by entries and characters', () => {
  const aliases = createToolCallIdAliases({ maxEntries: 3, maxChars: 10_000 });
  const ids = [1, 2, 3, 4].map(n => signedId(1000, String(n)));
  const made = ids.map(id => aliases.alias(id));
  assert.equal(aliases.size, 3);
  assert.equal(aliases.restore(made[0]), made[0], 'oldest alias evicted');
  assert.equal(aliases.restore(made[3]), ids[3]);
  const big = createToolCallIdAliases({ maxEntries: 100, maxChars: 5000 });
  const kept = [1, 2, 3].map(n => big.alias(signedId(2000, String(n))));
  assert.equal(big.size, 2);
  assert.equal(big.restore(kept[0]), kept[0]);
});

test('message aliasing is copy-on-write and leaves other blocks untouched', () => {
  const aliases = createToolCallIdAliases();
  const plain = assistant([{ type: 'text', text: 'hi' }, { type: 'toolCall', id: 'call_1', name: 'exec', arguments: {} }]);
  assert.equal(aliasAssistantMessage(plain, aliases), plain);
  const long = signedId(4000);
  const text = { type: 'text', text: 'checking' };
  const message = assistant([text, { type: 'toolCall', id: long, name: 'tool_call', arguments: { id: 'rein_continuation' } }]);
  const next = aliasAssistantMessage(message, aliases);
  assert.notEqual(next, message);
  assert.equal(message.content[1].id, long, 'source message is not mutated');
  assert.equal(next.content[0], text);
  assert.equal(next.content[1].name, 'tool_call');
  assert.equal(next.content[1].id, aliases.alias(long));
});

test('router gives OpenClaw short ids and Magpie the signed originals (#292)', async () => {
  const r = makeRouter();
  const long = signedId(8238);
  const call = { type: 'toolCall', id: long, name: 'tool_call', arguments: { id: 'rein_continuation', args: { action: 'status' } } };
  const first = assistant([call]);
  const partial = assistant([{ ...call, arguments: {} }]);
  const requests = [];
  const wrapped = r.wrapStreamFn({ agentId: 'main', streamFn: async (_model, context, options) => {
    requests.push(await options.onPayload(structuredClone(context.payload), _model));
    return requests.length === 1
      ? streamOf([{ type: 'start', partial }, { type: 'toolcall_start', contentIndex: 0, partial },
          { type: 'toolcall_end', contentIndex: 0, toolCall: call, partial: first }, { type: 'done', reason: 'toolUse', message: first }], first)
      : streamOf([{ type: 'done', reason: 'stop', message: assistant([{ type: 'text', text: 'ok' }]) }], assistant([{ type: 'text', text: 'ok' }]));
  } });
  const { events, final } = await drain(await wrapped(model, { payload: { messages: [{ role: 'user', content: 'status?' }] } },
    { apiKey: KEY, sessionId: 's1' }));
  const ids = [...events.flatMap(event => [event.partial, event.message].filter(Boolean).flatMap(message =>
    message.content.filter(block => block.type === 'toolCall').map(block => block.id))),
    ...events.filter(event => event.toolCall).map(event => event.toolCall.id),
    ...final.content.filter(block => block.type === 'toolCall').map(block => block.id)];
  assert.ok(ids.length >= 4);
  const alias = ids[0];
  for (const id of ids) {
    assert.equal(id, alias, 'every event and the final message share one alias');
    assert.ok(id.length <= OPENCLAW_CORRELATION_ID_MAX, 'fits parentToolCallId');
  }
  assert.ok(!JSON.stringify(final).includes('__ts'), 'the transcript never stores the signature-bearing id');

  // The next request replays the alias; Magpie must receive the signed id it issued.
  const history = { payload: { messages: [
    { role: 'user', content: 'status?' },
    { role: 'assistant', content: null, tool_calls: [{ id: alias, type: 'function', function: { name: 'tool_call', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: alias, content: '{"status":"idle"}' },
    { role: 'tool', tool_call_id: 'call_short', content: 'unrelated' },
  ] } };
  await drain(await wrapped(model, history, { apiKey: KEY, sessionId: 's1' }));
  const sent = requests[1].messages;
  assert.equal(sent[1].tool_calls[0].id, long);
  assert.equal(sent[2].tool_call_id, long);
  assert.equal(sent[3].tool_call_id, 'call_short');
  assert.equal(history.payload.messages[1].tool_calls[0].id, alias, 'caller history is not rewritten');
});

test('payload restore ignores malformed entries', () => {
  const aliases = createToolCallIdAliases();
  const payload = { messages: [null, 'x', { role: 'tool' }, { tool_calls: [null, { id: 7 }] }] };
  assert.equal(restoreToolCallIdsInPayload(payload, aliases), payload);
  assert.equal(restoreToolCallIdsInPayload(undefined, aliases), undefined);
});

test('run budget config: defaults, per-agent overrides and strict validation', () => {
  assert.deepEqual(validateRouterConfig(config()).runBudget, { ...RUN_BUDGET_DEFAULTS, agents: {} });
  const custom = validateRunBudget({ maxToolCalls: 40, agents: { 'nori-development': { maxToolCalls: 200, maxPromptTokens: 8_000_000 } } });
  assert.equal(custom.maxToolCalls, 40);
  assert.deepEqual(custom.agents['nori-development'], { maxToolCalls: 200, maxPromptTokens: 8_000_000 });
  assert.equal(validateRunBudget({ enabled: false }).enabled, false);
  for (const bad of [{ maxToolCalls: null }, { maxPromptTokens: 5 }, { finalModelCalls: 9 }, { unknown: 1 },
    { agents: { 'Bad Agent': {} } }, { agents: { main: { enabled: false } } }, { enabled: 'yes' }, []])
    assert.throws(() => validateRunBudget(bad), /router_config_invalid/);
  assert.throws(() => validateRouterConfig(config({ runBudget: { maxToolCalls: -1 } })), /runBudget/);
});

test('tool-framework errors are schema rejections, not ordinary tool failures', () => {
  const incident = '[{"code":"too_big","maximum":1024,"path":["details","parentToolCallId"],"message":"Too big: expected string to have <=1024 characters"}]';
  assert.equal(isToolFrameworkError({ toolName: 'tool_call', error: incident }), true);
  assert.equal(isToolFrameworkError({ toolName: 'exec', error: 'grep: no such file' }), false);
  assert.equal(isToolFrameworkError({ toolName: 'tool_call', error: 'rein_task: permission denied' }), false);
  assert.equal(isToolFrameworkError({ toolName: 'tool_call' }), false);
});

// Drive the router hooks the way OpenClaw does for one run: model call -> tool calls -> model call ...
function harness(c = config(), runId = 'r1', extra = {}) {
  const observed = [];
  const r = makeRouter(c, observed);
  assert.equal(r.beforeAgentRun({}, ctx({ runId, ...extra })).outcome, 'pass');
  let modelCalls = 0;
  const wrapped = r.wrapStreamFn({ agentId: 'main', streamFn: async () => {
    modelCalls++;
    const message = assistant([{ type: 'toolCall', id: `call_${modelCalls}`, name: 'exec', arguments: { command: `grep -r x ${modelCalls}` } }],
      { input: 20_000 + modelCalls * 3000, output: 200, cacheRead: 0, cacheWrite: 0 });
    return streamOf([{ type: 'done', reason: 'toolUse', message }], message);
  } });
  const callModel = async () => drain(await wrapped(model, { payload: { messages: [] } }, { apiKey: KEY, sessionId: 's1' }));
  const callTool = async (toolName = 'exec', error) => {
    const blocked = await r.beforeToolCall({ toolName, params: {} }, ctx({ runId, ...extra }));
    if (!blocked) r.afterToolCall({ toolName, params: {}, runId, ...(error ? { error } : {}) }, ctx({ runId, ...extra }));
    return blocked;
  };
  return { r, observed, callModel, callTool, modelCalls: () => modelCalls };
}

test('synthetic #292 loop: after a schema error the run stops instead of exec-debugging', async () => {
  const h = harness();
  const incident = '[{"code":"too_big","maximum":1024,"path":["details","parentToolCallId"],"message":"Too big: expected string to have <=1024 characters"}]';
  await h.callModel();
  assert.equal(await h.callTool('tool_call', incident), undefined);
  let allowed = 0, blocked, replies = [];
  // The model keeps choosing exec, as on 2026-11-30 (58 exec calls).
  for (let step = 0; step < 58; step++) {
    const { final } = await h.callModel();
    replies.push(final);
    if (final.stopReason === 'stop') break;
    blocked = await h.callTool('exec');
    if (!blocked) allowed++;
  }
  assert.equal(allowed, RUN_BUDGET_DEFAULTS.toolCallsAfterToolFrameworkError);
  assert.match(blocked.blockReason, /Nori run guard/);
  assert.match(blocked.blockReason, /Do not investigate the host/);
  const last = replies.at(-1);
  assert.equal(last.stopReason, 'stop');
  assert.match(last.content[0].text, /stopped working on this request/);
  assert.equal(last.usage.input, 0, 'the stop reply costs no model call');
  // 1 initial call + 6 admitted exec rounds + the blocked round + 1 final call, then the local stop.
  assert.equal(h.modelCalls(), 1 + allowed + 1 + RUN_BUDGET_DEFAULTS.finalModelCalls);
  assert.ok(h.observed.some(entry => entry.event === 'tool-framework-error'));
  assert.ok(h.observed.some(entry => entry.event === 'stopped' && entry.reason === 'tool-framework-error'));
  assert.ok(!JSON.stringify(h.observed).includes('grep'), 'observations carry counts, not tool arguments');
  // Stays stopped: no more provider calls for this run.
  await h.callModel();
  assert.equal(h.modelCalls(), 1 + allowed + 1 + RUN_BUDGET_DEFAULTS.finalModelCalls);
});

test('tool-call cap blocks distinct calls that native loop detection would allow', async () => {
  const h = harness(config({ runBudget: { maxToolCalls: 5, finalModelCalls: 1 } }));
  let allowed = 0;
  for (let step = 0; step < 20; step++) {
    const { final } = await h.callModel();
    if (final.stopReason === 'stop') break;
    if (!await h.callTool('exec')) allowed++;
  }
  assert.equal(allowed, 5);
  assert.equal(h.modelCalls(), 7);
});

test('consecutive exec/read streak stops host self-inspection; other tools reset it; 0 disables per agent', async () => {
  const run = async (budget, pattern) => {
    const h = harness(config({ runBudget: { maxToolCalls: 1000, finalModelCalls: 1, ...budget } }));
    let allowed = 0;
    for (const name of pattern) { await h.callModel(); if (!await h.callTool(name)) allowed++; }
    return { allowed, observed: h.observed };
  };
  const streak = await run({ maxConsecutiveExecRead: 4 }, ['exec', 'read', 'process', 'exec', 'exec', 'read']);
  assert.equal(streak.allowed, 4, 'the fifth consecutive exec/read is blocked');
  assert.ok(streak.observed.some(o => o.event === 'exhausted' && o.reason === 'exec-read-streak'));
  const reset = await run({ maxConsecutiveExecRead: 4 }, ['exec', 'exec', 'exec', 'web_fetch', 'exec', 'exec', 'exec']);
  assert.equal(reset.allowed, 7, 'a non-exec tool resets the streak');
  const disabled = await run({ maxConsecutiveExecRead: 0 }, Array(30).fill('exec'));
  assert.equal(disabled.allowed, 30);
  assert.equal(validateRunBudget({ agents: { 'nori-development': { maxConsecutiveExecRead: 0 } } }).agents['nori-development'].maxConsecutiveExecRead, 0);
  assert.throws(() => validateRunBudget({ maxConsecutiveExecRead: -1 }), /router_config_invalid/);
  assert.equal(RUN_BUDGET_DEFAULTS.maxConsecutiveExecRead, 20);
});

test('exec/read streak: ls counts, process poll/log is neutral, dispatched targets count by name', async () => {
  const h = harness(config({ runBudget: { maxToolCalls: 1000, finalModelCalls: 1, maxConsecutiveExecRead: 3 } }));
  const call = (toolName, params = {}, toolCallId) => h.r.beforeToolCall({ toolName, params, toolCallId }, ctx())
    .then(blocked => { if (!blocked) h.r.afterToolCall({ toolName, params, runId: 'r1', toolCallId }, ctx()); return blocked; });
  // A long build: one exec, then 40 polls and log reads of it, then one more inspection step.
  assert.equal(await call('exec'), undefined);
  for (let n = 0; n < 40; n++) assert.equal(await call('process', { action: n % 2 ? 'log' : 'poll', sessionId: 'p1' }), undefined);
  assert.equal(await call('read'), undefined, 'process waits do not extend the streak');
  // ls neither resets the streak nor escapes it.
  assert.equal(await call('ls'), undefined);
  assert.ok(await call('exec'), 'the fourth consecutive inspection step (exec, read, ls, exec) is blocked');

  // Through the 2026.11 dispatcher: the envelope is neutral, each nested target counts by name.
  const d = harness(config({ runBudget: { maxToolCalls: 1000, finalModelCalls: 1, maxConsecutiveExecRead: 3 } }));
  const dispatched = async (target, n, params = {}) => {
    assert.equal(await d.r.beforeToolCall({ toolName: 'dispatch_action', params: {}, toolCallId: `call_${n}` }, ctx()), undefined);
    const blocked = await d.r.beforeToolCall({ toolName: target, params, toolCallId: `tool_call:call_${n}:${target}:${n}` }, ctx());
    d.r.afterToolCall({ toolName: 'dispatch_action', params: {}, runId: 'r1', toolCallId: `call_${n}` }, ctx());
    return blocked;
  };
  assert.equal(await dispatched('exec', 1), undefined);
  assert.equal(await dispatched('process', 2, { action: 'poll' }), undefined);
  assert.equal(await dispatched('read', 3), undefined);
  assert.equal(await dispatched('exec', 4), undefined);
  assert.ok(await dispatched('read', 5), 'the fourth dispatched inspection step is blocked');
  // A non-inspection target resets it; process kill is not a wait and counts.
  const e = harness(config({ runBudget: { maxToolCalls: 1000, finalModelCalls: 1, maxConsecutiveExecRead: 2 } }));
  const ecall = (toolName, params = {}) => e.r.beforeToolCall({ toolName, params }, ctx());
  assert.equal(await ecall('exec'), undefined);
  assert.equal(await ecall('web_fetch'), undefined);
  assert.equal(await ecall('exec'), undefined);
  assert.equal(await ecall('process', { action: 'kill', sessionId: 'p1' }), undefined);
  assert.ok(await ecall('exec'));
});

test('prompt-token cap stops a run whose context keeps growing', async () => {
  const h = harness(config({ runBudget: { maxPromptTokens: 100_000, maxToolCalls: 1000 } }));
  for (let step = 0; step < 50; step++) {
    const { final } = await h.callModel();
    if (final.stopReason === 'stop') break;
    await h.callTool('exec');
  }
  // 23k + 26k + 29k + 32k = 110k >= 100k after 4 calls, then one final call.
  assert.equal(h.modelCalls(), 5);
  assert.ok(h.observed.some(entry => entry.event === 'stopped' && entry.reason === 'prompt-tokens'));
});

test('limits are per run and per agent; disabled budget and auxiliary completions are never stopped', async () => {
  const a = harness(config({ runBudget: { maxToolCalls: 2, agents: { main: { maxToolCalls: 4 } } } }));
  let allowed = 0;
  for (let step = 0; step < 10; step++) { await a.callModel(); if (!await a.callTool()) allowed++; }
  assert.equal(allowed, 4, 'agent override wins');
  // A new run in the same session starts with fresh counters.
  assert.equal(a.r.beforeAgentRun({}, ctx({ runId: 'r2' })).outcome, 'pass');
  assert.equal(await a.r.beforeToolCall({ toolName: 'exec', params: {} }, ctx({ runId: 'r2' })), undefined);

  const off = harness(config({ runBudget: { enabled: false, maxToolCalls: 1 } }));
  for (let step = 0; step < 5; step++) { await off.callModel(); assert.equal(await off.callTool(), undefined); }
  assert.equal(off.modelCalls(), 5);

  const aux = harness(config({ runBudget: { maxToolCalls: 1, finalModelCalls: 0 } }));
  await aux.callModel(); await aux.callTool(); await aux.callTool();
  let auxCalls = 0;
  const simple = aux.r.wrapStreamFn({ agentId: 'main', simpleCompletion: true, streamFn: async () => {
    auxCalls++; return streamOf([], assistant([{ type: 'text', text: 'summary' }]));
  } });
  await drain(await simple(model, { payload: { messages: [] } }, { apiKey: KEY, sessionId: 's1' }));
  assert.equal(auxCalls, 1, 'compaction and other auxiliary completions still run');
});

test('session-key prefix overrides: exact or followed by ":", longest match, never a look-alike', () => {
  const DEV = 'agent:main:slack:channel:c0cd97xd6ca';
  const c = validateRunBudget({ maxToolCalls: 30, sessions: { [DEV]: { maxToolCalls: 80 }, [`${DEV}:thread:1.1`]: { maxToolCalls: 5 },
    'Agent:Main:Slack:Channel:CUPPER001': { maxToolCalls: 7 } } });
  assert.equal(sessionOverrideFor(c.sessions, DEV).maxToolCalls, 80, 'exact key');
  assert.equal(sessionOverrideFor(c.sessions, `${DEV}:thread:1796150463.556519`).maxToolCalls, 80, 'prefix followed by ":"');
  assert.equal(sessionOverrideFor(c.sessions, `${DEV}:thread:1.1`).maxToolCalls, 5, 'the longest matching prefix wins');
  assert.equal(sessionOverrideFor(c.sessions, 'AGENT:MAIN:SLACK:CHANNEL:C0CD97XD6CA').maxToolCalls, 80, 'case-insensitive');
  assert.equal(sessionOverrideFor(c.sessions, 'agent:main:slack:channel:cupper001').maxToolCalls, 7, 'configured keys are normalized to lower case');
  for (const other of [`${DEV}x`, `${DEV}X:thread:1`, `${DEV}_2`, 'agent:main:slack:channel:c0cd97xd6c', 'agent:main:subagent:abc', 'agent:main:slack:channel:c0c4l0yn814', '', undefined])
    assert.equal(sessionOverrideFor(c.sessions, other), undefined, String(other));
  assert.equal(validateRunBudget({}).sessions, undefined, 'omitted stays omitted');
  for (const bad of [{ sessions: [] }, { sessions: { 'main:slack': {} } }, { sessions: { 'agent:main': {} } }, { sessions: { [`${DEV}:`]: {} } },
    { sessions: { 'agent:main:slack channel': {} } }, { sessions: { [` ${DEV}`]: {} } }, { sessions: { [DEV]: { maxToolCalls: null } } },
    { sessions: { [DEV]: { agents: {} } } }, { sessions: { [DEV]: {}, [DEV.toUpperCase()]: {} } },
    { sessions: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`agent:main:x:${i}`, {}])) }])
    assert.throws(() => validateRunBudget(bad), /router_config_invalid: runBudget\.sessions/, JSON.stringify(bad).slice(0, 80));
});

test('precedence is session override > agent override > defaults, per field', async () => {
  const DEV = 'agent:main:slack:channel:c0cd97xd6ca';
  const runBudget = { maxToolCalls: 3, maxConsecutiveExecRead: 2, agents: { main: { maxToolCalls: 4, maxConsecutiveExecRead: 3 } },
    sessions: { [DEV]: { maxToolCalls: 8 } } };
  const allowedIn = async sessionKey => {
    const h = harness(config({ runBudget: { ...runBudget, finalModelCalls: 1 } }), 'r1', sessionKey ? { sessionKey } : {});
    let allowed = 0;
    for (const name of Array(12).fill(0).map((_, i) => i % 2 ? 'web_fetch' : 'exec')) { await h.callModel(); if (!await h.callTool(name)) allowed++; }
    return allowed;
  };
  assert.equal(await allowedIn(`${DEV}:thread:1.1`), 8, 'the session override raises maxToolCalls for the development channel thread');
  assert.equal(await allowedIn(DEV), 8, 'and for its channel session');
  assert.equal(await allowedIn('agent:main:slack:channel:c0c4l0yn814'), 4, 'other channels keep the agent override');
  assert.equal(await allowedIn(`${DEV}x`), 4, 'a look-alike channel id does not match');
  assert.equal(await allowedIn('agent:main:subagent:abc'), 4, 'a subagent child does not inherit the parent channel override');
  // Fields the session override leaves out come from the agent override: the streak limit stays 3 there.
  const h = harness(config({ runBudget: { ...runBudget, maxToolCalls: 100, sessions: { [DEV]: { maxToolCalls: 100 } } } }), 'r1', { sessionKey: DEV });
  let allowed = 0;
  for (let step = 0; step < 6; step++) { await h.callModel(); if (!await h.callTool('exec')) allowed++; }
  assert.equal(allowed, 3, 'maxConsecutiveExecRead falls back to the agent override');
  // Only the longest matching prefix applies; its missing fields never come from a shorter prefix.
  const nested = validateRunBudget({ sessions: { [DEV]: { maxToolCalls: 80 }, [`${DEV}:thread:1.1`]: {} } });
  assert.deepEqual(sessionOverrideFor(nested.sessions, `${DEV}:thread:1.1`), {}, 'an empty thread entry hides the channel entry');
});

test('0 is the one off value for the three count limits, at every layer; null and a zero token cap are invalid', () => {
  assert.equal(RUN_BUDGET_OFF, 0);
  const COUNTS = ['maxToolCalls', 'toolCallsAfterToolFrameworkError', 'maxConsecutiveExecRead'];
  const off = Object.fromEntries(COUNTS.map(field => [field, 0]));
  const DEV = 'agent:main:slack:channel:c0cd97xd6ca';
  const v = validateRunBudget({ ...off, agents: { main: off }, sessions: { [DEV]: { ...off, maxPromptTokens: 20_000_000 } } });
  for (const field of COUNTS) assert.deepEqual([v[field], v.agents.main[field], v.sessions[DEV][field]], [0, 0, 0], field);
  const layers = value => [{ [value[0]]: value[1] }, { agents: { main: { [value[0]]: value[1] } } }, { sessions: { [DEV]: { [value[0]]: value[1] } } }];
  for (const field of [...COUNTS, 'maxPromptTokens'])
    for (const bad of [...layers([field, null]), ...layers([field, -1]), ...layers([field, 0.5])])
      assert.throws(() => validateRunBudget(bad), /router_config_invalid/, `${field} ${JSON.stringify(bad)}`);
  for (const bad of layers(['maxPromptTokens', 0])) assert.throws(() => validateRunBudget(bad), /router_config_invalid/, 'the token cap has no off value');
});

test('count limits set to 0 never trip at the defaults, agent or session layer; the token cap and the final call still apply', async () => {
  const DEV = 'agent:main:slack:channel:c0cd97xd6ca';
  const off = { maxToolCalls: 0, toolCallsAfterToolFrameworkError: 0, maxConsecutiveExecRead: 0 };
  const strict = { maxToolCalls: 3, toolCallsAfterToolFrameworkError: 1, maxConsecutiveExecRead: 2 };
  const incident = '[{"code":"too_big","maximum":1024,"path":["details","parentToolCallId"],"message":"Too big: expected string to have <=1024 characters"}]';
  const cases = {
    defaults: { runBudget: { ...off, maxPromptTokens: 20_000_000 } },
    agent: { runBudget: { ...strict, maxPromptTokens: 20_000_000, agents: { main: off } } },
    // The planned live shape: main keeps its strict budget, the development channel only a token cap.
    session: { runBudget: { ...strict, maxPromptTokens: 1_500_000, agents: { main: strict }, sessions: { [DEV]: { ...off, maxPromptTokens: 20_000_000 } } } },
  };
  for (const [layer, overrides] of Object.entries(cases)) {
    const h = harness(config(overrides), 'r1', { sessionKey: `${DEV}:thread:1.1` });
    await h.callModel();
    assert.equal(await h.callTool('tool_call', incident), undefined, layer);
    assert.ok(h.observed.some(entry => entry.event === 'tool-framework-error'), `${layer}: the schema error was recorded`);
    let allowed = 0, firstBlock, exhaustedAt, final;
    for (let step = 0; step < 400; step++) {
      ({ final } = await h.callModel());
      if (final.stopReason === 'stop') break;
      const blocked = await h.callTool('exec');
      if (blocked) { firstBlock ??= blocked; exhaustedAt ??= h.modelCalls(); } else allowed++;
    }
    assert.ok(allowed > 100, `${layer}: ${allowed} exec calls in a row after a schema error`);
    assert.match(firstBlock.blockReason, /per-request token limit/, layer);
    assert.deepEqual(h.observed.filter(entry => entry.event === 'exhausted').map(entry => entry.reason), ['prompt-tokens'], layer);
    assert.equal(h.modelCalls(), exhaustedAt + RUN_BUDGET_DEFAULTS.finalModelCalls, `${layer}: one final model call, then the local stop`);
    assert.match(final.content[0].text, /stopped working on this request/, layer);
  }
  // A lower layer can turn each limit back on: session N over agent 0 over defaults 0.
  const reenabled = async (field, value, steps) => {
    const h = harness(config({ runBudget: { ...off, agents: { main: off }, sessions: { [DEV]: { [field]: value } } } }), 'r1', { sessionKey: DEV });
    await h.callModel();
    await h.callTool('tool_call', incident);
    let allowed = 0, blocked;
    for (const name of steps) { await h.callModel(); blocked = await h.callTool(name); if (blocked) break; allowed++; }
    return { allowed, reason: h.observed.find(entry => entry.event === 'exhausted')?.reason };
  };
  assert.deepEqual(await reenabled('maxToolCalls', 3, Array(8).fill('web_fetch')), { allowed: 2, reason: 'tool-calls' }, 'the schema-error call counted as the first');
  assert.deepEqual(await reenabled('toolCallsAfterToolFrameworkError', 2, Array(8).fill('web_fetch')), { allowed: 2, reason: 'tool-framework-error' });
  assert.deepEqual(await reenabled('maxConsecutiveExecRead', 3, Array(8).fill('exec')), { allowed: 3, reason: 'exec-read-streak' });
});

test('the manifest schema and the runtime accept the same range for every limit at every layer', () => {
  const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-router/openclaw.plugin.json', import.meta.url), 'utf8'));
  const budget = manifest.configSchema.properties.runBudget.properties;
  const layers = { defaults: budget, agents: budget.agents.additionalProperties.properties, sessions: budget.sessions.additionalProperties.properties };
  for (const [layer, properties] of Object.entries(layers)) {
    assert.deepEqual(Object.keys(properties).filter(key => LIMIT_FIELDS.includes(key)).sort(), [...LIMIT_FIELDS].sort(), layer);
    for (const field of LIMIT_FIELDS)
      assert.deepEqual([properties[field].type, properties[field].minimum, properties[field].maximum], ['integer', ...LIMIT_RANGES[field]], `${layer}.${field}`);
  }
});

test('Router Console publication keeps the host runBudget and its omission', () => {
  const fragment = () => buildOpenClawFragment(config(), '/fixture/router');
  const host = buildOpenClawFragment(config(), '/fixture/router');
  host.plugins.entries['rein-router'].config = { ...config(),
    runBudget: { agents: { 'nori-development': { maxToolCalls: 160, maxPromptTokens: 8_000_000 } },
      sessions: { 'Agent:Main:Slack:Channel:C0CD97XD6CA': { maxToolCalls: 80, maxConsecutiveExecRead: 40 } } } };
  const merged = mergeRouterFragment(host, fragment(), { pluginPath: '/fixture/router' });
  assert.deepEqual(merged.plugins.entries['rein-router'].config.runBudget.agents,
    { 'nori-development': { maxToolCalls: 160, maxPromptTokens: 8_000_000 } });
  assert.deepEqual(merged.plugins.entries['rein-router'].config.runBudget.sessions,
    { 'agent:main:slack:channel:c0cd97xd6ca': { maxToolCalls: 80, maxConsecutiveExecRead: 40 } }, 'sessions survive publication, keys lowercased');
  const bare = buildOpenClawFragment(config(), '/fixture/router');
  bare.plugins.entries['rein-router'].config = config();
  const omitted = mergeRouterFragment(bare, fragment(), { pluginPath: '/fixture/router' });
  assert.equal(Object.hasOwn(omitted.plugins.entries['rein-router'].config, 'runBudget'), false,
    'defaults stay implicit, so later default changes still apply');
});

// OpenClaw 2026.9 dispatches through `tool_call` and nests the target as `tool_search_code:<parent>:…`;
// 2026.11 renamed the dispatcher `dispatch_action` and nests the target as `tool_call:<parent>:…`.
for (const [dispatcher, nested] of [['tool_call', 'tool_search_code'], ['dispatch_action', 'tool_call']]) {
  test(`a compact ${dispatcher} dispatch counts once, including dispatches that never reach a target`, async () => {
    const h = harness(config({ runBudget: { maxToolCalls: 4 } }));
    const hook = (toolName, toolCallId, error) => h.r.beforeToolCall({ toolName, params: {}, toolCallId }, ctx())
      .then(blocked => { if (!blocked) h.r.afterToolCall({ toolName, params: {}, runId: 'r1', toolCallId, ...(error ? { error } : {}) }, ctx()); return blocked; });
    // Two successful dispatches: the nested target uses the dispatch's credit.
    for (const n of [1, 2]) {
      assert.equal(await h.r.beforeToolCall({ toolName: dispatcher, params: {}, toolCallId: `call_${n}` }, ctx()), undefined);
      assert.equal(await hook('rein_continuation', `${nested}:call${n}:rein_continuation:${n}`), undefined);
      h.r.afterToolCall({ toolName: dispatcher, params: {}, runId: 'r1', toolCallId: `call_${n}` }, ctx());
    }
    // Unknown-id dispatches fail before any target hook: each still counts.
    assert.equal(await hook(dispatcher, 'call_3', 'Unknown tool id'), undefined);
    assert.equal(await hook(dispatcher, 'call_4', 'Unknown tool id'), undefined);
    const blocked = await hook(dispatcher, 'call_5', 'Unknown tool id');
    assert.match(blocked.blockReason, /tool-call limit/);
    // Nested calls without a dispatch credit count individually.
    const code = harness(config({ runBudget: { maxToolCalls: 2 } }));
    assert.equal(await code.r.beforeToolCall({ toolName: 'exec', params: {}, toolCallId: `${nested}:x:exec:1` }, ctx()), undefined);
    assert.equal(await code.r.beforeToolCall({ toolName: 'exec', params: {}, toolCallId: `${nested}:x:exec:2` }, ctx()), undefined);
    assert.ok(await code.r.beforeToolCall({ toolName: 'exec', params: {}, toolCallId: `${nested}:x:exec:3` }, ctx()));
  });
}

test('auxiliary completions respect native agent eligibility without acquiring privileged routes', async () => {
  const routes = [route('general'), route('other'), { ...route('plan'), billingMode: 'coding-plan' },
    { ...route('dev'), access: 'development-complex-coding' }, { ...route('admin'), access: 'admin-complex-coding' }];
  const calls = [];
  const wrap = (policy, agentId) => makeRouter(config({ routes, ...policy })).wrapStreamFn({
    agentId, simpleCompletion: true, streamFn: m => {
      calls.push(m.id);
      return streamOf([], assistant([]));
    },
  });
  const request = (send, id) => send({ ...model, id }, {}, { sessionId: 's1' });
  const policy = { nativeAgentRoutes: { main: ['general', 'dev'], worker: [] } };
  const main = wrap(policy, 'main');
  for (const id of ['dev', 'admin'])
    assert.throws(() => request(main, id), /rein_router_admin_complex_coding_required/);
  for (const [send, id] of [[main, 'other'], [wrap(policy, 'worker'), 'general'],
    [wrap(policy, undefined), 'general'], [wrap({}, 'main'), 'plan']])
    assert.throws(() => request(send, id), /rein_router_native_route_disallowed/);
  await drain(request(main, 'general'));
  await drain(request(wrap(policy, 'unlisted'), 'other'));
  await drain(request(wrap({}, undefined), 'general'));
  await drain(request(wrap({ nativeAgentRoutes: {} }, 'main'), 'other'));
  assert.deepEqual(calls, ['fixture/general:medium', 'fixture/other:medium', 'fixture/general:medium', 'fixture/other:medium']);
});

test('permitted summary usage neither spends nor restores the foreground prompt allowance', async () => {
  const h = harness(config({ nativeAgentRoutes: { main: ['general'] },
    runBudget: { maxPromptTokens: 10000, finalModelCalls: 0 } }));
  const summary = h.r.wrapStreamFn({ agentId: 'main', simpleCompletion: true,
    streamFn: () => streamOf([], assistant([], { input: 10000 })) });
  for (const phase of ['before exhaustion', 'after exhaustion']) {
    const { final } = await drain(summary(model, {}, { sessionId: 's1' }));
    assert.equal(final.usage.input, 10000);
    await h.callModel();
    assert.equal(h.modelCalls(), 1, phase);
  }
});
