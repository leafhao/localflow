import { ModalBoundary } from "./ModalBoundary";
import { useEffect, useState } from "react";
import type { State, Entity } from "../core/model";
import { Markdown, RichEditor } from "./RichContent";
export const contextCategories: Record<string, string> = {
  goal: "共同目标",
  background: "业务背景",
  resource: "资源入口",
  convention: "通用约定",
  decision: "已确认决策",
};
const statusNames: Record<string, string> = {
  draft: "草稿",
  confirmed: "已确认",
  deprecated: "已失效",
};
const blank = () => ({
  title: "",
  category: "background",
  summary: "",
  body: "",
  sources: [] as string[],
  status: "draft",
  review_date: "",
  default_include: false,
});
export function WorkContext({
  state,
  refresh,
  projectId,
  onProject,
}: {
  state: State;
  refresh: () => Promise<void>;
  projectId: string;
  onProject: (id: string) => void;
}) {
  const [tab, setTab] = useState("library"),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("all"),
    [category, setCategory] = useState("all");
  const [editor, setEditor] = useState<{
      id?: string;
      revision?: number;
      data: ReturnType<typeof blank>;
    } | null>(null),
    [sourceText, setSourceText] = useState("");
  const [reference, setReference] = useState<{
    entity?: Entity;
    context_id: string;
    version: number;
    notes: string;
  } | null>(null);
  const [reading, setReading] = useState<any>(null),
    [packet, setPacket] = useState<any>(null),
    [packetIssue, setPacketIssue] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<Entity | null>(null);
  const [draft, setDraft] = useState<any>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("localflow-context-draft") || "null",
      );
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (editor) {
      try {
        localStorage.setItem(
          "localflow-context-draft",
          JSON.stringify({ editor, sourceText }),
        );
      } catch {
        /* 容量不足时保留当前表单 */
      }
    }
  }, [editor, sourceText]);
  useEffect(() => {
    setPacket(null);
    setPacketIssue("");
    setReference(null);
  }, [projectId]);
  const contexts = state.entities.filter((e) => e.kind === "context");
  const refs = state.entities.filter(
    (e) => e.kind === "context_ref" && e.data.project_id === projectId,
  );
  const defaults = contexts.filter(
    (e) =>
      e.data.default_include &&
      e.data.status === "confirmed" &&
      !refs.some((r) => r.data.context_id === e.id),
  );
  const project = state.projects.find((p) => p.id === projectId);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const read = (id: string, version?: number) =>
    void run(async () => {
      setReading(
        await window.localflow.call("get_context", {
          id,
          ...(version ? { version } : {}),
        }),
      );
    });
  const edit = (e?: Entity) => {
    setReading(null);
    setEditor(
      e
        ? { id: e.id, revision: e.revision, data: { ...e.data } }
        : { data: blank() },
    );
    setSourceText(e?.data.sources.join("\n") || "");
  };
  const discard = () => {
    setEditor(null);
    setDraft(null);
    localStorage.removeItem("localflow-context-draft");
  };
  const versions = (e: Entity) =>
    [
      ...state.entities
        .filter(
          (v) => v.kind === "context_version" && v.data.context_id === e.id,
        )
        .map((v) => v.data.version),
      e.revision,
    ].sort((a, b) => b - a);
  const filtered = contexts
    .filter(
      (e) =>
        (status === "all" || e.data.status === status) &&
        (category === "all" || e.data.category === category) &&
        `${e.data.title} ${e.data.summary} ${e.data.body} ${e.data.sources.join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const packetStale =
    packet && state.events.some((e) => e.created_at > packet.generated_at);
  return (
    <div className="advanced-page context-page">
      <div className="section-heading">
        <div>
          <h1>工作上下文</h1>
          <p className="section-note">
            跨项目维护共同背景，让 agent 从同一份依据开始工作。
          </p>
        </div>
        <button className="primary" onClick={() => edit()}>
          ＋ 新建公共资料
        </button>
      </div>
      <div className="context-scope">
        <label>
          项目范围
          <select
            aria-label="上下文项目"
            value={projectId}
            onChange={(e) => onProject(e.target.value)}
          >
            <option value="all">工作公共层 · 新项目起点</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <p className="section-note">
          默认提供的已确认资料会用于新项目；项目引用固定版本，更新需主动选择。草稿不会自动成为共同依据。
        </p>
      </div>
      <div className="view-switch context-tabs">
        {[
          ["library", "公共资料"],
          ["references", "项目引用"],
          ["agent", "Agent 启动包"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <div className="banner error" role="alert">
          {error}
          <button onClick={() => setError("")}>关闭</button>
        </div>
      )}
      {notice && (
        <div className="banner success" role="status">
          {notice}
          <button onClick={() => setNotice("")}>关闭</button>
        </div>
      )}
      {draft && !editor && (
        <div className="banner warning">
          有未保存的公共资料草稿。
          <button
            onClick={() => {
              setEditor(draft.editor);
              setSourceText(draft.sourceText || "");
              setDraft(null);
            }}
          >
            恢复公共资料草稿
          </button>
          <button
            onClick={() => {
              setDraft(null);
              localStorage.removeItem("localflow-context-draft");
            }}
          >
            放弃公共资料草稿
          </button>
        </div>
      )}
      {tab === "library" && (
        <>
          <div className="context-filters">
            <input
              aria-label="搜索公共资料"
              placeholder="搜索标题、内容或来源"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="资料分类筛选"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="all">所有分类</option>
              {Object.entries(contextCategories).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="资料状态筛选"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">所有状态</option>
              {Object.entries(statusNames).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <span className="muted">
              {filtered.length} 条资料 ·{" "}
              {
                contexts.filter(
                  (e) =>
                    e.data.status === "confirmed" && e.data.default_include,
                ).length
              }{" "}
              条默认提供
            </span>
          </div>
          {!contexts.length && (
            <div className="empty compact">
              <h2>先建立共同依据</h2>
              <p>
                从共同目标、业务背景、资源入口或通用约定开始。历史项目材料不会自动变成已确认公共事实。
              </p>
              <button onClick={() => edit()}>创建第一条公共资料</button>
            </div>
          )}
          {contexts.length > 0 && !filtered.length && (
            <p className="section-note">没有匹配资料，请调整搜索或筛选。</p>
          )}
          {filtered.map((e) => (
            <article className="feature-card context-card" key={e.id}>
              <div>
                <div className="context-meta">
                  <span>{contextCategories[e.data.category]}</span>
                  <span className={`context-status ${e.data.status}`}>
                    {statusNames[e.data.status]}
                  </span>
                  <span>v{e.revision}</span>
                  {e.data.default_include && (
                    <span>
                      默认提供
                      {e.data.status !== "confirmed" ? "（确认后生效）" : ""}
                    </span>
                  )}
                </div>
                <h3>
                  <button
                    className="context-card-open"
                    aria-label={`查看 ${e.data.title}`}
                    onClick={() => read(e.id)}
                  >
                    {e.data.title}
                    <span aria-hidden="true">↗</span>
                  </button>
                </h3>
                <p>{e.data.summary || "暂无摘要，打开查看正文。"}</p>
                <small>
                  更新：{new Date(e.updated_at).toLocaleString("zh-CN")} · 来源{" "}
                  {e.data.sources.length} 项 ·{" "}
                  {
                    state.entities.filter(
                      (r) =>
                        r.kind === "context_ref" && r.data.context_id === e.id,
                    ).length
                  }{" "}
                  个项目固定引用
                  {e.data.review_date
                    ? ` · 复核日期 ${e.data.review_date}`
                    : ""}
                </small>
              </div>
              <div className="row-actions">
                <button
                  aria-label={`编辑 ${e.data.title}`}
                  onClick={() => edit(e)}
                >
                  编辑
                </button>
                <button
                  aria-label={`删除 ${e.data.title}`}
                  disabled={state.entities.some(
                    (r) =>
                      r.kind === "context_ref" && r.data.context_id === e.id,
                  )}
                  title="有项目引用时，请标记失效或先移除引用"
                  onClick={() => setDeleting(e)}
                >
                  删除
                </button>
                {project && !refs.some((r) => r.data.context_id === e.id) && (
                  <button
                    onClick={() => {
                      setReference({
                        context_id: e.id,
                        version: e.revision,
                        notes: "",
                      });
                      setTab("references");
                    }}
                  >
                    引用到本项目
                  </button>
                )}
              </div>
            </article>
          ))}
        </>
      )}
      {tab === "references" && (
        <>
          {!project ? (
            <div className="empty compact">
              先选择项目，即可固定引用版本和补充项目例外。
            </div>
          ) : (
            <>
              <div className="section-heading">
                <h2>{project.name} · 固定引用</h2>
                <button
                  disabled={!contexts.length}
                  onClick={() => {
                    const e = contexts.find(
                      (e) => !refs.some((r) => r.data.context_id === e.id),
                    );
                    if (e)
                      setReference({
                        context_id: e.id,
                        version: e.revision,
                        notes: "",
                      });
                    else setNotice("本项目已引用所有公共资料");
                  }}
                >
                  ＋ 添加项目引用
                </button>
              </div>
              {!refs.length && (
                <p className="section-note">
                  尚未固定版本；下面的通用资料跟随最新已确认版本。需要稳定实验依据时，为相关条目添加固定引用。
                </p>
              )}
              {refs.map((ref) => {
                const e = contexts.find((c) => c.id === ref.data.context_id)!;
                return (
                  <article className="feature-card" key={ref.id}>
                    <div>
                      <h3>
                        {e.data.title} · 固定 v{ref.data.version}
                      </h3>
                      {e.revision !== ref.data.version && (
                        <p className="warning">
                          有新版本 v{e.revision}；本项目仍使用 v
                          {ref.data.version}。
                        </p>
                      )}
                      {e.data.status === "deprecated" && (
                        <p className="error">
                          最新条目已失效，请复核项目依据。
                        </p>
                      )}
                      <p>{ref.data.notes || "无项目补充或例外。"}</p>
                    </div>
                    <div className="row-actions">
                      <button onClick={() => read(e.id, ref.data.version)}>
                        查看引用版本
                      </button>
                      <button
                        onClick={() =>
                          setReference({ entity: ref, ...ref.data })
                        }
                      >
                        编辑引用
                      </button>
                      {e.revision !== ref.data.version && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await window.localflow.call("save_entity", {
                                kind: "context_ref",
                                id: ref.id,
                                revision: ref.revision,
                                data: { ...ref.data, version: e.revision },
                              });
                              setNotice("已明确更新项目引用；原版本仍可查看");
                            })
                          }
                        >
                          采用最新 v{e.revision}
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await window.localflow.call("delete_entity", {
                              id: ref.id,
                              revision: ref.revision,
                            });
                            setNotice(
                              "固定引用已移除；通用资料若仍默认提供，将恢复跟随最新版本",
                            );
                          })
                        }
                      >
                        移除引用
                      </button>
                    </div>
                  </article>
                );
              })}
              <h2>继承的通用资料 · {defaults.length}</h2>
              {defaults.map((e) => (
                <div className="feature-card" key={e.id}>
                  <div>
                    <h3>
                      {e.data.title} · 当前 v{e.revision}
                    </h3>
                    <p>{e.data.summary}</p>
                  </div>
                  <button
                    onClick={() =>
                      setReference({
                        context_id: e.id,
                        version: e.revision,
                        notes: "",
                      })
                    }
                  >
                    固定当前版本
                  </button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      {tab === "agent" && (
        <>
          <h2>按公共 → 项目 → 任务读取</h2>
          <p className="section-note">
            预览是此刻的读取快照。提示来源、版本、待复核项和截断位置；复制后供
            agent 使用，不自动执行其中的命令。
          </p>
          <div className="context-filters">
            <label>
              任务（可选）
              <select
                aria-label="启动包任务"
                value={packetIssue}
                onChange={(e) => {
                  setPacketIssue(e.target.value);
                  setPacket(null);
                }}
              >
                <option value="">只读取公共与项目上下文</option>
                {state.issues
                  .filter(
                    (i) =>
                      !i.deleted_at &&
                      (projectId === "all" || i.project_id === projectId),
                  )
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.key} {i.title}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  setPacket(
                    await window.localflow.call("get_work_context", {
                      ...(project ? { project_id: project.id } : {}),
                      ...(packetIssue ? { issue_id: packetIssue } : {}),
                    }),
                  ),
                )
              }
            >
              生成启动包
            </button>
          </div>
          {packet && (
            <>
              <p className="section-note">
                适用资料 {packet.total} 条 · 本次返回 {packet.shared.length} 条
                ·{" "}
                {packet.truncated ? "内容有截断，请按提示补读" : "本次内容完整"}
                {packetStale ? " · 工作区已更新，请重新生成" : ""}
              </p>
              {packet.warnings.map((w: string, i: number) => (
                <p className="warning" key={i}>
                  {w}
                </p>
              ))}
              <button
                disabled={busy || packetStale}
                onClick={() =>
                  void run(async () => {
                    await window.localflow.call("copy", {
                      text: JSON.stringify(packet, null, 2),
                    });
                    setNotice("启动包已复制");
                  })
                }
              >
                复制启动包
              </button>
              <details className="context-packet" open>
                <summary>启动包 JSON</summary>
                <pre>{JSON.stringify(packet, null, 2)}</pre>
              </details>
            </>
          )}
        </>
      )}
      {editor && (
        <ModalBoundary busy={busy}>
          <form
            className="modal context-editor"
            role="dialog"
            aria-label="公共资料编辑"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await window.localflow.call("save_entity", {
                  kind: "context",
                  ...(editor.id
                    ? { id: editor.id, revision: editor.revision }
                    : {}),
                  data: {
                    ...editor.data,
                    sources: sourceText
                      .split("\n")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                });
                discard();
                setNotice("公共资料已保存；已固定的项目版本保持不变");
              });
            }}
          >
            <div className="modal-heading">
              <h2>{editor.id ? "编辑公共资料" : "新建公共资料"}</h2>
              <button type="button" onClick={discard}>
                放弃并关闭
              </button>
            </div>
            <div className="editor-scroll">
              <label>
                资料标题
                <input
                  autoFocus
                  aria-label="资料标题"
                  required
                  value={editor.data.title}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      data: { ...editor.data, title: e.target.value },
                    })
                  }
                />
              </label>
              <div className="field-grid">
                <label>
                  分类
                  <select
                    aria-label="资料分类"
                    value={editor.data.category}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        data: { ...editor.data, category: e.target.value },
                      })
                    }
                  >
                    {Object.entries(contextCategories).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  确认状态
                  <select
                    aria-label="资料确认状态"
                    value={editor.data.status}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        data: { ...editor.data, status: e.target.value },
                      })
                    }
                  >
                    {Object.entries(statusNames).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                摘要
                <textarea
                  aria-label="资料摘要"
                  rows={2}
                  value={editor.data.summary}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      data: { ...editor.data, summary: e.target.value },
                    })
                  }
                />
              </label>
              <RichEditor
                label="公共资料正文"
                value={editor.data.body}
                onChange={(body) =>
                  setEditor({ ...editor, data: { ...editor.data, body } })
                }
              />
              <label>
                来源 · 每行一个链接或文件位置
                <textarea
                  aria-label="资料来源"
                  rows={3}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                />
              </label>
              <label>
                下次复核日期
                <input
                  aria-label="资料复核日期"
                  type="date"
                  value={editor.data.review_date}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      data: { ...editor.data, review_date: e.target.value },
                    })
                  }
                />
              </label>
              <label className="check-row">
                <input
                  aria-label="默认提供给所有项目"
                  type="checkbox"
                  checked={editor.data.default_include}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      data: {
                        ...editor.data,
                        default_include: e.target.checked,
                      },
                    })
                  }
                />
                默认提供给所有项目（仅已确认状态生效）
              </label>
              {error && (
                <div className="error" role="alert">
                  {error}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <span>
                保存会产生新版本，原有项目固定引用不会自动变化。草稿自动保存在本机。
              </span>
              <button className="primary" disabled={busy}>
                保存公共资料
              </button>
            </div>
          </form>
        </ModalBoundary>
      )}
      {reading && (
        <ModalBoundary busy={busy}>
          <div className="modal" role="dialog" aria-label="公共资料详情">
            <div className="modal-heading">
              <h2>{reading.data.title}</h2>
              <button onClick={() => setReading(null)}>关闭资料</button>
            </div>
            <div className="editor-scroll">
              <div className="row-actions">
                <label>
                  版本
                  <select
                    aria-label="资料历史版本"
                    value={reading.version}
                    onChange={(e) => read(reading.id, Number(e.target.value))}
                  >
                    {reading.versions.map((v: number) => (
                      <option key={v} value={v}>
                        v{v}
                        {v === reading.current_version ? " · 当前" : " · 历史"}
                      </option>
                    ))}
                  </select>
                </label>
                <span>
                  {statusNames[reading.data.status]} ·{" "}
                  {contextCategories[reading.data.category]}
                </span>
                <button
                  onClick={() =>
                    edit(contexts.find((e) => e.id === reading.id))
                  }
                >
                  编辑最新版本
                </button>
              </div>
              {reading.version !== reading.current_version && (
                <p className="warning">
                  正在查看固定的历史内容，当前最新为 v{reading.current_version}
                  。
                </p>
              )}
              <p>{reading.data.summary}</p>
              <Markdown text={reading.data.body} />
              <h3>来源</h3>
              {reading.data.sources.map((s: string, i: number) => (
                <div className="attachment-row" key={i}>
                  <span>{s}</span>
                  {/^https?:\/\//.test(s) && (
                    <button
                      onClick={() =>
                        void run(async () => {
                          await window.localflow.call("open_link", { url: s });
                        })
                      }
                    >
                      打开来源
                    </button>
                  )}
                  <button
                    onClick={() =>
                      void run(async () => {
                        await window.localflow.call("copy", { text: s });
                        setNotice("来源位置已复制");
                      })
                    }
                  >
                    复制位置
                  </button>
                </div>
              ))}
              <p className="section-note">
                复核日期：{reading.data.review_date || "未设置"}
              </p>
            </div>
          </div>
        </ModalBoundary>
      )}
      {deleting && (
        <ModalBoundary busy={busy}>
          <div className="modal small" role="dialog" aria-label="删除公共资料">
            <h2>删除公共资料</h2>
            <p>
              将删除“{deleting.data.title}
              ”及其历史版本。工作区的“撤销”可恢复此次删除。
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="row-actions">
              <button onClick={() => setDeleting(null)}>取消删除</button>
              <button
                className="danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await window.localflow.call("delete_entity", {
                      id: deleting.id,
                      revision: deleting.revision,
                    });
                    setDeleting(null);
                    setNotice("公共资料已删除，可在工作区撤销");
                  })
                }
              >
                确认删除资料
              </button>
            </div>
          </div>
        </ModalBoundary>
      )}
      {reference && project && (
        <ModalBoundary busy={busy}>
          <form
            className="modal small"
            role="dialog"
            aria-label="项目引用编辑"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await window.localflow.call("save_entity", {
                  kind: "context_ref",
                  ...(reference.entity
                    ? {
                        id: reference.entity.id,
                        revision: reference.entity.revision,
                      }
                    : {}),
                  data: {
                    project_id: project.id,
                    context_id: reference.context_id,
                    version: reference.version,
                    notes: reference.notes,
                  },
                });
                setReference(null);
                setNotice("项目已固定引用指定版本");
              });
            }}
          >
            <h2>项目引用 · {project.name}</h2>
            <label>
              公共资料
              <select
                aria-label="引用资料"
                disabled={!!reference.entity}
                value={reference.context_id}
                onChange={(e) => {
                  const item = contexts.find((c) => c.id === e.target.value)!;
                  setReference({
                    ...reference,
                    context_id: item.id,
                    version: item.revision,
                  });
                }}
              >
                {contexts
                  .filter(
                    (c) =>
                      reference.entity?.data.context_id === c.id ||
                      !refs.some((r) => r.data.context_id === c.id),
                  )
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.data.title}（{statusNames[c.data.status]}）
                    </option>
                  ))}
              </select>
            </label>
            <label>
              固定版本
              <select
                aria-label="引用版本"
                value={reference.version}
                onChange={(e) =>
                  setReference({
                    ...reference,
                    version: Number(e.target.value),
                  })
                }
              >
                {versions(
                  contexts.find((c) => c.id === reference.context_id)!,
                ).map((v) => (
                  <option key={v} value={v}>
                    v{v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              本项目补充或例外
              <textarea
                aria-label="项目补充或例外"
                rows={4}
                value={reference.notes}
                onChange={(e) =>
                  setReference({ ...reference, notes: e.target.value })
                }
              />
            </label>
            <p className="section-note">
              项目补充保存在引用上，不改写公共正文；有冲突时需要核对，不能静默替换。
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="row-actions">
              <button type="button" onClick={() => setReference(null)}>
                取消引用编辑
              </button>
              <button className="primary" disabled={busy}>
                保存项目引用
              </button>
            </div>
          </form>
        </ModalBoundary>
      )}
    </div>
  );
}
