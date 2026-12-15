import { claimSupplement, guardInputWrite, inputForRun, openInputQuestions, requestInput, supplementCandidate } from './editorial-input.mjs';
import { draftCredits, routeUsage } from './attribution.mjs';
import { assignmentAuthors, markCorrectionUnconfirmed, requestXDraftRevision, savedCount, xDraftRequest } from './x-draft-request.mjs';
import { readThreadReturn } from './thread-returns.mjs';
import { APPROVABLE, approveDraft, createDraft, expectedDraft, publicationEligibility, draftHistory, editDraft, getDraft, setAccount, setPause, settings, viewDraft } from './editorial.mjs';
import { findLead, importPosts, reviewLead, viewLead } from './leads.mjs';
import { checkPublication, getPublication, reconcilePublication, recordManualReceipt } from './publication.mjs';
import { dueMetrics, findRun, finishRun, recordMetric, recoverRuns, reportingStatus, startRun, weeklyReview } from './reporting.mjs';
import { requireValue, text, transaction, withStore } from './state.mjs';
import { recordReplyReview, replyReview } from './reply-review.mjs';

export { createPublicationCoordinator } from './publication.mjs';

function status(db, at, args = {}) {
  if (!db) return {
    connection: 'account_not_bound', sessionCheck: 'not_performed', lastScanAt: null, accountId: null, paused: false, pauseReason: null,
    drafts: [], leads: [], scans: [], runs: [], routeUsage: [], metrics: [], dueMetrics: [], weekly: [], audit: [],
    lastSuccessAt: null,
  };
  const { accountId, pauseReason } = settings(db);
  const leads = args.section === 'leads' && args.accountId && args.postId
    ? [findLead(db, args.accountId, args.postId)].filter(Boolean)
    : db.prepare('SELECT * FROM leads ORDER BY importedAt DESC, rowid DESC LIMIT 100').all().map(viewLead);
  return {
    connection: accountId ? 'attended_access' : 'account_not_bound',
    sessionCheck: 'not_performed',
    lastScanAt: db.prepare('SELECT MAX(importedAt) AS at FROM scans WHERE accountId = ?').get(accountId).at,
    accountId, paused: Boolean(pauseReason), pauseReason,
    drafts: db.prepare('SELECT id FROM drafts ORDER BY updatedAt DESC, rowid DESC LIMIT 100').all()
      .map(({ id }) => viewDraft(db, id, at)),
    leads,
    scans: db.prepare('SELECT accountId, source, cursor, importedAt FROM scans ORDER BY importedAt DESC, rowid DESC LIMIT 100').all(),
    ...reportingStatus(db), routeUsage: routeUsage(db),
    dueMetrics: dueMetrics(db, at),
    audit: db.prepare('SELECT * FROM audit ORDER BY sequence DESC LIMIT 100').all(),
  };
}

export function readStatus(dbPath, { now = () => new Date() } = {}) {
  return withStore(dbPath, true, db => db
    ? transaction(db, false, () => status(db, now().toISOString()))
    : status(null));
}

const cmo = ['cmo'];
const supervisor = ['supervisor'];
const editorial = ['cmo', 'supervisor'];
const reads = {
  supplement_candidate: { roles: [], fn: supplementCandidate },
  input_questions: { roles: [], fn: (db, args) => openInputQuestions(db, args) },
  delegation_state: { roles: cmo, fn: (db, args) => ({
    paused: Boolean(db && settings(db).pauseReason), run: findRun(db, args.runId),
  }) },
  delegation_result: { roles: [], fn: (db, args, _id, at) => {
    let run = findRun(db, args.runId);
    if (!run) return { run: null, drafts: [] };
    const input = inputForRun(db, args.runId);
    const request = xDraftRequest(db, input?.rootRunId ?? args.runId);
    const correctionRunId = request?.correctionRunId;
    if (correctionRunId && request.runId === args.runId) {
      const correction = findRun(db, correctionRunId);
      // A claim can precede worker admission. Never treat the first failure as
      // the final answer while its authorized correction is still pending.
      run = correction ?? { ...run, outcome: request.launchUnconfirmed ? 'failed' : 'running',
        errorCode: request.launchUnconfirmed ? 'correction_unconfirmed' : null };
    }
    if (input?.supplementRunId && args.runId === input.rootRunId) {
      const unconfirmed = input.launchUnconfirmed || Date.parse(at) - Date.parse(input.claimedAt) > 2 * 60 * 60 * 1000;
      run = findRun(db, input.supplementRunId) ?? { ...run, outcome: unconfirmed ? 'failed' : 'running',
        errorCode: unconfirmed ? 'supplement_unconfirmed' : null };
    }
    const authors = assignmentAuthors(request ?? { runId: args.runId }, input);
    const rows = db.prepare(`
      SELECT d.id, d.kind, MAX(v.version) AS version, d.currentVersion, v.edition
      FROM draft_versions v JOIN drafts d ON d.id = v.draftId
      WHERE v.actor IN (?, ?, ?) AND (? = 0 OR EXISTS (
        SELECT 1 FROM draft_versions first WHERE first.draftId = d.id AND first.version = 1
          AND first.actor IN (?, ?, ?)
      )) GROUP BY d.id ORDER BY d.rowid
    `).all(...authors, request ? 1 : 0, ...authors);
    const drafts = rows.map(({ id, kind, version, currentVersion, edition }) => {
      const { body, title, posts, notes, alternatives, imageBrief, image, sourceUrl } = JSON.parse(edition);
      return { id, kind, version, currentVersion, body, title, posts, notes, alternatives, imageBrief, ...(image ? { image, sourceUrl } : {}), credits: draftCredits(db, id),
        ...(kind === 'trend_reply' ? { aiReview: version === currentVersion
          ? viewDraft(db, id, at).aiReview : replyReview(db, id, version) } : {}),
        platform: getDraft(db, id).platform };
    });
    return { run, correctionRunId, input, threadReturn: readThreadReturn(db, args.runId), drafts };
  } },
  status: { roles: editorial, fn: (db, args, id, at) => status(db, at, args) },
  get_draft: { roles: editorial, fn: (db, args, id, at) => {
    requireValue(db, 'draft_not_found');
    return viewDraft(db, args.draftId, at);
  } },
  get_publication: { roles: [], fn: getPublication },
  draft_history: { roles: editorial, fn: (db, args) => { requireValue(db, 'draft_not_found'); return draftHistory(db, args); } },
  due_metrics: { roles: cmo, fn: (db, args, id, at) => db ? dueMetrics(db, at) : [] },
};

function createAssignedDraft(db, args, actor, at, principal) {
  const runId = principal?.role === 'cmo' && actor.startsWith('cmo-run:') ? actor.slice('cmo-run:'.length) : undefined;
  const input = runId && inputForRun(db, runId);
  const request = runId && xDraftRequest(db, input?.rootRunId ?? runId);
  // Serialized with the insert. Repeated tool calls cannot duplicate a saved item.
  if (request?.draftId) {
    requireValue(!request.draftCount || savedCount(db, request, input) < request.draftCount,
      'draft_already_saved', 'All requested drafts are already saved.');
  }
  const draft = createDraft(db, args, actor, at, principal?.role === 'cmo' ? principal.origin : undefined);
  if (request?.draftId) {
    // Compare validated, versioned copy. A duplicate rolls back the entire write.
    const duplicate = db.prepare(`SELECT 1 FROM draft_versions v JOIN drafts d ON d.id = v.draftId
      WHERE v.actor IN (?, ?, ?) AND d.id <> ? AND d.kind = ? AND d.parentPostId IS ?
        AND json_extract(v.edition, '$.body') = ? AND json_extract(v.edition, '$.title') IS ?
        AND json_extract(v.edition, '$.posts') IS ?`)
      .get(...assignmentAuthors(request, input), draft.id, draft.kind, draft.parentPostId, draft.body,
        draft.title ?? null, draft.posts ? JSON.stringify(draft.posts) : null);
    requireValue(!duplicate, 'draft_already_saved', 'This copy was already saved for the assignment.');
  }
  if (request && !request.draftId) db.prepare('UPDATE x_draft_requests SET draftId = ? WHERE runId = ?').run(draft.id, request.runId);
  return draft;
}

// The host runs the model review outside the transaction and passes its verdict here
// on the worker's actor, so the model never holds approval authority itself.
function recordReviewedReply(db, args, id, at, actor) {
  requireValue(id.startsWith('cmo-run:') && actor.replyReview, 'forbidden');
  const draft = expectedDraft(db, args);
  requireValue(draft.kind === 'trend_reply' && draft.approvedVersion == null, 'invalid_input', 'Only an unapproved trend reply takes an AI review');
  let review = actor.replyReview;
  const state = publicationEligibility(db, draft, at, { requireApproval: false });
  if (review.verdict === 'PASS' && !APPROVABLE.includes(state)) review = { ...review, verdict: 'REJECT', reasons: [`not approvable: ${state}`] };
  const { actor: reviewer, reason } = recordReplyReview(db, draft, review, at);
  if (review.verdict === 'PASS') return approveDraft(db, { draftId: draft.id, expectedVersion: draft.version, reason }, reviewer, at);
  return viewDraft(db, draft.id, at);
}

const writes = {
  needs_input: { roles: cmo, requiresActive: true, fn: requestInput },
  supplement_unconfirmed: { roles: [], fn: (db, args) => db.prepare(
    'UPDATE editorial_inputs SET launchUnconfirmed=1 WHERE supplementRunId=?'
  ).run(args.runId) },
  claim_supplement: { roles: [], requiresActive: true, fn: claimSupplement },
  set_account:      { roles: [], fn: setAccount },
  import_posts:     { roles: [], fn: (db, args, id, at) => importPosts(db, args, id, at) },
  record_search:    { roles: [], fn: (db, args, id, at) => importPosts(db, args, id, at, { freshSearch: true }) },
  review_lead:      { roles: cmo, requiresActive: true, fn: reviewLead },
  create_draft:     { roles: cmo, requiresActive: true, fn: createAssignedDraft },
  request_x_draft_revision: { roles: [], fn: requestXDraftRevision },
  correction_unconfirmed: { roles: [], fn: markCorrectionUnconfirmed },
  attach_reviewed_image: { roles: cmo, requiresActive: true, fn: (db, args, id, at, actor) => {
    requireValue(id.startsWith('cmo-run:') && actor.reviewedImage, 'forbidden');
    return editDraft(db, { draftId: args.draftId, expectedVersion: args.expectedVersion, reason: 'Attach reviewed image' },
      id, at, false, actor.origin, actor.reviewedImage);
  } },
  record_reply_review: { roles: cmo, requiresActive: true, fn: recordReviewedReply },
  update_draft:     { roles: cmo, requiresActive: true, fn: (db, args, id, at, actor) => editDraft(db, args, id, at, false, actor.origin) },
  correct_draft:    { roles: supervisor, fn: (db, args, id, at) => editDraft(db, args, id, at, true) },
  approve_draft:    { roles: [], fn: approveDraft },
  pause:            { roles: supervisor, fn: (db, args, id, at) => setPause(db, args, id, at, true) },
  resume:           { roles: [], fn: (db, args, id, at) => setPause(db, args, id, at, false) },
  publish_due:      { roles: [], fn: checkPublication },
  record_manual_receipt: { roles: [], fn: recordManualReceipt },
  reconcile_publication: { roles: [], fn: reconcilePublication },
  start_run:        { roles: cmo, requiresActive: true, fn: startRun },
  finish_run:       { roles: cmo, fn: (db, args, id, at, actor) => finishRun(db, args, id, at, actor.role === 'operator') },
  recover_runs:     { roles: [], fn: recoverRuns },
  record_metric:    { roles: [], fn: recordMetric },
  weekly_review:    { roles: cmo, requiresActive: true, fn: weeklyReview },
};

export function runAction(dbPath, action, args, actor, { now = () => new Date() } = {}) {
  const readOnly = Object.hasOwn(reads, action);
  const actions = readOnly ? reads : writes;
  requireValue(Object.hasOwn(actions, action), 'unknown_action');
  const { fn, roles, requiresActive } = actions[action];
  requireValue(actor?.role === 'operator' || roles.includes(actor?.role), 'forbidden');
  const id = text(actor.id, 'actor ID', 150);
  requireValue(args && typeof args === 'object' && !Array.isArray(args), 'invalid_input', 'args must be an object');
  const at = now().toISOString();
  return withStore(dbPath, readOnly, db => db
    ? transaction(db, !readOnly, () => {
      if (requiresActive) requireValue(!settings(db).pauseReason, 'cmo_paused', 'A supervisor paused CMO tasks');
      if (requiresActive && actor.role === 'cmo' && id.startsWith('cmo-run:')) {
        const worker = db.prepare('SELECT outcome FROM runs WHERE runId=?').get(id.slice('cmo-run:'.length));
        requireValue(!worker || worker.outcome === 'running', 'editorial_run_ended');
      }
      if (['create_draft','update_draft','review_lead','weekly_review'].includes(action)) {
        guardInputWrite(db, id, action, args);
      }
      return fn(db, args, id, at, actor);
    })
    : fn(null, args, id, at, actor));
}
