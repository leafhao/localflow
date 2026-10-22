import { useEffect, useState } from "react";
export function readPreference(key: string, fallback: string) {
  try {
    return localStorage.getItem(`localflow-ui-${key}`) || fallback;
  } catch {
    return fallback;
  }
}
export function writePreference(key: string, value: string) {
  try {
    localStorage.setItem(`localflow-ui-${key}`, value);
  } catch {
    /* 无存储空间时仍可使用当前界面 */
  }
}
const modes = ["system", "light", "dark"] as const;
function resolveTheme(mode: string) {
  return mode === "dark" ||
    (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
    ? "dark"
    : "light";
}
export function applyTheme(mode: string) {
  document.documentElement.dataset.theme = resolveTheme(mode);
  document.documentElement.style.colorScheme = resolveTheme(mode);
}
applyTheme(readPreference("theme", "system"));
export function ThemePicker() {
  const [mode, setMode] = useState(() => readPreference("theme", "system"));
  useEffect(() => {
    applyTheme(mode);
    writePreference("theme", mode);
    void window.localflow.call("appearance", { theme: mode }).catch(() => {
      /* 页面配色仍可切换 */
    });
    const media = matchMedia("(prefers-color-scheme: dark)");
    const change = () => applyTheme(mode);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [mode]);
  return (
    <select
      aria-label="外观主题"
      title="外观主题（自动保存）"
      value={mode}
      onChange={(e) => setMode(e.target.value)}
    >
      {modes.map((m, i) => (
        <option key={m} value={m}>
          {["◐ 跟随系统", "☀ 浅色", "☾ 深色"][i]}
        </option>
      ))}
    </select>
  );
}
