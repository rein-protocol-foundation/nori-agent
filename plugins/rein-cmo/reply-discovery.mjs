import { requireValue, text } from './state.mjs';

const windowMs = 72 * 60 * 60 * 1000;

// X status IDs encode creation time. Search engines may report indexing time instead.
export function indexedReplies(result, discovery, now = Date.now()) {
  requireValue(Array.isArray(result?.results), 'invalid_search_response');
  const results = [];
  for (const item of result.results) {
    const match = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/([1-9]\d{0,19})\/?(?:[?#].*)?$/i.exec(item.url);
    if (!match || /^(i|reinfoundation)$/i.test(match[1])) continue;
    const [, author, id] = match;
    const created = Number(BigInt(id) >> 22n) + 1288834974657;
    if (created > now || created + windowMs <= now) continue;
    const url = 'https://x.com/' + author + '/status/' + id;
    const { title, description } = item;
    if (typeof title !== 'string' || typeof description !== 'string' || !title.trim() || !description.trim()) continue;
    const evidence = JSON.stringify({ author, url, title, description });
    if (evidence.length > 2000) continue;
    discovery.posts.set(url, { id, evidence, expiresAt: new Date(created + windowMs).toISOString() });
    results.push({ url, title, description, published: new Date(created).toISOString() });
  }
  discovery.searched = true;
  return { ...result, results, count: results.length };
}

// Inside the draft write transaction. Never trust an agent-supplied permalink or
// parent excerpt just because it looks like a search result.
export function discoveryDraft(db, args, principal, current, at) {
  requireValue((current?.kind ?? args.kind) === 'manual_reply' && !args.imageBrief, 'manual_reply_only');
  const sourceUrl = args.sourceUrl ?? current?.sourceUrl;
  const post = principal.discovery?.posts.get(sourceUrl);
  requireValue(post && post.expiresAt > at && (!current || current.sourceUrl === sourceUrl), 'unverified_reply_target');
  if (!current) {
    const seen = db.prepare(`SELECT 1 FROM drafts d JOIN draft_versions v ON d.id=v.draftId
      WHERE d.parentPostId=? OR (d.kind='manual_reply' AND
        rtrim(json_extract(v.edition, '$.sourceUrl'), '/') LIKE ?) LIMIT 1`).get(post.id, '%/status/' + post.id);
    requireValue(!seen, 'duplicate_reply_target');
  }
  const recommendation = text(args.notes ?? current?.origin?.recommendation, 'recommendation', 200);
  return {
    args: { ...args, sourceUrl, notes: post.evidence, expiresAt: post.expiresAt },
    origin: { ...principal.origin, recommendation },
  };
}
