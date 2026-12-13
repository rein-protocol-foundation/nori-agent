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
// wakeHostToolCalls bounds background wakes in a development thread session (an ACP settlement,
// a process exit, a continuation recovery hint). On 2026-12-12 an ACP-settled wake ran 15 host
// commands and redid the repository work its Codex child could not finish; a wake only reviews,
// reports, re-dispatches or escalates.
export const DEFAULT_DEVELOPMENT_TURNS = Object.freeze({ completionCheck: 'answered', hostToolCalls: 6, wakeHostToolCalls: 2 });
const BUDGET_KEYS = ['hostToolCalls', 'wakeHostToolCalls'];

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
      Object.keys(raw).some(key => !['completionCheck', ...BUDGET_KEYS].includes(key)) ||
      (raw.completionCheck !== undefined && !['answered', 'native'].includes(raw.completionCheck)) ||
      BUDGET_KEYS.some(key => raw[key] !== undefined && (!Number.isSafeInteger(raw[key]) || raw[key] < 0 || raw[key] > 64)))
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

export const wakeBudgetReason = limit =>
  `Development wake budget, not an authorization refusal: this background wake already used ${limit} host tool calls. ` +
  'A wake reviews, reports, re-dispatches or escalates; it does not take over repository work a Codex run could not finish. ' +
  'Read failureAnalysis from rein_continuation status and the Codex report, then report the cause in this thread. ' +
  'A task-level cause (unclear requirements, conflicts, failing tests): review outcome=continue with the corrected gaps and ' +
  'delegate one corrected assignment. An environment cause (authentication, network, permissions, missing directories): ' +
  'review outcome=blocked with finalReply naming the cause and the exact administrator fix; do not retry it.';

// Commands with effects outside this host: a push, a pull request or issue change, a release, a
// workflow dispatch, a package publish or a deployment. Read-only gh commands are not listed. Each
// pattern matches only at a command position (after an optional env assignment, sudo or npx), so a
// search for 'git push' or an echoed example is not taken for an action that ran.
const EXTERNAL_ACTIONS = [
  ['git push', /^git(?:\s+-[cC]\s+\S+)*\s+push\b/],
  ['gh pr', /^gh\s+pr\s+(create|merge|close|reopen|edit|comment|review|ready)\b/],
  ['gh issue', /^gh\s+issue\s+(create|close|reopen|edit|comment|delete|transfer)\b/],
  ['gh release', /^gh\s+release\s+(create|upload|edit|delete)\b/],
  ['gh workflow run', /^gh\s+(workflow\s+run|run\s+rerun)\b/],
  ['gh api write', /^gh\s+api\b.*(?:-X|--method)\s*(POST|PATCH|PUT|DELETE)\b/i],
  ['package publish', /^(npm|pnpm|yarn)\s+publish\b/],
  ['deployment', /^(vercel\b.*(\bdeploy\b|--prod\b)|wrangler\s+(deploy|publish)\b|kubectl\s+(apply|rollout)\b|systemctl\s+(--user\s+)?(restart|reload|start|stop)\b)/],
];
const COMMAND_PREFIX = /^(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*|sudo(?:\s+-\S+)*|npx|env|command|exec|time|timeout\s+\S+)\s+)*/;

// Shell text with heredoc bodies, quoted strings and comments removed, split into simple commands.
function commandSegments(command) {
  const code = command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '')
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''")
    .replace(/(^|\s)#[^\n]*/g, '$1');
  return code.split(/&&|\|\||[;|&\n()`]|\$\(/).map(part => part.trim().replace(COMMAND_PREFIX, '')).filter(Boolean);
}

/** Labels of external actions a host command performs, in a stable order. */
export function externalActions(command) {
  if (typeof command !== 'string') return [];
  const segments = commandSegments(command);
  return EXTERNAL_ACTIONS.filter(([, pattern]) => segments.some(segment => pattern.test(segment))).map(([label]) => label);
}

const LINK = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues|releases\/tag|commit)\/[\w.-]+/g;
/** GitHub pull request, issue, release and commit links in a tool result or report, at most eight. */
export function resultLinks(value) {
  const text = typeof value === 'string' ? value : (() => { try { return JSON.stringify(value) ?? ''; } catch { return ''; } })();
  return [...new Set((text.match(LINK) ?? []).map(link => link.replace(/\.+$/, '')))].slice(0, 8);
}

/** Whether a finished run's final assistant message is silent (NO_REPLY or no visible text). */
export function silentFinal(messages) {
  if (!Array.isArray(messages)) return false;
  const last = messages.findLast(message => message?.role === 'assistant');
  if (!last) return false;
  const text = typeof last.content === 'string' ? last.content : Array.isArray(last.content)
    ? last.content.filter(part => part?.type === 'text').map(part => part.text ?? '').join('') : '';
  if (Array.isArray(last.content) && last.content.some(part => ['toolCall', 'tool_use', 'toolUse'].includes(part?.type))) return false;
  return !text.trim() || SILENT.test(text);
}

/** The notice posted when a run performed external actions and ended without telling the thread. */
export const silentActionNotice = ({ actions, links }) =>
  `这一轮已执行外部操作（${actions.join('、')}），但 Nori 没有在本线程回复结果。` +
  (links.length ? `相关链接：${links.join(' ')}。` : '没有记录到相关链接。') +
  '如需完整说明，请在本线程询问进展。\n' +
  `External actions (${actions.join(', ')}) ran in this turn without a reply here.` + (links.length ? ` Links: ${links.join(' ')}` : '');
