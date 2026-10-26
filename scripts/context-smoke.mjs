import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-context-ui-"));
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
const project = cli("create_project", { name: "教辅三方评测", prefix: "CTX" });
const task = cli("create_issue", {
  project_id: project.id,
  title: "开始固定口径的评测",
  handoff: {
    current: "准备已完成",
    decisions: "固定输入版本",
    questions: "",
    next: "检查对照数据",
  },
});
cli("save_entity", {
  kind: "document",
  data: {
    project_id: project.id,
    title: "项目验收口径",
    body: "开发集与测试集分开展示",
  },
});
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE,
  checks = [],
  errors = [],
  requests = [];
const launch = () =>
  electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
    timeout: 30000,
  });
const out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
mkdirSync(join(root, "docs/verification"), { recursive: true });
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
  const nav = () =>
    page
      .locator(".sidebar")
      .getByRole("button", { name: /工作上下文/ })
      .click();
  await nav();
  await page
    .getByRole("heading", { name: "工作上下文", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "创建第一条公共资料", exact: true })
    .click();
  await page.getByLabel("资料标题", { exact: true }).fill("统一模型输入边界");
  await page.getByLabel("公共资料正文", { exact: true }).fill("草稿输入边界");
  await page
    .getByLabel("资料摘要", { exact: true })
    .fill("所有教辅实验共享的输入约定，项目可冻结具体版本。");
  await page
    .getByLabel("资料来源", { exact: true })
    .fill("/workspace/教辅/input-contract.md");
  await page.getByLabel("默认提供给所有项目", { exact: true }).check();
  await page.getByRole("button", { name: "保存公共资料", exact: true }).click();
  await page
    .getByRole("dialog", { name: "公共资料编辑" })
    .waitFor({ state: "hidden" });
  assert.equal(cli("get_work_context").total, 0);
  checks.push("草稿保存但不自动成为共同依据");
  await page
    .getByRole("button", { name: "编辑 统一模型输入边界", exact: true })
    .click();
  await page
    .getByLabel("资料确认状态", { exact: true })
    .selectOption("confirmed");
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await page
    .getByLabel("公共资料正文", { exact: true })
    .fill("只使用题干图片，标准答案使用文本与 LaTeX。");
  await page.getByRole("button", { name: "保存公共资料", exact: true }).click();
  await page
    .getByRole("dialog", { name: "公共资料编辑" })
    .waitFor({ state: "hidden" });
  let context = cli("query_contexts").items[0];
  assert.equal(cli("get_work_context").shared[0].version, 2);
  checks.push("确认后作为新项目公共起点");
  await page.getByLabel("搜索公共资料", { exact: true }).fill("统一模型");
  assert.equal(await page.locator(".context-card").count(), 1);
  await page.getByLabel("资料状态筛选").selectOption("draft");
  assert.equal(await page.locator(".context-card").count(), 0);
  await page.getByLabel("资料状态筛选").selectOption("all");
  await page.getByLabel("搜索公共资料", { exact: true }).fill("");
  checks.push("公共资料检索和确认状态筛选");
  await page.getByLabel("上下文项目", { exact: true }).selectOption(project.id);
  await page.getByRole("button", { name: "项目引用", exact: true }).click();
  await page.getByRole("button", { name: "固定当前版本", exact: true }).click();
  await page
    .getByLabel("项目补充或例外", { exact: true })
    .fill("本轮冻结 v2，不跟随后续输入实验变动。");
  await page.getByRole("button", { name: "保存项目引用", exact: true }).click();
  await page
    .getByRole("dialog", { name: "项目引用编辑" })
    .waitFor({ state: "hidden" });
  assert.equal(
    cli("get_work_context", { project_id: project.id }).shared[0].version,
    2,
  );
  checks.push("项目固定引用并保存专属例外");
  const full = cli("get_context", { id: context.id });
  cli("save_entity", {
    kind: "context",
    id: context.id,
    revision: 2,
    data: { ...full.data, body: "新版输入规范：增加题干图片尺寸检查。" },
  });
  await page.getByText(/有新版本 v3.*本项目仍使用 v2/).waitFor();
  await page.getByRole("button", { name: "查看引用版本", exact: true }).click();
  await page
    .getByText("只使用题干图片，标准答案使用文本与 LaTeX。", { exact: true })
    .waitFor();
  await page.getByLabel("资料历史版本", { exact: true }).selectOption("1");
  await page.getByText("草稿输入边界", { exact: true }).waitFor();
  await page.getByRole("button", { name: "关闭资料", exact: true }).click();
  checks.push("公共更新不替换固定版本且能回看历史草稿");
  await page.getByRole("button", { name: "Agent 启动包", exact: true }).click();
  await page.getByLabel("启动包任务", { exact: true }).selectOption(task.id);
  await page.getByRole("button", { name: "生成启动包", exact: true }).click();
  await page.locator(".context-packet pre").waitFor();
  let packet = JSON.parse(
    await page.locator(".context-packet pre").innerText(),
  );
  assert.equal(packet.shared[0].version, 2);
  assert.equal(packet.shared[0].notes, "本轮冻结 v2，不跟随后续输入实验变动。");
  assert.equal(packet.task.handoff.next, "检查对照数据");
  assert.equal(packet.project.documents[0].title, "项目验收口径");
  await page.getByRole("button", { name: "复制启动包", exact: true }).click();
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(JSON.parse(copied).task.id, task.id);
  checks.push("启动包按公共项目任务读取并复制，包含版本来源例外与文档索引");
  await page.getByRole("button", { name: "项目引用", exact: true }).click();
  await page.getByRole("button", { name: "采用最新 v3", exact: true }).click();
  await page.getByText("统一模型输入边界 · 固定 v3", { exact: true }).waitFor();
  assert.equal(
    cli("get_work_context", { project_id: project.id }).shared[0].version,
    3,
  );
  checks.push("显式采用新版才改变项目依据");
  await page.getByRole("button", { name: "公共资料", exact: true }).click();
  await page
    .getByRole("button", { name: "＋ 新建公共资料", exact: true })
    .click();
  await page.getByLabel("资料标题", { exact: true }).fill("尚未完成的知识草稿");
  await page.reload();
  await nav();
  await page
    .getByRole("button", { name: "恢复公共资料草稿", exact: true })
    .click();
  assert.equal(
    await page.getByLabel("资料标题", { exact: true }).inputValue(),
    "尚未完成的知识草稿",
  );
  await page
    .getByRole("dialog", { name: "公共资料编辑" })
    .getByRole("button", { name: "放弃并关闭", exact: true })
    .click();
  checks.push("公共资料编辑草稿恢复");
  await page
    .getByRole("button", { name: "＋ 新建公共资料", exact: true })
    .click();
  await page.getByLabel("资料标题", { exact: true }).fill("可删除的临时草稿");
  await page.getByRole("button", { name: "保存公共资料", exact: true }).click();
  await page
    .getByRole("dialog", { name: "公共资料编辑" })
    .waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "删除 可删除的临时草稿", exact: true })
    .click();
  await page.getByRole("button", { name: "确认删除资料", exact: true }).click();
  await page
    .getByRole("dialog", { name: "删除公共资料" })
    .waitFor({ state: "hidden" });
  assert.equal(cli("query_contexts").total, 1);
  assert.equal(
    await page
      .getByRole("button", { name: "删除 统一模型输入边界", exact: true })
      .isDisabled(),
    true,
  );
  checks.push("公共资料删除与已引用条目的删除保护");
  await page.getByLabel("外观主题").selectOption("light");
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, "work-context-light.png") });
  await page.getByLabel("外观主题").selectOption("dark");
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, "work-context-dark.png") });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1040, 700),
  );
  await page.waitForTimeout(200);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  checks.push("明暗主题及最小窗口布局");
  await app.evaluate(({ app }) => app.exit(0));
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await nav();
  await page.getByLabel("上下文项目", { exact: true }).selectOption(project.id);
  await page.getByRole("button", { name: "项目引用", exact: true }).click();
  await page.getByText("统一模型输入边界 · 固定 v3", { exact: true }).waitFor();
  checks.push("重启保留公共历史和项目固定引用");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  writeFileSync(
    join(
      root,
      `docs/verification/context-${packaged ? "packaged" : "desktop"}-report.json`,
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
} catch (error) {
  if (app) {
    const pages = app.windows();
    if (pages[0]) {
      console.error(
        (await pages[0].locator("body").innerText()).slice(0, 5000),
      );
      await pages[0]
        .screenshot({ path: join(out, "work-context-failure.png") })
        .catch(() => {});
    }
  }
  throw error;
} finally {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close().catch(() => {});
  }
  rmSync(dir, { recursive: true, force: true });
}
