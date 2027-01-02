// 页面视图：门户首页、通告详情页与 Atom 订阅源。
// Page views: portal home, advisory detail page, and Atom feed.

import {
  PRIMARY_ORIGIN,
  TURNSTILE_SITEKEY,
  bi,
  escapeHtml,
  escapeXml,
  renderDocument,
  severityClass,
  toIsoDate,
} from "./templates.mjs";

const DISCLOSURE_REPOS = Object.freeze(["dnsyn", "emberyn", "burryn", "status", "security"]);

// renderOverviewCards 生成首页概览三卡片。
// renderOverviewCards builds the three overview cards on the home page.
function renderOverviewCards() {
  return `<div class="principles-grid">
        <article class="card">
          <span class="card-number" aria-hidden="true">01</span>
          <h3>${bi("Coordinated disclosure", "协调披露")}</h3>
          <p>${bi(
            "Vulnerabilities are reported privately, triaged, fixed, and published as advisories with affected and fixed versions.",
            "漏洞通过私下渠道报告，经评估与修复后发布安全通告，列明受影响版本与修复版本。"
          )}</p>
        </article>
        <article class="card">
          <span class="card-number" aria-hidden="true">02</span>
          <h3>${bi("Two notification topics", "两类通知主题")}</h3>
          <p>${bi(
            "Subscribers choose Security Advisories and Service Maintenance independently, with double opt-in confirmation.",
            "订阅者可分别选择安全通告与服务维护两类主题，并通过双重确认完成订阅。"
          )}</p>
        </article>
        <article class="card">
          <span class="card-number" aria-hidden="true">03</span>
          <h3>${bi("Machine-readable feeds", "机器可读订阅源")}</h3>
          <p>${bi(
            "Every advisory is available on its own page, in the Atom feed, and in the public JSON index.",
            "每则安全通告均提供独立页面，并同步发布到 Atom 订阅源与公开 JSON 索引。"
          )}</p>
        </article>
      </div>`;
}

// renderSubscribePrimary 生成主站交互式订阅表单与双重确认说明。
// renderSubscribePrimary builds the primary interactive form and double opt-in notice.
function renderSubscribePrimary() {
  return `<div class="split-grid">
        <article class="card">
          <form id="subscribe-form" class="subscribe-form" method="post" action="/api/subscribe" novalidate>
            <div class="field">
              <label for="subscribe-email">${bi("Email address", "邮箱地址")}</label>
              <input type="email" id="subscribe-email" name="email" autocomplete="email" required maxlength="320" placeholder="name@example.com">
            </div>
            <fieldset class="field topic-fieldset">
              <legend>${bi("Notification topics", "通知主题")}</legend>
              <label class="checkbox-label">
                <input type="checkbox" name="topics" value="security">
                <span>${bi("Security Advisories", "安全通告")}</span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" name="topics" value="maintenance">
                <span>${bi("Service Maintenance", "服务维护")}</span>
              </label>
            </fieldset>
            <div class="cf-turnstile" data-sitekey="${TURNSTILE_SITEKEY}" data-theme="auto"></div>
            <button class="button button-primary" type="submit">${bi("Send confirmation email", "发送确认邮件")}</button>
            <p id="subscribe-status" class="form-status" role="status" aria-live="polite"></p>
          </form>
        </article>
        <article class="card">
          <h3>${bi("Double opt-in required", "需要双重确认")}</h3>
          <p>${bi(
            "Submitting the form sends a confirmation email. The subscription becomes active only after the confirmation link is opened.",
            "提交表单后会发送确认邮件，只有在打开确认链接后订阅才会生效。"
          )}</p>
          <ul class="notice-list">
            <li>${bi("The confirmation link is valid for 24 hours.", "确认链接 24 小时内有效。")}</li>
            <li>${bi("Every broadcast includes a one-click unsubscribe link.", "每封通知邮件都包含一键退订链接。")}</li>
            <li>${bi(
              "Stored data: email address and topic preferences in Resend; hashed email and IP addresses for rate limiting.",
              "存储的数据：Resend 中的邮箱地址与主题偏好；用于限流的哈希化邮箱与 IP 地址。"
            )}</li>
          </ul>
        </article>
      </div>`;
}

// renderSubscribeSpare 生成备用镜像的只读说明，不含表单与 Turnstile 组件。
// renderSubscribeSpare builds the spare mirror's read-only notice without form or Turnstile widget.
function renderSubscribeSpare() {
  return `<article class="card">
        <h3>${bi("Read-only spare mirror", "只读备用镜像")}</h3>
        <p>${bi(
          "This is the read-only spare mirror at <code>security-spare.ofqfw.org</code>. Email subscription is disabled on this mirror.",
          "本站为只读备用镜像 <code>security-spare.ofqfw.org</code>，不提供邮件订阅。"
        )}</p>
        <p>${bi(
          'Subscribe on <a href="https://security.ofqfw.org/">https://security.ofqfw.org/</a>, or follow <a href="https://github.com/advisories?query=omnidirect-org" target="_blank" rel="noopener noreferrer">GitHub Security Advisories</a> and <a href="https://t.me/omnidirect_org" target="_blank" rel="noopener noreferrer">https://t.me/omnidirect_org</a>.',
          '请前往 <a href="https://security.ofqfw.org/">https://security.ofqfw.org/</a> 订阅，或关注 <a href="https://github.com/advisories?query=omnidirect-org" target="_blank" rel="noopener noreferrer">GitHub Security Advisories</a> 与 <a href="https://t.me/omnidirect_org" target="_blank" rel="noopener noreferrer">https://t.me/omnidirect_org</a>。'
        )}</p>
      </article>`;
}

// renderAdvisoryList 渲染已发布安全通告列表或空状态。
// renderAdvisoryList renders published advisories or the empty archive state.
function renderAdvisoryList(advisories) {
  if (advisories.length === 0) {
    return `<div class="card empty-state">
        <p>${bi("No published security advisories yet", "暂无已发布的安全通告")}</p>
      </div>`;
  }

  const cards = advisories.map((advisory) => {
    const href = `/advisories/${advisory.id}/`;
    const titleZh = advisory.title_zh || advisory.title;
    const summaryZh = advisory.summary_zh || advisory.summary;
    const actions = [
      `<a href="${escapeHtml(href)}">${bi("Read advisory", "查看通告")}</a>`,
    ];
    if (advisory.ghsa_url) {
      actions.push(
        `<a href="${escapeHtml(advisory.ghsa_url)}" target="_blank" rel="noopener noreferrer">${bi("GitHub advisory", "GitHub 通告")}</a>`
      );
    }
    if (advisory.cve) {
      actions.push(`<span class="target">${escapeHtml(advisory.cve)}</span>`);
    }
    return `<article class="card advisory-card">
        <h3 class="advisory-title"><a href="${escapeHtml(href)}">${bi(escapeHtml(advisory.title), escapeHtml(titleZh))}</a></h3>
        <div class="advisory-meta">
          <span class="severity severity-${severityClass(advisory.severity)}">${escapeHtml(advisory.severity)}</span>
          <span>${escapeHtml(advisory.project)}</span>
          <time datetime="${escapeHtml(advisory.published_at)}">${escapeHtml(advisory.published_at)}</time>
        </div>
        <p class="advisory-summary">${bi(escapeHtml(advisory.summary), escapeHtml(summaryZh))}</p>
        <div class="advisory-actions">${actions.join("")}</div>
      </article>`;
  });

  return `<div class="advisory-list">${cards.join("\n      ")}</div>`;
}

// renderReportingSection 渲染漏洞报告渠道列表。
// renderReportingSection renders vulnerability reporting channels.
function renderReportingSection() {
  const repoLinks = DISCLOSURE_REPOS.map(
    (repo) =>
      `<li><a href="https://github.com/omnidirect-org/${repo}/security/advisories/new" target="_blank" rel="noopener noreferrer"><span>${repo}</span><span class="target">security/advisories/new</span></a></li>`
  ).join("\n            ");

  return `<section id="report" aria-labelledby="report-heading">
      <div class="section-head">
        <span class="section-kicker">${bi("03 / Disclosure", "03 / 漏洞披露")}</span>
        <h2 id="report-heading">${bi("Report a vulnerability", "报告漏洞")}</h2>
        <p class="section-desc">${bi(
          "Use GitHub Private Vulnerability Reporting for the relevant repository, or email security@ofqfw.org. Reports are handled through coordinated disclosure.",
          "请通过对应仓库的 GitHub 私下漏洞报告提交，或发送邮件至 security@ofqfw.org。报告按协调披露流程处理。"
        )}</p>
      </div>
      <div class="split-grid">
        <article class="card">
          <h3>${bi("GitHub Private Vulnerability Reporting", "GitHub 私下漏洞报告")}</h3>
          <ul class="link-list">
            ${repoLinks}
          </ul>
        </article>
        <article class="card">
          <h3>${bi("Other channels", "其他渠道")}</h3>
          <ul class="link-list">
            <li><a href="mailto:security@ofqfw.org"><span>${bi("Security email", "安全邮箱")}</span><span class="target">security@ofqfw.org</span></a></li>
            <li><a href="https://github.com/omnidirect-org/.github/blob/main/SECURITY.md" target="_blank" rel="noopener noreferrer"><span>${bi("Security policy", "安全策略")}</span><span class="target">SECURITY.md</span></a></li>
            <li><a href="/.well-known/security.txt"><span>${bi("Security contact file", "安全联系文件")}</span><span class="target">/.well-known/security.txt</span></a></li>
            <li><a href="https://github.com/advisories?query=omnidirect-org" target="_blank" rel="noopener noreferrer"><span>${bi("GitHub Security Advisories", "GitHub 安全通告")}</span><span class="target">github.com/advisories?query=omnidirect-org</span></a></li>
          </ul>
          <p>${bi("Response is not guaranteed.", "不保证响应。")}</p>
        </article>
      </div>
    </section>`;
}

// renderIndexPage 渲染门户首页。
// renderIndexPage renders the portal home page.
export function renderIndexPage({ mode, advisories }) {
  const primary = mode === "primary";
  const mainHtml = `<main id="main">
    <section id="overview" class="hero" aria-labelledby="hero-title">
      <div class="hero-copy">
        <p class="eyebrow">${bi("Security Portal · Coordinated Disclosure", "安全门户 · 协调披露")}</p>
        <h1 id="hero-title">${bi("Security advisories and vulnerability disclosure", "安全通告与漏洞披露")}</h1>
        <p class="lead">${bi(
          "Published security advisories, email notifications, and coordinated vulnerability disclosure contacts for Omnidirectional Foundation projects.",
          "Omnidirectional Foundation 项目的已发布安全通告、邮件通知订阅与漏洞协调披露渠道。"
        )}</p>
        <div class="hero-actions">
          ${primary
            ? `<a class="button button-primary" href="#subscribe">${bi("Subscribe to notifications", "订阅通知")}</a>`
            : `<a class="button button-primary" href="https://security.ofqfw.org/#subscribe">${bi("Subscribe on primary portal", "前往主站订阅")}</a>`}
          <a class="button button-secondary" href="#advisories">${bi("View advisories", "查看通告")}</a>
          <a class="button button-secondary" href="https://github.com/omnidirect-org/.github/blob/main/SECURITY.md" target="_blank" rel="noopener noreferrer">${bi("Security policy", "安全策略")}</a>
        </div>
      </div>
      <div class="card">
        <h3>${bi("Portal resources", "门户资源")}</h3>
        <ul class="link-list">
          <li><a href="/atom.xml"><span>${bi("Atom feed", "Atom 订阅源")}</span><span class="target">/atom.xml</span></a></li>
          <li><a href="/advisories.json"><span>${bi("Advisory JSON index", "通告 JSON 索引")}</span><span class="target">/advisories.json</span></a></li>
          <li><a href="/.well-known/security.txt"><span>${bi("security.txt", "security.txt")}</span><span class="target">/.well-known/security.txt</span></a></li>
          <li><a href="mailto:security@ofqfw.org"><span>${bi("Security contact", "安全联系邮箱")}</span><span class="target">security@ofqfw.org</span></a></li>
        </ul>
      </div>
    </section>

    <section aria-label="Portal overview">
      ${renderOverviewCards()}
    </section>

    <section id="subscribe" aria-labelledby="subscribe-heading">
      <div class="section-head">
        <span class="section-kicker">${bi("01 / Notifications", "01 / 通知")}</span>
        <h2 id="subscribe-heading">${bi("Email notifications", "邮件通知")}</h2>
        <p class="section-desc">${bi(
          primary
            ? "Choose Security Advisories and Service Maintenance notifications. A confirmation email is required before any broadcast is sent."
            : "Email subscription is available on the primary portal; this mirror provides read-only access to advisories and feeds.",
          primary
            ? "可选择安全通告与服务维护两类通知。发送任何通知前都需要先完成邮件确认。"
            : "邮件订阅仅在主站提供，本镜像只提供安全通告与订阅源的只读访问。"
        )}</p>
      </div>
      ${primary ? renderSubscribePrimary() : renderSubscribeSpare()}
    </section>

    <section id="advisories" aria-labelledby="advisories-heading">
      <div class="section-head">
        <span class="section-kicker">${bi("02 / Advisories", "02 / 安全通告")}</span>
        <h2 id="advisories-heading">${bi("Published security advisories", "已发布的安全通告")}</h2>
        <p class="section-desc">${bi(
          "Every advisory is also published to GitHub Security Advisories. Use the Atom feed or JSON index for machine-readable updates.",
          "每则安全通告也会同步发布到 GitHub Security Advisories。可通过 Atom 订阅源或 JSON 索引获取机器可读更新。"
        )}</p>
        <div class="feed-links">
          <a href="/atom.xml">/atom.xml</a>
          <a href="/advisories.json">/advisories.json</a>
        </div>
      </div>
      ${renderAdvisoryList(advisories)}
    </section>

    ${renderReportingSection()}
  </main>`;

  return renderDocument({
    mode,
    titleEn: "Security Portal — Omnidirectional Foundation",
    titleZh: "安全门户 — Omnidirectional Foundation",
    descEn:
      "Published security advisories, email notifications, and coordinated vulnerability disclosure for Omnidirectional Foundation projects.",
    descZh: "Omnidirectional Foundation 项目的已发布安全通告、邮件通知与漏洞协调披露。",
    canonicalPath: "/",
    includeTurnstile: primary,
    isDetail: false,
    mainHtml,
  });
}

// renderAdvisoryPage 渲染单则安全通告详情页。
// renderAdvisoryPage renders the detail page for one advisory.
export function renderAdvisoryPage({ mode, advisory }) {
  const titleZh = advisory.title_zh || advisory.title;
  const summaryZh = advisory.summary_zh || advisory.summary;
  const canonicalPath = `/advisories/${advisory.id}/`;
  const ghsaAction = advisory.ghsa_url
    ? `<a class="button button-primary" href="${escapeHtml(advisory.ghsa_url)}" target="_blank" rel="noopener noreferrer">${bi("Authoritative advisory", "权威通告")}</a>`
    : "";
  const cveRow = advisory.cve
    ? `<div class="meta-row"><dt>CVE</dt><dd>${escapeHtml(advisory.cve)}</dd></div>`
    : "";
  const ghsaRow = advisory.ghsa_url
    ? `<div class="meta-row"><dt>GHSA</dt><dd><a href="${escapeHtml(advisory.ghsa_url)}" target="_blank" rel="noopener noreferrer">${bi("View on GitHub Security Advisories", "在 GitHub Security Advisories 查看")}</a></dd></div>`
    : "";

  const mainHtml = `<main id="main">
    <article class="card detail-card">
      <p class="section-kicker">${bi("Security Advisory", "安全通告")}</p>
      <h1>${bi(escapeHtml(advisory.title), escapeHtml(titleZh))}</h1>
      <dl class="meta-list">
        <div class="meta-row"><dt>${bi("Severity", "严重程度")}</dt><dd><span class="severity severity-${severityClass(advisory.severity)}">${escapeHtml(advisory.severity)}</span></dd></div>
        <div class="meta-row"><dt>${bi("Project", "项目")}</dt><dd>${escapeHtml(advisory.project)}</dd></div>
        <div class="meta-row"><dt>${bi("Affected versions", "受影响版本")}</dt><dd>${escapeHtml(advisory.affected)}</dd></div>
        <div class="meta-row"><dt>${bi("Fixed versions", "修复版本")}</dt><dd>${escapeHtml(advisory.fixed)}</dd></div>
        <div class="meta-row"><dt>${bi("Published", "发布日期")}</dt><dd><time datetime="${escapeHtml(advisory.published_at)}">${escapeHtml(advisory.published_at)}</time></dd></div>
        ${cveRow}
        ${ghsaRow}
      </dl>
      <section class="detail-section">
        <h2>${bi("Summary", "摘要")}</h2>
        <p class="i18n-en" lang="en">${escapeHtml(advisory.summary)}</p>
        <p class="i18n-zh" lang="zh-CN">${escapeHtml(summaryZh)}</p>
      </section>
      <div class="hero-actions">
        <a class="button button-secondary" href="/#advisories">${bi("Back to advisories", "返回通告列表")}</a>
        ${ghsaAction}
      </div>
    </article>
  </main>`;

  return renderDocument({
    mode,
    titleEn: `${advisory.title} — Omnidirectional Foundation Security`,
    titleZh: `${titleZh} — Omnidirectional Foundation 安全门户`,
    descEn: advisory.summary,
    descZh: summaryZh,
    canonicalPath,
    includeTurnstile: false,
    isDetail: true,
    mainHtml,
  });
}

// renderAtomFeed 渲染 Atom 1.0 安全通告订阅源。
// renderAtomFeed renders the Atom 1.0 security advisory feed.
export function renderAtomFeed({ advisories, updated }) {
  const entries = advisories.map((advisory) => {
    const url = `${PRIMARY_ORIGIN}/advisories/${advisory.id}/`;
    const published = toIsoDate(advisory.published_at);
    return `  <entry>
    <id>${escapeXml(url)}</id>
    <title>${escapeXml(advisory.title)}</title>
    <link rel="alternate" type="text/html" href="${escapeXml(url)}"/>
    <published>${published}</published>
    <updated>${published}</updated>
    <summary type="text">${escapeXml(advisory.summary)}</summary>
  </entry>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${PRIMARY_ORIGIN}/atom.xml</id>
  <title>Omnidirectional Foundation Security Advisories</title>
  <subtitle>Published security advisories for Omnidirectional Foundation projects</subtitle>
  <link rel="self" type="application/atom+xml" href="${PRIMARY_ORIGIN}/atom.xml"/>
  <link rel="alternate" type="text/html" href="${PRIMARY_ORIGIN}/"/>
  <updated>${escapeXml(updated)}</updated>
  <author>
    <name>Omnidirectional Foundation</name>
  </author>
${entries.join("\n")}
</feed>
`;
}
