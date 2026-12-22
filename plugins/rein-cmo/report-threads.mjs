import { createHash } from 'node:crypto';
import { withStore } from './state.mjs';

const has = (db, name) => db?.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

export function weeklyThread(path, thread) {
  return withStore(path, true, db => Boolean(has(db, 'weekly_reviews') &&
    db.prepare('SELECT 1 FROM weekly_reviews WHERE ts=?').get(thread)));
}

// Native Slack delivery changes bullets, emphasis, spaces and bare links.
// Store only a fingerprint, never a second copy of a private report.
function fingerprint(text) {
  const words = text.replace(/<[^|>]+\|([^>]+)>/g, '$1').replace(/[^\p{L}\p{N}]/gu, '');
  return words.length >= 20 ? createHash('sha256').update(words).digest('hex') : null;
}

export function recordReport(db, runId, text) {
  const digest = fingerprint(text);
  if (!digest) return;
  db.exec(`CREATE TABLE IF NOT EXISTS cmo_report_outputs (
    runId TEXT PRIMARY KEY REFERENCES runs(runId), digest TEXT NOT NULL
  ) STRICT`);
  db.prepare('INSERT OR REPLACE INTO cmo_report_outputs VALUES (?,?)').run(runId, digest);
}

export function asksForOrigin(input) {
  return /(?:哪个|哪条|什么|哪一[个条])(?:定时|自动|计划)?任务|任务来源|哪个定时器|(?:which|what) (?:scheduled )?(?:task|job|automation)\b|where did (?:this|that) come from/i.test(input);
}

export async function reportOrigin({ path, scope }, thread, fetchImpl) {
  if (weeklyThread(path, thread)) return 'weekly_updates';
  const at = Number(thread) * 1000;
  if (!Number.isFinite(at)) return;
  const candidates = withStore(path, true, db => has(db, 'cmo_report_outputs') ?
    db.prepare(`SELECT job,digest FROM runs JOIN cmo_report_outputs USING(runId)
      WHERE outcome='success' AND job IN ('planning','weekly_review') AND finishedAt BETWEEN ? AND ?`)
      .all(new Date(at - 300000).toISOString(), new Date(at + 5000).toISOString()) : []);
  if (!candidates.length) return;
  const result = await botParent(scope, thread, fetchImpl);
  if (!result) return;
  const { parent } = result;
  const digest = fingerprint(parent.text);
  const matches = candidates.filter(row => row.digest === digest);
  if (matches.length === 1) return matches[0].job;
}

export const reportAnswers = {
  planning: '这条来自每周一洛杉矶时间 09:30 的定时任务「CMO Nori · planning」。它每周提出一项线上推广实验和一个线下活动方案，列出预算、预期效果和待确认事项。任务只负责策划，没有授权发帖、联系合作方或承诺支出。',
  weekly_review: '这条来自「CMO Nori · weekly review」定时任务，负责复盘 X 运营实验和成效。',
  weekly_updates: '这条来自「CMO Nori · weekly updates」定时任务。每周一洛杉矶时间 09:00 起草上周的社区邮件，须单独审批才能发送。',
};

async function botParent(scope, thread, fetchImpl) {
  const signal = AbortSignal.timeout(3500);
  const token = process.env[scope.botTokenEnvVar];
  if (!token || !/^\d+\.\d+$/.test(thread)) return;
  async function api(method, params) {
    const url = new URL('https://slack.com/api/' + method);
    url.search = new URLSearchParams(params);
    const response = await fetchImpl(url, { headers: { authorization: 'Bearer ' + token }, redirect: 'error', signal });
    const data = await response.json();
    if (response.ok && data.ok) return data;
  }
  const auth = await api('auth.test');
  if (!auth?.user_id || !auth.bot_id || auth.team_id !== scope.workspaceId) return;
  const history = await api('conversations.history', { channel: scope.channelId, oldest: thread,
    latest: thread, inclusive: 'true', limit: '1' });
  const parent = history?.messages?.[0];
  if (parent?.ts !== thread || parent.user !== auth.user_id || parent.edited || !parent.text ||
      (parent.thread_ts && parent.thread_ts !== thread)) return;
  return { parent, auth };
}

// A one-off or older card may not have a weekly_reviews row. Slack's native
// history then contains only its fallback text. Read exactly the parent after
// private membership verification. A card is context, never publication authority.
export async function readReviewParent(scope, thread, fetchImpl) {
  const result = await botParent(scope, thread, fetchImpl);
  if (!result) return;
  const { parent, auth } = result;
  if (parent.bot_id !== auth.bot_id || !parent.text?.startsWith('CMO Nori · Weekly updates · 待管理员审核') ||
      !Array.isArray(parent.blocks) || !parent.blocks.length || parent.blocks.length > 50 ||
      !parent.blocks.every(b => b.type === 'section' && b.text?.type === 'plain_text' && typeof b.text.text === 'string')) return;
  const lines = parent.blocks.map(b => b.text.text);
  if (!/^本期编号 [a-f0-9]{16}$/.test(lines.at(-1)) || !lines.some(line => line.includes('审批通过'))) return;
  const communityOnly = /^Weekly Updates.*社区补发审批/.test(lines[0]);
  if (!communityOnly && !lines[0].startsWith('周报审批 · ')) return;
  // The review-only evidence section is not the newsletter. Keep the actual
  // community copy at the end even for a long letter.
  const end = lines.findIndex(line => /^(?:Warmly,|仅供审核)/.test(line));
  const visible = communityOnly ? lines.slice(0, -1) : [
    lines[0].split('\n')[0], ...lines.slice(1, end > 0 ? end : 1),
    ...lines.slice(-3, -1).filter(line => /^(?:三端共用英文稿 · |WeChat · 手动转发\n)/.test(line)),
  ];
  return { communityOnly, body: visible.join('\n').slice(0, 9000) };
}
