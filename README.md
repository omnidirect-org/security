![License](https://img.shields.io/badge/license-Apache--2.0-lightgrey?style=flat-square)
![Security](https://img.shields.io/badge/Security-Portal-2f81f7?style=flat-square)

English | [中文](README.zh-CN.md)

# Omnidirectional Foundation Security Portal

> Static security portal and notification service for security.ofqfw.org and its read-only spare mirror security-spare.ofqfw.org.

## Introduction

The security portal publishes Omnidirectional Foundation security advisories and coordinated disclosure contacts. It runs as a native Node.js 20+ static and API server (`server.mjs`) and builds a read-only GitHub Pages spare mirror at `security-spare.ofqfw.org`. Advisories come from one canonical JSON file; the builder generates the home page, per-advisory pages, an Atom 1.0 feed, a public JSON index, and RFC 9116 `security.txt`.

## Prerequisites

- Node.js 20+ (build script, native server, and `node:test` use Node.js built-ins only)
- A native Node.js host with Web Crypto for the primary server
- A Resend account with a verified sending domain, one segment, and two topics for `security` and `maintenance`
- Optional `RATE_LIMIT_KV` binding; the native server provides an in-memory TTL KV for rate limiting

## Features

- Bilingual English / Simplified Chinese interface with persisted language (`localStorage.of_lang`) and light / dark theme (`localStorage.of_theme`)
- Advisory archive rendered from `data/advisories.json`, including empty archive state, detail pages, `/atom.xml`, and `/advisories.json`
- RFC 9116 `/.well-known/security.txt` and favicon shared with the foundation site
- Double opt-in email subscription for Security Advisories (`security`) and Service Maintenance (`maintenance`) topics
- Stateless HMAC-SHA256 confirmation tokens with 24-hour expiry and constant-time verification via Web Crypto
- Cloudflare Turnstile human verification with server-side `siteverify` and hostname check
- Resend REST API integration without an SDK, including bare-array `PATCH /contacts/{email}/topics` updates
- Optional KV rate limiting: one confirmation email per email address per 10 minutes and 10 requests per IP per hour
- CSP set directly on responses by `server.mjs` (primary) and `_headers` emitted for static builds; spare build with `CNAME`, `.nojekyll`, `noindex, nofollow`, and canonical links pointing to the primary origin
- Zero third-party runtime dependencies

## Examples

Add advisories to `data/advisories.json` using this schema:

```json
{
  "id": "GHSA-xxxx-xxxx-xxxx",
  "title": "Advisory title in English",
  "title_zh": "中文通告标题",
  "project": "dnsyn",
  "severity": "high",
  "affected": "<1.2.3",
  "fixed": "1.2.3",
  "published_at": "2026-12-22T00:00:00.000Z",
  "ghsa_url": "https://github.com/omnidirect-org/dnsyn/security/advisories/GHSA-xxxx-xxxx-xxxx",
  "cve": "CVE-2026-0000",
  "summary": "Short English summary.",
  "summary_zh": "简短中文摘要。"
}
```

Schema fields: `{ id, title, title_zh, project, severity, affected, fixed, published_at, ghsa_url, cve, summary, summary_zh }`. `id` must start with an ASCII letter or digit and may contain only letters, digits, `.`, `_`, and `-`; `ghsa_url` must use `https://` when present; `published_at` must be a parseable date.

Build both targets into temporary directories:

```sh
node scripts/build.mjs --mode=primary --out=build-primary
node scripts/build.mjs --mode=spare --out=build-spare
```

## Architecture / Tech Stack

| Path | Responsibility |
| --- | --- |
| `data/advisories.json` | Single source of truth for published advisories |
| `scripts/build.mjs` | CLI builder for primary and spare modes |
| `scripts/templates.mjs` | Shared page shell, brand mark, favicon, `_headers`, and `security.txt` |
| `scripts/views.mjs` | Home page, advisory detail page, and Atom feed views |
| `site/styles.css`, `site/app.js` | Static styles and client language, theme, and subscription logic |
| `lib/validation.js` | Email and topic normalization |
| `lib/crypto.js` | HMAC-SHA256 confirmation token creation and verification |
| `lib/resend.js` | Resend REST client for confirmation email and contact upsert |
| `lib/turnstile.js` | Cloudflare Turnstile `siteverify` client |
| `lib/ratelimit.js` | KV-backed per-email cooldown and per-IP hourly cap |
| `functions/api/subscribe.js` | `POST /api/subscribe` handler |
| `functions/api/confirm.js` | `GET /api/confirm` handler |
| `server.mjs` | Native Node.js 20+ server for `/api/subscribe`, `/api/confirm`, `/healthz`, and static files |
| `.github/workflows/deploy-spare.yml` | GitHub Pages spare mirror deployment |

Subscription flow: `POST /api/subscribe` validates input, verifies the Cloudflare Turnstile token and hostname via `siteverify`, enforces rate limits, signs a 24-hour HMAC token, and sends the confirmation email through Resend. `GET /api/confirm?token=...` verifies the token and upserts the contact; for an existing contact it sends `PATCH /contacts/{email}` with `{ "unsubscribed": false }`, `POST /contacts/{email}/segments/{segment_id}`, and `PATCH /contacts/{email}/topics` with a bare JSON array of `{ id, subscription }` objects.

## Commands

| Command | Purpose |
| --- | --- |
| `node scripts/build.mjs --mode=primary` | Build primary site into `dist/` |
| `node scripts/build.mjs --mode=spare` | Build spare mirror into `dist/` |
| `node server.mjs` | Run the native Node.js server (after building `dist/`) |
| `node --test test/*.test.js` | Run unit and build tests |
| `pnpm run build` | Alias for primary build |
| `pnpm run build:spare` | Alias for spare build |
| `pnpm start` | Alias for running the native server |
| `pnpm test` | Alias for test command |

## Security

- The subscription endpoint collects email addresses and topic preferences and sends them to the Resend API. Contacts are stored in the configured Resend segment and topics.
- Turnstile tokens and the client IP are sent to `https://challenges.cloudflare.com/turnstile/v0/siteverify`; the response must report `success: true` and hostname `security.ofqfw.org`.
- When `RATE_LIMIT_KV` is bound, KV stores SHA-256 hashes of email addresses and IP addresses with TTLs (600 s and 3600 s); raw values are not written to KV.
- Required secrets are `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, and `CONFIRM_HMAC_SECRET`; `TURNSTILE_SITE_KEY` is public and embedded by the static builder (defaults to the production site key when unset). Configure them through the environment and never commit them. `.env.example` lists variable names with placeholders.
- Static build output contains no secrets.
- See [SECURITY.md](SECURITY.md) for reporting and scope.

## Documentation

| Document | Purpose |
| --- | --- |
| [SECURITY.md](SECURITY.md) | Security policy, reporting channels, and scope |
| [README.zh-CN.md](README.zh-CN.md) | Chinese translation of this README |

## Honest Limitations

- Unit tests use injected `fetch` implementations and in-memory KV fakes; live native server deployments and Resend API calls are not exercised by automated tests.
- Resend segment and topic IDs are not validated at build time; wrong IDs fail at runtime when the API rejects a request.
- In native `server.mjs` mode, rate limiting uses a single-process in-memory TTL store (`createMemoryTtlKv`) when `RATE_LIMIT_KV` is not injected; counters reset on process restart and are not shared across multiple processes. If a custom `RATE_LIMIT_KV` backend fails, requests fail closed as HTTP 500.
- The confirmation endpoint is idempotent and a valid link can be reopened until its 24-hour expiry.
- No broadcast scheduler or unsubscribe endpoint is included; broadcasts are sent through Resend, and unsubscribe handling relies on Resend broadcast links.
- The spare mirror is static-only and has no subscription form or API endpoints; it must be rebuilt and redeployed after advisory or content changes.
- Email delivery depends on Resend and recipient mail providers; delivery is not guaranteed.

## License & Disclaimer

Code (including scripts, configuration, templates, and CI) is released under the [Apache License 2.0](LICENSE). Documentation, text, images, data, and other non-code content are licensed under [CC BY-NC-SA 4.0](LICENSE-CONTENT).

This project is developed and maintained by individual contributors on a voluntary, non-commercial basis.

This software is provided "as is", without warranty of any kind, express or implied. The authors are not liable for any damage arising from its use, including but not limited to data loss, system damage, or security incidents. See the [LICENSE](LICENSE) file for the full terms.

Operating the subscription service sends subscriber email addresses and topic preferences to Resend. Operators must configure server secrets, verify the Resend sending domain, protect the rate-limit store, and enable GitHub Private Vulnerability Reporting on each repository. Subscriptions only become active after confirmation, and no protection is offered against upstream provider outages, delivery failures, or account suspension. See [Honest Limitations](#honest-limitations).

The authors have no obligation to provide support, updates, or security fixes. To report a vulnerability, follow [SECURITY.md](SECURITY.md).

Any commercial entity using this software is solely responsible for its own compliance with applicable laws and regulations, including but not limited to the EU Cyber Resilience Act (CRA) and any other regional requirements.
