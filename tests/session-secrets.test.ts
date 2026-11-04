import test from "node:test";
import assert from "node:assert/strict";
import { SessionSecrets } from "../src/desktop/session-secrets";

test("session secrets stay locked until explicit encrypt/decrypt and cache by ciphertext bytes", async () => {
  let decryptCalls = 0,
    encryptCalls = 0;
  const encrypted = Buffer.from("cipher-v1");
  const secrets = new SessionSecrets({
    encrypt: async () => {
      encryptCalls++;
      return encrypted;
    },
    decrypt: async (cipher: Buffer) => {
      decryptCalls++;
      assert.deepEqual(cipher, encrypted);
      return "private-value";
    },
  });
  assert.equal(secrets.isUnlocked(encrypted), false);
  assert.equal(secrets.isUnlocked(Buffer.from(encrypted)), false);
  assert.equal(decryptCalls, 0);
  assert.equal(encryptCalls, 0);
  assert.equal(await secrets.decrypt(encrypted), "private-value");
  assert.equal(secrets.isUnlocked(Buffer.from(encrypted)), true);
  assert.equal(await secrets.decrypt(Buffer.from(encrypted)), "private-value");
  assert.equal(decryptCalls, 1);
  assert.equal(secrets.isUnlocked(Buffer.from("other-cipher")), false);
});

test("newly encrypted values unlock immediately without a second backend decrypt", async () => {
  let serial = 0,
    decryptCalls = 0;
  const secrets = new SessionSecrets({
    encrypt: async () => Buffer.from(`cipher-${++serial}`),
    decrypt: async () => {
      decryptCalls++;
      throw new Error("unexpected backend decrypt");
    },
  });
  const first = await secrets.encrypt("same-private-value");
  const second = await secrets.encrypt("same-private-value");
  assert.notDeepEqual(first, second);
  for (const cipher of [first, second]) {
    assert.equal(secrets.isUnlocked(cipher), true);
    assert.equal(
      await secrets.decrypt(Buffer.from(cipher)),
      "same-private-value",
    );
  }
  assert.equal(decryptCalls, 0);
});

test("denied decrypt is not cached and a later explicit retry may succeed", async () => {
  let attempts = 0;
  const cipher = Buffer.from("denied-then-allowed");
  const secrets = new SessionSecrets({
    encrypt: async () => {
      throw new Error("unused");
    },
    decrypt: async () => {
      attempts++;
      if (attempts === 1) throw new Error("authorization denied");
      return "authorized-value";
    },
  });
  await assert.rejects(secrets.decrypt(cipher), /authorization denied/);
  assert.equal(secrets.isUnlocked(cipher), false);
  assert.equal(await secrets.decrypt(cipher), "authorized-value");
  assert.equal(await secrets.decrypt(Buffer.from(cipher)), "authorized-value");
  assert.equal(attempts, 2);
});

test("failed encryption never grants authorization", async () => {
  let decryptCalls = 0;
  const cipher = Buffer.from("hypothetical-cipher");
  const secrets = new SessionSecrets({
    encrypt: async () => {
      throw new Error("keychain locked");
    },
    decrypt: async () => {
      decryptCalls++;
      return "unused";
    },
  });
  await assert.rejects(secrets.encrypt("private-input"), /keychain locked/);
  assert.equal(secrets.isUnlocked(cipher), false);
  assert.equal(decryptCalls, 0);
});

test("empty decrypted strings are cached and authorization does not depend on truthiness", async () => {
  let calls = 0;
  const cipher = Buffer.from("empty-value-cipher");
  const secrets = new SessionSecrets({
    encrypt: async () => cipher,
    decrypt: async () => {
      calls++;
      return "";
    },
  });
  assert.equal(await secrets.decrypt(cipher), "");
  assert.equal(secrets.isUnlocked(cipher), true);
  assert.equal(await secrets.decrypt(Buffer.from(cipher)), "");
  assert.equal(calls, 1);
});

test("a new session cannot inherit another instance's cached credentials", async () => {
  let calls = 0;
  const cipher = Buffer.from("session-cipher");
  const backend = {
    encrypt: async () => cipher,
    decrypt: async () => {
      calls++;
      return "session-private-value";
    },
  };
  const first = new SessionSecrets(backend);
  await first.decrypt(cipher);
  const next = new SessionSecrets(backend);
  assert.equal(next.isUnlocked(cipher), false);
  await next.decrypt(cipher);
  assert.equal(calls, 2);
  assert.equal(first.isUnlocked(cipher), true);
});

test("credential cache stays bounded and an evicted ciphertext requires explicit decryption again", async () => {
  let calls = 0;
  const secrets = new SessionSecrets({
    encrypt: async (value: string) => Buffer.from(`cipher:${value}`),
    decrypt: async (cipher: Buffer) => {
      calls++;
      return cipher.toString().slice(7);
    },
  });
  const ciphers = [];
  for (let i = 0; i < 7; i++) ciphers.push(await secrets.encrypt(`value-${i}`));
  assert.equal(
    ciphers.filter((cipher) => secrets.isUnlocked(cipher)).length,
    4,
  );
  assert.equal(secrets.isUnlocked(ciphers.at(-1)!), true);
  const evicted = ciphers.find((cipher) => !secrets.isUnlocked(cipher))!;
  assert.equal(await secrets.decrypt(evicted), evicted.toString().slice(7));
  assert.equal(calls, 1);
  assert.equal(secrets.isUnlocked(evicted), true);
  assert.ok(ciphers.filter((cipher) => secrets.isUnlocked(cipher)).length <= 4);
});

test("ordinary serialization never exposes cached plaintext credentials", async () => {
  const privateValue = "unique-private-credential-for-serialization-check";
  const cipher = Buffer.from("serialization-cipher");
  const secrets = new SessionSecrets({
    encrypt: async () => cipher,
    decrypt: async () => privateValue,
  });
  await secrets.decrypt(cipher);
  const json = JSON.stringify(secrets);
  assert.equal(json.includes(privateValue), false);
  assert.equal(secrets.isUnlocked(cipher), true);
});
