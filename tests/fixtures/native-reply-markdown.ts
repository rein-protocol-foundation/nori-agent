// Exercise the pinned delivery hook and provider renderers using only synthetic input.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import net from 'node:net';
import plugin from '../../plugins/rein-reply-presentation/index.mjs';
import { applyMessageSendingHook } from '../../vendor/openclaw/src/infra/outbound/deliver-hooks.js';
import { summarizeOutboundPayloadForTransport } from '../../vendor/openclaw/src/infra/outbound/payloads.js';
import { normalizeSlackOutboundText } from '../../vendor/openclaw/extensions/slack/src/format.js';
import { renderDiscordMarkdown } from '../../vendor/openclaw/extensions/discord/src/markdown.js';
import { createConfiguredFeishuClient } from '../../vendor/openclaw/extensions/feishu/src/configured-client.js';
import { sendStructuredCardFeishu } from '../../vendor/openclaw/extensions/feishu/src/send.js';

const cfg = { channels: { slack: {}, discord: {}, feishu: {
  appId: 'fixture', appSecret: 'fixture', domain: 'lark', renderMode: 'card',
} } };
let runMessageSending;
plugin.register({ config: cfg, on(name, handler) {
  assert.equal(name, 'message_sending');
  runMessageSending = handler;
} });
const input = '#### 报告\\n\\n- [x] **已完成**：[来源][s]\n\n[s]: https://example.org/guide';
async function project(channel) {
  const payload = { text: input, mediaUrl: 'https://example.org/fixture.png', replyToId: 'fixture-parent' };
  const result = await applyMessageSendingHook({
    enabled: true, hookRunner: { runMessageSending }, payload,
    payloadSummary: summarizeOutboundPayloadForTransport(payload), channel, to: 'fixture',
  });
  assert.equal(result.changed, true);
  assert.equal(result.payload.mediaUrl, payload.mediaUrl);
  assert.equal(result.payload.replyToId, payload.replyToId);
  return result.payload.text;
}

const slack = normalizeSlackOutboundText(await project('slack'), { tableMode: 'bullets' });
assert.match(slack, /\*已完成\*/u);
assert.doesNotMatch(slack, /\*\*|\\n|\[s\]/u);
assert.match(slack, /<https:\/\/example.org\/guide\|来源>/u);

const discord = renderDiscordMarkdown(await project('discord'), 'bullets');
assert.match(discord, /^### 报告\n\n- ☑ \*\*已完成\*\*/u);
assert.match(discord, /\[来源\]\(https:\/\/example.org\/guide\)/u);

mock.method(net.Socket.prototype, 'connect', () => { throw Error('fixture forbids network'); });
const client = createConfiguredFeishuClient({ cfg });
let calls = 0;
mock.method(client.im.message, 'reply', async request => {
  calls++;
  assert.equal(request.path.message_id, 'om_parent');
  assert.equal(request.data.msg_type, 'interactive');
  const card = JSON.parse(request.data.content);
  assert.equal(card.schema, '2.0');
  assert.equal(card.body.elements[0].tag, 'markdown');
  assert.match(card.body.elements[0].content, /^\*\*报告\*\*\n\n- ☑ \*\*已完成\*\*/u);
  return { code: 0, data: { message_id: 'om_fixture' } };
});
const receipt = await sendStructuredCardFeishu({ cfg, to: 'chat:oc_fixture', replyToMessageId: 'om_parent',
  replyInThread: true, text: await project('feishu') });
assert.equal(receipt.messageId, 'om_fixture');
assert.equal(calls, 1);
mock.restoreAll();

