import { requireValue } from '../../plugins/rein-cmo/state.mjs';

const discordApi = 'https://discord.com/api/v10';
const larkApi = 'https://open.larksuite.com/open-apis';

export function communityPublisher(env, slack, fetchImpl = globalThis.fetch) {
  const { NORI_WEEKLY_DISCORD_GUILD: guild, NORI_WEEKLY_DISCORD_CHANNEL: discord,
    NORI_WEEKLY_DISCORD_TOKEN: token, NORI_WEEKLY_SLACK_COMMUNITY: channel,
    NORI_WEEKLY_LARK_CHAT: lark, NORI_WEEKLY_LARK_APP_ID: app, NORI_WEEKLY_LARK_APP_SECRET: secret } = env;
  if (![guild, discord, token, channel, lark, app, secret].some(Boolean)) return;
  requireValue([guild, discord].every(id => /^\d{17,20}$/.test(id)) && token?.trim() &&
    /^C[A-Z0-9]+$/.test(channel) && channel !== slack.scope.channel &&
    /^oc_[\da-zA-Z_-]+$/.test(lark) && /^cli_[\da-zA-Z_-]+$/.test(app) && secret?.trim(),
    'weekly_invalid_community_config');

  async function request(url, auth, body) {
    const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: auth }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    requireValue(response.ok, 'weekly_community_unconfirmed');
    return response.json();
  }
  return {
    targets: { Discord: guild + '/' + discord, Slack: slack.scope.workspace + '/' + channel, Lark: app + '/' + lark },
    async Discord(title, text) {
      const url = discordApi + '/channels/' + discord;
      const auth = 'Bot ' + token;
      const info = await request(url, auth);
      requireValue(info.id === discord && info.guild_id === guild && [0, 5].includes(info.type), 'weekly_wrong_channel');
      const message = await request(url + '/messages', auth, {
        content: '**' + title + '**\n' + text, allowed_mentions: { parse: [] },
      });
      requireValue(message.channel_id === discord && /^\d{17,20}$/.test(message.id), 'weekly_community_unconfirmed');
      return message.id;
    },
    Slack: (title, text) => slack.community(channel, title, text),
    async Lark(title, text) {
      const login = await request(larkApi + '/auth/v3/tenant_access_token/internal', null,
        { app_id: app, app_secret: secret });
      requireValue(login.code === 0 && login.tenant_access_token, 'weekly_lark_unavailable');
      const result = await request(larkApi + '/im/v1/messages?receive_id_type=chat_id',
        'Bearer ' + login.tenant_access_token, {
          receive_id: lark, msg_type: 'post',
          content: JSON.stringify({ en_us: { title, content: [[{ tag: 'text', text }]] } }),
        });
      requireValue(result.code === 0 && result.data?.chat_id === lark && /^om_[\w-]+$/.test(result.data.message_id),
        'weekly_community_unconfirmed');
      return result.data.message_id;
    },
  };
}

export function publicationPlan(publisher, record) {
  if (!publisher) return;
  const title = 'Rein Weekly · ' + record.week;
  const { english, wechat } = record.community ?? {};
  const posts = Object.entries(publisher.targets).map(([platform, target]) => ({
    platform, target, title, text: english,
  }));
  return { posts, wechat: english ? wechat : undefined };
}

export function reviewPosts(plan) {
  if (!plan) return [];
  if (!plan.wechat) return ['缺少社区稿，暂不能发送。请让 Nori 在本线程补齐三端共用英文稿、微信中文稿和完整邮件。'];
  return ['审批通过后同时授权邮件和以下三个频道。微信由管理员手动转发。',
    plan.posts.map(p => p.platform + ' · ' + p.target).join('\n'),
    '三端共用英文稿 · Discord 加粗标题、Slack 标题区块、Lark 富文本\n' + plan.posts[0].title + '\n' + plan.posts[0].text,
    'WeChat · 手动转发\n' + plan.wechat];
}

// The host has already claimed the entire edition. Record each attempt before
// network I/O. A missing receipt requires reconciliation, never an automatic retry.
export async function publishCommunity(publisher, plan, store, digest, validate, results) {
  for (const { platform, target, title, text } of plan.posts) {
    store(true, db => {
      validate(db);
      db.exec(`CREATE TABLE IF NOT EXISTS weekly_community_deliveries (
        digest TEXT NOT NULL, platform TEXT NOT NULL, target TEXT NOT NULL, receipt TEXT,
        PRIMARY KEY(digest, platform)
      ) STRICT`);
      db.prepare('INSERT INTO weekly_community_deliveries VALUES (?,?,?,NULL)').run(digest, platform, target);
    });
    results[platform] = '待核对';
    let receipt;
    try { receipt = await publisher[platform](title, text); }
    catch { continue; }
    store(true, db => db.prepare('UPDATE weekly_community_deliveries SET receipt=? WHERE digest=? AND platform=?')
      .run(receipt, digest, platform));
    results[platform] = '已发布';
  }
}
