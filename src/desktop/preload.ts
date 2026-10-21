import { contextBridge, ipcRenderer } from "electron";
const allowed = new Set([
  "state",
  "create_project",
  "update_project",
  "create_milestone",
  "create_issue",
  "update_issue",
  "add_comment",
  "backup",
  "export",
  "import",
]);
contextBridge.exposeInMainWorld("localflow", {
  call: (operation: string, input: unknown = {}) => {
    if (!allowed.has(operation)) return Promise.reject(new Error("无效操作"));
    return ipcRenderer.invoke("localflow", operation, input);
  },
});
