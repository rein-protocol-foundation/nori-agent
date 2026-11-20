import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { acceptanceRoot, acceptancePin, digest, verifyAcceptance } from './acceptance-dependency.mjs';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
const inside = (root, path) => { const rel = relative(root, path); return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel); };

export function privateDirectory(path) {
  if (existsSync(path)) {
    if (lstatSync(path).isSymbolicLink() || !lstatSync(path).isDirectory()) throw new Error('Acceptance storage must use real directories.');
  } else { privateDirectory(dirname(path)); mkdirSync(path, { mode: 0o700 }); }
}

export function acceptanceContext(root = acceptanceRoot) {
  const base = resolve(root, 'runtime/acceptance/nori');
  // Check every existing ancestor; a redirected runtime must not reach shared memory.
  for (let path = base; path !== dirname(path); path = dirname(path)) {
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error('Symlinked Acceptance storage is not supported.');
  }
  privateDirectory(base);
  chmodSync(base, 0o700);
  const cliHome = join(base, '.cli');
  privateDirectory(cliHome);
  return { root: resolve(root), base, cliHome };
}

export function localEnvironment(context, ambient = process.env) {
  // Do not inherit LobeHub credentials, organization tokens, or ambient CLI options.
  const env = {};
  for (const key of ['PATH', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'SystemRoot']) if (ambient[key]) env[key] = ambient[key];
  env.LOBEHUB_CLI_HOME = context.cliHome;
  env.LOBEHUB_ACCEPTANCE_DOWNLOADS = join(context.base, '.downloads');
  env.XDG_DOWNLOAD_DIR = env.LOBEHUB_ACCEPTANCE_DOWNLOADS;
  env.DO_NOT_TRACK = '1';
  return env;
}

export function initializeRound(context, subject, sourceRef) {
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(subject ?? '')) throw new Error('Use a lowercase subject slug (letters, digits and hyphens).');
  const acceptanceDir = join(context.base, 'standalone-' + subject);
  privateDirectory(acceptanceDir);
  const round = join(acceptanceDir, new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8));
  privateDirectory(round);
  privateDirectory(join(round, 'assets'));
  const git = args => spawnSync('git', ['-C', context.root, ...args], { encoding: 'utf8' });
  const revision = git(['rev-parse', 'HEAD']);
  const status = git(['status', '--porcelain']);
  writeJson(join(round, 'nori-provenance.json'), {
    format: 1, owner: 'nori', mode: 'local', initializedAt: new Date().toISOString(),
    environment: { platform: process.platform, arch: process.arch, host: hostname(), cwd: context.root },
    source: { ref: sourceRef || (revision.status === 0 ? revision.stdout.trim() : 'unspecified'), dirty: status.status === 0 ? status.stdout.length > 0 : null },
    skillCommit: acceptancePin.skill.commit, cliVersion: acceptancePin.cli.version,
    limitation: 'Initialization provenance; evidence capture time and target must be recorded by the execution owner. Not deployed-product acceptance.'
  });
  return round;
}

export function inspectTree(directory) {
  if (lstatSync(directory).isSymbolicLink() || !lstatSync(directory).isDirectory()) throw new Error('Acceptance directory must not be a symlink.');
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) throw new Error('Acceptance artifacts must be regular local files.');
    if (entry.isDirectory()) inspectTree(path);
  }
}

export function requireLocalTarget(context, target, roundRequired = false) {
  const path = resolve(target ?? '');
  if (!inside(context.base, path)) throw new Error('Use an initialized path inside runtime/acceptance/nori.');
  const parts = relative(context.base, path).split(sep);
  if (!parts[0].startsWith('standalone-') || parts.length > 2 || (roundRequired && parts.length !== 2)) throw new Error('Expected a local acceptance or round directory.');
  for (const part of parts) if (part.startsWith('.')) throw new Error('Invalid Acceptance path.');
  const acceptanceDir = join(context.base, parts[0]);
  inspectTree(acceptanceDir);
  const rounds = readdirSync(acceptanceDir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => join(acceptanceDir, e.name));
  for (const round of rounds) {
    const provenance = readJson(join(round, 'nori-provenance.json'));
    if (provenance.owner !== 'nori' || provenance.mode !== 'local') throw new Error('Missing Nori local ownership provenance.');
    if (existsSync(join(round, 'result.json'))) inspectReport(round);
    if (existsSync(join(round, 'nori-seal.json'))) verifySeal(round);
  }
  if (roundRequired && !existsSync(join(path, 'nori-provenance.json'))) throw new Error('Initialize this round first.');
  return { path, acceptanceDir };
}

export function inspectReport(round) {
  const result = readJson(join(round, 'result.json'));
  // The CLI remains the schema authority; this adds the private filesystem boundary.
  function check(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (key === 'path' || key === 'file') {
        if (typeof item !== 'string' || !item.startsWith('assets/') || !inside(join(round, 'assets'), resolve(round, item)) || !existsSync(resolve(round, item))) throw new Error('Evidence must reference an existing file in this round\'s assets/.');
      }
      if ((key === 'url' || key === 'src') && typeof item === 'string') throw new Error('Use local assets instead of remote evidence URLs.');
      check(item);
    }
  }
  check(result.cases);
  return result;
}

export function snapshotRound(round) {
  const files = {};
  function walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else files[relative(round, path)] = digest(readFileSync(path));
    }
  }
  walk(join(round, 'assets'));
  for (const name of ['result.json', 'proposal.md', 'report.md', 'nori-provenance.json']) if (existsSync(join(round, name))) files[name] = digest(readFileSync(join(round, name)));
  return files;
}

export function verifySeal(round) {
  const seal = readJson(join(round, 'nori-seal.json'));
  if (JSON.stringify(seal.files) !== JSON.stringify(snapshotRound(round))) throw new Error('Rendered round inputs changed. Restore the original inputs or initialize a new round.');
}

export function withAcceptanceLock(acceptanceDir, callback) {
  const lock = join(acceptanceDir, '.nori-lock');
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch (error) { if (error.code === 'EEXIST') throw new Error('Acceptance is busy; a prior interrupted run may need its .nori-lock inspected.'); throw error; }
  try { return callback(); } finally { rmSync(lock, { recursive: true }); }
}

export function renderOutcome(result, round, acceptanceDir) {
  let output;
  try { output = JSON.parse(result.stdout); }
  catch { return { code: result.status || 1, output: result.stdout ?? '', errors: (result.stderr ?? '') + 'No structured local render result was returned.\n' }; }
  const expectedReport = join(acceptanceDir, 'report.html');
  if (output.mode !== 'local' || output.reportPath !== expectedReport || output.reportUrl !== pathToFileURL(expectedReport).href || !existsSync(expectedReport)) {
    return { code: 1, output: result.stdout, errors: (result.stderr ?? '') + 'Render output did not identify the expected private local report.\n' };
  }
  // Even an incomplete rendered round is evidence history, and must not be edited.
  const seal = join(round, 'nori-seal.json');
  if (!existsSync(seal)) writeJson(seal, { format: 1, snapshottedAt: new Date().toISOString(), files: snapshotRound(round) });
  const incomplete = output.publicationStatus !== 'complete' || !output.planItems || output.cases !== output.planItems || output.droppedProgrammaticChecks?.length || output.unexecuted?.length || output.failedEvidence?.length || output.missingEvidence?.length;
  return {
    code: result.status || (incomplete ? 1 : 0), output: result.stdout,
    errors: (result.stderr ?? '') + (incomplete ? 'Local report retained with incomplete coverage; inspect the returned diagnostics and write repairs in a new round.\n' : '')
  };
}

export function commandFor(context, args) {
  const [command, target, ...options] = args;
  if (command === 'schema' && (!target || target === '--example') && options.length === 0) return ['acceptance', 'run', 'schema', ...(target ? ['--example', '--surface', 'cli'] : [])];
  if (!['render', 'validate', 'view', 'feedback'].includes(command)) throw new Error('Local commands: init, schema, validate, render, view, feedback. Publishing/login are not automatic commands.');
  const local = requireLocalTarget(context, target, ['render', 'validate'].includes(command));
  const flags = [];
  let reviews;
  for (let i = 0; i < options.length; i++) {
    const flag = options[i];
    if (!['--requirement', '--reviews'].includes(flag) || !options[i + 1] || options[i + 1].startsWith('--')) throw new Error('Only --requirement (render) and --reviews (render/view/feedback) are supported.');
    if (flag === '--requirement' && command !== 'render') throw new Error('--requirement is only supported for render.');
    if (flag === '--reviews') {
      if (command === 'validate') throw new Error('validate does not import reviews.');
      reviews = resolve(options[++i]);
      if (!inside(local.acceptanceDir, reviews) || !existsSync(reviews)) throw new Error('Copy the intended review download into this private acceptance directory first.');
      flags.push('--reviews', reviews);
    } else flags.push(flag, options[++i]);
  }
  // Avoid importing ambient Downloads on later reads. The initial render creates
  // a new random local acceptance ID; afterwards always supply its own review log.
  if (!reviews && command !== 'validate' && existsSync(join(local.acceptanceDir, 'acceptance.json'))) {
    const reviewsPath = existsSync(join(local.acceptanceDir, 'reviews.json'))
      ? join(local.acceptanceDir, 'reviews.json') : join(local.acceptanceDir, '.nori-no-reviews.json');
    if (!existsSync(reviewsPath)) writeJson(reviewsPath, { format: 1, acceptanceId: readJson(join(local.acceptanceDir, 'acceptance.json')).id, events: [] });
    flags.push('--reviews', reviewsPath);
  }
  if (['view', 'feedback'].includes(command) && !existsSync(join(local.acceptanceDir, 'acceptance.json'))) throw new Error('Render this local acceptance before reading it.');
  return ['acceptance', ...(['render', 'validate'].includes(command) ? ['run'] : []), command, local.path, ...flags, '--json'];
}

export function runAcceptance(args, { root = acceptanceRoot, spawn = spawnSync } = {}) {
  const context = acceptanceContext(root);
  if (args[0] === 'init') {
    if (args.length !== 2) throw new Error('Usage: acceptance init <subject-slug>');
    return { code: 0, output: JSON.stringify({ mode: 'local', owner: 'nori', roundDir: initializeRound(context, args[1]) }) + '\n' };
  }
  const native = commandFor(context, args);
  const binary = verifyAcceptance();
  const spawnOptions = { cwd: context.base, env: localEnvironment(context), encoding: 'utf8', timeout: 90_000, maxBuffer: 16 * 1024 * 1024 };
  const execute = () => {
    if (args[0] === 'render') {
      const validation = spawn(process.execPath, [binary, 'acceptance', 'run', 'validate', resolve(args[1]), '--json'], spawnOptions);
      if (validation.error) throw validation.error;
      if (validation.status !== 0) return { code: validation.status ?? 1, output: validation.stdout ?? '', errors: validation.stderr ?? '' };
    }
    const result = spawn(process.execPath, [binary, ...native], spawnOptions);
    if (result.error) throw result.error;
    if (args[0] === 'render') return renderOutcome(result, resolve(args[1]), dirname(resolve(args[1])));
    return { code: result.status ?? 1, output: result.stdout ?? '', errors: result.stderr ?? '' };
  };
  if (args[0] === 'schema') return execute();
  return withAcceptanceLock(requireLocalTarget(context, args[1]).acceptanceDir, execute);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = runAcceptance(process.argv.slice(2));
    process.stdout.write(result.output);
    if (result.errors) process.stderr.write(result.errors);
    process.exitCode = result.code;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
