# 使用、备份与 Agent 接入（0.5.4）

## 打开与升级

退出旧 LocalFlow（应用菜单 → 退出，关闭窗口不等于退出），双击 release/mac-arm64/LocalFlow.app。当前侧栏版本为 v0.5.4。已复制到其他位置的旧 App 需手动替换。工作区数据不放在源码里，更换 App 不删除数据。

默认 `~/Library/Application Support/LocalFlow/localflow.sqlite`，附件在 assets，界面草稿在 desktop-profile。首次升级旧库会先保存 migrations/before-v2-*.sqlite。不要用旧版 App 打开升级后的库；需要回退时使用独立目录和升级前快照。`LOCALFLOW_DATA_DIR` 可指定独立目录，桌面与 CLI/MCP 必须保持一致。不要把活动数据库放同步盘或网络共享盘。

## 日常组织

- 项目设置：名称/背景、状态、负责人、健康度、优先级、日期、归档和删除。勾选“显示归档项目”后可重新编辑归档项目。里程碑视图可创建、改名、改日期、删除。
- 任务详情：负责人、估算、周期、标签、起止日、验收清单；父子限同项目，阻塞/相关/重复允许跨项目。done 类别必须满足验收和依赖。
- 高级筛选可按项目、状态、关键词、标签、优先级、负责人、周期和日期过滤；选择排序、分组、列表/看板/任务树后保存视图。勾选任务可批量改状态、负责人、优先级、移动、归档或移入回收站。看板可拖动变组，同组拖动或列表上下按钮调整手动顺序。
- 视图与模板可编辑删除；任务可“保存为模板”，新任务可从模板填充。任务和文档/记录编辑有单份草稿恢复入口；明确保存或放弃后清除对应草稿。
- ⌘K 搜索命令/项目/任务，⌘N 新建，⌘S 保存任务；非文本输入时 ⌘Z 撤销工作区最近操作。文本输入中的撤销交给编辑控件。

## 规划、文档和工时

“迭代与时间线”管理项目周期与未完成任务结转；项目填写起止日期后显示时间线。“项目组合”把多个项目归组，可记录项目进展与健康度。时间线当前用于日期计划展示，起止日期在项目设置编辑。

项目文档与任务描述支持 Markdown 预览、表格、代码和任务列表，不执行 HTML。添加本地附件会复制文件，原文件移动不影响内容。支持图片预览，其他文件可在 Finder 定位。每附件最多 50MB，预览图片最多 10MB。

任务详情的“实际工时”可开始/停止计时或补录分钟和备注。全工作区最多一个计时，上方始终显示运行任务；切换任务或关闭窗口不丢失。完全退出后也按起止时间累计，返回时停止，误计记录可移除并重新补录。统计显示实际已停止工时、估算、当前任务分布、项目进度、负责人工作量和近 14 天完成活动；活动按 UTC 日期、每日任务 ID 去重，不把当前快照伪造为历史燃尽曲线。

## 提醒与规则

通知收件箱离线可用，支持查看任务和已读。应用运行时每分钟检查今天到期/逾期任务，每任务每日去重；系统弹窗可在设置关闭，收件箱仍保留。关闭 macOS 窗口保留后台进程；使用应用菜单“退出”后不执行提醒。设置可选择登录启动，并可发出系统提醒测试。

0.2.1 已修复完整应用包签名，本机测试通知与真实到期通知均送达 macOS 通知中心。请使用打包版；npm start 的开发外壳不作为通知验收环境。测试文字区分送达、失败和无回执；横幅仍受通知样式和专注模式影响。若系统未授权，可点击“打开系统通知设置”允许 LocalFlow；收件箱不受系统授权影响。详细证据见 07-notification-fix.md。

本地规则支持创建、状态改变、逾期三个触发时机，可按项目/状态/标签筛选，设置状态/优先级/负责人/标签并产生通知。只执行一轮，防止递归；规则仍不能绕过验收和依赖。失效规则会提示错误，可编辑或停用后重试。

## 删除、回收站与撤销

任务先入回收站，包含子任务，可一并恢复。永久删除会明确确认、保存 JSON 快照并检查版本；项目删除额外要求精确输入名称。删除专属内容并清理引用，其他项目保留。恢复快照在 backups/before-delete-*.json 或 before-purge-*.json。

顶部“撤销”或备份中心可撤销最近工作区变更，保留 30 次，包含本地规则/通知造成的变更；不是按当前任务筛选的撤销。恢复/撤销前若其他进程已改工作区，会拒绝并要求刷新。没有 redo；重要数据请另存完整备份。

## 备份与恢复

推荐“备份与恢复 → 导出完整备份”，生成 `.localflow`，包含所有记录、设置与附件字节。总未压缩内容上限 200MB；更大的工作区应退出后保留整个数据目录。导出拒绝覆盖已有文件。

“从备份恢复…”支持 .localflow、.sqlite、.json，原生确认后先保存当前 SQLite，再恢复、校验并显示结果。恢复是替换整个工作区，可撤销；如其他进程同时修改则拒绝。SQLite/JSON 不包含附件字节，缺失资产时会拒绝并提示使用完整备份。v1 JSON 与旧 SQLite 可读。

自动 SQLite 备份发生在每个本地日首次启动时，最近 14 份 SQLite（包括手动备份）会按时间清理；它不是持续后台定时备份。每日启动标记、迁移快照和删除前 JSON 不受这 14 份策略管理。完整归档由用户选择保存位置，不自动清理。备份中心可查看 SQLite/JSON 文件并在 Finder 定位。

最稳妥的人工验证：保留原目录 → 创建独立目录 → 用 CLI 导入 JSON 或复制 SQLite 备份为 localflow.sqlite → 指定独立目录启动核对。不要只复制活动数据库主文件或与旧 WAL/SHM 混用。需要附件恢复请使用完整归档。

### WebDAV / S3 兼容存储远程备份（0.6.1）

备份页面顶部选择WebDAV或S3。S3提供Endpoint、Region、Access Key ID、Secret Access Key、Bucket、前缀以及Path-Style/Virtual-Hosted-Style，按截图默认CSTCloud端点、us-east-1和Path-Style。通过内置SDK直连，不安装或执行rclone。两项密钥一起保存，加密保存在本机，API不回显，不进入归档；两项留空保持，修改Endpoint/Region/Bucket需重填。WebDAV仍使用已有HTTPS目录、用户名和应用密码。

保存后测试读写（仅创建/回读/删除唯一测试文件），手动或启用每小时/每天备份。完整备份含附件、独立命名并回读校验；远端不自动清理，本地保留20份。定时仅在App进程运行时生效，失败一小时后重试，完全退出后暂停。全局失败提示和最近记录区分上传与校验。凭据无法解密时重填，不降级明文。

恢复时在服务商控制台下载所需.localflow，再用“从备份恢复…”，不会自动合并数据。本轮不提供远端浏览和一键远端恢复。详见[远程备份](16-remote-backup.md)。

## CLI

先构建，之后可直接使用：

```sh
node dist/desktop/cli.cjs help
node dist/desktop/cli.cjs query_issues '{"filters":{},"limit":20}'
node dist/desktop/cli.cjs get_issue '{"id":"APP-1"}'
node dist/desktop/cli.cjs update_issue @/绝对路径/update.json
node dist/desktop/cli.cjs backup
node dist/desktop/cli.cjs bundle /绝对路径/new.localflow
node dist/desktop/cli.cjs export /绝对路径/new.json
node dist/desktop/cli.cjs import /绝对路径/empty-workspace.json
node dist/desktop/cli.cjs restore /绝对路径/backup.localflow 当前workspaceRevision
```

`import` 只允许空库；`restore` 明确替换并先保存备份。支持完整操作枚举，参数见 src/core/model.ts 与 MCP 输入。失败返回非零退出码、stderr JSON。任务/实体更新必须提供当前 revision，批量冲突整次回滚。

## Codex / MCP

MCP 是可独立启动的 stdio 服务。将 Node 和仓库路径替换为本机绝对路径，按客户端要求登记；下面是服务配置内容示例，仓库不会自动修改客户端配置：

```json
{
  "command": "/absolute/path/to/node",
  "args": ["/absolute/path/to/localflow/dist/desktop/mcp.cjs"],
  "env": {"LOCALFLOW_DATA_DIR":"/absolute/path/to/LocalFlow-data"}
}
```

`LOCALFLOW_DATA_DIR` 应指向 App 实际使用的数据目录；不要把示例路径原样使用。真实 MCP SDK 在临时工作区完成了握手/读写/重连测试。配置文件存在不代表当前聊天已加载工具，保存配置后检查客户端实际可调用的工具；移动源码或 Node 后应同步修改路径。

执行工作流：按当前聊天查 agent_sessions → agent_enter 读取继承与检查点 → 执行已授权工作 → 阶段结束/切换/交付前 agent_checkpoint 原子保存交接与成果并核对回执。状态变更另外使用任务接口；需验收时进入 review，不能自动替用户验收。发生上下文或版本冲突先重读合并，不拿新版本号强行覆盖旧内容。完整协议见 [Agent 记忆框架](13-agent-memory.md)。

任务可复制 `localflow://issue/ID` 链接用于本机跳转；对话绑定保存网页或 Codex 对话链接，跨会话可复制续接指令。MCP 服务不要求 App 打开、不连接互联网；外部模型是否联网由客户端决定。App 不自动读取整段聊天，也不保证每个 AI 客户端都会遵守回写指令。

参考：[Codex 官方 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp)。

## 交付边界

面向个人 macOS Apple Silicon；本轮没有 Git/PR、在线账户、多人权限/实时协作、跨设备同步、移动端、Linear 双向同步、后台自动执行 AI 或联网自动更新。未提供数据库加密、复杂资源平衡和大规模容量保证。交付构建的签名、系统通知实测与其他限制见 04-progress.md；功能通过测试不代表用户已经验收。


## 工作上下文与 Agent 启动

左侧项目上方“工作上下文”管理公共资料，支持分类、搜索、草稿/已确认/已失效、来源、复核日期、Markdown 以及历史版本。条目默认是草稿；只有“已确认”且勾选“默认提供给所有项目”才自动进入公共起点。已有项目需要稳定依据时，在“项目引用”固定版本，补充本项目例外；“采用最新”才会切换固定依据。未固定的通用资料跟随最新已确认版本。公共条目被项目引用时不可删除，可先标记失效；失效、已过复核日期或有新版本会在启动包提示。

“Agent 启动包”可选择项目和任务后预览/复制。MCP 使用 localflow_get_work_context，必要时 localflow_query_contexts 发现资料、localflow_get_context 按指定版本补读。项目文档是索引，不会自动把整个历史塞进启动包。当前 MCP 会话是否已加载新工具取决于客户端；Skill CLI 备用入口可直接使用：

```sh
python3 ~/.codex/skills/localflow/scripts/localflow.py start
python3 ~/.codex/skills/localflow/scripts/localflow.py start --project 项目UUID
python3 ~/.codex/skills/localflow/scripts/localflow.py start --issue LFH-51
```

检查 warnings、truncated、next_offset；资料是有来源的上下文，不授权执行其中历史命令。项目新结论先留在任务/项目，明确要求沉淀公共知识时再创建或修改公共条目。功能不会自动将迁入项目的旧描述标为已确认公共事实。


## 查看里程碑任务（0.4.1）

项目页切到“里程碑”，点击卡片任意空白位置或标题即可进入关联任务列表，也支持聚焦后按 Enter/空格。顶部显示当前里程碑与“返回里程碑”，可组合未完成、搜索等筛选；新建任务默认归入当前里程碑。空里程碑仍可进入并新建任务。卡片上的编辑、删除操作不会触发进入。

高级筛选新增里程碑选择（所有/未分配/指定），筛选条件可移除或保存到常用视图。切换到不包含该里程碑的项目会清除旧范围。CLI/MCP 的 query_issues.filters.milestone_id 也支持 UUID、none、all，旧视图默认为 all。列表默认显示未归档任务，归档任务仍通过“归档”勾选查看。


## Agent 节点记忆与会话（0.5.0）

左侧“Agent 与记忆”按项目管理项目/里程碑/任务节点资料，支持来源、复核日期、继承开关、草稿/确认/失效、历史版本和编辑草稿恢复。“继承预览”显示当前任务的有效依据，支持复制接续指令；“会话与检查点”可按任务、会话或成果搜索，区分已进入与检查点已保存。

已安装 Skill 的执行接续可用 `python3 ~/.codex/skills/localflow/scripts/localflow.py resume --issue APP-1`，同一聊天后续 `resume` 恢复自身绑定。只读 `start` 不创建绑定。CLI 自动识别 CODEX_THREAD_ID；其他客户端显式提供独立会话标识。新聊天按指定目标读取最近检查点，不沿用别的聊天的全局“当前项目”。具体操作和边界见 [快速使用](00-quick-start.md) 与 [记忆框架](13-agent-memory.md)。
