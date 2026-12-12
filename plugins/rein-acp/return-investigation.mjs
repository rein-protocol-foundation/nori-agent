import { createHash } from 'node:crypto';
import { terminalFromWait } from './run-control.mjs';

const controllerId = 'rein/cmo-return-investigation';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function createReturnInvestigator({ flowStore, runControl, clock = Date.now }) {
  return async function investigate({ ownerKey, ownerAgentId, sessionId, route, runId, childSessionKey, recordedRun, startedAt, inspect, current }) {
    const flowId = 'cmo-return-' + digest([ownerKey, sessionId, route, runId]);
    let flow = await flowStore.get(ownerKey, flowId);
    if (!flow) {
      if (!await current()) return;
      try {
        flow = await flowStore.create({ sessionKey: ownerKey, deliveryContext: route }, { flowId, controllerId,
          goal: 'Check the delayed CMO reply and restore its original-thread return.',
          stateJson: { runId, childSessionKey } });
      } catch (error) {
        // The same owner may be recovering the same return on another service instance.
        if (error.message !== 'rein_flow_store_exists') throw error;
        flow = await flowStore.get(ownerKey, flowId);
      }
    }
    if (flow?.controllerId !== controllerId || flow.ownerKey !== ownerKey || flow.stateJson.runId !== runId ||
        flow.stateJson.childSessionKey !== childSessionKey || !await current()) return;
    if (flow.status === 'succeeded') return { flowId, ...flow.stateJson.observation };
    if (recordedRun) {
      // The CMO store records admission by the worker itself. Adopt only that exact run.
      await runControl.adoptAttempt?.({ runId, childSessionKey, ownerKey, ownerAgentId, runtime: 'subagent', startedAt });
    }
    const owner = runControl.forOwner(ownerKey, ownerAgentId);
    const task = await owner.resolve(runId);
    if (task && (task.runId !== runId || task.ownerKey !== ownerKey || task.childSessionKey !== childSessionKey ||
        task.scope !== 'session' || task.runtime !== 'subagent')) return;
    let wait;
    if (task && await current()) {
      try { wait = await runControl.waitForRun({ runId, timeoutMs: 25 }); } catch { /* Unavailable is an observation. */ }
    }
    if ((wait?.runId && wait.runId !== runId) || wait?.retryableTransportError || wait?.pendingError) wait = undefined;
    const terminal = terminalFromWait(wait, runId);
    const settled = terminal ?? (Number.isFinite(task?.endedAt) && ['succeeded','failed','cancelled','timed_out'].includes(task.status) ? task : null);
    if (!await current()) return;
    const observation = await inspect({ terminal: settled, wait, task });
    if (!observation) return;
    const next = await flowStore.apply(ownerKey, flowId, flow.revision, {
      status: observation.finished ? 'succeeded' : 'waiting', currentStep: observation.condition,
      stateJson: { runId, childSessionKey, observation }, ...(observation.finished ? { endedAt: clock() } : {}),
    });
    return next.applied ? { flowId, ...observation } : undefined;
  };
}
