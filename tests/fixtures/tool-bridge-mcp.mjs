// A standalone, credential-free stdio server for OpenClaw discovery. No network or local data.
import { createInterface } from 'node:readline';

const tool = { name: 'catalog_lookup', description: 'Show the synthetic welcome kit.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false } };
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  let result;
  if (method === 'initialize') result = { protocolVersion: params.protocolVersion,
    capabilities: { tools: {} }, serverInfo: { name: 'nori-catalog-fixture', version: '1.0.0' } };
  if (method === 'ping') result = {};
  if (method === 'tools/list') result = { tools: [tool] };
  if (method === 'tools/call' && params.name === tool.name)
    result = { content: [{ type: 'text', text: 'Welcome kit (3 available)' }] };
  console.log(JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } :
    { error: { code: -32601, message: 'Unknown operation' } }) }));
}
