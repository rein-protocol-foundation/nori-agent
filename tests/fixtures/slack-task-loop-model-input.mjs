// Synthetic model decoder only. No native message, execution identity or record is changed.
const textParts = message => typeof message.content === 'string' ? [message.content] : (message.content ?? []).filter(p => p.type === 'text').map(p => p.text);
// Host-authored context: 2026.9.5 fences it in <<<BEGIN_OPENCLAW_INTERNAL_CONTEXT>>>; 2026.11.13 opens it with
// "OpenClaw runtime context:" as its own user message.
const internalContext = part => part.trimStart().startsWith('<<<BEGIN_OPENCLAW_INTERNAL_CONTEXT>>>') || part.trimStart().startsWith('OpenClaw runtime context:');
// 2026.11.13 stores channel messages as they arrive, so a provider request can merge several queued or
// refused human messages into one user message. The current request is the last tagged line.
const lastTag = text => [...text.matchAll(/^(?:[ \t]*|Goal: )(TASK_LOOP_[A-Z_]+)[ \t]*$/gm)].at(-1)?.[1];
// 2026.11.13 asks once, after a user turn with tool work, whether anything can still advance
// (openclaw.plan-completion-check). A model with nothing left restates its final answer.
export const COMPLETION_CHECK_PREFIX = 'Continue unfinished work from the current results.';
export function completionCheckReply(messages) {
  const last = messages.at(-1);
  if (last?.role !== 'user' || !textParts(last).some(part => part.startsWith(COMPLETION_CHECK_PREFIX))) return;
  const previous = messages.findLast(message => message.role === 'assistant' && !message.tool_calls?.length);
  const text = previous && textParts(previous).join('\n').trim();
  return text || undefined;
}

export function selectTaskLoopModelInput(messages) {
  const lastAssistant = messages.findLastIndex(message => message.role === 'assistant');
  const continuingTools = Boolean(messages[lastAssistant]?.tool_calls?.length);
  const lastFinalReply = messages.findLastIndex(message => message.role === 'assistant' && !message.tool_calls?.length);
  // A completion can also arrive before the FIRST inference of a new human turn.
  // Prefer its explicit fixture request over the coalesced native notification.
  for (let at = messages.length - 1; at > lastFinalReply; at--) {
    const message = messages[at]; if (message.role !== 'user') continue;
    const parts = textParts(message);
    const text = parts.filter(p => !p.includes('[Internal task completion event]') && !internalContext(p)).join('\n');
    const tag = lastTag(text);
    if (tag) return { at, tag };
  }
  for (let at = messages.length - 1; at >= 0; at--) {
    const message = messages[at]; if (message.role !== 'user') continue;
    const parts = textParts(message);
    // Native completed-task content is inside an internal block; historical inventory there is not an instruction.
    const completion = parts.find(p => p.includes('[Internal task completion event]') &&
      (internalContext(p) || p.includes('[[OPENCLAW_INTERNAL_CONTEXT_BEGIN]]')));
    const notification = completion || parts.some(p => p.startsWith('Native progress notification:'));
    // Native completion/progress can be injected after a tool result in the SAME turn.
    // A final assistant reply, rather than the last message's role, ends that tool chain.
    if (notification && continuingTools && at > lastFinalReply) continue;
    if (completion) {
      const event = completion.slice(completion.indexOf('[Internal task completion event]')).split(/Stats:|Conversation data/)[0].replaceAll('\\n', '\n');
      return { at, tag: event.includes('TASK_LOOP_SHORTLIST_DATA') || /task:\s*task-loop-research/.test(event) ? 'TASK_LOOP_RESEARCH_COMPLETION' : 'TASK_LOOP_ACP_COMPLETION',
        sourceSessionKey: event.match(/session_key:\s*(agent:[A-Za-z0-9:_-]+)/)?.[1] };
    }
    const text = parts.filter(p => !internalContext(p)).join('\n');
    const tag = lastTag(text);
    if (tag) return { at, tag };
    // 2026.11.13 pairs a completion with an untagged "[Inter-session message] ... Continue the OpenClaw
    // runtime event." stub, before or after its runtime context. The stub itself is not a request.
    if (/^\[Inter-session message\][^\n]*sourceTool=subagent_(announce|settle)/.test(text.trimStart()) && text.includes('Continue the OpenClaw runtime event.')) continue;
    // Never replay a historic human command for an untagged current native/background turn.
    if (text.trim() && messages.at(-1)?.role !== 'tool') return { at, tag: 'TASK_LOOP_OTHER' };
  }
  return { at: -1, tag: 'TASK_LOOP_OTHER' };
}

// An explicit native pre-execution skip is not a completed fixture step. Other errors
// still count: their effects may be uncertain and must never trigger a blind retry.
export function countTaskLoopToolResults(messages, at) {
  return messages.slice(at + 1).filter(m => m.role === 'tool' &&
    m.content !== 'Skipped to process an incoming message.').length;
}

// The native task fallback may deliver cancellation through a background-task
// wake rather than subagent_announce. Decode that current model-visible notice;
// this is fixture logic only, never runtime identity or cancellation authority.
export function hasTaskLoopCancellationNotice(messages, { runId, childSessionKey, label, status, nativeStatus }) {
  if (!runId || !label || selectTaskLoopModelInput(messages).sourceSessionKey !== childSessionKey ||
      (status !== 'cancelled' && nativeStatus !== 'cancelled')) return false;
  const lastFinal = messages.findLastIndex(m => m.role === 'assistant' && !m.tool_calls?.length);
  const notice = `Background task cancelled: ${label} (run ${runId.slice(0, 8)}).`;
  return messages.slice(lastFinal + 1).some(m => m.role === 'user' &&
    textParts(m).some(text => internalContext(text) && text.includes(notice)));
}

// OpenClaw 2026.11.13 without native Tasks: rein_task stop/change cannot cancel. It answers
// cancellation_pending with reason model_cancel_required; the model then calls the native
// subagents tool with action "cancel" and exactly that runId, and calls the same rein_task
// action again to confirm settlement. This scripts that model behaviour once per run and turn.
// `next` is the inserted call; `extra` counts the tool results it added, so each scenario's own
// step count is unchanged. Without model_cancel_required (OpenClaw 2026.9.5) nothing is inserted.
export function modelCancelStep(messages, at, { insert = true } = {}) {
  if (!insert) return { extra: 0 };
  const calls = [];
  for (const message of messages.slice(at + 1)) {
    if (message.role === 'assistant') for (const call of message.tool_calls ?? []) {
      let parsed; try { parsed = JSON.parse(call.function?.arguments ?? '{}'); } catch { parsed = {}; }
      const envelope = typeof parsed.id === 'string' && parsed.args !== undefined;
      calls.push({ id: call.id, name: envelope ? parsed.id.replace(/^openclaw:[a-z-]+:/, '') : call.function?.name, args: envelope ? parsed.args : parsed });
    } else if (message.role === 'tool' && message.content !== 'Skipped to process an incoming message.') {
      const call = calls.find(item => item.id === message.tool_call_id) ?? calls.findLast(item => item.result === undefined);
      if (call) call.result = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
    }
  }
  const cancelled = new Map(); let extra = 0;
  for (const call of calls) {
    if (call.name === 'subagents' && call.args?.action === 'cancel' && cancelled.has(call.args.runId) && !cancelled.get(call.args.runId).cancelledAt) {
      cancelled.get(call.args.runId).cancelledAt = true; extra++;
    } else if (call.name === 'rein_task' && ['stop', 'change'].includes(call.args?.action)) {
      const entry = cancelled.get(call.args.task);
      if (entry?.cancelledAt && !entry.confirmed) { entry.confirmed = true; extra++; }
      else if (!entry && /model_cancel_required/.test(call.result ?? '')) cancelled.set(call.args.task, { call });
    }
  }
  const last = calls.at(-1);
  if (last?.result === undefined) return { extra };
  for (const [runId, entry] of cancelled) {
    if (!entry.cancelledAt && entry.call === last) return { extra, next: { name: 'subagents', args: { action: 'cancel', runId } } };
    if (entry.cancelledAt && !entry.confirmed && last.name === 'subagents' && last.args?.runId === runId)
      return { extra, next: { name: 'rein_task', args: entry.call.args } };
  }
  return { extra };
}
