import { checkCopy, publicCopy, violatesStandards } from './marketing-standards.mjs';
import { readImage, saveImage } from './images.mjs';
import { draftCopy } from './draft-copy.mjs';
import { draftCredits } from './attribution.mjs';
import { randomUUID } from 'node:crypto';
import { getLead } from './leads.mjs';
import { PLATFORM } from './platform-intent.mjs';
import { parentDigest, isReviewer, replyReview } from './reply-review.mjs';
import { audit, count, digitalId, HOUR, httpsUrl, requireValue, text, timestamp } from './state.mjs';

export function settings(db) {
  return db.prepare('SELECT accountId, pauseReason FROM settings WHERE singleton = 1').get();
}

export function hasHandoffs(db) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name='manual_handoffs'").get());
}

// Only new, independently reviewed editions enter the Slack outbox. This is
// separate from approval to publish and never backfills existing reviews.
export function queueHandoff(db, draft, route) {
  const { accountId } = settings(db);
  if (!route || !accountId) return;
  db.exec(`CREATE TABLE IF NOT EXISTS manual_handoffs (
    draftId TEXT NOT NULL, version INTEGER NOT NULL, accountId TEXT NOT NULL, route TEXT NOT NULL,
    PRIMARY KEY(draftId,version),
    FOREIGN KEY(draftId,version) REFERENCES draft_versions(draftId,version)
  ) STRICT`);
  db.prepare('INSERT INTO manual_handoffs VALUES (?,?,?,?)').run(draft.id, draft.version, accountId, route);
}

// Kind and parentPostId are immutable on the draft. Compare the remaining
// card inputs, including the attachment, independently of review time and notes.
function sameCard(a, b) {
  return a.body === b.body && a.sourceUrl === b.sourceUrl && a.scheduledAt === b.scheduledAt &&
    a.topicReason === b.topicReason && a.origin?.recommendation === b.origin?.recommendation &&
    a.image?.sha256 === b.image?.sha256 && a.image?.mimeType === b.image?.mimeType;
}

export function matchingCard(db, draft, accountId, route) {
  // Only the latest claim can represent this edition. A -> B -> A needs a new
  // card, and an uncertain send must never fall back to an older thread.
  const card = db.prepare(`SELECT c.*, v.edition FROM manual_cards c JOIN draft_versions v USING(draftId,version)
    WHERE c.draftId=? ORDER BY c.version DESC LIMIT 1`).get(draft.id);
  if (!card || card.accountId !== accountId || card.route !== route) return;
  if (card.version === draft.version || sameCard(JSON.parse(card.edition), draft)) return card;
}

function handoffState(db, draft) {
  if (draft.kind !== 'original' || !hasHandoffs(db)) return;
  const queued = db.prepare('SELECT route FROM manual_handoffs WHERE draftId=? AND version=? AND accountId=?')
    .get(draft.id, draft.version, settings(db).accountId);
  if (!queued) return;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='manual_cards'").get()) return 'queued';
  const card = matchingCard(db, draft, settings(db).accountId, queued.route);
  return !card ? 'queued' : card.thread ? 'sent' : 'unconfirmed';
}

export function setAccount(db, args, actor, at) {
  const accountId = digitalId(args.accountId, 'accountId');
  const reason = text(args.reason, 'reason');
  if (settings(db).accountId !== accountId) {
    const pending = db.prepare("SELECT 1 FROM publications WHERE state = 'reconcile_pending' LIMIT 1").get();
    requireValue(!pending, 'publication_pending');
    if (hasHandoffs(db)) db.exec('DELETE FROM manual_handoffs');
    db.prepare(`UPDATE drafts SET approvedVersion = NULL, updatedAt = ?
      WHERE approvedVersion IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM publications p WHERE p.draftId = drafts.id AND p.state = 'published'
      )`).run(at);
  }
  db.prepare('UPDATE settings SET accountId = ? WHERE singleton = 1').run(accountId);
  audit(db, 'set_account', actor, at, reason, accountId);
  return settings(db);
}

export function setPause(db, args, actor, at, paused) {
  const reason = text(args.reason, 'reason');
  db.prepare('UPDATE settings SET pauseReason = ? WHERE singleton = 1').run(paused ? reason : null);
  audit(db, paused ? 'pause' : 'resume', actor, at, reason);
  return { paused, pauseReason: paused ? reason : null };
}

function editFields(args, previous, at) {
  const expiration = Object.hasOwn(args, 'expiresAt') ? args.expiresAt : previous?.expiresAt;
  const expiresAt = expiration == null ? new Date(Date.parse(at) + 7 * 24 * HOUR).toISOString()
    : timestamp(expiration, 'expiresAt');
  const schedule = Object.hasOwn(args, 'scheduledAt') ? args.scheduledAt : previous?.scheduledAt;
  const scheduledAt = schedule == null ? null : timestamp(schedule, 'scheduledAt');
  requireValue(!scheduledAt || scheduledAt < expiresAt, 'invalid_input', 'scheduledAt must precede expiresAt');
  const sensitive = args.sensitive ?? previous?.sensitive ?? false;
  requireValue(typeof sensitive === 'boolean', 'invalid_input', 'sensitive must be boolean');
  const copy = draftCopy(args, previous);
  const manual = (previous?.kind ?? args.kind) === 'manual_reply';
  const source = args.sourceUrl ?? previous?.sourceUrl;
  const sourceUrl = manual && source == null ? null : httpsUrl(source, 'sourceUrl');
  if (manual) {
    requireValue((!sourceUrl || /^https:\/\/x\.com\/[a-zA-Z0-9_]{1,15}\/status\/[1-9]\d{0,29}\/?$/.test(sourceUrl))
      && copy.notes?.trim(), 'invalid_input', 'Supply parent author and text in notes. If supplied, sourceUrl must be a canonical X post URL.');
  }
  return {
    ...copy,
    sourceUrl,
    audience: text(args.audience ?? previous?.audience, 'audience', 300),
    cta: text(args.cta ?? previous?.cta, 'cta', 500),
    expiresAt, scheduledAt, sensitive,
  };
}

export function getDraft(db, id) {
  const draftId = text(id, 'draftId', 120);
  const row = db.prepare(`
    SELECT d.*, d.currentVersion AS version, v.edition, v.actor, v.reason, v.createdAt
    FROM drafts d JOIN draft_versions v ON v.draftId = d.id AND v.version = d.currentVersion
    WHERE d.id = ?
  `).get(draftId);
  requireValue(row, 'draft_not_found');
  const { edition, currentVersion: _current, ...fields } = row;
  // Editions saved before X became the only platform may carry a platform attestation flag.
  const { platformAttested: _legacy, ...copy } = JSON.parse(edition);
  return { ...fields, ...copy, platform: PLATFORM };
}

export function lastPublication(db, id) {
  return db.prepare(`
    SELECT * FROM publications WHERE draftId = ? ORDER BY rowid DESC LIMIT 1
  `).get(id);
}

export function publicationEligibility(db, draft, at, { requireApproval = true } = {}) {
  const publication = lastPublication(db, draft.id);
  if (publication?.state === 'published' || publication?.state === 'reconcile_pending') return publication.state;
  if (draft.expiresAt <= at) return 'expired';
  const lead = draft.parentPostId ? getLead(db, draft.accountId, draft.parentPostId) : null;
  if (draft.sensitive || lead?.sensitive) return 'sensitive_review';
  if (violatesStandards(db, publicCopy(draft))) return 'marketing_revision_required';
  if (lead && (lead.status !== 'ready' || lead.projectUrl !== draft.sourceUrl)) return 'lead_not_ready';
  if (lead && (lead.accountId !== settings(db).accountId || lead.authorId === lead.accountId)) return 'lead_not_ready';
  if (draft.kind === 'manual_reply') {
    if (!draft.sourceUrl) return 'needs_context';
    if (requireApproval && (!reviewed(db, draft, null) || draft.approvedVersion !== draft.version)) return 'editorial_review';
    return settings(db).pauseReason ? 'paused' : 'manual_only';
  }
  if (requireApproval && ['original', 'trend_reply'].includes(draft.kind) && !reviewed(db, draft, lead)) return 'editorial_review';
  if (requireApproval && draft.approvedVersion !== draft.version) return 'editorial_review';
  if (publication?.version === draft.version) {
    if (publication.state === 'confirmed_absent') return 'editorial_review';
    if (publication.retryAt > at) return 'retry_later';
  }
  if (draft.kind === 'bio') return 'profile_copy';
  const { accountId, pauseReason } = settings(db);
  if (pauseReason) return 'paused';
  if (!accountId) return 'connection_pending';
  if (!['original', 'trend_reply'].includes(draft.kind)) return 'format_pending';
  if (draft.scheduledAt && draft.scheduledAt > at) return 'scheduled';
  return 'ready_to_publish';
}

// A past PASS is history; only a current approval that is still eligible permits sending.
function sendableReview(review, sendable) {
  return review && { ...review, sendable: review.verdict === 'PASS' && sendable };
}

export function viewDraft(db, id, at) {
  const draft = getDraft(db, id);
  const publication = lastPublication(db, id);
  const state = publicationEligibility(db, draft, at);
  return {
    ...draft, credits: draftCredits(db, id), manualCard: handoffState(db, draft),
    ...(['trend_reply', 'manual_reply', 'original'].includes(draft.kind) ? { aiReview: sendableReview(replyReview(db, id, draft.version),
      draft.approvedVersion === draft.version && ['ready_to_publish', 'scheduled'].includes(state)) } : {}), status: state === 'connection_pending' ? 'account_not_bound' : state,
    publishedUrl: publication?.url ?? null,
    publication: publication ? {
      id: publication.id, state: publication.state, accountId: publication.accountId,
      postId: publication.postId, publishedAt: publication.publishedAt, claimedAt: publication.claimedAt,
      errorCode: publication.errorCode, retryAt: publication.retryAt, verification: publication.verification,
    } : null,
  };
}

function saveVersion(db, draftId, version, edition, actor, reason, at) {
  db.prepare('INSERT INTO draft_versions VALUES (?,?,?,?,?,?)')
    .run(draftId, version, JSON.stringify(edition), actor, reason, at);
}

export function createDraft(db, args, actor, at, origin) {
  const kind = args.kind;
  requireValue(['original', 'trend_reply', 'manual_reply', 'bio', 'article', 'thread'].includes(kind), 'invalid_input', 'Unsupported draft kind');
  requireValue(kind === 'trend_reply' || (args.accountId == null && args.parentPostId == null), 'invalid_input',
    'Only a trend reply can reference a parent post');
  const accountId = kind === 'trend_reply' ? digitalId(args.accountId, 'accountId') : null;
  const parentPostId = kind === 'trend_reply' ? digitalId(args.parentPostId, 'parentPostId') : null;
  const edition = { ...editFields(args, null, at), ...(origin ? { origin } : {}) };
  checkCopy(db, publicCopy(edition));
  if (parentPostId) getLead(db, accountId, parentPostId);
  const id = randomUUID();
  db.prepare('INSERT INTO drafts VALUES (?,?,?,?,1,NULL,?)').run(id, kind, accountId, parentPostId, at);
  saveVersion(db, id, 1, edition, actor, 'Created draft', at);
  audit(db, 'create_draft', actor, at, 'Created draft', id, 1);
  return viewDraft(db, id, at);
}

export function expectedDraft(db, args) {
  const draft = getDraft(db, args.draftId);
  const expectedVersion = count(args.expectedVersion, 'expectedVersion');
  requireValue(expectedVersion === draft.version, 'version_conflict', 'Draft version has changed');
  return draft;
}

export function editDraft(db, args, actor, at, correction = false, origin, reviewedImage, reviewedParent) {
  const draft = expectedDraft(db, args);
  requireValue(['kind', 'accountId', 'parentPostId'].every(field => !Object.hasOwn(args, field)),
    'immutable_draft_origin', 'Draft kind and parent are fixed');
  const state = lastPublication(db, draft.id)?.state;
  requireValue(state !== 'published' && state !== 'reconcile_pending', 'publication_locked');
  const reason = text(args.reason, 'reason');
  const edition = { ...editFields(args, draft, at), ...(origin ? { origin } : {}) };
  checkCopy(db, publicCopy(edition));
  requireValue(correction || !draft.sensitive || edition.sensitive, 'sensitive_review');
  const version = draft.version + 1;
  if (reviewedParent) edition.reviewedParent = reviewedParent;
  if (reviewedImage) {
    requireValue(draft.actor === actor && !draft.approvedVersion && draft.imageBrief && !draft.image, 'stale_image');
    edition.image = saveImage(db, draft.id, version, reviewedImage);
  } else if (draft.image && !Object.hasOwn(args, 'imageBrief')) {
    edition.image = saveImage(db, draft.id, version, readImage(db, draft));
  }
  saveVersion(db, draft.id, version, edition, actor, reason, at);
  db.prepare('UPDATE drafts SET currentVersion = ?, approvedVersion = NULL, updatedAt = ? WHERE id = ?')
    .run(version, at, draft.id);
  audit(db, correction ? 'correct_draft' : 'update_draft', actor, at, reason, draft.id, version);
  return viewDraft(db, draft.id, at);
}

export const APPROVABLE = Object.freeze(['manual_only', 'ready_to_publish', 'scheduled', 'format_pending', 'profile_copy', 'connection_pending', 'paused']);

function reviewed(db, draft, lead) {
  return isReviewer(draft.actor) && replyReview(db, draft.id, draft.version)?.verdict === 'PASS'
    && (!lead || draft.reviewedParent === parentDigest(lead));
}

export function approveDraft(db, args, actor, at) {
  const draft = expectedDraft(db, args);
  const reason = text(args.reason, 'reason');
  const state = publicationEligibility(db, draft, at, { requireApproval: false });
  requireValue(APPROVABLE.includes(state),
    state, 'Draft is ineligible for approval');
  if (['original', 'trend_reply', 'manual_reply'].includes(draft.kind)) {
    const lead = draft.parentPostId && getLead(db, draft.accountId, draft.parentPostId);
    requireValue(reviewed(db, draft, lead) && (draft.kind === 'original' || actor === draft.actor), 'independent_review_required');
  }
  if (draft.image) readImage(db, draft);
  db.prepare('UPDATE drafts SET approvedVersion = ?, updatedAt = ? WHERE id = ?').run(draft.version, at, draft.id);
  audit(db, 'approve_draft', actor, at, reason, draft.id, draft.version);
  return viewDraft(db, draft.id, at);
}

export function draftHistory(db, args) {
  const { id, kind, accountId, parentPostId } = getDraft(db, args.draftId);
  const versions = db.prepare(`
    SELECT version, edition, actor, reason, createdAt FROM draft_versions WHERE draftId = ? ORDER BY version DESC
  `).all(id).map(({ edition, ...fields }) => {
    const { platformAttested: _legacy, ...copy } = JSON.parse(edition);
    return { ...fields, ...copy };
  });
  return { id, kind, accountId, parentPostId, versions };
}
