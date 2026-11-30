import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyChanges, changedPaths, pluginReviewSummary, requiredChecksPass } from '../scripts/ci-scope.mjs';

const none = { plugins: false, routing: false, isolation: false };
const plugins = { plugins: true, routing: false, isolation: false };
const all = { plugins: true, routing: true, isolation: true };

test('ordinary Nori tools and reply guards avoid unrelated native integrations', () => {
  for (const path of [
    'plugins/rein-operations/index.ts', 'plugins/rein-operations/openclaw.plugin.json',
    'plugins/rein-operations/community-tools.ts', 'plugins/rein-operations/vote-reply-guard.ts',
    'tests/plugin.test.mjs', 'tests/vote-reply-guard.test.mjs', 'scripts/verify-plugin.mjs',
    'workspace/skills/rein-community-discovery/SKILL.md',
  ]) {
    assert.deepEqual(classifyChanges([path]), path.endsWith('.md') ? none : plugins, path);
  }
});

test('routing changes select routing; shared libraries fail safe to both native suites', () => {
  assert.deepEqual(classifyChanges(['plugins/rein-router/runtime.mjs']), { ...plugins, routing: true });
  assert.deepEqual(classifyChanges(['plugins/rein-router/magpie.lock.json']), { ...plugins, routing: true });
  for (const path of ['packages/isolation-core/scope.mjs', 'packages/isolation-core/package.json', 'packages/future-library/index.mjs']) {
    assert.deepEqual(classifyChanges([path]), all, path);
  }
});

test('upstream, CI, dependencies, native fixtures and unknown code fail safe to full coverage', () => {
  for (const path of [
    'vendor/openclaw', '.gitmodules', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
    'scripts/runtime-env.mjs', 'scripts/ci-scope.mjs', '.github/workflows/openclaw.yml',
    '.github/actions/setup-openclaw/action.yml', 'tests/fixtures/scoped-routing-gateway.ts',
    'tests/magpie-ui-native.test.mjs', 'plugins/future-plugin/index.ts', 'new-runtime/file.mjs',
    'config/subscription-router.example.json',
  ]) assert.deepEqual(classifyChanges([path]), all, path);
  assert.deepEqual(classifyChanges([], { full: true }), all);
});

test('documentation avoids runtime setup and combined changes retain all selected coverage', () => {
  assert.deepEqual(classifyChanges(['README.md', 'docs/agent/reference/setup.md', 'assets/brand/logo.png']), none);
  assert.deepEqual(classifyChanges(['docs/agent/reference/setup.md', 'plugins/rein-operations/community-tools.ts']), plugins);
  assert.deepEqual(classifyChanges(['plugins/rein-operations/community-tools.ts', 'vendor/openclaw']), all);
  assert.deepEqual(classifyChanges(['scripts/agent-browser.mjs', '.github/workflows/browser.yml']), plugins);
});

test('Codex-only PRs skip runtime suites without suppressing mixed changes or manual runs', () => {
  // PR #62: development agent configuration and its verification records.
  const paths = [
    '.codex/agents/implementation.toml', '.codex/agents/routine.toml', '.codex/config.toml',
    'AGENTS.md', 'docs/agent/verification/implementation-and-deployment-zh.md', 'docs/agent/verification/implementation-and-deployment.md',
  ];
  assert.deepEqual(classifyChanges(paths), none);
  assert.deepEqual(classifyChanges([...paths, 'plugins/rein-operations/index.ts']), plugins);
  assert.deepEqual(classifyChanges([...paths, 'plugins/rein-router/runtime.mjs']), { ...plugins, routing: true });
  for (const path of ['vendor/openclaw', '.github/workflows/openclaw.yml', 'package.json', '.codex-runtime/index.mjs']) {
    assert.deepEqual(classifyChanges([...paths, path]), all, path);
  }
  assert.deepEqual(classifyChanges(paths, { full: true }), all);
});

test('Claude Code and OpenCode configuration skips runtime suites with exact path boundaries', () => {
  const paths = [
    '.claude/settings.json', '.claude/settings.local.json', '.claude/agents/reviewer.md',
    'CLAUDE.md', 'CLAUDE.local.md', '.opencode/opencode.json', '.opencode/package.json',
    '.opencode/plugins/local.ts', 'opencode.json', 'opencode.jsonc',
  ];
  for (const path of paths) {
    assert.deepEqual(classifyChanges([path]), none, path);
    assert.deepEqual(classifyChanges([path, 'plugins/rein-operations/index.ts']), plugins, path);
    assert.deepEqual(classifyChanges([path, 'vendor/openclaw']), all, path);
    assert.deepEqual(classifyChanges([path], { full: true }), all, path);
  }
  for (const path of [
    '.claude-runtime/index.ts', '.opencode-runtime/index.ts', 'opencode.jsonc.ts',
    'config/opencode.json', 'scripts/opencode.json',
  ]) assert.deepEqual(classifyChanges([path]), all, path);
});

test('required gate rejects failed, cancelled or unexpectedly skipped selected checks', () => {
  const results = { changes: 'success', prepare: 'skipped', plugins: 'success', routing: 'skipped', isolation: 'skipped' };
  assert.equal(requiredChecksPass(plugins, results), true);
  assert.equal(requiredChecksPass(none, { ...results, prepare: 'skipped', plugins: 'skipped' }), true);
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    assert.equal(requiredChecksPass(plugins, { ...results, plugins: result }), false);
    assert.equal(requiredChecksPass(plugins, { ...results, changes: result }), false);
    for (const name of ['prepare', 'plugins', 'routing', 'isolation']) {
      const complete = { changes: 'success', prepare: 'success', plugins: 'success', routing: 'success', isolation: 'success' };
      assert.equal(requiredChecksPass(all, { ...complete, [name]: result }), false, `${name}: ${result}`);
    }
  }
  assert.equal(requiredChecksPass(none, { ...results, prepare: 'success', plugins: 'skipped' }), false);
  assert.equal(requiredChecksPass(plugins, { ...results, prepare: 'failure' }), false);
  assert.equal(requiredChecksPass(all, results), false);
  assert.equal(requiredChecksPass(all, { changes: 'success', prepare: 'success', plugins: 'success', routing: 'success', isolation: 'success' }), true);
});

test('git diff includes deletions, both sides of renames, and uses the PR merge base', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'rein-ci-scope-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'ci@example.invalid');
  git('config', 'user.name', 'CI fixture');
  mkdirSync(join(cwd, 'plugins/rein-router'), { recursive: true });
  mkdirSync(join(cwd, 'docs'));
  writeFileSync(join(cwd, 'plugins/rein-router/runtime.mjs'), 'synthetic fixture\n');
  git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('mv', 'plugins/rein-router/runtime.mjs', 'docs/moved.md');
  git('commit', '-qm', 'rename');
  const head = git('rev-parse', 'HEAD');
  assert.deepEqual(changedPaths(base, head, { cwd }).sort(), ['docs/moved.md', 'plugins/rein-router/runtime.mjs']);
  assert.equal(classifyChanges(changedPaths(base, head, { cwd })).routing, true);
  git('checkout', '-q', '--detach', base);
  writeFileSync(join(cwd, 'base-only.mjs'), 'synthetic base advance\n');
  git('add', '.'); git('commit', '-qm', 'base advanced');
  const advancedBase = git('rev-parse', 'HEAD');
  assert.deepEqual(changedPaths(advancedBase, head, { cwd, pullRequest: true }).sort(), ['docs/moved.md', 'plugins/rein-router/runtime.mjs']);
  assert.throws(() => changedPaths('0'.repeat(40), head, { cwd }), /Missing base/);
});

test('review summary groups direct edits independently of CI selection', () => {
  const summary = pluginReviewSummary(['packages/isolation-core/scope.mjs', 'plugins/new/README.md',
    'plugins/new/index.ts', 'docs/agent/reference/setup.md', 'plugins/untrusted\n`name/index.ts']);
  assert.match(summary, /plugins\/new` \(2\)/);
  assert.match(summary, /packages\/isolation-core` \(1\)/);
  assert.match(summary, /plugins\/untrusted%0A%60name/);
  assert.match(summary, /其他变更路径数: 1/);
  assert.match(pluginReviewSummary(['config/example.json']), /None/);
  assert.match(pluginReviewSummary(undefined), /Diff unavailable/);
});

test('the bilingual plugin map links every package directory', () => {
  const map = readFileSync(new URL('../docs/human/plugin-map.md', import.meta.url), 'utf8');
  for (const entry of readdirSync(new URL('../plugins/', import.meta.url), { withFileTypes: true })) {
    if (entry.isDirectory()) assert.ok(map.includes(`[${entry.name}](../../plugins/${entry.name}/`), entry.name);
  }
  for (const entry of readdirSync(new URL('../packages/', import.meta.url), { withFileTypes: true })) {
    if (entry.isDirectory()) assert.ok(map.includes(`(../../packages/${entry.name}/`), entry.name);
  }
});
