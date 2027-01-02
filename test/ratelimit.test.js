// ratelimit.js 单元测试：邮箱冷却、IP 小时配额与缺失 KV 行为。
// Unit tests for ratelimit.js: email cooldown, hourly IP cap, and missing KV behavior.

import test from "node:test";
import assert from "node:assert/strict";
import { checkRateLimit } from "../lib/ratelimit.js";

const NOW = 1_800_000_000_000;

function createFakeKV() {
  const store = new Map();
  const puts = [];
  return {
    store,
    puts,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value, options) {
      store.set(key, value);
      puts.push({ key, value, options });
    },
  };
}

test("checkRateLimit blocks a second request for the same email within 10 minutes", async () => {
  const kv = createFakeKV();
  const env = { RATE_LIMIT_KV: kv };

  const first = await checkRateLimit(env, {
    email: "User@Example.com",
    ip: "198.51.100.1",
    now: NOW,
  });
  assert.deepEqual(first, { allowed: true });

  const second = await checkRateLimit(env, {
    email: "user@example.com",
    ip: "198.51.100.1",
    now: NOW + 60_000,
  });
  assert.equal(second.allowed, false);
  assert.equal(second.status, 429);
  assert.equal(second.reason, "email");

  const emailPuts = kv.puts.filter((entry) => entry.key.startsWith("rl:email:"));
  assert.equal(emailPuts.length, 1);
  assert.match(emailPuts[0].key, /^rl:email:[0-9a-f]{64}$/);
  assert.equal(emailPuts[0].key.includes("user@example.com"), false);
  assert.equal(emailPuts[0].options.expirationTtl, 600);
});

test("checkRateLimit allows different emails within the cooldown window", async () => {
  const kv = createFakeKV();
  const env = { RATE_LIMIT_KV: kv };

  const first = await checkRateLimit(env, { email: "one@example.com", ip: "203.0.113.5", now: NOW });
  const second = await checkRateLimit(env, {
    email: "two@example.com",
    ip: "203.0.113.5",
    now: NOW + 1_000,
  });
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
});

test("checkRateLimit blocks the 11th request per IP within one hour", async () => {
  const kv = createFakeKV();
  const env = { RATE_LIMIT_KV: kv };
  const ip = "203.0.113.9";

  for (let i = 0; i < 10; i += 1) {
    const result = await checkRateLimit(env, {
      email: `user${i}@example.com`,
      ip,
      now: NOW + i * 1000,
    });
    assert.equal(result.allowed, true, `request ${i + 1} should pass`);
  }

  const blocked = await checkRateLimit(env, {
    email: "user10@example.com",
    ip,
    now: NOW + 20_000,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.reason, "ip");

  const hourBucket = Math.floor(Math.floor(NOW / 1000) / 3600);
  const ipPuts = kv.puts.filter((entry) => entry.key.startsWith("rl:ip:"));
  assert.equal(ipPuts.length, 10);
  assert.match(ipPuts[0].key, new RegExp(`^rl:ip:[0-9a-f]{64}:${hourBucket}$`));
  assert.equal(ipPuts[0].key.includes(ip), false);
  assert.equal(ipPuts[9].value, "10");
  assert.equal(ipPuts[9].options.expirationTtl, 3600);

  // 被拒绝的第 11 个请求不写入邮箱冷却键。
  // The rejected 11th request does not write an email cooldown key.
  const emailPuts = kv.puts.filter((entry) => entry.key.startsWith("rl:email:"));
  assert.equal(emailPuts.length, 10);
});

test("checkRateLimit uses a fresh IP counter in the next hour bucket", async () => {
  const kv = createFakeKV();
  const env = { RATE_LIMIT_KV: kv };
  const ip = "203.0.113.20";

  for (let i = 0; i < 10; i += 1) {
    await checkRateLimit(env, { email: `a${i}@example.com`, ip, now: NOW });
  }
  const blocked = await checkRateLimit(env, { email: "a10@example.com", ip, now: NOW });
  assert.equal(blocked.reason, "ip");

  const nextHour = await checkRateLimit(env, {
    email: "b0@example.com",
    ip,
    now: NOW + 3_600_000,
  });
  assert.equal(nextHour.allowed, true);
});

test("checkRateLimit fails open only when KV binding is explicitly absent", async () => {
  for (const env of [undefined, {}, { RATE_LIMIT_KV: null }, { RATE_LIMIT_KV: undefined }]) {
    const result = await checkRateLimit(env, { email: "user@example.com", ip: "203.0.113.1", now: NOW });
    assert.equal(result.allowed, true);
  }
});

test("checkRateLimit skips IP limiting when IP is absent", async () => {
  const kv = createFakeKV();
  const env = { RATE_LIMIT_KV: kv };

  for (let i = 0; i < 12; i += 1) {
    const result = await checkRateLimit(env, { email: `noip${i}@example.com`, now: NOW });
    assert.equal(result.allowed, true);
  }
  const ipKeys = kv.puts.filter((entry) => entry.key.startsWith("rl:ip:"));
  assert.equal(ipKeys.length, 0);
});

test("checkRateLimit propagates KV errors instead of failing open", async () => {
  const env = {
    RATE_LIMIT_KV: {
      async get() {
        throw new Error("KV unavailable");
      },
      async put() {},
    },
  };
  await assert.rejects(
    () => checkRateLimit(env, { email: "user@example.com", ip: "203.0.113.1", now: NOW }),
    /KV unavailable/
  );
});
