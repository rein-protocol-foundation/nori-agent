// The plugin boundary check (scripts/plugin-boundaries.mjs, run by `pnpm check`) on synthetic trees.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPluginBoundaryViolations } from '../scripts/plugin-boundaries.mjs';

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'rein-plugin-boundaries-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}
const rules = violations => violations.map(v => `${v.file}:${v.line}:${v.rule}`).sort();
const base = {
  'packages/shared/package.json': { name: '@rein-protocol/shared', exports: { './a': './a.mjs' } },
  'packages/shared/a.mjs': "import { b } from './b.mjs';\nexport const a = b;\n",
  'packages/shared/b.mjs': 'export const b = 1;\n',
  'plugins/alpha/openclaw.plugin.json': { id: 'alpha' },
  'plugins/alpha/package.json': { name: 'alpha', dependencies: { '@rein-protocol/shared': 'workspace:*' } },
  'plugins/beta/openclaw.plugin.json': { id: 'beta' },
  'plugins/beta/package.json': { name: '@rein-protocol/beta' },
  'plugins/beta/util.mjs': 'export const util = 1;\n',
};

test('own files, SDK imports, declared packages and own config entry are allowed', t => {
  const root = tree({ ...base,
    'plugins/alpha/index.ts': [
      "import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';",
      "import { a } from '@rein-protocol/shared/a';",
      "import { local } from './lib/local.mjs';",
      "export { local } from './lib/local.mjs';",
      "const own = host => host.plugins?.entries?.['alpha']?.config;",
      "const agent = host => host.agents?.entries?.['main'];",
      "const asset = new URL('./assets/logo.png', import.meta.url);",
      'const lazy = () => import(`./lib/local.mjs`);',
    ].join('\n'),
    'plugins/alpha/lib/local.mjs': "import { x } from '../index.ts';\nexport const local = 1;\n",
    'plugins/alpha/node_modules/dep/index.mjs': "import '../../../beta/util.mjs';\n",
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(findPluginBoundaryViolations(root), []);
});

test('cross-plugin imports, entry reads, undeclared packages and package escapes are reported', t => {
  const root = tree({ ...base,
    'plugins/alpha/index.ts': [
      "import { util } from '../beta/util.mjs';",
      "export { util as u } from '../beta/util.mjs';",
      "const lazy = () => import('../beta/util.mjs');",
      "const beta = host => host.plugins?.entries?.['beta']?.config;",
      'const beta2 = host => host.plugins.entries["beta"];',
      "import { b } from '../../packages/shared/b.mjs';",
    ].join('\n'),
    'plugins/beta/index.mjs': "import { a } from '@rein-protocol/shared/a';\nconst r = require('../alpha/index.ts');\n",
    'plugins/alpha/more.mjs': [
      "import { util } from '@rein-protocol/beta/util.mjs';",
      'const t = () => import(`../beta/util.mjs`);',
      "const u = new URL('../beta/util.mjs', import.meta.url);",
    ].join('\n'),
    'packages/shared/escape.mjs': "import '../../plugins/beta/util.mjs';\nimport { util } from '@rein-protocol/beta/util.mjs';\nimport { o } from '@rein-protocol/other/o';\n",
    'packages/other/package.json': { name: '@rein-protocol/other', exports: { './o': './o.mjs' } },
    'packages/other/o.mjs': 'export const o = 1;\n',
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(rules(findPluginBoundaryViolations(root)), [
    'packages/shared/escape.mjs:1:package-escape-import',
    'packages/shared/escape.mjs:2:package-escape-import',
    'packages/shared/escape.mjs:3:undeclared-workspace-package',
    'plugins/alpha/index.ts:1:cross-plugin-import',
    'plugins/alpha/index.ts:2:cross-plugin-import',
    'plugins/alpha/index.ts:3:cross-plugin-import',
    'plugins/alpha/index.ts:4:cross-plugin-config',
    'plugins/alpha/index.ts:5:cross-plugin-config',
    'plugins/alpha/index.ts:6:package-relative-import',
    'plugins/alpha/more.mjs:1:cross-plugin-import',
    'plugins/alpha/more.mjs:2:cross-plugin-import',
    'plugins/alpha/more.mjs:3:cross-plugin-import',
    'plugins/beta/index.mjs:1:undeclared-workspace-package',
    'plugins/beta/index.mjs:2:cross-plugin-import',
  ]);
});

test('the repository itself has no plugin boundary violation', () => {
  assert.deepEqual(findPluginBoundaryViolations(fileURLToPath(new URL('../', import.meta.url))), []);
});
