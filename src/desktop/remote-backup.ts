import type { BuildMiddleware } from "@smithy/types";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";

const configSchema = z
  .object({
    provider: z.enum(["webdav", "s3"]).default("webdav"),
    enabled: z.boolean().default(false),
    intervalHours: z.union([z.literal(1), z.literal(24)]).default(24),
    url: z.string().max(2000).default(""),
    username: z.string().max(500).default(""),
    endpoint: z.string().max(2000).default("https://s3.cstcloud.cn"),
    region: z.string().max(100).default("us-east-1"),
    bucket: z.string().max(255).default(""),
    prefix: z.string().max(1000).default("LocalFlow"),
    forcePathStyle: z.boolean().default(true),
    s3ClientApplication: z
      .enum(["standard", "rclone", "s3drive", "zotero", "custom"])
      .default("standard"),
    s3UserAgent: z
      .string()
      .max(256)
      .regex(/^[\x20-\x7e]*$/, "客户端标识不能包含控制字符或非ASCII字符")
      .default(""),
  })
  .strict();
export type BackupConfig = z.infer<typeof configSchema>;
type SecretStorage = {
  encrypt: (text: string) => Promise<Buffer>;
  decrypt: (value: Buffer) => Promise<string>;
  isUnlocked?: (value: Buffer) => boolean;
};
type RecordEntry = {
  at: string;
  kind: "backup" | "test";
  ok: boolean;
  name: string;
  message: string;
  destination?: string;
  sha256?: string;
};
type DiskState = {
  config: BackupConfig;
  password: string;
  s3Credentials: string;
  records: RecordEntry[];
};
const digest = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
const ownedName = /^LocalFlow-remote-[0-9TZ-]+-[0-9a-f-]+\.localflow$/;

/** Only immutable archives leave the machine; business data continues through Store.bundle. */
export class RemoteBackup {
  private file: string;
  private outbox: string;
  private disk: DiskState;
  private busy = false;
  constructor(
    private dir: string,
    private bundle: (path: string) => unknown,
    private secrets: SecretStorage,
    private options: {
      allowLoopbackHTTP?: boolean;
      timeoutMs?: number;
      now?: () => number;
    } = {},
  ) {
    this.file = join(dir, "remote-backup.json");
    this.outbox = join(dir, "backups", "remote-outbox");
    this.disk = {
      config: configSchema.parse({}),
      password: "",
      s3Credentials: "",
      records: [],
    };
    if (existsSync(this.file)) {
      const d = JSON.parse(readFileSync(this.file, "utf8"));
      // Legacy CLI settings cannot be used as S3 credentials or trigger an upload.
      const {
        rclonePath: _oldPath,
        remote: _oldRemote,
        ...legacyConfig
      } = d.config;
      if (legacyConfig.provider === "rclone") {
        legacyConfig.provider = "s3";
        legacyConfig.enabled = false;
      }
      this.disk = {
        config: configSchema.parse(legacyConfig),
        password: z.string().parse(d.password),
        s3Credentials: z.string().default("").parse(d.s3Credentials),
        records: z
          .array(
            z.object({
              at: z.string().datetime(),
              kind: z.enum(["backup", "test"]),
              ok: z.boolean(),
              name: z.string(),
              message: z.string(),
              sha256: z.string().optional(),
              destination: z.string().optional(),
            }),
          )
          .max(20)
          .parse(d.records),
      };
    }
  }
  private now() {
    return this.options.now?.() ?? Date.now();
  }
  private persist() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${randomUUID()}.tmp`;
    writeFileSync(temp, JSON.stringify(this.disk), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    renameSync(temp, this.file);
  }
  private credential() {
    return this.disk.config.provider === "s3"
      ? this.disk.s3Credentials
      : this.disk.password;
  }
  private authorizationRequired() {
    const value = this.credential();
    return (
      !!value &&
      this.secrets.isUnlocked?.(Buffer.from(value, "base64")) === false
    );
  }
  async unlock() {
    if (this.busy) throw new Error("已有备份或连接测试正在执行");
    this.busy = true;
    try {
      const value = this.credential();
      if (value) {
        try {
          await this.secrets.decrypt(Buffer.from(value, "base64"));
        } catch {
          throw new Error(
            "备份凭据未解锁，定时备份已暂停；可点击解锁重试，无需立即重新填写密钥",
          );
        }
      }
    } finally {
      this.busy = false;
    }
    return this.state();
  }
  state() {
    return {
      config: this.disk.config,
      hasPassword: !!this.disk.password,
      hasS3Credentials: !!this.disk.s3Credentials,
      busy: this.busy,
      authorizationRequired: this.authorizationRequired(),
      records: this.disk.records,
      nextDue:
        this.disk.config.enabled && !this.authorizationRequired()
          ? new Date(this.nextDue()).toISOString()
          : null,
    };
  }
  private validate(c: BackupConfig) {
    if (c.provider === "webdav") {
      let u: URL;
      try {
        u = new URL(c.url);
      } catch {
        throw new Error("请输入完整的 WebDAV HTTPS 目录地址");
      }
      const local =
        this.options.allowLoopbackHTTP &&
        u.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
      if (u.protocol !== "https:" && !local)
        throw new Error("WebDAV 地址必须使用 HTTPS");
      if (u.username || u.password || u.search || u.hash)
        throw new Error(
          "地址不能包含账户、密码、查询参数或片段；请填写独立账户栏",
        );
      if (c.username.includes(":"))
        throw new Error("WebDAV 用户名不能包含冒号");
    } else {
      let endpoint: URL;
      try {
        endpoint = new URL(c.endpoint);
      } catch {
        throw new Error("请输入有效的 S3 Endpoint");
      }
      const local =
        this.options.allowLoopbackHTTP &&
        endpoint.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname);
      if (endpoint.protocol !== "https:" && !local)
        throw new Error("S3 Endpoint 必须使用 HTTPS");
      if (
        endpoint.username ||
        endpoint.password ||
        endpoint.search ||
        endpoint.hash
      )
        throw new Error("S3 Endpoint 不能包含凭据、查询参数或片段");
      if (!/^[a-zA-Z0-9-]+$/.test(c.region))
        throw new Error("请填写有效的 Region，例如 us-east-1");
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(c.bucket))
        throw new Error("请填写 Bucket 名称，不要填写 URL 或路径");
      if (c.s3ClientApplication === "custom" && !c.s3UserAgent.trim())
        throw new Error("请填写自定义客户端 User-Agent");
      if (
        !c.forcePathStyle &&
        !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(c.bucket)
      )
        throw new Error(
          "Virtual-Hosted-Style 要求符合 DNS 规则的 Bucket 名称；也可改用 Path-Style",
        );
      if (
        c.prefix.split("/").some((p) => p === "." || p === "..") ||
        /[\\\x00-\x1f]/.test(c.prefix)
      )
        throw new Error("备份目录前缀不能含相对路径或控制字符");
    }
  }
  async save(input: unknown) {
    if (this.busy) throw new Error("备份正在执行，请完成后再修改配置");
    // Hold the lock across OS keychain prompts as well as network operations.
    this.busy = true;
    try {
      const d = z
        .object({
          config: configSchema,
          password: z.string().max(10000).optional(),
          clearPassword: z.boolean().optional(),
          accessKeyId: z.string().max(2000).optional(),
          secretAccessKey: z.string().max(10000).optional(),
          clearS3Credentials: z.boolean().optional(),
        })
        .strict()
        .parse(input);
      const c = d.config;
      if (c.endpoint && !/^[a-z][a-z0-9+.-]*:\/\//i.test(c.endpoint))
        c.endpoint = `https://${c.endpoint}`;
      // Empty disabled first-time configuration can be saved without a destination.
      if (c.enabled || (c.provider === "webdav" ? c.url : c.bucket))
        this.validate(c);
      let password = this.disk.password;
      if (d.clearPassword) password = "";
      else if (d.password) {
        try {
          password = (await this.secrets.encrypt(d.password)).toString(
            "base64",
          );
        } catch {
          throw new Error("系统钥匙串不可用，密码未保存；请解锁钥匙串后重试");
        }
      } else if (
        c.url !== this.disk.config.url ||
        c.username !== this.disk.config.username
      )
        password = "";
      let s3Credentials = this.disk.s3Credentials;
      const s3TargetChanged =
        c.endpoint !== this.disk.config.endpoint ||
        c.region !== this.disk.config.region ||
        c.bucket !== this.disk.config.bucket;
      if (d.clearS3Credentials) s3Credentials = "";
      else if (d.accessKeyId || d.secretAccessKey) {
        if (!d.accessKeyId || !d.secretAccessKey)
          throw new Error("请同时填写 Access Key ID 和 Secret Access Key");
        try {
          s3Credentials = (
            await this.secrets.encrypt(
              JSON.stringify({
                accessKeyId: d.accessKeyId,
                secretAccessKey: d.secretAccessKey,
              }),
            )
          ).toString("base64");
        } catch {
          throw new Error("系统钥匙串不可用，S3 凭据未保存");
        }
      } else if (s3TargetChanged) s3Credentials = "";
      if (c.provider === "s3" && c.enabled && !s3Credentials)
        throw new Error(
          "请先填写 S3 Access Key ID 和 Secret Access Key，再启用定时备份",
        );
      const old = this.disk;
      this.disk = { config: c, password, s3Credentials, records: old.records };
      try {
        this.persist();
      } catch {
        this.disk = old;
        throw new Error("备份设置保存失败，请检查本地目录权限");
      }
      return this.state();
    } finally {
      this.busy = false;
    }
  }
  private nextDue() {
    const destination =
      this.disk.config.provider === "webdav"
        ? this.disk.config.url
        : this.s3Destination(this.disk.config);
    const last = this.disk.records.find(
      (r) => r.kind === "backup" && r.destination === destination,
    );
    return last
      ? Date.parse(last.at) +
          (last.ok ? this.disk.config.intervalHours : 1) * 3600000
      : 0;
  }
  async tick() {
    // A timer must never call an OS API that can present a keychain prompt.
    if (
      !this.disk.config.enabled ||
      this.busy ||
      this.authorizationRequired() ||
      this.now() < this.nextDue()
    )
      return null;
    return this.run("backup");
  }
  private async webdav(
    c: BackupConfig,
    method: string,
    name: string,
    body?: Uint8Array,
    limit = 210 * 1024 * 1024,
  ) {
    const root = new URL(c.url.endsWith("/") ? c.url : `${c.url}/`);
    const url = new URL(encodeURIComponent(name), root);
    let password = "";
    try {
      if (this.disk.password)
        password = await this.secrets.decrypt(
          Buffer.from(this.disk.password, "base64"),
        );
    } catch {
      throw new Error(
        "WebDAV 密码未解锁或无法解密，请主动解锁重试；仍失败时重新填写并保存",
      );
    }
    const headers: Record<string, string> = {};
    if (c.username || password)
      headers.Authorization = `Basic ${Buffer.from(`${c.username}:${password}`).toString("base64")}`;
    if (body) {
      headers["Content-Type"] = "application/octet-stream";
      headers["If-None-Match"] = "*";
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body ? Buffer.from(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 120000),
      });
    } catch {
      throw new Error(
        "WebDAV 连接失败、超时或发生重定向；请检查地址、网络和证书",
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(
        `WebDAV ${method} 失败（HTTP ${response.status}）；请检查账户、目录和读写权限`,
      );
    }
    if (method !== "GET") {
      await response.body?.cancel();
      return Buffer.alloc(0);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("WebDAV 未返回文件内容");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel();
          throw new Error("返回文件大小异常");
        }
        chunks.push(value);
      }
    } catch {
      throw new Error("WebDAV 下载校验失败或超时；未确认备份成功");
    }
    return Buffer.concat(chunks);
  }
  private s3Destination(c: BackupConfig) {
    return `${c.endpoint.replace(/\/+$/, "")}/${c.bucket}/${c.prefix.replace(/^\/+|\/+$/g, "")}`;
  }
  private async s3(
    c: BackupConfig,
    method: "PUT" | "GET" | "DELETE",
    name: string,
    body?: Uint8Array,
    limit = 210 * 1024 * 1024,
  ) {
    if (!this.disk.s3Credentials)
      throw new Error("请填写并保存 S3 Access Key ID 和 Secret Access Key");
    let credentials: { accessKeyId: string; secretAccessKey: string };
    try {
      credentials = z
        .object({
          accessKeyId: z.string().min(1),
          secretAccessKey: z.string().min(1),
        })
        .parse(
          JSON.parse(
            await this.secrets.decrypt(
              Buffer.from(this.disk.s3Credentials, "base64"),
            ),
          ),
        );
    } catch {
      throw new Error(
        "S3 凭据未解锁或无法解密，请主动解锁重试；仍失败时重新填写并保存",
      );
    }
    const client = new S3Client({
      endpoint: c.endpoint,
      region: c.region,
      credentials,
      forcePathStyle: c.forcePathStyle,
      followRegionRedirects: false,
      maxAttempts: 1,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      requestHandler: {
        connectionTimeout: 15000,
        requestTimeout: this.options.timeoutMs ?? 120000,
      },
    });
    // Some S3-compatible providers bind access keys to a client application.
    // Override after the SDK sets its own header; retain SigV4 authentication.
    const userAgent =
      c.s3ClientApplication === "custom"
        ? c.s3UserAgent.trim()
        : (
            {
              standard: "",
              rclone: "rclone/v1.74.0",
              s3drive: "S3Drive",
              zotero: "Zotero/8.0",
            } as const
          )[c.s3ClientApplication];
    const identityMiddleware: BuildMiddleware<any, any> =
      (next) => async (args) => {
        const request = args.request as { headers: Record<string, string> };
        request.headers["user-agent"] = userAgent;
        return next(args);
      };
    if (userAgent)
      client.middlewareStack.addRelativeTo(identityMiddleware, {
        name: "localflowS3ClientIdentity",
        relation: "after",
        toMiddleware: "getUserAgentMiddleware",
      });
    const key = [c.prefix.replace(/^\/+|\/+$/g, ""), name]
      .filter(Boolean)
      .join("/");
    const input = { Bucket: c.bucket, Key: key };
    const signal = AbortSignal.timeout(this.options.timeoutMs ?? 120000);
    try {
      if (method === "PUT") {
        await client.send(
          new PutObjectCommand({
            ...input,
            Body: body ? Buffer.from(body) : undefined,
            ContentType: "application/octet-stream",
            IfNoneMatch: "*",
          }),
          { abortSignal: signal },
        );
        return Buffer.alloc(0);
      }
      if (method === "DELETE") {
        await client.send(new DeleteObjectCommand(input), {
          abortSignal: signal,
        });
        return Buffer.alloc(0);
      }
      const result = await client.send(new GetObjectCommand(input), {
        abortSignal: signal,
      });
      if (!result.Body) throw new Error("S3 未返回文件内容");
      if (result.ContentLength !== undefined && result.ContentLength > limit) {
        (result.Body as any).destroy?.();
        throw new Error("S3 返回文件大小异常");
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of result.Body as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > limit) {
          (result.Body as any).destroy?.();
          throw new Error("S3 返回文件大小异常");
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (
        status === 401 &&
        (new URL(c.endpoint).hostname === "cstcloud.cn" ||
          new URL(c.endpoint).hostname.endsWith(".cstcloud.cn"))
      ) {
        throw new Error(
          `S3 ${method} 失败（HTTP 401）：数据胶囊认证未通过。请将“创建密钥时选择的客户端”设为这把 AccessKey 在控制台绑定的应用（如 Rclone / S3Drive / Zotero）；标识不匹配也会返回401。若已匹配，再核对密钥是否有效及所属 Bucket。`,
        );
      }
      throw new Error(
        `S3 ${method} 失败${status ? `（HTTP ${status}）` : ""}；请检查网络、Endpoint、Region、凭据和 Bucket 读写权限`,
      );
    } finally {
      client.destroy();
    }
  }
  async run(kind: "backup" | "test" = "backup") {
    if (this.busy) throw new Error("已有备份或连接测试正在执行");
    this.validate(this.disk.config);
    this.busy = true;
    const c = { ...this.disk.config };
    const name = `LocalFlow-remote-${new Date(this.now()).toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.${kind === "backup" ? "localflow" : "txt"}`;
    const local = join(this.outbox, name);
    let remoteUploaded = false;
    let result: RecordEntry;
    try {
      mkdirSync(this.outbox, { recursive: true, mode: 0o700 });
      if (kind === "backup") this.bundle(local);
      else
        writeFileSync(local, `LocalFlow probe ${randomUUID()}`, {
          flag: "wx",
          mode: 0o600,
        });
      const bytes = readFileSync(local),
        sha256 = digest(bytes);
      if (c.provider === "webdav") {
        await this.webdav(c, "PUT", name, bytes);
        remoteUploaded = true;
        const downloaded = await this.webdav(
          c,
          "GET",
          name,
          undefined,
          bytes.length,
        );
        if (digest(downloaded) !== sha256)
          throw new Error("远端文件 SHA256 不匹配，未确认备份成功");
        if (kind === "test") {
          await this.webdav(c, "DELETE", name);
          remoteUploaded = false;
        }
      } else {
        await this.s3(c, "PUT", name, bytes);
        remoteUploaded = true;
        const downloaded = await this.s3(
          c,
          "GET",
          name,
          undefined,
          bytes.length,
        );
        if (downloaded.length !== bytes.length || digest(downloaded) !== sha256)
          throw new Error("远端文件 SHA256 不匹配，未确认备份成功");
        if (kind === "test") {
          await this.s3(c, "DELETE", name);
          remoteUploaded = false;
        }
      }
      result = {
        at: new Date(this.now()).toISOString(),
        kind,
        ok: true,
        name,
        sha256,
        message:
          kind === "test"
            ? "读写及下载校验通过，测试文件已清理"
            : "完整备份已上传，下载 SHA256 校验通过",
      };
    } catch (error) {
      result = {
        at: new Date(this.now()).toISOString(),
        kind,
        ok: false,
        name,
        message:
          (error as Error).message +
          (kind === "test" && remoteUploaded
            ? `；远端测试文件可能残留：${name}`
            : ""),
      };
    } finally {
      this.busy = false;
      if (kind === "test") rmSync(local, { force: true });
    }
    result!.destination =
      c.provider === "webdav" ? c.url : this.s3Destination(c);
    this.disk.records = [result!, ...this.disk.records].slice(0, 20);
    this.persist();
    const archives = readdirSync(this.outbox)
      .filter((n) => ownedName.test(n))
      .sort()
      .reverse();
    for (const n of archives.slice(20))
      rmSync(join(this.outbox, n), { force: true });
    return result!;
  }
}
