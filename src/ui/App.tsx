import { useEffect, useMemo, useState } from "react";
import {
  statuses,
  statusNames,
  type State,
  type Issue,
  type IssueInput,
  type Project,
  type Operation,
} from "../core/model";
declare global {
  interface Window {
    localflow: {
      call: (
        operation: Operation | "backup" | "export" | "import",
        input?: unknown,
      ) => Promise<any>;
    };
  }
}
const priorities = ["紧急", "高", "普通", "低"];
const newIssue = (project_id: string): IssueInput => ({
  project_id,
  title: "",
  description: "",
  status: "todo",
  priority: 2,
  labels: [],
  due_date: "",
  parent_id: null,
  milestone_id: null,
  blocked_by: [],
  checks: [],
  handoff: { current: "", decisions: "", questions: "", next: "" },
  archived: false,
});
const dateLabel = (value: string) =>
  new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const localDay = () => new Date().toLocaleDateString("en-CA");
const isClosed = (i: Issue) => ["done", "cancelled"].includes(i.status);
export function App() {
  const [state, setState] = useState<State | null>(null),
    [projectId, setProjectId] = useState("all"),
    [view, setView] = useState("board"),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [archived, setArchived] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<{
      task: Issue | null;
      draft: IssueInput;
    } | null>(null),
    [tab, setTab] = useState("detail"),
    [busy, setBusy] = useState(false),
    [comment, setComment] = useState(""),
    [labelText, setLabelText] = useState("");
  const [projectForm, setProjectForm] = useState<{
    id?: string;
    name: string;
    prefix: string;
    description: string;
    color: string;
  } | null>(null);
  const [milestoneForm, setMilestoneForm] = useState<{
    project_id: string;
    name: string;
    due_date: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<{
    id: string;
    name: string;
    prefix: string;
    token: string;
    issues: number;
    milestones: number;
    comments: number;
  } | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const refresh = async () => {
    try {
      setState(await window.localflow.call("state"));
    } catch (e) {
      setError(String(e));
    }
  };
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("search")?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const project = state?.projects.find((p) => p.id === projectId);
  const tasks = useMemo(
    () =>
      state?.issues
        .filter(
          (t) =>
            (projectId === "all" || t.project_id === projectId) &&
            t.archived === archived &&
            (status === "all" || t.status === status) &&
            `${t.key} ${t.title} ${t.description} ${t.labels.join(" ")}`
              .toLowerCase()
              .includes(search.toLowerCase()),
        )
        .sort(
          (a, b) =>
            a.priority - b.priority || b.updated_at.localeCompare(a.updated_at),
        ) || [],
    [state, projectId, status, search, archived],
  );
  const active =
    state?.issues.filter(
      (i) => !i.archived && (projectId === "all" || i.project_id === projectId),
    ) || [];
  const blocked = (task: Issue) =>
    task.blocked_by.filter((id) => {
      const t = state?.issues.find((i) => i.id === id);
      return t && !isClosed(t);
    }).length;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const openTask = (task: Issue) => {
    const { id, key, revision, created_at, updated_at, ...draft } = task;
    setEditor({ task, draft: structuredClone(draft) });
    setTab("detail");
    setComment("");
    setLabelText(task.labels.join(", "));
    setError("");
  };
  const createTask = () => {
    const id = project?.id || state?.projects[0]?.id;
    if (!id) {
      setProjectForm({
        name: "",
        prefix: "PROJ",
        description: "",
        color: "#8580f9",
      });
      return;
    }
    setEditor({ task: null, draft: newIssue(id) });
    setLabelText("");
    setTab("detail");
    setError("");
  };
  const patch = (value: Partial<IssueInput>) =>
    setEditor((e) => (e ? { ...e, draft: { ...e.draft, ...value } } : null));
  const save = () =>
    run(async () => {
      if (!editor) return;
      const draft = {
        ...editor.draft,
        labels: [
          ...new Set(
            labelText
              .split(/[,，]/)
              .map((l) => l.trim())
              .filter(Boolean),
          ),
        ],
      };
      if (editor.task)
        await window.localflow.call("update_issue", {
          id: editor.task.id,
          revision: editor.task.revision,
          patch: draft,
        });
      else await window.localflow.call("create_issue", draft);
      setEditor(null);
      setNotice("任务已保存到本机");
    });
  const move = (task: Issue, next: string) =>
    run(async () => {
      await window.localflow.call("update_issue", {
        id: task.id,
        revision: task.revision,
        patch: { status: next },
      });
    });
  if (!state)
    return (
      <main className="loading">
        <div className="brand-icon">L</div>
        <h2>LocalFlow</h2>
        <p>正在打开本地工作区…</p>
        {error && <p className="error">{error}</p>}
      </main>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">L</div>
          <div>
            <strong>LocalFlow</strong>
            <span>个人项目工作区</span>
          </div>
          <small>本地</small>
        </div>
        <div className="nav-label">工作区</div>
        <button
          className={`nav-item ${projectId === "all" ? "selected" : ""}`}
          onClick={() => setProjectId("all")}
        >
          <span className="nav-symbol">▦</span>所有项目
          <span className="count">
            {state.issues.filter((i) => !i.archived && !isClosed(i)).length}
          </span>
        </button>
        <div className="nav-label project-label">
          项目
          <button
            aria-label="新建项目"
            onClick={() =>
              setProjectForm({
                name: "",
                prefix: "PROJ",
                description: "",
                color: "#8580f9",
              })
            }
          >
            ＋
          </button>
        </div>
        {state.projects.map((p) => (
          <button
            key={p.id}
            className={`nav-item ${projectId === p.id ? "selected" : ""}`}
            onClick={() => setProjectId(p.id)}
          >
            <span className="project-dot" style={{ background: p.color }} />
            {p.name}
            <span className="count">
              {
                state.issues.filter(
                  (i) => i.project_id === p.id && !i.archived && !isClosed(i),
                ).length
              }
            </span>
          </button>
        ))}
        {!state.projects.length && (
          <p className="sidebar-hint">
            创建第一个项目，
            <br />
            把计划变成可跟进的任务。
          </p>
        )}
        <div className="sidebar-bottom">
          <div className="offline">
            <i />
            离线工作区<span>仅本机</span>
          </div>
          <button
            onClick={() =>
              void run(async () => {
                const p = await window.localflow.call("backup");
                setNotice(`备份已保存：${p}`);
              })
            }
          >
            备份数据
          </button>
          <button
            onClick={() =>
              void run(async () => {
                const p = await window.localflow.call("export");
                if (p) setNotice(`已导出：${p}`);
              })
            }
          >
            导出 JSON
          </button>
          {!state.projects.length && (
            <button
              onClick={() =>
                void run(async () => {
                  const result = await window.localflow.call("import");
                  if (result) setNotice(result);
                })
              }
            >
              导入工作区
            </button>
          )}
          <p title={state.dataDir}>{state.dataDir}</p>
          <span className="version">v0.1.1 · 数据保存在这台电脑</span>
        </div>
      </aside>
      <main className="workspace">
        <header>
          <div className="breadcrumb">
            工作区 <span>/</span> {project?.name || "所有项目"}
          </div>
          <div className="header-right">
            <span className="local-badge">
              <i /> 本地已连接
            </span>
            <button onClick={createTask} className="primary">
              ＋ 新建任务
            </button>
          </div>
        </header>
        <section className="page-title">
          <div>
            <div className="eyebrow">PROJECT OVERVIEW</div>
            <h1>{project?.name || "项目总览"}</h1>
            <p>
              {project?.description || "从计划、执行到验收，每一步都有记录。"}
            </p>
          </div>
          {project && (
            <button
              onClick={() =>
                setProjectForm({
                  id: project.id,
                  name: project.name,
                  prefix: project.prefix,
                  description: project.description,
                  color: project.color,
                })
              }
            >
              项目设置
            </button>
          )}
        </section>
        <section className="metrics">
          {[
            ["未完成", active.filter((i) => !isClosed(i)).length, "保持关注"],
            [
              "进行中",
              active.filter((i) => i.status === "in_progress").length,
              "正在推进",
            ],
            [
              "待验收",
              active.filter((i) => i.status === "review").length,
              "等待确认",
            ],
            [
              "已完成",
              active.filter((i) => i.status === "done").length,
              "交付有据",
            ],
          ].map(([name, count, hint], i) => (
            <div className="metric" key={name}>
              <span>
                <i className={`metric-dot dot-${i}`} />
                {name}
              </span>
              <strong>{count}</strong>
              <small>{hint}</small>
            </div>
          ))}
        </section>
        <div className="toolbar">
          <div className="view-switch">
            {[
              ["board", "▥ 看板"],
              ["list", "☷ 列表"],
              ["milestones", "◈ 里程碑"],
            ].map(([key, label]) => (
              <button
                className={view === key ? "active" : ""}
                key={key}
                onClick={() => setView(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="filters">
            <input
              id="search"
              aria-label="搜索任务"
              placeholder="搜索任务…  ⌘K"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="状态筛选"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">所有状态</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {statusNames[s]}
                </option>
              ))}
            </select>
            <label className="archive-filter">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
              />
              归档
            </label>
          </div>
        </div>
        {state.backupWarning && (
          <div className="banner error">{state.backupWarning}</div>
        )}
        {error && !projectForm && !deleting && !editor && !milestoneForm && (
          <div role="alert" className="banner error">
            {error}
            <button onClick={() => setError("")}>关闭</button>
          </div>
        )}
        {notice && (
          <div role="status" className="banner success">
            {notice}
          </div>
        )}
        {!state.projects.length ? (
          <section className="empty">
            <div className="empty-art">▦</div>
            <h2>给下一个计划，一个独立的项目</h2>
            <p>任务、里程碑、验收标准与执行记录，全部留在本机。</p>
            <button
              className="primary"
              onClick={() =>
                setProjectForm({
                  name: "",
                  prefix: "PROJ",
                  description: "",
                  color: "#8580f9",
                })
              }
            >
              创建第一个项目
            </button>
          </section>
        ) : view === "board" ? (
          <div className="board">
            {statuses.map((s) => (
              <section
                className="board-column"
                key={s}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const t = state.issues.find(
                    (i) => i.id === e.dataTransfer.getData("text/plain"),
                  );
                  if (t) void move(t, s);
                }}
              >
                <div className="column-header">
                  <span>
                    <i className={`status-dot ${s}`} />
                    {statusNames[s]}{" "}
                    <small>{tasks.filter((i) => i.status === s).length}</small>
                  </span>
                  <button
                    aria-label={`新建${statusNames[s]}任务`}
                    onClick={() => {
                      createTask();
                      setEditor((e) =>
                        e ? { ...e, draft: { ...e.draft, status: s } } : e,
                      );
                    }}
                  >
                    ＋
                  </button>
                </div>
                <div className="column-cards">
                  {tasks
                    .filter((t) => t.status === s)
                    .map((t) => (
                      <article
                        tabIndex={0}
                        role="button"
                        aria-label={`${t.key} ${t.title}`}
                        draggable
                        key={t.id}
                        className="task-card"
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text/plain", t.id)
                        }
                        onClick={() => openTask(t)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") openTask(t);
                        }}
                      >
                        <div className="card-top">
                          <span>{t.key}</span>
                          <span className={`priority p-${t.priority}`}>
                            {priorities[t.priority]}
                          </span>
                        </div>
                        <h3>{t.title}</h3>
                        {projectId === "all" && (
                          <div className="card-project">
                            {
                              state.projects.find((p) => p.id === t.project_id)
                                ?.name
                            }
                          </div>
                        )}
                        <div className="tags">
                          {t.labels.map((l) => (
                            <span key={l}>{l}</span>
                          ))}
                        </div>
                        <div className="card-bottom">
                          {t.checks.length > 0 && (
                            <span>
                              ☑ {t.checks.filter((c) => c.done).length}/
                              {t.checks.length}
                            </span>
                          )}
                          {blocked(t) > 0 && (
                            <span className="blocked">阻塞 {blocked(t)}</span>
                          )}
                          {t.due_date && (
                            <span
                              className={
                                !isClosed(t) && t.due_date < localDay()
                                  ? "overdue"
                                  : ""
                              }
                            >
                              {t.due_date.slice(5)}
                            </span>
                          )}
                          {t.parent_id && <span>子任务</span>}
                        </div>
                      </article>
                    ))}
                  {!tasks.some((i) => i.status === s) && (
                    <div className="column-empty">暂无任务</div>
                  )}
                </div>
              </section>
            ))}
          </div>
        ) : view === "list" ? (
          <div className="task-list">
            <div className="list-head">
              <span>任务</span>
              <span>状态</span>
              <span>优先级</span>
              <span>截止日期</span>
            </div>
            {tasks.map((t) => (
              <button
                key={t.id}
                className="list-row"
                onClick={() => openTask(t)}
              >
                <span>
                  <small>{t.key}</small>
                  {t.title}
                  {blocked(t) > 0 && <em>阻塞</em>}
                </span>
                <span>
                  <i className={`status-dot ${t.status}`} />
                  {statusNames[t.status]}
                </span>
                <span>{priorities[t.priority]}</span>
                <span
                  className={
                    !isClosed(t) && t.due_date && t.due_date < localDay()
                      ? "overdue"
                      : ""
                  }
                >
                  {t.due_date || "—"}
                </span>
              </button>
            ))}
            {!tasks.length && (
              <div className="empty compact">没有符合筛选条件的任务</div>
            )}
          </div>
        ) : (
          <section className="milestones">
            <div className="section-heading">
              <h2>里程碑进度</h2>
              <button
                onClick={() =>
                  setMilestoneForm({
                    project_id: project?.id || state.projects[0].id,
                    name: "",
                    due_date: "",
                  })
                }
              >
                ＋ 新建里程碑
              </button>
            </div>
            {state.milestones
              .filter((m) => projectId === "all" || m.project_id === projectId)
              .map((m) => {
                const items = state.issues.filter(
                    (i) => i.milestone_id === m.id && !i.archived,
                  ),
                  done = items.filter(isClosed).length;
                return (
                  <article key={m.id} className="milestone-card">
                    <div>
                      <span className="eyebrow">
                        {
                          state.projects.find((p) => p.id === m.project_id)
                            ?.name
                        }
                      </span>
                      <h3>{m.name}</h3>
                      <p>
                        {m.due_date
                          ? `目标日期 ${m.due_date}`
                          : "未设置目标日期"}
                      </p>
                    </div>
                    <div>
                      <strong>
                        {done} / {items.length}
                      </strong>
                      <div className="progress-track">
                        <i
                          style={{
                            width: `${items.length ? (done / items.length) * 100 : 0}%`,
                          }}
                        />
                      </div>
                      <small>已关闭任务（含取消）</small>
                    </div>
                  </article>
                );
              })}
            {!state.milestones.some(
              (m) => projectId === "all" || m.project_id === projectId,
            ) && (
              <div className="empty compact">
                用里程碑为一组任务设定交付目标。
              </div>
            )}
          </section>
        )}
        <footer>
          <span>
            {tasks.length} 个任务 · {archived ? "归档" : "活跃"}视图
          </span>
          <span>本地持久化 · 无云端同步</span>
        </footer>
      </main>
      {projectForm && (
        <div className="modal-shade">
          <form
            className="modal small"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { id, ...p } = projectForm;
                const result = await window.localflow.call(
                  id ? "update_project" : "create_project",
                  id ? { id, project: p } : p,
                );
                setProjectId(result.id);
                setProjectForm(null);
              });
            }}
          >
            <div className="modal-heading">
              <h2>{projectForm.id ? "项目设置" : "新建项目"}</h2>
              <button type="button" onClick={() => setProjectForm(null)}>
                关闭
              </button>
            </div>
            <label>
              项目名称
              <input
                autoFocus
                required
                maxLength={120}
                value={projectForm.name}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, name: e.target.value })
                }
              />
            </label>
            <label>
              任务编号前缀
              <input
                aria-label="任务编号前缀"
                required
                pattern="[A-Z][A-Z0-9]{1,9}"
                readOnly={!!projectForm.id}
                value={projectForm.prefix}
                onChange={(e) =>
                  setProjectForm({
                    ...projectForm,
                    prefix: e.target.value.toUpperCase(),
                  })
                }
              />
              <small>2–10 位大写字母或数字，创建后固定</small>
            </label>
            <label>
              项目背景与目标
              <textarea
                aria-label="项目背景与目标"
                rows={5}
                value={projectForm.description}
                onChange={(e) =>
                  setProjectForm({
                    ...projectForm,
                    description: e.target.value,
                  })
                }
              />
            </label>
            <label>
              项目颜色
              <input
                type="color"
                value={projectForm.color}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, color: e.target.value })
                }
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy}>
              保存项目
            </button>
            {projectForm.id && (
              <div className="danger-zone">
                <h3>删除项目</h3>
                <p>
                  删除项目及其全部任务、里程碑和评论。删除前自动保存恢复快照。
                </p>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    const target = state.projects.find(
                      (p) => p.id === projectForm.id,
                    );
                    if (!target) return;
                    const issues = state.issues.filter(
                      (i) => i.project_id === target.id,
                    );
                    const ids = new Set(issues.map((i) => i.id));
                    setDeleting({
                      id: target.id,
                      name: target.name,
                      prefix: target.prefix,
                      token: state.projectDeleteTokens[target.id],
                      issues: issues.length,
                      milestones: state.milestones.filter(
                        (m) => m.project_id === target.id,
                      ).length,
                      comments: state.comments.filter((c) =>
                        ids.has(c.issue_id),
                      ).length,
                    });
                    setDeleteName("");
                    setProjectForm(null);
                    setError("");
                  }}
                >
                  删除项目…
                </button>
              </div>
            )}
          </form>
        </div>
      )}
      {deleting && (
        <div className="modal-shade">
          <form
            className="modal small"
            role="dialog"
            aria-label="删除项目确认"
            onSubmit={(e) => {
              e.preventDefault();
              if (deleteName !== deleting.name || busy) return;
              void run(async () => {
                const result = await window.localflow.call("delete_project", {
                  id: deleting.id,
                  confirm_name: deleteName,
                  token: deleting.token,
                });
                setDeleting(null);
                setProjectId("all");
                setStatus("all");
                setSearch("");
                setArchived(false);
                setNotice(
                  `已删除项目「${result.name}」。恢复快照：${result.recoveryPath}`,
                );
              });
            }}
          >
            <div className="modal-heading">
              <h2>删除项目「{deleting.name}」</h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeleting(null);
                  setError("");
                }}
              >
                取消
              </button>
            </div>
            <p className="delete-description">
              将永久删除项目 <strong>{deleting.prefix}</strong>，以及{" "}
              {deleting.issues} 个任务（含归档）、{deleting.milestones}{" "}
              个里程碑、{deleting.comments}{" "}
              条评论和任务活动记录。其他项目不受影响。
            </p>
            <p className="section-note">
              删除前会保存整个工作区的 JSON
              恢复快照。恢复时需要使用独立空工作区。
            </p>
            <label>
              输入项目名称以确认
              <input
                autoFocus
                aria-label="输入项目名称以确认"
                value={deleteName}
                onChange={(e) => setDeleteName(e.target.value)}
                placeholder={deleting.name}
              />
            </label>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="danger"
              disabled={busy || deleteName !== deleting.name}
            >
              {busy ? "正在删除…" : "永久删除项目"}
            </button>
          </form>
        </div>
      )}
      {milestoneForm && (
        <div className="modal-shade">
          <form
            className="modal small"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await window.localflow.call("create_milestone", milestoneForm);
                setMilestoneForm(null);
              });
            }}
          >
            <div className="modal-heading">
              <h2>新建里程碑</h2>
              <button type="button" onClick={() => setMilestoneForm(null)}>
                关闭
              </button>
            </div>
            <label>
              所属项目
              <select
                aria-label="所属项目"
                value={milestoneForm.project_id}
                onChange={(e) =>
                  setMilestoneForm({
                    ...milestoneForm,
                    project_id: e.target.value,
                  })
                }
              >
                {state.projects.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              名称
              <input
                autoFocus
                required
                value={milestoneForm.name}
                onChange={(e) =>
                  setMilestoneForm({ ...milestoneForm, name: e.target.value })
                }
              />
            </label>
            <label>
              目标日期
              <input
                type="date"
                value={milestoneForm.due_date}
                onChange={(e) =>
                  setMilestoneForm({
                    ...milestoneForm,
                    due_date: e.target.value,
                  })
                }
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy}>
              创建里程碑
            </button>
          </form>
        </div>
      )}
      {editor && (
        <div className="modal-shade">
          <section
            className="modal task-modal"
            role="dialog"
            aria-label="任务详情"
          >
            <div className="modal-heading">
              <div>
                <span className="eyebrow">
                  {editor.task?.key || "NEW ISSUE"}
                </span>
                <h2>{editor.task ? "任务详情" : "新建任务"}</h2>
              </div>
              <button onClick={() => setEditor(null)}>放弃并关闭</button>
            </div>
            <div className="editor-tabs">
              {[
                ["detail", "任务与验收"],
                ["handoff", "续接记录"],
                ["activity", "评论与活动"],
              ].map(([key, label]) => (
                <button
                  className={tab === key ? "active" : ""}
                  key={key}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="editor-scroll">
              {editor.task &&
                state.issues.find((i) => i.id === editor.task!.id)?.revision !==
                  editor.task.revision && (
                  <div className="banner warning">
                    此任务已有新版本，你的编辑尚未覆盖。
                    <button
                      onClick={() => {
                        const current = state.issues.find(
                          (i) => i.id === editor.task!.id,
                        );
                        if (current) openTask(current);
                      }}
                    >
                      放弃编辑并加载新版本
                    </button>
                  </div>
                )}
              {tab === "detail" ? (
                <>
                  <label>
                    任务标题
                    <input
                      className="title-input"
                      aria-label="任务标题"
                      autoFocus
                      maxLength={300}
                      value={editor.draft.title}
                      onChange={(e) => patch({ title: e.target.value })}
                      placeholder="这项任务要交付什么？"
                    />
                  </label>
                  <div className="field-grid">
                    <label>
                      项目
                      <select
                        aria-label="项目"
                        disabled={!!editor.task}
                        value={editor.draft.project_id}
                        onChange={(e) =>
                          patch({
                            project_id: e.target.value,
                            parent_id: null,
                            milestone_id: null,
                            blocked_by: [],
                          })
                        }
                      >
                        {state.projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      状态
                      <select
                        aria-label="状态"
                        value={editor.draft.status}
                        onChange={(e) =>
                          patch({
                            status: e.target.value as IssueInput["status"],
                          })
                        }
                      >
                        {statuses.map((s) => (
                          <option key={s} value={s}>
                            {statusNames[s]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      优先级
                      <select
                        aria-label="优先级"
                        value={editor.draft.priority}
                        onChange={(e) =>
                          patch({ priority: Number(e.target.value) })
                        }
                      >
                        {priorities.map((p, i) => (
                          <option key={i} value={i}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      截止日期
                      <input
                        type="date"
                        value={editor.draft.due_date}
                        onChange={(e) => patch({ due_date: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    描述与成果位置
                    <textarea
                      aria-label="描述与成果位置"
                      rows={5}
                      value={editor.draft.description}
                      onChange={(e) => patch({ description: e.target.value })}
                      placeholder="背景、工作范围、成果路径或链接…"
                    />
                  </label>
                  <div className="field-grid">
                    <label>
                      父任务
                      <select
                        aria-label="父任务"
                        value={editor.draft.parent_id || ""}
                        onChange={(e) =>
                          patch({ parent_id: e.target.value || null })
                        }
                      >
                        <option value="">无父任务</option>
                        {state.issues
                          .filter(
                            (i) =>
                              i.project_id === editor.draft.project_id &&
                              i.id !== editor.task?.id &&
                              !i.archived,
                          )
                          .map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.key} {i.title}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      里程碑
                      <select
                        aria-label="里程碑"
                        value={editor.draft.milestone_id || ""}
                        onChange={(e) =>
                          patch({ milestone_id: e.target.value || null })
                        }
                      >
                        <option value="">无里程碑</option>
                        {state.milestones
                          .filter(
                            (m) => m.project_id === editor.draft.project_id,
                          )
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    标签（用逗号分隔）
                    <input
                      value={labelText}
                      onChange={(e) => setLabelText(e.target.value)}
                    />
                  </label>
                  <div className="subheading">
                    阻塞项 <small>这些任务关闭后，当前任务才能完成</small>
                  </div>
                  <div className="dependency-picker">
                    {state.issues
                      .filter(
                        (i) =>
                          i.project_id === editor.draft.project_id &&
                          i.id !== editor.task?.id &&
                          !i.archived,
                      )
                      .map((i) => (
                        <label className="check-row" key={i.id}>
                          <input
                            type="checkbox"
                            checked={editor.draft.blocked_by.includes(i.id)}
                            onChange={(e) =>
                              patch({
                                blocked_by: e.target.checked
                                  ? [...editor.draft.blocked_by, i.id]
                                  : editor.draft.blocked_by.filter(
                                      (v) => v !== i.id,
                                    ),
                              })
                            }
                          />
                          <span>
                            {i.key} · {i.title}
                          </span>
                          <small>{statusNames[i.status]}</small>
                        </label>
                      ))}
                    {!state.issues.some(
                      (i) =>
                        i.project_id === editor.draft.project_id &&
                        i.id !== editor.task?.id &&
                        !i.archived,
                    ) && <p className="muted">项目中暂无其他任务</p>}
                  </div>
                  <div className="subheading">
                    验收标准
                    <button
                      onClick={() =>
                        patch({
                          checks: [
                            ...editor.draft.checks,
                            { id: crypto.randomUUID(), text: "", done: false },
                          ],
                        })
                      }
                    >
                      ＋ 添加
                    </button>
                  </div>
                  {editor.draft.checks.map((c, index) => (
                    <div className="check-row criteria" key={c.id}>
                      <input
                        aria-label={`验收项 ${index + 1} 已通过`}
                        type="checkbox"
                        checked={c.done}
                        onChange={(e) =>
                          patch({
                            checks: editor.draft.checks.map((x) =>
                              x.id === c.id
                                ? { ...x, done: e.target.checked }
                                : x,
                            ),
                          })
                        }
                      />
                      <input
                        aria-label={`验收项 ${index + 1}`}
                        placeholder="可检查的交付条件"
                        value={c.text}
                        onChange={(e) =>
                          patch({
                            checks: editor.draft.checks.map((x) =>
                              x.id === c.id
                                ? { ...x, text: e.target.value }
                                : x,
                            ),
                          })
                        }
                      />
                      <button
                        aria-label="删除验收项"
                        onClick={() =>
                          patch({
                            checks: editor.draft.checks.filter(
                              (x) => x.id !== c.id,
                            ),
                          })
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {editor.task && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={editor.draft.archived}
                        onChange={(e) => patch({ archived: e.target.checked })}
                      />
                      归档此任务（保留关系与历史）
                    </label>
                  )}
                </>
              ) : tab === "handoff" ? (
                <>
                  <p className="section-note">
                    为下一次工作保留足够背景。新对话先读任务和本记录，再核对实际成果。
                  </p>
                  {[
                    ["current", "当前状态与已确认事实"],
                    ["decisions", "关键结论与决策理由"],
                    ["questions", "未解决问题与失败路径"],
                    ["next", "下一步与成果位置"],
                  ].map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <textarea
                        aria-label={label}
                        rows={4}
                        value={
                          editor.draft.handoff[
                            key as keyof IssueInput["handoff"]
                          ]
                        }
                        onChange={(e) =>
                          patch({
                            handoff: {
                              ...editor.draft.handoff,
                              [key]: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </>
              ) : (
                <>
                  {!editor.task ? (
                    <p className="muted">先保存任务，再添加评论。</p>
                  ) : (
                    <>
                      <div className="comment-compose">
                        <textarea
                          rows={3}
                          placeholder="补充执行记录、结论或验收证据…"
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                        />
                        <button
                          disabled={busy || !comment.trim()}
                          onClick={() =>
                            void run(async () => {
                              await window.localflow.call("add_comment", {
                                issue_id: editor.task!.id,
                                body: comment,
                              });
                              setComment("");
                            })
                          }
                        >
                          添加评论
                        </button>
                      </div>
                      {state.comments
                        .filter((c) => c.issue_id === editor.task?.id)
                        .sort((a, b) =>
                          b.created_at.localeCompare(a.created_at),
                        )
                        .map((c) => (
                          <article className="comment" key={c.id}>
                            <div>
                              {c.author}
                              <small>{dateLabel(c.created_at)}</small>
                            </div>
                            <p>{c.body}</p>
                          </article>
                        ))}
                      <h3>活动记录</h3>
                      {state.events
                        .filter((e) => e.issue_id === editor.task?.id)
                        .slice(0, 100)
                        .map((e) => (
                          <details className="activity" key={e.id}>
                            <summary>
                              {e.actor} · {e.action}
                              <small>{dateLabel(e.created_at)}</small>
                            </summary>
                            <pre>
                              {JSON.stringify(JSON.parse(e.detail), null, 2)}
                            </pre>
                          </details>
                        ))}
                    </>
                  )}
                </>
              )}
            </div>
            <div className="modal-footer">
              <span>
                {editor.task
                  ? `版本 ${editor.task.revision} · ${dateLabel(editor.task.updated_at)}`
                  : "保存后生成任务编号"}
                {error && <strong className="error">{error}</strong>}
              </span>
              <button
                className="primary"
                disabled={busy || !editor.draft.title.trim()}
                onClick={() => void save()}
              >
                {busy ? "正在保存…" : "保存任务"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
