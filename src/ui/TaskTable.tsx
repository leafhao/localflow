import { useState } from "react";
import type { Issue, State } from "../core/model";
export function TaskTable({
  tasks,
  state,
  layout,
  group,
  selected,
  onSelect,
  onOpen,
  onReorder,
  onStatus,
  onPriority,
  busy,
}: {
  tasks: Issue[];
  state: State;
  layout: string;
  group: string;
  selected: string[];
  onSelect: (id: string) => void;
  onOpen: (i: Issue) => void;
  onReorder: (id: string, delta: number) => void;
  onStatus: (i: Issue, status: string) => void;
  onPriority: (i: Issue, priority: number) => void;
  busy: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const children = (id: string) => tasks.filter((i) => i.parent_id === id);
  const name = (i: Issue) =>
    group === "project"
      ? state.projects.find((p) => p.id === i.project_id)?.name || "项目"
      : group === "priority"
        ? ["紧急", "高", "普通", "低"][i.priority]
        : group === "assignee"
          ? state.entities.find((e) => e.id === i.assignee_id)?.data.name ||
            "未分配"
          : group === "none"
            ? "全部任务"
            : state.settings.workflow.find((w) => w.id === i.status)?.name ||
              i.status;
  const groups = layout === "tree" ? ["任务树"] : [...new Set(tasks.map(name))];
  const row = (t: Issue, depth = 0): React.ReactNode => {
    const kids = children(t.id),
      closed = collapsed.has(t.id);
    const parent =
      layout === "tree" &&
      !tasks.some((i) => i.id === t.parent_id) &&
      state.issues.find((i) => i.id === t.parent_id);
    return (
      <div key={t.id}>
        <div className="list-row">
          <span style={{ paddingLeft: depth * 18 }}>
            <input
              type="checkbox"
              aria-label={`选择 ${t.key}`}
              checked={selected.includes(t.id)}
              onChange={() => onSelect(t.id)}
            />
            {layout === "tree" && (
              <button
                className="tree-toggle"
                aria-label={`${closed ? "展开" : "折叠"} ${t.key}`}
                aria-expanded={!closed}
                disabled={!kids.length}
                onClick={() =>
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(t.id)) next.delete(t.id);
                    else next.add(t.id);
                    return next;
                  })
                }
              >
                {kids.length ? (closed ? "▸" : "▾") : "·"}
              </button>
            )}
            <button
              className="task-title-button"
              aria-label={`${t.key} ${t.title}`}
              title={t.title}
              onClick={() => onOpen(t)}
            >
              <small>{t.key}</small>
              <span>
                {t.title}
                {parent && (
                  <small className="parent-context">
                    上级：{parent.key} {parent.title}
                  </small>
                )}
              </span>
            </button>
            <span className="reorder-controls">
              <button
                aria-label={`上移 ${t.key}`}
                onClick={() => onReorder(t.id, -1)}
              >
                ↑
              </button>
              <button
                aria-label={`下移 ${t.key}`}
                onClick={() => onReorder(t.id, 1)}
              >
                ↓
              </button>
            </span>
          </span>
          <select
            aria-label={`${t.key} 状态`}
            value={t.status}
            disabled={busy}
            onChange={(e) => onStatus(t, e.target.value)}
          >
            {state.settings.workflow.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <select
            aria-label={`${t.key} 优先级`}
            value={t.priority}
            disabled={busy}
            onChange={(e) => onPriority(t, Number(e.target.value))}
          >
            {["紧急", "高", "普通", "低"].map((v, i) => (
              <option key={i} value={i}>
                {v}
              </option>
            ))}
          </select>
          <span>{t.due_date || "—"}</span>
        </div>
        {layout === "tree" && !closed && kids.map((i) => row(i, depth + 1))}
      </div>
    );
  };
  return (
    <div className="task-list">
      {layout === "tree" && (
        <div className="tree-actions">
          <button onClick={() => setCollapsed(new Set())}>展开全部</button>
          <button
            onClick={() =>
              setCollapsed(
                new Set(
                  tasks.filter((t) => children(t.id).length).map((t) => t.id),
                ),
              )
            }
          >
            折叠全部
          </button>
          <span className="muted">
            筛选时保留匹配任务，上级任务不匹配时显示其来源。
          </span>
        </div>
      )}
      <div className="list-head">
        <span>任务 · 点击标题查看详情</span>
        <span>状态 · 可直接修改</span>
        <span>优先级</span>
        <span>截止日期</span>
      </div>
      {groups.map((g) => (
        <section key={g}>
          {layout !== "tree" && group !== "none" && (
            <div className="list-group">{g}</div>
          )}
          {tasks
            .filter((t) =>
              layout === "tree"
                ? !t.parent_id || !tasks.some((i) => i.id === t.parent_id)
                : name(t) === g,
            )
            .map((t) => row(t))}
        </section>
      ))}
      {!tasks.length && (
        <div className="empty compact">
          没有符合筛选条件的任务，可清除筛选后重试。
        </div>
      )}
    </div>
  );
}
