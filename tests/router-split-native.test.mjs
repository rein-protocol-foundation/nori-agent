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
    for (const line of ['three plugins register the pre-split hook table', 'hold 300, scheduling 110 and routing 100 run in the same order',
      'without the scheduling gate in the dispatch', 'across hot-reload generations and with blocked conversation hooks',
      'forged pass fields and failing or hanging owner gates leave the router refusing', 'cross-plugin values follow the current host config', 'the wildcard fallback reads the scheduling entry\'s scope; a router config with a moved field is refused', 'a host without Slack or participation scopes gets no reply_dispatch fallback', 'without the participation gate in the dispatch', 'the steered-request observer sees only messages that reach the agent', 'the dispatch guard refuses after participation and never pre-empts a command or a stop', 'the stop cutoff observes a stop ahead of rein-run-stop and is discarded when nobody claims it', 'router split composition'])
      assert.ok(result.stdout.includes(`PASS: ${line}`), line);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});
