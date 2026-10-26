# 快速使用（0.6.3）

本文面向首次从仓库安装或换机器使用。旧版本实施过程与迁移记录统一从 [文档索引](README.md) 查阅。

## 1. 构建与打开

当前支持 macOS Apple Silicon。安装 Node >=22.16 与 npm，克隆仓库后运行：

```sh
npm ci
npm run build
npm test
npm run package:dmg
open release/LocalFlow-0.6.3-arm64.dmg
```

首次安装依赖需要联网；构建后的 App 本地运行不需要 Node 或服务器。Agent 的 CLI/MCP 接入仍需要本机 Node，Skill 备用入口另需 Python 3。应用包使用本地 ad-hoc 签名，未做 Apple 公证；本机可生成 DMG，仓库暂未提供 Release 下载或自动更新。退出旧 App 后打开 DMG，把 LocalFlow 拖入 Applications，再从应用程序目录启动并推出安装盘；数据目录保持独立。直接生成目录版仍可用 `npm run package`。详见 [DMG 交付说明](14-dmg-distribution.md)。

## 2. 建立项目与查看进度

- 新建项目，填写名称、唯一前缀和背景；前缀用于任务编号，建立后不可修改。
- 按交付目标添加里程碑，创建任务并补充父子关系、前置依赖和验收清单。
- 使用看板、列表、任务树查看任务。搜索可与状态、未完成、里程碑等条件组合，常用组合可保存为视图。
- 点击里程碑卡片进入该阶段的任务列表；列表可直接修改状态和优先级，完成仍受验收及依赖校验。
- 右上角选择浅色、深色或跟随系统。更多操作见 [完整使用手册](05-operations.md)。

## 3. 组织可继承记忆

**工作上下文** 保存多个项目共用的目标、业务背景、资源入口和约定。先以草稿整理，再确认；需要自动供所有项目使用时勾选默认提供。项目引用可冻结具体版本并补充项目例外，公共条目更新不会自动替换冻结版本。

**Agent 与记忆** 保存项目、里程碑、任务节点的事实、决策、约束与问题。草稿和失效条目不作为自动执行依据；已确认条目按继承开关提供给后代任务。版本历史和来源保留，过期复核日期会提示。

执行上下文按公共资料、项目、当前任务所属里程碑、根到父任务、当前任务读取。兄弟任务不会自动继承；多条规则冲突时需要核实，不静默覆盖。点击“继承预览”可检查内容并复制接续指令。

## 4. 连接 Agent

### 安装仓库自带 Skill

先构建，并打开 App 建立实际工作区。以下命令以仓库位于 `~/workspace/localflow` 为例：

```sh
cd ~/workspace/localflow
mkdir -p ~/.codex/skills
ln -s "$PWD/skills/localflow" "$HOME/.codex/skills/localflow"
```

如果目标已存在，先检查它是否已指向本仓库；不要直接覆盖别的 Skill。符号链接跟随仓库更新，移动仓库后需更新链接。仓库位置不同于默认值时，通过客户端运行环境设置 `LOCALFLOW_HOME` 指向仓库绝对路径；Node 不在 PATH 时可设置 `LOCALFLOW_NODE`。

在客户端确认 Skill 实际可见后，可以说：

```text
用 LocalFlow 查看指定项目的未完成事项，先不要修改。

$localflow 继续 APP-1，按已有上下文推进，阶段结束时保存成果和下一步。
```

执行任务时 Skill 恢复本聊天独立绑定、读取分层记忆和最近检查点，并在阶段结束、切换或交付前保存；只读查看不写业务记录。首次需给出明确目标，同一聊天随后可以沿用自身绑定。新聊天按指定目标读取检查点，不能沿用其他聊天的“当前项目”。

### CLI 备用入口

```sh
python3 ~/.codex/skills/localflow/scripts/localflow.py projects
python3 ~/.codex/skills/localflow/scripts/localflow.py start --issue APP-1
python3 ~/.codex/skills/localflow/scripts/localflow.py resume --issue APP-1
python3 ~/.codex/skills/localflow/scripts/localflow.py resume
```

`start` 只读公共/项目/任务启动上下文；`resume` 创建或刷新执行会话，读取完整分层记忆。后者默认使用 CODEX_THREAD_ID；其他客户端用 `--client` 和 `--session` 明确指定独立身份。CLI 不会因误指空目录而自动建立工作区。详细写入载荷见 [操作速查](../skills/localflow/references/operations.md)。

### MCP

服务入口是 `node /绝对路径/localflow/dist/desktop/mcp.cjs`，经 stdio 连接，不监听网络端口。按客户端配置服务命令和环境，具体示例见 [完整使用手册的 MCP 部分](05-operations.md#codex--mcp)。

MCP 和 App 必须使用相同 `LOCALFLOW_DATA_DIR`。工具是否加载以客户端实际工具列表为准，不能仅凭配置文件判断。MCP 不可用时 Skill 可以使用 CLI；两者都无需打开 App。MCP 调用方须显式传独立会话标识，不能从共享服务进程推断聊天身份。

## 5. 保存、恢复与故障定位

| 现象 | 检查方式 |
|---|---|
| 项目看起来为空 | 核对 App、CLI、MCP 的数据目录是否一致，避免建立第二个空工作区 |
| Skill 找不到 CLI | 先执行构建；核对 LOCALFLOW_HOME、Node 和 Skill 链接 |
| 写入提示版本/上下文变化 | 重读目标及变更，合并后再提交，不能只换 revision 重放旧内容 |
| 切换目标被阻止 | 先保存当前阶段检查点；只有明确放弃未保存阶段时才记录 abandon_reason |
| 新聊天不知道上次做到哪里 | 指定原项目/任务，读取该目标最后成功保存的检查点 |
| 没有系统横幅 | 确认 App 仍运行、使用打包版、系统授权与通知样式；应用内收件箱独立保留 |

完整备份从“备份与恢复”导出 `.localflow`，包含附件；SQLite/JSON 单独文件不包含附件字节。不要把活动数据库放网络盘或实时同步盘。恢复前先保留原数据，恢复操作针对整个工作区。

Skill 能约定何时保存，但无法强制所有客户端捕获聊天内容。断电、进程中断或容量错误前未提交的内容不能保证恢复；会话页区分“已进入”和“检查点已保存”。App 关闭不影响本地接口，完全退出后提醒停止。完整边界见 [记忆框架](13-agent-memory.md)。

## 可选远程备份

打开“备份与恢复 → 远程备份”，选择WebDAV或S3兼容存储。S3可直接填写Endpoint、Region、两项访问密钥、Bucket、前缀与URL风格，无需安装命令行；WebDAV填写已有HTTPS目录、用户名和应用密码。先保存、测试读写，再立即备份，需要自动执行时启用每小时/每天备份。默认关闭，App完全退出后暂停。

凭据通过系统加密保存在本机，不随工作区迁移。恢复先下载.localflow，再使用既有“从备份恢复…”入口。完整说明见[远程备份](16-remote-backup.md)。

工作上下文里的公共资料可直接点击卡片标题、摘要或空白处打开；历史版本在资料详情中选择。编辑、删除仍为卡片右侧独立操作。所有选择菜单统一跟随明暗主题，支持方向键、Enter 和 Escape。
