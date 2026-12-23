import { isReviewer, replyReview } from './reply-review.mjs';
import { requireValue, text } from './state.mjs';
import { savedCount, xDraftRequest } from './x-draft-request.mjs';

const schema = `CREATE TABLE IF NOT EXISTS editorial_inputs (
  rootRunId TEXT PRIMARY KEY, askingRunId TEXT NOT NULL UNIQUE, question TEXT NOT NULL,
  draftId TEXT, draftVersion INTEGER, supplementRunId TEXT UNIQUE, claimTurn TEXT, claimedAt TEXT, launchUnconfirmed INTEGER NOT NULL DEFAULT 0, lastQuestion TEXT
) STRICT`;
const exists = db => db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='editorial_inputs'").get();

export function inputForRun(db, id) {
  if (exists(db)) return db.prepare('SELECT * FROM editorial_inputs WHERE rootRunId=? OR askingRunId=? OR supplementRunId=?').get(id, id, id);
}

export function requestInput(db, args, actor) {
  const id = actor.startsWith('cmo-run:') && actor.slice('cmo-run:'.length);
  const question = text(args.question, 'question', 800);
  requireValue(id && db.prepare("SELECT 1 FROM runs WHERE runId=? AND outcome='running'").get(id), 'member_assignment_required');
  const old = inputForRun(db, id);
  if (old?.supplementRunId === id) {
    db.prepare('UPDATE editorial_inputs SET lastQuestion=COALESCE(lastQuestion,?) WHERE rootRunId=?').run(question, old.rootRunId);
    return { status: 'human_review', question: old.lastQuestion ?? question };
  }
  if (old) return { status: 'needs_input', question: old.question };
  const request = xDraftRequest(db, id);
  const root = request?.runId ?? id;
  requireValue(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='thread_returns'").get() &&
    db.prepare("SELECT 1 FROM thread_returns WHERE runId=? AND threadId<>''").get(root), 'original_member_thread_required');
  const drafts = db.prepare(`SELECT draftId, MAX(version) AS version FROM draft_versions
    WHERE actor IN (?,?) GROUP BY draftId LIMIT 2`).all('cmo-run:' + root, actor);
  // A partially saved batch can resume creation without choosing an edition to revise.
  const remaining = request?.draftCount > 1 && savedCount(db, request) < request.draftCount;
  requireValue(drafts.length <= 1 || remaining, 'multiple_drafts_require_editor');
  const target = drafts.length === 1 ? drafts[0] : null;
  if (target) {
    const next = db.prepare('SELECT actor FROM draft_versions WHERE draftId=? AND version=?').get(target.draftId, target.version + 1);
    if (isReviewer(next?.actor)) target.version++;
  }
  db.exec(schema);
  db.prepare('INSERT INTO editorial_inputs(rootRunId,askingRunId,question,draftId,draftVersion) VALUES(?,?,?,?,?)')
    .run(root, id, question, target?.draftId ?? null, target?.version ?? null);
  return { status: 'needs_input', question };
}

function ownedInputs(db, scope, claimed, question) {
  if (!exists(db)) return [];
  return db.prepare(`SELECT i.* FROM editorial_inputs i JOIN thread_returns t ON i.rootRunId=t.runId
    JOIN runs r ON i.askingRunId=r.runId
    WHERE t.ownerSessionKey=? AND t.ownerSessionId=? AND t.accountId=? AND t.channelId=? AND t.threadId=?
    AND t.senderId=? AND t.workspaceId=? AND t.agentId=? AND r.outcome='needs_input'
    AND (i.supplementRunId IS NULL OR i.claimTurn=?) AND (? IS NULL OR i.question=?)
    ORDER BY t.changedAt DESC LIMIT 6`).all(scope.sessionKey, scope.sessionId, scope.accountId,
    scope.chatId, scope.threadId, scope.senderId, scope.workspaceId, scope.agentId, claimed ?? '', question ?? null, question ?? null);
}

export function openInputQuestions(db, scope) {
  return ownedInputs(db, scope).map(row => row.question);
}

export function supplementCandidate(db, { scope, question, claimTurn }) {
  const candidates = ownedInputs(db, scope, claimTurn, question);
  requireValue(candidates.length === 1, 'ambiguous_or_missing_input',
    '请在原线程补充正在等待的资料。如果有多个问题，请指定原问题。');
  return candidates[0];
}

export function claimSupplement(db, args, _actor, at) {
  const row = supplementCandidate(db, args);
  requireValue(args.rootRunId === row.rootRunId, 'input_changed');
  const id = row.rootRunId + '-supplement';
  if (row.supplementRunId) return { ...row, reused: true };
  if (row.draftId) {
    const current = db.prepare('SELECT currentVersion FROM drafts WHERE id=?').get(row.draftId);
    requireValue(current?.currentVersion === row.draftVersion, 'version_conflict', '这版稿件已有修改，需要编辑核对。');
  }
  requireValue(!db.prepare('SELECT pauseReason FROM settings').get()?.pauseReason, 'cmo_paused');
  db.prepare('UPDATE editorial_inputs SET claimTurn=?,supplementRunId=?,claimedAt=? WHERE rootRunId=? AND supplementRunId IS NULL')
    .run(args.claimTurn, id, at, row.rootRunId);
  db.prepare("UPDATE thread_returns SET state='continued',changedAt=? WHERE runId=? AND state IN ('returned_to_main','waiting')")
    .run(at, row.rootRunId);
  const request = xDraftRequest(db, row.rootRunId);
  const remaining = request?.draftCount > 1 ? request.draftCount - savedCount(db, request) : 0;
  return { ...row, supplementRunId: id, reused: false, remaining };
}

export function guardInputWrite(db, actor, action, args) {
  if (!actor.startsWith('cmo-run:')) return;
  const id = actor.slice('cmo-run:'.length);
  const row = inputForRun(db, id);
  if (!row) return;
  requireValue(row.supplementRunId === id && !row.lastQuestion, 'waiting_for_editorial_input');
  requireValue(['create_draft', 'update_draft'].includes(action), 'supplement_scope');
  // saveAssignedDraft enforces the shared batch limit and rejects duplicate copy.
  if (action === 'create_draft' && xDraftRequest(db, row.rootRunId)?.draftCount > 1) return;
  // One correction per rejected supplement draft, never another member’s edition.
  if (action === 'update_draft' && Number.isInteger(args.expectedVersion)) {
    const saved = db.prepare('SELECT version FROM draft_versions WHERE actor=? AND draftId=? ORDER BY version LIMIT 1')
      .get(actor, args.draftId);
    if (saved?.version === args.expectedVersion &&
        replyReview(db, args.draftId, saved.version)?.verdict === 'REJECT') return;
  }
  requireValue(!db.prepare('SELECT 1 FROM draft_versions WHERE actor=?').get(actor), 'supplement_already_applied');
  if (action === 'create_draft') requireValue(!row.draftId, 'use_original_draft');
  else requireValue(args.draftId === row.draftId && args.expectedVersion === row.draftVersion, 'use_original_draft');
}
