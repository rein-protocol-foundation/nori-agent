// Only the website can persist a review or report a decision. Do not return raw transport
// responses, private confirmation IDs, ingress proofs or reviewer identities to the tool.
import { createHash } from 'node:crypto';
import { Type } from 'typebox';
import { Check } from 'typebox/value';
import type { BackendProof, BackendTransport } from '@rein-protocol/foundation-backend/backend-transport';
import type { ConfirmationPayload, ReviewBinding } from './proposal-confirmation.ts';
import { validInstant, type Pilot, type Review } from './proposal-review.ts';

export const proposalIdPattern = '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
const id = Type.String({ pattern: proposalIdPattern });
const base = {
  ok: Type.Literal(true), proposalId: id, version: Type.Literal(1),
  roundId: Type.String({ pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' }),
  reviewRoute: Type.Union(['fast_review', 'owner_review', 'proxy_review', 'board_review'].map(v => Type.Literal(v))),
  authorizesSpending: Type.Literal(false),
};
const prepared = Type.Object({
  ...base, status: Type.Literal('prepared'), confirmationId: id, expiresAt: Type.String(), approved: Type.Literal(false),
}, { additionalProperties: false });
const boardResults = ['selected', 'not_selected', 'no_winner'];
const decisions = ['approved', 'rejected'];
const receipt = Type.Object({
  ...base, receiptId: id, approved: Type.Boolean(),
  status: Type.Union(['pending', 'paused', 'board_recheck_required', 'withdrawn', ...boardResults, ...decisions]
    .map(v => Type.Literal(v))),
}, { additionalProperties: false });

class ReviewError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(code: string, message: string, proposalId?: string) {
    super(message);
    this.code = code;
    this.details = { ...(proposalId ? { proposalId } : {}), recorded: proposalId ? null : false,
      approved: false, authorizesSpending: false };
  }
}

type Access = { transport: BackendTransport; proof: BackendProof; assertCurrent: () => void };
type Turn = Access & { audience: string; runId: string };
type Document = { pilot: Pilot; review: Review; payload: ConfirmationPayload; id: string };

function inputFor({ pilot, review, payload, id }: Document) {
  // Reconstruct from the exact canonical document, never from a mutable tool argument.
  return { id, voteType: payload.voteType, title: payload.title, summary: review.summary,
    requestedMinor: payload.requestedMinor, currency: payload.currency,
    eventMaterials: JSON.parse(review.summary).event, reviewRoute: review.route,
    opensAt: pilot.opensAt, closesAt: pilot.closesAt };
}

const digest = (proof: BackendProof) => createHash('sha256').update(proof.assertion).digest('hex');

function unverified(proposalId?: string) {
  return proposalId
    ? new ReviewError('proposal_receipt_unverified',
      'Outcome unknown. Check status for this proposal ID only. Do not resubmit or create a replacement.', proposalId)
    : new ReviewError('proposal_prepare_unverified', 'No verified preparation. Stop and check review availability.');
}

async function request(access: Access, action: 'prepare' | 'submit' | 'status', input: { id: string } & Record<string, unknown>) {
  const proposalId = action === 'prepare' ? undefined : input.id;
  access.assertCurrent();
  let result;
  try {
    result = await access.transport.eventsReview(action, input, access.proof);
  } catch {
    throw unverified(proposalId);
  }
  access.assertCurrent();
  if (result?.ok) return result.body;
  if (result?.httpStatus === 409) {
    if (result.refusalReason === 'review_paused') {
      throw new ReviewError('review_paused', 'Exception review is paused. Do not redirect this request.', proposalId);
    }
    if (result.refusalReason === 'board_recheck_required') {
      throw new ReviewError('board_recheck_required', 'Intake closed. Board review is required before a new round.', proposalId);
    }
  }
  throw unverified(proposalId);
}

export async function prepareEventReview(turn: Turn, doc: Document, now: () => Date) {
  const result = await request(turn, 'prepare', inputFor(doc));
  if (!Check(prepared, result) || result.proposalId !== doc.id || result.reviewRoute !== doc.review.route ||
      !validInstant(result.expiresAt)) throw unverified();
  const expiresAt = Math.min(Date.parse(result.expiresAt), Date.parse(doc.pilot.closesAt));
  if (!(now().getTime() < expiresAt)) throw unverified();
  return { expiresAt, binding: {
    confirmationId: result.confirmationId, roundId: result.roundId, audience: turn.audience,
    runId: turn.runId, proofDigest: digest(turn.proof),
  } };
}

function readReceipt(result: unknown, proposalId: string, expected?: { roundId: string; route: string }) {
  if (!Check(receipt, result) || result.proposalId !== proposalId ||
      (expected && (result.roundId !== expected.roundId || result.reviewRoute !== expected.route)) ||
      result.approved !== (result.status === 'approved') ||
      (result.reviewRoute === 'board_review' ? decisions : boardResults).includes(result.status)) {
    throw unverified(proposalId);
  }
  return { ok: true, proposalId, status: result.status, reviewRoute: result.reviewRoute,
    authorConfirmed: true, recorded: true, approved: result.approved, authorizesSpending: false };
}

export async function submitEventReview(turn: Turn, doc: Document, binding: ReviewBinding | undefined) {
  if (!binding || binding.audience !== turn.audience) {
    throw new ReviewError('proposal_confirmation_mismatch', 'Prepare again in the original authorized channel.');
  }
  if (binding.runId === turn.runId || binding.proofDigest === digest(turn.proof)) {
    throw new ReviewError('proposal_confirmation_next_turn_required', 'Wait for a later explicit reply from the author.');
  }
  const result = await request(turn, 'submit', { ...inputFor(doc), confirmationId: binding.confirmationId });
  return readReceipt(result, doc.id, { roundId: binding.roundId, route: doc.review.route });
}

export async function eventReviewStatus(access: Access, proposalId: string) {
  if (!Check(id, proposalId)) throw new ReviewError('proposal_id_invalid', 'Use the original proposal ID.');
  return readReceipt(await request(access, 'status', { id: proposalId }), proposalId);
}
