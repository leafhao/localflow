import { _electron as electron } from "playwright";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-expanded-ui-")),
  out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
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
const p = cli("create_project", { name: "离线产品", prefix: "PROD" }),
  q = cli("create_project", { name: "研究项目", prefix: "LAB" });
const parent = cli("create_issue", { project_id: p.id, title: "父任务" }),
  child = cli("create_issue", {
    project_id: p.id,
    title: "子任务",
    parent_id: parent.id,
  }),
  other = cli("create_issue", { project_id: q.id, title: "跨项目前置" });
const imageFile = join(dir, "sample.png");
writeFileSync(
  imageFile,
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1kAAAAASUVORK5CYII=",
    "base64",
  ),
);
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE,
  checks = [],
  errors = [],
  requests = [];
let app;
const launch = () =>
  electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
    timeout: 30000,
  });
try {
  app = await launch();
  let page = await app.firstWindow();
  page.on("dialog", (dialog) => dialog.accept());
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const nav = async (name) =>
    page
      .locator(".feature-nav")
      .getByRole("button", { name, exact: false })
      .click();
  const openTask = async (task) => {
    await page.getByRole("button", { name: "命令面板", exact: true }).click();
    await page.getByLabel("搜索命令和任务").fill(task.key);
    await page
      .getByRole("dialog", { name: "命令面板" })
      .getByRole("button", { name: `${task.key} · ${task.title}`, exact: true })
      .click();
  };
  const saveEntity = async () => {
    await page.getByRole("button", { name: "保存记录", exact: true }).click();
    await page
      .getByRole("dialog", { name: "记录编辑" })
      .waitFor({ state: "hidden" });
  };
  await nav("设置与工作流");
  await page
    .getByRole("button", { name: "＋ 新建本地负责人", exact: true })
    .click();
  await page.getByLabel("名称", { exact: true }).fill("我自己");
  await saveEntity();
  const member = cli("state").entities.find((e) => e.kind === "member");
  assert.equal(member.data.name, "我自己");
  checks.push("local assignee creation");
  await page.getByRole("button", { name: "编辑工作流", exact: true }).click();
  await page.getByRole("button", { name: "＋ 新增状态", exact: true }).click();
  await page.getByLabel("状态名称 7", { exact: true }).fill("处理中");
  await page.getByRole("button", { name: "保存工作流", exact: true }).click();
  await page
    .getByRole("dialog", { name: "工作流设置" })
    .waitFor({ state: "hidden" });
  const custom = cli("state").settings.workflow.find(
    (w) => w.name === "处理中",
  );
  assert.ok(custom);
  checks.push("custom workflow state");
  await page
    .locator(".nav-item")
    .filter({ hasText: /^离线产品/ })
    .click();
  await page.getByRole("button", { name: "＋ 新建任务", exact: true }).click();
  await page.getByLabel("任务标题", { exact: true }).fill("离线扩展任务");
  await page.getByLabel("状态", { exact: true }).selectOption(custom.id);
  await page.getByLabel("任务负责人").selectOption(member.id);
  await page.getByLabel("估算点数").fill("5");
  await page.getByRole("region", { name: "任务描述", exact: true }).getByRole("button", { name: "编辑", exact: true }).click();
  await page
    .getByLabel("描述与成果位置")
    .fill("# 离线规格\n\n- 验证表单\n- 保留证据");
  await page.getByLabel("标签（用逗号分隔）").fill("评测");
  await page
    .getByRole("checkbox", { name: "LAB-1 · 跨项目前置", exact: false })
    .check();
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  let task = cli("state").issues.find((i) => i.title === "离线扩展任务");
  assert.equal(task.assignee_id, member.id);
  assert.deepEqual(task.blocked_by, [other.id]);
  checks.push("issue estimate assignee cross-project dependency");
  await page.getByRole("button", { name: "＋ 新建任务", exact: true }).click();
  await page.getByLabel("任务标题", { exact: true }).fill("待恢复草稿");
  await page.reload();
  await page.getByRole("button", { name: "恢复草稿", exact: true }).click();
  assert.equal(
    await page.getByLabel("任务标题", { exact: true }).inputValue(),
    "待恢复草稿",
  );
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  checks.push("draft recovery after reload");
  await openTask(task);
  const taskDialog = page.getByRole("dialog", { name: "任务详情" });
  await taskDialog.getByLabel("手动工时（分钟）").fill("45");
  await taskDialog
    .getByRole("button", { name: "添加工时记录", exact: true })
    .click();
  await page.waitForFunction(async () =>
    (await window.localflow.call("state")).entities.some(
      (e) => e.kind === "time_entry",
    ),
  );
  await taskDialog
    .getByRole("button", { name: "开始计时", exact: true })
    .click();
  await taskDialog
    .getByRole("button", { name: "停止计时", exact: true })
    .click();
  await page.waitForFunction(async () =>
    (await window.localflow.call("state")).entities
      .filter((e) => e.kind === "time_entry")
      .every((e) => e.data.ended_at),
  );
  assert.equal(
    cli("state").entities.filter((e) => e.kind === "time_entry").length,
    2,
  );
  checks.push("task timer and manual actual time");
  await page.getByRole("button", { name: "保存为模板", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "任务内容已保存为模板" })
    .waitFor();
  await page.getByRole("button", { name: "复制续接指令", exact: true }).click();
  const prompt = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.ok(prompt.includes("localflow_get_issue"));
  await page.getByRole("button", { name: "复制任务链接", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    `localflow://issue/${task.id}`,
  );
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  checks.push("template creation and continuation clipboard");
  await page.getByRole("button", { name: "＋ 新建任务", exact: true }).click();
  const template = cli("state").entities.find((e) => e.kind === "template");
  await page.getByLabel("从模板创建").selectOption(template.id);
  await page.getByLabel("任务标题", { exact: true }).fill("模板创建任务");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  assert.equal(
    cli("state").issues.find((i) => i.title === "模板创建任务").estimate,
    5,
  );
  checks.push("template application");
  await page.getByRole("button", { name: "高级筛选", exact: true }).click();
  await page
    .locator(".advanced-filters")
    .getByLabel("标签", { exact: true })
    .fill("评测");
  await page.getByRole("button", { name: "保存当前视图", exact: true }).click();
  await page.getByLabel("视图名称").fill("评测工作");
  await page.getByRole("button", { name: "保存视图", exact: true }).click();
  await page
    .getByRole("heading", { name: "保存当前视图", exact: true })
    .waitFor({ state: "hidden" });
  await nav("视图与模板");
  await page.getByRole("button", { name: "打开视图", exact: true }).click();
  await page
    .getByRole("checkbox", { name: `选择 ${task.key}`, exact: true })
    .check();
  await page.getByLabel("批量优先级").selectOption("0");
  await page
    .getByRole("checkbox", { name: `选择 ${task.key}`, exact: true })
    .waitFor();
  await page.waitForFunction(
    async (id) =>
      (await window.localflow.call("get_issue", { id })).issue.priority === 0,
    task.id,
  );
  checks.push("saved filtered view and bulk priority");
  await page.getByRole("button", { name: "重置筛选", exact: true }).click();
  await page.getByRole("button", { name: "任务树", exact: true }).click();
  await page.locator(".task-list").waitFor();
  assert.ok((await page.locator(".task-list").innerText()).includes("子任务"));
  checks.push("task tree");
  await nav("迭代与时间线");
  await page.getByRole("button", { name: "＋ 新建迭代", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("离线第一期");
  await page.getByLabel("开始日期", { exact: true }).fill("2026-10-01");
  await page.getByLabel("结束日期", { exact: true }).fill("2026-10-28");
  await saveEntity();
  const cycle = cli("state").entities.find((e) => e.kind === "cycle");
  assert.equal(cycle.data.project_id, p.id);
  checks.push("cycle creation");
  await openTask(task);
  await page.getByLabel("任务迭代").selectOption(cycle.id);
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page
    .getByRole("dialog", { name: "任务详情" })
    .waitFor({ state: "hidden" });
  task = cli("get_issue", { id: task.id }).issue;
  await page.getByRole("button", { name: "项目设置", exact: true }).click();
  await page.getByLabel("项目状态", { exact: true }).selectOption("active");
  await page.getByLabel("开始日期", { exact: true }).fill("2026-10-01");
  await page.getByLabel("结束日期", { exact: true }).fill("2026-11-01");
  await page.getByLabel("健康度", { exact: true }).selectOption("at_risk");
  await page.getByRole("button", { name: "保存项目", exact: true }).click();
  await page
    .getByRole("heading", { name: "项目设置", exact: true })
    .waitFor({ state: "hidden" });
  await nav("迭代与时间线");
  await page.locator(".timeline-row").filter({ hasText: "离线产品" }).waitFor();
  await page.screenshot({ path: join(out, "v2-planning.png") });
  checks.push("project lifecycle and timeline");
  await nav("项目文档");
  await page.getByRole("button", { name: "＋ 新建文档", exact: true }).click();
  await page.getByLabel("文档标题").fill("离线说明");
  await page
    .getByLabel("文档内容")
    .fill(
      "# 使用说明\n\n| 项目 | 状态 |\n| --- | --- |\n| 本地 | 可用 |\n\n<script>window.unsafe=true</script>",
    );
  await page.reload();
  await nav("项目文档");
  await page.getByRole("button", { name: "恢复记录草稿", exact: true }).click();
  assert.equal(
    await page.getByLabel("文档标题", { exact: true }).inputValue(),
    "离线说明",
  );
  checks.push("document draft recovery after reload");
  // Recovered non-empty documents now open directly in preview.
  await page
    .getByRole("dialog", { name: "记录编辑" })
    .locator("table")
    .waitFor();
  assert.equal(await page.evaluate(() => window.unsafe), undefined);
  await saveEntity();
  await page.getByRole("button", { name: "离线说明", exact: true }).click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, imageFile);
  await page.getByRole("button", { name: "＋ 添加附件", exact: true }).click();
  await page.getByText("sample.png", { exact: false }).waitFor();
  await page.getByRole("button", { name: "预览", exact: true }).click();
  await page.locator(".image-preview img").waitFor();
  assert.ok(
    (await page.locator(".image-preview img").getAttribute("src")).startsWith(
      "data:image/png;base64,",
    ),
  );
  await page.screenshot({ path: join(out, "v2-document.png") });
  checks.push("Markdown table safe rendering and local image attachment");
  await page.keyboard.press("Escape");
  await page.locator(".image-preview").waitFor({ state: "hidden" });
  await page.getByRole("dialog", { name: "文档：离线说明", exact: true }).getByRole("button", { name: "关闭", exact: true }).click();
  await nav("项目组合");
  await page
    .getByRole("button", { name: "＋ 新建项目组合", exact: true })
    .click();
  await page.getByLabel("名称", { exact: true }).fill("个人产品组合");
  await page.getByRole("checkbox", { name: "离线产品", exact: true }).check();
  await page.getByRole("checkbox", { name: "研究项目", exact: true }).check();
  await saveEntity();
  assert.equal(
    cli("state").entities.find((e) => e.kind === "initiative").data.project_ids
      .length,
    2,
  );
  checks.push("initiative project grouping");
  await nav("设置与工作流");
  await page
    .getByRole("button", { name: "＋ 新建本地自动化规则", exact: true })
    .click();
  await page.getByLabel("名称", { exact: true }).fill("高优先级入库");
  await page.getByLabel("设为优先级", { exact: true }).selectOption("1");
  await page.getByLabel("增加标签", { exact: true }).fill("自动处理");
  await saveEntity();
  const automated = cli("create_issue", {
    project_id: p.id,
    title: "规则验证",
    due_date: "2026-10-01",
  });
  assert.equal(automated.priority, 1);
  assert.ok(automated.labels.includes("自动处理"));
  await nav("通知收件箱");
  await page
    .getByRole("button", { name: "立即检查到期任务", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "● 任务已逾期", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "全部标为已读", exact: true }).click();
  checks.push("local rule and due notification inbox");
  await nav("统计分析");
  await page.locator(".analytics-metrics").waitFor();
  await page.locator(".bar-chart").waitFor();
  await page.screenshot({ path: join(out, "v2-analytics.png") });
  checks.push("real-data analytics");
  await openTask(task);
  await page.getByRole("button", { name: "复制任务", exact: true }).click();
  await page
    .getByLabel("任务标题", { exact: true })
    .filter({ visible: true })
    .waitFor()
    .catch(() => {});
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  const copied = cli("state").issues.find(
    (i) => i.title === "离线扩展任务（副本）",
  );
  assert.ok(copied);
  await openTask(copied);
  await page.getByRole("button", { name: "移入回收站", exact: true }).click();
  await page.getByRole("button", { name: "确认操作", exact: true }).click();
  await page
    .getByRole("dialog", { name: "操作确认" })
    .waitFor({ state: "hidden" });
  await nav("任务回收站");
  await page
    .getByRole("button", { name: "恢复任务与子任务", exact: true })
    .click();
  assert.equal(cli("get_issue", { id: copied.id }).issue.deleted_at, null);
  checks.push("task copy trash and restore");
  const full = join(dir, "full.localflow");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, full);
  await nav("备份与恢复");
  await page.getByRole("button", { name: "导出完整备份", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "完整备份已保存" })
    .waitFor();
  assert.ok(existsSync(full));
  const extra = cli("create_issue", {
    project_id: p.id,
    title: "恢复前额外任务",
  });
  await openTask(extra);
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  await nav("备份与恢复");
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
    dialog.showMessageBox = async () => ({
      response: 1,
      checkboxChecked: false,
    });
  }, full);
  await page.getByRole("button", { name: "从备份恢复…", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "工作区已恢复" }).waitFor();
  assert.equal(
    cli("state").issues.some((i) => i.id === extra.id),
    false,
  );
  assert.ok(cli("state").entities.some((e) => e.kind === "attachment"));
  await page.getByRole("button", { name: "撤销最近操作", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "最近操作已撤销" })
    .waitFor();
  assert.ok(cli("state").issues.some((i) => i.id === extra.id));
  checks.push("full attachment backup GUI restore and undo");
  await app.evaluate(
    ({ app }, id) =>
      app.emit("open-url", { preventDefault() {} }, `localflow://issue/${id}`),
    task.id,
  );
  await page.getByRole("dialog", { name: "任务详情" }).waitFor();
  assert.equal(
    await page.getByLabel("任务标题", { exact: true }).inputValue(),
    task.title,
  );
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  checks.push("local task URL navigation");
  const reopened = app.waitForEvent("window");
  await page.close();
  await app.evaluate(
    ({ app }, id) =>
      app.emit("open-url", { preventDefault() {} }, `localflow://issue/${id}`),
    task.id,
  );
  page = await reopened;
  await page.getByRole("dialog", { name: "任务详情" }).waitFor();
  assert.equal(
    await page.getByLabel("任务标题", { exact: true }).inputValue(),
    task.title,
  );
  checks.push("task URL reopens a closed window");

  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page
    .locator(".feature-nav")
    .getByRole("button", { name: "项目文档", exact: true })
    .click();
  await page.getByRole("heading", { name: "离线说明", exact: true }).waitFor();
  await page.getByRole("button", { name: "离线说明", exact: true }).click();
  await page.getByText("sample.png", { exact: false }).waitFor();
  checks.push("entities and attachment references survive restart");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  const report = {
    passed: true,
    packaged: !!packaged,
    checks,
    rendererErrors: errors,
    externalRequests: requests,
    dataDirIsTemporary: true,
  };
  writeFileSync(
    join(
      out,
      packaged ? "offline-packaged-report.json" : "offline-desktop-report.json",
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} catch (e) {
  if (app) {
    try {
      const page = await app.firstWindow();
  page.on("dialog", (dialog) => dialog.accept());
      await page.screenshot({ path: join(out, "offline-failure.png") });
      console.error((await page.locator("body").innerText()).slice(-14000));
    } catch {}
  }
  throw e;
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
