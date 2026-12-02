// The Tool Search dispatch envelope: a hook sees the outer dispatch call as
// { toolName: <dispatch name>, params: { id: 'openclaw:core:<tool>', args } }, and the
// wrapped inner tool fires its own canonical hook afterwards. OpenClaw 2026.9.5 names the
// dispatch tool tool_call; v2026.11.13 renamed it dispatch_action with the same shape.
// Dependency-free so other plugins can import it or copy its shape.
//
// Tool Search returns catalog ids: `openclaw:core:<tool>` for core tools and
// `openclaw:<plugin>:<tool>` for plugin tools, and the model dispatches whichever it was shown.
// Both the core prefix and this plugin's own prefix name the same tool as its bare name; other
// plugins' ids are left as they are.
const CATALOG_PREFIX = /^openclaw:(?:core|rein-acp):/;

export const DISPATCH_TOOL_NAMES = new Set(['tool_call', 'dispatch_action']);

/** True when the hook event is the outer dispatch call rather than the canonical tool call. */
export const isDispatchEnvelope = event => DISPATCH_TOOL_NAMES.has(event?.toolName);

/** The tool a hook event targets: the dispatched core or rein-acp tool for an envelope, otherwise the tool itself. */
export const unwrapToolEvent = event => isDispatchEnvelope(event)
  ? { name: typeof event.params?.id === 'string' ? event.params.id.replace(CATALOG_PREFIX, '') : undefined, params: event.params?.args }
  : { name: event.toolName, params: event.params };
