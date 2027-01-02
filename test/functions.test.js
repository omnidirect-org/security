// API 处理函数集成测试：订阅与确认处理器。
// Integration tests for API handlers: subscribe and confirm handlers.

import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/subscribe.js";
import { onRequestGet } from "../functions/api/confirm.js";
import { createConfirmToken, verifyConfirmToken } from "../lib/crypto.js";

const SECRET = "functions-test-hmac-secret";
const BASE_ENV = {
  RESEND_API_KEY: "re_test_key",
  TURNSTILE_SECRET_KEY: "turnstile_test_secret",
  CONFIRM_HMAC_SECRET: SECRET,
  TURNSTILE_EXPECTED_HOSTNAME: "security.ofqfw.org",
  PUBLIC_BASE_URL: "https://security.ofqfw.org",
  RESEND_SEGMENT_ID: "segment-123",
  RESEND_TOPIC_SECURITY_ID: "topic-security",
  RESEND_TOPIC_MAINTENANCE_ID: "topic-maintenance",
};

function subscribeRequest(body) {
  return new Request("https://security.ofqfw.org/api/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function withFetch(stub, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test("subscribe fails fast with 500 and generic message when secrets are missing", async () => {
  const response = await onRequestPost({
    request: subscribeRequest({ email: "user@example.com", topics: ["security"] }),
    env: { RESEND_API_KEY: "re_test_key" },
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const data = await response.json();
  assert.equal(data.ok, false);
  assert.equal(data.code, "not_configured");
  assert.equal(JSON.stringify(data).includes("TURNSTILE_SECRET_KEY"), false);
  assert.equal(JSON.stringify(data).includes("CONFIRM_HMAC_SECRET"), false);
});

test("subscribe rejects invalid email, invalid topics, and malformed JSON", async () => {
  const badEmail = await onRequestPost({
    request: subscribeRequest({ email: "bad\r\n@example.com", topics: ["security"] }),
    env: BASE_ENV,
  });
  assert.equal(badEmail.status, 400);
  assert.equal((await badEmail.json()).code, "invalid_email");

  const badTopics = await onRequestPost({
    request: subscribeRequest({ email: "user@example.com", topics: ["unknown"] }),
    env: BASE_ENV,
  });
  assert.equal(badTopics.status, 400);
  assert.equal((await badTopics.json()).code, "invalid_topics");

  const badJson = await onRequestPost({
    request: new Request("https://security.ofqfw.org/api/subscribe", { method: "POST", body: "{" }),
    env: BASE_ENV,
  });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).code, "invalid_request");
});

test("subscribe returns 429 when the email rate limit is active", async () => {
  const env = {
    ...BASE_ENV,
    RATE_LIMIT_KV: {
      async get() {
        return "1";
      },
      async put() {},
    },
  };
  const stub = async () =>
    new Response(JSON.stringify({ success: true, hostname: "security.ofqfw.org" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  await withFetch(stub, async () => {
    const response = await onRequestPost({
      request: subscribeRequest({
        email: "user@example.com",
        topics: ["security"],
        turnstileToken: "token",
      }),
      env,
    });
    assert.equal(response.status, 429);
    assert.equal((await response.json()).code, "rate_limited");
  });
});

test("subscribe rejects failed Turnstile verification without consuming rate limit", async () => {
  const calls = [];
  let kvWrites = 0;
  const env = {
    ...BASE_ENV,
    RATE_LIMIT_KV: {
      async get() {
        return null;
      },
      async put() {
        kvWrites += 1;
      },
    },
  };
  const stub = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify({ success: false, hostname: "security.ofqfw.org" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  await withFetch(stub, async () => {
    const response = await onRequestPost({
      request: subscribeRequest({
        email: "user@example.com",
        topics: ["security"],
        turnstileToken: "bad-token",
      }),
      env,
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "verification_failed");
  });
  assert.deepEqual(calls, ["https://challenges.cloudflare.com/turnstile/v0/siteverify"]);
  assert.equal(kvWrites, 0);
});

test("subscribe succeeds, verifies Turnstile hostname, and emails a 24-hour token", async () => {
  const calls = [];
  const stub = async (url, init) => {
    calls.push({ url, init });
    if (url.includes("challenges.cloudflare.com")) {
      return new Response(JSON.stringify({ success: true, hostname: "security.ofqfw.org" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ id: "email-1" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  await withFetch(stub, async () => {
    const response = await onRequestPost({
      request: subscribeRequest({
        email: "User@Example.com",
        topics: ["maintenance", "security", "security"],
        turnstileToken: "good-token",
      }),
      env: BASE_ENV,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.match(data.message, /24 hours/);
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.equal(calls[1].url, "https://api.resend.com/emails");
  const emailPayload = JSON.parse(calls[1].init.body);
  assert.equal(emailPayload.from, "Omnidirectional Security <no-reply@notices.ofqfw.org>");
  assert.equal(emailPayload.reply_to, "security@ofqfw.org");
  assert.deepEqual(emailPayload.to, ["user@example.com"]);
  const linkMatch = emailPayload.text.match(/https:\/\/security\.ofqfw\.org\/api\/confirm\?token=([A-Za-z0-9_.-]+)/);
  assert.ok(linkMatch, "confirmation link should be present in email text");
  const token = decodeURIComponent(linkMatch[1]);
  const payload = await verifyConfirmToken(token, SECRET, Math.floor(Date.now() / 1000));
  assert.deepEqual(payload.topics, ["security", "maintenance"]);
  assert.equal(payload.email, "user@example.com");
  assert.ok(payload.exp > Math.floor(Date.now() / 1000) + 23 * 3600);
});

test("confirm returns 500 page when secrets are missing", async () => {
  const response = await onRequestGet({
    request: new Request("https://security.ofqfw.org/api/confirm?token=abc"),
    env: {},
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  const html = await response.text();
  assert.ok(html.includes("Subscription service is not configured"));
  assert.ok(html.includes("订阅服务尚未配置"));
});

test("confirm renders invalid and expired bilingual result pages", async () => {
  const invalid = await onRequestGet({
    request: new Request("https://security.ofqfw.org/api/confirm?token=invalid"),
    env: BASE_ENV,
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.headers.get("Cache-Control"), "no-store");
  assert.equal(invalid.headers.get("Referrer-Policy"), "no-referrer");
  const invalidHtml = await invalid.text();
  assert.ok(invalidHtml.includes("Invalid confirmation link"));
  assert.ok(invalidHtml.includes("无效的确认链接"));

  const expiredToken = await createConfirmToken(
    { email: "user@example.com", topics: ["security"], exp: Math.floor(Date.now() / 1000) - 10 },
    SECRET
  );
  const expired = await onRequestGet({
    request: new Request(`https://security.ofqfw.org/api/confirm?token=${encodeURIComponent(expiredToken)}`),
    env: BASE_ENV,
  });
  assert.equal(expired.status, 410);
  const expiredHtml = await expired.text();
  assert.ok(expiredHtml.includes("Confirmation link expired"));
  assert.ok(expiredHtml.includes("确认链接已过期"));
});

test("confirm upserts the contact and renders the success page", async () => {
  const token = await createConfirmToken(
    { email: "user@example.com", topics: ["security", "maintenance"], exp: Math.floor(Date.now() / 1000) + 3600 },
    SECRET
  );
  const calls = [];
  const stub = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ id: "contact-1" }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };

  let response;
  await withFetch(stub, async () => {
    response = await onRequestGet({
      request: new Request(`https://security.ofqfw.org/api/confirm?token=${encodeURIComponent(token)}`),
      env: BASE_ENV,
    });
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  const html = await response.text();
  assert.ok(html.includes("Subscription confirmed"));
  assert.ok(html.includes("订阅已确认"));
  assert.ok(html.includes("Security Advisories"));
  assert.ok(html.includes("安全通告"));
  assert.ok(html.includes("Service Maintenance"));
  assert.ok(html.includes("服务维护"));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/contacts");
  assert.equal(calls[0].init.method, "POST");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.email, "user@example.com");
  assert.equal(body.unsubscribed, false);
  assert.deepEqual(body.segments, [{ id: "segment-123" }]);
  assert.deepEqual(body.topics, [
    { id: "topic-security", subscription: "opt_in" },
    { id: "topic-maintenance", subscription: "opt_in" },
  ]);
});

test("confirm renders a generic 502 page when Resend fails", async () => {
  const token = await createConfirmToken(
    { email: "user@example.com", topics: ["security"], exp: Math.floor(Date.now() / 1000) + 3600 },
    SECRET
  );
  const stub = async () =>
    new Response(JSON.stringify({ message: "upstream error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });

  let response;
  await withFetch(stub, async () => {
    response = await onRequestGet({
      request: new Request(`https://security.ofqfw.org/api/confirm?token=${encodeURIComponent(token)}`),
      env: BASE_ENV,
    });
  });
  assert.equal(response.status, 502);
  const html = await response.text();
  assert.ok(html.includes("Subscription could not be completed"));
  assert.equal(html.includes("upstream error"), false);
});
