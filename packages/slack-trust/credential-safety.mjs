// Shared by native delivery and the managed Slack report transport. Never put matches,
// command arguments, user identifiers or payload excerpts in diagnostic events.
const field = /(?:^|[_-])(?:token|password|passwd|secret(?:[_-]?key)?|api[_-]?key|access[_-]?key|private[_-]?key|authorization|cookie)$|(?:accessToken|refreshToken|clientSecret|apiKey|privateKey)$/i;
const recognizable = /\b(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|xapp-|sk-(?:proj-|ant-)?|AIza|AKIA|ASIA)[a-zA-Z0-9_-]{16,}|\bre_[a-zA-Z0-9]{8,}_[a-zA-Z0-9_-]{12,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:Bearer|Authorization:[ \t]*Basic)[ \t]+[a-zA-Z0-9+./_=-]{12,}|https:\/\/hooks\.slack\.com\/services\/|\b[a-z]{2,12}:\/\/[^/\s:@]+:[^/\s@]+@/i;
const assignment = /(?:^|[\s?&,"'{])(?:[\w-]{0,80}[_-])?(?:token|accessToken|refreshToken|password|passwd|secret(?:[_-]?key)?|clientSecret|api[_-]?key|private[_-]?key|cookie)["']?\s*[:=]\s*["']?[a-zA-Z0-9+./_=-]{10,}/i;
export const hidden = '[credential withheld]';

export function createCredentialSafety({ env = process.env, warn = () => {} } = {}) {
  const known = Object.entries(env).filter(([key, value]) => field.test(key) && typeof value === 'string' && value.length >= 12)
    .map(([, value]) => value);
  const sensitive = (text, key) => text !== hidden && ((field.test(key) && text.length >= 8) ||
    recognizable.test(text) || assignment.test(text) || known.some(value => text.includes(value)));
  // Copy only changed branches. Never mutate the live tool result or the execution parameters.
  function scrub(value, key = '', parents = new Set()) {
    if (typeof value === 'string') {
      if (!sensitive(value, key)) return value;
      if (field.test(key) || value.includes('PRIVATE KEY-----') ||
          known.some(secret => secret.includes('\n') && value.includes(secret))) return hidden;
      const clean = value.split('\n').map(line => sensitive(line, key) ? hidden : line).join('\n');
      return clean === value || sensitive(clean, key) ? hidden : clean;
    }
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return value;
    if (parents.size >= 64 || parents.has(value)) return hidden;
    parents.add(value);
    let result = value;
    for (const [name, child] of Object.entries(value)) {
      const clean = scrub(child, name, parents);
      if (clean === child) continue;
      if (result === value) result = Array.isArray(value) ? value.slice() : { ...value };
      Object.defineProperty(result, name, { value: clean, enumerable: true, configurable: true, writable: true });
    }
    parents.delete(value);
    return result;
  }
  function detected(value, stage) {
    if (scrub(value) === value) return false;
    warn('rein_credential_event ' + stage);
    return true;
  }
  return {
    detected,
    persist({ message }) {
      const clean = scrub(message);
      if (clean !== message) {
        warn('rein_credential_event transcript');
        return { message: clean };
      }
    },
    reply({ payload }) {
      if (detected(payload, 'outbound')) return { cancel: true, reason: 'credential withheld' };
    },
    sending({ content, metadata }) {
      if (detected({ content, metadata }, 'outbound')) return { cancel: true, cancelReason: 'credential withheld' };
    },
    sent({ content, success }) {
      if (success) detected(content, 'delivered');
    },
  };
}
