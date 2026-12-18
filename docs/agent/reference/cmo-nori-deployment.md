# CMO Nori 部署方案
1. 备份当前 OpenClaw 配置及调度清单，创建服务专用状态目录，保留现有 agent 和渠道配置。OCI 的网关与前台编辑终端使用同机的持久 SQLite 队列。按[运营库权限](cmo-editor-terminal.md#配置运营库权限)为网关和编辑账号设置专用组。配置管理员核实的基金会数字账号 ID、可发布项目来源及运营范围。
2. 离线阶段用合成帖子完成委派、起草、纠正、重启和并发投递演练。以管理员身份打开看板，对照运行记录验证用量、异常和草稿。
3. 在 OCI 的专用编辑账号下确认固定版本的 twitter-cli。编辑在同一账号的浏览器登录基金会 X 账号，再在前台终端运行 `whoami` 核对稳定数字 ID。按[首次启用流程](cmo-editor-terminal.md#自动采集与发布)核实首篇稿件和许可，由 Nori 自动发送并回读。保留首篇回执，用于后续 24 小时及七天测量。频道和队列验收通过后即可启用选题、编辑和周报，再用首篇回执核对指标作业。登录失效时由编辑在浏览器完成平台验证，重新核对账号。
4. 回滚时先暂停发行并停用 nori-cmo-publisher.timer 和 CMO 调度，核对在途回执，再移除本次新增的配置项，从编辑终端退出专用浏览器会话。保存数据库以供恢复与审计。

### 发布证据
记录代码版本、测试命令、账号核验状态、首篇回执及看板抽查结果。分别标注合成测试、服务健康和实际账户验收。试点关闭时旧调用方应保持原有行为。恢复备份前保留新产生的发送意图和回执，避免旧队列重放。

回滚使用部署前后差异，只移除本次新增的 agent、授权和 job ID。并发配置变更由维护者按键合并。如编辑设备退出服务，由账号管理员在 X 撤销该设备的会话。

在现有管理看板配置中将 cmoDatabase 设为运行库的绝对路径，授予看板服务只读访问，重启看板后从应用页进入「CMO 运营」。停用时移除此配置。

OCI 的网关与看板服务目前共用 `ubuntu` 系统账号。看板使用数据库的 SQLite 只读连接。所有访问共享库的进程都应设置相同的 `NORI_CMO_DB_GROUP_ID`。独立看板账号留在运营写组之外，按[运营库权限](cmo-editor-terminal.md#配置运营库权限)授予只读文件 ACL。日志恢复由写服务完成。用看板服务的实际系统身份打开运营页，核对访问权限及最近运行。

### OCI 发布顺序
合并到 main 后，由仓库既有更新器发布代码。CMO 使用独立的新配置，因此更新器完成和网关健康只证明代码已到达。在私有设置文件的 `slackMemberChannels` 中分别登记开发和营销频道，使用生产 Slack 应用核对两处的团队、私有频道属性和成员查询能力。OCI 使用已配置的 OpenClaw SSH 沙箱，给 CMO 指定独立工作区。待核对编辑账号、委派与监管绑定后，再按[运行配置](cmo-nori-runtime.md)生成候选配置、验证后启用 agent，并安装默认停用的调度任务。先验证一次原生委派与人工终端读回，再启用对应的周期作业。服务端部署与人工终端都使用同一份持久队列，代码版本切换后继续使用原来的 SQLite。

编辑终端命令、固定版本和故障处理见[前台 twitter-cli 操作说明](cmo-editor-terminal.md)。浏览器公开主页已核实为 [Rein Protocol Foundation](https://x.com/reinfoundation)。初次绑定应将终端 whoami 的数字 ID 与编辑者确认的组织身份核对。

### 安装独立发布服务

网关与专用账号使用同一提交。在 `/opt/nori-cmo/<commit>` 预备只读发行目录，保留仓库相对路径，
复制 `plugins/rein-cmo/*.mjs`、`scripts/cmo-{publisher,editor-terminal,profile}.mjs`、
`scripts/lib/cmo-twitter-cli.mjs` 和已锁定的 twitter-text 运行依赖。不要复制网关凭证或开放网关目录。
用专用账号验证加载后切换 `/opt/nori-cmo/editor` 软链接，保留旧目标便于回滚。
核对 deploy/nori-cmo-publisher.service 的可执行文件、显示器和运营组 GID，安装同名 service 和 timer 至
`/etc/systemd/system`，运行 `systemctl daemon-reload`。配置独立 [审核模型](cmo-nori-runtime.md#原创与回复的独立审核)，
单次主页更新保持定时器关闭，按前台操作说明执行。常规采集获准且核实浏览器登录后 `systemctl enable --now nori-cmo-publisher.timer`。默认只采集。
重新登记并启用 discovery 作业，检查首次导入、独立改写版本和批准记录。首次实发遵循定时服务的版本锁定流程。

### 频道成员如何操作

上线后，在 [#nori-development](https://app.slack.com/archives/C0CD97XD6CA) 或 [#nori-marketing](https://app.slack.com/archives/C0CRH0D0GMB) 中提及 Nori 即可。委派时可以说「帮我写一条关于 Agent Safety 的推，附上项目链接」。用「查看 CMO 编辑队列」查看正文和引用链接，再说「把刚才那条推的第二句改成……」。需要停运时说「暂停 CMO，原因是项目资料待核实」。两个频道共用一份队列，暂停在两处同时生效。
