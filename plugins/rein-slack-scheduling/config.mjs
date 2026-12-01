import { parseTrustedSlackChannels, parseSlackScheduling } from '@rein-protocol/slack-trust/trusted-channels';

// Errors carry only a fixed code and a schema-controlled field, never a configured value.
function invalid(field) {
  const error = new Error(`scheduling_config_invalid: ${field}`);
  error.code = 'scheduling_config_invalid';
  error.field = field;
  throw error;
}

/**
 * Validate the plugin entry config together with the development channels resolved from rein-router.
 * Without its own `trustedSlackChannels`, scheduling uses the development channels, as rein-router did
 * before #264.
 */
export function validateSchedulingConfig(raw = {}, rawDevelopmentChannels = []) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw)))
    invalid('config');
  if (Object.keys(raw).some(key => !['enabled', 'trustedSlackChannels', 'scheduleInPublicChannels'].includes(key))) invalid('config');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') invalid('enabled');
  const developmentChannels = parseTrustedSlackChannels(rawDevelopmentChannels,
    { field: 'rein-router developmentChannels', maxLength: 16, invalid });
  return Object.freeze({ enabled: raw.enabled === true, developmentChannels,
    ...parseSlackScheduling(raw, developmentChannels, invalid) });
}
