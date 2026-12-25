// Synthetic gateway only. Registrations can live in different loader instances.
// Coordinate through the probe's private directory, never a process-global run map.
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export const orders = [
  ['normal', '100000000000000007'],
  ['cancel', '100000000000000008'],
  ['drain', '100000000000000009'],
];
export const orderAgent = mode => 'nori-order-' + mode;
export const orderMarker = (mode, sender) => 'CASE_' + mode.toUpperCase() + '_' + sender;
export const orderSender = sender => sender === 'A' ? '100000000000000003' : '100000000000000005';
const trace = event => appendFileSync(process.env.REIN_SCOPED_ORDER, JSON.stringify(event) + '\n');
export const events = path => readFileSync(path ?? process.env.REIN_SCOPED_ORDER, 'utf8')
  .split('\n').filter(Boolean).map(line => JSON.parse(line));

export async function waitForOrder(agentId, stage, sender) {
  const deadline = Date.now() + 20000;
  do {
    const rows = events();
    const hit = rows.find(row => row.agentId === agentId && row.stage === stage && row.sender === sender);
    if (hit) return hit;
    await delay(25);
  } while (Date.now() < deadline);
  throw new Error(`order_timeout:${agentId}:${stage}:${sender}`);
}

// Hold the first provider call before entering Rein. The host owns cancellation,
// the original signal, and the decision when to publish execution settlement.
export function registerOrderProbe(api, production, abortRun) {
  const modeOf = id => orders.find(([mode]) => id === orderAgent(mode))?.[0];
  const unsubscribe = api.runtime.events.onAgentEvent(event => {
    if (event.stream !== 'lifecycle' || event.data?.executionSettled !== true) return;
    const run = events().find(row => row.stage === 'admitted' && row.runId === event.runId);
    if (run) trace({ ...run, stage: 'settled', phase: event.data.phase });
  });
  if (api.lifecycle.onDispose) api.lifecycle.onDispose(unsubscribe);
  else api.lifecycle.registerRuntimeLifecycle({ id: 'order-probe', dispose: unsubscribe });
  production.register(new Proxy(api, { get(target, property) {
    if (property === 'on') return (name, hook, opts) => {
      if (name !== 'before_agent_run' || opts?.priority !== 100) return target.on(name, hook, opts);
      return target.on(name, (event, ctx) => {
        const result = hook(event, ctx);
        if (modeOf(ctx.agentId) && result?.outcome === 'pass') {
          const { agentId, sessionId, sessionKey, runId, senderId } = ctx;
          const sender = ['A', 'B'].find(id => senderId === orderSender(id));
          trace({ stage: 'admitted', agentId, sessionId, sessionKey, runId, sender });
        }
        return result;
      }, opts);
    };
    if (property === 'registerProvider') return provider => target.registerProvider({
      ...provider,
      wrapStreamFn(ctx) {
        const { agentId } = ctx;
        const mode = modeOf(agentId);
        const send = provider.wrapStreamFn(ctx);
        if (!mode) return send;
        return async (model, context, options) => {
          const { sessionId, signal } = options;
          const user = context.messages.findLast(message => message.role === 'user');
          const sender = ['B', 'A'].find(id => JSON.stringify(user?.content ?? '').includes(orderMarker(mode, id)));
          if (!sender || !sessionId || !signal) throw new Error('missing_native_order_context');
          const record = stage => trace({ stage, agentId, sessionId, sender, aborted: signal.aborted });
          record('entered');
          if (sender === 'A' && mode !== 'normal') {
            signal.addEventListener('abort', () => record('aborted'), { once: true });
            record('cancel');
            if (!abortRun(sessionId)) throw new Error('native_order_cancel_failed');
            await waitForOrder(agentId, 'aborted', 'A');
            if (mode === 'drain') await waitForOrder(agentId, 'entered', 'B');
          }
          if (sender === 'B' && mode === 'drain') await waitForOrder(agentId, 'refused', 'A');
          record('dispatch');
          let output;
          try { output = send(model, context, options); }
          catch (error) {
            if (signal.aborted && error.message === 'rein_router_scoped_origin_required') record('refused');
            throw error;
          }
          if (sender === 'A' && mode !== 'normal') {
            output.result().then(() => record('unexpected-result'), () => record('refused'));
          }
          return output;
        };
      },
    });
    return Reflect.get(target, property);
  } }));
}
