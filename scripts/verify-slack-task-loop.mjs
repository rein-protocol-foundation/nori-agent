import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as socketServer } from 'node:net';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, existsSync, cpSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { TASK_MEMBERSHIP_REFUSAL } from '../plugins/rein-acp/runtime.mjs';
import { root, upstream } from './runtime-env.mjs';
import { buildOpenClawFragment } from '../plugins/rein-router/policy.mjs';
import { addSplitPlugin, SCHEDULING_PLUGIN_ID } from './router-split-config.mjs';
import { selectTaskLoopModelInput as currentInput, countTaskLoopToolResults, hasTaskLoopCancellationNotice, completionCheckReply, modelCancelStep } from '../tests/fixtures/slack-task-loop-model-input.mjs';

assert.ok(existsSync(join(upstream, 'dist')), 'Parent must finish the pinned native build first; this script never installs/builds.');
const temp = mkdtempSync(join(tmpdir(), 'nori-task-loop-'));
for (const dir of ['home', 'state', 'tmp', 'workspace', 'fixture']) mkdirSync(join(temp, dir), { mode: 0o700 });
console.log(`Slack task loop synthetic evidence: ${temp}`);
const evidencePath = join(temp, 'evidence.json'), requests = [];
const evidence = () => existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath)) : {};
const tools = () => evidence().tools ?? [];
const spawned = label => tools().find(t => t.name === 'sessions_spawn' && t.params?.label === label && t.result?.details?.status === 'accepted')?.result.details;
const controlled = () => tools().filter(t => t.name === 'rein_task');
// OpenClaw 2026.9.5 has native Tasks (subagents cancel takes taskId); 2026.11.13 does not (it takes runId).
const hostTasks = () => evidence().hostTasks === true;
const nativeId = label => controlled().findLast(t => t.params?.task === spawned(label)?.runId && t.result?.details?.taskId)?.result.details.taskId;
const shortlist = 'TASK_LOOP_SHORTLIST_DATA (all data and sources synthetic):\n1. Example Public Benefit Fund — https://fund-a.example.invalid/criteria — fit: public-benefit operations; eligibility: nonprofit status unknown; priority: high.\n2. Example Civic Institute — https://institute-b.example.invalid/program — fit: civic coordination; eligibility: application cycle unknown; priority: medium.';
let closing = false;
const server = createServer(async (req, res) => {
  try {
    let raw = ''; for await (const chunk of req) raw += chunk;
    if (req.method === 'GET') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'fixture/standard' }] })); return; }
    const request = JSON.parse(raw || '{}'); assert.ok(Array.isArray(request.messages)); requests.push(request);
    const { at, tag, sourceSessionKey } = currentInput(request.messages);
    // 2026.11.13: a model-issued native cancel and its confirming rein_task call are inserted
    // between a scenario's own steps; `count` stays the scenario's own step number.
    // The pending ACP change deliberately stops before the native cancel: it checks that a pending
    // cancellation starts no replacement. The settled change issues the cancel.
    const modelCancel = modelCancelStep(request.messages, at, { insert: tag !== 'TASK_LOOP_ACP_CHANGE_PENDING' });
    const count = countTaskLoopToolResults(request.messages, at) - modelCancel.extra;
    const cancelledReport = controlled().some(t => {
      const d = t.result?.details;
      const accepted = tools().find(row => row.name === 'sessions_spawn' && row.result?.details?.runId === d?.runId);
      return d?.childSessionKey === sourceSessionKey && (request.messages.some(m =>
        JSON.stringify(m.content).includes(`CANCELLED / OLD-SCOPE REPORT for native task ${d.taskId}, run ${d.runId}.`)) ||
        hasTaskLoopCancellationNotice(request.messages, { ...d, label: accepted?.params?.label }));
    });
    let name, args, content;
    const restated = completionCheckReply(request.messages);
    const acpSpawn = (task, label) => ({ task, label, runtime: 'acp' }); // Host must supply all fixed ACP fields at both compact/canonical boundaries.
    if (restated) content = restated;
    else if (modelCancel.next) ({ name, args } = modelCancel.next);
    else if (tag === 'TASK_LOOP_RESEARCH_START') {
      if (count === 0) { name = 'sessions_spawn'; args = { task: 'TASK_LOOP_RESEARCH_CHILD\nGoal: synthetic funding/partner shortlist.\nCompletion criteria: exactly two entries, each with sources, mission fit, eligibility or explicit unknown, and contact priority; no outreach.', label: 'task-loop-research', completionTarget: 'parent', runtime: 'subagent', mode: 'run', cleanup: 'keep' }; }
      else if (count === 1) { name = 'rein_task'; args = { action: 'status', task: spawned('task-loop-research').runId }; }
      else content = `TASK_LOOP_ACCEPTED task=${nativeId('task-loop-research')} run=${spawned('task-loop-research').runId}; goal: two funding/partner candidates; criteria: sources, fit, eligibility/unknown, priority; research only.`;
    } else if (['TASK_LOOP_RESEARCH_CHANGE_START', 'TASK_LOOP_RESEARCH_STOP_START'].includes(tag)) {
      const label = tag === 'TASK_LOOP_RESEARCH_CHANGE_START' ? 'task-loop-research-change' : 'task-loop-research-stop';
      if (!count) { name = 'sessions_spawn'; args = { task: `${tag === 'TASK_LOOP_RESEARCH_CHANGE_START' ? 'TASK_LOOP_RESEARCH_CHANGE_CHILD' : 'TASK_LOOP_RESEARCH_STOP_CHILD'}\nGoal: held synthetic research.\nCompletion criteria: revised shortlist or explicit stopped report. No outreach.`, label, runtime: 'subagent', mode: 'run', cleanup: 'keep' }; }
      else if (count === 1) { name = 'rein_task'; args = { action: 'status', task: spawned(label).runId }; }
      else content = `TASK_LOOP_RESEARCH_CONTROL_ACCEPTED task=${nativeId(label)} run=${spawned(label).runId}`;
    } else if (['TASK_LOOP_RESEARCH_CHANGE_CHILD', 'TASK_LOOP_RESEARCH_STOP_CHILD'].includes(tag)) {
      while (!(tag === 'TASK_LOOP_RESEARCH_CHANGE_CHILD' ? evidence().researchControlReleased : evidence().researchStopReleased) && !closing && !res.destroyed) await new Promise(resolve => setTimeout(resolve, 25));
      content = 'TASK_LOOP_OLD_RESEARCH_RESULT: synthetic partial shortlist; no outreach performed; unknown eligibility.';
    } else if (tag === 'TASK_LOOP_RESEARCH_CHANGE') {
      if (!count) { name = 'rein_task'; args = { action: 'change', task: spawned('task-loop-research-change').runId, goal: 'TASK_LOOP_RESEARCH_REPLACEMENT', criteria: 'New synthetic two-entry shortlist; sources, fit, unknown eligibility and priority. No outreach.' }; }
      else if (count === 1) { name = 'sessions_spawn'; args = { task: controlled().findLast(t => t.params?.action === 'change')?.result?.details?.replacementTask ?? 'Unconfirmed research replacement must be blocked', label: 'task-loop-research-replacement', runtime: 'subagent', mode: 'run', cleanup: 'keep' }; }
      else if (count === 2 && spawned('task-loop-research-replacement')) { name = 'rein_task'; args = { action: 'status', task: spawned('task-loop-research-replacement').runId }; }
      else content = 'TASK_LOOP_RESEARCH_CHANGE_REPORTED: native cancellation and settlement result; new scope only if confirmed.';
    } else if (tag === 'TASK_LOOP_RESEARCH_STOP') {
      if (!count) { name = 'rein_task'; args = { action: 'stop', task: spawned('task-loop-research-stop').runId }; } else content = 'TASK_LOOP_RESEARCH_STOP_REPORTED: native cancellation result; no replacement.';
    } else if (tag === 'TASK_LOOP_RESEARCH_REPLACEMENT') content = shortlist;
    else if (tag === 'TASK_LOOP_RESEARCH_CHILD') {
      while (!evidence().researchReleased && !closing) await new Promise(resolve => setTimeout(resolve, 25));
      content = shortlist;
    } else if (tag === 'TASK_LOOP_UNRELATED_CHAT') content = 'TASK_LOOP_UNRELATED_REPLY: unrelated chat answered while research remains active.';
    else if (tag === 'TASK_LOOP_RESEARCH_STATUS') { if (!count) { name = 'rein_task'; args = { action: 'status', task: spawned('task-loop-research').runId }; } else content = 'TASK_LOOP_STATUS: native child is active; goal is the two-entry shortlist; no additional native progress detail yet.'; }
    else if (tag === 'TASK_LOOP_RESEARCH_COMPLETION') content = cancelledReport
      ? `TASK_LOOP_CANCELLED_REPORT source=${sourceSessionKey}: cancelled/old scope; partial research only, no outreach performed; cannot satisfy the revised goal.`
      : `TASK_LOOP_SHORTLIST_FINAL: checked exactly two entries; each has a source, fit, eligibility explicitly unknown, and priority. Synthetic fixture, not live research.\n${shortlist}`;
    else if (['TASK_LOOP_MIDTURN_REVOKED_READ', 'TASK_LOOP_MIDTURN_REVOKED_LIST'].includes(tag)) { if (!count) { name = tag.endsWith('LIST') ? 'sessions_list' : 'sessions_history'; args = name === 'sessions_history' ? { sessionKey: spawned('task-loop-research').childSessionKey, limit: 4 } : { limit: 4, messageLimit: 1 }; } else content = 'TASK_LOOP_MIDTURN_REFUSED'; }
    else if (tag === 'TASK_LOOP_FOREIGN_READ') { if (!count) { name = 'sessions_history'; args = { sessionKey: spawned('task-loop-research').childSessionKey, limit: 3 }; } else content = 'TASK_LOOP_SCOPE_REFUSED'; }
    else if (tag === 'TASK_LOOP_FOREIGN_STOP') { if (!count) { name = 'subagents'; args = hostTasks() ? { action: 'cancel', taskId: nativeId('task-loop-research') } : { action: 'cancel', runId: spawned('task-loop-research').runId }; } else content = 'TASK_LOOP_SCOPE_REFUSED'; }
    else if (tag === 'TASK_LOOP_FOREIGN_CHANGE') { if (!count) { name = 'sessions_send'; args = { sessionKey: spawned('task-loop-research').childSessionKey, mode: 'steer', message: 'Unauthorized changed scope' }; } else content = 'TASK_LOOP_SCOPE_REFUSED'; }
    else if (tag === 'TASK_LOOP_ACP_START' || tag === 'TASK_LOOP_ACP_FAIL_START') {
      const label = tag === 'TASK_LOOP_ACP_START' ? 'task-loop-acp-slow' : 'task-loop-acp-fail';
      if (!count) { name = 'sessions_spawn'; args = acpSpawn(`${tag === 'TASK_LOOP_ACP_START' ? 'TASK_LOOP_ACP_SLOW' : 'TASK_LOOP_ACP_FAIL'}\nGoal: bounded synthetic coding task.\nCompletion criteria: report result and validation.`, label); }
      else if (count === 1) { name = 'rein_task'; args = { action: 'status', task: spawned(label).runId }; }
      else content = `TASK_LOOP_ACP_ACCEPTED ${label} task=${nativeId(label)} run=${spawned(label).runId}`;
    } else if (['TASK_LOOP_ACP_CHANGE_PENDING', 'TASK_LOOP_ACP_CHANGE_FAILED', 'TASK_LOOP_ACP_CHANGE_SETTLED'].includes(tag)) {
      const label = tag === 'TASK_LOOP_ACP_CHANGE_FAILED' ? 'task-loop-acp-fail' : 'task-loop-acp-slow';
      if (!count) { name = 'rein_task'; args = { action: 'change', task: spawned(label).runId, goal: 'TASK_LOOP_ACP_REPLACEMENT revised bounded task', criteria: 'Report the new run result and synthetic validation; older scope cannot satisfy it.' }; }
      else if (count === 1) {
        const changed = controlled().findLast(t => t.params?.action === 'change')?.result?.details;
        name = 'sessions_spawn'; args = acpSpawn(changed?.replacementTask ?? 'Unconfirmed replacement must be blocked', tag === 'TASK_LOOP_ACP_CHANGE_FAILED' ? 'task-loop-acp-fail-replacement' : 'task-loop-acp-replacement');
      } else if (count === 2 && tag === 'TASK_LOOP_ACP_CHANGE_SETTLED') { name = 'rein_task'; args = { action: 'status', task: spawned('task-loop-acp-replacement').runId }; }
      else content = `${tag}_REPORTED: cancellation plus fresh delegation only after confirmed settlement; pending/failed cancellation starts no replacement. Synthetic partial artifact prepared; external send outcome uncertain; cancellation is not rollback.${tag === 'TASK_LOOP_ACP_CHANGE_SETTLED' ? ` Accepted run=${spawned('task-loop-acp-replacement').runId} session=${spawned('task-loop-acp-replacement').childSessionKey}; canonical task=${nativeId('task-loop-acp-replacement') ?? 'not yet available'}; replaces task=${nativeId('task-loop-acp-slow')} run=${spawned('task-loop-acp-slow').runId}; revised goal and criteria retained in the accepted native task.` : ''}`;
    } else if (tag === 'TASK_LOOP_ACP_REPLACEMENT_STATUS') {
      if (!count) { name = 'rein_task'; args = { action: 'status', task: spawned('task-loop-acp-replacement').runId }; }
      else content = `TASK_LOOP_REPLACEMENT_STATUS task=${nativeId('task-loop-acp-replacement')} run=${spawned('task-loop-acp-replacement').runId}; current native status and revised criteria observed.`;
    } else if (tag === 'TASK_LOOP_ACP_COMPLETION') {
      content = cancelledReport ? `TASK_LOOP_CANCELLED_REPORT source=${sourceSessionKey}: cancelled/old scope; synthetic partial artifact prepared; external send outcome uncertain; cancellation is not rollback. Cannot satisfy revised goal.` : `TASK_LOOP_ACP_FINAL_REPORT source=${sourceSessionKey}: native child outcome received; synthetic coding result and validation only, no claim of actual edits or deployment.`;
    }
    else content = `TASK_LOOP_ACK ${tag}`;
    const done = !name;
    const delta = done ? { role: 'assistant', content } : { role: 'assistant', tool_calls: [{ index: 0, id: `task-loop-call-${requests.length}`, type: 'function', function: { name: 'tool_call', arguments: JSON.stringify({ id: name, args }) } }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = { id: 'task-loop-fixture', object: 'chat.completion.chunk', created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason: null }] };
    res.end(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: done ? 'stop' : 'tool_calls' }] })}\n\ndata: [DONE]\n\n`);
  } catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: String(error) })); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const socket = socketServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const gatewayPort = socket.address().port; await new Promise(resolve => socket.close(resolve));
cpSync(join(root, 'workspace/skills/nori-task-loop'), join(temp, 'workspace/skills/nori-task-loop'), { recursive: true });
const fixture = join(temp, 'fixture');
writeFileSync(join(fixture, 'index.ts'), readFileSync(join(root, 'tests/fixtures/slack-task-loop.ts')));
symlinkSync(join(root, 'plugins/rein-router/node_modules'), join(fixture, 'node_modules'));
writeFileSync(join(fixture, 'package.json'), JSON.stringify({ name: '@rein/task-loop-fixture', version: '0.1.0', type: 'module', openclaw: { extensions: ['./index.ts'] } }));
writeFileSync(join(fixture, 'openclaw.plugin.json'), JSON.stringify({ id: 'task-loop-task-fixture', channels: ['slack'], activation: { onStartup: true },
  channelConfigs: { slack: { label: 'Synthetic Slack', schema: { type: 'object', additionalProperties: false, properties: { enabled: { type: 'boolean' } } } } }, configSchema: { type: 'object', properties: {}, additionalProperties: false } }));
// #264: the trusted scheduling channels belong to rein-slack-scheduling.
const { trustedSlackChannels, ...router } = { enabled: true, gateway: { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKeyEnvVar: 'TASK_LOOP_KEY' },
  routes: [{ id: 'standard', provider: 'fixture', gatewayModel: 'fixture/standard', effort: 'high', billingSource: 'synthetic', billingMode: 'subscription', billingVerified: true, purpose: 'Slack task loop loopback fixture', contextWindow: 131072, maxTokens: 2048 }], defaultRoute: 'standard',
  nativeAgentRoutes: { main: ['standard'], codex: ['standard'] }, trustedSlackChannels: [{ agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', botTokenEnvVar: 'TASK_LOOP_SLACK' }] };
const config = buildOpenClawFragment(router, join(root, 'plugins/rein-router'));
addSplitPlugin(config, SCHEDULING_PLUGIN_ID, join(root, 'plugins/rein-slack-scheduling'), { enabled: true, trustedSlackChannels });
Object.assign(config, { gateway: { mode: 'local', bind: 'loopback', port: gatewayPort, auth: { mode: 'token', token: 'task-loop-synthetic-gateway' } },
  channels: { slack: { enabled: true } }, session: { dmScope: 'per-account-channel-peer', groupScope: 'per-group' },
  // 11.13: entry `default` markers and agents.defaults.heartbeat are retired (vendor/openclaw/src/commands/doctor/shared/legacy-config-migrations.runtime.entries.ts:91-107);
  // explicit ownership + systemAgent is what Doctor materializes for the old default (src/config/legacy.default-agent-roles.ts:151).
  agents: { ownership: 'explicit', defaults: { workspace: join(temp, 'workspace'), skipBootstrap: true, systemAgent: { agentId: 'main' }, model: { primary: 'rein-magpie/standard', fallbacks: [] }, subagents: { runTimeoutSeconds: 120 }, compaction: { memoryFlush: { enabled: false } } },
    entries: { main: { sandbox: { mode: 'off' }, tools: { elevated: { enabled: false }, allow: ['rein_task', 'sessions_spawn', 'subagents', 'sessions_send', 'sessions_history', 'sessions_list', 'sessions_search', 'session_status', 'sessions', 'apply_patch', 'edit', 'exec', 'process', 'read', 'write'] } }, codex: { workspace: join(temp, 'workspace') }, 'nori-development': { sandbox: { mode: 'all' } } } },
  tools: { sessions: { visibility: 'tree' }, agentToAgent: { enabled: true, allow: ['main', 'codex'] } },
  acp: { enabled: true, backend: 'task-loop-acp-fixture', defaultAgent: 'codex', allowedAgents: ['codex'] }, memory: { search: { enabled: false } },
  bindings: [{ agentId: 'nori-development', match: { channel: 'slack', peer: { kind: 'channel', id: 'CDEV0001' } } }, { agentId: 'main', match: { channel: 'slack' } }] });
config.models.catalogRefresh = { enabled: false };
config.plugins.allow.push('task-loop-task-fixture', 'rein-acp', 'openai'); config.plugins.load.paths.unshift(fixture, join(root, 'plugins/rein-acp'));
config.plugins.entries['task-loop-task-fixture'] = { enabled: true, hooks: { allowConversationAccess: true } };
// 11.x renamed the hook grant (Doctor rule: plugins.entries.<id>.hooks.allowPromptInjection -> allowPromptModification).
config.plugins.entries['rein-acp'] = { enabled: true, hooks: { allowConversationAccess: true, allowPromptModification: true }, config: { enabled: true, taskLoop: true,
  channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1', botTokenEnvVar: 'TASK_LOOP_SLACK' }, harnessAgentId: 'codex', cwd: join(temp, 'workspace') } };
config.plugins.entries.slack = { enabled: false }; config.plugins.entries['rein-router'].hooks = { allowConversationAccess: true };
const configPath = join(temp, 'openclaw.json'); writeFileSync(configPath, JSON.stringify(config));
const rejectThread = process.argv.includes('--reject-completion-thread');
const env = { TASK_LOOP_REJECT_THREAD: rejectThread ? '1' : '0', PATH: process.env.PATH, HOME: join(temp, 'home'), TMPDIR: join(temp, 'tmp'), OPENCLAW_STATE_DIR: join(temp, 'state'), OPENCLAW_CONFIG_PATH: configPath,
  TASK_LOOP_EVIDENCE: evidencePath, TASK_LOOP_SLACK: 'xoxb-synthetic', TASK_LOOP_KEY: 'sk-magpie-key-synthetic-task-loop-000000000000', OPENCLAW_SKIP_CRON: '1', OPENCLAW_SKIP_BUNDLED_DOCTOR: '1' };
let child, log = '';
try {
  const inspection = spawnSync(process.execPath, [join(upstream, 'openclaw.mjs'), 'plugins', 'inspect', 'rein-acp', '--runtime', '--json'], { cwd: upstream, env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  writeFileSync(join(temp, 'loader.log'), inspection.stdout + inspection.stderr);
  assert.equal(inspection.status, 0, inspection.stderr || inspection.stdout);
  const loaded = JSON.parse(inspection.stdout);
  assert.equal(loaded.plugin.imported, true);
  assert.equal(loaded.diagnostics.filter(d => d.level === 'error').length, 0, JSON.stringify(loaded.diagnostics));
  assert.ok(loaded.tools.some(t => t.names.includes('rein_task')), 'actual loader must register the native task-control tool');
  child = spawn(process.execPath, [join(upstream, 'openclaw.mjs'), 'gateway', 'run', '--allow-unconfigured'], { cwd: upstream, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', data => { log += data; }); child.stderr.on('data', data => { log += data; });
  let exited = false; child.on('exit', () => { exited = true; });
  const deadline = Date.now() + 150000;
  while (!evidence().done && !evidence().error && !exited && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  const e = evidence(); assert.ok(!e.error, `${e.error}\n${log.slice(-5000)}`); assert.equal(e.done, true, log.slice(-7000));
  assert.ok(nativeId('task-loop-research')); assert.ok(spawned('task-loop-research').runId);
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_UNRELATED_CHAT' && s.text.includes('TASK_LOOP_UNRELATED_REPLY')));
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_RESEARCH_STATUS' && s.sender === 'UBOB0001'));
  assert.ok(e.sent.some(s => s.background && s.to === 'channel:CFIXTURE1' && (rejectThread ? s.threadId == null : String(s.threadId) === '1000.001') && s.text.includes('TASK_LOOP_SHORTLIST_FINAL')));
  if (rejectThread) assert.ok(e.rejectedCompletionThread === '1000.001');
  assert.ok(!requests.some(r => /^TASK_LOOP_(NONMEMBER|REVOKED)_/.test(currentInput(r.messages).tag)), 'denied requester must not reach inference');
  // #330: 2026.11.13 stores a human message at reply admission, before before_agent_run. rein-acp now refuses
  // a non-member at reply_dispatch, which ends the dispatch before that admission, so a non-member's text never
  // reaches any later model request (not even as history). Q1: the dispatch refusal reuses a confirmed membership
  // for 30 s, so Bob's first message after his revocation (inside that window) passes dispatch, is stored, and
  // is refused at before_agent_run; that refusal clears the cache, so his next messages are refused at dispatch.
  const textIn = pattern => requests.filter(r => pattern.test(JSON.stringify(r.messages))).length;
  assert.equal(textIn(/TASK_LOOP_NONMEMBER_/), 0, 'a non-member\'s text never reaches a later model request');
  assert.equal(textIn(/TASK_LOOP_REVOKED_(CHANGE|STOP)/), 0, 'after the backstop refusal, a revoked member\'s text is refused before storage');
  // The one stored message never stands alone: every later request that carries it also carries its refusal.
  const revokedRead = requests.filter(r => /TASK_LOOP_REVOKED_READ/.test(JSON.stringify(r.messages)));
  assert.ok(revokedRead.every(r => JSON.stringify(r.messages).includes(TASK_MEMBERSHIP_REFUSAL)),
    'every later request that contains the revoked member\'s stored message also contains its refusal notice');
  // In this scenario the research run is active when the revoked member writes, so the dispatch cache is bypassed
  // (a message could be steered into that run) and every revoked message is refused before storage.
  assert.equal(revokedRead.length, 0, 'with a run active the cache is bypassed, so no revoked message is stored');
  // #330: the stop cutoff's exact path. On 11.13 a direct turn's user-message write (before_message_write) carries
  // its Slack message ID and the session key, just before that turn's prompt build.
  const startWrite = (e.writes ?? []).find(w => w.messageId === 'task-loop-0-TASK_LOOP_RESEARCH_START' && /^agent:main:slack:(default:)?channel:cfixture1$/.test(w.sessionKey ?? ''));
  assert.ok(startWrite, `a direct turn's write carries its Slack ID and session key: ${JSON.stringify((e.writes ?? []).slice(0, 3))}`);
  // ...and it comes before that run's prompt build: the session's first before_prompt_build is the research run's.
  const firstBuild = (e.capabilities ?? []).filter(c => c.sessionKey === startWrite.sessionKey).sort((a, b) => a.order - b.order)[0];
  assert.ok(firstBuild && startWrite.order < firstBuild.order, `the write precedes the run's prompt build: ${JSON.stringify({ startWrite, firstBuild })}`);
  const refusals = e.sent.filter(s => /^TASK_LOOP_(NONMEMBER|REVOKED)_/.test(s.request ?? ''));
  assert.equal(refusals.length, 6, 'nonmember and revoked read/change/stop each refused');
  for (const { text } of refusals) {
    assert.ok(text.includes(TASK_MEMBERSHIP_REFUSAL));
    assert.equal(text.match(/Nori/g)?.length, 1);
  }
  const midturn = e.tools.filter(t => ['tool_call', 'dispatch_action'].includes(t.name) && ['sessions_history', 'sessions_list'].includes(t.params?.id) && t.params.args.limit === 4);
  assert.equal(midturn.length, 2); assert.ok(midturn.every(t => /membership/i.test(t.error ?? '')), JSON.stringify(midturn));
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_MIDTURN_REVOKED_READ'));
  const foreign = e.tools.filter(t => (t.name === 'sessions_history' && t.params?.limit === 3) || t.name === 'sessions_send');
  assert.ok(foreign.length >= 8); assert.ok(foreign.every(t => t.result?.details?.status === 'forbidden' || /forbidden|not allowed|outside|not visible/i.test(t.error ?? '')));
  const owner = e.ingress.find(i => i.text === 'TASK_LOOP_RESEARCH_START').sessionKey;
  const cancels = e.tools.filter(t => t.name === 'subagents' && t.params?.action === 'cancel');
  // Foreign scopes: every cancel from another session, channel, account or private conversation is refused.
  const stops = cancels.filter(t => t.sessionKey !== owner);
  assert.ok(stops.length >= 4); assert.ok(stops.every(t => t.result?.details?.status === 'forbidden'), JSON.stringify(stops));
  const researchChange = controlled().findLast(t => t.params?.action === 'change' && t.params.task === spawned('task-loop-research-change').runId)?.result?.details;
  assert.equal(researchChange?.replacementAllowed, true, JSON.stringify(researchChange));
  assert.ok(nativeId('task-loop-research-replacement'));
  assert.notEqual(spawned('task-loop-research-change').runId, spawned('task-loop-research-replacement').runId);
  assert.equal(controlled().findLast(t => t.params?.action === 'stop')?.result?.details?.settled, true);
  const slow = spawned('task-loop-acp-slow').runId, failing = spawned('task-loop-acp-fail').runId;
  const changesFor = runId => controlled().filter(t => t.params?.action === 'change' && t.params.task === runId).map(t => t.result?.details);
  const slowChanges = changesFor(slow), failChanges = changesFor(failing);
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_ACP_CHANGE_PENDING' && s.text.includes('external send outcome uncertain')));
  assert.equal(slowChanges[0]?.status, 'cancellation_pending', 'A cancelled native task projection must not imply ACP run cleanup has settled');
  assert.equal(slowChanges.at(-1)?.replacementAllowed, true, JSON.stringify(slowChanges));
  if (hostTasks()) {
    // 2026.9.5: the plugin's own cancel fails, so the change fails and nothing replaces the run.
    assert.equal(failChanges.at(-1)?.status, 'cancellation_failed', JSON.stringify(failChanges));
    assert.ok(!spawned('task-loop-acp-fail-replacement'));
    // 2026.9.5 task records carry the run's progress summary while it is still running.
    assert.match(slowChanges[0]?.partialEvidence?.progress ?? '', /external send outcome uncertain/);
    assert.equal(cancels.filter(t => t.sessionKey === owner).length, 0, 'the plugin cancels natively; the model never does');
  } else {
    // 2026.11.13: the plugin cannot cancel. Each stop/change first answers cancellation_pending with
    // model_cancel_required; the model cancels exactly that runId; the same action then confirms.
    // A running native run has no progress summary here, so partial evidence comes with the settled change.
    assert.match(slowChanges.at(-1)?.partialEvidence?.result ?? '', /external send outcome uncertain/, JSON.stringify(slowChanges));
    const modelCancels = cancels.filter(t => t.sessionKey === owner);
    for (const [label, action] of [['task-loop-research-change', 'change'], ['task-loop-research-stop', 'stop'], ['task-loop-acp-slow', 'change'], ['task-loop-acp-fail', 'change']]) {
      const runId = spawned(label).runId;
      const calls = controlled().filter(t => t.params?.action === action && t.params.task === runId).map(t => t.result?.details);
      assert.equal(calls[0]?.status, 'cancellation_pending', label); assert.equal(calls[0]?.reason, 'model_cancel_required', label);
      assert.equal(calls[0]?.replacementAllowed, false, label);
      const cancel = modelCancels.filter(t => t.params.runId === runId);
      assert.equal(cancel.length, 1, label);
      assert.deepEqual(Object.keys(cancel[0].params).sort(), ['action', 'runId'], 'the model cancels by runId only');
      assert.equal(cancel[0].result?.details?.killed, true, JSON.stringify(cancel[0].result?.details));
      assert.equal(calls.at(-1)?.settled, true, label);
    }
    // A failing ACP cancel: the backend refuses, then its cleanup ends. Observed and pinned on 2026.11.13:
    // the model's native cancel returns only after the backend turn settled (reporting the backend
    // failure), the run ends cancelled, the confirming change is settled and allows one replacement, and
    // that replacement starts only after the old backend turn settled.
    const failKey = spawned('task-loop-acp-fail').childSessionKey;
    const failCancelCall = modelCancels.find(t => t.params.runId === failing), failCancel = failCancelCall?.result?.details;
    assert.match(failCancel?.error ?? '', /settlement failed: Slack task loop synthetic cancellation failure/, JSON.stringify(failCancel));
    assert.equal(failChanges[0]?.reason, 'model_cancel_required', JSON.stringify(failChanges));
    const failConfirm = controlled().findLast(t => t.params?.action === 'change' && t.params.task === failing);
    assert.deepEqual([failConfirm?.result?.details?.status, failConfirm?.result?.details?.settled, failConfirm?.result?.details?.replacementAllowed],
      ['cancelled', true, true], JSON.stringify(failChanges));
    const failSettled = e.backend.findIndex(b => b.event === 'settled' && b.session === failKey);
    const failReplacement = spawned('task-loop-acp-fail-replacement');
    assert.ok(failReplacement, 'the settled failing-cancel change launches exactly its replacement');
    const failReplacementStart = e.backend.findIndex(b => b.event === 'start' && b.session === failReplacement.childSessionKey);
    assert.ok(failSettled >= 0 && failReplacementStart >= 0, JSON.stringify(e.backend));
    assert.ok(failSettled < failReplacementStart, 'no replacement starts before the old backend turn settled');
    const settledAt = e.backend[failSettled].at;
    assert.ok(failCancelCall.at >= settledAt && failConfirm.at >= settledAt && e.backend[failReplacementStart].at >= settledAt,
      JSON.stringify({ settledAt, cancel: failCancelCall.at, confirm: failConfirm.at, start: e.backend[failReplacementStart].at }));
    console.log(`Failing ACP cancel on 11.13: native cancel reported "${failCancel.error}" after the backend settled; ` +
      `confirmation ${failConfirm.result.details.status}/settled; replacement started ${e.backend[failReplacementStart].at - settledAt} ms after settlement.`);
    // The pending change issued no cancel, and its replacement attempt was refused.
    assert.equal(e.cancelsBeforeSettledChange, 0);
    assert.ok(requests.some(r => currentInput(r.messages).tag === 'TASK_LOOP_ACP_CHANGE_PENDING' &&
      JSON.stringify(r.messages).includes('The changed task cannot launch until native cancellation and run settlement are confirmed')));
    assert.ok(modelCancels.every(t => [spawned('task-loop-research-change').runId, spawned('task-loop-research-stop').runId, slow, failing].includes(t.params.runId)));
  }
  assert.equal(e.tools.filter(t => t.name === 'sessions_spawn' && t.params?.label === 'task-loop-acp-replacement' && t.result?.details?.status === 'accepted').length, 1);
  assert.notEqual(spawned('task-loop-acp-replacement').runId, spawned('task-loop-acp-slow').runId);
  assert.ok(nativeId('task-loop-acp-replacement'));
  assert.notEqual(nativeId('task-loop-acp-replacement'), nativeId('task-loop-acp-slow'));
  // ACP stores a summary in its native Task row; the accepted full prompt must reach
  // the native backend unchanged, including the predecessor and revised criteria.
  // Native Tasks keep the row in task_runs. Without them (later OpenClaw) the rein-acp spawn
  // ledger holds it, keyed by run id, which is also the task id there.
  // 2026.11.13 keeps an empty legacy task_runs table, so the host's native Tasks capability decides.
  const taskDb = join(temp, 'state/state/openclaw.sqlite');
  const nativeTasks = hostTasks();
  const db = new DatabaseSync(nativeTasks ? taskDb : join(temp, 'state/rein-acp/continuation.sqlite'), { readOnly: true });
  try {
    const row = db.prepare(nativeTasks ? 'SELECT task_id, owner_key, task FROM task_runs WHERE run_id = ?'
      : 'SELECT run_id AS task_id, owner_key, title AS task FROM spawns WHERE run_id = ?').get(spawned('task-loop-acp-replacement').runId);
    assert.equal(row.task_id, nativeId('task-loop-acp-replacement'));
    assert.equal(row.owner_key, e.ingress.find(i => i.text === 'TASK_LOOP_ACP_CHANGE_SETTLED').sessionKey);
    assert.ok(row.task.startsWith('Goal: TASK_LOOP_ACP_REPLACEMENT'));
  } finally { db.close(); }
  const replacementInput = e.backend.find(b => b.event === 'start' && b.session === spawned('task-loop-acp-replacement').childSessionKey)?.text;
  assert.equal(replacementInput, e.tools.find(t => t.name === 'sessions_spawn' && t.params?.label === 'task-loop-acp-replacement' && t.result?.details?.status === 'accepted').params.task);
  assert.ok(replacementInput.includes(nativeId('task-loop-acp-slow')), 'actual native backend receives predecessor scope');
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_ACP_CHANGE_SETTLED' && s.text.includes(spawned('task-loop-acp-replacement').runId) && !s.text.includes('undefined')));
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_ACP_REPLACEMENT_STATUS' && s.text.includes(nativeId('task-loop-acp-replacement')) && s.text.includes(spawned('task-loop-acp-replacement').runId)));
  assert.ok(e.backend.findIndex(b => b.event === 'settled') < e.backend.findIndex(b => b.event === 'start' && b.text.includes('User-directed replacement')));
  assert.ok(e.sent.some(s => s.request === 'TASK_LOOP_ACP_CHANGE_PENDING' && s.sender === 'UBOB0001'), 'second current shared-audience member controls the original native task');
  assert.ok(e.progress.some(p => p.phase === 'started' && String(p.requester?.threadId) === '1000.001'), 'native ACP progress retains original thread');
  assert.ok(e.sent.some(s => s.background && s.to === 'channel:CFIXTURE1' && String(s.threadId) === '1000.001' && s.text.includes('TASK_LOOP_ACP_FINAL_REPORT') && s.text.includes(spawned('task-loop-acp-replacement').childSessionKey)));
  assert.ok(!e.sent.some(s => s.text.includes('TASK_LOOP_ACP_FINAL_REPORT') && s.text.includes(spawned('task-loop-acp-slow').childSessionKey)), 'late old-scope completion cannot satisfy revised scope');
  if (!hostTasks()) {
    // 2026.11.13: the old run ends during the model's native cancel, so its completion is usually injected
    // into that same human turn instead of a standalone wake. Either way it is reported as cancelled or
    // without a result, never as the revised goal's result.
    const oldKey = spawned('task-loop-acp-slow').childSessionKey;
    const standalone = e.sent.some(s => s.background && s.text.includes('TASK_LOOP_CANCELLED_REPORT') && s.text.includes(oldKey));
    const coalesced = requests.some(r => currentInput(r.messages).tag === 'TASK_LOOP_ACP_CHANGE_SETTLED' && r.messages.some(m => m.role === 'user' &&
      JSON.stringify(m.content).includes(`session_key: ${oldKey}`) && /status: (ended without a result|cancelled)/.test(JSON.stringify(m.content))));
    assert.ok(standalone || coalesced, 'the cancelled ACP run reaches the parent as a cancelled/old-scope completion');
  }
  const initial = e.ingress.find(i => i.text === 'TASK_LOOP_RESEARCH_START'), unrelated = e.ingress.find(i => i.text === 'TASK_LOOP_UNRELATED_CHAT');
  assert.equal(initial.sessionKey, unrelated.sessionKey); assert.notEqual(initial.thread, unrelated.thread);
  for (const t of e.tools.filter(t => t.name === 'sessions_spawn' && t.params?.runtime === 'acp' && t.result?.details?.status === 'accepted')) {
    assert.equal(t.params.agentId, 'codex'); assert.equal(t.params.cwd, join(temp, 'workspace'));
    assert.equal(t.params.mode, 'run'); assert.equal(t.params.thread, false); assert.equal(t.params.streamTo, 'parent');
  }
  const originalRun = e.runs.find(r => r.sessionKey === spawned('task-loop-research-change').childSessionKey), newRun = e.runs.find(r => r.sessionKey === spawned('task-loop-research-replacement').childSessionKey);
  assert.ok(originalRun.modelProvider); assert.equal(originalRun.modelProvider, newRun.modelProvider); assert.equal(originalRun.modelId, newRun.modelId);
  assert.ok(e.capabilities.find(r => r.runId === originalRun.runId)?.tools.includes('exec'));
  assert.deepEqual(e.capabilities.find(r => r.runId === originalRun.runId)?.tools, e.capabilities.find(r => r.runId === newRun.runId)?.tools);
  for (const label of ['task-loop-research-change', 'task-loop-research-stop', 'task-loop-acp-slow']) assert.ok(e.runs.filter(r => r.provenance?.sourceSessionKey === spawned(label).childSessionKey).length <= 1, 'cancelled native completion must not be converted into delivery retries');
  console.log('PASS: real pinned loader/Gateway/native tasks, shared audience and foreign-scope denials, unrelated chat, shortlist delivered to the expected Slack destination, ACP pending/settled/failed cancellation and new actual replacement run. All transport/model/research/ACP data synthetic; live acceptance pending.');
} finally {
  closing = true;
  if (child) { const stopped = new Promise(resolve => child.once('exit', resolve)); try { process.kill(-child.pid, 'SIGTERM'); } catch {} await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 4000))]); try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
  writeFileSync(join(temp, 'gateway.log'), log); writeFileSync(join(temp, 'model-requests.json'), JSON.stringify(requests));
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
}
