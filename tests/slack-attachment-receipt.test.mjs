import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { acceptsControl, receipt } from './fixtures/slack-attachment-receipt.mjs';

const scope = { enabled: true, private: true, fresh: true, start: 100, end: 60100,
  account: 'default', room: 'CFIXTURE1', owner: 'UOWNER01', thread: '1000.000001', card: '1000.000002' };
const click = { channel: 'slack', accountId: scope.account, conversationId: scope.room,
  senderId: scope.owner, threadId: scope.thread, auth: { isAuthorizedSender: true },
  interaction: { kind: 'button', messageTs: scope.card, threadTs: scope.thread } };

test('a receipt request requires the authorized reply card and both thread fields', () => {
  assert.equal(acceptsControl(scope, click, 100), true);
  for (const patch of [{ enabled: false }, { fresh: false }, { private: false }, { end: 60101 }])
    assert.equal(acceptsControl({ ...scope, ...patch }, click, 100), false);
  for (const now of [99, 60100]) assert.equal(acceptsControl(scope, click, now), false);
  for (const patch of [{ threadId: undefined }, { threadId: '1000.000003' }, { accountId: 'other' },
    { senderId: 'UOTHER01' }, { auth: {} }, { conversationId: 'COTHER01' },
    { interaction: { ...click.interaction, threadTs: undefined } },
    { interaction: { ...click.interaction, messageTs: '1000.000003' } }])
    assert.equal(acceptsControl(scope, { ...click, ...patch }, 100), false);
});

test('attachment screening never reads unmatched paths or echoes file contents', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'receipt-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'sample.txt');
  const sample = Buffer.from('Synthetic attachment');
  const input = { ...scope, file, sample, source: '1000.000005', plugin: 'fixture', bindingId: 'expected' };
  // These objects exercise only the local predicate. Native approval is tested separately.
  const owner = { pluginId: input.plugin, bindingId: input.bindingId, channel: 'slack',
    accountId: scope.account, conversationId: scope.thread, parentConversationId: scope.room };
  const media = { path: file, messageId: input.source, contentType: 'text/plain' };
  const event = { channel: 'slack', accountId: scope.account, senderId: scope.owner, threadId: scope.thread, messageId: input.source, media: [media] };
  const silent = { handled: true };
  for (const change of [{ messageId: undefined }, { messageId: scope.thread }, { path: '/missing' },
    { url: 'https://example.invalid/' }, { url: file + '.other' }, { contentType: 'text/html' }])
    assert.deepEqual(await receipt(input, owner, { ...event, media: [{ ...media, ...change }] }, 101), silent);
  for (const change of [{ mediaStagingPending: true }, { media: [media, media] }, { senderId: 'UOTHER01' }])
    assert.deepEqual(await receipt(input, owner, { ...event, ...change }, 101), silent);
  assert.deepEqual(await receipt(input, owner, event, scope.end), silent);
  assert.deepEqual(await receipt(input, { ...owner, bindingId: 'other' }, event, 101), silent);
  for (const data of [Buffer.alloc(257), Buffer.from('Different')]) {
    await writeFile(file, data);
    assert.deepEqual(await receipt(input, owner, event, 101), silent);
  }
  await writeFile(file, sample);
  for (const fact of [media, { ...media, url: file }]) {
    assert.deepEqual(await receipt(input, owner, { ...event, media: [fact] }, 101),
      { handled: true, reply: { text: 'Received the test attachment.' } });
  }
});
