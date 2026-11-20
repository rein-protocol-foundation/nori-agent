import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const acceptanceRoot = fileURLToPath(new URL('../', import.meta.url));
export const acceptancePin = JSON.parse(readFileSync(resolve(acceptanceRoot, 'config/acceptance.lock.json')));
export const acceptancePackage = resolve(acceptanceRoot, '.toolchain/acceptance-cli', acceptancePin.cli.version);
export const acceptanceBinary = join(acceptancePackage, 'node_modules/@lobehub/cli/dist/index.js');
export const digest = data => createHash('sha256').update(data).digest('hex');

function verifyFiles(directory, files) {
  for (const [name, expected] of Object.entries(files)) {
    const path = resolve(directory, name);
    if (!existsSync(path) || digest(readFileSync(path)) !== expected) throw new Error(`Acceptance integrity mismatch: ${name}`);
  }
  const actual = [];
  function walk(dir, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), name + '/');
      else if (entry.isFile()) actual.push(name);
      else throw new Error(`Unsupported Acceptance package entry: ${name}`);
    }
  }
  walk(directory);
  if (actual.length !== Object.keys(files).length || actual.some(name => !Object.hasOwn(files, name))) throw new Error('Unexpected Acceptance package files.');
}

export function verifyAcceptance(directory = acceptancePackage) {
  verifyFiles(resolve(acceptanceRoot, 'workspace/skills/acceptance/upstream'), acceptancePin.skill.files);
  verifyFiles(join(directory, 'node_modules/@lobehub/cli'), acceptancePin.cli.files);
  const lock = JSON.parse(readFileSync(resolve(acceptanceRoot, 'config/acceptance-package-lock.json')));
  const cli = lock.packages['node_modules/@lobehub/cli'];
  if (cli.version !== acceptancePin.cli.version || cli.integrity !== acceptancePin.cli.integrity || cli.resolved !== acceptancePin.cli.tarball) throw new Error('Acceptance package lock differs from reviewed CLI pin.');
  return join(directory, 'node_modules/@lobehub/cli/dist/index.js');
}

export function setupAcceptance() {
  if (existsSync(acceptancePackage)) return verifyAcceptance();
  mkdirSync(resolve(acceptancePackage, '..'), { recursive: true });
  const staging = mkdtempSync(resolve(acceptancePackage, '../.install-'));
  try {
    cpSync(resolve(acceptanceRoot, 'config/acceptance-package.json'), join(staging, 'package.json'));
    cpSync(resolve(acceptanceRoot, 'config/acceptance-package-lock.json'), join(staging, 'package-lock.json'));
    const installed = spawnSync('npm', ['ci', '--prefix', staging, '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'], { stdio: 'inherit', timeout: 120_000 });
    if (installed.error) throw installed.error;
    if (installed.status !== 0) throw new Error('Acceptance dependency installation failed.');
    verifyAcceptance(staging);
    renameSync(staging, acceptancePackage);
    return acceptanceBinary;
  } finally { rmSync(staging, { force: true, recursive: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes('--check')) verifyAcceptance(); else setupAcceptance();
    console.log(`Acceptance skill ${acceptancePin.skill.version} / CLI ${acceptancePin.cli.version}: verified.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
