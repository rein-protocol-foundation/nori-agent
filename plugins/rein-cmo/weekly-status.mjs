import { transaction, withStore } from './state.mjs';
import { previousWeek } from './weekly-updates.mjs';

const newsletter = /weekly[\s-]*updates?\b|weekly[\s-]*(?:newsletter|email)\b|rein weekly\b|周报|周邮件|每周更新|每周通讯|周更邮件/iu;
const social = /(?:^|[^a-z0-9])(?:x|twitter|tweets?|posts?)\b|推文|推特|发帖|帖子|社媒|运营复盘/i;
const email = /邮件|邮箱|订阅|通讯|\b(?:e-?mail|newsletter|subscribers?)\b/i;
const socialPost = /\b(?:tweets?|posts?|on (?:x|twitter))\b|推文|发帖|帖子|社媒|发到\s*(?:X\b|推特)/i;
const unsupportedDate = /上上周|上个月|下周|\d+月|\d{4}年|\b\d{4}\b|\d{1,4}[./-]\d{1,2}|#\d+|next week|last month|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may(?!\s+(?:i|we|you)\b)|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const question = /[?？吗呢么没]|是否|进度|状态|回执|送达率|多少|几封|何时|什么时候|\b(?:did|has|have|was|were|is|when|how many|status|receipts?)\b/i;
const delivery = /发(?:出|过|送|完|了|没|给|到)|寄出|收到|投递|送达|退信|回执|群发|发放|发信|状态|\b(?:sen[dt]|sending|go out|went out|gone out|deliver(?:ed|y)?|mailed|receipts?|status)\b/i;

export function weeklyQuestion(input) {
  if (typeof input !== 'string') return;
  const text = input.normalize('NFKC').replace(/^\s*<@U[A-Z0-9]+(?:\|[^>]+)?>\s*/, '').trim();
  if (!newsletter.test(text) || !delivery.test(text) || !question.test(text) ||
      /^(?:[!/]|>|\x60)|\n|帮我写|改写|重写|起草|翻译|请发送|帮我发|能否发|可以发|\b(?:rewrite|translate|draft a|(?:can|could|would) you send)\b/i.test(text)) return;
  const platform = /\b(?:discord|slack|lark|wechat)\b|微信|飞书|社区帖|社区群/i;
  const communityTarget = /(?:\b(?:on|to|via)\s+|发到\s*|发至\s*|发布到\s*)(?:discord|slack|lark|wechat|微信|飞书)|社区帖|社区群/i;
  if (platform.test(text) && (!email.test(text) || communityTarget.test(text) || socialPost.test(text))) {
    return { community: true, zh: /\p{Script=Han}/u.test(text) };
  }
  if (socialPost.test(text)) return { social: true };
  if (social.test(text) && !email.test(text)) return;
  return { current: /这周|本周|这星期|this week/i.test(text), zh: /\p{Script=Han}/u.test(text), previous: /上周|上星期|last week/i.test(text),
    historical: unsupportedDate.test(text) };
}

const hasTable = (db, name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

// The Monday mailing covers the preceding LA calendar week. A claim is not a
// receipt, and even a provider receipt does not prove inbox delivery.
function summary(db, week) {
  if (!hasTable(db, 'weekly_broadcasts')) return;
  const claim = db.prepare('SELECT digest,runId FROM weekly_broadcasts WHERE week=?').get(week);
  if (!claim) return;
  const { accepted } = db.prepare('SELECT count(providerId) AS accepted FROM weekly_deliveries WHERE digest=?').get(claim.digest);
  const last = db.prepare(`SELECT action FROM audit WHERE target=? AND action IN
    ('finish_weekly_broadcast','interrupt_weekly_broadcast','continue_weekly_broadcast')
    ORDER BY sequence DESC LIMIT 1`).get(claim.runId);
  return { accepted, finished: last?.action === 'finish_weekly_broadcast', interrupted: last?.action === 'interrupt_weekly_broadcast' };
}

function threadWeek(db, thread) {
  if (!thread || !hasTable(db, 'weekly_reviews')) return;
  if (hasTable(db, 'weekly_review_context')) {
    const row = db.prepare(`SELECT u.week FROM weekly_review_context r JOIN weekly_updates u USING(runId)
      WHERE r.thread=? ORDER BY r.rowid DESC LIMIT 1`).get(thread);
    if (row) return row.week;
  }
  // Old cards only have their creation timestamp.
  const review = db.prepare('SELECT created FROM weekly_reviews WHERE ts=?').get(thread);
  if (review) return previousWeek(review.created).start;
}

export function weeklyStatus(path, at, { zh, previous, historical, current }, thread) {
  if (historical) return zh ? '我暂时不能按这个日期或编号核实，请在对应审批串里问「这期周报发了吗？」。' :
    'I can’t verify that edition here. Please check its original email approval thread.';
  let { start: week } = previousWeek(at);
  if (previous) week = previousWeek(week + 'T12:00:00Z').start;
  let result;
  try {
    result = withStore(path, true, db => db && transaction(db, false, () => {
      if (!current && !previous) week = threadWeek(db, thread) ?? week;
      return summary(db, week);
    }));
  } catch { /* No fallback to the social queue when the email ledger is unavailable. */ }
  const label = zh ? `${week} 这一期周报` : `The newsletter covering the week of ${week}`;
  if (!result) return zh ? `我暂时无法确认 ${label}是否已发出，缺少可核实的发送记录。` :
    `${label} has no verified send record available. I can’t confirm it was sent.`;
  const { accepted, finished, interrupted } = result;
  if (zh) {
    const state = interrupted ? '发送中断' : finished && accepted ? '已经发出' : '尚未确认完成发送';
    return `${label}${state}。邮件服务商已受理 ${accepted} 封，实际送达数还需要查投递记录。`;
  }
  const state = interrupted ? 'was interrupted' : finished && accepted ? 'was sent' : 'has no confirmed completion';
  return `${label} ${state}. The provider accepted ${accepted} messages. This does not confirm inbox delivery.`;
}

// Run after Slack participation and membership guards. Use the host dispatcher
// so the reply stays in the originating channel/thread, without a model tool loop.
export async function answerWeeklyStatus(event, context, { destination, allowed, now }) {
  const { ctx, sessionKey } = event;
  if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.InboundEventKind !== 'user_request' ||
      ctx.SenderIsSelf || ctx.SenderIsBot || !ctx.SenderId || !/^[CG][A-Z0-9]+$/.test(ctx.NativeChannelId) ||
      (ctx.InputProvenance && ctx.InputProvenance.kind !== 'external_user') ||
      event.isTailDispatch || event.sendPolicy !== 'allow' || event.suppressUserDelivery || event.shouldRouteToOriginating ||
      context?.abortSignal?.aborted || !context?.dispatcher) return;
  const query = weeklyQuestion(ctx.CommandBody || ctx.BodyForCommands || ctx.RawBody);
  if (!query || query.social) return;
  const dest = query.community ? undefined : destination();
  const scope = dest?.scope;
  let text = query.zh ? '周报邮件的发送记录仅供授权人员在私有营销频道核对。我在这里不能确认是否已发送。' :
    'I can’t confirm newsletter delivery here. An authorized reviewer can check in the private marketing channel.';
  if (query.community) {
    text = query.zh ? '我无法从邮件回执确认社区帖是否已发布，请核对对应平台的发布记录。' :
      'Email receipts cannot confirm a community post. Please check the publication record on that platform.';
  }
  if (scope && ctx.GroupSpace === scope.workspaceId && ctx.NativeChannelId === scope.channelId &&
      ctx.AccountId === scope.accountId && ctx.SenderId === dest.owner && (!ctx.AgentId || ctx.AgentId === scope.agentId)) {
    const base = 'agent:' + scope.agentId + ':slack:channel:' + scope.channelId.toLowerCase();
    const prefix = base + ':thread:';
    const suffix = sessionKey?.startsWith(prefix) && sessionKey.slice(prefix.length);
    const ids = [suffix || undefined, ctx.MessageThreadId, event.originatingThreadId]
      .filter(id => id != null).map(String);
    const valid = (sessionKey === base || suffix) && new Set(ids).size <= 1 && ids.every(id => /^\d+\.\d+$/.test(id));
    const target = event.originatingTo?.toLowerCase();
    const sameChannel = !target || [scope.channelId, 'channel:' + scope.channelId, 'slack:channel:' + scope.channelId]
      .some(value => value.toLowerCase() === target);
    if (valid && sameChannel && (!event.originatingAccountId || event.originatingAccountId === scope.accountId) &&
        (!event.originatingChannel || event.originatingChannel === 'slack') &&
        await allowed(dest, sessionKey).catch(() => false)) {
      text = weeklyStatus(dest.path, now(), query, ids[0]);
    }
  }
  if (context.abortSignal?.aborted) return;
  const queuedFinal = context.dispatcher.sendFinalReply({ text });
  context.recordProcessed('completed', { reason: 'cmo_weekly_email_status' });
  context.markIdle('message_completed');
  return { handled: true, queuedFinal, counts: context.dispatcher.getQueuedCounts() };
}
