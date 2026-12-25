import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function fixture(t) {
  const project = mkdtempSync(join(tmpdir(), 'rein-upstream-'));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const origin = join(project, 'origin');
  const source = join(project, 'vendor/openclaw');
  const url = pathToFileURL(origin).href;
  const git = (cwd, ...args) => execFileSync('git', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' },
  }).trim();
  const commit = (message, files) => {
    for (const [file, data] of Object.entries(files)) {
      const path = join(origin, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data);
    }
    git(origin, 'add', '.');
    git(origin, 'commit', '-m', message);
    return git(origin, 'rev-parse', 'HEAD');
  };
  mkdirSync(origin);
  git(origin, 'init', '-b', 'main');
  git(origin, 'config', 'user.name', 'Fixture');
  git(origin, 'config', 'user.email', 'fixture@example.invalid');
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  mkdirSync(join(project, 'scripts'));
  for (const name of ['runtime-env.mjs', 'openclaw-history.mjs', 'update-openclaw.mjs']) {
    cpSync(new URL(`../scripts/${name}`, import.meta.url), join(project, 'scripts', name));
  }
  return { project, origin, source, url, git, commit };
}
