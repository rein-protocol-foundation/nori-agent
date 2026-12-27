import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function runNativeFixture(file) {
  const scratch = mkdtempSync(join(tmpdir(), 'slack-participation-'));
  try {
    const home = join(scratch, 'home'), state = join(scratch, 'state');
    for (const dir of [home, state]) mkdirSync(dir, { mode: 0o700 });
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs',
      fileURLToPath(new URL(`./fixtures/${file}`, import.meta.url))], {
      cwd: fileURLToPath(new URL('../vendor/openclaw', import.meta.url)),
      env: { PATH: process.env.PATH, HOME: home, OPENCLAW_STATE_DIR: state,
        OPENCLAW_CONFIG_PATH: join(state, 'absent.json'), TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 170000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    return result.stdout;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

test('public native reply_dispatch can silently skip a Slack worker', { timeout: 180000 }, () => {
  const output = runNativeFixture('slack-participation-native.ts');
  assert.match(output, /PASS: native agent reply_dispatch/);
  assert.match(output, /PASS: native ACP reply_dispatch/);
  assert.match(output, /PASS: native plugin-owned binding gap reproduced/);
  assert.match(output, /PASS: positive out-of-duty decision/);
});

test('the registered Router applies and restores a scoped participation hook outcome', { timeout: 180000 }, () => {
  assert.match(runNativeFixture('slack-participation-rollout.ts'), /PASS: registered Slack participation plugin changes Slack reply hook disposition/);
});

test('Slack thread approval binds and detaches through the native store', { timeout: 180000 }, () => {
  assert.match(runNativeFixture('slack-attachment-receipt-native.ts'), /PASS: Slack thread approval, claim and detach/);
});

test('native Slack IM admission is too early for dispatch hooks to protect a ballot', { timeout: 180000 }, () => {
  assert.match(runNativeFixture('slack-events-ingress-native.ts'), /PASS: Slack IM persisted before dispatch without HTTP proof/);
});
