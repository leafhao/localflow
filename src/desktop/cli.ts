import { readFileSync, writeFileSync } from "node:fs";
import { Store } from "../core/store";
import type { Operation } from "../core/model";
async function main() {
  const [operation = "help", ...args] = process.argv.slice(2);
  if (operation === "help") {
    console.log(
      "LocalFlow CLI\nstate | create_project JSON | update_project JSON | delete_project JSON | create_milestone JSON | create_issue JSON | update_issue JSON | add_comment JSON | backup | export FILE | import FILE\nUse @FILE for JSON payload. LOCALFLOW_DATA_DIR selects workspace. Updates require id, revision, patch.",
    );
    return;
  }
  const store = new Store();
  try {
    let result: unknown;
    if (operation === "backup") result = await store.backup();
    else if (operation === "export") {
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
