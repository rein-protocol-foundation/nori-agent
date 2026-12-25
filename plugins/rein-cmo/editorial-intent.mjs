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

// A challenge to the reasoning is not an instruction to alter the queue.
// Inspect only the current member message. Quoted examples cannot request an edit.
export function explanationIntent(text) {
  if (!text) return false;
  const request = text.replace(/^\s*>.*$/gm, '').replace(/“[^”]*”|「[^」]*」|"[^"]*"|`[^`]*`/gu, '');
  if (!/为什么|为啥|怎么理解|什么意思|解释一下|没看懂|什么关系|凭什么|依据是什么|\b(?:why|explain|what do you mean|how is .+ related)\b/iu.test(request)) return false;
  const positive = request.replace(/(?:不要?|无需|不用|先别|别)(?:再|去)?(?:修改|改写|改稿|改|重写|写|发布)|\b(?:do not|don't|no need to)\s+(?:rewrite|revise|edit|write)\b/giu, '');
  const boundary = /(?:^|[。！？.!?;；\n])\s*(?:改写|重写|改成|改为|修改|调整|润色|起草|改一下|把.{0,28}改|(?:rewrite|revise|edit|write|draft|change)\b)/iu;
  const chinese = /(?:请|帮我|给我|顺便|同时|然后|再|并|能不能|能否|可以|麻烦|^)[，、\s]*(?:把.{0,28})?(?:改|写|重写|修订|修改|起草|换|拟|调整|润色)|(?:改成|改为|写一|重写一|换一版|来一版)/u;
  const english = /\b(?:and|then|please|also|can you|could you)\s+(?:rewrite|revise|edit|write|draft|change)\b/iu;
  return [boundary, chinese, english].some(pattern => pattern.test(positive)) ? 'with_edit' : 'only';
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
