// 输入校验与规范化：邮箱地址与通知主题。
// Input validation and normalization for email addresses and notification topics.
// 仅包含纯函数，不依赖运行环境，供 API 处理函数与单元测试共用。
// Pure functions with no runtime dependencies, shared by API handlers and tests.

// 允许订阅的通知主题，顺序即规范顺序。
// Allowed notification topics; array order is the canonical order.
export const ALLOWED_TOPICS = Object.freeze(["security", "maintenance"]);

const MAX_EMAIL_LENGTH = 320;
const MAX_LOCAL_LENGTH = 64;
const MAX_DOMAIN_LENGTH = 255;
const MAX_LABEL_LENGTH = 63;

// 拒绝空白与控制字符（含 CR/LF），并限制为常见 RFC 5321/5322 形态。
// Reject whitespace and control characters (including CR/LF) and require a common RFC shape.
const CONTROL_OR_SPACE_RE = /[\s\u0000-\u001f\u007f]/;
const LOCAL_PART_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// normalizeEmail 去除首尾空白并转小写，校验失败时返回 null。
// normalizeEmail trims and lowercases an email address, returning null when invalid.
export function normalizeEmail(raw) {
  if (typeof raw !== "string") {
    return null;
  }

  // 先去掉首尾空白，再拒绝任何残留的空白或控制字符。
  // Trim outer whitespace first, then reject any remaining whitespace or control chars.
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_EMAIL_LENGTH) {
    return null;
  }

  const email = trimmed.toLowerCase();
  if (CONTROL_OR_SPACE_RE.test(email)) {
    return null;
  }

  // 邮箱必须恰好包含一个 @，且本地部分与域名分别校验。
  // The address must contain exactly one @, with local part and domain checked separately.
  const parts = email.split("@");
  if (parts.length !== 2) {
    return null;
  }

  const [local, domain] = parts;
  if (local.length === 0 || local.length > MAX_LOCAL_LENGTH) {
    return null;
  }
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return null;
  }
  if (!LOCAL_PART_RE.test(local)) {
    return null;
  }

  if (domain.length === 0 || domain.length > MAX_DOMAIN_LENGTH) {
    return null;
  }

  // 域名至少两级，每个标签最长 63 字符且不能以连字符开头或结尾。
  // Domains need at least two labels; each label is at most 63 chars and has no edge hyphen.
  const labels = domain.split(".");
  if (labels.length < 2) {
    return null;
  }
  for (const label of labels) {
    if (label.length === 0 || label.length > MAX_LABEL_LENGTH) {
      return null;
    }
    if (!DOMAIN_LABEL_RE.test(label)) {
      return null;
    }
  }

  return email;
}

// normalizeTopics 校验并去重主题列表，返回规范顺序数组；无效时返回 null。
// normalizeTopics validates and dedupes topics, returning canonical order or null when invalid.
export function normalizeTopics(raw) {
  if (!Array.isArray(raw)) {
    return null;
  }
  if (raw.length === 0) {
    return null;
  }

  // 任何未知值或非字符串元素都视为非法，而不是静默丢弃。
  // Any unknown value or non-string element is rejected instead of silently dropped.
  const selected = new Set();
  for (const item of raw) {
    if (typeof item !== "string" || !ALLOWED_TOPICS.includes(item)) {
      return null;
    }
    selected.add(item);
  }

  if (selected.size === 0) {
    return null;
  }

  return ALLOWED_TOPICS.filter((topic) => selected.has(topic));
}
