import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { zipSync, strToU8 } from "fflate";
import { Store } from "../src/core/store";
import { filterSchema, matches } from "../src/core/model";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "localflow-v2-")),
    s = new Store(dir),
    p = s.call("create_project", { name: "项目 A", prefix: "AA" }),
    q = s.call("create_project", { name: "项目 B", prefix: "BB" });
  return {
    dir,
    s,
    p,
    q,
    done: () => {
      s.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const task = (f: ReturnType<typeof fixture>, title: string, extra: any = {}) =>
  f.s.call("create_issue", { project_id: f.p.id, title, ...extra });
test("批量操作原子回滚、跨项目复制与整棵子树移动", () => {
  const f = fixture();
  try {
    const a = task(f, "父"),
      b = task(f, "子", { parent_id: a.id });
    assert.throws(
      () =>
        f.s.call("bulk_update", {
          issues: [
            { id: a.id, revision: 1 },
            { id: b.id, revision: 999 },
          ],
          patch: { priority: 0 },
        }),
      /回滚/,
    );
    assert.equal(f.s.call("get_issue", { id: a.id }).issue.priority, 2);
    const copy = f.s.call("copy_issue", { id: a.id, project_id: f.q.id });
    assert.equal(copy.key, "BB-1");
    const moved = f.s.call("move_issues", {
      issues: [{ id: a.id, revision: 1 }],
      project_id: f.q.id,
    });
    assert.equal(moved.length, 2);
    assert.equal(moved.find((i: any) => i.id === b.id).parent_id, a.id);
    assert.equal(new Set(f.s.state().issues.map((i) => i.key)).size, 3);
  } finally {
    f.done();
  }
});
test("回收站可恢复父子任务，撤销有工作区并发保护", () => {
  const f = fixture();
  try {
    const a = task(f, "父"),
      b = task(f, "子", { parent_id: a.id });
    f.s.call("trash_issues", { issues: [{ id: a.id, revision: 1 }] });
    assert.ok(f.s.state().issues.every((i) => i.deleted_at));
    const state = f.s.state();
    assert.throws(() => f.s.call("undo", { token: "stale" }), /已变化/);
    f.s.call("undo", { token: state.workspaceRevision });
    assert.ok(f.s.state().issues.every((i) => !i.deleted_at));
    const all = f.s.state().issues;
    f.s.call("trash_issues", {
      issues: all.map((i) => ({ id: i.id, revision: i.revision })),
    });
    const deleted = f.s.state().issues;
    f.s.call("restore_issues", {
      issues: deleted.map((i) => ({ id: i.id, revision: i.revision })),
    });
    assert.ok(f.s.state().issues.every((i) => !i.deleted_at));
  } finally {
    f.done();
  }
});
test("项目生命周期、里程碑修改删除、评论编辑均持久化", () => {
  const g = fixture();
  try {
    const { id, next_number, created_at, ...p } = g.p;
    g.s.call("update_project", {
      id,
      project: {
        ...p,
        status: "active",
        start_date: "2026-10-01",
        target_date: "2026-11-01",
        archived: true,
        health: "at_risk",
      },
    });
    const m = g.s.call("create_milestone", { project_id: id, name: "原始" });
    g.s.call("update_milestone", {
      id: m.id,
      milestone: { project_id: id, name: "更新", due_date: "2026-10-28" },
    });
    const t = task(g, "任务", { milestone_id: m.id });
    const c = g.s.call("add_comment", { issue_id: t.id, body: "旧内容" });
    g.s.call("edit_comment", {
      id: c.id,
      previous_body: "旧内容",
      body: "新内容",
    });
    assert.throws(
      () =>
        g.s.call("edit_comment", {
          id: c.id,
          previous_body: "旧内容",
          body: "过期覆盖",
        }),
      /版本冲突/,
    );
    g.s.call("delete_milestone", { id: m.id });
    assert.equal(g.s.state().issues[0].milestone_id, null);
    assert.equal(g.s.state().projects[0].health, "at_risk");
    assert.equal(g.s.state().comments[0].body, "新内容");
  } finally {
    g.done();
  }
});
test("跨项目关系与重复链约束，工作流自定义完成类别沿用验收规则", () => {
  const f = fixture();
  try {
    const a = task(f, "前置"),
      b = f.s.call("create_issue", {
        project_id: f.q.id,
        title: "跨项目",
        blocked_by: [a.id],
        related_ids: [a.id],
      });
    assert.equal(b.blocked_by[0], a.id);
    f.s.call("update_issue", {
      id: b.id,
      revision: 1,
      patch: { duplicate_of: a.id },
    });
    assert.throws(
      () =>
        f.s.call("update_issue", {
          id: a.id,
          revision: 1,
          patch: { duplicate_of: b.id },
        }),
      /成环/,
    );
    const settings = f.s.state().settings;
    settings.workflow.push({
      id: "accepted",
      name: "已验收",
      category: "done",
    });
    f.s.call("update_settings", { settings });
    const t = task(f, "检查", {
      checks: [{ id: "x", text: "通过", done: false }],
    });
    assert.throws(
      () =>
        f.s.call("update_issue", {
          id: t.id,
          revision: 1,
          patch: { status: "accepted" },
        }),
      /验收/,
    );
    f.s.call("update_issue", {
      id: t.id,
      revision: 1,
      patch: {
        status: "accepted",
        checks: [{ id: "x", text: "通过", done: true }],
      },
    });
    assert.equal(f.s.call("get_issue", { id: t.id }).issue.status, "accepted");
  } finally {
    f.done();
  }
});
test("视图、模板、负责人、迭代、文档、组合的校验、冲突与导出恢复", () => {
  const f = fixture(),
    restore = new Store(join(f.dir, "restored"));
  try {
    const member = f.s.call("save_entity", {
        kind: "member",
        data: { name: "自己" },
      }),
      cycle = f.s.call("save_entity", {
        kind: "cycle",
        data: {
          name: "第一期",
          project_id: f.p.id,
          start_date: "2026-10-01",
          end_date: "2026-10-14",
        },
      });
    const t = task(f, "计划", {
      assignee_id: member.id,
      cycle_id: cycle.id,
      estimate: 5,
      labels: ["评测"],
      due_date: "2026-10-10",
    });
    for (const [kind, data] of [
      [
        "view",
        {
          name: "紧急评测",
          filters: filterSchema.parse({ label: "评测" }),
          layout: "tree",
        },
      ],
      [
        "template",
        {
          name: "验收模板",
          issue: {
            title: "检查",
            checks: [{ id: "x", text: "有证据", done: false }],
          },
        },
      ],
      [
        "document",
        { title: "说明", project_id: f.p.id, body: "# 标题\n\n文档" },
      ],
      ["initiative", { name: "本季度", project_ids: [f.p.id, f.q.id] }],
      [
        "session",
        {
          issue_id: t.id,
          title: "执行对话",
          url: "codex://threads/test-thread",
        },
      ],
    ] as any[])
      f.s.call("save_entity", { kind, data });
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "cycle",
          data: {
            name: "倒序",
            project_id: f.p.id,
            start_date: "2026-10-10",
            end_date: "2026-10-01",
          },
        }),
      /日期/,
    );
    f.s.call("save_entity", {
      kind: "member",
      id: member.id,
      revision: 1,
      data: { name: "更新" },
    });
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "member",
          id: member.id,
          revision: 1,
          data: { name: "过期" },
        }),
      /版本冲突/,
    );
    restore.import(f.s.export());
    assert.deepEqual(restore.export(), f.s.export());
    assert.equal(
      f.s.call("query_issues", { filters: { label: "评测" }, limit: 1 }).total,
      1,
    );
    assert.equal(
      matches(t, filterSchema.parse({ due: "overdue" }), "2026-10-21"),
      true,
    );
    f.s.call("delete_entity", { id: cycle.id, revision: cycle.revision });
    assert.equal(f.s.call("get_issue", { id: t.id }).issue.cycle_id, null);
  } finally {
    restore.close();
    f.done();
  }
});
test("规则单轮执行、提醒去重，自动变更仍受验收约束", () => {
  const f = fixture();
  try {
    f.s.call("save_entity", {
      kind: "rule",
      data: {
        name: "新任务加标签",
        event: "issue_created",
        project_id: f.p.id,
        add_label: "自动",
        set_priority: 1,
        notify: true,
      },
    });
    const t = task(f, "自动任务", { due_date: "2026-10-10" });
    assert.deepEqual(t.labels, ["自动"]);
    assert.equal(t.priority, 1);
    const first = f.s.call("tick", { today: "2026-10-21" });
    assert.equal(first.length, 1);
    assert.equal(f.s.call("tick", { today: "2026-10-21" }).length, 0);
    f.s.call("save_entity", {
      kind: "rule",
      data: {
        name: "非法完成",
        event: "issue_created",
        project_id: f.p.id,
        set_status: "done",
      },
    });
    assert.throws(
      () =>
        task(f, "不可跳过", {
          checks: [{ id: "a", text: "验收", done: false }],
        }),
      /验收/,
    );
    assert.equal(f.s.state().issues.length, 1);
  } finally {
    f.done();
  }
});
test("附件复制与完整备份恢复包含实体和字节，拒绝路径注入与哈希损坏", () => {
  const f = fixture(),
    restore = new Store(join(f.dir, "restore"));
  try {
    const t = task(f, "有附件"),
      source = join(f.dir, "example.png");
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1kAAAAASUVORK5CYII=",
      "base64",
    );
    writeFileSync(source, bytes);
    const a = f.s.addAttachment(source, "issue", t.id);
    assert.deepEqual(readFileSync(f.s.attachmentPath(a.id)), bytes);
    const path = join(f.dir, "full.localflow");
    f.s.bundle(path);
    restore.restoreBundle(path, restore.state().workspaceRevision);
    assert.equal(restore.state().issues.length, 1);
    assert.deepEqual(readFileSync(restore.attachmentPath(a.id)), bytes);
    const bad = join(f.dir, "bad.localflow");
    writeFileSync(bad, zipSync({ "../escape": strToU8("x") }));
    assert.throws(
      () => restore.restoreBundle(bad, restore.state().workspaceRevision),
      /无效路径/,
    );
    const missing = join(f.dir, "missing.localflow");
    writeFileSync(
      missing,
      zipSync({ "workspace.json": strToU8(JSON.stringify(f.s.export())) }),
    );
    assert.throws(
      () => restore.restoreBundle(missing, restore.state().workspaceRevision),
      /校验失败/,
    );
  } finally {
    restore.close();
    f.done();
  }
});
test("从 v1 数据库迁移保留原任务，升级前快照可单独读取", () => {
  const dir = mkdtempSync(join(tmpdir(), "localflow-migration-"));
  let s: Store | undefined;
  try {
    const db = new DatabaseSync(join(dir, "localflow.sqlite"));
    db.exec(
      `CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,prefix TEXT,description TEXT,color TEXT,next_number INTEGER,created_at TEXT);CREATE TABLE issues(id TEXT PRIMARY KEY,key TEXT,project_id TEXT,title TEXT,description TEXT,status TEXT,priority INTEGER,labels TEXT,due_date TEXT,parent_id TEXT,milestone_id TEXT,checks TEXT,handoff TEXT,archived INTEGER,revision INTEGER,created_at TEXT,updated_at TEXT);INSERT INTO projects VALUES('p','旧项目','OLD','','#8580f9',2,'2026-10-01');INSERT INTO issues VALUES('t','OLD-1','p','旧任务','','todo',2,'[]','',NULL,NULL,'[]','{"current":"继续","decisions":"","questions":"","next":"验收"}',0,1,'2026-10-01','2026-10-01');PRAGMA user_version=1;`,
    );
    db.close();
    s = new Store(dir);
    assert.equal(s.state().issues[0].key, "OLD-1");
    assert.equal(s.state().issues[0].handoff.current, "继续");
    assert.equal(s.state().issues[0].estimate, 0);
    assert.equal(s.state().format, 2);
    const backup = new DatabaseSync(
        join(dir, "migrations", readdirSync(join(dir, "migrations"))[0]),
      ),
      version = backup.prepare("PRAGMA user_version").get()!.user_version;
    assert.equal(version, 1);
    assert.equal(backup.prepare("SELECT count(*) n FROM issues").get()!.n, 1);
    backup.close();
  } finally {
    s?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("手动排序整批冲突回滚；永久删除先留快照，清理关系并可撤销", () => {
  const f = fixture();
  try {
    const a = task(f, "父"),
      b = task(f, "子", { parent_id: a.id }),
      c = task(f, "外部", { related_ids: [a.id] });
    assert.throws(
      () =>
        f.s.call("reorder_issues", {
          issues: [
            { id: a.id, revision: 1, rank: 7 },
            { id: b.id, revision: 99, rank: 8 },
          ],
        }),
      /回滚/,
    );
    assert.equal(f.s.call("get_issue", { id: a.id }).issue.rank, 0);
    f.s.call("reorder_issues", {
      issues: [
        { id: a.id, revision: 1, rank: 7 },
        { id: b.id, revision: 1, rank: 8 },
      ],
    });
    assert.equal(f.s.call("get_issue", { id: a.id }).issue.rank, 7);
    f.s.call("trash_issues", { issues: [{ id: a.id, revision: 2 }] });
    const trashed = f.s.call("get_issue", { id: a.id }).issue;
    assert.throws(
      () =>
        f.s.call("purge_issues", {
          issues: [{ id: a.id, revision: trashed.revision }],
          token: "stale",
        }),
      /工作区已变化/,
    );
    const result = f.s.call("purge_issues", {
      issues: [{ id: a.id, revision: trashed.revision }],
      token: f.s.state().workspaceRevision,
    });
    assert.ok(readFileSync(result.recoveryPath).length);
    assert.equal(f.s.state().issues.length, 1);
    assert.deepEqual(f.s.call("get_issue", { id: c.id }).issue.related_ids, []);
    f.s.call("undo", { token: f.s.state().workspaceRevision });
    assert.equal(f.s.state().issues.length, 3);
  } finally {
    f.done();
  }
});
test("JSON 与 SQLite 界面恢复共用验证、原备份不改写、拒绝过期工作区", async () => {
  const f = fixture(),
    target = new Store(join(f.dir, "destination"));
  try {
    task(f, "备份原任务");
    const path = join(f.dir, "export.json");
    writeFileSync(path, JSON.stringify(f.s.export()));
    const stale = target.state().workspaceRevision;
    await target.restoreFile(path, stale);
    assert.equal(target.state().issues[0].title, "备份原任务");
    await assert.rejects(target.restoreFile(path, stale), /工作区已变化/);
    const db = await f.s.backup(),
      bytes = readFileSync(db);
    await target.restoreFile(db, target.state().workspaceRevision);
    assert.deepEqual(readFileSync(db), bytes);
    assert.equal(target.state().issues.length, 1);
    target.call("undo", { token: target.state().workspaceRevision });
    assert.equal(target.state().issues[0].title, "备份原任务");
  } finally {
    target.close();
    f.done();
  }
});
test("移除负责人清空规则指派，工作流不能留下失效模板或规则", () => {
  const f = fixture();
  try {
    const m = f.s.call("save_entity", {
      kind: "member",
      data: { name: "负责人" },
    });
    f.s.call("save_entity", {
      kind: "rule",
      data: { name: "指派", event: "issue_created", set_assignee: m.id },
    });
    f.s.call("delete_entity", { id: m.id, revision: m.revision });
    assert.equal(
      f.s.state().entities.find((e) => e.kind === "rule")!.data.set_assignee,
      "",
    );
    task(f, "仍能创建");
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "rule",
          data: {
            name: "坏规则",
            event: "issue_created",
            set_status: "absent",
          },
        }),
      /状态不存在/,
    );
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "template",
          data: { name: "坏模板", issue: { status: "absent" } },
        }),
      /状态不存在/,
    );
  } finally {
    f.done();
  }
});

test("工时记录可重开持久化，拒绝双重计时与倒序区间", () => {
  const f = fixture();
  try {
    const a = task(f, "任务 A"),
      b = task(f, "任务 B");
    const timer = f.s.call("save_entity", {
      kind: "time_entry",
      data: {
        issue_id: a.id,
        started_at: "2026-10-21T01:00:00.000Z",
        ended_at: null,
      },
    });
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "time_entry",
          data: {
            issue_id: b.id,
            started_at: "2026-10-21T02:00:00.000Z",
            ended_at: null,
          },
        }),
      /计时/,
    );
    assert.throws(
      () =>
        f.s.call("save_entity", {
          id: timer.id,
          revision: timer.revision,
          kind: timer.kind,
          data: { ...timer.data, ended_at: "2026-10-20T00:00:00.000Z" },
        }),
      /早于/,
    );
    f.s.call("save_entity", {
      id: timer.id,
      revision: timer.revision,
      kind: timer.kind,
      data: { ...timer.data, ended_at: "2026-10-21T02:00:00.000Z" },
    });
    const second = new Store(f.dir);
    assert.equal(
      second.state().entities.find((e) => e.kind === "time_entry")!.data
        .ended_at,
      "2026-10-21T02:00:00.000Z",
    );
    second.close();
  } finally {
    f.done();
  }
});

test("文档跨项目移动同步附件归属，删除原项目保留移动后的文档与附件", () => {
  const f = fixture();
  try {
    const doc = f.s.call("save_entity", {
      kind: "document",
      data: { title: "移动文档", project_id: f.p.id },
    });
    const file = join(f.dir, "attachment.txt");
    writeFileSync(file, "本地证据");
    const attachment = f.s.addAttachment(file, "document", doc.id);
    f.s.call("save_entity", {
      kind: "document",
      id: doc.id,
      revision: doc.revision,
      data: { ...doc.data, project_id: f.q.id },
    });
    assert.equal(
      f.s.state().entities.find((e) => e.id === attachment.id)!.data.project_id,
      f.q.id,
    );
    f.s.call("delete_project", {
      id: f.p.id,
      confirm_name: f.p.name,
      token: f.s.state().projectDeleteTokens[f.p.id],
    });
    assert.ok(f.s.state().entities.some((e) => e.id === attachment.id));
    assert.equal(
      readFileSync(f.s.attachmentPath(attachment.id), "utf8"),
      "本地证据",
    );
    f.s.call("delete_project", {
      id: f.q.id,
      confirm_name: f.q.name,
      token: f.s.state().projectDeleteTokens[f.q.id],
    });
    assert.equal(f.s.state().entities.length, 0);
  } finally {
    f.done();
  }
});
test("恢复拒绝缺少基础状态的工作流，工时允许不同 ISO 精度的合法区间", () => {
  const f = fixture();
  try {
    const t = task(f, "工时精度");
    f.s.call("save_entity", {
      kind: "time_entry",
      data: {
        issue_id: t.id,
        started_at: "2026-10-21T01:00:00Z",
        ended_at: "2026-10-21T01:00:00.500Z",
      },
    });
    const snapshot = f.s.export();
    snapshot.settings.workflow = snapshot.settings.workflow.map((w, i) => ({
      ...w,
      id: `custom-${i}`,
    }));
    assert.throws(
      () =>
        f.s.call("restore_snapshot", {
          snapshot,
          token: f.s.state().workspaceRevision,
        }),
      /基础工作流/,
    );
    assert.equal(f.s.state().issues.length, 1);
  } finally {
    f.done();
  }
});
