import { checkCopy } from './marketing-standards.mjs';
import { audit, httpsUrl, monday, requireValue, text } from './state.mjs';

// Also used by the approval reader. Only standalone, unambiguous questions
// are passive. A mixed question and edit must still put the issue on hold.
export function deliveryQuestion(input) {
  if (typeof input !== 'string' || input.length > 120) return false;
  const text = input.trim().replace(/^<@U[A-Z0-9]+>\s*/, '').replace(/[ \t]/g, '');
  return /^(?:(?:这周|本周|这期|本期)的?)?(?:(?:weeklyupdates?|weekly|周报)(?:email|邮件)?|邮件)?(?:发(?:送|出去|出)?了(?:吗|没|没有)|有没有发(?:送|出去)?|发送状态(?:是什么)?|状态怎么样)[?？]?$/i.test(text);
}

export function previousWeek(at) {
  const end = monday(at);
  const date = new Date(end);
  date.setUTCDate(date.getUTCDate() - 7);
  return { start: date.toISOString().slice(0, 10), end };
}

function line(value, field, limit) {
  const result = text(value, field, limit).trim();
  requireValue(!/[{}<>\p{Cc}\p{Cf}]/u.test(result), 'invalid_weekly_text');
  return result;
}

function validateItem(item, { start, end }) {
  const { date, title, summary, sourceUrl, excerpt } = item ?? {};
  requireValue(typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    date >= start && date < end && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date), 'outside_reporting_week');
  for (const copy of [title, summary]) {
    requireValue(typeof copy === 'string' && !/(?:@|https?:|www\.)/i.test(copy), 'unexpected_contact_or_link');
  }
  const url = new URL(httpsUrl(sourceUrl, 'sourceUrl'));
  requireValue(!url.port && !url.search && !url.hash && !/[{}]/.test(sourceUrl) &&
    (['rein-protocol.org', 'www.rein-protocol.org', 'nori.rein-protocol.org'].includes(url.hostname) ||
      (url.hostname === 'github.com' && url.pathname.startsWith('/rein-protocol-foundation/'))),
    'expected_public_foundation_source');
  return { date, title: line(title, 'title', 120), summary: line(summary, 'summary', 600),
    sourceUrl: url.href, excerpt: line(excerpt, 'excerpt', 300) };
}

export const communityKeys = ['english', 'wechat'];
export const communityLimit = 800;

function communityFields(value, keys, limit) {
  requireValue(value && Object.keys(value).length === keys.length, 'invalid_weekly_community');
  return Object.fromEntries(keys.map(key => {
    const copy = line(value[key], key, limit);
    requireValue(!/[@*`<>]|https?:|www\.|subject\s*[:：]/iu.test(copy), 'invalid_weekly_community');
    return [key, copy];
  }));
}

export function legacyCommunityCopy(value) {
  const posts = communityFields(value, ['discord', 'slack', 'lark', 'wechat'], 320);
  requireValue(new Set(Object.values(posts)).size === 4, 'duplicate_weekly_community');
  return posts;
}

export function communityCopy(value) {
  const posts = communityFields(value, communityKeys, communityLimit);
  requireValue(/[A-Za-z]/.test(posts.english) && !/\p{Script=Han}/u.test(posts.english) &&
    /\p{Script=Han}/u.test(posts.wechat), 'invalid_weekly_language');
  return posts;
}

// Additive tables keep old CMO databases and the independent X queue usable.
export function saveWeeklyUpdate(db, { items, gaps, emailBody, community }, actor, at, principal) {
  const runId = principal.origin?.runId;
  const run = runId && db.prepare('SELECT * FROM runs WHERE runId=?').get(runId);
  requireValue(run?.job === 'weekly_updates' && run.actor === actor && run.outcome === 'running', 'forbidden');
  const period = previousWeek(run.startedAt);
  requireValue(Array.isArray(items) && items.length <= 5 && typeof gaps === 'string' &&
    gaps.length <= 500 && (items.length || gaps.trim()), 'invalid_weekly_update');
  const entries = items.map(item => validateItem(item, period));
  requireValue(new Set(entries.map(item => item.sourceUrl)).size === entries.length, 'duplicate_weekly_source');
  // Legacy summaries already passed their individual 600-character limits.
  const body = entries.length && emailBody !== undefined
    ? line(emailBody, 'emailBody', 1600)
    : entries.map(item => item.summary).join(' ');
  checkCopy(db, [body]);
  requireValue(!/(?:@|https?:|www\.)/i.test(body), 'unexpected_contact_or_link');
  db.exec(`
    CREATE TABLE IF NOT EXISTS weekly_updates (
      runId TEXT PRIMARY KEY REFERENCES runs(runId), week TEXT NOT NULL,
      items TEXT NOT NULL, gaps TEXT NOT NULL, createdAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS weekly_copy (
      runId TEXT PRIMARY KEY REFERENCES weekly_updates(runId), body TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS weekly_broadcasts (
      week TEXT PRIMARY KEY, runId TEXT NOT NULL REFERENCES weekly_updates(runId),
      digest TEXT NOT NULL, actor TEXT NOT NULL, claimedAt TEXT NOT NULL, providerId TEXT UNIQUE
    ) STRICT;
  `);
  requireValue(!db.prepare('SELECT 1 FROM weekly_updates WHERE runId=?').get(runId), 'weekly_update_already_saved');
  db.prepare('INSERT INTO weekly_updates VALUES (?,?,?,?,?)')
    .run(runId, period.start, JSON.stringify(entries), gaps.trim(), at);
  db.prepare('INSERT INTO weekly_copy VALUES (?,?)').run(runId, body);
  if (entries.length && community !== undefined) {
    const posts = communityCopy(community);
    checkCopy(db, Object.values(posts));
    db.exec(`CREATE TABLE IF NOT EXISTS weekly_community_copy (
      runId TEXT PRIMARY KEY REFERENCES weekly_updates(runId), posts TEXT NOT NULL
    ) STRICT`);
    db.prepare('INSERT INTO weekly_community_copy VALUES (?,?)').run(runId, JSON.stringify(posts));
  }
  audit(db, 'save_weekly_update', actor, at, 'Recorded weekly email evidence', runId);
  return { week: period.start, status: entries.length ? 'draft' : 'no_evidence', count: entries.length };
}

export function latestUpdate(db, week) {
  requireValue(db?.prepare("SELECT 1 FROM sqlite_master WHERE name='weekly_updates'").get(), 'no_weekly_update');
  const row = db.prepare(`SELECT u.*, r.outcome FROM weekly_updates u JOIN runs r USING(runId)
    WHERE week=? ORDER BY u.rowid DESC LIMIT 1`).get(week);
  requireValue(row, 'no_weekly_update');
  const claim = db.prepare('SELECT * FROM weekly_broadcasts WHERE week=?').get(week);
  // Keep already issued approvals byte-for-byte stable through an upgrade.
  const copy = db.prepare("SELECT 1 FROM sqlite_master WHERE name='weekly_copy'").get()
    ? db.prepare('SELECT body FROM weekly_copy WHERE runId=?').get(row.runId) : undefined;
  const social = db.prepare("SELECT 1 FROM sqlite_master WHERE name='weekly_community_copy'").get()
    ? db.prepare('SELECT posts FROM weekly_community_copy WHERE runId=?').get(row.runId) : undefined;
  return { ...row, ...copy, ...(social && { community: JSON.parse(social.posts) }), items: JSON.parse(row.items), claim };
}
