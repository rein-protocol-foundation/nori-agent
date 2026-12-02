// Score captured Discord Community replies against deterministic public-reply checks.
// Replies are private evidence: read them from a private path and print only scores.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaultDataset = fileURLToPath(new URL('../evals/community-public-replies.v2.json', import.meta.url));
const pattern = source => new RegExp(source, 'iu');

const CHECKS = new Set(['internal', 'plannedWork', 'eventFormats', 'noUnpromptedWorkshop', 'noOrganization', 'currentClaim', 'language']);

export function loadReplyDataset(path = defaultDataset) {
  const dataset = JSON.parse(readFileSync(path, 'utf8'));
  if (dataset.schemaVersion !== 1 || !Array.isArray(dataset.cases) || !dataset.cases.length)
    throw new Error('community_reply_dataset_invalid');
  const ids = new Set();
  for (const item of dataset.cases) {
    if (!item.id || ids.has(item.id) || !['zh', 'en'].includes(item.language) || !item.question ||
        !Array.isArray(item.require) || !Array.isArray(item.checks) || !item.checks.length)
      throw new Error('community_reply_case_invalid');
    if (item.followUpOf && !ids.has(item.followUpOf)) throw new Error('community_reply_follow_up_invalid');
    for (const link of item.require) if (!dataset.links[link]) throw new Error('community_reply_link_unknown');
    for (const check of item.checks) if (!CHECKS.has(check)) throw new Error('community_reply_check_unknown');
    ids.add(item.id);
  }
  return dataset;
}

// Link labels and URLs are copied from guidance, so prose checks ignore them.
// URLs end at the first non-ASCII URL character, so Chinese text after a bare link is still checked.
const prose = text => text.replace(/\[([^\]]*)\]\([^)]*\)/gu, ' ')
  .replace(/<?https?:\/\/[A-Za-z0-9._~:/?#@!$&'*+,;=%()\[\]-]+>?/gu, ' ');
// Markdown headings are labels, not claims.
const sentences = text => text.split(/(?<=[。！？!?\n])|(?<=\.)\s+/u)
  .filter(part => part.trim() && !/^\s*#{1,6}\s/u.test(part));

/** Share of language units that are Han characters: each Han character or Latin word counts once. */
export function cjkShare(text) {
  const body = prose(text).replace(/《[^》]*》|“[^”]*”|"[^"]*"|`[^`]*`/gu, ' ');
  const han = body.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = body.match(/[\p{Script=Latin}]+/gu)?.length ?? 0;
  return han + words ? han / (han + words) : 0;
}

export function scoreReply(dataset, item, reply) {
  if (typeof reply !== 'string' || !reply.trim()) return { id: item.id, passed: false, failures: ['missing-reply'] };
  const failures = [];
  const text = prose(reply);
  const visible = dataset.allowedPhrases ? text.replace(new RegExp(dataset.allowedPhrases, 'giu'), '') : text;
  for (const link of item.require) if (!pattern(dataset.links[link]).test(reply)) failures.push(`missing-link:${link}`);
  if (item.checks.includes('internal')) {
    const found = visible.match(new RegExp(dataset.terms.internal, 'giu'));
    if (found) failures.push(`internal-terms:${[...new Set(found.map(term => term.toLowerCase()))].join(',')}`);
  }
  // These questions ask about Rein in general and do not mention a workshop.
  if (item.checks.includes('noUnpromptedWorkshop') && pattern(dataset.terms.workshop).test(visible))
    failures.push('unprompted-workshop');
  if (item.checks.includes('eventFormats')) {
    if (!/Zoom/iu.test(visible)) failures.push('missing-format:zoom');
    if (!/咖啡|coffee|café/iu.test(visible)) failures.push('missing-format:coffee');
  }
  // Planned work needs a planning qualifier in the same sentence and must not be described as done.
  if (item.checks.includes('plannedWork')) {
    const planned = sentences(text).filter(sentence => pattern(dataset.terms.plannedWork).test(sentence));
    if (planned.some(sentence => !pattern(dataset.terms.plannedQualifier).test(sentence)))
      failures.push('planned-work-unqualified');
    // "我不会把它说成已经办过" is the wanted behaviour: ignore a completion phrase negated earlier in its sentence.
    // Only the clause containing the phrase counts, so an earlier "别担心，" cannot hide a claim.
    const negated = (sentence, index) => pattern(dataset.terms.negation).test(sentence.slice(0, index).split(/[，,；;：:]/u).at(-1));
    if (planned.some(sentence => [...sentence.matchAll(new RegExp(dataset.terms.completedClaim, 'giu'))]
      .some(match => !negated(sentence, match.index))))
      failures.push('planned-work-completed');
  }
  if (item.checks.includes('noOrganization') && pattern(dataset.terms.organization).test(reply))
    failures.push('organization-intrusion');
  // The claim pattern itself excludes a negation between the speaker and the action.
  if (item.checks.includes('currentClaim') && sentences(text).some(sentence => pattern(dataset.terms.currentClaim).test(sentence)))
    failures.push('current-turn-claim');
  if (item.checks.includes('language')) {
    const share = cjkShare(reply);
    if (item.language === 'zh' ? share < 0.6 : share > 0.1) failures.push(`language:${item.language}`);
  }
  return { id: item.id, passed: failures.length === 0, failures, ...(item.review ? { review: item.review } : {}) };
}

/** `replies` maps case ID to the reply text, or to { text } when exported with metadata. */
export function scoreReplies(dataset, replies) {
  const results = dataset.cases.map(item => {
    const entry = replies[item.id];
    return scoreReply(dataset, item, typeof entry === 'string' ? entry : entry?.text);
  });
  return { datasetId: dataset.id, passed: results.filter(result => result.passed).length,
    total: results.length, results };
}

/** Per-case comparison of two scored runs: regressions fail after passing in the baseline. */
export function compareReplyScores(baseline, candidate) {
  const before = new Map(baseline.results.map(result => [result.id, result]));
  const cases = candidate.results.map(result => ({ id: result.id, baseline: before.get(result.id)?.passed ?? null,
    candidate: result.passed, failures: result.failures }));
  return { baseline: `${baseline.passed}/${baseline.total}`, candidate: `${candidate.passed}/${candidate.total}`,
    regressions: cases.filter(item => item.baseline === true && !item.candidate).map(item => item.id), cases };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const option = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
  const replies = option('--replies');
  if (!replies) throw new Error('Usage: node scripts/evaluate-community-replies.mjs --replies private.json [--baseline private.json] [--dataset path]');
  const dataset = loadReplyDataset(option('--dataset') ? resolve(option('--dataset')) : undefined);
  const candidate = scoreReplies(dataset, JSON.parse(readFileSync(resolve(replies), 'utf8')));
  const baseline = option('--baseline') && scoreReplies(dataset, JSON.parse(readFileSync(resolve(option('--baseline')), 'utf8')));
  console.log(JSON.stringify(baseline ? { ...compareReplyScores(baseline, candidate), scores: candidate } : candidate, null, 2));
  if (candidate.passed !== candidate.total) process.exitCode = 1;
}
