// resend.js 单元测试：联系人创建/回退更新与确认邮件载荷。
// Unit tests for resend.js: contact create/fallback update and confirmation email payload.

import test from "node:test";
import assert from "node:assert/strict";
import { sendConfirmationEmail, upsertSubscriber } from "../lib/resend.js";

const ENV = {
  RESEND_API_KEY: "re_test_key",
  RESEND_SEGMENT_ID: "segment-123",
  RESEND_TOPIC_SECURITY_ID: "topic-security",
  RESEND_TOPIC_MAINTENANCE_ID: "topic-maintenance",
};

function queueFetch(responses) {
  const calls = [];
  let index = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (next.throwError) {
      throw new Error("network down");
    }
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
    };
  };
  return { fetchImpl, calls };
}

function parseBody(call) {
  return JSON.parse(call.init.body);
}

test("sendConfirmationEmail posts the expected Resend payload", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 200, body: { id: "email-1" } }]);
  const confirmUrl = "https://security.ofqfw.org/api/confirm?token=abc.def";
  const result = await sendConfirmationEmail(
    ENV,
    { email: "Subscriber+Unique@Example.com", topics: ["security", "maintenance"], confirmUrl },
    fetchImpl
  );

  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer re_test_key");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");

  const body = parseBody(calls[0]);
  assert.equal(body.from, "Omnidirectional Security <no-reply@notices.ofqfw.org>");
  assert.equal(body.reply_to, "security@ofqfw.org");
  assert.deepEqual(body.to, ["subscriber+unique@example.com"]);
  assert.ok(body.subject.length > 0);
  assert.ok(body.text.includes("Security Advisories"));
  assert.ok(body.text.includes("Service Maintenance"));
  assert.ok(body.text.includes(confirmUrl));
  assert.ok(body.text.includes("24 hours"));

  assert.ok(body.html.includes("Security Advisories"));
  assert.ok(body.html.includes("Service Maintenance"));
  assert.ok(body.html.includes('href="https://security.ofqfw.org/api/confirm?token=abc.def"'));

  // 邮件正文不回显订阅者邮箱原文。
  // Email copy does not echo the subscriber's raw email address.
  assert.equal(body.text.includes("subscriber+unique@example.com"), false);
  assert.equal(body.html.includes("subscriber+unique@example.com"), false);
  assert.equal(body.text.toLowerCase().includes("subscriber+unique"), false);
});

test("sendConfirmationEmail escapes confirmUrl in HTML", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 200, body: { id: "email-2" } }]);
  const confirmUrl = 'https://security.ofqfw.org/api/confirm?token=a&x="<b>';
  await sendConfirmationEmail(
    ENV,
    { email: "user@example.com", topics: ["security"], confirmUrl },
    fetchImpl
  );
  const body = parseBody(calls[0]);
  assert.equal(body.html.includes('href="https://security.ofqfw.org/api/confirm?token=a&amp;x=&quot;&lt;b&gt;"'), true);
  assert.equal(body.html.includes("<b>"), false);
});

test("sendConfirmationEmail honors configured from and reply_to", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 200, body: { id: "email-3" } }]);
  await sendConfirmationEmail(
    { ...ENV, CONFIRM_FROM: "Custom <custom@example.com>", CONFIRM_REPLY_TO: "reply@example.com" },
    { email: "user@example.com", topics: ["maintenance"], confirmUrl: "https://example.com/c" },
    fetchImpl
  );
  const body = parseBody(calls[0]);
  assert.equal(body.from, "Custom <custom@example.com>");
  assert.equal(body.reply_to, "reply@example.com");
});

test("upsertSubscriber creates a new contact with one POST /contacts call", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 201, body: { id: "contact-1" } }]);

  const result = await upsertSubscriber(
    ENV,
    { email: "new@example.com", topics: ["security"] },
    fetchImpl
  );

  assert.equal(result.ok, true);
  assert.equal(result.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/contacts");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer re_test_key");

  const body = parseBody(calls[0]);
  assert.deepEqual(body, {
    email: "new@example.com",
    unsubscribed: false,
    segments: [{ id: "segment-123" }],
    topics: [
      { id: "topic-security", subscription: "opt_in" },
      { id: "topic-maintenance", subscription: "opt_out" },
    ],
  });
});

test("upsertSubscriber sets opt_out for unselected topics on create", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 201, body: { id: "contact-2" } }]);
  await upsertSubscriber(ENV, { email: "maint@example.com", topics: ["maintenance"] }, fetchImpl);
  const body = parseBody(calls[0]);
  assert.deepEqual(body.topics, [
    { id: "topic-security", subscription: "opt_out" },
    { id: "topic-maintenance", subscription: "opt_in" },
  ]);
});

test("upsertSubscriber falls back to PATCH/POST/PATCH when contact exists (409)", async () => {
  const { fetchImpl, calls } = queueFetch([
    { status: 409, body: { message: "Contact already exists" } },
    { status: 200, body: { id: "contact-3" } },
    { status: 200, body: { id: "contact-3" } },
    { status: 200, body: { id: "contact-3" } },
  ]);

  const result = await upsertSubscriber(
    ENV,
    { email: "user+tag@example.com", topics: ["maintenance", "security"] },
    fetchImpl
  );

  assert.equal(result.ok, true);
  assert.equal(calls.length, 4);
  const encodedEmail = encodeURIComponent("user+tag@example.com");

  assert.equal(calls[0].url, "https://api.resend.com/contacts");
  assert.equal(calls[0].init.method, "POST");

  assert.equal(calls[1].url, `https://api.resend.com/contacts/${encodedEmail}`);
  assert.equal(calls[1].init.method, "PATCH");
  assert.deepEqual(parseBody(calls[1]), { unsubscribed: false });

  assert.equal(
    calls[2].url,
    `https://api.resend.com/contacts/${encodedEmail}/segments/segment-123`
  );
  assert.equal(calls[2].init.method, "POST");
  assert.equal(calls[2].init.body, undefined);

  assert.equal(calls[3].url, `https://api.resend.com/contacts/${encodedEmail}/topics`);
  assert.equal(calls[3].init.method, "PATCH");
  const topicsBody = parseBody(calls[3]);
  assert.equal(Array.isArray(topicsBody), true);
  assert.deepEqual(topicsBody, [
    { id: "topic-security", subscription: "opt_in" },
    { id: "topic-maintenance", subscription: "opt_in" },
  ]);
});

test("upsertSubscriber fallback triggers on 422 and already-exists messages", async () => {
  for (const first of [
    { status: 422, body: { message: "Unprocessable" } },
    { status: 400, body: { message: "Contact already exists" } },
  ]) {
    const { fetchImpl, calls } = queueFetch([
      first,
      { status: 200, body: {} },
      { status: 200, body: {} },
      { status: 200, body: {} },
    ]);
    const result = await upsertSubscriber(
      ENV,
      { email: "repeat@example.com", topics: ["security"] },
      fetchImpl
    );
    assert.equal(result.ok, true);
    assert.equal(calls.length, 4);
  }
});

test("upsertSubscriber stops when a fallback step fails", async () => {
  const { fetchImpl, calls } = queueFetch([
    { status: 409, body: { message: "Contact already exists" } },
    { status: 200, body: {} },
    { status: 500, body: { message: "segment error" } },
    { status: 200, body: {} },
  ]);
  const result = await upsertSubscriber(
    ENV,
    { email: "fail@example.com", topics: ["security"] },
    fetchImpl
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 500);
  assert.equal(calls.length, 3);
});

test("upsertSubscriber does not fall back on unrelated create errors", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 401, body: { message: "Invalid API key" } }]);
  const result = await upsertSubscriber(
    ENV,
    { email: "unauth@example.com", topics: ["security"] },
    fetchImpl
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(calls.length, 1);
});

test("upsertSubscriber rejects missing configuration", async () => {
  const { fetchImpl, calls } = queueFetch([{ status: 201, body: {} }]);
  await assert.rejects(
    () => upsertSubscriber({ RESEND_API_KEY: "re_test_key" }, { email: "a@example.com", topics: ["security"] }, fetchImpl),
    /segment and topic ids/
  );
  assert.equal(calls.length, 0);
});
