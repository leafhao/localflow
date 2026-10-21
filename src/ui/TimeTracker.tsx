import { useState } from "react";
import type { Entity, Issue, State } from "../core/model";
export const secondsFor = (entry: Entity) =>
  Math.max(
    0,
    (Date.parse(entry.data.ended_at || new Date().toISOString()) -
      Date.parse(entry.data.started_at)) /
      1000,
  );
export const duration = (seconds: number) =>
  `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
export function TimeTracker({
  state,
  issue,
  refresh,
  compact = false,
}: {
  state: State;
  issue?: Issue;
  refresh: () => Promise<void>;
  compact?: boolean;
}) {
  const [minutes, setMinutes] = useState("30"),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const entries = state.entities.filter((e) => e.kind === "time_entry"),
    running = entries.find((e) => !e.data.ended_at);
  const run = async (fn: () => Promise<any>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = (data: any) =>
    window.localflow.call("save_entity", { kind: "time_entry", data });
  const stop = () =>
    run(() =>
      window.localflow.call("save_entity", {
        kind: "time_entry",
        id: running!.id,
        revision: running!.revision,
        data: { ...running!.data, ended_at: new Date().toISOString() },
      }),
    );
  if (compact)
    return running ? (
      <div className="running-timer">
        <span>
          计时中 ·{" "}
          {state.issues.find((i) => i.id === running.data.issue_id)?.key} ·{" "}
          {duration(secondsFor(running))}
        </span>
        <button disabled={busy} onClick={() => void stop()}>
          停止当前计时
        </button>
        {error && <small role="alert">{error}</small>}
      </div>
    ) : null;
  if (!issue) return null;
  const own = entries.filter((e) => e.data.issue_id === issue.id);
  return (
    <section className="attachment-panel">
      <h3>实际工时</h3>
      <p className="muted">
        已记录{" "}
        {duration(
          own
            .filter((e) => e.data.ended_at)
            .reduce((n, e) => n + secondsFor(e), 0),
        )}
        。计时按起止时间计算，退出应用后仍累计，回来后请停止或修正记录。
      </p>
      <div className="row-actions">
        <button
          disabled={busy || !!running}
          onClick={() =>
            void run(() =>
              save({
                issue_id: issue.id,
                started_at: new Date().toISOString(),
                ended_at: null,
                note,
              }),
            )
          }
        >
          开始计时
        </button>
        {running?.data.issue_id === issue.id && (
          <button disabled={busy} onClick={() => void stop()}>
            停止计时
          </button>
        )}
      </div>
      <div className="field-grid">
        <label>
          手动工时（分钟）
          <input
            aria-label="手动工时（分钟）"
            type="number"
            min="1"
            max="14400"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        <label>
          工时备注
          <input
            aria-label="工时备注"
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      <button
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const n = Number(minutes);
            if (!Number.isFinite(n) || n < 1 || n > 14400)
              throw new Error("请输入 1–14400 分钟");
            const end = new Date();
            await save({
              issue_id: issue.id,
              started_at: new Date(+end - n * 60000).toISOString(),
              ended_at: end.toISOString(),
              note,
            });
            setNote("");
          })
        }
      >
        添加工时记录
      </button>
      {own.map((e) => (
        <div key={e.id} className="attachment-row">
          <span>
            {new Date(e.data.started_at).toLocaleString()} ·{" "}
            {duration(secondsFor(e))}
            {!e.data.ended_at ? " · 计时中" : ""}
            <small>{e.data.note}</small>
          </span>
          <button
            disabled={busy}
            onClick={() =>
              void run(() =>
                window.localflow.call("delete_entity", {
                  id: e.id,
                  revision: e.revision,
                }),
              )
            }
          >
            移除此工时
          </button>
        </div>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
