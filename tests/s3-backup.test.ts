import { SessionSecrets } from "../src/desktop/session-secrets";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash, createHmac } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteBackup } from "../src/desktop/remote-backup";
import { Store } from "../src/core/store";
const accessKeyId = "LOCALFLOW_TEST_ACCESS";
const secretAccessKey = "localflow-test-secret-only";
const secrets = {
  encrypt: async (s: string) => Buffer.from(`encrypted:${s}`),
  decrypt: async (b: Buffer) => b.toString().slice(10),
};
const hash = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
const hmac = (key: string | Buffer, text: string) =>
  createHmac("sha256", key).update(text).digest();
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "lf-s3-")),
    store = new Store(join(dir, "workspace"));
  const objects = new Map<string, Buffer>();
  const requests: {
    method: string;
    path: string;
    validSignature: boolean;
    userAgent: string;
  }[] = [];
  let mode = "ok",
    release: (() => void) | undefined;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks),
      url = new URL(req.url!, "http://localhost");
    const auth = String(req.headers.authorization),
      match =
        /Credential=([^/]+)\/([^,]+), SignedHeaders=([^,]+), Signature=(\w+)/.exec(
          auth,
        );
    let validSignature = false;
    if (match) {
      const [, keyId, scope, signed, signature] = match;
      const [day, region, service, suffix] = scope.split("/");
      const canonicalHeaders = signed
        .split(";")
        .map(
          (k) => `${k}:${String(req.headers[k]).trim().replace(/\s+/g, " ")}\n`,
        )
        .join("");
      const query = [...url.searchParams.entries()]
        .map(([k, v]) => [encode(k), encode(v)])
        .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
        .map(([k, v]) => `${k}=${v}`)
        .join("&");
      const canonical = [
        req.method,
        url.pathname,
        query,
        canonicalHeaders,
        signed,
        req.headers["x-amz-content-sha256"],
      ].join("\n");
      const signingKey = hmac(
        hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service),
        suffix,
      );
      const expected = hmac(
        signingKey,
        [
          "AWS4-HMAC-SHA256",
          req.headers["x-amz-date"],
          scope,
          hash(canonical),
        ].join("\n"),
      ).toString("hex");
      validSignature =
        keyId === accessKeyId &&
        region === "us-east-1" &&
        service === "s3" &&
        expected === signature &&
        hash(bytes) === req.headers["x-amz-content-sha256"];
    }
    requests.push({
      method: req.method!,
      path: url.pathname,
      validSignature,
      userAgent: String(req.headers["user-agent"]),
    });
    if (
      mode === "client-bound" &&
      req.headers["user-agent"] !== "rclone/v1.74.0"
    ) {
      res.writeHead(401).end();
      return;
    }
    if (!validSignature || mode === "forbidden") {
      res
        .writeHead(403, { "content-type": "application/xml" })
        .end(
          "<Error><Code>AccessDenied</Code><Message>server-body-not-for-ui</Message></Error>",
        );
      return;
    }
    if (mode === "redirect") {
      res.writeHead(302, { Location: "https://do-not-follow.invalid/" }).end();
      return;
    }
    if (mode === "wait")
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (req.method === "PUT") {
      if (objects.has(url.pathname)) {
        res.writeHead(412).end();
        return;
      }
      assert.equal(req.headers["if-none-match"], "*");
      objects.set(url.pathname, bytes);
      res.writeHead(200, { ETag: '"test-etag"' }).end();
    } else if (req.method === "GET") {
      const stored = objects.get(url.pathname)!;
      res
        .writeHead(200, {
          "content-type": "application/octet-stream",
          "content-length": stored.length,
        })
        .end(mode === "corrupt" ? Buffer.alloc(stored.length) : stored);
    } else if (req.method === "DELETE") {
      objects.delete(url.pathname);
      res.writeHead(204).end();
    } else res.writeHead(405).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const backup = new RemoteBackup(
    store.dataDir,
    (p) => store.bundle(p),
    secrets,
    { allowLoopbackHTTP: true, timeoutMs: 500 },
  );
  const config = {
    ...backup.state().config,
    provider: "s3" as const,
    endpoint: `http://127.0.0.1:${(server.address() as any).port}`,
    region: "us-east-1",
    bucket: "test-bucket",
    prefix: "LocalFlow/中文 测试",
    forcePathStyle: true,
  };
  return {
    dir,
    store,
    backup,
    config,
    objects,
    requests,
    setMode: (s: string) => {
      mode = s;
    },
    async close() {
      release?.();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
test("S3直连真实SDK执行SigV4签名、Path-Style和中文前缀，完整归档上传校验并恢复附件", async () => {
  const f = await fixture();
  try {
    const project = f.store.call("create_project", {
      name: "S3项目",
      prefix: "S3",
    });
    const task = f.store.call("create_issue", {
      project_id: project.id,
      title: "S3离线任务",
    });
    const image = join(f.dir, "attachment.txt");
    writeFileSync(image, "本地附件内容");
    f.store.addAttachment(image, "issue", task.id);
    await f.backup.save({ config: f.config, accessKeyId, secretAccessKey });
    assert.equal((await f.backup.run("test")).ok, true);
    assert.equal(f.objects.size, 0);
    const a = await f.backup.run(),
      b = await f.backup.run();
    assert.equal(a.ok, true, a.message);
    assert.equal(b.ok, true, b.message);
    assert.notEqual(a.name, b.name);
    assert.equal(f.objects.size, 2);
    assert.ok(f.requests.every((r) => r.validSignature));
    assert.ok(
      f.requests.every((r) =>
        decodeURIComponent(r.path).startsWith(
          "/test-bucket/LocalFlow/中文 测试/",
        ),
      ),
    );
    const target = new Store(join(f.dir, "restore"));
    try {
      const file = join(f.dir, "download.localflow");
      writeFileSync(file, [...f.objects.values()][0]);
      await target.restoreFile(file, target.state().workspaceRevision);
      assert.equal(target.state().issues[0].title, "S3离线任务");
      const attachment = target
        .state()
        .entities.find((e) => e.kind === "attachment")!;
      assert.equal(
        readFileSync(target.attachmentPath(attachment.id), "utf8"),
        "本地附件内容",
      );
      assert.equal(
        existsSync(join(target.dataDir, "remote-backup.json")),
        false,
      );
    } finally {
      target.close();
    }
    assert.ok(!JSON.stringify(f.backup.state()).includes(accessKeyId));
    assert.ok(!JSON.stringify(f.backup.state()).includes(secretAccessKey));
    const disk = readFileSync(
      join(f.store.dataDir, "remote-backup.json"),
      "utf8",
    );
    assert.ok(!disk.includes(accessKeyId));
    assert.ok(!disk.includes(secretAccessKey));
    const reopened = new RemoteBackup(
      f.store.dataDir,
      (p) => f.store.bundle(p),
      secrets,
      { allowLoopbackHTTP: true },
    );
    assert.equal(reopened.state().hasS3Credentials, true);
    assert.equal((await reopened.run("test")).ok, true);
  } finally {
    await f.close();
  }
});
test("S3拒绝认证、重定向、损坏及超时，失败不泄露服务响应或凭据且本地归档保留", async () => {
  const f = await fixture();
  try {
    await f.backup.save({ config: f.config, accessKeyId, secretAccessKey });
    for (const mode of ["forbidden", "redirect", "corrupt", "wait"]) {
      f.setMode(mode);
      const result = await f.backup.run();
      assert.equal(result.ok, false, mode);
      assert.ok(!result.message.includes(secretAccessKey));
      assert.ok(!result.message.includes("server-body-not-for-ui"));
      assert.ok(
        existsSync(join(f.store.dataDir, "backups/remote-outbox", result.name)),
      );
    }
    assert.equal(f.backup.state().busy, false);
  } finally {
    await f.close();
  }
});
test("S3凭据同时填写、留空保留、清除、目标变化失效；支持两种URL风格和无协议Endpoint", async () => {
  const f = await fixture();
  try {
    await assert.rejects(
      f.backup.save({ config: f.config, accessKeyId }),
      /同时填写/,
    );
    await f.backup.save({ config: f.config, accessKeyId, secretAccessKey });
    await f.backup.save({ config: { ...f.config, forcePathStyle: false } });
    assert.equal(f.backup.state().config.forcePathStyle, false);
    assert.equal(f.backup.state().hasS3Credentials, true);
    await f.backup.save({ config: { ...f.config, prefix: "other" } });
    assert.equal(f.backup.state().hasS3Credentials, true);
    await f.backup.save({ config: { ...f.config, bucket: "different" } });
    assert.equal(f.backup.state().hasS3Credentials, false);
    await f.backup.save({ config: f.config, accessKeyId, secretAccessKey });
    await f.backup.save({ config: f.config, clearS3Credentials: true });
    assert.equal(f.backup.state().hasS3Credentials, false);
    assert.equal((await f.backup.run()).ok, false);
    await assert.rejects(
      f.backup.save({ config: { ...f.config, enabled: true } }),
      /请先填写/,
    );
    const strict = new RemoteBackup(
      join(f.dir, "config-only"),
      (p) => f.store.bundle(p),
      secrets,
    );
    await strict.save({ config: { ...f.config, endpoint: "s3.cstcloud.cn" } });
    assert.equal(strict.state().config.endpoint, "https://s3.cstcloud.cn");
    for (const endpoint of [
      "http://example.com",
      "https://a:b@example.com",
      "https://example.com?key=secret",
    ])
      await assert.rejects(strict.save({ config: { ...f.config, endpoint } }));
    await assert.rejects(
      strict.save({
        config: {
          ...f.config,
          endpoint: "https://example.com",
          bucket: "bucket/path",
        },
      }),
      /Bucket/,
    );
    await assert.rejects(
      strict.save({
        config: {
          ...f.config,
          endpoint: "https://example.com",
          prefix: "../escape",
        },
      }),
      /目录前缀/,
    );
  } finally {
    await f.close();
  }
});
test("旧版rclone配置迁移为停用S3，保留WebDAV密码与历史，不运行任何命令", async () => {
  const f = await fixture();
  try {
    writeFileSync(
      join(f.store.dataDir, "remote-backup.json"),
      JSON.stringify({
        config: {
          provider: "rclone",
          enabled: true,
          rclonePath: "/bin/sh",
          remote: "old:backup",
        },
        password: "old-encrypted",
        records: [],
      }),
    );
    const migrated = new RemoteBackup(
      f.store.dataDir,
      (p) => f.store.bundle(p),
      secrets,
    );
    assert.equal(migrated.state().config.provider, "s3");
    assert.equal(migrated.state().config.enabled, false);
    assert.equal(migrated.state().hasS3Credentials, false);
    assert.equal(migrated.state().hasPassword, true);
    assert.equal(await migrated.tick(), null);
    assert.ok(!JSON.stringify(migrated.state()).includes("/bin/sh"));
  } finally {
    await f.close();
  }
});

test("按密钥绑定客户端覆盖最终User-Agent，默认401改为Rclone后读写成功且不改变签名或密钥", async () => {
  const f = await fixture();
  try {
    await f.backup.save({ config: f.config, accessKeyId, secretAccessKey });
    f.setMode("client-bound");
    assert.equal((await f.backup.run("test")).ok, false);
    await f.backup.save({
      config: { ...f.config, s3ClientApplication: "rclone" },
    });
    assert.equal(f.backup.state().hasS3Credentials, true);
    const r = await f.backup.run("test");
    assert.equal(r.ok, true, r.message);
    assert.equal(f.objects.size, 0);
    assert.ok(
      f.requests
        .slice(-3)
        .every((r) => r.userAgent === "rclone/v1.74.0" && r.validSignature),
    );
    f.setMode("ok");
    for (const [app, ua] of [
      ["s3drive", "S3Drive"],
      ["zotero", "Zotero/8.0"],
      ["custom", "TestClient/1.0"],
    ] as const) {
      await f.backup.save({
        config: {
          ...f.config,
          s3ClientApplication: app,
          s3UserAgent: app === "custom" ? ua : "",
        },
      });
      assert.equal((await f.backup.run("test")).ok, true);
      assert.ok(
        f.requests
          .slice(-3)
          .every((r) => r.userAgent === ua && r.validSignature),
      );
    }
    await assert.rejects(
      f.backup.save({
        config: {
          ...f.config,
          s3ClientApplication: "custom",
          s3UserAgent: "a\r\nAuthorization: b",
        },
      }),
    );
    await assert.rejects(
      f.backup.save({
        config: { ...f.config, s3ClientApplication: "custom", s3UserAgent: "" },
      }),
      /请填写/,
    );
  } finally {
    await f.close();
  }
});

test("S3旧密文兼容，后台不授权，主动测试仅解密一次且新密钥保存后可直接定时备份", async () => {
  const f = await fixture();
  try {
    await f.backup.save({
      config: { ...f.config, enabled: true },
      accessKeyId,
      secretAccessKey,
    });
    let calls = 0;
    const session = new SessionSecrets({
      ...secrets,
      decrypt: async (value) => {
        calls++;
        return secrets.decrypt(value);
      },
    });
    const backup = new RemoteBackup(
      f.store.dataDir,
      (p) => f.store.bundle(p),
      session,
      { allowLoopbackHTTP: true },
    );
    assert.equal(await backup.tick(), null);
    assert.equal(calls, 0);
    assert.equal(f.requests.length, 0);
    assert.equal((await backup.run("test")).ok, true);
    assert.equal(calls, 1);
    assert.equal(backup.state().authorizationRequired, false);
    assert.equal((await backup.tick())!.ok, true);
    assert.equal(calls, 1);
    await backup.save({
      config: { ...f.config, enabled: true, prefix: "new-target" },
      accessKeyId,
      secretAccessKey,
    });
    assert.equal(backup.state().authorizationRequired, false);
    assert.equal(calls, 1);
    assert.equal(
      JSON.stringify(backup.state()).includes(secretAccessKey),
      false,
    );
  } finally {
    await f.close();
  }
});
