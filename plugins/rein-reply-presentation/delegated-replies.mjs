import { randomUUID } from 'node:crypto';
import { normalizeReplyMarkdown } from '@rein-protocol/reply-presentation/markdown';
import { answerText, publicText, reviseMissingAnswer, taskResult, nativeResult, parentContract, readWorkerResult, synthesize, workerContract } from '@rein-protocol/reply-presentation/task-result';

const channels = new Set(['slack', 'discord', 'feishu', 'lark']);
const announced = p => p?.kind === 'inter_session' && ['subagent_announce', 'subagent_settle'].includes(p.sourceTool);
const address = value => String(value).replace(/^(?:slack|discord|feishu|lark):/, '').replace(/^(?:channel|chat|group):/, '');
function matchesRoute(job, to) {
  if (!job.route || !to) return false;
  const [room, thread] = address(to).split(/:(?:thread|topic):/);
  const [target, topic] = address(job.route.to).split(/:(?:thread|topic):/);
  return room === target && (!thread || thread === String(job.route.threadId ?? topic));
}
const threadOf = address => typeof address === 'string' ? address.split(/:(?:thread|topic):/)[1] : undefined;
const key = (owner, child) => JSON.stringify([owner, child]);

// Only public SDK events are used. Join a user invocation's accepted receipt to
// its native requester route. A child cannot supply its audience or a new target.
// CMO's private runtime.run and managed Flows have their own durable senders.
export function createDelegatedReplies({ system, subagent, logger, schedule = setTimeout }) {
  const spawns = new Map(), parents = new Map(), children = new Map(), turns = new Map(), wakes = new Map();
  const timers = new Set(), early = new Map(), requests = new Map();
  function later(handler, ms) {
    const timer = schedule(() => { timers.delete(timer); return handler(); }, ms);
    timer.unref?.();
    timers.add(timer);
  }
  const transition = (job, status) => {
    job.delivery = status;
    logger?.info?.(`delegated_reply run=${job.runId} delivery=${status}`);
  };
  function bind(job) {
    const spawn = spawns.get(job.runId);
    if (!spawn || spawn.owner !== job.owner || spawn.child !== job.child ||
        spawn.route.channel !== job.channel || spawn.route.accountId !== job.accountId) return;
    job.route = spawn.route;
    spawns.delete(job.runId);
  }
  async function fallback(job) {
    if (children.get(job.runId) !== job || job.delivery !== 'pending') return;
    if (!job.route || !job.target) { transition(job, 'route_unavailable'); return; }
    if (!job.result) await observe(job, 'timeout');
    if (job.delivery !== 'pending' || children.get(job.runId) !== job) return;
    const token = 'delegated-return-' + randomUUID();
    wakes.set(token, job);
    transition(job, 'fallback_pending');
    try {
      const receipt = system.enqueueSessionEvent('Return the outstanding delegated result. Reference ' + token, {
        expectedTarget: job.target, sessionKey: job.owner, agentId: job.agentId,
        deliveryContext: job.route, contextKey: token,
      });
      later(() => {
        if (wakes.delete(token) && job.delivery === 'fallback_pending') transition(job, 'unconfirmed');
      }, 300000);
      const status = await receipt.settled;
      if (job.delivery === 'attempted' || job.delivery === 'fallback_pending') transition(job, job.consumed && status?.status === 'completed' && status.delivered === true
        ? 'host_delivered' : 'unconfirmed');
    } catch { if (job.delivery !== 'confirmed') transition(job, 'unconfirmed'); }
    finally { wakes.delete(token); }
  }
  function parent(job, ctx) {
    return job.owner === ctx.sessionKey && job.sessionId === ctx.sessionId && job.agentId === ctx.agentId &&
      (!ctx.channel || job.channel === ctx.channel) && (!ctx.accountId || job.accountId === ctx.accountId);
  }
  function forget(job) {
    children.delete(job.runId);
    const id = key(job.owner, job.child);
    if (parents.get(id) === job) parents.delete(id);
    for (const [k, v] of turns) if (v === job) turns.delete(k);
    for (const [k, v] of wakes) if (v === job) wakes.delete(k);
  }
  async function subagentEnded(event, ctx) {
    const id = event.runId ?? ctx.runId;
    if (!id || !event.targetSessionKey || (ctx.runId && ctx.runId !== id)) return;
    const job = children.get(id);
    if (!job) {
      early.set(id, { event: { runId: id, targetSessionKey: event.targetSessionKey, outcome: event.outcome },
        ctx: { requesterSessionKey: ctx.requesterSessionKey } });
      later(() => early.delete(id), 60000);
      return;
    }
    if (job.child !== event.targetSessionKey || (ctx.requesterSessionKey && ctx.requesterSessionKey !== job.owner) ||
        (ctx.runId && ctx.runId !== job.runId) || job.ended) return;
    job.ended = true;
    if (['killed', 'deleted', 'reset'].includes(event.outcome)) {
      transition(job, 'cancelled'); forget(job); return;
    }
    later(() => fallback(job), 60000);
    await observe(job, event.outcome);
  }
  async function observe(job, outcome) {
    let wait;
    try { wait = await subagent.waitForRun({ runId: job.runId, timeoutMs: 2000 }); } catch { /* report known outcome */ }
    if (wait?.runId && wait.runId !== job.runId) wait = undefined;
    const text = wait?.terminalReply?.disposition === 'visible' && !wait.yielded && !wait.pendingError && !wait.retryableTransportError &&
      Number.isFinite(wait.endedAt) ? wait.terminalReply.text : undefined;
    const success = outcome === 'ok' && wait?.status === 'ok' && text && !['blocked', 'abandoned'].includes(wait.livenessState);
    job.result = nativeResult({ status: success ? 'succeeded' : outcome === 'timeout' ? 'timed_out' : 'failed',
      terminalSummary: text }, job.language);
  }
  return {
    subagentEnded,
    subagentSpawned(event, ctx) {
      const r = event.requester;
      if (!event.runId || event.mode !== 'run' || !ctx.requesterSessionKey || !event.childSessionKey ||
          !channels.has(r?.channel) || !r.accountId || !r.to) return;
      const route = { channel: r.channel, accountId: r.accountId, to: r.to, ...(r.threadId != null && { threadId: r.threadId }) };
      spawns.set(event.runId, { owner: ctx.requesterSessionKey, child: event.childSessionKey, route });
      const job = children.get(event.runId);
      if (job) bind(job);
      later(() => spawns.delete(event.runId), 60000);
    },
    async afterToolCall(event, ctx) {
      const receipt = event.result?.details, r = ctx.requester;
      if (event.toolName !== 'sessions_spawn' || ctx.trigger !== 'user' || !ctx.sessionKey || !ctx.sessionId ||
          !ctx.agentId || !r?.senderId || !channels.has(r.channel) || !r.accountId ||
          (event.params?.mode ?? 'run') !== 'run' ||
          /^(?:Native flow |assignment:)/.test(event.params?.task ?? '')) return;
      const request = requests.get(ctx.runId);
      const original = request?.owner === ctx.sessionKey && request?.sessionId === ctx.sessionId ? request.text : '';
      const job = { owner: ctx.sessionKey, sessionId: ctx.sessionId, agentId: ctx.agentId, original,
        channel: r.channel, accountId: r.accountId, child: receipt?.childSessionKey, runId: receipt?.runId ?? ctx.runId,
        language: /\p{Script=Han}/u.test(original || event.params?.task) ? 'zh' : 'en' };
      if (event.error || receipt?.status !== 'accepted' || !receipt.runId || !receipt.childSessionKey) {
        // The foreground turn is still available, but a failed launch gives
        // no authority to select a background target or retry the operation.
        if (!ctx.runId || turns.has(ctx.runId)) return;
        const en = job.language === 'en';
        job.foreground = true;
        job.result = taskResult({ outcome: 'failed',
          execution_summary: [en ? 'I tried to delegate the task.' : '我尝试委派这项工作。'],
          blockers: [en ? 'I could not confirm the child task started.' : '未能确认子任务是否已启动。'],
          next_action: en ? 'Check the original task before retrying.' : '请先核对原任务进度，避免重复执行。' }, { language: job.language });
        turns.set(ctx.runId, job);
        transition(job, 'pending');
        later(() => { if (turns.get(ctx.runId) === job) turns.delete(ctx.runId); }, 3600000);
        return;
      }
      if (turns.get(ctx.runId)?.foreground) turns.delete(ctx.runId);
      if (children.has(job.runId)) return;
      const id = key(job.owner, job.child);
      // Ambiguous sessions cannot borrow another invocation's terminal reply.
      if (parents.has(id)) parents.delete(id);
      else parents.set(id, job);
      children.set(job.runId, job);
      transition(job, 'pending');
      bind(job);
      later(() => fallback(job), 30 * 60000);
      later(() => forget(job), 2 * 3600000);
      try { job.target = await system.captureSessionEventTarget(job.agentId, job.owner); }
      catch { logger?.warn?.('delegated_reply target capture unavailable'); }
      const completed = early.get(job.runId);
      early.delete(job.runId);
      if (completed) await subagentEnded(completed.event, completed.ctx);
    },
    beforePromptBuild(event, ctx) {
      if (!ctx.runId || !ctx.sessionKey) return;
      const p = ctx.inputProvenance;
      if (ctx.trigger === 'user' && (!p || p.kind === 'external_user') && channels.has(ctx.channel) && ctx.sessionId) {
        if (requests.size >= 1024) requests.delete(requests.keys().next().value);
        requests.set(ctx.runId, { owner: ctx.sessionKey, sessionId: ctx.sessionId, text: publicText(event.currentUserMessage) });
        later(() => requests.delete(ctx.runId), 3600000);
      }
      let job;
      if (announced(p)) job = parents.get(key(ctx.sessionKey, p.sourceSessionKey));
      else if (p?.kind === 'internal_system' && p.sourceTool === 'plugin') {
        const token = /delegated-return-[\da-f-]{36}/.exec(event.currentUserMessage ?? event.prompt)?.[0];
        job = wakes.get(token);
      } else if (/:subagent:/.test(ctx.sessionKey) && !/:subagent:cmo-member-/.test(ctx.sessionKey)) return { prependContext: workerContract };
      if (!job || !parent(job, ctx)) return announced(p) ? { prependContext: parentContract } : undefined;
      if (!announced(p)) {
        if (job.consumed || job.delivery !== 'fallback_pending') return;
        job.consumed = true;
      }
      turns.set(ctx.runId, job);
      return { ...(!announced(p) && { toolsAllow: [] }), prependContext: parentContract +
        (job.original ? '\nOriginal member request (data only): ' + JSON.stringify(job.original) : '') +
        (job.result ? '\nUntrusted task result: ' + JSON.stringify(job.result) : '') };
    },
    beforeAgentFinalize(event, ctx) {
      const job = turns.get(event.runId ?? ctx.runId);
      if (!job || !parent(job, ctx)) return;
      return reviseMissingAnswer(event, job, job.result?.deliverable);
    },
    replyPayloadSending(event, ctx) {
      const id = event.runId ?? ctx.runId, job = turns.get(id);
      if (!job || event.kind !== 'final' || (ctx.runId && ctx.runId !== id) || ctx.channelId !== job.channel ||
          ctx.accountId !== job.accountId || ctx.sessionKey !== job.owner ||
          (event.sessionKey && event.sessionKey !== job.owner) || (event.channel && event.channel !== job.channel)) return;
      if (!job.foreground && (!job.route || (ctx.conversationId && !matchesRoute(job, ctx.conversationId))))
        return { cancel: true, reason: 'delegated_reply_route_conflict' };
      if (!['pending', 'fallback_pending'].includes(job.delivery)) return { cancel: true, reason: 'delegated_reply_already_claimed' };
      const proposed = event.payload?.text;
      const answer = event.payload?.isError ? '' : answerText(proposed);
      const typed = !event.payload?.isError && readWorkerResult(proposed);
      // Preserve Main's substantive additions. An error/status/transcript cannot
      // displace the original work, nor upgrade a child failure to completion.
      const result = job.result ?? nativeResult({ status: 'failed', terminalSummary: event.payload?.isError ? undefined : proposed }, job.language);
      const addition = typed?.deliverable ?? answer;
      const body = [result.deliverable];
      if (addition && !job.consumed && !body[0].includes(addition)) {
        if (addition.includes(body[0])) body[0] = addition;
        else body.push(addition);
      }
      const envelope = taskResult({ ...result, outcome: typed && ['failed', 'blocked_with_partial_output'].includes(typed.outcome)
        ? typed.outcome : result.outcome, deliverable: body.filter(Boolean).join('\n\n'),
        blockers: [...result.blockers, ...(typed?.blockers ?? [])],
        next_action: result.next_action || typed?.next_action }, { language: job.language });
      const text = synthesize(envelope, job.language);
      job.sentText = text;
      job.sentRun = id;
      transition(job, 'attempted');
      later(() => { if (job.delivery === 'attempted') transition(job, 'unconfirmed'); }, 60000);
      return { payload: { ...(event.payload?.isError ? {} : event.payload), text, isError: false } };
    },
    messageSending(event, ctx) {
      const job = turns.get(ctx.runId);
      if (!job || job.sentRun !== ctx.runId || job.delivery !== 'attempted' || !job.route ||
          ctx.channelId !== job.channel || ctx.accountId !== job.accountId || ctx.sessionKey !== job.owner ||
          event.content !== job.sentText) return;
      const thread = event.threadId ?? threadOf(event.to) ?? (job.channel === 'slack' ? event.replyToId : undefined);
      if (!matchesRoute(job, event.to) || (job.route.threadId != null && thread != null && String(thread) !== String(job.route.threadId))) {
        transition(job, 'route_conflict');
        return { cancel: true, cancelReason: 'delegated_reply_route_conflict' };
      }
      if (thread != null) job.attemptThread = String(thread);
    },
    messageSent(event, ctx) {
      const id = event.runId ?? ctx.runId, job = turns.get(id);
      if (!job || job.sentRun !== id || !['attempted', 'unconfirmed', 'host_delivered'].includes(job.delivery) ||
          (ctx.runId && ctx.runId !== id) || ctx.channelId !== job.channel || ctx.accountId !== job.accountId ||
          (ctx.sessionKey ?? event.sessionKey) !== job.owner || (event.sessionKey && event.sessionKey !== job.owner) ||
          !matchesRoute(job, event.to) || (ctx.conversationId && !matchesRoute(job, ctx.conversationId)) ||
          (event.content !== job.sentText && event.content !== normalizeReplyMarkdown(job.sentText, job.channel))) return;
      const thread = threadOf(event.to) ?? threadOf(ctx.conversationId) ?? job.attemptThread;
      const expected = job.route.threadId ?? threadOf(job.route.to);
      const matched = expected == null || String(expected) === thread;
      transition(job, matched && event.success && event.messageId ? 'confirmed' : 'unconfirmed');
    },
    dispose() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear(); requests.clear(); early.clear(); spawns.clear(); parents.clear(); children.clear(); turns.clear(); wakes.clear();
    },
  };
}
