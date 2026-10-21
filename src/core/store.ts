import { DatabaseSync, backup } from "node:sqlite";
import {
  mkdirSync,
  readdirSync,
  unlinkSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import {
  issueInput,
  projectInput,
  milestoneInput,
  deleteProjectInput,
  type Issue,
  type Project,
  type Milestone,
  type Comment,
  type Event,
  type Snapshot,
  type State,
  type Operation,
} from "./model";

export function defaultDataDir() {
  return (
    process.env.LOCALFLOW_DATA_DIR ||
    join(homedir(), "Library", "Application Support", "LocalFlow")
  );
}
const closed = (status: string) => ["done", "cancelled"].includes(status);
const now = () => new Date().toISOString();
const id = () => randomUUID();
const object = z.object({}).passthrough();
export class Store {
  readonly db: DatabaseSync;
  backupWarning: string | null = null;
  constructor(readonly dataDir = defaultDataDir()) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(dataDir, "localflow.sqlite"));
    this.db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
    );
    this.transaction(() => {
      const version = Number(
        (this.db.prepare("PRAGMA user_version").get() as any).user_version,
      );
      if (version > 1) throw new Error("数据库来自较新版本，请升级 LocalFlow");
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,prefix TEXT NOT NULL UNIQUE,description TEXT NOT NULL,color TEXT NOT NULL,next_number INTEGER NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS milestones(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),name TEXT NOT NULL,due_date TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS issues(id TEXT PRIMARY KEY,key TEXT NOT NULL UNIQUE,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,priority INTEGER NOT NULL,labels TEXT NOT NULL,due_date TEXT NOT NULL,parent_id TEXT REFERENCES issues(id) DEFERRABLE INITIALLY DEFERRED,milestone_id TEXT REFERENCES milestones(id),checks TEXT NOT NULL,handoff TEXT NOT NULL,archived INTEGER NOT NULL,revision INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS dependencies(issue_id TEXT REFERENCES issues(id),blocked_by TEXT REFERENCES issues(id),PRIMARY KEY(issue_id,blocked_by));
        CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,issue_id TEXT NOT NULL REFERENCES issues(id),body TEXT NOT NULL,author TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,issue_id TEXT REFERENCES issues(id),action TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL,detail TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS issues_project ON issues(project_id);
        CREATE INDEX IF NOT EXISTS comments_issue ON comments(issue_id);
        PRAGMA user_version=1;
      `);
    });
  }
  close() {
    this.db.close();
  }
  private transaction<T>(fn: () => T): T {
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
  private event(
    issue: string | null,
    action: string,
    actor: string,
    detail: unknown,
  ) {
    this.db
      .prepare("INSERT INTO events VALUES(?,?,?,?,?,?)")
      .run(id(), issue, action, actor, now(), JSON.stringify(detail));
  }
  private project(projectId: string): Project {
    const p = this.db
      .prepare("SELECT * FROM projects WHERE id=?")
      .get(projectId);
    if (!p) throw new Error("项目不存在");
    return p as unknown as Project;
  }
  private issues(): Issue[] {
    const dependencies = this.rows("dependencies");
    return this.rows("issues").map((r) => ({
      ...r,
      labels: JSON.parse(r.labels),
      checks: JSON.parse(r.checks),
      handoff: JSON.parse(r.handoff),
      archived: !!r.archived,
      blocked_by: dependencies
        .filter((d) => d.issue_id === r.id)
        .map((d) => d.blocked_by),
    }));
  }
  state(): State {
    // A single read transaction gives every table the same SQLite snapshot.
    this.db.exec("BEGIN");
    try {
      const snapshot = this.snapshot();
      const result: State = {
        ...snapshot,
        dataDir: this.dataDir,
        backupWarning: this.backupWarning,
        projectDeleteTokens: Object.fromEntries(
          snapshot.projects.map((p) => [
            p.id,
            this.projectDeleteToken(snapshot, p.id),
          ]),
        ),
      };
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  private snapshot(): Snapshot {
    return {
      format: 1,
      projects: this.rows("projects") as Project[],
      milestones: this.rows("milestones") as Milestone[],
      issues: this.issues(),
      comments: this.rows("comments") as Comment[],
      events: this.db
        .prepare("SELECT * FROM events ORDER BY created_at DESC,id DESC")
        .all() as Event[],
    };
  }
  private projectDeleteToken(snapshot: Snapshot, projectId: string): string {
    const sorted = <T extends { id: string }>(rows: T[]) =>
      [...rows].sort((a, b) => a.id.localeCompare(b.id));
    const issues = sorted(
      snapshot.issues.filter((i) => i.project_id === projectId),
    ).map((i) => ({ ...i, blocked_by: [...i.blocked_by].sort() }));
    const ids = new Set(issues.map((i) => i.id));
    const contents = {
      project: snapshot.projects.find((p) => p.id === projectId),
      issues,
      milestones: sorted(
        snapshot.milestones.filter((m) => m.project_id === projectId),
      ),
      comments: sorted(snapshot.comments.filter((c) => ids.has(c.issue_id))),
      events: sorted(
        snapshot.events.filter((e) => e.issue_id && ids.has(e.issue_id)),
      ),
    };
    return createHash("sha256").update(JSON.stringify(contents)).digest("hex");
  }
  private validateRelations() {
    const all = this.issues(),
      map = new Map(all.map((i) => [i.id, i]));
    for (const issue of all) {
      const relatives = [
        ...(issue.parent_id ? [issue.parent_id] : []),
        ...issue.blocked_by,
      ];
      for (const target of relatives) {
        const other = map.get(target);
        if (!other || other.project_id !== issue.project_id)
          throw new Error("父任务与依赖必须存在且属于同一项目");
        if (target === issue.id) throw new Error("任务不能关联自身");
      }
      if (issue.milestone_id) {
        const m = this.db
          .prepare("SELECT * FROM milestones WHERE id=?")
          .get(issue.milestone_id) as any;
        if (!m || m.project_id !== issue.project_id)
          throw new Error("里程碑必须属于同一项目");
      }
      if (issue.status === "done") {
        if (issue.checks.some((c) => !c.done))
          throw new Error(`${issue.key} 还有未通过的验收标准`);
        if (issue.blocked_by.some((b) => !closed(map.get(b)!.status)))
          throw new Error(`${issue.key} 仍被未完成任务阻塞`);
        if (all.some((c) => c.parent_id === issue.id && !closed(c.status)))
          throw new Error(`${issue.key} 还有未完成子任务`);
      }
    }
    for (const relation of ["parent", "dependency"]) {
      const visiting = new Set<string>(),
        visited = new Set<string>();
      const visit = (key: string) => {
        if (visiting.has(key))
          throw new Error(
            relation === "parent" ? "父子任务不能成环" : "任务依赖不能成环",
          );
        if (visited.has(key)) return;
        visiting.add(key);
        const task = map.get(key)!;
        for (const next of relation === "parent"
          ? task.parent_id
            ? [task.parent_id]
            : []
          : task.blocked_by)
          visit(next);
        visiting.delete(key);
        visited.add(key);
      };
      for (const task of all) visit(task.id);
    }
    const visiting = new Set<string>(),
      visited = new Set<string>();
    const visitCompletion = (key: string) => {
      if (visiting.has(key))
        throw new Error(
          "完成条件成环：父任务需等待子任务，子任务不能再等待该父任务或其依赖链",
        );
      if (visited.has(key)) return;
      visiting.add(key);
      const task = map.get(key)!;
      for (const dep of new Set([
        ...task.blocked_by,
        ...all.filter((i) => i.parent_id === key).map((i) => i.id),
      ]))
        visitCompletion(dep);
      visiting.delete(key);
      visited.add(key);
    };
    for (const task of all) visitCompletion(task.id);
  }
  private insertIssue(task: Issue) {
    const { blocked_by, ...r } = task;
    const row = {
      ...r,
      labels: JSON.stringify(r.labels),
      checks: JSON.stringify(r.checks),
      handoff: JSON.stringify(r.handoff),
      archived: Number(r.archived),
    };
    const keys = Object.keys(row);
    this.db
      .prepare(
        `INSERT INTO issues(${keys.join(",")}) VALUES(${keys.map(() => "?").join(",")})`,
      )
      .run(...Object.values(row));
    for (const dep of new Set(blocked_by))
      this.db.prepare("INSERT INTO dependencies VALUES(?,?)").run(task.id, dep);
  }
  call(operation: Operation, input: unknown = {}, actor = "用户"): unknown {
    z.string().trim().min(1).max(100).parse(actor);
    if (operation === "state") return this.state();
    return this.transaction(() => {
      const data = object.parse(input);
      switch (operation) {
        case "create_project": {
          const p = projectInput.parse(input);
          const project = { ...p, id: id(), next_number: 1, created_at: now() };
          this.db
            .prepare("INSERT INTO projects VALUES(?,?,?,?,?,?,?)")
            .run(
              project.id,
              p.name,
              p.prefix,
              p.description,
              p.color,
              1,
              project.created_at,
            );
          this.event(null, "创建项目", actor, p);
          return project;
        }
        case "update_project": {
          const projectId = z.string().parse(data.id);
          const p = projectInput.parse(data.project);
          const old = this.project(projectId);
          if (p.prefix !== old.prefix)
            throw new Error("项目编号前缀创建后不可修改");
          this.db
            .prepare(
              "UPDATE projects SET name=?,description=?,color=? WHERE id=?",
            )
            .run(p.name, p.description, p.color, projectId);
          this.event(null, "更新项目", actor, { id: projectId, ...p });
          return this.project(projectId);
        }
        case "delete_project": {
          const request = deleteProjectInput.parse(input);
          const project = this.project(request.id);
          if (request.confirm_name !== project.name)
            throw new Error("项目名称不匹配，未执行删除");
          const snapshot = this.snapshot();
          if (request.token !== this.projectDeleteToken(snapshot, project.id))
            throw new Error("项目内容已变化，请重新打开删除确认并核对后再删除");
          const folder = join(this.dataDir, "backups");
          mkdirSync(folder, { recursive: true, mode: 0o700 });
          const recoveryPath = join(
            folder,
            `before-delete-${new Date().toISOString().replace(/[:.]/g, "-")}-${id()}.json`,
          );
          // Capture the complete workspace under the same writer lock as the deletion.
          // A failed snapshot write aborts the transaction before any data is removed.
          writeFileSync(recoveryPath, JSON.stringify(snapshot, null, 2), {
            encoding: "utf8",
            mode: 0o600,
            flag: "wx",
            flush: true,
          });
          const target = "SELECT id FROM issues WHERE project_id=?";
          this.db
            .prepare(
              `DELETE FROM dependencies WHERE issue_id IN (${target}) OR blocked_by IN (${target})`,
            )
            .run(project.id, project.id);
          this.db
            .prepare(`DELETE FROM comments WHERE issue_id IN (${target})`)
            .run(project.id);
          this.db
            .prepare(`DELETE FROM events WHERE issue_id IN (${target})`)
            .run(project.id);
          this.db
            .prepare("UPDATE issues SET parent_id=NULL WHERE project_id=?")
            .run(project.id);
          this.db
            .prepare("DELETE FROM issues WHERE project_id=?")
            .run(project.id);
          this.db
            .prepare("DELETE FROM milestones WHERE project_id=?")
            .run(project.id);
          this.db.prepare("DELETE FROM projects WHERE id=?").run(project.id);
          this.event(null, "删除项目", actor, {
            id: project.id,
            name: project.name,
            prefix: project.prefix,
            recoveryPath,
          });
          return { id: project.id, name: project.name, recoveryPath };
        }
        case "create_milestone": {
          const m = milestoneInput.parse(input);
          this.project(m.project_id);
          const key = id();
          this.db
            .prepare("INSERT INTO milestones VALUES(?,?,?,?)")
            .run(key, m.project_id, m.name, m.due_date);
          this.event(null, "创建里程碑", actor, m);
          return { ...m, id: key };
        }
        case "create_issue": {
          const task = issueInput.parse(input);
          const p = this.project(task.project_id);
          const issue: Issue = {
            ...task,
            id: id(),
            key: `${p.prefix}-${p.next_number}`,
            revision: 1,
            created_at: now(),
            updated_at: now(),
          };
          this.db
            .prepare("UPDATE projects SET next_number=next_number+1 WHERE id=?")
            .run(p.id);
          this.insertIssue(issue);
          this.validateRelations();
          this.event(issue.id, "创建任务", actor, issue);
          return issue;
        }
        case "update_issue": {
          const key = z.string().parse(data.id),
            revision = z.number().int().positive().parse(data.revision);
          const old = this.issues().find((i) => i.id === key || i.key === key);
          if (!old) throw new Error("任务不存在");
          if (old.revision !== revision)
            throw new Error(
              "版本冲突：任务已被其他窗口或 AI 更新，请重新加载后再修改",
            );
          const patch = issueInput.partial().parse(data.patch);
          if (patch.project_id && patch.project_id !== old.project_id)
            throw new Error("首版不支持跨项目移动任务");
          const {
            id: oldId,
            key: oldKey,
            revision: oldRevision,
            created_at: created,
            updated_at: modified,
            ...oldInput
          } = old;
          const task = issueInput.parse({ ...oldInput, ...patch });
          const updated = {
            ...old,
            ...task,
            revision: old.revision + 1,
            updated_at: now(),
          };
          const { blocked_by, ...r } = updated;
          const row = {
            ...r,
            labels: JSON.stringify(r.labels),
            checks: JSON.stringify(r.checks),
            handoff: JSON.stringify(r.handoff),
            archived: Number(r.archived),
          };
          const keys = Object.keys(row).filter(
            (k) => k !== "id",
          ) as (keyof typeof row)[];
          this.db
            .prepare(
              `UPDATE issues SET ${keys.map((k) => `${k}=?`).join(",")} WHERE id=?`,
            )
            .run(...keys.map((k) => row[k]), old.id);
          this.db
            .prepare("DELETE FROM dependencies WHERE issue_id=?")
            .run(old.id);
          for (const dep of new Set(blocked_by))
            this.db
              .prepare("INSERT INTO dependencies VALUES(?,?)")
              .run(old.id, dep);
          this.validateRelations();
          this.event(old.id, "更新任务", actor, {
            revision: updated.revision,
            patch,
          });
          return updated;
        }
        case "add_comment": {
          const c = z
            .object({
              issue_id: z.string(),
              body: z.string().trim().min(1).max(50000),
            })
            .strict()
            .parse(input);
          if (!this.issues().some((i) => i.id === c.issue_id))
            throw new Error("任务不存在");
          const comment = { ...c, id: id(), author: actor, created_at: now() };
          this.db
            .prepare("INSERT INTO comments VALUES(?,?,?,?,?)")
            .run(comment.id, c.issue_id, c.body, actor, comment.created_at);
          this.event(c.issue_id, "添加评论", actor, { comment_id: comment.id });
          return comment;
        }
        default:
          throw new Error("不支持的操作");
      }
    });
  }
  async backup() {
    const folder = join(this.dataDir, "backups");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const path = join(
      folder,
      `localflow-${new Date().toISOString().replace(/[:.]/g, "-")}-${id().slice(0, 8)}.sqlite`,
    );
    await backup(this.db, path);
    return path;
  }
  async dailyBackup() {
    try {
      const folder = join(this.dataDir, "backups"),
        date = new Date(),
        day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      // Local date marker is separate from UTC timestamp filenames.
      const { writeFileSync } = await import("node:fs");
      const marker = join(folder, `daily-${day}`);
      if (!existsSync(marker)) {
        await this.backup();
        writeFileSync(marker, "ok");
      }
      const files = readdirSync(folder)
        .filter((f) => f.endsWith(".sqlite"))
        .sort()
        .reverse();
      for (const file of files.slice(14)) unlinkSync(join(folder, file));
      for (const f of readdirSync(folder)
        .filter((f) => f.startsWith("daily-"))
        .sort()
        .reverse()
        .slice(14))
        unlinkSync(join(folder, f));
      this.backupWarning = null;
    } catch (e) {
      this.backupWarning = `自动备份失败：${(e as Error).message}`;
    }
  }
  export(): Snapshot {
    const { dataDir, backupWarning, projectDeleteTokens, ...snapshot } =
      this.state();
    return snapshot;
  }
  import(raw: unknown) {
    const snapshot = z
      .object({
        format: z.literal(1),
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
            detail: z.string().refine((value) => {
              try {
                JSON.parse(value);
                return true;
              } catch {
                return false;
              }
            }, "活动详情必须为 JSON"),
          }),
        ),
      })
      .strict()
      .parse(raw);
    this.transaction(() => {
      if (this.rows("projects").length)
        throw new Error("为避免覆盖数据，仅允许导入空数据库");
      for (const p of snapshot.projects)
        this.db
          .prepare("INSERT INTO projects VALUES(?,?,?,?,?,?,?)")
          .run(
            p.id,
            p.name,
            p.prefix,
            p.description,
            p.color,
            p.next_number,
            p.created_at,
          );
      for (const m of snapshot.milestones)
        this.db
          .prepare("INSERT INTO milestones VALUES(?,?,?,?)")
          .run(m.id, m.project_id, m.name, m.due_date);
      // Deferred foreign keys permit arbitrary parent/dependency ordering in a snapshot.
      this.db.exec("PRAGMA defer_foreign_keys=ON");
      for (const t of snapshot.issues) this.insertIssue(t);
      for (const c of snapshot.comments)
        this.db
          .prepare("INSERT INTO comments VALUES(?,?,?,?,?)")
          .run(c.id, c.issue_id, c.body, c.author, c.created_at);
      for (const e of snapshot.events)
        this.db
          .prepare("INSERT INTO events VALUES(?,?,?,?,?,?)")
          .run(e.id, e.issue_id, e.action, e.actor, e.created_at, e.detail);
      this.validateRelations();
      for (const p of snapshot.projects) {
        const nums = snapshot.issues
          .filter((i) => i.project_id === p.id)
          .map((i) => {
            if (
              !i.key.startsWith(p.prefix + "-") ||
              !/^\d+$/.test(i.key.slice(p.prefix.length + 1))
            )
              throw new Error("任务编号格式无效");
            return Number(i.key.slice(p.prefix.length + 1));
          });
        if (
          nums.some((n) => !Number.isSafeInteger(n) || n < 1) ||
          nums.some((n) => n >= p.next_number)
        )
          throw new Error("项目编号计数器无效");
      }
    });
    return this.state();
  }
}
