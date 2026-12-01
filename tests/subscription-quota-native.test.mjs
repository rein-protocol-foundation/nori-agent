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
const BILLING_DIGEST = '8a041fe84e5f1631ca2c385924447242890f7aca2346c72b85e602e8475cbe71';
const run = (text, mode, fallback = '') => native('quota-retry-native.ts', [text, mode, fallback]);

// 2026.9.5 waited out Magpie's 2969 s rest on the same model (#281). From 2026.11.5/11.10
// OpenClaw caps every rate-limit wait above retry.provider.maxRetryDelayMs natively.
test('unnormalized Magpie quota rest is declined natively, without a same-model wait', { timeout: 55000 }, () => {
  const outcome = run(bailianTokenPlan, 'raw');
  assert.equal(outcome.reason, 'rate_limit');
  assert.deepEqual(outcome.offered, []);
  assert.equal(outcome.retried, false);
  assert.ok(outcome.elapsedMs < 1000, `declined in ${outcome.elapsedMs}ms`);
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
  // The upstream billing corpus shrank from >100 to 28 variants in 2026.10+; every one is still checked.
  assert.ok(outcome.billing >= 20, `billing variants checked: ${outcome.billing}`);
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

// plugins/rein-router/quota.mjs mirrors these upstream definitions: the billing list and
// the constants it names, BILLING_ERROR_HEAD_RE, isBillingErrorMessage, the failover
// detail extraction and the 402 markers. Any upstream edit changes this digest: re-sync the mirror, then update it.
test('the mirrored OpenClaw billing evidence matches the pinned upstream definitions', () => {
  const read = path => readFileSync(new URL(`../vendor/openclaw/src/agents/failover/${path}`, import.meta.url), 'utf8');
  const source = read('message-patterns.ts');
  const parts = [
    source.slice(source.indexOf('  billing: ['), source.indexOf('  authPermanent:')),
    ...['ZAI_BILLING_CODE_1311_RE', 'VOLCENGINE_INVALID_SUBSCRIPTION_RE', 'BILLING_ERROR_HARD_402_RE', 'BILLING_ERROR_HEAD_RE']
      .map(name => new RegExp(`const ${name} =[^;]+;`).exec(source)?.[0]),
    /export function isBillingErrorMessage[\s\S]*?\n}\n/.exec(source)?.[0],
    read('signal-details.ts'),
    ...['RAW_402_MARKER_RE', 'BARE_LEADING_402_RE'].map(name => new RegExp(`const ${name} =[^;]+;`).exec(read('classification-rules.ts'))?.[0]),
  ];
  assert.ok(parts.every(part => typeof part === 'string' && part.length > 20), 'upstream billing definitions not found');
  const digest = parts.reduce((hash, part) => hash.update(part).update('\0'), createHash('sha256')).digest('hex');
  assert.equal(digest, BILLING_DIGEST);
});
