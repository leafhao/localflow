import hljs from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import json from "highlight.js/lib/languages/json";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";
import { useMemo, useState } from "react";
for (const [name, grammar] of Object.entries({
  python,
  bash,
  javascript,
  typescript,
  json,
  sql,
  yaml,
}))
  hljs.registerLanguage(name, grammar);
export const languages = [
  "plaintext",
  "python",
  "bash",
  "javascript",
  "typescript",
  "json",
  "sql",
  "yaml",
];
export function CodeBlock({
  text,
  language = "plaintext",
}: {
  text: string;
  language?: string;
}) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState("");
  const highlighted = useMemo(
    () =>
      hljs.getLanguage(language) && text.length < 100000
        ? hljs.highlight(text, { language, ignoreIllegals: true }).value
        : null,
    [text, language],
  );
  return (
    <div className="code-block">
      <div className="code-toolbar">
        <span>{language}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await window.localflow.call("copy", { text });
              setCopied(true);
              setError("");
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {copied ? "已复制" : "复制代码"}
        </button>
      </div>
      <pre>
        {highlighted !== null ? (
          <code
            className="hljs"
            dangerouslySetInnerHTML={{ __html: highlighted }}
          />
        ) : (
          <code>{text}</code>
        )}
      </pre>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
