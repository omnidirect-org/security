// 无状态确认令牌：Web Crypto HMAC-SHA256 签名与恒定时间校验。
// Stateless confirmation tokens: Web Crypto HMAC-SHA256 sign and constant-time verify.
// 令牌格式为 base64url(JSON 载荷) + "." + base64url(HMAC-SHA256 签名)。
// Token format is base64url(JSON payload) + "." + base64url(HMAC-SHA256 signature).

import { ALLOWED_TOPICS, normalizeEmail, normalizeTopics } from "./validation.js";

const TOKEN_SEPARATOR = ".";
const HMAC_ALGORITHM = { name: "HMAC", hash: "SHA-256" };
const SIGNATURE_LENGTH = 32;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

// bytesToBase64Url 将字节数组编码为无填充 base64url 字符串。
// bytesToBase64Url encodes a byte array as an unpadded base64url string.
function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// base64UrlToBytes 解码 base64url 字符串，格式非法时返回 null。
// base64UrlToBytes decodes a base64url string, returning null when malformed.
function base64UrlToBytes(value) {
  if (typeof value !== "string" || !BASE64URL_RE.test(value)) {
    return null;
  }
  if (value.length % 4 === 1) {
    return null;
  }

  const padding = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + padding;
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

// importHmacKey 从文本密钥导入 HMAC-SHA256 密钥。
// importHmacKey imports an HMAC-SHA256 key from a text secret.
async function importHmacKey(secret, usages) {
  return globalThis.crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    HMAC_ALGORITHM,
    false,
    usages
  );
}

// invalidResult 构造校验失败结果，区分过期与其余非法情形。
// invalidResult builds a failed verification result, separating expiry from other errors.
function invalidResult(reason) {
  return { valid: false, reason };
}

// createConfirmToken 生成包含 email、topics 与 exp 的 HMAC 确认令牌。
// createConfirmToken signs email, topics, and exp into an HMAC confirmation token.
export async function createConfirmToken({ email, topics, exp }, secret) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new Error("CONFIRM_HMAC_SECRET is required");
  }

  // 规范化输入，确保令牌载荷是确定的规范形态。
  // Normalize inputs so the token payload always has a canonical shape.
  const normalizedEmail = normalizeEmail(email);
  const normalizedTopics = normalizeTopics(topics);
  if (!normalizedEmail) {
    throw new Error("Invalid email");
  }
  if (!normalizedTopics) {
    throw new Error("Invalid topics");
  }
  if (!Number.isInteger(exp) || exp <= 0) {
    throw new Error("Invalid expiration");
  }

  const payload = { email: normalizedEmail, topics: normalizedTopics, exp };
  const payloadBytes = textEncoder.encode(JSON.stringify(payload));
  const payloadPart = bytesToBase64Url(payloadBytes);

  // 对载荷部分的 ASCII 字节做 HMAC-SHA256。
  // Compute HMAC-SHA256 over the ASCII bytes of the encoded payload part.
  const key = await importHmacKey(secret, ["sign"]);
  const signature = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(payloadPart)
  );
  const signaturePart = bytesToBase64Url(new Uint8Array(signature));
  return `${payloadPart}${TOKEN_SEPARATOR}${signaturePart}`;
}

// verifyConfirmTokenDetailed 校验令牌并返回载荷或失败原因（invalid / expired）。
// verifyConfirmTokenDetailed verifies a token and returns a payload or invalid / expired.
export async function verifyConfirmTokenDetailed(
  token,
  secret,
  nowSec = Math.floor(Date.now() / 1000)
) {
  if (typeof token !== "string" || token.length === 0) {
    return invalidResult("invalid");
  }
  if (typeof secret !== "string" || secret.length === 0) {
    return invalidResult("invalid");
  }

  // 结构校验：恰好两段、均为合法 base64url、签名为 32 字节。
  // Structure check: exactly two base64url parts with a 32-byte signature.
  const parts = token.split(TOKEN_SEPARATOR);
  if (parts.length !== 2) {
    return invalidResult("invalid");
  }
  const [payloadPart, signaturePart] = parts;
  if (!BASE64URL_RE.test(payloadPart) || !BASE64URL_RE.test(signaturePart)) {
    return invalidResult("invalid");
  }
  const signatureBytes = base64UrlToBytes(signaturePart);
  if (!signatureBytes || signatureBytes.length !== SIGNATURE_LENGTH) {
    return invalidResult("invalid");
  }

  // 先做恒定时间签名验证，再解析载荷，避免处理未认证数据。
  // Verify the signature in constant time before parsing any unauthenticated payload.
  let signatureValid = false;
  try {
    const key = await importHmacKey(secret, ["verify"]);
    signatureValid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      signatureBytes,
      textEncoder.encode(payloadPart)
    );
  } catch {
    return invalidResult("invalid");
  }
  if (!signatureValid) {
    return invalidResult("invalid");
  }

  // 解码并解析已认证的 JSON 载荷。
  // Decode and parse the authenticated JSON payload.
  const payloadBytes = base64UrlToBytes(payloadPart);
  if (!payloadBytes) {
    return invalidResult("invalid");
  }
  let payload;
  try {
    payload = JSON.parse(textDecoder.decode(payloadBytes));
  } catch {
    return invalidResult("invalid");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return invalidResult("invalid");
  }

  // 校验邮箱与主题字段，要求它们已经是规范形态。
  // Validate email and topics, requiring them to already be in canonical form.
  const normalizedEmail = normalizeEmail(payload.email);
  if (!normalizedEmail || normalizedEmail !== payload.email) {
    return invalidResult("invalid");
  }
  if (!Array.isArray(payload.topics)) {
    return invalidResult("invalid");
  }
  for (const topic of payload.topics) {
    if (typeof topic !== "string" || !ALLOWED_TOPICS.includes(topic)) {
      return invalidResult("invalid");
    }
  }
  const normalizedTopics = normalizeTopics(payload.topics);
  if (!normalizedTopics) {
    return invalidResult("invalid");
  }
  if (!Number.isInteger(payload.exp) || payload.exp <= 0) {
    return invalidResult("invalid");
  }

  // 过期判定使用严格大于：exp <= nowSec 即视为过期。
  // Expiry uses a strict boundary: exp <= nowSec is treated as expired.
  const now = Number.isFinite(nowSec) ? nowSec : Math.floor(Date.now() / 1000);
  if (payload.exp <= now) {
    return invalidResult("expired");
  }

  return {
    valid: true,
    payload: {
      email: normalizedEmail,
      topics: normalizedTopics,
      exp: payload.exp,
    },
  };
}

// verifyConfirmToken 校验令牌，成功返回 { email, topics, exp }，失败返回 null。
// verifyConfirmToken returns { email, topics, exp } when valid and null otherwise.
export async function verifyConfirmToken(token, secret, nowSec) {
  const result = await verifyConfirmTokenDetailed(token, secret, nowSec);
  return result.valid ? result.payload : null;
}
