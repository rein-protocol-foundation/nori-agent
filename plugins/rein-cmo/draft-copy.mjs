import twitter from 'twitter-text';
import { httpsUrl, requireValue, text } from './state.mjs';

function copy(value, kind, field) {
  const body = text(value, field, 4000);
  const heading = /(?:\[|^[ \t]*(?:#{1,6}\s+|\*\*)?)(?:(?:profile\s+)?bio candidates?|visual brief|image brief|alternatives|editorial notes)(?=\s*(?:[:\](*—-]|$))/im;
  requireValue(!heading.test(body),
    'invalid_input', 'Keep editorial sections out of copy. Use imageBrief, alternatives or notes.');
  const bio = kind === 'bio';
  const length = bio ? [...body.normalize()].length : twitter.parseTweet(body).weightedLength;
  const limit = bio ? 160 : 280;
  requireValue(length <= limit, 'invalid_input', `${field} is ${length}. Maximum ${limit} ${bio ? 'characters' : 'weighted characters'}.`);
  return body;
}

function list(value, name, validate) {
  requireValue(Array.isArray(value) && value.length <= 10, 'invalid_input', `${name} must contain at most ten entries`);
  return value.map(validate);
}

function imageBrief(value) {
  const fields = ['prompt', 'size', 'overlayText', 'altText', 'references'];
  requireValue(value && typeof value === 'object' && Object.keys(value).every(key => fields.includes(key)),
    'invalid_input', 'Invalid imageBrief fields');
  const brief = { prompt: text(value.prompt, 'prompt', 2000) };
  for (const key of ['size', 'overlayText', 'altText']) {
    if (value[key] != null) brief[key] = text(value[key], key);
  }
  if (value.references != null) brief.references = list(value.references, 'references', url => httpsUrl(url, 'reference'));
  return brief;
}

// Metadata belongs to the version. An explicit null clears an optional field.
export function draftCopy(args, previous) {
  const kind = previous?.kind ?? args.kind;
  const result = { body: copy(args.body ?? previous?.body, kind, 'body') };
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
