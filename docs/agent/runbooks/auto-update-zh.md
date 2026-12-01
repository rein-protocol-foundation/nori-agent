# Nori 远程自动更新

🧭 [Handbook / 维护手册](../../human/README.md)

GitHub Webhook 主动推送事件，服务器常驻 `nori-webhook.service` 接收。
只有指定仓库的 `pull_request` 事件满足 `action=closed`、`merged=true`、目标分支 `main`
才会触发更新检查。纯说明文档只自动拉取；运行时相关变更才构建部署。直接 push、未合并关闭的 PR 和其他分支都不触发。
没有定时查询 GitHub 的任务；旧的 `nori-update.timer` 应禁用。

服务器只安装依赖、构建、切换并检查启动健康状态。Scaffold、测试套件、插件加载测试均留在 PR/CI，
不会在部署服务器再次执行。应通过仓库的合并规则确保 CI 通过后才合并。

## 纯文档自动拉取

更新器检查线上 checkout 的 HEAD 到配置仓库最新 main 的完整 Git 差异，而不是仅凭 PR
标题、文件后缀或最后一个 PR 判断。连续合并被合并处理时，只要累计差异含运行时代码，
仍走构建部署；不会因最后一个 PR 是文档而漏掉此前未部署的代码。

只同步、不构建重启的范围限定为普通非可执行文件：根目录 `README.md`、`README-zh.md`、
`CONTRIBUTING.md`、`PROJECT.md`，以及 `docs/` 下的 Markdown 和 PNG/JPG/JPEG/WebP/GIF/SVG
说明图片。文件新增、修改、删除、文档之间重命名均支持；空差异提交也只同步。
`workspace/` 中的策略、技能和 Markdown、根 `AGENTS.md`、代码、依赖、配置、部署脚本、
子模块以及所有未明确分类的文件仍部署。符号链接、可执行文档、涉及 `preserve` 的路径不走
快速同步。跨范围重命名按删除和新增两侧检查；没有快进关系证明时回到正常部署。

在已有更新器锁内，以普通服务用户 fetch 精确目标 SHA，检查工作树干净、服务健康及
目标没有被更新提交取代，然后 `merge --ff-only --no-autostash`，禁用 checkout hooks
及子模块递归。不做 reset、不 stash 或覆盖本地改动，不移动部署目录、复制私有状态或
重启任何服务。同步保留原生构建缓存索引；后续复用仍必须通过原有内容校验。

状态/事件回执为 `source_synced`，`revision` 表示已同步源码，`runtimeRevision` 表示
最近启动的运行版本；此状态不创建部署报告、不调用 Foundation、不发送 Slack 成功通知。
中断前写入 `source_sync` 事务，恢复时验证原始/目标 HEAD、差异与干净状态，幂等完成；
发现并发修改则保留事务并停止，不强制清理。Git 写入途中中断留下脏工作树或 index.lock
时需人工核对，不自动 reset 或删除锁。fetch 失败保持事件等待重试，空队列不轮询。

**安装边界：** 控制器在 `/opt/nori-updater/nori-update.py`，合并此源码 PR 不会自动更新
已安装控制器。依照下方安装流程，在无活跃事务时、持更新器锁备份并安装审阅后的控制器，
之后才启用此行为。不需要为了控制器安装重启 Nori 应用。

2026-12-01 的纯文档合并仍完整构建并重启，原因正是此边界：线上控制器仍是 11 月 6 日的
安装版本，从未包含纯文档判断（#287）。现在每次写入状态时，更新器比较已安装的
`nori-update.py`、`nori_storage.py`、`nori-report.py`、`nori-webhook.py` 与当前部署
checkout 中 `deploy/` 下的同名文件（只比较普通文件，先比大小，读取量不超过已安装文件）。
`status.json` 和 journal 中的 `controllerDrift` 可含 `stale`（内容不同）、`missing`（必需但未安装；
启用报告时含 `nori-report.py`）、`unreadable`（符号链接、特殊文件或读取失败）；`action` 为
`reinstall_controller_from_deployed_checkout` 时按下方流程重新安装；存在 `unreadable`，或必需文件在
checkout 中也不存在时为 `inspect_controller_files`，先人工检查，不要直接从该 checkout 安装。
读取使用 `O_NOFOLLOW | O_NONBLOCK` 并校验打开的描述符，不跟随符号链接，也不会被 FIFO 阻塞。
回滚途中线上目录暂缺时不报告。

**判定日志：** 每次发现新 main 时，journal 打印一行
`{"decision": {"mode", "base", "target", "runtimeRevision", "reason", "paths"}}`。
`mode` 为 `documentation_sync` 或 `release`；`base` 是线上 checkout 的 HEAD，`target` 是新 main。
`reason` 为 `documentation_only`、`non_documentation_changes`（`paths` 列出最多 10 个需要部署的
路径，`pathCount` 为总数）或 `ancestry_unproven`（无法证明快进，回到正常部署）。
`building` 状态同时记录 `decision` 的 base、reason、paths。子模块指针变化以 `vendor/openclaw`
出现在 `paths` 中；差异使用 `--ignore-submodules=none`，`diff.ignoreSubmodules` 或 `.gitmodules`
的 `ignore` 设置不能隐藏指针变化。

## 事件和部署流程

1. GitHub 向现有 HTTPS 域名的 `/hooks/github` 发送 JSON。Caddy 转给仅监听回环的 3450 端口。
   接收进程以独立的 `nori-webhook` 用户运行，校验原始请求体的 HMAC-SHA256 签名，
   再检查仓库、PR 合并状态和目标分支。最大请求体 2 MiB。
2. 合格事件以 GitHub Delivery UUID 命名，先 fsync 到 `pending/` 再返回 202。
   不保存完整 payload、PR 正文或发送者资料。重复投递通过 pending/received 去重。
3. `nori-update.path` 由文件系统事件唤醒更新服务；没有事件时不访问 GitHub。
   控制器以 root 管理服务和目录，构建命令以普通服务用户运行。
   队列串行处理；同一批事件合并为一次更新。构建期间若 main 前进，丢弃过时构建，立即处理最新 main。
   控制器始终使用管理员配置的仓库和分支，不执行 Webhook 中的命令或任意提交路径。
4. 先按上述完整差异判断是否只同步文档；其余变更检查工作树干净、服务正常运行、磁盘满足动态构建预算（至少 12 GiB），并在构建前验证当前实例的健康探针及认证配置。
   在独立候选目录克隆 main 的精确提交及锁定 OpenClaw 子模块，校验并复用相同 OpenClaw 提交和工具链的构建；首次或校验不匹配时安装依赖并编译。
   Magpie 锁文件不变时复制并校验现有二进制，变化时重新构建；准备锁定 agent-browser。
5. 构建成功后重新确认 main 版本、工作树和当前实例健康状态，确认私有状态复制量加运行余量仍有空间，再停止渠道网关、网页和 Router，确认端口释放，复制私有状态。
   将旧部署移动到备份，再将候选部署移动到原固定路径，依次重启服务。
   不使用 `current` 符号链接，因为现有私有存储拒绝符号链接路径。
6. 检查 systemd 服务、Router 同步，以及两个网关的只读 `rein_status`。
   每个健康探针显式指定 `gateways[].agentId`（默认 `main`），因此新增开发 Agent 不会造成会话归属歧义。
   默认 150 秒内未就绪，自动恢复旧代码及停服时的私有状态并重启。
7. 若配置 `reporting`，健康检查成功后将部署 UUID、时间及新旧 SHA 写入持久报告队列。
   独立的 `nori-report.service` 查询 GitHub 变更和关联 PR，先写 Foundation 后端，
   再发 Slack，并将消息时间戳回写同一条部署记录。失败或回滚不会生成成功报告。

**编译失败时旧版本一直在线，不发生切换；切换后的启动失败才需要恢复旧目录。**
失败提交阻止重复部署，直到有新提交或管理员显式重试。失败事件也有结果回执，避免反复编译失败版本。
已部署的版本收到新事件时不会重启。事务日志和进程锁支持中断恢复，主机重启时先恢复事务，再处理积压事件。

已持久化事件遇到网络或部署前置条件失败时，保留队列，由 systemd 每 60 秒重试该任务；
队列为空时没有这些重试，也没有 GitHub 轮询。
构建成功后的版本查询若暂时失败，同样保留事件重试，不会将该提交标记为失败或要求 `--retry`。
候选源码的 clone、精确版本 fetch 和子模块获取失败（包括超时）也记录为 `deferred`，
保留事件重试；源码可用后的实际编译失败仍按失败版本处理。远端权限或配置错误同样需修复后才会成功。
GitHub 在请求到达服务器前发生投递失败时[不会自动重投](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries)；服务器恢复后，管理员应在仓库的 Webhook
Recent Deliveries 中重投失败事件。此方案不另加定时补偿轮询。
健康检查不调用模型或发送聊天消息，不能替代真实渠道、模型或浏览器 UI 验收。

运行时生成的 `workspace/state/`（包括 sessions）应加入 `preserve`，同时由 `.gitignore` 排除。
已有主机需更新 `/etc/nori-updater.json`；应用部署不会自动更新该配置。不得提交或删除其中的运行记录。

## 安装与迁移

先按 [setup](../reference/setup.md) 准备正常运行的实例。依赖 Linux/systemd、Python 3、Git、npm、Go、`runuser`。
应用根目录和 releases 必须位于同一文件系统，路径不能包含符号链接。
main 是获准以服务用户身份运行的受信任代码；构建环境不是不可信代码沙箱。

```sh
# 已安装旧版时先停止定时检查；若正在更新，等本次完成后再更换控制器。
sudo systemctl disable --now nori-update.timer
id -u nori-webhook >/dev/null 2>&1 || sudo useradd --system --home-dir /var/lib/nori-webhook --shell /usr/sbin/nologin nori-webhook
sudo install -d -m 755 /opt/nori-updater
sudo install -m 755 deploy/nori-update.py deploy/nori-webhook.py /opt/nori-updater/
sudo install -m 644 deploy/nori_storage.py /opt/nori-updater/
# 已启用部署报告时一并安装 nori-report.py，避免 controllerDrift 持续报告它。
# 父目录和回执必须由 root 持有，接收进程只能写 pending 中的事件。
sudo install -d -o root -g nori-webhook -m 750 /var/lib/nori-webhook /var/lib/nori-webhook/received
sudo install -d -o root -g nori-webhook -m 770 /var/lib/nori-webhook/pending
# 首次安装复制示例；升级时合并 eventDirectory 等新字段，保留已有主机配置。
sudo install -m 600 deploy/nori-updater.example.json /etc/nori-updater.json
sudo install -o root -g nori-webhook -m 640 deploy/nori-webhook.example.json /etc/nori-webhook.json
sudoedit /etc/nori-updater.json /etc/nori-webhook.json
sudo install -m 644 deploy/nori-update.service deploy/nori-update.path deploy/nori-webhook.service /etc/systemd/system/
```

为 `/etc/nori-webhook.secret` 生成至少 32 字节的随机密钥，文件所有者 `root:nori-webhook`、权限 0640。
密钥及主机私有配置不得提交仓库。接收器和 GitHub Webhook 必须使用同一个密钥。
在 Caddy 中加入精确的 `/hooks/github` 路由；[完整示例](../../../deploy/nori-webhook.Caddyfile.example)
保留管理页面的身份头处理。先 `caddy validate`，再 reload Caddy。
无需新增公网端口，3450 只监听 `127.0.0.1`。Webhook 使用签名认证，不使用管理页面登录 Cookie。

```sh
sudo systemd-analyze verify /etc/systemd/system/nori-update.service /etc/systemd/system/nori-update.path /etc/systemd/system/nori-webhook.service
sudo systemctl daemon-reload
sudo systemctl enable --now nori-webhook.service nori-update.path nori-update.service
```

在 GitHub 仓库 Settings → Webhooks 新增订阅：

- Payload URL：`https://你的域名/hooks/github`，Content type：`application/json`。
- Secret：上述随机密钥，SSL verification 启用。
- 只订阅 `Pull requests`，Active 开启。初始 `ping` 应返回 200。

默认部署仍是四个服务：`nori-router`、`nori-web`、`nori-slack`、`nori-discord`。
修改部署路径、服务名、Router 会话路径、网关端口/配置以匹配主机。
`auxiliaryPorts` 列出停服时必须释放的 Magpie 和网页端口。
如修改 `eventDirectory`，同步调整接收器配置、`.path` 单元和接收器 `ReadWritePaths`。
网关探针遵循 `gateway.auth.mode`：password/token 模式只读取对应凭据；trusted-proxy 模式
使用更新器各 gateway 的 `trustedProxyHeaders`，不要求密码/token。header 名称与身份必须匹配
原生 `userHeader`、`requiredHeaders`、`allowUsers`；示例中的 user/hostname 要改成管理入口的实际配置。
必须配置 `x-forwarded-for`、`x-forwarded-host`、`x-forwarded-proto`，并允许回环代理来源。
`192.0.2.1` 是本机探针专用的文档示例客户端地址，不向该地址发起连接；上游拒绝回环 forwarded client IP。
探针始终连接 `127.0.0.1`，网关仍须明确配置回环 `trustedProxies`、`allowLoopback` 和对应身份的 scope。
不会修改网关信任规则，也不输出凭据。配置不兼容时在停服前延后部署。
控制器固定安装在 `/opt/nori-updater`，不会随应用版本自动替换；更新部署控制器需重新安装。
服务文件、Caddy、DNS 和密钥轮换也不随应用部署自动变更。

🛠 [私有状态、恢复与部署回执 / Recovery and receipts](updater-recovery-zh.md)
