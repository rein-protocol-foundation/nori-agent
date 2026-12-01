#!/usr/bin/env node
// Counts #361 resend-notice events (`rein_steered_notice {...}` log lines) for the #363 observation week.
// Read-only: reads stdin (for example `journalctl -u nori-slack --since "7 days ago" --no-pager`), prints
// daily counts in Los Angeles time (labelled PST or PDT) and totals. No network, no model. A line that has the
// marker but no valid event is skipped and counted as malformed. Exit 0, or 2 on a usage error.
import { readFileSync } from 'node:fs';

const EVENTS = ['armed', 'sent', 'cancelled', 'expired', 'failed'];
const REASONS = ['own_turn', 'batch', 'gateway_stop'];
const MARKER = 'rein_steered_notice ';

function fail(message) {
  process.stderr.write(`steered-notice-report: ${message}\n`);
  process.exit(2);
}

if (process.argv.length > 2) fail(`usage: <log lines> | node scripts/steered-notice-report.mjs (unexpected argument ${process.argv[2]})`);

const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'short' });
const label = at => `${day.format(at)} ${zone.formatToParts(at).find(part => part.type === 'timeZoneName').value}`;
const empty = () => ({ ...Object.fromEntries(EVENTS.map(event => [event, 0])), reasons: Object.fromEntries(REASONS.map(reason => [reason, 0])) });
const days = new Map(), total = empty();
let malformed = 0;

const input = readFileSync(0, 'utf8');
input.split('\n').forEach((line, index) => {
  const at = line.indexOf(MARKER);
  if (at < 0) return;
  let event;
  try { event = JSON.parse(line.slice(at + MARKER.length)); } catch { event = undefined; }
  if (!EVENTS.includes(event?.event) || !Number.isFinite(event.at)) {
    malformed++;
    process.stderr.write(`steered-notice-report: skipped line ${index + 1}: no valid event\n`);
    return;
  }
  const key = label(new Date(event.at));
  if (!days.has(key)) days.set(key, empty());
  for (const bucket of [days.get(key), total]) {
    bucket[event.event]++;
    if (event.event === 'cancelled' && REASONS.includes(event.reason)) bucket.reasons[event.reason]++;
  }
});

const format = bucket => `armed ${bucket.armed}  sent ${bucket.sent}  cancelled ${bucket.cancelled} (${REASONS.map(reason => `${reason} ${bucket.reasons[reason]}`).join(', ')})  expired ${bucket.expired}  failed ${bucket.failed}`;
if (!days.size) {
  console.log('no rein_steered_notice events in the input');
} else {
  for (const key of [...days.keys()].sort()) console.log(`${key}  ${format(days.get(key))}`);
  console.log(`total  ${format(total)}`);
}
if (malformed) console.log(`malformed ${malformed} (skipped)`);
process.exit(0);
