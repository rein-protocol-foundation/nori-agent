// Boundary probe only. Exercise the pinned receiver with an isolated SDK test queue.
// Never install a plugin, start a transport, manufacture a signature or dispatch to a model.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createChannelIngressQueueForTests, closeOpenClawStateDatabaseForTest }
  from '../../vendor/openclaw/src/plugin-sdk/channel-ingress-test-runtime.js';
import { createSlackDurableIngress, resolveSlackIngressTurnLifecycle }
  from '../../vendor/openclaw/extensions/slack/src/monitor/ingress.js';

const stateDir = mkdtempSync(join(tmpdir(), 'events-private-probe-'));
const accountId = 'default';
const queue = createChannelIngressQueueForTests({
  channelId: 'slack', accountId, stateDir,
});
const ingress = createSlackDurableIngress({ queue, accountId, pollIntervalMs: 60_000 });
const order: string[] = [];
const body = {
  type: 'event_callback', event_id: 'EvFIXTURE', team_id: 'TFIXTURE', api_app_id: 'AFIXTURE',
  event: { type: 'message', channel_type: 'im', channel: 'DFIXTURE', user: 'UACTOR',
    ts: '1700000000.000001', text: 'synthetic private marker' },
};
let receive;
const receiver = ingress.wrapReceiver({
  init(app) { receive = event => app.processEvent(event); },
  async start() { throw new Error('unexpected transport start'); },
  async stop() {},
});
receiver.init({
  async processEvent(event) {
    order.push('dispatch');
    await resolveSlackIngressTurnLifecycle(event.customProperties)?.onAdopted();
  },
});

try {
  ingress.start();
  await receive({
    body,
    // Non-secret transport metadata outside the parsed event is not passed to admission.
    customProperties: { transportMarker: 'fixture' },
    async ack() {
      const rows = await queue.listPending();
      assert.equal(rows.length, 1);
      const payload = rows[0].payload;
      assert.deepEqual(Object.keys(payload).sort(), ['body', 'kind', 'receivedAt', 'version']);
      assert.equal(payload.kind, 'events-api');
      assert.ok(payload.body.event.text === body.event.text);
      order.push('already durable at ack');
    },
  });
  await ingress.waitForIdle();
  assert.deepEqual(order, ['already durable at ack', 'dispatch']);
  console.log('PASS: Slack IM persisted before dispatch without HTTP proof');
} finally {
  await ingress.stop();
  closeOpenClawStateDatabaseForTest();
  rmSync(stateDir, { recursive: true, force: true });
}
