#!/usr/bin/env node
/**
 * Optional WebKit / Safari-engine check for the iPhone-sized app.
 *
 * Uses Playwright WebKit. Install it with `npx playwright install webkit`, or
 * point PLAYWRIGHT_WEBKIT_EXECUTABLE at a WebKit build (on Windows, the
 * extracted archive contains Playwright.exe). Tests onboarding, hub, touch
 * joystick, map, a fraction-pizza round, parent gate/handbook, IndexedDB
 * persistence after reload, and screenshots every step.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const distDir = resolve(appRoot, "dist");
const outDir = resolve(appRoot, "screenshots", "safari");
const BASE_PATH = "/xingya-test/";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
};

function startServer() {
  return new Promise((resolveServer, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const u = new URL(req.url ?? "/", "http://127.0.0.1");
        if (!u.pathname.startsWith(BASE_PATH)) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const rel = decodeURIComponent(u.pathname.slice(BASE_PATH.length)) || "index.html";
        const safe = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
        const file = resolve(distDir, safe);
        if (!file.startsWith(distDir + sep) || !existsSync(file)) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const info = await stat(file);
        res.writeHead(200, { "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream", "Content-Length": info.size, "Cache-Control": "no-store" });
        createReadStream(file).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolveServer(server));
  });
}

function findWebkit() {
  const candidates = [
    process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE,
    resolve(appRoot, ".cache", "webkit", "Playwright.exe"),
    resolve(appRoot, ".cache", "webkit", "pw_run.sh"),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

const checks = [];
const errors = [];
const warnings = [];
const shots = [];
let browser = null;
let server = null;
let fatal = null;
let page = null;

function check(name, ok, detail = "") {
  checks.push({ name, ok: Boolean(ok), detail: String(detail ?? "") });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
  if (!ok) throw new Error(`检查失败：${name}${detail ? `（${detail}）` : ""}`);
}
const jsClick = (pg, sel) =>
  pg.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error("missing " + s);
    el.click();
  }, sel);
async function shot(name) {
  const file = `${String(shots.length + 1).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: join(outDir, file), timeout: 90000 });
  shots.push(file);
}

try {
  if (!existsSync(join(distDir, "index.html"))) throw new Error("找不到 dist/index.html，请先运行 npm run build。");
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}${BASE_PATH}`;
  const exe = findWebkit();
  try {
    browser = await webkit.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  } catch (err) {
    throw new Error(
      [
        "无法启动 Playwright WebKit。",
        "请运行：npx playwright install webkit（需要下载 WebKit 浏览器）",
        "或设置 PLAYWRIGHT_WEBKIT_EXECUTABLE 指向 WebKit 可执行文件。",
        String(err?.message ?? err),
      ].join("\n"),
    );
  }
  console.log(`WebKit (Safari engine): ${browser.version()}\n站点子路径: ${baseUrl}`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "zh-CN",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  });
  page = await context.newPage();
  page.setDefaultTimeout(40000);
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
    else if (m.type() === "warning") warnings.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "onboarding", null, { timeout: 60000 });
  await page.waitForTimeout(900);
  await shot("webkit-onboarding");
  check("WebKit：创建档案页可用", await page.locator("#onboard-form").isVisible());
  check("WebKit：页面无横向溢出", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.fill("#profile-name", "Safari小探索者");
  await jsClick(page, ".consent-line");
  await page.locator("#onboard-form button[type=submit]").click();
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 30000 });
  await page.waitForTimeout(1400);
  check("WebKit：WebGL 主城启动", await page.evaluate(() => Boolean(window.__xingyaApp.stage) && !window.__xingyaApp.stage.renderer.getContext().isContextLost()));
  check("WebKit：新手引导使用触摸文案", (await page.locator("#tutorial-text").innerText()).includes("摇杆"));
  await shot("webkit-hub-tutorial");
  await page.locator("#tutorial-close").click();
  await page.waitForTimeout(600);
  check("WebKit：摇杆与触摸提示可见", (await page.locator("#joystick").isVisible()) && (await page.locator("#touch-hint").isVisible()));
  await shot("webkit-hub");
  const before = await page.evaluate(() => window.__xingyaApp.world.getSnapshot().position);
  const jb = await page.locator("#joystick").boundingBox();
  if (jb) {
    const cx = jb.x + jb.width / 2;
    const cy = jb.y + jb.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 34, { steps: 4 });
    await page.waitForTimeout(950);
    await page.mouse.up();
    await page.waitForTimeout(200);
  }
  const after = await page.evaluate(() => window.__xingyaApp.world.getSnapshot().position);
  check("WebKit：拖动虚拟摇杆移动角色", Math.hypot(after.x - before.x, after.z - before.z) > 0.03, `${before.x.toFixed(2)},${before.z.toFixed(2)} → ${after.x.toFixed(2)},${after.z.toFixed(2)}`);
  await shot("webkit-hub-after-joystick");

  await page.locator("#btn-map").click();
  await page.waitForSelector(".map-subject-card");
  await page.waitForTimeout(450);
  check("WebKit：地图列出四学科", (await page.locator(".map-subject-card").count()) === 4);
  await shot("webkit-map");
  await page.locator(".modal-close").click();
  await page.waitForTimeout(400);

  await page.evaluate(() => window.__xingyaApp.openStationBoard("m02"));
  await page.waitForSelector(".mission-board .mission-card");
  await page.waitForTimeout(450);
  check("WebKit：任务板三关", (await page.locator(".mission-card").count()) === 3);
  await shot("webkit-m02-board");
  await page.locator('[data-start-mission="m02-m1"]').click();
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "game", null, { timeout: 30000 });
  await page.waitForTimeout(1400);
  await shot("webkit-m02-cut");
  check("WebKit：进入分数披萨并渲染 3D", await page.evaluate(() => Boolean(window.__xingyaApp.host?.scene) && document.querySelector("#game-root").innerHTML.length > 200));
  for (let i = 0; i < 10; i++) await jsClick(page, '[data-angle="15"]');
  await jsClick(page, '[data-angle="5"]');
  await jsClick(page, '[data-action="cut"]');
  await page.waitForTimeout(450);
  await shot("webkit-m02-serve");
  await jsClick(page, '[data-action="addS"]');
  await page.waitForTimeout(180);
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForTimeout(1550);
  check("WebKit：完成一轮进入第二轮", (await page.locator(".round-label").innerText()).startsWith("1 / 3"), await page.locator(".round-label").innerText());
  await shot("webkit-m02-round2");
  await jsClick(page, "#game-exit");
  await page.waitForSelector("[data-confirm-exit]");
  await page.locator("[data-confirm-exit]").click();
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 30000 });
  await page.waitForTimeout(600);
  check("WebKit：退出后回到主城且未保存未完成关", !(await page.evaluate(() => window.__xingyaApp.missionProgressList.some((m) => m.missionId === "m02-m2"))));

  // Complete round 1 once more and finish the mission, to check finish + settlement in WebKit.
  await page.evaluate(() => window.__xingyaApp.openStationBoard("m02"));
  await page.waitForSelector('[data-start-mission="m02-m1"]');
  await page.locator('[data-start-mission="m02-m1"]').click();
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "game", null, { timeout: 30000 });
  await page.waitForTimeout(900);
  const cut = async (n15, n5) => {
    for (let i = 0; i < n15; i++) await jsClick(page, '[data-angle="15"]');
    for (let i = 0; i < n5; i++) await jsClick(page, '[data-angle="5"]');
    await jsClick(page, '[data-action="cut"]');
    await page.waitForTimeout(280);
  };
  await cut(10, 1);
  await jsClick(page, '[data-action="addS"]');
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForTimeout(1500);
  await cut(6, 1);
  await cut(8, 0);
  await jsClick(page, '[data-action="addS"]');
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForTimeout(1500);
  await cut(4, 1);
  await cut(6, 0);
  await cut(6, 0);
  await jsClick(page, '[data-action="addS"]');
  await jsClick(page, '[data-action="confirmServe"]');
  await page.waitForSelector(".result-modal", { timeout: 15000 });
  await page.waitForTimeout(500);
  check("WebKit：通关结算弹窗与三星", (await page.locator(".result-star").count()) === 3 && (await page.locator(".result-modal").innerText()).includes("独立完成 3 次"));
  await shot("webkit-m02-result");
  await page.locator('[data-result="continue"]').click();
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 30000 });
  await page.waitForTimeout(900);

  // Reload: IndexedDB persistence in WebKit.
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.querySelector("#app")?.dataset.mode === "world", null, { timeout: 30000 });
  await page.waitForTimeout(1400);
  const persisted = await page.evaluate(() => ({ name: window.__xingyaApp.profile?.name, missions: window.__xingyaApp.missionProgressList.map((m) => m.missionId), evidence: window.__xingyaApp.progressList.map((p) => p.evidenceCount) }));
  check("WebKit：刷新后 IndexedDB 档案与进度保留", persisted.name === "Safari小探索者" && persisted.missions.includes("m02-m1") && persisted.evidence.includes(3), JSON.stringify(persisted));
  check("WebKit：刷新后回到主城", (await page.locator("#world-ui").isVisible()) && (await page.locator("#hud-name").innerText()) === "Safari小探索者");
  await shot("webkit-after-reload");

  // Parent gate + handbook.
  await page.locator("#btn-parent").click();
  await page.waitForSelector("#parent-gate-form");
  await page.fill("#parent-gate-input", "56");
  await page.locator("#parent-gate-form button[type=submit]").click();
  await page.waitForSelector(".handbook-modal");
  await page.waitForTimeout(600);
  check("WebKit：家长中心与成长手册可用", (await page.locator(".report-subject").count()) === 4 && (await page.locator(".handbook-modal").isVisible()));
  await shot("webkit-handbook");
  await page.locator(".modal-close").click();
  await page.waitForTimeout(300);

  await page.waitForTimeout(600);
  check("WebKit：全程无 console.error / 未捕获异常", errors.length === 0, errors.slice(0, 2).join(" || "));
} catch (err) {
  fatal = err;
  console.error(`\n✗ WebKit 检查中断：${err?.message ?? err}`);
  if (page) {
    try {
      await page.screenshot({ path: join(outDir, "zz-failure.png"), timeout: 60000 });
    } catch {
      /* ignore */
    }
  }
} finally {
  const failed = checks.filter((c) => !c.ok);
  const passed = checks.filter((c) => c.ok);
  const md = [
    "# WebKit（Safari 引擎）iPhone 视口检查",
    "",
    `- 时间：${new Date().toISOString()}`,
    `- 引擎：${browser ? `Playwright WebKit ${browser.version()}` : "未启动"}`,
    `- 视口：390×844（DPR 2，触摸，iPhone UA）`,
    `- 结果：**${passed.length} / ${checks.length} 通过**${failed.length ? `，${failed.length} 失败` : ""}${fatal ? `；中断：${fatal.message ?? fatal}` : ""}`,
    "",
    "| 结果 | 检查项 | 详情 |",
    "| --- | --- | --- |",
    ...checks.map((c) => `| ${c.ok ? "✅ PASS" : "❌ FAIL"} | ${String(c.name).replaceAll("|", "\\|")} | ${String(c.detail).replaceAll("|", "\\|").replace(/\n/g, " ").slice(0, 100)} |`),
    "",
    "## 截图",
    "",
    ...shots.map((s) => `- ${s}`),
    "",
    `控制台警告（${warnings.length}）：${warnings.slice(0, 3).join(" | ") || "无"}`,
    "",
    "> 说明：这是 Playwright 的 WebKit 18.2 无头浏览器在 iPhone 尺寸下的验证，用来补充 iOS Safari 兼容性证据；它不能替代 iPhone 真机测试，尤其不能验证真实设备上的语音、安装到主屏幕和系统存储回收行为。",
    "",
  ].join("\n");
  await writeFile(join(outDir, "REPORT.md"), md, "utf8").catch(() => {});
  await writeFile(join(outDir, "report.json"), JSON.stringify({ checks, errors, warnings, shots, fatal: fatal ? String(fatal.message ?? fatal) : null }, null, 2), "utf8").catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (server) await new Promise((r) => server.close(r));
  console.log(`\nSafari/WebKit 结果：${passed.length} 通过 / ${failed.length} 失败 / 共 ${checks.length} 项`);
  console.log(`报告：${join(outDir, "REPORT.md")}`);
  if (failed.length || fatal) process.exitCode = 1;
}
