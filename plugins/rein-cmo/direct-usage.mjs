// Host only. Do not accept dimensions, paths or usage from an editorial tool or sandbox.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function write(path, action) {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    try { closeSync(openSync(path, 'wx', 0o600)); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const info = lstatSync(path);
    if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid() || info.mode & 0o077) throw Error();
    const db = new DatabaseSync(path, { timeout: 1000 });
    try { action(db); } finally { db.close(); }
  } catch {
    // Metering must never trigger a model retry or change an editorial verdict.
    console.warn('CMO direct usage unavailable');
  }
}

const counter = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
function counters(value) {
  const usage = value?.usageMetadata ?? value?.usage ?? value?.metadata?.usageMetadata ?? {};
  const input = counter(usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokenCount);
  const cache = counter(usage.prompt_tokens_details?.cached_tokens ?? usage.input_tokens_details?.cached_tokens ??
    usage.cached_input_tokens ?? usage.cached_tokens ?? usage.cachedContentTokenCount ?? (usage.promptTokenCount !== undefined ? 0 : null));
  const reasoning = counter(usage.completion_tokens_details?.reasoning_tokens ??
    usage.output_tokens_details?.reasoning_tokens ?? usage.reasoning_output_tokens ?? usage.thoughtsTokenCount);
  const candidates = counter(usage.candidatesTokenCount);
  const output = candidates === null ? counter(usage.completion_tokens ?? usage.output_tokens)
    : counter(candidates + (reasoning ?? 0));
  const total = counter(usage.total_tokens ?? usage.totalTokenCount);
  if (input === null || output === null || !Number.isSafeInteger(input + output) ||
      cache > input || reasoning > output || (total !== null && total !== input + output)) {
    return [null, null, null, null, total];
  }
  return [input, output, cache, reasoning, input + output];
}

// A single Google POST can have both transport and SDK evidence. Keep the
// candidate count independent of thoughts even when prompt usage is missing.
function operationEvidence(http, sdk) {
  const merged = {};
  let conflict = false;
  function add(key, value) {
    if (value == null) return;
    if (merged[key] != null && merged[key] !== value) conflict = true;
    else merged[key] = value;
  }
  for (const value of [http, sdk]) {
    if (!value) continue;
    const id = value.responseId ?? value.id;
    if (typeof id === 'string' && id.length && id.length <= 512) add('id', id);
    for (const usage of [value.usageMetadata, value.metadata?.usageMetadata, value.usage]) {
      if (!usage) continue;
      const numeric = (key, ...values) => {
        for (const n of values) add(key, counter(n));
      };
      numeric('promptTokenCount', usage.promptTokenCount, usage.input_tokens, usage.prompt_tokens);
      numeric('cachedContentTokenCount', usage.cachedContentTokenCount, usage.cached_input_tokens,
        usage.input_tokens_details?.cached_tokens, usage.prompt_tokens_details?.cached_tokens, usage.cached_tokens);
      numeric('writes', usage.cache_write_input_tokens, usage.input_tokens_details?.cache_write_tokens);
      numeric('thoughtsTokenCount', usage.thoughtsTokenCount, usage.reasoning_output_tokens,
        usage.output_tokens_details?.reasoning_tokens, usage.completion_tokens_details?.reasoning_tokens);
      numeric('writes1h', usage.cache_write_1h, usage.cacheWrite1h);
      numeric('totalTokenCount', usage.totalTokenCount, usage.total_tokens);
      numeric('output_tokens', usage.output_tokens, usage.completion_tokens);
      numeric('candidatesTokenCount', usage.candidatesTokenCount);
      const parts = usage.candidatesTokensDetails;
      if (parts == null) continue;
      // A missing count in one modality must not erase a known count in
      // another. Within a partially counted modality only a lower bound holds.
      const list = Array.isArray(parts) ? parts : [];
      const known = list.every(p => p?.modality === 'IMAGE' || p?.modality === 'TEXT');
      const complete = list.length > 0 && known && list.every(p => counter(p.tokenCount) != null);
      const sum = rows => rows.reduce((n, p) => n + (counter(p?.tokenCount) ?? 0), 0);
      const total = sum(list);
      if (!Number.isSafeInteger(total)) { conflict = true; continue; }
      if (complete) add('splitTotal', total);
      else merged.minSplit = Math.max(merged.minSplit ?? 0, total);
      for (const [kind, key, minimum] of [['IMAGE', 'splitImage', 'minImage'], ['TEXT', 'splitText', 'minText']]) {
        const rows = list.filter(p => p?.modality === kind);
        const count = sum(rows);
        if (complete || (known && rows.length && rows.every(p => counter(p.tokenCount) != null))) add(key, count);
        else if (count) merged[minimum] = Math.max(merged[minimum] ?? 0, count);
      }
    }
  }
  if ([http, sdk].some(value => value?.hasImage === true || (Array.isArray(value?.images) &&
    value.images.some(image => image?.buffer?.length && image.mimeType?.startsWith('image/'))))) merged.hasImage = 1;
  if (http?.hasText === true || sdk?.hasText === true) merged.hasText = 1;
  if (http?.imageOnly === true || sdk?.imageOnly === true) merged.imageOnly = 1;
  return { responseId: merged.id, usageMetadata: merged, conflict };
}

// Reserve before dispatch so a timeout, abort or process exit leaves an explicit gap.
// Only a provider response ID can join another source. The local attempt survives rereads.
export function beginUsage(dbPath, operation, provider, model, started = Date.now()) {
  if (!dbPath) return () => {};
  const path = dbPath + '.usage.sqlite';
  const attempt = randomUUID();
  write(path, db => {
    db.exec(`CREATE TABLE IF NOT EXISTS direct_usage (
      attempt TEXT PRIMARY KEY, started INTEGER NOT NULL, operation TEXT NOT NULL,
      provider TEXT NOT NULL, model TEXT NOT NULL, responseHash TEXT, status INTEGER,
      input INTEGER, output INTEGER, cached INTEGER, reasoning INTEGER, total INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS direct_usage_time ON direct_usage(started);
    CREATE TABLE IF NOT EXISTS direct_details (
      attempt TEXT PRIMARY KEY, writes INTEGER, imageModel TEXT, imageInput INTEGER,
      imagePixels INTEGER, imageOutput INTEGER
    ) STRICT`);
    db.prepare('INSERT INTO direct_usage(attempt,started,operation,provider,model) VALUES (?,?,?,?,?)')
      .run(attempt, started, operation, provider, model);
  });
  return (status, value, sdk) => write(path, db => {
    const isGoogleImage = operation === 'gemini-image';
    const evidence = isGoogleImage || operation.startsWith('codex-') ? operationEvidence(value, sdk) : null;
    if (isGoogleImage) value = evidence;
    const id = value?.responseId ?? value?.id;
    const hash = typeof id === 'string' && id && id.length <= 512
      ? createHash('sha256').update(JSON.stringify(['response', provider, id])).digest('hex') : null;
    const writes = evidence ? evidence.usageMetadata.writes ?? null :
      counter(value?.usage?.cache_write_input_tokens ?? value?.usage?.input_tokens_details?.cache_write_tokens ?? 0);
    const image = operation === 'codex-image' ? value?.image : null;
    let imageModel = null, input = null, pixels = null, output = null;
    if (typeof image?.model === 'string' && /^gpt-image-2\.[56]-(sunburst|flare)$/.test(image.model) &&
        [image.input, image.pixels, image.output].every(n => counter(n) !== null) && image.pixels <= image.input) {
      ({ model: imageModel, input, pixels, output } = image);
    }
    db.exec('BEGIN IMMEDIATE');
    if (evidence) {
      const metadata = evidence.usageMetadata;
      if (isGoogleImage && metadata.splitTotal != null) output = metadata.splitImage;
      db.exec(`CREATE TABLE IF NOT EXISTS operation_counters (
        attempt TEXT PRIMARY KEY, candidates INTEGER, promptTokens INTEGER, thoughts INTEGER,
        cacheRead INTEGER, outputTokens INTEGER, totalTokens INTEGER, splitTotal INTEGER, imageOnly INTEGER,
        hasImage INTEGER, hasText INTEGER, writes1h INTEGER, splitImage INTEGER, splitText INTEGER,
        minSplit INTEGER, minImage INTEGER, minText INTEGER, conflict INTEGER NOT NULL
      ) STRICT`);
      db.prepare('INSERT INTO operation_counters VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(attempt,
        metadata.candidatesTokenCount ?? null, metadata.promptTokenCount ?? null,
        metadata.thoughtsTokenCount ?? null, metadata.cachedContentTokenCount ?? null,
        metadata.output_tokens ?? null, metadata.totalTokenCount ?? null, metadata.splitTotal ?? null, metadata.imageOnly ?? null,
        metadata.hasImage ?? null, metadata.hasText ?? null, metadata.writes1h ?? null,
        metadata.splitImage ?? null, metadata.splitText ?? null, metadata.minSplit ?? null,
        metadata.minImage ?? null, metadata.minText ?? null, Number(evidence.conflict));
    }
    db.prepare('INSERT INTO direct_details VALUES (?,?,?,?,?,?)').run(attempt, writes, imageModel, input, pixels, output);
    db.prepare(`UPDATE direct_usage SET responseHash=?,status=?,input=?,output=?,cached=?,reasoning=?,total=?
      WHERE attempt=?`).run(hash, counter(status), ...counters(value), attempt);
    db.exec('COMMIT');
  });
}

export async function meteredJson(deps, operation, provider, model, url, options) {
  options.signal?.throwIfAborted();
  const finish = beginUsage(deps.dbPath, operation, provider, model);
  let response, result;
  try {
    response = await (deps.fetch ?? fetch)(url, options);
    try { result = await response.json(); }
    catch (error) { if (response.ok) throw error; }
    return { response, result };
  } finally { finish(response?.status, result); }
}
