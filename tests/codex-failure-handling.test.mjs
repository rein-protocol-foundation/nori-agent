import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { classifyAcpOutcome } from '../plugins/rein-acp/acp-failure.mjs';
import { externalActions, resultLinks, silentActionNotice, silentFinal, validateDevelopmentTurns } from '../plugins/rein-acp/development-turns.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';

// The development Codex report from the 2026-12-12 retry (synthetic copy of its wording; no member data).
const ENVIRONMENT_REPORT = 'The GitHub CLI has no authenticated session, and the public GitHub requests failed DNS resolution. ' +
  'The required `$HOME/dev-checkouts` directory is also absent, and this process cannot create it. **Blocked before branch creation. No PR was opened.**';

const channel = 'CDEVELOP1', senderId = 'UMEMBER01', thread = '100.01';
const threadKey = `agent:main:slack:channel:${channel.toLowerCase()}:thread:${thread}`;
const base = { channel: { channelId: 'CTEST001', accountId: 'default', agentId: 'main' }, additionalChannelIds: [channel],
  harnessAgentId: 'codex', cwd: '/srv/pilot' };
const human = (runId = 'run-1') => ({ trigger: 'user', agentId: 'main', accountId: 'default', channel: 'slack', chatId: channel, senderId,
  runId, sessionId: 's', sessionKey: threadKey });
const wake = (runId = 'wake-1', sessionKey = threadKey) => ({ agentId: 'main', runId, sessionId: 's', sessionKey,
  inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } });
const call = (ctx, toolName, params = {}) => [{ toolName, params }, { ...ctx, toolCallId: 'c',
  ...(ctx.trigger ? { requester: { channel: 'slack', accountId: 'default', senderId } } : {}) }];
const said = text => [{ role: 'assistant', content: [{ type: 'text', text }] }];

function loop(config = base, extra = {}) {
  const notices = [];
  const runtime = createTaskLoop({ config, authorize: async () => true, notifyThread: async notice => { notices.push(notice); }, ...extra });
  return { runtime, notices };
}

test('a failed development Codex run is classified as an environment or a task-level cause', () => {
  const environment = classifyAcpOutcome({ status: 'succeeded', report: ENVIRONMENT_REPORT });
  assert.equal(environment.category, 'environment');
  assert.deepEqual(environment.signals, ['github_auth', 'network', 'filesystem']);
  assert.match(environment.administratorFix.join(' '), /--sync-gh.*INITIAL_AGENT_MODE=agent-full-access.*danger-full-access.*\/var\/lib\/nori-codex-development\/home/s);
  for (const report of ['fatal: could not read Username for https://github.com: terminal prompts disabled; blocked',
    'curl: (6) Could not resolve host: api.github.com. Stopped.', 'mkdir: cannot create directory: Permission denied'])
    assert.equal(classifyAcpOutcome({ status: 'succeeded', report })?.category, 'environment', report);
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report: 'Tests failed: 2 failing tests in people.test.ts; no PR opened.' }).category, 'task');
  assert.equal(classifyAcpOutcome({ status: 'failed' }).category, 'task');
  assert.deepEqual(classifyAcpOutcome({ status: 'succeeded', terminalOutcome: 'blocked', report: 'Requirements are ambiguous.' }).signals, ['native_blocked']);
  // A finished deliverable is not a failure, even when its report mentions a retried DNS hiccup.
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report: 'Opened https://github.com/o/r/pull/7 after one DNS retry failed. 12 tests passed.' }), undefined);
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report: 'Opened https://github.com/o/r/pull/7. All checks pass.' }), undefined);
});

test('external actions, result links and silent finals are recognized', () => {
  assert.deepEqual(externalActions('cd /x && git push -u origin codex/add'), ['git push']);
  assert.deepEqual(externalActions('git -C /x push'), ['git push']);
  assert.deepEqual(externalActions('gh pr create --fill && gh pr merge 3 --squash'), ['gh pr']);
  assert.deepEqual(externalActions('sleep 45; gh pr checks 62; gh pr view 62; git status; git log'), []);
  assert.deepEqual(externalActions('npx vercel deploy --prod'), ['deployment']);
  assert.deepEqual(externalActions(undefined), []);
  assert.deepEqual(resultLinks({ content: [{ text: 'https://github.com/o/r/pull/62.' }] }), ['https://github.com/o/r/pull/62']);
  assert.equal(silentFinal(said('NO_REPLY')), true);
  assert.equal(silentFinal(said('  ')), true);
  assert.equal(silentFinal(said('PR 已建好：https://github.com/o/r/pull/62')), false);
  assert.equal(silentFinal([{ role: 'assistant', content: [{ type: 'toolCall', name: 'exec' }] }]), false);
  assert.equal(silentFinal([]), false);
  assert.match(silentActionNotice({ actions: ['git push'], links: [] }), /没有记录到相关链接/);
});

test('wake turns in a development thread get their own small host tool budget', async () => {
  assert.deepEqual(validateDevelopmentTurns(undefined), { completionCheck: 'answered', hostToolCalls: 6, wakeHostToolCalls: 2 });
  assert.equal(validateDevelopmentTurns({ wakeHostToolCalls: 0 }).wakeHostToolCalls, 0);
  assert.throws(() => validateDevelopmentTurns({ wakeHostToolCalls: 65 }), /rein_development_turns_invalid/);
  const { runtime } = loop();
  const ctx = wake();
  await runtime.beforeAgentRun({}, ctx);
  assert.equal(runtime.turnKind(ctx.runId), 'native');
  for (let index = 0; index < 2; index++)
    assert.equal(await runtime.beforeToolCall(...call(ctx, 'exec', { command: 'gh pr view 62' })), undefined);
  // Non-host tools (status, review) stay available.
  assert.equal(await runtime.beforeToolCall(...call(ctx, 'tool_search', { query: 'x' })), undefined);
  const refused = await runtime.beforeToolCall(...call(ctx, 'exec', { command: 'npm test' }));
  assert.equal(refused.block, true);
  assert.match(refused.blockReason, /wake budget.*does not take over repository work.*failureAnalysis.*outcome=continue.*outcome=blocked/s);
  // A dispatched host call counts once.
  const dispatched = wake('wake-2');
  await runtime.beforeAgentRun({}, dispatched);
  for (let index = 0; index < 2; index++) {
    assert.equal(await runtime.beforeToolCall(...call(dispatched, 'dispatch_action', { id: 'openclaw:core:read', args: { path: 'a' } })), undefined);
    assert.equal(await runtime.beforeToolCall(...call(dispatched, 'read', { path: 'a' })), undefined);
  }
  assert.equal((await runtime.beforeToolCall(...call(dispatched, 'read', { path: 'a' }))).block, true);
  // The interactive request budget is unchanged.
  const person = human();
  await runtime.beforeAgentRun({}, person);
  for (let index = 0; index < 6; index++)
    assert.equal(await runtime.beforeToolCall(...call(person, 'exec', { command: 'ls' })), undefined);
  // Other sessions (cron, other channels) keep native behavior, and 0 turns the wake cap off.
  const cron = wake('cron-1', 'agent:main:cron:daily');
  await runtime.beforeAgentRun({}, cron);
  for (let index = 0; index < 5; index++) assert.equal(await runtime.beforeToolCall(...call(cron, 'exec', { command: 'ls' })), undefined);
  const off = loop({ ...base, developmentTurns: { completionCheck: 'answered', hostToolCalls: 6, wakeHostToolCalls: 0 } }).runtime;
  await off.beforeAgentRun({}, ctx);
  for (let index = 0; index < 5; index++) assert.equal(await off.beforeToolCall(...call(ctx, 'exec', { command: 'ls' })), undefined);
});

test('a silent final reply after a push or pull request gets a notice in the original thread', async () => {
  const pushed = async (runtime, ctx) => {
    await runtime.afterToolCall({ toolName: 'exec', params: { command: 'git push -u origin codex/x' }, result: { content: [{ text: 'ok' }] } }, ctx);
    await runtime.afterToolCall({ toolName: 'dispatch_action', params: { id: 'openclaw:core:exec', args: { command: 'gh pr create --fill' } },
      result: { content: [{ text: 'https://github.com/o/r/pull/62' }] } }, ctx);
  };
  // A completed command is still useful evidence if Main fails before it can answer.
  for (const [extra, end] of [
    [{}, { success: true, messages: said('NO_REPLY') }],
    [{}, { success: false, messages: said('NO_REPLY'), error: 'private transport error' }],
    [{ unreportedChildLinks: async () => { throw Error('private lookup error'); } }, { success: false }],
  ]) {
    const { runtime, notices } = loop(base, extra);
    const ctx = wake();
    await runtime.beforeAgentRun({}, ctx);
    await pushed(runtime, ctx);
    await runtime.agentEnd(end, ctx);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].channelId, channel); assert.equal(notices[0].thread, thread);
    const { text } = notices[0];
    assert.match(text, /git push、gh pr.*https:\/\/github\.com\/o\/r\/pull\/62.*处理经过.*未完成.*下一步.*避免重复执行/s);
    assert.match(text, end.success ? /没有返回完整的工作报告/ : /主流程中断/);
    assert.doesNotMatch(text, /NO_REPLY|private|子任务未完成/);
  }
  // A terminal report owned by the continuation transport or a visible answer needs no duplicate.
  for (const [extra, end] of [[{ reportedInRun: () => true }, { success: true, messages: said('NO_REPLY') }],
    [{ reportedInRun: () => true }, { success: false, messages: said('NO_REPLY') }],
    [{}, { success: true, messages: said('PR: https://github.com/o/r/pull/62') }]]) {
    const { runtime, notices } = loop(base, extra);
    const ctx = wake();
    await runtime.beforeAgentRun({}, ctx);
    await pushed(runtime, ctx);
    await runtime.agentEnd(end, ctx);
    assert.equal(notices.length, 0);
  }
  // A read-only run, a failed push and a session outside the development threads send nothing.
  {
    const { runtime, notices } = loop();
    const ctx = wake();
    await runtime.afterToolCall({ toolName: 'exec', params: { command: 'gh pr checks 62' }, result: {} }, ctx);
    await runtime.afterToolCall({ toolName: 'exec', params: { command: 'git push' }, error: 'rejected' }, ctx);
    await runtime.agentEnd({ success: true, messages: said('NO_REPLY') }, ctx);
    const other = wake('other', 'agent:main:slack:channel:cother0001:thread:1.1');
    await runtime.afterToolCall({ toolName: 'exec', params: { command: 'git push' }, result: {} }, other);
    await runtime.agentEnd({ success: true, messages: said('NO_REPLY') }, other);
    assert.equal(notices.length, 0);
  }
  // A wake for a child that opened a pull request without a submitted report is reported too.
  {
    const { runtime, notices } = loop(base, { unreportedChildLinks: async (runId, sessionKey) =>
      runId === 'wake-1' && sessionKey === threadKey ? ['https://github.com/o/r/pull/9'] : [] });
    const ctx = wake();
    await runtime.beforeAgentRun({}, ctx);
    await runtime.agentEnd({ success: true, messages: said('NO_REPLY') }, ctx);
    assert.equal(notices.length, 1);
    assert.match(notices[0].text, /Codex pull request.*pull\/9/s);
  }
});

test('a managed report claimed during child lookup suppresses the interrupted turn fallback', async () => {
  let claimed = false;
  const { runtime, notices } = loop(base, {
    reportedInRun: () => claimed,
    unreportedChildLinks: async () => {
      claimed = true;
      return ['https://github.com/o/r/pull/9'];
    },
  });
  const ctx = wake();
  await runtime.beforeAgentRun({}, ctx);
  await runtime.agentEnd({ success: false }, ctx);
  assert.equal(claimed, true);
  assert.deepEqual(notices, []);
});

test('the development prompt routes the dedicated Codex to its writable checkout and requires failure analysis', async () => {
  const config = { ...base, continuation: {}, developmentCodex: { channelId: channel, cwd: '/var/lib/nori-codex-development/workspace',
    sourceFile: '/x', bindingDir: '/etc/nori-codex-development/bindings', names: ['NORI_LINEAR_TOKEN'] } };
  const { runtime } = loop(config, { admitsNativeWake: ctx => ctx.inputProvenance?.sourceTool === 'background-task' });
  const person = human();
  await runtime.beforeAgentRun({}, person);
  const { prependContext } = await runtime.beforePromptBuild({}, person);
  assert.match(prependContext, /agentId="codex-development", cwd="\/var\/lib\/nori-codex-development\/workspace"/);
  assert.match(prependContext, /clone into \$HOME\/dev-checkouts\/<repository> \(its own HOME, \/var\/lib\/nori-codex-development\/home\).*gh is already logged in.*full access/s);
  assert.doesNotMatch(prependContext, /configured GitHub SSH key/);
  assert.match(prependContext, /Never end with NO_REPLY after you or a child pushed/);
  const woken = wake();
  await runtime.beforeAgentRun({}, woken);
  const review = (await runtime.beforePromptBuild({}, woken)).prependContext;
  assert.match(review, /analyze why.*failureAnalysis.*task-level cause.*outcome=continue.*environment cause.*outcome=blocked.*exact administrator fix/s);
  assert.match(review, /Never take over the child's repository work in this session\. This wake may use at most 2 host tool calls\./);
  // Without a dedicated development Codex the existing harness guidance is unchanged.
  const plain = loop().runtime;
  await plain.beforeAgentRun({}, person);
  const text = (await plain.beforePromptBuild({}, person)).prependContext;
  assert.match(text, /agentId="codex", cwd="\/srv\/pilot"/);
  assert.match(text, /configured GitHub SSH key/);
});

test('the development Codex launcher enables full access and a writable HOME, and passes no GitHub token', async t => {
  const python = spawnSync('python3', ['-c', 'import sys; print(sys.version_info >= (3, 8))'], { encoding: 'utf8' });
  if (python.status !== 0 || python.stdout.trim() !== 'True') return t.skip('python3 >= 3.8 unavailable');
  const root = await mkdtemp(join(tmpdir(), 'codex-launcher-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bindings = join(root, 'bindings');
  await mkdir(bindings);
  await writeFile(join(bindings, 'NORI_LINEAR_TOKEN'), 'synthetic-token\n', { mode: 0o640 });
  await chmod(join(bindings, 'NORI_LINEAR_TOKEN'), 0o640);
  const run = (script, ...args) => spawnSync('python3', ['-I', '-c', `
import importlib.machinery, importlib.util, json, os, sys
from pathlib import Path
from types import SimpleNamespace
loader = importlib.machinery.SourceFileLoader('launcher', sys.argv[1])
spec = importlib.util.spec_from_loader('launcher', loader)
launcher = importlib.util.module_from_spec(spec); loader.exec_module(launcher)
root = Path(sys.argv[2]); me = os.getuid(); group = os.getgid()
${script}`, join(process.cwd(), 'deploy/acp/launch-development-codex'), root, ...args], { encoding: 'utf8' });
  // Bindings must belong to another owner, so the worker account here is a different UID in the same group.
  const env = run(`
worker = SimpleNamespace(pw_uid=me + 1, pw_gid=group)
bound = launcher.bound_values(worker, root / 'bindings')
print(json.dumps(launcher.environment(worker, 'provider', bound, root)))`);
  // Without the worker's private home the launcher fails closed.
  assert.notEqual(env.status, 0);
  await mkdir(join(root, 'home'), { mode: 0o700 });
  await chmod(join(root, 'home'), 0o700);
  const full = run(`
worker = SimpleNamespace(pw_uid=me, pw_gid=group)
print(json.dumps(launcher.environment(worker, 'provider', {'NORI_LINEAR_TOKEN': 'synthetic-token\\n'}, root)))`);
  assert.equal(full.status, 0, full.stderr);
  const value = JSON.parse(full.stdout);
  assert.equal(value.INITIAL_AGENT_MODE, 'agent-full-access');
  assert.equal(value.HOME, join(root, 'home'));
  // GitHub comes from the gh login copied into HOME, never from the launcher environment.
  assert.equal(value.GH_TOKEN, undefined);
  assert.equal(value.GIT_CONFIG_COUNT, undefined);
  assert.equal(value.NORI_LINEAR_TOKEN, 'synthetic-token\n');
  assert.equal(value.GIT_TERMINAL_PROMPT, '0');
  // Bindings owned by another account in the worker group are read.
  const bound = run(`print(json.dumps(launcher.bound_values(SimpleNamespace(pw_uid=me + 1, pw_gid=group), root / 'bindings')))`);
  assert.deepEqual(JSON.parse(bound.stdout), { NORI_LINEAR_TOKEN: 'synthetic-token\n' }, bound.stderr);
  // A home owned by another account or group-writable is refused.
  assert.notEqual(run(`launcher.private_home(SimpleNamespace(pw_uid=me + 1, pw_gid=group), root)`).status, 0);
  const home = run(`print(launcher.private_home(SimpleNamespace(pw_uid=me, pw_gid=group), root))`);
  assert.equal(home.stdout.trim(), join(root, 'home'), home.stderr);
  await chmod(join(root, 'home'), 0o770);
  assert.notEqual(run(`launcher.private_home(SimpleNamespace(pw_uid=me, pw_gid=group), root)`).status, 0);
  // No bindings: the provider key stays required.
  await chmod(join(root, 'home'), 0o700);
  const plain = run(`print(json.dumps(launcher.environment(SimpleNamespace(pw_uid=me, pw_gid=group), 'provider', {}, root)))`);
  assert.equal(JSON.parse(plain.stdout).GH_TOKEN, undefined, plain.stderr);
  assert.notEqual(run(`launcher.environment(SimpleNamespace(pw_uid=me, pw_gid=group), '', {}, root)`).status, 0);
});

test('a run without task-loop turn state keeps its previous host tool behavior', async () => {
  const { runtime } = loop();
  const ctx = { agentId: 'main', runId: 'untracked', sessionKey: threadKey };
  for (let index = 0; index < 4; index++) assert.equal(await runtime.beforeToolCall(...call(ctx, 'exec', { command: 'ls' })), undefined);
});

test('review findings: a DNS topic is not a network failure, and quoted or commented commands are not actions', () => {
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report: 'Tests failed: DNS cache unit tests have two assertion failures. No PR opened.' }).category, 'task');
  assert.deepEqual(classifyAcpOutcome({ status: 'succeeded', report: 'curl: (6) Temporary failure in name resolution. Blocked.' }).signals, ['network']);
  for (const command of ["rg 'git push' README.md", 'echo "gh pr create --fill"', '# git push later\nls', 'grep -n "npm publish" docs/x.md'])
    assert.deepEqual(externalActions(command), [], command);
  assert.deepEqual(externalActions("cat > /tmp/body <<'EOF'\ngit push origin main\nEOF\ngh pr create -F /tmp/body"), ['gh pr']);
  assert.deepEqual(externalActions('GIT_SSH_COMMAND=ssh git push'), ['git push']);
  assert.deepEqual(externalActions('sudo -n systemctl restart nori-router'), ['deployment']);
});

test('the full-access apply script rewrites config.toml to danger-full-access and keeps everything else', async t => {
  const python = spawnSync('python3', ['-c', 'print(1)'], { encoding: 'utf8' });
  if (python.status !== 0) return t.skip('python3 unavailable');
  const script = (await import('node:fs')).readFileSync('deploy/acp/apply-development-codex-full-access', 'utf8');
  assert.match(script, /pgrep -u "\$WORKER"/, 'refuses while a development Codex runs');
  assert.match(script, /active runs:.*BUSY/s, 'checks for an active human run');
  assert.match(script, /rollback\.sh/);
  // Root through sudo, by owner decision: a validated drop-in with backup and rollback, and no group changes.
  assert.match(script, /visudo -cf "\$SOURCE_SUDOERS"/);
  assert.match(script, /visudo -cf "\$staged"/);
  assert.match(script, /sudo -n visudo -c >\/dev\/null/);
  assert.match(script, /rm -f "\$SUDOERS"/, 'rollback removes a drop-in this run added');
  assert.doesNotMatch(script, /usermod|gpasswd/, 'no group changes');
  const sudoers = (await import('node:fs')).readFileSync('deploy/acp/sudoers-nori-codex-development', 'utf8');
  assert.deepEqual(sudoers.split('\n').filter(line => line && !line.startsWith('#')), ['nori-codex-development ALL=(ALL) NOPASSWD: ALL']);
  const visudo = ['/usr/sbin/visudo', '/usr/bin/visudo'].find(path => (spawnSync('test', ['-x', path]).status === 0));
  if (visudo) assert.equal(spawnSync(visudo, ['-cf', 'deploy/acp/sudoers-nori-codex-development']).status, 0, 'visudo -cf');
  const edit = script.match(/sudo -n -u "\$WORKER" python3 -I - "\$CONFIG" <<'PY'\n([\s\S]*?)\nPY\n/)[1];
  const root = await mkdtemp(join(tmpdir(), 'codex-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = join(root, 'config.toml');
  await writeFile(config, ['model = "gpt-6.2-astra"', 'approval_policy = "on-request"', 'sandbox_mode = "workspace-write"', '',
    '[model_providers."pilot-openai"]', 'wire_api = "responses"', '', '[sandbox_workspace_write]', 'network_access = true', '',
    '[shell_environment_policy]', 'inherit = "all"', 'exclude = ["OPENAI_*"]', ''].join('\n'));
  const result = spawnSync('python3', ['-I', '-c', edit, config], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const text = (await import('node:fs')).readFileSync(config, 'utf8');
  assert.equal(text, ['model = "gpt-6.2-astra"', '', 'sandbox_mode = "danger-full-access"', 'approval_policy = "never"', '',
    '[model_providers."pilot-openai"]', 'wire_api = "responses"', '',
    '[shell_environment_policy]', 'inherit = "all"', 'exclude = ["OPENAI_*"]', ''].join('\n'));
});

test('the apply script shares the gateway gh login with the worker over HTTPS without printing it', async () => {
  const script = (await import('node:fs')).readFileSync('deploy/acp/apply-development-codex-full-access', 'utf8');
  assert.match(script, /--sync-gh\) MODE=sync/);
  assert.match(script, /SOURCE_GH=\/home\/ubuntu\/\.config\/gh/);
  assert.match(script, /GH_DIR="\$HOME_DIR\/\.config\/gh"/);
  assert.match(script, /install -o "\$WORKER" -g "\$WORKER" -m 0600 "\$SOURCE_GH\/\$name"/);
  assert.match(script, /gh config set -h github\.com git_protocol https/);
  assert.match(script, /gh auth setup-git -h github\.com/);
  assert.match(script, /gh auth status -h github\.com 2>&1 \| grep -E 'Logged in to\|Git operations protocol\|Token scopes'/);
  assert.match(script, /gh api user --jq \.login/);
  assert.match(script, /git ls-remote "\$TEST_REPO" HEAD/);
  assert.match(script, /worker-gh/, 'backs up and restores an existing worker gh copy');
  assert.doesNotMatch(script, /--show-token|gh auth token|cat [^\n]*hosts\.yml|NORI_GITHUB_TOKEN|\.env\.local/);
});

test('PR conflicts survive an opened PR and a superseded gateway-copy failure', () => {
  const report = 'Opened https://github.com/example/demo/pull/1. CONFLICTING against main.\nGateway copy blocked: Permission denied';
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report }).category, 'environment');
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report, artifactsDelivered: true }).category, 'task');
  assert.equal(classifyAcpOutcome({ status: 'succeeded', report: report + '\nCould not resolve host: github.com', artifactsDelivered: true }).category, 'environment');
});
