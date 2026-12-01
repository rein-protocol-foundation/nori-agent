// #264: rein-router, rein-slack-participation and rein-slack-scheduling loaded together keep the
// pre-split hook table and execution order (OpenClaw's own hook runner, every load order).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('the three split plugins compose with the pre-split hook priorities, timeouts and order', { timeout: 180000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'router-split-'));
  try {
    const home = join(scratch, 'home'), state = join(scratch, 'state');
    for (const dir of [home, state]) mkdirSync(dir, { mode: 0o700 });
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs',
      fileURLToPath(new URL('./fixtures/router-split-composition-native.ts', import.meta.url))], {
      cwd: fileURLToPath(new URL('../vendor/openclaw', import.meta.url)),
      env: { PATH: process.env.PATH, HOME: home, TMPDIR: scratch, OPENCLAW_STATE_DIR: state,
        OPENCLAW_CONFIG_PATH: join(state, 'absent.json'), TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 170000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    assert.match(result.stdout, /PASS: three plugins register the pre-split hook table/);
    assert.match(result.stdout, /PASS: hold 300, scheduling 110 and routing 100 run in the same order/);
    assert.match(result.stdout, /PASS: without an active scheduling plugin \(router only; scheduling explicitly disabled; scheduling config disabled; scheduling missing from allow; scheduling denied; scheduling load path unavailable\) the router refuses cron creation at 110/);
    assert.match(result.stdout, /PASS: with a deprecated workspace scope and no scheduling plugin the router refuses unverified wildcard turns/);
    assert.match(result.stdout, /PASS: with the scheduling plugin active only it gates at 110; the router fallback is not registered/);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});
