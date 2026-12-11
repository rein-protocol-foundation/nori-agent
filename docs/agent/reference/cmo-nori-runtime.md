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

```sh
node scripts/configure-cmo.mjs current-openclaw.json candidate-openclaw.json cmo-settings.json
OPENCLAW_CONFIG_PATH="$PWD/candidate-openclaw.json" openclaw config validate
```

检查配置差异、全局工具限制和安装路径，再按现有流程启用候选配置。操作者入口需要原生 `sessions_spawn`。全局工具策略若已使用显式许可名单，确认该入口及 CMO 编辑工具也受允许。CMO 本体仍独立约束工作区、模型和工具面。

## 委派与调度

在配置的受信会话中，请 Nori 使用 `sessions_spawn` 发起一次编辑检查，参数为 `runtime=subagent`、`agentId=cmo-nori` 和具体任务。核对 `accepted` 回执中的 `childSessionKey` 属于 `agent:cmo-nori:subagent:`，并在队列运行记录中核对同一次委派。再从未配置的普通频道尝试同一请求，应拒绝。

```sh
node scripts/install-cmo-cron.mjs "$PWD/active-openclaw.json" /path/to/openclaw
OPENCLAW_CONFIG_PATH="$PWD/active-openclaw.json" openclaw cron list --all --agent cmo-nori --json
```

安装器以声明键复用 job ID，新建作业初始禁用。作业使用 CMO 身份和隔离会话，结果保留在宿主，无频道投递。按实际需要启用并单次触发作业，核对运行记录、耗时与模型返回的用量。发帖窗口每周二、四、六，时间按洛杉矶时区。测量和发帖作业在离线阶段检查队列与可用观测。连接状态单独显示 `connection_pending`。小时扫描可以处理已导入的线索，同时报告线上发现不可用。

操作者在有人工在场的 twitter-cli 会话中读取或处理获准发送的帖子，再将线索、回执或指标录入运营台账。若登录过期，先由操作者在本地登录并确认账号，再重试读取。通过发送意图、回读正文和作者数字 ID 核对状态。模糊回执进入人工核对，保持领稿与发送历史。 [部署与人工操作](cmo-nori-deployment.md)

## 验证与撤回

```sh
node --test tests/cmo-runtime.test.mjs
pnpm run verify:plugin
```

原生验证使用固定版本 OpenClaw 与回环合成模型，验证频道入口、委派回执、子任务入库和父会话回报。验收时核对普通频道拒绝、监督绑定撤回、cron 再运行、已存队列在重启后仍可读取，以及失去连接时的记录。运行次数和用量是执行证据，发布证据来自已回读的帖子 ID。停用时先禁用 CMO job IDs 并核对在途状态，随后移除 CMO agent、本次委派增量和插件配置。保留 SQLite 数据、待核对状态和接收回执。
