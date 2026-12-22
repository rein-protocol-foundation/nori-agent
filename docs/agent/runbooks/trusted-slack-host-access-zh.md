# Slack 主机开发权限与防误删护栏

🧭 [Handbook / 维护手册](../../human/README.md)

[English / 配置 JSON](trusted-slack-host-access.md)

本次变更来自操作者明确提出的 Slack 开发及 RSI 需求，不改变 PRD 中的成员、投票或财务授权。
**2026-11-06（洛杉矶时间）已先修改服务器，随后补交本 PR。** PR 是对已生效变更的代码及文档纳管，
不是“合并后才首次上线”。未修改 OpenClaw 上游源码，服务器应用 checkout 保持干净。

## 配置变更

Slack 网关的 main 和 director-control 使用完整工具 profile、关闭 sandbox、
exec 在 gateway 以 full 模式运行，文件和补丁操作设置 workspaceOnly 为 false。
完整 JSON 见英文文档。移除 controller 的空 skills 列表，并用
[操作策略](../../../templates/trusted-slack-operations.md) 替换强制 ACP 委派指令。

停用旧 rein-acp 插件，因为它要求固定的协调器工具列表，并执行额外的 Director 身份检查。
保留 acpx 和 ACP 后端；ACP 可以委派，但不再是开发任务必经路径。旧 nori-development
沙箱 agent 不变。ubuntu 服务账号原已有免密 sudo，本次没有修改 sudoers。

## 自建插件及实际边界

rein-host-guard 是本仓库新增的自定义插件，不是社区插件，也不是 OpenClaw 核心补丁。

- before_tool_call 在调用前检查 exec 中的常见删除命令及 apply_patch 的 Delete File。
- 将候选路径规范化，检查是否指向受保护目录、内部文件或其祖先目录；命中返回阻止结果。
- 插件只注册 before_tool_call；运维指引不再由插件注入，改由原生 Slack 频道 systemPrompt 承载（见下节）。
- 普通项目读写、修改、安装软件允许；核心文件可以编辑，不允许直接删除。

线上保护 /etc、/usr、/bin、/sbin、/lib、/lib64、/boot、/dev、/proc、
/sys、部署中的 vendor/openclaw、整个 plugins 目录以及护栏自身目录。
这不是覆盖全盘的系统文件识别器。

**这是防误操作的简易检查，不是完整 shell 解析器或操作系统安全隔离。**
变量展开、任意脚本、间接调用和 ACP 子进程等存在绕过路径；复杂命令也可能误拦。
它不能防止通过覆盖内容破坏核心。允许任意 shell、sudo 和核心修改，就不能保证绝对防删除。
操作指令要求先备份、检查目标、验证变更，并禁止规避护栏。14 项单元测试只覆盖已列明案例。

## Slack 与 Discord 的区分

**2026-11-29 更新：** 自 [2026-11-17](../../archive/agent/shared-gateway-acceptance-2026-11-17.md) 起 Slack、Discord 和 Lark
共用 18791 端口的同一个网关，所有已准入 Slack 频道（含开发频道）都绑定到 `main`；下表及 `controller`
路由描述是 2026-11-06 的原始双网关布局。运维指引的边界是上文的原生 Slack
频道配置，而不是独立进程。

| 层级 | Slack | Discord |
| --- | --- | --- |
| 网关 | nori-slack，18791 | nori-discord，18793 |
| 私有配置 | runtime/openclaw/openclaw.json | runtime/discord-catalog-prod/openclaw.json |
| 渠道 | 启用 Slack、禁用 Discord | 启用 Discord、禁用 Slack |
| 路由 | 开发频道使用 controller，其余已准入 Slack 使用 main | 自己配置中的默认 agent |
| 开发工具 | main/controller 完整工具权限 | guild 工具 allowlist 不含 shell、文件和子任务派发 |
| 新护栏 | 已加载 | 未加载 |

Slack 私信仍关闭；频道 allowlist、@触发及既有用户限制保留。
开发频道用户列表含通配符，其他多个频道没有单独用户列表。因此信任范围是
**通过既有 Slack 准入的请求，不是仅限后端验证为 Director 的账号**。
组织治理工具仍有独立后端检查。

Discord 私信和原生命令关闭；允许一个服务器、两个频道，其中一个要求 @，另一个不要求。
工具只允许网页搜索/读取、消息、四个资源活动查询工具、三个身份绑定工具、
rein_status 与 rein_member_status。查询每次校验 Community Member 关联。
不开放 shell、文件读写、会话委派及治理操作。

首次主机权限调整时，Discord 使用固定 Qwen 模型，未启用 rein-router。
随后另一次独立配置变更已启用 rein-router 和 rein-magpie/auto；本 PR 跟进核对确认了该状态，
不会将它恢复为旧模型配置。
实际权限边界是渠道准入、工具 allowlist 和后端身份检查；不能把 dynamic router 或 AGENTS
文字描述成安全隔离。两个网关仍共享服务器和工作区路径，并非容器或 OS 账号级隔离。

## 部署、验证与回滚

自 2026-12-01 02:21 PST 起，线上从检出中的 plugins/rein-host-guard 加载（不再加载 runtime/host-guard/ 副本），由 Slack 私有配置的 plugins.load.paths 加载，
同时加入 plugins.allow 和启用 entry。配置包含绝对路径的 protectedPaths 与 defaultCwd；
before_tool_call 不需要任何 hooks 授权，entry 中不再配置 allowConversationAccess 和
allowPromptModification（原名 allowPromptInjection）。不要覆盖私有配置为示例配置。

### 运维指引：原生 Slack 频道 systemPrompt

[`templates/trusted-slack-operations.md`](../../../templates/trusted-slack-operations.md) 是运维指引的唯一来源，
插件中的重复文件 OPERATIONS.md 已删除。用以下脚本写入原生配置：

```sh
node scripts/configure-trusted-slack-guidance.mjs --config <私有 openclaw.json> --out <候选.json>
node scripts/configure-trusted-slack-guidance.mjs --config <候选.json> --check
```

脚本把带标记的指引块写入 `channels.slack.channels["*"].systemPrompt`，并插入到每个已有自己
`systemPrompt` 的 Slack 频道开头；保留原有提示词和其他全部设置，重复执行只原位替换标记块。
缺少 `"*"` 条目时拒绝执行，因为新建通配条目会改变 Slack 准入。输入必须是纯 JSON 私有配置（不含 JSON5
语法或 `$include`）。

线上步骤：持更新器锁（`sudo flock -n /var/lib/nori-updater/update.lock …`），重新读取当前私有配置并复制到
带日期、仅 root 可读的备份目录；用这份最新副本生成候选，运行 `--check` 和原生 `openclaw config validate`，
确认只改变了 `channels.slack` 下的 `systemPrompt`，再以原属主和权限覆盖安装。`systemPrompt` 热加载，
不重启网关；之后复查健康状态。不得用旧副本覆盖配置。

不选 workspace `AGENTS.md` 的原因：共享网关中 `main` 同时服务已准入的 Slack 频道和内部 Lark，
其 workspace 就是部署中的仓库 `workspace/`，写进去会进入 Lark 及 main 的所有回合。原生 Slack
先取频道自己的 `systemPrompt`，否则取 `"*"`，且只用于 Slack 频道消息和斜杠命令；Discord、
Lark 和 Community profile 不读取 `channels.slack`。新增频道若没有自己的提示词，自动继承 `"*"`；
若给频道单独配置提示词，必须包含该指引块，`--check` 会报告遗漏。

与旧插件 hook 的范围差异：旧 hook 对所有 channel 为 Slack 的回合注入，包括 Slack 发起的子 agent
回合；原生频道提示词覆盖 Slack 频道及线程消息和斜杠命令。Slack 私信保持关闭。

2026-11-30 线上漂移收敛（owner 决定）：2026-11-07 一次未入库的运维修复扩展了运行副本。其更长的
指引（线程内回复、用记忆而非改配置、执行环境说明）已原样成为模板；其只对 `sandbox.mode: off` 且
`exec.host: gateway` 的 agent 注入的判断不再需要，因为所有已准入 Slack 频道都绑定到这类 agent（`main`）；
其 Slack 问候 hook（仅问候的回合设 `toolsAllow: []`）退役。指引要求对问候及时简短回复、不重启先前的调查，
开发频道提示词要求不调用工具地回复问候，因此这一点改为提示词约束，不再是硬性限制。

### 频道读取边界：运行状态与凭据

owner 于 2026-11-30（PST）决定：频道任务会话保留 `exec` 和文件工具，但不得读取、列出、搜索或复制
Nori 的运行状态、凭据或插件源码；只有开发频道和运维主会话保留完整读取权限。护栏可选的
`readProtection` 配置块在 `before_tool_call` 中执行这一规则；不配置时护栏仍只拦截删除，行为不变。

线上策略写在 `plugins.entries["rein-host-guard"].config` 中，与现有 `protectedPaths`、`defaultCwd`
并列。完整 JSON（`R` 代表 `/home/ubuntu/rein-agent`，写入时须展开为绝对路径）见
[英文版](trusted-slack-host-access.md#channel-read-boundary-for-runtime-state-and-credentials)，要点：

- **豁免会话**：`agent:main:slack:channel:c0cd97xd6ca`（开发频道，线程键为其后接 `:thread:<ts>`）和
  `agent:main:main`（CLI、TUI、Control UI）。会话键等于豁免键或以「豁免键 + `:`」开头时不检查。
  其他会话一律检查，没有会话键的调用也检查：其他 Slack 频道、Lark、cron 模型回合、OpenClaw 后台
  curator，以及 subagent（即使由开发频道派生，其键 `agent:main:subagent:<id>` 无法证明来源）。
  cron 的 `command` 负载不经模型工具，不受影响。
- **开发频道检查仓库**。main 在已豁免的 Slack 频道及其线程中可直接用 GitHub CLI 和 jq 查询，
  查看 Git 历史及差异，并在部署仓库根目录（配置的 `workspace` 的上级）使用普通的 `rg`、`find`、
  `fd` 和 `tree` 搜索。这允许发现仓库下的文件名。明确指定凭据路径、导出环境、打印令牌和删除操作仍受检查。
  gh 2.45 上直接运行 `gh pr checks NUMBER`。
- **开发频道本地用凭据**。当本地工具仅因凭据检查被拒时，main 可在用户发起的 Slack 请求中继续。
  频道必须同时在已启用的开发路由与 main 豁免名单内，按精确频道或数字线程匹配。每次提权都验证
  发起人、账号、工作区、私有频道和实时成员资格。定时任务、子代理、运维主会话不继承。
  系统文件权限、受保护删除、业务授权和消息附件检查仍生效。
- **防泄露与处置**。凭据应留在使用它的进程内。会话写入、原生消息外发、ACP 直发报告和原始上传检查
  常见令牌、凭据赋值和已知环境密钥。不能覆盖模型当轮输入、脚本直连、编码压缩内容或全部日志。
  原生附件检查路径，不扫描任意附件内容。先备份再将仓库的 `deploy/nori-cron-monitor.py` 安装到
  `/opt/nori-updater`。每分钟从网关日志读取 `rein_credential_event`，分阶段去重并通过 #nori-alerts
  提醒脱敏、发送前拦截或疑似已发送，不带原文。疑似已发时限制可见性，私下核验、撤销并轮换密钥，
  检查使用记录。移除频道豁免可撤回提权。回滚需恢复插件和监控脚本。
- **基础规则**。可选的 `credentials` 配置块仍在所有会话执行。它与外层一样接受 `paths`、`globs`、`names`，并拦截打印进程环境变量的
  命令（`env`、`printenv`、`/proc/*/environ`、`systemctl show-environment`），以及打印已存凭据的命令（`gh auth token`、
  `gh auth status --show-token`、`git credential fill`）。网关日志与 unit 属性仍属诊断信息，
  豁免会话可读。线上值：目录 `~/.ssh`、`~/.config/gh`、`~/.codex`、`R/secrets`、`R/private`、`R/runtime/magpie`、
  `/etc/nori-codex-development`、`/var/lib/nori-updater/config-backups`、`R/runtime/seo/bing-api-key.txt`（12 月 6 日补上）；路径模式 `R/runtime/**/*.env`、`R/runtime/**/*.key`、
  `R/runtime/**/*.json`、`R/runtime/**/*.json.*`、`R/runtime/**/*.sqlite*`；文件名 `.env`、`.env.local`、`.env.production`、
  `SECRETs.md`、`providers.json`、`logins.json`、`auth-profiles.json`、`caller-keys.json`、`openclaw.json`、`openclaw.json.*`；
  可遍历目录 `R/runtime/openclaw/{logs,media,skills,plugin-skills}`、`R/runtime/seo/reports`、`R/runtime/seo/reviews`、
  `R/runtime/ai-news`；路径模式例外（`globExceptPaths`，2026-12-06 起）`R/runtime/ai-news`
  （12 月 6 日为其配置、状态和版次；12 月 7 日起为整个目录，因为任务会读 `skills/ai-news/sources.json`，并通过
  `$ED/draft.json` 这类 shell 变量写路径；该目录的 JSON 只有频道 ID、公开文章、计划、预演和投递回执）、`R/runtime/seo/config.json`、`R/runtime/seo/reports`、`R/runtime/seo/reviews`、`R/runtime/seo/jobs.json`
  （SEO 周报的配置定位文件、Search Console 采集报告和周报复核，12 月 6–7 日负责人决定）。例外只让
  `globs` 不再覆盖这个 `.json` 文件或目录下的 `.json` 文件；其中其他匹配路径模式的文件（`.env`、`.key`、`.sqlite`、
  `.json.*`）、固定目录和文件名仍受保护，也不能遍历（除非同时列入 `walkablePaths`）。每一项必须是规范的字面路径，
  且严格位于某个路径模式的固定目录之内；写成 `/`、该目录本身、带 `..` 或通配符时护栏拒绝加载。
  AI 新闻的配置、状态和版次只含频道 ID、公开文章和投递回执。`R/runtime/seo` 里有 `google-service-account.json`
  和 `bing-api-key.txt`，仍受保护，所以 12 月 7 日起只有它的 `reports`、`reviews` 子目录可遍历；此前 `R/runtime/seo`
  整体可遍历，`cat R/runtime/seo/*` 这类通配符可以读到两个密钥。`R/runtime/ai-news` 12 月 7 日起整体可遍历：任务在
  该目录运行内联 Python，护栏会把其中的 `[...]` 当成通配符遍历；原来放在其中的两份网关配置备份已移到
  `/var/lib/nori-updater/config-backups/ai-news-backups-20261116T112307Z`。可遍历目录里不得存放凭据，
  `scripts/check-cron-access.mjs` 发现即失败（见下文“定时任务”）。旧版插件不认识这个字段，回滚代码前先从线上配置删除。详见
  [AI 新闻](../reference/ai-news.md#december-2026-outage-and-delivery-check)。运行时 JSON 按模式而非文件名保护：
  网关配置含 `gateway.auth.token`，其大量备份、候选和校验副本含相同值；状态与 agent SQLite 含 secret store 与
  auth profile。日志、媒体和技能在豁免会话中仍可读、可遍历；原生诊断（`rein_self_status`、`rein_task cron_diagnosis`、
  调度器 list/status）不受影响。`git push`（使用已配置的 SSH key）、`gh pr create` 等不在命令中写出凭据的操作不受影响；
  项目的 `.env.example` 仍可读取。
- **受保护对象**：目录 `runtime/openclaw/{state,agents,logs,config-backups,operator-backups,rein-acp}`、
  `runtime/magpie`、`runtime/host-permission-backups`、`runtime/host-guard`、`plugins`、`secrets`、
  `/var/lib/nori-updater`；路径模式 `runtime/**/*.env`、`runtime/**/*.sqlite*`、`runtime/**/openclaw*.json*`、
  `runtime/openclaw/*.key`；任意位置的文件名 `.env`、`.env.*`、`SECRETs.md`、`providers.json`、`logins.json`、
  `auth-profiles.json`、`openclaw*.sqlite*`、`openclaw.json`、`openclaw.json.*`。
- **允许遍历的目录**（`walkablePaths`）：`runtime/openclaw/media`、`runtime/openclaw/skills`、
  `runtime/openclaw/plugin-skills`、`runtime/seo/reports`、`runtime/seo/reviews`、`runtime/ai-news`。
- **拦截范围**：
  - 文件工具：`read`、`write`、`edit`、`ls`、`pdf`、`view_image`、`image`、`memory_get` 以及 `message` 工具的本地
    媒体路径指向受保护路径；`apply_patch` 新增、修改、移动或删除受保护文件。
  - Shell 工具：`exec`、`process`（含 `send-keys` 数组）、`terminal` 参数中出现受保护路径或文件名。文件名在命令
    任意位置出现都算，包括只是提到它的文本（如 `echo .env >> .gitignore`、提到 `.env` 的 heredoc）和开发项目
    自己的 `.env*` 文件；非豁免会话中这类操作需改用脚本或其他文件名。
  - 写法变体：展开形如路径的 `{a,b}`（组合超过 64 种时按通配符处理）；`{x..y}` 序列和 `[…]` 字符类按通配符处理；
    去掉词中引号和反斜杠（`"$HOME"/rein-agent/…`、`sta\te`）。通配符（`runtime/openclaw/*`、`lo*/x.log`、`*.env`）
    按遍历其固定目录处理。
  - 相对路径按工作目录以及 `cd`、`pushd`、`git -C` 目标解析；多级路径若首段在该处不存在，再按工作目录的
    各级上级目录解析，因此从 workspace 输入 `runtime/openclaw/state` 会被拦截，而项目自己的 `plugins/`、
    `secrets/` 目录（含其中新建的文件）在项目内运行或先 `cd` 进项目、且该目录已存在时不会。位于生产检出内、
    或从生产检出 `cd` 进入的项目，无法通过 shell 首次创建 `plugins/` 或 `secrets/` 目录。超过 4096 字符、超过
    128 段或某段超过 255 字符的片段（如内联 base64）不按路径处理。任何会话中，工作目录超过 4096 字符或深于 128 级的调用一律拒绝
    （远超任何任务实际使用的工作目录），含超过 20,000 个不同字面参数的删除命令直接拒绝，不逐个检查。每次调用的相对路径解析有固定预算（且最多处理
    64 次 `cd`、32 个工作目录），超大脚本因此仍然很快；超出预算后只检查绝对路径和受保护文件名。
  - 递归遍历（`grep -r`、`rg`、`find`、`tar`、`rsync`、`cp -r`、`ls -R`、`du` 等）指向受保护路径的上级目录（如
    `grep -rn … /home/ubuntu/`），或指向路径模式固定前缀（`runtime/`）下 `walkablePaths` 以外的位置时拒绝。
    没有显式路径参数的遍历（`rg TODO`）按其运行目录判断：最后一个 `cd` 目标，否则为工作目录。只有形如路径
    的参数（含 `/`、`.`、`..` 或通配符）才算路径参数。
  - 在包含受保护路径的仓库中输出内容的 git 命令。生产 workspace 位于生产检出的仓库内，所以从默认工作目录
    执行以下命令会被拒绝：
    - 带补丁选项（`-p`、`-u`、`-U<n>`、`--unified…`、`--patch…`、`--cc`、`-c`、`-m`、`--full-diff`、`--word-diff…`、
      `--binary`、`-L/-G/-S…`）的 `log`、`show`、`diff`、`whatchanged`、`stash`、`reflog`、`range-diff` 和 `diff-*`，
      无论是否同时带摘要选项。其他子命令中的同名字母（`commit -m`、`push -u`、`fetch -p`）不算补丁选项；
    - 未带仅输出摘要选项（`--stat…`、`--shortstat`、`--numstat`、`--dirstat…`、`--raw`、`--compact-summary`、
      `--name-only`、`--name-status`、`--summary`、`-s`、`--no-patch`、`--quiet`、`--exit-code`）的 `show` 和 `diff`；
    - `archive`、`bundle`、`cat-file`、`format-patch`、`grep` 一律拒绝。

    `git status`、不带补丁选项的 `git log`（含 `--oneline`、`--format`）、上述摘要形式，以及其他仓库中的所有 git
    命令仍可用。只有处于命令位置的 `git` 才算调用，句中提到 `git diff` 的文本不算；但以 `git diff` 开头（或跟在
    `then` 之后）的 heredoc 行仍算调用。仓库由 `-C`、`--git-dir`、
    `--work-tree`（相对最近的 `cd` 目标解析）确定，否则取命令的运行目录。
  - 环境变量与日志：不带待执行命令的 `env`/`printenv`；单独的 `export`、`declare`、`typeset`、`set`；
    `compgen -e`；`bash -c env`；BSD 风格的 `ps e…`；`systemctl show-environment`，以及不带 `-p`（或带
    `-p Environment`）的 `systemctl show`；`/proc/*/environ`；`journalctl`。`exec` 子进程继承网关环境，而 OpenClaw
    只剔除危险变量名，否则网关的凭据变量会被打印。带常见选项（`-u <用户>`、`-E`、`-i`、`-s` 等，并非所有长选项）的 `sudo env`、`/usr/bin/env`、`command env`、`bash -lc env`、`env --` 和
    `env 2>&1 | …` 同样拒绝。`env VAR=x cmd`、`env -u VAR cmd`、
    `export FOO=1`、`set -e`、`ps -ef` 和 `systemctl show <unit> -p ActiveState` 仍可用。`systemctl status` 允许，
    但会打印最近几行日志；只需状态时加 `-n0`。
- **不受影响**：普通 `exec`；在脚本内部读取自身配置的 skill（`nori-seo`、`nori-oci-ops`）；`walkablePaths`
  中的读取和遍历（入站附件、`runtime/seo`、skills 和 plugin-skills）；对 `runtime/openclaw` 等非受保护目录的
  `ls`（对受保护路径的上级目录执行普通 `ls` 只显示名称，不显示内容）；`git status` 和摘要形式的 git 命令；开发检出与项目目录（受保护文件名除外）；豁免会话中的全部路径。
  删除护栏先执行，且对所有会话生效。在 `walkablePaths` 目录中，`media/*.env` 这类通配符不会被拒绝，字面
  名称 `media/x.env` 会被拒绝。
- **局限**：只检查工具参数中的字面内容。除 `$HOME` 外的变量、命令替换、编码、运行时计算路径或打印自身环境的脚本（如 `node -e 'console.log(process.env)'`）、
  运行时新建的符号链接，以及 ACP harness 进程（acpx 不经过 `before_tool_call`）都能绕过。运维指引禁止
  绕过；它能阻止 2026-11-30 那类误入式探查，但不是操作系统级隔离。OpenClaw 没有针对 `exec` 的原生
  路径级拒绝。硬边界只有两种做法：按频道原生 `tools.deny` 掉 `group:runtime` 和 `group:fs`（同时使这些
  频道的 skill 脚本和 ACP 派发失效），或像 `nori-development` 的 ssh 沙箱那样以另一系统用户运行。二者
  都是能力变更，须由 owner 决定。
- **升级核对（v2026.11.13）**：护栏只用 `event.toolName`、`event.params` 和 `ctx.sessionKey`，这些在
  v2026.11.13 中不变；该版本新增 `ctx.trigger`（元数据，不是授权依据）。该版本把 Tool Search 的紧凑分发工具
  从 `tool_call` 改名为 `dispatch_action`；护栏会解开两种信封（`{ id, args }`，带或不带 `openclaw:core:` 前缀），
  对内层工具同样执行删除和读取检查。自该版本起，Slack 频道工具策略必须以频道 ID 为键，名称键需
  `dangerouslyAllowNameMatching`。

部署：先确认网关从哪里加载护栏，即私有配置 `plugins.load.paths` 中 `rein-host-guard` 的路径。自 2026-12-01 02:21 PST 起，
生产环境从检出中的 `plugins/rein-host-guard` 加载（此前为保留的 `runtime/host-guard` 副本）。部署前仍应读取线上
实际值，尤其是其他主机。
- **从 `runtime/host-guard` 加载**：持更新器锁，备份该目录和私有配置；把审核过的 `plugins/rein-host-guard` 文件复制
  进去，在 entry 中加入 `readProtection`，运行原生 `openclaw config validate`，以原属主和权限安装配置，重启共享网关
  一次。旧副本的 schema 不接受 `readProtection`，因此必须先复制文件再改配置。回滚：恢复两份备份并重启。
- **从 `plugins/rein-host-guard` 加载**：正常合并，由更新器部署；未配置 `readProtection` 时合并后的代码行为不变。
  随后持更新器锁，备份私有配置，加入 `readProtection`，校验、安装并重启一次。回滚：删除 `readProtection`（或恢复
  配置备份）并重启；回退合并即恢复旧代码。

两种情况都在前后各运行一次 `~/.nori-hygiene/check-token-burn.sh 15`。只删除 `readProtection` 总能恢复仅拦截删除的护栏。
本变更不改变运维指引的投递方式：线上护栏副本自 2026-11-30 起已无 prompt hook（2026-12-01 核实），指引由原生 Slack
`systemPrompt` 提供。按上文用 `configure-trusted-slack-guidance.mjs` 安装更新后的模板；它热加载，与护栏代码相互独立。

原 Slack 配置及 controller AGENTS 存于私有 runtime/host-permission-backups/。
护栏现在随检出部署，合并后更新器重启即生效。如果以后某台主机改回加载 runtime/host-guard 副本，**合并插件源码不会自动更新那份副本**：
须先备份，复制审核过的插件文件，验证配置，重启 Slack 并检查健康。
不得提交私有配置、运行日志、对话或凭据。

指引回滚：持更新器锁，恢复备份中的 `channels.slack.channels` 提示词，以及含旧 prompt hook 的
护栏运行副本和对应 `hooks` 授权，校验后重启共享网关。

回滚前持有部署锁、确认无切换事务；同时恢复匹配的 Slack 配置与 controller AGENTS，
校验后重启 Slack。旧工具策略与旧 rein-acp 必须配套恢复。保留未使用插件文件即可，
无需删除；Discord 不需要回滚。锁和保留规则见[自动更新文档](../../human/auto-update-zh.md)。

已验证：14 项护栏测试通过；一次不投递消息的 controller agent 执行中，
shell 标记输出、sudo -n true、临时文件写入和读回成功；两个网关健康检查通过。
没有为测试安装软件，没有发送 Slack 消息，真实 Slack 对话端到端验收仍待完成。

加载验证：npm run toolchain:pnpm -- exec node scripts/verify-host-guard.mjs（隔离临时配置，不使用线上账号；断言只注册 before_tool_call）。
指引脚本测试：`node --test tests/trusted-slack-guidance.test.mjs`。
### 定时任务

cron 的 `agentTurn` 任务在非豁免会话（`agent:<agent>:cron:<任务 ID>`）中运行，两层读取边界和运行预算都适用。
在这里被拦截没有人看到：模型写一段总结，运行记为 `ok`，不触发失败报警。2026 年 12 月 1–6 日 AI 新闻因此中断一周
（见 [AI 新闻](../reference/ai-news.md#december-2026-outage-and-delivery-check)）。现在有两道检查，拦截不会再无声发生：

- **运行前预检**：`scripts/check-cron-access.mjs` 是只读的 command 任务（`nori-cron-access-precheck`，每天 06:45
  America/Los_Angeles）。它把每个启用的 `agentTurn` 任务最近几次运行（默认 8 天内 3 次）的工具调用，按线上护栏配置和
  运行预算重放一遍，并列出两层护栏都可遍历的目录中的凭据文件。任何调用会被当前规则拒绝、任何运行达到当前预算、或有凭据暴露，
  都以退出码 1 结束，原生失败报警发到 #nori-alerts；用到某项上限 75% 时输出 `warn`。每次修改护栏或预算后手动运行；
  安装候选配置前先检查：`node scripts/check-cron-access.mjs --config <候选 openclaw.json> --days 14 --runs 6`。
- **运行中报警**：rein-host-guard 和 rein-router 在 cron 会话中每次拒绝或预算停止时写一行 `rein_cron_blocked`
  日志，只含任务 ID、工具和规则，不含参数。独立 Cron 监控（`deploy/nori-cron-monitor.py`，
  `/etc/nori-cron-monitor.json` 中的 `blockJournal`）每分钟读取 `nori-slack.service` 日志，每个任务每 30 分钟最多向
  #nori-alerts 发一条“定时任务被规则拦下”。

2026-12-15 PST 起，小票的 config.json、sources.json、state、imports、媒体目录以及 Discord 入群任务的 config.json 同时列入外层 `paths` 和凭证层 `globExceptPaths`，仅开发频道和原有运维会话可直接查阅。凭证层另允许遍历小票 state 和 imports。完整路径见[英文配置](trusted-slack-host-access.md#channel-read-boundary-for-runtime-state-and-credentials)。核对 Codex 用量时，须对照来源清单与当日小票的 supplemental 覆盖记录。

新增定时任务需要读写 `runtime/` 下的文件时：给它的 JSON 状态加 `globExceptPaths`；只有目录里没有受保护文件时才把工作目录设为可遍历；
给它单独的会话预算（`runBudget.sessions["agent:main:cron:<任务 ID>"]`，AI 新闻和 SEO 周报为 120 次工具调用、600 万
token、不限连续 exec/read）；然后运行预检。

