import { saveStandards, standards, standardsReceipt } from './marketing-standards.mjs';
import { saveWeeklyUpdate } from './weekly-updates.mjs';
import { discoveryDraft } from './reply-discovery.mjs';
import { claimSupplement, guardInputWrite, inputForRun, openInputQuestions, requestInput, supplementCandidate } from './editorial-input.mjs';
import { draftCredits, routeUsage } from './attribution.mjs';
import { assignmentAuthors, assignmentDrafts, markCorrectionUnconfirmed, requestXDraftRevision, xDraftRequest } from './x-draft-request.mjs';
import { readThreadReturn } from './thread-returns.mjs';
import { APPROVABLE, approveDraft, queueHandoff, createDraft, expectedDraft, publicationEligibility, draftHistory, editDraft, setAccount, setPause, settings, viewDraft } from './editorial.mjs';
import { findLead, importPosts, reviewLead, viewLead } from './leads.mjs';
import { checkPublication, getPublication, reconcilePublication } from './publication.mjs';
import { dueMetrics, findRun, finishRun, recordMetric, recoverRuns, reportingStatus, startRun, weeklyReview } from './reporting.mjs';
import { audit, requireValue, text, transaction, withStore } from './state.mjs';
import { parentDigest, replyReview, recordReplyReview, isReviewer, reviewerId } from './reply-review.mjs';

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
    connection: accountId ? 'account_bound' : 'account_not_bound',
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
  marketing_standards: { roles: cmo, fn: standards },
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
    const rows = assignmentDrafts(db, request, input, args.runId);
    const drafts = rows.map(({ draftId: id, version }) => {
      // Return the independent rewrite only when it directly follows this assignment's save.
      const current = viewDraft(db, id, at);
      const { kind, version: currentVersion } = current;
      const revisedAfterReview = version > 1 && replyReview(db, id, version - 1)?.verdict === 'REJECT';
      const savedVersion = version;
      if (currentVersion === version + 1 && isReviewer(current.actor)) version = currentVersion;
      const { body, title, posts, topicReason, notes, alternatives, imageBrief, image, sourceUrl } =
        version === currentVersion ? current : JSON.parse(db.prepare(
          'SELECT edition FROM draft_versions WHERE draftId=? AND version=?').get(id, version).edition);
      // A review rewrite preserves the image brief. Look up only the worker
      // edition it reviewed, never a failure from an earlier illustration.
      const imageFailure = imageBrief && !image && db.prepare(
        "SELECT reason FROM audit WHERE action='image_failed' AND target=? AND version=? ORDER BY sequence DESC LIMIT 1"
      ).get(id, savedVersion)?.reason;
      return { id, kind, version, currentVersion, body, title, posts, topicReason, notes, alternatives, imageBrief, sourceUrl, ...(image ? { image } : {}), ...(imageFailure ? { imageFailure } : {}), credits: draftCredits(db, id),
        ...(version === currentVersion ? { ...(revisedAfterReview ? { revisedAfterReview } : {}),
          ...(current.sensitive ? { sensitive: true } : {}), aiReview: current.aiReview, manualCard: current.manualCard, approvedVersion: current.approvedVersion,
          scheduledAt: current.scheduledAt, status: current.status, publishedUrl: current.publishedUrl,
          ...(current.publication?.verification ? { publication: { verification: current.publication.verification } } : {}) } : {}),
        platform: current.platform };
    });
    return { run, standardsUpdate: standardsReceipt(db, args.runId), correctionRunId, input, expectedDrafts: request?.draftCount, ...(request?.partnerPair && { partnerPair: true }), threadReturn: readThreadReturn(db, args.runId), drafts };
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

function saveAssignedDraft(db, args, actor, at, principal, updating = false) {
  const runId = principal?.role === 'cmo' && actor.startsWith('cmo-run:') ? actor.slice('cmo-run:'.length) : undefined;
  const input = runId && inputForRun(db, runId);
  const request = runId && xDraftRequest(db, input?.rootRunId ?? runId);
  let origin = principal?.role === 'cmo' ? principal.origin : undefined;
  // Scheduled discovery has no member assignment. Count distinct drafts inside
  // this write transaction, including when the reviewer has already rewritten one.
  const scheduled = origin?.runId && findRun(db, origin.runId)?.job;
  if (scheduled === 'originals' || scheduled === 'discovery') {
    if (scheduled === 'originals' && !updating) requireValue(args.kind === 'original', 'original_only');
    const saved = db.prepare(`SELECT draftId FROM draft_versions
      WHERE version = 1 AND json_extract(edition, '$.origin.runId') = ? LIMIT 1`).get(origin.runId);
    requireValue(updating ? saved?.draftId === args.draftId : !saved,
      'draft_already_saved', 'Only revise the draft created by this scheduled run.');
    const current = updating ? expectedDraft(db, args) : undefined;
    if (scheduled === 'discovery') {
      ({ args, origin } = discoveryDraft(db, args, principal, current, at));
    }
    if (current) {
      requireValue(current.kind === (scheduled === 'originals' ? 'original' : 'manual_reply') &&
        replyReview(db, current.id, current.version)?.verdict === 'REJECT' &&
        current.version === 1, 'revision_not_allowed');
    }
  }
  const save = () => updating ? editDraft(db, args, actor, at, false, origin) : createDraft(db, args, actor, at, origin);
  if (!request || (updating && (request.draftCount ?? 1) === 1)) return save();

  // Run inside the write transaction. Further edits to a counted ID use no extra slot.
  const saved = assignmentDrafts(db, request, input);
  const existing = updating && saved.some(row => row.draftId === args.draftId);
  requireValue(existing || !request.draftCount || saved.length < request.draftCount,
    'draft_already_saved', 'All requested drafts are already saved.');
  const draft = save();
  if (saved.length && !existing) {
    // Compare validated, versioned copy. A duplicate rolls back the entire write.
    const duplicate = db.prepare(`SELECT 1 FROM draft_versions v JOIN drafts d ON d.id = v.draftId
      WHERE v.actor IN (?, ?, ?) AND d.id <> ? AND d.kind = ? AND d.parentPostId IS ?
        AND json_extract(v.edition, '$.body') = ? AND json_extract(v.edition, '$.title') IS ?
        AND json_extract(v.edition, '$.posts') IS ?`)
      .get(...assignmentAuthors(request, input), draft.id, draft.kind, draft.parentPostId, draft.body,
        draft.title ?? null, draft.posts ? JSON.stringify(draft.posts) : null);
    requireValue(!duplicate, 'draft_already_saved', 'This copy was already saved for the assignment.');
  }
  if (!request.draftId) db.prepare('UPDATE x_draft_requests SET draftId = ? WHERE runId = ?').run(draft.id, request.runId);
  return draft;
}

// Only the host can supply a verdict. Model output never selects the actor or target.
function recordReviewedReply(db, args, id, at, actor) {
  requireValue(isReviewer(id) && actor.replyReview, 'forbidden');
  let draft = expectedDraft(db, args);
  requireValue(['trend_reply', 'manual_reply', 'original'].includes(draft.kind) && draft.approvedVersion == null, 'invalid_input');
  let review = actor.replyReview;
  const state = publicationEligibility(db, draft, at, { requireApproval: false });
  // Pasted parent text can be reviewed, but cannot authorize a posting card.
  const preview = draft.kind === 'manual_reply' && state === 'needs_context';
  if (review.verdict === 'PASS' && !preview && !APPROVABLE.includes(state)) review = { ...review, verdict: 'REJECT', reasons: [state] };
  if (review.verdict === 'PASS') {
    requireValue(reviewerId(review.model) === id && typeof review.finalText === 'string', 'invalid_review');
    if (draft.parentPostId) requireValue(review.parentDigest === parentDigest(findLead(db, draft.accountId, draft.parentPostId)), 'lead_changed');
    draft = editDraft(db, { ...args, body: review.finalText, reason: 'Independent fact and voice review' },
      id, at, false, draft.origin, undefined, review.parentDigest);
  }
  const { reason } = recordReplyReview(db, draft, review, at);
  if (review.verdict === 'PASS' && draft.kind === 'original') queueHandoff(db, draft, actor.manualRoute);
  if (review.verdict === 'PASS' && !preview && ['trend_reply', 'manual_reply'].includes(draft.kind)) {
    return approveDraft(db, { draftId: draft.id, expectedVersion: draft.version, reason }, id, at);
  }
  return viewDraft(db, draft.id, at);
}

const writes = {
  save_marketing_standards: { roles: cmo, requiresActive: true, fn: saveStandards },
  save_weekly_update: { roles: cmo, requiresActive: true, fn: saveWeeklyUpdate },
  needs_input: { roles: cmo, requiresActive: true, fn: requestInput },
  supplement_unconfirmed: { roles: [], fn: (db, args) => db.prepare(
    'UPDATE editorial_inputs SET launchUnconfirmed=1 WHERE supplementRunId=?'
  ).run(args.runId) },
  claim_supplement: { roles: [], requiresActive: true, fn: claimSupplement },
  set_account:      { roles: [], fn: setAccount },
  import_posts:     { roles: [], fn: (db, args, id, at) => importPosts(db, args, id, at) },
  record_search:    { roles: [], requiresActive: true, fn: (db, args, id, at) => {
    requireValue(settings(db).accountId === args.accountId, 'account_changed');
    return importPosts(db, args, id, at, { freshSearch: true });
  } },
  review_lead:      { roles: cmo, requiresActive: true, fn: reviewLead },
  create_draft:     { roles: cmo, requiresActive: true, fn: saveAssignedDraft },
  request_x_draft_revision: { roles: [], fn: requestXDraftRevision },
  correction_unconfirmed: { roles: [], fn: markCorrectionUnconfirmed },
  record_image_failure: { roles: cmo, requiresActive: true, fn: (db, args, id, at, actor) => {
    const draft = expectedDraft(db, args);
    requireValue(id.startsWith('cmo-run:') && draft.actor === id && draft.imageBrief && !draft.image &&
      ['limit', 'timeout', 'review', 'disabled', 'unavailable'].includes(actor.imageFailure), 'forbidden');
    audit(db, 'image_failed', id, at, actor.imageFailure, draft.id, draft.version);
  } },
  attach_reviewed_image: { roles: cmo, requiresActive: true, fn: (db, args, id, at, actor) => {
    requireValue(id.startsWith('cmo-run:') && actor.reviewedImage, 'forbidden');
    return editDraft(db, { draftId: args.draftId, expectedVersion: args.expectedVersion, reason: 'Attach reviewed image' },
      id, at, false, actor.origin, actor.reviewedImage);
  } },
  record_reply_review: { roles: [], requiresActive: true, fn: recordReviewedReply },
  update_draft:     { roles: cmo, requiresActive: true, fn: (db, args, id, at, actor) => saveAssignedDraft(db, args, id, at, actor, true) },
  correct_draft:    { roles: supervisor, fn: (db, args, id, at) => editDraft(db, args, id, at, true) },
  approve_draft:    { roles: [], fn: approveDraft },
  pause:            { roles: supervisor, fn: (db, args, id, at) => setPause(db, args, id, at, true) },
  resume:           { roles: [], fn: (db, args, id, at) => setPause(db, args, id, at, false) },
  publish_due:      { roles: [], fn: checkPublication },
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
