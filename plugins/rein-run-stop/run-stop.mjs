// Stop words from admitted channel participants abort the active run of their own conversation.
//
// Native fast abort only accepts command-authorized senders (commands.allowFrom). A participant
// admitted by channel ingress, but not granted text commands, otherwise has "stop" queued
// behind the run it is meant to end. This hook covers that gap without granting any other command.
// Command-authorized senders never reach it: native fast abort handles them before before_dispatch.
const TERMINAL_TASK_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'timed_out', 'lost']);
const SLACK_MENTION = /<[@!][^>]*>/g;
// While a run is active, native dispatch ties this message's acknowledgement to that run's abort
// signal. Aborting first would cancel the acknowledgement, so the abort follows its queueing.
export const ACKNOWLEDGEMENT_LEAD_MS = 300;

export function stopRequestText(content) {
  return typeof content === 'string' ? content.replace(SLACK_MENTION, ' ').replace(/\s+/g, ' ').trim() : '';
}

export function formatRunStopReply({ activeRun, stoppedTasks, failedTasks }) {
  const tasks = stoppedTasks > 0 ? ` Stopped ${stoppedTasks} background task${stoppedTasks === 1 ? '' : 's'}.` : '';
  const failure = failedTasks > 0
    ? ` Cancellation was incomplete for ${failedTasks} background task${failedTasks === 1 ? '' : 's'}. Send stop again.`
    : '';
  if (activeRun || stoppedTasks > 0) return `⚙️ Agent was aborted.${tasks}${failure}`;
  return `⚙️ Nothing is running in this thread.${failure}`;
}

/**
 * @param {{
 *   channels?: string[],
 *   isAbortRequestText: (text: string) => boolean,
 *   resolveActiveSessionId: (sessionKey: string) => string | undefined,
 *   abortRun: (sessionId: string) => boolean,
 *   listTasks?: (sessionKey: string) => Promise<Array<{ id: string, status: string }>>,
 *   cancelTask?: (sessionKey: string, taskId: string) => Promise<{ cancelled: boolean }>,
 *   defer?: (run: () => void, ms: number) => void,
 *   acknowledgementLeadMs?: number,
 *   log?: (observation: Record<string, unknown>) => void,
 * }} deps
 */
export function createRunStop(deps) {
  const channels = new Set(deps.channels ?? ['slack']);
  const defer = deps.defer ?? ((run, ms) => { setTimeout(run, ms).unref?.(); });
  const leadMs = deps.acknowledgementLeadMs ?? ACKNOWLEDGEMENT_LEAD_MS;
  return async function beforeDispatch(event, ctx) {
    const channel = ctx?.channelId ?? event?.channel;
    const sessionKey = ctx?.sessionKey ?? event?.sessionKey;
    const senderId = ctx?.senderId ?? event?.senderId;
    if (!channels.has(channel) || !sessionKey || !senderId) return;
    if (!deps.isAbortRequestText(stopRequestText(event?.content))) return;

    const observation = { channel, sessionKey, senderId, messageId: ctx?.messageId ?? event?.messageId };
    const sessionId = deps.resolveActiveSessionId(sessionKey);
    if (sessionId) {
      defer(() => {
        let aborted = false;
        try { aborted = deps.abortRun(sessionId) === true; } catch { aborted = false; }
        deps.log?.({ ...observation, phase: 'run', aborted });
      }, leadMs);
    }
    let stoppedTasks = 0, failedTasks = 0;
    if (deps.listTasks && deps.cancelTask) {
      let tasks = [];
      try { tasks = await deps.listTasks(sessionKey); } catch { failedTasks += 1; }
      for (const task of tasks) {
        if (!task?.id || TERMINAL_TASK_STATUSES.has(task.status)) continue;
        try {
          if ((await deps.cancelTask(sessionKey, task.id))?.cancelled) stoppedTasks += 1;
          else failedTasks += 1;
        } catch { failedTasks += 1; }
      }
    }
    deps.log?.({ ...observation, phase: 'request', activeRun: Boolean(sessionId), stoppedTasks, failedTasks });
    return { handled: true, text: formatRunStopReply({ activeRun: Boolean(sessionId), stoppedTasks, failedTasks }) };
  };
}
