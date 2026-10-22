# DMG 交付（0.5.4）

## 用户安装

当前交付本机 Apple Silicon 安装盘：`release/LocalFlow-0.5.4-arm64.dmg`。

1. 从应用菜单完全退出旧 LocalFlow，关闭窗口不等于退出。
2. 双击 DMG，将 LocalFlow 拖到右侧 **Applications / 应用程序**。
3. 从应用程序目录启动 LocalFlow，随后推出安装盘。不要长期从挂载盘或源码构建目录运行。

更新 App 不替换用户数据；默认仍使用 `~/Library/Application Support/LocalFlow`。DMG 不带个人项目数据库、附件、备份、原始迁移快照或客户端凭据。CLI/MCP/Skill 当前仍通过源码构建入口运行，安装 DMG 不会自动安装 Node、注册 Skill 或改写 Agent 配置；已有接入继续使用相同数据目录。

## 形式与签名边界

DMG 提供统一安装盘、应用图标和 Applications 拖放入口，方便安装和分发。内部仍是同一份 `.app`，项目功能和数据位置不因安装盘格式改变。

App 保留完整本地 ad-hoc 签名，afterPack 会验证 deep/strict，DMG 打包没有自动选用个人开发证书，也不修改 Gatekeeper 或通知授权。尚未使用 Developer ID 签名并经 Apple 公证；不能仅凭本机可运行就宣称从互联网分发到其他 Mac 时无需系统检查。当前未验证带下载隔离标记的其他机器首次打开体验，也未为此关闭或绕过安全设置。

目前生成本地 DMG，不自动上传 GitHub Releases，不启用自动更新；源码和文档继续托管到私有 GitHub 仓库。将来面向其他用户分发，需要单独完成适用的签名、公证和下载首次安装验证。

## 可重复构建与验证

```sh
npm ci
npm run package:dmg
npm run verify:dmg
```

`package:dmg` 执行 TypeScript 与生产构建，再通过 electron-builder 生成 arm64 DMG；`npm run package` 仍只生成目录版。版本号来自 package.json，安装盘文件名带版本和架构；不生成自动更新元数据。首次构建可能下载依赖和打包工具，产物运行不需要这些下载。

`verify:dmg` 默认检查当前版本安装盘，也可指定路径：

```sh
npm run verify:dmg -- /绝对路径/LocalFlow-0.5.4-arm64.dmg
```

验证顺序：DMG 内部校验 → 只读挂载到独立临时目录 → 核对 App / Applications 链接、bundle ID、版本和 arm64 → 完整签名验证 → 复制 App 到隔离安装目录 → 验证复制后签名 → 卸载磁盘映像 → 启动安装副本，执行已有记忆界面和持久化流程。所有业务写入独立临时数据目录，不写正式工作区。

验证输出：

- `docs/verification/dmg-report.json`：版本、体积、SHA-256、架构、签名、安装与运行流程证据。
- `release/LocalFlow-0.5.4-arm64.dmg.sha256`：可供传输后核对的哈希。

磁盘映像与校验文件不进源码 Git。签名、安装副本测试与用户验收分别记录；本轮不将打包成功等同于跨机器分发已验证。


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
