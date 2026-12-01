import test from 'node:test';
import assert from 'node:assert/strict';
import { createWakeGuard, isBackgroundWake, lastPromptTokens } from '../plugins/rein-acp/wake-guard.mjs';
import { validateAcpConfig } from '../plugins/rein-acp/runtime.mjs';

const assistant = (input, cacheRead = 0) => ({ role: 'assistant', content: [], usage: { input, cacheRead, cacheWrite: 0, output: 30 } });
const large = [{ role: 'user', content: 'hi' }, assistant(20_000, 370_000), { role: 'user', content: '[OpenClaw session event]' }];
const small = [{ role: 'user', content: 'hi' }, assistant(12_000, 40_000)];
const wakes = [
  { trigger: 'heartbeat', inputProvenance: { kind: 'internal_system', sourceTool: 'background-task' } },
  { trigger: 'heartbeat', inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_settle' } },
  { inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce' } },
];

test('a status-only background wake over a large context is blocked before any model call', () => {
  const warnings = [], guard = createWakeGuard({ limit: 150_000, logger: { warn: message => warnings.push(message) } });
  for (const ctx of wakes) {
    const decision = guard({ messages: large }, ctx);
    assert.equal(decision.outcome, 'block'); assert.equal(decision.reason, 'rein_wake_context_limit');
    assert.match(decision.message, /Ask me for the status/);
  }
  assert.equal(warnings.length, wakes.length); assert.match(warnings[0], /390000 tokens exceeds 150000/);
});

test('human turns, small wakes and unrelated provenance always pass', () => {
  const guard = createWakeGuard({ limit: 150_000 });
  assert.equal(guard({ messages: large }, { trigger: 'user' }), undefined);
  assert.equal(guard({ messages: large }, { trigger: 'user', inputProvenance: { kind: 'external_user' } }), undefined);
  assert.equal(guard({ messages: large }, { trigger: 'heartbeat', inputProvenance: { kind: 'inter_session', sourceTool: 'sessions_send' } }), undefined);
  assert.equal(guard({ messages: large }, { trigger: 'cron' }), undefined);
  for (const ctx of wakes) assert.equal(guard({ messages: small }, ctx), undefined);
  for (const ctx of wakes) assert.equal(guard({ messages: [] }, ctx), undefined);
});

test('prompt size comes from the latest recorded assistant usage, including transcript envelopes', () => {
  assert.equal(lastPromptTokens(large), 390_000);
  assert.equal(lastPromptTokens([assistant(500_000), assistant(10_000, 5_000)]), 15_000);
  assert.equal(lastPromptTokens([{ type: 'message', message: assistant(100_000, 100_000) }]), 200_000);
  assert.equal(lastPromptTokens([{ role: 'assistant', content: [] }, { role: 'user', content: 'x' }]), 0);
  assert.equal(lastPromptTokens(undefined), 0);
  assert.equal(isBackgroundWake({ trigger: 'user', inputProvenance: { kind: 'internal_system' } }), true);
});

test('the wake limit is a bounded task-loop setting', () => {
  const base = { enabled: true, taskLoop: true, harnessAgentId: 'codex', cwd: '/tmp/acp',
    channel: { accountId: 'default', agentId: 'main', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', botTokenEnvVar: 'SLACK_BOT_TOKEN' } };
  assert.equal(validateAcpConfig(base).wakeContextLimitTokens, undefined);
  assert.equal(validateAcpConfig({ ...base, wakeContextLimitTokens: 120_000 }).wakeContextLimitTokens, 120_000);
  for (const bad of [100, 3_000_000, 1.5, '150000'])
    assert.throws(() => validateAcpConfig({ ...base, wakeContextLimitTokens: bad }), /rein_wake_context_limit_invalid/);
  assert.throws(() => validateAcpConfig({ ...base, taskLoop: false, wakeContextLimitTokens: 120_000 }), /rein_wake_context_limit_invalid/);
});
