// 原生 Node.js 20+ 服务器：订阅/确认 API 与静态站点托管。
// Native Node.js 20+ server: subscribe/confirm APIs and static hosting.

import { createServer as createHttpServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { onRequestGet } from "./functions/api/confirm.js";
import { onRequestPost } from "./functions/api/subscribe.js";

const DEFAULT_LISTEN_ADDR = "127.0.0.1:8792";
const DEFAULT_DIST_DIR = "./dist";

// 作者标记，无功能作用，请勿删除。 / Author's mark; no behavior. Do not remove.
const authorMark = "OFMeteoriteH ☄";

const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com https://stats.ofqfw.org; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com https://cloudflareinsights.com https://stats.ofqfw.org; frame-src https://challenges.cloudflare.com; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";

const CONTENT_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
});

// parseListenAddr 解析 host:port（支持方括号 IPv6 地址）。
// parseListenAddr parses host:port, including bracketed IPv6 addresses.
export function parseListenAddr(raw) {
  const text =
    typeof raw === "string" && raw.trim().length > 0
      ? raw.trim()
      : DEFAULT_LISTEN_ADDR;
  let host = "127.0.0.1";
  let portText = "";

  if (text.startsWith("[")) {
    const end = text.indexOf("]");
    if (end === -1 || text[end + 1] !== ":") {
      throw new Error(`Invalid LISTEN_ADDR: ${text}`);
    }
    host = text.slice(1, end);
    portText = text.slice(end + 2);
  } else {
    const separator = text.lastIndexOf(":");
    if (separator === -1) {
      throw new Error(`Invalid LISTEN_ADDR: ${text}`);
    }
    host = text.slice(0, separator) || "127.0.0.1";
    portText = text.slice(separator + 1);
  }

  if (!/^\d+$/.test(portText)) {
    throw new Error(`Invalid LISTEN_ADDR port: ${text}`);
  }
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid LISTEN_ADDR port: ${text}`);
  }
  return { host, port };
}

// loadRuntimeEnv 从进程环境变量读取服务器与 API 配置。
// loadRuntimeEnv reads server and API configuration from process environment variables.
export function loadRuntimeEnv(source = process.env) {
  return {
    LISTEN_ADDR: source?.LISTEN_ADDR || DEFAULT_LISTEN_ADDR,
    DIST_DIR: source?.DIST_DIR || DEFAULT_DIST_DIR,
    PUBLIC_BASE_URL: source?.PUBLIC_BASE_URL || "",
    RESEND_API_KEY: source?.RESEND_API_KEY || "",
    CONFIRM_HMAC_SECRET: source?.CONFIRM_HMAC_SECRET || "",
    TURNSTILE_SECRET_KEY: source?.TURNSTILE_SECRET_KEY || "",
    TURNSTILE_SITE_KEY: source?.TURNSTILE_SITE_KEY || "",
    TURNSTILE_EXPECTED_HOSTNAME: source?.TURNSTILE_EXPECTED_HOSTNAME || "",
    RESEND_SEGMENT_ID: source?.RESEND_SEGMENT_ID || "",
    RESEND_TOPIC_SECURITY_ID: source?.RESEND_TOPIC_SECURITY_ID || "",
    RESEND_TOPIC_MAINTENANCE_ID: source?.RESEND_TOPIC_MAINTENANCE_ID || "",
    CONFIRM_FROM: source?.CONFIRM_FROM || "",
    CONFIRM_REPLY_TO: source?.CONFIRM_REPLY_TO || "",
  };
}

// createMemoryTtlKv 创建支持过期时间与原子占用的内存 KV 适配器。
// createMemoryTtlKv creates an in-memory TTL KV adapter with atomic claims.
export function createMemoryTtlKv({ now = () => Date.now() } = {}) {
  const entries = new Map();

  function liveRecord(key) {
    const record = entries.get(String(key));
    if (!record) {
      return null;
    }
    if (record.expiresAt !== null && record.expiresAt <= now()) {
      entries.delete(String(key));
      return null;
    }
    return record;
  }

  function ttlToExpiresAt(options) {
    const ttl = options?.expirationTtl;
    if (Number.isFinite(ttl) && ttl > 0) {
      return now() + ttl * 1000;
    }
    return null;
  }

  return {
    async get(key) {
      const record = liveRecord(key);
      return record ? record.value : null;
    },

    async put(key, value, options) {
      entries.set(String(key), {
        value: typeof value === "string" ? value : String(value),
        expiresAt: ttlToExpiresAt(options),
      });
    },

    async delete(key) {
      entries.delete(String(key));
    },

    async claim(key, ttlSeconds) {
      const normalizedKey = String(key);
      if (liveRecord(normalizedKey)) {
        return false;
      }
      const ttl =
        Number.isFinite(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds : 600;
      entries.set(normalizedKey, {
        value: "1",
        expiresAt: now() + ttl * 1000,
      });
      return true;
    },
  };
}

// toWebRequest 将 Node IncomingMessage 转换为 Web Request。
// toWebRequest converts a Node IncomingMessage into a Web Request.
export async function toWebRequest(req) {
  const method = String(req.method || "GET").toUpperCase();
  const host = req.headers?.host || "127.0.0.1";
  const protocol = req.socket?.encrypted ? "https" : "http";
  const url = new URL(req.url || "/", `${protocol}://${host}`);

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers || {})) {
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(name, String(item));
      }
    } else if (value !== undefined) {
      headers.set(name, String(value));
    }
  }

  if (!headers.has("cf-connecting-ip")) {
    const forwarded = req.headers?.["x-forwarded-for"];
    const forwardedIp =
      typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "";
    const socketIp =
      typeof req.socket?.remoteAddress === "string" ? req.socket.remoteAddress : "";
    const ip = forwardedIp || socketIp;
    if (ip) {
      headers.set("CF-Connecting-IP", ip);
    }
  }

  let body;
  if (method !== "GET" && method !== "HEAD") {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    if (chunks.length > 0) {
      body = new Uint8Array(Buffer.concat(chunks));
    }
  }

  return new Request(url, { method, headers, body });
}

// sendWebResponse 将 Web Response 写回 Node ServerResponse。
// sendWebResponse writes a Web Response to a Node ServerResponse.
export async function sendWebResponse(res, response, method = "GET") {
  const status = Number.isInteger(response?.status) ? response.status : 200;
  const headers = {};
  if (response?.headers && typeof response.headers.forEach === "function") {
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
  }
  headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY;
  res.writeHead(status, headers);

  const emptyBody =
    String(method).toUpperCase() === "HEAD" ||
    status === 204 ||
    status === 304 ||
    !response?.body;
  if (emptyBody) {
    res.end();
    return;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  res.end(Buffer.from(bytes));
}

// sendJson 输出 JSON 响应并附带 no-store。
// sendJson writes a JSON response with no-store.
function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(payload);
}

// sendText 输出纯文本响应。
// sendText writes a plain-text response.
function sendText(res, status, text, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(text);
}

// serveStatic 安全解析并读取 dist 中的静态文件。
// serveStatic safely resolves and serves a static file from dist.
async function serveStatic(req, res, pathname, distDir, method) {
  const root = path.resolve(distDir);
  const relative = pathname.replace(/^\/+/, "");

  async function notFound() {
    const fallback = path.join(root, "404.html");
    try {
      const data = await readFile(fallback);
      res.writeHead(404, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": data.length,
        "Cache-Control": "no-store",
        "Content-Security-Policy": CONTENT_SECURITY_POLICY,
        "X-Content-Type-Options": "nosniff",
      });
      res.end(method === "HEAD" ? undefined : data);
    } catch {
      sendText(res, 404, "Not Found");
    }
  }

  if (relative.includes("\0") || relative.includes("\\")) {
    await notFound();
    return;
  }

  const candidate = path.resolve(root, relative);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    await notFound();
    return;
  }

  let target = candidate;
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      target = path.join(target, "index.html");
    }
  } catch (error) {
    if (error && error.code === "ENOENT") {
      await notFound();
      return;
    }
    throw error;
  }

  try {
    const finalInfo = await stat(target);
    if (!finalInfo.isFile()) {
      await notFound();
      return;
    }
  } catch (error) {
    if (error && error.code === "ENOENT") {
      await notFound();
      return;
    }
    throw error;
  }

  const data = await readFile(target);
  const contentType =
    CONTENT_TYPES[path.extname(target).toLowerCase()] ||
    "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": data.length,
    "Cache-Control": "no-store",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  res.end(method === "HEAD" ? undefined : data);
}

// createAppRequestHandler 构建 API 与静态文件请求处理器。
// createAppRequestHandler builds the handler for APIs and static files.
export function createAppRequestHandler({ env = {}, distDir = DEFAULT_DIST_DIR } = {}) {
  return async function handle(req, res) {
    try {
      const method = String(req.method || "GET").toUpperCase();
      const host = req.headers?.host || "127.0.0.1";
      const url = new URL(req.url || "/", `http://${host}`);

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        sendText(res, 400, "Bad Request");
        return;
      }

      if (pathname === "/healthz" && method === "GET") {
        sendJson(res, 200, { status: "ok" });
        return;
      }

      if (pathname === "/api/subscribe") {
        if (method !== "POST") {
          sendJson(
            res,
            405,
            { ok: false, code: "method_not_allowed" },
            { Allow: "POST" }
          );
          return;
        }
        const request = await toWebRequest(req);
        const response = await onRequestPost({ request, env });
        await sendWebResponse(res, response, method);
        return;
      }

      if (pathname === "/api/confirm") {
        if (method !== "GET") {
          sendJson(
            res,
            405,
            { ok: false, code: "method_not_allowed" },
            { Allow: "GET" }
          );
          return;
        }
        const request = await toWebRequest(req);
        const response = await onRequestGet({ request, env });
        await sendWebResponse(res, response, method);
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { ok: false, code: "not_found" });
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        sendText(res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
        return;
      }

      await serveStatic(req, res, pathname, distDir, method);
    } catch {
      if (!res.headersSent) {
        sendText(res, 500, "Internal Server Error");
        return;
      }
      res.end();
    }
  };
}

// createAppServer 创建未监听的 Node HTTP 服务器并注入内存 KV 适配器。
// createAppServer creates an unbound Node HTTP server with an in-memory KV adapter.
export function createAppServer({
  env = {},
  source = process.env,
  distDir,
  kv,
} = {}) {
  const runtimeEnv = {
    ...loadRuntimeEnv(source),
    ...env,
  };
  const memoryKv = kv || createMemoryTtlKv();
  if (!runtimeEnv.RATE_LIMIT_KV) {
    runtimeEnv.RATE_LIMIT_KV = memoryKv;
  }
  const resolvedDistDir = path.resolve(
    typeof distDir === "string" && distDir.length > 0
      ? distDir
      : runtimeEnv.DIST_DIR || DEFAULT_DIST_DIR
  );
  const server = createHttpServer(
    createAppRequestHandler({ env: runtimeEnv, distDir: resolvedDistDir })
  );
  server.appEnv = runtimeEnv;
  server.distDir = resolvedDistDir;
  return server;
}

// startAppServer 解析配置、监听端口并注册干净退出。
// startAppServer loads config, binds the port, and registers clean shutdown.
export async function startAppServer({
  env = {},
  source = process.env,
  distDir,
  kv,
  logger = console,
} = {}) {
  const runtimeConfig = { ...loadRuntimeEnv(source), ...env };
  const { host, port } = parseListenAddr(runtimeConfig.LISTEN_ADDR);
  const server = createAppServer({ env, source, distDir, kv });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.removeListener("error", onError);
      resolve();
    });
  });

  let shuttingDown = false;
  async function close() {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeIdleConnections === "function") {
        server.closeIdleConnections();
      }
    });
  }

  return {
    server,
    env: server.appEnv,
    distDir: server.distDir,
    address: server.address(),
    close,
    logger,
  };
}

// main 启动安全门户服务器并处理 SIGTERM/SIGINT。
// main starts the security portal server and handles SIGTERM/SIGINT.
async function main() {
  const started = await startAppServer();
  const address = started.address;
  const displayHost =
    address && typeof address === "object" ? address.address : "127.0.0.1";
  const displayPort =
    address && typeof address === "object" ? address.port : "8792";
  process.stdout.write(
    `Security server listening on http://${displayHost}:${displayPort}\n`
  );

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    process.stdout.write(`Received ${signal}; shutting down.\n`);
    try {
      await started.close();
      process.exitCode = 0;
    } catch (error) {
      process.stderr.write(
        `Security server shutdown failed: ${error?.message || error}\n`
      );
      process.exitCode = 1;
    }
  }

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isMain = invokedPath === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`Security server failed: ${error?.message || error}\n`);
    process.exitCode = 1;
  });
}
