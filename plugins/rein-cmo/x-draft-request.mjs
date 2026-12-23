// This table records only member requests that explicitly request X drafts.
// Older databases and ordinary editorial runs have no assignment to backfill.
export function expectXDraft(db, runId, draftCount, partnerPair) {
  db.exec(`CREATE TABLE IF NOT EXISTS x_draft_requests (
    runId TEXT PRIMARY KEY REFERENCES runs(runId),
    revisionRequested INTEGER NOT NULL DEFAULT 0,
    correctionRunId TEXT UNIQUE, launchUnconfirmed INTEGER NOT NULL DEFAULT 0,
    draftId TEXT REFERENCES drafts(id), draftCount INTEGER, partnerPair INTEGER NOT NULL DEFAULT 0
  ) STRICT`);
  const columns = db.prepare('PRAGMA table_info(x_draft_requests)').all().map(row => row.name);
  if (!columns.includes('partnerPair')) db.exec('ALTER TABLE x_draft_requests ADD COLUMN partnerPair INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('draftCount')) {
    db.exec('ALTER TABLE x_draft_requests ADD COLUMN draftCount INTEGER');
  }
  // draftId marks the first save for retry safety. Version authors identify every item in the batch.
  if (!xDraftRequest(db, runId)) {
    db.prepare('INSERT INTO x_draft_requests (runId, draftCount, partnerPair) VALUES (?, ?, ?)')
      .run(runId, draftCount ?? null, partnerPair ? 1 : 0);
  }
}

export function assignmentAuthors(request, input) {
  return [request.runId, request.correctionRunId, input?.supplementRunId].map(id => id ? 'cmo-run:' + id : null);
}

// A single new-post request still requires creation. A batch can reuse existing
// drafts. Count and return the same IDs in the order the assignment first saved them.
export function assignmentDrafts(db, request, input, runId) {
  const authors = assignmentAuthors(request ?? { runId }, input);
  const requireCreation = request && (request.draftCount ?? 1) === 1;
  return db.prepare(`
    SELECT draftId, MAX(version) AS version FROM draft_versions
    WHERE actor IN (?, ?, ?) GROUP BY draftId
    HAVING ? = 0 OR MIN(version) = 1
    ORDER BY MIN(rowid)
  `).all(...authors, requireCreation ? 1 : 0);
}

export function savedCount(db, request, input) {
  return assignmentDrafts(db, request, input).length;
}

export function xDraftRequest(db, runId) {
  if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='x_draft_requests'").get()) return;
  return db.prepare('SELECT * FROM x_draft_requests WHERE runId = ? OR correctionRunId = ?').get(runId, runId);
}

export function requestXDraftRevision(db, { runId, correctionRunId }) {
  if (correctionRunId !== runId + '-correct' || !xDraftRequest(db, runId)) return false;
  // Called inside a write transaction. A committed create wins over correction.
  // Any committed editorial change makes another autonomous write ambiguous.
  return db.prepare(`UPDATE x_draft_requests SET revisionRequested = 1, correctionRunId = ?
    WHERE runId = ? AND draftId IS NULL AND revisionRequested = 0
      AND EXISTS (SELECT 1 FROM runs WHERE runId = ? AND outcome = 'failed' AND errorCode = 'draft_not_saved')
      AND NOT EXISTS (SELECT 1 FROM settings WHERE pauseReason IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM audit WHERE actor = ?)`)
    .run(correctionRunId, runId, runId, `cmo-run:${runId}`).changes === 1;
}

export function markCorrectionUnconfirmed(db, { runId, correctionRunId }) {
  return db.prepare('UPDATE x_draft_requests SET launchUnconfirmed = 1 WHERE runId = ? AND correctionRunId = ?')
    .run(runId, correctionRunId).changes === 1;
}
