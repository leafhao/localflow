import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Store } from "../core/store";
import { operations, type Operation } from "../core/model";
async function main() {
  const [operation = "help", ...args] = process.argv.slice(2);
  if (operation === "help") {
    console.log(
      `LocalFlow CLI\n${operations.join(" | ")}\nadd_attachment JSON | backup | bundle FILE | restore FILE WORKSPACE_TOKEN | export FILE | import FILE\nUse JSON or @FILE for operation payload. LOCALFLOW_DATA_DIR selects workspace. Updates require revisions. Restore first creates a SQLite backup. add_attachment accepts {source, owner_type, owner_id}; owner_id may be an issue UUID/key.`,
    );
    return;
  }
  const store = new Store();
  try {
    let result: unknown;
    if (operation === "backup") result = await store.backup();
    else if (operation === "bundle") {
      if (!args[0]) throw new Error("缺少完整备份路径");
      result = { path: store.bundle(args[0]) };
    } else if (operation === "restore") {
      if (!args[0] || !args[1])
        throw new Error("恢复需要文件路径与当前 workspaceRevision");
      await store.backup();
      result = await store.restoreFile(args[0], args[1]);
    } else if (operation === "export") {
      if (!args[0]) throw new Error("缺少导出路径");
      writeFileSync(args[0], JSON.stringify(store.export(), null, 2), {
        mode: 0o600,
        flag: "wx",
      });
      result = { path: args[0] };
    } else if (operation === "import") {
      if (!args[0]) throw new Error("缺少导入路径");
      result = store.import(JSON.parse(readFileSync(args[0], "utf8")));
    } else if (operation === "add_attachment") {
      const input = args[0]
        ? args[0].startsWith("@")
          ? JSON.parse(readFileSync(args[0].slice(1), "utf8"))
          : JSON.parse(args[0])
        : {};
      if (
        !input ||
        typeof input.source !== "string" ||
        !["issue", "document", "context"].includes(input.owner_type) ||
        typeof input.owner_id !== "string"
      )
        throw new Error("附件需要 source、owner_type 和 owner_id");
      const source = resolve(input.source);
      if (!existsSync(source) || !lstatSync(source).isFile())
        throw new Error("附件路径必须是存在的普通文件；不接受目录或符号链接");
      const snapshot = store.state();
      const owner =
        input.owner_type === "issue"
          ? snapshot.issues.find(
              (i) => i.id === input.owner_id || i.key === input.owner_id,
            )
          : snapshot.entities.find(
              (e) => e.kind === input.owner_type && e.id === input.owner_id,
            );
      if (!owner) throw new Error("找不到附件所属记录");
      result = store.addAttachment(
        source,
        input.owner_type,
        owner.id,
      );
    } else {
      const input = args[0]
        ? args[0].startsWith("@")
          ? JSON.parse(readFileSync(args[0].slice(1), "utf8"))
          : JSON.parse(args[0])
        : {};
      result = store.call(operation as Operation, input, "CLI");
    }
    console.log(JSON.stringify(result, null, 2));
  } finally {
    store.close();
  }
}
main().catch((e) => {
  console.error(JSON.stringify({ error: e.message }));
  process.exitCode = 1;
});
