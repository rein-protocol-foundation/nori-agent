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
    usage.cached_input_tokens ?? usage.cached_tokens ?? usage.cachedContentTokenCount);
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
    CREATE INDEX IF NOT EXISTS direct_usage_time ON direct_usage(started)`);
    db.prepare('INSERT INTO direct_usage(attempt,started,operation,provider,model) VALUES (?,?,?,?,?)')
      .run(attempt, started, operation, provider, model);
  });
  return (status, value) => write(path, db => {
    const id = value?.responseId ?? value?.id;
    const hash = typeof id === 'string' && id && id.length <= 512
      ? createHash('sha256').update(JSON.stringify(['response', provider, id])).digest('hex') : null;
    db.prepare(`UPDATE direct_usage SET responseHash=?,status=?,input=?,output=?,cached=?,reasoning=?,total=?
      WHERE attempt=?`).run(hash, counter(status), ...counters(value), attempt);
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
