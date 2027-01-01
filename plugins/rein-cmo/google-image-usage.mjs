// OpenClaw's public Google image result currently drops usageMetadata. Observe
// only this invocation's response via Node's public HTTP client diagnostics.
// Never change fetch, request routing, image validation or retry behavior.
import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import { gunzipSync, brotliDecompressSync, inflateSync } from 'node:zlib';

const context = new AsyncLocalStorage();
const limit = 10 * 1024 * 1024;
const decoders = { gzip: gunzipSync, br: brotliDecompressSync, deflate: inflateSync };

function evidence({ chunks, encoding, size }) {
  if (!size || size > limit) return;
  try {
    const bytes = Buffer.concat(chunks);
    const decode = Object.hasOwn(decoders, encoding) && decoders[encoding];
    const data = JSON.parse(decode ? decode(bytes, { maxOutputLength: limit }) : bytes);
    const parts = data.candidates?.flatMap(c => c.content?.parts ?? []);
    const imageOnly = parts?.length > 0 && parts.every(part =>
      part.inlineData?.mimeType?.startsWith('image/') && !part.text && !part.thought);
    return { usageMetadata: data.usageMetadata, responseId: data.responseId, imageOnly };
  } catch { /* Unsupported transport or missing metadata stays visible as a gap. */ }
}

export async function observeGoogleImage(invoke, begin) {
  const scope = {};
  const requests = new WeakMap();
  const attempts = [];
  // Preserve the initial reservation even if the transport emits no diagnostics.
  const first = begin();
  let output;
  const handlers = {
    create({ request: r }) {
      if (context.getStore() !== scope || requests.has(r) || r?.method !== 'POST' ||
          r.origin !== 'https://generativelanguage.googleapis.com' ||
          r.path?.split('?')[0] !== '/v1beta/models/gemini-3.1-flash-image:generateContent') return;
      const attempt = { finish: attempts.length ? begin() : first, chunks: [], size: 0 };
      requests.set(r, attempt);
      attempts.push(attempt);
    },
    headers({ request, response }) {
      const attempt = requests.get(request);
      if (!attempt) return;
      attempt.status = response.statusCode;
      const headers = response.headers ?? [];
      for (let i = 0; i < headers.length; i += 2) {
        if (String(headers[i]).toLowerCase() === 'content-encoding') attempt.encoding = String(headers[i + 1]);
      }
    },
    bodyChunkReceived({ request, chunk }) {
      const attempt = requests.get(request);
      if (!attempt || !chunk?.length) return;
      attempt.size += chunk.length;
      if (attempt.size <= limit) attempt.chunks.push(Buffer.from(chunk));
      else attempt.chunks.length = 0;
    },
    trailers({ request }) {
      const attempt = requests.get(request);
      if (!attempt) return;
      attempt.data = evidence(attempt);
      attempt.chunks.length = 0;
      requests.delete(request);
    },
  };
  const listeners = Object.entries(handlers).map(([name, handler]) => {
    const stream = channel('undici:request:' + name);
    // Exceptions in a diagnostics subscriber would otherwise kill the host.
    const safe = event => {
      try { handler(event); } catch {
        const attempt = requests.get(event?.request);
        if (attempt) attempt.size = Infinity;
      }
    };
    stream.subscribe(safe);
    return () => stream.unsubscribe(safe);
  });
  try {
    output = await context.run(scope, invoke);
    return output;
  } finally {
    for (const remove of listeners) remove();
    if (!attempts.length) first(output ? 200 : null, output);
    const candidates = attempts.filter(a => a.status == null || (a.status >= 200 && a.status < 300));
    for (const attempt of attempts) {
      // Never attribute the SDK's overall result to a failed or ambiguous POST.
      const data = attempt.chunks.length ? evidence(attempt) : attempt.data;
      const sdkId = output?.responseId ?? output?.id;
      const fallback = candidates.length === 1 && candidates[0] === attempt &&
        !(data?.responseId && sdkId && data.responseId !== sdkId) ? output : undefined;
      const hasMetadata = data?.usageMetadata && Object.keys(data.usageMetadata).length > 0;
      const result = hasMetadata || !fallback ? data : {
        usageMetadata: fallback.usageMetadata ?? fallback.metadata?.usageMetadata,
        usage: fallback.usage, responseId: data?.responseId ?? fallback.responseId ?? fallback.id,
        imageOnly: data?.imageOnly ?? fallback.imageOnly,
      };
      attempt.finish(attempt.status ?? (fallback ? 200 : null), result);
    }
  }
}
