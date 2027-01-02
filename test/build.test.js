// build.mjs 集成测试：主站与备用镜像产物、订阅源、security.txt 与通告详情页。
// Integration tests for build.mjs: primary and spare output, feeds, security.txt, detail pages.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildSite, validateAdvisories } from "../scripts/build.mjs";
import { TURNSTILE_SITEKEY } from "../scripts/templates.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "build.mjs");
const tempDirs = [];

async function makeTempDir(label) {
  const dir = await mkdtemp(path.join(os.tmpdir(), `ofqfw-security-${label}-`));
  tempDirs.push(dir);
  return dir;
}

async function runBuild(mode, outDir) {
  const result = await execFileAsync(
    process.execPath,
    [SCRIPT, `--mode=${mode}`, `--out=${outDir}`],
    { cwd: ROOT }
  );
  return result;
}

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function read(outDir, relativePath) {
  return readFile(path.join(outDir, relativePath), "utf8");
}

function assertLinkPolicy(html) {
  const anchors = [...html.matchAll(/<a\b([^>]*)>/g)];
  assert.ok(anchors.length > 0);
  for (const match of anchors) {
    const attrs = match[1];
    const hrefMatch = attrs.match(/href="([^"]*)"/);
    assert.ok(hrefMatch, `anchor missing href: ${attrs}`);
    const href = hrefMatch[1].replace(/&amp;/g, "&");
    if (/^https?:\/\//i.test(href)) {
      const host = new URL(href).hostname.toLowerCase();
      const internal = host === "ofqfw.org" || host.endsWith(".ofqfw.org");
      if (internal) {
        assert.equal(
          /target="_blank"/.test(attrs),
          false,
          `ofqfw link must not open a new tab: ${href}`
        );
      } else {
        assert.match(attrs, /target="_blank"/, `external link missing target: ${href}`);
        assert.match(
          attrs,
          /rel="noopener noreferrer"/,
          `external link missing rel: ${href}`
        );
      }
    } else {
      assert.equal(
        /target="_blank"/.test(attrs),
        false,
        `site link must not open a new tab: ${href}`
      );
    }
  }
}

after(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true });
  }
});

test("primary build generates interactive Turnstile form, headers, feeds, and no noindex", async () => {
  const outDir = await makeTempDir("primary");
  const { stdout, stderr } = await runBuild("primary", outDir);
  assert.equal(stderr, "");
  assert.match(stdout, /Built primary site/);

  for (const file of [
    "index.html",
    "_headers",
    "atom.xml",
    "advisories.json",
    ".well-known/security.txt",
    "favicon.svg",
    "styles.css",
    "app.js",
  ]) {
    assert.equal(await exists(path.join(outDir, file)), true, `missing ${file}`);
  }
  assert.equal(await exists(path.join(outDir, "CNAME")), false);

  const html = await read(outDir, "index.html");
  assert.match(html, /<html lang="en"/);
  assert.ok(html.includes('<a class="brand" href="https://www.ofqfw.org/"'));
  assert.ok(html.includes("01 / Notifications"));
  assert.ok(html.includes("01 / 通知"));
  assert.ok(html.includes("02 / Advisories"));
  assert.ok(html.includes("02 / 安全通告"));
  assert.ok(html.includes("03 / Disclosure"));
  assert.ok(html.includes("03 / 漏洞披露"));
  assertLinkPolicy(html);
  assert.ok(html.includes('data-sitekey="' + TURNSTILE_SITEKEY + '"'));
  assert.ok(html.includes("https://challenges.cloudflare.com/turnstile/v0/api.js"));
  assert.ok(html.includes("cf-turnstile"));
  assert.ok(html.includes('id="subscribe-form"'));
  assert.ok(html.includes('action="/api/subscribe"'));
  assert.ok(html.includes('name="email"'));
  assert.ok(html.includes('name="topics" value="security"'));
  assert.ok(html.includes('name="topics" value="maintenance"'));
  assert.ok(html.includes('id="subscribe-status"'));
  assert.ok(html.includes("Security Advisories"));
  assert.ok(html.includes("Service Maintenance"));
  assert.ok(html.includes("Double opt-in required"));
  assert.ok(html.includes("one-click unsubscribe"));
  assert.ok(html.includes("No published security advisories yet"));
  assert.ok(html.includes("暂无已发布的安全通告"));
  assert.ok(html.includes('id="lang-select"'));
  assert.ok(html.includes('id="theme-toggle"'));
  assert.ok(html.includes("localStorage") === false);
  assert.ok(html.includes('href="https://github.com/omnidirect-org/.github/blob/main/SECURITY.md"'));
  assert.ok(html.includes('href="mailto:security@ofqfw.org"'));
  assert.ok(html.includes('href="/.well-known/security.txt"'));
  for (const repo of ["dnsyn", "emberyn", "burryn", "status", "security"]) {
    assert.ok(
      html.includes(`https://github.com/omnidirect-org/${repo}/security/advisories/new`),
      `missing PVR link for ${repo}`
    );
  }
  assert.ok(html.includes('<link rel="canonical" href="https://security.ofqfw.org/">'));
  assert.equal(html.includes("noindex"), false);
  assert.equal(html.includes('name="robots"'), false);

  const headers = await read(outDir, "_headers");
  assert.ok(headers.includes("Content-Security-Policy:"));
  assert.ok(headers.includes("default-src 'self'"));
  assert.ok(headers.includes("script-src 'self' https://challenges.cloudflare.com"));
  assert.ok(headers.includes("connect-src 'self' https://challenges.cloudflare.com"));
  assert.ok(headers.includes("frame-src https://challenges.cloudflare.com"));
  assert.ok(headers.includes("X-Content-Type-Options: nosniff"));
  assert.ok(headers.includes("X-Frame-Options: DENY"));
  assert.ok(headers.includes("Referrer-Policy: strict-origin-when-cross-origin"));

  const app = await read(outDir, "app.js");
  assert.ok(app.includes("cf-turnstile-response"));
  assert.ok(app.includes("turnstile"));

  const atom = await read(outDir, "atom.xml");
  assert.ok(atom.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(atom.includes('<feed xmlns="http://www.w3.org/2005/Atom">'));
  assert.ok(atom.includes("<id>https://security.ofqfw.org/atom.xml</id>"));
  assert.ok(atom.includes("<title>"));
  assert.ok(atom.includes("<updated>"));
  assert.ok(atom.includes('<link rel="self" type="application/atom+xml" href="https://security.ofqfw.org/atom.xml"/>'));
  assert.ok(atom.includes("</feed>"));

  const json = JSON.parse(await read(outDir, "advisories.json"));
  assert.deepEqual(json, []);

  const securityTxt = await read(outDir, ".well-known/security.txt");
  assert.ok(securityTxt.includes("Contact: mailto:security@ofqfw.org"));
  assert.ok(securityTxt.includes("Canonical: https://security.ofqfw.org/.well-known/security.txt"));
  assert.ok(
    securityTxt.includes(
      "Policy: https://github.com/omnidirect-org/.github/blob/main/SECURITY.md"
    )
  );
  assert.ok(securityTxt.includes("Preferred-Languages: en, zh"));
  assert.ok(securityTxt.includes("Expires: 2027-12-22T00:00:00.000Z"));

  const favicon = await read(outDir, "favicon.svg");
  assert.ok(favicon.includes("<svg"));
  assert.ok(favicon.includes('xmlns="http://www.w3.org/2000/svg"'));
});

test("spare build generates CNAME, noindex, canonical, degraded notice, and no Turnstile widget or headers", async () => {
  const outDir = await makeTempDir("spare");
  const { stdout, stderr } = await runBuild("spare", outDir);
  assert.equal(stderr, "");
  assert.match(stdout, /Built spare site/);

  assert.equal((await read(outDir, "CNAME")).trim(), "security-spare.ofqfw.org");
  assert.equal(await exists(path.join(outDir, ".nojekyll")), true);
  assert.equal(await exists(path.join(outDir, "_headers")), false);
  assert.equal(await exists(path.join(outDir, "atom.xml")), true);
  assert.equal(await exists(path.join(outDir, ".well-known", "security.txt")), true);

  const html = await read(outDir, "index.html");
  assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
  assert.ok(html.includes('<link rel="canonical" href="https://security.ofqfw.org/">'));
  assert.ok(html.includes("security-spare.ofqfw.org"));
  assert.ok(html.includes('<a class="brand" href="https://www.ofqfw.org/"'));
  assert.ok(html.includes('href="https://security.ofqfw.org/"'));
  assert.ok(html.includes("https://security.ofqfw.org/"));
  assert.ok(html.includes("https://t.me/omnidirect_org"));
  assert.ok(html.includes("GitHub Security Advisories"));
  assert.ok(html.includes("01 / 通知"));
  assert.ok(html.includes("02 / 安全通告"));
  assert.ok(html.includes("03 / 漏洞披露"));
  assertLinkPolicy(html);
  assert.ok(html.includes("Read-only spare mirror"));
  assert.equal(html.includes("challenges.cloudflare.com"), false);
  assert.equal(html.includes("cf-turnstile"), false);
  assert.equal(html.includes("data-sitekey"), false);
  assert.equal(html.includes("<form"), false);
  assert.equal(html.includes('id="subscribe-form"'), false);
  assert.ok(html.includes("No published security advisories yet"));
  assert.ok(html.includes("暂无已发布的安全通告"));

  const atom = await read(outDir, "atom.xml");
  assert.ok(atom.includes('<feed xmlns="http://www.w3.org/2005/Atom">'));
  assert.ok(atom.includes("<id>https://security.ofqfw.org/atom.xml</id>"));
  assert.ok(atom.includes("</feed>"));
});

test("advisory pages render with escaping, canonical links, and spare noindex", async () => {
  const advisories = [
    {
      id: "GHSA-test-1234",
      title: "Test <script> advisory & details",
      title_zh: "测试通告",
      project: "dnsyn",
      severity: "high",
      affected: "<1.0.0",
      fixed: "1.0.0",
      published_at: "2026-12-01T00:00:00.000Z",
      ghsa_url: "https://github.com/omnidirect-org/dnsyn/security/advisories/GHSA-test-1234",
      cve: "CVE-2026-0001",
      summary: "Summary with <b>markup</b> & symbols",
      summary_zh: "摘要内容",
    },
  ];

  const primaryDir = await makeTempDir("advisory-primary");
  await buildSite({ mode: "primary", outDir: primaryDir, advisories, now: new Date("2026-12-22T00:00:00.000Z") });

  const detail = await read(primaryDir, "advisories/GHSA-test-1234/index.html");
  assertLinkPolicy(detail);
  assert.ok(detail.includes('href="https://security.ofqfw.org/advisories/GHSA-test-1234/"'));
  assert.ok(detail.includes("Test &lt;script&gt; advisory &amp; details"));
  assert.equal(detail.includes("<script> advisory"), false);
  assert.equal(detail.includes("noindex"), false);
  assert.ok(detail.includes("CVE-2026-0001"));
  assert.ok(detail.includes("https://github.com/omnidirect-org/dnsyn/security/advisories/GHSA-test-1234"));

  const index = await read(primaryDir, "index.html");
  assert.ok(index.includes('href="/advisories/GHSA-test-1234/"'));
  assert.ok(index.includes("Test &lt;script&gt; advisory &amp; details"));
  assert.equal(index.includes("No published security advisories yet"), false);

  const atom = await read(primaryDir, "atom.xml");
  assert.ok(atom.includes("<entry>"));
  assert.ok(atom.includes("<id>https://security.ofqfw.org/advisories/GHSA-test-1234/</id>"));
  assert.ok(atom.includes("Test &lt;script&gt; advisory &amp; details"));
  assert.ok(atom.includes("<published>2026-12-01T00:00:00.000Z</published>"));

  const json = JSON.parse(await read(primaryDir, "advisories.json"));
  assert.equal(json.length, 1);
  assert.equal(json[0].id, "GHSA-test-1234");

  const spareDir = await makeTempDir("advisory-spare");
  await buildSite({ mode: "spare", outDir: spareDir, advisories });

  const spareDetail = await read(spareDir, "advisories/GHSA-test-1234/index.html");
  assertLinkPolicy(spareDetail);
  assert.ok(spareDetail.includes('<meta name="robots" content="noindex, nofollow">'));
  assert.ok(spareDetail.includes('href="https://security.ofqfw.org/advisories/GHSA-test-1234/"'));
  assert.equal(spareDetail.includes("challenges.cloudflare.com"), false);
  assert.equal(spareDetail.includes("cf-turnstile"), false);
});

test("validateAdvisories rejects unsafe ids and non-https GHSA links", () => {
  const base = {
    id: "GHSA-ok-1",
    title: "Title",
    project: "dnsyn",
    severity: "moderate",
    published_at: "2026-12-01T00:00:00.000Z",
    summary: "Summary",
  };
  assert.throws(() => validateAdvisories({}), /must contain a JSON array/);
  assert.throws(() => validateAdvisories([{ ...base, id: "../escape" }]), /invalid id/);
  assert.throws(
    () => validateAdvisories([{ ...base, ghsa_url: "javascript:alert(1)" }]),
    /must use https/
  );
  assert.throws(
    () => validateAdvisories([base, { ...base }]),
    /Duplicate advisory id/
  );
  assert.throws(
    () => validateAdvisories([{ ...base, published_at: "not-a-date" }]),
    /invalid published_at/
  );
});
