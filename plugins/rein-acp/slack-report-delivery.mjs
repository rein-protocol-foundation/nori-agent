import { createCredentialSafety } from '@rein-protocol/slack-trust/credential-safety';
import { slackFileTransport, definiteSlackRefusal } from './artifact-handoff.mjs';
import { normalizeReplyMarkdown } from '@rein-protocol/reply-presentation/markdown';
import { convertMarkdownTables, findCodeRegions, isInsideCode, stripMarkdown } from 'openclaw/plugin-sdk/text-chunking';

// A managed Flow owns one reviewed text report. Slack's client_msg_id is an
// identity hint. Only a provider receipt or an authenticated history match settles it.
const rejectedThread = new Set(['thread_not_found', 'cannot_reply_to_message', 'thread_locked', 'thread_not_replyable']);
const timestamp = value => typeof value === 'string' && /^\d+\.\d+$/.test(value);
// Failures raised before any request bytes reach Slack. A retry cannot duplicate.
const unsentCodes = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
const unsent = reason => Object.assign(Error(reason), { unsent: true });
const slackMarkdownLimit = 12_000;

function slackReportContent(text) {
  const normalized = convertMarkdownTables(normalizeReplyMarkdown(text, 'slack'), 'bullets');
  let codeRegions;
  // Leave code literal and neutralize Slack control tokens in prose.
  const markdown = normalized.replace(/<(?=[@!#][\w-]+[>^|])/gu, (angle, offset) =>
    isInsideCode(offset, codeRegions ??= findCodeRegions(normalized)) ? angle : '&lt;');
  if (markdown.length <= slackMarkdownLimit) return { markdown_text: markdown };
  // Keep the same post and receipt path for reports that exceed Slack's
  // Markdown limit after formatting or were stored before this limit.
  const plain = stripMarkdown(normalized) || normalized;
  return {
    text: plain.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    mrkdwn: false,
  };
}

export function createSlackReportTransport(channel, fetchImpl = globalThis.fetch, warn) {
  const safety = createCredentialSafety({ warn });
  async function api(method, fields) {
    const token = process.env[channel.botTokenEnvVar];
    if (!token) throw unsent('slack_credentials_unavailable');
    const posting = method === 'chat.postMessage';
    let response;
    try {
      response = await fetchImpl('https://slack.com/api/' + method, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + token, 'content-type': posting ? 'application/json' : 'application/x-www-form-urlencoded' },
        body: posting ? JSON.stringify(fields) : new URLSearchParams(fields),
      });
    } catch (error) {
      if (unsentCodes.has(error?.cause?.code ?? error?.code)) throw unsent('slack_unreachable');
      throw error;
    }
    if (response.status === 429) return { ok: false, error: 'ratelimited',
      retryAfter: Math.max(1, Number(response.headers.get('retry-after')) || 60) };
    if (response.status >= 400 && response.status < 500) return { ok: false, error: 'slack_http_' + response.status };
    if (!response.ok) throw Error('slack_http_' + response.status);
    return response.json();
  }
  return {
    ...slackFileTransport(api, fetchImpl, channel.workspaceId, safety),
    // Returns { ts } on a receipt, { threadRejected }, { retryAfter } when nothing was
    // sent, or { rejected } for a definite refusal. Throws only when Slack may have
    // accepted the message, so the caller must reconcile from history.
    async post({ channelId, thread, text, id }) {
      if (safety.detected(text, 'outbound')) return { rejected: 'credential_withheld' };
      let data;
      try {
        data = await api('chat.postMessage', { channel: channelId, ...(thread ? { thread_ts: thread } : {}),
          ...slackReportContent(text), client_msg_id: id,
          metadata: { event_type: 'nori_task_report', event_payload: { report_id: id } },
          parse: 'none', link_names: false, unfurl_links: false, unfurl_media: false });
      } catch (error) {
        if (error.unsent) return { retryAfter: 60 };
        throw error;
      }
      if (data.ok === false && data.error === 'ratelimited') return { retryAfter: data.retryAfter || 60 };
      if (data.ok === true && data.channel === channelId && timestamp(data.ts) &&
          (!data.message?.thread_ts || data.message.thread_ts === (thread || data.ts))) return { ts: data.ts };
      if (data.ok === false && thread && rejectedThread.has(data.error)) return { threadRejected: true };
      if (definiteSlackRefusal(data)) return { rejected: data.error };
      throw Error('slack_receipt_unconfirmed');
    },
    async lookup({ channelId, thread, id, fileId, createdAt }) {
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
          (fileId ? m.files?.some(file => file.id === fileId) : m.client_msg_id === id || (m.metadata?.event_type === 'nori_task_report' && m.metadata.event_payload?.report_id === id)));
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
