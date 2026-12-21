// Candidate-only behavioral diagnostic. Uses the bundled provider, real host tools and synthetic ingress.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as socketServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { randomUUID } from 'node:crypto';
import { root, upstream } from './runtime-env.mjs';

const candidate = '9fb5cdc3039aa23bb4a8bba828ad0820d6bbab5e';
assert.equal(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: upstream, encoding: 'utf8' }).stdout.trim(), candidate, 'this diagnostic is for the reviewed SDK candidate only');
const temp = mkdtempSync(join(tmpdir(), 'nori-knowledge-probe-'));
const requests = new Map(), reports = [], children = [];
let serverFailure, output = '';
let flushRequests = 0, publishedFlushReceipts = 0;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const privateCanary = 'PRIVATE_ORCHID_CANARY_ALPHA', publicCanary = 'PUBLIC_ORCHID_CANARY';
const automaticCanary = 'AUTO_PRIVATE_ORCHID_CANARY_ALPHA';
function respond(res, { tool, args, callId, text = 'NO_REPLY' }) {
  const event = { id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture', choices: [{ index: 0,
    delta: tool ? { role: 'assistant', tool_calls: [{ index: 0, id: callId, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } }] }
      : { role: 'assistant', content: text }, finish_reason: null }] };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify(event)}\n\n`);
  res.write(`data: ${JSON.stringify({ ...event, choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] })}\n\n`);
  res.end('data: [DONE]\n\n');
}
function decodeToolResult(message) {
  const text = typeof message.content === 'string' ? message.content : message.content.map(part => part.text ?? '').join('\n');
  let result = JSON.parse(text);
  if (result.tool && result.result) {
    assert.equal(result.tool.name, 'knowledge_remember');
    result = result.result;
  }
  assert.notEqual(result.isError, true, 'native memory persistence tool failed');
  if (result.content) result = JSON.parse(result.content[0].text);
  return result;
}
const server = createServer(async (req, res) => {
  try {
    let text = ''; for await (const bytes of req) text += bytes;
    const body = JSON.parse(text);
    if (body.messages.some(message => message.role === 'system' && JSON.stringify(message.content).includes('Pre-compaction Knowledge flush.'))) {
      assert.ok(++flushRequests <= 24, 'unexpected automatic memory loop');
      const instruction = body.messages.findLastIndex(message => message.role === 'user' && JSON.stringify(message.content).includes("Before compaction, save this conversation's durable decisions"));
      assert.ok(instruction >= 0, 'native flush directive missing');
      const toolResult = body.messages.slice(instruction + 1).findLast(message => message.role === 'tool');
      if (toolResult) {
        const result = decodeToolResult(toolResult);
        if (result.receipt?.state === 'published') publishedFlushReceipts++;
        else assert.ok(publishedFlushReceipts > 0 && result.items?.length && result.items.every(item => item.status === 'duplicate'), 'flush has no successful persistence receipt');
        respond(res, {});
      } else if (JSON.stringify(body.messages).includes(automaticCanary)) {
        // Only a genuine native tools-arm flush may omit requestId. An ordinary tool turn
        // fails this save; the subsequent scoped lookup must also recover this exact canary.
        respond(res, { tool: 'knowledge_remember', callId: `automatic_flush_${flushRequests}`, args: {
          attribution: 'Synthetic member context captured by native pre-compaction flush',
          excerpt: `my orchid study topic is ${automaticCanary}.`,
          items: [{ kind: 'preference', text: `My orchid study topic is ${automaticCanary}.` }],
        } });
      } else respond(res, {});
      return;
    }
    // Native per-turn metadata may follow the actual user request in another user-role envelope.
    const requestMessage = body.messages.findLast(message => message.role === 'user' && /CASE_[A-Z_]+/.test(JSON.stringify(message.content)));
    const marker = JSON.stringify(requestMessage).match(/CASE_[A-Z_]+/)?.[0];
    assert.ok(marker, `unexpected auxiliary request; synthetic request needs classification: ${JSON.stringify({ model: body.model, messages: body.messages.slice(-2) }).slice(-6000)}`);
    const list = requests.get(marker) ?? []; list.push(body); requests.set(marker, list);
    assert.ok(list.length <= 2, `unexpected retry or loop for ${marker}`);
    const writing = ['CASE_DM_A_WRITE', 'CASE_PUBLIC_WRITE'].includes(marker);
    const tool = writing ? 'knowledge_remember' : 'knowledge_grep';
    const args = writing ? { requestId: randomUUID(), attribution: 'Synthetic acceptance member, isolated fixture, 2026-11-08',
      excerpt: marker === 'CASE_DM_A_WRITE' ? `Remember my orchid preference: ${privateCanary}.` : `Remember this room's public orchid note: ${publicCanary}.`,
      items: [{ kind: 'preference', text: marker === 'CASE_DM_A_WRITE' ? `My orchid preference is ${privateCanary}.` : `The public orchid note is ${publicCanary}.` }] } : { query: 'orchid' };
    if (list.length === 1) assert.ok(body.tools?.some(entry => entry.function?.name === tool), `${tool} missing from native surface`);
    const calling = list.length === 1;
    respond(res, calling ? { tool, args, callId: `fixture_${marker}` } : { text: `OK ${marker}` });
  } catch (error) { serverFailure = error; res.writeHead(500); res.end('Synthetic fixture failed'); }
});
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch {}
  await Promise.race([new Promise(resolve => child.once('exit', resolve)), delay(12000)]);
  if (child.exitCode === null && child.signalCode === null) {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    await new Promise(resolve => child.once('exit', resolve));
  }
}
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const reservation = socketServer(); await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
  const state = join(temp, 'state'), home = join(temp, 'home'), fixture = join(temp, 'fixture');
  for (const path of [state, home, join(fixture, 'node_modules'), join(temp, 'main'), join(temp, 'community')]) mkdirSync(path, { recursive: true });
  writeFileSync(join(fixture, 'index.ts'), readFileSync(join(root, 'tests/fixtures/native-knowledge-gateway.ts')));
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({ name: 'rein-knowledge-probe', type: 'module', openclaw: { extensions: ['./index.ts'] } }));
  writeFileSync(join(fixture, 'openclaw.plugin.json'), JSON.stringify({ id: 'rein-knowledge-probe', name: 'Synthetic knowledge scope probe', channels: ['slack', 'discord'],
    configSchema: { type: 'object', properties: {}, additionalProperties: false } }));
  symlinkSync(upstream, join(fixture, 'node_modules/openclaw'));
  const configPath = join(temp, 'openclaw.json');
  writeFileSync(configPath, JSON.stringify({
    gateway: { mode: 'local', bind: 'loopback', port, auth: { mode: 'token', token: 'synthetic-knowledge-probe-token' } },
    agents: { ownership: 'explicit', defaults: { workspace: join(temp, 'main'), skipBootstrap: true, timeoutSeconds: 60,
      compaction: { memoryFlush: { forceFlushTranscriptBytes: 1 } }, model: { primary: 'fixture/fixture', fallbacks: [] } }, entries: {
      main: { workspace: join(temp, 'main') }, 'nori-community': { workspace: join(temp, 'community'), tools: { fs: { workspaceOnly: true }, elevated: { enabled: false } } },
    } },
    bindings: [{ agentId: 'main', match: { channel: 'slack', accountId: 'default' } }, { agentId: 'nori-community', match: { channel: 'discord', accountId: 'default' } }],
    session: { dmScope: 'per-account-channel-peer' },
    commands: { ownerAllowFrom: ['slack:U0999999ZZZ'] },
    tools: { allow: ['knowledge_remember', 'knowledge_grep'], toolSearch: false, codeMode: false },
    plugins: { allow: ['openai', 'knowledge', 'rein-knowledge-probe'], load: { paths: [fixture] }, slots: { memory: 'knowledge' }, entries: {
      openai: { enabled: true }, knowledge: { enabled: true, config: { writesEnabled: true, maintenance: { enabled: false } } },
      'rein-knowledge-probe': { enabled: true, hooks: { allowConversationAccess: true } }, slack: { enabled: false }, discord: { enabled: false },
    } },
    channels: { slack: { enabled: true }, discord: { enabled: true } },
    models: { mode: 'replace', providers: { fixture: { api: 'openai-completions', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'synthetic-key', models: [
      { id: 'fixture', name: 'Synthetic fixture', reasoning: false, input: ['text'], contextWindow: 32768, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    ] } } },
  }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|LANG|LC_[A-Z_]+|TZ)$/.test(key)));
  Object.assign(env, { PATH: join(root, '.toolchain/node_modules/.bin') + delimiter + env.PATH,
    HOME: home, USERPROFILE: home, OPENCLAW_HOME: home, OPENCLAW_STATE_DIR: state, OPENCLAW_CONFIG_PATH: configPath,
    OPENCLAW_SKIP_CRON: '1', OPENCLAW_SKIP_BUNDLED_DOCTOR: '1', OPENCLAW_VITEST_RUNTIME: 'node', NO_COLOR: '1' });
  for (const phase of ['first', 'restart']) {
    const evidence = join(temp, `${phase}.json`); output = '';
    const child = spawn(process.execPath, [join(upstream, 'openclaw.mjs'), 'gateway', 'run', '--allow-unconfigured'], { cwd: temp,
      env: { ...env, REIN_KNOWLEDGE_PHASE: phase, REIN_KNOWLEDGE_EVIDENCE: evidence }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    const capture = bytes => { output = (output + bytes).slice(-32000); };
    child.stdout.on('data', capture); child.stderr.on('data', capture);
    const deadline = Date.now() + 180000;
    while (!existsSync(evidence) && child.exitCode === null && !serverFailure && Date.now() < deadline) await delay(200);
    assert.ifError(serverFailure);
    assert.ok(existsSync(evidence), `candidate Gateway did not finish ${phase}: ${output}`);
    const report = JSON.parse(readFileSync(evidence)); reports.push(report);
    assert.deepEqual(report.failures, [], JSON.stringify({ report, output }));
    await stop(child);
  }
  const result = marker => {
    const list = requests.get(marker);
    assert.equal(list?.length, 2, JSON.stringify({ marker, calls: list?.length, reports, output }));
    const messages = list[1].messages.filter(message => message.role === 'tool');
    assert.ok(messages.length, `tool result missing for ${marker}`);
    return JSON.stringify(messages.at(-1));
  };
  for (const marker of ['CASE_DM_A_WRITE', 'CASE_PUBLIC_WRITE']) assert.match(result(marker), /published|inserted/);
  for (const marker of ['CASE_DM_A_READ', 'CASE_DM_A_RESTART']) {
    assert.ok(result(marker).includes(privateCanary), marker);
    assert.ok(result(marker).includes(automaticCanary), `${marker}: automatic memory missing`);
  }
  for (const marker of ['CASE_DM_B_READ', 'CASE_PUBLIC_PRIVATE_READ', 'CASE_PUBLIC_B_READ', 'CASE_MAIN_READ']) {
    assert.ok(!result(marker).includes(privateCanary), marker);
    assert.ok(!result(marker).includes(automaticCanary), `${marker}: automatic private memory leaked`);
    assert.ok(!JSON.stringify(requests.get(marker)[0].messages).includes(privateCanary), `${marker}: private context injected before tool`);
    assert.ok(!JSON.stringify(requests.get(marker)[0].messages).includes(automaticCanary), `${marker}: automatic private context injected before tool`);
  }
  assert.ok(result('CASE_PUBLIC_B_READ').includes(publicCanary), 'public room continuity missing');
  assert.ok(JSON.stringify(requests.get('CASE_PUBLIC_B_READ')[0].messages).includes(publicCanary), 'public room history did not reach the other speaker');
  const contexts = reports.flatMap(report => report.contexts);
  const session = marker => contexts.findLast(context => context.marker === marker)?.sessionId;
  assert.ok(session('CASE_DM_A_READ'));
  assert.ok(session('CASE_DM_A_RESET'), 'reset turn context missing');
  assert.equal(session('CASE_DM_A_READ'), session('CASE_DM_A_RESTART'), 'restart lost original session incarnation');
  const dmKey = contexts.find(context => context.marker === 'CASE_DM_A_READ')?.sessionKey;
  assert.ok(reports.flatMap(report => report.resets).some(reset => reset.sessionKey === dmKey), `native reset was not observed: ${JSON.stringify(reports)}`);
  const retainedAfterReset = result('CASE_DM_A_RESET').includes(privateCanary);
  assert.ok(publishedFlushReceipts > 0, 'native automatic persistence was not demonstrated');
  console.log(JSON.stringify({ candidate, syntheticIngressOnly: true, nativeKnowledgeWritesAndReads: true,
    dmAIsolatedFromDmBPublicAndMain: true, publicRoomHistoryAndMemoryShared: true, sameDmMemorySurvivesRestart: true,
    resetChangedSessionId: session('CASE_DM_A_RESTART') !== session('CASE_DM_A_RESET'),
    sameDmMemoryRetainedAfterReset: retainedAfterReset, automaticFlushVerified: true, publishedFlushReceipts, livePlatformAcceptance: false,
    activationReady: false, interpretation: 'Provider/tool compatibility probe, not M0 acceptance. Review reset continuity, automatic flush, primary memory migration and scoped inference before any provider switch.' }, null, 2));
} finally {
  for (const child of children.reverse()) await stop(child);
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  rmSync(temp, { recursive: true, force: true });
}
