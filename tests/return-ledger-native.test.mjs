import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPluginStateKeyedStoreV2 } from '../vendor/openclaw/dist/plugin-sdk/plugin-state-store-runtime.js';
import { createReturnLedger } from '../plugins/rein-reply-presentation/return-ledger.mjs';

test('native state restores the full envelope and admits only one competing report', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'nori-return-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const options = {
    state: { openKeyedStoreV2: opts => createPluginStateKeyedStoreV2('rein-reply-presentation',
      { ...opts, env: { ...process.env, OPENCLAW_STATE_DIR: dir } }, { assertCurrent() {} }) },
    session: { getSessionEntryAsync: async () => ({ sessionId: 'session', lifecycleRevision: 'v1' }) },
  };
  const first = createReturnLedger(options);
  const job = { runId: 'child-run', owner: 'agent:main:slack:group:test', child: 'agent:child:subagent:test',
    sessionId: 'session', agentId: 'main', channel: 'slack', accountId: 'test', language: 'en',
    route: { channel: 'slack', accountId: 'test', to: 'channel:test', threadId: '123.1' },
    deadlineAt: Date.now() + 60000, expiresAt: Date.now() + 7200000, delivery: 'pending' };
  job.ready = first.register(job);
  assert.equal(await job.ready, true);
  assert.equal(job.volatile, undefined);
  job.result = { outcome: 'blocked_with_partial_output', deliverable: 'Long draft. '.repeat(6000) + 'END',
    blockers: ['Missing URL.'], execution_summary: ['Checked the source.', 'Kept a preview.'], next_action: 'Supply a URL.' };
  assert.equal(await first.update(job, 'pending'), true);
  const next = createReturnLedger(options);
  let restored;
  await next.recover(j => { restored = j; }, () => true, { captureSessionEventTarget: async () => 'new-target' });
  assert.deepEqual(restored.result, job.result);
  const claims = await Promise.all([first.update(job, 'attempted'), next.update(restored, 'attempted')]);
  assert.equal(claims.filter(Boolean).length, 1);
});
