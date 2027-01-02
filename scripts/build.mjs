// 静态站点构建脚本：读取 data/advisories.json 并生成主站或备用镜像产物。
// Static site builder: reads data/advisories.json and emits primary or spare mirror output.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import {
  FAVICON_SVG,
  HEADERS_TXT,
  PRIMARY_ORIGIN,
  SECURITY_TXT,
  SPARE_HOSTNAME,
  toIsoDate,
} from "./templates.mjs";
import { renderAdvisoryPage, renderAtomFeed, renderIndexPage } from "./views.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "..");
const DATA_FILE = path.join(PROJECT_ROOT, "data", "advisories.json");
const SITE_DIR = path.join(PROJECT_ROOT, "site");
const VALID_MODES = new Set(["primary", "spare"]);
const ADVISORY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// parseArgs 解析 --mode 与 --out 命令行参数。
// parseArgs parses the --mode and --out command-line flags.
function parseArgs(argv) {
  let mode = "primary";
  let out = "dist";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--mode" || arg.startsWith("--mode=")) {
      mode = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[(i += 1)];
    } else if (arg === "--out" || arg.startsWith("--out=")) {
      out = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[(i += 1)];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!VALID_MODES.has(mode)) {
    throw new Error(`Invalid --mode value: ${String(mode)} (expected primary or spare)`);
  }
  if (typeof out !== "string" || out.trim().length === 0) {
    throw new Error("Invalid --out value");
  }

  return { mode, out };
}

// validateAdvisories 校验并规范化通告数据，阻止非法 ID 与危险链接。
// validateAdvisories validates and normalizes advisory data, rejecting bad ids and links.
export function validateAdvisories(raw) {
  if (!Array.isArray(raw)) {
    throw new Error("data/advisories.json must contain a JSON array");
  }

  const seenIds = new Set();
  const advisories = raw.map((item, index) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Advisory at index ${index} must be an object`);
    }

    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!ADVISORY_ID_RE.test(id)) {
      throw new Error(`Advisory at index ${index} has an invalid id`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate advisory id: ${id}`);
    }
    seenIds.add(id);

    const required = ["title", "project", "severity", "published_at", "summary"];
    for (const field of required) {
      if (typeof item[field] !== "string" || item[field].trim().length === 0) {
        throw new Error(`Advisory ${id} is missing required field: ${field}`);
      }
    }
    if (Number.isNaN(Date.parse(item.published_at))) {
      throw new Error(`Advisory ${id} has an invalid published_at date`);
    }

    const optional = ["title_zh", "summary_zh", "affected", "fixed", "ghsa_url", "cve"];
    for (const field of optional) {
      if (item[field] !== undefined && typeof item[field] !== "string") {
        throw new Error(`Advisory ${id} field ${field} must be a string`);
      }
    }

    const ghsaUrl = item.ghsa_url || "";
    if (ghsaUrl.length > 0 && !ghsaUrl.startsWith("https://")) {
      throw new Error(`Advisory ${id} ghsa_url must use https://`);
    }

    return {
      id,
      title: item.title,
      title_zh: item.title_zh || "",
      project: item.project,
      severity: item.severity,
      affected: item.affected || "",
      fixed: item.fixed || "",
      published_at: item.published_at,
      ghsa_url: ghsaUrl,
      cve: item.cve || "",
      summary: item.summary,
      summary_zh: item.summary_zh || "",
    };
  });

  // 按发布时间倒序排列，同日按 id 稳定排序。
  // Sort newest first, with id as a stable tie-breaker for equal dates.
  return advisories.sort(
    (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || a.id.localeCompare(b.id)
  );
}

// loadAdvisories 从 data/advisories.json 读取并校验通告数组。
// loadAdvisories reads and validates the advisory array from data/advisories.json.
async function loadAdvisories() {
  const text = await readFile(DATA_FILE, "utf8");
  return validateAdvisories(JSON.parse(text));
}

// writeOutput 写入单个构建产物，必要时创建父目录。
// writeOutput writes one build artifact, creating parent directories as needed.
async function writeOutput(outDir, relativePath, content) {
  const target = path.join(outDir, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content, "utf8");
}

// buildSite 生成完整静态产物，按模式写入 _headers 或 CNAME/.nojekyll。
// buildSite generates all static files and writes mode-specific headers or CNAME files.
export async function buildSite({ mode = "primary", outDir, advisories, now = new Date() }) {
  if (!VALID_MODES.has(mode)) {
    throw new Error(`Invalid build mode: ${String(mode)}`);
  }

  const sorted = validateAdvisories(advisories);
  await mkdir(outDir, { recursive: true });

  const styles = await readFile(path.join(SITE_DIR, "styles.css"), "utf8");
  const app = await readFile(path.join(SITE_DIR, "app.js"), "utf8");

  // 首页与每则通告详情页。
  // Home page plus one detail page per advisory.
  await writeOutput(outDir, "index.html", renderIndexPage({ mode, advisories: sorted }));
  for (const advisory of sorted) {
    await writeOutput(
      outDir,
      path.join("advisories", advisory.id, "index.html"),
      renderAdvisoryPage({ mode, advisory })
    );
  }

  // Atom 订阅源：有通告时取最新发布时间，否则取构建时间。
  // Atom feed: use the newest advisory date when present, otherwise the build time.
  const updated = sorted.length > 0 ? toIsoDate(sorted[0].published_at) : now.toISOString();
  await writeOutput(outDir, "atom.xml", renderAtomFeed({ advisories: sorted, updated }));
  await writeOutput(outDir, "advisories.json", `${JSON.stringify(sorted, null, 2)}\n`);
  await writeOutput(outDir, path.join(".well-known", "security.txt"), SECURITY_TXT);
  await writeOutput(outDir, "favicon.svg", FAVICON_SVG);
  await writeOutput(outDir, "styles.css", styles);
  await writeOutput(outDir, "app.js", app);

  // 模式差异：主站写 _headers，备用镜像写 CNAME 与 .nojekyll。
  // Mode differences: primary writes _headers; spare writes CNAME and .nojekyll.
  if (mode === "primary") {
    await writeOutput(outDir, "_headers", HEADERS_TXT);
  } else {
    await writeOutput(outDir, "CNAME", `${SPARE_HOSTNAME}\n`);
    await writeOutput(outDir, ".nojekyll", "");
  }

  return {
    mode,
    outDir,
    pages: 1 + sorted.length,
    origin: PRIMARY_ORIGIN,
  };
}

// main 解析参数并执行构建，失败时输出简明错误并以非零码退出。
// main parses flags and runs the build, printing a concise error and exiting non-zero on failure.
async function main() {
  const { mode, out } = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(PROJECT_ROOT, out);
  const advisories = await loadAdvisories();
  const result = await buildSite({ mode, outDir, advisories });
  process.stdout.write(
    `Built ${result.mode} site with ${result.pages} HTML page(s) at ${result.outDir}\n`
  );
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isMain = invokedPath === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`Build failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
