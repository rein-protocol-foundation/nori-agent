import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('pinned native send hook delivers Slack mrkdwn, Discord Markdown and a Feishu Markdown card', () => {
  const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs',
    fileURLToPath(new URL('./fixtures/native-reply-markdown.ts', import.meta.url))], {
    cwd: fileURLToPath(new URL('../vendor/openclaw', import.meta.url)),
    env: { PATH: process.env.PATH, TSX_DISABLE_CACHE: '1' }, encoding: 'utf8', timeout: 90000,
  });
  assert.equal(result.status, 0, [result.stdout, result.stderr, result.error].filter(Boolean).join('\n'));
});

