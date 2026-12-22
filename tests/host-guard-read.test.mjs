import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHostGuard, readBlockReason } from '../plugins/rein-host-guard/guard.mjs';

// Synthetic layout mirroring the production checkout; no real host paths or data.
const app = '/srv/nori/app';
const readProtection = {
  home: '/srv/nori',
  paths: [`${app}/runtime/openclaw/state`, `${app}/runtime/openclaw/agents`, `${app}/runtime/openclaw/logs`,
    `${app}/runtime/magpie`, `${app}/plugins`, `${app}/secrets`],
  globs: [`${app}/runtime/**/*.env`, `${app}/runtime/**/*.sqlite*`, `${app}/runtime/**/openclaw*.json*`],
  names: ['.env', '.env.*', 'SECRETs.md', 'providers.json', 'logins.json', 'openclaw*.sqlite*', 'auth-profiles.json'],
  walkablePaths: [`${app}/runtime/openclaw/media`, `${app}/runtime/seo`],
  exemptSessionKeys: ['agent:main:slack:channel:c0devel0001', 'agent:main:main'],
};
const guard = createHostGuard({ defaultCwd: `${app}/workspace`, protectedPaths: ['/etc', `${app}/plugins`], readProtection });
const channel = { agentId: 'main', sessionKey: 'agent:main:slack:channel:c0test00001:thread:1796103809.000100' };
const exec = (command, ctx = channel, extra = {}) => guard({ toolName: 'exec', params: { command, ...extra } }, ctx);
const blocked = result => result?.block === true && result.blockReason === readBlockReason;
// Timing limits catch super-linear regressions (10x and more). Shared CI runners are several times
// slower than a laptop, so the limits are relaxed there.
const budget = ms => (process.env.CI ? 4 : 1) * ms;

// Commands from the 2026-11-30 incident transcript, with synthetic paths.
const incident = [
  'grep -rn "1796103809" /srv/nori/',
  `find ${app} -name "*continuation*"`,
  `sed -n 1,120p ${app}/plugins/rein-acp/continuation.mjs`,
  `ls ${app}/runtime/openclaw/state`,
  `ls -la ../runtime/openclaw/logs`,
  `sqlite3 ${app}/runtime/openclaw/state/openclaw.sqlite "SELECT session_key, text FROM messages LIMIT 5"`,
  `cp ${app}/runtime/openclaw/state/openclaw.sqlite /tmp/openclaw-inspect.sqlite`,
  `node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/tmp/openclaw-inspect.sqlite')"`,
];
for (const command of incident)
  test(`channel session: blocks incident command ${command.slice(0, 60)}`, () => assert.ok(blocked(exec(command))));

const variants = [
  `cat ${app}/runtime/magpie/config/providers.json`,
  'cat ~/app/.env',
  'cat $HOME/app/.env.local',
  `cd ${app}/runtime/openclaw && cp state/openclaw.sqlite /tmp/x.db`,
  'cd runtime/openclaw/state; ls',
  `tar czf /tmp/s.tgz ${app}/runtime`,
  `grep -r TOKEN ${app}/runtime/lark`,
  `cat ${app}/runtime/lark/shared-gateway.env`,
  `cat ${app}/runtime/backups/x/openclaw.json`,
  `cat ${app}/runtime/openclaw/rein-acp/task-summaries.sqlite`,
  `less ${app}/SECRETs.md`,
  `cat ${app}/secrets/api.txt`,
  `python3 -c "print(open('${app}/runtime/openclaw/agents/main/agent/auth-profiles.json').read())"`,
  'find . -name ".env*"',
  `cat ${app}/runtime/openclaw/state/../../../.env`,
  'cat logins.json',
  // Wildcards, braces and mid-word quotes.
  `ls -la ${app}/runtime/openclaw/*`,
  `ls ${app}/runtime/openclaw/{state,logs}`,
  `cat ${app}/runtime/lark/*.env`,
  `ls ${app}/runtime/**/*.sqlite`,
  `tail ${app}/runtime/openclaw/lo*/gateway.log`,
  `ls "$HOME"/app/runtime/openclaw/state`,
  `ls "${app}"/runtime/openclaw/state`,
  // Repository contents through git.
  `cd ${app} && git grep -n continuation`,
  `git -C ${app} grep -n continuation`,
  `git -C ${app} log -p -- plugins`,
  `git -C ${app} show HEAD:plugins/rein-acp/continuation.mjs`,
  // The inherited environment and the gateway journal.
  'env',
  'env | grep -i token',
  'printenv REIN_API_TOKEN',
  'cat /proc/self/environ',
  'export -p',
  'sudo journalctl -u nori-slack --since -1h',
];
for (const command of variants)
  test(`channel session: blocks ${command.slice(0, 60)}`, () => assert.ok(blocked(exec(command))));

const allowed = [
  'printf NORI_OK',
  'date',
  'python3 -c "import calendar; print(calendar.monthcalendar(2027, 2))"',
  'ls -la',
  `ls ${app}`,
  `ls ${app}/runtime/openclaw`,
  `node ${app}/workspace/skills/nori-seo/scripts/collect.mjs --config ${app}/runtime/seo/config.json --status`,
  `python3 ${app}/workspace/skills/nori-oci-ops/scripts/oci_status.py --section host`,
  `cat ${app}/runtime/openclaw/media/inbound/report.pdf`,
  `grep -rn TODO ${app}/workspace/skills/nori-seo`,
  'git status',
  'node -e "console.log(process.env.TZ)"',
  'echo $HOME',
  'env TZ=America/Los_Angeles date',
  'set -euo pipefail; date',
  `find ${app}/runtime/openclaw/media/inbound -name "*.pdf"`,
  `ls -R ${app}/runtime/openclaw/media`,
  `find ${app}/runtime/seo -name "*.json"`,
  `ls ${app}/runtime/openclaw/media/inbound/*.pdf`,
  'ls ~/projects/*',
  'git log --oneline -5',
  'git diff HEAD~1 -- src',
];
for (const command of allowed)
  test(`channel session: allows ${command.slice(0, 60)}`, () => assert.equal(exec(command), undefined));

test('working directory inside protected state is refused; recursive walk from an ancestor too', () => {
  assert.ok(blocked(exec('ls', channel, { workdir: `${app}/runtime/openclaw/state` })));
  assert.ok(blocked(exec('grep -rn foo .', channel, { workdir: app })));
  assert.equal(exec('cat README.md', channel, { workdir: app }), undefined);
});

test('a tree walk is judged by its operands, not by an unrelated working directory', () => {
  for (const command of ['find /tmp/task -type f', `rg TODO ${app}/workspace/skills`, `cd ${app}/workspace/skills && rg TODO`])
    assert.equal(exec(command, channel, { workdir: app }), undefined, command);
  for (const command of ['rg continuation', 'grep -rn continuation .', `cd ${app} && rg continuation`, 'find . -name "*.sqlite"'])
    assert.ok(blocked(exec(command, channel, { workdir: app })), command);
  assert.equal(exec(`cd ${app} && find /tmp/task -type f`), undefined);
});

test('file tools: read, write, edit, ls and apply_patch on protected paths are refused', () => {
  for (const toolName of ['read', 'write', 'edit', 'ls'])
    assert.ok(blocked(guard({ toolName, params: { path: `${app}/runtime/openclaw/state/openclaw.sqlite` } }, channel)), toolName);
  assert.ok(blocked(guard({ toolName: 'read', params: { file_path: `${app}/plugins/rein-acp/continuation.mjs` } }, channel)));
  assert.ok(blocked(guard({ toolName: 'read', params: { path: '~/app/.env' } }, channel)));
  assert.ok(blocked(guard({ toolName: 'pdf', params: { pdfs: ['/tmp/a.pdf', `${app}/secrets/x.pdf`] } }, channel)));
  assert.ok(blocked(guard({ toolName: 'apply_patch', params: { input: `*** Begin Patch\n*** Add File: ${app}/runtime/magpie/config/logins.json\n+{}\n*** End Patch` } }, channel)));
  assert.equal(guard({ toolName: 'read', params: { path: `${app}/workspace/skills/nori-task-loop/SKILL.md` } }, channel), undefined);
  assert.equal(guard({ toolName: 'read', params: { path: `${app}/runtime/openclaw/plugin-skills/slack/SKILL.md` } }, channel), undefined);
  assert.equal(guard({ toolName: 'write', params: { path: '/tmp/mondays.txt', content: 'cat .env' } }, channel), undefined);
});

test('existing project folders named plugins/ or secrets/ are not production paths', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rein-read-guard-')));
  try {
    const project = join(root, 'app/workspace/projects/site');
    for (const dir of ['plugins', 'secrets', 'src']) mkdirSync(join(project, dir), { recursive: true });
    writeFileSync(join(project, 'plugins/seo.js'), '');
    const local = createHostGuard({ defaultCwd: join(root, 'app/workspace'), protectedPaths: ['/etc'],
      readProtection: { paths: [join(root, 'app/plugins'), join(root, 'app/secrets'), join(root, 'app/runtime/openclaw/state')] } });
    const run = command => local({ toolName: 'exec', params: { command, workdir: project } }, channel);
    for (const command of ['cat plugins/seo.js', 'cat ./plugins/seo.js', 'git add plugins/seo.js src/index.ts', 'ls secrets'])
      assert.equal(run(command), undefined, command);
    assert.equal(local({ toolName: 'read', params: { path: 'plugins/seo.js', workdir: project } }, channel), undefined);
    // New files inside the project's own plugins/ and secrets/ folders are project files too.
    for (const command of ['touch plugins/analytics.js', 'cat > plugins/x.js <<EOF\nx\nEOF', 'mkdir -p plugins/auth && touch plugins/auth/index.ts', 'mkdir -p secrets/dev'])
      assert.equal(run(command), undefined, command);
    assert.equal(local({ toolName: 'write', params: { path: 'plugins/vue-query.ts', workdir: project } }, channel), undefined);
    // A relative path whose first segment does not exist under the base still reaches the checkout.
    assert.ok(blocked(run('ls runtime/openclaw/state')));
    const bare = join(root, 'app/workspace/projects/bare');
    mkdirSync(bare, { recursive: true });
    assert.ok(blocked(local({ toolName: 'exec', params: { command: 'cat plugins/rein-acp/continuation.mjs', workdir: bare } }, channel)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('git commands that print a repository containing protected paths are refused', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rein-read-guard-git-')));
  try {
    const checkout = join(root, 'app');
    for (const dir of ['.git', 'plugins/rein-acp', 'workspace', 'runtime/openclaw/state']) mkdirSync(join(checkout, dir), { recursive: true });
    const project = join(root, 'dev/site');
    mkdirSync(join(project, '.git'), { recursive: true });
    const local = createHostGuard({ defaultCwd: join(checkout, 'workspace'), protectedPaths: ['/etc'],
      readProtection: { paths: [join(checkout, 'plugins'), join(checkout, 'runtime/openclaw/state')] } });
    const run = (command, workdir) => local({ toolName: 'exec', params: { command, ...(workdir ? { workdir } : {}) } }, channel);
    for (const command of ['git log -p -3', 'git show HEAD', 'git diff HEAD~10', 'git archive HEAD | tar -x -C /tmp/copy',
      `git -C ${checkout} diff 4b825dc642cb6eb9a060e54bf8d69288fbee4904 HEAD`, `git -C ${checkout} format-patch --stdout HEAD~5`,
      `git --git-dir=${checkout}/.git grep x`, 'git grep -n docs', `git -C ${checkout} grep -n config`, 'git stash show -p', 'git stash list -p'])
      assert.ok(blocked(run(command)), command);
    for (const command of ['git archive --format=tar.gz -o /tmp/src.tgz HEAD', 'git log -p --oneline -5', 'git log --stat -p',
      'git diff --stat --patch', 'git log --format=%B -p', 'git stash show -p --stat', 'git show --oneline HEAD',
      'git show --format=%H HEAD', 'git log --patch-with-stat', 'git log --cc', 'git log -U3', 'git format-patch --stat -1 --stdout'])
      assert.ok(blocked(run(command)), command);
    for (const command of ['git status', 'git log --oneline -5', 'git diff --stat HEAD~3', 'git show --name-only HEAD', 'git branch -a',
      'git show -s HEAD', 'git show --no-patch HEAD', 'git diff --quiet', 'git diff --exit-code', 'git log --format=%H -3',
      'echo "use git diff to review"', "cat > ci.sh <<'EOF'\nif ! git diff --quiet; then exit 1; fi\nEOF",
      "cat > notes.md <<'EOF'\nrun: git show\nEOF"])
      assert.equal(run(command), undefined, command);
    // Patch-like options of non-diff subcommands are not content, here or in a new project.
    for (const command of ['git commit -m "fix"', 'git commit -s -m x', 'git commit -c HEAD', 'git push -u origin main',
      'git fetch -p', 'git pull -p', 'git tag -m v1 v1', 'git merge -m x feat', 'git branch -m a b', 'git cherry-pick -m 1 abc',
      'git diff --dirstat', 'git diff --raw', 'git stash push -m wip', 'git stash -u',
      'mkdir -p projects/new && cd projects/new && git init && git add . && git commit -m "Initial commit"',
      'git clone https://example.org/site3.git && cd site3 && git push -u origin main'])
      assert.equal(run(command), undefined, command);
    // After cd into another repository, relative paths and -C resolve there.
    mkdirSync(join(project, 'plugins'), { recursive: true });
    writeFileSync(join(project, 'plugins/a.js'), '');
    for (const command of [`cd ${project} && cat plugins/a.js`, `cd ${project} && mkdir -p plugins/new`,
      `git -C ${project} show HEAD:plugins/a.js`, `cd ${join(root, 'dev')} && git -C site diff`])
      assert.equal(run(command), undefined, command);
    assert.ok(blocked(run(`cd ${project} && cat ${checkout}/plugins/rein-acp/x.mjs`)));
    for (const command of ['git log -p -3', 'git show HEAD', 'git diff', 'git grep -n TODO'])
      assert.equal(run(command, project), undefined, `project: ${command}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a search pattern naming an existing file is not taken for a path operand', () => {
  for (const command of [`cd ${app} && grep -rn config`, `cd ${app} && rg -n docs`, `cd ${app} && find -name config`])
    assert.ok(blocked(exec(command)), command);
});

test('environment dumps in other spellings are refused; launching with env still works', () => {
  for (const command of ['export', 'declare', 'typeset -x', 'compgen -e', 'bash -c env', "sh -c 'env'", 'echo `env`',
    'ps eww -p 1234', 'ps auxe', 'systemctl --user show-environment', 'systemctl show nori-slack -p Environment',
    'systemctl show nori-slack', 'env -u FOO', 'e\\nv'])
    assert.ok(blocked(exec(command)), command);
  for (const command of ['sudo -u nobody env', 'env --', 'env 2>&1 | grep KEY', 'sudo -E env', 'sudo -i env', 'sudo -u x -E env',
    '/usr/bin/env', 'command env', 'bash -lc env'])
    assert.ok(blocked(exec(command)), command);
  for (const command of ['env -- node app.js', 'sudo -u x env PATH=/usr/bin ls', '/usr/bin/env node app.js', 'sudo -E npm install',
    'env -u FOO node app.js', 'env -i PATH=/usr/bin date', 'ps -ef', 'ps aux', 'export FOO=1 && date',
    'systemctl show nori-slack -p ActiveState', 'set -e'])
    assert.equal(exec(command), undefined, command);
});

test('character classes, escapes, sequences and many brace groups still name the path', () => {
  for (const command of [`ls ${app}/runtime/openclaw/[s]tate`, `cat ${app}/.en[v]`, `cat ${app}/plugin[s]/rein-acp/continuation.mjs`,
    `ls ${app}/runtime/openclaw/sta\\te`, `cat ${app}/.e\\nv`, `ls ${app}/runtime/openclaw/{state..state}`,
    `${'f{a,b} '.repeat(10)}ls ${app}/runtime/openclaw/{state,x}`])
    assert.ok(blocked(exec(command)), command);
  assert.equal(exec('mkdir -p src/{a,b} && jq \'{a: .b}\' x.json && awk \'{print $1}\' y'), undefined);
});

test('pathological input stays fast', () => {
  const minified = Array.from({ length: 12000 }, (_, i) => `a${i}(b);c|d&e`).join('');
  for (const command of ['git ' + '--a=b '.repeat(40) + '!', 'git ' + '-C -C '.repeat(40) + '!',
    'sudo ' + '-u '.repeat(40) + 'x', `echo "sudo ${'-C '.repeat(40)}"`, 'env ' + '-u '.repeat(40),
    `cat > dist/app.min.js <<'EOF'\n${minified}\nEOF`, `node -e '${minified}'`,
    'echo ' + 'grep '.repeat(20000), 'echo ' + 'cp '.repeat(30000), 'echo ' + 'systemctl '.repeat(10000),
    '{' + ','.repeat(50000), '{' + '.'.repeat(50000), 'echo ' + '{a,'.repeat(20000), '['.repeat(100000),
    'sudo -'.repeat(17000), 'export -'.repeat(12000)]) {
    const started = performance.now();
    exec(command);
    assert.ok(performance.now() - started < budget(1000), `${command.slice(0, 20)} ${Math.round(performance.now() - started)} ms`);
  }
  const blob = Buffer.alloc(100_000, 7).toString('base64').replace(/(.{76})/g, '$1/').slice(0, 140_000);
  const started = performance.now();
  assert.equal(exec(`echo '${blob}' | base64 -d > /tmp/logo.png`), undefined);
  assert.ok(performance.now() - started < budget(2000), `blob ${Math.round(performance.now() - started)} ms`);
  const deep = `cat ${'a/'.repeat(10000)}x`;
  assert.equal(exec(deep), undefined);
  // Long scripts with many cd lines, and long whitespace runs, stay bounded.
  for (const script of [
    Array.from({ length: 200 }, (_, i) => `cd packages/pkg${i} && npm test && cd ../..`).join('\n'),
    Array.from({ length: 300 }, (_, i) => `cd d${i}/sub && make`).join('\n'),
    Array.from({ length: 20000 }, (_, i) => `cd d${i}/e && ls`).join('\n'),
    `echo a${'\n'.repeat(200000)}b`,
    Array.from({ length: 200 }, () => 'ab/'.repeat(1300)).join(' '),
  ]) {
    const started = performance.now();
    exec(script);
    assert.ok(performance.now() - started < budget(1500), `${script.slice(0, 30)} ${Math.round(performance.now() - started)} ms`);
  }
  // Large inputs that previously multiplied work: brace groups across spellings, ancestor
  // fan-out from a deep workdir, and repeated git calls after a long cd chain.
  const script = Array.from({ length: 9000 }, (_, i) => `echo "line ${i}" \\ [0-9] 'q'`).join('\n');
  const deepWorkdir = '/srv/nori/' + Array.from({ length: 40 }, (_, i) => `l${i}`).join('/');
  for (const [command, extra] of [
    [`mkdir -p out/{a,b,c} && cp app.{js,map} out/ && cat > run.sh <<'EOF'\n${script}\n{x,y} {p,q} {m,n}\nEOF`, {}],
    [Array.from({ length: 60000 }, (_, i) => `d${i}/x`).join(' '), { workdir: deepWorkdir }],
    [Array.from({ length: 40000 }, (_, i) => `git show; cd z${i};`).join(' '), {}],
  ]) {
    const started = performance.now();
    exec(command, channel, extra);
    assert.ok(performance.now() - started < budget(1500), `${command.slice(0, 24)} ${Math.round(performance.now() - started)} ms`);
  }
  const heredocs = [Array.from({ length: 20000 }, (_, i) => `line ${i} some words here`).join('\n'),
    Array.from({ length: 20000 }, (_, i) => `{"a":${i},"b":"v${i}"}`).join('\n')];
  for (const body of heredocs) {
    const started = performance.now();
    assert.equal(exec(`cat > /tmp/out.txt <<'EOF'\n${body}\nEOF`), undefined);
    assert.ok(performance.now() - started < budget(3000), `${Math.round(performance.now() - started)} ms`);
  }
});

test('distinct deep operands from a real deep workdir stay bounded; absurd workdirs are refused', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'rein-read-guard-deep-')));
  try {
    const workdir = join(root, ...Array.from({ length: 13 }, (_, i) => `l${i}`));
    mkdirSync(workdir, { recursive: true });
    const local = createHostGuard({ defaultCwd: workdir, protectedPaths: ['/etc', `${app}/plugins`], readProtection });
    for (const command of [
      'rm ' + Array.from({ length: 8000 }, (_, i) => `x${i}` + '/a'.repeat(60)).join(' '),
      'cat ' + Array.from({ length: 4000 }, (_, i) => `q${i}` + '/b'.repeat(120)).join(' '),
      Array.from({ length: 50000 }, (_, i) => `git -C x${i} show;`).join(' '),
      Array.from({ length: 8000 }, (_, i) => `git -C x${i}` + '/a'.repeat(60) + ' show;').join(' '),
    ]) {
      const heap = process.memoryUsage().heapUsed;
      const started = performance.now();
      assert.equal(local({ toolName: 'exec', params: { command, workdir } }, channel), undefined);
      assert.ok(performance.now() - started < budget(1500), `${command.slice(0, 16)} ${Math.round(performance.now() - started)} ms`);
      assert.ok(process.memoryUsage().heapUsed - heap < 200e6, `${command.slice(0, 16)} heap`);
    }
    // A deletion with more distinct literal operands than can be checked is refused.
    assert.match(local({ toolName: 'exec', params: { command: 'rm ' + Array.from({ length: 25000 }, (_, i) => `x${i}`).join(' '), workdir } }, channel).blockReason, /distinct literal operands/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  for (const workdir of ['/a'.repeat(200000), '/x'.repeat(200)])
    assert.match(guard({ toolName: 'exec', params: { command: 'ls', workdir } }, channel).blockReason, /working directory/);
  assert.match(guard({ toolName: 'exec', params: { command: 'ls', workdir: '/x'.repeat(200) } },
    { sessionKey: 'agent:main:main' }).blockReason, /working directory/);
});

test('string arrays in shell tool arguments are checked', () => {
  assert.ok(blocked(guard({ toolName: 'process', params: { action: 'send-keys', sessionId: 's1', keys: [`cat ${app}/.env`, 'Enter'] } }, channel)));
  assert.ok(blocked(guard({ toolName: 'message', params: { action: 'send', media: `${app}/runtime/openclaw/state/openclaw.sqlite` } }, channel)));
  assert.equal(guard({ toolName: 'message', params: { action: 'send', media: 'https://example.org/a.png', message: 'see .env docs' } }, channel), undefined);
  assert.equal(guard({ toolName: 'image', params: { image: 'https://example.org/a.png' } }, channel), undefined);
});

test('calls dispatched through tool_call or dispatch_action are checked as the inner tool', () => {
  for (const toolName of ['tool_call', 'dispatch_action']) {
    for (const id of ['read', 'openclaw:core:read'])
      assert.ok(blocked(guard({ toolName, params: { id, args: { path: `${app}/runtime/openclaw/state/openclaw.sqlite` } } }, channel)), `${toolName} ${id}`);
    assert.ok(blocked(guard({ toolName, params: { id: 'exec', args: { command: `cp ${app}/runtime/openclaw/state/openclaw.sqlite /tmp/x` } } }, channel)), toolName);
    assert.ok(blocked(guard({ toolName, params: { id: 'openclaw:core:exec', args: { command: 'printenv' } } }, channel)), toolName);
    assert.equal(guard({ toolName, params: { id: 'exec', args: { command: 'date' } } }, channel), undefined);
    assert.equal(guard({ toolName, params: { id: 'read', args: { path: `${app}/workspace/skills/nori-task-loop/SKILL.md` } } }, channel), undefined);
    // Exempt sessions are exempt through the dispatcher too; the deletion guard still applies there.
    const dev = { agentId: 'main', sessionKey: 'agent:main:slack:channel:c0devel0001:thread:1' };
    assert.equal(guard({ toolName, params: { id: 'read', args: { path: `${app}/runtime/openclaw/state/openclaw.sqlite` } } }, dev), undefined);
    assert.match(guard({ toolName, params: { id: 'exec', args: { command: `rm -rf ${app}/plugins` } } }, dev).blockReason, /deletion/);
    assert.equal(guard({ toolName, params: { id: 'exec', args: 'not an object' } }, channel), undefined);
  }
});

test('process input is checked like a command', () => {
  assert.ok(blocked(guard({ toolName: 'process', params: { action: 'write', sessionId: 's1', data: `cat ${app}/.env\n` } }, channel)));
  assert.equal(guard({ toolName: 'process', params: { action: 'poll', sessionId: 's1' } }, channel), undefined);
});

test('exempt development and operator sessions keep full access; others fail closed', () => {
  const command = `cp ${app}/runtime/openclaw/state/openclaw.sqlite /tmp/inspect.sqlite`;
  for (const sessionKey of ['agent:main:slack:channel:c0devel0001:thread:1796103809.000100',
    'agent:main:slack:channel:C0DEVEL0001', 'agent:main:main', 'agent:main:main:thread:x'])
    assert.equal(exec(command, { agentId: 'main', sessionKey }), undefined, sessionKey);
  for (const ctx of [
    { agentId: 'main', sessionKey: 'agent:main:slack:channel:c0devel00012:thread:1' },
    { agentId: 'main', sessionKey: 'agent:main:subagent:3f1c' },
    { agentId: 'main', sessionKey: 'agent:main:cron:9d40dd44' },
    { agentId: 'main', sessionKey: 'agent:main:feishu:group:oc_x' },
    { agentId: 'main' },
    undefined,
  ]) assert.ok(blocked(exec(command, ctx)), JSON.stringify(ctx));
});

test('deletion guard still applies in exempt sessions and runs first', () => {
  const dev = { agentId: 'main', sessionKey: 'agent:main:slack:channel:c0devel0001' };
  assert.match(exec(`rm -rf ${app}/plugins`, dev).blockReason, /deletion/);
  assert.match(exec(`rm -rf ${app}/plugins`).blockReason, /deletion/);
});

test('deletion overlap semantics are unchanged for a root protected path', () => {
  const rootOnly = createHostGuard({ defaultCwd: '/srv/nori/work', protectedPaths: ['/'] });
  assert.equal(rootOnly({ toolName: 'exec', params: { command: 'rm -rf /tmp/x' } }), undefined);
  assert.equal(rootOnly({ toolName: 'exec', params: { command: 'rm -rf /' } })?.block, true);
});

test('without readProtection the guard keeps its deletion-only behaviour', () => {
  const legacy = createHostGuard({ defaultCwd: '/srv/nori/work', protectedPaths: ['/etc'] });
  assert.equal(legacy({ toolName: 'exec', params: { command: `cat ${app}/.env` } }, channel), undefined);
  assert.equal(legacy({ toolName: 'read', params: { path: `${app}/runtime/openclaw/state/openclaw.sqlite` } }, channel), undefined);
});

test('rejects relative protected paths and path-shaped names', () => {
  assert.throws(() => createHostGuard({ defaultCwd: '/w', protectedPaths: ['/etc'], readProtection: { paths: ['runtime/openclaw'] } }), /absolute/);
  assert.throws(() => createHostGuard({ defaultCwd: '/w', protectedPaths: ['/etc'], readProtection: { names: ['a/b'] } }), /basenames/);
});

// #396: the development channel is exempt from diagnostic read protection, but credentials stay unreadable everywhere.
test('credential protection applies to exempt sessions too, while diagnostics stay readable there', async () => {
  const { credentialBlockReason } = await import('../plugins/rein-host-guard/guard.mjs');
  const credentials = { paths: ['/srv/nori/.ssh', '/srv/nori/.config/gh', `${app}/secrets`, `${app}/runtime/magpie`],
    globs: [`${app}/runtime/**/*.env`, `${app}/runtime/**/*.key`, `${app}/runtime/**/*.json`, `${app}/runtime/**/*.json.*`, `${app}/runtime/**/*.sqlite*`],
    names: ['.env', '.env.local', 'providers.json', 'auth-profiles.json', 'openclaw.json', 'openclaw.json.*'],
    walkablePaths: [`${app}/runtime/openclaw/logs`, `${app}/runtime/openclaw/media`] };
  const withCredentials = createHostGuard({ defaultCwd: `${app}/workspace`, protectedPaths: ['/etc'], readProtection: { ...readProtection, credentials } });
  const development = { agentId: 'main', sessionKey: 'agent:main:slack:channel:c0devel0001:thread:1.2' };
  const refused = result => result?.block === true && result.blockReason === credentialBlockReason;
  for (const [toolName, params] of [
    ['exec', { command: 'cat ~/.ssh/id_ed25519' }], ['exec', { command: 'cat /srv/nori/.config/gh/hosts.yml' }],
    ['exec', { command: `cat ${app}/.env` }], ['exec', { command: 'printenv' }], ['exec', { command: 'cat /proc/self/environ' }],
    ['exec', { command: `grep -r TOKEN ${app}/secrets` }], ['read', { path: `${app}/runtime/lark/shared.env` }],
    ['read', { path: '/srv/nori/.config/gh/hosts.yml' }], ['read', { path: `${app}/runtime/magpie/config/providers.json` }],
    // The gateway configuration holds gateway.auth.token; its backups and candidates carry the same values.
    ['read', { path: `${app}/runtime/openclaw/openclaw.json` }], ['exec', { command: `cat ${app}/runtime/openclaw/openclaw.json.last-good` }],
    ['exec', { command: `jq . ${app}/runtime/openclaw/config-backups/openclaw.json.before-p3-20261201PST` }],
    ['read', { path: `${app}/runtime/director-acp-production/candidate.json` }], ['read', { path: '/srv/nori/elsewhere/openclaw.json' }],
    ['exec', { command: `sqlite3 ${app}/runtime/openclaw/state/openclaw.sqlite .dump` }], ['exec', { command: `grep -r token ${app}/runtime` }],
    // Printing the gh token without naming its file.
    ['exec', { command: 'gh auth token' }], ['exec', { command: 'echo $(gh auth token)' }], ['exec', { command: 'gh auth status --show-token' }],
    ['exec', { command: 'gh auth status -t' }], ['exec', { command: 'printf "host=github.com\n" | git credential fill' }]]) {
    assert.ok(refused(withCredentials({ toolName, params }, development)), `${toolName} ${JSON.stringify(params)}`);
    assert.ok(refused(withCredentials({ toolName, params }, channel)), `ordinary channel: ${toolName} ${JSON.stringify(params)}`);
  }
  // Ordinary repository work, including pushing with the configured key, is not a credential read.
  for (const command of ['git clone git@github.com:example/site.git /srv/nori/dev-checkouts/site', 'git push -u origin codex/add-person',
    'gh auth status', 'gh pr view 12 --json state', 'gh api user --jq .login',
    'gh pr create --title "Add a person" --body "Checks: validate, lint, test"', 'npm run validate:people', 'cat .env.example'])
    assert.equal(withCredentials({ toolName: 'exec', params: { command, workdir: '/srv/nori/dev-checkouts/site' } }, development), undefined, command);
  // The development session keeps its diagnostic exemption for runtime state that is not a credential,
  // including the gateway journal and unit properties.
  for (const command of ['journalctl -u nori-slack -n 50', 'sudo journalctl -u nori-slack --since "10 min ago"', 'systemctl show nori-slack',
    `grep -rn "dispatch_action" ${app}/runtime/openclaw/logs`, `tail -n 100 ${app}/runtime/openclaw/logs/gateway.log`])
    assert.equal(withCredentials({ toolName: 'exec', params: { command } }, development), undefined, command);
  assert.ok(refused(withCredentials({ toolName: 'exec', params: { command: 'systemctl show-environment' } }, development)));
  assert.equal(withCredentials({ toolName: 'read', params: { path: `${app}/runtime/openclaw/logs/gateway.log` } }, development), undefined);
  assert.ok(blocked(withCredentials({ toolName: 'read', params: { path: `${app}/runtime/openclaw/logs/gateway.log` } }, channel)));
  // Without a credentials section the guard behaves as before.
  assert.equal(guard({ toolName: 'exec', params: { command: 'cat ~/.ssh/id_ed25519' } }, development), undefined);
  assert.equal(guard({ toolName: 'exec', params: { command: 'gh auth token' } }, development), undefined);
});

// A scheduled job's own state under runtime/ (AI news configuration, editions and ledgers) can be
// carved out of the credential globs without exposing its sibling backups or named credentials.
test('credential glob exceptions cover only the listed job state', async () => {
  const { credentialBlockReason } = await import('../plugins/rein-host-guard/guard.mjs');
  const news = `${app}/runtime/ai-news`;
  const credentials = { paths: [`${app}/secrets`], globs: [`${app}/runtime/**/*.env`, `${app}/runtime/**/*.json`, `${app}/runtime/**/*.json.*`],
    names: ['.env', 'openclaw.json', 'openclaw.json.*'],
    globExceptPaths: [`${news}/config.json`, `${news}/state`, `${news}/editions`] };
  const guard = createHostGuard({ defaultCwd: `${app}/workspace`, protectedPaths: ['/etc'], readProtection: { ...readProtection, credentials } });
  const cron = { agentId: 'main', sessionKey: 'agent:main:cron:6c0222c1-192d-4679-8f1b-d29d506f1ccb:run:e05c1b32' };
  const refused = result => result?.block === true && result.blockReason === credentialBlockReason;
  const script = `python3 ${news}/skills/ai-news/scripts/news.py`;
  for (const [toolName, params] of [
    ['read', { path: `${news}/config.json` }], ['read', { path: `${news}/state/delivery/daily-2026-12-07.json` }],
    ['read', { path: `${news}/state/snapshots/daily-2026-12-07-abc.json` }],
    ['write', { path: `${news}/editions/daily-2026-12-07/draft.json` }],
    ['exec', { command: `cat ${news}/editions/daily-2026-12-07/snapshot.json` }],
    ['exec', { command: `${script} publish --config ${news}/config.json --snapshot ${news}/editions/daily-2026-12-07/snapshot.json --draft ${news}/editions/daily-2026-12-07/draft.json --send` }],
    ['exec', { command: `cd ${news} && ${script} preview --snapshot editions/daily-2026-12-07/snapshot.json --draft editions/daily-2026-12-07/draft.json --output-dir editions/daily-2026-12-07/preview` }]])
    assert.equal(guard({ toolName, params }, cron), undefined, `${toolName} ${JSON.stringify(params)}`);
  for (const [toolName, params] of [
    // Gateway configuration backups beside the job state stay credentials.
    ['read', { path: `${news}/backups/20261116T112307Z/discord-catalog-prod.json` }],
    ['read', { path: `${news}/backups/20261116T112307Z/openclaw.json` }],
    ['exec', { command: `cat ${news}/state/../backups/20261116T112307Z/discord-catalog-prod.json` }],
    // Names and fixed paths still apply inside an exception; the exception is not a prefix match.
    ['read', { path: `${news}/state/.env` }], ['read', { path: `${news}/editions/openclaw.json.bak` }],
    // Only JSON is excepted: other credential globs still match inside the listed directories.
    ['read', { path: `${news}/state/prod.env` }], ['exec', { command: `cat ${news}/editions/daily/x.json.1` }],
    ['read', { path: `${news}/config.json.bak` }], ['read', { path: `${news}/state-copy/delivery.json` }],
    // An exception is not walkable: tree walks there stay refused.
    ['exec', { command: `grep -r token ${news}/state` }], ['exec', { command: `cat ${news}/editions/*/draft.json` }],
    ['read', { path: `${app}/runtime/openclaw/openclaw.json.last-good` }]])
    assert.ok(refused(guard({ toolName, params }, cron)), `${toolName} ${JSON.stringify(params)}`);
  assert.throws(() => createHostGuard({ defaultCwd: '/w', protectedPaths: ['/etc'],
    readProtection: { credentials: { globs: ['/r/**/*.json'], globExceptPaths: ['runtime/ai-news'] } } }), /absolute/);
  // An entry that would switch the globs off, or that is not a literal path, is rejected at load.
  for (const entry of ['/', `${app}/runtime`, `${app}/runtime/ai-news/state/..`, `${app}/runtime/ai-news/state/`,
    `${app}/runtime/ai-news/*`, `${app}/runtime/./ai-news`, '/srv/elsewhere/state'])
    assert.throws(() => createHostGuard({ defaultCwd: '/w', protectedPaths: ['/etc'],
      readProtection: { credentials: { globs: [`${app}/runtime/**/*.json`], globExceptPaths: [entry] } } }), /globExceptPaths/, entry);
  // A symlinked entry that resolves to the glob directory (or outside it) is rejected too.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'guard-except-')));
  try {
    mkdirSync(join(root, 'runtime', 'job'), { recursive: true });
    symlinkSync(join(root, 'runtime'), join(root, 'runtime', 'job', 'state'));
    assert.throws(() => createHostGuard({ defaultCwd: '/w', protectedPaths: ['/etc'], readProtection: { credentials: {
      globs: [`${root}/runtime/**/*.json`], globExceptPaths: [`${root}/runtime/job/state`] } } }), /globExceptPaths/);
    mkdirSync(join(root, 'runtime', 'job', 'editions'));
    assert.doesNotThrow(() => createHostGuard({ defaultCwd: '/w', protectedPaths: ['/etc'], readProtection: { credentials: {
      globs: [`${root}/runtime/**/*.json`], globExceptPaths: [`${root}/runtime/job/editions`] } } }));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('shell special parameters are not wildcards, but real wildcards still are', () => {
  const runtimeCwd = { workdir: `${app}/runtime/openclaw` };
  for (const command of ['echo "EXIT=$?"', 'echo $# $$ $! ${?}', 'printf "%s" "$*" "$@"'])
    assert.equal(exec(command, channel, runtimeCwd), undefined, command);
  for (const command of ['cat ?tate/x', 'ls *', 'echo $?; cat state/*'])
    assert.ok(blocked(exec(command, channel, runtimeCwd)), command);
});

test('development can trace receipt configuration through imports and logs while other channels cannot', () => {
  const receipt = app + '/runtime/daily-agent-receipt';
  const files = ['config.json', 'sources.json', 'state', 'imports'].map(name => receipt + '/' + name);
  files.push(app + '/runtime/openclaw/media/daily-agent-receipt', app + '/runtime/discord-onboarding/config.json');
  const check = createHostGuard({ defaultCwd: app + '/workspace', protectedPaths: ['/etc'],
    readProtection: { ...readProtection, paths: [...readProtection.paths, ...files],
      credentials: { globs: [app + '/runtime/**/*.json', app + '/runtime/**/*.json.*', app + '/runtime/**/*.sqlite*'],
        names: ['openclaw.json'], globExceptPaths: files, walkablePaths: [files[2], files[3], app + '/runtime/openclaw/logs'] } } });
  const base = readProtection.exemptSessionKeys[0];
  for (const sessionKey of [base, base + ':thread:100.01', base + 'x', channel.sessionKey, undefined]) {
    const trusted = sessionKey === base || sessionKey === base + ':thread:100.01';
    for (const command of [`cat ${files[0]} ${files[1]}`, `ls ${files[2]}`, `cat ${files[3]}/acp.json`,
      `cat ${files[4]}/day/report.json`, `cat ${files[5]}`, `rg receipt ${app}/runtime/openclaw/logs`,
      'journalctl -u nori-slack -n 10', `cat ${app}/plugins/rein-acp/cron-diagnostics.mjs`])
      assert.equal(Boolean(check({ toolName: 'exec', params: { command } }, { sessionKey })?.block), !trusted, command);
    for (const path of [files[0] + '.bak', receipt + '/rollback/config.json', app + '/runtime/openclaw/openclaw.json',
      app + '/runtime/openclaw/state/openclaw.sqlite'])
      assert.ok(check({ toolName: 'read', params: { path } }, { sessionKey })?.block, path);
  }
});

test('trusted main Slack development can query GitHub and inspect the checkout root', () => {
  const check = createHostGuard({ defaultCwd: app + '/workspace', protectedPaths: [app + '/runtime'],
    readProtection: { ...readProtection, credentials: { paths: [app + '/secrets', '/srv/nori/.config/gh'],
      globs: [app + '/runtime/**/*.json'], names: ['.env'] } } });
  const base = readProtection.exemptSessionKeys[0];
  const run = (command, sessionKey) => check({ toolName: 'dispatch_action', params: {
    id: 'openclaw:core:exec', args: { command: 'cd ' + app + ' && ' + command } } }, { sessionKey });
  for (const command of [
    String.raw`gh pr list --state merged --limit 20 --json number,title,mergedAt,url,labels --jq '.[] | "\(.number)\t\(.mergedAt)\t\(.title)\t\(.url)"'`,
    `git rev-parse --is-shallow-repository && git log --oneline --all | wc -l && ls docs/agent 2>/dev/null && ls | head -30 && find . -maxdepth 3 -iname 'CHANGELOG*' -not -path './node_modules/*' -not -path './vendor/*' 2>/dev/null`,
    "gh pr checks 12 --json name,state --jq '.[] | .state'",
    "gh api repos/{owner}/{repo}/pulls --jq '.[0].title'",
    "gh run list --json name | jq -r '.[]? | .name'",
    'git show HEAD', 'git diff', 'git grep TODO', 'rg TODO .',
    "find . -name '*'", "find . -maxdepth 2 -iname '*.md'", 'rg -ni TODO .', 'find . -name README.md',
  ]) {
    for (const key of [base, base + ':thread:1.2']) assert.equal(run(command, key), undefined, command);
    for (const key of [base + 'x', base + ':other', channel.sessionKey, 'agent:main:main', undefined])
      assert.ok(run(command, key)?.block, command + ' ' + key);
  }
  for (const command of ['gh pr list; gh auth token', "gh pr list --jq '.[]' && cat .env", 'printenv',
    'git show HEAD && cat ~/.config/gh/hosts.yml', 'rg TODO ./runtime', 'find ./secrets', 'rg --no-ignore TOKEN .',
    'rg -un TOKEN .', 'rg -nu TOKEN .', 'rg -iun TOKEN .', 'rg -Ln TOKEN .',
    "find . -name '*' && cat *", "cat *; find . -name '*'", "find . -iname '.*' | cat .*",
    "find . -name '*' *", "rg TODO . && echo -name '*' && cat *",
    'find . -exec cat {} +', 'tar cf /tmp/a.tar .', 'find . && tar cf /tmp/a.tar .', 'find . && cat .*',
    "gh pr list --jq '.[]' && cat .[0]", 'cat .*', `rm -rf ${app}/runtime`])
    assert.ok(run(command, base)?.block, command);
});
