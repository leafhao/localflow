import { useState } from "react";
import type { State, Entity } from "../core/model";
import { ModalBoundary } from "./ModalBoundary";
export const knowledgeTypes: Record<string, string> = {
  document: "文档",
  snippet: "代码片段",
  script: "脚本",
  guide: "操作手册",
  memory: "项目共同记忆",
};
export const splitTags = (s: string) => [
  ...new Set(
    s
      .split(/[,，\n]+/)
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];
export function folderName(state: State, id?: string | null): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  while (id && !seen.has(id)) {
    seen.add(id);
    const c = state.entities.find(
      (e) => e.kind === "knowledge_category" && e.id === id,
    );
    if (!c) break;
    parts.unshift(c.data.name);
    id = c.data.parent_id;
  }
  return parts.join(" / ") || "未分类";
}
export const folders = (state: State) =>
  state.entities
    .filter((e) => e.kind === "knowledge_category")
    .sort((a, b) =>
      folderName(state, a.id).localeCompare(folderName(state, b.id)),
    );
export type KnowledgeFilters = {
  folder: string;
  type: string;
  tag: string;
  favorite: boolean;
  linked: boolean;
  sort: string;
};
export const initialKnowledgeFilters: KnowledgeFilters = {
  folder: "all",
  type: "all",
  tag: "",
  favorite: false,
  linked: false,
  sort: "updated",
};
export function KnowledgeOrganization({
  state,
  filters,
  setFilters,
  selected,
  onSelection,
  projectId,
  run,
  error,
  busy,
}: {
  error: string;
  busy: boolean;
  state: State;
  filters: KnowledgeFilters;
  setFilters: (v: KnowledgeFilters) => void;
  selected: string[];
  onSelection: (v: string[]) => void;
  projectId: string;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [manager, setManager] = useState(false),
    [category, setCategory] = useState<any>({ name: "", parent_id: null }),
    [batchFolder, setBatchFolder] = useState("keep"),
    [add, setAdd] = useState(""),
    [remove, setRemove] = useState(""),
    [rename, setRename] = useState(""),
    [newTag, setNewTag] = useState("");
  const contexts = state.entities.filter((e) => e.kind === "context"),
    allTags = [
      ...new Set(contexts.flatMap((e) => e.data.tags || [])),
    ].sort() as string[];
  const batch = (
    entries: Entity[],
    fn: (e: Entity) => Record<string, unknown>,
  ) =>
    run(async () => {
      await window.localflow.call("bulk_contexts", {
        changes: entries.map((e) => ({
          id: e.id,
          revision: e.revision,
          patch: fn(e),
        })),
      });
      onSelection([]);
    });
  return (
    <>
      <div className="knowledge-tools" aria-label="资料库筛选">
        <label>
          业务分类
          <select
            aria-label="知识分类筛选"
            value={filters.folder}
            onChange={(e) => setFilters({ ...filters, folder: e.target.value })}
          >
            <option value="all">所有业务分类</option>
            <option value="uncategorized">未分类</option>
            {folders(state).map((c) => (
              <option key={c.id} value={c.id}>
                {folderName(state, c.id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          资料类型
          <select
            aria-label="资料类型筛选"
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
          >
            <option value="all">所有类型</option>
            {Object.entries(knowledgeTypes).map(([v, n]) => (
              <option value={v} key={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          标签
          <select
            aria-label="资料标签筛选"
            value={filters.tag}
            onChange={(e) => setFilters({ ...filters, tag: e.target.value })}
          >
            <option value="">所有标签</option>
            {allTags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          排序
          <select
            aria-label="资料排序"
            value={filters.sort}
            onChange={(e) => setFilters({ ...filters, sort: e.target.value })}
          >
            <option value="updated">最近更新</option>
            <option value="title">标题</option>
            <option value="created">最近创建</option>
          </select>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={filters.favorite}
            onChange={(e) =>
              setFilters({ ...filters, favorite: e.target.checked })
            }
          />
          仅收藏
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={filters.linked}
            disabled={projectId === "all"}
            onChange={(e) =>
              setFilters({ ...filters, linked: e.target.checked })
            }
          />
          仅当前项目引用
        </label>
        <button
          type="button"
          onClick={() => setFilters({ ...initialKnowledgeFilters })}
        >
          重置资料筛选
        </button>
        <button type="button" onClick={() => setManager(true)}>
          管理分类与标签
        </button>
      </div>
      {selected.length > 0 && (
        <div className="knowledge-batch">
          <strong>已选 {selected.length} 条</strong>
          <label>
            批量分类
            <select
              aria-label="批量业务分类"
              value={batchFolder}
              onChange={(e) => setBatchFolder(e.target.value)}
            >
              <option value="keep">保持分类</option>
              <option value="">未分类</option>
              {folders(state).map((c) => (
                <option value={c.id} key={c.id}>
                  {folderName(state, c.id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            添加标签
            <input
              aria-label="批量添加标签"
              placeholder="逗号分隔"
              value={add}
              onChange={(e) => setAdd(e.target.value)}
            />
          </label>
          <label>
            移除标签
            <input
              aria-label="批量移除标签"
              value={remove}
              onChange={(e) => setRemove(e.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              void batch(
                contexts.filter((e) => selected.includes(e.id)),
                (e) => ({
                  ...(batchFolder !== "keep"
                    ? { folder_id: batchFolder || null }
                    : {}),
                  tags: [
                    ...new Set([...(e.data.tags || []), ...splitTags(add)]),
                  ].filter((t) => !splitTags(remove).includes(t as string)),
                }),
              )
            }
          >
            应用批量整理
          </button>
          <button type="button" onClick={() => onSelection([])}>
            取消选择
          </button>
        </div>
      )}
      {manager && (
        <ModalBoundary busy={busy} onClose={() => setManager(false)}>
          <div className="modal knowledge-manager" aria-label="分类与标签管理">
            <div className="modal-heading">
              <h2>分类与标签管理</h2>
              <button type="button" onClick={() => setManager(false)}>
                关闭
              </button>
            </div>
            <div className="editor-scroll">
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <p className="section-note">
                分类可调整父级和名称。包含资料或子分类时先移动再删除；标签更名会合并同名标签。项目固定引用保留旧版。
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await window.localflow.call("save_entity", {
                      kind: "knowledge_category",
                      ...(category.id
                        ? { id: category.id, revision: category.revision }
                        : {}),
                      data: {
                        name: category.name,
                        parent_id: category.parent_id,
                      },
                    });
                    setCategory({ name: "", parent_id: null });
                  });
                }}
              >
                <h3>{category.id ? "编辑分类" : "新建分类"}</h3>
                <label>
                  分类名称
                  <input
                    aria-label="业务分类名称"
                    required
                    value={category.name}
                    onChange={(e) =>
                      setCategory({ ...category, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  父分类
                  <select
                    aria-label="父业务分类"
                    value={category.parent_id || ""}
                    onChange={(e) =>
                      setCategory({
                        ...category,
                        parent_id: e.target.value || null,
                      })
                    }
                  >
                    <option value="">顶级分类</option>
                    {folders(state)
                      .filter((c) => c.id !== category.id)
                      .map((c) => (
                        <option value={c.id} key={c.id}>
                          {folderName(state, c.id)}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="row-actions">
                  <button className="primary" type="submit" disabled={busy}>
                    保存业务分类
                  </button>
                  {category.id && (
                    <button
                      type="button"
                      onClick={() => setCategory({ name: "", parent_id: null })}
                    >
                      取消编辑分类
                    </button>
                  )}
                </div>
              </form>
              {folders(state).map((c) => (
                <div className="attachment-row" key={c.id}>
                  <span>{folderName(state, c.id)}</span>
                  <button
                    type="button"
                    aria-label={`编辑分类 ${folderName(state, c.id)}`}
                    onClick={() =>
                      setCategory({ id: c.id, revision: c.revision, ...c.data })
                    }
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    aria-label={`删除分类 ${folderName(state, c.id)}`}
                    onClick={() =>
                      void run(async () => {
                        await window.localflow.call("delete_entity", {
                          id: c.id,
                          revision: c.revision,
                        });
                      })
                    }
                  >
                    删除空分类
                  </button>
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const list = contexts.filter((c) =>
                    (c.data.tags || []).includes(rename),
                  );
                  if (list.length)
                    void batch(list, (c) => ({
                      tags: [
                        ...new Set(
                          (c.data.tags as string[])
                            .map((t) => (t === rename ? newTag.trim() : t))
                            .filter(Boolean),
                        ),
                      ],
                    }));
                }}
              >
                <h3>标签更名 / 合并</h3>
                <label>
                  原标签
                  <select
                    aria-label="原标签"
                    required
                    value={rename}
                    onChange={(e) => setRename(e.target.value)}
                  >
                    <option value="">选择标签</option>
                    {allTags.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  新标签
                  <input
                    aria-label="新标签"
                    placeholder="留空移除此标签"
                    maxLength={60}
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                  />
                </label>
                <button type="submit" disabled={busy || !rename}>
                  应用标签变更
                </button>
              </form>
            </div>
          </div>
        </ModalBoundary>
      )}
    </>
  );
}
