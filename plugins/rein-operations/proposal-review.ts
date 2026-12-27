// One operator-selected intake window. A review destination never grants approval.
import { Type, type Static } from 'typebox';
import { Check } from 'typebox/value';
import { checkCompleteness, routeProcessingPath, validateSchedule } from './proposals.ts';

const instant = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$' });
const policySchema = Type.Object({
  enabled: Type.Literal(true),
  workspaceId: Type.String({ pattern: '^[A-Za-z0-9_-]{1,128}$' }),
  voteType: Type.String({ pattern: '^[a-z][a-z0-9_]{0,63}$' }),
  opensAt: instant,
  closesAt: instant,
  exceptionReviewer: Type.Optional(Type.Union([
    Type.Literal('owner'), Type.Literal('authorized_proxy'), Type.Literal('unavailable'),
  ])),
}, { additionalProperties: false });

export type Pilot = Static<typeof policySchema>;
export function validInstant(input: string) {
  const ms = Date.parse(input);
  return Number.isFinite(ms) && new Date(ms).toISOString() === input.replace(/(T\d\d:\d\d:\d\d)Z$/, '$1.000Z');
}

export function parseReviewPilot(raw: unknown): Pilot | null {
  if (raw === undefined || (raw && typeof raw === 'object' && 'enabled' in raw && raw.enabled === false)) return null;
  if (!Check(policySchema, raw) || !validInstant(raw.opensAt) || !validInstant(raw.closesAt) ||
      Date.parse(raw.opensAt) >= Date.parse(raw.closesAt)) throw new Error('invalid_proposal_review_pilot');
  return Object.freeze({ ...raw });
}

export function scopedReviewPilot(pilot: Pilot | null, workspace: { platform: string; workspaceId: string } | null) {
  return pilot && workspace?.platform === 'slack' && workspace.workspaceId === pilot.workspaceId ? pilot : null;
}

const text = Type.String({ pattern: '\\S', maxLength: 400 });
const count = Type.Integer({ minimum: 0, maximum: 100000 });
export const eventMaterials = Type.Object({
  purpose: text, audience: text, registration: text, agenda: text, deliverables: text, riskPlan: text,
  format: Type.Union([Type.Literal('online'), Type.Literal('in_person'), Type.Literal('hybrid')]),
  startAt: instant, timeZone: Type.String({ minLength: 1, maxLength: 64 }),
  durationMinutes: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  expectedAttendance: count, capacity: count,
  routineExchange: Type.Boolean(),
  participantFeeMinor: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  reimbursementExpected: Type.Boolean(), contractualCommitments: Type.Boolean(),
  noHiddenCosts: Type.Boolean(), sensitiveRisk: Type.Boolean(), externalEndorsement: Type.Boolean(),
  otherExceptions: Type.Boolean(),
  venue: Type.Optional(text), venueConfirmed: Type.Optional(Type.Boolean()),
  budgetItems: Type.Optional(text), estimateBasis: Type.Optional(text),
}, { additionalProperties: false, description: 'Only author-supplied facts safe for the proposal audience. Use UTC timestamps. Never infer missing declarations or include private risk details. Clarify conflicts before preparation. Supply again on prepare and confirmation.' });

type Request = { requestedMinor: number | null; currency: string | null };
export type Review = { route: 'fast_review' | 'board_review' | 'owner_review' | 'proxy_review'; summary: string; scope: string };
type Block = { error: string; message: string };

export function assessEvent(pilot: Pilot, at: string, title: string, summary: string | null,
  request: Request, event: unknown): Review | Block {
  if (!validInstant(at) || Date.parse(at) < Date.parse(pilot.opensAt)) {
    return { error: 'pilot_not_open', message: 'The configured intake window has not opened.' };
  }
  if (Date.parse(at) >= Date.parse(pilot.closesAt)) {
    return { error: 'board_recheck_required', message: 'Intake closed. Board review is required before a new round.' };
  }
  if (!Check(eventMaterials, event) || !validInstant(event.startAt) || event.expectedAttendance > event.capacity ||
      request.requestedMinor === null || !Number.isSafeInteger(request.requestedMinor) ||
      request.requestedMinor > 2_147_483_647 || !request.currency) {
    return { error: 'event_materials_required', message: 'Provide complete event facts, consistent capacity, and an explicit amount and currency.' };
  }
  const exceptions = [];
  if (!event.routineExchange) exceptions.push('nonroutine');
  if (event.format !== 'online') exceptions.push('not_online');
  if (event.capacity > 20) exceptions.push('capacity');
  if (event.participantFeeMinor > 0) exceptions.push('participant_fee');
  if (event.sensitiveRisk) exceptions.push('sensitive_risk');
  if (event.externalEndorsement) exceptions.push('external_endorsement');
  if (event.otherExceptions) exceptions.push('other');
  const fields = {
    title, eventType: pilot.voteType, purpose: event.purpose, audience: event.audience, format: event.format,
    schedule: { startAt: event.startAt, timeZone: event.timeZone, durationMinutes: event.durationMinutes },
    location: { venue: event.venue, venueConfirmed: event.venueConfirmed },
    capacity: { expectedAttendance: event.expectedAttendance, registration: event.registration },
    program: { agenda: event.agenda }, risks: { notes: event.riskPlan },
    fees: { charged: event.participantFeeMinor > 0, amountMinor: event.participantFeeMinor },
    budget: { requestedAmountMinor: request.requestedMinor, currency: request.currency,
      items: event.budgetItems, assumptions: event.estimateBasis, hiddenCostsConfirmed: event.noHiddenCosts,
      reimbursementExpected: event.reimbursementExpected, contractualCommitments: event.contractualCommitments },
    exceptions,
  };
  const result = routeProcessingPath({
    fields, at, completeness: checkCompleteness(fields), schedule: validateSchedule(fields, { now: at }),
    policy: { active: true, allowedEventTypes: [pilot.voteType], effectiveAt: pilot.opensAt, maxExpectedAttendance: 20 },
  });
  let route: Review['route'];
  if (result.path === 'governance') route = 'board_review';
  else if (result.path === 'fast_track_eligible') route = 'fast_review';
  else if (result.path === 'needs_exception') {
    if (pilot.exceptionReviewer === 'owner') route = 'owner_review';
    else if (pilot.exceptionReviewer === 'authorized_proxy') route = 'proxy_review';
    else return { error: 'review_paused', message: 'Review paused until the owner or an authorized proxy is available.' };
  } else {
    return { error: 'event_materials_required', message: 'Correct the event details: ' +
      result.blockers.map(item => item.path ?? item.code).join(', ') };
  }

  // The existing Foundation contract has one summary column. Preserve the exact public facts
  // and destination in the author-confirmed record, without sender IDs or operator credentials.
  const facts = Object.fromEntries(Object.keys(eventMaterials.properties).map(key => [key, event[key]]));
  const document = JSON.stringify({ reviewOnly: route, summary, event: facts });
  if (document.length > 4000) return { error: 'summary_invalid', message: 'Shorten the event details and summary.' };
  return { route, summary: document, scope: JSON.stringify([pilot.workspaceId, pilot.opensAt, pilot.closesAt]) };
}
