# CMO Nori 人工发布

只使用 Web Search 调研。Slack 中交付最终正文、来源、配图建议和洛杉矶建议发布时间。账号负责人在 X 原生界面自行审阅和发布，将帖子链接及可选指标贴回原线程。链接作为负责人报告留存，不能自动计为平台核验回执。

旧终端、采集和发布定时服务已退役。保留原始版本及未决回执，先人工核对是否已发，禁止重试旧发送。不要把浏览器会话或账号凭据交给 Nori。见[部署与回滚](cmo-nori-deployment.md)。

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
