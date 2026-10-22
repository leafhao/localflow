# LocalFlow

个人离线项目管理桌面 App，当前版本 **0.5.0**。项目、任务、迭代、文档附件、工时和执行记录保存在本机，桌面 / CLI / MCP 使用同一个业务核心。无需在线账户，不修改 Linear。

## 打开新版

`release/mac-arm64/LocalFlow.app`，适用于本机 Apple Silicon macOS。先退出旧版本，再打开新版；其他位置的旧副本需要手动替换。首次工作区为空，已有 v1 数据升级前会自动保存 SQLite 快照。

0.5.0 新增 **Agent 与记忆**：项目/里程碑/任务节点记忆、根到叶继承、确认与失效、版本历史、每聊天独立绑定、阶段检查点和原子任务交接。App 完全退出后 CLI/MCP 仍能读写；`$localflow` 执行时负责恢复绑定与阶段保存，意外中断仅能恢复最后提交的检查点。见 [记忆框架与使用](docs/13-agent-memory.md)。

0.4.0 新增左侧 **工作上下文**：公共资料的来源、确认状态、复核日期和历史版本；项目固定引用与专属例外；Agent 按“公共 → 项目 → 任务”读取启动包，超长内容明确提示补读。新项目默认继承启用的已确认资料；已固定的项目版本不会随公共资料更新而自动改变。MCP 与 `$localflow` Skill 共用读取接口。见 [工作上下文方案与使用](docs/12-work-context.md)。

0.3.0 优化了日常操作：右上角切换浅色 / 深色 / 跟随系统；快捷筛选未完成、进行中、待验收与到期任务；条件标签逐项移除或一键清空；列表直接修改状态与优先级；任务树折叠、常用视图侧栏直达；项目、布局、排序、分组与主题自动记忆。详见 [操作与主题优化](docs/10-usability.md)。

此前能力：

- 项目生命周期、负责人、健康度、日期与归档；里程碑编辑删除；任务复制、跨项目移动、回收站、恢复和撤销。
- 自定义工作流、估算、负责人、相关 / 重复 / 跨项目阻塞关系；批量操作、筛选排序分组、保存视图、任务树、模板、命令面板和草稿恢复。
- 迭代与未完成任务结转、项目组合、项目时间线、进展更新；Markdown 文档和本地图片 / 文件附件。
- 实际工时与任务计时、真实数据统计、通知收件箱、到期提醒、本地规则。
- 包含附件的完整备份、界面恢复、任务链接、对话绑定与 AI 续接指令；已配置 Codex 本地 MCP。

![项目时间线](docs/images/v2-planning.png)

## 文档

- [技术调研](docs/01-research.md)
- [初版计划与范围演进](docs/02-plan.md)
- [架构与数据一致性](docs/03-architecture.md)
- [当前实现与验证证据](docs/04-progress.md)
- [使用、备份和 Codex 接入](docs/05-operations.md)
- [0.2 离线范围与验收](docs/06-offline-expansion.md)
- [macOS 通知修复与原生验证](docs/07-notification-fix.md)

系统通知需要 macOS 授权；完全退出 App 后不执行提醒。外部 AI 服务是否联网由客户端决定。本地人员目录不提供多人身份权限；没有多端同步或 Git/PR 联动。时间线是日期计划视图，统计基于本机活动，不宣称完整复制 Linear。

## 开发与验证

Node >=22.16，已在 Node 25.6.1 和 Electron 45 的 Node 24.22 / SQLite 3.53.4 验证。

```sh
npm ci
npm run build
npm test
npm start
npm run test:desktop
npm run test:offline
node scripts/project-delete-smoke.mjs
npm run package
```

MCP 测试依赖已构建的 dist。桌面测试使用自动清理的临时目录；`LOCALFLOW_APP_EXECUTABLE` 可指定打包版可执行文件，所有测试不得使用正式工作区。截图与报告位于 output/playwright，交付证据保存在 docs/verification。macOS 打包会完整执行本地 ad-hoc 应用包签名与校验，不自动选择本机开发证书；通知的原生验证见验证记录。
