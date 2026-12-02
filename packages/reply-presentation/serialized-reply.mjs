// #380: a model sometimes double-escapes newlines in finalReply, and Slack then shows literal "\n".
// Only a reply with no real line break and clear markdown structure (an escaped blank line, or an
// escaped line break before a list or heading marker) is rewritten, so a one-line answer that
// mentions `C:\new`, `\nabla`, a JSON string or a regex stays intact. An even run of backslashes is
// an escaped backslash, not a line break. Inline code is kept; a fence that opens with an escaped
// line break was escaped with everything else and is restored too.
const ESCAPED_BREAK = /(?<!\\)((?:\\\\)*)\\(?:r\\)?n/g;
const ESCAPED_STRUCTURE = /(?<!\\)(?:\\\\)*\\n(?:\\r)?(?:\\n|\s*(?:[-*•>#]|\d{1,3}[.)])\s)/;
export function restoreSerializedReply(text) {
  if (typeof text !== 'string' || /[\r\n]/.test(text) || !ESCAPED_STRUCTURE.test(text)) return text;
  const restore = part => part.replace(ESCAPED_BREAK, '$1\n');
  return text.split(/(```[\s\S]*?```|`[^`]*`)/).map((part, index) =>
    index % 2 === 0 || /^```[\w+-]*\\n/.test(part) ? restore(part) : part).join('');
}
