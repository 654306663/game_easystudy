import * as THREE from "three";
import { TEMPLATES_BY_ID } from "../core/content";
import type { HintLevel, MissionDef } from "../core/types";
import {
  BaseGame,
  addClouds,
  clamp,
  createGameScene,
  damp,
  disposeThree,
  easeInOutQuad,
  easeOutCubic,
  installTapPicker,
  makeLabel,
  setPickable,
} from "./kit";
import type { GameContext, GameModule } from "./kit";

/* ========================================================================== *
 * 星芽岛 · 英语 3D 玩法模块
 *   e01 字母回声谷（1–2 年级，听辨首音 / 基础词汇 / 简单指令；不评拼写与字母—音素对应）
 *   e02 单词集市（3–4 年级，按中文词义点 3D 字母牌拼 3–5 字母单词）
 *   e03 问路小镇（5–6 年级，先礼貌问句，再听路线在 3D 小镇选方向并送达、回应）
 *
 * 设计约定：
 *   - 每关一个 MissionDef；`rounds` 与每关实际 recordEvidence 次数一致。
 *   - 3D 画面承担核心操作；DOM 面板提供等价按钮与始终可见的文字，语音只是增强。
 *   - 每轮只在真正完成时记录一次证据；答错/提示只影响 errors 与 kind。
 *   - 所有动画在 update(dt) 中驱动；定时器、监听器与 Three 资源都在清理路径中释放。
 * ========================================================================== */

/* ----------------------------- basic helpers ----------------------------- */

const INK = "#173b37";
const BLUE = "#2f709e";
const UI_FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

function missionIndex(missionId: string): number {
  const n = parseInt(missionId.split("-m")[1] ?? "1", 10);
  return clamp(Number.isFinite(n) ? n - 1 : 0, 0, 2);
}

function esc(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function rndInt(n: number): number {
  return Math.floor(Math.random() * n);
}

/** Deterministic shuffle: questions and letter pools are reproducible. */
function seededShuffle<T>(items: T[], seed: number): T[] {
  const a = items.slice();
  let s = Math.abs(Math.floor(seed)) % 2147483646;
  if (s <= 0) s += 2147483645;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    const tmp = a[i]!;
    a[i] = a[j]!;
    a[j] = tmp;
  }
  return a;
}

function hashText(text: string): number {
  let h = 17;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 2147483647;
  return h;
}

function drawRoundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

function canvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function standard(color: string, roughness = 0.9, flatShading = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, flatShading });
}

interface BurstOptions {
  count?: number;
  colors?: string[];
  speed?: number;
  up?: number;
  gravity?: number;
  size?: number;
  life?: number;
}

/* ------------------------------- panel CSS ------------------------------- */

const PANEL_CSS = `
.eng-game{--ink:#173b37;--blue:#2f709e;--blue2:#4f97c4;--good:#23764e;--warn:#b25f33;box-sizing:border-box;width:100%;max-width:860px;margin:0 auto;padding:11px 14px 9px;background:linear-gradient(180deg,rgba(255,252,245,.985),rgba(252,246,233,.985));border:1px solid rgba(47,112,158,.22);border-radius:20px;box-shadow:0 10px 30px rgba(20,50,45,.16);font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC","Segoe UI",sans-serif;color:var(--ink);font-size:15px;line-height:1.35;text-align:left}
.eng-game *{box-sizing:border-box}
.eng-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:6px}
.eng-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:999px;background:rgba(79,151,196,.14);color:#2f6a92;font-size:12px;font-weight:700;letter-spacing:.01em;white-space:nowrap}
.eng-chip.gold{background:rgba(232,176,74,.22);color:#855710}
.eng-chip.green{background:rgba(60,150,100,.16);color:#1f6a49}
.eng-spacer{flex:1 1 auto}
.eng-btn{appearance:none;-webkit-appearance:none;border:1.5px solid rgba(23,59,55,.16);background:#fffdf8;color:var(--ink);font-family:inherit;font-weight:700;font-size:14px;line-height:1.25;padding:8px 13px;min-height:40px;border-radius:13px;cursor:pointer;touch-action:manipulation;transition:transform .12s ease,background .15s ease,border-color .15s ease,box-shadow .15s ease;box-shadow:0 2px 0 rgba(23,59,55,.08);display:inline-flex;align-items:center;justify-content:center;gap:6px}
.eng-btn:hover{background:#fff;border-color:rgba(47,112,158,.45);transform:translateY(-1px)}
.eng-btn:active{transform:translateY(1px) scale(.985);box-shadow:none}
.eng-btn:focus-visible,.eng-letter:focus-visible{outline:3px solid rgba(79,151,196,.55);outline-offset:2px}
.eng-btn:disabled{opacity:.48;cursor:not-allowed;transform:none;box-shadow:none}
.eng-btn.primary{background:linear-gradient(180deg,#5ba7d2,#3a82b0);border-color:#2f709e;color:#fff;box-shadow:0 3px 0 #255a80,0 6px 14px rgba(47,112,158,.25)}
.eng-btn.primary:hover{background:linear-gradient(180deg,#69b1d9,#3a82b0)}
.eng-btn.primary:disabled{background:#9db9c9;border-color:#8aa8b9;box-shadow:none}
.eng-btn.gold{background:linear-gradient(180deg,#f6c96b,#e8b04a);border-color:#c99232;color:#4b3208;box-shadow:0 3px 0 #b9842c}
.eng-btn.ghost{background:transparent;border-color:rgba(23,59,55,.18);box-shadow:none;color:#3b5a56}
.eng-btn.small{min-height:32px;padding:5px 10px;font-size:12px;border-radius:10px}
.eng-btn.speaker{background:#eef7fc;border-color:rgba(47,112,158,.35);color:#225a80}
.eng-prompt{font-size:16px;font-weight:800;line-height:1.42;color:var(--ink);margin:1px 0 3px}
.eng-prompt b{color:var(--blue)}
.eng-prompt .eng-sound{display:inline-block;margin:0 3px;padding:1px 8px;border-radius:8px;background:#fff2cf;border:1.5px solid #e8b04a;color:#7a4a06;font-weight:900;letter-spacing:.03em}
.eng-sub{font-size:12px;color:#5f7470;line-height:1.45}
.eng-feedback{min-height:19px;margin-top:5px;font-size:13px;font-weight:600;color:#5a6f6b;line-height:1.38}
.eng-feedback.good{color:var(--good)}
.eng-feedback.bad{color:var(--warn)}
.eng-feedback.info{color:#4c6a80}
.eng-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.eng-fallback{margin-top:6px;padding:6px 10px;border-radius:11px;background:rgba(79,151,196,.1);color:#255a7f;font-size:13px;font-weight:600;line-height:1.45}
.eng-fallback b{color:#17496b}
.eng-hidden{display:none!important}

/* E-01 回声石选项卡 */
.eng-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px}
.eng-opt{flex-direction:column;gap:1px;padding:8px 6px 7px;min-height:84px;border-radius:16px;background:#fffdf8;border:2px solid rgba(23,59,55,.13);position:relative;overflow:hidden;box-shadow:0 3px 0 rgba(23,59,55,.07)}
.eng-opt .emoji{font-size:31px;line-height:1.1;font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif}
.eng-opt .word{font-size:16px;font-weight:900;color:var(--ink);letter-spacing:.01em}
.eng-opt .zh{font-size:11px;font-weight:700;color:#7a8b87}
.eng-opt:hover{border-color:#4f97c4;background:#fff}
.eng-opt.is-wrong{animation:eng-shake .4s ease;border-color:#d98a5a;background:#fff4ea}
.eng-opt.is-right{border-color:#3c9a6d;background:#ecf9f0;box-shadow:0 0 0 3px rgba(60,154,109,.16)}
.eng-opt.is-hint{border-color:#e8b04a;background:#fff8e6;box-shadow:0 0 0 3px rgba(232,176,74,.28);animation:eng-pulse 1.15s ease-in-out infinite}

/* E-02 字母牌 */
.eng-e02 .eng-clue{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:1px}
.eng-clue-emoji{font-size:34px;line-height:1;font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif}
.eng-clue-text{font-size:15px;font-weight:800;color:var(--ink)}
.eng-clue-text b{font-size:20px;color:var(--blue);margin-left:3px}
.eng-built{display:inline-flex;gap:4px;margin-left:auto;align-items:center}
.eng-slot{width:29px;height:35px;border-radius:9px;background:#fff;border:1.5px dashed rgba(47,112,158,.4);display:inline-flex;align-items:center;justify-content:center;font-size:18px;font-weight:900;color:var(--ink);text-transform:lowercase;line-height:1}
.eng-slot.is-filled{border-style:solid;border-color:#2f709e;background:#eaf4fb;box-shadow:inset 0 -2px 0 rgba(47,112,158,.15)}
.eng-slot.is-next{border-color:#e8b04a;background:#fffaea;box-shadow:0 0 0 3px rgba(232,176,74,.25);animation:eng-pulse 1.2s ease-in-out infinite}
.eng-slot.is-bad{border-style:solid;border-color:#d98a5a;background:#fff2e8;color:#a4531f}
.eng-letters{display:flex;flex-wrap:wrap;justify-content:center;gap:7px;margin-top:9px}
.eng-letter{width:48px;height:52px;padding:0;min-height:0;font-size:23px;font-weight:900;border-radius:13px;background:#fffdf6;border:2px solid rgba(23,59,55,.14);box-shadow:0 3px 0 rgba(23,59,55,.1);font-family:inherit;color:var(--ink);cursor:pointer;transition:transform .1s ease,background .15s ease,opacity .15s ease;touch-action:manipulation;text-transform:lowercase;line-height:1}
.eng-letter:hover{background:#fff;border-color:#4f97c4;transform:translateY(-2px)}
.eng-letter:active{transform:translateY(1px);box-shadow:none}
.eng-letter:disabled,.eng-letter.is-used{opacity:.25;cursor:default;transform:none;box-shadow:none;background:#f1ece0;border-color:rgba(23,59,55,.1)}
.eng-letter.is-hint{border-color:#e8b04a;background:#fff5d9;box-shadow:0 0 0 3px rgba(232,176,74,.38);animation:eng-pulse 1.1s ease-in-out infinite;opacity:1}
.eng-actions{display:flex;justify-content:center;gap:8px;margin-top:9px;flex-wrap:wrap}

/* E-03 问路小镇 */
.eng-e03 .eng-dest{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;background:#fff3d6;border:1.5px solid rgba(201,146,50,.35);color:#6b4609;font-size:12.5px;font-weight:800;white-space:nowrap}
.eng-e03 .eng-dest .em{font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif;font-size:15px;line-height:1}
.eng-e03 .eng-ask{display:flex;flex-direction:column;gap:7px;margin-top:7px}
.eng-e03 .eng-ask-opt{width:100%;justify-content:flex-start;text-align:left;padding:8px 11px;min-height:44px;border-radius:14px;font-weight:700;font-size:14px;line-height:1.35;background:#fffdf8}
.eng-e03 .eng-badge{flex:0 0 24px;width:24px;height:24px;border-radius:8px;background:rgba(79,151,196,.16);color:#2f709e;font-size:12px;display:inline-flex;align-items:center;justify-content:center;font-weight:900}
.eng-e03 .eng-ask-opt .txt{flex:1 1 auto}
.eng-e03 .eng-ask-opt.is-wrong,.eng-e03 .eng-reply-opt.is-wrong{animation:eng-shake .4s ease;border-color:#d98a5a;background:#fff4ea}
.eng-e03 .eng-ask-opt.is-right,.eng-e03 .eng-reply-opt.is-right{border-color:#3c9a6d;background:#ecf9f0;box-shadow:0 0 0 3px rgba(60,154,109,.16)}
.eng-e03 .eng-ask-opt.is-hint,.eng-e03 .eng-reply-opt.is-hint,.eng-dir.is-hint{border-color:#e8b04a;background:#fff8e6;box-shadow:0 0 0 3px rgba(232,176,74,.28);animation:eng-pulse 1.15s ease-in-out infinite}
.eng-e03 .eng-ask-opt:disabled,.eng-e03 .eng-reply-opt:disabled{opacity:.55}
.eng-route{margin-top:6px;padding:8px 12px 9px;border-radius:14px;background:linear-gradient(180deg,#fdf8ec,#fff2dc);border:1.5px solid rgba(201,146,50,.36);box-shadow:inset 0 1px 0 rgba(255,255,255,.7)}
.eng-route-en{font-size:15.5px;font-weight:800;line-height:1.45;color:#3b2d14}
.eng-route-zh{font-size:12px;color:#7c6a4d;font-weight:600;margin-top:2px;line-height:1.42}
.eng-steps{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
.eng-step{display:inline-flex;align-items:center;gap:5px;padding:3px 9px 3px 4px;border-radius:999px;background:rgba(23,59,55,.07);color:#4d635e;font-size:12px;font-weight:700;line-height:1.3}
.eng-step .num{width:17px;height:17px;border-radius:50%;background:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:10px;color:#2f709e;flex:0 0 17px}
.eng-step.is-current{background:#2f709e;color:#fff;box-shadow:0 3px 8px rgba(47,112,158,.28)}
.eng-step.is-done{background:rgba(60,150,100,.16);color:#1f6a49}
.eng-dirs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:8px}
.eng-dir{flex-direction:column;gap:0;padding:6px 4px;min-height:58px;border-radius:14px;background:#fffdf8;border:2px solid rgba(23,59,55,.13);box-shadow:0 3px 0 rgba(23,59,55,.07)}
.eng-dir .arw{font-size:17px;line-height:1.1;color:#2f709e;font-weight:900}
.eng-dir .zh{font-size:15px;font-weight:900;color:var(--ink);line-height:1.25}
.eng-dir .en{font-size:10.5px;color:#6e817d;font-weight:700;line-height:1.25}
.eng-dir:hover{border-color:#4f97c4;background:#fff}
.eng-dir.is-wrong{border-color:#d98a5a;background:#fff4ea;animation:eng-shake .4s ease}
.eng-arrival{margin-top:7px;padding:8px 12px;border-radius:14px;background:rgba(60,150,100,.09);border:1.5px solid rgba(60,150,100,.26)}
.eng-arrival-en{font-size:15px;font-weight:800;color:#1d5a43;line-height:1.45}
.eng-arrival-zh{font-size:12px;color:#5b7169;font-weight:600;margin-top:2px;line-height:1.42}
.eng-reply{display:flex;flex-direction:column;gap:7px;margin-top:8px}
.eng-reply-opt{width:100%;justify-content:flex-start;text-align:left;min-height:44px;padding:8px 11px;border-radius:14px;font-size:14px;font-weight:700;line-height:1.4;background:#fffdf8}
.eng-reply-title{font-size:13px;font-weight:800;color:#3c5c55;margin-top:7px}
.eng-e03 .eng-tip{font-size:12px;color:#6b7f7a;font-weight:600;line-height:1.45}

@keyframes eng-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-5px)}40%{transform:translateX(4px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}
@keyframes eng-pulse{0%,100%{box-shadow:0 0 0 0 rgba(232,176,74,0)}50%{box-shadow:0 0 0 4px rgba(232,176,74,.32)}}
@keyframes eng-pop{0%{transform:scale(.92)}65%{transform:scale(1.05)}100%{transform:scale(1)}}

@media (max-width:560px){
.eng-game{padding:9px 10px 7px;border-radius:16px;font-size:13.5px}
.eng-head{gap:5px;margin-bottom:5px}
.eng-chip{font-size:11px;padding:2px 8px}
.eng-btn{font-size:12.5px;padding:6px 10px;min-height:36px;border-radius:11px}
.eng-btn.small{min-height:30px;padding:4px 8px;font-size:11.5px}
.eng-prompt{font-size:14.5px}
.eng-sub{font-size:11px}
.eng-options{gap:6px;margin-top:6px}
.eng-opt{min-height:76px;padding:6px 4px 6px;border-radius:13px}
.eng-opt .emoji{font-size:27px}
.eng-opt .word{font-size:14.5px}
.eng-opt .zh{font-size:10px}
.eng-feedback{font-size:12px;min-height:17px;margin-top:4px}
.eng-fallback{font-size:12px;padding:5px 8px}
.eng-route-en{font-size:14.5px}
.eng-route-zh{font-size:11.5px}
.eng-route{padding:7px 9px 8px}
.eng-e03 .eng-ask-opt{font-size:13px;padding:7px 9px;min-height:40px;gap:5px}
.eng-e03 .eng-badge{flex-basis:22px;width:22px;height:22px;font-size:11px}
.eng-step{font-size:11px;padding:2px 8px 2px 3px}
.eng-dir{min-height:52px;padding:5px 2px}
.eng-dir .zh{font-size:14px}
.eng-dir .en{font-size:9.5px}
.eng-arrival-en{font-size:14px}
.eng-arrival-zh{font-size:11.5px}
.eng-reply-opt{font-size:13px;padding:7px 9px;min-height:40px}
.eng-clue-emoji{font-size:29px}
.eng-clue-text{font-size:14px}
.eng-clue-text b{font-size:18px}
.eng-slot{width:26px;height:32px;font-size:16px;border-radius:8px}
.eng-letter{width:42px;height:46px;font-size:21px;border-radius:11px}
.eng-letters{gap:6px;margin-top:7px}
.eng-actions{margin-top:7px;gap:6px}
}
@media (max-height:700px){
.eng-game{padding-top:7px;padding-bottom:6px}
.eng-head{margin-bottom:4px}
.eng-opt{min-height:70px}
.eng-letter{height:44px}
}
`;

interface FxParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  max: number;
  gravity: number;
}

/* --------------------------- generic 3D builders -------------------------- */

function makeTreeModel(scale: number, tone: number): THREE.Group {
  const tones: [string, string][] = [
    ["#3f8f6a", "#58ab7e"],
    ["#2f7f63", "#4a9c7c"],
    ["#4c9a70", "#6fbc8c"],
  ];
  const [c1, c2] = tones[tone % tones.length]!;
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.8, 6), standard("#8a5a3c", 1, true));
  trunk.position.y = 0.4;
  trunk.castShadow = true;
  g.add(trunk);
  const lower = new THREE.Mesh(new THREE.ConeGeometry(0.86, 1.25, 7), standard(c1, 1, true));
  lower.position.y = 1.25;
  lower.castShadow = true;
  g.add(lower);
  const mid = new THREE.Mesh(new THREE.ConeGeometry(0.66, 1.05, 7), standard(c2, 1, true));
  mid.position.y = 1.95;
  mid.castShadow = true;
  g.add(mid);
  const top = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.82, 7), standard(c1, 1, true));
  top.position.y = 2.6;
  top.castShadow = true;
  g.add(top);
  g.scale.setScalar(scale);
  return g;
}

function makeFlowerPatch(color: string, count: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true });
  const stemMat = standard("#4d9460", 1);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 0.22 + (i % 3) * 0.13;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.24, 4), stemMat);
    stem.position.set(Math.cos(a) * r, 0.12, Math.sin(a) * r);
    g.add(stem);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), mat);
    head.position.set(stem.position.x, 0.27, stem.position.z);
    g.add(head);
  }
  return g;
}

function makeBush(scale: number, tone: number): THREE.Mesh {
  const cols = ["#4f9c72", "#62ad7d", "#3f8a68"];
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), standard(cols[tone % cols.length]!, 1, true));
  m.scale.set(1.25 * scale, 0.8 * scale, 1.05 * scale);
  m.position.y = 0.3 * scale;
  m.castShadow = true;
  return m;
}

/** A chunky picture card with a big emoji, the English word and a small Chinese gloss. */
function makePictureCard(emoji: string, word: string, zh: string, accent: string, width: number, height: number): THREE.Group {
  const W = 640;
  const H = Math.round((W * height) / width);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  const bg = c.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#fffdf8");
  bg.addColorStop(1, "#fff1dc");
  c.fillStyle = bg;
  drawRoundRect(c, 8, 8, W - 16, H - 16, 66);
  c.fill();
  c.save();
  drawRoundRect(c, 22, 22, W - 44, H - 44, 56);
  c.clip();
  c.globalAlpha = 0.16;
  c.fillStyle = accent;
  c.fillRect(0, 0, W, H * 0.17);
  c.restore();
  c.lineWidth = 16;
  c.strokeStyle = accent;
  drawRoundRect(c, 18, 18, W - 36, H - 36, 58);
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = accent;
  c.globalAlpha = 0.9;
  c.font = `700 46px ${UI_FONT}`;
  c.fillText("♪", 68, 84);
  c.fillText("♫", W - 104, 88);
  c.globalAlpha = 1;
  c.font = `400 ${Math.round(H * 0.36)}px ${EMOJI_FONT}`;
  c.fillText(emoji, W / 2, H * 0.42);
  c.fillStyle = INK;
  c.font = `800 ${Math.round(H * 0.135)}px ${UI_FONT}`;
  c.fillText(word, W / 2, H * 0.765);
  c.fillStyle = "#7f8f89";
  c.font = `700 ${Math.round(H * 0.06)}px ${UI_FONT}`;
  c.fillText(zh, W / 2, H * 0.888);
  const tex = canvasTexture(canvas);
  const group = new THREE.Group();
  const depth = 0.14;
  const sideMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.82, metalness: 0 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), sideMat);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 0.985, height * 0.985),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }),
  );
  front.position.z = depth / 2 + 0.006;
  front.renderOrder = 2;
  group.add(front);
  return group;
}

const LETTER_PALETTE = [
  { bg: "#FFEAD7", bg2: "#FFD9BB", edge: "#E8794A", side: "#D96C3F" },
  { bg: "#DFF4EF", bg2: "#C6EBE2", edge: "#2F9E8F", side: "#278A7D" },
  { bg: "#FFF1C7", bg2: "#FFE39A", edge: "#D99A26", side: "#C4881E" },
  { bg: "#E9E5FF", bg2: "#D6CFFB", edge: "#7B68C9", side: "#6A58B5" },
  { bg: "#DCEEFB", bg2: "#C3E1F7", edge: "#3F87BC", side: "#3276A8" },
  { bg: "#FFE3E9", bg2: "#FFCAD5", edge: "#D86686", side: "#C45677" },
  { bg: "#E7F5D9", bg2: "#CFEBB8", edge: "#5E9C46", side: "#4F8739" },
  { bg: "#FDEBD2", bg2: "#FAD6AB", edge: "#C98A3C", side: "#B4782E" },
];

/** A chunky 3D letter tile; the same visual language is used for pool tiles and sign tiles. */
function makeLetterTile(letter: string, colorIdx: number, width = 0.84, height = 0.96, depth = 0.16): THREE.Group {
  const pal = LETTER_PALETTE[((colorIdx % LETTER_PALETTE.length) + LETTER_PALETTE.length) % LETTER_PALETTE.length]!;
  const W = 300;
  const H = Math.round((W * height) / width);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, pal.bg);
  bg.addColorStop(1, pal.bg2);
  c.fillStyle = bg;
  drawRoundRect(c, 4, 4, W - 8, H - 8, 38);
  c.fill();
  c.lineWidth = 12;
  c.strokeStyle = pal.edge;
  drawRoundRect(c, 12, 12, W - 24, H - 24, 32);
  c.stroke();
  c.save();
  drawRoundRect(c, 18, 18, W - 36, H - 36, 28);
  c.clip();
  c.globalAlpha = 0.22;
  c.fillStyle = "#ffffff";
  c.beginPath();
  c.ellipse(W * 0.32, H * 0.2, W * 0.42, H * 0.24, -0.4, 0, Math.PI * 2);
  c.fill();
  c.restore();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "rgba(23,59,55,.16)";
  c.font = `900 ${Math.round(Math.min(W * 0.67, H * 0.6))}px ${UI_FONT}`;
  c.fillText(letter, W / 2 + 4, H / 2 + 9);
  c.fillStyle = "#173b37";
  c.fillText(letter, W / 2, H / 2 + 5);
  const tex = canvasTexture(canvas);
  const group = new THREE.Group();
  const sideMat = new THREE.MeshStandardMaterial({ color: pal.side, roughness: 0.78, metalness: 0.02 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), sideMat);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 0.985, height * 0.985),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }),
  );
  front.position.z = depth / 2 + 0.006;
  front.renderOrder = 3;
  group.add(front);
  group.userData.letter = letter;
  return group;
}

/** Low-poly friendly character. Model faces +Z; origin at the feet. */
interface PersonRig {
  group: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  head: THREE.Group;
}

interface PersonOptions {
  body: string;
  skin: string;
  accent: string;
  hat?: "cap" | "straw" | "cat" | "none";
  legs?: string;
  bag?: boolean;
  apron?: boolean;
}

function makePerson(opts: PersonOptions): PersonRig {
  const group = new THREE.Group();
  const legMat = standard(opts.legs ?? "#3e4e5c", 0.95, true);
  const bodyMat = standard(opts.body, 0.9, true);
  const skinMat = standard(opts.skin, 0.85, true);
  const accentMat = standard(opts.accent, 0.9, true);
  const darkMat = standard("#22313a", 0.7, true);
  const legs: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.14, 0.58, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.58, 0.23), legMat);
    leg.position.y = -0.29;
    leg.castShadow = true;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.12, 0.3), darkMat);
    shoe.position.set(0, -0.56, 0.04);
    shoe.castShadow = true;
    pivot.add(shoe);
    group.add(pivot);
    legs.push(pivot);
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.64, 0.38), bodyMat);
  torso.position.y = 0.9;
  torso.castShadow = true;
  group.add(torso);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.06), accentMat);
  belly.position.set(0, 0.86, 0.2);
  group.add(belly);
  if (opts.apron) {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.04), accentMat);
    apron.position.set(0, 0.8, 0.22);
    group.add(apron);
  }
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.38, 1.12, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.46, 0.18), bodyMat);
    arm.position.y = -0.22;
    arm.castShadow = true;
    pivot.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), skinMat);
    hand.position.y = -0.48;
    hand.castShadow = true;
    pivot.add(hand);
    pivot.rotation.z = side * 0.12;
    group.add(pivot);
    arms.push(pivot);
  }
  const head = new THREE.Group();
  head.position.y = 1.48;
  group.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 9), skinMat);
  skull.scale.set(1, 0.97, 0.95);
  skull.castShadow = true;
  head.add(skull);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 5), darkMat);
    eye.position.set(side * 0.1, 0.03, 0.255);
    head.add(eye);
    const cheek = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 7, 5),
      new THREE.MeshBasicMaterial({ color: "#ef9f8f", transparent: true, opacity: 0.7 }),
    );
    cheek.scale.set(1.2, 0.7, 0.4);
    cheek.position.set(side * 0.17, -0.07, 0.23);
    head.add(cheek);
  }
  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.065, 0.013, 5, 14, Math.PI),
    new THREE.MeshBasicMaterial({ color: "#7d3f33" }),
  );
  smile.position.set(0, -0.065, 0.265);
  smile.rotation.z = Math.PI;
  head.add(smile);
  if (opts.bag) {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.34), standard("#8a5a36", 0.9, true));
    bag.position.set(0.4, 0.86, 0.02);
    bag.castShadow = true;
    group.add(bag);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.66, 0.05), standard("#6f4529", 0.9));
    strap.position.set(0.12, 1.05, 0.205);
    strap.rotation.z = 0.72;
    group.add(strap);
    const letter = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.03), new THREE.MeshBasicMaterial({ color: "#fff8e7" }));
    letter.position.set(0.4, 1.02, 0.2);
    group.add(letter);
  }
  if (opts.hat === "cap") {
    const capMat = standard("#223f63", 0.8, true);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.29, 0.17, 12), capMat);
    crown.position.y = 0.26;
    crown.castShadow = true;
    head.add(crown);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.24), capMat);
    brim.position.set(0, 0.2, 0.29);
    brim.castShadow = true;
    head.add(brim);
  } else if (opts.hat === "straw") {
    const straw = standard("#ecd48e", 0.95, true);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.045, 14), straw);
    brim.position.y = 0.22;
    brim.castShadow = true;
    head.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 0.2, 12), straw);
    crown.position.y = 0.34;
    crown.castShadow = true;
    head.add(crown);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.25, 0.05, 12), standard(opts.accent, 0.9));
    band.position.y = 0.26;
    head.add(band);
  } else if (opts.hat === "cat") {
    const earMat = standard(opts.body, 0.9, true);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 4), earMat);
      ear.position.set(side * 0.18, 0.3, 0);
      ear.rotation.z = -side * 0.22;
      ear.castShadow = true;
      head.add(ear);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), new THREE.MeshBasicMaterial({ color: "#f6b5a0" }));
      inner.position.set(side * 0.18, 0.3, 0.035);
      inner.rotation.z = -side * 0.22;
      head.add(inner);
    }
  }
  return { group, legL: legs[0]!, legR: legs[1]!, armL: arms[0]!, armR: arms[1]!, head };
}

function swingLegs(rig: PersonRig, phase: number, moving: boolean, motion: number): void {
  const s = moving ? Math.sin(phase * 10) * 0.55 * motion : 0;
  rig.legL.rotation.x = s;
  rig.legR.rotation.x = -s;
  rig.armL.rotation.x = -s * 0.55;
  rig.armR.rotation.x = s * 0.55;
}

function makeStripeTexture(c1: string, c2: string, stripes = 8): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const c = cv.getContext("2d")!;
  c.fillStyle = c1;
  c.fillRect(0, 0, 256, 64);
  const w = 256 / stripes;
  c.fillStyle = c2;
  for (let i = 0; i < stripes; i += 2) c.fillRect(Math.floor(i * w), 0, Math.ceil(w) + 1, 64);
  const tex = canvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Simple gable roof prism (width along X, depth along Z, ridge along X). */
function makeGableRoof(w: number, d: number, h: number, color: string): THREE.Mesh {
  const geom = new THREE.BufferGeometry();
  const hw = w / 2;
  const hd = d / 2;
  const verts = new Float32Array([-hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, -hw, h, 0, hw, h, 0]);
  geom.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geom.setIndex([0, 1, 5, 0, 5, 4, 3, 2, 5, 3, 5, 4, 0, 4, 3, 1, 2, 5]);
  geom.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* ------------------------------ base class ------------------------------- */

abstract class EnglishBase extends BaseGame {
  protected interactives: THREE.Object3D[] = [];
  protected locked = false;
  protected motion = 1;
  protected particles: FxParticle[] = [];
  private timers = new Set<number>();
  private resizeObs: ResizeObserver | null = null;
  private layoutTimer = 0;

  constructor(ctx: GameContext) {
    super(ctx);
    this.motion = ctx.profile.settings.reduceMotion ? 0.18 : 1;
  }

  /** Schedule a timeout that is automatically cleared when the game is disposed. */
  protected after(ms: number, fn: () => void): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  protected cancelTimer(id: number): void {
    if (!id) return;
    window.clearTimeout(id);
    this.timers.delete(id);
  }

  protected onDispose(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    if (this.layoutTimer) {
      window.clearTimeout(this.layoutTimer);
      this.layoutTimer = 0;
    }
    if (this.resizeObs) {
      this.resizeObs.disconnect();
      this.resizeObs = null;
    }
    try {
      disposeThree(this.scene);
    } catch {
      /* scene may be partially built */
    }
  }

  protected installPicker(): void {
    const off = installTapPicker(
      this.ctx.stage.canvas,
      () => this.camera,
      () => this.interactives,
      () => {},
      { enabled: () => !this.locked, hoverCursor: true },
    );
    this.cleanups.push(off);
  }

  /**
   * The host lays out a full-screen canvas with a top HUD and a bottom centered
   * panel. Measure our own panel card and shift the projection so gameplay
   * objects sit in the visible upper area instead of behind the panel.
   */
  protected updateViewport(): void {
    const w = this.ctx.stage.width;
    const h = this.ctx.stage.height;
    const cam = this.camera;
    cam.clearViewOffset();
    let shift = 0;
    const card = this.ctx.root.querySelector<HTMLElement>(".eng-game") ?? this.ctx.root;
    const rect = card.getBoundingClientRect();
    if (rect.height > 8 && rect.top > h * 0.2 && rect.top < h - 10) {
      // Keep 3D clues clear of the top HUD as well as the answer panel.
      const topBar = this.ctx.root.closest("#game-ui")?.querySelector<HTMLElement>(".game-top");
      const topBarBottom = topBar ? topBar.getBoundingClientRect().bottom : 0;
      const safeTop = Math.min(Math.max(44, topBarBottom + 8), h * 0.24);
      const safeBottom = rect.top - 6;
      if (safeBottom > safeTop + 100) {
        const safeCenter = (safeTop + safeBottom) / 2;
        shift = clamp(h / 2 - safeCenter, -h * 0.22, h * 0.38);
      }
    }
    if (Math.abs(shift) > 1.5) cam.setViewOffset(w, h, 0, shift, w, h);
    cam.updateProjectionMatrix();
  }

  /** Call after mounting the panel: apply the viewport now and whenever the panel resizes. */
  protected watchLayout(): void {
    this.updateViewport();
    this.after(50, () => this.updateViewport());
    this.after(280, () => this.updateViewport());
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObs = new ResizeObserver(() => {
        if (this.layoutTimer) return;
        this.layoutTimer = window.setTimeout(() => {
          this.layoutTimer = 0;
          if (!this.disposed) this.updateViewport();
        }, 40);
      });
      const card = this.ctx.root.querySelector<HTMLElement>(".eng-game") ?? this.ctx.root;
      this.resizeObs.observe(card);
    }
  }

  protected refreshViewportSoon(): void {
    this.after(20, () => {
      if (!this.disposed) this.updateViewport();
    });
  }

  protected burst(origin: THREE.Vector3, options: BurstOptions = {}): void {
    const count = options.count ?? 16;
    const colors = options.colors ?? ["#f6c96b", "#ef8a6a", "#5bb7c9", "#8fd18d", "#fff3c2"];
    const speed = options.speed ?? 2.6;
    const up = options.up ?? 2.2;
    const gravity = options.gravity ?? 5.2;
    const size = options.size ?? 1;
    const lifeMax = options.life ?? 1.1;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length]!,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.09 * size, 0.13 * size), mat);
      mesh.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5));
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      const angle = Math.random() * Math.PI * 2;
      const horiz = speed * (0.35 + Math.random() * 0.65);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * horiz, up * (0.55 + Math.random() * 0.6), Math.sin(angle) * horiz),
        spin: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        life: lifeMax * (0.75 + Math.random() * 0.5),
        max: lifeMax,
        gravity,
      });
    }
  }

  protected updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = clamp(p.life / p.max, 0, 1);
    }
  }

  protected clearParticles(): void {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles.length = 0;
  }
}

/* ========================================================================== *
 * E-01 字母回声谷
 * ========================================================================== */

type ListenKind = "sound" | "word" | "command";

interface ListenOption {
  word: string;
  zh: string;
  emoji: string;
}

interface ListenRound {
  kind: ListenKind;
  audio: string;
  prompt: string;
  fallback: string;
  options: ListenOption[];
  answer: number;
  anchor?: string;
  sentence?: string;
  sentenceZh?: string;
}

const E01_KIND_LABEL: Record<ListenKind, string> = {
  sound: "首音辨听",
  word: "词汇听辨",
  command: "指令听辨",
};

const E01_ERROR_TAG: Record<ListenKind, string> = {
  sound: "首音混淆",
  word: "词汇听辨错误",
  command: "指令理解错误",
};

const E01_ROUNDS: ListenRound[][] = [
  // 基础：首音辨听（/b/ /k/ /d/；只做听辨，不做字母—音素对应或拼写）
  [
    {
      kind: "sound",
      anchor: "ball",
      audio: "Listen. Ball. Which word begins with the same sound as ball?",
      prompt: '听一听：哪个单词和 <b>ball</b> 开头的声音一样？ <span class="eng-sound">/b/</span>',
      fallback: "首音是 <b>/b/</b>，和 ball 开头的声音一样。找一找哪个单词也以这个声音开头。",
      options: [
        { word: "book", zh: "书", emoji: "📖" },
        { word: "cat", zh: "猫", emoji: "🐱" },
        { word: "dog", zh: "狗", emoji: "🐶" },
      ],
      answer: 0,
    },
    {
      kind: "sound",
      anchor: "kite",
      audio: "Listen. Kite. Which word begins with the same sound as kite?",
      prompt: '听一听：哪个单词和 <b>kite</b> 开头的声音一样？ <span class="eng-sound">/k/</span>',
      fallback: "首音是 <b>/k/</b>，和 kite 开头的声音一样。找一找哪个单词也以这个声音开头。",
      options: [
        { word: "sun", zh: "太阳", emoji: "☀️" },
        { word: "fish", zh: "鱼", emoji: "🐟" },
        { word: "cat", zh: "猫", emoji: "🐱" },
      ],
      answer: 2,
    },
    {
      kind: "sound",
      anchor: "duck",
      audio: "Listen. Duck. Which word begins with the same sound as duck?",
      prompt: '听一听：哪个单词和 <b>duck</b> 开头的声音一样？ <span class="eng-sound">/d/</span>',
      fallback: "首音是 <b>/d/</b>，和 duck 开头的声音一样。找一找哪个单词也以这个声音开头。",
      options: [
        { word: "cake", zh: "蛋糕", emoji: "🍰" },
        { word: "dog", zh: "狗", emoji: "🐶" },
        { word: "apple", zh: "苹果", emoji: "🍎" },
      ],
      answer: 1,
    },
  ],
  // 进阶：基础词汇听辨
  [
    {
      kind: "word",
      audio: "Listen. Fish. Choose the right picture.",
      prompt: "听一听：选出你听到的单词",
      fallback: "你听到的单词是 <b>fish</b>（鱼）。",
      options: [
        { word: "cake", zh: "蛋糕", emoji: "🍰" },
        { word: "fish", zh: "鱼", emoji: "🐟" },
        { word: "bus", zh: "公交车", emoji: "🚌" },
      ],
      answer: 1,
    },
    {
      kind: "word",
      audio: "Listen. Apple. Choose the right picture.",
      prompt: "听一听：选出你听到的单词",
      fallback: "你听到的单词是 <b>apple</b>（苹果）。",
      options: [
        { word: "apple", zh: "苹果", emoji: "🍎" },
        { word: "dog", zh: "狗", emoji: "🐶" },
        { word: "book", zh: "书", emoji: "📖" },
      ],
      answer: 0,
    },
    {
      kind: "word",
      audio: "Listen. Milk. Choose the right picture.",
      prompt: "听一听：选出你听到的单词",
      fallback: "你听到的单词是 <b>milk</b>（牛奶）。",
      options: [
        { word: "pen", zh: "钢笔", emoji: "🖊️" },
        { word: "cat", zh: "猫", emoji: "🐱" },
        { word: "milk", zh: "牛奶", emoji: "🥛" },
      ],
      answer: 2,
    },
  ],
  // 挑战：听懂简单指令 / 句子
  [
    {
      kind: "command",
      audio: "Show me the apple.",
      sentence: "Show me the apple.",
      sentenceZh: "给我看看苹果。",
      prompt: "听指令：选出对应的图片",
      fallback: "指令是 <b>Show me the apple.</b>（给我看看苹果。）",
      options: [
        { word: "apple", zh: "苹果", emoji: "🍎" },
        { word: "book", zh: "书", emoji: "📖" },
        { word: "cat", zh: "猫", emoji: "🐱" },
      ],
      answer: 0,
    },
    {
      kind: "command",
      audio: "Drink some milk.",
      sentence: "Drink some milk.",
      sentenceZh: "喝点牛奶。",
      prompt: "听指令：选出对应的图片",
      fallback: "指令是 <b>Drink some milk.</b>（喝点牛奶。）",
      options: [
        { word: "cake", zh: "蛋糕", emoji: "🍰" },
        { word: "pen", zh: "钢笔", emoji: "🖊️" },
        { word: "milk", zh: "牛奶", emoji: "🥛" },
      ],
      answer: 2,
    },
    {
      kind: "command",
      audio: "Pet the dog.",
      sentence: "Pet the dog.",
      sentenceZh: "摸摸小狗。",
      prompt: "听指令：选出对应的图片",
      fallback: "指令是 <b>Pet the dog.</b>（摸摸小狗。）",
      options: [
        { word: "fish", zh: "鱼", emoji: "🐟" },
        { word: "dog", zh: "狗", emoji: "🐶" },
        { word: "sun", zh: "太阳", emoji: "☀️" },
      ],
      answer: 1,
    },
  ],
];

const E01_MISSIONS: MissionDef[] = [
  {
    id: "e01-m1",
    templateId: "e01",
    title: "首音回声石",
    difficulty: 1,
    summary: "听清开头的声音，找到和提示词开头一样的回声石。",
    estimatedMinutes: 2,
    objectiveId: TEMPLATES_BY_ID["e01"]!.objectiveId,
    rounds: 3,
  },
  {
    id: "e01-m2",
    templateId: "e01",
    title: "单词回声石",
    difficulty: 2,
    summary: "听懂基础单词，找到对应的图片和单词。",
    estimatedMinutes: 2,
    objectiveId: TEMPLATES_BY_ID["e01"]!.objectiveId,
    rounds: 3,
  },
  {
    id: "e01-m3",
    templateId: "e01",
    title: "指令回声石",
    difficulty: 3,
    summary: "听懂简单指令和句子，选出对应的图片。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["e01"]!.objectiveId,
    rounds: 3,
  },
];

interface StoneRef {
  group: THREE.Group;
  card: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  accent: string;
  shake: number;
  pop: number;
  hintGlow: boolean;
  phase: number;
  basePos: [number, number];
}

class LetterEchoGame extends EnglishBase {
  private rounds: ListenRound[] = [];
  private roundIndex = 0;
  private round: ListenRound | null = null;
  private roundErrors = 0;
  private roundHintUsed = false;
  private roundStage: "play" | "done" = "play";
  private recorded = false;
  private autoText = false;
  private fallbackVisible = false;
  private narrow = false;
  private stones: StoneRef[] = [];
  private optButtons: HTMLButtonElement[] = [];
  private stoneRoot: THREE.Group | null = null;
  private crystal!: THREE.Group;
  private waveRings: THREE.Mesh[] = [];
  private wave = 0;
  private waveClock = 0;
  private notes: { sp: THREE.Sprite; bx: number; by: number; bz: number; ph: number }[] = [];
  private flies: { mesh: THREE.Mesh; bx: number; by: number; bz: number; ph: number }[] = [];
  private ui!: {
    round: HTMLElement;
    kind: HTMLElement;
    prompt: HTMLElement;
    sub: HTMLElement;
    fallback: HTMLElement;
    options: HTMLElement;
    feedback: HTMLElement;
    replay: HTMLButtonElement;
    toggle: HTMLButtonElement;
  };

  constructor(ctx: GameContext) {
    super(ctx);
    const { scene, camera } = createGameScene(ctx.stage, {
      cameraPos: [0, 4.9, 10.6],
      lookAt: [0, 2.0, 0],
      fov: 42,
      skyTop: "#7ac8d2",
      skyBottom: "#fbf0d8",
    });
    this.scene = scene;
    this.camera = camera;
    this.rounds = E01_ROUNDS[missionIndex(ctx.mission.id)] ?? E01_ROUNDS[0]!;
  }

  start(): void {
    this.buildValley();
    this.mountPanel();
    this.installPicker();
    this.interactives = [];
    this.layoutScene();
    this.watchLayout();
    this.startRound();
  }

  onResize(): void {
    this.layoutScene();
  }

  /* ------------------------------ panel ------------------------------ */

  private mountPanel(): void {
    this.ctx.root.innerHTML =
      `<style>${PANEL_CSS}</style>` +
      `<div class="eng-game eng-e01">
        <div class="eng-head">
          <span class="eng-chip" data-el="round"></span>
          <span class="eng-chip gold" data-el="kind"></span>
          <span class="eng-spacer"></span>
          <button type="button" class="eng-btn speaker small" data-el="replay">🔊 再听一遍</button>
        </div>
        <div class="eng-prompt" data-el="prompt"></div>
        <div class="eng-row" style="margin-top:1px;gap:6px">
          <button type="button" class="eng-btn ghost small" data-el="toggle" aria-expanded="false">👀 看文字提示</button>
          <span class="eng-sub" data-el="sub"></span>
        </div>
        <div class="eng-fallback eng-hidden" data-el="fallback" role="note"></div>
        <div class="eng-options" data-el="options" role="group" aria-label="选择答案"></div>
        <div class="eng-feedback" data-el="feedback" role="status" aria-live="polite"></div>
      </div>`;
    const q = <T extends HTMLElement>(name: string): T => this.ctx.root.querySelector<T>(`[data-el="${name}"]`)!;
    this.ui = {
      round: q("round"),
      kind: q("kind"),
      prompt: q("prompt"),
      sub: q("sub"),
      fallback: q("fallback"),
      options: q("options"),
      feedback: q("feedback"),
      replay: q("replay"),
      toggle: q("toggle"),
    };
    this.ui.replay.addEventListener("click", () => {
      if (this.locked || this.roundStage !== "play") return;
      this.ctx.sfx("tap");
      this.playPrompt(false);
    });
    this.ui.toggle.addEventListener("click", () => {
      this.fallbackVisible = !this.fallbackVisible;
      this.ctx.sfx("tap");
      this.renderFallback();
    });
  }

  private say(text: string, tone: "good" | "bad" | "info" = "info"): void {
    this.ui.feedback.textContent = text;
    this.ui.feedback.className = `eng-feedback ${tone}`;
  }

  private renderFallback(): void {
    const round = this.round;
    if (!round) return;
    this.ui.fallback.innerHTML = `文字提示：${round.fallback}`;
    this.ui.fallback.classList.toggle("eng-hidden", !this.fallbackVisible);
    this.ui.toggle.setAttribute("aria-expanded", String(this.fallbackVisible));
    this.ui.toggle.textContent = this.fallbackVisible ? "🙈 收起文字提示" : "👀 看文字提示";
  }

  /* ------------------------------ rounds ------------------------------ */

  private startRound(): void {
    if (this.roundIndex >= this.rounds.length) return;
    this.round = this.rounds[this.roundIndex]!;
    this.roundErrors = 0;
    this.roundHintUsed = false;
    this.roundStage = "play";
    this.recorded = false;
    this.locked = false;
    this.fallbackVisible = this.autoText;
    this.wave = 0;
    const round = this.round;
    this.ui.round.textContent = `第 ${this.roundIndex + 1} / ${this.rounds.length} 轮`;
    this.ui.kind.textContent = E01_KIND_LABEL[round.kind];
    this.ui.prompt.innerHTML = round.prompt;
    this.ui.sub.textContent = "听一听，点一块回声石；也可以点下面的图片按钮。";
    this.ui.options.innerHTML = round.options
      .map(
        (o, i) =>
          `<button type="button" class="eng-btn eng-opt" data-opt="${i}" aria-label="选项 ${i + 1}：${esc(o.word)}，${esc(o.zh)}">` +
          `<span class="emoji" aria-hidden="true">${o.emoji}</span><span class="word">${esc(o.word)}</span><span class="zh">${esc(o.zh)}</span></button>`,
      )
      .join("");
    this.optButtons = Array.from(this.ui.options.querySelectorAll<HTMLButtonElement>("[data-opt]"));
    this.optButtons.forEach((btn) => {
      btn.addEventListener("click", () => this.choose(Number(btn.dataset.opt)));
    });
    this.say("先听一听，再点一块回声石。", "info");
    this.buildStones(round);
    this.renderFallback();
    this.playPrompt(true);
  }

  private nextRound(): void {
    if (this.disposed) return;
    this.autoText = this.roundErrors > 0 || this.roundHintUsed;
    if (this.roundIndex + 1 >= this.rounds.length) {
      this.ctx.finish();
      return;
    }
    this.roundIndex += 1;
    this.startRound();
  }

  private playPrompt(fromStart: boolean): void {
    const round = this.round;
    if (!round) return;
    this.triggerWave();
    const ok = this.ctx.speak(round.audio, "en-US");
    if (!ok) {
      this.fallbackVisible = true;
      this.renderFallback();
      if (fromStart) this.say("语音暂时不可用，文字提示已经打开，看着文字也能完成。", "info");
    }
  }

  private triggerWave(): void {
    this.wave = 2.5;
    this.waveClock = 0;
  }

  private choose(i: number): void {
    if (this.locked || this.roundStage !== "play" || !this.round) return;
    if (i === this.round.answer) this.onCorrect(i);
    else this.onWrong(i);
  }

  private setOptionClass(i: number, cls: string): void {
    this.optButtons[i]?.classList.add(cls);
  }

  private clearHintMarks(): void {
    this.optButtons.forEach((b) => b.classList.remove("is-hint"));
    this.stones.forEach((s) => {
      s.hintGlow = false;
    });
  }

  private onWrong(i: number): void {
    const round = this.round;
    if (!round) return;
    this.roundErrors += 1;
    this.locked = true;
    this.ctx.sfx("retry");
    const s = this.stones[i];
    if (s) s.shake = 0.45;
    this.setOptionClass(i, "is-wrong");
    const btn = this.optButtons[i];
    if (btn) this.after(480, () => btn.classList.remove("is-wrong"));
    if (round.kind === "sound") {
      this.say("再听一听：注意开头的声音，也可以看看文字提示。", "bad");
      this.ctx.feedback("再听一听开头的声音。", "info");
    } else if (round.kind === "word") {
      this.say("再听一听这个单词，看看它对应哪张图片。", "bad");
      this.ctx.feedback("再听一遍，留意开头和结尾的声音。", "info");
    } else {
      this.say("再听一听整句指令，抓住里面的关键词。", "bad");
      this.ctx.feedback("再听一遍指令，抓住关键词。", "info");
    }
    this.fallbackVisible = true;
    this.renderFallback();
    this.after(420, () => {
      if (this.disposed || this.roundStage !== "play") return;
      this.locked = false;
      this.playPrompt(false);
    });
  }

  private onCorrect(i: number): void {
    const round = this.round;
    if (!round || this.recorded) return;
    const opt = round.options[i]!;
    this.locked = true;
    this.roundStage = "done";
    this.recorded = true;
    this.clearHintMarks();
    this.stones.forEach((s, idx) => {
      if (idx === i) s.pop = 1;
    });
    this.setOptionClass(i, "is-right");
    this.ctx.sfx("success");
    if (round.kind === "sound") {
      this.say(`对啦！${opt.word} 和 ${round.anchor ?? "提示词"} 开头的声音一样。`, "good");
      this.ctx.speak(`Yes! ${opt.word}.`, "en-US");
    } else if (round.kind === "word") {
      this.say(`Yes! ${opt.word}（${opt.zh}）。`, "good");
      this.ctx.speak(`Yes! ${opt.word}.`, "en-US");
    } else {
      this.say(`Yes! ${round.sentence ?? opt.word} 就是“${round.sentenceZh ?? opt.zh}”。`, "good");
      this.ctx.speak(`Yes! ${round.sentence ?? opt.word}`, "en-US");
    }
    this.ctx.feedback("回声石亮起来啦！", "good");
    const stone = this.stones[i];
    if (stone) {
      const origin = new THREE.Vector3();
      stone.group.getWorldPosition(origin);
      origin.y += 2.6;
      this.burst(origin, { count: 16, speed: 2.8, up: 2.6 });
    }
    const errors = this.roundErrors;
    const tags = errors > 0 ? [E01_ERROR_TAG[round.kind]] : undefined;
    this.ctx.recordEvidence(errors === 0 ? "independent" : "corrected", { errors, tags });
    this.after(1120, () => this.nextRound());
  }

  requestHint(level: HintLevel): string {
    const round = this.round;
    if (!round) return "先听一听，再选一块回声石。";
    this.roundHintUsed = true;
    const ans = round.options[round.answer]!;
    if (level === 1) {
      this.playPrompt(false);
    }
    if (round.kind === "sound") {
      const anchor = round.anchor ?? "提示词";
      const sound = round.fallback.match(/\/[^/]+\//)?.[0] ?? "这个首音";
      if (level === 1) return `再听一遍，注意 ${anchor} 开头的第一个声音，它是 ${sound}。`;
      if (level === 2) return `${anchor} 和 ${ans.word} 都以 ${sound} 开头。三个单词里，哪一个也以这个声音开头？`;
      this.revealHint();
      return `${anchor} 和 ${ans.word} 都是 ${sound} 开头。点 ${ans.word}（${ans.zh}）这块回声石。`;
    }
    if (round.kind === "word") {
      if (level === 1) return "再听一遍，留意单词的开头和结尾声音，再看看三张图片。";
      if (level === 2) return `你听到的单词是 ${ans.word}，意思是“${ans.zh}”。找出它的图片。`;
      this.revealHint();
      return `点 ${ans.word}（${ans.zh}）这块回声石。`;
    }
    if (level === 1) return "再听一遍指令，注意句子最后面的名词。";
    if (level === 2) return `指令是 “${round.sentence}”，意思是“${round.sentenceZh}”。`;
    this.revealHint();
    return `点 ${ans.word}（${ans.zh}）这块回声石。`;
  }

  private revealHint(): void {
    const round = this.round;
    if (!round) return;
    this.fallbackVisible = true;
    this.renderFallback();
    this.clearHintMarks();
    this.optButtons[round.answer]?.classList.add("is-hint");
    const stone = this.stones[round.answer];
    if (stone) stone.hintGlow = true;
  }

  /* ------------------------------ 3D scene ------------------------------ */

  private buildValley(): void {
    const s = this.scene;
    // meadow
    const ground = new THREE.Mesh(new THREE.CircleGeometry(38, 44), standard("#8fce82", 1));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -4);
    ground.receiveShadow = true;
    s.add(ground);
    const meadow = new THREE.Mesh(new THREE.CircleGeometry(9.2, 40), standard("#a6da8e", 1));
    meadow.rotation.x = -Math.PI / 2;
    meadow.position.set(0, 0.012, 0.5);
    meadow.receiveShadow = true;
    s.add(meadow);
    const pad = new THREE.Mesh(new THREE.CircleGeometry(4.7, 40), standard("#f1e3c0", 1));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(0, 0.022, 2.5);
    pad.scale.set(1.38, 0.78, 1);
    pad.receiveShadow = true;
    s.add(pad);
    // soft stepping stones leading in
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.44 - i * 0.05, 0.48 - i * 0.05, 0.06, 12), standard(i % 2 ? "#e6d3a9" : "#efdfba", 1));
      st.position.set(i % 2 ? 0.5 : -0.32, 0.05, 3.3 + i * 0.72);
      st.receiveShadow = true;
      s.add(st);
    }
    // layered hills
    const hillCols = ["#6fbc99", "#5aab8c", "#7fc5a2", "#65b594"];
    const hills: [number, number, number, number][] = [
      [0, -16.5, 9, 5.2],
      [-10, -14.5, 7.4, 4.0],
      [10.5, -14.8, 7.8, 4.4],
      [-17, -9, 6.4, 3.4],
      [17.5, -10, 6.8, 3.6],
      [-12, -20, 8, 5.4],
      [12, -21, 8.5, 5.6],
    ];
    hills.forEach(([x, z, r, h], i) => {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), standard(hillCols[i % hillCols.length]!, 1, true));
      hill.position.set(x, -r + h, z);
      hill.scale.set(1, 1, 0.82);
      s.add(hill);
    });
    // pond on the left
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1.55, 28), new THREE.MeshStandardMaterial({ color: "#6fc6d8", roughness: 0.35, metalness: 0.05 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(-6.8, 0.03, 1.9);
    pond.scale.set(1.25, 0.82, 1);
    s.add(pond);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 0), standard(i % 2 ? "#b8b6aa" : "#a8a89c", 1, true));
      rock.position.set(-6.8 + Math.cos(a) * 1.95, 0.14, 1.9 + Math.sin(a) * 1.3);
      rock.scale.set(1.1, 0.7, 1);
      rock.castShadow = true;
      s.add(rock);
    }
    // trees, bushes and flowers frame the valley
    const treeSpots: [number, number, number, number][] = [
      [-6.5, -2.7, 1.08, 0],
      [6.6, -2.4, 1.12, 1],
      [-7.7, 0.1, 0.9, 2],
      [8.0, 0.2, 0.95, 0],
      [-5.3, -5.1, 1.05, 1],
      [5.5, -5.0, 1.1, 2],
      [-8.6, -5.2, 1.2, 0],
      [8.8, -5.5, 1.18, 1],
      [-4.3, 4.2, 0.74, 2],
      [4.5, 4.1, 0.8, 0],
      [-9.2, 3.6, 1.0, 1],
      [9.6, 3.4, 1.0, 2],
    ];
    for (const [x, z, sc, tone] of treeSpots) {
      const t = makeTreeModel(sc, tone);
      t.position.set(x, 0, z);
      s.add(t);
    }
    const bushSpots: [number, number, number, number][] = [
      [-4.9, 1.4, 1.1, 0],
      [4.9, 1.8, 1.0, 1],
      [4.4, -1.2, 0.9, 2],
      [-7.4, -1.0, 1.2, 0],
      [7.6, -1.5, 1.1, 1],
      [0.6, -5.8, 1.2, 2],
      [-2.6, -6.0, 1.0, 0],
    ];
    for (const [x, z, sc, tone] of bushSpots) {
      const b = makeBush(sc, tone);
      b.position.set(x, 0, z);
      s.add(b);
    }
    const flowerSpots: [number, number, string][] = [
      [-4.6, 3.0, "#ffd166"],
      [4.7, 2.9, "#ff9b8a"],
      [-4.0, 0.9, "#ffffff"],
      [4.3, 0.9, "#ffd166"],
      [-2.8, 4.6, "#ffb4c2"],
      [2.9, 4.5, "#ffffff"],
      [-5.4, 4.6, "#ffd166"],
      [5.6, 4.7, "#c7b8ff"],
      [-3.9, -3.7, "#ffd166"],
      [4.0, -3.6, "#ffb4c2"],
    ];
    for (const [x, z, color] of flowerSpots) {
      const f = makeFlowerPatch(color, 5);
      f.position.set(x, 0, z);
      f.scale.setScalar(0.85);
      s.add(f);
    }
    // echo ruins: standing stones with glowing runes at the back
    const ruinSpots: [number, number, number, number][] = [
      [-7.6, -7.4, 0.16, 2.4],
      [-3.2, -8.2, -0.1, 2.9],
      [3.2, -8.2, 0.12, 2.9],
      [7.6, -7.4, -0.16, 2.4],
    ];
    for (const [x, z, tilt, h] of ruinSpots) {
      const stone = new THREE.Mesh(new THREE.BoxGeometry(1.0, h, 0.6), standard("#98a6ad", 1, true));
      stone.position.set(x, h / 2 - 0.1, z);
      stone.rotation.z = tilt;
      stone.castShadow = true;
      s.add(stone);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 0.72), standard("#7fc4a0", 1, true));
      cap.position.set(x - tilt * h * 0.4, h - 0.15, z);
      cap.castShadow = true;
      s.add(cap);
      const rune = makeLabel("✦", { color: "#a9fff0", fontPx: 90, height: 0.52, depthTest: false, opacity: 0.92 });
      rune.position.set(x, h * 0.72, z + 0.36);
      s.add(rune);
    }
    addClouds(s, 6, 9.2, 24, 11);
    // drifting musical notes
    const noteSpots: [number, number, number, string][] = [
      [-4.6, 4.3, 1.6, "♪"],
      [4.4, 4.6, 0.9, "♫"],
      [-2.8, 5.3, -2.4, "♪"],
      [3.2, 5.4, -2.2, "♫"],
      [-6.2, 3.5, 2.6, "♫"],
      [6.4, 3.8, 2.4, "♪"],
      [0.9, 5.9, -3.0, "♪"],
    ];
    noteSpots.forEach(([x, y, z, glyph], i) => {
      const sp = makeLabel(glyph, { color: "#fff6d8", fontPx: 96, height: 0.56, depthTest: false, opacity: 0.86 });
      sp.position.set(x, y, z);
      s.add(sp);
      this.notes.push({ sp, bx: x, by: y, bz: z, ph: i * 1.3 });
    });
    // fireflies
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? "#fff1a6" : "#d8ffe9", transparent: true, opacity: 0.85, toneMapped: false });
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), mat);
      const bx = -6.5 + Math.random() * 13;
      const by = 0.9 + Math.random() * 2.6;
      const bz = -3.5 + Math.random() * 7.5;
      m.position.set(bx, by, bz);
      s.add(m);
      this.flies.push({ mesh: m, bx, by, bz, ph: Math.random() * 6.2 });
    }
    this.buildCrystal();
  }

  private buildCrystal(): void {
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.44, 0),
      new THREE.MeshStandardMaterial({ color: "#ffe38f", emissive: "#ffb84d", emissiveIntensity: 0.75, roughness: 0.3, metalness: 0.25, flatShading: true }),
    );
    core.castShadow = true;
    g.add(core);
    const orbitMat = new THREE.MeshBasicMaterial({ color: "#fff2c2", transparent: true, opacity: 0.85, toneMapped: false });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.022, 6, 36), orbitMat);
    ringA.rotation.x = 1.15;
    g.add(ringA);
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.018, 6, 36), orbitMat);
    ringB.rotation.x = -0.9;
    ringB.rotation.y = 0.6;
    g.add(ringB);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 12, 10),
      new THREE.MeshBasicMaterial({ color: "#ffe9a8", transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }),
    );
    g.add(glow);
    const note = makeLabel("♪", { color: "#fff3c4", fontPx: 80, height: 0.4, depthTest: false });
    note.position.set(0.66, 0.66, 0);
    g.add(note);
    g.position.set(0, 4.7, -0.6);
    this.scene.add(g);
    this.crystal = g;
    setPickable(g, () => {
      if (this.locked || this.roundStage !== "play") return;
      this.ctx.sfx("tap");
      this.playPrompt(false);
    });
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: "#fff0b8",
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.05, 44), mat);
      ring.visible = false;
      this.scene.add(ring);
      this.waveRings.push(ring);
    }
  }

  private buildStones(round: ListenRound): void {
    if (this.stoneRoot) {
      this.scene.remove(this.stoneRoot);
      disposeThree(this.stoneRoot);
      this.stoneRoot = null;
    }
    this.stones = [];
    const root = new THREE.Group();
    this.scene.add(root);
    this.stoneRoot = root;
    const accents = ["#ef8a5f", "#2f9e8f", "#d99a26"];
    round.options.forEach((opt, i) => {
      const accent = accents[i % accents.length]!;
      const g = new THREE.Group();
      const rockMat = standard("#93a2ab", 0.96, true);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), rockMat);
      rock.scale.set(1.24, 0.74, 0.98);
      rock.position.y = 0.52;
      rock.castShadow = true;
      rock.receiveShadow = true;
      g.add(rock);
      const rock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), standard("#a7b4ba", 1, true));
      rock2.position.set(-0.95, 0.26, 0.32);
      rock2.scale.set(1.1, 0.8, 1);
      rock2.castShadow = true;
      g.add(rock2);
      const rock3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), standard("#8d9ba4", 1, true));
      rock3.position.set(0.92, 0.2, -0.2);
      rock3.castShadow = true;
      g.add(rock3);
      const moss = new THREE.Mesh(new THREE.SphereGeometry(0.5, 9, 6), standard("#6fae74", 1, true));
      moss.scale.set(1.45, 0.3, 1.02);
      moss.position.set(0, 1.06, 0);
      moss.receiveShadow = true;
      g.add(moss);
      // glowing rune pad
      const ringMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8, side: THREE.DoubleSide, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.17, 44), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.045;
      g.add(ring);
      // hint halo
      const haloMat = new THREE.MeshBasicMaterial({ color: "#ffd35c", transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      const halo = new THREE.Mesh(new THREE.RingGeometry(1.26, 1.46, 44), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.055;
      halo.visible = false;
      g.add(halo);
      // picture card in front of the echo stone
      const card = makePictureCard(opt.emoji, opt.word, opt.zh, accent, 1.86, 2.16);
      card.position.set(0, 2.2, 0.34);
      card.rotation.x = -0.05;
      g.add(card);
      // a little earpiece / echo shell above the card
      const shellMat = standard("#ffe7b3", 0.85, true);
      const shell = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.42, 8, 1, true), shellMat);
      shell.rotation.x = Math.PI / 2;
      shell.position.set(0, 3.48, 0.26);
      shell.castShadow = true;
      g.add(shell);
      const shellCore = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: accent }));
      shellCore.position.set(0, 3.48, 0.46);
      g.add(shellCore);
      // tiny bouncing music note
      const note = makeLabel("♪", { color: "#fff7dc", fontPx: 72, height: 0.42, depthTest: false, opacity: 0.95 });
      note.position.set(0.72, 3.72, 0.2);
      g.add(note);
      setPickable(g, () => this.choose(i));
      root.add(g);
      this.stones.push({
        group: g,
        card,
        ringMat,
        halo,
        haloMat,
        accent,
        shake: 0,
        pop: 0,
        hintGlow: false,
        phase: i * 1.7 + 0.6,
        basePos: [0, 0],
      });
    });
    this.interactives = [root, this.crystal];
    this.positionStones();
  }

  private positionStones(): void {
    const narrow = this.narrow;
    const layout: [number, number][] = narrow
      ? [
          [-1.76, 0.66],
          [0, -1.28],
          [1.76, 0.66],
        ]
      : [
          [-3.36, 0.58],
          [0, -0.62],
          [3.36, 0.58],
        ];
    this.stones.forEach((s, i) => {
      const p = layout[Math.min(i, 2)]!;
      s.basePos = [p[0], p[1]];
      s.group.position.set(p[0], 0, p[1]);
      const sc = narrow ? 0.94 : 1;
      s.group.scale.setScalar(sc);
      s.group.rotation.y = narrow ? (i === 0 ? 0.08 : i === 2 ? -0.08 : 0) : i === 0 ? 0.12 : i === 2 ? -0.12 : 0;
    });
  }

  private layoutScene(): void {
    const aspect = this.ctx.stage.width / Math.max(1, this.ctx.stage.height);
    this.camera.aspect = aspect;
    this.narrow = aspect < 0.98;
    const cam = this.camera;
    if (this.narrow) {
      cam.fov = 46;
      cam.position.set(0, 6.3, 14.8);
      cam.lookAt(0, 2.3, -0.4);
    } else if (aspect < 1.35) {
      cam.fov = 44;
      cam.position.set(0, 5.5, 12.2);
      cam.lookAt(0, 2.15, -0.2);
    } else {
      cam.fov = 42;
      cam.position.set(0, 4.9, 10.6);
      cam.lookAt(0, 2.0, 0);
    }
    cam.updateProjectionMatrix();
    this.positionStones();
    if (this.crystal) this.crystal.position.set(0, this.narrow ? 4.62 : 4.7, this.narrow ? -1.25 : -0.6);
    this.updateViewport();
  }

  update(dt: number, elapsed: number): void {
    if (this.disposed) return;
    const m = this.motion;
    for (const s of this.stones) {
      s.group.position.y = Math.sin(elapsed * 1.15 + s.phase) * 0.045 * m;
      if (s.shake > 0) {
        s.shake = Math.max(0, s.shake - dt);
        s.group.rotation.z = Math.sin(elapsed * 46) * 0.055 * (s.shake / 0.45);
      } else if (s.group.rotation.z !== 0) {
        s.group.rotation.z = 0;
      }
      if (s.pop > 0) s.pop = Math.max(0, s.pop - dt / 0.78);
      const pop = Math.sin(s.pop * Math.PI);
      s.card.scale.setScalar(1 + 0.14 * pop);
      s.card.position.y = 2.2 + 0.16 * pop;
      s.ringMat.opacity = 0.58 + 0.28 * Math.sin(elapsed * 1.7 + s.phase) * m;
      if (s.hintGlow) {
        s.halo.visible = true;
        s.haloMat.opacity = 0.52 + 0.32 * Math.sin(elapsed * 5 + s.phase);
        s.halo.scale.setScalar(1 + 0.06 * Math.sin(elapsed * 5 + s.phase));
      } else if (s.halo.visible) {
        s.halo.visible = false;
        s.haloMat.opacity = 0;
      }
    }
    if (this.crystal) {
      this.crystal.rotation.y += dt * 0.62 * m;
      const by = (this.narrow ? 4.62 : 4.7) + Math.sin(elapsed * 0.95) * 0.08 * m;
      this.crystal.position.y = by;
    }
    if (this.wave > 0) {
      this.wave = Math.max(0, this.wave - dt);
      this.waveClock += dt;
    }
    this.waveRings.forEach((ring, i) => {
      if (this.wave > 0 && this.crystal) {
        const p = (this.waveClock * 1.1 + i * 0.34) % 1;
        ring.visible = true;
        ring.position.set(this.crystal.position.x, this.crystal.position.y, this.crystal.position.z + 0.15);
        ring.scale.setScalar(0.72 + p * 3.1);
        (ring.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.5 * m;
      } else if (ring.visible) {
        ring.visible = false;
      }
    });
    for (const n of this.notes) {
      n.sp.position.set(n.bx + Math.sin(elapsed * 0.6 + n.ph) * 0.32 * m, n.by + Math.sin(elapsed * 0.9 + n.ph * 1.7) * 0.22 * m, n.bz);
      (n.sp.material as THREE.SpriteMaterial).opacity = 0.66 + 0.28 * Math.sin(elapsed * 1.4 + n.ph);
    }
    for (const f of this.flies) {
      const t = elapsed * 0.6 + f.ph;
      f.mesh.position.set(f.bx + Math.sin(t * 0.8) * 0.7 * m, f.by + Math.sin(t * 1.4) * 0.28 * m, f.bz + Math.cos(t * 0.6) * 0.6 * m);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.4 * Math.abs(Math.sin(t * 1.6));
    }
    this.updateParticles(dt);
  }
}

/* ========================================================================== *
 * E-02 单词集市
 * ========================================================================== */

interface SpellRound {
  word: string;
  zh: string;
  emoji: string;
  extras: string[];
}

const E02_ROUNDS: SpellRound[][] = [
  // 基础：3 字母
  [
    { word: "cat", zh: "猫", emoji: "🐱", extras: ["o", "m", "p"] },
    { word: "dog", zh: "狗", emoji: "🐶", extras: ["b", "e", "s"] },
    { word: "pen", zh: "钢笔", emoji: "🖊️", extras: ["a", "i", "r"] },
    { word: "sun", zh: "太阳", emoji: "☀️", extras: ["m", "a", "b"] },
  ],
  // 进阶：4 字母
  [
    { word: "book", zh: "书", emoji: "📖", extras: ["d", "m", "a"] },
    { word: "milk", zh: "牛奶", emoji: "🥛", extras: ["e", "s", "b"] },
    { word: "fish", zh: "鱼", emoji: "🐟", extras: ["c", "a", "n"] },
    { word: "cake", zh: "蛋糕", emoji: "🍰", extras: ["o", "r", "m"] },
  ],
  // 挑战：5 字母
  [
    { word: "apple", zh: "苹果", emoji: "🍎", extras: ["o", "r", "t"] },
    { word: "bread", zh: "面包", emoji: "🍞", extras: ["o", "m", "s"] },
    { word: "tiger", zh: "老虎", emoji: "🐯", extras: ["a", "n", "o"] },
    { word: "water", zh: "水", emoji: "💧", extras: ["o", "m", "s"] },
  ],
];

const E02_MISSIONS: MissionDef[] = [
  {
    id: "e02-m1",
    templateId: "e02",
    title: "三字母小摊",
    difficulty: 1,
    summary: "看懂图片和中文，按顺序点字母牌，拼出 3 个字母的单词。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["e02"]!.objectiveId,
    rounds: 4,
  },
  {
    id: "e02-m2",
    templateId: "e02",
    title: "四字母小摊",
    difficulty: 2,
    summary: "听一听、看一看，把 4 个字母的单词拼到集市招牌上。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["e02"]!.objectiveId,
    rounds: 4,
  },
  {
    id: "e02-m3",
    templateId: "e02",
    title: "五字母大招牌",
    difficulty: 3,
    summary: "挑战 5 个字母的单词，拼好后听一听完整的发音。",
    estimatedMinutes: 4,
    objectiveId: TEMPLATES_BY_ID["e02"]!.objectiveId,
    rounds: 4,
  },
];

interface PoolTile {
  id: number;
  letter: string;
  colorIdx: number;
  used: boolean;
  group: THREE.Group;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  phase: number;
  baseScale: number;
}

const E02_BOARD_WPX = 1280;
const E02_BOARD_HPX = 472;
const E02_BOARD_W = 6.1;
const E02_BOARD_H = 2.25;
const E02_SIGN_Y = 4.35;
const E02_SIGN_Z = -2.55;
const E02_SLOT_CY = 262;

class WordMarketGame extends EnglishBase {
  private rounds: SpellRound[] = [];
  private roundIndex = 0;
  private round: SpellRound | null = null;
  private stage: "build" | "done" = "build";
  private recorded = false;
  private roundErrors = 0;
  private roundHintUsed = false;
  private autoHint = false;
  private narrow = false;
  private pool: PoolTile[] = [];
  private built: number[] = [];
  private signTiles: { group: THREE.Group; pop: number }[] = [];
  private letterButtons: HTMLButtonElement[] = [];
  private tileRoot: THREE.Group | null = null;
  private riser: THREE.Mesh | null = null;
  private signBoard!: THREE.Group;
  private signTileRoot!: THREE.Group;
  private boardCanvas!: HTMLCanvasElement;
  private boardCtx!: CanvasRenderingContext2D;
  private boardTex!: THREE.CanvasTexture;
  private slotX: number[] = [];
  private slotLocalY = 0;
  private hintSlot = -1;
  private hintLetter: string | null = null;
  private mismatch = -1;
  private success = false;
  private signShake = 0;
  private signPop = 0;
  private shopCat!: PersonRig;
  private motes: { mesh: THREE.Mesh; bx: number; by: number; bz: number; ph: number }[] = [];
  private ui!: {
    round: HTMLElement;
    len: HTMLElement;
    emoji: HTMLElement;
    zh: HTMLElement;
    built: HTMLElement;
    letters: HTMLElement;
    feedback: HTMLElement;
    speak: HTMLButtonElement;
    back: HTMLButtonElement;
    clear: HTMLButtonElement;
    confirm: HTMLButtonElement;
  };

  constructor(ctx: GameContext) {
    super(ctx);
    const { scene, camera } = createGameScene(ctx.stage, {
      cameraPos: [0, 5.6, 12.2],
      lookAt: [0, 2.15, -0.55],
      fov: 40,
      skyTop: "#86cad6",
      skyBottom: "#ffe6bd",
    });
    this.scene = scene;
    this.camera = camera;
    this.rounds = E02_ROUNDS[missionIndex(ctx.mission.id)] ?? E02_ROUNDS[0]!;
  }

  start(): void {
    this.buildMarket();
    this.mountPanel();
    this.installPicker();
    this.interactives = [];
    this.layoutScene();
    this.watchLayout();
    this.startRound();
  }

  onResize(): void {
    this.layoutScene();
  }

  /* ------------------------------ panel ------------------------------ */

  private mountPanel(): void {
    this.ctx.root.innerHTML =
      `<style>${PANEL_CSS}</style>` +
      `<div class="eng-game eng-e02">
        <div class="eng-head">
          <span class="eng-chip" data-el="round"></span>
          <span class="eng-chip gold" data-el="len"></span>
          <span class="eng-spacer"></span>
          <button type="button" class="eng-btn speaker small" data-el="speak">🔊 听单词</button>
        </div>
        <div class="eng-clue">
          <span class="eng-clue-emoji" data-el="emoji" aria-hidden="true"></span>
          <span class="eng-clue-text">按顺序拼出：<b data-el="zh"></b></span>
          <span class="eng-built" data-el="built" role="img" aria-label="已拼字母"></span>
        </div>
        <div class="eng-letters" data-el="letters" role="group" aria-label="字母牌"></div>
        <div class="eng-actions">
          <button type="button" class="eng-btn" data-el="back">⌫ 退格</button>
          <button type="button" class="eng-btn ghost" data-el="clear">清空</button>
          <button type="button" class="eng-btn primary" data-el="confirm">✓ 确认拼写</button>
        </div>
        <div class="eng-feedback" data-el="feedback" role="status" aria-live="polite"></div>
      </div>`;
    const q = <T extends HTMLElement>(name: string): T => this.ctx.root.querySelector<T>(`[data-el="${name}"]`)!;
    this.ui = {
      round: q("round"),
      len: q("len"),
      emoji: q("emoji"),
      zh: q("zh"),
      built: q("built"),
      letters: q("letters"),
      feedback: q("feedback"),
      speak: q("speak"),
      back: q("back"),
      clear: q("clear"),
      confirm: q("confirm"),
    };
    this.ui.speak.addEventListener("click", () => {
      if (!this.round) return;
      this.ctx.sfx("tap");
      this.ctx.speak(this.round.word, "en-US");
    });
    this.ui.back.addEventListener("click", () => this.backspace());
    this.ui.clear.addEventListener("click", () => this.clearAll());
    this.ui.confirm.addEventListener("click", () => this.confirm());
  }

  private say(text: string, tone: "good" | "bad" | "info" = "info"): void {
    this.ui.feedback.textContent = text;
    this.ui.feedback.className = `eng-feedback ${tone}`;
  }

  private builtLetters(): string[] {
    return this.built.map((id) => this.pool[id]?.letter ?? "");
  }

  private refreshPanel(): void {
    const round = this.round;
    if (!round) return;
    const letters = this.builtLetters();
    let slotHtml = "";
    for (let i = 0; i < round.word.length; i++) {
      const ch = letters[i] ?? "";
      const cls = ch
        ? this.mismatch === i
          ? "is-filled is-bad"
          : "is-filled"
        : this.hintSlot === i
          ? "is-next"
          : "";
      slotHtml += `<span class="eng-slot ${cls}" aria-hidden="true">${ch || "·"}</span>`;
    }
    this.ui.built.innerHTML = slotHtml;
    this.ui.built.setAttribute("aria-label", `已拼字母：${letters.join(" ") || "还没有"}`);
    this.pool.forEach((t, idx) => {
      const b = this.letterButtons[idx];
      if (!b) return;
      const editable = this.stage === "build" && !this.locked;
      b.disabled = t.used || !editable;
      b.classList.toggle("is-used", t.used);
      b.classList.toggle("is-hint", this.hintLetter !== null && t.letter === this.hintLetter && !t.used);
    });
    const editable = this.stage === "build" && !this.locked;
    this.ui.confirm.disabled = !editable;
    this.ui.back.disabled = !editable || this.built.length === 0;
    this.ui.clear.disabled = !editable || this.built.length === 0;
    this.ui.speak.disabled = false;
  }

  private syncTiles(): void {
    this.pool.forEach((t) => {
      const hinted = this.hintLetter !== null && t.letter === this.hintLetter && !t.used && this.stage === "build" && !this.locked;
      t.halo.visible = hinted;
      t.haloMat.opacity = hinted ? 0.9 : 0;
      t.group.scale.setScalar(t.baseScale);
    });
  }

  private refreshAll(): void {
    this.syncTiles();
    this.refreshPanel();
    this.drawBoard();
  }

  /* ------------------------------ rounds ------------------------------ */

  private startRound(): void {
    if (this.roundIndex >= this.rounds.length) return;
    this.round = this.rounds[this.roundIndex]!;
    const round = this.round;
    this.stage = "build";
    this.locked = false;
    this.recorded = false;
    this.roundErrors = 0;
    this.roundHintUsed = false;
    this.built = [];
    this.hintSlot = -1;
    this.hintLetter = null;
    this.mismatch = -1;
    this.success = false;
    this.signShake = 0;
    this.signPop = 0;
    this.clearSignTiles();
    this.ui.round.textContent = `第 ${this.roundIndex + 1} / ${this.rounds.length} 轮`;
    this.ui.len.textContent = `${round.word.length} 个字母`;
    this.ui.emoji.textContent = round.emoji;
    this.ui.zh.textContent = round.zh;
    this.computeSlotLayout(round.word.length);
    this.buildTiles();
    this.renderLetterButtons();
    this.refreshAll();
    if (this.autoHint) {
      this.say("先听一听单词，再按顺序点字母牌。拼错了也可以退格重来。", "info");
      this.hintSlot = 0;
      this.refreshAll();
    } else {
      this.say("听一听单词，按顺序点字母牌；也可以点下面的按钮。", "info");
    }
    this.ctx.speak(round.word, "en-US");
  }

  private nextRound(): void {
    if (this.disposed) return;
    this.autoHint = this.roundErrors > 0 || this.roundHintUsed;
    if (this.roundIndex + 1 >= this.rounds.length) {
      this.ctx.finish();
      return;
    }
    this.roundIndex += 1;
    this.startRound();
  }

  private pickTile(id: number): void {
    const round = this.round;
    if (!round || this.locked || this.stage !== "build" || this.recorded) return;
    const tile = this.pool[id];
    if (!tile || tile.used) return;
    if (this.built.length >= round.word.length) {
      this.say("字母已经拼满啦，点“确认拼写”检查一下。", "info");
      return;
    }
    tile.used = true;
    this.built.push(id);
    this.hintSlot = -1;
    this.hintLetter = null;
    this.mismatch = -1;
    this.ctx.sfx("pop");
    this.spawnSignTile(this.built.length - 1, tile.letter, tile.colorIdx);
    this.refreshAll();
    if (this.built.length === round.word.length) {
      this.say("拼好啦！点“确认拼写”检查一下。", "info");
      this.ui.confirm.focus({ preventScroll: true });
    } else {
      this.say(`还差 ${round.word.length - this.built.length} 个字母，继续找下一块字母牌。`, "info");
    }
  }

  private backspace(): void {
    if (this.locked || this.stage !== "build" || this.built.length === 0) return;
    const id = this.built.pop();
    if (id === undefined) return;
    const tile = this.pool[id];
    if (tile) tile.used = false;
    this.removeLastSignTile();
    this.hintSlot = -1;
    this.hintLetter = null;
    this.mismatch = -1;
    this.ctx.sfx("tap");
    this.refreshAll();
    this.say("拿掉了一个字母，再选一块字母牌试试。", "info");
  }

  private clearAll(): void {
    if (this.locked || this.stage !== "build" || this.built.length === 0) return;
    for (const id of this.built) {
      const tile = this.pool[id];
      if (tile) tile.used = false;
    }
    this.built = [];
    this.clearSignTiles();
    this.hintSlot = -1;
    this.hintLetter = null;
    this.mismatch = -1;
    this.ctx.sfx("whoosh");
    this.refreshAll();
    this.say("招牌清空啦，重新按顺序拼一次。", "info");
  }

  private confirm(): void {
    const round = this.round;
    if (!round || this.locked || this.stage !== "build" || this.recorded) return;
    if (this.built.length < round.word.length) {
      const left = round.word.length - this.built.length;
      this.say(`招牌上还有 ${left} 个空位，先把单词拼完整再确认。`, "info");
      this.ctx.sfx("tap");
      return;
    }
    const guess = this.builtLetters().join("");
    if (guess === round.word) {
      this.onSuccess();
    } else {
      this.onWrongConfirm();
    }
  }

  private onWrongConfirm(): void {
    const round = this.round;
    if (!round) return;
    const letters = this.builtLetters();
    let idx = 0;
    while (idx < round.word.length && letters[idx] === round.word[idx]) idx += 1;
    this.mismatch = Math.min(idx, round.word.length - 1);
    this.roundErrors += 1;
    this.locked = true;
    this.signShake = 0.55;
    this.ctx.sfx("retry");
    this.say(`第 ${this.mismatch + 1} 个字母对不上。听一听单词，再换一块字母牌试试。`, "bad");
    this.ctx.feedback("顺序还不太对，再听一听单词。", "info");
    this.refreshAll();
    this.after(300, () => {
      if (!this.disposed && this.round) this.ctx.speak(this.round.word, "en-US");
    });
    this.after(650, () => {
      if (this.disposed || this.stage !== "build") return;
      this.locked = false;
      this.refreshAll();
    });
  }

  private onSuccess(): void {
    const round = this.round;
    if (!round || this.recorded) return;
    this.locked = true;
    this.stage = "done";
    this.recorded = true;
    this.success = true;
    this.mismatch = -1;
    this.hintSlot = -1;
    this.hintLetter = null;
    this.signPop = 1;
    this.ctx.sfx("success");
    this.say(`太棒了！${round.word} = ${round.zh} ${round.emoji}`, "good");
    this.ctx.feedback("招牌亮起来啦！", "good");
    this.ctx.speak(`${round.word}. Well done!`, "en-US");
    this.refreshAll();
    const origin = new THREE.Vector3(0, 4.3, -2.2);
    this.burst(origin, { count: 26, speed: 3.4, up: 2.6, colors: ["#f6c96b", "#ef8a6a", "#5bb7c9", "#8fd18d", "#fff3c2", "#d8b4fe"] });
    const errors = this.roundErrors;
    const tags = errors > 0 ? ["字母顺序"] : undefined;
    this.ctx.recordEvidence(errors === 0 ? "independent" : "corrected", { errors, tags });
    this.after(1180, () => this.nextRound());
  }

  requestHint(level: HintLevel): string {
    const round = this.round;
    if (!round) return "先听一听单词，再按顺序点字母牌。";
    this.roundHintUsed = true;
    if (this.stage !== "build" || this.locked) return "这一轮已经拼好啦，看看招牌上的单词，记住它的拼写。";
    const nextIdx = this.built.length;
    const needed = round.word[nextIdx];
    this.ctx.speak(round.word, "en-US");
    if (!needed) {
      this.hintSlot = -1;
      this.hintLetter = null;
      this.refreshAll();
      return "字母都拼满啦，点“确认拼写”检查一下顺序。";
    }
    this.mismatch = -1;
    if (level === 1) {
      this.hintSlot = nextIdx;
      this.hintLetter = null;
      this.refreshAll();
      return "先听一听单词的发音，再看看招牌上的空格：从左到右，一个字母一个字母地拼。";
    }
    this.hintSlot = nextIdx;
    this.hintLetter = needed;
    this.refreshAll();
    if (level === 2) {
      return `下一个要找的字母是 “${needed}”。按 ${round.word.length} 个字母的顺序，慢慢拼。`;
    }
    const demo = round.word
      .split("")
      .map((ch, i) => (i < nextIdx ? `(${ch})` : i === nextIdx ? `[${ch}]` : ch))
      .join(" ");
    return `示范：${demo}。先点发光的字母牌 “${needed}”，再拼剩下的。`;
  }

  /* ------------------------------ 3D scene ------------------------------ */

  private buildMarket(): void {
    const s = this.scene;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), standard("#9ed08a", 1));
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.03, -7);
    grass.receiveShadow = true;
    s.add(grass);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 48), standard("#ead4ad", 0.98));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -1.2);
    ground.receiveShadow = true;
    s.add(ground);
    // round woven rug under the stall
    const rugs: [number, number, string][] = [
      [0, 2.7, "#f6e6c6"],
      [2.7, 3.7, "#e8c79a"],
      [3.7, 5.0, "#f6e6c6"],
    ];
    for (const [inner, outer, color] of rugs) {
      const geo = inner === 0 ? new THREE.CircleGeometry(outer, 44) : new THREE.RingGeometry(inner, outer, 44);
      const m = new THREE.Mesh(geo, standard(color, 0.98));
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.018, 0.7);
      m.scale.set(1.32, 0.84, 1);
      m.receiveShadow = true;
      s.add(m);
    }
    // cobble stones around the plaza edge
    for (let i = 0; i < 22; i++) {
      const a = i * 2.37 + 0.5;
      const r = 6.4 + (i % 4) * 0.5;
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.22 + (i % 3) * 0.05, 0.25 + (i % 3) * 0.05, 0.045, 8), standard(i % 2 ? "#d7bd92" : "#e2cba4", 1));
      stone.position.set(Math.cos(a) * r * 1.18, 0.025, 0.5 + Math.sin(a) * r * 0.82);
      stone.receiveShadow = true;
      s.add(stone);
    }
    // main stall counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.3, 1.65), standard("#a9713f", 0.94, true));
    counter.position.set(0, 0.65, 0.3);
    counter.castShadow = true;
    counter.receiveShadow = true;
    s.add(counter);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.14, 1.92), standard("#e6c690", 0.93));
    slab.position.set(0, 1.37, 0.3);
    slab.castShadow = true;
    slab.receiveShadow = true;
    s.add(slab);
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 0.98),
      new THREE.MeshStandardMaterial({ map: makeStripeTexture("#f7ead2", "#79b5b0", 16), roughness: 0.95 }),
    );
    cloth.position.set(0, 0.7, 1.136);
    s.add(cloth);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(7.02, 0.07, 0.08), standard("#c99232", 0.7));
    trim.position.set(0, 1.29, 1.27);
    trim.castShadow = true;
    s.add(trim);
    // stall posts + lanterns
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.9, 8), standard("#7a4e2f", 0.95, true));
      post.position.set(side * 3.5, 1.95, 0.95);
      post.castShadow = true;
      s.add(post);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 10, 8),
        new THREE.MeshStandardMaterial({ color: "#ffd27a", emissive: "#ff9d3c", emissiveIntensity: 0.8, roughness: 0.5 }),
      );
      lamp.position.set(side * 3.5, 3.35, 1.1);
      s.add(lamp);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.12, 8), standard("#7a4e2f", 0.9));
      cap.position.set(side * 3.5, 3.55, 1.1);
      s.add(cap);
    }
    this.buildBoard();
    // shopkeeper cat on a crate behind the counter
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.66, 0.78), standard("#c99457", 0.95, true));
    crate.position.set(2.35, 0.33, -0.95);
    crate.castShadow = true;
    crate.receiveShadow = true;
    s.add(crate);
    this.shopCat = makePerson({ body: "#f1a45c", skin: "#f7c98e", accent: "#2f9e8f", hat: "cat", apron: true });
    this.shopCat.group.position.set(2.35, 0.66, -0.95);
    this.shopCat.group.scale.setScalar(0.96);
    s.add(this.shopCat.group);
    // side stalls
    this.buildSideStall(-6.4, -1.5, 0.38, "#f4e6c8", "#2f9e8f", ["#f28c4f", "#f6c453", "#e35d5d"]);
    this.buildSideStall(6.4, -1.5, -0.38, "#fff1d8", "#e8794a", ["#e35d5d", "#9ccf5a", "#f6c453"]);
    // background houses
    const houses: [number, number, number, number, number, string, string][] = [
      [-5.6, -8.4, 3.4, 2.8, 2.6, "#f3d7b5", "#c96f4f"],
      [0.2, -9.0, 4.2, 3.2, 3.0, "#efe1c8", "#7a9f8f"],
      [5.8, -8.4, 3.2, 2.8, 2.4, "#f2c9a8", "#b77a4a"],
    ];
    for (const [x, z, w, d, h, wall, roofCol] of houses) {
      const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), standard(wall, 0.95, true));
      wallMesh.position.set(x, h / 2, z);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      s.add(wallMesh);
      const roof = makeGableRoof(w * 1.08, d * 1.12, 1.25, roofCol);
      roof.position.set(x, h, z);
      s.add(roof);
      for (let wi = 0; wi < 2; wi++) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.66), new THREE.MeshBasicMaterial({ color: wi % 2 ? "#ffe7a3" : "#fff0c2" }));
        win.position.set(x - w * 0.22 + wi * w * 0.44, h * 0.6, z + d / 2 + 0.012);
        s.add(win);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.05), standard("#8a5a36", 0.9));
        frame.position.set(win.position.x, h * 0.6 + 0.37, z + d / 2 + 0.02);
        s.add(frame);
      }
    }
    // bunting flags
    const flagShape = new THREE.Shape();
    flagShape.moveTo(-0.18, 0.15);
    flagShape.lineTo(0.18, 0.15);
    flagShape.lineTo(0, -0.24);
    flagShape.closePath();
    const flagGeo = new THREE.ShapeGeometry(flagShape);
    const flagCols = ["#ef8a5f", "#f6c96b", "#2f9e8f", "#5ba7d2", "#b58be0", "#e86a8a"];
    for (let i = 0; i < 15; i++) {
      const t = i / 14;
      const flag = new THREE.Mesh(flagGeo, new THREE.MeshBasicMaterial({ color: flagCols[i % flagCols.length]!, side: THREE.DoubleSide, toneMapped: false }));
      flag.position.set(-6.1 + t * 12.2, 5.95 - Math.sin(t * Math.PI) * 0.4, -0.9);
      flag.rotation.z = Math.sin(i * 1.7) * 0.12;
      s.add(flag);
    }
    addClouds(s, 6, 9.2, 24, 21);
    // warm floating motes
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.035 + (i % 3) * 0.012, 6, 5), new THREE.MeshBasicMaterial({ color: i % 2 ? "#fff0b0" : "#ffffff", transparent: true, opacity: 0.65, toneMapped: false }));
      const bx = -5.2 + Math.random() * 10.4;
      const by = 1.2 + Math.random() * 3.6;
      const bz = -2.8 + Math.random() * 5.5;
      m.position.set(bx, by, bz);
      s.add(m);
      this.motes.push({ mesh: m, bx, by, bz, ph: Math.random() * 6.2 });
    }
  }

  private buildBoard(): void {
    const g = new THREE.Group();
    g.position.set(0, E02_SIGN_Y, E02_SIGN_Z);
    const back = new THREE.Mesh(new THREE.BoxGeometry(6.34, 2.5, 0.26), standard("#8a5a36", 0.9, true));
    back.castShadow = true;
    back.receiveShadow = true;
    g.add(back);
    // two carved side posts
    for (const x of [-3.1, 3.1]) {
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), standard("#e8b04a", 0.55, true));
      knob.position.set(x, 1.26, 0.16);
      knob.castShadow = true;
      g.add(knob);
    }
    const boardCanvas = document.createElement("canvas");
    boardCanvas.width = E02_BOARD_WPX;
    boardCanvas.height = E02_BOARD_HPX;
    this.boardCanvas = boardCanvas;
    this.boardCtx = boardCanvas.getContext("2d")!;
    this.boardTex = canvasTexture(boardCanvas);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(E02_BOARD_W, E02_BOARD_H), new THREE.MeshBasicMaterial({ map: this.boardTex, toneMapped: false }));
    face.position.set(0, 0, 0.137);
    face.renderOrder = 1;
    g.add(face);
    // supporting posts down to the ground (behind the board)
    for (const x of [-2.55, 2.55]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 4.5, 8), standard("#7a4e2f", 0.95, true));
      post.position.set(x, 2.25 - E02_SIGN_Y, -0.22);
      post.castShadow = true;
      g.add(post);
    }
    this.scene.add(g);
    this.signBoard = g;
    this.signTileRoot = new THREE.Group();
    g.add(this.signTileRoot);
  }

  private buildSideStall(x: number, z: number, rot: number, c1: string, c2: string, goods: string[]): void {
    const g = new THREE.Group();
    const counter = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.15, 1.15), standard("#a9713f", 0.95, true));
    counter.position.y = 0.575;
    counter.castShadow = true;
    counter.receiveShadow = true;
    g.add(counter);
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.06, 0.12, 1.32), standard("#e6c690", 0.95));
    top.position.y = 1.2;
    top.castShadow = true;
    g.add(top);
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(3.12, 0.1, 1.55),
      new THREE.MeshStandardMaterial({ map: makeStripeTexture(c1, c2, 10), roughness: 0.95 }),
    );
    awning.position.set(0, 2.78, 0.28);
    awning.rotation.x = 0.33;
    awning.castShadow = true;
    g.add(awning);
    for (const sx of [-1.36, 1.36]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 2.8, 6), standard("#7a4e2f", 0.95, true));
      post.position.set(sx, 1.4, -0.46);
      post.castShadow = true;
      g.add(post);
    }
    for (let c = 0; c < 2; c++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.34, 0.64), standard("#c99457", 0.95, true));
      crate.position.set(-0.62 + c * 1.24, 1.43, 0.24);
      crate.castShadow = true;
      g.add(crate);
      for (let k = 0; k < 6; k++) {
        const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.13 + (k % 2) * 0.02, 8, 6), standard(goods[(c + k) % goods.length]!, 0.75));
        fruit.position.set(-0.62 + c * 1.24 + ((k % 3) - 1) * 0.25, 1.67 + Math.floor(k / 3) * 0.16, 0.24 + ((k % 2) - 0.5) * 0.24);
        fruit.castShadow = true;
        g.add(fruit);
      }
    }
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    this.scene.add(g);
  }

  private computeSlotLayout(n: number): void {
    const startPx = 336;
    const avail = 912;
    const slotW = 164;
    const gap = 21;
    const total = n * slotW + (n - 1) * gap;
    const x0 = startPx + (avail - total) / 2 + slotW / 2;
    this.slotX = [];
    for (let i = 0; i < n; i++) {
      const px = x0 + i * (slotW + gap);
      this.slotX.push((px / E02_BOARD_WPX - 0.5) * E02_BOARD_W);
    }
    this.slotLocalY = (0.5 - E02_SLOT_CY / E02_BOARD_HPX) * E02_BOARD_H;
  }

  private drawBoard(): void {
    const round = this.round;
    if (!round || !this.boardCtx) return;
    const c = this.boardCtx;
    const W = E02_BOARD_WPX;
    const H = E02_BOARD_HPX;
    c.clearRect(0, 0, W, H);
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#fff9ec");
    bg.addColorStop(1, "#fdf0d7");
    c.fillStyle = bg;
    drawRoundRect(c, 0, 0, W, H, 40);
    c.fill();
    c.lineWidth = 26;
    c.strokeStyle = this.success ? "#3c9a6d" : "#8a5a36";
    drawRoundRect(c, 13, 13, W - 26, H - 26, 34);
    c.stroke();
    c.lineWidth = 6;
    c.strokeStyle = this.success ? "#7fd3a3" : "#e8b04a";
    drawRoundRect(c, 34, 34, W - 68, H - 68, 22);
    c.stroke();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#7a4a16";
    c.font = `800 32px ${UI_FONT}`;
    c.fillText("WORD MARKET  ·  单词集市", W / 2, 66);
    // clue panel
    c.fillStyle = this.success ? "#e9f7ee" : "#eaf5f1";
    drawRoundRect(c, 58, 100, 236, 322, 28);
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = this.success ? "#3c9a6d" : "rgba(47,158,143,.5)";
    drawRoundRect(c, 58, 100, 236, 322, 28);
    c.stroke();
    c.font = `400 132px ${EMOJI_FONT}`;
    c.fillText(round.emoji, 176, 218);
    c.fillStyle = INK;
    c.font = `800 64px ${UI_FONT}`;
    c.fillText(round.zh, 176, 338);
    c.fillStyle = "#8a7a62";
    c.font = `700 24px ${UI_FONT}`;
    c.fillText(this.success ? "拼对啦！" : "拼出这个单词", 176, 394);
    // letter slots
    const letters = this.builtLetters();
    const slotW = 164;
    const slotH = 188;
    const cy = E02_SLOT_CY;
    for (let i = 0; i < round.word.length; i++) {
      const cx = ((this.slotX[i] ?? 0) / E02_BOARD_W + 0.5) * W;
      const filled = i < letters.length;
      const isHint = this.hintSlot === i;
      const isBad = this.mismatch === i;
      let fill = filled ? "#eef6fb" : "#fffdf8";
      let border = filled ? "rgba(47,112,158,.3)" : "rgba(47,112,158,.45)";
      if (isHint) {
        fill = "#fff7e2";
        border = "#e8b04a";
      }
      if (isBad) {
        fill = "#fff2e8";
        border = "#d98a5a";
      }
      if (this.success) {
        fill = "#eaf8ef";
        border = "#3c9a6d";
      }
      c.fillStyle = fill;
      drawRoundRect(c, cx - slotW / 2, cy - slotH / 2, slotW, slotH, 26);
      c.fill();
      c.lineWidth = isHint || isBad || this.success ? 9 : 5;
      c.strokeStyle = border;
      c.setLineDash(filled ? [] : [12, 10]);
      drawRoundRect(c, cx - slotW / 2, cy - slotH / 2, slotW, slotH, 26);
      c.stroke();
      c.setLineDash([]);
      if (!filled) {
        c.fillStyle = isHint ? "rgba(232,176,74,.85)" : "rgba(47,112,158,.36)";
        c.font = `800 68px ${UI_FONT}`;
        c.fillText("?", cx, cy + 4);
      }
    }
    // progress note under the slots
    if (!this.success) {
      c.fillStyle = "#8a7a62";
      c.font = `700 24px ${UI_FONT}`;
      c.fillText(`${letters.length} / ${round.word.length} 个字母`, 792, 424);
    }
    this.boardTex.needsUpdate = true;
  }

  private buildTiles(): void {
    const round = this.round;
    if (!round) return;
    if (this.tileRoot) {
      this.scene.remove(this.tileRoot);
      disposeThree(this.tileRoot);
      this.tileRoot = null;
    }
    if (this.riser) {
      this.scene.remove(this.riser);
      disposeThree(this.riser);
      this.riser = null;
    }
    this.pool = [];
    const letters = seededShuffle(round.word.split("").concat(round.extras), hashText(`${round.word}#${this.roundIndex}`));
    const root = new THREE.Group();
    this.scene.add(root);
    this.tileRoot = root;
    letters.forEach((letter, i) => {
      const colorIdx = (i * 3 + 2) % LETTER_PALETTE.length;
      const group = makeLetterTile(letter, colorIdx, 0.84, 0.96, 0.16);
      group.rotation.x = -0.06;
      const haloMat = new THREE.MeshBasicMaterial({ color: "#ffd35c", transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.65, 36), haloMat);
      halo.rotation.x = -Math.PI / 2 + 0.06;
      halo.position.y = -0.5;
      halo.visible = false;
      group.add(halo);
      root.add(group);
      const id = i;
      setPickable(group, () => this.pickTile(id));
      this.pool.push({ id, letter, colorIdx, used: false, group, halo, haloMat, phase: i * 0.9, baseScale: 1 });
    });
    this.interactives = [root];
    this.positionTiles();
  }

  private positionTiles(): void {
    const narrow = this.narrow;
    const n = this.pool.length;
    if (!n) return;
    if (narrow) {
      const perRow = Math.ceil(n / 2);
      this.pool.forEach((t, i) => {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const x = (col - (perRow - 1) / 2) * 0.94 + (row === 1 ? 0.47 : 0);
        const z = row === 0 ? 0.72 : -0.3;
        const y = row === 0 ? 1.9 : 2.22;
        t.group.position.set(x, y, z);
        t.group.scale.setScalar(0.95);
        t.baseScale = 0.95;
        t.group.rotation.y = 0;
      });
      if (!this.riser) {
        const riser = new THREE.Mesh(new THREE.BoxGeometry(perRow * 0.94 + 0.5, 0.34, 0.62), standard("#b98551", 0.95, true));
        riser.receiveShadow = true;
        riser.castShadow = true;
        this.scene.add(riser);
        this.riser = riser;
      }
      this.riser.position.set(0.24, 1.34 + 0.17, -0.3);
      this.riser.visible = true;
      this.riser.scale.x = (perRow * 0.94 + 0.5) / 4.26;
    } else {
      this.pool.forEach((t, i) => {
        t.group.position.set((i - (n - 1) / 2) * 0.94, 1.88, 0.42);
        t.group.scale.setScalar(1);
        t.baseScale = 1;
        t.group.rotation.y = 0;
      });
      if (this.riser) this.riser.visible = false;
    }
  }

  private renderLetterButtons(): void {
    const round = this.round;
    if (!round) return;
    this.ui.letters.innerHTML = this.pool
      .map((t, i) => `<button type="button" class="eng-btn eng-letter" data-tile="${i}" aria-label="字母牌 ${esc(t.letter.toUpperCase())}">${esc(t.letter)}</button>`)
      .join("");
    this.letterButtons = Array.from(this.ui.letters.querySelectorAll<HTMLButtonElement>("[data-tile]"));
    this.letterButtons.forEach((btn) => {
      btn.addEventListener("click", () => this.pickTile(Number(btn.dataset.tile)));
    });
  }

  private spawnSignTile(slotIdx: number, letter: string, colorIdx: number): void {
    const tile = makeLetterTile(letter, colorIdx, 0.7, 0.84, 0.12);
    tile.position.set(this.slotX[slotIdx] ?? 0, this.slotLocalY, 0.26);
    tile.scale.setScalar(0.25);
    this.signTileRoot.add(tile);
    this.signTiles.push({ group: tile, pop: 1 });
  }

  private removeLastSignTile(): void {
    const t = this.signTiles.pop();
    if (!t) return;
    this.signTileRoot.remove(t.group);
    disposeThree(t.group);
  }

  private clearSignTiles(): void {
    for (const t of this.signTiles) {
      this.signTileRoot.remove(t.group);
      disposeThree(t.group);
    }
    this.signTiles.length = 0;
  }

  private layoutScene(): void {
    const w = this.ctx.stage.width;
    const h = Math.max(1, this.ctx.stage.height);
    const aspect = w / h;
    this.narrow = aspect < 0.92;
    const cam = this.camera;
    cam.aspect = aspect;
    if (this.narrow) {
      cam.fov = 42;
      cam.position.set(0, 7.0, 16.6);
      cam.lookAt(0, 2.55, -0.6);
    } else if (aspect < 1.32) {
      cam.fov = 41;
      cam.position.set(0, 6.3, 14.2);
      cam.lookAt(0, 2.35, -0.55);
    } else {
      cam.fov = 40;
      cam.position.set(0, 5.6, 12.2);
      cam.lookAt(0, 2.15, -0.55);
    }
    cam.updateProjectionMatrix();
    this.positionTiles();
    this.updateViewport();
  }

  update(dt: number, elapsed: number): void {
    if (this.disposed) return;
    const m = this.motion;
    if (this.signBoard) {
      if (this.signShake > 0) {
        this.signShake = Math.max(0, this.signShake - dt);
        this.signBoard.rotation.z = Math.sin(elapsed * 42) * 0.045 * (this.signShake / 0.55);
      } else if (this.signBoard.rotation.z !== 0) {
        this.signBoard.rotation.z = 0;
      }
      if (this.signPop > 0) this.signPop = Math.max(0, this.signPop - dt / 0.85);
      const pop = Math.sin(this.signPop * Math.PI);
      this.signBoard.scale.setScalar(1 + 0.055 * pop);
      this.signBoard.position.y = E02_SIGN_Y + 0.05 * pop;
    }
    for (const t of this.pool) {
      const active = this.hintLetter !== null && t.letter === this.hintLetter && !t.used && this.stage === "build";
      if (active) {
        t.halo.visible = true;
        t.haloMat.opacity = 0.58 + 0.34 * Math.sin(elapsed * 5 + t.phase);
        const sc = (this.narrow ? 0.95 : 1) * (1 + 0.045 * Math.sin(elapsed * 5 + t.phase));
        t.group.scale.setScalar(sc);
      } else {
        if (t.halo.visible) t.halo.visible = false;
        const target = this.narrow ? 0.95 : 1;
        if (Math.abs(t.group.scale.x - target) > 0.002) t.group.scale.setScalar(target);
      }
    }
    for (const st of this.signTiles) {
      if (st.pop > 0) {
        st.pop = Math.max(0, st.pop - dt / 0.3);
        const k = 1 - st.pop;
        const s = 0.25 + 0.75 * easeOutCubic(k);
        st.group.scale.setScalar(s);
        st.group.position.y = this.slotLocalY + 0.42 * st.pop;
      } else if (Math.abs(st.group.scale.x - 1) > 0.002) {
        st.group.scale.setScalar(1);
        st.group.position.y = this.slotLocalY;
      }
    }
    if (this.shopCat) {
      const wave = this.success ? 0.45 : 0.24;
      this.shopCat.armR.rotation.z = 2.02 + Math.sin(elapsed * (this.success ? 9 : 5.2)) * wave * m;
      this.shopCat.head.position.y = 1.48 + Math.sin(elapsed * 1.6) * 0.025 * m;
    }
    for (const mt of this.motes) {
      const t = elapsed * 0.55 + mt.ph;
      mt.mesh.position.set(mt.bx + Math.sin(t * 0.8) * 0.5 * m, mt.by + Math.sin(t * 1.3) * 0.3 * m, mt.bz + Math.cos(t * 0.6) * 0.4 * m);
      (mt.mesh.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.35 * Math.abs(Math.sin(t * 1.5));
    }
    this.updateParticles(dt);
  }
}

/* ========================================================================== *
 * E-03 问路小镇
 * ========================================================================== */

type TownDir = "left" | "straight" | "right";
type TownHeading = 0 | 1 | 2 | 3;
type TownPhase = "ask" | "route" | "arrive" | "done";

interface TownLeg {
  dir: TownDir;
  to: string;
  /** Index into the displayed/spoken step chunks. Several legs may share one step. */
  step: number;
}

interface TownStep {
  en: string;
  zh: string;
}

interface TownAskOption {
  text: string;
  ok: boolean;
  kind?: "rude" | "place";
}

interface TownReplyOption {
  text: string;
  ok: boolean;
  why?: string;
}

interface TownRound {
  id: string;
  destKey: string;
  destEn: string;
  destZh: string;
  destEmoji: string;
  ask: TownAskOption[];
  routeEn: string;
  routeZh: string;
  steps: TownStep[];
  legs: TownLeg[];
  endFace: TownHeading;
  arrivalEn: string;
  arrivalZh: string;
  replyKind: "thanks" | "directions";
  replyTitle: string;
  replies: TownReplyOption[];
  /** m3 r3: show the north side of town when giving directions at the museum. */
  overview?: boolean;
}

const TOWN_NODES: Record<string, [number, number]> = {
  A: [0, 4.2],
  B: [-3.3, 4.2],
  C: [3.3, 4.2],
  D: [-3.3, 0],
  E: [0, 0],
  F: [3.3, 0],
  G: [-3.3, -4.2],
  H: [0, -4.2],
  I: [3.3, -4.2],
};

const TOWN_LANDMARK: Record<string, string> = {
  A: "town gate",
  B: "school",
  C: "post office",
  D: "cafe",
  E: "library",
  F: "bakery",
  G: "museum",
  H: "hospital",
  I: "park",
};

const TOWN_MARKERS: Record<string, [number, number, number]> = {
  bakery: [5.65, 4.95, 0.95],
  postoffice: [5.65, 4.95, 2.95],
  school: [-5.65, 4.95, 2.95],
  cafe: [-5.65, 4.8, 0.95],
  museum: [-3.9, 4.95, -6.1],
  hospital: [0, 5.05, -6.15],
  park: [3.9, 4.05, -6.35],
  library: [-1.65, 4.95, -2.05],
};

const HEAD_VEC: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const HEADING_ZH = ["北", "东", "南", "西"] as const;
const DIR_ZH: Record<TownDir, string> = { left: "左转", straight: "直行", right: "右转" };
const DIR_EN: Record<TownDir, string> = { left: "Turn left", straight: "Go straight", right: "Turn right" };
const DIR_ARROW: Record<TownDir, string> = { left: "←", straight: "↑", right: "→" };
const TOWN_DIRS: TownDir[] = ["left", "straight", "right"];

function headingAfter(heading: TownHeading, dir: TownDir): TownHeading {
  const delta = dir === "left" ? 3 : dir === "right" ? 1 : 0;
  return ((heading + delta) % 4) as TownHeading;
}

function yawForHeading(heading: number): number {
  return Math.PI - heading * (Math.PI / 2);
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const delta = ((target - current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return current + delta * (1 - Math.exp(-lambda * dt));
}

function townAsk(destEn: string, wrongEn: string, seed: number): TownAskOption[] {
  const items: TownAskOption[] = [
    { text: `Excuse me, where is the ${destEn}?`, ok: true },
    { text: `Excuse me, where is the ${wrongEn}?`, ok: false, kind: "place" },
    { text: `Give me the ${destEn}, now!`, ok: false, kind: "rude" },
  ];
  return seededShuffle(items, seed);
}

function townReplies(ok: string, wrongs: [string, string][], seed: number): TownReplyOption[] {
  const items: TownReplyOption[] = [
    { text: ok, ok: true },
    ...wrongs.map(([text, why]) => ({ text, ok: false, why })),
  ];
  return seededShuffle(items, seed);
}

const WRONG_SORRY = "I'm sorry. 是在道歉或听到坏消息时说的，不是收下礼物时的回答。";
const WRONG_GOODNIGHT = "Good night! 是睡觉前道别的话，现在不是用的时候。";
const WRONG_SYMPATHY = "I'm sorry to hear that. 是听到坏消息时说的，不适合回应感谢。";

const E03_ROUNDS: TownRound[][] = [
  // 基础：先礼貌问句，再听懂路线；每条路线 1 次转向
  [
    {
      id: "e03-m1-r1",
      destKey: "bakery",
      destEn: "bakery",
      destZh: "面包店",
      destEmoji: "🥖",
      ask: townAsk("bakery", "library", 11),
      routeEn: "Go straight, then turn right at the library. It's next to the post office.",
      routeZh: "直走，到图书馆后右转。它就在邮局旁边。",
      steps: [
        { en: "Go straight", zh: "直走" },
        { en: "then turn right at the library", zh: "在图书馆右转" },
      ],
      legs: [
        { dir: "straight", to: "E", step: 0 },
        { dir: "right", to: "F", step: 1 },
      ],
      endFace: 1,
      arrivalEn: "Thank you for the letter! Here's a warm bun for you.",
      arrivalZh: "谢谢你的信！送你一个热乎乎的小面包。",
      replyKind: "thanks",
      replyTitle: "面包店老板在向你道谢。选一句最合适的回应。",
      replies: townReplies("Thank you! Goodbye!", [["I'm sorry.", WRONG_SORRY]], 21),
    },
    {
      id: "e03-m1-r2",
      destKey: "postoffice",
      destEn: "post office",
      destZh: "邮局",
      destEmoji: "📮",
      ask: townAsk("post office", "bakery", 12),
      routeEn: "Turn right at the town gate. It's next to the bakery.",
      routeZh: "在城门右转。它就在面包店旁边。",
      steps: [{ en: "Turn right at the town gate", zh: "在城门右转" }],
      legs: [{ dir: "right", to: "C", step: 0 }],
      endFace: 1,
      arrivalEn: "Thank you for the letter! It's from my friend in the park.",
      arrivalZh: "谢谢你的信！这是我公园里的朋友寄来的。",
      replyKind: "thanks",
      replyTitle: "邮局工作人员在向你道谢。选一句最合适的回应。",
      replies: townReplies("You're welcome!", [["Good night!", WRONG_GOODNIGHT]], 22),
    },
    {
      id: "e03-m1-r3",
      destKey: "park",
      destEn: "park",
      destZh: "公园",
      destEmoji: "🌳",
      ask: townAsk("park", "hospital", 13),
      routeEn: "Go straight to the hospital, then turn right. The park is next to the hospital.",
      routeZh: "一直走到医院，然后右转。公园就在医院旁边。",
      steps: [
        { en: "Go straight to the hospital", zh: "一直走到医院" },
        { en: "then turn right", zh: "然后右转" },
      ],
      legs: [
        { dir: "straight", to: "E", step: 0 },
        { dir: "straight", to: "H", step: 0 },
        { dir: "right", to: "I", step: 1 },
      ],
      endFace: 0,
      arrivalEn: "Thank you for the letter! Let's read it by the pond.",
      arrivalZh: "谢谢你的信！我们在池塘边读吧。",
      replyKind: "thanks",
      replyTitle: "公园里的朋友在向你道谢。选一句最合适的回应。",
      replies: townReplies("You're welcome!", [["I'm sorry to hear that.", WRONG_SYMPATHY]], 23),
    },
  ],
  // 进阶：2 次转向，多个地标
  [
    {
      id: "e03-m2-r1",
      destKey: "park",
      destEn: "park",
      destZh: "公园",
      destEmoji: "🌳",
      ask: townAsk("park", "hospital", 14),
      routeEn: "Go straight, then turn right at the library, then turn left at the bakery. The park is next to the hospital.",
      routeZh: "直走，到图书馆右转，到面包店再左转。公园就在医院旁边。",
      steps: [
        { en: "Go straight", zh: "直走" },
        { en: "then turn right at the library", zh: "在图书馆右转" },
        { en: "then turn left at the bakery", zh: "在面包店左转" },
      ],
      legs: [
        { dir: "straight", to: "E", step: 0 },
        { dir: "right", to: "F", step: 1 },
        { dir: "left", to: "I", step: 2 },
      ],
      endFace: 0,
      arrivalEn: "Thank you for the letter! The ducks by the pond will love this.",
      arrivalZh: "谢谢你的信！池塘边的小鸭子一定喜欢。",
      replyKind: "thanks",
      replyTitle: "公园里的朋友在向你道谢。选一句最合适的回应。",
      replies: townReplies("You're welcome!", [["I'm sorry to hear that.", WRONG_SYMPATHY], ["Good night!", WRONG_GOODNIGHT]], 24),
    },
    {
      id: "e03-m2-r2",
      destKey: "museum",
      destEn: "museum",
      destZh: "博物馆",
      destEmoji: "🏛️",
      ask: townAsk("museum", "cafe", 15),
      routeEn: "Turn left at the town gate, then turn right at the school, then go straight to the museum. It's next to the hospital.",
      routeZh: "在城门左转，到学校右转，再一直走到博物馆。它就在医院旁边。",
      steps: [
        { en: "Turn left at the town gate", zh: "在城门左转" },
        { en: "then turn right at the school", zh: "到学校右转" },
        { en: "then go straight to the museum", zh: "再一直走到博物馆" },
      ],
      legs: [
        { dir: "left", to: "B", step: 0 },
        { dir: "right", to: "D", step: 1 },
        { dir: "straight", to: "G", step: 2 },
      ],
      endFace: 0,
      arrivalEn: "Thank you for this old letter! It belongs in our museum.",
      arrivalZh: "谢谢这封旧信！它应该收藏在我们的博物馆里。",
      replyKind: "thanks",
      replyTitle: "博物馆馆长在向你道谢。选一句最合适的回应。",
      replies: townReplies(
        "You're welcome! I'm glad it helps.",
        [
          ["I'm sorry to hear that.", WRONG_SYMPATHY],
          ["Good night!", WRONG_GOODNIGHT],
        ],
        25,
      ),
    },
    {
      id: "e03-m2-r3",
      destKey: "postoffice",
      destEn: "post office",
      destZh: "邮局",
      destEmoji: "📮",
      ask: townAsk("post office", "bakery", 16),
      routeEn: "Go straight, then turn right at the library, then turn right at the bakery. The post office is next to the bakery.",
      routeZh: "直走，到图书馆右转，到面包店再右转。邮局就在面包店旁边。",
      steps: [
        { en: "Go straight", zh: "直走" },
        { en: "then turn right at the library", zh: "在图书馆右转" },
        { en: "then turn right at the bakery", zh: "在面包店右转" },
      ],
      legs: [
        { dir: "straight", to: "E", step: 0 },
        { dir: "right", to: "F", step: 1 },
        { dir: "right", to: "C", step: 2 },
      ],
      endFace: 1,
      arrivalEn: "Thank you for the letter! I'll send it right away.",
      arrivalZh: "谢谢你的信！我这就把它寄出去。",
      replyKind: "thanks",
      replyTitle: "邮局工作人员在向你道谢。选一句最合适的回应。",
      replies: townReplies("You're welcome!", [["I'm sorry.", WRONG_SORRY], ["Good night!", WRONG_GOODNIGHT]], 26),
    },
  ],
  // 挑战：2 次转向 + 更完整的地标；到达后指路或礼貌回应
  [
    {
      id: "e03-m3-r1",
      destKey: "cafe",
      destEn: "cafe",
      destZh: "咖啡馆",
      destEmoji: "☕",
      ask: townAsk("cafe", "school", 17),
      routeEn: "Turn left at the town gate, then turn right at the school. The cafe is next to the school.",
      routeZh: "在城门左转，到学校右转。咖啡馆就在学校旁边。",
      steps: [
        { en: "Turn left at the town gate", zh: "在城门左转" },
        { en: "then turn right at the school", zh: "到学校右转" },
      ],
      legs: [
        { dir: "left", to: "B", step: 0 },
        { dir: "right", to: "D", step: 1 },
      ],
      endFace: 3,
      arrivalEn: "Thank you for the letter! Would you like a cup of tea?",
      arrivalZh: "谢谢你的信！要不要喝杯茶？",
      replyKind: "thanks",
      replyTitle: "咖啡店老板在请你喝茶。选一句最合适的回应。",
      replies: townReplies("Yes, please. Thank you!", [["I'm sorry to hear that.", WRONG_SYMPATHY], ["Good night!", WRONG_GOODNIGHT]], 27),
    },
    {
      id: "e03-m3-r2",
      destKey: "school",
      destEn: "school",
      destZh: "学校",
      destEmoji: "🏫",
      ask: townAsk("school", "cafe", 18),
      routeEn: "Go straight, then turn left at the library, then turn left at the cafe. The school is next to the cafe.",
      routeZh: "直走，到图书馆左转，到咖啡馆再左转。学校就在咖啡馆旁边。",
      steps: [
        { en: "Go straight", zh: "直走" },
        { en: "then turn left at the library", zh: "在图书馆左转" },
        { en: "then turn left at the cafe", zh: "在咖啡馆左转" },
      ],
      legs: [
        { dir: "straight", to: "E", step: 0 },
        { dir: "left", to: "D", step: 1 },
        { dir: "left", to: "B", step: 2 },
      ],
      endFace: 3,
      arrivalEn: "Thank you for the letter! The children are so happy.",
      arrivalZh: "谢谢你的信！孩子们太开心了。",
      replyKind: "thanks",
      replyTitle: "学校的老师在向你道谢。选一句最合适的回应。",
      replies: townReplies(
        "You're welcome! I'm glad they're happy.",
        [
          ["I'm sorry to hear that.", WRONG_SYMPATHY],
          ["Good night!", WRONG_GOODNIGHT],
        ],
        28,
      ),
    },
    {
      id: "e03-m3-r3",
      destKey: "museum",
      destEn: "museum",
      destZh: "博物馆",
      destEmoji: "🏛️",
      ask: townAsk("museum", "cafe", 19),
      routeEn: "Turn left at the town gate, then turn right at the school, then go straight to the museum. It's next to the hospital.",
      routeZh: "在城门左转，到学校右转，再一直走到博物馆。它就在医院旁边。",
      steps: [
        { en: "Turn left at the town gate", zh: "在城门左转" },
        { en: "then turn right at the school", zh: "到学校右转" },
        { en: "then go straight to the museum", zh: "再一直走到博物馆" },
      ],
      legs: [
        { dir: "left", to: "B", step: 0 },
        { dir: "right", to: "D", step: 1 },
        { dir: "straight", to: "G", step: 2 },
      ],
      endFace: 0,
      arrivalEn: "Thank you for the old letter! A visitor wants to go to the park. Can you tell them the way?",
      arrivalZh: "谢谢这封旧信！有位客人想去公园，你能给他指路吗？",
      replyKind: "directions",
      replyTitle: "帮客人指路：从博物馆出发，怎样去公园？",
      replies: townReplies(
        "Walk along North Street. The park is next to the hospital.",
        [
          ["Turn left at the school. The park is next to the cafe.", "这条路线是去学校的；公园不在咖啡馆旁边。"],
          ["Go straight to the bakery. The park is next to the post office.", "面包店在 Market Street 上；公园不在邮局旁边。"],
        ],
        29,
      ),
      overview: true,
    },
  ],
];

const E03_MISSIONS: MissionDef[] = [
  {
    id: "e03-m1",
    templateId: "e03",
    title: "一问一转向",
    difficulty: 1,
    summary: "先选一句礼貌的问路问句，再听清一次转向，把信送到目的地。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["e03"]!.objectiveId,
    rounds: 3,
  },
  {
    id: "e03-m2",
    templateId: "e03",
    title: "路口大挑战",
    difficulty: 2,
    summary: "听清两次转向和沿途地标，在 3D 小镇里把信送到面包店、公园或博物馆。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["e03"]!.objectiveId,
    rounds: 3,
  },
  {
    id: "e03-m3",
    templateId: "e03",
    title: "小镇指路员",
    difficulty: 3,
    summary: "两次转向、更多地标，到达后还要用英语指路或礼貌回应。",
    estimatedMinutes: 4,
    objectiveId: TEMPLATES_BY_ID["e03"]!.objectiveId,
    rounds: 3,
  },
];

interface DirMarkerRef {
  dir: TownDir;
  root: THREE.Group;
  arrowPivot: THREE.Group;
  glow: THREE.Mesh;
  glowMat: THREE.MeshBasicMaterial;
  label: THREE.Sprite;
  hint: boolean;
  flash: number;
}

class TownDirectionsGame extends EnglishBase {
  private rounds: TownRound[] = [];
  private roundIndex = 0;
  private round: TownRound | null = null;
  private phase: TownPhase = "ask";
  private legIndex = 0;
  private roundErrors = 0;
  private roundHintUsed = false;
  private errorTags = new Set<string>();
  private recorded = false;
  private autoSupport = false;
  private charPos = new THREE.Vector3(0, 0.06, 4.2);
  private heading: TownHeading = 0;
  private targetYaw = Math.PI;
  private currentYaw = Math.PI;
  private walk: { fx: number; fz: number; tx: number; tz: number; t: number; dur: number } | null = null;
  private walkPhase = 0;
  private postman!: PersonRig;
  private resident!: PersonRig;
  private residentBubble!: THREE.Sprite;
  private dirRoot!: THREE.Group;
  private dirMarkers: DirMarkerRef[] = [];
  private destMarker!: THREE.Group;
  private destEnvelope!: THREE.Sprite;
  private destBeam!: THREE.Mesh;
  private destPin!: THREE.Sprite;
  private deliveryTag!: THREE.Sprite;
  private destAnchor = new THREE.Vector3(0, 4.95, 0.95);
  private destTopY = 4.95;
  private camPos = new THREE.Vector3(0, 13, 14);
  private camLook = new THREE.Vector3(0, 0.7, 3.45);
  private camGoalPos = new THREE.Vector3();
  private camGoalLook = new THREE.Vector3();
  private askButtons: HTMLButtonElement[] = [];
  private dirButtons: HTMLButtonElement[] = [];
  private replyButtons: HTMLButtonElement[] = [];
  private treeBobs: { obj: THREE.Object3D; ph: number }[] = [];
  private lampGlows: { mesh: THREE.Mesh; ph: number }[] = [];
  private ui!: {
    round: HTMLElement;
    dest: HTMLElement;
    body: HTMLElement;
    feedback: HTMLElement;
    speak: HTMLButtonElement;
  };

  constructor(ctx: GameContext) {
    super(ctx);
    const { scene, camera } = createGameScene(ctx.stage, {
      cameraPos: [0, 13.0, 14.0],
      lookAt: [0, 0.7, 3.4],
      fov: 42,
      skyTop: "#84cbd9",
      skyBottom: "#fbe8c8",
    });
    this.scene = scene;
    this.camera = camera;
    this.rounds = E03_ROUNDS[missionIndex(ctx.mission.id)] ?? E03_ROUNDS[0]!;
  }

  start(): void {
    this.buildTown();
    this.mountPanel();
    this.installPicker();
    this.interactives = [this.resident.group, this.dirRoot];
    this.layoutScene();
    this.watchLayout();
    this.startRound();
  }

  onResize(): void {
    this.layoutScene();
  }

  /* ------------------------------ panel ------------------------------ */

  private mountPanel(): void {
    this.ctx.root.innerHTML =
      `<style>${PANEL_CSS}</style>` +
      `<div class="eng-game eng-e03">
        <div class="eng-head">
          <span class="eng-chip" data-el="round"></span>
          <span class="eng-dest" data-el="dest"></span>
          <span class="eng-spacer"></span>
          <button type="button" class="eng-btn speaker small" data-el="speak">🔊 再听一遍</button>
        </div>
        <div data-el="body"></div>
        <div class="eng-feedback" data-el="feedback" role="status" aria-live="polite"></div>
      </div>`;
    const q = <T extends HTMLElement>(name: string): T => this.ctx.root.querySelector<T>(`[data-el="${name}"]`)!;
    this.ui = {
      round: q("round"),
      dest: q("dest"),
      body: q("body"),
      feedback: q("feedback"),
      speak: q("speak"),
    };
    this.ui.speak.addEventListener("click", () => this.replayAudio());
  }

  private say(text: string, tone: "good" | "bad" | "info" = "info"): void {
    this.ui.feedback.textContent = text;
    this.ui.feedback.className = `eng-feedback ${tone}`;
  }

  private setDestChip(round: TownRound): void {
    this.ui.dest.innerHTML = `<span class="em" aria-hidden="true">${round.destEmoji}</span> 目的地：${esc(round.destEn)} ${esc(round.destZh)}`;
  }

  private clearHintDom(): void {
    this.askButtons.forEach((b) => b.classList.remove("is-hint"));
    this.replyButtons.forEach((b) => b.classList.remove("is-hint"));
    this.dirButtons.forEach((b) => b.classList.remove("is-hint"));
    for (const m of this.dirMarkers) {
      m.hint = false;
      m.glow.visible = false;
      m.glowMat.opacity = 0;
    }
  }

  private replayAudio(): void {
    const round = this.round;
    if (!round) return;
    this.ctx.sfx("tap");
    if (this.phase === "ask") {
      this.say("选好礼貌的问句后，就能听到路线啦。也可以点居民听一听。", "info");
      return;
    }
    if (this.phase === "route") {
      this.ctx.speak(round.routeEn, "en-US");
      return;
    }
    this.ctx.speak(round.arrivalEn, "en-US");
  }

  /* ------------------------------ rounds ------------------------------ */

  private startRound(): void {
    if (this.roundIndex >= this.rounds.length) return;
    this.round = this.rounds[this.roundIndex]!;
    const round = this.round;
    this.phase = "ask";
    this.legIndex = 0;
    this.locked = false;
    this.recorded = false;
    this.roundErrors = 0;
    this.roundHintUsed = false;
    this.errorTags.clear();
    this.walk = null;
    this.walkPhase = 0;
    this.heading = 0;
    this.charPos.set(0, 0.06, 4.2);
    this.targetYaw = yawForHeading(0);
    this.currentYaw = this.targetYaw;
    this.postman.group.position.copy(this.charPos);
    this.postman.group.rotation.y = this.currentYaw;
    swingLegs(this.postman, 0, false, 1);
    this.hideDirMarkers();
    this.clearHintDom();
    this.deliveryTag.visible = false;
    this.residentBubble.visible = true;
    this.setDestinationMarker(round);
    this.ui.round.textContent = `第 ${this.roundIndex + 1} / ${this.rounds.length} 轮`;
    this.setDestChip(round);
    this.renderAsk();
    this.say("先选一句礼貌的问句；点一点居民可以听他说英语。", "info");
    this.updateFollowCamera(0, true);
    this.refreshViewportSoon();
  }

  private nextRound(): void {
    if (this.disposed) return;
    this.autoSupport = this.roundErrors > 0 || this.roundHintUsed;
    if (this.roundIndex + 1 >= this.rounds.length) {
      this.ctx.finish();
      return;
    }
    this.roundIndex += 1;
    this.startRound();
  }

  private renderAsk(): void {
    const round = this.round;
    if (!round) return;
    const askHtml = round.ask
      .map(
        (o, i) =>
          `<button type="button" class="eng-btn eng-ask-opt" data-ask="${i}"><span class="eng-badge" aria-hidden="true">${"ABC"[i]}</span><span class="txt">${esc(o.text)}</span></button>`,
      )
      .join("");
    this.ui.body.innerHTML =
      `<div class="eng-prompt">你要把信送到 <span aria-hidden="true">${round.destEmoji}</span> <b>${esc(round.destEn)}</b>（${esc(round.destZh)}）。先向居民问路：选一句礼貌、地点正确的问句。</div>` +
      `<div class="eng-ask" role="group" aria-label="选择问路问句">${askHtml}</div>` +
      (this.autoSupport ? `<div class="eng-fallback" style="margin-top:6px">小提示：礼貌问路 = <b>Excuse me</b> + <b>where is the ...?</b>，还要说对地点。</div>` : "");
    this.dirButtons = [];
    this.replyButtons = [];
    this.askButtons = Array.from(this.ui.body.querySelectorAll<HTMLButtonElement>("[data-ask]"));
    this.askButtons.forEach((btn) => btn.addEventListener("click", () => this.chooseAsk(Number(btn.dataset.ask))));
    this.refreshViewportSoon();
  }

  private chooseAsk(i: number): void {
    const round = this.round;
    if (!round || this.phase !== "ask" || this.locked) return;
    const opt = round.ask[i];
    if (!opt) return;
    if (opt.ok) {
      this.locked = true;
      this.clearHintDom();
      this.askButtons[i]?.classList.add("is-right");
      this.ctx.sfx("success");
      this.say("问得真有礼貌！居民听懂了，正在为你指路…", "good");
      this.after(260, () => {
        if (this.disposed || this.phase !== "ask") return;
        this.beginRoute();
      });
      return;
    }
    this.roundErrors += 1;
    this.errorTags.add(opt.kind === "rude" ? "问句不够礼貌" : "问句地点不匹配");
    this.locked = true;
    this.ctx.sfx("retry");
    const btn = this.askButtons[i];
    btn?.classList.add("is-wrong");
    if (opt.kind === "rude") {
      this.say("问路时先礼貌地说 Excuse me，再用完整的问句。再选一句试试。", "bad");
      this.ctx.feedback("问路要先有礼貌哦。", "info");
    } else {
      this.say(`你想去的是 ${round.destZh}（${round.destEn}）。看看问句里的地点对不对？`, "bad");
      this.ctx.feedback("再核对一下目的地。", "info");
    }
    this.after(500, () => {
      btn?.classList.remove("is-wrong");
      if (this.disposed || this.phase !== "ask") return;
      this.locked = false;
    });
  }

  private beginRoute(): void {
    const round = this.round;
    if (!round) return;
    this.phase = "route";
    this.legIndex = 0;
    this.locked = false;
    this.clearHintDom();
    this.residentBubble.visible = false;
    this.renderRoute();
    this.showDirMarkers();
    this.say("听一听路线，在路口选对方向；点 3D 路牌或下面的按钮都可以。", "info");
    this.ctx.speak(round.routeEn, "en-US");
    this.refreshViewportSoon();
  }

  private renderRoute(): void {
    const round = this.round;
    if (!round) return;
    const leg = round.legs[Math.min(this.legIndex, round.legs.length - 1)];
    const currentStep = leg ? leg.step : 0;
    const stepsHtml = round.steps
      .map((st, i) => {
        const state = i < currentStep ? "is-done" : i === currentStep ? "is-current" : "";
        const badge = i < currentStep ? "✓" : String(i + 1);
        return `<span class="eng-step ${state}"><span class="num">${badge}</span><span>${esc(st.en)}</span></span>`;
      })
      .join("");
    const dirsHtml = TOWN_DIRS.map(
      (d) =>
        `<button type="button" class="eng-btn eng-dir" data-dir="${d}" aria-label="${DIR_ZH[d]}，${DIR_EN[d]}"><span class="arw" aria-hidden="true">${DIR_ARROW[d]}</span><span class="zh">${DIR_ZH[d]}</span><span class="en">${DIR_EN[d]}</span></button>`,
    ).join("");
    this.ui.body.innerHTML =
      `<div class="eng-route">` +
      `<div class="eng-route-en">“${esc(round.routeEn)}”</div>` +
      `<div class="eng-route-zh">${esc(round.routeZh)}</div>` +
      `<div class="eng-steps" aria-label="路线步骤">${stepsHtml}</div>` +
      `</div>` +
      `<div class="eng-prompt" style="margin-top:6px;font-size:14px">在路口选对方向，让邮差沿着路走到目的地。</div>` +
      `<div class="eng-dirs" role="group" aria-label="选择方向">${dirsHtml}</div>` +
      (this.autoSupport ? `<div class="eng-fallback" style="margin-top:6px">小提示：先找路线里的地标，再想想要 left、right 还是 go straight。</div>` : "");
    this.askButtons = [];
    this.replyButtons = [];
    this.dirButtons = Array.from(this.ui.body.querySelectorAll<HTMLButtonElement>("[data-dir]"));
    this.dirButtons.forEach((btn) => btn.addEventListener("click", () => this.chooseDirection(btn.dataset.dir as TownDir)));
    this.refreshViewportSoon();
  }

  private chooseDirection(dir: TownDir): void {
    const round = this.round;
    if (!round || this.phase !== "route" || this.locked || this.walk) return;
    const leg = round.legs[this.legIndex];
    if (!leg) return;
    if (dir === leg.dir) this.startWalk(leg);
    else this.onWrongDirection(dir);
  }

  private startWalk(leg: TownLeg): void {
    const node = TOWN_NODES[leg.to];
    if (!node) return;
    this.locked = true;
    this.clearHintDom();
    this.heading = headingAfter(this.heading, leg.dir);
    this.targetYaw = yawForHeading(this.heading);
    const fx = this.charPos.x;
    const fz = this.charPos.z;
    const dist = Math.hypot(node[0] - fx, node[1] - fz);
    this.walk = { fx, fz, tx: node[0], tz: node[1], t: 0, dur: clamp(dist / 3.0, 0.6, 1.5) };
    this.walkPhase = 0;
    this.hideDirMarkers();
    this.dirButtons.forEach((b) => {
      b.disabled = true;
    });
    this.ctx.sfx("whoosh");
    this.say("邮差出发啦！", "info");
  }

  private finishWalk(): void {
    const w = this.walk;
    if (!w) return;
    this.walk = null;
    this.walkPhase = 0;
    this.charPos.set(w.tx, 0.06, w.tz);
    const round = this.round;
    if (!round) return;
    this.legIndex += 1;
    if (this.legIndex >= round.legs.length) {
      this.onArrival();
      return;
    }
    this.locked = false;
    this.clearHintDom();
    this.renderRoute();
    this.showDirMarkers();
    this.say("到了路口。看看路线，再选下一步的方向。", "info");
  }

  private onWrongDirection(dir: TownDir): void {
    const round = this.round;
    if (!round) return;
    this.roundErrors += 1;
    this.errorTags.add("方向判断错误");
    this.locked = true;
    this.ctx.sfx("retry");
    const wrongHeading = headingAfter(this.heading, dir);
    this.targetYaw = yawForHeading(wrongHeading);
    const marker = this.dirMarkers.find((m) => m.dir === dir);
    if (marker) {
      marker.flash = 0.6;
      marker.root.scale.setScalar(1.08);
    }
    const btn = this.dirButtons.find((b) => b.dataset.dir === dir);
    btn?.classList.add("is-wrong");
    this.say("这个方向不对哦。再听一遍路线，注意地标和 left / right。", "bad");
    this.ctx.feedback("方向不对，再听一遍路线。", "info");
    this.after(430, () => {
      if (this.disposed) return;
      this.targetYaw = yawForHeading(this.heading);
      this.ctx.speak(round.routeEn, "en-US");
    });
    this.after(820, () => {
      btn?.classList.remove("is-wrong");
      if (this.disposed || this.phase !== "route") return;
      this.locked = false;
      this.dirButtons.forEach((b) => {
        b.disabled = false;
      });
    });
  }

  private onArrival(): void {
    const round = this.round;
    if (!round) return;
    this.phase = "arrive";
    this.walk = null;
    this.heading = round.endFace;
    this.targetYaw = yawForHeading(this.heading);
    this.locked = false;
    this.hideDirMarkers();
    this.residentBubble.visible = false;
    this.destMarker.visible = false;
    const m = TOWN_MARKERS[round.destKey] ?? TOWN_MARKERS.bakery!;
    this.deliveryTag.position.set(m[0], m[1] + 0.95, m[2] + 0.3);
    this.deliveryTag.visible = true;
    this.ctx.sfx("success");
    this.ctx.feedback("信送到啦！", "good");
    this.burst(new THREE.Vector3(m[0], m[1] + 0.2, m[2] + 0.2), { count: 24, speed: 3.0, up: 2.4 });
    this.renderArrive();
    this.say("送到啦！读一读居民的话，选一句合适的回应。", "good");
    this.ctx.speak(round.arrivalEn, "en-US");
    this.refreshViewportSoon();
  }

  private renderArrive(): void {
    const round = this.round;
    if (!round) return;
    const repliesHtml = round.replies
      .map(
        (o, i) =>
          `<button type="button" class="eng-btn eng-reply-opt" data-reply="${i}"><span class="eng-badge" aria-hidden="true">${"ABC"[i]}</span><span class="txt">${esc(o.text)}</span></button>`,
      )
      .join("");
    this.ui.body.innerHTML =
      `<div class="eng-arrival">` +
      `<div class="eng-arrival-en">“${esc(round.arrivalEn)}”</div>` +
      `<div class="eng-arrival-zh">${esc(round.arrivalZh)}</div>` +
      `</div>` +
      `<div class="eng-reply-title">${esc(round.replyTitle)}</div>` +
      `<div class="eng-reply" role="group" aria-label="选择回应">${repliesHtml}</div>`;
    this.askButtons = [];
    this.dirButtons = [];
    this.replyButtons = Array.from(this.ui.body.querySelectorAll<HTMLButtonElement>("[data-reply]"));
    this.replyButtons.forEach((btn) => btn.addEventListener("click", () => this.chooseReply(Number(btn.dataset.reply))));
    this.refreshViewportSoon();
  }

  private chooseReply(i: number): void {
    const round = this.round;
    if (!round || this.phase !== "arrive" || this.locked) return;
    const opt = round.replies[i];
    if (!opt) return;
    if (opt.ok) {
      this.onReplyCorrect();
      return;
    }
    this.roundErrors += 1;
    this.errorTags.add(round.replyKind === "directions" ? "指路表达错误" : "回应不恰当");
    this.locked = true;
    this.ctx.sfx("retry");
    const btn = this.replyButtons[i];
    btn?.classList.add("is-wrong");
    this.say(opt.why ? `${opt.why} 再选一选。` : "再读一读居民的话，选一句最自然、最礼貌的回答。", "bad");
    this.ctx.feedback(round.replyKind === "directions" ? "再想一想，哪条路线能到公园？" : "再想一想，哪一句回应最合适？", "info");
    this.after(560, () => {
      btn?.classList.remove("is-wrong");
      if (this.disposed || this.phase !== "arrive") return;
      this.locked = false;
    });
  }

  private onReplyCorrect(): void {
    const round = this.round;
    if (!round || this.recorded) return;
    this.locked = true;
    this.phase = "done";
    this.recorded = true;
    this.clearHintDom();
    this.ctx.sfx("success");
    this.ctx.feedback("任务完成，信送到啦！", "good");
    const ok = round.replies.find((o) => o.ok);
    if (round.replyKind === "directions") {
      this.say("指路成功！客人说：Thank you! 你回答：You're welcome!", "good");
      this.ctx.speak("Thank you! You're welcome!", "en-US");
    } else {
      this.say(`回答得真好：“${ok?.text ?? "You're welcome!"}”`, "good");
      this.ctx.speak(ok?.text ?? "You're welcome!", "en-US");
    }
    this.renderDone();
    this.burst(new THREE.Vector3(this.charPos.x, 2.3, this.charPos.z), { count: 26, speed: 3.2, up: 2.6 });
    const errors = this.roundErrors;
    const tags = errors > 0 ? Array.from(this.errorTags) : undefined;
    this.ctx.recordEvidence(errors === 0 ? "independent" : "corrected", { errors, tags });
    this.after(1220, () => this.nextRound());
    this.refreshViewportSoon();
  }

  private renderDone(): void {
    const round = this.round;
    if (!round) return;
    const ok = round.replies.find((o) => o.ok);
    this.ui.body.innerHTML =
      `<div class="eng-arrival">` +
      `<div class="eng-arrival-en">${round.replyKind === "directions" ? "✓ Great! You showed the way." : "✓ Delivered! 信送到了！"}</div>` +
      `<div class="eng-arrival-zh">${
        round.replyKind === "directions"
          ? "客人说：Thank you! 你回答：You're welcome!"
          : `你回答：“${esc(ok?.text ?? "")}” —— 礼貌又自然！`
      }</div>` +
      `</div>`;
    this.askButtons = [];
    this.dirButtons = [];
    this.replyButtons = [];
  }

  requestHint(level: HintLevel): string {
    const round = this.round;
    if (!round) return "先看看题目，再选一选。";
    this.roundHintUsed = true;
    if (this.phase === "ask") {
      if (level === 1) return `目的地是 ${round.destEn}（${round.destZh}）。礼貌的问句要先说 Excuse me，再说 where is the ...。`;
      if (level === 2) return "先排除地点不对的选项，再找一句有 Excuse me、句子完整的问句。";
      const idx = round.ask.findIndex((o) => o.ok);
      this.askButtons[idx]?.classList.add("is-hint");
      return `正确的问句是：Excuse me, where is the ${round.destEn}? 点它来问路。`;
    }
    if (this.phase === "route") {
      const leg = round.legs[Math.min(this.legIndex, round.legs.length - 1)];
      if (!leg) return "看看路线，再选方向。";
      const step = round.steps[leg.step];
      if (level === 1) {
        this.ctx.speak(round.routeEn, "en-US");
        const landmark = this.stepLandmark(round, leg);
        return `再听一遍路线。先看这一小段：“${step?.en ?? ""}”。注意地标 ${landmark}。`;
      }
      if (level === 2) return `你现在面向${HEADING_ZH[this.heading]}。这一小段的意思是：${step?.zh ?? ""}（${step?.en ?? ""}）。`;
      for (const m of this.dirMarkers) {
        if (m.dir === leg.dir) {
          m.hint = true;
          m.glow.visible = true;
        }
      }
      this.dirButtons.find((b) => b.dataset.dir === leg.dir)?.classList.add("is-hint");
      return `这一小段要${DIR_ZH[leg.dir]}（${DIR_EN[leg.dir]}）。点发光的 3D 路牌，或点下面的“${DIR_ZH[leg.dir]}”按钮。`;
    }
    if (this.phase === "arrive") {
      if (level === 1) {
        this.ctx.speak(round.arrivalEn, "en-US");
        return "再听一听居民的话，再想想怎样礼貌回应。";
      }
      if (level === 2) {
        return round.replyKind === "directions"
          ? "指路时先说沿着哪条街走（North Street），再说它旁边是什么地方。"
          : "别人向你道谢或发出邀请时，选一句最自然、最礼貌的回答。";
      }
      const idx = round.replies.findIndex((o) => o.ok);
      this.replyButtons[idx]?.classList.add("is-hint");
      return `正确的回答是：${round.replies[idx]?.text ?? ""}`;
    }
    return "这一轮已经完成啦。";
  }

  private stepLandmark(round: TownRound, leg: TownLeg): string {
    const step = round.steps[leg.step];
    const names = ["town gate", "post office", "library", "bakery", "cafe", "school", "museum", "hospital", "park"];
    if (step) {
      const lower = step.en.toLowerCase();
      let best = "";
      let bestAt = -1;
      for (const name of names) {
        const at = lower.lastIndexOf(name);
        if (at > bestAt) {
          best = name;
          bestAt = at;
        }
      }
      if (best) return best;
    }
    return TOWN_LANDMARK[leg.to] ?? "the next landmark";
  }

  private onResidentPick(): void {
    if (this.locked || !this.round) return;
    this.ctx.sfx("tap");
    if (this.phase === "ask") {
      this.ctx.speak("Hello! Where do you want to go?", "en-US");
      this.say("居民在问你要去哪里。选一句礼貌的问句问路吧。", "info");
      return;
    }
    if (this.phase === "route") {
      this.ctx.speak(this.round.routeEn, "en-US");
      return;
    }
    if (this.phase === "arrive") {
      this.ctx.speak(this.round.arrivalEn, "en-US");
    }
  }

  /* ------------------------------ 3D town ------------------------------ */

  private buildTown(): void {
    const s = this.scene;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), standard("#a5cf88", 1));
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.04, -4);
    grass.receiveShadow = true;
    s.add(grass);
    const paveMat = standard("#f1e8d6", 0.98);
    const roadMat = standard("#c9c2b3", 0.98);
    for (const z of [4.2, 0, -4.2]) {
      const pv = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.03, 2.34), paveMat);
      pv.position.set(0, 0.015, z);
      pv.receiveShadow = true;
      s.add(pv);
      const rd = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.04, 1.7), roadMat);
      rd.position.set(0, 0.03, z);
      rd.receiveShadow = true;
      s.add(rd);
    }
    for (const x of [-3.3, 0, 3.3]) {
      const pv = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.03, 9.2), paveMat);
      pv.position.set(x, 0.016, 0);
      pv.receiveShadow = true;
      s.add(pv);
      const rd = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 8.8), roadMat);
      rd.position.set(x, 0.031, 0);
      rd.receiveShadow = true;
      s.add(rd);
    }
    const pvGate = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.03, 2.6), paveMat);
    pvGate.position.set(0, 0.017, 5.45);
    pvGate.receiveShadow = true;
    s.add(pvGate);
    const rdGate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 2.2), roadMat);
    rdGate.position.set(0, 0.032, 5.5);
    rdGate.receiveShadow = true;
    s.add(rdGate);
    // dashed centre lines
    const dashMat = new THREE.MeshBasicMaterial({ color: "#fbf5e6" });
    for (const z of [4.2, 0, -4.2]) {
      for (const x of [-2.25, -1.05, 1.05, 2.25]) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.012, 0.085), dashMat);
        dash.position.set(x, 0.062, z);
        s.add(dash);
      }
    }
    for (const x of [-3.3, 0, 3.3]) {
      for (const z of [-3.1, -1.9, 1.9, 3.1]) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.38), dashMat);
        dash.position.set(x, 0.062, z);
        s.add(dash);
      }
    }
    // street names painted on the roads
    this.addRoadName("SOUTH STREET", -1.65, 4.2);
    this.addRoadName("SOUTH STREET", 1.65, 4.2);
    this.addRoadName("MARKET STREET", -1.65, 0);
    this.addRoadName("MARKET STREET", 1.65, 0);
    this.addRoadName("NORTH STREET", -1.65, -4.2);
    this.addRoadName("NORTH STREET", 1.65, -4.2);
    this.addRoadName("TOWN GATE", 0, 5.92);
    // standing street signs
    this.addStreetSign("North Street", 2.4, -4.95);
    // landmarks
    this.addBuilding({
      x: -1.65,
      z: -2.05,
      w: 1.95,
      d: 1.7,
      h: 2.35,
      wall: "#eef3f8",
      roof: "#3f87bc",
      rot: 0.12,
      sign: "📚 Library",
      signBg: "#eaf4fb",
      signBorder: "#3f87bc",
      door: "#3f6f96",
      columns: true,
    });
    this.addBuilding({
      x: -5.65,
      z: 2.95,
      w: 1.9,
      d: 1.7,
      h: 2.25,
      wall: "#f0d38a",
      roof: "#c96f4f",
      rot: 1.3,
      sign: "🏫 School",
      signBg: "#fff7dc",
      signBorder: "#d99a26",
      door: "#8a5a36",
      flag: "#e8794a",
    });
    this.addBuilding({
      x: -5.65,
      z: 0.95,
      w: 1.9,
      d: 1.7,
      h: 2.05,
      wall: "#e8b88f",
      roof: "#7a5a45",
      rot: 1.3,
      sign: "☕ Cafe",
      signBg: "#f8efe4",
      signBorder: "#a9713f",
      door: "#7a4e2f",
      awning: ["#f7ead2", "#a9713f"],
    });
    this.addBuilding({
      x: 5.65,
      z: 2.95,
      w: 1.9,
      d: 1.7,
      h: 2.25,
      wall: "#f2e3cf",
      roof: "#3f87bc",
      rot: -1.3,
      sign: "📮 Post Office",
      signBg: "#fdeaea",
      signBorder: "#c94f4f",
      door: "#8a3f3f",
      mailbox: true,
    });
    this.addBuilding({
      x: 5.65,
      z: 0.95,
      w: 1.9,
      d: 1.7,
      h: 2.05,
      wall: "#f7d9b0",
      roof: "#e8794a",
      rot: -1.3,
      sign: "🥖 Bakery",
      signBg: "#fff2df",
      signBorder: "#e8794a",
      door: "#8a5a36",
      awning: ["#fff2df", "#e8794a"],
    });
    this.addBuilding({
      x: -3.9,
      z: -6.1,
      w: 2.2,
      d: 1.7,
      h: 2.15,
      wall: "#e6def5",
      roof: "#7b68c9",
      rot: 0,
      sign: "🏛️ Museum",
      signBg: "#f1ecfc",
      signBorder: "#7b68c9",
      door: "#6a58b5",
      columns: true,
    });
    this.addBuilding({
      x: 0,
      z: -6.15,
      w: 2.2,
      d: 1.7,
      h: 2.4,
      wall: "#f6f3ec",
      roof: "#d05a5a",
      rot: 0,
      sign: "🏥 Hospital",
      signBg: "#fdeeee",
      signBorder: "#d05a5a",
      door: "#8a3f3f",
      cross: true,
    });
    this.buildPark();
    this.buildGate();
    // greenery in the small blocks
    this.addTree(-1.65, 1.72, 0.52, 2);
    this.addTree(1.65, 1.72, 0.5, 0);
    this.addTree(1.65, -1.72, 0.52, 1);
    this.addLamp(-1.72, 2.72);
    this.addLamp(1.72, 2.72);
    this.addLamp(1.72, -2.72);
    for (const [fx, fz, col] of [
      [-1.65, 2.55, "#ffd166"],
      [1.65, 2.55, "#ff9fb0"],
      [1.65, -2.55, "#ffffff"],
      [-2.35, 1.35, "#c7b8ff"],
      [2.35, 3.5, "#ffd166"],
    ] as [number, number, string][]) {
      const fl = makeFlowerPatch(col, 5);
      fl.position.set(fx, 0.02, fz);
      fl.scale.setScalar(0.9);
      s.add(fl);
    }
    // trees further out for a leafy town edge
    const outerTrees: [number, number, number, number][] = [
      [-7.8, 4.7, 0.95, 0],
      [7.8, 4.7, 0.9, 1],
      [-7.7, -1.2, 0.95, 2],
      [7.7, -1.2, 0.9, 0],
      [-7.8, -7.6, 1.1, 1],
      [7.9, -7.9, 1.05, 2],
      [-2.8, -8.8, 1.0, 0],
      [2.8, -8.8, 1.0, 1],
      [-10.2, 2.6, 1.15, 2],
      [10.2, 2.4, 1.1, 0],
    ];
    for (const [x, z, sc, tone] of outerTrees) this.addTree(x, z, sc, tone);
    // background houses
    this.addBackdropHouse(-8.5, 1.8, 2.4, 2.2, 2.0, "#f2d9b8", "#c96f4f", 0.1);
    this.addBackdropHouse(8.5, 1.8, 2.4, 2.2, 2.0, "#e9dcc4", "#7a9f8f", -0.1);
    this.addBackdropHouse(-8.5, -3.4, 2.2, 2.0, 1.85, "#f0c9a8", "#b77a4a", 0.12);
    this.addBackdropHouse(8.5, -3.4, 2.2, 2.0, 1.85, "#f3d7b5", "#c96f4f", -0.12);
    // rolling hills behind town
    const hillCols = ["#79bf9b", "#65b18f", "#86c8a5", "#5fa98c"];
    const hills: [number, number, number, number][] = [
      [0, -23, 13, 6.0],
      [-17, -19, 9.5, 4.6],
      [17, -19, 9.5, 4.6],
      [-24, -9, 8, 3.8],
      [24, -9, 8, 3.8],
    ];
    hills.forEach(([x, z, r, h], i) => {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), standard(hillCols[i % hillCols.length]!, 1, true));
      hill.position.set(x, -r + h, z);
      hill.scale.set(1, 1, 0.82);
      s.add(hill);
    });
    this.buildPostman();
    this.buildResident();
    this.buildDirMarkers();
    this.buildDestinationMarker();
  }

  private addRoadName(text: string, x: number, z: number): void {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 112;
    const c = cv.getContext("2d")!;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `800 62px ${UI_FONT}`;
    c.fillStyle = "rgba(23,59,55,.28)";
    c.fillText(text, 258, 60);
    c.fillStyle = "#fffdf2";
    c.fillText(text, 256, 57);
    const mat = new THREE.MeshBasicMaterial({ map: canvasTexture(cv), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.95 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.55), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.068, z);
    mesh.renderOrder = 1;
    this.scene.add(mesh);
  }

  private addStreetSign(text: string, x: number, z: number): void {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.0, 6), standard("#5b6b62", 0.9, true));
    post.position.y = 1.0;
    post.castShadow = true;
    g.add(post);
    const sign = makeLabel(text, {
      bg: "#2f6a5e",
      color: "#fffdf4",
      borderColor: "#fffdf4",
      borderWidth: 5,
      fontPx: 64,
      fontWeight: 800,
      paddingX: 22,
      paddingY: 12,
      height: 0.56,
    });
    sign.position.set(0, 2.22, 0);
    g.add(sign);
    g.position.set(x, 0.05, z);
    this.scene.add(g);
  }

  private addBuilding(o: {
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    wall: string;
    roof: string;
    rot?: number;
    sign: string;
    signBg: string;
    signBorder: string;
    door?: string;
    awning?: [string, string];
    columns?: boolean;
    cross?: boolean;
    flag?: string;
    mailbox?: boolean;
    roofH?: number;
  }): void {
    const g = new THREE.Group();
    const w = o.w;
    const d = o.d;
    const h = o.h;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), standard(o.wall, 0.95, true));
    wall.position.y = h / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, 0.2, d * 1.1), standard("#d9c9ad", 0.95, true));
    plinth.position.y = 0.1;
    plinth.receiveShadow = true;
    g.add(plinth);
    const roofH = o.roofH ?? 0.95;
    const roof = makeGableRoof(w * 1.1, d * 1.12, roofH, o.roof);
    roof.position.y = h;
    g.add(roof);
    const front = d / 2 + 0.02;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.74, 0.08), standard(o.door ?? "#7a4e2f", 0.88, true));
    door.position.set(0, 0.5, front + 0.02);
    door.castShadow = true;
    g.add(door);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), new THREE.MeshBasicMaterial({ color: "#ffd76a" }));
    knob.position.set(0.12, 0.52, front + 0.075);
    g.add(knob);
    for (const wx of [-w * 0.31, w * 0.31]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.36), new THREE.MeshBasicMaterial({ color: wx < 0 ? "#ffe6a0" : "#fff0bf" }));
      win.position.set(wx, h * 0.64, front + 0.02);
      g.add(win);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.03), standard("#8a5a36", 0.9));
      bar.position.set(wx, h * 0.64, front + 0.045);
      g.add(bar);
      const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.03), standard("#8a5a36", 0.9));
      bar2.position.set(wx, h * 0.64, front + 0.045);
      g.add(bar2);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.12), standard("#f8f1e4", 0.9));
      sill.position.set(wx, h * 0.64 - 0.24, front + 0.05);
      g.add(sill);
    }
    if (o.awning) {
      const aw = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.84, 0.075, 0.56),
        new THREE.MeshStandardMaterial({ map: makeStripeTexture(o.awning[0], o.awning[1], 8), roughness: 0.95 }),
      );
      aw.position.set(0, h * 0.5, front + 0.3);
      aw.rotation.x = 0.32;
      aw.castShadow = true;
      g.add(aw);
    }
    if (o.columns) {
      for (const cx of [-w * 0.4, -w * 0.18, w * 0.18, w * 0.4]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, h * 0.8, 8), standard("#fbf6ea", 0.9, true));
        col.position.set(cx, h * 0.44, front + 0.2);
        col.castShadow = true;
        g.add(col);
      }
      const steps = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.16, 0.62), standard("#e4d8c2", 0.95, true));
      steps.position.set(0, 0.08, front + 0.26);
      steps.receiveShadow = true;
      g.add(steps);
    }
    if (o.cross) {
      const red = new THREE.MeshBasicMaterial({ color: "#d9534f" });
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.15, 0.06), red);
      a.position.set(0, h * 0.82, front + 0.035);
      g.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.48, 0.06), red);
      b.position.set(0, h * 0.82, front + 0.035);
      g.add(b);
    }
    if (o.mailbox) {
      const box = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.56, 12), standard("#c94f4f", 0.6, true));
      box.position.set(w * 0.36, 0.44, front + 0.42);
      box.castShadow = true;
      g.add(box);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6), standard("#c94f4f", 0.6, true));
      top.position.set(w * 0.36, 0.72, front + 0.42);
      g.add(top);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.3, 6), standard("#5b5b5b", 0.9));
      post.position.set(w * 0.36, 0.15, front + 0.42);
      g.add(post);
    }
    if (o.flag) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 2.6, 6), standard("#f4efe2", 0.9));
      pole.position.set(-w * 0.6, h + 1.3, 0.0);
      g.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.4), new THREE.MeshBasicMaterial({ color: o.flag, side: THREE.DoubleSide }));
      flag.position.set(-w * 0.6 - 0.3, h + 2.2, 0.01);
      g.add(flag);
    }
    const sign = makeLabel(o.sign, {
      bg: o.signBg,
      color: "#243a36",
      borderColor: o.signBorder,
      borderWidth: 6,
      fontPx: 58,
      fontWeight: 800,
      paddingX: 26,
      paddingY: 14,
      height: 0.82,
    });
    sign.position.set(0, h + roofH + 0.62, 0.05);
    g.add(sign);
    g.position.set(o.x, 0, o.z);
    g.rotation.y = o.rot ?? 0;
    this.scene.add(g);
  }

  private buildPark(): void {
    const g = new THREE.Group();
    g.position.set(3.9, 0, -6.35);
    const lawn = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.42, 0.14, 18), standard("#8fcf7e", 1, true));
    lawn.position.y = 0.07;
    lawn.receiveShadow = true;
    g.add(lawn);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(0.46, 20), new THREE.MeshStandardMaterial({ color: "#67c4d8", roughness: 0.3 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(0.46, 0.15, 0.42);
    g.add(pond);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.4), standard("#f0dfb8", 1));
    path.rotation.x = -Math.PI / 2;
    path.position.set(-0.34, 0.145, 0.5);
    path.receiveShadow = true;
    g.add(path);
    for (const [x, z, sc] of [
      [-0.62, -0.42, 0.55],
      [0.62, -0.7, 0.48],
    ] as [number, number, number][]) {
      const t = makeTreeModel(sc, 2);
      t.position.set(x, 0.13, z);
      g.add(t);
    }
    const bench = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.2), standard("#b98551", 0.95, true));
    seat.position.y = 0.3;
    bench.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.05), standard("#b98551", 0.95, true));
    back.position.set(0, 0.43, -0.09);
    bench.add(back);
    for (const sx of [-0.2, 0.2]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.18), standard("#6f4a2e", 0.9));
      leg.position.set(sx, 0.15, 0);
      bench.add(leg);
    }
    bench.position.set(-0.42, 0.13, 0.22);
    bench.rotation.y = 0.5;
    g.add(bench);
    const fl = makeFlowerPatch("#ffd166", 6);
    fl.position.set(0.7, 0.13, 0.62);
    g.add(fl);
    const fl2 = makeFlowerPatch("#ff9fb0", 5);
    fl2.position.set(-0.75, 0.13, -0.72);
    g.add(fl2);
    const sign = makeLabel("🌳 PARK", {
      bg: "#e9f7e4",
      color: "#1f5a36",
      borderColor: "#3f8f5a",
      borderWidth: 6,
      fontPx: 60,
      fontWeight: 800,
      paddingX: 26,
      paddingY: 14,
      height: 0.78,
    });
    sign.position.set(0, 2.35, 0.3);
    g.add(sign);
    for (const sx of [-0.5, 0.5]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.7, 6), standard("#c9a36a", 0.95, true));
      post.position.set(sx, 0.98, 0.95);
      post.castShadow = true;
      g.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), standard("#3f8f5a", 0.9));
      cap.position.set(sx, 1.86, 0.95);
      g.add(cap);
    }
    this.scene.add(g);
  }

  private buildGate(): void {
    const g = new THREE.Group();
    g.position.set(0, 0, 5.55);
    const stone = standard("#d9cdb6", 0.95, true);
    const capMat = standard("#c9b89c", 0.95, true);
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0.16);
    flagShape.lineTo(0.42, -0.08);
    flagShape.lineTo(0, -0.32);
    flagShape.closePath();
    const flagGeo = new THREE.ShapeGeometry(flagShape);
    for (const sx of [-1.15, 1.15]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.25, 0.36), stone);
      pillar.position.set(sx, 1.125, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      g.add(pillar);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), capMat);
      cap.position.set(sx, 2.33, 0);
      cap.castShadow = true;
      g.add(cap);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 10, 8),
        new THREE.MeshStandardMaterial({ color: "#ffe3a0", emissive: "#ffab4a", emissiveIntensity: 0.85, roughness: 0.5 }),
      );
      lamp.position.set(sx, 2.54, 0.12);
      g.add(lamp);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 5), standard("#6f4a2e", 0.9));
      pole.position.set(sx, 3.05, 0);
      g.add(pole);
      const flag = new THREE.Mesh(flagGeo, new THREE.MeshBasicMaterial({ color: sx < 0 ? "#ef8a5f" : "#f6c96b", side: THREE.DoubleSide }));
      flag.position.set(sx, 3.2, 0.01);
      g.add(flag);
    }
    // A low garland between the pillars keeps the gate readable without
    // covering the postman or the direction signs in front of it.
    const garland = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.3, 6), standard("#e8b04a", 0.7));
    garland.rotation.z = Math.PI / 2;
    garland.position.set(0, 2.12, 0);
    g.add(garland);
    this.scene.add(g);
  }

  private addTree(x: number, z: number, scale: number, tone: number): void {
    const t = makeTreeModel(scale, tone);
    t.position.set(x, 0.02, z);
    this.scene.add(t);
    this.treeBobs.push({ obj: t, ph: x * 0.7 + z * 0.3 });
  }

  private addLamp(x: number, z: number): void {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 2.0, 6), standard("#4f5f58", 0.9, true));
    post.position.y = 1.0;
    post.castShadow = true;
    g.add(post);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.05), standard("#4f5f58", 0.9));
    arm.position.set(0.16, 2.0, 0);
    g.add(arm);
    const glowMat = new THREE.MeshStandardMaterial({ color: "#ffe3a0", emissive: "#ffab4a", emissiveIntensity: 0.85, roughness: 0.5 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), glowMat);
    bulb.position.set(0.34, 1.9, 0);
    g.add(bulb);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 8), standard("#4f5f58", 0.9, true));
    cap.position.set(0.34, 2.06, 0);
    g.add(cap);
    g.position.set(x, 0.05, z);
    this.scene.add(g);
    this.lampGlows.push({ mesh: bulb, ph: x * 0.6 + z * 0.4 });
  }

  private addBackdropHouse(x: number, z: number, w: number, d: number, h: number, wall: string, roofColor: string, rot: number): void {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), standard(wall, 0.95, true));
    box.position.y = h / 2;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
    const roof = makeGableRoof(w * 1.08, d * 1.12, 0.85, roofColor);
    roof.position.y = h;
    g.add(roof);
    for (const wx of [-w * 0.24, w * 0.24]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.4), new THREE.MeshBasicMaterial({ color: "#ffe6a0" }));
      win.position.set(wx, h * 0.62, d / 2 + 0.015);
      g.add(win);
    }
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    this.scene.add(g);
  }

  private buildPostman(): void {
    this.postman = makePerson({ body: "#3f6ea8", skin: "#f2c69a", accent: "#e8b04a", hat: "cap", bag: true, legs: "#3a4a5c" });
    this.postman.group.scale.setScalar(1.08);
    this.postman.group.position.set(this.charPos.x, 0.06, this.charPos.z);
    this.postman.group.rotation.y = this.currentYaw;
    this.scene.add(this.postman.group);
  }

  private buildResident(): void {
    this.resident = makePerson({ body: "#6f9f7a", skin: "#f4cfa6", accent: "#e8b04a", hat: "straw", legs: "#6f5a45" });
    this.resident.group.scale.setScalar(0.96);
    this.resident.group.position.set(2.3, 0.06, 5.15);
    this.resident.group.rotation.y = -1.95;
    this.scene.add(this.resident.group);
    const bubble = makeLabel("?", {
      bg: "#fff7e6",
      color: "#2f709e",
      borderColor: "#e8b04a",
      borderWidth: 6,
      fontPx: 100,
      fontWeight: 900,
      paddingX: 24,
      paddingY: 8,
      height: 0.72,
      depthTest: false,
    });
    bubble.position.set(0, 2.34, 0.1);
    this.resident.group.add(bubble);
    this.residentBubble = bubble;
    setPickable(this.resident.group, () => this.onResidentPick());
  }

  private buildDirMarkers(): void {
    const root = new THREE.Group();
    root.visible = false;
    this.scene.add(root);
    this.dirRoot = root;
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(-0.17, -0.62);
    arrowShape.lineTo(0.17, -0.62);
    arrowShape.lineTo(0.17, 0.05);
    arrowShape.lineTo(0.46, 0.05);
    arrowShape.lineTo(0, 0.72);
    arrowShape.lineTo(-0.46, 0.05);
    arrowShape.lineTo(-0.17, 0.05);
    arrowShape.closePath();
    const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 1 });
    const defs: Record<TownDir, { text: string; color: string; bg: string; border: string; ink: string }> = {
      left: { text: "Turn left\n左转", color: "#ef8a5f", bg: "#ffe4d8", border: "#ef8a5f", ink: "#7c3418" },
      straight: { text: "Go straight\n直行", color: "#2f9e8f", bg: "#d9f3ee", border: "#2f9e8f", ink: "#125a51" },
      right: { text: "Turn right\n右转", color: "#e8a83a", bg: "#fff0c9", border: "#e8a83a", ink: "#6e4a08" },
    };
    for (const dir of TOWN_DIRS) {
      const def = defs[dir];
      const marker = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.1, 24), standard("#fff6e2", 0.9, true));
      base.position.y = 0.07;
      base.castShadow = true;
      base.receiveShadow = true;
      marker.add(base);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.61, 36), new THREE.MeshBasicMaterial({ color: def.color, side: THREE.DoubleSide, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.125;
      marker.add(ring);
      const pivot = new THREE.Group();
      const arrow = new THREE.Mesh(
        arrowGeo,
        new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.6, metalness: 0.05, emissive: def.color, emissiveIntensity: 0.18 }),
      );
      arrow.rotation.x = -Math.PI / 2;
      arrow.scale.setScalar(0.78);
      arrow.castShadow = true;
      pivot.add(arrow);
      pivot.position.y = 0.13;
      marker.add(pivot);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.7, 6), standard("#7a4e2f", 0.95, true));
      post.position.set(0, 0.95, -0.34);
      marker.add(post);
      const label = makeLabel(def.text, {
        bg: def.bg,
        color: def.ink,
        borderColor: def.border,
        borderWidth: 6,
        fontPx: 62,
        fontWeight: 800,
        paddingX: 24,
        paddingY: 12,
        height: 0.92,
      });
      label.position.set(0, 2.12, -0.2);
      marker.add(label);
      const glowMat = new THREE.MeshBasicMaterial({ color: "#ffd35c", transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      const glow = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.9, 40), glowMat);
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.14;
      glow.visible = false;
      marker.add(glow);
      const hit = new THREE.Mesh(
        new THREE.CylinderGeometry(0.82, 0.82, 2.3, 10),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.position.y = 1.15;
      marker.add(hit);
      setPickable(marker, () => this.chooseDirection(dir));
      root.add(marker);
      this.dirMarkers.push({ dir, root: marker, arrowPivot: pivot, glow, glowMat, label, hint: false, flash: 0 });
    }
  }

  private buildDestinationMarker(): void {
    const g = new THREE.Group();
    const env = makeLabel("💌", { fontPx: 110, height: 1.0, depthTest: false });
    env.position.set(0, 4.95, 0);
    g.add(env);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.52, 2.6, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: "#ffe08a", transparent: true, opacity: 0.15, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
    );
    beam.position.set(0, 4.05, 0);
    g.add(beam);
    const pin = makeLabel("DELIVER", {
      bg: "#e8a83a",
      color: "#3a2808",
      borderColor: "#fff6dc",
      borderWidth: 5,
      fontPx: 56,
      fontWeight: 900,
      paddingX: 24,
      paddingY: 12,
      height: 0.52,
      depthTest: false,
    });
    pin.position.set(0, 5.77, 0);
    g.add(pin);
    g.visible = false;
    this.scene.add(g);
    this.destMarker = g;
    this.destEnvelope = env;
    this.destBeam = beam;
    this.destPin = pin;
    const tag = makeLabel("💌 Delivered!", {
      bg: "#2f8a5f",
      color: "#ffffff",
      borderColor: "#fff3c2",
      borderWidth: 5,
      fontPx: 62,
      fontWeight: 800,
      paddingX: 26,
      paddingY: 14,
      height: 0.66,
      depthTest: false,
    });
    tag.visible = false;
    this.scene.add(tag);
    this.deliveryTag = tag;
  }

  private setDestinationMarker(round: TownRound): void {
    const m = TOWN_MARKERS[round.destKey] ?? TOWN_MARKERS.bakery!;
    this.destTopY = m[1];
    this.destAnchor.set(m[0], m[1], m[2]);
    this.destMarker.position.set(m[0], 0, m[2]);
    this.destEnvelope.position.set(0, m[1], 0);
    this.destBeam.position.set(0, m[1] - 0.9, 0);
    this.destPin.position.set(0, m[1] + 0.82, 0);
    this.destMarker.visible = true;
  }

  private showDirMarkers(): void {
    const round = this.round;
    const leg = round?.legs[this.legIndex];
    if (!round || !leg || !this.dirRoot) return;
    for (const m of this.dirMarkers) {
      const h2 = headingAfter(this.heading, m.dir);
      const vec = HEAD_VEC[h2]!;
      m.root.position.set(this.charPos.x + vec[0] * 1.95, 0.05, this.charPos.z + vec[1] * 1.95);
      m.arrowPivot.rotation.y = Math.atan2(-vec[0], -vec[1]);
      m.root.visible = true;
      m.root.scale.setScalar(1);
      m.hint = false;
      m.flash = 0;
      m.glow.visible = false;
      m.glowMat.opacity = 0;
    }
    this.dirRoot.visible = true;
  }

  private hideDirMarkers(): void {
    if (this.dirRoot) this.dirRoot.visible = false;
    for (const m of this.dirMarkers) {
      m.hint = false;
      m.glow.visible = false;
      m.glowMat.opacity = 0;
    }
  }

  /* ------------------------------ camera / loop ------------------------------ */

  private layoutScene(): void {
    const w = this.ctx.stage.width;
    const h = Math.max(1, this.ctx.stage.height);
    const aspect = w / h;
    this.camera.aspect = aspect;
    const t = clamp((1.25 - aspect) / (1.25 - 0.46), 0, 1);
    this.camera.fov = 42 + 4 * t;
    this.camera.updateProjectionMatrix();
    this.updateFollowCamera(0, true);
    this.updateViewport();
  }

  private updateFollowCamera(dt: number, snap: boolean): void {
    const aspect = this.camera.aspect || 1;
    const t = clamp((1.25 - aspect) / (1.25 - 0.46), 0, 1);
    const offY = 13.0 + (22.0 - 13.0) * t;
    const offZ = 9.8 + (16.2 - 9.8) * t;
    let tx = this.charPos.x;
    let tz = this.charPos.z;
    if (this.phase !== "ask" && this.phase !== "route" && this.round?.overview) {
      tx = 0.25;
      tz = -4.4;
    }
    this.camGoalPos.set(tx, offY, tz + offZ);
    this.camGoalLook.set(tx, 0.7, tz - 0.75);
    if (snap || dt <= 0) {
      this.camPos.copy(this.camGoalPos);
      this.camLook.copy(this.camGoalLook);
    } else {
      this.camPos.x = damp(this.camPos.x, this.camGoalPos.x, 3.0, dt);
      this.camPos.y = damp(this.camPos.y, this.camGoalPos.y, 3.0, dt);
      this.camPos.z = damp(this.camPos.z, this.camGoalPos.z, 3.0, dt);
      this.camLook.x = damp(this.camLook.x, this.camGoalLook.x, 3.0, dt);
      this.camLook.y = damp(this.camLook.y, this.camGoalLook.y, 3.0, dt);
      this.camLook.z = damp(this.camLook.z, this.camGoalLook.z, 3.0, dt);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  update(dt: number, elapsed: number): void {
    if (this.disposed) return;
    const mt = this.motion;
    if (this.walk) {
      const w = this.walk;
      w.t += dt;
      const k = clamp(w.t / w.dur, 0, 1);
      const e = easeInOutQuad(k);
      this.charPos.x = w.fx + (w.tx - w.fx) * e;
      this.charPos.z = w.fz + (w.tz - w.fz) * e;
      this.walkPhase += dt;
      if (k >= 1) this.finishWalk();
    }
    this.currentYaw = dampAngle(this.currentYaw, this.targetYaw, 11, dt);
    if (this.postman) {
      this.postman.group.rotation.y = this.currentYaw;
      const bob = this.walk ? Math.abs(Math.sin(this.walkPhase * 10)) * 0.045 * mt : 0;
      this.postman.group.position.set(this.charPos.x, 0.06 + bob, this.charPos.z);
      swingLegs(this.postman, this.walkPhase, !!this.walk, mt);
      if (!this.walk) {
        this.postman.armL.rotation.x = 0;
        this.postman.armR.rotation.x = 0;
      }
      this.postman.head.position.y = 1.48 + Math.sin(elapsed * 1.6) * 0.018 * mt;
    }
    if (this.resident) {
      this.resident.head.position.y = 1.48 + Math.sin(elapsed * 1.4 + 1) * 0.02 * mt;
      this.resident.armR.rotation.z = 0.12 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed * 2.0)) * mt;
      if (this.residentBubble) {
        this.residentBubble.visible = this.phase === "ask";
        this.residentBubble.position.y = 2.34 + Math.sin(elapsed * 2.1) * 0.06 * mt;
      }
    }
    if (this.dirRoot && this.dirRoot.visible) {
      for (const dm of this.dirMarkers) {
        if (!dm.root.visible) continue;
        dm.glow.visible = dm.hint;
        if (dm.hint) {
          dm.glowMat.opacity = 0.52 + 0.32 * Math.sin(elapsed * 5);
          dm.glow.scale.setScalar(1 + 0.05 * Math.sin(elapsed * 5));
        }
        if (dm.flash > 0) {
          dm.flash = Math.max(0, dm.flash - dt);
          dm.root.scale.setScalar(1.08);
        } else if (dm.root.scale.x !== 1) {
          dm.root.scale.setScalar(1);
        }
        const off = dm.dir === "left" ? 0 : dm.dir === "straight" ? 1 : 2;
        dm.label.position.y = 2.12 + Math.sin(elapsed * 1.7 + off) * 0.045 * mt;
      }
    }
    if (this.destMarker && this.destMarker.visible) {
      this.destEnvelope.position.y = this.destTopY + 0.12 + Math.sin(elapsed * 2.2) * 0.12 * mt;
      this.destPin.position.y = this.destTopY + 0.82 + Math.sin(elapsed * 2.2 + 0.6) * 0.07 * mt;
      this.destBeam.scale.x = 1 + 0.12 * Math.sin(elapsed * 2.4) * mt;
      this.destBeam.scale.z = 1 + 0.12 * Math.sin(elapsed * 2.4) * mt;
      (this.destBeam.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.06 * (0.5 + 0.5 * Math.sin(elapsed * 2.4)) * mt;
    }
    if (this.deliveryTag && this.deliveryTag.visible) {
      (this.deliveryTag.material as THREE.SpriteMaterial).rotation = Math.sin(elapsed * 1.6) * 0.05 * mt;
    }
    for (const t of this.treeBobs) {
      t.obj.rotation.z = Math.sin(elapsed * 0.7 + t.ph) * 0.014 * mt;
    }
    for (const l of this.lampGlows) {
      (l.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.75 + 0.2 * Math.sin(elapsed * 3.2 + l.ph);
    }
    this.updateFollowCamera(dt, false);
    this.updateParticles(dt);
  }
}

/* ------------------------------ module export ----------------------------- */

export const modules: GameModule[] = [
  {
    templateId: "e01",
    missions: E01_MISSIONS,
    create(ctx: GameContext) {
      return new LetterEchoGame(ctx);
    },
  },
  {
    templateId: "e02",
    missions: E02_MISSIONS,
    create(ctx: GameContext) {
      return new WordMarketGame(ctx);
    },
  },
  {
    templateId: "e03",
    missions: E03_MISSIONS,
    create(ctx: GameContext) {
      return new TownDirectionsGame(ctx);
    },
  },
];
