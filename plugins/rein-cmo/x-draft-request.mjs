// This table records only member requests that explicitly require a new X draft.
// Older databases and ordinary editorial runs have no assignment to backfill.
export function expectXDraft(db, runId) {
  db.exec(`CREATE TABLE IF NOT EXISTS x_draft_requests (
    runId TEXT PRIMARY KEY REFERENCES runs(runId),
    revisionRequested INTEGER NOT NULL DEFAULT 0,
    correctionRunId TEXT UNIQUE, launchUnconfirmed INTEGER NOT NULL DEFAULT 0,
    draftId TEXT REFERENCES drafts(id)
  ) STRICT`);
  // Both native attempts belong to one requested edition.
  if (!xDraftRequest(db, runId)) db.prepare('INSERT INTO x_draft_requests (runId) VALUES (?)').run(runId);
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
