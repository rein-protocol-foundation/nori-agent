// The Router's quota normalization against the pinned OpenClaw failover
// classifier and same-model retry controller (tests/fixtures/quota-retry-native.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bailianTokenPlan = '429 Bailian Token Plan: Your token-plan 1-month quota has been exhausted. ' +
  'The quota will reset at 12-11 16:00:00 UTC. (out of its allowance: not asked again before 23:21); Retry-After: 2969 seconds';
const restedThrottle = '429: {"error":{"message":"Resource has been exhausted"}}; Retry-After: 900 seconds';

function native(fixture, args) {
  const dir = mkdtempSync(join(tmpdir(), 'quota-retry-native-'));
  try {
    const cwd = fileURLToPath(new URL('../vendor/openclaw', import.meta.url));
    const script = fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url));
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs', script, ...args], {
      cwd, env: { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: dir, TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 50000 });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    return JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const BILLING_DIGEST = 'e4e465be0607f255ab97a4b9353208adbfd82af3e3790e9508312fef4d77165e';
const run = (text, mode, fallback = '') => native('quota-retry-native.ts', [text, mode, fallback]);

test('unnormalized Magpie quota rest reproduces the half-hour same-model wait', { timeout: 55000 }, () => {
  const outcome = run(bailianTokenPlan, 'raw');
  assert.equal(outcome.reason, 'rate_limit');
  assert.deepEqual(outcome.offered, [2969000]);
  assert.equal(outcome.retried, 'interrupted');
});

for (const [label, text, expected] of [
  ['exhausted Bailian Token Plan', bailianTokenPlan, /subscription quota limit reached/],
  ['Magpie-rested throttle with a 15-minute Retry-After', restedThrottle, /usage limit window/],
]) test(`Router normalization declines the same-model wait at once: ${label}`, { timeout: 55000 }, () => {
  for (const fallback of ['', 'fallback']) {
    const outcome = run(text, 'router', fallback);
    // Rate limit, not billing or auth: no shared gateway-key cooldown, and any
    // configured Router fallback route remains eligible.
    assert.equal(outcome.reason, 'rate_limit');
    assert.equal(outcome.retried, false);
    assert.deepEqual(outcome.offered, []);
    assert.ok(outcome.elapsedMs < 1000, `declined in ${outcome.elapsedMs}ms`);
    assert.match(outcome.userText, expected);
  }
});

test('a short provider throttle keeps its bounded same-model retry', { timeout: 55000 }, () => {
  const outcome = run('429 Too Many Requests; Retry-After: 2 seconds', 'router');
  assert.equal(outcome.reason, 'rate_limit');
  assert.equal(outcome.retried, true);
  assert.deepEqual(outcome.offered, [2000]);
  assert.equal(outcome.errorMessage, '429 Too Many Requests; Retry-After: 2 seconds');
});

test('every upstream billing corpus message stays billing as a long-window 429', { timeout: 55000 }, () => {
  const outcome = native('quota-billing-corpus-native.ts', []);
  assert.ok(outcome.billing >= 100, `billing variants checked: ${outcome.billing}`);
  assert.deepEqual(outcome.regressions, []);
  assert.equal(outcome.normalized, 0);
});

for (const text of ['429 余额不足; Retry-After: 3600 seconds', '429 monthly spend limit reached; Retry-After: 3600 seconds',
  '429 欠费 (out of its allowance: not asked again before 7:05)']) {
  test(`a billing refusal keeps native billing handling: ${text}`, { timeout: 55000 }, () => {
    const outcome = run(text, 'router');
    assert.equal(outcome.reason, 'billing');
    assert.equal(outcome.errorMessage, text);
  });
}

// plugins/rein-router/quota.mjs BILLING_EVIDENCE and BILLING_HEAD mirror these upstream
// definitions. Any upstream edit changes this digest: re-sync the mirror, then update it.
test('the mirrored OpenClaw billing evidence matches the pinned upstream definitions', () => {
  const source = readFileSync(new URL('../vendor/openclaw/src/agents/failover/message-patterns.ts', import.meta.url), 'utf8');
  const list = source.slice(source.indexOf('  billing: ['), source.indexOf('  authPermanent:'));
  const head = /const BILLING_ERROR_HEAD_RE =[^;]+;/.exec(source)?.[0];
  assert.ok(list.length > 100 && head, 'upstream billing definitions not found');
  assert.equal(createHash('sha256').update(list).update(head).digest('hex'), BILLING_DIGEST);
});
