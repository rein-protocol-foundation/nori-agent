import { CmoError, digitalId, requireValue, timestamp } from '../../plugins/rein-cmo/state.mjs';
const postHosts = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']);

export function extractPostId(input, { urlRequired = false } = {}) {
  if (!urlRequired && typeof input === 'string' && /^\d+$/.test(input)) return digitalId(input, 'post ID');
  let url;
  try { url = new URL(input); } catch { throw new CmoError('invalid_post_url'); }
  const match = /^\/(?:[A-Za-z0-9_]+|i\/web)\/status\/([1-9]\d{0,29})\/?$/.exec(url.pathname);
  requireValue(url.protocol === 'https:' && postHosts.has(url.host) && !url.username && !url.password && match,
    'invalid_post_url');
  return match[1];
}

export function receiptProof(post, expectedBody, hasImage = false) {
  requireValue(!post.quotedTweet && Array.isArray(post.media) && (hasImage ? post.media.length === 1 && post.media[0].type === 'photo' : post.media.length === 0), 'receipt_mismatch');
  let body = post.text;
  if (hasImage && body !== expectedBody) body = body.replace(/\s+https:\/\/t\.co\/[a-zA-Z0-9]+$/u, '');
  if (post.inReplyToStatusId && body !== expectedBody && /^[a-zA-Z0-9_]{1,15}$/.test(post.inReplyToScreenName ?? '')) {
    const prefix = '@' + post.inReplyToScreenName + ' ';
    if (body.startsWith(prefix) && !expectedBody.startsWith(prefix)) body = body.slice(prefix.length);
  }
  const shortLinks = body.match(/https:\/\/t\.co\/[a-zA-Z0-9]+/g);
  if (body !== expectedBody && shortLinks?.length && post.urls?.length === shortLinks.length
    && post.urls.every(url => typeof url === 'string' && /^https?:\/\/\S+$/u.test(url))) {
    let index = 0;
    const expanded = body.replace(/https:\/\/t\.co\/[a-zA-Z0-9]+/g, () => post.urls[index++]);
    if (expanded === expectedBody) body = expanded;
  }
  return {
    postId: post.id, authorId: post.author.id, body,
    parentPostId: post.inReplyToStatusId ?? null,
    publishedAt: timestamp(post.createdAtISO, 'post creation time'),
  };
}
