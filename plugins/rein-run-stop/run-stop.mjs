// Stop words from admitted channel participants abort the active run of their own conversation.
//
// Native fast abort only accepts command-authorized senders (commands.allowFrom). A participant
// admitted by channel ingress, but not granted text commands, otherwise has "stop" queued
// behind the run it is meant to end. This hook covers that gap without granting any other command.
// Command-authorized senders never reach it: native fast abort handles them before before_dispatch.
const TERMINAL_TASK_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'timed_out', 'lost']);
// Native stop reaches the session's child agent runs, not its scheduled or CLI work.
const STOPPABLE_TASK_RUNTIMES = new Set(['subagent', 'acp']);
const SLACK_MENTION = /<[@!][^>]*>/g;
// While a run is active, native dispatch ties this message's acknowledgement to that run's abort
// signal, so an abort before the acknowledgement is queued would also cancel the acknowledgement.
// The abort fires when the acknowledgement is sent, or after this fallback if that is not observed.
export const ABORT_FALLBACK_MS = 1000;

export function stopRequestText(content) {
  return typeof content === 'string' ? content.replace(SLACK_MENTION, ' ').replace(/\s+/g, ' ').trim() : '';
}

export function formatRunStopReply({ activeRun, stoppedTasks, failedTasks }) {
  const tasks = stoppedTasks > 0 ? ` Stopped ${stoppedTasks} background task${stoppedTasks === 1 ? '' : 's'}.` : '';
  const failure = failedTasks > 0
    ? ` Cancellation was incomplete for ${failedTasks} background task${failedTasks === 1 ? '' : 's'}. Send stop again.`
    : '';
  if (activeRun) return `⚙️ Stopping the current run.${tasks}${failure}`;
  if (stoppedTasks > 0) return `⚙️ Nothing was running in this thread.${tasks}${failure}`;
  return `⚙️ Nothing is running in this thread.${failure}`;
}

/**
 * @param {{
 *   channels?: string[],
 *   isAbortRequestText: (text: string) => boolean,
 *   resolveActiveSessionId: (sessionKey: string) => string | undefined,
 *   abortRun: (sessionId: string) => boolean,
 *   listTasks?: (sessionKey: string) => Promise<Array<{ id: string, status: string, runtime?: string }>>,
 *   cancelTask?: (sessionKey: string, taskId: string) => Promise<{ cancelled: boolean }>,
 *   defer?: (run: () => void, ms: number) => void,
 *   abortFallbackMs?: number,
 *   log?: (observation: Record<string, unknown>) => void,
 * }} deps
 */
export function createRunStop(deps) {
  const channels = new Set(deps.channels ?? ['slack']);
  const defer = deps.defer ?? ((run, ms) => { setTimeout(run, ms).unref?.(); });
  const fallbackMs = deps.abortFallbackMs ?? ABORT_FALLBACK_MS;
  /** sessionKey -> { text, fire } for stops whose acknowledgement has not been seen yet. */
  const pending = new Map();

  async function beforeDispatch(event, ctx) {
    const channel = ctx?.channelId ?? event?.channel;
    const sessionKey = ctx?.sessionKey ?? event?.sessionKey;
    const senderId = ctx?.senderId ?? event?.senderId;
    // Group and channel turns only: a DM can share the main session with other people's runs.
    if (!channels.has(channel) || event?.isGroup !== true || !sessionKey || !senderId) return;
    if (!deps.isAbortRequestText(stopRequestText(event?.content))) return;

    const observation = { channel, sessionKey, senderId, messageId: ctx?.messageId ?? event?.messageId };
    const activeRun = Boolean(deps.resolveActiveSessionId(sessionKey));
    let stoppedTasks = 0, failedTasks = 0;
    if (deps.listTasks && deps.cancelTask) {
      let tasks = [];
      try { tasks = await deps.listTasks(sessionKey); } catch { failedTasks += 1; }
      for (const task of tasks) {
        if (!task?.id || TERMINAL_TASK_STATUSES.has(task.status) ||
          (task.runtime && !STOPPABLE_TASK_RUNTIMES.has(task.runtime))) continue;
        try {
          if ((await deps.cancelTask(sessionKey, task.id))?.cancelled) stoppedTasks += 1;
          else failedTasks += 1;
        } catch { failedTasks += 1; }
      }
    }
    const text = formatRunStopReply({ activeRun, stoppedTasks, failedTasks });
    if (activeRun) {
      // Armed after the hook's own awaits, so slow task reads cannot outrun the acknowledgement.
      let fired = false;
      const fire = trigger => {
        if (fired) return;
        fired = true;
        if (pending.get(sessionKey)?.fire === fire) pending.delete(sessionKey);
        // Re-resolve: a run that already ended needs no abort.
        const sessionId = deps.resolveActiveSessionId(sessionKey);
        let aborted = false;
        if (sessionId) {
          try { aborted = deps.abortRun(sessionId) === true; } catch { aborted = false; }
        }
        deps.log?.({ ...observation, phase: 'run', trigger, activeRun: Boolean(sessionId), aborted });
      };
      pending.set(sessionKey, { text, fire });
      defer(() => fire('fallback'), fallbackMs);
    }
    deps.log?.({ ...observation, phase: 'request', activeRun, stoppedTasks, failedTasks });
    return { handled: true, text };
  }

  function messageSent(event, ctx) {
    const sessionKey = ctx?.sessionKey ?? event?.sessionKey;
    const entry = sessionKey ? pending.get(sessionKey) : undefined;
    if (entry && typeof event?.content === 'string' && event.content.includes(entry.text)) entry.fire('acknowledged');
  }

  return { beforeDispatch, messageSent };
}
