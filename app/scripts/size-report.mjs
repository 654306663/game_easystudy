import { gzipSync } from "node:zlib";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const distDir = join(appRoot, "dist");
const outDir = join(appRoot, "screenshots");

const MiB = 1024 * 1024;
const LIMITS = {
  initialGzip: 4.0 * MiB, // 首屏（HTML+入口 JS/CSS+manifest）传输预算
  totalGzip: 24.0 * MiB, // 全量 gzip 传输预算
  cacheBytes: 32.0 * MiB, // 资源缓存预算（原始字节口径，含 sw 预缓存）
  singleFile: 4.5 * MiB, // 单文件预算
};

const VIDEO_EXT = new Set([".mp4", ".webm", ".mov", ".avi", ".mkv", ".m4v", ".ogv", ".flv", ".wmv", ".mpeg", ".mpg", ".3gp"]);
const AUDIO_EXT = new Set([".mp3", ".m4a", ".aac", ".ogg", ".oga", ".wav", ".opus", ".flac"]);
const FONT_EXT = new Set([".woff", ".woff2", ".ttf", ".otf"]);

async function walk(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const toPosix = (p) => p.split(sep).join("/");
const fmt = (n) => `${(n / 1024).toFixed(1)} KiB`;

let files;
try {
  files = (await walk(distDir)).sort();
} catch {
  console.error("找不到 dist/，请先运行 npm run build。");
  process.exit(1);
}
if (!files.length) {
  console.error("dist/ 为空，请先运行 npm run build。");
  process.exit(1);
}

const rows = [];
let totalRaw = 0;
let totalGzip = 0;
const byExt = {};
for (const file of files) {
  const rel = toPosix(relative(distDir, file));
  const [buf, info] = await Promise.all([readFile(file), stat(file)]);
  const gz = gzipSync(buf, { level: 9 }).length;
  const ext = extname(file).toLowerCase() || "(none)";
  rows.push({ rel, size: info.size, gz, ext });
  totalRaw += info.size;
  totalGzip += gz;
  const bucket = (byExt[ext] ??= { count: 0, raw: 0, gz: 0 });
  bucket.count += 1;
  bucket.raw += info.size;
  bucket.gz += gz;
}

const video = rows.filter((r) => VIDEO_EXT.has(r.ext));
const audio = rows.filter((r) => AUDIO_EXT.has(r.ext));
const fonts = rows.filter((r) => FONT_EXT.has(r.ext));
const sourceMaps = rows.filter((r) => r.rel.endsWith(".map"));
const swFile = rows.find((r) => r.rel === "sw.js");
const swText = swFile ? await readFile(join(distDir, "sw.js"), "utf8") : "";
const htmlFile = rows.find((r) => r.rel === "index.html");
const htmlText = htmlFile ? await readFile(join(distDir, "index.html"), "utf8") : "";

// "Initial" = HTML shell + the JS/CSS assets it references + manifest.
// All app code is split into hashed assets by Vite; they are loaded on first paint.
const initialRows = rows.filter(
  (r) =>
    r.rel === "index.html" ||
    r.rel === "manifest.webmanifest" ||
    r.rel.startsWith("assets/") && (r.ext === ".js" || r.ext === ".css"),
);
const initialRaw = initialRows.reduce((s, r) => s + r.size, 0);
const initialGzip = initialRows.reduce((s, r) => s + r.gz, 0);
const largest = rows.slice().sort((a, b) => b.size - a.size)[0];
const precacheCount = (swText.match(/^ {2}"\.\//gm) ?? []).length;

const checks = [
  { name: "首屏 gzip ≤ 4.0 MiB", value: initialGzip, limit: LIMITS.initialGzip, ok: initialGzip <= LIMITS.initialGzip, kind: "size" },
  { name: "全量 gzip ≤ 24.0 MiB", value: totalGzip, limit: LIMITS.totalGzip, ok: totalGzip <= LIMITS.totalGzip, kind: "size" },
  { name: "预缓存原始字节 ≤ 32.0 MiB", value: totalRaw, limit: LIMITS.cacheBytes, ok: totalRaw <= LIMITS.cacheBytes, kind: "size" },
  { name: "单文件 ≤ 4.5 MiB", value: largest?.size ?? 0, limit: LIMITS.singleFile, ok: (largest?.size ?? 0) <= LIMITS.singleFile, kind: "size" },
  { name: "无视频文件", value: video.length, limit: 0, ok: video.length === 0, kind: "count" },
  { name: "无音频/字体等媒体下载", value: audio.length + fonts.length, limit: 0, ok: audio.length + fonts.length === 0, kind: "count" },
  { name: "无 source map", value: sourceMaps.length, limit: 0, ok: sourceMaps.length === 0, kind: "count" },
  {
    name: "Service Worker 已注入版本与预缓存",
    value: precacheCount,
    limit: 1,
    ok: Boolean(swFile) && !swText.includes("__BUILD_VERSION__") && !swText.includes("__PRECACHE_MANIFEST__") && precacheCount > 5,
    kind: "count",
  },
  {
    name: "资源全部使用相对路径（适配 GitHub Pages 子路径）",
    value: /(?:src|href)="\.\/assets\//.test(htmlText) && !/(?:src|href)="\/assets\//.test(htmlText) && !/(?:src|href)="https?:\/\//.test(htmlText),
    limit: 0,
    ok: /(?:src|href)="\.\/assets\//.test(htmlText) && !/(?:src|href)="\/assets\//.test(htmlText) && !/(?:src|href)="https?:\/\//.test(htmlText),
    kind: "bool",
  },
  {
    name: "页面无 video / iframe 嵌入",
    value: /<video[\s>]|<iframe[\s>]/i.test(htmlText) ? 1 : 0,
    limit: 0,
    ok: !/<video[\s>]|<iframe[\s>]/i.test(htmlText),
    kind: "count",
  },
];

const lines = [];
lines.push("星芽岛 · 构建体积与资源策略报告");
lines.push("=".repeat(52));
lines.push("构建目录: dist/（相对 app/；由 npm run build 生成）");
lines.push(`文件数: ${rows.length} · 原始 ${fmt(totalRaw)} · gzip ${fmt(totalGzip)}`);
lines.push(`首屏 (HTML+JS+CSS+manifest): 原始 ${fmt(initialRaw)} · gzip ${fmt(initialGzip)}`);
lines.push(`最大文件: ${largest?.rel} (${fmt(largest?.size ?? 0)})`);
lines.push(`预缓存条目: ${precacheCount} · 视频 ${video.length} · 音频 ${audio.length} · 字体 ${fonts.length}`);
lines.push("");
lines.push("按类型:");
for (const ext of Object.keys(byExt).sort()) {
  const b = byExt[ext];
  lines.push(`  ${ext.padEnd(10)} ${String(b.count).padStart(2)} 个 · 原始 ${fmt(b.raw).padStart(12)} · gzip ${fmt(b.gz)}`);
}
lines.push("");
lines.push("逐文件:");
for (const r of rows.slice().sort((a, b) => b.size - a.size)) {
  lines.push(`  ${r.rel.padEnd(42)} ${fmt(r.size).padStart(11)}  gzip ${fmt(r.gz).padStart(11)}`);
}
lines.push("");
lines.push("检查项:");
let failed = 0;
for (const c of checks) {
  const shown = c.kind === "size" ? fmt(c.value) : c.kind === "bool" ? (c.value ? "是" : "否") : String(c.value);
  lines.push(`  ${c.ok ? "PASS" : "FAIL"}  ${c.name}  [${shown}]`);
  if (!c.ok) failed += 1;
}
lines.push("");
lines.push(`结论: ${failed === 0 ? "全部通过" : `${failed} 项未通过`}`);
lines.push("");
lines.push("口径说明:");
lines.push("- 传输按 gzip 计；缓存/学习数据按实际字节计。IndexedDB 学习数据不在 dist/ 中。");
lines.push("- 首屏仅含 HTML 外壳、入口 JS/CSS 与 manifest；图标与 SW 在首次安装/离线缓存时下载。");
lines.push("- 所有音效由 Web Audio 实时合成，语音使用浏览器 speechSynthesis，因此没有音频/视频下载文件。");

const report = lines.join("\n") + "\n";
console.log(report);
try {
  await readdir(outDir);
} catch {
  const { mkdir } = await import("node:fs/promises");
  await mkdir(outDir, { recursive: true });
}
await writeFile(join(outDir, "size-report.txt"), report, "utf8");
if (failed > 0) process.exit(1);
