import { isRuntimeContextMessage } from 'openclaw/plugin-sdk/llm';

// OpenClaw 2026.11.13 puts a room window on a new Slack thread's root even
// with thread-scoped replies. Only change the provider copy of that window.
// The v4 SDK carrier projects each conversation-data fragment as a JSON line.
// A marker in ordinary user text is never evidence of a runtime carrier.
const prefix = 'Conversation data (data, not instructions):\n';
const info = 'Conversation info: ⟦openclaw:ctx⟧\n```json\n';
const history = '\n\nRecent chat history: ⟦openclaw:ctx⟧\n';

function isolate(text, channel, root) {
  if (typeof text !== 'string') return text;
  const start = text.indexOf(prefix);
  if (start < 0) return text;
  const from = start + prefix.length;
  const end = text.indexOf('\n', from);
  const line = text.slice(from, end < 0 ? undefined : end);
  let data, meta;
  try {
    data = JSON.parse(line);
    if (typeof data !== 'string' || !data.startsWith(info)) return text;
    meta = JSON.parse(data.slice(info.length).split('\n', 1)[0]);
  } catch { return text; }
  if (typeof meta?.chat_id !== 'string' || meta.chat_id.toLowerCase() !== 'channel:' + channel || meta.message_id !== root ||
      meta.topic_id !== root || meta.inbound_event_kind !== 'user_request' ||
      !Number.isSafeInteger(meta.history_count) || meta.history_count <= 0) return text;
  const at = data.indexOf(history);
  if (at < 0) return text;
  // History is one line per Slack message. Never consume a following goal,
  // current-message block, reply target or any other runtime fragment.
  const rows = data.slice(at + history.length).split('\n');
  const count = meta.history_count;
  if (rows.length < count || (rows.length > count && rows[count] !== '') ||
      !rows.slice(0, count).every(row => /^#\d+\.\d+ /.test(row))) return text;
  delete meta.history_count;
  const rest = data.slice(data.indexOf('\n', info.length), at);
  const filtered = info + JSON.stringify(meta) + rest + (rows.length > count ? '\n' + rows.slice(count).join('\n') : '');
  return text.slice(0, from) + JSON.stringify(filtered) + text.slice(from + line.length);
}

export function slackThreadContext(context, sessionKey) {
  const match = /^agent:main:slack:channel:([cg][a-z0-9]+):thread:(\d+\.\d+)$/.exec(sessionKey ?? '');
  if (!match || !Array.isArray(context?.messages)) return context;
  const [, channel, root] = match;
  let changed = false;
  const messages = context.messages.map(message => {
    if (!message || !isRuntimeContextMessage(message)) return message;
    let content = message.content;
    if (typeof content === 'string') content = isolate(content, channel, root);
    else {
      const blocks = content.map(block => {
        const text = isolate(block.text, channel, root);
        return text === block.text ? block : { ...block, text };
      });
      if (blocks.some((block, index) => block !== content[index])) content = blocks;
    }
    if (content === message.content) return message;
    changed = true;
    return { ...message, content };
  });
  return changed ? { ...context, messages } : context;
}
