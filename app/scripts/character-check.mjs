#!/usr/bin/env node
/**
 * Focused end-to-end check for the Blender explorers and character switching.
 *
 *   npm run build && npm run test:characters
 *
 * Serves dist/ under a GitHub Pages-like sub-path, then verifies onboarding
 * portraits, all four GLB characters, instant switching, the Walk animation,
 * reload persistence and the mobile switcher layout. Screenshots are written
 * to app/screenshots/characters/.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const distDir = resolve(appRoot, "dist");
const shotsDir = resolve(appRoot, "screenshots", "characters");
const BASE_PATH = "/xingya-test/";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function startStaticServer() {
  return new Promise((resolveServer, reject) => {
    const server = createServer(async (req, res) => {
      try {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405).end();
          return;
        }
        const u = new URL(req.url ?? "/", "http://127.0.0.1");
        if (!u.pathname.startsWith(BASE_PATH)) {
          res.writeHead(404).end();
          return;
        }
        const rel = decodeURIComponent(u.pathname.slice(BASE_PATH.length)) || "index.html";
        const safe = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
        const file = resolve(distDir, safe);
        if (!file.startsWith(distDir + sep) || !existsSync(file)) {
          res.writeHead(404).end("Not found");
          return;
        }
        const info = await stat(file);
        if (!info.isFile()) {
          res.writeHead(404).end("Not found");
          return;
        }
        res.writeHead(200, {
          "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
          "Content-Length": info.size,
          "Cache-Control": "no-store",
        });
        if (req.method === "HEAD") res.end();
        else createReadStream(file).pipe(res);
      } catch (err) {
        res.writeHead(500).end(String(err));
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolveServer(server));
  });
}

function findExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    process.env.CHROME_PATH,
    resolve(appRoot, ".cache", "chromium", "chrome-win", "chrome.exe"),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

const results = [];
const consoleErrors = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
}
function watchPage(page, label) {
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(`${label}: ${msg.text()}`);
  });
  page.on("pageerror", (err) => consoleErrors.push(`${label}: ${err.message}`));
}

async function shot(page, name) {
  await page.screenshot({ path: join(shotsDir, `${name}.png`) });
}

async function jsClick(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`missing ${sel}`);
    el.click();
  }, selector);
}

async function waitWorld(page) {
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 60000 });
}

async function waitCharacter(page, id) {
  await page.waitForFunction(
    (wanted) => {
      const app = window.__xingyaApp;
      return app?.profile?.avatar === wanted && app?.world?.explorer?.characterId === wanted && app.world.explorer?.stats?.source === "blender";
    },
    id,
    { timeout: 30000 },
  );
}

async function createProfile(page, name, avatarId) {
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  await page.waitForFunction(
    () => [...document.querySelectorAll(".avatar-portrait img")].every((img) => img.complete && img.naturalWidth > 0),
    null,
    { timeout: 30000 },
  );
  await page.fill("#profile-name", name);
  if (avatarId) {
    await page.evaluate((id) => {
      const input = document.querySelector(`input[name="avatar"][value="${id}"]`);
      if (!input) throw new Error(`missing avatar ${id}`);
      input.checked = true;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, avatarId);
  }
  await jsClick(page, ".consent-line");
  await page.locator("#onboard-form button[type=submit]").click();
  await waitWorld(page);
  await page.waitForTimeout(900);
}

const server = await startStaticServer();
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}${BASE_PATH}`;
await rm(shotsDir, { recursive: true, force: true });
await mkdir(shotsDir, { recursive: true });
console.log(`\n星芽岛角色模型检查\n站点: ${baseUrl}\n截图: ${shotsDir}\n`);

const browser = await chromium.launch({
  headless: true,
  executablePath: findExecutable(),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});

try {
  // ------------------------------------------------------------------ desktop
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 4 }));
  const page = await context.newPage();
  watchPage(page, "desktop");
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  await page.waitForFunction(
    () => [...document.querySelectorAll(".avatar-portrait img")].every((img) => img.complete && img.naturalWidth > 0),
    null,
    { timeout: 30000 },
  );
  const onboarding = await page.evaluate(() => ({
    options: [...document.querySelectorAll(".avatar-option input")].map((i) => i.value),
    portraits: [...document.querySelectorAll(".avatar-portrait img")].map((img) => ({ src: img.getAttribute("src"), ok: img.complete && img.naturalWidth > 0 })),
    selected: document.querySelector('input[name="avatar"]:checked')?.value,
  }));
  check("创建页：四套 Blender 角色选项 + 四张预览图加载", onboarding.options.join(",") === "fox,explorer,sprout,story" && onboarding.portraits.every((p) => p.ok) && onboarding.selected === "fox", JSON.stringify(onboarding.options));
  await shot(page, "onboarding-characters");

  await createProfile(page, "角色测试员");
  await waitCharacter(page, "fox");
  const initial = await page.evaluate(() => {
    const ex = window.__xingyaApp.world.explorer;
    return { bones: ex.skeleton.bones.length, triangles: ex.stats.triangles, source: ex.stats.source, outline: ex.outline?.isSkinnedMesh, toon: ex.mesh.material?.isMeshToonMaterial, meshes: ex.model.getObjectsByProperty("isSkinnedMesh", true).map((m) => m.name) };
  });
  check("主城：默认小狐狸来自 Blender GLB，含卡通材质与描边", initial.source === "blender" && initial.bones === 23 && initial.triangles > 4000 && initial.outline && initial.toon && initial.meshes.includes("explorer-body") && initial.meshes.includes("explorer-outline"), JSON.stringify(initial));
  // Dismiss the first-visit tutorial so the character screenshots show a clean hub.
  await page.locator("#tutorial-close").click();
  await page.waitForTimeout(500);
  await shot(page, "hub-fox");

  // Walk animation: hold W, then inspect the leg bone quaternion and position.
  const before = await page.evaluate(() => {
    const ex = window.__xingyaApp.world.explorer;
    const leg = ex.skeleton.bones.find((b) => b.name === "legL");
    return { pos: window.__xingyaApp.world.getSnapshot().position, q: leg?.quaternion.toArray() };
  });
  await page.keyboard.down("KeyW");
  // Sample several points in the stride; a single sample can land on a
  // near-rest pose and produce a false negative.
  const samples = [];
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(210);
    samples.push(
      await page.evaluate(() => {
        const ex = window.__xingyaApp.world.explorer;
        const leg = ex.skeleton.bones.find((b) => b.name === "legL");
        return { pos: window.__xingyaApp.world.getSnapshot().position, q: leg?.quaternion.toArray() };
      }),
    );
  }
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(250);
  const moved = samples.some((s) => Math.hypot(s.pos.x - before.pos.x, s.pos.z - before.pos.z) > 0.05);
  const legMoved = samples.some((s) => s.q?.some((v, i) => Math.abs(v - before.q[i]) > 0.02));
  check("动画：W 键行走时位置移动，Walk 骨骼动画在播放", moved && legMoved, `moved=${moved}, boneQuatChanged=${Boolean(legMoved)}`);

  // Switch through every model, confirming each GLB is live and the modal closes.
  const switched = [];
  for (const id of ["explorer", "sprout", "story", "fox"]) {
    await page.locator("#btn-character").click();
    await page.waitForSelector(".character-modal");
    const cards = await page.locator(".character-card").count();
    const currentCount = await page.locator(".character-card.is-current").count();
    check(`切换面板：打开时四张卡、当前卡唯一（${id}）`, cards === 4 && currentCount === 1, `cards=${cards}, current=${currentCount}`);
    await page.locator(`.character-card[data-character="${id}"]`).click();
    await waitCharacter(page, id);
    await page.waitForTimeout(2100);
    const info = await page.evaluate(() => {
      const app = window.__xingyaApp;
      const ex = app.world.explorer;
      return {
        avatar: app.profile?.avatar,
        characterId: ex.characterId,
        bones: ex.skeleton.bones.length,
        triangles: ex.stats.triangles,
        source: ex.stats.source,
        modalClosed: document.querySelector("#modal-root")?.classList.contains("hidden") === true,
        inputEnabled: app.world.inputEnabled === true,
        hud: document.querySelector("#profile-chip")?.getAttribute("data-character"),
        activeCards: document.querySelectorAll(".character-card.is-current").length,
      };
    });
    switched.push({ id, ...info });
    check(`角色切换：${id} 立即生效并保留交互`, info.avatar === id && info.characterId === id && info.source === "blender" && info.modalClosed && info.inputEnabled && info.hud === id && info.activeCards === 0, JSON.stringify({ bones: info.bones, triangles: info.triangles }));
    await shot(page, `hub-${id}`);
  }
  const uniqueShapes = new Set(switched.map((x) => `${x.bones}/${x.triangles}`)).size;
  check("角色模型：四套 GLB 拥有不同的网格统计", uniqueShapes >= 3, switched.map((x) => `${x.id}:${x.bones}骨/${x.triangles}面`).join(", "));

  // Open once more for a clean screenshot of the switcher, then choose story.
  await page.locator("#btn-character").click();
  await page.waitForSelector(".character-modal");
  await page.waitForTimeout(400);
  await shot(page, "character-switch");
  await page.locator('.character-card[data-character="story"]').click();
  await waitCharacter(page, "story");
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await waitWorld(page);
  await waitCharacter(page, "story");
  const persisted = await page.evaluate(() => ({
    avatar: window.__xingyaApp.profile?.avatar,
    characterId: window.__xingyaApp.world.explorer?.characterId,
    source: window.__xingyaApp.world.explorer?.stats?.source,
    hud: document.querySelector("#hud-avatar img")?.getAttribute("src"),
  }));
  check("刷新：角色选择与 Blender 模型保留", persisted.avatar === "story" && persisted.characterId === "story" && persisted.source === "blender" && String(persisted.hud).includes("story-face.png"), JSON.stringify(persisted));
  await context.close();

  // ------------------------------------------------------------------- mobile
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await mobile.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 4 }));
  const mpage = await mobile.newPage();
  watchPage(mpage, "mobile");
  await mpage.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await mpage.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  await mpage.waitForTimeout(600);
  await shot(mpage, "onboarding-characters-mobile");
  const mobileOnboarding = await mpage.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    cardVisible: Boolean(document.querySelector("#onboard-form")?.getBoundingClientRect().width),
  }));
  check("移动端：创建页无横向溢出", mobileOnboarding.overflow <= 1, JSON.stringify(mobileOnboarding));
  await createProfile(mpage, "手机角色测试");
  await waitCharacter(mpage, "fox");
  await mpage.locator("#btn-character").click();
  await mpage.waitForSelector(".character-modal");
  await mpage.waitForTimeout(500);
  const mobileModal = await mpage.evaluate(() => {
    const cards = [...document.querySelectorAll(".character-card")];
    const root = document.querySelector("#modal-root");
    const rect = root?.querySelector(".character-modal")?.getBoundingClientRect();
    return {
      cards: cards.length,
      overflowX: root ? root.scrollWidth - root.clientWidth : null,
      cardWidths: cards.map((c) => Math.round(c.getBoundingClientRect().width)),
      modalWidth: rect ? Math.round(rect.width) : null,
      viewport: window.innerWidth,
    };
  });
  check("移动端：切换面板四张卡在视口内", mobileModal.cards === 4 && mobileModal.overflowX <= 1 && mobileModal.modalWidth <= mobileModal.viewport, JSON.stringify(mobileModal));
  await shot(mpage, "character-switch-mobile");
  await mpage.locator('.character-card[data-character="explorer"]').click();
  await waitCharacter(mpage, "explorer");
  await mpage.waitForTimeout(500);
  await shot(mpage, "hub-explorer-mobile");
  await mobile.close();
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.ok);
if (consoleErrors.length) {
  console.log("\nConsole errors:");
  for (const e of consoleErrors) console.log("  - " + e);
}
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过，console errors=${consoleErrors.length}`);
if (failed.length || consoleErrors.length) process.exitCode = 1;
