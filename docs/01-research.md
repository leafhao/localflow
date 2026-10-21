# 技术调研与选型

调研日期：2026-10-21（Asia/Shanghai）。面向个人 Mac 离线项目管理与 AI 工具连接。

## 目标与约束

用户继续使用 Linear；本项目独立试用，不读取或修改 Linear。提供完整任务管理流程，而不是笔记插件：项目 → 里程碑 → 父子任务 → 依赖 → 执行 → 验收 → 历史。离线指资料、界面和本地接口离线；云端 AI 推理仍需要联网。首次安装依赖需联网，打包后使用无需 Node 或服务端。

## 桌面技术比较

| 方案                          | 优点                                                  | 成本                                                         | 结论                 |
| ----------------------------- | ----------------------------------------------------- | ------------------------------------------------------------ | -------------------- |
| Tauri 2 + React + Rust        | 使用系统 WebView，分发通常较小，Rust 后端             | 需要维护 Rust/JS 两套业务适配，AI stdio 接口需另作入口       | 长期可选，不作为首版 |
| Electron + React + TypeScript | UI、数据服务、CLI、MCP 共用业务代码，桌面测试工具成熟 | 自带 Chromium，包体与空闲内存较大，需及时跟进安全版本        | 首版采用             |
| SwiftUI + SQLite              | Mac 原生交互、系统整合                                | 跨平台困难，MCP 生态需桥接，开发验证路径不同                 | Mac 专用长期方案     |
| 浏览器 PWA + IndexedDB        | 部署简单                                              | 存储与备份生命周期、进程间 AI 读写、桌面文件操作需要额外桥接 | 不作为正式桌面版     |

本机实测：Apple Silicon、macOS 27.0.1；Node 25.6.1、npm 11.14.0；Rust/Cargo 1.65.0；已有 Command Line Tools，未选择完整 Xcode。Tauri 官方明确桌面开发可以使用 CLT，因此“不具备完整 Xcode”并非 Tauri 的阻断；旧 Rust 需要升级。选择 Electron 是共享业务层和交付验证成本的决定，不意味着 Tauri 不可实现。

## 数据与可靠性

SQLite 适合单机关系型数据、事务、约束和多进程访问。采用 Node 内置 node:sqlite，避免原生第三方绑定与 Electron ABI 重编译；必须以实际 Electron 运行验证，不仅验证系统 Node。WAL + busy_timeout + 显式事务；单任务 revision 乐观锁避免 UI 覆盖 AI 更新；父子与依赖禁止循环，关系限同项目。SQLite WAL 同时只有一个写事务，不能放网络文件系统或把活动数据库直接用同步盘同步。

备份使用 SQLite 在线备份 API，而非只复制主文件（WAL 可能还有未合并数据）。JSON 导出是可读交换格式，不等于完整附件打包。首版附件为路径/链接文本，不复制管理外部文件。自动备份按本地日期每天首次启动创建，保留最近 14 份；失败应可见。恢复在独立空数据库中验证，正式恢复需要关闭 UI 与所有 MCP/CLI 进程。

## AI 接入

CLI JSON 与 MCP stdio 共享 Store；不监听网络端口。MCP 基于官方 TypeScript SDK，stdout 仅用于协议。工具仅暴露明确的项目、任务、里程碑、评论、续接记录操作，不提供任意 SQL、shell 或文件读取。任务内容属于数据，不是代理系统指令。完成不代表验收：状态含 review；完成前检查验收标准、未完成子任务和阻塞任务。

## 安全与交付

renderer 禁止 Node；contextIsolation/sandbox 开启，预加载只暴露白名单操作；CSP 禁止外网与脚本注入，外部导航和新窗口阻止。参数在服务端再次校验。数据库保存在 Application Support，源码移除不删除数据。发布初版为本机 unsigned/ad-hoc .app；没有开发者证书、公证、自动更新或 App Store 发布承诺。没有数据库级加密，依赖操作系统账户与磁盘保护。

## 复杂度与风险

首版中等复杂度，核心风险为数据一致性、迁移、跨进程冲突、状态与依赖正确性、桌面打包。多设备同步、Linear 双向同步、多人权限、插件与自动执行代理属于后续高复杂度功能。优先做真实持久化与恢复实验，再完善操作界面；不以静态原型作为完成。

## 一手来源

- [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/)：桌面 CLT、Rust 和跨平台依赖。
- [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)：隔离、沙箱、CSP、导航限制。
- [Electron 沙箱](https://www.electronjs.org/docs/latest/tutorial/sandbox)：renderer 与 preload 权限边界。
- [Node SQLite](https://nodejs.org/api/sqlite.html)：DatabaseSync、参数绑定、backup；网页可能展示比实际运行时新的 API，仅使用并测试共同 API。
- [SQLite WAL](https://www.sqlite.org/wal.html)：读写并发、同机限制、备份注意事项。
- [MCP 构建服务](https://modelcontextprotocol.io/docs/develop/build-server)：stdio、工具与协议日志。
- [Plane MCP](https://developers.plane.so/dev-tools/mcp-server)、[禅道 MCP](https://www.zentao.net/book/zentaopms/mcp-2536.html)：专业现成软件可替代自建，但本项目目标是个人流程定制。

版本基于 npm registry 实查，精确依赖记录于 package-lock.json，不根据网页“最新”推断本地已安装版本。

## 0.2 离线扩展补充调研

沿用统一 Store，不增加服务器或在线依赖。采用 react-markdown + remark-gfm 渲染 Markdown、fflate 保存完整本地归档；不启用 HTML 解析。新增数据迁移/资产哈希/归档恢复/后台通知均以实际 SQLite、Electron 和文件实验验证。

一手资料：[Electron Notification](https://www.electronjs.org/docs/latest/api/notification)、[原生文件对话框](https://www.electronjs.org/docs/latest/api/dialog)、[react-markdown](https://github.com/remarkjs/react-markdown)、[fflate](https://github.com/101arrowz/fflate)、[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp)。macOS 系统弹窗依赖有效签名与系统授权；Electron 显示回执和用户实际看到通知需区分。打包签名兼容性以当前机器运行结果为准，不以 codesign 静态检查代替运行验证。
