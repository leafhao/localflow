import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
test(
  "真实 MCP stdio 握手、创建、更新、冲突与重连持久化",
  { timeout: 20000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "localflow-mcp-"));
    const connect = async () => {
      const client = new Client({ name: "localflow-test", version: "1.0" });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [resolve("dist/desktop/mcp.cjs")],
          env: {
            ...(process.env as Record<string, string>),
            LOCALFLOW_DATA_DIR: dir,
          },
          stderr: "pipe",
        }),
      );
      return client;
    };
    let client = await connect();
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name: `localflow_${name}`, arguments: args });
    const parse = (result: any) => JSON.parse(result.content[0].text);
    try {
      const tools = (await client.listTools()).tools;
      assert.ok(tools.length >= 22);
      assert.equal(
        tools.find((t) => t.name === "localflow_delete_project")!.annotations!
          .destructiveHint,
        true,
      );
      const p = parse(
        await call("create_project", { name: "MCP 测试", prefix: "MCP" }),
      );
      for (const name of ["get_work_context", "get_context", "query_contexts"])
        assert.equal(
          tools.find((t) => t.name === `localflow_${name}`)?.annotations
            ?.readOnlyHint,
          true,
        );
      const shared = parse(
        await call("save_entity", {
          kind: "context",
          data: {
            title: "共同依据",
            body: "冻结版",
            status: "confirmed",
            default_include: true,
            sources: ["/tmp/source.md"],
          },
        }),
      );
      const reference = parse(
        await call("save_entity", {
          kind: "context_ref",
          data: {
            project_id: p.id,
            context_id: shared.id,
            version: 1,
            notes: "MCP 固定",
          },
        }),
      );
      await call("save_entity", {
        kind: "context",
        id: shared.id,
        revision: 1,
        data: { ...shared.data, body: "新版" },
      });
      assert.equal(
        parse(await call("get_work_context", { project_id: p.id })).shared[0]
          .body,
        "冻结版",
      );
      assert.equal(
        parse(await call("get_context", { id: shared.id, version: 1 })).data
          .body,
        "冻结版",
      );
      assert.equal(
        parse(await call("get_context", { id: shared.id, project_id: p.id }))
          .project_reference.data.notes,
        "MCP 固定",
      );
      assert.equal(
        parse(await call("query_contexts", { query: "共同依据" })).items[0].id,
        shared.id,
      );
      const folder = parse(
        await call("save_entity", {
          kind: "knowledge_category",
          data: { name: "MCP分类" },
        }),
      );
      const organized = await call("bulk_contexts", {
        changes: [
          {
            id: shared.id,
            revision: 2,
            patch: {
              folder_id: folder.id,
              tags: ["API"],
              type: "script",
              language: "python",
              favorite: true,
            },
          },
        ],
      });
      assert.ok(!organized.isError);
      assert.equal(
        parse(
          await call("query_contexts", {
            folder_id: folder.id,
            tags: ["API"],
            type: "script",
            favorite: true,
          }),
        ).total,
        1,
      );
      assert.equal(
        parse(await call("get_context", { id: shared.id, project_id: p.id }))
          .version,
        1,
      );
      const t = parse(
        await call("create_issue", { project_id: p.id, title: "接口任务" }),
      );
      const updated = parse(
        await call("update_issue", {
          id: t.key,
          revision: 1,
          patch: {
            status: "review",
            handoff: {
              current: "已执行",
              decisions: "等验收",
              questions: "",
              next: "确认结果",
            },
          },
        }),
      );
      assert.equal(updated.revision, 2);
      assert.equal(
        parse(await call("get_issue", { id: t.key })).issue.id,
        t.id,
      );
      assert.equal(
        parse(
          await call("query_issues", {
            filters: { project_id: p.id },
            limit: 1,
          }),
        ).total,
        1,
      );
      const doc = parse(
        await call("save_entity", {
          kind: "document",
          data: { title: "MCP 文档", project_id: p.id, body: "离线内容" },
        }),
      );
      assert.equal(doc.kind, "document");
      assert.equal(
        (
          await call("save_entity", {
            kind: "document",
            id: doc.id,
            revision: 999,
            data: doc.data,
          })
        ).isError,
        true,
      );
      assert.equal(
        (
          await call("update_issue", {
            id: t.id,
            revision: 1,
            patch: { title: "过期" },
          })
        ).isError,
        true,
      );
      const memory = parse(
        await call("save_memory", {
          data: {
            project_id: p.id,
            scope: "issue",
            node_id: t.id,
            title: "MCP 节点约定",
            body: "沿用本地数据",
            status: "confirmed",
          },
        }),
      );
      const entered = parse(
        await call("agent_enter", {
          client: "sdk",
          session_key: "isolated-chat",
          issue_id: t.id,
        }),
      );
      assert.equal(entered.packet.memories[0].id, memory.id);
      const saved = parse(
        await call("agent_checkpoint", {
          binding_id: entered.binding.id,
          revision: entered.binding.revision,
          context_token: entered.packet.context_token,
          handoff: updated.handoff,
          artifacts: ["/tmp/mcp-output.md"],
        }),
      );
      assert.equal(saved.saved, true);
      assert.equal(
        parse(await call("get_checkpoint", { id: saved.checkpoint.id })).data
          .artifacts[0],
        "/tmp/mcp-output.md",
      );
      assert.equal(
        (
          await call("agent_checkpoint", {
            binding_id: entered.binding.id,
            revision: 1,
            context_token: entered.packet.context_token,
            handoff: updated.handoff,
          })
        ).isError,
        true,
      );
      await client.close();
      client = await connect();
      const sessions = parse(
        await call("agent_sessions", {
          client: "sdk",
          session_key: "isolated-chat",
        }),
      );
      assert.equal(
        sessions.items[0].data.last_checkpoint_id,
        saved.checkpoint.id,
      );
      const restored = parse(
        await call("agent_enter", {
          client: "sdk",
          session_key: "isolated-chat",
          revision: saved.binding.revision,
        }),
      );
      assert.equal(restored.packet.latest_checkpoint.id, saved.checkpoint.id);

      assert.equal(parse(await call("state")).issues[0].status, "review");
      const disposable = parse(
        await call("create_project", { name: "MCP 临时项目", prefix: "TEMP" }),
      );
      const token = parse(await call("state")).projectDeleteTokens[
        disposable.id
      ];
      assert.equal(
        (
          await call("delete_project", {
            id: disposable.id,
            confirm_name: disposable.name,
            token,
          })
        ).isError,
        undefined,
      );
      assert.deepEqual(
        parse(await call("state")).projects.map((p: any) => p.id),
        [p.id],
      );
    } finally {
      await client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
