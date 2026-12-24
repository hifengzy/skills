import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const workflowVersion = "0.2";
export const generatedMarker = "<!-- init-workflow:generated-plan -->";
export const defaultPaths = {
  main: "docs/main.md", handoff: "docs/handoff.md", changelog: "docs/changelog.md",
  plan: "docs/plan.json", canvas: "docs/plan.html"
};

export const rulesStart = "<!-- init-workflow:begin -->";
export const rulesEnd = "<!-- init-workflow:end -->";
export const rootRules = [
  rulesStart, "## HDD 协作与文档纪律", "",
  "接手先读 [项目工作流](docs/workflow.md) 与 Handoff，按当前任务读取相关来源；禁止无差别扫描文档。",
  "必须优先更新已有文档；仅在存在独立、持续价值时新增，并说明理由。",
  "同一需求、规则、任务或状态只有一个权威来源，其余使用引用而非复制。",
  "Handoff 仅保留当前状态、实际验证、阻塞和下一步，禁止累积会话或历史流水账。",
  "有实质变更时同步淘汰被替代的信息；无独立价值的旧文档在核对引用后删除，通过 Git 历史追溯，不另建冗余归档。",
  "交付前检查受影响文档的准确性、时效、冗余、引用及计划同步，执行项目工作流的校验；只读任务不写文档。",
  rulesEnd
].join("\n");
export const workflowPolicy = [
  "## 轻量化与收尾", "",
  "- 先定位权威文档，更新对应章节；新增专项文档前说明其独立价值、使用场景及入口，不能只为记录本次会话。",
  "- 区分现行规则（主文档）、任务状态与依赖（Plan）、当前进展/阻塞（Handoff）、重大取舍（决策日志）。允许短摘要和引用，禁止复制整段规则、任务表或报告。",
  "- Handoff 每轮替换失效状态；计划删掉不再影响当前依赖或验收的完成/取消任务及对应连线、来源、Handoff 引用；不要虚构进展。",
  "- 清理前确认无代码、构建、资产来源、外部约束或当前验收依赖；保留必要的原始证据或依法/按用户要求保留的记录，标明用途及按需读取。未受授权或归属存疑时不擅自删除。",
  "- 删除或合并前核对引用；有 Git 历史时用它追溯，未纳入版本控制且不可恢复的原始材料先征得授权。禁止为已失效的普通记录新增归档文档。",
  "- 收尾：核对本轮变更与证据 → 更新权威来源 → 清理失效/重复信息 → 核对引用和依赖 → 按需 build → check；报告实际结果、警告及仍需人工核对的事项。",
  "- check 仅检查机械条件：登记文档、规则入口、受管活动 Markdown 的本地文件链接、计划结构、依赖、来源及画布同步。Handoff 默认超过 8192 UTF-8 字节时给出软警告（配置 handoffWarningBytes 可调整）；语义过期、重复和必要性由 Agent 审查，不以字数强制删内容。"
].join("\n");

export function activeRulesPath(root) {
  const override = entry(projectPath(root, "AGENTS.override.md"));
  if (override && readProjectFile(root, "AGENTS.override.md").trim()) return "AGENTS.override.md";
  return entry(projectPath(root, "AGENTS.md")) ? "AGENTS.md" : null;
}

function markdownTargets(content) {
  // Standard inline Markdown destinations and reference definitions.
  // Ignore fenced code and inline code examples; no external/network checks.
  const lines = content.split(/\r?\n/);
  let fence = null;
  const targets = [];
  for (let line of lines) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence || /^(?: {4}|\t)/.test(line)) continue;
    line = line.replace(/(`+).*?\1/g, "").replace(/<!--.*?-->/g, "");
    const ref = line.match(/^ {0,3}\[[^\]]+\]:\s*(<[^>]+>|\S+)/);
    if (ref) targets.push(ref[1]);
    for (const match of line.matchAll(/(?<!\\)\]\(/g)) {
      let start = match.index + 2;
      while (/\s/.test(line[start] ?? "")) start++;
      if (line[start] === "<") {
        const end = line.indexOf(">", start + 1);
        if (end >= 0) targets.push(line.slice(start, end + 1));
        continue;
      }
      let end = start, depth = 0;
      while (end < line.length) {
        const ch = line[end];
        if (ch === "\\" && end + 1 < line.length) { end += 2; continue; }
        if (ch === "(") depth++;
        if (ch === ")" && depth-- === 0) break;
        if (/\s/.test(ch) && depth === 0) break;
        end++;
      }
      if (end > start) targets.push(line.slice(start, end));
    }
  }
  return targets.map(raw => raw.replace(/^<|>$/g, "").replace(/\\([() ])/g, "$1"));
}

function hasCurrentRules(content) {
  return content.includes(rootRules) && content.split(rulesStart).length === 2 && content.split(rulesEnd).length === 2;
}

export function auditProject({ root, paths, config, read = path => readProjectFile(root, path) }) {
  const rulesPath = activeRulesPath(root);
  expect(rulesPath && entry(projectPath(root, "AGENTS.md")) && hasCurrentRules(read("AGENTS.md")) && hasCurrentRules(read(rulesPath)), "项目协作规则缺少当前 HDD 受管约束，请重新运行 Skill init 或人工合并。");
  const workflow = read("docs/workflow.md");
  expect(workflow.includes(workflowPolicy), "项目工作流缺少当前轻量化约束，请重新运行 Skill init 或人工合并。");
  const plan = JSON.parse(read(paths.plan));
  const documents = new Set([paths.main, paths.handoff, paths.changelog, "docs/workflow.md", "AGENTS.md", rulesPath,
    ...Object.values(plan.sources).map(source => source.path).filter(path => /\.md$/i.test(path))]);
  const errors = [];
  for (const path of documents) {
    const from = projectPath(root, path);
    for (const raw of markdownTargets(read(path))) {
      if (!raw || raw.startsWith("#") || raw.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
      let decoded;
      try { decoded = decodeURIComponent(raw.split(/[?#]/)[0]); } catch { errors.push(path + " → " + raw); continue; }
      if (!decoded) continue;
      const target = decoded.startsWith("/") ? resolve(root, "." + decoded) : resolve(dirname(from), decoded);
      const rel = relative(root, target);
      if (rel === "") continue;
      if (isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep)) { errors.push(path + " → " + raw); continue; }
      try { if (!entry(projectPath(root, rel.split(sep).join("/")))) errors.push(path + " → " + raw); }
      catch { errors.push(path + " → " + raw); }
    }
  }
  expect(errors.length === 0, "活动文档本地链接无效：\n" + errors.join("\n"));
  const limit = config.handoffWarningBytes ?? 8192;
  expect(Number.isSafeInteger(limit) && limit > 0, "handoffWarningBytes 必须为正整数。");
  const bytes = Buffer.byteLength(read(paths.handoff), "utf8");
  return bytes > limit ? ["Handoff " + bytes + " 字节超过建议 " + limit + " 字节；请人工检查快照是否膨胀。"] : [];
}

const statusNames = new Set(["done", "in-progress", "ready", "decision", "verify", "waiting", "planned", "explore"]);
const humanTypes = new Set(["none", "decide", "approve", "test", "prepare"]);
const docLabels = { main: "项目主文档", handoff: "项目交接", changelog: "决策日志" };
const idPattern = /^[a-z][a-z0-9-]*$/;
const templateToken = "__PLAN_DATA__";

export function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function entry(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function projectPath(root, path) {
  expect(hasText(path) && !isAbsolute(path) && !path.includes("\\"), "需要项目相对路径：" + path);
  const parts = path.split("/");
  expect(parts.every(part => part && part !== "." && part !== ".."), "路径包含无效片段：" + path);
  let target = root;
  for (const part of parts) {
    target = resolve(target, part);
    expect(!entry(target)?.isSymbolicLink(), "路径不能通过符号链接：" + path);
  }
  return target;
}

export function readProjectFile(root, path) {
  const target = projectPath(root, path);
  expect(entry(target)?.isFile(), "缺少项目文件：" + path);
  return readFileSync(target, "utf8");
}

export function relativeLink(from, to) {
  return relative(dirname(from), to).split(sep).map(encodeURIComponent).join("/");
}

export function saveReplace(path, contents, temporaryDirectory = dirname(path)) {
  const temporary = resolve(temporaryDirectory, ".workflow-" + randomUUID() + ".tmp");
  try {
    writeFileSync(temporary, contents, { flag: "wx", mode: entry(path)?.mode & 0o777 || 0o644 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function collectIds(items, label, allowEmpty) {
  expect(Array.isArray(items) && (allowEmpty || items.length > 0), label + "需要有效数组。");
  const ids = new Set();
  for (const item of items) {
    expect(isRecord(item) && typeof item.id === "string" && idPattern.test(item.id), label + " ID 无效：" + item?.id);
    expect(!ids.has(item.id), label + " ID 重复：" + item.id);
    ids.add(item.id);
  }
  return ids;
}

function checkEdges(edges, ids) {
  expect(Array.isArray(edges), "edges 需要数组。");
  const seen = new Set();
  const next = new Map([...ids].map(id => [id, []]));
  const remaining = new Map([...ids].map(id => [id, 0]));
  for (const edge of edges) {
    const { fromId, toId, kind, note } = edge ?? {};
    const name = fromId + " → " + toId;
    expect(ids.has(fromId) && ids.has(toId) && fromId !== toId, "任务流转端点无效：" + name);
    expect(["flow", "branch"].includes(kind) && !seen.has(name), "任务连线类型无效或重复：" + name);
    expect(note === undefined || hasText(note), "任务连线说明无效：" + name);
    seen.add(name);
    next.get(fromId).push(toId);
    remaining.set(toId, remaining.get(toId) + 1);
  }
  const queue = [...ids].filter(id => remaining.get(id) === 0);
  for (const id of queue) {
    for (const target of next.get(id)) {
      const count = remaining.get(target) - 1;
      remaining.set(target, count);
      if (count === 0) queue.push(target);
    }
  }
  expect(queue.length === ids.size, "任务流转存在闭环。");
}

function pathConfiguration(paths) {
  expect(isRecord(paths), "项目文档路径配置无效。");
  const ordered = Object.keys(defaultPaths).map(key => paths[key]);
  expect(ordered.every(hasText) && new Set(ordered).size === ordered.length, "各文档角色需要唯一且有效的路径。");
  return paths;
}

function validDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function sourceLinks(sources, root, canvasPath, read) {
  expect(isRecord(sources), "sources 需要对象。");
  return Object.fromEntries(Object.entries(sources).map(([id, source]) => {
    expect(idPattern.test(id) && isRecord(source) && hasText(source.label), "来源配置无效：" + id);
    const path = projectPath(root, source.path);
    read(source.path);
    return [id, { label: source.label, path: source.path, href: relativeLink(canvasPath, path) }];
  }));
}

function checkTasks(plan, read) {
  expect(plan.schemaVersion === 1 && hasText(plan.project), "plan.json 需要 schemaVersion 1 和项目名称。");
  const stageIds = collectIds(plan.stages, "阶段", false);
  const trackIds = collectIds(plan.tracks, "泳道", false);
  const taskIds = collectIds(plan.tasks, "任务", true);
  expect(plan.snapshotDate === null ? taskIds.size === 0 : validDate(plan.snapshotDate),
    "有任务时 snapshotDate 需要有效的 YYYY-MM-DD 日期。");
  expect(plan.focusStage === undefined || plan.focusStage === null || stageIds.has(plan.focusStage), "focusStage 引用了不存在的阶段。");
  expect(plan.sourceCommit === undefined || (typeof plan.sourceCommit === "string" && /^[a-f0-9]{7,40}$/.test(plan.sourceCommit)),
    "sourceCommit 需要有效的提交摘要。");
  expect(plan.stages.every(stage => hasText(stage.label)), "每个阶段需要名称。");
  expect(plan.tracks.every(track => hasText(track.label) && typeof track.description === "string"), "每个泳道需要名称和说明字段。");
  const hasDeclaredAnchor = (path, anchor) => {
    const text = read(path);
    return [...text.matchAll(/<(?:a|span)\s+[^>]*\bid=["']([a-z][a-z0-9-]*)["'][^>]*>/gi)].some(match => match[1] === anchor);
  };
  for (const { id, track, stage, title, summary, detail, status, basis, human, sources, code } of plan.tasks) {
    expect(trackIds.has(track) && stageIds.has(stage), "任务的阶段或泳道无效：" + id);
    expect([title, summary, detail].every(hasText) && (code === undefined || hasText(code)), "任务缺少可读内容：" + id);
    expect(statusNames.has(status) && ["documented", "proposed"].includes(basis), "任务状态或依据无效：" + id);
    expect(humanTypes.has(human?.type), "人工介入类型无效：" + id);
    if (human.type !== "none") {
      expect([human.action, human.preparation, human.when].every(hasText), "人工介入需要动作、准备和时机：" + id);
    }
    expect(Array.isArray(sources), "任务来源需要数组：" + id);
    for (const ref of sources) {
      expect(isRecord(ref) && Object.hasOwn(plan.sources, ref.id) && hasText(ref.section), "任务来源引用无效：" + id);
      if (ref.anchor !== undefined) {
        expect(idPattern.test(ref.anchor) && hasDeclaredAnchor(plan.sources[ref.id].path, ref.anchor),
          "来源锚点不存在：" + id + " → " + ref.id + "#" + ref.anchor);
      }
    }
  }
  checkEdges(plan.edges, taskIds);
  return taskIds;
}

export function compilePlan({ root, paths, template, read = path => readProjectFile(root, path) }) {
  pathConfiguration(paths);
  const canvasPath = projectPath(root, paths.canvas);
  const documents = Object.entries(docLabels).map(([role, label]) => {
    const path = paths[role];
    read(path);
    return { label, href: relativeLink(canvasPath, projectPath(root, path)) };
  });
  const rawPlan = read(paths.plan);
  let plan;
  try {
    plan = JSON.parse(rawPlan);
  } catch {
    throw new Error(paths.plan + " 不是有效 JSON。");
  }
  expect(isRecord(plan), paths.plan + " 需要 JSON 对象。");
  const sources = sourceLinks(plan.sources, root, canvasPath, read);
  const ids = checkTasks(plan, read);
  const handoff = read(paths.handoff).replace(/`+[^`\n]*`+/g, "");
  const references = handoff.matchAll(/<!--\s*task\s*:\s*([^\s<>]+)\s*-->/g);
  for (const [, id] of references) expect(ids.has(id), "Handoff 引用了不存在的任务：" + id);
  for (const task of plan.tasks) {
    task.sources = task.sources.map(ref => ({
      ...ref, href: sources[ref.id].href + (ref.anchor ? "#" + encodeURIComponent(ref.anchor) : "")
    }));
  }
  expect(template.includes(generatedMarker) && template.split(templateToken).length === 2, "画布模板无效。");
  const serialized = JSON.stringify({
    ...plan, documents, sources, focusStage: plan.focusStage === undefined && plan.stages.some(stage => stage.id === "current") ? "current" : (plan.focusStage ?? null)
  }).replaceAll("<", "\\u003c");
  const fingerprint = createHash("sha256").update(rawPlan).digest("hex");
  const html = template.replace(templateToken, () => serialized)
    .replace(generatedMarker, generatedMarker + "\n<!-- plan-sha256: " + fingerprint + " -->");
  return { html, tasks: ids.size, edges: plan.edges.length };
}

function run() {
  const command = process.argv[2];
  expect(process.argv.length === 3 && ["build", "check"].includes(command),
    "用法：node docs/.workflow/plan.mjs build|check");
  const directory = dirname(fileURLToPath(import.meta.url));
  const root = realpathSync(resolve(directory, "../.."));
  const config = JSON.parse(readProjectFile(root, "docs/.workflow/paths.json"));
  expect(config.workflowVersion === workflowVersion, "项目工作流版本与本地校验器不匹配。");
  const template = readProjectFile(root, "docs/.workflow/plan.template.html");
  const { paths } = config;
  const result = compilePlan({ root, paths, template });
  const canvas = projectPath(root, paths.canvas);
  const existing = entry(canvas) ? readProjectFile(root, paths.canvas) : null;
  const external = existing !== null && !existing.startsWith("<!doctype html>\n" + generatedMarker);
  if (command === "check") {
    for (const warning of auditProject({ root, paths, config })) console.warn("警告：" + warning);
    if (external) console.warn("警告：外部画布未验证，请使用其原生成工具：" + paths.canvas);
    else expect(existing === result.html, "画布缺失或已过期，运行 node docs/.workflow/plan.mjs build。");
  } else if (existing !== result.html) {
    expect(!external, "保留已有外部画布，请使用其原生成工具：" + paths.canvas);
    expect(paths.canvas.startsWith("docs/"), "新版画布只能写入项目根 docs/。");
    saveReplace(canvas, result.html);
  }
  console.log((external ? "结构检查通过（外部画布未验证）" : "通过") + " · " + result.tasks + " 个任务 · " + result.edges + " 条连线 · " + paths.canvas);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
  } catch (error) {
    console.error("检查失败：" + error.message);
    process.exitCode = 1;
  }
}
