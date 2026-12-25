import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { checkIndex, checkWarmDeletion, keywordState } from './fixtures/community-memory-deletion.mjs';

test('separate SQLite reader detects missing preconditions, either residual index and lost controls', t => {
  const dir = mkdtempSync(join(tmpdir(), 'synthetic-memory-'));
  const path = join(dir, 'index.sqlite');
  const db = new DatabaseSync(path);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  db.exec(`CREATE TABLE memory_index_chunks(text TEXT);
    CREATE VIRTUAL TABLE memory_index_chunks_fts USING fts5(text);
    INSERT INTO memory_index_chunks VALUES ('bob'), ('publicroom');
    INSERT INTO memory_index_chunks_fts SELECT text FROM memory_index_chunks;`);
  const check = before => checkIndex(path, 'alice', ['bob', 'publicroom'], before);
  assert.throws(() => check(true), /never indexed/);
  db.exec("INSERT INTO memory_index_chunks VALUES ('alice')");
  assert.throws(() => check(false), /persisted/);
  db.exec("INSERT INTO memory_index_chunks_fts VALUES ('alice')");
  check(true);
  db.exec("DELETE FROM memory_index_chunks WHERE text='alice'");
  assert.throws(() => check(false), /persisted/);
  db.exec("DELETE FROM memory_index_chunks_fts WHERE text='alice'");
  check(false);
  db.exec("DELETE FROM memory_index_chunks WHERE text='bob'");
  assert.throws(() => check(false), /unrelated/);
  assert.throws(() => keywordState(join(dir, 'missing'), 'alice'));
});

test('warm owner exposure fails immediately, raw cache and disk residues fail independently', async () => {
  const options = { attempts: 2, replacementReady: async () => true, pause: async () => {}, search: async () => [],
    visible: async hits => assert.ok(!hits.includes('exposed'), 'owner leak'),
    persisted: () => ({ chunk: false, fts: false }) };
  let reads = 0;
  await assert.rejects(checkWarmDeletion({ ...options, search: async () => ++reads === 1 ? ['exposed'] : [] }), /owner leak/);
  assert.equal(reads, 1);
  await assert.rejects(checkWarmDeletion({ ...options, search: async () => ['hidden'] }), /warm search/);
  await assert.rejects(checkWarmDeletion({ ...options, persisted: () => ({ chunk: false, fts: true }) }), /SQLite/);
  await assert.rejects(checkWarmDeletion({ ...options, replacementReady: async () => false }), /replacement/);
  await assert.rejects(checkWarmDeletion({ ...options, replacementReady: async () => false,
    search: async () => ++reads === 3 ? ['exposed'] : [] }), /owner leak/);
  assert.equal(reads, 3);
  let ready = false;
  await checkWarmDeletion({ ...options, replacementReady: async () => ready, pause: async () => { ready = true; } });
  assert.equal(ready, true);
});
