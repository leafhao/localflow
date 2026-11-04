import { useState } from "react";
import type { Entity, State } from "../core/model";
import { ModalBoundary } from "./ModalBoundary";
import { Attachments, Markdown } from "./RichContent";

export function ProjectDocuments({
  state,
  projectId,
  onProject,
  onNew,
  onEdit,
  onDelete,
  refresh,
  scoped = false,
}: {
  scoped?: boolean;
  state: State;
  projectId: string;
  onProject: (id: string) => void;
  onNew: () => void;
  onEdit: (e: Entity) => void;
  onDelete: (e: Entity) => void;
  refresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const documents = state.entities.filter((e) => e.kind === "document");
  const files = (id: string) =>
    state.entities.filter(
      (e) =>
        e.kind === "attachment" &&
        e.data.owner_type === "document" &&
        e.data.owner_id === id,
    ).length;
  const projectName = (id: string | null) =>
    !id
      ? "工作区文档（未关联项目）"
      : state.projects.find((p) => p.id === id)?.name || "原项目不可用";
  const scope = (e: Entity) => e.data.project_id || "workspace";
  const text = query.trim().toLocaleLowerCase();
  const filtered = documents
    .filter(
      (e) =>
        (projectId === "all" || scope(e) === projectId) &&
        (!text ||
          `${e.data.title}\n${e.data.body}`.toLocaleLowerCase().includes(text)),
    )
    .sort(
      (a, b) =>
        b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
    );
  const groups = [
    ...new Set([
      ...state.projects.map((p) => p.id),
      ...documents.map(scope),
      "workspace",
    ]),
  ].filter((id) =>
    projectId === "all"
      ? filtered.some((e) => scope(e) === id)
      : id === projectId,
  );
  const current = documents.find((e) => e.id === opened);
  const date = (value: string) =>
    new Date(value).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <div className="project-documents">
      <div className="document-toolbar">
        {!scoped && <label>
          文档所属项目
          <select
            aria-label="文档所属项目"
            value={projectId}
            onChange={(e) => onProject(e.target.value)}
          >
            <option value="all">全部项目 · {documents.length} 篇</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.archived ? "（已归档）" : ""} ·{" "}
                {documents.filter((e) => e.data.project_id === p.id).length} 篇
              </option>
            ))}
            <option value="workspace">
              工作区文档（未关联项目） ·{" "}
              {documents.filter((e) => !e.data.project_id).length} 篇
            </option>
          </select>
        </label>}
        <label className="document-search">
          搜索文档
          <input
            type="search"
            aria-label="搜索项目文档"
            placeholder="搜索标题或正文…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button onClick={onNew}>＋ 新建文档</button>
      </div>
      <p className="muted" role="status">
        {projectId === "all"
          ? "全部项目 · 按项目分组"
          : projectName(projectId === "workspace" ? null : projectId)}{" "}
        · 显示 {filtered.length} 篇 · 最近更新优先
      </p>
      {filtered.length === 0 && (
        <div className="empty">
          {text
            ? "没有匹配的文档，试试其他关键词或项目。"
            : "这里还没有文档，新建文档会自动归属当前范围。"}
        </div>
      )}
      {groups.map((id) => {
        const list = filtered.filter((e) => scope(e) === id);
        if (!list.length) return null;
        return (
          <section
            className="document-group"
            key={id}
            aria-label={projectName(id === "workspace" ? null : id)}
          >
            {!scoped && <h2>
              {projectName(id === "workspace" ? null : id)}{" "}
              <span className="muted">{list.length} 篇</span>
            </h2>}
            {list.map((e) => (
              <article className="feature-card document-card" key={e.id}>
                <div>
                  <span className="eyebrow">
                    {projectName(e.data.project_id)}
                  </span>
                  <h3>
                    <button
                      className="document-title"
                      onClick={() => setOpened(e.id)}
                    >
                      {e.data.title || "未命名文档"}
                    </button>
                  </h3>
                  <p className="document-excerpt">
                    {String(e.data.body || "")
                      .replace(/\s+/g, " ")
                      .slice(0, 160) || "暂无正文"}
                  </p>
                  <small>
                    更新于 {date(e.updated_at)} · {files(e.id)} 个附件
                  </small>
                </div>
                <div className="row-actions">
                  <button
                    aria-label={`编辑文档 ${e.data.title}`}
                    onClick={() => onEdit(e)}
                  >
                    编辑
                  </button>
                  <button
                    aria-label={`删除文档 ${e.data.title}`}
                    onClick={() => onDelete(e)}
                  >
                    删除
                  </button>
                </div>
              </article>
            ))}
          </section>
        );
      })}
      {current && (
        <ModalBoundary onClose={() => setOpened(null)}>
          <section
            className="modal document-reader"
            aria-label={`文档：${current.data.title}`}
          >
            <div className="modal-heading">
              <div>
                <span className="eyebrow">
                  {projectName(current.data.project_id)}
                </span>
                <h2>{current.data.title}</h2>
                <small className="muted">
                  更新于 {date(current.updated_at)}
                </small>
              </div>
              <button onClick={() => setOpened(null)}>关闭</button>
            </div>
            <div className="editor-scroll">
              <Markdown text={current.data.body} />
              <Attachments
                key={current.id}
                state={state}
                owner_type="document"
                owner_id={current.id}
                refresh={refresh}
              />
            </div>
            <div className="modal-footer">
              <button
                onClick={() => {
                  setOpened(null);
                  onEdit(current);
                }}
              >
                编辑文档
              </button>
            </div>
          </section>
        </ModalBoundary>
      )}
    </div>
  );
}
