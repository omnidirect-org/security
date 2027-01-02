// validation.js 单元测试：邮箱与主题规范化边界。
// Unit tests for validation.js: email and topic normalization boundaries.

import test from "node:test";
import assert from "node:assert/strict";
import { normalizeEmail, normalizeTopics } from "../lib/validation.js";

test("normalizeEmail accepts and normalizes valid addresses", () => {
  assert.equal(normalizeEmail("  Researcher@Example.COM "), "researcher@example.com");
  assert.equal(normalizeEmail("user+tag@sub.example.org"), "user+tag@sub.example.org");
  assert.equal(normalizeEmail("first.last@example.co.uk"), "first.last@example.co.uk");
  assert.equal(normalizeEmail("a@b.cd"), "a@b.cd");
});

test("normalizeEmail rejects invalid addresses", () => {
  const invalid = [
    "",
    "   ",
    null,
    undefined,
    42,
    "plainaddress",
    "@example.com",
    "user@",
    "user@localhost",
    "user@.example.com",
    "user@example..com",
    "user@@example.com",
    "user name@example.com",
    ".user@example.com",
    "user.@example.com",
    "us..er@example.com",
    "user@-example.com",
    "user@example-.com",
    "user@example.com.",
  ];

  for (const value of invalid) {
    assert.equal(normalizeEmail(value), null, `input: ${String(value)}`);
  }
});

test("normalizeEmail rejects CRLF injection and control characters", () => {
  const payloads = [
    "user@example.com\r\nBcc: victim@example.com",
    "user@example.com\nBcc: victim@example.com",
    "user@example.com\rBcc: victim@example.com",
    "user\t@example.com",
    "user@example.com\u0000",
    "user@example.com\u007f",
  ];

  for (const payload of payloads) {
    assert.equal(normalizeEmail(payload), null, `payload: ${JSON.stringify(payload)}`);
  }
});

test("normalizeEmail rejects addresses longer than 320 characters", () => {
  const local = "a".repeat(64);
  const domain = `${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(60)}.${"f".repeat(30)}`;
  const overLong = `${local}@${domain}`;
  assert.ok(overLong.length > 320);
  assert.equal(normalizeEmail(overLong), null);

  const tooLongLocal = `${"a".repeat(65)}@example.com`;
  assert.equal(normalizeEmail(tooLongLocal), null);

  const exactBoundary = `${"a".repeat(64)}@${"b".repeat(50)}.${"c".repeat(50)}.${"d".repeat(50)}.${"e".repeat(50)}.${"f".repeat(50)}`;
  assert.equal(exactBoundary.length, 319);
  assert.equal(normalizeEmail(exactBoundary), exactBoundary);
});

test("normalizeTopics deduplicates and returns canonical order", () => {
  assert.deepEqual(normalizeTopics(["maintenance", "security"]), ["security", "maintenance"]);
  assert.deepEqual(normalizeTopics(["security", "security"]), ["security"]);
  assert.deepEqual(normalizeTopics(["maintenance", "maintenance", "security"]), [
    "security",
    "maintenance",
  ]);
  assert.deepEqual(normalizeTopics(["security"]), ["security"]);
});

test("normalizeTopics rejects empty, unknown, or non-string inputs", () => {
  const invalid = [
    null,
    undefined,
    "security",
    [],
    ["unknown"],
    ["security", "unknown"],
    ["security", 1],
    [""],
    {},
  ];

  for (const value of invalid) {
    assert.equal(normalizeTopics(value), null, `input: ${JSON.stringify(value)}`);
  }
});
