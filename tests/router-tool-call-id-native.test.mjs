// The Router's tool-call id aliasing through the pinned OpenClaw OpenAI-completions
// transport and nested tool activity schema (tests/fixtures/tool-call-id-native.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('a Magpie-signed Gemini tool-call id reaches OpenClaw as an alias and Magpie as the original', { timeout: 55000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'tool-call-id-native-'));
  try {
    const cwd = fileURLToPath(new URL('../vendor/openclaw', import.meta.url));
    const script = fileURLToPath(new URL('./fixtures/tool-call-id-native.ts', import.meta.url));
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs', script], {
      cwd, env: { PATH: process.env.PATH, HOME: dir, OPENCLAW_STATE_DIR: dir, TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 50000 });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    const outcome = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
    assert.equal(outcome.stopReason, 'toolUse');
    assert.deepEqual(outcome.streamedIds, [37], 'every streamed event carries the one alias');
    assert.equal(outcome.policyMode, 'strict', 'rein-magpie replays ids through OpenClaw\'s strict sanitizer');
    assert.equal(outcome.aliasSurvivesReplaySanitizer, true);
    assert.equal(outcome.signedIdSurvivesReplaySanitizer, false, 'without the alias the signature was always cut off');
    assert.equal(outcome.finalIdIsAlias, true);
    assert.deepEqual(outcome.arguments, { id: 'rein_continuation', args: { action: 'status' } });
    // The unaliased id reproduces the 2026-11-30 production failure exactly.
    assert.match(outcome.nestedWithSignedId, /too_big[\s\S]*parentToolCallId/);
    assert.equal(outcome.nestedWithAlias, 'ok');
    assert.equal(outcome.replayCallIdIsSigned, true, 'Magpie gets back the signature it issued');
    assert.equal(outcome.replayToolIdIsSigned, true);
    assert.equal(outcome.secondText, 'No active task.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
