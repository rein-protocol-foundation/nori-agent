import { createHash } from 'node:crypto';

export const reviewParameters = {
  startLine: { type: 'integer', minimum: 1, description: 'read_review_file: first inclusive line, section heading line, or resume outline/match here. Requires expectedSha256.' },
  endLine: { type: 'integer', minimum: 1, description: 'Last inclusive line for range.' },
  query: { type: 'string', minLength: 1, maxLength: 256, description: 'match only: literal text in one line of this review file. Returns heading bounds or adjacent lines.' },
  expectedSha256: { type: 'string', pattern: '^[0-9a-f]{64}$', description: 'Reuse the full file sha256 from outline or another read for every follow-up.' },
};

function preview(text, tail = false) {
  const chars = Array.from(text);
  if (chars.length <= 96) return text;
  return tail ? '…' + chars.slice(-96).join('') : chars.slice(0, 96).join('') + '…';
}

// Top-level ATX headings. Each open section ends before its next peer or ancestor.
function sections(lines) {
  const headings = [], open = [];
  let fence;
  for (const [index, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/su.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (marker && (marker[1][0] === '~' || !marker[2].includes('`'))) {
      fence = marker[1];
      continue;
    }
    const match = /^ {0,3}(#{1,6})(?=[ \t]|$)(.*)$/su.exec(line);
    if (!match) continue;
    const level = match[1].length;
    while (open.length && open.at(-1).level >= level) open.pop().endLine = index;
    const heading = { level, startLine: index + 1, endLine: lines.length,
      title: preview(match[2].trimEnd().replace(/[ \t]#+$/u, '').trim()) };
    headings.push(heading);
    open.push(heading);
  }
  return headings;
}

export function reviewFileView(buffer, { view = 'full', expectedSha256, startLine, endLine, query }) {
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  if (expectedSha256 !== undefined && expectedSha256 !== sha256)
    throw Error('rein_continuation_review_file_digest_mismatch');
  const content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  const file = { bytes: buffer.length, sha256 };
  const invalid = () => { throw Error('rein_continuation_review_file_view_invalid'); };
  if ((query !== undefined && view !== 'match') || (endLine !== undefined && view !== 'range')) invalid();
  if (view === 'full') {
    if (startLine !== undefined) invalid();
    return { ...file, content };
  }

  const lines = content.split(/\r\n|[\r\n]/u);
  const valid = line => Number.isInteger(line) && line >= 1 && line <= lines.length;
  if (startLine !== undefined && !valid(startLine)) invalid();
  if (startLine !== undefined && !expectedSha256) throw Error('rein_continuation_review_file_digest_required');
  const meta = { ...file, view, lineCount: lines.length };
  const slice = (from, to) => {
    const text = lines.slice(from - 1, to).join('\n');
    return { ...meta, startLine: from, endLine: to, contentBytes: Buffer.byteLength(text), content: text };
  };
  if (view === 'range') {
    if (!valid(startLine) || !valid(endLine) || endLine < startLine) invalid();
    return slice(startLine, endLine);
  }
  const headings = sections(lines);
  if (view === 'outline') {
    const page = headings.filter(h => h.startLine >= (startLine ?? 1));
    const tailStart = Math.max(0, lines.length - 2);
    return { ...meta, headings: page.slice(0, 32), nextLine: page[32]?.startLine,
      head: lines.slice(0, 2).map((text, i) => ({ line: i + 1, text: preview(text) })),
      tail: lines.slice(tailStart).map((text, i) => ({ line: tailStart + i + 1, text: preview(text, true) })) };
  }
  if (view === 'section') {
    const heading = headings.find(h => h.startLine === startLine);
    if (!heading) invalid();
    return slice(startLine, heading.endLine);
  }
  if (view === 'match') {
    if (typeof query !== 'string' || !query.trim() || query.length > 256 || /[\r\n]/u.test(query)) invalid();
    const index = lines.findIndex((line, i) => i + 1 >= (startLine ?? 1) && line.includes(query));
    if (index < 0) return { ...meta, matchLine: null };
    const matchLine = index + 1;
    const heading = headings.find(h => h.startLine === matchLine);
    if (heading) return { ...meta, matchLine, heading };
    return { ...slice(Math.max(1, matchLine - 1), Math.min(lines.length, matchLine + 1)), matchLine };
  }
  invalid();
}
