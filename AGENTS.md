# LocalFlow

项目语言为中文；源代码使用 TypeScript。先读 docs/01-research.md、02-plan.md 与 04-progress.md。
产品边界：单人、本地优先；不接入或修改 Linear，不默认启用云端、遥测或自动更新。
桌面 IPC、CLI、MCP 必须调用同一个 Store；禁止绕过校验直接修改数据库。
修改业务逻辑后运行 npm test 和 npm run build。检查真实 SQLite 与打包 Electron 的兼容性。
每次交付更新进度文档，区分已实现、已验证、未验证；不得将任务完成等同于业务验收。
测试使用临时目录和 LOCALFLOW_DATA_DIR；不得污染用户数据库。数据库不得放在网络盘或实时同步盘。
每次推送 main 后检查 Publish macOS DMG 工作流和对应 GitHub Release，确认通用 DMG 与 SHA-256 文件已发布。二进制产物不提交到 Git。
