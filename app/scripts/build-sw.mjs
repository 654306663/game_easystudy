import { createHash } from "node:crypto";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const distDir = join(appRoot, "dist");
const templatePath = join(appRoot, "public", "sw.js");

const SKIP_NAMES = new Set(["sw.js", ".nojekyll", "build-info.json"]);
const SKIP_DIRS = new Set(["screenshots"]);

async function walk(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(join(dir, entry.name), out);
    } else if (entry.isFile()) {
      if (SKIP_NAMES.has(entry.name)) continue;
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function toPosix(p) {
  return p.split(sep).join("/");
}

const files = (await walk(distDir)).sort();
if (!files.length) {
  console.error("dist/ 为空，请先运行 vite build。");
  process.exit(1);
}
if (!files.some((f) => relative(distDir, f) === "index.html")) {
  console.error("dist/index.html 不存在，请先运行 vite build。");
  process.exit(1);
}

const hash = createHash("sha256");
const entries = [];
for (const file of files) {
  const rel = toPosix(relative(distDir, file));
  const [content, info] = await Promise.all([readFile(file), stat(file)]);
  hash.update(rel);
  hash.update("\0");
  hash.update(content);
  entries.push({ rel, size: info.size });
}
const version = hash.digest("hex").slice(0, 12);
const precache = entries.map((e) => `./${e.rel}`);
if (!precache.includes("./index.html")) precache.unshift("./index.html");

const template = await readFile(templatePath, "utf8");
if (!template.includes("__BUILD_VERSION__") || !template.includes("__PRECACHE_MANIFEST__")) {
  console.error("public/sw.js 缺少占位符。");
  process.exit(1);
}
const sw = template
  .replace("__BUILD_VERSION__", version)
  .replace("__PRECACHE_MANIFEST__", JSON.stringify(precache, null, 2));
await writeFile(join(distDir, "sw.js"), sw, "utf8");

const totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
const info = {
  version,
  builtAt: new Date().toISOString(),
  precacheCount: precache.length,
  precacheBytes: totalBytes,
  precache,
};
await writeFile(join(distDir, "build-info.json"), JSON.stringify(info, null, 2) + "\n", "utf8");

console.log(`sw.js written: version ${version}, ${precache.length} files, ${(totalBytes / 1024).toFixed(1)} KiB precache`);
