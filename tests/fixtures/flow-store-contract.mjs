import assert from 'node:assert/strict';
import { FLOW_CONTROLLER } from '../../plugins/rein-acp/flow-store.mjs';

export const ownerA = 'agent:main:slack:channel:cfixture1', ownerB = 'agent:main:slack:channel:cother001';
export const origin = { channel: 'slack', accountId: 'default', to: 'channel:CFIXTURE1', threadId: '1.001' };

// Contract every FlowStore backend must meet. PR-2's sqlite backend runs the same checks.
export async function flowStoreContract(store) {
  const stateJson = { version: 1, goal: 'Compare tools', phase: 'ready' };
  const created = await store.create({ sessionKey: ownerA, deliveryContext: origin }, { goal: 'Compare tools', stateJson });
  assert.equal(created.status, 'waiting'); assert.equal(created.controllerId, FLOW_CONTROLLER);
  assert.equal(created.ownerKey, ownerA); assert.equal(created.revision, 1); assert.deepEqual(created.stateJson, stateJson);
  assert.equal(created.syncMode, 'managed'); assert.deepEqual(created.requesterOrigin, origin);
  // Owner isolation: another owner neither lists nor reads the Flow.
  assert.deepEqual((await store.list(ownerA)).map(flow => flow.flowId), [created.flowId]);
  assert.deepEqual(await store.list(ownerB), []);
  assert.equal(await store.get(ownerB, created.flowId), undefined);
  const other = await store.apply(ownerB, created.flowId, 1, { status: 'failed', stateJson: { ...stateJson, phase: 'foreign' } });
  assert.equal(other.applied, false); assert.equal(other.code, 'not_found');
  assert.deepEqual(await store.get(ownerA, created.flowId), created, 'a foreign write changes nothing');
  // Compare-and-set.
  const waiting = await store.apply(ownerA, created.flowId, 1, { status: 'waiting', stateJson: { ...stateJson, phase: 'prepared' }, currentStep: 'prepared', waitJson: { reason: 'prepared' } });
  assert.equal(waiting.applied, true); assert.equal(waiting.flow.revision, 2); assert.equal(waiting.flow.currentStep, 'prepared');
  const stale = await store.apply(ownerA, created.flowId, 1, { status: 'succeeded', stateJson });
  assert.equal(stale.applied, false); assert.equal(stale.code, 'revision_conflict');
  assert.equal((await store.get(ownerA, created.flowId)).stateJson.phase, 'prepared');
  const done = await store.apply(ownerA, created.flowId, 2, { status: 'succeeded', stateJson: { ...stateJson, phase: 'complete' }, endedAt: 1234 });
  assert.equal(done.applied, true); assert.equal(done.flow.status, 'succeeded'); assert.equal(done.flow.revision, 3);
  assert.equal(done.flow.endedAt, 1234); assert.equal(done.flow.waitJson, undefined);
  // Same-status writes on a terminal Flow (lifecycle receipts) keep the supplied endedAt.
  const receipt = await store.apply(ownerA, created.flowId, 3, { status: 'succeeded', stateJson: { ...stateJson, phase: 'complete', receipt: 1 }, endedAt: done.flow.endedAt });
  assert.equal(receipt.applied, true); assert.equal(receipt.flow.endedAt, 1234); assert.equal(receipt.flow.stateJson.receipt, 1);
  await assert.rejects(store.apply(ownerA, created.flowId, 4, { status: 'lost', stateJson }), /status_unsupported/);
  return created;
}
