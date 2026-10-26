import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, basename, extname } from "node:path";
import { Store } from "../src/core/store";
import {
  attachmentName,
  canOpenAttachment,
} from "../src/core/attachment-files";
const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), "localflow-knowledge-")),
    s = new Store(dir);
  return {
    dir,
    s,
    done() {
      s.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};
const save = (
  s: Store,
  kind: string,
  data: any,
  id?: string,
  revision?: number,
) => s.call("save_entity", { kind, data, ...(id ? { id, revision } : {}) });
test("knowledge defaults, nested categories, invalid folders, duplicate names and cycles", () => {
  const f = fixture();
  try {
    const root = save(f.s, "knowledge_category", { name: "基础设施" }),
      child = save(f.s, "knowledge_category", {
        name: "服务器",
        parent_id: root.id,
      });
    const c = save(f.s, "context", { title: "旧式文档", body: "原始正文" });
    assert.equal(c.data.type, "document");
    assert.deepEqual(c.data.tags, []);
    assert.throws(
      () => save(f.s, "knowledge_category", { name: "基础设施" }),
      /重复/,
    );
    assert.throws(
      () =>
        save(
          f.s,
          "knowledge_category",
          { name: "根", parent_id: child.id },
          root.id,
          root.revision,
        ),
      /循环/,
    );
    assert.throws(
      () => save(f.s, "context", { title: "无效", folder_id: "missing" }),
      /不存在/,
    );
    save(f.s, "context", { title: "服务器清单", folder_id: child.id });
    assert.equal(f.s.call("query_contexts", { folder_id: root.id }).total, 1);
    assert.throws(
      () => f.s.call("delete_entity", { id: root.id, revision: root.revision }),
      /子分类/,
    );
    assert.throws(
      () =>
        f.s.call("delete_entity", { id: child.id, revision: child.revision }),
      /资料/,
    );
  } finally {
    f.done();
  }
});
test("knowledge type, tags, favorites and project filters do not automatically inherit", () => {
  const f = fixture();
  try {
    const p = f.s.call("create_project", { name: "测试", prefix: "KN" });
    const c = save(f.s, "context", {
      title: "批量脚本",
      body: "print(1)",
      type: "script",
      language: "python",
      tags: [" API ", "Python", "API"],
      favorite: true,
      status: "confirmed",
    });
    assert.deepEqual(c.data.tags, ["API", "Python"]);
    assert.equal(
      f.s.call("query_contexts", {
        type: "script",
        tags: ["API", "Python"],
        favorite: true,
        query: "python",
      }).total,
      1,
    );
    assert.equal(f.s.call("query_contexts", { type: "document" }).total, 0);
    assert.equal(f.s.call("get_work_context", { project_id: p.id }).total, 0);
    save(f.s, "context_ref", {
      project_id: p.id,
      context_id: c.id,
      version: c.revision,
    });
    assert.equal(f.s.call("query_contexts", { project_id: p.id }).total, 1);
    assert.equal(
      f.s.call("get_work_context", { project_id: p.id }).shared[0].language,
      "python",
    );
  } finally {
    f.done();
  }
});
test("knowledge bulk changes are revision checked, atomic, and retain pinned history", () => {
  const f = fixture();
  try {
    const a = save(f.s, "context", { title: "甲", body: "old", tags: ["旧"] }),
      b = save(f.s, "context", { title: "乙" });
    const p = f.s.call("create_project", { name: "实验", prefix: "EXP" });
    save(f.s, "context_ref", {
      project_id: p.id,
      context_id: a.id,
      version: 1,
    });
    const before = f.s.state().workspaceRevision;
    assert.throws(
      () =>
        f.s.call("bulk_contexts", {
          changes: [
            { id: a.id, revision: 1, patch: { tags: ["新"] } },
            { id: b.id, revision: 5, patch: { tags: ["新"] } },
          ],
        }),
      /冲突/,
    );
    assert.equal(f.s.state().workspaceRevision, before);
    assert.deepEqual(f.s.call("get_context", { id: a.id }).data.tags, ["旧"]);
    f.s.call("bulk_contexts", {
      changes: [
        { id: a.id, revision: 1, patch: { tags: ["新"], favorite: true } },
        { id: b.id, revision: 1, patch: { tags: ["新"] } },
      ],
    });
    assert.equal(f.s.call("get_context", { id: a.id }).data.body, "old");
    assert.deepEqual(
      f.s.call("get_context", { id: a.id, project_id: p.id }).data.tags,
      ["旧"],
    );
    assert.equal(
      f.s.call("get_work_context", { project_id: p.id }).shared[0].version,
      1,
    );
  } finally {
    f.done();
  }
});
test("attachments retain original names for views/export, deduplicate bytes, and protect canonical content", () => {
  const f = fixture();
  try {
    const c = save(f.s, "context", { title: "脚本资料" }),
      src = join(f.dir, "测试脚本.py");
    writeFileSync(src, 'print("hello")\n');
    const a = f.s.addAttachment(src, "context", c.id);
    const src2 = join(f.dir, "同内容.txt");
    writeFileSync(src2, 'print("hello")\n');
    const b = f.s.addAttachment(src2, "context", c.id);
    assert.equal(a.data.sha256, b.data.sha256);
    assert.equal(extname(f.s.attachmentPath(a.id)), "");
    const view = f.s.attachmentDisplayPath(a.id);
    assert.equal(basename(view), "测试脚本.py");
    assert.equal(readFileSync(view, "utf8"), 'print("hello")\n');
    assert.equal(f.s.attachmentPreview(a.id).kind, "text");
    assert.equal(f.s.attachmentPreview(a.id).language, "python");
    assert.equal(f.s.attachmentPreview(a.id).text, 'print("hello")\n');
    assert.equal(canOpenAttachment("危险.command"), false);
    assert.equal(canOpenAttachment("safe.pdf"), true);
    const outside = join(tmpdir(), `localflow-export-${c.id}.py`);
    try {
      f.s.exportAttachment(a.id, outside);
      assert.equal(readFileSync(outside, "utf8"), 'print("hello")\n');
    } finally {
      rmSync(outside, { force: true });
    }
    assert.throws(
      () => f.s.exportAttachment(a.id, f.s.attachmentPath(a.id)),
      /工作区之外/,
    );
    f.s.call("delete_entity", { id: a.id, revision: a.revision });
    assert.ok(existsSync(f.s.attachmentPath(b.id)));
    f.s.call("undo", { token: f.s.state().workspaceRevision });
    assert.equal(f.s.attachmentInfo(a.id).data.name, "测试脚本.py");
    assert.equal(attachmentName("../../危险\\报告.pdf"), "报告.pdf");
    assert.ok(!attachmentName("..").includes(".."));
    assert.ok(!attachmentName("x\0y.pdf").includes("\0"));
    writeFileSync(f.s.attachmentPath(a.id), "tampered");
    assert.throws(() => f.s.attachmentDisplayPath(a.id), /校验/);
  } finally {
    f.done();
  }
});
test("knowledge attachment backup restore, old fields, missing owner and context deletion undo", async () => {
  const f = fixture(),
    other = fixture();
  try {
    const folder = save(f.s, "knowledge_category", { name: "工作" }),
      c = save(f.s, "context", {
        title: "手册",
        folder_id: folder.id,
        tags: ["基础"],
        type: "guide",
      });
    const a = f.s.addAttachmentBytes(
      Buffer.from("hello"),
      "示例.txt",
      "context",
      c.id,
    );
    assert.throws(
      () =>
        f.s.addAttachmentBytes(Buffer.from("x"), "x.txt", "context", "missing"),
      /不存在/,
    );
    const file = join(f.dir, "archive.localflow");
    f.s.bundle(file);
    other.s.restoreBundle(file, other.s.state().workspaceRevision);
    assert.equal(other.s.attachmentPreview(a.id).text, "hello");
    assert.equal(other.s.call("query_contexts", { tags: ["基础"] }).total, 1);
    f.s.call("delete_entity", { id: c.id, revision: c.revision });
    assert.ok(!f.s.state().entities.find((e) => e.id === a.id));
    f.s.call("undo", { token: f.s.state().workspaceRevision });
    assert.equal(f.s.attachmentPreview(a.id).text, "hello");
    const old = save(f.s, "context", { title: "历史" });
    save(
      f.s,
      "context",
      { ...old.data, title: "新标题" },
      old.id,
      old.revision,
    );
    assert.equal(
      f.s.call("get_context", { id: old.id, version: 1 }).data.type,
      "document",
    );
  } finally {
    f.done();
    other.done();
  }
});
test("text preview rejects binary and oversized UTF-8 text, preserves source extensions", () => {
  const f = fixture();
  try {
    const c = save(f.s, "context", { title: "附件" });
    const binary = f.s.addAttachmentBytes(
      Buffer.from([0, 255, 3]),
      "not-text.py",
      "context",
      c.id,
    );
    assert.throws(() => f.s.attachmentPreview(binary.id), /UTF-8/);
    const large = f.s.addAttachmentBytes(
      Buffer.alloc(1024 * 1024 + 1, 97),
      "large.txt",
      "context",
      c.id,
    );
    assert.throws(() => f.s.attachmentPreview(large.id), /1MB/);
    const doc = f.s.addAttachmentBytes(
      Buffer.from("doc"),
      "工作手册.docx",
      "context",
      c.id,
    );
    assert.equal(extname(f.s.attachmentDisplayPath(doc.id)), ".docx");
    assert.equal(f.s.attachmentPreview(doc.id).kind, "external");
  } finally {
    f.done();
  }
});
