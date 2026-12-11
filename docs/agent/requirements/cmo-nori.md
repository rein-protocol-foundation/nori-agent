# CMO Nori MVP 产品需求
CMO Nori 对应 R28 的 X 运营负责人。首个受众是评估 agent 权限、故障恢复和人工监督的开发者。每周从已公开项目成果选择一个可复现的例子，写明结果、证据链接和读者可采取的一项行动。编辑决定基金会的立场和对外承诺。

| 验收 | 从入口验证的结果 |
| --- | --- |
| 身份 | Nori 委派给独立的 cmo-nori，调度运行进入同一身份，保留编辑队列。 |
| 发现 | 增量读取 AI agent safety 话题，保存原帖、引用上下文、项目关联和跳过原因。支持 twitter-cli 导出的离线资料。 |
| 编辑 | 原创稿绑定公开来源、目标受众与 CTA。热点评论进入编辑队列，由编辑在 X 手动发送并登记链接。 |
| 发行 | 账号运营范围内的常规项目原创到期进入编辑者终端，核对完整正文后经 twitter-cli 单次发布。按数字账号 ID 验证作者、回读正文和帖子 ID。 |
| 监督 | 授权成员或受委派的监管 Agent 能检查、纠正、暂停和恢复。记录操作者、原因和版本。 |
| 度量 | 运营看板展示队列、已验证帖子、曝光与参与、token、耗时、最近成功及异常。缺失指标显示未知。周报选择下一次内容实验。 |

运营节奏、选题和归因口径沿用 [Foundation social media roadmap](foundation-social-media-roadmap.md)。发布数与回读成功率衡量操作质量，浏览量、可归因访问与回访衡量传播效果。

MVP 对人工通过 twitter-cli 采集的批次进行小时扫描、每周选题、每周最多三条原创发行名额、每日汇总已采集指标和周评为首批作业。活动提醒与自动回复留待后续。等待账号连接、来源失效、稿件过期、敏感议题和投递待核对在队列中分别显示。24 小时与七天的实际采样时间随指标保存，周报记录一个可在下一周验证的假设。

没有新的人工采集时，显示最近批次时间及缺失窗口。OCI 浏览器和编辑终端使用同机权威队列。登录失效提示人工登录，恢复前再次核实数字账号。

### 首周编辑任务
首个实验面向正在设计审批流程的开发者，使用已公开的治理演练案例 4。编辑授权该来源后，CMO 可以从“第一次写入发生在何时”切入。例如：“In a governance rehearsal, Nori drafted a proposal without writing a record. After confirmation, it saved one proposal and the team checked it through channel history. Where would your workflow put that first write?” 编辑附上案例链接并核对最终长度。24 小时记录可用浏览数，七天后记录与审批设计有关的实际问题，周评据此决定是否制作下一篇代码示例。[公开演练记录](../../archive/agent/governance-acceptance-2026-09-28.md#case-verdicts)

### 生产运营入口
基金会的私有 Slack 频道 `#nori-development` 和 `#nori-marketing` 是首批运营入口。两个频道的当前成员均可委派 CMO、检查进展、按版本纠稿和暂停。Slack 成员退出频道后，再次调用应立即拒绝；验证成员关系的请求失败时保留原稿和运行状态。营销频道沿用既有频道能力，新增的委派权限只面向 CMO。实际发送继续由 OCI 编辑终端执行。
