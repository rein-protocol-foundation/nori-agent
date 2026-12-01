// The compact Tool Search dispatcher: `tool_call` through OpenClaw 2026.9, `dispatch_action` from
// 2026.11 (the old name survives only as a policy alias). Both carry the same `{ id, args }` envelope,
// so every guard unwraps and checks them identically. Package-internal: cron ingress unwraps the
// dispatcher with it. Several plugins keep their own copy of the same name set (rein-router,
// rein-operations, rein-acp, rein-host-guard, rein-partnership); tests/slack-trust.test.mjs keeps
// every `DISPATCH_TOOL_NAMES` literal under plugins/ and packages/ in agreement.
export const DISPATCH_TOOL_NAMES = new Set(['tool_call', 'dispatch_action']);
export const isDispatchEnvelope = event => DISPATCH_TOOL_NAMES.has(event?.toolName);
