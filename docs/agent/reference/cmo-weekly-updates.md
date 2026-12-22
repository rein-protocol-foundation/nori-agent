# CMO Nori 组织周报与社区发布

2026-12-20（PST）· Codex · 官网退订已验证，主机启用步骤见下文。

## 邮件和讨论串

新稿用 emailBody 保存一封简短连贯的英文邮件，优先写读者能感受到的新功能和重要成果。相关改动合并叙述，跳过常规修复、实现细节和逐条 PR 清单。原始资料的日期、链接和证据仅在审核区展示。Slack 讨论串里的完整改稿直接作为待审正文。原卡保留用来定位线程，原稿批准不转移。

营销频道按审批卡时间戳识别周报讨论串。负责人在新策划和运营复盘报告下追问任务来源时，核对私有频道、机器人、运行记录和格式归一后的正文摘要。上线前的报告没有摘要，须查历史运行记录。更新主机时另行核对私有工作区的周报技能，安装脚本保留本地修改。

## 在 Slack 查询发送状态

已通过 Slack 参与规则的频道消息和讨论串都能识别中英文周报发送问题。明确询问 X 帖子的请求仍走社媒流程。询问 Discord、Slack、飞书或微信社区发布状态时，不能用邮件回执确认社区帖已发布。只允许配置的负责人在对应私有营销频道通过实时权限核验后读取汇总，其他频道不读取账本或显示数量。查询不会批准、发送或补发邮件。

本周发送的邮件回顾洛杉矶上一个完整自然周。未指明发送周时优先使用审批串对应的期次。按本期批次查询服务商受理回执和发送完成记录。仅有草稿、批准或批次占用记录都不能证明完成发送，受理数也不代表实际送达数。X 运营复盘与邮件投递无关。

## 每期都需要本人审批

每周一洛杉矶时间 09:00，weekly_updates 在隔离会话起草上一自然周的英文周报。只取一至五条有日期的基金会官网、Nori 官网或 GitHub 组织公开资料。讲清做了什么和读者能看到的变化。合并代码只证明合并。证据和缺口仅供审核。未公开的活动暂不纳入。没有合格条目就不发。原来的 weekly_review 继续复盘 X，内部运营信息不进周报。

审核在私有营销频道 #nori-marketing 完成。主机发布本期首稿、来源、证据、发件人及人数，隐藏名单。指定 Slack 管理员在同一线程里看到最新完整稿后，单独回复「审批通过」或「批准发送」即可发起本次发送，回复「拒绝发送」或「审批不通过」拒绝。无需等另一张卡。首稿未经修改时也支持在原消息加 ✅ 或 ❌。拒绝优先。聊天引用、提问、编辑过的回复、其他用户及机器人均不能代替管理员批准。

主机读取原消息和所有回复，核对工作区、私有频道、机器人、管理员身份及完整稿。只认对应线程、最新完整稿之后的明确批准。审批有效期为稿件发布后 24 小时，跨周失效。收件人、模板或审批人变动时，在原线程重新提示并要求新的批准。旧版流程迁移时也会在原线程说明一次。发送前复查稿件和批准是否仍然有效，领取一次性发送任务，受理结果回到原线程。

## 社区发布和微信提醒

写完邮件后，Nori 起草一份共用英文稿和一份同内容的微信中文稿。Discord #announcements 用加粗标题，Slack #announcements 用标题和正文区块，Lark 社区 general 群用英文富文本。每份限一行、800 字符以内，不含链接、提及、审核材料或订阅信息。管理员在私有审批卡核对三处目标和两份文案，一次批准整期。主机领取任务后依次发 Discord、Slack、Lark，再处理邮件。无需等待邮件送达。原线程的结果通知会提及指定管理员，附微信稿并提醒手动发送。Nori 不接入微信。

在受限的主机环境文件中配置以下三组信息。选基金会指定的社区公告频道，核对受众和机器人身份。不要选管理、开发、审批或外部共享频道，禁止从模型回复推断目标。

- Discord 用 NORI_WEEKLY_DISCORD_GUILD、NORI_WEEKLY_DISCORD_CHANNEL 和 NORI_WEEKLY_DISCORD_TOKEN。仅限指定服务器的文字或公告频道，机器人需能查看并发送。禁用提及。
- Slack 用 NORI_WEEKLY_SLACK_COMMUNITY 和原工作区机器人。机器人需加入该公开频道，并具备 channels:read 和 chat:write。消息用标题和正文区块，单独发帖。
- Lark 用 NORI_WEEKLY_LARK_APP_ID、NORI_WEEKLY_LARK_APP_SECRET 和 NORI_WEEKLY_LARK_CHAT。使用已加入指定社区群且可发消息的社区应用和该应用下的 oc_ 群 ID，发送英文富文本。

全部留空时保留邮件流程及微信提醒，不自动发社区帖。只配置部分会报 weekly_invalid_community_config。启用前同步私有工作区的技能、插件和主机脚本。用合成周报核对审批卡，切换目标须重新审批。启用后若缺少社区文案，主机会等待补稿。改稿时在 Subject 行之前依次写 English、WeChat 两行，每行用英文冒号和空格分隔平台名与新正文。邮件单独改动也要重写两行，不复用原稿。

每个平台的目标和消息回执保存在 weekly_community_deliveries。未确认的平台标为待核对，其他平台和邮件继续处理。先在对应频道核对消息，再决定是否人工处理。重复运行只补发私有结果通知，不能重发整期。保留 weekly_community_copy 和投递记录。回退前停止服务和定时器，保留数据库，撤下三组社区配置，确认未发送的审批范围后再恢复。

## 在审批线程改稿

「审核通过」不属于批准口令。若原帖是社区补发卡，审批范围只含社区帖子。Nori 在核验私有频道和指定管理员身份后，可读取该线程原卡中的社区文案。原卡只提供上下文，实际发布和提醒状态以各自回执为准。

管理员在本期任一审批卡下提出修改，主机会暂停旧稿，按最后一次管理员留言所在的线程查找 Nori 的完整英文回信。仅提问也会暂停。若没有完整稿，请在同一线程让 Nori 重新贴出完整邮件。单独发新消息，不编辑已有回复。邮件部分首行写 Subject 和英文冒号，随后是单独一行 Hi everyone,、分段正文和独占末行的 Nori。正文限 2500 字符，不附讨论、联系方式或其他链接，可在末尾保留 Nori 官方仓库链接。正文支持 Kimi for Science 后面加空格和半角括号，括号中仅接受官方项目页 https://www.kimi.ai/news/kimi-for-science-program 。

主机把主题、正文及对应消息编号存入私有 weekly_thread_edits，保留原始资料供核对。主机在 weekly_review_context 中绑定本期版本、线程和收件范围。无需切换线程，改稿本身不能批准发送。缺少完整回信时显示 awaiting_revision。若原消息被删除、编辑或无法验证，请在原线程重新要求完整稿并核对服务日志，不得复用旧批准。

## 发信日期和下周计划

周报顶部显示整批邮件实际开始发送时的洛杉矶日期。统计窗口仍为上一个完整的周一至周日，跨日审核不延长有效期。正文先讲上周的实际进展，再写本周已经确认的计划。计划不明时，交给管理员在审批线程补充。申请不代表获批。

## 查看与更新版式

官网后台「系统 → 邮件模板 → Weekly Updates」提供[样例预览](https://www.rein-protocol.org/admin/email-templates#weekly-updates)，可切换桌面和手机。预览没有真实收件人或退订凭据。以私有频道对应线程中的最新完整稿为准。样式变化会改变审批摘要，旧卡不能批准新版。

更新时在 ReinProtocolFoundation 执行 npm run preview:emails，将生成的 docs/outreach/weekly-updates-template.html 原样复制到本仓库 scripts/lib/weekly-updates.html。两端示例应在代入同一正文、日期和演示退订链接后逐字节一致。发送时只使用随版本发布的文件，不从网络加载模板。

## 收件与退订

- 覆盖官网正式社区注册表 prod_community_participants。要求有通信同意时间、subscribed 且无退订时间。邮箱去空白、转小写、去重，审批计数前排除示例域、保留测试域和 Resend 全局退订。只有其他账号、申请或社交资料不能加入。发送前逐人按记录 ID 复查，刚退订的人跳过。名单只在进程内处理。
- 使用 [Resend 单封 API](https://resend.com/docs/dashboard/emails/add-unsubscribe-to-transactional-emails)，每封一个收件人。原 Broadcast 原型已退出发送路径，避免审批后分组成员变化或重复同步把退订者加回。发件地址为 Nori <nori@rein-protocol.org>。Cloudflare 已将此地址转发到 admin 别名的同一目标。域名 SPF 和 DKIM 在 Resend 已验证。尚未发现根域 DMARC 记录，域级策略须另行协调。
- 官网 /api/community/unsubscribe 只接受带认证的加密地址。GET 只显示确认页，POST 接受人工确认或 [RFC 8058](https://www.rfc-editor.org/rfc/rfc8058.html) 一键退订，只停社区邮件，不删除会员。每期发信前先验证官网能读取合成退订链接。官网 /api/community/email-exclusions 使用当前时间和认证码返回临时地址标签，发信主机不持有 Resend 全权限密钥。
- 官网其他邮件均提供社区退订入口。静态模板和合作测试信提供发往 admin 的退订请求，管理员须处理邮箱中的请求。合作测试仍只允许指定测试对象，审批预览包含退订文字。登录、安全、用户主动请求的服务邮件继续可用。

## 发布与回退

1. 先发布 ReinProtocolFoundation 的配套改动，部署前核对 COMMUNITY_UNSUBSCRIBE_KEY（官网默认使用独立 HKDF 上下文派生，主机仅接收派生值，轮换前固定旧值以保留链接），确保官网 RESEND_API_KEY 可读取联系人。按官网运行手册同步托管 Auth 和邮件模板。用测试地址验证退订、重复提交、旧退订排除、成员资格不变。保留旧解密能力，避免已发链接失效。
2. 按[运行手册](cmo-nori-runtime.md)备份配置、绑定、私有工作区和 SQLite。合入新增技能和 AGENTS.md 邮件例外，保留本地定制。更新 CMO skills、安装作业并检查 cmo-nori-weekly_updates 为 disabled、isolated、delivery none。核对其他作业原状态。经授权后单独开启起草。
3. 独立主机服务读取受限的 /etc/nori-weekly-email.env。提供 NORI_CMO_DB、NORI_WEEKLY_WORKSPACE、NORI_WEEKLY_CHANNEL、NORI_WEEKLY_APPROVER、NORI_WEEKLY_SLACK_TOKEN、REIN_AGENT_CALLER_ID、REIN_AGENT_CREDENTIAL、COMMUNITY_UNSUBSCRIBE_KEY 和 NORI_WEEKLY_RESEND_KEY。数据库密钥仅留在官网。专用调用方限定在营销频道，仅授权 weekly.recipients。Slack 机器人需具备 chat:write、groups:history、groups:read 和私有营销频道访问权。配置时核对审批账号与主配置中唯一的 Slack 负责人一致。更换负责人时须同步更新审批账号并重审。勿把服务凭据放入模型、网关工作区、命令行或 Git。
4. node scripts/cmo-weekly-updates.mjs preview 只读本地。review 向 Slack 提交审核。check 查验已有审批，满足条件才发信。tick 在两者之间按状态选择。核对部署目录、运行身份、Node 路径与私有数据库访问权限后，使用 deploy/nori-weekly-email.service 和 .timer 每两分钟执行。仅在获准部署并验证后开启。整期共用同一权威 SQLite，发信前事务占用，逐件写入请求及回执。Slack 原线程先确认已收到批准，再报告受理数、跳过数。若发送中断，还会区分明确拒绝、回执不明和未尝试数量。实际送达须单独核实。若 Slack 回执发送失败，本周下一次检查会核对频道和审批范围，仅重试通知。
5. 超时、拒收或中途退出时停止，保留 weekly_broadcasts、weekly_reviews、weekly_thread_edits、weekly_review_context、weekly_reports、weekly_deliveries 和审计记录，按 Resend 回执核查。禁止清表、回滚旧库或自动重发。补发也需新的 Slack 人工审批，本版没有自动补发。停用时先停主机定时器及正在运行的服务，再停起草作业，必要时吊销发送密钥。回滚旧插件前先撤下新 cron 绑定。保留官网退订服务。
