import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  createReadStream,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

assert.equal(process.platform, "darwin", "DMG 验证需要 macOS");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const dmg = resolve(
  process.argv[2] ||
    join(root, "release", `LocalFlow-${pkg.version}-universal.dmg`),
);
const dir = mkdtempSync(join(tmpdir(), "localflow-dmg-"));
const mount = join(dir, "volume"),
  installed = join(dir, "installed", "LocalFlow.app");
const run = (file, args) =>
  execFileSync(file, args, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
let mounted = false;
try {
  const checks = [];
  run("/usr/bin/hdiutil", ["verify", dmg]);
  checks.push("DMG 文件校验通过");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(dmg)) hash.update(chunk);
  const sha256 = hash.digest("hex");
  mkdirSync(mount);
  run("/usr/bin/hdiutil", [
    "attach",
    "-readonly",
    "-nobrowse",
    "-mountpoint",
    mount,
    dmg,
  ]);
  mounted = true;
  const app = join(mount, "LocalFlow.app");
  assert.ok(statSync(app).isDirectory());
  assert.equal(readlinkSync(join(mount, "Applications")), "/Applications");
  checks.push("安装盘包含 App 与 Applications 拖放入口");
  const plist = join(app, "Contents", "Info.plist");
  const value = (key) =>
    run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist]).trim();
  assert.equal(value("CFBundleIdentifier"), "com.localflow.desktop");
  assert.equal(value("CFBundleShortVersionString"), pkg.version);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
  checks.push("安装盘中 App 版本与完整签名验证通过");
  const architecture = run("/usr/bin/lipo", [
    "-archs",
    join(app, "Contents", "MacOS", "LocalFlow"),
  ]).trim();
  assert.deepEqual(architecture.split(/\s+/).sort(), ["arm64", "x86_64"]);
  const minimumMacOS = value("LSMinimumSystemVersion");
  const frameworks = join(app, "Contents", "Frameworks");
  const binaries = [
    join(frameworks, "Electron Framework.framework", "Electron Framework"),
    ...["", " (GPU)", " (Renderer)", " (Plugin)"].map((suffix) => {
      const name = "LocalFlow Helper" + suffix;
      return join(frameworks, name + ".app", "Contents", "MacOS", name);
    }),
  ];
  for (const binary of binaries)
    assert.deepEqual(
      run("/usr/bin/lipo", ["-archs", binary]).trim().split(/\s+/).sort(),
      ["arm64", "x86_64"],
      binary,
    );
  checks.push("主程序、Electron 框架与 Helpers 均包含 arm64 和 x86_64");
  mkdirSync(dirname(installed));
  run("/usr/bin/ditto", [app, installed]);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", installed]);
  run("/usr/bin/hdiutil", ["detach", mount]);
  mounted = false;
  checks.push("复制到隔离安装目录并卸载安装盘，签名保持有效");
  const env = {
    ...process.env,
    LOCALFLOW_SMOKE_OUTPUT: dir,
    LOCALFLOW_APP_EXECUTABLE: join(installed, "Contents", "MacOS", "LocalFlow"),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const smoke = JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "scripts", "memory-smoke.mjs")],
      { cwd: root, env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
    ),
  );
  assert.equal(smoke.version, pkg.version);
  assert.equal(smoke.packaged, true);
  assert.equal(smoke.errors.length, 0);
  checks.push("DMG 内安装副本离线启动与 15 项记忆/持久化界面流程通过");
  const report = {
    version: pkg.version,
    verified_at: new Date().toISOString(),
    artifact: basename(dmg),
    bytes: statSync(dmg).size,
    sha256,
    architecture,
    minimumMacOS,
    checks,
    smoke,
    signature: "local ad-hoc; deep/strict verified",
    notarized: false,
    workspace: "all writes isolated in temporary directories",
  };

  writeFileSync(
    dmg + ".report.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  writeFileSync(dmg + ".sha256", `${sha256}  ${basename(dmg)}\n`);
  console.log(JSON.stringify(report, null, 2));
} finally {
  // 只卸载本脚本创建的临时挂载点；卸载失败时保留目录，避免递归处理挂载卷。
  if (mounted) {
    run("/usr/bin/hdiutil", ["detach", mount]);
    mounted = false;
  }
  rmSync(dir, { recursive: true, force: true });
}
