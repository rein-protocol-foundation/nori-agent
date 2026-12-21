import { randomUUID } from 'node:crypto';
import { createBackendTransport } from '../../packages/foundation-backend/backend-transport.ts';

export function foundationAdmin(env) {
  const backend = createBackendTransport({ baseUrl: env.REIN_BACKEND_URL, callerId: env.REIN_AGENT_CALLER_ID,
    credential: env.REIN_AGENT_CREDENTIAL, timeoutMs: 5000 });
  return async ({ workspace, channel, approver }) => {
    const relay = await backend.relayIngress({ platform: 'slack', workspace_id: workspace, channel_id: channel,
      platform_user_id: approver, event_id: randomUUID(), event_ts: new Date().toISOString() });
    if (!relay.ok || relay.body?.ok !== true || !relay.body.assertion) return false;
    const identity = await backend.resolveIdentity({ kind: 'assertion', assertion: relay.body.assertion });
    const member = identity.body;
    return identity.ok && member?.ok === true && member.status === 'resolved' &&
      Boolean(member.contact_id) && member.is_administrator === true;
  };
}

export function slackReview({ token, workspace, channel, approver, isAdmin, fetchImpl = globalThis.fetch }) {
  if (!token || !/^T[A-Z0-9]+$/.test(workspace) || !/^[CG][A-Z0-9]+$/.test(channel) ||
      !/^[UW][A-Z0-9]+$/.test(approver)) throw Error('invalid_weekly_slack_config');
  const scope = { workspace, channel, approver };
  async function api(method, params = {}) {
    const post = method === 'chat.postMessage';
    const url = new URL('https://slack.com/api/' + method);
    if (!post) url.search = new URLSearchParams(params);
    const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=utf-8' },
      ...(post ? { method: 'POST', body: JSON.stringify(params) } : {}) });
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error('weekly_slack_unavailable');
    return data;
  }
  async function bot() {
    const auth = await api('auth.test');
    if (auth.team_id !== workspace || !auth.bot_id || !auth.user_id) throw Error('weekly_wrong_workspace');
    return auth.user_id;
  }
  async function checkChannel() {
    const info = await api('conversations.info', { channel });
    if (info.channel?.id !== channel || !info.channel.is_private || !info.channel.is_member || info.channel.is_archived ||
        info.channel.is_ext_shared) throw Error('weekly_private_channel_required');
    let cursor;
    do {
      const page = await api('conversations.members', { channel, limit: '200', ...(cursor ? { cursor } : {}) });
      if (page.members?.includes(approver)) return;
      cursor = page.response_metadata?.next_cursor;
    } while (cursor);
    throw Error('weekly_approver_not_member');
  }
  return {
    scope,
    async post(lines) {
      await bot();
      await checkChannel();
      const blocks = lines.map(text => ({ type: 'section', text: { type: 'plain_text', emoji: false, text } }));
      const card = await api('chat.postMessage', { channel, blocks, text: 'CMO Nori · Weekly updates · 待管理员审核',
        unfurl_links: false, unfurl_media: false });
      if (card.channel !== channel || !/^\d+\.\d+$/.test(card.ts)) throw Error('weekly_slack_card_missing');
      return card.ts;
    },
    async report(ts, { accepted, skipped }) {
      await api('chat.postMessage', { channel, thread_ts: ts,
        text: 'Resend 已受理 ' + accepted + ' 封，跳过 ' + skipped + ' 封。尚未核实实际送达。' });
    },
    async decision(ts, lines) {
      const user = await bot();
      await checkChannel();
      const data = await api('conversations.history', { channel, oldest: ts, latest: ts, inclusive: 'true', limit: '1' });
      const msg = data.messages?.[0];
      if (msg?.ts !== ts || msg.user !== user || msg.edited ||
          msg.blocks?.length !== lines.length || !lines.every((line, i) => {
            const b = msg.blocks[i];
            return b.type === 'section' && b.text?.type === 'plain_text' && b.text.text === line;
          })) throw Error('weekly_slack_card_changed');
      const reacted = name => msg.reactions?.some(r => r.name === name && Array.isArray(r.users) && r.users.includes(approver));
      if (reacted('x')) return 'rejected';
      if (!reacted('white_check_mark')) return 'pending';
      if (!await isAdmin(scope)) throw Error('weekly_admin_required');
      return 'approved';
    },
  };
}
