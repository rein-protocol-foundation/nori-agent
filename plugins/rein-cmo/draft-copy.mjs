import { createHash } from 'node:crypto';
import twitter from 'twitter-text';
import { httpsUrl, requireValue, text } from './state.mjs';

function copy(value, kind, field) {
  const limit = kind === 'article' ? (field === 'title' ? 100 : 25000) : kind === 'bio' ? 160 : 280;
  const weighted = kind !== 'bio' && kind !== 'article';
  const body = text(value, field, weighted ? 4000 : limit * 2);
  const heading = /(?:\[|^[ \t]*(?:#{1,6}\s+|\*\*)?)(?:(?:profile\s+)?bio candidates?|visual brief|image brief|alternatives|editorial notes)(?=\s*(?:[:\](*—-]|$))/im;
  requireValue(!heading.test(body),
    'invalid_input', 'Keep editorial sections out of copy. Use imageBrief, alternatives or notes.');
  const length = weighted ? twitter.parseTweet(body).weightedLength : [...body.normalize()].length;
  requireValue(length <= limit, 'invalid_input', `${field} is ${length}. Maximum ${limit} ${weighted ? 'weighted characters' : 'characters'}.`);
  return body;
}

function list(value, name, validate) {
  requireValue(Array.isArray(value) && value.length <= 10, 'invalid_input', `${name} must contain at most ten entries`);
  return value.map(validate);
}

function imageBrief(value) {
  const fields = ['prompt', 'size', 'overlayText', 'altText', 'references', 'generate'];
  requireValue(value && typeof value === 'object' && Object.keys(value).every(key => fields.includes(key)),
    'invalid_input', 'Invalid imageBrief fields');
  const brief = { prompt: text(value.prompt, 'prompt', 2000) };
  for (const key of ['size', 'overlayText', 'altText']) {
    if (value[key] != null) brief[key] = text(value[key], key);
  }
  if (value.generate != null) {
    requireValue(typeof value.generate === 'boolean', 'invalid_input');
    brief.generate = value.generate;
  }
  if (value.references != null) brief.references = list(value.references, 'references', url => httpsUrl(url, 'reference'));
  return brief;
}

// Metadata belongs to the version. An explicit null clears an optional field.
export function draftCopy(args, previous) {
  const kind = previous?.kind ?? args.kind;
  requireValue(kind === 'article' || !Object.hasOwn(args, 'title'), 'invalid_input', 'Only articles have titles');
  requireValue(kind === 'thread' || !Object.hasOwn(args, 'posts'), 'invalid_input', 'Only threads have posts');
  const result = {};
  if (kind === 'thread') {
    requireValue(!Object.hasOwn(args, 'body'), 'invalid_input', 'Supply posts instead of body for a thread');
    const posts = Object.hasOwn(args, 'posts') ? args.posts : previous?.posts;
    requireValue(Array.isArray(posts) && posts.length >= 2, 'invalid_input', 'A thread needs at least two posts');
    result.posts = Array.from(posts, (post, i) => copy(post, kind, `posts[${i}]`));
    // Plain-text projection for queue previews and exact-body correction lookup.
    result.body = result.posts.join('\n\n');
  } else {
    result.body = copy(Object.hasOwn(args, 'body') ? args.body : previous?.body, kind, 'body');
    if (kind === 'article') {
      result.title = copy(Object.hasOwn(args, 'title') ? args.title : previous?.title, kind, 'title');
      requireValue(!/[\r\n]/.test(result.title), 'invalid_input', 'Use a single-line article title');
    }
  }
  const fields = {
    notes: value => text(value, 'notes', 2000),
    alternatives: value => list(value, 'alternatives', item => copy(item, kind, 'alternative')),
    imageBrief,
  };
  for (const [key, validate] of Object.entries(fields)) {
    const value = Object.hasOwn(args, key) ? args[key] : previous?.[key];
    if (value != null) result[key] = validate(value);
  }
  return result;
}

export function approvalCode(draft) {
  if (draft.kind === 'original' && draft.status === 'editorial_review' && draft.aiReview?.verdict === 'PASS') {
    return createHash('sha256').update(draft.id + ':' + draft.version).digest('hex').slice(0, 12);
  }
}
