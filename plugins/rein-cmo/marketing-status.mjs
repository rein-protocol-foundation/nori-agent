import { videoPlanning } from './video-planning.mjs';
import { viewDraft } from './editorial.mjs';
import { monday, requireValue, transaction, withStore } from './state.mjs';
import { weeklyStatus } from './weekly-status.mjs';

// Classify only the current Slack message. A quoted earlier post, a request
// to write something or an approval must stay with its own handler.
function passiveText(input) {
  if (typeof input !== 'string' || input.length > 400) return;
  const text = input.normalize('NFKC').toLowerCase().trim().replace(/^<@u[a-z0-9]+(?:\|[^>]+)?>\s*/, '');
  // Preserve the entire turn for the normal command handler even if another
  // clause asks a valid status question. Never acknowledge a stop by lookup.
  const control = /停|取消|撤销|撤回|终止|中止|中断|阻止|关闭|禁用|推迟|延后|暂缓|不要|别再|不准|恢复|继续|重启|启动|开启|启用|作废|驳回/;
  const operation = /\b(?:stop|cancel|abort|halt|hold|suspend|disable|enable|resume|unpause|restart|start|withdraw|revoke|block|delay|postpone|skip|discard|delete|remove|update the|publish|send|retry|rewrite|change)\b/;
  if (control.test(text.replace(/\s/g, '')) || operation.test(text.replace(/^did (?:you|we|nori) send\b/, 'sent'))) return;
  const action = /视频|提醒|委派|转交|审批通过|拒绝发送|批准发送|别发|先不发|加上|加入|补充|删掉|删除|改成|改为|重发|补发|退订|改写|重写|修改|更新一下|帮我发|请发|起草|写一|做一|创建|生成|设计|制定|安排|帮我写|请写|你写|改一下|改稿|润色/;
  const command = /\b(?:video|remind|delegate|draft a|write|create|revise|edit|approve|reject|resend the|schedule|pause)\b/;
  if (videoPlanning(text) || action.test(text) || command.test(text) || /[<>\x60“”「」]|https?:|文案|怎么写|为什么|收件人|打开率|点击率/.test(text)) return;
  return text;
}

const newsletter = /weekly[\s_-]*(?:updates?|e-?mails?|newsletter)\b|rein weekly\b|周报|周邮件|每周更新|每周通讯|周更邮件|\bnewsletter\b/i;
const social = /(?:^|[^a-z0-9])(?:x|twitter|tweets?|posts?)\b|推文|推特|发帖|帖子|社媒|运营复盘/i;
const email = /邮件|邮箱|订阅|通讯|\b(?:e-?mail|newsletter|subscribers?)\b/i;
const socialPost = /\b(?:tweets?|posts?|on (?:x|twitter))\b|推文|发帖|帖子|社媒|发到\s*(?:X\b|推特)/i;
const unsupportedDate = /上上周|上个月|下周|\d+月|\d{4}年|\b\d{4}\b|\d{1,4}[./-]\d{1,2}|#\d+|next week|last month|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may(?!\s+(?:i|we|you)\b)|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const question = /[?呢么没]|回执|送达率|几封|何时|什么时候|吗|了没|没有|是否|哪几|什么|多少|如何|怎样|怎么样|怎么了|状态|情况|进展|进度|记录|历史|查一下|查看|列出|看看|待审|发了没|发过|发出去|送达|哪条|哪些|发没发|发完|发出|发了吗|\b(?:is|when|receipts?|status|which|what|show|list|how|did|sent|history|pending|any|has|have|was|were)\b/;
const delivery = /发(?:出|送|过|了|完|到|给|没|放|信|吗)|有没有发|是否发|没发|群发|寄出|送达|收到|投递|状态|回执|记录|进度|历史|哪几|往期|退信|情况|受理|\b(?:sen[dt]|sending|go out|went out|gone out|deliver(?:ed|y)?|mailed|receipts?|status|bounce|history|records)\b/i;

export function weeklyQuestion(input) {
  const text = passiveText(input);
  if (!text || !newsletter.test(text) || !delivery.test(text) || !question.test(text) ||
      /^(?:[!/]|>)|\n|翻译|能否发|可以发|内容是什么|怎么发|如何发|\btranslate\b/.test(text)) return;
  const platform = /\b(?:discord|slack|lark|wechat)\b|微信|飞书|社区帖|社区群/i;
  const communityTarget = /(?:\b(?:on|to|via)\s+|发到\s*|发至\s*|发布到\s*)(?:discord|slack|lark|wechat|微信|飞书)|社区帖|社区群/i;
  if (platform.test(text) && (!email.test(text) || communityTarget.test(text) || socialPost.test(text))) {
    return { community: true, zh: /\p{Script=Han}/u.test(text) };
  }
  if (socialPost.test(text) || (social.test(text) && !email.test(text))) return { social: true };
  return { current: /这周|本周|这星期|this week/i.test(text), zh: /\p{Script=Han}/u.test(text), previous: /上周|上星期|last week/i.test(text),
    historical: unsupportedDate.test(text) };
}

export function statusTopics(input, query = weeklyQuestion(input)) {
  const text = passiveText(input);
  if (!text || query?.social || query?.community) return [];
  if (!question.test(text)) return [];
  const topics = [];
  const mail = newsletter.test(text);
  if (query) {
    topics.push(!query.previous && /记录|历史|往期|之前|历次|history|past|previous|records/.test(text) ? 'history' : 'email');
  }
  if (/(?:marketing|营销|推广|市场)\s*(?:plan(?:ning|s)?\b|计划|规划|策略|方案|策划)|(?:本周|这周)(?:的)?\s*planning\b/.test(text) &&
      !/下周|上周|next week|last week/.test(text)) topics.push('planning');
  if ((!mail || /投稿|推文|帖子|\b(?:submissions?|posts?)\b/.test(text)) && /(?:投稿|稿子|稿件|草稿|推文|帖子|贴子|待审稿|\b(?:drafts?|submissions?|posts?)\b)/.test(text) &&
      /审[核阅批]|待审|要我看|过目|review|pending|approval/.test(text) && !/具体|第.{1,4}篇|#\d/.test(text)) topics.push('reviews');
  return topics;
}

function planning(db, at) {
  const week = monday(at);
  const saved = db.prepare("SELECT 1 FROM sqlite_master WHERE name='marketing_plans'").get() &&
    db.prepare("SELECT experiment,successMeasure FROM marketing_plans JOIN runs USING(runId) WHERE week=? AND outcome='success' ORDER BY finishedAt DESC LIMIT 1").get(week);
  // Before dedicated plan snapshots, Friday's review shared the Monday row.
  // Only attribute a legacy row to a completed planning run that wrote it.
  const legacy = !saved && db.prepare("SELECT report FROM weekly w WHERE week=? AND EXISTS (SELECT 1 FROM runs r WHERE r.job='planning' AND r.actor=w.actor AND r.outcome='success' AND w.updatedAt BETWEEN r.startedAt AND r.finishedAt)").get(week);
  const plan = saved || (legacy && JSON.parse(legacy.report));
  if (!plan) return '没有查到本周已完成的营销策划记录。';
  return ['本周营销计划（' + week + ' 起，洛杉矶时间）', plan.experiment, '衡量目标', plan.successMeasure,
    '以上是提案，日期和预算仍需确认。'].join('\n').replaceAll('工作坊', '复盘会');
}

function reviews(db, at) {
  // Keep numbers consistent with the supervisor's "show #N" lookup.
  const rows = db.prepare('SELECT id FROM drafts ORDER BY updatedAt DESC, rowid DESC LIMIT 100').all();
  const pending = [];
  const passed = [];
  for (const [i, { id }] of rows.entries()) {
    const d = viewDraft(db, id, at);
    if (!['editorial_review', 'sensitive_review'].includes(d.status) || d.aiReview?.verdict === 'REJECT') continue;
    const label = '• #' + (i + 1) + ' ';
    if (d.status === 'sensitive_review') {
      pending.push(label + '敏感稿件，需要人工复核。');
      continue;
    }
    const topic = (d.title || d.body || '稿件').replace(/https?:\/\/\S+|<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const line = label + topic.slice(0, 100) + (topic.length > 100 ? '…' : '');
    if (d.aiReview?.verdict !== 'PASS') pending.push(line);
    else passed.push(line + (d.manualCard === 'sent' ? '（已发审核卡，待决定是否发布）' : '（尚未确认发出审核卡）'));
  }
  const group = (label, items, limit) => [label + ' ' + items.length + ' 篇', ...items.slice(0, limit),
    ...(items.length > limit ? ['另有 ' + (items.length - limit) + ' 篇未展开。'] : [])].join('\n');
  const lines = [group('X 投稿中还需要审核的有', pending, 5)];
  if (passed.length) lines.push(group('另有已通过初审的稿件', passed, Math.max(0, 5 - pending.length)));
  if (rows.length === 100) lines.push('范围为最近更新的 100 篇。');
  if (passed.length || pending.length) lines.push('回复「查看第 N 篇」可看正文。');
  return lines.join('\n');
}

export function marketingStatus(path, topics, at, query, thread) {
  return withStore(path, true, db => {
    requireValue(db, 'status_unavailable');
    return transaction(db, false, () => topics.map(topic => {
      if (topic === 'reviews') return reviews(db, at);
      if (topic === 'planning') return planning(db, at);
      requireValue(['email', 'history'].includes(topic), 'unknown_topic');
      return weeklyStatus(db, at, topic === 'history', query, thread);
    }).join('\n\n').replace(/[<>@]/g, c => ({ '<': '＜', '>': '＞', '@': '＠' })[c]));
  });
}
