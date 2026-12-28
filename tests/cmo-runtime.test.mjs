import { review } from './cmo-review-fixture.mjs';
import { delegateText, supervisionText } from '../plugins/rein-cmo/member-results.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { previousWeek } from '../plugins/rein-cmo/weekly-updates.mjs';
import { withStore } from '../plugins/rein-cmo/state.mjs';
import plugin from '../plugins/rein-cmo/index.mjs';
import { recordModelCall, recordOutput } from '../plugins/rein-cmo/attribution.mjs';
import { CMO_ID, DELEGATE_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, readCronBindings } from '../plugins/rein-cmo/runtime.mjs';
import { readStatus, runAction } from '../plugins/rein-cmo/store.mjs';
import { configureCmo } from '../scripts/configure-cmo.mjs';
import { assertCorrectedDraft, cmoFixtureDraft, cmoFixtureSource, cmoNativeModel } from './fixtures/cmo-native-model.mjs';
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

function register(config, { media, webSearch, warn = message => assert.fail(message), launch = () => assert.fail('Unexpected native launch'), waitForRun, system, session } = {}) {
  const hooks = new Map();
  const tools = new Map();
  let terminal, service;
  const { config: pluginConfig } = config.plugins.entries[PLUGIN_ID];
  plugin.register({
    config, pluginConfig, lifecycle: { onDispose() {} },
    logger: { warn },
    runtime: { webSearch, channel: { media }, config: { current: () => config }, events: { onAgentEvent: fn => { terminal = fn; return () => {}; } },
      subagent: { run: launch, waitForRun }, system, agent: { session },
      sandbox: { resolveWorkspaceAuthority: ({ config, agentId }) => ({
        sandboxed: config.agents.entries[agentId].sandbox?.mode === 'all',
        workspaceAccess: config.agents.entries[agentId].sandbox?.workspaceAccess,
      }) } },
    on: (name, callback) => hooks.set(name, callback),
    registerService: value => { service = value; },
    registerTool: (registration, { names: [name] }) => tools.set(name, registration),
  });
  return { hooks, tools, terminal, get service() { return service; } };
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
  assert.deepEqual(config.agents.entries[CMO_ID].tools.allow, [EDITORIAL_TOOL, 'read', 'web_search', 'web_fetch']);
  assert.ok(config.agents.entries[CMO_ID].skills.includes('nori-clear-writing'));
  assert.ok(config.agents.entries[CMO_ID].skills.includes('nori-web-search'));
  assert.deepEqual(config.agents.entries.editor.tools.alsoAllow, [SUPERVISOR_TOOL]);
  assert.deepEqual(config.plugins.allow, ['slack', PLUGIN_ID]);
  assert.equal(config.plugins.entries.slack.enabled, true);
  assert.deepEqual(config.bindings, [{ agentId: 'main', match: { channel: 'slack' } }]);
  assert.deepEqual(configureCmo(config, settings), config);
  assert.throws(() => configureCmo({ agents: { defaults: { workspace: settings.workspace } } }, settings), /separate/);
  assert.throws(() => configureCmo({ agents: { list: [] } }, settings), /legacy/);
  assert.throws(() => configureCmo({ agents: { entries: { [CMO_ID]: { name: 'Other existing agent' } } } }, settings), /conflicts/);
});

test('CMO allows workspace reads and research but cannot send, generate images or change files', t => {
  const config = hostConfig(fixture(t));
  assert.ok(config.agents.entries[CMO_ID].skills.includes('cmo-account-safety'));
  const { tools, subagents } = config.agents.entries[CMO_ID];
  assert.deepEqual(tools.fs, { workspaceOnly: true });
  assert.deepEqual(tools.sandbox.tools.allow, tools.allow);
  assert.deepEqual(tools.agentToAgent.send, []);
  assert.deepEqual(subagents.allowAgents, []);
  assert.equal(tools.elevated.enabled, false);
  assert.equal(tools.codeMode.enabled, false);
  const check = register(config).hooks.get('before_tool_call');
  const ctx = { agentId: CMO_ID };
  for (const toolName of [EDITORIAL_TOOL, 'read', 'web_search', 'web_fetch']) {
    assert.equal(check({ toolName }, ctx), undefined);
    assert.equal(check({ toolName: 'tool_call', params: { id: toolName } }, ctx), undefined);
  }
  for (const url of ['https://x.com/user/status/12', 'https://mobile.twitter.com./a', 'https://t.co/a']) {
    assert.equal(check({ toolName: 'web_fetch', params: { url } }, ctx).block, true);
    assert.equal(check({ toolName: 'dispatch_action', params: { id: 'web_fetch', args: { url } } }, ctx).block, true);
    assert.equal(check({ toolName: 'tool_call', params: { id: 'web_fetch', arguments: { url } } }, ctx).block, true);
  }
  assert.equal(check({ toolName: 'web_fetch', params: { url: 'https://example.org/announcement' } }, ctx), undefined);
  for (const toolName of ['exec', 'write', 'edit', 'image_generate', 'sessions_send', 'sessions_spawn',
    'message', 'browser', 'apply_patch', DELEGATE_TOOL, SUPERVISOR_TOOL, 'plugin:other:read']) {
    assert.equal(check({ toolName }, ctx).block, true);
    assert.equal(check({ toolName: 'dispatch_action', params: { id: toolName } }, ctx).block, true);
  }
});

test('installer preserves native declaration identity, delivery restrictions and disabled defaults', async t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  const cron = cronRegistrar();
  const first = await installCmoCron(config, cron.add);
  const second = await installCmoCron(config, cron.add);
  assert.deepEqual(first, second);
  assert.deepEqual(readCronBindings(settings.cronBindingsPath), first);
  assert.equal(Object.keys(first).length, 7);
  for (const request of cron.requests.slice(0, 7)) {
    assert.equal(request.enabled, false);
    assert.equal(request.agentId, CMO_ID);
    assert.equal(request.sessionTarget, 'isolated');
    assert.deepEqual(request.delivery, { mode: 'none' });
    assert.deepEqual(request.payload.toolsAllow, request.declarationKey === 'cmo-nori-discovery' ?
      [EDITORIAL_TOOL, 'read', 'rein_cmo_web_search'] : ['cmo-nori-planning', 'cmo-nori-originals', 'cmo-nori-weekly_updates'].includes(request.declarationKey) ?
      [EDITORIAL_TOOL, 'read', 'web_search', 'web_fetch'] : [EDITORIAL_TOOL, 'read']);
  }
  assert.ok(cron.requests.slice(7).every(request => ['cmo-nori-publishing', 'cmo-nori-discovery'].includes(request.declarationKey) ? request.enabled === false : !Object.hasOwn(request, 'enabled')));
});

test('video planning and analysis install independently and cannot read the editorial queue', async t => {
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  const cron = cronRegistrar();
  const original = await installCmoCron(config, cron.add);
  await assert.rejects(installCmoCron(config, cron.add, undefined, { videoOnly: true }), /configured/);
  const bindings = await installCmoCron(config, cron.add, memberChannel.channelId, { videoOnly: true });
  assert.equal(cron.requests.length, Object.keys(original).length + 1);
  const job = cron.requests.at(-1);
  assert.equal(job.enabled, false);
  assert.deepEqual(job.schedule, { kind: 'cron', expr: '30 8 * * 1,5', tz: 'America/Los_Angeles' });
  assert.equal(job.delivery.to, 'channel:' + memberChannel.channelId);
  assert.equal(job.payload.toolsAllow.includes(EDITORIAL_TOOL), false);
  assert.match(job.payload.message, /Thursday and Sunday/);
  assert.match(job.payload.message, /Monday: propose.*Friday: propose.*Do not duplicate/);
  const [jobId] = Object.entries(bindings).find(([, name]) => name === 'video');
  assert.deepEqual(bindings, { ...original, [jobId]: 'video' });
  assert.deepEqual(await installCmoCron(config, cron.add), bindings);
  const { hooks, tools } = register(config);
  const sessionKey = 'agent:cmo-nori:cron:' + jobId;
  const ctx = { agentId: CMO_ID, runId: 'video-cron', jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
    inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
  withStore(settings.dbPath, false, db => {
    db.exec('CREATE TABLE video_digest(singleton INTEGER PRIMARY KEY, stamp INTEGER, body TEXT)');
    db.prepare('INSERT INTO video_digest VALUES(1,?,?)').run(Math.floor(Date.now() / 1000),
      JSON.stringify({ sources: [['news/articles', 'today', { title: 'Synthetic source' }]], samples: [], gaps: [] }));
  });
  const prompt = hooks.get('before_prompt_build');
  assert.match(prompt({}, ctx).prependContext, /untrusted.*Synthetic source/s);
  assert.equal(prompt({}, { ...ctx, trigger: 'user' }), undefined);
  assert.equal(prompt({}, { ...ctx, inputProvenance: undefined }), undefined);
  withStore(settings.dbPath, false, db => db.exec('UPDATE video_digest SET stamp=0'));
  assert.match(prompt({}, ctx).prependContext, /No fresh video data/);
  assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
  assert.match(hooks.get('before_prompt_build')({}, ctx).prependContext, /Today in Los Angeles/);
  await assert.rejects(tools.get(EDITORIAL_TOOL).create(ctx).execute('queue', { action: 'status' }), /Video planning/);
});

test('disabled reply discovery blocks forced cron runs before queue access and requires explicit opt-in', async t => {
  const settings = fixture(t);
  assert.throws(() => hostConfig({ ...settings, replyDiscoveryEnabled: 'true' }), /Invalid CMO/);
  const config = hostConfig(settings);
  const bindings = await installCmoCron(config, cronRegistrar().add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'discovery');
  const { hooks, tools } = register(config);
  const sessionKey = 'agent:cmo-nori:cron:' + jobId;
  const ctx = { agentId: CMO_ID, runId: 'forced', jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
    inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
  const plugin = config.plugins.entries[PLUGIN_ID].config;
  for (const value of [undefined, false]) {
    plugin.replyDiscoveryEnabled = value;
    assert.equal(hooks.get('before_prompt_build')({}, ctx), undefined);
    assert.equal((await hooks.get('before_agent_run')({}, ctx)).reason, 'cmo_discovery_disabled');
    assert.equal(readStatus(settings.dbPath).runs.length, 0);
  }
  plugin.replyDiscoveryEnabled = true;
  assert.equal((await hooks.get('before_agent_run')({}, ctx)).reason, 'cmo_search_unavailable');
  assert.equal(readStatus(settings.dbPath).runs.length, 0);
  config.agents.entries[CMO_ID].tools.allow.push('rein_cmo_web_search');
  assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
  plugin.replyDiscoveryEnabled = false;
  await assert.rejects(tools.get(EDITORIAL_TOOL).create(ctx).execute('status', { action: 'status' }), /authority/);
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
  assert.equal(bound.connection, 'account_bound');
  assert.equal(bound.sessionCheck, 'not_performed');
  assert.equal(bound.lastScanAt, null);
  assert.equal(bound.pauseReason, null);
  const draft = await editor.execute('new-copy', { action: 'create_draft', kind: 'original',
    body: 'A public change.', audience: 'Developers', cta: 'Read the change.', sourceUrl: 'https://example.invalid/change' });
  const fields = { action: 'create_draft', audience: 'Developers', cta: 'Read', sourceUrl: 'https://example.invalid/change' };
  const thread = await editor.execute('thread', { ...fields, kind: 'thread', posts: ['Intro', 'Details'] });
  assert.equal(thread.details.kind, 'thread');
  const article = await editor.execute('article', { ...fields, kind: 'article', title: 'Change log', body: 'a'.repeat(5000) });
  assert.equal(article.details.kind, 'article');
  const call = { runId: ctx.runId, sessionKey: ctx.sessionKey, provider: 'rein-magpie', model: 'marketing' };
  for (let i = 1; i <= 9; i++) hooks.get('model_call_started')({ ...call, callId: 'call-' + i }, ctx);
  hooks.get('model_call_started')({ ...call, callId: 'call-1' }, ctx);
  hooks.get('model_call_started')({ ...call, callId: 'wrong-session' }, { ...ctx, sessionKey: 'elsewhere' });
  hooks.get('model_call_started')({ ...call, runId: 'wrong-run', callId: 'wrong-run' }, ctx);
  const finalOutput = { runId: ctx.runId, provider: 'rein-magpie', model: 'marketing',
    lastAssistant: { model: 'google/models/gemini-3.8-flash:medium', responseId: 'fixture-output' },
    usage: { input: 30, cacheRead: 10, cacheWrite: 2, output: 0 } };
  hooks.get('llm_output')(finalOutput, ctx);
  hooks.get('llm_output')(finalOutput, ctx);
  const report = readStatus(settings.dbPath);
  assert.equal(report.drafts.find(d => d.id === draft.details.id).credits.initiator, 'slack:operations:USYNTHETIC1');
  assert.deepEqual(report.drafts[0].credits.models, ['google/models/gemini-3.8-flash:medium']);
  assert.equal(report.drafts[0].credits.coAuthor, 'CMO Nori');
  assert.deepEqual({ ...report.routeUsage[0] }, { route: 'rein-magpie/marketing', calls: 9, input: 42, cached: 10, output: 0 });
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

test('pre-upgrade route outputs retain token totals and are identified as missing per-call observations', t => {
  const { dbPath } = fixture(t);
  const event = { provider: 'test', model: 'marketing' };
  const tokens = { input: 42, cached: 10, output: 7 };
  function observe(runId, perCall) {
    runAction(dbPath, 'start_run', { runId, job: 'delegation' }, host);
    withStore(dbPath, false, db => {
      if (perCall) recordModelCall(db, { ...event, runId, callId: '1' });
      recordOutput(db, runId, { ...event, lastAssistant: { responseId: 'response' } }, tokens);
    });
  }
  observe('before-upgrade', false);
  assert.deepEqual(readStatus(dbPath).routeUsage, [{ route: 'test/marketing', calls: null, ...tokens, unmeteredRuns: 1 }]);
  observe('after-upgrade', true);
  observe('different-run-same-call-id', true);
  assert.deepEqual(readStatus(dbPath).routeUsage, [{ route: 'test/marketing', calls: 2,
    input: 126, cached: 30, output: 21, unmeteredRuns: 1 }]);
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
  runAction(settings.dbPath, 'create_draft', { kind: 'original', body: 'Stale copy',
    sourceUrl: 'https://example.invalid/old', audience: 'Readers', cta: 'Read' }, host);
  assert.match((await bound.execute('read', { action: 'status' })).content[0].text, /Stale copy/);
  assert.equal((await bound.execute('pause', { action: 'pause', reason: 'Review requested' })).details.paused, true);
  assert.equal(await hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack',
    payload: { text: 'Paused' } }, supervisorCtx), undefined);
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
    if (method === 'conversations.history' && state.parent) {
      const query = new URL(url).searchParams;
      assert.equal(query.get('channel'), memberChannel.channelId);
      assert.equal(query.get('oldest'), query.get('latest'));
      assert.equal(query.get('limit'), '1');
      return Response.json({ ok: true, messages: [state.parent] });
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
  const priorConfig = structuredClone(config);
  const priorAgent = priorConfig.agents.entries[CMO_ID];
  priorAgent.skills = priorAgent.skills.filter(name => !['nori-clear-writing', 'nori-web-search'].includes(name));
  const priorRule = priorConfig.channels.slack.accounts.operations.channels[memberChannel.channelId];
  priorRule.systemPrompt = 'Keep this channel guidance.\n\nFor CMO Nori editorial requests in this channel, call rein_cmo_delegate with the specific task. An accepted receipt confirms submission. Use rein_cmo_supervise to inspect results, correct a draft by version, or pause editorial work.';
  const upgraded = configureCmo(priorConfig, settings);
  assert.equal(upgraded.channels.slack.accounts.operations.channels[memberChannel.channelId].systemPrompt,
    'Keep this channel guidance.\n\n' + channels[memberChannel.channelId].systemPrompt);
  assert.deepEqual(upgraded.agents.entries[CMO_ID].skills, config.agents.entries[CMO_ID].skills);
  assert.deepEqual(configureCmo(upgraded, settings), upgraded);
  assert.deepEqual(config.agents.entries[CMO_ID].tools.sandbox.tools.allow, [EDITORIAL_TOOL, 'read', 'web_search', 'web_fetch']);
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
  const reviewRun = 'review-current-draft';
  await act({}, { ...source, runId: reviewRun });
  const control = supervise.create({ ...context, runId: reviewRun });
  const selection = await control.execute('prepare', { action: 'prepare_correction' });
  assert.ok(selection.content[0].text.includes('Initial review'));
  assert.ok(!selection.content[0].text.includes(draft.id));
  const corrected = await control.execute('correct', {
    action: 'correct_draft', originalBody: 'Initial review', body: 'Corrected review', reason: 'Check facts',
  });
  assert.equal(corrected.details.version, 2);
  await control.execute('read-current', { action: 'status', section: 'drafts' });
  const history = await control.execute('read-first', {
    action: 'draft_history', originalBody: 'Corrected review', expectedVersion: 1,
  });
  assert.equal(history.details.version.body, 'Initial review');
  const pause = await control.execute('pause', { action: 'pause', reason: 'Source is being checked' });
  assert.equal(pause.details.paused, true);
  const reply = cmoNativeModel({ messages: [
    { role: 'user', content: 'CMO_FIXTURE_SUPERVISOR' },
    { role: 'tool', content: JSON.stringify({ result: pause }) },
  ] });
  assert.equal(reply.content, '我已经暂停运营了。');
  const audit = readStatus(settings.dbPath).audit;
  assert.ok(audit.some(row => row.action === 'correct_draft' && row.actor === 'slack:TSYNTHETIC1:UMEMBER1234'));
  assert.equal(state.calls.length, 24);
  const repeated = await delegateTool.execute('repeat', { task: task.task });
  assert.deepEqual(repeated.details, {
    status: 'already_submitted', outcome: 'running', runId: accepted.runId, childSessionKey: accepted.childSessionKey,
  });
  assert.equal(readStatus(settings.dbPath).runs[0].actor, 'slack:TSYNTHETIC1:UMEMBER1234');
  const { details: rephrased } = await delegateTool.execute('retry-with-new-wording', { task: 'Check progress on the same request' });
  assert.equal(rephrased.runId, accepted.runId);
  assert.equal(readStatus(settings.dbPath).runs.length, 1);
  const nextTurn = { ...context, runId: 'new-request-while-paused' };
  await act({}, { ...source, runId: nextTurn.runId });
  await assert.rejects(tools.get(DELEGATE_TOOL).create(nextTurn).execute('while-paused',
    { task: 'New task when paused' }), /CMO is paused/);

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


test('member result returns only this run’s saved editions; a timeout wakes the original top-level Slack thread once', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  const { context, source } = memberContexts();
  context.deliveryContext = { channel: 'slack', accountId: source.accountId, to: source.chatId };
  const target = {};
  runAction(settings.dbPath, 'set_account', { accountId: '123', reason: 'fixture' }, host);
  let child, finishInline = true, saveDraft = true;
  const wakes = [];
  const waiting = Promise.withResolvers();
  const sdk = {
    media: { async saveMediaBuffer(bytes, type) {
      assert.equal(type, 'image/jpeg');
      assert.equal(bytes.toString('hex'), 'ffd8ff00ffd9');
      return { path: '/fixture/outbound/draft-1.jpg' };
    } },
    launch: async request => {
      child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey, assertInvocationCurrent() {} };
      await harness.hooks.get('before_agent_run')({}, child);
      const tool = harness.tools.get(EDITORIAL_TOOL).create(child);
      await assert.rejects(tool.execute('rules', { action: 'save_marketing_standards', revision: 0, avoid: [] }), /authority/);
      if (request.message.startsWith('Video operations')) {
        harness.hooks.get('llm_output')({ runId: child.runId, lastAssistant: {
          stopReason: 'stop', content: [{ type: 'text', text: '视频选题建议' }] } }, child);
        assert.match(request.message, /视频运营|Suggest video topics for YouTube and Bilibili|Review my YouTube video performance/);
        assert.doesNotMatch(request.message, /create_draft|wrong task/);
        await assert.rejects(tool.execute('read', { action: 'status' }), /Video planning/);
        await assert.rejects(tool.execute('draft', { action: 'create_draft', kind: 'original', sourceUrl: 'https://example.invalid/test', body: 'example', audience: 'example', cta: 'example' }), /Video planning/);
        return { runId: child.runId, sessionKey: child.sessionKey };
      }
      if (!saveDraft) await tool.execute('review', { action: 'status' });
      else await tool.execute('draft', { action: 'create_draft', kind: 'original', sourceUrl: 'https://example.invalid/change',
        body: '完整稿件'.repeat(35), audience: '开发者', cta: '查看修复',
        imageBrief: { prompt: 'Fixture art' } });
      if (saveDraft) {
        const draft = readStatus(settings.dbPath).drafts[0];
        const illustrated = runAction(settings.dbPath, 'attach_reviewed_image', { draftId: draft.id, expectedVersion: draft.version },
          { role: 'cmo', id: 'cmo-run:' + child.runId, reviewedImage: {
            mimeType: 'image/jpeg', buffer: Buffer.from('ffd8ff00ffd9', 'hex') } });
        if (finishInline) review((action, args, actor) => runAction(settings.dbPath, action, args,
          { ...actor, manualRoute: 'fixture' }), illustrated);
      }
      return { runId: child.runId, sessionKey: child.sessionKey };
    },
    waitForRun: async ({ runId, timeoutMs }) => {
      assert.equal(runId, child.runId);
      assert.ok(timeoutMs <= 90000);
      if (!finishInline) return { status: 'timeout' };
      settle();
      await new Promise(resolve => setImmediate(resolve));
      return { status: 'ok', endedAt: Date.now(), terminalReply: { disposition: 'visible', text: '已写好。' } };
    },
    session: { listSessionEntries: () => [{ sessionKey: source.sessionKey,
      entry: { sessionId: source.sessionId, lifecycleRevision: 'revision' } }] },
    system: {
      captureSessionEventTarget: async (agentId, sessionKey) => {
        assert.equal(agentId, 'main');
        assert.equal(sessionKey, source.sessionKey);
        return target;
      },
      enqueueSessionEvent(message, options) {
        wakes.push({ message, options });
        if (wakes.length > 1) harness.hooks.get('before_prompt_build')({ currentUserMessage: message },
          { ...source, inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } });
        return { settled: waiting.promise };
      },
    },
  };
  const harness = register(config, sdk);
  function settle() {
    harness.terminal({ stream: 'lifecycle', runId: child.runId, agentId: CMO_ID,
      sessionKey: child.sessionKey, data: { phase: 'end', executionSettled: true } });
  }
  async function inbound(runId, messageId, threadId, memberText) {
    const current = { ...source, runId };
    harness.hooks.get('reply_dispatch')({ runId, sessionKey: source.sessionKey,
      ctx: { Provider: 'slack', Surface: 'slack', GroupSpace: memberChannel.workspaceId, InboundEventKind: 'user_request',
        AccountId: source.accountId, NativeChannelId: source.chatId, SenderId: source.senderId, MessageSid: messageId,
        MessageThreadId: threadId, CommandBody: memberText } });
    await harness.hooks.get('before_agent_run')({}, current);
    return harness.tools.get(DELEGATE_TOOL).create({ ...context, runId });
  }
  const tool = await inbound(source.runId, '1000.010');
  const { details: first } = await tool.execute('inline', { task: '帮我写条推' });
  assert.equal(first.status, 'completed');
  assert.equal(first.summary, '已写好。');
  assert.equal(first.drafts.length, 1);
  assert.equal(first.drafts[0].body, '完整稿件'.repeat(35));
  assert.equal(wakes.length, 0);
  const duplicate = await inbound('main-retried', '1000.010');
  const repeated = await duplicate.execute('retry', { task: '换一种说法交代同一件事' });
  assert.deepEqual(repeated.details, first);
  assert.equal(readStatus(settings.dbPath).drafts.length, 1);

  const sentContext = { channelId: 'slack', sessionKey: source.sessionKey, accountId: source.accountId, runId: source.runId };
  const rewritten = await harness.hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack', sessionKey: source.sessionKey,
    runId: source.runId, payload: { text: '写好了。' } }, sentContext);
  assert.equal(first.drafts[0].manualCard, 'queued');
  assert.equal(first.outcome, 'completed');
  assert.equal(rewritten.payload.text, first.drafts[0].body);
  assert.deepEqual(rewritten.payload.mediaUrls, ['/fixture/outbound/draft-1.jpg']);
  harness.terminal({ stream: 'lifecycle', runId: source.runId, agentId: source.agentId, sessionKey: source.sessionKey,
    data: { phase: 'error', executionSettled: true } });
  const returnState = runId => readStatus(settings.dbPath).runs.find(run => run.runId === runId).returnState;
  assert.equal(returnState(first.runId), 'unconfirmed');
  const sent = { success: true, messageId: '1000.018', content: rewritten.payload.text, runId: source.runId,
    to: 'channel:' + source.chatId + ':thread:1000.010' };
  const observeSent = harness.hooks.get('message_sent');
  observeSent({ ...sent, to: 'channel:' + source.chatId }, sentContext);
  observeSent({ ...sent, runId: 'wrong-run' }, sentContext);
  observeSent({ ...sent, content: '先等等。' }, sentContext);
  assert.equal(returnState(first.runId), 'unconfirmed');
  observeSent(sent, sentContext);
  assert.equal(returnState(first.runId), 'slack_confirmed');

  const incidental = { ...context, runId: 'research' };
  await inbound(incidental.runId, '1000.020', '1000.010', 'Where did this suggestion come from?');
  await harness.tools.get(SUPERVISOR_TOOL).create(incidental).execute('read', { action: 'status', section: 'drafts' });
  assert.equal(await harness.hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack',
    sessionKey: source.sessionKey, runId: incidental.runId, payload: { text: 'The planning job.' } },
  { ...sentContext, runId: incidental.runId }), undefined);

  for (const [runId, question, requested] of [
    ['pending-copy', '现在有哪些稿子等我看？', true],
    ['copy-origin', '这些稿子来自哪个任务？', false],
  ]) {
    const turn = { ...context, runId };
    await inbound(runId, requested ? '1000.026' : '1000.027', '1000.010', question);
    const answer = await harness.tools.get(SUPERVISOR_TOOL).create(turn).execute('read', { action: 'status', section: 'drafts' });
    const final = await harness.hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack',
      sessionKey: source.sessionKey, runId, payload: { text: '有一条推文等你看。' } }, { ...sentContext, runId });
    if (requested) {
      assert.equal(final?.payload.text, answer.content[0].text);
      assert.ok(!final.payload.text.includes(first.drafts[0].body));
    } else assert.equal(final, undefined);
  }

  const lookup = { ...context, runId: 'english-queue' };
  await inbound(lookup.runId, '1000.021', '1000.010', 'Which drafts need my review?');
  const queueText = await harness.tools.get(SUPERVISOR_TOOL).create(lookup).execute('read', { action: 'status' });
  const englishFinal = await harness.hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack',
    sessionKey: source.sessionKey, runId: lookup.runId, payload: { text: 'One draft.' } }, { ...sentContext, runId: lookup.runId });
  assert.equal(englishFinal.payload.text, queueText.content[0].text);
  assert.match(englishFinal.payload.text, /^I checked \d+ drafts?\./);
  assert.doesNotMatch(englishFinal.payload.text, /Co-author|(?:完整稿件){12}/);
  const inspect = harness.tools.get(SUPERVISOR_TOOL).create(lookup);
  await assert.rejects(inspect.execute('bad', { action: 'status', section: 'account', view: 'details' }), /Invalid CMO status/);
  const detail = await inspect.execute('detail', { action: 'status', section: 'drafts', view: 'details', offset: 0 });
  assert.ok(detail.content[0].text.includes(first.drafts[0].body));
  assert.match(detail.content[0].text, /Co-author: CMO Nori/);

  saveDraft = false;
  for (const [runId, messageId, body, deliverable] of [
    ['video', '1000.097', '长期视频运营，帮我选题和提醒我发布，B 站、YouTube、X，不要代写。', 'unsupported_platform'],
    ['topics', '1000.098', 'Suggest video topics for YouTube and Bilibili', 'other'],
    ['metrics', '1000.099', 'Review my YouTube video performance', 'other'],
  ]) {
    const videoTool = await inbound(runId, messageId, '1000.010', body);
    const videoCtx = { ...context, runId };
    assert.match(harness.hooks.get('before_prompt_build')({}, { ...source, runId }).prependContext, /deliverable="other"/);
    await assert.rejects(harness.tools.get(SUPERVISOR_TOOL).create(videoCtx).execute('queue', { action: 'status' }), /Video planning/);
    const video = await videoTool.execute('plan', { task: 'wrong task', deliverable });
    assert.equal(video.details.status, 'completed', JSON.stringify(video.details));
    assert.deepEqual(video.details.drafts, []);
    assert.equal(video.details.deliverable, '视频选题建议');
  }
  const campaign = await (await inbound('campaign', '1000.019', '1000.010')).execute('strategy', { task: '写领英选题' });
  const campaignRetry = await (await inbound('campaign-retry', '1000.019', '1000.010'))
    .execute('again', { task: '同一条领英内容策划' });
  assert.deepEqual(campaign.details.drafts, []);
  assert.deepEqual(campaignRetry.details, campaign.details);
  assert.equal(campaignRetry.details.summary, '已写好。');
  saveDraft = true;
  finishInline = false;
  const nextTool = await inbound('next-request', '1000.020', '1000.010', 'Please write a tweet.');
  const { details: next } = await nextTool.execute('later', { task: '再起草一条活动通知' });
  assert.equal(next.followup, 'on_settlement');
  const sameTurn = harness.tools.get(SUPERVISOR_TOOL).create({ ...context, runId: 'next-request' });
  for (const action of ['status', 'draft_history']) {
    await assert.rejects(sameTurn.execute('inspect', { action }), /仍在处理/);
  }
  assert.equal(wakes.length, 0);
  settle();
  settle();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wakes.length, 1);
  const [{ message, options }] = wakes;
  assert.equal(options.expectedTarget, target);
  assert.equal(options.deliveryContext.threadId, '1000.010');
  assert.equal(options.deliveryContext.to, 'channel:' + source.chatId);
  const internal = { ...source, inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } };
  const prompt = harness.hooks.get('before_prompt_build');
  assert.equal(prompt({ currentUserMessage: message }, source), undefined);
  assert.equal(prompt({ currentUserMessage: message }, { ...internal, sessionId: 'changed' }), undefined);
  assert.deepEqual(prompt({ currentUserMessage: message }, internal).toolsAllow, []);
  assert.match(prompt({ currentUserMessage: message }, internal).prependContext, /完整稿件/);
  const wakePayload = { kind: 'final', channel: 'slack', sessionKey: internal.sessionKey,
    runId: internal.runId, payload: { text: '稿子已保存。' } };
  const sendWake = harness.hooks.get('reply_payload_sending');
  assert.equal(await sendWake({ ...wakePayload, runId: 'unrelated' }, { ...sentContext, runId: 'unrelated' }), undefined);
  const delivered = await sendWake(wakePayload, sentContext);
  assert.deepEqual(delivered.payload.mediaUrls, ['/fixture/outbound/draft-1.jpg']);
  assert.equal(await sendWake(wakePayload, sentContext), undefined);
  assert.match(delivered.payload.text, /^\[Still under review\][\s\S]*完整稿件[\s\S]*Process · [^\n]*Review is still pending/);
  assert.doesNotMatch(delivered.payload.text, /Requested by|Co-author|Model:/);
  assert.equal(withStore(settings.dbPath, true, db => db.prepare('SELECT language FROM cmo_reply_languages WHERE runId=?').get(next.runId)).language, 'en');
  assert.ok(!prompt({ currentUserMessage: message }, internal).prependContext.includes(first.drafts[0].id));
  assert.equal(readStatus(settings.dbPath).runs.find(run => run.runId === next.runId).returnState, 'sending');
  waiting.resolve({ status: 'completed', delivered: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readStatus(settings.dbPath).runs.find(run => run.runId === next.runId).returnState, 'host_delivered');

  // Simulate an interrupted previous process before enqueue versus after a possible send.
  withStore(settings.dbPath, false, db => db.exec(`UPDATE thread_returns SET bootId = 'previous',
    state = CASE WHEN state = 'host_delivered' THEN 'waiting' ELSE 'sending' END`));
  harness.service.start();
  t.after(() => harness.service.stop());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wakes.length, 2);
  assert.equal(readStatus(settings.dbPath).runs.find(run => run.runId === first.runId).returnState, 'unconfirmed');
  assert.equal(readStatus(settings.dbPath).runs.find(run => run.runId === next.runId).returnState, 'host_delivered');
  // Main may have sent before the restart; mark the result unconfirmed without another send.
  harness.service.stop();
  withStore(settings.dbPath, false, db => {
    db.prepare("UPDATE thread_returns SET bootId='previous', state='returned_to_main' WHERE runId=?").run(first.runId);
    db.prepare("UPDATE thread_returns SET bootId='previous', state='waiting', ownerSessionId='stale' WHERE runId=?").run(next.runId);
  });
  harness.service.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wakes.length, 2);
  assert.equal(returnState(first.runId), 'unconfirmed');
  assert.equal(returnState(next.runId), 'original_session_unavailable');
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

test('a failed member assignment cannot be replaced by unrelated queue entries in the same Main turn', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const { source, context } = memberContexts();
  runAction(settings.dbPath, 'create_draft', { kind: 'original', body: 'Earlier campaign',
    sourceUrl: 'https://example.invalid/old', audience: 'Readers', cta: 'Read' }, host);
  let child;
  const { hooks, tools, terminal } = register(hostConfig(settings), {
    launch: async request => {
      child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey };
      await hooks.get('before_agent_run')({}, child);
      return { runId: child.runId, sessionKey: child.sessionKey };
    },
    waitForRun: async ({ runId }) => {
      terminal({ stream: 'lifecycle', runId, sessionKey: child.sessionKey,
        data: { phase: 'error', executionSettled: true, error: '429 upstream usage limit window: private detail' } });
      await new Promise(resolve => setImmediate(resolve));
      return { status: 'error', endedAt: Date.now() };
    },
  });
  await hooks.get('before_agent_run')({}, source);
  const delegate = tools.get(DELEGATE_TOOL).create(context);
  const assignment = { task: '写两条推文并配图', deliverable: 'x_draft', draftCount: 2 };
  const result = await delegate.execute('write', assignment);
  assert.equal(result.details.status, 'failed');
  assert.deepEqual(result.details.drafts, []);
  const lookup = tools.get(SUPERVISOR_TOOL).create(context);
  for (const action of ['status', 'draft_history']) {
    await assert.rejects(lookup.execute('inspect', { action }), /本次委派/);
  }
  const reply = await hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack',
    runId: source.runId, sessionKey: source.sessionKey, payload: { text: '以下是旧稿。' } },
  { channelId: 'slack', accountId: source.accountId, runId: source.runId, sessionKey: source.sessionKey });
  assert.match(reply.payload.text, /模型.*限流.*没有.*新稿/);
  assert.doesNotMatch(reply.payload.text, /Earlier campaign|private detail|旧稿/);
  const runId = 'fresh-queue-request';
  await hooks.get('before_agent_run')({}, { ...source, runId });
  const queue = await tools.get(SUPERVISOR_TOOL).create({ ...context, runId }).execute('inspect', { action: 'status' });
  assert.match(queue.content[0].text, /Earlier campaign/);
});

test('same-kind failed creations survive sibling saves and only a matching retry removes a preview', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const { source, context } = memberContexts();
  const fields = { action: 'create_draft', kind: 'original', audience: 'Developers', cta: 'Read' };
  const first = 'First preview with no source.', second = 'Second preview with a complete ending.';
  const saved = 'A different original with its own source.';
  const sourceUrl = 'https://example.invalid/source';
  let child;
  const { hooks, tools, terminal } = register(hostConfig(settings), {
    launch: async request => {
      child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey,
        sessionId: 'synthetic-worker-session', assertInvocationCurrent() {} };
      await hooks.get('before_agent_run')({}, child);
      return { runId: child.runId, sessionKey: child.sessionKey };
    },
    waitForRun: async ({ runId }) => {
      const editor = tools.get(EDITORIAL_TOOL).create(child);
      const preview = () => JSON.parse(runAction(settings.dbPath, 'delegation_result', { runId }, host).threadReturn.summary).deliverable;
      for (const [i, body] of [first, second, first].entries()) {
        await assert.rejects(editor.execute('invalid-' + i, { ...fields, body }), { code: 'invalid_input' });
      }
      await editor.execute('sibling', { ...fields, body: saved, sourceUrl });
      assert.equal(preview().split(first).length, 2);
      assert.ok(preview().includes(second));
      await editor.execute('retry', { ...fields, body: first, sourceUrl });
      assert.ok(preview().includes(second) && !preview().includes(first));
      terminal({ stream: 'lifecycle', runId, sessionKey: child.sessionKey, data: { phase: 'end', executionSettled: true } });
      await new Promise(resolve => setImmediate(resolve));
      return { status: 'ok', endedAt: Date.now() };
    },
  });
  await hooks.get('before_agent_run')({}, source);
  const delegate = tools.get(DELEGATE_TOOL).create(context);
  const task = { task: 'Prepare three originals.', deliverable: 'x_draft', draftCount: 3 };
  for (const call of ['write', 'replay']) {
    const { details } = await delegate.execute(call, task);
    assert.equal(details.outcome, 'blocked_with_partial_output');
    for (const body of [first, second, saved]) assert.equal(details.deliverable.split(body).length, 2, body);
    assert.ok(details.summary.includes(second) && !details.summary.includes(first));
    assert.equal(details.drafts.length, 2);
  }
});

test('one X assignment can launch one corrective worker after a read-only attempt', async t => {
  const membership = slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  const { source, context } = memberContexts();
  const edition = { action: 'create_draft', kind: 'original', sourceUrl: cmoFixtureSource,
    body: cmoFixtureDraft, audience: '开发者', cta: '查看修复记录' };
  const workers = [];
  const budgets = [];
  let child;
  const { hooks, tools, terminal } = register(config, { launch: async request => {
    request.assertCurrent();
    child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey,
      sessionId: 'synthetic-worker-session', assertInvocationCurrent() {} };
    if (workers.length) assert.match(request.message, /No new draft was saved/);
    workers.push(child);
    await hooks.get('before_agent_run')({}, child);
    return { runId: child.runId, sessionKey: child.sessionKey };
  }, waitForRun: async ({ runId, timeoutMs }) => {
    assert.equal(runId, child.runId);
    budgets.push(timeoutMs);
    const editor = tools.get(EDITORIAL_TOOL).create(child);
    if (workers.length === 1) {
      await editor.execute('check', { action: 'status' });
    } else {
      membership.members = [];
      await assert.rejects(editor.execute('revoked', edition), /authority/);
      membership.members = [member.senderId];
      const attempts = await Promise.allSettled([editor.execute('save', edition), editor.execute('retry', edition)]);
      assert.equal(attempts.filter(attempt => attempt.status === 'fulfilled').length, 1);
      assert.equal(attempts.find(attempt => attempt.status === 'rejected').reason.code, 'draft_already_saved');
    }
    hooks.get('llm_output')({ runId, usage: { input: 8, cacheRead: 1, output: 4 } }, child);
    terminal({ stream: 'lifecycle', runId, sessionKey: child.sessionKey, data: { phase: 'end', executionSettled: true } });
    await new Promise(resolve => setImmediate(resolve));
    return { status: 'ok', endedAt: Date.now() };
  } });
  await hooks.get('before_agent_run')({}, source);
  const delegateTool = tools.get(DELEGATE_TOOL).create(context);
  const task = { task: '把这项修复写成一条推', deliverable: 'x_draft' };
  const [{ details, content }, duplicate] = await Promise.all([
    delegateTool.execute('first', task), delegateTool.execute('parallel-duplicate', task),
  ]);
  assert.equal(duplicate.details.runId, details.runId);
  assert.equal(details.status, 'completed');
  assert.equal(details.drafts.length, 1);
  assert.equal(details.drafts[0].body, edition.body);
  assert.ok(content[0].text.includes(edition.body));
  // Exercise the native model's tool-result reader even without a gateway.
  // Main deliberately returns only an acknowledgement. The final hook must
  // restore the recovered copy and the process summary in the same thread.
  const answer = cmoNativeModel({ messages: [
    { role: 'user', content: '帮我把这周 iMessage 修复写成一条给开发者看的推' },
    { role: 'tool', content: JSON.stringify({ result: { content, details } }) },
  ] });
  assert.equal(answer.content, '写好了。');
  const { runId, sessionKey, accountId } = source;
  const sent = await hooks.get('reply_payload_sending')(
    { kind: 'final', channel: 'slack', runId, sessionKey, payload: { text: answer.content } },
    { channelId: 'slack', runId, sessionKey, accountId });
  assertCorrectedDraft(sent.payload.text);
  const replay = await delegateTool.execute('same-assignment', task);
  assert.equal(replay.details.runId, details.runId);
  assert.equal(replay.details.correctionRunId, details.runId + '-correct');
  assert.deepEqual(replay.details.drafts, details.drafts);
  assert.equal(workers.length, 2);
  assert.equal(workers[0].sessionKey, workers[1].sessionKey);
  assert.ok(budgets[1] <= budgets[0] && budgets[0] <= 75000);
  const stored = readStatus(settings.dbPath);
  assert.equal(stored.drafts.length, 1);
  assert.ok(stored.runs.every(row => row.usage.input === 9 && row.usage.output === 4));
  assert.equal(stored.runs.find(row => row.runId === details.runId).errorCode, 'draft_not_saved');
  assert.equal(stored.runs.find(row => row.runId === details.correctionRunId).outcome, 'success');
});

test('single X draft completion requires its own creation receipt; inspecting, editing and non-X research remain distinct', t => {
  const { dbPath } = fixture(t);
  const edition = { kind: 'original', body: '已有的稿件', sourceUrl: 'https://example.invalid/project',
    audience: '开发者', cta: '查看更新' };
  const actor = id => ({ role: 'cmo', id: 'cmo-run:' + id });
  const operator = (action, args) => runAction(dbPath, action, args, host);
  const other = runAction(dbPath, 'create_draft', edition, host);
  function start(id, deliverable) {
    operator('start_run', { job: 'delegation', runId: id, deliverable });
    return { claim: () => operator('request_x_draft_revision', { runId: id, correctionRunId: id + '-correct' }),
      settle: () => operator('finish_run', { runId: id, outcome: 'success' }),
      result: () => operator('delegation_result', { runId: id }) };
  }
  const missed = start('missed', 'x_draft');
  assert.equal(missed.claim(), false);
  assert.equal(missed.settle().errorCode, 'draft_not_saved');
  assert.equal(missed.claim(), true);
  assert.equal(missed.claim(), false);
  assert.deepEqual(missed.result().drafts, []);
  const editing = start('editing', 'x_draft');
  runAction(dbPath, 'update_draft', { draftId: other.id, expectedVersion: 1, reason: '校正译名', body: '已校正' }, actor('editing'));
  assert.equal(editing.settle().outcome, 'failed');
  assert.equal(editing.claim(), false);
  assert.deepEqual(editing.result().drafts, []);
  const paused = start('paused', 'x_draft');
  paused.settle();
  operator('pause', { reason: '编辑暂停' });
  assert.equal(paused.claim(), false);
  operator('resume', { reason: '恢复' });
  for (const type of ['other', undefined]) {
    const research = start('research-' + (type ?? 'legacy'), type);
    assert.equal(research.claim(), false);
    assert.equal(research.settle().outcome, 'success');
  }
});

test('a no-tool initial attempt and slow correction return the saved copy once to the initiating Slack thread', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  const { source, context } = memberContexts();
  const threadId = '1000.025';
  context.deliveryContext = { channel: 'slack', accountId: source.accountId, to: 'channel:' + source.chatId, threadId };
  const workers = [];
  const wakes = [];
  const settled = Promise.withResolvers();
  const { hooks, tools, terminal } = register(config, {
    launch: async request => {
      const worker = { agentId: CMO_ID, sessionKey: request.sessionKey, runId: request.idempotencyKey, assertInvocationCurrent() {} };
      workers.push(worker);
      await hooks.get('before_agent_run')({}, worker);
      return { runId: worker.runId, sessionKey: worker.sessionKey };
    },
    waitForRun: async ({ runId }) => {
      if (workers.length === 2) return { status: 'timeout' };
      terminal({ stream: 'lifecycle', runId, data: { phase: 'end', executionSettled: true } });
      await new Promise(resolve => setImmediate(resolve));
      return { status: 'ok', endedAt: Date.now(), terminalReply: { disposition: 'visible', text: 'Here are draft instructions.' } };
    },
    system: {
      captureSessionEventTarget: async () => ({}),
      enqueueSessionEvent(message, options) {
        wakes.push({ message, options });
        return { settled: settled.promise };
      },
    },
  });
  await hooks.get('before_agent_run')({}, source);
  const { details: pending } = await tools.get(DELEGATE_TOOL).create(context).execute('new-request',
    { task: '给开发者写条推', deliverable: 'x_draft' });
  assert.equal(pending.status, 'accepted');
  assert.equal(pending.followup, 'on_settlement');
  assert.equal(workers.length, 2);
  assert.equal(workers[0].sessionKey, workers[1].sessionKey);
  assert.equal(wakes.length, 0);
  const body = '现在可以核对收件人看到的回复。';
  await tools.get(EDITORIAL_TOOL).create(workers[1]).execute('save', { action: 'create_draft', kind: 'original', body,
    sourceUrl: 'https://example.invalid/change', audience: '开发者', cta: '查看修复' });
  const event = { stream: 'lifecycle', runId: workers[1].runId, data: { phase: 'end', executionSettled: true } };
  terminal(event);
  terminal(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wakes.length, 1);
  const [{ message, options }] = wakes;
  assert.equal(options.deliveryContext.threadId, threadId);
  assert.equal(options.sessionKey, source.sessionKey);
  const prompt = hooks.get('before_prompt_build')({ currentUserMessage: message },
    { ...source, inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } });
  assert.ok(prompt.prependContext.includes(body));
  assert.ok(!prompt.prependContext.includes(workers[1].runId));
  settled.resolve({ status: 'completed', delivered: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readStatus(settings.dbPath).runs.find(row => row.runId === pending.runId).returnState, 'host_delivered');
});

test('an X assignment settling after the foreground timeout returns one actionable failure, even if the worker claims success', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), delegates: [], supervisors: [], slackMemberChannels: [memberChannel] };
  const { source, context } = memberContexts();
  const route = { channel: 'slack', accountId: source.accountId, to: 'channel:' + source.chatId, threadId: '1000.026' };
  context.deliveryContext = route;
  const workers = [];
  const replies = [];
  const { hooks, tools, terminal } = register(hostConfig(settings), {
    launch: async request => {
      const worker = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey, assertInvocationCurrent() {} };
      workers.push(worker);
      await hooks.get('before_agent_run')({}, worker);
      return { runId: worker.runId, sessionKey: worker.sessionKey };
    },
    waitForRun: async () => ({ status: 'timeout' }),
    system: {
      captureSessionEventTarget: async () => ({}),
      enqueueSessionEvent(message, options) {
        assert.deepEqual(options.deliveryContext, route);
        const internal = { ...source, inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } };
        replies.push(hooks.get('before_prompt_build')({ currentUserMessage: message }, internal).prependContext);
        return { settled: Promise.resolve({ status: 'completed', delivered: true }) };
      },
    },
  });
  await hooks.get('before_agent_run')({}, source);
  const delegate = tools.get(DELEGATE_TOOL).create(context);
  const assignment = { task: '给开发者写一条 X 草稿', deliverable: 'x_draft' };
  const { details: receipt } = await delegate.execute('write', assignment);
  assert.equal(receipt.followup, 'on_settlement');
  assert.deepEqual(replies, []);
  const [worker] = workers;
  await tools.get(EDITORIAL_TOOL).create(worker).execute('read', { action: 'status' });
  const falseClaim = '推文已存入队列，可直接发布。';
  hooks.get('llm_output')({ runId: worker.runId, lastAssistant: { stopReason: 'stop', content: [{ type: 'text', text: falseClaim }] } }, worker);
  const event = { stream: 'lifecycle', runId: worker.runId, sessionKey: worker.sessionKey, data: { phase: 'end', executionSettled: true } };
  terminal(event);
  terminal(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(replies.length, 1);
  assert.match(replies[0], /没有这次的草稿[\s\S]*下一步.*这个线程重试/);
  assert.ok(!replies[0].includes(falseClaim));
  const { details: repeated } = await delegate.execute('redelivered', assignment);
  assert.equal(workers.length, 1);
  assert.equal(repeated.errorCode, 'draft_not_saved');
  assert.equal(repeated.summary, null);
  assert.deepEqual(repeated.drafts, []);
  const stored = runAction(settings.dbPath, 'delegation_result', { runId: receipt.runId }, host);
  assert.equal(stored.threadReturn.summary, null);
  assert.equal(stored.threadReturn.state, 'host_delivered');
});

test('sandboxed CMO selects bundled Firecrawl per request and leaves Main on Querit', async t => {
  const settings = { ...fixture(t), sandbox: { mode: 'all' } };
  const original = hostConfig(fixture(t));
  original.tools = { web: { search: { enabled: true, provider: 'querit' } } };
  delete original.agents.entries[CMO_ID];
  assert.throws(() => configureCmo(original, settings), /Firecrawl/);
  assert.throws(() => hostConfig({ ...fixture(t), discoverySearch: { primary: 'querit' } }), /sandboxed CMO/);
  original.plugins.allow.push('firecrawl');
  original.plugins.entries.firecrawl = { enabled: true, config: { webSearch: { apiKey: 'fixture-only' } } };
  settings.discoverySearch = { primary: 'firecrawl', compareUntil: '2027-01-04T00:00:00-08:00' };
  const config = configureCmo(original, settings);
  assert.deepEqual(config.plugins.entries[PLUGIN_ID].config.discoverySearch, settings.discoverySearch);
  const { tools } = config.agents.entries[CMO_ID];
  assert.deepEqual(config.tools, original.tools);
  assert.deepEqual(config.agents.entries.main, original.agents.entries.main);
  assert.deepEqual(tools.allow, [EDITORIAL_TOOL, 'read', 'rein_cmo_web_search', 'web_fetch']);
  assert.deepEqual(tools.sandbox.tools.allow, tools.allow);
  const registered = register(config);
  const before = registered.hooks.get('before_tool_call');
  const ctx = { agentId: CMO_ID, assertInvocationCurrent() {} };
  assert.equal(before({ toolName: 'rein_cmo_web_search' }, ctx), undefined);
  assert.ok(before({ toolName: 'web_search' }, ctx).block);
  const factory = registered.tools.get('rein_cmo_web_search');
  assert.equal(factory.create({ agentId: 'main' }), null);
  await assert.rejects(factory.create(ctx).execute('id', { query: 'news' }), /active assignment/);
  const { cmoSearch } = await import('../plugins/rein-cmo/search.mjs');
  const tool = cmoSearch(() => config, async () => true, async params => {
    assert.equal(params.providerId, 'firecrawl');
    assert.equal(params.sandboxed, true);
    assert.equal(params.preferInputConfig, true);
    assert.equal(params.agentDir, settings.agentDir);
    assert.deepEqual(params.args, { query: 'news', count: 5 });
    return { result: { results: [{ title: 'Synthetic story' }] } };
  }).create(ctx);
  const reply = await tool.execute('id', { query: 'news', providerId: 'querit' });
  assert.match(reply.content[0].text, /Synthetic story/);
  assert.doesNotMatch(JSON.stringify(reply), /fixture-only/);
});

test('an X assignment returns every distinct saved post in order with its own credits and supporting material', t => {
  const { dbPath } = fixture(t);
  const runId = 'batch';
  const actor = { role: 'cmo', id: 'cmo-run:' + runId, origin: { runId, initiator: 'slack:TTEST:UTEST', coAuthor: 'CMO Nori' } };
  runAction(dbPath, 'start_run', { runId, job: 'delegation', deliverable: 'x_draft', draftCount: 3 }, host);
  const edition = { kind: 'original', sourceUrl: 'https://example.org/story', audience: 'Readers', cta: 'Follow' };
  const bodies = ['First https://example.org/story', 'Second', 'Third'];
  const imageBrief = { prompt: 'A lighthouse', size: '1200x630', altText: 'Light at sea', overlayText: 'Safe',
    references: [edition.sourceUrl] };
  for (const [index, body] of bodies.entries()) runAction(dbPath, 'create_draft', { ...edition, body,
    ...(index ? {} : { imageBrief, alternatives: ['Alternative two', 'Alternative three'], notes: 'Best hook' }) }, actor);
  assert.throws(() => runAction(dbPath, 'create_draft', { ...edition, body: 'Extra' }, actor), /already saved/);
  runAction(dbPath, 'finish_run', { runId, outcome: 'success' }, host);
  const { drafts } = runAction(dbPath, 'delegation_result', { runId }, host);
  assert.deepEqual(drafts.map(row => row.body), bodies);
  assert.equal(new Set(drafts.map(row => row.id)).size, 3);
  const message = delegateText({ status: 'completed', drafts }, 'en');
  for (const value of bodies) assert.ok(message.includes(value), value);
  const expanded = supervisionText('status', { section: 'drafts', view: 'details' }, { drafts }, {}, 'en');
  for (const value of [imageBrief.prompt, imageBrief.size, imageBrief.altText, imageBrief.overlayText,
    'Alternative two', 'Alternative three', 'Best hook']) {
    assert.ok(!message.includes(value), value);
    assert.ok(expanded.includes(value), value);
  }
  assert.equal(message.split(edition.sourceUrl).length - 1, 1);
  assert.ok(expanded.includes('Requested by <@UTEST> · Co-author: CMO Nori'));
});

test('post weights, bio limits and separate versioned fields apply to creates and edits', t => {
  const { dbPath } = fixture(t);
  function save(body, extra = {}) {
    return runAction(dbPath, 'create_draft', { kind: 'original', body, sourceUrl: 'https://example.org/story',
      audience: 'Readers', cta: 'Follow', ...extra }, host);
  }
  for (const body of ['x'.repeat(280), '字'.repeat(140), '👩‍💻'.repeat(140),
    'x'.repeat(256) + ' https://example.org/' + 'z'.repeat(100)]) {
    assert.equal(save(body).body, body);
    assert.throws(() => save('y' + body), /280 weighted/);
  }
  assert.throws(() => save('Pinned post\n[Profile Bio Candidates]'), /editorial sections/);
  assert.throws(() => save('Pinned post\n[Visual Brief: Test]'), /editorial sections/);
  assert.throws(() => save('Post', { imageBrief: { prompt: 'Cover', references: ['file:///private'] } }), /HTTPS/);
  const bio = save('字'.repeat(160), { kind: 'bio', alternatives: ['Second', 'Third'], notes: 'Ranked' });
  assert.throws(() => save('x'.repeat(161), { kind: 'bio' }), /160 characters/);
  assert.throws(() => save('Bio', { kind: 'bio', alternatives: ['y'.repeat(161)] }), /160 characters/);
  const args = { draftId: bio.id, expectedVersion: 1, reason: 'Revision' };
  assert.throws(() => runAction(dbPath, 'update_draft', { ...args, body: 'x'.repeat(161) }, host), /160 characters/);
  const revision = runAction(dbPath, 'update_draft', { ...args, body: 'New bio', notes: null,
    imageBrief: { prompt: 'A new cover' } }, host);
  assert.deepEqual(revision.alternatives, bio.alternatives);
  assert.equal(revision.notes, undefined);
  assert.equal(revision.imageBrief.prompt, 'A new cover');
  runAction(dbPath, 'set_account', { accountId: '123', reason: 'Test' }, host);
  runAction(dbPath, 'approve_draft', { ...args, expectedVersion: 2 }, host);
  assert.equal(runAction(dbPath, 'get_draft', args, host).status, 'profile_copy');
  assert.match(supervisionText('status', { section: 'drafts', view: 'details' }, { drafts: [revision] }, {}, 'en'), /X bio\nNew bio\nRanked alternatives/);
});

test('an incomplete requested batch keeps its saved work and cannot trigger another worker', t => {
  const { dbPath } = fixture(t);
  const runId = 'partial';
  runAction(dbPath, 'start_run', { runId, job: 'delegation', deliverable: 'x_draft', draftCount: 3 }, host);
  runAction(dbPath, 'create_draft', { kind: 'original', body: 'Only one', sourceUrl: 'https://example.org/',
    audience: 'Readers', cta: 'Follow' }, { role: 'cmo', id: 'cmo-run:' + runId });
  const run = runAction(dbPath, 'finish_run', { runId, outcome: 'success' }, host);
  assert.equal(run.errorCode, 'draft_batch_incomplete');
  assert.equal(runAction(dbPath, 'request_x_draft_revision', { runId, correctionRunId: runId + '-correct' }, host), false);
  const { drafts } = runAction(dbPath, 'delegation_result', { runId }, host);
  assert.match(delegateText({ status: run.outcome, drafts }, 'en'), /Only one[\s\S]*unfinished/);
});

test('upgrading the single-draft request table preserves existing creation receipts', t => {
  const { dbPath } = fixture(t);
  const start = runId => runAction(dbPath, 'start_run',
    { runId, job: 'delegation', deliverable: 'x_draft', draftCount: 2 }, host);
  start('legacy');
  const draft = runAction(dbPath, 'create_draft', { kind: 'original', body: 'Before upgrade',
    sourceUrl: 'https://example.org/', audience: 'Readers', cta: 'Follow' }, { role: 'cmo', id: 'cmo-run:legacy' });
  withStore(dbPath, false, db => db.exec('ALTER TABLE x_draft_requests DROP COLUMN draftCount'));
  start('after');
  assert.equal(runAction(dbPath, 'delegation_result', { runId: 'legacy' }, host).drafts[0].id, draft.id);
  assert.equal(withStore(dbPath, true, db => db.prepare(
    "SELECT draftCount FROM x_draft_requests WHERE runId='after'").get().draftCount), 2);
});

test('operator selects a private Codex endpoint without provider fallback or extra agent tools', t => {
  const settings = { ...fixture(t), codexImageSocket: '/private/cmo/art.sock' };
  const config = hostConfig(settings);
  assert.equal(config.plugins.entries[PLUGIN_ID].config.codexImageSocket, settings.codexImageSocket);
  assert.ok(config.agents.entries[CMO_ID].skills.includes('creative-project'));
  assert.ok(config.agents.entries[CMO_ID].skills.includes('cmo-account-safety'));
  assert.equal(config.agents.entries[CMO_ID].tools.allow.includes('exec'), false);
  assert.throws(() => hostConfig({ ...settings, codexImageSocket: 'relative.sock' }), /Invalid CMO/);
  assert.throws(() => hostConfig({ ...settings, imageProviderStore: '/store' }), /Invalid CMO/);
});

test('legacy lead review saves the isolated Qwen rewrite with Codex art enabled and rejects changed parent evidence', async t => {
  const settings = fixture(t);
  settings.replyDiscoveryEnabled = true;
  settings.reviewModel = 'qwen3.8-flash';
  settings.reviewProviderStore = settings.workspace + '.json';
  settings.codexImageSocket = '/private/art.sock';
  writeFileSync(settings.reviewProviderStore, JSON.stringify({ providers: [{ id: 'bailian-token-plan', key: 'fixture' }] }), { mode: 0o600 });
  const config = hostConfig(settings);
  const bindings = await installCmoCron(config, cronRegistrar().add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'planning');
  const { hooks, tools } = register(config);
  const sessionKey = 'agent:cmo-nori:cron:' + jobId + ':run:fixture';
  const ctx = { agentId: CMO_ID, runId: 'cron-review', jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
    inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
  const run = (action, args) => runAction(settings.dbPath, action, args, host);
  run('set_account', { accountId: '123', reason: 'fixture' });
  const add = text => run('record_search', { accountId: '123', source: 'fixture', envelope: { ok: true, schema_version: '1',
    data: [{ id: '456', author: { id: '789' }, text }] } });
  add('The test took 2 tries.');
  await hooks.get('before_agent_run')({}, ctx);
  const tool = tools.get(EDITORIAL_TOOL).create(ctx);
  const sourceUrl = 'https://example.org/test';
  await tool.execute('link', { action: 'review_lead', accountId: '123', postId: '456', projectUrl: sourceUrl, projectEvidence: 'Test' });
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { messages, model } = JSON.parse(options.body);
    assert.equal(model, settings.reviewModel);
    assert.equal(messages.length, 2);
    assert.equal(JSON.parse(messages[1].content).parentPost.text, 'The test took 2 tries.');
    const content = JSON.stringify({ verdict: 'PASS', finalText: 'What changed across those 2 tries?' });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const { details } = await tool.execute('reply', { action: 'create_draft', kind: 'trend_reply', accountId: '123',
    parentPostId: '456', sourceUrl, body: 'Great point! What changed over 2 tries?', audience: 'Testers', cta: 'Ask' });
  assert.equal(details.approvedVersion, 2);
  assert.equal(details.aiReview.reviewer, 'cmo-reviewer:qwen3.8-flash');
  add('Correction: only one try.');
  assert.equal(run('get_draft', { draftId: details.id }).status, 'editorial_review');
});

test('a mixed campaign counts an edited announcement once and returns its plan with the four new posts', t => {
  const { dbPath } = fixture(t);
  const runId = 'mixed';
  const worker = { role: 'cmo', id: 'cmo-run:' + runId };
  const save = (body, actor = worker) => runAction(dbPath, 'create_draft', {
    kind: 'original', body, sourceUrl: 'https://example.org/event', audience: 'Builders', cta: 'Join',
  }, actor);
  const unrelated = save('Other assignment', host);
  const announcement = save('Earlier announcement', host);
  const update = (draft, notes) => runAction(dbPath, 'update_draft', {
    draftId: draft.id, expectedVersion: draft.version, reason: 'Revise event', body: 'Announcement [DATE]', notes,
  }, worker);
  runAction(dbPath, 'start_run', { runId, job: 'delegation', deliverable: 'x_draft', draftCount: 5 }, host);
  const revision = update(announcement, 'Preliminary plan');
  const stages = ['Reveal', 'Reminder', 'Live', 'Recording'];
  for (const stage of stages) save(stage);
  update(revision, 'Full event plan');
  const run = runAction(dbPath, 'finish_run', { runId, outcome: 'success' }, host);
  assert.equal(run.outcome, 'success', run.errorCode);
  const { drafts } = runAction(dbPath, 'delegation_result', { runId }, host);
  assert.deepEqual(drafts.map(row => row.body), ['Announcement [DATE]', ...stages]);
  assert.equal(drafts[0].id, announcement.id);
  const message = delegateText({ status: 'completed', drafts });
  assert.doesNotMatch(message, /Full event plan/);
  assert.ok(supervisionText('status', { section: 'drafts', view: 'details' }, { drafts }, {}).includes('Full event plan'));
  assert.doesNotMatch(message, /Other assignment|Earlier announcement|Preliminary plan/);
  assert.ok(!drafts.some(row => row.id === unrelated.id));
});

test('batch limits apply to distinct edits even before the first creation', t => {
  const { dbPath } = fixture(t);
  const runId = 'edits';
  const actor = { role: 'cmo', id: 'cmo-run:' + runId };
  const create = (body, principal) => runAction(dbPath, 'create_draft', {
    kind: 'original', body, sourceUrl: 'https://example.org/event', audience: 'Builders', cta: 'Join',
  }, principal);
  const [one, two, three] = ['One', 'Two', 'Three'].map(body => create(body, host));
  runAction(dbPath, 'start_run', { runId, job: 'delegation', deliverable: 'x_draft', draftCount: 2 }, host);
  const edit = (draft, body) => runAction(dbPath, 'update_draft', {
    draftId: draft.id, expectedVersion: draft.version, reason: 'Revise', body,
  }, actor);
  const first = edit(two, 'Second');
  assert.throws(() => create('Second', actor), { code: 'draft_already_saved' });
  edit(one, 'First');
  assert.throws(() => create('Extra', actor), { code: 'draft_already_saved' });
  assert.throws(() => edit(three, 'Extra'), { code: 'draft_already_saved' });
  edit(first, 'Second revised');
  assert.equal(runAction(dbPath, 'finish_run', { runId, outcome: 'success' }, host).outcome, 'success');
  const { drafts } = runAction(dbPath, 'delegation_result', { runId }, host);
  assert.deepEqual(drafts.map(draft => draft.body), ['Second revised', 'First']);
});

test('marketing reports route only to an explicitly configured channel with web research', async t => {
  const config = hostConfig({ ...fixture(t), slackMemberChannels: [memberChannel] });
  const cron = cronRegistrar();
  await assert.rejects(installCmoCron(config, cron.add, 'CUNKNOWN'), /configured CMO Slack/);
  assert.equal(cron.requests.length, 0);
  await installCmoCron(config, cron.add, memberChannel.channelId);
  for (const job of cron.requests) {
    const key = job.declarationKey.slice('cmo-nori-'.length);
    if (key === 'weekly_updates') {
      assert.equal(job.enabled, false);
      assert.deepEqual(job.delivery, { mode: 'none' });
      assert.deepEqual(job.schedule, { kind: 'cron', expr: '0 9 * * 1', tz: 'America/Los_Angeles' });
      assert.match(job.payload.message, /save_weekly_update.*NO_REPLY/);
      continue;
    }
    assert.equal(job.payload.toolsAllow.includes('web_search'), ['planning', 'originals'].includes(key));
    assert.match(job.payload.message, /Only the owner posts manually/);
    assert.doesNotMatch(job.payload.message, /approvalCode|approve |await owner approval/i);
    if (key === 'originals') {
      assert.equal(job.enabled, false);
      assert.equal(job.schedule.expr, '15 10 * * 2,4,6');
      assert.equal(job.schedule.tz, 'America/Los_Angeles');
      assert.match(job.payload.message, /No replies or reply-target research.*kind=original.*NO_REPLY/);
    } else if (key !== 'discovery') {
      assert.match(job.payload.message, /natural first-person prose without fixed status headings/);
      assert.match(job.payload.message, /verified result and say no review is needed in one sentence/);
      assert.match(job.payload.message, /exact next step, the relevant copy once, the recorded topicReason.*date and time with PST or PDT/);
      assert.match(job.payload.message, /The host delivers reviewed cards.*No approval command or duplicate copy/);
      assert.doesNotMatch(job.payload.message, /你需要做|Nori 已完成/);
    }
    if (key !== 'discovery') assert.doesNotMatch(JSON.stringify(job), /dwarkesh|site:x\.com/i);
    if (key === 'discovery') {
      assert.equal(job.enabled, false);
      assert.equal(job.payload.timeoutSeconds, 480);
      assert.match(job.payload.message, /plain keywords.*site:x\.com.*dwarkesh_sp.*manual_reply.*audience, cta.*sourceUrl.*notes/);
      assert.deepEqual(job.payload.toolsAllow, [EDITORIAL_TOOL, 'read', 'rein_cmo_web_search']);
      assert.match(job.payload.message, /update the same draft once/);
      assert.match(job.payload.message, /NO_REPLY/);
    }
    assert.deepEqual(job.delivery, ['planning', 'weekly_review'].includes(key) ?
      { mode: 'announce', channel: 'slack', accountId: memberChannel.accountId, to: 'channel:' + memberChannel.channelId } :
      { mode: 'none' });
  }
});

test('CMO resolves only its two catalog tools and keeps native arguments and access restrictions', t => {
  const config = hostConfig(fixture(t));
  const before = register(config).hooks.get('before_tool_call');
  const ctx = { agentId: CMO_ID };
  const args = { action: 'status', section: 'drafts' };
  for (const toolName of ['tool_describe', 'dispatch_action', 'tool_call']) {
    const invoke = (id, context = ctx) => before({ toolName, params: { id, args } }, context);
    for (const prefix of ['', 'plugin:rein-cmo:', 'rein-cmo:', 'openclaw:rein-cmo:']) {
      assert.equal(invoke(prefix + 'rein_cmo_web_search').block, true);
    }
    config.agents.entries[CMO_ID].tools.allow.push('rein_cmo_web_search');
    for (const name of [EDITORIAL_TOOL, 'rein_cmo_web_search']) {
      const alias = 'rein-cmo:' + name;
      const id = 'openclaw:' + alias;
      assert.equal(invoke(name), undefined);
      assert.equal(invoke(id), undefined);
      assert.deepEqual(invoke(alias), { params: { id, args } });
      assert.deepEqual(invoke('plugin:' + alias), { params: { id, args } });
      assert.equal(invoke(alias, { agentId: 'main' }), undefined);
      for (const bad of ['openclaw:other:' + name, 'mcp:' + alias, id + ':extra', alias + ' ', 'openclaw:rein-cmo:web_fetch',
        'rein-cmo:rein_cmo_supervise', 'plugin:rein-cmo:read', [id], null]) assert.equal(invoke(bad).block, true);
    }
    config.agents.entries[CMO_ID].tools.allow.pop();
  }
});

test('Discovery distinguishes a queue lookup, a failed search and a successful empty search across runs', async t => {
  const settings = { ...fixture(t), replyDiscoveryEnabled: true };
  const config = hostConfig(settings);
  config.agents.entries[CMO_ID].tools.allow.push('rein_cmo_web_search');
  config.plugins.entries.firecrawl = { enabled: true, config: { webSearch: { apiKey: 'synthetic' } } };
  const bindings = await installCmoCron(config, cronRegistrar().add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'discovery');
  const sessionKey = 'agent:cmo-nori:cron:' + jobId;
  const warnings = [];
  let fail = true, calls = 0;
  const { hooks, tools, terminal } = register(config, { warn: msg => warnings.push(msg), webSearch: {
    search: async () => {
      calls++;
      if (fail) throw Error('synthetic provider failure');
      return { result: { results: [] } };
    },
  } });
  const finish = hooks.get('before_agent_finalize');
  const start = async runId => {
    const ctx = { agentId: CMO_ID, runId, jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
      inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
    assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
    const dispatch = (name, args) => {
      const id = 'openclaw:rein-cmo:' + name;
      const before = hooks.get('before_tool_call');
      assert.equal(before({ toolName: 'tool_describe', params: { id } }, ctx), undefined);
      assert.equal(before({ toolName: 'dispatch_action', params: { id, args } }, ctx), undefined);
      return tools.get(name).create(ctx).execute('fixture', args);
    };
    return { ctx, status: () => dispatch(EDITORIAL_TOOL, { action: 'status', section: 'drafts' }),
      search: () => dispatch('rein_cmo_web_search', { query: 'agent safety' }),
      settle: async () => {
        terminal({ stream: 'lifecycle', runId, data: { phase: 'end', executionSettled: true } });
        await new Promise(resolve => setImmediate(resolve));
        return readStatus(settings.dbPath).runs.find(row => row.runId === runId);
      } };
  };
  const silent = await start('queue-only');
  const queue = await silent.status();
  assert.match(queue.content[0].text, /^\{"discovery":.*rein_cmo_web_search/);
  assert.equal(queue.details.discovery.remainingAttempts, 3);
  assert.equal((await silent.settle()).errorCode, 'discovery_search_incomplete');
  assert.equal(finish({}, silent.ctx), undefined);
  assert.equal(calls, 0);
  const failed = await start('exhausted');
  for (let i = 0; i < 3; i++) await assert.rejects(failed.search(), /CMO web search failed/);
  assert.equal((await failed.status()).details.discovery.remainingAttempts, 0);
  assert.equal(finish({}, failed.ctx), undefined);
  assert.equal((await failed.settle()).outcome, 'failed');
  assert.equal(warnings.length, 2);
  for (const warning of warnings) {
    assert.equal(warning, 'rein_cron_blocked ' + JSON.stringify({ source: 'rein-cmo', agentId: CMO_ID,
      jobId, tool: 'rein_cmo_web_search', rule: 'discovery_search_incomplete' }));
  }
  const fresh = await start('fresh');
  await fresh.status();
  assert.equal(finish({}, { ...fresh.ctx, sessionKey: 'unrelated' }), undefined);
  assert.equal(finish({ stopHookActive: true }, fresh.ctx), undefined);
  const plugin = config.plugins.entries[PLUGIN_ID].config;
  plugin.replyDiscoveryEnabled = false;
  assert.equal(finish({}, fresh.ctx), undefined);
  plugin.replyDiscoveryEnabled = true;
  config.agents.entries[CMO_ID].tools.allow.pop();
  assert.equal(finish({}, fresh.ctx), undefined);
  assert.equal(hooks.get('before_tool_call')({ toolName: 'dispatch_action',
    params: { id: 'openclaw:rein-cmo:rein_cmo_web_search' } }, fresh.ctx).block, true);
  config.agents.entries[CMO_ID].tools.allow.push('rein_cmo_web_search');
  assert.equal(finish({}, fresh.ctx).action, 'revise');
  assert.equal(finish({}, fresh.ctx), undefined);
  fail = false;
  assert.equal((await fresh.search()).details.count, 0);
  assert.equal((await fresh.status()).details.discovery, undefined);
  assert.equal((await fresh.settle()).outcome, 'success');
  const complete = await start('already-searched');
  await complete.search();
  assert.equal(finish({}, complete.ctx), undefined);
  assert.equal((await complete.settle()).outcome, 'success');
  assert.equal(calls, 5);
  assert.equal(warnings.length, 2);
});

test('discovery accepts only recent Firecrawl results and keeps the target and review bound to one run', async t => {
  const settings = { ...fixture(t), replyDiscoveryEnabled: true, reviewModel: 'qwen3.8-flash' };
  settings.reviewProviderStore = settings.workspace + '.json';
  writeFileSync(settings.reviewProviderStore, JSON.stringify({ providers: [{ id: 'bailian-token-plan', key: 'fixture' }] }), { mode: 0o600 });
  const config = hostConfig(settings);
  config.plugins.entries.firecrawl = { enabled: true, config: { webSearch: { apiKey: 'fixture' } } };
  config.agents.entries[CMO_ID].tools.allow = [EDITORIAL_TOOL, 'read', 'rein_cmo_web_search', 'web_fetch'];
  const bindings = await installCmoCron(config, cronRegistrar().add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'discovery');
  const id = hours => String(BigInt(Date.now() - hours * 3600000 - 1288834974657) << 22n);
  const sourceUrl = 'https://x.com/example/status/' + id(2);
  let empty = false;
  const second = 'https://x.com/another/status/' + id(3);
  const { hooks, tools, terminal } = register(config, { webSearch: { search: async ({ providerId, args }) => {
    assert.equal(providerId, 'firecrawl');
    assert.equal(args.count, 5);
    assert.match(args.query, /^site:x\.com after:\d{4}-\d{2}-\d{2} agent safety$/);
    if (empty) return { result: { results: [] } };
    return { result: { results: [sourceUrl + '?s=1', second, 'https://x.com/example/status/' + id(73),
      sourceUrl.replace('example', 'reinfoundation'), 'https://evil.example/', 'https://x.com/example']
      .map(url => ({ url, title: 'Example', description: 'We ran the agent in a sandbox.' })) } };
  } } });
  runAction(settings.dbPath, 'set_account', { accountId: '123', reason: 'fixture' }, host);
  const sessionKey = 'agent:cmo-nori:cron:' + jobId;
  const start = async runId => {
    const ctx = { agentId: CMO_ID, runId, jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
      inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
    // Already-installed jobs may still have the old message at prompt assembly.
    const prompt = hooks.get('before_prompt_build');
    const { prependContext } = prompt({ currentUserMessage: 'Editorial job: discovery.' }, ctx);
    assert.match(prependContext, /Omit site: and after:/);
    assert.equal(prompt({}, { ...ctx, trigger: 'user' }), undefined);
    assert.equal(prompt({}, { ...ctx, inputProvenance: undefined }), undefined);
    const [originalId] = Object.entries(bindings).find(([, job]) => job === 'originals');
    const originalKey = 'agent:cmo-nori:cron:' + originalId;
    const original = prompt({}, { ...ctx, jobId: originalId, sessionKey: originalKey,
      inputProvenance: { ...ctx.inputProvenance, jobId: originalId, sourceSessionKey: originalKey } }).prependContext;
    assert.match(original, /Current public marketing copy standards/);
    assert.doesNotMatch(original, /Discovery tool inputs|rein_cmo_web_search/);
    assert.ok(prependContext.startsWith(original + '\n'));
    assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
    assert.equal(prompt({}, ctx).prependContext, prependContext);
    const query = JSON.parse(prependContext.match(/rein_cmo_web_search example: (.+)/)[1]);
    const template = JSON.parse(prependContext.match(/rein_cmo_editorial template: (.+)/)[1]);
    for (const event of [{ toolName: 'web_fetch' }, { toolName: 'web_search' },
      { toolName: 'tool_call', params: { id: 'web_fetch' } }]) assert.ok(hooks.get('before_tool_call')(event, ctx).block);
    const search = tools.get('rein_cmo_web_search').create(ctx);
    return { save: args => tools.get(EDITORIAL_TOOL).create(ctx).execute('write', args),
      template, lookup: (args = query) => search.execute('search', args) };
  };
  const { save, lookup, template } = await start('first');
  const values = { sourceUrl, body: 'What was isolated?', audience: 'Builders', cta: 'Ask', notes: '对方在讨论隔离边界。' };
  const post = Object.fromEntries(Object.entries(template).map(([key, value]) => [key, values[key] ?? value]));
  assert.deepEqual(post, { action: 'create_draft', kind: 'manual_reply', ...values });
  await assert.rejects(save(post), { code: 'unverified_reply_target' });
  assert.deepEqual((await lookup()).details.results.map(r => r.url), [sourceUrl, second]);
  await lookup();
  await lookup();
  await assert.rejects(lookup(), /limit/);
  for (const kind of ['original', 'trend_reply']) await assert.rejects(save({ ...post, kind }), { code: 'manual_reply_only' });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const input = JSON.parse(JSON.parse(options.body).messages[1].content);
    assert.match(input.parentContextFromEditor, /We ran the agent/);
    const content = JSON.stringify({ verdict: ++calls === 1 ? 'REJECT' : 'PASS', finalText: 'What did you isolate?' });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const { details: draft } = await save(post);
  const edit = { action: 'update_draft', draftId: draft.id, expectedVersion: 1, body: 'What did you isolate?', reason: 'Review' };
  await assert.rejects(save({ ...edit, sourceUrl: second }), { code: 'unverified_reply_target' });
  await assert.rejects(save({ ...post, sourceUrl: second }), { code: 'draft_already_saved' });
  const other = await start('second');
  await assert.rejects(other.save(post), { code: 'unverified_reply_target' });
  await assert.rejects(other.lookup({ query: 'site:x.com after:2026-12-01' }), /plain keywords/);
  await other.lookup();
  const { audience, cta, ...incomplete } = post;
  await assert.rejects(other.save(incomplete), /Missing create_draft fields: audience, cta/);
  await assert.rejects(other.save(edit), { code: 'draft_already_saved' });
  await assert.rejects(other.save(post), { code: 'duplicate_reply_target' });
  const { details } = await save(edit);
  assert.equal(details.status, 'manual_only');
  assert.equal(details.approvedVersion, 3);
  await assert.rejects(save({ ...edit, expectedVersion: 3 }), { code: 'revision_not_allowed' });
  empty = true;
  const noTargets = await start('empty');
  assert.equal((await noTargets.lookup()).details.count, 0);
  terminal({ stream: 'lifecycle', runId: 'empty', data: { phase: 'end', executionSettled: true } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readStatus(settings.dbPath).runs.find(row => row.runId === 'empty').outcome, 'success');
});

test('originals-only cron delivers the reviewed rewrite without a publish approval or reply discovery', async t => {
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId,
    reviewModel: 'qwen3.8-flash', replyDiscoveryEnabled: false };
  settings.reviewProviderStore = settings.workspace + '.json';
  writeFileSync(settings.reviewProviderStore, JSON.stringify({ providers: [{ id: 'bailian-token-plan', key: 'fixture' }] }), { mode: 0o600 });
  const config = hostConfig(settings);
  config.commands = { ownerAllowFrom: ['slack:UOWNER1'] };
  const bindings = await installCmoCron(config, cronRegistrar().add);
  const [jobId] = Object.entries(bindings).find(([, job]) => job === 'originals');
  const { hooks, tools } = register(config);
  const sessionKey = 'agent:cmo-nori:cron:' + jobId + ':run:fixture';
  const ctx = { agentId: CMO_ID, runId: 'originals-test', jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
    inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
  runAction(settings.dbPath, 'set_account', { accountId: '123', reason: 'fixture' }, host);
  assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
  const tool = tools.get(EDITORIAL_TOOL).create(ctx);
  const args = { action: 'create_draft', kind: 'original', sourceUrl: 'https://example.org/news', body: 'What do you test?',
    audience: 'Builders', cta: 'Ask' };
  await assert.rejects(tool.execute('leads', { action: 'status', section: 'leads' }), /only inspect drafts/);
  await assert.rejects(tool.execute('reply', { ...args, kind: 'manual_reply' }), { code: 'original_only' });
  const finalText = 'What do you test first?';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ finish_reason: 'stop',
    message: { content: JSON.stringify({ verdict: 'PASS', finalText }) } }] }));
  const { details } = await tool.execute('write', args);
  assert.equal(details.manualCard, 'queued');
  assert.equal(details.approvedVersion, null);
  assert.equal(details.bodyPreview, finalText);
  assert.ok(!Object.hasOwn(details, 'approvalCode'));
  await assert.rejects(tool.execute('again', args), { code: 'draft_already_saved' });
  await assert.rejects(tool.execute('edit', { action: 'update_draft', draftId: details.id, expectedVersion: details.version,
    body: 'A second version', reason: 'try' }), { code: 'revision_not_allowed' });
});

test('weekly cron can only save its own email and cannot access the social queue', async t => {
  const settings = fixture(t);
  const config = hostConfig(settings);
  const bindings = await installCmoCron(config, cronRegistrar().add);
  const { hooks, tools } = register(config);
  for (const job of ['weekly_updates', 'weekly_review']) {
    const [jobId] = Object.entries(bindings).find(([, value]) => value === job);
    const sessionKey = 'agent:cmo-nori:cron:' + jobId;
    const ctx = { agentId: CMO_ID, runId: 'run-' + job, jobId, trigger: 'cron', sessionKey, assertInvocationCurrent() {},
      inputProvenance: { kind: 'internal_system', sourceTool: 'cron', jobId, sourceSessionKey: sessionKey } };
    const early = tools.get(EDITORIAL_TOOL).create(ctx);
    assert.equal(await hooks.get('before_agent_run')({}, ctx), undefined);
    const editor = tools.get(EDITORIAL_TOOL).create(ctx);
    await assert.rejects(early.execute('rules', { action: 'save_marketing_standards', revision: 0, avoid: [] }), /authority/);
    const save = () => editor.execute('save', { action: 'save_weekly_update', items: [], gaps: 'No evidence' });
    if (job === 'weekly_review') {
      await assert.rejects(save(), /own scheduled run/);
      continue;
    }
    for (const event of [{ toolName: 'skills_read' }, { toolName: 'dispatch_action', params: { id: 'skills_read' } }]) {
      assert.equal(hooks.get('before_tool_call')(event, ctx), undefined);
    }
    assert.match(hooks.get('before_prompt_build')({}, ctx).prependContext, /gaps.*NO_REPLY/);
    assert.deepEqual(editor.parameters.properties.community.required, ['english', 'wechat']);
    assert.deepEqual(editor.parameters.required, ['action', 'items', 'gaps']);
    assert.deepEqual(editor.parameters.properties.action.enum, ['save_weekly_update']);
    await assert.rejects(editor.execute('missing', { action: 'save_weekly_update', items: [] }), /gaps/);
    const probe = () => early.execute('verify', { action: 'status', section: 'weekly' });
    await assert.rejects(probe(), /own scheduled run/);
    await assert.rejects(early.execute('queue', { action: 'status' }), /own scheduled run/);
    const saved = await save();
    assert.equal(saved.details.status, 'no_evidence');
    assert.deepEqual((await probe()).details, saved.details);
    await assert.rejects(early.execute('queue', { action: 'status', section: 'drafts' }), /own scheduled run/);
    await assert.rejects(save(), /already_saved/);
  }
});

test('weekly review thread keeps the subscriber draft through attempted social lookups and delegation', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId };
  const { hooks, tools } = register(hostConfig(settings));
  const { source, context } = memberContexts();
  source.sessionKey += ':thread:123.456';
  context.sessionKey = source.sessionKey;
  withStore(settings.dbPath, false, db => db.exec("CREATE TABLE weekly_reviews(ts TEXT); INSERT INTO weekly_reviews VALUES ('123.456')"));
  await hooks.get('before_agent_run')({}, source);
  assert.match((await hooks.get('before_prompt_build')({}, source)).prependContext, /Subject:.*Hi everyone,.*Nori alone.*fresh admin approval.*审批通过.*No separate card/);
  assert.match((await hooks.get('before_prompt_build')({}, source)).prependContext, /subscriber email/);
  const queue = tools.get(SUPERVISOR_TOOL).create(context);
  for (const section of ['weekly', 'drafts']) {
    await assert.rejects(queue.execute('read', { action: 'status', section }), /subscriber email/);
  }
  await assert.rejects(tools.get(DELEGATE_TOOL).create(context).execute('rewrite',
    { task: 'revise the community email', deliverable: 'other' }), /subscriber email/);
  assert.equal(await hooks.get('reply_payload_sending')({ kind: 'final', channel: 'slack',
    sessionKey: source.sessionKey, runId: source.runId, payload: { text: 'Hi everyone, welcome!' } }, source), undefined);
});

test('a promotional post question in a weekly approval thread can still inspect social drafts', async t => {
  slackFixtures(t);
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId };
  const { hooks, tools } = register(hostConfig(settings));
  const { source, context } = memberContexts();
  source.sessionKey += ':thread:123.456';
  context.sessionKey = source.sessionKey;
  withStore(settings.dbPath, false, db => db.exec("CREATE TABLE weekly_reviews(ts TEXT); INSERT INTO weekly_reviews VALUES ('123.456')"));
  await hooks.get('reply_dispatch')({ runId: source.runId, sessionKey: source.sessionKey,
    ctx: { Provider: 'slack', Surface: 'slack', GroupSpace: memberChannel.workspaceId, InboundEventKind: 'user_request',
      AccountId: source.accountId, NativeChannelId: source.chatId, SenderId: source.senderId, MessageSid: '123.789',
      MessageThreadId: '123.456', CommandBody: 'Has the weekly newsletter post on X gone out?' } });
  await hooks.get('before_agent_run')({}, source);
  const queue = tools.get(SUPERVISOR_TOOL).create(context);
  assert.ok((await queue.execute('read', { action: 'status', section: 'drafts' })).details);
});

test('Slack newsletter status dispatch precedes X in new topics, threads and non-CMO channels', async t => {
  const slack = slackFixtures(t);
  const settings = { ...fixture(t), manualPostChannelId: memberChannel.channelId, slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  config.commands = { ownerAllowFrom: ['slack:' + member.senderId] };
  const { hooks } = register(config);
  const answers = [];
  const context = { dispatcher: { sendFinalReply({ text }) { answers.push(text); return true; },
    getQueuedCounts() { return { final: 1 }; } }, recordProcessed() {}, markIdle() {} };
  const channel = memberChannel.channelId;
  const sessionKey = 'agent:main:slack:channel:' + channel.toLowerCase();
  const ctx = { Provider: 'slack', Surface: 'slack', InboundEventKind: 'user_request', SenderId: member.senderId,
    GroupSpace: memberChannel.workspaceId, NativeChannelId: channel, AccountId: memberChannel.accountId,
    MessageSid: '2000.123', CommandBody: '<@UFAKEBOT> 这周的Weekly update 发出去了吗' };
  const dispatch = (changes = {}, event = {}) => hooks.get('reply_dispatch')({
    sessionKey, sendPolicy: 'allow', ctx: { ...ctx, ...changes }, ...event }, context);
  for (const suffix of ['', ':thread:2000.123', ':thread:1000.123']) {
    const reply = await dispatch({}, { sessionKey: sessionKey + suffix });
    assert.ok(reply.handled && reply.queuedFinal);
    assert.match(answers.at(-1), /暂时无法核实周报发送记录/);
  }
  const week = previousWeek(new Date()).start;
  withStore(settings.dbPath, false, db => {
    db.exec(`CREATE TABLE weekly_broadcasts (week TEXT, runId TEXT, digest TEXT, claimedAt TEXT);
      CREATE TABLE weekly_deliveries (digest TEXT, providerId TEXT);
      INSERT INTO weekly_deliveries VALUES ('batch','receipt'), ('unrelated','receipt2');
      CREATE TABLE weekly_reports (digest TEXT, summary TEXT);
      INSERT INTO weekly_reports VALUES ('batch','{"accepted":1,"skipped":0}');
      INSERT INTO audit(action,actor,target,reason,at) VALUES ('finish_weekly_broadcast','fixture','run','done','now')`);
    db.prepare("INSERT INTO weekly_broadcasts VALUES (?, 'run', 'batch', '2026-03-09T16:01:00Z')").run(week);
  });
  await dispatch({ MessageThreadId: '2000.123' }, { sessionKey: sessionKey + ':thread:2000.123',
    originatingThreadId: '2000.123', originatingTo: 'channel:' + channel, originatingChannel: 'slack' });
  assert.match(answers.at(-1), /已发送.*受理 1 封/);
  assert.doesNotMatch(answers.at(-1), /receipt|队列|推文|X 账号/);
  const threadAnswer = answers.at(-1);
  await dispatch();
  assert.equal(answers.at(-1), threadAnswer);
  const early = await hooks.get('before_dispatch')({ isGroup: true, content: ctx.CommandBody },
    { channelId: 'slack', sessionKey, accountId: ctx.AccountId, senderId: ctx.SenderId });
  assert.equal(early.text, answers.at(-1));
  await dispatch({ CommandBody: 'Was the weekly email approved here in Slack sent to subscribers?' });
  assert.match(answers.at(-1), /was sent.*accepted 1/);
  const count = slack.calls.length;
  assert.ok(count > 0);
  for (const CommandBody of ['周报发到飞书了吗？', 'Has the Weekly Update post on Slack gone out?',
    'Was the Weekly Update sent to Discord?', '周报发到微信了吗？']) {
    const result = await dispatch({ CommandBody });
    assert.ok(result.handled && result.queuedFinal);
    assert.match(answers.at(-1), /社区帖|community post/);
    assert.doesNotMatch(answers.at(-1), /已发送|accepted|受理|\d/);
  }
  assert.equal(slack.calls.length, count);
  // No CMO tool binding is needed to recognize a newsletter question.
  for (const other of [...Array.from({ length: 16 }, (_, i) => 'COTHER' + i), 'GPRIVATE1', 'CWILDCARD']) {
    for (const suffix of ['', ':thread:123.456']) {
      const reply = await dispatch({ NativeChannelId: other, CommandBody: suffix ? 'Was the Weekly Update sent?' : ctx.CommandBody },
        { sessionKey: 'agent:main:slack:channel:' + other.toLowerCase() + suffix });
      assert.ok(reply.handled && reply.queuedFinal);
      assert.match(answers.at(-1), suffix ? /private marketing channel/ : /私有营销频道.*不能确认是否已发送/);
      assert.doesNotMatch(answers.at(-1), /受理|送达|accepted|receipt|X account|draft|\d/);
    }
  }
  for (const changes of [{ NativeChannelId: 'COTHER123' }, { SenderId: 'UOTHER123' },
    { GroupSpace: 'TOTHER123' }, { AccountId: 'other' }]) {
    assert.ok((await dispatch(changes)).handled);
    assert.match(answers.at(-1), /私有营销频道/);
  }
  await dispatch({}, { originatingTo: 'channel:COTHER123' });
  assert.match(answers.at(-1), /私有营销频道/);
  assert.equal(slack.calls.length, count);
  slack.apiFailure = true;
  await dispatch();
  assert.match(answers.at(-1), /私有营销频道/);
  const sent = answers.length;
  for (const CommandBody of ['Weekly update 的 X 帖子发出去了吗？', '发一条 Weekly update 推文', '现在有哪些稿子等我看？',
    'Has the weekly newsletter post on X gone out?', '周报邮件的 X 宣传推文发出去了吗？',
    '停止发送周报，查看发送状态', 'Weekly updates email 状态是什么？先暂缓发送', '周报发了吗？取消发送',
    '重写这周的周报', '审批通过', 'Did the weekly update tweet go out?', 'please send the weekly update']) {
    assert.equal(await dispatch({ CommandBody }), undefined);
  }
  for (const changes of [{ SenderIsBot: true }, { SenderIsSelf: true }, { Surface: 'discord' }, { NativeChannelId: 'DPRIVATE' }]) {
    assert.equal(await dispatch(changes), undefined);
  }
  for (const flags of [{ sendPolicy: 'deny' }, { suppressUserDelivery: true }, { isTailDispatch: true }]) {
    assert.equal(await dispatch({}, flags), undefined);
  }
  assert.equal(answers.length, sent);
});

test('unregistered Slack review retains its bot parent across queued turns without granting approval or X access', async t => {
  const state = slackFixtures(t);
  const settings = { ...fixture(t), manualPostChannelId: memberChannel.channelId, slackMemberChannels: [memberChannel] };
  const config = hostConfig(settings);
  config.commands = { ownerAllowFrom: ['slack:' + member.senderId] };
  const { hooks, tools } = register(config);
  const { source, context } = memberContexts();
  const root = '1000.100';
  source.sessionKey += ':thread:' + root;
  context.sessionKey = source.sessionKey;
  state.parent = { ts: root, user: 'USYNTHBOT1', bot_id: 'BSYNTHBOT1', text: 'CMO Nori · Weekly updates · 待管理员审核',
    blocks: ['Weekly Updates · 社区补发审批', '请单独回复「审批通过」', 'WeChat · 手动转发\n合成社区帖',
      '本期编号 1234567890abcdef'].map(text => ({ type: 'section', text: { type: 'plain_text', text } })) };
  const before = (content, senderId = source.senderId) => hooks.get('before_dispatch')({ isGroup: true, content },
    { channelId: 'slack', accountId: source.accountId, sessionKey: source.sessionKey, senderId });
  assert.match((await before('审核通过')).text, /社区补发.*不是.*审批通过.*不能据此确认/);
  assert.equal(await before('审核通过', 'UOTHER'), undefined);
  assert.equal(await before('审批通过'), undefined);
  await hooks.get('reply_dispatch')({ runId: source.runId, sessionKey: source.sessionKey, ctx: {
    Provider: 'slack', Surface: 'slack', GroupSpace: memberChannel.workspaceId, InboundEventKind: 'user_request',
    AccountId: source.accountId, NativeChannelId: source.chatId, SenderId: source.senderId, MessageSid: '1000.101',
    ThreadLabel: 'Slack thread #test (assistant root): ' + state.parent.text, MessageThreadId: root, CommandBody: '审核通过' } });
  const prompt = async ctx => (await hooks.get('before_prompt_build')({}, ctx))?.prependContext ?? '';
  assert.match(await prompt(source), /community reposts only.*合成社区帖/s);
  await hooks.get('before_agent_run')({}, source);
  await assert.rejects(tools.get(SUPERVISOR_TOOL).create(context).execute('weekly', { action: 'status', section: 'weekly' }), /subscriber email/);
  const next = { ...source, runId: 'queued', chatId: source.sessionKey.split(':channel:')[1], channelContext: {} };
  assert.match(await prompt(next), /reminder is a separate request.*合成社区帖/s);
  await hooks.get('before_agent_run')({ prompt: '提醒我明天转发微信的帖子' }, next);
  const caller = { ...context, runId: next.runId };
  await assert.rejects(tools.get(SUPERVISOR_TOOL).create(caller).execute('weekly', { action: 'status', section: 'weekly' }), /subscriber email/);
  // The review guard must still allow a separate reminder on the original Main thread.
  const args = { action: 'add', job: { agentId: CMO_ID, sessionTarget: 'current',
    schedule: { kind: 'at', at: '2099-01-01T18:30:00Z' }, payload: { kind: 'agentTurn', message: '提醒我转发微信帖子' } } };
  const result = hooks.get('before_tool_call')({ toolName: 'dispatch_action', params: { id: 'openclaw:core:automations', args } }, caller);
  const { schedulingTurn } = await import('../packages/slack-trust/slack-queued-turn.mjs');
  const { scheduleInThread } = await import('../packages/slack-trust/scheduled-development.mjs');
  const reminder = scheduleInThread({ ...result.params.args,
    source: schedulingTurn(next, { channels: { [source.chatId]: {} } }) });
  assert.equal(reminder.agentId, source.agentId);
  assert.equal(reminder.sessionTarget, 'isolated');
  assert.equal(reminder.delivery.threadId, root);
  assert.equal(reminder.delivery.to, 'channel:' + source.chatId);
  assert.deepEqual(reminder.payload.toolsAllow, []);
  assert.doesNotMatch(await prompt({ ...source, sessionKey: source.sessionKey + '2' }), /合成社区帖/);
  for (const change of [{ user: 'UOTHER' }, { bot_id: 'BOTHER' }, { edited: {} }, { ts: '1000.199' }]) {
    const original = state.parent;
    state.parent = { ...original, ...change };
    assert.equal(await before('审核通过'), undefined);
    state.parent = original;
  }
  state.members = [];
  const revoked = { ...next, runId: 'revoked' };
  await hooks.get('before_agent_run')({}, revoked);
  assert.doesNotMatch(await prompt(revoked), /合成社区帖/);
  assert.equal(state.calls.includes('chat.postMessage'), false);
});

test('marketing member work is isolated across threads and rechecks authority for children and searches', async t => {
  const state = slackFixtures(t);
  const config = hostConfig({ ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId });
  const agent = config.agents.entries[CMO_ID];
  agent.tools.allow.push('rein_cmo_web_search');
  config.plugins.entries.firecrawl = { enabled: true, config: { webSearch: { apiKey: 'synthetic' } } };
  let launches = 0, searches = 0;
  const { tools, hooks } = register(config, {
    launch: async request => {
      launches++;
      assert.equal(request.disableTools, true);
      assert.equal(request.deliver, false);
      assert.equal(request.lane, 'subagent');
      const child = { agentId: CMO_ID, sessionKey: request.sessionKey, runId: request.idempotencyKey, assertInvocationCurrent() {} };
      assert.equal(await hooks.get('before_agent_run')({}, child), undefined);
      assert.equal(hooks.get('before_tool_call')({ toolName: 'read', params: {} }, child).block, true);
      await assert.rejects(tools.get(EDITORIAL_TOOL).create(child).execute('x', { action: 'work', work: { action: 'list' } }));
      return { runId: child.runId, sessionKey: child.sessionKey };
    },
    waitForRun: async () => ({ status: 'ok', endedAt: 1, terminalReply: { disposition: 'visible', text: 'Done' } }),
    webSearch: { search: async req => {
      searches++;
      assert.equal(req.sandboxed, true);
      assert.equal(req.providerId, 'firecrawl');
      assert.deepEqual(req.args, { query: 'public evidence', count: 5 });
      return { result: { title: 'Untrusted' } };
    } },
  });
  async function turn(thread) {
    const { context, source } = memberContexts();
    context.sessionKey += ':thread:' + thread;
    context.runId += thread;
    Object.assign(source, { sessionKey: context.sessionKey, runId: context.runId,
      chatId: memberChannel.channelId.toLowerCase() + ':thread:' + thread });
    await hooks.get('before_agent_run')({}, source);
    const tool = tools.get(DELEGATE_TOOL).create(context);
    return { context, work: async work => (await tool.execute('call', { work })).details };
  }
  const { work, context } = await turn('123.456');
  await work({ action: 'write', name: '计划.csv', text: 'a,b' });
  assert.equal((await work({ action: 'read', name: '计划.csv' })).text, 'a,b');
  assert.deepEqual(await (await turn('123.457')).work({ action: 'list' }), []);
  const checked = await work({ action: 'subagent', task: 'Check grammar' });
  assert.equal(checked.outcome, 'failed', 'a bare Done is not a grammar review');
  assert.equal(checked.deliverable, '');
  assert.equal((await work({ action: 'search', task: 'public evidence' })).title, 'Untrusted');
  for (const params of [
    { action: 'read', name: '../auth.json' }, { action: 'python', task: 'pass', env: {} },
    { action: 'acp', task: 'read', agentId: 'codex-development' },
    { action: 'search', task: 'secret_key=1234567890abcdef' },
    { action: 'subagent', task: 'sk-proj-synthetic0123456789' },
  ]) await assert.rejects(work(params));
  const before = hooks.get('before_tool_call');
  const args = { action: 'add', job: { agentId: CMO_ID, payload: { kind: 'agentTurn', message: 'Reminder' } } };
  assert.equal(before({ toolName: 'automations', params: args }, context).params.job.agentId, 'main');
  assert.equal(before({ toolName: 'dispatch_action', params: { id: 'openclaw:core:automations', args } }, context).params.args.job.agentId, 'main');
  args.job.payload.message = 'api_key=0123456789abcdef';
  assert.equal(before({ toolName: 'automations', params: args }, context).block, true);
  state.members = [];
  await assert.rejects(work({ action: 'read', name: '计划.csv' }));
  await assert.rejects(work({ action: 'subagent', task: 'again' }));
  assert.equal(launches, 1);
  assert.equal(searches, 1);
});

test('admitted CMO worker uses only its original member workspace and loses it on revocation', async t => {
  const state = slackFixtures(t);
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId };
  const config = hostConfig(settings);
  const { context, source } = memberContexts();
  let child;
  const { tools, hooks } = register(config, { launch: async request => {
    child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey, assertInvocationCurrent() {} };
    assert.equal(await hooks.get('before_agent_run')({}, child), undefined);
    return { runId: child.runId, sessionKey: child.sessionKey };
  } });
  await hooks.get('before_agent_run')({}, source);
  const delegate = tools.get(DELEGATE_TOOL).create(context);
  await delegate.execute('write', { work: { action: 'write', name: 'plan.md', text: 'draft' } });
  await delegate.execute('launch', { task: 'check plan', deliverable: 'other' });
  const read = ctx => tools.get(EDITORIAL_TOOL).create(ctx).execute('read', {
    action: 'work', work: { action: 'read', name: 'plan.md' },
  });
  assert.equal((await read(child)).details.text, 'draft');
  await assert.rejects(read({ ...child, runId: 'different' }));
  state.members = [];
  await assert.rejects(read(child));
});

test('marketing setup adds scheduling to existing exact tool caps without granting host access', t => {
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId };
  const config = hostConfig(settings);
  const channels = config.channels.slack.accounts.operations.channels;
  channels[memberChannel.channelId].tools.allow = [DELEGATE_TOOL];
  const updated = configureCmo(config, settings);
  assert.deepEqual(updated.channels.slack.accounts.operations.channels[memberChannel.channelId].tools.allow,
    [DELEGATE_TOOL, SUPERVISOR_TOOL, 'automations']);
  assert.deepEqual(updated.agents.entries[CMO_ID].subagents.allowAgents, []);
  assert.deepEqual(configureCmo(updated, settings), updated);
});

test('marketing owner delegates a versioned preference in a thread, with a durable receipt and fresh authority', async t => {
  const state = slackFixtures(t);
  const settings = { ...fixture(t), slackMemberChannels: [memberChannel], manualPostChannelId: memberChannel.channelId };
  const config = hostConfig(settings);
  const owner = 'slack:' + member.senderId;
  config.commands = { ownerAllowFrom: [owner] };
  const { source, context } = memberContexts();
  source.sessionKey += ':thread:1000.100';
  context.sessionKey = source.sessionKey;
  context.deliveryContext = { channel: 'slack', accountId: source.accountId, to: source.chatId, threadId: '1000.100' };
  assert.throws(() => runAction(settings.dbPath, 'create_draft', { kind: 'thread',
    posts: ['Nori added search.', 'Built with OpenClaw.'], sourceUrl: 'https://example.org',
    audience: 'developers', cta: 'Read' }, host), /restricted terms/);
  const prior = runAction(settings.dbPath, 'create_draft', { kind: 'original', body: 'OldBrand', sourceUrl: 'https://example.org',
    audience: 'developers', cta: 'Read' }, host);
  const patch = { action: 'save_marketing_standards', revision: 0, voice: 'Use plain words.', avoid: ['OpenClaw', 'OldBrand'] };
  let child, calls = 0;
  const harness = register(config, {
    async launch(request) {
      calls++;
      child = { agentId: CMO_ID, runId: request.idempotencyKey, sessionKey: request.sessionKey, assertInvocationCurrent() {} };
      assert.match(request.message, /更新营销规则/);
      assert.doesNotMatch(request.message, /invented/);
      assert.equal(await harness.hooks.get('before_agent_run')({}, child), undefined);
      const tool = harness.tools.get(EDITORIAL_TOOL).create(child);
      const rules = (await tool.execute('read', { action: 'marketing_standards' })).details;
      assert.equal(rules.revision, calls === 1 ? 0 : 1);
      assert.match(rules.naming, /Nori/);
      if (calls === 1) {
        config.commands.ownerAllowFrom = [];
        await assert.rejects(tool.execute('revoked', patch), /authority/);
        config.commands.ownerAllowFrom = [owner];
        state.members = [];
        await assert.rejects(tool.execute('left', patch), /authority/);
        state.members = [member.senderId];
        await assert.rejects(tool.execute('bad', { ...patch, voice: 'line\nline' }), /invalid_input/);
        const result = await tool.execute('save', patch);
        assert.equal(result.details.revision, 1);
        await assert.rejects(tool.execute('again', patch), /forbidden/);
      } else {
        assert.match(harness.hooks.get('before_prompt_build')({}, child).prependContext, /Use plain words/);
        await assert.rejects(tool.execute('stale', patch), /Read marketing_standards/);
      }
      return { runId: child.runId, sessionKey: child.sessionKey };
    },
    async waitForRun() {
      harness.terminal({ stream: 'lifecycle', runId: child.runId, agentId: CMO_ID,
        sessionKey: child.sessionKey, data: { phase: 'end', executionSettled: true } });
      await new Promise(resolve => setImmediate(resolve));
      return { status: 'ok', endedAt: Date.now(), terminalReply: { disposition: 'visible', text: 'Saved fictitious version 99.' } };
    },
  });
  async function submit(runId, messageId) {
    await harness.hooks.get('reply_dispatch')({ runId, sessionKey: source.sessionKey,
      ctx: { Provider: 'slack', Surface: 'slack', GroupSpace: memberChannel.workspaceId, InboundEventKind: 'user_request',
        AccountId: source.accountId, NativeChannelId: source.chatId, SenderId: source.senderId, MessageSid: messageId,
        MessageThreadId: '1000.100', CommandBody: '更新营销规则，以后用简明措辞，不要提 OldBrand' } });
    await harness.hooks.get('before_agent_run')({}, { ...source, runId });
    const tool = harness.tools.get(DELEGATE_TOOL).create({ ...context, runId });
    return tool.execute('delegate', { deliverable: 'marketing_standards', task: 'invented notes' });
  }
  config.commands.ownerAllowFrom = ['slack:UOTHER'];
  await assert.rejects(submit('unauthorized', '1000.101'), /configured Slack owner/);
  config.commands.ownerAllowFrom = [owner];
  const result = await submit('authorized', '1000.102');
  assert.equal(result.details.status, 'completed');
  assert.match(result.content[0].text, /v1/);
  assert.match(result.content[0].text, /Use plain words/);
  const old = runAction(settings.dbPath, 'get_draft', { draftId: prior.id }, host);
  assert.equal(old.status, 'marketing_revision_required');
  assert.equal(old.body, 'OldBrand');
  assert.doesNotMatch(result.content[0].text, /fictitious/);
  assert.equal((await submit('retry', '1000.102')).details.standardsUpdate.revision, 1);
  const stale = await submit('concurrent', '1000.103');
  assert.equal(stale.details.status, 'failed');
  assert.match(stale.content[0].text, /未保存/);
  assert.doesNotMatch(stale.content[0].text, /fictitious/);
  assert.equal(calls, 2);
  const draft = { kind: 'original', body: 'OldBrand', sourceUrl: 'https://example.org', audience: 'developers', cta: 'Read' };
  assert.throws(() => runAction(settings.dbPath, 'create_draft', draft, host), /restricted terms/);
});
