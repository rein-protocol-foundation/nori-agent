import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectorAcp, DIRECTOR_REFUSAL, validateAcpConfig, assertAcpRuntimeConfig, DISPATCH_TOOL_NAMES } from '../plugins/rein-acp/runtime.mjs';
import { createFoundationDirectorAuthorizer } from '../plugins/rein-router/foundation-admin.ts';
import { createSlackDevelopmentAuthorizer } from '../packages/slack-trust/slack-development.mjs';

const config = validateAcpConfig({ enabled: true, channel: { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'director-control', botTokenEnvVar: 'TEST_SLACK_TOKEN' }, harnessAgentId: 'codex', cwd: '/tmp/rein-acp-fixture' });
const ctx = { runId: 'fixture-run', agentId: config.channel.agentId, sessionKey: 'agent:director-control:slack:fixture', sessionId: 'fixture-session', channel: 'slack', accountId: 'default', senderId: 'UDIRECT1', chatId: config.channel.channelId, trigger: 'user' };
const toolCtx = (delta = {}) => ({ runId: ctx.runId, agentId: ctx.agentId, sessionKey: ctx.sessionKey, requester: { channel: ctx.channel, accountId: ctx.accountId, senderId: ctx.senderId }, ...delta });
const spawn = params => ({ toolName: 'sessions_spawn', params: { task: 'Create and test a tiny pure function', ...params } });
const success = body => ({ ok: true, httpStatus: 200, body });

test('trusted Slack ACP does not resolve Foundation roles; membership is still checked', async () => {
  let member=true,roles=0;
  const authorize=createSlackDevelopmentAuthorizer({config:{developmentChannels:[config.channel]},
    authorizeFoundation:async()=>{roles++;return false;},env:{TEST_SLACK_TOKEN:'xoxb-synthetic'},fetchImpl:async url=>Response.json({ok:true,...({
      'auth.test':{team_id:config.channel.workspaceId,user_id:'UBOT0001',bot_id:'BBOT0001'},
      'conversations.info':{channel:{id:config.channel.channelId,context_team_id:config.channel.workspaceId,is_private:true,is_member:true,is_archived:false,is_im:false,is_mpim:false}},
      'conversations.members':{members:member?[ctx.senderId]:[]},
    })[url.split('/').at(-1)]})});
  const r=createDirectorAcp({config,authorize});
  assert.equal((await r.beforeAgentRun({},ctx)).outcome,'pass');
  assert.equal((await r.beforeToolCall(spawn(),toolCtx())).params.runtime,'acp');
  assert.equal(roles,0);
  member=false;
  assert.deepEqual(await r.beforeAgentRun({}, ctx),
    { outcome: 'block', reason: 'rein_acp_director_required', message: DIRECTOR_REFUSAL });
});

test('forged, missing and wrong-run authority cannot start, inspect or cancel ACP work', async () => {
  const r = createDirectorAcp({ config, authorize: async () => true });
  for (const delta of [{ senderId: undefined }, { trigger: 'cron' }, { channel: 'discord' }, { chatId: 'COTHER01' }, { inputProvenance: { kind: 'inter_session' } }])
    assert.equal((await r.beforeAgentRun({}, { ...ctx, ...delta })).outcome, 'block');
  await r.beforeAgentRun({}, ctx);
  for (const delta of [{ runId: 'other' }, { sessionKey: 'other' }, { requester: undefined }, { requester: { channel: 'slack', accountId: 'default', senderId: 'UOTHER01' } }]) {
    for (const event of [spawn(), { toolName: 'subagents', params: { action: 'cancel', taskId: 'foreign' } }])
      assert.equal((await r.beforeToolCall(event, toolCtx(delta))).block, true);
  }
  assert.equal((await r.beforeToolCall(spawn({ runtime: 'acp' }), toolCtx({ agentId: 'main' }))).block, true);
  assert.equal(await r.beforeToolCall(spawn({ runtime: 'subagent' }), toolCtx({ agentId: 'main' })), undefined);
});

test('spawn overrides cannot escape the configured one-shot harness, workspace or delivery target', async () => {
  const r = createDirectorAcp({ config, authorize: async () => true }); await r.beforeAgentRun({}, ctx);
  for (const params of [{ runtime: 'subagent' }, { cwd: '/private' }, { agentId: 'other' }, { mode: 'session' }, { thread: true }, { streamTo: 'other' }, { resumeSessionId: 'foreign' }, { model: 'other' }, { task: '' }, { attachments: [] }, { completionTarget: 'other' }])
    assert.equal((await r.beforeToolCall(spawn(params), toolCtx())).block, true);
  assert.equal((await r.beforeToolCall({ toolName: 'exec', params: {} }, toolCtx())).block, true);
  for (const action of ['list', 'wait', 'cancel']) assert.equal(await r.beforeToolCall({ toolName: 'subagents', params: { action } }, toolCtx()), undefined);
});

test('completion turns are report-only and cannot recursively spawn from child output', async () => {
  const r = createDirectorAcp({ config, authorize: async () => { throw Error('must not resolve identity'); } });
  const completion = { ...ctx, inputProvenance: { kind: 'internal_system' } };
  assert.equal((await r.beforeAgentRun({}, completion)).outcome, 'pass');
  assert.deepEqual(r.beforePromptBuild({}, completion).toolsAllow, []);
  assert.equal((await r.beforeToolCall(spawn(), toolCtx())).block, true);
  const nativeCompletion = { ...ctx, inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce', sourceSessionKey: 'agent:codex:acp:fixture-child' } };
  assert.equal((await r.beforeAgentRun({}, nativeCompletion)).outcome, 'pass');
  assert.deepEqual(r.beforePromptBuild({}, nativeCompletion).toolsAllow, []);
  assert.equal((await r.beforeToolCall(spawn(), toolCtx())).block, true);
  assert.equal((await r.beforeAgentRun({}, { ...nativeCompletion, inputProvenance: { ...nativeCompletion.inputProvenance, sourceTool: 'sessions_send' } })).outcome, 'block');

  // OpenClaw 2026.10.5+ keys an ACP child under the requester when the harness has no agent entry.
  const requesterKeyed = { ...ctx, inputProvenance: { ...nativeCompletion.inputProvenance, sourceSessionKey: `agent:${ctx.agentId}:acp:fixture-child` } };
  assert.equal((await r.beforeAgentRun({}, requesterKeyed)).outcome, 'pass');
  const foreign = { ...ctx, inputProvenance: { ...nativeCompletion.inputProvenance, sourceSessionKey: 'agent:other-agent:acp:fixture-child' } };
  assert.equal((await r.beforeAgentRun({}, foreign)).outcome, 'block');
});

test('a sessions_spawn call carrying the 2026.10+ user field is rejected, not rewritten', async () => {
  const r = createDirectorAcp({ config, authorize: async () => true });
  assert.equal((await r.beforeAgentRun({}, ctx)).outcome, 'pass');
  // Hook params are merged over the original call, so only a block keeps `user` from reaching the tool.
  assert.equal((await r.beforeToolCall(spawn({ user: 'U_FIXTURE' }), toolCtx())).block, true);
  assert.notEqual((await r.beforeToolCall(spawn(), toolCtx()))?.block, true);
});

// OpenClaw 2026.11 renamed the Tool Search dispatcher from `tool_call` to `dispatch_action` with the
// same `{ id, args }` envelope; both names get exactly the same scrutiny.
test('the Director recognizes both Tool Search dispatcher names', () => {
  assert.deepEqual([...DISPATCH_TOOL_NAMES], ['tool_call', 'dispatch_action']);
});
for (const dispatcher of ['tool_call', 'dispatch_action']) {
  const wrap = event => ({ toolName: dispatcher, params: { id: event.toolName, args: event.params } });

  test(`compact ${dispatcher} envelopes receive the same gate and bounded parameters`, async () => {
    const r = createDirectorAcp({ config, authorize: async () => true }); await r.beforeAgentRun({}, ctx);
    const result = await r.beforeToolCall(wrap(spawn()), toolCtx());
    assert.equal(result.params.id, 'sessions_spawn'); assert.equal(result.params.args.streamTo, 'parent');
    const canonical = wrap(spawn()); canonical.params.id = 'openclaw:core:sessions_spawn';
    assert.equal((await r.beforeToolCall(canonical, toolCtx())).params.args.runtime, 'acp');
    assert.equal((await r.beforeToolCall(wrap(spawn({ runtime: 'acp' })), toolCtx({ agentId: 'main' }))).block, true);
    assert.equal((await r.beforeToolCall(wrap(spawn({ cwd: '/private' })), toolCtx())).block, true);
    assert.equal((await r.beforeToolCall(wrap(spawn({ user: 'U_FIXTURE' })), toolCtx())).block, true);
    assert.equal((await r.beforeToolCall(wrap({ toolName: 'exec', params: {} }), toolCtx())).block, true);
    assert.equal(await r.beforeToolCall(wrap({ toolName: 'subagents', params: { action: 'list' } }), toolCtx()), undefined);
    assert.equal((await r.beforeToolCall(wrap({ toolName: 'subagents', params: { action: 'kill' } }), toolCtx())).block, true);
    // Without current authority the envelope is refused like the native call.
    assert.equal((await r.beforeToolCall(wrap(spawn()), toolCtx({ runId: 'other' }))).block, true);
  });

  test(`a ${dispatcher} envelope with keys beside id and args is rejected, not merged into the call`, async () => {
    // The dispatcher's argument reader merges `args.<key>`, `input` and flattened keys into the target
    // call, so an extra key could add a field (such as the 2026.10+ `user`) the args gate never saw.
    const r = createDirectorAcp({ config, authorize: async () => true }); await r.beforeAgentRun({}, ctx);
    for (const extra of [{ 'args.user': 'U_FIXTURE' }, { 'args.cwd': '/private' }, { input: { user: 'U_FIXTURE' } },
      { user: 'U_FIXTURE' }, { toolId: 'sessions_spawn' }, { name: 'sessions_spawn' }]) {
      const event = wrap(spawn()); Object.assign(event.params, extra);
      const result = await r.beforeToolCall(event, toolCtx());
      assert.equal(result?.block, true, JSON.stringify(extra));
      const control = wrap({ toolName: 'subagents', params: { action: 'list' } }); Object.assign(control.params, extra);
      assert.equal((await r.beforeToolCall(control, toolCtx()))?.block, true, JSON.stringify(extra));
    }
    for (const params of [null, 'sessions_spawn', ['sessions_spawn'], { args: spawn().params }])
      assert.equal((await r.beforeToolCall({ toolName: dispatcher, params }, toolCtx()))?.block, true, JSON.stringify(params));
    // The declared shape, including an omitted args object, still passes.
    assert.equal(await r.beforeToolCall({ toolName: dispatcher, params: { id: 'subagents' } }, toolCtx()), undefined);
    assert.notEqual((await r.beforeToolCall(wrap(spawn()), toolCtx()))?.block, true);
  });
}

test('an OpenClaw 2026.11 ACP progress event turn is report-only; forged event turns stay blocked', async () => {
  // 2026.11 relays ACP child progress through the session-event handoff: the turn carries
  // trigger "event" and host-stamped internal_system provenance from the "task" source.
  const r = createDirectorAcp({ config, authorize: async () => { throw Error('must not resolve identity'); } });
  const progress = { ...ctx, trigger: 'event', inputProvenance: { kind: 'internal_system', sourceTool: 'task' } };
  assert.equal((await r.beforeAgentRun({}, progress)).outcome, 'pass');
  assert.deepEqual(r.beforePromptBuild({}, progress).toolsAllow, []);
  for (const dispatcher of ['tool_call', 'dispatch_action'])
    assert.equal((await r.beforeToolCall({ toolName: dispatcher, params: { id: 'sessions_spawn', args: spawn().params } }, toolCtx())).block, true);
  assert.equal((await r.beforeToolCall(spawn(), toolCtx())).block, true);
  // An event turn without host provenance, or with user-like provenance, gets no admission.
  for (const inputProvenance of [undefined, { kind: 'external_user' }, { kind: 'inter_session', sourceTool: 'task' }])
    assert.equal((await r.beforeAgentRun({}, { ...ctx, trigger: 'event', inputProvenance })).outcome, 'block');
});

// OpenClaw 2026.11.13 runs a Slack message that arrives during another turn (for example an ACP progress
// relay) as a queued follow-up. Its hook context loses channelContext.chat and reports the session-key peer.
test('a queued Slack follow-up in the configured channel session keeps admission; near misses stay blocked', async () => {
  const seen = [];
  const r = createDirectorAcp({ config, authorize: async turn => { seen.push(turn.chatId); return turn.chatId === 'CFIXTURE1' && turn.senderId === ctx.senderId; } });
  const queued = { ...ctx, messageProvider: 'slack', chatId: 'cfixture1:thread:1000.001', channelContext: { sender: { id: ctx.senderId } },
    sessionKey: 'agent:director-control:slack:channel:cfixture1:thread:1000.001' };
  assert.equal((await r.beforeAgentRun({}, queued)).outcome, 'pass');
  assert.deepEqual(seen, ['CFIXTURE1']);
  const tool = { ...toolCtx(), sessionKey: queued.sessionKey };
  assert.equal(await r.beforeToolCall({ toolName: 'subagents', params: { action: 'list' } }, tool), undefined);
  assert.equal((await r.beforeToolCall(spawn(), tool)).params.cwd, config.cwd);
  assert.equal((await r.beforeAgentRun({}, { ...queued, chatId: 'cfixture1', sessionKey: 'agent:director-control:slack:channel:cfixture1' })).outcome, 'pass');
  for (const delta of [{ sessionKey: 'agent:director-control:slack:channel:cfixture1:thread:1000.002' }, { sessionKey: 'agent:other:slack:channel:cfixture1:thread:1000.001' },
    { chatId: 'cother01:thread:1000.001', sessionKey: 'agent:director-control:slack:channel:cother01:thread:1000.001' },
    { channelContext: { chat: { id: 'COTHER01' }, sender: { id: ctx.senderId } } }, { accountId: 'other' }, { messageProvider: 'discord' },
    { trigger: 'cron' }, { inputProvenance: { kind: 'inter_session' } }, { chatId: 'fixture-udirect1', sessionKey: 'agent:director-control:slack:channel:fixture-udirect1' }])
    assert.equal((await r.beforeAgentRun({}, { ...queued, ...delta })).outcome, 'block', JSON.stringify(delta));
});

test('authority errors, deadlines, cancellation, expiration and end-of-run all fail closed', async () => {
  for (const authorize of [async () => { throw Error('PRIVATE_CANARY'); }, () => new Promise(() => {})]) {
    const r = createDirectorAcp({ config, authorize, timeoutMs: 5 });
    assert.equal((await r.beforeAgentRun({}, ctx)).outcome, 'block');
  }
  let now = 0;
  const r = createDirectorAcp({ config, authorize: async () => true, clock: () => now });
  await r.beforeAgentRun({}, { ...ctx, hookInvocation: { assertActive() {} } });
  assert.equal((await r.beforeToolCall(spawn(), toolCtx({ abortSignal: AbortSignal.abort() }))).block, true);
  now = 3_600_001; assert.equal((await r.beforeToolCall(spawn(), toolCtx())).block, true);
  await r.beforeAgentRun({}, ctx); r.agentEnd({}, ctx);
  assert.equal((await r.beforeToolCall(spawn(), toolCtx())).block, true);
});

const hostConfig = () => ({ plugins: { entries: { 'rein-acp': { hooks: { allowConversationAccess: true } } } }, agents: { entries: { [ctx.agentId]: { sandbox: { mode: 'off' }, tools: { elevated: { enabled: false }, allow: ['sessions_spawn', 'subagents', 'apply_patch', 'edit', 'exec', 'process', 'read', 'write'] } } } }, acp: { enabled: true, allowedAgents: ['codex'] }, commands: { allowFrom: { slack: [] } } });
test('runtime validation keeps the sandboxed development agent separate and closes slash/binding bypasses', () => {
  assert.doesNotThrow(() => assertAcpRuntimeConfig(config, hostConfig()));
  for (const mutate of [h => { h.agents.entries[ctx.agentId].sandbox.mode = 'all'; }, h => { h.agents.entries[ctx.agentId].tools.allow.push('exec'); }, h => { h.commands.allowFrom.slack = ['*']; }, h => { h.bindings = [{ type: 'acp' }]; }, h => { h.acp.allowedAgents = []; }, h => { h.plugins.entries['rein-router'] = { config: { developmentChannels: [config.channel] } }; }, h => { h.plugins.entries['rein-acp'].hooks.allowConversationAccess = false; }, h => { h.plugins.entries['rein-acp'].hooks.allowPromptInjection = false; }, h => { h.plugins.entries['rein-acp'].hooks.allowPromptModification = false; }]) {
    const host = hostConfig(); mutate(host); assert.throws(() => assertAcpRuntimeConfig(config, host), /rein_acp_runtime_invalid/);
  }
  assert.deepEqual(validateAcpConfig(), { enabled: false });
  assert.throws(() => validateAcpConfig({ ...config, cwd: 'relative' }), /rein_acp_config_invalid/);
});
