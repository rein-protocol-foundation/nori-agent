// Runs entirely INSIDE the disposable namespace. No host paths, credentials or
// network. Only the parent can authorize a model request. Treat all output as data.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { once } from 'node:events';

const send = value => process.stdout.write(JSON.stringify(value) + '\n');
const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const receive = async () => JSON.parse((await input.next()).value);
const { action, task, files } = await receive();
for (const { name, text } of files) writeFileSync(name, text, { flag: 'wx' });

async function codex(task) {
  // The local Codex CLI speaks HTTP. Relay just its Responses stream to the
  // parent over stdio. There is no general network forwarding or client auth.
  let busy = false;
  const server = createServer(async (req, res) => {
    if (req.url !== '/v1/responses' || req.method !== 'POST' || busy) return res.writeHead(403).end();
    busy = true;
    try {
      let data = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        data += chunk;
        if (data.length > 1000000) throw Error();
      }
      send({ request: JSON.parse(data) });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (;;) {
        const { chunk } = await receive();
        if (!chunk) break;
        res.write(Buffer.from(chunk, 'base64'));
      }
      res.end();
    } catch { res.destroy(); }
    finally { busy = false; }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  mkdirSync('/tmp/home');
  writeFileSync('/tmp/home/config.toml', `model = "gpt-6.2-astra"
model_provider = "isolated"
model_reasoning_effort = "medium"
web_search = "disabled"
[model_providers.isolated]
name = "Isolated"
base_url = "http://127.0.0.1:${server.address().port}/v1"
wire_api = "responses"
env_key = "OPENAI_API_KEY"
`);
  const child = spawn(process.execPath, ['/acp/node_modules/@agentclientprotocol/codex-acp/dist/index.js'], {
    env: { PATH: '/acp:/usr/bin:/bin', HOME: '/tmp/home', CODEX_HOME: '/tmp/home',
      CODEX_PATH: '/codex/node_modules/.bin/codex', OPENAI_API_KEY: 'local-placeholder', LANG: 'C.UTF-8' },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let text = '', id = 0;
  const write = data => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
  async function call(method, params) {
    write({ id: ++id, method, params });
    for (;;) {
      const msg = JSON.parse((await lines.next()).value);
      if (msg.method && msg.id !== undefined) {
        write({ id: msg.id, error: { code: -32601, message: 'Client capabilities disabled' } });
      } else if (msg.method === 'session/update') {
        const update = msg.params.update;
        if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') text += update.content.text;
        if (text.length > 64000) throw Error();
      } else if (msg.id === id) {
        if (msg.error) throw Error();
        return msg.result;
      }
    }
  }
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} });
  const { sessionId } = await call('session/new', { cwd: '/work', mcpServers: [] });
  const reply = await call('session/prompt', { sessionId, prompt: [{ type: 'text', text: task }] });
  if (reply.stopReason !== 'end_turn' || !text.trim()) throw Error();
  return text;
}

const output = action === 'acp' ? await codex(task) :
  execFileSync('/usr/bin/python3', ['-I', '-c', task], { encoding: 'utf8', maxBuffer: 64000, stdio: ['ignore', 'pipe', 'ignore'] });
const result = [];
for (const name of readdirSync('.')) {
  const stat = lstatSync(name);
  if (!stat.isFile() || stat.size > 65536 || result.length >= 16) throw Error();
  result.push({ name, text: readFileSync(name, 'utf8') });
}
process.stdout.write(JSON.stringify({ output, files: result }) + '\n', () => process.exit(0));
