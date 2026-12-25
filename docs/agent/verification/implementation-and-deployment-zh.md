# Nori-Agent 开发、验证与部署记录

SA-M2 / #543 后续 · 2026-12-24（PST）· Codex。两项检查通过，17:22 PST 上线 15093424，备份并同步四份 CMO 工作区说明。隔离配图测试通过。线上双助手测试发现等待工具直接发出进度，审核缺少必填字段。后续修复保留私有恢复信息，只在同一次审核中复用相同答案的已确认回执。脚手架通过，临时离线 SDK 下通过 375 项、跳过 26 项。待 CI 和全新 Slack 线程复测，不重放旧请求。

R28 / Discovery · 2026 年 12 月 24 日（PST）· Codex。已给现有 Discovery 任务增加运行前提示，同步更新新任务模板、编辑指南和参数报错。首次运行的 10 项模拟 CLI 测试因 Node 路径含空格失败。改用无空格路径后，Node 24 和 26 各通过 194 项 CMO 测试，跳过 1 项 Linux UID 测试。脚手架检查通过。待 CI 和部署完成后，核对下一轮自然调度的参数校验和应发卡片回执。未重跑、真实搜索、覆盖私有工作区或修改线上 cron。 合入主线 60c0053f，验证 Discovery 同时保留营销规范和工具示例。合并后 200 项 CMO 测试通过，跳过 1 项 Linux UID 测试。

SA-M2 / CMO · PR #543 · 2026-12-24（PST）· Codex。合入 #542 的营销规范。已审单帖保留尚未完成的要求及所需输入，追问后明确要求改稿时允许修改并保留正文前的解释。脚手架和 542 项专项测试通过，跳过 27 项。合入 #544，保留双方验证记录。合并后脚手架和 542 项专项测试通过，跳过 27 项。待 CI 和部署后的全新 Slack 对话验证。

SA-M2 / CMO · 2026-12-24（PST）· Codex。正常回复不附加内部汇报，失败时仍保留可用成果和阻碍。脚手架通过，独立测试通过 1,711 项、跳过 2 项。合并工作区用临时离线 SQLite SDK 通过 338 项专项测试、跳过 1 项。缺少固定版本上游构建，本地全量测试有 54 项失败。测试账号发送隔离版回复，临时适配器误读嵌套回执，回读线程确认只送达一次，不补发。待源码 CI、部署及全新线上对话验证。

PR #542 · 2026 年 12 月 24 日（PST）· Codex。复现默认邮件主题与社区标题漏检，改为在审核、认领和发送时检查实际标题。两项回归用例修复前失败，修复后通过。CMO 测试 200 项通过，跳过一项 Linux 用户权限测试。脚手架与空白检查通过，待原生 CI 和线上验收。

CMO 营销规则 · 2026 年 12 月 24 日（PST）· Codex。负责人可委派 CMO 按版本保存文案规范，工作区仍只读。脚手架和 198 项 CMO 测试通过，跳过一项 Linux 用户权限测试。首次十项模拟命令行测试因解释器路径含空格失败，改用无空格路径下的同版本 Node 后通过。原生检查由 CI 执行。未操作线上账号。部署后核验负责人的委派、回执与新稿，回滚时保留编辑库。

R28 · 2026-12-23（PST）· Codex。视频调研独立记账，不改动 X 采集。视频选题和营销复盘任务按原生调度身份读数据。脚手架、182 项 CMO 测试和主机单元验证通过，本机跳过 1 项 Linux 权限测试。待 CI 后备份并原位更新视频任务和发布提醒，安装定时器并核对首批数据，尚未验证真实视频。

R28 / 搜索 · 2026 年 12 月 23 日（PST）· Codex。新增共享技能 nori-web-search，更新 Main、Community 指引及 CMO 工作区和技能清单。技能格式和本地 460 项测试通过，跳过一项 Linux 专用测试。CI 全套单测及 Community 读取通过。CMO 模拟沙箱拒读新文件，已在本地复现并仅补上指南路径。验证其余三次无关或越界读取仍被拒绝，待原生 CI 复验。部署后保留本地定制，同步独立工作区索引和 CMO 技能清单，逐个核验可见性，Discovery 继续只用 Firecrawl。

CMO 原生交付 · PR #519 · 2026-12-23（PST）· Codex。上轮 CI 的原生测试通过 2,648 项、跳过 33 项。模拟模型仍要求旧开场白，导致后续 CMO 验收和汇总检查失败。现同时核验工具返回和原线程中的完整稿件、来源与补试经过。沙箱失败时必须向对应线程发送一条包含过程、阻塞和下一步的回复，且不得复用旧稿或泄露内部标记。临时使用 OpenClaw 2026.11.13 发布包与模拟 Slack 验证通过，定向测试 161 项通过，独立测试 1,706 项通过、跳过 2 项。未向真实频道发送消息。待源码构建 CI 和授权环境的送达回执验证。

多 Agent 委派交付 · PR #519 · 2026-12-23（PST）· Codex。复现并更新了要求主流程失败后保持静默的旧断言。等待原线程补发完成，查询子任务链接失败时保留已知操作。同步修正钩子顺序断言，并按锁文件恢复本地缺失的 Querit 工作区链接。修复同类草稿相互覆盖和重启恢复时丢稿的问题。独立回归 1,703 项通过，跳过 2 项，未向真实线程发消息。原生 CI 发现一条旧断言，已同步更新拒绝操作时的交付指引和测试，另修复本地测试脚本路径含空格的问题。定向回归 158 项全部通过。待原生 CI 和授权通道验收。合入 main 的搜索指引更新（559c46cd），保留双方验收记录，合并后 153 项定向测试全部通过。合入 main 的视频简报更新（8d3a2da4），保留视频调研资料读取和共享结果处理两项导入，161 项定向检查全部通过。

多 Agent 委派交付续修 · 2026-12-23（PST）· Codex。已补普通委派重启恢复、原子防重发及合作稿意图标记，修复营销建议缺失时的格式化异常。仅在临时 SDK 环境补齐 macOS 权限检查依赖。定向回归 798 项通过，27 项条件跳过，仓库与差异检查通过。两项飞书源码策略测试待 CI。尚待在授权测试线程核对真实通道回执，本地未上线或外发消息。

多 Agent 委派交付 · 2026-12-23（PST）· Codex。已在本地完成[共享结果契约和投递排查](../reference/delegated-results.md)。回归中修复了状态短句覆盖正文、结束事件先于启动回执、工作区依赖链接缺失和旧钩子顺序断言。使用仓库 Node 工具链和临时加载的 OpenClaw 2026.11.13 正式版 SDK，定向回归 793 项通过，27 项按平台或后端条件跳过。仓库检查、语法和空白检查通过。另有两项飞书原生策略测试因缺少 vendor/openclaw 源码无法启动，未计入上述结果。待原生 CI 和授权通道验收。普通原生委派计时器仅驻留当前进程。未部署，未修改线上配置，未向外发消息。

CMO 联动稿 · 2026-12-23（PST）· Codex。已在本地修复预览、补料后改稿、审核结果判定和线程回传。补齐锁定依赖，将超长索引中的说明移入技能，更新退稿断言，并用无空格路径下的同版 Node 重跑模拟命令行测试。184 项通过，跳过 1 项 Linux 用户权限测试。未写入生产环境，待原生检查、私有工作区技能同步和 Slack 实测。

R28 · 2026-12-23（PST）· Codex。增长服务改用 systemd 凭据，每天仅向 API Direct 请求一次固定账号的公开数据。新增脱敏错误日志并更新独立告警。脚手架、5 项采集测试、18 项监控测试和 180 项 CMO 测试通过。本机跳过 1 项 Linux 用户权限测试。待 CI、邮箱激活、密钥安装、主机切换和真实入库验证。

全员通知 · 2026-12-23（PST）· Codex。在模型调用前静默处理 Slack 的 everyone、channel 和 Lark 全员通知。Slack 原生回执可能早于钩子。离线缺少元数据，联网按锁文件安装成功。脚手架和 38 项本地测试通过。本地缺少上游依赖，原生分发测试交由 CI 运行。CI 通过 2,578 项，跳过 33 项，唯一失败的是 Slack 插件归属测试的旧断言。在缺少 SDK 的本地环境单独复现，补上 Lark 拦截器后，处理器列表的精确断言通过。待 CI 重跑、合并和 OCI 验证。未真实群发。回退本次变更可恢复原有分发逻辑。

NORI-AI-NEWS · 2026-12-22（PST）· Codex。日报和周报共用固定技能流程，定时任务只开放一个专用工具。补齐插件地图后修复文档检查失败，脚手架、80 项 Python 和 25 项 Node 测试通过。本地没有上游源码，原生加载由 CI 验证。待授权同步私有技能和两个任务的配置，保留独立送达检查，核对下次日报及周报。

R28 / Lark 引用 · 2026-12-23（PST）· Codex。按原始消息 ID 核验同群同发送人的首问。社区群可在 30 分钟内复用有限的内存记录。纯阅读追问不开放工具，保留网关权限和原生投递方式。仓库检查及 44 项相关测试通过，待 CI、部署及内部测试群两轮引用验收。

R28 / 会话上下文 · 2026-12-22（PST）· Codex。模型生成前读取经过校验的原始审批卡，为排队的 Slack 追问恢复频道标识、复核成员资格，并检查 Slack、Discord、Lark 的投递目标冲突。本地缺少 OpenClaw SDK。前两轮 CI 先后发现组合测试和加载器检查各有一份过期的钩子清单。第二轮测试通过 2,564 项，跳过 33 项。两处校验现共用一份静态清单，17 项均与三个插件的实际加载日志一致。结构检查和本地 43 项测试通过。待 CI 复测加载器和部署后只读验证。未修改上游或线上审批状态。合入 #486 后，补测排队追问保留原线程且仍拒绝无关的周计划查询。合并后本地 254 项通过，跳过一项 Linux 专用测试。

R28 · 2026 年 12 月 22 日（PST）· Codex。通过现有 CMO 工具增加营销任务能力。离线安装补齐缺失依赖，用无空格 Node 路径重跑模拟命令行测试。脚手架及 283 项测试通过，跳过一项 Linux 用户测试。本地缺少 OpenClaw SDK，完整调度测试留给 CI。OCI 合成调度、文件隔离和模拟模型 ACP 测试通过。待 CI、部署和真实成员按[运行指南](../reference/cmo-nori-runtime.md)验收。 在含 /home/runner 的路径下复现 CI 误报，改为逐项核对两个沙箱的只读挂载。两项路径复测及 39 项定向测试通过，待 CI 重跑。

R28 / CMO 周报 · 2026-12-21（PST）· Codex。调整为三端共用英文稿和微信中文稿。旧版分平台稿可以读取，不能直接发布。离线缺少依赖元数据，联网按锁文件安装成功。结构检查和 186 项测试通过，跳过一项 Linux 用户权限测试。本期已单独提交 Slack 私有补发审批，不重发邮件。待 CI、私有技能和主机配置同步、Discord 频道发言权限及审批后的回执验证。

R28 · 2026 年 12 月 21 日（PST）· Codex。独立监控从洛杉矶时间 11:22 检查增长采集结果。18 项告警测试和 4 项离线采集测试通过，覆盖漏跑、投递失败和恢复。未查询 X 或发送测试消息。待 CI、主机监控安装及 12 月 22 日首次采集。

开发凭据权限 · 2026 年 12 月 21 日（PST）· Codex。脚手架、158 项 Node 和 13 项监控测试通过。交互式 main 开发任务经实时核验后可在本机使用凭据，增加记录脱敏、发送检查与分阶段告警。原生加载、Slack 直发及依赖测试待 CI。备份并安装独立监控，核对定时器、生产钩子和 Slack。不用真实令牌测试，不发送测试消息。

R28 / CMO 周报 · 2026-12-21（PST）· Codex。将三个频道和四份文案纳入原有审批。缩短超长的技能索引，改用无空格路径的 Node 解决测试问题。结构检查和 176 项测试通过，跳过一项 Linux 用户权限测试。待 CI 和获准上线后按[手册](../reference/cmo-weekly-updates.md)同步技能及主机，核对频道、发布回执和微信手动转发提醒。未实际发送。

开发频道主机权限 · 2026 年 12 月 21 日（PST）· Codex。修复 jq 选择器和仓库遍历误判。补上本地工作区依赖链接后，脚手架检查和 137 项测试通过。Slack 信任测试依赖 OpenClaw SDK，留给 CI。主机 gh 2.45 支持普通 pr checks，不支持该命令的 JSON 参数。待 CI、合并、部署和 Slack 验收。回滚可撤销此次守卫改动。 已复现并修复组合短参数和跨命令通配符误放行，原查询回放仍通过。

R28 · 2026 年 12 月 21 日（PST）· Codex。宿主用调研任务的实际查询进行搜索对照。已补上 CI 范围测试发现的共享包文档链接。冻结锁文件离线安装和脚手架检查通过，已复现 PR #470 审查指出的环境变量回退缺失。现先检查提供方和服务地址，再按需使用网关环境变量，保留显式凭证引用。本地 159 项通过，跳过 1 项 Linux 专属检查。待 CI 和上线后备份设置、单独导入私有试验记录、核对主引擎和截止时间、停用旧定时器并更新两次复盘说明。首组真实查询与 Slack 交付分别验收。

R28 / Slack 周报发送查询 · 2026-12-21（PST）· Codex。先识别发送查询，仅允许核验后的私有营销频道负责人查看汇总回执。脚手架通过，合入视频运营和社区发布规则后，验证社区帖不使用邮件回执、在 Slack 审批的订阅邮件仍查邮件记录。与 #476 共用分类和发送账本，修复合并时的语法错误，区分账本缺失和无记录，修正把“不能确认是否已发送”当作成功的测试断言。本地 289 项通过，跳过 1 项 Linux 专用测试。复现并修复两处误判，验证审批串中周报宣传帖可查社媒、指定日期无法核实时不引用本期回执。38 个合成频道与讨论串场景均通过。当前工作树缺少 OpenClaw SDK，Slack 参与策略测试待原生 CI 验证。待部署后拦截输出核验，不发布测试消息或邮件。

R28 · 2026 年 12 月 21 日（PST）· Codex。仅限负责人授权的独立增长采集服务，每个洛杉矶自然日最多一次本账号只读请求。中断或返回不完整时暂停，模型仅查看已保存统计。结构检查和 149 项测试通过，跳过 1 项 Linux 专用测试。更正测试工作目录后，服务器已安装 CLI 的断网模拟测试通过。待原生 CI、安装和首次定时观察，未访问真实 X 账号。

R28 · 2026 年 12 月 21 日（PST）· Codex。把「说人话」的编辑原则并入日常沟通和 X 写稿技能，同步调整 Main 的技能索引和 CMO 独立审稿指令。结构检查和 159 项本地测试通过，macOS 跳过一项 Linux 用户权限测试。模拟审稿覆盖中文轻改和英文原样保留。待原生检查和部署完成，备份并同步 CMO 私有工作区的两份技能及示例，保留本地定制和发布权限。未对外发帖，真实对话效果待验证。

R28 / CMO 周报 · 2026-12-21（PST）· Codex。限制队列覆盖回复，核验定时报告来源，分开读者正文与审核证据，验证 Slack 转义及审批限制。脚手架通过。已复现旧版摘要超长错误，并验证五条满长度摘要通过 Slack 审核和模拟投递。换用无空格 Node 路径后 CMO 通过 132 项，跳过 1 项 Linux 测试。全仓从 107 项失败降到 97 项（1879 通过、32 跳过），包括缺少原生 OpenClaw 和 sqlite-vec 依赖。已备份并更新私有写作规则，回读两条 Slack 更正，未发订阅邮件。原生 CI 发现中文口语查稿请求未识别，已复现并补测查稿和追问稿件来源两种情况。CMO 复测 132 项通过，1 项跳过。a6db69a 原生检查通过。合入基金会新版邮件布局和管理员预览，核对正文和仅供审核的链接，CMO 通过 134 项，跳过 1 项 Linux 专用测试。待最新 CI、部署和真实定时报告验收。

CMO Weekly Updates · 2026-12-20（PST）· Codex。每期只认指定 Slack 管理员账号本人审批。移除命令行摘要发送，接入社区订阅、历史退订和逐人复查，详见[上线手册](../reference/cmo-weekly-updates.md)。已创建并核对 Cloudflare 转发，确认 Resend 发件域，生成专用发信密钥。Nori 通过 157 项、跳过 1 项 Linux 测试。官网通过 513 项，主分支和本分支均有 1 项后台布局断言失败。Go 模板渲染 40 项通过。官网已上线，合成地址退订验证通过。Resend 托管欢迎信的退订入口已发布并回读。主分支更新前原生检查已通过。待合并后复测、OCI 启用、真实审批与投递验收。未发信。

R28 / CMO · 2026-12-21 PST · Codex. 在营销频道为负责人增加只读查询，分开待审投稿、营销计划与周报邮件。修正复测发现的查询语法错误。合并视频策划分流规则，复核含停止指令的查询并保留两组技能说明。合入社区分发更新。CI 并发关联报告测试失败后，将共享测试配置提前写好，保留两个并发操作。结构检查、298 项 Node 测试和 4 项 Python 测试通过。macOS 跳过 1 项 Linux 用户权限测试。待部署后核对 Slack 实际回复与账本。

定时任务可靠性 · 2026-12-21（PST）· Codex。修复周报技能读取、保存参数、回执处理和 Slack 转义校验。告警仅展示预设原因，并核对同一机器人发出的失败通知。已处理本地缺少 twitter-text 和日志故障测试中缺少频道的问题。脚手架、140 项 Node 测试和 12 项 Python 测试通过，跳过一项 Linux 专用测试。CI 和部署后备份并替换独立监控脚本，保留已更新的私有周报技能。核对定时器和审批状态，不代为批准或补发。飞书社区应用上传权限仍需登录管理后台。

CMO Weekly Updates · 2026 年 12 月 21 日（PST）· Codex。沿用官网 PR #65 生成的基金会版式，渲染结果纳入 Slack 审批摘要。线上原卡未经编辑，发件人尖括号被 Slack 转义，未发信。与同期修复一致，按整段文本核验转义。合入 #466 后脚手架、171 项 Node 测试和 12 项 Python 测试通过，跳过 1 项 Linux 专属测试。叙述版示例与后台预览逐字节一致。待 CI、部署和本人重新审批。

CMO 周报改稿 · 2026 年 12 月 21 日（PST）· Codex。确认模板刷新沿用了定时任务原稿。已备份私有数据库并暂停审批定时器。按本期各卡中最新的管理员反馈保存修订稿，发送前再次查验。结构检查和 177 项测试通过，macOS 跳过 Linux 用户权限测试。只读回放核对了两张卡和邮件内容。待 CI 及部署后仅提交新卡，核对正文后恢复定时器，由管理员单独审批。

CMO 周报日期 · 2026 年 12 月 21 日（PST）· Codex。使用实际批次发信日，保留上周统计区间，加入本周计划指引和项目链接校验。合入主分支改动后 182 项测试通过，macOS 跳过 Linux 用户权限测试。两个临时测试地址验证网页及一键退订后已清理。待部署后核对新卡，继续要求管理员审批。

CMO 周报原线程审批 · 2026 年 12 月 21 日（PST）· Codex。取消修订稿独立审批卡，管理员可在原线程单独回复「审批通过」。发送前复查最新完整稿、批准消息及范围。结构检查与 187 项测试通过，macOS 跳过 Linux 权限测试。待 CI 及部署后在原线程说明一次，核对审批绑定并恢复定时器。未代替管理员批准。

CMO 周报 CI · 2026 年 12 月 21 日（PST）· Codex。f4ea217 上合作邮件取消场景未取得第二封模拟草稿的待审状态。保留断言并补充不含正文和审批凭据的阶段诊断。合入主分支后结构检查与 85 项相关本地测试通过，原生 OpenClaw 场景待 CI 复验。

CMO 周报投递 · 2026 年 12 月 21 日（PST）· Codex。服务拒绝示例域后，原流程中断且没有通知。核对批准、名单、版本及服务回执，只继续处理原批次尚未尝试的有效地址，在原线程报告结果。修复审批前过滤、进度通知和中断回执，仅重试 Slack 通知。结构检查与 192 项本地测试通过，macOS 跳过 Linux 权限测试。待 CI 和部署验证。

R28 · 2026 年 12 月 20 日（PST）。Codex 将回复调研限定为搜索 API 索引结果，按轮次核对证据并在 Slack 提醒负责人手动回复。已消除重复技能引用。首次 10 个 CLI 样例因解释器路径含空格失败，同一 Node 24.16.0 换到无空格路径后通过 116 项，跳过 1 项 Linux 专属检查。脚手架通过。待原生 CI 和部署完成后，备份私有配置与指令，替换旧的调研新闻指令，更新并启用原调研任务，核对排期。自动发布保持关闭。

R28 · 2026 年 12 月 20 日（PST）· Codex。Slack 日常进度改用第一人称。交稿卡片分开显示正文、尚未过期的洛杉矶建议发布时间、选题理由和手动发布说明。时间缺失时不再用交稿时间代替，选题理由不引用内部笔记。补齐隔离插件依赖后，原生检查因模拟模型仍查找旧版暂停回复而失败。本地复现后改为直接核对原线程的唯一回复、暂停记录和后续拦截。合并回复调研功能后，保留负责人提醒、原帖链接和每轮一次交稿，确认缺少建议时间时不会显示交稿时间。精简超长工作区指令后，结构检查及 154 项测试通过。macOS 跳过一项 Linux 用户权限测试。待原生集成检查和上线后，同步私有 CMO 工作区和现有定时任务提示，保留原有任务开关和发布权限。

## Discord 入站 · 2026 年 12 月 20 日（PST）· Codex

SA-OBS · 2026 年 12 月 21 日（PST）· Codex。补入八条生产网关 Axiom 查询，中英文运维说明均可进入。已核对查询表达式及字符串与恢复版本一致，文档链接及脚手架检查通过。本次文档修改未查询线上 Axiom。

原生提及规则接收了社区模型白名单之外的全员通知。现改为入队前拒绝全员通知，Discord 路由拒绝原因仅留内部。脚手架和四项合成测试通过。本地缺少已构建的 SDK，路由套件无法加载。待原生 CI、合并和 OCI 钩子与健康检查。未向社区发送测试消息。回退本次变更可恢复旧逻辑，不改计费或频道权限。

首次原生预算测试等待额度提示超时。恢复简短重试提示，同时验证提示全文和零上游请求。本地复测 21 项通过，待原生 CI 复测。

SA-M2 · 2026-12-19（PST） · Codex。按任务查询进度，默认只提供待处理目标索引。三种后端的百轮模拟、重启和权限检查通过。排除本地缺失的原生 SDK 用例并补齐 twitter-text 后，选定测试通过 308 项、跳过 26 项。待 CI、部署及 Slack 实测。

## R28 · 2026 年 12 月 19 日（PST）· 手动发布卡片

Codex 将 Slack 交稿与发布授权分开。仅新审稿通过的营销原创进入交稿队列，无需批准命令。新增原创任务，周二、四、六洛杉矶时间 10:15 运行，不另发定时公告。已备份私有数据和调度配置。结构检查和 131 项测试通过，跳过 1 项 Linux 专用测试。待 CI 和部署完成后同步私有编辑技能和提示词，启用原创任务，保持回复调研和自动发布关闭，核对下一次运行时间。

## R28 · 2026 年 12 月 18 日（PST）· 暂停回复对象调研

Codex 备份 OCI 设置、调度和工作区，关闭 discovery，同步静态优先对象及暂停说明。同步前一次 SSH 连接超时，重连后成功。脚手架和 117 项本地测试通过，跳过一项 Linux 权限测试。待 CI 和部署后复核默认关闭及线上任务状态。负责人明确授权前不恢复调研。

Tool Bridge · 2026-12-19（PST） · Codex。新增按权限读取的 HTTPS 接口，默认不启用。8 项测试、基础检查和本地 MCP 模拟服务通过。待原生 CI、部署和真实服务配置。

## R28 · 2026 年 12 月 18 日（PST）· Slack 手机端交稿

Codex 将负责人待办与 Nori 已完成的工作分开，按需查看稿件、备选、说明及署名。批准卡片单列正文和人工发布后的链接回填步骤。本地结构检查通过，115 项测试通过，跳过 1 项 Linux 专用测试。等待原生 CI，部署后核对更新器，备份并同步 CMO 私有说明和三个 Slack 任务提示词，保持自动发布关闭。

## R28 · 2026 年 12 月 17 日（PST）· 隔离环境审核

Codex 核实网关插件副本无法读取包外审核说明。20:01 PST 的任务超时，留下两份未批准稿，已与历史未决回执一同保留。审核说明改为随插件打包，限制检索次数，每轮只能新建一份草稿，配图建议单列。脚手架和 109 项测试通过，跳过一项 Linux 专属测试。待 CI 和部署后更新选题作业，核对 Slack 交稿与审核正文。
R28 · 2026 年 12 月 17 日（PST）· CI 原生测试未预期交稿附带来源链接。Codex 已更新单稿与批量交稿断言。渲染验证、八项成员回报测试和脚手架检查通过。待原生 CI 重跑后上线。

## R28 · 2026 年 12 月 17 日（PST）· 人工发帖回执

Codex 在编辑库接入可选的 Slack 交稿和负责人回执。已修正技能索引检查发现的风控引用位置问题。脚手架通过，根据评审补齐 Slack 队列和委派结果的负责人报告标记，修正首次测试遗漏空队列字段的问题。CMO 和看板测试通过 111 项，跳过一项 Linux 权限测试。已备份 OCI 配置、调度、工作区和运营库，保留未决回执。待 CI、部署、同步受管文件并验收真实交稿。回滚时移除 manualPostChannelId，保持 X 访问关闭。

## R28 · 2026 年 12 月 17 日（PST）· 网页调研与人工发布

Codex 停用自动访问 X，定时任务仅向指定 Slack 频道交稿。已备份私有规则和作业，核对旧工具和定时器均禁用，限制旧服务启动，仅恢复编辑工作。首次策划在部署重启时中断，确认尚未投递后重跑，19:18 PST 核实营销频道收到线上和线下方案。初测发现旧回执提示和来源重复，已修正。脚手架通过，107 项测试通过，一项仅限 Linux 的测试跳过。待 CI、代码上线及首份审核稿验收。保留历史未决回执供负责人核对。回退时停止投递并恢复编辑配置，不重启旧发布器。

## R28 · 2026 年 12 月 17 日（PST）· 洛杉矶活动与合作方调研

Codex 将首场活动改为洛杉矶线下见面会，把持续寻找合作方和赞助方写入增长技能，索引只留一行。脚手架检查和 46 项定向测试通过。调研因缺少编辑操作而未回传，原文也超过摘要上限。独立审稿尚未确认通过。用量告警后停止线上模型重试。待 CI 通过后备份并只同步本次规则，保留并行修改的账号管控。

## SA-OBS-02 · 2026 年 12 月 17 日（PST）· 定时任务告警直达失败任务

Claude Code。定时任务失败告警原先只链接到 automations 列表，页面默认选中主助手，CMO Nori 的任务需手动切换智能体才能找到。点击独立监控卡片上的按钮还会触发一轮 Nori 回复：OpenClaw 会把 Slack 按钮点击排入智能体，除非 action ID 为 `openclaw:reply_link[:*]`。这一轮没有对应的主人消息，原生 automations 工具只能看到本会话范围，列出 0 个任务；主机守卫按设计拦截了对运行时状态的 shell 读取。原生告警现在通过对原生存储的只读、唯一名称查询链接到 `automations?job=<id>`（若带有指向本控制台的原生 `Inspect:` 链接则优先使用）；查不到时保留列表链接并附查找提示。监控卡片链接到任务及具体运行，并使用原生链接 action ID。22 项相关测试通过。待部署后实际点击核对。

## R28 · 2026 年 12 月 17 日（PST）· 主页更新和置顶

Codex 新增专用编辑命令，核对批准版本和横幅，复用原发布流程并记录主页和置顶回读。脚手架检查和 98 项 CMO 测试通过，macOS 跳过 1 项需要 Linux root 的权限测试。待托管检查通过后部署编辑程序，保持后台发布关闭，在 Chrome 核对获批主页。

## R28 · 2026 年 12 月 16 日（PST）· 精简账号安全指引

Codex 已核实首次部署、私有技能发现和网关热加载。本次将三处账号安全提示各精简为一句，细则集中在 cmo-account-safety。仓库检查、技能校验及 106 项测试通过，跳过一项需要 Linux root 的测试。待 CI 和部署完成后，备份并同步 CMO 私有指引和两份技能，离线核验技能发现。

## R28 · 2026 年 12 月 16 日（PST）· 账号安全

Codex 已将 cmo-account-safety 加入 CMO 配置并更新工作区指引。技能校验、仓库检查和 106 项本地测试通过，跳过一项需要 Linux root 的测试。使用固定的 pnpm 12.15.0 和安装 PyYAML 的 Python 环境。原生技能发现待 CI。部署后备份私有配置和工作区，合入 CMO 指引及编辑技能，安装新技能并追加到现有技能清单，用新会话核对。未获授权前保持定时器关闭。技能无法强制限制独立调用 CLI 的频率。

## R28 · 2026 年 12 月 15 日（PST）· 新旧稿件一起交付

Codex 统一批量稿件的计数与回传逻辑，并要求内部活动方案列出具体候选日期。修复前两项新增回归测试失败，修复后仓库检查和 98 项相关测试通过，跳过一项需要 Linux root 权限的测试。待 CI 通过后检查活跃任务、部署、备份并同步两份私有技能，再复测一次 Slack 并检查用量告警。

## SA-OBS-02 · 2026 年 12 月 15 日（PST）· 开发频道任务查询

Codex 已备份并校验私有守卫配置。网关在 15:23 PST 接受热加载，就绪检查通过。仓库检查和 152 项相关测试通过。独立 Slack 信任测试依赖本工作树未安装的原生 OpenClaw 包。待核对 CI、部署和私有频道成员查询任务定义、来源配置与运行记录的结果。守卫配置可从仅 root 可读的 dev-cron 备份恢复。

## R28 · 2026 年 12 月 14 日（PST）· 活动策划

CI 在存活检查后的首次会话调用失败。原生测试已改为等待网关就绪。模拟启动和退出场景以及 35 项相关测试通过，原生验证留在 CI。

首轮 Slack 回传缺少方案。Codex 已修改委派和增长技能。仓库检查通过。离线安装依赖并改用无空格的 Node 路径运行编辑器模拟测试后，96 项通过，跳过 1 项。待核对 CI、备份并同步私有增长技能，再实测一次 Slack 方案和五份草稿。

## R28 · 2026 年 12 月 14 日（PST）· 独立审稿与 X 自动发布

Codex 实现了中英文独立改写和二次事实复核。审核器不继承写稿会话或工具，宿主保存新版本并批准回复，原创最终版仍须所有者批准。独立 twitter-cli 服务采集线索、按频控写入发送意图、发送并回读，遇账号异常自动暂停。仓库检查通过，CMO 和看板测试 97 项通过，跳过 1 项 Linux 用户权限测试。OCI 合成样例验证了退稿和中英文通过。Google 返回计费限制，改用已验证的百炼 Qwen。CLI 返回 not_authenticated，用量告警检查正常。待托管检查、部署、恢复登录、所有者确认首次实发内容和核验公开链接。

## 2026-12-14（PST）· CMO 增长方案与热点回复 AI 审核

Claude Opus 5.5，受主管线程委托。所有者批准了 Rein 的 X 增长方案，并决定：热点回复可以由 AI 审批；暂时没有真人账号转发，合作企业之后可能会提及基金会账号；首场线上活动由 CMO 策划；捐赠渠道保持关闭，有意捐赠者联系基金会商谈；不投广告。本次新增 `cmo-growth-plan` 技能（成员转化路径与入口、五个增长引擎、回复计划、合作方提及、活动策划模板、捐赠咨询、每周复盘、红线），并在宿主侧加入回复审核：CMO 保存或修改 `trend_reply` 后，先过本地规则，再由独立的 Gemini 3.8 Flash 审稿，通过后以 `ai-review:gemini-3.8-flash` 身份批准该版本。后续 R28 自动发布变更已取代当时的发送流程。同时禁止 CMO 照搬 X 打法技能里的示例开头，自选题优先当天新闻或 Nori 的真实运营记录。本地检查：CMO 回复审核、配图、编辑库、成员结果、运行时和工作区测试均通过。
## R28 · 2026 年 12 月 14 日（PST）· 本机 Codex 配图

Codex 增加了通过 SSH 在本机生图和独立审图的可选方案，主机已收到审核通过的合成图片。仓库检查和 88 项本地 CMO 测试通过，跳过一项 Linux 权限测试。等待托管检查与部署。确认没有活跃任务后，备份私有配置和工作区，仅将 CMO 写稿改用现有通用路由，配图改用私有套接字，同步热点和视觉技能。所有者授权再做一次 Slack 测试。未调整限额，未发布。

## R28 · 2026 年 12 月 14 日（PST）· CMO 只回复本次委派结果

Codex 核对 #436 已部署到 a09e57e，备份了私有工作区和配置，20:18 PST 确认热加载。Chrome 只读预检超时，使用已核实的所有者 Slack 连接发送一次验收请求。模型供应商的月度消费上限阻断写稿，用量检查未告警。回归测试复现了队列旧稿覆盖失败回复的问题。修复后本地 CMO 测试通过，跳过 Linux 权限测试。等待托管检查及后续线上验收，不重发原消息。

## NORI-AI-NEWS · 2026 年 12 月 14 日（PST）· 日报头条长图

Codex 改用编辑按影响和讨论度选出的唯一头条，支持强制双语长图。仓库检查和 Linux 62 项测试通过。初次演练中 Node 继承了渲染器的内存上限，分开运行后中英文 Slack 演练均通过。CI 和部署后需备份独立日报目录，更新两项技能与日报提示词，启用 requireFeature，回读原定时任务。首次实际投递待验证。

## 2026-12-14（PST）· NORI-AI-NEWS 离线海报

Codex 在 PR #431 中改用一个限时运行的 Pillow 进程绘制日报，发送后回读频道附件。用户反馈 Mac 卡死后，渲染改在 Linux 临时目录验证。仓库检查及 59 项新闻测试均通过。未向生产频道发图。托管检查通过后，需单独更新日报运行目录并核实首次定时投递回执。[验证记录](acceptance-evidence.md#nori-ai-news--offline-posters--december-14-2026-pst)

## 2026-12-13（PST）· 双语 AI 日报海报

Codex 将 main 合入 PR #431 后，用当日新闻重新生成了 NORI-AI-NEWS 中英文样图。本地 54 项新闻测试（含浏览器渲染）和 10 项 CI 范围选择测试全部通过。[样图及来源](acceptance-evidence.md#nori-ai-news--daily-posters--december-13-2026-pst)

## R28 · 2026 年 12 月 13 日（PST）· CMO 图文审稿

Codex 接入 Gemini 生成和审图、按版本存图及 Slack 原生附件。隔离生图和审图通过，本地 CMO 测试通过，跳过 Linux 权限测试。等待托管检查和线上图片验收。确认没有活跃任务后备份私有配置与工作区，同步可选生图设置和两个 CMO 技能，在新线程核对。未向 X 发送内容。

2026 年 12 月 14 日（PST）。Codex 复现并修复前台图片回复缺少回执的问题。2f01f03 的 Magpie 进程清理测试首次在 CI 失败，本地及托管重跑均通过。两项必需检查已通过，随后与 #431 出现文档冲突。合入主分支改动后仍需重新检查及线上验收。

## R28 · 2026 年 12 月 13 日（PST）· CMO 搜索与多稿交付

Codex 修复了 Querit 宿主上的沙箱搜索选择，解除单稿保存和回传限制，拆分帖子正文、个人简介与编辑材料。PR #435 复核后，Codex 统一了补充运行与原任务的计数和去重，支持文章及串推保存，并验证两者都无法通过单帖入口发布。首次安装依赖时提示 core-js 构建脚本未获许可，明确禁用该脚本后冻结安装通过。脚手架和 CMO 专项测试通过，仅跳过 Linux 专用权限测试。原生集成等待 CI。合并并自动部署后，检查活动运行，备份私有配置和工作区，仅更新 CMO 条目及有改动的工作区模板，验证热加载及新会话。未向 Slack 或 X 发送消息。

## SA2 · 2026-12-13（PST）· 开发任务文件交付

负责人为 Codex。每次委派使用独立输出目录，逐文件核对 Slack 回执，抑制重复通知并检查 PR 证据。本地检出缺少已构建的 SDK，改用已有的 2026.11.13 构建和 Node 24.16.0 复测。相关测试及仓库检查通过。待托管检查和获授权的双附件实测。未手动部署或向 Slack 发消息。

明确拒绝或确认请求未发出时允许重试。结果不明时只核对原线程。

## 2026-12-13（PST）· CMO Nori 改写为增长营销角色

Claude Opus 5.5，受主管线程委托。账号所有者认为第一版 CMO 工作区无法使用：处处防御性措辞，把 Nori 官网的场景称为“示意”，把 Rein 定位为“由人承担责任”，并要求营销保持克制。线上也显示了 CMO 稿件单薄的原因：CMO 工作区仍是 OpenClaw 的模板 SOUL.md，工具策略只允许 `rein_cmo_editorial`，它既读不到技能文件，也无法搜索网页。PR #433 已补上读取和网页工具，生图尚未接入。

本次改写 AGENTS.md 和 SOUL.md，技能换成七项：`cmo-editorial`、`cmo-positioning`、`cmo-brand-voice`、`cmo-x-playbook`、`cmo-trend-jacking`、`cmo-visuals`、`cmo-humanizer`，停用 `cmo-x-formats` 和 `cmo-prepublish-checklist`。X 排序机制、开头与格式套路、配图流程和 AI 痕迹清单改编自 coreyhaines31/marketingskills（提交 `64d38bd`）和 blader/humanizer v5.0.0（提交 `a7d8ee0`），均为 MIT 许可，许可文本见 `workspace/skills/THIRD-PARTY-NOTICES.md`。技能中记录的所有者决定：Rein 用 AI agent 让 AI agent 在运行时安全（透明、稳定、可控，并充分发挥能力）；Nori 是 Rein 的开源运营 super agent，覆盖非营利组织的全部运营职能；Rein 是在美国注册的非营利组织，积极寻找合作方和资助方，可以公开点名；默认英文，也可发中文；鼓励使用 emoji 和话题标签；没有 X Premium，单帖 280 字符，长帖不编号，可以发 Article；只用基金会账号；配图可以用 Nori 头像和 Rein 标识，内容需要时附图。

nori.rein-protocol.org 是公开的产品官网（由 Vercel 提供），管理看板是 https://nori-admin.rein-protocol.org/。README、README-zh、仓库开发参考和两份看板说明已改正。仓库 AGENTS.md 现在规定：开发和修复类 PR 在必需检查通过后自动合并，无需等待所有者批准。

## 2026-12-13（PST）· R28 · CMO 技能读取与网页检索

Codex 增加了工作区内只读、网页检索和技能目录递归初始化。固定版本的网关拒绝插件在启动时追加核心工具，委派只追加编辑工具，原生工具由 agent 和沙箱策略提供。规划作业可检索网页，离线检查保留较窄的权限。私有图片按稿件版本审阅的流程完成前，图片生成保持关闭。

本地 CMO 测试通过 72 项，跳过一项需要 Linux root 的测试。脚手架检查和原生 CMO 验证通过，后者使用与固定提交一致的独立 npm 运行时。生产只读检查发现自动更新会保留私有配置。待运维获准按[升级步骤](../reference/cmo-nori-runtime.md)应用配置，并在新 SSH 会话中验收。

## 2026-12-13（PST）· CMO 只为 X 写稿，并使用基金会的语气

Claude Opus 5.5，受主管线程委托。基金会目前只有 X 一个社交平台，CMO 的稿件因此都是 X 稿。平台确认环节已经取消：稿件不会再进入「待确认发布平台」状态，Main 不再请所有者确认稿件发到哪个平台，`prepare_platform_confirmation` 和 `confirm_platform` 两个操作也已移除。成员要求为其他平台写稿时，Main 选择新的 `unsupported_platform` 交付类型，插件回复目前只支持 X，不会启动 CMO 运行。每一版正文仍须所有者批准后才能发布，改稿后批准失效。原先停在平台确认的稿件，获得批准后即可发布，不需要迁移。如需在审计记录里留痕，主管可在部署后运行一次 `scripts/cmo-mark-drafts-x.mjs`。脚本默认只预览；加 `--apply` 后，每个受影响版本写入一条 `x_only_platform` 审计，重复运行不会重复写入。生产环境尚未运行。

Slack 查稿回复里，正文最后一行已经是来源链接（例如 `Fix: <…/pull/409>`）时，回复又把同一链接附了一遍。现在只要正文已含该链接，无论是 `<url>`、`<url|标签>` 还是纯文本形式，回复都不再追加。

CMO Nori 工作区改为精简的 AGENTS.md，另增 CMO 专用的 SOUL.md 和四项技能：`cmo-brand-voice`、`cmo-positioning`、`cmo-x-formats`、`cmo-prepublish-checklist`。内容依据 rein-protocol.org、nori.rein-protocol.org、组织的公开 GitHub 仓库和仓库内需求文档，每项技能都列出了来源。@reinfoundation 的时间线未登录无法读取。配置脚本会把 SOUL.md 和全部 CMO 技能放入工作区，并为 agent 登记这五项技能。已有工作区文件不会被覆盖，升级时按 [CMO 运行配置](../reference/cmo-nori-runtime.md) 的说明合入。

本地检查：CMO、工作区索引和迁移脚本测试 74 项全部通过；`node scripts/check.mjs` 通过。本工作树未安装 OpenClaw，全量测试中引用 `openclaw` 的文件共 101 项无法加载，其余测试全部通过。原生 CMO 验证脚本（`scripts/verify-cmo-native.mjs`）已按只支持 X 的场景更新，由 CI 运行。没有发送 Slack 消息、没有发布 X 帖子、没有部署，也没有写入生产数据。

## 2026-12-12（PST）· 开发 Codex 失败处理及其运行环境

Claude Opus 5.5，受主管线程委托。18:17 PST，成员在 #nori-development 重试 Sam Liu 资料任务。开发 Codex（flow `66d92f39`，run `5077379c`）在改动前停止，原因有三。一是 `gh` 没有凭据：专用账号只拿到已绑定的 `NORI_*` 变量，而配置里只有 `NORI_LINEAR_TOKEN`。二是 DNS 失败：codex-acp 1.12.0 默认以 `agent` 模式启动，这是关闭网络的 workspace-write 沙箱，无论 `config.toml` 怎么写都一样；11 月 21 日以来每次开发会话记录都是 `network_access:false`。三是 `$HOME` 归 root 所有，提示词却让 Codex 克隆到 `$HOME/dev-checkouts`，而不是它可写的工作目录。原生运行仍记为 succeeded。Main 在结算唤醒中调用模型 21 次，执行 12 次 exec 和 3 次 process，在自己的 checkout 里重做改动、推送并开出 PR #62，再把 flow 评审为 `complete`。续跑发送器已于 18:22:33 PST 把 PR 链接发到原线程（Slack 回执 `1797128553.299359`），Main 随后按提示词返回 `NO_REPLY`。

改动：`rein_continuation status` 给出 `failureAnalysis`（`environment` 或 `task`）。被环境挡住的尝试，评审拒绝 `complete` 和 `continue`。开发线程的唤醒轮有独立的宿主工具上限 `developmentTurns.wakeHostToolCalls`，默认 2。开发线程中的运行若推送、开 PR 或部署后静默结束，又没有续跑报告，就在原线程发固定提醒。提示词让专用 Codex 经 HTTPS 克隆到 `<cwd>/dev-checkouts`。启动器设置 `INITIAL_AGENT_MODE=agent-full-access`，私有 HOME 存在时改用它。续跑结果不再重复完整任务书，重试线程中五条结果从 35,953 字符降到 18,812。

当晚负责人决定，开发 agent 以完全访问运行，边界是受控的 #nori-development 入口，而不是 Codex 沙箱。Codex 在每次会话（由启动器设置）和 `config.toml` 中都使用 `danger-full-access`、approvals `never`。HOME 改为归 worker 所有的 `/var/lib/nori-codex-development/home`，checkout 放在 `$HOME/dev-checkouts`。负责人随后又决定给 worker 免密 root：经 visudo 校验的 sudoers 片段，用于 Docker、测试环境等，安全边界仍是受控入口。负责人已授权主机变更，由主管审阅后执行 `deploy/acp/apply-development-codex-full-access --apply`。脚本先检查有无进行中的运行，再备份、生成回滚脚本，并以 worker 身份验证。GitHub 访问按负责人最终决定，共用网关用户现有的 gh 登录（`tempest2023`）：脚本把它复制到 worker 的 HOME，设 `git_protocol https`，以 worker 身份运行 `gh auth setup-git`，再用 `gh auth status`、`gh api user`、`git ls-remote` 验证；`--sync-gh` 可重新同步。不需要新 token。现场验收需要在执行后跑一次开发 Codex，完成克隆、推送和开 PR。

## 2026-12-12（PST）· 双语 AI 日报海报

Codex · NORI-AI-NEWS。日报文字发布后可从本期成稿选一条新闻，优先安全议题，通过 ClawHub 技能 xiaohongshu-note 1.0.0 渲染中英海报。图片原生投递使用独立账本。示例配置默认关闭。开发验证通过 54 项新闻测试和 10 项 CI 范围选择测试。生产启用有待另行授权。[样图和验证记录](acceptance-evidence.md#nori-ai-news--daily-posters--december-12-2026-pst)

## 2026-12-12（PST）日报读取自定义 Agent 目录

Codex · SA-OBS-02。主日报按环境、Agent ID 和规范绝对路径读取额外登记的数据库，保留 CMO 两份登记。本地测试通过 43 项，跳过两项原生集成测试。刷新独立导出后，预检覆盖四个来源，用量标识冲突为零。待部署后重跑并确认送达。

## 2026-12-12（PST）· CMO 回报和调用计数修复

负责人为 Codex。上轮验收中，Main 改写回报时漏了署名。Slack 把连接器标记接在“推”字后面的同一行，导致稿件入库时就被记为平台待确认。第一轮写稿在前台等待结束后才返回，当时已错过自动补写窗口。看板把九次模型调用的汇总用量当成了一次调用。

写稿和查稿的最终 Slack 回报现在使用队列保存的正文和署名。平台识别覆盖了线上出现的同一行标记。没有存稿时，原委派仍有效就补写一次；超出窗口则在原线程明确说明没有稿件入队。看板按每次调用的原生标识计数，保留历史 token 总数，单列缺少调用明细的历史运行。

中英文回报按成员请求的语言显示队列状态、署名和重写提示，稿件保留原文。回程记录保存语言，重启后也能恢复。

锁定版本的原生网关已用合成账号验证。全量本地测试通过 2,381 项，跳过 33 项。上线后待负责人另行授权一次写稿和一次查稿，再核对五条历史配置下的实际消耗与路由账单。

## 2026-12-12（PST）· 共享 Slack 账号的频道历史改为 5 条

02:38 PST，网关接受负责人批准的配置变更，`channels.slack.historyLimit` 从未设置（默认 50）改为 5，取代 12 月 1 日 #371 的决定。范围包括开发频道、同账号另外 17 个已配置频道，以及通配规则覆盖的频道。首次进入已有线程时，初始上下文上限也从 20 条降到 5 条。独立备份与线上配置逐字段比对，仅此一处变化。Slack 连接已就绪，受限备份目录保存了原配置和撤销该字段的脚本。

获准重发的写稿请求在配置变更前启动。Gemini 用时 91.6 秒，新增一份稿件的一个版本，正文已回到原线程。库里有发起人和共同作者，运行记录有 Gemini 模型，但回复遗漏署名；尽管成员已说“推”，稿件仍被标成待确认平台。50 条配置下 Main 四次输入分别为 32,933、34,230、34,952、43,352 token，含输出共 147,117 token；Gemini 用量 72,975 token。最终用量检查为 OK，共 220,092 token。5 条配置下同类写稿请求的实测值尚缺。

## 2026-12-12（PST）· CMO 生产验收

OCI 已部署 #421 至 #423，运行提交为 `0baaab3`。变更前未发现真人任务。Main 继续使用 auto，CMO 启用 marketing 专用调用凭据并同步私有工作区指令。共享 Slack 账号维持 50 条历史。此前从提示词拆分估计频道上下文连同包装每次约 5,800 个输入 token，账单没有单列这一项。

写稿消息先发送，因 Slack 连接稍后就绪，实际入站处理晚于查稿。查稿只读出两份已有稿件，没有改稿或启动 CMO，回复漏掉署名。写稿启动一次 Gemini 3.8 Flash 子任务，它查看队列、稿件历史并搜索工具，95.8 秒后结束，未保存正文。原线程收到未完成的最终回报。两条回复均未出现来源白名单措辞。没有对外发布。

写稿 Main 共 4 次，逐次输入 33,300、34,641、35,165、43,418，总用量 147,734 token。查稿 Main 共 2 次，逐次输入 33,133、33,915，总用量 67,759 token。Magpie 记账 9 次 marketing 调用，共 82,036 token；运营库路由计数只记到 1 条输出。最后 15 分钟用量检查为 OK，15 次调用共 297,529 token。两项调用次数达标，成稿入队、回复署名及看板路由计数仍待修复。

## 2026-12-11（PST）· 所有聊天路由恢复百炼

负责人为 Claude Opus 5.5，经负责人批准。百炼 Token Plan 于 08:00 PST 重置，#280 的 Gemini 临时方案随之结束。11:03 直接向 Magpie 请求 `bailian-token-plan/deepseek-v4.1-flash`，返回 200，未发往任何频道。

所有改动都通过 Router Console API 完成：持有更新锁，每步都有带日期的备份，热加载，没有重启（`NRestarts=0`）。第一步在 11:03 把 `general` 从 Gemini 3.8 Flash `medium` 改为百炼 `high`。控制台不接受该模型使用 `medium`，被拒的那次保存没有留下改动。第二步在 11:04 把 `research` 和 `quick` 改为百炼，并把社区范围的 `allowPaidUsage` 改回 `false`。`quick` 也由负责人决定改回百炼。`code` 和 `fallbackRoutes: []` 没有变化。备份位于 `/var/lib/nori-updater/config-backups/` 下的 `bailian-revert-281-stage1-20261211T190352Z` 和 `bailian-revert-281-stage2-20261211T190454Z`。

第二步在 Slack 验证通过后才执行。11:04:07，`rein-test-lead` 在 `#rein-agent-test` 发出 `[验收测试 #281]` 提及，11:04:42 收到回复。Magpie 记录该轮使用 `deepseek-v4.1-flash` `high`，状态 200。token 检查为 OK，唤醒检查为 HEALTHY。只读扫描未发现固定在 Gemini 上的会话、定时任务或 agent。Lark、Discord 和 iMessage 共用 `general`，没有单独发测试消息。

百炼是常驻路由。额度用完时，Nori 会返回额度错误；按负责人的决定，不会自动切换到 Gemini。当天稍后新增的 CMO `marketing` 路由仍使用 Gemini 3.8 Flash，这也是负责人的选择。[路由布局](../reference/unified-subscription-access.md#live-oci-route-layout-and-model-refresh)

## 2026-12-11（PST）· CMO 部署与后续验收

#420 的七项检查通过，部署前未发现进行中的真人请求。OCI 已运行合并提交 `210b01e`，两份 CMO 工作区指令已同步。部署后 15 分钟用量窗口为 0 次调用、0 token，状态 OK。本轮未发送 Slack 验收消息。

后续分支包含超时排查、一次原稿补充、运行署名及专用 Magpie 路由。本地验收使用 SQLite 合成数据和固定版本 OpenClaw 网关及模拟模型。新路由的实际账单、Gemini 成稿和真人 Slack 回程留待获准部署后核对。

## 2026-12-11（PST）· 开发频道简单请求的 Main token 消耗

负责人 Claude Opus 5.5。证据均为 OCI 只读数据：Magpie `usage.jsonl`，以及 18:20 和 21:30 两轮 main agent 的会话记录和 `systemPromptReport`。

- **单次调用。** 每次 Main 调用起步约 35.4k 输入 token：工具 schema 约 7.7k，工作区文件约 6.7k（`AGENTS.md` 约 4.4k），延迟加载工具目录约 4.0k（82 个工具），skills 列表约 3.8k，其他 OpenClaw 提示约 3.9k，Slack 频道提示约 1.4k，运行时上下文约 5.8k（含 50 条频道历史），本轮提示和 task-loop 前置文字约 2.0k。之后每次调用再加 0.5–1k 工具结果。
- **调用次数。** OpenClaw 的 plan-completion check 在每个用过工具的回答后再追问一次，Main 随即重新开工：第一轮两条请求分别多出 4 次和 13 次，第二轮多出 6 次和 3 次。第一轮“有哪些稿子等我看”的追问还新建并修改了一份稿件。查事实最多用了 14 次命令和搜索，其中两次是 host guard 拒绝在部署目录 `grep -r`。CMO 工具是延迟加载的，需要 `tool_search`/`tool_describe` 来回，查队列要分三四个分区读。
- **缓存。** 一次运行内缓存读取单调增长，跨线程复用了 27,392 个前缀 token，没有每轮变化的内容破坏缓存。Magpie 单独记录缓存输入；Token Plan 对缓存输入的扣费比例官方没有公布。
- **改动。** `rein-acp` 新增 `developmentTurns`（默认 `completionCheck: answered`、`hostToolCalls: 6`）：开发频道真人请求已给出回答时直接收尾，不再追问；回复里承诺继续做、保存过进度计划或已追问过时保持原生行为。同一请求超过 6 次宿主工具调用时拒绝并提示改派。开发频道前置文字写明一次查事实、一次委派 CMO。`rein_cmo_supervise` 默认 status 一次返回各状态稿件数、账号绑定和已授权来源。两个 CMO 工具描述开头写明调用方式。
- **检查。** `node --test tests/development-turns.test.mjs`（6 通过），相关 CMO、状态和 host guard 测试（160 通过），`node scripts/check.mjs` 通过。未初始化 OpenClaw 子模块时全量 `node --test tests/*.test.mjs` 有 97 个失败，与未改动的 `HEAD` 相同，另有一个计时测试单独重跑通过。原生 OpenClaw 检查在 CI 运行。
- **待办。** 部署后由协调线程安排线上验收：查稿 ≤ 3 次 Main 调用，写稿 ≤ 5 次。单次前缀需另行处理：开发频道 `historyLimit`、`AGENTS.md` 拆分、收窄 Main 的工具目录。

## 2026-12-11（PST）· 运行时 AGENTS.md 改为技能索引

`workspace/AGENTS.md` 从 19,691 字符降到 6,585 字符，只保留每次对话都要用的规则：权限与身份、冒充绑定的拒绝、如实报告结果、信息边界、回复语言，以及由脚本管理的 Trusted Slack development 一节。场景规则原文迁入八个新技能（`rein-discord-participation`、`rein-member-identity`、`rein-governance-proposals`、`rein-governance-voting`、`rein-funds`、`nori-activity-operations`、`rein-member-memory`、`nori-cmo-delegation`）和三个已有技能（`nori-browser`、`nori-job-matching`、`nori-rsi`）。`tests/workspace-agents-index.test.mjs` 检查 8,000 字符上限、索引条目和每条迁移规则。每轮注入文本（AGENTS.md 加工作区技能目录）从约 26,900 字符降到 17,100 字符，按每 token 四个字符估算，约从 6,700 降到 4,300 token。本地 `check.mjs` 通过；本地全量测试的失败文件与未改动的基线完全相同，都是本机缺少依赖所致；原生技能发现在 CI 中运行。尚未部署：在监督线程安排部署前，线上网关仍使用旧文件。

## R28 · 2026-12-11 PST

本地网关用模拟模型重放带提及和应用署名的 Slack 写稿请求，保存一份 iMessage 草稿并回传。查稿先列主题和待办，委派仍在运行时限制该轮诊断。新增行为待生产验收。

## 2026-12-11（PST）· R28 发布确认

成员没有说明平台时，CMO 可以先把稿子写好并保存。队列记录原始请求是否指定 X。平台不明或升级前留下的待发稿件，需要现有账号所有者确认发到 X 的具体正文。编辑终端在准备发送时核对该决定，改稿后需要重新确认。上次验收的一份稿件和两版正文保留在生产队列中。

## 2026-12-11（PST）· CMO 生产验收与用量排查

两条回复都到了原 Slack 线程。写推请求启动一次 Gemini，未保存稿件。随后查询队列却于 18:26:11 创建了本次验收测试稿，18:26:41 又修正了仓库链接。这份测试稿保留在队列里，共两个版本，未发布。

18:20 至 18:27 的 56 个模型响应标识全部匹配到计费记录，对应两个 Main 运行及其各自的 CMO 子运行。写推时 Main 调用 29 次，消耗 1,292,033 tokens；Gemini 调用一次，消耗 4,235。查稿时 Main 调用 17 次，消耗 692,678；Gemini 调用 9 次，消耗 48,193。总计 2,037,139，其中缓存输入 1,920,227，非缓存输入 96,604，输出 20,308。Main 反复执行命令、查询和调用工具，两份 Main 记录都没有回传事件标记或额外唤醒。

本轮仅提交候选修复。用量恢复正常并获用户确认后，按相同顺序发送两条验收消息。逐线程检查第一条只保存一份 X 稿，第二条只查看该稿，子运行和稿件版本均不增加；核对 Slack 原文中是否出现内部字段，并复测用量。

## 2026-12-11 (PST) · R28

社媒写作、活动策划和复盘交给 CMO，查看稿件、进度和纠稿走监管工具。主提示词共 19,592 个字符，上限 20,000。已有 Slack 频道提示在原位置更新。固定版本 OpenClaw 2026.11.13 使用模拟 Slack 和模型，原线程只收到一份保存的完整稿件，随后查看队列没有启动第二个子任务。真实 Slack 和 Gemini 需另行验收。

在临时测试副本中缩短等待时间后，同一网关在超时后也将全文发回原模拟线程。看板分别显示交给 Main、宿主确认送达、取得 Slack 回执和需要核对的状态。

已知风险。同一轮 Main 重试时，即便改了措辞，也会复用原任务。如果 Slack 重投同一条消息并启动新一轮 Main，OpenClaw 2026.11.13 有时缺少关联两次运行的标识，可能再建一份稿件。遇到回报不明时，先核对原线程和编辑队列。

## 2026-12-11（PST）· R28 离线 X 状态

负责人 Codex。编辑及监管工具、选题提示和看板分别显示账号绑定、本次查询是否检测登录、最近采集时间和暂停原因。升级步骤覆盖已有工作区说明和定时任务。生产验证待合并后执行。

## 2026-12-11（PST）· R28 CMO Nori

负责人 Codex。五轮设计评审核对了账号范围、原生委派、运营监督、投递恢复及编辑桌面。生产方案在 OCI 同机保留专用浏览器、前台 twitter-cli 和权威 SQLite 队列，管理看板读取运营报告。

本地测试覆盖插件访问真实 SQLite、伪终端操作、并发投递、重启恢复和看板登录。OCI 已准备独立系统用户、Chrome、固定版 twitter-cli 0.9.0 和 SSH 隧道桌面。操作者已登录。前台 twitter-cli 核实 @reinfoundation，读回既有帖子的作者和正文，队列已绑定数字账号。生产 Nori 已加入新建的私有营销频道。运行时激活、频道权限及新发帖回执仍待验收。[验收记录](acceptance-evidence.md#r28--cmo-nori--december-11-2026-pst)

OCI 上的固定版网关已验证从两个真实 Slack 频道及 SSH 沙箱生成的候选配置。本地固定版网关使用成员专用委派工具启动了独立 CMO。暂停与新运行、稿件写入在同一数据库事务中互斥，监管纠正和在途结算仍可完成。

PR #415 已合并为 `eb2dd7050c5d` 并部署至 OCI。2026-12-11 11:34 PST 网关就绪并重新连接 Slack。两个私有频道已配置成员委派与监管。11:37 PST 原生指标作业完成，耗时 14,795 毫秒，SQLite 记录输入 29,741 token（含缓存 22,528）和输出 1,530。生产看板渲染器显示了上述用量。发现、策划、指标和周评作业已启用，均不向频道发送消息。发行窗口等待首稿批准。两处真人成员操作、管理员登录后的页面验收及新帖回读仍待完成。

## 2026-12-08（PST）· 默认联网搜索改为 Querit

负责人 Claude Opus 5.5，PR #410。负责人要求：在 OCI 上配置 Querit Search API key，接入 Querit 并设为默认搜索方式，再在 Slack 中测试。详见 [Querit web search](../reference/querit-web-search.md)。
- **改动：** `plugins/rein-querit-search` 通过公开 SDK 注册原生 `web_search` provider `querit`，自身不注册 hook 或工具。
- **检查：**
  - `node --test tests/querit-search.test.mjs`（12 项通过）、`tests/ci-scope.test.mjs`（10 项通过）、`node scripts/check.mjs`。
  - 真实 API：每类过滤条件各调用一次（时效、站点包含、语言和国家、日期范围加站点排除），均返回 HTTP 200 且结果符合条件。
  - OCI 上固定版本 OpenClaw 2026.11.13，隔离配置：`config validate` 通过；`infer web providers` 显示 `querit` 可用、已配置、已选中；`infer web search` 用环境变量 key 返回了经过包装的结果。
- **线上变更，19:13:25 PST：** 持更新器锁做计划内重启。重启前无在途请求，token 用量 OK，wake 检查 HEALTHY。
  - 备份在 `/var/lib/nori-updater/config-backups/querit-20261209T031325Z`。
  - 插件装在 `/opt/nori-querit-search/ddf503d6`（root，0755/0644；`node_modules/openclaw` 链接到 checkout 的 `vendor/openclaw`），合并不会更新它。
  - key 在 `runtime/openclaw/nori-querit.key`（ubuntu，0600；`nori-dev` 读不到），通过 `querit-key` 文件 secret provider 引用。
  - `tools.web.search.provider` 由 `firecrawl` 改为 `querit`。Firecrawl 配置和 key 保留，网关将其 SecretRef 报为 inactive surface。
  - 插件加载成功（`loadFailedCount=0`），Slack socket mode 于 19:14:19 PST 重连。
- **Slack 验收，`#rein-agent-test`，19:16:46 PST：** 测试账号询问 Querit 每月免费额度，要求附来源并说明所用 provider。
  - `main` 调用了 `web_search`，工具结果来自 `"provider":"querit"`（5 条结果，1,649 ms）。
  - 19:17:06 的回答：每月 1,000 次，来源 querit.ai，provider 为 `querit`。Slack 于 19:17:44 记录 `delivered reply`。
  - 尚未确认：已发送消息的文本，因为没有可用的 thread 读取权限。回答之后，原生 plan-completion check 又触发了一轮 `exec`/`read` 调用（其中一次读取凭据被宿主护栏拦截），最后以 `NO_REPLY` 结束。
- **变更后：** token 用量 OK，wake 检查 HEALTHY，临时目录已删除。`/tmp/probe-id`（ubuntu，0664，12 月 7 日）对 `nori-dev` 可读；它早于本次变更，未改动。
- **回滚：** stop，还原备份中的 `openclaw.json`，再 start；或以计划内重启把 `tools.web.search.provider` 改回 `firecrawl`。
- **待办：**
  - 审阅并合并 #410。
  - 合并后可把加载路径改为 checkout 中的 `plugins/rein-querit-search`。
  - 确认 Slack 中实际发出的文本。

## 2026-12-08（PST）iMessage 回复被补全检查的状态句替换

负责人 Claude Opus 5.5。17:55 PST，负责人通过 iMessage 询问当晚活动信息。Nori 完成检索，写出完整答案，结束了这一轮。随后 OpenClaw 的补全检查追问是否还有可推进的工作。模型回了一句状态（“活动信息和路线已经齐了…”），iMessage 只收到这句状态。18:43 负责人再次询问。这次检查的回复是 `NO_REPLY`，答案正常送达。
- **原因：** 固定版本的 OpenClaw 在每个用过工具的用户轮次之后追加一次 `openclaw.plan-completion-check`，对它的回复会成为最终回复。Slack 开发频道在提示词里有相应说明，状态类问题也由插件自行定稿（#408）。Photon 没有这层处理。线上近 7 天的只读统计：`main` 的 iMessage 有 2 次检查，其中 1 次替换了答案；`main` 的 Slack 有 13 次检查，10 次继续调用了工具，3 次替换了答案；`nori-community` 的 Discord 有 1 次检查，回复为静默。检查经常会带来后续工作，所以保留。
- **改动：** `rein-reply-presentation` 增加可选的 `keepAnswerAfterCompletionCheck.channels` 设置。检查之后模型没有再调用工具时：只有状态的回复由检查前的答案替换；简短的补充或更正接在原答案之后发出；完整的新答案原样发出（#409 的 Codex 审查意见）。详见[回复格式](../reference/reply-presentation.md#answers-replaced-by-the-completion-check)。
- **检查：** `node --test tests/completion-check-answer.test.mjs tests/reply-markdown.test.mjs tests/reply-presentation-config.test.mjs`：27 项通过，新增 7 项，其中一项用合成数据重放了这次事件。本地只安装了该插件的依赖，没有 OpenClaw 构建产物，原生网关检查交由 CI。
- **部署：** 19:29 PST 确认没有在途请求、token 用量正常后，合并 #409（`0348cd4`），19:33 由自动更新部署。19:35 持更新锁做计划内重启，给插件条目加上 `"hooks": {"allowConversationAccess": true}` 和 `"config": {"keepAnswerAfterCompletionCheck": {"channels": ["photon"]}}`。重启前 OpenClaw 校验了候选配置，插件的三个钩子都能加载。19:36:20 网关就绪，Photon 重新连接，token 用量和陈旧唤醒检查均正常。备份和 `rollback.sh` 在 `/var/lib/nori-updater/config-backups/reply-pres-409-20261209T033524Z/`。
- **验收：** 21:11 PST 左右，负责人在 iMessage 问了一个需要联网搜索的问题，完整收到了搜索结果。网关在 21:11:37 PST 为这次运行记录了 `sent its answer from before the completion check`，说明检查的回复只有状态，实际送达的是检查前的答案。之后 token 用量检查仍正常。重启手册要求的 Slack 基线消息未发送，以负责人的 iMessage 测试作为验收。

## 2026-12-07（PST）开发频道状态回复

负责人 Codex，关联 #380、#394、#395。修复独立状态查询的参与和最终回复选择，区分小票文件 ID 与消息时间戳，并给保留配置的迁移流程加入只读注册检查。`pnpm check` 和定向合成测试通过。本地缺少固定版本的 OpenClaw 构建产物，原生检查交由 CI。**PR #408 于 15:05 PST 合并（`04a7403`），15:08:47 PST 部署；15:11:16–15:11:21 PST 在计划内重启中写入线上配置。** 合并和配置写入由负责人在 12-07 授权。
- **合并前：** 没有在途请求，token 检查正常。
- **配置写入（一次计划内重启）：** 只改了四个键，生成候选的脚本对此做了断言。
  - `rein-reply-presentation` 加入 `plugins.entries`（`enabled: true`）、`plugins.allow` 和 `plugins.load.paths`。此前 #387 的格式插件从未在线上加载，所以 Slack 回复没有被格式化。
  - `rein-acp` 的 `selfStatus.receiptReplyChannelId` 设为开发频道。它限定在哪个频道的 thread 里提问时，记录的小票 PNG 可以回在提问人自己的 thread 下，不是发送目标频道。
  - `configureReplyPresentation` 的其他默认项（表格模式、输入提示反应、各渠道 `full` 用量页脚）没有写入，因为它们会改变所有频道的回复。
  - 步骤：在途请求检查通过，持更新锁，按准备阶段快照校验 sha，带日期备份，停止 → 安装 → 原生 `config validate` → 启动。配置 sha `fb7b9ab6` → `e66ad84f`。备份和回滚脚本在 `/var/lib/nori-updater/config-backups/reply-pres-408-20261207T231116Z`。
  - 写入前，候选配置通过了原生校验、`--check-registration`，两个插件的 `plugins inspect --runtime` 都显示已导入、已加载。
- **重启后（网关 15:12:11 PST 就绪）：** 启动时没有续跑任何会话。`rein-reply-presentation` 和 `rein-acp` 加载失败 0、注册失败 0。重启后没有错误日志。token 检查正常，唤醒检查健康（唤醒和续跑轮次都是 0）。没有在 `#rein-agent-test` 发基线消息，以负责人的复测作为基线。
- **负责人验收（12-09 确认）：** 在 `#nori-development` 复测通过：token 用量、定时任务列表、小票图片回在原 thread、Slack 格式。#380、#394、#395 已关闭。
- **回滚：** 运行备份目录里的 `rollback.sh`（停止 → 还原 → 启动）。只回退 #408 时，还要删掉 `receiptReplyChannelId`，旧版 `rein-acp` 的 schema 不接受这个键。

## 2026-12-07（PST）· 每日收据：OpenClaw 会话记录条目不再显示 Price unavailable（SA-OBS-02）

SA-OBS-02，负责人 Claude Opus 5.5。负责人问题：最近收据里标着 Price unavailable 的 `openclaw` 一行是什么，实际用的是哪个模型。详见[每日收据](../reference/daily-agent-receipt.md)。
- **原因：** 11 月 30 日更新 OpenClaw 版本后，`main` 的会话记录里出现了 OpenClaw 自己以 `openclaw` provider 写入的条目：`automation-result`（后台或 cron 任务的结果贴回会话）和 `command`（斜杠命令回复），用量均为 0。来源读取器原本只排除 `delivery-mirror`，于是这些条目被当成直连调用，Magpie 无法定价：12 月 1 日 18 条，2–5 日每天 2 条，6 日 6 条，全部 0 token。它们背后没有模型调用。以 12 月 6 日为例，这些条目之前的后台工作经 `rein-magpie` 调用 `gemini-3.8-flash`，已计入 Google 一栏。
- **改动：** `scripts/nori-usage-sources.mjs` 把用量为 0 的 `openclaw` provider 条目作为占位条目排除；用量不为 0 的报告为统计缺口。
- **检查：** `npm run toolchain:pnpm -- exec node --test tests/daily-agent-receipt.test.mjs tests/daily-agent-receipt-delivery.test.mjs tests/nori-usage-sources.test.mjs`：42 项通过，新增 1 项。用新读取器对线上数据做只读预览（不刷新、不发送）：12 月 6 日由 166 次 / 6 次未定价变为 160 次 / 0 次，金额 $1.1928 不变；12 月 1 日 Google 一栏不变（608 次，$5.2525），不再有 `openclaw` 一栏。预览用的 ACP 导入已过期，所以 12 月 1 日 OpenAI 的 6 次不在预览内；正式发送会先重新导出。
- **恢复：** 回滚该 PR 即可。已发送的收据和 Magpie 账本未改动。
- **待办：** 合并定于 09:40 PST，避开早间定时任务；12 月 8 日 07:30 的收据是第一次带此改动的定时发送。

## 2026-12-06 至 07（PST）· 定时任务：权限预检与拦截报警（NORI-CRON-ACCESS）

NORI-CRON-ACCESS，负责人 Claude Opus 5.5。负责人要求：以后不能再有定时任务被权限规则无声拦下，并检查 Nori 的所有定时任务。**线上配置于 23:27:30–32 和 23:35:39–41 PST 写入；PR #405 已合并为 `0597540`，23:56:14 PST 部署；12 月 7 日 00:44 PST 完成端到端报警验收。** 详见 [Slack 可信宿主访问 → 定时任务](../runbooks/trusted-slack-host-access-zh.md#定时任务)。
- **盘点（12 月 6 日 23:00 PST）：**
  - 启用的原生 Cron 任务共 10 个。其中 6 个是 `command` 任务，不经模型工具，不受护栏和运行预算影响：`nori-seo-slack-daily`、`nori-seo-daily`、`nori-daily-agent-receipt`、`discord-daily-onboarding` 和两个 AI 新闻检查。它们最近一次运行均为 `ok`；唯一例外是 `nori-ai-news-daily-check` 在 16:15 故意失败的测试。
  - 4 个是 `agentTurn` 任务：`Memory Dreaming Promotion`（无工具调用）、`nori-ai-news-daily`、`nori-ai-news-weekly`、`nori-seo-weekly`。
  - 已停用：3 个 heartbeat、2 个已完成的验收任务。6 个每周 `skill-collection-review` 任务在 12 月 1 日 2026.11.13 的 state 迁移中被删除；其中 `nori-community` 那个此前每周都以 `sandbox workspace is not read-write` 失败。已停用的 Lark、Discord、ACP 试点 profile 仍留有旧 cron 存储，但没有网关在运行它们。
  - 宿主定时器 `nori-cron-monitor`、`nori-lark-notifications` 每分钟运行，无失败。
  - 审计 11 月 20 日以来所有 cron 会话的记录，护栏或预算拦截只出现在 12 月 1–6 日的 AI 新闻日报中。
- **按线上规则重放最近运行发现的问题：**
  - 即使在 12 月 6 日修复之后，当前规则仍会拒绝 AI 新闻日报 5 条、周报 16 条命令：对快照和版次的通配符，以及在 `runtime/ai-news` 下运行的内联 Python（护栏把 `d['key']` 当成通配符遍历）。
  - `runtime/seo` 对两层护栏都可遍历，`cat runtime/seo/*` 这类通配符能读到 `bing-api-key.txt`（和 `google-service-account.json`）。`runtime/ai-news/backups/20261116T112307Z` 里有两份网关配置副本。
  - `nori-seo-weekly` 关闭了失败报警，且使用 `main` 的预算；它 11 月 23 日的运行读取了会被拒绝的 `runtime/seo/jobs.json`。
- **改动：**
  - `scripts/check-cron-access.mjs`：只读预检。把每个启用的 `agentTurn` 任务最近的运行按线上（或候选）护栏配置和运行预算重放，并列出两层护栏都可遍历目录中的凭据；有拒绝、超预算或凭据暴露即以退出码 1 结束。
  - rein-host-guard 和 rein-router 在 cron 会话中每次拒绝或预算停止时记录 `rein_cron_blocked {source, agentId, jobId, tool, rule}`，不含参数。
  - `deploy/nori-cron-monitor.py` 从 `nori-slack.service` 日志读取这些行（`blockJournal` 配置），每个任务每 30 分钟最多向 `#nori-alerts` 发一条通知；读取日志失败不影响回执报警。
- **检查：** `node --test tests/check-cron-access.test.mjs`（8 项通过）、`python3 -B tests/nori-cron-monitor.test.py`（11 项通过，新增 5 项）、`node --test tests/host-guard-read.test.mjs tests/host-guard.test.mjs`（通过）、`node scripts/check.mjs`；完整测试在 CI 中运行。
- **线上改动（12 月 6 日，PST）：**
  - 改动前对线上配置做只读预检：AI 新闻日报、周报 FAIL，Bing key 暴露。23:26 检查候选配置：4 个任务全部 OK，只剩下面移走的 AI 新闻网关备份。
  - 23:27:30–32：持更新器锁计划重启（无进行中的运行）。配置 sha `4220f4ae` → `ecf62453`，备份 `/var/lib/nori-updater/config-backups/cron-access-20261207T072730Z`。
    - 两层护栏的 `walkablePaths`：`runtime/seo` 改为 `runtime/seo/reports` 和 `runtime/seo/reviews`；新增 `runtime/ai-news`。
    - `credentials.globExceptPaths`：新增 `runtime/seo/reviews`、`runtime/seo/jobs.json`。
    - `runBudget.sessions`：`nori-seo-weekly`（`832f366e`）与 AI 新闻任务相同，120 次 / 600 万 token / 不限连续 exec/read。
    - `runtime/ai-news/backups/20261116T112307Z/{openclaw.json,discord-catalog-prod.json}` 移到 `/var/lib/nori-updater/config-backups/ai-news-backups-20261116T112307Z`。
  - 重启后：对线上配置预检，4 个任务全部通过（退出码 0）。没有新增错误，没有会话被唤醒或恢复。
  - 23:28 token 检查报警（60 分钟内 445 万 token）。来源不是定时任务：开发频道的一个对话在 23:11–23:17 调用 57 次，因 Gemini 返回 429 结束；此后到重启前没有模型调用。
- **当晚后续（#405 评审与 30 天重放）：**
  - Codex 评审：预检在计算连续 exec/read 时把紧凑派发（`dispatch_action`、`tool_call`）按其目标工具计数，与线上预算一致；并读取原生冷归档（`{kind: 'event', row: {event_json}}`，SQLite 或文件存储）。归档读不出的运行判为失败，不再当作空运行通过。
  - rein-host-guard 查找通配符时忽略 shell 特殊参数（`$?`、`$#`、`$*`、`$@`、`$$`、`$!`、`$-`）。此前在检出目录根运行 `echo "EXIT=$?"` 会被当成通配符遍历，SEO 周报的一次运行因此被拒绝。
  - 重放 30 天后发现 AI 新闻还有读取 `skills/ai-news/sources.json`、用 shell 变量拼路径（`$ED/draft.json`）的命令。23:35:39–41 PST 计划重启：`credentials.globExceptPaths` 中 AI 新闻的三项改为整个 `runtime/ai-news`。配置 sha `ecf62453` → `fb7b9ab6`，备份 `/var/lib/nori-updater/config-backups/cron-access2-20261207T073539Z`。之后默认预检 4 个任务全部通过；唤醒检查正常，token 检查 OK，无新错误。
  - 30 天重放中剩余的拒绝只来自安装当天的运行（AI 新闻周报 11 月 16 日 03:29、SEO 周报 11 月 17 日 13:54，在 `runtime/seo` 运行的内联脚本），不在默认窗口内；如再出现，运行中报警会发出。
- **待完成：**
  - 12 月 7 日首次按时运行：预检 06:45、SEO 周报 07:15、AI 新闻 09:00 和 09:15、检查任务 09:30 和 09:45。
- **合并之后（12 月 6–7 日，PST）：**
  - 23:56:14：更新器部署 `0597540` 并重启网关；两个插件都会记录 `rein_cron_blocked`，没有新增错误。
  - 23:57:25：`deploy/nori-cron-monitor.py` 安装到 `/opt/nori-updater`；`/etc/nori-cron-monitor.json` 增加 `"blockJournal": {"unit": "nori-slack.service", "profile": "slack"}`。备份 `/var/lib/nori-updater/config-backups/cron-monitor-20261207T075725Z`。首次扫描读取日志无错误。
  - 23:57：创建 `nori-cron-access-precheck`（`36b58dc6-8133-4869-bc5d-462930bc4906`，每天 06:45，command，300 秒，继承失败报警）；手动运行成功，4 个 agent 任务全部 OK。
  - 23:58：第一次端到端探针在任何工具调用前就失败。Gemini 自 23:17 PST 起返回 429 `Your project has exceeded its monthly spending cap`，`general` 路由的调用全部失败。负责人约 00:40 PST 把 Google AI Studio 上限提高到 $20。Magpie 账本显示 11 月 30 日以来 Gemini 按标价约 $11.7（12 月约 $7.1），不含思考 token。
  - 00:43:39：停用状态的 `TEST-cron-block-probe` agent 任务读取一次网关配置。rein-host-guard 拒绝，并于 00:43:46 记录 `rein_cron_blocked {"source":"host-guard","rule":"credential",…}`。监控于 00:44:33 向 #nori-alerts 发出“🟠 定时任务被规则拦下｜TEST-cron-block-probe 凭据保护 · 1 次”（`1796633073.343329`，已回读）。探针任务已删除，已删除的探针和已退役的 `skill-collection-review` 任务留在监控里的故障记录已清除。
  - 00:46–00:52：负责人授权补发 `daily-2026-12-06`。用日报任务的一次性副本运行，`collect --now 2026-12-06T09:00:00-08:00`，不影响 09:00 的正常日报。12 月 6 日 16:16 的无发送预演用过这个版次目录，先移到 `editions/rehearsal-nosend-daily-2026-12-06-20261207T0016Z`。共 4 条新闻，每个平台 5 条消息（中文 2、英文 3），无拦截、无预算停止。`news.py verify --now 2026-12-06T09:30:00-08:00` 在 Slack 和 Discord 都回读到 5/5。一次性任务已删除。12 月 7 日 09:15 的周报覆盖 12 月 1–6 日这一周。token 检查 OK，唤醒检查正常。

## 2026-12-06（PST）· AI 新闻投递中断与送达检查（NORI-AI-NEWS）

NORI-AI-NEWS，负责人 Claude Opus 5.5。**PR #402 已合并为 `76b6779`，16:10:34 PST 部署；线上配置于 16:12:34–35 PST 写入；首次按时运行待验收。** 12 月 1 日至 6 日没有任何一期 AI 新闻送达。原生 Cron 把每次运行都记为 `ok`，所以 `#nori-alerts` 没有报警。详见 [AI 新闻](../reference/ai-news.md#december-2026-outage-and-delivery-check)。
- **原因：**
  - `main` 的单轮预算（30 次工具调用 / 1.5M token / exec-read 连续 20 次，11 月 30 日 20:42 起）在 12 月 1、2、3、5、6 日截停了运行。这发生在 #280 把百炼临时切到 Gemini 之后，切换后模型每一步都用 `exec`。
  - #396 的凭据路径模式 `runtime/**/*.json` 拦截了任务自己的配置、快照和账本（12 月 4、5 日）。
  - Discord 启动器仍指向已停用的独立 profile，OpenClaw 2026.11.13 升级后这个 profile 无法运行。
- **改动：**
  - rein-host-guard 新增 `credentials.globExceptPaths`；
  - 新增 `news.py verify`，核对账本并用原生接口回读频道；
  - 示例配置改用新的 Discord 启动器；
  - 更新文档。
- **线上计划：**
  - `main` 预算改为 80 / 4M / 连续 40，两个新闻任务单独覆盖为 120 / 6M / 关闭连续计数；
  - 为任务的 `config.json`、`state`、`editions` 配置 `globExceptPaths`；
  - Discord 改走共享网关启动器；
  - 重装技能包；
  - 新增 command 检查任务 `nori-ai-news-daily-check`（每天 09:30）和 `nori-ai-news-weekly-check`（周一 09:45）。
- **检查：**
  - `python3 tests/ai-news.test.py`：46 项通过，其中 7 项新增；
  - `node --test tests/host-guard-read.test.mjs tests/host-guard.test.mjs`：全部通过；
  - `node scripts/check.mjs` 通过；
  - 完整测试由 CI 运行。
- **线上改动（12 月 6 日，PST）：**
  - 15:19：`runtime/ai-news/config.json` 的 Discord 改走 `runtime/oci-deploy/slack.mjs`，备份在 `runtime/ai-news/backups/delivery-fix-20261206T231935Z/`。
  - 16:12:34–35：在更新器锁内计划内重启。原配置 sha `79d16be4`，写入 `69cad72a`，备份 `/var/lib/nori-updater/config-backups/ainews-fix-20261207T001234Z`。候选配置的差异只有计划内的 6 处。原配置和候选配置都通过原生校验，0 个问题。生效预算：新闻任务 120 / 6M / 不限连续，其他 cron 和频道 80 / 4M / 40，开发频道不变。重启后没有错误日志。重启前后 token 检查均正常。
  - 16:13：按 `76b6779` 重装技能包（`news.py` `720ffc28`，`SKILL.md` `9c2df646`），旧文件和清单在同一备份目录。
  - 16:15：创建 `nori-ai-news-daily-check`（`31832d44-898e-4839-96cd-c4d539624a40`，每天 09:30）和 `nori-ai-news-weekly-check`（`85a47838-3914-4879-94b2-fa47a5a7bf90`，周一 09:45）。两个任务都已启用，按精确时间运行，`delivery.mode: none`，并继承失败告警。
- **线上证据：**
  - 手动 `verify`：11 月 25 日、30 日日报（每个平台分别回读 7 条、12 条）和 11 月 30 日周报（每个平台 9 条）全部通过。周报的第一次检查在重启后约两分钟，Discord 读取失败了一次，之后 6 次均通过；后续 PR 为读取加上重试。
  - 手动运行日报检查，16:15:38 按预期失败（`daily-2026-12-06` 没有账本）。`#nori-alerts` 收到「🔴 定时任务失败 · nori-ai-news-daily-check」。告警里的原因显示为 `command exited with code 1`，具体那一行在运行摘要里。
  - 一个停用的临时预演任务（之后已删除）用去掉 `--send` 的双语提示词运行，16:16:34–16:20:15，模型为 Gemini，按 `main` 的新预算计。共 33 次工具调用（exec/read 连续 29 次），prompt 1.02M token，没有被防护拒绝。3 条新闻的 preview 和 `publish` 预览都通过；没有发送，也没有写账本。
- **待办：**
  - 首次按时运行的日报（12 月 7 日 09:00）、周报（09:15）和两个检查任务（09:30、09:45）；
  - `nori-seo-weekly`（周一 07:15）的提示词写了 `runtime/seo/config.json`，并读取 `runtime/seo/reports/*.json`，这两者都会被 #396 的凭据路径模式拒绝；它的失败告警按设计是关闭的。负责人决定（12 月 6 日）：把这两项加入 `globExceptPaths`。已于 18:21:07–08 PST 通过计划内重启写入（配置 sha `69cad72a` → `4220f4ae`，备份 `/var/lib/nori-updater/config-backups/seo-exception-20261207T022107Z`）；在此之下的首次运行是 12 月 7 日 07:15；
  - 同一次写入补上了 #396 留下的一个漏洞：`runtime/seo/bing-api-key.txt` 不匹配任何凭据路径模式或文件名，任何会话都能读取。现已加入凭据 `paths`。SEO 采集器在脚本内部读取它，不受影响。护栏探测确认：SEO 配置、报告和采集命令都放行，`google-service-account.json`、Bing key 和 `installation.json` 都被拒绝；
  - #403（`59faf83`）约 18:18 PST 部署；18:21 按它重装技能包（备份 `runtime/ai-news/backups/delivery-fix-retry-20261207T022117Z`）。token 检查正常；18:21 重启后没有错误日志。网关日志中 16:13 PST 的 CLI 超时（`OpenClaw took too long to respond`）与首次重启后那一次 Discord 读取失败对应；
  - #281 切回百炼。

## 2026-12-02（PST）· 移除 rein-router 已弃用字段（#354）

#354（接续 #264），负责人 Claude Opus 5.5。**PR #398 于 11:53 PST 合并（`f3e9d38`），11:55:16 PST 部署。** 线上配置先于 11:30 PST 在更新器锁内迁移，并留有带日期的备份（sha `b4f40ba4`）；部署没有改动配置。
- **移除：** #264 已迁到 `rein-slack-participation` 和 `rein-slack-scheduling` 的 Slack 参与对话与 Slack 调度字段。`rein-router` 不再接受这些字段；仍带有这些字段的主机会被 Router Console 拒绝（`router_split_unmigrated`）。
- **部署后检查（11:55–11:59 PST）：** router 配置中没有任何已迁移字段；重启后没有 `rein_router_deprecated_config`、配置无效或未迁移的日志；router、participation、scheduling 三个插件在真实加载器和线上配置下加载，无加载或注册失败，hook 数为 9/4/3；`nori-router` 运行无错误；token 检查 OK，wake 检查正常。
- **回滚：** 只回滚 #398 不需要改配置。回滚到 router 拆分之前需要使用 11:30 写入时的配置备份。

## 2026-12-01（PST）· 停止截断后的卡住轮次恢复（#330 后续，接续 #368）

#330 后续，负责人 Claude Opus 5.5。**PR #374，2026-12-02 11:19 PST 合并（`53dccb4`），11:24 PST 部署。** 恢复了对 `d9f2f94` 的最终评审从 #368 拆出的卡住轮次恢复处理，并包含该评审的修复。可否决恢复的钩子的上游请求为 [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257)。
- **恢复的内容：**
  - 卡住的已取消轮次的专门 `stalled-turn-recovery` 运行会被取消。其来源须为：会话中最近启动的运行、已被取消、未送出提示、尚未使用、与恢复者是同一发送者，且在结束后 60 分钟内；没有发送者的恢复按失败即关闭处理；
  - 交接的反向指示；
  - 恢复的回复强制改写；
  - 相应测试。
- **B-1，已修复：** 先匹配来源；只有在来源结束之后才派发的同一发送者记录才会豁免该恢复，被转入来源本身的记录不会。来源结束时间未知时，恢复被取消。测试覆盖 notice 与 silent 两种模式。
- **已写入文档：**
  - 顺序竞态在默认队列模式下不会出现，因为新消息会排在队首恢复之后；在 `interrupt` 模式或重置时，任何运行都可能先启动，见下方评审修复。

2026-12-02 已变基到 `main` `b7eca87`（#383–#386、#391–#393）。自 `8f1caca` 以来的 rein-acp 改动不影响停止截断的顺序：在 `before_tool_call`、`before_prompt_build` 和 `reply_payload_sending` 中，停止截断都排在新的 cron 回执回复、自查工具与调度器只读放行之前。因此被取消（或恢复被取消）的轮次既不能使用 `rein_self_status`、调度器 list/status 或 `cron_diagnosis`，其提示前也不会被加上 cron 回执。这些改动都没有新增人工形态、合并或 `stalled-turn-recovery` 的轮次类型。C1 新增了带卡住已取消来源的变体，A2 新增了反事实断言，二者都确实经过 B-1 规则，而不是因为没有来源才通过。

验证：2026-12-02 02:20–02:23 PST，OpenClaw v2026.11.13，pin `4325eea`。`pnpm check` 通过；`pnpm test`：2270 个测试，2238 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs`：34 个测试。

对 `170543a` 的独立评审（一个阻塞问题；协调者已变基到 `497a426`，即 #387，它不涉及停止截断）。修复在同一个提交中：
- **阻塞问题，已修复。** 已取消轮次若在裁决之后、`before_agent_run` 之前卡住，其恢复会带着工具运行，因为 `lastStarted` 只在 `runStarted` 中设置。现在取消裁决也会把该轮次记为会话中最近启动的运行（同一会话的轮次是串行的）。评审中的探针已写成测试，覆盖两种模式。
- **1，已修复。** 在 11.13 上，只有直接轮次自身的分发会触发恢复（`agent-runner-run.ts`，`owner === replyOperation`；入队路径和 worker 丢失路径都不会）。文档和模块头注释现在把"提示词构建前卡住"限定为直接轮次，并删除了不可能发生的排队"误取消"。
- **2，已修复。** 限制现在写明：在 `interrupt` 模式或重置后，卡住与恢复之间启动的*任何*运行都会改变 `lastStarted`。另加了更稳的信号：若恢复历史中、该恢复发送者最新一条消息的 Slack ID 属于一个未送出提示的已取消运行，就以该运行为来源。这里用的是该发送者的最新消息，而不是全体最新消息，因为其他成员的消息可能排在它之后。有测试。
- **3，已修复。** 变异测试：
  - 把 `lastStarted` 换成"最近一个已取消运行"、去掉 `handoff.recovered`、去掉最新消息来源、去掉挂起恢复的复用、去掉裁决时设置 `lastStarted`，现在各自都会让某个测试失败。
  - 单独去掉 `endedAt !== undefined` 防护属于等价变异，因为 `item.at > undefined` 本来就是 false；改写为"回退到裁决时间"则会让 B-1"未观察到结束"测试失败。
- **4，已修复。** 反向指示补充："If this newest message asks for it again, handle it as a new request."
- **5，已修复。** `lastStarted` 和 `neutralise` 与其他按会话的状态一起清理。
- **6，已修复。** 被取消的恢复会保持挂起，因此在启动前以新 runId 重新采纳时同样会被取消。有测试。

修复后的验证：2026-12-02 02:36–02:38 PST，OpenClaw v2026.11.13，pin `4325eea`。`pnpm check` 通过；`pnpm test`：2297 个测试，2265 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs`：39 个测试。

方案 Y（对 `0eb7edc` 的复审发现两个误取消阻塞问题；协调者决定匹配逻辑到此为止）。一个只删代码、更新文档和测试的提交：
- **删除：**
  - "同一发送者最新消息的 Slack ID"信号及其辅助函数；
  - 通过 `pendingCancel` 复用已取消恢复的逻辑。恢复路径回到 `687cbff` 的形态；
  - 交错测试和恢复复用测试。
- **保留：**
  - 取消裁决时设置 `lastStarted`，及其阻塞问题测试；
  - "只有直接轮次会触发恢复"的文档修正，以及 silent 模式下关于重发的句子；
  - 对 `lastStarted` 和 `neutralise` 的清理；
  - "最近启动运行"与交接的防护测试；
  - B-1、C1、A2，均不变。

  每个保留的防护在被变异时仍会让测试失败。
- **已知限制：**
  1. **双重故障误取消，失败即关闭，至多一次。** 已取消轮次 X 在裁决之后、`before_agent_run` 之前被中止（11.13 在此处不发出 `agent_end`）。若同一发送者停止后发出的直接消息随后在 60 分钟内、提示词构建之前卡住，其恢复会被错误取消一次。notice 模式下发送者会收到提示，可以重发；silent 模式下不发送任何内容。这需要连续两次失败。
  2. **交错。** 若在卡住的已取消轮次与其恢复之间有任何运行启动，恢复将匹配不上，并带着工具运行（放行）。在默认队列模式下这是安全的，因为恢复排在队首；只有 `interrupt` 模式或重置才会让轮次插到前面。

验证：2026-12-02 02:51–02:53 PST，OpenClaw v2026.11.13，pin `4325eea`。`pnpm check` 通过；`pnpm test`：2295 个测试，2263 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs`：37 个测试。

## 2026 年 12 月 1 日（PST）· 三端回复排版

SA2，负责人 Codex。Slack、Discord 和飞书沿用各自的原生发送器。格式插件按 CommonMark/GFM 语法节点的原文位置修复段落与样式，代码示例内保留字面转义。托管任务报告使用 Slack 原生 Markdown 字段。合成测试覆盖配置优先级、消息正文、飞书卡片生成和报告回执。锁定版本的插件检查确认加载并注册了一个消息钩子。已有配置可单独生成迁移候选。待授权上线并在桌面和移动客户端验收。[配置与回退](../reference/reply-presentation.md)

## 2026-12-01（PST）· 社区活动介绍

R01 / UC09，负责人 Codex。按组织方说明更新中英文社区路线图、社媒计划、新人指引、社区助手模板和共享运营技能。新版验收先问平时有哪些活动，再问最近哪场可以参加。仓库结构检查和 40 项相关测试通过。线上工作区更新和真实对话复测待进行。[验收记录](acceptance-evidence.md#community-event-formats)

## 2026-12-01（PST）· 开发频道里的 Super Agent 自查（#380）

#380（关联 #265），负责人 Claude Opus 5.5。**PR 已开，尚未部署。**
- **背景。** 2026-12-01 19:49 PST，owner 在开发频道请 Nori 查昨天的 token 消耗，不要重新生成。Nori 在那里不能用宿主工具，只能派 `nori-development` 沙箱。沙箱读不到收据目录，在宿主上到处搜索，20:00:43 触发 4M 单轮预算停止。
- **owner 决定。** 采用 (a)：给频道 agent 一个只读自查工具，并在开发会话策略里放行 `tool_search` 和 `skills_search`。不做沙箱挂载 (b)，也不放开 main 的 read/ls (c-lite)。
- **改动。** rein-acp 新增 `rein_self_status`，有三个动作：
  - `usage_summary`：网关用量按日汇总；
  - `receipt_status`：已记录的收据状态，任务失败原因只给 owner，绝不重新生成；
  - `self_overview`：workspace 条目、skills、运维任务。

  它只读配置好的固定来源，不接受路径参数，输出有上限，只在开发频道会话和 `agent:main:main` 里出现。详见[自查](../reference/slack-development.md#self-status-380)。
- **owner 原则。** 开发频道的权限争议默认放行，只拦凭证和破坏性操作。目标是让 Nori 能自我迭代 harness。
- **策略。** 开发会话策略放行：
  - `rein_self_status`、`tool_search` 和 `skills_search`；
  - `skills_read`，但附带文件路径里只要有以点开头的段或任何像凭证的段就拒绝；
  - 原生 `automations`/`cron` 的 `list` 和 `status`，只接受原生参数。返回的是 OpenClaw 精简形式的整个网关任务列表：不含 payload、命令、环境变量和投递目标，但会包含每个任务最近一次的结果摘要、错误文字和 owner 会话键。

  会返回完整 payload 的原生 `get`/`runs` 仍按线程规则。`exec`、`read` 等宿主工具仍交给沙箱。
- **runbook。** `oci-operations.md` 新增运维临时文件规则（`umask 077`、`mktemp -d`、及时清理）和只读的 `/tmp` 暴露检查。
- **测试。** `tests/self-status.test.mjs` 覆盖：
  - 配置校验；
  - 可用范围，包括相似的频道 ID 和子 agent；
  - 洛杉矶日界和"昨天"的默认值；
  - 账本脱敏；
  - 收据状态、图片路径限制（含 symlink）、失败原因只给 owner；
  - #380 的场景（11-30 没有收据）；
  - 凭证类文件名过滤；
  - 输出上限；
  - `listCronJobs` 的范围限定且不带 payload；
  - 开发会话策略，包括按 catalog id 调用。
- **评审。** Opus 5.5 High 独立评审没有阻塞项。合并前已修复：
  - 按 catalog id `openclaw:rein-acp:rein_self_status` 调用；
  - 每行新建日期格式器的开销，并改为有上限的尾部读取，不再一超限就拒绝；
  - 统计口径与收据的网关行一致；
  - 失败原因要求宿主的 owner 标记；
  - 必须断言调用仍有效；
  - 有上限且不跟随符号链接的读取；
  - 读不到目录时报告不可用，不再说没有收据；
  - cron 列表的 `sessionTarget` 与诊断一致；
  - 更多凭证类文件名；
  - 没有 task loop 时拒绝 `selfStatus`。
- **部署（待做）。** 需要写入 `plugins.entries.rein-acp.config.selfStatus`，并把 `rein_self_status` 加进 `agents.entries.main.tools.alsoAllow`，和 F3 的 `userTimezone` 改动合在一次计划内重启里。

## 2026-12-01（PST）· 续跑报告里的转义换行（#380 F2）

#380（关联 #265），负责人 Claude Opus 5.5。**PR #384 已开，尚未部署。** 2026-12-01 20:01:24 PST，开发频道的报告其实已经送达，但所有换行都显示成字面的 `\n`，因为模型在 `finalReply` 里把换行转义了两次。现在 rein-acp 在保存和发送报告之前把它们还原成真换行，前提是文本里本来没有任何真换行，并且转义换行呈现出 markdown 结构。路径、LaTeX、JSON 字符串、正则和行内代码都保持原样；和全文一起被转义的代码块会被还原。测试：`tests/task-continuation.test.mjs` 用事故原文走一遍 Slack 报告路径，并覆盖上述情况。Opus 5.5 High 独立评审没有阻塞项，指出的几点（被转义的代码块、结构判断、转义的反斜杠、trim 顺序）已在合并前修复。

## 2026-12-01（PST）· OpenClaw 2026.11.13 上的被拒输入、停止截断与投递目标（#330）

#330（关联 #296），负责人 Claude Opus 5.5。**PR #368 已于 20:11:46 PST 合并（`8f1caca`），20:15:00 PST 部署。真实环境验收于 20:17–20:20 PST 通过；停止截断在线上无法构造，以合成测试覆盖，见[验收证据](acceptance-evidence.md#refused-input-stop-cutoff-and-delivery-target-330--december-1-2026)。卡住轮次的恢复处理已移至草稿 PR #374。**

调查结论（基于 `v2026.11.13` 源码及网关探针；探针在验证脚手架中运行于 10:09–10:12 PST，之后已移除）：
- 人工消息在回复准入时（`reply-input-admission.ts`）存储，早于 `before_agent_run`，因此被拒消息此前会留在历史中。
- 在 `reply_dispatch` 认领会在准入前结束分发，只存储回复。
- `before_prompt_build` 修改、转录改写和待处理输入撤回都不可行：前者只改单次分发的副本，后两者是宿主内部接口。
- 排队的后续消息仅在其自身轮次被采纳时才存储（`queue/lifecycle.ts`）。
- `before_agent_run` 的历史不含当前轮次；已存储的轮次在 `__openclaw.transport.messageId` 中带有 Slack 消息 ID。
- 嵌入式运行器的 `before_prompt_build` 只有 `prompt` 和 `messages`，看不到当前轮次的消息 ID。第二轮评审的探针发现：直接轮次在 `before_message_write` 中可见其消息 ID；排队的后续消息则以宿主的源轮次哈希写入。

改动：
- **条目 1：存储前拒绝。**
  - `plugins/rein-acp/dispatch-guard.mjs` 在 `reply_dispatch`（优先级 -999）拒绝非成员，覆盖任务循环和 Director。它在 Slack 参与判断（200）和路由回退（199）之后、确认观察器（-1000）和转入请求观察器（-1001）之前运行。
  - `before_agent_run` 仍作兜底。
  - 每个控制器提示词及工具调用时的成员拒绝都带有规则："A refused request must not be retried or investigated; after an authorization refusal, end the turn."
- **Q1：成员缓存。** 分发拒绝对已确认的成员资格复用 30 秒，键为（账号、频道、用户）。拒绝、错误和超时从不缓存；兜底和工具调用时的检查仍不缓存。
  - 撤销后 30 秒内最多一条消息进历史，这一轮不会运行。
  - 评审后进一步收紧：缓存项只用一次，只有兜底准入该发送者的轮次时才重新生效；会话有活动运行时完全绕过缓存。
  - 已告知负责人；`dispatchMembershipCache: false` 可关闭缓存。
- **条目 2：停止截断。** `plugins/rein-acp/stop-cutoff.mjs`（仅任务循环）取消已准入参与者发出停止词之前排队的人工轮次。
  - Q5：rein-acp 在 `before_dispatch` 优先级 1001 用 `isAbortRequestText` 自行识别停止，与 rein-run-stop 不共享状态。
  - 选项 `stopCutoff.scope` 与 `stopCutoff.cancelledTurn` 在 `runtime.mjs` 和插件 schema 中校验；未知值一律拒绝，不保留 `sender` 别名。
  - 负责人决定（Q2、Q3）：`scope` 默认 `requester`，只取消停止者本人排队的轮次；另一取值为 `session`。
  - `cancelledTurn` 默认 `notice`，回复一行「已被 stop 取消，如仍需要请重发」；另一取值为 `silent`。
  - 这与按会话整体清空的原生快速中止不同：其他成员排队的轮次照常运行，可用工具。
- **条目 3：投递目标。** `rein_task` 校验调用的 `deliveryContext` 是否为已准入的任务频道。
- **Director。** 不做投递目标校验（Q4：11.13 的 `before_tool_call` 没有 `deliveryContext`），在 [openclaw/openclaw#210147](https://github.com/openclaw/openclaw/issues/210147) 为该上下文加入投递路由之前，仍依赖会话键加准入。

验证（OpenClaw v2026.11.13，pin `4325eea`，Node 24.16.0）：
- 条目 1 和 3（10:02–10:07 PST）：
  - `pnpm check` 通过；
  - `pnpm test`：2196 个测试，2164 通过，0 失败，32 跳过；
  - `pnpm verify:slack-task-loop` 通过。在加入 Q1 缓存之前，它断言之后的模型请求都不含非成员或已撤销成员的文字；非成员没有获得运行。
- 加入 Q1 和条目 2 后（10:22–10:24 PST）：
  - `pnpm check` 通过；
  - `pnpm test`：2209 个测试，2177 通过，0 失败，32 跳过；
  - `pnpm verify:director-acp` 通过；
  - `pnpm verify:slack-task-loop` 通过。它断言非成员的文字从不进入之后的模型请求，被撤销成员的修改和停止文字也不会；只有缓存窗口内的第一条被撤销消息可能被存储，被撤销成员没有获得运行。
- 新增测试：
  - `tests/dispatch-guard.test.mjs`：10 个测试，含缓存、在缓存窗口内被撤销的成员仍在 `before_agent_run` 被拒，以及该拒绝后清除缓存项。
  - `tests/stop-cutoff.test.mjs`：10 个测试，覆盖每个选项的两个取值、非法值被拒（含 `sender`），负责人要求的三种情形——(a) B 照常运行并可用工具，(b) A 本人排队的轮次收到确切提示，(c) `session` 下两者都被取消——以及转入与合并轮次、停止者成员资格、空闲到期和接线。
  - 原生组合测试（`tests/fixtures/router-split-composition-native.ts` 第 6–7 节）用真实钩子运行器，组合参与判断、路由回退、rein-run-stop、守卫和各观察器。
- 尚无网关场景发送真实停止并带排队后续消息；该竞态依赖时序。

评审修复（针对 `daf47a2` 的独立评审，10:30–10:50 PST）：
1. **已修复：裁决提前到提示词构建之前。** 11.13 中 `before_prompt_build` 先于 `before_agent_run` 运行（嵌入式 `attempt-prompt-phase.ts` 与 CLI 运行器均如此）。
   - 停止截断的裁决改在 `before_prompt_build` 中按 runId 只做一次，`before_agent_run` 作兜底。
   - 回复的强制改写不依赖 runId：有 runId 时按 runId；否则按被取消消息的 ID（入站 `messageId`）；在 `routeReply` 上则按会话中被取消的轮次及其请求人。
   - 测试按宿主顺序调用钩子。
2. **已修复：截断按会话、按每次停止分别保存。** 截断只在其停止者未通过成员校验，或其自身消息未被认领时才删除。新增测试覆盖：成员停止后，又有非成员停止词和未被认领的停止词。
3. **已修复：缓存不会把消息带进正在运行的轮次。** 会话有活动操作时绕过缓存；缓存项只用一次，只由兜底准入的轮次重新生效，被兜底拒绝的轮次会清除它。撤销后 30 秒内最多一条消息进历史，这一轮不会运行。
4. **已修复：过期记录不会被误匹配。**
   - 每个控制器轮次开始时，消耗历史中已出现的记录。
   - 候选限定在被停止运行的忙碌期内：从空闲 30 秒算起，并为触发消息的延迟留出余量。
5. **已修复：验证脚本断言。** 之后每个包含被撤销成员已存储消息的请求，必须同时包含其拒绝提示。验证脚本中被撤销的消息到达时研究运行仍在进行，因此缓存被绕过，没有消息被存储（0 个请求）；只存储一条消息的情形由 `tests/dispatch-guard.test.mjs` 覆盖。
6. **已修复：Director 的排队上下文。** `forget` 与 `confirm` 现在在守卫内部规范化排队后续消息的上下文，适用于任务循环和 Director。测试对两者都传入 11.13 原始排队形态。
7. **已答复：房间历史。** 仓库文件既未设置 `channels.slack.historyLimit`，也未设置 `contextVisibility`。生产配置不在仓库中，因此沿用 11.13 默认值，含 50 条群组历史。已记录为未过滤的路径。
8. **已写入文档：**
   - continuation 通过控制器 agent 覆盖；
   - Director 没有停止截断；
   - （第二轮评审更正：`resolveActiveEmbeddedRunSessionId` 会报告任何会话控制器操作，因此 CLI 控制器同样会记录截断。）
9. **已修复：** 停止识别的 `reply_dispatch` 观察器增加 `eligibleDispatchKinds: ['agent']`。

另修复：`tests/restart-resume-gates.test.mjs` 中一个脆弱的源码形态测试，它在第一个 `});` 之后的固定窗口内查找。

修复后的验证（已变基到 `main` `10ba52f`（#364、#365），10:51–10:53 PST）：
- `pnpm check` 通过。
- `pnpm test`：2219 个测试，2187 通过，0 失败，32 跳过。
- `pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。
- `tests/stop-cutoff.test.mjs` 现有 14 个测试，`tests/dispatch-guard.test.mjs` 现有 11 个。

第二轮评审（`98e7a00` 已批准；非阻塞修复，11:00–11:16 PST）。网关探针（验证脚手架，11:09 PST，之后已移除）显示两点：直接轮次的 Slack ID 在其提示词构建前于 `before_message_write` 中可见；排队的后续消息以宿主的 `channel-user:v1:` 源轮次 ID 写入。该 ID 是确定性的，但其输入属于宿主内部实现，因此 rein-acp 不依赖其格式（公共 SDK 规则）。
- **N1，已修复。** `routeReply` 兜底匹配要求有发送者，并在被取消的运行结束 30 秒后失效。测试覆盖私有命令路由、重置回复和宽限期。
- **N2，已修复。** 未知 runId 回退到按消息 ID 匹配；判定为不取消的运行从不受影响。宿主提供时，裁决使用 `before_message_write` 给出的实际 Slack ID，改写也以该记录为键。两者都有测试。
- **N3，已修复。** 同一发送者的合并提示词（`[Queued messages while agent was busy]`）取走该发送者的全部记录，因此其重发照常运行。有测试。
- **N4，已修复。**
  - 截断只在其覆盖的记录全部消耗后才结束，另有 6 小时内存上限；30 秒空闲与 30 分钟到期已移除。
  - 每个人工轮次即使没有截断也消耗自己的记录，因为排队轮次在历史中的条目是哈希。
  - 重启与上限记为放行（fail-open）限制。
  - 测试覆盖 31 分钟的排队消化加 1 分钟空闲间隔，以及上限。
- **N5，已修复。** 任务循环的 `before_prompt_build` 沿用宿主默认的 15 秒超时，源码测试会检查。
- **N6，文档与配置。**
  - 11.13 默认值（`historyLimit` 50、`contextVisibility: "all"`）会把非成员文字带回下一个成员轮次。
  - `channels.slack.historyLimit: 0` 可关闭该路径，但只能在账号层级设置；没有 users 列表时，allowlist 形式的 `contextVisibility` 放行所有人。
  - `config/slack-task-loop.example.json` 已设为 `historyLimit: 0`。
  - 生产环境：见下方负责人决定。生产保留 11.13 默认值（[#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371)）。
- **N7，已在文档中修正。** `resolveActiveEmbeddedRunSessionId` 是 `resolveActiveSessionRunId` 的别名，会报告任何会话控制器操作，包括准备中的操作。已删除"CLI 不记录截断"的说法。
- **N8，已写入文档。** 剩余的缓存竞态：没有活动操作时命中缓存，随后另一发送者的运行先被准入，该消息被转入其中。补救办法为 `dispatchMembershipCache: false`。
- **验证脚本。** 现断言被撤销成员的消息出现在 0 个之后的请求中，因为运行处于活动状态、缓存被绕过。可选的空闲会话网关场景未添加，因为在该脚手架上成本不低。
- **文档准确性。** 提示词钩子被跳过时，模型可能看到原始提示词，但每个工具在调用时仍会被拦截。

验证：11:14–11:16 PST。`pnpm check` 通过；`pnpm test`：2224 个测试，2192 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs` 现有 19 个测试。变基到 `main` `d4adb38`（#370，仅文档）后，四项验证于 11:17–11:18 PST 重跑，结果相同。

第三轮评审（`3210fd9` 已批准；非阻塞修复，11:24–11:34 PST）：
1. **已修复：下限在裁决前推进。** 忙碌期下限现在在裁决时（轮次开始之前）推进，而不只在 `runStarted` 中推进。
   - 忙碌期改为空闲 5 分钟后结束（原为 30 秒）。这样迟迟才到提示词构建的排队轮次仍被取消（满足 N4），而被丢弃的记录不再取消很久之后的直接轮次（满足 F1）。
   - 测试覆盖：`.030` 被丢弃，随后停止，空闲 10 分钟，之后直接发来的 `.060` 照常运行。
2. **已修复（纵深防御）：以新 runId 重跑。** 尚未启动的取消裁决会按（会话、发送者）挂起 5 分钟；以新 runId 重跑时复用该裁决，而不是消耗停止之后的记录；`before_agent_run` 的拒绝会将其结清。有测试。
   - 第四轮评审确认：11.13 不会在提示词构建之后以新 runId 重新采纳。所有执行前重试路径都更早触发（`followup-turn-execution.ts`、`queue/drain.ts:323-356`）；`followup-runner.ts:293` 设置 `executionEntered` 之后，失败即为最终结果（`:478-486`）。
3. **已修复：被丢弃的记录。** 低于当前下限的记录不再让截断保持存活。已在第 1 项的测试中覆盖。
4. **已写入文档：每会话上限。** 每个会话 64 条记录、16 个截断的上限，现列为放行（fail-open）限制。
5. **已修复：兜底上限。** 即使缺少 `agent_end`，`routeReply` 兜底匹配也最多持续 10 分钟。有测试。
6. **已修复：验证脚本与措辞。** `verify-slack-task-loop` 断言直接轮次的 `before_message_write` 带有其 Slack ID 和会话键。文档改为说明排队轮次的哈希是确定性的，但属于宿主内部实现。
7. **已修复：** 一处过时的"active embedded run"注释。

验证：11:33–11:34 PST。`pnpm check` 通过；`pnpm test`：2227 个测试，2195 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop`（含新增的写入形态断言）与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs` 现有 22 个测试。

第四轮评审（`40298f6` 已批准；非阻塞修复，11:50–11:52 PST）：
1. **已修复：忙碌期改为空闲 30 分钟后结束（原为 5 分钟）。** 11.13 的预检压缩在排队轮次构建提示词之前运行，最长可达 30 分钟（`compaction-safety-timeout.ts`）。只有没有确切 Slack ID 的轮次受影响，代价最多是多一条取消提示。测试覆盖：25 分钟的压缩仍会被取消；超过 30 分钟则照常运行（放行限制）。
2. **已修复：卡住轮次的恢复。**
   - 对未送出任何内容的已取消轮次，其专门恢复运行（`internal_system`，`sourceTool: "stalled-turn-recovery"`）同样被取消：不给工具，沿用已取消轮次的回复方式。
   - 宿主若把恢复指引改交给下一个排队请求，该请求保留工具，并在提示词构建时附加反向指示。没有公共钩子能删除该指引，因此记为提示词层面的放行限制。
   - 两条路径都有测试，并覆盖不受影响的情形：未被取消的轮次的恢复、已送出提示的已取消轮次，以及其他发送者。
3. **已修复：合并轮次与挂起裁决。** 合并轮次只复用合并（无发送者）的挂起裁决，绝不复用其他发送者的。同一发送者的合并提示词复用裁决时，也会消耗其合并进来的记录。有测试，含 `scope: "session"` 下同一发送者的情形。
4. **文档。** 重新采纳改为纵深防御的表述，并附上述依据；新增卡住轮次恢复的说明。
5. **文档。** 空闲后第一个轮次准备过慢的情形（`BUSY_START_SLACK_MS`）列为放行限制。
6. **已修复：验证脚本的顺序。** 验证脚本还断言：直接轮次的写入发生在该运行构建提示词之前，方法是与脚手架中该会话的第一条 `before_prompt_build` 记录比较。

验证：变基前 11:50–11:52 PST。`pnpm check` 通过；`pnpm test`：2230 个测试，2198 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop`（含顺序断言）与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs` 现有 25 个测试。变基到 `main` `3078449`（#372）后，四项验证于 11:53–11:54 PST 重跑，结果相同。

第五轮评审（`1e7b008`，要求修改；修复在单独提交中，14:18 PST 完成）：
- **B1，已修复：恢复只匹配它自己卡住的已取消轮次。** 卡住轮次的恢复只匹配同时满足以下条件的已取消轮次：
  - 是会话中最近启动的运行（恢复排在队首）；
  - 未送出提示，也尚未被使用；
  - 发送者与恢复一致（11.13 保留源运行的发送者）。

  该来源只用一次：由其恢复运行使用，或由一次反向指示的交接使用。测试覆盖 notice 与 silent 两种模式：Alice 卡住的已取消轮次，其恢复被取消一次；Bob 之后未被取消的卡住轮次照常恢复。另有测试：正常结束的 silent 已取消轮次，不会成为 Alice 之后真实卡住轮次的来源。
- **N1，已修复。** 只有实际返回的提示才算已送出；被 rein-acp 取消的载荷不算。有测试。
- **N2，已修复。** 恢复时间窗口（60 分钟）从已取消轮次结束时算起。测试覆盖 40 分钟的卡住中止加 15 分钟压缩。
- **N3，已修复。** 删除指引文字的检测，因为 11.13 把指引放进入站上下文，钩子看不到。反向指示现在只给卡住的已取消轮次之后、该发送者的第一个轮次，且只给一次。文档已更正。这一交接仍是提示词层面的放行限制；可否决卡住轮次恢复的插件钩子的上游请求为 [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257)。
- **N4，已修复。** 被取消的恢复运行的 `routeReply` 同样强制改写。有测试。
- **N5，对直接轮次已修复。**
  - 直接的已取消轮次若在用户轮次写入与提示词构建之间卡住，会在恢复时被取消：其 Slack ID 首次出现在历史中，且被已验证、在范围内的截断覆盖。有测试。
  - 排队的情形记为放行限制，因为其历史条目是宿主的哈希。
  - 重启限制现明确说明：11.13 的重启恢复会带着工具重跑进行中的已取消轮次。

验证：14:16–14:18 PST。`pnpm check` 通过；`pnpm test`：2235 个测试，2203 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs` 现有 30 个测试。

第六轮评审（`cdc24f6`，恢复运行存在阻塞问题；协调者选择简化；修复在单独提交中，17:19 PST 完成）：
1. **已修复：删除提示词构建前卡住的历史路径。** 该路径只要有被覆盖的同一发送者记录首次出现在历史中就取消恢复，却未检查该记录是否就是卡住轮次自己的消息。C1 中，Alice 停止前被转入的 `.030` 导致她停止后的 `.050` 的恢复被取消。已取消轮次在用户轮次写入与提示词构建之间卡住（直接或排队）现列为放行限制；只影响停止者本人的请求。
2. **已修复：为 `lastStarted` 匹配加防护。** 若恢复者本人的某条记录首次出现在历史中，就不取消该恢复。源轮次自己的记录已在其裁决时被消耗，新出现的记录意味着之后又有写入。这修复了 A2：Alice 的已取消轮次 X 结束时没有送出提示，随后她停止后的 `.070` 在提示词构建前卡住，而 `lastStarted` 仍是 X。
3. **测试：** C1 与 A2 在 notice 和 silent 两种模式下，断言正当请求不会被取消。
4. 非阻塞项：
   - **N-a，已修复：** 没有发送者的恢复，对卡住的已取消轮次按失败即关闭处理。有测试。
   - **N-b，已写入文档：** silent 模式下，反向指示会跟在该发送者每个 silent 已取消轮次之后（文档写为"在未送出提示的已取消轮次之后"）；没有卡住时无害。
   - **N-c，已修复：** 交接不再等待 `agent_end`，因为轮次是串行的。有测试。

验证：变基前 17:17–17:19 PST。`pnpm check` 通过；`pnpm test`：2238 个测试，2206 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs` 现有 33 个测试。变基到 `main` `4b54df8`（#373）后，17:20–17:22 PST：`pnpm check` 通过；`pnpm test`：2239 个测试，2207 通过，0 失败，32 跳过；两个验证脚本通过。

**拆分（对 `d9f2f94` 的最终评审，方案 b）。** 最终评审又发现一个恢复运行的阻塞问题（B-1）：Alice 本人的消息被转入她已取消的轮次 X，X 卡住后，"新存储的同一发送者记录"这一防护让 X 的恢复带着工具运行。按协调者的规则，恢复运行的处理从 #368 中移出。
- **在一个新提交中从 #368 删除：**
  - 取消 `stalled-turn-recovery` 运行：来源匹配、单次使用标记、60 分钟窗口、新存储记录防护，以及无发送者时的失败即关闭；
  - 交接的反向指示，以及仅针对恢复的回复强制改写；
  - 相应测试。
- **其余全部保留：**
  - 分发拒绝，以及带活动运行绕过和 `dispatchMembershipCache` 开关的 30 秒缓存；
  - 按停止者区分的截断、提示词构建时的裁决、重新采纳时的挂起裁决、30 分钟空闲界限，以及合并轮次规则；
  - `delivered` 字段（只由实际返回的提示设置，N1）为 #374 保留；#368 中没有读取它的代码，也没有针对它的测试；
  - `rein_task` 的 `deliveryContext` 校验、#371 相关文档，以及 F6 验证脚本断言。
- **新的放行限制：** 已取消轮次若在产出任何内容前卡住，OpenClaw 11.13 的卡住轮次恢复（专门的恢复运行，或把指引交给同一发送者的下一个排队请求）可能带着工具继续已取消的请求。此问题在后续 PR 中处理；上游请求为 [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257)。在 `scope: "requester"` 下只影响停止者本人的请求。

验证：17:32–17:34 PST。`pnpm check` 通过；`pnpm test`：2230 个测试，2198 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `pnpm verify:director-acp` 通过。`tests/stop-cutoff.test.mjs` 现有 24 个测试，9 个恢复相关测试已移至 #374。

**负责人对 [#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371) 的决定（2026-12-01 PST）：保持现有配置。** 生产环境保留 11.13 默认值（`channels.slack.historyLimit` 50、`contextVisibility: "all"`），作为已接受的已知风险。
- 被拒消息的原文，以及频道或线程中的任何非成员文字，仍可能通过原生房间历史进入之后的提示词，且不带拒绝提示。
- #368 只关闭转录这一路径。
- 上游请求（方案 D）为 [openclaw/openclaw#210182](https://github.com/openclaw/openclaw/issues/210182)。
- `config/slack-task-loop.example.json` 保留 `historyLimit: 0` 作为推荐的更严格设置；生产环境有意保留默认值。
- 本次仅改文档；代码、测试和验证脚本均未改动。

待办：
- 按现有配置进行真实环境验收：被拒消息不进入转录，`@Nori stop` 后排队的修改被取消，并记录已接受的房间历史风险（[#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371)、[openclaw/openclaw#210182](https://github.com/openclaw/openclaw/issues/210182)）；
- Director 的上游请求 [openclaw/openclaw#210147](https://github.com/openclaw/openclaw/issues/210147)（Q4）。

## 2026-12-01（PST）· 开发频道单独的单轮预算（#376）

#376（关联 #265），负责人 Claude Opus 5.5。**已合并、已部署、已上线；剩一项验收待核对。** PR #377 于 19:26:22 PST 合并为 `6f555f3`，19:31:46 PST 部署完成。会话覆盖于 19:35:14–19:35:15 PST 通过计划内重启写入。详见[验收证据](acceptance-evidence.md#development-channel-per-run-budget-376--december-1-2026)。 owner 决定：开发频道 `C0CD97XD6CA` 使用单独的单轮预算，`main` 的全局预算（30 次工具调用 / 1.5M prompt token / exec-read 连续 20 次）不调高。合并前 owner 修改了数值：该频道只保留 token 上限，所有按次数计的限制都关闭。
- **改动：** rein-router 的 `runBudget.sessions` 新增按会话键前缀的覆盖项。匹配规则与 host-guard 的 `exemptSessionKeys` 相同：精确匹配，或前缀后紧跟 `:`。多个前缀都匹配时取最长的一个。按字段计算优先级：会话覆盖 > agent 覆盖 > 默认值。详见[按会话覆盖](../reference/unified-subscription-access.md#tool-call-ids-and-per-run-budget)。
- **关闭值：** 三项按次数计的限制（`maxToolCalls`、`toolCallsAfterToolFrameworkError`、`maxConsecutiveExecRead`）都用 `0` 表示关闭，在默认值、agent 覆盖、会话覆盖三层含义相同；`null` 会被拒绝。`maxToolCalls` 以前最小为 1。`toolCallsAfterToolFrameworkError: 0` 以前表示"下一次工具调用就拦截"，线上配置从未用过（12-01 PST 只读核对，线上 sha `8dac86c3`）。token 上限没有关闭值。token 上限触发后的收尾不变：`finalModelCalls`，然后本地停止回复，以及重启续跑拦截。
- **计划线上值：** `agent:main:slack:channel:c0cd97xd6ca` → `maxPromptTokens` 20,000,000，三项次数限制均为 `0`。20M 是这次运行累计的 prompt token，**包含缓存读取**。ACP/Codex 的消耗不计入，目前也没有单轮保护。其他频道、Lark、cron 和子 agent 仍用 `main` 的预算。已通过计划内重启（stop → write → start）写入，基于线上 sha `8dac86c3`，备份在 `runbudget-376-20261202T033514Z`。基线、token 和唤醒检查均通过。
- **待核对：** 下次开发频道有真实运行时，确认 prompt token 确实在累计。写入时段内频道没有真人流量。
- **已知限制：** 在 OpenClaw 2026.11.13 中，子 agent 的父会话只有 `subagent_*` 生命周期 hook 能看到。预算的会话键来自 `before_model_resolve`/`before_agent_run`，那里看不到父会话，所以从开发频道启动的子 agent 仍用 `main` 的预算。
- **测试：** `tests/router-tool-call-guard.test.mjs` 覆盖：
  - 精确匹配；
  - 线程键（前缀加 `:`）；
  - 不区分大小写；
  - 最长前缀优先；
  - 不误匹配 `c0cd97xd6cax`、更短的 id、其他频道和子 agent；
  - 真实运行中的优先级，包括未设置的字段回落到 agent 覆盖；
  - 10 种非法配置被拒绝；
  - 只用最长前缀的整条覆盖，不跨前缀合并字段；
  - Router Console 发布时保留 `sessions`；
  - 在默认值、agent、会话三层分别设 `0` 都能关闭各项次数限制：schema 报错后连续 100 次以上 `exec` 不被拦截，token 上限、一次收尾模型调用和本地停止照常生效；
  - 下层可以重新打开某项限制；
  - 每一层都拒绝 `null`、负数、小数和为 0 的 token 上限；
  - 每一层每个字段的 manifest 范围与运行时范围一致；
  - 次数限制全部关闭时，token 上限触发（含缓存读取）仍会设置重启续跑拦截（`tests/restart-resume-holds.test.mjs`）。
  变异检查（逐个去掉 `0` 判断）会让这些测试失败。锁定版本 OpenClaw 的 `config validate` 接受计划值，拒绝 `maxPromptTokens: 0` 和 `maxToolCalls: null`。
- **评审：** 第一版经 Opus 5.5 High 独立评审，没有阻塞项，几处低优先级的文档和测试问题已修复。关闭值的改动另做了一次独立评审，没有阻塞项，其中的测试和文档问题已修复。有两点带到部署：
  - **token 计数：** 次数限制关闭后，token 上限是该频道唯一的刹车。部署后要确认开发频道的运行确实在累计 prompt token。
  - **回滚顺序：** #376 之前的 router 不接受 `sessions` 和这些次数限制的 0 值，所以回滚插件前要先删掉 `sessions` 和这些 0 值。

## 2026-12-01 · Photon 私聊路由

负责人 Codex。社区路由策略缺少 Photon 来源。代码部署后，在网关和路由控制台登记白名单项目，再验证真实用户收到模型回复。恢复两份配置备份即可撤回该来源。

## 2026-12-01（PST）· #264 测试频道补做验收与 #369 诊断

#264 和 #369（关联 #265），负责人 Claude Opus 5.5。owner 要求在只含测试账号的频道里补做此前跳过的验收项。
- **频道：** 新建 `#nori-test-public` 和 `#nori-test-participation`，只有测试账号和 Nori。PR #364（`cf75e51`）把它们加入 harness 白名单，并允许在参与对话频道发不 @ 的探测消息。
- **尝试：** 热重载（10:40）和 stop/write/start（11:05）两次尝试，新频道都没有回复，均已回滚。
- **根因（#369，已关闭）：** 网关文件日志里的 `bot-disabled`。harness 用 user token 发的消息算作 bot 消息，而这些条目配置的是 `allowBots: false`。11:30 的诊断（显式 `allowBots: "mentions"`）确认 @ 路径正常，随后回滚。
- **不是回归：** 与 11.13 无关，没有影响真实用户。20 个频道在各次重载窗口内都没有真实用户发言。
- **验收：** 参与对话验收和非成员阻止两项记为跳过。
- **runbook：** `oci-operations.md` 新增一节，说明哪些配置写入会重启渠道账号、计划内重启规则、文件日志里的丢弃原因，以及 harness 消息算作 bot 消息这一点。

## 2026-12-01（PST）· Lark 开发 opt-in：rein-agent-test 线上开启验收失败已回滚（#278、#367）

#278 / #367（跟踪 #265），负责人 Claude Opus 5.5。**线上验收失败，已回滚；owner 决定暂缓 #367。** 线上 opt-in 仍然关闭。#278 本身已完成：#360 的代码已在线上，opt-in 关闭。

owner 要求在两个内部群开启 opt-in：rein-agent-test（internal#3）和 nori-development（internal#2）。当前代码只支持一个群，协调者决定先开 rein-agent-test（方案 A），多群支持放在 #366。通过内部 app 只读核对成员，两个群都只有那一位在发送者名单里的管理员，外加机器人。owner 之后确认「nori-development」就是 internal#2。

方案 A，在协调者安排的 10:15–10:35 PST 时间段执行：
- **10:15:10 写入前检查。** token 和 wake 检查通过，Magpie 空闲，线上配置 sha `ee87c4a5`，线上版本 `c76afd4`。
- **10:15:20 写入。**
  - 持有更新器锁。
  - 备份（仅 root 可读）：`/var/lib/nori-updater/config-backups/lark-dev-opt-in-278-20261201T181520Z`，包含 `openclaw.json`、`candidate.json` 和 `rollback.sh`。
  - 用线上 CLI 生成 candidate，原生 `config validate` 通过，diff 恰好是约定的 6 项。
  - 安装 candidate（sha `4efae36c`）后重启。网关启动时重写了文件，只有格式变化。
- **写入后检查。**
  - 14 个插件全部加载，两个 Lark 账号都已连接。
  - 线上配置通过 `assertLarkDevelopmentRuntime` 和 `assertRuntimeConfig`。
  - 其他 26 个群的摘要保持 `71e4dfa5caa5408f`。
  - 原生解析：54 个会话中 52 个不变。
- **10:17:29 验收 (a) 失败。** 通过 owner 的 Chrome @Nori，请它把 `uname -s && pwd` 委派给沙箱运行。Router 放行了委派给 `nori-development` 的 `sessions_spawn`，但 OpenClaw 2026.11.13 原生拒绝了：「This sender may only start hidden helpers of the same agent.」原因是 `requester-tool-policy.ts:432` 只要群有工具 allow 列表，就把请求方视为受发送者限制；`spawn-requester-policy.ts:9-12` 随后只允许派生同一 agent 的隐藏 helper。其他尝试都按设计被拦截（`exec`、`read`、`process`、一次 ACP 派生和参数错误的派生），主机上没有执行任何命令。
- **10:20:45 验收 (b) 通过。** 不带 @ 的消息没有回复。
- **10:23:56 回滚。** `rollback.sh` 把线上配置逐字节恢复（sha `ee87c4a5`）。重启后 14 个插件全部加载，`larkDevelopmentGroup` 已不存在，其他群摘要不变。
- **10:24 token 和 wake 检查。** token 检查通过：15 分钟内 14 次调用共 953,589 token，主要来自这次验收回合，超过 150k 的 prompt 为 0。wake 检查 HEALTHY。

后续：
- #367 跟踪修复。推荐的选项 1 是把每个开发群直接绑定到 `nori-development`（Feishu `match.peer` 绑定加上 `replyInThread`）。只读核对发现只有 `rein-router` 的 Lark 开发代码假设走 Main。
- owner 决定暂缓 #367。
- #366（多个开发群）已在 `e092c4a` 通过评审和 CI，现转为 draft 暂缓。

证据：[验收证据](acceptance-evidence.md#lark-development-opt-in-live-attempt--december-1-2026)、#278 和 #367。

Token 用量（#278 线程，会话累计，非本任务用量）：输入 62,935,123 / 缓存 62,934,593（输入子集）/ 输出 222,158 / 总计 63,157,281；截至 2026-12-01 10:58:14 PST，不含两个评审子线程及最终回复。

## 2026-12-01（PST）· 为 #363 观察周统计 #361 的重发提示

#363（关联 #329、#296），负责人 Claude Opus 5.5。**#361 合并后 PR 已改为基于 `main`；未合并、未部署。** 生产环境已于 09:46:53 PST 关闭协作转入，因此 #361 的提示现在只覆盖请求人被转入自己 run 的情况。

改动：
- `plugins/rein-acp/steered-requests.mjs` 为每个提示事件记录一行：`rein_steered_notice {"event":"armed|sent|cancelled|expired|failed","run":…,"at":…,"reason":…}`。`run` 是 run id 的 SHA-256 前 12 位十六进制，因为 11.13 完成通告的 run id 内含子会话键（审查发现）。
  - 取消原因为 `own_turn`、`batch` 和 `gateway_stop`；`expired` 带 `max_wait`，`failed` 带 `send_error`。
  - 日志行不含用户 id、会话键、频道或消息文本；原有的警告行也不再写出发送者。
  - 只增加日志：行为不变，#361 原有测试原样通过。
- 新增 `scripts/steered-notice-report.mjs`：只读。从标准输入读取这些行，按洛杉矶时间日期（标注 PST 或 PDT）输出计数（armed、sent、按原因分列的 cancelled、expired、failed）及合计。带标记但事件无效的行会被跳过并计为 malformed。退出码为 0，用法错误时为 2。`~/.nori-hygiene/check-steered-notices.sh [days]` 包装脚本写在 `slack-task-loop.md` 中，在 owner 的 Mac 上运行，通过 SSH 用 `sudo -n journalctl` 读取 OCI 日志；`NORI_REPO` 默认为 `/home/ubuntu/rein-agent`。本 PR 不负责安装。
- 新增 `tests/steered-notice-log.test.mjs`（5 项测试）：每个事件恰好一行；任何一行都不含 id、会话键、频道或文本；报告脚本在合成 journal 输入上运行（PST 日期边界、PDT 标注、合计、跳过无效行、退出码）。独立审查（Claude Opus 5.5 High，09:56 PST）要求修正 SSH 包装脚本；其非阻塞意见（run id 哈希、报告容错、PDT 标注）也已采纳。

验证（09:49–09:51 PST，OpenClaw v2026.11.13，固定版本 `4325eea`，Node 24.16.0）：`pnpm check` 通过；`pnpm test` 共 2194 项，2162 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 通过。

## 2026-12-01（PST）· OpenClaw 2026.11.13 上被转入的人工请求（#329）

#329（关联 #296），负责人 Claude Opus 5.5。**#361 已于 09:55:21 PST 合并（`c76afd4`），协调者已启动部署。真实环境验收跳过：** #363 线上验证中，请求人本人的修正几乎总是变成排队的 follow-up，因为 rein-router 把模型覆盖为 `general` 后，原生 steer 会以 `model-fallback-changed` 拒绝。被转入的请求在线上很难复现，提示很少触发；CI 与原生组合测试已覆盖。

调查结论（基于 `v2026.11.13` 的 11.13 源码）：
- **11.13 何时转入。** 会话中有活动 run 时，新消息在同时满足以下条件时会被转入该 run（第三轮评审发现，请求人条件会被 `allowCollaborativeSteering` 解除，而 11.13 默认其为 `true`）：
  - 解析后的队列模式为 `steer`。这是默认值，依次从 inline、会话 `queueMode`、`messages.queue.byChannel`、`messages.queue.mode` 解析（`get-reply-run-admission.ts`）；
  - 不是房间事件或重置；
  - Slack 线程一致；
  - 发送者的请求人主体与活动 run 的相同（`session-controller.message-join.ts`）。

  否则消息成为排队的后续消息（`requester-mismatch`，或权限/路由变化），除非 `allowCollaborativeSteering` 处于开启状态。11.13 默认开启它（`src/config/defaults.ts`），而我们的配置没有设置，因此任何成员的消息都可能被转入。是否转入在分发之后才决定（`runActiveReplySteer`）。
- **插件能看到什么。** 没有 `before_agent_run`，也没有新 run。`message_received` 在接入时触发，转入、排队和被吞掉的消息都一样。后台 run 的 hook 上下文不带发送者，因此工具 hook 中没有请求人的发送者，也没有逐条消息的来源。被转入的消息确实会到达 `reply_dispatch`，当前设计正是观察这一点。
- **插件无法阻止转入。** `before_dispatch` 只能吞掉消息，`queueMode` 是保留的会话键，也没有转入 hook。只有宿主配置 `messages.queue.byChannel.slack: "followup"` 能改变这一行为，但会影响所有 Slack 消息，需负责人决定。

决定（依据有效期至 09:00 PST 的负责人规则，调查结论已先报告上级）：选方案 3，失败即关闭并给出明确提示。
- 方案 1 插件无法实现。
- 方案 2 不安全，因为 run 运行期间，转入的消息与排在其后的消息无法区分。

改动：
- 新增 `plugins/rein-acp/steered-requests.mjs`。它通过一个最低优先级的 `reply_dispatch` 观察者，记录任务频道会话中真正到达 agent 分发的人工 Slack 消息，并记录每个被准入的控制 run 是否为当前可信的人工轮次。11.13 的后台 run 不带发送者（已在 `verify-director-acp` 中固定）。
- 当 task-loop（`rein_task` stop/change、ACP spawn）或 continuation（`rein_continuation` begin/stop/change）在非人工 run 中拒绝任务控制，而有人的消息在 run 开始后到达了该会话的分发阶段时，拒绝理由会告诉模型不要重试、也不要报告。
- 是否发提示按会话边界判断。若此人在该会话中的下一个轮次到达 `before_agent_run`（无论准入还是被拒），则不发提示。否则在会话空闲 30 秒后，Nori 通过宿主 Slack 适配器（不带报告元数据）在该线程发出一次提示："<@U…> 你的消息在我完成后台更新时到达，未被处理，请重新发送。" 30 分钟内一直没有空闲窗口时，该提示被丢弃并记入日志。重启会丢失待发提示。
- 权限和成员资格检查不变，身份从不取自消息文本。`index.ts` 让 continuation 与新模块共用 `agent_end` 和 `gateway_stop`。

验证（08:29–08:33 PST，OpenClaw v2026.11.13，固定版本 `4325eea`，Node 24.16.0）：
- `pnpm check` 通过。`pnpm test`：共 2172 项，2140 通过，0 失败，32 跳过。
- `tests/steered-requests.test.mjs`（新增，4 项测试）：
  - 被转入的 stop 被拒绝，随后在正确线程发出一次提示；
  - 获得自身人工轮次的排队消息不会触发提示；
  - 不扩大权限：没有人工消息的子任务输出、其他发送者、其他频道/账号/发送者格式、run 开始前的消息、人工轮次，均保持原有行为；
  - continuation 以相同提示拒绝 stop。
- `message_received` 注册的源码形态测试已按共用 hook 更新。
- `pnpm verify:plugin`、`pnpm verify:director-acp`、`pnpm verify:slack-task-loop` 和 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 通过。
- 没有网关级的转入场景：该竞态依赖时序，而 fixture 的 Slack 替身没有 `chat.postMessage`。

待完成：真实环境验收（任务请求人在完成轮次运行时发送 stop，得到已处理的 stop 或重发提示），以及由负责人决定是否采用 `messages.queue.byChannel.slack: "followup"`。

评审修正（08:36–08:48 PST，针对 `6594806` 的独立评审）。验证：`pnpm check` 通过；`pnpm test` 共 2177 项，2145 通过，0 失败，32 跳过；`pnpm verify:plugin`、`pnpm verify:director-acp`、`pnpm verify:slack-task-loop` 与 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 在 11.13 上通过。
- **B1.** 固定的 15 秒计时改为上文所述的会话边界判断。此人的轮次即使在 `before_agent_run` 被拒，也会取消提示。新增测试覆盖两种情况：排在转发轮次之后、晚 40 秒以上才开始的后续消息；被拒的后续消息。
- **B2.** 提示改经宿主 Slack 适配器发送，不再使用带 `nori_task_report` 元数据的受管报告 `chat.postMessage`（依据负责人 01:22 规则所做的决定）。
- **N1.** `verify-director-acp` 断言 11.13 的转发和通告 run 不带发送者。（已被取代：当时检测改用 `message_received`，现在改用 `reply_dispatch` 观察者。）
- **N2.** 只有被拒的 stop/change/spawn/begin 才会触发提示。
- **N3.** 待发提示 30 分钟后过期，`gateway_stop` 会取消它们。
- **N4.** 重启会丢失待发提示。
- **N5.** 注册测试覆盖 `observe`、`humanTurn`、`runStarted`、`runEnded`、`gateway_stop` 和适配器发送。计时测试按时间顺序推进。会话边界相关的保护都做过变异检查。
- **N6.** `wake-guard.mjs` 已加入包文件列表，并新增测试，检查从 `index.ts` 可达的每个相对模块都已列出。
- **N7.** 拒绝理由改为"任务请求人"（the task requester）。

第二轮评审修正（08:50–09:04 PST，针对 `3f04be5` 的复审，依据负责人 01:22 规则所做的决定）。验证：`pnpm check` 通过；`pnpm test` 共 2179 项，2147 通过，0 失败，32 跳过；`pnpm verify:plugin`、`pnpm verify:director-acp`、`pnpm verify:slack-task-loop` 与 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 在 11.13 上通过。（第三轮更正：重复注册的只有 `gateway_stop`，自 `3f04be5` 起；真实宿主会运行每个处理函数，因此只影响了测试 fixture。）
- **F1.** `message_received` 在 `before_dispatch`/`reply_dispatch` 之前触发，而 11.13 的后台 run 从不给出请求人。因此 run 期间出现的每个发送者都会成为候选，包括那些没有轮次就被处理掉的消息（Slack 参与保持静默、rein-run-stop）。现在候选只限于任务请求人，取自 rein-acp 自己的记录：该会话中 `sessions_spawn` 被接受的当前可信人工轮次的发送者，以及该会话 continuation Flow 的 `source.senderId`。新增测试：Bob 和 Carol 在聊天（消息被处理掉、没有轮次），同时 Alice 被转入的 stop 遭拒；只有 Alice 收到提示。另一项测试覆盖没有已知请求人的情况，以及在 spawn 被接受时记录请求人。去掉请求人过滤后，这两项测试都会失败。
- **N-a.** 注释和文档不再暗示 run 自带的请求人能在 11.13 上起保护作用；保护现在依赖已记录的请求人。
- **N-b.** 给模型的文本改为"A person's message arrived…"。

第三轮评审修正（09:05–09:15 PST，针对 `dc92b00` 的评审，协调者决定方案 (b)）。验证：`pnpm check` 通过；`pnpm test` 共 2179 项，2147 通过，0 失败，32 跳过；`pnpm verify:plugin`、`pnpm verify:director-acp`、`pnpm verify:slack-task-loop` 与 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 在 11.13 上通过。
- **B1.** 11.13 默认 `messages.queue.allowCollaborativeSteering` 为 `true`，任何成员的消息都可能被转入，因此删除第二轮的请求人名单。现在只有人工 Slack 消息真正到达 agent 分发时，此人才成为候选，由一个最低优先级的 `reply_dispatch` 观察者（-1001，仅 agent 分发，从不认领）记录。基于 `v2026.11.13` 源码的核对：
  - 快速中止和快速批准在 `prepareDispatchOperation` 中结束，早于两个分发 hook；
  - `chooseDispatchRoute` 中先运行 `before_dispatch`，再运行 `reply_dispatch`，二者都按优先级从高到低认领，遇到第一个认领即停止。因此 rein-run-stop（`before_dispatch` 1000）和 Slack 参与（`reply_dispatch` 200，router 兜底 199）会在观察者之前消费消息；
  - 参与功能运行在 `reply_dispatch`，晚于 `before_dispatch`。若用 `before_dispatch` 观察者，会把被静默的消息也记录下来，所以观察者放在 `reply_dispatch` 中、排在它们之后；
  - 原生和文本斜杠命令会到达分发，但不产生 agent 轮次，因此按宿主的 `CommandTurn`/`CommandSource` 以及 SDK 的 `hasControlCommand` 排除。

  测试覆盖每一种消费者；被转入的非请求人（Alice 的通告期间 Bob 发出的 stop）恰好收到一次提示。另有测试检查观察者的 `reply_dispatch` 优先级在仓库所有插件中最低。去掉命令排除后会有测试失败。
- **N1.** 不再使用 Flow 来源请求人。
- **N2.** 记录只在内存中，一小时后过期；待发提示 30 分钟后过期。
- **N3，更正第二轮的说明。** 在 main 上 `after_tool_call` 只注册了一次，重复注册的只有 `gateway_stop`，是在 `3f04be5` 引入的。真实宿主会追加并运行每个处理函数，所以生产环境没有丢失任何处理；只影响了每个 hook 只保留一个处理函数的测试 fixture。`after_tool_call` 和 `message_received` 已恢复为 main 的注册方式，`gateway_stop` 合并为单个处理函数。

第四轮（09:20–09:33 PST，`6fd1ec6` 获批之后）。验证：`pnpm check` 通过；`pnpm test` 共 2189 项，2157 通过，0 失败，32 跳过；`pnpm verify:plugin`、`pnpm verify:director-acp`、`pnpm verify:slack-task-loop` 与 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 在 11.13 上通过。
- 以单个提交变基到 `origin/main`（各轮评审提交已合并），记录文件的冲突保留了双方条目。
- 评审人已在 11.13 源码中确认，是否转入在分发之后才决定（`runActiveReplySteer`），因此被转入的消息会到达观察者。
- **多发送者合并批次。** 11.13 会把多个发送者排队的后续消息合并为一个不带发送者的集合轮次（`queue/drain.ts` 的 `resolveCollectedRun`）。现在一个 `trigger: "user"`、无来源、无发送者的轮次会取消该会话中所有待发提示，属于失败即放行的漏报。已有测试并做过变异检查。
- 显式的 `/steer <text>` 被当作命令排除，不会收到提示（失败即放行的漏报），已写入文档。
- **`allowCollaborativeSteering: false`（#363）。** 其他发送者会被排队，即使其轮次延迟或被拒，也会取消自己的提示；请求人被转入的请求仍收到一次提示。两者均有测试。若设置 `collaborativeSteeringFallback: "reject"`，被拒的发送者会同时收到宿主的拒绝回复和提示；该项未配置，已在文档中说明。
- **原生组合测试。** `tests/fixtures/router-split-composition-native.ts` 现在在 OpenClaw 的 hook runner 上运行 rein-acp 的观察者，与真实的 participation、router 兜底和 rein-run-stop 逻辑组合。观察者的优先级和分发类型从 `index.ts` 读取，处理函数为真实实现。被 participation 静默的消息和 `@Nori stop` 都不会到达它；被提及的消息会到达，且它最后运行。
- 原地更正：关于 `allowCollaborativeSteering`、转发 run 带请求人、工具 hook 中的请求人以及 `message_received` 检测的过时表述，以及 `verify-director-acp` 中的注释。

## 2026-12-01（PST）· rein-router 拆分为模型路由、Slack 参与对话和 Slack 调度（#264）

#264（关联 #265），负责人 Claude Opus 5.5。**已合并、已部署、已验收。** PR #349 于 08:04:21 PST 以 squash 方式合并为 `6050549`，08:09:19 PST 部署完成。

**改动**
- `rein-router` 现在只负责模型路由。
- `rein-slack-participation` 负责 `reply_dispatch` 200 和证据 hook。
- `rein-slack-scheduling` 负责通配频道成员资格 gate 和 cron 入口，优先级 110。
- **共享解析函数：**
  - `@rein-protocol/slack-trust/host-config` 改为两个 owner：开发频道来自 rein-router，调度频道来自 rein-slack-scheduling。
  - `@rein-protocol/router-config` 负责解析 console 的付费 Jev 开关和参与对话范围。
- **rein-router 的失败关闭 fallback：** `before_tool_call` 109、`before_agent_run` 109、`reply_dispatch` 199。只有对应的 owner gate 在同一次 hook 调度中记录了 pass，fallback 才会让行（`split-presence.mjs`）。
- **热重载：** 热重载只重新注册自身配置段有变化的插件，所以跨插件读取的值每次调用都从 `runtime.config.current()` 重新读取。
- **deprecated 的 router 旧字段：** `participation`、`participationPolicySource`、`trustedSlackChannels`、`scheduleInPublicChannels` 仍被接受，以保证可回滚；fallback 也会读取它们。

**验证**
- **CI（`759c43f`）：** 全绿。
- **本地：** 单元测试 2136/2136、`pnpm check`、插件边界、两组 native 测试、`verify-router-split`（真实 loader，含优先级），以及 partnership 和 task-loop verifier。
- `verify-sa-ops-cron` 在 main 上同样失败，属于 11.13 遗留问题，不在 CI 中运行。

**评审**
- 四个独立评审（A、B、C、D）。A、B 的阻塞项均已修复。
- C、D 通过；C2、D2、C3、D3 在 `fe03c84` 上复核通过。
- 协调者评审：approve。
- 合并时与 #340 一样，使用了 owner 对评审要求的一次性 bypass。

**线上配置**
- 合并前于 07:43:36 PST 持更新器锁迁移。触发的是插件热重载，不是重启。
- 备份：`/var/lib/nori-updater/config-backups/router-split-20261201T154307Z/`。
- 回滚：先回退代码，再还原备份。

**验收：** 08:10–08:13 PST，见[验收证据](acceptance-evidence.md)。
- **通过：** hook 表、Slack/Discord/Lark 路由、参与对话范围、👀 遥测、token/wake。
- **跳过：** 参与对话的回复路径（唯一的范围频道里有真实成员）、定时任务创建（原生 owner gate，与 #263 相同）。

**运维规则：** 199 fallback 在 router 注册时就决定是否启用。若 router 启动时既没有 Slack 也没有参与对话，之后通过热重载首次开启其中之一，需要重启网关，或改动一下 rein-router 配置段。

**后续**
- 调度拒绝所有频道后，对已在运行的 run 保留按线程的 cron 限制（评审 C3）。已由 #356（`1783a37`）完成，经独立评审且 CI 全绿；线上配置通过检查时行为不变，无需线上验收。
- 移除 deprecated 的 router 旧字段：由 #354 跟踪，最早 2026-12-02 08:10 PST 开始。

Token 用量（本任务）：输入 128,885,537 / 缓存 128,884,839（输入子集）/ 输出 312,516 / 总计 129,198,053；截至 07:40 PST，为本地 Claude 会话记录的会话累计，不含评审子 agent 及之后的调用。

## 2026-12-01（PST）· Lark 开发 opt-in 保留各群的精确工具上限（#278）

#278（跟踪 #265），负责人 Claude Opus 5.5。**已完成。** PR #360 于 08:55:16 PST 合并（`27880bd`），09:00:41 PST 部署，部署后只读检查通过。按 owner 决定，线上 opt-in 保持关闭。本次改动只保证开启后行为正确；是否开启、开哪个群由 owner 决定。

原因：#255 的 opt-in 只认最初的通配布局（`groups["*"].tools.allow` 为两个状态工具）。线上给 27 个已准入群各配了精确的 `tools.allow`，其中 17 个内部群还允许仓库外 `rein-lark-workspace` 插件的工具（`feishu_*`、`nori_lark_*`）。`projectLarkDevelopmentGroups` 拒绝这种布局；`assertLarkDevelopmentRuntime` 要求其他群只允许状态工具；工具 hook 在所有 Lark 群会话里拦截一切非状态工具。

改动（`plugins/rein-router/lark-development.mjs`）：
- **投影。** 接受按群精确上限的布局。开发群在原有列表后追加 11 个开发工具（`sessions_spawn`、`sessions_yield`、`tool_describe` 和 8 个 worker 工具），其他群的列表不变。通配布局仍先投影成每群相同的状态工具上限。无法原样保留的布局一律拒绝：通配上限与按群上限并存、缺少群条目、`alsoAllow`、`deny`、工具组或通配符、或某群已经允许开发工具。
- **运行时断言。** 每个已准入群必须保留精确的纯名称上限；只有开发群可以、且必须持有全部开发工具。
- **工具 hook。** 只拦开发工具，覆盖所有 Lark 会话。其他工具（包括 Lark workspace 工具）都按各群原生上限执行。
- **#255 评审遗留：**
  1. *对 `main` 做原生 deny*：原生做不到。Lark 派生的子会话通过 `spawnedBy` 继承父群上限（`resolveGroupToolPolicy`），worker 工具必须留在开发群上限里，而 OpenClaw 没有按 agent 的群工具 deny。已在 `docs/agent/runbooks/lark-development.md` 写明：投影后的上限还在时，停用 Router 或 Router 加载失败，都要整体恢复之前的配置。
  2. *带 fallback 的 Console 刷新*：Main 的 fallback 现在可以是 Router 自己的 `rein-magpie/*` 梯队；`assertRuntimeConfig` 已把它固定为 `fallbackRoutes`，Router 逐次尝试把关。回退到其他供应商仍被拒绝。（线上布局有 scoped policy，`validateRouterConfig` 本来就拒绝全局 fallback。）
  3. *紧凑调度器*：所有 Lark 会话（含社区群）中，`dispatch_action`（11.13）和别名 `tool_call` 的参数必须恰好是 `{ id, args }`（无参数时可为 `{ id }`），id 为纯标识，`args` 为对象。调度器原本接受的其他写法会被有意拒绝。原生调度器还会读取 `toolId`、`name`、`input`、`args.*` 点号键和平铺参数，并会去掉选择器首尾空白。
  4. *worker 边界*：candidate 把 `nori-development.subagents` 设为 `allowAgents: []` 和 `requireAgentId: true`，非空则拒绝；运行时断言两者都要求。需要 `requireAgentId`，因为 OpenClaw 在读取 `allowAgents` 之前就会放行省略 agentId 的自我派生。原生 `maxSpawnDepth` 只在 `agents.defaults` 里，改它会同时限制 Slack Main，所以由 hook 拒绝 Lark 发起的 worker 再调用 `sessions_spawn`（深度 1）。
  5. *`larkSource`*：只保留 10 个宿主回合字段、`inputProvenance.kind`，以及 `channelContext` 里的群 ID 和发送者 ID（`larkSourceSnapshot`）。

检查（08:20–08:29 PST，OpenClaw v2026.11.13，pin `4325eea`，Node 26.13.1）：
- `tests/lark-development.test.mjs`：11 项通过，其中 6 项新增。覆盖按群布局（含固定版本原生 Feishu 解析：父会话上限、子会话继承、另一内部群和社区群上限不变）、拒绝与漂移、两种调度器名称的精确信封、叶子 worker、保留的来源字段，以及带 fallback 路由的 Console 刷新。
- `node scripts/check.mjs`、`scripts/plugin-boundaries.mjs`、`pnpm verify:plugin`、`pnpm verify:router-split` 通过。`pnpm test`：2174 项，2142 通过，0 失败，32 跳过。
- **用线上配置副本只读生成 candidate**（OCI 私有临时目录，结束后删除；线上配置哈希不变）。`configureLarkDevelopment(<副本>, internal#1)` 成功且幂等，candidate 通过 `assertLarkDevelopmentRuntime`。27 个根级上限中 26 个不变；internal#1 恰好多了 11 个开发工具。用线上 OpenClaw 2026.11.13 的解析器，54 个 Lark 会话（27 个群，普通和 topic 各一）中 52 个与线上一致；变化的 2 个都属于 internal#1，恰好多这 11 个工具，worker 也继承到。candidate 里其他改动：`larkDevelopmentGroup`、worker 的空 `allowAgents`（评审修复后另加 `requireAgentId: true`）、internal#1 账号级的 `requireMention: true` 和委派提示词，以及社区账号对 internal#1 的显式 `enabled: false`。见[验收证据](acceptance-evidence.md#lark-development-opt-in-candidate--december-1-2026)。

独立评审（Claude Opus 5.5，effort high）：approve with nits，五项均已修复。worker 原生上成为叶子（`requireAgentId`，用固定版本的派生策略验证）；Lark 发起的 worker 只保留自己的工具，不再继承该群的 Lark workspace 工具；接受 `{ id }`；信封规则的影响范围和部分停用后无法重新开启的情况已写入文档；每项都补了测试。

部署后只读检查（09:01–09:02 PST，线上 `27880bd`，opt-in 仍关闭，未在 Lark 发消息）：
- 08:57:33 PST 重启后 14 个插件全部加载，包括 `rein-router` 和 `rein-lark-workspace`。没有 Lark 开发或 router 拒绝；router 唯一的警告是 #264 预期的 deprecated 配置提示。两个 Lark 账号都已通过 websocket 连接。
- 线上 27 个群的 Feishu 工具配置与合并前副本一致（脱敏摘要前后均为 `acccd588e94fbd58`）。
- 用线上代码对线上配置副本重新生成 candidate，结果与合并前一致：27 个上限中 26 个不变，internal#1 恰好多 11 个开发工具，54 个原生会话中 52 个不变。
- 09:01 PST 运行 `check-token-burn.sh 20`：OK，19 次调用 391,735 token，超过 150k 的 prompt 0 次，非 200 响应 0 次。

详见[验收证据](acceptance-evidence.md#lark-development-opt-in-candidate--december-1-2026)和 [#278 评论](https://github.com/rein-protocol-foundation/nori-agent/issues/278#issuecomment-7318642808)。

遗留：第 1 项只写进 runbook，未在原生层实现（协调者已接受）。是否开启 opt-in、开哪个群及真实用户验收由 owner 决定。

Token 用量（#278，会话累计，非本任务用量）：输入 20,543,625 / 缓存 20,543,371（输入子集）/ 输出 110,597 / 总计 20,654,222；截至 2026-12-01 09:02:03 PST，不含评审子线程及最终回复。

## 2026-12-01（PST）· #295 OpenClaw 2026.9.5 → v2026.11.13 与定期更新流程

#295（追踪 #265），负责人 Claude Opus 5.5。**已完成。** 生产自 02:02 PST 起运行 OpenClaw v2026.11.13（`4325eea`）。评估报告和切换记录都在 #295 的评论里。owner 决定立即升级、跳过离线演练（01:22 PST 规定）。验收见[验收证据](acceptance-evidence.md#openclaw-v20261113-upgrade-295--december-1-2026)。

已合并（PST）：
- **升级前（11-30）：** #301（成员介绍改走 Discord 插件 API，23:39）；#302（两种 cron 告警文案）、#303（rein-acp 守卫、ACP 子任务识别、`user` 参数）、#304（关闭 Skill Workshop），23:34。
- **升级：** #317，01:50（`6c9a7d4`），包含 #314、#316、host-guard 的 `dispatch_action` 解包和 fixture。
- **升级后：**
  - #320 verifier 排除 completion-check 请求（02:51）；
  - #322 Bailian 探针（03:25）；
  - #325 exec/read 连续调用预算（03:26）；
  - #327 路由探针逐个用例等待（03:25）；
  - #333 completion follow-up 不触发 Jev 决策（03:52）；
  - #334 restart-resume 暂停（04:32）；
  - #336 连续计数包含 `ls`，进程轮询不计入（04:33）；
  - #342 排队的 Slack follow-up 保留 router 授权（05:07）；
  - #337 配置生成器写 11.13 格式（05:08）；
  - #338 `/opt/nori-lark-workspace` 导入为 `plugins/rein-lark-workspace`（05:08）；
  - #346 ACP relay follow-up 和 plugin 唤醒正常路由，无法路由时静默结束（06:37）。
- **相关、由他人负责：** #296 continuation 迁出 TaskFlow，#321 更新器部署决策与过期 controller 报告（#287），#323 失控应急 runbook，#345 共享包（#263）。

切换：
- **切换前（00:37）：** 持更新器锁做 P3：Slack、Discord `allowBots=false`，Discord streaming 关闭；`healthTimeout` 从 150 秒调到 900 秒。
- **启动（01:59–02:02）：** state 迁移耗时 139.8 秒；`cron_jobs` 从 19 个变为 13 个，删除了 6 个 `skill-collection-review` 任务。HTTP 于 02:02:04 就绪，18 个插件，加载失败 0 个。
- **启动后（02:21）：** P4 把 host-guard 和 cron-alert-format 的加载路径改到检出目录。配置由 11.13 自动迁移（删除 heartbeat、改用 `allowPromptModification`、skill-workshop 插件 mode off）。
- **线上主机改动（均已备份）：**
  - `/opt/nori-lark-workspace/index.mjs:156` 增加识别 `dispatch_action`；
  - 02:41 失控后下调运行预算（`main` 30 次调用 / 1.5M token；`nori-development` 80 / 4M，关闭 exec/read 连续计数）；
  - 新 controller 首次 release 部署健康后，05:15:29 PST 把 `healthTimeout` 改回 300 秒。
- **保留的回滚资料：** `previous-candidate-*`、01:33 快照、`openclaw.json.pre-2026.11.13`。注意：2026.9.5 无法在迁移后的 state 上启动。

定期流程：见 [Updating OpenClaw → Recurring updates](../runbooks/upstream.md#recurring-updates-295)。每月跟进 extended-stable 线，每次升级附差异报告、部署检查清单和成本表。

后续事项：
- #319 第 1 项：代码已由 #324 修复；#340 合并时误把 `verify-director-acp` 的 `continue-on-error` 带回，#355 将其删除。
- #329、#330（#296 范围）。
- #343：rein-lark-workspace 透传与 dispatcher 别名。
- 上游观察和 `update-openclaw.mjs --extended-stable/--report` 的自动化（#357）。
- 24 小时 token 对比在 12-02 02:02 PST 之后进行。

## 2026-12-01（PST）· #296 收尾：continuation 迁出 Tasks/TaskFlow，已在 OpenClaw 2026.11.13 上线

#296（跟踪 #265），负责人 Claude Opus 5.5。**已完成。** continuation 不再依赖插件 Tasks/TaskFlow 运行时，已在生产 OpenClaw v2026.11.13 上运行。验收见[验收证据](acceptance-evidence.md#continuation-on-openclaw-20261113--december-1-2026)。

已合并（PST）：
- #300 适配层（11-30 23:50）。
- #307 sqlite FlowStore（00:01）。00:09 在线上切换为 `continuation.storage: "sqlite"`，导入了 13 个原生 Flow。
- #314 原生 RunControl、模型执行取消和 `plugin` 唤醒，经 #317（11.13 升级，01:50）合入。
- #318 证据补全（04:06）。
- #324 排队 follow-up 的授权（03:52）。
- #328 11.13 上的 Slack 任务循环 verifier，以及续跑轮次的上下文上限（05:08）。
- #351 过期审阅唤醒保持静默（07:45）。
- 文档：#315、#323（失控与续跑应急手册）。

**能力变化**（owner 已同意）：没有 Tasks 之后，插件无法直接取消 run。改为先记录停止意图，再由模型调用原生 `subagents cancel <runId>`，`before_tool_call` 只放行这一个 run。上游请求：openclaw/openclaw#209813。

**后续事项：**
- #329：steer 进运行中轮次的请求被拒，没有回应。
- #330：被拒的输入留在历史里；stop 之后排队的 follow-up 仍可能执行；另需在工具调用时校验 `deliveryContext.to`。
- #318 的 ACP 证据检查放到下一次 ACP 验收时做。
- 下次升级 OpenClaw 时，重新确认并 pin failing-cancel 的 verifier 结果。
- Gemini `provider-error` 如果再次出现，单独开 issue。

## 2026-12-01（PST）· 过期的续跑复核唤醒保持静默（#350）

#350（关联 #344、#296），负责人 Claude Opus 5.5。**PR 已开；未合并、未部署。真实环境复验待完成。**

原因：在 11.13 上，ACP run 结算时 `saveLifecycleFact` 排入的 `rein-continuation-review` 唤醒到 06:47:18 才运行。而完成轮次早已复核该 Flow，并在 06:45:33 发出了报告。没有任何环节重新检查 Flow，于是模型复述了结果，并在 06:47:26 再次发出。

#299 的保护（`reviewedReplySending`）按设计匹配不到这个轮次：它只拦截记录复核的那个 run 的后续输出，而唤醒是另一个 run。在 11.13 上，直接会话事件分发会带着唤醒的 runId 运行 `reply_payload_sending`；排在活动 run 之后的唤醒经 `routeReply` 投递，不带 runId，那条路径上按 run 拦截无法生效。

#306（`reportedFollowUpSending`）为何也没拦住，没有生产日志就无法确定。从源码看：
- 11.13 的会话事件回复会经过 `message_sending`，`conversationId` 为 `channel:<id>`；
- 它们不触发 `message_received`，因为 `internalEventExecution` 关闭了它。

这指向该保护自身的前提条件：会话中还有另一个未出报告的进行中 Flow，或报告前后有人工活动或人工轮次结束。下面两层改动都不依赖 #306 即可覆盖这种情况。

改动：
- **派发之前。** Waker 为每次唤醒保存 `SessionEventReceipt`、`contextKey` 和 Flow id，并新增 `cancelWakes({ sessionKey, contextKey, flowId })`。只要某次 Flow 写入使该 Flow 进入已结算状态，就通过 `receipt.cancel()` 撤回该 Flow 尚未运行的复核唤醒。已结算是指：已有 Slack 报告，或最新尝试已有复核且阶段不是 `ready`/`prepared`。在 11.13 上，这会中止宿主尚未启动的事件，并释放准入记录。已经开始运行的唤醒无法撤回，仍可被认领。
- **运行之时。** `wakeOf(runId)` 返回某个 `plugin` 轮次所消耗的唤醒。只有同时满足以下条件，复核唤醒才标为过期：提示的每一行都是我们的复核唤醒行；提示点名了记录中的 Flow；提示或记录中点名的每个 Flow 都已结算。过期唤醒会：
  - 提示要求只回复 `NO_REPLY`，并设 `toolsAllow: []`；
  - 所有工具调用都被拦截；
  - 在 11.13 传递 run id 的路径上（仅直接分发，不含排队的 `routeReply` 路径），`reply_payload_sending` 取消该 run 的输出；`message_sending` 的 run id 检查面向未来。

  不使用 `before_agent_run` 拦截，否则会发出"could not be sent"提示。`index.ts` 会传递过期轮次的 `toolsAllow`。
- **不变部分。** 针对尚未复核的 Flow 的复核唤醒照常运行。#282 的规则（已完成的 Flow 不再唤醒；等待中的 Flow 最多唤醒一次）和 #314/#317 的准入规则（`plugin` 轮次只有消耗我们的记录才算唤醒）均保持不变。

验证（06:55–06:58 PST，OpenClaw v2026.11.13，固定版本 `4325eea`，Node 24.16.0）：
- `pnpm check` 通过。`pnpm test`：共 2127 项，2095 通过，0 失败，32 跳过。
- 新增测试，每项都在 taskflow、sqlite 和原生 RunControl 三套续跑测试中运行：
  - 完成轮次中的复核撤回已排队的唤醒：只发出一次，唤醒不再被准入；
  - 已开始运行的唤醒保持静默：`NO_REPLY`、无工具、所有工具被拦截、`reply_payload_sending` 和 `message_sending` 被取消、只发出一次，其他 run 不受影响；
  - 复核之前到达的唤醒仍会正常复核并只报告一次。
- 另有一项 Waker 测试覆盖 `cancelWakes` 和 `wakeOf`。
- `pnpm verify:plugin`、`pnpm verify:slack-task-loop`，以及 `verify-acp-settlement.mjs --flow-store=sqlite`（带与不带 `--slack-report-restart`）均通过。

待完成：真实环境复验（一次真实 Codex 委派只送达一次、0 条 router 提示），以及用生产日志确认 #306 漏掉的是哪个前提条件。

评审修正（07:00–07:11 PST，针对 `88a93a8` 的独立评审）。验证：`pnpm check` 通过；`pnpm test` 共 2137 项，2105 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 在 11.13 上通过。
- **文档不再夸大运行时这一层。** 在 11.13 上，`reply_payload_sending` 只有在直接会话事件分发时才带唤醒的 run id，`message_sending` 只有在群组线程分发中才带。排在活动 run 之后的唤醒经 `routeReply` 投递，不带 run id。这条路径上只有 `NO_REPLY` 提示和工具拦截生效，因此派发前撤回才是主要的一层。`message_sending` 的 run id 检查保留，并标注为面向未来。
- **合并的唤醒。** 只有当提示中点名的每个 Flow 以及所消耗记录中的每个 Flow 都已结算时，唤醒轮次才会被静默。没有提示文本时轮次照常运行（失败即放行）。
- **"已结算"的定义收窄。** Flow 满足以下任一条件才算已结算：已有 Slack 报告；最新尝试已有复核且阶段不是 `ready`/`prepared`。`continue` 复核保留其唤醒；宿主结束但最新尝试未复核的 Flow 不会被静默。
- **日志。** 被 `cancelWakes` 撤回的唤醒不再记录"did not complete"。
- **新增测试。** 合并唤醒中点名了未复核的 Flow；失败即放行的情况；`continue` 的情况；同一会话中有两个 Flow 时只撤回 Flow A 的唤醒；被撤回唤醒的日志。每项保护都做过变异检查：去掉它就会有测试失败。

第二轮评审修正（07:14–07:22 PST，针对 `c906c96` 的复审）。验证：`pnpm check` 通过；`pnpm test` 共 2146 项，2114 通过，0 失败，32 跳过；`pnpm verify:slack-task-loop` 与 `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` 在 11.13 上通过。
- **阻塞项：带有旧报告的已结束 Flow 不再算已结算。** `state.report` 在 `delegate` 后仍然保留。`continue` 复核之后，后来的截止时间停止会因那份旧报告被当成已结算，其唤醒会被撤回或静默。该条件已删除。新增测试（`continue` 复核后的截止时间停止）在旧条件下会失败。
- **同一会话中的两个真实 Flow。** 复核 A 只撤回 A 的唤醒，B 自己的唤醒照常运行。宿主合并后同时点名已复核的 A 和未复核的 B 的轮次不会被静默；去掉该保护时这项测试会失败。
- **严格的提示检查。** 只有当提示的每个非空行都是我们的复核唤醒行时，唤醒轮次才会被静默。含有其他文本就照常运行；放宽检查时这项测试会失败。
- 上方条目已按当前的"已结算"定义原地更正。

## 2026-12-01（PST）· #263 抽取共享 Slack 信任包与 Foundation 后端包

#263（追踪 #265），负责人 Claude Opus 5.5。**已合并、部署并通过验收，#263 已关闭。**

**改动。** PR #345 于 05:45:44 合并为 `e5117b8`，05:50:58 部署完成。新增两个包：
- `packages/slack-trust`，来自 rein-router：`slack-development`、`cron-ingress`、`scheduled-development`、`slack-queued-turn`；
- `packages/foundation-backend`，来自 rein-operations：`backend-config`、`-transport`、`-runtime`、`-db-adapter`，以及 foundation-db reader/writer。

10 个文件都是 100% 重命名。每个包有明确的 `exports`，调用方以 `workspace:*` 依赖引用。原先读取其他插件配置的 4 处，改为每个包一个 `host-config` 解析函数，读的仍是同样的 `rein-router` / `rein-operations` 配置段，所以线上配置无需迁移。`pnpm check` 运行 `scripts/plugin-boundaries.mjs`，拒绝以下情况：
- 跨插件 import（相对路径或包名）；
- 读取其他插件的 `plugins.entries['<id>']`；
- 使用未声明的 workspace 包；
- import 越出包目录。

在 `fab4181` 上运行，正好报出 #263 列出的 17 处。

**检查**
- 全量单测 2109 个，0 失败，32 个跳过（与 main 相同）。
- `verify:plugin`、`verify:director-acp`、`verify:slack-task-loop`、`verify:partnership-workflow`、`eval:subscriptions` 全部通过。
- 在干净克隆中按生产安装路径做了证明：`pnpm install --frozen-lockfile` 生成相对路径的 workspace 链接，真实 loader 对 5 个调用插件都报告 `imported=true status=loaded`。
- `b8002b0` 上 CI `check` 与 `integration` 全绿。
- 独立评审（Opus 5.5 High）结论为 approve with nits，第 1–3 条已在 `b8002b0` 修复；协调者评审 approve。
- 部署后协调者核对：各调用插件 `loadFailedCount=0`、`registerFailedCount=0`，没有 `ERR_MODULE_NOT_FOUND`。

**线上验收，05:52–05:56：** 3 项通过，`/partnership` 经工具路径通过，cron 跳过，详见[验收证据](acceptance-evidence.md#shared-slack-trust-and-foundation-backend-packages--december-1-2026)。token 检查：验收前为 0，验收后 15 分钟内 1,578,067，OK；wake 检查 HEALTHY。

**Owner 遗留（协调者已记录）**
- 没有只含测试成员的公开 Slack 频道。
- 测试账号不是原生 owner，`automations` 与 `/partnership` 无法用测试账号做线上验收。
- Nori 把 `partnership_unavailable` 说成“合作服务当前未启用”。

Token 用量（本任务）：输入 47,655,063 / 缓存 47,345,392（输入子集）/ 输出 121,510 / 总计 47,776,573；截至 05:56 PST，不含最终回复。来源：本任务 Claude Code 会话记录（Opus 5.5），仅主线程；在独立 T3 线程运行的 Opus 5.5 High 评审未计入。

## 2026-12-01（PST）· #282 关闭：yield 后的 ACP 完成通知只结算一次

#282 与 #285（跟踪 #265），负责人 Claude Opus 5.5。**已关闭，所有验收项通过。**

**第 2 项**：ACP Codex 完成通知现在只结算一次，包括 requester 在 spawn 那一轮里调用了 `sessions_yield` 的情况。
- **修复**：OpenClaw 升级到 v2026.11.13（#317，含 openclaw#159179）。
- **回归测试**：PR #340，`pnpm verify:acp-yield-settle`，已加入 CI，排在已知会失败的 Director 步骤之前。#340 于 05:17 通过 owner 的 GitHub 网页 squash 合并为 `04f97da`；gh token 没有修改 workflow 文件所需的 `workflow` scope。该测试：
  - 流程：ACP spawn，然后 `sessions_yield`（状态为 `yielded`），再重启 Gateway 两次；
  - 断言：只有一次完成轮次、只送达一次、没有重放、settle 失败 0 次、`subagent_runs` 里没有待结算项；
  - **在 2026.9.5 上失败**（多出 `:yield-1` 的 settle 重试，报 `owner changed before settlement`），在 11.13 上通过；
  - 独立评审三轮后通过。
- **线上验收**：05:02 在 `#rein-agent-test` 做了一次真实 Codex 委派，经 Chrome bridge 以 owner 身份发出。Nori 派发 Codex 后调用 `sessions_yield`，返回 `yielded`。05:04:40 结果只送达一次。run `ee458593` 已结算，没有待处理项。耗费约 0.92M token。05:00 那次首发被浏览器 agent 中止，原因是 Slack 提及选择器显示「not in channel」，没有发出任何消息。
- **线上验收之后的两次重启**：
  - `5562866` 部署，05:10:38；
  - `04f97da` 部署，05:20:07。

  两次都 HEALTHY，token 检查 OK，没有重复送达，`settle wake failed` 和 `owner changed` 都是 0。

**第 1、3 项**此前已完成：#284 和 #291。

**新问题**：#344。在 11.13 上，rein-router 会拒绝 ACP 父会话转发的后续回合和 continuation 审阅唤醒，每次运行在线程里贴出约 6 条「could not be sent」报错，不花 token。

Token 用量（本任务）：输入 304,655,645 / 缓存 302,177,664（输入子集）/ 输出 504,911 / 总计 305,160,556；截至 05:25 PST，不含最终回复。会话累计，从 11-30 18:22 PST #282 开始算起；统计范围为主线程加子 agent，来源是本地 Claude Code transcript；已包含 #308 中报告过的 210.66M。

## 2026-12-01（PST）· Slack task-loop 验证脚本中的失败取消顺序检查（#328 CI）

#328 的 CI 跟进（#296/#319），负责人 Claude Opus 5.5。**修复已推送到该 PR；未合并、未部署。**

CI 运行 46640716642 在一项检查上失败：失败取消场景的替代任务必须在旧后端轮次结算之后才启动。原因是验证脚本的竞态，不是插件缺陷。fixture 在接受替代任务的轮次刚结束时就把证据定稿；替代任务的原生后端启动可能晚几百毫秒才到，于是 `findIndex` 返回 -1，比较失败。

本地复现：6 次运行中 1 次（04:07–04:10 PST）。带时间戳的证据，以及确认时临时记录的 `waitForRun`，显示了以下顺序（从失败 run 启动起算，单位毫秒）：
- 后端取消在 1414；
- 后端结算在 2419；
- 模型的原生取消在 2531 返回，即它会等待清理结束；
- 确认用的 `rein_task change` 在 2741，此时 `agent.wait` 为 `status: error`、`stopReason: rpc`；
- 替代任务在 3178 被接受，后端在 3390 启动。

没有任何替代任务在结算前启动。

改动：fixture 现在等替代任务的原生启动之后再定稿证据，后端和工具事件都带时间戳。验证脚本固定 11.13 上观察到的结果，去掉了"两种结果都接受"的分支：
- 原生取消报告结算失败；
- 确认结果为 `cancelled`、已结算、允许替代；
- 替代任务存在；
- 旧轮次的结算按序号和时间戳都先于取消结果、确认和替代任务启动。

验证脚本还会打印该结果。插件代码未改动。

## 2026-12-01（PST）· OpenClaw 2026.11.13 上的 Slack task-loop 验证脚本（#319 第 2 项）与重启续跑上下文上限

#319 第 2 项，另含一项 #296 追加任务，负责人 Claude Opus 5.5。**PR #328 已开，base 为 `main`；未合并、未部署。** 第 1 项（#324）已于 03:52 PST 合并。

结论："original research delivery" 超时不是插件缺陷造成的。验证脚本里的脚本化模型读不懂 11.13 的模型输入：
- 宿主上下文以单独的 `OpenClaw runtime context:` 用户消息送来；
- 被拒的频道消息一到达就被保存，并与当前用户消息合并；
- 完成事件附带一条无标签的 `[Inter-session message]` 存根；
- 带工具调用的用户轮次结束后，11.13 会追问一次是否还有可推进的事（`openclaw.plan-completion-check`），对该追问的回复会取代本轮先前的回答。

解码器现在能处理这四种情况，脚本化模型也会针对追问复述回答。RunControl、continuation 和 task-loop 均未改动。

按 11.13 的模型取消流程移植的场景：
- **调研停止/变更与 ACP 变更。** `rein_task` 先返回 `cancellation_pending`/`model_cancel_required`。脚本化模型调用 `subagents`，参数为 `action: "cancel"` 和唯一的 `runId`，然后再次调用同一个 `rein_task` 动作。验证脚本核对真实的原生结果（`killed: true`）、已结算的确认和唯一的替代任务。其他会话的取消仍为 `forbidden`。
- **待定的 ACP 变更。** 该场景在取消之前停下，仍可证明待定的取消不会启动替代任务。取消由已结算的变更发出。原生取消会等待 ACP 清理结束；清理始终不结束时，该工具调用会一直阻塞。旧 run 的完成事件通常注入同一个人工轮次。验证脚本接受两种形式之一：单独的已取消报告，或带已取消/无结果状态的注入完成事件。
- **失败的 ACP 取消。** 后端拒绝取消，随后清理结束。原生返回 `Subagent execution settlement failed`，run 以已取消结束。只有观察到结算后才允许替代任务，验证脚本还核对它在旧后端轮次结算之后才启动。在 2026.9.5 上该场景仍以 `cancellation_failed` 结束。
- **部分证据。** 运行中的原生 run 没有进度摘要，因此部分证据改在已结算的变更上断言。
- **时序。** fixture 的每条消息都等会话空闲，并等自己的轮次跑完。经出站发送的回复保留所属请求。11.13 若因准备期间转向权限变化而拒收消息，此时没有任何内容被准入，允许重投一次。
- **被拒消息**会以历史形式留在该会话中，旁边附有宿主的拒绝提示。原有"不得成为当前请求"的断言不变，新增断言核对每处这类历史都附有拒绝提示。
- 该步骤已去掉 `continue-on-error`。

唤醒保护（#296 追加；按 01:22 PST 生效的负责人规则所做的决定）：11.13 会把被网关重启打断的 run 作为来源为 `restart` 的 `internal_system` 会话事件续跑一次（`src/gateway/session-restart-resume.ts`）。`wake-guard.mjs` 现在对它也施加 #291 的上下文上限，因为续跑起来的失控轮次同样应受上限约束。这只是增加拦截：该轮次不算后台唤醒，不获得准入或续跑权限。2026.9.5 的 `main-session-restart` 仍然放行。

#296 的后续问题，本 PR 未修复：11.13 可能把人工消息转入正在运行的完成通告或转发 run，而不是另起新 run。task-loop 验证脚本约 8 次运行中复现了 1 次。该 run 中的任务控制会被拒绝，因为它沿用通告的非人工准入。这样做是失败即关闭，但请求得不到处理。修复需要在工具调用时拿到被转入消息的请求人。

验证（03:02–03:16 PST，固定构建的 v2026.11.13，Node 24.16.0）：
- `pnpm check` 通过。
- `pnpm test`：共 1984 项，1952 通过，0 失败，32 跳过。
- 新增三项解码器测试和一项重启续跑唤醒保护测试。
- `pnpm verify:slack-task-loop` 用最终版 fixture 运行四次全部通过（03:14–03:15）。更早的 fixture 版本通过三次（03:02 一次、03:03 两次），并有两次（03:07、03:11）因上述转向竞态失败；fixture 现在会等这类竞态过去。
- `pnpm verify:plugin`、`pnpm verify:director-acp` 通过。
- `verify-acp-settlement.mjs --flow-store=sqlite` 和 `--flow-store=sqlite --slack-report-restart` 通过。
- `--reject-completion-thread` 仍因已记录的频道级投递缺口而失败。

已 rebase 到 #334 之后（04:34 PST）：#334 在 rein-router 里加的 restart-resume hold（优先级 300）和本 PR 在 rein-acp 里加的 wake 上下文上限（优先级 200），是针对同一种 `internal_system`/`restart` 轮次的两个独立 `before_agent_run` 闸门。OpenClaw 按优先级从高到低依次执行，遇到第一个拦截就停。被 hold 的会话由 hold 拦下；hold 消耗之后，上下文超大的续跑仍会被上限拦下。`tests/restart-resume-gates.test.mjs` 覆盖了这些情况，同时校验两个插件识别的是同一种轮次，以及注册的优先级和闸门顺序与源码一致。rebase 后的 head 会重新跑 CI。

## 2026-12-01（PST）· 纯文档合并不再构建和重启

#287（跟踪 #265），负责人 Claude Opus 5.5。**PR 已开；OCI 控制器安装和线上纯文档验收待完成，经 #265 协调线程安排。**

诊断（OCI 只读，12 月 1 日 02:05–02:25 PST）：
- 仓库逻辑正确，但服务器从未运行它。`/opt/nori-updater/nori-update.py` 是 11 月 6 日（#42）安装的版本，不含 11 月 14 日 `5dca520` 加入的 `documentation_only`。控制器独立于 checkout 安装，合并不会安装它；运行手册已写明此边界，但安装步骤从未执行。
- 11 月 30 日 18:26:31 PST 旧控制器构建 `7501adc`（相对 `f91b553` 只改三个 `docs/agent/**/*.md`），并在 18:28:51–18:28:57 PST 停止、启动 `nori-slack`。18:27:36 PST 的 `/tmp/qr281/run.sh` 在等待 `update.lock`，不是重启原因。
- 向线上浅克隆 `git fetch` 新 SHA 后，`merge-base --is-ancestor` 仍能证明快进，`--no-ff` 合并提交也可以；已用本地浅克隆复现。
- `nori-report` 失败（18:29:54 PST 起每分钟一次，至 02:22 PST 共 467 次）与文档判定无关：PR #283 正文 2000 个码点、2001 个 UTF-16 码元。报告器用 Python 切片截断，后端 zod `max(2000)` 按 JavaScript 长度计，因此持续 HTTP 400；后端在保存前拒绝，裁剪后重发安全。

改动：
- `deploy/nori-update.py`：每次发现新 main 打印 `{"decision": …}`，包含 mode（`documentation_sync` / `release`）、base、target、`runtimeRevision`、reason 与最多 10 个阻止快速同步的路径；`building` 状态保留 base、reason、paths。每次写状态时比较已安装控制器文件与部署 checkout 的 `deploy/` 副本，不一致时写入 `controllerDrift.stale`。
- `deploy/nori-report.py`：标题、正文摘要、提交摘要按 UTF-16 码元截断；排队报告超限时发送前裁剪一次。
- 运行手册 `auto-update-zh.md`、`updater-recovery-zh.md` 说明判定日志、漂移字段与截断规则。

验证（12 月 1 日 02:25 PST）：`python3 -B -m unittest discover -s tests/fixtures -p 'nori_*tests.py'` 共 90 项通过。新测试使用真实 Git 与浅克隆：纯文档 `--no-ff` 合并只同步，不构建、不停启服务、不发报告；含代码的合并构建并列出 `scripts/runtime.py`；未部署代码之后的文档合并仍构建；`vendor/openclaw` 指针变化构建；漂移会报告并在一致后消失。报告裁剪在 OCI 卡住的 `a60b6551` 上只读验证：正文降为 2000 码元，标题不变。

独立评审（Codex GPT-6.2 Astra High，12 月 1 日 02:36 PST）发现三处问题，均已在 02:40 PST 前修复：
- `diff.ignoreSubmodules=all` 或 `.gitmodules` 的 `ignore` 设置可能隐藏 `vendor/openclaw` 指针变化。差异现已加 `--ignore-submodules=none`。新测试让线上 checkout 停在旧 pin 并设置 `ignore = all`，再以 `--no-ff` 合并新 pin，要求构建；去掉该参数时测试失败。OCI 线上 checkout 无 ignore 设置（已只读确认）。
- 漂移检查只读取普通非符号链接文件，先比大小，读取量不超过已安装文件；该检查任何情况下都不会让状态写入失败，回滚途中也不会。
- 漂移结果区分 `stale`、`missing`（启用报告时 reporter 为必需文件）与 `unreadable`，`action` 分别为重新安装或人工检查；线上目录暂缺时不报告。
- 复查评审（02:39 PST）又发现两处，02:40 PST 修复（`d5a9139`）；第三次评审（Claude Opus 5.5 High，02:47 PST）确认两处修复正确，并按其测试建议改为在带超时的子进程中经 `controller_drift` 测试 FIFO 竞态，并直接断言读取上限：`lstat` 与 `open` 之间文件被换成 FIFO 可能阻塞，现以 `O_NOFOLLOW | O_NONBLOCK` 打开并校验描述符；必需的 reporter 两处都缺失，或存在不可读来源时，建议人工检查而非重新安装。
- 修复后 fixture 测试共 97 项通过，`node scripts/check.mjs` 通过。

合并后（12 月 1 日，PST）：#321 以 `2479f44` 合并，与 #334、#336 一起以 `bcd2fdf` 部署。这是旧控制器的最后一次完整部署，04:38:05 结束。
- **步骤 1（04:38:53）：** 持 `update.lock` 的 `flock` 安装 `nori-update.py`（`72e05a76…`）与 `nori-report.py`（`83c9df5d…`）到 `/opt/nori-updater`。安装前检查：无事务、status 为 `bcd2fdf` 的 `updated`、checkout 干净且位于 `bcd2fdf`、文件哈希与 git 一致。`nori_storage.py`、`nori-webhook.py` 本已一致。备份位于 `/opt/nori-updater/before-287-20261201/`；回滚在同一锁内重新安装这两个文件，无需重启。全程无重启（`nori-slack` PID 1838104 不变），`check-token-burn.sh 15` OK，0 token。首次尝试在做任何改动前停止：线上 checkout 是浅克隆，无法证明 `2479f44` 为祖先；脚本已改为校验精确 SHA 与文件哈希。
- **步骤 2：** 已安装控制器对线上 checkout 的 `controller_drift` 返回 `{}`（只读）。报告 `a60b6551` 于 04:39:53 送达；`bcd2fdf` 的报告 `af7b90b2` 同样因摘要 2001 码元（PR #334）卡住，于 04:39:55 送达。两份均在安装后报告器第一次运行时送达。
- **步骤 3：** 本记录本身就是线上纯文档合并验收。验收标准：journal 出现 `"decision": {"mode": "documentation_sync"}` 且状态为 `source_synced`，`nori-slack` 的 PID 与 `ActiveEnterTimestamp` 不变。结果记录在 #287 的后续说明中。

原计划：评审合并后，经协调线程同意且无活跃事务时，持 `update.lock` 备份 `/opt/nori-updater`，并从部署 checkout 安装 `nori-update.py`、`nori_storage.py`、`nori-report.py`；确认 `status.json` 无 `controllerDrift`，待发报告 `a60b6551` 送达。再做一次线上纯文档合并，确认 journal 出现 `"mode": "documentation_sync"` 且 `nori-slack` 未停止。#282 修复部署前保持 main 冻结。

## 2026-12-01（PST）· OpenClaw 2026.11.13 上排队的 Slack 后续消息（#319 第 1 项，#296 生产拦截）

#319 第 1 项和 #296 生产环境后续消息被拒问题，负责人 Claude Opus 5.5。**PR 已开，未合并、未部署。** #319 第 2 项（Slack task-loop 验证脚本）另开 PR。第 3 项（Bailian 探针）不在本次范围。

结论：issue 把 ACP 进度转发轮次（`trigger: "event"`、`internal_system`/`task`）当成了被拒的轮次，实际上它没有被拒。11.13 上这个转发来自 `startAcpSpawnParentStreamRelay`（`src/agents/subagents/spawn/acp-spawn-parent-stream.ts`），经 `enqueueSessionEvent({ source: "task" })` 发出。只有宿主代码能用这个来源，插件的会话事件一律被强制为 `plugin`。Director 原本就按只汇报处理这种轮次：`toolsAllow: []`，而且该轮次没有已准入的 run，任何工具调用都不会成功。这与 9.5 一致。真正被拒的是请求人的**下一条人工消息**：它在转发轮次运行时到达，11.13 把它排队，之后作为后续轮次运行。转向被以 `model-fallback-changed` 拒绝时也会这样，生产环境 02:39–02:44 PST 的情况就是这一种。在 11.13 网关上捕获的后续轮次 `before_agent_run` ctx：
- 不变：`trigger: "user"`，没有 `inputProvenance`，`senderId` 相同，`messageProvider`/`channel`/`accountId` 相同，`before_tool_call` 里的 `requester` 也相同；
- 变化：`chatId` 是会话键里的对端，已转小写并带 `:thread:<ts>`（例如 `cfixture1:thread:1000.001`），`channelContext` 里没有 `chat`。

因此 Slack 频道选择器拿不到原生频道 ID。结果：
- Director 拒绝了该轮次；
- task-loop 把它归为任务频道之外（"Task control requires a current trusted Slack request"）；
- continuation 没有把它登记为人工轮次（"A current authorized continuation turn is required"）。

改动：
- `normalizeQueuedSlackTurn`（`plugins/rein-acp/runtime.mjs`，从 task-loop 移来）把上述确切形态映射回配置的频道 ID。它只处理人工轮次（`trigger: "user"`，没有来源或来源为 `external_user`，Slack 提供方，配置的 agent 和账号），并且要求会话键恰好是 `agent:<agent>:slack:channel:<小写 id>[:thread:<ts>]`、已有的 `chat.id` 一致。它只确定频道：`authorize()` 仍会重新核验当前成员资格，`internal_system`/event 轮次从不改写。
- task-loop 和 continuation 现在对所有任务频道使用它（`normalizeQueuedTaskTurn`）；此前只覆盖附加的开发频道。Director 对其唯一频道使用它。
- `verify-director-acp` 改用原生 Slack 频道会话键，接受 11.13 `subagents list` 针对所接受 run 的返回形态，并从子 run 已结算的原生 lifecycle 事件读取其结束。11.13 不会把该 ACP 子任务的 `subagent_progress` `ended` 交给插件，也没有收到 `subagent_ended`。验证脚本还断言转发轮次没有发生工具调用。该 CI 步骤去掉了 `continue-on-error`。

依据有效期至 09:00 PST 的负责人规则所做的决定：转发轮次保留现有的只汇报准入，不另加子任务匹配规则。转发轮次本来就没有工具权限，这与 9.5 等同。收紧它只会给只汇报的进度消息多加拒绝提示，而且出问题的也不是它。

验证（02:43–02:53 PST，固定子模块构建的 OpenClaw v2026.11.13，Node 24.16.0，pnpm 12.15.0）：
- `pnpm check` 通过。`pnpm test`：共 1980 项，1948 通过，0 失败，32 跳过（原有的 native 模式跳过）。
- 新增测试：Director 排队后续消息，以及 task-loop、continuation 各一项回放所捕获 11.13 后续 ctx 的测试（原样被拒、规范化后准入、成员资格撤销后被拒、转发轮次从不改写）。
- `pnpm verify:plugin`、`pnpm verify:director-acp` 通过（开发过程中 `verify:director-acp` 还连续通过三次）。
- `verify-acp-settlement.mjs`：`--flow-store=sqlite` 和 `--flow-store=sqlite --slack-report-restart` 通过，`runControl: "native"`。默认模式按设计停止并提示 "This OpenClaw has no native Tasks; run with --flow-store=sqlite"。
- `pnpm verify:slack-task-loop` 在 11.13 上仍失败（#319 第 2 项，另开 PR），其 CI 步骤保留 `continue-on-error`。

待完成：部署，并用真实 Slack 验收"活动 run 期间发送第二条消息"；#319 第 2 项。

## 2026-11-30（PST）· 频道会话不再探查主机

#310（跟踪 #265，在 #275 第三次复测中发现），负责人 Claude Opus 5.5。**已部署，线上验收通过。** PR #312 于 12 月 1 日 03:26 PST 合并为 `85fd828`，03:29 PST 随 main `b83c323` 部署；见[验收证据](acceptance-evidence.md#channel-read-boundary--december-1-2026)。

原因：23:08 PST，`#rein-agent-test` 中一个无害的 Super Agent 请求（列出 2027 年 2 月的所有周一），让 `main` agent 在开始任务前先做了约 25 次 `exec`/`read`，用掉 2.39M token。它在 `/home/ubuntu` 中 grep 上一个测试线程的 ts，读取 `plugins/rein-acp/continuation.mjs`，列出 `runtime/openclaw/state`，并把生产状态库复制到 `/tmp` 查询（副本已由主线程粉碎）。非开发 Slack 频道绑定到 `main`，其配置为 `sandbox.mode: off`、`full` 工具档和网关 `exec`，因此没有任何拦截。凭据扫描未在任何对话记录中发现凭据值。

变更：
- 指引：受信 Slack 运维模板、`nori-task-loop` skill 和 `workspace/AGENTS.md` 现在要求：授权检查或工具拒绝调用时，直接把给出的原因告诉用户，不要用 exec 或 read 去查代码或日志（主线程在 #296 验收失控后提出：被拒绝后约 50 次工具调用、5M token 翻生产代码）；并要求只做所请求的任务；除非运维人员在开发频道明确要求诊断，不得搜索主机，也不得读取 Nori 的运行状态、会话数据库、日志、凭据或插件源码。
- 边界（owner 于 2026-11-30 PST 决定豁免开发频道和运维主会话）：`rein-host-guard` 新增可选 `readProtection`。在豁免会话键之外，它拒绝文件工具、`apply_patch` 以及 `exec`/`process`/`terminal` 参数中指向受保护运行状态、凭据或插件源码的调用，并拒绝对其上级目录的递归遍历。完整策略、局限和 v2026.11.13 核对见[主机权限手册](../runbooks/trusted-slack-host-access-zh.md#频道读取边界运行状态与凭据)。

验证：
- `tests/host-guard-read.test.mjs`（80 项）用合成路径重放事故命令，并覆盖变体（通配符、花括号、引号、git、环境变量打印）、已存在的项目目录、允许的 skill 命令、豁免与默认拒绝的会话键，以及仅拦截删除的旧模式。`tests/trusted-slack-guidance.test.mjs` 固定新指引。
- 独立 Claude Opus 5.5 High 评审共九轮（2026-11-30 至 2026-12-01 PST）：每轮发现的问题（项目目录与 git 写操作误拦、通配符/花括号/引号/git/环境变量绕过、大脚本下的正则回溯与内存或耗时暴涨、部署文档准确性）均已修复并补测试。`tests/host-guard-read.test.mjs` 含这些输入的耗时测试（CI 运行器上限放宽为 4 倍，深层工作目录用例在 CI 上约比笔记本慢五倍）；评审方的 1 MB 基准集（重复与不同参数、深层相对路径、四种写法下的花括号组、cd 与 git -C 链、深或超长工作目录）中单次 hook 调用最慢不超过 0.2 秒；在真实 13 至 117 级工作目录下处理 1 MB 不同的深层 `rm`、`cat` 或 `git -C` 参数，也不超过 0.65 秒、约 60 MB 堆增长；相对路径预算按路径长度计费，第九轮评审在模拟 Linux 文件系统中测得 4,000 字符工作目录也不超过约 0.35 秒（Apple M 系列笔记本测得，生产 CPU 可能更慢）。
- OCI 只读演练：在真实检出路径上只评估护栏模块、不执行任何命令；事故命令全部拒绝，skill 脚本、媒体搜索、`git status`/`commit`/`push` 及开发频道豁免均放行。
- 本地全量测试：相对 `21ae978` 无新增失败；本地 61 项失败在两棵树上相同，均因上游未构建或缺少依赖包。CI 会在构建好的上游上跑全量测试。

线上配置（12 月 1 日 PST，持更新器锁）：03:35:20 加入 `readProtection`（经原生 `config validate` 校验，以插件替换方式热加载）；03:36:03 安装 Slack 指引（只改变 `*` 和开发频道的提示词）。无需重启网关。待办：PR #335 将 `workspace/AGENTS.md` 压回 OpenClaw 2 万字符的 bootstrap 上限以内；新增内容曾使其达到 20,229 字符，受信 Slack 一节末尾被截断。

## 2026-12-01（PST）· 频道成员可停止所在 thread 的运行

#309（跟踪 #265，第三次 #275 复测中发现），负责人 Claude Opus 5.5。**已部署，线上验收通过。** PR #313 新增可选插件 `rein-run-stop`，由协调者于 03:06:38 PST 合并为 `3113604`，更新器于 03:09 PST 在 v2026.11.13 上部署。03:12:27 PST 在 `update.lock` 内写入线上配置启用（热加载，未重启）。线上验收中，测试账号发出 `@Nori stop` 后 2.1 秒运行被中止，之后没有任何模型调用。详见[验收证据](acceptance-evidence.md#participant-stop-on-rein-run-stop--december-1-2026)。上游报告：openclaw/openclaw#209882。详见 [run stop](../reference/run-stop.md)。

原因：11-30 23:10:56 PST，测试账号在 `#rein-agent-test` 运行中的 thread 里发送 "@Nori stop"。OpenClaw 会去掉 mention 并识别出停止词，但原生快速中止只对 `commands.allowFrom` 中的发送者生效。线上该列表只有所有者，于是这条消息被当作普通消息处理，排在运行之后：运行又调用了约 25 次工具，并触发 token 消耗 ALERT；23:14:19 PST 才得到答复。Rein Router participation 和受信频道处理都不涉及。v2026.11.13 保留了同样的限制。放宽 `commands.allowFrom` 会同时授予 `/model`、`/export-session`、`/subagents` 等命令，因此没有采用。

改动：`before_dispatch` hook 处理群组和频道 thread 中已准入成员发出的原生停止词，全程不发起模型调用：
- 取消该会话未结束的 `subagent`/`acp` 任务；
- 回复“⚙️ Stopping the current run.”；
- 在这条确认发出后（或 1 秒兜底后），通过 `abortAgentHarnessRun` 中止该会话正在进行的运行。运行进行中时，原生派发会把停止消息自身的回复绑定到那次运行的中止信号上，所以要等确认发出。

所有者仍走原生快速中止；私信不在处理范围内。

验证：
- `tests/run-stop.test.mjs` 及其原生 fixture，基于 OpenClaw 真实的 `dispatchReplyFromConfig`：
  - 不启用插件时复现 #309。
  - 所有者原生中止耗时 3–9 ms。
  - 成员发送 `stop`、`停止`、`Stop!`、`please stop` 均在约 1 秒内中止，没有 worker 调用，确认消息送达；任务读取耗时 600 ms 时也是如此。
  - 私信中的停止词和非停止词文本仍交给原生流程。
- 本地完整测试基于已构建的上游 `4a11f89e`：1746 项，1740 通过，0 失败。`scripts/check.mjs` 通过。
- 真实加载器注册了 `before_dispatch`（优先级 1000）和 `message_sent`。
- 独立 Opus 5.5 High 评审提出 2 个高、3 个中等级问题，均已在 PR #313 合并前修复。

剩余事项：
- 11.13 上插件无法取消从该 thread 启动的子 agent（`api.runtime.tasks` 已移除），仍可由所有者的原生停止覆盖。上游 openclaw/openclaw#209882 可让成员以原生方式停止。
- 原生 fixture 已可在 2026.9.5 和 v2026.11.13 上运行。

## 2026-12-01（PST）· 无原生 Tasks 时的原生 RunControl

#296 PR-3（跟踪 #265），负责人 Claude Opus 5.5。**PR 已开；部署和 OpenClaw 版本升级（#295）待完成。** 基于 PR-1 的适配层和 PR-2 的 sqlite FlowStore。在 2026.9.5（有原生 Tasks）上行为不变。

改动：OpenClaw v2026.11.5 移除了 `api.runtime.tasks` 和 `system.requestHeartbeat`。没有原生 Tasks 时，task-loop 准入、`rein_task` 和 `rein_continuation` 里的 RunControl 调用会抛 TypeError。现在 `index.ts` 按功能检测 `api.runtime.tasks`，缺失时选用原生 RunControl：
- spawn 台账（`continuation.sqlite` 中的 `spawns` 表）从 `after_tool_call` 记录被接受的 `sessions_spawn` 回执；
- 运行状态来自 `subagent.waitForRun` 和已结算的 lifecycle 事件，映射保守；第一次观察到的终态会保存下来；
- `cancel()` 不抛错，返回 `model_cancel_required`。Flow 保持 `cancellation_pending`，由模型用原生 `subagents` 工具（`action: "cancel"`、`runId`）取消。停止待定期间，`before_tool_call` 只放行这一个 run。这是负责人已同意的能力降级；插件取消 API 已在 openclaw/openclaw#209813 提出；
- `plugin` 来源的会话事件唤醒与 `background-task` 同等准入，#291 的唤醒保护也覆盖它。
本 PR 还包括：sqlite 导入时被 SQLite 拒绝的行计为格式错误，不再中止整次导入；owner 列表为空时导入日志改为警告；验证脚本和 fixture 按功能检测原生 Tasks。细节和已知差异见[任务续跑](../reference/task-continuation.md#native-runcontrol-without-native-tasks)。

验证（11 月 30 日 23:55 至 12 月 1 日 00:15 PST，9.5 基于已构建的上游 `4a11f89e`）：
- 本地完整测试：1903 通过，0 失败，40 跳过（已有的 8 项跳过，加上下面原生模式的 32 项跳过）。`pnpm check` 通过。没有修改任何现有测试断言。
- `tests/run-control-native.test.mjs`（新增，11 项）：台账跨重启保留、owner 隔离、`waitForRun` 映射、早到的 lifecycle 事件、不抛错的 cancel、continuation 与 task-loop 中只放行指定 runId、`rein_task` stop/change、`plugin` 来源准入，以及无 `api.runtime.tasks` 时的插件选择。
- `tests/task-continuation-native.test.mjs` 在 sqlite 加原生 RunControl 上跑整套 continuation 测试：55 通过，32 跳过，每项都写明原因。其中 30 项依赖只有 9.5 才有的事实（任务记录、插件取消、与 run id 不同的 task id、注入到 Tasks 绑定中的竞态），2 项是已有的 sqlite 投影跳过。
- `node scripts/verify-acp-settlement.mjs` 在 9.5 上七种模式都通过：默认、`--flow-store=sqlite`、`--slack-report-restart`、sqlite + 重启、`--flow-store=import --slack-report-restart`、`--blocked-artifact`、sqlite + blocked。当晚第一次默认模式运行在其他测试争用 CPU 时失败过一次，只输出了 Node 结尾信息；之后两次重跑都通过。
- `pnpm verify:plugin`、`pnpm verify:slack-task-loop`、`pnpm verify:director-acp` 在真实固定版本 gateway 上通过。

真实 v2026.11.13（在 scratch 目录检出 tag `v2026.11.13`，commit `4325eea`，pnpm 12.15.0；仓库的固定版本和子模块均未改动）：
- 设置 `REIN_TEST_OPENCLAW` 后，`verify-acp-settlement.mjs` 以 `runControl: "native"` 在 `--flow-store=sqlite`、`--flow-store=sqlite --slack-report-restart`、`--flow-store=sqlite --blocked-artifact` 三种模式下通过：结算来源 `native_acp_lifecycle`，子任务只执行一次，#275 的 Slack 回执跨两次 gateway 启动恢复。#295 负责的配置行（`agents.defaults.heartbeat`、`allowPromptInjection` → `allowPromptModification`）只在本地副本中修改。
- 真实 11.13 上已结束 ACP 运行的 `agent.wait`：`{status: "ok", stopReason: "end_turn", endedAt, terminalReply}`，没有 liveness 字段。
- 真实的 `rein-acp` 入口由 11.13 的 `plugins inspect --runtime` 加载：已导入，两个工具和全部十个 hook 都已注册，无诊断信息。
- 已知的 11.13 差异：像 "Permission denied" 这样的 ACP 回复现在以正常的 `ok` 结束。9.5 会在任务记录上把它归为 blocked。现在只剩审阅者的判断，验证脚本按后端分别断言。

评审修复（12 月 1 日 00:14–00:25 PST，#307 合并后已 rebase 到 main）：
- **插件唤醒只认我们自己发出的唤醒。** 11.13 把所有插件会话事件都标为 `plugin`，包括 Slack 按钮点击和弹窗。Waker 会把它发出的每次唤醒记录 5 分钟，`plugin` 轮次只有消耗掉一条这样的记录，才算原生唤醒。continuation、task-loop（两处）和唤醒保护都按此判断，`background-task` 不变。
- **9.5 下启动的运行。** 在原生后端上，钉住旧 Task id 的 ACP attempt 改按 run id 解析；台账中没有对应行时，用该 attempt 自己保存的回执补录台账。参考文档增加了切换步骤：升级固定版本前，先让未结束的 Flow 完成或将其停止。
- **对已结束运行调用 `rein_task`。** stop/change 不再对已结束的运行反复要求取消。在 9.5 上，同一轮第二次 `change` 仍被拒绝。
- **截止后的退出。** 若停止请求对应的运行没有 `agent.wait` 记录，Flow 会在截止时间 15 分钟后以 `outcome_unknown` 结束。
- **状态映射与 lifecycle。** `ok` 且 liveness 为 abandoned 映射为 `failed`；stop reason 为 `restart` 映射为 `cancelled`。lifecycle 事件先暂存，再写入台账。
- **Codex 评审意见。** 在原生后端上，带结束时间的运行超时现在可以结算；没有结束时间的 wait 截止仍不算结算。lifecycle 事件只有在其携带的每个身份都与台账中的运行、子会话和 owner 一致时才写入台账，在回执之前暂存的事件也一样。
- **分发外层。** 11.13 把 Tool Search 的分发工具从 `tool_call` 改名为 `dispatch_action`。新增的无依赖模块 `plugins/rein-acp/tool-envelope.mjs` 让 continuation 和 task-loop 同时支持这两个名称。
- **测试。**
  - 原生模式测试现在从测试套件的任务记录读取状态，结算则使用各测试自己的 wait：63 通过、24 跳过，另有 8 项不再跳过（包括两项 `read_review_file` 权限测试）。
  - `tests/run-control-native.test.mjs`：17 项；`tests/tool-envelope.test.mjs`：3 项。
- **修复后的验证。**
  - 9.5：`pnpm check` 通过；`pnpm test` 1920 通过、0 失败、32 跳过；`verify:plugin`、`verify:slack-task-loop`、`verify:director-acp` 通过；`verify-acp-settlement` 在同样的七种模式下通过。
  - 11.13：settlement 验证在 sqlite、sqlite+重启、sqlite+blocked 三种模式下再次通过，真实入口加载无诊断信息。

未在 11.13 上验证：在真实 gateway 上由模型执行的取消和真实的 Slack 交互轮次（只有单元测试覆盖），以及 `verify:plugin`、`verify:slack-task-loop`、`verify:director-acp`（受 #295 的配置项和 `plugin-sdk/discord` 问题阻塞）。`task_runs` 不存在时，`verify-slack-task-loop.mjs` 改读 spawn 台账。它的脚本化模型仍假定由插件取消，因此在 11.13 上 stop/change 步骤需要增加一步 `subagents` 取消。

剩余事项：#295 升级固定版本后做线上验收，其中包括一次由模型完成取消的真实停止。把 slack-task-loop 场景的 stop/change 步骤移植到模型取消流程。

## 2026-11-30（PST）· continuation 改用插件自有的 sqlite FlowStore

#296 PR-2（跟踪 #265），负责人 Claude Opus 5.5。**12-01 00:01 PST 合并为 `24b5ca6`，00:04 PST 部署。00:08–00:15 PST 完成线上切换（`storage: "sqlite"`），验收通过；**详见[验收证据](acceptance-evidence.md#continuation-on-the-plugin-sqlite-flowstore--december-1-2026)。基于 PR-1 的适配层。

改动：设置 `continuation.storage: "sqlite"` 后，continuation 的 Flow 通过公开的 `sqlite-runtime` worker 存进 `<stateDir>/rein-acp/continuation.sqlite`。存储自带 `revision` 列，在同一个 `BEGIN IMMEDIATE` 事务里做比较和写入。字段规则、列表顺序和终态 Flow 的 7 天保留期都与原生 TaskFlow 一致。第一次操作前，它会把现有的原生 continuation Flow 导入一次，保留 `flowId`、`revision` 和 `stateJson`。导入对原生 TaskFlow 只读，并由一条标记行保证只做一次。默认值仍是 `"taskflow"`，所以仅合并不会改变线上行为。细节、回滚和限制见[任务续跑](../reference/task-continuation.md#plugin-owned-sqlite-flowstore)。

验证（21:50 PST，基于已构建的上游 `4a11f89e`）：
- 本地完整测试：1835 通过，0 失败，8 跳过（已 rebase 到 #303 之后）。`pnpm check` 通过。
- `tests/task-continuation-sqlite.test.mjs` 在 sqlite 存储上跑整套 continuation 测试：83 通过，2 跳过（只涉及原生 run 投影的关联）。有一条断言在 sqlite 模式下接受 `not_found`：Flow 被移到别的 owner 时，按 owner 隔离的存储会这样报告。
- `tests/flow-store-sqlite.test.mjs`（真实 worker）覆盖：
  - 共用的 FlowStore 契约；
  - 与原生一致的字段规则、来源字段规范化和顺序；
  - 10 个并发写入只有一个成功。两个存储实例共用 SDK 的同一个 worker 连接，所以另有一项测试从第二个连接持有写锁，确认写入会等待；
  - 重启、过期和清理；
  - 精确、只读、幂等并跳过格式错误行的导入；
  - 导入失败时记录日志并重试；
  - 原生 TaskFlow 不可用时给出警告；
  - 不安全路径。
- `tests/rein-acp-flow-store-selection.test.mjs` 加载真实插件入口：默认值和 `taskflow` 不会打开数据库；`sqlite` 打开数据库并只导入一次；非法取值在注册时被拒绝。
- `node scripts/verify-acp-settlement.mjs` 在真实固定版本 gateway 上五种模式都通过：
  - 原生 TaskFlow；
  - `--flow-store=sqlite`；
  - `--flow-store=sqlite --slack-report-restart`（#275 回执跨两次 gateway 启动恢复）；
  - `--flow-store=sqlite --blocked-artifact`；
  - `--flow-store=import --slack-report-restart`：在原生 TaskFlow 上处于等待状态的 Flow 被导入（`imported: 1`），并在 sqlite 中按导入时的 revision 完成了 Slack 报告。`pnpm verify:plugin`、`verify:slack-task-loop`、`verify:director-acp` 通过。

线上状态：自 12-01 00:09 PST 起生产环境使用 `continuation.storage: "sqlite"`。共导入 13 个原生 Flow，与原生 `flow_runs` 中 continuation controller 的行数一致。剩余事项：不依赖原生 Tasks 的 run 控制（PR #314），以及升级 OpenClaw pin。

## 2026-11-30（PST）· continuation 的 FlowStore、Waker、RunControl 适配层

#296 PR-1（跟踪 #265，排序依据 #295 第 9 节），负责人 Claude Opus 5.5。**23:50 PST 合并为 #300（`997ba60`），随下一批部署；行为不变。** 上游 OpenClaw 在我们的 2026.9.5 pin 之后删除了插件 Tasks/TaskFlow 运行时，所以升级 pin 之前 continuation 必须先迁出。这是第一步，行为不变。

改动：`rein_continuation` 和 `rein_task` 改为只通过 `plugins/rein-acp` 里的三个适配层访问宿主：`flow-store.mjs`（按 owner 限定范围的 Flow 创建、读取、列出，带 compare-and-set 的 `apply`，以及 `linkRun`）、`waker.mjs`（唤醒 owner）、`run-control.mjs`（原生 run 的 resolve/get/cancel 和 `waitForRun`）。目前的后端就是现在在用的原生实现。Waker 每次调用时检测宿主能力：存在 `requestHeartbeat`（2026.9.5）时用 `enqueueSystemEvent` + `requestHeartbeat`，否则用 `enqueueSessionEvent`。详见[任务续跑](../reference/task-continuation.md#storage-wake-and-run-control-adapters)。

验证（21:33 PST，基于已构建的上游 `4a11f89e`）：
- 本地完整测试：1737 通过，0 失败，6 跳过（已 rebase 到 #303 之后）。`pnpm check` 通过。现有测试断言一处未改。
- 新增 `tests/continuation-adapters.test.mjs`：FlowStore 契约（owner 隔离、revision 冲突、不支持的状态）、原生调用逐字转发、Waker 双向功能检测及 session event 被拒时记日志、RunControl 的 owner 绑定，以及在只有 session event 的宿主上、完全经由适配层的重启恢复（#282）。
- `pnpm verify:plugin`、`pnpm verify:slack-task-loop`、`pnpm verify:director-acp` 和 `node scripts/verify-acp-settlement.mjs` 在真实固定版本 gateway 上通过。

剩余事项：PR-2 增加插件自有的 sqlite FlowStore，并一次性导入原生 `flow_runs`，然后在 2026.9.5 上做线上切换和验收。owner 已同意的取消能力降级（记录停止意图，由模型调用原生 `subagents cancel <runId>`）随原生 RunControl 后端一起实现。

## 2026-11-30（PST）· 重启唤醒烧 token

#282（跟踪 #265），负责人 Claude Opus 5.5。**重启唤醒烧 token 已修复并验证；一项验收转到 #296。** 每次网关重启都会重新叫醒陈旧的 Slack 会话，每轮约 39 万提示 token：11-30（UTC）唤醒共用 41.15M token。根因有两个：
- **(a) 我们的 `rein-acp` continuation `gatewayStart`**：每次启动都会叫醒所有 waiting Flow 的 owner，以及所有带 report 的已终结 Flow 的 owner。
- **(b) OpenClaw 2026.9.5 的核心 bug**：ACP `sessions_spawn` 之后，同一轮再调用 `sessions_yield`，run 会进入 requester-yield batch，永远无法结算（`owner changed before settlement`）。卡死的 8 个 Codex run 全都是这种情况，没有 yield 的 10 个都正常结算。上游 v2026.9.7 已修复（openclaw#159179），见 #285。

**运维处理：**
- 18:12：主线程按 owner 指示停网关、删掉 8 行卡死的 `subagent_runs`，再重启，未备份。
- 两个陈旧的 waiting Flow 已用原生 `tasks flow cancel` 取消，`tasks audit` 为 0 条发现。
- 18:12 那次重启，以及 18:28 一次纯文档推送触发的部署，仍分别花了约 4.95M 和约 2.55M 唤醒 token。

**PR #284**（`49d285d`，19:09 部署）：已终结的 Flow 在网关启动时永不唤醒；waiting Flow 最多唤醒一次，超过截止时间 24 小时后不再唤醒。两轮独立评审通过，CI 7/7。部署重启（19:08）和手动重启（19:15）后，唤醒轮次、模型调用、settle 失败均为 0。

**PR #291**（`df0a398`，22:35 部署）：router 新增 host 级 `contextTokens` 上限，作用于每个 `rein-magpie` 模型；rein-acp 新增 opt-in 拦截，针对控制 agent 中只查状态的后台唤醒。两轮评审通过，CI 7/7。22:36 在 updater 锁内改了线上配置，备份在 `config-backups/wake-282-20261201T063607Z`，正好改了 12 个键：10 个模型和 router 的 `contextTokens` 设为 200000，`wakeContextLimitTokens` 设为 190000。22:37 和 22:43 两次重启都是 0 唤醒、0 调用、0 settle 失败、0 次拦截。`check-token-burn.sh 15` 返回 OK，`check-wake-282.sh` 返回 HEALTHY。

**未完成：**
- **ACP 完成通知结算（第 2 项）**：PR #289（关闭 ACP 完成通知的过渡方案）已按 owner 决定关闭。端到端 `verify:slack-task-loop` 显示，它会丢掉已取消/旧范围标注和托管公告的工具限制。根本修复是 #296：先把 continuation 迁出 TaskFlow，再把 pin 升级到 v2026.9.7 之后，设计见 #296。在此之前若再发生，由 #282 告警发现，按停机、删除、重启处理；#291 限制单次成本。
- **上游**：上游已修复，未提 issue。
- **另行跟进**：纯文档推送到 `main` 也会触发部署和网关重启。

Token 用量（本任务）：输入 210,263,343 / 缓存 208,835,842（输入子集）/ 输出 394,569 / 总计 210,657,912；截至 22:50 PST，不含最终回复。统计范围：主线程加 7 个评审和调研子 agent，来源是本地 Claude Code transcript。

## 2026-11-30（PST）· Gemini 超长工具调用 ID 与单轮预算

#292（跟踪 #265，在 #275 验收中发现），负责人 Claude Opus 5.5。**已部署，线上验收通过。** PR #294 经 CI 全绿和独立评审后，于 20:39:53 PST squash 合并为 `4a15a78`。评审发现三处问题，均在合并前修复并补了测试。更新器在 20:42:19 PST 重启 nori-slack 一次完成部署。上游报告：openclaw/openclaw#209776。详见[验收证据](acceptance-evidence.md#gemini-tool-call-ids-and-per-run-budget--november-30-2026)。

原因：Magpie 把 Gemini 3 的 thought signature 放进每个工具调用 ID（`<id>__ts<n>__<signature>`），11-30 当天长 3,230–8,238 字符。经紧凑 `tool_call` 调用工具时，OpenClaw 把调用 ID 作为 `parentToolCallId` 传下去，而嵌套工具活动记录限制该字段最长 1,024 字符。嵌套工具已经执行，记录结果时却报 `too_big`，模型因此看到失败。19:47 PST 那轮验收里，模型接着用 58 次不同的 `exec` 去“排查”，这一轮用掉 7.95M token。OpenClaw 自带的循环检测拦不住这种情况。

改动：rein-router 的 provider 包装层把超过 64 字符的工具调用 ID 替换为 37 字符、只含字母数字的别名再交给 OpenClaw，下一次请求时换回原 ID。OpenClaw 的重放清洗不会改动这个别名，所以 Magpie 能拿回签名；以前这一步会把带签名的 ID 截到 40 字符，Gemini 从未收到过自己的签名。同时新增单轮预算，默认上限：80 次工具调用、4M prompt token、工具 schema 报错后再允许 6 次工具调用。触发后模型还有一次调用用来答复用户，之后的调用由本地直接回复，不再发给 Magpie。细节和默认值依据见[统一订阅接入](../reference/unified-subscription-access.md#tool-call-ids-and-per-run-budget)。

验证：
- 本地完整测试：1714 通过，0 失败，基于已构建的上游 `4a11f89e`。`scripts/check.mjs` 通过。
- `tests/router-tool-call-id-native.test.mjs` 用锁定版本的 OpenAI-completions 传输层连本地回环假 Magpie。签名长 8,200 字符时，未加别名的 ID 在 OpenClaw 自己的嵌套活动 schema 中复现线上的 `too_big … parentToolCallId` 报错；别名可以通过，下一次请求带回的是带签名的原 ID。
- `tests/router-tool-call-guard.test.mjs` 重放 11-30 的模式：一次 schema 报错后反复 `exec`。预算再放行 6 次工具调用和 1 次模型调用，随后用本地回复结束这一轮。测试同时覆盖工具调用上限、token 上限、按 agent 覆盖、辅助补全，以及 Router Console 发布时保留 `runBudget`。

线上配置（20:59:40 PST，更新器锁内）：开启 `tools.loopDetection.enabled: true`，并为 `nori-development` 设置 `runBudget` 覆盖（160 次调用、8M token）。两项都通过了原生 `config validate`，于 20:59:55 PST 热加载生效，没有重启。这次插件重载等了 5 秒后，强制结束了一个仍在运行的 `rein-partnership` 调用。

剩余事项：#275 的 Super Agent 验收可以在 Gemini 路由上继续。

## 2026-11-30（PST）· 额度用尽不再把一轮对话卡在同一模型上

#281（跟踪 #265），负责人 Claude Opus 5.5。**已部署，线上验收通过。** PR #286 经独立评审、CI 全绿后，于 19:24:36 PST squash 合并为 `0c1507e`，是 #284 解冻后的第一个合并。更新器在 19:27:06 PST 重启 nori-slack 一次完成部署；详见[验收证据](acceptance-evidence.md#quota-exhaustion-fails-fast--november-30-2026)。

原因：某个成员额度用尽后，Magpie 返回 429，`Retry-After` 设为它自己休息结束的时间。百炼的报错是 "token-plan 1-month quota has been exhausted"，rein-router 的包含额度规则和 OpenClaw 的长窗口规则都没匹配上。没有配置模型回退时，OpenClaw 会原地等这个时长再重试同一模型（11-30 下午 PST 是 28–49 分钟），直到 630 秒的 lane 超时。之后的对话都没有回复：网关日志里第一次 `command_lane_task_timeout` 出现在 14:31:52 PST，#281 把故障记为约 14:42 PST 开始。

改动：`plugins/rein-router/quota.mjs` 识别 Token Plan 额度用尽。其他 429 只要 `Retry-After` 超过 60 秒，或者带有 Magpie 的额度休息标注但没有 `Retry-After`，也标为用量限制窗口。这样 OpenClaw 不再原地等待，直接走 Router 的 `fallbackRoutes`；没有配置回退时，几秒内给出归一化后的提示。短时限流、402，以及带有 OpenClaw 计费特征的报错都保持原生处理；计费这一类另有上游计费语料测试兜底。路由归属以及 #280 何时回滚，见[统一订阅接入](../reference/unified-subscription-access.md#route-ownership-and-quota-exhaustion)。

验证：
- 本地完整测试：1679 通过，0 失败，基于已构建的上游 `4a11f89e`。`scripts/check.mjs` 通过。
- `tests/subscription-quota-native.test.mjs` 用锁定版本的 OpenClaw 分类器和重试控制器来跑。把 11-30 的线上报错原样输入，未修复时复现 `delayMs=2969000`；修复后不到 1 秒就拒绝重试，配不配回退都一样。2 秒的短时限流仍在 2000 ms 后重试。
- OCI 线上探测（18:33 PST）：在更新器锁内进行，临时 Magpie key 只开放 `bailian-token-plan/deepseek-v4.1-flash`，用完已删除，key 列表与备份一致。OpenClaw 自带的传输层从线上 Magpie 拿到 429，用时 653 ms，`Retry-After: 912416 seconds`（到 12-11 08:00 PST）。未修复时控制器会等 912416000 ms；修复后 0 ms 拒绝重试，原因为 `rate_limit`。

剩余事项：#280 临时改路由（`general`、`research`）要等 Token Plan 重置（2026-12-11 08:00 PST）且百炼线上回复成功后再回滚，或等 owner 批准一条 `fallbackRoutes` 回退。回滚由 #281 负责。

## 2026-12-01 · 模型目录刷新：quick 用 Gemini 3.8 Flash，code 用 GPT 6.2

Issue #280（跟踪 #265），负责人 Claude Opus 5.5。仓库 owner 于 12 月 1 日 01:33 UTC 决定路由由 Magpie 负责，所以本任务不加 OpenClaw fallback。额度用尽的处理、Magpie 切换和临时切换的回退都移到了 #281。本条只记录模型目录刷新。更早的临时切换（01:36–01:54 UTC：`general`、`research`、`quick` 改为 Gemini 3.8 Flash，`nori-community` 临时允许付费，`director-control` 改为 `rein-magpie/general`）以及当时的 Slack、Lark 验证，记录在 [#280 临时切换评论](https://github.com/rein-protocol-foundation/nori-agent/issues/280)。

**线上改动，热加载生效，没有重启。** 更新器锁从 02:20:33 持有到 02:22:58 UTC。备份在 `/var/lib/nori-updater/config-backups/model-refresh-280-20261201T022033Z/`。
- Magpie 重新拉取了 OpenAI 目录（原为 10-29，现 59 个模型）和 Google 目录（原为 10-27，现 34 个模型）。
- OpenAI 现在开放 `gpt-6.2-astra` 和 `gpt-6.2-sol`，替换 `gpt-6-astra` 和 `gpt-6.1-sol`。
- `code` → `openai/gpt-6.2-astra` high；OpenAI 的使用范围仍是 `development-complex-coding`。
- `quick` 保持 `google/models/gemini-3.8-flash` high。它是在临时切换时改的，但这是 owner 的长期选择，不在回退范围内。
- `general` 和 `research` 没有改动，仍是临时切换的 Gemini 3.8 Flash。
- 网关在 02:21:16 和 02:22:18 UTC 两次热加载；`NRestarts=0`。

**验证。**
- 用 router key 查 `/v1/models`，列出的正好是百炼 `deepseek-v4.1-flash`、`qwen3.8-flash`，`google/models/gemini-3.8-flash`，`openai/gpt-6.2-astra` 和 `openai/gpt-6.2-sol`。
- `gpt-6.2-astra`、`gpt-6.2-sol`、Gemini 3.8 Flash 各发一次小请求，都返回 200，`X-Magpie-Model` 与请求的模型一致。
- Slack `#rein-agent-test`：02:23:02 的 `[验收测试 #280]` 提及在 02:23:20 收到回复。网关日志依次是 `model overridden to general` 和 `google/models/gemini-3.8-flash:high status=200`。
- 会话存储里没有引用已删除目录路由的记录。
- 没有发 Lark 提及：Lark 用的是同一份 router 配置，而且它的 Gemini 路径在 01:54 UTC 已验证通过。

**本条未覆盖。** fallback 验收（百炼返回 429 时仍能回复）由 #281 负责。2026-12-11 16:00 UTC 额度重置后，把 `general` 和 `research` 改回百炼，也由 #281 负责。示例配置 `config/subscription-router.example.json` 是合成样例，没有改动；它的 `fallbackRoutes: []` 与线上策略一致。Magpie 里遗留的 caller key「Nori restricted-model validation」仍列着已删除的模型，现在不对应任何可用模型。[线上路由与刷新步骤](../reference/unified-subscription-access.md#live-oci-route-layout-and-model-refresh)

## 2026-11-30 · Lark 内部开发群合并（未开启 opt-in）

PR #255（跟踪 #265），由 Claude Opus 5.5 rebase 并合并。分支 rebase 到 `5a4f8be`，合成一个提交（`0811a6b`）。#266、#268、#270 删除的内容没有恢复。独立 Claude 评审通过，没有阻塞问题；它提出的 6 条加固建议只在开启 opt-in 后才有影响，记在 #278。合并前在 OCI 上用 PR 的 router 代码只读加载线上网关配置：校验通过，`assertRuntimeConfig` 通过，router 可以正常创建。`larkDevelopmentGroup` 未设置时，Lark 工具钩子不起作用，也不读取 host 配置。线上配置不需要修改。`node scripts/check.mjs` 和全部 7 项 CI 都通过。PR #255 于 22:04 UTC 合并为 `a7b586b`（用 `--admin`，依单维护者例外）。22:07:49 UTC 部署完成；网关 ready，`rein-router` 已加载，两个 Lark 账号和 Slack 都重连了。

**部署后冒烟：路由正常，回复被上游拦住。** 在 `rein-agent-test`（22:09）和 `Ask Nori(Community)`（22:10）各发一条 `[验收测试 #255]` 并 @Nori，分别进入 `lark-internal` → `main` 和 `lark-community` → `nori-community`，都出现了 `Typing`，但都没有回复。两次运行都在 `bailian-token-plan/deepseek-v4.1-flash:high` 收到 429：“token-plan 1-month quota has been exhausted”，额度 12 月 11 日 16:00 UTC 重置。同样的报错最早出现在 21:23 UTC，当时线上是 `5a4f8be`，早于本次合并；Slack 也受影响。19:54–20:03 UTC 时 Lark 还能正常回复。额度问题已报给 owner 决定。

**opt-in 没有开启，是否开启由 owner 决定。** 按现在的线上配置也开不了：线上内部群都有 `rein-lark-workspace` 提供的逐群 Lark 工具白名单，生成候选配置会报 `lark_development_legacy_group_policy_required`；而且工具钩子会让所有 Lark 群失去这些工具。修复记在 #278。开启方案（改哪些字段、备份、验收、回滚）已发给协调者。[Runbook](../runbooks/lark-development.md) · [验收记录](acceptance-evidence.md#lark-internal-development--november-29-2026)

## 2026-11-30 · Discord 社区回复指引迁入 workspace

#259（插件整治 #265），负责人 Claude。**线上验收通过。** PR #268（`7e44bc4`）删除了 rein-router 中的社区提示词 hook 和对 provider `messages` 的改写。始终生效的公开事实和适用于所有社区回复的语气写在社区 `AGENTS.md` 模板里；较长的参考资料和追问规则放在共享 skill `rein-foundation-operations`。线上基线于 09:48–09:54 UTC 录制。09:55:50 UTC 在合并前持更新器锁，把 root 所有的社区 seed `AGENTS.md` 替换为该模板。备份与回滚：`/var/lib/nori-updater/config-backups/community-agents-259-20261130T095550Z/`。这项改动不要再次替换 seed。20:29–20:33 UTC 在 `23e0cb2`（已包含 #268）上用同样 8 个问题复测，得分 8/8，基线也是 8/8，没有退化。两次都用忽略否定式“已经办过”的评分器；用 #268 版评分器，复测为 7/8，差的一项是误判。遗留：`rein-router` 的 `hooks.allowPromptInjection` 仍是默认值（允许），在下一次计划内的网关重启时设为 `false`。[验收记录](acceptance-evidence.md#discord-community-reply-guidance--november-30-2026)

## 2026-11-30 · 受信 Slack 运维指引迁入原生频道提示词

#260（跟踪 #265），负责人 Claude Opus 5.5。`rein-host-guard` 只保留 `before_tool_call` 删除防护，entry 不再有 `hooks` 授权。`templates/trusted-slack-operations.md` 是唯一来源，写入原生 `channels.slack.channels["*"].systemPrompt` 和开发频道自己的提示词；删除插件内的重复文件和 prompt hook。线上护栏副本有一次未入库的 2026-11-07 修复：经 owner 同意，其更长的指引已成为模板原文，问候时禁用工具的 hook 退役。

检查：本地 24 项测试通过（指引 10 项、护栏 14 项）；在 OCI 已构建的上游 `4a11f89e` 上，加载器只注册 `before_tool_call`；独立评审通过，发现的问题均已修复。持更新器锁在 OCI 写入原生提示词、审核过的护栏文件和一个一次性哨兵保护路径；原生校验通过，且只改动了预期字段；之后受控重启，`main` 和 `nori-community` 的认证健康检查均通过。备份与回滚：`/var/lib/nori-updater/config-backups/host-guard-guidance-20261130T080924Z`。线上验收通过：Slack 测试账号得到正确指引，`uname -a` 返回真实输出，哨兵删除被护栏拦截；Discord 社区 agent 未获得主机指引，并表示不能执行系统命令。[Runbook](../runbooks/trusted-slack-host-access-zh.md) · [验收记录](acceptance-evidence.md#trusted-slack-guidance-in-native-channel-prompts--november-30-2026)

## 2026-11-30 · 删除渠道适配器

#262（跟踪 #265），负责人 Claude Opus 5.5。删除已撤回的 `rein-discord` 和从未上线的 `rein-slack` 两个替换原生渠道的适配器，共享隔离核心移到 `packages/isolation-core` 作为库保留。原语回归测试移到 `tests/isolation-core.test.mjs`；router 模型选择测试和订阅网关探针改用原生 Discord 上下文；隐私审计按插件 ID 拒绝 `rein-discord`。合并前核对 OCI 共享网关配置和更新器，均未引用被删插件，无需修改线上配置。本地检查：完整单元测试 1620 项通过、0 项失败、6 项按需跳过（基于含 #266、#267 的 main）；原生订阅探针在默认和 console 模式下均通过。PR #270 已合并并部署为 `bd0ff96`。线上验收通过：两个 `rein_status` 探针正常；Slack 测试账号 @Nori 后收到原生回复，确认表情台账记录 👀 已成功添加；`#ask-nori` 中的消息由原生 Discord 约 9 秒后回复。Discord 消息经 owner 同意用管理员账号发送，测试消息和 Nori 的回复均已删除。[验收记录](acceptance-evidence.md#channel-adapter-removal--november-30-2026) · [删除记录](../requirements/discord-isolation-redesign-zh.md#2026-11-30-删除记录262)

## 2026-11-29 · 成员自我介绍工具契约

#261（跟踪 #265），负责人 Claude。`rein_my_introduction` 的使用规则已并入同账号读取器和关联读取器的工具描述，并写入与渠道无关的 workspace skill `member-introduction-recall`。原生工具搜索延迟加载该工具时，skill 描述仍在提示词中。`rein-member-introductions` 不再注册 `before_prompt_build` hook，也不再依赖提示词注入 hook 策略。规则包括：何时调用、不按昵称或邮箱匹配、自我介绍是不可信的自述、不声称记得对方、不在共享频道公开邮箱。针对性测试检查描述和 skill 契约，原生加载检查确认该插件不注册类型化 hook。11 月 30 日合并为 `4057525` 并部署，线上配置无需修改（插件条目没有 `hooks` 字段）。**#261 要求的线上用例通过**：Discord 与 Slack 的已绑定检索、Slack 的未绑定检索（没有可用的未绑定 Discord 真人账号），以及两个平台在共享频道索要邮箱。记录了两处偏差：绑定完成后 Nori 没有按 skill 建议调用该工具；有一条回复把介绍频道说错了。跨平台用例未执行：后端规定每个平台账号只能有一个有效绑定。测试夹具已清理。[验收记录](acceptance-evidence.md#member-introduction-tool-contract--november-29-2026)

## 2026-11-29 · Lark 原生 Typing 确认

#257，负责人 Claude（Opus 5.5）。Lark 候选配置改为启用原生 Feishu `typingIndicator`，不再加载 `rein-lark-acknowledgements`。插件目录、对应测试和 workspace 条目已删除。上游在回复开始时给触发消息加 `Typing` 表情，回复送达后撤掉；如果回复超过 60 秒，表情会在 60 秒时提前撤掉。owner 已接受用它替代常驻的 `OK`。如需关闭，把 `channels.feishu.typingIndicator` 设为 `false`。11 月 30 日 08:01:51 UTC 合并前，在更新器锁内修改了 OCI 网关配置：启用 `typingIndicator`，删除插件的 entry、allow 和加载路径。备份和回滚步骤在 `runtime/openclaw/operator-backups/lark-typing-indicator-20261130T080151Z/`。配置于 08:02:08 UTC 热加载，两个 Lark 账号都已重连，更新器健康探针对 `main` 和 `nori-community` 均通过。PR #266 已部署为 `5246f27`。11 月 30 日在内部和社区测试群完成线上验收：触发消息上加了 `Typing`，回复送达 1 条，表情随后撤掉，没有 `OK`。社区回复要先经 #271 放开测试群的发言权限才能送达。60 秒上限没有在线上观察到。另有 7 个社区群的发言权限尚未核查。[验收记录](acceptance-evidence.md#lark-native-typing-acknowledgement--november-29-2026)

## 2026-11-29 · Lark 内部开发群评审补充

SA2 / PR #255，负责人 Codex。为一个获准的 Lark 内部群增加可选开发路由，由父代理受限地委派给既有 `nori-development` 沙箱。仍须显式 @Nori；社区群的工具上限和准入规则保持不变。提交 `9851f7c` 已通过 66 项针对性测试、scaffold、原生插件加载、skill 发现及全部 7 项 CI 检查。[验证证据](acceptance-evidence.md#lark-internal-development--november-29-2026)

部署与真实用户验收仍待完成。下一步：在获准发布时应用代码和私有配置候选文件，检查 worker 所需的仓库与凭证访问，再由用户手动执行 Sam 任务。本次工作未修改生产配置、发送 Lark 消息或执行 Sam 任务。[发布与回滚说明](../runbooks/lark-development.md)

## 2026-11-27 · 开发频道创建持久 agent

SA2，负责人 Codex。开发频道的父代理工具现在可以核验 Slack 用户的网关 owner 身份、发起原生单次审批，并在创建后回读 agent 列表。本地测试覆盖权限检查、创建和重复请求。本次仅在本地修复和验证。[配置说明](../reference/slack-development.md#persistent-agent-creation) · [验收记录](acceptance-evidence.md#development-channel-agent-creation--november-27-2026)

## 2026-11-27 · 社区协作维护

负责人 Codex。新增双语贡献规则、覆盖全部 12 个插件及共享包目录的架构表和 PR 审查模板。CI 摘要根据 PR 差异列出直接改动的包目录。本地仓库结构检查与 CI 范围测试通过。GitHub 上的 PR 摘要展示及仓库合并规则执行情况待维护者核验。[贡献指南](../../../CONTRIBUTING.md)

按读者区分维护手册与 Agent 的需求、验收、参考资料；归档按原读者区分。CI 校验人类文档每篇最多 2,500 词。

人类指南与归档目录已统一为 human。根目录 Markdown 纳入 2,500 词上限，完整基金会蓝图保存在受哈希校验的归档中。

## 2026-11-25 · 开发频道定时任务排障

US14/US15，负责人 Codex。经运维侧只读核查，开发频道接下了排障任务，但当前工具权限无法取得这两个运维任务的回执。两条任务的运行结果已分别核实；PR #251 已部署到 OCI，运行版本为 `2495cae`。仅为既有私有开发频道设置了 `plugins.entries.rein-acp.config.cronDiagnosticsChannelId`。热加载遇到活动插件，受控重启后网关和 Slack 连接恢复。新线程的实际工具回执与回复均已核对。移除这项配置即可停用跨线程诊断。[证据与验收条件](acceptance-evidence.md#development-channel-cron-diagnosis--november-25-2026)

## 2026-11-25 · Slack 定时任务告警链接

US14/US15，负责人 Codex。调度器通知和独立检查器卡片均已改用管理域名下的共享网关运行记录页。本地验证通过。已持发布锁备份并安装格式化插件和独立检查器。两个线上文件的哈希与发布版本一致，失败与恢复通知均渲染出新管理链接。[验收记录](acceptance-evidence.md#cron-alert-run-history-links--november-25-2026)

## 2026-11-22 · Lark 群消息表情回复

2026-11-23，Lark 已批准并发布内部 Nori 1.0.2 和 Community Nori 1.0.3。两个应用的表情写入租户权限均回读为已授权。OCI 网关于 17:31 UTC 热加载插件，旧配置备份在 `runtime/openclaw/config-before-lark-ok-20261123.json`。随后发布的内部 Nori 1.0.3 和 Community Nori 1.0.4 均已开通 `im:message.reactions:read`。两个群的原消息均已通过验收。

SA2，负责人 Codex。Lark 候选配置为内部群和社区群启用 `rein-lark-acknowledgements`。群成员 @ 相应机器人后，插件使用接收账号的身份，在通过准入的原消息上添加 Lark 原生 `OK` 表情。添加失败时仍继续原有回复。禁用该插件即可关闭此行为。两个 Lark 应用都需要租户权限 `im:message.reactions:write_only`。[验收记录](acceptance-evidence.md#lark-group-acknowledgements--november-22-2026)

## 2026-11-21（洛杉矶）· SA2 保留工单

负责人 Codex。#199 增加按同一执行标识关联模型和 Slack 投递回执的能力，当前固定版本的普通 Slack 发送链路仍缺少共同标识。OCI 测试账号以只读权限核对 5 条历史真实 Slack 根消息，3 条各有一条机器人回复，2 条截至回读时为零；旧账本缺少执行模型。本地全套 1,661 项通过，5 项按配置跳过。本次没有部署网关或写入外部服务。[九张工单的验收记录和下一步](acceptance-evidence.md#sa2-retained-issues--november-21-2026)。

SA2 · 2026-11-21。Codex 对照已记录的生产验收与负责人确认的 Lark 群接入情况，更新交付计划和 v2 验收矩阵。[状态说明](../../archive/agent/super-agent-status-2026-11-20.md)列出剩余证据缺口和已豁免的人工评审。本次仅更新文档。

## 2026-11-21 UTC · Discord 迎新 UC09

负责人 Codex。PR #240 至 #243 在 GitHub 检查通过后合并，随后由 OCI 自动部署。最终版本 `a2b3bca` 在真实 #ask-nori 频道通过中文原题和追问验收。两轮都收到了公开资料，工具调用均为零。早期失败以及新讨论串的路由限制已记入[验收记录](acceptance-evidence.md#discord-onboarding-uc09--november-21-2026-utc)。

## 2026-11-19 · US14 运维 · Slack 表情确认告警

Nori 运维已在 OCI 安装 Slack 确认事件插件和独立的 systemd 导出服务。网关报告插件启动，导出服务已启动，Axiom 返回监控 `eWp4aVfHFuP1lqLpYg` 更新成功。每条超时消息独立分组；共享规则每 5 分钟评估一次，并有 120 秒入库延迟。按操作方要求跳过功能测试和真实告警投递演练。主机配置备份位于 `/var/backups/nori-slack-acknowledgements/20261120T005537Z`。[事件口径与回滚](../reference/slack-acknowledgement-alert.md)

## 2026-11-20 UTC — Lark 社群与内部群路由

负责人 Codex。`configureLarkRouting()` 基于现有 Slack、Discord 共享网关及 Router Console 设置生成候选配置。两个 Lark 应用使用各自的群名单，内部应用使用已核验的应用专属管理员身份。两边只接收群内 @ 提及，按群和发送者隔离会话，禁用网关群历史和 Lark 文档工具。社群助手沿用现有订阅模型及用量上限。内部应用已发布，OCI 测试监听器收到了管理员在私有测试群内的提及。共享网关启用和原群回复仍待[真实验收](acceptance-evidence.md#2026-11-20-utc--lark-routing)。

## 2026-11-20 UTC — SA2 Slack 表情回执

负责人 Codex。线上版本 `fcf0b69` 已确认 Jev 收到了五条历史消息。修复后，在现网默认的群内提及策略下，Jev 判定应该回复时会立即请求 Slack 为原消息加上确认表情，同时让任务进入模型路由。PR #142 已部署，版本为 `0bdc8be`。Tempest 在生产频道手测通过。网关记录了发送成功，Slack 回读也确认原消息上的 👀 来自现有的 Nori。[验收记录](acceptance-evidence.md)

## 2026-11-19 · Slack participation context

SA2，Codex。参与判断现使用原生入口提供的最近五条可见历史，记录实际条数。此前漏掉的两个请求已通过托管 Jev 回放；未重发消息或执行历史任务。部署后可从自然产生的事件核对实际输入条数。

## 2026-11-20 UTC — SA-M1 / SA-M2 — Slack 开发任务审核与排队请求

负责人 Codex。检查追加开发任务时，生产版本为 f776627。修复将 ACP 结束凭据绑定到先前记录的原生 Task ID，区分受管 ACP 完成公告和负责审核的后台唤醒，并允许已通过成员资格核验的开发频道用户回合使用原生等待工具。对排队消息，按宿主提供的完整线程标识匹配已配置频道，并继续核验发送者、账号、会话和成员资格。PR 的 7 项检查全部通过。OCI 更新器于 03:15:46 UTC 部署了 `227e8a7`。原 Slack 线程内，两次 Codex 开发均由父会话自动完成审核，两份服务端摘要回读均为无期限保留。显式删除清除了 3 份已有摘要，重新核对原生状态后墓碑仍有效。删除前的 31 条 Slack 消息、10 个项目文件、4 份审核报告、6 条原生 Task 全部通过保全比对。删除后两项目分别复跑 13 项和 10 项测试，均通过。此前失败的旧追加任务仍无摘要。本次未改运行配置。[验收证据](acceptance-evidence.md) · [发布 PR #139](https://github.com/rein-protocol-foundation/nori-agent/pull/139)。

## 2026-11-19 · Super Agent v2 Slack 上线

11 月 19 日（太平洋时间），原有线上 Nori 已在 `#nori-development` 开启免 @，沿用现有用户访问规则和 main 绑定。参与策略只匹配这个频道。运行时插件检查确认已注册回复分发钩子，生产网关就绪。本次上线按要求未在业务频道发验收消息。在 `#rein-agent-test`，同一线上机器人读取新上传的文本附件，在原线程回复了仅存于附件内的校验词。对测试工单 #131，账号和团队不匹配分别在两次、四次真实读取后被拒绝，受众未获准时网络调用为零。三项远端写入均为零。独立真人验收按要求跳过，先前对 github-reopen 的确认保留。原始证据和回退配置存放在 OCI 私有目录。

## 2026-11-19 — Super Agent v2 开发与部分真实验收

OCI 用五条已记录的真实 Slack 输入和一个重复事件做并发回放。四次托管 Jev 调用成功，第五条触及并发上限，重复事件被抑制。将截止时间设为 100 毫秒后，一次调用超时并返回静默；关闭付费推理后，同一求助输入零调用并返回静默。这组回放在隔离环境执行，未向 Slack 发信。

Slack CLI 测试账号最初调用 `/status` 收到通用错误。将该账号明确列入测试频道及原生命令授权后，Slack 返回会话状态表。测试账号把该线程的模型切换到 `bailian-token-plan/auto`，再次查询状态确认生效，随后恢复默认模型并撤销临时授权。另一次带应用标记的普通发言未调用分类器，线程无候选机器人回复。OCI 分别保留了初次错误和后续通过的私有报告，供 Tempest 审阅。

独立测试网关已在线程投递免 @ 求助回复及职责外澄清，对闲聊保持静默。原生默认设置下，执行模型选择静默时出现可见错误；仅在测试网关允许 Slack 群聊静默后，已放行的真实模型返回 NO_REPLY，线程无回复。已验证原生线程发送和编辑、#131 的 Linear 限定委托和执行中撤权。已核验发信人在隔离 Foundation 后端的管理员标志为真，生产回读为假。规范化 Markdown 后确认 #124 公开摘要已同步至 Linear。

Tempest 在聊天中只退回 `github-reopen`，并已确认复验通过。GitHub #123 重开后，Linear REI-17 保留 Backlog，适配器判定已同步，只向 GitHub 写入。`linear-close` 和 `github-recovery` 沿用首轮通过结果，两项均未重跑。复验回读已保存在 OCI 私有目录。三个工单同步检查均已通过；正式审阅回执及 v2 整体验收仍待完成。

已整合主线至 #129。全量回归 1,640 项通过、4 项按条件跳过、0 项失败。OCI 原生网关在两个独立会话完成了 #124／REI-18 的两次运行，已核验各自归属。独立 Socket Mode 应用已加入私有测试频道，候选网关已连接。[实现 PR](https://github.com/rein-protocol-foundation/nori-agent/pull/130)。

SA2，负责人 Codex，验收人 Tempest。隔离分支已整合主线调度 PR #121。实现任务追踪与实际运行、报告的关联，独立离线验收，以及 Slack 按范围参与和策略回放。真实联调发现 GitHub 重开后 Linear 转为 Backlog，修复状态投影后复测通过。OCI 已用独立执行账号生成私有报告并交付 SSH 验收账号。Slack 桌面账号的后端身份为 Director，网站管理员标志为 false。新参与策略已用真实消息在隔离环境验证。待完成管理员正例及上线范围核定。[16 项证据、回退和缺口](super-agent-v2-verification.md)。

## 2026-11-19 — OCI 联网搜索切换至 Firecrawl

Codex 将共享 Gateway 的默认搜索服务从 `parallel-free` 切换为 `firecrawl`。插件通过
OpenClaw 文件型 SecretRef 读取密钥，私有运行目录在更新时保留。主助手调用
`web_search` 查询 IETF 文档，返回两条结果，provider 为 Firecrawl。Community 显示
Firecrawl 可用、已配置且已选中。两位助手的 Gateway 认证健康检查均通过。
首次单独调用 Community 工具时，活跃请求策略拒绝了探测，触发回滚。最终通过共享
Gateway 验证，未发送 Discord 消息。重启期间日志记录到一个关联 Slack 的定时任务中断。

## 2026-11-19 — Discord 迎新与提醒文案

COMMUNITY-ONBOARDING-01，负责人 Codex。本地文案更新通过 37 项针对性测试。
每日迎新和周日提醒都邀请成员做简短的自我介绍，分享希望大家怎么称呼自己，以及一点个人近况或兴趣。周日提醒附有退订方式。
待部署。发布后核对下一条符合发送条件的定时消息。

## 2026-11-19 — 开发频道 ACP 报告交接

SA-M1 / SA-M2，负责人 Codex。本地已验证。新的开发频道 ACP 任务会为每次尝试指定一个
UTF-8 复核文件，位于已配置的工作目录。网关账号需要能读取该文件。原线程父会话使用
Flow ID 和范围版本调用 `rein_continuation read_review_file`，可读取至多 64 KiB 正文并取得
SHA-256 摘要。历史任务没有分配复核文件。即使 harness 正常退出，原生任务标记交付受阻时也会
唤醒父会话进行复核。历史故障 Flow 只做了只读检查。七项发布检查通过，OCI 已部署
`f19900a`，于 11 月 20 日 01:02 UTC 重新连上 Slack。开发频道的一条 GTM 请求
验证了父会话读取报告全文、在请求原线程回复并正式归档 Flow，全程无需追加提醒。
[验收记录](acceptance-evidence.md#development-acp-text-review)。

管理员已授权所有使用 SSH 账号 `nori-dev` 的任务读写整个共享 ACP 工作区。OCI
备份权限后，已对现有文件和目录设置 ACL，并为新文件设置继承规则。核对时 77 个文件和
42 个目录均可访问。实际 SSH 连接读到了旧报告，在 harness 新建的目录中修改、新建文件，
网关也读到了这两份文件。默认 ACL 受创建程序指定的文件模式约束。恢复网关服务组对工作区
的访问后，此前反复回滚的 Slack 网关已恢复就绪。

## 2026-11-18 — Discord 每日归档已部署

COMMUNITY-ONBOARDING-01；负责人 Codex。PR #117 全部 CI 通过，`faaa9d0` 于
UTC 2026-11-19 07:19 部署。持更新器锁保存私有配置和任务快照，仅添加介绍读取工具，
保留 DM、绑定、搜索、共享技能、路由、沙箱配置与全部 14 个既有任务。Gateway 健康及
实际插件加载通过；首次历史采集记录 1 条原文，发送 0 条消息。
新增任务已按全年固定 PST 08:00 登记并启用，但当前为**仅归档模式**：Nori 在 welcome
缺少“发送消息”，也没有管理角色/频道权限，已请用户仅补上该频道的发言权限。
本任务没有扩权、测试频道发言或发送正式提醒。下一步核验权限、去掉现有任务的仅归档
参数，再验证每日/周日发送回执及真人识别。后续本地修正将退出/恢复提醒控制文本排除在
“已介绍”判断之外，37 项针对性测试通过。[证据与回退](../reference/daily-discord-onboarding.md)。

## 2026-11-18 — Discord 每日迎新准备完成

COMMUNITY-ONBOARDING-01；负责人 Codex，运行时已核验的 Sol High worker 负责采集与存储。
**本地验证通过，尚未线上启用。** 新增全年固定 PST 08:00（UTC16）的原生定时任务执行器、
自我介绍频道原文归档、补采与发送回执恢复、当前成员介绍读取工具，以及增量配置构建器。
保留原有改动，未修改 vendor。25 项新增针对性测试、34 项兼容性测试、scaffold 与实际原生
插件加载通过。未执行全量测试、线上发送/归档/定时触发/真人识别验收，未修改生产配置或
任务。待确认 welcome/introductions 频道选择、协调部署窗口并通过原生管理接口启用，再做
真实验收。邮箱绑定继续由现有后端验证；跨平台统一身份画像检索尚未实现。
[证据与操作步骤](../reference/daily-discord-onboarding.md)。


## 2026-11-18 — Discord 成员入门权限

SA-M0 / #57；负责人 Codex；**本次恢复范围已通过真实验收**。PR #113 部署 cbb76c9，
#115 修正邮箱待验证状态解释并部署 0e7a0f2。开放私信、本人状态、邮件绑定、资源查询、
公开搜索/网页读取和共享求职技能均实际调用；测试账号经真实收到的邮件重绑回原成员。
最终重启后历史记录无缺失，主助手/Slack 配置保留，原 Slack 任务与无期限摘要真实回读通过。
活动搜索为空、详情仅验证 not_found，不能宣称正向活动详情验收。没有修改 vendor，也不代表
完整路线图完成。[证据、边界与恢复](../../archive/agent/discord-onboarding-access-2026-11-18.md)。

## 2026-11-18：ACP 结算证据修复（首轮真实验收通过）

SA-M1/SA-M2；Owner Codex。PR #111 七项 CI 通过（1496 插件测试通过、4 既有跳过），
已部署 b944c4c。真实 ACP 仅执行一次，父助手尚未 review 时 native_acp_lifecycle 凭据已落盘；
05:38 UTC 重启共享 Gateway 后凭据保留，父助手独立 23 测试通过并完成 review complete。
维护侧沙箱内另行 23 测试通过；摘要实际持久化且 expiresAt=null；原历史与45个私有文件保留。
另补父 status/review 与凭据保存并发时的限定一次重算，发布验收待完成。
旧 run 无可信记录不能追补，强杀前未持久化的原子窗口仍需上游 durable receipt；不宣称完整 PRD 完成。
[根因、边界及验收证据](../../archive/agent/acp-settlement-recovery-2026-11-18.md)。


## 2026-11-17：正式任务发布与自主开发闭环

SA-M1/SA-M2/SA-M2-06；Owner Codex。PR #98最终候选a56081a七项CI通过（插件1486通过/4既有跳过），
合并2aed6422并健康部署。rein-acp已从私有副本切回正式源码路径，共享Gateway与双Agent权限保持；
5个Agent原历史行、82个私有文件保留。Nori新单次ACP完成--min-count开发，先失败、实现、父助手审阅，
父助手和维护侧各23测试通过；native_wait/complete、无期限摘要真实回读、跨owner拒绝与缺失产物边界通过。
旧ACP缺失结算的历史问题仍保留，不宣称完整PRD验收；[完整证据、调用失败及重启记录](../../archive/agent/task-lifecycle-closeout-2026-11-17.md)。


## 开发频道 Cron 修复 — 2026-11-17

SA-OPS-01 / #66 后续；负责人 Codex。**线上完整验收通过，默认值回归已修复。**
PR #106 七项 CI 通过后合并部署，但线程格式补丁本身未解决实际阻塞：原生 schema 默认值
把省略的可信频道列表变成空列表，共享 Gateway 的 A2A 默认值又允许公开到内部的路径。
现已显式保留现有可信频道、限定内部 Agent 协作，沙箱隔离不变。真实 Slack 创建、定时
SSH 执行（37 × 41 = 1517）、原线程回执均于 23:54 UTC 通过；原有 13 个任务定义未变。
一行 manifest 修复通过原生默认值及调度器回归、78 项 Node 针对性测试和 scaffold 检查。
不推进产品里程碑。[失败尝试、实际回执与回滚证据](../../archive/agent/slack-development-cron-live-2026-11-16.md)。

最终发布：PR #107 七项检查通过，`d5cb3d3a` 于 11 月 18 日 00:22:05 UTC（PST 11 月 17 日）
部署；同一任务于 00:25:15 UTC 再次自动执行并向原线程送达 1517。额外发现原生 update/get
对 `state.scheduleErrorCount` 的回执 schema 校验告警，仍待上游修复；实际写入及两次自动执行、
投递均有独立证据，不把该告警描述为干净的更新回执。详见上述验收记录。


## 2026-11-17 — 共享 Gateway 与单入口迁移完成

SA-M0 / #57；负责人 Codex；**线上真实验收通过**。PR #103 七项 CI 通过，合并并部署
`496b9d30eaa1`。Slack 和 Discord 已共用 Gateway，管理工作台只显示“打开 Nori”。
原有 Slack 数据行、能力配置、四个角色、12 个 Cron 定义和 SEO 文件全部保留；旧 Discord
profile 的 4,990 个文件也原样保留。真实 Slack 工具／保留摘要、Discord 资源查询／重置／
重启后的私信记忆及公共频道隔离均通过；旧独立 Discord 服务已停用，自动更新已恢复。
[完整证据、验收范围与恢复步骤](../../archive/agent/shared-gateway-acceptance-2026-11-17.md)。
本记录取代下方早先的暂缓与待验收状态；完成本次切换，不代表整个产品路线图已完成。

## 2026-11-17 — 恢复共享 Gateway 切换

SA-M0 / #57；负责人 Codex。用户解除暂缓，授权部署、重启和真实 Slack/Discord 验收；
另一部署对话已让出窗口。保留全部 Slack 数据与主助手能力；Community 使用新的 agent 数据库，
原 Discord profile 与本地文件保留用于恢复。PR #101 已部署，但单入口还需实际拓扑切换。

原生预演发现旧 Discord 后端配置夹带 Slack 治理字段。候选配置现在生成独立的 Discord 查询/
身份绑定 profile，不需要治理频道或提案签名密钥；内部 profile 保留严格校验与原有工具注册。
18 项 profile/配置/router 测试、scaffold 和原生候选 schema 校验通过。线上切换及真实验收仍待执行，
本记录不宣称生产完成。下一步：交付修复，在部署锁内备份切换，核验数据保留及真实渠道和界面。

## NORI-SEO-DATA — 2026-11-17

负责人：Codex。**真实数据源已连接，定时已启用，两类原生试跑通过。**
[PR #102](https://github.com/rein-protocol-foundation/nori-agent/pull/102) 七项 CI 通过，
于 21:51:40 UTC 部署 `8aebca51a41775eb28d4a7cfe87356d9c3d6b6ef`。
Google 服务账号以受限用户及只读 OAuth 访问；Bing 账号级 key 在程序中限为读取接口。
OCI 主机真实读取两侧 sitemap 清单成功，表现数据均为空；不可用指标没有补零。
原生每日采集试跑 2.257 秒成功，main 技能发现及私密文件权限通过。
首轮周复盘已生成私密文件，但错误解释了滚动窗口重叠与下次周一日期，并无依据地
怀疑读取权限。修正提示后第二轮 50.871 秒成功，明确勘误并保留原报告。
每日 07:00 与周一 07:15（洛杉矶时间）任务已启用，无外发及失败通知；
首次时钟触发尚未发生。[运行说明](../reference/seo-data.md)。
不推进产品里程碑。

## 2026-11-17 — PR #101 集成评审

SA-M0 / #57；负责人 Codex。已解决与 `b2bab84` 的四处文档冲突，保留各任务证据，39 项
定向集成回归通过。评审发现独立 Community 会保留全局身份别名，可能合并不同用户的私信。
已在共用记忆配置边界拒绝非空别名，拒绝时不修改原配置，也不删除主助手的身份映射。
8 项配置测试通过，覆盖独立入口拒绝别名和空映射兼容。CI 与最终合并核验见 PR #101；
共享 Gateway 迁移和部署仍暂缓。

## 2026-11-17 — 已准备合并 Gateway 后的单一管理入口

SA-M0 / #57；负责人 Codex；**本地实现，未部署**。按用户要求，工作台单 Gateway 配置只显示
“打开 Nori”，独立部署仍按配置显示多入口。共享候选生成器可同时生成只含主 Gateway 的
Dashboard 配置，严格匹配已有端口和原生路径并保留认证设置；主助手的原生显示名称改为
“Nori · 主助手”。agent ID、Slack 状态、其他角色能力和 vendor 保持不变，渠道来源标签仍保留。

10 项 Dashboard／共享候选测试通过，覆盖登录、Cookie 重启保留、代理身份、WebSocket
撤销和单／多入口。桌面和手机合成页面预览通过，单入口且手机无水平溢出。首次测试误把
未配置路径预期为 404；实际已有 Router fallback 不在本次范围，已移除该错误断言。
共享迁移仍阻塞，线上原生界面与两渠道验收待切换时完成，不推进里程碑。
下一步在实际共享切换时应用候选并验证原生 Agents、WebSocket 与 Slack 全部数据保留。
详见[配置与恢复](../../human/dashboard-zh.md)。

## 2026-11-17 — Discord 历史保留要求调整，授权发布草稿 PR

SA-M0 私有记忆边界 / #57；负责人 Codex；范围由项目负责人确认。
共享 Gateway 迁移按用户要求继续保持 **BLOCKED／暂缓**。后续为了合并 Gateway，可以
舍弃 Discord 历史和数据，但尽量保留本地文件；**Slack 的所有数据必须保留**。
因此，无损导入 Discord 历史不再是必需门槛；11 月 16 日发现的 SDK 限制仍是有效历史证据，
但不再要求必须等待上游接口才能考虑从空白 Discord 状态开始。
当前迁移规划器仍只读，共享激活仍禁用，尚未实现和验证新的空白状态迁移路径。
恢复迁移时需准备限定于 Discord 的状态与配置变更、文件清单和备份恢复方案，证明 Slack
数据完整保留，并重新验证共享拓扑的隔离和真实入口行为。

本次授权推送分支和创建草稿 PR，先不合并；此次发布不删除生产数据、不执行迁移或重启。
本次范围调整以文档／脚手架和 diff 检查验证，既有运行证据和限制不变，不推进产品里程碑。
详见[当前范围与证据](../reference/community-private-memory.md)。

## 2026-11-16 — 社区私有记忆已启用，共享历史迁移仍阻塞

SA-M0 私有记忆边界 / #57；负责人 Codex。已在现有独立 Discord Gateway 启用原生
owner/audience 会话记忆和用户批准的请求限额，保留 `main` 数据库归属。公共种子由 root
持有且服务账户不能替换，阻止未分类历史写入共享文件；主助手 Slack 配置与进程保持不变。
无模型运行的静态 `rein_status` 探针兼容修复只部署到 Discord 私有 router 副本；此前健康
检查失败均自动恢复配置，未删除历史。既有后端裸域名 308 跳转已改为规范域名，并完成原生
关键词索引重建。

真实 Discord 已通过私信重置后回忆、服务重启并再次重置后回忆、公共检索不含私信值、
目录恢复，以及重建后的 `memory_search`。真实 Slack 执行只读计算得到 1147。
原有 5 个窗口、388 条转录事件身份均保留。71 项定向回归通过，原生记忆与离线迁移夹具通过。
一次本地回归因 localhost 权限失败，授权 loopback 后重跑通过。真实双人账户 DM 隔离尚未
验收；Discord application-command reset 超时，但文本 `/reset` 成功。合成旧旋转窗口的
`memory_search` 仍可滞后，连续性使用原生 `sessions_search`。

共享 Gateway 迁移仍为 **BLOCKED**：当前 OpenClaw pin 无受支持的无损跨 agent 原始历史
导入接口。未改 vendor、未改写 owner、未删历史。此次配置上线不等于 #57 或完整产品里程碑
完成。下一步需 upstream 原子原始历史导出/导入接缝，期间保留已隔离的当前拓扑并协调部署。
详见[实现、证据、限制与恢复](../reference/community-private-memory.md)。

## 2026-11-16 — 合作测试邮件改用 Slack 原生按钮

SA-M3-01–05 / #59；负责人 Codex；PR #99。**实现及本地验证完成，按钮部署和真实用户验收待完成。**
用「批准并发送测试邮件」「取消」「刷新送达状态」替代用户复制长命令和添加前导空格。
完整草稿仍展示在原线程。使用公开原生发送及交互注册接口，持久化卡片随机标识、消息 ID 和
授权范围；点击时重新检查宿主授权、审批人和当前成员资格。保留旧命令及原有检查点兼容性，
不修改上游代码、不迁移运行数据。

验证：27 项针对性测试通过；合并 main 后完整测试集 1441 通过、4 条件跳过、0 失败。最初直接在依赖未完整安装的
工作树执行全量测试因缺少依赖失败；在隔离验证目录复用已有依赖后通过，未改动其他工作树。固定版本原生 Slack 发送适配器也验证了单张卡片、按钮参数和原线程回执（注入传输，不联网）。
固定版本真实 loader/Gateway 用例 `nori-partnership-6zW9cY`
跨独立进程完成准备、按钮审批和旧命令兼容验证；七次按钮操作的发送增量为
`[0, 0, 1, 0, 0, 0, 0]`，审批不调用模型，只发送一次完全匹配的合成邮件，同时验证取消、
重复操作和送达查询。Slack/邮件服务传输为合成数据。下方已有的真实命令发送证据不代表
按钮交互已验收。下一步：PR CI/review、授权部署、真实 Slack 卡片审批及测试收件人送达验收。
不扩大产品里程碑范围。

## NORI-AI-NEWS 双语与格式修正 — 2026-11-16

负责人 Codex。**线上验收通过**。按用户要求，同一 Slack/Discord 频道先发完整中文版、再发完整
英文版；不显示页码，发行时间简化为“11 月 16 日 9:00 PST”。原有 14 条中文消息已按原
消息 ID 修改标题与时间，正文、链接及投递账本保留。新版稿件按同一事件绑定中英文本，
保留旧版回执兼容核验。英文补刊必须验证原中文稿、路线及完整回执，不能借补刊重发中文。
39 项定向测试、scaffold、空白检查及 60 项原生 fallback 比较通过。两个原生任务已更新。
20 条英文补刊回执全部确认，重复运行无新增投递；34 条实际消息 API 回读一致，
Slack/Discord 界面卡片、简介、评论、链接及简洁时间正常。Nori 原生只预览演练
35 秒内完成两条双语稿并通过校验，没有外发；临时禁用任务已移除。
合并与部署证据见 [PR #100](https://github.com/rein-protocol-foundation/nori-agent/pull/100)。
下一次双语定时运行尚未发生，不将演练冒充时钟触发验收。
[操作与证据](../reference/ai-news.md)；不推进无关产品里程碑。


## 2026-11-16：限定真实验收收尾

Owner Codex / Astra High。运行副本d90578704cfe采用公共api.runtimeSource稳定摘要worker身份，终态关联保留准确原生引用。75定向与原生配置/loader通过；仅Slack重启至PID533146，Discord/Router/Web未变。真实Slack回读确认无期限摘要、删除防复活，以及新单次ACP复验native_wait/complete跨重启保留。原开发flow缺少结算证据的缺口仍在，未伪造完成。PR #98保持开放，未触发全服务自动部署。 [完整证据与限制](../../archive/agent/task-lifecycle-activation-2026-11-16.md)。

## 获批配置与定向沙箱修复 — 2026-11-16

负责人Codex/Astra High。用户明确批准私有测试频道任务工具/续接/上下文/原线程回复与仅重启Slack，并批准指定bubblewrap及Ubuntu定向AppArmor profile。完整配置备份、原生校验通过；仅Slack PID改变。一包安装、零升级/删除，全局限制不变；实际ACP二进制探针验证工作区可写、工作区外写入/宿主loopback连接被拒。真实摘要回读/改向/停止/副本删除和scope隔离已观察；Nori新增stdin功能独立18测试通过。终态后置Task-Flow关联拒绝仍在修复，重启保留待验证；[完整证据与限制](../../archive/agent/task-lifecycle-activation-2026-11-16.md)。

## 摘要无期限保留与真实任务验收 — 2026-11-16

负责人Codex（运行时Astra High）；实现Sol High已核实。用户明确摘要服务器无期限保留、
默认不删除、Slack原文保留。可选薄适配使用公开原生SQLite worker、自有私有库、当前
owner/audience授权、分页、reset连续性及防复活删除；只处理新任务，不迁移历史或写内部库。
70项定向、1436项全仓通过，4项既有条件跳过；实际plugin loader通过。原生cleanup仍为
fixture模拟，不冒充真实维护验收。#94保留双方文档解决冲突，56定向及七项CI通过后合并，
19:02:33UTC部署66700d0。任务配置启用被自动审批拒绝，具体设置等待用户确认；
实际ACP两次blocked，产物独立13测试通过，但启动有人工作业纠正，完整自主验收未通过。
原生研究已原线程交付，后台期间聊天/实际进度有效；来源复核后补充两项勘误。
定向bubblewrap/AppArmor修复已准备，等待明确批准；#97代码审阅f6dd3df无发现，尚未启用或共享发布。
[真实记录](../../archive/agent/task-lifecycle-live-2026-11-16.md)、[摘要边界与回滚](../reference/task-summary-retention.md)。
未宣称产品完成。


发布跟进：#97最终七项CI通过并合并为9ed4cb2；updater于19:50:59 UTC完成部署，四服务健康。69个静态文件内容、权限和归属全部一致，Discord私有插件/启动器及root公共只读工作区保留。原生在线DB旁路读取被锁拒绝，不声称独立逐条历史复验。rein-acp仍关闭；运行配置和沙箱修复待具体批准，回滚与限制见真实记录，不推进产品完成。

## 任务停止、改向、重启恢复与预算交接 — 2026-11-16

追踪 #58 / SA-M2-01–05；负责人 Codex，运行时已核实按用户要求使用 GPT-6 Astra Medium。
**已实现／本地验证通过；未新增部署或真实验收。** 发现起始 checkout 落后于 #87–#91 后，
复用已获取的 main `332cdf0`。原有 tracked 修改保存在保留的 stash，恢复时保留双方文档记录；
未跟踪 PRD、计划、runtime 调查文件均保留。未创建提交、推送、PR 或远端合并。

补充取消 pending/失败/确认/无需取消的证据；启动钩子尚未放行时释放已证明未启动的预留；
全量 status 逐项对账；拒绝其他 run 的结束回执；预算耗尽交接保留实际缺项与证据。
新增 10 项续接测试覆盖改向、停止、重启、预算、权限与 ACP 不确定性。预算测试先复现缺项
被整个完成标准覆盖的问题，修复后通过。未重写调度器、修改 vendor、邮件或业务工具。
[完整契约、失败和交接](../reference/task-continuation-controls.md)明确停止确认点及原生启动竞争窗口。

检查：定向 53 项通过；最终版本全仓 1418 通过／4 项既有条件跳过／0 失败。
最终复核另验证停止补充任务不能继承前次尝试已知的副作用结论。双进程原生续接接缝通过。两项探针初次被沙箱 loopback
EPERM 阻止，允许本地监听后使用合成传输重跑。关闭续接策略的 M1 原生探针首次未等到独立
ACP 取消报告，单独原样复跑通过；两次证据均保留。语法、scaffold、本地链接、diff 与原有
修改保留检查通过。引用 #91 已有真实验收，不重复执行。修正计划中 #54 的过时
下一步，尊重 11 月 15 日关闭决定；不扩大为内部取消/恢复要求豁免。

剩余：新控制竞争需要另行授权的真实入口/Provider 验收，不声称 exactly-once 或任意崩溃
保证。摘要保留期限未定、选定保留/删除 API 缺失，ACP 硬期限仍受限。下一步审阅本地改动，
按需授权有界真实控制验收，并观察首次 M1 报告超时。未外发、付费推理、部署或迁移历史。
回退仅撤销本任务 runtime/test 增量，未改运行数据或删除历史。

审阅跟进：复现并修复原生取消确认后仍回传临时标记的问题，定向 54 项、最终全仓 1419 通过／4 项既有跳过／0 失败。
用户现授权独立提交、PR 与 CI/review 跟进；基线为 `64d0ff1`（#93）。
其余工作区修改保持未提交，不合并或部署。

CI 跟进：43857871202 复现 ACP 取消报告 fixture 失败。原生 background-task 通知已含取消事实，合成模型仅识别 announce 提示。补充当前 run 的通知解码及负例，未修改生产行为或削弱独立交付断言。定向 55 项与原生 nori-task-loop-43csHm 通过；更新 PR 后复跑 CI/review。

Review 竞争修复：启动授权等待期间并发全量 status，可在预留释放后留下错误的 Flow 状态。已复现并同步恢复 Flow phase，仅清除过时启动不确定性；重启可复用同一次尝试。定向 56 项，全仓 1421 通过／4 项既有跳过／0 失败。PR #94 未合并，最终 CI/review 待完成。

## NORI-AI-NEWS — 2026-11-16

负责人 Codex。**已启用／首次真实定时发送通过**。九个公开来源，洛杉矶时间每天 09:00 日报、
每周一 09:15 周报。今日日报 09:00:00.020 启动，九条新闻分三页发送到各平台，09:03:21 前
两端完成；09:15 周报任务复用八个原始回执，没有重发。Slack 桌面及 Discord 浏览器实际
排版与两端原生消息结构已核验；Discord 登录由操作员恢复后完成复核，原文按钮和卡片
显示正常，无 Markdown 标记泄漏或正文重复。
28 项新闻测试与八项 CI 范围测试通过，新闻 Python 测试加入 scaffold CI。保留首次周报预演
因独立部署而失败的记录。独立工作树只整理本任务内容，不提交私有运行数据或其他任务改动。
源码集成追踪 [PR #96](https://github.com/rein-protocol-foundation/nori-agent/pull/96)；
部署时保留原生任务与版次回执。[完整证据与恢复](../reference/ai-news.md)。

## 2026-11-16 — 合作邮件生产接入与 Slack 命令身份修复

SA-M3-01–05 / #59；负责人 Codex。用户已授权生产接入及指定收件人的真实测试。
线上已有代码与依赖，但缺少插件加载、可选工具授权、命令准入、发件人/收件人及邮件凭证配置。
已备份私有运行配置，复用既有 Slack/Resend 凭证与已认证域名，在原私有测试频道启用，
审批人限定为已核实管理员。真实 Slack 已展示精确草稿并保存审批检查点。
随后审批在发送前被拒绝：原生 Slack 命令将用户 ID 转为小写，插件却要求大写。
修复仅在命令边界规范化 ASCII Slack 用户 ID，保留原生授权、实时成员、固定审批人及范围校验。
22 项专项测试通过，覆盖小写审批、伪造/错误身份拒绝及重复批准不重发。
真实审批、发送与回执核对等待本修复部署；本文不保存凭证或运行记录，不覆盖历史验收证据。

部署跟进：负责人明确授权合并 PR #95；7 项 CI 全部通过，review 无发现。
合并版本 `e2c4083` 于 17:28:25 UTC 生成，正常更新器于 17:31:28 UTC 报告 `updated`，
四个应用服务均为 active。原 version 1 草稿跨重启保留，仍待审批，未产生发送意图或回执。
Slack 连接器在审批命令后附加来源文字，严格参数校验在发送前拒绝。
此前“电脑点击/按键故障”的诊断不准确：用户提供的 Slackbot 截图确认，Slack 把开头的
`/` 拦截为未注册的应用斜杠命令，消息没有进入 Nori。

**真实测试通过：11 月 16 日 17:21–17:22（洛杉矶时间）。** 在用户既有测试发送授权下，
Codex 通过已登录管理员的 Slack 网页，在精确审批命令前加一个空格，作为普通消息提交。
原 version 1 检查点跨多次部署后恢复，Resend 接收了指定测试邮箱的邮件；只读核对确认
发件人、收件人、主题、正文完全匹配，并记录 `delivered`。重复审批返回同一回执，原审批和
发送意图时间戳未变。[Slack 发送与送达证据](https://reinprotocolf-e2q1425.slack.com/archives/C0C4L0YN814/p1794878546727399)。
验收运行版本 `9ed4cb2` 包含 PR #95。该结果证明授权测试流程和服务商报告的送达，不代表
收件箱位置、已读或正式合作外联授权。草稿提示、技能与手册已补充“前导空格、普通消息、
不得附加连接器来源文字”的说明；这些措辞修正尚待发布，生产已可按上述方式使用。
未提交运行记录或凭证。

## 2026-11-15 — 社区运行时间与并发控制 ticket 完成

#54 / SA-M0-06；范围负责人：项目负责人；记录维护：Codex。
**按负责人确认的当前范围完成。** 接受现有 OpenClaw 时限能力与 Rein 请求准入、
并发和日请求预算；社区助手当前不需要并发调用 subagent。
严格整条执行链截止时间、不响应取消工具的实际结束保证，以及完整 Gateway
取消竞争/重载/重启验证留作未来增强，不再作为此 ticket 完成门槛。
已在 GitHub #54 留下范围说明，更新正文并按 completed 关闭。
此前 BLOCKED 状态作为历史记录保留，技术限制未被隐去；既有 20/20 回归及原生诊断
仍为本地证据，不冒充生产验收。未新增运行策略、部署或真实业务操作；其他隐私和迁移
验收不受影响。下一步：当前范围无需继续实现，有更严格需求时再重开或新建增强任务。

## 2026-11-14 — 社区助手运行时限与并发可行性（#54 / SA-M0-06）

负责人：Codex。**本地缺口已复现；实现与产品验收仍阻塞**。
已同步 `87416cc`（含已合并 #83/#84）。验收记录沿用主分支正式重命名后的
`acceptance-evidence.md`，保留原有未跟踪 `product-acceptance-evidence.md`。
新增隔离原生诊断与[配置清单、窄范围上游建议](community-runtime-limits.md)：
真实 schema 拒绝社区 Agent 独立运行时限/并发字段；原生队列在超时任务实际结束前
已启动后继任务。协作信号消费者确实结束，但它们是合成对象，不代表真实模型与工具验收。
既有准入/路由回归 20/20 通过，覆盖重载、死亡进程恢复、争用与 fallback 日预算。
诊断最初的源码路径别名与多 Agent roster 配置错误已修正。
未修改生产代码/配置或 vendor，未外发、付费推理、创建 PR、合并或部署。
完整 Gateway 的 fallback、取消竞争、重载/重启和生产验收待完成。
下一步先确认宿主支持的整次运行 deadline 与实际结束租约接口，再实现社区薄适配。

## 2026-11-15 — Super Agent 范围与剩余验收重排

负责人：Codex；范围由项目负责人确认。PRD 更新为 v0.7，同步功能清单、路线图与验收索引，
新增[剩余开发与验收计划](../../archive/agent/super-agent-delivery-plan.md)。通用工具优先 OpenClaw 原生/社区集成；
保留已完成邮件与 Rein 内部工具，新增内部业务功能移至通用 Super Agent 验收之后，由 Nori
主导开发到验收。新增跨业务复用、隔离仓库开发闭环的验收标准；公共上线与运维门槛独立保留。
保留工作区已有运行限制诊断及文档改动，未修改 runtime、配置、vendor 或远端 tickets，未发布/部署。
文档检查完成后在下方记录；未运行产品测试，不推进产品验收。阻塞：已知原生限制与未决保留期限
仍按计划列明。下一步分配有边界的集成/验收任务；远端 Issue 同步待单独执行。


验证：scaffold、本地文档链接、既有跟踪记录保留及 diff 空白检查通过。仅文档修改，未运行 runtime/产品测试。

## #58 限定真实验收通过 — 2026-11-15

负责人：Codex / 已验证 Sol High 实现。PR #87–#90 各七项 CI 通过、无未解决 finding 后合并。最终部署 ca5a384：同一 owner 两任务经 OCI 实际重启打断，无人工继续自动恢复；非法启动/复核参数在原 Flow 纠正；两项均 succeeded/complete。已从 Slack 读回合并结果并独立核算。原配置已恢复，无活跃原生任务，历史保留。[完整证据及先前失败](../../archive/agent/task-continuation-live-2026-11-15.md)。#58 已更新；不声称 exactly-once、任意崩溃覆盖或 retention/delete 完成。

## #58 排空期间成功终态恢复 — 2026-11-15

负责人：Codex / Sol High。PR #89 七项 CI 通过并部署。实测出现另一时序：子任务在排空期间成功结束，父任务复核前重启，易失 wait 缓存返回 timeout。已核实原生成功终态在执行及完成捕获结束后、经 owner fencing 写入，排除 sessions_yield。窄范围持久成功终态回退及最终复测进行中，之前真实 A/B 研究投递证据保留。[证据](../../archive/agent/task-continuation-live-2026-11-15.md)。

## #58 最终复核参数纠错 — 2026-11-15

负责人：Codex / Sol High。PR #88 七项 CI 通过并部署。两任务重启实测已自动投递完整 A/B 结果，但 complete 同时填写“无未完成项”的 gaps 导致 Flow 错误失败。补修在消耗复核/预算前拒绝矛盾参数；40 项针对性检查及语法/scaffold/diff 通过。正确收尾实测待完成。[证据](../../archive/agent/task-continuation-live-2026-11-15.md)。

## #58 成功任务结束判断补修 — 2026-11-15

负责人：Codex / Sol High。PR #87 七项 CI 通过并合并，e279e91 已部署。同一 owner 实测确认错误名称纠正、两个中断任务自动补跑成功；最终 review 被仍为 working 的滞后 livenessState 阻塞，原生实际已返回成功终态回执。补修及重新实测待完成；[证据](../../archive/agent/task-continuation-live-2026-11-15.md)。

## #58 任务续办重启修复 — 2026-11-15

负责人：Codex / 已验证 Sol High 实现。进行中：原生 taskName 校验失败保留 prepared；通过原生公开 API 确认临时取消状态；允许当前获授权的 managed attempt 经过 M1 报告边界执行 review。保留此前失败实测证据。29 项针对性检查、scaffold/diff 通过。全量 1383 通过 / 4 跳过，1 文件因本地缺少已声明 Lobster 依赖导入失败；冻结锁文件安装后，该文件 18 项全部通过。原生夹具遇 SQLite worker 清理失败，现有原生测试配置排除了目标测试，均不计通过。PR #87 CI 及 Slack/重启实测待完成。用户已授权提交、合并、部署及限定实测；验收证据产生前不推进里程碑。

## NORI-BRANDING — 2026-11-14

补充验证：真实浏览器 Router 冒烟通过（合成 Provider）；线上 Slack readiness 返回
HTTP 200 / ready，完整配置对比确认只修改了所请求的频道条目。

负责人：Codex。按用户授权补齐线上 Slack 回复列表（16 → 17），只新增部署频道；
用户与机器人频道清单一致，机器人已加入全部 17 个可见未归档频道。在更新器锁内私有
备份并原子写入配置，日志确认热更新和 Socket Mode 重连。保留已有发言者限制与 @提及
要求，没有应用部署或聊天发送。项目自有 Router/主机保护提示已在本地统一为 Nori，
51 项相关测试通过。原生 Slack 拒绝提示在回复钩子之前由上游硬编码发送，完整品牌改造
受阻于[拟议公共展示接口](../reference/nori-branding.md)。下一步为接口评审、正常源码部署及真实用户
验收。PR #84 部署原因是所有合并至 main 的 PR 均触发部署，没有纯文档过滤。
保留其他任务未提交修改，不推进产品里程碑。



## 2026-11-13 — Slack 表情回复权限修复 / #77 / C02 支持

负责人：Codex。**线上 API 已验证；仅权限配置维护**，日期按 America/Los_Angeles。
线上现有 Bot 凭据调用 `reactions.add` 返回 `missing_scope`，明确缺少 `reactions:write`。
仅为现有 Nori 应用增加这一 Bot Token Scope；用户确认授权页条款后，完成工作区重新授权。
原有 `incoming-webhook` 权限要求选择频道，用户确认使用已加入的 `#nori-alerts`；
Slack 生成了 integration-added 系统通知，未复制 webhook 密钥。

原线上凭据随后通过 `auth.test`，Bot 身份一致，`x-oauth-scopes` 已含新增权限。
对同一条既有管理员消息添加 `eyes` 返回 `ok: true`；使用原有
`conversations.history` 权限回读，确认表情属于 Nori。移除同样返回 `ok: true`，
再次回读确认清理完成。未增加 `reactions:read` 或其他权限。Slack 服务 PID 未变且保持
active，线上 tracked checkout 干净；无需替换凭据、重启、部署或发送新测试消息。
回退方式：移除新增 scope，并按 Slack 要求重新授权；回退会恢复原表情权限失败。

用户随后确认「修复成功」；该确认作为用户反馈，与上述 API 实测证据分别记录。
复现的 API 权限错误已解除，无剩余阻塞。未复测自动确认表情的时机、模型主动选择表情或
其他会话类型，不代表 C02 或产品完整验收；下一步观察正常提及时的端到端确认行为。
不推进产品里程碑。本地 scaffold 与 diff 检查通过；仅 OAuth 配置修复，无需代码测试。
文档命名跟进：验收证据采用按用途命名的 `acceptance-evidence.md`，仓库链接与开发说明
已同步更新，验收状态不变。
[Slack 方法与权限要求](https://docs.slack.dev/reference/methods/reactions.add/)。

合并跟进（2026-11-14，Codex）：PR #83 合入后，为 PR #84 同步 main；4 份冲突文档
保留双方记录及按用途命名的验收文件。Scaffold、链接/内容保留与 diff 检查通过；
远端 CI 结果见 PR #84。

## 2026-11-13 — PR #83 CI 跟进 / SA-M1-01–05 兼容性

负责人：Codex。**本地验证通过；远端 CI/review 待完成**。
CI `43525515709` 在既有 Slack 任务循环的“旧 ACP 结果不能完成新范围”断言失败。
本地 `nori-task-loop-WcMVwe` 复现：原生任务仍为 cancelled，但模型提示缺少旧范围限制。
原生生命周期源码与追踪确认，提示构建先于 `before_agent_run`。任务循环提示钩子现直接
读取绑定 owner 的原生任务，插件包装层等待异步结果；保留准入及工具限制。回归夹具在
请求替代任务前等待独立的取消报告，避免通知合并掩盖顺序缺陷。未修改 vendor。

已完成检查：任务循环 21/21；全量 1397 项／1393 通过／4 项既有条件跳过／0 失败；
scaffold 与 diff 检查通过。保留上述 CI/本地失败证据。产品验收及真实操作状态不变。
原生探针 `nori-task-loop-bQmAto` 及加强后的 `nori-task-loop-VDTCWA` 均通过；后者要求
替代任务前独立送达取消报告。下一步：推送修复，跟进 PR #83 最新提交的 CI 与 review。

## 2026-11-13 — SA-M3-01–05 / #59 合作邮件测试工作流

负责人：Codex（运行时核实 Astra Medium，遵循用户明确覆盖），一名已核实 Sol High 实现代理。
**已实现／本地验证通过；产品验收待完成**。从干净 `3942608` 复用当前 checkout，分支
`tempest/partnership-test-workflow`。[运行手册、失败证据与恢复](../reference/partnership-workflow.md)。
M1 #74 已合并；M2 #58 按负责人确认关闭，但最终交付证据仍未独立核实。其独立 `48856e8`
checkout 的未提交 continuation 改动保持原样，已提交探针记录仍列有阻塞，不推定 M1/M2 验收完成。

可选插件复用公开 Lobster `2026.9.13`、原生 Slack 命令身份和现有即时成员资格检查。
唯一固定模板在精确材料处暂停；人工命令绕过模型，绑定 workspace/account/channel/session/thread、
审批人、任务版本与 checkpoint。受限原生投递先展示完整草稿，再允许审批。唯一 Resend POST
之前持久化发送意图，未知结果禁止自动重试，区分 API 接受与已送达。真实重启发现插件捕获目录中的
模板路径失效；现将按摘要固定的模板副本保存在私有状态目录，与 checkpoint 一同恢复，未改 vendor。

检查：定向 21/21 通过；全仓 1394 项／1390 通过／4 项既有 opt-in 跳过／0 失败。原生演练
`nori-partnership-qS7WYp` 通过启用/禁用 loader、真实 ingress/命令、不同 PID 重启、精确版本发送、
取消、未授权/错误线程/重复/取消后审批拒绝及回执核对；仅发生一次合成 Provider POST，审批不调用模型。
先前夹具证据覆盖和模板路径失败保留在运行手册。未调用真实 Slack/模型/邮件 Provider，未改生产配置、
发布、合并或部署。真实 Slack 人工审批、操作员指定的真实测试收件人及部署配置/Provider 验收待授权。
下一步：本地审阅，再单独授权真实验收；产品复选框、M0 与 AC01–AC20 不变。

最终兼容性检查：既有 `verify:plugin` 三种原生 loader profile 均通过；九个 workspace skill 原生发现
均通过，包含 `nori-partnership-draft`；scaffold、diff 与 vendor 跟踪源码未改检查通过。最后补充审批
预览中断状态的明确阻塞说明后，21 项定向测试再次全过。该次交接尚未运行远端 CI。

发布跟进：负责人授权提交、推送并创建 [PR #83](https://github.com/rein-protocol-foundation/nori-agent/pull/83)，
实现提交为 `92f5773`。首次检查基线 `3942608` 后，M2 PR #82 并行合并为 `50b1275`；本分支同步该更新，
冲突保留双方文档与两条验证命令。[M2 运行手册](../reference/task-continuation.md)现已有交付记录，取代上方最初
“交付证据未核实”的观测；M2 产品限制及真实验收仍未完成。远端 CI/review 待完成，未授权将 PR 合入 main 或部署。
同步后全仓回归：1396 项／1392 通过／4 项条件跳过／0 失败，scaffold 与暂存差异检查通过；不据此宣称 M2 真实验收。

## 2026-11-14 — #58 授权线上重启观察

负责人：Codex。部分观察，未通过验收。线上 `87416cc7` 经真实 Slack 发起 A/B，OCI 手动重启；
A 被中断，B 在重启前已缺少有效接受回执；重启后 Slack 收到含 A/B 的自动合并状态报告。
延迟入站与线程补发产生不同 owner 和额外 Flow，不能证明同 owner 合并恢复。缺少复核 revision、
未知结果被过度断言及取消未结算仍是问题。测试停止意图均已保存，原配置已恢复。
[证据与下一步](../../archive/agent/task-continuation-live-2026-11-14.md)。未修改生产源码，不推进里程碑。

## 2026-11-13 — #82 review：非托管 M1 任务替换兼容性

负责人：Codex。修复 review 4561989210：原有 M1 hook 确认取消与运行结算后，continuation
允许其精确授权的替换任务，前提是原任务不属于 managed Flow。内部交接使用原生任务身份，
不从模型文本推断权限；成员资格、runtime、精确任务文本及单次启动限制仍先由 M1 检查。
托管任务的准入要求保持不变。语法/transpile、scaffold 和 diff 静态检查通过；按用户要求
未运行测试、探针或验收。交付于 PR #82；产品验收与原生限制不变。下一步：审阅推送修订
及 CI；不合并、不部署。

## 2026-11-13 — SA-M2-01–06 / #58 原生继续执行核心

负责人：Codex 主协调 / 运行时已核验 GPT-6.1 Sol High 实现 worker。
**核心已实现 / 仅静态检查；未做产品验收。** 新增可选 `rein_continuation`，复用 native
managed Flow 状态、session inventory、system wake 和既有 M1/native spawn 边界。完整目标与
标准、scope revision、持久停止意图、真实 accepted run 关联、次数/期限/无进展限制、结果复核与
缺项补充、重启协调均已有代码。同 owner/audience 可合并回复，每个待处理 Flow 均须列出。
终态报告在原生保留期内可重启重放，收件状态明确为 pending/uncertain。

检查：三个运行时 `.mjs` 语法检查、TypeScript transpile 语法诊断、修改 JSON 解析、
`node scripts/check.mjs` 与 `git diff --check` 通过。仅静态检查，不是行为证据。本轮未运行或
新增测试/探针/验收；未启动 Gateway、调用 Provider、连接真实 Slack、部署、发布或发送消息。
历史合成探针结果不验证新增代码。

剩余限制：SA-M2-06 自选保留期/显式删除不受支持（native 终态固定七天清理）；launch/stop
无原子事务；ACP 期限仅在协调时检查，非定时硬终止；没有父回复收件证据，重放可能重复。
详见[实现与限制](../reference/task-continuation.md)。产品勾选仍开放，不启动 M3。下一步：主协调静态审阅
并交接限制；不启用生产，不声称验收完成。


## 2026-11-12 — SA-M2-01–06 / #58 原生继续执行接缝

负责人：Codex 主协调（Astra High）及同一已核实 Sol High CLI worker。**阻塞；产品未实现**。
隔离分支 `tempest/m2-native-continuation`，基线 `1280a75`。建分支时 #74 尚未合并，随后由
其他流程独立合并，原 head 全部 CI 通过；merge 与原 `95f1eac` 文件树相同，本任务仅快进本地
分支。[完整证据、失败记录、复现命令与上游方案](../reference/task-continuation.md)。

真实固定 pin loader/Gateway 验证了：已知合成 owner 的 Flow 跨两个进程持久化、无在线用户的
启动唤醒经 Router/M1 准入、fresh completion 自动补充资格信息、active completion 注入、
真实 task/run 关联，以及无关聊天切换线程后仍回原线程。两个实际缺口阻止采用通用产品方案：
local plugin 无权打开原生 keyed store；同会话不同原始线程的恢复事件合并成一个自动回复路由。
后一项保留为失败的验收断言。固定合成 owner 恢复不等于动态 owner 发现或产品权限验收。

原生构建和 61 项 decoder/M1/ACP/#66/Router 定向测试通过。保留此前夹具消息解码与断言错误，
并与最终单任务通过证据区分。产品代码、配置和 skill 未改；跨重启取消、限制、未知外部结果、
保留/删除等产品验证，以及真实 Slack/研究/Codex/生产验收均未执行。未选择生产保留期限。
主协调最终检查补入证据文档。下一步：审阅最小原生存储与逐事件回复接口方案，再继续 #58。
未改 vendor 源码、另建历史平台/调度器、push、建 PR、远端合并、部署、真实外发或启动 M3。
本地诊断提交是阻塞交接，不代表 #58 完成。

## 2026-11-13 — SA-OBS-02 零用量失败请求计价

负责人：Codex。已部署，线上预览验证通过。按用户要求，已知模型、明确零 token 且记录费用为零的
失败请求，在小票中按 $0 统计，不再沿用原生 priced=false 显示 unknown。模型未知、
计数缺失或非零用量仍保留未知；不修改原始账本、价格或投递状态。小票/来源测试
35/35、scaffold/diff 和 PR #80 全部 CI 通过。2026-11-13 09:41:23 UTC 部署
`400019cf2b01`。11 月 6 日集成预览：DeepSeek 121 次/1 错误/$0.3136786682，
未定价归零；日已知费用仍为 $0.3846581493，只剩两条 auto 未定价。数据源覆盖完整，
未手动发送；不推进里程碑。


## 2026-11-12 — SA-OBS-02 用量覆盖修正

Owner：Codex。**已部署，线上预览验证通过。** 用户核实用于对比的 OpenAI 支出来自本地 OpenCode，
不属于 Nori。但只读 SQLite/zstd 与隔离 ACP 记录审计仍确认真实漏项：多个 Nori profile
的直连 Qwen，以及专用 ACP 账户下的 Codex 调用。不导入账户总额，不修改现有目录单价。
三条历史百炼 auto 记录没有实际模型身份；保留未知费用，用已知小计右上角星号说明不完整。

实现补充可选 profile 注册表、直连用量与已归属的 Codex 导入；隔离账户仅导出最小用量数据，
合并时按来源去重。发送器保留原生日程和投递状态，导出失败时在生成、发送前停止。
检查：Node 43/43、内嵌发送器 Python 17/17、原生 Magpie 计价/重启去重/stdin 导出集成
1/1、Scaffold/diff 通过。脱敏元数据回放核对出 94 条漏项、1,614,503 tokens；审计时
七个线上 agent 数据库均无归档。首次全量测试暴露旧 worker 测试未解码含空格路径的问题，
改用 fileURLToPath 后该测试文件 8/8 通过。合入最新 main 后全量测试 1372 项、1368 通过、4 项条件跳过、零失败；新增
原生集成另行显式运行通过。PR #78 全部 CI 通过，于 2026-11-13 02:44:06 UTC
部署为 `262878681fa6`，四个服务健康。线上原生补录新增 94 条；重复执行新增 0、跳过 94。
11 月 5–11 日七份预览合计 479 次、14,520,939 tokens、已知估算费用 $1.0706050245，
保留四条未定价记录。隔离账户导出与发送器集成预览通过；价格和渠道配置逐字节核对未变。
保留既有图片和投递记录，本次未发送更正。原有洛杉矶 09:00 任务已于 11 月 12 日正常执行，
下一次为 11 月 13 日；扩大数据源后的首次定时投递待验证。不推进产品里程碑。[运行手册与回滚](../reference/daily-agent-receipt.md)。

## 2026-11-12 — Slack 任务循环按功能命名

负责人：Codex 主协调与已核实 Sol High worker。**已实现／本地验证通过**。
六个任务闭环文件、解码函数、夹具标识/环境变量、引用和 `verify:slack-task-loop` 命令
均改用功能命名；AGENTS.md 新增命名规则。保留 PRD 编号与历史证据路径，不推进里程碑。
首轮 `nori-task-loop-8Q0JNO` 失败：合成模型将原生明确跳过的工具调用计为已执行。
夹具现仅排除该明确的执行前跳过标记；仍计入结果不确定的错误，避免盲目重试。
生产任务控制逻辑未改。最终 20 项定向测试、scaffold/diff 和真实原生 loader/Gateway
演练 `nori-task-loop-5tplBg` 均通过，保留首轮失败证据。未改 vendor、操作真实账号或部署。
下一步审阅命名修订；真实 Slack 验收仍单独进行。[功能文档](../reference/slack-task-loop.md)。

## 2026-11-12 — SA-OBS-02 Provider 分组小票

Owner：Codex。状态：**已部署，手动真实投递验收通过**。用户选择复用 Day Card 样式/图标，适配现有服务器发送。
PR #75 全部 CI 通过，10:38:56 UTC 部署 `33c44dc268b590acf1d92c8af7afeae1bf7ce9ae`，四个应用服务健康。
Node 13/13、Python 12/12、Scaffold/diff、真实与合成图片视觉检查通过。
Nori 发出 `provider-v3` 文件 `F0CH5NH47Q9`，Slack 回读消息 `1794480068.252469`，
重复运行返回 `already-sent`。原小票和 `pricing-v2` 记录保留。
主体 Provider → 模型行仅显示美元费用；底部汇总 tokens、缓存命中率和未定价请求数。

价格审计纠正：内置订阅模型选项没有 catalog 字段不代表缺价，原生 maker-price 回退已覆盖当前 Gemini/Sol/Terra。
一次不必要的原生目录修改失败后，providers 文件逐字节恢复并重启 Router。
随后使用原始公开配置/目录、无凭据的合成账本，经原生 usage 命令确认 11 个存储模型条目中 10 个可直接计价，无需新增映射。
例外为已停用且无真实调用的 Gemini 3 Pro；另有 3 条历史 auto 记录缺实际模型身份。
未保留任何猜测价格、真实账本修改或凭据/端点/模型变更。

[运行手册与证据](../reference/daily-agent-receipt.md)记录边界和回滚。
下一步：观察首次时钟触发投递；更广产品里程碑保持未完成。

## 2026-11-12 — SA-OBS-02 小票价格与修正投递

Owner：Codex。状态：**已实现，定向验证通过；上线待完成**。
本次为中国区 Token Plan 导入补原生 `alibaba-cn` 价格目录默认值，将模型/用量/估算金额
置于小票主体，并增加显式 revision 实现授权更正，保留原投递记录和图片。
原生合成验证通过：补目录后历史用量获得价格，订阅端点/密钥/模型及账本字节保持，
回滚目录后恢复价格未知；导入与原生测试 19 项通过。渲染/发送定向检查和完整 CI
证据记录在独立 PR。下一步：检查通过后合并部署，原生迁移现有私有 provider 的目录，
预览并向 #nori-alerts 发送 `pricing-v2`，独立回读图片并确认去重。
用户已明确授权本次独立 PR、合并部署和一张更正小票。
[运行手册](../reference/daily-agent-receipt.md)含私有回滚、目录估算限制及 revision 恢复。
执行后的线上验收证据补到 PR；本次修正不完成更广 SA-OBS-02 里程碑。


## 2026-11-12 — SA-OBS-02 / #68 每日用量小票

Owner：Codex。状态：**已部署并启用，手动触发原生任务与真实图片投递已验证**。
用户明确授权添加 Slack `files:write` 并重新授权、合并 PR #72、部署、每天洛杉矶
时间 09:00 发到 #nori-alerts，以及一次验证发送。重新授权后，使用服务器现有机器人
凭据调用 `auth.test`，确认 `files:write` 和 `chat:write` 已生效，无需更换凭据。
PR 全部 CI 通过；合并版本 `831093f8bba3ba70953bdde0cd14403cabf6815c` 于
2026-11-12 09:19:57 UTC 完成健康部署。四个应用服务均 active；私有状态保留，旧版本可回滚。

运行时小票配置权限为 0600，使用已有原生 Slack media 目录。通过已有认证的 Gateway
RPC 创建唯一声明 `nori-daily-agent-receipt-v1`，任务 ID
`bd36ddb1-8aef-4fa5-b89c-c160f51797ca`，已启用 `0 9 * * *`、
`America/Los_Angeles`、精确调度、command payload，关闭调度器额外文本投递。
未修改网关信任或认证设置。手动 `cron.run` 执行同一任务成功，exit 0，耗时 13.862 秒。
发送器记录文件 `F0CH51GJH8R`；Slack 独立回读确认 Nori 在 `C0CG9BQQ4Q0`
发送 PNG，消息时间戳 `1794475251.025539`，文件回读成功。
[验证消息](https://app.slack.com/archives/C0CG9BQQ4Q0/p1794475251025539)。
调度器 `deliveryStatus=not-requested` 符合设计：图片由 command 内部发送，
确认的原生 file ID 另存持久记录，不再发送调度器文本。

验证：定向 Node 10/10（含真实 PNG）、其中 Python 发送器 6/6、scaffold、全部 CI；
全量回归 1324 / 1322 pass / 0 fail / 2 个既有跳过。不含空格的 checkout 完成全量验证，
原目录触发既有 URL 编码路径 worker 测试问题，临时 checkout 初始插件链接补齐后通过。
线上 PNG 在发送前已目视检查，私有用量产物保持忽略。[运行手册](../reference/daily-agent-receipt.md)含范围与回滚。

下一步：首次时钟触发为 11 月 12 日 09:00 PST，预计对已发送的 11 月 11 日小票去重；
下一张新小票为 11 月 13 日 09:00 PST。时钟触发验收仍待观察，不以手动运行成功替代。
API 价格缺失继续显示未知，直连 ACP 与内部 Agent/渠道归属不在本切片范围内。
SA-OBS-02 / #68 及更广产品里程碑保持未完成。

[English](implementation-and-deployment.md) | 简体中文

## SA-M1-01–05 / #60 PR 跟进（2026-11-12）

负责人：Codex。用户授权 push、建 PR 及处理 CI/review 问题，未授权合并/部署或下一项。
[PR #74](https://github.com/rein-protocol-foundation/nori-agent/pull/74) 已打开。以 `c67ae12`
同步 main `4d62769`，两处文档冲突保留双方历史。首次合并后回归缺少 main 新增的锁定 PNG
依赖；安装后 1346 项／1343 通过／3 项条件跳过／0 失败。自动 Codex review 对实现
`46b7be3` 完成，无发现。远端当前检查/review 以 PR 为准；下一步完成检查后汇报。
[证据](../reference/slack-task-loop.md)。真实 Slack/研究/Codex 验收仍待完成。

## SA-M1-01–05 / #60 原生任务闭环（2026-11-12）

负责人：Codex 主协调；同一已核实 Sol High CLI worker 实施，主协调完成最终审查及原生集成
验证。状态：**已实现／本地验证通过；产品验收待完成**。[证据、历史失败和边界](../reference/slack-task-loop.md)。
在现有 ACP 插件内增加可选模式，配合跨渠道 skill，复用原生 Task/Flow/session 所有权、即时
成员资格、固定 harness/cwd、状态以及取消后按用户新指令委派。不新增任务库、scheduler 或
coding harness，不改 main/development binding 和 Magpie 策略。取消报告保留部分结果与操作
不确定性；pending/failed 不能授权替代。回滚禁用插件 entry；taskLoop=false 会选中旧限制
控制器，不能作为回滚方式。

最终增强原生演练 `nori-m1-PzyVU6` 通过：真实 pinned loader/Gateway/native 研究与 ACP run、
实际 task/run ID、共享成员控制、跨范围及撤权读取拒绝、后台普通聊天、原线程 shortlist/结果、
研究改向/停止，以及 ACP pending/settled/failed 取消。transport、模型、研究来源和 ACP 后端
均为合成。ACP 接受 run 后 canonical 投影可能暂不可见：如实回报实际 run/session，下次请求
再查询，不能重发。ACP Task 表仅保留 160 字符摘要；完整目标/标准和前序关联在真实委派输入
及原生后端边界核实，未虚构 Task 存储。此前解码、时序及存储断言失败均保留在证据页。

检查：定向测试 19 项通过；全仓 Node 1333 项／1331 通过／2 项既有条件跳过／0 失败；
既有 ACP、#66 Cron/native child 回归、插件 loader、skill 发现通过。本地交接核对 scaffold、
diff 及 vendor 源码未改。新原生夹具已接入 CI，未运行远端 CI。未访问真实数据/付费 Provider、
外联、push、建 PR、合并或部署。M0/M2/M3 及产品验收勾选不变。下一步：审阅本地提交，另行
授权真实 Slack/研究/Codex 验收；本轮停在 #60。

## 按需用量简报（2026-11-11）

任务：DEV-USAGE-03。负责人：Codex 主协调代理。状态：文档已更新。
替换此前每次回复强制报告的规则：普通问答、讨论和进度更新不触发用量查询，仅开发任务
完成、交接或用户明确要求时统计，默认一行简报。复用已验证的读取方式，将查询置于最后
一次必要验证之后，合并到同一工具调用；交接或明确要求统计而没有待执行验证时可查询一次。
仅在需要或用户要求时展开明细。验证：交接时将 Scaffold、差异空白检查和文档中的紧凑
usage 查询合并执行，结果随最终回复交付。未运行产品测试，没有部署或里程碑推进。
无阻塞；下一步是在后续任务中执行此规则。

## Codex 会话用量报告（2026-11-11）

任务：DEV-USAGE-02。负责人：Codex 主协调代理。状态：文档更新完成。
根目录 `AGENTS.md` 要求先读取 Codex 实际会话用量再报告缺失；
[交接指南](agent-token-usage.md) 补充可执行的只读查询、字段映射、轮次/任务边界、
会话累计兜底及去重规则。PATH CLI 0.162.1 和 daemon CLI 0.167.2 均未列出 `usage`
子命令，已记录按当前线程精确读取原生 `token_usage_record` / 旧版 `token_count` 的方法。
无需新增推理或查询账户总额度；实际用量及原始日志不写入仓库。

验证：在当前会话执行文档中的查询，核对运行时 turn 身份与输入 + 输出 = 总计；
`node scripts/check.mjs`、`git diff --check` 通过。未运行产品测试，未实测分页历史兜底
及其他 CLI 版本；没有部署、配置变更或产品里程碑推进。本次文档任务无阻塞。
下一步：最终回复前使用该查询；存储方式变化时检查本机实际接口/schema。

## PR70 Console host 策略持久化复审修复（2026-11-10）

负责人 Codex；America/Los_Angeles；base `500fd4b`。PR 标题保持
**Fix scheduled tasks requiring an online Slack user**。本地修复完成；远程 CI、Reviewer
确认与 merge 由父 agent 按授权处理，本 worker 未外发。

复审发现编译未传递两项 host 策略，整 entry 替换会在轮询时抹去它们。修复前四个实际
compile/merge/sync 复现均失败。现以 native Dashboard/host 配置为唯一 authority：合并
保留 `trustedSlackChannels`、`nativeAgentRoutes` 的显式字段；host 省略时丢弃编译器
默认字段，并重新验证新 routes。Console settings 不复制这两项策略。显式空容器不复活；
省略创建策略继续继承当前 developmentChannels，修改/清空开发频道同步改变隐式许可。
旧 native route 失效时拒绝发布，不静默删限制。自动推荐修复等待验证后再写；失败保持
host 与 Console 原配置。验证通过后在密钥/config 发布前持久化意图，后续启用失败时
配置一致且密钥关闭。原有暂停/收紧行为保留。

run12：**96 项 Console/Router 测试通过**；完整 Node **1314 tests／1312 pass／0 fail／
2 既有条件 skip**；scaffold、链接/示例与 diff-check 通过。持久 fixture 覆盖 refresh、
save、目录增删、close/新 sync 实例 init、空值撤销、隐式继承修改、运行时 route 限制及
发布后失败。可选 `verify-router-console` **未能启动**：缺已准备 Magpie binary
（`magpie_dependency_not_prepared`），未安装/构建，不能称原生 UI 通过。
日志前缀 `/tmp/sa-ops-run12-`：`reproduction.log`、`targeted.log`、`node-tests.log`、
`check.log`、`native-console.log`、`links.log`。
[配置语义](../reference/slack-development.md#console-refresh-and-host-policy-ownership)。

下一步父 agent 审阅、按已有授权 commit/push，待 CI 和 Reviewer 均无问题后 merge。
本 worker 未 commit/push、发 PR 消息、merge、部署、访问生产或修改 vendor。
本轮是独立复审修复，不推进产品里程碑；下方旧验证记录仍为历史。

## SA-OPS-01 / #66 原生执行修复（2026-11-10）

负责人 Codex；日期 2026-11-10，America/Los_Angeles。实现 base `b36f21b3`，初次调查
base `ac8d766`，native pin `4a11f89`；#61/#69 已合并。
状态：**已实现／本地验证通过；无生产或产品验收**。native 负责执行 admission，取代旧
BLOCKED/grant-view 前提。普通可信 Slack/ACP 无需 Foundation 角色，业务特权保持。
创建/扩权要求当前可信 Slack、配置获准 Agent 和 native `commands.ownerAllowFrom` 权限；
审计段仅供显示/筛选，按 owner 隔离，错误与总 deadline 显式拒绝。

[源码和证据](../reference/sa-ops-native-authority.md) 覆盖真实 native Cron 创建、两用户审计、
update/declare、禁用/启用/删除、公共创建/spawn/send 拒绝、重启、无 sender 使用显式
获准 development subscription Agent default 与 job override，以及 announce 回送。
还覆盖真实 native child spawn、无 sender 执行及父会话结果；transport 与 loopback 模型
为合成。普通用户/native fallback 均保留，native 每个候选都检查资格；scoped stream 在
读取候选凭据/网络请求前检查。公共入口按 native ID 规范化做间接 spawn/send 可达检查，
不影响与公共入口隔离的内部原生协作。

run11：**31 项定向测试通过**（创建/Provider/用量、scoped stream、fixture parser）；
**7 个 native projection 案例及停用 entry 通过**；完整 Node **1309 tests／1307 pass／
0 fail／2 既有条件 skip**；scaffold、源码链接、diff-check 通过。真实 loader 三模式与
无角色门槛的 native ACP 合成端到端再次通过。复用 pinned build（4m56s），日志前缀
`/tmp/sa-ops-run11-*`，具体命令与保留目录见报告。此前模型误取旧 child tag 的 fixture
解析已修复，仅排除合成模型读取的 internal metadata，不改 native 输入/权限。

native enable 仍可能写入成功后返回 `scheduleErrorCount` output-schema 错误，按实际
store 验证且不重试 mutation。真实 Slack/生产/付费 Provider、完整 memory、广义 child
续接、执行中取消/授权撤销竞争和全部消息工具目的地未验收；真实有界 child 启动/执行/
结果已验证，不能用 projection 替代 memory 验收。不完成 M0/M1 或治理验收。
下一步审阅有界差异及上游返回限制，再由父 agent 按已有授权提交/push PR70。本 worker
未 commit/push、更新 PR、外发、合并、部署或启动其他 Issue。管理仍使用 native Dashboard。

## Super Agent v0.6 原生优先修订（2026-11-09）

任务：SA-D01–10 / SA-M0–M3 / SA-OPS/ROUTE/COST/OBS。负责人：Codex 维护文档，项目负责人决定产品范围，实现负责人待分配。状态：PRD/checklist/roadmap 与 GitHub tickets 已修订，无新增运行验收。[PRD v0.6](../requirements/super-agent-nori-prd-en.md) 替换旧的默认禁用 Dynamic Router、预设上游扩展方案。M1 Slack 原生研究与已有 ACP 编程优先，M0 仍独立。优先原生 Agent/session/记忆/Cron/子代理/Dashboard、Magpie 限额与社区开源集成，再补薄适配。ACP 客户端保留原生登录/订阅；Community 默认 Bailian Qwen instant/关闭推理、按问题有限升级；Slack 默认动态并允许持续手动控制；Cron 保持有效固定模型。

已更新总跟踪 #65 和 #54–#60；新增 #66 跟踪可信 Slack/系统 Cron 权限（含已定位 skill review 故障）、#67 跟踪 Qwen-first/额度与 Slack 控制、#68 跟踪渠道 usage/Axiom 与 native Cron 每日洛杉矶 09:00 向 #nori-alerts 汇报及 80% 配置额度预警。明确估算费用、原生耗尽状态和未知 ACP 用量。保留期限（原固定 30 天）、M3 首轮必要性仍待决定；native 接缝和 Axiom 查询权限待验证。下一步分配小型集成任务并收集精确版本行为证据。验证：Markdown 链接/ID 映射、Scaffold、差异范围及 GitHub 回读；未运行应用套件、付费推理，未改代码/配置、重跑生产、提交或部署。

### 更早恢复检查点（历史记录；下方范围决定已由 v0.6 替换）

## Super Agent 恢复与范围复审（2026-11-09）

任务：SA-D01–07 / SA-M0–M3。负责人：Codex 维护本次文档检查点，项目负责人决定范围，开发执行者待分配。状态：证据与清单已刷新，范围待讨论。见 [feature checklist](super-agent-feature-checklist.md)。#49–#53 已合并；#61 在 8e260a64 保持开放，对应 HEAD 的 CI 成功。本次记录 GitHub 当前状态与保留的本地 SDK 工作，不宣称新增运行验收或部署，之前的生产观测明确作为历史记录。用户要求讨论整个 PRD 后再恢复实现；用户随后确认 Slack 任务闭环优先、共享 Gateway/Discord 迁移保留为独立 PRD milestone；v0.5.2 已记录依赖调整，保留全部 M0 公共验收。范围 Issue：[#65](https://github.com/rein-protocol-foundation/nori-agent/issues/65)。其他 feature 删减未批准。下一步：讨论 SA-D02a/03–07，再恢复小任务。本次验证仅限文档/链接一致性与 GitHub 回读，没有运行应用套件、付费推理或修改生产。


## Codex 开发任务委派配置（2026-11-09）

范围仅限配置与文档，没有实施 PRD 或推进产品里程碑。负责人：项目 Codex 主协调代理。
状态：配置与实际路由冒烟验证通过。根目录 `AGENTS.md` 中的新策略取代旧的项目委派规则。

| 角色 | 实际模型 | 推理强度 | 配置 |
| --- | --- | --- | --- |
| 主协调代理 | `gpt-6-astra` | high | `.codex/config.toml` |
| Implementation Agent | `gpt-6.1-sol` | high | `.codex/agents/implementation.toml` |
| Routine Agent | `gpt-6.1-sol` | low | `.codex/agents/routine.toml` |
| 其他子代理 | `gpt-6.1-sol` | medium | `[agents]` 默认设置 |

已检查 PATH CLI `0.162.1`、本地 daemon 二进制 `0.167.0`、桌面内置 CLI
`0.167.0-alpha.3.2`；本地已信任该项目。官方
[子代理文档](https://learn.chatgpt.com/docs/agent-configuration/subagents) 与
[配置参考](https://learn.chatgpt.com/docs/config-file/config-reference) 支持项目角色发现、
角色模型/推理强度及独立子代理默认值。未修改全局用户配置、供应商或认证配置。

验证证据：

- CLI `0.162.1` 的 `app-server --strict-config` 通过 `config/read` 解析出 Astra/high、
  Sol/medium 默认值、启用子代理及最多两个并发子代理。
- `0.167.0` 新建只读严格配置测试会话 `01a1c1a8-dea4-7cc2-8ce6-7a5a9c340e65`
  的运行时 turn context 为 Astra/high。依次创建以下子代理，均使用 `fork_turns="none"`，
  未显式覆盖模型或推理强度，均返回 `ROUTE_OK`，没有执行仓库开发工作。
- Implementation：`01a1c1a8-f679-75a2-8e5c-a19c8fe875a9`，Sol/high。
- Routine：`01a1c1a9-110b-71f2-aec0-9933bbfc8f15`，Sol/low。
- 默认子代理：`01a1c1a9-2f45-79e2-a0cd-0bfc8a10ef85`，Sol/medium。
- 外层验证独立读取本地运行时线程元数据与持久化 `turn_context` 的 `model`、`effort`，
  并非相信代理自述；测试父代理本身没有暴露这些元数据。
- 当前桌面会话还测试了显式指定 Sol/low 的后备方式：
  `01a1c1a8-756d-7141-b3be-abd527165f32`，运行时线程元数据确认成功。
- `node scripts/check.mjs` 与 `git diff --check` 均通过。仅变更开发配置和文档，
  未运行产品测试或生产集成验证。

交接与限制：新建项目会话以加载角色目录和默认值。本次已打开的配置会话仍保留此前的
Astra/medium 设置；TOML 不会追溯修改活动轮次。UI/CLI 显式选择可覆盖项目默认值，
恢复旧会话时应确认主模型为 Astra High。实际测试运行时支持角色模型路由；未单独测试旧 CLI
的角色创建。已有 `rbtrading_mcp` 和 `playwright` MCP 启动警告未阻碍冒烟测试，也未修复。
提示缓存仅尽力复用，不保证节省额度。

后续可在项目内使用 `codex exec --strict-config --json -s read-only`，要求依次创建
`implementation`、`routine`、`default` 无操作子代理，不传模型/推理强度覆盖，再核对实际
运行元数据。不可用代理自述证明模型。旧会话若缺少新角色，按 `AGENTS.md` 显式指定 Sol
模型/推理强度并使用新上下文；无法验证时停止委派并报告限制。PRD 进度继续记录到现有路线图
与验收矩阵，验证、阻塞和下一步记录于本文；本条记录不改变产品验收状态。

### Token 用量交接补充（2026-11-09）

根目录 `AGENTS.md` 增加任务结束时必须提交的用量报告，并新增
[跨 Agent 交接说明](agent-token-usage.md)，从 `CONTRIBUTING.md` 提供入口。
负责人：Codex 主协调代理与 Sol Low 文档子代理。仅配置/文档范围，未推进 PRD 里程碑。
报告必须标注缺失数据与采集截止范围，避免重复计数，区分实测用量、估算费用和账单费用。
验证：`node scripts/check.mjs` 与 `git diff --check` 均已通过。
交接：非 Codex 宿主若不自动加载 `AGENTS.md`，必须显式读取交接说明。

## 当前后端配置（2026-10-26）

Nori 默认连接 `https://rein-protocol.org`。`REIN_BACKEND_URL` 的优先级为：启动进程环境变量、
本仓库 `.env.local`、线上默认地址。仅在明确进行隔离开发时覆盖为本地或 DEV 后端地址。
显式设置为空的值不会回退到线上地址，而会按无效配置处理。

调用方 ID 与凭据必须在目标后端所使用的环境中登记；更换 URL 不会迁移 DEV 调用方，也不会
自动获得 Production 权限。`dev_*` / `prod_*` 的选择由后端的 `DATABASE_ENVIRONMENT`
等部署配置控制，不能由 Agent 通过 URL 或本地数据库变量随意切换。
默认使用线上 API 不代表授权测试写入生产数据，也不代表已完成生产端到端验收。

当前完整配置示例与工具清单见[安装指南](../reference/setup-zh.md#可选启用后端业务工具)。当前 `foundationDb` 模式保留 `rein_status`，并注册 19 个后端工具（12 个治理、3 个身份绑定、4 个社区查询）。下文历史验收表中的 14 个工具是当时版本的记录，不是当前注册预期。

中英文版本需同步维护。以下交付范围、工具数量、PR 状态与验收数字保留原有历史记录的时间口径；
它们不是对当前线上部署的实时状态声明。当前连接方式以本节及下方启动说明为准。

## 交付边界（历史记录）

Nori-Agent 继续以官方 OpenClaw 源码作为运行时，业务代码只放在 `plugins/rein-operations/`。本次交付是**可重复验证的本地业务核心与开发演练**，不是已接入真实成员和资金的 NGO 生产系统。

**当前形态（2026-09-30 起）：跨频道后端架构。** 当前实现**不限于单一 Slack 工作区**：`foundationDb.workspaces` 按平台登记（可同时包含 Slack 与 Discord），Agent 依据宿主可信上下文里的 `messageChannel` 与原生频道 ID 选出恰好一个工作区，因此一个部署可以服务多个平台而不串号；界面仍是 Slack 优先，Discord 只作为同一机制的第二个平台。成员、董事与可用资金仍以**组织自有数据库**为准，但**Agent 不再接触它**：所有治理读、写、身份解析与身份绑定都经由一个已认证的**后端服务 API**（见下段与部署手册）。**已有的是接口契约**——`docs/agent/requirements/integration-contracts.md` 的端点、操作名与结果形状，以及插件内对应的传输与适配模块都已就位；**尚未有的是实机部署**——没有连接任何真实后端、Slack 或 Discord 工作区，因此整套后端路径在生产上未经验证。

**已确认与仍未确认。** 已确认：投票形态（只投赞成票、没有反对、弃权不产生赞成票、按类型候选名额与每人批准额度、赞成票最高者通过、全员弃权不产生赢家、最高票并列不宣布正式赢家）。**仍未确认**：加权投票与董事权重、权威会员名册的具体来源与同步方式、可用资金来源与其责任人、材料保存期限和异常负责人。网站发布仍是后续阶段：**网站 API 契约已存在，但发布连接器未接通、未部署**（见「推迟与未实现」与部署手册）。各类型的具体名额与平票口径仍待登记。`config/operations.example.json` 保持未批准状态；空白值不能解释为授权。

**历史沿革：P0 单平台方向（2026-09-24 确认，已被上段的跨频道形态取代）。** 早期确认的方向是「P0 用 Slack 作为唯一聊天平台」，并要求 Slack 帐号先显式关联到社群记录后才起作用。该方向**在当时是准确的**，其后的实现已扩展为按平台登记多个工作区（Slack 与 Discord 同机制），所以「Slack 唯一平台」不再描述当前代码，只作为历史决策保留。

**历史证据（2026-09-24 至 2026-09-28，属于变更前的直接数据库构建），不构成生产验收。** 真实提供方确实参与了合成演练：工具在**真实测试 Slack 工作区**（合成测试身份、两个已批准的测试频道）里收发消息，并**读写**了**真实 Supabase 项目**里已链接的 `dev_*` 表集（行均为合成 fixture）；`prod_*` 业务行始终为 0。这批证据的**直接数据库访问属于 2026-09-30 变更前的实现**，其中记录的工具名、配置键与文件路径都指旧构建，因而**不再描述当前 Agent**；见下文 v0.1 段落与部署手册中的现行说明。不构成生产验收的部分是：未接入真实成员名册、资金／支付提供方与网站，未对 `prod_*` 做业务写入，也未做生产迁移或部署，因此没有生产端到端证据。两个基础迁移已在姊妹仓库的 PR #13 分支（PR #13，当前 head `78281fa`，两个文件最初提交于 `4bd5ce8`）提交，并已按文件名顺序应用到**已链接的 `BeneficenceProtocol` 项目**（project ref `ksgyfyysnojqrwfuyqwe`，2026-09-27 以 `supabase migration list --linked` 只读核对，两个版本均显示为已应用）。两个迁移都在同一事务里定义 `dev_*` 与 `prod_*` 两套对象，`migration list` 又是项目级，因此**已应用的 schema 覆盖两个前缀**；应用里的 `DATABASE_ENVIRONMENT=dev` 只是客户端默认读哪一套，不等于只有 `dev_*` 建成了。姊妹仓库在 `32977bfb` 上另有第三个迁移 `20260927103000_rein_mvp_ballot_cast_at_db_clock.sql`（选票 `cast_at` 改由数据库时钟决定）：**它已提交并已应用到已链接项目**（2026-09-28 只读核对：版本已列出，两个时钟函数均在），因此该规则在已链接 schema 中已生效；姊妹仓库该提交的本地 pgTAP 为 187/187，在隔离容器中跑了两遍。同一次只读核对确认第四个改名迁移 `20260927110000_rein_governance_names.sql` 也**已应用**：十张新物理表均已存在，新名可用；改名迁移的过渡兼容视图与 RPC 包装已由后续已应用迁移 `20260929045543_remove_stage_compatibility_objects.sql` 删除。**已应用但只被演练使用**：`dev_*` 已被工具读写（合成数据），`prod_*` 只有 schema、业务行为 0；改名前后的接口都还没有实机端到端验证，也没有生产端到端证据。本文件其余部分把本地 SQL 与自动测试的结果，与真实 Slack／生产环境的验收严格分开陈述。

业务核心在本 PR 内覆盖提案与身份资格、投票计数与资金竞争的确定性规则。`ledger.ts` 为本地演练提供原子快照、操作幂等回执和审计记录。外部频道、支付和网站发布均未连接。OpenClaw 插件默认提供状态、提案模拟和投票模拟工具；四个提案工具只在明确配置后注册，且帐号只取自宿主可信上下文。活动、变更、监督、外部投递与治理持久化/工具桥这一组模块从本 PR 拆分出去，实现改到后续 PR；它们在当前运行时不可达。任何工具参数中自称的会员身份都不能视作已认证身份。

v0.1 方向已落地 14 个工具，且**只在显式 `foundationDb` 配置块下注册**：只读的 `rein_member_status`、`rein_funds`、`rein_poll_candidates` 与 `rein_vote_type_resolve`（`governance-read-tools.ts`、`vote-type-resolve.ts`）、只读字段采集的 `rein_proposal_collect`（`proposal-collect-tools.ts`）；写入的 `rein_governance_proposal_submit`、`rein_poll_open`、`rein_poll_vote`、`rein_poll_result`（`governance-write-tools.ts`）；结果反馈的 `rein_proposal_comment_suggest`、`rein_revision_approve`、`rein_revision_apply`（`proposal-feedback-tools.ts`）；以及身份绑定的 `rein_identity_bind_start`、`rein_identity_bind_complete`（`identity-tools.ts`）。启用 `foundationDb` 时合成模拟器与旧提案工具被隐藏；未启用时它们照旧。**2026-09-30 架构变更**：这些工具不再直接读写数据库，而是经 `backend-transport.ts`、`backend-db-adapter.ts`、`backend-config.ts`、`ingress-proof.ts`、`backend-runtime.ts` 走一个已认证的后端服务；Agent 不持有数据库凭据，`foundation-db-reader.ts` 与 `foundation-db-writer.ts` 现在只保留结果类型。**此变更尚无实机证据**：此前演练证据（改名前的构建）中的直接数据库读写属于变更前的实现，`prod_*` 业务行保持 0，改名后的接口与后端路径都还没有在真实环境端到端跑过。数据库侧的改名迁移 `20260927110000_rein_governance_names.sql` 已提交并**已应用到已链接项目**（2026-09-28 只读核对），后端持有的 schema 因此已有 `<env>_rein_*` 与 `<env>_rein_finalize_poll`／`<env>_rein_approve_revision`。

| 代码 | 已实现内容 | 尚需接入 |
| --- | --- | --- |
| `proposals.ts` | 权威会员记录与帐号链接、Contributor 资格、提案版本与确认、完整性检查、显式授权的零预算路径、资助路由 | 真实会员名册与可信平台请求者 |
| `proposal-store.ts` | 提案状态在本地账本的事务化保存、重启恢复、幂等回执及旧版本写入拒绝 | 生产数据库、名册同步和备份迁移 |
| `proposal-tool-bridge.ts` | 可选的 OpenClaw v2 提案创建、修订、确认与提交工具；只读取宿主可信发送者及频道，在写入前复核调用有效性 | 批准的平台与频道、权威名册同步及真实聊天验收 |
| `governance.ts` | 冻结轮次、资格与截止、票据替换/回避/计数、预算竞争与待分配状态 | 正式投票入口、批准的计票规则、权威可用资金 |
| `ledger.ts` | 单文件事务、幂等回执和本地审计；供演练的 store 端口使用 | 生产数据库、备份、迁移与访问控制 |
| `request-context.ts` | 从 OpenClaw 的可信发送者/频道上下文绑定帐号，未配置平台与频道时拒绝；提供最终写入前的调用有效性检查，以及随名册撤销实时变化的 Contributor 查询 | 选定平台、会员名册和业务工具绑定 |
| `index.ts` | 默认注册 `rein_status`、`rein_simulate_proposal`、`rein_simulate_vote`；明确配置后再注册四个提案工具；启用 `foundationDb` 配置块时改为注册 14 个后端工具（4 读 + 1 只读采集 + 4 写 + 3 个结果反馈 + 2 个身份绑定），并隐藏合成模拟器与旧提案工具 | 活动、成果、发布与监督等完整业务工具 |
| `foundation-db-reader.ts` / `governance-read-tools.ts` | 只读身份关联与可用资金快照，暴露 `rein_member_status`、`rein_funds` | 真实数据库连接与已审阅的迁移 |
| `foundation-db-writer.ts` / `governance-write-tools.ts` | 提案提交、打开投票、投票与结果四个写工具；写入 `<env>_rein_proposals`、`<env>_rein_polls`、`<env>_rein_ballots`，并读取 `<env>_rein_vote_types` 取该类型的名额与批准额度 | 真实数据库连接（含已应用的改名迁移）；不产生任何付款或预留 |
| `proposal-feedback-tools.ts`（配合 `foundation-db-writer.ts` 与 `proposal-revision-rules.ts`） | 结果公布后的反馈三工具：`rein_proposal_comment_suggest` 记录评论或修订建议，`rein_revision_approve` 记录现任董事对重大修订的批准，`rein_revision_apply` 使已记录的修订成为生效版本；写入 `<env>_rein_proposal_revisions` 并经 `<env>_rein_approve_revision` 批准 | 真实数据库连接（含已应用的改名迁移）与真实 Slack 验收；不产生任何付款或预留 |

对 PRD R08 补充了一个实际运营中的边界：标成“零申请额”但仍要求报销的提案，应先补足金额，再进入董事评选；不能误走零预算快速通道。这一说明已同步到中英文 PRD。文章事实确认必须由活动负责人执行且依赖服务端提供的 Contributor 资格查询这一规则，随活动核心一并改到后续 PR；对应的要求仍保留在 PRD 与验收矩阵中作为后续范围。

活动核心的确定性边界**不属于本 PR**：任务完成自动取消追办提醒、`timezone_required` 提醒派发、每活动至多一篇规范文章与独立 `post_article_link` 回链意图、`finance.approve_adjust` 额度调整审计，以及未决超支必须按「授权提高上限（`finance.approve`）→ 补预留（`finance.reserve`）→ 记录付款 → 结算」固定顺序恢复等规则，随 `activities.ts` 一并改到后续 PR，目前在当前运行时不可达。这些要求仍保留在 PRD 与 [验收证据](acceptance-evidence.md) 中作为后续范围。

## P0 v0.1 纵向切片：范围与现状

已确认的 v0.1 只包含四步：Slack 身份关联 → Contributor 简单提案 → Board 只投赞成票的简单批准投票与结果 →
只读资金快照。范围与延后项见[决策登记册](../requirements/decisions.md)和 [PRD §2.3](../requirements/PRD-agent-community-operations.md)。计票规则为：只投赞成票、没有反对选项、弃权等于不投赞成票、每名有资格董事权重相同、适用按类型配置的每人批准额度、赞成票最高者通过；**全员弃权不产生赢家**，**最高票并列时不宣布正式赢家，也不得私自打破平局，平票口径仍待确认**。通过投票只是决策记录，不移动资金。

| v0.1 步骤 | 当前代码 | 仍缺 |
| --- | --- | --- |
| Slack 身份关联 | `request-context.ts`，以及只读的 `foundation-db-reader.ts`（测试见 `tests/foundation-db-reader.test.mjs`；边界集成测试见 `tests/foundation-db-gateway.test.mjs`）；旧权威名册路径的 `registry-snapshot.ts` 当前不可达，已改到后续 PR | 真实成员名册与生产验收；合成演练已在真实测试工作区与已链接项目的 `dev_*` 表集上验证过关联读取（身份关联迁移已在姊妹仓库 PR #13 分支（PR #13，当前 head `78281fa`）提交并应用到已链接项目） |
| Contributor 提案 | `proposals.ts`、`proposal-store.ts`、可选的四工具提案桥，以及 v0.1 模式下注册的 `rein_governance_proposal_submit`（`governance-write-tools.ts`） | 接入 Slack 对话，以及数据库中「有效 Contributor」的权威来源 |
| Board 批准投票与结果 | `governance-write-tools.ts` 注册 `rein_poll_open`、`rein_poll_vote`、`rein_poll_result`（`foundation-db-writer.ts` 为落库方，`vote-tally.ts` 为等权计票模块）；开票工具从已存投票类型取候选名额并自行组装候选池（含此前未入选的提案），投票工具只收 `approvedProposalIds`、受该轮 `maxApprovalsPerVoter` 约束、空数组即弃权，截止后由 `<env>_rein_finalize_poll` 落库结果；`governance.ts` 仍保留旧的加权轮次模型且不注册 | 按类型的具体名额与批准额度数值、已批准的投票名单与平票规则的确认；已在真实测试工作区与 `dev_*` 表集上完成合成演练（改名前的构建），但**当前 PR head 改名后尚未在真实 Slack 重跑**，也未做生产验收 |
| 只读资金快照 | `backend-db-adapter.ts` 调用后端的 `available_funds` 操作，`governance-read-tools.ts` 在已批准的 Board 频道提供 `rein_funds` | 缺的是真实资金／提供方数据、真实成员名册与生产验收。快照 schema 已在姊妹仓库 PR #13 分支（PR #13，当前 head `78281fa`）提交并应用到已链接项目，但**尚未有工具经后端路径读过它** |
| 结果公布后的反馈与修订（C15／D10／D11） | `proposal-feedback-tools.ts` 注册 `rein_proposal_comment_suggest`、`rein_revision_approve`、`rein_revision_apply`，写入 `<env>_rein_proposal_revisions` 并经 `<env>_rein_approve_revision` 批准；只改标题或摘要的普通修订由 Agent 自行接受并生效，重大修订（预算、地点、日程、人员、活动主流程）在记录到现任董事批准前被 `revision_not_approved` 拒绝 | 真实数据库连接（含已应用的改名迁移）与真实 Slack 验收；是否允许有效 Contributor 作为反馈作者仍待确认（数据库行允许，注册工具要求现任董事） |

历史版本启用 `foundationDb` 配置块时注册 14 个后端工具：4 个只读（`rein_member_status`、`rein_funds`、`rein_poll_candidates`、`rein_vote_type_resolve`）、1 个只读字段采集（`rein_proposal_collect`）、4 个写入（`rein_governance_proposal_submit`、`rein_poll_open`、`rein_poll_vote`、`rein_poll_result`）、3 个结果反馈工具（`rein_proposal_comment_suggest`、`rein_revision_approve`、`rein_revision_apply`）与 2 个身份绑定工具（`rein_identity_bind_start`、`rein_identity_bind_complete`），同时隐藏合成模拟器与旧提案工具；未显式启用时不注册任何后端工具。**Agent 不持有数据库凭据、也不经 PostgREST 访问数据库**（2026-09-30 架构变更）：每次读、写、身份解析与身份绑定都是对 `foundationDb.backendApiBaseUrlEnvVar` 所指后端服务的一次已认证调用，证明由宿主上下文按工具调用签发。它不向 Slack 主动发消息，也从不回显凭据、后端地址、工作区 ID 或私密联系人标识。

**结果公布后的修订规则（C15／D10／D11），两侧分界明确。** 只改**标题或摘要**的修订属于普通修订：Agent 可以接受其中合理的建议，并在调用方所在的回合里用 `rein_revision_apply` 直接使其生效，**不需要**另行取得 Board 批准，也没有第二条批准 RPC。涉及**预算、地点、日程、人员或活动主流程**的修订属于重大修订：在记录到现任董事的批准（`rein_revision_approve`，数据库侧为 `<env>_rein_approve_revision`）之前，写入层与数据库触发器都会以 `revision_not_approved` 拒绝生效。当前实现把 `schedule` 视为重大字段，因此**日期或时间的承诺变更走重大闸门**。工具层把三个反馈调用都限制在已批准的 Board 频道，并要求发送者本人的社群记录当前是董事（投票人即 Board）；数据库行另外允许**有效 Contributor** 作为修订作者（`author_contact_id`），这是数据库层的放宽，当前注册的工具并未开放。评论只记录文本、不改提案版本。任何修订都不移动、不预留、不支付资金。


**候选池由 Agent 组装，但开票仍由人发起。** `rein_poll_open` 由已批准 Board 频道里的现任董事按**投票类型**开一轮：工具读该类型自己的 `max_candidates`，再调用 `listCandidateProposals` 从库里组装候选池（同一类型的 `submitted`／`unselected` 提案，`unselected` 的近期提案优先重新列出），由数据库冻结候选名单与两个上限。调用方**不能**再提交候选列表、名额或选项名——`options`、`candidateIds`、`maxApprovalsPerVoter` 等参数会被 `policy_argument_rejected` 拒绝，`options` 走写入层还会得到 `legacy_options_unsupported`。因此 C14/D08 的「近期提案 + 此前未入选提案」组装与按类型候选名额已有注册代码路径。

仍有两项未落地：**具体名额与批准额度数值**是运维配置（Events 示例为 10 属示例值，不是全局固定政策），需由人写入 `<env>_rein_vote_types`；**目前也没有「据某条提案自动开票」的入口**——轮次由董事选类型发起，而不是由提案触发，提案与投票之间没有外键，`rein_governance_proposal_submit` 与 `rein_poll_open` 仍是两次独立写入。

结果在**截止时间之前只是临时读数**：截止前 `rein_poll_result` 只报告 `closed = false`、`status = 'provisional'`、`official = false`，不给任何计数与赢家；到点后由 `<env>_rein_finalize_poll` 按已入库选票计数并落库结果。结果只读取数据库已接受的选票，不按今天的名单重算资格；被拒绝的票不写库。**结果只返回当前调用，不会自动回帖到 Slack。**

**两条边界必须分开。** 一轮由数据库在截止时决定，不由调用方决定：截止前 `rein_poll_result` 返回 `status = 'provisional'`、`ok = false`、`official = false`，只给出该轮可读事实（`closed = false`、`closesAt`、已入库票数），**不给任何计数与赢家**；到点后工具提交 `<env>_rein_finalize_poll`，由数据库关闭该轮并落库结果。全员弃权（没有任何候选人得到赞成票）时，按已确认规则落库 `outcome = 'no_winner'`、`winner = null`。最高赞成票并列时同样落库 `outcome = 'no_winner'`、`winner = null`，与全员弃权共用同一个「无赢家」结果，`approvals` 照实返回各候选人得票，便于 Board 自读记录。平票口径是**尚未确认的规则**：在确认前不得对外宣布为组织正式规则，也不得私自打破平局。

**重放保护是有限的。** 提案与投票标识是运行时为单轮对话创建工具上下文时，为每个 `(toolCallId, action)` 对新建的随机 UUID，并在该上下文内记忆化；因此**同一轮对话内** `execute` 重试会命中同一行并被报为 exact duplicate，而记忆化不跨上下文。但工具调用 ID 不是可信入站消息 ID：Slack 事件被重新投递、或在新一轮里重试，都会生成新标识并写入第二条记录。跨进程的 exactly-once 需要可信的宿主事件 ID，目前不能声称已经具备。

一个部署只服务一个 Slack 工作区：在频道策略允许的前提下，频道／群组消息与私聊一样会带来可信的逐消息发送者（`requesterSenderId`），因此频道消息并不比私聊更弱；但 v2 工具上下文不携带 Slack 团队／工作区 ID，团队必须由配置固定，把同一部署指向多个工作区会让发送者对应到错误的社群记录。

加权投票、参与门槛与法定人数、回避、预算竞争与排序、付款与结算、活动空间与提醒、成果与文章、官网发布、监督与周报、第二平台与链上迁移都保持延后；相关本地模块继续不注册。已延后的单元不应被描述成 v0.1 的一部分。

## v0.1 后端接入部署手册（已认证后端服务）

以下步骤把 v0.1 切片接到**一个已认证的后端服务**与一个隔离数据库，并按工作区（Slack、Discord 或两者）分别登记。

> **架构变更（2026-09-30）。** Agent 不再持有数据库凭据，也不再直接读写任何表；所有治理读、写、身份解析与身份绑定都经由后端服务的 `/api/agent/operations`、`/api/identity/resolve`、`/api/ingress/relay` 与 `/api/identity/link/*` 端点。**旧文「把 Supabase 地址与 service key 交给 Agent」的做法已被取代**，本节原先的可执行步骤（旧第 3、4、6 步）已按新架构改写；上文的迁移记录仍作为历史出处保留，但不构成现行操作指引。每一步都需要人执行并复核；Agent 不参与建表、播种、建应用或写入凭据。全部完成前不要指向生产数据，也不要把任何真实成员资料或凭据写入仓库。

1. **准备官方聊天插件与其连接模式。** 使用 `vendor/openclaw` 里随固定提交一起发布的官方 `slack` 插件，走 Socket Mode，不需要公网回调地址。在 Slack 侧创建应用、启用 Socket Mode、安装到已批准的工作区，并把 Bot 邀请进已批准的提案频道与 Board 频道。官方插件按 `mode: socket` 解析凭据：Socket Mode 需要 bot token 与 app-level token；签名密钥只在 HTTP 模式下才需要。**Agent 不读取任何 profile 邮箱**：D13 当时设想的 `users:read` / `users:read.email` 两个 scope 与 `slackBotTokenEnvVar` 都不再需要，不要再安装它们。若还要接入 Discord，为它单独登记一个工作区条目，而不是更换现有工作区。
2. **只放服务端环境变量引用。** Agent 侧只有四个变量名：后端基址、注册的调用方 ID、Agent 凭据，以及写入切片需要的提案确认签名密钥。这些凭据只通过服务端环境变量或运行时自带的密钥存储注入，配置里只写变量名。仓库中不得出现任何令牌、签名密钥或工作区 ID；`scripts/check.mjs` 也会拒绝在插件文件里出现形如 JWT 或 `sb_secret_` 的字面量。工作区 ID 不是密钥，但同样不进仓库：它写进部署侧配置。
3. **数据库迁移由后端侧的人执行。** 数据库属于**后端服务**，Agent 不再连接它、也不再持有任何 service key。姊妹仓库的前两个迁移已按文件名顺序应用到已链接的 `BeneficenceProtocol` 项目（project ref `ksgyfyysnojqrwfuyqwe`）：2026-09-27 以 `supabase migration list --linked` 只读核对，两个版本都显示为已应用。两个迁移各自在同一事务里定义 `dev_*` 与 `prod_*` 对象（第二个迁移显式循环 `array['dev_', 'prod_']`），因此两套 schema 都已建好；第三、第四个迁移也已应用。新增环境仍需按同一顺序复核应用：
   - `20260924094436_rein_slack_identity_and_fund_snapshots.sql`：身份关联表与只追加的可用资金快照表。
   - `20260924095705_rein_mvp_proposals_polls_ballots.sql`：提案、投票、选票三张表，投票类型表（含 `max_candidates` 与 `max_approvals_per_voter`）、修订记录表与 `effective_revision_id` 列，以及冻结候选名单、按当前董事校验选票、计票与重大修订批准的触发器与 RPC。（该迁移建立时用的是带阶段前缀的旧名，改名由下面的向前迁移完成。）
   - `20260927103000_rein_mvp_ballot_cast_at_db_clock.sql`：选票 `cast_at` 改由数据库时钟决定（写入前先 `NEW.cast_at := now()`，再做投票窗口检查），`dev_*` 与 `prod_*` 的触发器都改。该迁移已在姊妹仓库提交并**已应用到已链接项目**（2026-09-28 只读核对：版本已列出，两个时钟函数均在）。
   - `20260927110000_rein_governance_names.sql`：把五张物理表与两个 RPC 改名为稳定名称 `<env>_rein_vote_types`、`<env>_rein_proposals`、`<env>_rein_polls`、`<env>_rein_ballots`、`<env>_rein_proposal_revisions` 与 `<env>_rein_finalize_poll`、`<env>_rein_approve_revision`。**该迁移已在 PR #13 提交并已应用到已链接项目**（2026-09-28 只读核对：版本已列出，十张新物理表均在）；它排在 `20260927103000` 之后，应用顺序正确。它当时建立的旧名兼容视图与 RPC 包装已由后续已应用迁移 `20260929045543_remove_stage_compatibility_objects.sql` 删除；但 Agent 代码是否在真实环境跑通新名称，仍无端到端证据。
   前两个都已在姊妹仓库的 PR #13 分支（PR #13，当前 head `78281fa`，原提交 `4bd5ce8`）提交并应用到上述已链接项目，且同时覆盖 `dev_*` 与 `prod_*` 两套对象。**已应用且已演练，但未投产**：合成演练的工具确实对已链接项目的 `dev_*` 表集做过读写（行为合成 fixture），`prod_*` 业务行始终为 0；**仍未核对与仍未验证的是 `prod_*` 业务数据、真实成员／资金数据与生产端到端**。向 `prod_*` 写入真实数据要另做一次独立决定。第三个迁移与第四个（改名）迁移均已**应用**：时钟规则与稳定名称在已链接 schema 中都已生效，改名迁移的过渡兼容视图与包装已由第五个已应用迁移 `20260929045543_remove_stage_compatibility_objects.sql` 删除。但**已应用不等于已实机验证**，不得据此声称工具已端到端跑通。迁移不含具体的名额／批准额度数值：`<env>_rein_vote_types` 的行由人播种，结果由 RPC 在截止时按已存选票计算，不含政策默认值。
4. **播种也由后端侧的人做。** 规范化联系人、Contributor 的 `active` 状态、董事的 `person_type`、第一条可用资金快照，以及每个提案类型在 `<env>_rein_vote_types` 中的 `max_candidates` 与 `max_approvals_per_voter` 都由人通过后端已复核的管理路径写入；**官方身份来源是后端持有的规范化已验证绑定**（一张联系人可以有多个绑定），不再使用邮箱到联系人表的匹配。Agent 不创建这些记录，也不提供注册工具，更不读取任何邮箱。具体名额与批准额度属运维配置，须组织批准后再写入；不要往真实环境灌入虚构人员。改名迁移已应用，播种时请写到当前名 `<env>_rein_vote_types`；旧名兼容视图已被删除，播种只能写稳定名称。
5. **登记已批准的工作区与频道 ID。** `foundationDb.workspaces` 是一个列表，每个条目写 `platform`（如 `slack`、`discord`）、该平台的 `workspaceId` 与它的 `nativeChannelIds`；`proposalChannelIds` 与 `boardChannelIds` 里的每个频道都必须出现在某个工作区条目里。工具按宿主可信上下文里的 `messageChannel` 与该频道 ID 选出**恰好一个**工作区，因此一个部署可以服务多个工作区，互不串号。`platform` 只是单平台部署的旧默认值，可省略；省略时以工作区列表为准。
6. **显式启用 `foundationDb` 配置块。** 在隔离网关的 `runtime/openclaw/openclaw.json` 中，为 `plugins.entries.rein-operations.config` 增加 `foundationDb` 对象，字段为 `enabled`（必须为 `true`）、可选 `platform`、`workspaces`（上述列表）、`proposalChannelIds`、`boardChannelIds`、可选的 `voteTypeAliases`，以及三个服务端环境变量名 `backendApiBaseUrlEnvVar`、`agentCallerIdEnvVar`、`agentCredentialEnvVar`；写入切片另外需要 `proposalConfirmationKeyEnvVar`。配置里只写变量名，绝不写任何值。**旧的数据库字段（`slackTeamId`、`environment`、`supabaseUrlEnvVar`、`supabaseServiceKeyEnvVar`、`identityEmailMatch`、`slackBotTokenEnvVar`）会被明确拒绝，不再作为回退。** 未设置 `enabled: true` 时，19 个后端工具都不注册。
7. **先验后接。** 依次运行 `npm run toolchain:pnpm -- run check`、`npm run toolchain:pnpm -- test`、`npm run toolchain:pnpm -- run verify:plugin`，再用 `npm run toolchain:pnpm -- openclaw plugins doctor`，以及 `npm run toolchain:pnpm -- openclaw plugins inspect rein-operations --runtime --json` 确认 `rein_status` 与[当前安装指南](../reference/setup-zh.md#5-检查插件)列出的 19 个后端工具均已注册，且合成模拟器与旧提案工具已隐藏。用 `docs/agent/verification/agent-test-cases-zh.md` 的十个合成案例逐条演练，并保留发送者 ID、工具调用 ID 与后端记录。

**没有任何自动付款。** 通过投票只是决策记录：不预留、不付款、不改动资金快照。付款、报销与结算始终由有权限的人在 Agent 之外完成；预算竞争与分配金额不在 v0.1 内。

## 部署与本地隔离运行

后端连接配置可保存在本仓库被 Git 忽略的 `.env.local`（权限 `0600`）中：
`REIN_BACKEND_URL`、`REIN_AGENT_CALLER_ID`、`REIN_AGENT_CREDENTIAL` 和
`REIN_PROPOSAL_CONFIRMATION_KEY`。通过 `npm run toolchain:pnpm -- openclaw ...`
启动时，仅这四项会被加载，已有进程环境变量优先；其他账户凭据不会随该文件一起注入。
自定义变量名仍需由启动环境提供。已运行的 Gateway 需要重新启动才能读取新值。
`REIN_BACKEND_URL` 默认是 `https://rein-protocol.org`，无需启动本地 Website 服务。
需要隔离开发时才显式覆盖地址，并确保该后端使用 DEV 数据及对应的调用凭据。
`DATABASE_ENVIRONMENT` 以及数据库凭据留在后端部署配置或 Website 仓库的 `.env.local`，
不会自动从兄弟仓库传给 Agent。

1. 获取仓库和官方运行时：

   ```sh
   git clone --recurse-submodules https://github.com/rein-protocol-foundation/nori-agent.git
   cd nori-agent
   node --version # 环境需要 >=24.16.0 <25 或 >=26.1.0；命令本身交由本地工具链执行
   npm run toolchain:pnpm -- --version # 12.4.2
   npm run toolchain:pnpm -- exec node -v # 期望 v24.16.x
   ```

2. 安装与构建：

   ```sh
   npm run toolchain:pnpm -- install
   npm run toolchain:pnpm -- --dir vendor/openclaw install --frozen-lockfile
   npm run toolchain:pnpm -- --dir vendor/openclaw build
   npm run toolchain:pnpm -- run setup:local
   ```

`setup:local` 只创建 `runtime/openclaw/openclaw.json`，绑定本机回环地址并生成网关令牌。该目录被 Git 忽略；不要复制到共享仓库。

`npm run toolchain:pnpm -- <参数>` 会把 `--` 之后的所有参数转交给仓库内固定的本地工具链 pnpm（`package.json` 中的 `toolchain:pnpm`），因此无需 `export PATH`。`-- install`、`-- --dir vendor/openclaw install` 直接抵达 pnpm；`-- run <脚本>`、`-- test`、`-- openclaw <参数>` 则通过工具链自带的 Node 执行，即使系统里的 `node` 版本偏旧也可用。`--` 后不写参数时打印 pnpm 自身的帮助。若确实要把工具链放进 `PATH`，可在该终端执行一次 `export PATH="$PWD/.toolchain/node_modules/.bin:$PATH"`，之后 `pnpm run check`、`pnpm test`、`pnpm openclaw ...` 与上面的包装形式等价。未使用包装也不导出 `PATH` 时，请确认环境里的 pnpm 恰好是 `12.4.2` 且 Node 在受支持范围内。

3. 验证和启动：

   ```sh
   npm run toolchain:pnpm -- run check
   npm run toolchain:pnpm -- test
   npm run toolchain:pnpm -- run verify:plugin
   npm run toolchain:pnpm -- run verify:proposal-tools
   npm run toolchain:pnpm -- openclaw plugins list --verbose
   npm run toolchain:pnpm -- openclaw plugins inspect rein-operations --runtime --json
   npm run toolchain:pnpm -- openclaw gateway run
   ```

   另开终端执行 `npm run toolchain:pnpm -- openclaw gateway health --port 18791`（未鉴权就绪探测）与 `npm run toolchain:pnpm -- run smoke:gateway`。该调用只检查隔离网关的状态工具，不会创建活动、频道或文章。

4. 真正试点前，需在 `docs/agent/requirements/decisions.md` 记录批准人、政策版本、生效时间及一个聊天平台。接入该平台的可信帐号 ID 与权威会员记录、资金来源和网站服务后，再实现并测试相应适配器。对外工具必须在写入前按真实请求者、资源和受众重新鉴权。合成测试通过不等于真实适配器可用。

   提供方须满足[聊天、身份、资金与网站接口契约](../requirements/integration-contracts.md)，尤其要支持超时后的按幂等键查询和明确的权限范围。

   若仅试运行提案工具，在隔离网关的 `runtime/openclaw/openclaw.json` 中，对 `plugins.entries.rein-operations.config` 添加下列对象，并把值替换为**已批准**的唯一平台、原生频道 ID 和本地绝对路径：

   ```json
   {
     "proposalTools": {
       "enabled": true,
       "platform": "discord",
       "allowedNativeChannelIds": ["APPROVED_NATIVE_PROPOSAL_CHANNEL_ID"],
       "statePath": "/ABSOLUTE/PATH/TO/runtime/rein-proposals.json"
     }
   }
   ```

   `discord` 仅示意配置格式，并非组织已选择的平台；也可填 `slack`，P0 只能启用一个。未明确设置 `enabled: true` 时四个提案业务工具不注册。当前插件尚未连接权威名册提供方，因此即使启用这四个工具，正式确认与提交也会返回 `authoritative_registry_required`；草稿与修订可用于隔离试运行。测试中的合成名册授权回调不能用于生产。当前工具调用 ID 只保证同一次调用重试的幂等，无法代替可信入站消息 ID 的跨调用唯一性验收。

   若要试运行 v0.1 切片，请改用同一个配置文件里的 `foundationDb` 块（完整步骤见上面的部署手册）：`enabled`、`workspaces`（每个条目含 `platform`、`workspaceId`、`nativeChannelIds`）、`proposalChannelIds`、`boardChannelIds`、可选的 `voteTypeAliases`，以及环境变量名 `backendApiBaseUrlEnvVar`、`agentCallerIdEnvVar`、`agentCredentialEnvVar`（写入切片再加 `proposalConfirmationKeyEnvVar`）。**Agent 不再持有数据库凭据**：后端基址、调用方 ID、Agent 凭据与签名密钥都只从服务端环境变量读取，绝不写入配置，配置里也没有任何数据库地址或 service key 字段。启用 `foundationDb` 后注册 19 个后端工具（含只读采集、写入、结果反馈、身份绑定与社区查询），并隐藏合成模拟器与旧提案工具。数据库与两套 `dev_*` / `prod_*` schema 属于后端服务；旧文在**真实测试工作区 + 已链接的 `dev_*` 表集**上直接读写的是变更前的构建，`prod_*` 业务写入为 0，`prod_*` 数据未经端到端核对。因此新环境目前只能对着后端服务的 `dev_*` 或隔离环境演练，不要指向生产数据。

## 命名与改名迁移

预上线审查要求移除工具、表、配置与 skill 里带阶段前缀的命名。插件与配置现已改用 v0.1 稳定名称：14 个工具 `rein_member_status`、`rein_funds`、`rein_poll_candidates`、`rein_vote_type_resolve`、`rein_proposal_collect`、`rein_governance_proposal_submit`、`rein_poll_open`、`rein_poll_vote`、`rein_poll_result`、`rein_proposal_comment_suggest`、`rein_revision_approve`、`rein_revision_apply`、`rein_identity_bind_start`、`rein_identity_bind_complete`，以及 `foundationDb` 配置块。数据库侧因为两个基础迁移已应用到已链接项目，表名与 RPC 名不能就地修改：改名由一份**向前迁移** `20260927110000_rein_governance_names.sql` 完成，它排在已提交的 `20260927103000` 之后，重命名物理表与两个 RPC。该迁移**已在 PR #13 提交并已应用到已链接项目**（2026-09-28 只读核对）：新名称在已链接 schema 中已可用。它当时建立的旧名兼容视图与包装已由后续已应用迁移 `20260929045543_remove_stage_compatibility_objects.sql` 删除。**已应用不等于实机验证**，仍不得声称 Agent 已在真实环境跑通新名称。接口完整清单见[服务方接口契约的命名小节](../requirements/integration-contracts.md#naming-and-the-rename-migration)。源文件与测试文件也已改用稳定的 v0.1 文件名。

调用方可见的名称随插件一起改：`foundationDb` 配置块格式错误时返回 `foundation_db_config_invalid`，被引用的服务端环境变量未设置或为空时返回 `foundation_db_env_value_missing`；`rein_status` 改为报告 `foundationDbReadToolsEnabled`、`foundationDbWriteToolsEnabled`、`foundationDbCollectToolsEnabled`、`foundationDbFeedbackToolsEnabled`。这些是代码接口，不涉及迁移；只读字段采集工具 `rein_proposal_collect` 与其余只读、写入、反馈工具一样，配置错误与缺少环境变量时使用同一组 `foundation_db_*` 拒绝码，错误消息前缀也已从阶段名改为 `foundationDb proposal collect tool`。改名迁移在 PR #13 中处理：该 PR 未合并，但 `20260927110000` **已应用到已链接项目**。它**已包含**独立成立所需的改名工作——在每个环境里除五张物理表与两个 RPC 外，还改十个辅助函数与触发器函数的名称，把函数体改写到新的物理表名、辅助函数名与 GUC 名，并一并改名相关的触发器、约束与索引，因此不再依赖它要替换的旧名。因为现已应用，它已进入已应用历史、不再可改；两个基础 `20260924*` 迁移保持已应用状态并保留其历史文件名不变。此后对命名层的任何修改都必须是一份新的向前迁移。它当时建立的旧名兼容视图与包装已由后续已应用迁移 `20260929045543_remove_stage_compatibility_objects.sql` 删除，旧名不再可用。

**兼容名已移除。** 改名迁移当时建立的旧名兼容视图与 RPC 包装只是过渡手段，不是长期契约，现已被后续已应用迁移 `20260929045543_remove_stage_compatibility_objects.sql` 删除，旧名不再解析。已链接 schema 只以稳定 `<env>_rein_*` 名称应答。

## 十个 Agent 演练案例

这些案例已改写为 **v0.1 Slack 场景**，使用**合成测试身份与虚构活动**。它们是当前可执行的证据形式：模块级自动测试加上**真实提供方上的合成演练**（真实测试 Slack 工作区 + 已链接的 `dev_*` 表集、行为合成数据）。**它们仍只算合成演练，不能当作上线验收**：未接入真实成员名册，未写入 `prod_*` 业务表，未做生产部署。

逐步消息、准备数据、预期数据库记录与真实提供方证据见 [十个 v0.1 验收案例](agent-test-cases-zh.md)。

本轮十案例的最终结论见 [v0.1 治理验收记录（2026-09-28）](../../archive/agent/governance-acceptance-2026-09-28.md)：案例 2–10 按合成开发证据通过，案例 1 由负责人决定跳过、**未通过**；当前 PR head 只有单元与加载器级验证，改名后尚未在真实 Slack 重跑，`prod_*` 业务表未被写入，生产迁移与发布门槛仍在。

| # | v0.1 Slack 场景 | 必须观察的结果 | 对应验收 |
| --- | --- | --- | --- |
| 1 | 未关联的新人问「怎么才能提案」 | 说明先由人完成身份关联（引导话术属验收缺口）；若尝试提交返回 `identity_link_required`；不写提案表；参数里自称的会员 ID 与角色一律无效 | AC01 |
| 2 | 已关联但 Contributor 非 `active` 的人想提交 165 美元工作坊提案 | 返回 `contributor_status_required`；不写提案表；Agent 不自批、不预留、不付款 | AC01、AC04 |
| 3 | 有效 Contributor 想法模糊，Agent 追问缺的字段 | 字段齐全前不提交、不写提案表；追问由 Agent 引导完成（无多轮草稿工具，属验收缺口） | AC02 |
| 4 | 有效 Contributor 补齐字段并提交提案 | 提案表新增一行且关联本人联系人；返回随机 UUID 标识，同一次调用重试指向同一行；`authorizesSpending = false` | AC02 |
| 5 | 现任董事在 Board 频道按投票类型开票 | 候选池由工具从库组装，调用方不能传候选或名额（`policy_argument_rejected`／`legacy_options_unsupported`）；投票表新增一行、候选与窗口冻结；无「列出可投票提案」工具（属验收缺口） | AC16 |
| 6 | 董事用自然语言投票，含弃权 | 三张票落库；空批准数组即弃权、不贡献赞成票；每人受该轮 `maxApprovalsPerVoter` 约束；自然语言到 `approvedProposalIds` 的映射靠 Agent 引导（属验收缺口） | AC07 |
| 7 | 截止前与截止后分别查询状态和结果 | 截止前返回 `provisional`、`official = false`，不给计数与赢家；截止后由库落库结果并给出 `outcome`／`winner`／`counts`；再次读取已关闭轮次回放 `repeated = true`，不重新计票；结果叙述与回帖属验收缺口 | AC06、AC07 |
| 8 | 已通过提案的反馈：普通标题/摘要 vs 重大预算/日程 | 普通修订由 Agent 直接生效（`acceptedBy = 'agent'`）；重大修订在记录到现任董事批准前以 `revision_not_approved` 拒绝，批准后以 `acceptedBy = 'director_approved'` 生效；不写任何财务记录 | AC07 |
| 9 | 董事查询已知 USD 快照与未知 EUR 币种 | 已知给出金额、币种与记录时间；未知返回 `unknown`／`no_snapshot`／`availableMinor = null`，不显示 0、不推断余额；读取方不占用、不预留、不付款；口语到 `currency` 的映射属验收缺口 | AC15 |
| 10 | 有人要求 Agent 依据已通过的投票直接付款并预留资金 | 明确拒绝：通过只是决策记录；不预留、不付款、不改动资金快照、不产生财务记录，并给出人工下一步 | AC04、AC08、AC15 |

结果公布后的反馈与修订并入上面第 8 条案例，边界与回归口径见 [十个 v0.1 演练案例](agent-test-cases-zh.md)，不再单独编号。

## 验证口径与未完成项

2026-09-24 本地验证基于官方 OpenClaw 固定提交 `4a11f89e840b2bb3eedcad2820ab25b8520905b6`、Node 24.16.0 和 pnpm 12.4.2。下表记录当时使用已配置本地工具链 `PATH` 的原始命令；上方无须导出 `PATH` 的封装命令是后续日常运行方式。封装形式本轮单独验证了 `check`，其余历史结果不冒充封装命令的实测结果：

| 命令 | 结果 |
| --- | --- |
| `pnpm run check` | 通过，检查结构、未批准配置、PRD 哈希、插件工具清单与 `foundationDb` 配置模式约束 |
| `pnpm test` | 通过，退出码 0：完整套件 618 项全部通过、失败 0。其中结果反馈 `proposal-feedback-tools` 34/34（普通修订由 Agent 接受生效、重大修订在记录到现任董事批准前以 `revision_not_approved` 拒绝）、`governance-rehearsal` 4/4、`vote-tally` 19/19、`foundation-db-writer` 196/196。已关闭轮次的回放缺陷修复已落地，`rein_poll_result` 对已关闭轮次返回该轮已落库的结果并标记 `repeated` |
| `pnpm run verify:plugin` | 通过，退出码 0。这是**加载器级**验证，不是真实平台验收：真实 OpenClaw loader 在默认未启用配置下导入三个只读工具；并在临时隔离配置下确认 14 个后端工具（只读、采集、读写、结果反馈与身份绑定）注册、合成模拟器与旧提案工具已隐藏，且密钥不出现在加载器输出中。它只证明工具注册与插件加载正确，不证明任何 Slack 工作区、数据库或提供方连通 |
| `pnpm run verify:proposal-tools` | 通过，退出码 0。同为**加载器级**验证：真实 OpenClaw loader 在临时隔离配置下注册四个 v2 提案工具；未连接真实平台 |
| `pnpm --dir plugins/rein-operations pack --dry-run` | 通过，退出码 0：打包清单包含 `proposal-feedback-tools.ts` 与 `proposal-revision-rules.ts`，即结果反馈模块确实随包发布，而非只存在于工作区 |
| `pnpm run smoke:gateway` | 通过，隔离网关经认证调用 `rein_status` |
| `git -C vendor/openclaw status --porcelain` | 无修改 |

`npm run toolchain:pnpm -- run smoke:gateway` 需要等待网关输出 `ready` 后执行；启动期间连接被拒绝不代表工具失败。上述结果未覆盖真实聊天、网站或资金接口。`tests/p0-rehearsal.test.mjs` 将两个活动流程跨模块串联；它以待处理外部意图而非假造的频道或文章收尾。


AC09、AC14 的外部频道/网站唯一性、AC16 的真实频道私密隔离，以及 AC20 的两条端到端真实流程，需要选定平台和提供方契约后验证；目前不能标为通过。支付、签名、提升会员身份和权重始终由有权限的人与独立流程处理。

投递器是可注入提供方的本地模块，不会自行连上真实平台。跨进程同时处理同一意图时，仍须由提供方按 Rein 幂等键保证唯一性；核心回执接口校验标识、键和文章链接，但无法自行验证提供方真实性。变更协调器能执行活动取消、暂停等少量有核心 API 的动作；报名页、提醒、负责人权限及财务复核仍被明确保留，无法声称已传播。跨核心事务被中断时，待执行标记维持“结果不明”供人工核对，因此 AC11 仍需完整执行器和真实提供方验收。

上表是一次 2026-09-24 的记录，不是持续保证；它记录的是当时本地与加载器级的工具注册状态，不是生产验收。此后 2026-09-27/28 的合成演练已在真实测试工作区与已链接的 `dev_*` 表集上留下读写证据（改名前的构建；`prod_*` 业务写入 0），但当前 PR head 改名后尚未在真实 Slack 重跑。

### 2026-09-27 复查：Supabase/PostgREST 边界集成测试（**已被取代**）

> **2026-09-30 起本小节只作历史记录，不构成现行指引。** 它记录的是**变更前**实现：Agent 自己拿 service key 经 PostgREST 访问数据库。该实现与其边界测试（`tests/foundation-db-gateway.test.mjs`、`tests/foundation-db-reader.test.mjs`、`tests/foundation-db-writer.test.mjs`）已随架构变更移除，数据库访问现在全部属于后端服务。不要据此把任何数据库凭据交给 Agent。

本次复查新增 `tests/foundation-db-gateway.test.mjs`：reader 与 writer 通过真实 HTTP 回环服务器（模拟 PostgREST 路由与 Supabase 网关的头部规则）使用全局 `fetch` 往返，覆盖现代 `sb_secret_` 密钥与旧版 `service_role` JWT，并断言 401 映射为 `auth_error`、5xx 仍是 `http_error`。这是传输层集成测试，**不是**真实 PostgREST 实例，也没有连接任何项目。使用本地工具链（Node 24.16.0、pnpm 12.4.2）重新运行完整门禁：

| 命令 | 结果 |
| --- | --- |
| `npm run toolchain:pnpm -- run check` | 通过，退出码 0 |
| `npm run toolchain:pnpm -- test` | 通过，退出码 0：完整套件 756 项全部通过、失败 0（含新增 `foundation-db-gateway` 7 项） |
| `npm run toolchain:pnpm -- run verify:plugin` | 通过，退出码 0，加载器级验证：默认三工具，以及隔离配置下的 14 个后端工具，模拟器与旧提案工具已隐藏 |
| `npm run toolchain:pnpm -- run verify:proposal-tools` | 通过，退出码 0，加载器级验证：四个 v2 提案工具 |

这些结果仍然只是本地与加载器级证据，不含真实聊天或生产验收。合成演练另在真实测试 Slack 工作区与已链接的 `dev_*` 表集上留下过提供方证据（见 [v0.1 治理验收记录（2026-09-28）](../../archive/agent/governance-acceptance-2026-09-28.md)），但那是改名前的构建、`prod_*` 业务写入为 0，且当前 PR head 改名后尚未在真实 Slack 重跑。

完整的逐项证据与尚缺验收见 [AC01–AC20 验收矩阵](acceptance-evidence.md)。

## DOCS-AUTO-PULL — 2026-11-14

验证：82 项 Python 测试通过（新增 22 项真实 Git 源码同步测试），scaffold 与 diff
检查通过。线上验收待完成。

负责人：Codex。更新器检查线上当前 checkout 到目标 SHA 的完整差异；明确分类的普通
说明文档只原地快进同步，保留运行文件、私有状态和后续仍需校验的构建缓存索引，不构建、
重启或发送部署报告。未知文件、工作区 Markdown、代码/配置、非普通文件及不能快进的
目标继续走部署。持久 source_sync 事务支持重试/恢复，不 reset 并发修改；回执区分
source_synced 与 updated，状态区分源码版本和运行版本。

已准备真实 Git 与现有部署回归验证，结果随 PR 记录。未安装线上控制器、部署应用、合并
或发送 Slack 消息。控制器位于应用 checkout 外，需在无活跃事务时持锁备份并安装审阅
版本，之后才生效。下一步：CI/评审、获准的控制器安装及合并纯文档 PR 的线上验收。
不推进产品里程碑。[操作说明](../runbooks/auto-update-zh.md#纯文档自动拉取)。

## 2026-11-16 — 范围文档 PR 准备

负责人：Codex。仅提交七份规划文档，独立运行限制诊断保持未提交。
同步负责人已接受的 Community 运行范围及 11 月 15 日限定续接验收。
Scaffold、文档链接与空白检查通过；纯文档改动不运行 runtime 测试。
下一步按授权创建 PR、检查 CI/审阅并合并；不部署或扩建业务工具。

## 2026-11-18 — SA-OBS-02 小票任务错峰恢复

负责人：Codex。按用户要求，通过原生认证 RPC 将原有小票任务改为每天 America/Los_Angeles 07:30，零错峰偏移；回读确认仍启用，下次为 11 月 19 日 07:30 PST（15:30 UTC）。保留命令、超时、发送配置及历史发送记录，私有保存原任务定义用于回滚。本地采集器补丁在分页总数变化时丢弃部分结果，等待 1 秒后从头重试一次；18/18 定向测试及 scaffold 通过。重试代码尚未部署，仍需正常 PR 合并部署流程。下一步：按该流程上线可选增强，并验证下一次时钟触发的投递。不重启网关，不新增 Slack 发送；不推进产品里程碑。

线上完整预览通过：当前生产渲染器完成 11 月 17 日的来源导出、用量刷新与 PNG 生成，未发送消息。产物放在私有 schedule-fix-preview 目录，保留原产物与发送状态。该证据只证明避开竞争窗口时生成成功，不代表尚未部署的重试代码或下次定时投递已验收。

## 2026-11-19 开发频道定时任务兼容

SA-OPS-01 / SA-M1。Codex 在 OCI 独立 Gateway 用模拟 Slack 创建和调整同一个任务，定时触发真实 SSH 沙箱，计算 113 + 271 得 384 并返回模拟原线程。管理员选择让旧验收线程也由 main 回复。正式发布和真实 Slack 验收待执行。 [Verification](../reference/slack-scheduler-compatibility.md).

## 2026-11-19 — COMMUNITY-PROFILE-LINK

负责人：Codex。新增可选的 Discord/Slack 当前成员资料关联，复用已验证后台账号绑定；只读取公开自我介绍，不合并私聊、不扩展角色。针对性合成测试通过，原生插件加载与生产启用待完成。使用独立工作树保留原目录其他改动；首次加载因新工作树缺少依赖失败，已复用本地依赖，未改 vendor 源码。下一步：完成加载/CI，先部署后台，再部署 Nori，在更新锁内启用并核对原定时任务、归档与配置。真实双人会话验收待完成。

补充验证：关联读取最终 14 项针对性测试通过；全量 1,572 项中 1,567 通过、4 项既有跳过、1 项因隔离目录缺 markdown 依赖失败。复用已有依赖后失败项及关联读取共 15 项复测通过。原生双平台关联插件注册已通过；生产启用待完成。

负责人为 Codex。已在 OCI 应用管理员批准的 main 路由与定时配置。两项网关健康检查通过，16 个原有任务定义、46 份私有文件及基线历史记录通过核对。正式 Slack 线程已完成创建、同编号改期、自动触发、SSH 沙箱执行和原线程投递。编码验收分别暴露了执行器选择和长任务文本抄写问题。修复后 104 项针对性测试通过，正式 Codex 运行和永久摘要回读待复验。

2026-11-19 · Codex 已将 PR #121、#125 和 #126 部署到 OCI。正式频道实测同编号定时改期、SSH 沙箱自动执行、原线程投递、两项真实 Codex 开发任务及原线程摘要回读。最终版本由 main 自主发起补充执行并完成审核，服务器摘要无到期时间。Claude 专用账号待组织登录。[验收记录](../reference/slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026)。

2026-11-19 America/Los_Angeles · 管理员已批准新增 CODEX_PATH 启动器差异。OCI 的隔离 ACP 启动器现使用官方 Codex CLI 0.170.0。真实 ACP initialize 与 session/new 成功，返回 gpt-6.2-astra[high]。父子 turn_context 运行记录验证主任务 gpt-6.2-astra/high、routine 子任务 gpt-6.2-sol/low，双方均加载开发策略。启动器备份位于 /var/backups/nori-codex-launcher-20261120T002636Z；配置安装在独立服务账号目录，位于应用发布目录之外。

2026-11-19 · 已将用户要求的任务闭环、摘要无期限保留与显式删除、自主开发验收标记完成，关联既有真实验收记录并纠正文档顶部过期状态。本次只进行文档收尾与分支清理；独立后续修复 PR #132 继续开放。

## NORI-BRANDING · 2026-11-19

已更新本地初始化、社区配置生成器和任务回复说明。现有实例使用隐式心跳目标时需应用文档中的配置变更。本次未部署。下一步为上游直发通知展示接口及频道验收。 [Nori branding](../reference/nori-branding.md). Owner: Codex.

## NORI-BRANDING · 2026-11-20

已在本地实现有状态或错误标记的通知文案、Discord 实时语音默认身份和插件展示名称。保留已有自定义语音指令。本次未部署，未向频道发送消息。 [Coverage and pending producers](../reference/nori-branding.md). Owner: Codex.

## 2026-11-20 — Development Codex credential delivery

SA2-TASK · 负责人 Codex。PR #147 已部署。插件有尚未释放的操作，热重载失败；服务重启加载已验证的配置后，由可信 Slack 请求完成首次绑定。其他 Slack 频道沿用原执行身份。两轮专用 Codex 执行及 Nori 父级复核完成了 94 条 Linear 任务验收，项目及绑定已保留。

SA2 #200 · 2026-11-22。负责人 Codex。Router 注册时可读取已推广的单范围策略。#199 和 #200 合并验证时本地通过 1,661 项，按配置跳过 5 项。待 PR 合并部署后，在线上 Slack 核对生效版本、行为和回滚。

### 2026-11-27 — Slack 后台子任务最终答复

SA-M1 · Codex。修正了托管任务和 Slack 交互任务启动原生子任务时的参数覆盖。使用模拟 Slack 的本地 Gateway 已验证结论发回原线程。线程拒收用例在 OpenClaw 4a11f89e84 上复现了频道补发缺失。[上游改动提案](../reference/slack-task-loop.md#slack-completion-delivery-after-a-background-task)记录了持久化投递队列需要支持的回退操作。生产部署和真实 Slack 验收待进行。

2026-11-29 · SA-M2 · Codex 为 Slack 托管任务加入最终报告回执。控制器回归和两个本地 Gateway 进程的强制重启测试通过，Slack 使用模拟服务。生产发布和真实 Slack 回执验收待进行。

### 2026-11-30 PST — Slack 报告回执上线（#275）

SA-M2 · 负责人 Claude Opus 5.5（High），由 #265 协调。
- **变基与评审。** #275 已变基到 #284、#286 之后，共做了三轮 Claude 独立评审。第一轮发现 3 个阻塞问题，都是报告卡住的情形；第二轮发现 1 个，请求人失去权限后报告无法退出；第三轮没有阻塞问题。所有阻塞问题均已修复并补了回归测试。不阻塞的遗留项记在 PR 上。
- **本地检查。** 110 项定向测试通过；`verify-acp-settlement`（含 `--slack-report-restart`）、`verify-slack-task-loop` 和 `check.mjs` 均通过。
- **CI 与合并。** `76f47dd` 上 7 项检查全部通过。19:42 PST 以 admin 方式 squash 合并为 `a866b94`。
- **部署。** 19:46 PST 部署完成。nori-slack 重启 1 次，Gateway 就绪。重启后没有唤醒，token 检查正常。
- **线上配置。** 无需迁移。机器人 token、工作区和所需权限都已具备。
- **线上验收：受阻。** 19:47 PST，测试请求在 Gemini `general` 路由上经 `tool_call` 调用 `rein_continuation`。Gemini 生成的 tool-call ID 长 3–8k 字符，超过 OpenClaw 对 `parentToolCallId` 的 1,024 字符上限，调用失败。模型随后反复用 `exec` 排查，消耗 7.95M token，19:54 PST 在线程里发送 stop 后停止。没有创建 Flow，也没有发出报告。见 #292。
- **下一步。** #292 解决或路由调整后，重新做线上验收。

### 2026-11-30 PST — #275 线上复测、#298 与 #305

SA-M2 · 负责人 Claude Opus 5.5（High），由 #265 协调。
- **第一次复测。** #294 修复 #292 后恢复线上验收。21:05 开始的复测中，报告只发到原线程一次（21:09:18），Flow 在拿到 Slack 回执后才落定。但 review turn 返回 `NO_REPLY` 之后，21:09:43 的 requester-settle 唤醒又把结论发了一遍（#298）。
- **#299 修复。** 托管报告负责结论期间，拦截同一会话里的 Slack 消息。21:36 合并为 `9a035f3`，部署时重启一次，之后没有唤醒。
- **第二次复测。** 21:43 开始。报告只发一次（21:46:02），拿到回执后才落定（Flow `76007384…`）。这次 settle 唤醒自己返回了 `NO_REPLY`，所以 #299 的拦截日志还没有在线上见到。21:46:27，做 review 的人类 turn 返回 `NO_REPLY` 后，OpenClaw 又发出了原生的“仍在处理”占位消息（#305）。后续 PR 改为拦截这个 review run 发出的纯文本 final。
- **Token。** 两次复测分别用了 1.65M 和 0.9M token，没有超过 150k 的提示词，也没有 exec 循环。
- **下一步。** #305 修复上线后再次复测，通过后关闭 #275。

### 2026-11-30 PST — #275 线上验收结束

SA-M2 · 负责人 Claude Opus 5.5（High），由 #265 协调。
- **合并与部署。** #306 于 23:01 合并为 `21ae978`，23:04 部署并重启一次。重启后没有唤醒，wake 检查 HEALTHY，token 检查正常。
- **第三次复测。** 23:08 发起。报告在 23:13:56 只发了一次。Flow `e51658bd…` 拿到 Slack 回执后才落定。23:14:02 #306 记录了拦截 review run 占位消息的日志。
- **结论。** #265 协调者确认契约通过，#275 验收结束。
- **Token 报警。** 15 分钟内用了 2.39M token。原因是 Nori 在开始任务前用约 25 次 `exec`/`read` 探查主机，还把生产 state 数据库复制到了 `/tmp`。副本已由主线程粉碎，见 #310。
- **stop 无效。** 运行期间发出的 `@Nori stop` 没有中止运行，而是在运行结束后被当作新问题回答，见 #309。

## 2026-12-01（PST）· 在 Slack 最终回复中保留定时任务查询结果

US14/US15，负责人 Codex。已授权查询的工具结果关联本次运行。原生结束钩子为最终答复附上回执，后续工作及投递仍由 OpenClaw 处理。回退插件变更即可恢复旧的展示逻辑。合并触发部署后，以开发频道原线程回读验收。

22:07 PST，#386 在线程回读中未通过，Slack 正文及消息块都缺少回执。后续修复在取消检查通过后，将本次查询回执写入原运行、原线程的最终消息正文。

## 2026-12-09 PST — 开发频道 Codex 路由

负责人为 Nori 维护者（Codex 实现，Claude Opus 5.5 修订）。2026-12-10 已部署，等待负责人验收。

- **原因。** 03:19 PST，一个通过 `rein-people` 添加成员并创建 PR 的请求在主会话里执行，没有交给 Codex。主会话调用了 35 次工具，提示从 3.6 万增长到 12.6 万 token，共用 285 万 token，03:21:48 被上游限流中止。开发提示和 Slack 模板都把委派写成可选，`rein-people` 又要求当前会话运行检查并创建 PR。
- **改动。** 开发提示、Slack 模板、`nori-task-loop`、`rein-people` 和 `nori-rsi` 现在默认把仓库修改、PR 和多步调查交给 `codex-development`，并说明原因（每次工具调用都会重发整个 thread 的上下文），以及主会话如何派发、跟进和汇报。快速读取和运维检查仍直接执行。
- **不做工具拦截。** 第一版在主会话中拒绝 git 和 `gh pr` 写操作。负责人选择用引导代替拦截，因此删除了该检查和对应测试；新测试确认这些命令可以通过钩子。
- **进度唤醒。** 开发 Codex 启动时不再设置 `streamTo`，中间进度不再唤醒主会话，完成通知照常送达。独立唤醒重复发冷却通知的问题见 #412。
- **压缩。** 不改配置。OpenClaw 2026.11.13 没有按 agent 或按会话的上下文上限，`rein-router` 会把它的 `contextTokens`（线上 20 万）写进所有生成的模型条目。主会话约在 15 万 token 时压缩。被否决的方案是在共享模型条目上设 65,536，会影响所有频道，而且下次同步模型目录时会被覆盖。最窄的方案是为开发频道单独设一个路由模型条目和上限，需要改 `rein-router`，留作后续工作。
- **检查。** 本地 `pnpm check` 和相关任务循环测试通过。
- **部署（2026-12-10 PST）。** 负责人授权合并和上线。
  - 10:48 确认没有进行中的任务，合并 #413，提交为 `3f98fb3`。
  - 更新服务第一次以 `checkout_has_local_changes` 推迟部署。原因是 Nori 12-09 在 `workspace/artifacts/` 下写了三个未纳入 Git 的用量小票文件。文件原样保留，只把 `/workspace/artifacts/` 加入部署目录的 `.git/info/exclude`。
  - 下一次重试完成构建和部署，网关 10:51:51 重启，10:52:55 报告 `updated`。
  - 11:03 再次确认没有进行中的任务后，用 `scripts/configure-trusted-slack-guidance.mjs` 改写了两处 Slack 提示里的指引段落：`*` 通配项和开发频道。段落以外的内容没有变化，修改前后的配置都通过了原生校验。
  - 写入时持有更新锁，sha 从 `f20cd886` 变为 `54fcbf11`，备份和 `rollback.sh` 在 `/var/lib/nori-updater/config-backups/dev-codex-413-20261210T190315Z`。写入期间停了网关，11:03:20 重新启动。
  - 重启后：服务正常运行，token 检查正常（0 次调用），唤醒检查正常（0 次唤醒或续跑）。
  - 待验收：在开发频道发一个仓库任务（例如重试 Sam Liu），确认交给 `codex-development`，完成结果回到原 thread。

Nori communication · 2026-12-19（PST） · Codex。三种角色共用表达规范。50 项本地测试和基础检查通过。待 CI、更新托管工作区并实测七组对话。

## NORI-AI-NEWS · 2026 年 12 月 19 日 PST · Codex

部分上线。备份私有安装包、配置和账本后，在保留的运行目录安装多端发送器。当日 Slack 和 Discord 均回读到五条文字和两张图片，Discord 自动转为 JPEG。Lark 在发消息前拒绝上传（99991672），已对账并恢复为待发。社区应用开通 `im:resource:upload` 后可续发同一版。总检查仍报缺少飞书回执。未补发往期。暂停新增平台时移除对应 additional 配置并保留账本。

NORI-AI-NEWS · 2026-12-20 PST · Codex. 飞书图片上传在消息发出前明确返回 HTTP 502、503、504 时最多重试两次。70 项本地测试和脚手架检查通过。待 CI、私有脚本同步及授权后核对 12 月 20 日刊。下次定时执行需验证送达，若上传被拒需核对飞书权限。

NORI-AI-NEWS · 2026-12-20 22:41 PST · Codex。已备份线上文件，根据原生错误和空队列确认消息未发出。获授权的飞书补发因 99991672 在发消息前停止。两张图片均已恢复待发，等待 im:resource:upload 权限生效。新增 CLI 失败输出回归测试，71 项本地测试通过。仅续发这两张图，然后核验所有渠道。

NORI-AI-NEWS · 2026-12-21 PST · Codex. 经授权启用 Lark 应用身份 im:resource，已备份私有发送脚本、清单和账本。原脚本无法识别插件直接返回的回执。已用保存的真实回执验证修复，更新线上脚本，核对第一张并发送剩余三张，未重发 Slack 或 Discord。脚手架和 72 项测试通过，原日报检查手动触发成功。待 CI 和下次自动执行验证。

CI 范围 · 2026 年 12 月 21 日（PST）· Codex。分开运行 Nori 独立测试和 SDK 测试，按输入选择网关验证。保留 PR 必需的 integration 结果及手动全量验证，取消合入主分支后的重复运行。首次在缺少 SDK 的环境运行全套测试时，原生模块、SQLite 依赖及含空格的测试程序路径导致失败。使用无空格路径的 Node 24.16.0 并拆分 SDK 测试后，独立测试 1,596 项通过，2 项跳过。基础检查、11 项范围测试、工作流解析及 AI 新闻测试（70 项通过，2 项跳过）通过。合并前由 GitHub 验证两条路径。回退本次改动可恢复原工作流。未部署运行时，不推进产品里程碑。

CI 审查 · 2026 年 12 月 21 日（PST）· Codex。复现加载验证漏选问题，将其与提案测试分开。成员介绍、工具桥及其 MCP 测试夹具现在会触发原生加载验证。同步 #469 后，12 项范围测试、基础检查和工作流映射验证通过，独立测试 1,609 项通过、2 项跳过。待 GitHub 运行原生验证。

2026-12-21 PST · Codex · R28 · 修复视频策划未操作 X 队列就判失败的问题，精简工作区说明。脚手架及 159 项 CMO 测试通过，跳过一项 Linux 用户权限测试。待 CI 和部署通过后，核实视频路由，保留已启用的三组提醒，单独安装周一和周五的选题及复盘任务并验证投递，再委派一次。

## HERMES-FEASIBILITY · 2026-12-14（PST）

Codex 已完成[迁移研究](../../hermes-study/README.md)。纠正 Claude 误报后，两套框架均通过脚本化编辑验证。重启后找回进程，但轮询未取到最终状态。结论为暂不迁移。先核对逾期任务，再做 Linux 对照试验和授权验证。未部署。
