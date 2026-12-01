import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDispatchGuard, DISPATCH_GUARD_PRIORITY, AUTHORIZATION_REFUSAL_RULE } from '../plugins/rein-acp/dispatch-guard.mjs';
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
