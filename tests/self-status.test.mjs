// #380: read-only self-status for the Super Agent (synthetic files only).
import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSelfStatus, localDate, summarizeUsage, validateSelfStatusConfig } from '../plugins/rein-acp/self-status.mjs';
import { listCronJobs } from '../plugins/rein-acp/cron-diagnostics.mjs';
import { createReceiptReplies } from '../plugins/rein-acp/receipt-reply.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';

const DEV = 'CDEV00001';
const DEV_THREAD = `agent:main:slack:channel:${DEV.toLowerCase()}:thread:1796183337.468799`;
// 2026-12-01 19:49 PST, the time of the #380 request: "yesterday" is 2026-11-30 in Los Angeles.
const NOW = Date.parse('2026-12-02T03:49:00Z');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'self-status-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dirs = Object.fromEntries(['state', 'media', 'workspace', 'skills', 'outside'].map(name => [name, join(root, name)]));
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
  const ledger = join(root, 'usage.jsonl');
  const row = (t, extra = {}) => JSON.stringify({ t, agent: 'OpenAI', provider: 'google', model: 'models/gemini-3.8-flash',
    in: 1000, out: 50, cache_read: 9000, cache_write: 0, status: 200, session: 'SESSION-SECRET-ID', callerKeyName: 'Router Console KEY',
    response_id: 'RESPONSE-ID', ...extra });
  writeFileSync(ledger, [
    row('2026-11-30T07:59:59Z'),                       // 11-29 23:59:59 PST
    row('2026-11-30T08:00:00Z'),                       // 11-30 00:00 PST
    row('2026-12-01T07:59:59Z', { status: 500, provider: 'bailian', model: 'qwen' }), // 11-30 23:59:59 PST
    row('2026-12-01T08:00:00Z'),                       // 12-01 00:00 PST
    // Not gateway calls, as the daily receipt counts them: reported or log rows, rejected, provider-less failures.
    row('2026-11-30T20:00:00.123456789Z', { source: 'reported', in: 999999 }),
    row('2026-11-30T20:00:01Z', { rejected: true, in: 999999 }),
    row('2026-11-30T20:00:02Z', { provider: '', status: 502, in: 999999 }),
    // An auto request is labelled by the served model; an err counts as failed even with status 200.
    row('2026-11-30T21:00:00Z', { model: 'auto', served: 'models/gemini-3.8-pro', err: 'stream ended' }),
    'not json',
  ].join('\n') + '\n');
  const config = validateSelfStatusConfig({ usageLedger: ledger, receiptStateDir: dirs.state, receiptMediaDir: dirs.media,
    receiptReplyChannelId: DEV, receiptJob: 'nori-daily-agent-receipt', workspaceDir: dirs.workspace, skillsDirs: [dirs.skills] });
  const calls = { inspect: 0 };
  const make = ({ owner = false, cronDiagnosticsChannelId } = {}) => createSelfStatus({ config, cronDiagnosticsChannelId, agentId: 'main', developmentChannelIds: [DEV], clock: () => NOW,
    isOwner: () => owner,
    sources: {
      listCron: () => [{ name: 'nori-daily-agent-receipt', enabled: true, schedule: { kind: 'cron', expr: '30 7 * * *', tz: 'America/Los_Angeles' },
        lastStatus: 'error', consecutiveErrors: 1, lastRunAtMs: Date.parse('2026-12-01T15:30:00Z'), nextRunAtMs: Date.parse('2026-12-02T15:30:00Z') }],
      inspectCron: names => { calls.inspect++; return names.map(name => ({ name, enabled: true, latestFailure: { status: 'error', recordedReasons: ['command exited with code 1'] } })); },
    } });
  const ctx = (extra = {}) => ({ agentId: 'main', sessionKey: DEV_THREAD, assertInvocationCurrent() {}, ...extra });
  const call = async (status, args, c = ctx()) => {
    const tool = status.toolFactory.create(c);
    const result = await tool.execute('call-1', args);
    return result.details;
  };
  return { root, dirs, config, make, ctx, call, calls };
}

test('config: absolute fixed roots only, a valid time zone, no unknown keys', () => {
  const base = { usageLedger: '/a/usage.jsonl', receiptStateDir: '/a/state', receiptMediaDir: '/a/media', receiptJob: 'job', workspaceDir: '/a/ws' };
  assert.equal(validateSelfStatusConfig(undefined), undefined);
  assert.equal(validateSelfStatusConfig(base).timeZone, 'America/Los_Angeles');
  for (const bad of [{ ...base, usageLedger: 'usage.jsonl' }, { ...base, workspaceDir: '/a/../etc' }, { ...base, receiptJob: '' },
    { ...base, timeZone: 'Mars/Olympus' }, { ...base, skillsDirs: Array(9).fill('/s') }, { ...base, skillsDirs: ['rel'] },
    { ...base, path: '/etc' }, { ...base, receiptJob: undefined }, []])
    assert.throws(() => validateSelfStatusConfig(bad), /rein_self_status_config_invalid/, JSON.stringify(bad));
});

test('the tool exists only for the channel agent in its development channel and its owner main session', t => {
  const { make, ctx } = fixture(t);
  const status = make();
  for (const sessionKey of [DEV_THREAD, `agent:main:slack:channel:${DEV.toLowerCase()}`, 'agent:main:main', 'AGENT:MAIN:MAIN'])
    assert.equal(status.toolFactory.create(ctx({ sessionKey })).name, 'rein_self_status', sessionKey);
  for (const c of [ctx({ sessionKey: `agent:main:slack:channel:${DEV.toLowerCase()}x:thread:1` }), ctx({ sessionKey: 'agent:main:slack:channel:cpublic01' }),
    ctx({ sessionKey: 'agent:main:subagent:abc' }), ctx({ sessionKey: 'agent:main:discord:channel:1' }), ctx({ agentId: 'nori-community' }),
    ctx({ agentId: 'nori-development', sessionKey: `agent:nori-development:slack:channel:${DEV.toLowerCase()}` }), ctx({ sessionKey: undefined }),
    ctx({ assertInvocationCurrent: undefined })])
    assert.equal(status.toolFactory.create(c), null, JSON.stringify(c));
});

test('a stale invocation is refused before and after the read', async t => {
  const { make, ctx } = fixture(t);
  let current = true;
  const tool = make().toolFactory.create(ctx({ assertInvocationCurrent() { if (!current) throw Error('invocation_not_current'); } }));
  current = false;
  await assert.rejects(tool.execute('call-1', { action: 'self_overview' }), /invocation_not_current/);
});

test('usage_summary: Los Angeles days, defaults to yesterday, aggregates only', async t => {
  const { make, call } = fixture(t);
  const summary = await call(make(), { action: 'usage_summary' });
  assert.equal(localDate(NOW, 'America/Los_Angeles'), '2026-12-01');
  assert.deepEqual([summary.from, summary.to], ['2026-11-30', '2026-11-30'], 'yesterday in Los Angeles, not UTC');
  assert.deepEqual(summary.days, [{ date: '2026-11-30', calls: 3, failed: 2, input: 3000, cacheRead: 27000, cacheWrite: 0, output: 150, promptTokens: 30000 }]);
  assert.deepEqual(summary.models.map(m => m.model), ['google/models/gemini-3.8-flash', 'bailian/qwen', 'google/models/gemini-3.8-pro']);
  assert.equal(summary.excludedNonGatewayRows, 3);
  assert.equal(summary.unreadableLines, 1);
  assert.equal(summary.coverage, undefined, 'the whole ledger was read');
  assert.match(summary.scope, /Magpie gateway, counted as the daily receipt counts gateway rows/);
  assert.doesNotMatch(JSON.stringify(summary), /SESSION-SECRET-ID|Router Console KEY|RESPONSE-ID|callerKey|response_id/);
  const range = await call(make(), { action: 'usage_summary', from: '2026-11-29', to: '2026-12-01' });
  assert.deepEqual(range.days.map(day => [day.date, day.calls]), [['2026-11-29', 1], ['2026-11-30', 3], ['2026-12-01', 1]]);
  assert.equal(range.totals.calls, 5);
  for (const args of [{ from: '2026-12-02' }, { from: '2026-10-01', to: '2026-11-30' }, { from: '2026-11-30', to: '2026-11-29' },
    { from: '2026-02-30' }, { from: '30-11-2026' }])
    await assert.rejects(call(make(), { action: 'usage_summary', ...args }), /self_status_invalid_(date|range)/, JSON.stringify(args));
  await assert.rejects(call(make(), { action: 'usage_summary', path: '/etc/passwd' }), /self_status_invalid_arguments/);
  await assert.rejects(call(make(), { action: 'read_file' }), /self_status_invalid_arguments/);
});

test('usage_summary reads only the newest 32 MiB of a large ledger, says so, and hides host paths on failure', async t => {
  const { root, config } = fixture(t);
  const big = join(root, 'big.jsonl');
  const old = JSON.stringify({ t: '2026-10-01T12:00:00Z', provider: 'google', model: 'm', in: 1, out: 1, status: 200, pad: 'x'.repeat(900) });
  writeFileSync(big, `${old}\n`.repeat(36_000) + JSON.stringify({ t: '2026-11-30T20:00:00Z', provider: 'google', model: 'm', in: 5, out: 1, status: 200 }) + '\n');
  const status = createSelfStatus({ config: { ...config, usageLedger: big }, agentId: 'main', developmentChannelIds: [DEV], clock: () => NOW, sources: {} });
  const tool = status.toolFactory.create({ agentId: 'main', sessionKey: DEV_THREAD, assertInvocationCurrent() {} });
  const recent = (await tool.execute('c', { action: 'usage_summary' })).details;
  assert.equal(recent.totals.calls, 1);
  assert.equal(recent.coverage, undefined, 'yesterday lies inside the read');
  const early = (await tool.execute('c', { action: 'usage_summary', from: '2026-09-15', to: '2026-10-15' })).details;
  assert.match(early.coverage, /^partial: the ledger read starts at 2026-10-01T/);
  const missing = createSelfStatus({ config: { ...config, usageLedger: join(root, 'nope.jsonl') }, agentId: 'main', developmentChannelIds: [DEV], clock: () => NOW, sources: {} })
    .toolFactory.create({ agentId: 'main', sessionKey: DEV_THREAD, assertInvocationCurrent() {} });
  await assert.rejects(missing.execute('c', { action: 'usage_summary' }), error => error.message === 'self_status_ledger_unavailable');
  symlinkSync(big, join(root, 'link.jsonl'));
  const linked = createSelfStatus({ config: { ...config, usageLedger: join(root, 'link.jsonl') }, agentId: 'main', developmentChannelIds: [DEV], clock: () => NOW, sources: {} })
    .toolFactory.create({ agentId: 'main', sessionKey: DEV_THREAD, assertInvocationCurrent() {} });
  await assert.rejects(linked.execute('c', { action: 'usage_summary' }), /self_status_ledger_unavailable/, 'a symlinked ledger is not followed');
});

test('receipt_status: the recorded state, never a regeneration; failure reasons only for an owner', async t => {
  const { dirs, make, call, calls } = fixture(t);
  writeFileSync(join(dirs.media, 'nori-usage-2026-11-29.png'), 'png');
  writeFileSync(join(dirs.outside, 'leak.png'), 'png');
  writeFileSync(join(dirs.state, '2026-11-29-C0CG9BQQ4Q0.json'), JSON.stringify({ channelId: 'C0CG9BQQ4Q0', date: '2026-11-29', status: 'sent',
    startedAt: '2026-11-30T15:30:00Z', completedAt: '2026-11-30T15:30:16Z', messageId: '1796.1', png: join(dirs.media, 'nori-usage-2026-11-29.png') }));
  writeFileSync(join(dirs.state, '2026-11-28-C0CG9BQQ4Q0.json'), JSON.stringify({ status: 'sent', png: join(dirs.outside, 'leak.png') }));
  writeFileSync(join(dirs.state, '2026-11-29-C0CG9BQQ4Q0-revision-pricing-v2.json'), '{}');
  symlinkSync(join(dirs.outside, 'leak.png'), join(dirs.media, 'link.png'));
  writeFileSync(join(dirs.state, '2026-11-27-C0CG9BQQ4Q0.json'), JSON.stringify({ status: 'sent', png: join(dirs.media, 'link.png') }));
  const sent = await call(make(), { action: 'receipt_status', date: '2026-11-29' });
  assert.deepEqual(sent.receipts, [{ channelId: 'C0CG9BQQ4Q0', status: 'sent', startedAt: '2026-11-30T15:30:00Z', completedAt: '2026-11-30T15:30:16Z', slackMessageTs: '1796.1', imageAvailable: true }]);
  assert.equal(sent.regenerated, false);
  assert.deepEqual(sent.job, { name: 'nori-daily-agent-receipt', status: 'owner_only' });
  const member = await call(make({ cronDiagnosticsChannelId: DEV }), { action: 'receipt_status' });
  assert.equal(member.job.status, 'use_rein_task_cron_diagnosis');
  assert.equal(calls.inspect, 0, 'a non-owner never reads the run ledger');
  assert.equal((await call(make(), { action: 'receipt_status', date: '2026-11-28' })).receipts[0].imageAvailable, false, 'an image outside the media root is not reported');
  assert.equal((await call(make(), { action: 'receipt_status', date: '2026-11-27' })).receipts[0].imageAvailable, false, 'a symlink out of the media root is not followed');
  // The #380 case: yesterday (11-30) has no receipt because the 12-01 07:30 run failed.
  const missing = await call(make({ owner: true }), { action: 'receipt_status' });
  assert.equal(missing.date, '2026-11-30');
  assert.deepEqual(missing.receipts, []);
  assert.match(missing.note, /No receipt was recorded/);
  assert.deepEqual(missing.job.latestFailure.recordedReasons, ['command exited with code 1']);
  assert.ok(!JSON.stringify(missing).includes(join(dirs.state)), 'no host paths in the result');
  rmSync(dirs.state, { recursive: true });
  const unknown = await call(make(), { action: 'receipt_status' });
  assert.equal(unknown.stateDirectory, 'unavailable');
  assert.match(unknown.note, /could not be read/, 'an unreadable directory is not reported as "no receipt"');
});

test('self_overview: workspace without credential-like names, skills with descriptions, jobs without payloads', async t => {
  const { dirs, make, call } = fixture(t);
  for (const name of ['AGENTS.md', 'notes.txt', '.env', '.env.local', 'SECRETs.md', 'openclaw.json', 'auth-profiles.json', 'state.sqlite', 'deploy.key', '.hidden'])
    writeFileSync(join(dirs.workspace, name), 'x');
  mkdirSync(join(dirs.workspace, 'skills'));
  mkdirSync(join(dirs.skills, 'nori-task-loop'));
  writeFileSync(join(dirs.skills, 'nori-task-loop', 'SKILL.md'), '---\nname: nori-task-loop\ndescription: "Run background work and report back."\n---\nbody secret');
  mkdirSync(join(dirs.skills, 'no-skill-md'));
  for (const name of ['secrets', 'slack.env', 'credentials.json', 'token-cache.json', 'service-account-x.json', 'vault.kdbx']) writeFileSync(join(dirs.workspace, name), 'x');
  // A SKILL.md that is a symlink is not followed; a skill directory symlinked from inside the roots is listed in full.
  writeFileSync(join(dirs.outside, 'leak.md'), '---\ndescription: outside secret\n---\n');
  mkdirSync(join(dirs.skills, 'linked-md'));
  symlinkSync(join(dirs.outside, 'leak.md'), join(dirs.skills, 'linked-md', 'SKILL.md'));
  mkdirSync(join(dirs.outside, 'external-skill'));
  writeFileSync(join(dirs.outside, 'external-skill', 'SKILL.md'), '---\ndescription: external description\n---\n');
  symlinkSync(join(dirs.outside, 'external-skill'), join(dirs.skills, 'external-link'));
  symlinkSync(join(dirs.skills, 'nori-task-loop'), join(dirs.skills, 'alias-skill'));
  const overview = await call(make(), { action: 'self_overview' });
  assert.deepEqual(overview.workspace.map(item => item.name), ['AGENTS.md', 'notes.txt', 'skills']);
  assert.deepEqual(overview.skills, [{ name: 'alias-skill', description: 'Run background work and report back.' },
    { name: 'external-link', description: null }, { name: 'linked-md', description: null },
    { name: 'no-skill-md', description: null }, { name: 'nori-task-loop', description: 'Run background work and report back.' }]);
  assert.doesNotMatch(JSON.stringify(overview), /outside secret|external description/);
  assert.deepEqual(overview.cronJobs[0], { name: 'nori-daily-agent-receipt', enabled: true, schedule: { kind: 'cron', expr: '30 7 * * *', tz: 'America/Los_Angeles' },
    lastStatus: 'error', consecutiveErrors: 1, lastRunAt: '2026-12-01 07:30 PST', nextRunAt: '2026-12-02 07:30 PST' });
  assert.equal(overview.today, '2026-12-01');
  assert.doesNotMatch(JSON.stringify(overview), /body secret/);
});

test('output is capped by shortening lists, never by cutting a value', async t => {
  const { dirs, make, call } = fixture(t);
  for (let i = 0; i < 100; i++) writeFileSync(join(dirs.workspace, `file-${String(i).padStart(3, '0')}-${'x'.repeat(150)}.md`), 'x');
  const overview = await call(make(), { action: 'self_overview' });
  assert.equal(overview.truncated, true);
  assert.ok(JSON.stringify(overview).length <= 12_000);
  assert.ok(overview.workspace.length > 0 && overview.workspace.length < 100);
});

test('summarizeUsage counts only non-negative integers and keeps unreadable lines visible', () => {
  const text = [JSON.stringify({ t: '2026-11-30T12:00:00Z', in: -5, out: 1.5, cache_read: 'x', cache_write: 7, status: 200 }), '{', JSON.stringify({ t: 'bad' })].join('\n');
  const summary = summarizeUsage(text, { from: '2026-11-30', to: '2026-11-30', timeZone: 'America/Los_Angeles' });
  assert.deepEqual(summary.days[0], { date: '2026-11-30', calls: 1, failed: 0, input: 0, cacheRead: 0, cacheWrite: 7, output: 0, promptTokens: 7 });
  assert.equal(summary.unreadableLines, 2);
});

test('listCronJobs returns the agent operator jobs with schedule and run state only', t => {
  const dir = mkdtempSync(join(tmpdir(), 'self-cron-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const database = join(dir, 'state.sqlite'), db = new DatabaseSync(database);
  db.exec(`CREATE TABLE cron_jobs(store_key,job_id,name,agent_id,owner_agent_id,job_json,state_json,enabled,sort_order);
    INSERT INTO cron_jobs VALUES
      ('store','r','nori-daily-agent-receipt','main',NULL,'{"sessionTarget":"isolated","schedule":{"kind":"cron","expr":"30 7 * * *","tz":"America/Los_Angeles"},"payload":{"kind":"command","command":"python3 send.py --token SECRET"},"delivery":{"to":"channel:C1"}}','{"lastStatus":"error","consecutiveErrors":1,"lastRunAtMs":100,"nextRunAtMs":200,"lastError":"private detail"}',1,1),
      ('store','s','session bound','main',NULL,'{"sessionTarget":"session:agent:main:slack:channel:c1","schedule":{"kind":"every","everyMs":60000}}','{}',1,6),
      ('store','t','thread job','main',NULL,'{"sessionKey":"agent:main:slack:channel:c1:thread:1","schedule":{"kind":"every","everyMs":60000}}','{}',1,2),
      ('store','o','owned','main',NULL,'{"owner":{"accountId":"a"},"schedule":{"kind":"every","everyMs":60000}}','{}',1,3),
      ('store','x','other agent','nori-community',NULL,'{"schedule":{"kind":"every","everyMs":60000}}','{}',1,4),
      ('other','y','other store','main',NULL,'{"schedule":{"kind":"every","everyMs":60000}}','{}',1,5);`);
  db.close();
  const jobs = listCronJobs({ database, store: 'store', agentId: 'main' });
  assert.deepEqual(jobs, [{ name: 'nori-daily-agent-receipt', enabled: true, schedule: { kind: 'cron', expr: '30 7 * * *', tz: 'America/Los_Angeles' },
    lastStatus: 'error', consecutiveErrors: 1, lastRunAtMs: 100, nextRunAtMs: 200 }]);
  assert.doesNotMatch(JSON.stringify(jobs), /SECRET|send\.py|private detail|channel:C1/);
  assert.throws(() => listCronJobs({ database: join(dir, 'missing', 'db.sqlite'), store: 'store', agentId: 'main' }), /cron_receipt_store_unavailable/);
});

test('a development session may read itself (status tool, catalogs, whole skills, scheduler list/status); credentials and scheduler writes stay blocked', async () => {
  const config = { channel: { channelId: 'CTEST001', accountId: 'default', agentId: 'main', workspaceId: 'TWORK0001' }, additionalChannelIds: [DEV] };
  const runtime = createTaskLoop({ config, authorize: async () => true });
  const ctx = { agentId: 'main', runId: 'r1', sessionKey: DEV_THREAD, channelContext: { chat: { id: DEV } } };
  const call = (toolName, params = {}) => runtime.beforeToolCall({ toolName, params }, ctx);
  const dispatch = (id, args = {}) => runtime.beforeToolCall({ toolName: 'dispatch_action', params: { id, args } }, ctx);
  for (const name of ['rein_self_status', 'tool_search', 'skills_search']) {
    assert.equal(await call(name, { action: 'usage_summary', query: 'x' }), undefined, name);
    assert.equal(await dispatch(name), undefined, `${name} via dispatch_action`);
  }
  // Tool Search returns the plugin tool by its catalog id; rein-acp's own id names the bare tool.
  assert.equal(await dispatch('openclaw:rein-acp:rein_self_status', { action: 'self_overview' }), undefined);
  assert.equal(await dispatch('openclaw:core:tool_search', { query: 'usage' }), undefined);
  // Owner principle: permission disputes in the development channel default to allow; credentials and destructive
  // operations stay blocked.
  for (const [name, params] of [['skills_read', { name: 'nori-task-loop' }], ['skills_read', { name: 'x', relativePath: 'references/guide.md' }],
    ['automations', { action: 'list' }], ['automations', { action: 'list', includeDisabled: true }], ['automations', { action: 'status' }], ['cron', { action: 'list' }]]) {
    assert.equal(await call(name, params), undefined, `${name} ${JSON.stringify(params)}`);
    assert.equal(await dispatch(name, params), undefined, `${name} via dispatch ${JSON.stringify(params)}`);
  }
  assert.equal(await dispatch('openclaw:core:automations', { action: 'list' }), undefined);
  // #396: host tools are admitted here; rein-host-guard refuses credential paths such as .env for this session.
  for (const [name, params] of [['exec', { command: 'git status' }], ['read', { path: '/home/ubuntu/rein-agent/workspace/AGENTS.md' }], ['ls', {}], ['agents_list', {}]])
    assert.equal(await call(name, params), undefined, name);
  for (const [name, params] of [
    // Companion files with credential-like names, at any depth.
    ['skills_read', { name: 'x', relativePath: '.env' }], ['skills_read', { name: 'x', relativePath: 'config/.env.local' }],
    ['skills_read', { name: 'x', relativePath: 'secrets/api.json' }], ['skills_read', { name: 'x', relative_path: 'auth-profiles.json' }],
    ['skills_read', { name: 'x', relativePath: 'keys/deploy.pem' }], ['skills_read', { name: 'x', relativePath: 'SECRETs.md' }],
    // Scheduler mutations and full-payload reads keep their existing rules.
    ['automations', { action: 'get', jobId: 'j' }], ['cron', { action: 'runs', jobId: 'j' }], ['automations', { action: 'add', job: {} }],
    ['automations', { action: 'update', jobId: 'j' }], ['automations', { action: 'remove', jobId: 'j' }], ['automations', { action: 'run', jobId: 'j' }],
    ['automations', {}]])
    assert.equal((await call(name, params))?.block, true, `${name} ${JSON.stringify(params)}`);
});

test('rein-acp accepts selfStatus only with the task loop, and validates it', async () => {
  const { validateAcpConfig } = await import('../plugins/rein-acp/runtime.mjs');
  const base = { enabled: true, channel: { accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', agentId: 'main', botTokenEnvVar: 'TEST_SLACK_TOKEN' },
    harnessAgentId: 'codex', cwd: '/tmp/rein-acp-fixture' };
  const selfStatus = { usageLedger: '/a/usage.jsonl', receiptStateDir: '/a/state', receiptMediaDir: '/a/media', receiptJob: 'job', workspaceDir: '/a/ws' };
  assert.equal(validateAcpConfig({ ...base, taskLoop: true, additionalChannelIds: [DEV], selfStatus }).selfStatus.timeZone, 'America/Los_Angeles');
  assert.equal(validateAcpConfig({ ...base, taskLoop: true, additionalChannelIds: [DEV] }).selfStatus, undefined);
  assert.throws(() => validateAcpConfig({ ...base, selfStatus }), /rein_self_status_requires_task_loop/);
  assert.throws(() => validateAcpConfig({ ...base, taskLoop: true, selfStatus: { ...selfStatus, workspaceDir: 'ws' } }), /rein_self_status_config_invalid/);
});

test('skill companion files: dot-files and any credential-like segment are refused, ordinary companions are readable', async () => {
  const { developmentReadOnly } = await import('../plugins/rein-acp/task-loop.mjs');
  const read = relativePath => developmentReadOnly({ name: 'skills_read', params: { name: 'x', relativePath } });
  for (const path of ['google-service-account.json', 'application_default_credentials.json', 'client_secret_1.apps.googleusercontent.com.json',
    'credentials', 'credentials.yaml', '.aws/credentials', '.netrc', '.npmrc', '.pypirc', '.git-credentials', '.envrc', '.token', 'token.txt',
    'api_key.txt', 'secret.txt', 'secrets.json', 'secrets.yaml', '.secrets', 'oauth.json', 'auth.json', 'auth-profiles.json.bak',
    'providers.json.bak', '.htpasswd', 'keys/deploy.pem', 'x/id_ed25519', 'state.sqlite-wal', 'prod.env', 'nested/.hidden/readme.md'])
    assert.equal(read(path), false, path);
  for (const path of ['references/guide.md', 'scripts/run.py', 'assets/logo.png', 'templates/report.md', 'SKILL.md', 'config.json', 'docs/author-notes.md'])
    assert.equal(read(path), true, path);
  assert.equal(developmentReadOnly({ name: 'skills_read', params: { name: 'x' } }), true, 'the skill itself');
});

test('native scheduler list/status pass before the scheduling ingress with native parameters only; other actions still reach it', async () => {
  const ingress = [];
  const config = { channel: { channelId: 'CTEST001', accountId: 'default', agentId: 'main', workspaceId: 'TWORK0001' }, additionalChannelIds: [DEV] };
  const runtime = createTaskLoop({ config, authorize: async () => true, schedulingChannels: [DEV],
    scheduling: { observe() {}, beforeToolCall: async event => { ingress.push(event.params?.action ?? event.params?.args?.action); return { block: true, blockReason: 'ingress' }; } } });
  const src = { runId: 'dev-run', agentId: 'main', sessionKey: DEV_THREAD, sessionId: 's', channel: 'slack', accountId: 'default',
    chatId: DEV, senderId: 'UOWNER01', trigger: 'user' };
  await runtime.beforeAgentRun({}, src);
  const ctx = { runId: src.runId, agentId: 'main', sessionKey: src.sessionKey, requester: { channel: 'slack', accountId: 'default', senderId: src.senderId }, toolCallId: 'c' };
  const call = (toolName, params) => runtime.beforeToolCall({ toolName, params }, ctx);
  const dispatch = (id, args) => runtime.beforeToolCall({ toolName: 'dispatch_action', params: { id, args } }, ctx);
  for (const params of [{ action: 'list' }, { action: 'status' }, { action: 'list', includeDisabled: true, limit: 10, offset: 0, agentId: 'main' }]) {
    assert.equal(await call('automations', params), undefined, JSON.stringify(params));
    assert.equal(await dispatch('openclaw:core:automations', params), undefined, `dispatch ${JSON.stringify(params)}`);
  }
  assert.deepEqual(ingress, [], 'list/status never reach the ingress');
  for (const params of [{ action: 'get', jobId: 'j' }, { action: 'runs', jobId: 'j' }, { action: 'add', job: {} }, { action: 'list', gatewayUrl: 'ws://127.0.0.1:1' },
    { action: 'list', gatewayToken: 'x' }, { action: 'LIST' }])
    assert.equal((await call('automations', params))?.block, true, JSON.stringify(params));
  assert.equal((await dispatch('openclaw:core:automations', { action: 'runs', jobId: 'j' }))?.block, true);
  assert.ok(ingress.includes('get') && ingress.includes('runs') && ingress.includes('add'), `other actions reach the ingress: ${ingress}`);
});

test('the native payload gets the recorded image only for the authorized owner, input and approved thread', async t => {
  const { dirs, make, call, config: statusConfig } = fixture(t);
  const date = '2026-11-29', channelId = 'CFIXTURE1', senderId = 'UOWNER01';
  mkdirSync(join(dirs.media, date));
  const png = join(dirs.media, date, `nori-usage-${date}.png`);
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex');
  writeFileSync(png, bytes);
  const file = join(dirs.state, `${date}-${channelId}.json`);
  const record = { date, channelId, png, status: 'sent', messageId: 'FFIXTURE1' };
  writeFileSync(file, JSON.stringify(record));
  const receipt = async owner => (await call(make({ owner }), { action: 'receipt_status', date })).receipts[0];
  assert.equal((await receipt(true)).copyAvailableHere, true);
  assert.equal((await receipt(false)).copyAvailableHere, undefined);
  assert.equal((await receipt(false)).slackFileId, 'FFIXTURE1');
  assert.equal((await receipt(false)).slackMessageTs, null);
  assert.ok(!JSON.stringify(await receipt(true)).includes(dirs.media));
  const config = { selfStatus: statusConfig, additionalChannelIds: [DEV], channel: { accountId: 'a', agentId: 'main', workspaceId: 'TFIXTURE1' } };
  const live = { commands: { ownerAllowFrom: ['slack:' + senderId] }, plugins: { entries: { 'rein-acp': { config } } } };
  const replies = createReceiptReplies({ config, liveConfig: () => live, authorize: async () => true });
  const source = { runId: 'r', senderId, sessionKey: DEV_THREAD, chatId: DEV, accountId: 'a' };
  const fact = { date, channelId };
  assert.equal(replies.prepare({ ...source, chatId: 'COTHER01' }, '1.2', fact), false);
  assert.equal(replies.prepare(source, '1.2', fact), true);
  const ctx = { ...source, channelId: 'slack', messageId: '1.2', conversationId: 'channel:' + DEV };
  const event = { kind: 'final', payload: { text: '小票' } };
  for (const mismatch of [{ sessionKey: 'other' }, { conversationId: 'channel:COTHER01' }, { senderId: 'UOTHER01' }, { accountId: 'b' }, { messageId: '1.3' }])
    assert.equal(await replies.sending(event, { ...ctx, ...mismatch }), undefined);
  const { payload } = await replies.sending(event, ctx);
  assert.deepEqual(readFileSync(payload.mediaUrl), bytes);
  assert.equal(payload.replyToId, DEV_THREAD.split(':thread:')[1]);
  assert.equal(await replies.sending(event, ctx), undefined, 'a second final chunk does not upload again');
  replies.prepare(source, '1.2', fact);
  writeFileSync(file, JSON.stringify({ ...record, status: 'uncertain' }));
  assert.deepEqual((await replies.sending(event, ctx)).payload.mediaUrls, []);
  replies.prepare(source, '1.2', fact);
  live.commands.ownerAllowFrom = [];
  assert.deepEqual(await replies.sending(event, ctx), { cancel: true });
});

function skillFixture(t) {
  const f = fixture(t);
  const config = validateSelfStatusConfig({ ...f.config, skillPaging: true });
  let now = NOW;
  const cron = () => { f.calls.inspect++; return []; };
  const makePage = (authorizeSkillPage = async () => true) => createSelfStatus({ config, agentId: 'main',
    developmentChannelIds: [DEV], clock: () => now, authorizeSkillPage,
    sources: { listCron: cron, inspectCron: cron } });
  const install = (root, name, description) => {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\ndescription: ${description}\n---\nbody secret`);
    return dir;
  };
  return { ...f, config, makePage, install, expire: () => { now += 600_000; } };
}

test('skill_page resumes after the last displayed skill across 80 + 40 entries, even under a small budget', async t => {
  const { config, dirs, ctx, install, makePage, calls } = skillFixture(t);
  config.skillsDirs.push(dirs.outside);
  const tool = makePage().toolFactory.create(ctx());
  const expected = [];
  for (const [source, root] of config.skillsDirs.entries()) {
    for (let i = (source ? 40 : 80) - 1; i >= 0; i--) {
      const name = 'skill-' + String(i).padStart(3, '0');
      install(root, name, 'x');
      expected.push({ source, name, description: 'x'.repeat(200) });
    }
  }
  const short = (await tool.execute('overview', { action: 'self_overview' })).details;
  assert.equal(short.skills.length, 60);
  assert.equal(short.skillsTruncated, true);
  assert.equal(short.truncated, true);
  for (const { name, source } of expected) install(config.skillsDirs[source], name, 'x'.repeat(300));
  const overview = (await tool.execute('overview', { action: 'self_overview' })).details;
  assert.equal(overview.skills.length, 30);
  assert.equal(overview.skillsTruncated, true);
  const actual = [];
  let cursor, pages = 0, largest = 0;
  do {
    const { content, details } = await tool.execute('page', { action: 'skill_page', maxChars: 1024, cursor });
    assert.deepEqual(details, JSON.parse(content[0].text));
    largest = Math.max(largest, content[0].text.length);
    assert.ok(largest <= 1024);
    assert.deepEqual(Object.keys(details), ['action', 'sources', 'skills', 'nextCursor']);
    assert.deepEqual(details.sources, ['available', 'available']);
    assert.ok(details.skills.length > 0 && ++pages <= 120);
    actual.push(...details.skills);
    cursor = details.nextCursor;
  } while (cursor !== null);
  assert.equal(calls.inspect, 2, 'only the two legacy overviews read cron');
  assert.deepEqual(actual, expected.sort((a, b) => a.source - b.source || a.name.localeCompare(b.name)));
  t.diagnostic(`${actual.length} skills in ${pages} pages, largest JSON ${largest} characters`);
});

test('skill_page distinguishes empty and unavailable roots and contains hidden and escaping links', async t => {
  const { config, dirs, root, call, makePage, install } = skillFixture(t);
  config.skillsDirs.push(dirs.workspace, join(root, 'missing'));
  const hidden = install(dirs.skills, '.hidden', 'hidden secret');
  install(dirs.skills, 'credentials.json', 'credential secret');
  const outside = install(dirs.outside, 'external', 'outside secret');
  const inside = install(dirs.skills, 'real', 'safe');
  symlinkSync(inside, join(dirs.skills, 'alias'));
  symlinkSync(hidden, join(dirs.skills, 'private'));
  symlinkSync(outside, join(dirs.skills, 'escape'));
  mkdirSync(join(dirs.skills, 'linked'));
  symlinkSync(join(outside, 'SKILL.md'), join(dirs.skills, 'linked', 'SKILL.md'));
  install(dirs.skills, 'path', 'Located at ' + outside);
  const status = makePage();
  const page = await call(status, { action: 'skill_page' });
  assert.deepEqual(page.sources, ['available', 'empty', 'unavailable']);
  assert.deepEqual(page.skills.map(s => [s.name, s.description]), [
    ['alias', 'safe'], ['escape', null], ['linked', null], ['path', null], ['private', null], ['real', 'safe']]);
  assert.equal(page.nextCursor, null);
  assert.doesNotMatch(JSON.stringify(page), /secret|SKILL.md|\.hidden|credentials|\//);
  const overview = await call(status, { action: 'self_overview' });
  assert.equal(overview.skillsTruncated, true);
  assert.ok(overview.unavailable.includes('skillsDirs[2]'));
});

test('skill_page rejects stale, forged, expired, changed-scope and changed-source cursors', async t => {
  const { dirs, config, ctx, install, makePage, call, expire } = skillFixture(t);
  install(dirs.skills, 'a', 'one');
  install(dirs.skills, 'b', 'two');
  const status = makePage(), args = { action: 'skill_page', limit: 1 };
  const { nextCursor: cursor } = await call(status, args);
  assert.equal(cursor.length, 36);
  const next = { ...args, cursor };
  for (const extra of [{ sessionKey: 'agent:main:main' }, { sessionKey: DEV_THREAD + '1' }, { sessionId: 'other' },
    { requesterSenderId: 'UOTHER01' }, { deliveryContext: { accountId: 'other' } }])
    await assert.rejects(call(status, next, ctx(extra)), /invalid_cursor/);
  await assert.rejects(call(makePage(), next), /invalid_cursor/);
  await assert.rejects(call(status, { ...next, cursor: '0'.repeat(36) }), /invalid_cursor/);
  config.skillsDirs.push(dirs.outside);
  await assert.rejects(call(status, next), /invalid_cursor/);
  config.skillsDirs.pop();
  const parallel = await Promise.all([call(status, next), call(status, next)]);
  for (const p of parallel) assert.deepEqual(p.skills, [{ source: 0, name: 'b', description: 'two' }]);
  install(dirs.skills, '0', 'added before cursor');
  await assert.rejects(call(status, next), /invalid_cursor/);
  const first = await call(status, args);
  install(dirs.skills, 'b', 'changed description');
  await assert.rejects(call(status, { ...next, cursor: first.nextCursor }), /invalid_cursor/);
  const fresh = await call(status, args);
  expire();
  await assert.rejects(call(status, { ...next, cursor: fresh.nextCursor }), /invalid_cursor/);
});

test('skill_page checks admitted Slack membership and live configuration before reading and before release', async t => {
  const { config, ctx, dirs, install, makePage } = skillFixture(t);
  install(dirs.skills, 'a', 'one');
  install(dirs.skills, 'b', 'two');
  const channel = { agentId: 'main', accountId: 'default', workspaceId: 'TWORK001', channelId: 'CTEST001', botTokenEnvVar: 'TEST_TOKEN' };
  const acp = { enabled: true, taskLoop: true, channel, additionalChannelIds: [DEV], selfStatus: config };
  const live = structuredClone(acp);
  let member = true, checks = 0;
  const loop = createTaskLoop({ config: acp, liveConfig: () => ({ plugins: { entries: { 'rein-acp': { config: live } } } }),
    authorize: async () => { checks++; return member; } });
  const source = { agentId: 'main', runId: 'run', sessionKey: DEV_THREAD, channel: 'slack', accountId: 'default',
    chatId: DEV, senderId: 'UOWNER01', trigger: 'user' };
  const hook = { ...source, requester: { senderId: source.senderId, channel: 'slack', accountId: 'default' }, toolCallId: 'page' };
  const reader = ctx({ runId: source.runId, requesterSenderId: source.senderId, deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:' + DEV } });
  const status = makePage(loop.authorizeSkillPage);
  const args = { action: 'skill_page', limit: 1 };
  const event = { toolName: 'rein_self_status', params: args };
  const tool = status.toolFactory.create(reader);
  await assert.rejects(tool.execute('page', args), /access_denied/);
  assert.equal(await loop.beforeAgentRun({}, source), undefined);
  assert.equal(await loop.beforeToolCall({ toolName: 'dispatch_action', params: { id: 'openclaw:rein-acp:rein_self_status', args } }, hook), undefined);
  assert.equal(await loop.beforeToolCall(event, hook), undefined);
  const { details } = await tool.execute('page', args);
  assert.equal(checks, 3);
  loop.afterToolCall(event, hook);
  const next = { ...args, cursor: details.nextCursor };
  await assert.rejects(tool.execute('page', next), /access_denied/);
  assert.equal(await loop.beforeToolCall({ ...event, params: next }, hook), undefined);
  await assert.rejects(status.toolFactory.create({ ...reader, runId: 'other' }).execute('page', next), /access_denied/);
  member = false;
  await assert.rejects(tool.execute('page', next), /access_denied/);
  member = true;
  live.additionalChannelIds = [];
  await assert.rejects(tool.execute('page', next), /access_denied/);
  live.additionalChannelIds = [DEV];
  live.selfStatus.skillsDirs = [];
  await assert.rejects(tool.execute('page', next), /access_denied/);
  live.selfStatus.skillsDirs = [dirs.skills];
  let assertions = 0;
  reader.assertInvocationCurrent = () => { if (++assertions === 2) member = false; };
  await assert.rejects(tool.execute('page', next), /access_denied/);
  const owner = ctx({ sessionKey: 'agent:main:main', senderIsOwner: true });
  const main = status.toolFactory.create(owner);
  assert.equal((await main.execute('owner', args)).details.skills.length, 1);
  owner.senderIsOwner = false;
  await assert.rejects(main.execute('owner', args), /access_denied/);
});

test('skill_page opt-in, rollback, strict arguments and legacy actions', async t => {
  const { config, make, makePage, ctx, call } = skillFixture(t);
  assert.throws(() => validateSelfStatusConfig({ ...config, skillPaging: 1 }), /config_invalid/);
  const enabled = makePage();
  const schema = enabled.toolFactory.create(ctx()).parameters.properties;
  assert.ok(schema.action.enum.includes('skill_page') && schema.limit && schema.cursor && schema.maxChars);
  for (const extra of [{ path: '/' }, { date: '2026-01-01' }, { from: '2026-01-01' }, { limit: 0 }, { limit: 61 },
    { limit: 1.5 }, { maxChars: 1023 }, { maxChars: 12001 }, { cursor: null }, { cursor: '' }])
    await assert.rejects(call(enabled, { action: 'skill_page', ...extra }), /invalid_arguments/);
  for (const action of ['usage_summary', 'self_overview', 'receipt_status']) {
    assert.equal((await call(enabled, { action })).action, action);
    await assert.rejects(call(enabled, { action, limit: 1 }), /invalid_arguments/);
  }
  config.skillPaging = false;
  for (const status of [make(), makePage()]) {
    const legacy = status.toolFactory.create(ctx()).parameters.properties;
    assert.deepEqual(legacy.action.enum, ['usage_summary', 'receipt_status', 'self_overview']);
    assert.equal(legacy.cursor, undefined);
    await assert.rejects(call(status, { action: 'skill_page' }), /invalid_arguments/);
    assert.equal((await call(status, { action: 'self_overview' })).action, 'self_overview');
  }
});

test('self_overview marks output-only skill truncation and keeps complete legacy results unchanged', async t => {
  const { dirs, install, make, call } = skillFixture(t);
  const status = make();
  const overview = () => call(status, { action: 'self_overview' });
  for (let i = 0; i < 60; i++) install(dirs.skills, 'skill-' + i, 'short');
  const complete = await overview();
  assert.equal(complete.skills.length, 60);
  assert.equal(complete.skillsTruncated, undefined);
  for (let i = 0; i < 60; i++) install(dirs.skills, 'skill-' + i, 'x'.repeat(300));
  const shortened = await overview();
  assert.equal(shortened.skillsTruncated, true);
  assert.equal(shortened.skills.length, 30);
});
