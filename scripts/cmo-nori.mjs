#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { runAction } from '../plugins/rein-cmo/store.mjs';

const USAGE = `Usage: node scripts/cmo-nori.mjs [--db /absolute/state.sqlite] <action> [--input file.json|-]
NORI_CMO_DB supplies the database path when --db is omitted. JSON arguments default to {}.
Use --input - to read JSON from stdin. The host's effective Unix UID is recorded as the operator.`;

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    db: { type: 'string' }, input: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) { console.log(USAGE); return; }
  const [action] = positionals;
  const db = values.db ?? process.env.NORI_CMO_DB;
  if (positionals.length !== 1 || !db || !isAbsolute(db) || typeof process.geteuid !== 'function') {
    throw new Error(USAGE);
  }
  const args = values.input == null ? {} : JSON.parse(readFileSync(values.input === '-' ? 0 : values.input, 'utf8'));
  if (action === 'record_manual_receipt' || (action === 'reconcile_publication' && args.outcome === 'published')) {
    throw new Error('Verify the post from the interactive twitter-cli editor terminal.');
  }
  const result = runAction(db, action, args, { role: 'operator', id: `host:uid:${process.geteuid()}` });
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'failed') process.exitCode = 1;
}

try {
  main();
} catch (error) {
  if (error.code?.startsWith?.('ERR_SQLITE')) {
    console.error('CMO database access failed', error.code);
  } else {
    console.error(error.code ? `${error.code}: ${error.message}` : error.message);
  }
  process.exitCode = 1;
}
