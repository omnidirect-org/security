// POST /api/subscribe：校验订阅请求、限流、Turnstile 校验并发送确认邮件。
// POST /api/subscribe: validate request, rate limit, verify Turnstile, send confirmation email.

import { createConfirmToken } from "../../lib/crypto.js";
import { checkRateLimit } from "../../lib/ratelimit.js";
import { sendConfirmationEmail } from "../../lib/resend.js";
import { verifyTurnstile } from "../../lib/turnstile.js";
import { normalizeEmail, normalizeTopics } from "../../lib/validation.js";

const REQUIRED_SECRETS = ["RESEND_API_KEY", "TURNSTILE_SECRET_KEY", "CONFIRM_HMAC_SECRET"];
const TOKEN_TTL_SECONDS = 24 * 60 * 60;
const DEFAULT_BASE_URL = "https://security.ofqfw.org";
const DEFAULT_EXPECTED_HOSTNAME = "security.ofqfw.org";

// jsonResponse 生成带 no-store 的 JSON 响应。
// jsonResponse builds a JSON response with Cache-Control: no-store.
function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// failure 生成统一错误响应，附带机器可读 code 供前端本地化提示。
// failure builds a uniform error response with a code for client-side localization.
function failure(status, code, message) {
  return jsonResponse({ ok: false, code, message }, status);
}

// hasSecret 判断环境变量是否为非空字符串。
// hasSecret checks whether an environment binding is a non-empty string.
function hasSecret(env, name) {
  return Boolean(env && typeof env[name] === "string" && env[name].trim().length > 0);
}

// onRequestPost 处理订阅表单提交。
// onRequestPost handles subscription form submissions.
export async function onRequestPost(context) {
  const { request, env } = context;

  // 必需密钥缺失时快速失败，只返回通用错误，不泄露配置细节。
  // Fail fast when required secrets are missing, returning a generic error without details.
  for (const name of REQUIRED_SECRETS) {
    if (!hasSecret(env, name)) {
      return failure(500, "not_configured", "Subscription service is not configured.");
    }
  }

  // 解析 JSON 请求体并拒绝非对象结构。
  // Parse the JSON body and reject non-object payloads.
  let body;
  try {
    body = await request.json();
  } catch {
    return failure(400, "invalid_request", "Request body must be valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return failure(400, "invalid_request", "Request body must be a JSON object.");
  }

  // 校验邮箱与主题，任何非法输入直接拒绝。
  // Validate email and topics; reject any invalid input directly.
  const email = normalizeEmail(body.email);
  if (!email) {
    return failure(400, "invalid_email", "Please enter a valid email address.");
  }
  const topics = normalizeTopics(body.topics);
  if (!topics) {
    return failure(400, "invalid_topics", "Select at least one valid notification topic.");
  }

  // 先在服务端校验 Turnstile 令牌及其主机名，避免未过人机校验的请求占满目标邮箱冷却。
  // Verify Turnstile and hostname first so unverified requests cannot lock an email cooldown.
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const expectedHostname = env.TURNSTILE_EXPECTED_HOSTNAME || DEFAULT_EXPECTED_HOSTNAME;
  const turnstileOk = await verifyTurnstile({
    token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
    remoteIp: ip || undefined,
    secret: env.TURNSTILE_SECRET_KEY,
    expectedHostname,
  });
  if (!turnstileOk) {
    return failure(400, "verification_failed", "Human verification failed. Please try again.");
  }

  // 限流：KV 缺失时放行，超限时返回 429；KV 异常按失败关闭处理。
  // Rate limit: allow when KV is absent, return 429 when exceeded, fail closed on KV error.
  let limitResult;
  try {
    limitResult = await checkRateLimit(env, { email, ip });
  } catch {
    return failure(500, "rate_limit_error", "Subscription service is temporarily unavailable.");
  }
  if (!limitResult.allowed) {
    return failure(429, "rate_limited", "Too many requests. Please wait and try again later.");
  }

  // 签发 24 小时有效的确认令牌并构造确认链接。
  // Issue a 24-hour confirmation token and build the confirmation URL.
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + TOKEN_TTL_SECONDS;
  let confirmToken;
  try {
    confirmToken = await createConfirmToken({ email, topics, exp }, env.CONFIRM_HMAC_SECRET);
  } catch {
    return failure(500, "token_error", "Subscription service is temporarily unavailable.");
  }
  const baseUrl = (env.PUBLIC_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const confirmUrl = `${baseUrl}/api/confirm?token=${encodeURIComponent(confirmToken)}`;

  // 发送确认邮件；失败时返回通用错误，不暴露上游响应。
  // Send the confirmation email; return a generic error on failure without upstream details.
  let sent;
  try {
    sent = await sendConfirmationEmail(env, { email, topics, confirmUrl });
  } catch {
    sent = { ok: false };
  }
  if (!sent || !sent.ok) {
    return failure(502, "send_failed", "Could not send the confirmation email. Please try again later.");
  }

  return jsonResponse(
    {
      ok: true,
      message:
        "Check your inbox to confirm your subscription. The confirmation link is valid for 24 hours.",
    },
    200
  );
}
