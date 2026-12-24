import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compilePlan, defaultPaths, entry, expect, generatedMarker, projectPath,
  readProjectFile, relativeLink, saveReplace, workflowVersion, rootRules, workflowPolicy, activeRulesPath
} from "../templates/workflow/plan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const templates = resolve(here, "../templates");
const configPath = "docs/.workflow/paths.json";
const playbookPath = "docs/workflow.md";
const templatePath = "docs/.workflow/plan.template.html";
const helperPath = "docs/.workflow/plan.mjs";
const rulesStart = "<!-- init-workflow:begin -->";
const rulesEnd = "<!-- init-workflow:end -->";
const roles = Object.keys(defaultPaths);
const patterns = {
  main: /(?:^|[_ -])(?:prd|gdd|main)(?:$|[_ .-])|需求文档|需求规格|游戏设计文档/i,
  handoff: /handoff|交接|当前项目状态/i,
  changelog: /changelog|decision[-_ ]log|设计决策日志|决策记录|需求变更记录/i,
  plan: /^(?:.*[-_. ])?plan\.json$/i,
  canvas: /^(?:.*[-_. ])?plan\.html$|画布.*\.html$/i
};
const ignored = new Set(["node_modules", "build", "dist", "temp", "vendor", "runs", "generated_images", "init-workflow"]);
const readTemplate = path => readFileSync(resolve(templates, path), "utf8");
const asJSON = value => JSON.stringify(value, null, 2) + "\n";

function parseArgs(args) {
  const [command, ...rest] = args;
  expect(["inspect", "init"].includes(command),
    "用法：node scripts/init.mjs inspect|init --root <项目根> [--project <名称>] [--main|--handoff|--changelog|--plan|--canvas <项目相对路径>]");
  const values = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].slice(2);
    expect(rest[i].startsWith("--") && ["root", "project", ...roles].includes(key) && !Object.hasOwn(values, key),
      "参数无效或重复：" + rest[i]);
    expect(rest[i + 1]?.trim() && !rest[i + 1].startsWith("--"), "参数缺值：" + rest[i]);
    values[key] = rest[i + 1];
  }
  expect(values.root, "请用 --root 指定已确认的项目根目录。");
  return { command, values };
}

function candidatesFor(root) {
  const results = Object.fromEntries(roles.map(role => [role, []]));
  function visit(folder, depth) {
    const path = folder ? resolve(root, folder) : root;
    for (const item of readdirSync(path, { withFileTypes: true })) {
      if (item.name.startsWith(".") || ignored.has(item.name)) continue;
      const name = folder ? folder + "/" + item.name : item.name;
      if (item.isDirectory() && depth < 3) visit(name, depth + 1);
      if (!item.isFile()) continue;
      for (const role of roles) {
        if (extname(item.name).toLowerCase() !== extname(defaultPaths[role])) continue;
        const canvasIndex = role === "canvas" && /^index\.html$/i.test(item.name) && /plan|canvas|画布/i.test(basename(folder));
        if ((patterns[role].test(item.name) || canvasIndex) && name !== defaultPaths[role] && name !== playbookPath) results[role].push(name);
      }
    }
  }
  visit("", 0);
  return results;
}

function readConfig(root) {
  if (!entry(projectPath(root, configPath))) return null;
  const config = JSON.parse(readProjectFile(root, configPath));
  expect(["0.1", workflowVersion].includes(config?.workflowVersion) && config.paths && typeof config.paths === "object",
    "已有工作流配置无法识别：" + configPath);
  return config;
}

function workflowDocV01(root, paths, hasRootRules) {
  const link = (role, name) => "[" + name + "](" + relativeLink(resolve(root, playbookPath), projectPath(root, paths[role])) + ")";
  return [
    "<!-- init-workflow:project-playbook -->", "", "# 项目工作流", "",
    "## 接手", "",
    (hasRootRules ? "先读项目根协作约定，再读" : "从本页接手，先读") + link("handoff", "Handoff") + "确定当前任务。按需查看" +
      link("main", "项目主文档") + "、" + link("plan", "结构化计划") + "和" + link("changelog", "决策日志") + "。",
    "只读咨询或单次查看资料时按任务范围处理。画布入口为" + link("canvas", "开发计划画布") + "，可在浏览器离线打开。", "",
    "## 按发生的变化更新", "",
    "| 文档 | 职责与更新时间 |", "| --- | --- |",
    "| " + link("main", "主文档") + " | 用户确认需求、范围、规则或验收口径后更新对应章节。待确认事项保留原状态。 |",
    "| " + link("handoff", "Handoff") + " | 有实质进展时更新已验证结果、阻塞、接下来要做的事及相应任务 ID。 |",
    "| " + link("changelog", "决策日志") + " | 重大需求、范围或架构决策确认后，追加原规则、新决定、原因及影响。 |",
    "| " + link("plan", "结构化计划") + " | 任务拆分、依赖、状态、验证或人工介入发生变化时，按稳定 ID 更新。 |",
    "| " + link("canvas", "画布") + " | 从计划数据生成。任务详情列出需求来源及人工介入。 |", "",
    "工程实现、已验证结果和人工待验分别记录。Handoff 中可用 `<!-- task:任务-id -->` 引用计划任务。",
    "收尾时对照实际变化和证据核对受影响的文档。", "",
    "## 生成与机械校验", "",
    "从项目根执行。修改计划数据后运行 build，再运行只读的 check。已有独立画布若使用外部生成器，请沿用其构建与检查方式。", "",
    "```sh", "node docs/.workflow/plan.mjs build", "node docs/.workflow/plan.mjs check", "```", "",
    "校验覆盖文件、数据结构、任务 ID、依赖与来源，以及本工具生成的 HTML 是否同步。需求内容、验收证据与本轮更新范围由 Agent 根据任务核对。", ""
  ].join("\n");
}

function workflowDoc(root, paths) {
  return workflowDocV01(root, paths, true)
    .replace("有实质进展时更新已验证结果、阻塞、接下来要做的事及相应任务 ID。", "有实质进展时替换当前状态，写明已验证结果、阻塞、下一步及任务 ID，清除被覆盖的信息。")
    .replace("追加原规则、新决定、原因及影响。", "记录原规则、新决定、原因及影响；淘汰被覆盖且不再有独立价值的历史。")
    .replace("收尾时对照实际变化和证据核对受影响的文档。", workflowPolicy)
    .replace("需求内容、验收证据与本轮更新范围由 Agent 根据任务核对。", "校验还检查活动文档的本地链接和当前受管约束；外部画布单列未验证。需求内容、验收证据、信息有效性与冗余由 Agent 核对。");
}

const chooseRulesFile = activeRulesPath;
const legacyRootRules = [
  rulesStart, "## 项目交接与计划画布", "",
  "接手时先查看 [项目工作流](docs/workflow.md)，按其中的实际路径读取 Handoff，再查相关需求、计划和验证证据。",
  "出现实质进展时，按项目工作流更新受影响的文档，并运行其中的机械校验。",
  rulesEnd
].join("\n");

function addRules(existing) {
  if (existing.includes(rulesStart) || existing.includes(rulesEnd)) {
    expect(existing.split(rulesStart).length === 2 && existing.split(rulesEnd).length === 2,
      "存在重复或不完整的受管根规则，请人工核对。");
    if (existing.includes(rootRules)) return existing;
    expect(existing.includes(legacyRootRules), "已有受管规则经过修改，请人工合并当前 HDD 约束后重试。");
    return existing.replace(legacyRootRules, rootRules);
  }
  return existing.trimEnd() ? existing + (existing.endsWith("\n") ? "\n" : "\n\n") + rootRules + "\n" : rootRules + "\n";
}

function init(root, values, config, candidates) {
  const paths = { ...(config?.paths ?? defaultPaths) };
  for (const role of roles) {
    if (values[role]) {
      expect(!config || paths[role] === values[role], "已初始化的项目使用已有路径配置：" + role + " → " + paths[role]);
      paths[role] = values[role];
    }
    if (!config && !values[role] && !entry(projectPath(root, paths[role])) && candidates[role].length) {
      throw new Error("请确认 " + role + " 的实际入口并显式传入 --" + role + "：" + candidates[role].join("、"));
    }
  }
  const support = new Set([configPath, playbookPath, helperPath, templatePath]);
  for (const role of roles) {
    expect(!support.has(paths[role]) && extname(paths[role]).toLowerCase() === extname(defaultPaths[role]),
      "文档角色的文件类型或位置无效：" + role + " → " + paths[role]);
  }
  const existingRules = chooseRulesFile(root);
  const rules = existingRules ?? "AGENTS.md";
  const rulePaths = [...new Set(["AGENTS.md", rules])];
  const create = new Map();
  const replace = new Map();
  const upgrading = config?.workflowVersion === "0.1";
  const reused = [];
  const stage = (path, generate) => {
    const existing = entry(projectPath(root, path));
    if (existing) {
      expect(existing.isFile(), "目标需要是普通文件：" + path);
      reused.push(path);
      return;
    }
    expect(path.startsWith("docs/"), "所有新文件须位于项目根 docs/：" + path);
    create.set(path, generate());
  };
  const read = path => replace.get(path) ?? create.get(path) ?? readProjectFile(root, path);
  stage(paths.main, () => readTemplate("main.md"));
  stage(paths.handoff, () => readTemplate("handoff.md")
    .replace("(plan.json)", "(" + relativeLink(resolve(root, paths.handoff), resolve(root, paths.plan)) + ")")
    .replace("(plan.html)", "(" + relativeLink(resolve(root, paths.handoff), resolve(root, paths.canvas)) + ")"));
  stage(paths.changelog, () => readTemplate("changelog.md"));
  stage(paths.plan, () => {
    const template = JSON.parse(readTemplate("plan.json"));
    template.project = values.project ?? basename(root);
    return asJSON(template);
  });
  stage(configPath, () => asJSON({ workflowVersion, paths }));
  stage(playbookPath, () => workflowDoc(root, paths));
  stage(helperPath, () => readTemplate("workflow/plan.mjs"));
  stage(templatePath, () => readTemplate("workflow/plan.template.html"));

  if (upgrading) {
    if (!create.has(helperPath)) {
      const digest = createHash("sha256").update(read(helperPath)).digest("hex");
      expect(digest === "e300108c34d705582d2b62c9d86e672761716b9796a52076a033f7a5dae5229a" || read(helperPath) === readTemplate("workflow/plan.mjs"),
        "已有校验器经过修改，请人工核对，未覆盖任何文件。");
      if (read(helperPath) !== readTemplate("workflow/plan.mjs")) replace.set(helperPath, readTemplate("workflow/plan.mjs"));
    }
    if (!create.has(playbookPath) && !read(playbookPath).includes(workflowPolicy)) {
      expect([workflowDocV01(root, paths, true), workflowDocV01(root, paths, false)].includes(read(playbookPath)),
        "已有项目工作流经过修改，请人工合并新版轻量化规则，未覆盖任何文件。");
      replace.set(playbookPath, workflowDoc(root, paths));
    }
    replace.set(configPath, asJSON({ ...config, workflowVersion }));
  }
  expect(read(helperPath) === readTemplate("workflow/plan.mjs"),
    "项目校验器不是当前 Skill 的受管版本；请核对并手动合并，不自动覆盖。");
  expect(read(playbookPath).includes(workflowPolicy), "项目工作流缺少新版轻量化规则，请人工核对。");
  expect(read(playbookPath).startsWith("<!-- init-workflow:project-playbook -->"),
    "保留已有 docs/workflow.md，请先核对项目工作流入口冲突。");
  const expected = compilePlan({ root, paths, read, template: read(templatePath) });
  const canvasExists = entry(projectPath(root, paths.canvas));
  const canvas = canvasExists ? readProjectFile(root, paths.canvas) : null;
  const canvasIsExternal = canvas !== null && !canvas.startsWith("<!doctype html>\n" + generatedMarker);
  stage(paths.canvas, () => expected.html);

  for (const path of rulePaths) {
    const exists = entry(projectPath(root, path));
    const originalRules = exists ? readProjectFile(root, path) : "";
    const nextRules = addRules(originalRules);
    if (!exists) create.set(path, nextRules);
    else if (nextRules !== originalRules) replace.set(path, nextRules);
  }

  for (const [path, contents] of create) {
    const target = projectPath(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents, { flag: "wx" });
  }
  for (const [path, contents] of replace) saveReplace(projectPath(root, path), contents, resolve(root, "docs/.workflow"));
  console.log(asJSON({
    version: workflowVersion, root, paths, created: [...create.keys()], reused,
    updated: [...replace.keys()],
    rules,
    canvas: canvasIsExternal ? "external" : !canvasExists || canvas === expected.html ? "current" : "stale"
  }).trimEnd());
}

try {
  const { command, values } = parseArgs(process.argv.slice(2));
  const root = realpathSync(values.root);
  expect(entry(root)?.isDirectory(), "项目根必须是现有目录。");
  const config = readConfig(root);
  const candidates = config ? null : candidatesFor(root);
  if (command === "inspect") {
    console.log(asJSON({
      root, config, rules: chooseRulesFile(root),
      paths: Object.fromEntries(roles.map(role => {
        const path = values[role] ?? config?.paths[role] ?? defaultPaths[role];
        return [role, { path, exists: !!entry(projectPath(root, path))?.isFile(), candidates: candidates?.[role] ?? [] }];
      }))
    }).trimEnd());
  } else {
    init(root, values, config, candidates);
  }
} catch (error) {
  console.error("初始化未完成：" + error.message);
  process.exitCode = 1;
}
