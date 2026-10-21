# LocalFlow 操作速查

只在需要字段、写入或高级管理时阅读。本地 MCP 与 CLI 均使用同一 Store，字段不确定时查看 `~/workspace/localflow/src/core/model.ts` 与 `src/desktop/mcp.ts`，不猜测不存在的工具。

## CLI 备用入口

```sh
python3 /Users/longfeihao/.codex/skills/localflow/scripts/localflow.py projects
python3 /Users/longfeihao/.codex/skills/localflow/scripts/localflow.py context LFH-51
python3 /Users/longfeihao/.codex/skills/localflow/scripts/localflow.py entity 文档UUID
python3 /Users/longfeihao/.codex/skills/localflow/scripts/localflow.py call query_issues --input /绝对路径/query.json
python3 /Users/longfeihao/.codex/skills/localflow/scripts/localflow.py call update_issue --input /绝对路径/update.json
```

`--input -` 从 stdin 读取 JSON 对象；未提供 input 时为 `{}`。JSON 文件通过文件工具生成，避免 shell 对引号、反引号和 `$()` 的解释。结果 stdout 为 JSON，失败非零退出、stderr 为错误。不要自动安装依赖、构建 App 或修改客户端配置来完成普通任务管理。

环境：`LOCALFLOW_HOME` 指源码根目录（默认 ~/workspace/localflow）；`LOCALFLOW_NODE` 指 Node 可执行文件；`LOCALFLOW_DATA_DIR` 指已有工作区。新建用户明确指定的空工作区时可加全局参数 `--allow-new-workspace`。不要把测试数据写入默认工作区。

## 常用工具与载荷

下列名称省略 `localflow_` 前缀；CLI `call` 使用同名 operation。

| 操作 | 核心参数 |
|---|---|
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
