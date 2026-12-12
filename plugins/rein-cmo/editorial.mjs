import { draftCredits } from './attribution.mjs';
import { randomUUID } from 'node:crypto';
import { getLead } from './leads.mjs';
import { audit, count, digitalId, HOUR, httpsUrl, requireValue, text, timestamp } from './state.mjs';

export function settings(db) {
  return db.prepare('SELECT accountId, pauseReason FROM settings WHERE singleton = 1').get();
}

export function setAccount(db, args, actor, at) {
  const accountId = digitalId(args.accountId, 'accountId');
  const reason = text(args.reason, 'reason');
  if (settings(db).accountId !== accountId) {
    const pending = db.prepare("SELECT 1 FROM publications WHERE state = 'reconcile_pending' LIMIT 1").get();
    requireValue(!pending, 'publication_pending');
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

export function setSource(db, args, actor, at, revoked) {
  const sourceUrl = httpsUrl(args.sourceUrl, 'sourceUrl');
  const reason = text(args.reason, 'reason');
  const expiresAt = !revoked && args.expiresAt != null ? timestamp(args.expiresAt, 'expiresAt') : null;
  requireValue(!expiresAt || expiresAt > at, 'source_expired');
  const title = revoked || args.title == null ? null : text(args.title, 'title', 250);
  const summary = revoked || args.summary == null ? null : text(args.summary, 'summary', 3000);
  db.prepare(`
    INSERT INTO sources (sourceUrl, expiresAt, revoked, title, summary) VALUES (?,?,?,?,?)
    ON CONFLICT (sourceUrl) DO UPDATE SET expiresAt = excluded.expiresAt, revoked = excluded.revoked,
      title = COALESCE(excluded.title, sources.title), summary = COALESCE(excluded.summary, sources.summary)
  `).run(sourceUrl, expiresAt, revoked ? 1 : 0, title, summary);
  audit(db, revoked ? 'revoke_source' : 'approve_source', actor, at, reason, sourceUrl);
  return { ...db.prepare('SELECT * FROM sources WHERE sourceUrl = ?').get(sourceUrl), revoked };
}

export function authorizedSources(db, at) {
  return db.prepare(`
    SELECT * FROM sources WHERE revoked = 0 AND (expiresAt IS NULL OR expiresAt > ?)
    ORDER BY rowid DESC LIMIT 100
  `).all(at).map(({ sourceUrl, expiresAt, title = null, summary = null }) => ({ sourceUrl, expiresAt, title, summary }));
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
  return {
    body: text(args.body ?? previous?.body, 'body', 4000),
    sourceUrl: httpsUrl(args.sourceUrl ?? previous?.sourceUrl, 'sourceUrl'),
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
  const { edition, currentVersion, ...fields } = row;
  const copy = JSON.parse(edition);
  const platformAttested = copy.platformAttested === true;
  const platformConfirmed = Boolean(db.prepare(`SELECT 1 FROM audit
    WHERE action = 'confirm_x_platform' AND target = ? AND version = ? LIMIT 1`).get(draftId, currentVersion));
  return { ...fields, ...copy, platformAttested, platformConfirmed,
    ownerConfirmationRequired: !platformAttested && !platformConfirmed };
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
  const source = db.prepare('SELECT * FROM sources WHERE sourceUrl = ?').get(draft.sourceUrl);
  if (!source || source.revoked || (source.expiresAt && source.expiresAt <= at)) return 'source_invalid';
  if (lead && (lead.status !== 'ready' || lead.projectUrl !== draft.sourceUrl)) return 'lead_not_ready';
  if (draft.ownerConfirmationRequired) return 'platform_confirmation_required';
  if (requireApproval && draft.approvedVersion !== draft.version) return 'editorial_review';
  if (publication?.version === draft.version) {
    if (publication.state === 'confirmed_absent') return 'editorial_review';
    if (publication.retryAt > at) return 'retry_later';
  }
  const { accountId, pauseReason } = settings(db);
  if (pauseReason) return 'paused';
  if (!accountId) return 'connection_pending';
  if (draft.kind === 'trend_reply') return 'manual_publish';
  if (draft.scheduledAt && draft.scheduledAt > at) return 'scheduled';
  return 'ready_to_publish';
}

export function viewDraft(db, id, at) {
  const draft = getDraft(db, id);
  const publication = lastPublication(db, id);
  const state = publicationEligibility(db, draft, at);
  return {
    ...draft, credits: draftCredits(db, id), status: state === 'connection_pending' ? 'account_not_bound' : state,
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

export function createDraft(db, args, actor, at, platformAttested = false, origin) {
  const kind = args.kind;
  requireValue(kind === 'original' || kind === 'trend_reply', 'invalid_input', 'Unsupported draft kind');
  requireValue(kind !== 'original' || (args.accountId == null && args.parentPostId == null), 'invalid_input',
    'An original draft cannot reference a parent post');
  const accountId = kind === 'trend_reply' ? digitalId(args.accountId, 'accountId') : null;
  const parentPostId = kind === 'trend_reply' ? digitalId(args.parentPostId, 'parentPostId') : null;
  const edition = { ...editFields(args, null, at), platformAttested, ...(origin ? { origin } : {}) };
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

export function editDraft(db, args, actor, at, correction = false, origin) {
  const draft = expectedDraft(db, args);
  requireValue(['kind', 'accountId', 'parentPostId'].every(field => !Object.hasOwn(args, field)),
    'immutable_draft_origin', 'Draft kind and parent are fixed');
  const state = lastPublication(db, draft.id)?.state;
  requireValue(state !== 'published' && state !== 'reconcile_pending', 'publication_locked');
  const reason = text(args.reason, 'reason');
  const edition = { ...editFields(args, draft, at), platformAttested: draft.platformAttested, ...(origin ? { origin } : {}) };
  requireValue(correction || !draft.sensitive || edition.sensitive, 'sensitive_review');
  const version = draft.version + 1;
  saveVersion(db, draft.id, version, edition, actor, reason, at);
  db.prepare('UPDATE drafts SET currentVersion = ?, approvedVersion = NULL, updatedAt = ? WHERE id = ?')
    .run(version, at, draft.id);
  audit(db, correction ? 'correct_draft' : 'update_draft', actor, at, reason, draft.id, version);
  return viewDraft(db, draft.id, at);
}

export function confirmPlatform(db, args, actor, at) {
  requireValue(args.platform === 'x', 'invalid_platform');
  const draft = expectedDraft(db, args);
  const state = lastPublication(db, draft.id)?.state;
  requireValue(state !== 'published' && state !== 'reconcile_pending', 'publication_locked');
  if (!draft.platformConfirmed) {
    audit(db, 'confirm_x_platform', actor, at, 'Owner selected X for this edition', draft.id, draft.version);
  }
  return viewDraft(db, draft.id, at);
}

export function approveDraft(db, args, actor, at) {
  const draft = expectedDraft(db, args);
  const reason = text(args.reason, 'reason');
  const state = publicationEligibility(db, draft, at, { requireApproval: false });
  requireValue(['ready_to_publish', 'scheduled', 'manual_publish', 'connection_pending', 'paused'].includes(state),
    state, 'Draft is ineligible for approval');
  db.prepare('UPDATE drafts SET approvedVersion = ?, updatedAt = ? WHERE id = ?').run(draft.version, at, draft.id);
  audit(db, 'approve_draft', actor, at, reason, draft.id, draft.version);
  return viewDraft(db, draft.id, at);
}

export function draftHistory(db, args) {
  const { id, kind, accountId, parentPostId } = getDraft(db, args.draftId);
  const versions = db.prepare(`
    SELECT version, edition, actor, reason, createdAt FROM draft_versions WHERE draftId = ? ORDER BY version DESC
  `).all(id).map(({ edition, ...fields }) => ({ ...fields, ...JSON.parse(edition) }));
  return { id, kind, accountId, parentPostId, versions };
}
