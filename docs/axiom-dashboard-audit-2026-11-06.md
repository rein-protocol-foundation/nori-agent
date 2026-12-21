# Axiom Dashboard 清理与复核（2026-11-06）

## 结论

演示面板已清理；Nori 主面板、OTel 追踪面板和三条生产 Monitor 已复核。
**已建立并保存适配 Nori 实际字段的可编辑生产 GenAI 面板，八个图表均通过真实查询验证。自动生成的只读模板自身仍有字段兼容错误；生产使用新面板。**

## 已完成

- 移除 `HTTP logs` 示例 Dashboard。
- 移除外部共享演示数据集 `otel-demo-genai`、`otel-demo-traces` 的本组织挂载；重新加载列表后，相关演示集成面板已消失。
- `Nori Observability` 最近 24 小时的六个图表均返回结果，没有字段错误。Messages 图表只有 `nori-slack` 完成事件；Gateway RPC 图表包含 `nori-slack` 和 `nori-discord`。缺少曲线不等于健康或零请求。
- `OpenTelemetry Traces (nori-traces)` 返回实际生产追踪、服务及延迟结果，没有观察到字段错误。
- `Usage` 返回组织实际用量；部分同比项显示 `No data`，不能解释为查询配置错误。
- Monitor 清单只有 `Nori · High error rate`、`Nori · High p95 latency`、`Nori · Repeated failures`。三条均显示 `Normal`，频率为 5 分钟，均绑定 Slack；未发现测试 Monitor。

没有删除 Nori 生产遥测、改变告警阈值或重启服务。本次没有重新发送测试通知，也没有执行生产规则的故障触发验收。

## 原因：Axiom 自动 GenAI 模板只读且字段不兼容

`Generative AI Overview (nori-traces)` 由 Axiom 自动生成。列表操作菜单中
`Edit dashboard` 和 `Delete dashboard` 都被禁用，只提供 Fork。

已检查的一条失败查询直接引用 `['attributes.gen_ai.provider.name']`；
当前数据集导出的 provider 字段是 `attributes.gen_ai.system`。虽然模板
前面用 `column_ifexists` 派生了 `provider`，后续过滤仍直接访问缺失字段，
因此筛选值为空也会产生 `invalid field` 错误。

查询修复应在派生 provider 时兼容旧字段，并让过滤条件引用派生值，例如：

```kusto
| extend provider=coalesce(
    column_ifexists('attributes.gen_ai.provider.name', ''),
    column_ifexists('attributes.gen_ai.system', ''))
| where isempty(param_provider) or provider == param_provider
```

上述兼容方式现已应用到新的生产面板；没有修改只读模板。此前尝试通过虚拟字段配置兼容映射未成功，已取消表单，
没有保存字段或注入合成遥测。没有创建带错误的 Fork 副本。

自动模板自身的修复或隐藏仍需 Axiom 支持；本次按用户要求采用受支持的可编辑生产面板，并逐项验证查询。没有删除生产数据集或字段，也不声称原自动模板已修复。

## 当前清单

| Dashboard | 结果 |
| --- | --- |
| [Nori GenAI · Production](https://app.axiom.co/rein-protocol-foundation-qzel/dashboards/uid/nori-genai-production) | 八图真实数据查询通过；切换服务后需重新加载页面，详见下文 |
| Nori Observability | 六个生产图表正常返回结果；目前为 Private |
| OpenTelemetry Traces (nori-traces) | 自动生产追踪视图，已返回结果 |
| Usage | 自动组织用量视图，已返回结果 |
| Generative AI Overview (nori-traces) | 自动只读模板；字段兼容问题仍未解决 |

生产告警入口和规则口径见 [可观测性运维说明](observability-status-zh.md)。

## 新生产 GenAI 面板验收

入口：[Nori GenAI · Production](https://app.axiom.co/rein-protocol-foundation-qzel/dashboards/uid/nori-genai-production?v_param_service=&vm_param_service=optional&t_qr=1d)。

八个查询保存在 [axiom-genai-queries.json](../config/axiom-genai-queries.json)，这是查询清单，不是可直接导入的 Axiom Dashboard 布局文件。
所有查询限定 `nori-traces`、`production` 环境与 `nori-slack` / `nori-discord`，排除本地和安装阶段遥测；`param_service` 提供服务筛选。

| 图表 | 统计口径与验收 |
| --- | --- |
| Model requests · volume | 推理操作 Span 数；排除独立 model.usage 记录，真实结果通过 |
| Model requests · error rate (%) | OTEL error 标记 / 模型请求数 × 100，真实结果通过 |
| Model requests · p50 / p95 latency (ms) | 模型请求 duration / 1ms，真实结果通过 |
| Reported usage · input / output tokens | 仅汇总 openclaw.model.usage 的输入/输出 Token，真实结果通过 |
| Tools · executions / errors | execute_tool Span 数与错误数，真实结果通过，能显示实际非零工具错误 |
| Tools · p50 / p95 latency (ms) | 工具 Span 时长分位数，真实结果通过 |
| Usage records · model & token coverage | 用量记录数、输入/输出字段覆盖数、Token 总数和最新时间，真实结果通过 |
| GenAI spans · source & freshness | 按服务、Span 名和 operation 分组，展示计数、错误数和最新时间，真实结果通过 |

验证使用现存生产数据，没有为了验收注入遥测、发送业务消息或制造故障。
完成最近 30 分钟及最近一天的查询、保存后重新加载、Slack / Discord 服务筛选，以及接入前的空窗口（2026-11-01 00:00–01:00 America/Los_Angeles）检查。
空窗口下分位数、错误率和 Token 图显示 No data，count 聚合可能显示零值或空分组行；它们仅表示该窗口没有匹配事件，不能证明服务健康。所有图表未观察到 invalid field 或查询错误。

### 已知 Axiom 页面限制

切换 Service 后，部分图表会保留先前结果，来源表可能先更新。**切换服务后必须重新加载浏览器页面**，并核对图例与明细表中的服务名称；单击面板刷新按钮不足以保证所有图表同步。重新加载后 Slack 和 Discord 的独立视图均返回对应服务的数据。面板说明中已明确写入此操作要求。这属于本次观察到的页面行为，不能声称筛选器热切换已经完全正常。

### 解释边界

- 请求 Span 可能显示路由模型 `general`，用量记录显示实际底层模型；两者不是同一种计数。
- 用量记录不等同于每次请求。字段覆盖率仅覆盖已有用量记录，不能证明全部请求都报告 Token。
- 输入 Token 可能包含缓存部分；没有已验证的计费覆盖，因此不展示推算费用。
- 原只读 GenAI 模板保持原状；生产入口使用新面板。原有 Monitor、通知器与阈值没有变更，本次也不构成告警规则的故障触发验收。
