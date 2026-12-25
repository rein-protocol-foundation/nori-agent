import test from 'node:test';
import assert from 'node:assert/strict';
import { createWakeGuard, isBackgroundWake, isRestartResume, lastPromptTokens } from '../plugins/rein-acp/wake-guard.mjs';
import { validateAcpConfig } from '../plugins/rein-acp/runtime.mjs';

const assistant = (input, cacheRead = 0) => ({ role: 'assistant', content: [], usage: { input, cacheRead, cacheWrite: 0, output: 30 } });
const large = [{ role: 'user', content: 'hi' }, assistant(20_000, 370_000), { role: 'user', content: '[OpenClaw session event]' }];
const small = [{ role: 'user', content: 'hi' }, assistant(12_000, 40_000)];
const main = { agentId: 'main', sessionKey: 'agent:main:slack:channel:cfixture1:thread:1.001' };
const wakes = [
  { ...main, trigger: 'heartbeat', inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } },
  { ...main, trigger: 'heartbeat', inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_settle' } },
  { ...main, inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce' } },
];
const applies = ctx => ctx.agentId === 'main' && !/:(subagent|acp):/.test(ctx.sessionKey);
const guardWith = (options = {}) => createWakeGuard({ limit: 150_000, applies, ...options });

test('a status-only background wake over a large context is blocked before any model call', () => {
  const warnings = [], guard = guardWith({ logger: { warn: message => warnings.push(message) } });
  for (const ctx of wakes) {
    const decision = guard({ messages: large }, ctx);
    assert.equal(decision.outcome, 'block'); assert.equal(decision.reason, 'rein_wake_context_limit');
    assert.match(decision.message, /^Nori .*Ask for the status/);
  }
  assert.equal(warnings.length, wakes.length); assert.match(warnings[0], /390000 tokens exceeds 150000/);
});

test('human turns, progress relays, recovery, cron, other agents and small wakes always pass', () => {
  const guard = guardWith();
  const passing = [
    { ...main, trigger: 'user' },
    { ...main, trigger: 'user', inputProvenance: { kind: 'external_user' } },
    { ...main, trigger: 'heartbeat', inputProvenance: { kind: 'internal_system', sourceTool: 'acp-spawn' } },
    { ...main, inputProvenance: { kind: 'internal_system', sourceTool: 'main-session-restart' } },
    { ...main, inputProvenance: { kind: 'internal_system', sourceTool: 'session_goal_resume' } },
    { ...main, trigger: 'cron', inputProvenance: { kind: 'internal_system', sourceTool: 'cron' } },
    { ...main, inputProvenance: { kind: 'inter_session', sourceTool: 'sessions_send' } },
    { ...wakes[0], agentId: 'nori-development', sessionKey: 'agent:nori-development:slack:channel:cfixture2' },
    { ...wakes[1], sessionKey: 'agent:main:subagent:child' },
    { ...wakes[1], sessionKey: 'agent:codex:acp:child' },
  ];
  for (const ctx of passing) assert.equal(guard({ messages: large }, ctx), undefined, JSON.stringify(ctx));
  for (const ctx of wakes) assert.equal(guard({ messages: small }, ctx), undefined);
  for (const ctx of wakes) assert.equal(guard({ messages: [] }, ctx), undefined);
});

// OpenClaw 2026.11.13 resumes an interrupted run as an internal_system session event from "restart".
test('a 2026.11.13 restart resume over the limit is blocked too, without becoming a background wake', () => {
  const warnings = [], guard = guardWith({ logger: { warn: message => warnings.push(message) } });
  const resume = { ...main, trigger: 'event', inputProvenance: { kind: 'internal_system', sourceTool: 'restart', runId: 'interrupted-run' } };
  const decision = guard({ messages: large }, resume);
  assert.equal(decision.outcome, 'block'); assert.equal(decision.reason, 'rein_wake_context_limit');
  assert.match(decision.message, /restart.*Ask Nori/); assert.match(warnings[0], /Restart resume skipped: session context 390000 tokens exceeds 150000/);
  // Within the limit, and outside the guarded agent, it passes untouched.
  assert.equal(guard({ messages: small }, resume), undefined);
  assert.equal(guard({ messages: large }, { ...resume, sessionKey: 'agent:main:subagent:child' }), undefined);
  // The cap only: it is not a background wake, so no admission or continuation path treats it as one.
  assert.equal(isRestartResume(resume), true);
  assert.equal(isBackgroundWake(resume, () => true), false);
  for (const inputProvenance of [{ kind: 'inter_session', sourceTool: 'restart' }, { kind: 'internal_system', sourceTool: 'main-session-restart' }, undefined])
    assert.equal(isRestartResume({ ...main, inputProvenance }), false);
});

test('the guard is opt-in', () => {
  assert.equal(createWakeGuard({ applies }), undefined);
  assert.equal(createWakeGuard({ limit: undefined, applies }), undefined);
});

test('prompt size comes from the latest recorded assistant usage, even a zero-usage error', () => {
  assert.equal(lastPromptTokens(large), 390_000);
  assert.equal(lastPromptTokens([assistant(500_000), assistant(10_000, 5_000)]), 15_000);
  assert.equal(lastPromptTokens([assistant(500_000), { role: 'assistant', content: [], usage: { input: 0, output: 0 } }]), 0);
  assert.equal(lastPromptTokens([{ type: 'message', message: assistant(100_000, 100_000) }]), 200_000);
  assert.equal(lastPromptTokens([{ role: 'assistant', content: [] }, { role: 'user', content: 'x' }]), 0);
  assert.equal(lastPromptTokens(undefined), 0);
  assert.equal(isBackgroundWake({ inputProvenance: { kind: 'internal_system', sourceTool: 'acp-spawn' } }), false);
});

test('the wake limit is a bounded, opt-in task-loop setting', () => {
  const base = { enabled: true, taskLoop: true, harnessAgentId: 'codex', cwd: '/tmp/acp',
    channel: { accountId: 'default', agentId: 'main', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', botTokenEnvVar: 'SLACK_BOT_TOKEN' } };
  assert.equal(validateAcpConfig(base).wakeContextLimitTokens, undefined);
  assert.equal(validateAcpConfig({ ...base, wakeContextLimitTokens: 120_000 }).wakeContextLimitTokens, 120_000);
  for (const bad of [100, 3_000_000, 1.5, '150000'])
    assert.throws(() => validateAcpConfig({ ...base, wakeContextLimitTokens: bad }), /rein_wake_context_limit_invalid/);
  assert.throws(() => validateAcpConfig({ ...base, taskLoop: false, wakeContextLimitTokens: 120_000 }), /rein_wake_context_limit_invalid/);
});
