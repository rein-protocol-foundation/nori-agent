# OCI 运维与授权发布记录

本目录及下列三份 OCI 记录按用户于 2026-11-07 UTC 的明确要求提交到公开 GitHub 仓库，包括本次运维 Memory、内部费用和迁移计划。授权范围仅为本次指定记录，不构成导出其他运行 Memory、凭据、成员资料或财务记录的一般许可。`.gitignore` 对 `runtime/` 的规则保留。

## 查询能力

- [nori-oci-ops skill](../../../workspace/skills/nori-oci-ops/SKILL.md)：通用只读查询方法；主机、实例、卷、备份、监控与费用脚本。使用 Instance Principal，不存储 API key。
- [OCI CLI 接入与权限验收](../../archive/agent/oci-cli-readonly-access-2026-11-07.md)：安装、IAM 作用域、查询和实际 Nori 工具调用证据。

## Token 失控应急（OpenClaw 2026.11.13 起）

适用场景：`~/.nori-hygiene/check-token-burn.sh` 报 ALERT，或者某个会话在连续调用模型、停不下来。这一节由 #296 在 2026-12-01 02:44 PST 的事件后加入。

1. **先中止失控会话，不要直接停网关。**
   - **首选：在失控线程里发 `@Nori stop`。** #313 的 `rein-run-stop` 从 2026-12-01 03:12 PST 起启用，所有已准入的成员都能用。#309 的验收里，测试账号发出后约 2.1 秒就中止了正在运行的轮次。它停不了这个线程派生出去的子代理。
   - **发了 stop 仍有调用，或者需要连子代理一起停时，**在主机上以 `ubuntu` 用户运行：

     ```sh
     cd /home/ubuntu/rein-agent
     OPENCLAW_CONFIG_PATH=$PWD/runtime/openclaw/openclaw.json OPENCLAW_STATE_DIR=$PWD/runtime/openclaw \
       ./.toolchain/node_modules/.bin/node vendor/openclaw/openclaw.mjs gateway call sessions.abort \
       --params '{"key":"<sessionKey>"}' --json
     ```

   - 返回 `"status":"aborted"` 后，观察 Magpie 的 `usage.jsonl` 约 1 分钟。会话里如果还有排队的输入，中止之后可能还会再起一轮。
2. **仍然停不下来，再停网关**：`sudo systemctl stop nori-slack`。
3. **重启前检查续跑标记。** 网关关闭时，11.13 会给仍有活跃 run 或排队输入的会话写入 `resumeAfterRestart` 标记，启动时对每个标记续跑一轮（`[restart-resume] startup restart resume` 日志）。
   - 只读检查：`runtime/openclaw/agents/<agentId>/agent/openclaw-agent.sqlite` 的 `session_nodes.entry_json` 里有没有 `resumeAfterRestart`。
   - 如果失控会话带着这个标记，重启后它会再跑一轮。清除标记的原生方法还没确认。在那之前，如果必须清除：先持 `sudo flock -n /var/lib/nori-updater/update.lock`，带日期备份该数据库（连同 `-wal` 文件），记下改动和回滚步骤，再从 `entry_json` 里删掉这一个键。
4. **检查 continuation 的状态**（只读）：`runtime/openclaw/rein-acp/continuation.sqlite` 的 `flows` 表里有没有 `waiting` 的 Flow，`spawns` 表里有没有未结算的 run。终态 Flow 不会被唤醒（#282），waiting 的 Flow 最多只会被唤醒一次。
5. **重启。** 重启后跑 `check-token-burn.sh 15` 和 `check-wake-282.sh`，并把时间（PST）、数字和做过的操作报告给主线程。

## 线上配置改动：热重载会重启渠道账号（OpenClaw 2026.11.13）

本节由 #264 / #369 在 2026-12-01 加入。证据来自固定版本的源码和当晚的线上日志。

### 哪些改动会重启渠道账号

| 配置路径 | 2026.11.13 的处理 | 渠道账号 |
| --- | --- | --- |
| `plugins.*`、`plugins.entries.<id>`、`plugins.load` | 热重载，执行 `reloadPlugins`、`disposeMcpRuntimes` | 通常会让 Slack 重启（`reason: plugin-reload`），因为 Slack 有 native commands。被替换的渠道插件也会重启 |
| `channels.slack.*`：新增一个频道键（例如 `channels.slack.channels.C123`） | 热重载 | 整个 Slack 渠道重启 |
| `channels.slack.*`：只改已有条目的叶子字段（`enabled`、`requireMention`、`users`、`allowBots`、`systemPrompt`、`tools` 等） | 不重启，下一条消息时读取新配置 | 不重启 |
| `channels.feishu.*` | 热重载 | 只重启 Feishu/Lark |
| `messages.queue` | 无需动作 | 不重启 |

### 重启期间会发生什么

- **Socket 断开再重连。** Slack 渠道重启时，会先关闭 socket-mode 连接再重新建立。替换前，网关要等已接收的工作做完（日志里会出现 `Waiting for admitted plugin cleanup…` 和 `Plugin retained references (queued)…`），每轮最多等 60 秒。
- **已确认的事件不会丢。** 已写入持久 ingress 队列并向 Slack 确认过的事件，重启后会补处理。
- **断开期间的事件不确定。** 没有 socket 的那段时间里 Slack 发来的事件，能不能补上要看 Slack 自己的重投。仓库代码里没有保证。
- **当晚的实际情况：**
  - 07:43 PST 的 `plugins.*` 写入：Slack 在约 0.5 秒内重连。
  - 10:40 PST 写入 `channels.slack.*` 加 `plugins.entries.*`：主线程卡了 22.5 秒（`channels.slack.start-account-handoff`），一条 app_mention 晚了 67 秒才到。
  - 用 `conversations.history` 只读检查了 Nori 所在的全部 20 个频道，覆盖 07:43、09:46、10:14–10:36、10:40、10:47 这些窗口。这些窗口里没有真实用户发消息，因此没有消息丢失。

### 规则

1. **会重启渠道账号的改动一律走计划内重启。** 包括 `plugins.*`、在 `channels.slack.channels` 里新增频道，以及任何会重启 Slack 的写入。不要依赖热重载。
2. **计划内重启的步骤：**
   - 先挑一个安静的时间段；
   - 持更新器锁，备份到带日期的目录；
   - `systemctl stop nori-slack` → 写入配置（属主不变，0600）→ `systemctl start nori-slack`；
   - 网关就绪后，先在 `#rein-agent-test` 发一条基线消息，确认能收到回复；
   - 前后都跑 `check-token-burn.sh` 和 `check-wake-282.sh`。
3. **回滚用同样的方式：** stop → 还原备份 → start，然后再发一条基线消息。
4. **查 Slack 入站被丢弃的原因要看文件日志，不要看 journal。** 原因写在 `runtime/openclaw/logs/openclaw-<日期>.log` 的 `slack-auto-reply` 模块里：`"Slack inbound event rejected during preparation"`，`reason` 字段说明是哪道门拦下的。journal 里只有 app_mention 的 `Inbound` 行。

### 测试 harness 的消息算作 bot 消息

- **为什么会被丢弃。** `scripts/slack-test-cli.mjs` 用测试账号的 user token 经测试 app 发消息，Slack 把这些消息标成 bot/app 发出。如果频道配置是 `allowBots: false`（`"*"` 通配条目就是这样），2026.11.13 会以 `bot-disabled` 把消息丢掉，不创建任何会话。
- **对 @ 类验收的要求。** 用来做 @ 类验收的测试频道，需要一个显式条目，带 `allowBots: "mentions"`，`users` 只放测试账号。`#rein-agent-test` 和 `#rein-board-test` 已经这样配置。`#nori-test-public`（C0CNGBCMJBC）和 `#nori-test-participation`（C0CNJE4LBMF）保留下来以后用，需要时按同样方式加显式条目。
- **参与对话无法用 harness 验收。** participation 按设计忽略 bot 消息（`SenderIsBot`，原因记为 `bot-or-self`）。要验收，需要测试账号在 Slack 客户端以真人身份发消息。按 owner 的规定，不能在 owner 的 Chrome 里切换账号，所以这一项记为跳过，由 CI 覆盖。

## 运维临时文件与沙箱可读范围（#380）

开发沙箱（`nori-development`，SSH 后端）以宿主上的 Unix 用户 `nori-dev` 身份运行，能读到宿主 `/tmp` 里所有人可读的文件。2026-12-01 排查时发现它能读 5,684 个别人留下的文件，其中有完整仓库副本（含插件源码）、issue 和 Linear 导出、运行时转储，以及 root 的配置候选。这次已对高风险项执行可回滚的 `chmod -R o-rwx`，备份在 `/var/lib/nori-updater/config-backups/tmp-lockdown-*`。

**规则：**
- **运维临时文件只给自己看。** 在宿主上开始任何运维或 agent 会话时先执行 `umask 077`。优先用 `d=$(mktemp -d)` 建 0700 的私有目录，不用固定的 `/tmp/<名字>`。仓库副本、配置、导出和运行时转储不要放在所有人可读的位置。
- **任务结束就清理。** 任务关闭时删除自己的临时文件，并在交接里写明。
- **暴露检查（只读）。** 部署和线上测试后，和 token、wake 检查一起跑：

  ```sh
  sudo -u nori-dev find /tmp -xdev -type f -readable -not -user nori-dev
  ```

  正常结果只应有 Codex 沙箱的 `codex-bwrap-synthetic-mount-targets-*/lock`。看到仓库副本、配置、导出、转储或像凭证的文件名，就记为告警：先对它执行 `chmod o-rwx`（先备份原 mode），再找属主确认。不读文件内容。

## 历史记录与 Memory

- [运维 Memory 索引](oci-memory-index.md)：一个 Git 管理的 OCI 记忆文件，通过原生 `memory.search.extraPaths` 接入检索，与共享 skill 和私有运行记忆分离。
- [最终升级结果、费用与迁移计划](../../archive/agent/oci-server-upgrade-and-migration-2026-11-07.md)：已完成 6 OCPU / 48 GB、200 GB 升级及尚待执行的迁移安排。
- [前期预算与执行过程](../../archive/agent/oci-trial-performance-budget-2026-11-06.md)：保留先前测量、预算假设及接续结果；最终状态以更新报告为准。

所有数字均为各文档所记时点的观测或估算；查询当前状态时重新取证。迁移日期是计划，既不代表已完成，也不创建自动任务。

## Skill 安装与验证记录

2026-11-07 UTC：源码位于 `workspace/skills/nori-oci-ops/`；当时主机的原生 managed skill 安装分别位于 `runtime/openclaw/skills/nori-oci-ops/` 和 `runtime/discord-catalog-prod/state/skills/nori-oci-ops/`。两个网关的 `skills info nori-oci-ops --agent main --json` 均返回 eligible/modelVisible=true。生产配置、渠道权限及上游源码没有为此改动。

已完成 skill 格式校验、脚本全部查询节的主机实测、费用分页/精确小数/币种分离/缺失金额/空结果检查，以及非法日期与非 OCI 主机元数据失败检查。隔离的原生 Nori agent 验收实际读取 skill、调用备份和单日费用查询、读取 Memory，并将迁移识别为待执行计划；共 6 次工具调用、0 次工具失败。认证服务健康探针通过。这不是实时 Slack/Discord 用户会话验收、备份恢复演练或 8 路并发负载测试。

上述早期验收使用直接文件读取，证明文件可读，未证明原生记忆检索。原始测试状态与运行配置保留在服务器私有目录，不提交。

## 原生记忆接入

使用[配置片段](../../operations/oci-memory.example.json)中的 `memory.search.extraPaths` 注册唯一的 OCI 运维记忆文件。该相对路径以实际 `workspace/` 为基准。保留其他记忆来源、搜索提供商、渠道和权限设置；不添加插件，不复制 workspace，不修改部署器。

原生格式是 Markdown，`extraPaths` 是 OpenClaw 支持的索引入口。日常运行记忆仍由更新器保留；Git 只管理这一获授权的运维记忆来源。更新通过 Git 发布进入现有 checkout 后，由原生文件监听/检索同步刷新索引。不能仅以 `read` 文件成功作为原生接入验收，应确认 `memory status` 的 extraPaths 与扫描结果，并验证 `memory_search` / `memory_get` 能返回该文件的升级、备份和迁移记录。

不将 `workspace/memory/` 改为 Git 跟踪：现有部署器会保护该目录，并拒绝 `preserved_path_became_tracked`。这个单文件配置与现有数据保留机制兼容。

### 2026-11-07 接入验收

07:44 UTC，在部署维护锁下为两个网关分别追加上述单文件 `extraPaths`。候选配置均通过固定版本 OpenClaw 2026.9.5 的原生校验；只改变这一字段，保留其他记忆设置。原配置保存于服务器 root-only `/var/lib/nori-updater/config-backups/oci-memory-20261107T074402Z/`，回退应仅恢复该字段并保留后续其他配置变化。

原生 `memory index --agent main` 完成后，两边的 `memory search` 均返回该 OCI 文件的备份、升级规格与迁移日期，且不再报告索引范围陈旧。隔离的 Nori 验收实际调用 `memory_search` 和 `memory_get`，回答 6 OCPU / 48 GB、200 GiB、80/33 GiB 备份及 11 月 17 日下一计划节点，确认迁移尚未完成；未使用 `read`、`exec` 或云查询。验收中有两次工具参数错误后重试成功，不能表述为零错误调用。当前提供商未能产生向量嵌入，实际验证的是原生关键词检索与定向读取，不是语义向量召回；没有为此禁用或替换搜索提供商。

该版本修改 `memory.search` 会请求网关重启。Discord 排空后正常退出；现有 systemd `Restart=on-failure` 不会拉起正常退出的进程，因此由本次维护恢复启动。Slack 等待 300 秒后仍有 2 项操作、1 项回复和 1 项嵌入运行，原生重载按超时策略强制重启，随后同样恢复启动；这项在途运行可能受中断，未声称其业务任务完成或自动重放。后续此类改动应先安排空闲窗口，再应用配置并检查 supervisor 启动结果。没有修改 systemd 重启策略、上游代码或渠道权限。

恢复后四项应用服务均 active，Router 与两个网关的认证健康探针通过，生产 checkout 保持干净。此验收没有发送真实 Slack/Discord 消息。
