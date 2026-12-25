import { expectStandards, standardsReceipt } from './marketing-standards.mjs';
import { partnerGaps } from './editorial-intent.mjs';
import { inputForRun } from './editorial-input.mjs';
import { replyReview } from './reply-review.mjs';
import { assignmentDrafts, expectXDraft, xDraftRequest } from './x-draft-request.mjs';
import { returnStates, runInvestigations } from './thread-returns.mjs';
import { audit, count, digitalId, HOUR, monday, requireValue, text, timestamp } from './state.mjs';

const WINDOWS = { '24h': 24 * HOUR, '7d': 7 * 24 * HOUR };
const UNKNOWN_USAGE = { input: null, cached: null, output: null };

function runView(row) {
  const { usage, ...fields } = row;
  return { ...fields, usage: JSON.parse(usage) };
}

export function findRun(db, runId) {
  const row = db?.prepare('SELECT * FROM runs WHERE runId = ?').get(text(runId, 'runId', 150));
  return row ? runView(row) : null;
}

export function startRun(db, args, actor, at) {
  const runId = text(args.runId, 'runId', 150);
  const job = text(args.job, 'job', 120);
  const leaseSeconds = count(args.leaseSeconds, 'leaseSeconds') ?? 1800;
  requireValue(leaseSeconds >= 1 && leaseSeconds <= 7200, 'invalid_input', 'leaseSeconds must be between 1 and 7200');
  const existing = db.prepare('SELECT * FROM runs WHERE runId = ?').get(runId);
  if (existing) {
    requireValue(existing.actor === actor && existing.job === job, 'run_conflict');
    return runView(existing);
  }
  const leaseUntil = new Date(Date.parse(at) + leaseSeconds * 1000).toISOString();
  db.prepare(`
    INSERT INTO runs (runId, job, actor, outcome, startedAt, leaseUntil, usage)
    VALUES (?,?,?,'running',?,?,?)
  `).run(runId, job, actor, at, leaseUntil, JSON.stringify(UNKNOWN_USAGE));
  if (job === 'delegation' && args.deliverable === 'marketing_standards') expectStandards(db, runId);
  if (job === 'delegation' && args.deliverable === 'x_draft') expectXDraft(db, runId, args.draftCount, args.partnerPair);
  return runView(db.prepare('SELECT * FROM runs WHERE runId = ?').get(runId));
}

function normalizeUsage(raw) {
  requireValue(raw == null || (typeof raw === 'object' && !Array.isArray(raw)), 'invalid_input', 'usage must be an object');
  const usage = { input: count(raw?.input, 'usage.input'), cached: count(raw?.cached, 'usage.cached'),
    output: count(raw?.output, 'usage.output') };
  requireValue(usage.input == null || usage.cached == null || usage.cached <= usage.input,
    'invalid_input', 'cached input cannot exceed total input');
  return usage;
}

export function finishRun(db, args, actor, at, operator = false) {
  const runId = text(args.runId, 'runId', 150);
  let outcome = args.outcome;
  requireValue(['success', 'failed', 'connection_pending', 'interrupted'].includes(outcome), 'invalid_run_outcome');
  const run = db.prepare('SELECT * FROM runs WHERE runId = ?').get(runId);
  requireValue(run, 'run_not_found');
  requireValue(operator || run.actor === actor, 'forbidden');
  const usage = JSON.stringify(normalizeUsage(args.usage));
  let errorCode = args.errorCode == null ? null : text(args.errorCode, 'errorCode', 64);
  requireValue(errorCode == null || /^[a-z][a-z0-9_]*$/.test(errorCode), 'invalid_error_code');
  requireValue(outcome !== 'success' || errorCode == null, 'invalid_error_code');
  const input = inputForRun(db, runId);
  const request = xDraftRequest(db, input?.rootRunId ?? runId);
  if (input && outcome === 'success' && runId === input.askingRunId) {
    outcome = 'needs_input';
  } else if (input && outcome === 'success' && runId === input.supplementRunId && input.lastQuestion) {
    outcome = 'failed';
    errorCode = 'supplement_exhausted';
  } else if (input && runId === input.supplementRunId && request &&
      outcome === 'success' && !db.prepare('SELECT 1 FROM draft_versions WHERE actor=?').get('cmo-run:' + runId)) {
    outcome = 'failed';
    errorCode = 'supplement_no_draft_change';
  } else if (request && !request.draftId && (outcome === 'success' || errorCode === 'editorial_tool_not_used')) {
    outcome = 'failed';
    errorCode = 'draft_not_saved';
  } else if (request && outcome === 'success') {
    const drafts = assignmentDrafts(db, request, input);
    if (request.draftCount && drafts.length < request.draftCount) {
      outcome = 'failed';
      errorCode = 'draft_batch_incomplete';
    } else if (drafts.some(d => replyReview(db, d.draftId, d.version)?.verdict === 'REJECT')) {
      outcome = 'failed';
      errorCode = 'draft_review_rejected';
    } else if (request.partnerPair) {
      const read = db.prepare(`SELECT d.kind, v.edition FROM drafts d JOIN draft_versions v ON d.id = v.draftId
        WHERE d.id = ? AND v.version = ?`);
      const editions = drafts.map(({ draftId, version }) => {
        const row = read.get(draftId, version);
        return { kind: row.kind, topicReason: JSON.parse(row.edition).topicReason };
      });
      if (partnerGaps(editions).length) {
        outcome = 'failed';
        errorCode = 'partner_pair_incomplete';
      }
    }
  }
  if (standardsReceipt(db, runId) === null && (outcome === 'success' || errorCode === 'editorial_tool_not_used')) {
    outcome = 'failed';
    errorCode = 'standards_not_saved';
  }
  // Preserve the recorded input handoff and specific review verdicts first.
  if (outcome === 'success' && args.workerBlocked === true) {
    outcome = 'failed';
    errorCode = 'worker_blocked';
  }
  if (run.outcome !== 'running') {
    requireValue(run.outcome === outcome && run.errorCode === errorCode && run.usage === usage, 'run_conflict');
    return runView(run);
  }
  const durationMs = Math.max(0, Date.parse(at) - Date.parse(run.startedAt));
  db.prepare(`
    UPDATE runs SET outcome = ?, finishedAt = ?, durationMs = ?, errorCode = ?, usage = ? WHERE runId = ?
  `).run(outcome, at, durationMs, errorCode, usage, runId);
  return runView(db.prepare('SELECT * FROM runs WHERE runId = ?').get(runId));
}

export function recoverRuns(db, _args, actor, at) {
  const interrupted = db.prepare(`
    UPDATE runs SET outcome = 'interrupted', finishedAt = ?, errorCode = 'lease_expired'
    WHERE outcome = 'running' AND leaseUntil <= ? RETURNING runId
  `).all(at, at).map(row => row.runId);
  for (const id of interrupted) audit(db, 'recover_run', actor, at, 'Run lease expired before completion', id);
  return { interrupted };
}

const METRIC_NAMES = ['impressions', 'engagements', 'clicks', 'substantiveReplies',
  'attributableVisits', 'outsideParticipants', 'returningParticipants',
  'publicViews', 'likes', 'reposts', 'replies', 'quotes', 'bookmarks'];

function metricView(row) {
  const { sample, ...fields } = row;
  const values = JSON.parse(sample);
  return { ...fields, ...Object.fromEntries(METRIC_NAMES.map(name => [name, values[name] ?? null])), source: values.source, supplements: values.supplements ?? [] };
}

export function recordMetric(db, args, actor, at) {
  const postId = digitalId(args.postId, 'postId');
  const window = args.window;
  requireValue(Object.hasOwn(WINDOWS, window), 'invalid_metric_window');
  const published = db.prepare("SELECT publishedAt FROM publications WHERE postId = ? AND state = 'published'").get(postId);
  requireValue(published, 'published_post_not_found');
  const sampledAt = args.sampledAt == null ? at : timestamp(args.sampledAt, 'sampledAt');
  const existing = db.prepare('SELECT * FROM metrics WHERE postId = ? AND window = ?').get(postId, window);
  requireValue(Date.parse(sampledAt) >= Date.parse(published.publishedAt) + WINDOWS[window] && sampledAt <= at,
    'metric_not_due');
  const sample = Object.fromEntries(METRIC_NAMES.map(name => [name, count(args[name], name)]));
  sample.source = args.source == null ? null : text(args.source, 'source', 250);
  requireValue(sample.source || METRIC_NAMES.every(name => sample[name] === null), 'metric_source_required');
  if (existing) {
    const prior = metricView(existing);
    const additions = METRIC_NAMES.filter(name => prior[name] == null && sample[name] != null);
    if (!additions.length) return prior;
    const merged = JSON.parse(existing.sample);
    for (const name of additions) merged[name] = sample[name];
    (merged.supplements ??= []).push({ source: sample.source, sampledAt, fields: additions });
    const encoded = JSON.stringify(merged);
    db.prepare('UPDATE metrics SET sample = ? WHERE postId = ? AND window = ?').run(encoded, postId, window);
    audit(db, 'record_metric', actor, at, `Added ${window} observations: ${additions.join(', ')}`, postId);
    return metricView({ ...existing, sample: encoded });
  }
  sample.supplements = [];
  db.prepare('INSERT INTO metrics VALUES (?,?,?,?)').run(postId, window, sampledAt, JSON.stringify(sample));
  audit(db, 'record_metric', actor, at, `Recorded ${window} observation`, postId);
  return { postId, window, sampledAt, ...sample };
}

export function dueMetrics(db, at) {
  return db.prepare(`
    SELECT postId, publishedAt, url,
      EXISTS (SELECT 1 FROM metrics m WHERE m.postId = p.postId AND m.window = '24h') AS has24h,
      EXISTS (SELECT 1 FROM metrics m WHERE m.postId = p.postId AND m.window = '7d') AS has7d
    FROM publications p WHERE state = 'published' AND
      ((publishedAt <= ? AND NOT has24h) OR (publishedAt <= ? AND NOT has7d))
    ORDER BY publishedAt, postId LIMIT 200
  `).all(new Date(Date.parse(at) - WINDOWS['24h']).toISOString(),
    new Date(Date.parse(at) - WINDOWS['7d']).toISOString()).flatMap(({ has24h, has7d, ...post }) => {
    const age = Date.parse(at) - Date.parse(post.publishedAt);
    return [
      ...(!has24h && age >= WINDOWS['24h'] ? [{ ...post, window: '24h' }] : []),
      ...(!has7d && age >= WINDOWS['7d'] ? [{ ...post, window: '7d' }] : []),
    ];
  }).slice(0, 200);
}

function weekKey(value, at) {
  requireValue(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(`${value}T12:00:00Z`))
    && monday(`${value}T12:00:00Z`) === value && value <= monday(at),
  'invalid_review_week', 'week must be a Los Angeles Monday date');
  return value;
}

function summarizeWeek(db, week) {
  const publications = db.prepare(`
    SELECT p.verification, p.state, p.claimedAt, p.publishedAt, p.postId, p.url, p.draftId, d.kind, v.edition
    FROM publications p JOIN drafts d ON p.draftId = d.id
    JOIN draft_versions v ON v.draftId = p.draftId AND v.version = p.version
    WHERE p.claimedAt >= ? OR p.publishedAt >= ?
  `).all(week, week);
  const attempted = publications.filter(post => post.verification !== 'owner_reported' && monday(post.claimedAt) === week);
  const verified = publications.filter(post => post.verification !== 'owner_reported' && post.publishedAt && monday(post.publishedAt) === week)
    .map(({ edition, ...post }) => {
      const { audience, sourceUrl, cta } = JSON.parse(edition);
      const observations = db.prepare('SELECT * FROM metrics WHERE postId = ? ORDER BY sampledAt').all(post.postId);
      return { postId: post.postId, url: post.url, kind: post.kind, audience, sourceUrl, cta, publishedAt: post.publishedAt,
        measurements: observations.map(metricView) };
    });
  return {
    attempts: attempted.length,
    ownerReported: publications.filter(post => post.verification === 'owner_reported' && monday(post.publishedAt) === week).length,
    verified: verified.length,
    verifiedAttemptRate: attempted.length ? attempted.filter(post => post.state === 'published').length / attempted.length : null,
    publications: verified,
  };
}

export function weeklyReview(db, args, actor, at, principal) {
  const week = weekKey(args.week, at);
  const evidence = args.evidence ?? [];
  requireValue(Array.isArray(evidence) && evidence.length <= 20, 'invalid_review_evidence');
  const report = {
    experiment: text(args.experiment, 'experiment', 1000),
    hypothesis: text(args.hypothesis, 'hypothesis', 1000),
    successMeasure: text(args.successMeasure, 'successMeasure', 1000),
    evidence: evidence.map(item => text(item, 'evidence', 2000)),
    previousOutcome: args.previousOutcome == null ? null : text(args.previousOutcome, 'previousOutcome', 1000),
    ...summarizeWeek(db, week),
  };
  db.prepare(`
    INSERT INTO weekly VALUES (?,?,?,?) ON CONFLICT (week) DO UPDATE
    SET report = excluded.report, actor = excluded.actor, updatedAt = excluded.updatedAt
  `).run(week, JSON.stringify(report), actor, at);
  // A Friday retrospective must not replace the Monday plan used in Slack.
  const runId = principal?.origin?.runId;
  if (runId && db.prepare("SELECT 1 FROM runs WHERE job='planning' AND actor=? AND runId=? AND outcome='running'").get(actor, runId)) {
    db.exec(`CREATE TABLE IF NOT EXISTS marketing_plans (
      runId TEXT PRIMARY KEY REFERENCES runs(runId), week TEXT NOT NULL,
      experiment TEXT NOT NULL, successMeasure TEXT NOT NULL
    ) STRICT`);
    db.prepare('INSERT OR REPLACE INTO marketing_plans VALUES (?,?,?,?)')
      .run(runId, week, report.experiment, report.successMeasure);
  }
  audit(db, 'weekly_review', actor, at, 'Saved weekly review', week);
  return { week, ...report, actor, updatedAt: at };
}

// Host observations only. No action exposed to agents can initiate or record a lookup.
function growthStatus(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_growth'").get()) return null;
  const rows = db.prepare(`SELECT day, sampledAt, followers, following, posts FROM account_growth
    WHERE accountId=(SELECT accountId FROM settings WHERE singleton=1) ORDER BY day DESC LIMIT 8`).all();
  if (!rows.length) return null;
  const [latest] = rows;
  const change = days => {
    const date = new Date(latest.day);
    date.setUTCDate(date.getUTCDate() - days);
    const prior = rows.find(row => row.day === date.toISOString().slice(0, 10));
    return latest.followers == null || prior?.followers == null ? null : latest.followers - prior.followers;
  };
  return { ...latest, dailyChange: change(1), weeklyChange: change(7) };
}

export function reportingStatus(db) {
  const runs = db.prepare('SELECT * FROM runs ORDER BY startedAt DESC, rowid DESC LIMIT 100').all().map(runView);
  runInvestigations(db, runs);
  const deliveries = returnStates(db);
  for (const run of runs) if (deliveries.has(run.runId)) run.returnState = deliveries.get(run.runId);
  const metrics = db.prepare('SELECT * FROM metrics ORDER BY sampledAt DESC, rowid DESC LIMIT 200').all().map(metricView);
  const weekly = db.prepare('SELECT * FROM weekly ORDER BY week DESC LIMIT 20').all()
    .map(({ report, ...fields }) => ({ ...fields, ...JSON.parse(report) }));
  const lastSuccessAt = db.prepare("SELECT MAX(finishedAt) AS at FROM runs WHERE outcome = 'success'").get().at;
  return { runs, metrics, weekly, lastSuccessAt, growth: growthStatus(db) };
}
