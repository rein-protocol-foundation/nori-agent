import { createFoundationAdminAuthorizer as authorize, createProfileAdminAuthorizer as profile } from '@rein-protocol/foundation-backend/authority';
import { normalizeQueuedSlackChat } from '@rein-protocol/slack-trust/slack-queued-turn';

export const FOUNDATION_ADMIN_TIMEOUT_MS = 6500;
export function createFoundationAdminAuthorizer(options: Parameters<typeof authorize>[0], accepts?: Parameters<typeof authorize>[1]) {
  return authorize({ ...options, normalize: normalizeQueuedSlackChat }, accepts);
}

export function createProfileAdminAuthorizer(options: Parameters<typeof profile>[0]) {
  return profile({ ...options, normalize: normalizeQueuedSlackChat });
}

/** Current Contributor/Director roles qualify only after the independent channel gate passes. */
export function createFoundationDeveloperAuthorizer(options: Parameters<typeof createFoundationAdminAuthorizer>[0]) {
  return createFoundationAdminAuthorizer(options, member => member.is_active_contributor === true || member.is_director === true);
}

/** ACP delegation is restricted to a current, linked Director. */
export function createFoundationDirectorAuthorizer(options: Parameters<typeof createFoundationAdminAuthorizer>[0]) {
  return createFoundationAdminAuthorizer(options, member => member.is_director === true);
}
