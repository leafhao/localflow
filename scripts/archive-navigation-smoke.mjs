import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "lf-archive-navigation-"));
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const cli = (op, input = {}) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "dist/desktop/cli.cjs"), op, JSON.stringify(input)],
      { env, encoding: "utf8" },
    ),
  );
const a = cli("create_project", { name: "项目甲", prefix: "AAA" }),
  b = cli("create_project", { name: "项目乙", prefix: "BBB" }),
  c = cli("create_project", { name: "项目丙", prefix: "CCC" });
const make = (p, title, archived = false) =>
  cli("create_issue", { project_id: p.id, title, archived });
const at = make(a, "甲普通任务"),
  aa = make(a, "甲归档任务", true),
  bt = make(b, "乙普通任务"),
  ct = make(c, "丙普通任务"),
  ca = make(c, "丙归档任务", true);
for (const p of [a, b, c])
  cli("create_milestone", { project_id: p.id, name: p.name + "里程碑" });
cli("update_project", {
  id: c.id,
  project: { name: c.name, prefix: c.prefix, archived: true, status: "done" },
});
cli("save_entity", {
  kind: "view",
  data: {
    name: "甲的归档任务视图",
    filters: { project_id: a.id, archived: true },
    sort: "priority",
    group: "status",
    layout: "board",
  },
});
const initialFlags = cli("state")
  .issues.map((i) => [i.id, i.archived, i.deleted_at])
  .sort();
const executablePath = process.env.LOCALFLOW_APP_EXECUTABLE;
let app;
const checks = [],
  errors = [];
try {
  app = await electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  const side = page.locator(".sidebar"),
    button = (name) => page.getByRole("button", { name, exact: true });
  const projectNav = (name) =>
    side.getByRole("button", { name: new RegExp(name) }).click();
  const all = () => side.getByRole("button", { name: /所有项目/ }).click();
  const archive = () => page.getByLabel("只看归档任务", { exact: true });
  const show = () => page.getByLabel("显示归档项目", { exact: true });
  const task = (t) =>
    page.getByRole("button", { name: `${t.key} ${t.title}`, exact: true });
  const count = async (n) => {
    await page
      .locator(".result-count")
      .filter({ hasText: new RegExp(`显示\\s+${n}\\s+/\\s+${n}\\s+项`) })
      .waitFor();
  };
  await all();
  await task(at).waitFor();
  await task(bt).waitFor();
  assert.equal(await task(ct).count(), 0);
  await count(2);
  assert.equal(await side.getByRole("button", { name: /项目丙/ }).count(), 0);
  await page.getByLabel("任务分组", { exact: true }).selectOption("project");
  assert.equal(await page.locator(".board-column").count(), 2);
  await button("◈ 里程碑").click();
  assert.equal(await page.locator(".milestone-card").count(), 2);
  checks.push("默认所有项目的任务、计数、项目分组与里程碑排除归档项目");
  await show().check();
  assert.equal(await page.locator(".milestone-card").count(), 3);
  await button("▥ 看板").click();
  await count(3);
  assert.equal(await page.locator(".board-column").count(), 3);
  await task(ct).waitFor();
  await projectNav("项目丙");
  await page
    .getByText("该项目已归档，任务和资料仍保留。可在“项目设置”中取消项目归档。")
    .waitFor();
  await count(1);
  assert.equal(await task(ct).count(), 1);
  assert.equal(await archive().isChecked(), false);
  checks.push("显示归档项目可找回归档项目普通任务，项目与任务归档相互独立");
  await archive().check();
  await task(ca).waitFor();
  await page
    .getByText("当前只显示已归档的任务，普通任务已隐藏；这不会归档项目。")
    .waitFor();
  await page.getByLabel("搜索任务", { exact: true }).fill("丙");
  await projectNav("项目乙");
  await task(bt).waitFor();
  assert.equal(await archive().isChecked(), false);
  assert.equal(
    await page.getByLabel("搜索任务", { exact: true }).inputValue(),
    "",
  );
  await count(1);
  checks.push("跨项目导航清除归档任务与搜索筛选，其他项目不再空白");
  await archive().check();
  await count(0);
  await button("返回普通任务").click();
  await count(1);
  await task(bt).waitFor();
  await archive().check();
  await all();
  await count(3);
  assert.equal(await archive().isChecked(), false);
  checks.push("归档任务空结果有返回入口，所有项目导航恢复普通任务");
  await show().uncheck();
  await projectNav("项目甲");
  await button("项目设置").click();
  await page.getByLabel("项目状态", { exact: true }).selectOption("done");
  await page
    .getByLabel("归档项目（可切换显示归档项目后恢复）", { exact: true })
    .check();
  await button("保存项目").click();
  await page.getByRole("heading", { name: "项目总览", exact: true }).waitFor();
  await count(1);
  assert.equal(await task(at).count(), 0);
  await task(bt).waitFor();
  assert.equal(await side.getByRole("button", { name: /项目甲/ }).count(), 0);
  assert.deepEqual(
    cli("state")
      .issues.map((i) => [i.id, i.archived, i.deleted_at])
      .sort(),
    initialFlags,
  );
  checks.push(
    "归档当前项目自动退出并隐藏，其他项目正常且任务数据没有连带归档/删除",
  );
  await show().check();
  await projectNav("项目甲");
  await task(at).waitFor();
  await button("项目设置").click();
  await page
    .getByLabel("归档项目（可切换显示归档项目后恢复）", { exact: true })
    .uncheck();
  await button("保存项目").click();
  await show().uncheck();
  await task(at).waitFor();
  assert.equal(await page.locator(".banner.success").filter({hasText: "已归档；"}).count(), 0);
  checks.push("项目取消归档可恢复，普通与归档任务保持原始状态");
  await side.getByRole("button", { name: /甲的归档任务视图/ }).click();
  await task(aa).waitFor();
  assert.equal(await archive().isChecked(), true);
  checks.push("显式保存视图仍保留归档筛选，不被普通导航重置误伤");
  await button("命令面板").click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("textbox").fill("丙普通任务");
  await palette
    .getByRole("button", { name: `${ct.key} · ${ct.title}`, exact: true })
    .click();
  await page.getByRole("dialog", { name: "任务详情" }).waitFor();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .getByRole("button", { name: "关闭", exact: true })
    .click();
  assert.equal(await show().isChecked(), true);
  await task(ct).waitFor();
  assert.equal(await archive().isChecked(), false);
  await show().uncheck();
  await page.getByRole("heading", { name: "项目总览", exact: true }).waitFor();
  await count(2);
  checks.push("命令入口可定位归档项目任务，隐藏归档项目后不会停留在隐形项目");
  await projectNav("项目甲");
  cli("update_project", {
    id: a.id,
    project: { name: a.name, prefix: a.prefix, archived: true },
  });
  await page.getByRole("heading", { name: "项目总览", exact: true }).waitFor();
  await count(1);
  checks.push("外部接口归档当前项目后界面同步退出隐藏项目");
  assert.deepEqual(
    cli("state")
      .issues.map((i) => [i.id, i.archived, i.deleted_at])
      .sort(),
    initialFlags,
  );
  assert.deepEqual(errors, []);
  mkdirSync(join(root, "output/playwright"), { recursive: true });
  await page.screenshot({
    path: join(
      root,
      `output/playwright/archive-navigation-${executablePath ? "packaged" : "source"}.png`,
    ),
  });
  const report = {
    ok: true,
    mode: executablePath ? "packaged" : "source",
    checks,
    errors,
    workspace: "temporary isolated workspace",
  };
  writeFileSync(
    join(root, `docs/verification/archive-navigation-${report.mode}.json`),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
