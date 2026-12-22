import { readProposal } from './weekly-revisions.mjs';

// conversations.history may serialize Slack's three control characters as entities.
// Compare the whole expected block, never decode arbitrary HTML or trim changes.
const slackText = line => line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function slackReview({ token, workspace, channel, approver, fetchImpl = globalThis.fetch }) {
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
    if (auth.team_id !== workspace || !auth.bot_id || !auth.user_id || auth.user_id === approver) throw Error('weekly_wrong_workspace');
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
    async community(target, title, text) {
      await bot();
      const info = (await api('conversations.info', { channel: target })).channel;
      if (target === channel || info?.id !== target || !info.is_channel || !info.is_member ||
          info.is_private || info.is_archived || info.is_ext_shared) throw Error('weekly_wrong_channel');
      const result = await api('chat.postMessage', { channel: target, text: title + '\n' + text,
        mrkdwn: false, unfurl_links: false, unfurl_media: false, blocks: [
          { type: 'header', text: { type: 'plain_text', text: title } },
          { type: 'section', text: { type: 'plain_text', text, emoji: false } },
        ] });
      if (result.channel !== target || !/^\d+\.\d+$/.test(result.ts)) throw Error('weekly_community_unconfirmed');
      return result.ts;
    },
    async revision(roots, actions) {
      if (!roots.length) return;
      const user = await bot();
      await checkChannel();
      return readProposal((method, args) => api(method, { channel, ...args }), roots, user, approver, actions);
    },
    async post(lines) {
      await bot();
      await checkChannel();
      const blocks = lines.map(text => ({ type: 'section', text: { type: 'plain_text', emoji: false, text } }));
      // Native thread history uses text, not the Slack Block Kit rendering.
      // Keep the review topic and community copy; omit the evidence appendix.
      const context = [lines[0].split('\n')[0], '指定管理员请按卡片说明单独回复「审批通过」或「拒绝发送」。',
        ...lines.slice(-3, -1).filter(line => /^(?:三端共用英文稿 · |WeChat · 手动转发\n)/.test(line)),
        lines.at(-1)];
      const card = await api('chat.postMessage', { channel, blocks, mrkdwn: false,
        text: ['CMO Nori · Weekly updates · 待管理员审核', ...context].join('\n').slice(0, 3900),
        unfurl_links: false, unfurl_media: false });
      if (card.channel !== channel || !/^\d+\.\d+$/.test(card.ts)) throw Error('weekly_slack_card_missing');
      return card.ts;
    },
    async notice(ts, subject, count, posts = []) {
      await bot();
      await checkChannel();
      const result = await api('chat.postMessage', { channel, thread_ts: ts, mrkdwn: false,
        text: '《' + subject + '》最新修订稿已保存，本次收件人为 ' + count + ' 位仍订阅的社区成员。' +
          '旧版批准无效。' + (posts.length ? '\n' + posts.join('\n') : '') +
          '\n稿件齐全后，请在本线程单独回复「审批通过」发送最新完整稿，或回复「拒绝发送」。' });
      if (result.channel !== channel || result.message?.thread_ts !== ts || !/^\d+\.\d+$/.test(result.ts)) {
        throw Error('weekly_thread_unconfirmed');
      }
      return result.ts;
    },
    async hold(ts) {
      await api('chat.postMessage', { channel, thread_ts: ts,
        text: '收到管理员留言，旧卡已暂停。等 Nori 在这里贴出含主题、称呼和署名的完整英文邮件后，可直接在本线程回复「审批通过」。若只看到讨论，请让 Nori 在本线程贴出完整修订稿。' });
    },
    async started(ts, total) {
      await bot();
      await checkChannel();
      await api('chat.postMessage', { channel, thread_ts: ts,
        text: '已收到审批，开始处理本期 ' + total + ' 封周报。完成或中断后会在这里报告。' });
    },
    async report(ts, { accepted, skipped, interrupted, rejected, unconfirmed, remaining, community, wechat }) {
      await bot();
      await checkChannel();
      const counts = 'Resend 已受理 ' + accepted + ' 封，跳过 ' + skipped + ' 封。';
      const text = interrupted
        ? '周报发送中断。' + counts + '明确拒绝 ' + rejected + ' 封，回执待核对 ' + unconfirmed +
          ' 封，尚未尝试 ' + remaining + ' 封。已停止发送，不会自动重发。'
        : '周报发送处理完成。' + counts + '尚未核实实际送达。';
      const status = community ? '\n' + Object.entries(community).map(([name, state]) => name + ' ' + state).join(' · ') : '';
      const attempted = Object.values(community ?? {}).some(state => state !== '未尝试');
      const reminder = interrupted && !attempted ? '' : '\n<@' + approver + '> 请手动在微信发布本期周报。Nori 不会自动发送到微信。';
      const result = await api('chat.postMessage', { channel, thread_ts: ts, unfurl_links: false, unfurl_media: false,
        text: text + status + reminder + (reminder && wechat ? '\n\n' + slackText(wechat) : '') });
      if (result.channel !== channel || result.message?.thread_ts !== ts || !/^\d+\.\d+$/.test(result.ts)) {
        throw Error('weekly_thread_unconfirmed');
      }
    },
    async decision(ts, lines) {
      const user = await bot();
      await checkChannel();
      const data = await api('conversations.history', { channel, oldest: ts, latest: ts, inclusive: 'true', limit: '1' });
      const msg = data.messages?.[0];
      if (msg?.ts !== ts || msg.user !== user || msg.edited ||
          msg.blocks?.length !== lines.length || !lines.every((line, i) => {
            const b = msg.blocks[i];
            return b.type === 'section' && b.text?.type === 'plain_text' &&
              (b.text.text === line || b.text.text === slackText(line));
          })) throw Error('weekly_slack_card_changed');
      const reacted = name => msg.reactions?.some(r => r.name === name && Array.isArray(r.users) && r.users.includes(approver));
      if (reacted('x')) return 'rejected';
      if (!reacted('white_check_mark')) return 'pending';
      return 'approved';
    },
  };
}
