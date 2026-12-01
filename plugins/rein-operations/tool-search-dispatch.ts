/**
 * The compact Tool Search dispatcher names the host reports. OpenClaw 2026.9 calls the dispatcher
 * `tool_call`; 2026.11 renamed it `dispatch_action` (the old name survives only as a policy alias).
 * Both carry the same `{ id, args }` envelope and the same `{ tool, result }` result details, so every
 * guard gives the two names exactly the same treatment.
 */
export const DISPATCH_TOOL_NAMES: ReadonlySet<string> = new Set(['tool_call', 'dispatch_action']);

/** True when an observed tool name is the Tool Search dispatcher under either name. */
export const isDispatchToolName = (toolName: unknown): boolean =>
  typeof toolName === 'string' && DISPATCH_TOOL_NAMES.has(toolName);
