#!/usr/bin/env node
/**
 * 星芽岛 end-to-end smoke test.
 *
 * Serves `dist/` under a GitHub Pages-like sub-path (/xingya-test/), then drives
 * real Chromium through: onboarding → hub movement → map → all 12 templates →
 * a full math mission + unlocked next level → reload persistence → parent gate,
 * handbook, export/import, profile switching → offline service worker → mobile
 * portrait & landscape checks.
 *
 * Usage:
 *   npm run build && npm run test:e2e
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE="C:\Program Files\Google\Chrome\Application\chrome.exe" npm run test:e2e
 */
import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const distDir = resolve(appRoot, "dist");
const shotsDir = resolve(appRoot, "screenshots", "smoke");
const BASE_PATH = "/xingya-test/";
const TEMPLATES = ["c01", "c02", "c03", "m01", "m02", "m03", "e01", "e02", "e03", "s01", "s02", "s03"];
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
  ".woff2": "font/woff2",
};

// ---------------------------------------------------------------------------
// Minimal static file server with a configurable base path
// ---------------------------------------------------------------------------

function startStaticServer() {
  return new Promise((resolveServer, reject) => {
    const server = createServer(async (req, res) => {
      try {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Method Not Allowed");
          return;
        }
        const u = new URL(req.url ?? "/", "http://127.0.0.1");
        if (!u.pathname.startsWith(BASE_PATH)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not under the test base path");
          return;
        }
        const rel = decodeURIComponent(u.pathname.slice(BASE_PATH.length)) || "index.html";
        const safe = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
        const file = resolve(distDir, safe);
        if (!file.startsWith(distDir + sep) || !existsSync(file)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        const info = await stat(file);
        if (!info.isFile()) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        const ext = extname(file).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME[ext] ?? "application/octet-stream",
          "Content-Length": info.size,
          "Cache-Control": "no-store",
        });
        if (req.method === "HEAD") res.end();
        else createReadStream(file).pipe(res);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(String(err));
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolveServer(server));
  });
}

// ---------------------------------------------------------------------------
// Browser discovery (bundled Playwright Chromium, local Chrome or Edge)
// ---------------------------------------------------------------------------

function findExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    process.env.CHROME_PATH,
    resolve(appRoot, ".cache", "chromium", "chrome-win", "chrome.exe"),
    resolve(appRoot, ".cache", "chromium", "chrome-linux", "chrome"),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

async function launchBrowser() {
  const exe = findExecutable();
  const baseArgs = ["--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist"];
  const gpuArgs = [...baseArgs, "--enable-unsafe-swiftshader", "--use-angle=swiftshader"];
  try {
    return await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}), args: gpuArgs });
  } catch (first) {
    try {
      return await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}), args: baseArgs });
    } catch (second) {
      throw new Error(
        [
          "无法启动 Chromium 进行端到端测试。",
          "请先运行：npx playwright install chromium",
          "或设置环境变量 PLAYWRIGHT_CHROMIUM_EXECUTABLE 指向本机 Chrome / Edge 可执行文件。",
          `首次错误：${first?.message ?? first}`,
          `回退错误：${second?.message ?? second}`,
        ].join("\n"),
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const checks = [];
const consoleErrors = [];
const shots = [];
const templateResults = [];
let shotIndex = 0;
let activePage = null;

function check(name, ok, detail = "") {
  const pass = Boolean(ok);
  checks.push({ name, ok: pass, detail: String(detail ?? "") });
  if (pass) {
    console.log(`  PASS  ${name}${detail ? `  [${detail}]` : ""}`);
  } else {
    console.log(`  FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
    throw new Error(`检查失败：${name}${detail ? `（${detail}）` : ""}`);
  }
}

function watchPage(page, tag) {
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(`[${tag}] console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => consoleErrors.push(`[${tag}] pageerror: ${err.message}\n${(err.stack ?? "").split("\n").slice(0, 4).join("\n")}`));
}

async function shot(page, name) {
  shotIndex += 1;
  const file = `${String(shotIndex).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: join(shotsDir, file), timeout: 120000 });
  shots.push(file);
  console.log(`        screenshot: ${file}`);
}

const jsClick = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`找不到元素：${sel}`);
    if (el.disabled) throw new Error(`元素被禁用：${sel}`);
    el.click();
  }, selector);

const waitWorld = (page) => page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 60000 });
const waitGame = (page) => page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "game", null, { timeout: 30000 });
const snapshot = (page) =>
  page.evaluate(() => {
    const app = window.__xingyaApp;
    return {
      mode: document.querySelector("#app")?.dataset.mode ?? null,
      name: app?.profile?.name ?? null,
      id: app?.profile?.id ?? null,
      avatar: app?.profile?.avatar ?? null,
      zone: app?.world?.currentZone ?? null,
      missions: (app?.missionProgressList ?? []).map((m) => m.missionId).sort(),
      progress: (app?.progressList ?? []).map((p) => ({ id: p.objectiveId, evidence: p.evidenceCount, sessions: p.sessionCount, mastery: p.mastery, level: p.level })),
      attempts: (app?.attempts ?? []).map((a) => ({ mission: a.missionId, errors: a.result.errors, independent: a.result.independent, tags: a.errorTags })),
    };
  });

async function createProfile(page, name) {
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  await page.fill("#profile-name", name);
  await jsClick(page, ".consent-line");
  const consented = await page.evaluate(() => document.querySelector("#onboard-consent")?.checked === true);
  if (!consented) throw new Error("本机存储知情勾选未生效");
  await page.locator("#onboard-form button[type=submit]").click();
  await waitWorld(page);
  await page.waitForTimeout(1100);
}

// ---------------------------------------------------------------------------
// Main test
// ---------------------------------------------------------------------------

const server = await startStaticServer();
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}${BASE_PATH}`;
console.log(`\n星芽岛 E2E smoke\n静态站点: ${baseUrl}`);
console.log(`输出目录: ${shotsDir}\n`);
await rm(shotsDir, { recursive: true, force: true });
await mkdir(shotsDir, { recursive: true });

let browser = null;
const startedAt = new Date();
let fatal = null;

async function runDesktop() {
  console.log("── 桌面端 1366×768：主城、全部模板、完整学习闭环、家长中心、离线 ──");
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, acceptDownloads: true });
  // Low quality tier keeps software WebGL responsive in headless CI.
  await context.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 4 }));
  const page = await context.newPage();
  activePage = page;
  page.setDefaultTimeout(35000);
  watchPage(page, "desktop");

  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  check("桌面：首次打开显示创建档案页", await page.locator("#onboarding").isVisible());
  check("桌面：WebGL2 画布就绪", await page.evaluate(() => {
    const canvas = document.querySelector("#scene-canvas");
    const gl = canvas?.getContext("webgl2") ?? canvas?.getContext("webgl");
    // A context already exists on the canvas; renderer reports its own state.
    const app = window.__xingyaApp;
    const ctx = app?.stage?.renderer?.getContext?.();
    return Boolean(app?.stage) && canvas.clientWidth > 600 && (ctx ? !ctx.isContextLost() : true);
  }));
  await shot(page, "desktop-onboarding");

  await createProfile(page, "小探索者");
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 20000 });
  check("创建档案：保存并进入主城", (await snapshot(page)).mode === "world");
  check("主城：首次出现操作引导", await page.locator("#tutorial-card").isVisible());
  const rig = await page.evaluate(() => {
    const app = window.__xingyaApp;
    const ex = app.world.explorer;
    const seen = new Set();
    let toonMaterials = 0;
    app.world.scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        if (mat.isMeshToonMaterial) toonMaterials++;
      }
    });
    const details = ["water-ripples", "rowboat", "shore-reeds", "koi", "fireflies", "butterfly"];
    const skinnedMeshes = [];
    ex.model.traverse((o) => {
      if (o.isSkinnedMesh) skinnedMeshes.push(o);
    });
    return {
      triangles: ex.stats.triangles,
      bones: ex.skeleton.bones.length,
      skinned: ex.mesh.isSkinnedMesh,
      meshes: skinnedMeshes.map((c) => c.name),
      toonMaterials,
      characterToon: Boolean(ex.mesh.material?.isMeshToonMaterial && ex.mesh.material.gradientMap),
      source: ex.stats.source,
      characterId: ex.characterId,
      details: Object.fromEntries(details.map((name) => [name, Boolean(app.world.scene.getObjectByName(name))])),
    };
  });
  check(
    "主城：主角为 Blender 导出的 SkinnedMesh（≤24 骨）",
    rig.skinned && rig.source === "blender" && rig.characterId === "fox" && rig.bones >= 19 && rig.bones <= 24 && rig.triangles >= 4000 && rig.triangles <= 30000 && rig.meshes.includes("explorer-body") && rig.meshes.includes("explorer-outline"),
    `source=${rig.source}, character=${rig.characterId}, triangles=${rig.triangles}, bones=${rig.bones}, meshes=${rig.meshes.join("+")}`,
  );
  check("主城：世界与角色采用卡通渲染", rig.toonMaterials >= 20 && rig.characterToon, `toon materials=${rig.toonMaterials}, character toon=${rig.characterToon}`);
  check("主城：水面波纹与岸边细节已加入", Object.values(rig.details).every(Boolean), JSON.stringify(rig.details));
  await shot(page, "desktop-hub-tutorial");
  await page.locator("#tutorial-close").click();
  await page.waitForTimeout(450);
  check("主城：四个学科门", (await page.evaluate(() => window.__xingyaApp.world.interactables.filter((i) => i.kind === "subject").length)) === 4);

  // ---------------- Expanded island, random villagers, dialogue and jump ----------------
  const worldCheck = await page.evaluate(() => {
    const w = window.__xingyaApp.world;
    const ground = w.scene.getObjectByName("island-ground");
    ground.geometry.computeBoundingBox();
    return {
      metrics: w.getWorldMetrics(),
      groundRadius: Math.round(ground.geometry.boundingBox.max.x * 100) / 100,
      trail: Boolean(w.scene.getObjectByName("island-outer-trail")),
      npcs: w.getNpcInfo(),
      villagers: w.scene.children.filter((o) => o.name.startsWith("villager-")).length,
    };
  });
  check(
    "扩张后的岛屿：可探索地面半径为原来的 2 倍，外圈环路已生成",
    Math.abs(worldCheck.groundRadius - 25.45) < 0.02 && worldCheck.metrics.islandRadius === 25.8 && worldCheck.metrics.walkRadius === 24.75 && worldCheck.trail,
    `groundR=${worldCheck.groundRadius}, metrics=${JSON.stringify(worldCheck.metrics)}`,
  );
  const npcNames = worldCheck.npcs.map((n) => n.name);
  const npcRoles = worldCheck.npcs.map((n) => n.role);
  const greetersNear = worldCheck.npcs.filter((n) => Math.hypot(n.x, n.z - 8.2) < 6.5).length;
  check(
    "主城：7 位随机伙伴，名字与角色不重复，出生点附近有 2 位",
    worldCheck.npcs.length === 7 && new Set(npcNames).size === 7 && new Set(npcRoles).size === 7 && worldCheck.villagers === 7 && greetersNear >= 2,
    `${worldCheck.npcs.map((n) => `${n.name}·${n.role}`).join(" / ")}`,
  );

  // Auto-walk to a villager, step through the full conversation, then reopen with E.
  const firstNpc = worldCheck.npcs[0];
  await page.evaluate((id) => window.__xingyaApp.world.goToNpc(id), firstNpc.id);
  await page.waitForSelector(".npc-modal", { timeout: 20000 });
  await page.waitForTimeout(260);
  const talkStart = await page.evaluate(() => ({
    title: document.querySelector(".npc-modal .modal-title")?.textContent?.trim() ?? "",
    role: document.querySelector(".npc-modal .modal-kicker")?.textContent?.trim() ?? "",
    line: document.querySelector("#npc-dialog-line")?.textContent?.trim() ?? "",
    step: document.querySelector("#npc-dialog-step")?.textContent?.trim() ?? "",
    dots: document.querySelectorAll("#npc-dialog-dots i").length,
    button: document.querySelector("#npc-dialog-next")?.textContent?.trim() ?? "",
  }));
  check(
    "随机伙伴：自动走近后开启多句对话",
    talkStart.title === firstNpc.name && talkStart.role.includes(firstNpc.role) && talkStart.line.length >= 6 && talkStart.step.startsWith("第 1 / ") && talkStart.dots >= 2 && talkStart.button.includes("继续"),
    `${talkStart.title} · ${talkStart.step} · ${talkStart.line.slice(0, 24)}`,
  );
  await shot(page, "desktop-npc-dialogue");
  const npcLines = [talkStart.line];
  for (let i = 0; i < 6; i++) {
    if (!(await page.locator(".npc-modal").count())) break;
    await page.locator("#npc-dialog-next").click();
    await page.waitForTimeout(170);
    if (await page.locator("#npc-dialog-line").count()) {
      const line = (await page.locator("#npc-dialog-line").innerText()).trim();
      if (!npcLines.includes(line)) npcLines.push(line);
    }
  }
  const talkClosed = await page.evaluate(() => ({
    modal: Boolean(document.querySelector(".npc-modal")),
    inputEnabled: window.__xingyaApp.world.inputEnabled === true,
  }));
  check("伙伴对话：可逐句继续并在最后一句关闭", npcLines.length >= 2 && !talkClosed.modal && talkClosed.inputEnabled, npcLines.map((l) => l.slice(0, 12)).join(" / "));
  await page.waitForTimeout(300);
  await page.keyboard.press("KeyE");
  await page.waitForSelector(".npc-modal", { timeout: 5000 });
  const talkAgain = (await page.locator("#npc-dialog-line").innerText()).trim();
  check("伙伴对话：靠近后按 E 可再次交谈并轮换台词", talkAgain.length >= 6 && !npcLines.includes(talkAgain), talkAgain.slice(0, 30));
  await page.locator(".npc-modal .modal-close").click();
  await page.waitForTimeout(350);

  // Space jump: starts from ground, lifts the rig, uses the jump pose overlay and lands.
  await page.keyboard.press("Space");
  const jump = await page.evaluate(async () => {
    const w = window.__xingyaApp.world;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let activeSeen = false;
    let phaseSeen = false;
    let maxHeight = 0;
    let maxStretch = 1;
    let maxLean = 0;
    for (let i = 0; i < 120; i++) {
      await sleep(25);
      const s = w.getJumpState();
      if (s.active) activeSeen = true;
      if (s.phase > 0) phaseSeen = true;
      maxHeight = Math.max(maxHeight, s.height);
      maxStretch = Math.max(maxStretch, w.explorer.model.scale.y);
      maxLean = Math.max(maxLean, w.explorer.model.rotation.x);
      if (activeSeen && !s.active) break;
    }
    return { activeSeen, phaseSeen, maxHeight, maxStretch, maxLean, final: w.getJumpState(), rootY: w.explorer.root.position.y };
  });
  check(
    "跳跃：空格起跳、离地高度与姿态叠加生效并正常落地",
    jump.activeSeen && jump.phaseSeen && jump.maxHeight > 0.6 && jump.maxHeight < 1.2 && jump.maxStretch > 1.02 && jump.maxLean > 0.01 && !jump.final.active && Math.abs(jump.final.height) < 0.001 && jump.final.count === 1 && jump.rootY < 0.001,
    `峰值 ${jump.maxHeight.toFixed(2)}，拉伸 ${jump.maxStretch.toFixed(3)}，落地 y=${jump.rootY.toFixed(3)}，count=${jump.final.count}`,
  );
  await page.keyboard.press("Space");
  await page.waitForTimeout(240);
  await shot(page, "desktop-jump");
  await page.waitForTimeout(850);

  const beforeWalk = await page.evaluate(() => window.__xingyaApp.world.getSnapshot().position);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(900);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(250);
  const afterWalk = await page.evaluate(() => window.__xingyaApp.world.getSnapshot().position);
  check("主城：W 键移动探索者", Math.hypot(afterWalk.x - beforeWalk.x, afterWalk.z - beforeWalk.z) > 0.05, `${beforeWalk.x.toFixed(2)},${beforeWalk.z.toFixed(2)} → ${afterWalk.x.toFixed(2)},${afterWalk.z.toFixed(2)}`);
  await shot(page, "desktop-hub");

  // ---------------- Character switching (Blender explorers) ----------------
  await page.locator("#btn-character").click();
  await page.waitForSelector(".character-modal");
  check(
    "角色切换：提供四套 Blender 角色，当前项唯一",
    (await page.locator(".character-card").count()) === 4 && (await page.locator(".character-card.is-current").count()) === 1,
  );
  await shot(page, "desktop-character-switch");
  await page.locator('.character-card[data-character="sprout"]').click();
  await page.waitForFunction(
    () => window.__xingyaApp?.profile?.avatar === "sprout" && window.__xingyaApp.world.explorer?.characterId === "sprout",
    null,
    { timeout: 20000 },
  );
  await page.waitForTimeout(700);
  const switched = await page.evaluate(() => {
    const app = window.__xingyaApp;
    const ex = app.world.explorer;
    return {
      avatar: app.profile?.avatar,
      characterId: ex?.characterId,
      source: ex?.stats?.source,
      bones: ex?.skeleton?.bones.length,
      modalClosed: document.querySelector("#modal-root")?.classList.contains("hidden") === true,
      inputEnabled: app.world.inputEnabled === true,
      currentHud: document.querySelector("#profile-chip")?.getAttribute("data-character"),
    };
  });
  check(
    "角色切换：立即替换为星芽小岛灵并恢复交互",
    switched.avatar === "sprout" && switched.characterId === "sprout" && switched.source === "blender" && switched.modalClosed && switched.inputEnabled && switched.currentHud === "sprout",
    JSON.stringify(switched),
  );
  await shot(page, "desktop-hub-sprout");

  await page.locator("#btn-map").click();
  await page.waitForSelector(".map-subject-card");
  check("学科地图：四张学科卡", (await page.locator(".map-subject-card").count()) === 4);
  check("学科地图：显示 12 个玩法", (await page.locator(".map-game-row").count()) === 12);
  await shot(page, "desktop-map");
  await page.locator('[data-go-subject="math"]').click();
  await page.waitForFunction(() => window.__xingyaApp.world.currentZone === "math", null, { timeout: 90000 });
  await waitWorld(page);
  await page.waitForTimeout(1200);
  check("地图前往：探索者自动走进齿轮工坊", (await page.locator("#hud-zone").innerText()).includes("齿轮工坊") || (await page.locator("#hud-zone").innerText()).includes("数学"));
  await page.waitForTimeout(3200);
  check("学科场景：三个站点（含 3D 出口）", (await page.evaluate(() => window.__xingyaApp.world.interactables.filter((i) => i.kind === "station").length)) === 3);
  check("学科场景：回到广场入口可交互", (await page.evaluate(() => window.__xingyaApp.world.interactables.some((i) => i.kind === "hub"))));
  const mathNpcs = await page.evaluate(() => window.__xingyaApp.world.getNpcInfo());
  check(
    "数学场景：也有 4 位随机伙伴，且全岛昵称不重复",
    mathNpcs.length === 4 && new Set(mathNpcs.map((n) => n.name)).size === 4 && new Set(mathNpcs.map((n) => n.role)).size === 4 && mathNpcs.every((n) => !npcNames.includes(n.name)),
    mathNpcs.map((n) => `${n.name}·${n.role}`).join(" / "),
  );
  await shot(page, "desktop-math-zone");

  // Start every template with its first mission, verify the HUD/hint/DOM and exit.
  for (const tid of TEMPLATES) {
    console.log(`  · 模板 ${tid}`);
    await page.evaluate((id) => window.__xingyaApp.openStationBoard(id), tid);
    await page.waitForSelector(".mission-board .mission-card");
    const cards = await page.locator(".mission-board .mission-card").count();
    const boardTitle = await page.locator(".mission-board .modal-title").innerText();
    check(`${tid}：任务板有 3 关`, cards === 3, boardTitle);
    await page.locator(".mission-board [data-start-mission]").click();
    await waitGame(page);
    await page.waitForTimeout(850);
    const title = await page.locator("#game-title").innerText();
    const rounds = await page.locator(".round-label").innerText();
    const rootHtml = await page.evaluate(() => document.querySelector("#game-root")?.innerHTML.length ?? 0);
    const stageOk = await page.evaluate(() => Boolean(window.__xingyaApp.host?.scene && window.__xingyaApp.host?.camera) && !window.__xingyaApp.stage.renderer.getContext().isContextLost());
    check(`${tid}：进入「${boardTitle}」`, title === boardTitle && stageOk, `${rounds}`);
    check(`${tid}：游戏 DOM 面板已渲染`, rootHtml > 80);
    await shot(page, `game-${tid}`);
    await page.locator("#game-hint").click();
    await page.waitForTimeout(320);
    const hintVisible = await page.locator("#game-hintbox").isVisible();
    const hintText = (await page.locator("#game-hintbox").innerText().catch(() => "")).replace(/\n/g, " ");
    check(`${tid}：三级提示系统可用（当前 L1）`, hintVisible && hintText.length > 6, hintText.slice(0, 42));
    await jsClick(page, "#game-exit");
    await page.waitForSelector("[data-confirm-exit]");
    check(`${tid}：退出前二次确认`, await page.locator("[data-confirm-exit]").isVisible());
    await page.locator("[data-confirm-exit]").click();
    await waitWorld(page);
    await page.waitForTimeout(280);
    templateResults.push({ id: tid, title: boardTitle, cards, rounds, hint: hintText.slice(0, 80) });
  }
  check("全部 12 个模板都能在真实 App 中启动并退出", templateResults.length === 12);
  check("中途退出不产生学习记录", (await snapshot(page)).missions.length === 0);

  // ---------------- Full M-02 mission 1 ----------------
  console.log("  · M-02 分数披萨店：完整通过基础关（含切分错误→重切）");
  const angle = async (n15, n5) => {
    for (let i = 0; i < n15; i++) await jsClick(page, '[data-angle="15"]');
    for (let i = 0; i < n5; i++) await jsClick(page, '[data-angle="5"]');
  };
  const cutAt = async (n15, n5) => {
    await angle(n15, n5);
    await jsClick(page, '[data-action="cut"]');
    await page.waitForTimeout(240);
    return page.evaluate(() => window.__xingyaApp.host.game.debugState());
  };
  const addN = async (action, n) => {
    for (let i = 0; i < n; i++) await jsClick(page, `[data-action="${action}"]`);
  };

  await page.evaluate(() => window.__xingyaApp.openStationBoard("m02"));
  await page.waitForSelector('[data-start-mission="m02-m1"]');
  check("M-02：基础关已解锁", await page.locator('[data-start-mission="m02-m1"]').isVisible());
  await page.locator('[data-start-mission="m02-m1"]').click();
  await waitGame(page);
  await page.waitForTimeout(1100);
  await shot(page, "m02-cut-start");

  // Round 1: cut at 120° (not equal for halves) → must count an error and allow re-cut.
  let state = await cutAt(6, 1);
  check("M-02：不平均的切分被真实判定（非自动吸附）", state.phase === "cut" && state.errors === 1 && state.cuts.length === 1, JSON.stringify(state));
  const unequalMsg = await page.locator(".game-feedback-line").innerText();
  check("M-02：不等分给出角度反馈与重切引导", unequalMsg.includes("还不太平均") && unequalMsg.includes("重切"), unequalMsg.slice(0, 48));
  await shot(page, "m02-unequal-feedback");
  await jsClick(page, '[data-action="resetCuts"]');
  await page.waitForTimeout(220);
  state = await cutAt(10, 1); // reset puts the knife back at 25° → 180°
  check("M-02：重切到 180° 被判定为平均二分", state.phase === "serve" && state.cuts[0] === 180, JSON.stringify(state));
  await shot(page, "m02-serve");
  await addN("addS", 1);
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForTimeout(1450);
  check("M-02：第 1 轮完成（反馈后改正）", (await snapshot(page)).mode === "game");

  // Round 2: denom 3 → 120°, 240°
  await cutAt(6, 1); // 25 -> 120
  state = await cutAt(8, 0); // 120 -> 240
  check("M-02：三等分核验通过", state.phase === "serve" && state.cuts.join(",") === "120,240", JSON.stringify(state));
  await addN("addS", 1);
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForTimeout(1450);

  // Round 3: denom 4 → 90°, 180°, 270°
  await cutAt(4, 1); // 25 -> 90
  await cutAt(6, 0); // 90 -> 180
  state = await cutAt(6, 0); // 180 -> 270
  check("M-02：四等分核验通过", state.phase === "serve" && state.cuts.join(",") === "90,180,270", JSON.stringify(state));
  await shot(page, "m02-four-slices");
  await addN("addS", 1);
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForSelector(".result-modal", { timeout: 15000 });
  await page.waitForTimeout(450);
  check("M-02：完成结算弹窗", await page.locator(".result-modal").isVisible());
  check("M-02：三星与解锁提示", (await page.locator(".result-star").count()) === 3 && (await page.locator(".unlock-note").innerText()).includes("比一比谁更多"));
  const resultText = (await page.locator(".result-modal").innerText()).replace(/\n/g, " ");
  check("M-02：证据摘要为 独立2 + 改正1", resultText.includes("独立完成 2 次") && resultText.includes("反馈后改正 1 次"), resultText.slice(0, 110));
  await shot(page, "m02-result-m1");
  const afterM1 = await snapshot(page);
  check("M-02：IndexedDB 已保存关卡与证据", afterM1.missions.includes("m02-m1") && afterM1.progress.some((p) => p.id === "math.g34.fraction.intro" && p.evidence === 3), JSON.stringify(afterM1.progress));
  check("M-02：错误标签被记录", afterM1.attempts.some((a) => a.mission === "m02-m1" && a.tags.includes("切分不等")), JSON.stringify(afterM1.attempts));
  check("M-02：掌握度按证据更新且未一次刷满", afterM1.progress[0].mastery > 0.5 && afterM1.progress[0].mastery < 0.82 && afterM1.progress[0].sessions === 1, `${afterM1.progress[0].mastery}`);
  await page.locator('[data-result="continue"]').click();
  await waitWorld(page);
  await page.waitForTimeout(500);

  // ---------------- Unlock + compare round ----------------
  console.log("  · M-02 进阶关：解锁并验证同分母比较");
  await page.evaluate(() => window.__xingyaApp.openStationBoard("m02"));
  await page.waitForSelector(".mission-board");
  check("M-02：完成基础关后进阶关解锁", (await page.locator('[data-start-mission="m02-m2"]').count()) === 1);
  await page.locator('[data-start-mission="m02-m2"]').click();
  await waitGame(page);
  await page.waitForTimeout(1050);
  await shot(page, "m02-compare-start");
  await addN("addA", 3);
  await addN("addB", 2);
  await page.waitForTimeout(220);
  await shot(page, "m02-compare-taken");
  await jsClick(page, '[data-action="compare"][data-value="right"]');
  await page.waitForTimeout(250);
  const compareMsg = await page.locator(".game-feedback-line").innerText();
  check("M-02：比较方向错误被反馈", compareMsg.includes("应该是“左边多”"), compareMsg.slice(0, 48));
  await jsClick(page, '[data-action="compare"][data-value="left"]');
  await page.waitForTimeout(1500);
  check("M-02：比较正确后进入下一轮", (await page.locator(".round-label").innerText()).startsWith("1 / 3"), await page.locator(".round-label").innerText());
  await jsClick(page, "#game-exit");
  await page.waitForSelector("[data-confirm-exit]");
  await page.locator("[data-confirm-exit]").click();
  await waitWorld(page);
  await page.waitForTimeout(450);
  check("中途退出不保存未完成关卡", !(await snapshot(page)).missions.includes("m02-m2"));
  await page.waitForTimeout(900);

  // ---------------- Reload persistence ----------------
  console.log("  · 刷新后恢复档案、位置与进度");
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await waitWorld(page);
  await page.waitForTimeout(1300);
  const reloaded = await snapshot(page);
  check("刷新：仍是原档案", reloaded.name === "小探索者" && (await page.locator("#hud-name").innerText()) === "小探索者");
  check("刷新：进度保留，未完成关不出现", reloaded.missions.includes("m02-m1") && !reloaded.missions.includes("m02-m2") && reloaded.progress[0].evidence === 3, JSON.stringify(reloaded.missions));
  check("刷新：回到数学场景", reloaded.zone === "math" && (await page.locator("#hud-zone").innerText()).includes("数学"), `${reloaded.zone}`);
  const reloadedCharacter = await page.evaluate(() => ({
    avatar: window.__xingyaApp.profile?.avatar,
    characterId: window.__xingyaApp.world.explorer?.characterId,
    source: window.__xingyaApp.world.explorer?.stats?.source,
  }));
  check(
    "刷新：切换后的 Blender 角色与选择保留",
    reloadedCharacter.avatar === "sprout" && reloadedCharacter.characterId === "sprout" && reloadedCharacter.source === "blender",
    JSON.stringify(reloadedCharacter),
  );
  await shot(page, "desktop-after-reload");
  const originalId = reloaded.id;

  // ---------------- Parent gate, handbook, export, import, switch ----------------
  console.log("  · 家长验证、成长手册、导出/恢复与档案切换");
  await page.locator("#btn-parent").click();
  await page.waitForSelector("#parent-gate-form");
  await page.fill("#parent-gate-input", "55");
  await page.locator("#parent-gate-form button[type=submit]").click();
  await page.waitForTimeout(200);
  check("家长验证：错误答案被拦截", await page.locator("#gate-error").isVisible());
  await page.fill("#parent-gate-input", "56");
  await page.locator("#parent-gate-form button[type=submit]").click();
  await page.waitForSelector(".handbook-modal");
  await page.waitForTimeout(650);
  check("成长手册：四学科报告", (await page.locator(".report-subject").count()) === 4);
  check("成长手册：统计卡与最近练习", (await page.locator(".stat-card").count()) === 4 && (await page.locator(".recent-row").count()) >= 1);
  const subjectText = await page.locator(".report-subjects").innerText();
  check("成长手册：显示分数披萨目标进度", subjectText.includes("分数披萨") && subjectText.includes("起步"), subjectText.replace(/\n/g, " ").slice(0, 100));
  await shot(page, "desktop-handbook");
  const exportNoteBefore = await page.locator("#export-note").innerText();

  const downloadPromise = page.waitForEvent("download", { timeout: 30000 });
  await page.locator("#btn-export").click();
  const download = await downloadPromise;
  const backupName = download.suggestedFilename();
  const backupPath = join(shotsDir, "backup.json");
  await download.saveAs(backupPath);
  const backup = JSON.parse(await readFile(backupPath, "utf8"));
  check("导出：文件名与 JSON 格式", /^xingya-backup-.+\.json$/.test(backupName) && backup.format === "xingya-backup", backupName);
  check("导出：带 SHA-256 校验与完整数据", /^[0-9a-f]{64}$/.test(backup.checksum ?? "") && backup.profile?.name === "小探索者" && backup.missionProgress.some((m) => m.missionId === "m02-m1") && backup.progress.length === 1 && backup.attempts.length === 1);
  const profilesBefore = await page.evaluate(async () => (await window.__xingyaApp.db.listProfiles()).length);

  await page.locator("#import-file").setInputFiles(backupPath);
  await page.waitForFunction((oldId) => window.__xingyaApp.profile?.id !== oldId && document.querySelector("#app")?.dataset.mode === "world", originalId, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector("#toast-root")?.innerText.includes("备份已恢复"), null, { timeout: 10000 });
  await page.waitForTimeout(800);
  const afterImport = await page.evaluate(async () => ({
    profiles: (await window.__xingyaApp.db.listProfiles()).length,
    name: window.__xingyaApp.profile?.name,
    id: window.__xingyaApp.profile?.id,
    missions: window.__xingyaApp.missionProgressList.map((m) => m.missionId),
    evidence: window.__xingyaApp.progressList.map((p) => p.evidenceCount),
    toast: document.querySelector("#toast-root")?.innerText ?? "",
  }));
  check("导入：校验通过并恢复为新档案", afterImport.profiles === profilesBefore + 1 && afterImport.name === "小探索者" && afterImport.id !== originalId, `${profilesBefore} → ${afterImport.profiles}`);
  check("导入：学习进度随备份恢复", afterImport.missions.includes("m02-m1") && afterImport.evidence.includes(3) && afterImport.toast.includes("备份已恢复"), afterImport.toast.replace(/\n/g, " ").slice(0, 48));
  await shot(page, "desktop-after-import");

  // Switch back to the original profile via the handbook.
  await page.locator("#btn-parent").click();
  await page.waitForSelector("#parent-gate-form");
  await page.fill("#parent-gate-input", "56");
  await page.locator("#parent-gate-form button[type=submit]").click();
  await page.waitForSelector(".handbook-modal");
  await page.waitForTimeout(450);
  check("成长手册：列出两个本地档案", (await page.locator(".profile-row").count()) === 2);
  await page.locator(`[data-switch-profile="${originalId}"]`).click();
  await page.waitForFunction((id) => window.__xingyaApp.profile?.id === id, originalId, { timeout: 30000 });
  await page.waitForTimeout(1100);
  check("档案切换：回到原档案并关闭弹窗", await page.evaluate((id) => window.__xingyaApp.profile?.id === id && document.querySelector("#modal-root")?.classList.contains("hidden"), originalId));
  check("导出提示：记录最近导出时间", (await page.evaluate(() => window.__xingyaApp.db.getMeta("lastExportAt"))).length > 10, "lastExportAt");
  void exportNoteBefore;

  // ---------------- Service worker + offline ----------------
  console.log("  · Service Worker 与离线启动");
  await page.waitForTimeout(1300);
  const swInfo = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    const cacheName = keys.find((k) => k.startsWith("xingya-shell-"));
    let entries = 0;
    if (cacheName) entries = (await (await caches.open(cacheName)).keys()).length;
    return {
      scope: reg.scope,
      active: reg.active?.state ?? null,
      controller: Boolean(navigator.serviceWorker.controller),
      cacheName,
      entries,
      caches: keys,
    };
  });
  check("Service Worker：已激活并接管页面", swInfo.active === "activated" && swInfo.controller, JSON.stringify({ active: swInfo.active, controller: swInfo.controller }));
  check("Service Worker：作用域匹配 GitHub Pages 子路径", swInfo.scope.endsWith(BASE_PATH), swInfo.scope);
  check("Service Worker：版本化预缓存完整", swInfo.entries >= 10 && swInfo.caches.filter((k) => k.startsWith("xingya-shell-")).length === 1, `${swInfo.entries} 项 / ${swInfo.cacheName}`);

  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await waitWorld(page);
  await page.waitForTimeout(1300);
  const offline = await snapshot(page);
  const offlineExtra = await page.evaluate(() => ({ online: navigator.onLine, bootHidden: document.querySelector("#boot-screen")?.classList.contains("hidden") ?? false }));
  check("离线：断网刷新仍从缓存启动", offlineExtra.online === false && offlineExtra.bootHidden === true, JSON.stringify(offlineExtra));
  check("离线：本机档案与进度可用", offline.name === "小探索者" && offline.missions.includes("m02-m1") && offline.zone === "math", JSON.stringify(offline.missions));
  await shot(page, "desktop-offline-hub");
  await page.evaluate(() => window.__xingyaApp.openStationBoard("m02"));
  await page.waitForSelector(".mission-board");
  await page.locator('[data-start-mission="m02-m1"]').click();
  await waitGame(page);
  await page.waitForTimeout(900);
  check("离线：无网络也能进入 3D 玩法", (await page.locator("#game-title").innerText()) === "分数披萨店");
  await shot(page, "desktop-offline-game");
  await jsClick(page, "#game-exit");
  await page.waitForSelector("[data-confirm-exit]");
  await page.locator("[data-confirm-exit]").click();
  await waitWorld(page);
  await page.waitForTimeout(350);
  await context.setOffline(false);
  await context.close();
}

async function runMobile() {
  console.log("\n── 移动端 390×844（触屏）与横屏 844×390：首屏、主城、地图、摇杆、分数披萨 ──");
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 4 });
  });
  const page = await context.newPage();
  activePage = page;
  page.setDefaultTimeout(35000);
  watchPage(page, "mobile");
  const noOverflow = async (label) => {
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, sh: document.documentElement.scrollHeight, ih: window.innerHeight }));
    check(`${label}：无横向溢出`, m.sw <= m.iw + 1, `${m.sw}/${m.iw}`);
  };

  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  await page.waitForTimeout(900);
  await shot(page, "mobile-onboarding");
  await noOverflow("移动端创建档案页");
  check("移动端：移动端点按友好的表单", await page.locator("#onboard-form").isVisible());
  await createProfile(page, "手机小探索者");
  check("移动端：触发触摸版引导", (await page.locator("#tutorial-text").innerText()).includes("摇杆"), (await page.locator("#tutorial-text").innerText()).slice(0, 36));
  await page.evaluate(() => window.__xingyaApp.showZoneRibbon("math"));
  await page.waitForTimeout(250);
  const ribbonDuring = await page.evaluate(() => {
    const tut = document.querySelector("#tutorial-card");
    const ribbon = document.querySelector("#zone-ribbon");
    const a = tut.getBoundingClientRect();
    const b = ribbon.getBoundingClientRect();
    const overlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return { tutorialVisible: Boolean(tut.offsetParent), ribbonVisible: Boolean(ribbon.offsetParent), overlap: Math.round(overlap), tutorialSeen: window.__xingyaApp.worldState?.tutorialSeen };
  });
  await page.evaluate(() => window.__xingyaApp.hideZoneRibbon());
  await page.waitForTimeout(200);
  const ribbonAfter = await page.evaluate(() => ({
    tutorialVisible: Boolean(document.querySelector("#tutorial-card").offsetParent),
    tutorialSeen: window.__xingyaApp.worldState?.tutorialSeen,
  }));
  check(
    "移动端：区域横幅不遮挡教学卡，消失后引导恢复",
    ribbonDuring.ribbonVisible && !ribbonDuring.tutorialVisible && ribbonDuring.overlap === 0 && ribbonAfter.tutorialVisible && ribbonAfter.tutorialSeen === false,
    JSON.stringify({ ribbonDuring, ribbonAfter }),
  );
  await shot(page, "mobile-hub-tutorial");
  await page.locator("#tutorial-close").click();
  await page.waitForTimeout(600);
  check("移动端：显示虚拟摇杆与触摸提示", (await page.locator("#joystick").isVisible()) && (await page.locator("#touch-hint").isVisible()));
  check("移动端：显示可点击的跳跃按钮", await page.locator("#btn-jump").isVisible());
  await noOverflow("移动端主城");
  await shot(page, "mobile-hub");

  await page.locator("#btn-jump").tap();
  const mobileJump = await page.evaluate(async () => {
    const w = window.__xingyaApp.world;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let activeSeen = false;
    let maxHeight = 0;
    for (let i = 0; i < 120; i++) {
      await sleep(25);
      const s = w.getJumpState();
      if (s.active) activeSeen = true;
      maxHeight = Math.max(maxHeight, s.height);
      if (activeSeen && !s.active) break;
    }
    return { activeSeen, maxHeight, final: w.getJumpState(), rootY: w.explorer.root.position.y };
  });
  check("移动端：点击跳跃按钮能起跳并落地", mobileJump.activeSeen && mobileJump.maxHeight > 0.6 && !mobileJump.final.active && mobileJump.rootY < 0.001, `峰值 ${mobileJump.maxHeight.toFixed(2)}`);
  await page.waitForTimeout(350);

  // Drag the joystick upward; explorer should move.
  const before = await page.evaluate(() => window.__xingyaApp.world.getSnapshot().position);
  const jbox = await page.locator("#joystick").boundingBox();
  if (jbox) {
    const cx = jbox.x + jbox.width / 2;
    const cy = jbox.y + jbox.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 34, { steps: 5 });
    await page.waitForTimeout(1000);
    await page.mouse.up();
    await page.waitForTimeout(250);
  }
  const after = await page.evaluate(() => window.__xingyaApp.world.getSnapshot().position);
  check("移动端：拖动虚拟摇杆可移动角色", Math.hypot(after.x - before.x, after.z - before.z) > 0.03, `${before.x.toFixed(2)},${before.z.toFixed(2)} → ${after.x.toFixed(2)},${after.z.toFixed(2)}`);
  await shot(page, "mobile-hub-after-joystick");

  await page.evaluate(() => {
    const w = window.__xingyaApp.world;
    w.goToNpc(w.getNpcInfo()[0].id);
  });
  await page.waitForSelector(".npc-modal", { timeout: 20000 });
  await page.waitForTimeout(350);
  const mobileNpc = await page.evaluate(() => {
    const card = document.querySelector(".npc-modal").getBoundingClientRect();
    const bubble = document.querySelector(".npc-dialog-bubble").getBoundingClientRect();
    const next = document.querySelector("#npc-dialog-next").getBoundingClientRect();
    return {
      sw: document.documentElement.scrollWidth,
      iw: innerWidth,
      cardLeft: Math.round(card.left),
      cardRight: Math.round(card.right),
      bubbleWidth: Math.round(bubble.width),
      nextHeight: Math.round(next.height),
      line: document.querySelector("#npc-dialog-line")?.textContent?.trim() ?? "",
    };
  });
  check(
    "移动端：伙伴对话弹窗适配 390 宽屏且按钮可点",
    mobileNpc.sw <= mobileNpc.iw + 1 && mobileNpc.cardLeft >= 0 && mobileNpc.cardRight <= mobileNpc.iw && mobileNpc.bubbleWidth > 240 && mobileNpc.nextHeight >= 44 && mobileNpc.line.length >= 6,
    JSON.stringify(mobileNpc),
  );
  await shot(page, "mobile-npc-dialogue");
  for (let i = 0; i < 6; i++) {
    if (!(await page.locator(".npc-modal").count())) break;
    await page.locator("#npc-dialog-next").tap();
    await page.waitForTimeout(170);
  }
  await page.waitForTimeout(350);
  check("移动端：伙伴对话可完整读完并关闭", !(await page.locator(".npc-modal").count()) && (await page.evaluate(() => window.__xingyaApp.world.inputEnabled === true)));

  await page.locator("#btn-map").click();
  await page.waitForSelector(".map-subject-card");
  await page.waitForTimeout(450);
  await shot(page, "mobile-map");
  check("移动端：地图四学科完整列出", (await page.locator(".map-subject-card").count()) === 4);
  await noOverflow("移动端学科地图");
  await page.evaluate(() => {
    const scroller = document.querySelector(".modal-scroll");
    scroller.scrollTop = scroller.scrollHeight;
  });
  await page.waitForTimeout(250);
  const pinnedClose = await page.evaluate(() => {
    const scroller = document.querySelector(".modal-scroll");
    const close = document.querySelector(".modal-close").getBoundingClientRect();
    const card = document.querySelector(".modal-card").getBoundingClientRect();
    return {
      scrolled: scroller.scrollTop > 0,
      closeTop: Math.round(close.top),
      closeBottom: Math.round(close.bottom),
      closeRight: Math.round(close.right),
      cardBottom: Math.round(card.bottom),
      vw: innerWidth,
      vh: innerHeight,
    };
  });
  check(
    "移动端：长弹窗滚动后关闭按钮仍固定可见",
    pinnedClose.scrolled && pinnedClose.closeTop >= 0 && pinnedClose.closeBottom <= pinnedClose.vh && pinnedClose.closeRight <= pinnedClose.vw && pinnedClose.closeBottom <= pinnedClose.cardBottom,
    JSON.stringify(pinnedClose),
  );
  await page.locator(".modal-close").click();
  await page.waitForTimeout(400);

  await page.evaluate(() => window.__xingyaApp.openStationBoard("m02"));
  await page.waitForSelector(".mission-board .mission-card");
  await page.waitForTimeout(400);
  await shot(page, "mobile-m02-board");
  check("移动端：任务板可用", (await page.locator(".mission-card").count()) === 3);
  await page.locator('[data-start-mission="m02-m1"]').click();
  await waitGame(page);
  await page.waitForTimeout(1200);
  await shot(page, "mobile-m02-cut");
  check("移动端：游戏中底部面板在视口内", await page.evaluate(() => {
    const root = document.querySelector("#game-root").getBoundingClientRect();
    return root.bottom <= window.innerHeight + 1 && root.left >= 0 && root.right <= window.innerWidth + 1;
  }));
  const rootOverflow = await page.evaluate(() => {
    const root = document.querySelector("#game-root");
    return { sw: root.scrollWidth, cw: root.clientWidth };
  });
  check("移动端：游戏面板无横向溢出", rootOverflow.sw <= rootOverflow.cw + 1, JSON.stringify(rootOverflow));

  // One complete round on mobile with the DOM step buttons.
  for (let i = 0; i < 10; i++) await jsClick(page, '[data-angle="15"]');
  await jsClick(page, '[data-angle="5"]');
  await jsClick(page, '[data-action="cut"]');
  await page.waitForTimeout(400);
  await shot(page, "mobile-m02-serve");
  await jsClick(page, '[data-action="addS"]');
  await page.waitForTimeout(180);
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForTimeout(1500);
  check("移动端：完成一轮并进入第二轮", (await page.locator(".round-label").innerText()).startsWith("1 / 3"), await page.locator(".round-label").innerText());
  await shot(page, "mobile-m02-round2");

  // Landscape phone.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(1000);
  await shot(page, "mobile-landscape-game");
  const landscape = await page.evaluate(() => {
    const root = document.querySelector("#game-root").getBoundingClientRect();
    const top = document.querySelector(".game-top").getBoundingClientRect();
    return { rootTop: Math.round(root.top), rootBottom: Math.round(root.bottom), topBottom: Math.round(top.bottom), ih: window.innerHeight, iw: window.innerWidth, sw: document.documentElement.scrollWidth };
  });
  check("横屏：游戏面板不超出视口且留有 3D 区域", landscape.rootBottom <= landscape.ih + 1 && landscape.rootTop > landscape.topBottom && landscape.sw <= landscape.iw + 1, JSON.stringify(landscape));
  await jsClick(page, "#game-exit");
  await page.waitForSelector("[data-confirm-exit]");
  await page.locator("[data-confirm-exit]").click();
  await waitWorld(page);
  await page.waitForTimeout(700);
  await shot(page, "mobile-landscape-hub");
  check("横屏：主城摇杆、跳跃与返回按钮可见", await page.evaluate(() => {
    const joy = document.querySelector("#joystick").getBoundingClientRect();
    const jump = document.querySelector("#btn-jump").getBoundingClientRect();
    const back = document.querySelector("#btn-back-hub").getBoundingClientRect();
    return joy.width > 60 && joy.bottom <= innerHeight + 1 && jump.width > 40 && jump.bottom <= innerHeight + 1 && jump.right <= innerWidth + 1 && back.right <= innerWidth + 1;
  }));
  await noOverflow("移动横屏主城");
  await context.close();
}

try {
  if (!existsSync(join(distDir, "index.html"))) {
    throw new Error("找不到 dist/index.html，请先运行 npm run build。");
  }
  browser = await launchBrowser();
  const version = browser.version();
  console.log(`Chromium: ${version}`);
  await runDesktop();
  await runMobile();
  check("全程无 console.error 或未捕获异常", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" || "));
} catch (err) {
  fatal = err;
  console.error(`\n✗ 测试中断：${err?.message ?? err}`);
  if (activePage) {
    try {
      await activePage.screenshot({ path: join(shotsDir, "zz-failure.png"), timeout: 60000 });
    } catch {
      /* ignore */
    }
  }
  console.error("已收集的检查：", checks.filter((c) => c.ok).length, "通过 /", checks.filter((c) => !c.ok).length, "失败");
} finally {
  const finishedAt = new Date();
  const failed = checks.filter((c) => !c.ok);
  const passed = checks.filter((c) => c.ok);
  const report = {
    title: "星芽岛 E2E smoke report",
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationSeconds: Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000),
    baseUrl,
    browser: browser ? `Chromium ${browser.version()}` : "unavailable",
    command: "npm run test:e2e",
    checks: checks,
    summary: { total: checks.length, passed: passed.length, failed: failed.length, fatal: fatal ? String(fatal.message ?? fatal) : null },
    consoleErrors,
    screenshots: shots,
    templates: templateResults,
  };
  await writeFile(join(shotsDir, "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8").catch(() => {});
  const md = [
    "# 星芽岛 E2E smoke 报告",
    "",
    `- 时间：${report.startedAt} → ${report.finishedAt}（${report.durationSeconds} 秒）`,
    `- 浏览器：${report.browser}`,
    `- 测试地址：${baseUrl}（模拟 GitHub Pages 项目子路径）`,
    `- 结果：**${passed.length} / ${checks.length} 通过**${failed.length ? `，${failed.length} 失败` : ""}${fatal ? `；中断原因：${fatal.message ?? fatal}` : ""}`,
    "",
    "## 检查项",
    "",
    "| 结果 | 检查项 | 详情 |",
    "| --- | --- | --- |",
    ...checks.map((c) => `| ${c.ok ? "✅ PASS" : "❌ FAIL"} | ${String(c.name).replaceAll("|", "\\|")} | ${String(c.detail).replaceAll("|", "\\|").replace(/\n/g, " ").slice(0, 120)} |`),
    "",
    "## 已启动的模板",
    "",
    "| 模板 | 名称 | 关卡数 | 首关轮数 | L1 提示摘要 |",
    "| --- | --- | --- | --- | --- |",
    ...templateResults.map((t) => `| ${t.id} | ${t.title} | ${t.cards} | ${t.rounds} | ${String(t.hint).replaceAll("|", "\\|")} |`),
    "",
    "## 截图",
    "",
    ...shots.map((s) => `- ${s}`),
    "",
    "## 说明",
    "",
    "- 本测试通过自带的静态服务器把 `dist/` 挂在 `/xingya-test/` 子路径下，以验证 GitHub Pages 项目站的相对路径与 Service Worker 作用域。",
    "- 这是真实 Chromium 中的端到端功能测试；Safari / iOS 真机与 Android 真机不在自动化范围内，发布前建议按 README 的真机清单复核。",
    "",
  ].join("\n");
  await writeFile(join(shotsDir, "REPORT.md"), md, "utf8").catch(() => {});
  if (browser) await browser.close().catch(() => {});
  await new Promise((resolveClose) => server.close(resolveClose));
  console.log("\n" + "=".repeat(56));
  console.log(`E2E 结果：${passed.length} 通过 / ${failed.length} 失败 / 共 ${checks.length} 项，用时 ${report.durationSeconds} 秒`);
  console.log(`报告：${join(shotsDir, "REPORT.md")}`);
  if (failed.length || fatal) {
    console.log("失败项：");
    for (const c of failed) console.log(` - ${c.name} ${c.detail}`);
    if (consoleErrors.length) console.log("控制台错误：\n" + consoleErrors.slice(0, 8).join("\n"));
    process.exitCode = 1;
  } else {
    console.log("全部通过 ✅");
  }
}
