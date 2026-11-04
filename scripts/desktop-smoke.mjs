import { _electron as electron } from "playwright";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dataDir = mkdtempSync(join(tmpdir(), "localflow-desktop-"));
const output = join(root, "output", "playwright");
mkdirSync(output, { recursive: true });
const env = { ...process.env, LOCALFLOW_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;
const errors = [],
  requests = [];
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE;
const launch = () =>
  electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
    timeout: 30000,
  });
let app;
try {
  app = await launch();
  let page = await app.firstWindow();
  page.on("dialog", (dialog) => dialog.accept());
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page
    .getByRole("button", { name: "创建第一个项目", exact: true })
    .waitFor();
  await page.screenshot({ path: join(output, "01-empty.png") });
  await page
    .getByRole("button", { name: "创建第一个项目", exact: true })
    .click();
  await page.getByLabel("项目名称", { exact: true }).fill("产品工作台");
  await page.getByLabel("任务编号前缀", { exact: true }).fill("FLOW");
  await page
    .getByLabel("项目背景与目标", { exact: true })
    .fill("离线管理需求、执行记录与验收，让每次工作都有清晰的下一步。");
  await page.getByRole("button", { name: "保存项目", exact: true }).click();
  await page
    .getByRole("heading", { name: "产品工作台", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "＋ 新建任务", exact: true }).click();
  await page
    .getByLabel("任务标题", { exact: true })
    .fill("验证离线任务与验收流程");
  await page.getByRole("region", { name: "任务描述", exact: true }).getByRole("button", { name: "编辑", exact: true }).click();
  await page
    .getByLabel("描述与成果位置", { exact: true })
    .fill("使用真实桌面 App 创建任务，并验证重启后仍可读取。");
  await page.getByRole("button", { name: "＋ 添加", exact: true }).click();
  await page
    .getByRole("textbox", { name: "验收项 1", exact: true })
    .fill("桌面创建、保存、重启与恢复均通过");
  await page.getByRole("button", { name: "续接记录", exact: true }).click();
  await page
    .getByLabel("当前状态与已确认事实", { exact: true })
    .fill("核心逻辑已通过集成测试");
  await page
    .getByLabel("下一步与成果位置", { exact: true })
    .fill("检查桌面交互与打包版本");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("button", { name: "FLOW-1 验证离线任务与验收流程", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "FLOW-1 验证离线任务与验收流程", exact: true })
    .click();
  await page.getByLabel("状态", { exact: true }).selectOption("done");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByText("FLOW-1 还有未通过的验收标准", { exact: false })
    .first()
    .waitFor();
  await page
    .getByRole("checkbox", { name: "验收项 1 已通过", exact: true })
    .check();
  await page.getByLabel("状态", { exact: true }).selectOption("review");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "FLOW-1 验证离线任务与验收流程", exact: true })
    .click();
  await page.getByRole("button", { name: "评论与活动", exact: true }).click();
  await page
    .getByPlaceholder("补充执行记录、结论或验收证据…")
    .fill("桌面离线创建与验收拦截已验证。");
  await page.getByRole("button", { name: "添加评论", exact: true }).click();
  await page
    .getByText("桌面离线创建与验收拦截已验证。", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  // Seed additional tasks using the real CLI while the desktop keeps the DB open.
  const cli = (op, input) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [join(root, "dist/desktop/cli.cjs"), op, JSON.stringify(input)],
        { env, encoding: "utf8" },
      ),
    );
  const state = cli("state", {}),
    project = state.projects[0];
  for (const [title, status, priority, labels] of [
    ["梳理首版需求与交付边界", "done", 2, ["规划"]],
    ["完善项目里程碑与任务关系", "in_progress", 1, ["核心功能"]],
    ["验证备份恢复与数据完整性", "review", 1, ["可靠性"]],
    ["整理 MCP 接入与续接说明", "todo", 2, ["AI 接入"]],
    ["评估跨设备同步方案", "backlog", 3, ["后续规划"]],
  ])
    cli("create_issue", {
      project_id: project.id,
      title,
      status,
      priority,
      labels,
    });
  await page
    .getByRole("button", {
      name: "FLOW-3 完善项目里程碑与任务关系",
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("button", {
      name: "FLOW-5 整理 MCP 接入与续接说明",
      exact: true,
    })
    .dragTo(page.locator(".board-column").nth(2));
  await page
    .locator(".board-column")
    .nth(2)
    .getByRole("button", {
      name: "FLOW-5 整理 MCP 接入与续接说明",
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("button", { name: "FLOW-6 评估跨设备同步方案", exact: true })
    .click();
  await page.getByLabel("归档此任务（保留关系与历史）").check();
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  await page.getByLabel("只看归档任务", { exact: true }).check();
  await page
    .getByRole("button", { name: "FLOW-6 评估跨设备同步方案", exact: true })
    .click();
  await page.getByLabel("归档此任务（保留关系与历史）").uncheck();
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  await page.getByLabel("只看归档任务", { exact: true }).uncheck();
  // Keep an editor open while the CLI writes, then verify visible conflict handling.
  await page
    .getByRole("button", {
      name: "FLOW-3 完善项目里程碑与任务关系",
      exact: true,
    })
    .click();
  const target = cli("state", {}).issues.find((i) => i.key === "FLOW-3");
  cli("update_issue", {
    id: target.id,
    revision: target.revision,
    patch: { description: "来自 CLI 的并发更新" },
  });
  await page
    .getByText("此任务已有新版本，你的编辑尚未覆盖。", { exact: false })
    .waitFor();
  await page.getByLabel("任务标题", { exact: true }).fill("不应覆盖 CLI 更新");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByText("版本冲突：任务已被其他窗口或 AI 更新，请重新加载后再修改", {
      exact: false,
    })
    .first()
    .waitFor();
  await page
    .getByRole("button", { name: "放弃编辑并加载新版本", exact: true })
    .click();
  await page.getByRole("region", { name: "任务描述", exact: true }).getByRole("button", { name: "编辑", exact: true }).click();
  assert.equal(
    await page.getByLabel("描述与成果位置", { exact: true }).inputValue(),
    "来自 CLI 的并发更新",
  );
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  await page
    .getByRole("button", { name: "关闭", exact: true })
    .click()
    .catch(() => {});
  await page.getByRole("button", { name: "◈ 里程碑", exact: true }).click();
  await page
    .getByRole("button", { name: "＋ 新建里程碑", exact: true })
    .click();
  await page.getByLabel("名称", { exact: true }).fill("首版可用性验收");
  await page.getByLabel("目标日期", { exact: true }).fill("2026-10-28");
  await page.getByRole("button", { name: "创建里程碑", exact: true }).click();
  await page
    .getByRole("button", { name: "查看里程碑 首版可用性验收", exact: true })
    .waitFor();
  await page.screenshot({ path: join(output, "03-milestones.png") });
  await page.getByRole("button", { name: "▥ 看板", exact: true }).click();
  await page.locator(".board").waitFor();
  await page.mouse.move(600, 100);
  await page.screenshot({ path: join(output, "02-board.png") });
  await page.getByRole("button", { name: "☷ 列表", exact: true }).click();
  await page
    .getByRole("textbox", { name: "搜索任务", exact: true })
    .fill("备份恢复");
  assert.equal(await page.locator(".list-row").count(), 1);
  await page.getByRole("textbox", { name: "搜索任务", exact: true }).fill("");
  await page.screenshot({ path: join(output, "04-list.png") });
  await page.getByRole("button", { name: "备份数据", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "备份已保存" }).waitFor();
  const exported = join(dataDir, "export.json");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, exported);
  await page.getByRole("button", { name: "导出 JSON", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "已导出" }).waitFor();
  assert.equal(JSON.parse(readFileSync(exported, "utf8")).issues.length, 6);
  const versions = await app.evaluate(() => process.versions);
  const isolation = await page.evaluate(() => ({
    nodeVisible: typeof window.require !== "undefined",
    bridge: typeof window.localflow.call === "function",
  }));
  assert.equal(isolation.nodeVisible, false);
  assert.equal(isolation.bridge, true);
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.context().setOffline(true);
  await page
    .getByRole("button", { name: "FLOW-1 验证离线任务与验收流程", exact: true })
    .waitFor();
  assert.equal(cli("state", {}).issues.length, 6);
  const report = {
    passed: true,
    packaged: !!packaged,
    versions,
    isolation,
    rendererErrors: errors,
    externalRequests: requests,
    checks: [
      "offline context",
      "empty workspace",
      "project creation",
      "task criteria and handoff",
      "completion validation",
      "comments",
      "drag and drop",
      "archive and restore",
      "CLI concurrent write",
      "revision conflict",
      "milestone creation",
      "search",
      "backup",
      "JSON export",
      "restart persistence",
    ],
    dataDirIsTemporary: true,
  };
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  writeFileSync(
    join(output, packaged ? "packaged-report.json" : "desktop-report.json"),
    JSON.stringify(report, null, 2),
  );
  rmSync(join(output, "failure.png"), { force: true });
  console.log(JSON.stringify(report, null, 2));
} catch (e) {
  if (app) {
    try {
      const page = await app.firstWindow();
  page.on("dialog", (dialog) => dialog.accept());
      await page.screenshot({ path: join(output, "failure.png") });
      console.error((await page.locator("body").innerText()).slice(0, 12000));
    } catch {}
  }
  throw e;
} finally {
  if (app) await app.close();
  rmSync(dataDir, { recursive: true, force: true });
}
