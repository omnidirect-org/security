# Security Policy / 安全策略

## Supported versions / 支持版本

The latest published release of each project receives security fixes. Older releases are supported only at the maintainers' discretion.

每个项目的最新已发布版本接收安全修复。更早版本仅在维护者酌情决定下提供支持。

## Reporting a vulnerability / 报告漏洞

Report vulnerabilities through GitHub Private Vulnerability Reporting for the affected repository, or email security@ofqfw.org.

请通过受影响仓库的 GitHub 私下漏洞报告（Private Vulnerability Reporting）提交漏洞，或发送邮件至 security@ofqfw.org。

- dnsyn: https://github.com/omnidirect-org/dnsyn/security/advisories/new
- emberyn: https://github.com/omnidirect-org/emberyn/security/advisories/new
- burryn: https://github.com/omnidirect-org/burryn/security/advisories/new
- status: https://github.com/omnidirect-org/status/security/advisories/new
- security: https://github.com/omnidirect-org/security/security/advisories/new

Enabling GitHub Private Vulnerability Reporting in repository settings is a release step; this file does not enable it.

在仓库设置中启用 GitHub 私下漏洞报告属于发布步骤，本文件本身不会启用该功能。

Response is not guaranteed.

不保证响应。

## Scope / 范围

- Email addresses, topic preferences, and confirmation tokens processed by `/api/subscribe` and `/api/confirm`; contact records are stored in the configured Resend segment and topics.
- 由 `/api/subscribe` 与 `/api/confirm` 处理的邮箱地址、主题偏好与确认令牌；联系人记录保存在配置的 Resend 分组与主题中。
- Turnstile tokens and client IP addresses sent to `https://challenges.cloudflare.com/turnstile/v0/siteverify`, including the `success` and `security.ofqfw.org` hostname checks.
- 发送至 `https://challenges.cloudflare.com/turnstile/v0/siteverify` 的 Turnstile 令牌与客户端 IP 地址，包括 `success` 与 `security.ofqfw.org` 主机名校验。
- `RATE_LIMIT_KV` entries containing SHA-256 hashes of email addresses and IP addresses with 600-second and 3600-second TTLs.
- `RATE_LIMIT_KV` 中保存的邮箱地址与 IP 地址 SHA-256 哈希条目及其 600 秒与 3600 秒 TTL。
- Secrets `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, and `CONFIRM_HMAC_SECRET`; static build output contains no secrets.
- 密钥 `RESEND_API_KEY`、`TURNSTILE_SECRET_KEY` 与 `CONFIRM_HMAC_SECRET`；静态构建产物不包含密钥。
- Static site headers, generated links, HMAC confirmation token integrity and expiry, and double opt-in behavior.
- 静态站点响应头、生成的链接、HMAC 确认令牌完整性与过期判定，以及双重确认行为。

## Out of scope / 不适用范围

- Vulnerabilities in Cloudflare, Resend, GitHub, or other upstream providers.
- Cloudflare、Resend、GitHub 或其他上游服务提供商的漏洞。
- Bulk subscription attempts, spam, or denial of service that relies only on provider-side quotas rather than an application flaw.
- 仅依赖服务商配额而非应用缺陷的批量订阅、垃圾邮件或拒绝服务。
- Attacks requiring compromised credentials, devices, or browser extensions.
- 需要已泄露凭证、设备或被入侵浏览器扩展的攻击。
- Social engineering against maintainers or subscribers.
- 针对维护者或订阅者的社会工程。
- Theoretical reports without a demonstrable security impact.
- 没有可证明安全影响的理论性报告。

## Disclaimer / 免责声明

This software is provided "as is", without warranty of any kind, express or implied. The authors are not liable for any damage arising from its use, including but not limited to data loss, system damage, or security incidents. See the [LICENSE](LICENSE) file for the full terms.

本软件按“原样”提供，不附带任何明示或暗示的担保。作者不对因使用本软件造成的任何损害承担责任，包括但不限于数据丢失、系统损坏或安全事件。完整条款见 [LICENSE](LICENSE)。

Any commercial entity using this software is solely responsible for its own compliance with applicable laws and regulations, including but not limited to the EU Cyber Resilience Act (CRA) and any other regional requirements.

任何使用本软件的商业实体自行负责遵守适用的法律法规，包括但不限于欧盟《网络韧性法案》（CRA）及其他地区要求。
