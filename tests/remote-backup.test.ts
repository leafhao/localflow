import { SessionSecrets } from "../src/desktop/session-secrets";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteBackup } from "../src/desktop/remote-backup";
import { Store } from "../src/core/store";
const secrets = {
  encrypt: async (s: string) => Buffer.from(`encrypted:${s}`),
  decrypt: async (b: Buffer) => b.toString().slice(10),
};
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "lf-remote-test-"));
  const store = new Store(dir);
  const files = new Map<string, Buffer>();
  let mode = "ok";
  let release: (() => void) | undefined;
  const requests: { method: string; auth?: string; path: string }[] = [];
  const server = createServer(async (req, res) => {
    requests.push({
      method: req.method!,
      auth: req.headers.authorization,
      path: req.url!,
    });
    if (mode === "401") {
      res.writeHead(401).end("do-not-echo-password");
      return;
    }
    if (mode === "redirect") {
      res.writeHead(302, { Location: "/elsewhere" }).end();
      return;
    }
    if (mode === "wait")
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (req.method === "PUT") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      if (files.has(req.url!)) {
        res.writeHead(412).end();
        return;
      }
      assert.equal(req.headers["if-none-match"], "*");
      files.set(req.url!, Buffer.concat(chunks));
      res.writeHead(201).end();
    } else if (req.method === "GET") {
      res.end(
        mode === "corrupt"
          ? Buffer.alloc(files.get(req.url!)!.length, 0)
          : files.get(req.url!),
      );
    } else if (req.method === "DELETE") {
      files.delete(req.url!);
      res.writeHead(204).end();
    } else res.writeHead(405).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/dav/`;
  let clock = Date.now();
  const backup = new RemoteBackup(dir, (p) => store.bundle(p), secrets, {
    allowLoopbackHTTP: true,
    timeoutMs: 1000,
    now: () => clock,
  });
  const config = { ...backup.state().config, url, username: "backup" };
  return {
    dir,
    store,
    files,
    requests,
    backup,
    config,
    url,
    setMode: (s: string) => {
      mode = s;
    },
    release: () => release?.(),
    advance: (ms: number) => {
      clock += ms;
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
test("WebDAV完整备份含附件，下载校验后可恢复；远端追加而非覆盖，凭据不进归档", async () => {
  const f = await fixture();
  try {
    const project = f.store.call("create_project", {
      name: "备份测试",
      prefix: "BAK",
    });
    const task = f.store.call("create_issue", {
      project_id: project.id,
      title: "离线任务",
    });
    const attachment = join(f.dir, "example.txt");
    writeFileSync(attachment, "真实附件");
    f.store.addAttachment(attachment, "issue", task.id);
    await f.backup.save({ config: f.config, password: "not-in-archive" });
    const a = await f.backup.run(),
      b = await f.backup.run();
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.notEqual(a.name, b.name);
    assert.equal(f.files.size, 2);
    assert.equal(
      f.requests[0].auth,
      `Basic ${Buffer.from("backup:not-in-archive").toString("base64")}`,
    );
    const restoreDir = mkdtempSync(join(tmpdir(), "lf-restore-"));
    const target = new Store(restoreDir);
    try {
      await target.restoreFile(
        join(f.dir, "backups/remote-outbox", a.name),
        target.state().workspaceRevision,
      );
      assert.equal(target.state().issues[0].title, "离线任务");
      assert.equal(
        readFileSync(
          target.attachmentPath(
            target.state().entities.find((e) => e.kind === "attachment")!.id,
          ),
          "utf8",
        ),
        "真实附件",
      );
      assert.equal(existsSync(join(restoreDir, "remote-backup.json")), false);
    } finally {
      target.close();
      rmSync(restoreDir, { recursive: true, force: true });
    }
    const state = JSON.stringify(f.backup.state());
    assert.ok(!state.includes("not-in-archive"));
    const reopened = new RemoteBackup(
      f.dir,
      (p) => f.store.bundle(p),
      secrets,
      { allowLoopbackHTTP: true },
    );
    assert.equal(reopened.state().records.length, 2);
    assert.equal(reopened.state().hasPassword, true);
  } finally {
    await f.close();
  }
});
test("连接测试验证读写并只删除自己的临时测试文件", async () => {
  const f = await fixture();
  try {
    f.files.set("/dav/keep.localflow", Buffer.from("keep"));
    await f.backup.save({ config: f.config });
    assert.equal((await f.backup.run("test")).ok, true);
    assert.deepEqual([...f.files.keys()], ["/dav/keep.localflow"]);
    assert.equal(readdirSync(join(f.dir, "backups/remote-outbox")).length, 0);
  } finally {
    await f.close();
  }
});
test("401、重定向和损坏内容不会报成功；失败归档和记录保留且不泄漏服务器正文", async () => {
  const f = await fixture();
  try {
    await f.backup.save({ config: f.config });
    for (const mode of ["401", "redirect", "corrupt"]) {
      f.setMode(mode);
      const r = await f.backup.run();
      assert.equal(r.ok, false);
      assert.ok(!r.message.includes("do-not-echo-password"));
      assert.ok(existsSync(join(f.dir, "backups/remote-outbox", r.name)));
    }
    assert.equal(f.backup.state().records.length, 3);
    assert.ok(f.backup.state().records[0].message.includes("SHA256"));
  } finally {
    await f.close();
  }
});
test("默认不联网；启用后按周期备份，测试不延后备份，失败一小时重试", async () => {
  const f = await fixture();
  try {
    assert.equal(await f.backup.tick(), null);
    assert.equal(f.requests.length, 0);
    await f.backup.save({ config: { ...f.config, enabled: true } });
    assert.equal((await f.backup.tick())!.ok, true);
    assert.equal(await f.backup.tick(), null);
    f.advance(24 * 3600000);
    f.setMode("401");
    assert.equal((await f.backup.tick())!.ok, false);
    f.advance(3599000);
    assert.equal(await f.backup.tick(), null);
    f.advance(1000);
    f.setMode("ok");
    assert.equal((await f.backup.tick())!.ok, true);
    await f.backup.save({ config: { ...f.config, enabled: false } });
    f.advance(24 * 3600000);
    assert.equal(await f.backup.tick(), null);
  } finally {
    await f.close();
  }
});
test("切换备份目标后立即重新计算到期，不沿用旧目标成功时间", async () => {
  const f = await fixture();
  try {
    await f.backup.save({ config: { ...f.config, enabled: true } });
    assert.equal((await f.backup.tick())!.ok, true);
    assert.equal(await f.backup.tick(), null);
    await f.backup.save({
      config: { ...f.config, enabled: true, url: f.url + "new-target/" },
    });
    assert.equal((await f.backup.tick())!.ok, true);
    assert.equal(f.files.size, 2);
  } finally {
    await f.close();
  }
});

test("运行互斥、执行中不可改配置、网络超时后释放锁", async () => {
  const f = await fixture();
  try {
    await f.backup.save({ config: f.config });
    f.setMode("wait");
    const running = f.backup.run();
    await assert.rejects(f.backup.run(), /正在执行/);
    await assert.rejects(f.backup.save({ config: f.config }), /正在执行/);
    const r = await running;
    assert.equal(r.ok, false);
    assert.equal(f.backup.state().busy, false);
    f.release();
  } finally {
    await f.close();
  }
});
test("拒绝不安全URL与目标；认证只加密存储、留空保持、变更账户清空、清除密码", async () => {
  const f = await fixture();
  try {
    const strict = new RemoteBackup(f.dir, (p) => f.store.bundle(p), secrets);
    await assert.rejects(strict.save({ config: f.config }), /HTTPS/);
    for (const url of [
      "https://user:pass@example.com/dav/",
      "https://example.com/?token=secret",
      "https://example.com/#x",
    ]) {
      await assert.rejects(
        strict.save({ config: { ...f.config, url } }),
        /地址不能包含/,
      );
    }
    await f.backup.save({ config: f.config, password: "private-secret" });
    assert.equal(
      JSON.stringify(f.backup.state()).includes("private-secret"),
      false,
    );
    assert.equal(
      readFileSync(join(f.dir, "remote-backup.json"), "utf8").includes(
        "private-secret",
      ),
      false,
    );
    await f.backup.save({ config: f.config });
    assert.equal(f.backup.state().hasPassword, true);
    await f.backup.save({ config: { ...f.config, username: "other" } });
    assert.equal(f.backup.state().hasPassword, false);
    await f.backup.save({ config: f.config, password: "again" });
    await f.backup.save({ config: f.config, clearPassword: true });
    assert.equal(f.backup.state().hasPassword, false);
    const unavailable = new RemoteBackup(
      f.dir,
      (p) => f.store.bundle(p),
      {
        ...secrets,
        encrypt: async () => {
          throw new Error("system-failure");
        },
      },
      { allowLoopbackHTTP: true },
    );
    await assert.rejects(
      unavailable.save({ config: f.config, password: "secret" }),
      /钥匙串不可用/,
    );
  } finally {
    await f.close();
  }
});
test("本地仅保留20个自有归档和20条记录，用户文件不删除", async () => {
  const f = await fixture();
  try {
    await f.backup.save({ config: f.config });
    for (let i = 0; i < 22; i++) {
      f.advance(1000);
      assert.equal((await f.backup.run()).ok, true);
    }
    const folder = join(f.dir, "backups/remote-outbox");
    writeFileSync(join(folder, "user.localflow"), "keep");
    await f.backup.run();
    assert.equal(readdirSync(folder).length, 21);
    assert.equal(f.backup.state().records.length, 20);
    assert.equal(f.files.size, 23);
  } finally {
    await f.close();
  }
});

test("待解锁时多次后台检查不访问钥匙串，显式取消不重试；解锁后复用并保留退避", async () => {
  const f = await fixture();
  try {
    await f.backup.save({
      config: { ...f.config, enabled: true },
      password: "session-only-password",
    });
    let calls = 0,
      denied = true;
    const session = new SessionSecrets({
      ...secrets,
      decrypt: async (value) => {
        calls++;
        if (denied) throw new Error("OS_DENIED_SECRET_DETAIL");
        return secrets.decrypt(value);
      },
    });
    let now = Date.now();
    const backup = new RemoteBackup(f.dir, (p) => f.store.bundle(p), session, {
      allowLoopbackHTTP: true,
      now: () => now,
    });
    assert.equal(backup.state().authorizationRequired, true);
    assert.equal(backup.state().nextDue, null);
    for (let i = 0; i < 3; i++) assert.equal(await backup.tick(), null);
    assert.equal(calls, 0);
    assert.equal(f.requests.length, 0);
    await assert.rejects(backup.unlock(), /未解锁/);
    assert.equal(backup.state().busy, false);
    now += 48 * 3600000;
    assert.equal(await backup.tick(), null);
    assert.equal(calls, 1);
    denied = false;
    const unlocked = await backup.unlock();
    assert.equal(unlocked.authorizationRequired, false);
    assert.equal(unlocked.busy, false);
    assert.equal(
      f.requests.length,
      0,
      "unlock alone never sends network requests",
    );
    assert.equal((await backup.tick())!.ok, true);
    assert.equal((await backup.run("test")).ok, true);
    assert.equal(calls, 2, "PUT, GET and DELETE reuse the current session");
    assert.equal(
      JSON.stringify(backup.state()).includes("session-only-password"),
      false,
    );
    assert.equal(JSON.stringify(backup.state()).includes("OS_DENIED"), false);
    const restarted = new RemoteBackup(
      f.dir,
      (p) => f.store.bundle(p),
      new SessionSecrets(secrets),
      { allowLoopbackHTTP: true, now: () => now + 48 * 3600000 },
    );
    assert.equal(restarted.state().authorizationRequired, true);
    assert.equal(await restarted.tick(), null);
    await backup.save({
      config: { ...f.config, enabled: true },
      clearPassword: true,
    });
    assert.equal(backup.state().hasPassword, false);
    assert.equal(backup.state().authorizationRequired, false);
  } finally {
    await f.close();
  }
});
