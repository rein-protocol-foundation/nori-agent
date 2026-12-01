// The compact Tool Search dispatcher: `tool_call` through OpenClaw 2026.9, `dispatch_action` from
// 2026.11 (the old name survives only as a policy alias). Both carry the same `{ id, args }` envelope,
// so every guard unwraps and checks them identically. Package-internal: cron ingress unwraps the
// dispatcher with it. rein-router and rein-operations keep their own copies of the same name set;
// tests/slack-trust.test.mjs keeps the three in agreement.
export const DISPATCH_TOOL_NAMES = new Set(['tool_call', 'dispatch_action']);
export const isDispatchEnvelope = event => DISPATCH_TOOL_NAMES.has(event?.toolName);
