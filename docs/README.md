# 文档索引

当前实现版本 **0.7.0**。先读快速使用和当前设计；历史专题保留实施背景，涉及旧版本号或本机验证时，以当前使用文档和最新进度为准。

## 当前使用与设计

当前品牌图标、母版、提示词和重建方法见 [图标设计说明](../assets/brand/README.md)。

| 文档 | 内容 |
|---|---|
| [DMG 交付说明](14-dmg-distribution.md) | 安装、签名/公证边界、构建和独立安装副本验证 |
| [资料库与附件](18-knowledge-and-attachments.md) | 分类、标签、代码、固定引用、原名附件预览/打开/导出与边界 |
| [远程备份](16-remote-backup.md) | WebDAV / S3 兼容存储、密码存储、校验、定时和恢复边界 |
| [快速使用](00-quick-start.md) | 构建、日常组织、Skill/CLI/MCP 接入与常见问题 |
| [完整使用手册](05-operations.md) | 项目任务、筛选、里程碑、工时、通知、数据恢复与接入 |
| [架构设计](03-architecture.md) | 桌面/CLI/MCP 分层、数据结构、统一 Store 和一致性 |
| [Agent 记忆框架](13-agent-memory.md) | 节点知识、会话绑定、检查点、继承、冲突、预算及验证 |
| [公共上下文设计](12-work-context.md) | 公共依据、固定版本、项目例外与启动包 |
| [操作与主题](10-usability.md) | 常用筛选、视图、任务树和外观 |
| [当前进度与验证](04-progress.md) | 各版本实现、验证结果、限制和用户验收边界 |
| [版本记录](../CHANGELOG.md) | 按版本整理的功能演进 |
| [开发说明](../CONTRIBUTING.md) | 代码结构、测试与本地数据边界 |

## 调研与实施归档

- [01 技术调研与选型](01-research.md)：最初目标、候选方案和本地优先约束。
- [02 方案规划](02-plan.md)：首版范围与实施阶段。
- [06 离线范围扩展](06-offline-expansion.md)：0.2 功能和验证基线。
- [07 macOS 通知修复](07-notification-fix.md)：签名根因、修复与原生验证。
- [09 Skill 初次封装](09-localflow-skill.md)：初次安装和验证记录；当前记忆协议见 13。

## 本机迁移记录

[08 单项目展示副本](08-linear-preview.md) 与 [11 两项目重新迁入](11-linear-two-projects.md) 是已授权操作的历史说明，用于区分快照复制和持续同步。它们含本机项目名称和验证范围，因此仓库默认私有。业务任务全文、数据库、原始迁移快照和附件保存在应用数据目录，不进入源码 Git。

## 验证证据

- `verification/`：按专题保存的测试报告；历史失败报告用于保留修复过程，不代表当前状态。
- [0.5 记忆验证摘要](verification/memory-summary.json)、[打包界面报告](verification/memory-packaged-report.json)、[正式工作区内容核对](verification/memory-official-workspace.json)。
- `images/`：文档使用的界面截图；自动测试生成的其他中间文件留在被忽略的 `output/`。

报告说明当次运行的环境和范围；不能将测试通过解释为已完成业务验收，也不能用历史配置断言当前聊天已接通 MCP。
