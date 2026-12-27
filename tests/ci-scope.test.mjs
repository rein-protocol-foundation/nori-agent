import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyChanges, changedPaths, pluginReviewSummary, requiredChecksPass } from '../scripts/ci-scope.mjs';

const none = {
  standalone: false, plugins: false, loader: false, proposals: false, host: false, skills: false, settlement: false,
  director: false, cmo: false, slack: false, partnership: false, routing: false, isolation: false,
};
const standalone = { ...none, standalone: true };
const plugins = { ...none, plugins: true };
const all = Object.fromEntries(Object.keys(none).map(key => [key, true]));

test('ordinary Nori changes run standalone tests without fetching OpenClaw', () => {
  for (const path of [
    'scripts/cmo-weekly-updates.mjs', 'scripts/lib/weekly-layout.mjs', 'plugins/rein-cmo/reporting.mjs',
    'deploy/cmo-growth/collect.py', 'tests/cmo-growth.test.mjs', 'web/dashboard/main.js',
    'scripts/agent-browser.mjs', '.github/workflows/browser.yml', 'new-runtime/file.mjs',
  ]) assert.deepEqual(classifyChanges([path]), standalone, path);
});

test('SDK tests and new packages get the SDK without opting into every gateway', () => {
  for (const path of [
    'tests/activity-rehearsal.test.mjs', 'tests/slack-participation-review.test.mjs', 'tests/slack-text-window.test.mjs',
    'tests/plugin.test.mjs', 'tests/task-continuation-sqlite.test.mjs', 'tests/new-native.test.mjs',
    'plugins/future-plugin/index.ts', 'packages/future-library/index.mjs', 'pnpm-lock.yaml',
  ]) assert.deepEqual(classifyChanges([path]), plugins, path);
});

test('select the matching gateway and merge the impact of concurrent changes', () => {
  // #471 and #470 touch the host runtime. #469 also edits the partnership verifier.
  assert.deepEqual(classifyChanges(['plugins/rein-cmo/weekly-status.mjs']), { ...plugins, cmo: true });
  const growth = ['plugins/rein-cmo/runtime.mjs', 'tests/cmo-growth.test.mjs', 'deploy/cmo-growth/collect.py'];
  assert.deepEqual(classifyChanges(growth), { ...plugins, cmo: true });
  assert.deepEqual(classifyChanges(['plugins/rein-cmo/index.mjs', 'packages/querit-client/index.mjs',
    'pnpm-lock.yaml', 'scripts/verify-cmo-native.mjs']), { ...plugins, cmo: true });
  assert.deepEqual(classifyChanges([...growth, 'scripts/verify-partnership-workflow.mjs']),
    { ...plugins, cmo: true, partnership: true });
  assert.deepEqual(classifyChanges(['plugins/rein-acp/task-loop.mjs']), { ...plugins, director: true, slack: true });
  assert.deepEqual(classifyChanges(['tests/fixtures/slack-task-loop.ts']), { ...plugins, settlement: true, slack: true });
  assert.deepEqual(classifyChanges(['plugins/rein-ai-news/index.mjs']), { ...plugins, loader: true });
  assert.deepEqual(classifyChanges(['plugins/rein-operations/index.ts']), { ...plugins, loader: true, proposals: true, director: true });
  assert.deepEqual(classifyChanges(['plugins/rein-host-guard/index.ts']), { ...plugins, host: true });
  assert.deepEqual(classifyChanges(['scripts/verify-workspace-skills.mjs']), { ...plugins, skills: true });
});

test('native plugin loader covers each registration and the MCP fixture independently of proposals', () => {
  for (const path of [
    'plugins/rein-member-introductions/index.ts', 'plugins/rein-member-introductions/openclaw.plugin.json',
    'plugins/rein-tool-bridge/bridge.mjs', 'plugins/rein-tool-bridge/openclaw.plugin.json',
    'tests/fixtures/tool-bridge-mcp.mjs', 'scripts/verify-plugin.mjs',
  ]) assert.deepEqual(classifyChanges([path]), { ...plugins, loader: true }, path);
  assert.deepEqual(classifyChanges(['scripts/verify-proposal-tools.mjs']), { ...plugins, proposals: true });
});

test('routing and isolation have independent triggers and shared fixtures', () => {
  for (const path of ['scripts/verify-router-split.mjs', 'config/subscription-router.example.json',
    'tests/fixtures/scoped-routing-gateway.ts', 'tests/magpie-ui-native.test.mjs']) {
    assert.deepEqual(classifyChanges([path]), { ...plugins, routing: true }, path);
  }
  assert.deepEqual(classifyChanges(['plugins/rein-router/runtime.mjs']),
    { ...plugins, routing: true, slack: true, partnership: true });
  assert.deepEqual(classifyChanges(['packages/isolation-core/scope.mjs']), { ...plugins, isolation: true });
  assert.deepEqual(classifyChanges(['templates/community-agents.md', 'tests/fixtures/native-owner-scope.ts']),
    { ...plugins, isolation: true });
});

test('shared runtime, pin, workflow and manual runs select all native checks', () => {
  for (const path of [
    'vendor/openclaw', '.gitmodules', 'package.json', 'pnpm-workspace.yaml', 'scripts/runtime-env.mjs',
    'scripts/ci-scope.mjs', 'scripts/ci-tests.mjs', '.github/workflows/openclaw.yml',
    '.github/actions/setup-openclaw/action.yml', '.github/actions/checkout-openclaw/action.yml',
  ]) assert.deepEqual(classifyChanges(['docs/guide.md', path]), all, path);
  assert.deepEqual(classifyChanges([], { full: true }), all);
});

test('documentation and assistant configuration skip runtime work with exact path boundaries', () => {
  const paths = [
    'README.md', 'docs/agent/reference/setup.md', 'assets/brand/logo.png', 'workspace/skills/demo/SKILL.md',
    '.codex/agents/implementation.toml', '.claude/settings.json', '.opencode/plugins/local.ts',
    'opencode.json', 'opencode.jsonc',
  ];
  assert.deepEqual(classifyChanges(paths), none);
  for (const path of ['.claude-runtime/index.ts', '.opencode-runtime/index.ts', 'opencode.jsonc.ts',
    'config/opencode.json', 'scripts/opencode.json']) {
    assert.deepEqual(classifyChanges([...paths, path]), standalone, path);
  }
  assert.deepEqual(classifyChanges([...paths, 'vendor/openclaw']), all);
  assert.deepEqual(classifyChanges(paths, { full: true }), all);
});

test('required gate rejects failed, cancelled or unexpectedly skipped selected checks', () => {
  const results = { changes: 'success', standalone: 'skipped', prepare: 'skipped', plugins: 'success', routing: 'skipped', isolation: 'skipped' };
  assert.equal(requiredChecksPass(plugins, results), true);
  const portable = { ...results, standalone: 'success', plugins: 'skipped' };
  assert.equal(requiredChecksPass(standalone, portable), true);
  assert.equal(requiredChecksPass(standalone, { ...portable, standalone: 'skipped' }), false);
  assert.equal(requiredChecksPass({ ...standalone, cmo: true }, portable), false);
  assert.equal(requiredChecksPass({}, { ...results, plugins: 'skipped' }), false);
  assert.equal(requiredChecksPass(none, { ...results, prepare: 'skipped', plugins: 'skipped' }), true);
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    assert.equal(requiredChecksPass(plugins, { ...results, plugins: result }), false);
    assert.equal(requiredChecksPass(plugins, { ...results, changes: result }), false);
    for (const name of ['standalone', 'prepare', 'plugins', 'routing', 'isolation']) {
      const complete = { changes: 'success', standalone: 'success', prepare: 'success', plugins: 'success', routing: 'success', isolation: 'success' };
      assert.equal(requiredChecksPass(all, { ...complete, [name]: result }), false, `${name}: ${result}`);
    }
  }
  assert.equal(requiredChecksPass(none, { ...results, prepare: 'success', plugins: 'skipped' }), false);
  assert.equal(requiredChecksPass(plugins, { ...results, prepare: 'failure' }), false);
  assert.equal(requiredChecksPass(all, results), false);
  assert.equal(requiredChecksPass(all, { changes: 'success', standalone: 'success', prepare: 'success', plugins: 'success', routing: 'success', isolation: 'success' }), true);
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

test('workflow output is a single boolean map and a missing base runs everything', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'nori-ci-event-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const event = join(cwd, 'event.json');
  const output = join(cwd, 'output');
  writeFileSync(event, JSON.stringify({ pull_request: { base: { sha: '' }, head: { sha: 'HEAD' } } }));
  for (const name of ['pull_request', 'workflow_dispatch']) {
    writeFileSync(output, '');
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/ci-scope.mjs', import.meta.url))], {
      cwd, stdio: 'pipe', env: { ...process.env, GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: event,
        GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(cwd, 'summary') },
    });
    assert.equal(readFileSync(output, 'utf8'), `scope=${JSON.stringify(all)}\n`);
  }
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

test('delegated result contract changes exercise the CMO, director and Slack callers', () => {
  for (const path of ['packages/reply-presentation/task-result.mjs', 'plugins/rein-reply-presentation/delegated-replies.mjs'])
    assert.deepEqual(classifyChanges([path]), { ...plugins, director: true, slack: true, cmo: true });
});
