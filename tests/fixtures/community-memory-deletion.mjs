import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

// Diagnostic only. Read the pinned agent database independently of the manager's
// published search generation. Archived transcript bytes are outside this index.
export function keywordState(path, token) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      chunk: Boolean(db.prepare('SELECT 1 FROM memory_index_chunks WHERE instr(text, ?) > 0 LIMIT 1').get(token)),
      fts: Boolean(db.prepare('SELECT 1 FROM memory_index_chunks_fts WHERE memory_index_chunks_fts MATCH ? LIMIT 1').get(token)),
    };
  } finally {
    db.close();
  }
}

export function checkIndex(path, removed, controls, beforeDeletion) {
  for (const token of controls) {
    assert.deepEqual(keywordState(path, token), { chunk: true, fts: true }, 'unrelated indexed transcript missing');
  }
  assert.deepEqual(keywordState(path, removed), { chunk: beforeDeletion, fts: beforeDeletion },
    beforeDeletion ? 'deletion marker was never indexed' : 'deleted marker persisted in SQLite');
}

// Reconciliation can lag the session mutation. An owner-visible stale result
// must fail even during that window. Never force a rebuild to obtain a pass.
// Allow the pinned manager's 30-second quiet period and a publication window.
export async function checkWarmDeletion({ search, visible, persisted, pause, attempts = 120 }) {
  for (let i = 0; i < attempts; i++) {
    const hits = await search();
    await visible(hits);
    const { chunk, fts } = persisted();
    if (!hits.length && !chunk && !fts) return;
    if (i + 1 === attempts) {
      assert.deepEqual({ chunk, fts, warmHit: hits.length > 0 }, { chunk: false, fts: false, warmHit: false },
        'deleted keyword still present after native reconciliation');
    }
    await pause();
  }
}
