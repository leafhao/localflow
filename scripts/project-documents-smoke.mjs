import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-documents-"));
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
const a = cli("create_project", { name: "项目甲", prefix: "AAA" });
const b = cli("create_project", { name: "项目乙", prefix: "BBB" });
const create = (project_id, title, body) =>
  cli("save_entity", { kind: "document", data: { project_id, title, body } });
create(
  a.id,
  "技术评审稿",
  "# 甲的正文\n\n独有检索词\n\n| 项 | 值 |\n| --- | --- |\n| 甲 | 1 |\n\n<script>window.unsafe=true</script>",
);
create(b.id, "技术评审稿", "# 乙的正文\n\n" + "乙的长文段落。\n\n".repeat(150));
create(null, "公共说明", "未关联项目的资料");
const file = join(dir, "说明.txt");
writeFileSync(file, "附件正文");
const executablePath = process.env.LOCALFLOW_APP_EXECUTABLE;
let app;
const checks = [],
  errors = [],
  requests = [];
try {
  app = await electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page.context().setOffline(true);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const scope = page.getByLabel("文档所属项目", { exact: true });
  const nav = (name) =>
    page.locator(".sidebar").getByRole("button", { name, exact: true }).click();
  await nav("项目文档");
  await scope.selectOption("all");
  assert.equal(await page.locator(".document-group").count(), 3);
  assert.equal(await page.locator(".document-card").count(), 3);
  assert.equal(await page.locator(".document-card table").count(), 0);
  checks.push("全部项目按归属分组，同名文档分开，列表不展开正文");
  await scope.selectOption(a.id);
  assert.equal(await page.locator(".document-card").count(), 1);
  await page.getByLabel("搜索项目文档").fill("独有检索词");
  assert.equal(await page.locator(".document-card").count(), 1);
  await page.getByLabel("搜索项目文档").fill("不存在");
  await page.getByText("没有匹配的文档，试试其他关键词或项目。").waitFor();
  await page.getByLabel("搜索项目文档").fill("");
  checks.push("项目筛选、正文搜索与无匹配提示");
  await button("技术评审稿").click();
  const reader = page.getByRole("dialog", {
    name: "文档：技术评审稿",
    exact: true,
  });
  await reader
    .getByRole("heading", { name: "甲的正文", exact: true })
    .waitFor();
  await reader.locator("table").waitFor();
  assert.equal(await page.evaluate(() => window.unsafe), undefined);
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [path],
    });
  }, file);
  await reader
    .getByRole("button", { name: "＋ 添加附件", exact: true })
    .click();
  await reader
    .getByRole("button", { name: "查看附件 说明.txt", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "附件预览" })
    .getByText("附件正文", { exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await reader.waitFor();
  await page.keyboard.press("Escape");
  await reader.waitFor({ state: "hidden" });
  await page.getByText(/1 个附件/).waitFor();
  checks.push("点击打开完整Markdown、安全渲染、附件预览、嵌套Esc与附件数量");
  await button("＋ 新建文档").click();
  assert.equal(
    await page.getByLabel("所属项目", { exact: true }).inputValue(),
    a.id,
  );
  await page.getByLabel("文档标题").fill("甲的新文档");
  await page.getByLabel("文档内容").fill("新文档正文");
  await page
    .getByRole("dialog", { name: "记录编辑" })
    .getByRole("button", { name: "保存记录", exact: true })
    .click();
  await button("甲的新文档").waitFor();
  checks.push("新建默认当前项目并保存");
  await button("编辑文档 甲的新文档").click();
  await page.getByLabel("所属项目", { exact: true }).selectOption(b.id);
  await page
    .getByRole("dialog", { name: "记录编辑" })
    .getByRole("button", { name: "保存记录", exact: true })
    .click();
  await button("甲的新文档").waitFor({ state: "hidden" });
  await scope.selectOption(b.id);
  await button("甲的新文档").waitFor();
  checks.push("编辑归属后从旧项目移入新项目");
  await scope.selectOption("workspace");
  assert.equal(await page.locator(".document-card").count(), 1);
  await button("＋ 新建文档").click();
  assert.equal(
    await page.getByLabel("所属项目", { exact: true }).inputValue(),
    "",
  );
  await page
    .getByRole("dialog", { name: "记录编辑" })
    .getByRole("button", { name: "取消", exact: true })
    .click();
  await scope.selectOption("all");
  await button("＋ 新建文档").click();
  assert.equal(
    await page.getByLabel("所属项目", { exact: true }).inputValue(),
    "",
  );
  await page
    .getByRole("dialog", { name: "记录编辑" })
    .getByRole("button", { name: "取消", exact: true })
    .click();
  checks.push("未关联文档单独筛选，全部范围不误选第一个项目");
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /项目乙/ })
    .click();
  const sections = page.getByRole("navigation", { name: "项目内容" });
  const docsTab = () => sections.getByRole("button", { name: /^文档/ });
  await docsTab().click();
  await page.getByRole("heading", { name: "项目乙", exact: true }).waitFor();
  assert.equal(await scope.count(), 0);
  assert.equal(await page.locator(".document-card").count(), 2);
  assert.equal(await docsTab().getAttribute("aria-current"), "page");
  await button("＋ 新建文档").click();
  assert.equal(await page.getByLabel("所属项目", { exact: true }).inputValue(), b.id);
  await page.getByLabel("文档标题").fill("项目内创建");
  await page.getByLabel("文档内容").fill("就地创建正文");
  await button("保存记录").click();
  await button("项目内创建").waitFor();
  assert.equal(cli("state").entities.find(e => e.kind === "document" && e.data.title === "项目内创建").data.project_id, b.id);
  assert.match(await docsTab().innerText(), /3/);
  await sections.getByRole("button", { name: "任务", exact: true }).click();
  await page.getByLabel("只看归档任务", { exact: true }).check();
  await page.getByPlaceholder("搜索编号、标题、内容…").fill("保留筛选");
  await docsTab().click();
  await button("项目内创建").waitFor();
  await sections.getByRole("button", { name: "任务", exact: true }).click();
  assert.equal(await page.getByLabel("只看归档任务", { exact: true }).isChecked(), true);
  assert.equal(await page.getByPlaceholder("搜索编号、标题、内容…").inputValue(), "保留筛选");
  await docsTab().click();
  checks.push("项目内任务与文档切换保留标题，文档新建归属和数量立即更新");
  await page.getByLabel("搜索项目文档").fill("不存在");
  await page.locator(".sidebar").getByRole("button", { name: /项目甲/ }).click();
  await button("技术评审稿").waitFor();
  assert.equal(await page.getByLabel("搜索项目文档").inputValue(), "");
  assert.equal(await page.locator(".document-card").count(), 1);
  assert.equal(await scope.count(), 0);
  const emptyProject = cli("create_project", { name: "空文档项目", prefix: "EMPTY" });
  await page.locator(".sidebar").getByRole("button", { name: /空文档项目/ }).click();
  await page.getByText("这里还没有文档，新建文档会自动归属当前范围。").waitFor();
  await button("＋ 新建文档").click();
  assert.equal(await page.getByLabel("所属项目", { exact: true }).inputValue(), emptyProject.id);
  await page.getByRole("dialog", { name: "记录编辑" }).getByRole("button", { name: "取消", exact: true }).click();
  cli("update_project", { id: emptyProject.id, project: { name: emptyProject.name, prefix: emptyProject.prefix, archived: true } });
  await page.getByRole("heading", { name: "项目总览", exact: true }).waitFor();
  assert.equal(await sections.count(), 0);
  checks.push("文档模式下当前项目被外部归档后退出隐藏项目");
  await nav("项目文档");
  assert.equal(await scope.inputValue(), "all");
  assert.equal(await page.locator(".document-card").count(), 5);
  checks.push("文档页切换项目清除旧搜索、空项目就地新建、全局入口默认全部");
  await page.locator(".sidebar").getByRole("button", { name: /项目乙/ }).click();
  await docsTab().click();
  await button("技术评审稿").click();
  await page.getByRole("heading", { name: "乙的正文", exact: true }).waitFor();
  await page.setViewportSize({ width: 1000, height: 700 });
  const bounds = await page.locator(".document-reader").evaluate((el) => {
    const s = el.querySelector(".editor-scroll"),
      f = el.querySelector(".modal-footer");
    return {
      scroll: s.scrollHeight > s.clientHeight,
      bottom: f.getBoundingClientRect().bottom,
      height: innerHeight,
    };
  });
  assert.ok(bounds.scroll && bounds.bottom <= bounds.height);
  await page.keyboard.press("Escape");
  checks.push("项目页直达当前项目，长文独立滚动且底部操作可见");
  await button("删除文档 甲的新文档").click();
  await button("确认删除").click();
  await button("甲的新文档").waitFor({ state: "hidden" });
  checks.push("文档删除仍需确认且刷新当前目录");
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("外观主题", { exact: true }).selectOption(theme);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  }
  checks.push("明暗主题和最小窗口无横向溢出");
  mkdirSync(join(root, "output/playwright"), { recursive: true });
  await page.screenshot({
    path: join(
      root,
      `output/playwright/project-documents-${executablePath ? "packaged" : "source"}.png`,
    ),
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  const report = {
    ok: true,
    mode: executablePath ? "packaged" : "source",
    checks,
    errors,
    requests,
    workspace: "temporary isolated workspace",
  };
  writeFileSync(
    join(root, `docs/verification/project-documents-${report.mode}.json`),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
