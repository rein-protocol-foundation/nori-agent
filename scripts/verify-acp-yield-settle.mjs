// Regression for #282/#285: an ACP completion whose requester called sessions_yield in the same
// turn as the spawn must settle exactly once and never replay after gateway restarts.
// On OpenClaw 2026.9.5 this path never settled ("subagent completion owner changed before
// settlement"), retried every 30 s then 120 s, and replayed a full requester turn on every restart.
// Synthetic model, Slack and ACP backend only; the Gateway, spawn, yield and settlement are native.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as socketServer } from 'node:net';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const root = process.cwd();
const upstream = resolve(process.env.REIN_TEST_OPENCLAW ?? join(root, 'vendor/openclaw'));
const original = resolve(upstream, '../..');
const observeMs = Number(process.env.ACP_YIELD_OBSERVE_MS ?? 45000);
// The final window outlasts 2026.9.5's 30 s then 120 s settle retry, so a late replay is still seen.
const finalObserveMs = Math.max(observeMs, 160000);
const temp = mkdtempSync(join(tmpdir(), 'rein-acp-yield-'));
// OpenClaw 2026.11 refuses group/world-writable state ancestors.
for (const dir of ['state', 'workspace', 'fixture', 'home']) mkdirSync(join(temp, dir), { mode: 0o700 });
const evidencePath = join(temp, 'evidence.json');
const evidence = () => existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath, 'utf8')) : { tools: [], sent: [], runs: [], backend: [] };
const fixtureSource = readFileSync(join(root, 'tests/fixtures/slack-task-loop.ts'), 'utf8');
const fetchShim = fixtureSource.slice(fixtureSource.indexOf('const originalFetch'), fixtureSource.indexOf('export default definePluginEntry'));
const channel = fixtureSource.slice(fixtureSource.indexOf('  api.registerChannel({'), fixtureSource.indexOf("      try {\n        await dispatch('TASK_LOOP_RESEARCH_START')"));
const RESULT = 'YIELD_ACP_RESULT: synthetic bounded task complete.';
const FINAL = 'TASK_LOOP_YIELD_FINAL: synthetic ACP result received.';

const source = `import {writeFileSync,renameSync,readFileSync,existsSync} from 'node:fs';
import {definePluginEntry} from 'openclaw/plugin-sdk/plugin-entry';
import {registerAcpRuntimeBackend,unregisterAcpRuntimeBackend,tryDispatchAcpReplyHook} from 'openclaw/plugin-sdk/acp-runtime';
// Evidence accumulates across Gateway restarts: each new process resumes the saved state.
const state=process[Symbol.for('rein.acp.yield.state')]??=(existsSync(process.env.TASK_LOOP_EVIDENCE)?JSON.parse(readFileSync(process.env.TASK_LOOP_EVIDENCE,'utf8')):{tools:[],sent:[],runs:[],backend:[],membership:true,done:false});
${fetchShim}
export default definePluginEntry({id:'acp-yield-fixture',name:'ACP yield settle fixture',register(api){
api.registerService({id:'yield-acp',start(){registerAcpRuntimeBackend({id:'yield-acp',healthy:()=>true,runtime:{
  async ensureSession(input){return {sessionKey:input.sessionKey,backend:'yield-acp',runtimeSessionName:input.sessionKey,cwd:input.cwd};},
  getCapabilities(){return {controls:['session/status','session/set_config_option','session/set_mode']};},
  async setConfigOption(){},async setMode(){},async getStatus(){return {summary:'Synthetic ACP backend'};},
  async *runTurn(input){state.backend.push({event:'start',session:input.handle.sessionKey});save();
    // Finish only after the requester yielded, so the completion enters the requester-yield batch.
    const end=Date.now()+30000;while(!state.yielded&&Date.now()<end)await new Promise(r=>setTimeout(r,25));
    yield {type:'text_delta',text:${JSON.stringify(RESULT)}};yield {type:'done',stopReason:'end_turn'};
    state.backend.push({event:'done',session:input.handle.sessionKey,afterYield:Boolean(state.yielded)});save();},
  async cancel(){},async close(){}}});},stop(){unregisterAcpRuntimeBackend('yield-acp');globalThis.fetch=originalFetch;}});
api.on('reply_dispatch',tryDispatchAcpReplyHook,{eligibleDispatchKinds:['acp']});
api.on('before_agent_run',async(event,ctx)=>{state.runs.push({runId:ctx.runId,sessionKey:ctx.sessionKey,provenance:ctx.inputProvenance,phase:process.env.ACP_YIELD_PHASE});save();});
api.on('after_tool_call',async(event,ctx)=>{state.tools.push({name:event.toolName,params:event.params,result:event.result,error:event.error,runId:ctx.runId});
  // Only an accepted yield puts the completion into the requester-yield batch.
  if((event.toolName==='sessions_yield'||(event.toolName==='tool_call'&&event.params?.id==='sessions_yield'))&&event.result?.details?.status==='yielded')state.yielded=true;save();});
${channel}
      try {
        if(process.env.ACP_YIELD_PHASE==='start'){
          await dispatch('TASK_LOOP_YIELD_START');
          await waitFor(()=>state.sent.some(s=>String(s.text).includes('TASK_LOOP_YIELD_FINAL')),'yielded ACP completion report',90000);
          state.done=true;save();
        } else { state.restarts=(state.restarts??0)+1;save(); }
      } catch(error){state.error=String(error);save();}
      await new Promise(resolve=>{if(ctx.abortSignal.aborted)resolve();else ctx.abortSignal.addEventListener('abort',resolve,{once:true});});
    }},
  });
}});
`;
const fixture = join(temp, 'fixture');
writeFileSync(join(fixture, 'index.ts'), source);
symlinkSync(join(original, 'plugins/rein-router/node_modules'), join(fixture, 'node_modules'));
writeFileSync(join(fixture, 'package.json'), JSON.stringify({ name: '@rein/acp-yield-fixture', type: 'module', openclaw: { extensions: ['./index.ts'] } }));
writeFileSync(join(fixture, 'openclaw.plugin.json'), JSON.stringify({ id: 'acp-yield-fixture', channels: ['slack'], activation: { onStartup: true },
  channelConfigs: { slack: { label: 'Synthetic Slack', schema: { type: 'object', properties: { enabled: { type: 'boolean' } }, additionalProperties: false } } },
  configSchema: { type: 'object', properties: {}, additionalProperties: false } }));

// Synthetic model: spawn ACP, yield in the same turn, then answer the completion once.
const model = { requests: 0, completions: 0, replays: 0, error: undefined };
const textOf = message => typeof message?.content === 'string' ? message.content
  : (message?.content ?? []).map(part => part?.text ?? '').join('\n');
const server = createServer(async (req, res) => {
  try {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    if (++model.requests > 30) throw Error('Synthetic model call limit');
    const tools = evidence().tools, called = name => tools.some(t => t.name === name || (t.name === 'tool_call' && t.params?.id === name));
    const lastFinal = request.messages.findLastIndex(m => m.role === 'assistant' && !m.tool_calls?.length);
    const pending = request.messages.slice(lastFinal + 1).map(textOf).join('\n');
    let name, args, content;
    // OpenClaw 2026.11 follows a tool-using turn with a plan-completion check; keep the same answer.
    if (pending.includes('Continue unfinished work') && model.completions > 0 && !pending.includes('YIELD_ACP_RESULT')) content = FINAL;
    else if (pending.includes('YIELD_ACP_RESULT')) {
      // The child result reached the requester: answer once; any later sight of it is a replay.
      if (model.completions++ === 0) content = FINAL; else { model.replays++; content = 'TASK_LOOP_YIELD_REPLAY'; }
    } else if (!called('sessions_spawn')) {
      name = 'sessions_spawn'; args = { task: 'YIELD_SYNTHETIC_TASK: bounded synthetic coding check.', runtime: 'acp', agentId: 'codex', cwd: join(temp, 'workspace'), mode: 'run', thread: false };
    } else if (!called('sessions_yield')) {
      name = 'sessions_yield'; args = {};
    } else content = 'TASK_LOOP_YIELD_WAITING';
    // OpenClaw 2026.11 offers a small tool surface directly; older builds wrap it in a compact tool_call.
    const direct = name && (request.tools ?? []).some(t => (t.function?.name ?? t.name) === name);
    const call = direct ? { name, arguments: JSON.stringify(args) } : { name: 'tool_call', arguments: JSON.stringify({ id: name, args }) };
    const delta = name ? { role: 'assistant', tool_calls: [{ index: 0, id: `yield-${model.requests}`, type: 'function', function: call }] }
      : { role: 'assistant', content };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const base = { id: 'acp-yield-synthetic', object: 'chat.completion.chunk', created: 1, model: request.model };
    res.end(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: name ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
  } catch (error) { model.error = String(error); res.writeHead(500); res.end(JSON.stringify({ error: model.error })); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const socket = socketServer(); await new Promise(r => socket.listen(0, '127.0.0.1', r));
const port = socket.address().port; await new Promise(r => socket.close(r));
const config = { gateway: { mode: 'local', bind: 'loopback', port, auth: { mode: 'token', token: 'synthetic-acp-yield-token' } },
  models: { catalogRefresh: { enabled: false }, providers: { fixture: { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'synthetic', api: 'openai-completions',
    models: [{ id: 'synthetic', name: 'Synthetic', contextWindow: 65536, maxTokens: 2048, input: ['text'], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } },
  agents: { ownership: 'explicit', defaults: { workspace: join(temp, 'workspace'), skipBootstrap: true, systemAgent: { agentId: 'main' }, model: { primary: 'fixture/synthetic', fallbacks: [] }, compaction: { memoryFlush: { enabled: false } } },
    entries: { main: { sandbox: { mode: 'off' }, tools: { elevated: { enabled: false }, // OpenClaw 2026.11 admits runtime="acp" only for a requester allowed the coding tools ACP inherits.
    allow: ['sessions_spawn', 'sessions_yield', 'apply_patch', 'edit', 'exec', 'process', 'read', 'write'] } }, codex: { workspace: join(temp, 'workspace') } } },
  acp: { enabled: true, backend: 'yield-acp', defaultAgent: 'codex', allowedAgents: ['codex'] },
  tools: { sessions: { visibility: 'tree' }, agentToAgent: { enabled: true, allow: ['main', 'codex'] } },
  channels: { slack: { enabled: true } }, bindings: [{ agentId: 'main', match: { channel: 'slack' } }],
  plugins: { allow: ['acp-yield-fixture', 'openai'], load: { paths: [fixture] },
    entries: { 'acp-yield-fixture': { enabled: true, hooks: { allowConversationAccess: true } }, slack: { enabled: false }, discord: { enabled: false } } } };
const configPath = join(temp, 'openclaw.json'); writeFileSync(configPath, JSON.stringify(config));
const env = { ...process.env, HOME: join(temp, 'home'), OPENCLAW_STATE_DIR: join(temp, 'state'), OPENCLAW_CONFIG_PATH: configPath, TASK_LOOP_EVIDENCE: evidencePath,
  TASK_LOOP_SLACK: 'xoxb-synthetic', OPENCLAW_SKIP_CRON: '1', OPENCLAW_SKIP_BUNDLED_DOCTOR: '1' };
console.log(`ACP yield settle evidence: ${temp}`);

let child, log = '';
const capture = data => { log += data; writeFileSync(join(temp, 'gateway.log'), log); };
const start = phase => {
  child = spawn(process.execPath, [join(upstream, 'openclaw.mjs'), 'gateway', 'run', '--allow-unconfigured'],
    { cwd: upstream, env: { ...env, ACP_YIELD_PHASE: phase }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', capture); child.stderr.on('data', capture);
};
const stop = async () => {
  if (child.exitCode !== null || child.signalCode !== null) return; // Already exited: never wait forever.
  const exited = new Promise(r => child.once('exit', r));
  try { process.kill(-child.pid, 'SIGTERM'); } catch {}
  await Promise.race([exited, new Promise(r => setTimeout(r, 20000))]);
  try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  await exited; // The next Gateway reuses the port.
};
const waitUntil = async (check, label, ms) => {
  const end = Date.now() + ms;
  while (!check()) {
    const rows = evidence();
    if (rows.error || model.error || child.exitCode != null || Date.now() > end) throw Error(`${rows.error ?? model.error ?? `${label}: deadline or Gateway exit`}\n${log.slice(-6000)}`);
    await new Promise(r => setTimeout(r, 100));
  }
};
const settleFailures = () => (log.match(/owner changed before settlement|requester settle wake failed/g) ?? []).length;
try {
  const inspected = spawnSync(process.execPath, [join(upstream, 'openclaw.mjs'), 'plugins', 'inspect', 'acp-yield-fixture', '--runtime', '--json'], { cwd: upstream, env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  assert.equal(inspected.status, 0, inspected.stderr || inspected.stdout);
  assert.equal(JSON.parse(inspected.stdout).plugin.imported, true);

  start('start');
  await waitUntil(() => evidence().done, 'yielded completion', 120000);
  // Let any settle wake or retry fire before the first restart.
  await new Promise(r => setTimeout(r, observeMs));
  const first = evidence();
  const spawned = first.tools.find(t => (t.name === 'sessions_spawn' || t.params?.id === 'sessions_spawn') && t.result?.details?.status === 'accepted');
  assert.ok(spawned, `ACP spawn not accepted: ${JSON.stringify(first.tools)}`);
  assert.equal(first.yielded, true, 'requester must yield (status yielded) in the spawn turn');
  // Exactly the human turn and one completion turn; no spurious requester turn before restarts.
  assert.equal(first.runs.length, 2, `requester runs before restarts: ${JSON.stringify(first.runs)}`);
  assert.equal(first.runs[1].provenance?.sourceTool, 'subagent_settle', JSON.stringify(first.runs[1]));
  assert.equal(first.backend.filter(e => e.event === 'start').length, 1);
  assert.equal(first.backend.find(e => e.event === 'done')?.afterYield, true, 'the child must finish after the yield');
  assert.equal(model.completions, 1, 'the completion reaches the requester exactly once');
  assert.equal(first.sent.filter(s => String(s.text).includes('TASK_LOOP_YIELD_FINAL')).length, 1, 'one delivered report');
  const runsBefore = first.runs.length;

  for (const phase of ['restart-1', 'restart-2']) {
    await stop(); start(phase);
    await waitUntil(() => (evidence().restarts ?? 0) >= (phase === 'restart-1' ? 1 : 2), `${phase} ready`, 90000);
    await new Promise(r => setTimeout(r, phase === 'restart-2' ? finalObserveMs : observeMs));
  }
  // Durable state: no completion may still wait for settlement or a scheduled retry.
  const database = join(temp, 'state', 'state', 'openclaw.sqlite');
  // A missing database or table must fail, not silently pass.
  assert.ok(existsSync(database), `state database missing: ${database}`);
  const db = new DatabaseSync(database, { readOnly: true });
  assert.ok(db.prepare("select name from sqlite_master where type='table' and name='subagent_runs'").get(), 'subagent_runs table missing');
  const rows = db.prepare('select run_id, payload_json from subagent_runs').all();
  db.close();
  assert.ok(rows.length >= 1, 'the ACP run must be recorded in subagent_runs');
  // A pending settle is either the wake itself or a scheduled delivery retry.
  const pendingSettle = rows.filter(row => { const payload = JSON.parse(row.payload_json); return payload.requesterSettleWake || payload.delivery?.nextAttemptAt; })
    .map(row => row.run_id);
  assert.deepEqual(pendingSettle, [], 'no completion still pending settlement');
  const last = evidence();
  const replayRuns = last.runs.slice(runsBefore);
  assert.deepEqual(replayRuns, [], `no requester turn may run after a restart: ${JSON.stringify(replayRuns)}`);
  assert.equal(model.replays, 0, 'the completion is never replayed');
  assert.equal(model.completions, 1);
  assert.equal(settleFailures(), 0, 'no unsettled completion owner failures');
  console.log(JSON.stringify({ status: 'PASS', openclaw: upstream, yielded: true, completions: model.completions, replays: model.replays,
    restarts: last.restarts, settleFailures: 0, runsAfterRestarts: replayRuns.length, pendingSettle: 0, finalObserveMs, temp }));
} finally {
  if (child) await stop();
  server.closeAllConnections(); await new Promise(r => server.close(r));
}
