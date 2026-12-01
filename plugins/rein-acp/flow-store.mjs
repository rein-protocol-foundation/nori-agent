// Durable continuation Flow storage. Callers see one interface; the backend is
// chosen at construction. Every read and write is scoped to one owner session.
//
// Interface:
//   backend                              'taskflow' (more backends plug in here)
//   create(ctx, { goal, stateJson })     new waiting Flow owned by the tool context's session
//   get(owner, flowId) / list(owner)     owner-scoped reads; another owner's Flow is never returned
//   apply(owner, flowId, expectedRevision, { status, stateJson, currentStep?, waitJson?, endedAt? })
//                                        compare-and-set write. Resolves { applied: true, flow } or
//                                        { applied: false, code } with code 'revision_conflict' when
//                                        the revision moved, or 'not_found' for a missing or foreign Flow.
//                                        Same-status writes (finish on a succeeded Flow) are allowed.
//   linkRun(owner, args)                 attach a native run projection; resolves { created, reason? }

export const FLOW_CONTROLLER = 'rein/task-continuation';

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
    async apply(owner, flowId, expectedRevision, { status, ...change }) {
      const writer = writers[status];
      if (!writer) throw Error(`rein_flow_store_status_unsupported: ${status}`);
      return bound(owner)[writer]({ flowId, expectedRevision, ...change });
    },
    linkRun: (owner, args) => bound(owner).runTask(args),
  };
}
