import { createHash } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { beginUsage } from '../plugins/rein-cmo/direct-usage.mjs';
import { reviewReply } from '../plugins/rein-cmo/reply-review.mjs';
import { renderCodexImage, renderImage } from '../plugins/rein-cmo/images.mjs';
import { meteredResponses } from '../plugins/rein-cmo/work-sandbox.mjs';
import { illustrate, imageServer, turnUsage, imageUsage } from '../scripts/cmo-codex-images.mjs';
import { calendarDayBounds, collectMagpieUsage, renderReceiptSvg } from '../scripts/daily-agent-receipt.mjs';
import { collectNoriUsageSources, refreshNoriUsage } from '../scripts/nori-usage-sources.mjs';

const date = '2026-11-01';
const bounds = calendarDayBounds({ date });
const start = Date.parse(bounds.start);
const model = 'qwen3.8-flash';
const provider = 'bailian-token-plan';
const usage = { prompt_tokens: 10, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 6 }, total_tokens: 14 };
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cmo-usage-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dbPath = join(root, 'editorial.sqlite'), store = join(root, 'providers.json');
  const path = dbPath + '.usage.sqlite';
  const config = { cmoUsage: { path, expectedUid: process.getuid() } };
  writeFileSync(store, JSON.stringify({ providers: [provider, 'google'].map(id => ({ id, key: 'SECRET' })) }), { mode: 0o600 });
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const collect = extra => collectNoriUsageSources({ config, bounds, readNativePrices: false, ...extra });
  const reported = new Map();
  async function fetchImpl(url, options) {
    if (options.method === 'POST') {
      const batch = JSON.parse(options.body);
      const before = reported.size;
      for (const row of batch) {
        assert.equal('cost' in row, false);
        reported.set(row.rid, { ...row, priced: true, cost: 0.01 });
      }
      const accepted = reported.size - before;
      return Response.json({ accepted, skipped: batch.length - accepted });
    }
    const rows = url.searchParams.get('via') === 'reported' ? [...reported.values()] : [];
    return Response.json({ total: rows.length, offset: 0, rows });
  }
  const receipt = () => collectMagpieUsage({ date, sourcesConfig: config, fetchImpl });
  return { root, dbPath, store, path, config, collect, receipt, fetchImpl };
}

test('rewrite, independent recheck, missing counters and retries survive refresh without bodies or double pricing', async t => {
  const { dbPath, store, config, path, collect, receipt, fetchImpl } = fixture(t);
  let calls = 0;
  const body = 'How do you revoke access?';
  const review = () => reviewReply(store, { kind: 'original', body }, null, undefined, {
    dbPath, model, fetch: async () => {
      if (++calls === 1) return Response.json({ error: 'SECRET' }, { status: 429 });
      if (calls === 2) throw Error('timeout');
      const content = JSON.stringify({ verdict: 'PASS', finalText: body });
      return Response.json({ id: 'PRIVATE-' + calls, usage, choices: [{ finish_reason: 'stop', message: { content } }] });
    },
  });
  await assert.rejects(review(), { code: 'reply_review_unavailable' });
  await assert.rejects(review(), /timeout/);
  assert.equal((await review()).verdict, 'PASS');
  const { rows, coverage } = await collect();
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map(r => r.rid)).size, 2);
  assert.equal(coverage.complete, false);
  assert.equal(coverage.sources[0].gaps.length, 2);
  assert.equal(coverage.sources[0].gaps[0].failures, 1);
  assert.equal((await collect({ gatewayResponseIds: [{ provider, responseId: 'PRIVATE-3' }] })).rows.length, 1);
  const refresh = () => refreshNoriUsage({ bounds, config, fetchImpl });
  assert.equal((await refresh()).refresh.accepted, 2);
  assert.equal((await refresh()).refresh.skipped, 2);
  const summary = await receipt();
  assert.equal(summary.totals.totalTokens, 28);
  assert.equal(summary.totals.cacheReadTokens, 12);
  assert.equal(summary.totals.knownCostUsd, 2 * (4 * 0.113 + 6 * 0.014 + 4 * 0.382) / 1e6);
  assert.equal(summary.totals.estimatedCostUsd, null);
  assert.equal(summary.totals.requests, 3);
  assert.equal(summary.totals.errors, 1);
  assert.equal(summary.totals.unknownTokenRequests, 1);
  assert.match(renderReceiptSvg(summary), /qwen3.8-flash .*rewrite × 1 HTTP/);
  assert.doesNotMatch(readFileSync(path, 'latin1') + JSON.stringify(summary), /PRIVATE-|SECRET|revoke access|choices|finalText/);
});

test('host meters fragmented Responses events and excludes identities from both protected ACP exports', async t => {
  const { dbPath, collect, config, root } = fixture(t);
  const request = { model: 'gpt-6.2-astra' };
  for (const id of ['a', 'b', 'c']) {
    const response = { id, usage: { input_tokens: 11, input_tokens_details: { cached_tokens: 5 },
      output_tokens: 3, output_tokens_details: { reasoning_tokens: 2 } } };
    const bytes = Buffer.from('data: ' + JSON.stringify({ type: 'response.completed', response }) + '\r\n\r\n');
    const chunks = [bytes.subarray(0, 13), bytes.subarray(13)];
    const stream = meteredResponses(dbPath, request, async () => ({ ok: true, status: 200, body: chunks }));
    assert.deepEqual(Buffer.concat(await Array.fromAsync(stream)), bytes);
  }
  const { rows } = await collect();
  assert.deepEqual(rows.map(r => [r.in, r.cache_read, r.out, r.reasoning]), Array(3).fill([6, 5, 3, 2]));
  config.imports = rows.slice(0, 2).map((row, i) => {
    const id = 'acp-' + i, path = join(root, id);
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, sourceId: id, exportedAt: bounds.start,
      interval: bounds, coverage: { complete: true }, rows: [{ ...row, agent: id, t: new Date(start + 4).toISOString() }] }), { mode: 0o600 });
    return { id, path, expectedUid: process.getuid(), maxAgeHours: 1 };
  });
  const result = await collect({ gatewayResponseIds: [{ provider: 'openai', responseId: 'c' }] });
  assert.equal(result.rows.length, 2);
  assert.equal(result.coverage.sources.at(-1).duplicates, 2);
  assert.equal(result.coverage.sources.at(-1).excludedGateway, 1);
});

test('Codex generation and visual check price turn totals once, including a rejected image', async t => {
  const { root, dbPath, receipt } = fixture(t);
  const socket = join(root, 'art.sock');
  const server = imageServer((data, signal, _, meters) => illustrate(data, signal,
    async (dir, prompt, images, review, signal, meter) => {
      meter.usage = turnUsage(JSON.stringify({ type: 'turn.completed', usage: {
        input_tokens: 6, cached_input_tokens: 2, output_tokens: 2, text: 'SECRET' } }));
      assert.equal(meter.usage.text, undefined);
      if (review) return 'REJECT';
      mkdirSync(join(dir, 'generated_images'));
      writeFileSync(join(dir, 'generated_images/a.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    }, meters));
  server.listen(socket);
  await once(server, 'listening');
  t.after(() => server.close());
  chmodSync(socket, 0o600);
  await assert.rejects(renderCodexImage(socket, { prompt: 'sample' }, undefined, dbPath), { code: 'image_review_failed' });
  const summary = await receipt();
  assert.equal(summary.totals.estimatedCostUsd, null);
  assert.equal(summary.totals.requests, 2);
  assert.equal(summary.totals.totalTokens, 16);
  assert.equal(summary.totals.knownCostUsd, 0.0000564);
  assert.deepEqual(summary.coverage.cmo.gaps.map(g => [g.operation, g.knownTokens]), [['codex-image-tool', null]]);
  assert.match(renderReceiptSvg(summary), /cost unknown/);
});

test('Gemini image generation and visual review retain distinct evidence, thoughts and omitted zero cache', async t => {
  const { dbPath, store, collect, receipt } = fixture(t);
  await renderImage(store, { prompt: 'sample' }, undefined, { dbPath,
    generateImage: async () => ({ images: [{ buffer: Buffer.from('ffd8ff', 'hex'), mimeType: 'image/jpeg' }] }),
    fetch: async () => Response.json({ usageMetadata: { promptTokenCount: 11, cachedContentTokenCount: 4,
      candidatesTokenCount: 2, thoughtsTokenCount: 3, totalTokenCount: 16 },
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'PASS' }] } }] }),
  });
  beginUsage(dbPath, 'rewrite', 'google', 'gemini-3.8-flash')(200, {
    usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 2, totalTokenCount: 13 } });
  const { rows, coverage } = await collect();
  assert.deepEqual(rows.map(r => [r.in, r.cache_read, r.out, r.reasoning]), [[7, 4, 5, 3], [11, 0, 2, 0]]);
  assert.deepEqual(coverage.sources[0].gaps.map(g => g.knownTokens), [null]);
  const { totals } = await receipt();
  assert.equal(totals.totalTokens, 29);
  assert.equal(totals.unsplitInputTokens, 0);
  assert.equal(totals.cacheReadPercent, null);
  assert.equal(totals.unknownTokenRequests, 1);
});

test('25-hour day uses dispatch instants, deduplicates response IDs and never reconstructs pre-capture history', async t => {
  const { dbPath, collect, config, path } = fixture(t);
  const end = Date.parse(bounds.end);
  assert.equal(end - start, 25 * 3600000);
  for (const [at, id] of [[start, 'same'], [start + 1, 'same'], [end - 1, 'retry'], [end, 'next']]) {
    beginUsage(dbPath, 'rewrite', provider, model, at)(200, { id, usage });
  }
  assert.deepEqual((await collect()).rows.map(row => row.t), [bounds.start, new Date(end - 1).toISOString()]);
  const prior = await collect({ bounds: calendarDayBounds({ date: '2026-10-31' }) });
  assert.equal(prior.coverage.complete, false);
  assert.equal(prior.rows.length, 0);
  config.cmoUsage.expectedUid++;
  assert.equal((await collect()).coverage.readable, false);
  config.cmoUsage.expectedUid--;
  const db = new DatabaseSync(path);
  db.exec("UPDATE direct_usage SET model='SECRET'");
  db.close();
  assert.doesNotMatch(JSON.stringify(await collect()), /SECRET/);
  assert.equal((await collect()).coverage.readable, false);
});

test('a conflicting response blocks refresh, a missing configuration reports unknown, and a stale bridge invents no review', async t => {
  const { dbPath, root, config, fetchImpl, collect } = fixture(t);
  const summary = await collectMagpieUsage({ date, sourcesConfig: {}, fetchImpl });
  assert.match(renderReceiptSvg(summary), /CMO direct usage unknown/);
  const socket = join(root, 'old.sock');
  const server = imageServer(async () => Buffer.from('89504e470d0a1a0a', 'hex'));
  server.listen(socket);
  await once(server, 'listening');
  t.after(() => server.close());
  chmodSync(socket, 0o600);
  await renderCodexImage(socket, { prompt: 'sample' }, undefined, dbPath);
  const gaps = (await collect()).coverage.sources[0].gaps;
  assert.deepEqual(gaps.map(g => [g.operation, g.unknownTokens]), [['codex-image', 1]]);
  for (const n of [4, 5]) beginUsage(dbPath, 'rewrite', provider, model)(200, {
    id: 'duplicate', usage: { ...usage, completion_tokens: n, total_tokens: 10 + n } });
  assert.equal((await collect()).coverage.identityConflicts, 1);
  await assert.rejects(refreshNoriUsage({ bounds, config, fetchImpl }), /Incomplete owned usage coverage/);
});

test('sandbox failure preserves the native failure result without passing the usage path into the sandbox payload', async t => {
  const { dbPath } = fixture(t);
  const { privateWork } = await import('../plugins/rein-cmo/private-work.mjs');
  let payload, target;
  const work = privateWork({
    authorize: async () => ({ dbPath, scope: ['synthetic'] }),
    sandbox: async (params, signal, sensitive, relay, path) => {
      payload = params;
      target = path;
      throw Error('unavailable');
    },
  });
  const result = await work({ assertInvocationCurrent() {} }, { action: 'acp', task: 'test' });
  assert.equal(target, dbPath);
  assert.deepEqual(payload, { action: 'acp', task: 'test', files: [] });
  assert.match(JSON.stringify(result.details), /failed/);
});

function addAcpExport(root, config, row, interval) {
  const path = join(root, 'acp.json');
  writeFileSync(path, JSON.stringify({ schemaVersion: 1, sourceId: 'acp', exportedAt: bounds.start,
    interval, coverage: { complete: true }, rows: [{ ...row, agent: 'acp' }] }), { mode: 0o600 });
  config.imports = [{ id: 'acp', path, expectedUid: process.getuid(), maxAgeHours: 1 }];
}

test('dispatch and ACP completion one second either side of midnight count once across separate daily exports', async t => {
  const { dbPath, collect, root, config, fetchImpl, receipt } = fixture(t);
  const next = calendarDayBounds({ date: '2026-11-02' });
  const midnight = Date.parse(bounds.end);
  beginUsage(dbPath, 'sandbox', 'openai', 'gpt-6.2-astra', midnight - 1000)(200, { id: 'across', usage });
  const [row] = (await collect()).rows;
  assert.equal((await receipt()).totals.totalTokens, 14);
  addAcpExport(root, config, { ...row, t: new Date(midnight + 1000).toISOString() }, next);
  assert.deepEqual((await collect({ bounds: next })).rows, []);
  const second = await collectMagpieUsage({ date: next.date, sourcesConfig: config, fetchImpl });
  assert.equal(second.totals.requests, 0);
  assert.equal(second.totals.totalTokens, 0);
  assert.equal((await refreshNoriUsage({ bounds: next, config, fetchImpl })).refresh.accepted, 0);
});

test('a late ACP export cannot move an immutable CMO dispatch timestamp or hide conflicting counters', async t => {
  const { dbPath, root, config, fetchImpl, receipt } = fixture(t);
  beginUsage(dbPath, 'sandbox', 'openai', 'gpt-6.2-astra', start)(200, { id: 'late', usage });
  const refresh = () => refreshNoriUsage({ bounds, config, fetchImpl });
  const [row] = (await refresh()).rows;
  const acp = { ...row, t: new Date(start + 30000).toISOString() };
  addAcpExport(root, config, acp, bounds);
  const again = await refresh();
  assert.equal(again.rows[0].t, bounds.start);
  assert.equal(again.refresh.skipped, 1);
  assert.equal((await receipt()).totals.totalTokens, 14);
  addAcpExport(root, config, { ...acp, out: 9 }, bounds);
  await assert.rejects(refresh(), /Incomplete owned usage coverage/);
});

test('an ACP completion already recorded after midnight keeps its original day when CMO is enabled', async t => {
  const { dbPath, collect, root, config, fetchImpl } = fixture(t);
  const next = calendarDayBounds({ date: '2026-11-02' });
  const midnight = Date.parse(bounds.end);
  beginUsage(dbPath, 'sandbox', 'openai', 'gpt-6.2-astra', midnight - 1000)(200, { id: 'existing', usage });
  const [row] = (await collect()).rows;
  const completion = new Date(midnight + 1000).toISOString();
  addAcpExport(root, config, { ...row, t: completion }, next);
  const first = await refreshNoriUsage({ bounds: next, config: { imports: config.imports }, fetchImpl });
  assert.equal(first.refresh.accepted, 1);
  const prior = await refreshNoriUsage({ bounds, config: { cmoUsage: config.cmoUsage }, fetchImpl });
  assert.deepEqual(prior.rows, []);
  assert.deepEqual(prior.coverage.native, { matched: 0, pending: 0 });
  const again = await refreshNoriUsage({ bounds: next, config, fetchImpl });
  assert.equal(again.rows[0].t, completion);
  assert.equal(again.refresh.skipped, 1);
  assert.equal((await collectMagpieUsage({ date: next.date, sourcesConfig: config, fetchImpl })).totals.totalTokens, 14);
});

test('native Gemini rendering retains compressed response counters without copying content or a concurrent call', async t => {
  const { dbPath, store, receipt, path } = fixture(t);
  await renderImage(store, { prompt: 'sample' }, undefined, { dbPath,
    generateImage: async () => {
      const request = { origin: 'https://generativelanguage.googleapis.com', method: 'POST',
        path: '/v1beta/models/gemini-3.1-flash-image:generateContent' };
      const publish = (name, data) => channel('undici:request:' + name).publish({ request, ...data });
      publish('create');
      publish('headers', { response: { statusCode: 200, headers: ['content-encoding', 'gzip'] } });
      const bytes = gzipSync(JSON.stringify({ secret: 'PRIVATE-MEDIA', usageMetadata: {
        promptTokenCount: 10, candidatesTokenCount: 1122, thoughtsTokenCount: 3, totalTokenCount: 1135,
        candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }, { modality: 'TEXT', tokenCount: 2 }],
      } }));
      publish('bodyChunkReceived', { chunk: bytes.subarray(0, 20) });
      publish('bodyChunkReceived', { request: { ...request }, chunk: Buffer.from('unrelated') });
      publish('bodyChunkReceived', { chunk: bytes.subarray(20) });
      return { images: [{ buffer: Buffer.from('ffd8ff', 'hex'), mimeType: 'image/jpeg' }] };
    },
    fetch: async () => Response.json({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 },
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'PASS' }] } }] }),
  });
  const summary = await receipt();
  assert.equal(summary.totals.totalTokens, 1147);
  assert.equal(summary.totals.imageOutputTokens, 1120);
  assert.equal(summary.totals.estimatedCostUsd, 0.067235);
  assert.match(renderReceiptSvg(summary), /1,120 image output/);
  assert.doesNotMatch(readFileSync(path, 'latin1') + JSON.stringify(summary), /PRIVATE-MEDIA/);
});

test('independent Codex tool usage adds only separately evidenced text, pixel input and output', async t => {
  const { dbPath, receipt } = fixture(t);
  const metadata = { model: 'gpt-image-2.6-flare', revisedPrompt: 'SECRET',
    usage: { input_tokens: 30, input_tokens_details: { image_tokens: 20, text_tokens: 10 }, output_tokens: 1000 } };
  const event = JSON.stringify({ type: 'item.completed', item: { type: 'image_generation', image_metadata: metadata } });
  assert.equal(imageUsage(event + '\n' + event), null);
  const image = imageUsage(event);
  assert.doesNotMatch(JSON.stringify(image), /SECRET/);
  beginUsage(dbPath, 'codex-image', 'openai', 'gpt-6.2-sol')(null, { image,
    usage: { input_tokens: 10, cached_input_tokens: 5, cache_write_input_tokens: 2, output_tokens: 2 } });
  const summary = await receipt();
  assert.equal(summary.totals.totalTokens, 1042);
  assert.equal(summary.totals.imageInputTokens, 20);
  assert.equal(summary.totals.imageOutputTokens, 1000);
  assert.equal(summary.totals.estimatedCostUsd, 0.0302415);
  assert.deepEqual(summary.coverage.cmo.gaps, []);
});

test('upgrading a legacy ledger preserves existing rows and never prices an unknown image split as text', async t => {
  const { path, dbPath, receipt } = fixture(t);
  beginUsage(dbPath, 'rewrite', provider, model)(200, { usage });
  const db = new DatabaseSync(path);
  db.exec('DROP TABLE direct_details');
  db.close();
  assert.equal((await receipt()).totals.totalTokens, 14);
  beginUsage(dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, {
    usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 100, totalTokenCount: 111 },
  });
  const result = await receipt();
  assert.equal(result.totals.totalTokens, 125);
  assert.equal(result.totals.unpricedRequests, 1);
  assert.equal(result.totals.estimatedCostUsd, null);
  assert.equal(result.coverage.cmo.gaps[0].operation, 'gemini-image-split');
});

function imageEvidence(responseId, pixels, count = 100) {
  return { responseId, usageMetadata: { promptTokenCount: 11, candidatesTokenCount: count,
    totalTokenCount: 11 + count, ...(pixels != null && { candidatesTokensDetails: [
      { modality: 'IMAGE', tokenCount: pixels }, { modality: 'TEXT', tokenCount: count - pixels },
    ] }) } };
}

function googlePost(status, body, compress = false) {
  const request = { origin: 'https://generativelanguage.googleapis.com', method: 'POST',
    path: '/v1beta/models/gemini-3.1-flash-image:generateContent' };
  const publish = (name, data) => channel('undici:request:' + name).publish({ request, ...data });
  publish('create');
  publish('headers', { response: { statusCode: status, headers: compress ? ['content-encoding', 'gzip'] : [] } });
  const json = JSON.stringify(body);
  const bytes = compress ? gzipSync(json) : Buffer.from(json);
  publish('bodyChunkReceived', { chunk: bytes.subarray(0, 9) });
  return () => {
    publish('bodyChunkReceived', { chunk: bytes.subarray(9) });
    publish('trailers');
  };
}

function renderObserved({ dbPath, store }, dispatch, sdk = {}) {
  return renderImage(store, { prompt: 'sample' }, undefined, { dbPath,
    generateImage: async () => {
      await dispatch();
      return { ...sdk, images: [{ buffer: Buffer.from('ffd8ff', 'hex'), mimeType: 'image/jpeg' }] };
    },
    fetch: async () => Response.json({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 },
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'PASS' }] } }] }),
  });
}

async function assertConflict({ collect, receipt, config, fetchImpl }) {
  const { coverage, operations } = await collect();
  assert.equal(coverage.identityConflicts, 1);
  assert.equal(coverage.complete, false);
  assert.equal(coverage.readable, false);
  assert.equal(operations, undefined);
  let posts = 0;
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl(url, options) {
    if (options.method === 'POST') posts++;
    return fetchImpl(url, options);
  } }), /refresh refused/);
  assert.equal(posts, 0);
  const summary = await receipt();
  assert.equal(summary.totals.estimatedCostUsd, null);
  assert.equal(summary.totals.imageOutputTokens, undefined);
  return summary;
}

for (const reverse of [false, true]) {
  test('native Google image split conflict blocks refresh, reverse=' + reverse, async t => {
    const f = fixture(t);
    await renderObserved(f, () => {
      for (const n of reverse ? [90, 100] : [100, 90]) googlePost(200, imageEvidence('same', n))();
    });
    const { totals } = await assertConflict(f);
    assert.equal(totals.totalTokens, 12); // Only the uncontested visual review.
    assert.equal(totals.knownCostUsd, 0.000015);
  });

  test('different totals for one response never select a price, reverse=' + reverse, async t => {
    const f = fixture(t);
    for (const n of reverse ? [101, 100] : [100, 101]) {
      beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, imageEvidence('same', n, n));
    }
    assert.equal((await assertConflict(f)).totals.knownCostUsd, 0);
  });

  test('matching fragments keep one complete image split, reverse=' + reverse, async t => {
    const f = fixture(t);
    const events = [imageEvidence('same', null), imageEvidence('same', 100), imageEvidence('same', 100)];
    for (const value of reverse ? events.reverse() : events) {
      beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
    }
    const { coverage, totals } = await f.receipt();
    assert.equal(coverage.cmo.duplicates, 2);
    assert.equal(coverage.supplemental.complete, true);
    assert.equal(totals.totalTokens, 111);
    assert.equal(totals.estimatedCostUsd, 0.0060055);
  });
}

test('a Google retry retains 429 without counters and the successful image', async t => {
  const f = fixture(t);
  await renderObserved(f, () => {
    googlePost(429, { error: 'PRIVATE-ERROR' }, true)();
    googlePost(200, imageEvidence('retry', 100))();
  });
  const { totals, coverage } = await f.receipt();
  assert.equal(totals.requests, 3);
  assert.equal(totals.errors, 1);
  assert.equal(totals.unknownTokenRequests, 1);
  assert.equal(totals.totalTokens, 123);
  assert.equal(totals.estimatedCostUsd, null);
  assert.equal(coverage.cmo.gaps[0].failures, 1);
  assert.doesNotMatch(readFileSync(f.path, 'latin1'), /PRIVATE-ERROR/);
});

test('interleaved Google POSTs keep independent bodies, encodings and dispatch times', async t => {
  const f = fixture(t);
  await renderObserved(f, () => {
    const first = googlePost(200, imageEvidence('one', 100), true);
    t.mock.timers.tick(10);
    googlePost(200, imageEvidence('two', 90))();
    first();
  });
  assert.deepEqual((await f.collect()).operations.map(x => [Date.parse(x.t) - start, x.imageOutput]), [[0, 100], [10, 90]]);
  const { totals } = await f.receipt();
  assert.equal(totals.totalTokens, 234);
  assert.equal(totals.imageOutputTokens, 190);
  assert.equal(totals.errors, 0);
});

test('Google rejection preserves the original error and both attempts without assuming success', async t => {
  const f = fixture(t);
  const error = new Error('rate limited');
  await assert.rejects(renderObserved(f, () => {
    googlePost(429, { error: 'private' })();
    googlePost(429, { error: 'private' })();
    throw error;
  }), e => e === error);
  const { totals } = await f.receipt();
  assert.equal(totals.requests, 2);
  assert.equal(totals.errors, 2);
  assert.equal(totals.estimatedCostUsd, null);
});

test('Codex image tool conflicts invalidate the whole turn even when output totals agree', async t => {
  const f = fixture(t);
  for (const pixels of [20, 21]) {
    beginUsage(f.dbPath, 'codex-image', 'openai', 'gpt-6.2-sol')(null, { id: 'same',
      image: { model: 'gpt-image-2.6-flare', input: 30, pixels, output: 1000 },
      usage: { input_tokens: 10, cached_input_tokens: 5, output_tokens: 2 } });
  }
  await assertConflict(f);
});

test('missing Google counters preserve the response identity for a later complete observation', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, { responseId: 'same' })());
  await renderObserved(f, () => googlePost(200, imageEvidence('same', 100))());
  const { totals, coverage } = await f.receipt();
  assert.equal(coverage.cmo.duplicates, 1);
  assert.equal(coverage.supplemental.complete, true);
  assert.equal(totals.totalTokens, 135);
});

test('a transport with no diagnostics retains SDK usage and creates only one generation record', async t => {
  const f = fixture(t);
  await renderImage(f.store, { prompt: 'sample' }, undefined, { dbPath: f.dbPath,
    generateImage: async () => ({ ...imageEvidence('sdk', 100),
      images: [{ buffer: Buffer.from('ffd8ff', 'hex'), mimeType: 'image/jpeg' }] }),
    fetch: async () => Response.json({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 },
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'PASS' }] } }] }),
  });
  const { totals } = await f.receipt();
  assert.equal(totals.requests, 2);
  assert.equal(totals.totalTokens, 123);
});

test('SDK counters after throttling belong only to a unique successful POST', async t => {
  const f = fixture(t);
  const generateImage = async () => {
    googlePost(429, {})();
    googlePost(200, { responseId: 'retry', usageMetadata: {} })();
    return { ...imageEvidence('retry', 100), images: [{ buffer: Buffer.from('ffd8ff', 'hex'), mimeType: 'image/jpeg' }] };
  };
  await renderImage(f.store, { prompt: 'sample' }, undefined, { dbPath: f.dbPath, generateImage,
    fetch: async () => Response.json({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 },
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'PASS' }] } }] }),
  });
  const { operations, partialRequests } = await f.collect();
  assert.deepEqual(operations.map(row => row.imageOutput), [100]);
  assert.deepEqual(partialRequests.map(row => [row.status, row.total]), [[429, null]]);
});

for (const reverse of [false, true]) {
  test('image and reasoning counts must fit the combined output, reverse=' + reverse, async t => {
    const f = fixture(t);
    const split = imageEvidence('same', 100);
    delete split.usageMetadata.promptTokenCount;
    const counted = imageEvidence('same', null, 90);
    counted.usageMetadata.thoughtsTokenCount = 10;
    counted.usageMetadata.totalTokenCount = 111;
    for (const value of reverse ? [counted, split] : [split, counted]) {
      beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
    }
    assert.equal((await assertConflict(f)).totals.knownCostUsd, 0);
  });
}

for (const reverse of [false, true]) {
  for (const partial of [false, true]) {
    test(`text cannot become reasoning for one response, reverse=${reverse}, partial=${partial}`, async t => {
      const f = fixture(t);
      const text = imageEvidence('same', 90);
      if (partial) delete text.usageMetadata.promptTokenCount;
      const thought = imageEvidence('same', 90, 90);
      thought.usageMetadata.thoughtsTokenCount = 10;
      thought.usageMetadata.totalTokenCount = 111;
      for (const value of reverse ? [thought, text] : [text, thought]) {
        beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
      }
      beginUsage(f.dbPath, 'rewrite', provider, model)(200, { usage });
      await assertConflict(f);
    });
  }
}

test('Google SDK identity fills a missing HTTP ID even with full HTTP counters', async t => {
  const f = fixture(t);
  for (let i = 0; i < 2; i++) {
    await renderObserved(f, () => googlePost(200, imageEvidence(undefined, 100))(), imageEvidence('one', 100));
  }
  const receipt = await f.receipt();
  assert.equal(receipt.totals.totalTokens, 135);
  assert.equal(receipt.coverage.cmo.duplicates, 1);
});

test('Google SDK complements sparse HTTP metadata but cannot override a known split', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, { responseId: 'one', usageMetadata: { totalTokenCount: 111 } })(),
    imageEvidence('one', 100));
  assert.equal((await f.receipt()).totals.totalTokens, 123);
  await renderObserved(f, () => googlePost(200, imageEvidence('one', 90))(), imageEvidence('one', 100));
  await assertConflict(f);
});

test('a conflict within one Google response blocks refresh without any stable ID', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, imageEvidence(undefined, 90))(), imageEvidence(undefined, 100));
  await assertConflict(f);
});

test('only an exact SDK identity can supplement one of two successful Google POSTs', async t => {
  const f = fixture(t);
  await renderObserved(f, () => {
    googlePost(200, { responseId: 'other' })();
    googlePost(200, { responseId: 'matched' })();
  }, imageEvidence('matched', 90));
  const { operations, partialRequests } = await f.collect();
  assert.deepEqual(operations.map(row => row.imageOutput), [90]);
  assert.deepEqual(partialRequests.map(row => row.total), [null]);
});

function dropGoogleDetails(path) {
  const db = new DatabaseSync(path);
  try { db.exec('DROP TABLE operation_counters'); } finally { db.close(); }
}

test('new thought evidence cannot exceed the non-image remainder of a legacy response', async t => {
  const f = fixture(t);
  const add = value => beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
  add(imageEvidence('legacy', 100));
  dropGoogleDetails(f.path);
  assert.equal((await f.receipt()).totals.totalTokens, 111);
  add({ responseId: 'legacy', usageMetadata: { thoughtsTokenCount: 10, totalTokenCount: 111 } });
  await assertConflict(f);
});

for (const reverse of [false, true]) {
  test('standalone modality details must agree with a complete response, reverse=' + reverse, async t => {
    const f = fixture(t);
    const split = imageEvidence('same', 90).usageMetadata.candidatesTokensDetails;
    const complete = imageEvidence('same', 100);
    const sparse = { responseId: 'same', usageMetadata: { candidatesTokensDetails: split } };
    for (const value of reverse ? [sparse, complete] : [complete, sparse]) {
      beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
    }
    await assertConflict(f);
  });
}

test('standalone modality details can fill an otherwise unknown split', async t => {
  const f = fixture(t);
  const split = imageEvidence('same', 90).usageMetadata.candidatesTokensDetails;
  for (const value of [imageEvidence('same', null), { responseId: 'same', usageMetadata: { candidatesTokensDetails: split } }]) {
    beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
  }
  const { totals } = await f.receipt();
  assert.equal(totals.imageOutputTokens, 90);
  assert.equal(totals.totalTokens, 111);
  assert.equal(totals.estimatedCostUsd, 0.0054355);
});

test('sparse HTTP total cannot be smaller than the SDK prompt plus candidates', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, { usageMetadata: { totalTokenCount: 110 } })(),
    { usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 100 } });
  await assertConflict(f);
});

test('a standalone SDK output count constrains later observations', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, imageEvidence('same', 100))());
  await renderObserved(f, () => googlePost(200, { responseId: 'same' })(), { usage: { output_tokens: 120 } });
  await assertConflict(f);
});

test('a sparse CLI observation neither fabricates zero cache writes nor hides an output conflict', async t => {
  const f = fixture(t);
  const add = usage => beginUsage(f.dbPath, 'codex-visual', 'openai', 'gpt-6.2-sol')(null, { id: 'turn', usage });
  add({ output_tokens: 2 });
  add({ input_tokens: 10, cached_input_tokens: 3, cache_write_input_tokens: 2, output_tokens: 2 });
  assert.deepEqual((await f.collect()).operations.map(r => [r.in, r.cache_write]), [[5, 2]]);
  add({ output_tokens: 3 });
  await assertConflict(f);
});

function onlyImage(responseId) {
  return { responseId, candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png' } }] } }] };
}

for (const reverse of [true, false]) {
  test('an image-only response rules out mixed output even across POSTs, reverse=' + reverse, async t => {
    const f = fixture(t);
    const events = [onlyImage('same'), imageEvidence('same', 90)];
    await renderObserved(f, () => {
      for (const event of reverse ? events.reverse() : events) googlePost(200, event)();
    });
    await assertConflict(f);
  });

  test('compatible sparse thoughts and modality evidence reach the receipt, reverse=' + reverse, async t => {
    const f = fixture(t);
    const events = [{ responseId: 'same', usage: { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0 } },
      { responseId: 'same', usageMetadata: { candidatesTokenCount: 90, thoughtsTokenCount: 10 } }, onlyImage('same')];
    await renderObserved(f, () => {
      for (const event of reverse ? events.reverse() : events) {
        if (event.usage) beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, event);
        else googlePost(200, event)();
      }
    });
    const { totals } = await f.receipt();
    assert.equal(totals.reasoningTokens, 10);
    assert.equal(totals.totalTokens, 123);
    assert.equal(totals.imageOutputTokens, 90);
    assert.equal(totals.estimatedCostUsd, 0.0054505);
  });
}

function importResponse(f, provider, model, output) {
  const path = join(f.root, 'owned.json');
  const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['response', provider, 'same'])).digest('hex');
  const row = { t: bounds.start, rid, provider, model, in: 11, out: output, cache_read: 0,
    cache_write: 0, reasoning: 0, status: 200, agent: 'nori:owned:cli' };
  writeFileSync(path, JSON.stringify({ sourceId: 'owned', schemaVersion: 1, exportedAt: bounds.start,
    coverage: { complete: true }, interval: bounds, rows: [row] }), { mode: 0o600 });
  f.config.imports = [{ id: 'owned', path, expectedUid: process.getuid(), maxAgeHours: 1 }];
}

for (const [operation, route, name] of [['gemini-image', 'google', 'gemini-3.1-flash-image'],
  ['codex-visual', 'openai', 'gpt-6.2-sol']]) {
  for (const sparse of [true, false]) {
    test(`${operation} conflicts with an imported response do not enter the subtotal, sparse=${sparse}`, async t => {
      const f = fixture(t);
      importResponse(f, route, name, 99);
      beginUsage(f.dbPath, operation, route, name)(200, { id: 'same', usage: sparse ?
        { total_tokens: 111 } : { input_tokens: 11, cached_input_tokens: 0, output_tokens: 100 } });
      const { totals } = await assertConflict(f);
      assert.equal(totals.totalTokens, 0);
      assert.equal(totals.knownCostUsd, 0);
    });
  }
}

for (const reverse of [false, true]) {
  test('Google defaults follow sparse counter reconciliation, reverse=' + reverse, async t => {
    const f = fixture(t);
    const events = [{ responseId: 'same', usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 90 },
      imageOnly: true }, { responseId: 'same', usageMetadata: { thoughtsTokenCount: 4, cachedContentTokenCount: 4 } }];
    for (const value of reverse ? events.reverse() : events) {
      beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
    }
    const { totals, coverage } = await f.receipt();
    assert.equal(coverage.supplemental.identityConflicts, 0);
    assert.equal(totals.totalTokens, 105);
    assert.equal(totals.cacheReadTokens, 4);
    assert.equal(totals.reasoningTokens, 4);
  });
}

test('an imported image keeps its rate split locally without changing native rows', async t => {
  const f = fixture(t);
  importResponse(f, 'google', 'gemini-3.1-flash-image', 100);
  beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, imageEvidence('same', 90));
  const result = await refreshNoriUsage({ config: f.config, bounds, fetchImpl: f.fetchImpl });
  assert.equal(result.rows.length, 1);
  assert.equal('imageOutput' in result.rows[0], false);
  const { totals } = await f.receipt();
  assert.equal(totals.totalTokens, 111);
  assert.equal(totals.estimatedCostUsd, 0.0054355);
});

test('an imported CLI turn does not suppress the separately metered image tool', async t => {
  const f = fixture(t);
  importResponse(f, 'openai', 'gpt-6.2-sol', 100);
  beginUsage(f.dbPath, 'codex-image', 'openai', 'gpt-6.2-sol')(null, { id: 'same',
    image: { model: 'gpt-image-2.6-flare', input: 30, pixels: 20, output: 1000 },
    usage: { input_tokens: 11, cached_input_tokens: 0, output_tokens: 100 } });
  const { totals } = await f.receipt();
  assert.equal(totals.requests, 2);
  assert.equal(totals.totalTokens, 1141);
  assert.equal(totals.imageOutputTokens, 1000);
});

test('gateway matches count once with local image details and exclude disputed use', async t => {
  const f = fixture(t);
  const gateway = { t: bounds.start, response_id: 'same', agent: 'gateway', provider: 'google',
    model: 'models/gemini-3.1-flash-image', in: 11, out: 100, status: 200, priced: false,
    cache_read: 0, cache_write: 0, cost: 0 };
  const fetchImpl = async url => {
    const rows = url.searchParams.get('via') === 'through' ? [gateway] : [];
    return Response.json({ offset: 0, total: rows.length, rows });
  };
  const receipt = () => collectMagpieUsage({ date, sourcesConfig: f.config, fetchImpl });
  beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, imageEvidence('same', 90));
  const result = await receipt();
  assert.equal(result.totals.totalTokens, 111);
  assert.equal(result.totals.estimatedCostUsd, 0.0054355);
  gateway.out = 99;
  const disputed = await receipt();
  assert.equal(disputed.coverage.supplemental.identityConflicts, 1);
  assert.equal(disputed.totals.knownCostUsd, 0);
  assert.equal(disputed.totals.totalTokens, 0);
  await assert.rejects(refreshNoriUsage({ config: f.config, bounds, fetchImpl }), /refresh refused/);
});

function withGateway(f, overrides) {
  const rows = overrides.map((extra, i) => ({ t: bounds.start, response_id: 'same', rid: 'attempt-' + i,
    agent: 'gateway', provider: 'google', model: 'gemini-3.1-flash-image', in: 11, out: 100, status: 200,
    priced: false, cache_read: 0, cache_write: 0, cost: 0, ...extra }));
  const fetchImpl = async (url, options) => {
    if (options.method === 'POST') throw Error('unexpected POST');
    const page = url.searchParams.get('via') === 'through' ? rows : [];
    return Response.json({ offset: 0, total: page.length, rows: page });
  };
  return { ...f, fetchImpl, receipt: () => collectMagpieUsage({ date, sourcesConfig: f.config, fetchImpl }) };
}

function googleRecord(f, value = imageEvidence('same', 90)) {
  beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image')(200, value);
}

test('a matching gateway cannot hide an imported conflict', async t => {
  const f = withGateway(fixture(t), [{}]);
  importResponse(f, 'google', 'gemini-3.1-flash-image', 99);
  googleRecord(f);
  const result = await f.receipt();
  assert.equal(result.totals.totalTokens, 0);
  assert.equal(result.coverage.supplemental.identityConflicts, 1);
  await assert.rejects(refreshNoriUsage({ config: f.config, bounds, fetchImpl: f.fetchImpl }), /refresh refused/);
});

for (const reverse of [false, true]) {
  test('all conflicting imports are excluded, reverse=' + reverse, async t => {
    const f = fixture(t);
    googleRecord(f);
    importResponse(f, 'google', 'gemini-3.1-flash-image', 100);
    const source = f.config.imports[0];
    const payload = JSON.parse(readFileSync(source.path));
    payload.sourceId = 'second';
    payload.rows[0].out = 99;
    const path = join(f.root, 'second.json');
    writeFileSync(path, JSON.stringify(payload), { mode: 0o600 });
    f.config.imports.push({ ...source, id: 'second', path });
    if (reverse) f.config.imports.reverse();
    assert.equal((await assertConflict(f)).totals.knownCostUsd, 0);
  });
}

test('matching gateway attempts with one response count only once', async t => {
  const f = withGateway(fixture(t), [{}, {}]);
  googleRecord(f);
  const { totals } = await f.receipt();
  assert.equal(totals.totalTokens, 111);
  assert.equal(totals.imageOutputTokens, 90);
  assert.equal(totals.estimatedCostUsd, 0.0054355);
});

test('a missing gateway cache counter does not erase an input lower bound', async t => {
  const f = withGateway(fixture(t), [{ in: 55, cache_write: undefined }]);
  googleRecord(f);
  assert.equal((await f.receipt()).coverage.supplemental.identityConflicts, 1);
  await assert.rejects(refreshNoriUsage({ config: f.config, bounds, fetchImpl: f.fetchImpl }), /refresh refused/);
});

for (const imported of [true, false]) {
  test('missing native reasoning accepts observed thoughts, imported=' + imported, async t => {
    const f = withGateway(fixture(t), imported ? [] : [{}]);
    if (imported) {
      importResponse(f, 'google', 'gemini-3.1-flash-image', 100);
      const path = f.config.imports[0].path;
      const payload = JSON.parse(readFileSync(path));
      delete payload.rows[0].reasoning;
      writeFileSync(path, JSON.stringify(payload));
    }
    const value = imageEvidence('same', 90, 90);
    value.usageMetadata.thoughtsTokenCount = 10;
    value.usageMetadata.totalTokenCount = 111;
    googleRecord(f, value);
    const { totals, coverage } = await f.receipt();
    assert.equal(coverage.supplemental.complete, true);
    assert.equal(totals.reasoningTokens, 10);
    assert.equal(totals.totalTokens, 111);
  });
}

test('served model replaces auto for both receipt and refresh', async t => {
  const f = withGateway(fixture(t), [{ model: 'auto', served: 'gemini-3.1-flash-image' }]);
  googleRecord(f);
  assert.equal((await f.receipt()).totals.estimatedCostUsd, 0.0054355);
  assert.equal((await refreshNoriUsage({ config: f.config, bounds, fetchImpl: f.fetchImpl })).refresh.accepted, 0);
});

test('ambiguous gateway cache components keep the known total without a price', async t => {
  const f = withGateway(fixture(t), [{ in: 7, cache_read: undefined, cache_write: undefined }]);
  googleRecord(f);
  const { totals, coverage } = await f.receipt();
  assert.equal(totals.totalTokens, 111);
  assert.equal(totals.estimatedCostUsd, null);
  assert.equal(coverage.supplemental.complete, false);
  assert.equal(coverage.supplemental.identityConflicts, 0);
});

for (const reverse of [false, true]) {
  test('an explicit mixed response contradicts image-only evidence even without a split, reverse=' + reverse, async t => {
    const f = fixture(t);
    const mixed = { ...onlyImage('same'), ...imageEvidence('same', null) };
    mixed.candidates[0].content.parts.push({ text: 'PRIVATE-MIXED' });
    const events = [onlyImage('same'), mixed];
    await renderObserved(f, () => {
      for (const event of reverse ? events.reverse() : events) googlePost(200, event)();
    });
    await assertConflict(f);
    assert.doesNotMatch(readFileSync(f.path, 'latin1'), /PRIVATE-MIXED/);
  });

  test('rejected gateway rows cannot own a charge, reverse=' + reverse, async t => {
    const rows = [{ rejected: true }, {}];
    const f = withGateway(fixture(t), reverse ? rows.reverse() : rows);
    googleRecord(f);
    const { totals } = await f.receipt();
    assert.equal(totals.totalTokens, 111);
    assert.equal(totals.estimatedCostUsd, 0.0054355);
  });
}

test('conflicting one-hour cache writes cannot hide behind equal write totals', async t => {
  const f = withGateway(fixture(t), [0, 2].map(cache_write_1h => ({
    model: 'gpt-6.2-sol', provider: 'openai', in: 9, cache_write: 2, cache_write_1h,
  })));
  beginUsage(f.dbPath, 'codex-visual', 'openai', 'gpt-6.2-sol')(null, { id: 'same',
    usage: { input_tokens: 11, cached_input_tokens: 0, cache_write_input_tokens: 2, output_tokens: 100 } });
  assert.equal((await f.receipt()).coverage.supplemental.identityConflicts, 1);
  await assert.rejects(refreshNoriUsage({ config: f.config, bounds, fetchImpl: f.fetchImpl }), /refresh refused/);
});

test('a one-hour subset alone cannot establish the price of a Codex turn', async t => {
  const f = fixture(t);
  beginUsage(f.dbPath, 'codex-visual', 'openai', 'gpt-6.2-sol')(null, { id: 'same',
    usage: { input_tokens: 11, cached_input_tokens: 0, cache_write_1h: 2, output_tokens: 100 } });
  const { totals } = await f.receipt();
  assert.equal(totals.totalTokens, 111);
  assert.equal(totals.estimatedCostUsd, null);
});

for (const pixels of [0, 90, 100]) {
  test('mixed parts must fit the legacy image and output counts, pixels=' + pixels, async t => {
    const f = fixture(t);
    googleRecord(f, imageEvidence('same', pixels));
    dropGoogleDetails(f.path);
    const mixed = onlyImage('same');
    mixed.candidates[0].content.parts.push({ text: 'PRIVATE-MIXED' });
    await renderObserved(f, () => googlePost(200, mixed)());
    if (pixels === 90) {
      const { totals, coverage } = await f.receipt();
      assert.equal(coverage.supplemental.complete, true);
      assert.equal(totals.imageOutputTokens, 90);
    } else await assertConflict(f);
  });
}

test('non-thought image parts contradict an all-text split in one POST', async t => {
  const f = fixture(t);
  const mixed = { ...onlyImage('same'), ...imageEvidence('same', 0) };
  mixed.candidates[0].content.parts.push({ text: 'PRIVATE-MIXED' });
  await renderObserved(f, () => {
    googlePost(200, mixed)();
    googlePost(200, { responseId: 'another' })();
  });
  await assertConflict(f);
});

test('a uniquely matched SDK image contradicts a zero image count without HTTP diagnostics', async t => {
  const f = fixture(t);
  await renderObserved(f, () => {}, imageEvidence('same', 0));
  await assertConflict(f);
});

for (const imageIndex of [0, 1, 2]) {
  test('a shared image and review response cannot be charged in any order, image index=' + imageIndex, async t => {
    const f = fixture(t);
    const calls = [2, 3];
    calls.splice(imageIndex, 0, null);
    for (const [i, output] of calls.entries()) {
      const started = start + i * 10;
      if (output == null) {
        beginUsage(f.dbPath, 'gemini-image', 'google', 'gemini-3.1-flash-image', started)(200, imageEvidence('same', 90));
      } else {
        beginUsage(f.dbPath, 'gemini-visual', 'google', 'gemini-3.8-flash', started)(200, {
          responseId: 'same', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: output },
        });
      }
    }
    const { totals } = await assertConflict(f);
    assert.equal(totals.totalTokens, 0);
    assert.equal(totals.knownCostUsd, 0);
  });
}

function partialSplit(image, text) {
  const value = imageEvidence('same', null);
  value.usageMetadata.candidatesTokensDetails = [
    { modality: 'IMAGE', tokenCount: image }, { modality: 'TEXT', tokenCount: text },
  ];
  return value;
}

test('an uncounted image does not erase known text in an image-only Google response', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, { ...onlyImage('same'), ...partialSplit(undefined, 10) })());
  assert.equal((await assertConflict(f)).totals.totalTokens, 12);
});

for (const parts of [[], [{ modality: 'IMAGE' }], [{ modality: 'IMAGE', tokenCount: 100 }, { modality: 'TEXT' }]]) {
  test('incomplete provider details prevent image-only fallback, parts=' + parts.length, async t => {
    const f = fixture(t);
    const value = { ...onlyImage('same'), ...imageEvidence('same', null) };
    value.usageMetadata.candidatesTokensDetails = parts;
    await renderObserved(f, () => googlePost(200, value)());
    const { totals, coverage } = await f.receipt();
    assert.equal(coverage.supplemental.identityConflicts, 0);
    assert.equal(coverage.supplemental.complete, false);
    assert.equal(totals.estimatedCostUsd, null);
    assert.equal(totals.imageOutputTokens, undefined);
  });
}

for (const reverse of [false, true]) {
  for (const [image, text] of [[undefined, 11], [undefined, 9], [91, undefined], [89, undefined], [90, undefined]]) {
    test(`partial split constrains a repeated response, image=${image}, text=${text}, reverse=${reverse}`, async t => {
      const f = fixture(t);
      const events = [partialSplit(image, text), imageEvidence('same', 90)];
      for (const item of reverse ? events.reverse() : events) googleRecord(f, item);
      if (image !== 90) await assertConflict(f);
      else {
        const { totals, coverage } = await f.receipt();
        assert.equal(coverage.supplemental.complete, true);
        assert.equal(totals.imageOutputTokens, 90);
        assert.equal(totals.totalTokens, 111);
      }
    });
  }
}

test('a matching SDK split must respect a partial HTTP count even when combined in one attempt', async t => {
  const f = fixture(t);
  await renderObserved(f, () => googlePost(200, partialSplit(undefined, 9))(), imageEvidence('same', 90));
  await assertConflict(f);
});

test('complementary exact modality counts complete one split without pricing a lower bound', async t => {
  const f = fixture(t);
  googleRecord(f, partialSplit(90, undefined));
  assert.equal((await f.receipt()).totals.estimatedCostUsd, null);
  googleRecord(f, partialSplit(undefined, 10));
  const { totals, coverage } = await f.receipt();
  assert.equal(coverage.supplemental.complete, true);
  assert.equal(totals.imageOutputTokens, 90);
  assert.equal(totals.totalTokens, 111);
});

for (const bound of [80, 91]) {
  test('one missing image count preserves other image counts as a lower bound of ' + bound, async t => {
    const f = fixture(t);
    const value = partialSplit(undefined, 10);
    value.usageMetadata.candidatesTokensDetails.push({ modality: 'IMAGE', tokenCount: bound });
    googleRecord(f, value);
    googleRecord(f, imageEvidence('same', 90));
    if (bound > 90) await assertConflict(f);
    else assert.equal((await f.receipt()).totals.imageOutputTokens, 90);
  });
}
