import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { acceptancePin, digest } from '../scripts/acceptance-dependency.mjs';
import { acceptanceContext, commandFor, initializeRound, inspectReport, localEnvironment, renderOutcome, requireLocalTarget, snapshotRound, verifySeal, withAcceptanceLock } from '../scripts/acceptance.mjs';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nori-acceptance-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = acceptanceContext(root);
  const round = initializeRound(context, 'synthetic');
  writeFileSync(join(round, 'assets/stdout.txt'), 'synthetic observable output');
  writeFileSync(join(round, 'result.json'), JSON.stringify({ plan: [{ id: 'one' }], cases: [{ id: 'one', evidence: [{ path: 'assets/stdout.txt', description: 'Observed synthetic output' }] }] }));
  return { root, context, round, acceptanceDir: join(context.base, 'standalone-synthetic') };
}

test('pinned upstream bundle and package lock retain exact source provenance', () => {
  const base = new URL('../workspace/skills/acceptance/upstream/', import.meta.url);
  for (const [name, sha] of Object.entries(acceptancePin.skill.files)) assert.equal(digest(readFileSync(new URL(name, base))), sha, name);
  const lock = JSON.parse(readFileSync(new URL('../config/acceptance-package-lock.json', import.meta.url)));
  assert.equal(lock.packages['node_modules/@lobehub/cli'].integrity, acceptancePin.cli.integrity);
  assert.match(acceptancePin.skill.commit, /^[a-f0-9]{40}$/);
  assert.ok(acceptancePin.skill.files['LICENSE']);
  assert.ok(Object.keys(acceptancePin.skill.files).length > 25);
});

test('local commands remain explicit even with ambient authentication', t => {
  const { context, round } = fixture(t);
  const env = localEnvironment(context, { PATH: '/bin', LOBEHUB_API_KEY: 'secret', LOBEHUB_CLI_HOME: '/other-account', NODE_OPTIONS: '--require malicious', AWS_SECRET_ACCESS_KEY: 'secret' });
  assert.deepEqual(Object.keys(env).sort(), ['DO_NOT_TRACK', 'LOBEHUB_ACCEPTANCE_DOWNLOADS', 'LOBEHUB_CLI_HOME', 'PATH', 'XDG_DOWNLOAD_DIR'].sort());
  assert.equal(env.LOBEHUB_CLI_HOME, context.cliHome);
  assert.deepEqual(commandFor(context, ['render', round, '--requirement', 'local report']), ['acceptance', 'run', 'render', round, '--requirement', 'local report', '--json']);
  assert.deepEqual(commandFor(context, ['validate', round]), ['acceptance', 'run', 'validate', round, '--json']);
  for (const command of ['publish', 'ingest', 'login', 'preflight', 'create', 'accept', 'reject']) assert.throws(() => commandFor(context, [command, round]), /Local commands/);
  assert.throws(() => commandFor(context, ['render', round, '--open']), /Only/);
  assert.throws(() => commandFor(context, ['render', round, '--operation', 'remote']), /Only/);
});

test('private round allocation preserves data and records initialization provenance', t => {
  const { context, round } = fixture(t);
  const next = initializeRound(context, 'synthetic');
  assert.notEqual(round, next);
  assert.equal(statSync(context.base).mode & 0o777, 0o700);
  assert.equal(statSync(round).mode & 0o777, 0o700);
  assert.equal(statSync(join(round, 'nori-provenance.json')).mode & 0o777, 0o600);
  assert.equal(readFileSync(join(round, 'assets/stdout.txt'), 'utf8'), 'synthetic observable output');
  const meta = JSON.parse(readFileSync(join(round, 'nori-provenance.json')));
  assert.equal(meta.owner, 'nori');
  assert.equal(meta.environment.cwd, context.root);
  assert.equal(meta.skillCommit, acceptancePin.skill.commit);
  assert.match(meta.limitation, /Not deployed-product acceptance/);
  assert.throws(() => initializeRound(context, '../memory'), /slug/);
});

test('paths cannot escape private local storage or import other review scopes', t => {
  const { root, context, round, acceptanceDir } = fixture(t);
  assert.throws(() => requireLocalTarget(context, join(root, 'workspace/memory')), /initialized path/);
  assert.throws(() => commandFor(context, ['feedback', 'remote-acceptance-id']), /initialized path/);
  assert.throws(() => commandFor(context, ['render', round, '--reviews', '/tmp/other-account.json']), /private acceptance/);
  const elsewhere = join(root, 'elsewhere');
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, join(round, 'assets/linked'));
  assert.throws(() => requireLocalTarget(context, acceptanceDir), /regular local files/);
  rmSync(join(round, 'assets/linked'));
  const report = { cases: [{ evidence: [{ path: '../../other-account.txt' }] }] };
  writeFileSync(join(round, 'result.json'), JSON.stringify(report));
  assert.throws(() => inspectReport(round), /assets/);
  report.cases[0].evidence = [{ url: 'https://example.com/private.png' }];
  writeFileSync(join(round, 'result.json'), JSON.stringify(report));
  assert.throws(() => inspectReport(round), /remote evidence/);
});

test('rendered rounds retain evidence digests across restart and reject overwrites', t => {
  const { context, round } = fixture(t);
  writeFileSync(join(round, 'nori-seal.json'), JSON.stringify({ files: snapshotRound(round) }));
  verifySeal(round);
  requireLocalTarget(acceptanceContext(context.root), round, true);
  writeFileSync(join(round, 'assets/stdout.txt'), 'changed output');
  assert.throws(() => verifySeal(round), /inputs changed/);
  assert.throws(() => commandFor(context, ['validate', round]), /inputs changed/);
});

test('local feedback selects an existing local directory and explicit review log', t => {
  const { context, round, acceptanceDir } = fixture(t);
  assert.throws(() => commandFor(context, ['feedback', acceptanceDir]), /Render/);
  writeFileSync(join(acceptanceDir, 'acceptance.json'), JSON.stringify({ id: 'local-synthetic-id' }));
  const args = commandFor(context, ['feedback', acceptanceDir]);
  assert.deepEqual(args.slice(0, 3), ['acceptance', 'feedback', acceptanceDir]);
  assert.equal(args[3], '--reviews');
  const review = JSON.parse(readFileSync(args[4]));
  assert.equal(review.acceptanceId, 'local-synthetic-id');
  assert.deepEqual(review.events, []);
  assert.equal(args.at(-1), '--json');
  assert.ok(round.startsWith(context.base));
});

test('same-acceptance operations serialize and interrupted locks require recovery', t => {
  const { acceptanceDir } = fixture(t);
  withAcceptanceLock(acceptanceDir, () => assert.throws(() => withAcceptanceLock(acceptanceDir, () => {}), /busy/));
  assert.equal(withAcceptanceLock(acceptanceDir, () => 42), 42);
  assert.throws(() => withAcceptanceLock(acceptanceDir, () => { throw new Error('failure'); }), /failure/);
  assert.equal(withAcceptanceLock(acceptanceDir, () => 'recovered'), 'recovered');
});

test('symlinked runtime roots are rejected before any artifact writes', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nori-acceptance-link-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'shared'));
  symlinkSync(join(root, 'shared'), join(root, 'runtime'));
  assert.throws(() => acceptanceContext(root), /Symlinked/);
});

test('incomplete renders retain their actual local link and coverage diagnostics', t => {
  const { round, acceptanceDir } = fixture(t);
  const reportPath = join(acceptanceDir, 'report.html');
  writeFileSync(reportPath, 'synthetic report');
  const summary = { mode: 'local', reportPath, reportUrl: pathToFileURL(reportPath).href, publicationStatus: 'complete', planItems: 2, cases: 1, evidence: 1, unexecuted: ['missing-check'], missingEvidence: [], failedEvidence: [] };
  const actual = renderOutcome({ status: 0, stdout: JSON.stringify(summary), stderr: '' }, round, acceptanceDir);
  assert.equal(actual.code, 1);
  assert.deepEqual(JSON.parse(actual.output), summary);
  assert.match(actual.errors, /report retained with incomplete coverage/);
  verifySeal(round);
  summary.publicationStatus = 'partial';
  summary.missingEvidence = ['text'];
  const partial = renderOutcome({ status: 1, stdout: JSON.stringify(summary), stderr: 'missing text\n' }, round, acceptanceDir);
  assert.equal(partial.code, 1);
  assert.equal(JSON.parse(partial.output).reportUrl, summary.reportUrl);
  assert.match(partial.errors, /missing text/);
  const foreign = renderOutcome({ status: 0, stdout: JSON.stringify({ ...summary, reportPath: '/tmp/foreign.html' }), stderr: '' }, round, acceptanceDir);
  assert.equal(foreign.code, 1);
  assert.match(foreign.errors, /expected private local report/);
});
