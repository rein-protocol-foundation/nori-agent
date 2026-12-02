// OpenClaw 2026.11.13 restart-resume turns pass two independent before_agent_run gates:
// rein-router's hold (#334, priority 300: budget-stopped or operator-braked sessions) and
// rein-acp's wake context cap (#328, priority 200: oversized context). Both must take effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRestartResumeHolds, isRestartResume as routerIsRestartResume } from '../plugins/rein-router/restart-resume-holds.mjs';
import { createWakeGuard, isRestartResume as acpIsRestartResume } from '../plugins/rein-acp/wake-guard.mjs';

const owner = 'agent:main:slack:channel:c0c4l0yn814:thread:1.001';
const restart = (sessionKey = owner) => ({ agentId: 'main', sessionKey, runId: `resume-${Math.random()}`,
  inputProvenance: { kind: 'internal_system', sourceTool: 'restart' } });
const history = promptTokens => ({ messages: [{ role: 'assistant', usage: { input: promptTokens } }] });

// The host runs before_agent_run handlers by descending priority; the first block wins.
function gates(t) {
  const stateDir = mkdtempSync(join(tmpdir(), 'restart-gates-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const holds = createRestartResumeHolds({ stateDir });
  const guard = createWakeGuard({ limit: 190_000, applies: ctx => ctx.agentId === 'main' });
  const handlers = [
    { priority: 300, run: (_event, ctx) => { const hold = holds.take(ctx); return hold ? { outcome: 'block', reason: 'rein_router_restart_resume_held' } : undefined; } },
    { priority: 200, run: (event, ctx) => guard(event, ctx) },
  ].sort((a, b) => b.priority - a.priority);
  return { holds, run: (event, ctx) => { for (const handler of handlers) { const result = handler.run(event, ctx); if (result?.outcome === 'block') return result; } } };
}

test('both plugins recognize exactly the same restart-resume turns', () => {
  for (const provenance of [{ kind: 'internal_system', sourceTool: 'restart' }, { kind: 'internal_system', sourceTool: 'plugin' },
    { kind: 'internal_system', sourceTool: 'background-task' }, { kind: 'inter_session', sourceTool: 'restart' }, { kind: 'external_user' }, undefined])
    assert.equal(acpIsRestartResume({ inputProvenance: provenance }), routerIsRestartResume({ inputProvenance: provenance }), JSON.stringify(provenance));
});

test('a held session is blocked by the hold even when its context is also oversized; the cap still applies afterwards', t => {
  const g = gates(t);
  g.holds.hold(owner, 'run-budget');
  // Held and oversized: the hold (higher priority) blocks and is consumed.
  assert.equal(g.run(history(400_000), restart()).reason, 'rein_router_restart_resume_held');
  // The next resume of that session is no longer held, but its oversized context is still capped.
  assert.equal(g.run(history(400_000), restart()).reason, 'rein_wake_context_limit');
  // Held but small: the hold alone blocks.
  g.holds.hold(owner, 'operator');
  assert.equal(g.run(history(10_000), restart()).reason, 'rein_router_restart_resume_held');
});

test('an unheld restart resume passes within the limit and is capped above it; other sessions and human turns are untouched', t => {
  const g = gates(t);
  g.holds.hold('agent:main:slack:channel:other', 'run-budget');
  assert.equal(g.run(history(10_000), restart()), undefined);
  assert.equal(g.run(history(400_000), restart()).reason, 'rein_wake_context_limit');
  const human = { agentId: 'main', sessionKey: owner, runId: 'human', inputProvenance: { kind: 'external_user' } };
  assert.equal(g.run(history(400_000), human), undefined, 'a human turn is neither held nor capped');
});

test('the real plugin wiring keeps the hold ahead of the cap and the cap ahead of admission work', () => {
  const router = readFileSync(new URL('../plugins/rein-router/index.ts', import.meta.url), 'utf8');
  const acp = readFileSync(new URL('../plugins/rein-acp/index.ts', import.meta.url), 'utf8');
  // rein-router registers the restart hold as its own before_agent_run handler at priority 300.
  assert.match(router, /restartHolds\.take\(ctx\)[\s\S]{0,400}?\}, \{ priority: 300 \}\);/);
  // rein-acp's priority-200 handler calls the wake guard before any task-loop or continuation admission.
  const handler = acp.slice(acp.indexOf("api.on('before_agent_run', async (event, hostContext)"));
  assert.ok(handler.indexOf('wakeGuard?.(event, ctx)') > 0 && handler.indexOf('wakeGuard?.(event, ctx)') < handler.indexOf('runtime.beforeAgentRun(event, ctx)'));
  // The handler's own closing line carries its priority.
  assert.match(handler.slice(0, handler.indexOf('\n      }, {') + 40), /\n      \}, \{ priority: 200,/);
});
