import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { archiveEvents, checkJob, exposedCredentials, summarizeRun } from '../scripts/check-cron-access.mjs';
import { createHostGuard, credentialBlockReason, cronSessionOf, guardRuleOf, readBlockReason } from '../plugins/rein-host-guard/guard.mjs';
import { cronSessionOf as routerCronSessionOf, validateRunBudget } from '../plugins/rein-router/run-budget.mjs';

const JOB = '6c0222c1-192d-4679-8f1b-d29d506f1ccb';
const script = fileURLToPath(new URL('../scripts/check-cron-access.mjs', import.meta.url));

// Synthetic checkout: a job whose state is JSON below a credential glob, as for AI news.
function layout(globExceptPaths) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cron-access-')));
  for (const dir of ['runtime/news/state', 'runtime/openclaw/state', 'runtime/openclaw/agents/main/agent', 'workspace'])
    mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, 'runtime/news/config.json'), '{}');
  writeFileSync(join(root, 'runtime/news/state/ledger.json'), '{}');
  writeFileSync(join(root, 'runtime/news/news.env'), 'TOKEN=x');
  const guardConfig = { defaultCwd: join(root, 'workspace'), protectedPaths: [join(root, 'plugins')], readProtection: {
    paths: [join(root, 'runtime/openclaw/state')], globs: [join(root, 'runtime/**/openclaw*.json*')], names: [], walkablePaths: [], exemptSessionKeys: [],
    credentials: { globs: [join(root, 'runtime/**/*.env'), join(root, 'runtime/**/*.json'), join(root, 'runtime/**/*.json.*')],
      globExceptPaths: globExceptPaths(root) } } };
  return { root, guardConfig };
}

const line = message => JSON.stringify({ type: 'message', message });
const call = (name, args) => ({ role: 'assistant', usage: { input: 1000, cacheRead: 9000 },
  content: [{ type: 'toolCall', id: 'c', name, arguments: args }] });
const result = text => ({ role: 'toolResult', toolName: 'exec', content: [{ type: 'text', text }] });

test('cron session keys name the job for both plugins', () => {
  for (const of of [cronSessionOf, routerCronSessionOf]) {
    assert.deepEqual(of(`agent:main:cron:${JOB}`), { agentId: 'main', jobId: JOB });
    assert.deepEqual(of(`Agent:Main:cron:${JOB.toUpperCase()}:run:5f0e`), { agentId: 'main', jobId: JOB });
    for (const key of ['agent:main:slack:channel:c0test', `agent:main:cron:${JOB}x`, 'agent:main:cron:../x', undefined, ''])
      assert.equal(of(key), undefined, String(key));
  }
  assert.equal(guardRuleOf(credentialBlockReason), 'credential');
  assert.equal(guardRuleOf(readBlockReason), 'runtime-read');
  assert.equal(guardRuleOf('Nori host guard: deletion of system files…'), 'deletion');
});

test('a run summary counts calls, the exec/read streak, tokens and refusals', () => {
  const text = [
    line(call('read', { path: '/x/SKILL.md' })), line(result('ok')),
    line(call('exec', { command: 'python3 news.py collect' })), line(result('Nori host guard: credentials are not readable')),
    line(call('process', { action: 'poll', sessionId: 's' })),
    line(call('write', { path: '/x/draft.md' })),
    line(call('exec', { command: 'python3 news.py send' })),
    'not json',
  ].join('\n');
  const run = summarizeRun(text);
  assert.equal(run.toolCalls, 5);
  assert.equal(run.maxStreak, 2);
  assert.equal(run.refusals, 1);
  assert.equal(run.promptTokens, 50_000);
});

test('replay fails on a call the current rules refuse and passes once the job state is excepted', () => {
  const job = { id: JOB, name: 'news', agentId: 'main' };
  const budget = validateRunBudget({ maxToolCalls: 30, maxConsecutiveExecRead: 4 });
  for (const [except, expected] of [[() => [], 'fail'], [root => [join(root, 'runtime/news/config.json'), join(root, 'runtime/news/state')], 'ok']]) {
    const { root, guardConfig } = layout(except);
    try {
      const guard = createHostGuard(guardConfig);
      const calls = [{ toolName: 'read', params: { path: join(root, 'runtime/news/config.json') } },
        { toolName: 'exec', params: { command: `cat ${join(root, 'runtime/news/state/ledger.json')}` } }];
      const { findings } = checkJob({ job, guard, budget,
        runs: [{ at: '12-06 09:00', calls, refusals: 0, toolCalls: 2, maxStreak: 2, promptTokens: 10 }] });
      assert.equal(findings.some(f => f.level === 'fail'), expected === 'fail', JSON.stringify(findings));
      // Credentials stay refused whatever the exceptions say.
      const env = checkJob({ job, guard, budget, runs: [{ at: 'x', calls: [{ toolName: 'read',
        params: { path: join(root, 'runtime/news/news.env') } }], refusals: 0, toolCalls: 1, maxStreak: 1, promptTokens: 1 }] });
      assert.ok(env.findings.some(f => f.level === 'fail' && f.text.includes('news.env')));
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
});

test('budget findings use the session override and report thin headroom', () => {
  const job = { id: JOB, name: 'news', agentId: 'main' };
  const guard = () => undefined;
  const run = { at: 'x', calls: [], refusals: 0, toolCalls: 28, maxStreak: 28, promptTokens: 1_000_000 };
  const strict = checkJob({ job, guard, runs: [run], budget: validateRunBudget({ maxToolCalls: 30, maxConsecutiveExecRead: 20 }) });
  assert.ok(strict.findings.some(f => f.level === 'fail' && f.text.includes('maxConsecutiveExecRead 20')));
  assert.ok(strict.findings.some(f => f.level === 'warn' && f.text.includes('maxToolCalls 30')));
  const override = checkJob({ job, guard, runs: [run], budget: validateRunBudget({ maxToolCalls: 30, maxConsecutiveExecRead: 20,
    sessions: { [`agent:main:cron:${JOB}`]: { maxToolCalls: 120, maxPromptTokens: 6_000_000, maxConsecutiveExecRead: 0 } } }) });
  assert.deepEqual(override.findings, []);
  assert.equal(override.limits.maxToolCalls, 120);
  assert.deepEqual(checkJob({ job, guard, runs: [], budget: validateRunBudget({}) }).findings.map(f => f.level), ['info']);
});

test('the command exits 1 for a refused job and 0 after the exception is configured', () => {
  for (const [except, status] of [[() => [], 1], [root => [join(root, 'runtime/news/config.json')], 0]]) {
    const { root, guardConfig } = layout(except);
    try {
      const runtime = join(root, 'runtime/openclaw');
      writeFileSync(join(runtime, 'openclaw.json'), JSON.stringify({ plugins: { entries: {
        'rein-host-guard': { enabled: true, config: guardConfig },
        'rein-router': { enabled: true, config: { runBudget: { maxToolCalls: 80 } } } } } }));
      const state = new DatabaseSync(join(runtime, 'state/openclaw.sqlite'));
      state.exec(`CREATE TABLE cron_jobs (job_id TEXT, name TEXT, agent_id TEXT, enabled INTEGER, payload_kind TEXT);
        INSERT INTO cron_jobs VALUES ('${JOB}', 'nori-news', 'main', 1, 'agentTurn'),
          ('85a47838-3914-4879-94b2-fa47a5a7bf90', 'nori-news-check', 'main', 1, 'command');`);
      state.close();
      const agent = new DatabaseSync(join(runtime, 'agents/main/agent/openclaw-agent.sqlite'));
      agent.exec(`CREATE TABLE session_windows (session_id TEXT, session_key TEXT, created_at INTEGER);
        CREATE TABLE transcript_events (session_id TEXT, seq INTEGER, event_json TEXT, event_zstd BLOB);`);
      agent.prepare('INSERT INTO session_windows VALUES (?, ?, ?)').run('s1', `agent:main:cron:${JOB}:run:r1`, Date.now() - 3600_000);
      agent.prepare('INSERT INTO transcript_events VALUES (?, ?, ?, NULL)')
        .run('s1', 1, line(call('read', { path: join(root, 'runtime/news/config.json') })));
      agent.close();
      const run = spawnSync(process.execPath, [script, '--runtime', runtime], { encoding: 'utf8', timeout: 30_000 });
      assert.equal(run.status, status, run.stdout + run.stderr);
      assert.match(run.stdout, status ? /^FAIL nori-news .*\n {2}fail: current rules refuse read .*\(credential rule, run /m : /^OK nori-news /m);
      assert.doesNotMatch(run.stdout, /nori-news-check/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
});

test('credential files inside a walkable directory are reported', () => {
  const { root, guardConfig } = layout(root => [join(root, 'runtime/news/state')]);
  try {
    guardConfig.readProtection.credentials.walkablePaths = [join(root, 'runtime/news/state')];
    guardConfig.readProtection.walkablePaths = [join(root, 'runtime/news/state')];
    assert.deepEqual(exposedCredentials(guardConfig), []);
    mkdirSync(join(root, 'runtime/news/state/backup'));
    writeFileSync(join(root, 'runtime/news/state/backup/gateway.env'), 'TOKEN=x');
    writeFileSync(join(root, 'runtime/news/state/backup/openclaw.json.bak'), '{}');
    // An excepted directory admits JSON, but a gateway config backup there is still exposed.
    writeFileSync(join(root, 'runtime/news/state/backup/openclaw.json'), '{}');
    writeFileSync(join(root, 'runtime/news/state/backup/ledger.json'), '{}');
    // A log or receipt is JSON outside any exception; only the blanket JSON glob matches it.
    mkdirSync(join(root, 'runtime/news/state/logs'));
    writeFileSync(join(root, 'runtime/news/state/logs/stability.json'), '{}');
    guardConfig.readProtection.credentials.globExceptPaths = [];
    assert.deepEqual(exposedCredentials(guardConfig).sort(), ['gateway.env', 'openclaw.json', 'openclaw.json.bak']
      .map(name => join(root, 'runtime/news/state/backup', name)));
    // A directory walkable for only one guard is still refused by the other.
    guardConfig.readProtection.walkablePaths = [];
    assert.deepEqual(exposedCredentials(guardConfig), []);
    guardConfig.readProtection.credentials.walkablePaths = [join(root, 'runtime/news')];
    guardConfig.readProtection.walkablePaths = [join(root, 'runtime/news')];
    assert.ok(exposedCredentials(guardConfig).includes(join(root, 'runtime/news/news.env')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('dispatched exec and read calls count toward the streak as their targets', () => {
  const dispatched = (id, args) => line(call('dispatch_action', { id, args }));
  const text = Array.from({ length: 21 }, (_, i) => dispatched(i % 2 ? 'exec' : 'read', { command: 'ls', path: '/x' })).join('\n');
  const run = summarizeRun(text);
  assert.equal(run.maxStreak, 21);
  const { findings } = checkJob({ job: { id: JOB, name: 'news', agentId: 'main' }, guard: () => undefined,
    budget: validateRunBudget({ maxConsecutiveExecRead: 20 }), runs: [{ at: 'x', unreadable: 0, ...run }] });
  assert.ok(findings.some(f => f.level === 'fail' && f.text.includes('maxConsecutiveExecRead 20')));
});

test('cold archive records are unwrapped and unreadable archives fail the check', () => {
  const event = line(call('read', { path: '/x/config.json' }));
  const cold = [JSON.stringify({ kind: 'header', version: 1 }),
    JSON.stringify({ kind: 'event', row: { seq: 1, event_json: event } }), JSON.stringify({ kind: 'index' })].join('\n');
  assert.equal(summarizeRun(archiveEvents(cold)).toolCalls, 1);
  assert.equal(summarizeRun(archiveEvents(JSON.stringify({ type: 'session' }) + '\n' + event)).toolCalls, 1);
  const { findings } = checkJob({ job: { id: JOB, name: 'news', agentId: 'main' }, guard: () => undefined,
    budget: validateRunBudget({}), runs: [{ at: 'x', unreadable: 1, calls: [], refusals: 0, toolCalls: 0, maxStreak: 0, promptTokens: 0 }] });
  assert.ok(findings.some(f => f.level === 'fail' && f.text.includes('could not be read')));
});
