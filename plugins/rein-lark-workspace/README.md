# Verified Sheets edits / 表格写入与核验

The optional `nori_lark_sheets` action `write_verified` requires
`plugins.entries.rein-lark-workspace.config.verifiedSheetWrites: true`.
It is off by default. Set it to false to stop new requests, including subsequent
steps of a pending edit. Existing `read`, `write` and caller checks remain in place.
During authorized rollout, verify the installed copy in `/opt/nori-lark-workspace`
includes the manifest and both modules before enabling the action.

新操作默认关闭。将上述配置设为 false 即可停用，包括未发出的后续请求。
原有读写与准入检查保持不变。获准发布时，先核对主机安装副本中的清单和两个模块。

```json
{
  "action": "write_verified",
  "params": { "spreadsheet": "book", "range": "Tab!A1:C1" },
  "body": { "expected": [["draft", 1, 2]], "values": [["ready", 1, 3]] }
}
```

Use a sheet ID and two explicit A1 endpoints (repeat the address for one cell).
Both matrices must cover the same rectangle of at most 100 cells within columns
A–IV and rows 1–100000. Use nonblank plain text of at most 1000 UTF-16 units or
finite numbers within the safe integer magnitude. Comparisons preserve type.
Blanks, formulas, merged cells, rich values and incomplete results are unsupported.

使用工作表 ID 和明确起止坐标，单格重复同一地址。新旧矩阵须完整覆盖同一矩形，
最多 100 格，限 A 到 IV 列、1 到 100000 行。仅支持非空纯文本（最多 1000 个
UTF-16 码元）和绝对值不超过安全整数上限的有限数值。按类型逐格比较，
拒绝空白、公式、合并单元格、富内容及不完整响应。

1. [Read the range](https://open.feishu.cn/document/server-docs/docs/sheets-v3/data-operation/reading-a-single-range) with Formula rendering. A difference returns `stale` and A1 coordinates immediately.
2. Only on a match, check [sheet metadata](https://open.feishu.cn/document/server-docs/docs/sheets-v3/spreadsheet-sheet/get) for grid bounds and intersecting merges. The values response alone cannot identify merged anchors.
3. [Write once](https://open.feishu.cn/document/server-docs/docs/sheets-v3/data-operation/write-data-to-a-single-range), check the receipt and reread the same range. Only `verified` confirms an exact readback. `mismatch` lists differences from the proposed values. If the outcome is unknown, inspect current state before deciding on a fresh edit.

**Race window.** The PUT is unconditional. An edit between comparison and PUT
can be overwritten, even if readback matches. A later edit can change the
readback or supersede a verified result. Never retry or reverse a PUT automatically.

旧值不符即返回 `stale` 和差异坐标。匹配后另查工作表元数据以排除越界和合并区域，
只写一次。核对回执后读回原范围，完全一致才返回 `verified`，否则以 `mismatch`
列出差异坐标。PUT 无条件写入，比对后到写入前的并发修改可能被覆盖，即使读回一致
也无法排除。后续编辑也可能改变验证结果。结果未知时先核实现状，禁止自动重试或反写。
