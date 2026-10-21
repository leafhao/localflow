import { readFileSync, writeFileSync } from "node:fs";
import { Store } from "../core/store";
import { operations, type Operation } from "../core/model";
async function main() {
  const [operation = "help", ...args] = process.argv.slice(2);
  if (operation === "help") {
    console.log(
      `LocalFlow CLI\n${operations.join(" | ")}\nbackup | bundle FILE | restore FILE WORKSPACE_TOKEN | export FILE | import FILE\nUse JSON or @FILE for operation payload. LOCALFLOW_DATA_DIR selects workspace. Updates require revisions. Restore first creates a SQLite backup.`,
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
