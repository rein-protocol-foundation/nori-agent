import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { MIGRATION_ACTOR, markDraftsX } from '../scripts/cmo-mark-drafts-x.mjs';
import { runAction } from '../plugins/rein-cmo/store.mjs';

const HOST = { id: 'host:uid:1000', role: 'operator' };
const CMO = { id: 'cmo-nori', role: 'cmo' };
const draftArgs = { kind: 'original', sourceUrl: 'https://example.org/public/case', audience: 'Developers', cta: 'Read the case' };

test('the X-only migration records each formerly platform-pending edition once and changes nothing else', t => {
  const dir = mkdtempSync(join(tmpdir(), 'nori-cmo-migrate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private', 'store.sqlite');
  assert.deepEqual(markDraftsX(path), { applied: false, drafts: [] });
  const act = (action, args, actor = HOST) => runAction(path, action, args, actor);
  const pending = act('create_draft', { ...draftArgs, body: 'Legacy pending draft.' }, CMO);
  const attested = act('create_draft', { ...draftArgs, body: 'Legacy attested draft.' }, CMO);
  const confirmed = act('create_draft', { ...draftArgs, body: 'Legacy confirmed draft.' }, CMO);
  const legacy = new DatabaseSync(path);
  try {
    legacy.prepare("UPDATE draft_versions SET edition=json_set(edition,'$.platformAttested',json('false')) WHERE draftId IN (?,?)")
      .run(pending.id, confirmed.id);
    legacy.prepare("UPDATE draft_versions SET edition=json_set(edition,'$.platformAttested',json('true')) WHERE draftId=?").run(attested.id);
    legacy.prepare("INSERT INTO audit (action, actor, target, version, reason, at) VALUES ('confirm_x_platform','owner',?,1,'Owner selected X',?)")
      .run(confirmed.id, new Date().toISOString());
  } finally { legacy.close(); }

  const before = runAction(path, 'status', {}, HOST);
  const preview = markDraftsX(path);
  assert.deepEqual(preview, { applied: false, drafts: [{ id: pending.id, version: 1 }] });
  assert.deepEqual(runAction(path, 'status', {}, HOST).audit, before.audit, 'A dry run writes nothing.');

  const cli = spawnSync(process.execPath, ['scripts/cmo-mark-drafts-x.mjs', '--db', path, '--apply'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).count, 1);
  assert.deepEqual(markDraftsX(path, { apply: true }).drafts, [], 'A second run finds nothing to do.');
  const after = runAction(path, 'status', {}, HOST);
  const marks = after.audit.filter(row => row.action === 'x_only_platform');
  assert.deepEqual(marks.map(row => [row.target, row.version, row.actor]), [[pending.id, 1, MIGRATION_ACTOR]]);
  const view = after.drafts.find(row => row.id === pending.id);
  assert.equal(view.platform, 'x');
  assert.equal(view.approvedVersion, null, 'The migration never approves a draft.');
  assert.equal(view.status, 'editorial_review');

  const bad = spawnSync(process.execPath, ['scripts/cmo-mark-drafts-x.mjs', '--db', 'relative.sqlite'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Usage/);
});
