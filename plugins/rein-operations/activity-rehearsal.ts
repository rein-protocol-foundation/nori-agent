import { Type, type Static, type TProperties } from 'typebox';
import { Check } from 'typebox/value';

const object = <T extends TProperties>(fields: T) => Type.Object(fields, { additionalProperties: false });
const id = Type.String({ pattern: '^[a-z][a-z0-9_-]{0,39}$', maxLength: 40 });
const instant = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$', maxLength: 20 });
const hour = Type.Integer({ minimum: 0, maximum: 23 });
const step = Type.Union([
  object({ action: Type.Literal('approve'), at: instant }),
  object({ action: Type.Literal('provision'), at: instant, outcome: Type.Union([
    Type.Literal('ok'), Type.Literal('failed'), Type.Literal('timeout_after_create'),
  ]) }),
  object({ action: Type.Literal('tick'), at: instant }),
  object({ action: Type.Literal('complete'), at: instant, actor: id, task: id }),
  object({ action: Type.Literal('snooze'), at: instant, actor: id, task: id, until: instant }),
  object({ action: Type.Literal('reschedule'), at: instant, actor: id, startsAt: instant }),
  object({ action: Type.Literal('offer'), at: instant, actor: id, replacement: id }),
  object({ action: Type.Literal('accept'), at: instant, actor: id, activeContributor: Type.Boolean() }),
  object({ action: Type.Literal('cancel'), at: instant, actor: id, reason: id }),
]);
const parameters = object({
  activity: id, lead: id, startsAt: instant,
  timeZone: Type.String({ minLength: 1, maxLength: 64 }),
  quiet: object({ start: hour, end: hour }),
  tasks: Type.Array(object({ id, hoursBefore: Type.Integer({ minimum: 1, maximum: 8760 }) }),
    { minItems: 1, maxItems: 32 }),
  steps: Type.Array(step, { minItems: 1, maxItems: 100 }),
});

function validTime(value: string) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.replace('Z', '.000Z');
}

// Each call owns a fresh provider and activity. Nothing here resolves real identities,
// creates a channel, schedules work, or treats caller-supplied approval as authorization.
function rehearse(input: Static<typeof parameters>) {
  const { activity, quiet, steps } = input;
  const tasks = new Map(input.tasks.map(task => [task.id, { ...task, complete: false, snoozedUntil: '', reminded: false }]));
  if (tasks.size !== input.tasks.length || !validTime(input.startsAt) ||
      steps.some((s, i) => !validTime(s.at) || (i > 0 && s.at < steps[i - 1].at) ||
        ('startsAt' in s && !validTime(s.startsAt)) || ('until' in s && !validTime(s.until)))) return null;
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone, hour: '2-digit', hourCycle: 'h23' });
  } catch { return null; }

  const provider = new Map<string, string>();
  const createKeys: string[] = [];
  const reminders: { at: string; recipient: string; tasks: string[] }[] = [];
  let { lead, startsAt } = input;
  let approved = false;
  let workspace: string | null = null;
  let replacement: string | null = null;
  let reason: string | null = null;
  let changed = false;
  let now = '';
  function status() {
    if (reason) return 'cancelled';
    if (now >= startsAt) return 'preparation_ended';
    if (!approved) return 'draft';
    if (replacement) return 'handoff_pending';
    return workspace ? 'active' : 'space_pending';
  }

  function apply(s: Static<typeof step>) {
    now = s.at;
    if (reason) return 'cancelled';
    if (s.action === 'approve') {
      if (approved) return 'already_approved';
      if (s.at >= startsAt) return 'expired';
      approved = true;
      return 'approved';
    }
    if (!approved) return 'approval_required';
    if (s.action === 'cancel') {
      if (s.actor !== lead) return 'lead_required';
      reason = s.reason;
      replacement = null;
      return 'cancelled';
    }
    if (s.at >= startsAt) return 'expired';
    if (s.action === 'accept') {
      if (s.actor !== replacement || !s.activeContributor) return 'acceptance_refused';
      // The new lead needs a fresh checklist. Keep explicit task deadlines and snoozes.
      for (const task of tasks.values()) task.reminded = false;
      lead = replacement;
      replacement = null;
      changed = true;
      return 'accepted';
    }
    if (replacement) return 'handoff_pending';
    if (s.action === 'provision') {
      if (workspace) return 'already_linked';
      const key = `activity:${activity}`;
      // Lookup precedes any retry, including when the provider committed but the call timed out.
      const receipt = provider.get(key);
      if (receipt) {
        workspace = receipt;
        return 'recovered';
      }
      createKeys.push(key);
      if (s.outcome === 'failed') return 'failed';
      provider.set(key, `synthetic:${key}`);
      if (s.outcome === 'timeout_after_create') return 'uncertain';
      workspace = provider.get(key)!;
      return 'created';
    }
    if (s.action === 'tick') {
      if (!workspace) return 'space_pending';
      const local = Number(clock.format(Date.parse(s.at)));
      if (quiet.start <= quiet.end ? local >= quiet.start && local < quiet.end
        : local >= quiet.start || local < quiet.end) return 'quiet';
      // Derive due work at evaluation time. No queued copy can retain an old lead or date.
      const due = [...tasks.values()].filter(task => !task.complete && !task.reminded && s.at >= task.snoozedUntil &&
        Date.parse(s.at) >= Date.parse(startsAt) - task.hoursBefore * 3600000);
      if (!due.length) return 'nothing_due';
      reminders.push({ at: s.at, recipient: lead, tasks: due.map(task => task.id) });
      for (const task of due) task.reminded = true;
      return 'would_remind';
    }
    if (s.actor !== lead) return 'lead_required';
    if (s.action === 'offer') {
      if (s.replacement === lead) return 'same_lead';
      replacement = s.replacement;
      changed = true;
      return 'offered';
    }
    if (s.action === 'reschedule') {
      if (s.startsAt <= s.at || s.startsAt === startsAt) return 'invalid_change';
      for (const task of tasks.values()) task.reminded = false;
      startsAt = s.startsAt;
      changed = true;
      return 'rescheduled';
    }
    const task = tasks.get(s.task);
    if (!task || task.complete) return 'no_open_task';
    if (s.action === 'complete') {
      task.complete = true;
      return 'completed';
    }
    if (s.until <= s.at || s.until >= startsAt) return 'invalid_snooze';
    task.snoozedUntil = s.until;
    task.reminded = false;
    return 'snoozed';
  }

  const trace = steps.map(s => ({ result: apply(s), status: status() }));
  const state = {
    status: status(), lead, replacement, workspace,
    registration: { open: status() === 'active', lead, startsAt },
    announcement: { status: status(), lead, startsAt, reason },
    notification: reason || changed ? 'pending' : 'none',
    finance: reason ? 'settlement_review_pending' : changed ? 'review_pending' : 'unchanged',
    workspaceReviewPending: !workspace && provider.size > 0,
  };
  return { trace, state, reminders, createKeys, spaces: provider.size };
}

export const activityRehearsalTool = {
  name: 'rein_simulate_activity',
  description: 'Rehearse a single synthetic activity timeline. Use invented IDs and UTC seconds; tick evaluates preparation reminders. No live approvals, spaces, notifications, scheduling or payments.',
  parameters,
  async execute(_callId: string, args: Static<typeof parameters>) {
    const result = Check(parameters, args) ? rehearse(args) : null;
    const details = { simulationOnly: true, ...(result ?? { error: 'invalid_scenario' }) };
    return { content: [{ type: 'text' as const, text: JSON.stringify(details) }], details };
  },
};
