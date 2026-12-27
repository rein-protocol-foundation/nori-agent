// Offline consistency check only. No profile, backend, scheduler or ballot access.
import { readFileSync } from 'node:fs';

const minute = 60_000;
const day = 1440 * minute;
const losAngeles = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric',
  weekday: 'short', hourCycle: 'h23', hour: 'numeric',
});

function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.replace('Z', '.000Z') ? ms : NaN;
}

// Compare local calendar days. Two Wednesdays across a DST change can be 335 or 337 hours apart.
function openingDay(ms) {
  if (!Number.isFinite(ms) || ms % (60 * minute) !== 0) return NaN;
  const parts = Object.fromEntries(losAngeles.formatToParts(ms).map(p => [p.type, p.value]));
  if (parts.weekday !== 'Wed' || parts.hour !== '10') return NaN;
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day) / day;
}

const rules = {
  scope: 'next-events-pilot',
  maxApprovalsPerVoter: 1,
  abstentionAllowed: true,
  tie: 'no_winner',
  allAbstain: 'no_winner',
  ballots: 'private',
  receipts: 'private',
  beforeClose: 'no_results',
  afterClose: 'board_aggregates_only',
  others: 'approved_result_only',
};
const fields = new Set([
  ...Object.keys(rules), 'anchor', 'opensAt', 'closesAt', 'proposalCutoff',
  'directorsFrozenAt', 'candidatesFrozenAt', 'directorCount', 'candidateLimit',
  'candidateSubmissionTimes',
]);

function report(violations) {
  return { planConsistent: violations.length === 0, violations, backendVerified: false, mayOpen: false };
}

export function checkEventsPilot(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return report(['invalid_plan']);
  const errors = [];
  if (Object.keys(plan).some(key => !fields.has(key))) errors.push('unexpected_field');
  for (const [field, expected] of Object.entries(rules)) {
    if (plan[field] !== expected) errors.push(field);
  }

  const anchor = openingDay(instant(plan.anchor));
  const open = instant(plan.opensAt);
  const start = openingDay(open);
  if (!Number.isFinite(anchor)) errors.push('anchor');
  if (!Number.isFinite(start)) errors.push('opensAt');
  if (Number.isFinite(start) && Number.isFinite(anchor) &&
      (start < anchor || (start - anchor) % 14 !== 0)) errors.push('cadence');
  if (instant(plan.closesAt) !== open + 45 * minute) errors.push('closesAt');
  const cutoff = instant(plan.proposalCutoff);
  if (cutoff !== open - day) errors.push('proposalCutoff');
  const frozen = instant(plan.candidatesFrozenAt);
  if (!(instant(plan.directorsFrozenAt) < open)) errors.push('directorsFrozenAt');
  if (!(frozen < open)) errors.push('candidatesFrozenAt');

  const count = plan.directorCount;
  const limit = Number.isSafeInteger(count) && count > 0 ? Math.min(10, count) : 0;
  if (!limit) errors.push('directorCount');
  if (plan.candidateLimit !== limit) errors.push('candidateLimit');
  const submissions = plan.candidateSubmissionTimes;
  if (!Array.isArray(submissions) || submissions.length === 0 || submissions.length > limit) {
    errors.push('candidate_count');
  } else {
    for (const value of submissions) {
      const submitted = instant(value);
      if (!(submitted <= frozen && submitted <= cutoff)) {
        errors.push('candidate_submission');
        break;
      }
      // The decision specifies the deadline but leaves equal timestamps unresolved.
      if (submitted === cutoff) {
        errors.push('cutoff_boundary_unresolved');
        break;
      }
    }
  }
  return report(errors);
}

if (import.meta.main) {
  let result;
  try {
    result = checkEventsPilot(JSON.parse(readFileSync(0, 'utf8')));
  } catch {
    result = report(['invalid_json']);
  }
  console.log(JSON.stringify(result));
  if (!result.planConsistent) process.exitCode = 1;
}
