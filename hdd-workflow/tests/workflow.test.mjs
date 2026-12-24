import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { rootRules, workflowPolicy } from "../templates/workflow/plan.mjs";

const skill = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const legacy = process.env.HDD_V01_SKILL_DIR;
const read = (root, path) => readFileSync(join(root, path), "utf8");
function write(root, path, value) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, value);
}
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "hdd-v02-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function run(script, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}
const init = (root, ...args) => run(join(skill, "scripts/init.mjs"), "init", "--root", root, ...args);
const check = root => run(join(root, "docs/.workflow/plan.mjs"), "check");
const build = root => run(join(root, "docs/.workflow/plan.mjs"), "build");
function ok(result) { assert.equal(result.status, 0, result.output); return result.output; }
function fail(result, pattern) { assert.notEqual(result.status, 0, result.output); assert.match(result.output, pattern); }
function snapshot(root, dir = "") {
  const files = {};
  for (const name of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) Object.assign(files, snapshot(root, path));
    else files[path] = [read(root, path), statSync(join(root, path)).mtimeMs];
  }
  return files;
}
test("empty project: inspect read-only, rules installed, init idempotent", t => {
  const root = project(t);
  ok(run(join(skill, "scripts/init.mjs"), "inspect", "--root", root));
  assert.deepEqual(snapshot(root), {});
  ok(init(root));
  assert.match(read(root, "docs/.workflow/paths.json"), /"workflowVersion": "0.2"/);
  assert.ok(read(root, "AGENTS.md").includes(rootRules));
  assert.ok(read(root, "docs/workflow.md").includes(workflowPolicy));
  assert.match(read(root, "docs/main.md"), /待确认/);
  const before = snapshot(root);
  ok(init(root)); ok(check(root));
  assert.deepEqual(snapshot(root), before);
});
test("existing project: preserve existing sources and both rules files", t => {
  const root = project(t);
  const originals = {"设计/GDD.md":"# 现行设计\n", "交接.md":"# 当前任务\n", "决策记录.md":"# 已确认取舍\n", "AGENTS.md":"# 工程规则\n", "AGENTS.override.md":"# 本地规则\n"};
  for (const [path, value] of Object.entries(originals)) write(root, path, value);
  fail(init(root), /请确认/);
  ok(init(root, "--main", "设计/GDD.md", "--handoff", "交接.md", "--changelog", "决策记录.md"));
  for (const [path, value] of Object.entries(originals)) assert.ok(read(root, path).startsWith(value));
  assert.ok(read(root,"AGENTS.md").includes(rootRules));
  assert.ok(read(root,"AGENTS.override.md").includes(rootRules));
  ok(check(root));
});
test("mechanical checks: links, code examples, URL, Unicode, reference and nested parentheses", t => {
  const root = project(t); ok(init(root));
  write(root,"docs/素材 (1).md","# 素材");
  write(root,"docs/main.md", "# 主文档\n[素材](<素材 (1).md>)\n[引用][ref]\n[ref]: %E7%B4%A0%E6%9D%90%20%281%29.md\n[网络](https://example.com)\n[节](#anchor)\n`[示例](missing.md)`\n```md\n[示例](missing.md)\n```\n");
  ok(check(root));
  write(root,"docs/main.md",read(root,"docs/main.md")+"\n[失效](gone.md)\n");
  fail(check(root), /活动文档本地链接无效.*\n.*gone\.md/);
  write(root,"docs/main.md","# 主文档\n");
  ok(check(root));
  write(root,"AGENTS.md","# 缺失");
  fail(check(root), /受管约束/);
  ok(init(root)); ok(check(root));
});
test("soft Handoff budget; configuration; old canvas and reference invariants", t => {
  const root = project(t); ok(init(root));
  write(root,"docs/handoff.md","# 当前\n"+"现".repeat(4000));
  assert.match(ok(check(root)), /警告：Handoff/);
  const path="docs/.workflow/paths.json", config=JSON.parse(read(root,path));
  write(root,path,JSON.stringify({...config,handoffWarningBytes:20000}));
  assert.doesNotMatch(ok(check(root)), /警告：Handoff/);
  write(root,"docs/handoff.md","# 当前\n<!-- task:missing -->");
  fail(check(root), /不存在的任务/);
  write(root,"docs/handoff.md","# 当前");
  const plan=JSON.parse(read(root,"docs/plan.json")); plan.project="新项目名";
  write(root,"docs/plan.json",JSON.stringify(plan));
  fail(check(root), /画布缺失或已过期/); ok(build(root)); ok(check(root));
});
test("external canvas cannot be overwritten and is explicitly unverified", t => {
  const root=project(t); ok(init(root));
  write(root,"docs/plan.html","<html>外部画布</html>");
  assert.match(ok(check(root)), /外部画布未验证/);
  fail(build(root), /保留已有外部画布/);
  assert.equal(read(root,"docs/plan.html"),"<html>外部画布</html>");
});
test("modified managed block: refuse without touching files", t => {
  const root=project(t); ok(init(root));
  write(root,"AGENTS.md",read(root,"AGENTS.md").replace("禁止无差别扫描文档","允许全量扫描"));
  const before=snapshot(root);
  fail(init(root), /经过修改/); assert.deepEqual(snapshot(root),before);
});
test("legacy v0.1 actual migration preserves documents and plan, updates rules and checker", {skip: !legacy}, t => {
  const root=project(t);
  write(root,"AGENTS.md","# 自定义工程规则\n");
  ok(run(join(legacy,"scripts/init.mjs"),"init","--root",root));
  const preserved=["docs/main.md","docs/handoff.md","docs/changelog.md","docs/plan.json","docs/plan.html"];
  const before=preserved.map(path=>read(root,path));
  ok(init(root)); ok(check(root));
  assert.deepEqual(preserved.map(path=>read(root,path)),before);
  assert.ok(read(root,"AGENTS.md").startsWith("# 自定义工程规则\n"));
  assert.ok(read(root,"AGENTS.md").includes(rootRules));
  assert.ok(read(root,"docs/workflow.md").includes(workflowPolicy));
  const after=snapshot(root); ok(init(root)); assert.deepEqual(snapshot(root),after);
});
test("legacy v0.1 without root rules is upgraded; customized workflow refused without writes", {skip: !legacy}, t => {
  const root=project(t); ok(run(join(legacy,"scripts/init.mjs"),"init","--root",root));
  const old=read(root,"docs/workflow.md");
  write(root,"docs/workflow.md",old+"\n项目特殊规则\n");
  const before=snapshot(root); fail(init(root),/工作流经过修改/); assert.deepEqual(snapshot(root),before);
  write(root,"docs/workflow.md",old);
  ok(init(root)); ok(check(root));
  assert.ok(read(root,"AGENTS.md").includes(rootRules));
});
test("nonempty plan keeps task IDs and checks source, links and cycles", t => {
  const root=project(t); ok(init(root));
  const path="docs/plan.json", p=JSON.parse(read(root,path));
  p.snapshotDate="2026-12-24";
  p.sources={main:{label:"需求",path:"docs/main.md"}};
  const task = id => ({id,track:p.tracks[0].id,stage:p.stages[0].id,title:id,summary:"任务",detail:"当前任务",status:"ready",basis:"documented",human:{type:"none"},sources:[{id:"main",section:"目标"}]});
  p.tasks=[task("first"),task("second")]; p.edges=[{fromId:"first",toId:"second",kind:"flow"}];
  write(root,path,JSON.stringify(p)); write(root,"docs/handoff.md","<!-- task:first -->");
  ok(build(root)); ok(check(root));
  p.edges.push({fromId:"second",toId:"first",kind:"flow"});
  write(root,path,JSON.stringify(p)); fail(check(root),/闭环/);
  p.edges.pop(); p.sources.main.path="docs/missing.md"; write(root,path,JSON.stringify(p));
  fail(check(root),/缺少项目文件/);
});
