// Native run status and control for continuation and rein_task.
//
// Interface:
//   backend                                'tasks' (more backends plug in here)
//   forOwner(sessionKey, agentId)          { resolve(token), cancel({ taskId, cfg }) } for one owner session
//   fromToolContext(ctx)                   { resolve(token), get(taskId), cancel({ taskId, cfg }) } for a tool call
//   waitForRun({ runId, timeoutMs })       native agent.wait snapshot
//
// Tokens are a task id, run id or child session key. Results are native task
// records; callers still check owner, scope, run and child identity themselves.

/** OpenClaw 2026.9.5 `api.runtime.tasks` backend. */
export function createTaskRunControl({ tasks, subagent }) {
  // Resolve host bindings per call so a binding is never reused across owners.
  const ownerRuns = (sessionKey, agentId) => tasks.async.runs.bindSession({ sessionKey, agentId });
  return {
    backend: 'tasks',
    forOwner: (sessionKey, agentId) => ({
      resolve: token => ownerRuns(sessionKey, agentId).resolve(token),
      cancel: args => tasks.runs.bindSession({ sessionKey, agentId }).cancel(args),
    }),
    fromToolContext(ctx) {
      const runs = tasks.async.runs.fromToolContext(ctx);
      return { resolve: token => runs.resolve(token), get: taskId => runs.get(taskId),
        cancel: args => tasks.runs.fromToolContext(ctx).cancel(args) };
    },
    waitForRun: args => subagent.waitForRun(args),
  };
}
