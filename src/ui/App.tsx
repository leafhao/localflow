import { taskDrafts, putTaskDraft, removeTaskDraft } from "./taskDrafts";
import { ModalBoundary } from "./ModalBoundary";
import { RemoteBackupWarning } from "./RemoteBackupSettings";
import brandIcon from "../../assets/LocalFlow.iconset/icon_128x128@2x.png";
import { appVersion } from "../core/version";
import { AgentMemory } from "./AgentMemory";
import { WorkContext } from "./WorkContext";
import { TimeTracker } from "./TimeTracker";
import { useEffect, useMemo, useState } from "react";
import {
  statuses as baseStatuses,
  statusNames as baseStatusNames,
  filterSchema,
  matches,
  category,
  type Filters,
  type State,
  type Issue,
  type IssueInput,
  type Project,
  type Milestone,
  type Operation,
} from "../core/model";
import { Advanced, screens } from "./Advanced";
import { ThemePicker, readPreference, writePreference } from "./Appearance";
import { TaskTable } from "./TaskTable";
import {
  Attachments,
  RichEditor,
  Markdown,
  continuationPrompt,
} from "./RichContent";
declare global {
  interface Window {
    localflow: {
      importFiles: (files: File[], owner: {owner_type: string; owner_id: string}) => Promise<any>;
      onNavigate: (callback: (id: string) => void) => () => void;
      call: (
        operation:
          | Operation
          | "appearance"
          | "backup"
          | "export"
          | "import"
          | "copy"
          | "open_link"
          | "attach"
          | "attachment_image"
          | "attachment_preview"
          | "open_attachment"
          | "save_attachment"
          | "paste_attachment"
          | "reveal_attachment"
          | "export_bundle"
          | "restore_bundle"
          | "list_backups"
          | "reveal_backup"
          | "desktop_preferences"
          | "remote_backup_state"
          | "remote_backup_save"
          | "remote_backup_run"
          | "remote_backup_test"
          | "remote_backup_unlock"
          | "test_notification"
          | "notification_settings"
          | "reveal_app"
          | "pending_navigation",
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
  estimate: 0,
  assignee_id: null,
  cycle_id: null,
  start_date: "",
  deleted_at: null,
  related_ids: [],
  duplicate_of: null,
  rank: 0,
});
const dateLabel = (value: string) =>
  new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const localDay = () => new Date().toLocaleDateString("en-CA");

export function App() {
  const [state, setState] = useState<State | null>(null),
    [projectId, setProjectId] = useState(() =>
      readPreference("project", "all"),
    ),
    [view, setView] = useState(() => readPreference("view", "board")),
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
    status?: Project["status"];
    start_date?: string;
    target_date?: string;
    archived?: boolean;
    lead_id?: string | null;
    health?: Project["health"];
    priority?: number;
  } | null>(null);
  const [milestoneForm, setMilestoneForm] = useState<{
    id?: string;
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
  const [screen, setScreen] = useState("tasks"),
    [filters, setFilters] = useState<Filters>(() => filterSchema.parse({})),
    [sort, setSort] = useState(() => readPreference("sort", "priority")),
    [group, setGroup] = useState(() => readPreference("group", "status")),
    [selected, setSelected] = useState<string[]>([]),
    [showFilters, setShowFilters] = useState(false),
    [savedViewName, setSavedViewName] = useState<string | null>(null),
    [palette, setPalette] = useState(false),
    [paletteQuery, setPaletteQuery] = useState(""),
    [showArchivedProjects, setShowArchivedProjects] = useState(false),
    [editComment, setEditComment] = useState<{
      id: string;
      body: string;
      previous_body: string;
    } | null>(null),
    [sessionForm, setSessionForm] = useState<{
      title: string;
      url: string;
    } | null>(null),
    [confirmAction, setConfirmAction] = useState<{
      title: string;
      body: string;
      action: () => Promise<void>;
    } | null>(null);
  const [recoverDraft, setRecoverDraft] = useState<any>(() => {
    try {
      return Object.values(taskDrafts())[0] || null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (editor) {
      try {
        const changed = !editor.task || Object.entries(editor.draft).some(
          ([key, value]) => JSON.stringify(value) !== JSON.stringify(editor.task?.[key as keyof Issue]),
        ) || labelText !== editor.task.labels.join(", ");
        if (changed) putTaskDraft({ ...editor, labelText });
        else removeTaskDraft(editor.task?.id || "new");
      } catch {
        setError("草稿保存失败，请尽快保存任务");
      }
    }
  }, [editor, labelText]);
  const discardEditor = () => {
    setEditor(null);
    setRecoverDraft(removeTaskDraft(editor?.task?.id || "new"));
  };
  const closeTask = () => {
    if (busy || !editor) return;
    try {
      const changed = !editor.task || Object.entries(editor.draft).some(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(editor.task?.[key as keyof Issue]),
      ) || labelText !== editor.task.labels.join(", ");
      if (changed) putTaskDraft({ ...editor, labelText });
        else removeTaskDraft(editor.task?.id || "new");
      setRecoverDraft(Object.values(taskDrafts())[0] || null);
      setEditor(null);
    } catch { setError("草稿保存失败，请先保存任务再关闭"); }
  };
  useEffect(() => {
    if (!editor?.task) return;
    try {
      const key = `localflow-comment-${editor.task.id}`;
      if (comment) localStorage.setItem(key, comment);
      else localStorage.removeItem(key);
    } catch { setError("评论草稿保存失败，请先复制内容"); }
  }, [comment, editor?.task?.id]);
  const statuses = state?.settings.workflow.map((w) => w.id) || [
      ...baseStatuses,
    ],
    statusNames = state
      ? Object.fromEntries(state.settings.workflow.map((w) => [w.id, w.name]))
      : baseStatusNames;
  const isClosed = (i: Issue) =>
    ["done", "cancelled"].includes(
      state ? category(state.settings, i.status) : i.status,
    );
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
        setPalette(true);
        setPaletteQuery("");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    writePreference("project", projectId);
    writePreference("view", view);
    writePreference("sort", sort);
    writePreference("group", group);
  }, [projectId, view, sort, group]);
  useEffect(() => {
    if (
      state &&
      projectId !== "all" &&
      !state.projects.some((p) => p.id === projectId && (showArchivedProjects || !p.archived))
    ) {
      setProjectId("all");
      if (screen === "project_documents") setScreen("tasks");
      setFilters(filterSchema.parse({}));
      setStatus("all");
      setSearch("");
      setArchived(false);
    }
  }, [state, projectId, showArchivedProjects]);
  useEffect(() => {
    setSelected([]);
  }, [projectId, status, search, archived, filters]);
  const resetFilters = () => {
    setFilters(filterSchema.parse({}));
    setStatus("all");
    setSearch("");
    setArchived(false);
  };
  const navigateProject = (id: string) => {
    resetFilters();
    setNotice("");
    if (state?.projects.find((p) => p.id === id)?.archived)
      setShowArchivedProjects(true);
    setProjectId(id);
    setScreen(screen === "project_documents" && id !== "all" ? "project_documents" : "tasks");
  };
  const visibleProjects = useMemo(
    () => (state?.projects || []).filter((p) => showArchivedProjects || !p.archived),
    [state?.projects, showArchivedProjects],
  );
  const visibleProjectIds = useMemo(() => new Set(visibleProjects.map((p) => p.id)), [visibleProjects]);
  const inProjectScope = (id: string) => projectId === "all" ? visibleProjectIds.has(id) : id === projectId;
  const project = state?.projects.find((p) => p.id === projectId);
  const activeMilestone = state?.milestones.find(
    (m) => m.id === filters.milestone_id,
  );
  useEffect(() => {
    if (!state || ["all", "none"].includes(filters.milestone_id)) return;
    const m = state.milestones.find((m) => m.id === filters.milestone_id);
    if (!m || (projectId !== "all" && m.project_id !== projectId))
      setFilters((f) => ({ ...f, milestone_id: "all" }));
  }, [state, projectId, filters.milestone_id]);
  const enterMilestone = (m: Milestone) => {
    resetFilters();
    setFilters(filterSchema.parse({ milestone_id: m.id }));
    setProjectId(m.project_id);
    setView("list");
    setScreen("tasks");
  };
  const tasks = useMemo(() => {
    const result = (state?.issues || []).filter((t) =>
      (projectId !== "all" || visibleProjectIds.has(t.project_id)) && matches(
        t,
        { ...filters, project_id: projectId, status, query: search, archived },
        localDay(),
      ),
    );
    const compare = (a: Issue, b: Issue) =>
      sort === "title"
        ? a.title.localeCompare(b.title)
        : sort === "due"
          ? (a.due_date || "9999").localeCompare(b.due_date || "9999")
          : sort === "updated"
            ? b.updated_at.localeCompare(a.updated_at)
            : sort === "rank"
              ? a.rank - b.rank
              : a.priority - b.priority ||
                b.updated_at.localeCompare(a.updated_at);
    return result.sort(compare);
  }, [state, projectId, status, search, archived, filters, sort, visibleProjectIds]);
  const groupKey = (t: Issue) =>
    group === "project"
      ? t.project_id
      : group === "priority"
        ? String(t.priority)
        : group === "assignee"
          ? t.assignee_id || "none"
          : group === "none"
            ? "all"
            : t.status;
  const boardColumns =
    group === "status"
      ? statuses
      : group === "project"
        ? visibleProjects.filter((p) => inProjectScope(p.id)).map((p) => p.id)
        : group === "priority"
          ? ["0", "1", "2", "3"]
          : group === "assignee"
            ? [
                "none",
                ...(state?.entities
                  .filter((e) => e.kind === "member")
                  .map((e) => e.id) || []),
              ]
            : ["all"];
  const columnName = (key: string) =>
    group === "project"
      ? state?.projects.find((p) => p.id === key)?.name
      : group === "priority"
        ? priorities[Number(key)]
        : group === "assignee"
          ? state?.entities.find((e) => e.id === key)?.data.name || "未分配"
          : group === "none"
            ? "全部任务"
            : statusNames[key];
  const active =
    state?.issues.filter(
      (i) =>
        !i.deleted_at &&
        !i.archived &&
        inProjectScope(i.project_id),
    ) || [];
  const scopeTotal = (state?.issues || []).filter(
    (i) =>
      !i.deleted_at &&
      i.archived === archived &&
      inProjectScope(i.project_id),
  ).length;
  const blocked = (task: Issue) =>
    task.blocked_by.filter((id) => {
      const t = state?.issues.find((i) => i.id === id);
      return t && !t.deleted_at && !isClosed(t);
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
  const openTask = (task: Issue, restoreDraft = true) => {
    const { id, key, revision, created_at, updated_at, ...draft } = task;
    setScreen("tasks");
    if (task.project_id !== projectId) resetFilters();
    if (state?.projects.find((p) => p.id === task.project_id)?.archived)
      setShowArchivedProjects(true);
    setArchived(task.archived);
    setProjectId(task.project_id);
    if (!restoreDraft) removeTaskDraft(task.id);
    const recovered = restoreDraft ? taskDrafts()[task.id] : null;
    setEditor(recovered ? { task: recovered.task, draft: recovered.draft } : { task, draft: structuredClone(draft) });
    setTab("detail");
    setComment(localStorage.getItem(`localflow-comment-${task.id}`) || "");
    setLabelText(recovered?.labelText ?? task.labels.join(", "));
    setError("");
  };
  const createTask = () => {
    setScreen("tasks");
    const id =
      activeMilestone?.project_id || project?.id || state?.projects[0]?.id;
    if (!id) {
      setProjectForm({
        name: "",
        prefix: "PROJ",
        description: "",
        color: "#8580f9",
      });
      return;
    }
    const pending = taskDrafts().new;
    if (pending) { setEditor(pending); setLabelText(pending.labelText || ""); setTab("detail"); return; }
    setEditor({
      task: null,
      draft: { ...newIssue(id), milestone_id: activeMilestone?.id || null },
    });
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
      discardEditor();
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
  const bulk = (operation: Operation, extra: any = {}) =>
    run(async () => {
      if (!state) return;
      const entries = state.issues
        .filter((i) => selected.includes(i.id))
        .map((i) => ({ id: i.id, revision: i.revision }));
      await window.localflow.call(operation, { issues: entries, ...extra });
      setSelected([]);
    });
  const reorderTask = (sourceId: string, targetId: string) =>
    run(async () => {
      if (sourceId === targetId) return;
      const list = [...tasks];
      const from = list.findIndex((i) => i.id === sourceId),
        to = list.findIndex((i) => i.id === targetId);
      if (from < 0 || to < 0) return;
      const [item] = list.splice(from, 1);
      list.splice(to, 0, item);
      await window.localflow.call("reorder_issues", {
        issues: list.map((i, index) => ({
          id: i.id,
          revision: i.revision,
          rank: index * 10,
        })),
      });
      setSort("rank");
    });
  const applyView = (entity: any) => {
    const f = filterSchema.parse(entity.data.filters);
    if (state?.projects.find((p) => p.id === f.project_id)?.archived)
      setShowArchivedProjects(true);
    setScreen("tasks");
    setFilters(f);
    setProjectId(f.project_id);
    setStatus(f.status);
    setSearch(f.query);
    setArchived(f.archived);
    setSort(entity.data.sort);
    setGroup(entity.data.group);
    setView(entity.data.layout);
  };
  useEffect(() => {
    if (!state) return;
    const navigate = (id: string) => {
      const task = state.issues.find((i) => i.id === id);
      if (task && !task.deleted_at) openTask(task);
    };
    const off = window.localflow.onNavigate(navigate);
    void window.localflow.call("pending_navigation").then((id) => {
      if (id) navigate(id);
    });
    return off;
  }, [state]);
  const selectedRows =
    state?.issues.filter((i) => selected.includes(i.id)) || [];
  const toggleSelected = (id: string) =>
    setSelected((old) =>
      old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
    );
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const field = ["INPUT", "TEXTAREA", "SELECT"].includes(
        (e.target as HTMLElement)?.tagName,
      );
      if (e.key.toLowerCase() === "n" && !field) {
        e.preventDefault();
        createTask();
      }
      if (e.key.toLowerCase() === "s" && editor) {
        e.preventDefault();
        void save();
      }
      if (e.key.toLowerCase() === "z" && !field && state?.canUndo) {
        e.preventDefault();
        void run(async () => {
          await window.localflow.call("undo", {
            token: state.workspaceRevision,
          });
          setNotice("最近操作已撤销");
        });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  if (!state)
    return (
      <main className="loading">
        <img
          className="brand-icon"
          src={brandIcon}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
        <h2>LocalFlow</h2>
        <p>正在打开本地工作区…</p>
        {error && <p className="error">{error}</p>}
      </main>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img
            className="brand-icon"
            src={brandIcon}
            alt=""
            aria-hidden="true"
            draggable={false}
          />
          <div>
            <strong>LocalFlow</strong>
            <span>个人项目工作区</span>
          </div>
          <small>本地</small>
        </div>
        <div className="nav-label">工作区</div>
        <button
          className={`nav-item ${screen === "tasks" && projectId === "all" ? "selected" : ""}`}
          onClick={() => navigateProject("all")}
        >
          <span className="nav-symbol">▦</span>所有项目
          <span className="count" title="未完成任务数">
            {
              state.issues.filter(
                (i) => visibleProjectIds.has(i.project_id) && !i.deleted_at && !i.archived && !isClosed(i),
              ).length
            }
          </span>
        </button>
        <button
          className={`nav-item ${screen === "work_context" ? "selected" : ""}`}
          onClick={() => setScreen("work_context")}
        >
          <span className="nav-symbol">◎</span>工作上下文
          <span className="count">
            {
              state.entities.filter(
                (e) => e.kind === "context" && e.data.status === "confirmed",
              ).length
            }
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
        {visibleProjects
          .map((p) => (
            <button
              key={p.id}
              className={`nav-item ${projectId === p.id ? "selected" : ""}`}
              onClick={() => navigateProject(p.id)}
            >
              <span className="project-dot" style={{ background: p.color }} />
              {p.name}
              {p.archived && <small>已归档</small>}
              <span className="count" title="未完成任务数">
                {
                  state.issues.filter(
                    (i) =>
                      i.project_id === p.id &&
                      !i.deleted_at &&
                      !i.archived &&
                      !isClosed(i),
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
        <label className="check-row project-archive-toggle">
          <input
            type="checkbox"
            checked={showArchivedProjects}
            onChange={(e) => setShowArchivedProjects(e.target.checked)}
          />
          显示归档项目
        </label>
        {state.entities.some((e) => e.kind === "view") && (
          <div className="saved-view-nav">
            <div className="nav-label">常用视图</div>
            {state.entities
              .filter((e) => e.kind === "view")
              .map((e) => (
                <button
                  key={e.id}
                  className="nav-item"
                  onClick={() => applyView(e)}
                  title={e.data.name}
                >
                  ◇ {e.data.name}
                </button>
              ))}
          </div>
        )}
        <div className="feature-nav">
          {Object.entries(screens)
            .filter(([key]) => key !== "work_context")
            .map(([key, name]) => (
              <button
                className={`nav-item ${screen === key ? "selected" : ""}`}
                key={key}
                onClick={() => setScreen(key)}
              >
                {name}
                {key === "inbox" && (
                  <span className="count">
                    {
                      state.entities.filter(
                        (e) =>
                          e.kind === "notification" &&
                          !e.data.read &&
                          !e.data.dedupe.startsWith("rules-due:"),
                      ).length
                    }
                  </span>
                )}
              </button>
            ))}
        </div>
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
          <span className="version">v{appVersion} · 数据保存在这台电脑</span>
        </div>
      </aside>
      <main className="workspace">
        <header>
          <div className="breadcrumb">
            工作区 <span>/</span> {screen === "documents" ? "项目文档" : project?.name || "所有项目"}{screen === "project_documents" && <> <span>/</span> 文档</>}
          </div>
          <div className="header-right">
            <ThemePicker />
            <button
              aria-label="命令面板"
              onClick={() => {
                setPalette(true);
                setPaletteQuery("");
              }}
            >
              ⌘K
            </button>
            <button
              disabled={!state.canUndo || busy}
              onClick={() =>
                void run(async () => {
                  await window.localflow.call("undo", {
                    token: state.workspaceRevision,
                  });
                  setNotice("最近操作已撤销");
                })
              }
            >
              撤销
            </button>
            <span className="local-badge">
              <i /> 本地已连接
            </span>
            <button onClick={createTask} className="primary">
              ＋ 新建任务
            </button>
          </div>
        </header>
        <RemoteBackupWarning onOpen={() => setScreen("backup")} />
        <TimeTracker state={state} refresh={refresh} compact />
        {screen === "agent_memory" ? (
          <AgentMemory state={state} refresh={refresh} projectId={projectId} />
        ) : screen === "work_context" ? (
          <WorkContext
            state={state}
            refresh={refresh}
            projectId={projectId}
            onProject={setProjectId}
          />
        ) : screen !== "tasks" && screen !== "project_documents" ? (
          <Advanced
            key={screen}
            projectId={screen === "documents" ? "all" : projectId}
            screen={screen}
            state={state}
            refresh={refresh}
            onIssue={openTask}
            onApplyView={applyView}
          />
        ) : (
          <>
            <section className="page-title">
              <div>
                <div className="eyebrow">PROJECT OVERVIEW</div>
                <h1>{project?.name || "项目总览"}</h1>
                <p>
                  {project?.description ||
                    "从计划、执行到验收，每一步都有记录。"}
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
                      status: project.status,
                      start_date: project.start_date,
                      target_date: project.target_date,
                      archived: project.archived,
                      lead_id: project.lead_id,
                      health: project.health,
                      priority: project.priority,
                    })
                  }
                >
                  项目设置
                </button>
              )}
            </section>
            {project?.archived && <div className="banner" role="status">
              该项目已归档，任务和资料仍保留。可在“项目设置”中取消项目归档。
            </div>}
            {project && (
              <nav className="project-sections" aria-label="项目内容">
                <button aria-current={screen === "tasks" ? "page" : undefined} onClick={() => setScreen("tasks")}>任务</button>
                <button aria-current={screen === "project_documents" ? "page" : undefined} onClick={() => setScreen("project_documents")}>
                  文档 <span className="count">{state.entities.filter((e) => e.kind === "document" && e.data.project_id === project.id).length}</span>
                </button>
              </nav>
            )}
            {screen === "project_documents" && project ? (
              <Advanced
                key={`project-documents:${project.id}`}
                projectId={project.id}
                embeddedDocuments
                screen="documents"
                state={state}
                refresh={refresh}
                onIssue={openTask}
                onApplyView={applyView}
              />
            ) : <>
            <div className="project-context-entry">
              {!project && <button onClick={() => setScreen("documents")}>
                全部项目文档 →
              </button>}
              <button onClick={() => setScreen("work_context")}>
                {project ? "项目引用与工作上下文" : "公共工作上下文"} →
              </button>
              <span className="muted">
                默认提供{" "}
                {
                  state.entities.filter(
                    (e) =>
                      e.kind === "context" &&
                      e.data.status === "confirmed" &&
                      e.data.default_include,
                  ).length
                }{" "}
                条
                {project
                  ? ` · 本项目固定 ${state.entities.filter((e) => e.kind === "context_ref" && e.data.project_id === project.id).length} 条`
                  : " · 新项目可直接读取"}
              </span>
            </div>
            <section className="metrics">
              {[
                [
                  "未完成",
                  active.filter((i) => !isClosed(i)).length,
                  "保持关注",
                ],
                [
                  "进行中",
                  active.filter(
                    (i) => category(state.settings, i.status) === "in_progress",
                  ).length,
                  "正在推进",
                ],
                [
                  "待验收",
                  active.filter(
                    (i) => category(state.settings, i.status) === "review",
                  ).length,
                  "等待确认",
                ],
                [
                  "已完成",
                  active.filter(
                    (i) => category(state.settings, i.status) === "done",
                  ).length,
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
                  ["tree", "任务树"],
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
                  placeholder="搜索编号、标题、内容…"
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
                  只看归档任务
                </label>
              </div>
            </div>
            {archived && <div className="banner" role="status">
              当前只显示已归档的任务，普通任务已隐藏；这不会归档项目。
              <button onClick={() => setArchived(false)}>返回普通任务</button>
            </div>}
            {state.backupWarning && (
              <div className="banner error">{state.backupWarning}</div>
            )}
            {error &&
              !projectForm &&
              !deleting &&
              !editor &&
              !milestoneForm && (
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
            {recoverDraft && !editor && (
              <div className="banner warning">
                有一份未保存的任务草稿。
                <button
                  onClick={() => {
                    setEditor({
                      task: recoverDraft.task,
                      draft: recoverDraft.draft,
                    });
                    setLabelText(recoverDraft.labelText || "");
                    setComment(recoverDraft.task ? localStorage.getItem(`localflow-comment-${recoverDraft.task.id}`) || "" : "");
                    setRecoverDraft(null);
                  }}
                >
                  恢复草稿
                </button>
                <button
                  onClick={() => {
                    setRecoverDraft(removeTaskDraft(recoverDraft.task?.id || "new"));
                  }}
                >
                  放弃草稿
                </button>
              </div>
            )}
            <div className="quick-filters" aria-label="快捷筛选">
              {[
                ["全部", "all", "any", false],
                ["未完成", "all", "any", true],
                ["进行中", "in_progress", "any", false],
                ["待验收", "review", "any", false],
                ["今天到期", "all", "today", true],
                ["已逾期", "all", "overdue", true],
              ].map(([label, nextStatus, due, openOnly]) => {
                const excluded = openOnly
                  ? state.settings.workflow
                      .filter((w) => ["done", "cancelled"].includes(w.category))
                      .map((w) => w.id)
                  : [];
                const current =
                  !archived &&
                  status === nextStatus &&
                  filters.due === due &&
                  JSON.stringify(filters.exclude_statuses) ===
                    JSON.stringify(excluded);
                return (
                  <button
                    key={String(label)}
                    aria-pressed={current}
                    className={current ? "active" : ""}
                    onClick={() => {
                      setStatus(String(nextStatus));
                      setArchived(false);
                      setFilters({
                        ...filters,
                        due: due as Filters["due"],
                        exclude_statuses: excluded,
                      });
                    }}
                  >
                    {label}
                  </button>
                );
              })}
              <span className="result-count" role="status">
                显示 {tasks.length} / {scopeTotal} 项
                {archived ? "（仅归档任务）" : ""}
              </span>
            </div>
            {activeMilestone && view !== "milestones" && (
              <div className="milestone-navigation">
                <button
                  onClick={() => {
                    resetFilters();
                    setView("milestones");
                  }}
                >
                  ← 返回里程碑
                </button>
                <strong>{activeMilestone.name}</strong>
                <span className="muted">
                  {activeMilestone.due_date
                    ? `目标日期 ${activeMilestone.due_date}`
                    : "未设置目标日期"}{" "}
                  · {tasks.length} 个匹配任务
                </span>
              </div>
            )}
            <div className="filter-summary">
              {filters.milestone_id !== "all" && (
                <button
                  onClick={() =>
                    setFilters({ ...filters, milestone_id: "all" })
                  }
                >
                  里程碑：{activeMilestone?.name || "未分配"} ×
                </button>
              )}
              {search && (
                <button onClick={() => setSearch("")}>搜索：{search} ×</button>
              )}
              {status !== "all" && (
                <button onClick={() => setStatus("all")}>
                  状态：{statusNames[status]} ×
                </button>
              )}
              {filters.priority >= 0 && (
                <button
                  onClick={() => setFilters({ ...filters, priority: -1 })}
                >
                  优先级：{priorities[filters.priority]} ×
                </button>
              )}
              {filters.label && (
                <button onClick={() => setFilters({ ...filters, label: "" })}>
                  标签：{filters.label} ×
                </button>
              )}
              {filters.assignee_id !== "all" && (
                <button
                  onClick={() => setFilters({ ...filters, assignee_id: "all" })}
                >
                  负责人：
                  {state.entities.find((e) => e.id === filters.assignee_id)
                    ?.data.name || "未分配"}{" "}
                  ×
                </button>
              )}
              {filters.cycle_id !== "all" && (
                <button
                  onClick={() => setFilters({ ...filters, cycle_id: "all" })}
                >
                  迭代：
                  {state.entities.find((e) => e.id === filters.cycle_id)?.data
                    .name || "未分配"}{" "}
                  ×
                </button>
              )}
              {filters.due !== "any" && (
                <button onClick={() => setFilters({ ...filters, due: "any" })}>
                  到期：
                  {
                    { today: "今天", overdue: "已逾期", week: "未来七天" }[
                      filters.due
                    ]
                  }{" "}
                  ×
                </button>
              )}
              {!!filters.exclude_statuses.length && (
                <button
                  onClick={() =>
                    setFilters({ ...filters, exclude_statuses: [] })
                  }
                >
                  隐藏已关闭 ×
                </button>
              )}
              {(search ||
                status !== "all" ||
                archived ||
                filters.milestone_id !== "all" ||
                filters.priority >= 0 ||
                filters.label ||
                filters.assignee_id !== "all" ||
                filters.cycle_id !== "all" ||
                filters.due !== "any" ||
                filters.exclude_statuses.length > 0) && (
                <button onClick={resetFilters}>清除全部筛选</button>
              )}
            </div>
            <div className="extended-toolbar">
              <button onClick={() => setShowFilters(!showFilters)}>
                高级筛选
              </button>
              <select
                aria-label="任务排序"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                {[
                  ["priority", "优先级"],
                  ["updated", "更新时间"],
                  ["due", "截止日期"],
                  ["title", "标题"],
                  ["rank", "手动排序"],
                ].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="任务分组"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                {[
                  ["status", "按状态"],
                  ["project", "按项目"],
                  ["priority", "按优先级"],
                  ["assignee", "按负责人"],
                  ["none", "不分组"],
                ].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>

              <button onClick={() => setSavedViewName("")}>保存当前视图</button>
              <button onClick={() => setSelected(tasks.map((i) => i.id))}>
                选择全部
              </button>
              {selected.length > 0 && (
                <>
                  <span>已选 {selected.length} 项</span>
                  <select
                    aria-label="批量状态"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value)
                        void bulk("bulk_update", {
                          patch: { status: e.target.value },
                        });
                      e.target.value = "";
                    }}
                  >
                    <option value="">批量设状态</option>
                    {statuses.map((id) => (
                      <option key={id} value={id}>
                        {statusNames[id]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="批量负责人"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value)
                        void bulk("bulk_update", {
                          patch: {
                            assignee_id:
                              e.target.value === "none" ? null : e.target.value,
                          },
                        });
                      e.target.value = "";
                    }}
                  >
                    <option value="">批量分配</option>
                    <option value="none">未分配</option>
                    {state.entities
                      .filter((e) => e.kind === "member")
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.data.name}
                        </option>
                      ))}
                  </select>
                  <select
                    aria-label="批量优先级"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value !== "")
                        void bulk("bulk_update", {
                          patch: { priority: Number(e.target.value) },
                        });
                      e.target.value = "";
                    }}
                  >
                    <option value="">批量优先级</option>
                    {priorities.map((p, index) => (
                      <option key={index} value={index}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="批量移动项目"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value)
                        void bulk("move_issues", {
                          project_id: e.target.value,
                        });
                      e.target.value = "";
                    }}
                  >
                    <option value="">移动到项目</option>
                    {state.projects
                      .filter((p) => !p.archived)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={() =>
                      void bulk("bulk_update", {
                        patch: { archived: !archived },
                      })
                    }
                  >
                    {archived ? "取消归档" : "归档所选"}
                  </button>
                  <button
                    onClick={() =>
                      setConfirmAction({
                        title: "移入回收站？",
                        body: "所选任务及其子任务将进入回收站，可恢复。",
                        action: async () => {
                          await bulk("trash_issues");
                        },
                      })
                    }
                  >
                    删除所选
                  </button>
                  <button onClick={() => setSelected([])}>取消选择</button>
                </>
              )}
            </div>
            {showFilters && (
              <div className="advanced-filters">
                <label>
                  里程碑
                  <select
                    aria-label="里程碑筛选"
                    value={filters.milestone_id}
                    onChange={(e) =>
                      setFilters({ ...filters, milestone_id: e.target.value })
                    }
                  >
                    <option value="all">所有里程碑</option>
                    <option value="none">未分配里程碑</option>
                    {state.milestones
                      .filter(
                        (m) =>
                          inProjectScope(m.project_id),
                      )
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  优先级
                  <select
                    value={filters.priority}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        priority: Number(e.target.value),
                      })
                    }
                  >
                    <option value={-1}>全部</option>
                    {priorities.map((p, index) => (
                      <option key={index} value={index}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  标签
                  <input
                    value={filters.label}
                    onChange={(e) =>
                      setFilters({ ...filters, label: e.target.value })
                    }
                  />
                </label>
                <label>
                  负责人
                  <select
                    value={filters.assignee_id}
                    onChange={(e) =>
                      setFilters({ ...filters, assignee_id: e.target.value })
                    }
                  >
                    <option value="all">全部</option>
                    <option value="none">未分配</option>
                    {state.entities
                      .filter((e) => e.kind === "member")
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.data.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  迭代
                  <select
                    value={filters.cycle_id}
                    onChange={(e) =>
                      setFilters({ ...filters, cycle_id: e.target.value })
                    }
                  >
                    <option value="all">全部</option>
                    <option value="none">未分配</option>
                    {state.entities
                      .filter((e) => e.kind === "cycle")
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.data.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  到期范围
                  <select
                    value={filters.due}
                    onChange={(e) =>
                      setFilters({ ...filters, due: e.target.value as any })
                    }
                  >
                    <option value="any">不限</option>
                    <option value="overdue">已逾期</option>
                    <option value="today">今天</option>
                    <option value="week">未来七天</option>
                  </select>
                </label>
                <button
                  onClick={() => {
                    resetFilters();
                  }}
                >
                  重置筛选
                </button>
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
                {boardColumns.map((s) => (
                  <section
                    className="board-column"
                    key={s}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const t = state.issues.find(
                        (i) => i.id === e.dataTransfer.getData("text/plain"),
                      );
                      if (t) {
                        if (group === "status") void move(t, s);
                        else if (group === "project")
                          void run(async () => {
                            await window.localflow.call("move_issues", {
                              issues: [{ id: t.id, revision: t.revision }],
                              project_id: s,
                            });
                          });
                        else if (group === "priority" || group === "assignee")
                          void run(async () => {
                            await window.localflow.call("update_issue", {
                              id: t.id,
                              revision: t.revision,
                              patch:
                                group === "priority"
                                  ? { priority: Number(s) }
                                  : { assignee_id: s === "none" ? null : s },
                            });
                          });
                      }
                    }}
                  >
                    <div className="column-header">
                      <span>
                        <i className={`status-dot ${s}`} />
                        {columnName(s)}{" "}
                        <small>
                          {tasks.filter((i) => groupKey(i) === s).length}
                        </small>
                      </span>
                      <button
                        aria-label={`新建${statusNames[s]}任务`}
                        onClick={() => {
                          createTask();
                          setEditor((e) =>
                            e
                              ? {
                                  ...e,
                                  draft: {
                                    ...e.draft,
                                    ...(group === "status"
                                      ? { status: s }
                                      : {}),
                                  },
                                }
                              : e,
                          );
                        }}
                      >
                        ＋
                      </button>
                    </div>
                    <div className="column-cards">
                      {tasks
                        .filter((t) => groupKey(t) === s)
                        .map((t) => (
                          <article
                            tabIndex={0}
                            role="button"
                            aria-label={`${t.key} ${t.title}`}
                            draggable
                            key={t.id}
                            className="task-card"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              const sourceId =
                                  e.dataTransfer.getData("text/plain"),
                                source = state.issues.find(
                                  (i) => i.id === sourceId,
                                );
                              if (source && groupKey(source) === groupKey(t)) {
                                e.preventDefault();
                                e.stopPropagation();
                                void reorderTask(sourceId, t.id);
                              }
                            }}
                            onDragStart={(e) =>
                              e.dataTransfer.setData("text/plain", t.id)
                            }
                            onClick={() => openTask(t)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") openTask(t);
                            }}
                          >
                            <input
                              className="card-select"
                              aria-label={`选择 ${t.key}`}
                              type="checkbox"
                              checked={selected.includes(t.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => toggleSelected(t.id)}
                            />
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
                                  state.projects.find(
                                    (p) => p.id === t.project_id,
                                  )?.name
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
                                <span className="blocked">
                                  阻塞 {blocked(t)}
                                </span>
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
                      {!tasks.some((i) => groupKey(i) === s) && (
                        <div className="column-empty">暂无任务</div>
                      )}
                    </div>
                  </section>
                ))}
              </div>
            ) : view === "list" || view === "tree" ? (
              <TaskTable
                tasks={tasks}
                state={state}
                layout={view}
                group={group}
                selected={selected}
                onSelect={toggleSelected}
                onOpen={openTask}
                busy={busy}
                onStatus={(task, next) => {
                  void move(task, next);
                }}
                onPriority={(task, priority) => {
                  void run(async () => {
                    await window.localflow.call("update_issue", {
                      id: task.id,
                      revision: task.revision,
                      patch: { priority },
                    });
                  });
                }}
                onReorder={(id, delta) => {
                  const index = tasks.findIndex((i) => i.id === id),
                    target = tasks[index + delta];
                  if (target) void reorderTask(id, target.id);
                }}
              />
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
                  .filter(
                    (m) => inProjectScope(m.project_id),
                  )
                  .map((m) => {
                    const items = state.issues.filter(
                        (i) =>
                          i.milestone_id === m.id &&
                          !i.deleted_at &&
                          !i.archived,
                      ),
                      done = items.filter(isClosed).length;
                    return (
                      <article
                        key={m.id}
                        className="milestone-card milestone-interactive"
                        role="button"
                        tabIndex={0}
                        aria-label={`查看里程碑 ${m.name}`}
                        onClick={() => enterMilestone(m)}
                        onKeyDown={(e) => {
                          if (
                            e.target === e.currentTarget &&
                            ["Enter", " "].includes(e.key)
                          ) {
                            e.preventDefault();
                            enterMilestone(m);
                          }
                        }}
                      >
                        <div>
                          <span className="eyebrow">
                            {
                              state.projects.find((p) => p.id === m.project_id)
                                ?.name
                            }
                          </span>
                          <h3>
                            {m.name}{" "}
                            <span className="milestone-open-hint">
                              查看任务 →
                            </span>
                          </h3>
                          <div
                            className="row-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button onClick={() => setMilestoneForm({ ...m })}>
                              编辑里程碑
                            </button>
                            <button
                              onClick={() =>
                                setConfirmAction({
                                  title: "删除里程碑？",
                                  body: "关联任务会保留，里程碑分配会清空。",
                                  action: async () => {
                                    await window.localflow.call(
                                      "delete_milestone",
                                      { id: m.id },
                                    );
                                  },
                                })
                              }
                            >
                              删除里程碑
                            </button>
                          </div>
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
                  (m) => inProjectScope(m.project_id),
                ) && (
                  <div className="empty compact">
                    用里程碑为一组任务设定交付目标。
                  </div>
                )}
              </section>
            )}
            <footer>
              <span>
                {tasks.length} 个任务 · {archived ? "仅归档任务" : "普通任务"}视图
              </span>
              <span>本地持久化 · 无云端同步</span>
            </footer>
            </>}
          </>
        )}
      </main>
      {projectForm && (
        <ModalBoundary busy={busy}>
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
                // 等新项目进入当前快照后再选中，避免被失效项目兜底切回全部。
                await refresh();
                if (result.archived && !showArchivedProjects) {
                  navigateProject("all");
                  setNotice(`项目「${result.name}」已归档；勾选左侧“显示归档项目”可查看或恢复。`);
                } else navigateProject(result.id);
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
            <div className="field-grid">
              <label>
                项目状态
                <select
                  aria-label="项目状态"
                  value={projectForm.status || "planned"}
                  onChange={(e) =>
                    setProjectForm({
                      ...projectForm,
                      status: e.target.value as Project["status"],
                    })
                  }
                >
                  {Object.entries({
                    planned: "计划中",
                    active: "进行中",
                    paused: "暂停",
                    done: "已完成",
                    cancelled: "已取消",
                  }).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                健康度
                <select
                  aria-label="健康度"
                  value={projectForm.health || "on_track"}
                  onChange={(e) =>
                    setProjectForm({
                      ...projectForm,
                      health: e.target.value as Project["health"],
                    })
                  }
                >
                  <option value="on_track">正常</option>
                  <option value="at_risk">有风险</option>
                  <option value="off_track">已偏离</option>
                </select>
              </label>
              <label>
                开始日期
                <input
                  type="date"
                  value={projectForm.start_date || ""}
                  onChange={(e) =>
                    setProjectForm({
                      ...projectForm,
                      start_date: e.target.value,
                    })
                  }
                />
              </label>
              <label>
                结束日期
                <input
                  type="date"
                  value={projectForm.target_date || ""}
                  onChange={(e) =>
                    setProjectForm({
                      ...projectForm,
                      target_date: e.target.value,
                    })
                  }
                />
              </label>
              <label>
                项目负责人
                <select
                  aria-label="项目负责人"
                  value={projectForm.lead_id || ""}
                  onChange={(e) =>
                    setProjectForm({
                      ...projectForm,
                      lead_id: e.target.value || null,
                    })
                  }
                >
                  <option value="">未分配</option>
                  {state.entities
                    .filter((e) => e.kind === "member")
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.data.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                项目优先级
                <select
                  aria-label="项目优先级"
                  value={projectForm.priority ?? 2}
                  onChange={(e) =>
                    setProjectForm({
                      ...projectForm,
                      priority: Number(e.target.value),
                    })
                  }
                >
                  {priorities.map((p, i) => (
                    <option key={i} value={i}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={!!projectForm.archived}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, archived: e.target.checked })
                }
              />
              归档项目（可切换显示归档项目后恢复）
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
        </ModalBoundary>
      )}
      {deleting && (
        <ModalBoundary busy={busy}>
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
        </ModalBoundary>
      )}
      {milestoneForm && (
        <ModalBoundary busy={busy}>
          <form
            className="modal small"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { id, ...milestone } = milestoneForm;
                await window.localflow.call(
                  id ? "update_milestone" : "create_milestone",
                  id ? { id, milestone } : milestone,
                );
                setMilestoneForm(null);
              });
            }}
          >
            <div className="modal-heading">
              <h2>{milestoneForm.id ? "编辑里程碑" : "新建里程碑"}</h2>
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
              {milestoneForm.id ? "保存里程碑" : "创建里程碑"}
            </button>
          </form>
        </ModalBoundary>
      )}
      {editor && (
        <ModalBoundary busy={busy} onClose={closeTask} preserveDraft>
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
              <div><button onClick={closeTask} disabled={busy}>关闭</button><button onClick={discardEditor} disabled={busy}>放弃并关闭</button></div>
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
                        if (current) openTask(current, false);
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
                  {!editor.task &&
                    state.entities.some((e) => e.kind === "template") && (
                      <label>
                        从模板创建
                        <select
                          defaultValue=""
                          aria-label="从模板创建"
                          onChange={(e) => {
                            const template = state.entities.find(
                              (t) => t.id === e.target.value,
                            );
                            if (template) {
                              patch({
                                ...template.data.issue,
                                project_id: editor.draft.project_id,
                              });
                              if (template.data.issue.labels)
                                setLabelText(
                                  template.data.issue.labels.join(", "),
                                );
                            }
                          }}
                        >
                          <option value="">选择模板</option>
                          {state.entities
                            .filter(
                              (e) =>
                                e.kind === "template" &&
                                (!e.data.project_id ||
                                  e.data.project_id ===
                                    editor.draft.project_id),
                            )
                            .map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.data.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  <div className="field-grid">
                    <label>
                      负责人
                      <select
                        aria-label="任务负责人"
                        value={editor.draft.assignee_id || ""}
                        onChange={(e) =>
                          patch({ assignee_id: e.target.value || null })
                        }
                      >
                        <option value="">未分配</option>
                        {state.entities
                          .filter((e) => e.kind === "member")
                          .map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.data.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      估算点数
                      <input
                        aria-label="估算点数"
                        type="number"
                        min="0"
                        max="10000"
                        value={editor.draft.estimate}
                        onChange={(e) =>
                          patch({ estimate: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      开始日期
                      <input
                        type="date"
                        value={editor.draft.start_date}
                        onChange={(e) => patch({ start_date: e.target.value })}
                      />
                    </label>
                    <label>
                      迭代
                      <select
                        aria-label="任务迭代"
                        value={editor.draft.cycle_id || ""}
                        onChange={(e) =>
                          patch({ cycle_id: e.target.value || null })
                        }
                      >
                        <option value="">无迭代</option>
                        {state.entities
                          .filter(
                            (e) =>
                              e.kind === "cycle" &&
                              e.data.project_id === editor.draft.project_id &&
                              !e.data.archived,
                          )
                          .map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.data.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                  <DescriptionField
                    key={editor.task?.id || "new"}
                    value={editor.draft.description}
                    onChange={(description) => patch({ description })}
                  />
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
                          !i.deleted_at &&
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
                        !i.deleted_at &&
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
                  <label>
                    重复于
                    <select
                      aria-label="重复于"
                      value={editor.draft.duplicate_of || ""}
                      onChange={(e) =>
                        patch({ duplicate_of: e.target.value || null })
                      }
                    >
                      <option value="">不是重复任务</option>
                      {state.issues
                        .filter(
                          (i) => i.id !== editor.task?.id && !i.deleted_at,
                        )
                        .map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.key} {i.title}
                          </option>
                        ))}
                    </select>
                  </label>
                  <details>
                    <summary>相关任务</summary>
                    {state.issues
                      .filter((i) => i.id !== editor.task?.id && !i.deleted_at)
                      .map((i) => (
                        <label className="check-row" key={i.id}>
                          <input
                            type="checkbox"
                            checked={editor.draft.related_ids.includes(i.id)}
                            onChange={(e) =>
                              patch({
                                related_ids: e.target.checked
                                  ? [...editor.draft.related_ids, i.id]
                                  : editor.draft.related_ids.filter(
                                      (k) => k !== i.id,
                                    ),
                              })
                            }
                          />
                          {i.key} {i.title}
                        </label>
                      ))}
                  </details>
                  {editor.task && (
                    <>
                      <div className="subheading">任务关系导航</div>
                      <div className="relation-links">
                        {state.issues
                          .filter(
                            (i) =>
                              !i.deleted_at &&
                              (i.id === editor.draft.parent_id ||
                                i.parent_id === editor.task!.id ||
                                editor.draft.blocked_by.includes(i.id) ||
                                editor.draft.related_ids.includes(i.id) ||
                                i.id === editor.draft.duplicate_of),
                          )
                          .map((i) => (
                            <button
                              key={i.id}
                              onClick={() =>
                                setConfirmAction({
                                  title: "打开关联任务？",
                                  body: "当前未保存修改会保留为草稿，切换后可在草稿入口恢复。",
                                  action: async () => {
                                    setRecoverDraft({ ...editor, labelText });
                                    openTask(i);
                                  },
                                })
                              }
                            >
                              {i.key} · {i.title}
                            </button>
                          ))}
                      </div>
                      <TimeTracker
                        state={state}
                        issue={editor.task}
                        refresh={refresh}
                      />
                      <Attachments
                        state={state}
                        owner_type="issue"
                        owner_id={editor.task.id}
                        refresh={refresh}
                      />
                    </>
                  )}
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
                  {editor.task && (
                    <section className="session-links">
                      <div className="section-heading">
                        <h3>关联对话</h3>
                        <button
                          onClick={() => setSessionForm({ title: "", url: "" })}
                        >
                          ＋ 绑定对话
                        </button>
                      </div>
                      {state.entities
                        .filter(
                          (e) =>
                            e.kind === "session" &&
                            e.data.issue_id === editor.task!.id,
                        )
                        .map((e) => (
                          <div className="row-actions" key={e.id}>
                            <button
                              onClick={() =>
                                void run(async () => {
                                  await window.localflow.call("open_link", {
                                    url: e.data.url,
                                  });
                                })
                              }
                            >
                              {e.data.title}
                            </button>
                            <button
                              onClick={() =>
                                void run(async () => {
                                  await window.localflow.call("delete_entity", {
                                    id: e.id,
                                    revision: e.revision,
                                  });
                                })
                              }
                            >
                              移除绑定
                            </button>
                          </div>
                        ))}
                    </section>
                  )}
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
                          aria-label="评论草稿"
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
                        <small>评论草稿保存在本机；点击“添加评论”后才发布。</small>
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
                            <Markdown text={c.body} />
                            <button
                              type="button"
                              onClick={() =>
                                setEditComment({
                                  id: c.id,
                                  body: c.body,
                                  previous_body: c.body,
                                })
                              }
                            >
                              编辑评论
                            </button>
                            {editComment?.id === c.id && (
                              <div>
                                <textarea
                                  aria-label="编辑评论内容"
                                  value={editComment.body}
                                  onChange={(e) =>
                                    setEditComment({
                                      ...editComment,
                                      body: e.target.value,
                                    })
                                  }
                                />
                                <button
                                  onClick={() =>
                                    void run(async () => {
                                      await window.localflow.call(
                                        "edit_comment",
                                        editComment,
                                      );
                                      setEditComment(null);
                                    })
                                  }
                                >
                                  保存评论
                                </button>
                              </div>
                            )}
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
            {editor.task && (
              <div className="issue-actions">
                <button
                  onClick={() =>
                    void run(async () => {
                      const result = await window.localflow.call("copy_issue", {
                        id: editor.task!.id,
                      });
                      openTask(result, false);
                      setNotice("已从已保存版本复制任务");
                    })
                  }
                >
                  复制任务
                </button>
                <select
                  aria-label="移动当前任务"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      const destination = e.target.value;
                      void run(async () => {
                        const updated = await window.localflow.call(
                          "update_issue",
                          {
                            id: editor.task!.id,
                            revision: editor.task!.revision,
                            patch: editor.draft,
                          },
                        );
                        const moved = await window.localflow.call(
                          "move_issues",
                          {
                            issues: [
                              { id: updated.id, revision: updated.revision },
                            ],
                            project_id: destination,
                          },
                        );
                        openTask(moved.find((i: Issue) => i.id === updated.id), false);
                      });
                    }
                  }}
                >
                  <option value="">保存并移动到项目</option>
                  {state.projects
                    .filter(
                      (p) => p.id !== editor.draft.project_id && !p.archived,
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <button
                  onClick={() =>
                    void run(async () => {
                      await window.localflow.call("save_entity", {
                        kind: "template",
                        data: {
                          name: editor.draft.title,
                          project_id: editor.draft.project_id,
                          issue: editor.draft,
                        },
                      });
                      setNotice("任务内容已保存为模板");
                    })
                  }
                >
                  保存为模板
                </button>
                <button
                  onClick={() =>
                    void run(async () => {
                      await window.localflow.call("copy", {
                        text: `localflow://issue/${editor.task!.id}`,
                      });
                      setNotice("任务链接已复制");
                    })
                  }
                >
                  复制任务链接
                </button>
                <button
                  onClick={() =>
                    void run(async () => {
                      await window.localflow.call("copy", {
                        text: continuationPrompt(state, {
                          ...editor.task!,
                          ...editor.draft,
                        }),
                      });
                      setNotice("AI 续接指令已复制");
                    })
                  }
                >
                  复制续接指令
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    setConfirmAction({
                      title: "将任务移入回收站？",
                      body: "这项任务及其子任务将进入回收站，可恢复。",
                      action: async () => {
                        await window.localflow.call("trash_issues", {
                          issues: [
                            {
                              id: editor.task!.id,
                              revision: editor.task!.revision,
                            },
                          ],
                        });
                        discardEditor();
                      },
                    })
                  }
                >
                  移入回收站
                </button>
              </div>
            )}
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
        </ModalBoundary>
      )}
      {palette && (
        <ModalBoundary busy={busy}>
          <section
            className="modal small command-palette"
            role="dialog"
            aria-label="命令面板"
          >
            <input
              autoFocus
              aria-label="搜索命令和任务"
              placeholder="搜索命令、项目、任务…"
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
            />
            <button
              onClick={() => {
                setPalette(false);
                createTask();
              }}
            >
              新建任务 ⌘N
            </button>
            {Object.entries(screens)
              .filter(([_, name]) => name.includes(paletteQuery))
              .map(([key, name]) => (
                <button
                  key={key}
                  onClick={() => {
                    setScreen(key);
                    setPalette(false);
                  }}
                >
                  {name}
                </button>
              ))}
            {state.projects
              .filter((p) => p.name.includes(paletteQuery))
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    navigateProject(p.id);
                    setPalette(false);
                  }}
                >
                  项目 · {p.name}
                </button>
              ))}
            {state.issues
              .filter(
                (i) =>
                  !i.deleted_at &&
                  `${i.key} ${i.title}`
                    .toLowerCase()
                    .includes(paletteQuery.toLowerCase()),
              )
              .slice(0, 30)
              .map((i) => (
                <button
                  key={i.id}
                  onClick={() => {
                    openTask(i);
                    setPalette(false);
                  }}
                >
                  {i.key} · {i.title}
                </button>
              ))}
            <button onClick={() => setPalette(false)}>关闭</button>
          </section>
        </ModalBoundary>
      )}
      {savedViewName !== null && (
        <ModalBoundary busy={busy}>
          <form
            className="modal small"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await window.localflow.call("save_entity", {
                  kind: "view",
                  data: {
                    name: savedViewName,
                    filters: {
                      ...filters,
                      project_id: projectId,
                      status,
                      query: search,
                      archived,
                    },
                    sort,
                    group,
                    layout: ["list", "board", "tree"].includes(view)
                      ? view
                      : "list",
                  },
                });
                setSavedViewName(null);
                setNotice("视图已保存");
              });
            }}
          >
            <h2>保存当前视图</h2>
            <label>
              视图名称
              <input
                autoFocus
                required
                aria-label="视图名称"
                value={savedViewName}
                onChange={(e) => setSavedViewName(e.target.value)}
              />
            </label>
            <button className="primary">保存视图</button>
            <button type="button" onClick={() => setSavedViewName(null)}>
              取消
            </button>
          </form>
        </ModalBoundary>
      )}
      {sessionForm && editor?.task && (
        <ModalBoundary busy={busy}>
          <form
            className="modal small"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await window.localflow.call("save_entity", {
                  kind: "session",
                  data: {
                    issue_id: editor.task!.id,
                    title: sessionForm.title,
                    url: sessionForm.url,
                    notes: "",
                  },
                });
                setSessionForm(null);
              });
            }}
          >
            <h2>绑定对话</h2>
            <label>
              对话名称
              <input
                required
                value={sessionForm.title}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, title: e.target.value })
                }
              />
            </label>
            <label>
              对话链接
              <input
                required
                value={sessionForm.url}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, url: e.target.value })
                }
              />
            </label>
            <button className="primary">保存绑定</button>
            <button type="button" onClick={() => setSessionForm(null)}>
              取消
            </button>
          </form>
        </ModalBoundary>
      )}
      {confirmAction && (
        <ModalBoundary busy={busy}>
          <section className="modal small" role="dialog" aria-label="操作确认">
            <h2>{confirmAction.title}</h2>
            <p>{confirmAction.body}</p>
            <div className="row-actions">
              <button onClick={() => setConfirmAction(null)}>取消</button>
              <button
                className="danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await confirmAction.action();
                    setConfirmAction(null);
                  })
                }
              >
                确认操作
              </button>
            </div>
            {error && <p className="error">{error}</p>}
          </section>
        </ModalBoundary>
      )}
    </div>
  );
}

function DescriptionField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section aria-label="任务描述" className="description-field">
      <div className="modal-heading">
        <strong>描述与成果位置</strong>
        <button type="button" onClick={() => setEditing(!editing)}>
          {editing ? "预览" : "编辑"}
        </button>
      </div>
      {editing ? (
        <label>
          Markdown 内容
          <textarea
            aria-label="描述与成果位置"
            rows={14}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="背景、工作范围、成果路径或链接…"
          />
          <small>切换预览保留草稿；点击“保存任务”后保存修改。</small>
        </label>
      ) : value.trim() ? <Markdown text={value} /> : <p>暂无描述，点击“编辑”添加 Markdown 内容。</p>}
    </section>
  );
}
