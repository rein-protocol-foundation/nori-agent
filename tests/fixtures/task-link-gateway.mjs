import assert from 'node:assert/strict';
import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

let now = 500;
performance.now = () => now;
child.spawnSync = (exe, [entry, ...args], options) => {
  now += 37;
  assert.equal(exe, process.execPath);
  assert.ok(entry.endsWith('/vendor/openclaw/openclaw.mjs'));
  assert.deepEqual(args, ['gateway', 'call', 'tasks.get', '--json', '--timeout', '5000',
    '--expect-url', 'ws://127.0.0.1:18789', '--params', '{"taskId":"sample"}']);
  assert.equal(options.maxBuffer, 1024 * 1024);
  assert.equal(options.timeout, 12000);
  assert.equal(options.env.OPENCLAW_CONFIG_PATH, join(process.env.HOME, 'openclaw.json'));
  assert.equal(options.env.OPENCLAW_STATE_DIR, join(process.env.HOME, 'openclaw'));

  const { code, signal = null, status = 0, data, throws } = JSON.parse(process.env.SCENARIO);
  const error = code && Object.assign(new Error('error-secret ' + entry), { code });
  if (throws) throw error;
  let stdout = Buffer.from(process.env.GATEWAY_TASK);
  if (data === 'invalid') stdout[stdout.indexOf('哨')] = 0xff;
  if (data === 'nul') stdout[stdout.indexOf('哨')] = 0;
  if (data === 'partial') stdout = stdout.subarray(0, -1);
  // Reproduce the original runner's lossy decoding when checking the old CLI.
  if (options.encoding === 'utf8') stdout = stdout.toString();
  const stderr = Buffer.concat([Buffer.from('stderr-secret ' + entry), Buffer.from([0xff])]);
  return { error, signal, status, stdout, stderr };
};
syncBuiltinESMExports();
