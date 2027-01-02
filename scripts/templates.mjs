// 静态站点模板常量与页面外壳：品牌标记、样式变量、公共头尾。
// Static site template constants and page shell: brand mark, shared head and footer.

export const PRIMARY_ORIGIN = "https://security.ofqfw.org";
export const SPARE_HOSTNAME = "security-spare.ofqfw.org";
export const TURNSTILE_SITEKEY = process.env.TURNSTILE_SITE_KEY || "0x4AAAAAAHMJsdQ94Fhz2Xs1";

export const BRAND_SVG = `<svg class="brand-mark" viewBox="0 0 256 256" width="28" height="28" aria-hidden="true">
          <defs>
            <mask id="brand-bite">
              <rect width="256" height="256" fill="#fff"/>
              <circle cx="160" cy="104" r="72" fill="#000"/>
            </mask>
          </defs>
          <circle cx="118" cy="144" r="88" fill="currentColor" mask="url(#brand-bite)"/>
          <path fill="currentColor" d="M161.4 132.9 L241.2 36.1 L239.1 33.9 L134.6 103.1Z"/>
        </svg>`;

const FOOTER_MARK_SVG = `<svg viewBox="0 0 256 256" width="20" height="20" aria-hidden="true">
          <defs>
            <mask id="footer-bite">
              <rect width="256" height="256" fill="#fff"/>
              <circle cx="160" cy="104" r="72" fill="#000"/>
            </mask>
          </defs>
          <circle cx="118" cy="144" r="88" fill="currentColor" mask="url(#footer-bite)"/>
          <path fill="currentColor" d="M161.4 132.9 L241.2 36.1 L239.1 33.9 L134.6 103.1Z"/>
        </svg>`;

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <style>
    .moon { fill: #000000 }
    @media (prefers-color-scheme: dark) { .moon { fill: #f5f5f5 } }
  </style>
  <defs>
    <mask id="bite">
      <rect width="256" height="256" fill="#fff"/>
      <circle cx="160" cy="104" r="72"/>
    </mask>
    </defs>
  <circle class="moon" cx="118" cy="144" r="88" mask="url(#bite)"/>
  <path class="moon" d="M161.4 132.9 L241.2 36.1 L239.1 33.9 L134.6 103.1Z"/>
</svg>
`;

export const SECURITY_TXT = `Contact: mailto:security@ofqfw.org
Canonical: https://security.ofqfw.org/.well-known/security.txt
Policy: https://github.com/omnidirect-org/.github/blob/main/SECURITY.md
Preferred-Languages: en, zh
Expires: 2027-12-22T00:00:00.000Z
`;

export const HEADERS_TXT = `/*
  Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com https://stats.ofqfw.org; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com https://cloudflareinsights.com https://stats.ofqfw.org; frame-src https://challenges.cloudflare.com; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
`;

// escapeHtml 转义 HTML 文本与属性中的特殊字符。
// escapeHtml escapes special characters in HTML text and attributes.
export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// escapeXml 转义 XML 文本并移除非法的 XML 1.0 控制字符。
// escapeXml escapes XML text and strips illegal XML 1.0 control characters.
export function escapeXml(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// bi 生成随 html[lang] 切换显隐的英中双语行内片段。
// bi builds an inline English/Chinese pair toggled by html[lang].
export function bi(en, zh) {
  return `<span class="i18n-en" lang="en">${en}</span><span class="i18n-zh" lang="zh-CN">${zh}</span>`;
}

// severityClass 将严重程度转换为安全的 CSS 类名后缀。
// severityClass converts severity into a safe CSS class suffix.
export function severityClass(severity) {
  const slug = String(severity || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "unknown";
}

// toIsoDate 将发布时间转换为 RFC 3339 字符串。
// toIsoDate converts a publication time into an RFC 3339 string.
export function toIsoDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return new Date(0).toISOString();
  }
  return date.toISOString();
}

// renderHeader 生成站点公共页头，含品牌标记、导航与语言/主题控件。
// renderHeader renders the shared header with brand mark, navigation, and controls.
function renderHeader(isDetail) {
  const prefix = isDetail ? "/#" : "#";
  return `<a class="skip-link" href="#main">${bi("Skip to content", "跳至正文")}</a>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="https://www.ofqfw.org/" aria-label="Omnidirectional Foundation Security">
        ${BRAND_SVG}
        <span class="brand-title">Omnidirectional Foundation</span>
        <span class="brand-badge">Security</span>
      </a>
      <nav class="site-nav" aria-label="Primary">
        <a href="${prefix}overview">${bi("Overview", "概览")}</a>
        <a href="${prefix}subscribe">${bi("Subscribe", "订阅")}</a>
        <a href="${prefix}advisories">${bi("Advisories", "通告")}</a>
        <a href="${prefix}report">${bi("Report", "报告")}</a>
      </nav>
      <div class="header-controls">
        <select id="lang-select" class="lang-select" aria-label="Language / 语言">
          <option value="en">English</option>
          <option value="zh-CN">简体中文</option>
        </select>
        <button id="theme-toggle" class="theme-toggle" type="button" aria-label="Toggle color theme / 切换配色主题" data-label-en="Toggle color theme" data-label-zh="切换配色主题" aria-pressed="false">
          <svg class="icon-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"></path>
          </svg>
          <svg class="icon-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="4"></circle>
            <path d="M12 2v2.5M12 19.5V22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2 12h2.5M19.5 12H22M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77"></path>
          </svg>
        </button>
      </div>
    </div>
  </header>`;
}

// renderFooter 生成站点公共页脚。
// renderFooter renders the shared footer.
function renderFooter() {
  return `<footer class="site-footer">
    <div class="footer-inner">
      <a class="footer-mark" href="https://www.ofqfw.org/" aria-label="Omnidirectional Foundation home">
        ${FOOTER_MARK_SVG}
      </a>
      <p class="footer-copy">© 2027 Omnidirectional Foundation</p>
      <nav class="footer-nav" aria-label="Sites">
        <a href="https://www.ofqfw.org/">${bi("Portal", "门户")}</a>
        <a href="https://docs.ofqfw.org/">${bi("Docs", "文档")}</a>
        <a href="https://code.ofqfw.org/">${bi("Code", "代码")}</a>
        <a href="https://dl.ofqfw.org/">${bi("Downloads", "下载")}</a>
        <a href="https://play.ofqfw.org/">${bi("Playground", "演练场")}</a>
        <a href="https://blog.ofqfw.org/">${bi("Blog", "博客")}</a>
        <a href="https://changelog.ofqfw.org/">${bi("Changelog", "更新日志")}</a>
        <a href="https://discuss.ofqfw.org/">${bi("Discussions", "讨论")}</a>
        <a href="https://status.ofqfw.org/">${bi("Status", "状态")}</a>
        <a href="https://security.ofqfw.org/" aria-current="page">${bi("Security", "安全")}</a>
        <a href="https://burryn.ofqfw.org/">Burryn</a>
        <a href="/.well-known/security.txt">security.txt</a>
      </nav>
    </div>
  </footer>`;
}

// renderDocument 组装完整 HTML 文档，按模式注入 canonical 与 noindex。
// renderDocument assembles a full HTML document and injects canonical and noindex by mode.
export function renderDocument({
  mode,
  titleEn,
  titleZh,
  descEn,
  descZh,
  canonicalPath,
  includeTurnstile = false,
  isDetail = false,
  mainHtml,
}) {
  const spare = mode === "spare";
  const canonicalUrl = `${PRIMARY_ORIGIN}${canonicalPath}`;
  const robots = spare ? `\n  <meta name="robots" content="noindex, nofollow">` : "";
  const turnstile = includeTurnstile
    ? `\n  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : "";
  const umami = spare
    ? `\n  <script defer src="https://stats.ofqfw.org/script.js" data-website-id="fb190eea-e5e5-4d55-8aec-fcf4ed7e6db3" data-domains="security-spare.ofqfw.org"></script>`
    : `\n  <script defer src="https://stats.ofqfw.org/script.js" data-website-id="b8935cf2-a800-41db-8bea-7b06fff4b8aa" data-domains="security.ofqfw.org"></script>`;

  return `<!DOCTYPE html>
<html lang="en" data-title-en="${escapeHtml(titleEn)}" data-title-zh="${escapeHtml(titleZh)}" data-desc-en="${escapeHtml(descEn)}" data-desc-zh="${escapeHtml(descZh)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(titleEn)}</title>
  <meta name="description" content="${escapeHtml(descEn)}">
  <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/styles.css">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="alternate" type="application/atom+xml" title="Omnidirectional Foundation Security Advisories" href="/atom.xml">${robots}
  <script src="/app.js" defer></script>${turnstile}${umami}
</head>
<body>
  ${renderHeader(isDetail)}

  ${mainHtml}

  ${renderFooter()}
</body>
</html>
`;
}
