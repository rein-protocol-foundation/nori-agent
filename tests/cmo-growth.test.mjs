import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { reportingStatus } from '../plugins/rein-cmo/reporting.mjs';
import { projectToolResult } from '../plugins/rein-cmo/tool-results.mjs';
import { supervisionText } from '../plugins/rein-cmo/member-results.mjs';

test('offline collector enforces one public profile read, including races, redirects and failures', () => {
  execFileSync('python3', ['-B', 'tests/cmo-growth.test.py'], { timeout: 15000 });
});

test('CMO metrics report only the bound account and compare exact LA days', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE runs (startedAt, finishedAt, outcome);
    CREATE TABLE weekly (week);
    CREATE TABLE metrics (sampledAt);
    CREATE TABLE settings (singleton, accountId);
    INSERT INTO settings VALUES(1,'42');`);
  assert.equal(reportingStatus(db).growth, null);
  db.exec(`CREATE TABLE account_growth (day, accountId, sampledAt, followers, following, posts);
    INSERT INTO account_growth VALUES
      ('2026-12-13','42','a',4,0,0),('2026-12-19','42','b',1,0,0),
      ('2026-12-20','42','c',2,0,0),('2026-12-21','99','d',99,0,0);`);
  const args = { section: 'metrics' };
  const raw = reportingStatus(db);
  const details = projectToolResult('status', raw, args);
  assert.equal(details.growth.dailyChange, 1);
  assert.equal(details.growth.weeklyChange, -2);
  assert.match(supervisionText('status', args, raw, details), /粉丝 2.*\+1.*-2/);
  db.exec("DELETE FROM account_growth WHERE day='2026-12-19'");
  assert.equal(reportingStatus(db).growth.dailyChange, null);
  db.exec("UPDATE account_growth SET followers=NULL WHERE day='2026-12-20'");
  assert.equal(reportingStatus(db).growth.weeklyChange, null);
});

test('offline video research respects free quotas and owner release windows', () => {
  execFileSync('python3', ['-B', 'tests/cmo-video.test.py'], { timeout: 15000 });
});
