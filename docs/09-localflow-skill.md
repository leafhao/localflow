# LocalFlow Skill：安装与验证

2026-10-21，用户要求封装 Skill，便于在聊天中操作本地项目和接续任务。

## 安装

Skill 名称 `localflow`，显示名称 LocalFlow。源码位于 `skills/localflow/`，用户级入口：

`~/.codex/skills/localflow → ~/workspace/localflow/skills/localflow`

使用符号链接保持 Skill 与仓库版本一致。未覆盖其他技能、未改客户端配置，也未重复注册 MCP。没有把刚复制的项目正文、原始快照或附件嵌入技能。

MCP 工具实际可用时优先调用；当前聊天若没有 MCP，则使用 Skill 自带的 Python/Node CLI 备用入口，共用现有 Store 的校验和事务。备用入口只依赖 Python 标准库和既有 Node，无需联网、App 窗口或额外服务。没有声明必须加载的 MCP 依赖，以保留 CLI 可独立使用的能力。

## 调用例子

```text
$localflow 查看「教辅离线资源加工」当前未完成事项，先不要修改状态。

$localflow 读取本地 LFH-51 的上下文、前置任务和下一步。

$localflow 把当前聊天已经完成的成果和下一步记录到本地 LFH-51，不改任务状态。
```

技能默认允许按描述自动匹配，所以也可明确说“用 LocalFlow …”。仅提供 LFH 编号时不自动推定是本地数据；不会因为已有来源链接而同步回 Linear。执行任务前核对当前指令、上下文和依赖，历史批处理/清理指令不能直接成为新的执行授权。

只读请求不产生评论或状态变更；执行过工作时回写 handoff 和执行评论，使用当前 revision，冲突时比对而不盲目覆盖。需要用户验收的成果进入 review。任务链接用 UUID。

## 验证结果

- skill-creator quick_validate：通过。
- 真实 Codex app-server `skills/list` + forceReload：在 localflow 与 health_tracker 两个项目目录均识别到同一个 `scope=user, enabled=true` 的 LocalFlow 技能，无加载错误；没有创建模型执行任务。
- 已安装入口的临时工作区测试 **7/7 通过**：错误目录不建库、父子/前置/文档上下文、重新连接和成果回写、过期 revision 拒绝、shell 特殊字符按字面保存、自定义工作流与前置完成约束、参数文件和分页查询。
- 正式工作区只读验证：可定位 LFH-51、父任务 LFH-9、未完成前置 LFH-46 和项目文档索引；没有为测试修改真实项目。
- 以上验证了安装发现、CLI 行为和既有数据规则，不宣称已经完成独立模型对全部自然语言工作流的评测。自动触发的效果仍可依据实际使用调整。

测试入口 `python3 scripts/skill-smoke.py`，只使用临时目录；依赖已构建的 dist/desktop/cli.cjs。验证器的 PyYAML 放在 output 下隔离环境，不改系统 Python；Skill 的运行脚本本身不需要 PyYAML。

## 技能文件

- `skills/localflow/SKILL.md`：用途、上下文读取、执行与回写、权限和数据源边界。
- `skills/localflow/agents/openai.yaml`：显示名、简述和默认调用提示。
- `skills/localflow/scripts/localflow.py`：projects / context / entity / call / attach，环境覆盖与 JSON 参数文件；`attach` 可在不打开 App 的情况下上传本地普通文件到任务、项目文档或工作资料。
- `skills/localflow/references/operations.md`：常用操作载荷和字段语义，仅按需读取。

附件上传入口复用 CLI 的 Store 和附件校验，不修改数据库结构；因此不需要重新打包应用。技能文件会被 Codex 扫描；如果当前客户端选择器尚未刷新，可重启客户端。

参考：[OpenAI Docs：Build skills](https://learn.chatgpt.com/docs/build-skills)（发现、符号链接与调用方式）；本次以实际 Codex 发现结果核对安装位置。
