import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRestartResumeHolds, holdsPath, isRestartResume } from '../plugins/rein-router/restart-resume-holds.mjs';
import { createRunBudget, validateRunBudget } from '../plugins/rein-router/run-budget.mjs';

const restart = sessionKey => ({ sessionKey, inputProvenance: { kind: 'internal_system', sourceTool: 'restart' } });
const temp = t => { const dir = mkdtempSync(join(tmpdir(), 'restart-holds-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

test('only OpenClaw 2026.11 restart-resume turns are recognized', () => {
  assert.equal(isRestartResume(restart('s')), true);
  for (const provenance of [undefined, { kind: 'internal_system', sourceTool: 'plugin' }, { kind: 'internal_system', sourceTool: 'background-task' },
    { kind: 'inter_session', sourceTool: 'restart' }, { kind: 'external_user' }])
    assert.equal(isRestartResume({ sessionKey: 's', inputProvenance: provenance }), false);
});

test('a session hold blocks one restart-resume, then is consumed; other sessions and turns pass', t => {
  const dir = temp(t); let now = 1_000;
  const holds = createRestartResumeHolds({ stateDir: dir, clock: () => now });
  holds.hold('agent:main:slack:channel:c1', 'run-budget');
  assert.equal(statSync(holdsPath(dir)).mode & 0o777, 0o600);
  assert.equal(holds.take({ ...restart('agent:main:slack:channel:c1'), inputProvenance: { kind: 'external_user' } }), undefined, 'human turns are never held');
  assert.equal(holds.take(restart('agent:main:slack:channel:other')), undefined);
  assert.equal(holds.take(restart('agent:main:slack:channel:c1'))?.reason, 'run-budget');
  assert.equal(holds.take(restart('agent:main:slack:channel:c1')), undefined, 'consumed after one block');
});

test('holds expire, and an operator "*" hold covers every session until it expires', t => {
  const dir = temp(t); let now = 1_000;
  const holds = createRestartResumeHolds({ stateDir: dir, clock: () => now });
  holds.hold('s1', 'run-budget', 10);
  now += 11;
  assert.equal(holds.take(restart('s1')), undefined, 'expired');
  execFileSync(process.execPath, ['scripts/restart-resume-hold.mjs', 'add', '*', '--hours', '1', '--state-dir', dir]);
  now = Date.now();
  assert.equal(holds.take(restart('any'))?.reason, 'operator');
  assert.equal(holds.take(restart('other'))?.reason, 'operator', 'a wildcard hold is not consumed');
  execFileSync(process.execPath, ['scripts/restart-resume-hold.mjs', 'clear', '--all', '--state-dir', dir]);
  assert.equal(holds.take(restart('any')), undefined);
  assert.deepEqual(JSON.parse(readFileSync(holdsPath(dir), 'utf8')), {});
});

test('a run budget exhaustion reports the session to the hold, without logging it', () => {
  const exhausted = [], observed = [];
  const budget = createRunBudget(validateRunBudget({ maxToolCalls: 1 }), {
    observe: o => observed.push(o), onExhausted: e => exhausted.push(e) });
  const run = { agentId: 'main', sessionKey: 'agent:main:slack:channel:c1' };
  budget.beforeToolCall(run, { toolName: 'read' });
  assert.equal(budget.beforeToolCall(run, { toolName: 'read' })?.block, true);
  assert.deepEqual(exhausted, [{ sessionKey: 'agent:main:slack:channel:c1', agentId: 'main', reason: 'tool-calls' }]);
  assert.ok(!JSON.stringify(observed).includes('channel:c1'), 'the log observation carries no session key');
});

test('a token-cap exhaustion with every count limit off still reports the session to the hold', () => {
  const exhausted = [];
  const budget = createRunBudget(validateRunBudget({ sessions: { 'agent:main:slack:channel:c1': {
    maxPromptTokens: 10_000, maxToolCalls: 0, toolCallsAfterToolFrameworkError: 0, maxConsecutiveExecRead: 0 } } }),
  { onExhausted: e => exhausted.push(e) });
  const run = { agentId: 'main', sessionKey: 'agent:main:slack:channel:c1:thread:1.1' };
  budget.recordModelResult(run, { usage: { input: 4_000, cacheRead: 6_000, cacheWrite: 0 } });
  assert.deepEqual(exhausted, [{ sessionKey: 'agent:main:slack:channel:c1:thread:1.1', agentId: 'main', reason: 'prompt-tokens' }],
    'cache reads count toward the cap, and the hold gets the session');
});

test('a corrupt holds file is logged by the gateway and refused by the operator CLI', t => {
  const dir = temp(t); const warnings = [];
  const holds = createRestartResumeHolds({ stateDir: dir, logger: { warn: m => warnings.push(m) } });
  holds.hold('s1', 'run-budget');
  writeFileSync(holdsPath(dir), '{not json');
  assert.equal(holds.take(restart('s1')), undefined, 'fails open');
  assert.match(warnings.join('\n'), /rein_router_restart_holds_unreadable code=corrupt/);
  assert.throws(() => execFileSync(process.execPath, ['scripts/restart-resume-hold.mjs', 'list', '--state-dir', dir], { stdio: 'pipe' }),
    error => /cannot read .*\(corrupt\)/.test(String(error.stderr)));
});
