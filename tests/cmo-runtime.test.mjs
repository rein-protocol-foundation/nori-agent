import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import plugin from '../plugins/rein-cmo/index.mjs';
import { CMO_ID, DELEGATE_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, readCronBindings } from '../plugins/rein-cmo/runtime.mjs';
import { readStatus, runAction } from '../plugins/rein-cmo/store.mjs';
import { configureCmo } from '../scripts/configure-cmo.mjs';
import { installCmoCron } from '../scripts/install-cmo-cron.mjs';

const delegate = {
  agentId: 'main', channel: 'slack', accountId: 'operations', conversationId: 'CSYNTHETIC1', senderId: 'USYNTHETIC1',
};
const supervisor = { ...delegate, agentId: 'editor', conversationId: 'CSYNTHETIC2', senderId: 'USYNTHETIC2' };
const host = { role: 'operator', id: 'fixture:operator' };

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'cmo-runtime-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return {
    workspace: join(root, 'workspace'), agentDir: join(root, 'agent'),
    dbPath: join(root, 'private', 'cmo.sqlite'), cronBindingsPath: join(root, 'private', 'cron-bindings.json'),
    delegates: [delegate], supervisors: [supervisor], model: 'openai/gpt-fixture',
  };
}

function hostConfig(settings) {
  return configureCmo({
    agents: { entries: { main: { subagents: { allowAgents: ['editor'], requireAgentId: true } }, editor: {} } },
    bindings: [{ agentId: 'main', match: { channel: 'slack' } }],
    channels: { slack: { accounts: { operations: { channels: {
      '*': { tools: { allow: ['automations'] }, requireMention: true,
        toolsBySender: { 'id:USPECIFIC1': { allow: ['automations'] } } },
      CDEVELOPMENT: { users: ['*'], requireMention: false },
    } } } } },
    plugins: { allow: ['slack'], entries: { slack: { enabled: true } } },
  }, settings);
}

function register(config, { launch = () => assert.fail('Unexpected native launch') } = {}) {
  const hooks = new Map();
  const tools = new Map();
  let terminal;
  const { config: pluginConfig } = config.plugins.entries[PLUGIN_ID];
  plugin.register({
    config, pluginConfig, lifecycle: { onDispose() {} },
    logger: { warn: message => assert.fail(message) },
    runtime: { config: { current: () => config }, events: { onAgentEvent: fn => { terminal = fn; return () => {}; } },
      subagent: { run: launch },
      sandbox: { resolveWorkspaceAuthority: ({ config, agentId }) => ({
        sandboxed: config.agents.entries[agentId].sandbox?.mode === 'all',
        workspaceAccess: config.agents.entries[agentId].sandbox?.workspaceAccess,
      }) } },
    on: (name, callback) => hooks.set(name, callback),
    registerTool: (registration, { names: [name] }) => tools.set(name, registration),
  });
  return { hooks, tools, terminal };
}

function trustedUser(binding) {
  return {
    agentId: binding.agentId, sessionKey: `agent:${binding.agentId}:slack:channel:${binding.conversationId.toLowerCase()}`,
    runId: 'fixture-parent', trigger: 'user', channelId: binding.conversationId, messageChannel: binding.channel,
    nativeChannelId: binding.conversationId, agentAccountId: binding.accountId, requesterSenderId: binding.senderId,
    senderIsOwner: true, assertInvocationCurrent() {},
    requester: { channel: binding.channel, accountId: binding.accountId, senderId: binding.senderId, senderIsOwner: true },
  };
}

function cronRegistrar() {
  const requests = [];
  const jobsByDeclaration = new Map();
  return {
    requests,
    add(spec) {
      requests.push(spec);
      const initial = jobsByDeclaration.get(spec.declarationKey);
      const next = { ...initial, ...spec, id: initial?.id ?? `native-fixture-${jobsByDeclaration.size + 1}` };
      jobsByDeclaration.set(spec.declarationKey, next);
      return { job: next };
    },
  };
}

test('config merges native entries and refuses an existing unrelated agent or workspace', t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  assert.equal(config.agents.entries.main.subagents.requireAgentId, true);
  assert.deepEqual(config.agents.entries.main.subagents.allowAgents, ['editor', CMO_ID]);
  assert.deepEqual(config.agents.entries[CMO_ID].tools.allow, [EDITORIAL_TOOL]);
  assert.deepEqual(config.agents.entries.editor.tools.alsoAllow, [SUPERVISOR_TOOL]);
  assert.deepEqual(config.plugins.allow, ['slack', PLUGIN_ID]);
  assert.equal(config.plugins.entries.slack.enabled, true);
  assert.deepEqual(config.bindings, [{ agentId: 'main', match: { channel: 'slack' } }]);
  assert.deepEqual(configureCmo(config, settings), config);
  assert.throws(() => configureCmo({ agents: { defaults: { workspace: settings.workspace } } }, settings), /separate/);
  assert.throws(() => configureCmo({ agents: { list: [] } }, settings), /legacy/);
  assert.throws(() => configureCmo({ agents: { entries: { [CMO_ID]: { name: 'Other existing agent' } } } }, settings), /conflicts/);
});

test('installer preserves native declaration identity, delivery restrictions and disabled defaults', async t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  const cron = cronRegistrar();
  const first = await installCmoCron(config, cron.add);
  const second = await installCmoCron(config, cron.add);
  assert.deepEqual(first, second);
  assert.deepEqual(readCronBindings(settings.cronBindingsPath), first);
  assert.equal(Object.keys(first).length, 5);
  for (const request of cron.requests.slice(0, 5)) {
    assert.equal(request.enabled, false);
    assert.equal(request.agentId, CMO_ID);
    assert.equal(request.sessionTarget, 'isolated');
    assert.deepEqual(request.delivery, { mode: 'none' });
    assert.deepEqual(request.payload.toolsAllow, [EDITORIAL_TOOL]);
  }
  assert.ok(cron.requests.slice(5).every(request => !Object.hasOwn(request, 'enabled')));
});

test('delegated runtime only serves a matching host receipt and records actual SQLite usage and timing', async t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  const { hooks, tools, terminal } = register(config);
  const spawn = hooks.get('before_tool_call');
  const task = { toolName: 'sessions_spawn', params: { agentId: CMO_ID, task: 'Inspect the offline queue' } };
  const parent = trustedUser(delegate);
  assert.equal(spawn(task, { ...parent, channelId: 'CUNTRUSTED' }).block, true);
  assert.equal(spawn({ ...task, params: { ...task.params, model: 'other/model' } }, parent).block, true);
  assert.equal(spawn(task, { ...parent, requester: { ...parent.requester, senderIsOwner: false } }).block, true);
  const native = spawn({ ...task, params: { ...task.params, context: 'fork', thread: true } },
    { ...parent, channelId: 'channel:' + delegate.conversationId }).params;
  assert.equal(native.runtime, 'subagent');
  assert.equal(native.context, 'isolated');
  assert.equal(native.thread, false);
  assert.equal(native.completionTarget, 'parent');
  const ctx = { agentId: CMO_ID, runId: 'fixture-child', sessionKey: 'agent:cmo-nori:subagent:fixture-child', assertInvocationCurrent() {} };
  const editor = tools.get(EDITORIAL_TOOL).create(ctx);
  assert.ok(editor);
  await assert.rejects(editor.execute('early', { action: 'status' }), /authority/);
  hooks.get('subagent_spawned')({
    agentId: CMO_ID, runId: ctx.runId, childSessionKey: ctx.sessionKey, label: native.label,
    mode: 'run', threadRequested: false,
  }, { requesterSessionKey: parent.sessionKey });
  assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
  assert.equal(readStatus(settings.dbPath).runs[0].outcome, 'running');
  await assert.rejects(editor.execute('forged', { action: 'status', actor: host }), /Invalid fields/);
  assert.equal((await editor.execute('status', { action: 'status' })).details.connection, 'account_not_bound');
  runAction(settings.dbPath, 'set_account', { accountId: '123', reason: 'Fixture account' }, host);
  const bound = (await editor.execute('status', { action: 'status' })).details;
  assert.equal(bound.connection, 'attended_access');
  assert.equal(bound.sessionCheck, 'not_performed');
  assert.equal(bound.lastScanAt, null);
  assert.equal(bound.pauseReason, null);
  hooks.get('llm_output')({ runId: ctx.runId, usage: { input: 30, cacheRead: 10, cacheWrite: 2, output: 0 } }, ctx);
  hooks.get('llm_output')({ runId: ctx.runId, usage: { input: 6, cacheRead: 0, output: 7 } }, ctx);
  assert.equal(spawn({ toolName: 'exec', params: { command: 'echo unsafe' } }, ctx).block, true);
  terminal({ stream: 'lifecycle', runId: ctx.runId, agentId: CMO_ID, sessionKey: ctx.sessionKey, data: { phase: 'end', executionSettled: true } });
  await Promise.resolve();
  const [stored] = readStatus(settings.dbPath).runs;
  assert.equal(stored.job, 'delegation');
  assert.equal(stored.outcome, 'success');
  assert.deepEqual(stored.usage, { input: 48, cached: 10, output: 7 });
  assert.ok(stored.durationMs >= 0);
  await assert.rejects(editor.execute('after', { action: 'status' }), /authority/);
});

test('cron provenance and supervisor binding are both rechecked; offline checks can succeed', async t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  const cron = cronRegistrar();
  const bindings = await installCmoCron(config, cron.add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'measurement');
  const { hooks, tools, terminal } = register(config);
  const sessionKey = `agent:cmo-nori:cron:${jobId}:run:fixture`;
  const ctx = { agentId: CMO_ID, runId: 'fixture-cron', jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
    inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey },
  };
  assert.equal((await hooks.get('before_agent_run')({}, { ...ctx, inputProvenance: { kind: 'external_user' } })).outcome, 'block');
  assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
  const editor = tools.get(EDITORIAL_TOOL).create(ctx);
  const result = await editor.execute('status', { action: 'status', section: 'dueMetrics' });
  assert.deepEqual(result.details.rows, []);
  assert.equal(result.details.connection, 'account_not_bound');
  terminal({ stream: 'lifecycle', runId: ctx.runId, data: { phase: 'end', executionSettled: true } });
  await Promise.resolve();
  assert.equal(readStatus(settings.dbPath).runs[0].outcome, 'success');
  assert.equal(readStatus(settings.dbPath).runs[0].usage.input, null);

  const supervisorCtx = trustedUser(supervisor);
  const supervise = tools.get(SUPERVISOR_TOOL);
  assert.equal(supervise.create({ ...supervisorCtx, nativeChannelId: 'CFORGED' }), null);
  const bound = supervise.create(supervisorCtx);
  assert.equal((await bound.execute('pause', { action: 'pause', reason: 'Review requested' })).details.paused, true);
  await assert.rejects(bound.execute('resume', { action: 'resume', reason: 'Forged' }), /Invalid CMO editorial action/);
  config.plugins.entries[PLUGIN_ID].config.supervisors.shift();
  await assert.rejects(bound.execute('revoked', { action: 'pause', reason: 'Revoked' }), /authority/);
  assert.equal(readStatus(settings.dbPath).paused, true);
});

test('real SQLite status bounds model context and validates weekly evidence fields', async t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  const cron = cronRegistrar();
  const bindings = await installCmoCron(config, cron.add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'weekly_review');
  const posts = Array.from({ length: 11 }, (_, i) => ({
    id: String(i + 1000), text: 'body '.repeat(6000), isQuote: true,
    author: { id: '100' }, quotedTweet: { id: '200', text: 'quote '.repeat(5000), author: { id: '101' } },
  }));
  runAction(settings.dbPath, 'import_posts', {
    accountId: '100', source: 'fixture', envelope: { schema_version: '1', ok: true, data: posts },
  }, host);
  const { hooks, tools } = register(config);
  const sessionKey = `agent:cmo-nori:cron:${jobId}`;
  const ctx = { agentId: CMO_ID, runId: 'fixture-weekly', jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
    inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey },
  };
  assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
  const editor = tools.get(EDITORIAL_TOOL).create(ctx);
  const first = await editor.execute('page-1', { action: 'status', section: 'leads' });
  assert.equal(first.details.rows.length, 5);
  assert.equal(first.details.nextOffset, 5);
  assert.ok(first.content[0].text.length < 5000);
  const third = await editor.execute('page-3', { action: 'status', section: 'leads', offset: 10 });
  assert.equal(third.details.rows.length, 1);
  assert.equal(third.details.nextOffset, null);
  // Move the original posts off the 100-row recent list while retaining their exact IDs.
  runAction(settings.dbPath, 'import_posts', { accountId: '100', source: 'later posts',
    envelope: { schema_version: '1', ok: true, data: Array.from({ length: 100 }, (_, i) => ({
      id: String(i + 2000), text: 'Newer', author: { id: '101' },
    })) } }, host);
  const detail = await editor.execute('detail', { action: 'status', section: 'leads', accountId: '100', postId: '1002' });
  assert.equal(detail.details.lead.quoteId, '200');
  assert.ok(detail.details.lead.quoteBody.length < 2000);
  const weekly = { action: 'weekly_review', week: '2026-01-05', experiment: 'Format', hypothesis: 'Replay helps', successMeasure: 'Replies', previousOutcome: 'Baseline' };
  await assert.rejects(editor.execute('wrong-schema', { ...weekly, evidence: 'invalid' }), /invalid_review_evidence/);
  await editor.execute('weekly', { ...weekly, evidence: ['Synthetic observation'] });
  const [stored] = readStatus(settings.dbPath).weekly;
  assert.deepEqual(stored.evidence, ['Synthetic observation']);
  assert.equal(stored.previousOutcome, 'Baseline');
});

const memberChannel = {
  workspaceId: 'TSYNTHETIC1', channelId: 'CMARKETING1', agentId: 'main',
  accountId: 'operations', botTokenEnvVar: 'NORI_CMO_FIXTURE_SLACK_TOKEN',
};
const member = { ...delegate, conversationId: memberChannel.channelId, senderId: 'UMEMBER1234' };

function slackFixtures(t) {
  const before = process.env[memberChannel.botTokenEnvVar];
  process.env[memberChannel.botTokenEnvVar] = 'xoxb-cmo-synthetic';
  t.after(() => {
    if (before === undefined) delete process.env[memberChannel.botTokenEnvVar];
    else process.env[memberChannel.botTokenEnvVar] = before;
  });
  const state = { members: [member.senderId], calls: [], team: memberChannel.workspaceId,
    workspace: memberChannel.workspaceId, apiFailure: false, isPrivate: true };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const method = new URL(url).pathname.split('/').at(-1);
    state.calls.push(method);
    assert.equal(options.headers.authorization, 'Bearer xoxb-cmo-synthetic');
    if (state.apiFailure) return Response.json({ ok: false, error: 'service_unavailable' });
    if (method === 'auth.test') {
      return Response.json({ ok: true, team_id: state.team, user_id: 'USYNTHBOT1', bot_id: 'BSYNTHBOT1' });
    }
    if (method === 'conversations.info') {
      assert.equal(options.body.get('channel'), memberChannel.channelId);
      return Response.json({ ok: true, channel: { id: memberChannel.channelId, context_team_id: state.workspace,
        is_private: state.isPrivate, is_member: true, is_archived: false, is_im: false, is_mpim: false } });
    }
    assert.equal(method, 'conversations.members');
    assert.equal(options.body.get('channel'), memberChannel.channelId);
    return Response.json({ ok: true, members: state.members });
  });
  return state;
}

function memberContexts(identity = member) {
  const user = trustedUser(identity);
  const runId = 'fixture-slack-' + identity.senderId;
  const sessionId = 'fixture-native-session';
  const context = {
    ...user, runId, sessionId, senderIsOwner: false,
    requester: { ...user.requester, senderIsOwner: false },
    inputProvenance: { kind: 'external_user' },
  };
  return {
    context,
    source: {
      ...context, channel: 'slack', messageProvider: 'slack', accountId: identity.accountId,
      chatId: identity.conversationId, senderId: identity.senderId,
      channelContext: { sender: { id: identity.senderId },
        chat: { id: identity.conversationId, workspaceId: memberChannel.workspaceId } },
    },
  };
}

test('Slack members use only the CMO delegation and supervision scopes and can correct and pause through SQLite', async t => {
  const state = slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  assert.deepEqual(config.agents.entries.main.tools, { alsoAllow: [SUPERVISOR_TOOL, DELEGATE_TOOL] });
  const channels = config.channels.slack.accounts.operations.channels;
  assert.deepEqual(channels['*'], { tools: { allow: ['automations'] }, requireMention: true,
    toolsBySender: { 'id:USPECIFIC1': { allow: ['automations'] } } });
  assert.deepEqual(channels.CDEVELOPMENT, { users: ['*'], requireMention: false });
  assert.deepEqual(channels[memberChannel.channelId].tools.allow, ['automations', DELEGATE_TOOL, SUPERVISOR_TOOL]);
  assert.deepEqual(channels[memberChannel.channelId].toolsBySender['id:USPECIFIC1'].allow,
    ['automations', DELEGATE_TOOL, SUPERVISOR_TOOL]);
  assert.deepEqual(config.agents.entries[CMO_ID].tools.sandbox.tools.allow, [EDITORIAL_TOOL]);
  assert.deepEqual(configureCmo(config, settings), config);
  assert.deepEqual(config.agents.entries.main.subagents.allowAgents, ['editor']);
  assert.deepEqual(config.agents.entries[CMO_ID].sandbox, {
    backend: 'docker', mode: 'all', scope: 'session', workspaceAccess: 'ro',
  });
  assert.throws(() => hostConfig({ ...settings, slackMemberChannels: [{ ...memberChannel, channelId: '*' }] }), /Invalid CMO/);

  let child;
  const { hooks, tools } = register(config, { launch: async request => {
    request.assertCurrent();
    assert.deepEqual(request.toolsAlsoAllow, [EDITORIAL_TOOL]);
    assert.equal(request.deliver, false);
    assert.equal(request.lane, 'subagent');
    child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey,
      sandboxed: true, assertInvocationCurrent() {} };
    assert.equal(await hooks.get('before_agent_run')({}, child), undefined);
    return { runId: child.runId, sessionKey: child.sessionKey };
  } });
  const { context, source } = memberContexts();
  const spawn = hooks.get('before_tool_call');
  const act = hooks.get('before_agent_run');
  const task = { action: 'delegate', task: 'Inspect CMO queue' };
  const direct = { toolName: 'sessions_spawn', params: { agentId: CMO_ID, task: task.task } };
  const supervise = tools.get(SUPERVISOR_TOOL);
  const delegateTool = tools.get(DELEGATE_TOOL).create(context);
  assert.ok(supervise.create(context), 'optional tool is visible during native tool-surface assembly');
  assert.equal(spawn(direct, context).block, true);
  await assert.rejects(delegateTool.execute('unbound', { task: task.task }), /current member/);
  await assert.rejects(supervise.create(context).execute('unbound', { action: 'status' }), /authority/);
  assert.equal(state.calls.length, 0);
  await act({}, source);
  const sandbox = config.agents.entries[CMO_ID].sandbox;
  sandbox.mode = 'off';
  await assert.rejects(delegateTool.execute('unsandboxed', { task: task.task }), /sandbox is unavailable/);
  assert.equal(child, undefined);
  sandbox.mode = 'all';
  state.calls.length = 0;
  const { details: accepted } = await delegateTool.execute('delegate', { task: task.task });
  assert.equal(accepted.status, 'accepted');
  assert.match(accepted.childSessionKey, /^agent:cmo-nori:subagent:cmo-member-/);
  assert.deepEqual(state.calls, ['auth.test', 'conversations.info', 'conversations.members',
    'auth.test', 'conversations.info', 'conversations.members']);
  assert.equal(spawn({ ...direct, params: { ...direct.params, agentId: 'editor' } }, trustedUser(delegate)), undefined);
  assert.equal(tools.get(EDITORIAL_TOOL).create(context), null);

  const edit = tools.get(EDITORIAL_TOOL).create(child);
  const { details: draft } = await edit.execute('draft', {
    action: 'create_draft', kind: 'original', sourceUrl: 'https://public.example.invalid/mvp',
    body: 'Initial review', audience: 'Developers', cta: 'Check the fixture',
  });
  const control = supervise.create(context);
  const corrected = await control.execute('correct', {
    action: 'correct_draft', draftId: draft.id, expectedVersion: 1, body: 'Corrected review', reason: 'Check facts',
  });
  assert.equal(corrected.details.version, 2);
  assert.equal((await control.execute('pause', { action: 'pause', reason: 'Source is being checked' })).details.paused, true);
  const audit = readStatus(settings.dbPath).audit;
  assert.ok(audit.some(row => row.action === 'correct_draft' && row.actor === 'slack:TSYNTHETIC1:UMEMBER1234'));
  assert.equal(state.calls.length, 15);
  const repeated = await delegateTool.execute('repeat', { task: task.task });
  assert.deepEqual(repeated.details, {
    status: 'already_submitted', outcome: 'running', runId: accepted.runId, childSessionKey: accepted.childSessionKey,
  });
  assert.equal(readStatus(settings.dbPath).runs[0].actor, 'slack:TSYNTHETIC1:UMEMBER1234');
  await assert.rejects(delegateTool.execute('while-paused', { task: 'New task when paused' }), /CMO is paused/);

  state.members = [];
  await assert.rejects(delegateTool.execute('after-leaving', { task: task.task }), /current member/);
  await assert.rejects(control.execute('after-leaving', { action: 'pause', reason: 'Unauthorized' }), /authority/);
  await assert.rejects(edit.execute('child-after-leaving', { action: 'status' }), /authority/);
  assert.equal(readStatus(settings.dbPath).pauseReason, 'Source is being checked');
});

test('Slack workspace, API and native requester mismatches fail closed without affecting explicit owner access', async t => {
  const state = slackFixtures(t);
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel] };
  const { hooks, tools } = register(hostConfig(settings));
  const spawn = hooks.get('before_tool_call');
  const act = hooks.get('before_agent_run');
  const task = { toolName: 'sessions_spawn', params: { agentId: CMO_ID, task: 'Inspect CMO queue' } };
  const { context, source } = memberContexts();
  const control = tools.get(SUPERVISOR_TOOL).create(context);
  const delegateTool = tools.get(DELEGATE_TOOL).create(context);
  for (const invalid of [
    { ...source, channelContext: { chat: { id: source.chatId, workspaceId: 'TOTHERSYNTH' } } },
    { ...source, trigger: 'event', inputProvenance: { kind: 'internal_system' } },
    { ...source, accountId: 'other-account' },
  ]) {
    await act({}, invalid);
    await assert.rejects(delegateTool.execute('invalid-source', { task: task.params.task }), /current member/);
    await assert.rejects(control.execute('invalid-source', { action: 'status' }), /authority/);
  }
  assert.equal(state.calls.length, 0);
  await act({}, source);
  for (const changes of [{ team: 'TOTHERSYNTH' }, { workspace: 'TOTHERSYNTH' }, { apiFailure: true }, { isPrivate: false }]) {
    Object.assign(state, changes);
    await assert.rejects(delegateTool.execute('invalid-workspace', { task: task.params.task }), /current member/);
    await assert.rejects(control.execute('invalid-workspace', { action: 'status' }), /authority/);
    Object.assign(state, { team: memberChannel.workspaceId, workspace: memberChannel.workspaceId, apiFailure: false, isPrivate: true });
  }
  const unlisted = memberContexts({ ...member, senderId: 'UOUTSIDER123' });
  await act({}, unlisted.source);
  await assert.rejects(tools.get(DELEGATE_TOOL).create(unlisted.context).execute('nonmember',
    { task: task.params.task }), /current member/);
  assert.equal(spawn(task, trustedUser(delegate)).params.agentId, CMO_ID);
});


test('disabled or omitted CMO adds no generic Slack delegation capability', t => {
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], sandbox: { backend: 'ssh' } };
  const config = hostConfig(settings);
  assert.equal(config.agents.entries[CMO_ID].sandbox.backend, 'ssh');
  assert.equal(config.agents.entries[CMO_ID].sandbox.workspaceAccess, 'ro');
  assert.equal(config.plugins.entries[PLUGIN_ID].enabled, true);
  config.plugins.entries[PLUGIN_ID].enabled = false;
  const { tools } = register(config);
  const { context } = memberContexts();
  assert.equal(tools.get(DELEGATE_TOOL).create(context), null);
  const { allow } = config.channels.slack.accounts.operations.channels[memberChannel.channelId].tools;
  assert.deepEqual(allow, ['automations', DELEGATE_TOOL, SUPERVISOR_TOOL]);
  delete config.plugins.entries[PLUGIN_ID];
  assert.equal(tools.get(DELEGATE_TOOL).create(context), null);
  assert.ok(!allow.includes('sessions_spawn'));
});
