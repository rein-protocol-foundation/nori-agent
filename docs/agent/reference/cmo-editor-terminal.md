# CMO Nori 编辑终端

编辑终端与 CMO SQLite 队列在同一台 OCI 主机上运行。账号管理员授权的编辑使用独立的系统登录和专用 Chromium 或 Chrome 配置，在图形浏览器里只登录基金会的 X 账号。网关、定时作业及看板按既有服务身份运行，编辑的浏览器配置由专用系统账号访问。 [部署与回滚](cmo-nori-deployment.md)

## 配置运营库权限

默认模式下，新库以 `0600` 创建。服务与编辑使用不同的 Linux 系统账号时，建立专用运营组，只把网关写服务和获授权的编辑加入组。这些账号都能写队列和 SQLite journal，组成员资格属于运营授权。

在可信父目录内，由系统管理员预先创建运营库目录并将其设为 `2770`，所属组设为专用运营组。setgid 位使新数据库和 SQLite 附属文件继承该组。网关写进程与编辑终端均设置 `NORI_CMO_DB_GROUP_ID` 为该组的十进制 GID，并使用 `umask 007`。数据库以 `0660` 创建，SQLite journal 沿用组写权限。已有库应在暂停发行并停止队列写进程后调整所属组和模式，保留 SQLite 附属文件和发布记录。

OCI 当前的网关和看板均以 `ubuntu` 运行，看板以 SQLite 只读模式打开运营库。启用共享运营组后，看板服务同样设置 `NORI_CMO_DB_GROUP_ID`。当看板部署为独立 Linux 系统账号时，将其保持在写组之外，通过文件 ACL 授予运营目录 `r-x`、默认 ACL `r-x` 和已有数据库的 `r--`。下例使用管理员已在 OCI 建好的系统账号和组。

```sh
sudo install -d -m 2770 -o NORI_WRITER -g NORI_OPERATIONS_GROUP /var/lib/nori-cmo
getent group NORI_OPERATIONS_GROUP
```

看板使用独立系统账号时，设置目录 ACL，并在数据库创建后确认文件 ACL。

```sh
sudo setfacl -m u:NORI_DASHBOARD:r-x,d:u:NORI_DASHBOARD:r-x /var/lib/nori-cmo
sudo setfacl -m u:NORI_DASHBOARD:r-- /var/lib/nori-cmo/state.sqlite
```

建库后核对数据库和已有附属文件的 GID 与访问模式。分别以网关系统身份和编辑系统身份在独立合成库里验证写入与 journal 权限，再通过看板核对读取。系统服务更新组成员后重新启动相关服务，编辑重新登录使组授权生效。

## 准备终端

从经过审阅的固定提交安装 `twitter-cli` v0.9.0，例如 `uv tool install 'git+https://github.com/jackwener/twitter-cli.git@9ad16cdf0a49d1fd41792dd0306611044a3570f8'`。填写该安装中的 `twitter` 可执行文件绝对路径。终端检查版本；提交的来源由维护者在安装时验证。 [上游固定提交](https://github.com/jackwener/twitter-cli/tree/9ad16cdf0a49d1fd41792dd0306611044a3570f8)

```sh
export NORI_CMO_DB='/absolute/path/to/cmo.sqlite'
export NORI_CMO_DB_GROUP_ID='OPERATIONS_GROUP_NUMERIC_GID'
export NORI_CMO_TWITTER_BIN='/absolute/path/to/twitter'
export NORI_CMO_EDITOR_CHROMIUM_DIR='/absolute/path/to/editor-chromium-data'
export NORI_CMO_EDITOR_CHROME_PROFILE='Default'

node scripts/cmo-editor-terminal.mjs whoami
```

Linux 专用桌面需要可用的 D-Bus 会话。OCI 的前台入口通过 `dbus-run-session --` 启动编辑终端；缺少会话总线时，已登录的 Chrome 也可能返回 `not_authenticated`。终端的输入和输出均须连接 TTY。验证 `whoami` 返回的十进制账号 ID，与管理员独立核实并登记在运营库里的基金会账号 ID 一致。用户名和显示名可以变化。上游会尝试其他本机浏览器，`whoami` 也可能采用 X 账号列表的首项，因此专用系统登录下只保留这一份可用的 X 浏览器会话。处理账号警告或登录失效时，在同一专用浏览器中检查 X 通知并完成人工验证，再从终端执行 `whoami` 核对账号。

终端以隔离的环境运行子进程，使用专用浏览器配置。子进程的原始标准错误和上游错误正文留在进程边界内，编辑会看到固定的错误码。浏览器会话仍是敏感凭证，留在编辑的系统账号内。

## 采集与度量

```sh
node scripts/cmo-editor-terminal.mjs search 'AI agent safety' --since YYYY-MM-DD
node scripts/cmo-editor-terminal.mjs tweet POST_ID
node scripts/cmo-editor-terminal.mjs measure POST_ID 24h
node scripts/cmo-editor-terminal.mjs measure POST_ID 7d
```

键入提示的确认文字才发起读取。搜索按 Latest 取最多十个公开结果，将经过筛选的内容写入运营队列。使用最近一次采集日期设置 `--since`，重复结果按帖子 ID 去重。固定版本的搜索命令返回一次有界采样，结果可能遗漏活跃时段的帖子。单帖读取显示公开正文、父帖及可用的引用背景。这些只读命令用于排查问题，定时采集独立运行。

`measure` 针对已验证且到达采样时间的帖子，仅在核实账号及帖子作者后记录一次。记录包含实际采样时间。公开浏览数和公开互动计数是可用的传播观测。固定版本把缺失计数和实际零都输出为零，两者均记为未知；分析后台曝光、总互动、点击和站内回访需要各自的来源。 [上游字段解析](https://github.com/jackwener/twitter-cli/blob/9ad16cdf0a49d1fd41792dd0306611044a3570f8/twitter_cli/parser.py)

## 自动采集与发布

专用账号的 [systemd 定时器](../../../deploy/nori-cmo-publisher.timer) 每五分钟启动一次
[发布服务](../../../deploy/nori-cmo-publisher.service)。每小时轮换搜索英文和中文的智能体安全话题、
实验室和框架账号，按账号及帖子 ID 去重导入。OpenClaw 的 discovery 作业关联证据、选择线索并起草回复。
编辑终端只用于诊断、核对与度量。服务没有 TTY，使用同一专用浏览器会话和 D-Bus。

服务读取 `NORI_CMO_PUBLISH`。默认 `scan` 只采集。首次上线向所有者展示正文、父帖或来源、配图和独立审核结论，
取得首次实发许可后，在 root 管理的 `/etc/nori-cmo-publisher.env` 把该变量设为确切的 `DRAFT_ID:VERSION`。
首次核验成功后设为 `auto`，后续每个合格版本自动发布。切回 `scan` 可停止新发送。

每次认领前检查数字账号、暂停、到期时间、最终批准版本与父帖证据。按洛杉矶自然日最多 3 条原创、20 条回复，
同类各间隔至少 60、30 分钟。同一父帖只回复一次。未核清的意图占用配额。先在 SQLite 写入发送意图，
再调用一次 `twitter post` 或 `twitter reply`，有图时用 `--image` 上传该版本已校验的图片。
固定 CLI 的 HTTP 限流重试设为零，仍无法保证平台内部只处理一次。
只有回读的帖子 ID、账号、正文、父帖、时间和图片类型与数量相符才登记链接。平台压缩后的图片无法按原文件哈希比较。

## 回执与故障

超时或回执不符时保留 `reconcile_pending`，不重复发送。已知 ID 的记录延迟回读。
未知 ID 时从时间线核对链接，使用以下命令验证。确认没有发出且没有返回 ID 时，才可由主机管理员
以 `confirmed_absent` 和核查理由调账，新版须重新审核。限流、登录失败或账号警告会暂停运营，
恢复登录并核实身份后通过主机 `resume` 记录恢复理由。

```sh
node scripts/cmo-editor-terminal.mjs readback PUBLICATION_ID
node scripts/cmo-editor-terminal.mjs readback PUBLICATION_ID https://x.com/HANDLE/status/POST_ID
```

## 单次主页更新和置顶

由获授权的编辑代理在 OCI 专用桌面上执行。先读 [cmo-account-safety](../../../workspace/skills/cmo-account-safety/SKILL.md)，核实账号、停用其他采集和发布任务，确认简介与原创稿的审核及逐版批准。保持编辑账户的 Chrome Default 会话、显示器 `:71` 与原有 D-Bus、数据库、CLI 配置。不要给定时器或沙箱开放此入口。

通过标准输入传入同一份私有 JSON 计划，命令为 `node scripts/cmo-profile.mjs STEP < plan.json`。计划包含字符串 `accountId`、不带 @ 的 `handle`、`name`、`location`、`website`、编辑专用的 1500×500 PNG 绝对路径 `banner`、获批文件的 `sha256`，以及 `bio` 和 `post`。两份稿件各含 `draftId`、数字 `expectedVersion` 和原文 `body`。计划和图片保存在仓库外。

1. `edit` 校验计划并在已有 Chrome 打开编辑页。核对当前账号和头像，使用可见控件填入返回的字段、选择横幅并保存。保留头像。仅打开页面不代表保存成功。
2. `saved` 核对保存后看到的值。在计划中加入 `observed`，填写实际 `handle`、`name`、`bio`、`location`、`website`，目视确认横幅及头像后填写布尔值 `bannerMatches` 和 `avatarUnchanged`。
3. `publish` 仅向既有发布器提交该原创稿一次，执行账号验证、发送和回读，不运行队列扫描。若结果不明，按上文核对回执，禁止重发。
4. `pin` 只打开这份已验证回执对应的帖子。核对作者和帖子 ID，通过可见菜单置顶并确认。若已有其他置顶且未获替换授权，停止。
5. `verify` 使用主页上实际看到的资料和置顶链接中的 `observed.pinId` 核对计划，保存截图到仓库外。浏览器操作由编辑代理完成，命令只记录代理核验，不能将打开页面当作回执。
