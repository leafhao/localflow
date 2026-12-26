# macOS 通用安装包

## 安装

从 [GitHub 最新发布页](https://github.com/leafhao/localflow/releases/latest) 下载文件名以 `-universal.dmg` 结尾的安装盘。Apple 芯片和 Intel Mac 共用一个文件，最低系统版本为 macOS 13。

1. 完全退出旧版 LocalFlow。
2. 打开 DMG，将 LocalFlow 拖到 Applications。
3. 从应用程序目录启动并推出安装盘。

桌面应用无需安装 Node.js。已有数据保留在 `~/Library/Application Support/LocalFlow`，安装包不含用户数据库、附件或备份配置。CLI、MCP 和 Skill 的源码接入另见[使用手册](05-operations.md)。

应用使用本地 ad-hoc 签名，尚无 Developer ID 签名和 Apple 公证。macOS 可能阻止首次打开。请核对下载来源及校验值，再按系统提示决定是否打开。App 不会自动更新。

## 自动发布

每次推送到 `main` 都会触发 [Publish macOS DMG](https://github.com/leafhao/localflow/actions/workflows/release-dmg.yml)。工作流使用 macOS、Node 24 和锁定的公共 npm 依赖构建通用包，执行核心测试及安装盘验证。全部通过才将 DMG 和同名 `.sha256` 上传至对应提交的 Release。分支开发与 PR 不发布。

版本首次发布使用 `v版本号` 标签，同一版本后续提交追加短提交号，保留之前的安装包。只有仍为 main 最新提交的构建才申请标为 Latest。失败后可在 Actions 重跑，也可在 main 手动触发。已发布的版本不会被重跑覆盖。

## 本机构建与验证

```sh
npm ci
npm run package:dmg
npm test
npm run verify:dmg
```

安装盘位于 `release/LocalFlow-版本号-universal.dmg`。本地打包命令只生成文件，发布由工作流单独执行。验证脚本只读挂载安装盘，核对拖放入口、版本、主程序、Electron 框架和辅助进程的双架构及签名，再复制到隔离目录，卸载后运行离线界面与持久化检查。报告和 SHA-256 文件生成在 DMG 旁。需要指定文件时使用 `npm run verify:dmg -- /绝对路径/安装盘.dmg`。

下载后，把安装盘和对应校验文件放到同一目录，进入该目录执行以下命令，将版本号替换成实际版本。

```sh
shasum -a 256 -c LocalFlow-0.7.3-universal.dmg.sha256
```

以下为历史单架构版本的验证记录。

## 0.5.0 初次结果

2026-10-22：DMG 内部校验、安装入口、版本/arm64、复制前后完整签名验证通过。安装副本在磁盘映像卸载后通过 15 项离线记忆/持久化界面流程；没有 renderer 异常或页面级外部 HTTP 请求。体积 123,100,135 bytes，SHA-256 `c36b613a57ee097468694a037585e2fd4a3896191579ecde69933b7e84c81f92`。报告见 [dmg-report.json](verification/dmg-report.json)。


## 0.5.1 图标更新结果

更新“三节点递进”图标，并统一 App 内标识、Dock 与安装盘。最新 DMG 体积 126,314,631 bytes；完整校验、复制前后签名与卸载安装盘后的 15 项界面流程通过。当前 SHA-256 `044f7b64e26f2effd43d90674a591363e383a35402e2f08d984f5fc7e9e92d2f`，最新报告仍见 [dmg-report.json](verification/dmg-report.json)。图标设计与生成提示词见 [品牌资产](../assets/brand/README.md)。


## 0.5.2 留白调整结果

收紧图标透明边距，相同图标尺寸下可见主体约增加 14% 高度；设计和配色沿用上一版。新安装盘 `LocalFlow-0.5.2-arm64.dmg` 为 127,159,944 bytes，SHA-256 `5edf42d253b19b4afdaf9a6386512aa8a47f929ceada061b04924543dec1e1d3`；映像、签名与隔离安装副本的 15 项界面流程通过。最新证据见 [dmg-report.json](verification/dmg-report.json)。


## 0.5.3 柔和浅色结果

图标底色改为浅紫蓝，末端节点使用柔和薄荷绿；保持紧凑留白和图案。当前安装盘 `LocalFlow-0.5.3-arm64.dmg` 为 126,946,445 bytes，SHA-256 `a5c5578631ed2a0dfac7cd40067d9414da8cab3b823befe2852402054c4f5f6c`。映像、签名和隔离安装副本的 15 项界面流程通过；最新证据仍见 [dmg-report.json](verification/dmg-report.json)。


## 0.5.4 中等明度结果

恢复图标中等明度的蓝紫和青绿色彩，减少上一版泛白观感。安装盘 `LocalFlow-0.5.4-arm64.dmg` 为 127,103,568 bytes，SHA-256 `7f507089c53a357e2775b7f9d3c85475fca91c96d7ebf9c277cb631e75a410a2`。完整校验、签名与隔离安装副本 15 项界面流程通过；最新证据见 [dmg-report.json](verification/dmg-report.json)。
