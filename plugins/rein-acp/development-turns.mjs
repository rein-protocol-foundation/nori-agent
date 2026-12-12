// Bounds the model calls one development-channel request may spend in the shared main session.
//
// Every model call there resends the full context (about 35k prompt tokens before any tool
// result). On 2026-12-11 two simple requests ("write a developer tweet about this week's fix",
// "which drafts await me?") took 17–29 calls each, about 0.7–1.3M tokens per request. Two
// mechanisms drove most of the calls:
//
// 1. OpenClaw's plan-completion check. After any user turn that used tools, the native runner
//    asks the model once more to "continue unfinished work". In the development channel the model
//    treated that as a new task and restarted investigations: 4–13 extra calls per request.
//    A before_agent_finalize `finalize` outcome accepts the answer and skips the check, as
//    status-answer.mjs already does for grounded status replies.
// 2. Fact finding through host commands: up to 13 exec/search calls for one tweet. The channel
//    policy already sends investigations across many commands to Codex ACP; the budget makes
//    that rule hold at the tool layer.

import { DISPATCH_TOOL_NAMES } from './tool-envelope.mjs';

export const COMPLETION_CHECK_TYPE = 'openclaw.plan-completion-check';
// Host tools that read or change the deployed host directly.
export const HOST_TOOLS = new Set(['exec', 'process', 'read', 'write', 'edit', 'apply_patch', 'ls']);
export const DEFAULT_DEVELOPMENT_TURNS = Object.freeze({ completionCheck: 'answered', hostToolCalls: 6 });

const SILENT = /^\s*NO_REPLY\s*$/;
// A reply that announces more work is a progress update, not an answer; the native check keeps
// those turns going. Conservative: any match leaves the native behavior in place.
const PROGRESS_PROMISE = new RegExp([
  String.raw`正在|马上|这就|就去|稍后|稍等|待会|一会儿|接下来我|我(?:先|会|将|再|去)(?:继续|查|看|跑|处理|确认|核实|检查|试)`,
  String.raw`继续(?:查|看|跑|处理|排查|跟进)|还在(?:查|跑|处理)|处理中|进行中`,
  String.raw`\b(?:I'?m (?:now )?(?:checking|looking|working|running|investigating)|I(?:'ll| will) (?:now |next )?(?:check|look|continue|run|investigate|follow)|let me|working on it|in progress|stand by)\b`,
].join('|'), 'i');

export function validateDevelopmentTurns(raw) {
  if (raw === undefined) return { ...DEFAULT_DEVELOPMENT_TURNS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      Object.keys(raw).some(key => !['completionCheck', 'hostToolCalls'].includes(key)) ||
      (raw.completionCheck !== undefined && !['answered', 'native'].includes(raw.completionCheck)) ||
      (raw.hostToolCalls !== undefined && (!Number.isSafeInteger(raw.hostToolCalls) || raw.hostToolCalls < 0 || raw.hostToolCalls > 64)))
    throw Error('rein_development_turns_invalid');
  return { ...DEFAULT_DEVELOPMENT_TURNS, ...raw };
}

function toolNames(message) {
  if (!Array.isArray(message?.content)) return [];
  return message.content.filter(part => ['toolCall', 'tool_use', 'toolUse'].includes(part?.type)).map(part => {
    const name = part.name;
    const args = part.arguments ?? part.input;
    return DISPATCH_TOOL_NAMES.has(name) && typeof args?.id === 'string' ? args.id.split(':').at(-1) : name;
  });
}

/**
 * Whether the run's final reply is an answer the plan-completion check should not reopen:
 * visible text that does not promise more work, no saved progress plan, and no check yet.
 */
export function answeredDevelopmentTurn(event) {
  const messages = event?.messages;
  const answer = typeof event?.lastAssistantMessage === 'string' ? event.lastAssistantMessage.trim() : '';
  if (!event?.runId || !Array.isArray(messages) || !answer || SILENT.test(answer) || PROGRESS_PROMISE.test(answer)) return false;
  const start = messages.findLastIndex(message => message?.role === 'user');
  const run = messages.slice(start + 1);
  // The check already ran: native finalization and reply-presentation handle its reply.
  if (run.some(message => message?.role === 'custom' && message.customType === COMPLETION_CHECK_TYPE)) return false;
  // A saved progress plan is the check's own signal for unfinished work.
  if (run.some(message => message?.role === 'assistant' && toolNames(message).includes('progress_card'))) return false;
  return true;
}

export const hostBudgetReason = limit =>
  `Development-channel budget, not an authorization refusal: this request already used ${limit} host tool calls ` +
  '(exec, read, process and file tools), and each call here resends the whole shared session. Answer now from ' +
  'what you found and name what is still unknown. Hand a longer investigation or repository change to Codex ACP; ' +
  'hand social media writing to rein_cmo_delegate, which works from the facts you already have.';
