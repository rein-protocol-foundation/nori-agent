import { assignmentProgressEnabled } from '@rein-protocol/router-config/host-config';
import { windowOpen, windowSession } from './slack-text-window.mjs';
import { DISPATCH_TOOL_NAMES, isDispatchEnvelope } from './tool-search-dispatch.mjs';

// The host writes the user message before before_agent_run. Match that write
// to one live dispatch without retaining its body or consulting history.
export function assignmentSources(w, clock) {
  const pending = new Map(), written = new Map();
  const fresh = (id, now) => windowOpen(w, now) && typeof id === 'string' && /^\d{10}\.\d{6}$/.test(id) &&
    Number(id) * 1000 >= w.startsAt && Number(id) * 1000 <= now && now - Number(id) * 1000 < 600000;
  return {
    dispatched({ ctx: c, sessionKey = c?.SessionKey, isTailDispatch }) {
      const id = c?.MessageSidFull ?? c?.MessageSid;
      if (isTailDispatch || !fresh(id, clock()) || !windowSession(w, sessionKey) ||
          (c.SessionKey && c.SessionKey !== sessionKey) || (c.MessageSid !== undefined && c.MessageSid !== id) ||
          c.Provider !== 'slack' || c.Surface !== 'slack' || c.AccountId !== 'default' || c.AgentId !== 'main' ||
          c.GroupSpace !== w.workspaceId || c.NativeChannelId !== w.channelId || c.ChatId !== w.channelId ||
          !['channel', 'group'].includes(c.ChatType) || !w.senderIds.includes(c.SenderId) ||
          c.InboundAccessAuthorized !== true || c.WasMentioned !== true || c.SenderIsBot || c.SenderIsSelf ||
          (c.InputProvenance && c.InputProvenance.kind !== 'external_user') ||
          (c.InboundEventKind && c.InboundEventKind !== 'user_request') || c.CommandSource === 'native' ||
          (c.CommandTurn && c.CommandTurn.kind !== 'normal') || typeof c.CommandBody !== 'string' ||
          !c.CommandBody.trim() || c.CommandBody.trimStart().startsWith('/') ||
          c.MediaPath || c.MediaUrl || c.MediaPaths?.length || c.MediaUrls?.length) return;
      if (pending.size < 256) pending.set(id, { id, sessionKey, sender: c.SenderId });
    },
    written(event, ctx) {
      const session = ctx?.sessionKey ?? event.sessionKey;
      if (event.message?.role !== 'user' || !windowSession(w, session)) return;
      written.delete(session);
      const source = pending.get(event.message.__openclaw?.transport?.messageId);
      if (source?.sessionKey !== session || written.size >= 256) return;
      pending.delete(source.id);
      written.set(session, source);
    },
    take(ctx) {
      const source = written.get(ctx.sessionKey);
      written.delete(ctx.sessionKey);
      if (!source || source.sender !== ctx.senderId || !fresh(source.id, clock())) throw Error('rein_router_assignment_source');
      return source.id;
    },
  };
}

const permitted = host => ['register_assignment', 'resolve_assignment',
  ...(assignmentProgressEnabled(host) ? ['record_blocker', 'record_unblock'] : [])];
const targets = ['rein_task', 'openclaw:rein-acp:rein_task'];
export function assignmentTool(event, host) {
  const actions = permitted(host);
  const p = event.params;
  if (isDispatchEnvelope(event)) return targets.includes(p?.id) &&
    Object.keys(p).every(key => key === 'id' || key === 'args') && actions.includes(p.args?.action);
  return event.toolName === 'rein_task' && actions.includes(p?.action);
}

// Restrict the final provider payload, after native tool search and overrides.
// Preserve only actions the host already exposed. Never synthesize a new tool.
export function assignmentTools(tools, host) {
  const actions = permitted(host);
  if (!Array.isArray(tools)) throw Error('rein_router_assignment_tools_missing');
  const allowed = [];
  for (const tool of tools) {
    const fn = tool?.function, params = fn?.parameters;
    if (tool?.type !== 'function' || !params?.properties) continue;
    const schema = structuredClone(params);
    if (fn.name === 'rein_task') {
      const action = schema.properties.action;
      if (!Array.isArray(action?.enum)) continue;
      action.enum = action.enum.filter(name => actions.includes(name));
      if (!action.enum.includes('register_assignment') || !action.enum.includes('resolve_assignment')) continue;
    } else if (DISPATCH_TOOL_NAMES.has(fn.name)) {
      const { id, args } = schema.properties;
      if (!id || !args) continue;
      schema.properties.id = { ...id, enum: targets.filter(name => !id.enum || id.enum.includes(name)) };
      if (!schema.properties.id.enum.length) continue;
      schema.properties.args = { ...args, type: 'object', properties: {
        ...args.properties, action: { type: 'string', enum: actions } }, required: ['action'] };
    } else continue;
    allowed.push({ ...tool, function: { ...fn, description: 'Only authorized Slack assignment registration, resolution and progress.', parameters: schema } });
  }
  if (!allowed.length) throw Error('rein_router_assignment_tools_missing');
  return allowed;
}
