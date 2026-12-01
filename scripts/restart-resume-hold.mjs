#!/usr/bin/env node
// Operator brake for OpenClaw 2026.11 restart-resume (#326). Before an emergency restart,
// hold the runaway session (or '*' for every session) so the gateway does not resume it.
//   node scripts/restart-resume-hold.mjs add <sessionKey|*> [--hours 6] [--reason operator]
//   node scripts/restart-resume-hold.mjs list
//   node scripts/restart-resume-hold.mjs clear <sessionKey|*|--all>
// State dir: --state-dir <dir>, else OPENCLAW_STATE_DIR, else this checkout's runtime/openclaw.
// On the host, run it as the gateway's user (not sudo) so the file stays readable to the gateway.
import { resolve } from 'node:path';
import { holdsPath, readHolds, writeHolds } from '../plugins/rein-router/restart-resume-holds.mjs';
import { environment } from './runtime-env.mjs';

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const stateDir = resolve(flag('--state-dir') ?? process.env.OPENCLAW_STATE_DIR ?? environment().OPENCLAW_STATE_DIR);
const hours = Number(flag('--hours') ?? 6);
const reason = flag('--reason') ?? 'operator';
const [command, key] = args;
const path = holdsPath(stateDir);
const now = Date.now();
const holds = Object.fromEntries(Object.entries(readHolds(path, {
  onError: code => { throw new Error(`cannot read ${path} (${code}); fix its owner or content first (the gateway runs without the brake meanwhile)`); },
})).filter(([, h]) => h?.until > now));
console.error(`holds file: ${path}`);
const fmt = ms => new Date(ms).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'short' });

if (command === 'add') {
  if (!key || !(hours > 0 && hours <= 72)) throw new Error('usage: add <sessionKey|*> [--hours 1-72] [--reason text]');
  holds[key] = { reason: reason.slice(0, 64), at: now, until: now + hours * 3_600_000 };
  writeHolds(path, holds);
  console.log(`held ${key} until ${fmt(holds[key].until)} (${holds[key].reason})`);
} else if (command === 'clear') {
  if (key === '--all') for (const k of Object.keys(holds)) delete holds[k];
  else if (key) delete holds[key];
  else throw new Error('usage: clear <sessionKey|*|--all>');
  writeHolds(path, holds);
  console.log(`remaining holds: ${Object.keys(holds).length}`);
} else if (command === 'list') {
  for (const [k, h] of Object.entries(holds)) console.log(`${k}\t${h.reason}\tuntil ${fmt(h.until)}`);
  if (!Object.keys(holds).length) console.log('no active holds');
} else {
  throw new Error('usage: add | list | clear (see header)');
}
