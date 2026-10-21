# 0.2.1：macOS 系统通知修复

日期：2026-10-21。目标：修复本机 LocalFlow 的系统通知，保持离线使用。

## 根因与实验证据

0.2.0 的 mac.identity=null 跳过了应用包签名，只留下 Electron 可执行文件的原始链接器签名。`codesign -dv` 的关键信息是：

```text
Identifier=Electron
flags=0x20002(adhoc,linker-signed)
Info.plist=not bound
Sealed Resources=none
```

它能运行，但应用身份、Info.plist 和资源没有作为 LocalFlow 应用包完整绑定。实际通知返回 UNErrorDomain 1（NotificationsNotAllowed），而 isSupported 仍为 true。此前尝试本机开发证书被 AMFI 拒绝，不能据此推断所有本地签名都不可用。

在同一份 0.2.0 构建副本上，仅补做完整本地 ad-hoc 应用包签名、验证包完整性后，通知立即返回 show 回执，没有更改系统权限或安全设置。随后在完整 0.2.1 打包版再次验证，签名信息变为：

```text
Identifier=com.localflow.desktop
flags=0x2(adhoc)
Info.plist entries=33
Sealed Resources version=2
```

因此，这次故障的可复现修复点是“完整签署最终应用包”，不是只保留 Mach-O 链接器签名。没有必要为了本机使用而继续使用被拒绝的开发证书。

## 修改

- 新增 scripts/after-pack.cjs，作为 electron-builder afterPack 钩子，在 macOS 最终应用包完成后执行完整本地签名及 deep/strict 验证。签名失败则打包失败。
- 不自动选择钥匙串证书；不改 Gatekeeper、AMFI、通知授权、专注模式或登录启动设置。
- 主进程保留近期 Notification 对象，关闭/失败时释放，避免对象 GC 提前撤下通知。系统提醒使用可追踪 ID。
- 通知测试返回 delivered/failed/unknown，文案把送达与横幅可见性区分；新增“打开系统通知设置”入口供用户检查权限。
- 版本更新为 0.2.1。没有数据库结构或业务数据迁移。

## 验证

scripts/native-smoke.mjs 不再以 isSupported 或调用成功为通过标准，而是断言：

1. 最终应用包签名通过，标识是 LocalFlow，Info.plist 已绑定，非 linker-only。
2. 测试通知收到真实 delivered 回执，并在 Notification.getHistory 中查到唯一 ID。
3. 启动时的真实逾期任务通知同时进入本地收件箱和 macOS 通知中心历史。
4. 强制主进程 GC 后，通知仍在通知中心。
5. 启动后新建另一条逾期任务，不调用手动 tick，等待真实 60 秒后台检查；新通知送达，原任务当天没有重复提醒。
6. 清理仅本次临时工作区生成的通知 ID，不清空其他通知，不使用正式项目数据。

原生结果在 verification/native-packaged-report.json，整体构建和测试摘要在 verification/summary.json。通知送达及系统通知中心记录是已验证结果；屏幕横幅是否出现仍遵循用户的通知样式、前台应用与专注模式，未把 API 回执冒充人的目视确认。

## 使用与边界

退出旧版后打开 release/mac-arm64/LocalFlow.app，确认版本 0.2.1。在“设置与工作流 → 桌面与通知”点击测试；其他机器若未允许通知，可通过旁边的系统设置入口允许 LocalFlow。程序完全退出后不执行定时提醒。

完整本地 ad-hoc 签名适用于当前本机试用，不等于 Apple 开发者身份认证或公证，也不构成跨机器公开发布方案。源码方式 npm start 仍运行 Electron 开发外壳，不用于系统通知验收。新构建必须走 npm run package，不能修改已签名应用包内文件。

一手资料：[Electron Notification](https://github.com/electron/electron/blob/main/docs/api/notification.md)（签名要求、getHistory、对象生命周期）、[electron-builder 构建钩子](https://www.electron.build/docs/configuration/)（afterPack 在应用内容完成后、证书签名前）、[Apple UNError](https://developer.apple.com/documentation/usernotifications/unerror)。实际是否可用以本机签名和原生发送实验为准。
