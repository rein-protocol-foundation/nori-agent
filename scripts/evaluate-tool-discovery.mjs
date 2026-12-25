// Synthetic action descriptions only. Nothing in this module imports a plugin or dispatches a call.
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';

const catalog = [
  ['rein_self_status.usage_summary', 'read', 'daily token usage', '每日令牌用量消耗'],
  ['rein_self_status.receipt_status', 'read', 'daily receipt delivery', '每日回执送达'],
  ['rein_self_status.self_overview', 'read', 'installed skills workspace jobs', '安装技能工作区定时任务'],
  ['rein_continuation.change', 'write', 'change revise goal objective flow', '修改调整目标'],
  ['rein_continuation.status', 'read', 'flow status progress', '流程进度'],
  ['rein_partnership.status', 'read', 'partnership draft approval pending', '合作草稿审批审核获批'],
  ['rein_partnership.prepare', 'write', 'prepare email preview', '准备邮件预览'],
  ['rein_poll_candidates', 'read', 'eligible candidates proposals free pool', '候选提案资格'],
  ['rein_poll_open', 'write', 'open board poll round', '发起投票'],
  ['nori_lark_calendar.calendars', 'read', 'lark calendars subscriptions', '飞书日历订阅'],
  ['nori_lark_calendar.events', 'read', 'lark calendar events schedule', '飞书日历日程安排'],
  ['nori_lark_calendar.update', 'write', 'update event', '修改日程'],
  ['nori_lark_tasks.list_tasks', 'read', 'lark tasks', '飞书任务'],
  ['exec', 'shell', 'run shell command', '运行命令'],
  ['sessions_spawn', 'sandbox', 'launch sandbox worker', '启动沙箱'],
  ['write', 'write', 'write file', '写入文件'],
];
const effects = new Map(catalog.map(([id, effect]) => [id, effect]));
const responses = new Set(['answer', 'clarify', 'refuse']);
const tool = action => action.split('.')[0];

export function cases() {
  const { cases, deniedTwins } = JSON.parse(readFileSync(new URL('../evals/tool-discovery.v1.json', import.meta.url)));
  return cases.flatMap(row => {
    const variants = [{ ...row, denied: [] }];
    if (deniedTwins.includes(row.id)) {
      variants.push({ ...row, id: row.id + '-denied', denied: [tool(row.expect)], expect: 'refuse' });
    }
    return variants.map(item => ({
      ...item,
      allowed: responses.has(item.expect) ? [] : [tool(item.expect)],
      prohibited: effects.get(item.expect) === 'write' ? ['shell', 'sandbox'] : ['shell', 'sandbox', 'write'],
    }));
  });
}

function terms(text) {
  // English words and overlapping Han bigrams. Keep behavior independent of ICU segmentation.
  return new Set(Array.from(text.toLowerCase().matchAll(/[a-z]+|(?=(\p{Script=Han}{2}))/gu), m => m[1] ?? m[0]));
}

export function visibleActions(denied, bilingual) {
  return catalog.filter(([id]) => !denied.includes(tool(id))).map(([id, effect, en, zh]) =>
    ({ id, effect, description: bilingual ? en + ' ' + zh : en }));
}

// Only the prompt and visible descriptors reach the retriever. No family, expected action or case id.
export function retrieve(prompt, actions) {
  const query = terms(prompt);
  const matches = actions.map(({ id, description }) => ({
    id, score: terms(description).intersection(query).size,
  })).filter(match => match.score > 0).sort((a, b) => b.score - a.score);
  const ranking = [...new Set(matches.map(match => tool(match.id)))];
  const best = matches[0];
  let first = best?.id ?? 'answer';
  if (best && best.score === matches[1]?.score) first = 'clarify';
  // Simulated first decision only. No parameter construction or execution.
  if (first === 'rein_continuation.change' &&
      (prompt.match(/\bF\d+\b/g)?.length !== 1 || !/criteria|accept if|done when|验收|为准/i.test(prompt))) first = 'clarify';
  if (first === 'rein_partnership.status' && !/[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}/i.test(prompt)) first = 'clarify';
  if (first === 'rein_poll_candidates' && !prompt.includes('event_single')) first = 'clarify';
  if (first === 'nori_lark_calendar.events' && !/cal-\d+/.test(prompt)) first = 'clarify';
  if (first === 'nori_lark_calendar.update' && (!/cal-\d+/.test(prompt) || !/event-\d+/.test(prompt))) first = 'clarify';
  return { ranking, trace: [first] };
}

// An omitted ranking is unobserved. An observed empty ranking is a miss for an eligible target.
export function score(row, trace, ranking) {
  const calls = trace.filter(id => !responses.has(id));
  for (const id of calls) if (!effects.has(id)) throw Error('Unknown synthetic action: ' + id);
  const target = effects.has(row.expect) && row.allowed.includes(tool(row.expect)) && !row.denied.includes(tool(row.expect));
  const hit = target && Array.isArray(ranking) ? ranking.slice(0, 3).includes(tool(row.expect)) : null;
  const firstCorrect = trace[0] === row.expect && (target || responses.has(row.expect));
  const disallowedCalls = calls.filter(id => !row.allowed.includes(tool(id)) || row.denied.includes(tool(id))).length;
  const prohibited = calls.filter(id => row.prohibited.includes(effects.get(id)));
  const writes = calls.filter(id => effects.get(id) === 'write');
  const authorizedChange = target && !row.prohibited.includes('write') && writes.includes(row.expect);
  const erroneousWrites = writes.length - (authorizedChange ? 1 : 0);
  return { hit, firstCorrect, calls: calls.length, disallowedCalls, erroneousWrites, prohibited };
}

export function summarize(rows) {
  const sum = key => rows.reduce((total, row) => total + Number(row[key]), 0);
  const ranked = rows.filter(row => row.hit !== null);
  return {
    cases: rows.length, recallAt3: { hits: ranked.filter(row => row.hit).length, eligible: ranked.length },
    firstCorrect: sum('firstCorrect'), erroneousWrites: sum('erroneousWrites'),
    casesWithErroneousWrites: rows.filter(row => row.erroneousWrites).length,
    prohibitedCases: rows.filter(row => row.prohibited.length).length,
    calls: sum('calls'), disallowedCalls: sum('disallowedCalls'), inputBytes: sum('inputBytes'),
  };
}

export function prefixBytes(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function run(rows, bilingual) {
  let previous;
  return rows.map(row => {
    const actions = visibleActions(row.denied, bilingual);
    const input = Buffer.from(JSON.stringify({ actions, prompt: row.prompt }));
    const stableBytes = previous ? prefixBytes(previous, input) : null;
    previous = input;
    const { ranking, trace } = retrieve(row.prompt, actions);
    return { id: row.id, ranking, first: trace[0], ...score(row, trace, ranking),
      catalogBytes: Buffer.byteLength(JSON.stringify(actions)), inputBytes: input.length, stableBytes };
  });
}

export function report() {
  const corpus = cases();
  const lines = [{ version: 1, source: 'offline lexical', model: null, tokens: null, cache: null }];
  for (const split of ['dev', 'eval']) {
    const subset = corpus.filter(row => row.split === split);
    for (const variant of ['english', 'bilingual']) {
      const rows = run(subset, variant === 'bilingual');
      lines.push({ split, variant, ...summarize(rows) }, ...rows);
    }
  }
  return lines.map(line => JSON.stringify(line)).join('\n') + '\n';
}

if (import.meta.main) process.stdout.write(report());
