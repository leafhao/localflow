# LocalFlow

个人离线项目管理桌面 App。项目、任务、里程碑、依赖、验收与续接记录集中保存在本机，并提供 CLI / MCP 供 AI 助手访问。当前为 **0.1 本机试用版**，继续使用 Linear 管理正式项目，不做双向同步。

## 打开 App

构建产物：`release/mac-arm64/LocalFlow.app`。在 Finder 双击即可使用；也可以把它复制到“应用程序”。打包版自带运行时，无需 Node、Docker 或账户。

初次打开是空工作区，不预填示例任务。先创建项目，选定编号前缀，例如 `APP`；再创建任务。通过列表或看板查看进度，拖动卡片改变状态。任务详情可以编辑父任务、阻塞项、标签、截止日期、里程碑、验收清单与续接记录。“待验收”表示等待确认；切换“已完成”会检查验收项、子任务和依赖。

状态：待规划 → 待办 → 进行中 → 待验收 → 已完成；另有已取消。可跳转状态，但完成必须通过业务检查。取消的子任务或依赖视为已关闭，不等于成功交付。归档只隐藏任务，保留关系与历史，可切换“归档”筛选后取消归档。

## 资料与维护

下图来自自动化测试的临时工作区，实际首次打开为空工作区。

![看板预览](docs/images/board.png)

- [技术调研与选型](docs/01-research.md)
- [需求与实施计划](docs/02-plan.md)
- [架构、数据与接口设计](docs/03-architecture.md)
- [当前进度与验证记录](docs/04-progress.md)
- [使用、备份与 AI 接入](docs/05-operations.md)

## 开发

需要 Node >=22.16（已在当前系统 Node 25.6.1 验证）；首版以 Apple Silicon macOS 为交付平台。

```sh
npm ci
npm run build
npm test
npm start
node scripts/desktop-smoke.mjs
npm run package
```

`npm test` 的 MCP 测试依赖已构建的 `dist/desktop/mcp.cjs`，修改代码后请先 build。运行桌面测试会打开临时测试窗口并在结束后关闭，测试数据库位于系统临时目录，不使用正式数据。截图与报告保存在 `output/playwright/`。

代码和文档在当前 Git 仓库管理；数据库、打包产物、依赖与测试截图不进入 Git。
