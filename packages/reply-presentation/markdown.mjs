import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

import { restoreSerializedReply } from './serialized-reply.mjs';

const parserOptions = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };
const parse = text => fromMarkdown(text, parserOptions);
const start = node => node.position.start.offset;
const end = node => node.position.end.offset;

// Only repair escapes with evidence of paragraph or list structure. A plain
// backslash followed by "n" is valid prose, regex, source code or a file path.
const escapedLayout = /(?<=[。！？；：])(?:\\r\\n|\\n)(?=\p{L})|(?<!\\)(?:\\r\\n|\\n)(?:(?:\\r\\n|\\n)+|(?=[ \t]*(?:#{1,6}[ \t]|>{1,3}[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t]|\*\*|`{3}|~{3}|\|)))/gu;

function restoreParagraphs(text, repairFenceBoundaries = true) {
  if (!text.includes('\\n')) return text;
  // Mutate only source spans owned by prose. Code (including indented code),
  // link destinations and raw HTML retain the exact bytes the author supplied.
  const matches = Array.from(text.matchAll(escapedLayout));
  if (matches.length === 0) return text;
  const edits = [];
  let index = 0;
  function visit(node) {
    if (node.type === 'text') {
      while (index < matches.length && matches[index].index < end(node)) {
        const match = matches[index++];
        if (match.index >= start(node) && match.index + match[0].length <= end(node)) {
          edits.push({ start: match.index, end: match.index + match[0].length,
            value: match[0].replace(/\\r\\n|\\n/g, '\n') });
        }
      }
    }
    node.children?.forEach(visit);
  }
  visit(parse(text));
  if (repairFenceBoundaries) {
    // An escaped paragraph immediately before a fence can hide the code block
    // from the first parse. Reveal it first so its contents are never decoded.
    const boundaries = edits.filter(edit => /^[ \t]*(?:`{3}|~{3})/.test(text.slice(edit.end)));
    if (boundaries.length) return restoreParagraphs(applyEdits(text, boundaries), false);
  }
  return applyEdits(text, edits);
}

function applyEdits(source, edits) {
  let offset = 0;
  const parts = [];
  for (const edit of edits) {
    parts.push(source.slice(offset, edit.start), edit.value);
    offset = edit.end;
  }
  return parts.join('') + source.slice(offset);
}

function codeFence(body) {
  let width = 3;
  for (const run of body.matchAll(/`+/g)) width = Math.max(width, run[0].length + 1);
  return '`'.repeat(width);
}

function inlineLink(label, url) {
  // Converting a definition must not turn an arbitrary URI or Slack control
  // into a new action. Preserve unknown destinations as visible text.
  if (!/^(https?:\/\/|mailto:)/i.test(url)) {
    const marker = codeFence(url);
    return label + ' (' + marker + ' ' + url + ' ' + marker + ')';
  }
  const destination = url.replace(/[\s()<>\\]/g, char =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase());
  return '[' + label + '](' + destination + ')';
}

export function normalizeReplyMarkdown(source, channel = 'slack') {
  // Feishu also accepts serialized native cards and users paste JSON examples.
  if (/^\s*[[{]/.test(source)) {
    try { JSON.parse(source); return source; } catch { /* Markdown can start with a link. */ }
  }
  // A complete fence serialized onto one line needs its internal line endings
  // restored together. Reuse the continuation report's reviewed envelope decoder.
  const serializedFence = !/[\r\n]/.test(source) && /\x60{3}[\w+-]*\\(?:r\\)?n/.test(source);
  const text = restoreParagraphs(serializedFence ? restoreSerializedReply(source) : source);
  // Plain conversation is by far the most common case.
  if (!/[#*\-+_[\]!|`~=>)\n]/.test(text) && !/^(?: {4}|\t)/.test(text)) return text;
  const tree = parse(text);
  const definitions = new Map();
  const usedDefinitions = new Set();
  function index(node) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
    if (node.type === 'linkReference' || node.type === 'imageReference') usedDefinitions.add(node.identifier);
    node.children?.forEach(index);
  }
  index(tree);

  function render(node) {
    const raw = text.slice(start(node), end(node));
    // Apply replacements to the original ranges. This keeps native mentions,
    // escaped syntax, indentation and already-authored channel formatting intact.
    const children = node.children || [];
    const childEdits = children.map(child => ({
      start: start(child) - start(node), end: end(child) - start(node), value: render(child),
    }));
    const content = applyEdits(raw, childEdits);
    const childText = () => childEdits.map(edit => edit.value).join('');
    switch (node.type) {
      case 'definition':
        return usedDefinitions.has(node.identifier) ? '' : inlineLink(node.label, node.url);
      case 'code': {
        // Backtick fences are portable. Keep already-fenced examples verbatim.
        if (/^`{3,}/.test(raw)) return raw;
        const marker = codeFence(node.value);
        const lineStart = text.lastIndexOf('\n', start(node) - 1) + 1;
        // Preserve enclosing quote/list indentation on generated lines.
        const prefix = text.slice(lineStart, start(node)).replace(/[^> \t]/g, ' ');
        const fenced = marker + (node.lang || '') + '\n' + node.value + '\n' + marker;
        return fenced.replaceAll('\n', '\n' + prefix);
      }
      case 'linkReference':
      case 'imageReference': {
        const url = definitions.get(node.identifier);
        if (url === undefined) return content;
        // Keep the authored label. mdast's decoded alt can turn an entity
        // such as &lt;@user&gt; into a new provider mention on the second parse.
        const image = node.referenceType === 'shortcut' ? raw :
          raw.replace(/\[(?:\\[\s\S]|[^\[\]\\])*\]$/u, '');
        const label = node.type === 'imageReference' ? image.slice(2, -1) || 'Image' :
          childText() || (/^https?:\/\//i.test(url) ? url : 'Link');
        return inlineLink(label, url);
      }
      case 'image':
        // Native uploads/attachments are carried separately on ReplyPayload.
        // CardKit image keys remain valid on Feishu. External images get links.
        if ((channel === 'feishu' || channel === 'lark') && /^img_/.test(node.url)) return raw;
        return content.replace(/^!/, '').replace(/^\[\]/, '[Image]');
      case 'heading': {
        const body = childText();
        if (!body) return raw;
        if (channel === 'feishu' || channel === 'lark') {
          if (children.some(child => child.type === 'strong')) return body;
          return '**' + body + '**';
        }
        const level = channel === 'discord' ? Math.min(node.depth, 3) : node.depth;
        return '#'.repeat(level) + ' ' + body;
      }
      case 'strong':
      case 'emphasis': {
        if (channel !== 'slack') return content;
        // Native mrkdwn drops emphasis beside CJK characters/punctuation.
        // A thin space keeps the boundary legible without exposing the delimiters.
        const needsSpace = /[\p{L}\p{M}\p{N}_]|[^\s\x00-\x7f]/u;
        const left = needsSpace.test(text[start(node) - 1] || '') ? '\u2009' : '';
        const right = needsSpace.test(text[end(node)] || '') ? '\u2009' : '';
        return left + content + right;
      }
      case 'thematicBreak': return '─────';
      case 'footnoteReference': return '〔' + node.label + '〕';
      case 'footnoteDefinition': return content.replace(/^\[\^[^\]]+\]:\s*/, '〔' + node.label + '〕 ');
      case 'listItem':
        return content.replace(/^\+([ \t])/, '-$1').replace(/^(\d+)\)([ \t])/, '$1.$2')
          .replace(/^([-*]|\d+\.)([ \t]+)\[([ xX])\](?=[ \t])/, (_, marker, space, state) =>
            marker + space + (state === ' ' ? '☐' : '☑'));
      default: return content;
    }
  }
  const rendered = render(tree);
  return rendered.trim() ? rendered : source;
}
