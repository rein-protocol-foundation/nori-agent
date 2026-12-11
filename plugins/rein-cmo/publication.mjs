import { randomUUID } from 'node:crypto';
import { expectedDraft, getDraft, lastPublication, publicationEligibility, setPause, settings } from './editorial.mjs';
import { audit, digitalId, httpsUrl, monday, requireValue, text, timestamp, transaction, withStore } from './state.mjs';

const WEEKLY_LIMIT = 3;
const ACCOUNT_ERRORS = new Set(['account_warning', 'account_mismatch', 'authentication_failed']);

function insertIntent(db, draft, accountId, at) {
  const id = randomUUID();
  db.prepare(`
    INSERT INTO publications (id, draftId, version, accountId, state, claimedAt, updatedAt)
    VALUES (?,?,?,?,'reconcile_pending',?,?)
  `).run(id, draft.id, draft.version, accountId, at, at);
  return { id, draftId: draft.id, version: draft.version, accountId, body: draft.body };
}

function verifyProof(proof, draft, accountId, at, { postId = null, since = draft.createdAt } = {}) {
  const id = digitalId(proof?.postId, 'postId');
  const authorId = digitalId(proof.authorId, 'authorId');
  const publishedAt = timestamp(proof.publishedAt, 'publishedAt');
  const parentPostId = proof.parentPostId == null ? null : digitalId(proof.parentPostId, 'parentPostId');
  requireValue(authorId === accountId, 'account_mismatch', 'Receipt author did not match the configured account');
  // X exports creation times at second precision; the local intent also records milliseconds.
  const earliest = Math.floor(Date.parse(since) / 1000) * 1000;
  requireValue((!postId || id === postId) && proof.body === draft.body
    && parentPostId === draft.parentPostId && Date.parse(publishedAt) >= earliest && publishedAt <= at,
  'receipt_mismatch', 'Receipt must match the account, post, parent and approved draft');
  const url = proof.url == null ? `https://x.com/i/web/status/${id}` : httpsUrl(proof.url, 'url');
  const parsed = new URL(url);
  requireValue(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(parsed.host)
    && new RegExp(`^/(?:[a-zA-Z0-9_]+|i/web)/status/${id}/?$`).test(parsed.pathname),
  'receipt_mismatch', 'The publication URL must identify the same post');
  return { postId: id, publishedAt, url };
}

function completeIntent(db, publication, proof, mode, actor, at, reason) {
  const draft = getDraft(db, publication.draftId);
  requireValue(publication.state === 'reconcile_pending' && publication.version === draft.version,
    'publication_not_pending');
  const verified = verifyProof(proof, draft, publication.accountId, at, {
    postId: publication.postId, since: mode === 'manual' ? draft.createdAt : publication.claimedAt,
  });
  const already = db.prepare('SELECT id FROM publications WHERE postId = ?').get(verified.postId);
  requireValue(!already || already.id === publication.id, 'receipt_already_linked');
  db.prepare(`
    UPDATE publications SET state = 'published', updatedAt = ?, postId = ?, publishedAt = ?, url = ?,
      errorCode = NULL, verification = ?
    WHERE id = ?
  `).run(at, verified.postId, verified.publishedAt, verified.url, mode, publication.id);
  audit(db, 'verify_publication', actor, at, reason, draft.id, draft.version);
  return { status: 'published', publicationId: publication.id, ...verified };
}

export function recordManualReceipt(db, args, actor, at) {
  const draft = expectedDraft(db, args);
  requireValue(draft.kind === 'trend_reply', 'wrong_publication_path');
  requireValue(draft.approvedVersion === draft.version, 'editorial_review');
  const existing = lastPublication(db, draft.id);
  if (existing?.state === 'published') {
    const verified = verifyProof(args.proof, draft, existing.accountId, at, { postId: existing.postId });
    return { status: 'published', publicationId: existing.id, ...verified };
  }
  const { accountId } = settings(db);
  requireValue(accountId, 'connection_pending');
  const reason = text(args.reason, 'reason');
  const intent = insertIntent(db, draft, accountId, at);
  return completeIntent(db, { ...intent, state: 'reconcile_pending' }, args.proof, 'manual', actor, at, reason);
}

export function getPublication(db, args) {
  const id = text(args.publicationId, 'publicationId', 120);
  const publication = db?.prepare('SELECT * FROM publications WHERE id = ?').get(id);
  requireValue(publication, 'publication_not_found');
  return publication;
}

export function reconcilePublication(db, args, actor, at) {
  const publication = getPublication(db, args);
  const { id } = publication;
  requireValue(publication.state === 'reconcile_pending', 'publication_not_pending');
  const reason = text(args.reason, 'reason');
  if (args.outcome === 'published') return completeIntent(db, publication, args.proof, 'reconciled', actor, at, reason);
  requireValue(args.outcome === 'confirmed_absent' && !publication.postId, 'invalid_reconciliation',
    'A reported post ID must be read back before reconciliation');
  db.prepare("UPDATE publications SET state = 'confirmed_absent', updatedAt = ? WHERE id = ?").run(at, id);
  db.prepare('UPDATE drafts SET approvedVersion = NULL, updatedAt = ? WHERE id = ?').run(at, publication.draftId);
  audit(db, 'reconcile_absence', actor, at, reason, publication.draftId, publication.version);
  return { status: 'confirmed_absent', publicationId: id };
}

function claim(db, args, actor, at, identifiedAccount) {
  const draft = expectedDraft(db, args);
  requireValue(draft.kind === 'original', 'wrong_publication_path');
  const { accountId } = settings(db);
  if (args.expectedAccountId != null) {
    requireValue(digitalId(args.expectedAccountId, 'expectedAccountId') === accountId, 'account_changed');
  }
  const state = publicationEligibility(db, draft, at);
  if (state !== 'ready_to_publish' || !identifiedAccount) {
    return { status: state === 'ready_to_publish' ? 'connection_pending' : state };
  }
  if (identifiedAccount !== accountId) {
    setPause(db, { reason: 'Publication identity did not match the configured account' }, actor, at, true);
    return { status: 'paused', errorCode: 'account_mismatch' };
  }
  const week = monday(at);
  const counted = db.prepare(`
    SELECT p.state, p.publishedAt FROM publications p
    JOIN drafts d ON d.id = p.draftId
    WHERE d.kind = 'original' AND (
      p.state = 'reconcile_pending' OR (p.state = 'published' AND p.publishedAt >= ?)
    )
  `).all(new Date(Date.parse(at) - 8 * 24 * 3_600_000).toISOString());
  if (counted.filter(row => row.state === 'reconcile_pending' || monday(row.publishedAt) === week).length >= WEEKLY_LIMIT) {
    return { status: 'frequency_limited' };
  }
  const intent = insertIntent(db, draft, accountId, at);
  audit(db, 'claim_publication', actor, at, 'Recorded send intent', draft.id, draft.version);
  return { status: 'reconcile_pending', intent };
}

export function checkPublication(db, args, actor, at) {
  return claim(db, args, actor, at, null);
}

function errorCode(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : 'transport_uncertain';
}

function recordTransportResult(db, intent, result, actor, at) {
  const publication = db.prepare('SELECT * FROM publications WHERE id = ?').get(intent.id);
  const pending = { status: publication.state, publicationId: intent.id };
  if (publication.state !== 'reconcile_pending') return pending;
  const code = errorCode(result?.errorCode);
  if (ACCOUNT_ERRORS.has(code)) setPause(db, { reason: code }, actor, at, true);
  if (result?.status === 'rejected') {
    if (result.retryAt != null && !ACCOUNT_ERRORS.has(code)) {
      const retryAt = timestamp(result.retryAt, 'retryAt');
      requireValue(retryAt > at, 'invalid_retry_time');
      db.prepare(`
        UPDATE publications SET state = 'rejected', updatedAt = ?, errorCode = ?, retryAt = ? WHERE id = ?
      `).run(at, code, retryAt, intent.id);
      return { status: 'retry_later', publicationId: intent.id, errorCode: code, retryAt };
    }
    db.prepare(`
      UPDATE publications SET state = 'confirmed_absent', updatedAt = ?, errorCode = ? WHERE id = ?
    `).run(at, code, intent.id);
    db.prepare('UPDATE drafts SET approvedVersion = NULL, updatedAt = ? WHERE id = ?').run(at, intent.draftId);
    return { status: 'editorial_review', publicationId: intent.id, errorCode: code };
  }
  const postId = result?.status === 'accepted' ? digitalId(result.postId, 'postId') : null;
  if (postId) {
    const already = db.prepare('SELECT id FROM publications WHERE postId = ?').get(postId);
    requireValue(!already || already.id === intent.id, 'receipt_already_linked');
    db.prepare('UPDATE publications SET postId = ?, updatedAt = ? WHERE id = ?').run(postId, at, intent.id);
    return { ...pending, postId };
  }
  db.prepare('UPDATE publications SET errorCode = ?, updatedAt = ? WHERE id = ?').run(code, at, intent.id);
  return { ...pending, errorCode: code };
}

// Host-side adapter contract. The MVP does not register a network transport.
export function createPublicationCoordinator(dbPath, transport, { now = () => new Date(), autoReadback = true } = {}) {
  const write = handler => withStore(dbPath, false, db => transaction(db, true, () => handler(db, now().toISOString())));
  return {
    async publish(args, actor) {
      requireValue(actor?.role === 'operator', 'forbidden');
      const identity = text(actor.id, 'actor ID', 150);
      const status = write((db, at) => checkPublication(db, args, identity, at));
      if (status.status !== 'connection_pending') return status;
      let accountId;
      try {
        accountId = digitalId(await transport.identify(), 'accountId');
      } catch (error) {
        const code = errorCode(error?.code);
        if (ACCOUNT_ERRORS.has(code)) write((db, at) => setPause(db, { reason: code }, identity, at, true));
        return { status: 'connection_pending', errorCode: code };
      }
      const { intent, ...outcome } = write((db, at) => claim(db, args, identity, at, accountId));
      if (!intent) return outcome;
      let result;
      try {
        result = await transport.publishOriginal(intent);
      } catch (error) {
        result = { errorCode: error?.code };
      }
      let saved;
      try {
        saved = write((db, at) => recordTransportResult(db, intent, result, identity, at));
      } catch (error) {
        if (!error.code || error.code.startsWith('ERR_SQLITE')) throw error;
        saved = write((db, at) => recordTransportResult(db, intent, { errorCode: error.code }, identity, at));
      }
      if (!saved.postId || !autoReadback) return saved;
      return this.readback(saved.publicationId, actor);
    },

    async readback(publicationId, actor) {
      requireValue(actor?.role === 'operator', 'forbidden');
      const identity = text(actor.id, 'actor ID', 150);
      const prior = withStore(dbPath, true, db => db?.prepare('SELECT * FROM publications WHERE id = ?').get(publicationId));
      requireValue(prior?.postId && prior.state === 'reconcile_pending', 'publication_not_pending');
      try {
        const proof = await transport.readPost(prior.postId);
        return write((db, at) => {
          const current = db.prepare('SELECT * FROM publications WHERE id = ?').get(publicationId);
          if (current.state === 'published') {
            return { status: 'published', publicationId, postId: current.postId,
              url: current.url, publishedAt: current.publishedAt };
          }
          return completeIntent(db, current, proof, 'readback', identity, at, 'Verified adapter readback');
        });
      } catch (error) {
        if (error?.code?.startsWith?.('ERR_SQLITE')) throw error;
        const code = errorCode(error?.code);
        return write((db, at) => {
          const current = db.prepare('SELECT * FROM publications WHERE id = ?').get(publicationId);
          if (current.state === 'published') {
            return { status: 'published', publicationId, postId: current.postId,
              url: current.url, publishedAt: current.publishedAt };
          }
          if (ACCOUNT_ERRORS.has(code)) setPause(db, { reason: code }, identity, at, true);
          db.prepare('UPDATE publications SET errorCode = ?, updatedAt = ? WHERE id = ?').run(code, at, publicationId);
          return { status: 'reconcile_pending', publicationId, postId: prior.postId, errorCode: code };
        });
      }
    },
  };
}
