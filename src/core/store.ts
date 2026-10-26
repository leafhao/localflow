import {
  attachmentName,
  attachmentMime,
  verifiedAttachment,
  previewAttachment,
} from "./attachment-files";
import {
  memoryContext,
  memoryRecord,
  memoryTarget,
  validateMemoryNode,
} from "./memory";
import { contextRecord, queryContexts, workContext } from "./context";
import { DatabaseSync, backup } from "node:sqlite";
import {
  realpathSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  unlinkSync,
  existsSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  statSync,
} from "node:fs";
import { join, extname, resolve, sep, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { z } from "zod";
import {
  bulkContextInput,
  agentEnterInput,
  agentCheckpointInput,
  nodeMemoryContent,
  issueInput,
  projectInput,
  milestoneInput,
  deleteProjectInput,
  entitySchemas,
  settingsSchema,
  defaultSettings,
  statuses,
  category,
  filterSchema,
  matches,
  type Issue,
  type Project,
  type Milestone,
  type Comment,
  type Event,
  type Snapshot,
  type State,
  type Operation,
  type Entity,
  type EntityKind,
  type Settings,
} from "./model";
export function defaultDataDir() {
  return (
    process.env.LOCALFLOW_DATA_DIR ||
    join(homedir(), "Library", "Application Support", "LocalFlow")
  );
}
const now = () => new Date().toISOString(),
  id = () => randomUUID(),
  hash = (v: unknown) =>
    createHash("sha256").update(JSON.stringify(v)).digest("hex");
const object = z.object({}).passthrough();
const issueExtras = [
  "estimate",
  "assignee_id",
  "cycle_id",
  "start_date",
  "deleted_at",
  "related_ids",
  "duplicate_of",
  "rank",
];
const projectExtras = [
  "status",
  "start_date",
  "target_date",
  "archived",
  "lead_id",
  "health",
  "priority",
];
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export class Store {
  readonly db: DatabaseSync;
  backupWarning: string | null = null;
  constructor(readonly dataDir = defaultDataDir()) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(dataDir, "localflow.sqlite"));
    this.db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
    );
    const version = Number(
      this.db.prepare("PRAGMA user_version").get()!.user_version,
    );
    if (version > 2) {
      this.db.close();
      throw new Error("数据库来自较新版本，请升级 LocalFlow");
    }
    if (version === 1) {
      const dir = join(dataDir, "migrations");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      this.db
        .prepare("VACUUM INTO ?")
        .run(join(dir, `before-v2-${id()}.sqlite`));
    }
    this.tx(() => {
      this.db
        .exec(`CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,prefix TEXT NOT NULL UNIQUE,description TEXT NOT NULL,color TEXT NOT NULL,next_number INTEGER NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS milestones(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),name TEXT NOT NULL,due_date TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS issues(id TEXT PRIMARY KEY,key TEXT NOT NULL UNIQUE,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,priority INTEGER NOT NULL,labels TEXT NOT NULL,due_date TEXT NOT NULL,parent_id TEXT REFERENCES issues(id) DEFERRABLE INITIALLY DEFERRED,milestone_id TEXT REFERENCES milestones(id),checks TEXT NOT NULL,handoff TEXT NOT NULL,archived INTEGER NOT NULL,revision INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dependencies(issue_id TEXT REFERENCES issues(id),blocked_by TEXT REFERENCES issues(id),PRIMARY KEY(issue_id,blocked_by));
    CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,issue_id TEXT NOT NULL REFERENCES issues(id),body TEXT NOT NULL,author TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,issue_id TEXT REFERENCES issues(id),action TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL,detail TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS entities(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL,revision INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS undo_history(id INTEGER PRIMARY KEY AUTOINCREMENT,label TEXT NOT NULL,snapshot TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS issues_project ON issues(project_id);CREATE INDEX IF NOT EXISTS comments_issue ON comments(issue_id);CREATE INDEX IF NOT EXISTS entities_kind ON entities(kind);`);
      for (const table of ["projects", "issues"])
        if (
          !(this.db.prepare(`PRAGMA table_info(${table})`).all() as any[]).some(
            (c) => c.name === "extra",
          )
        )
          this.db.exec(
            `ALTER TABLE ${table} ADD COLUMN extra TEXT NOT NULL DEFAULT '{}'`,
          );
      this.db.exec("PRAGMA user_version=2");
    });
  }
  close() {
    this.db.close();
  }
  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  private rows(table: string): any[] {
    return this.db.prepare(`SELECT * FROM ${table}`).all();
  }
  private settings(): Settings {
    return settingsSchema.parse(
      JSON.parse(
        (
          this.db
            .prepare("SELECT value FROM preferences WHERE key='settings'")
            .get() as any
        )?.value || "{}",
      ),
    );
  }
  private entities(): Entity[] {
    return this.rows("entities").map((e) => ({
      ...e,
      data: JSON.parse(e.data),
    }));
  }
  private projects(): Project[] {
    return this.rows("projects").map(({ extra, ...p }) => ({
      ...p,
      ...projectInput.parse({
        ...JSON.parse(extra),
        name: p.name,
        prefix: p.prefix,
        description: p.description,
        color: p.color,
      }),
    }));
  }
  private project(key: string) {
    const p = this.projects().find((p) => p.id === key);
    if (!p) throw new Error("项目不存在");
    return p;
  }
  private issues(): Issue[] {
    const deps = this.rows("dependencies");
    return this.rows("issues").map(({ extra, ...r }) => {
      const { id, key, revision, created_at, updated_at, ...raw } = r;
      return {
        id,
        key,
        revision,
        created_at,
        updated_at,
        ...issueInput.parse({
          ...raw,
          ...JSON.parse(extra),
          labels: JSON.parse(r.labels),
          checks: JSON.parse(r.checks),
          handoff: JSON.parse(r.handoff),
          archived: !!r.archived,
          blocked_by: deps
            .filter((d) => d.issue_id === r.id)
            .map((d) => d.blocked_by),
        }),
      };
    });
  }
  private snapshot(): Snapshot {
    return {
      format: 2,
      projects: this.projects(),
      issues: this.issues(),
      milestones: this.rows("milestones"),
      comments: this.rows("comments"),
      events: this.db
        .prepare("SELECT * FROM events ORDER BY created_at DESC,id DESC")
        .all() as Event[],
      entities: this.entities(),
      settings: this.settings(),
    };
  }
  private projectToken(s: Snapshot, p: string) {
    const tasks = s.issues.filter((i) => i.project_id === p),
      ids = new Set(tasks.map((i) => i.id));
    return hash({
      project: s.projects.find((x) => x.id === p),
      issues: tasks,
      milestones: s.milestones.filter((m) => m.project_id === p),
      comments: s.comments.filter((c) => ids.has(c.issue_id)),
      events: s.events.filter((e) => e.issue_id && ids.has(e.issue_id)),
      entities: s.entities.filter(
        (e) =>
          e.data.project_id === p ||
          ids.has(e.data.issue_id) ||
          ids.has(e.data.owner_id),
      ),
    });
  }
  state(): State {
    this.db.exec("BEGIN");
    try {
      const s = this.snapshot();
      const result = {
        ...s,
        dataDir: this.dataDir,
        backupWarning: this.backupWarning,
        projectDeleteTokens: Object.fromEntries(
          s.projects.map((p) => [p.id, this.projectToken(s, p.id)]),
        ),
        workspaceRevision: hash(s),
        canUndo: !!this.db.prepare("SELECT id FROM undo_history LIMIT 1").get(),
      };
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  private event(
    issue_id: string | null,
    action: string,
    actor: string,
    detail: unknown,
  ) {
    this.db
      .prepare("INSERT INTO events VALUES(?,?,?,?,?,?)")
      .run(id(), issue_id, action, actor, now(), JSON.stringify(detail));
  }
  private encode(value: Record<string, any>, extras: string[]) {
    const row = { ...value },
      extra: Record<string, any> = {};
    for (const k of extras) {
      extra[k] = row[k];
      delete row[k];
    }
    row.extra = JSON.stringify(extra);
    return row;
  }
  private insert(table: string, row: Record<string, any>) {
    const keys = Object.keys(row);
    this.db
      .prepare(
        `INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map(() => "?").join(",")})`,
      )
      .run(...Object.values(row));
  }
  private putProject(p: Project, update = false) {
    const row = this.encode(p, projectExtras);
    if (update) {
      const keys = Object.keys(row).filter((k) => k !== "id");
      this.db
        .prepare(
          `UPDATE projects SET ${keys.map((k) => `${k}=?`).join(",")} WHERE id=?`,
        )
        .run(...keys.map((k) => row[k]), p.id);
    } else this.insert("projects", row);
  }
  private putIssue(task: Issue, update = false) {
    const { blocked_by, ...rest } = task,
      row = this.encode(
        {
          ...rest,
          labels: JSON.stringify(rest.labels),
          checks: JSON.stringify(rest.checks),
          handoff: JSON.stringify(rest.handoff),
          archived: Number(rest.archived),
        },
        issueExtras,
      );
    if (update) {
      const keys = Object.keys(row).filter((k) => k !== "id");
      this.db
        .prepare(
          `UPDATE issues SET ${keys.map((k) => `${k}=?`).join(",")} WHERE id=?`,
        )
        .run(...keys.map((k) => row[k]), task.id);
      this.db.prepare("DELETE FROM dependencies WHERE issue_id=?").run(task.id);
    } else this.insert("issues", row);
    for (const dep of new Set(blocked_by))
      this.db.prepare("INSERT INTO dependencies VALUES(?,?)").run(task.id, dep);
  }
  private issue(key: string) {
    const t = this.issues().find((i) => i.id === key || i.key === key);
    if (!t) throw new Error("任务不存在");
    return t;
  }
  private putEntity(
    kind: EntityKind,
    data: unknown,
    entityId?: string,
    revision?: number,
  ) {
    const old = entityId
      ? this.entities().find((e) => e.id === entityId)
      : undefined;
    if (entityId && !old) throw new Error("记录不存在");
    if (old && (old.kind !== kind || old.revision !== revision))
      throw new Error("版本冲突：记录已更新，请重新加载");
    const entity: Entity = {
      id: old?.id || id(),
      kind,
      data: entitySchemas[kind].parse(data),
      revision: (old?.revision || 0) + 1,
      created_at: old?.created_at || now(),
      updated_at: now(),
    };
    if (kind === "context" && old)
      this.putEntity("context_version", {
        context_id: old.id,
        version: old.revision,
        content: old.data,
        saved_at: old.updated_at,
      });
    if (kind === "memory" && old)
      this.putEntity("memory_version", {
        project_id: old.data.project_id,
        memory_id: old.id,
        version: old.revision,
        content: old.data,
        saved_at: old.updated_at,
      });
    if (old)
      this.db
        .prepare(
          "UPDATE entities SET data=?,revision=?,updated_at=? WHERE id=?",
        )
        .run(
          JSON.stringify(entity.data),
          entity.revision,
          entity.updated_at,
          entity.id,
        );
    else
      this.insert("entities", { ...entity, data: JSON.stringify(entity.data) });
    return entity;
  }
  private closed(i: Issue) {
    return (
      !!i.deleted_at ||
      ["done", "cancelled"].includes(category(this.settings(), i.status))
    );
  }
  private validate() {
    const all = this.issues(),
      active = all.filter((i) => !i.deleted_at),
      map = new Map(all.map((i) => [i.id, i])),
      settings = this.settings(),
      entities = this.entities();
    const workflowIds = settings.workflow.map((w) => w.id);
    if (
      new Set(workflowIds).size !== workflowIds.length ||
      statuses.some(
        (k) => !settings.workflow.some((w) => w.id === k && w.category === k),
      )
    )
      throw new Error("基础工作流类别必须保留且状态编号唯一");
    for (const p of this.projects()) {
      if (p.start_date && p.target_date && p.start_date > p.target_date)
        throw new Error("项目结束日期不能早于开始日期");
      if (
        p.lead_id &&
        !entities.some((e) => e.kind === "member" && e.id === p.lead_id)
      )
        throw new Error("项目负责人不存在");
    }
    const children = new Map<string, string[]>();
    for (const t of active)
      if (t.parent_id) {
        const ids = children.get(t.parent_id) || [];
        ids.push(t.id);
        children.set(t.parent_id, ids);
      }
    for (const t of all) {
      if (!settings.workflow.some((w) => w.id === t.status))
        throw new Error("任务状态不在工作流中");
      if (t.start_date && t.due_date && t.start_date > t.due_date)
        throw new Error("任务截止日期不能早于开始日期");
      for (const target of [
        ...(t.parent_id ? [t.parent_id] : []),
        ...t.blocked_by,
        ...t.related_ids,
        ...(t.duplicate_of ? [t.duplicate_of] : []),
      ]) {
        if (!map.has(target)) throw new Error("关联任务必须存在");
        if (target === t.id) throw new Error("任务不能关联自身");
      }
      if (t.parent_id && map.get(t.parent_id)!.project_id !== t.project_id)
        throw new Error("父任务必须属于同一项目");
      if (
        t.milestone_id &&
        !this.rows("milestones").some(
          (m) => m.id === t.milestone_id && m.project_id === t.project_id,
        )
      )
        throw new Error("里程碑必须属于同一项目");
      if (
        t.assignee_id &&
        !entities.some((e) => e.id === t.assignee_id && e.kind === "member")
      )
        throw new Error("任务负责人不存在");
      if (
        t.cycle_id &&
        !entities.some(
          (e) =>
            e.id === t.cycle_id &&
            e.kind === "cycle" &&
            e.data.project_id === t.project_id,
        )
      )
        throw new Error("迭代必须属于同一项目");
      if (t.deleted_at) continue;
      if (t.parent_id && map.get(t.parent_id)!.deleted_at)
        throw new Error("请先恢复父任务");
      if (category(settings, t.status) === "done") {
        if (t.checks.some((c) => !c.done))
          throw new Error(`${t.key} 还有未通过的验收标准`);
        if (t.blocked_by.some((k) => !this.closed(map.get(k)!)))
          throw new Error(`${t.key} 仍被未完成任务阻塞`);
        if ((children.get(t.id) || []).some((k) => !this.closed(map.get(k)!)))
          throw new Error(`${t.key} 还有未完成子任务`);
      }
    }
    const cycleCheck = (edges: (t: Issue) => string[], message: string) => {
      const visiting = new Set<string>(),
        visited = new Set<string>();
      const visit = (k: string) => {
        if (visiting.has(k)) throw new Error(message);
        if (visited.has(k)) return;
        visiting.add(k);
        for (const next of edges(map.get(k)!)) if (map.has(next)) visit(next);
        visiting.delete(k);
        visited.add(k);
      };
      for (const t of active) visit(t.id);
    };
    cycleCheck((t) => (t.parent_id ? [t.parent_id] : []), "父子任务不能成环");
    cycleCheck(
      (t) => t.blocked_by.filter((k) => !map.get(k)!.deleted_at),
      "任务依赖不能成环",
    );
    cycleCheck(
      (t) => [
        ...t.blocked_by.filter((k) => !map.get(k)!.deleted_at),
        ...(children.get(t.id) || []),
      ],
      "完成条件成环：父任务需等待子任务，子任务不能再等待该父任务或其依赖链",
    );
    cycleCheck(
      (t) => (t.duplicate_of ? [t.duplicate_of] : []),
      "重复任务关系不能成环",
    );
    if (
      entities.filter((e) => e.kind === "time_entry" && !e.data.ended_at)
        .length > 1
    )
      throw new Error("已有正在运行的计时，请先停止当前计时");
    for (const e of entities) {
      const d = e.data;
      if (
        e.kind === "agent_binding" &&
        entities.some(
          (x) =>
            x.kind === "agent_binding" &&
            x.id !== e.id &&
            x.data.client === d.client &&
            x.data.session_key === d.session_key,
        )
      )
        throw new Error("会话绑定重复");
      if (e.kind === "memory_version") {
        const current = entities.find(
          (x) => x.kind === "memory" && x.id === d.memory_id,
        );
        if (
          !current ||
          d.version >= current.revision ||
          current.data.project_id !== d.project_id ||
          d.content.project_id !== d.project_id ||
          current.data.node_id !== d.content.node_id ||
          current.data.scope !== d.content.scope
        )
          throw new Error("历史记忆版本无效");
        if (
          entities.some(
            (x) =>
              x.kind === "memory_version" &&
              x.id !== e.id &&
              x.data.memory_id === d.memory_id &&
              x.data.version === d.version,
          )
        )
          throw new Error("历史记忆版本重复");
      }
      if (e.kind === "knowledge_category") {
        if (
          entities.some(
            (x) =>
              x.kind === "knowledge_category" &&
              x.id !== e.id &&
              x.data.parent_id === d.parent_id &&
              x.data.name === d.name,
          )
        )
          throw new Error("同级分类名称重复");
        const seen = new Set([e.id]);
        let parent = d.parent_id;
        while (parent) {
          if (seen.has(parent)) throw new Error("分类不能形成循环");
          seen.add(parent);
          const entry = entities.find(
            (x) => x.id === parent && x.kind === "knowledge_category",
          );
          if (!entry) throw new Error("父分类不存在");
          parent = entry.data.parent_id;
        }
      }
      if (
        e.kind === "context" &&
        d.folder_id &&
        !entities.some(
          (x) => x.id === d.folder_id && x.kind === "knowledge_category",
        )
      )
        throw new Error("资料分类不存在");
      if (e.kind === "context_ref") {
        contextRecord(entities, d.context_id, d.version);
        if (
          entities.some(
            (x) =>
              x.kind === "context_ref" &&
              x.id !== e.id &&
              x.data.project_id === d.project_id &&
              x.data.context_id === d.context_id,
          )
        )
          throw new Error("该项目已引用此公共上下文");
      }
      if (e.kind === "context_version") {
        const current = entities.find(
          (x) => x.kind === "context" && x.id === d.context_id,
        );
        if (!current || d.version >= current.revision)
          throw new Error("历史上下文版本无效");
        if (
          entities.some(
            (x) =>
              x.kind === "context_version" &&
              x.id !== e.id &&
              x.data.context_id === d.context_id &&
              x.data.version === d.version,
          )
        )
          throw new Error("历史上下文版本重复");
      }
      if (e.kind === "time_entry") {
        if (!map.has(d.issue_id)) throw new Error("工时关联的任务不存在");
        if (d.ended_at && Date.parse(d.ended_at) < Date.parse(d.started_at))
          throw new Error("计时结束不能早于开始");
      }
      if (d.project_id) this.project(d.project_id);
      if (
        e.kind === "cycle" &&
        (!d.start_date || !d.end_date || d.start_date > d.end_date)
      )
        throw new Error("迭代日期范围无效");
      if (e.kind === "rule") {
        for (const status of [d.when_status, d.set_status])
          if (status && !settings.workflow.some((w) => w.id === status))
            throw new Error("规则引用的状态不存在，请先修改规则");
        if (
          d.set_assignee &&
          !entities.some((x) => x.kind === "member" && x.id === d.set_assignee)
        )
          throw new Error("规则引用的负责人不存在");
      }
      if (
        e.kind === "template" &&
        d.issue.status &&
        !settings.workflow.some((w) => w.id === d.issue.status)
      )
        throw new Error("模板引用的状态不存在，请先修改模板");
      if (e.kind === "initiative") {
        for (const p of d.project_ids) this.project(p);
        if (d.start_date && d.target_date && d.start_date > d.target_date)
          throw new Error("项目组合日期范围无效");
      }
      if (
        (e.kind === "session" || e.kind === "notification") &&
        d.issue_id &&
        !map.has(d.issue_id)
      )
        throw new Error("记录关联的任务不存在");
      if (
        e.kind === "attachment" &&
        !(
          (d.owner_type === "issue" && map.has(d.owner_id)) ||
          (["document", "context"].includes(d.owner_type) &&
            entities.some(
              (x) => x.id === d.owner_id && x.kind === d.owner_type,
            ))
        )
      )
        throw new Error("附件所属记录不存在");
    }
  }
  private normalize(raw: unknown): Snapshot {
    const entitySchema = z.object({
      id: z.string(),
      kind: z.enum(Object.keys(entitySchemas) as [EntityKind, ...EntityKind[]]),
      data: z.unknown(),
      revision: z.number().int().positive(),
      created_at: z.string(),
      updated_at: z.string(),
    });
    const s = z
      .object({
        format: z.union([z.literal(1), z.literal(2)]),
        projects: z.array(
          projectInput.extend({
            id: z.string(),
            next_number: z.number().int().positive(),
            created_at: z.string(),
          }),
        ),
        milestones: z.array(milestoneInput.extend({ id: z.string() })),
        issues: z.array(
          issueInput.extend({
            id: z.string(),
            key: z.string(),
            revision: z.number().int().positive(),
            created_at: z.string(),
            updated_at: z.string(),
          }),
        ),
        comments: z.array(
          z.object({
            id: z.string(),
            issue_id: z.string(),
            body: z.string(),
            author: z.string(),
            created_at: z.string(),
          }),
        ),
        events: z.array(
          z.object({
            id: z.string(),
            issue_id: z.string().nullable(),
            action: z.string(),
            actor: z.string(),
            created_at: z.string(),
            detail: z.string().refine((v) => {
              try {
                JSON.parse(v);
                return true;
              } catch {
                return false;
              }
            }, "活动详情必须为 JSON"),
          }),
        ),
        entities: z.array(entitySchema).default([]),
        settings: settingsSchema.default({}),
      })
      .strict()
      .parse(raw);
    return {
      ...s,
      format: 2,
      entities: s.entities.map((e) => ({
        ...e,
        data: entitySchemas[e.kind].parse(e.data),
      })),
    };
  }
  private load(s: Snapshot) {
    this.db.exec("PRAGMA defer_foreign_keys=ON");
    for (const table of [
      "dependencies",
      "comments",
      "events",
      "issues",
      "milestones",
      "projects",
      "entities",
      "preferences",
    ])
      this.db.exec(`DELETE FROM ${table}`);
    for (const p of s.projects) this.putProject(p);
    for (const m of s.milestones) this.insert("milestones", m);
    for (const i of s.issues) this.putIssue(i);
    for (const c of s.comments) this.insert("comments", c);
    for (const e of s.events) this.insert("events", e);
    for (const e of s.entities)
      this.insert("entities", { ...e, data: JSON.stringify(e.data) });
    this.db
      .prepare("INSERT INTO preferences VALUES('settings',?)")
      .run(JSON.stringify(s.settings));
    this.validate();
    for (const p of s.projects)
      for (const t of s.issues.filter((i) => i.project_id === p.id)) {
        const number = Number(t.key.slice(p.prefix.length + 1));
        if (
          !t.key.startsWith(p.prefix + "-") ||
          !/^\d+$/.test(t.key.slice(p.prefix.length + 1)) ||
          !Number.isSafeInteger(number) ||
          number < 1 ||
          number >= p.next_number
        )
          throw new Error("项目编号计数器或任务编号格式无效");
      }
  }
  private remember(label: string, s: Snapshot) {
    this.db
      .prepare("INSERT INTO undo_history(label,snapshot) VALUES(?,?)")
      .run(label, JSON.stringify(s));
    this.db.exec(
      "DELETE FROM undo_history WHERE id NOT IN (SELECT id FROM undo_history ORDER BY id DESC LIMIT 30)",
    );
  }
  private patchIssue(old: Issue, patch: unknown, actor: string) {
    const p = issueInput.partial().parse(patch),
      {
        id: _,
        key: __,
        revision: ___,
        created_at: ____,
        updated_at: _____,
        ...input
      } = old;
    if (p.project_id && p.project_id !== old.project_id)
      throw new Error("跨项目移动请使用移动操作");
    const updated = {
      ...old,
      ...issueInput.parse({ ...input, ...p }),
      revision: old.revision + 1,
      updated_at: now(),
    };
    this.putIssue(updated, true);
    this.event(old.id, "更新任务", actor, {
      revision: updated.revision,
      patch: p,
    });
    return updated;
  }
  private applyRules(task: Issue, trigger: string, actor: string) {
    let result = task;
    for (const rule of this.entities().filter(
      (e) => e.kind === "rule" && e.data.enabled && e.data.event === trigger,
    )) {
      const d = rule.data;
      if (
        (d.project_id && d.project_id !== result.project_id) ||
        (d.when_status && d.when_status !== result.status) ||
        (d.when_label && !result.labels.includes(d.when_label))
      )
        continue;
      const patch: any = {};
      if (d.set_status) patch.status = d.set_status;
      if (d.set_priority >= 0) patch.priority = d.set_priority;
      if (d.set_assignee)
        patch.assignee_id = d.set_assignee === "none" ? null : d.set_assignee;
      if (d.add_label)
        patch.labels = [...new Set([...result.labels, d.add_label])];
      if (Object.keys(patch).length)
        result = this.patchIssue(result, patch, `规则：${d.name}`);
      if (d.notify)
        this.notify(
          `规则「${d.name}」已触发`,
          result.title,
          result.id,
          `${rule.id}:${result.id}:${trigger}:${trigger === "issue_overdue" ? today() : task.revision}`,
        );
    }
    return result;
  }
  private notify(
    title: string,
    body: string,
    issue_id: string | null,
    dedupe: string,
  ) {
    if (
      this.entities().some(
        (e) => e.kind === "notification" && e.data.dedupe === dedupe,
      )
    )
      return;
    return this.putEntity("notification", {
      title,
      body,
      issue_id,
      read: false,
      dedupe,
    });
  }
  call(operation: Operation, input: unknown = {}, actor = "用户"): any {
    z.string().trim().min(1).max(100).parse(actor);
    if (operation === "state") return this.state();
    if (operation === "get_memory_context")
      return memoryContext(this.state(), input);
    if (operation === "get_checkpoint") {
      const q = z.object({ id: z.string() }).strict().parse(input);
      const item = this.entities().find(
        (e) => e.kind === "agent_checkpoint" && e.id === q.id,
      );
      if (!item) throw new Error("检查点不存在");
      return item;
    }
    if (operation === "get_memory") return memoryRecord(this.state(), input);
    if (operation === "agent_sessions") {
      const q = z
        .object({
          client: z.string().optional(),
          session_key: z.string().optional(),
          project_id: z.string().optional(),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(100).default(30),
        })
        .strict()
        .parse(input);
      const all = this.entities()
        .filter(
          (e) =>
            e.kind === "agent_binding" &&
            (!q.client || e.data.client === q.client) &&
            (!q.session_key || e.data.session_key === q.session_key) &&
            (!q.project_id || e.data.project_id === q.project_id),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return {
        total: all.length,
        items: all.slice(q.offset, q.offset + q.limit),
        next_offset:
          q.offset + q.limit < all.length ? q.offset + q.limit : null,
      };
    }
    if (operation === "query_contexts")
      return queryContexts(this.state(), input);
    if (operation === "get_work_context")
      return workContext(this.state(), input);
    if (operation === "get_context") {
      const d = z
        .object({
          id: z.string(),
          version: z.number().int().positive().optional(),
          project_id: z.string().min(1).optional(),
        })
        .strict()
        .parse(input);
      if (d.project_id) this.project(d.project_id);
      const entities = this.entities();
      const reference = d.project_id
        ? entities.find(
            (e) =>
              e.kind === "context_ref" &&
              e.data.project_id === d.project_id &&
              e.data.context_id === d.id,
          )
        : undefined;
      const record = contextRecord(
        entities,
        d.id,
        d.version ?? reference?.data.version,
      );
      const attachments =
        record.version === record.current_version
          ? entities.filter(
              (e) =>
                e.kind === "attachment" &&
                e.data.owner_type === "context" &&
                e.data.owner_id === d.id,
            )
          : [];
      return {
        ...record,
        attachments: attachments
          .slice(0, 50)
          .map((e) => ({
            id: e.id,
            ...e.data,
            local_path: this.attachmentPath(e.id),
          })),
        attachments_total: attachments.length,
        attachment_policy:
          "附件是资料当前资源集合，历史版本只固定正文；文件内容不自动执行。",
        project_reference: reference || null,
      };
    }
    if (operation === "get_issue") {
      const d = object.parse(input),
        s = this.state(),
        t = s.issues.find((i) => i.id === d.id || i.key === d.id);
      if (!t) throw new Error("任务不存在");
      return {
        issue: t,
        project: s.projects.find((p) => p.id === t.project_id),
        comments: s.comments.filter((c) => c.issue_id === t.id),
        events: s.events.filter((e) => e.issue_id === t.id),
        entities: s.entities.filter(
          (e) => e.data.issue_id === t.id || e.data.owner_id === t.id,
        ),
      };
    }
    if (operation === "query_issues") {
      const d = z
          .object({
            filters: filterSchema.default({}),
            offset: z.number().int().nonnegative().default(0),
            limit: z.number().int().min(1).max(100).default(50),
          })
          .parse(input),
        all = this.state().issues.filter((i) => matches(i, d.filters, today()));
      return {
        total: all.length,
        items: all.slice(d.offset, d.offset + d.limit),
      };
    }
    return this.tx(() => {
      const d = object.parse(input),
        before = this.snapshot();
      let result: any;
      switch (operation) {
        case "save_memory": {
          const q = z
            .object({
              id: z.string().optional(),
              revision: z.number().int().positive().optional(),
              data: nodeMemoryContent,
            })
            .strict()
            .parse(input);
          const old = this.entities().find((e) => e.id === q.id);
          if (!old || q.data.status !== "deprecated")
            validateMemoryNode(this.snapshot(), q.data);
          if (
            old &&
            (old.data.project_id !== q.data.project_id ||
              old.data.scope !== q.data.scope ||
              old.data.node_id !== q.data.node_id)
          )
            throw new Error("记忆作用域不可修改，请另建条目");
          result = this.putEntity("memory", q.data, q.id, q.revision);
          this.event(null, "保存节点记忆", actor, { id: result.id });
          break;
        }
        case "agent_enter": {
          const q = agentEnterInput.parse(input);
          const old = this.entities().find(
            (e) =>
              e.kind === "agent_binding" &&
              e.data.client === q.client &&
              e.data.session_key === q.session_key,
          );
          if (!old && q.revision)
            throw new Error("会话绑定已失效，请重新定位目标");
          if (old && old.revision !== q.revision)
            throw new Error("会话版本冲突，请先读取 agent_sessions");
          const target = memoryTarget(this.snapshot(), {
            project_id:
              q.project_id || (!q.issue_id ? old?.data.project_id : undefined),
            issue_id:
              q.issue_id ||
              (!q.project_id ? old?.data.issue_id : undefined) ||
              undefined,
          });
          const changed =
            !!old &&
            (old.data.project_id !== target.project.id ||
              old.data.issue_id !== (target.issue?.id || null));
          let binding = old;
          if (q.checkpoint) {
            if (!old || !q.context_token)
              throw new Error("保存旧目标需会话和上下文指纹");
            binding = this.saveCheckpoint(
              old,
              { ...q.checkpoint, context_token: q.context_token },
              actor,
            ).binding;
          }
          if (changed && !binding!.data.checkpointed && !q.abandon_reason)
            throw new Error(
              "切换前请保存当前目标检查点；目标已失效时可明确说明 abandon_reason 放弃未保存阶段",
            );
          if (q.abandon_reason) {
            if (!changed || q.checkpoint)
              throw new Error("放弃原因仅用于切换且不能同时保存检查点");
            this.event(null, "明确放弃会话未保存阶段", actor, {
              binding_id: old!.id,
              reason: q.abandon_reason,
              from_project: old!.data.project_id,
              from_issue: old!.data.issue_id,
            });
          }
          const packet = memoryContext(this.snapshot(), {
            project_id: target.project.id,
            issue_id: target.issue?.id,
          });
          result = {
            context_changed:
              !!old &&
              !changed &&
              old.data.context_token !== packet.context_token,
            binding: this.putEntity(
              "agent_binding",
              {
                client: q.client,
                session_key: q.session_key,
                project_id: target.project.id,
                issue_id: target.issue?.id || null,
                directory:
                  q.directory || (changed ? "" : old?.data.directory || ""),
                context_token: packet.context_token,
                checkpointed: false,
                last_checkpoint_id: changed
                  ? null
                  : binding?.data.last_checkpoint_id || null,
              },
              binding?.id,
              binding?.revision,
            ),
            packet,
          };
          break;
        }
        case "agent_checkpoint": {
          const q = agentCheckpointInput.parse(input),
            binding = this.entities().find(
              (e) => e.id === q.binding_id && e.kind === "agent_binding",
            );
          if (!binding || binding.revision !== q.revision)
            throw new Error("会话版本冲突，请重新进入目标");
          result = this.saveCheckpoint(binding, q, actor);
          break;
        }
        case "create_project": {
          const p = projectInput.parse(input);
          result = { ...p, id: id(), next_number: 1, created_at: now() };
          this.putProject(result);
          this.event(null, "创建项目", actor, result);
          break;
        }
        case "update_project": {
          const old = this.project(z.string().parse(d.id)),
            p = projectInput.parse(d.project);
          if (p.prefix !== old.prefix)
            throw new Error("项目编号前缀创建后不可修改");
          result = { ...old, ...p };
          this.putProject(result, true);
          this.event(null, "更新项目", actor, result);
          break;
        }
        case "delete_project": {
          const request = deleteProjectInput.parse(input),
            p = this.project(request.id);
          if (request.confirm_name !== p.name)
            throw new Error("项目名称不匹配，未执行删除");
          if (request.token !== this.projectToken(before, p.id))
            throw new Error("项目内容已变化，请重新打开删除确认并核对后再删除");
          const folder = join(this.dataDir, "backups");
          mkdirSync(folder, { recursive: true, mode: 0o700 });
          const recoveryPath = join(folder, `before-delete-${id()}.json`);
          writeFileSync(recoveryPath, JSON.stringify(before, null, 2), {
            mode: 0o600,
            flag: "wx",
            flush: true,
          });
          const ids = new Set(
            before.issues.filter((i) => i.project_id === p.id).map((i) => i.id),
          );
          const documentIds = new Set(
            before.entities
              .filter(
                (e) => e.kind === "document" && e.data.project_id === p.id,
              )
              .map((e) => e.id),
          );
          const snapshot = {
            ...before,
            projects: before.projects.filter((x) => x.id !== p.id),
            milestones: before.milestones.filter((x) => x.project_id !== p.id),
            issues: before.issues
              .filter((x) => !ids.has(x.id))
              .map((x) => ({
                ...x,
                blocked_by: x.blocked_by.filter((k) => !ids.has(k)),
                related_ids: x.related_ids.filter((k) => !ids.has(k)),
                duplicate_of:
                  x.duplicate_of && ids.has(x.duplicate_of)
                    ? null
                    : x.duplicate_of,
              })),
            comments: before.comments.filter((x) => !ids.has(x.issue_id)),
            events: before.events.filter(
              (x) => !x.issue_id || !ids.has(x.issue_id),
            ),
            entities: before.entities
              .filter(
                (e) =>
                  e.data.project_id !== p.id &&
                  !ids.has(e.data.issue_id) &&
                  !ids.has(e.data.owner_id) &&
                  !documentIds.has(e.data.owner_id),
              )
              .map((e) =>
                e.kind === "initiative"
                  ? {
                      ...e,
                      data: {
                        ...e.data,
                        project_ids: e.data.project_ids.filter(
                          (k: string) => k !== p.id,
                        ),
                      },
                    }
                  : e,
              ),
          };
          this.load(snapshot);
          this.event(null, "删除项目", actor, {
            id: p.id,
            name: p.name,
            recoveryPath,
          });
          result = { id: p.id, name: p.name, recoveryPath };
          break;
        }
        case "create_milestone": {
          const m = milestoneInput.parse(input);
          this.project(m.project_id);
          result = { ...m, id: id() };
          this.insert("milestones", result);
          this.event(null, "创建里程碑", actor, result);
          break;
        }
        case "update_milestone": {
          const old = this.rows("milestones").find((m) => m.id === d.id);
          if (!old) throw new Error("里程碑不存在");
          const m = milestoneInput.parse(d.milestone);
          if (m.project_id !== old.project_id)
            throw new Error("不能跨项目修改里程碑");
          this.db
            .prepare("UPDATE milestones SET name=?,due_date=? WHERE id=?")
            .run(m.name, m.due_date, old.id);
          result = { ...m, id: old.id };
          this.event(null, "修改里程碑", actor, result);
          break;
        }
        case "delete_milestone": {
          const old = this.rows("milestones").find((m) => m.id === d.id);
          if (!old) throw new Error("里程碑不存在");
          for (const i of before.issues.filter(
            (i) => i.milestone_id === old.id,
          ))
            this.patchIssue(i, { milestone_id: null }, actor);
          this.db.prepare("DELETE FROM milestones WHERE id=?").run(old.id);
          this.event(null, "删除里程碑", actor, old);
          result = old;
          break;
        }
        case "create_issue": {
          const inputTask = issueInput.parse(input),
            p = this.project(inputTask.project_id);
          let t: Issue = {
            ...inputTask,
            id: id(),
            key: `${p.prefix}-${p.next_number}`,
            revision: 1,
            created_at: now(),
            updated_at: now(),
          };
          this.db
            .prepare("UPDATE projects SET next_number=next_number+1 WHERE id=?")
            .run(p.id);
          this.putIssue(t);
          this.event(t.id, "创建任务", actor, t);
          result = this.applyRules(t, "issue_created", actor);
          break;
        }
        case "update_issue": {
          const old = this.issue(z.string().parse(d.id));
          if (old.revision !== z.number().int().positive().parse(d.revision))
            throw new Error(
              "版本冲突：任务已被其他窗口或 AI 更新，请重新加载后再修改",
            );
          result = this.patchIssue(old, d.patch, actor);
          if (result.status !== old.status)
            result = this.applyRules(result, "issue_status_changed", actor);
          break;
        }
        case "reorder_issues": {
          const entries = z
            .array(
              z.object({
                id: z.string(),
                revision: z.number().int().positive(),
                rank: z.number().finite(),
              }),
            )
            .min(1)
            .max(500)
            .parse(d.issues);
          result = entries.map((entry) => {
            const old = this.issue(entry.id);
            if (old.revision !== entry.revision)
              throw new Error("版本冲突：排序已全部回滚");
            return this.patchIssue(old, { rank: entry.rank }, actor);
          });
          break;
        }
        case "purge_issues": {
          if (d.token !== hash(before))
            throw new Error("工作区已变化，请重新确认永久删除");
          const entries = z
              .array(
                z.object({
                  id: z.string(),
                  revision: z.number().int().positive(),
                }),
              )
              .min(1)
              .max(500)
              .parse(d.issues),
            ids = new Set(entries.map((e) => e.id));
          for (const entry of entries) {
            const t = this.issue(entry.id);
            if (!t.deleted_at) throw new Error("仅允许永久删除回收站中的任务");
            if (t.revision !== entry.revision)
              throw new Error("版本冲突：任务已变化");
          }
          let count = -1;
          while (count !== ids.size) {
            count = ids.size;
            for (const i of before.issues)
              if (i.parent_id && ids.has(i.parent_id)) ids.add(i.id);
          }
          const folder = join(this.dataDir, "backups");
          mkdirSync(folder, { recursive: true, mode: 0o700 });
          const recoveryPath = join(folder, `before-purge-${id()}.json`);
          writeFileSync(recoveryPath, JSON.stringify(before), {
            mode: 0o600,
            flag: "wx",
            flush: true,
          });
          this.load({
            ...before,
            issues: before.issues
              .filter((i) => !ids.has(i.id))
              .map((i) => ({
                ...i,
                blocked_by: i.blocked_by.filter((k) => !ids.has(k)),
                related_ids: i.related_ids.filter((k) => !ids.has(k)),
                duplicate_of:
                  i.duplicate_of && ids.has(i.duplicate_of)
                    ? null
                    : i.duplicate_of,
              })),
            comments: before.comments.filter((c) => !ids.has(c.issue_id)),
            events: before.events.filter(
              (e) => !e.issue_id || !ids.has(e.issue_id),
            ),
            entities: before.entities.filter(
              (e) => !ids.has(e.data.issue_id) && !ids.has(e.data.owner_id),
            ),
          });
          this.event(null, "永久删除任务", actor, {
            ids: [...ids],
            recoveryPath,
          });
          result = { recoveryPath };
          break;
        }
        case "bulk_update": {
          const entries = z
            .array(
              z.object({
                id: z.string(),
                revision: z.number().int().positive(),
              }),
            )
            .min(1)
            .max(500)
            .parse(d.issues);
          result = [];
          for (const entry of entries) {
            const old = this.issue(entry.id);
            if (old.revision !== entry.revision)
              throw new Error("版本冲突：批量操作已全部回滚");
            const updated = this.patchIssue(old, d.patch, actor);
            result.push(
              updated.status === old.status
                ? updated
                : this.applyRules(updated, "issue_status_changed", actor),
            );
          }
          break;
        }
        case "trash_issues":
        case "restore_issues": {
          const entries = z
              .array(
                z.object({
                  id: z.string(),
                  revision: z.number().int().positive(),
                }),
              )
              .min(1)
              .max(500)
              .parse(d.issues),
            selected = new Set(entries.map((e) => this.issue(e.id).id));
          for (const entry of entries)
            if (this.issue(entry.id).revision !== entry.revision)
              throw new Error("版本冲突：任务已更新");
          if (operation === "trash_issues") {
            let count = -1;
            while (count !== selected.size) {
              count = selected.size;
              for (const t of before.issues)
                if (t.parent_id && selected.has(t.parent_id))
                  selected.add(t.id);
            }
          }
          result = [];
          for (const t of before.issues.filter((t) => selected.has(t.id)))
            result.push(
              this.patchIssue(
                t,
                { deleted_at: operation === "trash_issues" ? now() : null },
                actor,
              ),
            );
          this.event(
            null,
            operation === "trash_issues" ? "移入回收站" : "恢复任务",
            actor,
            { ids: [...selected] },
          );
          break;
        }
        case "copy_issue": {
          const old = this.issue(z.string().parse(d.id)),
            p = this.project(
              typeof d.project_id === "string" ? d.project_id : old.project_id,
            ),
            {
              id: _,
              key: __,
              revision: ___,
              created_at: ____,
              updated_at: _____,
              ...draft
            } = old;
          result = {
            ...draft,
            project_id: p.id,
            title: `${old.title}（副本）`,
            id: id(),
            key: `${p.prefix}-${p.next_number}`,
            revision: 1,
            created_at: now(),
            updated_at: now(),
            parent_id: null,
            milestone_id: null,
            cycle_id: null,
            status: "todo",
            archived: false,
            deleted_at: null,
            blocked_by: [],
            related_ids: [],
            duplicate_of: null,
            checks: old.checks.map((c) => ({ ...c, id: id(), done: false })),
          };
          this.db
            .prepare("UPDATE projects SET next_number=next_number+1 WHERE id=?")
            .run(p.id);
          this.putIssue(result);
          this.event(result.id, "复制任务", actor, {
            source: old.key,
            ...result,
          });
          break;
        }
        case "move_issues": {
          const entries = z
              .array(
                z.object({
                  id: z.string(),
                  revision: z.number().int().positive(),
                }),
              )
              .min(1)
              .max(500)
              .parse(d.issues),
            destination = z.string().parse(d.project_id);
          this.project(destination);
          const selected = new Set(entries.map((e) => this.issue(e.id).id));
          for (const e of entries)
            if (this.issue(e.id).revision !== e.revision)
              throw new Error("版本冲突：任务已更新");
          let count = -1;
          while (count !== selected.size) {
            count = selected.size;
            for (const t of before.issues)
              if (t.parent_id && selected.has(t.parent_id)) selected.add(t.id);
          }
          result = [];
          for (const t of before.issues.filter((t) => selected.has(t.id))) {
            const p = this.project(destination);
            const updated = {
              ...t,
              project_id: p.id,
              key: `${p.prefix}-${p.next_number}`,
              parent_id:
                t.parent_id && selected.has(t.parent_id) ? t.parent_id : null,
              milestone_id: null,
              cycle_id: null,
              revision: t.revision + 1,
              updated_at: now(),
            };
            this.db
              .prepare(
                "UPDATE projects SET next_number=next_number+1 WHERE id=?",
              )
              .run(p.id);
            this.putIssue(updated, true);
            for (const e of this.entities().filter(
              (e) => e.data.owner_id === t.id && e.kind === "attachment",
            ))
              this.putEntity(
                e.kind,
                { ...e.data, project_id: p.id },
                e.id,
                e.revision,
              );
            this.event(t.id, "移动任务", actor, {
              from: t.key,
              to: updated.key,
            });
            result.push(updated);
          }
          break;
        }
        case "add_comment": {
          const c = z
            .object({
              issue_id: z.string(),
              body: z.string().trim().min(1).max(50000),
            })
            .strict()
            .parse(input);
          this.issue(c.issue_id);
          result = { ...c, id: id(), author: actor, created_at: now() };
          this.insert("comments", result);
          this.event(c.issue_id, "添加评论", actor, { comment_id: result.id });
          break;
        }
        case "edit_comment": {
          const c = this.rows("comments").find((c) => c.id === d.id);
          if (!c) throw new Error("评论不存在");
          if (c.body !== d.previous_body)
            throw new Error("版本冲突：评论已更新");
          const body = z.string().trim().min(1).max(50000).parse(d.body);
          this.db
            .prepare("UPDATE comments SET body=? WHERE id=?")
            .run(body, c.id);
          this.event(c.issue_id, "编辑评论", actor, {
            id: c.id,
            before: c.body,
            body,
          });
          result = { ...c, body };
          break;
        }
        case "bulk_contexts": {
          const changes = bulkContextInput.parse(input).changes;
          if (new Set(changes.map((x) => x.id)).size !== changes.length)
            throw new Error("重复资料");
          result = changes.map((c) => {
            const e = this.entities().find(
              (x) => x.id === c.id && x.kind === "context",
            );
            if (!e) throw new Error("资料不存在");
            return this.putEntity(
              "context",
              { ...e.data, ...c.patch },
              c.id,
              c.revision,
            );
          });
          this.event(null, "批量整理资料", actor, {
            ids: result.map((x: Entity) => x.id),
          });
          break;
        }
        case "save_entity": {
          const kind = z
            .enum(Object.keys(entitySchemas) as [EntityKind, ...EntityKind[]])
            .parse(d.kind);
          if (kind === "attachment")
            throw new Error("附件请使用文件选择入口导入");
          if (
            [
              "memory",
              "memory_version",
              "agent_binding",
              "agent_checkpoint",
            ].includes(kind)
          )
            throw new Error("记忆和会话请使用专用接口");
          if (kind === "context_version")
            throw new Error("历史版本由系统保存，不可直接修改");
          result = this.putEntity(
            kind,
            d.data,
            d.id as string | undefined,
            d.revision as number | undefined,
          );
          if (kind === "document")
            for (const attachment of this.entities().filter(
              (e) =>
                e.kind === "attachment" &&
                e.data.owner_type === "document" &&
                e.data.owner_id === result.id,
            ))
              if (attachment.data.project_id !== result.data.project_id)
                this.putEntity(
                  "attachment",
                  { ...attachment.data, project_id: result.data.project_id },
                  attachment.id,
                  attachment.revision,
                );
          this.event(null, "保存记录", actor, { kind, id: result.id });
          break;
        }
        case "delete_entity": {
          const e = this.entities().find((e) => e.id === d.id);
          if (!e) throw new Error("记录不存在");
          if (e.revision !== d.revision)
            throw new Error("版本冲突：记录已更新");
          if (
            [
              "memory",
              "memory_version",
              "agent_binding",
              "agent_checkpoint",
            ].includes(e.kind)
          )
            throw new Error("记忆请标记失效，历史和会话不可直接删除");
          if (e.kind === "context_version")
            throw new Error("历史版本不可单独删除");
          if (
            e.kind === "knowledge_category" &&
            this.entities().some(
              (x) =>
                (x.kind === "context" && x.data.folder_id === e.id) ||
                (x.kind === "knowledge_category" && x.data.parent_id === e.id),
            )
          )
            throw new Error("分类仍有资料或子分类，请先移动后再删除");
          if (e.kind === "context") {
            if (
              this.entities().some(
                (x) => x.kind === "context_ref" && x.data.context_id === e.id,
              )
            )
              throw new Error("仍有项目引用，请先移除引用或将条目标记失效");
            for (const v of this.entities().filter(
              (x) => x.kind === "context_version" && x.data.context_id === e.id,
            ))
              this.db.prepare("DELETE FROM entities WHERE id=?").run(v.id);
          }
          if (["document", "context"].includes(e.kind))
            for (const a of this.entities().filter(
              (x) => x.kind === "attachment" && x.data.owner_id === e.id,
            ))
              this.db.prepare("DELETE FROM entities WHERE id=?").run(a.id);
          if (e.kind === "member") {
            for (const rule of before.entities.filter(
              (x) => x.kind === "rule" && x.data.set_assignee === e.id,
            ))
              this.putEntity(
                "rule",
                { ...rule.data, set_assignee: "" },
                rule.id,
                rule.revision,
              );
            for (const i of before.issues.filter((i) => i.assignee_id === e.id))
              this.patchIssue(i, { assignee_id: null }, actor);
            for (const p of before.projects.filter((p) => p.lead_id === e.id))
              this.putProject({ ...p, lead_id: null }, true);
          }
          if (e.kind === "cycle")
            for (const i of before.issues.filter((i) => i.cycle_id === e.id))
              this.patchIssue(i, { cycle_id: null }, actor);
          this.db.prepare("DELETE FROM entities WHERE id=?").run(e.id);
          this.event(null, "删除记录", actor, { id: e.id, kind: e.kind });
          result = e;
          break;
        }
        case "update_settings": {
          const settings = settingsSchema.parse(d.settings),
            ids = settings.workflow.map((w) => w.id);
          if (
            new Set(ids).size !== ids.length ||
            statuses.some(
              (k) =>
                !settings.workflow.some((w) => w.id === k && w.category === k),
            )
          )
            throw new Error("基础工作流类别必须保留且状态编号唯一");
          this.db
            .prepare(
              "INSERT INTO preferences VALUES('settings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            )
            .run(JSON.stringify(settings));
          this.event(null, "更新工作流与设置", actor, settings);
          result = settings;
          break;
        }
        case "undo": {
          if (d.token !== hash(before))
            throw new Error("工作区已变化，请刷新后再撤销");
          const entry = this.db
            .prepare("SELECT * FROM undo_history ORDER BY id DESC LIMIT 1")
            .get() as any;
          if (!entry) throw new Error("没有可撤销操作");
          this.load(this.normalize(JSON.parse(entry.snapshot)));
          this.db.prepare("DELETE FROM undo_history WHERE id=?").run(entry.id);
          this.event(null, "撤销操作", actor, { label: entry.label });
          return { label: entry.label };
        }
        case "restore_snapshot": {
          if (d.token !== hash(before))
            throw new Error("工作区已变化，请重新确认恢复");
          this.load(this.normalize(d.snapshot));
          this.event(null, "恢复工作区", actor, {});
          result = { restored: true };
          break;
        }
        case "tick": {
          const day = z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .parse(d.today || today());
          const created: Entity[] = [];
          for (const t of before.issues.filter(
            (i) =>
              !i.deleted_at &&
              !i.archived &&
              !this.closed(i) &&
              !!i.due_date &&
              i.due_date <= day,
          )) {
            const n = this.notify(
              t.due_date < day ? "任务已逾期" : "任务今天到期",
              `${t.key} · ${t.title}`,
              t.id,
              `due:${t.id}:${day}`,
            );
            if (n) created.push(n);
            if (
              t.due_date < day &&
              !before.entities.some(
                (e) =>
                  e.kind === "notification" &&
                  e.data.dedupe === `rules-due:${t.id}:${day}`,
              )
            ) {
              this.applyRules(t, "issue_overdue", actor);
              this.notify(
                "已检查逾期规则",
                t.key,
                t.id,
                `rules-due:${t.id}:${day}`,
              );
            }
          }
          result = created;
          break;
        }
        default:
          throw new Error("不支持的操作");
      }
      this.validate();
      const after = this.snapshot();
      if (hash(before) !== hash(after)) this.remember(operation, before);
      return result;
    });
  }
  private saveCheckpoint(
    binding: Entity,
    q: { context_token: string; handoff: any; artifacts: string[] },
    actor: string,
  ) {
    const packet = memoryContext(this.snapshot(), {
      project_id: binding.data.project_id,
      issue_id: binding.data.issue_id || undefined,
    });
    if (
      q.context_token !== binding.data.context_token ||
      q.context_token !== packet.context_token
    )
      throw new Error("上下文已变化，请重新进入并合并后保存");
    const checkpoint = this.putEntity("agent_checkpoint", {
      project_id: binding.data.project_id,
      issue_id: binding.data.issue_id,
      binding_id: binding.id,
      context_token: q.context_token,
      handoff: q.handoff,
      artifacts: q.artifacts,
    });
    if (binding.data.issue_id)
      this.patchIssue(
        this.issue(binding.data.issue_id),
        { handoff: q.handoff },
        actor,
      );
    const token = memoryContext(this.snapshot(), {
      project_id: binding.data.project_id,
      issue_id: binding.data.issue_id || undefined,
    }).context_token;
    const saved = this.putEntity(
      "agent_binding",
      {
        ...binding.data,
        context_token: token,
        checkpointed: true,
        last_checkpoint_id: checkpoint.id,
      },
      binding.id,
      binding.revision,
    );
    this.event(binding.data.issue_id, "保存 Agent 检查点", actor, {
      checkpoint_id: checkpoint.id,
      artifacts: q.artifacts,
    });
    return {
      saved: true,
      checkpoint,
      binding: saved,
      receipt: {
        checkpoint_id: checkpoint.id,
        saved_at: checkpoint.created_at,
        project_id: binding.data.project_id,
        issue_id: binding.data.issue_id,
        context_token: token,
      },
    };
  }
  export(): Snapshot {
    const {
      dataDir,
      backupWarning,
      projectDeleteTokens,
      workspaceRevision,
      canUndo,
      ...s
    } = this.state();
    return s;
  }
  import(raw: unknown) {
    const s = this.normalize(raw);
    this.tx(() => {
      if (this.rows("projects").length || this.rows("events").length)
        throw new Error("为避免覆盖数据，仅允许导入空数据库");
      this.load(s);
    });
    return this.state();
  }
  async backup() {
    const dir = join(this.dataDir, "backups");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = join(
      dir,
      `localflow-${now().replace(/[:.]/g, "-")}-${id().slice(0, 8)}.sqlite`,
    );
    await backup(this.db, path);
    return path;
  }
  async dailyBackup() {
    try {
      const dir = join(this.dataDir, "backups"),
        marker = join(dir, `daily-${today()}`);
      if (!existsSync(marker)) {
        await this.backup();
        writeFileSync(marker, "ok");
      }
      for (const f of readdirSync(dir)
        .filter((f) => f.endsWith(".sqlite"))
        .sort()
        .reverse()
        .slice(14))
        unlinkSync(join(dir, f));
      for (const f of readdirSync(dir)
        .filter((f) => f.startsWith("daily-"))
        .sort()
        .reverse()
        .slice(14))
        unlinkSync(join(dir, f));
      this.backupWarning = null;
    } catch (e) {
      this.backupWarning = `自动备份失败：${(e as Error).message}`;
    }
  }
  addAttachment(
    source: string,
    owner_type: "issue" | "document" | "context",
    owner_id: string,
  ) {
    const info = statSync(source);
    if (!info.isFile() || info.size > 50 * 1024 * 1024)
      throw new Error("单个附件必须是50MB以内的文件");
    return this.addAttachmentBytes(
      readFileSync(source),
      source.split(/[\\/]/).pop()!,
      owner_type,
      owner_id,
    );
  }
  addAttachmentBytes(
    data: Uint8Array,
    name: string,
    owner_type: "issue" | "document" | "context",
    owner_id: string,
  ) {
    if (data.length > 50 * 1024 * 1024) throw new Error("单个附件不能超过50MB");
    const sha256 = createHash("sha256").update(data).digest("hex"),
      folder = join(this.dataDir, "assets");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!existsSync(join(folder, sha256)))
      writeFileSync(join(folder, sha256), data, { mode: 0o600, flag: "wx" });
    return this.tx(() => {
      const before = this.snapshot();
      const parent =
        owner_type === "issue"
          ? this.issue(owner_id)
          : this.entities().find(
              (e) => e.id === owner_id && e.kind === owner_type,
            );
      if (!parent) throw new Error("附件所属记录不存在");
      const project_id =
        owner_type === "issue"
          ? (parent as Issue).project_id
          : (parent as Entity).data.project_id || null;
      const entity = this.putEntity("attachment", {
        name: attachmentName(name),
        mime: attachmentMime(name),
        size: data.length,
        sha256,
        owner_type,
        owner_id,
        project_id,
      });
      this.validate();
      this.event(owner_type === "issue" ? owner_id : null, "添加附件", "用户", {
        id: entity.id,
        name: entity.data.name,
      });
      this.remember("添加附件", before);
      return entity;
    });
  }
  attachmentPath(attachmentId: string) {
    const e = this.entities().find(
      (e) => e.id === attachmentId && e.kind === "attachment",
    );
    if (!e) throw new Error("附件不存在");
    return join(this.dataDir, "assets", e.data.sha256);
  }
  attachmentInfo(id: string) {
    const e = this.entities().find(
      (e) => e.id === id && e.kind === "attachment",
    );
    if (!e) throw new Error("附件不存在");
    return e;
  }
  attachmentPreview(id: string) {
    const e = this.attachmentInfo(id);
    return previewAttachment(this.attachmentPath(id), e.data);
  }
  attachmentDisplayPath(id: string) {
    const e = this.attachmentInfo(id),
      data = verifiedAttachment(this.attachmentPath(id), e.data.sha256);
    const root = join(this.dataDir, "attachment-views");
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const folder = mkdtempSync(join(root, "view-"));
    const path = join(folder, attachmentName(e.data.name));
    writeFileSync(path, data, { mode: 0o400, flag: "wx" });
    return path;
  }
  exportAttachment(id: string, destination: string) {
    const e = this.attachmentInfo(id);
    const data = verifiedAttachment(this.attachmentPath(id), e.data.sha256);
    // Never overwrite a canonical asset, database or app config through the save dialog.
    const target = resolve(destination);
    if (
      existsSync(target) &&
      (!lstatSync(target).isFile() || lstatSync(target).isSymbolicLink())
    )
      throw new Error("保存目标必须是普通文件");
    const effective = existsSync(target)
      ? realpathSync(target)
      : join(realpathSync(dirname(target)), basename(target));
    const workspace = realpathSync(this.dataDir);
    if (effective === workspace || effective.startsWith(workspace + sep))
      throw new Error("请保存到工作区之外的文件夹");
    writeFileSync(target, data, { mode: 0o600 });
    return target;
  }
  bundle(path: string) {
    const snapshot = this.export(),
      files: Record<string, Uint8Array> = {
        "workspace.json": strToU8(JSON.stringify(snapshot)),
      };
    let size = files["workspace.json"].length;
    for (const e of snapshot.entities.filter((e) => e.kind === "attachment")) {
      const file = join(this.dataDir, "assets", e.data.sha256);
      if (!existsSync(file)) throw new Error(`附件丢失：${e.data.name}`);
      const data = readFileSync(file);
      if (createHash("sha256").update(data).digest("hex") !== e.data.sha256)
        throw new Error("附件校验失败");
      size += data.length;
      if (size > 200 * 1024 * 1024)
        throw new Error("完整备份超过首版 200MB 限制，请保留数据目录副本");
      files[`assets/${e.data.sha256}`] = data;
    }
    writeFileSync(path, zipSync(files, { level: 1 }), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    return path;
  }
  async restoreFile(path: string, token: string) {
    if (path.endsWith(".localflow")) return this.restoreBundle(path, token);
    if (statSync(path).size > 200 * 1024 * 1024)
      throw new Error("备份文件超过 200MB");
    let snapshot: Snapshot;
    if (path.endsWith(".json"))
      snapshot = this.normalize(JSON.parse(readFileSync(path, "utf8")));
    else if (path.endsWith(".sqlite")) {
      const { mkdtempSync, rmSync } = await import("node:fs");
      const { tmpdir } = await import("node:os");
      const dir = mkdtempSync(join(tmpdir(), "localflow-restore-read-"));
      let source: DatabaseSync | undefined, temporary: Store | undefined;
      try {
        source = new DatabaseSync(path, { readOnly: true });
        await backup(source, join(dir, "localflow.sqlite"));
        source.close();
        source = undefined;
        temporary = new Store(dir);
        snapshot = temporary.export();
      } finally {
        source?.close();
        temporary?.close();
        rmSync(dir, { recursive: true, force: true });
      }
    } else throw new Error("请选择 LocalFlow、SQLite 或 JSON 备份");
    for (const e of snapshot.entities.filter((e) => e.kind === "attachment")) {
      const file = join(this.dataDir, "assets", e.data.sha256);
      if (
        !existsSync(file) ||
        createHash("sha256").update(readFileSync(file)).digest("hex") !==
          e.data.sha256
      )
        throw new Error("此备份的附件不在当前工作区，请使用包含附件的完整备份");
    }
    return this.call("restore_snapshot", { snapshot, token });
  }
  restoreBundle(path: string, token: string) {
    if (statSync(path).size > 200 * 1024 * 1024)
      throw new Error("备份文件过大");
    let size = 0;
    const files = unzipSync(readFileSync(path), {
      filter: (f) => {
        if (
          f.name !== "workspace.json" &&
          !/^assets\/[a-f0-9]{64}$/.test(f.name)
        )
          throw new Error("备份包含无效路径");
        size += f.originalSize;
        if (size > 200 * 1024 * 1024) throw new Error("解压数据超过 200MB");
        return true;
      },
    });
    if (!files["workspace.json"]) throw new Error("缺少工作区清单");
    const snapshot = this.normalize(
      JSON.parse(strFromU8(files["workspace.json"])),
    );
    const folder = join(this.dataDir, "assets");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    for (const e of snapshot.entities.filter((e) => e.kind === "attachment")) {
      const data = files[`assets/${e.data.sha256}`];
      if (
        !data ||
        data.length !== e.data.size ||
        createHash("sha256").update(data).digest("hex") !== e.data.sha256
      )
        throw new Error("备份附件校验失败");
      if (!existsSync(join(folder, e.data.sha256)))
        writeFileSync(join(folder, e.data.sha256), data, {
          mode: 0o600,
          flag: "wx",
        });
    }
    return this.call("restore_snapshot", { snapshot, token });
  }
}
