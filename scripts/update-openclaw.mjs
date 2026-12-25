import { resolve } from 'node:path';
import { requireSource, upstream, run } from './runtime-env.mjs';
import { extendedStable, gitAt, updateReport } from './openclaw-history.mjs';

const args = process.argv.slice(2);
const stable = args.includes('--extended-stable');
const report = args.includes('--report');
const refs = args.filter(arg => !['--extended-stable', '--report'].includes(arg));
if (new Set(args).size !== args.length || refs.length > (stable ? 0 : 1) ||
    (refs.length && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(refs[0]))) {
  throw new Error('Usage: upstream:update [<branch|tag|commit> | --extended-stable] [--report]');
}
requireSource();
const git = gitAt(upstream);
if (!report && git('status', '--porcelain')) throw new Error('OpenClaw checkout has local changes. Preserve them before updating.');
const previous = git('rev-parse', 'HEAD');
const ref = stable ? 'refs/tags/' + extendedStable(git('ls-remote', '--tags', 'origin')) : refs[0] ?? 'main';
if (report) {
  const origin = git('remote', 'get-url', 'origin');
  const url = origin.includes(':') ? origin : resolve(upstream, origin);
  console.log(updateReport(url, previous, ref));
} else {
  run('git', ['fetch', '--depth=1', 'origin', ref], upstream);
  run('git', ['checkout', '--detach', 'FETCH_HEAD'], upstream);
  console.log(`Previous: ${previous}\nCandidate: ${git('rev-parse', 'HEAD')}`);
  console.log('Review upstream changes, install with its pinned pnpm, rebuild, run Rein tests and runtime inspection before committing the vendor/openclaw pointer. No service restarted.');
  console.log(`Rollback: git -C vendor/openclaw checkout --detach ${previous}`);
}
