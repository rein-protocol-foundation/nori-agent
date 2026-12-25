// #380: read-only self-status for the Super Agent. It answers "what did I use, did my receipt go
// out, what do I run" from fixed, configured sources inside the gateway process. It takes no path
// argument, never runs the receipt renderer or sender, and returns aggregates only: no session,
// caller-key or response identifiers from the usage ledger, no cron payloads, no file contents
// beyond a skill's one-line description.
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

export const SELF_STATUS_TOOL = 'rein_self_status';
const ACTIONS = ['usage_summary', 'receipt_status', 'self_overview'];
const PAGE_TTL_MS = 10 * 60_000;
const MAX_CURSORS = 256;
const PAGE_LIMIT = 60;
const MIN_PAGE_CHARS = 1024;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 31;
// Only the newest part of the ledger is read; older rows are reported as outside coverage.
const MAX_LEDGER_BYTES = 32 * 1024 * 1024;
const MAX_STATE_BYTES = 64 * 1024;
const MAX_SKILL_HEAD_BYTES = 4096;
const MAX_OUTPUT_CHARS = 12_000;
// Names never listed from the workspace, whatever their location.
export const SENSITIVE_NAME = /^(?:\.env(?:\..*)?|.*\.env|secrets?(?:\.md)?|.*\.(?:key|pem|p12|pfx|kdbx|jks|keystore)|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|auth-profiles\.json|providers\.json|logins\.json|credentials?.*\.json|tokens?.*\.json|service-account.*\.json|openclaw.*\.json.*|.*\.sqlite.*|.*\.db)$/i;
const STATE_FILE = /^(\d{4}-\d{2}-\d{2})-([A-Z][A-Z0-9]{5,31})\.json$/;
const AUTO_MODEL = /^(?:auto|.*\/auto)$/i;
const LEDGER_TIME = /"t"\s*:\s*"(\d{4}-\d{2}-\d{2}T[^"]{1,40})"/;

const isRoot = value => typeof value === 'string' && isAbsolute(value) && !value.split(sep).includes('..');

/** Validate the `selfStatus` block of the rein-acp config. Absent means the tool is not registered. */
export function validateSelfStatusConfig(raw) {
  if (raw === undefined) return undefined;
  const allowed = ['usageLedger', 'receiptStateDir', 'receiptMediaDir', 'receiptJob', 'workspaceDir', 'skillsDirs', 'skillPaging', 'timeZone', 'receiptReplyChannelId'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !allowed.includes(key)))
    throw Error('rein_self_status_config_invalid');
  const skillsDirs = raw.skillsDirs ?? [];
  const timeZone = raw.timeZone ?? 'America/Los_Angeles';
  try { new Intl.DateTimeFormat('en-CA', { timeZone }); } catch { throw Error('rein_self_status_config_invalid'); }
  const roots = [raw.usageLedger, raw.receiptStateDir, raw.receiptMediaDir, raw.workspaceDir, ...(Array.isArray(skillsDirs) ? skillsDirs : [])];
  if ((raw.skillPaging !== undefined && typeof raw.skillPaging !== 'boolean') ||
      !roots.every(value => isRoot(value) && value.length <= 512) || !Array.isArray(skillsDirs) || skillsDirs.length > 8 ||
      new Set(skillsDirs).size !== skillsDirs.length || typeof timeZone !== 'string' || timeZone.length > 64 ||
      (raw.receiptReplyChannelId !== undefined && !/^[CG][A-Z0-9]{5,31}$/.test(raw.receiptReplyChannelId)) ||
      typeof raw.receiptJob !== 'string' || !raw.receiptJob || raw.receiptJob.length > 160)
    throw Error('rein_self_status_config_invalid');
  return { usageLedger: raw.usageLedger, receiptStateDir: raw.receiptStateDir, receiptMediaDir: raw.receiptMediaDir,
    receiptReplyChannelId: raw.receiptReplyChannelId, receiptJob: raw.receiptJob, workspaceDir: raw.workspaceDir, skillsDirs: [...skillsDirs], ...(raw.skillPaging ? { skillPaging: true } : {}), timeZone };
}

const formatters = new Map();
const dayFormat = timeZone => {
  if (!formatters.has(timeZone)) formatters.set(timeZone, new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return formatters.get(timeZone);
};
/** The calendar date of `ms` in `timeZone`, as YYYY-MM-DD. */
export function localDate(ms, timeZone) {
  return dayFormat(timeZone).format(new Date(ms));
}
const addDays = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const isoLocal = (ms, timeZone) => ms ? `${localDate(ms, timeZone)} ${new Intl.DateTimeFormat('en-US', { timeZone,
  hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }).format(new Date(ms))}` : null;

const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;

/**
 * Daily aggregates of the gateway usage ledger for local dates [from, to], counted the way the daily
 * receipt counts gateway rows: client-reported or log-sourced rows, rejected requests and
 * provider-less failures are not gateway calls; an error is status >= 400 or an `err`; an `auto`
 * model is labelled by the model actually served.
 */
export function summarizeUsage(text, { from, to, timeZone }) {
  const days = new Map(), models = new Map();
  for (let date = from; date <= to; date = addDays(date, 1))
    days.set(date, { date, calls: 0, failed: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, promptTokens: 0 });
  // Local dates are at most a day away from UTC dates: rows outside this UTC window are skipped unparsed.
  const low = addDays(from, -1), high = addDays(to, 2);
  let skipped = 0, notGateway = 0, earliest;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const stamp = LEDGER_TIME.exec(line)?.[1];
    if (!stamp) { skipped++; continue; }
    if (earliest === undefined || stamp < earliest) earliest = stamp;
    if (stamp < low || stamp >= high) continue;
    let row;
    try { row = JSON.parse(line); } catch { skipped++; continue; }
    const ms = Date.parse(row?.t);
    if (!Number.isFinite(ms)) { skipped++; continue; }
    const day = days.get(localDate(ms, timeZone));
    if (!day) continue;
    const status = Number.isSafeInteger(row.status) ? row.status : 0;
    if (row.source || row.rejected || (row.provider === '' && status >= 400)) { notGateway++; continue; }
    const input = count(row.in), cacheRead = count(row.cache_read), cacheWrite = count(row.cache_write), output = count(row.out);
    day.calls++; day.failed += status >= 400 || Boolean(row.err) ? 1 : 0;
    day.input += input; day.cacheRead += cacheRead; day.cacheWrite += cacheWrite; day.output += output;
    day.promptTokens += input + cacheRead + cacheWrite;
    const served = AUTO_MODEL.test(row.model ?? '') && typeof row.served === 'string' && !AUTO_MODEL.test(row.served) ? row.served : row.model;
    const key = `${typeof row.provider === 'string' && row.provider ? row.provider : 'unknown'}/${typeof served === 'string' && served ? served : 'unknown'}`.slice(0, 120);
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
    ...(notGateway ? { excludedNonGatewayRows: notGateway } : {}), ...(skipped ? { unreadableLines: skipped } : {}), earliest };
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
    if (field === 'skills') result.skillsTruncated = true;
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

/** At most `max` bytes from the start (or, with `tail`, the end) of a regular file; never follows a final symlink. */
async function readBounded(path, max, { tail = false, encoding = 'utf8', expected } = {}) {
  const info = await lstat(path);
  if (!info.isFile()) throw Error('not_a_regular_file');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (expected && (expected.dev !== opened.dev || expected.ino !== opened.ino || expected.ctimeMs !== opened.ctimeMs))
      throw Error('self_status_invalid_cursor');
    const { size } = opened;
    const length = Math.min(size, max), position = tail ? size - length : 0;
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    return { text: buffer.subarray(0, bytesRead).toString(encoding), partial: size > max };
  } finally { await handle.close(); }
}

async function skillDescription(dir, expected) {
  try {
    const { text } = await readBounded(join(dir, 'SKILL.md'), MAX_SKILL_HEAD_BYTES, { expected });
    const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
    const description = /^description:[ \t]*(.+)$/m.exec(front)?.[1]?.replace(/^["']|["']$/g, '').trim();
    // Do not expose local paths embedded in frontmatter.
    return description && !/(?:^|[^\w])(?:\/|[A-Za-z]:[\\/]|\\\\)|[\x00-\x1f]/.test(description)
      ? description.slice(0, 200) : null;
  } catch (error) {
    if (error.message === 'self_status_invalid_cursor') throw error;
    return null;
  }
}

async function listDir(path, compare = (a, b) => a.name.localeCompare(b.name)) {
  try { return { entries: (await readdir(path, { withFileTypes: true })).sort(compare) }; }
  catch { return { entries: [], unavailable: true }; }
}

const hiddenSkill = name => name.startsWith('.') || SENSITIVE_NAME.test(name) || /[\x00-\x1f]/.test(name);

// Read only a resolved, visible directory within a configured root. An external
// directory alias retains its public name, as in the original overview.
async function skillEntry(root, entry, bases) {
  if (hiddenSkill(entry.name) || !(entry.isDirectory() || entry.isSymbolicLink())) return;
  const dir = join(root, entry.name);
  const real = await realpath(dir).catch(() => null);
  if (entry.isSymbolicLink() && (!real || !await stat(real).then(info => info.isDirectory(), () => false))) return;
  const visible = real && bases.some(base => {
    if (!base) return false;
    const path = relative(base, real);
    return path && !isAbsolute(path) && !path.split(sep).some(hiddenSkill);
  });
  return { name: entry.name, dir: visible ? real : null };
}

const skillBases = roots => Promise.all(roots.map(root => realpath(root).catch(() => null)));

// Fingerprint metadata, not file bodies. Only open descriptions for the page
// being rendered. A changed listing must never silently shift an old offset.
async function skillInventory(roots) {
  const bases = await skillBases(roots);
  const hash = createHash('sha256').update(JSON.stringify([roots, bases]));
  const sources = [], entries = [];
  for (const [source, root] of roots.entries()) {
    const listing = await listDir(root, (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const start = entries.length;
    for (const entry of listing.entries) {
      const skill = await skillEntry(root, entry, bases);
      if (!skill) continue;
      const info = skill.dir && await lstat(join(skill.dir, 'SKILL.md')).catch(() => null);
      const available = Boolean(info?.isFile());
      hash.update(JSON.stringify([source, skill, available, info?.dev, info?.ino, info?.ctimeMs, info?.size]));
      entries.push({ source, name: skill.name, dir: available ? skill.dir : null, info });
    }
    sources.push(listing.unavailable ? 'unavailable' : entries.length === start ? 'empty' : 'available');
  }
  return { entries, sources, revision: hash.update(JSON.stringify(sources)).digest('hex') };
}

// Resolve only the original sent PNG for the requested day, at native delivery time.
export async function recordedReceiptImage(config, date, channel) {
  if (!DATE.test(date) || !/^[CG][A-Z0-9]{5,31}$/.test(channel)) return;
  try {
    const state = JSON.parse((await readBounded(join(config.receiptStateDir, date + '-' + channel + '.json'), MAX_STATE_BYTES)).text);
    const filename = `nori-usage-${date}.png`;
    const expected = join(config.receiptMediaDir, date, filename);
    if (state.status !== 'sent' || state.date !== date || state.channelId !== channel || state.png !== expected ||
        !/^(?:F[A-Z0-9]{1,31}|\d{1,16}\.\d{1,10})$/.test(state.messageId)) return;
    const real = await realpath(expected);
    if (real === join(await realpath(config.receiptMediaDir), date, filename) &&
        (await readBounded(real, 8, { encoding: 'hex' })).text === '89504e470d0a1a0a') return real;
  } catch { /* Missing, replaced or unreadable receipt. */ }
}

/**
 * `sources.listCron()` and `sources.inspectCron(names)` read the native cron store read-only.
 * `isOwner(ctx)` reports whether the requester is a configured gateway owner.
 */
export function createSelfStatus({ config, agentId, developmentChannelIds, cronDiagnosticsChannelId, sources, authorizeSkillPage, isOwner = () => false, clock = Date.now, logger }) {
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
    // A single date (from or to alone) means that day; neither means yesterday.
    const to = day(args.to, args.from ?? yesterday), from = day(args.from, to);
    if (from > to || to > today() || addDays(from, MAX_DAYS - 1) < to) throw Error('self_status_invalid_range');
    let ledger;
    try { ledger = await readBounded(config.usageLedger, MAX_LEDGER_BYTES, { tail: true }); }
    catch { throw Error('self_status_ledger_unavailable'); }
    // A tail read can start mid-line: drop that fragment.
    const text = ledger.partial ? ledger.text.slice(ledger.text.indexOf('\n') + 1) : ledger.text;
    const { earliest, ...summary } = summarizeUsage(text, { from, to, timeZone: tz });
    // Local midnight of `from` is no earlier than 10:00 UTC the day before (UTC+14), so a read starting by then covers it.
    const covered = !ledger.partial || (earliest !== undefined && earliest <= `${addDays(from, -1)}T10:00`);
    return { action: 'usage_summary', timeZone: tz, from, to,
      scope: 'Model calls through the Magpie gateway, counted as the daily receipt counts gateway rows. The receipt also adds direct-provider and ACP usage, so its total can be higher. promptTokens = input + cacheRead + cacheWrite.',
      ...(covered ? {} : { coverage: `partial: the ledger read starts at ${earliest ?? 'an unknown time'}` }), ...summary };
  }

  async function receiptStatus(args, ctx) {
    const date = day(args.date, addDays(today(), -1));
    if (date > today()) throw Error('self_status_invalid_date');
    const owner = isOwner(ctx);
    const state = await listDir(config.receiptStateDir);
    const receipts = [];
    for (const entry of state.entries) {
      const match = STATE_FILE.exec(entry.name);
      if (!match || match[1] !== date) continue;
      let record;
      try { record = JSON.parse((await readBounded(join(config.receiptStateDir, entry.name), MAX_STATE_BYTES)).text); }
      catch { receipts.push({ channelId: match[2], status: 'unreadable' }); continue; }
      const png = typeof record.png === 'string' && await inside(config.receiptMediaDir, record.png) &&
        (await stat(record.png).then(info => info.isFile(), () => false));
      const slackMessageTs = typeof record.messageId === 'string' && /^\d{1,16}\.\d{1,10}$/.test(record.messageId) ? record.messageId : null;
      const slackFileId = typeof record.messageId === 'string' && /^F[A-Z0-9]{1,31}$/.test(record.messageId) ? record.messageId : null;
      receipts.push({ channelId: match[2], status: typeof record.status === 'string' ? record.status.slice(0, 40) : 'unknown',
        startedAt: typeof record.startedAt === 'string' ? record.startedAt.slice(0, 40) : null,
        completedAt: typeof record.completedAt === 'string' ? record.completedAt.slice(0, 40) : null,
        slackMessageTs, ...(slackFileId ? { slackFileId } : {}),
        ...(owner && config.receiptReplyChannelId && ctx.sessionKey?.startsWith(
          `agent:${agentId}:slack:channel:${config.receiptReplyChannelId.toLowerCase()}:thread:`) ? { copyAvailableHere: true } : {}),
        imageAvailable: png });
    }
    // The self-status summary has no membership check. Direct other readers to the verified task tool.
    const diagnosticBase = cronDiagnosticsChannelId && `agent:${agentId}:slack:channel:${cronDiagnosticsChannelId.toLowerCase()}`;
    const canAsk = diagnosticBase && (ctx.sessionKey === diagnosticBase || ctx.sessionKey?.startsWith(diagnosticBase + ':thread:'));
    let job = { name: config.receiptJob, status: canAsk ? 'use_rein_task_cron_diagnosis' : 'owner_only' };
    if (owner) {
      try { job = sources.inspectCron([config.receiptJob])[0] ?? { name: config.receiptJob, status: 'unavailable' }; }
      catch { job = { name: config.receiptJob, status: 'unavailable' }; }
    }
    const note = state.unavailable ? 'The receipt state directory could not be read, so whether a receipt was recorded is unknown.'
      : receipts.length ? 'Receipt state for this date.' : 'No receipt was recorded for this date. Check the job status; nothing was regenerated.';
    return { action: 'receipt_status', timeZone: tz, date, regenerated: false, ...(state.unavailable ? { stateDirectory: 'unavailable' } : {}),
      receipts, job, note };
  }

  async function selfOverview() {
    const workspace = [], skills = [], unavailable = [];
    const root = await listDir(config.workspaceDir);
    if (root.unavailable) unavailable.push('workspace');
    for (const entry of root.entries) {
      if (entry.name.startsWith('.') || SENSITIVE_NAME.test(entry.name) || !(entry.isFile() || entry.isDirectory())) continue;
      const item = { name: entry.name, type: entry.isDirectory() ? 'dir' : 'file' };
      if (entry.isFile()) item.size = (await lstat(join(config.workspaceDir, entry.name)).catch(() => ({ size: null }))).size;
      workspace.push(item);
      if (workspace.length >= 100) break;
    }
    const bases = await skillBases(config.skillsDirs);
    let skillsTruncated = false;
    for (const [index, skillsRoot] of config.skillsDirs.entries()) {
      const listing = await listDir(skillsRoot);
      if (listing.unavailable) { unavailable.push(`skillsDirs[${index}]`); skillsTruncated = true; continue; }
      for (const entry of listing.entries) {
        const skill = await skillEntry(skillsRoot, entry, bases);
        if (!skill) continue;
        if (skills.length === PAGE_LIMIT) { skillsTruncated = true; break; }
        skills.push({ name: skill.name, description: skill.dir ? await skillDescription(skill.dir) : null });
      }
    }
    let cronJobs;
    try {
      cronJobs = sources.listCron().map(job => ({ ...job,
        lastRunAt: isoLocal(job.lastRunAtMs, tz), nextRunAt: isoLocal(job.nextRunAtMs, tz), lastRunAtMs: undefined, nextRunAtMs: undefined }));
    } catch { cronJobs = []; unavailable.push('cronJobs'); }
    return { action: 'self_overview', agentId, timeZone: tz, today: today(), workspace, skills, cronJobs,
      ...(skillsTruncated ? { skillsTruncated: true, truncated: true } : {}),
      ...(unavailable.length ? { unavailable } : {}) };
  }

  const paging = config.skillPaging === true && typeof authorizeSkillPage === 'function';
  // Opaque process-local handles. No paths, names or session identifiers in a cursor.
  const cursors = new Map();
  async function skillPage(args, ctx, callId) {
    const { cursor, limit = PAGE_LIMIT, maxChars = MAX_OUTPUT_CHARS } = args;
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_LIMIT ||
        !Number.isInteger(maxChars) || maxChars < MIN_PAGE_CHARS || maxChars > MAX_OUTPUT_CHARS ||
        (cursor !== undefined && (typeof cursor !== 'string' || cursor.length !== 36)))
      throw Error('self_status_invalid_arguments');
    const scope = () => createHash('sha256').update(JSON.stringify([ctx.agentId, ctx.sessionKey, ctx.sessionId,
      ctx.requesterSenderId, ctx.agentAccountId, ctx.messageChannel, ctx.deliveryContext?.accountId,
      ctx.deliveryContext?.to, ctx.deliveryContext?.threadId, config])).digest('hex');
    const binding = scope();
    const current = async () => {
      if (!eligible(ctx) || config.skillPaging !== true || await authorizeSkillPage(callId, ctx) !== true || binding !== scope())
        throw Error('self_status_access_denied');
      ctx.assertInvocationCurrent();
    };
    await current();
    const previous = cursors.get(cursor);
    if (cursor && (!previous || previous.binding !== binding || previous.expires <= clock()))
      throw Error('self_status_invalid_cursor');
    const { entries, sources, revision } = await skillInventory(config.skillsDirs);
    if (previous && previous.revision !== revision) throw Error('self_status_invalid_cursor');
    const start = previous?.position ?? 0;
    const page = { action: 'skill_page', sources, skills: [], nextCursor: randomUUID() };
    for (let i = start; i < entries.length && page.skills.length < limit; i++) {
      const { source, name, dir, info } = entries[i];
      const description = dir ? await skillDescription(dir, info) : null;
      page.skills.push({ source, name, description });
      // Reserve the complete continuation before accepting an item. Never use
      // fit() to discard entries after deciding where the next page begins.
      if (JSON.stringify(page).length > maxChars) {
        page.skills.pop();
        if (!page.skills.length) {
          page.skills.push({ source, name, description: null });
          if (JSON.stringify(page).length > maxChars) throw Error('self_status_output_too_large');
        }
        break;
      }
    }
    await current();
    if (previous && (previous.expires <= clock() || cursors.get(cursor) !== previous)) throw Error('self_status_invalid_cursor');
    const position = start + page.skills.length;
    if (position === entries.length) page.nextCursor = null;
    else {
      if (cursors.size >= MAX_CURSORS) cursors.delete(cursors.keys().next().value);
      cursors.set(page.nextCursor, { binding, revision, position, expires: clock() + PAGE_TTL_MS });
    }
    return page;
  }

  return {
    eligible,
    toolFactory: { contextVersion: 2, create(ctx) {
      if (!eligible(ctx) || typeof ctx.assertInvocationCurrent !== 'function') return null;
      return { name: SELF_STATUS_TOOL, label: 'Nori self-status',
        description: 'Read-only facts about this agent from fixed sources: usage_summary (daily gateway token usage by local date; with no dates, yesterday; with one date, that day), receipt_status (whether the daily usage receipt for a date, default yesterday, was recorded and sent, without regenerating it), self_overview (workspace files, installed skills, scheduled jobs). Dates are YYYY-MM-DD in the configured time zone.' +
          (paging ? ' Use skill_page for skills only. Start without a cursor and pass nextCursor as cursor until null. Source indexes follow configured order.' : ''),
        parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: paging ? [...ACTIONS, 'skill_page'] : ACTIONS },
          ...(paging ? { cursor: { type: 'string', minLength: 36, maxLength: 36 },
            limit: { type: 'integer', minimum: 1, maximum: PAGE_LIMIT },
            maxChars: { type: 'integer', minimum: MIN_PAGE_CHARS, maximum: MAX_OUTPUT_CHARS } } : {}),
          from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } } },
        async execute(toolCallId, args = {}) {
          ctx.assertInvocationCurrent();
          if (!args || typeof args.action !== 'string') throw Error('self_status_invalid_arguments');
          const allowed = paging && args.action === 'skill_page' ? ['action', 'cursor', 'limit', 'maxChars']
            : { usage_summary: ['action', 'from', 'to'], receipt_status: ['action', 'date'], self_overview: ['action'] }[args.action];
          if (!Array.isArray(allowed) || Object.keys(args).some(key => !allowed.includes(key))) throw Error('self_status_invalid_arguments');
          const result = args.action === 'skill_page' ? await skillPage(args, ctx, toolCallId)
            : args.action === 'usage_summary' ? await usageSummary(args)
            : args.action === 'receipt_status' ? await receiptStatus(args, ctx) : await selfOverview();
          ctx.assertInvocationCurrent();
          const text = args.action === 'skill_page' ? JSON.stringify(result) : fit(result);
          logger?.info?.(`rein_self_status action=${args.action} chars=${text.length}`);
          return { content: [{ type: 'text', text }], details: JSON.parse(text) };
        } };
    } },
  };
}
