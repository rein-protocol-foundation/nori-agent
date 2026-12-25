// A Flow owns a single live attempt. Independent workers must be siblings
// launched by Main, even if the member wants a single combined answer.
export const researchPlan = 'For managed research, Main calls rein_continuation begin (runtime=subagent), delegate, then sessions_spawn with the returned spawnTask as task. ' +
  'If independent assistants are requested, create one flow per assistant directly in this turn, each with only its own question. ' +
  'Never ask a child to recruit or simulate others. Wait for all findings silently. ' +
  'Read each status and give one combined finalReply across the read-only reviews. ';

export const researchAnswer = 'Write directly to the member. Start with your conclusion, then the reasons. ' +
  'Omit assistant counts, who agreed, internal notes, instructions you ignored and actions you did not take unless explicitly asked. ' +
  'Keep separate opinions only when requested or when their disagreement matters. ';
