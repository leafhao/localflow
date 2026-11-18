# LocalFlow 操作速查

只在需要字段、写入或高级管理时阅读。本地 MCP 与 CLI 均使用同一 Store，字段不确定时查看 `~/workspace/localflow/src/core/model.ts` 与 `src/desktop/mcp.ts`，不猜测不存在的工具。

## CLI 备用入口

```sh
python3 ~/.codex/skills/localflow/scripts/localflow.py projects
python3 ~/.codex/skills/localflow/scripts/localflow.py context LFH-51
python3 ~/.codex/skills/localflow/scripts/localflow.py entity 文档UUID
python3 ~/.codex/skills/localflow/scripts/localflow.py call query_issues --input /绝对路径/query.json
python3 ~/.codex/skills/localflow/scripts/localflow.py call update_issue --input /绝对路径/update.json
python3 ~/.codex/skills/localflow/scripts/localflow.py attach --file /绝对路径/result.xlsx --owner-type issue --owner-id LFH-51
```

`--input -` 从 stdin 读取 JSON 对象；未提供 input 时为 `{}`。JSON 文件通过文件工具生成，避免 shell 对引号、反引号和 `$()` 的解释。结果 stdout 为 JSON，失败非零退出、stderr 为错误。不要自动安装依赖、构建 App 或修改客户端配置来完成普通任务管理。

`attach` 是本地文件上传入口：`--file` 指普通本地文件，`--owner-type` 为 `issue`、`document` 或 `context`，`--owner-id` 对任务接受 UUID 或显示编号，对文档/资料接受实体 UUID。文件由同一 Store 校验后复制到附件哈希存储，最多50MB；不接受目录、符号链接或不存在的路径。上传前应确认归属和文件内容，上传后用 `get_issue`、`entity` 或 `get_context` 回读附件索引。MCP 当前不提供任意本机文件上传。

环境：`LOCALFLOW_HOME` 指源码根目录（默认 ~/workspace/localflow）；`LOCALFLOW_NODE` 指 Node 可执行文件；`LOCALFLOW_DATA_DIR` 指已有工作区。新建用户明确指定的空工作区时可加全局参数 `--allow-new-workspace`。不要把测试数据写入默认工作区。

## 常用工具与载荷

下列名称省略 `localflow_` 前缀；CLI `call` 使用同名 operation。

| 操作 | 核心参数 |
|---|---|
| get_work_context | `{"project_id":"项目UUID","issue_id":"可选任务编号","offset":0,"limit":12,"max_chars":24000}`；标识均可省略读取新项目公共起点 |
| query_contexts | `{"query":"数据字段","status":"confirmed","offset":0,"limit":30}`，返回索引；status/category 默认 all |
| get_context | `{"id":"公共条目UUID","version":1}`，可加 project_id 读取完整项目例外；省略 version 时采用该项目固定版，无项目则读最新；返回完整正文和版本列表 |
| state | `{}`；工作区配置、实体和 token，输出可能较大，按需读取 |
| get_issue | `{"id":"LFH-51"}`，接受显示编号或 UUID |
| query_issues | `{"filters":{"project_id":"项目UUID","query":"关键词","status":"todo"},"offset":0,"limit":20}` |
| create_project | `{"name":"项目名称","prefix":"APP"}`，前缀唯一且不可更改 |
| create_issue | `{"project_id":"项目UUID","title":"任务","parent_id":"父任务UUID或null","blocked_by":["前置UUID"]}` |
| update_issue | `{"id":"LFH-51","revision":1,"patch":{...}}` |
| add_comment | `{"issue_id":"任务UUID","body":"执行结果与成果位置"}`，使用 UUID |
| edit_comment | `{"id":"评论UUID","previous_body":"刚读的原文","body":"新内容"}` |
| bulk_update | `{"issues":[{"id":"任务UUID","revision":1}],"patch":{...}}`，最多 500 项，原子回滚 |
| save_entity | `{"kind":"document","data":{"title":"说明","project_id":"项目UUID","body":"Markdown"}}`；编辑增加 `id,revision` |
| create_milestone | `{"project_id":"项目UUID","name":"里程碑","due_date":"2026-12-31"}` |
| update_milestone | `{"id":"里程碑UUID","milestone":{"project_id":"项目UUID","name":"新名称","due_date":""}}` |

查询 `query_issues.filters.milestone_id` 可用具体里程碑 UUID、`none`（未分配）或 `all`（默认不限），可与项目、状态、搜索组合。

任务 patch 可用：title、description、status、priority、labels、due_date、start_date、parent_id、milestone_id、cycle_id、blocked_by、related_ids、duplicate_of、assignee_id、estimate、checks、handoff、archived。关系字段用本地 UUID。UI 显示名称不等于状态 ID。

优先级：0 紧急、1 高、2 普通、3 低。没有 Linear 的独立 No priority 值。日期为 YYYY-MM-DD；空日期 `""`，无负责人/父任务等为 null。

基础状态 ID/category：backlog、todo、in_progress、review、done、cancelled；自定义状态按当前工作流解析。已取消视为关闭，但不代表已有成果。done 受验收、前置与子任务约束。

handoff 完整四字段示例（合并刚读到的有效信息后生成）：

```json
{
  "id": "APP-1",
  "revision": 3,
  "patch": {
    "status": "review",
    "handoff": {
      "current": "本轮已完成的事实与验证结果",
      "decisions": "沿用仍有效的决策，补充本轮选择",
      "questions": "剩余问题或空字符串",
      "next": "具体下一步；成果：/绝对路径/result.md"
    }
  }
}
```

## 关系、文档与会话

`context` 会提供相关任务摘要及项目文档索引；按需 `entity UUID` 读取文档正文。MCP 下可用 state 取对应实体；尽量在代码中筛选后返回所需内容，避免把整个工作区历史注入上下文。

`save_entity` 还支持 view、template、cycle、member、initiative、rule、notification、session、project_update、time_entry；具体字段先查 model。会话绑定 `session.data` 为 issue_id、title、url、notes，URL 限网页或 `codex://threads/<ID>`。只有知道实际当前对话链接时才绑定，不能编造对话 ID。

## 删除与恢复

`trash_issues` / `restore_issues` 接受 `issues:[{id,revision}]`；父子任务需共同考虑。`move_issues` 额外提供目标 project_id，会移动后代并更换编号；不是改一个 project_id 字段。

`delete_project` 使用 `id,confirm_name,token`；token 来自 state.projectDeleteTokens[id]。`purge_issues`、`undo` 使用 state.workspaceRevision。token 是并发保护，不是执行授权。写入失败先读错误，不绕过验收或依赖；确认范围变化时重新核对必要授权。

完整备份/恢复使用 App 备份中心或现有 cli.cjs 的 bundle/restore 命令，不通过本 Skill 的通用 JSON call 伪装文件操作。SQLite/JSON 不含附件字节，完整 .localflow 才包含；恢复替换整个工作区。


## 公共资料与固定引用

`save_entity` kind=context：data 包括 title、category(goal/background/resource/convention/decision)、summary、body、sources(每项为链接或路径字符串)、status(draft/confirmed/deprecated)、review_date(YYYY-MM-DD或空)、default_include。默认草稿且不自动提供。编辑传 id 与最新 revision；Store 自动保留旧版，不可直接编辑 context_version。

kind=context_ref：data 为 project_id、context_id、version(固定公共条目版本)、notes(项目补充/例外)。每项目每条资料只能有一个引用；更新引用仍需其自身 revision，不能把 context 的 revision 当成引用 revision。移除引用后，若条目仍默认提供且已确认，会恢复跟随最新版本。

启动包返回 total、shared、next_offset、truncated、warnings。总 JSON 字符预算为 4000–100000；单条被裁剪时用 get_context 按指定版本补读，传 project_id 一并获取未截断的项目例外。项目文档以索引提供，避免把所有历史材料塞进新对话。公共资料默认不继承草稿或失效内容，但显式固定的历史/草稿仍返回并标注警告。默认设置是动态继承；需要固定实验依据时显式创建项目引用。


## 会话记忆（0.5）

- 只读 `get_memory_context {project_id?,issue_id?,offset?,limit?,max_chars?}`：需要有效目标，默认 24000 字符，最小 8000；返回 context_token、分层节点、祖先 handoff、确认记忆分页与最近检查点。公共资料分页独立通过 get_work_context 补读。`get_memory {id,version?}` / `get_checkpoint {id}` 补读完整内容。
- `save_memory {id?,revision?,data}`：data 含 project_id、scope(project/milestone/issue)、node_id、title、body、category(fact/decision/constraint/question)、status(draft/confirmed/deprecated)、inherit、sources、review_date。默认 draft，更新保留历史，作用域不可变。删除用 deprecated，不直接删历史。
- `agent_sessions {client?,session_key?,project_id?,offset?,limit?}`：查找绑定；执行时必须用本聊天独立身份筛选。
- `agent_enter {client,session_key,project_id?,issue_id?,revision?,directory?,checkpoint?,context_token?,abandon_reason?}`：新绑定需目标；已有绑定需当前 revision，省略目标则恢复自身绑定。返回 binding、packet、context_changed。每次进入视为新工作阶段，需要下一次检查点。切换前保存或在请求里附旧目标检查点。abandon_reason 仅在用户明确放弃时使用。
- `agent_checkpoint {binding_id,revision,context_token,handoff,artifacts?}`：handoff 必须含 current/decisions/questions/next 四字段。成功返回 saved、receipt、checkpoint、更新后的 binding。任何上下文变化拒写；重读并合并。回执丢失时先查会话 last_checkpoint_id，不能盲目重复写。
- CLI `resume [--project UUID|--issue KEY] [--client codex] [--session ID] [--directory PATH]` 自动使用 CODEX_THREAD_ID。`checkpoint --input 文件|-` 直接提交上述检查点 JSON，版本与指纹必须来自 agent_enter 或上次保存回执，不自动读取新 revision 来掩盖冲突。


## 工作资料库（0.7）

context 额外字段：folder_id（业务分类ID或null）、type(document/snippet/script/guide/memory)、tags（最多30个字符串）、language、favorite。旧 category 是上下文用途，保留原枚举。新字段默认文档、未分类、无标签、不收藏；不会仅因类型或收藏自动参与Agent继承。

`save_entity kind=knowledge_category` 使用 `{name,parent_id:null或分类ID}`；支持改名和改父级，禁止环、同级重名；有子分类或资料时不可直接删除。

`query_contexts` 支持 folder_id（含子分类，all/uncategorized）、type（all或资料类型）、tags（全部标签匹配）、favorite、project_id（筛选引用该资料的项目）、sort(updated/title/created)，保留旧参数和分页。

`bulk_contexts {changes:[{id,revision,patch}]}` 在单事务内逐条版本校验，最多500条；失败全部回滚。patch 为 context 字段子集；元数据整理也保存历史，不自动改变项目固定引用。标签更名合并使用当前受影响资料的 tags 数组批量更新。

`get_context` 在最新正文版本附带附件索引（前50项，另有attachments_total），含原名、ID、大小、哈希、local_path；附件内容不自动执行。附件为当前集合，不冒充历史正文版本的附件快照。桌面支持文件添加/预览/另存为；CLI/MCP仍不提供任意本机文件读写。
