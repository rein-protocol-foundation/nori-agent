import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { posix } from 'node:path';
import { requiresSdk } from './ci-tests.mjs';

// Changes to the pin, build and selector itself exercise every branch of CI.
const shared = [
  'vendor/openclaw', 'vendor/openclaw/**', '.gitmodules', 'package.json', 'pnpm-workspace.yaml',
  '.github/workflows/openclaw.yml', '.github/actions/{checkout,setup}-openclaw/**',
  'scripts/{ci-scope,ci-tests,ci-openclaw-source,runtime-env,openclaw,init-local,update-openclaw}.mjs',
];

// Match every consumer of shared inputs. Both gateway fixtures build a router
// fragment with Slack scheduling. The settlement fixture uses the Slack model.
const trust = 'packages/slack-trust/**';
const delegated = ['packages/reply-presentation/{task-result.mjs,package.json}', 'plugins/rein-reply-presentation/**'];
const gateway = ['plugins/rein-{router,slack-scheduling}/**', 'packages/router-config/**', 'scripts/router-split-config.mjs'];
const operations = ['plugins/rein-operations/**', 'packages/foundation-backend/**', 'config/operations.*'];
const probes = {
  loader: [
    ...operations, 'plugins/rein-{ai-news,member-introductions,tool-bridge}/**',
    'scripts/verify-plugin.mjs', 'tests/fixtures/tool-bridge-mcp.mjs',
  ],
  proposals: [...operations, 'scripts/verify-proposal-tools.mjs'],
  host: [trust, 'plugins/rein-host-guard/**', 'scripts/verify-host-guard.mjs'],
  skills: ['scripts/verify-workspace-skills.mjs'],
  settlement: ['scripts/verify-acp-yield-settle.mjs', 'tests/fixtures/slack-task-loop.ts'],
  director: [
    ...delegated, trust, 'plugins/rein-{acp,operations}/**', 'packages/foundation-backend/**',
    'scripts/verify-director-acp.mjs', 'tests/fixtures/director-acp-native.ts',
  ],
  cmo: [
    ...delegated, trust, 'plugins/rein-cmo/{index,runtime,slack-authority,search,weekly-status,marketing-status,manual-post}.mjs',
    'plugins/rein-cmo/{openclaw.plugin,package}.json', 'plugins/rein-querit-search/**',
    'packages/querit-client/**', 'scripts/{configure-cmo,install-cmo-cron,verify-cmo-native}.mjs',
    'tests/fixtures/cmo-native-*',
  ],
  slack: [
    ...gateway, ...delegated, trust, 'plugins/rein-acp/**', 'scripts/verify-slack-task-loop.mjs',
    'tests/fixtures/slack-task-loop*', 'config/slack-task-loop.*',
  ],
  partnership: [
    ...gateway, trust, 'plugins/rein-partnership/**', 'scripts/verify-partnership-workflow.mjs',
    'tests/fixtures/partnership-workflow.*', 'config/partnership-workflow.*',
  ],
  routing: [
    ...gateway, trust, 'plugins/rein-slack-participation/**', 'packages/foundation-backend/**',
    'scripts/{*magpie*,*subscription*,router-*,verify-router-*,verify-scoped-routing,nori-usage-sources,probe-discord-routing}.mjs',
    'config/{subscription-router,nori-usage-sources}.*', 'evals/subscription-*',
    'tests/fixtures/{magpie-*,scoped-routing*,bailian-*,quota-*,usage-admission*}',
    'tests/{bailian-*,magpie-ui,nori-usage}-native.test.mjs',
  ],
  isolation: [
    'packages/isolation-core/**', 'scripts/*community-{workspace,session-memory,gateway,state}*.mjs',
    'scripts/probe-native-owner-scope.mjs', 'tests/fixtures/{native-owner-scope,community-*}',
    'templates/community-agents.md',
  ],
};

export function classifyChanges(paths, { full = false } = {}) {
  const scope = { standalone: full, plugins: full };
  for (const name of Object.keys(probes)) scope[name] = full;
  for (const path of paths) {
    const matches = pattern => posix.matchesGlob(path, pattern);
    if (shared.some(matches)) return classifyChanges([], { full: true });
    if (/^\.(codex|claude|opencode)\//.test(path) || /^opencode\.jsonc?$/.test(path)) continue;
    if (/^(docs\/|assets\/)/.test(path) || ['LICENSE', '.gitignore'].includes(path)) continue;
    if (path.endsWith('.md') && path !== 'templates/community-agents.md') continue;
    scope.standalone = true;
    for (const [name, patterns] of Object.entries(probes)) {
      if (patterns.some(matches)) scope[name] = true;
    }
    // New packages get SDK tests by default. CMO business logic uses injected
    // host methods, with the native boundary covered by the cmo patterns above.
    if (requiresSdk(path) || path === 'tests/agent-creation.test.mjs' || path === 'pnpm-lock.yaml' ||
        matches('tests/fixtures/{*.ts,*native*,sqlite-flow-binding.mjs}') ||
        matches('scripts/*{openclaw,gateway}*') ||
        (matches('{plugins,packages}/**') && !matches('plugins/rein-cmo/**'))) {
      scope.plugins = true;
    }
  }
  scope.plugins ||= Object.keys(probes).some(name => scope[name]);
  // Full runs also exercise the no-submodule job in an independent checkout.
  if (scope.plugins) scope.standalone = full;
  return scope;
}

export function changedPaths(base, head = 'HEAD', { pullRequest = false, cwd } = {}) {
  if (!/^[a-f0-9]{40,64}$/i.test(base) || /^0+$/.test(base)) throw new Error('Missing base commit');
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const from = pullRequest ? git(['merge-base', base, head]).trim() : base;
  // Disable rename detection so both the deleted and added paths select coverage.
  return git(['diff', '--name-only', '--no-renames', '-z', from, head, '--']).split('\0').filter(Boolean);
}

// Count changed paths, including the old and new paths of a move.
export function pluginReviewSummary(paths) {
  const lines = ['## Plugin impact / 插件影响', ''];
  if (!paths) {
    lines.push('Diff unavailable or manual run. Inspect the PR files. / 无差异数据或为手动运行，请检查 PR 文件。');
    return lines.join('\n') + '\n';
  }
  const counts = new Map();
  let outside = 0;
  for (const path of paths) {
    // Plugins and shared libraries (packages/) are both reviewable packages.
    const match = /^(plugins|packages)\/([^/]+)\//.exec(path);
    const key = match && `${match[1]}/${match[2]}`;
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    else outside++;
  }
  lines.push('Directly changed directories (path count) / 直接改动目录（路径数）', '');
  for (const key of [...counts.keys()].sort()) {
    // Render arbitrary Git directory names as inert text in the Actions summary.
    const [root, name] = key.split('/');
    lines.push(`- \`${root}/${encodeURIComponent(name)}\` (${counts.get(key)})`);
  }
  if (!counts.size) lines.push('- None / 无');
  lines.push('', `Other changed paths / 其他变更路径数: ${outside}`,
    'Review shared callers, configuration and tests for indirect impact. / 请检查共用调用方、配置与测试的间接影响。');
  return lines.join('\n') + '\n';
}

export function requiredChecksPass(scope, results) {
  if (results.changes !== 'success' || !scope) return false;
  if (Object.keys(classifyChanges([])).some(name => typeof scope[name] !== 'boolean')) return false;
  if (!scope.plugins && Object.keys(probes).some(name => scope[name])) return false;
  const sharedPreparation = scope.routing || scope.isolation;
  if (results.prepare !== (sharedPreparation ? 'success' : 'skipped')) return false;
  return ['standalone', 'plugins', 'routing', 'isolation'].every(name =>
    scope[name] ? results[name] === 'success' : results[name] === 'skipped');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  let scope;
  let paths;
  try {
    if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
      scope = classifyChanges([], { full: true });
    } else {
      const pr = process.env.GITHUB_EVENT_NAME === 'pull_request';
      paths = changedPaths(pr ? event.pull_request.base.sha : event.before, pr ? event.pull_request.head.sha : 'HEAD', { pullRequest: pr });
      scope = classifyChanges(paths);
    }
  } catch (error) {
    console.warn(`Change detection unavailable; running all checks: ${error.message}`);
    scope = classifyChanges([], { full: true });
  }
  appendFileSync(process.env.GITHUB_OUTPUT, `scope=${JSON.stringify(scope)}\n`);
  console.log(scope);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `${pluginReviewSummary(paths)}\n## Selected CI coverage / CI 测试范围\n\n${Object.entries(scope).map(([name, selected]) => `- ${name}: ${selected ? 'run / 运行' : 'skip / 跳过'}`).join('\n')}\n`);
  }
}
