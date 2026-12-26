const { execFileSync } = require("node:child_process");
const { join } = require("node:path");

module.exports = async (context) => {
  if (context.electronPlatformName !== "darwin") return;
  // Only sign the final merged app. Per-architecture signatures differ.
  if (/-(x64|arm64)-temp$/.test(context.appOutDir)) return;
  const app = join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
  );
  // 本机离线构建：完整签署应用包，不能保留 Electron 的 linker-only 签名。
  // 不自动选择钥匙串证书，不更改 Gatekeeper、通知授权或其他系统安全设置。
  execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app], {
    stdio: "inherit",
  });
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], {
    stdio: "inherit",
  });
  console.log("LocalFlow: full local ad-hoc application signature verified.");
};
