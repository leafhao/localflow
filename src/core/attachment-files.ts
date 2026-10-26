import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { extname } from "node:path";
export const textExtensions = new Set([
  ".txt",
  ".md",
  ".json",
  ".jsonl",
  ".csv",
  ".tsv",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".log",
  ".py",
  ".js",
  ".ts",
  ".tsx",
  ".jsx",
  ".sh",
  ".bash",
  ".zsh",
  ".sql",
  ".css",
  ".html",
  ".xml",
  ".svg",
  ".c",
  ".cpp",
  ".h",
  ".rs",
  ".go",
]);
export function attachmentName(value: string) {
  const name =
    value
      .split(/[\\/]/)
      .at(-1)!
      .replace(/[\x00-\x1f\x7f<>:"|?*]/g, "_")
      .replace(/^[. ]+|[. ]+$/g, "") || "附件";
  const ext = extname(name).slice(0, 20);
  return name.length > 180 ? name.slice(0, 150) + ext : name;
}
export function attachmentMime(name: string) {
  return (
    (
      {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".pdf": "application/pdf",
      } as Record<string, string>
    )[extname(name).toLowerCase()] ||
    (textExtensions.has(extname(name).toLowerCase())
      ? "text/plain"
      : "application/octet-stream")
  );
}
export function verifiedAttachment(path: string, sha256: string) {
  let info;
  try {
    info = statSync(path);
  } catch {
    throw new Error("附件文件丢失或无法读取，请从完整备份恢复");
  }
  if (!info.isFile() || info.size > 50 * 1024 * 1024)
    throw new Error("附件文件无效或超过50MB");
  const data = readFileSync(path);
  if (createHash("sha256").update(data).digest("hex") !== sha256)
    throw new Error("附件内容校验失败，请从完整备份恢复");
  return data;
}
export function previewAttachment(
  path: string,
  meta: { name: string; sha256: string; mime: string },
) {
  const data = verifiedAttachment(path, meta.sha256);
  const mime = attachmentMime(meta.name);
  if (["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mime)) {
    if (data.length > 10 * 1024 * 1024)
      throw new Error("图片超过10MB，请另存为或用系统应用打开");
    return {
      kind: "image",
      name: meta.name,
      url: `data:${mime};base64,${data.toString("base64")}`,
    };
  }
  if (textExtensions.has(extname(meta.name).toLowerCase())) {
    if (data.length > 1024 * 1024)
      throw new Error("文本超过1MB，请另存为后查看");
    const text = data.toString("utf8").replace(/^\uFEFF/, "");
    if (text.includes("\0") || text.includes("\uFFFD"))
      throw new Error("此文件不是可预览的UTF-8文本，请另存为后查看");
    return {
      kind: "text",
      name: meta.name,
      text,
      language:
        (
          {
            ".py": "python",
            ".sh": "bash",
            ".js": "javascript",
            ".ts": "typescript",
            ".json": "json",
            ".yaml": "yaml",
            ".yml": "yaml",
            ".sql": "sql",
          } as Record<string, string>
        )[extname(meta.name).toLowerCase()] || "plaintext",
    };
  }
  return { kind: "external", name: meta.name };
}
export function canOpenAttachment(name: string) {
  return new Set([
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".pdf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".txt",
    ".md",
    ".csv",
    ".rtf",
  ]).has(extname(name).toLowerCase());
}
