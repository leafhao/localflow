import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store";
import type { Issue, Project, Milestone } from "../src/core/model";
function fixture() {
  const path = mkdtempSync(join(tmpdir(), "localflow-test-"));
  const store = new Store(path);
  const project = store.call("create_project", {
    name: "测试项目",
    prefix: "TEST",
  }) as Project;
  return {
    store,
    path,
    project,
    cleanup: () => {
      store.close();
      rmSync(path, { recursive: true, force: true });
    },
  };
}
const task = (s: Store, p: Project, title: string, extra: object = {}) =>
  s.call("create_issue", { project_id: p.id, title, ...extra }) as Issue;
test("真实 SQLite 重开后保留项目、任务、评论、续接记录", () => {
  const f = fixture();
  try {
    const t = task(f.store, f.project, "持久化", {
      handoff: {
        current: "已运行",
        decisions: "保留原始输出",
        questions: "待验收",
        next: "/tmp/artifacts",
      },
    });
    f.store.call("add_comment", { issue_id: t.id, body: "证据已记录" });
    const second = new Store(f.path);
    assert.equal(second.state().issues[0].handoff.next, "/tmp/artifacts");
    assert.equal(second.state().comments.length, 1);
    second.close();
  } finally {
    f.cleanup();
  }
});
test("拒绝旧 revision，两个连接不会静默覆盖", () => {
  const f = fixture();
  const second = new Store(f.path);
  try {
    const t = task(f.store, f.project, "原任务");
    second.call("update_issue", {
      id: t.key,
      revision: 1,
      patch: { title: "AI 更新" },
    });
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: t.id,
          revision: 1,
          patch: { title: "过期界面" },
        }),
      /版本冲突/,
    );
    assert.equal(f.store.state().issues[0].title, "AI 更新");
    assert.equal(f.store.state().issues[0].revision, 2);
  } finally {
    second.close();
    f.cleanup();
  }
});
test("循环关系与跨项目关系拒绝并原子回滚", () => {
  const f = fixture();
  try {
    const a = task(f.store, f.project, "A"),
      b = task(f.store, f.project, "B", { blocked_by: [a.id] });
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: a.id,
          revision: 1,
          patch: { blocked_by: [b.id] },
        }),
      /成环/,
    );
    assert.deepEqual(
      f.store.state().issues.find((i) => i.id === a.id)!.blocked_by,
      [],
    );
    f.store.call("update_issue", {
      id: a.id,
      revision: 1,
      patch: { parent_id: b.id },
    });
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: b.id,
          revision: 1,
          patch: { parent_id: a.id },
        }),
      /成环/,
    );
    const other = f.store.call("create_project", {
      name: "其他",
      prefix: "OTHER",
    }) as Project;
    assert.throws(
      () => task(f.store, other, "跨项目", { parent_id: a.id }),
      /同一项目/,
    );
    assert.equal(
      f.store.state().projects.find((p) => p.id === other.id)!.next_number,
      1,
    );
  } finally {
    f.cleanup();
  }
});
test("验收、依赖、子任务检查，完成后不可破坏依赖不变量", () => {
  const f = fixture();
  try {
    const parent = task(f.store, f.project, "父任务", {
        checks: [{ id: "c", text: "通过验证", done: false }],
      }),
      child = task(f.store, f.project, "子任务", { parent_id: parent.id }),
      dependency = task(f.store, f.project, "依赖");
    let rev = 1;
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: parent.id,
          revision: rev,
          patch: { status: "done" },
        }),
      /验收/,
    );
    f.store.call("update_issue", {
      id: parent.id,
      revision: rev++,
      patch: {
        checks: [{ id: "c", text: "通过验证", done: true }],
        blocked_by: [dependency.id],
      },
    });
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: parent.id,
          revision: rev,
          patch: { status: "done" },
        }),
      /阻塞/,
    );
    f.store.call("update_issue", {
      id: dependency.id,
      revision: 1,
      patch: { status: "done" },
    });
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: parent.id,
          revision: rev,
          patch: { status: "done" },
        }),
      /子任务/,
    );
    f.store.call("update_issue", {
      id: child.id,
      revision: 1,
      patch: { status: "done" },
    });
    f.store.call("update_issue", {
      id: parent.id,
      revision: rev,
      patch: { status: "done" },
    });
    assert.throws(
      () =>
        f.store.call("update_issue", {
          id: dependency.id,
          revision: 2,
          patch: { status: "todo" },
        }),
      /阻塞/,
    );
    assert.throws(
      () => task(f.store, f.project, "新子任务", { parent_id: parent.id }),
      /子任务/,
    );
  } finally {
    f.cleanup();
  }
});
test("字段与里程碑约束：非法日期、未知字段、重复前缀", () => {
  const f = fixture();
  try {
    assert.throws(() =>
      task(f.store, f.project, "非法日期", { due_date: "2026-02-30" }),
    );
    assert.throws(() =>
      task(f.store, f.project, "未知字段", {
        arbitrary_sql: "DROP TABLE issues",
      }),
    );
    assert.throws(() =>
      f.store.call("create_project", { name: "重复", prefix: "TEST" }),
    );
    const other = f.store.call("create_project", {
      name: "其他",
      prefix: "OTHER",
    }) as Project;
    const m = f.store.call("create_milestone", {
      project_id: other.id,
      name: "第一期",
    }) as Milestone;
    assert.throws(
      () => task(f.store, f.project, "错误里程碑", { milestone_id: m.id }),
      /同一项目/,
    );
  } finally {
    f.cleanup();
  }
});
test("SQLite 在线备份可重开，JSON 可恢复且拒绝非空覆盖", async () => {
  const f = fixture();
  const restorePath = mkdtempSync(join(tmpdir(), "localflow-restore-"));
  try {
    task(f.store, f.project, "备份任务");
    const path = await f.store.backup();
    copyFileSync(path, join(restorePath, "localflow.sqlite"));
    const restored = new Store(restorePath);
    assert.equal(restored.state().issues.length, 1);
    assert.equal(
      (restored.db.prepare("PRAGMA integrity_check").get() as any)
        .integrity_check,
      "ok",
    );
    assert.throws(() => restored.import(f.store.export()), /空数据库/);
    restored.close();
    const emptyPath = join(restorePath, "json");
    const jsonRestore = new Store(emptyPath);
    jsonRestore.import(f.store.export());
    assert.deepEqual(jsonRestore.export(), f.store.export());
    jsonRestore.close();
    await f.store.dailyBackup();
    assert.equal(f.store.backupWarning, null);
  } finally {
    f.cleanup();
    rmSync(restorePath, { recursive: true, force: true });
  }
});
test("无效导入全部回滚，不保留半个工作区", () => {
  const f = fixture();
  const dir = mkdtempSync(join(tmpdir(), "localflow-invalid-"));
  const empty = new Store(dir);
  try {
    const source = f.store.export();
    source.issues = [
      { ...task(f.store, f.project, "任务"), parent_id: "missing" },
    ];
    assert.throws(() => empty.import(source));
    assert.equal(empty.state().projects.length, 0);
    assert.equal(empty.state().issues.length, 0);
  } finally {
    empty.close();
    rmSync(dir, { recursive: true, force: true });
    f.cleanup();
  }
});
test("拒绝父子关系与阻塞链共同形成的完成死锁", () => {
  const f = fixture();
  try {
    const parent = task(f.store, f.project, "父任务");
    assert.throws(
      () =>
        task(f.store, f.project, "无法完成的子任务", {
          parent_id: parent.id,
          blocked_by: [parent.id],
        }),
      /完成条件成环/,
    );
    assert.equal(f.store.state().issues.length, 1);
  } finally {
    f.cleanup();
  }
});
test("复杂关系的倒序 JSON 恢复，非法活动数据不会进入工作区", () => {
  const f = fixture(),
    dir = mkdtempSync(join(tmpdir(), "localflow-graph-"));
  const restored = new Store(dir);
  try {
    const p = task(f.store, f.project, "父任务"),
      a = task(f.store, f.project, "前置"),
      b = task(f.store, f.project, "子任务", {
        parent_id: p.id,
        blocked_by: [a.id],
      });
    const snapshot = f.store.export();
    snapshot.issues.reverse();
    restored.import(snapshot);
    assert.equal(
      restored.state().issues.find((i) => i.id === b.id)!.parent_id,
      p.id,
    );
    assert.deepEqual(
      restored.state().issues.find((i) => i.id === b.id)!.blocked_by,
      [a.id],
    );
    const bad = f.store.export();
    bad.events[0].detail = "invalid JSON";
    assert.throws(() => restored.import(bad), /JSON/);
    assert.throws(
      () =>
        task(f.store, f.project, "重复验收项", {
          checks: [
            { id: "dup", text: "a", done: false },
            { id: "dup", text: "b", done: false },
          ],
        }),
      /重复/,
    );
  } finally {
    restored.close();
    rmSync(dir, { recursive: true, force: true });
    f.cleanup();
  }
});

const deleteRequest = (store: Store, project: Project) => ({
  id: project.id,
  confirm_name: project.name,
  token: store.state().projectDeleteTokens[project.id],
});
test("空项目可删除，删除前自动快照可恢复", () => {
  const f = fixture(),
    dir = mkdtempSync(join(tmpdir(), "localflow-delete-restore-"));
  let restored: Store | undefined;
  try {
    const before = f.store.export();
    const result = f.store.call(
      "delete_project",
      deleteRequest(f.store, f.project),
    ) as { recoveryPath: string };
    assert.equal(f.store.state().projects.length, 0);
    restored = new Store(dir);
    restored.import(JSON.parse(readFileSync(result.recoveryPath, "utf8")));
    assert.deepEqual(restored.export(), before);
  } finally {
    restored?.close();
    rmSync(dir, { recursive: true, force: true });
    f.cleanup();
  }
});
test("删除含父子依赖和归档任务的项目，关联数据全部清理且保留其他项目", () => {
  const f = fixture();
  try {
    const other = f.store.call("create_project", {
      name: "保留项目",
      prefix: "KEEP",
    }) as Project;
    const keep = task(f.store, other, "不可删除");
    const m = f.store.call("create_milestone", {
      project_id: f.project.id,
      name: "临时里程碑",
    }) as Milestone;
    const parent = task(f.store, f.project, "父任务", { milestone_id: m.id });
    const dep = task(f.store, f.project, "依赖任务");
    const child = task(f.store, f.project, "归档子任务", {
      parent_id: parent.id,
      blocked_by: [dep.id],
      archived: true,
    });
    f.store.call("add_comment", { issue_id: child.id, body: "临时记录" });
    f.store.call("delete_project", deleteRequest(f.store, f.project));
    const after = f.store.state();
    assert.deepEqual(
      after.projects.map((p) => p.id),
      [other.id],
    );
    assert.deepEqual(
      after.issues.map((t) => t.id),
      [keep.id],
    );
    assert.equal(after.milestones.length, 0);
    assert.equal(after.comments.length, 0);
    assert.equal(
      f.store.db.prepare("SELECT count(*) count FROM dependencies").get()!
        .count,
      0,
    );
    assert.equal(
      f.store.db.prepare("PRAGMA foreign_key_check").all().length,
      0,
    );
    assert.equal(
      after.events.some((e) => e.issue_id === child.id),
      false,
    );
    assert.equal(
      after.events.some((e) => e.action === "删除项目"),
      true,
    );
  } finally {
    f.cleanup();
  }
});
test("删除项目必须名称匹配且内容未变，确认后的新增任务与评论均阻止删除", () => {
  const f = fixture();
  try {
    const request = deleteRequest(f.store, f.project);
    assert.throws(
      () =>
        f.store.call("delete_project", { ...request, confirm_name: "不匹配" }),
      /名称不匹配/,
    );
    const t = task(f.store, f.project, "确认后新增");
    assert.throws(() => f.store.call("delete_project", request), /内容已变化/);
    const second = deleteRequest(f.store, f.project);
    f.store.call("add_comment", { issue_id: t.id, body: "确认后的评论" });
    assert.throws(() => f.store.call("delete_project", second), /内容已变化/);
    assert.equal(f.store.state().projects.length, 1);
    assert.equal(f.store.state().comments.length, 1);
  } finally {
    f.cleanup();
  }
});
test("恢复快照保存失败则拒绝删除并保留全部数据", () => {
  const f = fixture();
  try {
    const t = task(f.store, f.project, "应保留");
    writeFileSync(join(f.path, "backups"), "阻止创建备份目录");
    const before = f.store.export();
    assert.throws(() =>
      f.store.call("delete_project", deleteRequest(f.store, f.project)),
    );
    assert.deepEqual(f.store.export(), before);
    assert.equal(f.store.state().issues[0].id, t.id);
  } finally {
    f.cleanup();
  }
});

test("排除已关闭状态可保存为视图并由查询复用，旧视图默认不排除", () => {
  const f = fixture();
  try {
    task(f.store, f.project, "进行中", { status: "in_progress" });
    task(f.store, f.project, "已完成", { status: "done" });
    task(f.store, f.project, "已取消", { status: "cancelled" });
    const filters = {
      project_id: f.project.id,
      exclude_statuses: ["done", "cancelled"],
    };
    const view: any = f.store.call("save_entity", {
      kind: "view",
      data: {
        name: "未完成",
        filters,
        sort: "rank",
        group: "none",
        layout: "tree",
      },
    });
    assert.deepEqual(
      view.data.filters.exclude_statuses,
      filters.exclude_statuses,
    );
    const result: any = f.store.call("query_issues", {
      filters: view.data.filters,
    });
    assert.equal(result.total, 1);
    assert.equal(result.items[0].title, "进行中");
    assert.equal(
      (
        f.store.call("query_issues", {
          filters: { project_id: f.project.id },
        }) as any
      ).total,
      3,
    );
  } finally {
    f.cleanup();
  }
});

test("里程碑筛选支持具体归属与未分配，旧视图不限制里程碑", () => {
  const f = fixture();
  try {
    const m = f.store.call("create_milestone", {
      project_id: f.project.id,
      name: "交付",
    }) as Milestone;
    task(f.store, f.project, "已归属", { milestone_id: m.id });
    task(f.store, f.project, "未分配");
    assert.equal(
      f.store.call("query_issues", { filters: { milestone_id: m.id } }).total,
      1,
    );
    assert.equal(
      f.store.call("query_issues", { filters: { milestone_id: "none" } })
        .items[0].title,
      "未分配",
    );
    assert.equal(
      f.store.call("query_issues", { filters: { project_id: f.project.id } })
        .total,
      2,
    );
  } finally {
    f.cleanup();
  }
});
