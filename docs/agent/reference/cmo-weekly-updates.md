# CMO Nori 组织周报邮件

2026-12-20（PST）· CMO Weekly Updates · Codex · 本地筹备完成，未启用。

## 产品范围与缺口

第一版假设读者主动订阅公开英文周报。每周一洛杉矶时间 09:00 起草，覆盖上一周一零时至本周一零时，按当地日期计算。每期选一至五条，说明做了什么、对读者有什么影响，并链接原始材料。优先查社区活动、研究、合作成果和产品发布。合并代码只证明合并，不能据此宣称上线或采用。来源不足时只留缺口记录。

- 现有 weekly_review 复盘 X 运营，templates/weekly-summary.md 包含内部预算、治理和待决事项。两者均保留，周报另用 weekly_updates。
- 仓库记录了 Cloudflare 入站别名与 Resend 出站服务，没有确认 Nori 专用地址、发件域当前状态、订阅来源或 Broadcast 权限。rein-partnership 只向指定测试对象发送经审批的邀约，保持原权限边界。
- 现有 CMO 搜索和网页读取可发现公开证据。第一版只收录基金会官网、Nori 官网和 GitHub 基金会组织路径。域名和日期检查无法证明内容准确或页面确实公开，编辑须逐条核对原文。没有公开记录的活动不会自动纳入。后续可接入经发布负责人标记为公开的活动台账，禁止直接取私聊、成员资料和运营记忆。
- 如果实际需求是内部团队简报，先重新确定读者和可共享的数据源。不能把成员或合作对象直接导入营销名单。

## 选型

选择 [Resend Broadcasts](https://resend.com/docs/dashboard/broadcasts/introduction)。用独立 Segment 限定订阅名单，用 [Topic](https://resend.com/docs/dashboard/contacts/manage-topics) 控制偏好。Topic 默认订阅状态选 **Opt-out**，即未显式订阅者不接收。核对控制台解释再创建，默认值创建后不可变。每封邮件保留平台退订入口。主机只持有分组和主题 ID，模型不接触邮箱列表。

建议使用 nori@rein-protocol.org。[Resend 的发件地址说明](https://resend.com/docs/knowledge-base/how-do-I-create-an-email-address-or-sender-in-resend)允许验证域下的地址发信。用 [Cloudflare Email Routing](https://developers.cloudflare.com/email-service/) 把同地址的回复转到指定值守邮箱。这样保留根域入站路由，暂时无需独立邮箱、IMAP 或自动读信权限。若只能验证子域，先确定对应的回复路径。

Cloudflare Email Sending 或既有 Resend 单封 API 可用于事务通知，走这条路还要另接订阅偏好、退订和批量处理。独立邮箱适合需要 Nori 直接处理往来的阶段。当前先复用已有服务。启用前核对实际营销联系人额度、发送上限及费用，仓库没有当前套餐和名单规模。

## 运行和授权

1. 按[运行手册](cmo-nori-runtime.md)备份配置、私有工作区、cron 绑定和 SQLite。同步新技能和已有 AGENTS.md 的邮件例外，保留本地定制。更新 CMO 的 skills 配置，安装并检查 cmo-nori-weekly_updates 为 disabled，isolated，delivery none。安装器会同时协调其他作业，核对原任务状态。获准后仅启用周报起草。编辑工具只允许该任务调用 save_weekly_update，不能操作 X 队列或发信。
2. 在受控主机设置 NORI_CMO_DB 指向绝对路径。运行 `node scripts/cmo-weekly-updates.mjs preview` 可离线查看上一周最新一稿、内部摘录、缺口和邮件 HTML。内部字段不进入正文。核对日期、匿名访问、事实、受众和页脚。需改稿时重新起草并审阅，旧摘要失效。
3. 在授权后验证发件域 SPF、DKIM、DMARC 对齐和回复转发。为周报单独设置 NORI_WEEKLY_FROM、NORI_WEEKLY_SEGMENT 和 NORI_WEEKLY_TOPIC。只在发送进程的私有环境注入有 Broadcast 权限的 NORI_WEEKLY_RESEND_KEY。不得放入网关、聊天、仓库或模型环境。测试用独立数据库、合成内容和专用测试分组，防止占用正式周次。先验证订阅、未订阅、退订、回复、退信、投诉和抑制，再启用正式分组。
4. 配好上述非密钥参数后再次 preview，核对收件分组和主题在 Resend 的实时成员范围。摘要绑定稿件、发件地址、分组 ID 和主题 ID，分组内成员会动态变化。摘要用于防止改稿后误发，不能证明操作者获授权。仅持有主机发送权限、已获本期授权的运营人员执行 `node scripts/cmo-weekly-updates.mjs send <已核对的摘要>`。本版没有授予定时任务群发权限。
5. 使用[创建并发送](https://resend.com/docs/api-reference/broadcasts/create-broadcast)一次提交。[幂等键支持清单](https://resend.com/docs/dashboard/emails/idempotency-keys)未列 Broadcast，因此一套组织使用同一权威数据库，按周在事务中先占用，再发请求。成功时保留 Broadcast ID，只代表服务受理。通过 Resend 控制台核对实际投递。若超时、进程退出或无有效回执，保留占用，按发件人、主题和时间核对供应商记录，禁止盲重试或恢复旧库后补发。没有自动对账或自动解锁。
6. 停用时关闭该 cron，撤销发送凭证并保留审计表。回滚前先移除新作业及其私有绑定，再恢复旧插件和工作区配置，旧版无法识别新绑定。保留最新数据库和发送记录。已提交的邮件无法靠回滚撤回。
