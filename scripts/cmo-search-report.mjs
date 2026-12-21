// Offline only. Never load providers, browse a result, post a card or run an agent.
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const legacy = /^\d{4}-\d{2}-\d{2}-[0-3]\.json$/;
const grades = /^labels-[\w-]+\.json$/;
const live = /^pair-[a-f0-9-]+\.json$/;
const normalize = text => text.trim().toLowerCase().replace(/\s+/gu, ' ');
const blindKey = hit => createHash('sha256').update(hit.id + normalize(hit.title) + normalize(hit.description))
  .digest('hex').slice(0, 12);

function privatePath(path, directory = false) {
  const stat = lstatSync(path);
  if ((directory ? !stat.isDirectory() : !stat.isFile()) || stat.uid !== process.getuid() || (stat.mode & 0o077))
    throw new Error('Expected owner-only trial data');
  return path;
}

export function importPilot(root, source) {
  const files = readdirSync(privatePath(source, true)).filter(name => legacy.test(name) || grades.test(name));
  if (!files.some(name => legacy.test(name))) throw new Error('No pilot samples');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  privatePath(root, true);
  for (const name of files) {
    const bytes = readFileSync(privatePath(join(source, name)));
    JSON.parse(bytes.toString());
    const dest = join(root, name);
    try {
      writeFileSync(dest, bytes, { flag: 'wx', mode: 0o600 });
    } catch (e) {
      if (e.code !== 'EEXIST' || !readFileSync(privatePath(dest)).equals(bytes)) throw e;
    }
  }
  return { verifiedFiles: files.length };
}

function metrics(arms, labels) {
  const good = arms.filter(a => !a.error);
  const latency = good.map(a => a.ms).sort((a,b) => a-b);
  const hits = good.flatMap(a => a.samples);
  const rated = hits.filter(h => labels.has(blindKey(h)));
  const unique = list => new Set(list.map(h => h.id)).size;
  const sum = field => good.length && good.every(a => Number.isFinite(a[field]))
    ? good.reduce((n,a) => n + a[field], 0) : null;
  const n = latency.length;
  return {
    calls: arms.length, errors: arms.length - good.length, empty: good.filter(a => !a.returned).length,
    cached: good.filter(a => a.cached).length,
    medianMs: n ? (latency[Math.floor(n/2)] + latency[Math.floor((n-1)/2)]) / 2 : null,
    returned: sum('returned'), eligible: hits.length, unique: unique(hits), unrated: hits.length - rated.length,
    usefulUnique: unique(rated.filter(h => labels.get(blindKey(h)) === 2)),
    costUSD: sum('costUSD'), credits: sum('credits'),
  };
}

export function report(root, blind = false) {
  const labels = new Map();
  const pool = new Map();
  const groups = { pilot: [], literalControl: [], discovery: [] };
  const read = name => JSON.parse(readFileSync(privatePath(join(root, name)), 'utf8'));
  const files = readdirSync(privatePath(root, true)).sort();
  for (const name of files) {
    if (grades.test(name)) {
      for (const [key, value] of Object.entries(read(name))) {
        if (![0,1,2].includes(value) || (labels.has(key) && labels.get(key) !== value))
          throw new Error('Invalid or conflicting label');
        labels.set(key, value);
      }
    } else if (live.test(name) || legacy.test(name)) {
      const row = read(name);
      if (live.test(name)) groups.discovery.push(row);
      else if (row.index === 3) groups.literalControl.push(row);
      else groups.pilot.push(row);
    }
  }
  const summary = {};
  for (const [group, rows] of Object.entries(groups)) {
    const matched = rows.filter(row => row.pair.every(a => !a.error));
    const all = rows.flatMap(r => r.pair);
    const pairs = matched.flatMap(r => r.pair);
    for (const arm of pairs) for (const hit of arm.samples) {
      const key = blindKey(hit);
      if (!labels.has(key) && group !== 'literalControl') pool.set(key, [hit.author, hit.title, hit.description]);
    }
    summary[group] = { dates: [...new Set(rows.map(r => r.day))].sort(), queries: rows.length,
      successfulQueries: matched.length, providers: {} };
    for (const name of new Set(all.map(a => a.provider))) {
      const select = a => a.provider === name;
      summary[group].providers[name] = { all: metrics(all.filter(select), labels), matched: metrics(pairs.filter(select), labels) };
    }
  }
  return blind ? Object.fromEntries([...pool].sort(([a],[b]) => a.localeCompare(b))) : summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, root, source] = process.argv.slice(2);
  if (!root || !['import', 'summary', 'blind'].includes(command) || (command === 'import' && !source))
    throw new Error('Use import <private-dir> <pilot-dir>, blind <private-dir> or summary <private-dir>.');
  if (command === 'blind') {
    for (const entry of Object.entries(report(root, true))) console.log(JSON.stringify(entry));
  } else console.log(JSON.stringify(command === 'import' ? importPilot(root, source) : report(root), null, 2));
}
