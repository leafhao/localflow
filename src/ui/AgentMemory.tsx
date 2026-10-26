import { ModalBoundary } from "./ModalBoundary";
import { useEffect, useState } from "react";
import type { State, Entity } from "../core/model";
import { Markdown } from "./RichContent";
const names: Record<string, string> = {
  fact: "事实",
  decision: "决策",
  constraint: "约束",
  question: "问题",
  draft: "草稿",
  confirmed: "已确认",
  deprecated: "已失效",
  project: "项目",
  milestone: "里程碑",
  issue: "任务",
};
export function AgentMemory({
  state,
  refresh,
  projectId,
}: {
  state: State;
  refresh: () => Promise<void>;
  projectId: string;
}) {
  const [project, setProject] = useState(
    state.projects.some((p) => p.id === projectId)
      ? projectId
      : state.projects[0]?.id || "",
  );
  const [tab, setTab] = useState("nodes"),
    [scope, setScope] = useState("project"),
    [node, setNode] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("all");
  const [recordQuery, setRecordQuery] = useState(""),
    [recordLimit, setRecordLimit] = useState(20);
  const [editor, setEditor] = useState<any>(null),
    [history, setHistory] = useState<any>(null),
    [packet, setPacket] = useState<any>(null),
    [issue, setIssue] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<any>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("localflow-memory-draft") || "null",
      );
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (editor) {
      try {
        localStorage.setItem("localflow-memory-draft", JSON.stringify(editor));
      } catch {
        /* 保留内存中的编辑表单 */
      }
    }
  }, [editor]);
  useEffect(() => {
    setNode("");
    setPacket(null);
    setIssue("");
    setEditor(null);
    setHistory(null);
    setRecordQuery("");
    setRecordLimit(20);
  }, [project]);
  useEffect(() => {
    setNode("");
  }, [scope]);
  useEffect(() => {
    if (!state.projects.some((p) => p.id === project))
      setProject(state.projects[0]?.id || "");
  }, [state.projects, project]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const nodes =
    scope === "milestone"
      ? state.milestones
          .filter((m) => m.project_id === project)
          .map((m) => ({ id: m.id, title: m.name }))
      : state.issues
          .filter((i) => i.project_id === project && !i.deleted_at)
          .map((i) => ({ id: i.id, title: i.key + " " + i.title }));
  const memories = state.entities.filter(
    (e) =>
      e.kind === "memory" &&
      e.data.project_id === project &&
      e.data.scope === scope &&
      (!node || e.data.node_id === node) &&
      (status === "all" || e.data.status === status) &&
      (e.data.title + " " + e.data.body)
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const matchesRecord = (e: Entity) => {
    const task = state.issues.find((i) => i.id === e.data.issue_id);
    return JSON.stringify([e.data, task?.key, task?.title])
      .toLowerCase()
      .includes(recordQuery.toLowerCase());
  };
  const bindings = state.entities
    .filter(
      (e) =>
        e.kind === "agent_binding" &&
        e.data.project_id === project &&
        matchesRecord(e),
    )
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const checkpoints = [...state.entities]
    .reverse()
    .filter(
      (e) =>
        e.kind === "agent_checkpoint" &&
        e.data.project_id === project &&
        matchesRecord(e),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const nodeName = (data: any) =>
    data.scope === "project"
      ? state.projects.find((p) => p.id === data.project_id)?.name
      : data.scope === "milestone"
        ? state.milestones.find((m) => m.id === data.node_id)?.name
        : state.issues.find(
            (i) =>
              i.id === data.node_id &&
              i.project_id === data.project_id &&
              !i.deleted_at,
          )?.key;
  function edit(e?: Entity) {
    setEditor(
      e
        ? {
            id: e.id,
            revision: e.revision,
            data: { ...e.data },
            sources: e.data.sources.join("\n"),
          }
        : {
            data: {
              project_id: project,
              scope,
              node_id: scope === "project" ? project : node,
              title: "",
              body: "",
              status: "draft",
              category: "fact",
              inherit: true,
              review_date: "",
              sources: [],
            },
            sources: "",
          },
    );
  }
  const field = (key: string, value: any) =>
    setEditor({ ...editor, data: { ...editor.data, [key]: value } });
  async function copyPrompt() {
    const target = state.issues.find((i) => i.id === issue);
    await window.localflow.call("copy", {
      text: `请使用 $localflow 接续${target ? `任务 ${target.key}` : `项目 ${state.projects.find((p) => p.id === project)?.name}`}。项目 UUID：${project}${issue ? `；任务 UUID：${issue}` : ""}。先用当前聊天标识执行 agent_sessions / agent_enter（CLI 可用 resume 自动识别 CODEX_THREAD_ID），检查继承来源和最近检查点；补读截断资料。阶段结束、切换或交付前用 agent_checkpoint 保存交接和成果，并核对保存回执。只执行用户当前授权的工作。`,
    });
    setNotice("已复制接续指令");
  }
  return (
    <div className="advanced-page context-page agent-memory">
      <div className="section-heading">
        <div>
          <h1>Agent 与记忆</h1>
          <p className="section-note">
            公共知识 → 项目 → 里程碑 → 父任务 →
            当前任务。会话各自绑定，检查点可在关闭 App 后继续读写。
          </p>
        </div>
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await refresh();
              setNotice("已刷新本地保存记录");
            })
          }
        >
          刷新记录
        </button>
      </div>
      <div className="context-scope">
        <label>
          记忆所属项目
          <select
            aria-label="记忆所属项目"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!project ? (
        <p>先创建项目，即可管理该项目的记忆。</p>
      ) : (
        <>
          <div className="view-switch context-tabs">
            {[
              ["nodes", "节点记忆"],
              ["preview", "继承预览"],
              ["sessions", "会话与检查点"],
            ].map(([id, name]) => (
              <button
                key={id}
                className={tab === id ? "active" : ""}
                onClick={() => setTab(id)}
              >
                {name}
              </button>
            ))}
          </div>
          {error && (
            <div role="alert" className="banner error">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="banner success">
              {notice}
            </div>
          )}
          {tab === "nodes" && (
            <>
              <div className="context-filters">
                <label>
                  记忆层级
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                  >
                    {["project", "milestone", "issue"].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
                {scope !== "project" && (
                  <label>
                    所属节点
                    <select
                      aria-label="所属节点"
                      value={node}
                      onChange={(e) => setNode(e.target.value)}
                    >
                      <option value="">全部节点</option>
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  记忆状态
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="all">全部状态</option>
                    {["draft", "confirmed", "deprecated"].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <input
                  aria-label="搜索节点记忆"
                  placeholder="搜索标题与正文"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button className="primary" onClick={() => edit()}>
                  新增节点记忆
                </button>
              </div>
              {recovery && !editor && (
                <div className="banner warning">
                  有未提交的记忆草稿。
                  <button
                    onClick={() => {
                      setEditor(recovery);
                      setRecovery(null);
                    }}
                  >
                    恢复记忆草稿
                  </button>
                  <button
                    onClick={() => {
                      localStorage.removeItem("localflow-memory-draft");
                      setRecovery(null);
                    }}
                  >
                    丢弃草稿
                  </button>
                </div>
              )}
              {!memories.length && (
                <p className="section-note">
                  暂无匹配记忆。草稿仅供整理，确认后才作为执行依据；失效条目保留历史。
                </p>
              )}
              {memories.map((e) => (
                <article className="feature-card" key={e.id}>
                  <div className="section-heading">
                    <h3>{e.data.title}</h3>
                    <span>
                      {names[e.data.status]} · v{e.revision}
                    </span>
                  </div>
                  <p className="section-note">
                    {names[e.data.scope]}：{nodeName(e.data) || "节点已移除"} ·{" "}
                    {names[e.data.category]} ·{" "}
                    {e.data.inherit ? "向下继承" : "仅当前节点"}
                    {e.data.review_date ? ` · 复核 ${e.data.review_date}` : ""}
                  </p>
                  <Markdown text={e.data.body} />
                  {e.data.sources.length > 0 && (
                    <p className="section-note">
                      来源：{e.data.sources.join("；")}
                    </p>
                  )}
                  <div className="row-actions">
                    <button
                      onClick={() => edit(e)}
                      aria-label={`编辑记忆 ${e.data.title}`}
                    >
                      编辑
                    </button>
                    <button
                      onClick={() =>
                        run(async () =>
                          setHistory(
                            await window.localflow.call("get_memory", {
                              id: e.id,
                            }),
                          ),
                        )
                      }
                      aria-label={`历史 ${e.data.title}`}
                    >
                      版本历史
                    </button>
                  </div>
                </article>
              ))}
            </>
          )}
          {tab === "preview" && (
            <>
              <p className="section-note">
                只读预览，不创建会话。具体节点记忆不会静默覆盖上层规则，冲突需核实。
              </p>
              <div className="context-filters">
                <label>
                  预览任务
                  <select
                    value={issue}
                    onChange={(e) => {
                      setIssue(e.target.value);
                      setPacket(null);
                    }}
                  >
                    <option value="">仅项目层</option>
                    {state.issues
                      .filter((i) => i.project_id === project && !i.deleted_at)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.key} {i.title}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () =>
                      setPacket(
                        await window.localflow.call("get_memory_context", {
                          project_id: project,
                          ...(issue ? { issue_id: issue } : {}),
                        }),
                      ),
                    )
                  }
                >
                  查看继承上下文
                </button>
                <button onClick={() => run(copyPrompt)}>
                  复制 Agent 接续指令
                </button>
              </div>
              {packet && (
                <>
                  <p>
                    继承路径：{packet.nodes.map((n: any) => n.name).join(" → ")}
                  </p>
                  <p className="section-note">
                    已确认记忆 {packet.total} 条 · 排除草稿/失效{" "}
                    {packet.excluded_total} 条
                    {packet.truncated ? " · 存在截断，Agent 需要补读" : ""}
                  </p>
                  {packet.warnings.map((w: string, i: number) => (
                    <p className="warning" key={i}>
                      {w}
                    </p>
                  ))}
                  {packet.memories.map((m: any) => (
                    <article className="feature-card" key={m.id}>
                      <h3>
                        {m.title || m.id} · v{m.revision}
                      </h3>
                      <Markdown text={m.body || "正文需补读"} />
                    </article>
                  ))}
                  {packet.next_offset !== null && (
                    <button
                      onClick={() =>
                        run(async () =>
                          setPacket(
                            await window.localflow.call("get_memory_context", {
                              project_id: project,
                              ...(issue ? { issue_id: issue } : {}),
                              offset: packet.next_offset,
                            }),
                          ),
                        )
                      }
                    >
                      下一页记忆
                    </button>
                  )}
                  <details>
                    <summary>完整启动包与来源</summary>
                    <pre className="memory-json">
                      {JSON.stringify(packet, null, 2)}
                    </pre>
                  </details>
                </>
              )}
            </>
          )}
          {tab === "sessions" && (
            <>
              <p className="section-note">
                以下是已提交的本地记录，不能据此判断 Agent
                是否仍在运行。突然中断只能恢复最后一次成功检查点。
              </p>
              <input
                aria-label="搜索会话与检查点"
                placeholder="搜索任务、会话或成果"
                value={recordQuery}
                onChange={(e) => {
                  setRecordQuery(e.target.value);
                  setRecordLimit(20);
                }}
              />
              {!bindings.length && (
                <p>
                  暂无会话绑定。在 Agent 中使用 LocalFlow
                  接续项目后会出现在这里。
                </p>
              )}
              {bindings.slice(0, recordLimit).map((b) => (
                <article className="feature-card" key={b.id}>
                  <h3>
                    {b.data.client} ·{" "}
                    {state.issues.find(
                      (i) =>
                        i.id === b.data.issue_id &&
                        i.project_id === b.data.project_id &&
                        !i.deleted_at,
                    )?.key ||
                      (b.data.issue_id
                        ? "目标已移走或删除，需重新绑定"
                        : "项目会话")}
                  </h3>
                  <p>
                    保存状态：
                    {b.data.checkpointed
                      ? "已保存检查点"
                      : "已进入，尚未提交本阶段检查点"}
                  </p>
                  <p className="section-note">
                    会话 {b.data.session_key} · 绑定 v{b.revision} ·{" "}
                    {new Date(b.updated_at).toLocaleString()}
                  </p>
                  {b.data.directory && <p>代码目录：{b.data.directory}</p>}
                </article>
              ))}
              <h2>检查点历史</h2>
              {!checkpoints.length && (
                <p className="section-note">尚无已保存检查点。</p>
              )}
              {checkpoints.slice(0, recordLimit).map((c) => (
                <article className="feature-card" key={c.id}>
                  <h3>
                    {state.issues.find((i) => i.id === c.data.issue_id)?.key ||
                      "项目"}{" "}
                    · {new Date(c.created_at).toLocaleString()}
                  </h3>
                  {Object.entries({
                    current: "当前进展",
                    decisions: "决策与边界",
                    questions: "待解决问题",
                    next: "下一步",
                  }).map(([k, label]) => (
                    <div key={k}>
                      <strong>{label}</strong>
                      <Markdown text={c.data.handoff[k] || "未记录"} />
                    </div>
                  ))}
                  {c.data.artifacts.length > 0 && (
                    <p>成果：{c.data.artifacts.join("；")}</p>
                  )}
                  <details>
                    <summary>保存来源</summary>
                    <p>检查点 {c.id}</p>
                    <p>会话 {c.data.binding_id}</p>
                    <p>上下文指纹 {c.data.context_token}</p>
                  </details>
                </article>
              ))}
            </>
          )}
        </>
      )}
      {tab === "sessions" &&
        (bindings.length > recordLimit || checkpoints.length > recordLimit) && (
          <button onClick={() => setRecordLimit(recordLimit + 20)}>
            显示更多记录
          </button>
        )}
      {editor && (
        <ModalBoundary busy={busy}>
          <form
            className="modal context-editor"
            role="dialog"
            aria-label="节点记忆编辑"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await window.localflow.call("save_memory", {
                  ...(editor.id
                    ? { id: editor.id, revision: editor.revision }
                    : {}),
                  data: {
                    ...editor.data,
                    sources: editor.sources
                      .split("\n")
                      .map((v: string) => v.trim())
                      .filter(Boolean),
                  },
                });
                await refresh();
                setEditor(null);
                setRecovery(null);
                localStorage.removeItem("localflow-memory-draft");
                setNotice("节点记忆已保存，旧版本已保留");
              });
            }}
          >
            <div className="modal-heading">
              <h2>{editor.id ? "编辑节点记忆" : "新增节点记忆"}</h2>
            </div>
            <div className="editor-scroll">
              <p className="section-note">
                所属项目：
                {state.projects.find((p) => p.id === editor.data.project_id)
                  ?.name || "原项目已删除"}{" "}
                · {names[editor.data.scope]}
              </p>
              <label>
                记忆标题
                <input
                  required
                  aria-label="记忆标题"
                  maxLength={200}
                  value={editor.data.title}
                  onChange={(e) => field("title", e.target.value)}
                />
              </label>
              {!editor.id && editor.data.scope !== "project" && (
                <label>
                  记忆节点
                  <select
                    required
                    aria-label="记忆节点"
                    value={editor.data.node_id}
                    onChange={(e) => field("node_id", e.target.value)}
                  >
                    <option value="">请选择节点</option>
                    {(editor.data.scope === "milestone"
                      ? state.milestones
                          .filter(
                            (m) => m.project_id === editor.data.project_id,
                          )
                          .map((m) => ({ id: m.id, title: m.name }))
                      : state.issues
                          .filter(
                            (i) =>
                              i.project_id === editor.data.project_id &&
                              !i.deleted_at,
                          )
                          .map((i) => ({
                            id: i.id,
                            title: i.key + " " + i.title,
                          }))
                    ).map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                正文
                <textarea
                  aria-label="记忆正文"
                  rows={8}
                  value={editor.data.body}
                  onChange={(e) => field("body", e.target.value)}
                />
              </label>
              <div className="context-filters">
                <label>
                  类别
                  <select
                    value={editor.data.category}
                    onChange={(e) => field("category", e.target.value)}
                  >
                    {["fact", "decision", "constraint", "question"].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  确认状态
                  <select
                    aria-label="确认状态"
                    value={editor.data.status}
                    onChange={(e) => field("status", e.target.value)}
                  >
                    {["draft", "confirmed", "deprecated"].map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  复核日期
                  <input
                    type="date"
                    value={editor.data.review_date}
                    onChange={(e) => field("review_date", e.target.value)}
                  />
                </label>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={editor.data.inherit}
                  onChange={(e) => field("inherit", e.target.checked)}
                />
                向下继承到子任务
              </label>
              <label>
                来源（每行一条）
                <textarea
                  aria-label="记忆来源"
                  rows={3}
                  value={editor.sources}
                  onChange={(e) =>
                    setEditor({ ...editor, sources: e.target.value })
                  }
                />
              </label>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setRecovery(editor);
                  setEditor(null);
                }}
              >
                关闭并保留草稿
              </button>
              <button className="primary" disabled={busy} type="submit">
                保存节点记忆
              </button>
            </div>
          </form>
        </ModalBoundary>
      )}
      {history && (
        <ModalBoundary busy={busy}>
          <section
            className="modal context-editor"
            role="dialog"
            aria-label="记忆版本历史"
          >
            <div className="modal-heading">
              <h2>
                {history.data.title} · v{history.version}
              </h2>
              <button onClick={() => setHistory(null)}>关闭历史</button>
            </div>
            <div className="editor-scroll">
              <label>
                查看版本
                <select
                  aria-label="查看记忆版本"
                  value={history.version}
                  onChange={(e) =>
                    run(async () =>
                      setHistory(
                        await window.localflow.call("get_memory", {
                          id: history.id,
                          version: Number(e.target.value),
                        }),
                      ),
                    )
                  }
                >
                  {history.versions.map((v: number) => (
                    <option key={v} value={v}>
                      v{v}
                      {v === history.current_version ? "（当前）" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {names[history.data.status]} · {names[history.data.category]}
              </p>
              <Markdown text={history.data.body} />
              <p>来源：{history.data.sources.join("；") || "未记录"}</p>
            </div>
          </section>
        </ModalBoundary>
      )}
    </div>
  );
}
