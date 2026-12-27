import { sameParticipationScope, validateParticipationPolicy } from './slack-participation.mjs';

// Errors carry only a fixed code and a schema-controlled field, never a configured value.
function invalid(field) {
  const error = new Error(`participation_config_invalid: ${field}`);
  error.code = 'participation_config_invalid';
  error.field = field;
  throw error;
}

/**
 * Validate the plugin entry config. `policy` is the participation policy that rein-router accepted as
 * `participation` before #264, unchanged so its digest and the review-store baseline stay the same.
 * `policySource: 'review-store'` reads the committed one-scope release at registration.
 * Paid Jev permission is not configured here: it follows the router console's switch through
 * `@rein-protocol/router-config/host-config`.
 */
export function validateParticipationConfig(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw)))
    invalid('config');
  if (Object.keys(raw).some(key => !['policy', 'policySource', 'reviewScope', 'boundedChannelId'].includes(key))) invalid('config');
  let policy;
  if (raw.policy !== undefined) {
    try { policy = validateParticipationPolicy(raw.policy); } catch { invalid('policy'); }
  }
  const policySource = raw.policySource;
  let reviewScope;
  if (raw.reviewScope !== undefined) {
    if (policySource !== 'review-store') invalid('reviewScope');
    try { [reviewScope] = validateParticipationPolicy({ channels: [raw.reviewScope] }).channels; }
    catch { invalid('reviewScope'); }
    if (!policy?.channels.some(scope => sameParticipationScope(scope, reviewScope))) invalid('reviewScope');
  }
  if (policySource !== undefined && (policySource !== 'review-store' ||
      (policy?.enabled && (!policy.recordEvidence || (!reviewScope && policy.channels.length !== 1))))) invalid('policySource');
  const boundedChannelId = raw.boundedChannelId;
  if (boundedChannelId !== undefined && (typeof boundedChannelId !== 'string' || policySource ||
      !policy?.enabled || !policy.recordEvidence ||
      policy.channels.filter(c => c.channelId === boundedChannelId && c.agentId === 'main' && c.accountId === 'default').length !== 1))
    invalid('boundedChannelId');
  return Object.freeze({ ...(reviewScope ? { reviewScope } : {}),
    ...(boundedChannelId ? { boundedChannelId } : {}), ...(policy ? { policy } : {}), ...(policySource ? { policySource } : {}) });
}
