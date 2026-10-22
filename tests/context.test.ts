import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "localflow-context-")),
    s = new Store(dir);
  return {
    s,
    dir,
    done: () => {
      s.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const context = (s: Store, extra: any = {}) =>
  s.call("save_entity", {
    kind: "context",
    data: {
      title: "通用输入边界",
      body: "只使用题干图片",
      sources: ["/tmp/input.md"],
      status: "confirmed",
      default_include: true,
      ...extra,
    },
  });
const project = (s: Store, prefix = "CTX") =>
  s.call("create_project", { name: prefix, prefix });
const ref = (s: Store, p: any, c: any) =>
  s.call("save_entity", {
    kind: "context_ref",
    data: {
      project_id: p.id,
      context_id: c.id,
      version: c.revision,
      notes: "本项目使用冻结输入",
    },
  });
test("新项目默认只读取已确认公共资料，索引可发现草稿且不写业务记录", () => {
  const f = fixture();
  try {
    const c = context(f.s);
    context(f.s, { title: "待验证规则", status: "draft" });
    context(f.s, { title: "旧约定", status: "deprecated" });
    context(f.s, { title: "特殊资料", default_include: false });
    const p = project(f.s);
    const before = f.s.state().workspaceRevision;
    const packet = f.s.call("get_work_context", { project_id: p.id });
    assert.equal(packet.shared.length, 1);
    assert.equal(packet.shared[0].id, c.id);
    assert.equal(packet.shared[0].pinned, false);
    assert.equal(
      f.s.call("query_contexts", { query: "待验证", status: "draft" }).total,
      1,
    );
    assert.equal(f.s.state().workspaceRevision, before);
  } finally {
    f.done();
  }
});
test("固定旧版、更新提示、失效与过期警告、显式更新和版本冲突", () => {
  const f = fixture();
  try {
    const c = context(f.s, { review_date: "2020-01-01" }),
      p = project(f.s),
      r = ref(f.s, p, c);
    const latest = f.s.call("save_entity", {
      kind: "context",
      id: c.id,
      revision: 1,
      data: { ...c.data, body: "新版边界", status: "deprecated" },
    });
    const packet = f.s.call("get_work_context", { project_id: p.id });
    assert.equal(packet.shared[0].body, "只使用题干图片");
    assert.equal(packet.shared[0].version, 1);
    assert.equal(packet.shared[0].current_version, 2);
    assert.ok(packet.warnings.some((w: string) => w.includes("已失效")));
    assert.ok(packet.warnings.some((w: string) => w.includes("复核日期")));
    assert.equal(
      f.s.call("get_context", { id: c.id, version: 1 }).data.body,
      c.data.body,
    );
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "context",
          id: c.id,
          revision: 1,
          data: c.data,
        }),
      /版本冲突/,
    );
    assert.equal(
      f.s.state().entities.filter((e) => e.kind === "context_version").length,
      1,
    );
    f.s.call("save_entity", {
      kind: "context_ref",
      id: r.id,
      revision: r.revision,
      data: { ...r.data, version: latest.revision },
    });
    assert.equal(
      f.s.call("get_work_context", { project_id: p.id }).shared[0].body,
      "新版边界",
    );
    const second = new Store(f.dir);
    assert.equal(
      second.call("get_context", { id: c.id, version: 1 }).data.body,
      "只使用题干图片",
    );
    second.close();
  } finally {
    f.done();
  }
});
test("拒绝不存在/重复引用，保护历史，阻止误删被引用条目且事务回滚", () => {
  const f = fixture();
  try {
    const c = context(f.s),
      p = project(f.s),
      r = ref(f.s, p, c);
    const token = f.s.state().workspaceRevision;
    assert.throws(() => ref(f.s, p, c), /已引用/);
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "context_ref",
          id: r.id,
          revision: r.revision,
          data: { ...r.data, version: 9 },
        }),
      /版本不存在/,
    );
    assert.throws(
      () => f.s.call("delete_entity", { id: c.id, revision: 1 }),
      /仍有项目引用/,
    );
    assert.equal(token, f.s.state().workspaceRevision);
    f.s.call("save_entity", {
      kind: "context",
      id: c.id,
      revision: 1,
      data: { ...c.data, body: "新" },
    });
    const history = f.s
      .state()
      .entities.find((e) => e.kind === "context_version")!;
    assert.throws(
      () => f.s.call("delete_entity", { id: history.id, revision: 1 }),
      /历史版本/,
    );
    assert.throws(
      () =>
        f.s.call("save_entity", {
          kind: "context_version",
          id: history.id,
          revision: 1,
          data: history.data,
        }),
      /历史版本/,
    );
    f.s.call("delete_entity", { id: r.id, revision: 1 });
    f.s.call("delete_entity", { id: c.id, revision: 2 });
    assert.equal(
      f.s.state().entities.filter((e) => e.kind.startsWith("context")).length,
      0,
    );
  } finally {
    f.done();
  }
});
test("项目删除、撤销和完整归档恢复保留公共历史与其他项目引用", () => {
  const f = fixture();
  const restoreDir = mkdtempSync(join(tmpdir(), "localflow-context-restore-"));
  const restore = new Store(restoreDir);
  try {
    const c = context(f.s),
      p = project(f.s),
      q = project(f.s, "OTHER");
    ref(f.s, p, c);
    ref(f.s, q, c);
    f.s.call("save_entity", {
      kind: "context",
      id: c.id,
      revision: 1,
      data: { ...c.data, body: "第二版" },
    });
    f.s.call("delete_project", {
      id: p.id,
      confirm_name: p.name,
      token: f.s.state().projectDeleteTokens[p.id],
    });
    assert.equal(
      f.s.call("get_work_context", { project_id: q.id }).shared[0].body,
      c.data.body,
    );
    assert.equal(
      f.s.state().entities.filter((e) => e.kind === "context_ref").length,
      1,
    );
    f.s.call("undo", { token: f.s.state().workspaceRevision });
    assert.equal(
      f.s.state().entities.filter((e) => e.kind === "context_ref").length,
      2,
    );
    const file = join(f.dir, "full.localflow");
    f.s.bundle(file);
    restore.restoreBundle(file, restore.state().workspaceRevision);
    assert.equal(
      restore.call("get_work_context", { project_id: p.id }).shared[0].body,
      c.data.body,
    );
    assert.equal(restore.call("get_context", { id: c.id }).version, 2);
  } finally {
    restore.close();
    rmSync(restoreDir, { recursive: true, force: true });
    f.done();
  }
});
test("任务启动包含项目补充和 handoff，长正文分页裁剪严格遵守 JSON 预算", () => {
  const f = fixture();
  try {
    const p = project(f.s),
      q = project(f.s, "OTHER");
    for (let i = 0; i < 15; i++)
      context(f.s, {
        title: `资料${i}`,
        body: '"\\\n'.repeat(30000),
        summary: "摘要".repeat(700),
      });
    const c = context(f.s),
      r = ref(f.s, p, c);
    const t = f.s.call("create_issue", {
      project_id: p.id,
      title: "评测",
      description: "任务正文".repeat(20000),
      handoff: {
        current: "已核实",
        decisions: "固定口径",
        questions: "",
        next: "验证",
      },
    });
    const packet = f.s.call("get_work_context", {
      issue_id: t.key,
      max_chars: 4000,
    });
    assert.equal(packet.project.id, p.id);
    assert.equal(packet.task.handoff.current, "已核实");
    assert.equal(packet.shared[0].reference_id, r.id);
    assert.equal(packet.shared[0].notes, r.data.notes);
    assert.ok(packet.truncated);
    assert.ok(JSON.stringify(packet).length <= 4000);
    assert.ok(packet.next_offset > 0);
    const page = f.s.call("get_work_context", {
      issue_id: t.id,
      max_chars: 4000,
      offset: packet.next_offset,
    });
    assert.notEqual(packet.shared[0].id, page.shared[0].id);
    assert.throws(
      () => f.s.call("get_work_context", { issue_id: t.id, project_id: q.id }),
      /不属于/,
    );
    const direct = f.s.call("get_context", { id: c.id, version: 1 });
    assert.equal(direct.data.body, c.data.body);
  } finally {
    f.done();
  }
});

test("极端转义资料在最小预算下仍给出可补读的稳定标识并推进分页", () => {
  const f = fixture();
  try {
    const p = project(f.s),
      escaped = '"\\\n'.repeat(600),
      c = context(f.s, {
        title: '"'.repeat(200),
        summary: escaped,
        body: escaped.repeat(50),
        sources: Array.from({ length: 20 }, () => escaped),
      });
    const r = ref(f.s, p, c);
    f.s.call("save_entity", {
      kind: "context_ref",
      id: r.id,
      revision: r.revision,
      data: { ...r.data, notes: escaped.repeat(5) },
    });
    context(f.s, { title: "下一页资料" });
    const packet = f.s.call("get_work_context", {
      project_id: p.id,
      max_chars: 4000,
      limit: 1,
    });
    assert.ok(JSON.stringify(packet).length <= 4000);
    assert.equal(packet.shared[0].id, c.id);
    assert.equal(packet.shared[0].version, 1);
    assert.equal(packet.next_offset, 1);
    assert.ok(packet.shared[0].truncated);
    const scoped = f.s.call("get_context", { id: c.id, project_id: p.id });
    assert.equal(scoped.project_reference.data.notes, escaped.repeat(5));
    assert.equal(
      f.s.call("get_context", { id: packet.shared[0].id, version: 1 }).data
        .body,
      c.data.body,
    );
  } finally {
    f.done();
  }
});
