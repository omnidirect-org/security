// 原生 Node 服务器单元测试：内存 KV、订阅 API 与静态托管。
// Unit tests for the native Node server: memory KV, subscribe flow, and static hosting.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createAppServer, createMemoryTtlKv } from "../server.mjs";

const SECRET = "server-test-hmac-secret";
const tempDirs = [];

async function makeTempDir(label) {
  const dir = await mkdtemp(path.join(os.tmpdir(), `ofqfw-security-${label}-`));
  tempDirs.push(dir);
  return dir;
}

after(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function withServer(options, run) {
  const server = createAppServer(options);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await run(baseUrl, server);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("createMemoryTtlKv expires entries and supports one-time claims", async () => {
  const clock = { value: 1_800_000_000_000 };
  const kv = createMemoryTtlKv({ now: () => clock.value });

  await kv.put("alpha", "1", { expirationTtl: 10 });
  assert.equal(await kv.get("alpha"), "1");
  assert.equal(await kv.get("missing"), null);

  assert.equal(await kv.claim("claim-key", 5), true);
  assert.equal(await kv.claim("claim-key", 5), false);
  assert.equal(await kv.get("claim-key"), "1");

  clock.value += 10_000;
  assert.equal(await kv.get("alpha"), null);
  assert.equal(await kv.get("claim-key"), null);
  assert.equal(await kv.claim("claim-key", 5), true);
});

test("server serves healthz, subscribe flow with Turnstile, and static files safely", async () => {
  const distDir = await makeTempDir("dist");
  await writeFile(path.join(distDir, "index.html"), "<!DOCTYPE html><title>Portal</title>", "utf8");
  await writeFile(path.join(distDir, "styles.css"), "body{color:red}", "utf8");
  await writeFile(path.join(distDir, "404.html"), "<h1>Custom Not Found</h1>", "utf8");
  await mkdir(path.join(distDir, "advisories", "GHSA-test"), { recursive: true });
  await writeFile(
    path.join(distDir, "advisories", "GHSA-test", "index.html"),
    "<h1>Advisory</h1>",
    "utf8"
  );
  await mkdir(path.join(distDir, ".well-known"), { recursive: true });
  await writeFile(path.join(distDir, ".well-known", "security.txt"), "Contact: mailto:security@ofqfw.org\n", "utf8");

  const env = {
    RESEND_API_KEY: "re_test_key",
    TURNSTILE_SECRET_KEY: "turnstile_test_secret",
    TURNSTILE_EXPECTED_HOSTNAME: "security.ofqfw.org",
    CONFIRM_HMAC_SECRET: SECRET,
    PUBLIC_BASE_URL: "https://security.ofqfw.org",
    RESEND_SEGMENT_ID: "segment-123",
    RESEND_TOPIC_SECURITY_ID: "topic-security",
    RESEND_TOPIC_MAINTENANCE_ID: "topic-maintenance",
  };

  const originalFetch = globalThis.fetch;
  const resendCalls = [];
  const turnstileCalls = [];
  globalThis.fetch = async (url, init) => {
    const value = String(url);
    if (value.startsWith("https://api.resend.com/")) {
      resendCalls.push({ url: value, init });
      return new Response(JSON.stringify({ id: "email-server-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (value.startsWith("https://challenges.cloudflare.com/")) {
      turnstileCalls.push({ url: value, init });
      const body = new URLSearchParams(String(init?.body || ""));
      const response = body.get("response");
      const ok = response === "good-token";
      return new Response(
        JSON.stringify({ success: ok, hostname: ok ? "security.ofqfw.org" : "wrong.example" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return originalFetch(url, init);
  };

  try {
    await withServer({ env, source: {}, distDir }, async (baseUrl) => {
      const health = await fetch(`${baseUrl}/healthz`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get("cache-control"), "no-store");
      assert.deepEqual(await health.json(), { status: "ok" });

      const unknown = await fetch(`${baseUrl}/api/unknown`);
      assert.equal(unknown.status, 404);

      const subscribe = await fetch(`${baseUrl}/api/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "User@Example.com",
          topics: ["security"],
          turnstileToken: "good-token",
        }),
      });
      assert.equal(subscribe.status, 200);
      assert.equal((await subscribe.json()).ok, true);
      assert.equal(resendCalls.length, 1);
      assert.equal(resendCalls[0].url, "https://api.resend.com/emails");
      assert.equal(turnstileCalls.length, 1);
      assert.equal(turnstileCalls[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");

      const badVerify = await fetch(`${baseUrl}/api/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "other@example.com",
          topics: ["security"],
          turnstileToken: "bad-token",
        }),
      });
      assert.equal(badVerify.status, 400);
      assert.equal((await badVerify.json()).code, "verification_failed");

      const home = await fetch(`${baseUrl}/`);
      assert.equal(home.status, 200);
      assert.match(home.headers.get("content-type"), /^text\/html/);
      assert.match(await home.text(), /Portal/);

      const css = await fetch(`${baseUrl}/styles.css`);
      assert.equal(css.status, 200);
      assert.match(css.headers.get("content-type"), /^text\/css/);

      const detail = await fetch(`${baseUrl}/advisories/GHSA-test/`);
      assert.equal(detail.status, 200);
      assert.match(await detail.text(), /Advisory/);

      const securityTxt = await fetch(`${baseUrl}/.well-known/security.txt`);
      assert.equal(securityTxt.status, 200);
      assert.match(securityTxt.headers.get("content-type"), /^text\/plain/);

      const missing = await fetch(`${baseUrl}/does-not-exist`);
      assert.equal(missing.status, 404);
      assert.match(missing.headers.get("content-type"), /^text\/html/);
      assert.match(await missing.text(), /Custom Not Found/);

      const traversal = await fetch(`${baseUrl}/..%2F..%2Fpackage.json`);
      assert.equal(traversal.status, 404);

      const confirm = await fetch(`${baseUrl}/api/confirm?token=invalid`);
      assert.equal(confirm.status, 400);
      assert.match(await confirm.text(), /Invalid confirmation link/);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("server 404 falls back to plain response when 404.html is absent", async () => {
  const distDir = await makeTempDir("empty-dist");
  await withServer({ env: { CONFIRM_HMAC_SECRET: SECRET }, source: {}, distDir }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/missing`);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "Not Found");
  });
});
