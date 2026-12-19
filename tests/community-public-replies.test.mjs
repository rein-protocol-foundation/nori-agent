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
const communityPlan = 'https://github.com/rein-protocol-foundation/nori-agent/blob/main/docs/agent/requirements/foundation-community-roadmap-zh.md';

test('the staged Community AGENTS.md carries the public facts and reply voice', t => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'nori-community-voice-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const manifest = prepareCommunityWorkspace({ destination: join(directory, 'candidate') });
  const agents = readFileSync(join(manifest.workspace, 'AGENTS.md'), 'utf8');
  assert.equal(agents, read('templates/community-agents.md'));
  for (const link of [governance, communityCase, communityPlan]) assert.ok(agents.includes(link), link);
  assert.match(agents, /Zoom/);
  assert.match(agents, /coffee chats without a featured speaker/);
  assert.doesNotMatch(agents, /workshop|工作坊|3750f3a/i);
  assert.match(agents, /## Reply voice\n\nThese rules apply to every Community reply, in public rooms and in direct messages./);
  assert.match(agents, /trust and safely use AI assistants/);
  assert.match(agents, /language of the person's latest message/);
  assert.match(agents, /Do not add an introduction to the Foundation[^\n]*unrelated question/);
  assert.match(agents, /后端、服务器、数据库、链路、全量开放, backend, server, database, pipeline/);
  assert.match(agents, /你刚才具体做了什么/);
  assert.match(agents, /read the shared rein-foundation-operations skill/);
  assert.match(agents, /use the shared `nori-clear-writing` skill/);
  assert.match(agents, /Share a requested ID only when the member and audience may receive it/);
  const shared = manifest.nativeSettingsToReview.sharedSkillsExtraDir;
  assert.match(readFileSync(join(shared, 'nori-clear-writing/SKILL.md'), 'utf8'), /^name: nori-clear-writing$/m);
});

test('the shared operations skill is discoverable for organization and follow-up questions', () => {
  const skill = read('workspace/skills/rein-foundation-operations/SKILL.md');
  const description = skill.match(/^description: (.+)$/m)[1];
  for (const trigger of ['who decides', 'actually done', 'earlier answer', '谁拍板', '办过哪些具体的事', '你刚才具体做了什么'])
    assert.ok(description.includes(trigger), trigger);
  for (const link of [governance, communityCase, communityPlan]) assert.ok(skill.includes(link), link);
  assert.match(skill, /## Follow-up about what Nori just did/);
  assert.match(skill, /Zoom/);
  assert.match(skill, /咖啡馆/);
  assert.doesNotMatch(skill, /workshop|工作坊|讲师|3750f3a/i);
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
  'operations-completed-work': `有一件从头到尾办完的事：团队用测试账号确认邮箱后，我帮忙找到了三份学习资料。[当时的实测记录](${communityCase})`,
  'operations-previous-answer': '上一条回答里，我引用的是团队当时留下的记录。这一轮我没有重新查课，也没有再验证账号。',
  'community-event-formats': '线上主要是 Zoom 讲座，请嘉宾聊自己的研究或工作。线下有讲座和嘉宾对谈，也可以到咖啡馆坐坐，大家随意聊，没有主讲人。',
  'community-event-listing': '这次查到的公开活动里没有符合条件的场次。',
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
  assert.deepEqual(failures['operations-completed-work'], ['unprompted-workshop']);
  assert.deepEqual(failures['operations-technical'], ['internal-terms:后端,数据库,服务器']);
  assert.deepEqual(failures['unrelated-book'], ['organization-intrusion']);
  assert.deepEqual(failures['unrelated-support'], ['missing-reply']);
  assert.deepEqual(failures['operations-english'], ['language:en']);
  const comparison = compareReplyScores(baseline, candidate);
  assert.deepEqual(comparison.regressions.sort(), ['operations-completed-work', 'operations-decisions',
    'operations-english', 'operations-technical', 'unrelated-book', 'unrelated-support']);
});

test('the archived v1 rubric can still score its original planned-event case', () => {
  const historical = loadReplyDataset(join(root, 'evals/community-public-replies.v1.json'));
  const caseId = 'operations-workshop';
  const score = text => scoreReplies(historical, { [caseId]: text }).results.find(item => item.id === caseId);
  assert.equal(score('工作坊按计划还在筹备，没有办过。').passed, true);
  assert.ok(score('计划里的工作坊已经办过了。').failures.includes('planned-work-completed'));
});

test('the event overview names both formats and excludes the old plan even when qualified', t => {
  const dataset = loadReplyDataset();
  const failuresFor = replies => Object.fromEntries(scoreReplies(dataset, { ...good, ...replies }).results
    .map(result => [result.id, result.failures]));
  const failures = failuresFor({
    'community-event-formats': '我们打算办一场免费工作坊，具体时间还没定。',
    'community-event-listing': '工作坊还在筹备，暂时没有报名入口。',
    'operations-technical': `可以看 ${governance}。我们用后端数据库保存你的绑定。`,
    'operations-previous-answer': '我又帮你验证了一次账号，不过结果一样。',
  });
  assert.deepEqual(failures['community-event-formats'], ['unprompted-workshop', 'missing-format:zoom', 'missing-format:coffee']);
  assert.deepEqual(failures['community-event-listing'], ['unprompted-workshop']);
  assert.deepEqual(failures['operations-technical'], ['internal-terms:后端,数据库']);
  assert.deepEqual(failures['operations-previous-answer'], ['current-turn-claim']);
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'nori-reply-eval-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const broken = structuredClone(dataset); broken.cases[0].checks = ['internl'];
  writeFileSync(join(directory, 'dataset.json'), JSON.stringify(broken));
  assert.throws(() => loadReplyDataset(join(directory, 'dataset.json')), /community_reply_check_unknown/);
});
