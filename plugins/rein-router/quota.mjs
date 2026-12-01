const INCLUDED_QUOTA_MESSAGE = '429 subscription quota limit reached; automatic quota refresh required (included allowance exhausted)';
const LONG_RETRY_WINDOW_MESSAGE = '429 upstream usage limit window: this model is unavailable for more than a minute; try again later or choose another model';
// Bailian's included plan is the "Token Plan" ("token-plan 1-month quota has been exhausted").
const QUOTA_SOURCE = /\b(?:included|subscription|coding[ _-]+plan|token[ _-]+plan)\b/i;
const QUOTA_LIMIT = /\b(?:quota|allowance|usage[ _-]+limit)\b/i;
const EXHAUSTION = /\b(?:exhausted|depleted|used[ _-]+up|reached|exceeded|no[ _-]+remaining|insufficient[ _-]+quota)\b/i;
// A gateway credential fault or an actual payment/balance failure applies to
// the gateway boundary. It must retain native fail-closed credential handling.
const BILLING_OR_AUTH = /\b(?:credits?|balance|payment|billing|unauthori[sz]ed|authentication|invalid[ _-]+(?:api[ _-]+)?key|(?:api|gateway)[ _-]+key|access[ _-]+denied)\b/i;
// OpenClaw's provider-error projection appends the response's Retry-After header,
// in seconds that may be fractional (HTTP-date, retry-after-ms) or Infinity.
const RETRY_AFTER_SUFFIX = /;\s*Retry-After:\s*(\d{1,16}(?:\.\d{1,9})?|Infinity)\s*seconds\s*$/i;
// OpenClaw's billing evidence, mirrored from src/agents/failover/message-patterns.ts
// (the billing list, BILLING_ERROR_HEAD_RE and isBillingErrorMessage's keyword gate) and
// applied to the same candidates as src/agents/failover/signal-details.ts: the message,
// type, code and the body's nested message/param/code/type/error/detail/body strings.
// Where the mirror differs it is broader (no Markdown exemption; any 402 marker), so a
// billing refusal always keeps native handling: final, with a shared-key cooldown. Input
// past its bounds (a 16 KiB body, 8 levels, 64 candidates) also keeps native handling.
// Bare words such as "billing" are not evidence: Gemini's quota 429 says "check your plan
// and billing details". tests/subscription-quota-native.test.mjs pins the upstream source
// by digest and runs the upstream billing corpus in the message and the body.
const BILLING_EVIDENCE = [
  /\breturned a billing error\b/i, /payment required/i, /insufficient credits/i, /available balance/i, /credit balance/i,
  /["']?(?:status|code)["']?\s*[:=]\s*402\b|\bhttp\s*402\b|\berror(?:\s+code)?\s*[:=]?\s*402\b|^\s*402\s+payment/i,
  /\b(?:got|returned|received)\s+(?:a\s+)?402\b(?!\s+records\b)/i,
  /used\s+all\s+available\s+credits/i, /(?:monthly\s+)?spend(?:ing)?\s+limit/i, /insufficient[_ ]quota/i,
  /\b(?:go|free)usagelimiterror\b/i, /out of budget/i, /plans & billing/i, /insufficient[_ ]balance/i,
  /\binsufficient\s+\w+\s+balance\b/i, /insufficient usd or diem balance/i, /requires?\s+more\s+credits/i, /out of extra usage/i,
  /draw from your extra usage/i, /extra usage is required/i, /余额不足/, /欠费/,
  /"code"\s*:\s*"InvalidSubscription"/i, /\bdoes not have a valid coding\s*plan subscription\b/i,
  /"code"\s*:\s*1311\b/, /\bcurrent\s+subscription\s+plan\b.*\b(?:does\s+not|doesn't|not)\b.*\binclude\s+access\b/i,
  /\bmodel\b.*\bnot\s+available\b.*\bcurrent\s+plan\b/i,
];
const BILLING_HEAD = /^(?:error[:\s-]+)?billing(?:\s+error)?(?:[:\s-]+|$)|^(?:error[:\s-]+)?(?:credit balance|insufficient credits?|payment required|http\s*402\b)/i;
const BILLING_HEAD_KEYWORD = /upgrade|credits|payment|purchase|subscription|plan/i;
// OpenClaw sends any text with a 402 marker (classification-rules.ts RAW_402_MARKER_RE and
// BARE_LEADING_402_RE) to its 402 classifier, which mostly answers billing. Treat them all
// as billing here: a 402 marker never becomes a usage window.
const PAYMENT_402_MARKER = /["']?(?:status|code)["']?\s*[:=]\s*402\b|\bhttp\s*402\b|\berror(?:\s+code)?\s*[:=]?\s*402\b|\b(?:got|returned|received)\s+(?:a\s+)?402\b|^\s*(?:error[:\s-]+)?(?:http\s*)?402\b/i;
const isBillingText = text => PAYMENT_402_MARKER.test(text) || BILLING_EVIDENCE.some(pattern => pattern.test(text)) ||
  (BILLING_HEAD.test(text) && BILLING_HEAD_KEYWORD.test(text));
/** OpenClaw's failover detail candidates, or undefined when the input exceeds the bounds. */
function billingCandidates(message) {
  const candidates = [], seen = new Set();
  let bounded = true;
  const collect = (value, depth, detail) => {
    if (!bounded || value === undefined || value === null) return;
    if (candidates.length >= 64 || depth > 8) { bounded = false; return; }
    if (typeof value === 'number' || typeof value === 'boolean') return void candidates.push(String(value));
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return;
      // signal-details.ts truncates each detail candidate to 1000 characters.
      candidates.push(detail ? trimmed.slice(0, 1000) : trimmed);
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try { collect(JSON.parse(trimmed), depth + 1, true); } catch {}
      }
      return;
    }
    if (typeof value !== 'object' || Array.isArray(value) || seen.has(value)) return;
    seen.add(value);
    for (const key of ['message', 'param', 'code', 'type', 'error', 'detail', 'body']) collect(value[key], depth + 1, true);
  };
  collect(message.errorMessage, 0, false);
  collect(errorTypeOf(message), 0, false);
  if (typeof message.errorCode === 'string' && message.errorCode.length <= 256) collect(message.errorCode, 0, false);
  if (typeof message.errorBody === 'string') {
    if (message.errorBody.length > 16384) return undefined;
    collect(message.errorBody, 0, true);
  } else if (message.errorBody && typeof message.errorBody === 'object') collect(message.errorBody, 0, true);
  return bounded ? candidates : undefined;
}
// Magpie re-serves a resting member's refusal without asking its vendor and
// sets Retry-After to the end of its own rest, not to the vendor's reset.
const MAGPIE_ALLOWANCE_REST = /\(out of its allowance: not asked again before \d{1,2}:\d{2}\)/i;
// Matches OpenClaw's own short rate-limit window and default retry delay cap.
export const SHORT_RETRY_WINDOW_SECONDS = 60;

function quotaStatus(message, text) {
  if (message.status === 402 || message.status === 429) return message.status;
  if (message.errorCode === '402' || message.errorCode === '429') return Number(message.errorCode);
  const match = /^\s*(?:error[:\s-]+)?(?:http\s*)?(402|429)\b/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

const terminalError = message => message && typeof message === 'object' && message.stopReason === 'error' &&
  typeof message.errorMessage === 'string' && message.errorMessage.length <= 16384;
const errorTypeOf = message => typeof message.errorType === 'string' && message.errorType.length <= 256 ? message.errorType : '';

/**
 * Included upstream allowances belong to one route, not the shared Magpie key.
 * OpenClaw otherwise treats HTTP 402 as a gateway-wide billing failure. Give
 * only explicit allowance exhaustion its native long-window rate-limit shape.
 */
export function normalizeIncludedQuotaError(message) {
  if (!terminalError(message)) return message;
  const status = quotaStatus(message, message.errorMessage);
  if (status !== 402 && status !== 429) return message;
  // "Payment Required" can be HTTP's status label; remaining payment language
  // still refuses normalization even when the error also mentions a quota.
  const text = message.errorMessage.replace(/^\s*(?:error[:\s-]+)?(?:http\s*)?(?:402|429)\b\s*(?:payment required\b)?[:\s-]*/i, '');
  const evidence = `${errorTypeOf(message)} ${text}`;
  if (BILLING_OR_AUTH.test(evidence) || !QUOTA_SOURCE.test(evidence) ||
      !QUOTA_LIMIT.test(evidence) || !EXHAUSTION.test(text)) return message;
  return { ...message, errorMessage: INCLUDED_QUOTA_MESSAGE, errorCode: '429', errorType: 'rate_limit_error',
    errorBody: JSON.stringify({ error: { code: 'included_allowance_exhausted',
      type: 'rate_limit_error', message: INCLUDED_QUOTA_MESSAGE } }) };
}

/**
 * OpenClaw honors any 429 retry floor when no model fallback is configured, so
 * a Magpie rest of half an hour holds the turn until its lane times out. Route
 * failover belongs to the Router's declared plan; this turn cannot wait that long.
 * Present a retry window longer than a short throttle as a usage-limit window,
 * which OpenClaw neither waits for nor counts against the shared gateway key.
 * Short windows and billing evidence keep native handling. At HTTP 429 OpenClaw
 * classifies only billing or rate limit, so credential wording needs no guard here.
 */
export function normalizeLongRetryWindowError(message) {
  if (!terminalError(message) || quotaStatus(message, message.errorMessage) !== 429 ||
      message.errorMessage === INCLUDED_QUOTA_MESSAGE) return message;
  const retryAfter = RETRY_AFTER_SUFFIX.exec(message.errorMessage);
  const long = retryAfter ? Number(retryAfter[1]) > SHORT_RETRY_WINDOW_SECONDS : MAGPIE_ALLOWANCE_REST.test(message.errorMessage);
  if (!long) return message;
  const candidates = billingCandidates(message);
  if (!candidates || candidates.some(isBillingText)) return message;
  return { ...message, errorMessage: LONG_RETRY_WINDOW_MESSAGE, errorCode: '429', errorType: 'rate_limit_error',
    errorBody: JSON.stringify({ error: { code: 'upstream_retry_window_exceeded',
      type: 'rate_limit_error', message: LONG_RETRY_WINDOW_MESSAGE } }) };
}

/** Allowance exhaustion first, then any other long upstream retry window. */
export const normalizeQuotaWindowError = message => normalizeLongRetryWindowError(normalizeIncludedQuotaError(message));
/** Preserve AsyncIterable + result(), sharing one optional async normalization per terminal error. */
export function wrapQuotaErrors(source, normalizeError = normalizeQuotaWindowError) {
  if (source && typeof source.then === 'function') return Promise.resolve(source).then(value => wrapQuotaErrors(value, normalizeError));
  if (!source || typeof source[Symbol.asyncIterator] !== 'function' || typeof source.result !== 'function') {
    throw new TypeError('rein_router_quota_stream_invalid');
  }
  const normalized = new WeakMap();
  const normalize = message => {
    if (!message || typeof message !== 'object' || message.stopReason !== 'error') return message;
    if (normalized.has(message)) return normalized.get(message);
    // Cache before invoking the callback so event/result consumers share both
    // async lookup work and failures, without consuming the source in advance.
    const result = Promise.resolve().then(() => normalizeError(message));
    normalized.set(message, result);
    return result;
  };
  let resultPromise;
  return {
    async *[Symbol.asyncIterator]() {
      for await (const event of source) {
        if (event?.type === 'error' && event.reason !== 'aborted') {
          const error = await normalize(event.error);
          yield error === event.error ? event : { ...event, error };
        } else yield event;
      }
    },
    result() {
      // Source throws/rejections and cancellation keep their original identity.
      return resultPromise ??= Promise.resolve().then(() => source.result()).then(normalize);
    },
  };
}
