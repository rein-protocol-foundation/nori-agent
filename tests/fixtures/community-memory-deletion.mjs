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

// Wait for the new session to enter the index so a stale published generation
// cannot pass. The forgotten marker must stay absent on every observation.
export async function checkWarmDeletion({ search, visible, persisted, replacementReady, pause, attempts = 120 }) {
  for (let i = 0; i < attempts; i++) {
    const hits = await search();
    await visible(hits);
    assert.equal(hits.length, 0, 'warm search returned a forgotten keyword');
    assert.deepEqual(persisted(), { chunk: false, fts: false }, 'forgotten keyword returned in SQLite');
    if (await replacementReady()) return;
    if (i + 1 < attempts) await pause();
  }
  assert.fail('replacement keyword did not enter the native index');
}
