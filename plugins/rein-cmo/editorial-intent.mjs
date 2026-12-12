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
