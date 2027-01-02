![License](https://img.shields.io/badge/license-Apache--2.0-lightgrey?style=flat-square)
![Security](https://img.shields.io/badge/Security-Portal-2f81f7?style=flat-square)

[English](README.md) | 中文

# Omnidirectional Foundation 安全门户

> 面向 security.ofqfw.org 及其只读备用镜像 security-spare.ofqfw.org 的静态安全门户与通知服务。

## 简介

安全门户发布 Omnidirectional Foundation 的安全通告与协调披露渠道。主站可作为原生 Node.js 20+ 静态与 API 服务器（`server.mjs`）运行，并以 GitHub Pages 只读站点部署备用镜像于 `security-spare.ofqfw.org`。安全通告来自唯一的规范 JSON 文件，构建脚本据此生成首页、逐条通告详情页、Atom 1.0 订阅源、公开 JSON 索引与 RFC 9116 `security.txt`。

## 环境要求

- Node.js 20+（构建脚本、原生服务器与 `node:test` 仅使用 Node.js 内置模块）
- 支持 Web Crypto 的原生 Node.js 主机
- Resend 账号，包含已验证的发信域名、一个分组以及 `security` 与 `maintenance` 两个主题
- 可选的 `RATE_LIMIT_KV` 绑定；原生服务器内置内存 TTL KV 用于限流

## 特性

- 英文 / 简体中文双语界面，支持持久化语言（`localStorage.of_lang`）与浅色 / 深色主题（`localStorage.of_theme`）
- 安全通告归档由 `data/advisories.json` 渲染，包含空状态、详情页、`/atom.xml` 与 `/advisories.json`
- 遵循 RFC 9116 的 `/.well-known/security.txt`，并与基金会主站共用 favicon
- 面向安全通告（`security`）与服务维护（`maintenance`）两类主题的双重确认邮件订阅
- 基于 Web Crypto 的无状态 HMAC-SHA256 确认令牌，24 小时过期并采用恒定时间校验
- Cloudflare Turnstile 人机验证，服务端校验 `siteverify` 与主机名
- 不依赖 SDK 的 Resend REST API 集成，包括使用裸 JSON 数组调用 `PATCH /contacts/{email}/topics`
- 可选的 KV 限流：同一邮箱 10 分钟冷却一次确认邮件，同一 IP 每小时最多 10 次请求
- 主站由 `server.mjs` 在响应头直接设置 CSP 并为静态构建输出 `_headers`；备用镜像构建输出 `CNAME`、`.nojekyll`、`noindex, nofollow` 与指向主站的 canonical 链接
- 零第三方运行时依赖

## 示例

按以下 schema 向 `data/advisories.json` 添加通告：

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

Schema 字段：`{ id, title, title_zh, project, severity, affected, fixed, published_at, ghsa_url, cve, summary, summary_zh }`。`id` 必须以 ASCII 字母或数字开头，其余字符仅允许字母、数字、`.`、`_` 与 `-`；存在 `ghsa_url` 时必须使用 `https://`；`published_at` 必须是可解析的日期。

将主站与备用镜像分别构建到临时目录：

```sh
node scripts/build.mjs --mode=primary --out=build-primary
node scripts/build.mjs --mode=spare --out=build-spare
```

## 架构 / 技术栈

| 路径 | 职责 |
| --- | --- |
| `data/advisories.json` | 已发布安全通告的唯一真相来源 |
| `scripts/build.mjs` | 主站与备用镜像模式的 CLI 构建脚本 |
| `scripts/templates.mjs` | 公共页面外壳、品牌标记、favicon、`_headers` 与 `security.txt` |
| `scripts/views.mjs` | 首页、安全通告详情页与 Atom 订阅源视图 |
| `site/styles.css`、`site/app.js` | 静态样式与客户端语言、主题、订阅逻辑 |
| `lib/validation.js` | 邮箱与主题规范化 |
| `lib/crypto.js` | HMAC-SHA256 确认令牌的生成与校验 |
| `lib/resend.js` | 用于确认邮件与联系人写入的 Resend REST 客户端 |
| `lib/turnstile.js` | Cloudflare Turnstile `siteverify` 客户端 |
| `lib/ratelimit.js` | 基于 KV 的邮箱冷却与 IP 小时配额 |
| `functions/api/subscribe.js` | `POST /api/subscribe` 处理函数 |
| `functions/api/confirm.js` | `GET /api/confirm` 处理函数 |
| `server.mjs` | 原生 Node.js 20+ 服务器，提供 `/api/subscribe`、`/api/confirm`、`/healthz` 与静态文件 |
| `.github/workflows/deploy-spare.yml` | GitHub Pages 备用镜像部署工作流 |

订阅流程：`POST /api/subscribe` 校验输入、通过 `siteverify` 验证 Cloudflare Turnstile 令牌与主机名、执行限流、签发 24 小时有效的 HMAC 令牌，并通过 Resend 发送确认邮件。`GET /api/confirm?token=...` 校验令牌后写入联系人；若联系人已存在，则依次调用 `PATCH /contacts/{email}`（请求体 `{ "unsubscribed": false }`）、`POST /contacts/{email}/segments/{segment_id}`，以及请求体为裸 JSON 数组（`{ id, subscription }` 对象数组）的 `PATCH /contacts/{email}/topics`。

## 命令

| 命令 | 用途 |
| --- | --- |
| `node scripts/build.mjs --mode=primary` | 构建主站到 `dist/` |
| `node scripts/build.mjs --mode=spare` | 构建备用镜像到 `dist/` |
| `node server.mjs` | 构建 `dist/` 后运行原生 Node.js 服务器 |
| `node --test test/*.test.js` | 运行单元测试与构建测试 |
| `pnpm run build` | 主站构建别名 |
| `pnpm run build:spare` | 备用镜像构建别名 |
| `pnpm start` | 启动原生服务器别名 |
| `pnpm test` | 测试命令别名 |

## 安全

- 订阅端点收集邮箱地址与主题偏好并发送至 Resend API，联系人保存在配置的 Resend 分组与主题中。
- Turnstile 令牌与客户端 IP 会发送至 `https://challenges.cloudflare.com/turnstile/v0/siteverify`；响应必须为 `success: true` 且主机名为 `security.ofqfw.org`。
- 绑定 `RATE_LIMIT_KV` 时，KV 中保存邮箱地址与 IP 地址的 SHA-256 哈希及 TTL（600 秒与 3600 秒），不写入原始值。
- 必需密钥为 `RESEND_API_KEY`、`TURNSTILE_SECRET_KEY` 与 `CONFIRM_HMAC_SECRET`；`TURNSTILE_SITE_KEY` 为公开值，由静态构建器从环境变量内嵌（未设置时使用生产站点 key 默认值）。通过环境变量配置，永不入库。`.env.example` 仅列出变量名与占位符。
- 静态构建产物不包含任何密钥。
- 报告方式与范围见 [SECURITY.md](SECURITY.md)。

## 文档

| 文档 | 用途 |
| --- | --- |
| [SECURITY.md](SECURITY.md) | 安全策略、报告渠道与范围 |
| [README.md](README.md) | 本 README 的英文权威版本 |

## 已知局限

- 单元测试使用注入的 `fetch` 实现与内存 KV 替身，不覆盖真实原生服务器部署与 Resend API 调用。
- 构建阶段不校验 Resend 分组与主题 ID；错误 ID 会在运行时被 API 拒绝时才暴露。
- 原生 `server.mjs` 模式下，未注入自定义 `RATE_LIMIT_KV` 时使用单进程内存 TTL 存储（`createMemoryTtlKv`）；计数在进程重启后清零，且不在多进程间共享。若自定义 `RATE_LIMIT_KV` 后端报错，请求按 HTTP 500 失败关闭。
- 确认端点具备幂等性，有效链接在 24 小时过期前可重复打开。
- 不包含广播调度器或退订端点；广播通过 Resend 发送，退订依赖 Resend 广播中的退订链接。
- 备用镜像为纯静态站点，不提供订阅表单与 API 端点；通告或内容变更后需要重新构建并部署。
- 邮件送达依赖 Resend 与收件方邮件服务商，不保证必达。

## 许可与免责声明

代码（含脚本、配置、模板与 CI）基于 [Apache License 2.0](LICENSE) 发布。文档、文字、图片、数据及其他非代码内容按 [CC BY-NC-SA 4.0](LICENSE-CONTENT) 许可。

本项目由个人贡献者以自愿、非商业方式开发和维护。

本软件按“原样”提供，不附带任何明示或暗示的担保。作者不对因使用本软件造成的任何损害承担责任，包括但不限于数据丢失、系统损坏或安全事件。完整条款见 [LICENSE](LICENSE)。

运营订阅服务会将订阅者邮箱地址与主题偏好发送给 Resend。运营方必须配置服务器密钥、验证 Resend 发信域名、保护限流存储，并在各仓库启用 GitHub 私下漏洞报告（Private Vulnerability Reporting）。订阅仅在确认后生效，且不对上游服务中断、投递失败或账号封停提供保护。参见[已知局限](#已知局限)。

作者没有提供支持、更新或安全修复的义务。如需报告漏洞，请遵循 [SECURITY.md](SECURITY.md)。

任何使用本软件的商业实体自行负责遵守适用的法律法规，包括但不限于欧盟《网络韧性法案》（CRA）及其他地区要求。
