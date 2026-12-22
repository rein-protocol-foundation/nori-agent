import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, realpathSync } from 'node:fs';

// An accident guard, NOT a shell parser or a security boundary against arbitrary code.
const canonical = value => {
  const absolute = path.resolve(value);
  try { return realpathSync(absolute); } catch {
    const parent = path.dirname(absolute);
    return parent === absolute ? absolute : path.join(canonical(parent), path.basename(absolute));
  }
};

// OpenClaw's compact Tool Search dispatcher (`tool_call` on 2026.9, `dispatch_action` on
// 2026.11+) carries the real tool as { id, args }. Guard the inner call as well, so the check
// does not depend on whether the host also hooks the nested invocation.
const DISPATCH_TOOL_NAMES = new Set(['tool_call', 'dispatch_action']);
export const unwrapDispatch = event => {
  if (!DISPATCH_TOOL_NAMES.has(event?.toolName)) return event;
  const p = event.params ?? {};
  const id = typeof p.id === 'string' ? p.id.replace(/^openclaw:core:/, '') : '';
  return { toolName: id, params: p.args && typeof p.args === 'object' ? p.args : {} };
};

// Paths longer or deeper than this cannot be opened (or are not plausible paths); they are
// skipped as operands, and a working directory beyond them is refused outright.
const MAX_PATH_LENGTH = 4096;
const MAX_PATH_DEPTH = 128;
export const pathTooLarge = absolute => absolute.length > MAX_PATH_LENGTH ||
  absolute.split('/').length - 1 > MAX_PATH_DEPTH;

// Per-call filesystem view. canon() walks down from `/` through existing directories, stops at the
// first missing name, resolves symlinks once at the deepest existing directory and appends the
// missing tail. Cost per path is bounded by its existing depth; caches hold existing directories
// plus one missing name per path.
const makeResolver = () => {
  const existsMemo = new Map();
  const exists = value => {
    let result = existsMemo.get(value);
    if (result === undefined) existsMemo.set(value, result = existsSync(value));
    return result;
  };
  const realMemo = new Map();
  const real = dir => {
    let result = realMemo.get(dir);
    if (result === undefined) {
      try { result = realpathSync(dir); } catch { result = dir; }
      realMemo.set(dir, result);
    }
    return result;
  };
  // The parent of the previous path, canonical, and whether it exists: operands that share a
  // directory (the usual case) cost one lookup instead of a walk from `/`.
  let lastDir, lastDirCanon, lastDirExists;
  const canon = value => {
    const absolute = path.resolve(value);
    const dir = path.dirname(absolute);
    if (dir !== absolute && dir === lastDir) {
      const name = path.basename(absolute);
      if (lastDirExists && exists(absolute)) return real(absolute);
      return path.join(lastDirCanon, name);
    }
    const parentWalk = walk(dir);
    lastDir = dir;
    lastDirCanon = parentWalk.result;
    lastDirExists = parentWalk.complete;
    return walk(absolute).result;
  };
  const walk = absolute => {
    const segments = absolute.split('/').filter(Boolean);
    let existing = '/';
    let index = 0;
    for (; index < segments.length; index++) {
      const next = existing === '/' ? `/${segments[index]}` : `${existing}/${segments[index]}`;
      if (!exists(next)) break;
      existing = next;
    }
    const base = real(existing);
    return { complete: index === segments.length, base,
      result: index < segments.length ? path.join(base, ...segments.slice(index)) : base };
  };
  // Canonical deepest existing directory of a path (where a `.git` could be).
  const existingDir = value => walk(path.resolve(value)).base;
  return { exists, canon, existingDir };
};

const workdirBlocked = { block: true, blockReason:
  'Nori host guard: the working directory is too long or too deep to be a real path. Use an existing directory.' };
const MAX_DELETION_OPERANDS = 20_000;

export function createHostGuard({ protectedPaths, defaultCwd, readProtection }) {
  const roots = protectedPaths.map(canonical);
  const overlapsWith = canon => value => {
    const target = canon(value);
    return roots.some(root => target === root || target.startsWith(root + '/') ||
      root.startsWith(target === '/' ? '/' : target + '/'));
  };
  const blocked = () => ({ block: true, blockReason:
    'Nori host guard: deletion of system files, Nori runtime or core plugins is prohibited. Edit in place; do not bypass this guard. Ordinary project files remain writable.' });
  const { credentials, ...diagnosticProtection } = readProtection ?? {};
  const readGuard = readProtection ? createReadGuard(diagnosticProtection, defaultCwd) : undefined;
  // Baseline for all sessions. The live plugin can grant local use after private Slack verification.
  // Its walkablePaths (logs, media) keep tree walks there possible below a credential glob's fixed directory.
  const credentialGuard = credentials ? createReadGuard({ ...credentials, home: credentials.home ?? readProtection.home,
    walkablePaths: credentials.walkablePaths ?? [], exemptSessionKeys: [] }, defaultCwd, credentialBlockReason, false,
    diagnosticProtection.exemptSessionKeys) : undefined;
  const deletionGuard = (event, cwd, resolver) => {
    const overlaps = overlapsWith(resolver.canon);
    const args = event.params ?? {};
    if (event.toolName === 'apply_patch') {
      const patch = args.input ?? args.patch ?? '';
      for (const match of patch.matchAll(/^\*\*\* Delete File:\s*(.+)$/gm)) {
        const target = path.resolve(cwd, match[1].trim());
        if (!pathTooLarge(target) && overlaps(target)) return blocked();
      }
    }
    if (event.toolName !== 'exec') return;
    const command = args.command ?? '';
    // `find … -delete` and `rsync … --delete` without `[\s\S]*`, which backtracks quadratically.
    const before = (pattern, flag) => { const match = pattern.exec(command); return !!match && command.lastIndexOf(flag) > match.index; };
    if (!/\b(?:rm|rmdir|unlink|shred|rmtree|remove|removedirs)\b|\bgit\s+clean\b/.test(command) &&
        !before(/\bfind\b/, '-delete') && !before(/\brsync\b/, '--delete')) return;
    // Catch literal operands, quoted paths and cd targets. Expansion/indirection cannot be
    // reliably evaluated here; operating instructions prohibit circumventing the guard.
    const tokens = new Set(command.match(/"[^"]*"|'[^']*'|[^\s;&|<>]+/g) ?? []);
    if (overlaps(cwd)) return blocked();
    // A deletion command with this many distinct literal operands is not checked one by one.
    if (tokens.size > MAX_DELETION_OPERANDS) return { block: true, blockReason:
      `Nori host guard: a deletion command with more than ${MAX_DELETION_OPERANDS} distinct literal operands is not checked one by one. Split it or delete by directory.` };
    for (let token of tokens) {
      token = token.replace(/^['"]|['"]$/g, '').replace(/[,*?].*$/, '');
      if (!token || token.startsWith('-')) continue;
      const target = path.resolve(cwd, token);
      if (!pathTooLarge(target) && overlaps(target)) return blocked();
    }
  };
  return (outer, ctx) => {
    const event = unwrapDispatch(outer);
    const args = event?.params ?? {};
    const workdir = args.workdir ?? args.cwd;
    const cwd = path.resolve(typeof workdir === 'string' && workdir ? workdir : defaultCwd);
    if (pathTooLarge(cwd)) return workdirBlocked;
    const resolver = makeResolver();
    return deletionGuard(event, cwd, resolver) ?? credentialGuard?.(event, ctx, cwd, resolver) ?? readGuard?.(event, ctx, cwd, resolver);
  };
}

// ---------------------------------------------------------------------------------------------
// Channel read boundary. Tool calls whose literal arguments name protected runtime state,
// credentials or plugin source are refused outside the exempt (operator/development) sessions.
// Like the deletion guard this reads literal tool arguments: variables, command substitution,
// encodings and scripts can evade it, and the operating guidance forbids that. It is not
// OS-level isolation.

export const readBlockReason =
  'Nori host guard: this session may not read, list, search or copy Nori runtime state, session ' +
  'databases, logs, environment, provider or login configuration, credentials or plugin source. Do ' +
  'the requested task with its own tools; host diagnostics need an operator in the development ' +
  'channel. Do not retry through other paths, scripts or encodings.';

export const credentialBlockReason =
  'Nori host guard: credentials (environment files, SSH keys, GitHub, provider and login credentials, the ' +
  'process environment) are protected in this context. Use them only through the commands that need ' +
  'them, such as git push or gh pr create. Do not retry through other paths, scripts or encodings.';

// A scheduled run has no reader for a refusal: the model writes a summary, the run ends `ok` and
// no failure alert fires (the December 2026 AI news outage). Its session key is
// `agent:<agentId>:cron:<job id>`, optionally followed by `:run:<id>`.
const CRON_SESSION = /^agent:([a-z][a-z0-9_-]*):cron:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::|$)/;
export const cronSessionOf = sessionKey => {
  const match = CRON_SESSION.exec(String(sessionKey ?? '').trim().toLowerCase());
  return match ? { agentId: match[1], jobId: match[2] } : undefined;
};

/** Which rule a guard refusal came from, for logs that must not carry the refused arguments. */
export const guardRuleOf = blockReason => blockReason === credentialBlockReason ? 'credential'
  : blockReason === readBlockReason ? 'runtime-read'
  : /\bdeletion\b/.test(String(blockReason)) ? 'deletion'
  : /working directory/.test(String(blockReason)) ? 'workdir' : 'other';

const inside = (target, root) => target === root || target.startsWith(root === '/' ? '/' : root + '/');
const globSource = glob => glob.split(/(\*\*\/|\*\*|\*|\?)/).map(part =>
  part === '**/' ? '(?:.*/)?' : part === '**' ? '.*' : part === '*' ? '[^/]*' : part === '?' ? '[^/]' :
    part.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('');
const globMatcher = globs => globs.length
  ? new RegExp(`^(?:${globs.map(globSource).join('|')})$`, 'i') : { test: () => false };
const WILDCARD = /[*?[]/;

// Native host file tools (group:fs plus path-taking media/memory/message tools) and shell tools.
const pathTools = new Set(['read', 'write', 'edit', 'ls', 'pdf', 'view_image', 'image', 'memory_get', 'message']);
const PATH_KEY = /^(?:path|paths|file_?path|file_?paths|file|files|dir|directory|image|images|pdf|pdfs|media|media_?urls?|attachment|attachments)$/i;
const shellTools = new Set(['exec', 'process', 'terminal', 'bash']);

// Command position: start, after a separator, `$(`, a backtick, `sh -c` or a launcher word.
const CMD = String.raw`(?:^|[;&|(\x60\n]|\$\(|\b(?:xargs|nohup|time|exec|command)(?=\s)|\bsudo(?:\s+(?:-[ugCDhpRTU]\s+[^\s-]\S*|-[A-Za-z]+)){0,8}(?=\s)|\b(?:ba|z|da)?sh\s+-[a-z]*c(?=\s)|(?:^|\s)(?:if|then|else|do|while|until|!)(?=\s))[ \t]*(?:/(?:[\w.+-]+/)*)?`;
// Commands that walk directory trees; an ancestor of protected data is refused for these.
const DISCOVERY = new RegExp(String.raw`${CMD}(?:rg|fd|fdfind|find|tree)(?=[\s;&|)]|$)`);
// -maxdepth is a find predicate. In a short option cluster the unsafe letter can occur anywhere.
const UNSAFE_DISCOVERY = /\s(?:-(?:exec|execdir|ok|okdir|delete|fprint\w*|fprintf)|--(?:no-ignore[\w-]*|hidden|unrestricted|pre|follow|exec|exec-batch))(?:[=\s;&|)]|$)|\s-(?!maxdepth\b)[a-zA-Z]*[uHLxX]/;
// Normalize only the quoted pattern operand within each find invocation, before spellings
// strips quotes and merges fragments. Keep path prefixes for the ordinary credential checks.
const FIND_CALL = new RegExp(String.raw`${CMD}find(?=\s)[^;&|()\x60\n]*`, 'g');
const findPatterns = text => text.replace(FIND_CALL, call =>
  call.replace(/(\s-i?(?:name|path)\s+)(['"])([^'"\s$\\]+)\2(?=\s|$)/g,
    (_, flag, quote, pattern) => flag + quote + pattern.replace(/[*?]/g, '') + quote));
const RECURSIVE = new RegExp([
  String.raw`${CMD}(?:ag|ack|du|tar|zip|7z|locate|rsync)(?=[\s;&|)]|$)`,
  String.raw`\b[ef]?grep\b[^;&|\n]{0,200}\s-(?:[a-zA-Z]*[rR]|-recursive|-dereference-recursive)`,
  String.raw`\b(?:cp|scp)\b[^;&|\n]{0,200}\s-(?:[a-zA-Z]*[rRa]|-recursive|-archive)`,
  String.raw`\b(?:ls|chmod|chown)\b[^;&|\n]{0,200}\s-(?:[a-zA-Z]*R|-recursive)`,
].join('|'));
const END = String.raw`[ \t]*(?:$|[|;&>)\n\x60]|\d+>)`;
// Commands that print the inherited environment (exec children inherit the gateway's), another
// process's environment, or the gateway journal.
const ENVIRONMENT_DUMP = new RegExp([
  String.raw`${CMD}printenv\b`,
  String.raw`${CMD}env(?:\s+(?:-0|--null|-i|--ignore-environment|-u\s+\S+|--unset=\S+|--)){0,8}${END}`,
  String.raw`${CMD}(?:export|declare|typeset)(?:\s+-[a-zA-Z]+){0,8}${END}`,
  String.raw`${CMD}set${END}`,
  String.raw`${CMD}compgen\s+-[a-zA-Z]*[ev]`,
  String.raw`${CMD}ps\s+[a-zA-Z]*e[a-zA-Z]*(?=\s|$)`,
  String.raw`\bsystemctl\b[^;&|\n]{0,200}\b(?:show-environment|Environment)\b`,
  String.raw`/proc/[^/\s'"]+/environ\b`,
].join('|'));
// The gateway journal and full unit properties: runtime diagnostics, readable in the exempt sessions.
const JOURNAL_DUMP = new RegExp([
  String.raw`${CMD}(?:sudo\s+)?journalctl\b`,
  String.raw`\bsystemctl\b(?![^;&|\n]{0,200}(?:\s-p\b|--property))[^;&|\n]{0,200}\sshow\b`,
].join('|'));
// Git subcommands that print repository contents. A patch option always prints contents;
// show/diff print them unless an output-only option is given; archive, bundle, cat-file,
// format-patch and grep always do; log, whatchanged and stash show only with a patch option.
const GIT_ALWAYS = new Set(['grep', 'archive', 'cat-file', 'format-patch', 'bundle']);
const GIT_PATCH = /^(?:-p|-u|-U\d*|--unified(?:=.*)?|--patch.*|--cc|-c|-m|--full-diff|--word-diff.*|--binary|-[LGS].*)$/;
const GIT_OUTPUT_ONLY = /^(?:--stat.*|--shortstat|--numstat|--dirstat.*|--raw|--compact-summary|--name-only|--name-status|--summary|-s|--no-patch|--quiet|--exit-code)$/;
// Subcommands that produce diffs; patch options mean something else elsewhere (commit -m, push -u).
const GIT_DIFFING = new Set(['log', 'show', 'diff', 'whatchanged', 'stash', 'reflog', 'diff-tree', 'diff-index', 'diff-files', 'range-diff']);
const GIT_CALL = new RegExp(String.raw`${CMD}git(?![\w-])((?:[ \t]+[^\s;&|)]+)*)`, 'g');
const gitInvocations = text => {
  const found = [];
  for (const match of text.matchAll(GIT_CALL)) {
    const words = match[1].trim().split(/\s+/).filter(Boolean);
    const dirs = [];
    let index = 0;
    for (; index < words.length && words[index].startsWith('-'); index++) {
      const word = words[index];
      if (word === '-C' && words[index + 1]) dirs.push(words[++index]);
      else if (word === '-c') index++;
      else if (/^--(?:git-dir|work-tree)=/.test(word)) dirs.push(word.slice(word.indexOf('=') + 1));
      else if (/^--(?:git-dir|work-tree)$/.test(word) && words[index + 1]) dirs.push(words[++index]);
    }
    const sub = words[index] ?? '';
    const rest = words.slice(index + 1);
    const diffing = GIT_DIFFING.has(sub) && (sub !== 'stash' || rest[0] === 'show' || rest[0] === 'list');
    const patch = diffing && rest.some(word => GIT_PATCH.test(word));
    const content = GIT_ALWAYS.has(sub) || patch ||
      ((sub === 'show' || sub === 'diff') && !rest.some(word => GIT_OUTPUT_ONLY.test(word)));
    found.push({ dirs, content: content && sub !== '' });
  }
  return found;
};

// Commands that print a stored credential without naming its file (credential guard only).
const CREDENTIAL_PRINT = new RegExp([
  String.raw`${CMD}gh\s+auth\s+token\b`,
  String.raw`${CMD}gh\s+auth\s+status\b[^;&|\n]{0,200}(?:\s-[a-zA-Z]*t\b|--show-token)`,
  String.raw`${CMD}git\s+credential(?:-[a-z]+)?\s+(?:fill|get)\b`,
].join('|'));
const printsCredential = text => /\b(?:gh|git)\b/.test(text) && CREDENTIAL_PRINT.test(text);

// Linear prefilter: the full pattern only runs when one of its command words is present.
const ENVIRONMENT_WORDS = /env|export|declare|typeset|\bset\b|compgen|\bps\b|journalctl|systemctl/;
const dumpsEnvironment = (text, journal = true) => ENVIRONMENT_WORDS.test(text) &&
  (ENVIRONMENT_DUMP.test(text) || (journal && JOURNAL_DUMP.test(text)));

// Spellings the shell treats as the same path: braces (path-like groups only), sequences,
// character classes and backslash escapes.
const BRACE = /(?<!\$)\{([^{}\s"':,]*(?:,[^{}\s"':,]*)+)\}/;
const expandBraces = text => {
  const groups = text.match(new RegExp(BRACE.source, 'g')) ?? [];
  const combinations = groups.reduce((total, group) => total * (group.split(',').length), 1);
  if (combinations > 64 || combinations * text.length > 200_000) return [text.replace(new RegExp(BRACE.source, 'g'), '*')];
  let variants = [text];
  for (let changed = true; changed;) {
    changed = false;
    variants = variants.flatMap(variant => {
      const match = BRACE.exec(variant);
      if (!match) return [variant];
      changed = true;
      return match[1].split(',').map(alt => variant.slice(0, match.index) + alt + variant.slice(match.index + match[0].length));
    });
  }
  return variants;
};
const spellings = text => {
  const unquoted = text.replace(/["']/g, '');
  const unescaped = unquoted.replace(/\\(.)/g, '$1');
  const generalized = unescaped.replace(/\[[^[\]\s/]*\]/g, '?').replace(/(?<!\$)\{[\w-]*\.\.[\w-]*\}/g, '*');
  return [...new Set([text, unquoted, unescaped, generalized])].flatMap(expandBraces);
};

const strings = value => typeof value === 'string' ? [value]
  : Array.isArray(value) ? value.flatMap(strings) : [];

export function createReadGuard({ paths = [], globs = [], names = [], walkablePaths = [], globExceptPaths = [], exemptSessionKeys = [], home }, defaultCwd, blockReason = readBlockReason, journal = true, developmentKeys = []) {
  // The credential guard (journal=false) also refuses commands that print a stored credential.
  const dumps = text => dumpsEnvironment(text, journal) || (!journal && printsCredential(text));
  for (const value of [...paths, ...globs, ...walkablePaths, ...globExceptPaths])
    if (!path.isAbsolute(value)) throw new Error(`rein-host-guard: readProtection path must be absolute: ${value}`);
  if (names.some(name => name.includes('/'))) throw new Error('rein-host-guard: readProtection names are basenames');
  const pathGlobs = globMatcher(globs);
  const nameGlobs = globMatcher(names);
  const roots = paths.map(canonical);
  // Tree walks are refused inside a glob's fixed prefix (it could reach a matching file),
  // except under explicitly walkable directories such as inbound media.
  const globRoots = globs.map(glob => canonical(glob.split(WILDCARD)[0].replace(/\/[^/]*$/, '') || '/'));
  const walkable = walkablePaths.map(canonical);
  // JSON files that the globs do not cover, such as a scheduled job's own state and ledgers: an
  // exact `.json` file, or `.json` files below a directory. Every other glob match there (`.env`,
  // `.key`, `.sqlite`, `.json.bak`), `paths` and `names` still apply; walking needs walkablePaths.
  // An entry must be a normalized literal path strictly inside a glob's fixed directory, so a
  // typo such as `/`, the glob root itself or `state/..` cannot switch the globs off.
  for (const value of globExceptPaths) {
    if (WILDCARD.test(value) || path.normalize(value) !== value || value.endsWith('/') ||
        !globs.some(glob => {
          const root = glob.split(WILDCARD)[0].replace(/\/[^/]*$/, '') || '/';
          // Matching uses resolved paths, so a symlinked entry must also resolve inside the root.
          const [real, realRoot] = [canonical(value), canonical(root)];
          return value !== root && inside(value, root) && real !== realRoot && inside(real, realRoot);
        }))
      throw new Error(`rein-host-guard: globExceptPaths entry must be a literal path inside a glob directory: ${value}`);
  }
  const globExcept = globExceptPaths.map(canonical);
  const exceptedJson = target => /\.json$/i.test(target) && globExcept.some(root => inside(target, root));
  const exempt = exemptSessionKeys.map(key => String(key).trim().toLowerCase()).filter(Boolean);
  // Only main's explicitly exempt Slack channels and their threads get checkout access.
  const development = new Set(developmentKeys.map(key => key.trim().toLowerCase())
    .filter(key => /^agent:main:slack:channel:[a-z0-9]+$/.test(key)));
  const checkout = development.size && path.basename(defaultCwd) === 'workspace' ? canonical(path.dirname(defaultCwd)) : undefined;
  const homeDir = home ?? process.env.HOME ?? '';
  const isExempt = sessionKey => {
    const key = String(sessionKey ?? '').trim().toLowerCase();
    return key !== '' && exempt.some(prefix => key === prefix || key.startsWith(prefix + ':'));
  };
  const expandHome = text => homeDir ? text
    .replace(/\$\{HOME\}|\$HOME\b/g, homeDir)
    .replace(/(^|[\s'"=:(])~(?=\/|$|[\s'";&|)])/g, `$1${homeDir}`) : text;
  const protectedName = value => {
    const base = path.basename(value);
    return nameGlobs.test(base) || nameGlobs.test(base.replace(/[*?[].*$/, ''));
  };

  return (event, ctx, callCwd, resolver = makeResolver()) => {
    if (isExempt(ctx?.sessionKey)) return;
    const args = event?.params ?? {};
    const workdir = args.workdir ?? args.cwd;
    const cwd = callCwd ?? path.resolve(typeof workdir === 'string' && workdir ? workdir : defaultCwd);
    if (pathTooLarge(cwd)) return workdirBlocked;
    const { exists, canon, existingDir } = resolver;
    // Only ancestors that contain protected data can turn a relative path into a protected one.
    const ancestors = [];
    for (let dir = path.dirname(cwd); dir !== path.dirname(dir); dir = path.dirname(dir)) {
      const real = canon(dir);
      if ([...roots, ...globRoots].some(root => inside(root, real) || inside(root, dir))) ancestors.push(dir);
    }
    const session = String(ctx?.sessionKey ?? '').trim().toLowerCase();
    const developer = (!ctx?.agentId || ctx.agentId === 'main') && development.has(session.replace(/:thread:[0-9]+(?:\.[0-9]+)?$/, ''));
    const protectedTarget = (absolute, walk, inspectCheckout = false) => {
      if (pathTooLarge(absolute)) return false;
      const target = canon(absolute);
      if (roots.some(root => inside(target, root)) ||
          (pathGlobs.test(target) && !exceptedJson(target))) return true;
      // Relax only the inferred ancestor walk. Literal protected targets above still win.
      if (!walk || (developer && inspectCheckout && target === checkout)) return false;
      if (roots.some(root => inside(root, target)) || globRoots.some(root => inside(root, target))) return true;
      return globRoots.some(root => inside(target, root)) && !walkable.some(root => inside(target, root));
    };
    // Text that cannot be a path (too long, or a segment over the kernel's name limit), such as
    // an inline base64 blob, is not resolved.
    const pathLike = literal => {
      if (literal.length > 4096) return false;
      const segments = literal.split('/');
      return segments.length <= 128 && segments.every(segment => segment.length <= 255);
    };
    // Relative paths resolve against every base. A multi-segment path whose first segment exists
    // under none of them is also tried against the working directory's ancestors (e.g.
    // `runtime/openclaw/state` typed from the workspace); a project's own `plugins/new.js` is not.
    // Relative resolution has a fixed budget per call so very large scripts stay fast; beyond it
    // only absolute paths and protected names are checked.
    // Charged per resolved path, scaled by its length: walking a path costs time and memory in
    // proportion to its length, so a very long working directory gets fewer resolutions.
    let relativeBudget = 50_000;
    const cost = dirs => dirs.reduce((total, dir) => total + 1 + (dir.length >> 7), 0);
    const resolveAll = (bases, literal) => {
      if (!pathLike(literal)) return [];
      if (path.isAbsolute(literal)) return [path.resolve(literal)];
      if ((relativeBudget -= cost(bases)) < 0) return [];
      const direct = bases.map(base => path.resolve(base, literal));
      const segments = literal.split('/').filter(Boolean);
      if (segments.length < 2 || bases.some(base => exists(path.resolve(base, segments[0])))) return direct;
      if ((relativeBudget -= cost(ancestors)) < 0) return direct;
      return [...direct, ...ancestors.map(dir => path.resolve(dir, literal))];
    };
    // Repository top for a directory; every directory visited on the way up is cached.
    const gitTopMemo = new Map();
    const gitTop = dir => {
      const visited = [];
      let result;
      for (let current = existingDir(dir); ; current = path.dirname(current)) {
        if (gitTopMemo.has(current)) { result = gitTopMemo.get(current); break; }
        visited.push(current);
        if (exists(path.join(current, '.git'))) { result = current; break; }
        if (current === path.dirname(current)) { result = undefined; break; }
      }
      for (const visitedDir of visited) gitTopMemo.set(visitedDir, result);
      return result;
    };
    const checkPath = value => {
      if (typeof value !== 'string' || !value.trim()) return false;
      let expanded = expandHome(value.trim());
      if (/^file:/i.test(expanded)) {
        try { expanded = fileURLToPath(expanded); } catch { return true; }
      }
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(expanded)) return false;
      return protectedName(expanded) || dumps(expanded) ||
        resolveAll([cwd], expanded).some(candidate => protectedTarget(candidate, false));
    };
    const checkCommand = text => {
      // A jq selector such as .[] or .[0] becomes .? during shell character class
      // expansion. Keep scanning the filter and the rest of the pipeline for literal secrets.
      const expanded = expandHome(String(text));
      const query = developer ? expanded.replace(/(?:^|[\s|])(?:--jq|-q|jq(?:[ \t]+-[a-zA-Z]+){0,4})(?:[ \t]+|=)(?:'[^']*'|"[^"]*"|[^\s;&|]+)/g,
        arg => arg.replace(/(\.\w*)\[\d*\]\??/g, '$1')) : expanded;
      const variants = spellings(query);
      if (variants.some(dumps)) return true;
      const strictWalk = variants.some(variant => RECURSIVE.test(variant));
      const recursive = strictWalk || variants.some(variant => DISCOVERY.test(variant));
      const discovery = developer && recursive && !strictWalk && !variants.some(variant => UNSAFE_DISCOVERY.test(variant));
      const commands = discovery && query.includes('find') ? spellings(findPatterns(query)) : variants;
      // Bounded: a long script with many cd lines must not multiply the work.
      const bases = new Set([cwd]);
      const addBases = dirs => { for (const dir of dirs) if (bases.size < 32) bases.add(dir); };
      const changeTargets = new Set();
      const fragments = new Set();
      let gitInRunDir = false;
      let runDirs = [cwd];
      for (const variant of commands) {
        // Each cd target resolves from the directory before it, as in the shell.
        let current = [cwd];
        let changes = 0;
        for (const match of variant.matchAll(/(?:^|[\s;&|(])(?:cd|pushd)\s+([^\s;&|)]+)/g)) {
          changeTargets.add(match[1]);
          if (++changes > 64) break;
          current = [...new Set(resolveAll(current, match[1]))].slice(0, 8);
          addBases(current);
        }
        if (current[0] !== cwd) runDirs = [...new Set([...(runDirs[0] === cwd ? [] : runDirs), ...current])];
        for (const call of gitInvocations(variant)) {
          for (const dir of call.dirs) changeTargets.add(dir);
          const dirs = call.dirs.flatMap(dir => resolveAll(current, dir));
          addBases(dirs);
          if (!call.content) continue;
          if (!dirs.length) gitInRunDir = true;
          else for (const dir of dirs) if (protectedTarget(gitTop(dir) ?? dir, true, true)) return true;
        }
        // Shell special parameters (`$?`, `$#`, `$*`, `$@`, `$$`, `$!`, `$-`) expand to values, not
        // paths; without this, `echo "EXIT=$?"` reads as a wildcard walk of the working directory.
        for (const part of variant.replace(/\$(?:[?#*@!$-]|\{[?#*@!$-]\})/g, '').split(/[\s'"`;&|<>(){}[\],=:]+/)) {
          const fragment = part.replace(/^-+[A-Za-z]?(?=\/)/, '');
          if (fragment && !fragment.startsWith('-')) fragments.add(fragment);
        }
      }
      // Git commands that print contents read the whole repository they run in.
      if (gitInRunDir) for (const dir of runDirs) if (protectedTarget(gitTop(dir) ?? dir, true, true)) return true;
      // A tree walk with no explicit path operand searches the directory it runs in: the last
      // cd/git -C target, else the working directory. Explicit operands are checked below.
      if (recursive) {
        const operands = [...fragments].filter(fragment => !changeTargets.has(fragment) &&
          (fragment.includes('/') || fragment === '.' || fragment === '..' || WILDCARD.test(fragment)));
        if (!operands.length && runDirs.some(dir => protectedTarget(dir, true, discovery))) return true;
      }
      const baseList = [...bases];
      for (const fragment of fragments) {
        if (protectedName(fragment)) return true;
        // A directory change is not itself a walk of that directory.
        const walk = recursive && !changeTargets.has(fragment);
        // A wildcard lists or reads everything below its fixed directory: check that as a walk.
        const wildcard = WILDCARD.test(fragment);
        const fixed = wildcard ? fragment.split(WILDCARD)[0] : fragment;
        const literal = (wildcard && !fixed.endsWith('/') ? path.dirname(fixed || '.') : fixed) || '.';
        const inspectCheckout = discovery && !wildcard;
        if (resolveAll(baseList, literal).some(candidate => protectedTarget(candidate, walk || wildcard, inspectCheckout)))
          return true;
      }
      return false;
    };

    const tool = event?.toolName;
    let hit = false;
    if (pathTools.has(tool)) {
      hit = Object.entries(args).some(([key, value]) => PATH_KEY.test(key) && strings(value).some(checkPath));
    } else if (tool === 'apply_patch') {
      const patch = strings(args.input ?? args.patch).join('\n');
      hit = [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$|^\*\*\* Move to:\s*(.+)$/gm)]
        .some(match => checkPath(match[1] ?? match[2]));
    } else if (shellTools.has(tool)) {
      hit = Object.values(args).flatMap(strings).some(checkCommand);
    }
    return hit ? { block: true, blockReason } : undefined;
  };
}
