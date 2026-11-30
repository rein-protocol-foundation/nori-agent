import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Installs templates/trusted-slack-operations.md as native Slack channel systemPrompt text.
// Native resolution takes a channel's own systemPrompt before the "*" entry's, so the guidance
// goes into the "*" entry (every admitted channel without a prompt of its own) and into each
// channel prompt. Discord, Lark and other channels never read channels.slack.
// Input must be the plain-JSON private config (no JSON5 syntax or $include).
export const guidanceStart = '<!-- nori:trusted-slack-operations:start -->';
export const guidanceEnd = '<!-- nori:trusted-slack-operations:end -->';
export const defaultTemplate = new URL('../templates/trusted-slack-operations.md', import.meta.url);

const fail = reason => { throw new Error(`trusted_slack_guidance_${reason}`); };

export function guidanceBlock(template) {
  const text = String(template ?? '').trim();
  if (!text || text.includes(guidanceStart) || text.includes(guidanceEnd)) fail('invalid_template');
  return `${guidanceStart}\n${text}\n${guidanceEnd}`;
}

function withGuidance(prompt, block) {
  const current = typeof prompt === 'string' ? prompt : '';
  const start = current.indexOf(guidanceStart);
  const end = current.indexOf(guidanceEnd);
  if (start !== current.lastIndexOf(guidanceStart) || end !== current.lastIndexOf(guidanceEnd) ||
      (start < 0) !== (end < 0) || end < start) fail('ambiguous_markers');
  if (start >= 0) return current.slice(0, start) + block + current.slice(end + guidanceEnd.length);
  const rest = current.trim();
  return rest ? `${block}\n\n${rest}` : block;
}

function slackChannelScopes(config) {
  const slack = config?.channels?.slack;
  if (!slack) fail('slack_channel_missing');
  const scopes = [];
  for (const [id, account] of Object.entries(slack.accounts ?? {}))
    if (account?.channels) scopes.push([`channels.slack.accounts.${id}.channels`, account.channels]);
  // The root map is required unless every channel map is account-scoped.
  if (slack.channels || !scopes.length) scopes.unshift(['channels.slack.channels', slack.channels]);
  return scopes;
}

/** Channels whose resolved native systemPrompt would lack the current guidance. */
export function missingTrustedSlackGuidance(config, template) {
  const block = guidanceBlock(template);
  const missing = [];
  for (const [scope, channels] of slackChannelScopes(config)) {
    if (!channels?.['*']) missing.push(`${scope}.*`);
    for (const [key, entry] of Object.entries(channels ?? {}))
      if ((key === '*' || entry?.systemPrompt !== undefined) && !String(entry?.systemPrompt ?? '').includes(block))
        missing.push(`${scope}.${key}`);
  }
  return missing;
}

/**
 * Return a candidate config with the guidance installed. Other channel prompt text and every
 * other setting are preserved. A missing "*" entry is an error: creating one would change
 * Slack admission, which this helper must not do.
 */
export function applyTrustedSlackGuidance(original, template) {
  const block = guidanceBlock(template);
  const config = structuredClone(original);
  for (const [scope, channels] of slackChannelScopes(config)) {
    if (!channels?.['*']) fail(`wildcard_entry_required:${scope}`);
    for (const [key, entry] of Object.entries(channels))
      if (key === '*' || entry?.systemPrompt !== undefined) entry.systemPrompt = withGuidance(entry.systemPrompt, block);
  }
  return config;
}

function main(argv) {
  const args = Object.fromEntries(argv.reduce((pairs, value, index, all) =>
    value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1]?.startsWith('--') ? true : all[index + 1] ?? true]] : pairs, []));
  if (typeof args.config !== 'string' || (args.check !== true && typeof args.out !== 'string'))
    fail('usage: --config <openclaw.json> (--check | --out <candidate.json>) [--template <file>]');
  const config = JSON.parse(readFileSync(args.config, 'utf8'));
  const template = readFileSync(typeof args.template === 'string' ? args.template : defaultTemplate, 'utf8');
  if (args.check === true) {
    const missing = missingTrustedSlackGuidance(config, template);
    console.log(JSON.stringify({ ok: missing.length === 0, missing }));
    return missing.length ? 1 : 0;
  }
  if (args.out === args.config) fail('write_a_candidate_then_validate_and_install');
  const candidate = applyTrustedSlackGuidance(config, template);
  writeFileSync(args.out, JSON.stringify(candidate, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ ok: true, out: args.out, missing: missingTrustedSlackGuidance(candidate, template) }));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
