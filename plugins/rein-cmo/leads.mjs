import { createHash } from 'node:crypto';
import { audit, digitalId, httpsUrl, requireValue, text } from './state.mjs';

const MAX_BATCH = 250;

function normalizePost(raw) {
  const postId = digitalId(raw?.id, 'post ID');
  const authorId = digitalId(raw.author?.id, 'author ID');
  const quote = raw.quotedTweet;
  const quoteId = quote?.id ?? raw.quotedStatusId ?? raw.quotedTweetId ?? null;
  const quotedText = typeof quote?.text === 'string' && quote.text.trim() ? text(quote.text, 'quoted text', 32_000) : null;
  const isQuote = raw.isQuote === true || raw.isQuoteStatus === true || quote != null || quoteId != null;
  return {
    postId,
    authorId,
    handle: typeof raw.author.screenName === 'string' && raw.author.screenName.trim() ? text(raw.author.screenName, 'handle', 100) : null,
    body: raw.text === '' ? '' : text(raw.text, 'post text', 32_000),
    url: `https://x.com/i/web/status/${postId}`,
    createdAt: raw.createdAtISO || raw.createdAt ? text(raw.createdAtISO || raw.createdAt, 'post time', 100) : null,
    quoteId: quoteId == null ? null : digitalId(quoteId, 'quoted post ID'),
    quoteBody: quotedText,
    quoteAuthorId: quote?.author?.id ? digitalId(quote.author.id, 'quoted author ID') : null,
    quoteHandle: quote?.author?.screenName ? text(quote.author.screenName, 'quoted handle', 100) : null,
    needsContext: isQuote && !quotedText,
    sensitive: raw.possiblySensitive === true || quote?.possiblySensitive === true,
  };
}

function leadStatus(lead) {
  if (lead.skipReason) return 'skipped';
  if (lead.needsContext || !lead.body) return 'needs_context';
  return lead.projectUrl ? 'ready' : 'needs_project';
}

export function viewLead(row) {
  const { post, ...fields } = row;
  const lead = { ...fields, ...JSON.parse(post) };
  return { ...lead, status: leadStatus(lead) };
}

export function findLead(db, accountId, postId) {
  const row = db.prepare('SELECT * FROM leads WHERE accountId = ? AND postId = ?').get(accountId, postId);
  return row ? viewLead(row) : null;
}

export function getLead(db, accountId, postId) {
  const lead = findLead(db, accountId, postId);
  requireValue(lead, 'lead_not_found');
  return lead;
}

export function importPosts(db, args, actor, at, { freshSearch = false } = {}) {
  const accountId = digitalId(args.accountId, 'accountId');
  const source = text(args.source, 'source', 200);
  const envelope = args.envelope;
  requireValue(envelope?.schema_version === '1', 'unsupported_import_schema');
  if (envelope.ok === false) {
    const code = envelope.error?.code;
    const errorCode = typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : 'import_error';
    audit(db, 'import_failed', actor, at, errorCode, source);
    return { status: 'failed', errorCode };
  }
  requireValue(envelope.ok === true && Array.isArray(envelope.data) && envelope.data.length <= MAX_BATCH,
    'invalid_import', `A successful import needs a list of at most ${MAX_BATCH} posts`);
  const previousCursor = args.previousCursor == null ? null : text(args.previousCursor, 'previousCursor', 2000);
  const rawCursor = envelope.pagination?.nextCursor;
  const cursor = rawCursor == null ? null : text(rawCursor, 'nextCursor', 2000);
  const existingScan = db.prepare('SELECT * FROM scans WHERE accountId = ? AND source = ?').get(accountId, source);
  const scanCursor = existingScan?.cursor ?? null;
  const upsert = db.prepare(`
    INSERT INTO leads (accountId, postId, post, importedAt) VALUES (?,?,?,?)
    ON CONFLICT (accountId, postId) DO UPDATE SET post = excluded.post, importedAt = excluded.importedAt
  `);
  const posts = envelope.data.map(normalizePost);
  const find = db.prepare('SELECT post FROM leads WHERE accountId = ? AND postId = ?');
  const batchDigest = createHash('sha256').update(JSON.stringify(posts)).digest('hex');
  const replay = existingScan?.priorCursor === previousCursor && cursor === scanCursor
    && existingScan?.batchDigest === batchDigest;
  if (replay) {
    if (freshSearch) {
      db.prepare('UPDATE scans SET importedAt = ? WHERE accountId = ? AND source = ?').run(at, accountId, source);
    }
    return { status: 'imported', inserted: 0, updated: 0, cursor: scanCursor };
  }
  requireValue(previousCursor === scanCursor, 'cursor_conflict');
  let inserted = 0;
  let updated = 0;
  for (let post of posts) {
    const existing = find.get(accountId, post.postId);
    if (existing) {
      const saved = JSON.parse(existing.post);
      if (!post.quoteBody && saved.quoteBody && (!post.quoteId || saved.quoteId === post.quoteId)) {
        post = { ...post, quoteId: saved.quoteId, quoteBody: saved.quoteBody, quoteAuthorId: saved.quoteAuthorId,
          quoteHandle: saved.quoteHandle, needsContext: false, sensitive: post.sensitive || saved.sensitive };
      }
      if (existing.post === JSON.stringify(post)) continue;
      updated += 1;
    } else {
      inserted += 1;
    }
    upsert.run(accountId, post.postId, JSON.stringify(post), at);
  }
  db.prepare(`
    INSERT INTO scans VALUES (?,?,?,?,?,?) ON CONFLICT (accountId, source) DO UPDATE
    SET cursor = excluded.cursor, importedAt = excluded.importedAt,
      priorCursor = excluded.priorCursor, batchDigest = excluded.batchDigest
  `).run(accountId, source, cursor, at, previousCursor, batchDigest);
  audit(db, 'import_posts', actor, at, `Imported ${inserted}, updated ${updated}`, source);
  return { status: 'imported', inserted, updated, cursor };
}

export function reviewLead(db, args, actor, at) {
  const accountId = digitalId(args.accountId, 'accountId');
  const postId = digitalId(args.postId, 'postId');
  getLead(db, accountId, postId);
  const skipReason = args.skipReason == null ? null : text(args.skipReason, 'skipReason');
  requireValue(!(skipReason && (args.projectUrl || args.projectEvidence)), 'invalid_input',
    'A review can link a project or record a skip');
  const projectUrl = skipReason ? null : httpsUrl(args.projectUrl, 'projectUrl');
  const projectEvidence = skipReason ? null : text(args.projectEvidence, 'projectEvidence');
  db.prepare(`
    UPDATE leads SET projectUrl = ?, projectEvidence = ?, skipReason = ? WHERE accountId = ? AND postId = ?
  `).run(projectUrl, projectEvidence, skipReason, accountId, postId);
  audit(db, 'review_lead', actor, at, skipReason ?? projectEvidence, postId);
  return getLead(db, accountId, postId);
}
