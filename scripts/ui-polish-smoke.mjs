import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-polish-"));
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const cli = (op, data = {}) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "dist/desktop/cli.cjs"), op, JSON.stringify(data)],
      { env, encoding: "utf8" },
    ),
  );
const data = {
  title: "工作服务器资料",
  category: "resource",
  summary: "服务器用途、账号与连接方式统一记录，点击资料即可阅读。",
  body: "第一版示例内容",
  sources: [],
  status: "confirmed",
  review_date: "",
  default_include: false,
};
const record = cli("save_entity", { kind: "context", data });
cli("save_entity", {
  kind: "context",
  id: record.id,
  revision: record.revision,
  data: { ...data, body: "当前版本示例内容" },
});
for (let i = 0; i < 36; i++)
  cli("create_project", {
    name: `离线项目 ${String(i + 1).padStart(2, "0")} · 资料与执行`,
    prefix: `UX${i}`,
  });
const checks = [],
  errors = [],
  requests = [];
const out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE;
let app;
try {
  app = await electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
  });
  const page = await app.firstWindow();
  page.on("dialog", (dialog) => dialog.accept());
  page.setDefaultTimeout(12000);
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /工作上下文/ })
    .click();
  const card = page.locator(".context-card"),
    detail = page.getByRole("dialog", { name: "公共资料详情", exact: true });
  await card.waitFor();
  const summaryBox = await card.locator("p").boundingBox();
  await page.mouse.click(
    summaryBox.x + summaryBox.width / 2,
    summaryBox.y + summaryBox.height / 2,
  );
  await detail.waitFor();
  await detail.getByText("当前版本示例内容", { exact: true }).waitFor();
  await page.getByRole("button", { name: "关闭资料", exact: true }).click();
  const cardBox = await card.boundingBox();
  await page.mouse.click(cardBox.x + 8, cardBox.y + 8);
  await detail.waitFor();
  await page.getByRole("button", { name: "关闭资料", exact: true }).click();
  checks.push("摘要与卡片空白区域直接打开资料");
  const open = page.getByRole("button", {
    name: "查看 工作服务器资料",
    exact: true,
  });
  for (const key of ["Enter", "Space"]) {
    await open.focus();
    await page.keyboard.press(key);
    await detail.waitFor();
    await page.getByRole("button", { name: "关闭资料", exact: true }).click();
  }
  checks.push("原生标题按钮支持 Enter / Space 打开");
  await page
    .getByRole("button", { name: "编辑 工作服务器资料", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "公共资料编辑", exact: true })
    .waitFor();
  assert.equal(await detail.count(), 0);
  // The form close action preserves the unsaved draft; discard explicitly in this isolated test.
  await page.getByRole("button", { name: "放弃并关闭", exact: true }).click();
  checks.push("编辑操作独立，不误打开资料详情");
  await page
    .getByRole("button", { name: "删除 工作服务器资料", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "删除公共资料", exact: true })
    .waitFor();
  assert.equal(await detail.count(), 0);
  await page.getByRole("button", { name: "取消删除", exact: true }).click();
  checks.push("删除操作独立，取消保留资料");
  assert.equal(
    await page.evaluate(() => CSS.supports("appearance", "base-select")),
    true,
  );
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("外观主题", { exact: true }).selectOption(theme);
    await page.waitForFunction(
      (t) => document.documentElement.dataset.theme === t,
      theme,
    );
    await page.waitForTimeout(250);
    const filter = page.getByLabel("资料状态筛选", { exact: true });
    assert.equal(
      await filter.evaluate((e) => getComputedStyle(e).appearance),
      "base-select",
    );
    await filter.click();
    await page
      .getByRole("option", { name: "已确认", exact: true })
      .waitFor({ state: "visible" });
    await page.screenshot({ path: join(out, `polish-${theme}-menu.png`) });
    await page.getByRole("option", { name: "已确认", exact: true }).click();
    assert.equal(await filter.inputValue(), "confirmed");
    await filter.focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await filter.inputValue(), "deprecated");
    assert.equal(await card.count(), 0);
    await filter.selectOption("all");
    checks.push(`${theme} 主题的弹出菜单、鼠标选择与键盘筛选`);
  }
  const project = page.getByLabel("上下文项目", { exact: true });
  await project.click();
  await page
    .getByRole("option")
    .filter({ hasText: "离线项目 36" })
    .waitFor({ state: "attached" });
  const dimensions = await project.evaluate((e) => {
    const s = getComputedStyle(e, "::picker(select)");
    return { maxHeight: s.maxHeight, overflow: s.overflowY };
  });
  assert.equal(dimensions.overflow, "auto");
  assert.ok(parseFloat(dimensions.maxHeight) <= 340);
  await page.getByRole("option").filter({ hasText: "离线项目 36" }).click();
  assert.notEqual(await project.inputValue(), "");
  checks.push("36 个项目的长菜单可滚动并选择末项");
  await open.click();
  await detail.waitFor();
  const version = page.getByLabel("资料历史版本", { exact: true });
  await version.click();
  await page.getByRole("option", { name: /v1/ }).click();
  await detail.getByText("第一版示例内容", { exact: true }).waitFor();
  await page.screenshot({ path: join(out, "polish-context-history.png") });
  checks.push("详情内弹出菜单位于遮罩上方且可切换历史版本");
  assert.equal(cli("query_contexts").total, 1);
  assert.equal(cli("get_context", { id: record.id }).current_version, 2);
  checks.push("浏览、编辑取消和删除取消未修改资料版本");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  const report = {
    ok: true,
    mode: packaged ? "packaged" : "source",
    checks,
    errors,
    network_requests: requests,
  };
  writeFileSync(
    join(
      root,
      `docs/verification/ui-polish-${packaged ? "packaged" : "source"}.json`,
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
