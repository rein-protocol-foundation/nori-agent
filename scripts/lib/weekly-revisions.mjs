import { communityCopy, deliveryQuestion, legacyCommunityCopy } from '../../plugins/rein-cmo/weekly-updates.mjs';
import { audit, requireValue } from '../../plugins/rein-cmo/state.mjs';

// Accept a complete English letter, never the bot's surrounding chat or a quoted proposal.
// Normalize only known destinations. Never let Slack supply arbitrary link labels or HTML.
export const scienceProgram = 'https://www.kimi.ai/news/kimi-for-science-program';
export const programReference = 'Kimi for Science (' + scienceProgram + ')';
export const repository = 'https://github.com/rein-protocol-foundation/nori-agent';
export function parseLetter(text) {
  if (typeof text !== 'string' || text.length > 4500) return;
  const parts = text.trim().split(/(?:^|\n)\*?Subject: */im);
  if (parts.length !== 2) return;
  const letter = parts[1].replaceAll('\r\n', '\n').replaceAll('&amp;', '&');
  const match = /^([^\n]+?)\*?\n+Hi everyone,\n+([\s\S]+?)\n+Nori$/.exec(letter);
  if (!match) return;
  const subject = match[1].trim();
  const body = match[2].trim().replace(/\n{3,}/g, '\n\n')
    .replace('Kimi for Science (<' + scienceProgram + '>)', programReference)
    .replace(/(?:<https?:\/\/github\.com\/rein-protocol-foundation\/nori-agent(?:\|github\.com\/rein-protocol-foundation\/nori-agent)?>|https?:\/\/github\.com\/rein-protocol-foundation\/nori-agent)$/, repository);
  const prose = body.endsWith(repository) ? body.slice(0, -repository.length) : body;
  const plain = subject + ' ' + prose.replace(programReference, 'Kimi for Science');
  if (!subject || subject.length > 150 || !body || body.length > 2500 || !/[a-zA-Z]/.test(body) ||
      /[{}<>@*\p{Cc}\p{Cf}\p{Script=Han}]|https?:|www\./iu.test(plain.replaceAll('\n', ' '))) return;
  const prefix = parts[0].trim().replaceAll('\r\n', '\n').replaceAll('&amp;', '&');
  if (/^(English|Discord|Slack|Lark|WeChat)[:：]/im.test(prefix)) {
    const fields = /^English: (.+)\n+WeChat: (.+)$/i.exec(prefix);
    if (fields) {
      const [, english, wechat] = fields;
      try { return { subject, body, community: communityCopy({ english, wechat }) }; }
      catch { return; }
    }
    // Keep persisted legacy revisions readable. They need a new shared draft before publication.
    const old = /^Discord: (.+)\n+Slack: (.+)\n+Lark: (.+)\n+WeChat: (.+)$/i.exec(prefix);
    if (!old) return;
    const [, discord, slack, lark, wechat] = old;
    try { return { subject, body, community: legacyCommunityCopy({ discord, slack, lark, wechat }) }; }
    catch { return; }
  }
  return { subject, body };
}

const exists = (db, name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

export function reviewedDraft(db, record) {
  if (!exists(db, 'weekly_thread_edits')) return record;
  const row = db.prepare('SELECT proposal FROM weekly_thread_edits WHERE runId=? ORDER BY rowid DESC LIMIT 1').get(record.runId);
  if (!row) return record;
  const edit = JSON.parse(row.proposal);
  return { ...record, edit, ...(edit.letter ? { body: edit.letter.body, community: edit.letter.community } : {}) };
}

// A layout or audience change can issue multiple cards for the same saved run.
// Older deployments only stored the digest and creation time. The latest run's
// save time is a lower bound; Slack also has to prove authorship and digest.
export function reviewRoots(db, record) {
  if (!exists(db, 'weekly_reviews')) return [];
  return db.prepare('SELECT ts,digest FROM weekly_reviews WHERE created>=? AND ts IS NOT NULL ORDER BY created')
    .all(Date.parse(record.createdAt));
}

export function persistEdit(db, record, proposal, now) {
  const prior = record.edit;
  if (JSON.stringify(prior) === JSON.stringify(proposal)) return;
  // Deletions, edits in place and late reads must never restore a superseded version.
  requireValue(proposal && (!prior || Number(proposal.request) > Number(prior.request) ||
    (proposal.request === prior.request && Number(proposal.reply) > Number(prior.reply || 0))), 'weekly_revision_changed');
  db.exec(`CREATE TABLE IF NOT EXISTS weekly_thread_edits (
    runId TEXT NOT NULL REFERENCES weekly_updates(runId), source TEXT NOT NULL, proposal TEXT NOT NULL,
    savedAt TEXT NOT NULL, PRIMARY KEY (runId,source)
  ) STRICT`);
  db.prepare('INSERT INTO weekly_thread_edits VALUES (?,?,?,?)')
    .run(record.runId, proposal.reply || proposal.request, JSON.stringify(proposal), now);
  audit(db, proposal.letter ? 'revise_weekly_update' : 'hold_weekly_update', 'slack:' + proposal.owner,
    now, 'Weekly review thread ' + proposal.thread, record.runId);
}

// Authorization must be a standalone human message. Do not interpret quoted
// blocks, edits, file captions, command examples or a bot's paraphrase.
function plainReply(message, allowMention = false) {
  if (message.edited || message.subtype || message.files?.length || message.attachments?.length ||
      message.app_id || message.bot_profile || typeof message.text !== 'string') return;
  const text = message.text.trim();
  if (message.blocks?.length) {
    const [block] = message.blocks;
    const section = block.elements?.[0];
    if (message.blocks.length !== 1 || block.type !== 'rich_text' || block.elements?.length !== 1 ||
        section?.type !== 'rich_text_section' || !section.elements?.length ||
        !section.elements.every(e => (e.type === 'text' || (allowMention && e.type === 'user')) && !e.style?.code && !e.style?.strike) ||
        section.elements.map(e => e.type === 'user' ? '<@' + e.user_id + '>' : e.text).join('').trim() !== text) return;
  }
  return text;
}

function replyAction(message) {
  const text = plainReply(message);
  if (/^(审批通过|批准发送)[。！!]?$/.test(text)) return 'approved';
  if (/^(拒绝发送|审批不通过)[。！!]?$/.test(text)) return 'rejected';
}

export function replyDecision(actions, review, draft) {
  const matches = actions.filter(a => a.thread === review.thread && a.draft === draft &&
    Number(a.ts) > Number(review.afterTs));
  return matches.find(a => a.decision === 'rejected') ?? matches.at(-1);
}

export async function readProposal(api, roots, user, approver, actions = []) {
  let newest;
  for (const { ts, digest } of roots) {
    let cursor, root, proposal, last = Number(ts);
    const seen = new Set();
    do {
      const page = await api('conversations.replies', { ts, limit: '100', ...(cursor ? { cursor } : {}) });
      requireValue(Array.isArray(page.messages) && page.messages.length, 'weekly_thread_unavailable');
      for (const message of page.messages) {
        if (message.ts === ts) {
          requireValue(message.user === user && message.bot_id && !message.edited &&
            message.blocks?.at(-1)?.text?.text === '本期编号 ' + digest.slice(0, 16), 'weekly_slack_card_changed');
          root = message;
          continue;
        }
        requireValue(root && message.thread_ts === ts && /^\d+\.\d+$/.test(message.ts) &&
          Number(message.ts) > last, 'weekly_thread_unavailable');
        last = Number(message.ts);
        if (message.user === approver && !message.bot_id) {
          if (deliveryQuestion(plainReply(message, true))) continue;
          const decision = replyAction(message);
          if (decision) {
            actions.push({ thread: ts, draft: proposal ? proposal.reply : ts, ts: message.ts, decision });
            continue;
          }
          const request = message.edited?.ts ?? message.ts;
          requireValue(/^\d+\.\d+$/.test(request) && Number(request) >= last, 'weekly_thread_unavailable');
          if (!proposal || Number(request) > Number(proposal.request)) proposal = { owner: approver, thread: ts, request };
        } else if (proposal && message.user === user && message.bot_id === root.bot_id &&
            Number(message.ts) > Number(proposal.request) && /subject\s*[:：]/i.test(message.text)) {
          const letter = !message.edited && parseLetter(message.text);
          proposal = { owner: approver, thread: ts, request: proposal.request, reply: message.ts,
            ...(letter ? { letter } : {}) };
        }
      }
      cursor = page.response_metadata?.next_cursor;
      requireValue((!page.has_more || cursor) && !seen.has(cursor) && seen.size < 20, 'weekly_thread_incomplete');
      seen.add(cursor);
    } while (cursor);
    requireValue(root, 'weekly_thread_unavailable');
    if (proposal && (!newest || Number(proposal.request) > Number(newest.request))) newest = proposal;
  }
  return newest;
}
