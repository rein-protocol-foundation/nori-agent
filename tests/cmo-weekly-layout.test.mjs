import assert from 'node:assert/strict';
import test from 'node:test';
import { weeklyHtml } from '../scripts/lib/weekly-layout.mjs';
import { slackReview } from '../scripts/lib/weekly-slack.mjs';

test('Rein weekly narrative keeps the exact copy, private notes out and one personalized link slot', () => {
  const html = weeklyHtml({ week: '2026-12-14', body: "We're here & ready. $& <em>hello</em>",
    items: [{ title: 'private', excerpt: 'confidential' }], gaps: 'not for delivery' });
  assert.ok(html.includes('We&#039;re here &amp; ready. $&amp; &lt;em&gt;hello&lt;/em&gt;'));
  assert.match(html, /Hi everyone,/);
  assert.match(html, /Warmly,<br>CMO Nori/);
  assert.doesNotMatch(html, /private|confidential|not for delivery|{{week}}|{{content}}|Source ·/);
  assert.equal(html.match(/href="{{unsubscribe}}"/g)?.length, 1);
});

test('Slack may encode the sender brackets, but cannot substitute another sender', async () => {
  const line = 'Nori <nori@rein-protocol.org>';
  let text = 'Nori &lt;nori@rein-protocol.org&gt;';
  const slack = slackReview({ workspace: 'TTEAM', approver: 'UOWNER', channel: 'CTEAM', token: 'fake',
    fetchImpl: async url => {
      const data = {
        'auth.test': { team_id: 'TTEAM', bot_id: 'BBOT', user_id: 'UBOT' },
        'conversations.info': { channel: { id: 'CTEAM', is_private: true, is_member: true } },
        'conversations.members': { members: ['UOWNER'] },
        'conversations.history': { messages: [{ ts: '123.456', user: 'UBOT',
          blocks: [{ type: 'section', text: { type: 'plain_text', text } }],
          reactions: [{ name: 'white_check_mark', users: ['UOWNER'] }] }] },
      }[url.pathname.split('/').pop()];
      return Response.json({ ok: true, ...data });
    } });
  assert.equal(await slack.decision('123.456', [line]), 'approved');
  text = 'Nori &lt;unexpected@example.org&gt;';
  await assert.rejects(slack.decision('123.456', [line]), /card_changed/);
});
