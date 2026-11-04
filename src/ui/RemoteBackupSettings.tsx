import { useEffect, useState } from "react";
import type { BackupConfig } from "../desktop/remote-backup";
type BackupStatus = {
  config: BackupConfig;
  hasPassword: boolean;
  hasS3Credentials: boolean;
  busy: boolean;
  authorizationRequired: boolean;
  nextDue: string | null;
  records: {
    at: string;
    kind: string;
    ok: boolean;
    name: string;
    message: string;
    destination?: string;
  }[];
};
export function RemoteBackupSettings() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [form, setForm] = useState<BackupConfig | null>(null);
  const [password, setPassword] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [clearS3Credentials, setClearS3Credentials] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = async () => {
    const s = (await window.localflow.call(
      "remote_backup_state",
    )) as BackupStatus;
    setStatus(s);
    window.dispatchEvent(new Event("localflow-backup-updated"));
    return s;
  };
  useEffect(() => {
    let disposed = false;
    const refresh = async (initial = false) => {
      try {
        const s = (await window.localflow.call(
          "remote_backup_state",
        )) as BackupStatus;
        if (!disposed) {
          setStatus(s);
          if (initial) setForm(s.config);
        }
      } catch (e) {
        if (!disposed) setError((e as Error).message);
      }
    };
    void refresh(true);
    const timer = setInterval(() => void refresh(), 3000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, []);
  const update = (patch: Partial<BackupConfig>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setDirty(true);
    setNotice("");
  };
  const act = async (
    operation:
      | "remote_backup_save"
      | "remote_backup_test"
      | "remote_backup_run"
      | "remote_backup_unlock",
  ) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (operation === "remote_backup_save") {
        await window.localflow.call(operation, {
          config: form,
          ...(password ? { password } : {}),
          clearPassword,
          ...(accessKeyId ? { accessKeyId } : {}),
          ...(secretAccessKey ? { secretAccessKey } : {}),
          clearS3Credentials,
        });
        setPassword("");
        setAccessKeyId("");
        setSecretAccessKey("");
        setClearS3Credentials(false);
        setShowKeys(false);
        setClearPassword(false);
        setDirty(false);
        setNotice("备份配置已保存");
      } else if (operation === "remote_backup_unlock") {
        await window.localflow.call(operation);
        setNotice("备份凭据已解锁，本次运行可自动备份；未进行网络测试或上传。");
      } else {
        const r = await window.localflow.call(operation);
        if (r.ok) setNotice(r.message);
        else setError(r.message);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const working = busy || !!status?.busy;
  return (
    <section
      className="feature-card remote-backup-panel"
      aria-label="远程备份设置"
    >
      <h2>远程备份</h2>
      <p className="section-note">
        将包含数据和附件的完整备份单向上传。每次保留独立版本，不会覆盖远端历史。默认关闭。
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {form && (
        <>
          <fieldset
            disabled={working}
            style={{ border: 0, padding: 0, margin: 0 }}
          >
            <div className="row-actions">
              <label>
                备份方式{" "}
                <select
                  aria-label="备份方式"
                  value={form.provider}
                  onChange={(e) =>
                    update({
                      provider: e.target.value as BackupConfig["provider"],
                    })
                  }
                >
                  <option value="webdav">WebDAV</option>
                  <option value="s3">S3 兼容存储 / CSTCloud</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => update({ enabled: e.target.checked })}
                />
                启用定时远程备份
              </label>
              <label>
                备份频率{" "}
                <select
                  aria-label="备份频率"
                  value={form.intervalHours}
                  onChange={(e) =>
                    update({ intervalHours: Number(e.target.value) as 1 | 24 })
                  }
                >
                  <option value={1}>每小时</option>
                  <option value={24}>每天</option>
                </select>
              </label>
            </div>
            {form.provider === "webdav" ? (
              <div className="remote-backup-fields">
                <label>
                  WebDAV 目录地址
                  <input
                    type="url"
                    aria-label="WebDAV 目录地址"
                    value={form.url}
                    placeholder="https://nas.example.com/dav/LocalFlow/"
                    onChange={(e) => update({ url: e.target.value })}
                  />
                </label>
                <label>
                  WebDAV 用户名
                  <input
                    autoComplete="off"
                    aria-label="WebDAV 用户名"
                    value={form.username}
                    onChange={(e) => update({ username: e.target.value })}
                  />
                </label>
                <label>
                  WebDAV 应用密码
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label="WebDAV 应用密码"
                    value={password}
                    placeholder={
                      status?.hasPassword
                        ? "已安全保存，留空保持原密码"
                        : "输入应用密码"
                    }
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setClearPassword(false);
                      setDirty(true);
                    }}
                  />
                </label>
                {status?.hasPassword && (
                  <label>
                    <input
                      type="checkbox"
                      checked={clearPassword}
                      onChange={(e) => {
                        setClearPassword(e.target.checked);
                        setDirty(true);
                      }}
                    />
                    清除已保存密码
                  </label>
                )}
                <small>
                  请先在 WebDAV
                  创建备份目录。修改地址或用户名后需重新填写密码。密码使用系统钥匙串加密，不随工作区备份。
                </small>
              </div>
            ) : (
              <div className="remote-backup-fields">
                <label>
                  服务地址（Endpoint）
                  <input
                    aria-label="S3 Endpoint"
                    value={form.endpoint}
                    placeholder="https://s3.cstcloud.cn"
                    onChange={(e) => update({ endpoint: e.target.value })}
                  />
                </label>
                <label>
                  区域（Region）
                  <input
                    aria-label="S3 Region"
                    value={form.region}
                    placeholder="us-east-1"
                    onChange={(e) => update({ region: e.target.value })}
                  />
                </label>
                <label>
                  Access Key ID
                  <input
                    type={showKeys ? "text" : "password"}
                    autoComplete="off"
                    aria-label="S3 Access Key ID"
                    value={accessKeyId}
                    placeholder={
                      status?.hasS3Credentials
                        ? "已安全保存，留空保持原凭据"
                        : "输入 Access Key ID"
                    }
                    onChange={(e) => {
                      setAccessKeyId(e.target.value);
                      setClearS3Credentials(false);
                      setDirty(true);
                    }}
                  />
                </label>
                <label>
                  Secret Access Key
                  <input
                    type={showKeys ? "text" : "password"}
                    autoComplete="new-password"
                    aria-label="S3 Secret Access Key"
                    value={secretAccessKey}
                    placeholder={
                      status?.hasS3Credentials
                        ? "已安全保存，留空保持原凭据"
                        : "输入 Secret Access Key"
                    }
                    onChange={(e) => {
                      setSecretAccessKey(e.target.value);
                      setClearS3Credentials(false);
                      setDirty(true);
                    }}
                  />
                </label>
                <div className="row-actions">
                  <button type="button" onClick={() => setShowKeys((v) => !v)}>
                    {showKeys ? "隐藏输入的密钥" : "显示输入的密钥"}
                  </button>
                  {status?.hasS3Credentials && (
                    <label>
                      <input
                        type="checkbox"
                        checked={clearS3Credentials}
                        onChange={(e) => {
                          setClearS3Credentials(e.target.checked);
                          setDirty(true);
                        }}
                      />
                      清除已保存 S3 凭据
                    </label>
                  )}
                </div>
                <label>
                  创建密钥时选择的客户端
                  <select
                    aria-label="S3 客户端应用"
                    value={form.s3ClientApplication}
                    onChange={(e) =>
                      update({
                        s3ClientApplication: e.target
                          .value as BackupConfig["s3ClientApplication"],
                      })
                    }
                  >
                    <option value="standard">标准 S3（SDK 默认）</option>
                    <option value="rclone">Rclone</option>
                    <option value="s3drive">S3Drive</option>
                    <option value="zotero">Zotero</option>
                    <option value="custom">其他 / 自定义</option>
                  </select>
                </label>
                {form.s3ClientApplication === "custom" && (
                  <label>
                    客户端 User-Agent
                    <input
                      aria-label="S3 自定义客户端标识"
                      value={form.s3UserAgent}
                      onChange={(e) => update({ s3UserAgent: e.target.value })}
                      placeholder="填写服务商要求的客户端标识"
                    />
                  </label>
                )}
                <small>
                  中国科技云数据胶囊：必须与创建这把 AccessKey
                  时选择的客户端应用一致；不匹配可能返回401。已有密钥无需在这里重新填写。
                </small>
                <label>
                  存储桶（Bucket）
                  <input
                    aria-label="S3 Bucket"
                    value={form.bucket}
                    placeholder="填写你的存储桶名称"
                    onChange={(e) => update({ bucket: e.target.value })}
                  />
                </label>
                <label>
                  备份目录前缀
                  <input
                    aria-label="S3 备份目录前缀"
                    value={form.prefix}
                    placeholder="LocalFlow"
                    onChange={(e) => update({ prefix: e.target.value })}
                  />
                </label>
                <label>
                  S3 URL 风格
                  <select
                    aria-label="S3 URL 风格"
                    value={form.forcePathStyle ? "path" : "virtual"}
                    onChange={(e) =>
                      update({ forcePathStyle: e.target.value === "path" })
                    }
                  >
                    <option value="path">Path-Style</option>
                    <option value="virtual">Virtual-Hosted-Style</option>
                  </select>
                </label>
                <small>
                  直接连接 S3
                  兼容存储，无需安装命令行工具。两项密钥加密保存在本机，不进入工作区备份；修改
                  Endpoint、Region 或 Bucket 后需重新填写。
                </small>
              </div>
            )}
          </fieldset>
          {status?.authorizationRequired && (
            <div className="banner" role="status">
              备份凭据待解锁。为避免后台弹出系统密码框，定时备份已暂停；仅在你主动解锁时请求授权，重启
              App 后需再解锁一次。
              <button
                disabled={working || dirty}
                onClick={() => void act("remote_backup_unlock")}
              >
                解锁备份凭据
              </button>
            </div>
          )}
          <div className="row-actions">
            <button
              disabled={working || !dirty}
              onClick={() => void act("remote_backup_save")}
            >
              保存备份配置
            </button>
            <button
              disabled={working || dirty}
              onClick={() => void act("remote_backup_test")}
            >
              测试读写连接
            </button>
            <button
              disabled={working || dirty}
              onClick={() => void act("remote_backup_run")}
            >
              {working ? "正在执行…" : "立即远程备份"}
            </button>
          </div>
          {dirty && (
            <p className="section-note">
              有未保存的修改，请先保存配置再测试或备份。
            </p>
          )}
          <p className="section-note">
            定时备份在 App 进程运行时执行；完全退出 App
            后暂停。凭据待解锁时暂停且不自动弹窗；网络失败保留本地文件，一小时后重试。远端不自动清理，归档本身未额外加密。恢复时先下载
            .localflow，再使用下方“从备份恢复”。
          </p>
          {status?.nextDue && (
            <p className="muted">
              下次检查：
              {Date.parse(status.nextDue) <= Date.now()
                ? "即将执行"
                : new Date(status.nextDue).toLocaleString("zh-CN")}
            </p>
          )}
          <h3>最近远程备份记录</h3>
          {!status?.records.length && <p className="muted">尚无记录</p>}
          {status?.records.map((r, i) => (
            <div key={`${r.at}-${i}`} className="remote-backup-record">
              <strong>
                {r.kind === "test" ? "连接测试" : "完整备份"} ·{" "}
                {r.ok ? "成功" : "失败"}
              </strong>
              <small>
                {new Date(r.at).toLocaleString("zh-CN")} · {r.destination}
              </small>
              <p className={r.ok ? "muted" : "error"}>{r.message}</p>
              {r.kind === "backup" && <small>{r.name}</small>}
            </div>
          ))}
        </>
      )}
    </section>
  );
}

export function RemoteBackupWarning({ onOpen }: { onOpen: () => void }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      try {
        const s = (await window.localflow.call(
          "remote_backup_state",
        )) as BackupStatus;
        const latest = s.records.find((r) => r.kind === "backup");
        if (!disposed)
          setMessage(
            s.config.enabled && s.authorizationRequired
              ? "备份凭据待解锁，定时备份已暂停；请主动解锁后恢复，后台不会请求系统密码。"
              : latest && !latest.ok
                ? latest.message
                : "",
          );
      } catch {
        /* 配置错误在备份页面显示 */
      }
    };
    void refresh();
    const updated = () => void refresh();
    window.addEventListener("localflow-backup-updated", updated);
    const timer = setInterval(updated, 30000);
    return () => {
      disposed = true;
      window.removeEventListener("localflow-backup-updated", updated);
      clearInterval(timer);
    };
  }, []);
  return message ? (
    <div className="banner error" role="alert">
      远程备份需要处理，本地数据保留。{message}{" "}
      <button onClick={onOpen}>查看备份</button>
    </div>
  ) : null;
}
