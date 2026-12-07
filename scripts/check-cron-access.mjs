#!/usr/bin/env node
// Daily pre-check for scheduled agent jobs (native Cron `agentTurn`), run as a command job before
// the morning schedule and after every guard or budget change.
//
// It replays the tool calls of each enabled job's most recent runs against the live
// rein-host-guard rules and rein-router run budget. A call the current rules would refuse, or a
// run that would cross its current budget, fails the check (exit 1), and the native failure alert
// reaches #nori-alerts before the job runs. In December 2026 a credential glob (#396) and a lower
// budget silently stopped AI news for a week; this check would have failed the first morning.
//
// Read-only. Prints job names, tool names and short targets, never tool output.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createHostGuard, guardRuleOf, unwrapDispatch } from '../plugins/rein-host-guard/guard.mjs';
import { validateRunBudget, sessionOverrideFor, RUN_BUDGET_OFF } from '../plugins/rein-router/run-budget.mjs';

const GUARD_TEXT = /Nori (host|run) guard: /;
const EXEC_READ = new Set(['exec', 'read', 'ls', 'process']);
// A run using more than this share of a limit is reported, but does not fail the check.
const HEADROOM = 0.75;

const decode = blob => {
  if (!blob) return '';
  const buffer = Buffer.from(blob);
  for (const inflate of [zlib.zstdDecompressSync, zlib.gunzipSync]) {
    if (!inflate) continue;
    try { return inflate(buffer).toString(); } catch { /* try the next encoding */ }
  }
  return buffer.toString();
};

// Archive JSONL to transcript events. Reset/deleted archives hold the events themselves; native
// cold archives wrap each one as `{kind: 'event', row: {event_json}}` beside header and index records.
export function archiveEvents(text) {
  const events = [];
  for (const line of text.split('\n')) {
    let item; try { item = JSON.parse(line); } catch { continue; }
    if (item?.kind === undefined) events.push(line);
    else if (item.kind === 'event' && typeof item.row?.event_json === 'string') events.push(item.row.event_json);
  }
  return events.join('\n');
}

/** One run's transcript, and how many archived parts could not be read. */
function transcript(db, file, sessionId) {
  // Native placement of file-backed cold archives: agents/<id>/agent/<db> -> agents/<id>/sessions/cold.
  const cold = path.join(path.dirname(path.dirname(file)), 'sessions', 'cold');
  let text = '', unreadable = 0;
  for (const table of ['session_transcript_archives', 'session_transcript_cold_archives', 'session_transcript_cold_archive_chunks']) {
    let rows; try { rows = db.prepare(`SELECT * FROM ${table} WHERE session_id = ?`).all(sessionId); } catch { continue; }
    for (const row of rows) {
      let blob = row.archive_blob;
      if (!blob && /^[A-Za-z0-9._-]+$/.test(row.archive_name ?? ''))
        try { blob = readFileSync(path.join(cold, row.archive_name)); } catch { /* counted below */ }
      const events = blob ? archiveEvents(decode(blob)) : '';
      if (!events) unreadable++;
      text += events + '\n';
    }
  }
  for (const row of db.prepare('SELECT event_json, event_zstd FROM transcript_events WHERE session_id = ? ORDER BY seq').all(sessionId))
    text += (row.event_json ?? decode(row.event_zstd)) + '\n';
  return { text, unreadable };
}

/** Tool calls, guard refusals and usage of one run, from its transcript. */
export function summarizeRun(text) {
  const calls = []; let refusals = 0; let promptTokens = 0;
  for (const line of text.split('\n')) {
    let event; try { event = JSON.parse(line); } catch { continue; }
    const message = event?.message ?? event;
    if (message?.role === 'assistant') {
      const usage = message.usage ?? {};
      promptTokens += (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
      for (const part of Array.isArray(message.content) ? message.content : [])
        if (part?.type === 'toolCall' || part?.type === 'tool_use')
          calls.push({ toolName: part.name, params: part.arguments ?? part.input ?? {} });
    } else if (message?.role === 'toolResult' || message?.role === 'tool') {
      if (GUARD_TEXT.test(JSON.stringify(message.content ?? ''))) refusals++;
    }
  }
  // As in rein-router's budget: a compact dispatch (`dispatch_action`, `tool_call`) counts as its target.
  let streak = 0, maxStreak = 0;
  for (const outer of calls) {
    const call = unwrapDispatch(outer);
    const wait = call.toolName === 'process' && ['poll', 'log'].includes(call.params?.action);
    if (wait) continue;
    streak = EXEC_READ.has(call.toolName) ? streak + 1 : 0;
    maxStreak = Math.max(maxStreak, streak);
  }
  return { calls, refusals, promptTokens, toolCalls: calls.length, maxStreak };
}

const target = call => {
  const p = call.params ?? {};
  const value = p.command ?? p.path ?? p.file_path ?? p.filePath ?? p.id ?? '';
  return String(value).replace(/\s+/g, ' ').slice(0, 120);
};

// Walkable directories let wildcards and recursive commands through, so the guard cannot see which
// files they reach. A walk passes only where both the credential rule and the read boundary allow
// it, so a protected file must never sit in a directory that both list as walkable.
export function exposedCredentials(guardConfig, { limit = 50_000 } = {}) {
  const credentials = guardConfig?.readProtection?.credentials;
  if (!credentials) return [];
  // Protected names and globs count (a gateway config backup is `openclaw*.json`), but not the
  // protected directories: logs and media are walkable on purpose.
  // The blanket `runtime/**/*.json` credential glob is left out: logs and receipts in walkable
  // directories are JSON. Named credential paths, `.env`, `.key`, `.sqlite` and gateway configs remain.
  const { globs = [], names = [], home } = guardConfig.readProtection;
  const credentialGlobs = (credentials.globs ?? []).filter(glob => !/\/\*\*\/\*\.json$/i.test(glob));
  const guard = createHostGuard({ protectedPaths: [], defaultCwd: guardConfig.defaultCwd ?? '/', readProtection: {
    paths: [], globs, names, walkablePaths: [], exemptSessionKeys: [], home,
    credentials: { ...credentials, globs: credentialGlobs, globExceptPaths: credentialGlobs.length ? credentials.globExceptPaths : [] } } });
  const inside = (file, dirs) => dirs.some(dir => file === dir || file.startsWith(dir + '/'));
  const readWalkable = guardConfig.readProtection.walkablePaths ?? [];
  const roots = (credentials.walkablePaths ?? []).filter(root => !globs.length || readWalkable.some(dir =>
    inside(root, [dir]) || inside(dir, [root])));
  const exposed = []; let seen = 0;
  const visit = dir => {
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (++seen > limit) return;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if ((!globs.length || inside(file, readWalkable)) && guard({ toolName: 'read', params: { path: file } }, { sessionKey: 'agent:main:cron:check' })?.block) exposed.push(file);
    }
  };
  for (const root of roots) visit(root);
  return exposed;
}

export function checkJob({ job, runs, guard, budget }) {
  const sessionKey = `agent:${job.agentId}:cron:${job.id}`;
  const findings = [];
  const limits = { ...budget, ...(budget.agents?.[job.agentId] ?? {}), ...(sessionOverrideFor(budget.sessions, sessionKey) ?? {}) };
  if (!runs.length) return { findings: [{ level: 'info', text: 'no run in the lookback window; nothing to replay' }], limits };
  const refused = new Map();
  for (const run of runs) {
    for (const call of run.calls) {
      const result = guard({ toolName: call.toolName, params: call.params }, { sessionKey, agentId: job.agentId });
      if (result?.block) refused.set(`${call.toolName} ${target(call)}`, `${guardRuleOf(result.blockReason)} rule, run ${run.at}`);
    }
    if (!budget.enabled) continue;
    for (const [field, used] of [['maxToolCalls', run.toolCalls], ['maxConsecutiveExecRead', run.maxStreak], ['maxPromptTokens', run.promptTokens]]) {
      const limit = limits[field];
      if (limit === RUN_BUDGET_OFF && field !== 'maxPromptTokens') continue;
      if (used >= limit) findings.push({ level: 'fail', text: `run ${run.at} used ${used} against ${field} ${limit}` });
      else if (used >= limit * HEADROOM) findings.push({ level: 'warn', text: `run ${run.at} used ${used} of ${field} ${limit}` });
    }
  }
  for (const run of runs) if (run.unreadable)
    findings.push({ level: 'fail', text: `run ${run.at}: ${run.unreadable} archived transcript parts could not be read, so the replay is incomplete` });
  for (const [call, where] of refused) findings.push({ level: 'fail', text: `current rules refuse ${call} (${where})` });
  const latest = runs[0];
  if (latest.refusals && !refused.size && !findings.some(f => f.level === 'fail'))
    findings.push({ level: 'info', text: `latest run ${latest.at} had ${latest.refusals} refusals; current rules and budget allow all of its calls` });
  return { findings, limits };
}

function main() {
  const { values } = parseArgs({ options: {
    root: { type: 'string', default: '/home/ubuntu/rein-agent' },
    runtime: { type: 'string' },
    // A candidate openclaw.json to check before it is installed.
    config: { type: 'string' },
    days: { type: 'string', default: '8' },
    runs: { type: 'string', default: '3' },
  } });
  const runtime = values.runtime ?? path.join(values.root, 'runtime/openclaw');
  const config = JSON.parse(readFileSync(values.config ?? path.join(runtime, 'openclaw.json'), 'utf8'));
  const entries = config.plugins?.entries ?? {};
  const guardEntry = entries['rein-host-guard'];
  const guard = guardEntry?.enabled === false || !guardEntry?.config ? () => undefined : createHostGuard(guardEntry.config);
  const budget = entries['rein-router']?.enabled === false ? { enabled: false }
    : validateRunBudget(entries['rein-router']?.config?.runBudget);
  const since = Date.now() - Number(values.days) * 86_400_000;
  const state = new DatabaseSync(path.join(runtime, 'state/openclaw.sqlite'), { readOnly: true });
  const jobs = state.prepare("SELECT job_id, name, agent_id FROM cron_jobs WHERE enabled = 1 AND payload_kind = 'agentTurn' ORDER BY name").all()
    .map(row => ({ id: row.job_id, name: row.name, agentId: row.agent_id ?? 'main' }));
  let failed = 0;
  const exposed = guardEntry?.config ? exposedCredentials(guardEntry.config) : [];
  if (exposed.length) {
    failed++;
    console.log(`FAIL walkable directories hold ${exposed.length} credential files; move them out or narrow walkablePaths`);
    for (const file of exposed.slice(0, 20)) console.log(`  fail: ${file}`);
  }
  const la = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' }).slice(5, 16);
  for (const job of jobs) {
    const file = path.join(runtime, 'agents', job.agentId, 'agent/openclaw-agent.sqlite');
    const runs = [];
    if (existsSync(file)) {
      const db = new DatabaseSync(file, { readOnly: true });
      const windows = db.prepare('SELECT session_id, created_at FROM session_windows WHERE (session_key = ? OR session_key LIKE ?) AND created_at > ? ORDER BY created_at DESC LIMIT ?')
        .all(`agent:${job.agentId}:cron:${job.id}`, `agent:${job.agentId}:cron:${job.id}:%`, since, Number(values.runs));
      for (const w of windows) {
        const { text, unreadable } = transcript(db, file, w.session_id);
        runs.push({ at: la(w.created_at), unreadable, ...summarizeRun(text) });
      }
      db.close();
    }
    const { findings, limits } = checkJob({ job, runs, guard, budget });
    const worst = findings.some(f => f.level === 'fail') ? 'FAIL' : findings.some(f => f.level === 'warn') ? 'WARN' : 'OK';
    if (worst === 'FAIL') failed++;
    console.log(`${worst} ${job.name} (${job.id.slice(0, 8)}, ${runs.length} runs, budget ${limits.maxToolCalls}/${limits.maxPromptTokens}/${limits.maxConsecutiveExecRead})`);
    for (const finding of findings) console.log(`  ${finding.level}: ${finding.text}`);
  }
  if (failed) {
    console.error(`定时任务预检未通过：${failed} 项检查失败（任务会被当前权限规则或运行预算拦下，或凭据位于可遍历目录）。`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
