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

键入提示的确认文字才发起读取。搜索按 Latest 取最多十个公开结果，将经过筛选的内容写入运营队列。使用最近一次采集日期设置 `--since`，重复结果按帖子 ID 去重。固定版本的搜索命令返回一次有界采样，结果可能遗漏活跃时段的帖子。单帖读取显示公开正文、父帖及可用的引用背景。采集失败后在当次终端查看错误，再决定下次人工采集。

`measure` 针对已验证且到达采样时间的帖子，仅在核实账号及帖子作者后记录一次。记录包含实际采样时间。公开浏览数和公开互动计数是可用的传播观测。固定版本把缺失计数和实际零都输出为零，两者均记为未知；分析后台曝光、总互动、点击和站内回访需要各自的来源。 [上游字段解析](https://github.com/jackwener/twitter-cli/blob/9ad16cdf0a49d1fd41792dd0306611044a3570f8/twitter_cli/parser.py)

## 发布与登记回执

从队列取得稿件 ID 和已批准版本。

```sh
node scripts/cmo-editor-terminal.mjs publish DRAFT_ID VERSION
node scripts/cmo-editor-terminal.mjs manual-receipt DRAFT_ID VERSION https://x.com/HANDLE/status/POST_ID
node scripts/cmo-editor-terminal.mjs readback PUBLICATION_ID
node scripts/cmo-editor-terminal.mjs readback PUBLICATION_ID https://x.com/HANDLE/status/POST_ID
```

1. 如果队列提示「待所有者确认发布平台和正文」，请账号所有者在获授权频道查看待确认稿件，在原线程确认发到 X 的那份正文，然后继续审稿。原创进入 `publish`。终端验证账号，展示账号 ID、稿件版本、公开来源及完整正文。核对后键入指定的 `PUBLISH` 文本，终端重新检查账号与队列，在向 CLI 交付前写入发布意图。同一稿件的待核对意图会保留，直到得到结果。
2. 如果 CLI 返回帖子 ID，终端先保存 ID，再等待键入 `READ`。回读绑定帖子 ID、数字作者 ID、正文、父帖和创建时间。取消回读可稍后使用 `readback`。如果 X 将原链接改写成短链接，只有公开回读返回的展开链接能完整重建已审正文时才核验成功。
3. 热点评论通过 AI 审核或所有者批准后进入「等待编辑发送」状态，由编辑在 X 的网页界面发送。用 `manual-receipt` 提交公开链接并确认回读，绑定已批准正文、基金会数字账号和原帖父 ID。编辑终端只提供文本原创的发送命令。
4. 遇到超时、无法解析的应答或不一致回执，核对运营库中的发布记录。如果 X 已生成帖子，从基金会账号时间线找出公开链接并用 `readback` 核验。如果结果仍不明确，保留待核对状态。授权的主机编辑可在能确认未发送且库中没有返回 ID 时，以 `confirmed_absent` 和明确的核查理由做本地调账，再交给编辑重新审核。 [发布状态设计](cmo-nori.md)

## 处理平台限制

每次确认授权该次的身份读取和一个搜索、单帖读取或发送操作。原创每周最多三个名额，待核对的发送意图占用配额。终端限制子进程时长和输出体积，并在 X 的限流、认证异常或账号警告出现时结束当次操作。限流和账号异常会暂停新发行。操作员应先在 X 确认账号状态和平台提示，解决原因后再从运营库恢复发行。

终端对每个已认领的意图启动一次 `twitter post`。固定版本的 `maxRetries: 0` 关闭 HTTP 429 与错误码 88 的模块重试。上游自身在遇到过期 GraphQL 查询 ID 时仍可能重发原操作，认证和读取也可能产生多个 HTTP 请求。一次子进程调用只约束本地提交次数，无法证明平台请求恰好一次。每次独立启动 CLI 都会从本机浏览器重新读取会话，发送前两次账号核对及发送后回读应在同一登录会话完成。 [上游请求实现](https://github.com/jackwener/twitter-cli/blob/9ad16cdf0a49d1fd41792dd0306611044a3570f8/twitter_cli/client.py) · [上游配置](https://github.com/jackwener/twitter-cli/blob/9ad16cdf0a49d1fd41792dd0306611044a3570f8/twitter_cli/config.py)

浏览器会话调用受 X 的规则和平台判断约束。该终端用于授权编辑逐次操作，账号能否持续使用由平台决定。试点启用和首篇有授权的实发验收按部署方案执行。 [X 自动化规则](https://help.x.com/en/rules-and-policies/x-automation) · [部署验收](cmo-nori-deployment.md)
