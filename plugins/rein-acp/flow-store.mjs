// Durable continuation Flow storage. Callers see one interface; the backend is
// chosen at construction. Every read and write is scoped to one owner session.
//
// Interface:
//   backend                              'taskflow' (more backends plug in here)
//   create(ctx, { goal, stateJson })     new waiting Flow owned by the tool context's session
//   get(owner, flowId) / list(owner)     owner-scoped reads; another owner's Flow is never returned
//   apply(owner, flowId, expectedRevision, { status, stateJson, currentStep?, waitJson?, endedAt? })
//                                        compare-and-set write; resolves { applied, code?, flow? }
//                                        with code 'revision_conflict' when the revision moved
//   linkRun(owner, args)                 attach a native run projection; resolves { created, reason? }

export const FLOW_CONTROLLER = 'rein/task-continuation';
export const FLOW_STATUSES = ['waiting', 'succeeded', 'failed'];

/** Native managed TaskFlow backend (OpenClaw 2026.9.5 `api.runtime.tasks`). */
export function createTaskFlowStore(tasks) {
  // Bind per call: the host binding is cheap, and a binding is never reused across owners.
  const bound = owner => tasks.async.managedFlows.bindSession({ sessionKey: owner });
  const writers = { waiting: 'setWaiting', succeeded: 'finish', failed: 'fail' };
  return {
    backend: 'taskflow',
    create: (ctx, { goal, stateJson }) => tasks.async.managedFlows.fromToolContext(ctx)
      .createManaged({ controllerId: FLOW_CONTROLLER, goal, status: 'waiting', stateJson }),
    get: (owner, flowId) => bound(owner).get(flowId),
    list: owner => bound(owner).list(),
    apply(owner, flowId, expectedRevision, { status, ...change }) {
      const writer = writers[status];
      if (!writer) throw Error(`rein_flow_store_status_unsupported: ${status}`);
      return bound(owner)[writer]({ flowId, expectedRevision, ...change });
    },
    linkRun: (owner, args) => bound(owner).runTask(args),
  };
}
