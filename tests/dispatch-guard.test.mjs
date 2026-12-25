import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDispatchGuard, DISPATCH_GUARD_PRIORITY, DISPATCH_MEMBERSHIP_CACHE_MS, AUTHORIZATION_REFUSAL_RULE } from '../plugins/rein-acp/dispatch-guard.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';
import { createDirectorAcp, validateAcpConfig, DIRECTOR_REFUSAL, TASK_MEMBERSHIP_REFUSAL } from '../plugins/rein-acp/runtime.mjs';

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
const guard = (options = {}) => createDispatchGuard({ config, authorize, hasControlCommand, message: TASK_MEMBERSHIP_REFUSAL, ...options });
const dispatchContext = () => {
  const sent = [], processed = [];
  return { sent, processed, ctx: { dispatcher: { sendFinalReply: payload => { sent.push(payload); return true; }, getQueuedCounts: () => ({ tool: 0, block: 0, final: sent.length }) },
    recordProcessed: (...args) => processed.push(args), markIdle: reason => processed.push(reason) } };
};

test('#330 a non-member\'s message in a task channel is claimed at dispatch with the refusal reply', async () => {
  const d = dispatchContext();
  const result = await guard().replyDispatch(event(), d.ctx);
  assert.deepEqual(result, { handled: true, queuedFinal: true, counts: { tool: 0, block: 0, final: 1 } });
  assert.deepEqual(d.sent, [{ text: 'Nori could not verify your current membership in this trusted private channel.' }]);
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
  const g = createDispatchGuard({ config: director, authorize: async () => false, channels: 'director', message: DIRECTOR_REFUSAL });
  assert.equal(await g.refusal(event({ AgentId: 'director-control' })), 'Nori requires current membership in the configured trusted private Slack channel to use ACP.');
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
  assert.equal(denied.blockReason, `Current trusted private-channel membership could not be verified. ${AUTHORIZATION_REFUSAL_RULE}`);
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

test('#330 Q1: a confirmed membership is reused once within 30 s per (account, channel, user), never while a run is active', async () => {
  assert.equal(DISPATCH_MEMBERSHIP_CACHE_MS, 30_000);
  let now = 0, calls = [], answer = true, running = false;
  const g = guard({ clock: () => now, hasActiveRun: () => running,
    authorize: async source => { calls.push([source.accountId, source.chatId, source.senderId]); return answer; } });
  assert.equal(await g.refusal(event()), undefined);
  assert.equal(await g.refusal(event({ MessageSid: '1000.003' })), undefined);
  assert.equal(calls.length, 1, 'the second message reuses the confirmed membership');
  assert.equal(await g.refusal(event({ MessageSid: '1000.004' })), undefined);
  assert.equal(calls.length, 2, 'used once: the third message checks again');
  // The uncached backstop admitted the sender's turn: one more reuse.
  g.confirm({ channel: 'slack', messageProvider: 'slack', agentId: 'main', accountId: 'default', chatId: 'CFIXTURE1', senderId: 'UOUTSIDE1', trigger: 'user', sessionKey });
  assert.equal(await g.refusal(event({ MessageSid: '1000.005' })), undefined);
  assert.equal(calls.length, 2);
  // Another user or another channel is a separate key.
  await g.refusal(event({ SenderId: 'UBOB0001' }));
  await g.refusal(event({ NativeChannelId: 'CDEV0001', SessionKey: 'agent:main:slack:channel:cdev0001' }));
  assert.deepEqual(calls.slice(2), [['default', 'CFIXTURE1', 'UBOB0001'], ['default', 'CDEV0001', 'UOUTSIDE1']]);
  // After 30 s an armed entry is not used.
  await g.refusal(event()); now = DISPATCH_MEMBERSHIP_CACHE_MS + 1; calls = [];
  await g.refusal(event()); assert.equal(calls.length, 1);
  // While the session has an active run, a message may be steered into it (no backstop): always checked, never armed.
  running = true; calls = [];
  await g.refusal(event()); await g.refusal(event());
  assert.equal(calls.length, 2);
  running = false; calls = [];
  await g.refusal(event()); assert.equal(calls.length, 1, 'nothing was armed while the run was active');
  // An unknown run state counts as active (the default, and a throwing probe).
  const unknown = guard({ authorize: async () => { calls.push('u'); return true; } }), throwing = guard({ hasActiveRun: () => { throw Error('x'); },
    authorize: async () => { calls.push('t'); return true; } });
  calls = [];
  await unknown.refusal(event()); await unknown.refusal(event()); await throwing.refusal(event()); await throwing.refusal(event());
  assert.equal(calls.length, 4);
  // A refusal, an error or a timeout is never cached.
  answer = false; running = false; calls = [];
  assert.ok(await g.refusal(event({ SenderId: 'UCAROL01' }))); assert.ok(await g.refusal(event({ SenderId: 'UCAROL01' })));
  assert.equal(calls.length, 2);
  const failing = guard({ hasActiveRun: () => false, authorize: async () => { calls.push('x'); throw Error('slack down'); } });
  assert.ok(await failing.refusal(event())); assert.ok(await failing.refusal(event()));
  assert.equal(calls.length, 4);
  // cacheMs: 0 switches the cache off.
  calls = [];
  const off = guard({ cacheMs: 0, hasActiveRun: () => false, authorize: async () => { calls.push('y'); return true; } });
  await off.refusal(event()); await off.refusal(event());
  assert.equal(calls.length, 2);
});

test('#330 Q1: within 30 s of revocation at most one message enters history, and that turn does not run', async () => {
  const current = new Set(['UALICE01']);
  let checks = 0, running = false;
  const authorize = async source => { checks++; return current.has(source.senderId) && ['CFIXTURE1', 'CDEV0001'].includes(source.chatId); };
  const g = guard({ authorize, hasActiveRun: () => running });
  const loop = createTaskLoop({ config, authorize, runControl: { backend: 'native', fromToolContext: () => ({}), forOwner: () => ({ resolve: async () => undefined }) } });
  const turn = runId => ({ runId, agentId: 'main', sessionKey, sessionId: 'session', channel: 'slack', accountId: 'default', chatId: 'CFIXTURE1',
    senderId: 'UALICE01', trigger: 'user', messageProvider: 'slack', channelContext: { chat: { id: 'CFIXTURE1' }, sender: { id: 'UALICE01' } } });
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01' })), undefined);
  assert.notEqual((await loop.beforeAgentRun({}, turn('run-1')))?.outcome, 'block');
  g.confirm(turn('run-1'));
  // Alice leaves the channel; inside the window she sends again.
  current.delete('UALICE01');
  const before = checks;
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01', MessageSid: '1000.009' })), undefined, 'one message passes on the cached membership');
  assert.equal(checks, before);
  // Before that turn is even refused, her next message is checked again and refused before storage.
  assert.ok(await g.refusal(event({ SenderId: 'UALICE01', MessageSid: '1000.010' })));
  // The turn of the one stored message does not run: the uncached backstop refuses it, and forgets.
  assert.deepEqual(await loop.beforeAgentRun({}, turn('run-2')),
    { outcome: 'block', reason: 'rein_task_membership_required', message: TASK_MEMBERSHIP_REFUSAL });
  g.forget(turn('run-2'));
  assert.ok(await g.refusal(event({ SenderId: 'UALICE01', MessageSid: '1000.011' })));
  // Tool-time checks stay uncached too.
  const blocked = await loop.beforeToolCall({ toolName: 'sessions_list', params: {} },
    { runId: 'run-1', agentId: 'main', sessionKey, requester: { channel: 'slack', accountId: 'default', senderId: 'UALICE01' } });
  assert.equal(blocked?.block, true);
  // With an active run (where a message could be steered in, past the backstop) nothing cached is used.
  current.add('UALICE01');
  assert.equal(await g.refusal(event({ SenderId: 'UALICE01' })), undefined);
  g.confirm(turn('run-3'));
  current.delete('UALICE01'); running = true;
  assert.ok(await g.refusal(event({ SenderId: 'UALICE01', MessageSid: '1000.012' })), 'refused at dispatch while a run is active');
});

test('#330 Q1: forget and confirm map a queued follow-up (task loop and Director) back to its channel', async () => {
  for (const [agentId, channels, guardConfig] of [['main', 'task', config], ['director-control', 'director', validateAcpConfig({ enabled: true,
    channel: { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'director-control', botTokenEnvVar: 'TOKEN' },
    harnessAgentId: 'codex', cwd: '/tmp/director' })]]) {
    let calls = 0;
    const g = createDispatchGuard({ config: guardConfig, channels, message: 'refused', hasActiveRun: () => false,
      authorize: async () => { calls++; return true; } });
    // The exact 11.13 queued shape: lowercased session-key peer as chatId, no chat in channelContext (#324).
    const queued = { runId: 'q', agentId, sessionKey: `agent:${agentId}:slack:channel:cfixture1:thread:1000.001`, channel: 'slack', messageProvider: 'slack',
      accountId: 'default', chatId: 'cfixture1:thread:1000.001', senderId: 'UALICE01', trigger: 'user', channelContext: { sender: { id: 'UALICE01' } } };
    const message = event({ AgentId: agentId, SenderId: 'UALICE01', SessionKey: queued.sessionKey });
    g.confirm(queued);
    assert.equal(await g.refusal(message), undefined);
    assert.equal(calls, 0, `${channels}: confirm on the queued context armed the channel's key`);
    g.confirm(queued); g.forget(queued);
    assert.equal(await g.refusal(message), undefined);
    assert.equal(calls, 1, `${channels}: forget on the queued context dropped the channel's key`);
    // A non-human or another agent's context never arms anything (first use up the entry the last check armed).
    await g.refusal(message);
    assert.equal(calls, 1);
    g.confirm({ ...queued, trigger: 'heartbeat' }); g.confirm({ ...queued, agentId: 'other', sessionKey: 'agent:other:slack:channel:cfixture1' });
    await g.refusal(message);
    assert.equal(calls, 2);
  }
  // Both index.ts registrations hand the guard the raw host context; the guard normalizes it.
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  assert.match(source, /if \(admitted\?\.outcome === 'block'\) \{ dispatchGuard\.forget\(hostContext\); stopCutoff\.runRefused\(ctx\); return admitted; \}/);
  assert.match(source, /if \(interactive\) dispatchGuard\.confirm\(hostContext\);/);
  assert.match(source, /if \(admitted\?\.outcome === 'block'\) dispatchGuard\.forget\(ctx\); else dispatchGuard\.confirm\(ctx\);/);
  assert.equal([...source.matchAll(/hasActiveRun: sessionKey => Boolean\(resolveActiveEmbeddedRunSessionId\(sessionKey\)\)/g)].length, 2);
});

test('#330 Q1: the cache can be switched off in the plugin config (dispatchMembershipCache: false)', () => {
  const raw = { enabled: true, channel: { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'director-control', botTokenEnvVar: 'TOKEN' },
    harnessAgentId: 'codex', cwd: '/tmp/director' };
  assert.equal(validateAcpConfig(raw).dispatchMembershipCache, true);
  assert.equal(validateAcpConfig({ ...raw, dispatchMembershipCache: false }).dispatchMembershipCache, false);
  for (const bad of ['false', 0, null]) assert.throws(() => validateAcpConfig({ ...raw, dispatchMembershipCache: bad }), /rein_dispatch_membership_cache_invalid/);
  const source = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  assert.equal([...source.matchAll(/cacheMs: config\.dispatchMembershipCache \? undefined : 0/g)].length, 2, 'task loop and Director');
  const schema = JSON.parse(readFileSync(new URL('../plugins/rein-acp/openclaw.plugin.json', import.meta.url), 'utf8')).configSchema.properties.dispatchMembershipCache;
  assert.deepEqual([schema.type, schema.default], ['boolean', true]);
});

test('full controllers name Nori in the refusal and keep their distinct admission codes', async () => {
  const authorize = async () => true;
  const loop = createTaskLoop({ config, authorize, runControl: {} });
  const director = createDirectorAcp({ config, authorize });
  const turn = { agentId: 'main', sessionKey, sessionId: 'session', channel: 'slack', accountId: 'default',
    chatId: 'CFIXTURE1', senderId: 'UALICE01', trigger: 'user' };
  for (const [controller, reason] of [[loop, 'rein_task_busy'], [director, 'rein_acp_capacity']]) {
    for (let i = 0; i < 256; i++) {
      const result = await controller.beforeAgentRun({}, { ...turn, runId: 'run-' + i });
      assert.notEqual(result?.outcome, 'block');
    }
    const blocked = await controller.beforeAgentRun({}, { ...turn, runId: 'overflow' });
    assert.equal(blocked.outcome, 'block');
    assert.equal(blocked.reason, reason);
    assert.equal(blocked.message.match(/Nori/g)?.length, 1);
  }
});
