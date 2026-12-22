// Static expectations shared by native composition and CLI loader checks.
// Each row is hook, priority, timeout, dispatch kinds and owner. Keep this
// independent of the live plugin entries so unexpected registrations fail.
// #264 recorded the first 13 hooks from the pre-split router at e5117b8.
const preSplit = [
  'agent_end 0 - - rein-slack-scheduling',
  'after_tool_call 0 - - rein-router',
  'before_agent_run 100 - - rein-router',
  'before_agent_run 110 9000 - rein-slack-scheduling',
  'before_agent_run 300 - - rein-router',
  'before_model_resolve 100 18500 - rein-router',
  'before_tool_call 100 9000 - rein-router',
  'before_tool_call 110 9000 - rein-slack-scheduling',
  'llm_output 0 - - rein-router',
  'llm_output 0 - - rein-slack-participation',
  'message_sent 0 - - rein-slack-participation',
  'reply_dispatch 200 6000 agent,acp rein-slack-participation',
  'reply_payload_sending 0 - - rein-slack-participation',
];
// Fallback priorities sit one step below the corresponding owner gates.
const fallbacks = ['before_agent_run 109 9000 - rein-router', 'before_tool_call 109 9000 - rein-router', 'reply_dispatch 199 - agent,acp rein-router'];
const reminderPrompt = 'before_prompt_build 0 - - rein-slack-scheduling';

export const expectedSplitHooks = [...preSplit, ...fallbacks, reminderPrompt].sort();

export function expectedLoaderHooks(pluginId) {
  return expectedSplitHooks.flatMap(row => {
    const [name, priority, , , owner] = row.split(' ');
    return owner === pluginId ? [name + ':' + priority] : [];
  }).sort();
}
