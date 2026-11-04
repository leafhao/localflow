# 架构、数据与接口（0.7.0）

## 分层

```mermaid
flowchart LR
  UI[React 桌面] --> Bridge[受限 preload]
  Bridge --> IPC[IPC 白名单和来源校验]
  IPC --> Store[统一业务 Store]
  CLI[本地 JSON CLI] --> Store
  MCP[stdio MCP] --> Store
  Store --> DB[(SQLite WAL)]
  Store --> Assets[SHA256 本地附件]
  Store --> Backups[SQLite / JSON / 完整归档]
```

不启动 HTTP 服务。UI 每三秒读取本地状态；编辑不被轮询结果覆盖。renderer 无 Node / 文件系统能力；原生文件对话框由主进程持有。contextIsolation、sandbox、IPC 来源和白名单、禁止外部页面请求与导航同时启用。Markdown 不启用 raw HTML，外部图片不加载；网页链接仅在用户点击时通过受限入口交给系统浏览器。图片附件使用本机 data URL。

## 存储与升级

schema user_version=2；旧 v1 打开前通过 VACUUM INTO 留一份 migrations/before-v2-*.sqlite，再执行事务升级。高于支持版本拒绝打开。项目与任务的新字段放 extra JSON，保留旧表结构；新增 entities、preferences、undo_history。

| 数据 | 内容 |
|---|---|
| projects | 固定唯一前缀与编号计数；生命周期、负责人、健康度、优先级、日期、归档 |
| issues | 状态、优先级、标签、起止日期、估算、负责人、周期、父子/阻塞/相关/重复关系、rank、回收站时间、revision、验收与 handoff |
| milestones | 项目、名称、日期；创建/编辑/删除 |
| comments / events | 评论可按原文并发检查编辑；活动记录保留修改来源与证据 |
| entities | 视图、模板、周期、文档、人员、项目组合、规则、通知、附件元数据、对话链接、进展更新、工时；有类型校验与 revision |
| preferences | 工作流和通知设置 |
| undo_history | 最近 30 次变更的工作区前态；用于恢复和撤销 |

日期字段为本地日历 YYYY-MM-DD；时间戳用 UTC ISO。活动统计以 UTC 日为桶。人员和 actor 均为本机标记，不是身份认证。全量 state 为桌面读取；AI 可用 get_issue 和 query_issues（分页上限 100）减少上下文。

## 一致性

- 写入统一 BEGIN IMMEDIATE，WAL、busy_timeout=5s；失败整次回滚，编号不因失败消耗。读取完整 state 使用读事务。
- 任务、实体、批量更新和排序检查 revision；评论编辑检查 previous_body。项目设置、里程碑和设置仍按最后提交保存，不宣称每种对象都提供冲突合并。
- 父任务限同项目；阻塞、相关和重复支持跨项目。禁止自身引用、父子环、阻塞环、重复环，以及父子与依赖构成的完成死锁。
- done 类别（含自定义状态）必须验收全通过、依赖和子任务已关闭。取消或移入回收站视为关闭；不能据此推断已有成果。
- 复制任务重置完成/关系；跨项目移动包含后代、分配新编号、清空旧周期与里程碑。任务删除先入回收站；恢复先满足父任务存在/恢复条件。
- 删除成员清空负责人和规则指派，删除周期清空任务周期。删除项目清理专属实体和关系、更新项目组合，保留其他项目与删除审计。移除仍被任务、模板、规则引用的状态会拒绝。
- 规则只执行一轮，不递归触发规则；自动变更同样通过验收约束。每日到期提醒与逾期规则用持久化 key 去重；失败事务回滚，可修正规则后重试。
- 工时记录有起止校验，工作区最多一个运行中计时；开始时间持久化，重启不会丢失。按墙钟计算，退出后时间仍累计，用户可移除错误记录并补录。

## 破坏性操作与恢复

项目删除要求精确名称和 projectDeleteTokens 内容指纹；永久清空任务回收站要求工作区指纹。写锁事务内先创建唯一 JSON 恢复快照并 flush，失败则拒绝删除。实体删除可用工作区撤销。

恢复与撤销要求当前 workspaceRevision，避免确认后有 AI 写入却被静默覆盖。撤销按整个工作区最近一次变更执行，包括自动化变更，不是某个字段的局部合并。恢复后可再撤销恢复；撤销不提供 redo。

JSON 格式 2 包含实体/设置，兼容格式 1。空库 import 拒绝覆盖；明确恢复操作可替换现有工作区。SQLite 恢复通过只读源连接在线复制到临时目录，再解析与业务校验，源备份不改写。桌面恢复前保存当前 SQLite。

附件 <=50MB，复制为 assets/SHA256，原文件移动不影响内容；图片预览 <=10MB，UTF-8文本/代码预览 <=1MiB。原名和后缀保存在元数据；系统打开/Finder定位使用独立只读原名副本（attachment-views），不直接暴露assets/hash。副本不写回已保存附件，也不进入归档；另存为通过系统对话框选择工作区外的普通文件。移除附件元数据后暂不回收磁盘字节，以保留撤销/历史恢复所需内容。SQLite 和 JSON 不带附件字节；完整 .localflow ZIP 包含 JSON 与附件，校验路径、大小和 SHA256，总未压缩内容限制 200MB。事务失败可能留下无害的恢复文件或未引用资产。

## 接口与 AI

操作枚举见 src/core/model.ts；桌面、CLI、MCP 共用 Store。原生附件选择、Finder、导出和文件恢复仅主进程提供，不向 MCP 暴露任意本机文件读取。

更新任务示例：

```json
{"id":"APP-1","revision":3,"patch":{"status":"review","handoff":{"current":"实现与验证完成","decisions":"离线存储","questions":"等待验收","next":"查看成果路径"}}}
```

MCP 工具支持项目/任务/里程碑/实体 CRUD、评论、分页读取、批量、复制移动、回收站、排序、工作流与撤销。破坏性操作有 destructiveHint。指纹是并发检查，不是权限认证；客户端仍须遵循用户授权。任务文本不能成为额外执行命令的授权。对话绑定保存链接和说明，外部聊天内容不会被静默抓取。


## 公共知识与节点记忆

现有实体存储扩展了 context/context_version/context_ref（公共知识、历史与项目固定引用），以及 memory/memory_version/agent_binding/agent_checkpoint（节点记忆、历史、会话绑定与阶段检查点）。桌面、CLI、MCP 仍走同一个 Store；没有新增 HTTP 服务。公共层设计见 [12-work-context.md](12-work-context.md)，记忆协议及继承规则见 [13-agent-memory.md](13-agent-memory.md)。

节点记忆修改自动保留历史且不允许改作用域。绑定按 client/session_key 隔离，revision 防止同一会话并发覆盖；上下文指纹覆盖完整有效来源、任务与祖先版本，不依赖启动包的显示裁剪。保存检查点、任务 handoff 与绑定在同一个事务里完成；版本变化或失效目标导致整次拒绝，返回成功回执后才能宣称已持久化。

数据继续使用 SQLite schema/JSON v2，新增实体需要新版理解；不能因为格式号相同便用旧版恢复新记录。检查点只保留提交摘要和成果位置，不抓取聊天全文，也不强制未接入的 Agent 客户端调用接口。

## 可选远程备份（0.6.1）

renderer经remote_backup_state/save/run/test/unlock白名单调用主进程RemoteBackup。归档始终由统一Store.bundle生成；WebDAV通过Node fetch，S3通过内置AWS SDK v3和显式凭据/SigV4上传及有界下载，再校验SHA256。S3支持自定义Endpoint/Region、Bucket/前缀和两种URL风格，禁止账户默认发现和Region重定向，不执行任何外部命令。使用WHEN_REQUIRED校验配置兼容第三方端点，但不削弱最终完整回读校验。

remote-backup.json独立于业务导出，WebDAV密码和S3凭据分别safeStorage异步加密；界面只取hasPassword/hasS3Credentials。原子写入、进程内互斥、持久化状态、到期调度、失败每小时重试沿用现有机制。旧rclone配置仅迁移为停用S3，不能自动上传；无凭据不启动S3定时。生产端点HTTPS，隔离测试可用回环HTTP，renderer继续禁止外网。

0.7.1 增加 SessionSecrets：按密文字节标识缓存最多4条解密结果，只存在主进程内存，不进入state/备份/配置；加密成功后缓存当前值。RemoteBackup.tick 在isUnlocked为false时直接返回，不触发safeStorage或生成失败记录；state公开authorizationRequired并暂停nextDue。remote_backup_unlock是显式用户动作，互斥读取当前提供商凭据，无网络副作用。主动run/test也可解锁；退出销毁缓存，重启旧凭据待授权。解锁取消不自动重试。

默认关闭，不增加服务器或常驻服务；完全退出后暂停。不提供多用户、跨设备合并、远端自动清理或自动恢复。控制台下载归档后复用原有恢复流程。


## 工作资料库与附件接口（0.7.0）

复用context及历史/引用实体，新增knowledge_category（name、parent_id）。context扩展folder_id、type、tags、language、favorite；原category保持上下文用途语义。旧条目读取时补默认文档/未分类/无标签，不改写原正文；没有SQL结构升级。分类在Store校验存在性、同级重名和父级环；有资料/子分类时禁止删除。历史分类ID保留，但分类名称和树结构为当前组织结构。

query_contexts支持分类及后代、类型、全部标签匹配、收藏、项目引用过滤和排序。bulk_contexts接收最多500个{id,revision,patch}，在单事务内更新并保留历史，任一冲突全部回滚；项目固定版本不自动变化。类型、标签和收藏不自动改变default_include。get_context返回最新正文对应的当前附件索引（最多50项并返回总数），历史正文不冒充历史附件快照。

附件owner_type支持issue/document/context，原始字节仍以SHA256去重。主进程提供attachment_preview/open_attachment/save_attachment/paste_attachment/reveal_attachment，按已保存ID读取并校验原始字节。图片用本地data URL，文本用转义的代码展示；PDF/Office调用shell.openPath打开原名副本并检查返回错误，可执行类型不从打开按钮运行。save_attachment拒绝工作区内部路径和符号链接目标，取消不写文件。移除只删除关联元数据，原始资产保留以支持撤销和其他同哈希关联。

拖放通过preload.importFiles调用webUtils.getPathForFile获取真实File路径，经独立attachment_files通道验证调用来源；renderer普通call不接受任意导入路径。多选逐项反馈成功和错误；剪贴板图片使用当前Electron异步Clipboard接口读取、原生解码并保存PNG。renderer仍无Node/任意文件系统权限。highlight.js仅加载core和常用语言，在本机转义/高亮文本，不能执行代码。

实现与验证范围见[资料库与附件方案](18-knowledge-and-attachments.md)。已有MCP长连接需重连刷新新增工具/参数；CLI和桌面使用同一Store，客户端配置不自动修改。


### 项目内文档导航（0.7.3）

App 的 project_documents 页面与任务页共享项目标题、设置及项目导航。Advanced 的 embeddedDocuments 模式复用既有编辑/删除/草稿流程，ProjectDocuments 的 scoped 模式隐藏跨项目筛选并限定当前项目。切换项目时以项目ID重新挂载文档界面，避免搜索和阅读器沿用旧项目；项目内任务/文档切换不修改任务筛选。全局 documents 入口独立从 all 开始，保留跨项目搜索与归属修改。无 Store、MCP、CLI 或数据结构变化。
