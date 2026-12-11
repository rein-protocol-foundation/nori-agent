import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, chownSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { transaction, withStore } from '../plugins/rein-cmo/state.mjs';

const GROUP_ENV = 'NORI_CMO_DB_GROUP_ID';

function scratch(t) {
  const base = mkdtempSync(join(tmpdir(), 'cmo-permission-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
}

function configureGroup(t, gid) {
  const previous = process.env[GROUP_ENV];
  if (gid == null) delete process.env[GROUP_ENV];
  else process.env[GROUP_ENV] = String(gid);
  t.after(() => {
    if (previous == null) delete process.env[GROUP_ENV];
    else process.env[GROUP_ENV] = previous;
  });
}

function sharedDirectory(base, gid) {
  const directory = join(base, 'operations');
  mkdirSync(directory, { mode: 0o700 });
  chownSync(directory, process.geteuid(), gid);
  chmodSync(directory, 0o2770);
  return directory;
}

test('the default database is owner-write and refuses a group-writable file', t => {
  configureGroup(t);
  const db = join(scratch(t), 'private', 'state.sqlite');
  assert.equal(withStore(db, false, conn => conn.prepare('PRAGMA user_version').get().user_version), 2);
  assert.equal(statSync(db).mode & 0o777, 0o600);
  chmodSync(db, 0o660);
  assert.throws(() => withStore(db, true, () => {}), { code: 'invalid_state_file' });
  assert.throws(() => withStore(db, false, () => {}), { code: 'invalid_state_file' });
});

test('explicit group mode creates the database and journal with the trusted operations group', t => {
  const gid = process.getegid();
  if (gid === 0) return t.skip('Use the distinct Linux UID test when running as root');
  configureGroup(t, gid);
  const directory = sharedDirectory(scratch(t), gid);
  const db = join(directory, 'state.sqlite');
  const previousUmask = process.umask(0o077);
  try {
    withStore(db, false, conn => transaction(conn, true, () => {
      conn.prepare('UPDATE settings SET accountId = ?').run('123455');
      const journal = statSync(`${db}-journal`);
      assert.equal(journal.gid, gid);
      assert.equal(journal.mode & 0o777, 0o660);
    }));
  } finally {
    process.umask(previousUmask);
  }
  const state = statSync(db);
  assert.equal(state.gid, gid);
  assert.equal(state.mode & 0o777, 0o660);
  assert.equal(withStore(db, true, conn => conn.prepare('SELECT accountId FROM settings').get().accountId), '123455');
  chmodSync(directory, 0o770);
  assert.throws(() => withStore(db, false, () => {}), { code: 'invalid_state_directory' });
  chmodSync(directory, 0o2777);
  assert.throws(() => withStore(db, true, () => {}), { code: 'invalid_state_directory' });
  process.env[GROUP_ENV] = String(gid + 1);
  chmodSync(directory, 0o2770);
  assert.throws(() => withStore(db, true, () => {}), { code: 'invalid_state_directory' });
  process.env[GROUP_ENV] = '0';
  assert.throws(() => withStore(db, true, () => {}), { code: 'invalid_state_group' });
});

test('two Linux service UIDs write one trusted-group queue and an unrelated UID cannot open it', {
  skip: process.platform !== 'linux' || process.geteuid() !== 0 ? 'requires root on Linux to change synthetic process UIDs' : false,
}, t => {
  const writerGid = 24_910;
  const serviceUid = 24_911;
  const editorUid = 24_912;
  const outsiderUid = 24_913;
  const base = scratch(t);
  chmodSync(base, 0o755);
  const directory = sharedDirectory(base, writerGid);
  const db = join(directory, 'state.sqlite');
  const module = join(base, 'state.mjs');
  copyFileSync(new URL('../plugins/rein-cmo/state.mjs', import.meta.url), module);
  chmodSync(module, 0o644);

  const child = (uid, gid, update) => spawnSync(process.execPath, [
    '--input-type=module', '--eval', `
      import { statSync } from 'node:fs';
      import { transaction, withStore } from ${JSON.stringify(pathToFileURL(module).href)};
      const path = ${JSON.stringify(db)};
      const update = ${JSON.stringify(update)};
      process.umask(0o077);
      const answer = withStore(path, update == null, conn => {
        if (update == null) return conn?.prepare('SELECT accountId FROM settings').get();
        return transaction(conn, true, () => {
          conn.prepare('UPDATE settings SET accountId = ?').run(update);
          const journal = statSync(path + '-journal');
          return { uid: process.geteuid(), journalGid: journal.gid, journalMode: journal.mode & 0o777 };
        });
      });
      console.log(JSON.stringify(answer));
    `,
  ], { uid, gid, env: { [GROUP_ENV]: String(writerGid) }, encoding: 'utf8', timeout: 5_000 });

  for (const [uid, value] of [[serviceUid, '1122'], [editorUid, '3344']]) {
    const result = child(uid, writerGid, value);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { uid, journalGid: writerGid, journalMode: 0o660 });
  }
  assert.equal(statSync(db).uid, serviceUid);
  assert.equal(statSync(db).gid, writerGid);
  assert.equal(statSync(db).mode & 0o777, 0o660);
  const reused = child(serviceUid, writerGid, null);
  assert.equal(reused.status, 0, reused.stderr);
  assert.deepEqual(JSON.parse(reused.stdout), { accountId: '3344' });
  const denied = child(outsiderUid, outsiderUid, null);
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /EACCES/);
});
