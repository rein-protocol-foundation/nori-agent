// A managed Flow owns one reviewed text report. Slack's client_msg_id is an
// identity hint. Only a provider receipt or an authenticated history match settles it.
const rejectedThread = new Set(['thread_not_found', 'cannot_reply_to_message', 'thread_locked', 'thread_not_replyable']);
const timestamp = value => typeof value === 'string' && /^\d+\.\d+$/.test(value);
export function createSlackReportTransport(channel, fetchImpl = globalThis.fetch) {
  async function api(method, fields) {
    const token = process.env[channel.botTokenEnvVar];
    if (!token) throw Error('slack_credentials_unavailable');
    const posting = method === 'chat.postMessage';
    const response = await fetchImpl('https://slack.com/api/' + method, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { authorization: 'Bearer ' + token, 'content-type': posting ? 'application/json' : 'application/x-www-form-urlencoded' },
      body: posting ? JSON.stringify(fields) : new URLSearchParams(fields),
    });
    if (response.status === 429) return { ok: false, error: 'ratelimited',
      retryAfter: Math.max(1, Number(response.headers.get('retry-after')) || 60) };
    if (!response.ok) throw Error('slack_http_' + response.status);
    return response.json();
  }
  return {
    async post({ channelId, thread, text, id }) {
      const data = await api('chat.postMessage', { channel: channelId, ...(thread ? { thread_ts: thread } : {}),
        text, client_msg_id: id, metadata: { event_type: 'nori_task_report', event_payload: { report_id: id } },
        unfurl_links: false, unfurl_media: false });
      if (data.ok === false && data.error === 'ratelimited') return { retryAfter: data.retryAfter || 60 };
      if (data.ok === true && data.channel === channelId && timestamp(data.ts) &&
          (!data.message?.thread_ts || data.message.thread_ts === (thread || data.ts))) return { ts: data.ts };
      if (data.ok === false && thread && rejectedThread.has(data.error)) return { threadRejected: true };
      if (data.ok === false && ['channel_not_found', 'not_in_channel', 'is_archived', 'missing_scope', 'invalid_auth'].includes(data.error))
        return { rejected: data.error };
      throw Error('slack_receipt_unconfirmed');
    },
    async lookup({ channelId, thread, id, createdAt }) {
      const auth = await api('auth.test', {});
      if (!auth.ok || auth.team_id !== channel.workspaceId || !auth.user_id) throw Error('slack_identity_unconfirmed');
      let cursor;
      const seen = new Set();
      do {
        const page = await api(thread ? 'conversations.replies' : 'conversations.history', {
          channel: channelId, ...(thread ? { ts: thread } : {}), oldest: String(Math.floor(createdAt / 1000) - 60),
          include_all_metadata: true, limit: 100, ...(cursor ? { cursor } : {}),
        });
        if (thread && page.ok === false && page.error === 'thread_not_found') return { threadRejected: true };
        if (!page.ok || !Array.isArray(page.messages)) throw Error('slack_history_unconfirmed');
        const match = page.messages.find(m => timestamp(m.ts) && (m.user === auth.user_id || (auth.bot_id && m.bot_id === auth.bot_id)) &&
          (thread ? m.thread_ts === thread : !m.thread_ts || m.thread_ts === m.ts) &&
          (m.client_msg_id === id || (m.metadata?.event_type === 'nori_task_report' && m.metadata.event_payload?.report_id === id)));
        if (match) return { ts: match.ts };
        const next = page.response_metadata?.next_cursor;
        if ((page.has_more && !next) || (next && seen.has(next))) throw Error('slack_history_incomplete');
        seen.add(next);
        cursor = next;
      } while (cursor);
      return {};
    },
  };
}
