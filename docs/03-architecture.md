# 架构与接口设计

## 分层

```mermaid
flowchart LR
  UI[React 桌面界面] --> Bridge[受限 preload 桥]
  Bridge --> IPC[Electron IPC 白名单]
  IPC --> Store[统一业务 Store]
  CLI[JSON CLI] --> Store
  MCP[MCP stdio / 官方 SDK] --> Store
  Store --> DB[(SQLite 本地数据库)]
  Store --> Backup[SQLite 在线备份]
```

不启用 HTTP 服务；UI 与 AI 使用相同数据校验、事务和状态规则。UI 每三秒读取一次持久化快照，编辑中的草稿独立保留，不自动以远端值覆盖。保存使用原 revision，若冲突则保留草稿并提示重新加载。重新加载按钮明确放弃当前编辑。

## 数据模型

| 实体         | 核心字段                                                                        | 规则                                     |
| ------------ | ------------------------------------------------------------------------------- | ---------------------------------------- |
| projects     | id / name / prefix / description / color / next_number                          | 前缀唯一且固定，编号计数事务分配         |
| milestones   | id / project_id / name / due_date                                               | 属于一个项目，按关联任务计算进度         |
| issues       | id / key / project_id / status / priority / parent_id / milestone_id / revision | 编号唯一，禁止跨项目关系，归档不物理删除 |
| dependencies | issue_id / blocked_by                                                           | 有向阻塞关系，禁止自引用与循环           |
| comments     | issue_id / body / author / created_at                                           | 追加记录，不覆盖原评论                   |
| events       | issue_id / action / actor / detail / created_at                                 | 业务事务中同时写入，记录修改字段和来源   |

任务的 labels、checks、handoff 使用 JSON 字符串；关系使用外键。handoff 为 current / decisions / questions / next 四个字段。actor 表示 UI、CLI、MCP 来源，属于本机溯源信息，不是认证身份。

## 一致性

- 所有变更使用 BEGIN IMMEDIATE；提交失败回滚整次操作，编号不因失败而消耗。
- 同机 SQLite WAL + 5 秒 busy_timeout；数据库与日志文件禁止网络盘部署。
- update_issue 必须携带 id（也可任务 key）、revision 和 patch；只有任务支持乐观锁，项目设置目前按最后提交保存。
- 不允许父子循环、依赖循环，另检查“父任务等子任务，子任务又等父任务”的组合完成死锁。
- 全局校验已完成任务：验收标准全通过、依赖已关闭、直接子任务已关闭。不能直接重开已被完成任务依赖的任务；先重开下游／父任务，再修改其前置条件。
- 已取消视为关闭；业务上若仍需要成果，不应把前置任务取消后当作已交付。
- JSON 导入仅接受空数据库，版本号必须为 1；全部校验及插入在单事务内完成，保留已有 ID 与编号。
- schema 通过 user_version 管理，当前仅初始 v1；高于支持版本则拒绝打开。未来结构升级必须加显式迁移与迁移前备份。

## 接口契约

Store.call 支持 state、create_project、update_project、delete_project、create_milestone、create_issue、update_issue、add_comment。
任务字段和默认值见 src/core/model.ts，所有入口使用相同 Zod 校验；数据库约束错误不会被当作成功。

```json
{
  "id": "APP-1",
  "revision": 3,
  "patch": {
    "status": "review",
    "handoff": {
      "current": "实现与测试完成",
      "decisions": "首版单机运行",
      "questions": "等待用户验收",
      "next": "查看实际成果路径"
    }
  }
}
```

完整读取会返回当前工作区所有实体；首版未做分页、全文索引或高容量性能承诺。MCP 的 state 对大型工作区可能占用较多上下文，后续应加入分页查询与按任务读取。

## 安全边界

renderer 不持有数据库能力；contextIsolation + sandbox + nodeIntegration=false。IPC 同时检查窗口和精确页面 URL；preload 不暴露通用 ipcRenderer。CSP 禁止外部连接、object、内联脚本；只加载打包本地资源；窗口导航和新窗口全部阻止。文本通过 React 转义显示，不执行任务中的 HTML 或脚本。

首版提供 SQLite/JSON 的文件备份，不加密；需要系统账户与文件权限保护。任务中的成果路径仅作文字，不自动打开或执行。MCP 客户端仍需遵循自身工具授权规则；本项目不改写任何 AI 客户端设置。

## 项目删除（0.1.1）

state 额外返回 projectDeleteTokens，导出 JSON 不包含此运行时字段。delete_project 要求 id、精确匹配的 confirm_name 和 token；token 是该项目及其任务、里程碑、评论和任务活动的内容指纹，只用于并发确认，不是身份认证。界面在打开确认时固定影响数量与 token，不随轮询静默更新。

删除使用同一 BEGIN IMMEDIATE 写事务：验证名称和内容指纹 → 将完整工作区快照写入唯一 JSON 文件并 flush → 删除项目任务的依赖、评论、活动、父子引用、任务、里程碑、项目 → 记录工作区级删除审计 → 提交。快照保存失败则回滚，其他写入者不能在指纹检查与删除之间插入内容。事务后续失败时可能留下无害的恢复快照，但数据库不被部分删除。工作区级历史审计保留。

MCP 的删除工具标记 destructiveHint=true，并要求明确用户授权；CLI 同样须携带精确名称与当前 token。
