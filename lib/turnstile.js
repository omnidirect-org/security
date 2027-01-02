// Cloudflare Turnstile 服务端校验。
// Cloudflare Turnstile server-side verification.
// 调用 siteverify 端点并同时校验 success 与 hostname。
// Calls the siteverify endpoint and checks both success and hostname.

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const DEFAULT_EXPECTED_HOSTNAME = "security.ofqfw.org";

// verifyTurnstile 校验 Turnstile 令牌，通过时返回 true，其余情况返回 false。
// verifyTurnstile verifies a Turnstile token, returning true only when it passes.
export async function verifyTurnstile(
  { token, remoteIp, secret, expectedHostname } = {},
  fetchImpl = fetch
) {
  if (typeof token !== "string" || token.trim().length === 0) {
    return false;
  }
  if (typeof secret !== "string" || secret.length === 0) {
    return false;
  }

  const expected = expectedHostname || DEFAULT_EXPECTED_HOSTNAME;

  // siteverify 接受表单编码请求体，remoteip 仅在已知时附带。
  // siteverify accepts a form-encoded body; include remoteip only when known.
  const params = new URLSearchParams();
  params.set("secret", secret);
  params.set("response", token.trim());
  if (typeof remoteIp === "string" && remoteIp.trim().length > 0) {
    params.set("remoteip", remoteIp.trim());
  }

  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    if (!response.ok) {
      return false;
    }
    const data = await response.json();
    return Boolean(data && data.success === true && data.hostname === expected);
  } catch {
    return false;
  }
}
