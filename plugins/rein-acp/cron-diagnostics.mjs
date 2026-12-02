// The same read-only SQLite boundary used by the independent cron watchdog.
// Keep the native ledger's errors, command lines and job payloads out of Slack.
import { DatabaseSync } from 'node:sqlite';

function failureReasons(row) {
  const reasons = new Set();
  const detail = JSON.parse(row.detail ?? '{}');
  const messages = [row.error, detail.error, detail.summary, detail.diagnostics?.summary];
  for (const entry of detail.diagnostics?.entries ?? []) {
    if (entry.severity === 'error') messages.push(entry.message);
  }
  for (const message of messages) {
    if (typeof message !== 'string') continue;
    const exit = /command exited with code (\d{1,3})\b/i.exec(message);
    if (exit) reasons.add('command exited with code ' + exit[1]);
    if (/unexpected EOF|connection lost mid-reply/i.test(message)) reasons.add('model or upstream connection ended mid-response');
    if (/未取得可验证的新快照/.test(message)) reasons.add('collector produced no verifiable fresh snapshot');
    if (/agent couldn.t generate a response/i.test(message)) reasons.add('agent could not generate a response');
    if (/timed? ?out|deadline exceeded/i.test(message)) reasons.add('timeout');
    if (/gateway stopping/i.test(message)) reasons.add('gateway was stopping');
    if (/rate limit|too many requests/i.test(message)) reasons.add('rate limit');
    if (/permission denied|access denied|EACCES/i.test(message)) reasons.add('access denied');
    if (/ENOENT|no such file or directory/i.test(message)) reasons.add('file or directory missing');
  }
  return [...reasons];
}

export function inspectCronJobs({ database, store, agentId }, names) {
  if (!Array.isArray(names) || !names.length || names.length > 8 ||
      !names.every(name => typeof name === 'string' && name.length > 0 && name.length <= 160))
    throw Error('invalid_cron_job_names');
  let db;
  try {
    db = new DatabaseSync(database, { readOnly: true, timeout: 1500 });
    db.exec('BEGIN');
    // A job attached to a private user/thread is never an operator-job match.
    const jobs = db.prepare(`SELECT job_id, enabled FROM cron_jobs WHERE store_key = ?
      AND name = ? AND agent_id = ? AND owner_agent_id IS NULL
      AND json_extract(job_json, '$.owner') IS NULL AND json_extract(job_json, '$.sessionKey') IS NULL
      AND json_extract(job_json, '$.sessionTarget') IN ('isolated','main') LIMIT 2`);
    const history = db.prepare(`SELECT status, started_at_ms AS started, finished_at_ms AS finished,
      error_text AS error FROM cron_run_receipts WHERE store_key = ? AND job_id = ?
      AND finished_at_ms IS NOT NULL ORDER BY finished_at_ms DESC, receipt_id DESC LIMIT 1`);
    const failure = db.prepare(`SELECT status, started_at_ms AS started, finished_at_ms AS finished,
      error_text AS error FROM cron_run_receipts WHERE store_key = ? AND job_id = ?
      AND status IN ('error','interrupted') AND finished_at_ms IS NOT NULL
      ORDER BY finished_at_ms DESC, receipt_id DESC LIMIT 1`);
    const diagnostics = db.prepare(`SELECT detail_json AS detail FROM task_runs
      WHERE task_kind = 'automation_run' AND source_id = ? AND json_extract(detail_json,'$.storeKey') = ?
      AND json_extract(detail_json,'$.runAtMs') = ? LIMIT 1`);
    const time = row => row ? { status: row.status, startedAt: new Date(row.started).toISOString(),
      finishedAt: new Date(row.finished).toISOString() } : null;
    return [...new Set(names)].map(name => {
      const matches = jobs.all(store, name, agentId);
      if (matches.length !== 1) return { name, status: 'unavailable' };
      const { job_id: id, enabled } = matches[0];
      const last = history.get(store, id), failed = failure.get(store, id);
      const reasons = failed && failureReasons({ ...failed, ...diagnostics.get(id, store, failed.started) });
      return { name, enabled: Boolean(enabled), latest: time(last), latestFailure: failed ? { ...time(failed),
        recordedReasons: reasons.length ? reasons : ['no shareable specific reason recorded'] } : null };
    });
  } catch {
    throw Error('cron_receipt_store_unavailable');
  } finally { db?.close(); }
}

/**
 * #380: the agent's own operator jobs for a read-only overview. Name, enablement, schedule and the
 * native run state only; never the job payload, command line, delivery target or error text.
 */
export function listCronJobs({ database, store, agentId }, limit = 50) {
  let db;
  try {
    db = new DatabaseSync(database, { readOnly: true, timeout: 1500 });
    const rows = db.prepare(`SELECT name, enabled, json_extract(job_json, '$.schedule') AS schedule, state_json AS state
      FROM cron_jobs WHERE store_key = ? AND agent_id = ? AND owner_agent_id IS NULL
      AND json_extract(job_json, '$.owner') IS NULL AND json_extract(job_json, '$.sessionKey') IS NULL
      AND json_extract(job_json, '$.sessionTarget') IN ('isolated','main')
      ORDER BY sort_order, name LIMIT ?`).all(store, agentId, limit);
    return rows.map(row => {
      const schedule = JSON.parse(row.schedule ?? 'null') ?? {}, state = JSON.parse(row.state ?? 'null') ?? {};
      const pick = (source, keys) => Object.fromEntries(keys.filter(key => ['string', 'number'].includes(typeof source[key])).map(key => [key, source[key]]));
      return { name: row.name, enabled: Boolean(row.enabled), schedule: pick(schedule, ['kind', 'expr', 'tz', 'everyMs', 'at']),
        lastStatus: typeof state.lastStatus === 'string' ? state.lastStatus : null,
        consecutiveErrors: Number.isSafeInteger(state.consecutiveErrors) ? state.consecutiveErrors : 0,
        lastRunAtMs: Number.isSafeInteger(state.lastRunAtMs) ? state.lastRunAtMs : null,
        nextRunAtMs: Number.isSafeInteger(state.nextRunAtMs) ? state.nextRunAtMs : null };
    });
  } catch {
    throw Error('cron_receipt_store_unavailable');
  } finally { db?.close(); }
}

const localTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23', timeZoneName: 'short' });

function receiptText(job) {
  if (job.status === 'unavailable') return job.name + ' · 无可读取的运行记录';
  if (!job.latest) return job.name + ' · 尚无已完成的运行记录';
  const lines = [job.name, '开始时间 ' + localTime.format(new Date(job.latest.startedAt)), '状态 ' + job.latest.status];
  if (job.latestFailure) {
    if (job.latest.startedAt !== job.latestFailure.startedAt) {
      lines.push('最近失败 ' + localTime.format(new Date(job.latestFailure.startedAt)));
    }
    lines.push('调度器错误 ' + job.latestFailure.recordedReasons.join(' / '));
  }
  return lines.join('\n');
}

// Decorate only this candidate with actual tool results after its most recent user input.
// The host chooses the final candidate, runs any remaining work and owns the single Slack delivery.
export function cronDiagnosisPresentation(event) {
  if (!event?.supportsFinalPresentation || !event.runId || !Array.isArray(event.messages)) return;
  const jobs = new Map();
  const userIndex = event.messages.findLastIndex(message => message?.role === 'user');
  if (userIndex < 0) return;
  for (let i = userIndex + 1; i < event.messages.length; i++) {
    const message = event.messages[i];
    if (message?.role !== 'toolResult' || message.isError) continue;
    let receipt;
    if (message.toolName === 'rein_task') receipt = message.details;
    else if (['dispatch_action', 'tool_call'].includes(message.toolName) &&
      message.details?.tool?.id === 'openclaw:rein-acp:rein_task') receipt = message.details.result?.details;
    if (receipt?.diagnosisRunId !== event.runId || receipt.status !== 'inspected' || receipt.ok !== true) continue;
    for (const job of receipt.jobs) jobs.set(job.name, job);
  }
  if (jobs.size) return { finalPresentation: {
    blocks: Array.from(jobs.values(), job => ({ type: 'text', text: receiptText(job) })),
  } };
}
