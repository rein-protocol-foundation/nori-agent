// Runs the pinned OpenClaw OpenAI-completions transport through the Router's
// provider wrapper against a local fake Magpie that issues a Gemini-style
// signed tool-call id, then checks the id against OpenClaw's own nested tool
// activity schema. Loopback only; synthetic key; no credential or channel.
import { createServer } from 'node:http';
import { streamOpenAICompletions } from '../../vendor/openclaw/packages/ai/src/providers/openai-completions.ts';
import { createNestedToolActivity } from '../../vendor/openclaw/src/sessions/nested-tool-activity.ts';
import { createRouter } from '../../plugins/rein-router/runtime.mjs';
import { resolveTranscriptPolicy } from '../../vendor/openclaw/src/agents/transcript-policy.ts';
import { sanitizeReplayToolCallIdsForStream } from '../../vendor/openclaw/src/agents/embedded-agent-runner/run/attempt-tool-call-replay-sanitization.ts';

const KEY = 'sk-magpie-key-synthetic-local-probe-00000000';
const signature = 'Q'.repeat(8200);
const signedId = `call_g3__ts${signature.length}__${signature}`;
const bodies: any[] = [];

const server = createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    bodies.push(JSON.parse(raw));
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = (delta: object, finish: string | null = null) => response.write(`data: ${JSON.stringify({
      id: `resp-${bodies.length}`, object: 'chat.completion.chunk', created: 1, model: 'fixture/general',
      choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    if (bodies.length === 1) {
      chunk({ role: 'assistant', tool_calls: [{ index: 0, id: signedId, type: 'function',
        function: { name: 'tool_call', arguments: '' } }] });
      chunk({ tool_calls: [{ index: 0, function: { arguments: '{"id":"rein_continuation","args":{"action":"status"}}' } }] });
      chunk({}, 'tool_calls');
    } else {
      chunk({ role: 'assistant', content: 'No active task.' });
      chunk({}, 'stop');
    }
    response.write(`data: ${JSON.stringify({ id: 'u', object: 'chat.completion.chunk', created: 1, model: 'fixture/general',
      choices: [], usage: { prompt_tokens: 1200, completion_tokens: 20, total_tokens: 1220 } })}\n\n`);
    response.end('data: [DONE]\n\n');
  });
});
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as { port: number }).port;
const baseUrl = `http://127.0.0.1:${port}/v1`;

const route = { id: 'general', effort: 'medium', provider: 'Synthetic', gatewayModel: 'fixture/general',
  billingSource: 'Synthetic', billingMode: 'subscription', billingVerified: true, purpose: 'Synthetic',
  contextWindow: 200000, maxTokens: 1024 };
const router = createRouter({ config: { enabled: true, gateway: { baseUrl, apiKeyEnvVar: 'REIN_TEST_GATEWAY_KEY' },
  routes: [route], defaultRoute: 'general', fallbackRoutes: [] },
  decisions: { evaluate: async () => { throw new Error('no Jev'); } }, environment: { REIN_TEST_GATEWAY_KEY: KEY } });
const wrapped = router.wrapStreamFn({ agentId: 'main', streamFn: streamOpenAICompletions as never }) as any;
const model = { id: 'general', name: 'general', api: 'openai-completions', provider: 'rein-magpie', baseUrl,
  reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 200000, maxTokens: 1024 };
const tool = { name: 'tool_call', description: 'Call a catalog tool', parameters: { type: 'object', properties: {} } };
const user = { role: 'user', content: 'Status?', timestamp: 1 };

const collect = async (stream: any) => {
  const ids: string[] = [];
  for await (const event of stream) {
    for (const message of [event.partial, event.message].filter(Boolean))
      for (const block of message.content ?? []) if (block.type === 'toolCall' && block.id) ids.push(block.id);
    if (event.toolCall?.id) ids.push(event.toolCall.id);
  }
  return { ids, final: await stream.result() };
};

const first = await collect(await wrapped(model, { messages: [user], tools: [tool] }, { apiKey: KEY, sessionId: 's1' }));
const call = first.final.content.find((block: any) => block.type === 'toolCall');
const nested = (parentToolCallId: string) => {
  try {
    createNestedToolActivity({ runId: 'run-1', scopeId: 'scope-1', afterEntryId: null, startOrder: 0,
      parentToolCallId, toolCallId: `tool_search_code:x:rein_continuation:1`, toolName: 'rein_continuation',
      input: { action: 'status' }, result: { content: [{ type: 'text', text: 'idle' }] }, isError: false,
      startedAt: 1, timestamp: 2 });
    return 'ok';
  } catch (error) { return String((error as Error).message).slice(0, 200); }
};
// The embedded runner sanitizes replayed ids before the provider wrapper sees the request.
const policy = resolveTranscriptPolicy({ modelApi: 'openai-completions', provider: 'rein-magpie', modelId: 'general', model: model as never });
const replayed = (id: string) => sanitizeReplayToolCallIdsForStream({ mode: policy.toolCallIdMode ?? 'strict',
  duplicateToolCallIdStyle: policy.duplicateToolCallIdStyle, messages: [user, { ...first.final, content: [{ ...call, id }] },
    { role: 'toolResult', toolCallId: id, toolName: 'tool_call', content: [{ type: 'text', text: '{"status":"idle"}' }],
      isError: false, timestamp: 3 }] as never });
const history = policy.sanitizeToolCallIds ? replayed(call.id) : [user, first.final];
const replayedSigned = replayed(signedId) as any[];
const second = await collect(await wrapped(model, { messages: history, tools: [tool] }, { apiKey: KEY, sessionId: 's1' }));
server.close();

const replay = bodies[1].messages;
const assistantCall = replay.find((m: any) => m.role === 'assistant')?.tool_calls?.[0];
const toolReply = replay.find((m: any) => m.role === 'tool');
console.log(JSON.stringify({
  stopReason: first.final.stopReason,
  streamedIds: [...new Set(first.ids)].map(id => id.length),
  finalIdLength: call.id.length,
  finalIdIsAlias: /^callr[0-9a-f]{32}$/.test(call.id),
  policyMode: policy.sanitizeToolCallIds ? policy.toolCallIdMode : null,
  aliasSurvivesReplaySanitizer: (history as any[])[1].content[0].id === call.id,
  signedIdSurvivesReplaySanitizer: replayedSigned[1].content[0].id === signedId,
  arguments: call.arguments,
  nestedWithAlias: nested(call.id),
  nestedWithSignedId: nested(signedId),
  replayCallIdIsSigned: assistantCall?.id === signedId,
  replayToolIdIsSigned: toolReply?.tool_call_id === signedId,
  secondText: second.final.content.find((block: any) => block.type === 'text')?.text,
}));
