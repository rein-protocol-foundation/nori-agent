import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const removed = 'docs/plugins/sdk-migration/removed-surfaces.md';
export const schema = ':(glob)**/openclaw-schema-versions.ts';

export function gitAt(cwd) {
  return (...args) => execFileSync('git', args, {
    cwd, encoding: 'utf8', timeout: 300_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
  }).trimEnd();
}

// Keep FETCH_HEAD, refs, shallow boundaries and even lazy blob downloads out of the pin.
export function withHistory(url, ref, inspect) {
  const dir = mkdtempSync(join(tmpdir(), 'openclaw-history-'));
  try {
    const git = gitAt(dir);
    git('init', '--bare', '--quiet');
    git('remote', 'add', 'origin', url);
    git('fetch', '--quiet', '--no-tags', '--filter=blob:none', 'origin', ref);
    const head = git('rev-parse', 'FETCH_HEAD^{commit}');
    if (git('rev-parse', '--is-shallow-repository') !== 'false') throw new Error('Incomplete upstream history');
    return inspect(git, head);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function extendedStable(tags) {
  const candidates = tags.split('\n').flatMap(line => {
    const match = line.match(/\srefs\/tags\/(v?(\d{4})\.([1-9]|1[0-2])\.(3[3-9]))$/);
    return match ? [{ name: match[1], order: +match[2] * 10000 + +match[3] * 100 + +match[4] }] : [];
  });
  const latest = candidates.sort((a, b) => b.order - a.order)[0];
  if (!latest) throw new Error('No extended-stable tag (.33–.39) found');
  return latest.name;
}

function additions(git, from, to, path) {
  return git('diff', '--no-renames', '-U0', from, to, '--', path).split('\n')
    .filter(line => line.startsWith('+') && !line.startsWith('+++ '))
    .map(line => line.slice(1).trim()).filter(Boolean);
}

function sdkDiff(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].sort().flatMap(key => {
    if (!key.startsWith('./plugin-sdk/')) return [];
    const old = JSON.stringify(before[key]);
    const next = JSON.stringify(after[key]);
    return old === next ? [] : [`${key}  ${old ?? '(absent)'} → ${next ?? '(absent)'}`];
  });
}

export function updateReport(url, from, ref) {
  return withHistory(url, ref, (git, to) => {
    // An extended-stable maintenance branch can diverge from the pinned release.
    git('update-ref', 'refs/report/candidate', to);
    git('fetch', '--quiet', '--no-tags', '--filter=blob:none', 'origin', from);
    const count = git('rev-list', '--count', `${from}..${to}`);
    const [before, after] = [from, to].map(sha => JSON.parse(git('show', `${sha}:package.json`)));
    const notes = additions(git, from, to, 'CHANGELOG.md');
    const changes = git('diff', '--no-renames', from, to, '--', schema);
    const field = key => `${key}  ${JSON.stringify(before[key]) ?? "(absent)"} → ${JSON.stringify(after[key]) ?? "(absent)"}`;
    return [
      `OpenClaw ${from} → ${ref} (${to})`, `Commits: ${count}`,
      '\nRelease notes (CHANGELOG.md additions, first 20 lines)',
      notes.slice(0, 20).join('\n') || '(none)',
      '\nPlugin SDK exports',
      sdkDiff(before.exports ?? {}, after.exports ?? {}).join('\n') || '(unchanged)',
      '\nRemoved surfaces (additions)',
      additions(git, from, to, removed).join('\n') || '(none)',
      '\nSchema versions', changes ? `WARNING: one-way migration\n${changes}` : '(unchanged)',
      '\nPR checklist', field('version'), field('engines'), field('packageManager'),
      'Mirror packageManager in root package.json and version in plugin peerDependencies.openclaw.',
      'Check engines against CI Node and deploy/nori-updater.example.json nodeVersion.',
    ].join('\n');
  });
}
