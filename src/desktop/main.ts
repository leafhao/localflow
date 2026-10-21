import { app, BrowserWindow, ipcMain, dialog, Menu } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFileSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { Store, defaultDataDir } from "../core/store";
import type { Operation } from "../core/model";

let store: Store;
let win: BrowserWindow | null = null;
app.setName("LocalFlow");
const profile = join(defaultDataDir(), "desktop-profile");
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    win?.show();
    win?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      store = new Store();
      await store.dailyBackup();
      const page = join(__dirname, "../ui/index.html");
      const pageURL = pathToFileURL(page).href;
      ipcMain.handle(
        "localflow",
        async (event, operation: string, input: unknown) => {
          if (
            !win ||
            event.sender !== win.webContents ||
            event.senderFrame?.url !== pageURL
          )
            throw new Error("无效调用来源");
          if (
            [
              "state",
              "create_project",
              "update_project",
              "delete_project",
              "create_milestone",
              "create_issue",
              "update_issue",
              "add_comment",
            ].includes(operation)
          )
            return store.call(operation as Operation, input);
          if (operation === "backup") return store.backup();
          if (operation === "export") {
            const path = await dialog.showSaveDialog(win, {
              defaultPath: "localflow-export.json",
              filters: [{ name: "LocalFlow JSON", extensions: ["json"] }],
            });
            if (path.canceled || !path.filePath) return null;
            writeFileSync(
              path.filePath,
              JSON.stringify(store.export(), null, 2),
              { mode: 0o600 },
            );
            return path.filePath;
          }
          if (operation === "import") {
            if (store.state().projects.length)
              throw new Error("导入只支持空工作区，请使用独立数据目录验证恢复");
            const result = await dialog.showOpenDialog(win, {
              properties: ["openFile"],
              filters: [{ name: "LocalFlow JSON", extensions: ["json"] }],
            });
            if (result.canceled) return null;
            if (statSync(result.filePaths[0]).size > 50 * 1024 * 1024)
              throw new Error("导入文件超过 50MB");
            store.import(JSON.parse(readFileSync(result.filePaths[0], "utf8")));
            return "导入完成";
          }
          throw new Error("不支持的操作");
        },
      );
      const createWindow = () => {
        win = new BrowserWindow({
          width: 1440,
          height: 940,
          minWidth: 1040,
          minHeight: 700,
          title: "LocalFlow",
          backgroundColor: "#101115",
          webPreferences: {
            preload: join(__dirname, "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        });
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        win.webContents.on("will-navigate", (event) => event.preventDefault());
        win.webContents.session.webRequest.onBeforeRequest(
          (details, callback) =>
            callback({
              cancel:
                !details.url.startsWith("file:") &&
                !details.url.startsWith("devtools:"),
            }),
        );
        win.on("closed", () => {
          win = null;
        });
        win.loadFile(page);
      };
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "LocalFlow",
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
          {
            label: "编辑",
            submenu: [
              { role: "undo" },
              { role: "redo" },
              { type: "separator" },
              { role: "cut" },
              { role: "copy" },
              { role: "paste" },
              { role: "selectAll" },
            ],
          },
          {
            label: "窗口",
            submenu: [
              { role: "minimize" },
              { role: "zoom" },
              { role: "front" },
            ],
          },
        ]),
      );
      createWindow();
      app.on("activate", () => {
        if (!win) createWindow();
      });
    })
    .catch((error) => {
      dialog.showErrorBox("LocalFlow 启动失败", String(error));
      app.quit();
    });
  app.on("before-quit", () => store?.close());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
