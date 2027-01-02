#!/usr/bin/env node
// Explicit Nori-owned sources only; transcript reads never mutate source history.
// The explicit refresh action appends sanitized records through Magpie's native API.
import { DatabaseSync } from 'node:sqlite';
import { request as httpRequest } from 'node:http';
import { constants as fsConstants } from 'node:fs';
import { constants as zlibConstants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { open, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

// The sandbox relay has a 120 s deadline. An ACP completion can land in
// the next day's export while the host dispatch belongs to the previous day.
const SANDBOX_WINDOW = 120_000;
const MAX_EVENT = 4 * 1024 * 1024, MAX_ROWS = 100_000, MAX_FILE = 64 * 1024 * 1024;
const hash = value => createHash('sha256').update(value).digest('hex');
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const safeName = value => typeof value === 'string' && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
function whole(value = 0) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid usage counter');
  return value;
}
function boundedName(value) {
  if (!safeName(value) || !value) throw new Error('Invalid usage dimension');
  return value;
}
function validateBounds(bounds) {
  const start = Date.parse(bounds?.start), end = Date.parse(bounds?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('Invalid usage interval');
  return { start, end };
}
function sourceEntry(source, type) {
  if (!idPattern.test(source.id ?? '')) throw new Error('Every usage source requires a bounded id');
  return { id: source.id, type, status: 'complete', records: 0, excludedGateway: 0, excludedUnowned: 0, duplicates: 0, invalid: 0 };
}
function issue(entry, reason) { entry.status = entry.records ? 'partial' : 'unavailable'; entry.reason = reason; }
function within(path, root) { const sub = relative(root, path); return !sub.startsWith('..') && !isAbsolute(sub); }
function aliases(config, source) { return { ...(config.providerAliases ?? {}), ...(source.providerAliases ?? {}) }; }
function gatewaySet(config, source) { return new Set([...(config.gatewayProviderIds ?? []), ...(source.gatewayProviderIds ?? [])]); }
function normalizeUsage(raw, codex = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Missing usage');
  if (codex ? raw.input_tokens === undefined && raw.output_tokens === undefined : raw.input === undefined && raw.inputTokens === undefined && raw.output === undefined && raw.outputTokens === undefined) throw new Error('Missing usage counters');
  const input = whole(codex ? raw.input_tokens : raw.input ?? raw.inputTokens);
  const output = whole(codex ? raw.output_tokens : raw.output ?? raw.outputTokens);
  const cacheRead = whole(codex ? raw.cached_input_tokens : raw.cacheRead ?? raw.cache_read);
  const cacheWrite = whole(codex ? raw.cache_write_input_tokens : raw.cacheWrite ?? raw.cache_write);
  const reasoning = whole(raw.reasoning_output_tokens ?? raw.reasoning ?? 0);
  if (codex && input < cacheRead + cacheWrite) throw new Error('Cache exceeds prompt');
  return { in: codex ? input - cacheRead - cacheWrite : input, out: output, cache_read: cacheRead,
    cache_write: cacheWrite, cache_write_1h: whole(raw.cache_write_1h ?? raw.cacheWrite1h), reasoning };
}
// Project only accounting fields. An absent counter remains absent until all
// copies of the same response have been checked, including explicit zeros.
function nativeCounters(raw, codex = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid usage');
  const evidence = {};
  function read(key, ...values) {
    for (const value of values) {
      if (value == null) continue;
      if (!Number.isSafeInteger(value) || value < 0 ||
          (evidence[key] != null && evidence[key] !== value)) evidence.conflict = true;
      else evidence[key] = value;
    }
  }
  if (codex) {
    read('inclusive', raw.input_tokens);
    read('out', raw.output_tokens);
    read('cache_read', raw.cached_input_tokens);
    read('cache_write', raw.cache_write_input_tokens);
  } else {
    read('in', raw.input, raw.inputTokens);
    read('out', raw.output, raw.outputTokens);
    read('cache_read', raw.cacheRead, raw.cache_read);
    read('cache_write', raw.cacheWrite, raw.cache_write);
  }
  read('cache_write_1h', raw.cache_write_1h, raw.cacheWrite1h);
  read('total', raw.totalTokens, raw.total_tokens);
  read('reasoning', raw.reasoning_output_tokens, raw.reasoning, raw.reasoningTokens);
  return evidence;
}

// OpenClaw input excludes cache reads and writes. Codex input includes both.
// Totals and reasoning constrain the split, but cannot supply a missing side.
function resolveNative(evidence, row, adjacent) {
  const { uncached, input, output, total, cached = 0, writes = 0, writes1h = 0, reasoning = 0 } = evidence;
  if (evidence.conflict || writes1h > writes || (output != null && reasoning > output)) return 'conflict';
  const cache = cached + writes;
  const prompt = input ?? (uncached == null ? null : uncached + cache);
  if ((prompt != null && prompt < cache) || (uncached != null && prompt !== uncached + cache)) return 'conflict';
  if (prompt == null || output == null) return 'missing';
  const sum = prompt + output;
  if (!Number.isSafeInteger(sum) || (total != null && total !== sum)) return 'conflict';
  // Unverified model splits cannot change the price. Check the actual
  // prompt after removing those splits, including the minimum implied by
  // OpenClaw's net input and any independently observed cache counts.
  if (adjacent && ((adjacent.total != null && adjacent.total !== sum) ||
      (adjacent.input != null && adjacent.input !== prompt) ||
      (uncached != null && (adjacent.cached > cached || adjacent.writes > writes)))) return 'conflict';
  Object.assign(row, { in: prompt - cache, out: output, cache_read: cached, cache_write: writes,
    cache_write_1h: writes1h, reasoning });
}

function validIdentity(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 &&
    !/[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(value);
}
function responseIdentity(provider, responseId) { return hash(JSON.stringify(['response', provider, responseId])); }
// Keep cross-check fields ephemeral. Never copy gateway sessions or bodies.
export function servedModel(row) {
  const auto = /^(?:auto|.*\/auto)$/i;
  return auto.test(row.model ?? '') && typeof row.served === 'string' && !auto.test(row.served) ? row.served : row.model;
}
export function eligibleGateway(row) {
  return !row.source && !row.rejected && !(row.provider === '' && row.status >= 400);
}
export function gatewayEvidence(row) {
  const { provider, response_id: responseId, status, in: input, out, cache_read, cache_write, cache_write_1h, reasoning } = row;
  return { provider, responseId, row: { t: row.t, provider, model: servedModel(row), status, in: input, out, cache_read, cache_write, cache_write_1h, reasoning } };
}
function makeRow({ timestamp, provider, model, agent, identity, responseId, aliases: providerAliases, status = 200 }) {
  if (responseId != null && !validIdentity(responseId)) throw new Error('Invalid response identity');
  provider = boundedName(providerAliases[provider] ?? provider);
  model = boundedName(model || 'Unknown model');
  const ms = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(ms)) throw new Error('Missing usage timestamp');
  return { t: new Date(ms).toISOString(), agent, provider, model, status,
    rid: `nori-usage:${responseId ? responseIdentity(provider, responseId) : hash(identity)}`,
    priced: false, cost: 0 };
}

function nativeOrigin(value = 'http://127.0.0.1:3425') {
  const origin = new URL(value);
  if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Magpie usage requires a loopback HTTP origin');
  return origin;
}
function nativePost(url, options) {
  // undici fetch adds browser Sec-Fetch-* headers. Magpie intentionally refuses unauthenticated
  // browser writes; a native loopback service uses node:http without those browser markers.
  return new Promise((resolve, reject) => {
    const body = Buffer.from(options.body);
    const request = httpRequest(url, { method: 'POST', headers: { ...options.headers, 'content-length': String(body.length) } }, response => {
      const chunks = []; let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 8_000_000) request.destroy(new Error('Native usage response exceeds bound'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) { reject(new Error('Native usage API refused import')); return; }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('Invalid native import response')); }
      });
    });
    const timer = setTimeout(() => request.destroy(new Error('Native usage import timeout')), 15_000);
    request.on('close', () => clearTimeout(timer)); request.on('error', reject); request.end(body);
  });
}
async function nativeRequest(url, fetchImpl, options = {}) {
  if (options.method === 'POST' && fetchImpl === globalThis.fetch) return nativePost(url, options);
  const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000), ...options });
  if (!response.ok || !response.body) throw new Error('Native usage API unavailable');
  const reader = response.body.getReader(), chunks = []; let bytes = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      bytes += part.value.byteLength; if (bytes > 8_000_000) throw new Error('Native usage page exceeds bound');
      chunks.push(Buffer.from(part.value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function nativePeriod(bounds) {
  const start = new Date(bounds.start - 86_400_000).toISOString().slice(0, 10);
  const end = new Date(bounds.end + 86_400_000).toISOString().slice(0, 10);
  return `${start}..${end}`;
}
function nativeQueryWindow(bounds) {
  const [first, last] = nativePeriod(bounds).split('..');
  return { queryStart: Date.parse(first), queryEnd: Date.parse(last) + 86400000 };
}
export async function readNativeUsageRows({ bounds, via, magpieUrl, fetchImpl = globalThis.fetch, checkpointKeys }) {
  const interval = validateBounds(bounds), rows = []; let total;
  const origin = nativeOrigin(magpieUrl);
  for (let page = 0; page < 200; page++) {
    const url = new URL('/v1/magpie/usage/requests', origin);
    url.search = new URLSearchParams({ period: nativePeriod(interval), via, offset: String(rows.length), limit: '500' });
    const value = await nativeRequest(url, fetchImpl, { headers: { accept: 'application/json' } });
    if (!value || !Array.isArray(value.rows) || value.rows.length > 500 || value.offset !== rows.length || !Number.isSafeInteger(value.total) || value.total < 0 || value.total > MAX_ROWS || (total !== undefined && total !== value.total) || rows.length + value.rows.length > value.total) throw new Error('Native usage pagination invalid or changed');
    total = value.total;
    rows.push(...value.rows.map(row => ({ ...Object.fromEntries(rowKeys.map(key => [key, row[key]])), source: row.source, served: row.served, rejected: row.rejected, response_id: row.response_id })));
    // nativePeriod already includes adjacent dates. Keep a reported step
    // across midnight only for a known checkpoint key, never for totals.
    if (rows.length === total) return rows.filter(row =>
      (Date.parse(row.t) >= interval.start && Date.parse(row.t) < interval.end) ||
      (via === 'reported' && checkpointKeys?.has(row.rid, row.agent)));
    if (!value.rows.length) throw new Error('Native usage pagination truncated');
  }
  throw new Error('Native usage page limit exceeded');
}
function sameAccounting(expected, actual) {
  return actual.in != null && actual.out != null && Date.parse(expected.t) === Date.parse(actual.t) && expected.provider === actual.provider && expected.model === actual.model &&
    ['in', 'out', 'cache_read', 'cache_write', 'cache_write_1h', 'reasoning', 'status'].every(key => whole(expected[key]) === whole(actual[key]));
}
// The opaque ledger key retains the complete physical ID. A short guard
// may veto a new charge after log rotation, never match or price a row.
function ledgerId(id, tag) {
  return 'nori-usage:g1.' + Buffer.from(id.slice('nori-usage:'.length) + tag, 'hex').toString('base64url');
}
function unpackLedgerId(id) {
  if (typeof id !== 'string' || !id.startsWith('nori-usage:g1.')) return { id };
  if (id.length !== 'nori-usage:g1.'.length + 59) throw new Error('Conflicting native reported usage identity');
  const bytes = Buffer.from(id.slice('nori-usage:g1.'.length), 'base64url');
  const key = 'nori-usage:' + bytes.toString('hex', 0, 32), tag = bytes.toString('hex', 32);
  if (bytes.length !== 44 || ledgerId(key, tag) !== id) throw new Error('Conflicting native reported usage identity');
  return { id: key, tag };
}
// Per-call IDs must stay identical with or without checkpoint evidence.
// The native agent label can carry a checkpoint clock offset on mixed
// charges and a confirmed reset boundary on either type of charge.
function agentEndpoint(agent, timestamp) {
  if (typeof agent !== 'string') return;
  const match = /:acp-end-([0-9a-f]{24})(?:\.(-?\d{1,16}))?(\.r)?$/.exec(agent);
  if (!match) return;
  // Only a confirmed reset can separate a same-count earlier observation
  // from this charge. An unchanged repeat may arrive after the write
  // with a timestamp earlier than the physical step.
  const at = Date.parse(timestamp) + Number(match[2]);
  const step = /:acp-step-([0-9a-f]{24}|[0-9a-f]{64})$/.exec(agent.slice(0, match.index))?.[1];
  return { tag: match[1], step, boundary: match[3] && Number.isSafeInteger(at) ? at : -Infinity };
}
async function applyNativeReported(rows, options, dispatches = new Map(), priorKeys = new Map(), blocked = new Set(), guards) {
  if (!rows.length) return { matched: 0, pending: 0 };
  const owned = new Map(rows.map(row => [row.rid, row]));
  const interval = validateBounds(options.bounds);
  const bounds = dispatches.size ? {
    start: new Date(interval.start - SANDBOX_WINDOW).toISOString(),
    end: new Date(interval.end + SANDBOX_WINDOW).toISOString(),
  } : options.bounds;
  let matched = 0; const seen = new Set();
  const charged = new Map(), mixedSteps = new Set();
  const checkpointKeys = { has: (wire, agent) => {
    const { id, tag } = unpackLedgerId(wire);
    return priorKeys.has(id) || blocked.has(legacyTag(id)) || guards?.lookup.has(tag ?? agentEndpoint(agent)?.tag) ||
      (owned.has(id) && (tag || guards?.tags.has(id)));
  } };
  for (const actual of await readNativeUsageRows({ ...options, bounds, via: 'reported', checkpointKeys })) {
    const wire = actual.rid;
    const { id, tag } = unpackLedgerId(wire);
    actual.rid = id;
    const marker = agentEndpoint(actual.agent, actual.t);
    const key = tag ?? marker?.tag;
    // A mixed journal may lose all its response rows while retaining
    // the full cumulative chain. Check the exact terminal transition
    // even if that transition still has a predecessor or a reset.
    if (!tag && marker?.step) mixedSteps.add(marker.step.slice(0, 24));
    // A shorter journal may have been charged before the reset was
    // visible. Only an exact current ID with the same endpoint can use
    // the new evidence. Its full accounting still has to match below.
    const sameStep = key && owned.has(id) && guards?.tags.get(id) === key;
    // A continuation can live in a different file. The exact chain
    // must cross a proven reset to separate the adjacent charge.
    const first = guards?.initial.get(key);
    const step = tag ? id.slice('nori-usage:'.length) : marker?.step;
    const link = first && step?.length === 64 && !owned.has(id) && ledgerLink(step);
    const independent = link && guards.resetOrigins.get(link) === first;
    if (key && !independent && !(sameStep && guards.separated.has(id))) {
      let boundary = marker?.tag === key ? marker.boundary : -Infinity;
      if (guards?.sharedResets.has(id)) {
        // A repeat and a distinct reset end at the same instant.
        boundary = Date.parse(actual.t);
      } else if (sameStep && guards.resets.has(id)) {
        // New evidence can supply a missing boundary, but cannot move
        // an existing one forward.
        const observed = guards.clocks.get(id);
        boundary = boundary === -Infinity ? observed : Math.min(boundary, observed);
      }
      charged.set(key, Math.min(charged.get(key) ?? Infinity, boundary));
    }
    if (blocked.has(legacyTag(actual.rid))) throw new Error('Conflicting native reported usage identity');
    let row = owned.get(actual.rid);
    // Before stable transition IDs, the append-only ledger hashed optional
    // counters too. Only reuse an unambiguous, accounting-identical old row.
    if (!row && priorKeys.has(actual.rid)) {
      const candidates = priorKeys.get(actual.rid);
      if (candidates.size !== 1) throw new Error('Conflicting native reported usage identity');
      row = owned.get(candidates.values().next().value);
    }
    if (!row) continue;
    if (seen.has(row)) throw new Error('Duplicate native reported usage identity');
    seen.add(row);
    // Only a host-confirmed response ID may reconcile the dispatch and
    // completion clocks. All counters, dimensions and status must still match.
    const started = dispatches.get(row.rid);
    const at = Date.parse(actual.t);
    if (started !== undefined && at >= started && at <= started + SANDBOX_WINDOW) row.t = actual.t;
    if (!sameAccounting(row, actual)) throw new Error('Conflicting native reported usage identity');
    if (typeof actual.priced !== 'boolean' || typeof actual.cost !== 'number' || !Number.isFinite(actual.cost) || actual.cost < 0) throw new Error('Invalid native reported pricing');
    // A refresh must submit the exact previously accepted ID for a retry.
    row.rid = actual.rid;
    guards?.wire.set(row.rid, { rid: wire });
    row.priced = actual.priced; row.cost = actual.cost;
    if (at >= interval.start && at < interval.end) matched++;
  }
  if (guards) for (const row of rows) {
    if (seen.has(row)) continue;
    const tag = guards.tags.get(row.rid);
    if (!tag) continue;
    const mixed = guards.calls.has(row.rid);
    const reset = guards.resets.has(row.rid);
    const wire = mixed ? {} : { rid: ledgerId(row.rid, tag) };
    if (mixed || reset) {
      const at = guards.clocks.get(row.rid);
      const offset = at == null ? '' : '.' + (at - Date.parse(row.t));
      const step = mixed ? ':acp-step-' + guards.calls.get(row.rid) : '';
      wire.agent = boundedName(row.agent + step + ':acp-end-' + tag + offset + (reset ? '.r' : ''));
    }
    guards.wire.set(row.rid, wire);
    if ((!mixed && mixedSteps.has(legacyTag(row.rid))) ||
        (guards.implicit.has(row.rid) && charged.get(tag) <= Date.parse(row.t))) {
      throw new Error('Conflicting native reported usage identity');
    }
  }
  return { matched, pending: rows.filter(row => Date.parse(row.t) >= interval.start && Date.parse(row.t) < interval.end).length - matched };
}

function metadata(json, compressed, size, createdAt, sessionId, seq) {
  // OpenClaw 2026.11 cold storage keeps the row with both payload columns NULL; the event itself
  // lives in the session's cold archive, which collectArchives reads (and stub coverage is checked).
  if (json === null && compressed === null) return null;
  let body;
  if (typeof json === 'string') {
    if (Buffer.byteLength(json) > MAX_EVENT) throw new Error('Transcript event exceeds bound');
    body = json;
  } else {
    if (!(compressed instanceof Uint8Array) || compressed.byteLength > MAX_EVENT || !Number.isSafeInteger(size) || size < 1 || size > MAX_EVENT) throw new Error('Invalid compressed event');
    const bytes = zstdDecompressSync(compressed, { maxOutputLength: size });
    if (bytes.byteLength !== size) throw new Error('Compressed event size mismatch');
    body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  const event = JSON.parse(body), message = event.message;
  if (event.type !== 'message' || message?.role !== 'assistant') return null;
  if (!message.usage && (!(message.provider ?? event.provider) || !(message.model ?? event.model))) return null;
  // Raw content, account fields and paths never cross the SQLite projection boundary.
  return JSON.stringify({ timestamp: message.timestamp ?? event.timestamp ?? createdAt, usage: message.usage,
    provider: message.provider ?? event.provider, model: message.model ?? event.model, api: message.api,
    responseId: message.responseId, eventId: event.id ?? message.idempotencyKey,
    sessionId, seq, status: ['error', 'aborted'].includes(message.stopReason) ? 500 : 200 });
}
function acceptProfileMetadata(item, { source, config, agentId, entry, bounds, accept }) {
  try {
    const ms = typeof item.timestamp === 'number' ? item.timestamp : Date.parse(item.timestamp);
    if (ms < bounds.start || ms >= bounds.end) return;
    if (item.model === 'delivery-mirror') { entry.excludedPlaceholders = (entry.excludedPlaceholders ?? 0) + 1; return; }
    if ([item.provider, item.model, item.api].includes('acp-runtime')) {
      const usage = item.usage ? normalizeUsage(item.usage) : { in: 0, out: 0, cache_read: 0, cache_write: 0 };
      if (usage.in + usage.out + usage.cache_read + usage.cache_write === 0) { entry.excludedPlaceholders = (entry.excludedPlaceholders ?? 0) + 1; return; }
      issue(entry, 'Nonzero ACP runtime aggregate lacks concrete inference identity'); entry.invalid++; return;
    }
    // OpenClaw's own transcript provider marks bookkeeping rows (background/cron
    // `automation-result`, `command` replies, `gateway-injected`, publications),
    // not inference. The run that produced the text records its own provider usage.
    if (item.provider === 'openclaw') {
      const usage = item.usage ? normalizeUsage(item.usage) : { in: 0, out: 0, cache_read: 0, cache_write: 0, reasoning: 0 };
      if (usage.in + usage.out + usage.cache_read + usage.cache_write + usage.reasoning === 0) { entry.excludedPlaceholders = (entry.excludedPlaceholders ?? 0) + 1; return; }
      issue(entry, 'Nonzero OpenClaw transcript artifact lacks concrete inference identity'); entry.invalid++; return;
    }
    if (gatewaySet(config, source).has(item.provider)) { entry.excludedGateway++; return; }
    if (item.responseId == null && (!validIdentity(item.sessionId) ||
        (item.eventId == null ? !Number.isSafeInteger(item.seq) : !validIdentity(item.eventId)))) {
      throw new Error('Invalid transcript identity');
    }
    const row = makeRow({ ...item, agent: `nori:${source.id}:${agentId}`,
      aliases: aliases(config, source), identity: JSON.stringify(['openclaw', item.sessionId, item.eventId ?? item.seq, item.provider]), responseId: item.responseId });
    if (!item.usage) row.unmetered = true;
    if (accept(row, entry, item.usage && nativeCounters(item.usage))) entry.records++;
  } catch { entry.invalid++; issue(entry, 'Invalid usage metadata'); }
}
async function stableFile(path, { expectedUid, privateMode = false } = {}) {
  const descriptor = await open(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const info = await descriptor.stat();
    if (!info.isFile() || info.size > MAX_FILE || (expectedUid !== undefined && info.uid !== expectedUid) || (privateMode && (info.mode & 0o022))) throw new Error('Unsafe source file boundary');
    const buffer = Buffer.alloc(info.size + 1); let bytes = 0;
    while (bytes < buffer.length) { const part = await descriptor.read(buffer, bytes, buffer.length - bytes, bytes); if (!part.bytesRead) break; bytes += part.bytesRead; }
    const after = await descriptor.stat();
    if (bytes !== info.size || after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw new Error('Source file changed during read');
    return buffer.subarray(0, bytes);
  } finally { await descriptor.close(); }
}
function archiveText(bytes, digest, compressed) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_FILE || !/^[a-f0-9]{64}$/.test(digest) || hash(bytes) !== digest) throw new Error('Archive digest/bounds mismatch');
  const decoded = compressed ? zstdDecompressSync(bytes, { maxOutputLength: MAX_FILE }) : bytes;
  return new TextDecoder('utf-8', { fatal: true }).decode(decoded);
}
async function collectArchives(database, file, root, context) {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
  const entry = context.entry; let bytesRead = 0, scanned = 0; const coldSessions = new Set();
  const consume = (eventJson, sessionId, seq, createdAt) => {
    if (++scanned > MAX_ROWS || Buffer.byteLength(eventJson) > MAX_EVENT) throw new Error('Archive events exceed bounds');
    const projected = metadata(eventJson, null, null, createdAt, sessionId, seq);
    if (projected) acceptProfileMetadata(JSON.parse(projected), context);
  };
  const accountBytes = size => { bytesRead += size; if (size > MAX_FILE || bytesRead > 256 * 1024 * 1024) throw new Error('Archive scan exceeds byte bound'); };
  if (tables.has('session_transcript_archives')) {
    const archives = database.prepare('SELECT session_id,generation,encoding,archive_sha256,created_at,length(archive_blob) AS bytes FROM session_transcript_archives LIMIT 1001');
    let count = 0;
    for (const archive of archives.iterate()) {
      try {
        if (++count > 1000) throw new Error('Archive inventory exceeds bound');
        accountBytes(archive.bytes);
        if (!['identity', 'zstd'].includes(archive.encoding)) throw new Error('Unsupported archive encoding');
        const blob = database.prepare('SELECT archive_blob FROM session_transcript_archives WHERE session_id=? AND generation=?').get(archive.session_id, archive.generation).archive_blob;
        const text = archiveText(blob, archive.archive_sha256, archive.encoding === 'zstd');
        let seq = 0, header = false;
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (!header) { if (event.type !== 'session' || event.id !== archive.session_id) throw new Error('Archive session header mismatch'); header = true; }
          consume(line, archive.session_id, ++seq, archive.created_at);
        }
        if (!header) throw new Error('Missing archive header');
        entry.archives = (entry.archives ?? 0) + 1;
      } catch { issue(entry, 'Reset/deleted transcript archive unavailable or invalid'); entry.invalid++; }
    }
  }
  if (tables.has('session_transcript_cold_archives')) {
    const archives = database.prepare('SELECT session_id,generation,archive_name,archive_sha256,event_count,raw_bytes,archive_bytes,last_seq,archived_at,storage FROM session_transcript_cold_archives LIMIT 1001');
    let count = 0;
    for (const archive of archives.iterate()) {
      try {
        if (++count > 1000 || !/^[a-f0-9]{64}\.jsonl\.zst$/.test(archive.archive_name)) throw new Error('Invalid cold archive inventory/path');
        accountBytes(archive.archive_bytes);
        let bytes;
        if (archive.storage === 'sqlite') bytes = database.prepare('SELECT archive_blob FROM session_transcript_cold_archives WHERE session_id=?').get(archive.session_id).archive_blob;
        else if (archive.storage === 'file') {
          const dbDirectory = dirname(file);
          const artifactDirectory = basename(dbDirectory) === 'agent' ? join(dirname(dbDirectory), 'sessions') : dbDirectory;
          const directory = join(artifactDirectory, 'cold');
          // Native artifact placement: agents/<id>/agent/DB -> agents/<id>/sessions/cold.
          const coldPath = join(directory, archive.archive_name), canonical = await realpath(coldPath);
          if (!within(canonical, root)) throw new Error('Cold archive outside trusted root');
          bytes = await stableFile(coldPath);
        } else throw new Error('Unsupported cold archive storage');
        if (bytes?.byteLength !== archive.archive_bytes) throw new Error('Cold archive byte count mismatch');
        const text = archiveText(bytes, archive.archive_sha256, true);
        let header = false, events = 0, rawBytes = 0, previous = -1;
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          if (Buffer.byteLength(line) > MAX_EVENT * 2 + 4096) throw new Error('Cold archive event exceeds bound');
          const item = JSON.parse(line);
          if (!header) {
            if (item.kind !== 'header' || item.version !== 1 || item.sessionId !== archive.session_id || item.generation !== archive.generation) throw new Error('Cold archive header mismatch');
            header = true; continue;
          }
          if (item.kind === 'event') {
            const row = item.row;
            if (!Number.isSafeInteger(row?.seq) || row.seq <= previous || typeof row.event_json !== 'string') throw new Error('Invalid cold archive event');
            previous = row.seq; events++; rawBytes += Buffer.byteLength(row.event_json);
            consume(row.event_json, archive.session_id, row.seq, row.created_at);
          } else if (!['identity', 'active', 'index', 'fts'].includes(item.kind)) throw new Error('Unsupported cold archive record');
        }
        if (!header || events !== archive.event_count || rawBytes + Math.max(0, events - 1) !== archive.raw_bytes || previous !== archive.last_seq) throw new Error('Cold archive event accounting mismatch');
        entry.archives = (entry.archives ?? 0) + 1; coldSessions.add(archive.session_id);
      } catch { issue(entry, 'Cold transcript archive unavailable or invalid'); entry.invalid++; }
    }
  }
  return coldSessions;
}
async function collectProfile(source, config, bounds, accept, seenFiles) {
  const entry = sourceEntry(source, 'openclaw');
  try {
    const root = await realpath(resolve(source.root));
    const registryPath = await realpath(resolve(root, source.stateDatabase ?? 'state/openclaw.sqlite'));
    if (!within(registryPath, root)) throw new Error('Registry outside trusted root');
    const registry = new DatabaseSync(registryPath, { readOnly: true });
    let agents;
    try { agents = registry.prepare('SELECT agent_id, path FROM agent_databases').all(); } finally { registry.close(); }
    if (agents.length > 1000) throw new Error('Agent registry exceeds bound');
    entry.agents = agents.length;
    const map = aliases(config, source), gateways = gatewaySet(config, source);
    for (const agent of agents) {
      let database;
      try {
        const file = await realpath(resolve(root, agent.path));
        // A profile can register both the default DB and an explicit agentDir.
        // Pin the canonical file per agent without expanding the profile or archive root.
        if (!within(file, root)) {
          const allowed = source.externalAgentDatabases?.[agent.agent_id];
          if (allowed !== file || !isAbsolute(agent.path) || resolve(agent.path) !== file)
            throw new Error('Agent database outside trusted root');
        }
        const info = await stat(file), physical = `${info.dev}:${info.ino}`;
        if (seenFiles.has(physical)) { entry.duplicates++; continue; }
        seenFiles.add(physical);
        database = new DatabaseSync(file, { readOnly: true });
        database.exec('BEGIN');
        database.function('nori_usage_metadata', { deterministic: true, directOnly: true }, metadata);
        // All historical branches represent incurred inference, not only the visible conversation branch.
        const query = database.prepare('SELECT nori_usage_metadata(event_json,event_zstd,event_utf8_bytes,created_at,session_id,seq) AS metadata FROM transcript_events ORDER BY session_id,seq');
        let scanned = 0;
        for (const result of query.iterate()) {
          if (++scanned > MAX_ROWS) throw new Error('Transcript scan exceeds bound');
          if (!result.metadata) continue;
          acceptProfileMetadata(JSON.parse(result.metadata), { source, config, agentId: agent.agent_id, entry, bounds, accept });
        }
        const stubSessions = database.prepare('SELECT DISTINCT session_id FROM transcript_events WHERE event_json IS NULL AND event_zstd IS NULL LIMIT 1001').all().map(row => row.session_id);
        if (stubSessions.length > 1000) throw new Error('Cold stub inventory exceeds bound');
        const coldSessions = await collectArchives(database, file, root, { source, config, agentId: agent.agent_id, entry, bounds, accept });
        if (stubSessions.some(sessionId => !coldSessions.has(sessionId))) { entry.invalid++; issue(entry, 'Cold-storage transcript rows lack a readable cold archive'); }
      } catch { issue(entry, 'Agent usage storage unavailable or exceeds bounds'); }
      finally { database?.close(); }
    }
  } catch { issue(entry, 'Profile registry unavailable'); }
  return entry;
}
async function codexFiles(root, depth = 0, found = []) {
  if (depth > 5) return found;
  for (const item of await readdir(root, { withFileTypes: true })) {
    if (found.length > 5000) throw new Error('Codex file inventory exceeds bound');
    const path = join(root, item.name);
    if (item.isDirectory()) await codexFiles(path, depth + 1, found);
    else if (item.isFile() && item.name.endsWith('.jsonl')) found.push(path);
  }
  return found;
}
const codexKeys = ['input_tokens', 'output_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens'];
const subsets = [
  { field: 'reasoning', key: 'reasoning_output_tokens', capacity: 'output_tokens', property: 'reasoningRanges' },
  { field: 'cached', key: 'cached_input_tokens', capacity: 'input_tokens', property: 'cacheReadRanges' },
  { field: 'writes', key: 'cache_write_input_tokens', capacity: 'input_tokens', property: 'cacheWriteRanges' },
];
function checkpointCounters(evidence) {
  const row = {};
  if (resolveNative(evidence, row)) return null;
  return { input_tokens: evidence.input, output_tokens: row.out, cached_input_tokens: evidence.cached,
    cache_write_input_tokens: evidence.writes, reasoning_output_tokens: evidence.reasoning };
}
function resetsCounters(current, previous) {
  return !previous || (previous.input_tokens === 0 && previous.output_tokens === 0) ||
    current.input_tokens < previous.input_tokens || current.output_tokens < previous.output_tokens;
}
function subtractCounters(current, previous) {
  // A broken checkpoint also invalidates the next delta. Do not count the
  // entire cumulative value as new usage after losing its baseline.
  if (!current || previous === null) return null;
  // Optional subsets can disappear between snapshots. Only the primary
  // counters can establish a reset. A falling cache subset cannot be priced.
  if (resetsCounters(current, previous)) {
    return { ...current };
  }
  const delta = Object.fromEntries(codexKeys.map(key => [key, (current[key] ?? 0) - (previous[key] ?? 0)]));
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens']) {
    if (current[key] == null && previous[key] > 0) return null;
    if (current[key] == null || previous[key] == null) delta[key] = undefined;
  }
  if (current.reasoning_output_tokens == null || previous.reasoning_output_tokens == null) delta.reasoning_output_tokens = undefined;
  if (codexKeys.some(key => delta[key] < 0) || (delta.cached_input_tokens ?? 0) + (delta.cache_write_input_tokens ?? 0) > delta.input_tokens ||
      delta.reasoning_output_tokens > delta.output_tokens) return null;
  return delta;
}

// Copies may omit different subsets at either endpoint. Join them before
// subtracting or closing reasoning intervals. The primary transition keeps
// equal-sized steps at the same timestamp distinct.
function journalDeltas(journals) {
  const transitions = new Map();
  for (const journal of journals) {
    // The implicit origin and an explicit all-zero baseline are equivalent.
    let previous = [0, 0], advance;
    const occurrences = new Map(), repeats = new Map();
    for (const item of journal) {
      const { input, output } = item.evidence;
      const primary = [input, output];
      const start = input < previous[0] || output < previous[1] ? [0, 0] : previous;
      // A reset can replay an entire sequence in one millisecond.
      // Keep the original ID for the first advance. Only a second
      // occurrence within the same journal proves another charge.
      const transition = [item.turn, item.t, start, primary];
      if (advance && (input || output) && input === previous[0] && output === previous[1]) {
        transition.push(advance.checkpoint);
        if (item.turn === advance.turn && item.model && advance.model && item.model !== advance.model) {
          item.evidence.conflict = true;
        }
      } else {
        advance = item;
        if (input || output) {
          const key = JSON.stringify(transition);
          const count = occurrences.get(key) ?? 0;
          occurrences.set(key, count + 1);
          if (count) transition.push(count);
        }
      }
      item.checkpoint = hash(JSON.stringify(transition));
      // Within one file, identical repeats name the same preceding
      // advance. Keep their combined evidence local to this journal.
      if (item !== advance) {
        const evidence = repeats.get(item.checkpoint);
        if (!evidence) repeats.set(item.checkpoint, item.evidence);
        else {
          if (item.evidence.conflict || !mergeEvidence(evidence, item.evidence)) evidence.conflict = true;
          item.evidence = evidence;
        }
      }
      previous = primary;
      const prior = transitions.get(item.checkpoint);
      // Keep each file's original subset evidence. A truncated copy can
      // number a later occurrence as the first one after a reset.
      if (!prior) transitions.set(item.checkpoint, {
        provider: item.provider, model: item.model, evidence: { ...item.evidence },
      });
      else {
        if (item.provider !== prior.provider || item.model !== prior.model || item.evidence.conflict ||
            !mergeEvidence(prior.evidence, item.evidence)) prior.evidence.conflict = true;
      }
    }
  }
  const deltas = [];
  for (const [journalIndex, journal] of journals.entries()) {
    let previous, spans, predecessor, recoveryAt, zeroAt, previousAt, advanced = false;
    let initial, lastAdvance, restarted = false;
    for (const item of journal) {
      const { evidence } = transitions.get(item.checkpoint);
      const total = checkpointCounters(evidence);
      let usage = subtractCounters(total, previous);
      if (usage) {
        if (resetsCounters(total, previous)) spans = {};
        for (const { field, key, capacity } of subsets) {
          const span = spans[field] ??= { start: 0, capacity: 0 };
          span.capacity += usage[capacity];
          if (total[key] == null || span.start == null) continue;
          const amount = total[key] - span.start;
          if (amount < 0 || amount > span.capacity) { usage = null; break; }
          span.amount = amount;
        }
      }
      const reset = usage && resetsCounters(total, previous);
      if (!usage || reset) predecessor = null;
      // A late copy can fall anywhere between the reset and the first
      // new increment. Repeated zeros do not move the boundary forward.
      const at = Date.parse(item.t);
      const resetAt = reset && advanced ? zeroAt ?? previousAt : undefined;
      // Only a continuous journal can prove that an apparent first
      // snapshot preceded a reset. Never infer that from root order,
      // a turn change, or clocks that may run backwards.
      if (reset && advanced) restarted = true;
      if (restarted && initial) item.priorInitial = initial;
      if (!usage) {
        initial = lastAdvance = undefined;
      } else if (usage.input_tokens || usage.output_tokens) {
        // Keep only the immediate physical link across each reset.
        // A zero or repeat never replaces the preceding charged step.
        if (reset && lastAdvance) item.resetFrom = lastAdvance;
        lastAdvance = hash(checkpointIdentity(item));
        if (!advanced) initial = lastAdvance;
        else if (reset && initial) item.beforeReset = initial;
      }
      if (usage && advanced && !total.input_tokens && !total.output_tokens) zeroAt = Math.min(zeroAt ?? at, at);
      else zeroAt = undefined;
      previousAt = at;
      deltas.push({ ...item, journalIndex, order: deltas.length, usage, spans, previous, total, predecessor, recoveryAt, advanced, resetAt });
      if (total?.input_tokens || total?.output_tokens) advanced = true;
      // Recovery separates sequences, not just the first increment.
      if (!usage) recoveryAt = previous === null && total ? Date.parse(item.t) : null;
      else if (usage.input_tokens || usage.output_tokens) predecessor = hash(checkpointIdentity(item));
      spans = { ...spans };
      for (const { field, key } of subsets) {
        if (!usage || total[key] != null) spans[field] = { start: total?.[key], capacity: 0 };
      }
      previous = !usage && previous !== null ? null : total;
    }
  }
  return deltas;
}

// Legacy IDs used a five-counter delta, with missing fields (even primary
// counts) set to zero. Each component could be the difference, the entire
// current count (missing baseline or reset), or zero. Check only possible
// IDs. Never price from these variants or infer a missing field from them.
function checkpointAliases(item, ranges, target) {
  const ids = turnAliases(item, ranges, target);
  // The original collector keyed a delayed snapshot by the active context.
  // Check that old ledger key too, without changing the snapshot's owner.
  if (item.contextTurn !== item.turn) {
    ids.push(...turnAliases({ ...item, turn: item.contextTurn }, ranges, target));
  }
  return ids;
}

function turnAliases(item, ranges, target) {
  let variants = [{}];
  for (const key of codexKeys) {
    const end = item.total[key] ?? 0, start = item.previous?.[key] ?? 0;
    const values = new Set([Math.max(0, end - start), end, 0]);
    variants = variants.flatMap(prefix => [...values].map(value => ({ ...prefix, [key]: value })));
  }
  // The old collector skipped empty deltas and rejected cache overflow.
  const ids = [], conflicts = [];
  for (const value of variants) {
    if (!Object.values(value).some(Boolean) ||
        value.cached_input_tokens + value.cache_write_input_tokens > value.input_tokens) continue;
    const id = hash(codexIdentity(item, value));
    // Only a different primary count goes into the rejection index.
    // A hit can stop a refresh, never establish identity or grant credit.
    // Keep the complete ID for every potentially compatible combination.
    if (variants.length > 32 && (value.input_tokens !== item.usage.input_tokens ||
        value.output_tokens !== item.usage.output_tokens)) conflicts.push(id.slice(0, 24));
    else ids.push('nori-usage:' + id);
  }
  if (conflicts.length) ranges.legacyConflicts.push([target, Buffer.from(conflicts.join(''), 'hex').toString('base64')]);
  return ids;
}

// A file starting at this checkpoint sees the total instead of the
// increment. Its implicit-origin ID includes thread, turn, time and both
// primary counts. An observed reset is positive evidence of a fresh step.
function originKey(item, step) {
  if (resetsCounters(item.total, item.previous)) return item.advanced ? step : null;
  const primary = [item.total.input_tokens, item.total.output_tokens];
  const checkpoint = hash(JSON.stringify([item.turn, item.t, [0, 0], primary]));
  const origin = hash(checkpointIdentity({ threadId: item.threadId, checkpoint }));
  // Even an identical timestamp and amount cannot turn a pre-reset
  // observation in this journal into a copy of a later increment.
  return origin === item.priorInitial ? null : origin;
}

// A mixed journal can replace a checkpoint with its calls before the
// other root is read. Keep the checkpoint's own dimensions independently
// of whether it produced a row.
function rememberOrigin(ranges, step, origin, dimensions) {
  if (origin) ranges.origins.set(step, origin);
  const previous = ranges.dimensions.get(step);
  if (previous && previous !== dimensions) ranges.invalidSteps.add(step);
  ranges.dimensions.set(step, dimensions);
}

function checkpointIdentity(item) {
  return JSON.stringify(['codex-checkpoint', item.threadId, item.checkpoint]);
}

// A private continuation needs equality, not the native request key.
function ledgerLink(step) {
  return hash('acp-link:' + step);
}

function codexIdentity(item, usage) {
  return JSON.stringify(['codex', item.threadId, item.turn, item.t, usage]);
}

// Retain only counts and opaque keys while waiting for other sources. A
// historical call can constrain a span without joining this day's identities.
function checkpointCall(item) {
  const id = item.p.response_id, raw = item.p.usage ?? {};
  if ((id != null && !validIdentity(id)) || typeof raw !== 'object' || Array.isArray(raw)) {
    return { rid: item.rid, evidence: { conflict: true } };
  }
  const key = item.rid ?? (id == null ? hash(codexIdentity(item, raw)) : responseIdentity(item.provider, id));
  return { rid: item.rid, key, evidence: counterEvidence(nativeCounters(raw, true)) };
}

// Reconcile per-call fragments before comparing them with a turn aggregate.
// Copied journals can repeat both the responses and the checkpoints.
function checkpointBounds(records, checkpoints, evidenceFor, exporting, { field, capacity }) {
  const calls = new Map(), deltas = new Map();
  for (const { rid, key, evidence } of records) {
    const call = calls.get(key) ?? {};
    if (evidence.conflict || !mergeEvidence(call, evidence)) return false;
    const joined = evidenceFor(rid);
    if (joined && (joined.conflict || !mergeEvidence(call, joined))) return false;
    calls.set(key, call);
  }
  for (const item of checkpoints) {
    if (!item.usage) return false;
    // A prefix copy may stop before this particular subset is known.
    const prior = deltas.get(item.checkpoint);
    if (!prior || (prior.spans[field].amount == null && item.spans[field].amount != null)) deltas.set(item.checkpoint, item);
  }
  // Selected calls need both primary counts. A neighboring call only
  // constrains this turn. Its fragments need not exhaust the checkpoints.
  const adjacent = [...calls.keys()].some(key => !isUsageKey(key));
  let callMin = 0, callMax = 0, input = 0, output = 0;
  for (const [key, call] of calls) {
    const row = {}, outside = !isUsageKey(key);
    const failure = resolveNative(call, row);
    if (failure === 'conflict' || (failure && !outside)) return false;
    if (!failure) call.input = row.in + row.cache_read + row.cache_write;
    const prompt = call.input ?? (call.total != null && call.output != null ? call.total - call.output : null);
    const generated = call.output ?? (call.total != null && call.input != null ? call.total - call.input : null);
    const cache = (call.cached ?? 0) + (call.writes ?? 0);
    const minimumInput = prompt ?? cache, minimumOutput = generated ?? call.reasoning ?? 0;
    if (minimumInput < cache || minimumOutput < (call.reasoning ?? 0) ||
        (call.total != null && minimumInput + minimumOutput > call.total)) return false;
    input += minimumInput;
    output += minimumOutput;
    const size = field === 'reasoning' ? generated : prompt;
    const [min, max] = boundaryBounds(call, field, size, exporting || outside);
    callMin += min;
    callMax += max;
  }
  for (const [i, explicit] of [input, output].entries()) {
    let cumulative = 0;
    for (const delta of deltas.values()) cumulative += delta.usage[codexKeys[i]];
    if (!Number.isSafeInteger(explicit) || !Number.isSafeInteger(cumulative) ||
        (adjacent ? explicit > cumulative : explicit !== cumulative)) return false;
    if (capacity === codexKeys[i]) callMax = Math.min(callMax, cumulative);
  }
  const spans = new Map();
  for (const delta of deltas.values()) {
    const span = delta.spans[field];
    spans.set(span, (spans.get(span) ?? 0) + delta.usage[capacity]);
  }
  return { min: callMin, max: callMax, spans };
}

// A checkpoint interval can cross several turns, and a turn can straddle
// intervals. Check each connected set together. Flow is only a feasibility
// test: never attribute an inferred reasoning count to an individual call.
function fitsSubsets(groups, intervals) {
  const source = [], sink = [];
  function edge(from, to, capacity) {
    const forward = { to, capacity }, back = { to: from, capacity: 0 };
    forward.reverse = back; back.reverse = forward;
    from.push(forward); to.push(back);
    return forward;
  }
  // Augment along shortest paths. Reverse edges let a later turn use room
  // in a shared interval by moving earlier assignments to another interval.
  function saturate(edges) {
    for (;;) {
      const levels = new Map([[source, 0]]), queue = [source];
      for (const node of queue) {
        if (node === sink) break;
        for (const link of node) {
          if (!link.capacity || levels.has(link.to)) continue;
          levels.set(link.to, levels.get(node) + 1);
          queue.push(link.to);
        }
      }
      if (!levels.has(sink)) return edges.every(link => link.capacity === 0);
      const next = new Map(), path = [];
      let node = source;
      while (node) {
        if (node === sink) {
          let amount = Infinity;
          for (const link of path) amount = Math.min(amount, link.capacity);
          for (const link of path) { link.capacity -= amount; link.reverse.capacity += amount; }
          path.length = 0;
          node = source;
          continue;
        }
        let i = next.get(node) ?? 0;
        while (i < node.length && (!node[i].capacity || levels.get(node[i].to) !== levels.get(node) + 1)) i++;
        next.set(node, i);
        if (i < node.length) {
          path.push(node[i]);
          node = node[i].to;
        } else {
          levels.delete(node);
          node = path.pop()?.reverse.to;
        }
      }
    }
  }

  const ports = new Map(), supplies = [], demands = [];
  for (const span of intervals) {
    const port = [];
    ports.set(span, { port, outside: span.capacity });
    supplies.push(edge(source, port, span.amount));
  }
  // First satisfy every turn's lower bound. Output outside a closed
  // interval can accommodate reasoning without drawing on its total.
  for (const group of groups) {
    const { min, max, spans } = group.bounds;
    const port = [];
    let free = 0;
    for (const [span, output] of spans) {
      if (!output) continue;
      if (span.amount == null) free += output;
      else {
        const interval = ports.get(span);
        interval.outside -= output;
        edge(interval.port, port, output);
      }
    }
    demands.push(edge(port, sink, Math.max(0, min - free)));
    if (max < min) return false;
  }
  if (!saturate(demands)) return false;
  // Then account for the rest of each known interval total. Legacy-only
  // turns have no per-call restrictions beyond their available output.
  for (const [i, group] of groups.entries()) demands[i].capacity = group.bounds.max - demands[i].reverse.capacity;
  for (const { port, outside } of ports.values()) {
    if (outside < 0) return false;
    edge(port, sink, outside);
  }
  return saturate(supplies);
}

function reconcileTurns(turns, evidenceFor, exporting) {
  for (const subset of subsets) {
    for (const group of turns.values()) {
      group.bounds = checkpointBounds(group.calls, group.checkpoints, evidenceFor, exporting, subset);
      if (!group.bounds) group.disputed = true;
    }
    reconcileGroups(turns);
  }
}

function reconcileGroups(turns) {
  const owners = new Map();
  for (const group of turns.values()) {
    if (!group.bounds) continue;
    for (const [span, output] of group.bounds.spans) {
      if (span.amount == null || !output) continue;
      if (!owners.has(span)) owners.set(span, []);
      owners.get(span).push(group);
    }
  }
  const seen = new Set();
  for (const group of turns.values()) {
    if (!group.relevant || !group.bounds || seen.has(group)) continue;
    const connected = new Set([group]), intervals = new Set();
    for (const current of connected) {
      seen.add(current);
      for (const [span, output] of current.bounds.spans) {
        if (span.amount == null || !output || intervals.has(span)) continue;
        intervals.add(span);
        for (const owner of owners.get(span)) connected.add(owner);
      }
    }
    if (!fitsSubsets([...connected], intervals)) {
      for (const current of connected) current.disputed = true;
    }
  }
}

// A mixed turn can straddle midnight. Project its known outside contribution
// onto the selected calls, after joining copies by response identity. Do not
// add neighboring calls to the selected rows.
function outsideBounds(calls, field) {
  const outside = new Map();
  for (const item of calls) {
    if (item.rid) continue;
    const { key, evidence } = checkpointCall(item);
    if (!outside.has(key)) outside.set(key, {});
    if (evidence.conflict || !mergeEvidence(outside.get(key), evidence)) return null;
  }
  let low = 0, high = 0, size = 0;
  for (const evidence of outside.values()) {
    if (resolveNative(evidence, {})) return null;
    const [min, max] = subsetBounds(evidence, field, true);
    low += min;
    high += max;
    size += field === 'reasoning' ? evidence.output : evidence.input;
  }
  return { low, high, size };
}

// A turn may report several checkpoints for several calls without saying
// which call owns each increment. Compare their sums, never pair by index.
// Preserve bounds through export so later copies cannot change a validated sum.
function collectRanges(turns, { field, capacity }, ranges, shared) {
  const intervals = new Map(), groups = [], links = new Map();
  function link(span, group, size) {
    if (!links.has(span)) links.set(span, []);
    links.get(span).push([group, size]);
  }
  function add(span, order, size, ids, outside) {
    if (!intervals.has(span)) intervals.set(span, []);
    intervals.get(span).push({ order, size, ids, outside });
  }
  for (const { calls, checkpoints } of turns.values()) {
    const active = checkpoints.filter(item => item.usage?.[capacity] && item.spans[field].amount != null);
    if (!calls.length) {
      for (const item of active) {
        if (!item.rid) continue;
        const ids = [item.rid], size = item.usage[capacity];
        add(item.spans[field], item.order, size, ids);
        link(item.spans[field], groups.push([ids, size]) - 1, size);
      }
      continue;
    }
    if (!active.length) continue;
    const ids = [...new Set(calls.map(item => item.rid).filter(Boolean))].sort();
    const outside = outsideBounds(calls, field);
    // Reconciliation marks malformed calls disputed. Do not abandon the
    // remaining turns or lose the affected call IDs on this path.
    if (!outside) continue;
    const all = new Map(checkpoints.filter(item => item.usage?.[capacity]).map(item => [item.checkpoint, item]));
    const bySpan = new Map();
    for (const item of active) {
      const span = item.spans[field];
      if (!bySpan.has(span)) bySpan.set(span, new Map());
      bySpan.get(span).set(item.checkpoint, item);
    }
    const total = [...all.values()].reduce((n, item) => n + item.usage[capacity], 0);
    if (!ids.length) {
      // A turn wholly outside the receipt may still consume a shared
      // allowance. Keep its contribution local to the projection.
      for (const [span, steps] of bySpan) {
        const size = [...steps.values()].reduce((n, item) => n + item.usage[capacity], 0);
        add(span, 0, size, [], { size, low: Math.max(0, outside.low - (total - size)), high: Math.min(size, outside.high) });
      }
      continue;
    }
    const index = groups.push([ids, total, outside.low, total - outside.size + outside.high]) - 1;
    const covered = new Set();
    let min = 0, max = total;
    for (const [span, steps] of bySpan) {
      const size = [...steps.values()].reduce((n, item) => n + item.usage[capacity], 0);
      if (steps.size === all.size) add(span, steps.values().next().value.order, size, ids, outside);
      if ([...steps.keys()].some(key => covered.has(key))) continue;
      for (const key of steps.keys()) covered.add(key);
      link(span, index, size);
      if (steps.size !== all.size) {
        min += Math.max(0, span.amount - (span.capacity - size));
        max -= Math.max(0, size - span.amount);
      }
    }
    if (min || max < total) ranges.push([Math.max(0, min - outside.high),
      Math.min(total - outside.size, max - outside.low), ids]);
  }
  // When a turn straddles multiple shared intervals, separate bounds
  // alone lose the fact that its spare capacity can be used only once.
  // Keep just the connected groups for this additional joint check.
  const adjacent = new Map();
  for (const [span, edges] of links) for (const [i] of edges) {
    if (!adjacent.has(i)) adjacent.set(i, []);
    adjacent.get(i).push(span);
  }
  const seen = new Set();
  for (const [span, edges] of links) {
    if (seen.has(span) || edges.length < 2 || edges.every(([i, n]) => groups[i][1] === n)) continue;
    const spans = new Set([span]), local = new Map(), constraints = [];
    for (const part of spans) {
      seen.add(part);
      let size = 0;
      const portions = [];
      for (const [i, n] of links.get(part)) {
        if (!local.has(i)) {
          local.set(i, local.size);
          for (const other of adjacent.get(i)) spans.add(other);
        }
        size += n;
        portions.push([local.get(i), n]);
      }
      constraints.push([Math.max(0, part.amount - (part.capacity - size)), Math.min(size, part.amount), portions]);
    }
    shared.push([field, [...local.keys()].map(i => groups[i]), constraints]);
  }
  for (const [span, parts] of intervals) {
    const keys = parts.sort((a, b) => a.order - b.order).flatMap(part => part.ids);
    if (!keys.length) continue;
    const size = parts.reduce((n, part) => n + part.size, 0);
    // Other days can absorb at most their own capacity.
    let low = span.amount - (span.capacity - size), high = span.amount, selected = size;
    for (const { outside } of parts) {
      if (!outside) continue;
      low -= outside.high;
      high -= outside.low;
      selected -= outside.size;
    }
    ranges.push([Math.max(0, low), Math.min(selected, high), keys]);
  }
}

// A turn ID can outlive an explicit reset. Partition before choosing
// between per-call and cumulative evidence. Keep the underlying turn in
// every ledger ID. A leading zero alone does not establish two sequences.
function codexSequences(thread, bounds, ranges, wide) {
  const items = [...thread.records, ...journalDeltas(thread.journals)];
  const turns = new Map();
  for (const item of items) {
    if (!turns.has(item.turn)) turns.set(item.turn, []);
    turns.get(item.turn).push(item);
  }
  for (const [turn, events] of turns) {
    // A journal and its copies can split the calls and snapshots across
    // files. Preserve the thread's existing fallback group across midnight.
    // Standalone responses still use their own keys when there is no step.
    if (turn == null && events.some(item => !item.p && validIdentity(item.threadId))) {
      for (const item of events) item.localGroup = true;
    }
    if (!events.some(item => item.usage && !item.total.input_tokens && !item.total.output_tokens)) continue;
    const byTime = events.filter(event => Number.isFinite(Date.parse(event.t)))
      .sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    // Keep reset ownership through the whole ledger lookup. Numeric
    // evidence still stops at 25 hours on each side of the receipt.
    const { queryStart, queryEnd } = nativeQueryWindow(bounds);
    const limit = Math.max(bounds.end + 25 * 3600000, queryEnd);
    const begin = Math.min(bounds.start - 25 * 3600000, queryStart);
    let first, offset = 0, start = begin;
    for (const item of byTime) {
      const ms = Date.parse(item.t);
      if (!item.usage || ms < start || ms >= limit) continue;
      if (item.usage.input_tokens || item.usage.output_tokens) first ??= ms;
      if (item.total.input_tokens || item.total.output_tokens) continue;
      if (first == null) {
        // Copies and repeated zero snapshots still describe one reset.
        if (start > begin) item.origin = true;
        continue;
      }
      if (first >= ms) continue;
      const turn = turnKey(item);
      const key = hash(JSON.stringify(['codex-sequence', turn, item.t]));
      while (offset < byTime.length && Date.parse(byTime[offset].t) < ms) byTime[offset++].sequence = key;
      // Neighboring times stay opaque. Selected rows use numeric bounds.
      const left = Math.max(start, bounds.start - 25 * 3600000);
      const right = Math.min(ms, bounds.end + 25 * 3600000);
      const earlier = left < Math.min(bounds.start, ms) ? timeWindow(item, left, Math.min(bounds.start, ms)) : null;
      const later = right > Math.max(bounds.end, start) ? timeWindow(item, Math.max(bounds.end, start), right) : null;
      const low = Math.max(bounds.start, start), high = Math.min(bounds.end, ms);
      ranges.sequences.push([turn, key, low < high ? low : null, low < high ? high : null, earlier, later]);
      // The remainder of each ledger date is less than a day. Cover
      // those slivers separately to stay within the 27-level block format.
      // No counter from outside the private window enters the receipt.
      const before = Math.min(ms, bounds.start - 25 * 3600000);
      const after = Math.max(start, bounds.end + 25 * 3600000);
      if (start < before || after < ms) {
        ranges.sequences.push([turn, key, null, null,
          start < before ? timeWindow(item, start, before) : null,
          after < ms ? timeWindow(item, after, ms) : null]);
      }
      // A private call or reset in a second file can fall inside our
      // numeric interval. Represent the span and its closing instant
      // separately so either file can establish which reset came first.
      if (wide || ms <= bounds.start || ms > bounds.end) ranges.resetWindows.push([key, callWindow(item, ms)]);
      if (wide && low < high) {
        const width = 25 * 3600000;
        if (ranges.sequences.length + Math.ceil((high - low) / width) > MAX_ROWS) throw Error();
        for (let from = low; from < high; from += width) {
          ranges.sequences.push([turn, key, null, null, timeWindow(item, from, Math.min(high, from + width)), null]);
        }
      }
      item.origin = true;
      start = ms;
      first = undefined;
    }
  }
  // A reset establishes the baseline already used by journalDeltas.
  // It is not a zero-usage observation of a subsequent standalone call.
  return items.filter(item => !item.origin);
}

async function collectCodex(source, config, bounds, accept, { comparisons, priorKeys, turnKeys, ranges, projection, pendingMixed }) {
  const entry = sourceEntry(source, 'codex-owned');
  // These two private homes are isolated by Unix account. Shared homes must
  // explicitly opt in and can restrict ownership to a canonical project tree.
  const dedicated = ['nori-acp-pilot', 'nori-codex-development'].includes(config.sourceId) &&
    source.id === config.sourceId &&
    source.root === '/var/lib/' + config.sourceId + '/codex-home';
  if (source.originators !== undefined && (!Array.isArray(source.originators) || !source.originators.length || source.originators.length > 32 || !source.originators.every(value => safeName(value) && value))) throw new Error('Explicit Codex originators must be a bounded list');
  const allowed = new Set(source.originators ?? ['acpx']);
  if (dedicated) {
    for (const name of ['codex_exec', 'codex_cli_rs', 'codex-tui', 'nori-policy-check']) allowed.add(name);
  }
  if (source.projectRoot && !isAbsolute(source.projectRoot)) throw Error('Expected absolute CLI project root');
  const map = aliases(config, source), gateways = gatewaySet(config, source);
  const { queryStart, queryEnd } = nativeQueryWindow(bounds);
  const threads = new Map();
  async function scan() {
    const root = await realpath(resolve(source.root));
    if (dedicated && root !== source.root) throw Error('Unexpected dedicated CLI root');
    let files = [], scannedBytes = 0, scannedEvents = 0;
    for (const folder of ['sessions', 'archived_sessions']) {
      try {
        const path = join(root, folder);
        if (await realpath(path) !== path) throw Error('Unexpected CLI journal path');
        files.push(...await codexFiles(path));
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    entry.files = files.length;
    for (const file of files.sort()) {
      try {
        const info = await stat(file);
        if (source.projectRoot) {
          // Filter on the bounded header before loading any shared-home journal.
          const handle = await open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
          try {
            const header = Buffer.alloc(65536);
            const { bytesRead } = await handle.read(header, 0, header.length, 0);
            const end = header.subarray(0, bytesRead).indexOf(10);
            const first = JSON.parse(header.toString('utf8', 0, end < 0 ? bytesRead : end));
            if (first.type !== 'session_meta' || !allowed.has(first.payload?.originator) ||
                !isAbsolute(first.payload?.cwd ?? '') || !within(first.payload.cwd, source.projectRoot)) {
              entry.excludedUnowned++;
              continue;
            }
          } finally { await handle.close(); }
        }
        scannedBytes += info.size; if (info.size > MAX_FILE || scannedBytes > 256 * 1024 * 1024) throw new Error('Codex journal exceeds bound');
        const content = (await stableFile(file)).toString('utf8');
        let meta, turn, model, sequence = 0;
        const records = [], legacy = [], contexts = new Map();
        for (const line of content.split('\n')) {
          if (!line.trim()) continue;
          if (++sequence > MAX_ROWS || ++scannedEvents > MAX_ROWS || Buffer.byteLength(line) > MAX_EVENT) throw new Error('Codex journal exceeds event bounds');
          let event;
          try { event = JSON.parse(line); } catch { entry.invalid++; continue; }
          const p = event.payload ?? {};
          if (event.type === 'session_meta') meta ??= p;
          if (event.type === 'turn_context') {
            const next = p.turn_id ?? turn;
            model = p.model ?? (next === turn ? model : contexts.get(next));
            turn = next;
            if (validIdentity(turn) && model) contexts.set(turn, model);
          }
          // A delayed record may name a different turn from the latest
          // context. Capture its own model before a later switch.
          const owner = p.turn_id ?? turn;
          const captured = p.model ?? (owner === turn ? model : contexts.get(owner));
          if (event.type === 'token_usage_record' && (p.usage != null || p.response_id)) {
            records.push({ t: event.timestamp, p, turn: owner, model: captured });
          }
          if (event.type === 'event_msg' && p.type === 'token_count' && p.info?.total_token_usage) {
            const raw = p.info.total_token_usage;
            const evidence = typeof raw === 'object' && !Array.isArray(raw)
              ? counterEvidence(nativeCounters(raw, true)) : { conflict: true };
            legacy.push({ t: event.timestamp, turn: owner, contextTurn: turn, model: captured, evidence });
          }
        }
        if (!meta || !idPattern.test(source.id) || !allowed.has(meta.originator) ||
            (source.projectRoot && (!isAbsolute(meta.cwd ?? '') || !within(meta.cwd, source.projectRoot)))) { entry.excludedUnowned++; continue; }
        const threadId = boundedName(meta.id ?? meta.thread_id), provider = meta.model_provider;
        if (gateways.has(provider)) { entry.excludedGateway += records.length || legacy.length; continue; }
        let thread = threads.get(threadId);
        if (!thread) { thread = { records: [], journals: [] }; threads.set(threadId, thread); }
        const project = record => ({
          ...record, model: record.model ?? contexts.get(record.turn), provider, threadId,
          cli: meta.originator !== 'acpx',
        });
        for (const record of records) thread.records.push(project(record));
        if (legacy.length) thread.journals.push(legacy.map(project));
      } catch { issue(entry, 'Owned Codex journal unavailable or malformed'); }
    }
  }
  try {
    // Selection mutates the projected counters. Each receipt must start
    // from the same scan, even if the journal grows during export.
    const saved = projection?.scans.get(source);
    if (saved) Object.assign(entry, saved.entry);
    else {
      await scan();
      projection?.scans.set(source, { threads, entry: { ...entry } });
    }
    for (const original of (saved?.threads ?? threads).values()) {
      const thread = projection ? structuredClone(original) : original;
      // A modern per-call record and legacy cumulative checkpoint describe the same calls.
      // Prefer records for a turn; cumulative deltas are fallback for legacy-only turns.
      const turns = new Map();
      let advance;
      for (const item of codexSequences(thread, bounds, ranges, !!projection?.stepTimes)) {
        const key = turnKey(item);
        const group = turns.get(key) ?? { calls: [], checkpoints: [], relevant: false };
        const ms = Date.parse(item.t);
        // Use the full ledger date range, including the excluded 25h
        // endpoint. The proof discloses no neighboring time or counts.
        if (item.resetFrom && ms >= queryStart && ms < queryEnd) {
          const step = hash(checkpointIdentity(item));
          if (step !== item.resetFrom) ranges.ledgerResets.push([ledgerLink(step), ledgerLink(item.resetFrom)]);
        }
        if (!Number.isFinite(ms)) {
          entry.invalid++;
          issue(entry, 'Invalid owned Codex usage timestamp');
        } else if (ms >= bounds.start - 25 * 3600000 && ms < bounds.end + 25 * 3600000) {
          const selected = ms >= bounds.start && ms < bounds.end;
          if (selected) group.relevant = true;
          else if (projection?.stepTimes) {
            // Only the scan knows which receipt windows can see a private
            // neighbor. The closest observation on each side covers every
            // date reachable from that side, including for other roots.
            if (ms < bounds.start) projection.before = Math.max(projection.before ?? ms, ms);
            else projection.after = Math.min(projection.after ?? ms, ms);
          }
          if (ms < bounds.end && item.usage && (item.usage.input_tokens || item.usage.output_tokens) &&
              item.recoveryAt != null && item.recoveryAt >= bounds.start - 25 * 3600000 && item.recoveryAt < bounds.start &&
              (group.recoveryAt == null || item.recoveryAt > group.recoveryAt ||
                (item.recoveryAt === group.recoveryAt && selected && Date.parse(group.resumed.t) < bounds.start)) &&
              canLink(item)) {
            // This step can precede the response across midnight.
            // Keep the old turn identity for ledger checks across roots.
            group.recoveryAt = item.recoveryAt;
            group.resumed = item;
          }
          if (!item.p && !item.usage && canLink(item)) {
            // A broken transition has no billable row, but a different root
            // can hold the call or a conflicting copy of the same step.
            const recovery = item.previous === null && item.total;
            const kind = recovery ? (selected ? 'recoveryStep' : 'adjacentRecoveryStep')
              : (selected ? 'invalidStep' : 'invalidAdjacentStep');
            rememberTurn(turnKeys, item, 'nori-usage:' + hash(checkpointIdentity(item)), kind);
          }
          // Even an unchanged nonzero checkpoint can be the only
          // observation in a truncated copy at this particular time.
          if (item.usage && (item.predecessor || Object.values(item.usage).some(Boolean))) {
            // Retain links through entirely sparse steps. Only a primary
            // reset or a broken baseline breaks the cumulative sequence.
            const reset = resetsCounters(item.total, item.previous);
            if (ms < bounds.start) {
              const id = 'nori-usage:' + hash(checkpointIdentity(item));
              rememberTurn(turnKeys, item, id, 'earlier');
            }
            const target = selected ? ranges.endpoints : ranges.contextSteps;
            const step = hash(checkpointIdentity(item));
            const origin = originKey(item, step);
            // Repeating a snapshot at the very same instant adds no
            // new origin. Its predecessor already guards that identity.
            const repeated = !item.usage.input_tokens && !item.usage.output_tokens;
            const sameInstant = repeated && (origin === item.predecessor || origin === ranges.origins.get(item.predecessor));
            const dimensions = hash(JSON.stringify([map[item.provider] ?? item.provider, item.model || 'Unknown model']));
            rememberOrigin(ranges, step, sameInstant ? null : origin, dimensions);
            if (selected && repeated && origin && !sameInstant) item.repeatOrigin = origin;
            // File order survives a clock crossing midnight and back.
            // Only pair checkpoints retained in this evidence window.
            if (item.beforeReset && item.beforeReset !== step && ranges.dimensions.has(item.beforeReset)) {
              ranges.resetPairs.set(item.beforeReset + step, [item.beforeReset, step]);
            }
            if (selected) {
              ranges.totals.set(step, endpointTag(item.threadId, item.total.input_tokens, item.total.output_tokens));
              ranges.endpointTimes.set(step, ms);
              if (origin === step && item.resetAt >= bounds.start && item.resetAt < bounds.end) {
                // A hidden reset has no public clock. The start of the
                // receipt interval is not evidence of a reset.
                const boundary = Math.min(item.resetAt, ms);
                ranges.resetTimes.set(step, Math.min(ranges.resetTimes.get(step) ?? ms, boundary));
              }
            }
            // Daily rows already carry a time. A private or wide step
            // can fall in the hidden part of a different root's interval.
            if ((!selected || projection?.stepTimes) && !ranges.stepWindows.has(step)) {
              ranges.stepWindows.set(step, callWindow(item, ms));
            }
            if (selected && projection?.stepTimes && Object.values(item.usage).some(Boolean)) {
              projection.stepTimes.set(step, ms);
            }
            const end = subsets.map(({ field }) => item.evidence[field] ?? null);
            // Bind a late subset to the advance in this file before
            // comparing copies. A suffix can number a post-reset
            // advance as the first one and otherwise fill both rows.
            // Leave the repeat intact for conflict and interval checks.
            if (selected && !repeated) advance = { step, journal: item.journalIndex, ms, end };
            else if (selected && repeated && advance?.step === item.predecessor &&
                advance.journal === item.journalIndex && receiptDate.format(ms) === receiptDate.format(advance.ms)) {
              for (const [i, count] of end.entries()) advance.end[i] ??= count;
            }
            target.push([step, turnKey(item), item.predecessor,
              item.usage.input_tokens, item.usage.output_tokens,
              subsets.map(({ key }) => reset ? 0 : item.previous[key] ?? null),
              end]);
          }
        } else if (ms >= queryStart && ms < queryEnd && canLink(item)) {
          // Magpie reads whole UTC dates. A charge just beyond the private
          // 25-hour evidence window can still be present in that response.
          // Only opaque identities travel this far, never counters or times.
          const turn = referenceKey(item);
          if (item.p) {
            const id = item.p.response_id;
            if (id == null || validIdentity(id)) {
              const key = id == null ? hash(codexIdentity(item, item.p.usage ?? {}))
                : responseIdentity(map[item.provider] ?? item.provider, id);
              rememberLedgerGuard(ranges, turn, 'step', ['nori-usage:' + key], callWindow(item, ms));
            }
          } else if (item.usage && Object.values(item.usage).some(Boolean)) {
            const step = hash(checkpointIdentity(item));
            if (item.predecessor) ranges.ledgerLinks.push([ledgerLink(step), ledgerLink(item.predecessor)]);
            const legacy = { legacyConflicts: [] };
            const keys = checkpointAliases(item, legacy, turn);
            keys.push('nori-usage:' + step, 'nori-usage:' + (originKey(item, step) ?? step));
            const window = callWindow(item, ms);
            rememberLedgerGuard(ranges, turn, 'call', keys, window);
            for (const [, packed] of legacy.legacyConflicts) ranges.ledgerGuards.push([turn, 'call', packed, window]);
          }
        }
        (item.p ? group.calls : group.checkpoints).push(item);
        turns.set(key, group);
      }
      const observations = [];
      for (const group of turns.values()) {
        const { calls, checkpoints, recoveryAt, resumed } = group;
        if (resumed) {
          // One window per turn. Prefer a selected step, falling back to
          // the preceding increment when only the response is selected.
          const id = 'nori-usage:' + hash(checkpointIdentity(resumed));
          rememberTurn(turnKeys, resumed, id, 'resumed');
          ranges.recoveryWindows.push([turnKey(resumed), id, timeWindow(resumed, recoveryAt, bounds.start)]);
        }
        if (recoveryAt != null) for (const step of checkpoints) {
          if (!step.usage && Date.parse(step.t) <= recoveryAt && Date.parse(step.t) >= bounds.start - 25 * 3600000) {
            rememberTurn(turnKeys, step, 'nori-usage:' + hash(checkpointIdentity(step)), 'earlier');
          }
          if (step.recoveryAt === recoveryAt && step.usage && Date.parse(step.t) < bounds.start) {
            const id = 'nori-usage:' + hash(checkpointIdentity(step));
            rememberTurn(turnKeys, step, id, 'continued');
            ranges.callWindows.push([turnKey(step), id, callWindow(step, Date.parse(step.t))]);
          }
        }
        // A per-call record outside the receipt constrains the evidence
        // inside it, but cannot replace a selected cumulative row. Keep
        // its ID for ledger checks and its counts for the joint validation
        // below, just as if it came from a separate root.
        for (const item of calls) observations.push(item);
        const selected = item => Date.parse(item.t) >= bounds.start && Date.parse(item.t) < bounds.end;
        if (!calls.some(selected)) {
          // Another root may supply today's copy of a neighboring call.
          // Keep its step and all old ledger keys even when neither is
          // billable in this root. Only selected steps can become rows.
          for (const item of checkpoints) observations.push(item);
          if (checkpoints.some(selected)) group.calls = [];
        } else if (projection?.displacedDates) {
          // Record displacement here, before merging roots. Another root
          // can supply both a copy of this step and a reset separating it
          // from the call, so the merged ID inventory cannot tell us this.
          for (const item of checkpoints) {
            if (selected(item) && item.usage && Object.values(item.usage).some(Boolean)) {
              projection.displacedDates.add(receiptDate.format(Date.parse(item.t)));
            }
          }
        }
      }
      for (const item of observations) {
        try {
          const ms = Date.parse(item.t);
          const adjacent = ms < bounds.start || ms >= bounds.end;
          if (adjacent) {
            // Only an opaque ID and numeric validation constraints
            // can cross the boundary. No neighboring row enters the receipt.
            if (ms < bounds.start - 25 * 3600000 || ms >= bounds.end + 25 * 3600000 ||
                !canLink(item)) continue;
            if (item.p) {
              let rid;
              const id = item.p.response_id;
              // Preserve the conflict for related checkpoints. A malformed
              // ID never identifies a response or supplies counters.
              if (id != null && !validIdentity(id)) {
                rid = hash(JSON.stringify(['invalid-codex-call', referenceKey(item), item.t]));
              } else {
                rid = id == null ? hash(codexIdentity(item, item.p.usage ?? {}))
                  : responseIdentity(map[item.provider] ?? item.provider, id);
              }
              item.outsideRid = 'nori-usage:' + rid;
              const window = [referenceKey(item), item.outsideRid, callWindow(item, ms)];
              ranges.callWindows.push(window);
              if (ms < bounds.start) {
                ranges.referenceWindows.set(rememberTurn(turnKeys, item, item.outsideRid, 'earlier'), window);
              }
              ranges.referenceWindows.set(rememberTurn(turnKeys, item, item.outsideRid), window);
              rememberAdjacent(ranges, item.outsideRid, checkpointCall(item).evidence, item.model);
              continue;
            }
            if (item.usage && Object.values(item.usage).some(Boolean)) rememberNeighborStep(item);
            continue;
          }
          const raw = item.p ? item.p.usage ?? {} : item.usage;
          if (!raw) throw new Error('Invalid cumulative usage');
          // A repeated cumulative checkpoint has no new call. A per-call
          // record can legitimately report explicit zero input and output.
          if (!item.p && Object.values(raw).every(value => !value)) continue;
          const identity = item.p ? codexIdentity(item, raw)
            : checkpointIdentity(item);
          const row = makeRow({ timestamp: item.t, provider: item.provider, model: item.model || 'Unknown model',
            agent: `nori:${source.id}:${item.cli ? 'cli' : 'codex'}`, aliases: map,
            responseId: item.p?.response_id, identity });
          if (!item.p) {
            for (const alias of checkpointAliases(item, ranges, row.rid)) rememberCheckpoint(priorKeys, alias, row.rid);
          }
          item.rid = row.rid;
          if (canLink(item)) {
            const key = rememberTurn(turnKeys, item, row.rid);
            ranges.referenceTimes.set(key, ms);
            if (item.p && projection?.datedCalls) projection.datedCalls.set(key, { threadId: item.threadId });
          }
          if (accept(row, entry, nativeCounters(raw, true))) entry.records++;
        } catch { entry.invalid++; issue(entry, 'Invalid owned Codex usage metadata'); }
      }
      // Mixed journals must see the same reset evidence as cumulative
      // rows before either path filters an apparent suffix.
      if ([...turns.values()].some(group => group.calls.length && group.checkpoints.length)) {
        pendingMixed.push({ entry, turns, reconcileThread });
      } else reconcileThread(turns);
    }
    function rememberNeighborStep(item) {
      const target = 'nori-usage:' + hash(checkpointIdentity(item));
      rememberTurn(turnKeys, item, target);
      const aliases = checkpointAliases(item, ranges, target);
      const origin = originKey(item, target.slice('nori-usage:'.length));
      if (origin && 'nori-usage:' + origin !== target) aliases.push('nori-usage:' + origin);
      if (aliases.length) ranges.priorGroups.push([target, packKeys(aliases)]);
    }
    function reconcileThread(turns) {
      const mixed = new Map();
      for (const [turn, group] of turns) {
        // Check a previously charged suffix against the selected calls
        // or the preceding increment, even when that suffix disappeared.
        for (const item of group.checkpoints) {
          if (!item.repeatOrigin) continue;
          const aliases = checkpointAliases(item, { legacyConflicts: [] }, null);
          ranges.repeats.push([hash(checkpointIdentity(item)), packKeys(aliases)]);
        }
        if (!group.calls.length || !group.checkpoints.length) continue;
        // Reconcile per-call totals against each physical increment once.
        // The endpoint join below still checks all optional evidence.
        const suffixes = new Map(), lastByJournal = new Map(), advanced = new Set();
        for (const step of group.checkpoints) {
          const id = hash(checkpointIdentity(step)), origin = ranges.origins.get(id);
          const advances = step.usage && (step.usage.input_tokens || step.usage.output_tokens);
          if (origin && origin !== id && !ranges.origins.has(origin)) {
            suffixes.set(origin, advances ? id : step.predecessor);
          }
          // A journal starting at a copied total can establish what
          // followed it, even when a reset broke the numeric chain.
          const ms = Date.parse(step.t);
          if (!advances || ms < bounds.start || ms >= bounds.end) continue;
          const last = lastByJournal.get(step.journalIndex);
          if (last && last !== id) advanced.add(last);
          lastByJournal.set(step.journalIndex, id);
        }
        // A repeat can itself follow a copied total in a third file.
        // Set iteration visits newly added predecessors once, carrying
        // the order back to the advancing step without copying counts.
        for (const copy of advanced) {
          const actual = suffixes.get(copy);
          if (actual) advanced.add(actual);
        }
        if (suffixes.size) group.checkpoints = group.checkpoints.filter(item => !suffixes.has(hash(checkpointIdentity(item))));
        // With no selected checkpoint, a neighboring call can account
        // for its own steps. Do not bind them to a separate current call.
        const ids = new Set(group.calls.map(item => item.rid).filter(Boolean));
        // Keep mixed calls even when a zero baseline produced no endpoint.
        if (projection?.mixedCalls) for (const id of ids) projection.mixedCalls.add(id);
        // An adjacent copy of a selected response is checked by RID
        // below. It cannot consume the turn's capacity a second time.
        group.calls = group.calls.filter(item => !ids.has(item.outsideRid));
        const outside = group.calls.filter(item => !item.rid &&
          (group.recoveryAt == null || Date.parse(item.t) >= group.recoveryAt));
        const independent = ids.size && outside.length && outside.every(item => item.outsideRid);
        const separate = independent && group.checkpoints.every(item => Date.parse(item.t) < bounds.start || Date.parse(item.t) >= bounds.end);
        // Late per-call evidence supersedes the cumulative receipt, but an
        // earlier refresh may already have recorded the step. A single
        // matching call can reuse that key. Multiple candidates must stop
        // refresh if the old step exists, without a quadratic cross product.
        const candidates = [...ids].slice(0, 2);
        const seen = new Set(), contexts = new Set();
        for (const item of group.checkpoints) {
          if (!candidates.length || !item.usage || !Object.values(item.usage).some(Boolean)) continue;
          const ms = Date.parse(item.t);
          const context = JSON.stringify([item.checkpoint, item.contextTurn]);
          if (contexts.has(context)) continue;
          contexts.add(context);
          seen.add(item.checkpoint);
          // A separate root can still put a reset between this step and
          // today's calls. Keep neighboring legacy keys on their step
          // until every source has contributed its sequence boundaries.
          if (canLink(item) && (ms < bounds.start || ms >= bounds.end) &&
              ms >= bounds.start - 25 * 3600000 && ms < bounds.end + 25 * 3600000) {
            rememberNeighborStep(item);
            continue;
          }
          const aliases = checkpointAliases(item, ranges, candidates[0]);
          const step = hash(checkpointIdentity(item));
          aliases.push('nori-usage:' + step);
          for (const alias of aliases) {
            if (ids.has(alias)) continue;
            for (const rid of candidates) rememberCheckpoint(priorKeys, alias, rid);
          }
        }
        if (group.recoveryAt != null) {
          // Keep every alias above, but compare only the restored sequence.
          group.calls = group.calls.filter(item => item.rid || Date.parse(item.t) >= group.recoveryAt);
          group.checkpoints = group.checkpoints.filter(item => {
            if (item.recoveryAt === group.recoveryAt || Date.parse(item.t) >= bounds.start) return true;
            seen.delete(item.checkpoint);
            return false;
          });
        }
        if (separate) {
          // Retain the old ledger guard above. Do not claim this step as
          // an allocation for the unrelated selected response.
          group.calls = outside;
          group.relevant = false;
        } else if (ids.size && seen.size) {
          const followed = [];
          const steps = [...seen].map((checkpoint, i) => {
            const id = hash(checkpointIdentity({ threadId: group.calls[0].threadId, checkpoint }));
            if (advanced.has(id)) followed.push(i);
            return id;
          });
          ranges.allocations.push([steps, [...ids], followed]);
        }
        mixed.set(turn, { relevant: group.relevant, calls: group.calls.map(checkpointCall),
          checkpoints: group.checkpoints.map(({ checkpoint, spans, usage }) => ({ checkpoint, spans, usage })) });
      }
      for (const subset of subsets) {
        collectRanges(turns, subset, ranges[subset.field], ranges.shared);
        if (mixed.size) checkpointRanges(turns, subset, bounds, ranges.checkpoints);
        boundaryRanges(turns, subset, bounds, ranges.boundaries);
      }
      if (mixed.size) comparisons.push({ turns: mixed, entry });
    }
  } catch { issue(entry, 'Owned Codex root unavailable'); }
  return entry;
}

const rowKeys = ['t', 'agent', 'provider', 'model', 'in', 'out', 'cache_read', 'cache_write', 'cache_write_1h', 'reasoning', 'status', 'rid', 'priced', 'cost'];
function exportedRow(row) { return Object.fromEntries(rowKeys.map(key => [key, row[key]])); }
function rememberCheckpoint(priorKeys, legacy, current) {
  if (!priorKeys.has(legacy)) {
    if (priorKeys.size >= MAX_ROWS * 2) throw new Error('Checkpoint inventory exceeds bound');
    priorKeys.set(legacy, new Set());
  }
  priorKeys.get(legacy).add(current);
}

// Before joining a fragment, an advance can have both an implicit
// and a physical predecessor. Follow the recorded path from the reset
// through later advances and repeats, without using tentative aliases.
function protectResetStarts(ranges, related) {
  const next = new Map(), reached = new Map(), pending = [], stamps = new Map();
  for (const [step, key, prior] of [...ranges.endpoints, ...ranges.contextSteps]) {
    if (ranges.origins.get(step) === step && ranges.totals.has(step) && ranges.endpointTimes.has(step)) {
      // Copies can disagree about the local cutoff. The physical
      // transition was keyed by the underlying turn, before partitioning.
      const turn = ranges.sequenceTurns.get(key) ?? key;
      const stamp = [turn, ranges.totals.get(step), ranges.endpointTimes.get(step)].join(':');
      if (ranges.uncertainResets.has(key) || (stamps.has(step) && stamps.get(step) !== stamp)) {
        ranges.invalidSteps.add(step);
        stamps.set(step, null);
      } else stamps.set(step, stamp);
    }
    if (!prior) continue;
    if (!next.has(prior)) next.set(prior, new Set());
    next.get(prior).add(step);
  }
  // A truncated journal can number repeated resets from a different
  // offset. Count distinct resets and how many each starting step
  // actually precedes. The same pair in two copies counts only once.
  const counts = new Map(), coverage = new Map();
  for (const [first, root] of ranges.resetPairs.values()) {
    const stamp = stamps.get(root);
    if (stamp) {
      if (!reached.has(root)) counts.set(stamp, (counts.get(stamp) ?? 0) + 1);
      const key = first + stamp;
      coverage.set(key, (coverage.get(key) ?? 0) + 1);
    }
    if (!reached.has(root)) pending.push(root);
    reached.set(root, root);
  }
  // An apparent starting amount that also occurs as an increment
  // needs a consistent position relative to every identical reset.
  // If the start is itself a reset, use the enclosing history.
  const full = new Set(), candidates = new Set();
  for (const [step, origin] of ranges.origins) if (step !== origin) candidates.add(origin);
  for (const [first, root] of ranges.resetPairs.values()) {
    const stamp = stamps.get(root);
    if (stamp && coverage.get(first + stamp) === counts.get(stamp)) full.add(stamp);
  }
  for (const [first, root] of ranges.resetPairs.values()) {
    const stamp = stamps.get(root);
    if (!stamp || !candidates.has(first)) continue;
    const proved = reached.has(first) ? full.has(stamp) : coverage.get(first + stamp) === counts.get(stamp);
    if (!proved) {
      ranges.invalidSteps.add(first);
      ranges.invalidSteps.add(root);
    }
  }
  for (const prior of pending) {
    const root = reached.get(prior);
    for (const step of next.get(prior) ?? []) {
      if (reached.has(step) && (!reached.get(step) || reached.get(step) === root)) continue;
      reached.set(step, reached.has(step) ? null : root);
      pending.push(step);
    }
  }
  const protectedStarts = new Map();
  for (const [step, root] of reached) {
    const origin = ranges.origins.get(step);
    if (!origin || !root || !related.has(origin + root)) continue;
    ranges.origins.delete(step);
    // Two continuous histories can disagree about which end was first.
    // Keep neither disputed starting amount on a partial receipt.
    const first = protectedStarts.get(root);
    if (first && first !== origin) {
      ranges.invalidSteps.add(first);
      ranges.invalidSteps.add(origin);
    }
    protectedStarts.set(root, origin);
  }
}

// Following a single predecessor cannot distinguish a cycle from a
// missing start. Two unchanged observations can point to each other's
// starting charge even without a reset. Include the same neighboring
// observations that can replace a step in joinSuffixes.
function checkCheckpointCycles(ranges) {
  const endpoints = [...ranges.endpoints, ...ranges.contextSteps];
  if (!ranges.resetPairs.size && !endpoints.some(([step, , prior, input, output]) =>
    prior && !input && !output && ranges.origins.has(step))) return;
  const next = new Map(), incoming = new Map(), steps = new Map();
  function link(from, to) {
    if (!next.has(from)) next.set(from, []);
    next.get(from).push(to);
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
  }
  for (const [step, , prior] of endpoints) {
    const id = ledgerLink(step);
    steps.set(id, step);
    if (prior) link(ledgerLink(prior), id);
  }
  for (const [id, step] of steps) {
    const origin = ranges.origins.get(step);
    if (origin && !ranges.origins.has(origin) && steps.has(ledgerLink(origin))) link(id, ledgerLink(origin));
  }
  for (const [reset, prior] of ranges.ledgerResets) link(prior, reset);
  // Remove all steps reachable in a valid order. What remains depends
  // on a cycle, including charges that use a disputed baseline.
  const pending = [...next.keys()].filter(id => !incoming.has(id));
  for (const id of pending) {
    for (const child of next.get(id) ?? []) {
      const count = incoming.get(child) - 1;
      if (count) incoming.set(child, count);
      else {
        incoming.delete(child);
        pending.push(child);
      }
    }
  }
  for (const id of incoming.keys()) {
    const step = steps.get(id);
    if (!step) continue;
    // Keep disputed rows until their owners have been rejected. Folding
    // both sides first can leave an empty, apparently complete receipt.
    if (ranges.origins.get(step) !== step) ranges.origins.delete(step);
    ranges.invalidSteps.add(step);
  }
  for (const [first, reset] of ranges.resetPairs.values()) {
    if (incoming.has(ledgerLink(reset))) ranges.invalidSteps.add(first);
  }
}

// A journal can resume at an earlier journal's reset step. Resolve the
// physical chain before an apparent suffix removes its initial endpoint.
// Preserve the verified first step if the local start will be folded away.
function separateResetCopies(ranges) {
  const pairs = ranges.resetPairs, related = new Set(pairs.keys());
  if (!pairs.size && !ranges.ledgerResets.length) return related;
  if (pairs.size) protectResetStarts(ranges, related);
  const { roots } = endpointSequences(ranges);
  // The reset itself can lie outside the 25-hour context. Its opaque
  // links can still prove that an apparent copy was the actual first
  // charge. Check before joining, while both endpoints still exist.
  const physical = ledgerResetOrigins(ranges);
  for (const [step, origin] of ranges.origins) {
    if (!roots.has(step) && !ranges.origins.has(origin) && physical.get(ledgerLink(step)) === ledgerLink(origin)) {
      ranges.origins.delete(step);
    }
  }
  if (!pairs.size) return related;
  // The first snapshot of a reset journal may itself be a copy of
  // another journal's increment. Follow that incoming edge before
  // deciding whether the old initial endpoint was a suffix.
  const initial = new Map(), copies = new Map(), repeats = new Set(), afterReset = new Set();
  for (const [step, , prior, input, output] of ranges.endpoints) {
    if (!prior && !ranges.origins.has(step)) initial.set(ledgerLink(step), step);
    const origin = ranges.origins.get(step);
    if (!prior || !origin || ranges.origins.has(origin)) continue;
    const key = ledgerLink(origin), target = ledgerLink(input || output ? step : prior);
    copies.set(key, copies.has(key) && copies.get(key) !== target ? null : target);
    if (!input && !output) repeats.add(key);
    else if (roots.has(prior)) afterReset.add(key);
  }
  // Resolve exact reset chains first. A later increment can return to
  // the initial amount at the very same clock, creating a false cycle
  // if its tentative alias is followed instead of the recorded edge.
  const recorded = [...pairs.values()];
  const confirmed = new Set(related), alternatives = new Set();
  const unchanged = new Map([...repeats].map(key => [key, copies.get(key)]));
  function trace(aliases, advances = aliases) {
    const origins = aliases ? ledgerResetOrigins(ranges, aliases, advances) : physical;
    for (const [local, step] of recorded) {
      const reset = ledgerLink(step);
      const first = initial.get(origins.get(reset));
      if (!first) continue;
      related.add(first + step);
      // Compare with the start of the entire observed chain. A later
      // reset may have no local copy even though the first reset did.
      // An unchanged observation alone never adds an initial charge.
      if (aliases && !confirmed.has(first + step) &&
          resolveCopy(unchanged, physical.get(reset) ?? ledgerLink(local)) !== ledgerLink(first)) {
        alternatives.add(first + step);
      }
      if (aliases?.has(ledgerLink(local))) {
        pairs.set(first + step, [first, step]);
      }
    }
  }
  trace();
  // A file can resume on an unchanged observation. Follow its actual
  // predecessor before considering a matching increment after the reset.
  if (repeats.size && repeats.size < copies.size) trace(unchanged);
  // Ordinary increments can also follow a shared checkpoint. Never
  // use a post-reset increment to replace the start of its own history.
  if (copies.size) {
    const advances = afterReset.size ? new Map(copies) : copies;
    for (const key of afterReset) if (advances.get(key)) advances.delete(key);
    trace(copies, advances);
  }
  // Follow the physical reset chain across all files. If an inferred
  // first charge is also a later total on that chain, the fragments
  // can run in either order. Only a confirmed start resolves the choice.
  for (const [step, root] of roots) {
    const origin = ranges.origins.get(step);
    if (origin && alternatives.has(origin + root)) {
      ranges.invalidSteps.add(root);
      ranges.invalidSteps.add(origin);
    }
  }
  // A later file may have mistaken the pre-reset observation for a
  // copy of its last increment. Remove only that alias, never the row.
  for (const [step, , prior] of [...ranges.endpoints, ...ranges.contextSteps]) {
    const origin = ranges.origins.get(step), root = roots.get(prior);
    if (origin && ranges.origins.get(origin) !== origin && root && related.has(origin + root)) ranges.origins.delete(step);
  }
  return related;
}

// A suffix copy has no independent usage at its first endpoint. Keep
// the longer transition and reconcile the copy's optional *end* counters
// against it. Never add the copy's full totals to the delta or its limits.
function joinSuffixes(ranges, turnKeys, identities, priorKeys, conflict) {
  const endpoints = [...ranges.endpoints, ...ranges.contextSteps];
  const byId = new Map(endpoints.map(tuple => [tuple[0], tuple]));
  const replacements = new Map(), billing = new Map();
  const competing = new Map();
  const beforeReset = new Set([...ranges.resetPairs.values()].map(([first]) => first));
  for (const [step, origin] of ranges.origins) {
    if (step === origin || ranges.origins.get(origin) === origin) continue;
    const full = byId.get(step), tail = byId.get(origin);
    if (!full || (tail && tail[1] !== full[1])) continue;
    const id = 'nori-usage:' + step, alias = 'nori-usage:' + origin;
    const current = identities.get(id), copy = identities.get(alias);
    if (full[3] || full[4]) billing.set(id, alias);
    if (!tail) continue;
    // A per-call journal may have replaced either row before the join.
    const tag = ranges.dimensions.get(origin) ?? (copy?.row && hash(JSON.stringify([copy.row.provider, copy.row.model])));
    if (ranges.dimensions.get(step) !== tag) ranges.invalidSteps.add(step);
    if (copy && (copy.evidence?.conflict || (current && copy.row.t !== current.row.t) ||
        tail[3] < full[3] || tail[4] < full[4] || (tail[3] === full[3] && tail[4] === full[4]))) {
      if (current) current.disputed = true;
      copy.disputed = true;
      conflict(copy.entry);
      continue;
    }
    if (copy && !copy.suffix) {
      copy.disputed = true;
      copy.suffix = true;
      copy.entry.records--;
      copy.entry.duplicates++;
    }
    ranges.stepWindows.delete(origin);
    const previous = replacements.get(origin);
    if (previous) {
      if (!competing.has(origin)) competing.set(origin, new Set([previous]));
      competing.get(origin).add(step);
    }
    // Use a stable representative only for bookkeeping. A truncated
    // observation cannot choose between different physical owners.
    if (!previous || step < previous) replacements.set(origin, step);
  }
  if (competing.size) {
    // Check every observation before rewriting the tuples, including
    // sparse copies of the same step. A subset must not be filled on
    // just one side of a reset according to file traversal order.
    const disputed = new Set();
    for (const [step, , , , , , end] of endpoints) {
      const origin = competing.has(step) ? step : ranges.origins.get(step);
      const candidates = competing.get(origin);
      if (!candidates || (step !== origin && !candidates.has(step))) continue;
      if (end.some((count, i) => count !== byId.get(origin)[6][i])) disputed.add(origin);
    }
    for (const origin of disputed) {
      for (const step of competing.get(origin)) ranges.invalidSteps.add(step);
    }
  }
  // A reset or its initial observation may have the exact same ID
  // as a standalone copy. Keep the endpoint for validation, but let the
  // complete mixed allocation own its charge and historical aliases.
  const allocated = new Set();
  for (const [steps, calls] of ranges.allocations) {
    if (calls.length < 2) continue;
    for (const step of steps) {
      if (ranges.origins.get(step) !== step && !beforeReset.has(step)) continue;
      const id = 'nori-usage:' + step, copy = identities.get(id);
      if (!copy?.row || !priorKeys.has(id) || !copy.evidence || resolveNative(copy.evidence, {})) continue;
      allocated.add(id);
      identities.delete(id);
      copy.entry.records--;
      copy.entry.duplicates++;
    }
  }
  if (!replacements.size && !allocated.size) return billing;
  // A later increment links to the last *nonzero* transition. The
  // endpoint reconciler inserts repeated observations between them.
  const advancing = new Map();
  for (const [origin, step] of replacements) {
    const tuple = byId.get(step);
    advancing.set(origin, tuple[3] || tuple[4] ? step : tuple[2]);
  }
  function replace(id) { return resolveCopy(advancing, id); }
  for (const tuple of endpoints) {
    const full = byId.get(replacements.get(tuple[0]));
    if (full) tuple.splice(0, 6, ...full.slice(0, 6));
    tuple[2] = replace(tuple[2]);
  }
  // Another export can supply a repeat after the first export already
  // folded its predecessor away. A reset cannot follow its own later
  // increment. Reject that cycle instead of silently losing the charge.
  if (ranges.resetPairs.size && advancing.size) {
    const { roots } = endpointSequences(ranges);
    for (const [first, reset] of ranges.resetPairs.values()) {
      if (advancing.has(first) && roots.get(replace(first)) === reset) ranges.invalidSteps.add(reset);
    }
  }
  // Keep the owning step consistent in every inventory. The packed
  // historical IDs still name the original observations.
  function retarget(key, index) {
    if (!isUsageKey(key[index])) return;
    const step = replacements.get(key[index].slice('nori-usage:'.length));
    if (step) key[index] = 'nori-usage:' + step;
  }
  for (const key of turnKeys) retarget(key, 2);
  for (const list of [ranges.priorGroups, ranges.legacyConflicts]) {
    for (const pair of list) retarget(pair, 0);
  }
  for (const list of [ranges.recoveryWindows, ranges.callWindows]) {
    for (const window of list) retarget(window, 1);
  }
  // A journal may resume at a copied total and then reset. The reset
  // followed the actual increment, not a new implicit-zero charge.
  if (ranges.ledgerResets.length || ranges.ledgerLinks.length) {
    const links = new Map();
    for (const copy of replacements.keys()) {
      const prior = replace(copy);
      if (prior) links.set(ledgerLink(copy), ledgerLink(prior));
    }
    for (const list of [ranges.ledgerResets, ranges.ledgerLinks]) {
      for (const pair of list) pair[1] = links.get(pair[1]) ?? pair[1];
    }
  }
  for (const targets of priorKeys.values()) for (const id of [...targets]) {
    const step = replacements.get(id.slice('nori-usage:'.length));
    if (step || allocated.has(id)) {
      targets.delete(id);
      const target = step ? 'nori-usage:' + step : id;
      if (identities.has(target)) targets.add(target);
      else for (const owner of priorKeys.get(target) ?? []) targets.add(owner);
    }
  }
  return billing;
}

function endpointTag(thread, input, output) {
  return hash(JSON.stringify(['acp-end', thread, input, output])).slice(0, 24);
}

// Rotation may leave a prefix plus a later unchanged total, without the
// intervening zero increment that proves a copy. A cumulative counter is
// thread-wide. Changing turns alone cannot establish a new baseline.
function checkDetachedEndpoints(ranges, { roots, boundaries, sharedResets, resetOrigins }, reject, related) {
  const initial = new Map(), ambiguous = new Set(), separated = new Set();
  for (const [step, , prior, input, output] of ranges.endpoints) {
    const tag = ranges.totals.get(step);
    if (!tag || prior || ranges.origins.has(step) || !(input || output)) continue;
    if (initial.has(tag) && initial.get(tag) !== step) ambiguous.add(tag);
    initial.set(tag, step);
  }
  for (const [step, , , input, output] of ranges.endpoints) {
    const tag = ranges.totals.get(step), first = initial.get(tag);
    if (!first || first === step || !(input || output)) continue;
    // A continuous journal can prove the order even with skewed clocks.
    // Without that link the earlier observation must strictly precede
    // the verified boundary, just as it must on a separate refresh.
    const root = roots.get(step);
    // A skewed reset can fall on the other receipt day while both
    // equal totals remain here. Follow the same unambiguous physical
    // links as a ledger retry without selecting the adjacent step.
    if (root ? related.has(first + root) : resetOrigins.get(ledgerLink(step)) === ledgerLink(first)) separated.add(step);
    else if (!sharedResets.has('nori-usage:' + step) &&
        !(ranges.endpointTimes.get(first) < boundaries.get(step))) ambiguous.add(tag);
  }
  for (const [step, , prior] of ranges.endpoints) {
    if (!prior && !ranges.origins.has(step) && ambiguous.has(ranges.totals.get(step))) reject('nori-usage:' + step);
  }
  return separated;
}

// Use the same physical chain for in-memory validation and for the
// restart guards. A private reset has a known identity but no public time.
function endpointSequences(ranges) {
  // A copied prefix may come last in file order. Only a nonzero
  // successor advances the endpoint represented by a mixed charge.
  const selected = new Map(), continued = new Set();
  for (const [step, turn, , input, output] of ranges.endpoints) {
    if ((input || output) && ranges.totals.has(step)) selected.set(step, turn);
  }
  for (const [steps, , followed] of ranges.allocations) {
    for (const index of followed) continued.add(steps[index]);
  }
  // A zero delta points to the last advancing step, even across turns.
  // Preserve its earliest observed clock without changing either ID or
  // the physical order used to choose the terminal checkpoint.
  const observed = new Map(ranges.endpointTimes), parents = new Map(), sharedResets = new Set();
  for (const [step, turn, prior, input, output] of ranges.endpoints) {
    if (selected.has(step)) {
      if (selected.get(prior) === turn) continued.add(prior);
      parents.set(step, parents.has(step) && parents.get(step) !== prior ? null : prior);
    }
    if (input || output || !selected.has(prior) || ranges.totals.get(step) !== ranges.totals.get(prior)) continue;
    const at = ranges.endpointTimes.get(step);
    const origin = ranges.origins.get(step);
    // One journal showed a zero increment, another a confirmed reset
    // at that very same endpoint. Their preceding steps remain distinct.
    if (origin && ranges.origins.get(origin) === origin && selected.has(origin) &&
        ranges.endpointTimes.get(prior) < at && !ranges.origins.has(prior)) {
      sharedResets.add('nori-usage:' + origin);
    }
    if (at < observed.get(prior)) observed.set(prior, at);
  }
  // A reset separates the whole sequence, including later increments.
  // Follow only unambiguous predecessors and memoize each walk. A gap
  // or a cycle cannot establish an independent charge.
  const boundaries = new Map(), roots = new Map();
  for (const id of selected.keys()) {
    const path = [];
    let step = id;
    while (selected.has(step) && !boundaries.has(step)) {
      if (ranges.origins.get(step) === step) {
        roots.set(step, step);
        const resetAt = ranges.resetTimes.get(step);
        boundaries.set(step, resetAt == null ? undefined : Math.min(observed.get(step), resetAt));
        break;
      }
      boundaries.set(step, undefined);
      path.push(step);
      step = parents.get(step);
    }
    const root = roots.get(step);
    let boundary = boundaries.get(step);
    for (const key of path.reverse()) {
      if (root) roots.set(key, root);
      if (boundary != null) boundary = Math.min(boundary, observed.get(key) ?? boundary);
      boundaries.set(key, boundary);
    }
  }
  return { selected, continued, observed, sharedResets, boundaries, roots };
}

// Repeated totals can bridge several files. Memoize the last advancing
// predecessor, leaving cycles and conflicting copies unresolved.
function resolveCopy(copies, id) {
  if (!copies?.has(id)) return id;
  const path = [];
  while (copies.has(id)) {
    const next = copies.get(id);
    copies.set(id, null);
    path.push(id);
    id = next;
  }
  for (const key of path) copies.set(key, id);
  return id;
}

// Follow exact advancing transitions across files. Context outside the
// private window contributes only opaque links, never token capacity.
function ledgerResetOrigins(ranges, copies, advances) {
  const origins = new Map();
  if (!ranges.ledgerResets.length) return origins;
  const parents = new Map(), successors = new Map(), resets = new Set(), roots = new Map();
  function link(step, predecessor, reset = false) {
    // A file can resume at a copy and then advance before it resets.
    // Normalize every incoming edge before checking for forks or cycles.
    const prior = resolveCopy(reset ? copies : advances, predecessor);
    if (parents.has(step) && (parents.get(step) !== prior || resets.has(step) !== reset)) parents.set(step, null);
    else parents.set(step, prior);
    if (reset) resets.add(step);
    if (successors.has(prior) && successors.get(prior) !== step) successors.set(prior, null);
    else successors.set(prior, step);
  }
  for (const list of [ranges.endpoints, ranges.contextSteps, ranges.guards.endpoints]) {
    for (const [step, , prior, input, output] of list) {
      if (prior && (input || output)) link(ledgerLink(step), ledgerLink(prior));
    }
  }
  for (const [step, prior] of ranges.ledgerLinks) link(step, prior);
  for (const [step, prior] of ranges.ledgerResets) link(step, prior, true);
  for (const id of ranges.invalidSteps) roots.set(ledgerLink(id), null);
  for (const id of parents.keys()) {
    if (roots.has(id)) continue;
    let step = id;
    const path = [];
    while (parents.has(step) && !roots.has(step)) {
      // A provisional null also breaks cycles in protected metadata.
      roots.set(step, null);
      path.push(step);
      const prior = parents.get(step);
      if (!prior || successors.get(prior) !== step) { step = null; break; }
      step = prior;
    }
    const root = roots.has(step) ? roots.get(step) : step;
    // Ordinary increments establish continuity, never independence.
    // A second file can start at any exact step of an already traced path.
    let crossed = origins.has(step);
    for (const key of path.reverse()) {
      roots.set(key, root);
      crossed ||= resets.has(key);
      if (root && crossed) origins.set(key, root);
    }
  }
  return origins;
}

// Keep the actual transition as the owner. Its implicit-zero alias can
// later turn out to be a separate, confirmed reset in another journal.
function ledgerSteps(ranges, billing, identities, priorKeys, owners, blocked, wire, sequences) {
  const { selected, continued, observed, sharedResets, boundaries } = sequences;
  const tags = new Map(), implicit = new Set(), lookup = new Set();
  const targets = id => identities.has(id) ? [owners.get(id) ?? id] : priorKeys.get(id) ?? [];
  for (const [id, alias] of billing) {
    for (const target of targets(id)) rememberCheckpoint(priorKeys, alias, target);
  }
  const mixed = new Map(), repeats = new Map();
  function latest(previous, step) {
    if (!previous) return step;
    // Journal succession takes precedence over skewed wall clocks.
    if (continued.has(previous) !== continued.has(step)) return continued.has(step) ? previous : step;
    return ranges.endpointTimes.get(previous) > ranges.endpointTimes.get(step) ? previous : step;
  }
  for (const [step, packed] of ranges.repeats) {
    if (!repeats.has(step)) repeats.set(step, new Set());
    repeats.get(step).add(packed);
  }
  for (const [step, , prior, input, output] of ranges.endpoints) {
    const origin = ranges.origins.get(step);
    if (!(input || output)) {
      if (!origin || ranges.origins.get(origin) === origin || !repeats.has(step)) continue;
      blocked.add(origin.slice(0, 24));
      for (const packed of repeats.get(step)) {
        for (const alias of packedIds(unpackKeys(packed, MAX_LEDGER_TAGS))) blocked.add(legacyTag(alias));
      }
      repeats.delete(step);
      continue;
    }
    const id = 'nori-usage:' + step, tag = ranges.totals.get(step);
    if (!tag) continue;
    for (const target of targets(id)) {
      if (target !== id) {
        mixed.set(target, latest(mixed.get(target), step));
        continue;
      }
      tags.set(id, tag);
      lookup.add(tag);
      if (!prior && !origin) implicit.add(id);
    }
  }
  // Two aliases suffice to reject ambiguous old keys, but both calls may
  // already be charged. Carry the terminal guard on every fresh response
  // in the validated allocation, without expanding step-by-call aliases.
  for (const [steps, ids] of ranges.allocations) {
    let last;
    for (const step of steps) if (selected.has(step)) last = latest(last, step);
    if (!last) continue;
    for (const id of ids) {
      const target = owners.get(id) ?? id;
      if (!tags.has(target)) mixed.set(target, latest(mixed.get(target), last));
    }
  }
  const resets = new Set(), clocks = new Map(), separated = new Set();
  for (const [target, step] of mixed) {
    tags.set(target, ranges.totals.get(step));
  }
  for (const id of tags.keys()) {
    const step = mixed.get(id) ?? id.slice('nori-usage:'.length);
    const boundary = boundaries.get(step);
    if (sequences.separated.has(step)) separated.add(id);
    if (boundary != null) resets.add(id);
    if (mixed.has(id) || resets.has(id)) clocks.set(id, boundary ?? observed.get(step));
  }
  const initial = new Map();
  for (const id of implicit) {
    const tag = tags.get(id);
    initial.set(tag, initial.has(tag) ? null : ledgerLink(id.slice('nori-usage:'.length)));
  }
  return { tags, implicit, lookup, calls: mixed, clocks, resets, sharedResets, separated, wire,
    initial, resetOrigins: sequences.resetOrigins };
}

// Matching turns may be split between isolated roots. Link opposite
// representations only. Distinct per-call IDs never join on a turn alone.
function canLink(item) {
  return !!item.localGroup || validIdentity(item.p?.response_id) || (validIdentity(item.turn) && validIdentity(item.threadId));
}
function turnKey(item) {
  return item.sequence ?? hash(JSON.stringify(['codex-turn', item.threadId, item.turn]));
}
function referenceKey(item) {
  // A stable provider response can be checked without any turn context.
  // Keep its references apart from every turn and unrelated orphan call.
  if (!item.localGroup && validIdentity(item.p?.response_id) && !(validIdentity(item.turn) && validIdentity(item.threadId))) {
    return hash(JSON.stringify(['codex-response-only', item.provider, item.p.response_id]));
  }
  return turnKey(item);
}
function rememberTurn(keys, item, rid, kind = item.p ? 'call' : 'step') {
  const key = [referenceKey(item), kind, rid];
  keys.push(key);
  return key;
}

// Keep the full 32-byte IDs. Avoid repeating the namespace and turn hash
// for each possible older representation of a transition.
function packKeys(keys) {
  return Buffer.from(keys.map(id => id.slice('nori-usage:'.length)).join(''), 'hex').toString('base64');
}
function unpackKeys(value, limit, width = 32) {
  if (typeof value !== 'string' || !value.length || value.length > Math.ceil(limit * width / 3) * 4) throw Error();
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length % width || bytes.length > limit * width || bytes.toString('base64') !== value) throw Error();
  return bytes;
}
function* packedIds(bytes) {
  for (let i = 0; i < bytes.length; i += 32) yield 'nori-usage:' + bytes.toString('hex', i, i + 32);
}

// A mismatched legacy primary count can never be an accounting match.
// Compare its compact rejection tag with observed IDs only. Even an
// accidental collision can only refuse the refresh. No tag is a row key.
function legacyTag(id) {
  return isUsageKey(id) ? id.slice('nori-usage:'.length, 'nori-usage:'.length + 24) : null;
}
// Two turn contexts, up to three possibilities for each of five
// legacy counters, and the transition and endpoint IDs.
const MAX_LEDGER_TAGS = 2 * 3 ** 5 + 2;
function rememberLedgerGuard(ranges, turn, kind, keys, window) {
  const tags = [...new Set(keys.map(legacyTag))].join('');
  ranges.ledgerGuards.push([turn, kind, Buffer.from(tags, 'hex').toString('base64'), window]);
}

function blockLedgerNeighbors(guards, turnKeys, identities, blocked) {
  if (!guards.length) return;
  const selected = new Set(turnKeys.filter(([, , id]) => identities.has(id)).map(([turn, kind]) => turn + kind));
  for (const [turn, kind, packed] of guards) {
    if (!selected.has(turn + kind)) continue;
    const bytes = unpackKeys(packed, MAX_LEDGER_TAGS, 12);
    for (let i = 0; i < bytes.length; i += 12) blocked.add(bytes.toString('hex', i, i + 12));
  }
}

function checkLegacyConflicts(groups, turnKeys, identities, reject, checkLedger) {
  const blocked = new Set();
  if (!groups.length) return blocked;
  const known = new Map(), calls = new Map(), neighbors = new Map();
  for (const id of identities.keys()) {
    const tag = legacyTag(id);
    if (!known.has(tag)) known.set(tag, []);
    known.get(tag).push(id);
  }
  for (const [turn, kind, id] of turnKeys) {
    if (kind === 'step' || kind === 'call') neighbors.set(id, turn);
    if (kind !== 'call' || !identities.has(id)) continue;
    if (!calls.has(turn)) calls.set(turn, new Set());
    calls.get(turn).add(id);
  }
  for (const [target, packed] of groups) {
    const targets = identities.has(target) ? [target] : calls.get(neighbors.get(target) ?? target);
    if (!targets) continue;
    const bytes = unpackKeys(packed, 243, 12);
    for (let i = 0; i < bytes.length; i += 12) {
      const tag = bytes.toString('hex', i, i + 12);
      if (checkLedger) blocked.add(tag);
      if (!known.has(tag)) continue;
      for (const id of known.get(tag)) reject(id);
      for (const id of targets) reject(id);
    }
  }
  return blocked;
}

function linkTurnKeys({ links: keys, turnKeys }, identities, priorKeys, conflict, cmo, priorGroups, exporting) {
  const turns = new Map(), stepTurns = new Map();
  for (const [key, kind, rid] of keys) {
    if (kind === 'step') stepTurns.set(rid, key);
    if (kind === 'resumed' || kind === 'earlier' || kind === 'continued') continue;
    if (!turns.has(key)) turns.set(key, { call: new Set(), step: new Set(), prior: new Set(), incomplete: new Set(), invalidStep: new Set(), invalidAdjacentStep: new Set() });
    // A recovering checkpoint has no usable delta either. Its own end
    // counts can serve as the next baseline, unlike a broken checkpoint.
    const status = kind === 'recoveryStep' ? 'invalidStep' : kind === 'adjacentRecoveryStep' ? 'invalidAdjacentStep' : kind;
    turns.get(key)[status].add(rid);
    if (kind === 'call' && identities.has(rid)) turns.get(key).selectedCall = true;
  }
  // A call before recovery remains a ledger key, but cannot account
  // for an invalid step after the restored baseline.
  for (const [key, kind, rid] of turnKeys) {
    if (kind === 'call' && !identities.has(rid)) turns.get(key).outsideCall = true;
  }
  // Do not expand unrelated neighboring inventories on the receiving host.
  for (const [key, packed] of priorGroups) {
    const group = turns.get(stepTurns.get(key) ?? key);
    if (exporting || !group?.selectedCall) continue;
    for (const id of packedIds(unpackKeys(packed, 243))) group.prior.add(id);
  }
  for (const { call, step, prior, incomplete, invalidStep, invalidAdjacentStep, outsideCall } of turns.values()) {
    if ((!call.size || !step.size) && !incomplete.size && !invalidStep.size && !invalidAdjacentStep.size) continue;
    const calls = [...call].filter(id => identities.has(id));
    const steps = [...step].filter(id => identities.has(id));
    // A cumulative total may check a complete response but cannot supply a
    // missing side of one. Only fragments joined on the call's own ID can.
    const incompleteCall = calls.some(id => {
      const evidence = cmo?.byRid.get(id) ?? identities.get(id).evidence;
      return !evidence || resolveNative(evidence, {});
    });
    const ambiguous = incomplete.size || (calls.length && steps.length && (incompleteCall || calls.length > 1 || steps.length > 1));
    // A broken checkpoint prevents reconciliation with calls and their
    // fallback copies. Without a selected call it can invalidate only a
    // matching step. Keep independent deltas and their old ledger guards.
    // Neighboring calls may own their own bad step. A selected bad step
    // must still block its turn even if a separate outside call exists.
    const linkedFailure = invalidStep.size || (invalidAdjacentStep.size && !outsideCall);
    const disputedTurn = ambiguous || (linkedFailure && calls.length);
    const disputedSteps = disputedTurn ? steps : steps.filter(id => invalidStep.has(id));
    if (disputedTurn || disputedSteps.length) {
      for (const id of [...calls, ...disputedSteps]) {
        const identity = identities.get(id);
        identity.disputed = true;
        if (identity.entry) conflict(identity.entry);
        const operation = cmo?.byRid.get(id);
        if (operation) operation.conflict = true;
      }
      continue;
    }
    // Two candidates suffice to mark a neighboring key as ambiguous.
    calls.length = Math.min(calls.length, 2);
    steps.length = Math.min(steps.length, 2);
    // Only bind selected rows during export. The reader rebuilds
    // neighboring links after aligning resets across all files.
    const aliases = exporting ? steps : [...step, ...prior];
    for (const id of aliases) for (const target of calls) rememberCheckpoint(priorKeys, id, target);
    if (exporting) continue;
    for (const id of call) {
      if (!identities.has(id)) for (const target of steps) rememberCheckpoint(priorKeys, id, target);
    }
  }
}

// A journal and a protected copy can expose both IDs of one step, in
// either order. Resolve observed IDs before considering hypothetical old
// keys. A shared possible old key alone does not join independent steps.
function reconcileCheckpointKeys(priorKeys, identities, conflict, cmo) {
  const links = new Map();
  for (const [legacy, targets] of priorKeys) {
    if (!identities.has(legacy) || identities.get(legacy).suffix) continue;
    for (const rid of targets) {
      if (!identities.has(rid)) continue;
      if (!links.has(legacy)) links.set(legacy, new Set());
      if (!links.has(rid)) links.set(rid, new Set());
      links.get(legacy).add(rid);
      links.get(rid).add(legacy);
    }
  }
  const owners = new Map();
  if (!links.size) return owners;
  for (const id of links.keys()) {
    if (owners.has(id)) continue;
    const group = new Set([id]);
    for (const key of group) for (const neighbor of links.get(key)) group.add(neighbor);
    const keys = [...group].sort();
    const ends = keys.filter(key => !priorKeys.has(key));
    // A five-counter call without a response ID can itself have exactly
    // the old checkpoint ID. Break that reciprocal pair deterministically
    // only if the accounting evidence also agrees.
    const reciprocal = !ends.length && keys.length === 2 &&
      keys.every(key => priorKeys.get(key).size === 1);
    const owner = ends[0] ?? keys[0], current = identities.get(owner);
    const evidence = cmo?.byRid.get(owner) ?? current.evidence;
    let valid = (ends.length === 1 || reciprocal) && !!evidence;
    for (const key of keys) {
      owners.set(key, owner);
      if (key === owner) continue;
      const other = identities.get(key);
      const timestamp = current.row?.t ?? current.gateway?.[0]?.row.t;
      if (!valid || !other.evidence || other.evidence.conflict || other.row.t !== timestamp ||
          !mergeEvidence(evidence, other.evidence)) valid = false;
      other.disputed = true;
      if (other.entry) { other.entry.records--; other.entry.duplicates++; }
    }
    if (!valid) {
      current.disputed = true;
      if (evidence) evidence.conflict = true;
      const entry = keys.map(key => identities.get(key).entry).find(Boolean);
      if (entry) conflict(entry);
    }
  }
  // Preserve lookups under every prior key, including the losing side of
  // a reciprocal pair. Never export a self-reference or a chain of aliases.
  for (const [legacy, targets] of priorKeys) {
    const resolved = new Set();
    for (const target of targets) {
      const owner = owners.get(target) ?? target;
      if (owner !== legacy) resolved.add(owner);
    }
    if (resolved.size) priorKeys.set(legacy, resolved);
    else priorKeys.delete(legacy);
  }
  return owners;
}

function isUsageKey(key) {
  return typeof key === 'string' && /^nori-usage:[a-f0-9]{64}$/.test(key);
}

function exportedSubset(row, field) {
  const count = field === 'reasoning' ? row.reasoning : field === 'cached' ? row.cache_read : row.cache_write;
  const capacity = field === 'reasoning' ? whole(row.out) : whole(whole(row.in) + whole(row.cache_read) + whole(row.cache_write));
  return { low: whole(count), high: whole(count ?? (field === 'reasoning' ? row.out : row.in)), capacity };
}

// Restrict an exported interval to a narrower receipt. Preserve the part
// already consumed by excluded rows without importing those rows.
function importRanges(input = [], ranges, rows, selected, field) {
  if (!Array.isArray(input) || input.length > MAX_ROWS) throw Error();
  let remaining = MAX_ROWS;
  for (const range of input) {
    if (!Array.isArray(range) || range.length !== 3) throw Error();
    const [low, high, keys] = range;
    if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) || low < 0 || low > high ||
        !Array.isArray(keys) || !keys.length || keys.length > remaining || new Set(keys).size !== keys.length) throw Error();
    remaining -= keys.length;
    const kept = [];
    let min = low, max = high;
    for (const id of keys) {
      const row = rows.get(id);
      if (!isUsageKey(id) || !row) throw Error();
      if (selected.has(id)) kept.push(id);
      else {
        const outside = exportedSubset(row, field);
        min -= outside.high;
        max -= outside.low;
      }
    }
    if (kept.length) ranges.push([Math.max(0, min), max, kept]);
  }
}

// Cache changes the price. A protected exporter can defer an unknown
// allocation until all sources have been joined, but the reader cannot
// charge for a split inconsistent with the cumulative evidence.
function subsetBounds(evidence, field, exporting) {
  const count = evidence[field];
  if (count != null) return [count, count];
  if (field === 'reasoning') return [0, evidence.output ?? 0];
  const other = field === 'cached' ? evidence.writes : evidence.cached;
  return [0, exporting ? Math.max(0, (evidence.input ?? evidence.uncached ?? 0) - (other ?? 0)) : 0];
}

// The protected form contains opaque row IDs, capacities and local indices.
// A narrowed receipt retains only the remaining bounds for each group.
function sharedLimits(input = [], rows, selected, target) {
  if (!Array.isArray(input) || input.length > MAX_ROWS) throw Error();
  let remaining = MAX_ROWS * 9;
  for (const [field, groups, constraints] of input) {
    if (!subsets.some(s => s.field === field) || !Array.isArray(groups) || !groups.length ||
        !Array.isArray(constraints) || !constraints.length) throw Error();
    const kept = groups.map(([keys, capacity, min = 0, max = capacity]) => {
      if (!Array.isArray(keys) || (remaining -= keys.length + 1) < 0 ||
          !Number.isSafeInteger(capacity) || whole(min) > whole(max) || max > capacity) throw Error();
      const ids = keys.filter(id => {
        if (!isUsageKey(id) || !rows.has(id)) throw Error();
        if (selected.has(id)) return true;
        const outside = exportedSubset(rows.get(id), field);
        min += outside.low;
        max -= outside.capacity - outside.high;
        return false;
      });
      if (min > max) throw Error();
      return [ids, capacity, min, max];
    });
    const free = kept.map(([, size]) => size);
    const limits = constraints.map(([low, high, parts]) => {
      if (whole(low) > whole(high) || !Array.isArray(parts) || !parts.length || (remaining -= parts.length) < 0) throw Error();
      let size = 0;
      const edges = parts.map(([i, n]) => {
        if (whole(i) >= kept.length || (free[i] -= whole(n)) < 0) throw Error();
        size = whole(size + n);
        return [i, n];
      });
      if (high > size) throw Error();
      return [low, high, edges];
    });
    if (kept.some(([ids]) => ids.length)) target.push([field, kept, limits]);
  }
}

function checkShared([field, groups, constraints], evidenceFor, exporting) {
  const bounds = groups.map(([ids, capacity, min = 0, max = capacity]) => {
    for (const id of ids) {
      const evidence = evidenceFor(id) ?? {};
      const [low, high] = subsetBounds(evidence, field, exporting);
      min += low;
      const row = {};
      if (!resolveNative(evidence, row)) {
        const size = field === 'reasoning' ? row.out : row.in + row.cache_read + row.cache_write;
        max -= size - high;
      }
    }
    return { bounds: { min, max, spans: new Map() }, free: capacity };
  });
  const spans = constraints.map(([low, high, parts]) => {
    const span = { amount: high, capacity: high - low };
    for (const [i, n] of parts) {
      const group = bounds[i];
      group.free -= n;
      span.capacity += n;
      group.bounds.spans.set(span, (group.bounds.spans.get(span) ?? 0) + n);
    }
    return span;
  });
  for (const group of bounds) if (group.free) group.bounds.spans.set({}, group.free);
  return fitsSubsets(bounds, spans);
}

// A different root may supply the subset or its capacity. Carry these
// independently under the same opaque call ID. Validate only against a
// matching response or an interval that touches this receipt.
function modelTag(id, model) {
  return safeName(model) && model && model !== 'Unknown model'
    ? hash(JSON.stringify(['response-model', id, model])) : null;
}
function rememberAdjacent(ranges, id, evidence, model) {
  const tag = modelTag(id, model);
  for (const { field } of subsets) {
    if (evidence[field] != null) ranges.adjacent.push([id, field, evidence[field], tag]);
  }
  const input = evidence.input ?? (evidence.uncached == null ? null :
    evidence.uncached + (evidence.cached ?? 0) + (evidence.writes ?? 0));
  ranges.turnLimits.push([id, input, evidence.output ?? null, evidence.total ?? null,
    !!evidence.conflict, evidence.writes1h ?? null, tag]);
}

// Keep each connected set of closed intervals, including earlier intervals
// sharing a turn with this receipt. Split copies must use each step once.
function boundaryRanges(turns, { field, capacity }, bounds, target) {
  const spans = new Map(), byTurn = new Map(), free = new Map();
  for (const { checkpoints } of turns.values()) {
    const chosen = new Map();
    for (const item of checkpoints) {
      if (!item.usage?.[capacity]) continue;
      const prior = chosen.get(item.checkpoint);
      if (!prior || (prior.spans[field].amount == null && item.spans[field].amount != null)) chosen.set(item.checkpoint, item);
    }
    for (const item of chosen.values()) {
      const key = turnKey(item), span = item.spans[field], size = item.usage[capacity];
      if (span.amount == null) { free.set(key, (free.get(key) ?? 0) + size); continue; }
      if (!spans.has(span)) spans.set(span, { parts: new Map(), selected: false });
      const interval = spans.get(span), time = Date.parse(item.t);
      if (time >= bounds.start && time < bounds.end) interval.selected = true;
      interval.parts.set(key, (interval.parts.get(key) ?? 0) + size);
      if (!byTurn.has(key)) byTurn.set(key, new Set());
      byTurn.get(key).add(span);
    }
  }
  boundaryComponents(field, spans, byTurn, free, target);
}

function boundaryComponents(field, spans, byTurn, free, target) {
  const seen = new Set();
  for (const [first, interval] of spans) {
    if (!interval.selected || seen.has(first)) continue;
    const component = new Set([first]), groups = new Set(), limits = [];
    for (const span of component) {
      seen.add(span);
      const { parts } = spans.get(span);
      for (const key of parts.keys()) {
        if (groups.has(key)) continue;
        groups.add(key);
        for (const other of byTurn.get(key)) component.add(other);
      }
      limits.push([span.amount, [...parts]]);
    }
    target.push([field, limits, [...groups].map(key => [key, free.get(key) ?? 0])]);
  }
}

// Compare a neighboring call with another root's recovery or reset window
// without exporting either timestamp. A call belongs to one aligned block
// at each power-of-two scale. Cover a half-open interval with disjoint
// blocks. Membership requires one shared opaque block ID.
// The 25-hour lookback fits in 27 levels of millisecond blocks.
function timeBlock(item, level, index) {
  // Both consumers key membership by turn. Reuse the thread's block
  // tags across turns so compressed exports can share repeated intervals.
  return createHash('sha256').update(JSON.stringify(['codex-window', item.threadId, level, index])).digest();
}
function callWindow(item, ms) {
  return Buffer.concat(Array.from({ length: 27 }, (_, level) =>
    timeBlock(item, level, Math.floor(ms / 2 ** level)))).toString('base64');
}
function timeWindow(item, start, end) {
  const blocks = [];
  for (let level = 0; start < end; level++) {
    if (start % 2) blocks.push(timeBlock(item, level, start++));
    if (end % 2) blocks.push(timeBlock(item, level, --end));
    start /= 2;
    end /= 2;
  }
  return Buffer.concat(blocks).toString('base64');
}

// The reset check precedes mixed-call selection. Use the same underlying
// turns there and when assigning the selected calls to reset intervals.
function indexSequenceTurns(ranges) {
  const owners = new Map();
  for (const sequences of [ranges.sequences, ranges.guards.sequences]) {
    for (const [turn, key] of sequences) {
      if (owners.has(key) && owners.get(key) !== turn) {
        ranges.uncertainResets.add(key);
        owners.set(key, null);
      } else owners.set(key, turn);
    }
  }
  return owners;
}

// A call-only root has no reset events. Assign its calls to the same
// interval as the root with checkpoints before deduplication. Never use
// the time comparison to merge response identities.
function assignSequences(ranges, keys) {
  if (!ranges.sequences.length) return;
  const intervals = new Map(), blocks = new Map(), assigned = new Map(), original = ranges.sequenceTurns;
  const ends = new Map(), laterEnds = new Set(), cuts = new Map(ranges.resetWindows);
  for (const [turn, key, low, high, earlier, later] of ranges.sequences) {
    if (!intervals.has(turn)) intervals.set(turn, []);
    if (low !== null) intervals.get(turn).push({ low, high, key });
    if (high !== null && later === null) ends.set(key, high);
    if (later !== null) laterEnds.add(key);
    for (const packed of [earlier, later]) {
      if (packed === null) continue;
      for (const tag of packedIds(unpackKeys(packed, 54))) {
        const block = turn + tag;
        if (!blocks.has(block)) blocks.set(block, new Set());
        blocks.get(block).add(key);
      }
    }
  }
  // Copies can omit different resets. Among spans containing a call,
  // the first actual reset ends its sequence. A private cut comes first
  // if that instant still belongs to the other half-open span.
  function containsCut(turn, span, cut) {
    if (!cuts.has(cut)) return false;
    for (const tag of packedIds(unpackKeys(cuts.get(cut), 27))) {
      if (blocks.get(turn + tag)?.has(span)) return true;
    }
    return false;
  }
  function sideOfReceipt(key) {
    if (!ends.has(key)) return laterEnds.has(key) ? 1 : -1;
    const end = ends.get(key);
    return end <= ranges.interval.start ? -1 : end > ranges.interval.end ? 1 : 0;
  }
  function firstReset(turn, a, b) {
    if (!a || a === b) return b;
    if (!b) return a;
    if (ends.has(a) && ends.has(b)) return ends.get(a) <= ends.get(b) ? a : b;
    // Every imported interval covers this receipt. Even when a reset
    // itself is private, we know which side of the receipt it is on.
    const sideA = sideOfReceipt(a), sideB = sideOfReceipt(b);
    if (sideA !== sideB) return sideA < sideB ? a : b;
    if (containsCut(turn, b, a)) return a;
    if (containsCut(turn, a, b)) return b;
    // Older exports may lack proof of the order. Never let file order
    // choose which ledger keys are checked.
    ranges.uncertainResets.add(a);
    ranges.uncertainResets.add(b);
    return a < b ? a : b;
  }
  const winners = new Map();
  function blockReset(turn, tag) {
    const block = turn + tag;
    if (!blocks.has(block)) return;
    if (!winners.has(block)) {
      let first;
      for (const candidate of blocks.get(block)) first = firstReset(turn, first, candidate);
      winners.set(block, first);
    }
    return winners.get(block);
  }
  // Clipping can make different resets appear to end at midnight.
  // Compare only spans that actually contain a dated observation. A
  // range-minimum tree avoids scanning every span for every copy.
  const dated = new Map();
  for (const tuple of keys) {
    const turn = original.get(tuple[0]) ?? tuple[0];
    const ms = ranges.referenceTimes.get(tuple);
    if (!intervals.has(turn) || !Number.isFinite(ms)) continue;
    if (!dated.has(turn)) dated.set(turn, new Map());
    dated.get(turn).set(ms, undefined);
  }
  // Unchanged totals have no billing row or dated turn key of their
  // own. Use their observed time to match a copy across a reset.
  for (const [step, key] of ranges.endpoints) {
    const turn = original.get(key) ?? key, ms = ranges.endpointTimes.get(step);
    if (!intervals.has(turn) || !Number.isFinite(ms)) continue;
    if (!dated.has(turn)) dated.set(turn, new Map());
    dated.get(turn).set(ms, undefined);
  }
  for (const [turn, matches] of dated) {
    const times = [...matches.keys()].sort((a, b) => a - b);
    const n = times.length, tree = new Array(2 * n);
    function lowerBound(ms) {
      let lo = 0, hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (times[mid] < ms) lo = mid + 1;
        else hi = mid;
      }
      return n + lo;
    }
    function include(i, key) { tree[i] = firstReset(turn, tree[i], key); }
    for (const { low, high, key } of intervals.get(turn)) {
      for (let l = lowerBound(low), r = lowerBound(high); l < r; l >>= 1, r >>= 1) {
        if (l & 1) include(l++, key);
        if (r & 1) include(--r, key);
      }
    }
    for (let i = 2; i < tree.length; i++) include(i, tree[i >> 1]);
    for (let i = 0; i < n; i++) matches.set(times[i], tree[n + i]);
  }
  // Another root may establish a reset without repeating this step.
  // Keep every occurrence of the physical transition in one sequence.
  function matchWindow(turn, candidate, packed) {
    for (const tag of packedIds(unpackKeys(packed, 27))) {
      candidate = firstReset(turn, candidate, blockReset(turn, tag));
    }
    return candidate;
  }
  // Ledger-only observations have no turn key in the billable view.
  // A different root can still close their sequence after the cutoff.
  for (const guard of ranges.ledgerGuards) {
    const [source, , , window] = guard;
    const turn = original.get(source) ?? source;
    if (!intervals.has(turn)) continue;
    guard[0] = matchWindow(turn, source === turn ? undefined : source, window) ?? source;
  }
  for (const tuple of keys) {
    const [source, kind, id] = tuple;
    if (kind !== 'step') continue;
    const turn = original.get(source) ?? source;
    const numeric = dated.get(turn)?.get(ranges.referenceTimes.get(tuple));
    if (numeric) assigned.set(turn + id, firstReset(turn, assigned.get(turn + id), numeric));
  }
  // A continued step already carries the same time blocks for recovery.
  const continued = new Map();
  for (const [, id, packed] of ranges.callWindows) continued.set(id, packed);
  const endpoints = [...ranges.endpoints, ...ranges.contextSteps];
  for (const [step, key] of endpoints) {
    const turn = original.get(key) ?? key, id = turn + 'nori-usage:' + step;
    if (!intervals.has(turn)) continue;
    let match = firstReset(turn, assigned.get(id), key === turn ? undefined : key);
    match = firstReset(turn, match, dated.get(turn)?.get(ranges.endpointTimes.get(step)));
    const packed = ranges.stepWindows.get(step) ?? continued.get('nori-usage:' + step);
    if (packed) match = matchWindow(turn, match, packed);
    if (match) assigned.set(id, match);
  }
  for (const endpoint of endpoints) {
    const turn = original.get(endpoint[1]) ?? endpoint[1];
    endpoint[1] = assigned.get(turn + 'nori-usage:' + endpoint[0]) ?? endpoint[1];
  }
  for (const [, , , parts] of ranges.checkpoints) for (const part of parts) {
    const turn = original.get(part[2]) ?? part[2];
    part[2] = assigned.get(turn + 'nori-usage:' + part[0]) ?? part[2];
  }
  // Match each anonymous observation independently. A response ID can
  // have copies in several sequences, including the open interval.
  for (const window of ranges.callWindows) {
    const [source, id, packed] = window;
    const turn = original.get(source) ?? source;
    if (!intervals.has(turn)) continue;
    if (assigned.has(turn + id)) {
      window[0] = assigned.get(turn + id);
      continue;
    }
    // The local file may already have assigned a later reset.
    const match = matchWindow(turn, source === turn ? undefined : source, packed);
    if (match) window[0] = match;
  }
  for (const tuple of keys) {
    const [source, kind, id] = tuple;
    const turn = original.get(source) ?? source;
    if (!intervals.has(turn)) continue;
    if (kind !== 'call' && kind !== 'earlier') {
      tuple[0] = assigned.get(turn + id) ?? source;
      continue;
    }
    // Copies can straddle a reset. Use the time on this reference so
    // neither copy can move the other out of its own ledger interval.
    const ms = ranges.referenceTimes.get(tuple);
    const window = ranges.referenceWindows.get(tuple);
    if (!Number.isFinite(ms)) {
      tuple[0] = window?.[0] ?? assigned.get(turn + id) ?? source;
      continue;
    }
    // A separate file can supply an earlier boundary by blocks alone.
    // Compare the numeric match with this reference's own window.
    const numeric = dated.get(turn)?.get(ms);
    const opaque = window && window[0] !== turn ? window[0] : undefined;
    tuple[0] = firstReset(turn, numeric, opaque) ?? source;
  }
  for (const tuple of ranges.recoveryWindows) {
    const turn = original.get(tuple[0]) ?? tuple[0];
    tuple[0] = assigned.get(turn + tuple[1]) ?? tuple[0];
  }
}

// Split only the validation view. Retain ledger aliases across the boundary.
// A later response still contributes unless a zero reset starts a separate
// sequence. Likewise, preserve earlier responses since the last recovery.
function afterRecovery(ranges, turnKeys, identities) {
  const resumed = new Set(), earlier = new Set();
  const selected = new Set(ranges.endpoints.map(([step]) => 'nori-usage:' + step));
  // A restored increment immediately before midnight can be the only
  // checkpoint for a selected response in this or another root.
  const calls = new Set();
  for (const [turn, kind, id] of turnKeys) {
    if (kind === 'call' && identities.has(id)) calls.add(turn);
  }
  for (const [step, turn] of ranges.contextSteps) {
    if (calls.has(turn)) selected.add('nori-usage:' + step);
  }
  for (const [turn, kind, id] of turnKeys) {
    if (kind === 'resumed' && selected.has(id)) resumed.add(turn);
    if (kind === 'earlier' && !identities.has(id)) earlier.add(turn + id);
  }
  if (!resumed.size) return { ranges, turnKeys, links: turnKeys };
  // Each recovery window ends at midnight. The intersection starts at
  // the latest recovery, even if a prefix copy stops after an older one.
  // A point matches exactly one disjoint block in each containing window.
  // Count shared blocks once per window to avoid scanning every copy for
  // each neighboring call or step.
  const windows = new Map();
  for (const [turn, id, packed] of ranges.recoveryWindows) {
    if (!selected.has(id)) continue;
    if (!windows.has(turn)) windows.set(turn, { count: 0, blocks: new Map() });
    const window = windows.get(turn);
    window.count++;
    for (const key of packedIds(unpackKeys(packed, 54))) {
      window.blocks.set(key, (window.blocks.get(key) ?? 0) + 1);
    }
  }
  for (const [turn, id, packed] of ranges.callWindows) {
    const window = windows.get(turn);
    if (!window || !earlier.has(turn + id)) continue;
    let matches = 0;
    for (const key of packedIds(unpackKeys(packed, 27))) matches += window.blocks.get(key) ?? 0;
    if (matches === window.count) earlier.delete(turn + id);
  }
  // The linked increment proves which sequence is active even if
  // neither side has a per-call record. Older steps cannot lend capacity,
  // and older calls cannot consume it. Keep their unfiltered ledger keys.
  const excluded = (turn, id) => resumed.has(turn) && earlier.has(turn + id);
  const links = turnKeys.filter(([turn, kind, id]) => !excluded(turn, id) ||
    (kind !== 'invalidAdjacentStep' && kind !== 'adjacentRecoveryStep'));
  return {
    links,
    turnKeys: links.filter(([turn, kind, id]) =>
      !excluded(turn, id) || (kind !== 'call' && kind !== 'step')),
    ranges: {
      ...ranges,
      contextSteps: ranges.contextSteps.filter(([step, turn]) => !excluded(turn, 'nori-usage:' + step)),
      // Rebuild these intervals from the retained endpoints. Source-local
      // projections can still include the old sequence's contributions.
      boundaries: ranges.boundaries.filter(([, , members]) => !members.some(([turn]) => resumed.has(turn))),
    },
  };
}

// Match on the physical primary transition, never on a turn or amount
// alone. A copy may supply the missing baseline for another copy's end.
// Apply exact differences only to the checkpoint itself. A mixed turn
// retains the difference as a constraint, not an inferred per-call split.
function reconcileEndpoints(ranges, turnKeys, identities, evidenceFor, reject) {
  const { endpoints, contextSteps, invalidSteps } = ranges;
  const joined = { reasoning: [], cached: [], writes: [], checkpoints: [], boundaries: [], subsetSteps: [], invalidTurns: new Set() };
  const selected = new Set(endpoints.map(([step]) => step));
  const byStep = new Map(), byTurn = new Map(), brokenBaselines = new Set();
  for (const [turn, kind, id] of turnKeys) {
    if (kind === 'invalidStep' || kind === 'invalidAdjacentStep') brokenBaselines.add(id);
    if (kind !== 'call' && kind !== 'step') continue;
    if (!byTurn.has(turn)) byTurn.set(turn, new Set());
    byTurn.get(turn).add(id);
  }
  function dispute(item) {
    disputeOwner(item);
    if (item.increment) disputeOwner(item.increment);
  }
  function disputeOwner(item) {
    if (!selected.has(item.step)) {
      // Copies can expose contradictory endpoints only after the join.
      // Select the affected calls after all neighboring owners are known.
      joined.invalidTurns.add(item.turn);
      return;
    }
    if (identities.has(item.rid)) reject(item.rid);
    else for (const id of byTurn.get(item.turn) ?? []) reject(id);
  }
  function combine(target, source) {
    let conflict = false;
    for (const [i, count] of source.entries()) {
      if (count == null) continue;
      if (target[i] != null && target[i] !== count) conflict = true;
      else target[i] = count;
    }
    return conflict;
  }
  for (const [step, turn, prior, input, output, start, end] of [...endpoints, ...contextSteps]) {
    if (!byStep.has(step)) byStep.set(step, { step, turn, prior, input, output, start: [], end: [], rid: 'nori-usage:' + step });
    const item = byStep.get(step);
    if (invalidSteps.has(step) || turn !== item.turn || input !== item.input || output !== item.output ||
        (prior && item.prior && prior !== item.prior)) item.invalid = true;
    item.prior ??= prior;
    if (combine(item.start, start)) item.invalid = item.invalidStart = true;
    if (item.observed && end.some((n, i) => (n == null) !== (item.end[i] == null))) item.supplemented = true;
    if (combine(item.end, end)) item.invalid = item.invalidEnd = true;
    item.observed = true;
  }
  // A file-local occurrence number cannot place a sparse copy on
  // either side of a reset. Include repeats at their own clocks, but
  // identify their owner before splicing them into the chain below.
  const occurrences = new Map(), supplements = [];
  for (const item of byStep.values()) {
    const at = ranges.endpointTimes.get(item.step), tag = ranges.totals.get(item.step);
    if (at == null || !tag) continue;
    const turn = ranges.sequenceTurns.get(item.turn) ?? item.turn;
    const stamp = turn + ':' + at + ':' + tag;
    const owner = item.input || item.output ? item.step : item.prior;
    if (!occurrences.has(stamp)) occurrences.set(stamp, owner);
    else if (occurrences.get(stamp) !== owner) occurrences.set(stamp, null);
    if (item.supplemented) supplements.push([stamp, item]);
  }
  for (const [stamp, item] of supplements) {
    if (!occurrences.get(stamp)) item.invalid = item.invalidEnd = true;
  }
  // A repeated snapshot can report a previously absent subset. Attach it
  // after the last increment, keeping the same successor when another
  // copy omits that repeat. It is evidence, never a separate legacy row.
  const repeats = [];
  for (const item of byStep.values()) {
    const prior = byStep.get(item.prior);
    if (!prior) continue;
    if (!item.input && !item.output) {
      // A later turn can repeat the same totals without owning any
      // charge. Keep the physical increment before splicing in repeats,
      // so a disputed copy also invalidates the row it describes.
      item.increment = prior;
      // A repeat closes the very same endpoint. One report suffices
      // even without a second repeat to supply the matching start.
      // Neighboring evidence is only a constraint on this receipt.
      const at = ranges.endpointTimes.get(item.step), start = ranges.endpointTimes.get(prior.step);
      if (!item.invalid && at != null && start != null && selected.has(item.step) && selected.has(prior.step) &&
          receiptDate.format(at) === receiptDate.format(start) && combine(prior.end, item.end)) {
        item.invalid = prior.invalid = prior.invalidEnd = true;
      }
      repeats.push(item);
      continue;
    }
    if (prior.next && prior.next !== item) prior.invalid = item.invalid = prior.next.invalid = true;
    prior.next = item;
  }
  for (const item of repeats) {
    const prior = byStep.get(item.prior);
    item.next = prior.next;
    if (item.next) item.next.prior = item.step;
    prior.next = item;
  }
  for (const item of byStep.values()) {
    if (item.prior && brokenBaselines.has('nori-usage:' + item.prior)) dispute(item);
    const prior = byStep.get(item.prior);
    if (!prior) continue;
    // The same endpoint closes one step and opens the next. A prefix
    // copy may dispute that endpoint without containing the next step.
    // Invalidate both uses, regardless of which copy was read first.
    if (combine(prior.end, item.start) || prior.invalidEnd || item.invalidStart) {
      prior.invalid = item.invalid = true;
    }
    item.start = prior.end;
  }
  // A known endpoint may be several increments away from its baseline.
  // Partition each sequence at the union of all known endpoints, once
  // per subset. Missing intermediate values never become priced counts.
  // The same turn can span a reset. Build its bounds from all sequences
  // before checking the sums attributed to that turn.
  const constraints = subsets.map(({ field }, i) => ({
    field, size: field === 'reasoning' ? 'output' : 'input', value: counts => counts[i],
    spans: new Map(), byTurn: new Map(), free: new Map(),
  }));
  const visited = new Set();
  for (const first of byStep.values()) {
    if (byStep.has(first.prior)) continue;
    const chain = [];
    for (let item = first; item && !visited.has(item); item = item.next) {
      visited.add(item);
      chain.push(item);
      // A zero increment can close a nonempty interval. It must connect
      // the selected turn to its predecessors without adding capacity.
      item.subsetStep = { turn: item.turn, input: item.input, output: item.output, selected: selected.has(item.step) };
      joined.subsetSteps.push(item.subsetStep);
      if (item.invalid) dispute(item);
    }
    // Both cache counters spend the same input. A pair of joined
    // endpoints can exceed that budget even if each column fits alone.
    let cacheStart = chain[0].start, prompt = 0;
    for (const item of chain) {
      prompt += item.input;
      const [, read, write] = item.end;
      if (read == null || write == null) continue;
      if (cacheStart[1] != null && cacheStart[2] != null &&
          read - cacheStart[1] + (write - cacheStart[2]) > prompt) {
        dispute(item);
        if (item.next) dispute(item.next);
      }
      cacheStart = item.end;
      prompt = 0;
    }
    for (const { field, value, size, spans, byTurn, free } of constraints) {
      let begin = 0, capacity = 0;
      for (const [j, item] of chain.entries()) {
        capacity += item[size];
        if (value(item.end) == null && j + 1 < chain.length) continue;
        const span = chain.slice(begin, j + 1), baseline = value(chain[begin].start);
        if (baseline == null || value(item.end) == null) {
          for (const part of span) free.set(part.turn, (free.get(part.turn) ?? 0) + part[size]);
        } else {
          const delta = value(item.end) - baseline;
          const inside = span.filter(part => selected.has(part.step));
          const broken = !Number.isSafeInteger(capacity) || delta < 0 || delta > capacity;
          if (broken || span.some(part => part.invalid)) {
            span.forEach(dispute);
            // Match journalDeltas: the next checkpoint restores the
            // baseline but cannot be charged against this broken endpoint.
            if (broken && item.next) dispute(item.next);
          } else {
            if (capacity) {
              const interval = { amount: delta }, parts = new Map();
              for (const part of span) {
                part.subsetStep[field] = interval;
                parts.set(part.turn, (parts.get(part.turn) ?? 0) + part[size]);
                if (!byTurn.has(part.turn)) byTurn.set(part.turn, new Set());
                byTurn.get(part.turn).add(interval);
              }
              spans.set(interval, { parts, selected: !!inside.length });
            }
            if (inside.length === span.length) {
              if (span.every(part => identities.has(part.rid))) {
                if (span.length === 1) {
                  const evidence = evidenceFor(item.rid);
                  if (!evidence || !mergeEvidence(evidence, { [field]: delta }) || resolveNative(evidence, {})) dispute(item);
                } else joined[field].push([delta, delta, span.map(part => part.rid)]);
              } else if (capacity) {
                joined.checkpoints.push([field, delta, delta, span.filter(part => part[size]).map(part => [part.step, part[size], part.turn])]);
              }
            }
          }
        }
        begin = j + 1;
        capacity = 0;
      }
    }
  }
  for (const { field, spans, byTurn, free } of constraints) {
    boundaryComponents(field, spans, byTurn, free, joined.boundaries);
  }
  for (const item of byStep.values()) if (!visited.has(item)) dispute(item);
  return joined;
}

function checkAllocations(allocations, reject) {
  // A checkpoint can explain a set of responses only once. A longer
  // journal may add both steps and calls, but cannot replace the calls
  // attributed to an identical set of transitions.
  const claims = allocations.map(([steps, ids]) => ({ steps: new Set(steps), ids: new Set(ids), related: [] }));
  const byStep = new Map(), disputed = new Set();
  for (const claim of claims.sort((a, b) => b.steps.size - a.steps.size)) {
    const previous = new Set();
    for (const key of claim.steps) {
      if (byStep.has(key)) previous.add(byStep.get(key));
      byStep.set(key, claim);
    }
    for (const prior of previous) {
      prior.related.push(claim);
      claim.related.push(prior);
      // Different partial views without a common full allocation cannot
      // establish which calls used the overlapping increments.
      if ((claim.steps.size === prior.steps.size && claim.ids.size !== prior.ids.size) ||
          ![...claim.steps].every(key => prior.steps.has(key)) ||
          ![...claim.ids].every(key => prior.ids.has(key))) {
        disputed.add(claim);
        disputed.add(prior);
      }
    }
  }
  for (const claim of disputed) {
    for (const id of claim.ids) reject(id);
    for (const related of claim.related) disputed.add(related);
  }
}

function boundaryBounds(evidence, field, size, unknownAllowed) {
  const { cached, writes } = evidence;
  if (field === 'cache') {
    const known = (cached ?? 0) + (writes ?? 0);
    return [known, unknownAllowed && (cached == null || writes == null) ? size ?? Infinity : known];
  }
  const other = field === 'reasoning' ? 0 : (field === 'cached' ? writes : cached) ?? 0;
  if (evidence[field] != null) return [evidence[field], evidence[field]];
  return [0, unknownAllowed || field === 'reasoning' ? Math.max(0, (size ?? Infinity) - other) : 0];
}

// A neighboring call without either primary count may spend its total
// on either side, but only once. Keep the five disjoint portions local
// to validation. A turn's calls and steps must agree on each subset sum.
// The same slack on both sides expresses equality using nonnegative sums.
function constrainSparseCalls(records, { read, write, reasoning, capacity, output }, upper, constraints) {
  // With no flexible total the subset bounds already account for the
  // available capacity of each call. Check the primary counts separately
  // so a missing subset cannot hide a primary overflow. Unused space is OK.
  if (records.every(c => c.total == null || c.input != null || c.output != null)) {
    let prompt = 0, generated = 0;
    for (const call of records) {
      prompt += call.input ?? (call.total != null ? call.total - call.output : (call.cached ?? 0) + (call.writes ?? 0));
      generated += call.output ?? (call.total != null ? call.total - call.input : call.reasoning ?? 0);
    }
    return prompt <= capacity && generated <= output;
  }
  const inputs = [], outputs = [], columns = [[], [], []];
  for (const call of records) {
    const r = upper.length, w = r + 1, t = r + 2, net = r + 3, other = r + 4;
    const prompt = call.input ?? capacity, generated = call.output ?? output;
    upper.push(prompt, prompt, generated, prompt, generated);
    inputs.push(r, w, net);
    outputs.push(t, other);
    for (const [i, value] of [call.cached, call.writes, call.reasoning].entries()) {
      columns[i].push(r + i);
      if (value != null) constraints.push([[r + i], value, value]);
    }
    if (call.input != null) constraints.push([[r, w, net], prompt, prompt]);
    if (call.output != null) constraints.push([[t, other], generated, generated]);
    if (call.total != null) constraints.push([[r, w, net, t, other], call.total, call.total]);
  }
  constraints.push([inputs, 0, capacity], [outputs, 0, output]);
  for (const [i, steps] of [read, write, reasoning].entries()) {
    const size = i === 2 ? output : capacity;
    const slack = upper.push(size) - 1;
    constraints.push([[...columns[i], slack], size, size], [[...steps, slack], size, size]);
  }
  return true;
}

// Each physical increment has a variable per subset. A checkpoint
// constrains one column across steps, and a turn constrains its calls.
// The two cache columns share the prompt. For linked neighboring calls,
// check both primary capacities and any connected reasoning intervals.
// The reader needs a feasibility proof, never an inferred billable split.
function checkSubsetSteps(steps, turnBounds, reject, linkedCalls) {
  const joint = !!linkedCalls;
  const fields = joint ? ['cached', 'writes', 'reasoning'] : ['cached', 'writes'];
  const byTurn = new Map(), byInterval = new Map();
  for (const step of steps) {
    if (!byTurn.has(step.turn)) byTurn.set(step.turn, []);
    byTurn.get(step.turn).push(step);
    for (const field of fields) {
      const interval = step[field];
      if (!interval) continue;
      if (!byInterval.has(interval)) byInterval.set(interval, new Set());
      byInterval.get(interval).add(step.turn);
    }
  }
  const seen = new Set();
  for (const first of steps) {
    if (!first.selected || seen.has(first.turn)) continue;
    const component = new Set([first.turn]), intervals = new Map();
    const upper = [], constraints = [], selected = new Set(), outside = new Set();
    const calls = new Map();
    for (const turn of component) {
      seen.add(turn);
      const read = [], write = [], reasoning = [];
      let capacity = 0, output = 0;
      for (const step of byTurn.get(turn)) {
        const r = upper.length, w = r + 1;
        upper.push(step.input, step.input);
        capacity += step.input;
        read.push(r);
        write.push(w);
        constraints.push([[r, w], 0, step.input]);
        if (joint) {
          reasoning.push(upper.length);
          upper.push(step.output);
          output += step.output;
        }
        for (const [index, field] of fields.entries()) {
          const span = step[field], variable = r + index;
          if (!span) continue;
          if (!intervals.has(span)) {
            for (const other of byInterval.get(span)) component.add(other);
            intervals.set(span, []);
          }
          intervals.get(span).push(variable);
        }
      }
      calls.set(turn, { read, write, reasoning, capacity, output });
    }
    if (joint ? ![...component].some(turn => linkedCalls.has(turn)) : !intervals.size) continue;
    for (const [span, terms] of intervals) constraints.push([terms, span.amount, span.amount]);
    let overflow = false;
    for (const [turn, { read, write, reasoning, capacity, output }] of calls) {
      constraints.push([read, ...turnBounds(turn, 'cached', capacity, new Set(), new Set())],
        [write, ...turnBounds(turn, 'writes', capacity, new Set(), new Set())],
        [[...read, ...write], ...turnBounds(turn, 'cache', capacity, selected, outside)]);
      if (!joint) continue;
      constraints.push([reasoning, ...turnBounds(turn, 'reasoning', output)]);
      if (linkedCalls.has(turn) && !constrainSparseCalls(linkedCalls.get(turn), calls.get(turn), upper, constraints)) {
        overflow = true;
      }
    }
    if (selected.size && (overflow || !feasibleSubsets(upper, constraints))) for (const id of selected) reject(id);
  }
}

// Narrow every variable against the remaining capacity of its peers.
// If several assignments survive, split one undecided range and recheck.
// Bound work on ambiguous or hostile inputs and refuse an unproven refresh.
function feasibleSubsets(upper, constraints) {
  let budget = Math.max(16384, upper.length * 512);
  // Large intervals often have many interchangeable prompts. Try to
  // satisfy every deficit in one pass before considering alternatives.
  // A successful witness respects all ceilings, including both columns
  // of every step. A failed attempt proves nothing.
  function witness(low, high) {
    const remaining = high.map((n, i) => n - low[i]);
    const links = low.map(() => []);
    const sums = constraints.map(([terms, min, max]) => {
      const group = { terms, min, max, sum: 0 };
      for (const i of terms) {
        group.sum += low[i];
        links[i].push(group);
      }
      return group;
    });
    for (const group of sums) {
      for (const i of group.terms) {
        if (group.sum >= group.min) break;
        let add = Math.min(remaining[i], group.min - group.sum);
        for (const other of links[i]) add = Math.min(add, other.max - other.sum);
        remaining[i] -= add;
        for (const other of links[i]) other.sum += add;
      }
      if (group.sum < group.min) return false;
    }
    return true;
  }
  function solve(low, high, depth) {
    if (depth > 64) return false;
    for (;;) {
      let changed = false, choice = -1;
      for (const [terms, min, max] of constraints) {
        if ((budget -= terms.length) < 0 || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) return false;
        let lo = 0, hi = 0;
        for (const i of terms) { lo += low[i]; hi += high[i]; }
        if (!Number.isSafeInteger(hi) || lo > max || hi < min) return false;
        for (const i of terms) {
          const a = Math.max(low[i], min - (hi - high[i]));
          const b = Math.min(high[i], max - (lo - low[i]));
          if (a > b) return false;
          if (a !== low[i] || b !== high[i]) changed = true;
          low[i] = a;
          high[i] = b;
          if (lo < min && b > a) choice = i;
        }
      }
      if (changed) continue;
      if (choice < 0 || (depth === 0 && witness(low, high))) return true;
      const mid = low[choice] + Math.floor((high[choice] - low[choice]) / 2);
      const left = high.slice();
      left[choice] = mid;
      if (solve(low.slice(), left, depth + 1)) return true;
      low[choice] = mid + 1;
      return solve(low, high, depth + 1);
    }
  }
  return solve(upper.map(() => 0), upper, 0);
}

function indexAdjacent(ranges) {
  const adjacent = new Map(), tagged = new Map();
  function observe(id, fragment, tag) {
    if (!adjacent.has(id)) adjacent.set(id, {});
    const prior = adjacent.get(id);
    if (fragment.conflict || !mergeEvidence(prior, fragment)) prior.conflict = true;
    // Missing model evidence can disprove a count but cannot supply a
    // priced split. Keep the provenance of each subset across copies.
    if (!tag) return;
    if (!tagged.has(id)) tagged.set(id, { tag });
    const known = tagged.get(id);
    if (known.tag !== tag || !mergeEvidence(known, fragment)) prior.conflict = true;
  }
  for (const [id, field, count, tag] of ranges.adjacent) observe(id, { [field]: count }, tag);
  for (const [id, input, output, total, conflict, writes1h, tag] of ranges.turnLimits) {
    observe(id, { input, output, total, conflict, writes1h }, tag);
  }
  return { adjacent, tagged };
}

function mergeAdjacentSubsets(current, { adjacent, tagged }, id, model) {
  if (adjacent.get(id)?.conflict) return false;
  const known = tagged.get(id);
  if (!known) return true;
  const expected = modelTag(id, model);
  if (!expected) return true;
  const { cached, writes, writes1h, reasoning, total } = known;
  return known.tag === expected && mergeEvidence(current, { cached, writes, writes1h, reasoning, total });
}

function reconcileAdjacent(neighbors, owners, identities, reject) {
  const { adjacent } = neighbors;
  // A sparse neighboring call can constrain a related interval. Check
  // everything known after joining copies, without demanding absent sides.
  for (const [id, evidence] of adjacent) {
    const identity = identities.get(owners.get(id) ?? id);
    const current = identity?.evidence;
    if (current) {
      // The same native response can straddle the reporting boundary even
      // without checkpoints. Check every known counter, but never let
      // neighboring evidence supply a missing primary count.
      identity.adjacent ??= {};
      const combined = { ...current };
      if (!mergeEvidence(identity.adjacent, evidence) || !mergeEvidence(combined, evidence) ||
          resolveNative(combined, {}) === 'conflict' || !mergeAdjacentSubsets(current, neighbors, id, identity.row.model)) {
        reject(id);
      }
      adjacent.delete(id);
      continue;
    }
    const minimum = (evidence.input ?? (evidence.cached ?? 0) + (evidence.writes ?? 0)) +
      (evidence.output ?? evidence.reasoning ?? 0);
    if (resolveNative(evidence, {}) === 'conflict' ||
        (evidence.total != null && minimum > evidence.total)) evidence.conflict = true;
  }
  return adjacent;
}

function checkBoundaries(ranges, joined, turnKeys, owners, identities, evidenceFor, reject, exporting, adjacent) {
  if (!ranges.boundaries.length && !joined.subsetSteps.length && !joined.boundaries.length && !joined.invalidTurns.size) return;
  const turns = new Map(), incomplete = new Set();
  // A selected tail can have been folded into a repeat. Its counts
  // constrain the actual increment in the joined view. The absence of
  // a billable row for the repeat does not make it a neighboring charge.
  const repeats = new Set();
  for (const [step, , prior, input, output] of ranges.endpoints) {
    if (prior && !input && !output) repeats.add('nori-usage:' + step);
  }
  for (const [turn, kind, key] of turnKeys) {
    if (kind === 'incomplete') incomplete.add(turn);
    if (kind !== 'call' && kind !== 'step') continue;
    if (kind === 'step' && repeats.has(key) && !identities.has(key) && !owners.has(key)) continue;
    if (!turns.has(turn)) turns.set(turn, { call: new Set(), step: new Set() });
    const id = owners.get(key) ?? key;
    turns.get(turn)[kind].add(id);
    if (kind === 'call' && !identities.has(id)) turns.get(turn).outsideCall = true;
  }
  function turnBounds(turn, field, capacity, selected = new Set(), outside = new Set()) {
    const group = turns.get(turn);
    const ids = group?.call.size ? group.call : group?.step;
    let min = 0, max = ids ? 0 : Infinity, unavailable = 0;
    for (const id of ids ?? []) {
      const current = identities.has(id);
      const target = current ? selected : outside;
      if (target.has(id)) { max = -Infinity; continue; }
      target.add(id);
      const evidence = (current ? evidenceFor(id) : adjacent.get(id)) ?? {};
      const { input, output, total, uncached, cached = 0, writes = 0, reasoning = 0 } = evidence;
      const prompt = input ?? (uncached == null ? null : uncached + cached + writes);
      // An explicit total bounds a missing side. Never supply an inferred
      // primary count to the receipt, identity join or pricing path.
      const inputLimit = prompt ?? (total == null ? null : total - (output ?? reasoning));
      const outputLimit = output ?? (total == null ? null : total - (prompt ?? cached + writes));
      const size = field === 'reasoning' ? outputLimit : inputLimit;
      const [low, high] = boundaryBounds(evidence, field, size, !current || exporting);
      if (!current && evidence.conflict) max = -Infinity;
      min += low;
      if (max !== -Infinity) max += high;
      // When either side is explicit, a stated total fixes the capacity
      // unavailable to sibling calls. A total alone fixes only the sum.
      if ((prompt != null || output != null) && size != null) unavailable += Math.max(0, size - high);
      else if (field === 'cached') unavailable += writes;
      else if (field === 'writes') unavailable += cached;
    }
    // Calls supply constraints even when every one belongs to another
    // day. Keep this day's fallback steps as rejection targets without
    // adding their counts to those calls a second time.
    if (group?.call.size) for (const id of group.step) if (identities.has(id)) selected.add(id);
    return incomplete.has(turn) ? [1, 0] : [min, Math.min(max, capacity - unavailable)];
  }
  // The selected side may contain only calls. In that direction a
  // neighboring step is still evidence for a selected turn, never a row.
  function selectedCallsOnly(turn) {
    const group = turns.get(turn);
    return group?.call.size && !group.outsideCall;
  }
  for (const turn of joined.invalidTurns) {
    if (selectedCallsOnly(turn)) for (const id of turns.get(turn).call) reject(id);
  }
  const linkedCalls = new Map(), adjacentSteps = new Set();
  const steps = joined.subsetSteps.map(step => {
    if (step.selected) return step;
    adjacentSteps.add(step.turn);
    // If an outside call also exists, its own step need not cover a
    // different selected response. Only a linked interval can connect them.
    return selectedCallsOnly(step.turn) ? { ...step, selected: true } : step;
  });
  checkSubsetSteps(steps, turnBounds, reject);
  for (const [turn, { call }] of turns) {
    const ids = [...call];
    if (!ids.length || (!adjacentSteps.has(turn) && !ids.some(id => adjacent.has(id)))) continue;
    linkedCalls.set(turn, ids.map(id => {
      if (!identities.has(id)) return adjacent.get(id) ?? {};
      const record = evidenceFor(id) ?? {};
      const cached = record.cached ?? (exporting ? undefined : 0);
      const writes = record.writes ?? (exporting ? undefined : 0);
      const input = record.input ?? (record.uncached == null ? null : record.uncached + (cached ?? 0) + (writes ?? 0));
      return { ...record, input, cached, writes };
    }));
  }
  if (linkedCalls.size) checkSubsetSteps(steps, turnBounds, reject, linkedCalls);
  const relevant = new Set(steps.filter(step => step.selected).map(step => step.turn));
  // A file can close a sequence with a reset but contain only a prefix
  // of its increments. Count each aligned physical step once, even when
  // several files repeat that prefix.
  const totals = new Map();
  for (const { turn, input, output } of steps) {
    if (!totals.has(turn)) totals.set(turn, { input: 0, output: 0 });
    const total = totals.get(turn);
    total.input += input;
    total.output += output;
  }
  for (const source of [ranges.boundaries, joined.boundaries]) for (const [field, limits, members] of source) {
    // Narrowing a wider export can move a whole interval and its calls
    // outside the receipt. Do not apply it to an independent response.
    if (source === ranges.boundaries && members.every(([turn]) => adjacentSteps.has(turn) && !relevant.has(turn))) continue;
    const selected = new Set(), outside = new Set(), groups = new Map();
    const capacity = new Map(members);
    for (const [, parts] of limits) for (const [turn, n] of parts) capacity.set(turn, capacity.get(turn) + n);
    for (const [turn, free] of members) {
      // Keep this file's interval amounts fixed. Calls may also use the
      // other increments, whose subsets are checked in the joined view.
      const local = capacity.get(turn);
      const total = totals.get(turn)?.[field === 'reasoning' ? 'output' : 'input'] ?? 0;
      const extra = source === ranges.boundaries ? Math.max(0, total - local) : 0;
      const [min, max] = turnBounds(turn, field, local + extra, selected, outside);
      const spans = new Map();
      if (free + extra) spans.set({}, free + extra);
      groups.set(turn, { bounds: { min, max, spans } });
    }
    // A single source can contain just a prefix of the turn. Only the
    // joined intervals can validate all selected calls in that case.
    if (!selected.size || (!outside.size && source !== joined.boundaries)) continue;
    const intervals = limits.map(([amount, parts]) => {
      const span = { amount, capacity: 0 };
      for (const [key, n] of parts) {
        span.capacity += n;
        groups.get(key).bounds.spans.set(span, n);
      }
      return span;
    });
    if (!fitsSubsets([...groups.values()], intervals)) for (const id of selected) reject(id);
  }
}

// Mixed turns can interleave. Comparing only their projected sums loses
// the original checkpoint order. Keep the interval over physical increments
// as well, using opaque transition and turn IDs. No neighboring counters,
// timestamps or raw thread IDs enter the export.
function checkpointRanges(turns, { field, capacity }, bounds, target) {
  const intervals = new Map();
  for (const { checkpoints } of turns.values()) for (const item of checkpoints) {
    const span = item.spans?.[field], time = Date.parse(item.t);
    if (span?.amount == null || !item.usage?.[capacity] || time < bounds.start || time >= bounds.end) continue;
    if (!intervals.has(span)) intervals.set(span, []);
    intervals.get(span).push(item);
  }
  for (const [span, items] of intervals) {
    if (!items.some(item => turns.get(turnKey(item)).calls.length)) continue;
    const steps = items.sort((a, b) => a.order - b.order).map(item =>
      [hash(checkpointIdentity(item)), item.usage[capacity], turnKey(item)]);
    const size = steps.reduce((sum, step) => sum + step[1], 0);
    target.push([field, Math.max(0, span.amount - (span.capacity - size)), Math.min(size, span.amount), steps]);
  }
}

// Copies can close the same cumulative sequence at different positions.
// Split it at the union of reported endpoints before allocating any subset
// to turns. For example, totals at [A] and [A,B] fix B's contribution.
// A turn may span several such intervals, so check them in one flow.
function jointCheckpoints(steps, limits, affected, evidenceFor, field, exporting, disputed) {
  for (const [low, high, keys] of limits) {
    const first = steps.get(keys[0]);
    (first.ends ??= []).push({ last: steps.get(keys.at(-1)), low, high });
    for (let i = 1; i < keys.length; i++) {
      const left = steps.get(keys[i - 1]), right = steps.get(keys[i]);
      if ((left.next && left.next !== right) || (right.prev && right.prev !== left)) {
        disputed.add(left.turn);
        disputed.add(right.turn);
      }
      left.next = right;
      right.prev = left;
    }
  }
  const groups = new Map(), chains = [], visited = new Set();
  for (const first of steps.values()) {
    if (first.prev) continue;
    const chain = [];
    for (let step = first; step && !visited.has(step); step = step.next) {
      visited.add(step);
      chain.push(step);
    }
    chains.push(chain);
    let start = 0, lower = 0, upper = 0;
    for (const [i, step] of chain.entries()) {
      for (const { last, low, high } of step.ends ?? []) {
        // Only a known boundary gives an absolute prefix. Windows clipped
        // by the receipt can have a range of starting offsets.
        if (start !== i) continue;
        last.low = Math.max(last.low ?? 0, lower + low);
        last.high = Math.min(last.high ?? Infinity, upper + high);
      }
      if (step.low == null) continue;
      const min = Math.max(0, step.low - upper), max = step.high - lower;
      if (max < min || !Number.isSafeInteger(step.high)) {
        disputed.add(step.turn);
        break;
      }
      const span = { amount: max, capacity: max - min };
      for (let j = start; j <= i; j++) {
        const { output, turn } = chain[j];
        span.capacity += output;
        if (!groups.has(turn)) groups.set(turn, { relevant: true, size: 0, bounds: { min: 0, max: 0, spans: new Map() } });
        const group = groups.get(turn), spans = group.bounds.spans;
        group.size += output;
        spans.set(span, (spans.get(span) ?? 0) + output);
      }
      start = i + 1;
      lower = step.low;
      upper = step.high;
    }
  }
  for (const step of steps.values()) if (!visited.has(step)) disputed.add(step.turn);
  for (const [turn, group] of groups) {
    let size = 0;
    for (const id of affected.get(turn) ?? []) {
      const evidence = evidenceFor(id) ?? {}, row = {};
      if (resolveNative(evidence, row)) continue;
      const [min, max] = subsetBounds(evidence, field, exporting);
      group.bounds.min += min;
      group.bounds.max += max;
      size += field === 'reasoning' ? row.out : row.in + row.cache_read + row.cache_write;
    }
    // Unconstrained steps in this turn can satisfy part of its minimum.
    // If the calls and checkpoints straddle a receipt boundary, leave room
    // for the excluded calls. The projected receipt ranges constrain them.
    if (size > group.size) group.bounds.spans.set({}, size - group.size);
    else group.bounds.max += group.size - size;
  }
  reconcileGroups(groups);
  for (const [turn, group] of groups) if (group.disputed) disputed.add(turn);
  for (const chain of chains) {
    if (chain.some(item => disputed.has(item.turn))) for (const item of chain) disputed.add(item.turn);
  }
}

// Reuse the interval solver on physical steps. Counts from one copy can
// bound a different copy even when neither reports the other's endpoint.
// A disputed step invalidates the turns in its connected interval only.
function checkCheckpoints(checkpoints, turnKeys, owners, identities, conflict, evidenceFor, exporting) {
  if (!checkpoints.length) return;
  const affected = new Map();
  for (const [turn, kind, key] of turnKeys) {
    if (kind !== 'call' && kind !== 'step') continue;
    const id = owners.get(key) ?? key;
    if (!identities.has(id)) continue;
    if (!affected.has(turn)) affected.set(turn, new Set());
    affected.get(turn).add(id);
  }
  for (const { field } of subsets) {
    const steps = new Map(), limits = [], disputed = new Set();
    for (const [name, low, high, parts] of checkpoints) {
      if (name !== field) continue;
      const keys = [];
      for (const [key, size, turn] of parts) {
        if (!steps.has(key)) steps.set(key, { output: size, turn });
        const prior = steps.get(key);
        if (prior.output !== size || prior.turn !== turn) {
          disputed.add(prior.turn);
          disputed.add(turn);
        }
        keys.push(key);
      }
      limits.push([low, high, keys]);
    }
    // Each subset has already been converted to a capacity here. No
    // individual call is assigned an inferred count by this check.
    checkRanges(limits, new Map(), steps, key => steps.get(key), conflict);
    for (const step of steps.values()) if (step.disputed) disputed.add(step.turn);
    jointCheckpoints(steps, limits, affected, evidenceFor, field, exporting, disputed);
    for (const turn of disputed) for (const id of affected.get(turn) ?? []) {
      const identity = identities.get(id);
      identity.disputed = true;
      if (identity.entry) conflict(identity.entry);
    }
  }
}

// Express every interval as bounds on the difference between cumulative
// reasoning before and after it. Copies share both endpoints of a step.
// The resulting difference constraints are feasible iff there is no
// negative cycle. No implied value is ever written to an accounting row.
function checkRanges(ranges, owners, identities, evidenceFor, conflict, field = 'reasoning', exporting = false) {
  const steps = new Map();
  function constrain(from, to, low, high) {
    from.edges.push([to, high]);
    to.edges.push([from, -low]);
  }
  function step(key) {
    const id = owners.get(key) ?? key;
    if (!steps.has(id)) {
      const evidence = evidenceFor(id) ?? {};
      const [min, max] = subsetBounds(evidence, field, exporting);
      const rank = steps.size * 2;
      const before = { id, rank, edges: [] }, after = { id, rank: rank + 1, edges: [] };
      constrain(before, after, min, max);
      steps.set(id, { before, after });
    }
    return steps.get(id);
  }
  for (const [low, high, keys] of ranges) {
    const ordered = keys.map(step);
    for (let i = 1; i < ordered.length; i++) {
      constrain(ordered[i - 1].after, ordered[i].before, 0, 0);
    }
    constrain(ordered[0].before, ordered.at(-1).after, low,
      new Set(ordered).size === ordered.length ? high : -1);
  }
  // Isolate failures to the connected steps and keep unrelated calls visible.
  const seen = new Set();
  for (const { before } of steps.values()) {
    if (seen.has(before)) continue;
    const component = new Set([before]);
    for (const node of component) {
      seen.add(node);
      for (const [next] of node.edges) component.add(next);
    }
    if (feasibleRanges(component)) continue;
    for (const id of new Set([...component].map(node => node.id))) {
      const identity = identities.get(id);
      if (!identity) continue;
      identity.disputed = true;
      if (identity.entry) conflict(identity.entry);
    }
  }
}

// Queue-based Bellman-Ford with an implicit zero-cost source. Keep the
// work bounded for untrusted imports and fail closed on arithmetic overflow.
function feasibleRanges(nodes) {
  // Lower bounds propagate toward the beginning of a journal. Visit the
  // newest endpoints first to avoid replaying long, fully reported spans.
  const queue = new Set([...nodes].sort((a, b) => b.rank - a.rank));
  let remaining = Math.max(1000, nodes.size * 128);
  for (const node of queue) {
    queue.delete(node);
    for (const [next, weight] of node.edges) {
      const distance = (node.distance ?? 0) + weight;
      if (distance >= (next.distance ?? 0)) continue;
      next.depth = (node.depth ?? 0) + 1;
      if (next.depth >= nodes.size || !Number.isSafeInteger(distance) || --remaining < 0) return false;
      next.distance = distance;
      queue.add(next);
    }
  }
  return true;
}

// A busy journal repeats opaque steps in several validation lists. Keep
// rows, ownership, coverage and interval in the original envelope. Only
// compress projected validation arrays, never the original journal.
const constraintFields = new Set([
  ...subsets.map(s => s.property), 'sharedLimits', 'checkpointRanges', 'endpoints', 'contextSteps',
  'resetPairs', 'ledgerResets', 'ledgerLinks', 'ledgerGuards', 'repeats', 'allocations', 'adjacent', 'boundaries', 'turnLimits', 'explicitTotals', 'callWindows', 'origins',
  'recoveryWindows', 'sequences', 'turnKeys', 'inclusiveInputs', 'datedCallWindows', 'resetWindows', 'stepWindows',
]);
function packConstraints(metadata) {
  const lists = Object.fromEntries(Object.entries(metadata).filter(([key]) => constraintFields.has(key)));
  const raw = Buffer.from(JSON.stringify(lists));
  if (raw.length < 1024 * 1024) return;
  if (raw.length > MAX_FILE) throw Error();
  // A call and its supporting step can be several MiB apart in the
  // projection. Let Zstandard reuse their blocks without reordering them.
  const packed = zstdCompressSync(raw, { params: { [zlibConstants.ZSTD_c_windowLog]: 23 } }).toString('base64');
  if (packed.length >= raw.length) return;
  for (const key of Object.keys(lists)) delete metadata[key];
  metadata.packedConstraints = [raw.length, hash(raw), packed];
}
function unpackConstraints(value) {
  const tuple = value.packedConstraints;
  if (tuple === undefined) return;
  if (!Array.isArray(tuple) || tuple.length !== 3) throw Error();
  const [size, digest, packed] = tuple;
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE ||
      typeof packed !== 'string' || !packed.length || packed.length >= size) throw Error();
  const bytes = Buffer.from(packed, 'base64');
  if (bytes.toString('base64') !== packed) throw Error();
  const raw = zstdDecompressSync(bytes, { maxOutputLength: size });
  if (raw.length !== size || hash(raw) !== digest) throw Error();
  const lists = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  if (!lists || typeof lists !== 'object' || !Object.keys(lists).length) throw Error();
  for (const [key, list] of Object.entries(lists)) {
    if (!constraintFields.has(key) || Object.hasOwn(value, key) || !Array.isArray(list)) throw Error();
    value[key] = list;
  }
}

// The exporter writes one window per neighboring observation, in call
// order. An earlier marker immediately precedes its call and shares it.
// Keep the queues local to one file so copies cannot exchange windows.
function indexCallWindows(windows) {
  const byId = new Map();
  for (let i = windows.length - 1; i >= 0; i--) {
    const [turn, id] = windows[i], key = turn + id;
    if (!byId.has(key)) byId.set(key, []);
    byId.get(key).push(windows[i]);
  }
  return (turn, kind, id) => {
    const queue = byId.get(turn + id);
    return kind === 'earlier' ? queue?.at(-1) : queue?.pop();
  };
}

// A dated call can fall in the private part of another file's reset
// interval. Keep its block match local to the reference and out of the
// per-call accounting evidence.
function bindDatedWindow(ranges, key, observation) {
  const [turn, kind, id] = key;
  const window = [turn, id, observation.packed];
  // Narrowing creates one earlier marker for each preceding call in
  // the receipt's lookback. Its time must also pass the recovery test.
  // Distant ledger guards have no marker and cannot supply usage.
  const windows = kind === 'earlier' ? ranges.callWindows : ranges.guards.callWindows;
  windows.push(window);
  ranges.referenceWindows.set(key, window);
}

// A daily selection can be triggered by an unrelated turn in this file.
// A different file may still need the original times to align resets,
// or omitted identities to reject duplicates. Never use outer counts.
function retainWindowKeys(outer, receiptDays, selected, bounds, ranges, windowTimes, dated) {
  const { guards } = ranges;
  const stepTimes = new Map();
  // A checkpoint can be billable only in a day selection. Its stable
  // identity still belongs to the enclosing interval's reset sequence.
  for (const view of [outer, ...receiptDays]) for (const row of view.rows) {
    const ms = Date.parse(row.t);
    if (!isUsageKey(row.rid) || !Number.isFinite(ms)) throw Error();
    stepTimes.set(row.rid, ms);
  }
  // Neighbors outside the export have no timestamp or row. Compare
  // identity inventories instead of treating missing times as absent usage.
  const retained = new Set();
  if (selected) {
    for (const [, kind, id] of selected.turnKeys ?? []) if (kind === 'call' || kind === 'step') retained.add(id);
    for (const list of [selected.endpoints, selected.contextSteps]) {
      for (const [step] of list ?? []) retained.add('nori-usage:' + step);
    }
  }
  const opaque = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
  const { turnKeys = [], sequences = [], endpoints = [], contextSteps = [], callWindows = [] } = outer;
  if (![turnKeys, sequences, endpoints, contextSteps, callWindows].every(Array.isArray) ||
      turnKeys.length > MAX_ROWS || callWindows.length > MAX_ROWS || sequences.length > MAX_ROWS ||
      endpoints.length > MAX_ROWS * 3 || contextSteps.length > MAX_ROWS * 3) throw Error();
  for (const [turn, key, low, high, earlier, later] of sequences) {
    if (!opaque(turn) || !opaque(key) || ((low !== null || high !== null) &&
        (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) || low >= high))) throw Error();
    if (earlier !== null) unpackKeys(earlier, 54);
    if (later !== null) unpackKeys(later, 54);
    guards.sequences.push([turn, key, low, high, earlier, later]);
  }
  // Match a private daily reference to its own in-range observation.
  // The same RID can occur on both sides of a reset, even in one file.
  const visible = new Map();
  for (const [key, { packed, ms }] of dated) visible.set(key[2] + packed, ms);
  const takeWindow = indexCallWindows(callWindows);
  for (const window of callWindows) {
    const [turn, id, packed] = window;
    if (!opaque(turn) || !isUsageKey(id) || unpackKeys(packed, 27).length !== 27 * 32) throw Error();
    guards.callWindows.push(window);
  }
  for (const window of selected?.callWindows ?? []) {
    const [, id, packed] = window;
    const ms = visible.get(id + packed);
    if (ms == null) retained.add(id + packed);
    else if (ms >= bounds.start - 25 * 3600000 && ms < bounds.end + 25 * 3600000 &&
        (ms < bounds.start || ms >= bounds.end)) windowTimes.set(window, ms);
  }
  function retain(reference) {
    const [turn, kind, id] = reference;
    const observation = dated.get(reference);
    const window = !observation && kind === 'call' && takeWindow(turn, kind, id);
    if (kind === 'call' && !observation && !window) throw Error();
    // Checkpoint IDs include the time. Response IDs do not.
    const ms = kind === 'step' ? stepTimes.get(id) : observation?.ms;
    if (ms == null) {
      if (!selected || retained.has(window ? id + window[2] : id)) return;
    } else if (ms >= bounds.start - 25 * 3600000 && ms < bounds.end + 25 * 3600000) {
      return;
    }
    if (!opaque(turn) || !isUsageKey(id)) throw Error();
    const key = [turn, kind, id];
    guards.keys.push(key);
    if (ms != null) ranges.referenceTimes.set(key, ms);
    if (window) ranges.referenceWindows.set(key, window);
    else if (observation) bindDatedWindow(ranges, key, observation);
  }
  for (const list of [endpoints, contextSteps]) for (const [step, turn, , input, output] of list) {
    if (!opaque(step) || !opaque(turn)) throw Error();
    guards.endpoints.push([step, turn]);
    if (input || output) retain([turn, 'step', 'nori-usage:' + step]);
  }
  for (const key of turnKeys) {
    if (key[1] === 'call' || key[1] === 'step') retain(key);
  }
}

// Resolve ownership once for all imports. A checkpoint or call may be
// visible in the daily view while only its enclosing export saw the reset.
// The extra tuples participate in assignment only, never in pricing.
function alignWindowKeys(ranges, turnKeys) {
  const { guards } = ranges;
  if (!guards.sequences.length && !ranges.sequences.length) return;
  assignSequences({
    ...ranges,
    sequences: [...ranges.sequences, ...guards.sequences],
    endpoints: [...ranges.endpoints, ...guards.endpoints],
    callWindows: [...ranges.callWindows, ...guards.callWindows],
  }, [...turnKeys, ...guards.keys]);
}

function checkDistantKeys(ranges, turnKeys, identities, reject, priorKeys, interval) {
  const { guards } = ranges;
  if (!guards.keys.length) return;
  const opposite = new Set(guards.keys.map(([turn, kind]) => turn + (kind === 'call' ? 'step' : 'call')));
  const localSteps = new Set(), localCalls = new Set();
  for (const [turn, kind, id] of turnKeys) {
    if (kind === 'step') localSteps.add(turn);
    if (kind === 'call') localCalls.add(turn + id);
    if (identities.has(id) && opposite.has(turn + kind)) reject(id);
  }
  // Resets separate the counters, but a response ID still names the
  // same ledger entry in every sequence. Do not let a remote copy hide
  // a prior charge under either the call ID or a checkpoint alias.
  const { queryStart, queryEnd } = nativeQueryWindow(interval);
  for (const key of guards.keys) {
    const [turn, kind, id] = key;
    if (kind !== 'call') continue;
    // A visible checkpoint can still lack its call if only the copy
    // across a reset survived narrowing. Its old keys were not linked.
    const unlinked = localSteps.has(turn) && !localCalls.has(turn + id);
    if (identities.has(id) && (opposite.has(turn + 'call') || unlinked)) reject(id);
    const ms = ranges.referenceTimes.get(key);
    if (ms >= queryStart && ms < queryEnd) continue;
    for (const target of priorKeys.get(id) ?? []) reject(target);
  }
}

async function collectImport(source, bounds, now, accept, { priorKeys, turnKeys, ranges }) {
  const entry = sourceEntry(source, 'protected-export');
  try {
    if (!Number.isSafeInteger(source.expectedUid) || !Number.isFinite(source.maxAgeHours) || source.maxAgeHours <= 0) throw new Error('Import requires owner and freshness bounds');
    const contents = (await stableFile(source.path, { expectedUid: source.expectedUid, privateMode: true })).toString('utf8');
    let value = JSON.parse(contents);
    const exported = Date.parse(value.exportedAt);
    let interval = validateBounds(value.interval);
    if (value.schemaVersion !== 1 || value.sourceId !== source.id || !Number.isFinite(exported) || exported > now + 60_000 || now - exported > source.maxAgeHours * 3_600_000 || interval.start > bounds.start || interval.end < bounds.end || !Array.isArray(value.rows) || value.rows.length > MAX_ROWS) throw new Error('Stale or incomplete source export');
    let enclosing;
    if (value.receiptDays !== undefined || value.receiptDigest !== undefined) {
      const { receiptDays, receiptDigest, ...outer } = value;
      if (!Array.isArray(receiptDays) || receiptDays.length > MAX_RECEIPT_DAYS ||
          hash(JSON.stringify([outer, receiptDays])) !== receiptDigest) throw Error();
      const dates = new Set();
      for (const day of receiptDays) {
        const span = validateBounds(day.interval);
        const date = receiptDate.format(span.start);
        const expected = receiptWindow(date);
        if (dates.has(date) || span.start < interval.start || span.end > interval.end ||
            day.interval.start !== expected.start || day.interval.end !== expected.end ||
            !Array.isArray(day.rows) || day.rows.length > MAX_ROWS) throw Error();
        dates.add(date);
        if (span.start === bounds.start && span.end === bounds.end) value = day;
      }
      if (interval.start !== bounds.start || interval.end !== bounds.end) {
        enclosing = { outer, receiptDays };
      }
      interval = validateBounds(value.interval);
    }
    if (!value.coverage?.complete) issue(entry, 'Exporter reported incomplete coverage');
    unpackConstraints(value);
    // Different files can place copies of the same response on opposite
    // sides of a reset. Bind each time to its reference, not the
    // response ID shared by those files.
    const windowTimes = new WeakMap(), dated = new Map();
    const parent = enclosing?.outer ?? value;
    if (parent !== value) unpackConstraints(parent);
    if (parent.stepWindows !== undefined) {
      if (!Array.isArray(parent.stepWindows) || parent.stepWindows.length > MAX_ROWS * 3) throw Error();
      const known = new Set([...(parent.endpoints ?? []), ...(parent.contextSteps ?? [])].map(tuple => tuple[0]));
      for (const pair of parent.stepWindows) {
        if (!Array.isArray(pair) || pair.length !== 2 || !known.delete(pair[0]) ||
            unpackKeys(pair[1], 27).length !== 27 * 32) throw Error();
        const [step, packed] = pair;
        if (ranges.stepWindows.has(step) && ranges.stepWindows.get(step) !== packed) throw Error();
        ranges.stepWindows.set(step, packed);
      }
    }
    if (parent.resetWindows !== undefined) {
      if (!Array.isArray(parent.resetWindows) || parent.resetWindows.length > MAX_ROWS) throw Error();
      const known = new Set((parent.sequences ?? []).map(tuple => tuple[1]));
      for (const pair of parent.resetWindows) {
        if (!Array.isArray(pair) || pair.length !== 2 || !known.has(pair[0]) ||
            unpackKeys(pair[1], 27).length !== 27 * 32) throw Error();
        ranges.resetWindows.push(pair);
      }
    }
    if (parent.datedCallWindows !== undefined) {
      const windows = parent.datedCallWindows;
      const span = validateBounds(parent.interval);
      if (!Array.isArray(windows) || windows.length > MAX_ROWS || !Array.isArray(parent.turnKeys)) throw Error();
      for (const tuple of windows) {
        if (!Array.isArray(tuple) || tuple.length !== 3) throw Error();
        const [index, packed, ms] = tuple;
        const key = parent.turnKeys[index];
        if (!Number.isSafeInteger(index) || !Array.isArray(key) || key[1] !== 'call' || !isUsageKey(key[2]) ||
            dated.has(key) || !Number.isSafeInteger(ms) || ms < span.start || ms >= span.end ||
            unpackKeys(packed, 27).length !== 27 * 32) throw Error();
        dated.set(key, { packed, ms });
      }
    }
    function addTurn(turn, kind, rid, observation, window) {
      const key = [turn, kind, rid];
      turnKeys.push(key);
      if (window) ranges.referenceWindows.set(key, window);
      else if (observation && !current.has(rid)) bindDatedWindow(ranges, key, observation);
      const ms = window ? windowTimes.get(window) : observation?.ms ?? Date.parse(exportedRows.get(rid)?.t);
      if (Number.isFinite(ms)) ranges.referenceTimes.set(key, ms);
      return key;
    }
    if (enclosing) {
      const { outer, receiptDays } = enclosing;
      retainWindowKeys(outer, receiptDays, value.receiptDays ? null : value, bounds, ranges, windowTimes, dated);
    }
    // Optional version-one metadata. Old exports have no aliases. Neither
    // the ledger nor an individual exported row receives extra fields.
    const turns = value.turnKeys === undefined ? [] : value.turnKeys;
    if (!Array.isArray(turns) || turns.length > MAX_ROWS || !turns.every(pair =>
      Array.isArray(pair) && pair.length === 3 && typeof pair[0] === 'string' && /^[a-f0-9]{64}$/.test(pair[0]) &&
      ['call', 'step', 'prior', 'incomplete', 'invalidStep', 'invalidAdjacentStep', 'recoveryStep', 'adjacentRecoveryStep', 'resumed', 'earlier', 'continued'].includes(pair[1]) && typeof pair[2] === 'string' && /^nori-usage:[a-f0-9]{64}$/.test(pair[2]))) {
      throw new Error('Invalid turn inventory');
    }
    for (const [name, kind, limit] of [['callWindows', 'call', 27], ['recoveryWindows', 'resumed', 54]]) {
      const tuples = value[name] === undefined ? [] : value[name];
      if (!Array.isArray(tuples) || tuples.length > MAX_ROWS) throw Error();
      const markers = new Set(turns.filter(([, k]) => k === kind || (kind === 'call' && k === 'continued'))
        .map(([turn, , id]) => turn + id));
      const supplied = new Set();
      for (const tuple of tuples) {
        if (!Array.isArray(tuple) || tuple.length !== 3 || typeof tuple[0] !== 'string' ||
            !/^[a-f0-9]{64}$/.test(tuple[0]) || !isUsageKey(tuple[1]) || !markers.has(tuple[0] + tuple[1])) throw Error();
        const bytes = unpackKeys(tuple[2], limit);
        if (name === 'callWindows' && bytes.length !== limit * 32) throw Error();
        supplied.add(tuple[0] + tuple[1]);
        ranges[name].push(tuple);
      }
      for (const [turn, type, id] of turns) {
        if ((name === 'callWindows' ? type === 'earlier' || type === 'continued' : type === kind) &&
            markers.has(turn + id) && !supplied.has(turn + id)) throw Error();
      }
    }
    const takeWindow = indexCallWindows(value.callWindows ?? []);
    if (value.sequences !== undefined) {
      if (!Array.isArray(value.sequences) || value.sequences.length > MAX_ROWS) throw Error();
      const opaque = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
      for (const tuple of value.sequences) {
        if (!Array.isArray(tuple) || tuple.length !== 6) throw Error();
        const [turn, key, low, high, earlier, later] = tuple;
        if (!opaque(turn) || !opaque(key) || turn === key) throw Error();
        if ((low !== null || high !== null) && (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) ||
            low >= high || low < interval.start || high > interval.end)) throw Error();
        if (earlier !== null) unpackKeys(earlier, 54);
        if (later !== null) unpackKeys(later, 54);
        ranges.sequences.push(tuple);
      }
    }
    const pairs = value.checkpointKeys === undefined ? [] : value.checkpointKeys;
    if (!Array.isArray(pairs) || pairs.length > MAX_ROWS * 2) throw new Error('Invalid checkpoint inventory');
    if (value.priorGroups !== undefined) {
      if (!Array.isArray(value.priorGroups) || value.priorGroups.length > MAX_ROWS) throw Error();
      const stepTurns = new Set(turns.filter(([, kind]) => kind === 'step').flatMap(([turn, , id]) => [turn, id]));
      for (const pair of value.priorGroups) {
        if (!Array.isArray(pair) || pair.length !== 2 || !stepTurns.has(pair[0])) throw Error();
        unpackKeys(pair[1], 243);
        ranges.priorGroups.push(pair);
      }
    }
    if (value.checkpointGroups !== undefined) {
      if (!Array.isArray(value.checkpointGroups) || value.checkpointGroups.length > MAX_ROWS) throw Error();
      for (const pair of value.checkpointGroups) {
        if (!Array.isArray(pair) || pair.length !== 2 || !isUsageKey(pair[0])) throw Error();
        const bytes = unpackKeys(pair[1], MAX_ROWS * 2 - pairs.length);
        for (const id of packedIds(bytes)) pairs.push([id, pair[0]]);
      }
    }
    const current = new Set(), neighbors = new Map(), adjacentCalls = new Set(), exportedRows = new Map();
    if (value.inclusiveInputs !== undefined && (!Array.isArray(value.inclusiveInputs) ||
        value.inclusiveInputs.length > MAX_ROWS || !value.inclusiveInputs.every(isUsageKey))) throw Error();
    const inclusive = new Set(value.inclusiveInputs ?? []);
    // A plain wide file keeps its full set of ledger keys. They can
    // protect a row restored from a different file only if Magpie's
    // reported query can actually see the corresponding date.
    const { queryStart, queryEnd } = nativeQueryWindow(bounds);
    const checkWindow = interval.start !== bounds.start || interval.end !== bounds.end;
    for (const candidate of value.rows) {
      const ms = Date.parse(candidate?.t);
      exportedRows.set(candidate.rid, candidate);
      if (ms >= bounds.start && ms < bounds.end) current.add(candidate.rid);
    }
    const totals = new Map();
    if (value.explicitTotals !== undefined) {
      if (!Array.isArray(value.explicitTotals) || value.explicitTotals.length > MAX_ROWS) throw Error();
      for (const pair of value.explicitTotals) {
        if (!Array.isArray(pair) || pair.length !== 2 || !isUsageKey(pair[0]) ||
            !exportedRows.has(pair[0]) || totals.has(pair[0])) throw Error();
        totals.set(pair[0], whole(pair[1]));
      }
    }
    // A response may have both a visible row and private copies on
    // either side of this export. Only the dated reference owns the row
    // time. A private earlier marker immediately precedes its own call.
    const before = interval.start - 25 * 3600000 < queryStart;
    const after = interval.end + 25 * 3600000 > queryEnd;
    const earlierSteps = new Set(turns.filter(([, kind]) => kind === 'earlier').map(([, , id]) => id));
    for (const [index, tuple] of turns.entries()) {
      const [turn, kind, rid] = tuple;
      const observation = dated.get(tuple);
      const window = !observation && (kind === 'call' || kind === 'earlier') && takeWindow(turn, kind, rid);
      if (kind === 'call' && !window && !current.has(rid) && exportedRows.has(rid)) {
        const row = exportedRows.get(rid), ms = Date.parse(row.t);
        if (ms >= bounds.start - 25 * 3600000 && ms < bounds.end + 25 * 3600000) {
          adjacentCalls.add(rid);
          rememberAdjacent(ranges, rid, counterEvidence({ ...row, total: totals.get(rid) }), row.model);
          if (ms < bounds.start) addTurn(turn, 'earlier', rid, observation);
        }
      }
      const missing = !value.coverage?.complete && (kind === 'call' || kind === 'step') && !exportedRows.has(rid);
      if (kind === 'step' && !current.has(rid)) neighbors.set(rid, turn);
      const key = addTurn(turn, missing ? 'incomplete' : kind, rid, observation, window);
      if (!checkWindow || (kind !== 'call' && kind !== 'step')) continue;
      const ms = ranges.referenceTimes.get(key);
      if (Number.isFinite(ms)) {
        if (ms < queryStart || ms >= queryEnd) ranges.guards.keys.push(key);
      } else {
        const previous = turns[index - 1];
        const earlier = kind === 'step' ? earlierSteps.has(rid)
          : previous?.[1] === 'earlier' && previous[0] === turn && previous[2] === rid;
        if (earlier ? before : after) ranges.guards.keys.push(key);
      }
    }
    if (value.legacyConflicts !== undefined) {
      if (!Array.isArray(value.legacyConflicts) || value.legacyConflicts.length > MAX_ROWS) throw Error();
      const turnIds = new Map(turns.filter(([, kind]) => kind === 'step' || kind === 'call').map(([turn, , id]) => [id, turn]));
      const knownTurns = new Set(turnIds.values());
      for (const pair of value.legacyConflicts) {
        if (!Array.isArray(pair) || pair.length !== 2) throw Error();
        const [target, packed] = pair;
        unpackKeys(packed, 243, 12);
        if (knownTurns.has(target) || (isUsageKey(target) && current.has(target))) ranges.legacyConflicts.push(pair);
        else if (turnIds.has(target)) ranges.legacyConflicts.push(pair);
        else if (!isUsageKey(target) || !exportedRows.has(target)) throw Error();
      }
    }
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || pair[0] === pair[1] ||
          !pair.every(key => typeof key === 'string' && /^nori-usage:[a-f0-9]{64}$/.test(key))) {
        throw new Error('Invalid checkpoint identity');
      }
      if (current.has(pair[1])) rememberCheckpoint(priorKeys, pair[0], pair[1]);
      else if (neighbors.has(pair[1])) ranges.priorGroups.push([pair[1], packKeys([pair[0]])]);
      else if (adjacentCalls.has(pair[1])) ranges.narrowedAliases.push(pair);
    }
    for (const { field, property } of subsets) importRanges(value[property], ranges[field], exportedRows, current, field);
    sharedLimits(value.sharedLimits, exportedRows, current, ranges.shared);
    const opaque = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);
    let budget = MAX_ROWS * 8;
    for (const name of ['allocations', 'adjacent', 'boundaries', 'turnLimits', 'endpoints', 'contextSteps']) {
      if (value[name] !== undefined && (!Array.isArray(value[name]) || value[name].length > MAX_ROWS * 3)) throw Error();
    }
    for (const [steps, ids, followed = []] of value.allocations ?? []) {
      if (!Array.isArray(steps) || !Array.isArray(ids) || !steps.length || !ids.length ||
          (budget -= steps.length + ids.length) < 0 || !steps.every(opaque) ||
          !ids.every(id => isUsageKey(id) && exportedRows.has(id))) throw Error();
      if (!Array.isArray(followed) || followed.length > steps.length || !followed.every((index, i) =>
        Number.isSafeInteger(index) && index >= 0 && index < steps.length && (!i || followed[i - 1] < index))) throw Error();
      const kept = ids.filter(id => current.has(id));
      if (kept.length) ranges.allocations.push([steps, kept, followed]);
    }
    // A journal may contain both the selected row and a neighboring
    // copy. The latter still needs its own validated window.
    const windows = new Set((value.callWindows ?? []).map(([turn, id]) => turn + id));
    const outsideCalls = new Set(turns.filter(([turn, kind, rid]) =>
      kind === 'call' && (!current.has(rid) || windows.has(turn + rid))).map(([, , rid]) => rid));
    for (const tuple of value.adjacent ?? []) {
      if (!Array.isArray(tuple) || ![3, 4].includes(tuple.length)) throw Error();
      const [id, field, count, tag] = tuple;
      if (!outsideCalls.has(id) || !subsets.some(s => s.field === field) ||
          !Number.isSafeInteger(count) || count < 0 || (tag != null && !opaque(tag))) throw Error();
      ranges.adjacent.push(tuple);
    }
    const counter = n => Number.isSafeInteger(n) && n >= 0;
    const selectedTurns = new Set(turns.filter(([, kind, rid]) =>
      (kind === 'call' || kind === 'step') && current.has(rid)).map(([turn]) => turn));
    if (value.ledgerGuards !== undefined) {
      if (!Array.isArray(value.ledgerGuards) || value.ledgerGuards.length > MAX_ROWS) throw Error();
      for (const tuple of value.ledgerGuards) {
        if (!Array.isArray(tuple) || tuple.length !== 4 || !opaque(tuple[0]) || !['call', 'step'].includes(tuple[1])) throw Error();
        unpackKeys(tuple[2], MAX_LEDGER_TAGS, 12);
        if (unpackKeys(tuple[3], 27).length !== 27 * 32) throw Error();
        ranges.ledgerGuards.push(tuple);
      }
    }
    if (value.repeats !== undefined) {
      if (!Array.isArray(value.repeats) || value.repeats.length > MAX_ROWS) throw Error();
      for (const tuple of value.repeats) {
        if (!Array.isArray(tuple) || tuple.length !== 2 || !opaque(tuple[0])) throw Error();
        unpackKeys(tuple[1], MAX_LEDGER_TAGS);
        ranges.repeats.push(tuple);
      }
    }
    if (value.origins !== undefined) {
      if (!Array.isArray(value.origins) || value.origins.length > MAX_ROWS) throw Error();
      const known = new Set([...(value.endpoints ?? []), ...(value.contextSteps ?? [])].map(([id]) => id));
      for (const tuple of value.origins) {
        if (!Array.isArray(tuple) || ![3, 4, 5, 6].includes(tuple.length)) throw Error();
        const [step, origin, dimensions, tag, at, resetAt] = tuple;
        if (tuple.length === 6) {
          if (step !== origin || !Number.isSafeInteger(resetAt) || resetAt < interval.start || resetAt > at) throw Error();
          ranges.resetTimes.set(step, Math.min(ranges.resetTimes.get(step) ?? at, resetAt));
        }
        if (tuple.length >= 5) {
          if (!Number.isSafeInteger(at) || at < interval.start || at >= interval.end ||
              (ranges.endpointTimes.has(step) && ranges.endpointTimes.get(step) !== at)) throw Error();
          ranges.endpointTimes.set(step, at);
        }
        if (tuple.length >= 4) {
          if (typeof tag !== 'string' || !/^[0-9a-f]{24}$/.test(tag) ||
              (ranges.totals.has(step) && ranges.totals.get(step) !== tag)) throw Error();
          ranges.totals.set(step, tag);
        }
        if (!known.delete(step) || !opaque(dimensions) || (origin !== null && !opaque(origin))) throw Error();
        if (origin && ranges.origins.has(step) && ranges.origins.get(step) !== origin) throw Error();
        rememberOrigin(ranges, step, origin, dimensions);
      }
    }
    for (const name of ['ledgerResets', 'ledgerLinks']) {
      if (value[name] === undefined) continue;
      if (!Array.isArray(value[name]) || value[name].length > MAX_ROWS) throw Error();
      for (const pair of value[name]) {
        if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(opaque) || pair[0] === pair[1]) throw Error();
        ranges[name].push(pair);
      }
    }
    if (value.resetPairs !== undefined) {
      if (!Array.isArray(value.resetPairs) || value.resetPairs.length > MAX_ROWS) throw Error();
      const local = new Map((value.origins ?? []).map(([step, origin]) => [step, origin]));
      for (const pair of value.resetPairs) {
        if (!Array.isArray(pair) || pair.length !== 2) throw Error();
        const [first, step] = pair;
        if (first === step || !local.has(first) || local.get(step) !== step) throw Error();
        ranges.resetPairs.set(first + step, pair);
      }
    }
    const mixedSteps = new Set((value.allocations ?? []).flatMap(([steps]) => steps));
    const stepTurns = new Map(turns.filter(([, kind]) => kind === 'step').map(([turn, , rid]) => [rid, turn]));
    for (const list of [value.endpoints, value.contextSteps]) for (const tuple of list ?? []) {
      if (!Array.isArray(tuple) || tuple.length !== 7) throw Error();
      const [step, turn, prior, input, output, start, end] = tuple;
      if (!opaque(step) || !opaque(turn) || (prior !== null && !opaque(prior)) ||
          !counter(input) || !counter(output) || ![start, end].every(counts => Array.isArray(counts) &&
            counts.length === subsets.length && counts.every(n => n === null || counter(n)))) throw Error();
      const rid = 'nori-usage:' + step;
      if (list === value.contextSteps) {
        ranges.contextSteps.push(tuple);
        continue;
      }
      if (!input && !output && prior) {
        ranges.endpoints.push(tuple);
        continue;
      }
      if ((!exportedRows.has(rid) && !mixedSteps.has(step)) || (stepTurns.has(rid) && stepTurns.get(rid) !== turn)) throw Error();
      if (current.has(rid) || (mixedSteps.has(step) && selectedTurns.has(turn))) {
        ranges.endpoints.push(tuple);
      } else {
        const ms = Date.parse(exportedRows.get(rid)?.t);
        if (ms < bounds.start) turnKeys.push([turn, 'earlier', rid]);
        // Preserve the ledger association across the whole export, but
        // only a step visible to a daily scan may supply capacity.
        if (ms < bounds.start - 25 * 3600000 || ms >= bounds.end + 25 * 3600000) {
          ranges.guards.endpoints.push(tuple);
        } else ranges.contextSteps.push(tuple);
      }
    }
    for (const tuple of value.turnLimits ?? []) {
      if (!Array.isArray(tuple) || ![6, 7].includes(tuple.length)) throw Error();
      const [id, input, output, total, conflict, writes1h, tag] = tuple;
      if (!outsideCalls.has(id) || typeof conflict !== 'boolean' || (tag != null && !opaque(tag)) ||
          ![input, output, total, writes1h].every(n => n === null || counter(n))) throw Error();
      ranges.turnLimits.push(tuple);
    }
    for (const [field, limits, members] of value.boundaries ?? []) {
      if (!subsets.some(s => s.field === field) || !Array.isArray(limits) || !limits.length ||
          !Array.isArray(members) || !members.length || (budget -= members.length + limits.length) < 0) throw Error();
      const known = new Set();
      for (const pair of members) {
        if (!Array.isArray(pair) || pair.length !== 2 || !opaque(pair[0]) ||
            known.has(pair[0]) || !counter(pair[1])) throw Error();
        known.add(pair[0]);
      }
      for (const limit of limits) {
        if (!Array.isArray(limit) || limit.length !== 2) throw Error();
        const [amount, parts] = limit;
        if (!counter(amount) || !Array.isArray(parts) || !parts.length || (budget -= parts.length) < 0 ||
            !parts.every(pair => Array.isArray(pair) && pair.length === 2 && known.has(pair[0]) &&
              counter(pair[1])) || new Set(parts.map(p => p[0])).size !== parts.length ||
            amount > whole(parts.reduce((sum, [, size]) => sum + size, 0))) throw Error();
      }
      ranges.boundaries.push([field, limits, members]);
    }
    if (value.checkpointRanges !== undefined) {
      if (!Array.isArray(value.checkpointRanges) || value.checkpointRanges.length > MAX_ROWS * 3) throw Error();
      let remaining = MAX_ROWS * 3;
      for (const [field, low, high, steps] of value.checkpointRanges) {
        if (!subsets.some(s => s.field === field) || !Number.isSafeInteger(low) || !Number.isSafeInteger(high) ||
            low < 0 || low > high || !Array.isArray(steps) || !steps.length || (remaining -= steps.length) < 0) throw Error();
        let outside = 0, inside = 0;
        const kept = [];
        for (const [key, size, turn] of steps) {
          if (!opaque(key) || !opaque(turn) || !Number.isSafeInteger(size) || size <= 0) throw Error();
          if (selectedTurns.has(turn)) {
            kept.push([key, size, turn]);
            inside = whole(inside + size);
          } else outside = whole(outside + size);
        }
        if (high > inside + outside) throw Error();
        if (kept.length) ranges.checkpoints.push([field, Math.max(0, low - outside), Math.min(high, inside), kept]);
      }
    }
    for (const candidate of value.rows) {
      try {
        if (!candidate || Object.keys(candidate).some(key => !rowKeys.includes(key)) || !/^nori-usage:[a-f0-9]{64}$/.test(candidate.rid)) throw new Error('Invalid exported usage identity');
        const usage = normalizeUsage({ input: candidate.in, output: candidate.out, cacheRead: candidate.cache_read, cacheWrite: candidate.cache_write, cache_write_1h: candidate.cache_write_1h, reasoning: candidate.reasoning });
        const row = { ...exportedRow(candidate), ...usage, provider: boundedName(candidate.provider), model: boundedName(candidate.model), agent: boundedName(candidate.agent), priced: false, cost: 0 };
        const ms = Date.parse(row.t); if (!Number.isFinite(ms) || !Number.isSafeInteger(row.status) || row.status < 100 || row.status > 599) throw new Error('Invalid exported timestamp');
        // An exported net input is provisional when a Codex cache subset
        // was absent. Rebuild the known inclusive prompt before joining.
        const raw = inclusive.has(row.rid) && candidate.in != null
          ? { ...candidate, in: undefined, inclusive: whole(candidate.in + usage.cache_read + usage.cache_write) }
          : candidate;
        if (ms >= bounds.start && ms < bounds.end && accept(row, entry, { ...raw, total: totals.get(row.rid) })) entry.records++;
      } catch { entry.invalid++; issue(entry, 'Invalid exported usage row'); }
    }
  } catch { issue(entry, 'Protected source export unavailable, stale or unsafe'); }
  return entry;
}

// Validate the union of old ledger columns and sparse counters. A lower bound
// can disprove a total, but never supplies a missing counter for pricing.
function resolveOperation(row) {
  const disagree = (a, b) => a != null && b != null && a !== b;
  if (disagree(row.candidates, row.splitTotal)) return false;
  const { output, cached, reasoning, total, uncached, writes } = row;
  if (writes != null && row.writes1h > writes) return false;
  const minInput = (uncached ?? 0) + (cached ?? 0) + (writes ?? row.writes1h ?? 0);
  const exactInput = uncached != null && cached != null && writes != null ? minInput : null;
  if (disagree(row.input, exactInput)) return false;
  const input = row.input ?? exactInput;
  const image = row.operation === 'gemini-image';
  const split = image && row.splitImage != null && row.splitText != null ? row.splitImage + row.splitText : null;
  if (disagree(split, row.candidates ?? row.splitTotal)) return false;
  const candidates = row.candidates ?? row.splitTotal ?? split;
  const pixels = image ? row.imageOutput ?? row.splitImage : null;
  if (image && disagree(row.imageOutput, row.splitImage)) return false;
  // A visible part needs room in the candidate budget, including in old
  // ledgers that record output but lack an independent candidate count.
  const hasImage = image && (row.hasImage || row.imageOnly);
  const hasText = image && row.hasText;
  const minImage = Math.max(row.minImage ?? 0, hasImage ? 1 : 0);
  const minText = Math.max(row.minText ?? 0, hasText ? 1 : 0);
  if ((pixels != null && pixels < minImage) || (row.splitText != null && row.splitText < minText) ||
      (row.imageOnly && (minText || row.splitText))) return false;
  const minCandidates = Math.max(row.minSplit ?? 0, (pixels ?? minImage) + (row.splitText ?? minText));
  const minOutput = (candidates ?? minCandidates) + (reasoning ?? 0);
  if ((candidates != null && minCandidates > candidates) || (input != null && input < minInput) ||
      (output != null && output < minOutput)) return false;
  if (candidates != null && reasoning != null && disagree(output, minOutput)) return false;
  if (total != null && (input ?? minInput) + (output ?? minOutput) > total) return false;

  // Apply the native Google defaults only after all fragments have joined.
  // A larger explicit total can still indicate missing thought counters.
  const knownOutput = output ?? (candidates != null && (reasoning != null ||
    (row.candidates != null && input != null && (total == null || input + minOutput === total))) ? minOutput : null);
  if (input != null && knownOutput != null) {
    const sum = input + knownOutput;
    if (!Number.isSafeInteger(sum) || disagree(sum, total)) return false;
    row.input = input;
    row.total = sum;
    row.output = knownOutput;
    if (uncached != null) {
      // A complete prompt and two components determine the third exactly.
      const rest = input - minInput;
      if (cached == null && writes == null && rest > 0) row.unsplit = true;
      else {
        row.cached ??= rest;
        row.writes ??= rest + (row.writes1h ?? 0);
      }
    } else if (writes == null && row.writes1h > 0) {
      // One-hour writes alone do not establish all cache writes.
      if (input === minInput) row.writes = row.writes1h;
      else row.unsplit = true;
    } else if (image) row.cached ??= 0;
  }
  if (image) {
    const size = candidates ?? (knownOutput != null && reasoning != null ? knownOutput - reasoning : null);
    if (pixels != null && row.splitText != null && disagree(pixels + row.splitText, size)) return false;
    if (row.imageOnly && disagree(pixels, size)) return false;
    // Explicit but incomplete provider details prevent an image-only fallback.
    // A separate complete breakdown can still establish an exact price.
    if (split != null) row.imageOutput = row.splitImage;
    else if (row.imageOnly && row.minSplit == null) row.imageOutput ??= size;
  }
  return true;
}

const operationFields = ['operation', 'provider', 'model', 'status', 'input', 'output', 'cached', 'writes', 'uncached', 'writes1h',
  'reasoning', 'total', 'candidates', 'splitTotal', 'splitImage', 'splitText', 'imageOnly', 'hasImage', 'hasText', 'imageModel', 'imageInput', 'imagePixels', 'imageOutput'];

function mergeEvidence(first, next) {
  for (const key of ['minSplit', 'minImage', 'minText']) {
    if (next[key] != null) first[key] = Math.max(first[key] ?? 0, next[key]);
  }
  for (const key of operationFields) {
    if (next[key] == null) continue;
    if (first[key] != null && first[key] !== next[key]) return false;
    first[key] = next[key];
  }
  return true;
}

// Image and CLI evidence stays local. Resolve every matching response
// before pricing either a turn or its image tool, including sparse evidence.
function groupOperations(records, entry) {
  const groups = new Map();
  for (const row of records) {
    if (row.operation === 'gemini-image' || row.operation.startsWith('codex-')) {
      groups.set(row.responseHash ?? row.attempt, null);
    }
  }
  for (const row of records) {
    const key = row.responseHash ?? row.attempt;
    if (!groups.has(key)) continue;
    // The original ledger exposes derived totals for compatibility. New
    // observations also retain which counters the provider actually supplied.
    if (row.rawAttempt) Object.assign(row, { input: row.promptTokens, output: row.outputTokens,
      cached: row.cacheRead, reasoning: row.thoughts, total: row.totalTokens });
    const first = groups.get(key);
    if (!first) groups.set(key, row);
    else if (row.conflict || !mergeEvidence(first, row)) first.conflict = true;
    else entry.duplicates++;
  }
  const byRid = new Map();
  for (const row of groups.values()) {
    if (row.responseHash) byRid.set('nori-usage:' + row.responseHash, row);
  }
  return { byRid, records: records.filter(row => {
    const group = groups.get(row.responseHash ?? row.attempt);
    return !group || group === row;
  }) };
}

function counterEvidence(raw) {
  const evidence = { input: raw.inclusive, uncached: raw.in, output: raw.out, cached: raw.cache_read,
    writes: raw.cache_write, writes1h: raw.cache_write_1h, reasoning: raw.reasoning, total: raw.total };
  for (const count of Object.values(evidence)) {
    if (count != null) whole(count);
  }
  if (raw.conflict) evidence.conflict = true;
  return evidence;
}

// Register every matching source before deciding which one owns the receipt
// row. Keep missing counters distinct from explicit zero until resolution.
function observeNative(operation, row, raw) {
  const model = row.provider === 'google' ? row.model?.replace(/^models\//, '') : row.model;
  const evidence = counterEvidence(raw);
  if (evidence.conflict || !mergeEvidence(operation, { provider: row.provider, model, status: row.status, ...evidence })) {
    operation.conflict = true;
  }
}

// A private, metadata-only sidecar. Never scan editorial history or infer usage
// from drafts. The isolated ACP exporter runs this file standalone over stdin.
async function readCmo(source, bounds) {
  const entry = sourceEntry({ id: 'cmo-direct' }, 'cmo-direct');
  entry.gaps = [];
  const routes = {
    'qwen3.8-flash': ['bailian-token-plan', 'rewrite', 'recheck'],
    'gemini-3.8-flash': ['google', 'rewrite', 'recheck', 'gemini-visual'],
    'gemini-3.1-flash-image': ['google', 'gemini-image'],
    'gpt-6.2-astra': ['openai', 'sandbox'],
    'gpt-6.2-sol': ['openai', 'codex-image', 'codex-visual'],
  };
  let db;
  try {
    if (!isAbsolute(source.path) || await realpath(source.path) !== source.path) throw Error();
    const info = await stat(source.path);
    if (!info.isFile() || info.nlink !== 1 || info.uid !== source.expectedUid || info.mode & 0o077) throw Error();
    db = new DatabaseSync(source.path, { readOnly: true });
    db.exec('PRAGMA trusted_schema=OFF; BEGIN');
    const first = db.prepare('SELECT MIN(started) AS t FROM direct_usage').get().t;
    entry.partialDay = first === null || first > bounds.start;
    const details = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='direct_details'").get();
    const counters = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='operation_counters'").get();
    const records = db.prepare(`SELECT attempt,started,operation,provider,model,responseHash,status,input,output,cached,reasoning,total
      ${details ? ',writes,imageModel,imageInput,imagePixels,imageOutput' : ''}
      ${counters ? ',operation_counters.attempt AS rawAttempt,candidates,promptTokens,thoughts,cacheRead,outputTokens,totalTokens,splitTotal,imageOnly,hasImage,hasText,writes1h,splitImage,splitText,minSplit,minImage,minText,conflict' : ''}
      FROM direct_usage ${details ? 'LEFT JOIN direct_details USING(attempt)' : ''}
      ${counters ? 'LEFT JOIN operation_counters USING(attempt)' : ''}
      WHERE started >= ? AND started < ?
      AND (started >= ? OR (operation='sandbox' AND responseHash IS NOT NULL))
      ORDER BY started LIMIT ?`).all(bounds.start - SANDBOX_WINDOW, bounds.end, bounds.start, MAX_ROWS + 1);
    if (records.length > MAX_ROWS) throw Error();
    for (const { attempt, operation, provider, model, responseHash, status, input, output, cached, reasoning, total } of records) {
      const route = routes[model];
      if (!Array.isArray(route) || route[0] !== provider || !route.slice(1).includes(operation) ||
          !/^[a-f0-9-]{36}$/.test(attempt) || (responseHash !== null && !/^[a-f0-9]{64}$/.test(responseHash)) ||
          (status !== null && (status < 100 || status > 599)) ||
          [input, output, cached, reasoning, total].some(n => n !== null && (!Number.isSafeInteger(n) || n < 0)) ||
          (input !== null && (output === null || input + output !== total || cached > input || reasoning > output))) throw Error();
    }
    return { entry, ...groupOperations(records, entry) };
  } catch {
    issue(entry, 'Private CMO usage unavailable or invalid');
    return { entry, records: [], byRid: new Map() };
  } finally { db?.close(); }
}

function collectCmo({ entry, records }, bounds, { accept, conflict, identities, gatewayIds, partialRequests, operations, dispatches, receiptImages }) {
  try {
    const pending = new Map();
    for (const item of records) {
      const identity = identities.get('nori-usage:' + item.responseHash);
      const local = item.operation.startsWith('codex-') || item.operation === 'gemini-image';
      // A group may start with a review or sandbox row sharing an image ID.
      // Reject the entire disputed group before selecting its accounting path.
      if (item.conflict || (local && !resolveOperation(item))) {
        if (identity) identity.disputed = true;
        conflict(entry);
        continue;
      }
      if (local) {
        if (identity && (item.unsplit || item.input == null || item.output == null || item.cached == null)) {
          // A sparse native row must not turn absent splits into priced zeros.
          identity.incomplete = true;
        } else if (identity?.row) {
          const native = identity.row;
          native.reasoning = item.reasoning ?? 0;
          native.cache_read = item.cached ?? native.cache_read;
          native.cache_write = item.writes ?? 0;
          native.in = item.uncached ?? item.input - native.cache_read - native.cache_write;
          native.cache_write_1h = item.writes1h ?? 0;
          native.out = item.output ?? native.out;
        }
      }
      const { attempt, started, operation, provider, model, responseHash, status, input, output, cached, reasoning, total } = item;
      const rid = 'nori-usage:' + (responseHash ?? hash('cmo:' + attempt));
      if (started < bounds.start && !identities.has(rid)) continue;
      if (gatewayIds.has(rid)) {
        entry.excludedGateway++;
        if (!identities.has(rid) || !local) continue;
      }
      if (operation === 'sandbox' && responseHash && !dispatches.has(rid)) dispatches.set(rid, started);

      const cli = operation.startsWith('codex-');
      const image = operation === 'gemini-image';
      const writes = whole(item.writes ?? 0);
      if (item.unsplit || input === null || output === null || cached === null || (!cli && status === null)) {
        if (started >= bounds.start) pending.set(rid, item);
        continue;
      }
      const usage = normalizeUsage({ input_tokens: input, output_tokens: output, cache_write_input_tokens: writes,
        cached_input_tokens: cached, reasoning_output_tokens: reasoning ?? 0 }, true);
      // Keep non-HTTP turns and modality metadata local to the receipt. They
      // must not become invented requests or lose their rate split in Magpie.
      if (cli || image) {
        const base = { provider, t: new Date(started).toISOString(), agent: 'nori:cmo:' + operation,
          status: status ?? 0, cost: 0, priced: false };
        const imageOutput = item.imageOutput == null ? null : whole(item.imageOutput);
        if (identities.has(rid)) {
          if (!gatewayIds.has(rid)) entry.duplicates++;
          if (image) receiptImages?.set(rid, imageOutput);
        } else {
          operations.push({ ...base, ...usage, model, ...(image && { imageOutput }) });
          entry.records++;
        }
        if (operation === 'codex-image' && item.imageModel) {
          if (!/^gpt-image-2\.[56]-(sunburst|flare)$/.test(item.imageModel) ||
              imageOutput === null || whole(item.imagePixels) > whole(item.imageInput)) throw Error();
          operations.push({ ...base, agent: 'nori:cmo:codex-tool', model: item.imageModel,
            in: item.imageInput, imageInput: item.imagePixels, out: imageOutput, imageOutput,
            cache_read: 0, cache_write: 0, reasoning: 0 });
        } else if (operation === 'codex-image' || (image && imageOutput === null)) {
          pending.set(rid, { ...item, operation: image ? 'gemini-image-split' : 'codex-image-tool',
            total: image ? total : null, status: null });
        }
        continue;
      }
      const row = makeRow({ timestamp: started, provider, model, status,
        agent: 'nori:cmo:direct', aliases: {}, identity: attempt });
      if (accept({ ...row, ...usage, rid }, entry)) entry.records++;
    }
    for (const [rid, { operation, provider, model, started, total, status, input, output }] of pending) {
      if (identities.has(rid) && !identities.get(rid).incomplete &&
          !['gemini-image-split', 'codex-image-tool'].includes(operation)) continue;
      // A received HTTP response proves one attempt, even if cache or token
      // counters are absent. Keep those attempts out of native pricing.
      const http = status !== null && !operation.startsWith('codex-');
      if (http || (total !== null && operation !== 'gemini-image-split')) {
        partialRequests.push({ provider, model, started, status, input, output, total });
      }
      let gap = entry.gaps.find(g => g.operation === operation && g.model === model && g.http === http);
      if (!gap) {
        gap = { operation, model, http, operations: 0, failures: 0, unknownTokens: 0, knownTokens: null };
        entry.gaps.push(gap);
      }
      gap.operations++;
      if (http && status >= 400) gap.failures++;
      if (total === null) gap.unknownTokens++;
      else gap.knownTokens = whole((gap.knownTokens ?? 0) + total);
    }
  } catch { issue(entry, 'Private CMO usage unavailable or invalid'); }
  return entry;
}

/** Collect sanitized inference rows; identity hashes stay local and never become report dimensions. */
export async function collectNoriUsageSources(options) {
  return collectSources(options);
}

async function collectSources({ config, bounds, magpieUrl, fetchImpl, wire = new Map(), exportMetadata, gatewayResponseIds = [], receiptImages, readNativePrices = true, requireNativePrices = false, now = new Date() } = {}, projection) {
  const interval = validateBounds(bounds), nowMs = new Date(now).getTime();
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Explicit Nori usage source configuration required');
  for (const key of ['profiles', 'codexRoots', 'imports']) if (config[key] !== undefined && (!Array.isArray(config[key]) || config[key].length > 32)) throw new Error('Invalid usage source configuration');
  const rows = [], sources = [], identities = new Map(), unmetered = new Map(), seenFiles = new Set();
  const cmo = config.cmoUsage ? await readCmo(config.cmoUsage, interval) : null;
  const gatewayIds = new Set();
  for (const entry of gatewayResponseIds) {
    const rid = 'nori-usage:' + responseIdentity(entry.provider, entry.responseId);
    const operation = cmo?.byRid.get(rid);
    if (operation && entry.row) {
      const time = Date.parse(entry.row.t);
      if (time < interval.start || time >= interval.end) continue;
      observeNative(operation, entry.row, entry.row);
      if (!identities.has(rid)) identities.set(rid, { gateway: [] });
      identities.get(rid).gateway.push(entry);
    }
    gatewayIds.add(rid);
  }
  let conflicts = 0;
  function conflict(entry) { conflicts++; issue(entry, 'Conflicting stable usage identity'); }
  const accept = (row, entry, raw = row) => {
    if (row.unmetered) {
      if (!unmetered.has(row.rid)) unmetered.set(row.rid, new Set());
      unmetered.get(row.rid).add(entry); return false;
    }
    if (rows.length >= MAX_ROWS) throw new Error('Supplemental row limit exceeded');
    const operation = cmo?.byRid.get(row.rid);
    if (operation) observeNative(operation, row, raw);
    if (operation && raw.in == null && raw.inclusive == null &&
        (raw.out == null || raw.cache_read > 0 || raw.cache_write > 0)) {
      entry.duplicates++;
      return false;
    }
    if (gatewayIds.has(row.rid)) { entry.excludedGateway++; return false; }
    const previous = identities.get(row.rid);
    if (operation && previous) {
      if (Date.parse(row.t) < Date.parse(previous.row.t)) previous.row.t = row.t;
      entry.duplicates++;
      return false;
    }
    const identity = previous ?? { row, entry, evidence: operation ? null : {} };
    if (!operation) {
      // A wide export must still reject distinct timestamps for one
      // response. Before doing so, check whether each LA day has its own
      // complete observation, without borrowing counters from another day.
      const differentTime = previous && entry.type !== 'cmo-direct' && previous.row.t !== row.t;
      if (projection?.copies && (differentTime || projection.copies.has(row.rid))) {
        if (!projection.copies.has(row.rid)) {
          projection.copies.set(row.rid, new Map([[previous.row.t, { ...identity.evidence }]]));
        }
        const copies = projection.copies.get(row.rid);
        if (!copies.has(row.t)) copies.set(row.t, {});
        observeNative(copies.get(row.t), row, raw);
      } else if (differentTime) identity.evidence.conflict = true;
      observeNative(identity.evidence, row, raw);
    }
    if (previous) { entry.duplicates++; return false; }
    identities.set(row.rid, identity);
    rows.push(row);
    return true;
  };
  for (const source of config.profiles ?? []) sources.push(await collectProfile(source, config, interval, accept, seenFiles));
  const comparisons = [], priorKeys = new Map(), turnKeys = [];
  const ranges = { reasoning: [], cached: [], writes: [], shared: [], checkpoints: [],
    guards: { sequences: [], endpoints: [], keys: [], callWindows: [] },
    interval, ledgerGuards: [], ledgerResets: [], ledgerLinks: [], totals: new Map(), endpointTimes: new Map(), resetTimes: new Map(), resetPairs: new Map(), repeats: [], origins: new Map(), dimensions: new Map(), invalidSteps: new Set(),
    stepWindows: new Map(), resetWindows: [], uncertainResets: new Set(),
    allocations: [], adjacent: [], narrowedAliases: [], boundaries: [], turnLimits: [], endpoints: [], contextSteps: [], priorGroups: [], legacyConflicts: [], recoveryWindows: [], sequences: [], referenceTimes: new WeakMap(), referenceWindows: new WeakMap(), callWindows: [] };
  const pendingMixed = [];
  const metadata = { comparisons, priorKeys, turnKeys, ranges, projection, pendingMixed };
  for (const source of config.codexRoots ?? []) sources.push(await collectCodex(source, config, interval, accept, metadata));
  for (const source of config.imports ?? []) sources.push(await collectImport(source, interval, nowMs, accept, metadata));
  ranges.sequenceTurns = indexSequenceTurns(ranges);
  const related = separateResetCopies(ranges);
  checkCheckpointCycles(ranges);
  for (const { entry, turns, reconcileThread } of pendingMixed) {
    try { reconcileThread(turns); } catch { issue(entry, 'Owned Codex root unavailable'); }
  }
  pendingMixed.length = 0;
  // A day may resolve a cross-date ownership conflict differently, but
  // it must never rescue a failed scan or a missing primary counter.
  if (projection?.stepTimes) {
    projection.blocked = sources.some(entry => entry.status !== 'complete' || entry.invalid) || unmetered.size > 0 ||
      [...identities.values()].some(({ evidence }) => !evidence || resolveNative(evidence, {}));
    for (const [id, copies] of projection.copies) {
      const dates = new Set();
      for (const [time, evidence] of copies) {
        const date = receiptDate.format(Date.parse(time));
        if (dates.has(date) || resolveNative(evidence, {})) projection.blocked = true;
        dates.add(date);
      }
      identities.get(id).evidence.conflict = true;
    }
  }
  // A wider export may have attached the old step keys to a call that
  // is outside this receipt locally but selected by another source.
  for (const [legacy, rid] of ranges.narrowedAliases) {
    if (identities.has(rid)) rememberCheckpoint(priorKeys, legacy, rid);
  }
  alignWindowKeys(ranges, turnKeys);
  const billing = joinSuffixes(ranges, turnKeys, identities, priorKeys, conflict);
  if (projection?.stepTimes && !projection.blocked) {
    projection.days = receiptSelections(projection, ranges.endpoints, turnKeys, identities);
  }
  const active = afterRecovery(ranges, turnKeys, identities);
  const neighbors = indexAdjacent(active.ranges);
  // A call must be complete before a cumulative step can join it, even
  // when a reciprocal ledger alias later selects the step as owner.
  // Apply verified subsets by response ID first, never primary counts.
  for (const id of neighbors.tagged.keys()) {
    const identity = identities.get(id);
    if (!identity?.evidence) continue;
    const next = { ...identity.evidence };
    // Keep conflicts for the owner-aware rejection pass below.
    if (mergeAdjacentSubsets(next, neighbors, id, identity.row.model)) identity.evidence = next;
  }
  linkTurnKeys(active, identities, priorKeys, conflict, cmo, ranges.priorGroups, !!exportMetadata);
  const owners = reconcileCheckpointKeys(priorKeys, identities, conflict, cmo);
  // Check the very same evidence that will be priced. Profile rows, other
  // journals and protected imports may all complete a sparse response.
  const evidenceFor = key => {
    const rid = owners.get(key) ?? key;
    return cmo?.byRid.get(rid) ?? identities.get(rid)?.evidence;
  };
  function reject(id) {
    const rid = owners.get(id) ?? id, identity = identities.get(rid);
    if (!identity || identity.disputed) return;
    identity.disputed = true;
    if (identity.entry) conflict(identity.entry);
    const operation = cmo?.byRid.get(rid);
    if (operation) operation.conflict = true;
  }
  for (const [turn, , id] of turnKeys) if (ranges.uncertainResets.has(turn)) reject(id);
  checkDistantKeys(ranges, turnKeys, identities, reject, priorKeys, interval);
  const sequences = endpointSequences(active.ranges);
  sequences.resetOrigins = ledgerResetOrigins(ranges);
  sequences.separated = checkDetachedEndpoints(active.ranges, sequences, reject, related);
  const blocked = checkLegacyConflicts(ranges.legacyConflicts, turnKeys, identities, reject,
    requireNativePrices || readNativePrices);
  // Derived intervals are local to this selection. The protected reader
  // rebuilds them from the endpoints after it narrows the export.
  const adjacent = reconcileAdjacent(neighbors, owners, identities, reject);
  const joined = reconcileEndpoints(active.ranges, active.turnKeys, identities, evidenceFor, reject);
  checkAllocations(ranges.allocations, reject);
  checkBoundaries(active.ranges, joined, active.turnKeys, owners, identities, evidenceFor, reject, !!exportMetadata, adjacent);
  checkCheckpoints([...ranges.checkpoints, ...joined.checkpoints], turnKeys, owners, identities, conflict, evidenceFor, !!exportMetadata);
  for (const { field } of subsets) {
    checkRanges([...ranges[field], ...joined[field]], owners, identities, evidenceFor, conflict, field, !!exportMetadata);
  }
  for (const limit of ranges.shared) {
    if (checkShared(limit, evidenceFor, !!exportMetadata)) continue;
    for (const [ids] of limit[1]) for (const id of ids) {
      const identity = identities.get(owners.get(id) ?? id);
      if (!identity) continue;
      identity.disputed = true;
      if (identity.entry) conflict(identity.entry);
    }
  }
  for (const { turns, entry } of comparisons) {
    reconcileTurns(turns, evidenceFor, !!exportMetadata);
    for (const { relevant, disputed, calls } of turns.values()) {
      if (!relevant || !disputed) continue;
      issue(entry, 'Modern and cumulative Codex evidence do not reconcile');
      entry.invalid++;
      for (const call of calls) {
        const rid = owners.get(call.rid) ?? call.rid;
        const identity = identities.get(rid);
        if (identity) identity.disputed = true;
        const operation = cmo?.byRid.get(rid);
        if (operation) operation.conflict = true;
      }
    }
  }
  const partialRequests = [], operations = [], dispatches = new Map();
  if (cmo) sources.push(collectCmo(cmo, interval, { accept, conflict, identities, gatewayIds, partialRequests, operations, dispatches, receiptImages }));
  // Perform this check after every source has contributed and before any
  // native price lookup, export or refresh can see a partial or disputed row.
  for (const identity of identities.values()) {
    if (!identity.evidence) continue;
    const failure = resolveNative(identity.evidence, identity.row, identity.adjacent);
    if (!failure) continue;
    const { entry } = identity;
    entry.records--;
    identity.incomplete = true;
    if (failure === 'conflict') conflict(entry);
    else {
      entry.invalid++;
      issue(entry, 'Missing native input or output');
    }
  }
  // An adjacent day's ACP file need not be available. Reconcile its current
  // rows against the host's bounded lookback before assigning a reporting day.
  for (const row of rows) {
    const started = dispatches.get(row.rid);
    if (started !== undefined) row.t = new Date(started).toISOString();
  }
  for (const [identity, entries] of unmetered) {
    if (identities.has(identity) || gatewayIds.has(identity)) continue;
    for (const entry of entries) { entry.unmetered = (entry.unmetered ?? 0) + 1; issue(entry, 'Direct inference has no usage evidence'); }
  }
  const readable = sources.length > 0 && sources.every(entry => entry.status === 'complete') && conflicts === 0;
  if (requireNativePrices && !readable) throw Object.assign(new Error('Incomplete owned usage coverage; refresh refused'),
    { safeSummary: coverageSummary({ sources }) });
  for (const [rid, identity] of identities) {
    if (!identity.gateway) continue;
    const operation = cmo.byRid.get(rid);
    identity.gateway.sort((a, b) => Date.parse(a.row.t) - Date.parse(b.row.t));
    for (const [i, gateway] of identity.gateway.entries()) {
      if (identity.disputed || identity.incomplete || i > 0) gateway.excluded = true;
      else gateway.details = { imageOutput: receiptImages?.get(rid), reasoning: operation.reasoning,
        cacheRead: operation.cached, cacheWrite: operation.writes };
    }
  }
  const undisputed = rows.filter(row => {
    const identity = identities.get(row.rid);
    return identity && !identity.disputed && !identity.incomplete;
  });
  let guards;
  if (!exportMetadata) {
    blockLedgerNeighbors(ranges.ledgerGuards, turnKeys, identities, blocked);
    guards = ledgerSteps(ranges, billing, identities, priorKeys, owners, blocked, wire, sequences);
  }
  let pricing = 'not-refreshed', native;
  if (requireNativePrices || readNativePrices) {
    try { native = await applyNativeReported(undisputed, { bounds, magpieUrl, fetchImpl }, dispatches, priorKeys, blocked, guards); pricing = 'native-reported'; }
    catch (error) {
      // Conflicting identities must fail rather than silently displaying one payload.
      if (requireNativePrices || /^(?:Conflicting|Duplicate) native reported usage identity$/.test(error.message)) throw error;
      pricing = 'unavailable';
    }
  }
  const selected = undisputed.filter(row => Date.parse(row.t) >= interval.start && Date.parse(row.t) < interval.end);
  if (exportMetadata) {
    const inclusiveInputs = [], checkpointKeys = [], explicitTotals = [];
    // The protected reader can distinguish an omitted optional counter
    // from a provider-confirmed zero. Native receipt rows keep their shape.
    for (const row of selected) {
      const evidence = identities.get(row.rid)?.evidence;
      if (!evidence) continue;
      if (evidence.total != null) explicitTotals.push([row.rid, evidence.total]);
      else if (evidence.input != null && evidence.uncached != null) {
        // This row has both prompt conventions. Preserve the independently
        // reported inclusive input even if later copies add cache evidence.
        explicitTotals.push([row.rid, evidence.input + evidence.output]);
      }
      if (evidence.reasoning == null) delete row.reasoning;
      if (evidence.cached == null) delete row.cache_read;
      if (evidence.writes == null) delete row.cache_write;
      if (evidence.writes1h == null) delete row.cache_write_1h;
      if (evidence.input != null && evidence.uncached == null) inclusiveInputs.push(row.rid);
    }
    const ids = new Set(selected.map(row => row.rid));
    for (const [legacy, targets] of priorKeys) {
      for (const rid of targets) if (ids.has(rid)) checkpointKeys.push([legacy, rid]);
    }
    for (const { field, property } of subsets) {
      const selectedRanges = ranges[field].map(([min, max, keys]) =>
        [min, max, keys.map(id => owners.get(id) ?? id)]).filter(([, , keys]) => keys.every(id => ids.has(id)));
      if (selectedRanges.reduce((n, range) => n + range[2].length, 0) > MAX_ROWS) throw new Error('Range inventory exceeds bound');
      if (selectedRanges.length) exportMetadata[property] = selectedRanges;
    }
    if (checkpointKeys.length > MAX_ROWS * 2 || turnKeys.length > MAX_ROWS) throw new Error('Checkpoint inventory exceeds bound');
    const limits = ranges.shared.map(([field, groups, spans]) => [field,
      groups.map(([keys, ...counts]) => [keys.map(key => owners.get(key) ?? key), ...counts]), spans])
      .filter(([, groups]) => groups.every(([keys]) => keys.every(key => ids.has(key))));
    if (limits.length) exportMetadata.sharedLimits = limits;
    if (ranges.checkpoints.reduce((n, range) => n + range[3].length, 0) > MAX_ROWS * 3) throw Error();
    if (ranges.checkpoints.length) exportMetadata.checkpointRanges = ranges.checkpoints;
    const allocations = ranges.allocations.map(([steps, keys, followed]) =>
      [steps, keys.map(id => owners.get(id) ?? id), ...(followed.length ? [followed] : [])])
      .filter(([, keys]) => keys.every(key => ids.has(key)));
    if (allocations.reduce((n, [steps, keys]) => n + steps.length + keys.length, 0) +
        ranges.boundaries.reduce((n, [, limits, members]) =>
          n + members.length + limits.reduce((m, [, parts]) => m + 1 + parts.length, 0), 0) > MAX_ROWS * 8 ||
        [allocations, ranges.boundaries, ranges.adjacent, ranges.turnLimits, ranges.endpoints, ranges.contextSteps].some(list => list.length > MAX_ROWS * 3)) throw Error();
    const steps = new Set(allocations.flatMap(([keys]) => keys));
    // A rejected step may still constrain a related closing call in a
    // narrower import. Retain only the numeric constraint, never a row.
    const endpoints = [], contextSteps = [...ranges.contextSteps];
    for (const tuple of ranges.endpoints) {
      const [step, , prior, input, output] = tuple;
      const projected = ids.has('nori-usage:' + step) || steps.has(step) || (!input && !output && prior);
      (projected ? endpoints : contextSteps).push(tuple);
    }
    if (contextSteps.length > MAX_ROWS * 3) throw Error();
    if (ranges.dimensions.size) {
      const known = new Set([...endpoints, ...contextSteps].map(([step]) => step));
      const origins = [...ranges.dimensions].filter(([step]) =>
        known.has(step) && (ranges.origins.has(step) || ranges.totals.has(step) || !ids.has('nori-usage:' + step)))
        .map(([step, tag]) => [step, ranges.origins.get(step) ?? null, tag,
          ...(ranges.totals.has(step) ? [ranges.totals.get(step)] : []),
          ...(ranges.endpointTimes.has(step) && ranges.endpointTimes.get(step) >= interval.start &&
            ranges.endpointTimes.get(step) < interval.end ? [ranges.endpointTimes.get(step),
              ...(ranges.resetTimes.get(step) >= interval.start ? [ranges.resetTimes.get(step)] : [])] : [])]);
      if (origins.length > MAX_ROWS) throw Error();
      if (origins.length) exportMetadata.origins = origins;
      const resetPairs = [...ranges.resetPairs.values()]
        .filter(([first, step]) => known.has(first) && known.has(step));
      if (resetPairs.length > MAX_ROWS) throw Error();
      if (resetPairs.length) exportMetadata.resetPairs = resetPairs;
    }
    if (endpoints.length) exportMetadata.endpoints = endpoints;
    if (contextSteps.length) exportMetadata.contextSteps = contextSteps;
    if (allocations.length) exportMetadata.allocations = allocations;
    if (ranges.adjacent.length) exportMetadata.adjacent = ranges.adjacent;
    if (ranges.boundaries.length) exportMetadata.boundaries = ranges.boundaries;
    if (ranges.turnLimits.length) exportMetadata.turnLimits = ranges.turnLimits;
    if (explicitTotals.length) exportMetadata.explicitTotals = explicitTotals;
    const neighbors = new Set(turnKeys.filter(([, kind]) => kind === 'step').map(([, , id]) => id));
    const guards = ranges.legacyConflicts.map(([target, packed]) => [owners.get(target) ?? target, packed])
      .filter(([target]) => !isUsageKey(target) || ids.has(target) || neighbors.has(target));
    if (guards.length > MAX_ROWS) throw Error();
    if (guards.length) exportMetadata.legacyConflicts = guards;
    for (const name of ['repeats', 'ledgerGuards', 'ledgerResets', 'ledgerLinks', 'priorGroups', 'callWindows', 'recoveryWindows', 'sequences', 'resetWindows']) {
      if (ranges[name].length > MAX_ROWS) throw Error();
      if (ranges[name].length) exportMetadata[name] = ranges[name];
    }
    // Nested days use the enclosing scan's inventory. Continued steps
    // reuse their recovery windows instead of storing the same blocks twice.
    if (!projection || projection.stepTimes) {
      for (const [, kind, rid] of turnKeys) {
        if (kind === 'continued') ranges.stepWindows.delete(rid.slice('nori-usage:'.length));
      }
      if (ranges.stepWindows.size) exportMetadata.stepWindows = [...ranges.stepWindows];
    }
    if (checkpointKeys.length > 4096) {
      const groups = new Map();
      for (const [old, id] of checkpointKeys) {
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(old);
      }
      exportMetadata.checkpointGroups = [...groups].map(([id, keys]) => [id, packKeys(keys)]);
    } else if (checkpointKeys.length) exportMetadata.checkpointKeys = checkpointKeys;
    if (projection?.datedCalls?.size) {
      const windows = [];
      // Keep one reference per observed call, including calls that
      // reconciliation omitted from the billable rows. The position in
      // turnKeys preserves its sequence even for repeated response IDs.
      for (const [index, key] of turnKeys.entries()) {
        const item = projection.datedCalls.get(key);
        if (!item) continue;
        const ms = ranges.referenceTimes.get(key);
        windows.push([index, callWindow(item, ms), ms]);
      }
      if (windows.length) exportMetadata.datedCallWindows = windows;
    }
    if (turnKeys.length) exportMetadata.turnKeys = turnKeys;
    if (inclusiveInputs.length) exportMetadata.inclusiveInputs = inclusiveInputs;
  }
  native ??= { matched: 0, pending: selected.length };
  const complete = readable && !sources.some(entry => entry.partialDay || entry.gaps?.length);
  return { rows: selected.map(exportedRow), ...(operations.length && { operations }), ...(partialRequests.length && { partialRequests }), coverage: { complete, readable,
    sources, pricing, native, identityConflicts: conflicts, ownership: 'Configured Nori profiles, CMO, isolated ACP and owned CLI journals' } };
}

// The isolated exporter also runs as a standalone module over stdin.
// Find the actual LA date boundaries, including 23- and 25-hour days.
const receiptDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const MAX_RECEIPT_DAYS = 32;
function receiptWindow(date) {
  const noon = Date.parse(date + 'T12:00:00Z');
  function boundary(low, high) {
    const first = receiptDate.format(low);
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (receiptDate.format(mid) === first) low = mid;
      else high = mid;
    }
    return new Date(high).toISOString();
  }
  return { start: boundary(noon - 86400000, noon), end: boundary(noon, noon + 86400000) };
}

// Select candidates without deciding whether distant identities conflict.
// Only the importer sees the reset evidence from all protected files.
function receiptSelections({ stepTimes, mixedCalls, displacedDates, copies, interval, before, after }, endpoints, turnKeys, identities) {
  const steps = new Map(), days = new Map();
  function selection(date) {
    if (days.has(date)) return;
    if (days.size >= MAX_RECEIPT_DAYS + 2) throw Error('Too many daily checkpoint selections');
    days.set(date, receiptWindow(date));
  }
  // Other files can supply increments on any day that sees the call.
  // Iterate LA calendar labels so the window also spans short/long days.
  function selectVisibleDays(ms) {
    const first = receiptDate.format(Math.max(interval.start, ms - 25 * 3600000));
    const last = receiptDate.format(Math.min(interval.end - 1, ms + 25 * 3600000));
    for (let d = Date.parse(first); d <= Date.parse(last); d += 86400000) {
      selection(new Date(d).toISOString().slice(0, 10));
    }
  }
  for (const observations of copies.values()) for (const time of observations.keys()) selectVisibleDays(Date.parse(time));
  if (before != null) selectVisibleDays(before);
  if (after != null) selectVisibleDays(after);
  for (const date of displacedDates) selection(date);
  for (const [step, turn] of endpoints) {
    const ms = stepTimes.get(step);
    if (!Number.isFinite(ms)) continue;
    if (!steps.has(turn)) steps.set(turn, new Set());
    steps.get(turn).add(receiptDate.format(ms));
  }
  for (const [turn, kind, rid] of turnKeys) {
    if (kind !== 'call' || !identities.has(rid)) continue;
    const ms = Date.parse(identities.get(rid).row.t);
    if (mixedCalls.has(rid) || steps.has(turn)) selectVisibleDays(ms);
    if (!steps.has(turn)) continue;
    for (const date of steps.get(turn)) selection(date);
    steps.get(turn).clear();
  }
  return days;
}

export async function exportNoriUsage({ config, bounds, magpieUrl, fetchImpl, now = new Date() }) {
  if (!idPattern.test(config.sourceId ?? '')) throw new Error('Export requires sourceId');
  const interval = validateBounds(bounds);
  const wide = config.codexRoots?.length && !config.profiles?.length && !config.imports?.length && !config.cmoUsage &&
    receiptDate.format(interval.start) !== receiptDate.format(interval.end - 1);
  const projection = wide ? { scans: new Map(), copies: new Map(), stepTimes: new Map(),
    mixedCalls: new Set(), displacedDates: new Set(), datedCalls: new Map(), interval } : null;
  async function select(bounds, context) {
    const exportMetadata = {};
    const result = await collectSources({ config, bounds, magpieUrl, fetchImpl, now, exportMetadata, readNativePrices: false }, context);
    packConstraints(exportMetadata);
    return { ...exportMetadata, interval: { start: new Date(bounds.start).toISOString(), end: new Date(bounds.end).toISOString() }, ...result };
  }
  const value = { schemaVersion: 1, sourceId: config.sourceId, exportedAt: new Date(now).toISOString(),
    exporterUid: process.getuid?.() ?? null, ...await select(bounds, projection) };
  if (!projection?.days?.size) return value;
  // Filtering selected rows cannot recover a checkpoint displaced by
  // a call on a different day. Preserve the daily selection and all its
  // ledger guards together. Never concatenate it with the wider rows.
  const receiptDays = [];
  for (const day of projection.days.values()) {
    if (Date.parse(day.start) < interval.start || Date.parse(day.end) > interval.end) continue;
    if (receiptDays.length >= MAX_RECEIPT_DAYS) throw Error('Too many daily checkpoint selections');
    const selection = await select(day, { scans: projection.scans });
    receiptDays.push(selection);
  }
  if (receiptDays.length) {
    value.receiptDigest = hash(JSON.stringify([value, receiptDays]));
    value.receiptDays = receiptDays;
  }
  return value;
}
/** Explicit accounting refresh only: append owned direct usage through Magpie's native ingest API.
 * Reads/previews never call this. Magpie prices the native ledger independently of receipt display rates.
 */
export async function refreshNoriUsage({ config, bounds, magpieUrl, fetchImpl = globalThis.fetch, now = new Date() }) {
  const gateway = await readNativeUsageRows({ bounds, magpieUrl, fetchImpl, via: 'through' });
  const gatewayResponseIds = gateway.filter(row => row.response_id && eligibleGateway(row)).map(gatewayEvidence);
  // Resolve immutable ledger timestamps and reject conflicts before any POST.
  const wire = new Map();
  const result = await collectSources({ config, bounds, magpieUrl, fetchImpl, gatewayResponseIds, requireNativePrices: true, now, wire });
  const origin = nativeOrigin(magpieUrl);
  let accepted = 0, skipped = 0;
  for (let offset = 0; offset < result.rows.length; offset += 500) {
    const batch = result.rows.slice(offset, offset + 500).map(row => {
      const { priced, cost, ...record } = row;
      Object.assign(record, wire.get(row.rid));
      return record;
    });
    const response = await nativeRequest(new URL('/v1/magpie/usage/requests', origin), fetchImpl,
      { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(batch) });
    if (!Number.isSafeInteger(response.accepted) || !Number.isSafeInteger(response.skipped) || response.accepted < 0 || response.skipped < 0 || response.accepted + response.skipped !== batch.length) throw new Error('Invalid native import acknowledgement');
    accepted += response.accepted; skipped += response.skipped;
  }
  const native = await applyNativeReported(result.rows, { bounds, magpieUrl, fetchImpl });
  if (native.pending) throw new Error('Native imported usage is not fully readable');
  result.coverage.pricing = 'native-reported'; result.coverage.native = native;
  return { ...result, refresh: { accepted, skipped, namespace: 'nori-usage:', mutation: 'Native append-only reported usage; no provider/rate changes' } };
}
// Failure text for the scheduler's alert: only this module's fixed messages, configured source ids,
// statuses and fixed reason strings. Never paths, payloads, provider replies or credentials.
const SAFE_FAILURES = new Set(['Incomplete owned usage coverage; refresh refused', 'Native imported usage is not fully readable',
  'Invalid native import acknowledgement', 'Conflicting native reported usage identity', 'Duplicate native reported usage identity']);
export function coverageSummary(coverage) {
  return (coverage?.sources ?? []).filter(entry => entry.status !== 'complete')
    .map(entry => `${String(entry.id ?? 'source').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40)}=${entry.status}${entry.reason ? ` (${entry.reason})` : ''}`).join('; ');
}
export function safeFailure(error) {
  const known = SAFE_FAILURES.has(error?.message) ? `: ${error.message}` : '; inspect source configuration and coverage';
  return `Nori usage export failed${known}${error?.safeSummary ? ` [${error.safeSummary}]` : ''}.`;
}
async function main(args) {
  const action = args.shift();
  if (!['export', 'refresh'].includes(action)) throw new Error('Expected export or refresh subcommand');
  const values = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--export-config', '--sources-config', '--start', '--end', '--output', '--magpie-url'].includes(args[i]) || !args[i + 1] || values[args[i]]) throw new Error('Invalid usage-source arguments');
    values[args[i]] = args[i + 1];
  }
  const config = JSON.parse(await readFile(values['--sources-config'] ?? values['--export-config'], 'utf8'));
  const options = { config, bounds: { start: values['--start'], end: values['--end'] }, magpieUrl: values['--magpie-url'] };
  const result = action === 'export' ? await exportNoriUsage(options) : await refreshNoriUsage(options);
  const output = `${JSON.stringify(result)}\n`;
  if (values['--output']) { await writeFile(resolve(values['--output']), output, { mode: 0o600, flag: 'wx' }); console.log(JSON.stringify({ output: resolve(values['--output']) })); }
  else console.log(output.trimEnd());
}
if ((process.argv[1] === '-' && import.meta.url.endsWith('/[eval1]')) || (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)) {
  main(process.argv.slice(2)).catch(error => { console.error(safeFailure(error)); process.exitCode = 1; });
}
