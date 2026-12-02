// #380: read-only self-status for the Super Agent. It answers "what did I use, did my receipt go
// out, what do I run" from fixed, configured sources inside the gateway process. It takes no path
// argument, never runs the receipt renderer or sender, and returns aggregates only: no session,
// caller-key or response identifiers from the usage ledger, no cron payloads, no file contents
// beyond a skill's one-line description.
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

export const SELF_STATUS_TOOL = 'rein_self_status';
const ACTIONS = ['usage_summary', 'receipt_status', 'self_overview'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 31;
const MAX_LEDGER_BYTES = 64 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 12_000;
// Names never listed from the workspace, whatever their location.
const SENSITIVE_NAME = /^(?:\.env(?:\..*)?|secrets?\.md|.*\.(?:key|pem|p12|pfx)|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|auth-profiles\.json|providers\.json|logins\.json|openclaw.*\.json.*|.*\.sqlite.*|.*\.db)$/i;
const STATE_FILE = /^(\d{4}-\d{2}-\d{2})-([A-Z][A-Z0-9]{5,31})\.json$/;

const isRoot = value => typeof value === 'string' && isAbsolute(value) && !value.split(sep).includes('..');

/** Validate the `selfStatus` block of the rein-acp config. Absent means the tool is not registered. */
export function validateSelfStatusConfig(raw) {
  if (raw === undefined) return undefined;
  const allowed = ['usageLedger', 'receiptStateDir', 'receiptMediaDir', 'receiptJob', 'workspaceDir', 'skillsDirs', 'timeZone'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !allowed.includes(key)))
    throw Error('rein_self_status_config_invalid');
  const skillsDirs = raw.skillsDirs ?? [];
  const timeZone = raw.timeZone ?? 'America/Los_Angeles';
  try { new Intl.DateTimeFormat('en-CA', { timeZone }); } catch { throw Error('rein_self_status_config_invalid'); }
  if (![raw.usageLedger, raw.receiptStateDir, raw.receiptMediaDir, raw.workspaceDir].every(isRoot) ||
      !Array.isArray(skillsDirs) || skillsDirs.length > 8 || !skillsDirs.every(isRoot) ||
      typeof raw.receiptJob !== 'string' || !raw.receiptJob || raw.receiptJob.length > 160)
    throw Error('rein_self_status_config_invalid');
  return { usageLedger: raw.usageLedger, receiptStateDir: raw.receiptStateDir, receiptMediaDir: raw.receiptMediaDir,
    receiptJob: raw.receiptJob, workspaceDir: raw.workspaceDir, skillsDirs: [...skillsDirs], timeZone };
}

/** The calendar date of `ms` in `timeZone`, as YYYY-MM-DD. */
export function localDate(ms, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
const addDays = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const isoLocal = (ms, timeZone) => ms ? `${localDate(ms, timeZone)} ${new Intl.DateTimeFormat('en-US', { timeZone,
  hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }).format(new Date(ms))}` : null;

const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;

/** Daily aggregates of the gateway usage ledger for local dates [from, to]. */
export function summarizeUsage(text, { from, to, timeZone }) {
  const days = new Map(), models = new Map();
  for (let date = from; date <= to; date = addDays(date, 1))
    days.set(date, { date, calls: 0, failed: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, promptTokens: 0 });
  let skipped = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { skipped++; continue; }
    const ms = Date.parse(row?.t);
    if (!Number.isFinite(ms)) { skipped++; continue; }
    const day = days.get(localDate(ms, timeZone));
    if (!day) continue;
    const input = count(row.in), cacheRead = count(row.cache_read), cacheWrite = count(row.cache_write), output = count(row.out);
    day.calls++; day.failed += row.status === 200 ? 0 : 1;
    day.input += input; day.cacheRead += cacheRead; day.cacheWrite += cacheWrite; day.output += output;
    day.promptTokens += input + cacheRead + cacheWrite;
    const key = `${typeof row.provider === 'string' ? row.provider : 'unknown'}/${typeof row.model === 'string' ? row.model : 'unknown'}`;
    const model = models.get(key) ?? { model: key, calls: 0, promptTokens: 0, output: 0 };
    model.calls++; model.promptTokens += input + cacheRead + cacheWrite; model.output += output;
    models.set(key, model);
  }
  const list = [...days.values()];
  const totals = list.reduce((sum, day) => {
    for (const field of ['calls', 'failed', 'input', 'cacheRead', 'cacheWrite', 'output', 'promptTokens']) sum[field] += day[field];
    return sum;
  }, { calls: 0, failed: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, promptTokens: 0 });
  return { days: list, totals, models: [...models.values()].sort((a, b) => b.promptTokens + b.output - a.promptTokens - a.output).slice(0, 10),
    ...(skipped ? { unreadableLines: skipped } : {}) };
}

/** Shrink list fields until the JSON fits; never cut inside a value. */
function fit(result) {
  let text = JSON.stringify(result);
  const lists = ['workspace', 'skills', 'cronJobs', 'models', 'days', 'receipts'];
  while (text.length > MAX_OUTPUT_CHARS) {
    const field = lists.filter(name => Array.isArray(result[name]) && result[name].length > 1)
      .sort((a, b) => JSON.stringify(result[b]).length - JSON.stringify(result[a]).length)[0];
    if (!field) throw Error('self_status_output_too_large');
    result[field] = result[field].slice(0, Math.ceil(result[field].length / 2));
    result.truncated = true;
    text = JSON.stringify(result);
  }
  return text;
}

async function inside(root, target) {
  try {
    const [base, real] = await Promise.all([realpath(root), realpath(target)]);
    const rel = relative(base, real);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  } catch { return false; }
}

async function skillDescription(dir) {
  try {
    const head = (await readFile(join(dir, 'SKILL.md'), 'utf8')).slice(0, 4096);
    const front = /^---\n([\s\S]*?)\n---/.exec(head)?.[1] ?? '';
    const description = /^description:\s*(.+)$/m.exec(front)?.[1]?.replace(/^["']|["']$/g, '').trim();
    return description ? description.slice(0, 200) : null;
  } catch { return null; }
}

/**
 * `sources.listCron()` and `sources.inspectCron(names)` read the native cron store read-only.
 * `isOwner(ctx)` reports whether the requester is a configured gateway owner.
 */
export function createSelfStatus({ config, agentId, developmentChannelIds, sources, isOwner = () => false, clock = Date.now, logger }) {
  const tz = config.timeZone;
  const channelKeys = developmentChannelIds.map(id => `agent:${agentId}:slack:channel:${id.toLowerCase()}`);
  const eligible = ctx => {
    const key = typeof ctx?.sessionKey === 'string' ? ctx.sessionKey.toLowerCase() : '';
    return ctx?.agentId === agentId && (key === `agent:${agentId}:main` ||
      channelKeys.some(base => key === base || key.startsWith(base + ':')));
  };
  const today = () => localDate(clock(), tz);
  const day = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !DATE.test(value) || addDays(value, 0) !== value) throw Error('self_status_invalid_date');
    return value;
  };

  async function usageSummary(args) {
    const yesterday = addDays(today(), -1);
    const to = day(args.to, args.from ?? yesterday), from = day(args.from, to);
    if (from > to || to > today() || addDays(from, MAX_DAYS - 1) < to) throw Error('self_status_invalid_range');
    const info = await stat(config.usageLedger);
    if (info.size > MAX_LEDGER_BYTES) throw Error('self_status_ledger_too_large');
    const summary = summarizeUsage(await readFile(config.usageLedger, 'utf8'), { from, to, timeZone: tz });
    return { action: 'usage_summary', timeZone: tz, from, to,
      scope: 'Model calls routed through the Magpie gateway only. The daily receipt also adds direct-provider and ACP usage, so its totals can be higher. promptTokens = input + cacheRead + cacheWrite.',
      ...summary };
  }

  async function receiptStatus(args, ctx) {
    const date = day(args.date, addDays(today(), -1));
    if (date > today()) throw Error('self_status_invalid_date');
    const receipts = [];
    for (const name of (await readdir(config.receiptStateDir).catch(() => [])).sort()) {
      const match = STATE_FILE.exec(name);
      if (!match || match[1] !== date) continue;
      let state;
      try { state = JSON.parse(await readFile(join(config.receiptStateDir, name), 'utf8')); } catch { receipts.push({ channelId: match[2], status: 'unreadable' }); continue; }
      const png = typeof state.png === 'string' && await inside(config.receiptMediaDir, state.png) &&
        (await stat(state.png).then(info => info.isFile(), () => false));
      receipts.push({ channelId: match[2], status: typeof state.status === 'string' ? state.status : 'unknown',
        startedAt: typeof state.startedAt === 'string' ? state.startedAt : null,
        completedAt: typeof state.completedAt === 'string' ? state.completedAt : null,
        slackMessageTs: typeof state.messageId === 'string' ? state.messageId : null, imageAvailable: png });
    }
    // Failure reasons from the run ledger stay with gateway owners, as rein_task cron_diagnosis does.
    const job = isOwner(ctx) ? sources.inspectCron([config.receiptJob])[0] ?? null : { name: config.receiptJob, status: 'owner_only' };
    return { action: 'receipt_status', timeZone: tz, date, regenerated: false, receipts, job,
      note: receipts.length ? 'Receipt state for this date.' : 'No receipt was recorded for this date. Check the job status; nothing was regenerated.' };
  }

  async function selfOverview() {
    const workspace = [];
    for (const entry of (await readdir(config.workspaceDir, { withFileTypes: true }).catch(() => []))
      .sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || SENSITIVE_NAME.test(entry.name) || !(entry.isFile() || entry.isDirectory())) continue;
      const item = { name: entry.name, type: entry.isDirectory() ? 'dir' : 'file' };
      if (entry.isFile()) item.size = (await stat(join(config.workspaceDir, entry.name)).catch(() => ({ size: null }))).size;
      workspace.push(item);
      if (workspace.length >= 100) break;
    }
    const skills = [];
    for (const root of config.skillsDirs) {
      for (const entry of (await readdir(root, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        skills.push({ name: entry.name, description: await skillDescription(join(root, entry.name)) });
        if (skills.length >= 60) break;
      }
    }
    const cronJobs = sources.listCron().map(job => ({ ...job,
      lastRunAt: isoLocal(job.lastRunAtMs, tz), nextRunAt: isoLocal(job.nextRunAtMs, tz), lastRunAtMs: undefined, nextRunAtMs: undefined }));
    return { action: 'self_overview', agentId, timeZone: tz, today: today(), workspace, skills, cronJobs };
  }

  return {
    eligible,
    toolFactory: { contextVersion: 2, create(ctx) {
      if (!eligible(ctx)) return null;
      return { name: SELF_STATUS_TOOL, label: 'Nori self-status',
        description: 'Read-only facts about this agent from fixed sources: usage_summary (daily gateway token usage by local date; from/to default to yesterday), receipt_status (whether the daily usage receipt for a date was sent, without regenerating it), self_overview (workspace files, installed skills, scheduled jobs). Dates are YYYY-MM-DD in the configured time zone.',
        parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: ACTIONS },
          from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } } },
        async execute(_toolCallId, args = {}) {
          ctx.assertInvocationCurrent?.();
          if (!eligible(ctx)) throw Error('self_status_scope');
          const allowed = { usage_summary: ['action', 'from', 'to'], receipt_status: ['action', 'date'], self_overview: ['action'] }[args.action];
          if (!allowed || Object.keys(args).some(key => !allowed.includes(key))) throw Error('self_status_invalid_arguments');
          const result = args.action === 'usage_summary' ? await usageSummary(args)
            : args.action === 'receipt_status' ? await receiptStatus(args, ctx) : await selfOverview();
          ctx.assertInvocationCurrent?.();
          const text = fit(result);
          logger?.info?.(`rein_self_status action=${args.action} chars=${text.length}`);
          return { content: [{ type: 'text', text }], details: JSON.parse(text) };
        } };
    } },
  };
}
