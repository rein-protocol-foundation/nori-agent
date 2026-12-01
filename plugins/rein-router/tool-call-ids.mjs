import { createHash } from 'node:crypto';

// Magpie carries a Gemini thought signature inside the tool-call id it gives an
// OpenAI-compatible client (`<id>__ts<n>__<signature>`), because Chat clients
// drop provider extras but always echo a call id. Those ids reach 3-8k chars.
// OpenClaw passes a call id on as `parentToolCallId`, which nested tool activity
// caps at 1,024 chars, so compact `tool_call` dispatch fails before the tool runs.
// The ids are also re-sent on every later model call, inflating the context.
//
// The router therefore gives OpenClaw a short alias for any long id and puts the
// original back into the outbound request, so Magpie still receives the
// signature. An alias it no longer remembers (after a restart or eviction) is
// sent as is: Magpie treats it as an unsigned call and gives Gemini the
// documented skip_thought_signature_validator value, so the request still works.

/** Ids at or below this length pass through unchanged (OpenAI-style ids are ~30 chars). */
export const TOOL_CALL_ID_PASSTHROUGH_MAX = 64;
// Letters and digits only, at most 40 chars: OpenClaw's replay sanitizer for
// openai-completions (toolCallIdMode "strict") strips everything else and cuts
// ids to 40 chars before a request is built, so the alias must survive it unchanged.
const ALIAS_PREFIX = 'callr';
const ALIAS = /^callr[0-9a-f]{32}$/;

/** Bounded alias -> original map, most recently used last. */
export function createToolCallIdAliases({ maxEntries = 4096, maxChars = 8 * 1024 * 1024 } = {}) {
  const originals = new Map();
  let chars = 0;
  const forget = alias => {
    const original = originals.get(alias);
    if (original === undefined) return;
    originals.delete(alias);
    chars -= original.length;
  };
  const remember = (alias, original) => {
    forget(alias);
    originals.set(alias, original);
    chars += original.length;
    while (originals.size > maxEntries || chars > maxChars) forget(originals.keys().next().value);
  };
  return {
    /** Return a short, deterministic alias for a long id; short ids are returned unchanged. */
    alias(id) {
      if (typeof id !== 'string' || id.length <= TOOL_CALL_ID_PASSTHROUGH_MAX) return id;
      const alias = ALIAS_PREFIX + createHash('sha256').update(id).digest('hex').slice(0, 32);
      remember(alias, id);
      return alias;
    },
    /** Return the original id for a remembered alias; anything else is returned unchanged. */
    restore(id) {
      if (typeof id !== 'string' || !ALIAS.test(id)) return id;
      const original = originals.get(id);
      if (original === undefined) return id;
      remember(id, original); // keep active conversations' ids warm
      return original;
    },
    get size() { return originals.size; },
  };
}

/** Copy-on-write: the same object comes back when no tool-call id needed an alias. */
export function aliasAssistantMessage(message, aliases) {
  if (!message || typeof message !== 'object' || !Array.isArray(message.content)) return message;
  let content;
  message.content.forEach((block, index) => {
    if (block?.type !== 'toolCall') return;
    const id = aliases.alias(block.id);
    if (id === block.id) return;
    content ??= [...message.content];
    content[index] = { ...block, id };
  });
  return content ? { ...message, content } : message;
}

function aliasEvent(event, aliases) {
  if (!event || typeof event !== 'object') return event;
  let next = event;
  const replace = (field, value) => {
    if (value !== event[field]) next = next === event ? { ...event, [field]: value } : Object.assign(next, { [field]: value });
  };
  if ('partial' in event) replace('partial', aliasAssistantMessage(event.partial, aliases));
  if ('message' in event) replace('message', aliasAssistantMessage(event.message, aliases));
  if ('error' in event) replace('error', aliasAssistantMessage(event.error, aliases));
  if (event.toolCall?.type === 'toolCall') {
    const id = aliases.alias(event.toolCall.id);
    if (id !== event.toolCall.id) replace('toolCall', { ...event.toolCall, id });
  }
  return next;
}

/**
 * Alias tool-call ids in every event and in the final message. `onFinal` sees
 * the terminal message once (done/error event or result()), for accounting.
 */
export function aliasToolCallStream(source, aliases, onFinal = () => {}) {
  if (source && typeof source.then === 'function')
    return Promise.resolve(source).then(value => aliasToolCallStream(value, aliases, onFinal));
  if (!source || typeof source[Symbol.asyncIterator] !== 'function' || typeof source.result !== 'function')
    throw new TypeError('rein_router_tool_call_stream_invalid');
  let reported = false;
  const report = message => {
    if (reported || !message || typeof message !== 'object') return;
    reported = true;
    try { onFinal(message); } catch { /* accounting never breaks the stream */ }
  };
  let resultPromise;
  return {
    async *[Symbol.asyncIterator]() {
      for await (const event of source) {
        const next = aliasEvent(event, aliases);
        if (next?.type === 'done') report(next.message);
        else if (next?.type === 'error') report(next.error);
        yield next;
      }
    },
    result() {
      return resultPromise ??= Promise.resolve().then(() => source.result()).then(message => {
        const next = aliasAssistantMessage(message, aliases);
        report(next);
        return next;
      });
    },
  };
}

/** Put original ids back into an OpenAI Chat Completions request body, in place. */
export function restoreToolCallIdsInPayload(payload, aliases) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.messages)) return payload;
  for (const message of payload.messages) {
    if (!message || typeof message !== 'object') continue;
    if (typeof message.tool_call_id === 'string') message.tool_call_id = aliases.restore(message.tool_call_id);
    if (Array.isArray(message.tool_calls)) for (const call of message.tool_calls)
      if (call && typeof call === 'object' && typeof call.id === 'string') call.id = aliases.restore(call.id);
  }
  return payload;
}
