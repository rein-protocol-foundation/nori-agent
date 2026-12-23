import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CMO_ID, FIRECRAWL_TOOLS, SEARCH_TOOL, DELEGATE_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL } from '../plugins/rein-cmo/runtime.mjs';
import { configureCmo, seedCmoWorkspace } from './configure-cmo.mjs';
import { installCmoCron } from './install-cmo-cron.mjs';
import { environment, requireSource, root, upstream } from './runtime-env.mjs';
import { withStore } from '../plugins/rein-cmo/state.mjs';
import { readStatus, runAction } from '../plugins/rein-cmo/store.mjs';
import { assertCorrectedDraft, cmoFixtureDraft, cmoFixtureSource, cmoNativeModel, cmoPlanningDraft, unspecifiedDraft } from '../tests/fixtures/cmo-native-model.mjs';

requireSource();
let calls = 0;
let modelError;
const inference = createHttpServer(async (req, res) => {
  try {
    if (req.method === 'GET') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [{ id: 'editorial-fixture' }] }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    const delta = cmoNativeModel(request, ++calls);
    const metadata = { id: 'cmo-native-fixture', object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000), model: request.model };
    const sse = event => 'data: ' + JSON.stringify(event) + '\n\n';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(
      sse({ ...metadata, choices: [{ index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null }] }) +
      sse({ ...metadata, choices: [{ index: 0, delta: {}, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] }) +
      sse({ ...metadata, choices: [], usage: { prompt_tokens: 31, completion_tokens: 7, total_tokens: 38,
        prompt_tokens_details: { cached_tokens: 2 } } }) +
      'data: [DONE]\n\n',
    );
  } catch (error) {
    modelError = error;
    res.writeHead(500).end(JSON.stringify({ error: { message: String(error) } }));
  }
});
await new Promise(resolve => inference.listen(0, '127.0.0.1', resolve));
const temp = mkdtempSync(join(tmpdir(), 'nori-cmo-native-'));
const server = createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
await new Promise(resolve => server.close(resolve));
const channel = join(temp, 'fixture-channel');
const startSignal = join(temp, 'send-synthetic-input');
const superviseSignal = join(temp, 'send-supervision-input');
const sandboxFailureSignal = join(temp, 'fail-synthetic-sandbox');
const evidencePath = join(temp, 'fixture-evidence.json');
const platformSignal = join(temp, 'send-platform-input');
const model = 'cmo-fixture/editorial-fixture';
const settings = {
  workspace: join(temp, 'cmo-workspace'),
  agentDir: join(temp, 'cmo-agent'),
  dbPath: join(temp, 'editorial.sqlite'),
  cronBindingsPath: join(temp, 'cron-bindings.json'),
  discoverySearch: { primary: 'firecrawl', compareUntil: '2027-01-04T00:00:00-08:00' },
  model,
  delegates: [{ agentId: 'main', channel: 'slack', accountId: 'default', conversationId: 'COTHERFIX1', senderId: 'UFIXTURE1' }],
  slackMemberChannels: [{ agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1',
    channelId: 'CFIXTURE1', botTokenEnvVar: 'NORI_CMO_FIXTURE_SLACK_TOKEN' }],
};
const config = configureCmo({
  agents: {
    ownership: 'explicit',
    defaults: {
      model: { primary: model, fallbacks: [] }, systemAgent: { agentId: 'main' },
      compaction: { memoryFlush: { enabled: false } },
    },
    entries: { main: { workspace: join(temp, 'main-workspace'), tools: { allow: ['sessions_spawn'] } } },
  },
  models: {
    catalogRefresh: { enabled: false },
    providers: {
      'cmo-fixture': {
        baseUrl: `http://127.0.0.1:${inference.address().port}/v1`,
        apiKey: 'synthetic-cmo-provider-key',
        api: 'openai-completions',
        models: [{ id: 'editorial-fixture', name: 'CMO synthetic fixture', contextWindow: 32768, maxTokens: 1024 }],
      },
    },
  },
  tools: { web: { search: { enabled: true, provider: 'querit' }, fetch: { enabled: true } } },
  commands: { ownerAllowFrom: ['slack:UFIXTURE1'] },
  channels: { slack: { enabled: true, channels: { '*': { tools: { allow: ['automations'] } } } } },
  bindings: [{ agentId: 'main', match: { channel: 'slack' } }],
  gateway: {
    mode: 'local', bind: 'loopback', port,
    auth: { mode: 'token', token: 'synthetic-cmo-native-probe-token' },
  },
  plugins: {
    allow: [PLUGIN_ID, 'firecrawl', 'rein-querit-search', 'openai', 'cmo-native-channel'], slots: { memory: 'none' },
    load: { paths: [channel, join(root, 'plugins', 'rein-querit-search')] },
    entries: {
      slack: { enabled: false },
      firecrawl: { enabled: true, config: { webSearch: { apiKey: 'synthetic-search-key' } } },
      'rein-querit-search': { enabled: true, config: { webSearch: { apiKey: 'synthetic-querit-key' } } },
      'cmo-native-channel': { enabled: true, hooks: { allowConversationAccess: true } },
    },
  },
  cron: { enabled: true },
}, settings);
const configPath = join(temp, 'openclaw.json');
const cli = join(upstream, 'openclaw.mjs');
const state = join(temp, 'state');
const fixtureHome = join(temp, 'home');
const env = {
  PATH: environment().PATH, HOME: fixtureHome,
  OPENCLAW_STATE_DIR: state, OPENCLAW_CONFIG_PATH: configPath,
  OPENCLAW_SKIP_BUNDLED_DOCTOR: '1',
  CMO_NATIVE_EVIDENCE: evidencePath, CMO_NATIVE_START: startSignal, CMO_NATIVE_SUPERVISE: superviseSignal,
  CMO_NATIVE_NO_SANDBOX: sandboxFailureSignal, CMO_NATIVE_PLATFORM: platformSignal,
  NORI_CMO_FIXTURE_SLACK_TOKEN: 'xoxb-cmo-fixture',
};

function command(args) {
  const proc = spawnSync(process.execPath, [cli, ...args], {
    cwd: upstream, env, encoding: 'utf8', timeout: 45000, maxBuffer: 4 * 1024 * 1024,
  });
  if (proc.error) throw proc.error;
  assert.equal(proc.status, 0, proc.stderr || proc.stdout);
  return JSON.parse(proc.stdout);
}
const rpc = (method, params = {}) => command(['gateway', 'call', method,
  '--url', `ws://127.0.0.1:${port}`, '--token', config.gateway.auth.token,
  '--params', JSON.stringify(params), '--json']);

let gateway;
let gatewayOutput = '';
try {
  mkdirSync(fixtureHome, { mode: 0o700 });
  mkdirSync(state, { mode: 0o700 });
  mkdirSync(channel, { mode: 0o700 });
  copyFileSync(join(root, 'tests/fixtures/cmo-native-channel.mjs'), join(channel, 'index.mjs'));
  mkdirSync(join(channel, 'node_modules'));
  symlinkSync(upstream, join(channel, 'node_modules', 'openclaw'), 'dir');
  writeFileSync(join(channel, 'package.json'), JSON.stringify({
    name: '@rein/cmo-native-fixture', version: '0.1.0', type: 'module', openclaw: { extensions: ['./index.mjs'] },
  }));
  writeFileSync(join(channel, 'openclaw.plugin.json'), JSON.stringify({
    id: 'cmo-native-channel', channels: ['slack'], activation: { onStartup: true },
    channelConfigs: { slack: { label: 'Synthetic Slack',
      schema: { type: 'object', properties: { enabled: { type: 'boolean' }, channels: { type: 'object' } }, additionalProperties: false } } },
    configSchema: { type: 'object', properties: {}, additionalProperties: false },
  }));
  await seedCmoWorkspace(settings.workspace);
  const references = join(settings.workspace, 'skills', 'cmo-editorial', 'references');
  mkdirSync(references, { recursive: true });
  writeFileSync(join(references, 'native-probe.md'), 'CMO_SYNTHETIC_REFERENCE');
  writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });

  const report = command(['plugins', 'inspect', PLUGIN_ID, '--runtime', '--json']);
  assert.equal(report.plugin.imported, true);
  assert.notEqual(report.plugin.status, 'error', report.plugin.error);
  assert.deepEqual(report.tools.flatMap(tool => tool.names).sort(), [DELEGATE_TOOL, EDITORIAL_TOOL, SEARCH_TOOL, SUPERVISOR_TOOL].sort());
  const agents = command(['agents', 'list', '--json']);
  assert.ok(agents.some(agent => agent.id === CMO_ID && agent.workspace === settings.workspace));

  gateway = spawn(process.execPath, [cli, 'gateway', 'run'], {
    cwd: upstream, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  gateway.stdout.on('data', data => { gatewayOutput = (gatewayOutput + data).slice(-12000); });
  gateway.stderr.on('data', data => { gatewayOutput = (gatewayOutput + data).slice(-12000); });
  let ready = false;
  // HTTP liveness precedes session RPC readiness on a cold gateway.
  const readyDeadline = Date.now() + 120_000;
  while (Date.now() < readyDeadline && gateway.exitCode === null && gateway.signalCode === null) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/readyz`, { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).ready === true) { ready = true; break; }
    } catch { /* Gateway starting. */ }
    await delay(250);
  }
  assert.ok(ready, 'Native CMO gateway did not become ready.');
  const session = rpc('sessions.create', { agentId: CMO_ID, key: `agent:${CMO_ID}:main`, label: 'CMO catalog probe' });
  const inventory = rpc('tools.effective', { agentId: CMO_ID, sessionKey: session.key });
  const names = inventory.groups.flatMap(group => group.tools.map(tool => tool.id));
  for (const tool of FIRECRAWL_TOOLS) assert.ok(names.includes(tool), `Native tool ${tool} missing: ${names.join(', ')}`);
  for (const denied of [SUPERVISOR_TOOL, 'exec', 'image_generate', 'write', 'edit', 'message', 'sessions_spawn', 'sessions_send']) {
    assert.ok(!names.includes(denied), `${denied} should be absent from the CMO agent`);
  }
  const bindings = await installCmoCron(config, spec => rpc('cron.add', spec));
  const repeated = await installCmoCron(config, spec => rpc('cron.add', spec));
  assert.equal(Object.keys(bindings).length, 7);
  assert.deepEqual(bindings, repeated);
  writeFileSync(startSignal, 'send', { mode: 0o600 });
  const deadline = Date.now() + 60000;
  let evidence;
  let stored;
  while (Date.now() < deadline) {
    if (modelError) throw modelError;
    evidence = existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath, 'utf8')) : {};
    assert.ok(!evidence.error, evidence.error);
    const [receipt] = evidence.receipts ?? [];
    stored = readStatus(settings.dbPath);
    if (receipt && stored.runs.some(run => run.runId === receipt.runId + '-correct' && run.outcome === 'success') &&
        !existsSync(superviseSignal)) writeFileSync(superviseSignal, 'send', { mode: 0o600 });
    if (stored.paused && evidence.replies?.some(reply => reply.text.includes('CMO_PAUSED_REQUEST_DENIED'))) break;
    await delay(100);
  }
  assert.equal(evidence?.receipts?.length, 1, 'Exactly the current Slack member should receive a native run receipt.');
  const [receipt] = evidence.receipts;
  assert.match(receipt.childSessionKey, /^agent:cmo-nori:subagent:/);
  assert.ok(evidence.sandboxSessions.includes(receipt.childSessionKey), 'The delegated CMO run did not provision its native sandbox.');
  const worker = rpc('tools.effective', { agentId: CMO_ID, sessionKey: receipt.childSessionKey });
  const workerTools = worker.groups.flatMap(group => group.tools.map(tool => tool.id));
  for (const tool of FIRECRAWL_TOOLS) assert.ok(workerTools.includes(tool), `Delegated CMO missing ${tool}`);
  assert.ok(evidence.replies.some(reply => reply.text.includes('CMO_UNTRUSTED_DENIED')), 'Untrusted channel caller was not denied.');
  const draftThread = evidence.replies.filter(reply => reply.threadId === '1000.003');
  assert.equal(draftThread.length, 1);
  assertCorrectedDraft(draftThread[0].text);
  assert.deepEqual(evidence.replies.filter(reply => reply.threadId === '1000.011').map(reply => reply.text),
    ['周报邮件的发送记录仅供授权人员在私有营销频道核对。我在这里不能确认是否已发送。']);
  assert.deepEqual(evidence.queueReads, [{
    sessionKey: 'agent:main:slack:channel:cfixture1:thread:1000.007', section: 'drafts',
  }]);
  const queueReplies = evidence.replies.filter(reply => reply.threadId === '1000.007');
  assert.equal(queueReplies.length, 1);
  assert.ok(queueReplies[0].text.includes(cmoFixtureDraft.slice(0, 15)) && !queueReplies[0].text.includes(cmoFixtureDraft),
    'A queue lookup shows a topic instead of dumping the draft.');
  assert.match(queueReplies[0].text, /暂时没有需要你审核的内容[\s\S]*还没审完/);
  assert.doesNotMatch(queueReplies[0].text, /发起人|编辑说明|其他候选|approve/);
  assert.deepEqual(stored.runs.filter(run => run.job === 'delegation').map(run => run.runId).sort(),
    [receipt.runId, receipt.runId + '-correct'].sort(),
    'Only the original writing assignment and its correction may launch.');
  assert.ok(evidence.replies.some(reply => reply.text.includes('CMO_WRONG_TARGET_DENIED')), 'The marketing channel could target another agent.');
  assert.equal(stored.paused, true, 'The ordinary Slack member could not pause through native tools.');
  assert.deepEqual(evidence.replies.filter(reply => reply.threadId === '1000.004').map(reply => reply.text),
    ['我已经暂停运营了。'], 'The member should receive one pause confirmation in the requesting thread.');
  assert.ok(stored.audit.some(item => item.action === 'pause' && item.actor === 'slack:TFIXTURE1:UMEMBER01'));
  assert.ok(evidence.replies.some(reply => reply.text.includes('CMO_PAUSED_REQUEST_DENIED')), 'Pause did not block a new member task.');
  const marketing = rpc('tools.effective', { agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1:thread:1000.002' });
  assert.ok(!marketing.groups.some(group => group.tools.some(tool => tool.id === 'sessions_spawn')));
  runAction(settings.dbPath, 'resume', { reason: 'Continue fixture with authoritative scheduled planning' },
    { role: 'operator', id: 'host:cmo-native-fixture' });
  assert.equal(stored.drafts.length, 1);
  assert.equal(stored.drafts[0].body, cmoFixtureDraft);
  assert.equal(stored.drafts[0].credits.initiator, 'slack:TFIXTURE1:UMEMBER01');
  assert.equal(stored.drafts[0].credits.coAuthor, 'CMO Nori');
  assert.ok(stored.drafts[0].credits.models.includes(model));
  const cmoUsage = stored.routeUsage.find(row => row.route === model);
  assert.ok(cmoUsage.calls >= 4, 'Both workers made multiple provider calls.');
  assert.equal(cmoUsage.calls * 7, cmoUsage.output, 'The model fixture reports seven output tokens per provider response.');
  assert.equal(stored.drafts[0].platform, 'x', 'Every Foundation draft targets X.');
  const childRun = stored.runs.find(run => run.runId === receipt.runId);
  const correction = withStore(settings.dbPath, true, db =>
    db.prepare('SELECT draftId, revisionRequested FROM x_draft_requests WHERE runId = ?').get(receipt.runId));
  assert.equal(correction?.revisionRequested, 1, 'One corrective attempt should follow the initial status-only answer.');
  assert.equal(correction.draftId, stored.drafts[0].id);
  assert.equal(childRun?.job, 'delegation');
  assert.equal(childRun?.outcome, 'failed');
  assert.equal(childRun?.errorCode, 'draft_not_saved');
  assert.equal(stored.runs.find(run => run.runId === receipt.runId + '-correct')?.outcome, 'success');
  assert.ok(childRun?.durationMs >= 0);
  assert.ok(childRun?.usage?.input > 0);
  const [planningId] = Object.entries(bindings).find(([, job]) => job === 'planning');
  const scheduled = rpc('cron.run', { id: planningId, mode: 'force' });
  assert.equal(scheduled.enqueued, true, 'The scheduler must acknowledge the planning request.');
  assert.ok(scheduled.runId);
  const planningDeadline = Date.now() + 60000;
  let afterPlanning;
  let planningRun;
  do {
    if (modelError) throw modelError;
    afterPlanning = readStatus(settings.dbPath);
    planningRun = afterPlanning.runs.find(run => run.job === 'planning');
    if (planningRun && planningRun.outcome !== 'running') break;
    await delay(100);
  } while (Date.now() < planningDeadline);
  assert.equal(planningRun?.outcome, 'success', planningRun?.errorCode ?? 'The native planning job did not settle.');
  assert.notEqual(planningRun.runId, receipt.runId);
  assert.ok(planningRun.durationMs >= 0 && planningRun.usage.input > 0 && planningRun.usage.output > 0);
  assert.equal(afterPlanning.drafts.length, 1);
  const [revision] = afterPlanning.drafts;
  assert.equal(revision.id, stored.drafts[0].id);
  assert.equal(revision.version, 2);
  assert.equal(revision.body, cmoPlanningDraft);
  assert.ok(afterPlanning.audit.some(row => row.action === 'update_draft' && row.actor === CMO_ID &&
    row.target === revision.id && row.version === 2));
  writeFileSync(sandboxFailureSignal, 'send', { mode: 0o600 });
  const sandboxDeadline = Date.now() + 30000;
  do {
    if (modelError) throw modelError;
    evidence = JSON.parse(readFileSync(evidencePath, 'utf8'));
    assert.ok(!evidence.error, evidence.error);
    if (evidence.sandboxFailures?.length && evidence.replies.some(reply => reply.threadId === '1000.006')) break;
    await delay(50);
  } while (Date.now() < sandboxDeadline);
  const failedThread = evidence.replies.filter(reply => reply.threadId === '1000.006');
  assert.equal(failedThread.length, 1, 'A failed sandbox must produce one original-thread fallback.');
  assert.match(failedThread[0].text, /Process · \S[\s\S]*Still blocked · \S[\s\S]*Next · \S/);
  assert.doesNotMatch(failedThread[0].text, /CMO_SANDBOX_FAILURE_PROBE_SUBMITTED|synthetic CMO sandbox|cmo-member-|NO_REPLY/);
  assert.ok(!failedThread[0].text.includes(cmoFixtureDraft), 'A failed request must not reuse an earlier draft.');
  const [failedSandbox] = evidence.sandboxFailures;
  assert.match(failedSandbox ?? '', /^agent:cmo-nori:subagent:cmo-member-/);
  assert.notEqual(failedSandbox, receipt.childSessionKey);
  const failedRunId = failedSandbox.slice(failedSandbox.lastIndexOf(':') + 1);
  const failedWorker = rpc('agent.wait', { runId: failedRunId, timeoutMs: 10000 });
  assert.equal(failedWorker.status, 'error', 'The native worker must fail when its sandbox cannot start.');
  const afterSandboxFailure = readStatus(settings.dbPath);
  assert.equal(afterSandboxFailure.drafts.length, 1);
  assert.ok(!afterSandboxFailure.runs.some(run => run.runId === failedRunId && run.outcome === 'success'));
  rmSync(sandboxFailureSignal);
  writeFileSync(platformSignal, 'go', { mode: 0o600 });
  const confirmationDeadline = Date.now() + 30000;
  do {
    if (modelError) throw modelError;
    evidence = JSON.parse(readFileSync(evidencePath, 'utf8'));
    assert.ok(!evidence.error, evidence.error);
    if (evidence.inputDelivered) break;
    await delay(50);
  } while (Date.now() < confirmationDeadline);
  const unspecified = readStatus(settings.dbPath).drafts.find(row => row.body === unspecifiedDraft);
  assert.equal(unspecified.platform, 'x', 'A brief with no named platform is saved as an X draft.');
  assert.equal(unspecified.status, 'editorial_review', 'The owner still approves the exact text before publication.');
  const unspecifiedReply = evidence.replies.find(reply => reply.threadId === '1000.010' && reply.text.includes(unspecifiedDraft));
  assert.ok(unspecifiedReply, 'The member receives the saved X draft.');
  const bio = readStatus(settings.dbPath).drafts.find(row => row.kind === 'bio');
  assert.equal(bio.body, 'Synthetic profile');
  assert.ok(unspecifiedReply.text.includes(bio.body));
  assert.doesNotMatch(unspecifiedReply.text, /Second profile|Third profile|Synthetic illustration|Synthetic alt|发起人/);
  assert.deepEqual(bio.alternatives, ['Second profile', 'Third profile']);
  assert.equal(unspecified.imageBrief.prompt, 'Synthetic illustration');
  assert.equal(unspecified.imageBrief.altText, 'Synthetic alt');
  assert.equal(unspecifiedReply.text.split(cmoFixtureSource).length - 1, 1, 'A shared source appears once per batch.');
  assert.doesNotMatch(unspecifiedReply.text, /哪个平台|确认平台|待确认发布平台|发在 X 上/);
  const otherPlatform = evidence.replies.find(reply => reply.threadId === '1000.008');
  assert.match(otherPlatform?.text ?? '', /目前只支持 X/, 'A request for another platform is answered with the X-only reply.');
  assert.equal(readStatus(settings.dbPath).drafts.length, 3, 'The unsupported platform request starts no editorial run.');
  console.log('Verified skill and reference reads, web tool availability, one same-thread saved draft reply, queue inspection without a new run, member delegation, pause, sandbox failure, scheduled planning, X-only drafting with owner review, the unsupported-platform reply, and usage.');
} catch (error) {
  if (gatewayOutput) process.stderr.write(gatewayOutput);
  throw error;
} finally {
  if (gateway && gateway.exitCode === null) {
    const stopped = new Promise(resolve => gateway.once('exit', resolve));
    gateway.kill();
    await Promise.race([stopped, delay(4000)]);
    if (gateway.exitCode === null) gateway.kill('SIGKILL');
  }
  inference.closeAllConnections();
  await new Promise(resolve => inference.close(resolve));
  rmSync(temp, { recursive: true, force: true });
}
