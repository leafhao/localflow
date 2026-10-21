import { _electron as electron } from "playwright";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "localflow-native-")),
  root = resolve(".");
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const executable =
  process.env.LOCALFLOW_APP_EXECUTABLE ||
  join(root, "release/mac-arm64/LocalFlow.app/Contents/MacOS/LocalFlow");
const appPath = resolve(executable, "../../..");
const cli = (operation, input) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "dist/desktop/cli.cjs"), operation, JSON.stringify(input)],
      { env, encoding: "utf8" },
    ),
  );
const checkIDs = [];
let app;
try {
  const verify = spawnSync(
    "/usr/bin/codesign",
    ["--verify", "--deep", "--strict", appPath],
    { encoding: "utf8" },
  );
  assert.equal(verify.status, 0, verify.stderr);
  const signature = spawnSync(
    "/usr/bin/codesign",
    ["-dv", "--verbose=2", appPath],
    { encoding: "utf8" },
  ).stderr;
  assert.match(signature, /Identifier=com\.localflow\.desktop/);
  assert.match(signature, /Info.plist entries=/);
  assert.doesNotMatch(signature, /linker-signed/);
  const project = cli("create_project", {
    name: "系统通知验收",
    prefix: "NOTICE",
  });
  const task = cli("create_issue", {
    project_id: project.id,
    title: `到期通知验证 ${Date.now()}`,
    due_date: "2026-01-01",
  });
  app = await electron.launch({ executablePath: executable, args: [], env });
  const page = await app.firstWindow();
  await page
    .getByRole("button", { name: "＋ 新建任务", exact: true })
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
  assert.equal(
    runtime.version,
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
  );
  const notification = await page.evaluate(() =>
    window.localflow.call("test_notification"),
  );
  assert.equal(notification.status, "delivered", notification.message);
  checkIDs.push(notification.id);
  const state = cli("state", {}),
    due = state.entities.find(
      (e) =>
        e.kind === "notification" &&
        e.data.issue_id === task.id &&
        e.data.title === "任务已逾期",
    );
  assert.ok(due, "Startup reminder did not persist in inbox");
  checkIDs.push(`localflow-due:${due.id}`);
  const history = async () =>
    app.evaluate(
      async ({ Notification }, ids) =>
        (await Notification.getHistory())
          .filter((n) => ids.includes(n.id))
          .map((n) => ({ id: n.id, title: n.title, body: n.body })),
      checkIDs,
    );
  let delivered = [];
  for (let i = 0; i < 20; i++) {
    delivered = await history();
    if (delivered.length === checkIDs.length) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.deepEqual(
    delivered.map((n) => n.id).sort(),
    [...checkIDs].sort(),
    "Test and real due reminder must both appear in macOS Notification Center history",
  );
  assert.ok(delivered.some((n) => n.body.includes(task.title)));
  // 事件与系统历史两重验证；不是以 isSupported 或单次调用成功作为通过条件。
  await app.evaluate(() => {
    process.getBuiltinModule("node:v8").setFlagsFromString("--expose-gc");
    process.getBuiltinModule("node:vm").runInNewContext("gc")();
  });
  assert.equal(
    (await history()).length,
    checkIDs.length,
    "Delivered notifications disappeared during retention check",
  );
  const scheduledTask = cli("create_issue", {
    project_id: project.id,
    title: `运行中到期验证 ${Date.now()}`,
    due_date: "2026-01-01",
  });
  console.log(
    "Waiting for the real 60-second reminder interval (no manual tick)…",
  );
  const scheduledStart = Date.now();
  let scheduledNotice;
  for (let i = 0; i < 150; i++) {
    const current = await page.evaluate(() => window.localflow.call("state"));
    scheduledNotice = current.entities.find(
      (e) =>
        e.kind === "notification" &&
        e.data.issue_id === scheduledTask.id &&
        e.data.title === "任务已逾期",
    );
    if (scheduledNotice) {
      assert.equal(
        current.entities.filter(
          (e) =>
            e.kind === "notification" &&
            e.data.issue_id === task.id &&
            e.data.title === "任务已逾期",
        ).length,
        1,
        "Startup task reminder duplicated on the next interval",
      );
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(
    scheduledNotice,
    "Background interval did not check the newly created due task",
  );
  checkIDs.push(`localflow-due:${scheduledNotice.id}`);
  for (let i = 0; i < 20; i++) {
    delivered = await history();
    if (delivered.length === checkIDs.length) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(
    delivered.some(
      (n) =>
        n.id === `localflow-due:${scheduledNotice.id}` &&
        n.body.includes(scheduledTask.title),
    ),
    "Scheduled reminder missing from native Notification Center history",
  );
  const report = {
    passed: true,
    runtime,
    notificationResult: notification,
    signature: {
      verified: true,
      identifier: "com.localflow.desktop",
      infoPlistBound: true,
      linkerOnly: false,
      type: "complete local ad-hoc app signature",
    },
    checks: [
      "complete app signature and bundle identity",
      "real native test delivery receipt",
      "startup due reminder persisted",
      "test and due reminders in macOS Notification Center history",
      "notification retained beyond request",
      "real 60-second interval delivers newly due task",
      "existing due task not duplicated on next interval",
      "temporary workspace only",
    ],
    deliveredNotifications: delivered,
    scheduledReminderWaitMs: Date.now() - scheduledStart,
    notificationAuthorizationNotChanged: true,
    loginSettingsNotChanged: true,
    dataDirIsTemporary: true,
    note: "Receipt plus Notification Center history verified. Visual banner still follows the user's notification style and Focus settings; no system permissions auto-granted.",
  };
  writeFileSync(
    join(root, "output/playwright/native-packaged-report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) {
    try {
      await app.evaluate(
        ({ Notification }, ids) => Notification.remove(ids),
        checkIDs,
      );
    } catch {}
    await app.close();
  }
  rmSync(dir, { recursive: true, force: true });
}
