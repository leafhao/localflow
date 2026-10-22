import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-milestone-nav-"));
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
const p = cli("create_project", { name: "资源加工", prefix: "RES" }),
  q = cli("create_project", { name: "评分验证", prefix: "SCORE" });
const m = cli("create_milestone", { project_id: p.id, name: "规则冻结" }),
  empty = cli("create_milestone", { project_id: p.id, name: "尚无关联任务" }),
  other = cli("create_milestone", { project_id: q.id, name: "评分收口" });
const first = cli("create_issue", {
  project_id: p.id,
  title: "核对资源规则",
  milestone_id: m.id,
});
cli("create_issue", {
  project_id: p.id,
  title: "已交付规则",
  milestone_id: m.id,
  status: "done",
});
cli("create_issue", { project_id: p.id, title: "未分配到里程碑" });
cli("create_issue", {
  project_id: q.id,
  title: "另一个项目任务",
  milestone_id: other.id,
});
let app;
const checks = [],
  errors = [],
  requests = [],
  packaged = process.env.LOCALFLOW_APP_EXECUTABLE;
const out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
try {
  app = await electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
  });
  const page = await app.firstWindow();
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page.getByRole("button", { name: "◈ 里程碑", exact: true }).click();
  await page
    .getByRole("button", { name: "查看里程碑 规则冻结", exact: true })
    .click();
  await page
    .locator(".milestone-navigation")
    .getByText("规则冻结", { exact: true })
    .waitFor();
  assert.equal(await page.locator(".list-row").count(), 2);
  assert.equal(
    await page
      .getByRole("button", { name: "← 返回里程碑", exact: true })
      .count(),
    1,
  );
  checks.push("里程碑卡片进入本项目关联任务，排除其他项目与未分配任务");
  await page
    .getByRole("button", { name: `${first.key} ${first.title}`, exact: true })
    .click();
  assert.equal(
    await page.getByLabel("里程碑", { exact: true }).inputValue(),
    m.id,
  );
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  checks.push("里程碑内可继续打开任务详情");
  await page.getByRole("button", { name: "＋ 新建任务", exact: true }).click();
  assert.equal(
    await page.getByLabel("里程碑", { exact: true }).inputValue(),
    m.id,
  );
  await page
    .getByLabel("任务标题", { exact: true })
    .fill("当前里程碑中新建的任务");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .locator(".list-row")
    .filter({ hasText: "当前里程碑中新建的任务" })
    .waitFor();
  assert.equal(
    cli("state").issues.find((i) => i.title === "当前里程碑中新建的任务")
      .milestone_id,
    m.id,
  );
  checks.push("新建任务自动归属当前里程碑并持久化");
  await page.getByRole("button", { name: "未完成", exact: true }).click();
  assert.equal(await page.locator(".list-row").count(), 2);
  await page.getByLabel("搜索任务", { exact: true }).fill("核对资源");
  assert.equal(await page.locator(".list-row").count(), 1);
  await page
    .getByRole("button", { name: "搜索：核对资源 ×", exact: true })
    .click();
  checks.push("里程碑与搜索及未完成范围组合筛选");
  await page.getByRole("button", { name: "保存当前视图", exact: true }).click();
  await page.getByLabel("视图名称", { exact: true }).fill("规则冻结待办");
  await page.getByRole("button", { name: "保存视图", exact: true }).click();
  await page.getByRole("button", { name: "← 返回里程碑", exact: true }).click();
  await page
    .getByRole("button", { name: "查看里程碑 规则冻结", exact: true })
    .getByRole("button", { name: "编辑里程碑", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "编辑里程碑", exact: true })
    .waitFor();
  assert.equal(await page.locator(".milestone-navigation").count(), 0);
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  checks.push("返回里程碑且编辑按钮不会误触进入");
  await page
    .getByRole("button", { name: "查看里程碑 尚无关联任务", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await page
    .getByText("没有符合筛选条件的任务，可清除筛选后重试。", { exact: true })
    .waitFor();
  checks.push("空里程碑和键盘进入有明确反馈");
  await page
    .locator(".saved-view-nav")
    .getByRole("button", { name: "◇ 规则冻结待办", exact: true })
    .click();
  assert.equal(await page.locator(".list-row").count(), 2);
  assert.equal(
    cli("state").entities.find((e) => e.kind === "view").data.filters
      .milestone_id,
    m.id,
  );
  checks.push("保存视图保留里程碑范围");
  await page.getByRole("button", { name: "高级筛选", exact: true }).click();
  await page.getByLabel("里程碑筛选", { exact: true }).selectOption("none");
  assert.equal(await page.locator(".list-row").count(), 1);
  await page.getByRole("button", { name: "清除全部筛选", exact: true }).click();
  assert.equal(await page.locator(".list-row").count(), 4);
  checks.push("筛选未分配任务和一键清除范围");
  await page
    .locator(".saved-view-nav")
    .getByRole("button", { name: "◇ 规则冻结待办", exact: true })
    .click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /评分验证/ })
    .click();
  await page.getByLabel("里程碑筛选", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("里程碑筛选", { exact: true }).inputValue(),
    "all",
  );
  assert.equal(await page.locator(".milestone-navigation").count(), 0);
  checks.push("切换项目清除不适用的里程碑范围");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  mkdirSync(join(root, "docs/verification"), { recursive: true });
  writeFileSync(
    join(
      root,
      `docs/verification/milestone-navigation-${packaged ? "packaged" : "desktop"}.json`,
    ),
    JSON.stringify(
      {
        checks,
        rendererErrors: errors,
        externalRequests: requests,
        temporaryWorkspace: true,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      { checks, rendererErrors: errors, externalRequests: requests },
      null,
      2,
    ),
  );
} finally {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close().catch(() => {});
  }
  rmSync(dir, { recursive: true, force: true });
}
