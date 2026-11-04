import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "lf-keychain-session-"));
const env = { ...process.env, LOCALFLOW_DATA_DIR: dir, NODE_NO_WARNINGS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const executablePath = process.env.LOCALFLOW_APP_EXECUTABLE;
const configFile = join(dir, "remote-backup.json");
writeFileSync(
  configFile,
  JSON.stringify({
    config: {
      provider: "s3",
      enabled: true,
      endpoint: "https://backup.invalid",
      bucket: "fixture-bucket",
    },
    password: "",
    s3Credentials: Buffer.from("test-cipher-not-real").toString("base64"),
    records: [],
  }),
);
const launch = () =>
  electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
  });
let app;
const checks = [],
  errors = [];
try {
  app = await launch();
  let page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  const nav = () =>
    page
      .locator(".sidebar")
      .getByRole("button", { name: "备份与恢复", exact: true })
      .click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const initial = await page.evaluate(() =>
    window.localflow.call("remote_backup_state"),
  );
  assert.equal(initial.authorizationRequired, true);
  assert.equal(initial.records.length, 0);
  assert.equal(initial.nextDue, null);
  checks.push("到期旧密文启动后只显示待授权，无失败记录或网络备份");
  await app.evaluate(({ safeStorage }) => {
    globalThis.__keychainProbe = { calls: 0, deny: true };
    safeStorage.decryptStringAsync = async () => {
      globalThis.__keychainProbe.calls++;
      if (globalThis.__keychainProbe.deny) throw new Error("cancelled");
      return {
        result: JSON.stringify({
          accessKeyId: "fixture",
          secretAccessKey: "fixture-secret",
        }),
        shouldReEncrypt: false,
      };
    };
    safeStorage.isAsyncEncryptionAvailable = async () => {
      throw new Error("unexpected keychain availability access");
    };
  });
  await nav();
  await button("解锁备份凭据").waitFor();
  assert.equal(await app.evaluate(() => globalThis.__keychainProbe.calls), 0);
  await button("解锁备份凭据").click();
  await page.getByRole("alert").filter({ hasText: "备份凭据未解锁" }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.__keychainProbe.calls), 1);
  assert.equal(
    (await page.evaluate(() => window.localflow.call("remote_backup_state")))
      .authorizationRequired,
    true,
  );
  checks.push("只有点击解锁才访问凭据；取消保留待解锁状态");
  await app.evaluate(() => {
    globalThis.__keychainProbe.deny = false;
  });
  await button("解锁备份凭据").click();
  await page
    .getByRole("status")
    .filter({ hasText: "备份凭据已解锁" })
    .waitFor();
  await button("解锁备份凭据").waitFor({ state: "hidden" });
  await page
    .getByRole("alert")
    .filter({ hasText: "备份凭据待解锁" })
    .waitFor({ state: "hidden" });
  const unlocked = await page.evaluate(async () => {
    const s = await window.localflow.call("remote_backup_state");
    await window.localflow.call("remote_backup_save", {
      config: { ...s.config, enabled: false },
    });
    return s;
  });
  assert.equal(unlocked.authorizationRequired, false);
  assert.equal(unlocked.busy, false);
  assert.equal(unlocked.records.length, 0);
  assert.ok(unlocked.nextDue);
  assert.equal(await app.evaluate(() => globalThis.__keychainProbe.calls), 2);
  checks.push("解锁成功立即刷新，单独解锁不测试连接或上传");
  assert.equal(
    readFileSync(configFile, "utf8").includes("fixture-secret"),
    false,
  );
  checks.push("解锁结果只留内存，不回写明文凭据");
  mkdirSync(join(root, "output/playwright"), { recursive: true });
  await page.screenshot({
    path: join(
      root,
      `output/playwright/keychain-session-${executablePath ? "packaged" : "source"}.png`,
    ),
  });
  await app.close();
  app = null;
  const disk = JSON.parse(readFileSync(configFile, "utf8"));
  disk.config.enabled = true;
  writeFileSync(configFile, JSON.stringify(disk));
  app = await launch();
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  const restarted = await page.evaluate(() =>
    window.localflow.call("remote_backup_state"),
  );
  assert.equal(restarted.authorizationRequired, true);
  assert.equal(restarted.records.length, 0);
  assert.equal(restarted.nextDue, null);
  checks.push("重启清除会话授权，自动备份保持暂停");
  assert.deepEqual(errors, []);
  const report = {
    ok: true,
    mode: executablePath ? "packaged" : "source",
    checks,
    errors,
    keychainBackend: "test double; no real keychain accessed",
    workspace: "temporary isolated workspace",
  };
  writeFileSync(
    join(root, `docs/verification/keychain-session-${report.mode}.json`),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
