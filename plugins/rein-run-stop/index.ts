import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { isAbortRequestText } from 'openclaw/plugin-sdk/command-primitives-runtime';
import { abortAgentHarnessRun, resolveActiveEmbeddedRunSessionId } from 'openclaw/plugin-sdk/agent-harness-runtime';
import { createRunStop } from './run-stop.mjs';

// Lets an admitted channel participant stop the active run of their own conversation
// with a native stop word. It grants no other command; native fast abort still owns
// every command-authorized sender, including queue clearing and abort cutoffs.
export default definePluginEntry({
  id: 'rein-run-stop',
  name: 'Nori run stop',
  register(api) {
    const tasks = api.runtime.tasks;
    const stop = createRunStop({
      channels: api.pluginConfig?.channels,
      isAbortRequestText: text => isAbortRequestText(text),
      resolveActiveSessionId: sessionKey => resolveActiveEmbeddedRunSessionId(sessionKey),
      abortRun: sessionId => abortAgentHarnessRun(sessionId),
      listTasks: tasks?.async?.runs?.bindSession
        ? sessionKey => tasks.async.runs.bindSession({ sessionKey }).list() : undefined,
      cancelTask: tasks?.runs?.bindSession
        ? (sessionKey, taskId) => tasks.runs.bindSession({ sessionKey }).cancel({ taskId, cfg: api.runtime.config.current() })
        : undefined,
      log: observation => api.logger.info(`rein_run_stop ${JSON.stringify(observation)}`),
    });
    api.on('before_dispatch', stop.beforeDispatch, { priority: 1000 });
    api.on('message_sent', stop.messageSent);
  },
});
