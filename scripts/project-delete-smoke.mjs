import { _electron as electron } from "playwright";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-delete-ui-"));
const output = join(root, "output/playwright");
mkdirSync(output, { recursive: true });
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const cli = (op, input = {}, extra = {}) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        join(root, "dist/desktop/cli.cjs"),
        op,
        typeof input === "string" ? input : JSON.stringify(input),
      ],
      { env: { ...env, ...extra }, encoding: "utf8" },
    ),
  );
const keep = cli("create_project", { name: "保留项目", prefix: "KEEP" });
cli("create_issue", { project_id: keep.id, title: "需要保留的任务" });
const target = cli("create_project", { name: "临时项目", prefix: "TEMP" });
const m = cli("create_milestone", { project_id: target.id, name: "临时交付" });
const parent = cli("create_issue", {
  project_id: target.id,
  title: "父任务",
  milestone_id: m.id,
});
const dep = cli("create_issue", { project_id: target.id, title: "前置任务" });
const child = cli("create_issue", {
  project_id: target.id,
  title: "归档子任务",
  parent_id: parent.id,
  blocked_by: [dep.id],
  archived: true,
});
cli("add_comment", { issue_id: child.id, body: "原始评论" });
const empty = cli("create_project", { name: "空白临时项目", prefix: "EMPTY" });
const packaged = process.env.LOCALFLOW_APP_EXECUTABLE;
const launch = () =>
  electron.launch({
    args: packaged ? [] : [root],
    ...(packaged ? { executablePath: packaged } : {}),
    env,
    timeout: 30000,
  });
let app;
const errors = [];
try {
  app = await launch();
  let page = await app.firstWindow();
  await page.context().setOffline(true);
  page.on("pageerror", (e) => errors.push(e.message));
  await page
    .locator(".nav-item")
    .filter({ hasText: /^临时项目/ })
    .click();
  const confirmation = async () => {
    await page.getByRole("button", { name: "项目设置", exact: true }).click();
    await page.getByRole("button", { name: "删除项目…", exact: true }).click();
    await page.getByRole("dialog", { name: "删除项目确认" }).waitFor();
  };
  await confirmation();
  assert.equal(
    await page
      .getByRole("button", { name: "永久删除项目", exact: true })
      .isDisabled(),
    true,
  );
  await page.getByLabel("输入项目名称以确认").fill("错误名称");
  assert.equal(
    await page
      .getByRole("button", { name: "永久删除项目", exact: true })
      .isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert.ok(cli("state").projects.some((p) => p.id === target.id));
  await confirmation();
  cli("add_comment", { issue_id: child.id, body: "确认期间新增的评论" });
  await page.getByLabel("输入项目名称以确认").fill(target.name);
  await page.getByRole("button", { name: "永久删除项目", exact: true }).click();
  await page
    .getByRole("dialog", { name: "删除项目确认" })
    .getByRole("alert")
    .filter({ hasText: "项目内容已变化" })
    .waitFor();
  assert.ok(cli("state").projects.some((p) => p.id === target.id));
  // The next confirmation must display a fresh scope, rather than retrying a stale token.
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await confirmation();
  await page.getByText(/3 个任务（含归档）、1 个里程碑、2 条评论/).waitFor();
  await page.getByLabel("输入项目名称以确认").fill(target.name);
  await page.mouse.move(600, 100);
  await page.screenshot({ path: join(output, "delete-project-confirm.png") });
  await page.getByRole("button", { name: "永久删除项目", exact: true }).click();
  await page
    .getByRole("dialog", { name: "删除项目确认" })
    .waitFor({ state: "hidden" });
  await page
    .getByRole("status")
    .filter({ hasText: "已删除项目「临时项目」" })
    .waitFor();
  let state = cli("state");
  assert.equal(
    state.projects.some((p) => p.id === target.id),
    false,
  );
  assert.deepEqual(
    state.issues.map((i) => i.project_id),
    [keep.id],
  );
  assert.equal(state.comments.length, 0);
  assert.equal(state.milestones.length, 0);
  const recoveryPath = JSON.parse(
    state.events.find((e) => e.action === "删除项目").detail,
  ).recoveryPath;
  const recovery = JSON.parse(readFileSync(recoveryPath, "utf8"));
  assert.equal(recovery.issues.find((i) => i.id === child.id).archived, true);
  assert.equal(recovery.comments.length, 2);
  const recovered = cli("import", recoveryPath, {
    LOCALFLOW_DATA_DIR: join(dir, "restore-check"),
  });
  assert.equal(recovered.projects.length, 3);
  assert.equal(recovered.issues.length, 4);
  await page
    .locator(".nav-item")
    .filter({ hasText: /^空白临时项目/ })
    .click();
  await confirmation();
  await page.getByText(/0 个任务（含归档）、0 个里程碑、0 条评论/).waitFor();
  await page.getByLabel("输入项目名称以确认").fill(empty.name);
  await page.getByRole("button", { name: "永久删除项目", exact: true }).click();
  await page
    .getByRole("dialog", { name: "删除项目确认" })
    .waitFor({ state: "hidden" });
  assert.deepEqual(
    cli("state").projects.map((p) => p.id),
    [keep.id],
  );
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.locator(".nav-item").filter({ hasText: "保留项目" }).waitFor();
  assert.deepEqual(
    cli("state").projects.map((p) => p.id),
    [keep.id],
  );
  assert.deepEqual(errors, []);
  const report = {
    passed: true,
    packaged: !!packaged,
    checks: [
      "exact-name confirmation",
      "cancel preserves data",
      "concurrent changes rejected",
      "fresh scope includes archived tasks and comments",
      "project cascade deletion",
      "other project preserved",
      "pre-delete snapshot restored",
      "empty project deletion",
      "restart persistence",
    ],
    rendererErrors: errors,
    dataDirIsTemporary: true,
  };
  writeFileSync(
    join(
      output,
      packaged
        ? "project-delete-packaged-report.json"
        : "project-delete-desktop-report.json",
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} catch (e) {
  if (app) {
    try {
      const page = await app.firstWindow();
      await page.screenshot({ path: join(output, "delete-failure.png") });
      console.error((await page.locator("body").innerText()).slice(-10000));
    } catch {}
  }
  throw e;
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
