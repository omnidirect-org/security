// Resend REST API 客户端：确认邮件发送与联系人订阅写入。
// Resend REST API client: confirmation email delivery and contact subscription upsert.
// 直接调用 REST 端点，不依赖任何第三方 SDK。
// Calls REST endpoints directly without any third-party SDK.

import { normalizeEmail, normalizeTopics } from "./validation.js";

const RESEND_API_BASE = "https://api.resend.com";
const DEFAULT_CONFIRM_FROM = "Omnidirectional Security <no-reply@notices.ofqfw.org>";
const DEFAULT_CONFIRM_REPLY_TO = "security@ofqfw.org";
const CONFIRMATION_SUBJECT = "Confirm your Omnidirectional security notification subscription";

// 主题标识到人类可读名称的固定映射，绝不回显任意用户输入。
// Fixed map from topic ids to human-readable labels; raw user input is never echoed.
const TOPIC_LABELS = Object.freeze({
  security: "Security Advisories",
  maintenance: "Service Maintenance",
});

// escapeHtml 转义插入 HTML 文本或属性的特殊字符。
// escapeHtml escapes special characters inserted into HTML text or attributes.
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// buildConfirmationContent 生成不含用户原文的纯文本与精简 HTML 邮件。
// buildConfirmationContent builds plain-text and minimal HTML copy without echoing raw input.
function buildConfirmationContent(topics, confirmUrl) {
  const labels = topics.map((topic) => TOPIC_LABELS[topic]);
  const safeUrl = escapeHtml(confirmUrl);

  const text = [
    "Confirm your subscription to Omnidirectional security notifications.",
    "",
    "Selected topics:",
    ...labels.map((label) => `- ${label}`),
    "",
    "Confirm your subscription (the link is valid for 24 hours):",
    confirmUrl,
    "",
    "If you did not request this subscription, ignore this email.",
    "No changes will be made until the confirmation link is opened.",
    "",
  ].join("\n");

  const listItems = labels.map((label) => `<li>${escapeHtml(label)}</li>`).join("");
  const html = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    "<title>Confirm your subscription</title>",
    "</head>",
    '<body style="font-family: system-ui, sans-serif; line-height: 1.6; color: #1b1f24;">',
    "<p>Confirm your subscription to Omnidirectional security notifications.</p>",
    "<p>Selected topics:</p>",
    `<ul>${listItems}</ul>`,
    `<p><a href="${safeUrl}">Confirm your subscription</a> (the link is valid for 24 hours).</p>`,
    "<p>If you did not request this subscription, ignore this email. " +
      "No changes will be made until the confirmation link is opened.</p>",
    "</body>",
    "</html>",
    "",
  ].join("\n");

  return { text, html };
}

// resendRequest 发起一次 JSON REST 请求并返回统一结果结构。
// resendRequest performs one JSON REST call and returns a uniform result object.
async function resendRequest(env, fetchImpl, method, path, body) {
  const headers = {
    Authorization: `Bearer ${env.RESEND_API_KEY}`,
    Accept: "application/json",
  };
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetchImpl(`${RESEND_API_BASE}${path}`, init);
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null, networkError: true };
  }
}

// isAlreadyExists 判断创建联系人响应是否表示邮箱已存在。
// isAlreadyExists detects whether the create-contact response means the email exists.
function isAlreadyExists(result) {
  if (result.status === 409 || result.status === 422) {
    return true;
  }
  let serialized = "";
  try {
    serialized = JSON.stringify(result.data || "").toLowerCase();
  } catch {
    serialized = "";
  }
  return serialized.includes("already exists") || serialized.includes("already_exists");
}

// sendConfirmationEmail 通过 Resend 发送 24 小时确认链接邮件。
// sendConfirmationEmail sends the 24-hour confirmation link email through Resend.
export async function sendConfirmationEmail(env, { email, topics, confirmUrl }, fetchImpl = fetch) {
  if (!env || typeof env.RESEND_API_KEY !== "string" || env.RESEND_API_KEY.length === 0) {
    throw new Error("RESEND_API_KEY is required");
  }
  const normalizedEmail = normalizeEmail(email);
  const normalizedTopics = normalizeTopics(topics);
  if (!normalizedEmail) {
    throw new Error("Invalid email");
  }
  if (!normalizedTopics) {
    throw new Error("Invalid topics");
  }
  if (typeof confirmUrl !== "string" || confirmUrl.length === 0) {
    throw new Error("confirmUrl is required");
  }

  const { text, html } = buildConfirmationContent(normalizedTopics, confirmUrl);
  const payload = {
    from: env.CONFIRM_FROM || DEFAULT_CONFIRM_FROM,
    reply_to: env.CONFIRM_REPLY_TO || DEFAULT_CONFIRM_REPLY_TO,
    to: [normalizedEmail],
    subject: CONFIRMATION_SUBJECT,
    text,
    html,
  };

  return resendRequest(env, fetchImpl, "POST", "/emails", payload);
}

// upsertSubscriber 创建联系人，已存在时按 Resend API 更新退订状态、分组与主题。
// upsertSubscriber creates a contact, or updates opt-out, segment, and topics if it exists.
export async function upsertSubscriber(env, { email, topics }, fetchImpl = fetch) {
  if (!env || typeof env.RESEND_API_KEY !== "string" || env.RESEND_API_KEY.length === 0) {
    throw new Error("RESEND_API_KEY is required");
  }
  const normalizedEmail = normalizeEmail(email);
  const normalizedTopics = normalizeTopics(topics);
  if (!normalizedEmail) {
    throw new Error("Invalid email");
  }
  if (!normalizedTopics) {
    throw new Error("Invalid topics");
  }
  if (!env.RESEND_SEGMENT_ID || !env.RESEND_TOPIC_SECURITY_ID || !env.RESEND_TOPIC_MAINTENANCE_ID) {
    throw new Error("Resend segment and topic ids are required");
  }

  // security 与 maintenance 始终同时出现，未选主题显式设为 opt_out。
  // Always include both security and maintenance, marking unselected topics opt_out.
  const topicPayload = [
    {
      id: env.RESEND_TOPIC_SECURITY_ID,
      subscription: normalizedTopics.includes("security") ? "opt_in" : "opt_out",
    },
    {
      id: env.RESEND_TOPIC_MAINTENANCE_ID,
      subscription: normalizedTopics.includes("maintenance") ? "opt_in" : "opt_out",
    },
  ];

  // 第一步：尝试直接创建联系人，并带上分组与主题偏好。
  // Step one: attempt to create the contact with segment and topic preferences.
  const createPayload = {
    email: normalizedEmail,
    unsubscribed: false,
    segments: [{ id: env.RESEND_SEGMENT_ID }],
    topics: topicPayload,
  };
  const createResult = await resendRequest(env, fetchImpl, "POST", "/contacts", createPayload);
  if (createResult.ok) {
    return createResult;
  }
  if (!isAlreadyExists(createResult)) {
    return createResult;
  }

  // 第二步：联系人已存在时依次恢复订阅、加入分组、更新主题。
  // Step two: for an existing contact, restore subscription, join segment, then update topics.
  const encodedEmail = encodeURIComponent(normalizedEmail);
  const contactPath = `/contacts/${encodedEmail}`;

  const unsubscribeResult = await resendRequest(env, fetchImpl, "PATCH", contactPath, {
    unsubscribed: false,
  });
  if (!unsubscribeResult.ok) {
    return unsubscribeResult;
  }

  const segmentResult = await resendRequest(
    env,
    fetchImpl,
    "POST",
    `${contactPath}/segments/${encodeURIComponent(env.RESEND_SEGMENT_ID)}`
  );
  if (!segmentResult.ok) {
    return segmentResult;
  }

  // 关键：Resend 的 topics 端点要求请求体为裸 JSON 数组，而非 { topics: [...] }。
  // Critical: Resend's topics endpoint expects a bare JSON array, not { topics: [...] }.
  return resendRequest(env, fetchImpl, "PATCH", `${contactPath}/topics`, topicPayload);
}
