import {
  app,
  BrowserWindow,
  nativeTheme,
  nativeImage,
  ipcMain,
  dialog,
  Menu,
  Notification,
  shell,
  clipboard,
  safeStorage,
} from "electron";
import { join, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  writeFileSync,
  readFileSync,
  statSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { canOpenAttachment, attachmentName } from "../core/attachment-files";
import { RemoteBackup } from "./remote-backup";
import { SessionSecrets } from "./session-secrets";
import { Store, defaultDataDir } from "../core/store";
import { operations, type Operation } from "../core/model";

let store: Store;
let win: BrowserWindow | null = null;
const activeNotifications = new Map<string, Notification>();
function retainNotification(n: Notification) {
  activeNotifications.set(n.id, n);
  n.once("close", () => activeNotifications.delete(n.id));
  n.once("failed", () => activeNotifications.delete(n.id));
  // 保留近期通知对象，避免 GC 撤下通知；更早的记录仍保存在应用内收件箱。
  if (activeNotifications.size > 200)
    activeNotifications.delete(activeNotifications.keys().next().value!);
  return n;
}
let pendingIssue: string | null = null;
let showIssue: (() => void) | undefined;
const issueFromURL = (url: string) => {
  const match = /^localflow:\/\/issue\/([a-zA-Z0-9-]+)$/.exec(url);
  return match?.[1] || null;
};
app.on("open-url", (event, url) => {
  event.preventDefault();
  pendingIssue = issueFromURL(url);
  if (pendingIssue) showIssue?.();
});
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
      try {
        const mode = JSON.parse(
          readFileSync(join(profile, "appearance.json"), "utf8"),
        ).theme;
        if (["system", "light", "dark"].includes(mode))
          nativeTheme.themeSource = mode;
      } catch {
        /* 首次启动跟随系统 */
      }
      store = new Store();
      await store.dailyBackup();
      let remoteBackup: RemoteBackup | null = null;
      try {
        remoteBackup = new RemoteBackup(
          store.dataDir,
          (path) => store.bundle(path),
          new SessionSecrets({
            encrypt: async (text) => {
              if (!(await safeStorage.isAsyncEncryptionAvailable()))
                throw new Error("钥匙串不可用");
              return safeStorage.encryptStringAsync(text);
            },
            decrypt: async (value) =>
              (await safeStorage.decryptStringAsync(value)).result,
          }),
        );
      } catch {
        /* 配置损坏不阻断离线项目管理，在备份页给出错误 */
      }
      const page = join(__dirname, "../ui/index.html");
      const pageURL = pathToFileURL(page).href;
      const importAttachments = (paths: string[], owner: any) => {
        const added: any[] = [],
          errors: string[] = [];
        if (!["issue", "document", "context"].includes(owner.owner_type))
          throw new Error("无效附件归属");
        if (paths.length > 30) throw new Error("一次最多添加30个附件");
        for (const path of paths) {
          try {
            added.push(
              store.addAttachment(path, owner.owner_type, owner.owner_id),
            );
          } catch (e) {
            errors.push(`${basename(path)}：${(e as Error).message}`);
          }
        }
        return { added, errors };
      };
      ipcMain.handle("attachment_files", (event, input) => {
        if (
          !win ||
          event.sender !== win.webContents ||
          event.senderFrame?.url !== pageURL
        )
          throw new Error("无效调用来源");
        if (
          !Array.isArray(input?.paths) ||
          !input.paths.every(
            (p: unknown) => typeof p === "string" && p.length > 0,
          )
        )
          throw new Error("请拖入本机真实文件");
        return importAttachments(input.paths, input);
      });
      ipcMain.handle(
        "localflow",
        async (event, operation: string, input: unknown) => {
          if (
            !win ||
            event.sender !== win.webContents ||
            event.senderFrame?.url !== pageURL
          )
            throw new Error("无效调用来源");
          if ((operations as readonly string[]).includes(operation))
            return store.call(operation as Operation, input);
          const data = (input || {}) as any;
          if (operation.startsWith("remote_backup_")) {
            if (!remoteBackup)
              throw new Error(
                "远程备份配置无法读取，请保留 remote-backup.json 并联系修复；本地工作不受影响",
              );
            if (operation === "remote_backup_state")
              return remoteBackup.state();
            if (operation === "remote_backup_save")
              return remoteBackup.save(input);
            if (operation === "remote_backup_unlock")
              return remoteBackup.unlock();
            if (operation === "remote_backup_run")
              return remoteBackup.run("backup");
            if (operation === "remote_backup_test")
              return remoteBackup.run("test");
          }
          if (operation === "appearance") {
            if (!["system", "light", "dark"].includes(data.theme))
              throw new Error("无效主题");
            nativeTheme.themeSource = data.theme;
            win.setBackgroundColor(
              nativeTheme.shouldUseDarkColors ? "#101115" : "#fafafb",
            );
            writeFileSync(
              join(profile, "appearance.json"),
              JSON.stringify({ theme: data.theme }),
            );
            return true;
          }
          if (operation === "pending_navigation") {
            const value = pendingIssue;
            pendingIssue = null;
            return value;
          }
          if (operation === "copy") {
            await clipboard.writeText(String(data.text || ""));
            return true;
          }
          if (operation === "open_link") {
            const url = String(data.url || "");
            if (
              !/^https?:\/\//.test(url) &&
              !/^codex:\/\/threads\/[a-zA-Z0-9-]+$/.test(url)
            )
              throw new Error("不支持的链接类型");
            await shell.openExternal(url);
            return true;
          }
          if (operation === "attach") {
            const chosen = await dialog.showOpenDialog(win, {
              properties: ["openFile", "multiSelections"],
            });
            if (chosen.canceled) return { added: [], errors: [] };
            return importAttachments(chosen.filePaths, data);
          }
          if (operation === "reveal_attachment") {
            shell.showItemInFolder(
              store.attachmentDisplayPath(String(data.id)),
            );
            return true;
          }
          if (operation === "paste_attachment") {
            const items = await clipboard.read();
            const item = items.find((i) =>
              i.types.some((t) =>
                ["image/png", "image/jpeg", "image/webp"].includes(t),
              ),
            );
            if (!item) throw new Error("剪贴板中没有图片");
            const type = item.types.find((t) =>
              ["image/png", "image/jpeg", "image/webp"].includes(t),
            )!;
            const blob = await item.getType(
              type as "image/png" | "image/jpeg" | "image/webp",
            );
            if (blob.size > 50 * 1024 * 1024) throw new Error("图片超过50MB");
            const image = nativeImage.createFromBuffer(
              Buffer.from(await blob.arrayBuffer()),
            );
            if (image.isEmpty()) throw new Error("剪贴板中没有可用图片");
            if (!["issue", "document", "context"].includes(data.owner_type))
              throw new Error("无效附件归属");
            return store.addAttachmentBytes(
              image.toPNG(),
              `粘贴图片-${Date.now()}.png`,
              data.owner_type,
              data.owner_id,
            );
          }
          if (operation === "attachment_preview") {
            const meta = store.attachmentInfo(String(data.id));
            return {
              ...store.attachmentPreview(meta.id),
              can_open: canOpenAttachment(meta.data.name),
            };
          }
          if (operation === "open_attachment") {
            const meta = store.attachmentInfo(String(data.id));
            if (!canOpenAttachment(meta.data.name))
              throw new Error("此类型请预览或另存为后使用");
            const error = await shell.openPath(
              store.attachmentDisplayPath(meta.id),
            );
            if (error) throw new Error("无法打开此附件：" + error);
            return true;
          }
          if (operation === "save_attachment") {
            const meta = store.attachmentInfo(String(data.id));
            const chosen = await dialog.showSaveDialog(win, {
              title: "附件另存为",
              defaultPath: join(
                app.getPath("downloads"),
                attachmentName(meta.data.name),
              ),
            });
            if (chosen.canceled || !chosen.filePath) return null;
            store.exportAttachment(meta.id, chosen.filePath);
            return { saved: true };
          }
          if (operation === "attachment_image") {
            const e = store
              .state()
              .entities.find(
                (e) => e.id === data.id && e.kind === "attachment",
              );
            if (
              !e ||
              !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(
                e.data.mime,
              )
            )
              throw new Error("不支持预览此文件");
            if (e.data.size > 10 * 1024 * 1024)
              throw new Error("预览图片不能超过 10MB");
            return `data:${e.data.mime};base64,${readFileSync(store.attachmentPath(e.id)).toString("base64")}`;
          }
          if (operation === "export_bundle") {
            const chosen = await dialog.showSaveDialog(win, {
              defaultPath: `LocalFlow-${new Date().toISOString().slice(0, 10)}.localflow`,
              filters: [
                { name: "LocalFlow 完整备份", extensions: ["localflow"] },
              ],
            });
            if (chosen.canceled || !chosen.filePath) return null;
            const { existsSync } = await import("node:fs");
            if (existsSync(chosen.filePath))
              throw new Error("请选择一个新文件名，避免覆盖已有备份");
            return store.bundle(chosen.filePath);
          }
          if (operation === "restore_bundle") {
            const chosen = await dialog.showOpenDialog(win, {
              properties: ["openFile"],
              filters: [
                {
                  name: "LocalFlow 完整备份",
                  extensions: ["localflow", "sqlite", "json"],
                },
              ],
            });
            if (chosen.canceled) return null;
            const confirmation = await dialog.showMessageBox(win, {
              type: "warning",
              message: "恢复整个工作区？",
              detail:
                "当前工作区会被所选备份替换。恢复前会保存当前数据库，恢复后可以撤销。",
              buttons: ["取消", "恢复工作区"],
              defaultId: 0,
              cancelId: 0,
            });
            if (confirmation.response !== 1) return null;
            await store.backup();
            return store.restoreFile(chosen.filePaths[0], String(data.token));
          }
          if (operation === "list_backups") {
            const folder = join(store.dataDir, "backups");
            return readdirSync(folder)
              .filter((f) => !f.startsWith("daily-"))
              .sort()
              .reverse()
              .map((name) => ({
                name,
                size: statSync(join(folder, name)).size,
              }));
          }
          if (operation === "reveal_backup") {
            if (basename(String(data.name)) !== data.name)
              throw new Error("无效文件名");
            shell.showItemInFolder(join(store.dataDir, "backups", data.name));
            return true;
          }
          if (operation === "desktop_preferences") {
            app.setLoginItemSettings({ openAtLogin: !!data.login });
            return app.getLoginItemSettings();
          }
          if (operation === "reveal_app") {
            shell.showItemInFolder(app.getAppPath());
            return true;
          }
          if (operation === "notification_settings") {
            await shell.openExternal(
              "x-apple.systempreferences:com.apple.Notifications-Settings.extension",
            );
            return true;
          }
          if (operation === "test_notification") {
            if (!Notification.isSupported())
              return {
                message: "此环境不支持系统通知，提醒仍保留在通知收件箱",
              };
            return new Promise((resolve) => {
              let finished = false;
              const done = (message: string, status: string, id?: string) => {
                if (!finished) {
                  finished = true;
                  resolve({ message, status, id });
                }
              };
              const n = retainNotification(
                new Notification({
                  id: `localflow-test:${randomUUID()}`,
                  title: "LocalFlow 提醒测试",
                  body: "本地系统通知测试",
                }),
              );
              n.on("show", () =>
                done(
                  "系统通知已送达；若没有横幅，请检查通知样式或专注模式。",
                  "delivered",
                  n.id,
                ),
              );
              n.on("failed", (_event, error) =>
                done(
                  `系统通知未显示：${error}。请在系统设置中允许 LocalFlow 通知，并使用完整打包版本。通知收件箱仍可使用。`,
                  "failed",
                  n.id,
                ),
              );
              n.show();
              setTimeout(
                () =>
                  done(
                    "通知已提交，未收到送达回执；请检查 macOS 通知设置。通知收件箱始终可用。",
                    "unknown",
                    n.id,
                  ),
                3000,
              );
            });
          }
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
          backgroundColor: nativeTheme.shouldUseDarkColors
            ? "#101115"
            : "#fafafb",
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
        win.webContents.on("did-finish-load", () => {
          if (pendingIssue)
            win?.webContents.send("localflow-navigate", pendingIssue);
        });
        win.loadFile(page);
      };
      showIssue = () => {
        if (!win) createWindow();
        else if (pendingIssue)
          win.webContents.send("localflow-navigate", pendingIssue);
        win?.show();
        win?.focus();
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
      const checkDue = () => {
        try {
          const notices = store.call("tick", {}, "提醒服务");
          if (
            store.state().settings.notifications &&
            Notification.isSupported()
          )
            for (const item of notices) {
              const n = retainNotification(
                new Notification({
                  id: `localflow-due:${item.id}`,
                  title: item.data.title,
                  body: item.data.body,
                }),
              );
              n.on("failed", () => {});
              n.on("click", () => {
                pendingIssue = item.data.issue_id;
                showIssue?.();
              });
              n.show();
            }
        } catch (error) {
          console.error("LocalFlow reminder:", error);
        }
      };
      if (app.isPackaged) app.setAsDefaultProtocolClient("localflow");
      createWindow();
      checkDue();
      const checkRemoteBackup = async () => {
        try {
          const result = await remoteBackup?.tick();
          if (
            result &&
            !result.ok &&
            store.state().settings.notifications &&
            Notification.isSupported()
          ) {
            const n = retainNotification(
              new Notification({
                title: "LocalFlow 远程备份失败",
                body: "本地数据仍保留。请到备份与恢复查看详情并重试。",
              }),
            );
            n.on("failed", () => {});
            n.on("click", () => {
              win?.show();
              win?.focus();
            });
            n.show();
          }
        } catch {
          /* 备份页保留最近结果；磁盘写入失败不影响业务进程 */
        }
      };
      void checkRemoteBackup();
      const remoteBackups = setInterval(() => void checkRemoteBackup(), 60000);
      app.on("before-quit", () => clearInterval(remoteBackups));
      const reminders = setInterval(checkDue, 60000);
      app.on("before-quit", () => clearInterval(reminders));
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
