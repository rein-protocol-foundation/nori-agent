// OpenClaw's public Google image result currently drops usageMetadata. Observe
// only this invocation's response via Node's public HTTP client diagnostics.
// Never change fetch, request routing, image validation or retry behavior.
import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import { gunzipSync, brotliDecompressSync, inflateSync } from 'node:zlib';

const context = new AsyncLocalStorage();
const limit = 10 * 1024 * 1024;
const decoders = { gzip: gunzipSync, br: brotliDecompressSync, deflate: inflateSync };

export async function observeGoogleImage(invoke, finish) {
  const scope = {};
  let request, status, encoding, size = 0, output;
  const chunks = [];
  const handlers = {
    create(event) {
      const r = event.request;
      if (context.getStore() === scope && r?.method === 'POST' &&
          r.origin === 'https://generativelanguage.googleapis.com' &&
          r.path?.split('?')[0] === '/v1beta/models/gemini-3.1-flash-image:generateContent') request = r;
    },
    headers(event) {
      if (!request || request !== event.request) return;
      status = event.response.statusCode;
      const headers = event.response.headers;
      for (let i = 0; i < headers.length; i += 2) {
        if (String(headers[i]).toLowerCase() === 'content-encoding') encoding = String(headers[i + 1]);
      }
    },
    bodyChunkReceived(event) {
      if (!request || request !== event.request || !event.chunk?.length) return;
      size += event.chunk.length;
      if (size <= limit) chunks.push(Buffer.from(event.chunk));
    },
  };
  const listeners = Object.entries(handlers).map(([name, handler]) => {
    const stream = channel('undici:request:' + name);
    // Exceptions in a diagnostics subscriber would otherwise kill the host.
    const safe = event => { try { handler(event); } catch { size = Infinity; } };
    stream.subscribe(safe);
    return () => stream.unsubscribe(safe);
  });
  try {
    output = await context.run(scope, invoke);
    return output;
  } finally {
    for (const remove of listeners) remove();
    let evidence = output;
    if (size && size <= limit) {
      try {
        const bytes = Buffer.concat(chunks);
        const decode = Object.hasOwn(decoders, encoding) && decoders[encoding];
        const data = JSON.parse(decode ? decode(bytes, { maxOutputLength: limit }) : bytes);
        if (data.usageMetadata) {
          const parts = data.candidates?.flatMap(c => c.content?.parts ?? []);
          // An image-only candidate has no text output. Thoughts are counted separately.
          const imageOnly = parts?.length > 0 && parts.every(part =>
            part.inlineData?.mimeType?.startsWith('image/') && !part.text && !part.thought);
          evidence = { usageMetadata: data.usageMetadata, responseId: data.responseId, imageOnly };
        }
      } catch { /* Unsupported transport or missing metadata stays visible as a gap. */ }
    }
    finish(status ?? (output ? 200 : null), evidence);
  }
}
