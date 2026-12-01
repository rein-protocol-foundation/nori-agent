import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostGuard } from '../plugins/rein-host-guard/guard.mjs';
const guard = createHostGuard({ defaultCwd: '/home/nori/work', protectedPaths: ['/etc', '/usr', '/home/nori/app/vendor/openclaw', '/home/nori/app/plugins'] });
for (const command of ['rm -rf /etc', 'sudo rm -rf /usr/lib', 'rm -rf /home/nori/app', 'cd /home/nori/app && rm -rf vendor/openclaw', 'find /etc -delete', 'rm "/home/nori/app/plugins/core.ts"', 'rsync --delete src/ /home/nori/app/plugins/']) {
  test('blocks ' + command, () => assert.equal(guard({ toolName: 'exec', params: { command } })?.block, true));
}
for (const command of ['printf NORI_OK', 'sudo apt-get install ripgrep', 'npm install', 'rm -rf /home/nori/project/dist', 'git status']) {
  test('allows ' + command, () => assert.equal(guard({ toolName: 'exec', params: { command } }), undefined));
}
test('protected cwd', () => assert.equal(guard({ toolName: 'exec', params: { command: 'rm core.ts', workdir: '/home/nori/app/plugins' } })?.block, true));
test('patch deletion and edits', () => {
  assert.equal(guard({ toolName: 'apply_patch', params: { input: '*** Delete File: /home/nori/app/plugins/core.ts' } })?.block, true);
  assert.equal(guard({ toolName: 'edit', params: { path: '/home/nori/app/plugins/core.ts' } }), undefined);
});
test('dispatched exec and apply_patch are guarded under both dispatcher names (2026.9 tool_call, 2026.11 dispatch_action)', () => {
  for (const toolName of ['tool_call', 'dispatch_action']) {
    for (const id of ['exec', 'openclaw:core:exec']) {
      assert.equal(guard({ toolName, params: { id, args: { command: 'rm -rf /etc' } } })?.block, true);
      assert.equal(guard({ toolName, params: { id, args: { command: 'rm notes.txt' } } }), undefined);
    }
    assert.equal(guard({ toolName, params: { id: 'apply_patch', args: { input: '*** Begin Patch\n*** Delete File: /usr/bin/ls\n*** End Patch' } } })?.block, true);
    assert.equal(guard({ toolName, params: { id: 'read', args: { path: '/etc/hosts' } } }), undefined);
  }
});
