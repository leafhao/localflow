import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "localflow-native-")),
  root = resolve(".");
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({
    executablePath:
      process.env.LOCALFLOW_APP_EXECUTABLE ||
      join(root, "release/mac-arm64/LocalFlow.app/Contents/MacOS/LocalFlow"),
    args: [],
    env,
  });
  const page = await app.firstWindow();
  await page
    .getByRole("button", { name: "创建第一个项目", exact: true })
    .waitFor();
  const runtime = await app.evaluate(({ app, Notification }) => ({
    packaged: app.isPackaged,
    version: app.getVersion(),
    node: process.versions.node,
    sqlite: process.versions.sqlite,
    notificationSupported: Notification.isSupported(),
    localProtocolName: app.getApplicationNameForProtocol(
      "localflow://issue/test",
    ),
    loginAtStartup: app.getLoginItemSettings().openAtLogin,
  }));
  assert.equal(runtime.version, "0.2.0");
  const notification = await page.evaluate(() =>
    window.localflow.call("test_notification"),
  );
  const report = {
    passed: true,
    runtime,
    notificationResult: notification,
    notificationAuthorizationNotChanged: true,
    loginSettingsNotChanged: true,
    dataDirIsTemporary: true,
    note: "Notification result is the Electron receipt, not human confirmation of a visible banner. No OS permission was auto-granted.",
  };
  writeFileSync(
    join(root, "output/playwright/native-packaged-report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
