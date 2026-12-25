import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fixture } from './openclaw-fixture.mjs';
import { extendedStable } from '../scripts/openclaw-history.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('upstream update uses exact fetched ref, preserves dirty work and leaves HEAD on failed fetch', t => {
  const { project, origin, source, git, commit } = fixture(t);
  commit('initial', { 'package.json': '{}\n' });
  git(project, 'clone', origin, source);
  const expected = commit('new upstream', { 'new.txt': 'upstream' });
  const update = (ref = 'main') => spawnSync(process.execPath, [join(project, 'scripts/update-openclaw.mjs'), ref], { encoding: 'utf8' });
  let result = update(); assert.equal(result.status, 0, result.stderr);
  assert.equal(git(source, 'rev-parse', 'HEAD'), expected);
  writeFileSync(join(source, 'package.json'), '{"local":true}\n');
  result = update(); assert.notEqual(result.status, 0); assert.match(result.stderr, /local changes/);
  assert.equal(git(source, 'rev-parse', 'HEAD'), expected);
  git(source, 'checkout', '--', 'package.json');
  result = update('missing-ref'); assert.notEqual(result.status, 0);
  assert.equal(git(source, 'rev-parse', 'HEAD'), expected);
});

test('extended stable compares calendar components and excludes prereleases and peeled refs', () => {
  const tags = ['2026.9.39', 'v2026.12.32', 'v2026.12.33-beta', 'v2026.13.33',
    'v2026.11.33', 'v2026.11.35', 'v2026.12.39^{}', 'v2026.12.40', 'v2025.12.39'];
  assert.equal(extendedStable(tags.map(t => `abc\trefs/tags/${t}`).join('\n')), 'v2026.11.35');
  assert.throws(() => extendedStable('abc\trefs/tags/v2026.12.30'), /No extended-stable/);
});

test('report uses full range from a dirty shallow pin without altering its Git state', t => {
  const { project, origin, source, url, git, commit } = fixture(t);
  const manifest = (version, node, pnpm, exports) => JSON.stringify({
    version, engines: { node }, packageManager: 'pnpm@' + pnpm, exports,
  });
  const removed = 'docs/plugins/sdk-migration/removed-surfaces.md';
  const schema = 'src/state/openclaw-schema-versions.ts';
  commit('prehistory', { 'CHANGELOG.md': 'old release\n' });
  const base = commit('pin', {
    'package.json': manifest('2026.9.33', '22', '11', { './plugin-sdk/gone': 'a', './plugin-sdk/change': 'b' }),
    [removed]: 'old removal\n', [schema]: 'version = 1\n',
  });
  git(project, 'clone', '--depth=1', url, source);
  commit('notes', { 'CHANGELOG.md': 'New release\nold release\n', [removed]: 'old removal\nnew removal\n' });
  const candidate = commit('schema', {
    'package.json': manifest('2026.11.33', '24', '12', {
      './plugin-sdk/new': 'c', './plugin-sdk/change': 'd', './unrelated': 'x',
    }),
    [schema]: 'version = 2\n',
  });
  git(origin, 'tag', '-a', 'v2026.11.33', '-m', 'release');
  commit('after tag', { 'CHANGELOG.md': 'not released' });
  git(origin, 'tag', 'v2026.12.33-rc.1');
  writeFileSync(join(source, 'package.json'), '{}');
  const snapshot = () => [
    git(source, 'rev-parse', 'HEAD'), git(source, 'show-ref'), git(source, 'status', '--porcelain'),
    git(source, 'count-objects', '-v'), readFileSync(join(source, '.git/shallow'), 'utf8'),
    readFileSync(join(source, 'package.json'), 'utf8'),
  ];
  const before = snapshot();
  const update = (...args) => spawnSync(process.execPath, ['scripts/update-openclaw.mjs', ...args], {
    cwd: project, encoding: 'utf8', timeout: 15000, env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' },
  });
  const result = update('--extended-stable', '--report');
  assert.equal(result.status, 0, result.stderr);
  for (const expected of [base, candidate, 'Commits: 2', 'New release', 'new removal',
    './plugin-sdk/gone', './plugin-sdk/new', './plugin-sdk/change  "b" → "d"', 'one-way migration',
    '+version = 2', 'pnpm@11', 'pnpm@12', '{"node":"22"} → {"node":"24"}', 'peerDependencies',
    'CI Node', 'deploy/nori-updater.example.json']) assert.ok(result.stdout.includes(expected), expected);
  assert.doesNotMatch(result.stdout, /old release|old removal|not released|unrelated/);
  const same = update('--report', base);
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /Commits: 0/);
  assert.doesNotMatch(same.stdout, /one-way migration/);
  for (const args of [['--report', 'missing'], ['main', '--extended-stable'], ['main', '--typo']]) {
    assert.notEqual(update(...args).status, 0);
  }
  assert.deepEqual(snapshot(), before);
  git(source, 'checkout', '--', 'package.json');
  const applied = update('--extended-stable');
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(git(source, 'rev-parse', 'HEAD'), candidate);
});
