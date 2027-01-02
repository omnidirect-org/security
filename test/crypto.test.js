// crypto.js 单元测试：签名、校验、过期与畸形输入。
// Unit tests for crypto.js: signing, verification, expiry, and malformed inputs.

import test from "node:test";
import assert from "node:assert/strict";
import {
  createConfirmToken,
  verifyConfirmToken,
  verifyConfirmTokenDetailed,
} from "../lib/crypto.js";

const SECRET = "test-hmac-secret-for-unit-tests";
const NOW = 1_800_000_000;

test("createConfirmToken round-trips through verifyConfirmToken", async () => {
  const exp = NOW + 3600;
  const token = await createConfirmToken(
    { email: "researcher@example.com", topics: ["security", "maintenance"], exp },
    SECRET
  );

  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const payload = await verifyConfirmToken(token, SECRET, NOW);
  assert.deepEqual(payload, {
    email: "researcher@example.com",
    topics: ["security", "maintenance"],
    exp,
  });
});

test("verifyConfirmToken rejects a tampered payload", async () => {
  const exp = NOW + 3600;
  const token = await createConfirmToken(
    { email: "researcher@example.com", topics: ["security"], exp },
    SECRET
  );
  const [payloadPart, signaturePart] = token.split(".");

  const decoded = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  decoded.email = "attacker@example.com";
  const tamperedPayload = Buffer.from(JSON.stringify(decoded), "utf8").toString("base64url");
  const tamperedToken = `${tamperedPayload}.${signaturePart}`;

  assert.notEqual(tamperedPayload, payloadPart);
  assert.equal(await verifyConfirmToken(tamperedToken, SECRET, NOW), null);
  const detailed = await verifyConfirmTokenDetailed(tamperedToken, SECRET, NOW);
  assert.equal(detailed.valid, false);
  assert.equal(detailed.reason, "invalid");
});

test("verifyConfirmToken rejects a tampered signature", async () => {
  const exp = NOW + 3600;
  const token = await createConfirmToken(
    { email: "researcher@example.com", topics: ["security"], exp },
    SECRET
  );
  const [payloadPart, signaturePart] = token.split(".");
  const replacement = signaturePart.endsWith("A") ? "B" : "A";
  const tamperedSignature = signaturePart.slice(0, -1) + replacement;

  assert.notEqual(tamperedSignature, signaturePart);
  assert.equal(await verifyConfirmToken(`${payloadPart}.${tamperedSignature}`, SECRET, NOW), null);
});

test("verifyConfirmToken rejects an expired token", async () => {
  const token = await createConfirmToken(
    { email: "researcher@example.com", topics: ["maintenance"], exp: NOW - 1 },
    SECRET
  );
  assert.equal(await verifyConfirmToken(token, SECRET, NOW), null);

  const boundaryToken = await createConfirmToken(
    { email: "researcher@example.com", topics: ["maintenance"], exp: NOW },
    SECRET
  );
  assert.equal(await verifyConfirmToken(boundaryToken, SECRET, NOW), null);

  const detailed = await verifyConfirmTokenDetailed(token, SECRET, NOW);
  assert.equal(detailed.valid, false);
  assert.equal(detailed.reason, "expired");
});

test("verifyConfirmToken rejects malformed tokens", async () => {
  const exp = NOW + 3600;
  const valid = await createConfirmToken(
    { email: "researcher@example.com", topics: ["security"], exp },
    SECRET
  );
  const [payloadPart, signaturePart] = valid.split(".");

  const malformed = [
    "",
    "not-a-token",
    "one.two.three",
    `${payloadPart}.`,
    `.${signaturePart}`,
    `${payloadPart}.${signaturePart}.extra`,
    `${payloadPart}.not*base64`,
    "!!!.???",
    `${payloadPart}.${signaturePart.slice(0, -2)}`,
    `${payloadPart}.${signaturePart}AAAA`,
  ];

  for (const token of malformed) {
    assert.equal(await verifyConfirmToken(token, SECRET, NOW), null, `token: ${token}`);
  }
  assert.equal(await verifyConfirmToken(valid, "wrong-secret", NOW), null);
});

test("createConfirmToken rejects invalid inputs", async () => {
  await assert.rejects(
    () => createConfirmToken({ email: "not-an-email", topics: ["security"], exp: NOW + 60 }, SECRET),
    /Invalid email/
  );
  await assert.rejects(
    () => createConfirmToken({ email: "a@example.com", topics: ["unknown"], exp: NOW + 60 }, SECRET),
    /Invalid topics/
  );
  await assert.rejects(
    () => createConfirmToken({ email: "a@example.com", topics: ["security"], exp: 0 }, SECRET),
    /Invalid expiration/
  );
  await assert.rejects(
    () => createConfirmToken({ email: "a@example.com", topics: ["security"], exp: NOW + 60 }, ""),
    /CONFIRM_HMAC_SECRET/
  );
});
