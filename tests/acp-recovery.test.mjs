import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openRecovery, owner } from './fixtures/acp-recovery.mjs';

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'rein-acp-recovery-'));
  let current;
  t.after(async () => {
    try { await current?.close(); } finally { await rm(dir, { recursive: true, force: true }); }
  });
  async function close() {
    await current?.close();
    current = undefined;
  }
  return { dir, close, async open(options) {
    await close();
    current = await openRecovery(dir, options);
    return current;
  } };
}
const review = flow => ({ action: 'review', flow, scopeRevision: 1, outcome: 'complete',
  evidence: 'Synthetic checks passed', effects: 'none' });

// Only the disposable writer intercepts COMMIT. Verify the staged row on the same connection
// so a kill during setup or a timeout cannot pass as an interrupted settlement.
const writer = `
  import { DatabaseSync } from 'node:sqlite';
  import { writeSync } from 'node:fs';
  import { openRecovery } from './fixtures/acp-recovery.mjs';
  const [, dir, point, flow] = process.argv;
  const f = await openRecovery(dir);
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function(sql) {
    if (sql !== 'COMMIT' || !this.isTransaction) return exec.call(this, sql);
    const row = this.prepare('SELECT state_json FROM flows WHERE flow_id=?').get(flow);
    const proof = JSON.parse(row.state_json).attempts[0].settlement;
    if (proof?.runId !== 'current' || !proof.reviewWake?.reservations.length) return exec.call(this, sql);
    if (point === 'after') exec.call(this, sql);
    if (this.isTransaction !== (point === 'before')) throw Error('unexpected transaction state');
    writeSync(1, point);
    process.kill(process.pid, 'SIGKILL');
  };
  f.settle('current');
  await f.close();
`;

for (const point of ['before', 'after']) {
  test(`ACP writer killed ${point} COMMIT preserves the exact Flow revision and review boundary`, async t => {
    const { dir, open, close } = await workspace(t);
    const first = await open();
    const flow = await first.launch('current');
    const prior = await first.store.get(owner, flow);
    await close();
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', writer, dir, point, flow],
      { cwd: new URL('.', import.meta.url), encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL' });
    assert.ifError(child.error);
    assert.equal(child.signal, 'SIGKILL', child.stderr);
    assert.equal(child.stdout, point);

    const f = await open();
    const saved = await f.store.get(owner, flow);
    const attempt = saved.stateJson.attempts[0];
    assert.equal(saved.stateJson.deadlineAt, prior.stateJson.deadlineAt);
    assert.equal(saved.stateJson.attempts.length, 1);
    assert.equal(saved.stateJson.report, null);
    assert.equal((await f.store.spawns.find(owner, 'current', 'main')).status, 'succeeded');
    if (point === 'before') {
      assert.deepEqual(saved, prior);
      await assert.rejects(f.call(review(flow)), /run_not_settled/);
      await assert.rejects(f.call({ action: 'delegate', flow, instruction: 'Duplicate' }), /not_ready/);
      const restored = await open({ waitForRun: async () => ({ runId: 'current', status: 'ok', endedAt: 1000 }) });
      const reviewed = await restored.call(review(flow));
      assert.equal(reviewed.phase, 'complete');
      assert.equal(reviewed.attempts.length, 1);
      assert.equal(reviewed.attempts[0].settlement.source, 'native_wait');
    } else {
      assert.equal(saved.revision, prior.revision + 1);
      assert.equal(attempt.settlement.source, 'native_acp_lifecycle');
      assert.equal(attempt.settlement.runId, 'current');
      assert.equal(attempt.settlement.reviewWake.reservations.length, 1);
      const reviewed = await f.call(review(flow));
      assert.equal(reviewed.phase, 'complete');
      assert.equal(reviewed.attempts.length, 1);
    }
  });
}

test('old ACP acceptance restores only identity, even when a fresh run succeeds', async t => {
  const { dir, open, close } = await workspace(t);
  const first = await open();
  const old = await first.launch('legacy');
  const prior = await first.store.get(owner, old);
  await close();
  // Model a pre-ledger attempt with a pinned Task id and no execution receipt.
  const db = new DatabaseSync(join(dir, 'rein-acp', 'continuation.sqlite'));
  try {
    prior.stateJson.attempts[0].taskId = 'old-task-id';
    db.prepare('UPDATE flows SET state_json=? WHERE flow_id=?').run(JSON.stringify(prior.stateJson), old);
    db.prepare('DELETE FROM spawns WHERE run_id=?').run('legacy');
  } finally { db.close(); }

  let wait = { status: 'timeout' };
  const f = await open({ waitForRun: async () => wait });
  const status = await f.call({ action: 'status', flow: old });
  assert.equal(status.phase, 'running');
  assert.equal(status.deadlineAt, prior.stateJson.deadlineAt);
  const adopted = await f.store.spawns.find(owner, 'legacy', 'main');
  assert.equal(adopted.childSessionKey, 'agent:codex:acp:legacy');
  assert.equal(adopted.status, undefined);
  assert.equal(await f.store.spawns.find('agent:main:slack:channel:other', 'legacy', 'main'), undefined);
  // A wait observation for the new run must never settle the older one.
  const fresh = await f.launch('fresh');
  wait = { runId: 'fresh', status: 'ok', endedAt: 1000 };
  await assert.rejects(f.call(review(old)), /current_scope_review_required/);
  await assert.rejects(f.call({ action: 'delegate', flow: old, instruction: 'Try again' }), /not_ready/);
  assert.equal((await f.call(review(fresh))).phase, 'complete');
  const saved = await f.store.get(owner, old);
  assert.equal(saved.stateJson.attempts.length, 1);
  assert.equal(saved.stateJson.attempts[0].settlement, undefined);
  assert.equal(saved.stateJson.report, null);
});

test('late ACP success after revocation records execution only and cannot wake or review the Flow', async t => {
  const { open } = await workspace(t);
  let member = true;
  const authorize = async () => member;
  const first = await open({ authorize });
  const flow = await first.launch('late');
  const prior = await first.store.get(owner, flow);
  member = false;
  first.settle('late');
  const restarted = await open({ authorize });
  assert.equal((await restarted.store.spawns.find(owner, 'late', 'main')).status, 'succeeded');
  assert.deepEqual(first.wakes, []);
  await assert.rejects(restarted.call(review(flow)), /current authorized continuation turn/);
  assert.deepEqual(await restarted.store.get(owner, flow), prior);
  assert.deepEqual(restarted.wakes, []);
});
