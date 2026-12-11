const ENV_NAME = /^[A-Z][A-Z0-9_]{0,127}$/;
const RESERVED_ENV = /^(?:HOME|USERPROFILE|PATH|SHELL|PWD|OLDPWD|USER|LOGNAME|LANG|TZ|TMP|TEMP|TMPDIR|APPDATA|LOCALAPPDATA|CODEX_HOME|CLAUDE_CONFIG_DIR|GEMINI_CLI_HOME|ENV|BASH_ENV|ZDOTDIR|MAGPIE_ADDR|MAGPIE_NO_ACCOUNTS|MAGPIE_TRUST_PROXY|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|SYSTEMROOT|COMSPEC|PATHEXT)$|^(?:XDG_|NODE_|NPM_|PNPM_|OPENCLAW_|DYLD_|LD_)/;
const credentialName = value => typeof value === 'string' && ENV_NAME.test(value) && !RESERVED_ENV.test(value);
const text = (value, maxLength) => typeof value === 'string' && Boolean(value) && value === value.trim() &&
  value.length <= maxLength && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);

/**
 * Parse one trusted Slack channel list. `invalid(field)` must throw; it receives only a
 * schema-controlled field name, never a configured value.
 * - `allowMain`: the `main` agent may be listed (scheduling); development channels never allow it.
 * - `allowWorkspace`: a `*` channel selects every member channel of the workspace (public scheduling).
 */
export function parseTrustedSlackChannels(input, { field, maxLength, allowMain = false, allowWorkspace = false, invalid }) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > maxLength) invalid(field);
  for (let index = 0; index < input.length; index++) if (!Object.hasOwn(input, index)) invalid(field);
  const allowed = ['accountId', 'workspaceId', 'channelId', 'agentId', 'botTokenEnvVar'];
  return input.map((entry, index) => {
    const at = `${field}[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(entry)) ||
        Object.keys(entry).some(key => !allowed.includes(key))) invalid(at);
    const botTokenEnvVar = entry.botTokenEnvVar ?? 'SLACK_BOT_TOKEN';
    for (const [key, value, max] of [['accountId', entry.accountId, 128], ['workspaceId', entry.workspaceId, 32],
      ['channelId', entry.channelId, 32], ['agentId', entry.agentId, 128], ['botTokenEnvVar', botTokenEnvVar, 128]])
      if (!text(value, max)) invalid(`${at}.${key}`);
    const result = { accountId: entry.accountId, workspaceId: entry.workspaceId, channelId: entry.channelId,
      agentId: entry.agentId, botTokenEnvVar };
    const workspaceSchedule = allowWorkspace && result.channelId === '*';
    if (!/^T[A-Z0-9]{5,31}$/.test(result.workspaceId) || (!workspaceSchedule && !/^[CG][A-Z0-9]{5,31}$/.test(result.channelId)) ||
        !/^[a-z][a-z0-9_-]*$/.test(result.agentId) || (!allowMain && result.agentId === 'main') ||
        !credentialName(result.botTokenEnvVar)) invalid(at);
    return result;
  });
}
