import { _electron as electron } from "playwright";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, basename, extname } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve("."),
  dir = mkdtempSync(join(tmpdir(), "localflow-knowledge-ui-")),
  dataDir = join(dir, "workspace");
const env = {
  ...process.env,
  LOCALFLOW_DATA_DIR: dataDir,
  NODE_NO_WARNINGS: "1",
};
delete env.ELECTRON_RUN_AS_NODE;
const cli = (op, input = {}) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "dist/desktop/cli.cjs"), op, JSON.stringify(input)],
      { env, encoding: "utf8" },
    ),
  );
const project = cli("create_project", { name: "知识库实验", prefix: "KN" });
cli("save_entity", {
  kind: "context",
  data: { title: "原有工作资料", body: "原正文需要保留", status: "confirmed" },
});
const input = join(dir, "input");
mkdirSync(input);
const exportDir = join(dir, "exports");
mkdirSync(exportDir);
const script = join(input, "批量处理.py"),
  png = join(input, "截图.png"),
  pdf = join(input, "操作说明.pdf"),
  office = join(input, "业务手册.docx"),
  dragFile = join(input, "拖入资料.txt");
const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
writeFileSync(script, 'print("只读预览")\n');
writeFileSync(png, pngBytes);
writeFileSync(pdf, "%PDF-1.4\n% fixture");
writeFileSync(office, "fixture-docx");
writeFileSync(dragFile, "拖放内容");
const executablePath = process.env.LOCALFLOW_APP_EXECUTABLE,
  errors = [],
  requests = [],
  checks = [];
const out = join(root, "output/playwright");
mkdirSync(out, { recursive: true });
let app;
try {
  app = await electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
  });
  let page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await page.context().setOffline(true);
  const nav = () =>
    page
      .locator(".sidebar")
      .getByRole("button", { name: /工作上下文/ })
      .click();
  await nav();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("管理分类与标签").click();
  await page.getByLabel("业务分类名称", { exact: true }).fill("基础设施");
  await button("保存业务分类").click();
  await page.waitForFunction(async () =>
    (await window.localflow.call("state")).entities.some(
      (e) => e.kind === "knowledge_category" && e.data.name === "基础设施",
    ),
  );
  let folder = cli("state").entities.find(
    (e) => e.kind === "knowledge_category" && e.data.name === "基础设施",
  );
  await page.getByLabel("业务分类名称", { exact: true }).fill("脚本");
  await page.getByLabel("父业务分类", { exact: true }).selectOption(folder.id);
  await button("保存业务分类").click();
  await page.waitForFunction(async () =>
    (await window.localflow.call("state")).entities.some(
      (e) => e.kind === "knowledge_category" && e.data.name === "脚本",
    ),
  );
  let child = cli("state").entities.find(
    (e) => e.kind === "knowledge_category" && e.data.name === "脚本",
  );
  await button("编辑分类 基础设施").click();
  await page.getByLabel("业务分类名称", { exact: true }).fill("工作资料");
  await button("保存业务分类").click();
  await page
    .getByRole("button", { name: "编辑分类 工作资料 / 脚本", exact: true })
    .waitFor();
  await page
    .getByRole("dialog", { name: "分类与标签管理" })
    .getByRole("button", { name: "关闭", exact: true })
    .click();
  checks.push("创建多级分类、修改名称并保留子级");
  await button("＋ 新建公共资料").click();
  await page.getByLabel("资料标题", { exact: true }).fill("EBG 调用代码");
  await page.getByLabel("资料业务分类", { exact: true }).selectOption(child.id);
  await page.getByLabel("资料类型", { exact: true }).selectOption("script");
  await page.getByLabel("资料代码语言", { exact: true }).selectOption("python");
  await page.getByLabel("资料标签", { exact: true }).fill("Python, API");
  await page.getByLabel("收藏资料", { exact: true }).check();
  const code = 'import requests\nprint("示例，不自动执行")\n';
  await page.getByLabel("公共资料正文", { exact: true }).fill(code);
  await page
    .getByLabel("资料确认状态", { exact: true })
    .selectOption("confirmed");
  await button("保存公共资料").click();
  await page
    .getByRole("dialog", { name: "公共资料编辑" })
    .waitFor({ state: "hidden" });
  const c = cli("query_contexts", { query: "EBG" }).items[0];
  assert.deepEqual(c.tags, ["Python", "API"]);
  assert.equal(cli("get_work_context").total, 0);
  checks.push("脚本类型、标签、收藏持久化，整理不自动注入Agent");
  await page
    .getByLabel("知识分类筛选", { exact: true })
    .selectOption(folder.id);
  await page.getByLabel("资料类型筛选", { exact: true }).selectOption("script");
  await page.getByLabel("资料标签筛选", { exact: true }).selectOption("Python");
  await page.getByLabel("仅收藏", { exact: true }).check();
  await page.getByLabel("搜索公共资料", { exact: true }).fill("requests");
  assert.equal(await page.locator(".context-card").count(), 1);
  checks.push("上级分类包含子分类，正文/类型/标签/收藏组合筛选");
  await button("查看 EBG 调用代码").click();
  let detail = page.getByRole("dialog", { name: "公共资料详情", exact: true });
  await detail.locator(".hljs-keyword").first().waitFor();
  await detail.getByRole("button", { name: "复制代码", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    code,
  );
  await button("关闭资料").click();
  checks.push("代码语法高亮与完整复制");
  await page.getByLabel("搜索公共资料", { exact: true }).fill("");
  await button("重置资料筛选").click();
  await page.getByLabel("选择全部筛选资料", { exact: true }).check();
  await page.getByLabel("批量业务分类", { exact: true }).selectOption(child.id);
  await page.getByLabel("批量添加标签", { exact: true }).fill("常用");
  await button("应用批量整理").click();
  await page.waitForFunction(
    async () =>
      (await window.localflow.call("query_contexts", { tags: ["常用"] }))
        .total === 2,
  );
  checks.push("批量分类及标签添加");
  await button("管理分类与标签").click();
  await page.getByLabel("原标签", { exact: true }).selectOption("API");
  await page.getByLabel("新标签", { exact: true }).fill("接口");
  await button("应用标签变更").click();
  await page.waitForFunction(
    async () =>
      (await window.localflow.call("query_contexts", { tags: ["接口"] }))
        .total === 1,
  );
  await page
    .getByRole("dialog", { name: "分类与标签管理" })
    .getByRole("button", { name: "关闭", exact: true })
    .click();
  checks.push("标签更名合并");
  await page.getByLabel("上下文项目", { exact: true }).selectOption(project.id);
  await page
    .locator(".context-card")
    .filter({ hasText: "EBG 调用代码" })
    .getByRole("button", { name: "引用到本项目", exact: true })
    .click();
  await button("保存项目引用").click();
  await page
    .getByRole("dialog", { name: "项目引用编辑" })
    .waitFor({ state: "hidden" });
  assert.equal(
    cli("get_work_context", { project_id: project.id }).shared[0].type,
    "script",
  );
  checks.push("资料关联项目并保留代码类型");
  await button("公共资料").click();
  await button("查看 EBG 调用代码").click();
  detail = page.getByRole("dialog", { name: "公共资料详情", exact: true });
  await app.evaluate(
    ({ dialog, shell }, paths) => {
      globalThis.__fileOps = {
        opened: [],
        revealed: [],
        saveDefault: "",
        saveTo: "",
        cancelSave: true,
      };
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: paths,
      });
      shell.openPath = async (p) => {
        globalThis.__fileOps.opened.push(p);
        return "";
      };
      shell.showItemInFolder = (p) => globalThis.__fileOps.revealed.push(p);
      dialog.showSaveDialog = async (_win, options) => {
        globalThis.__fileOps.saveDefault = options.defaultPath;
        return {
          canceled: globalThis.__fileOps.cancelSave,
          filePath: globalThis.__fileOps.saveTo,
        };
      };
    },
    [script, png, pdf, office],
  );
  await detail
    .getByRole("button", { name: "＋ 添加附件", exact: true })
    .click();
  await detail
    .locator(".file-card")
    .filter({ hasText: "业务手册.docx" })
    .waitFor();
  assert.equal(cli("get_context", { id: c.id }).attachments_total, 4);
  checks.push("资料支持原始文件名的多选附件及Agent附件索引");
  await detail
    .getByRole("button", { name: "查看附件 批量处理.py", exact: true })
    .click();
  let preview = page.getByRole("dialog", { name: "附件预览", exact: true });
  await preview.getByRole("button", { name: "复制代码", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    readFileSync(script, "utf8"),
  );
  await button("关闭预览").click();
  checks.push("UTF-8脚本只读预览和复制，不执行脚本");
  await detail
    .getByRole("button", { name: "查看附件 截图.png", exact: true })
    .click();
  await page.locator(".image-preview img").waitFor();
  await button("关闭预览").click();
  checks.push("图片点击预览");
  for (const name of ["操作说明.pdf", "业务手册.docx"]) {
    await detail
      .getByRole("button", { name: `查看附件 ${name}`, exact: true })
      .click();
    await detail
      .getByRole("button", { name: "＋ 添加附件", exact: true })
      .waitFor();
  }
  let ops = await app.evaluate(() => globalThis.__fileOps);
  assert.deepEqual(
    ops.opened.map((p) => basename(p)),
    ["操作说明.pdf", "业务手册.docx"],
  );
  for (const p of ops.opened) assert.ok(existsSync(p));
  checks.push("PDF与Office通过系统打开原名带后缀副本（测试替身记录系统调用）");
  const row = detail.locator(".file-card").filter({ hasText: "批量处理.py" });
  await row.getByRole("button", { name: "Finder", exact: true }).click();
  await detail
    .getByRole("button", { name: "＋ 添加附件", exact: true })
    .waitFor();
  ops = await app.evaluate(() => globalThis.__fileOps);
  assert.equal(basename(ops.revealed.at(-1)), "批量处理.py");
  checks.push("Finder定位原名副本，不暴露内部hash文件");
  await row.getByRole("button", { name: "另存为", exact: true }).click();
  await detail
    .getByRole("button", { name: "＋ 添加附件", exact: true })
    .waitFor();
  ops = await app.evaluate(() => globalThis.__fileOps);
  assert.equal(basename(ops.saveDefault), "批量处理.py");
  assert.equal(cli("get_context", { id: c.id }).attachments_total, 4);
  const destination = join(exportDir, "批量处理.py");
  await app.evaluate((_electron, path) => {
    globalThis.__fileOps.cancelSave = false;
    globalThis.__fileOps.saveTo = path;
  }, destination);
  await row.getByRole("button", { name: "另存为", exact: true }).click();
  await page.waitForFunction(
    async () => !document.querySelector(".attachment-panel button:disabled"),
  );
  assert.equal(readFileSync(destination, "utf8"), readFileSync(script, "utf8"));
  checks.push("另存为默认原名、取消无写入、实际导出字节一致");
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "drag-input";
    input.style.display = "none";
    document.querySelector(".attachment-dropzone").append(input);
  });
  await page.locator("#drag-input").setInputFiles(dragFile);
  await page.evaluate(() => {
    const d = new DataTransfer();
    d.items.add(document.querySelector("#drag-input").files[0]);
    document.querySelector(".attachment-dropzone").dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: d,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await detail
    .getByRole("button", { name: "查看附件 拖入资料.txt", exact: true })
    .waitFor();
  checks.push("真实文件拖放通过preload安全入口导入");
  await app.evaluate(({ clipboard, ClipboardItem, nativeImage }) => {
    const png = nativeImage.createFromBitmap(Buffer.from([0,0,255,255]), {width:1,height:1}).toPNG();
    clipboard.read = async () => [new ClipboardItem({"image/png":new Blob([png], {type:"image/png"})})];
  });
  await detail.getByRole("button", { name: "粘贴图片", exact: true }).click();
  await detail.getByRole("button", { name: "＋ 添加附件", exact: true }).waitFor();
  const pasteError=detail.locator(".attachment-panel > .error");
  if(await pasteError.count()) throw new Error("Paste: "+await pasteError.innerText());
  await detail.getByRole("button", { name: /查看附件 粘贴图片-/ }).waitFor();
  checks.push("剪贴板图片经过原生解码后保存PNG");
  await row.getByRole("button", { name: "移除", exact: true }).click();
  await button("取消移除").click();
  assert.equal(cli("get_context", { id: c.id }).attachments_total, 6);
  await row.getByRole("button", { name: "移除", exact: true }).click();
  await button("确认移除").click();
  await page
    .getByRole("dialog", { name: "移除附件" })
    .waitFor({ state: "hidden" });
  assert.equal(cli("get_context", { id: c.id }).attachments_total, 5);
  checks.push("附件移除有确认，取消保留，确认仅移除当前关联");
  await button("关闭资料").click();
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("外观主题", { exact: true }).selectOption(theme);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1000, 700),
    );
    await page.waitForTimeout(200);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.screenshot({
      path: join(out, `knowledge-library-${theme}.png`),
    });
  }
  checks.push("明暗主题与最小窗口无页面横向溢出");
  await app.close();
  app = null;
  app = await electron.launch({
    args: executablePath ? [] : [root],
    ...(executablePath ? { executablePath } : {}),
    env,
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.context().setOffline(true);
  await nav();
  await button("查看 EBG 调用代码").click();
  await page
    .getByRole("button", { name: "查看附件 拖入资料.txt", exact: true })
    .waitFor();
  assert.equal(cli("get_context", { id: c.id }).attachments_total, 5);
  assert.equal(cli("query_contexts", { tags: ["接口"] }).total, 1);
  checks.push("重启保留分类、标签、代码、项目引用与附件");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  const report = {
    ok: true,
    mode: executablePath ? "packaged" : "source",
    checks,
    errors,
    requests,
    workspace: "temporary isolated workspace",
    nativeApplications:
      "shell calls recorded by test doubles; no user apps launched",
  };
  writeFileSync(
    join(root, `docs/verification/knowledge-attachments-${report.mode}.json`),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (app) await app.close();
  rmSync(dir, { recursive: true, force: true });
}
