import assert from 'node:assert/strict';
import test from 'node:test';
import plugin from '../plugins/rein-operations/index.ts';

function register(activityRehearsal) {
  const tools = new Map();
  plugin.register({ pluginConfig: { activityRehearsal }, registerTool(tool) { tools.set(tool.name, tool); } });
  return tools;
}
const name = 'rein_simulate_activity';
const time = (day, hour = 12) => `2030-01-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;
const scenario = {
  activity: 'workshop', lead: 'alex', startsAt: time(10), timeZone: 'America/Los_Angeles',
  quiet: { start: 22, end: 8 },
  tasks: [{ id: 'venue', hoursBefore: 48 }, { id: 'agenda', hoursBefore: 24 }],
};
const approve = { action: 'approve', at: time(1) };
const provision = { action: 'provision', at: time(2), outcome: 'ok' };
const ready = [approve, provision];
const tick = (day, hour = 16) => ({ action: 'tick', at: time(day, hour) });
const cancel = { action: 'cancel', at: time(5), actor: 'alex', reason: 'venue-unavailable' };
const offer = { action: 'offer', at: time(3), actor: 'alex', replacement: 'blair' };
const accept = { action: 'accept', at: time(4), actor: 'blair', activeContributor: true };

async function run(steps, options = {}) {
  const tool = register(true).get(name);
  assert.ok(tool);
  const result = await tool.execute('synthetic', { ...scenario, steps, ...options });
  assert.equal(result.details.simulationOnly, true);
  assert.deepEqual(JSON.parse(result.content[0].text), result.details);
  return result.details;
}

test('the actual entry only advertises rehearsal on opt-in and still reports the pending adapter', async () => {
  for (const flag of [undefined, false, 'true', true]) {
    const tools = register(flag);
    const { details } = await tools.get('rein_status').execute('status', {});
    assert.equal(tools.has(name), flag === true);
    assert.equal(details.implemented.includes(name), flag === true);
    assert.equal(details.automationEnabled, false);
    assert.ok(details.pending.includes('activity-follow-up-adapter'));
  }
});

test('approval gates space creation, a failed attempt retries and a lost receipt is looked up', async () => {
  const pending = await run([provision, { ...approve, at: time(2) }, { ...provision, outcome: 'failed' }]);
  assert.equal(pending.trace[0].result, 'approval_required');
  assert.equal(pending.state.workspace, null);
  assert.equal(pending.state.status, 'space_pending');
  assert.equal(pending.spaces, 0);
  const recovered = await run([approve, { ...provision, outcome: 'failed' },
    { ...provision, outcome: 'timeout_after_create' }, provision, provision, { ...approve, at: time(3) }]);
  assert.deepEqual(recovered.trace.map(s => s.result),
    ['approved', 'failed', 'uncertain', 'recovered', 'already_linked', 'already_approved']);
  assert.equal(recovered.spaces, 1);
  assert.deepEqual(recovered.createKeys, ['activity:workshop', 'activity:workshop']);
  assert.equal(recovered.state.workspace, 'synthetic:activity:workshop');
  assert.notEqual((await run(ready, { activity: 'other' })).state.workspace, recovered.state.workspace);
});

test('completion, snooze, overnight quiet hours and repeated ticks suppress obsolete reminders', async () => {
  const result = await run([...ready,
    { action: 'complete', actor: 'alex', task: 'venue', at: time(4) },
    { action: 'snooze', actor: 'alex', task: 'agenda', at: time(7), until: time(9, 18) },
    tick(8), tick(9, 15), tick(9), tick(9, 18), tick(9, 18)]);
  assert.deepEqual(result.reminders, [{ at: time(9, 18), recipient: 'alex', tasks: ['agenda'] }]);
  const quiet = await run([...ready, tick(8, 15), tick(8)]);
  assert.deepEqual(quiet.reminders, [{ at: time(8, 16), recipient: 'alex', tasks: ['venue'] }]);
});

test('rescheduling invalidates old times and retains completed tasks and pending downstream changes', async () => {
  const result = await run([...ready, { action: 'complete', actor: 'alex', task: 'venue', at: time(3) },
    { action: 'reschedule', actor: 'alex', at: time(4), startsAt: time(15) },
    tick(9), tick(13), tick(14), tick(15)]);
  assert.deepEqual(result.reminders, [{ at: time(14, 16), recipient: 'alex', tasks: ['agenda'] }]);
  assert.equal(result.state.registration.startsAt, time(15));
  assert.equal(result.state.announcement.startsAt, time(15));
  assert.equal(result.state.finance, 'review_pending');
});

test('handoff pauses until the nominated active contributor accepts, then revokes the old lead', async () => {
  const paused = await run([...ready, offer, { ...accept, actor: 'casey' },
    { ...accept, activeContributor: false }, tick(8)]);
  assert.equal(paused.state.status, 'handoff_pending');
  assert.equal(paused.state.lead, 'alex');
  assert.deepEqual(paused.reminders, []);
  const result = await run([...ready, offer, accept, cancel, tick(8)]);
  assert.equal(result.trace[4].result, 'lead_required');
  assert.equal(result.state.registration.lead, 'blair');
  assert.equal(result.state.announcement.lead, 'blair');
  assert.equal(result.state.finance, 'review_pending');
  assert.deepEqual(result.reminders, [{ at: time(8, 16), recipient: 'blair', tasks: ['venue'] }]);
});

test('cancellation is terminal through stale retries, even during handoff or an uncertain create', async () => {
  for (const setup of [[...ready, offer], [approve, { ...provision, outcome: 'timeout_after_create' }], [approve]]) {
    const result = await run([...setup, cancel, { ...accept, at: time(6) }, { ...approve, at: time(6) },
      { ...provision, at: time(7) }, tick(8)]);
    assert.equal(result.state.status, 'cancelled');
    assert.equal(result.state.registration.open, false);
    assert.equal(result.state.announcement.reason, cancel.reason);
    assert.equal(result.state.finance, 'settlement_review_pending');
    assert.equal(result.state.replacement, null);
    assert.equal(result.state.notification, 'pending');
    assert.deepEqual(result.reminders, []);
    assert.equal(result.spaces, setup.length === 1 ? 0 : 1);
    assert.equal(result.state.workspaceReviewPending, setup[1]?.outcome === 'timeout_after_create');
  }
});

test('invalid schedules, ambiguous tasks, extra fields and stale clocks fail closed', async () => {
  for (const options of [{ timeZone: 'unknown' }, { timeZone: '' }, { startsAt: '2030-02-30T12:00:00Z' },
    { tasks: [scenario.tasks[0], scenario.tasks[0]] }, { steps: [...ready, approve] },
    { steps: [{ ...approve, email: 'private@example.invalid' }] }]) {
    assert.deepEqual(await run(ready, options), { simulationOnly: true, error: 'invalid_scenario' });
  }
});

test('expired preparation stays stopped while a fresh timeline can run independently', async () => {
  const [old, fresh] = await Promise.all([
    run([approve, { ...provision, at: time(10) }, tick(11)]),
    run([...ready, tick(9)]),
  ]);
  assert.equal(old.state.status, 'preparation_ended');
  assert.equal(old.state.registration.open, false);
  assert.equal(old.spaces, 0);
  assert.deepEqual(old.reminders, []);
  assert.deepEqual(fresh.reminders, [{ at: time(9, 16), recipient: 'alex', tasks: ['venue', 'agenda'] }]);
});

test('an accepted handoff rechecks outstanding tasks even after an earlier reminder', async () => {
  const result = await run([...ready, tick(8), { ...offer, at: time(8, 17) },
    { ...accept, at: time(8, 18) }, tick(8, 19),
    { ...cancel, actor: 'blair', at: time(8, 20) }, tick(9)]);
  assert.deepEqual(result.reminders, [
    { at: time(8, 16), recipient: 'alex', tasks: ['venue'] },
    { at: time(8, 19), recipient: 'blair', tasks: ['venue'] },
  ]);
  assert.equal(result.state.status, 'cancelled');
  assert.equal(result.state.registration.open, false);
});

test('ending preparation grants no publication or settlement authority', async () => {
  const finished = [...ready, tick(11)];
  const { state } = await run(finished);
  assert.equal(state.status, 'preparation_ended');
  assert.equal(state.finance, 'unchanged');
  const status = await register(true).get('rein_status').execute('status', {});
  assert.ok(status.details.pending.includes('website-publishing-adapter'));
  assert.equal(status.details.integrations.finance, 'not-connected');
  for (const action of ['publish_article', 'record_payment', 'settle']) {
    assert.deepEqual(await run([...finished, { action, at: time(12), actor: scenario.lead }]),
      { simulationOnly: true, error: 'invalid_scenario' });
  }
});
