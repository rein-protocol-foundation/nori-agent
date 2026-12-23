// Shared by tool calls in the same authenticated Main turn. Make this choice before
// awaiting membership or accessing the queue so overlapping calls see the first choice.
export function selectEditorialAction(turn, action) {
  const reading = action === 'status' || action === 'draft_history';
  if (!reading && action && turn.editorialChoice === 'inspect') {
    throw new Error('这次只查稿件。请用刚查到的内容答复成员。');
  }
  if (turn.editorialChoice) return;
  if (action) turn.editorialChoice = reading ? 'inspect' : 'manage';
}

export function editorialAssignment(memberText, task) {
  if (!memberText || memberText === task) return task;
  return 'Use the member’s request to determine the scope. Main’s notes supply context.\n' +
    JSON.stringify({ memberRequest: memberText, notesFromMain: task });
}

// A named pair has stronger acceptance criteria than two interchangeable
// alternatives. This check never grants extra writes or publication authority.
export function requestsPartnerPair(text) {
  if (!/(?:商务|合作|联动|partner|collaborat)/i.test(text)) return false;
  return /(?:回复|评论).{0,22}(?:和|以及|另|再|并|[+、]).{0,14}(?:帖|推文|发推)|(?:帖[子文]?|推文).{0,18}(?:和|以及|另|再|并|[+、]).{0,12}(?:回复|评论)/u.test(text) ||
    /\b(?:reply|response)\b.{0,30}(?:\band\b|\+).{0,24}\b(?:post|tweet)\b|\b(?:post|tweet)\b.{0,30}(?:\band\b|\+).{0,24}\b(?:reply|response)\b/i.test(text);
}

export function partnerGaps(drafts, language = 'zh') {
  const en = language === 'en';
  const gaps = [];
  if (!drafts.some(row => row.kind === 'manual_reply')) gaps.push(en ? 'The X reply is missing.' : '还缺少 X 回复稿。');
  if (!drafts.some(row => row.kind === 'original')) gaps.push(en ? 'The standalone X post is missing.' : '还缺少独立的 X 帖子。');
  if (!drafts.some(row => row.topicReason?.trim())) gaps.push(en ? 'Marketing advice is missing.' : '还缺少营销建议。');
  return gaps;
}
