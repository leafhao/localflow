import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-usability-"));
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
const p = cli("create_project", {
  name: "教辅离线资源加工 · 交互验证",
  prefix: "UX",
  description: "完整任务结构、筛选与直接操作验证",
});
const parent = cli("create_issue", {
  project_id: p.id,
  title: "教辅资源加工与验收",
  rank: 0,
});
const child = cli("create_issue", {
  project_id: p.id,
  title: "核查处理结果，整理证据并完成交付",
  parent_id: parent.id,
  rank: 10,
});
const guarded = cli("create_issue", {
  project_id: p.id,
  title: "有验收项的任务",
  checks: [{ id: "check-1", text: "结果已检查", done: false }],
  rank: 20,
});
for (let i = 0; i < 34; i++)
  cli("create_issue", {
    project_id: p.id,
    title: `资源加工任务 ${i + 1} · 核对完整内容与处理状态`,
    parent_id: parent.id,
    status: i < 26 ? "done" : i < 30 ? "in_progress" : "todo",
    rank: 30 + i * 10,
  });
let app;
const errors = [],
  requests = [],
  checks = [];
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE;
const launch = () =>
  electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
  });
const out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
mkdirSync(join(root, "docs/verification"), { recursive: true });
try {
  app = await launch();
  let page = await app.firstWindow();
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page.getByLabel("外观主题").selectOption("light");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await page.getByRole("button", { name: "任务树", exact: true }).click();
  await page.getByLabel("任务排序").selectOption("rank");
  await page
    .getByRole("button", { name: `${child.key} ${child.title}`, exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: `折叠 ${parent.key}`, exact: true })
    .click();
  assert.equal(
    await page
      .getByRole("button", { name: `${child.key} ${child.title}`, exact: true })
      .count(),
    0,
  );
  await page.getByRole("button", { name: "展开全部", exact: true }).click();
  await page
    .getByRole("button", { name: `${child.key} ${child.title}`, exact: true })
    .waitFor();
  checks.push("任务树折叠和展开");
  await page.getByRole("button", { name: "未完成", exact: true }).click();
  await page.getByText("显示 11 / 37 项", { exact: true }).waitFor();
  checks.push("未完成快捷筛选排除26项已完成");
  await page.getByLabel("搜索任务", { exact: true }).fill("核查处理");
  await page.getByText("显示 1 / 37 项", { exact: true }).waitFor();
  await page.getByText(`上级：${parent.key}`, { exact: false }).waitFor();
  checks.push("组合搜索与父任务来源");
  await page.getByRole("button", { name: "清除全部筛选", exact: true }).click();
  await page.getByText("显示 37 / 37 项", { exact: true }).waitFor();
  await page
    .getByLabel(`${child.key} 状态`, { exact: true })
    .selectOption("in_progress");
  await page.waitForFunction(
    (key) =>
      document.querySelector(`[aria-label="${key} 状态"]`)?.value ===
      "in_progress",
    child.key,
  );
  assert.equal(cli("get_issue", { id: child.id }).issue.status, "in_progress");
  await page
    .getByLabel(`${child.key} 优先级`, { exact: true })
    .selectOption("0");
  await page.waitForFunction(
    (key) =>
      document.querySelector(`[aria-label="${key} 优先级"]`)?.value === "0",
    child.key,
  );
  assert.equal(cli("get_issue", { id: child.id }).issue.priority, 0);
  checks.push("列表直接修改状态和优先级并持久化");
  await page
    .getByLabel(`${guarded.key} 状态`, { exact: true })
    .selectOption("done");
  await page
    .getByRole("alert")
    .filter({ hasText: "未通过的验收标准" })
    .waitFor();
  assert.equal(cli("get_issue", { id: guarded.id }).issue.status, "todo");
  checks.push("快捷操作保留完成校验");
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("button", { name: "未完成", exact: true }).click();
  await page.getByRole("button", { name: "保存当前视图", exact: true }).click();
  await page
    .getByRole("textbox", { name: "视图名称", exact: true })
    .fill("我的待办树");
  await page.getByRole("button", { name: "保存视图", exact: true }).click();
  await page
    .locator(".saved-view-nav")
    .getByRole("button", { name: "◇ 我的待办树", exact: true })
    .click();
  await page.getByText("显示 11 / 37 项", { exact: true }).waitFor();
  checks.push("常用视图侧栏直达并保留未完成条件");
  await page.getByRole("button", { name: "清除全部筛选", exact: true }).click();
  await page.screenshot({ path: join(out, "usability-light.png") });
  // 1040×700 为应用允许的最小窗口，工具栏和任务表不应产生页面横向溢出。
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1040, 700),
  );
  await page.waitForTimeout(200);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  checks.push("最小窗口无页面横向溢出");
  await page.screenshot({ path: join(out, "usability-light-compact.png") });
  await page.getByLabel("外观主题").selectOption("dark");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark",
  );
  await page.waitForTimeout(500);
  assert.equal(
    await page
      .getByRole("button", { name: "高级筛选", exact: true })
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(32, 33, 43)",
  );
  await page.screenshot({ path: join(out, "usability-dark.png") });
  await app.evaluate(({ app }) => app.exit(0));
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.getByLabel("外观主题").waitFor();
  assert.equal(await page.getByLabel("外观主题").inputValue(), "dark");
  await page.getByRole("button", { name: "折叠全部", exact: true }).waitFor();
  assert.equal(await page.getByLabel("任务排序").inputValue(), "rank");
  checks.push("重启保留主题和任务树排序");
  await page.getByLabel("外观主题").selectOption("system");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark",
  );
  checks.push("跟随系统实时响应明暗变化");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  writeFileSync(
    join(
      root,
      `docs/verification/usability-${packaged ? "packaged" : "desktop"}-report.json`,
    ),
    JSON.stringify({ checks, errors, requests }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors, requests }, null, 2));
} finally {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close().catch(() => {});
  }
  rmSync(dir, { recursive: true, force: true });
}
