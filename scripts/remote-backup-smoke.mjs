import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "lf-s3-ui-"));
const executablePath = process.env.LOCALFLOW_TEST_EXECUTABLE;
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
const project = cli("create_project", {
  name: "S3备份界面测试",
  prefix: "BAK",
});
cli("create_issue", { project_id: project.id, title: "隔离任务" });
const launch = () =>
  electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
    timeout: 30000,
  });
const checks = [],
  errors = [],
  requests = [];
let app;
try {
  app = await launch();
  let page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const navigate = async () => {
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "备份与恢复", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "远程备份", exact: true })
      .waitFor();
  };
  await navigate();
  assert.equal(
    await page.getByLabel("启用定时远程备份", { exact: true }).isChecked(),
    false,
  );
  await page
    .getByLabel("WebDAV 目录地址", { exact: true })
    .fill("http://unsafe.example.com/dav/");
  await page.getByRole("button", { name: "保存备份配置", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "HTTPS" }).waitFor();
  checks.push("WebDAV入口保留，默认不联网，拒绝不安全地址");
  await page.getByLabel("备份方式", { exact: true }).selectOption("s3");
  assert.equal(
    await page.getByLabel("S3 Endpoint", { exact: true }).inputValue(),
    "https://s3.cstcloud.cn",
  );
  assert.equal(
    await page.getByLabel("S3 Region", { exact: true }).inputValue(),
    "us-east-1",
  );
  assert.equal(
    await page.getByLabel("S3 URL 风格", { exact: true }).inputValue(),
    "path",
  );
  assert.equal(
    await page.getByText("rclone 程序路径", { exact: true }).count(),
    0,
  );
  checks.push("S3表单与截图字段一致，不再要求命令行程序");
  await page.getByLabel("S3 Bucket", { exact: true }).fill("example-bucket");
  await page
    .getByLabel("S3 Access Key ID", { exact: true })
    .fill("TEST-ACCESS-ONLY");
  assert.equal(
    await page
      .getByLabel("S3 Access Key ID", { exact: true })
      .getAttribute("type"),
    "password",
  );
  await page
    .getByRole("button", { name: "显示输入的密钥", exact: true })
    .click();
  assert.equal(
    await page
      .getByLabel("S3 Access Key ID", { exact: true })
      .getAttribute("type"),
    "text",
  );
  await page
    .getByRole("button", { name: "隐藏输入的密钥", exact: true })
    .click();
  await page.getByRole("button", { name: "保存备份配置", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "同时填写" }).waitFor();
  checks.push("密钥默认遮罩可切换显示，缺少另一项不能保存");
  await page.getByLabel("S3 Access Key ID", { exact: true }).fill("");
  await page
    .getByLabel("S3 客户端应用", { exact: true })
    .selectOption("rclone");
  await page.getByLabel("S3 URL 风格", { exact: true }).selectOption("virtual");
  await page.getByRole("button", { name: "保存备份配置", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "配置已保存" }).waitFor();
  await page.getByRole("button", { name: "测试读写连接", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "请填写并保存 S3" })
    .waitFor();
  checks.push("配置保存与URL风格切换，未配置凭据不发起请求");
  await page.getByLabel("S3 URL 风格", { exact: true }).selectOption("path");
  await page.getByRole("button", { name: "保存备份配置", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "配置已保存" }).waitFor();
  mkdirSync(join(root, "output/playwright"), { recursive: true });
  await page.screenshot({
    path: join(root, "output/playwright/s3-backup.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1040, height: 700 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  checks.push("最小窗口表单无横向溢出");
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await navigate();
  assert.equal(
    await page.getByLabel("S3 Bucket", { exact: true }).inputValue(),
    "example-bucket",
  );
  assert.equal(
    await page.getByLabel("S3 URL 风格", { exact: true }).inputValue(),
    "path",
  );
  const remoteState = await page.evaluate(() =>
    window.localflow.call("remote_backup_state"),
  );
  assert.equal(remoteState.hasS3Credentials, false);
  assert.equal(remoteState.config.s3ClientApplication, "rclone");
  assert.equal(remoteState.config.provider, "s3");
  checks.push("重启后非敏感配置及客户端应用保留，状态不返回密钥");
  const state = cli("state");
  assert.equal(state.projects.length, 1);
  assert.equal(state.issues.length, 1);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  const report = {
    version: JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
      .version,
    packaged: !!executablePath,
    checks,
    errors,
    rendererRequests: requests,
    realCloudAccountTested: false,
    keychainAuthorizationTested: false,
  };
  mkdirSync(join(root, "docs/verification"), { recursive: true });
  writeFileSync(
    join(
      root,
      `docs/verification/remote-backup-${executablePath ? "packaged" : "source"}.json`,
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
}
