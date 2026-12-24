---
name: hdd-workflow
description: 初始化、接入或补齐项目的 HDD 文档工作流。用户要求新建项目协作约定、识别已有 PRD/GDD 与 Handoff、补建需求和决策日志、引入结构化计划或开发计划画布时使用。为项目安装可离线查看的 HTML 泳道画布和机械校验命令。普通接手、例行交接和只读咨询沿用项目约定。
compatibility: 需要 Node.js 18 或以上及对目标项目 docs 目录的写入权限。生成画布在现代浏览器中离线运行。
metadata:
  version: "0.1"
---

# HDD Workflow

为已获授权的项目初始化或补建 HDD（Handoff-Driven Development）工作流。以下命令中的 `SKILL_DIR` 是本文件所在目录，`PROJECT_ROOT` 是已经核对的目标项目根。脚本和模板随本 Skill 存放，可直接按路径调用。

## 1. 识别实际入口

1. 确认目标项目根和本次写入范围。从子目录工作时按实际仓库或子项目边界定位。先读适用的 `AGENTS.md`、项目入口和已有 Handoff。
2. 运行只读探测：

   ```sh
   node "$SKILL_DIR/scripts/init.mjs" inspect --root "$PROJECT_ROOT"
   ```

3. 核对主需求、Handoff、决策日志、结构化计划和画布五种职责。优先复用项目约定中实际使用的入口。探测列出的文件名是线索，实际职责需要看正文和引用。主文档可以是指向模块规格的入口。遇到两个可能的正式来源，按现有规则、引用和记录判断；核心归属仍冲突时再向用户确认。
4. 已有等价文件时，记录它的实际相对路径。旧计划数据或画布格式不兼容时保留原文件，指出具体缺口。仅在本次授权包含改造时适配数据或建立新画布入口。

## 2. 补齐需要的文件

无现成入口时使用 `docs/main.md`、`docs/handoff.md`、`docs/changelog.md`、`docs/plan.json`、`docs/plan.html`。项目根没有 `docs/` 时创建。所有新增文件均在目标项目根的 `docs/` 下。

```sh
node "$SKILL_DIR/scripts/init.mjs" init --root "$PROJECT_ROOT" --project "项目名"
```

旧项目按探测结果加 `--main "旧相对路径"`、`--handoff "旧相对路径"`、`--changelog "旧相对路径"`、`--plan "旧相对路径"`、`--canvas "旧相对路径"` 中适用的参数。和原文件并列创建新画布时，仅在用户要求更新或接入新画布时显式传入 `--canvas docs/plan.html`。如候选文件职责不同，也可显式选择标准路径。命令保留已有文件，后续重复运行复用已登记的路径，并报告需处理的画布状态。

- `docs/workflow.md` 写明实际路径、文档职责、接手顺序和按事件更新的规则。`docs/.workflow/` 存放项目自己的路径配置、生成器和 HTML 模板，日常运行不依赖 Skill。
- 根目录已有适用的 Agent 约定时，附加一个可重复识别的工作流入口。若没有，则以 `docs/workflow.md` 为入口，在当前任务显式读取它，并告知用户未来可从已有根约定链接此页。所有新增文件仍落在 `docs/`。
- 有已确认的需求或任务资料时，可按本次授权填入缺失文档。保留未确认项的状态，依据证据填写实施和验收，不凭空补排期或结论。要写计划节点时读 [计划数据约定](references/plan-data.md)。

## 3. 核验交付

从目标项目根运行：

```sh
node docs/.workflow/plan.mjs check
```

修改计划后先运行 `node docs/.workflow/plan.mjs build`，再运行 `check`。已有未托管的 HTML 交由原生成器验证，在交付中说明其实际验证状态。

机械校验覆盖登记文件、JSON 结构、任务 ID 与依赖、结构化来源和 Handoff 引用，以及托管 HTML 是否与计划数据及模板一致。是否应该在本轮更新某份文档、需求和证据是否正确，由执行任务的 Agent 按项目约定核对。日常交接直接使用项目内脚本。

交付指出新增和复用的路径、根协作入口及实际核验结果。预览需求优先打开生成的 `docs/plan.html`。显式只读任务运行探测即可。
