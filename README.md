# LocalFlow

个人离线项目管理桌面应用，面向日常项目推进与 Agent 接续工作。当前版本 **0.7.3**，支持 macOS 13 及以上版本的 Apple 芯片和 Intel Mac。

项目、任务、文档和记忆保存在本机。桌面界面、CLI 与 MCP 共用同一个业务核心，App 完全退出后 Agent 仍可读写进度。无需在线账户，不默认启用云端、遥测或联网更新；外部 AI 模型是否联网由客户端决定。

![记忆管理与继承预览](docs/images/v5-memory.png)

当前提供可选 WebDAV / S3 兼容存储完整备份：手动或定时上传、下载内容校验、失败记录；默认关闭，配置后才联网。[使用和边界](docs/16-remote-backup.md)。

## 主要功能

- **项目与任务**：项目生命周期、里程碑、父子任务、跨项目依赖、验收清单、自定义工作流、标签、负责人、估算与工时。
- **查看与操作**：看板、列表、任务树、组合筛选、搜索、排序分组、批量操作、常用视图、模板、快捷键与明暗主题。
- **内容与计划**：项目文档、Markdown、本地附件、迭代、项目时间线、组合与进展记录。
- **记忆与 Agent**：公共资料固定版本、项目/里程碑/任务节点记忆、根到叶继承、每聊天独立绑定、阶段检查点、原子交接与冲突保护。
- **数据与恢复**：SQLite、完整附件归档、WebDAV / S3 兼容存储手动与定时备份、备份恢复、回收站、删除前快照与最近 30 次工作区撤销。
- **本机接入**：JSON CLI、34 个 stdio MCP 工具、可安装的 `$localflow` Skill 和任务链接。

产品边界是单人本地使用；没有多人权限、跨设备同步、移动端、Git/PR 联动或 Linear 双向同步。源码托管到 GitHub 不会同步应用里的项目数据。通知需 App 进程运行；记忆自动保存依赖 Agent 实际调用工作流，突然中断只能恢复最后成功提交的检查点。

## DMG 安装包

[下载最新通用安装包](https://github.com/leafhao/localflow/releases/latest) · [查看历史版本](https://github.com/leafhao/localflow/releases)

在 Assets 中选择 `LocalFlow-…-universal.dmg`，两种芯片共用一个安装包。完全退出旧版后，打开 DMG，将 LocalFlow 拖到 Applications，再从应用程序目录启动。桌面版无需 Node.js，更新时保留本机数据。每次推送到 `main` 后，GitHub Actions 自动构建，验证通过后发布安装包和 SHA-256 校验文件。

0.7.3 在每个项目内提供“任务 / 文档”切换及文档数量，文档阅读、新建和编辑保持项目上下文；侧栏“项目文档”用于跨项目查找。

0.7.2 修复项目归档范围与跨项目筛选：已归档项目默认从任务总览、分组和里程碑中隐藏；“只看归档任务”是独立筛选，切换项目会清除旧筛选。

0.7.1 修复后台备份突然触发钥匙串授权：凭据待解锁时只在 App 内提示，主动解锁后本次运行复用；完全退出再启动需要重新主动解锁一次。项目文档增加按项目分组、筛选与独立阅读。

0.7.0 增加工作资料库的分类、标签、类型与收藏，以及带原文件名的附件预览、打开、另存为和拖放。设计和使用细节见[资料库与附件方案](docs/18-knowledge-and-attachments.md)。

安装盘便于分发和安装。当前 App 仍使用本地 ad-hoc 签名，尚未经过 Apple 公证；从互联网下载到其他 Mac 的系统放行体验尚未验证。首次打开时 macOS 可能会阻止运行。构建与验证方法见 [DMG 交付说明](docs/14-dmg-distribution.md)。

## 从源码构建

需要 macOS、Node.js **>=22.16** 与 npm；Skill 备用入口另需 Python 3（仅标准库）。首次安装依赖需要联网。当前已验证的打包运行时为 Electron 45 / Node 24.22 / SQLite 3.53.4。

```sh
mkdir -p ~/workspace
cd ~/workspace
git clone https://github.com/leafhao/localflow.git
cd localflow
npm ci
npm run build
npm test
npm run package:dmg
npm run verify:dmg
```

开发模式用 `npm start`。构建后的 `release/` 不纳入 Git；打包会完整执行本地 ad-hoc 签名校验，目前没有 Apple 公证。更换 App 前先退出旧进程，已有工作区数据仍保留在应用数据目录。

## 使用与 Agent 接入

1. 打开 App，新建项目、里程碑和任务；已有工作区继续使用原数据。
2. 在 **工作上下文** 维护公共依据与项目固定引用，在 **Agent 与记忆** 管理节点知识、继承预览、会话和检查点。
3. 按 [快速使用](docs/00-quick-start.md) 安装 Skill 或配置本地 MCP，再说“用 LocalFlow 继续指定任务”。只读查询不写业务记录。

默认数据目录：`~/Library/Application Support/LocalFlow`。数据库、附件、备份、界面草稿和真实迁移快照不属于源码仓库；`LOCALFLOW_DATA_DIR` 可选择独立工作区，桌面与 Agent 必须指向同一个目录。

## 文档导航

| 需要了解 | 文档 |
|---|---|
| 安装、首次使用、Skill、CLI 与故障定位 | [快速使用](docs/00-quick-start.md) |
| 筛选、任务、里程碑、主题、提醒、备份恢复 | [完整使用手册](docs/05-operations.md) |
| 记忆层级、继承规则、会话协议与保存边界 | [Agent 记忆框架](docs/13-agent-memory.md) |
| 公共资料、固定版本与项目例外 | [公共上下文设计](docs/12-work-context.md) |
| 技术选型与初期实施计划 | [技术调研](docs/01-research.md) · [方案规划](docs/02-plan.md) |
| 业务分层、SQLite、一致性与接口 | [架构设计](docs/03-architecture.md) |
| 当前结果与历史验证证据 | [进度记录](docs/04-progress.md) · [版本记录](CHANGELOG.md) |
| WebDAV / S3 兼容存储配置、定时备份与恢复 | [远程备份](docs/16-remote-backup.md) |
| DMG 安装、签名边界与打包验证 | [DMG 交付说明](docs/14-dmg-distribution.md) |
| 所有专题与迁移归档 | [文档索引](docs/README.md) |
| 开发、测试与提交约定 | [开发说明](CONTRIBUTING.md) |

## 仓库结构

```text
src/core/          数据模型、统一 Store、公共上下文与记忆
src/desktop/       Electron 主进程、受限 preload、CLI、MCP
src/ui/            React 界面与主题
skills/localflow/  Agent Skill、CLI 备用入口与接口速查
scripts/          构建、签名、图标与桌面验证
tests/           SQLite 业务规则与真实 MCP 测试
docs/            设计、使用、历史记录、截图和验证报告
assets/          应用图标源文件
```

验证基线：核心/真实 MCP/远程备份 **65 项**、已安装 Skill **9 项**、新增记忆界面 **15 项**通过；其他桌面回归与验证范围见文档。所有自动化测试使用临时工作区；测试通过与实际业务验收分别记录。
