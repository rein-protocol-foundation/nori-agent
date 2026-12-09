// OpenClaw 2026.11.13 follows a user turn that used tools with one internal
// `openclaw.plan-completion-check` prompt. The reply to that prompt becomes the
// turn's final reply. When the model answers the check with a status line
// instead of NO_REPLY, the user receives only the status, and the answer before
// the check never leaves the gateway. This module keeps the native check. If the
// check led to no further tool work, it delivers the earlier answer in place of a
// status-only reply, and puts the earlier answer before a short addition or
// correction. A reply that restates a full answer is delivered unchanged.

export const COMPLETION_CHECK_TYPE = 'openclaw.plan-completion-check';
const SILENT = /^\s*NO_REPLY\s*$/;
// Specific facts a status line does not carry: links, addresses, numbers, times, dates and code.
const SPECIFIC = /https?:\/\/[^\s)>\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|`[^`\n]+`|\d+(?:[:.,/-]\d+)*/g;
const CORRECTION = /更正|纠正|修正|订正|有误|写错|弄错|搞错|说错|不对|不是[^。！？\n]{0,24}而是|\b(?:correction|corrected|actually|instead|mistake|wrong|incorrect)\b/i;
// A reply at least this share of the earlier answer's length is treated as a full answer of its own.
const FULL_ANSWER_SHARE = 0.8;
const KEEP_MS = 10 * 60_000;

function visibleText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content.filter(part => part?.type === 'text' && typeof part.text === 'string')
    .map(part => part.text).join('').trim();
}

const callsTool = message => Array.isArray(message?.content) &&
  message.content.some(part => ['toolCall', 'tool_use', 'toolUse'].includes(part?.type));
const isCheck = message => message?.role === 'custom' && message.customType === COMPLETION_CHECK_TYPE;
const ownRun = (message, runId) => message?.__openclaw?.runId === undefined || message.__openclaw.runId === runId;

/** Whether a reply only reports status: no correction and no fact missing from the answer. */
export function isStatusOnly(reply, answer) {
  if (CORRECTION.test(reply)) return false;
  const known = new Set(answer.match(SPECIFIC) ?? []);
  return (reply.match(SPECIFIC) ?? []).every(token => known.has(token));
}

/**
 * Return the text to deliver when the reply now being finalized follows the
 * completion check without further tool work and would drop the earlier answer:
 * the earlier answer for a status-only reply, or the earlier answer followed by a
 * short addition or correction. Otherwise return undefined and leave the native
 * final reply unchanged.
 */
export function answerBeforeCompletionCheck(event) {
  const messages = event?.messages;
  if (!event?.runId || !Array.isArray(messages)) return;
  const check = messages.findLastIndex(isCheck);
  if (check < 0) return;
  // A human message after the check starts a new request; its answer stands.
  if (messages.findLastIndex(message => message?.role === 'user') > check) return;
  let reply;
  for (const message of messages.slice(check + 1)) {
    if (message?.role === 'toolResult') return;
    if (message?.role !== 'assistant') continue;
    // Tool work after the check advanced the task. Its own final reply reports that.
    if (message.stopReason !== 'stop' || callsTool(message) || !ownRun(message, event.runId)) return;
    reply = message;
  }
  if (!reply) return;
  let earlier;
  for (let index = check - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === 'user' || message?.role === 'toolResult') break;
    if (message?.role === 'assistant') { earlier = message; break; }
  }
  if (!earlier || earlier.stopReason !== 'stop' || callsTool(earlier) || !ownRun(earlier, event.runId)) return;
  const answer = visibleText(earlier), text = visibleText(reply);
  if (!answer || SILENT.test(answer) || !text || text === answer) return;
  // A reply that restates the whole answer, possibly corrected, stands on its own.
  if (text.length >= answer.length * FULL_ANSWER_SHARE) return;
  return isStatusOnly(text, answer) ? answer : `${answer}\n\n${text}`;
}

const textOnly = payload => payload && typeof payload.text === 'string' && !payload.mediaUrl &&
  !payload.mediaUrls?.length && !payload.presentation && !payload.interactive && !payload.channelData;

/** Hook handlers for the configured channel ids, such as `photon`. */
export function createCompletionCheckAnswers({ channels, clock = Date.now, keepMs = KEEP_MS, logger } = {}) {
  const scope = new Set(channels ?? []);
  // runId -> { answer, at, streamed, replaced }
  const runs = new Map();
  const prune = now => {
    for (const [runId, entry] of runs) if (now - entry.at > keepMs) runs.delete(runId);
  };
  return {
    beforeAgentFinalize(event, ctx) {
      const channel = ctx?.channel ?? ctx?.messageProvider;
      if (!scope.has(channel) || !event?.runId || (ctx?.runId && ctx.runId !== event.runId)) return;
      const now = clock();
      prune(now);
      const answer = answerBeforeCompletionCheck(event);
      if (!answer) return;
      const entry = runs.get(event.runId) ?? { streamed: false, replaced: false };
      runs.set(event.runId, { ...entry, answer, at: now });
      // No decision: native finalization, delivery and the transcript stay as they are.
    },
    replyPayloadSending(event, ctx) {
      const channel = event?.channel ?? ctx?.channelId;
      const runId = event?.runId ?? ctx?.runId;
      if (!scope.has(channel) || !runId) return;
      const entry = runs.get(runId);
      // Text already streamed as blocks reached the person; replacing the final would repeat it.
      if (event.kind === 'block') {
        const now = clock();
        prune(now);
        runs.set(runId, { ...(entry ?? {}), streamed: true, at: entry?.at ?? now });
        return;
      }
      if (event.kind !== 'final' || !entry?.answer || entry.streamed || !textOnly(event.payload)) return;
      if (entry.replaced) {
        logger?.info?.(`rein-reply-presentation: run ${runId} completion-check status chunk withheld; the earlier answer was sent.`);
        return { cancel: true, reason: 'The earlier answer replaced the completion-check status.' };
      }
      runs.set(runId, { ...entry, replaced: true });
      logger?.info?.(`rein-reply-presentation: run ${runId} sent its answer from before the completion check.`);
      return { payload: { ...event.payload, text: entry.answer } };
    },
  };
}
