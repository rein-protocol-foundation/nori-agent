// Presentation only: retain native failure/recovery delivery and incident state.
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const AUTOMATIONS_URL = 'https://nori-admin.rein-protocol.org/slack/automations';

// The native alert names the job but carries no ID; the Control UI opens `?job=<id>` directly,
// whichever agent is selected. Read-only, and only an unambiguous name match is linked.
export function createJobLookup(database) {
  return (name, started) => {
    let db;
    try {
      db = new DatabaseSync(database, { readOnly: true, timeout: 500 });
      const rows = db.prepare('SELECT job_id AS id, agent_id AS agentId FROM cron_jobs WHERE name = ? LIMIT 2').all(name);
      if (rows.length !== 1) return null;
      const job = { id: rows[0].id, agentId: rows[0].agentId };
      if (Number.isFinite(started)) {
        try {
          // Native notices carry only minute precision. Keep diagnostics local and
          // emit fixed categories only for the corresponding failed run.
          const row = db.prepare(`SELECT json_extract(state_json, '$.lastDiagnosticSummary') AS summary,
            json_extract(state_json, '$.lastRunAtMs') AS runAt
            FROM cron_jobs WHERE name = ? AND job_id = ?
            AND json_extract(state_json, '$.lastRunStatus') = 'error'
            AND json_extract(state_json, '$.lastRunAtMs') BETWEEN ? AND ?`).get(name, job.id, started, started + 59999);
          if (row) job.runAt = row.runAt;
          const reason = failureReason(row?.summary);
          if (reason) job.reason = reason;
        } catch { /* Older stores can still supply a job link. */ }
      }
      return job;
    } catch { return null; } finally { db?.close(); }
  };
}

function failureReason(summary) {
  if (typeof summary !== 'string') return;
  if (summary.includes('Lark requires im:resource:upload')) return '飞书海报上传失败，应用缺少 im:resource:upload 权限';
  if (/poster receipt missing or invalid/.test(summary)) return '海报投递回执缺失或无效，请先核实投递状态';
  if (summary.includes('last phase: model-call-started')) return '任务超时，最后记录的阶段为模型调用';
  if (summary.includes('Rein Cmo Editorial failed')) return 'CMO 编辑工具调用失败，请检查运行记录中的操作和参数';
}

function historyLink(detail, job) {
  // Prefer the native inspection link when the gateway publishes one for this dashboard.
  const inspect = /^Inspect: (\S+)$/m.exec(detail)?.[1];
  if (inspect?.startsWith(AUTOMATIONS_URL + '?job=')) return [`[查看运行记录 ↗](${inspect})`];
  if (job?.id) return [`[查看运行记录 ↗](${AUTOMATIONS_URL}?${new URLSearchParams({ job: job.id, ...(job.runAt ? { run: `cron:${job.id}:${job.runAt}` } : {}) })})`];
  return [`[查看运行记录 ↗](${AUTOMATIONS_URL})`,
    '打开后在左上角切换到该任务所属的智能体，再在列表中找到上面的任务名。'];
}

export function formatCronAlert(event, context, channelId, findJob = () => null) {
  if (context.channelId !== 'slack' || ![channelId, `channel:${channelId}`].includes(event.to)) return;
  // 2026.9.5 sends `failed N times`; 2026.10.1+ sends `failed N times in a row`, or plain
  // `failed` for a first failure, and adds `skipped`. Recovery notices exist only on older pins.
  const match = /^Automation "([^\n]+)" (?:(failed|skipped)(?: (\d+) times(?: in a row)?)?|(recovered))(?:\n([\s\S]*))?$/
    .exec(event.content);
  if (!match) return;
  const [, name, verb, count = '1', recoveredMatch, detail = ''] = match;
  const recovered = recoveredMatch === 'recovered';
  const skipped = verb === 'skipped';
  const escape = s => s.replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]))
    .replace(/[*_`~\\]/g, '');
  const status = recovered ? '已恢复' : skipped ? '已跳过' : '执行失败';
  const title = name.startsWith('TEST-')
    ? `🧪 测试通知 · ${status}`
    : recovered ? '🟢 定时任务已恢复' : skipped ? '🟡 定时任务已跳过' : '🔴 定时任务失败';
  const started = Date.parse(/^Run started: (.+)$/m.exec(detail)?.[1] ?? '');
  const job = findJob(name, verb === 'failed' ? started : undefined);
  const lines = detail.split('\n').filter(Boolean).flatMap(line => {
    if (line === 'The latest run completed successfully.') return ['最新一次执行已成功，故障已解除。'];
    if (line.startsWith('Run started: ')) {
      const value = line.slice(13);
      const date = new Date(value);
      const time = Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat('zh-CN', {timeZone: 'America/Los_Angeles', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short'}).format(date)
        : value;
      return [`开始时间：${escape(time)}`];
    }
    if (line.startsWith('Inspect: ')) return []; // Stable dashboard link below.
    if (line.startsWith('Cause: ')) return [`**${skipped ? '跳过原因' : '失败原因'}**\n${escape(line.slice(7))}`];
    return [escape(line)];
  });
  return {content: [`**${title}**`, `**${escape(name)}**`,
    ...(!recovered ? [`连续${skipped ? '跳过' : '失败'} ${count} 次`] : []), '', ...lines, '',
    ...(verb === 'failed' && job?.reason ? [job.reason, ''] : []),
    ...historyLink(detail, job),
    `来源：Cron 调度器${job?.agentId ? ` · 智能体 ${escape(job.agentId)}` : ''}`].join('\n')};
}

export default {
  id: 'rein-cron-alert-format',
  name: 'Nori Cron alert formatting',
  register(api) {
    const findJob = createJobLookup(join(api.runtime.state.resolveStateDir(), 'state', 'openclaw.sqlite'));
    api.on('message_sending', (event, context) =>
      formatCronAlert(event, context, api.pluginConfig.channelId, findJob));
  },
};
