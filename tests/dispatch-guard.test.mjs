import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDispatchGuard, DISPATCH_GUARD_PRIORITY, DISPATCH_MEMBERSHIP_CACHE_MS, AUTHORIZATION_REFUSAL_RULE } from '../plugins/rein-acp/dispatch-guard.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { createDirectorAcp, validateAcpConfig } from '../plugins/rein-acp/runtime.mjs';

// #330: a refused human message never reaches the transcript. OpenClaw 2026.11.13 stores a human message at
// reply admission, before before_agent_run; rein-acp refuses non-members at reply_dispatch, which ends the
// dispatch before that admission. before_agent_run keeps refusing as the backstop.
const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' },
  additionalChannelIds: ['CDEV0001'], harnessAgentId: 'codex', cwd: '/tmp/dispatch-guard', taskLoop: true };
const sessionKey = 'agent:main:slack:channel:cfixture1:thread:1000.001';
const event = (delta = {}) => ({ sessionKey, ctx: { Provider: 'slack', Surface: 'slack', AccountId: 'default', AgentId: 'main', SessionKey: sessionKey,
  SenderId: 'UOUTSIDE1', NativeChannelId: 'CFIXTURE1', MessageSid: '1000.002', InboundEventKind: 'user_request', CommandBody: 'stop the research', ...delta } });
const members = new Set(['UALICE01']);
const authorize = async source => members.has(source.senderId) && source.chatId === 'CFIXTURE1' || (source.chatId === 'CDEV0001' && members.has(source.senderId));
const hasControlCommand = text => /^\/(stop|status)\b/.test(text ?? '');
const guard = (options = {}) => createDispatchGuard({ config, authorize, hasControlCommand, message: 'Current trusted private-channel membership could not be verified.', ...options });
const dispatchContext = () => {
  const sent = [], processed = [];
  return { sent, processed, ctx: { dispatcher: { sendFinalReply: payload => { sent.push(payload); return true; }, getQueuedCounts: () => ({ tool: 0, block: 0, final: sent.length }) },
    recordProcessed: (...args) => processed.push(args), markIdle: reason => processed.push(reason) } };
};

test('#330 a non-member\'s message in a task channel is claimed at dispatch with the refusal reply', async () => {
  const d = dispatchContext();
  const result = await guard().replyDispatch(event(), d.ctx);
  assert.deepEqual(result, { handled: true, queuedFinal: true, counts: { tool: 0, block: 0, final: 1 } });
  assert.deepEqual(d.sent, [{ text: 'Current trusted private-channel membership could not be verified.' }]);
  assert.deepEqual(d.processed, [['completed', { reason: 'rein_acp_membership_refused' }], 'message_completed']);
  // The additional (development) task channel is guarded too.
  assert.ok(await guard().refusal(event({ NativeChannelId: 'CDEV0001', SessionKey: 'agent:main:slack:channel:cdev0001' })));
});

test('#330 a current member, other channels, bots, internal input, other agents and commands are declined', async () => {
  const g = guard();
  assert.equal(await g.replyDispatch(event({ SenderId: 'UALICE01' }), dispatchContext().ctx), undefined);
  for (const delta of [{ NativeChannelId: 'COTHER01' }, { AccountId: 'other' }, { Provider: 'discord', Surface: 'discord' }, { SenderIsBot: true },
    { SenderIsSelf: true }, { InboundEventKind: 'room_event' }, { InputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } },
    { AgentId: 'other-agent' }, { CommandSource: 'native', CommandBody: '/status' }, { CommandTurn: { kind: 'text-slash', source: 'text' } }, { CommandBody: '/stop' }])
    assert.equal(await g.refusal(event(delta)), undefined, JSON.stringify(delta));
});

test('#330 the membership check fails closed: an error, a timeout or a non-native sender refuses', async () => {
  assert.ok(await guard({ authorize: async () => { throw Error('slack down'); } }).refusal(event({ SenderId: 'UALICE01' })));
  assert.ok(await guard({ authorize: () => new Promise(() => {}), timeoutMs: 5 }).refusal(event({ SenderId: 'UALICE01' })));
  assert.ok(await guard().refusal(event({ SenderId: 'alice' })));
  // The one authorizer call can be replaced (for a future cache) without touching the rest.
  const seen = [];
  assert.equal(await guard({ checkMembership: async source => { seen.push(source.senderId); return true; } }).refusal(event()), undefined);
  assert.deepEqual(seen, ['UOUTSIDE1']);
});

test('#330 the Director guards only its own channel, with its own refusal text', async () => {
  const director = validateAcpConfig({ enabled: true, channel: { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'director-control', botTokenEnvVar: 'TOKEN' },
    harnessAgentId: 'codex', cwd: '/tmp/director' });
  const g = createDispatchGuard({ config: director, authorize: async () => false, channels: 'director', message: 'ACP requires current membership.' });
  assert.equal(await g.refusal(event({ AgentId: 'director-control' })), 'ACP requires current membership.');
  assert.equal(await g.refusal(event({ AgentId: 'director-control', NativeChannelId: 'CDEV0001' })), undefined);
});

test('#330 index.ts registers the guard below participation and above the observers, for task loop and Director', () => {
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  const registrations = [...source.matchAll(/api\.on\('reply_dispatch', dispatchGuard\.replyDispatch, \{ priority: DISPATCH_GUARD_PRIORITY, eligibleDispatchKinds: \['agent'\]/g)];
  assert.equal(registrations.length, 2, 'task loop and Director');
  // Participation (200), the router fallback (199) and the acknowledgement (-1000) and steered-request
  // (-1001) observers keep their places around it; rein-run-stop claims earlier, in before_dispatch.
  assert.equal(DISPATCH_GUARD_PRIORITY, -999);
  assert.ok(DISPATCH_GUARD_PRIORITY < 199 && DISPATCH_GUARD_PRIORITY > -1000);
});

test('#330 every controller prompt carries the refusal rule; tool-time membership refusals repeat it', async () => {
  assert.equal(AUTHORIZATION_REFUSAL_RULE, 'A refused request must not be retried or investigated; after an authorization refusal, end the turn.');
  const src = { runId: 'human-run', agentId: 'main', sessionKey, sessionId: 'session', channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1',
    senderId: 'UALICE01', trigger: 'user', messageProvider: 'slack', channelContext: { chat: { id: 'CFIXTURE1' }, sender: { id: 'UALICE01' } } };
  let member = true;
  const loop = createTaskLoop({ config, authorize: async () => member, runControl: { backend: 'native', fromToolContext: () => ({}), forOwner: () => ({ resolve: async () => undefined }) } });
  await loop.beforeAgentRun({}, src);
  assert.ok((await loop.beforePromptBuild({}, src)).prependContext.startsWith(AUTHORIZATION_REFUSAL_RULE));
  member = false;
  const denied = await loop.beforeToolCall({ toolName: 'sessions_list', params: {} },
    { runId: src.runId, agentId: 'main', sessionKey, requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } });
  assert.ok(denied.blockReason.endsWith(AUTHORIZATION_REFUSAL_RULE), denied.blockReason);
  const director = createDirectorAcp({ config: validateAcpConfig({ enabled: true, channel: { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1',
    agentId: 'director-control', botTokenEnvVar: 'TOKEN' }, harnessAgentId: 'codex', cwd: '/tmp/director' }), authorize: async () => true });
  assert.ok(director.beforePromptBuild({}, { ...src, agentId: 'director-control' }).prependContext.startsWith(AUTHORIZATION_REFUSAL_RULE));
  assert.ok((await director.beforeToolCall({ toolName: 'sessions_spawn', params: {} }, { runId: 'unknown', agentId: 'director-control', sessionKey })).blockReason.endsWith(AUTHORIZATION_REFUSAL_RULE));
});

test('#330 rein_task checks the invocation\'s delivery target, not only the session key', async () => {
  const src = { runId: 'human-run', agentId: 'main', sessionKey, sessionId: 'session', channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1',
    senderId: 'UALICE01', trigger: 'user', messageProvider: 'slack', channelContext: { chat: { id: 'CFIXTURE1' }, sender: { id: 'UALICE01' } } };
  const native = { id: 'run-1', runId: 'run-1', childSessionKey: 'agent:main:subagent:child', runtime: 'subagent', scope: 'session', ownerKey: sessionKey, status: 'running' };
  const loop = createTaskLoop({ config, authorize: async () => true,
    runControl: { backend: 'native', fromToolContext: () => ({ resolve: async () => ({ ...native }), get: async () => ({ ...native }) }), forOwner: () => ({ resolve: async () => undefined }) } });
  await loop.beforeAgentRun({}, src);
  const call = async (deliveryContext, id) => {
    await loop.beforeToolCall({ toolName: 'rein_task', params: { action: 'status', task: 'run-1' } },
      { runId: src.runId, agentId: 'main', sessionKey, toolCallId: id, requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } });
    return loop.toolFactory.create({ agentId: 'main', sessionKey, requesterSenderId: 'UALICE01', deliveryContext, config: {}, assertInvocationCurrent() {} })
      .execute(id, { action: 'status', task: 'run-1' });
  };
  assert.equal((await call({ channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1000.001' }, 'ok')).details.status, 'running');
  for (const [id, deliveryContext] of [['other-channel', { channel: 'slack', accountId: 'default', to: 'channel:COTHER01' }],
    ['other-account', { channel: 'slack', accountId: 'other', to: 'channel:CFIXTURE1' }], ['dm', { channel: 'slack', accountId: 'default', to: 'user:UALICE01' }],
    ['other-provider', { channel: 'discord', accountId: 'default', to: 'channel:CFIXTURE1' }], ['missing', undefined]])
    await assert.rejects(call(deliveryContext, id), /rein_task_authority_unavailable/, id);
});

test('#330 Q1: the dispatch refusal reuses a confirmed membership for 30 s per (account, channel, user), nothing else', async () => {
  assert.equal(DISPATCH_MEMBERSHIP_CACHE_MS, 30_000);
  let now = 0, calls = [], answer = true;
  const g = guard({ clock: () => now, authorize: async source => { calls.push([source.accountId, source.chatId, source.senderId]); return answer; } });
  assert.equal(await g.refusal(event()), undefined);
  assert.equal(await g.refusal(event({ MessageSid: '1000.003' })), undefined);
  assert.equal(calls.length, 1, 'the second message in the window reuses the confirmed membership');
  // Another user or another channel is a separate key.
  await g.refusal(event({ SenderId: 'UBOB0001' }));
  await g.refusal(event({ NativeChannelId: 'CDEV0001', SessionKey: 'agent:main:slack:channel:cdev0001' }));
  assert.deepEqual(calls.slice(1), [['default', 'CFIXTURE1', 'UBOB0001'], ['default', 'CDEV0001', 'UOUTSIDE1']]);
  // After 30 s the next message checks again.
  now = DISPATCH_MEMBERSHIP_CACHE_MS; answer = false;
  assert.ok(await g.refusal(event()));
  assert.equal(calls.length, 4);
  // A refusal, an error or a timeout is never cached: every message checks again.
  calls = [];
  assert.ok(await g.refusal(event())); assert.ok(await g.refusal(event()));
  assert.equal(calls.length, 2);
  const failing = guard({ clock: () => now, authorize: async () => { calls.push('x'); throw Error('slack down'); } });
  assert.ok(await failing.refusal(event())); assert.ok(await failing.refusal(event()));
  assert.equal(calls.length, 4);
  // cacheMs: 0 turns the cache off.
  calls = [];
  const uncached = guard({ cacheMs: 0, authorize: async () => { calls.push('y'); return true; } });
  await uncached.refusal(event()); await uncached.refusal(event());
  assert.equal(calls.length, 2);
});

test('#330 Q1: a member revoked inside the cache window passes the dispatch guard but is refused at before_agent_run', async () => {
  const current = new Set(['UALICE01']);
  let checks = 0;
  const authorize = async source => { checks++; return current.has(source.senderId) && ['CFIXTURE1', 'CDEV0001'].includes(source.chatId); };
  let now = 0;
  const g = guard({ authorize, clock: () => now });
  const loop = createTaskLoop({ config, authorize, runControl: { backend: 'native', fromToolContext: () => ({}), forOwner: () => ({ resolve: async () => undefined }) } });
  const turn = runId => ({ runId, agentId: 'main', sessionKey, sessionId: 'session', channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1',
    senderId: 'UALICE01', trigger: 'user', messageProvider: 'slack', channelContext: { chat: { id: 'CFIXTURE1' }, sender: { id: 'UALICE01' } } });
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01' })), undefined);
  assert.notEqual((await loop.beforeAgentRun({}, turn('run-1')))?.outcome, 'block');
  // Alice leaves the channel; 10 s later, inside the window, she sends again.
  current.delete('UALICE01'); now = 10_000;
  const before = checks;
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01', MessageSid: '1000.009' })), undefined, 'the cached dispatch check lets the message through');
  assert.equal(checks, before, 'no lookup at dispatch inside the window');
  const refused = await loop.beforeAgentRun({}, turn('run-2'));
  assert.equal(refused?.outcome, 'block', 'the uncached backstop refuses the turn');
  assert.equal(checks, before + 1);
  // Tool-time checks stay uncached too.
  const blocked = await loop.beforeToolCall({ toolName: 'sessions_list', params: {} },
    { runId: 'run-1', agentId: 'main', sessionKey, requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } });
  assert.equal(blocked?.block, true);
});

test('#330 Q1: after the backstop refuses a sender, the dispatch guard checks them again from the next message', async () => {
  let member = true, calls = 0;
  const g = guard({ authorize: async () => { calls++; return member; } });
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01' })), undefined);
  member = false;
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01' })), undefined, 'cached inside the window');
  g.forget({ accountId: 'default', chatId: 'CFIXTURE1', senderId: 'UALICE01' });
  assert.ok(await g.refusal(event({ SenderId: 'UALICE01' })), 'refused before storage once forgotten');
  assert.equal(calls, 2);
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  assert.equal([...source.matchAll(/if \(admitted\?\.outcome === 'block'\) \{? ?dispatchGuard\.forget\(ctx\)/g)].length, 2, 'task loop and Director');
});
