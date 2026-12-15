import { parentDigest, REPLY_REVIEW_MODEL, REVIEWER } from '../plugins/rein-cmo/reply-review.mjs';

export function review(act, draft, finalText = draft.body, overrides = {}) {
  const lead = draft.parentPostId && act('status', { section: 'leads', accountId: draft.accountId, postId: draft.parentPostId }).leads[0];
  return act('record_reply_review', { draftId: draft.id, expectedVersion: draft.version }, {
    role: 'operator', id: REVIEWER,
    replyReview: { model: REPLY_REVIEW_MODEL, verdict: 'PASS', finalText, parentDigest: parentDigest(lead), reasons: [], ...overrides },
  });
}
