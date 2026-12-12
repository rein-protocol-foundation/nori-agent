# CMO Nori 本地运行

使用独立测试配置和合成资料演练。主机管理员明确授权后，才将同一流程用于托管配置。CMO 的插件配置、cron 绑定和看板使用同一 SQLite 路径。

## 配置命名 agent

保存当前配置与 cron 列表。用 `0700` 建立本地测试所需的私有目录，再准备一份仅服务账号可读的设置文件。OCI 由网关和独立编辑账号访问的队列目录按[运营库权限](cmo-editor-terminal.md#配置运营库权限)配置，agent 工作区、配置和 cron 绑定继续由其服务账号管理。以下路径和标识都是合成示例。

```json
{
  "workspace": "/srv/nori/cmo/workspace",
  "agentDir": "/srv/nori/cmo/agent",
  "dbPath": "/srv/nori/cmo/state/editorial.sqlite",
  "cronBindingsPath": "/srv/nori/cmo/state/cron-bindings.json",
  "model": "provider/embedded-tool-model",
  "delegates": [
    {
      "agentId": "main",
      "channel": "slack",
      "accountId": "internal",
      "conversationId": "CSYNTHETIC1",
      "senderId": "USYNTHETIC1"
    }
  ],
  "supervisors": []
}
```

选择支持工具调用的已配置 OpenClaw 模型。委派要求原生频道认证的操作者，并匹配以上频道、账号、会话和发送者。监督授权可填写相同结构，指定已注册的监管 agent 和其专用操作者入口。监督工具可查看、按版本纠正和暂停。获授权的宿主运营者从管理 CLI 恢复发行。

需要授权 Slack 频道内所有当前成员时，在同一设置文件的顶层增加 `slackMemberChannels`。每项填写实际入站 `agentId`、`accountId`、原生 `workspaceId`、原生 `channelId` 和现有 bot 的 `botTokenEnvVar`。使用精确的私有频道 ID，bot 必须加入两个频道，并能调用 `auth.test`、`conversations.info` 和 `conversations.members`。当同时配置频道成员与 owner 时，该频道的成员规则优先。其他会话的独立 owner 绑定继续有效。成员操作依赖原生 Slack 入站事实，并在每次委派、队列访问或监督操作前重新检查 Slack 成员资格。

从 Slack 委派时，CMO 使用会话级只读工作区沙箱。通过顶层 `sandbox` 选择已配置的 OpenClaw 沙箱后端，默认 Docker。部署前确认该后端就绪，并确认当前 Slack 权限范围覆盖两个频道。配置脚本保留原有 Slack 频道工具与用户规则，在原精确工具名单上添加 `rein_cmo_delegate` 和 `rein_cmo_supervise`。前者用 OpenClaw 插件的 `runtime.subagent.run` 宿主入口交给独立 CMO 工作区，后者查看队列、按版本纠正或暂停。新增频道规则没有通用委派权限。Main 最多等待 75 秒。子运行完成后，Main 收到该次运行的摘要和已保存的正文；超过时限时，插件为原 Slack 线程安排回报。运维人员可在 runs 视图查看回程状态。交给 Main、宿主确认送达和 Slack 消息链接是三种不同的证据。遇到送达结果不明，先查看原线程。同一轮 Main 重试或改写任务会复用已有运行。固定版本 2026.11.13 的普通 Slack 入站无法把网关重投后的新运行和原消息可靠关联，遇到重复入站时需核对原线程与编辑队列。暂停期间系统拒绝启动新任务。

```sh
node scripts/configure-cmo.mjs current-openclaw.json candidate-openclaw.json cmo-settings.json
OPENCLAW_CONFIG_PATH="$PWD/candidate-openclaw.json" openclaw config validate
```

升级已有频道时，用相同设置重新生成候选配置。核对差异只替换原 CMO 频道说明，并保留频道里的其他提示、工具权限和 CMO 当前模型。核对 CMO 独立工作区中 AGENTS.md 与 cmo-editorial/SKILL.md 的实际内容，初始化会跳过已有文件。

检查配置差异、全局工具限制和安装路径，再按现有流程启用候选配置。如果保留独立 owner 入口，核对原生 `sessions_spawn` 可用。全局工具策略若已使用显式许可名单，确认获授权频道可用两个 CMO 专用工具，CMO agent 可用编辑工具。CMO 本体独立约束工作区、模型和工具面。

## 查稿与新建稿件

成员问待审稿时，Main 先查看编辑队列，队列为空就回复为空。该 Main 运行首先选择查看队列或稿件历史后，CMO 插件拒绝其后续委派、纠稿和暂停。这个边界依据同一轮实际调用的操作；首次选择操作仍由 Main 根据成员原话判断。如果成员明确要求先看再写，Main 一次交给 CMO 处理。成员明确要求纠稿时，从准备纠稿入口按原文选择目标，宿主核对已有版本后保存。

新建基金会 X 稿时，工具表明交付物为 `x_draft`。首次 CMO 运行正常结束却没有保存稿件时，若仍在前台等待、权限有效且没有其他已提交的编辑改动，插件会在同一私有会话启动一次补稿。两个运行共用 75 秒等待预算，后台各自记录用量，原任务最多保存一份稿件。迟到的首次结果、未确认的执行和过期授权不会触发补稿。明确指定其他平台时，文案可以直接交付。成员只说「写点东西宣传一下」时，CMO 可以先写并保存，Main 把正文交给成员，并说明发布前需要账号所有者确认平台和正文。确认针对一份稿件的当前正文。如果这类稿件改过正文，所有者要重新确认。升级前的待发旧稿也需要确认，因为当时没有记录成员指定的平台。终端编辑仍负责最后的审稿与发送。

## 授权公开来源

CMO 可以保存引用公开链接的草稿。发布资格按稿件的完整来源 URL 检查。授权仓库首页只覆盖首页；引用某个 PR 的稿件需要单独登记该 PR 的公开链接。由获准写运营库的主机操作员核实内容、用途和有效期后执行。例如，下面的命令需要先让 `NORI_CMO_DB` 指向获准操作的库：

```sh
node scripts/cmo-nori.mjs approve_source --input - <<'JSON'
{"sourceUrl":"https://github.com/rein-protocol-foundation/nori-agent/pull/409","reason":"已核实公开 PR，可用于核对这次 iMessage 修复的说明"}
JSON
```

操作员可以在 JSON 中指定未来的 `expiresAt`；省略即持续有效，直到撤销。通过 `revoke_source` 传入同一 URL 和撤销原因即可撤销。已授予的来源可供其他草稿复用，页面也可能发生修改。编辑仍要核对正文并在终端操作发布。

## 委派与调度

在已配置的 Slack 频道里按平时的说法交办，比如「帮我把这周的修复写成一条给开发者看的推」。Main 根据用户要的结果委派一次，回到原线程交付正文。问「现在有哪些稿子等我看？」时，Main 直接查看队列。独立 owner 入口继续使用 `sessions_spawn`，参数为 `runtime=subagent`、`agentId=cmo-nori` 和具体任务。验收时在后台核对原始入站、子运行、稿件操作和原线程的最终回报。

```sh
node scripts/install-cmo-cron.mjs "$PWD/active-openclaw.json" /path/to/openclaw
OPENCLAW_CONFIG_PATH="$PWD/active-openclaw.json" openclaw cron list --all --agent cmo-nori --json
```

安装器以声明键复用 job ID，新建作业初始禁用。作业使用 CMO 身份和隔离会话，结果保留在宿主，无频道投递。按实际需要启用并单次触发作业，核对运行记录、耗时与模型返回的用量。发帖窗口每周二、四、六，时间按洛杉矶时区。测量和发帖作业在离线阶段检查队列与可用观测。状态页分别返回账号绑定、最近一次导入和暂停原因。本次查询不会检测 X 登录。小时作业处理已导入的线索；尚无导入时应告知成员还没有采集帖子。

从旧版本升级时，核对私有 CMO 工作区中的 AGENTS.md 和 skills/cmo-editorial/SKILL.md，将本次改动合入这两份说明，保留本地定制。工作区初始化会跳过现有文件。按上面的 install-cmo-cron.mjs 命令重新登记原有作业，核对 discovery 和 publishing 的提示以及各作业原有的启停状态。

操作者在有人工在场的 twitter-cli 会话中读取或处理获准发送的帖子，再将线索、回执或指标录入运营台账。若登录过期，先由操作者在本地登录并确认账号，再重试读取。通过发送意图、回读正文和作者数字 ID 核对状态。模糊回执进入人工核对，保持领稿与发送历史。 [部署与人工操作](cmo-nori-deployment.md)

## 验证与撤回

```sh
node --test tests/cmo-runtime.test.mjs
pnpm run verify:plugin
```

原生验证使用固定版本 OpenClaw 与回环合成模型，验证频道入口、委派回执、子任务入库和父会话回报。验收时核对普通频道拒绝、监督绑定撤回、cron 再运行、已存队列在重启后仍可读取，以及失去连接时的记录。运行次数和用量是执行证据，发布证据来自已回读的帖子 ID。停用时先禁用 CMO job IDs 并核对在途状态，随后移除 CMO agent、本次委派增量和插件配置。保留 SQLite 数据、待核对状态和接收回执。
