import { _electron as electron } from "playwright";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-memory-ui-"));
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
const p = cli("create_project", { name: "离线记忆工作区", prefix: "MEM" });
const parent = cli("create_issue", { project_id: p.id, title: "父任务" });
const task = cli("create_issue", {
  project_id: p.id,
  title: "子任务",
  parent_id: parent.id,
});
cli("save_memory", {
  data: {
    project_id: p.id,
    scope: "issue",
    node_id: parent.id,
    title: "父级约束",
    body: "固定样本口径",
    status: "confirmed",
  },
});
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE;
const launch = () =>
  electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
    timeout: 30000,
  });
const checks = [],
  errors = [],
  requests = [];
let app, page;
async function open() {
  app = await launch();
  page = await app.firstWindow();
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Agent 与记忆", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Agent 与记忆", exact: true })
    .waitFor();
  await page.getByLabel("记忆所属项目").selectOption(p.id);
}
try {
  await open();
  const version = await app.evaluate(({ app }) => app.getVersion());
  assert.equal(
    version,
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
  );
  await page.getByRole("button", { name: "新增节点记忆", exact: true }).click();
  await page.getByLabel("记忆标题", { exact: true }).fill("项目输入规范");
  await page.getByLabel("记忆正文", { exact: true }).fill("原始草稿");
  await page
    .getByLabel("记忆来源", { exact: true })
    .fill("/tmp/input-contract.md");
  await page.getByRole("button", { name: "保存节点记忆", exact: true }).click();
  await page
    .getByRole("dialog", { name: "节点记忆编辑" })
    .waitFor({ state: "hidden" });
  assert.equal(cli("get_memory_context", { project_id: p.id }).total, 0);
  checks.push("草稿不进入执行依据");
  await page
    .getByRole("button", { name: "编辑记忆 项目输入规范", exact: true })
    .click();
  await page.getByLabel("记忆正文", { exact: true }).fill("只用本地资源");
  await page.getByLabel("确认状态", { exact: true }).selectOption("confirmed");
  await page.getByRole("button", { name: "保存节点记忆", exact: true }).click();
  await page
    .getByRole("dialog", { name: "节点记忆编辑" })
    .waitFor({ state: "hidden" });
  assert.equal(cli("get_memory_context", { issue_id: task.id }).total, 2);
  checks.push("项目与父任务记忆继承到当前任务");
  await page
    .getByRole("button", { name: "历史 项目输入规范", exact: true })
    .click();
  await page.getByLabel("查看记忆版本").selectOption("1");
  await page
    .getByRole("dialog", { name: "记忆版本历史" })
    .getByText("原始草稿", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "关闭历史" }).click();
  checks.push("自动保存历史并可读取旧版");
  await page.getByLabel("搜索节点记忆").fill("不存在");
  assert.equal(await page.locator(".agent-memory .feature-card").count(), 0);
  await page.getByLabel("搜索节点记忆").fill("");
  checks.push("标题与正文搜索筛选");
  await page.getByRole("button", { name: "继承预览", exact: true }).click();
  await page.getByLabel("预览任务").selectOption(task.id);
  await page
    .getByRole("button", { name: "查看继承上下文", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "父级约束 · v1", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "复制 Agent 接续指令" }).click();
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.ok(copied.includes("agent_checkpoint") && copied.includes(task.id));
  checks.push("继承路径预览与无需填 ID 的接续指令");
  let binding = cli("agent_enter", {
    client: "ui-test",
    session_key: "chat-a",
    issue_id: task.id,
    directory: "/tmp/project-code",
  });
  await page.getByRole("button", { name: "会话与检查点", exact: true }).click();
  await page.getByRole("button", { name: "刷新记录" }).click();
  await page
    .getByText("已进入，尚未提交本阶段检查点", { exact: false })
    .waitFor();
  checks.push("会话状态区分进入与保存");
  await app.close();
  app = null;
  const saved = cli("agent_checkpoint", {
    binding_id: binding.binding.id,
    revision: binding.binding.revision,
    context_token: binding.packet.context_token,
    handoff: {
      current: "关闭 App 后保存的成果",
      decisions: "固定本地口径",
      questions: "等待验收",
      next: "阅读结果文件",
    },
    artifacts: ["/tmp/result.md"],
  });
  assert.equal(saved.saved, true);
  await open();
  await page.getByRole("button", { name: "会话与检查点", exact: true }).click();
  await page.getByText("关闭 App 后保存的成果", { exact: true }).waitFor();
  await page.getByText("保存状态：已保存检查点", { exact: true }).waitFor();
  checks.push("完全退出 App 后 CLI 保存，重开显示检查点与成果");
  await page.getByLabel("搜索会话与检查点").fill("result.md");
  assert.equal(await page.locator(".agent-memory .feature-card").count(), 1);
  await page.getByLabel("搜索会话与检查点").fill("");
  checks.push("按成果路径搜索检查点");

  await page.getByRole("button", { name: "节点记忆", exact: true }).click();
  await page
    .getByRole("button", { name: "编辑记忆 项目输入规范", exact: true })
    .click();
  const current = cli("state").entities.find(
    (e) => e.kind === "memory" && e.data.title === "项目输入规范",
  );
  cli("save_memory", {
    id: current.id,
    revision: current.revision,
    data: { ...current.data, body: "另一连接的新事实" },
  });
  await page.getByLabel("记忆正文", { exact: true }).fill("旧窗口尝试覆盖");
  await page.getByRole("button", { name: "保存节点记忆", exact: true }).click();
  await page
    .getByRole("dialog", { name: "节点记忆编辑" })
    .getByRole("alert")
    .filter({ hasText: "版本冲突" })
    .waitFor();
  assert.equal(
    cli("get_memory", { id: current.id }).data.body,
    "另一连接的新事实",
  );
  checks.push("旧窗口版本冲突不覆盖新记忆，保留编辑内容");
  await page.getByRole("button", { name: "关闭并保留草稿" }).click();
  await page.getByRole("button", { name: "恢复记忆草稿" }).click();
  assert.equal(
    await page.getByLabel("记忆正文", { exact: true }).inputValue(),
    "旧窗口尝试覆盖",
  );
  await page.getByRole("button", { name: "关闭并保留草稿" }).click();
  checks.push("未保存草稿可当场恢复");
  await app.close();
  app = null;
  await open();
  await page.getByRole("button", { name: "恢复记忆草稿" }).waitFor();
  checks.push("重启保留未提交的编辑草稿");
  await page.getByRole("button", { name: "丢弃草稿", exact: true }).click();
  await page
    .getByRole("button", { name: "编辑记忆 项目输入规范", exact: true })
    .click();
  await page.getByLabel("确认状态").selectOption("deprecated");
  await page.getByRole("button", { name: "保存节点记忆", exact: true }).click();
  await page
    .getByRole("dialog", { name: "节点记忆编辑" })
    .waitFor({ state: "hidden" });
  assert.equal(cli("get_memory_context", { issue_id: task.id }).total, 1);
  checks.push("失效条目保留记录但退出继承");
  await page.getByLabel("外观主题").selectOption("dark");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark",
  );
  await page.getByRole("button", { name: "会话与检查点", exact: true }).click();
  await page.getByText("关闭 App 后保存的成果", { exact: true }).waitFor();
  await page.getByLabel("外观主题").selectOption("light");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  checks.push("记忆与检查点页面适配明暗主题");
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(980, 680),
  );
  await page.getByRole("button", { name: "继承预览", exact: true }).click();
  await page.getByRole("button", { name: "查看继承上下文" }).click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  const output = process.env.LOCALFLOW_SMOKE_OUTPUT || root;
  mkdirSync(join(output, "docs/images"), { recursive: true });
  await page.screenshot({ path: join(output, "docs/images/v5-memory.png") });
  checks.push("最小窗口无横向溢出");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  checks.push("离线页面未发出外部 HTTP 请求且无 renderer 异常");
  const report = {
    version,
    packaged: !!packaged,
    date: new Date().toISOString(),
    checks,
    errors,
    requests,
  };
  mkdirSync(join(output, "docs/verification"), { recursive: true });
  writeFileSync(
    join(
      output,
      `docs/verification/memory-${packaged ? "packaged" : "desktop"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
