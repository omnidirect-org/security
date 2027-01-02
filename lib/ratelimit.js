// 基于可选 Workers KV 的订阅限流：邮箱冷却与 IP 小时配额。
// Optional Workers KV rate limiting: per-email cooldown and per-IP hourly cap.
// KV 显式缺失时放行；触发限流时返回 HTTP 429 语义结果。
// Fail open only when KV is explicitly absent; return HTTP 429 semantics when limited.

const EMAIL_COOLDOWN_SECONDS = 600;
const IP_WINDOW_SECONDS = 3600;
const IP_MAX_REQUESTS = 10;
const IP_BUCKET_SECONDS = 3600;
const textEncoder = new TextEncoder();

// sha256Hex 计算 UTF-8 文本的 SHA-256 十六进制摘要。
// sha256Hex computes the SHA-256 hex digest of UTF-8 text.
async function sha256Hex(value) {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(value)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// checkRateLimit 检查邮箱冷却与 IP 配额，允许时写入计数并返回 allowed。
// checkRateLimit checks email cooldown and IP quota, writing counters when allowed.
export async function checkRateLimit(env, { email, ip, now = Date.now() } = {}) {
  // 仅在 KV 绑定显式不存在时放行，便于本地开发与单元测试。
  // Fail open only when the KV binding is explicitly absent for local dev and tests.
  const kv = env && env.RATE_LIMIT_KV;
  if (!kv) {
    return { allowed: true };
  }

  const nowMs = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const hourBucket = Math.floor(nowSec / IP_BUCKET_SECONDS);

  // 先完成只读检查，避免被拒绝的请求仍然占用冷却或配额。
  // Finish read-only checks first so rejected requests do not consume cooldown or quota.
  const emailKey = `rl:email:${await sha256Hex(String(email || "").trim().toLowerCase())}`;
  const emailHit = await kv.get(emailKey);
  if (emailHit !== null && emailHit !== undefined) {
    return { allowed: false, status: 429, reason: "email" };
  }

  const normalizedIp = typeof ip === "string" ? ip.trim() : "";
  let ipKey = null;
  let ipCount = 0;
  if (normalizedIp.length > 0) {
    ipKey = `rl:ip:${await sha256Hex(normalizedIp)}:${hourBucket}`;
    const ipRaw = await kv.get(ipKey);
    ipCount = Number.parseInt(ipRaw ?? "0", 10);
    if (!Number.isFinite(ipCount) || ipCount < 0) {
      ipCount = 0;
    }
    if (ipCount >= IP_MAX_REQUESTS) {
      return { allowed: false, status: 429, reason: "ip" };
    }
  }

  // 两项检查均通过后写入冷却键与 IP 计数键。
  // After both checks pass, write the cooldown key and IP counter key.
  await kv.put(emailKey, "1", { expirationTtl: EMAIL_COOLDOWN_SECONDS });
  if (ipKey) {
    await kv.put(ipKey, String(ipCount + 1), { expirationTtl: IP_WINDOW_SECONDS });
  }
  return { allowed: true };
}
