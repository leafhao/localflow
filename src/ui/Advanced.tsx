import { ModalBoundary } from "./ModalBoundary";
import { RemoteBackupSettings } from "./RemoteBackupSettings";
import { ProjectDocuments } from "./ProjectDocuments";
import { appVersion } from "../core/version";
import { useEffect, useState } from "react";
import { secondsFor, duration } from "./TimeTracker";
import {
  category,
  defaultSettings,
  filterSchema,
  statuses,
  type State,
  type Entity,
  type EntityKind,
  type Issue,
  type Operation,
  type Settings,
} from "../core/model";
import { RichEditor, Markdown } from "./RichContent";
export const screens: Record<string, string> = {
  work_context: "工作上下文",
  agent_memory: "Agent 与记忆",
  views: "视图与模板",
  planning: "迭代与时间线",
  initiatives: "项目组合",
  documents: "项目文档",
  analytics: "统计分析",
  inbox: "通知收件箱",
  trash: "任务回收站",
  backup: "备份与恢复",
  settings: "设置与工作流",
};
const projectStatus: Record<string, string> = {
  planned: "计划中",
  active: "进行中",
  paused: "暂停",
  done: "已完成",
  cancelled: "已取消",
};
const healthNames: Record<string, string> = {
  on_track: "正常",
  at_risk: "有风险",
  off_track: "已偏离",
};
const day = () => new Date().toLocaleDateString("en-CA");
export function Advanced({
  screen,
  state,
  refresh,
  onIssue,
  onApplyView,
  projectId,
  embeddedDocuments = false,
}: {
  screen: string;
  state: State;
  refresh: () => Promise<void>;
  onIssue: (i: Issue) => void;
  onApplyView: (e: Entity) => void;
  projectId: string;
  embeddedDocuments?: boolean;
}) {
  const [documentProject, setDocumentProject] = useState(projectId);
  useEffect(() => {
    if (
      !["all", "workspace"].includes(documentProject) &&
      !state.projects.some((p) => p.id === documentProject)
    )
      setDocumentProject("all");
  }, [state.projects, documentProject]);
  const [editing, setEditing] = useState<{
      kind: EntityKind;
      entity?: Entity;
      data: any;
    } | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<(() => Promise<any>) | null>(null),
    [backupFiles, setBackupFiles] = useState<any[]>([]),
    [restoreName, setRestoreName] = useState(""),
    [settings, setSettings] = useState<Settings | null>(null);
  const [recoveredDraft, setRecoveredDraft] = useState<any>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("localflow-entity-draft") || "null",
      );
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (editing)
      localStorage.setItem("localflow-entity-draft", JSON.stringify(editing));
  }, [editing]);
  const closeEditor = () => {
    localStorage.removeItem("localflow-entity-draft");
    setRecoveredDraft(null);
    setEditing(null);
  };
  const api = async (
    op: Operation | Parameters<typeof window.localflow.call>[0],
    input: any = {},
  ) => {
    setBusy(true);
    setError("");
    try {
      const r = await window.localflow.call(op, input);
      await refresh();
      return r;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const run = async (fn: () => Promise<any>) => {
    try {
      await fn();
    } catch {}
  };
  const open = (kind: EntityKind, entity?: Entity) => {
    const p =
      state.projects.find((p) => !p.archived)?.id ||
      state.projects[0]?.id ||
      "";
    const defaults: any = {
      view: {
        name: "",
        filters: filterSchema.parse({}),
        sort: "priority",
        group: "status",
        layout: "list",
      },
      template: {
        name: "",
        project_id: null,
        issue: {
          title: "",
          description: "",
          status: "todo",
          priority: 2,
          estimate: 0,
          labels: [],
        },
      },
      cycle: {
        name: "",
        project_id: p,
        start_date: day(),
        end_date: day(),
        archived: false,
      },
      document: {
        title: "",
        project_id: ["all", "workspace"].includes(documentProject)
          ? null
          : documentProject,
        body: "",
      },
      member: { name: "", color: "#8580f9" },
      initiative: {
        name: "",
        description: "",
        project_ids: [],
        status: "planned",
        start_date: "",
        target_date: "",
      },
      rule: {
        name: "",
        enabled: true,
        event: "issue_created",
        project_id: null,
        when_status: "",
        when_label: "",
        set_status: "",
        set_priority: -1,
        set_assignee: "",
        add_label: "",
        notify: true,
      },
      session: { issue_id: "", title: "", url: "", notes: "" },
      project_update: { project_id: p, body: "", health: "on_track" },
    };
    setEditing({
      kind,
      entity,
      data: structuredClone(entity?.data || defaults[kind]),
    });
    setError("");
  };
  const items = (kind: EntityKind) =>
    state.entities.filter((e) => e.kind === kind);
  const remove = (e: Entity) =>
    setConfirm(
      () => () => api("delete_entity", { id: e.id, revision: e.revision }),
    );
  const entityCard = (e: Entity, extra?: React.ReactNode) => (
    <article className="feature-card" key={e.id}>
      <div>
        <span className="eyebrow">
          {e.kind === "cycle"
            ? `${e.data.start_date} → ${e.data.end_date}`
            : state.projects.find((p) => p.id === e.data.project_id)?.name ||
              "工作区"}
        </span>
        <h3>{e.data.name || e.data.title || "进展记录"}</h3>
        {extra}
      </div>
      <div className="row-actions">
        {e.kind === "view" && (
          <button onClick={() => onApplyView(e)}>打开视图</button>
        )}
        <button onClick={() => open(e.kind, e)}>编辑</button>
        <button onClick={() => remove(e)}>删除</button>
      </div>
    </article>
  );
  const active = state.issues.filter((i) => !i.deleted_at && !i.archived),
    closed = (i: Issue) =>
      ["done", "cancelled"].includes(category(state.settings, i.status));
  const section = (title: string, kind: EntityKind) => (
    <div className="section-heading">
      <h2>{title}</h2>
      <button onClick={() => open(kind)}>
        ＋ 新建{title.replace("管理", "")}
      </button>
    </div>
  );
  const setField = (path: string, value: any) =>
    setEditing((e) => {
      if (!e) return e;
      const data = structuredClone(e.data),
        parts = path.split(".");
      let current = data;
      for (const p of parts.slice(0, -1))
        current = current[p] ?? (current[p] = {});
      current[parts.at(-1)!] = value;
      return { ...e, data };
    });
  const get = (path: string) =>
    path.split(".").reduce((o, k) => o?.[k], editing?.data);
  const field = (
    label: string,
    path: string,
    options?: [string, string][],
    type = "text",
  ) => (
    <label key={path}>
      {label}
      {options ? (
        <select
          aria-label={label}
          value={get(path) ?? ""}
          onChange={(e) =>
            setField(
              path,
              ["priority", "set_priority", "issue.priority"].includes(path) ||
                path === "filters.priority"
                ? Number(e.target.value)
                : e.target.value,
            )
          }
        >
          {options.map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      ) : type === "textarea" ? (
        <textarea
          aria-label={label}
          rows={5}
          value={get(path) || ""}
          onChange={(e) => setField(path, e.target.value)}
        />
      ) : (
        <input
          aria-label={label}
          type={type}
          value={get(path) ?? ""}
          onChange={(e) =>
            setField(
              path,
              type === "number" ? Number(e.target.value) : e.target.value,
            )
          }
        />
      )}
    </label>
  );
  const projectOpts: [string, string][] = [
      ["", "工作区 / 全部项目"],
      ...state.projects.map((p) => [p.id, p.name] as [string, string]),
    ],
    statusOpts: [string, string][] = [
      ["", "不限"],
      ...state.settings.workflow.map((w) => [w.id, w.name] as [string, string]),
    ],
    memberOpts: [string, string][] = [
      ["", "不改变"],
      ["none", "未分配"],
      ...items("member").map((e) => [e.id, e.data.name] as [string, string]),
    ];
  return (
    <section className={`advanced-page ${embeddedDocuments ? "project-document-page" : ""}`}>
      {!embeddedDocuments && <div className="section-heading">
        <div>
          <div className="eyebrow">LOCAL WORKSPACE</div>
          <h1>{screens[screen]}</h1>
        </div>
        {screen === "inbox" && (
          <button
            onClick={() =>
              void run(async () => {
                for (const e of items("notification").filter(
                  (e) => !e.data.read,
                ))
                  await api("save_entity", {
                    id: e.id,
                    revision: e.revision,
                    kind: e.kind,
                    data: { ...e.data, read: true },
                  });
              })
            }
          >
            全部标为已读
          </button>
        )}
      </div>}
      {recoveredDraft && !editing && (
        <div className="banner">
          有一份未保存的记录草稿。
          <button
            onClick={() => {
              setEditing(recoveredDraft);
              setRecoveredDraft(null);
            }}
          >
            恢复记录草稿
          </button>
          <button onClick={closeEditor}>放弃记录草稿</button>
        </div>
      )}
      {error && (
        <p role="alert" className="banner error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="banner success">
          {notice}
        </p>
      )}
      {screen === "views" && (
        <>
          {section("保存视图", "view")}
          {items("view").map((e) =>
            entityCard(
              e,
              <p className="muted">
                {e.data.layout === "tree"
                  ? "任务树"
                  : e.data.layout === "board"
                    ? "看板"
                    : "列表"}{" "}
                · {e.data.filters.query || "全部符合条件的任务"}
              </p>,
            ),
          )}
          {section("任务模板", "template")}
          {items("template").map((e) =>
            entityCard(
              e,
              <p className="muted">
                {e.data.issue.title ||
                  e.data.issue.description ||
                  "创建任务时可从模板填入内容与验收条件"}
              </p>,
            ),
          )}
        </>
      )}
      {screen === "planning" && (
        <>
          {section("迭代", "cycle")}
          {items("cycle").map((e) => {
            const tasks = active.filter((i) => i.cycle_id === e.id),
              done = tasks.filter(closed),
              estimate = tasks.reduce((s, i) => s + i.estimate, 0);
            return entityCard(
              e,
              <>
                <p className="muted">
                  {done.length}/{tasks.length} 已关闭 · 工作量 {estimate} 点
                  {e.data.archived ? " · 已归档" : ""}
                </p>
                <progress max={tasks.length || 1} value={done.length} />
                <label>
                  未完成任务结转
                  <select
                    aria-label={`结转 ${e.data.name}`}
                    defaultValue=""
                    onChange={(ev) => {
                      const id = ev.target.value;
                      if (id)
                        void run(async () => {
                          const pending = tasks.filter((i) => !closed(i));
                          if (!pending.length) {
                            setNotice("没有需要结转的未完成任务");
                            return;
                          }
                          await api("bulk_update", {
                            issues: pending.map((i) => ({
                              id: i.id,
                              revision: i.revision,
                            })),
                            patch: { cycle_id: id },
                          });
                          setNotice("未完成任务已结转");
                        });
                    }}
                  >
                    <option value="">选择目标迭代</option>
                    {items("cycle")
                      .filter(
                        (x) =>
                          x.id !== e.id &&
                          x.data.project_id === e.data.project_id,
                      )
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.data.name}
                        </option>
                      ))}
                  </select>
                </label>
              </>,
            );
          })}
          <div className="section-heading">
            <h2>项目时间线</h2>
            <p className="muted">按项目起止日期排列</p>
          </div>
          <Timeline state={state} />
        </>
      )}
      {screen === "initiatives" && (
        <>
          {section("项目组合", "initiative")}
          {items("initiative").map((e) => {
            const tasks = active.filter((i) =>
              e.data.project_ids.includes(i.project_id),
            );
            return entityCard(
              e,
              <>
                <Markdown text={e.data.description} />
                <p className="muted">
                  {e.data.project_ids
                    .map(
                      (id: string) =>
                        state.projects.find((p) => p.id === id)?.name,
                    )
                    .join(" · ")}{" "}
                  · {tasks.filter(closed).length}/{tasks.length} 已关闭
                </p>
              </>,
            );
          })}
          {section("项目进展", "project_update")}
          {items("project_update")
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map((e) =>
              entityCard(
                e,
                <>
                  <strong>{healthNames[e.data.health]}</strong>
                  <Markdown text={e.data.body} />
                </>,
              ),
            )}
        </>
      )}
      {screen === "documents" && (
        <ProjectDocuments
          scoped={embeddedDocuments}
          state={state}
          projectId={documentProject}
          onProject={setDocumentProject}
          onNew={() => open("document")}
          onEdit={(e) => open("document", e)}
          onDelete={remove}
          refresh={refresh}
        />
      )}
      {screen === "analytics" && <Analytics state={state} />}
      {screen === "inbox" && (
        <>
          <p className="section-note">
            应用运行时每分钟检查到期任务；关闭窗口后可在后台继续，完全退出后停止。系统弹窗还需要
            macOS 授权，所有提醒都会保留在此。
          </p>
          <button
            onClick={() =>
              void run(async () => {
                const result = await api("tick");
                setNotice(`检查完成，新增 ${result.length} 条提醒`);
              })
            }
          >
            立即检查到期任务
          </button>
          {items("notification")
            .filter((e) => !e.data.dedupe.startsWith("rules-due:"))
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map((e) => (
              <article
                className={`feature-card ${e.data.read ? "read" : ""}`}
                key={e.id}
              >
                <div>
                  <h3>
                    {!e.data.read && "● "}
                    {e.data.title}
                  </h3>
                  <p>{e.data.body}</p>
                  <small>{new Date(e.created_at).toLocaleString()}</small>
                </div>
                <div className="row-actions">
                  {e.data.issue_id && (
                    <button
                      onClick={() => {
                        const i = state.issues.find(
                          (i) => i.id === e.data.issue_id,
                        );
                        if (i) onIssue(i);
                      }}
                    >
                      查看任务
                    </button>
                  )}
                  <button
                    onClick={() =>
                      void run(() =>
                        api("save_entity", {
                          kind: e.kind,
                          id: e.id,
                          revision: e.revision,
                          data: { ...e.data, read: !e.data.read },
                        }),
                      )
                    }
                  >
                    {e.data.read ? "标为未读" : "标为已读"}
                  </button>
                </div>
              </article>
            ))}
        </>
      )}
      {screen === "trash" && (
        <>
          <p className="section-note">
            删除任务时，其子任务一起进入回收站。恢复子任务前请先恢复父任务；也可以先恢复父任务及全部子任务。
          </p>
          {state.issues
            .filter((i) => i.deleted_at)
            .map((i) => (
              <article className="feature-card" key={i.id}>
                <div>
                  <h3>
                    {i.key} · {i.title}
                  </h3>
                  <p className="muted">
                    {new Date(i.deleted_at!).toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() =>
                    void run(async () => {
                      const ids = new Set([i.id]);
                      let n = -1;
                      while (n !== ids.size) {
                        n = ids.size;
                        for (const t of state.issues)
                          if (t.parent_id && ids.has(t.parent_id))
                            ids.add(t.id);
                      }
                      await api("restore_issues", {
                        issues: state.issues
                          .filter((t) => ids.has(t.id) && t.deleted_at)
                          .map((t) => ({ id: t.id, revision: t.revision })),
                      });
                    })
                  }
                >
                  恢复任务与子任务
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    setConfirm(
                      () => () =>
                        api("purge_issues", {
                          issues: [{ id: i.id, revision: i.revision }],
                          token: state.workspaceRevision,
                        }),
                    )
                  }
                >
                  永久删除
                </button>
              </article>
            ))}
        </>
      )}
      {screen === "backup" && (
        <>
          <RemoteBackupSettings />
          <p className="section-note">
            完整备份包含项目、任务、文档、设置和本地附件。恢复前会再次备份当前工作区；恢复与撤销会检查并发变化。
          </p>
          <div className="row-actions">
            <button
              onClick={() =>
                void run(async () => {
                  const p = await api("export_bundle");
                  if (p) setNotice(`完整备份已保存：${p}`);
                })
              }
            >
              导出完整备份
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  const files = await api("list_backups");
                  setBackupFiles(files);
                })
              }
            >
              查看备份记录
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await api("restore_bundle", {
                    token: state.workspaceRevision,
                  });
                  if (r) setNotice("工作区已恢复，可使用撤销返回恢复前状态");
                })
              }
            >
              从备份恢复…
            </button>
            <button
              disabled={!state.canUndo}
              onClick={() =>
                void run(async () => {
                  await api("undo", { token: state.workspaceRevision });
                  setNotice("最近操作已撤销");
                })
              }
            >
              撤销最近操作
            </button>
          </div>
          {backupFiles.map((f) => (
            <div key={f.name} className="feature-card">
              <span>
                {f.name}
                <small>{Math.ceil(f.size / 1024)} KB</small>
              </span>
              <button
                onClick={() =>
                  void run(() => api("reveal_backup", { name: f.name }))
                }
              >
                在 Finder 中查看
              </button>
            </div>
          ))}
          <p className="muted">当前数据目录：{state.dataDir}</p>
        </>
      )}
      {screen === "settings" && (
        <>
          {section("本地负责人", "member")}
          <p className="section-note">
            人员用于分配与筛选，不代表登录账户或访问权限。
          </p>
          {items("member").map((e) => entityCard(e))}
          <div className="section-heading">
            <h2>任务工作流</h2>
            <button
              onClick={() => setSettings(structuredClone(state.settings))}
            >
              编辑工作流
            </button>
          </div>
          <p className="muted">
            {state.settings.workflow.map((w) => w.name).join(" → ")}
          </p>
          {section("本地自动化规则", "rule")}
          <p className="section-note">
            支持创建、状态变更、逾期触发；规则每次只执行一轮，修改任务时仍受验收与依赖约束。
          </p>
          {items("rule").map((e) =>
            entityCard(
              e,
              <p className="muted">{e.data.enabled ? "已启用" : "已停用"}</p>,
            ),
          )}
          <div className="section-heading">
            <h2>桌面与通知</h2>
          </div>
          <p className="muted">
            系统通知需要允许 LocalFlow
            发送通知。若已送达但没有横幅，请检查通知样式和专注模式；应用内收件箱始终保留提醒。
          </p>
          <button onClick={() => void run(() => api("notification_settings"))}>
            打开系统通知设置
          </button>
          <div className="row-actions">
            <button
              onClick={() =>
                void run(async () => {
                  await api("desktop_preferences", { login: true });
                  setNotice("已启用登录后启动（可在 macOS 登录项中管理）");
                })
              }
            >
              登录后启动
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  await api("desktop_preferences", { login: false });
                  setNotice("已关闭登录后启动");
                })
              }
            >
              关闭登录启动
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await api("test_notification");
                  setNotice(r.message);
                })
              }
            >
              测试系统通知
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  await api("reveal_app");
                })
              }
            >
              查看本机 App 位置
            </button>
          </div>
          <p className="section-note">
            版本 {appVersion} · 本地离线运行。离线环境可用新 App
            文件手动替换更新；不启用联网自动更新。关闭窗口保留后台提醒，使用应用菜单“退出”结束进程。
          </p>
        </>
      )}
      {editing && (
        <ModalBoundary busy={busy}>
          <form
            className="modal small entity-modal"
            role="dialog"
            aria-label="记录编辑"
            onSubmit={(ev) => {
              ev.preventDefault();
              void run(async () => {
                const data = structuredClone(editing.data);
                if ("project_id" in data && !data.project_id)
                  data.project_id = null;
                await api("save_entity", {
                  kind: editing.kind,
                  data,
                  ...(editing.entity
                    ? {
                        id: editing.entity.id,
                        revision: editing.entity.revision,
                      }
                    : {}),
                });
                closeEditor();
              });
            }}
          >
            <div className="modal-heading">
              <h2>
                {editing.entity ? "编辑" : "新建"}
                {
                  (
                    {
                      view: "视图",
                      template: "模板",
                      cycle: "迭代",
                      document: "文档",
                      member: "负责人",
                      initiative: "项目组合",
                      rule: "规则",
                      session: "对话绑定",
                      project_update: "项目进展",
                    } as any
                  )[editing.kind]
                }
              </h2>
              <button type="button" onClick={closeEditor}>
                取消
              </button>
            </div>
            {editing.kind !== "project_update" &&
              field(
                editing.kind === "document" ? "文档标题" : "名称",
                editing.kind === "document" ? "title" : "name",
              )}
            {[
              "cycle",
              "document",
              "template",
              "rule",
              "project_update",
            ].includes(editing.kind) &&
              field(
                "所属项目",
                "project_id",
                ["cycle", "project_update"].includes(editing.kind)
                  ? projectOpts.slice(1)
                  : editing.kind === "document"
                    ? [
                        ["", "工作区文档（未关联项目）"],
                        ...projectOpts.slice(1),
                      ]
                    : projectOpts,
              )}
            {["cycle", "initiative"].includes(editing.kind) && (
              <div className="field-grid">
                {field("开始日期", "start_date", undefined, "date")}
                {field(
                  "结束日期",
                  editing.kind === "cycle" ? "end_date" : "target_date",
                  undefined,
                  "date",
                )}
              </div>
            )}
            {editing.kind === "cycle" && (
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={get("archived")}
                  onChange={(e) => setField("archived", e.target.checked)}
                />
                归档迭代
              </label>
            )}
            {editing.kind === "member" &&
              field("颜色", "color", undefined, "color")}
            {editing.kind === "initiative" && (
              <>
                {field("说明", "description", undefined, "textarea")}
                {field("状态", "status", [
                  ["planned", "计划中"],
                  ["active", "进行中"],
                  ["done", "已完成"],
                ])}
                <div>
                  关联项目
                  {state.projects.map((p) => (
                    <label className="check-row" key={p.id}>
                      <input
                        type="checkbox"
                        checked={get("project_ids").includes(p.id)}
                        onChange={(e) =>
                          setField(
                            "project_ids",
                            e.target.checked
                              ? [...get("project_ids"), p.id]
                              : get("project_ids").filter(
                                  (v: string) => v !== p.id,
                                ),
                          )
                        }
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              </>
            )}
            {editing.kind === "document" && (
              <RichEditor
                label="文档内容"
                value={get("body")}
                onChange={(v) => setField("body", v)}
              />
            )}
            {editing.kind === "project_update" && (
              <>
                {field("项目健康度", "health", Object.entries(healthNames))}
                <RichEditor
                  label="进展内容"
                  value={get("body")}
                  onChange={(v) => setField("body", v)}
                />
              </>
            )}
            {editing.kind === "template" && (
              <>
                {field("预填任务标题", "issue.title")}
                {field("预填描述", "issue.description", undefined, "textarea")}
                {field("预填估算点数", "issue.estimate", undefined, "number")}
                <label>
                  预填验收条件（每行一项）
                  <textarea
                    value={(get("issue.checks") || [])
                      .map((c: any) => c.text)
                      .join("\n")}
                    onChange={(e) =>
                      setField(
                        "issue.checks",
                        e.target.value
                          .split("\n")
                          .filter(Boolean)
                          .map((text, index) => ({
                            id:
                              get("issue.checks")?.[index]?.id ||
                              crypto.randomUUID(),
                            text,
                            done: false,
                          })),
                      )
                    }
                  />
                </label>
                <div className="field-grid">
                  {field("初始状态", "issue.status", statusOpts.slice(1))}
                  {field("优先级", "issue.priority", [
                    ["0", "紧急"],
                    ["1", "高"],
                    ["2", "普通"],
                    ["3", "低"],
                  ])}
                </div>
              </>
            )}
            {editing.kind === "view" && (
              <>
                {field("项目范围", "filters.project_id", [
                  ["all", "全部项目"],
                  ...projectOpts.slice(1),
                ])}
                {field("关键词", "filters.query")}
                <div className="field-grid">
                  {field("状态", "filters.status", [
                    ["all", "所有状态"],
                    ...statusOpts.slice(1),
                  ])}
                  {field("优先级", "filters.priority", [
                    ["-1", "全部"],
                    ["0", "紧急"],
                    ["1", "高"],
                    ["2", "普通"],
                    ["3", "低"],
                  ])}
                  {field("标签", "filters.label")}
                  {field("负责人", "filters.assignee_id", [
                    ["all", "全部"],
                    ...memberOpts.slice(1),
                  ])}
                  {field("日期范围", "filters.due", [
                    ["any", "不限"],
                    ["overdue", "已逾期"],
                    ["today", "今天到期"],
                    ["week", "未来七天"],
                  ])}
                  {field("布局", "layout", [
                    ["list", "列表"],
                    ["board", "看板"],
                    ["tree", "任务树"],
                  ])}
                  {field("排序", "sort", [
                    ["priority", "优先级"],
                    ["updated", "更新时间"],
                    ["due", "截止日期"],
                    ["title", "标题"],
                    ["rank", "手动排序"],
                  ])}
                  {field("分组", "group", [
                    ["status", "状态"],
                    ["project", "项目"],
                    ["priority", "优先级"],
                    ["assignee", "负责人"],
                    ["none", "不分组"],
                  ])}
                </div>
              </>
            )}
            {editing.kind === "rule" && (
              <>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={get("enabled")}
                    onChange={(e) => setField("enabled", e.target.checked)}
                  />
                  启用规则
                </label>
                {field("触发时机", "event", [
                  ["issue_created", "任务创建"],
                  ["issue_status_changed", "状态变更"],
                  ["issue_overdue", "任务逾期"],
                ])}
                {field("匹配状态", "when_status", statusOpts)}
                {field("匹配标签", "when_label")}
                {field("设为状态", "set_status", [
                  ["", "不改变"],
                  ...statusOpts.slice(1),
                ])}
                {field("设为优先级", "set_priority", [
                  ["-1", "不改变"],
                  ["0", "紧急"],
                  ["1", "高"],
                  ["2", "普通"],
                  ["3", "低"],
                ])}
                {field("分配给", "set_assignee", memberOpts)}
                {field("增加标签", "add_label")}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={get("notify")}
                    onChange={(e) => setField("notify", e.target.checked)}
                  />
                  产生通知
                </label>
              </>
            )}
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy}>
              保存记录
            </button>
          </form>
        </ModalBoundary>
      )}
      {settings && (
        <ModalBoundary busy={busy}>
          <section
            className="modal small entity-modal"
            role="dialog"
            aria-label="工作流设置"
          >
            <div className="modal-heading">
              <h2>工作流设置</h2>
              <button onClick={() => setSettings(null)}>取消</button>
            </div>
            <p className="muted">
              基础六类状态保留；可以改显示名称，或在类别中新增状态。
            </p>
            {settings.workflow.map((w, index) => (
              <div className="workflow-row" key={w.id}>
                <input
                  aria-label={`状态名称 ${index + 1}`}
                  value={w.name}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      workflow: settings.workflow.map((x) =>
                        x.id === w.id ? { ...x, name: e.target.value } : x,
                      ),
                    })
                  }
                />
                <select
                  disabled={(statuses as readonly string[]).includes(w.id)}
                  value={w.category}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      workflow: settings.workflow.map((x) =>
                        x.id === w.id
                          ? { ...x, category: e.target.value as any }
                          : x,
                      ),
                    })
                  }
                >
                  {defaultSettings().workflow.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                {!(statuses as readonly string[]).includes(w.id) && (
                  <button
                    onClick={() =>
                      setSettings({
                        ...settings,
                        workflow: settings.workflow.filter(
                          (x) => x.id !== w.id,
                        ),
                      })
                    }
                  >
                    移除
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={() =>
                setSettings({
                  ...settings,
                  workflow: [
                    ...settings.workflow,
                    {
                      id: crypto.randomUUID(),
                      name: "新状态",
                      category: "in_progress",
                    },
                  ],
                })
              }
            >
              ＋ 新增状态
            </button>
            <label className="check-row">
              <input
                type="checkbox"
                checked={settings.notifications}
                onChange={(e) =>
                  setSettings({ ...settings, notifications: e.target.checked })
                }
              />
              启用系统提醒（通知收件箱仍保留）
            </label>
            {error && <p className="error">{error}</p>}
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api("update_settings", { settings });
                  setSettings(null);
                })
              }
            >
              保存工作流
            </button>
          </section>
        </ModalBoundary>
      )}
      {confirm && (
        <ModalBoundary busy={busy}>
          <section className="modal small">
            <h2>确认删除这条记录？</h2>
            <p className="section-note">
              相关任务不会被删除。周期或负责人被删除时，任务中对应分配会清空；可撤销最近操作。
            </p>
            <div className="row-actions">
              <button onClick={() => setConfirm(null)}>取消</button>
              <button
                className="danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await confirm();
                    setConfirm(null);
                  })
                }
              >
                确认删除
              </button>
            </div>
          </section>
        </ModalBoundary>
      )}
    </section>
  );
}
function Timeline({ state }: { state: State }) {
  const rows = state.projects
    .filter((p) => !p.archived && p.start_date && p.target_date)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  if (!rows.length)
    return (
      <p className="empty compact">
        在项目设置中填写开始和结束日期，即可显示时间线。
      </p>
    );
  const min = Math.min(...rows.map((p) => Date.parse(p.start_date))),
    max = Math.max(...rows.map((p) => Date.parse(p.target_date))),
    span = Math.max(86400000, max - min);
  return (
    <div className="timeline">
      <div className="timeline-scale">
        <span>{new Date(min).toLocaleDateString()}</span>
        <span>{new Date(max).toLocaleDateString()}</span>
      </div>
      {rows.map((p) => (
        <div className="timeline-row" key={p.id}>
          <div>
            <strong>{p.name}</strong>
            <small>{projectStatus[p.status]}</small>
          </div>
          <div className="timeline-track">
            <span
              style={{
                left: `${((Date.parse(p.start_date) - min) / span) * 90}%`,
                width: `${Math.max(4, ((Date.parse(p.target_date) - Date.parse(p.start_date)) / span) * 90)}%`,
                background: p.color,
              }}
              title={`${p.start_date} → ${p.target_date}`}
            >
              {p.start_date.slice(5)} → {p.target_date.slice(5)}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
function Analytics({ state }: { state: State }) {
  const active = state.issues.filter((i) => !i.deleted_at && !i.archived),
    done = active.filter((i) => category(state.settings, i.status) === "done"),
    overdue = active.filter(
      (i) =>
        !["done", "cancelled"].includes(category(state.settings, i.status)) &&
        i.due_date &&
        i.due_date < day(),
    );
  const dates = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 13 + i);
    return d.toISOString().slice(0, 10);
  });
  const counts = dates.map(
      (date) =>
        new Set(
          state.events
            .filter(
              (e) =>
                e.created_at.slice(0, 10) === date &&
                e.action === "更新任务" &&
                category(state.settings, JSON.parse(e.detail).patch?.status) ===
                  "done",
            )
            .map((e) => e.issue_id),
        ).size,
    ),
    max = Math.max(1, ...counts);
  return (
    <>
      <div className="analytics-metrics">
        {[
          ["活跃任务", active.length],
          ["已完成", done.length],
          ["逾期", overdue.length],
          ["总估算点数", active.reduce((s, i) => s + i.estimate, 0)],
        ].map(([label, value]) => (
          <article className="metric" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <article className="feature-card chart-card">
        <h3>近 14 天完成活动</h3>
        <p className="muted">
          按日期对完成事件的任务 ID
          去重；重新打开后再次完成会出现在不同日期。时间按活动 UTC 日期统计。
        </p>
        <div className="bar-chart">
          {dates.map((d, index) => (
            <div key={d}>
              <span>{counts[index]}</span>
              <i style={{ height: `${(counts[index] / max) * 120 + 2}px` }} />
              <small>{d.slice(5)}</small>
            </div>
          ))}
        </div>
      </article>
      <article className="feature-card">
        <h3>实际工时</h3>
        <strong>
          {duration(
            state.entities
              .filter((e) => e.kind === "time_entry" && e.data.ended_at)
              .reduce((sum, e) => sum + secondsFor(e), 0),
          )}
        </strong>
        <small>统计已停止或手动补录的全部工时；不含正在运行的计时。</small>
      </article>
      <h2>项目进度</h2>
      {state.projects.map((p) => {
        const tasks = active.filter((i) => i.project_id === p.id),
          closed = tasks.filter((i) =>
            ["done", "cancelled"].includes(category(state.settings, i.status)),
          );
        return (
          <article className="feature-card" key={p.id}>
            <span>
              {p.name}
              <small>{healthNames[p.health]}</small>
            </span>
            <div>
              <progress max={tasks.length || 1} value={closed.length} />
              <p>
                {closed.length}/{tasks.length} 已关闭（含取消）
              </p>
            </div>
          </article>
        );
      })}
      <h2>负责人工作量</h2>
      {[
        ...state.entities
          .filter((e) => e.kind === "member")
          .map((e) => ({ id: e.id, name: e.data.name })),
        { id: null, name: "未分配" },
      ].map((m) => {
        const items = active.filter(
          (i) =>
            i.assignee_id === m.id &&
            !["done", "cancelled"].includes(category(state.settings, i.status)),
        );
        return (
          <article className="feature-card" key={m.id || "none"}>
            <span>{m.name}</span>
            <strong>
              {items.length} 项 / {items.reduce((s, i) => s + i.estimate, 0)} 点
            </strong>
          </article>
        );
      })}
    </>
  );
}
