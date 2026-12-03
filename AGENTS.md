# 🛠 Repository development rules / 仓库开发规则

**Agents must read and follow the full repository policy before beginning work.** It covers model routing, delegation, verification, usage reporting and organizational boundaries. / **Agent 开工前须阅读并遵循完整仓库规则。** 其中包含模型路由、委派、验证、用量报告及组织权限边界。[Full policy / 完整规则](docs/agent/reference/repository-development.md)

| When / 场景 | Apply this rule / 执行规则 |
| --- | --- |
| 🔧 Changing behavior / 修改行为 | Read the setup and plugin contracts, preserve native capabilities and test the affected callers. / 先阅读环境与插件契约，保留原生能力并验证调用方。 |
| 🔐 Handling data / 处理数据 | Keep secrets, real member records and runtime memory out of Git. Develop against synthetic fixtures. / 凭证、真实成员记录与运行记忆不得提交到 Git，开发使用合成样例。 |
| 🧩 Extending OpenClaw / 扩展运行时 | Use public SDK interfaces. Keep the upstream submodule read-only. / 使用公共 SDK 接口，上游子模块只读。 |
| 🌲 Creating worktrees / 新建工作树 | Don't initialize `vendor/openclaw` in a new worktree unless the task changes OpenClaw module code (a pin bump, an upgrade or an upstream patch). Skip `git submodule update --init`, and leave the submodule out when a tool offers to include nested repositories. Native OpenClaw checks run in CI. When the submodule is needed, clone it from a local mirror rather than GitHub, and remove the worktree once its PR is merged or closed. / 新建工作树时不要初始化 `vendor/openclaw`，除非任务要改 OpenClaw 模块代码（更新 pin、升级版本或修改上游补丁）。不运行 `git submodule update --init`，工具提供"包含嵌套仓库"选项时也不要带上该子模块。依赖原生 OpenClaw 的检查交给 CI。确需初始化时从本地镜像克隆，不从 GitHub 拉取；PR 合并或关闭后删除该工作树。 |
| ✅ Handing off / 交接 | Record checks, failures and remaining acceptance work. Follow the full policy for dated records and token reporting. / 记录验证、失败项及待验收事项，依完整规则维护交接与用量记录。 |
| 🕒 Reporting times / 报告时间 | Write times in task reports, status updates, handoffs and token-usage lines in Los Angeles time (America/Los_Angeles), labeled PST or PDT as in effect on that date, not UTC. Convert UTC from logs and APIs; raw log or evidence excerpts may keep their original UTC. / 任务报告、进度更新、交接及 token 用量行中的时间一律使用洛杉矶时间（America/Los_Angeles），按当日实际时区标注 PST 或 PDT，不用 UTC；日志与接口中的 UTC 时间须换算，原始日志或证据摘录可保留原有 UTC。 |

Runtime policy lives in the agent workspace. Live account operations, external sends and deployment require explicit authorization. / 运行策略位于 Agent 工作区。操作真实账号、对外发送与部署均须明确授权。
