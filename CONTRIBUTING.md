# 开发说明

## 项目约定

以 [AGENTS.md](AGENTS.md) 为仓库工作约定，界面和文档使用中文，源代码使用 TypeScript。先了解 [技术调研](docs/01-research.md)、[实施计划](docs/02-plan.md)、[架构](docs/03-architecture.md) 与 [当前进度](docs/04-progress.md)。

桌面 IPC、CLI、MCP 均调用统一 Store；不绕过校验直接修改数据库。保持单人本地优先，不默认接入云端、遥测或联网更新。修改源码不会授权同步或修改 Linear。

## 安装与构建

```sh
npm ci
npm run build
npm test
npm start
```

Node >=22.16。`build` 先做 TypeScript 检查，再构建桌面入口与 renderer；真实 MCP 测试依赖构建后的 dist。首次依赖安装需要联网，运行本地接口不需要网络服务。

## 验证入口

| 验证 | 命令 |
|---|---|
| SQLite 业务、上下文、记忆、真实 MCP | `npm test` |
| 基础桌面 | `npm run test:desktop` |
| 离线功能扩展 | `npm run test:offline` |
| 公共上下文 | `npm run test:context` |
| 节点记忆与会话 | `npm run test:memory` |
| 主题与操作便捷性 | `node scripts/usability-smoke.mjs` |
| 里程碑导航 | `node scripts/milestone-navigation-smoke.mjs` |
| 项目删除 | `node scripts/project-delete-smoke.mjs` |
| 资料卡片与选择菜单 | `node scripts/ui-polish-smoke.mjs` |
| 任务描述与 Esc 草稿 | `node scripts/description-preview-smoke.mjs` |
| 弹窗、焦点与跨任务草稿 | `node scripts/unified-dialog-smoke.mjs` |
| 工作资料库和附件 | `node scripts/knowledge-attachments-smoke.mjs` |
| 任务底部布局、缩放与保存 | `node scripts/task-layout-smoke.mjs` |
| 已安装 Skill CLI | `python3 scripts/skill-smoke.py` |

Skill 验证需要先按 [快速使用](docs/00-quick-start.md) 安装仓库自带 Skill。桌面流程会操作真实 Electron 窗口，需可用 macOS 桌面会话，按顺序执行，避免焦点/剪贴板相互干扰。

打包后可指定实际可执行文件，验证 Electron 内置 Node/SQLite 与本地签名版本：

```sh
npm run package
LOCALFLOW_APP_EXECUTABLE="$PWD/release/mac-arm64/LocalFlow.app/Contents/MacOS/LocalFlow" npm run test:memory
```

系统通知专项 `node scripts/native-smoke.mjs` 会实际发出系统提醒并等待真实定时检查，只在签名/通知相关改动需要时运行。脚本源码说明其验证范围。

## 数据保护与交付

- 测试只使用临时 LOCALFLOW_DATA_DIR，不能向正式工作区写入测试任务或记忆。
- 数据库、真实附件、`.localflow` 归档、迁移快照、本地环境变量和签名私钥不提交。`assets/` 中受版本控制的是应用图标。
- 不要将活动 SQLite 数据库放网络盘或实时同步盘；完整备份包含附件字节。
- 业务改动运行 build/test，并按实际影响选择界面验证；文档整理检查链接、命令、版本和差异即可。
- 每次交付更新进度文档，分别记录已实现、已验证、未验证和用户验收。保持历史失败证据和限制说明。
- 不更改系统安全设置、不自动使用个人开发证书。打包保留完整本地 ad-hoc 签名与 deep/strict 验证。

当前仓库为个人私有项目，尚未声明开源许可证。


## DMG 交付

`npm run package` 保留目录版，`npm run package:dmg` 生成 Apple Silicon DMG。随后运行 `npm run verify:dmg`，会校验磁盘映像、只读挂载、验证其中 App 签名、复制到临时安装目录、卸载安装盘，再对副本执行已有 15 项记忆界面流程。验证只向临时工作区写入数据，生成 `docs/verification/dmg-report.json` 和 DMG 旁的 `.sha256` 文件。桌面测试仍需顺序运行。

`.dmg` 与构建目录均不提交到源码 Git；需要通过 GitHub Releases 分发时，另行明确上传产物。当前签名和公证边界见 [DMG 交付说明](docs/14-dmg-distribution.md)。


## 品牌资产

选定母版、生成提示词及设计说明位于 [assets/brand](assets/brand/README.md)。`npm run icons` 使用系统 sips 采样出 16–1024px，再通过 iconutil 生成 ICNS；两种打包命令均自动重建图标。App 内图标由 Vite 引用同一派生 PNG，不依赖外部图片请求。视觉修改需检查小尺寸与明暗背景、窄窗口品牌区，并重建/验证最终 DMG。
