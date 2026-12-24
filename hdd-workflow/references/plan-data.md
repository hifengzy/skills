# 结构化计划 V1

`schemaVersion` 为 `1`。模板为新项目准备三列阶段、三条泳道和空任务。可按项目改阶段与泳道。模板保留原 Demo 的分泳道路径图、任务列表、状态筛选、人工介入详情和可点开的上下游。

| 字段 | 约定 |
| --- | --- |
| `project`、`snapshotDate` | 项目名与计划快照日期。空计划可将日期设为 `null`。有任务时填 `YYYY-MM-DD`。 |
| `stages`、`tracks` | 顺序决定排列。每项有稳定 `id` 和中文或项目原语言 `label`，泳道还有 `description`。 |
| `focusStage` | 高亮并定位指定阶段。`null` 关闭定位，省略时沿用存在的 `current` 阶段。 |
| `sources` | 字典，键为来源 ID。条目使用 `label` 和项目相对 `path`，可引用现有模块文件。 |
| `tasks` | 每项包含稳定 `id`、`track`、`stage`、`title`、`summary`、`detail`、`status`、`basis`、`human` 和 `sources`。可用 `code` 放里程碑或决策编号。 |
| `edges` | 每项包含 `fromId`、`toId`、`kind`。用 `flow` 表示主流转，用 `branch` 表示并行支线或建议衔接，可加 `note`。任一有向闭环都会报错。 |
| `sourceCommit` | 可选，已查验的工程记录基线。 |

ID 使用小写英文字母开头，后续可用字母、数字和连字符。

- `status` 用 `planned`、`ready`、`in-progress`、`verify`、`decision`、`waiting`、`done` 或 `explore`。
- `basis` 用 `documented` 或 `proposed`。`proposed` 在详情中标明拟议。
- `human.type` 用 `none`、`decide`、`approve`、`test` 或 `prepare`。需要人工的节点填写 `action`、`preparation`、`when`。
- `tasks[].sources` 是 `{ "id": "main", "section": "首版范围" }` 一类的条目数组，资料待关联时可为空。确需点击到具体段落时，在 Markdown 插入 `<a id="release-scope"></a>`，并在条目加 `"anchor": "release-scope"`。校验器可检查这种显式锚点。
- Handoff 可用 `<!-- task:release-scope -->` 引用任务 ID。校验器检查标记存在的引用。普通叙述和资料章节描述由 Agent 核对。
- 未实施、已实现和等待人工体验可拆成不同节点。每轮更新按实际验证写明证据。任务详情中的相关需求可跳转，页脚也提供三个正式文档入口。
