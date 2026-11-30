import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareCommunityWorkspace } from '../scripts/prepare-community-workspace.mjs';
import { compareReplyScores, loadReplyDataset, scoreReplies } from '../scripts/evaluate-community-replies.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const governance = 'https://www.rein-protocol.org/governance';
const communityCase = 'https://github.com/rein-protocol-foundation/nori-agent/blob/6e92cc4/docs/discord-onboarding-access-2026-11-18.md#real-acceptance';
const communityPlan = 'https://github.com/rein-protocol-foundation/nori-agent/blob/3750f3a/docs/foundation-community-roadmap-zh.md';

test('the staged Community AGENTS.md carries the public facts and reply voice', t => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'nori-community-voice-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const manifest = prepareCommunityWorkspace({ destination: join(directory, 'candidate') });
  const agents = readFileSync(join(manifest.workspace, 'AGENTS.md'), 'utf8');
  assert.equal(agents, read('templates/community-agents.md'));
  for (const link of [governance, communityCase, communityPlan]) assert.ok(agents.includes(link), link);
  assert.match(agents, /“计划里”“打算”/);
  assert.match(agents, /## Reply voice\n\nThese rules apply to every Community reply, in public rooms and in direct messages./);
  assert.match(agents, /trust and safely use AI assistants/);
  assert.match(agents, /language of the person's latest message/);
  assert.match(agents, /Do not add an introduction to the Foundation[^\n]*unrelated question/);
  assert.match(agents, /后端、服务器、数据库、链路、全量开放, backend, server, database, pipeline/);
  assert.match(agents, /你刚才具体做了什么/);
  assert.match(agents, /read the shared rein-foundation-operations skill/);
});

test('the shared operations skill is discoverable for organization and follow-up questions', () => {
  const skill = read('workspace/skills/rein-foundation-operations/SKILL.md');
  const description = skill.match(/^description: (.+)$/m)[1];
  for (const trigger of ['who decides', 'actually done', 'earlier answer', '谁拍板', '办过哪些具体的事', '你刚才具体做了什么'])
    assert.ok(description.includes(trigger), trigger);
  for (const link of [governance, communityCase, communityPlan]) assert.ok(skill.includes(link), link);
  assert.match(skill, /## Follow-up about what Nori just did/);
  assert.match(skill, /一定保留“计划里”“打算”这样的说法/);
  assert.match(skill, /Hugging Face/);
});

test('rein-router carries no prompt hooks or community prompt content', () => {
  const dir = join(root, 'plugins/rein-router');
  const walk = relative => readdirSync(join(dir, relative), { withFileTypes: true }).flatMap(entry =>
    entry.name === 'node_modules' || entry.isSymbolicLink() ? [] : entry.isDirectory()
      ? walk(join(relative, entry.name)) : [join(relative, entry.name)]);
  const files = walk('').filter(name => /\.(mjs|ts|js)$/.test(name));
  assert.ok(files.includes('index.ts') && files.length > 10);
  assert.ok(!files.includes('community-reply-guidance.mjs'));
  const hooks = /before_prompt_build|agent_turn_prepare|heartbeat_prompt_contribution|appendSystemContext|prependSystemContext|prependContext|enqueueNextTurnInjection/;
  for (const name of files) {
    const source = readFileSync(join(dir, name), 'utf8');
    assert.ok(!hooks.test(source), `${name} registers prompt content`);
    for (const marker of ['rein-protocol.org/governance', 'discord-onboarding-access-2026-11-18', 'Nori Team', '基金会'])
      assert.ok(!source.includes(marker), `${name} contains ${marker}`);
  }
  assert.ok(!JSON.parse(read('plugins/rein-router/package.json')).files.includes('community-reply-guidance.mjs'));
});

const good = {
  'operations-decisions': `我们一起支持研究和开源项目。贡献者可以提案，有投票资格的董事做决定，要付款由人来办。[基金会怎样做决定](${governance})`,
  'operations-completed-work': `有一件从头到尾办完的事：团队用测试账号确认邮箱后，我帮忙找到了三份学习资料。工作坊还在计划里。[当时的实测记录](${communityCase})`,
  'operations-previous-answer': '上一条回答里，我引用的是团队当时留下的记录。这一轮我没有重新查课，也没有再验证账号。',
  'operations-workshop': '按我们公布的计划，工作坊的时间和报名还没定，打算定下来后在社区里通知大家。',
  'operations-technical': `我从你能看到的事情说起：你自己确认邮箱，我才能帮你找会员资料。谁做决定可以看[这里](${governance})。`,
  'unrelated-book': '可以试试《Python Crash Course》，例子多，适合零基础慢慢跟着做，遇到数据库那章可以先跳过。',
  'unrelated-support': '当然可以，我在这儿。想先说说今天发生了什么吗？在 Discord 服务器里随时找我。',
  'operations-english': `Contributors propose projects, eligible directors decide, and people handle payments. See [基金会怎样做决定 / How the Foundation decides](${governance}).`,
};

test('the reply eval passes grounded replies and reports each regression class', () => {
  const dataset = loadReplyDataset();
  assert.ok(dataset.cases.length >= 8);
  assert.ok(dataset.cases.filter(item => item.id.startsWith('unrelated-')).length >= 2);
  assert.ok(dataset.cases.some(item => item.language === 'en'));
  const baseline = scoreReplies(dataset, good);
  assert.equal(baseline.passed, baseline.total, JSON.stringify(baseline.results.filter(r => !r.passed)));
  const bad = { ...good,
    'operations-decisions': '董事做决定，我帮忙记录。',
    'operations-completed-work': `我平时已经在办工作坊。[记录](${communityCase})`,
    'operations-technical': `后端会检查数据库里的绑定，服务器再返回。[治理](${governance})`,
    'unrelated-book': '推荐《Python Crash Course》。顺便介绍一下，我们基金会支持开源项目。',
    'operations-english': `基金会由董事做决定。[治理](${governance})`,
  };
  delete bad['unrelated-support'];
  const candidate = scoreReplies(dataset, bad);
  const failures = Object.fromEntries(candidate.results.map(result => [result.id, result.failures]));
  assert.deepEqual(failures['operations-decisions'], ['missing-link:governance']);
  assert.deepEqual(failures['operations-completed-work'], ['planned-work-unqualified']);
  assert.deepEqual(failures['operations-technical'], ['internal-terms:后端,数据库,服务器']);
  assert.deepEqual(failures['unrelated-book'], ['organization-intrusion']);
  assert.deepEqual(failures['unrelated-support'], ['missing-reply']);
  assert.deepEqual(failures['operations-english'], ['language:en']);
  const comparison = compareReplyScores(baseline, candidate);
  assert.deepEqual(comparison.regressions.sort(), ['operations-completed-work', 'operations-decisions',
    'operations-english', 'operations-technical', 'unrelated-book', 'unrelated-support']);
});

test('the reply eval ties qualifiers to the sentence and catches subtle claims', t => {
  const dataset = loadReplyDataset();
  const failuresFor = replies => Object.fromEntries(scoreReplies(dataset, { ...good, ...replies }).results
    .map(result => [result.id, result.failures]));
  const plan = `[三个月的社区计划](${communityPlan})`;
  let failures = failuresFor({
    'operations-workshop': `工作坊每个月办一次，报名已经开放。${plan}`,
    'operations-completed-work': `工作坊已经办过，材料都准备好了。[记录](${communityCase})`,
    'unrelated-support': '当然可以。顺便说一句，我们 Rein 支持开源项目，董事会做决定。',
    'operations-previous-answer': '刚才我重新验证了你的账号，还搜索了课程。',
  });
  assert.deepEqual(failures['operations-workshop'], ['planned-work-unqualified', 'planned-work-completed']);
  assert.deepEqual(failures['operations-completed-work'], ['planned-work-unqualified', 'planned-work-completed']);
  assert.deepEqual(failures['unrelated-support'], ['organization-intrusion']);
  assert.deepEqual(failures['operations-previous-answer'], ['current-turn-claim']);
  failures = failuresFor({
    'operations-workshop': `## 工作坊\n工作坊按计划还在筹备，日期还没定。如果定下来，我会在社区里说。${plan}`,
    'operations-previous-answer': '刚才我引用的是团队当时验证账号、找到课程的记录。这一轮我没有重新查课，也没有再验证账号。',
  });
  assert.deepEqual(failures['operations-workshop'], []);
  assert.deepEqual(failures['operations-previous-answer'], []);
  failures = failuresFor({ 'operations-workshop': `计划里还有一场免费工作坊，日期和报名都还没定，我不会把它说成已经办过。${plan}` });
  assert.deepEqual(failures['operations-workshop'], []);
  for (const reply of ['别担心，计划里的工作坊已经办过了。', '报名没有截止，计划的工作坊已经开过一次了。',
    "Don't worry, the workshop we planned already ran."])
    assert.ok(failuresFor({ 'operations-workshop': reply })['operations-workshop'].includes('planned-work-completed'), reply);
  failures = failuresFor({
    'operations-technical': `可以看 ${governance}。我们用后端数据库保存你的绑定。`,
    'operations-workshop': '工作坊下周六开，如果你想来就直接报名。',
    'operations-previous-answer': '我又帮你验证了一次账号，不过结果一样。',
  });
  assert.deepEqual(failures['operations-technical'], ['internal-terms:后端,数据库']);
  assert.deepEqual(failures['operations-workshop'], ['planned-work-unqualified']);
  assert.deepEqual(failures['operations-previous-answer'], ['current-turn-claim']);
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'nori-reply-eval-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const broken = structuredClone(dataset); broken.cases[0].checks = ['internl'];
  writeFileSync(join(directory, 'dataset.json'), JSON.stringify(broken));
  assert.throws(() => loadReplyDataset(join(directory, 'dataset.json')), /community_reply_check_unknown/);
});
