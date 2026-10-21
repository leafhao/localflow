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
}: {
  tasks: Issue[];
  state: State;
  layout: string;
  group: string;
  selected: string[];
  onSelect: (id: string) => void;
  onOpen: (i: Issue) => void;
  onReorder: (id: string, delta: number) => void;
}) {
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
  const row = (t: Issue, depth = 0): React.ReactNode => (
    <div key={t.id}>
      <div
        role="button"
        tabIndex={0}
        className="list-row"
        onClick={() => onOpen(t)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onOpen(t);
        }}
      >
        <span style={{ paddingLeft: depth * 22 }}>
          <input
            type="checkbox"
            aria-label={`选择 ${t.key}`}
            checked={selected.includes(t.id)}
            onClick={(e) => e.stopPropagation()}
            onChange={() => onSelect(t.id)}
          />
          {depth > 0 && <span className="muted">↳</span>}
          <small>{t.key}</small>
          {t.title}
          <button
            aria-label={`上移 ${t.key}`}
            onClick={(e) => {
              e.stopPropagation();
              onReorder(t.id, -1);
            }}
          >
            ↑
          </button>
          <button
            aria-label={`下移 ${t.key}`}
            onClick={(e) => {
              e.stopPropagation();
              onReorder(t.id, 1);
            }}
          >
            ↓
          </button>
        </span>
        <span>
          {state.settings.workflow.find((w) => w.id === t.status)?.name ||
            t.status}
        </span>
        <span>{["紧急", "高", "普通", "低"][t.priority]}</span>
        <span>{t.due_date || "—"}</span>
      </div>
      {layout === "tree" &&
        tasks.filter((i) => i.parent_id === t.id).map((i) => row(i, depth + 1))}
    </div>
  );
  return (
    <div className="task-list">
      <div className="list-head">
        <span>任务</span>
        <span>状态</span>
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
        <div className="empty compact">没有符合筛选条件的任务</div>
      )}
    </div>
  );
}
