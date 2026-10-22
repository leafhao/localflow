import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "localflow-memory-"));
  const s = new Store(dir);
  const p = s.call("create_project", { name: "甲", prefix: "AA" });
  const q = s.call("create_project", { name: "乙", prefix: "BB" });
  const root = s.call("create_issue", { project_id: p.id, title: "根节点" });
  const parent = s.call("create_issue", {
    project_id: p.id,
    title: "父节点",
    parent_id: root.id,
  });
  const m = s.call("create_milestone", { project_id: p.id, name: "阶段" });
  const task = s.call("create_issue", {
    project_id: p.id,
    title: "当前任务",
    parent_id: parent.id,
    milestone_id: m.id,
  });
  const sibling = s.call("create_issue", {
    project_id: p.id,
    title: "兄弟任务",
    parent_id: parent.id,
  });
  return {
    dir,
    s,
    p,
    q,
    root,
    parent,
    m,
    task,
    sibling,
    done: () => {
      s.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const handoff = {
  current: "实现已完成",
  decisions: "沿用现有约定",
  questions: "等待业务确认",
  next: "检查交付文件",
};
function mem(
  f: ReturnType<typeof fixture>,
  scope: string,
  node: string,
  extra: any = {},
) {
  return f.s.call("save_memory", {
    data: {
      project_id: f.p.id,
      scope,
      node_id: node,
      title: node,
      body: "原始事实",
      status: "confirmed",
      ...extra,
    },
  });
}
function enter(f: ReturnType<typeof fixture>, key = "chat-a") {
  return f.s.call("agent_enter", {
    client: "test",
    session_key: key,
    issue_id: f.task.id,
  });
}
function checkpoint(f: ReturnType<typeof fixture>, x: any, extra: any = {}) {
  return f.s.call("agent_checkpoint", {
    binding_id: x.binding.id,
    revision: x.binding.revision,
    context_token: x.packet?.context_token || x.binding.data.context_token,
    handoff,
    artifacts: ["/tmp/result.md"],
    ...extra,
  });
}
test("节点继承沿根到叶、里程碑独立层，排除兄弟/其他项目/草稿/失效及禁止继承条目", () => {
  const f = fixture();
  try {
    const a = mem(f, "project", f.p.id),
      b = mem(f, "milestone", f.m.id),
      c = mem(f, "issue", f.root.id),
      d = mem(f, "issue", f.parent.id),
      e = mem(f, "issue", f.task.id, {
        inherit: false,
        review_date: "2020-01-01",
      });
    mem(f, "issue", f.sibling.id);
    mem(f, "issue", f.parent.id, { inherit: false });
    mem(f, "project", f.p.id, { status: "draft" });
    mem(f, "project", f.p.id, { status: "deprecated" });
    const packet = f.s.call("get_memory_context", { issue_id: f.task.key });
    assert.deepEqual(
      packet.memories.map((x: any) => x.id),
      [a, b, c, d, e].map((x) => x.id),
    );
    assert.deepEqual(
      packet.ancestors.map((x: any) => x.id),
      [f.root.id, f.parent.id],
    );
    assert.equal(packet.excluded_total, 2);
    assert.equal(packet.warnings.length, 1);
    assert.equal(
      f.s.call("get_memory_context", { project_id: f.q.id }).total,
      0,
    );
  } finally {
    f.done();
  }
});
test("节点记忆自动历史、不可换作用域、通用接口不可篡改，备份恢复保留版本", () => {
  const f = fixture();
  try {
    const a = mem(f, "project", f.p.id);
    const b = f.s.call("save_memory", {
      id: a.id,
      revision: 1,
      data: { ...a.data, body: "新版事实" },
    });
    assert.equal(b.revision, 2);
    assert.equal(
      f.s.call("get_memory", { id: a.id, version: 1 }).data.body,
      "原始事实",
    );
    assert.throws(
      () => f.s.call("save_memory", { id: a.id, revision: 1, data: a.data }),
      /版本冲突/,
    );
    assert.throws(
      () =>
        f.s.call("save_memory", {
          id: a.id,
          revision: 2,
          data: { ...b.data, scope: "issue", node_id: f.task.id },
        }),
      /作用域/,
    );
    assert.throws(
      () => f.s.call("save_entity", { kind: "memory", data: a.data }),
      /专用接口/,
    );
    assert.throws(
      () => f.s.call("delete_entity", { id: a.id, revision: 2 }),
      /标记失效/,
    );
    const snap = f.s.export();
    f.s.call("restore_snapshot", {
      snapshot: snap,
      token: f.s.state().workspaceRevision,
    });
    assert.equal(
      f.s.call("get_memory", { id: a.id, version: 1 }).data.body,
      "原始事实",
    );
  } finally {
    f.done();
  }
});
test("会话隔离与原子检查点：保存回执、任务交接、旧版本拒写和重启恢复", () => {
  const f = fixture();
  try {
    const a = enter(f),
      b = enter(f, "chat-b");
    assert.notEqual(a.binding.id, b.binding.id);
    const saved = checkpoint(f, a);
    assert.equal(saved.saved, true);
    assert.equal(saved.receipt.checkpoint_id, saved.checkpoint.id);
    assert.deepEqual(
      f.s.call("get_issue", { id: f.task.id }).issue.handoff,
      handoff,
    );
    assert.equal(
      f.s.call("get_checkpoint", { id: saved.checkpoint.id }).data.artifacts[0],
      "/tmp/result.md",
    );
    const before = f.s.state().workspaceRevision;
    assert.throws(() => checkpoint(f, a), /版本冲突/);
    assert.throws(() => checkpoint(f, b), /上下文已变化/);
    assert.equal(f.s.state().workspaceRevision, before);
    f.s.close();
    const reopened = new Store(f.dir);
    assert.equal(
      reopened.call("agent_sessions", { client: "test", session_key: "chat-a" })
        .items[0].data.last_checkpoint_id,
      saved.checkpoint.id,
    );
    const resumed = reopened.call("agent_enter", {
      client: "test",
      session_key: "chat-a",
      revision: saved.binding.revision,
    });
    assert.equal(resumed.packet.latest_checkpoint.id, saved.checkpoint.id);
    reopened.close();
    // fixture cleanup only removes files after explicit close above
    rmSync(f.dir, { recursive: true, force: true });
  } catch (e) {
    try {
      f.done();
    } catch {}
    throw e;
  }
});
test("切换需保存检查点；同请求保存旧任务再切换；失败全部回滚", () => {
  const f = fixture();
  try {
    const a = enter(f);
    const before = f.s.state().workspaceRevision;
    assert.throws(
      () =>
        f.s.call("agent_enter", {
          client: "test",
          session_key: "chat-a",
          revision: 1,
          project_id: f.q.id,
        }),
      /切换前/,
    );
    assert.equal(f.s.state().workspaceRevision, before);
    assert.throws(
      () =>
        f.s.call("agent_enter", {
          client: "test",
          session_key: "chat-a",
          revision: 1,
          project_id: "missing",
          checkpoint: { handoff },
          context_token: a.packet.context_token,
        }),
      /有效项目/,
    );
    assert.equal(f.s.state().workspaceRevision, before);
    assert.throws(
      () =>
        f.s.call("agent_enter", {
          client: "test",
          session_key: "chat-a",
          revision: 1,
          project_id: f.q.id,
          checkpoint: { handoff, artifacts: [] },
          context_token: a.packet.context_token,
          abandon_reason: "无效组合",
        }),
      /不能同时/,
    );
    assert.equal(f.s.state().workspaceRevision, before);
    const switched = f.s.call("agent_enter", {
      client: "test",
      session_key: "chat-a",
      revision: 1,
      project_id: f.q.id,
      checkpoint: { handoff, artifacts: [] },
      context_token: a.packet.context_token,
    });
    assert.equal(switched.binding.data.project_id, f.q.id);
    assert.equal(switched.packet.latest_checkpoint, null);
    assert.equal(
      f.s.state().entities.filter((e) => e.kind === "agent_checkpoint").length,
      1,
    );
    assert.throws(() => checkpoint(f, a), /版本冲突/);
  } finally {
    f.done();
  }
});
test("公共来源、父任务交接、节点记忆与结构变化使旧指纹失效，重新进入才可保存", () => {
  const f = fixture();
  try {
    const shared = f.s.call("save_entity", {
      kind: "context",
      data: { title: "公共约定", status: "confirmed", default_include: true },
    });
    let a = enter(f);
    for (const change of [
      () =>
        f.s.call("save_entity", {
          kind: "context",
          id: shared.id,
          revision: 1,
          data: { ...shared.data, body: "新约定" },
        }),
      () =>
        f.s.call("update_issue", {
          id: f.parent.id,
          revision: f.parent.revision,
          patch: { handoff },
        }),
      () => mem(f, "project", f.p.id),
    ]) {
      change();
      const n = f.s
        .state()
        .entities.filter((e) => e.kind === "agent_checkpoint").length;
      assert.throws(() => checkpoint(f, a), /上下文已变化/);
      assert.equal(
        f.s.state().entities.filter((e) => e.kind === "agent_checkpoint")
          .length,
        n,
      );
      a = f.s.call("agent_enter", {
        client: "test",
        session_key: "chat-a",
        revision: a.binding.revision,
      });
    }
    assert.equal(checkpoint(f, a).saved, true);
  } finally {
    f.done();
  }
});
test("预算与分页可补读完整来源，指纹不受显示预算影响", () => {
  const f = fixture();
  try {
    for (let i = 0; i < 30; i++)
      mem(f, "project", f.p.id, {
        title: `记忆${i}`,
        body: '"\\\n'.repeat(30000),
        sources: Array(20).fill("源".repeat(1000)),
      });
    const a = f.s.call("get_memory_context", {
        issue_id: f.task.id,
        max_chars: 8000,
      }),
      b = f.s.call("get_memory_context", {
        issue_id: f.task.id,
        max_chars: 100000,
      });
    assert.ok(JSON.stringify(a).length <= 8000);
    assert.equal(a.context_token, b.context_token);
    assert.ok(a.truncated);
    assert.ok(a.memories.length > 0);
    assert.ok(a.next_offset > 0);
    assert.equal(
      f.s.call("get_memory", { id: a.memories[0].id }).data.body.length,
      90000,
    );
    let offset = 0,
      count = 0;
    do {
      const p = f.s.call("get_memory_context", {
        project_id: f.p.id,
        max_chars: 8000,
        offset,
      });
      count += p.memories.length;
      if (p.next_offset === null) break;
      assert.ok(p.next_offset > offset);
      offset = p.next_offset;
    } while (count < 40);
    assert.equal(count, 30);
  } finally {
    f.done();
  }
});
test("删除或跨项目移动后的旧绑定拒绝写回，需明确放弃原因才能切换", () => {
  const f = fixture();
  try {
    const a = enter(f);
    f.s.call("move_issues", {
      project_id: f.q.id,
      issues: [{ id: f.task.id, revision: f.task.revision }],
    });
    assert.throws(() => checkpoint(f, a), /不属于指定项目/);
    assert.equal(
      f.s.call("get_memory_context", { issue_id: f.task.id }).project_id,
      f.q.id,
    );
    const next = f.s.call("agent_enter", {
      client: "test",
      session_key: "chat-a",
      revision: 1,
      project_id: f.q.id,
      abandon_reason: "用户已将任务迁移，旧阶段无新增成果",
    });
    assert.equal(next.binding.data.project_id, f.q.id);
  } finally {
    f.done();
  }
});
test("项目删除清理该项目记忆历史和会话，其他项目保持", () => {
  const f = fixture();
  try {
    const m = mem(f, "project", f.p.id);
    f.s.call("save_memory", {
      id: m.id,
      revision: 1,
      data: { ...m.data, body: "下一版" },
    });
    checkpoint(f, enter(f));
    const state = f.s.state();
    f.s.call("delete_project", {
      id: f.p.id,
      confirm_name: f.p.name,
      token: state.projectDeleteTokens[f.p.id],
    });
    assert.ok(
      !f.s
        .state()
        .entities.some((e) =>
          [
            "memory",
            "memory_version",
            "agent_binding",
            "agent_checkpoint",
          ].includes(e.kind),
        ),
    );
    assert.equal(f.s.state().projects.length, 1);
  } finally {
    f.done();
  }
});

test("两个进程争用同一聊天绑定时拒绝旧版本，不复用失效绑定", () => {
  const f = fixture();
  const second = new Store(f.dir);
  try {
    const first = enter(f);
    const refreshed = second.call("agent_enter", {
      client: "test",
      session_key: "chat-a",
      revision: first.binding.revision,
    });
    assert.throws(() => checkpoint(f, first), /会话版本冲突/);
    assert.equal(checkpoint(f, refreshed).saved, true);
    assert.throws(
      () =>
        f.s.call("agent_enter", {
          client: "test",
          session_key: "never-created",
          revision: 99,
          project_id: f.p.id,
        }),
      /绑定已失效/,
    );
  } finally {
    second.close();
    f.done();
  }
});
