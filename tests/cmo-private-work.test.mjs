import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateWork, sensitive } from '../plugins/rein-cmo/private-work.mjs';
import { modelRequest, sandboxArgs } from '../plugins/rein-cmo/work-sandbox.mjs';

test('private scratch only accepts validated files and never commits after revocation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'private-work-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let granted = true;
  const execute = privateWork({
    authorize: async () => granted && { dbPath: join(dir, 'test.db'), scope: ['mock'] },
    sandbox: async ({ action, files, task }) => {
      if (action === 'acp') assert.deepEqual(files.map(f => f.name), ['a']);
      if (task === 'revoke') granted = false;
      if (task === 'unsafe') return { files: [{ name: '../auth.json', text: 'x' }], output: '' };
      if (task === 'leak') return { files: [], output: 'secretKey=0123456789abcdef' };
      return { files: [{ name: 'a', text: task }], output: 'OK' };
    },
  });
  const run = async params => (await execute({ assertInvocationCurrent() {} }, params)).details;
  for (const name of ['a', 'b']) await run({ action: 'write', name, text: 'before' });
  await run({ action: 'acp', task: 'after', inputs: ['a'] });
  for (const task of ['unsafe', 'leak', 'revoke']) await assert.rejects(run({ action: 'python', task }));
  granted = true;
  assert.equal((await run({ action: 'read', name: 'a' })).text, 'after');
  assert.equal((await run({ action: 'read', name: 'b' })).text, 'before');
});

test('sandbox has no home mount or inherited environment and model relay rejects hosted tools', () => {
  // The checkout may live under /home/runner. Only the precise runner file
  // may cross that boundary, never the checkout or a parent directory.
  const runner = fileURLToPath(new URL('../plugins/rein-cmo/sandbox-runner.mjs', import.meta.url));
  for (const acp of [false, true]) {
    const args = sandboxArgs(acp);
    for (const flag of ['--unshare-all', '--disable-userns', '--clearenv', '--die-with-parent']) assert.ok(args.includes(flag));
    const mounts = args.flatMap((arg, i) => /^--.*bind/.test(arg) ? [args.slice(i, i + 3)] : []);
    assert.deepEqual(mounts, [
      ...['/usr/bin', '/usr/lib', '/usr/lib64'].map(path => ['--ro-bind', path, path]),
      ['--ro-bind', '/opt/nori-acp-pilot/node', '/acp/node'],
      ['--ro-bind', runner, '/runner.mjs'],
      ...(acp ? [
        ['--ro-bind', '/opt/nori-acp-pilot/node_modules', '/acp/node_modules'],
        ['--ro-bind', '/opt/nori-codex-candidate-0.170.0/node_modules', '/codex/node_modules'],
      ] : []),
    ]);
    assert.ok(args.every(arg => arg === runner || !/auth\.json|sudo|\/home\//.test(arg)));
  }
  const request = { model: 'gpt-6.2-astra', stream: true, input: [{ type: 'additional_tools',
    tools: [{ type: 'namespace', tools: [{ type: 'function' }] }] }], previous_response_id: 'unrelated' };
  assert.equal(modelRequest(request).previous_response_id, undefined);
  for (const override of [{ tools: [{ type: 'web_search' }] }, { model: 'other' },
    { input: [{ type: 'item_reference' }] }, { input: [{ type: 'additional_tools', tools: [{ type: 'mcp' }] }] }])
    assert.throws(() => modelRequest({ ...request, ...override }));
  const token = 'sk-proj-synthetic1234567890123';
  for (const value of [token, Buffer.from(token).toString('base64'), 'secret_key%3Dabcdefghijklmnop'])
    assert.equal(sensitive({ task: value }), true);
});
