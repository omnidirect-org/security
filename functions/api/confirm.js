// GET /api/confirm：校验确认令牌并写入 Resend 联系人订阅。
// GET /api/confirm: verify the confirmation token and upsert the Resend contact.

import { verifyConfirmTokenDetailed } from "../../lib/crypto.js";
import { upsertSubscriber } from "../../lib/resend.js";

const PORTAL_URL = "https://security.ofqfw.org/";
const TOPIC_NAMES = Object.freeze({
  security: { en: "Security Advisories", zh: "安全通告" },
  maintenance: { en: "Service Maintenance", zh: "服务维护" },
});

// escapeHtml 转义 HTML 文本与属性中的特殊字符。
// escapeHtml escapes special characters in HTML text and attributes.
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// htmlResponse 生成带安全响应头的 HTML 结果页。
// htmlResponse builds an HTML result page with security response headers.
function htmlResponse(html, status) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// renderPage 渲染双语结果页，复用静态站点的样式表。
// renderPage renders a bilingual result page reusing the static site stylesheet.
function renderPage({ status, kicker, enTitle, zhTitle, enBody, zhBody }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(enTitle)} | Omnidirectional Foundation Security</title>
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#f7f8fb" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0d1117" media="(prefers-color-scheme: dark)">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <a class="skip-link" href="#main">Skip to content / 跳至正文</a>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="${PORTAL_URL}">Omnidirectional Foundation Security</a>
    </div>
  </header>
  <main id="main">
    <section>
      <div class="card result-card">
        <span class="section-kicker">${escapeHtml(kicker)}</span>
        <h1>${escapeHtml(enTitle)}</h1>
        <div class="result-copy" lang="en">${enBody}</div>
        <h2 lang="zh-CN">${escapeHtml(zhTitle)}</h2>
        <div class="result-copy" lang="zh-CN">${zhBody}</div>
        <div class="hero-actions">
          <a class="button button-primary" href="${PORTAL_URL}">Back to the security portal / 返回安全门户</a>
        </div>
      </div>
    </section>
  </main>
  <footer class="site-footer">
    <div class="footer-inner">
      <p>${escapeHtml(String(status))} · security.ofqfw.org</p>
      <p><a href="${PORTAL_URL}">security.ofqfw.org</a></p>
    </div>
  </footer>
</body>
</html>
`;
}

// renderSuccessPage 渲染订阅成功结果页并列出已确认主题。
// renderSuccessPage renders the success page and lists confirmed topics.
function renderSuccessPage(topics) {
  const enItems = topics
    .map((topic) => `<li>${escapeHtml(TOPIC_NAMES[topic].en)}</li>`)
    .join("");
  const zhItems = topics
    .map((topic) => `<li>${escapeHtml(TOPIC_NAMES[topic].zh)}</li>`)
    .join("");
  return renderPage({
    status: 200,
    kicker: "Subscription confirmed",
    enTitle: "Subscription confirmed",
    zhTitle: "订阅已确认",
    enBody: `<p>Your email subscription is confirmed. Selected topics:</p><ul>${enItems}</ul>` +
      "<p>Every broadcast includes a one-click unsubscribe link.</p>",
    zhBody: `<p>您的邮件订阅已确认。已选主题：</p><ul>${zhItems}</ul>` +
      "<p>每封通知邮件都包含一键退订链接。</p>",
  });
}

// renderExpiredPage 渲染确认链接过期结果页。
// renderExpiredPage renders the expired confirmation link page.
function renderExpiredPage() {
  return renderPage({
    status: 410,
    kicker: "Link expired",
    enTitle: "Confirmation link expired",
    zhTitle: "确认链接已过期",
    enBody: "<p>This confirmation link is no longer valid. Request a new subscription email from the security portal.</p>",
    zhBody: "<p>此确认链接已失效。请在安全门户重新提交订阅以获取新的确认邮件。</p>",
  });
}

// renderInvalidPage 渲染确认链接无效结果页。
// renderInvalidPage renders the invalid confirmation link page.
function renderInvalidPage() {
  return renderPage({
    status: 400,
    kicker: "Invalid link",
    enTitle: "Invalid confirmation link",
    zhTitle: "无效的确认链接",
    enBody: "<p>The confirmation link is malformed or invalid. Request a new subscription email from the security portal.</p>",
    zhBody: "<p>确认链接格式错误或无效。请在安全门户重新提交订阅以获取新的确认邮件。</p>",
  });
}

// renderErrorPage 渲染服务端处理失败结果页。
// renderErrorPage renders the server-side processing failure page.
function renderErrorPage() {
  return renderPage({
    status: 502,
    kicker: "Request failed",
    enTitle: "Subscription could not be completed",
    zhTitle: "无法完成订阅",
    enBody: "<p>The subscription could not be completed right now. Try the confirmation link again later.</p>",
    zhBody: "<p>当前无法完成订阅确认。请稍后重新打开确认链接重试。</p>",
  });
}

// renderConfigPage 渲染服务未配置结果页。
// renderConfigPage renders the service-not-configured page.
function renderConfigPage() {
  return renderPage({
    status: 500,
    kicker: "Service unavailable",
    enTitle: "Subscription service is not configured",
    zhTitle: "订阅服务尚未配置",
    enBody: "<p>The confirmation service is temporarily unavailable. Try again later.</p>",
    zhBody: "<p>确认服务暂时不可用。请稍后重试。</p>",
  });
}

// onRequestGet 处理确认链接访问。
// onRequestGet handles confirmation link visits.
export async function onRequestGet(context) {
  const { request, env } = context;

  // 缺少必需配置时返回通用 500 页面，不泄露配置细节。
  // Return a generic 500 page when required configuration is missing.
  if (
    !env ||
    typeof env.CONFIRM_HMAC_SECRET !== "string" ||
    env.CONFIRM_HMAC_SECRET.length === 0 ||
    typeof env.RESEND_API_KEY !== "string" ||
    env.RESEND_API_KEY.length === 0
  ) {
    return htmlResponse(renderConfigPage(), 500);
  }

  const url = new URL(request.url);
  const token = url.searchParams.get("token") || "";
  const nowSec = Math.floor(Date.now() / 1000);
  const verified = await verifyConfirmTokenDetailed(token, env.CONFIRM_HMAC_SECRET, nowSec);
  if (!verified.valid) {
    if (verified.reason === "expired") {
      return htmlResponse(renderExpiredPage(), 410);
    }
    return htmlResponse(renderInvalidPage(), 400);
  }

  // 校验通过后写入 Resend 联系人；上游失败时返回通用 502 页面。
  // Upsert the Resend contact after verification; return a generic 502 page on failure.
  let result;
  try {
    result = await upsertSubscriber(env, {
      email: verified.payload.email,
      topics: verified.payload.topics,
    });
  } catch {
    result = { ok: false };
  }
  if (!result || !result.ok) {
    return htmlResponse(renderErrorPage(), 502);
  }

  return htmlResponse(renderSuccessPage(verified.payload.topics), 200);
}
