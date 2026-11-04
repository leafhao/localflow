import { contextBridge, ipcRenderer, webUtils } from "electron";
import { operations } from "../core/model";
const allowed = new Set<string>([
  ...operations,
  "remote_backup_state",
  "remote_backup_save",
  "remote_backup_run",
  "remote_backup_test",
  "remote_backup_unlock",
  "appearance",
  "backup",
  "export",
  "import",
  "copy",
  "open_link",
  "attach",
  "attachment_image",
  "attachment_preview",
  "open_attachment",
  "save_attachment",
  "paste_attachment",
  "reveal_attachment",
  "export_bundle",
  "restore_bundle",
  "list_backups",
  "reveal_backup",
  "desktop_preferences",
  "test_notification",
  "notification_settings",
  "reveal_app",
  "pending_navigation",
]);
contextBridge.exposeInMainWorld("localflow", {
  importFiles: (
    files: File[],
    owner: { owner_type: string; owner_id: string },
  ) => {
    const paths = files.map((f) => webUtils.getPathForFile(f));
    if (!paths.length || paths.some((p) => !p))
      return Promise.reject(
        new Error("请拖入本机真实文件；图片可用粘贴按钮添加"),
      );
    return ipcRenderer.invoke("attachment_files", { ...owner, paths });
  },
  onNavigate: (callback: (id: string) => void) => {
    const handler = (_event: unknown, id: string) => callback(id);
    ipcRenderer.on("localflow-navigate", handler);
    return () => ipcRenderer.removeListener("localflow-navigate", handler);
  },
  call: (operation: string, input: unknown = {}) => {
    if (!allowed.has(operation)) return Promise.reject(new Error("无效操作"));
    return ipcRenderer
      .invoke("localflow", operation, input)
      .catch((error: Error) => {
        throw new Error(
          error.message.replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/,
            "",
          ),
        );
      });
  },
});
