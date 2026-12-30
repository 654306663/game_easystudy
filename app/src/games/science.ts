import * as THREE from "three";
import { TEMPLATES_BY_ID } from "../core/content";
import type { HintLevel, MissionDef } from "../core/types";
import {
  BaseGame,
  addClouds,
  addSoftShadow,
  clamp,
  createGameScene,
  damp,
  DEG,
  disposeThree,
  installTapPicker,
  makeLabel,
  setPickable,
  type GameContext,
  type GameModule,
} from "./kit";

/**
 * 星芽岛 · 科学 3D 玩法模块
 * ------------------------------------------------------------------
 *  s01 光影剧场  — 移动 3D 小灯，观察幕布上的影子大小与位置怎样变化
 *  s02 电路小屋  — 接通闭合回路、检测导体与绝缘体、按“定位→理由→修复”排查断路
 *  s03 生态补给站 — 按“谁被谁吃”连接食物链 / 食物网，推理种群数量变化
 *
 * 所有 3D 资源均为程序化生成的低多边形几何体与 Canvas 贴图，不加载外部资源。
 * 每个模板 3 关 × 3 轮；每轮只记录一次证据；DOM 面板提供与 3D 操作等价的点选步进。
 * ------------------------------------------------------------------
 */

// ===========================================================================
// Shared DOM styles (scoped under .sci-* so they never leak into other games)
// ===========================================================================

const SCI_CSS = `
.sci-panel{position:relative;width:min(900px,100%);margin:0 auto;padding:10px 14px 8px 18px;border-radius:18px;
  background:linear-gradient(180deg,rgba(255,251,242,.975),rgba(249,241,225,.975));border:1px solid rgba(255,255,255,.78);
  box-shadow:0 16px 44px rgba(2,14,18,.42);color:#173b37;
  font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC","Segoe UI",sans-serif;}
.sci-panel::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:5px;border-radius:4px;
  background:linear-gradient(180deg,var(--accent,#f2ae38),var(--accent2,#e07a2f));}
.sci-head{display:flex;gap:8px;align-items:flex-start;}
.sci-badge{flex:none;margin-top:1px;display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;
  font-size:11px;font-weight:800;letter-spacing:.02em;background:var(--accent-soft,#fff0cf);color:var(--accent-ink,#7a4a06);white-space:nowrap;}
.sci-panel .game-prompt{font-size:16px;font-weight:800;line-height:1.32;color:#173b37;}
.sci-panel .game-sub{font-size:12.5px;line-height:1.42;color:rgba(23,59,55,.72);margin-top:1px;}
.sci-body{margin-top:8px;display:flex;flex-direction:column;gap:7px;}
.sci-row{display:flex;flex-wrap:wrap;gap:7px;align-items:center;}
.sci-group{display:flex;flex-direction:column;gap:5px;}
.sci-row .game-btn,.sci-row .game-choice,.sci-group .game-choice{min-height:40px;padding:7px 12px;font-size:13.5px;}
.sci-panel .game-chip{background:rgba(23,59,55,.075);color:#2f514c;font-size:12px;padding:3px 9px;}
.sci-panel .game-chip.on{background:var(--accent-soft,#fff0cf);color:var(--accent-ink,#7a4a06);}
.sci-panel .game-choice{min-height:40px;padding:7px 12px;font-size:13.5px;border-radius:12px;font-weight:700;
  border:1px solid rgba(23,59,55,.18);background:#fffdf7;color:#173b37;}
.sci-panel .game-choice:hover{border-color:var(--accent,#f2ae38);}
.sci-panel .game-choice.is-selected,.sci-panel .game-choice.is-picked{background:var(--accent-soft,#fff0cf);border-color:var(--accent,#f2ae38);
  box-shadow:0 0 0 2px rgba(242,174,56,.22);}
.sci-panel .game-choice.is-right{background:#dff5e9;border-color:#1e7a66;box-shadow:0 0 0 2px rgba(47,158,132,.22);}
.sci-panel .game-choice.is-miss{background:#fbe9e2;border-color:#b85c3a;}
.sci-panel .game-btn{min-height:40px;padding:7px 12px;font-size:13.5px;border-radius:11px;}
.sci-panel .game-btn.gold{background:linear-gradient(180deg,#ffdc80,#f1ac36);color:#3b2604;border-color:#e3a235;}
.sci-panel .game-btn.primary{background:linear-gradient(180deg,#339f86,#1f7b67);color:#fff;border-color:#196655;}
.sci-panel .game-btn.dark{background:linear-gradient(180deg,#2a4542,#1c3230);color:#f8f1df;border-color:#152726;}
.sci-panel .game-btn.soft{background:#fff9ec;border-color:rgba(23,59,55,.16);color:#264843;}
.sci-panel .game-btn.on{background:var(--accent-soft,#fff0cf);border-color:var(--accent,#f2ae38);color:var(--accent-ink,#7a4a06);}
.sci-panel .game-btn:disabled{opacity:.42;box-shadow:none;}
.sci-panel .game-choice:disabled{opacity:.5;}
.sci-q{font-size:12.5px;font-weight:800;color:#3c554f;}
.sci-panel .game-feedback-line{margin-top:6px;min-height:17px;font-size:12.5px;line-height:1.4;color:rgba(23,59,55,.72);}
.sci-panel .game-feedback-line[data-tone="good"]{color:#116b55;font-weight:700;}
.sci-panel .game-feedback-line[data-tone="bad"]{color:#a0482c;font-weight:700;}
.sci-panel .game-feedback-line[data-tone="info"]{color:#3f5c57;}
.sci-steps{display:flex;flex-wrap:wrap;gap:5px;align-items:center;font-size:12.5px;font-weight:700;color:rgba(23,59,55,.6);}
.sci-steps .game-chip.is-done{background:#dff5e9;color:#0e6b54;}
.sci-steps .game-chip.is-current{background:var(--accent-soft,#fff0cf);color:var(--accent-ink,#7a4a06);}
.sci-steps .game-chip.is-todo{opacity:.62;}
.sci-steps .game-chip.is-err{background:#fbe9e2;color:#a0482c;}
.sci-arrow{color:rgba(23,59,55,.32);font-weight:800;}
.sci-note{font-size:12px;color:rgba(23,59,55,.64);line-height:1.4;}
.sci-none{display:none;}
.sci-matbtn{display:inline-flex;align-items:center;gap:6px;}
.sci-matbtn .dot{width:9px;height:9px;border-radius:50%;background:var(--accent,#f2ae38);flex:none;}
.sci-emoji{font-size:16px;line-height:1;}
.sci-cards{display:flex;flex-wrap:wrap;gap:7px;}
.sci-card-choice{flex:1 1 150px;min-width:130px;min-height:44px;text-align:left;border-radius:13px;border:1px solid rgba(23,59,55,.18);
  background:#fffdf7;padding:8px 11px;font:inherit;font-weight:700;font-size:13px;color:#173b37;cursor:pointer;line-height:1.35;}
.sci-card-choice .k{display:block;font-size:10.5px;font-weight:800;letter-spacing:.05em;color:rgba(23,59,55,.5);margin-bottom:2px;}
.sci-card-choice.is-selected{background:var(--accent-soft,#fff0cf);border-color:var(--accent,#f2ae38);box-shadow:0 0 0 2px rgba(242,174,56,.22);}
.sci-card-choice:disabled{opacity:.5;cursor:default;}
.sci-range{display:inline-flex;align-items:center;gap:3px;font-size:11.5px;color:rgba(23,59,55,.62);}
.sci-panel .sci-nudge{animation:sciNudge .36s ease 2;}
@keyframes sciNudge{0%,100%{transform:translateX(0);}25%{transform:translateX(-4px);}75%{transform:translateX(4px);}}
.sci-panel .sci-pop{animation:sciPop .32s ease;}
@keyframes sciPop{0%{transform:scale(.94);}60%{transform:scale(1.04);}100%{transform:scale(1);}}
@media (min-width:820px) and (min-height:600px){
  .sci-panel.sci-wide{display:grid;grid-template-columns:minmax(220px,.82fr) minmax(0,1.45fr);column-gap:18px;align-items:start;}
  .sci-wide>.sci-head{grid-column:1;grid-row:1;}
  .sci-wide>[data-ctl]{grid-column:2;grid-row:1;margin-top:0;}
  .sci-wide>[data-fb]{grid-column:1 / -1;grid-row:2;}
}
@media (max-height:600px){
  .sci-panel{padding:7px 10px 6px 14px;border-radius:14px;}
  .sci-panel .game-prompt{font-size:14px;}
  .sci-panel .game-sub{font-size:11.5px;}
  .sci-body{gap:5px;margin-top:5px;}
  .sci-row{gap:5px;}
  .sci-row .game-btn,.sci-row .game-choice,.sci-group .game-choice{min-height:34px;padding:4px 9px;font-size:12px;border-radius:10px;}
  .sci-panel .game-btn{min-height:34px;padding:4px 9px;font-size:12px;border-radius:10px;}
  .sci-panel .game-feedback-line{margin-top:3px;font-size:11.5px;min-height:14px;}
  .sci-badge{font-size:10px;padding:2px 6px;}
  .sci-card-choice{min-height:38px;padding:5px 8px;font-size:12px;min-width:110px;}
}
@media (max-width:560px){
  .sci-panel{padding:8px 10px 7px 14px;border-radius:14px;}
  .sci-panel .game-prompt{font-size:14px;}
  .sci-row .game-btn,.sci-row .game-choice,.sci-group .game-choice{min-height:38px;padding:5px 9px;font-size:12.5px;}
}
`;

// ===========================================================================
// Small shared helpers
// ===========================================================================

const PX_PER_UNIT = 1;
void PX_PER_UNIT;

function roundTo(value: number, digits = 3): number {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

function snapTo(value: number, origin: number, step: number): number {
  return origin + Math.round((value - origin) / step) * step;
}

/** Tagged template-free helper: compact createElement-like markup. */
function chip(label: string, cls = ""): string {
  return `<span class="game-chip ${cls}">${label}</span>`;
}

function makeGlowTexture(inner: string, mid: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.32, mid);
  grad.addColorStop(1, "rgba(255,210,130,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeRingTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.strokeStyle = color;
  g.lineWidth = 9;
  g.setLineDash([17, 11]);
  g.beginPath();
  g.arc(64, 64, 47, 0, Math.PI * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface StdOpts {
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  flat?: boolean;
  opacity?: number;
  transparent?: boolean;
  side?: THREE.Side;
  depthWrite?: boolean;
}

export interface CameraBandFit {
  /** Bounding size of the key 3D content in world units. */
  contentW: number;
  contentH: number;
  /** World point that should sit in the middle of the free band. */
  center: [number, number, number];
  /** Degrees; 0 looks from +z straight at the content. */
  azimuth?: number;
  elevation?: number;
  fov?: number;
  fillW?: number;
  fillH?: number;
}

/**
 * Frame the key 3D content inside the free band between the top HUD and the
 * bottom DOM panel. The panel height is measured live after every render, so
 * the same camera works on phones, tablets and desktops and follows panel
 * growth (e.g. a reason row appearing) instead of letting the panel cover the
 * objects children need to tap.
 */
function fitCameraBand(camera: THREE.PerspectiveCamera, root: HTMLElement, w: number, h: number, fit: CameraBandFit): void {
  if (w <= 0 || h <= 0) return;
  const topEl = document.querySelector<HTMLElement>(".game-top");
  const topRect = topEl ? topEl.getBoundingClientRect() : null;
  let topPx = topRect && topRect.height > 0 ? topRect.bottom + 6 : h * 0.09;
  if (!Number.isFinite(topPx) || topPx < 0 || topPx > h * 0.34) topPx = h * 0.09;
  const rootRect = root.getBoundingClientRect();
  let bottomPx = rootRect.height > 0 && rootRect.top > h * 0.24 ? rootRect.top - 8 : h - 8;
  if (bottomPx - topPx < h * 0.26) {
    topPx = Math.min(topPx, h * 0.08);
    bottomPx = Math.max(h * 0.56, bottomPx);
  }
  const freeH = Math.max(h * 0.26, bottomPx - topPx);
  const centerPx = (topPx + bottomPx) / 2;
  const ndcY = clamp(1 - (2 * centerPx) / h, -0.55, 0.82);
  const fov = fit.fov ?? 42;
  const tanHalf = Math.tan((fov * DEG) / 2);
  const aspect = w / h;
  const dByH = fit.contentH / ((2 * tanHalf * (freeH * (fit.fillH ?? 0.86))) / h);
  const dByW = fit.contentW / (2 * tanHalf * aspect * (fit.fillW ?? 0.92));
  const dist = Math.max(dByH, dByW) * 1.03;
  const az = (fit.azimuth ?? 0) * DEG;
  const el = (fit.elevation ?? 8) * DEG;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  camera.fov = fov;
  camera.aspect = aspect;
  camera.near = 0.1;
  camera.far = 220;
  camera.position.set(fit.center[0], fit.center[1], fit.center[2]).addScaledVector(dir, dist);
  camera.lookAt(fit.center[0], fit.center[1] - ndcY * dist * tanHalf, fit.center[2]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

function std(color: THREE.ColorRepresentation, opts: StdOpts = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.82,
    metalness: opts.metalness ?? 0.04,
    flatShading: opts.flat ?? true,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? true,
    side: opts.side ?? THREE.FrontSide,
  });
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number] = [0, 0, 0],
  rot?: [number, number, number],
  scale?: [number, number, number],
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addBasic(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  pos: [number, number, number] = [0, 0, 0],
  rot?: [number, number, number],
  opts: { opacity?: number; additive?: boolean; depthTest?: boolean; depthWrite?: boolean; side?: THREE.Side; toneMapped?: boolean } = {},
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: opts.opacity ?? 1,
    depthTest: opts.depthTest ?? true,
    depthWrite: opts.depthWrite ?? false,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: opts.side ?? THREE.FrontSide,
    toneMapped: opts.toneMapped ?? false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}

function addGlow(parent: THREE.Object3D, texture: THREE.CanvasTexture, color: THREE.ColorRepresentation, size: number, pos: [number, number, number]): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({ map: texture, color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const sp = new THREE.Sprite(mat);
  sp.position.set(pos[0], pos[1], pos[2]);
  sp.scale.set(size, size, 1);
  parent.add(sp);
  return sp;
}

// ===========================================================================
// Base class: rounds, evidence, hints, panel wiring, timers
// ===========================================================================

type Tone = "good" | "bad" | "info";

abstract class SciGame extends BaseGame {
  protected root: HTMLElement;
  protected roundIndex = 0;
  protected locked = false;
  protected finishing = false;
  protected roundErrors = 0;
  protected roundErrorTags: string[] = [];
  protected hintLevel: HintLevel | 0 = 0;
  private timers = new Set<number>();

  constructor(ctx: GameContext) {
    super(ctx);
    this.root = ctx.root;
  }

  protected get missionId(): string {
    return this.ctx.mission.id;
  }

  protected get totalRounds(): number {
    return this.ctx.mission.rounds;
  }

  protected get isLastRound(): boolean {
    return this.roundIndex + 1 >= this.totalRounds;
  }

  protected schedule(ms: number, fn: () => void): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  private clearTimers(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
  }

  protected cancelTimer(id: number): void {
    window.clearTimeout(id);
    this.timers.delete(id);
  }

  protected onDispose(): void {
    this.clearTimers();
    disposeThree(this.scene);
  }

  protected resetRoundState(): void {
    this.roundErrors = 0;
    this.roundErrorTags = [];
    this.hintLevel = 0;
    this.locked = false;
    this.feedbackMessage = "";
    this.feedbackTone = "info";
  }

  /** Mount the scoped style tag plus a per-game skeleton inside ctx.root. */
  protected mount(markup: string): void {
    this.root.innerHTML = `<style>${SCI_CSS}</style>${markup}`;
    this.panel = this.root.querySelector<HTMLElement>(".sci-panel")!;
  }

  protected panel!: HTMLElement;

  protected q<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found = this.root.querySelector(selector);
    if (!found) throw new Error(`[science] missing panel node: ${selector}`);
    return found as T;
  }

  protected setText(selector: string, text: string): void {
    this.q(selector).textContent = text;
  }

  protected feedbackMessage = "";
  protected feedbackTone: Tone = "info";

  protected setFeedback(message: string, tone: Tone = "info"): void {
    this.feedbackMessage = message;
    this.feedbackTone = tone;
    const el = this.root.querySelector<HTMLElement>("[data-fb]");
    if (el) {
      el.textContent = message;
      el.dataset.tone = tone;
    }
  }

  protected pulseEl(selector: string, cls = "sci-nudge"): void {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) return;
    el.classList.remove(cls);
    // restart the CSS animation
    void el.offsetWidth;
    el.classList.add(cls);
    const id = this.schedule(900, () => el.classList.remove(cls));
    void id;
  }

  /** Count one failed attempt and show consistent inline + toast feedback. */
  protected noteError(message: string, tag?: string): void {
    this.roundErrors += 1;
    if (tag) this.roundErrorTags.push(`err:${tag}`);
    this.ctx.sfx("retry");
    this.ctx.feedback(message, "bad");
    this.setFeedback(message, "bad");
  }

  /**
   * Finish the current round: record exactly one evidence item, celebrate in the
   * world, then advance or call finish() after the feedback animation.
   */
  protected completeRound(message: string, tags: string[] = [], holdMs = 1150): void {
    if (this.locked || this.finishing) return;
    this.locked = true;
    const kind = this.roundErrors === 0 ? "independent" : "corrected";
    this.ctx.recordEvidence(kind, { errors: this.roundErrors, tags: [...tags, ...this.roundErrorTags] });
    this.setFeedback(message, "good");
    this.ctx.feedback(message, "good");
    this.ctx.sfx("success");
    this.onRoundComplete();
    this.schedule(holdMs, () => {
      if (this.roundIndex + 1 >= this.totalRounds) {
        this.finishing = true;
        this.ctx.finish();
        return;
      }
      this.roundIndex += 1;
      this.resetRoundState();
      this.setupRound();
    });
  }

  /** Optional world celebration, called right after evidence is recorded. */
  protected onRoundComplete(): void {}

  protected bindPanel(): void {
    const listener = (ev: Event): void => {
      const raw = ev.target as HTMLElement | null;
      const target = raw && typeof raw.closest === "function" ? (raw.closest("[data-act]") as HTMLElement | null) : null;
      if (!target || !this.root.contains(target)) return;
      if ((target as HTMLButtonElement).disabled) return;
      const parts = (target.dataset.act ?? "").split(":");
      const act = parts.shift() ?? "";
      if (!act) return;
      this.onAction(act, parts.join(":"), target);
    };
    this.root.addEventListener("click", listener);
    this.cleanups.push(() => this.root.removeEventListener("click", listener));
  }

  // ---- hint plumbing -------------------------------------------------------
  requestHint(level: HintLevel): string {
    if (this.locked || this.finishing) return "这一轮已经完成了，准备好迎接下一轮吧！";
    this.hintLevel = level;
    this.onHint(level);
    return this.hintText(level);
  }

  protected abstract onHint(level: HintLevel): void;
  protected abstract hintText(level: HintLevel): string;
  protected abstract setupRound(): void;
  protected abstract onAction(act: string, arg: string, el: HTMLElement): void;
}

// ===========================================================================
// S-01 光影剧场  (sci.g12.shadow)
// ===========================================================================

type PuppetKind = "rabbit" | "fox";
type SilStyle = "puppet" | "shadow" | "ghost";

function beginEllipse(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

function beginTri(c: CanvasRenderingContext2D, pts: [number, number][]): void {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
}

/**
 * Draw a low-poly-ish cut-out shadow puppet in normalized units (origin at the
 * centre, +y up, total height ≈ 1.0). The same outline is reused for the
 * coloured puppet on stage, its dark shadow on the screen, and the dashed
 * target ghost, so what children see on the screen always matches the puppet.
 */
function drawPuppet(c: CanvasRenderingContext2D, kind: PuppetKind, style: SilStyle): void {
  const ghost = style === "ghost";
  const solid = style === "shadow";
  const fillOf = (color: string): string => (solid ? "rgba(14,18,36,0.9)" : ghost ? "rgba(236,158,52,0.14)" : color);
  const strokeOf = (color: string): string | null => (solid ? null : ghost ? "rgba(216,130,26,0.95)" : color);
  const shape = (draw: () => void, color: string, outline = "rgba(108,72,36,0.58)", lw = 0.011): void => {
    draw();
    c.fillStyle = fillOf(color);
    c.fill();
    const s = strokeOf(outline);
    if (s) {
      c.save();
      c.strokeStyle = s;
      c.lineWidth = ghost ? 0.019 : lw;
      if (ghost) c.setLineDash([0.045, 0.032]);
      c.lineJoin = "round";
      c.stroke();
      c.restore();
    }
  };
  const ell = (x: number, y: number, rx: number, ry: number, rot = 0): void => beginEllipse(c, x, y, rx, ry, rot);

  if (kind === "rabbit") {
    shape(() => ell(-0.24, -0.17, 0.085, 0.085), "#fff5e4");
    shape(() => ell(0.035, 0.345, 0.058, 0.16, -0.2), "#f7e2bf");
    shape(() => ell(0.17, 0.35, 0.062, 0.165, 0.12), "#f7e2bf");
    shape(() => ell(0.0, -0.16, 0.25, 0.25, 0.06), "#f9e8cb");
    shape(() => ell(0.1, -0.38, 0.15, 0.06, 0.05), "#f0dcba");
    shape(() => ell(0.2, -0.2, 0.065, 0.11, 0.55), "#f6e2c2");
    shape(() => ell(0.13, 0.14, 0.175, 0.165), "#fbeed8");
    if (style === "puppet") {
      c.fillStyle = "#f3a49b";
      ell(0.035, 0.35, 0.024, 0.11, -0.2);
      c.fill();
      ell(0.172, 0.355, 0.025, 0.115, 0.12);
      c.fill();
      c.fillStyle = "rgba(240,140,130,0.55)";
      ell(0.075, 0.085, 0.04, 0.028, 0.2);
      c.fill();
      c.fillStyle = "#3c2b22";
      ell(0.17, 0.17, 0.024, 0.028);
      c.fill();
      c.fillStyle = "rgba(255,255,255,0.9)";
      ell(0.162, 0.18, 0.008, 0.009);
      c.fill();
      c.fillStyle = "#e8857d";
      beginTri(c, [[0.285, 0.135], [0.322, 0.112], [0.302, 0.08]]);
      c.fill();
    }
    return;
  }

  // fox — a bushy tail, pointed ears and a cream-tipped muzzle
  shape(() => ell(-0.36, -0.14, 0.22, 0.125, 0.5), "#e9843b");
  shape(() => ell(-0.47, -0.03, 0.12, 0.095, 0.85), "#e9843b");
  shape(() => ell(-0.55, 0.035, 0.075, 0.055, 0.9), "#fff1dc");
  shape(() => ell(-0.02, -0.17, 0.27, 0.225, 0.06), "#e9843b");
  shape(() => ell(0.07, -0.385, 0.145, 0.06, 0.04), "#c96a2d");
  shape(() => ell(0.19, -0.23, 0.065, 0.125, 0.55), "#d77836");
  shape(() => beginTri(c, [[0.045, 0.245], [0.035, 0.5], [0.175, 0.32]]), "#e9843b");
  shape(() => beginTri(c, [[0.195, 0.3], [0.275, 0.5], [0.325, 0.235]]), "#e9843b");
  shape(() => ell(0.17, 0.095, 0.17, 0.165), "#ea863d");
  shape(() => ell(0.33, 0.035, 0.115, 0.075, -0.06), "#f7cda6");
  if (style === "puppet") {
    c.fillStyle = "rgba(255,241,220,0.92)";
    ell(0.08, -0.18, 0.14, 0.155, 0.05);
    c.fill();
    c.fillStyle = "#7b3a1e";
    beginTri(c, [[0.068, 0.275], [0.07, 0.44], [0.142, 0.32]]);
    c.fill();
    beginTri(c, [[0.225, 0.31], [0.27, 0.44], [0.3, 0.265]]);
    c.fill();
    c.fillStyle = "#3c2b22";
    ell(0.235, 0.13, 0.024, 0.028);
    c.fill();
    ell(0.438, 0.035, 0.03, 0.024);
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.88)";
    ell(0.227, 0.14, 0.008, 0.009);
    c.fill();
    c.fillStyle = "rgba(240,140,130,0.5)";
    ell(0.19, 0.045, 0.035, 0.025, 0.15);
    c.fill();
  }
}

const S1 = {
  screenZ: -2.0,
  screenW: 8.0,
  screenH: 4.5,
  screenBottom: 0.5,
  screenTop: 5.0,
  puppetZ: 0.9,
  puppetY: 2.5,
  puppetPlane: 1.4,
  puppetCanvas: 512,
  puppetDrawScale: 420,
  lampY: 2.75,
  lampZMin: 2.6,
  lampZMax: 5.2,
  lampXMax: 1.7,
  xStep: 0.425,
  zStep: 0.65,
  startX: -0.85,
  startZ: 3.9,
} as const;

const S1_SCREEN_TEX_W = 1024;
const S1_SCREEN_TEX_H = 576;

function makePuppetTexture(kind: PuppetKind): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = S1.puppetCanvas;
  canvas.height = S1.puppetCanvas;
  const c = canvas.getContext("2d")!;
  c.save();
  c.translate(S1.puppetCanvas / 2, S1.puppetCanvas / 2);
  c.scale(S1.puppetDrawScale, -S1.puppetDrawScale);
  drawPuppet(c, kind, "puppet");
  c.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface S01Reason {
  q: string;
  options: [string, string, string];
  correct: number;
  tip: string;
}

interface S01Round {
  mode: "bigger" | "smaller" | "side" | "match" | "combo";
  side?: "left" | "right";
  minT?: number;
  maxT?: number;
  xMin?: number;
  target?: { t: number; x: number };
  /** Lamp position (on the button grid) at the start of this round. */
  start?: { x: number; z: number };
  reason?: S01Reason;
  prompt: string;
  sub: string;
  hints: [string, string, string];
  tags: string[];
}

interface S01MissionData {
  puppet: PuppetKind;
  who: string;
  rounds: S01Round[];
}

const S01_DATA: Record<string, S01MissionData> = {
  "s01-m1": {
    puppet: "rabbit",
    who: "小兔",
    rounds: [
      {
        mode: "bigger",
        minT: 2.15,
        prompt: "让小兔的影子变大！",
        sub: "把灯移近小兔，再点“开演”看看。",
        hints: [
          "灯离小兔越近，影子就越大。试试“灯靠近小兔”。",
          "灯离小兔越近，影子越大；灯离小兔越远，影子越小。",
          "点一下“灯靠近小兔”，再点“开演”就行。",
        ],
        tags: ["size", "near-light"],
      },
      {
        mode: "smaller",
        maxT: 1.85,
        prompt: "现在让小兔的影子变小。",
        sub: "把灯移远一点，再开演。",
        hints: [
          "灯离小兔越远，影子就越小。试试“灯远离小兔”。",
          "灯离小兔越远，影子越小。",
          "点一下“灯远离小兔”，再点“开演”就行。",
        ],
        tags: ["size", "far-light"],
      },
      {
        mode: "side",
        side: "right",
        xMin: 0.7,
        start: { x: 0.85, z: 3.9 },
        prompt: "让影子跑到幕布的右边。",
        sub: "灯往哪边移，影子会往反方向跑哦。",
        hints: [
          "灯和小兔会“交换方向”：灯往左，影子往右。",
          "灯在小兔左边时，影子就在右边。试试“灯左移”。",
          "把灯移到金色光圈，再点“开演”。",
        ],
        tags: ["position", "opposite-side"],
      },
    ],
  },
  "s01-m2": {
    puppet: "rabbit",
    who: "小兔",
    rounds: [
      {
        mode: "combo",
        side: "left",
        xMin: 0.8,
        minT: 2.15,
        prompt: "让影子跑到左边，还要变大大的！",
        sub: "灯要往右移，还要靠近小兔。",
        hints: [
          "先把灯移到小兔右边，影子会到左边；再让灯靠近小兔，影子就变大。",
          "灯在小兔右边 → 影子在左边；灯离小兔近 → 影子大。",
          "把灯移到金色光圈，再点“开演”。",
        ],
        tags: ["position", "size", "combo"],
      },
      {
        mode: "match",
        target: { t: 2.0, x: -0.85 },
        prompt: "让影子正好落在左边的虚线影子上。",
        sub: "虚线影子在左边，和小兔差不多大。",
        hints: [
          "虚线在左边，大小和现在差不多：灯要移到小兔的右边。",
          "灯在小兔右边 → 影子在左边；大小不变 → 灯离小兔的距离先不用动。",
          "把灯移到金色光圈，再点“开演”。",
        ],
        tags: ["match", "size", "position"],
      },
      {
        mode: "match",
        target: { t: 1.7945, x: 1.013 },
        reason: {
          q: "影子跑到了右边，灯应该在小兔的哪一边？",
          options: ["小兔的右边", "小兔的左边", "小兔的正上方"],
          correct: 1,
          tip: "灯和小兔的方向是相反的：灯在左边，影子才在右边。",
        },
        prompt: "把影子送到右边的虚线里。",
        sub: "影子要小一点，位置要靠右。",
        hints: [
          "虚线在右边，而且比现在小：灯要往左一点，还要离小兔远一点。",
          "灯在小兔左边 → 影子在右边；灯离小兔远 → 影子变小。",
          "把灯移到金色光圈，选好理由再开演。",
        ],
        tags: ["match", "position", "reason"],
      },
    ],
  },
  "s01-m3": {
    puppet: "fox",
    who: "小狐",
    rounds: [
      {
        mode: "match",
        target: { t: 2.706, x: -1.45 },
        prompt: "让小狐的影子又大又靠左，正好盖住虚线。",
        sub: "影子的尖耳朵和尾巴也要对上哦。",
        hints: [
          "影子这么大，灯要很靠近小狐；虚线在左边，灯要在小狐右边。",
          "灯越靠近小狐影子越大；灯往右移，影子往左跑。",
          "把灯移到金色光圈，再点“开演”。",
        ],
        tags: ["match", "size", "position"],
      },
      {
        mode: "match",
        target: { t: 1.7945, x: -1.013 },
        prompt: "这一次，让影子变小并跑到左边。",
        sub: "先看虚线的位置和大小，再调灯。",
        hints: [
          "影子比小狐还小一点，灯要离小狐远一些；虚线在左边，灯要到小狐右边。",
          "灯离小狐远 → 影子小；灯在小狐右边 → 影子在左边。",
          "把灯移到金色光圈，再点“开演”。",
        ],
        tags: ["match", "size", "position"],
      },
      {
        mode: "combo",
        side: "left",
        xMin: 1.2,
        minT: 2.4,
        reason: {
          q: "灯往右移、又靠近小狐，影子会怎样？",
          options: ["变大，还往左跑", "变小，还往右跑", "大小不变"],
          correct: 0,
          tip: "灯离小狐越近，影子越大；灯在右边时，影子就在左边。",
        },
        prompt: "让影子又大又靠左，再说说为什么。",
        sub: "调好灯后，选好理由，再点“开演”。",
        hints: [
          "想让影子又大又靠左：灯要靠近小狐，还要在小狐右边。",
          "灯靠近 → 影子大；灯往右 → 影子往左。",
          "把灯移到金色光圈，选好理由再开演。",
        ],
        tags: ["combo", "size", "position", "reason"],
      },
    ],
  },
};

const S01_MISSIONS: MissionDef[] = [
  {
    id: "s01-m1",
    templateId: "s01",
    title: "灯动影变",
    difficulty: 1,
    summary: "移动小灯，让影子变大、变小、换一边。",
    estimatedMinutes: 2,
    objectiveId: TEMPLATES_BY_ID["s01"].objectiveId,
    rounds: 3,
  },
  {
    id: "s01-m2",
    templateId: "s01",
    title: "追着影子跑",
    difficulty: 2,
    summary: "同时调整灯的左右和远近，让影子与虚线重合。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["s01"].objectiveId,
    rounds: 3,
  },
  {
    id: "s01-m3",
    templateId: "s01",
    title: "小小灯光师",
    difficulty: 3,
    summary: "精准匹配目标影子，并说出影子变化的理由。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["s01"].objectiveId,
    rounds: 3,
  },
];

class ShadowTheater extends SciGame {
  private readonly data: S01MissionData;
  private kind: PuppetKind;
  private puppetTex: Record<PuppetKind, THREE.CanvasTexture>;
  private puppetMat: THREE.MeshBasicMaterial;
  private screenTex: THREE.CanvasTexture;
  private screenCanvas: HTMLCanvasElement;
  private screenCtx: CanvasRenderingContext2D;
  private lampGroup!: THREE.Group;
  private lampHit!: THREE.Mesh;
  private crossbeam!: THREE.Mesh;
  private trolley!: THREE.Mesh;
  private cord!: THREE.Mesh;
  private halo!: THREE.Sprite;
  private lampLight!: THREE.PointLight;
  private beam!: THREE.Mesh;
  private dust!: THREE.Points;
  private hintMarker!: THREE.Group;
  private hintRing!: THREE.Sprite;
  private hintTag!: THREE.Sprite;

  private lampX: number = S1.startX;
  private lampZ: number = S1.startZ;
  private visX: number = S1.startX;
  private visZ: number = S1.startZ;
  private reasonPick: number | null = null;
  private screenDirty = true;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -S1.lampY);
  private dragging = false;
  private dragPointer = -1;

  constructor(ctx: GameContext) {
    super(ctx);
    const { scene, camera, keyLight } = createGameScene(ctx.stage, {
      skyTop: "#191331",
      skyBottom: "#3a1f3b",
      fog: false,
      shadows: false,
      cameraPos: [0, 3.9, 10.6],
      lookAt: [0, 2.1, 0],
    });
    this.scene = scene;
    this.camera = camera;
    keyLight.intensity = 0.55;
    for (const child of scene.children) {
      if ((child as THREE.HemisphereLight).isHemisphereLight) (child as THREE.HemisphereLight).intensity = 0.95;
    }
    this.data = S01_DATA[ctx.mission.id] ?? S01_DATA["s01-m1"];
    this.kind = this.data.puppet;
    this.puppetTex = { rabbit: makePuppetTexture("rabbit"), fox: makePuppetTexture("fox") };
    this.puppetMat = new THREE.MeshBasicMaterial({
      map: this.puppetTex[this.kind],
      transparent: true,
      alphaTest: 0.04,
      side: THREE.DoubleSide,
      toneMapped: false,
      depthWrite: true,
    });
    this.screenCanvas = document.createElement("canvas");
    this.screenCanvas.width = S1_SCREEN_TEX_W;
    this.screenCanvas.height = S1_SCREEN_TEX_H;
    this.screenCtx = this.screenCanvas.getContext("2d")!;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.anisotropy = 4;
  }

  start(): void {
    this.buildTheater();
    this.buildScreen();
    this.buildPuppet();
    this.buildGantryAndLamp();
    this.buildDust();
    this.buildHintMarker();
    this.mount(`
      <div class="game-panel sci-panel sci-s01" style="--accent:#f2ae38;--accent-soft:#fff0cf;--accent-ink:#7a4a06;--accent2:#e07a2f">
        <div class="sci-head">
          <span class="sci-badge" data-badge></span>
          <div style="flex:1;min-width:0">
            <div class="game-prompt" data-prompt></div>
            <div class="game-sub" data-sub></div>
          </div>
        </div>
        <div class="sci-body" data-ctl></div>
        <div class="game-feedback-line" data-fb data-tone="info" aria-live="polite"></div>
      </div>`);
    this.bindPanel();
    this.installDrag();
    this.resetRoundState();
    this.setupRound();
  }

  onResize(): void {
    this.frameCamera();
  }

  private frameCamera(): void {
    fitCameraBand(this.camera, this.root, this.ctx.stage.width, this.ctx.stage.height, {
      contentW: 11.2,
      contentH: 5.6,
      center: [0, 2.8, 0.2],
      azimuth: 0,
      elevation: 8,
      fov: 42,
    });
  }

  // ---- scene construction --------------------------------------------------

  private buildTheater(): void {
    const g = new THREE.Group();
    this.scene.add(g);

    const wood = std("#5c3325", { roughness: 0.86 });
    const woodDark = std("#3c2019", { roughness: 0.9 });
    const gold = std("#d9a441", { roughness: 0.36, metalness: 0.6 });
    const floor = addMesh(g, new THREE.BoxGeometry(11.8, 0.34, 7.2), wood, [0, 0.17, 0.9]);
    floor.receiveShadow = true;
    for (let i = 0; i < 9; i++) {
      addBasic(g, new THREE.BoxGeometry(10.6, 0.012, 0.03), 0x2a150f, [0, 0.345, -1.7 + i * 0.6], undefined, { opacity: 0.5 });
    }
    // stage apron + trim
    addMesh(g, new THREE.BoxGeometry(11.2, 0.46, 0.42), woodDark, [0, 0.5, 3.45]);
    addMesh(g, new THREE.BoxGeometry(11.26, 0.07, 0.46), gold, [0, 0.74, 3.45]);
    // footlights along the apron
    for (let i = -3; i <= 3; i++) {
      const bulb = addMesh(g, new THREE.SphereGeometry(0.09, 8, 6), std("#ffe2a0", { emissive: "#ffb84d", emissiveIntensity: 1.6, roughness: 0.4 }), [i * 1.5, 0.82, 3.1]);
      bulb.castShadow = false;
    }

    // side curtains (folded columns) + tie-backs
    const velvet = std("#7d1f2e", { roughness: 0.95 });
    const velvetDark = std("#5e1622", { roughness: 0.95 });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const r = 0.26 - i * 0.025;
        addMesh(g, new THREE.CylinderGeometry(r * 0.8, r, 4.7, 8), i % 2 === 0 ? velvet : velvetDark, [side * (4.42 + i * 0.26), 2.75, -1.55 - i * 0.05]);
      }
      addMesh(g, new THREE.TorusGeometry(0.34, 0.055, 8, 16), gold, [side * 4.55, 2.15, -1.45], [0, 0, 0.22 * side]);
      // curtain posts
      addMesh(g, new THREE.CylinderGeometry(0.11, 0.13, 5.1, 10), woodDark, [side * 5.52, 2.55, -1.5]);
      addMesh(g, new THREE.SphereGeometry(0.2, 10, 8), gold, [side * 5.52, 5.15, -1.5]);
    }
    // scalloped valance
    for (let i = 0; i < 9; i++) {
      const x = -4.6 + i * 1.15;
      addMesh(g, new THREE.SphereGeometry(0.46, 12, 8), i % 2 === 0 ? velvet : velvetDark, [x, 5.06, -1.45], [0, 0, 0], [1.32, 0.56, 0.36]);
    }
    addMesh(g, new THREE.BoxGeometry(9.9, 0.16, 0.24), gold, [0, 5.3, -1.45]);
    addMesh(g, new THREE.BoxGeometry(9.9, 0.82, 0.2), woodDark, [0, 5.74, -1.5]);

    // a few warm hanging star lamps in the wings
    for (const [x, y] of [
      [-4.55, 4.35],
      [4.55, 4.05],
      [-3.75, 4.62],
      [3.85, 4.55],
    ] as [number, number][]) {
      const star = addMesh(g, new THREE.OctahedronGeometry(0.11, 0), std("#ffe4a3", { emissive: "#ffc260", emissiveIntensity: 1.8, roughness: 0.3 }), [x, y, -0.8]);
      star.castShadow = false;
    }
  }

  private buildScreen(): void {
    const g = new THREE.Group();
    this.scene.add(g);
    const woodDark = std("#3c2019", { roughness: 0.9 });
    const gold = std("#d9a441", { roughness: 0.36, metalness: 0.6 });
    const screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(S1.screenW, S1.screenH), screenMat);
    screen.position.set(0, (S1.screenTop + S1.screenBottom) / 2, S1.screenZ);
    g.add(screen);
    // frame
    addMesh(g, new THREE.BoxGeometry(0.24, 5.1, 0.26), woodDark, [-4.1, 2.75, -1.96]);
    addMesh(g, new THREE.BoxGeometry(0.24, 5.1, 0.26), woodDark, [4.1, 2.75, -1.96]);
    addMesh(g, new THREE.BoxGeometry(8.44, 0.24, 0.26), woodDark, [0, 5.05, -1.96]);
    addMesh(g, new THREE.BoxGeometry(8.44, 0.24, 0.26), woodDark, [0, 0.44, -1.96]);
    addMesh(g, new THREE.BoxGeometry(8.14, 0.055, 0.06), gold, [0, 4.945, -1.82]);
    addMesh(g, new THREE.BoxGeometry(8.14, 0.055, 0.06), gold, [0, 0.555, -1.82]);
    addMesh(g, new THREE.BoxGeometry(0.055, 4.4, 0.06), gold, [-3.985, 2.75, -1.82]);
    addMesh(g, new THREE.BoxGeometry(0.055, 4.4, 0.06), gold, [3.985, 2.75, -1.82]);
  }

  private buildPuppet(): void {
    const g = new THREE.Group();
    this.scene.add(g);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(S1.puppetPlane, S1.puppetPlane), this.puppetMat);
    plane.position.set(0, S1.puppetY, S1.puppetZ);
    g.add(plane);
    // puppet rod + control bar
    addMesh(g, new THREE.CylinderGeometry(0.022, 0.026, 1.6, 6), std("#6d4524", { roughness: 0.7 }), [0.18, 3.3, S1.puppetZ - 0.05]);
    addMesh(g, new THREE.CylinderGeometry(0.03, 0.03, 0.62, 6), std("#8a5a2f", { roughness: 0.7 }), [0.18, 4.11, S1.puppetZ - 0.05], [0, 0, Math.PI / 2]);
    for (const s of [-1, 1]) {
      addMesh(g, new THREE.SphereGeometry(0.05, 8, 6), std("#d9a441", { roughness: 0.4, metalness: 0.5 }), [0.18 + s * 0.31, 4.11, S1.puppetZ - 0.05]);
    }
    // small shadow-operator silhouette hint on the left wing? keep the stage clean.
  }

  private buildGantryAndLamp(): void {
    const g = new THREE.Group();
    this.scene.add(g);
    const steel = std("#2f3438", { roughness: 0.42, metalness: 0.65 });
    const brass = std("#b98a3c", { roughness: 0.4, metalness: 0.6 });
    // two overhead z-rails
    for (const side of [-1, 1]) {
      addMesh(g, new THREE.CylinderGeometry(0.055, 0.055, 3.9, 8), steel, [side * 2.35, 4.36, 3.9], [Math.PI / 2, 0, 0]);
      for (const z of [2.1, 5.7]) {
        addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.75, 5), steel, [side * 2.35, 4.72, z]);
      }
    }
    // sliding crossbeam (moves in z with the lamp)
    this.crossbeam = addMesh(g, new THREE.CylinderGeometry(0.06, 0.06, 4.95, 8), steel, [0, 4.3, this.lampZ], [0, 0, Math.PI / 2]);
    // wheeled carriage + cable
    this.trolley = addMesh(g, new THREE.BoxGeometry(0.36, 0.2, 0.32), std("#3f464b", { roughness: 0.45, metalness: 0.55 }), [this.lampX, 4.3, this.lampZ]);
    this.cord = addMesh(g, new THREE.CylinderGeometry(0.022, 0.022, 1.22, 6), brass, [this.lampX, 3.62, this.lampZ]);

    this.lampGroup = new THREE.Group();
    this.lampGroup.position.set(this.lampX, S1.lampY, this.lampZ);
    this.lampGroup.scale.setScalar(0.82);
    g.add(this.lampGroup);
    // shade, bulb, brass ring
    addMesh(this.lampGroup, new THREE.ConeGeometry(0.34, 0.3, 14, 1, true), std("#3a2b20", { roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }), [0, 0.28, 0]);
    addMesh(this.lampGroup, new THREE.TorusGeometry(0.1, 0.028, 6, 12), brass, [0, 0.43, 0], [Math.PI / 2, 0, 0]);
    addMesh(this.lampGroup, new THREE.CylinderGeometry(0.09, 0.11, 0.12, 10), brass, [0, 0.52, 0]);
    const bulb = addMesh(this.lampGroup, new THREE.SphereGeometry(0.16, 14, 10), std("#ffe9b0", { emissive: "#ffc15c", emissiveIntensity: 2.6, roughness: 0.25 }), [0, 0.07, 0]);
    bulb.castShadow = false;
    this.halo = addGlow(this.lampGroup, makeGlowTexture("rgba(255,244,214,0.95)", "rgba(255,205,120,0.5)"), 0xffd98e, 1.25, [0, 0.05, 0.05]);
    this.halo.material.opacity = 0.62;
    this.lampLight = new THREE.PointLight(0xffd18a, 1.3, 7, 2);
    this.lampLight.position.set(0, 0.1, 0.2);
    this.lampGroup.add(this.lampLight);
    // forgiving invisible grab volume for dragging the lamp in 3D
    this.lampHit = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
    );
    this.lampHit.position.set(0, 0.12, 0);
    this.lampGroup.add(this.lampHit);

    // translucent spotlight beam from lamp to puppet
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe3a8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.62, 1, 20, 1, true), beamMat);
    this.beam.castShadow = false;
    this.beam.renderOrder = 1;
    g.add(this.beam);
    this.updateLampVisuals();
  }

  private buildDust(): void {
    const count = 70;
    const positions = new Float32Array(count * 3);
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rnd() - 0.5) * 7.4;
      positions[i * 3 + 1] = 0.9 + rnd() * 3.8;
      positions[i * 3 + 2] = -1.2 + rnd() * 6.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xffe3ad, size: 0.055, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    this.dust = new THREE.Points(geo, mat);
    this.scene.add(this.dust);
  }

  private buildHintMarker(): void {
    this.hintMarker = new THREE.Group();
    this.hintRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeRingTexture("#ffe08a"), transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false }));
    this.hintRing.scale.set(1.6, 1.6, 1);
    this.hintRing.renderOrder = 20;
    this.hintTag = makeLabel("灯放这里", { height: 0.36, bg: "#fff2c8", color: "#7a4a06", borderColor: "#edb443", fontPx: 48, paddingX: 24, paddingY: 12, depthTest: false });
    this.hintTag.position.set(0, 0.88, 0);
    this.hintTag.renderOrder = 21;
    this.hintMarker.add(this.hintRing, this.hintTag);
    this.hintMarker.visible = false;
    this.scene.add(this.hintMarker);
  }

  // ---- drag interaction ----------------------------------------------------

  private installDrag(): void {
    const canvas = this.ctx.stage.canvas;
    const prevTouch = canvas.style.touchAction;
    canvas.style.touchAction = "none";
    const setRay = (ev: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      this.pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    };
    const onDown = (ev: PointerEvent): void => {
      if (this.locked || this.finishing) return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      setRay(ev);
      const hits = this.raycaster.intersectObject(this.lampHit, false);
      if (!hits.length) return;
      this.dragging = true;
      this.dragPointer = ev.pointerId;
      canvas.style.cursor = "grabbing";
      ev.preventDefault();
    };
    const onMove = (ev: PointerEvent): void => {
      if (!this.dragging || ev.pointerId !== this.dragPointer) return;
      setRay(ev);
      const hit = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(this.dragPlane, hit)) return;
      this.lampX = roundTo(clamp(hit.x, -S1.lampXMax, S1.lampXMax), 3);
      this.lampZ = roundTo(clamp(hit.z, S1.lampZMin, S1.lampZMax), 3);
      this.visX = this.lampX;
      this.visZ = this.lampZ;
      this.updateLampVisuals();
      this.screenDirty = true;
      if (this.feedbackMessage) this.setFeedback("", "info");
      this.updateChips();
    };
    const onUp = (ev: PointerEvent): void => {
      if (!this.dragging || ev.pointerId !== this.dragPointer) return;
      this.dragging = false;
      this.dragPointer = -1;
      canvas.style.cursor = "";
    };
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    this.cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      canvas.style.touchAction = prevTouch;
      canvas.style.cursor = "";
    });
  }

  // ---- round flow ----------------------------------------------------------

  private currentRound(): S01Round {
    const rounds = this.data.rounds;
    return rounds[Math.min(this.roundIndex, rounds.length - 1)];
  }

  private metricsFor(x: number, z: number): { t: number; sx: number; sy: number } {
    const t = (z - S1.screenZ) / (z - S1.puppetZ);
    const sx = x + (0 - x) * t;
    const sy = S1.lampY + (S1.puppetY - S1.lampY) * t;
    return { t, sx, sy };
  }

  private startPosition(): { x: number; z: number } {
    const start = this.currentRound().start;
    return start ? { x: start.x, z: start.z } : { x: S1.startX, z: S1.startZ };
  }

  /** Lamp position which solves the current round (snapped to the button grid). */
  private solution(): { x: number; z: number } {
    const r = this.currentRound();
    const start = this.startPosition();
    if (r.mode === "match" && r.target) {
      const t = r.target.t;
      const z = (2 + 0.9 * t) / (t - 1);
      const x = r.target.x / (1 - t);
      // snap the demonstrator lamp position to the reachable button grid so that
      // "hint 3" and its golden ring always agree with the step buttons
      const gx = clamp(snapTo(x, 0, S1.xStep), -S1.lampXMax, S1.lampXMax);
      const gz = clamp(snapTo(z, S1.startZ, S1.zStep), S1.lampZMin, S1.lampZMax);
      return { x: roundTo(gx, 3), z: roundTo(gz, 3) };
    }
    if (r.mode === "bigger") return { x: start.x, z: 3.25 };
    if (r.mode === "smaller") return { x: start.x, z: 4.55 };
    if (r.mode === "side") return { x: r.side === "left" ? 0.85 : -0.85, z: start.z };
    return { x: r.side === "left" ? 0.85 : -0.85, z: 2.6 };
  }

  private level3Hint(): string {
    const r = this.currentRound();
    const start = this.startPosition();
    const sol = this.solution();
    const dxSteps = Math.round((sol.x - start.x) / S1.xStep);
    const dzSteps = Math.round((sol.z - start.z) / S1.zStep);
    const parts: string[] = [];
    if (dxSteps !== 0) parts.push(`点“灯${dxSteps > 0 ? "右移" : "左移"}”${Math.abs(dxSteps)}下`);
    if (dzSteps !== 0) parts.push(`点“灯${dzSteps < 0 ? "靠近" : "远离"}${this.data.who}”${Math.abs(dzSteps)}下`);
    const move = parts.length ? `${parts.join("，再")}，把灯移到金色光圈` : "灯已经在金色光圈里";
    if (r.reason) {
      const ord = ["第一", "第二", "第三"][r.reason.correct] ?? "正确";
      return `${move}，再选${ord}条理由，最后点“开演”。`;
    }
    return `${move}，最后点“开演”。`;
  }

  protected setupRound(): void {
    const r = this.currentRound();
    this.kind = this.data.puppet;
    if (this.puppetMat.map !== this.puppetTex[this.kind]) {
      this.puppetMat.map = this.puppetTex[this.kind];
      this.puppetMat.needsUpdate = true;
    }
    const start = this.startPosition();
    this.lampX = start.x;
    this.lampZ = start.z;
    this.visX = start.x;
    this.visZ = start.z;
    this.reasonPick = null;
    this.dragging = false;
    this.hintMarker.visible = false;
    this.updateLampVisuals();
    this.screenDirty = true;
    this.drawScreen();
    this.setFeedback("", "info");
    this.render();
    this.frameCamera();
    void r;
  }

  protected onRoundComplete(): void {
    this.hintMarker.visible = false;
    this.dragging = false;
    this.render();
    this.frameCamera();
  }

  private render(): void {
    const r = this.currentRound();
    const who = this.data.who;
    this.setText("[data-badge]", `第 ${this.roundIndex + 1} / ${this.totalRounds} 轮`);
    this.setText("[data-prompt]", r.prompt);
    this.setText("[data-sub]", r.sub);
    const dis = this.locked ? " disabled" : "";
    const reasonHtml = r.reason
      ? `<div class="sci-group" data-reason-group>
           <div class="sci-q">想一想：${r.reason.q}</div>
           <div class="game-options">
             ${r.reason.options
               .map(
                 (opt, i) =>
                   `<button class="game-choice${this.reasonPick === i ? " is-selected" : ""}" data-act="reason:${i}" aria-pressed="${this.reasonPick === i}"${dis}>${opt}</button>`,
               )
               .join("")}
           </div>
         </div>`
      : "";
    this.q("[data-ctl]").innerHTML = `
      <div class="sci-row">
        <button class="game-btn" data-act="lamp:left" aria-label="灯向左移动"${dis}>◀ 灯左移</button>
        <button class="game-btn" data-act="lamp:right" aria-label="灯向右移动"${dis}>灯右移 ▶</button>
        <button class="game-btn" data-act="lamp:near" aria-label="灯靠近${who}"${dis}>灯靠近${who} ＋</button>
        <button class="game-btn" data-act="lamp:far" aria-label="灯远离${who}"${dis}>灯远离${who} －</button>
        <button class="game-btn soft" data-act="lamp:reset" aria-label="灯回到中间"${dis}>↺ 灯归位</button>
      </div>
      <div class="sci-row" data-chips></div>
      ${reasonHtml}
      <div class="sci-row">
        <button class="game-btn gold" data-act="show"${dis}>▶ 开演</button>
        <span class="sci-note">${r.mode === "match" ? "让影子盖住虚线，再开演。" : "灯动一动，影子就会变。"}</span>
      </div>`;
    this.updateChips();
    this.frameCamera();
  }

  private updateChips(): void {
    const holder = this.root.querySelector<HTMLElement>("[data-chips]");
    if (!holder) return;
    const who = this.data.who;
    const m = this.metricsFor(this.lampX, this.lampZ);
    const size = m.t > 2.3 ? "偏大" : m.t < 1.85 ? "偏小" : "适中";
    const pos = m.sx > 0.5 ? "偏右" : m.sx < -0.5 ? "偏左" : "居中";
    const lx = this.lampX < -0.21 ? `${who}左边` : this.lampX > 0.21 ? `${who}右边` : `${who}正前方`;
    const lz = this.lampZ <= 3.26 ? "离得近" : this.lampZ >= 4.54 ? "离得远" : "距离中等";
    holder.innerHTML = `${chip(`影子：${pos} · ${size}`)}${chip(`灯：${lx} · ${lz}`)}`;
  }

  private updateLampVisuals(): void {
    if (!this.lampGroup) return;
    this.lampGroup.position.set(this.visX, S1.lampY, this.visZ);
    this.crossbeam.position.z = this.visZ;
    this.trolley.position.set(this.visX, 4.3, this.visZ);
    this.cord.position.set(this.visX, 3.62, this.visZ);
    const from = new THREE.Vector3(this.visX, S1.lampY, this.visZ);
    const to = new THREE.Vector3(0, S1.puppetY, S1.puppetZ);
    const dir = to.clone().sub(from);
    const len = dir.length();
    this.beam.position.copy(from).addScaledVector(dir, 0.5);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    this.beam.scale.set(1, len, 1);
    this.screenDirty = true;
  }

  private drawScreen(): void {
    const c = this.screenCtx;
    const W = S1_SCREEN_TEX_W;
    const H = S1_SCREEN_TEX_H;
    const r = this.currentRound();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#fffdf6");
    bg.addColorStop(1, "#fdf0d6");
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    const vg = c.createRadialGradient(W / 2, H * 0.42, H * 0.18, W / 2, H * 0.5, H * 0.9);
    vg.addColorStop(0, "rgba(255,255,255,0)");
    vg.addColorStop(1, "rgba(170,120,40,0.16)");
    c.fillStyle = vg;
    c.fillRect(0, 0, W, H);
    c.strokeStyle = "rgba(120,80,30,0.25)";
    c.lineWidth = 6;
    c.strokeRect(10, 10, W - 20, H - 20);

    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "rgba(92,62,26,0.3)";
    c.font = '700 27px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    c.fillText("光 影 剧 场", W / 2, 38);
    c.font = '700 26px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    c.fillStyle = "rgba(92,62,26,0.3)";
    for (const [label, x] of [
      ["左", -2.7],
      ["中", 0],
      ["右", 2.7],
    ] as [string, number][]) {
      c.fillText(label, ((x + S1.screenW / 2) / S1.screenW) * W, H - 27);
    }

    const worldToPx = (sx: number, sy: number): [number, number] => [((sx + S1.screenW / 2) / S1.screenW) * W, ((S1.screenTop - sy) / S1.screenH) * H];
    const unitPx = S1.puppetPlane * (S1.puppetDrawScale / S1.puppetCanvas) * (H / S1.screenH);

    // 1) dashed target ghost
    if (r.mode === "match" && r.target) {
      const tg = this.metricsFor(r.target.x / (1 - r.target.t), (2 + 0.9 * r.target.t) / (r.target.t - 1));
      const [gx, gy] = worldToPx(tg.sx, tg.sy);
      c.save();
      c.translate(gx, gy);
      c.scale(unitPx * r.target.t, -unitPx * r.target.t);
      drawPuppet(c, this.kind, "ghost");
      c.restore();
    }

    // 2) live programmatic projection of the puppet
    const m = this.metricsFor(this.visX, this.visZ);
    const [px, py] = worldToPx(m.sx, m.sy);
    c.save();
    c.translate(px, py);
    c.scale(unitPx * m.t, -unitPx * m.t);
    drawPuppet(c, this.kind, "shadow");
    c.restore();
    this.screenTex.needsUpdate = true;
  }

  private evaluate(): { ok: boolean; msg: string; tag?: string } {
    const r = this.currentRound();
    const who = this.data.who;
    const m = this.metricsFor(this.lampX, this.lampZ);
    if (r.mode === "bigger") {
      if (m.t >= (r.minT ?? 2.15)) return { ok: true, msg: `影子变大啦！灯离${who}越近，影子就越大。` };
      return { ok: false, msg: "影子还不够大。把灯再靠近小兔一点，再开演试试。".replace("小兔", who), tag: "too-small" };
    }
    if (r.mode === "smaller") {
      if (m.t <= (r.maxT ?? 1.85)) return { ok: true, msg: `影子变小啦！灯离${who}越远，影子就越小。` };
      return { ok: false, msg: `影子还不够小。把灯再远离${who}一点，再开演试试。`, tag: "too-big" };
    }
    if (r.mode === "side") {
      const ok = r.side === "left" ? m.sx <= -(r.xMin ?? 0.7) : m.sx >= (r.xMin ?? 0.7);
      if (ok) return { ok: true, msg: `影子跑到${r.side === "left" ? "左" : "右"}边啦！灯在${who}的${r.side === "left" ? "右" : "左"}边，影子就跑到反方向。` };
      return { ok: false, msg: `影子还没到${r.side === "left" ? "左" : "右"}边。记住：灯往${r.side === "left" ? "右" : "左"}移，影子往${r.side === "left" ? "左" : "右"}跑。`, tag: "wrong-side" };
    }
    if (r.mode === "match" && r.target) {
      const dx = Math.abs(m.sx - r.target.x);
      const dt = Math.abs(m.t - r.target.t);
      if (dt > 0.07 && dx > 0.22) return { ok: false, msg: "影子和虚线比，大小、位置都还差一点。先看大小，再看左右。", tag: "match-both" };
      if (dt > 0.07) {
        return { ok: false, msg: m.t < r.target.t ? "影子比虚线小。把灯靠近一点，让影子变大。" : "影子比虚线大。把灯远离一点，让影子变小。", tag: "match-size" };
      }
      if (dx > 0.22) {
        return { ok: false, msg: `大小对上了，位置还差一点：影子要往${r.target.x > m.sx ? "右" : "左"}边挪。`, tag: "match-pos" };
      }
      return { ok: true, msg: "影子和虚线重合啦！大小、位置都对上了。" };
    }
    // combo
    const tOK = m.t >= (r.minT ?? 2.15);
    const xOK = r.side === "left" ? m.sx <= -(r.xMin ?? 0.8) : m.sx >= (r.xMin ?? 0.8);
    if (tOK && xOK) return { ok: true, msg: `又大又靠${r.side === "left" ? "左" : "右"}，做到啦！灯往${r.side === "left" ? "右" : "左"}移、还靠近${who}，影子就会${r.side === "left" ? "往左跑" : "往右跑"}并变大。` };
    if (!tOK && !xOK) return { ok: false, msg: "影子还不够大，方向也不对。既要让灯靠近，也要把灯移到另一边。", tag: "combo-both" };
    if (!tOK) return { ok: false, msg: "方向对了，但影子还不够大。把灯再靠近一点。", tag: "combo-size" };
    return { ok: false, msg: `大小够了，方向还不对：让灯往${r.side === "left" ? "右" : "左"}移，影子才会往${r.side === "left" ? "左" : "右"}跑。`, tag: "combo-side" };
  }

  private show(): void {
    if (this.locked) return;
    const r = this.currentRound();
    this.visX = this.lampX;
    this.visZ = this.lampZ;
    this.updateLampVisuals();
    const ev = this.evaluate();
    if (!ev.ok) {
      this.noteError(ev.msg, ev.tag);
      this.pulseEl("[data-chips]");
      this.render();
      return;
    }
    if (r.reason) {
      if (this.reasonPick === null) {
        this.ctx.sfx("tap");
        this.setFeedback("影子已经就位！再选一选下面的理由，然后开演。", "info");
        this.pulseEl("[data-reason-group]");
        return;
      }
      if (this.reasonPick !== r.reason.correct) {
        this.noteError(r.reason.tip, "wrong-reason");
        this.render();
        return;
      }
    }
    const extra = r.reason ? ` ${r.reason.options[r.reason.correct]}。` : "";
    this.completeRound(ev.msg + extra, r.tags);
  }

  private nudgeLamp(dxSteps: number, dzSteps: number): void {
    if (this.locked) return;
    const nx = snapTo(this.lampX, 0, S1.xStep) + dxSteps * S1.xStep;
    const nz = snapTo(this.lampZ, S1.startZ, S1.zStep) + dzSteps * S1.zStep;
    const clampedX = clamp(roundTo(nx, 4), -S1.lampXMax, S1.lampXMax);
    const clampedZ = clamp(roundTo(nz, 4), S1.lampZMin, S1.lampZMax);
    if (clampedX === this.lampX && clampedZ === this.lampZ) {
      this.setFeedback("灯已经到轨道尽头啦，换个方向试试。", "info");
      return;
    }
    this.lampX = clampedX;
    this.lampZ = clampedZ;
    this.ctx.sfx("tap");
    if (this.feedbackMessage) this.setFeedback("", "info");
    this.updateChips();
  }

  protected onAction(act: string, arg: string, _el: HTMLElement): void {
    if (this.locked) return;
    if (act === "lamp") {
      if (arg === "left") this.nudgeLamp(-1, 0);
      else if (arg === "right") this.nudgeLamp(1, 0);
      else if (arg === "near") this.nudgeLamp(0, -1);
      else if (arg === "far") this.nudgeLamp(0, 1);
      else if (arg === "reset") {
        const start = this.startPosition();
        this.lampX = start.x;
        this.lampZ = start.z;
        this.ctx.sfx("tap");
        this.setFeedback("灯回到出发的位置啦，再试试看。", "info");
        this.updateChips();
      }
      return;
    }
    if (act === "reason") {
      this.reasonPick = Number(arg);
      this.ctx.sfx("tap");
      this.setFeedback("", "info");
      this.render();
      return;
    }
    if (act === "show") this.show();
  }

  protected hintText(level: HintLevel): string {
    if (level === 3) return this.level3Hint();
    return this.currentRound().hints[level - 1];
  }

  protected onHint(level: HintLevel): void {
    if (level === 3) {
      const sol = this.solution();
      this.hintMarker.position.set(sol.x, S1.lampY, sol.z);
      this.hintMarker.visible = true;
    } else {
      this.hintMarker.visible = false;
    }
  }

  update(dt: number, elapsed: number): void {
    if (this.disposed || !this.lampGroup) return;
    const nx = damp(this.visX, this.lampX, 18, dt);
    const nz = damp(this.visZ, this.lampZ, 18, dt);
    if (Math.abs(nx - this.visX) > 0.0004 || Math.abs(nz - this.visZ) > 0.0004) {
      this.visX = nx;
      this.visZ = nz;
      this.updateLampVisuals();
    }
    if (this.screenDirty) {
      this.drawScreen();
      this.screenDirty = false;
    }
    const pulse = 1.2 + Math.sin(elapsed * 3.1) * 0.08;
    this.halo.scale.set(pulse, pulse, 1);
    this.lampLight.intensity = 1.3 + Math.sin(elapsed * 2.7) * 0.16;
    if (this.hintMarker.visible) {
      const s = 1.5 + Math.sin(elapsed * 4.2) * 0.14;
      this.hintRing.scale.set(s, s, 1);
    }
    if (this.dust) {
      this.dust.position.y = Math.sin(elapsed * 0.34) * 0.08;
      this.dust.rotation.y = Math.sin(elapsed * 0.07) * 0.05;
    }
  }
}

// ===========================================================================
// S-02 电路小屋  (sci.g34.circuit)
// ===========================================================================

type WireVisual = "present" | "missing" | "broken";
type FaultId = "wire0" | "wire1" | "wire2" | "switch" | "bulb";
type CauseId = "wire" | "switch" | "bulb";
type TermId = "w0a" | "w0b" | "w1a" | "w1b" | "w2a" | "w2b";
type MaterialId = "copper" | "eraser" | "ironNail" | "plasticRuler";

const S2_TERM_IDS: TermId[] = ["w0a", "w0b", "w1a", "w1b", "w2a", "w2b"];
const S2_WIRE_TERMS: [TermId, TermId][] = [
  ["w0a", "w0b"],
  ["w1a", "w1b"],
  ["w2a", "w2b"],
];
const S2_TERMINALS: Record<TermId, [number, number, number]> = {
  w0a: [-2.0, 1.39, 1.05],
  w0b: [-2.45, 1.39, -1.35],
  w1a: [-1.15, 1.39, -1.35],
  w1b: [1.8, 1.39, -1.35],
  w2a: [3.0, 1.39, -1.35],
  w2b: [-3.3, 1.39, 1.05],
};
const S2_TERMINAL_NAMES: Record<TermId, string> = {
  w0a: "电池 ＋ 端",
  w0b: "开关左端",
  w1a: "开关右端",
  w1b: "灯泡左端",
  w2a: "灯泡右端",
  w2b: "电池 － 端",
};
const S2_WIRE_NAMES = ["电池 ＋ → 开关", "开关 → 灯泡", "灯泡 → 电池 －"];
const S2_WIRE_NUMS = ["①", "②", "③"];
const S2_WIRE_COLORS = ["#e2603b", "#f0b03c", "#3f9d8f"];
const S2_WIRE_PATHS: [number, number, number][][] = [
  [
    [-2.0, 1.39, 1.05],
    [-2.9, 1.56, 0.55],
    [-3.05, 1.56, -0.65],
    [-2.45, 1.39, -1.35],
  ],
  [
    [-1.15, 1.39, -1.35],
    [0.32, 1.58, -2.0],
    [1.8, 1.39, -1.35],
  ],
  [
    [3.0, 1.39, -1.35],
    [3.35, 1.52, 0.3],
    [0.5, 1.62, 1.65],
    [-2.2, 1.55, 1.65],
    [-3.3, 1.39, 1.05],
  ],
];

type MatKind = "conductor" | "insulator";
const MATERIAL_DEFS: Record<MaterialId, { name: string; kind: MatKind }> = {
  copper: { name: "铜丝", kind: "conductor" },
  eraser: { name: "橡皮", kind: "insulator" },
  ironNail: { name: "铁钉", kind: "conductor" },
  plasticRuler: { name: "塑料尺", kind: "insulator" },
};
const MATERIAL_ORDER: MaterialId[] = ["copper", "eraser", "ironNail", "plasticRuler"];

interface S02RoundBase {
  prompt: string;
  sub: string;
  hints: [string, string, string];
  tags: string[];
}
interface S02CircuitRound extends S02RoundBase {
  kind: "circuit";
  missing: number[];
}
interface S02MaterialRound extends S02RoundBase {
  kind: "materials";
  targets: MaterialId[];
  purpose: { q: string; options: [string, string, string]; correct: number; tip: string };
  done: string;
}
interface S02FaultRound extends S02RoundBase {
  kind: "fault";
  fault: FaultId;
  cause: CauseId;
}
type S02Round = S02CircuitRound | S02MaterialRound | S02FaultRound;

const S02_REASONS: { id: CauseId; label: string }[] = [
  { id: "wire", label: "导线断了" },
  { id: "switch", label: "开关没有合上" },
  { id: "bulb", label: "灯泡坏了" },
];
const S02_REPAIRS: { id: CauseId; label: string }[] = [
  { id: "wire", label: "换一根导线" },
  { id: "switch", label: "把开关合上" },
  { id: "bulb", label: "换一个新灯泡" },
];
const S02_FAULT_CANDIDATES: { id: FaultId; label: string }[] = [
  { id: "wire0", label: "导线① 电池→开关" },
  { id: "wire1", label: "导线② 开关→灯泡" },
  { id: "wire2", label: "导线③ 灯泡→电池" },
  { id: "switch", label: "开关" },
  { id: "bulb", label: "灯泡" },
];
function faultLabel(id: string): string {
  return S02_FAULT_CANDIDATES.find((f) => f.id === id)?.label ?? id;
}
function causeLabel(id: string): string {
  return S02_REASONS.find((f) => f.id === id)?.label ?? id;
}

const S02_DATA: Record<string, S02Round[]> = {
  "s02-m1": [
    {
      kind: "circuit",
      missing: [0],
      prompt: "接好电池到开关的导线，再合上开关，点亮小屋。",
      sub: "点两个金色端点就能接上导线；下面的按钮也能接。",
      hints: [
        "找一找还空着的导线：电池的“＋”端和开关左端的两个金色端点还没连上。",
        "电流要从电池出发，经过开关、灯泡，再回到电池，路要连成一个圈。",
        "点“接上：电池 ＋ → 开关”，再点“合上开关”，灯就亮了。",
      ],
      tags: ["closed-loop", "wire-battery-switch", "switch-control"],
    },
    {
      kind: "circuit",
      missing: [1],
      prompt: "开关和灯泡之间还缺一根导线，把它接上。",
      sub: "接好导线后，合上开关看看灯亮不亮。",
      hints: [
        "找一找还空着的导线：开关右端到灯泡左端的两个金色端点之间少了一根线。",
        "电流要从开关流到灯泡，再从灯泡流回电池；缺一段，灯就不亮。",
        "点“接上：开关 → 灯泡”，再点“合上开关”，灯就亮了。",
      ],
      tags: ["closed-loop", "wire-switch-bulb", "switch-control"],
    },
    {
      kind: "circuit",
      missing: [0, 2],
      prompt: "还缺两段导线！把它们都接上，再合上开关。",
      sub: "两段都接通，回路才完整。",
      hints: [
        "还有两段没接：电池“＋”端到开关左端，以及灯泡右端回电池“－”端。",
        "闭合回路要一段接一段，从电池出发再回到电池，中间不能断开。",
        "先点“接上：电池 ＋ → 开关”，再点“接上：灯泡 → 电池 －”，最后合上开关。",
      ],
      tags: ["closed-loop", "two-wires", "switch-control"],
    },
  ],
  "s02-m2": [
    {
      kind: "materials",
      targets: ["copper"],
      prompt: "铜丝能让检测灯亮吗？测一测，再给它分类。",
      sub: "先点铜丝，再按“测一测”。",
      hints: [
        "先点“铜丝”，再按“测一测”，看看检测灯亮不亮。",
        "容易导电的材料叫导体，不容易导电的叫绝缘体。导线里的芯要能让电流通过。",
        "铜丝能让检测灯亮，所以是导体；它适合做导线里的芯。",
      ],
      purpose: {
        q: "铜丝适合用来做什么？",
        options: ["做导线里的芯", "包在导线外面", "做开关的手柄"],
        correct: 0,
        tip: "导线里的芯要让电流通过，要选容易导电的导体。",
      },
      done: "记录好啦：铜丝是导体，可以做导线里的芯。",
      tags: ["material-copper", "conductor", "use-wire-core"],
    },
    {
      kind: "materials",
      targets: ["eraser"],
      prompt: "橡皮能让检测灯亮吗？测一测，再给它分类。",
      sub: "先点橡皮，再按“测一测”。",
      hints: [
        "先点“橡皮”，再按“测一测”，看看检测灯亮不亮。",
        "不容易导电的材料叫绝缘体；导线外皮和开关手柄都要用绝缘体，保护我们不触电。",
        "橡皮不能导电，是绝缘体；它适合包在导线外面。",
      ],
      purpose: {
        q: "橡皮适合用来做什么？",
        options: ["做导线里的芯", "包在导线外面，保护我们", "做电池的正极"],
        correct: 1,
        tip: "导线外皮要挡住电流、保护我们，所以要选不容易导电的绝缘体。",
      },
      done: "记录好啦：橡皮是绝缘体，可以包在导线外面保护我们。",
      tags: ["material-eraser", "insulator", "use-insulation"],
    },
    {
      kind: "materials",
      targets: ["ironNail", "plasticRuler"],
      prompt: "测一测铁钉和塑料尺，把它们分到各自的盒子里。",
      sub: "两种材料都要先测一测，再分类。",
      hints: [
        "先点“铁钉”测一测、分分类；再点“塑料尺”测一测、分分类。",
        "检测灯亮的是导体（铁钉）；检测灯不亮的是绝缘体（塑料尺）。",
        "铁钉→导体，塑料尺→绝缘体；塑料尺不容易导电，能保护我们不触电。",
      ],
      purpose: {
        q: "为什么塑料尺不能做导线芯，却适合做开关手柄？",
        options: ["它不容易导电，能保护我们不触电", "它很硬，能导电", "它比铜丝更容易导电"],
        correct: 0,
        tip: "导线芯要导电，手柄要保护手：塑料尺不容易导电，正好做绝缘的手柄。",
      },
      done: "记录好啦：铁钉是导体，塑料尺是绝缘体；塑料不容易导电，能保护我们。",
      tags: ["material-iron-nail", "material-plastic-ruler", "conductor", "insulator", "use-reason"],
    },
  ],
  "s02-m3": [
    {
      kind: "fault",
      fault: "wire2",
      cause: "wire",
      prompt: "小屋的灯突然不亮了！先找出故障，再说原因，最后修好它。",
      sub: "按顺序来：点故障点 → 选原因 → 动手修。",
      hints: [
        "开关已经合上。顺着导线一段一段看：哪一段断开了？",
        "灯不亮有三种可能：导线断了、开关没合上、灯泡坏了。先看开关，再看导线，最后看灯泡。",
        "故障是导线断了：先点“导线③ 灯泡→电池”，再选“导线断了”，最后点“换一根导线”。",
      ],
      tags: ["fault-wire", "fault-wire2", "reason-wire", "repair-wire", "locate-then-reason"],
    },
    {
      kind: "fault",
      fault: "switch",
      cause: "switch",
      prompt: "灯又不亮了。这一次，问题出在哪里？",
      sub: "按顺序来：点故障点 → 选原因 → 动手修。",
      hints: [
        "先看看开关：它现在是合上的，还是断开的？",
        "开关控制电路的通断：开关断开，回路就断了，灯就不会亮。",
        "故障是开关没有合上：先点“开关”，再选“开关没有合上”，最后点“把开关合上”。",
      ],
      tags: ["fault-switch", "reason-switch", "repair-switch", "locate-then-reason"],
    },
    {
      kind: "fault",
      fault: "bulb",
      cause: "bulb",
      prompt: "最后一次排查：灯还是不亮，故障藏在哪里？",
      sub: "按顺序来：点故障点 → 选原因 → 动手修。",
      hints: [
        "导线都连着，开关也合上了。看看灯泡的玻璃，有没有发黑、破裂？",
        "灯泡坏了，即使回路闭合，灯也不会亮，需要换一个新灯泡。",
        "故障是灯泡坏了：先点“灯泡”，再选“灯泡坏了”，最后点“换一个新灯泡”。",
      ],
      tags: ["fault-bulb", "reason-bulb", "repair-bulb", "locate-then-reason"],
    },
  ],
};

const S02_MISSIONS: MissionDef[] = [
  {
    id: "s02-m1",
    templateId: "s02",
    title: "点亮小屋",
    difficulty: 1,
    summary: "接通导线、合上开关，让小屋的灯亮起来。",
    estimatedMinutes: 2,
    objectiveId: TEMPLATES_BY_ID["s02"].objectiveId,
    rounds: 3,
  },
  {
    id: "s02-m2",
    templateId: "s02",
    title: "导体检测台",
    difficulty: 2,
    summary: "测一测材料，分清导体和绝缘体，说说它们的用途。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["s02"].objectiveId,
    rounds: 3,
  },
  {
    id: "s02-m3",
    templateId: "s02",
    title: "小电工修灯",
    difficulty: 3,
    summary: "先定位故障，再说出原因，最后动手修复。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["s02"].objectiveId,
    rounds: 3,
  },
];

interface WireRuntime {
  full: THREE.Mesh;
  broken: THREE.Group;
  guide: THREE.Mesh;
  hitTube: THREE.Mesh;
}
interface MatRuntime {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  hit: THREE.Mesh;
}

class CircuitCottage extends SciGame {
  private interactives: THREE.Object3D[] = [];
  private hintMarker!: THREE.Group;
  private hintRing!: THREE.Sprite;
  private hintTag!: THREE.Sprite;

  private circuitRoot!: THREE.Group;
  private benchRoot!: THREE.Group;
  private wires: WireRuntime[] = [];
  private terminalHits: Record<string, THREE.Mesh> = {};
  private terminalGlows: Record<string, THREE.Sprite> = {};
  private switchHit!: THREE.Mesh;
  private bulbHit!: THREE.Mesh;
  private leverGroup!: THREE.Group;
  private leverAngle = 0;
  private leverTarget = 0;
  private bulbMat!: THREE.MeshStandardMaterial;
  private bulbGlow!: THREE.Sprite;
  private bulbLight!: THREE.PointLight;
  private crackGroup!: THREE.Group;
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private windowGlows: THREE.Sprite[] = [];
  private stringMat!: THREE.MeshStandardMaterial;
  private litTarget = 0;
  private litAmount = 0;
  private smoke: { mesh: THREE.Mesh; phase: number; baseX: number; baseZ: number }[] = [];
  private fireflies: THREE.Points | null = null;

  private matRuntime: Record<string, MatRuntime> = {};
  private testLedMat!: THREE.MeshStandardMaterial;
  private testLedGlow!: THREE.Sprite;
  private testLedAmount = 0;
  private testLedTarget = 0;
  private testerLabels: Record<string, THREE.Sprite> = {};

  private wireState: WireVisual[] = ["present", "present", "present"];
  private selectedTerminal: TermId | null = null;
  private switchClosed = false;
  private diagPoint: FaultId | null = null;
  private diagReason: CauseId | null = null;
  private selectedMat: MaterialId | null = null;
  private matTested: Partial<Record<MaterialId, boolean>> = {};
  private matClass: Partial<Record<MaterialId, MatKind>> = {};
  private detectorResult: "none" | "conductor" | "insulator" = "none";

  constructor(ctx: GameContext) {
    super(ctx);
    const { scene, camera, keyLight } = createGameScene(ctx.stage, {
      skyTop: "#1c2a5c",
      skyBottom: "#f2aa72",
      fog: false,
      shadows: true,
      cameraPos: [0, 4.4, 11.2],
      lookAt: [0, 1.8, -0.8],
    });
    this.scene = scene;
    this.camera = camera;
    keyLight.color.set("#ffe2bd");
    keyLight.intensity = 2.0;
    keyLight.position.set(-5, 10, 7);
  }

  start(): void {
    this.buildBackdrop();
    this.buildTable();
    this.buildCircuit();
    this.buildBench();
    this.buildHintMarker();
    this.mount(`
      <div class="game-panel sci-panel sci-wide sci-s02" style="--accent:#2fa58c;--accent-soft:#dcf5ee;--accent-ink:#0d5f50;--accent2:#1e7a66">
        <div class="sci-head">
          <span class="sci-badge" data-badge></span>
          <div style="flex:1;min-width:0">
            <div class="game-prompt" data-prompt></div>
            <div class="game-sub" data-sub></div>
          </div>
        </div>
        <div class="sci-body" data-ctl></div>
        <div class="game-feedback-line" data-fb data-tone="info" aria-live="polite"></div>
      </div>`);
    this.bindPanel();
    this.cleanups.push(
      installTapPicker(
        this.ctx.stage.canvas,
        () => this.camera,
        () => this.interactives,
        () => {
          /* per-object onPick handlers are installed with setPickable */
        },
        { enabled: () => !this.locked && !this.finishing, hoverCursor: true },
      ),
    );
    this.resetRoundState();
    this.setupRound();
  }

  onResize(): void {
    this.frameCamera();
  }

  private frameCamera(): void {
    const r = this.currentRound();
    if (r.kind === "materials") {
      // the test bench is the star of this mission: zoom in on the materials & tester
      fitCameraBand(this.camera, this.root, this.ctx.stage.width, this.ctx.stage.height, {
        contentW: 8.6,
        contentH: 3.4,
        center: [0, 1.95, 0.45],
        azimuth: 0,
        elevation: 21,
        fov: 42,
        fillH: 0.9,
      });
      return;
    }
    fitCameraBand(this.camera, this.root, this.ctx.stage.width, this.ctx.stage.height, {
      contentW: 11.6,
      contentH: 5.7,
      center: [0, 2.2, -0.6],
      azimuth: 0,
      elevation: 17,
      fov: 42,
      fillH: 0.9,
    });
  }

  private currentRound(): S02Round {
    const data = S02_DATA[this.missionId] ?? S02_DATA["s02-m1"];
    return data[Math.min(this.roundIndex, data.length - 1)];
  }

  // ---- backdrop -------------------------------------------------------------

  private buildBackdrop(): void {
    const g = new THREE.Group();
    this.scene.add(g);
    // ground
    const ground = new THREE.Mesh(new THREE.CircleGeometry(34, 40), std("#3d614d", { roughness: 0.98, flat: false }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    g.add(ground);
    for (const [x, z, r, color] of [
      [-5.2, 1.6, 2.4, "#456d56"],
      [5.6, 0.4, 2.8, "#3a5c49"],
      [0, 5.2, 3.0, "#456d56"],
    ] as [number, number, number, string][]) {
      const patch = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(x, 0.005, z);
      g.add(patch);
    }

    // ---- cottage ----
    const house = new THREE.Group();
    house.position.set(0, 0, -4.0);
    g.add(house);
    const wall = std("#f1dfc0", { roughness: 0.9 });
    const timber = std("#7a4a2c", { roughness: 0.86 });
    const roof = std("#7c3b41", { roughness: 0.82 });
    addMesh(house, new THREE.BoxGeometry(4.4, 2.8, 2.8), wall, [0, 1.4, 0]);
    for (const x of [-2.18, 2.18]) addMesh(house, new THREE.BoxGeometry(0.16, 2.8, 0.14), timber, [x, 1.4, 1.42]);
    addMesh(house, new THREE.BoxGeometry(4.4, 0.16, 0.14), timber, [0, 2.74, 1.42]);
    addMesh(house, new THREE.BoxGeometry(4.4, 0.18, 0.14), timber, [0, 0.11, 1.42]);
    addMesh(house, new THREE.BoxGeometry(0.16, 2.7, 0.14), timber, [0, 1.4, 1.42], [0, 0, 0], [1, 1, 1]);
    // roof slabs + ridge
    addMesh(house, new THREE.BoxGeometry(3.05, 0.24, 3.32), roof, [-1.2, 3.52, 0], [0, 0, 0.62]);
    addMesh(house, new THREE.BoxGeometry(3.05, 0.24, 3.32), roof, [1.2, 3.52, 0], [0, 0, -0.62]);
    addMesh(house, new THREE.BoxGeometry(0.22, 0.22, 3.38), std("#5c2b30", { roughness: 0.82 }), [0, 4.36, 0]);
    // gables (front & back)
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-2.2, 2.8);
    gableShape.lineTo(2.2, 2.8);
    gableShape.lineTo(0, 4.28);
    gableShape.closePath();
    for (const z of [1.405, -1.405]) {
      const gable = new THREE.Mesh(new THREE.ShapeGeometry(gableShape), std("#f1dfc0", { roughness: 0.9, side: THREE.DoubleSide }));
      gable.position.set(0, 0, z);
      gable.castShadow = true;
      house.add(gable);
    }
    // chimney
    addMesh(house, new THREE.BoxGeometry(0.52, 1.15, 0.52), std("#8a5848", { roughness: 0.9 }), [1.45, 3.95, -0.35]);
    addMesh(house, new THREE.BoxGeometry(0.66, 0.14, 0.66), std("#6d4236", { roughness: 0.9 }), [1.45, 4.56, -0.35]);

    // door
    addMesh(house, new THREE.BoxGeometry(0.74, 1.32, 0.12), std("#5d3a27", { roughness: 0.85 }), [0.5, 0.67, 1.44]);
    addMesh(house, new THREE.BoxGeometry(0.86, 0.1, 0.16), timber, [0.5, 1.38, 1.45]);
    addMesh(house, new THREE.SphereGeometry(0.055, 8, 6), std("#f0c766", { roughness: 0.35, metalness: 0.5 }), [0.74, 0.7, 1.52]);

    // windows (emissive, lit by the circuit)
    for (const [wx, wy] of [
      [-1.22, 1.78],
      [1.5, 1.78],
    ] as [number, number][]) {
      const wm = new THREE.MeshStandardMaterial({ color: "#ffd98c", emissive: "#ffb347", emissiveIntensity: 0.05, roughness: 0.5 });
      this.windowMats.push(wm);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.96), wm);
      pane.position.set(wx, wy, 1.435);
      house.add(pane);
      // frame + cross bars
      addMesh(house, new THREE.BoxGeometry(1.02, 0.09, 0.12), timber, [wx, wy + 0.52, 1.44]);
      addMesh(house, new THREE.BoxGeometry(1.02, 0.09, 0.12), timber, [wx, wy - 0.52, 1.44]);
      addMesh(house, new THREE.BoxGeometry(0.09, 1.14, 0.12), timber, [wx - 0.48, wy, 1.44]);
      addMesh(house, new THREE.BoxGeometry(0.09, 1.14, 0.12), timber, [wx + 0.48, wy, 1.44]);
      addMesh(house, new THREE.BoxGeometry(0.05, 1.0, 0.06), timber, [wx, wy, 1.46]);
      addMesh(house, new THREE.BoxGeometry(0.88, 0.05, 0.06), timber, [wx, wy, 1.46]);
      const glow = addGlow(house, makeGlowTexture("rgba(255,236,178,0.95)", "rgba(255,190,96,0.55)"), 0xffc978, 2.6, [wx, wy, 1.85]);
      glow.material.opacity = 0;
      this.windowGlows.push(glow);
    }

    // ---- trees & bushes ----
    const trunkMat = std("#6b452b", { roughness: 0.9 });
    const leafA = std("#3f7650", { roughness: 0.95 });
    const leafB = std("#4f8a5c", { roughness: 0.95 });
    const leafC = std("#356848", { roughness: 0.95 });
    const makeTree = (x: number, z: number, s: number): void => {
      const t = new THREE.Group();
      t.position.set(x, 0, z);
      t.scale.setScalar(s);
      addMesh(t, new THREE.CylinderGeometry(0.2, 0.34, 1.9, 8), trunkMat, [0, 0.95, 0]);
      addMesh(t, new THREE.IcosahedronGeometry(1.25, 1), leafA, [0, 2.55, 0], [0, 0.4, 0], [1, 0.95, 1]);
      addMesh(t, new THREE.IcosahedronGeometry(0.95, 1), leafB, [-0.85, 2.25, 0.2], [0.3, 0, 0.2]);
      addMesh(t, new THREE.IcosahedronGeometry(0.85, 1), leafC, [0.8, 2.15, -0.1], [0, 0.6, 0]);
      addMesh(t, new THREE.IcosahedronGeometry(0.7, 1), leafB, [0.2, 3.25, 0.1], [0.2, 0.2, 0]);
      g.add(t);
      addSoftShadow(this.scene, x, z, 1.5 * s);
    };
    makeTree(-5.4, -3.6, 1.2);
    makeTree(5.5, -3.4, 1.32);
    makeTree(-6.7, 0.5, 1.02);
    makeTree(6.9, 0.9, 1.1);
    const bushMat = std("#457a55", { roughness: 0.95 });
    for (const [x, z, r] of [
      [-4.4, -1.6, 0.65],
      [4.5, -1.3, 0.72],
      [-4.9, 2.2, 0.58],
      [4.8, 2.6, 0.62],
      [-2.9, -2.9, 0.5],
      [3.2, -2.9, 0.55],
    ] as [number, number, number][]) {
      addMesh(g, new THREE.IcosahedronGeometry(r, 1), bushMat, [x, r * 0.62, z], [0, x, 0], [1.15, 0.8, 1]);
    }

    // ---- string lights on two poles ----
    for (const x of [-4.1, 4.1]) {
      addMesh(g, new THREE.CylinderGeometry(0.05, 0.075, 3.95, 7), timber, [x, 1.98, -2.25]);
      addMesh(g, new THREE.SphereGeometry(0.1, 8, 6), std("#d9a441", { roughness: 0.4, metalness: 0.5 }), [x, 4.02, -2.25]);
    }
    this.stringMat = std("#f6e3b0", { emissive: "#ffc56a", emissiveIntensity: 0.18, roughness: 0.5 });
    const bulbs = 11;
    for (let i = 1; i <= bulbs; i++) {
      const t = i / (bulbs + 1);
      const x = -4.1 + 8.2 * t;
      const y = 3.82 - 0.62 * Math.sin(Math.PI * t);
      addMesh(g, new THREE.SphereGeometry(0.085, 8, 6), this.stringMat, [x, y, -2.25]).castShadow = false;
    }

    // ---- stars & moon ----
    const starPos = new Float32Array(110 * 3);
    let seed = 11;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 110; i++) {
      starPos[i * 3] = (rnd() - 0.5) * 40;
      starPos[i * 3 + 1] = 6 + rnd() * 12;
      starPos[i * 3 + 2] = -16 - rnd() * 14;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xfff3d0, size: 0.16, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    g.add(stars);
    const moon = addMesh(g, new THREE.SphereGeometry(0.8, 18, 12), std("#fff0c4", { emissive: "#ffe1a0", emissiveIntensity: 1.15, roughness: 0.8, flat: false }), [-6.2, 7.6, -14], undefined, undefined);
    moon.castShadow = false;
    addGlow(g, makeGlowTexture("rgba(255,238,190,0.95)", "rgba(255,220,150,0.4)"), 0xffe6b0, 5.2, [-6.2, 7.6, -14]);

    // chimney smoke
    const smokeMat = std("#cfd5da", { transparent: true, opacity: 0.34, roughness: 1, flat: false });
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), smokeMat);
      m.position.set(1.45, 4.9, -4.35);
      m.castShadow = false;
      g.add(m);
      this.smoke.push({ mesh: m, phase: i / 5, baseX: 1.45, baseZ: -4.35 });
    }

    // fireflies
    const ffCount = 34;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      ffPos[i * 3] = (rnd() - 0.5) * 15;
      ffPos[i * 3 + 1] = 0.5 + rnd() * 2.2;
      ffPos[i * 3 + 2] = -1.5 + rnd() * 7.5;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
    this.fireflies = new THREE.Points(ffGeo, new THREE.PointsMaterial({ color: 0xffe6a0, size: 0.075, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    this.scene.add(this.fireflies);
  }

  private buildTable(): void {
    const g = new THREE.Group();
    this.scene.add(g);
    const wood = std("#7a5136", { roughness: 0.84 });
    const woodDark = std("#5a3a26", { roughness: 0.88 });
    const top = addMesh(g, new THREE.BoxGeometry(9.2, 0.26, 5.3), wood, [0, 1.02, 0.25]);
    top.receiveShadow = true;
    addMesh(g, new THREE.BoxGeometry(9.3, 0.12, 0.18), woodDark, [0, 1.06, 2.92]);
    addMesh(g, new THREE.BoxGeometry(9.3, 0.12, 0.18), woodDark, [0, 1.06, -2.42]);
    for (const x of [-4.2, 4.2]) {
      for (const z of [-2.2, 2.7]) addMesh(g, new THREE.BoxGeometry(0.28, 1.9, 0.28), woodDark, [x, 0.0, z]);
    }
    addMesh(g, new THREE.BoxGeometry(8.8, 0.5, 0.14), woodDark, [0, 0.5, 2.78]);
  }

  // ---- circuit scene --------------------------------------------------------

  private buildCircuit(): void {
    const root = new THREE.Group();
    root.name = "circuit";
    this.circuitRoot = root;
    this.scene.add(root);
    // board
    addMesh(root, new THREE.BoxGeometry(8.4, 0.08, 4.4), std("#1f4a44", { roughness: 0.68 }), [0, 1.19, 0.2]);
    addMesh(root, new THREE.BoxGeometry(8.44, 0.03, 0.06), std("#d9a441", { roughness: 0.4, metalness: 0.55 }), [0, 1.235, -1.98]);
    addMesh(root, new THREE.BoxGeometry(8.44, 0.03, 0.06), std("#d9a441", { roughness: 0.4, metalness: 0.55 }), [0, 1.235, 2.38]);
    for (const x of [-4.19, 4.19]) addMesh(root, new THREE.BoxGeometry(0.06, 0.03, 4.38), std("#d9a441", { roughness: 0.4, metalness: 0.55 }), [x, 1.235, 0.2]);

    // battery
    const battery = new THREE.Group();
    root.add(battery);
    addMesh(battery, new THREE.CylinderGeometry(0.31, 0.31, 1.5, 18), std("#39698a", { roughness: 0.42, metalness: 0.3, flat: false }), [-2.65, 1.6, 0.55], [0, 0, Math.PI / 2]);
    const copper = std("#d9a45a", { roughness: 0.32, metalness: 0.75, flat: false });
    addMesh(battery, new THREE.CylinderGeometry(0.32, 0.32, 0.15, 18), copper, [-1.88, 1.6, 0.55], [0, 0, Math.PI / 2]);
    addMesh(battery, new THREE.CylinderGeometry(0.32, 0.32, 0.15, 18), copper, [-3.42, 1.6, 0.55], [0, 0, Math.PI / 2]);
    addMesh(battery, new THREE.CylinderGeometry(0.318, 0.318, 0.26, 18), std("#223b4c", { roughness: 0.6, flat: false }), [-2.65, 1.6, 0.55], [0, 0, Math.PI / 2]);
    const batLabel = makeLabel("电池", { height: 0.27, bg: "#fff7e6", color: "#274a45", fontPx: 50, paddingX: 20, paddingY: 10, borderColor: "rgba(39,74,69,.16)" });
    batLabel.position.set(-2.65, 2.12, 0.55);
    root.add(batLabel);
    for (const [id, txt] of [
      ["w0a", "＋"],
      ["w2b", "－"],
    ] as [TermId, string][]) {
      const p = S2_TERMINALS[id];
      const plus = makeLabel(txt, { height: 0.26, bg: "#fff4d6", color: id === "w0a" ? "#b04a25" : "#284d4b", fontPx: 54, paddingX: 16, paddingY: 8 });
      plus.position.set(p[0], 1.87, p[2] + 0.02);
      root.add(plus);
    }

    // switch
    addMesh(root, new THREE.BoxGeometry(1.58, 0.16, 0.8), std("#2f514c", { roughness: 0.6 }), [-1.8, 1.3, -1.35]);
    addMesh(root, new THREE.BoxGeometry(1.7, 0.08, 0.9), std("#d9a441", { roughness: 0.4, metalness: 0.55 }), [-1.8, 1.23, -1.35]);
    this.leverGroup = new THREE.Group();
    this.leverGroup.position.set(-2.45, 1.44, -1.35);
    root.add(this.leverGroup);
    addMesh(this.leverGroup, new THREE.BoxGeometry(1.16, 0.09, 0.17), std("#e3b45d", { roughness: 0.35, metalness: 0.65 }), [0.58, 0, 0]);
    addMesh(this.leverGroup, new THREE.SphereGeometry(0.13, 10, 8), std("#e2603b", { roughness: 0.45 }), [1.14, 0.1, 0]);
    addMesh(this.leverGroup, new THREE.CylinderGeometry(0.06, 0.06, 0.26, 8), std("#d9a441", { roughness: 0.4, metalness: 0.6 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
    const swLabel = makeLabel("开关", { height: 0.27, bg: "#fff7e6", color: "#274a45", fontPx: 50, paddingX: 20, paddingY: 10, borderColor: "rgba(39,74,69,.16)" });
    swLabel.position.set(-1.8, 2.24, -1.42);
    root.add(swLabel);

    // bulb
    addMesh(root, new THREE.CylinderGeometry(0.36, 0.41, 0.17, 16), std("#b98a3c", { roughness: 0.38, metalness: 0.6 }), [2.4, 1.34, -1.35]);
    addMesh(root, new THREE.CylinderGeometry(0.14, 0.17, 0.26, 12), std("#b98a3c", { roughness: 0.38, metalness: 0.6 }), [2.4, 1.52, -1.35]);
    this.bulbMat = new THREE.MeshStandardMaterial({ color: "#f4ecd8", emissive: "#ffcb6a", emissiveIntensity: 0.04, roughness: 0.16, metalness: 0.0, transparent: true, opacity: 0.94 });
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.35, 20, 14), this.bulbMat);
    glass.position.set(2.4, 1.87, -1.35);
    glass.castShadow = true;
    root.add(glass);
    addMesh(root, new THREE.TorusGeometry(0.1, 0.016, 6, 14), std("#7c5a3a", { roughness: 0.5 }), [2.4, 1.86, -1.35], [Math.PI / 2, 0, 0]);
    this.crackGroup = new THREE.Group();
    const crackMat = new THREE.MeshBasicMaterial({ color: 0x2a2622, transparent: true, opacity: 0.82 });
    for (const [rx, ry, rz, px, py] of [
      [0.4, 0.2, 0.5, -0.03, 0.05],
      [-0.5, 0.5, 0.2, 0.1, -0.06],
      [0.3, -0.5, 0.2, -0.12, -0.02],
      [0.1, 0.7, 0.6, 0.02, 0.1],
    ] as [number, number, number, number, number][]) {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.022, 0.016), crackMat);
      crack.position.set(2.4 + px, 1.87 + py, -1.02);
      crack.rotation.set(rx, ry, rz);
      this.crackGroup.add(crack);
    }
    this.crackGroup.visible = false;
    root.add(this.crackGroup);
    const bulbLabel = makeLabel("灯泡", { height: 0.27, bg: "#fff7e6", color: "#274a45", fontPx: 50, paddingX: 20, paddingY: 10, borderColor: "rgba(39,74,69,.16)" });
    bulbLabel.position.set(2.4, 2.56, -1.35);
    root.add(bulbLabel);
    this.bulbGlow = addGlow(root, makeGlowTexture("rgba(255,240,196,0.98)", "rgba(255,196,96,0.55)"), 0xffd07a, 2.9, [2.4, 1.87, -1.2]);
    this.bulbGlow.material.opacity = 0;
    this.bulbLight = new THREE.PointLight(0xffc978, 0, 9, 2);
    this.bulbLight.position.set(2.4, 2.0, -1.0);
    root.add(this.bulbLight);
    this.bulbHit = this.makeHit(new THREE.SphereGeometry(0.72, 8, 6), [2.4, 1.86, -1.35], "bulb");
    root.add(this.bulbHit);
    this.switchHit = this.makeHit(new THREE.SphereGeometry(0.74, 8, 6), [-1.8, 1.56, -1.35], "switch");
    root.add(this.switchHit);

    // terminals
    for (const id of S2_TERM_IDS) {
      const [x, y, z] = S2_TERMINALS[id];
      addMesh(root, new THREE.CylinderGeometry(0.075, 0.1, 0.19, 10), std("#d9a441", { roughness: 0.32, metalness: 0.7 }), [x, y - 0.07, z]);
      addMesh(root, new THREE.SphereGeometry(0.105, 10, 8), std("#f0c766", { roughness: 0.28, metalness: 0.7 }), [x, y + 0.04, z]);
      const glow = addGlow(root, makeGlowTexture("rgba(255,244,196,0.95)", "rgba(255,200,90,0.5)"), 0xffd77a, 0.7, [x, y + 0.08, z]);
      glow.material.opacity = 0;
      this.terminalGlows[id] = glow;
      const hit = this.makeHit(new THREE.SphereGeometry(0.36, 8, 6), [x, y + 0.02, z], id);
      root.add(hit);
      this.terminalHits[id] = hit;
    }

    // wires
    for (let i = 0; i < 3; i++) {
      const pts = S2_WIRE_PATHS[i].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(pts);
      const wireMat = std(S2_WIRE_COLORS[i], { roughness: 0.55, flat: false });
      const full = new THREE.Mesh(new THREE.TubeGeometry(curve, 44, 0.058, 8, false), wireMat);
      full.castShadow = true;
      root.add(full);
      // broken halves
      const sampled = curve.getPoints(44);
      const halfA = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sampled.slice(0, 17)), 24, 0.058, 8, false), wireMat);
      const halfB = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sampled.slice(27)), 24, 0.058, 8, false), wireMat);
      halfA.castShadow = true;
      halfB.castShadow = true;
      const broken = new THREE.Group();
      broken.add(halfA, halfB);
      broken.visible = false;
      root.add(broken);
      // ghost guide for missing wires
      const guide = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 36, 0.02, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xfff2cf, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false }),
      );
      root.add(guide);
      // fat invisible hit tube (used only while diagnosing)
      const hitTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.24, 6, false), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
      hitTube.visible = true;
      setPickable(hitTube, () => this.handle3DPick(`wire${i}`), `wire${i}`);
      root.add(hitTube);
      this.wires.push({ full, broken, guide, hitTube });
    }
  }

  private makeHit(geo: THREE.BufferGeometry, pos: [number, number, number], id: string): THREE.Mesh {
    const hit = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    hit.position.set(pos[0], pos[1], pos[2]);
    setPickable(hit, () => this.handle3DPick(id), id);
    return hit;
  }

  // ---- material test bench ---------------------------------------------------

  private buildBench(): void {
    const root = new THREE.Group();
    root.name = "bench";
    this.benchRoot = root;
    root.visible = false;
    this.scene.add(root);
    addMesh(root, new THREE.BoxGeometry(8.3, 0.07, 4.3), std("#eadfc4", { roughness: 0.94 }), [0, 1.26, 0.2]);

    // tester unit
    addMesh(root, new THREE.BoxGeometry(2.7, 0.56, 0.98), std("#26424a", { roughness: 0.42, metalness: 0.28 }), [0, 1.56, -0.75]);
    addMesh(root, new THREE.BoxGeometry(2.3, 0.1, 0.98), std("#31545c", { roughness: 0.42, metalness: 0.28 }), [0, 1.87, -0.75]);
    addMesh(root, new THREE.BoxGeometry(1.65, 0.34, 0.05), std("#f5ead2", { roughness: 0.6 }), [0, 1.58, -0.245]);
    for (let i = 0; i < 5; i++) addMesh(root, new THREE.BoxGeometry(0.035, 0.16, 0.02), std("#7a8a83", { roughness: 0.6 }), [-0.52 + i * 0.26, 1.64, -0.21]);
    addMesh(root, new THREE.CylinderGeometry(0.075, 0.075, 0.07, 12), std("#d9e2da", { roughness: 0.3, metalness: 0.5 }), [-0.85, 1.58, -0.18], [Math.PI / 2, 0, 0]);
    this.testLedMat = new THREE.MeshStandardMaterial({ color: "#9be7bd", emissive: "#4fe39a", emissiveIntensity: 0.05, roughness: 0.3 });
    addMesh(root, new THREE.SphereGeometry(0.15, 12, 9), this.testLedMat, [0.85, 1.99, -0.7]).castShadow = false;
    addMesh(root, new THREE.CylinderGeometry(0.2, 0.22, 0.08, 14), std("#b98a3c", { roughness: 0.38, metalness: 0.6 }), [0.85, 1.88, -0.7]);
    this.testLedGlow = addGlow(root, makeGlowTexture("rgba(206,255,224,0.95)", "rgba(80,230,150,0.5)"), 0x86f2b6, 1.0, [0.85, 1.99, -0.65]);
    this.testLedGlow.material.opacity = 0;
    const testerTitle = makeLabel("检测器", { height: 0.25, bg: "#fff7e6", color: "#274a45", fontPx: 50, paddingX: 20, paddingY: 10, borderColor: "rgba(39,74,69,.16)" });
    testerTitle.position.set(-0.35, 2.28, -0.75);
    root.add(testerTitle);
    for (const [key, text, bg, color, border] of [
      ["none", "先测一测", "#fff7e6", "#3b5a55", "rgba(39,74,69,.16)"],
      ["conductor", "通路 · 检测灯亮", "#dff5e9", "#0d6b54", "#6fd0b2"],
      ["insulator", "断路 · 检测灯不亮", "#f2e9dd", "#7a5a45", "#cfb79f"],
    ] as [string, string, string, string, string][]) {
      const sp = makeLabel(text, { height: 0.4, bg, color, borderColor: border, fontPx: 52, paddingX: 26, paddingY: 14, fontWeight: 800 });
      sp.position.set(0, 2.75, -0.75);
      sp.visible = key === "none";
      root.add(sp);
      this.testerLabels[key] = sp;
    }
    // probes & cables
    const red = std("#e2603b", { roughness: 0.55 });
    const black = std("#2c3438", { roughness: 0.55 });
    const mkCable = (pts: [number, number, number][], color: string, mat: THREE.Material): void => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      addMesh(root, new THREE.TubeGeometry(curve, 26, 0.028, 6, false), mat, [0, 0, 0]);
      const end = pts[pts.length - 1];
      addMesh(root, new THREE.CylinderGeometry(0.055, 0.04, 0.36, 8), mat, [end[0], end[1] + 0.1, end[2]], [0.5, 0, 0.2]);
      void color;
    };
    mkCable(
      [
        [-0.85, 1.55, -0.3],
        [-1.5, 1.36, 0.2],
        [-1.1, 1.38, 0.62],
      ],
      "#e2603b",
      red,
    );
    mkCable(
      [
        [0.85, 1.55, -0.3],
        [1.5, 1.36, 0.2],
        [1.1, 1.38, 0.62],
      ],
      "#2c3438",
      black,
    );

    // material models (positions assigned per round)
    for (const id of MATERIAL_ORDER) {
      const rt = this.buildMaterial(id);
      root.add(rt.group);
      this.matRuntime[id] = rt;
    }
  }

  private buildMaterial(id: MaterialId): MatRuntime {
    const g = new THREE.Group();
    if (id === "copper") {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * Math.PI * 5.4;
        pts.push(new THREE.Vector3(Math.cos(t) * 0.27, 0.24 + (i / 40) * 0.5, Math.sin(t) * 0.2));
      }
      addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.04, 6, false), std("#d98a4a", { metalness: 0.82, roughness: 0.28, flat: false }), [0, 0, 0]);
    } else if (id === "eraser") {
      addMesh(g, new THREE.BoxGeometry(0.86, 0.34, 0.54), std("#f29a9c", { roughness: 0.8 }), [0, 0.18, 0]);
      addMesh(g, new THREE.BoxGeometry(0.36, 0.36, 0.56), std("#f6efdc", { roughness: 0.85 }), [-0.14, 0.18, 0]);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.04, 0.56), std("#2762a0", { roughness: 0.7 }), [-0.14, 0.37, 0]);
    } else if (id === "ironNail") {
      const iron = std("#c3ccd2", { metalness: 0.82, roughness: 0.3, flat: false });
      addMesh(g, new THREE.CylinderGeometry(0.045, 0.045, 0.98, 10), iron, [0.02, 0.2, 0], [0, 0, Math.PI / 2]);
      addMesh(g, new THREE.CylinderGeometry(0.14, 0.14, 0.07, 12), iron, [-0.5, 0.2, 0], [0, 0, Math.PI / 2]);
      addMesh(g, new THREE.ConeGeometry(0.05, 0.2, 10), iron, [0.6, 0.2, 0], [0, 0, -Math.PI / 2]);
    } else {
      addMesh(g, new THREE.BoxGeometry(1.05, 0.07, 0.3), std("#8fc9e2", { roughness: 0.28, metalness: 0.05, opacity: 0.9 }), [0, 0.14, 0]);
      for (let i = 0; i < 9; i++) addMesh(g, new THREE.BoxGeometry(0.02, 0.075, i % 2 === 0 ? 0.16 : 0.1), std("#335d70", { roughness: 0.6 }), [-0.42 + i * 0.105, 0.14, 0.05 ]);
    }
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 30), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.03;
    ring.visible = false;
    g.add(ring);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.72, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    hit.position.set(0, 0.32, 0);
    setPickable(hit, () => this.handle3DPick(`mat:${id}`), `mat:${id}`);
    g.add(hit);
    const label = makeLabel(MATERIAL_DEFS[id].name, { height: 0.33, bg: "#fff7e6", color: "#274a45", fontPx: 50, paddingX: 22, paddingY: 11, borderColor: "rgba(39,74,69,.16)" });
    label.position.set(0, 0.98, 0.14);
    g.add(label);
    g.position.set(0, 1.3, 0.95);
    return { group: g, ring, ringMat, hit };
  }

  private buildHintMarker(): void {
    this.hintMarker = new THREE.Group();
    this.hintRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeRingTexture("#ffe08a"), transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false }));
    this.hintRing.scale.set(1.5, 1.5, 1);
    this.hintRing.renderOrder = 20;
    this.hintTag = makeLabel("看这里", { height: 0.34, bg: "#fff2c8", color: "#7a4a06", borderColor: "#edb443", fontPx: 48, paddingX: 24, paddingY: 12, depthTest: false });
    this.hintTag.position.set(0, 0.82, 0);
    this.hintTag.renderOrder = 21;
    this.hintMarker.add(this.hintRing, this.hintTag);
    this.hintMarker.visible = false;
    this.scene.add(this.hintMarker);
  }

  // ---- 3D picking -----------------------------------------------------------

  private handle3DPick(id: string): void {
    if (this.locked || this.finishing) return;
    const r = this.currentRound();
    if (r.kind === "circuit") {
      if (id === "switch") this.toggleSwitch();
      else if ((S2_TERM_IDS as string[]).includes(id)) this.pickTerminal(id as TermId);
      return;
    }
    if (r.kind === "materials") {
      if (id.startsWith("mat:")) this.selectMaterial(id.slice(4) as MaterialId);
      return;
    }
    if (["wire0", "wire1", "wire2", "switch", "bulb"].includes(id)) this.pickFault(id as FaultId);
  }

  private setCircuitRootVisible(on: boolean): void {
    this.circuitRoot.visible = on;
  }

  // ---- M1: circuit flow -----------------------------------------------------

  private applyWireStates(): void {
    for (let i = 0; i < this.wires.length; i++) {
      const w = this.wires[i];
      const state = this.wireState[i];
      w.full.visible = state === "present";
      w.broken.visible = state === "broken";
      w.guide.visible = state === "missing";
      if (w.guide.visible) {
        const mat = w.guide.material as THREE.MeshBasicMaterial;
        mat.opacity = this.hintLevel >= 1 ? 0.5 : 0.2;
      }
    }
  }

  private refreshTerminalGlow(): void {
    const r = this.currentRound();
    const isCircuit = r.kind === "circuit";
    const hintTerms = new Set<string>();
    if (isCircuit && this.hintLevel >= 1) {
      for (const wi of r.missing) {
        if (this.wireState[wi] === "missing") S2_WIRE_TERMS[wi].forEach((t) => hintTerms.add(t));
      }
    }
    for (const id of S2_TERM_IDS) {
      const glow = this.terminalGlows[id];
      if (!glow) continue;
      let op = 0;
      if (isCircuit) {
        if (this.selectedTerminal === id) op = 0.95;
        else if (hintTerms.has(id)) op = 0.7;
      }
      glow.material.opacity = op;
    }
  }

  private pickTerminal(id: TermId): void {
    const r = this.currentRound();
    if (r.kind !== "circuit" || this.locked) return;
    const wi = S2_WIRE_TERMS.findIndex((pair) => pair.includes(id));
    if (wi < 0) return;
    if (this.wireState[wi] === "present") {
      this.ctx.sfx("tap");
      this.setFeedback(`导线${S2_WIRE_NUMS[wi]}已经接好了，找找还缺哪一段。`, "info");
      return;
    }
    if (!this.selectedTerminal) {
      this.selectedTerminal = id;
      this.ctx.sfx("tap");
      this.setFeedback(`已选：${S2_TERMINAL_NAMES[id]}，再点另一个金色端点。`, "info");
      this.refreshTerminalGlow();
      this.render();
      return;
    }
    if (this.selectedTerminal === id) {
      this.selectedTerminal = null;
      this.ctx.sfx("tap");
      this.setFeedback("取消选择。再点一个金色端点。", "info");
      this.refreshTerminalGlow();
      this.render();
      return;
    }
    const a = this.selectedTerminal;
    const b = id;
    const match = S2_WIRE_TERMS.findIndex(([t0, t1]) => (t0 === a && t1 === b) || (t0 === b && t1 === a));
    this.selectedTerminal = null;
    if (match >= 0 && this.wireState[match] === "missing") {
      this.connectWire(match);
      return;
    }
    this.noteError("这两个端点不是同一段导线的两端，再找找看。", "wrong-pair");
    this.refreshTerminalGlow();
    this.render();
  }

  private connectWire(w: number): void {
    if (this.locked || this.wireState[w] !== "missing") return;
    this.wireState[w] = "present";
    this.selectedTerminal = null;
    this.ctx.sfx("pop");
    this.applyWireStates();
    this.refreshTerminalGlow();
    this.setFeedback(`导线${S2_WIRE_NUMS[w]}接好啦！${this.switchClosed ? "" : "再合上开关试试。"}`, "good");
    this.render();
    this.checkCircuit();
  }

  private toggleSwitch(): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (r.kind !== "circuit") return;
    const next = !this.switchClosed;
    this.switchClosed = next;
    this.leverTarget = next ? 0 : 0.95;
    this.ctx.sfx("tap");
    if (next) {
      const complete = this.wireState.every((s) => s === "present");
      if (!complete) {
        this.noteError("开关合上了，灯还没亮。顺着回路找一找，哪里还没接通？", "open-loop");
        this.setCircuitLit(false);
        this.render();
        return;
      }
      this.setFeedback("开关合上啦，回路接通，灯亮了！", "good");
    } else {
      this.setCircuitLit(false);
      this.setFeedback("开关断开了，回路断开，灯就灭了。", "info");
    }
    this.render();
    this.checkCircuit();
  }

  private checkCircuit(): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (r.kind !== "circuit") return;
    const complete = this.wireState.every((s) => s === "present");
    const lit = complete && this.switchClosed;
    this.setCircuitLit(lit);
    if (lit) {
      this.completeRound("灯亮啦！电流从电池出发，经过开关、灯泡，又回到电池，形成了闭合回路。", r.tags);
    }
  }

  // ---- M2: materials flow ---------------------------------------------------

  private materialRound(): S02MaterialRound | null {
    const r = this.currentRound();
    return r.kind === "materials" ? r : null;
  }

  private selectMaterial(id: MaterialId): void {
    if (this.locked) return;
    const r = this.materialRound();
    if (!r || !r.targets.includes(id)) return;
    this.selectedMat = id;
    this.detectorResult = this.matTested[id] ? MATERIAL_DEFS[id].kind : "none";
    this.ctx.sfx("tap");
    const def = MATERIAL_DEFS[id];
    if (this.matClass[id]) this.setFeedback(`${def.name}已经分好类啦。`, "info");
    else if (this.matTested[id]) this.setFeedback(`已测过：${def.kind === "conductor" ? "检测灯亮，容易导电" : "检测灯不亮，不容易导电"}。`, "info");
    else this.setFeedback(`已选：${def.name}。按“测一测”看看它能不能导电。`, "info");
    this.updateBenchVisuals();
    this.render();
  }

  private runTest(): void {
    if (this.locked) return;
    const r = this.materialRound();
    if (!r) return;
    if (!this.selectedMat) {
      this.setFeedback("先点一种材料，再按“测一测”。", "info");
      this.pulseEl("[data-mats]");
      return;
    }
    const id = this.selectedMat;
    const def = MATERIAL_DEFS[id];
    const first = !this.matTested[id];
    this.matTested[id] = true;
    this.detectorResult = def.kind;
    this.ctx.sfx(first ? "pop" : "tap");
    this.setFeedback(
      def.kind === "conductor" ? `检测灯亮了！${def.name}容易导电。` : `检测灯没有亮。${def.name}不容易导电。`,
      "info",
    );
    this.updateBenchVisuals();
    this.render();
    if (first) {
      this.schedule(420, () => {
        if (!this.locked && this.selectedMat === id && !this.matClass[id]) {
          this.pulseEl('[data-act="class:conductor"]');
          this.pulseEl('[data-act="class:insulator"]');
        }
      });
    }
  }

  private classify(kind: MatKind): void {
    if (this.locked) return;
    const r = this.materialRound();
    if (!r) return;
    if (!this.selectedMat) {
      this.setFeedback("先点一种材料。", "info");
      return;
    }
    const id = this.selectedMat;
    const def = MATERIAL_DEFS[id];
    if (!this.matTested[id]) {
      this.setFeedback("先按“测一测”，看看检测灯亮不亮。", "info");
      this.pulseEl('[data-act="test"]');
      return;
    }
    if (this.matClass[id]) {
      this.setFeedback("这种材料已经分好类啦。", "info");
      return;
    }
    if (def.kind !== kind) {
      this.noteError(def.kind === "conductor" ? "再想想：检测灯亮了，说明它容易导电。" : "再想想：检测灯没有亮，说明它不容易导电。", "class");
      this.render();
      return;
    }
    this.matClass[id] = kind;
    this.ctx.sfx("success");
    this.updateBenchVisuals();
    const next = r.targets.find((t) => !this.matClass[t]) ?? null;
    if (next) {
      this.selectedMat = next;
      this.detectorResult = this.matTested[next] ? MATERIAL_DEFS[next].kind : "none";
      this.setFeedback(`${def.name}是${kind === "conductor" ? "导体" : "绝缘体"}，分对啦！接下来测一测${MATERIAL_DEFS[next].name}。`, "good");
    } else {
      this.setFeedback(`${def.name}是${kind === "conductor" ? "导体" : "绝缘体"}，分对啦！再想一想它的用途。`, "good");
    }
    this.updateBenchVisuals();
    this.render();
    if (r.targets.every((t) => this.matClass[t])) {
      this.schedule(300, () => {
        if (!this.locked) this.pulseEl("[data-purpose]");
      });
    }
  }

  private choosePurpose(i: number): void {
    if (this.locked) return;
    const r = this.materialRound();
    if (!r) return;
    if (!r.targets.every((t) => this.matClass[t])) {
      this.setFeedback("先把每种材料都测一测、分分类，再选用途。", "info");
      return;
    }
    if (i !== r.purpose.correct) {
      this.noteError(r.purpose.tip, "purpose");
      this.pulseEl("[data-purpose]");
      this.render();
      this.frameCamera();
      return;
    }
    this.ctx.sfx("success");
    this.completeRound(r.done, r.tags);
  }

  private updateBenchVisuals(): void {
    const r = this.materialRound();
    if (!r) return;
    for (const id of MATERIAL_ORDER) {
      const rt = this.matRuntime[id];
      if (!rt) continue;
      const isTarget = r.targets.includes(id);
      const cls = this.matClass[id];
      const selected = this.selectedMat === id;
      rt.ring.visible = isTarget && (selected || !!cls);
      rt.ringMat.color.set(selected && !cls ? "#ffd36a" : "#6fe0b4");
    }
    // labels
    for (const key of Object.keys(this.testerLabels)) {
      this.testerLabels[key].visible = key === this.detectorResult;
    }
    this.testLedTarget = this.detectorResult === "conductor" ? 1 : 0;
  }

  private layoutMaterials(): void {
    const r = this.materialRound();
    if (!r) return;
    const slots = r.targets.length > 1 ? [-1.55, 0.35] : [-0.8];
    for (const id of MATERIAL_ORDER) {
      const rt = this.matRuntime[id];
      const idx = r.targets.indexOf(id);
      rt.group.visible = idx >= 0;
      if (idx >= 0) rt.group.position.set(slots[idx] ?? 0, 1.3, 0.95);
    }
  }

  // ---- M3: diagnosis flow ----------------------------------------------------

  private pickFault(id: FaultId): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (r.kind !== "fault") return;
    if (this.diagPoint === id) return;
    this.diagPoint = id;
    this.diagReason = null;
    this.ctx.sfx("tap");
    this.setFeedback(`你选的是：${faultLabel(id)}。接下来想一想：它为什么不亮？`, "info");
    this.render();
    this.frameCamera();
  }

  private chooseReason(cause: CauseId): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (r.kind !== "fault") return;
    if (!this.diagPoint) {
      this.setFeedback("先点一点故障的位置，再说原因。", "info");
      this.pulseEl("[data-diag-points]");
      return;
    }
    if (this.diagReason === cause) return;
    this.diagReason = cause;
    this.ctx.sfx("tap");
    this.setFeedback(`原因选了：${causeLabel(cause)}。现在动手修一修吧。`, "info");
    this.render();
    this.frameCamera();
  }

  private doRepair(action: CauseId): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (r.kind !== "fault") return;
    if (!this.diagPoint || !this.diagReason) {
      this.setFeedback("先定位、选好原因，再动手修。", "info");
      return;
    }
    const pointOK = this.diagPoint === r.fault;
    const reasonOK = this.diagReason === r.cause;
    const repairOK = action === r.cause;
    if (!(pointOK && reasonOK && repairOK)) {
      let msg: string;
      let tag: string;
      if (!pointOK) {
        msg = "灯还是没亮。故障不在你选的位置，再沿着回路找一找。";
        tag = "wrong-locate";
      } else if (!reasonOK) {
        msg = "位置找对了，但原因选得不对。再仔细看看它现在的样子。";
        tag = "wrong-reason";
      } else {
        msg = "原因说对了，可这个办法没有修好它。换一个办法试试。";
        tag = "wrong-repair";
      }
      this.noteError(msg, tag);
      this.render();
      return;
    }
    // apply the repair
    if (r.cause === "wire") {
      const wi = Number(r.fault.slice(4));
      if (Number.isInteger(wi) && wi >= 0 && wi < 3) this.wireState[wi] = "present";
      this.applyWireStates();
    }
    if (r.cause === "bulb") {
      this.crackGroup.visible = false;
    }
    this.switchClosed = true;
    this.leverTarget = 0;
    this.setCircuitLit(true);
    const msg =
      r.cause === "wire"
        ? "修好啦！导线断了，换上新导线后回路闭合，灯亮了。"
        : r.cause === "switch"
          ? "修好啦！把开关合上，回路接通，灯就亮了。"
          : "修好啦！换上新灯泡，回路闭合，灯亮了。";
    this.completeRound(msg, r.tags);
  }

  // ---- round setup & rendering ---------------------------------------------

  protected setupRound(): void {
    const r = this.currentRound();
    this.hintMarker.visible = false;
    this.selectedTerminal = null;
    this.diagPoint = null;
    this.diagReason = null;
    this.selectedMat = null;
    this.matTested = {};
    this.matClass = {};
    this.detectorResult = "none";
    this.testLedTarget = 0;
    this.testLedAmount = 0;
    if (r.kind === "circuit") {
      this.wireState = [0, 1, 2].map((i) => (r.missing.includes(i) ? "missing" : "present"));
      this.switchClosed = false;
      this.leverTarget = 0.95;
      this.leverAngle = 0.95;
      this.crackGroup.visible = false;
      this.circuitRoot.visible = true;
      this.benchRoot.visible = false;
      this.setCircuitLit(false);
      this.litAmount = 0;
      this.applyWireStates();
      this.refreshTerminalGlow();
      this.interactives = [...S2_TERM_IDS.map((t) => this.terminalHits[t]), this.switchHit];
    } else if (r.kind === "materials") {
      this.switchClosed = false;
      this.circuitRoot.visible = false;
      this.benchRoot.visible = true;
      this.wireState = ["present", "present", "present"];
      this.setCircuitLit(false);
      this.litAmount = 0;
      this.layoutMaterials();
      this.updateBenchVisuals();
      this.interactives = r.targets.map((id) => this.matRuntime[id].hit);
    } else {
      const brokenWire = r.cause === "wire" ? Number(r.fault.slice(4)) : -1;
      this.wireState = [0, 1, 2].map((i) => (i === brokenWire ? "broken" : "present"));
      this.switchClosed = r.cause !== "switch";
      this.leverTarget = this.switchClosed ? 0 : 0.95;
      this.leverAngle = this.leverTarget;
      this.crackGroup.visible = r.cause === "bulb";
      this.circuitRoot.visible = true;
      this.benchRoot.visible = false;
      this.setCircuitLit(false);
      this.litAmount = 0;
      this.applyWireStates();
      this.refreshTerminalGlow();
      this.interactives = [...this.wires.map((w) => w.hitTube), this.switchHit, this.bulbHit];
    }
    this.leverGroup.rotation.z = this.leverAngle;
    this.applyLitVisuals();
    this.setFeedback("", "info");
    this.render();
    this.frameCamera();
  }

  protected onRoundComplete(): void {
    this.hintMarker.visible = false;
    this.render();
    this.frameCamera();
  }

  private render(): void {
    const r = this.currentRound();
    this.setText("[data-badge]", `第 ${this.roundIndex + 1} / ${this.totalRounds} 轮`);
    this.setText("[data-prompt]", r.prompt);
    this.setText("[data-sub]", r.sub);
    const dis = this.locked ? " disabled" : "";
    let html = "";
    if (r.kind === "circuit") {
      const wireBtns = S2_WIRE_NAMES.map((label, i) => {
        const present = this.wireState[i] === "present";
        return `<button class="game-btn ${present ? "soft" : ""}" data-act="wire:${i}" ${present || this.locked ? "disabled" : ""}>${
          present ? `导线${S2_WIRE_NUMS[i]} 已接好 ✓` : `接上：${label}`
        }</button>`;
      }).join("");
      const switchBtn = `<button class="game-btn ${this.switchClosed ? "on" : "primary"}" data-act="switch"${dis}>${this.switchClosed ? "断开开关" : "合上开关"}</button>`;
      const complete = this.wireState.every((s) => s === "present");
      const selectedChip = this.selectedTerminal ? chip(`已选端点：${S2_TERMINAL_NAMES[this.selectedTerminal]}`, "on") : "";
      html = `
        <div class="sci-row">${wireBtns}${switchBtn}</div>
        <div class="sci-row">
          ${chip(`回路：${complete ? "已接通" : "未接通"}`)}
          ${chip(`开关：${this.switchClosed ? "合上" : "断开"}`)}
          ${chip(`灯泡：${this.litTarget > 0 ? "亮" : "灭"}`)}
          ${selectedChip}
        </div>
        <div class="sci-row"><span class="sci-note">小提示：点两个金色端点接导线；也可以直接点下面的“接上”按钮。</span></div>`;
    } else if (r.kind === "materials") {
      const matBtns = r.targets
        .map((id) => {
          const def = MATERIAL_DEFS[id];
          const sel = this.selectedMat === id;
          const cls = this.matClass[id];
          const tested = this.matTested[id];
          const state = cls ? ` · ${cls === "conductor" ? "导体" : "绝缘体"} ✓` : tested ? " · 已测" : "";
          return `<button class="game-btn ${sel ? "on" : "soft"}" data-act="material:${id}" aria-pressed="${sel}"${dis}>${def.name}${state}</button>`;
        })
        .join("");
      const det = this.detectorResult;
      const detChip = det === "none" ? chip("检测器：待检测") : det === "conductor" ? chip("检测器：通路 · 灯亮", "on") : chip("检测器：断路 · 灯不亮");
      const sel = this.selectedMat;
      const selDef = sel ? MATERIAL_DEFS[sel] : null;
      const selKind = sel ? this.matClass[sel] : undefined;
      const classifyDisabled = this.locked || !sel || !this.matTested[sel] || !!selKind;
      const classifyHtml = selDef
        ? `<div class="sci-row"><span class="sci-q">${selDef.name}是：</span>
             <button class="game-btn ${selKind === "conductor" ? "on" : ""}" data-act="class:conductor" ${classifyDisabled ? "disabled" : ""}>导体（容易导电）</button>
             <button class="game-btn ${selKind === "insulator" ? "on" : ""}" data-act="class:insulator" ${classifyDisabled ? "disabled" : ""}>绝缘体（不容易导电）</button>
           </div>`
        : "";
      const allClassified = r.targets.every((t) => !!this.matClass[t]);
      const purposeHtml = allClassified
        ? `<div class="sci-group" data-purpose>
             <div class="sci-q">想一想：${r.purpose.q}</div>
             <div class="game-options">
               ${r.purpose.options.map((o, i) => `<button class="game-choice" data-act="purpose:${i}"${dis}>${o}</button>`).join("")}
             </div>
           </div>`
        : "";
      html = `
        <div class="sci-row" data-mats>${matBtns}
          <button class="game-btn primary" data-act="test"${dis}>测一测</button>
          ${detChip}
        </div>
        <div class="sci-row"><span class="sci-note">① 点材料 → ② 测一测 → ③ 分到导体 / 绝缘体 → ④ 选用途</span></div>
        ${classifyHtml}
        ${purposeHtml}`;
    } else {
      const pointBtns = S02_FAULT_CANDIDATES.map((f) => {
        const sel = this.diagPoint === f.id;
        return `<button class="game-btn ${sel ? "on" : "soft"}" data-act="fault:${f.id}" aria-pressed="${sel}"${dis}>${f.label}</button>`;
      }).join("");
      const reasonBtns = S02_REASONS.map((f) => {
        const sel = this.diagReason === f.id;
        return `<button class="game-choice${sel ? " is-selected" : ""}" data-act="reason:${f.id}" aria-pressed="${sel}" ${this.diagPoint ? "" : "disabled"}${dis}>${f.label}</button>`;
      }).join("");
      const repairBtns = S02_REPAIRS.map((f) => {
        return `<button class="game-btn ${f.id === "wire" ? "primary" : f.id === "switch" ? "dark" : "gold"}" data-act="repair:${f.id}" ${this.diagReason ? "" : "disabled"}${dis}>${f.label}</button>`;
      }).join("");
      html = `
        <div class="sci-group">
          <div class="sci-q">① 先定位：故障在哪里？</div>
          <div class="sci-row" data-diag-points>${pointBtns}</div>
        </div>
        <div class="sci-group">
          <div class="sci-q">② 再说理由：它为什么不亮？</div>
          <div class="game-options">${reasonBtns}</div>
        </div>
        <div class="sci-group">
          <div class="sci-q">③ 最后修复并复测：</div>
          <div class="sci-row">${repairBtns}</div>
        </div>`;
    }
    this.q("[data-ctl]").innerHTML = html;
    this.frameCamera();
  }

  protected onAction(act: string, arg: string, _el: HTMLElement): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (act === "wire") {
      if (r.kind === "circuit") this.connectWire(Number(arg));
      return;
    }
    if (act === "switch") {
      if (r.kind === "circuit") this.toggleSwitch();
      return;
    }
    if (act === "material") {
      if (r.kind === "materials") this.selectMaterial(arg as MaterialId);
      return;
    }
    if (act === "test") {
      if (r.kind === "materials") this.runTest();
      return;
    }
    if (act === "class") {
      if (r.kind === "materials") this.classify(arg as MatKind);
      return;
    }
    if (act === "purpose") {
      if (r.kind === "materials") this.choosePurpose(Number(arg));
      return;
    }
    if (act === "fault") {
      if (r.kind === "fault") this.pickFault(arg as FaultId);
      return;
    }
    if (act === "reason") {
      if (r.kind === "fault") this.chooseReason(arg as CauseId);
      return;
    }
    if (act === "repair") {
      if (r.kind === "fault") this.doRepair(arg as CauseId);
    }
  }

  protected hintText(level: HintLevel): string {
    return this.currentRound().hints[level - 1];
  }

  private placeHint(x: number, y: number, z: number): void {
    this.hintMarker.position.set(x, y, z);
    this.hintMarker.visible = true;
  }

  protected onHint(level: HintLevel): void {
    const r = this.currentRound();
    this.hintMarker.visible = false;
    if (r.kind === "circuit") {
      const wi = r.missing.find((i) => this.wireState[i] === "missing");
      if (wi !== undefined) {
        const mid = S2_WIRE_PATHS[wi][Math.floor(S2_WIRE_PATHS[wi].length / 2)];
        this.placeHint(mid[0], 2.0, mid[2]);
      }
      this.applyWireStates();
      this.refreshTerminalGlow();
      if (level === 3) {
        for (const i of r.missing) this.pulseEl(`[data-act="wire:${i}"]`);
        this.pulseEl('[data-act="switch"]');
      }
      return;
    }
    if (r.kind === "materials") {
      const pending = r.targets.find((t) => !this.matClass[t]);
      if (pending) {
        const rt = this.matRuntime[pending];
        this.placeHint(rt.group.position.x, 1.95, rt.group.position.z + 0.1);
        if (level === 3) {
          if (this.selectedMat !== pending) this.pulseEl(`[data-act="material:${pending}"]`);
          else if (!this.matTested[pending]) this.pulseEl('[data-act="test"]');
          else this.pulseEl(`[data-act="class:${MATERIAL_DEFS[pending].kind}"]`);
        }
      } else if (level === 3) {
        this.pulseEl(`[data-act="purpose:${r.purpose.correct}"]`);
      }
      return;
    }
    // fault
    let pos: [number, number, number] = [-1.8, 2.1, -1.35];
    if (r.fault === "switch") pos = [-1.8, 2.05, -1.35];
    else if (r.fault === "bulb") pos = [2.4, 2.35, -1.35];
    else {
      const wi = Number(r.fault.slice(4));
      const mid = S2_WIRE_PATHS[wi][Math.floor(S2_WIRE_PATHS[wi].length / 2)];
      pos = [mid[0], 2.05, mid[2]];
    }
    this.placeHint(pos[0], pos[1], pos[2]);
    if (level === 3) {
      this.pulseEl(`[data-act="fault:${r.fault}"]`);
      this.pulseEl(`[data-act="reason:${r.cause}"]`);
      this.pulseEl(`[data-act="repair:${r.cause}"]`);
    }
  }

  // ---- light / animation ------------------------------------------------------

  private setCircuitLit(on: boolean): void {
    this.litTarget = on ? 1 : 0;
  }

  private applyLitVisuals(): void {
    const a = this.litAmount;
    this.bulbMat.emissiveIntensity = 0.04 + 2.8 * a;
    this.bulbMat.opacity = 0.94;
    this.bulbGlow.material.opacity = 0.92 * a;
    this.bulbLight.intensity = 3.6 * a;
    for (const m of this.windowMats) m.emissiveIntensity = 0.05 + 1.8 * a;
    for (const g of this.windowGlows) g.material.opacity = 0.62 * a;
    if (this.stringMat) this.stringMat.emissiveIntensity = 0.18 + 2.2 * a;
  }

  update(dt: number, elapsed: number): void {
    if (this.disposed || !this.leverGroup) return;
    // lever
    const la = damp(this.leverAngle, this.leverTarget, 12, dt);
    if (Math.abs(la - this.leverAngle) > 0.0005) {
      this.leverAngle = la;
      this.leverGroup.rotation.z = la;
    }
    // lamp brightness
    const lit = damp(this.litAmount, this.litTarget, 6.5, dt);
    if (Math.abs(lit - this.litAmount) > 0.0004) {
      this.litAmount = lit;
      this.applyLitVisuals();
    }
    // tester LED
    const led = damp(this.testLedAmount, this.testLedTarget, 10, dt);
    if (Math.abs(led - this.testLedAmount) > 0.0004) {
      this.testLedAmount = led;
      this.testLedMat.emissiveIntensity = 0.05 + 3.2 * led;
      this.testLedGlow.material.opacity = 0.9 * led;
    }
    if (this.hintMarker.visible) {
      const s = 1.45 + Math.sin(elapsed * 4.2) * 0.14;
      this.hintRing.scale.set(s, s, 1);
    }
    for (const puff of this.smoke) {
      const life = (elapsed * 0.16 + puff.phase) % 1;
      puff.mesh.position.set(puff.baseX + Math.sin(life * 6 + puff.phase * 8) * 0.28 + life * 0.55, 4.9 + life * 2.3, puff.baseZ);
      const sc = 0.55 + life * 1.3;
      puff.mesh.scale.setScalar(sc);
      const mat = puff.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = 0.34 * (1 - life) * Math.min(1, life * 6);
    }
    if (this.fireflies) {
      this.fireflies.position.y = Math.sin(elapsed * 0.7) * 0.16;
      this.fireflies.rotation.y = Math.sin(elapsed * 0.11) * 0.06;
    }
  }
}

// ===========================================================================
// S-03 生态补给站  (sci.g56.foodweb)
// ===========================================================================

type SpeciesId = "grass" | "rabbit" | "fox" | "bug" | "bird" | "algae" | "smallFish" | "bigFish";
const SPECIES_IDS: SpeciesId[] = ["grass", "rabbit", "fox", "bug", "bird", "algae", "smallFish", "bigFish"];
const LAND_SPECIES: SpeciesId[] = ["grass", "rabbit", "fox", "bug", "bird"];
const S3_NODES: Record<SpeciesId, { name: string; x: number; z: number; role: "producer" | "herbivore" | "predator"; base: number }> = {
  grass: { name: "草", x: -2.95, z: 0.85, role: "producer", base: 0.82 },
  rabbit: { name: "兔", x: -1.25, z: 1.15, role: "herbivore", base: 0.58 },
  fox: { name: "狐", x: 0.95, z: 1.15, role: "predator", base: 0.38 },
  bug: { name: "虫", x: -2.15, z: -0.55, role: "herbivore", base: 0.62 },
  bird: { name: "鸟", x: -0.35, z: -1.05, role: "predator", base: 0.42 },
  algae: { name: "藻类", x: 1.35, z: -1.95, role: "producer", base: 0.74 },
  smallFish: { name: "小鱼", x: 2.55, z: -0.95, role: "herbivore", base: 0.52 },
  bigFish: { name: "大鱼", x: 3.55, z: 0.2, role: "predator", base: 0.34 },
};
const S3_ROLE_COLORS: Record<string, string> = { producer: "#8fe07e", herbivore: "#ffd36a", predator: "#ff9a6a" };

interface S3ChoiceQ {
  q: string;
  options: [string, string, string];
  correct: number;
  tip: string;
}
interface S03RoundBase {
  visible: SpeciesId[];
  prompt: string;
  sub: string;
  hints: [string, string, string];
  tags: string[];
}
interface S03ChainRound extends S03RoundBase {
  kind: "chain";
  chain: SpeciesId[];
  ask?: S3ChoiceQ;
  done: string;
}
interface S03FillRound extends S03RoundBase {
  kind: "fill";
  chain: SpeciesId[];
  missingIdx: number;
  done: string;
}
interface S03WebRound extends S03RoundBase {
  kind: "web";
  existing: [SpeciesId, SpeciesId][];
  add: [SpeciesId, SpeciesId];
  question: S3ChoiceQ;
  done: string;
}
interface S03PopRound extends S03RoundBase {
  kind: "pop";
  after: Partial<Record<SpeciesId, number>>;
  outcome: S3ChoiceQ;
  reason: S3ChoiceQ;
  changeSummary: string;
  done: string;
}
type S03Round = S03ChainRound | S03FillRound | S03WebRound | S03PopRound;

const S03_DATA: Record<string, S03Round[]> = {
  "s03-m1": [
    {
      kind: "chain",
      chain: ["grass", "rabbit", "fox"],
      visible: SPECIES_IDS,
      prompt: "兔子吃草，狐狸吃兔子。按“谁被谁吃”的顺序点出食物链。",
      sub: "先点被吃的，再点吃它的；点错了可以再试。",
      hints: [
        "先找找谁是不吃别的生物的“生产者”，从它开始点。",
        "食物链从绿色植物开始：草 → 吃草的 → 吃肉的，箭头表示能量流动的方向。",
        "第一环是草，第二环是兔，第三环是狐。照着顺序点就行。",
      ],
      done: "食物链连成啦：草 → 兔 → 狐。能量从草流向兔子，再流向狐狸。",
      tags: ["chain-grass-rabbit-fox", "producer-start"],
    },
    {
      kind: "chain",
      chain: ["grass", "bug", "bird"],
      visible: SPECIES_IDS,
      prompt: "虫子吃草，小鸟吃虫子。按“谁被谁吃”的顺序点出来。",
      sub: "从被吃的生物开始，一环接一环。",
      hints: [
        "从青草开始：谁吃草？谁又吃虫？",
        "箭头从被吃的生物指向吃它的生物：草 → 虫 → 鸟。",
        "第一环是草，第二环是虫，第三环是鸟。",
      ],
      done: "食物链连成啦：草 → 虫 → 鸟。",
      tags: ["chain-grass-bug-bird", "producer-start"],
    },
    {
      kind: "chain",
      chain: ["algae", "smallFish", "bigFish"],
      visible: SPECIES_IDS,
      ask: {
        q: "这些食物链的能量最初从哪里来？",
        options: ["太阳", "水", "土壤"],
        correct: 0,
        tip: "绿色植物和藻类利用阳光制造养分，食物链的能量最初来自太阳。",
      },
      prompt: "小鱼吃藻类，大鱼吃小鱼。先连出这条水里的食物链。",
      sub: "连好后还有一个小问题：能量从哪里来？",
      hints: [
        "从水里的生产者“藻类”开始，再点小鱼，最后点大鱼。",
        "食物链从生产者开始；绿色植物和藻类能把阳光变成养分。",
        "依次点藻类 → 小鱼 → 大鱼，再选“太阳”。",
      ],
      done: "水生食物链连成啦：藻类 → 小鱼 → 大鱼。能量最初来自太阳！",
      tags: ["chain-algae-smallFish-bigFish", "energy-source-sun"],
    },
  ],
  "s03-m2": [
    {
      kind: "fill",
      chain: ["grass", "rabbit", "fox"],
      missingIdx: 1,
      visible: SPECIES_IDS,
      prompt: "狐狸吃兔子，兔子吃草。这条食物链少了一环，把缺的生物补上。",
      sub: "点一种生物，把它放进空位里。",
      hints: [
        "空位在草和狐狸之间：谁既吃草，又被狐狸吃？",
        "食物链要一环扣一环：前一个被后一个吃，中间不能断。",
        "缺的是兔子：点“兔”，食物链就补全了。",
      ],
      done: "补全啦：草 → 兔 → 狐。兔子是中间的一环，把草和狐狸连了起来。",
      tags: ["fill-middle", "rabbit"],
    },
    {
      kind: "fill",
      chain: ["grass", "bug", "bird"],
      missingIdx: 1,
      visible: SPECIES_IDS,
      prompt: "草和鸟之间还缺一环。谁吃草，又被鸟吃？",
      sub: "把缺的生物放进空位里。",
      hints: [
        "空位在草和鸟之间：谁吃草，又被鸟吃？",
        "草 → ？ → 鸟，中间这一环要既能吃草，又能被鸟吃。",
        "缺的是虫：点“虫”。",
      ],
      done: "补全啦：草 → 虫 → 鸟。",
      tags: ["fill-middle", "bug"],
    },
    {
      kind: "web",
      visible: LAND_SPECIES,
      existing: [
        ["grass", "rabbit"],
        ["rabbit", "fox"],
        ["grass", "bug"],
        ["bug", "bird"],
      ],
      add: ["bird", "fox"],
      question: {
        q: "现在，经过狐狸的食物链有几条？",
        options: ["1 条", "2 条", "3 条"],
        correct: 1,
        tip: "数一数：草 → 兔 → 狐，还有草 → 虫 → 鸟 → 狐，一共有 2 条食物链经过狐狸。",
      },
      prompt: "狐狸不只吃兔子，也吃小鸟。把“鸟 → 狐”这条线补上，看看食物网。",
      sub: "先点被吃的生物，再点吃它的生物。",
      hints: [
        "要新增的是“鸟 → 狐”：先点鸟，再点狐狸。",
        "食物网里，一种动物可以吃好几样东西；箭头从被吃的指向吃它的。",
        "先点鸟，再点狐狸；然后数一数经过狐狸的食物链，选“2 条”。",
      ],
      done: "食物网补好啦：狐狸有两条食物链——草→兔→狐，草→虫→鸟→狐。",
      tags: ["web-add-bird-fox", "count-two-chains"],
    },
  ],
  "s03-m3": [
    {
      kind: "pop",
      visible: ["grass", "rabbit", "fox"],
      after: { grass: 0.34, rabbit: 0.9, fox: 0.1 },
      outcome: {
        q: "如果狐狸大量减少，兔子和草会怎样？",
        options: ["兔子增多，草减少", "兔子减少，草增多", "兔子和草都不变"],
        correct: 0,
        tip: "狐狸少了，兔子的天敌变少，兔子会增多；兔子多了，草被吃得更多，所以草减少。",
      },
      reason: {
        q: "为什么会这样？",
        options: [
          "狐狸少了，兔子天敌变少，兔子变多，吃掉更多草",
          "狐狸少了，兔子没有食物，所以变多",
          "草直接养活了狐狸，所以草变多",
        ],
        correct: 0,
        tip: "狐狸是兔子的天敌，草是兔子的食物：天敌少 → 兔子多 → 草被吃得多。",
      },
      changeSummary: "狐狸 ↓ → 兔子 ↑ → 草 ↓",
      prompt: "如果狐狸大量减少，兔子和草会怎样？",
      sub: "先选结果，再说明理由；选对了，3D 里的数量条会跟着变化。",
      hints: [
        "狐狸减少 → 兔子没有天敌，数量会怎样？兔子吃的草又会怎样？",
        "天敌少了，猎物先增多；食物少了，消费者会减少。",
        "选“兔子增多，草减少”，再选第一条理由。",
      ],
      done: "想对啦！狐狸减少，兔子先增多，草被吃得更多就减少，生态就是这样一环扣一环。",
      tags: ["pop-fox-down", "rabbit-up-grass-down", "reason-food-chain"],
    },
    {
      kind: "pop",
      visible: ["grass", "rabbit", "fox"],
      after: { grass: 0.94, rabbit: 0.14, fox: 0.14 },
      outcome: {
        q: "如果兔子大量减少，狐狸和草会怎样？",
        options: ["狐狸减少，草增多", "狐狸增多，草减少", "狐狸和草都不变"],
        correct: 0,
        tip: "兔子少了，狐狸的食物不足，也会减少；兔子少了，草被吃得少，所以草增多。",
      },
      reason: {
        q: "为什么会这样？",
        options: [
          "兔子少了，狐狸食物不足也跟着减少；草被吃得少，所以增多",
          "兔子少了，狐狸会改吃草，所以草减少",
          "狐狸变少，草就会被狐狸吃掉更多",
        ],
        correct: 0,
        tip: "兔子既是草的天敌，又是狐狸的食物：兔子少 → 草变多、狐狸变少。",
      },
      changeSummary: "兔子 ↓ → 狐狸 ↓、草 ↑",
      prompt: "如果兔子大量减少，狐狸和草会怎样？",
      sub: "先选结果，再说明理由。",
      hints: [
        "兔子是狐狸的食物，也吃草。兔子少了，狐狸和草分别会怎样？",
        "食物少了，消费者会减少；兔子少了，草被吃得少，就会增多。",
        "选“狐狸减少，草增多”，再选第一条理由。",
      ],
      done: "想对啦！兔子减少，狐狸缺少食物也减少；草被吃得少了，反而增多。",
      tags: ["pop-rabbit-down", "fox-down-grass-up", "reason-food-chain"],
    },
    {
      kind: "pop",
      visible: ["grass", "rabbit", "fox"],
      after: { grass: 0.2, rabbit: 0.24, fox: 0.15 },
      outcome: {
        q: "如果青草大量减少（比如干旱），兔子和狐狸会怎样？",
        options: ["兔子和狐狸都会减少", "兔子和狐狸都会增多", "兔子减少，狐狸增多"],
        correct: 0,
        tip: "草是兔子的食物：草少了，兔子减少；兔子少了，狐狸的食物也少了，狐狸也减少。",
      },
      reason: {
        q: "为什么会这样？",
        options: [
          "草是兔子的食物，兔子少了，狐狸的食物也少了，所以一起减少",
          "草少了，兔子会改吃狐狸",
          "狐狸吃草，所以草少了狐狸反而变多",
        ],
        correct: 0,
        tip: "能量沿着食物链流动：草少了，兔子和狐狸都会因为食物不足而减少。",
      },
      changeSummary: "草 ↓ → 兔子 ↓ → 狐狸 ↓",
      prompt: "如果青草大量减少（比如干旱），兔子和狐狸会怎样？",
      sub: "先选结果，再说明理由。",
      hints: [
        "草是兔子的食物：草少了，兔子会怎样？狐狸又会怎样？",
        "食物少了，消费者会减少；兔子少了，狐狸的食物也少了。",
        "选“兔子和狐狸都会减少”，再选第一条理由。",
      ],
      done: "想对啦！草少了，兔子食物不足而减少；兔子少了，狐狸也跟着减少。",
      tags: ["pop-grass-down", "rabbit-fox-down", "reason-food-chain"],
    },
  ],
};

const S03_MISSIONS: MissionDef[] = [
  {
    id: "s03-m1",
    templateId: "s03",
    title: "连出食物链",
    difficulty: 1,
    summary: "按“谁被谁吃”的顺序，点出草地里和水里的食物链。",
    estimatedMinutes: 2,
    objectiveId: TEMPLATES_BY_ID["s03"].objectiveId,
    rounds: 3,
  },
  {
    id: "s03-m2",
    templateId: "s03",
    title: "补全食物网",
    difficulty: 2,
    summary: "补上缺失的一环，找到经过狐狸的食物链。",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["s03"].objectiveId,
    rounds: 3,
  },
  {
    id: "s03-m3",
    templateId: "s03",
    title: "生态平衡",
    difficulty: 3,
    summary: "如果某种生物变多或变少，其他生物会怎样？",
    estimatedMinutes: 3,
    objectiveId: TEMPLATES_BY_ID["s03"].objectiveId,
    rounds: 3,
  },
];

interface NodeRuntime {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  hit: THREE.Mesh;
  barFill: THREE.Mesh;
  barCurrent: number;
  barTarget: number;
}
interface EnergyLink {
  curve: THREE.QuadraticBezierCurve3;
  dot: THREE.Mesh;
  offset: number;
  speed: number;
}

class EcoStation extends SciGame {
  private interactives: THREE.Object3D[] = [];
  private nodeRuntime: Record<string, NodeRuntime> = {};
  private linkRoot!: THREE.Group;
  private energyLinks: EnergyLink[] = [];
  private gapMarker!: THREE.Group;
  private hintMarker!: THREE.Group;
  private hintRing!: THREE.Sprite;
  private hintTag!: THREE.Sprite;
  private pollen: THREE.Points | null = null;

  private chainPick: SpeciesId[] = [];
  private phase: "chain" | "fill" | "add" | "question" | "outcome" | "reason" = "chain";

  constructor(ctx: GameContext) {
    super(ctx);
    const { scene, camera, keyLight } = createGameScene(ctx.stage, {
      skyTop: "#79c7c0",
      skyBottom: "#f7ebc9",
      fog: true,
      shadows: true,
      cameraPos: [0, 6.2, 11.6],
      lookAt: [0, 1.8, -0.2],
    });
    this.scene = scene;
    this.camera = camera;
    keyLight.color.set("#fff0cf");
    keyLight.intensity = 2.2;
    keyLight.position.set(-6, 12, 8);
    addClouds(scene, 5, 9.5, 22, 9);
  }

  start(): void {
    this.buildBackdrop();
    this.buildIsland();
    this.buildNodes();
    this.linkRoot = new THREE.Group();
    this.scene.add(this.linkRoot);
    this.buildGapMarker();
    this.buildHintMarker();
    this.mount(`
      <div class="game-panel sci-panel sci-wide sci-s03" style="--accent:#63b84d;--accent-soft:#e8f7dc;--accent-ink:#2c6216;--accent2:#2f9e84">
        <div class="sci-head">
          <span class="sci-badge" data-badge></span>
          <div style="flex:1;min-width:0">
            <div class="game-prompt" data-prompt></div>
            <div class="game-sub" data-sub></div>
          </div>
        </div>
        <div class="sci-body" data-ctl></div>
        <div class="game-feedback-line" data-fb data-tone="info" aria-live="polite"></div>
      </div>`);
    this.bindPanel();
    this.cleanups.push(
      installTapPicker(
        this.ctx.stage.canvas,
        () => this.camera,
        () => this.interactives,
        () => {
          /* per-object onPick handlers are installed with setPickable */
        },
        { enabled: () => !this.locked && !this.finishing, hoverCursor: true },
      ),
    );
    this.resetRoundState();
    this.setupRound();
  }

  onResize(): void {
    this.frameCamera();
  }

  private frameCamera(): void {
    fitCameraBand(this.camera, this.root, this.ctx.stage.width, this.ctx.stage.height, {
      contentW: 10.6,
      contentH: 4.3,
      center: [0.15, 1.62, -0.15],
      azimuth: 0,
      elevation: 22,
      fov: 42,
      fillH: 0.88,
    });
  }

  private currentRound(): S03Round {
    const data = S03_DATA[this.missionId] ?? S03_DATA["s03-m1"];
    return data[Math.min(this.roundIndex, data.length - 1)];
  }

  // ---- scene -----------------------------------------------------------------

  private buildBackdrop(): void {
    // gentle hills + sun + clouds already partly added via addClouds
    const g = new THREE.Group();
    this.scene.add(g);
    for (const [x, z, s, color] of [
      [-13, -19, 7.5, "#8fbf8b"],
      [2, -22, 9, "#82b77f"],
      [15, -20, 8, "#99c78f"],
      [-24, -24, 9, "#7fae7c"],
    ] as [number, number, number, string][]) {
      const hill = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), std(color, { roughness: 1 }));
      hill.position.set(x, -2.6, z);
      hill.scale.set(s, s * 0.52, s);
      hill.receiveShadow = true;
      g.add(hill);
    }
    const sun = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 2), new THREE.MeshBasicMaterial({ color: 0xfff0b6, fog: false, toneMapped: false }));
    sun.position.set(-8.5, 9.5, -18);
    g.add(sun);
    addGlow(g, makeGlowTexture("rgba(255,246,206,0.98)", "rgba(255,224,150,0.5)"), 0xffe9b2, 9.5, [-8.5, 9.5, -18]);
  }

  private buildIsland(): void {
    const g = new THREE.Group();
    this.scene.add(g);
    const rim = addMesh(g, new THREE.CylinderGeometry(5.35, 5.0, 0.52, 36), std("#7a5a3c", { roughness: 0.92 }), [0.1, 0.26, -0.2]);
    rim.receiveShadow = true;
    const top = new THREE.Mesh(new THREE.CircleGeometry(5.34, 40), std("#7cc06a", { roughness: 0.96, flat: false }));
    top.rotation.x = -Math.PI / 2;
    top.position.set(0.1, 0.53, -0.2);
    top.receiveShadow = true;
    g.add(top);
    // lighter grass patch
    const patch = new THREE.Mesh(new THREE.CircleGeometry(2.6, 28), new THREE.MeshBasicMaterial({ color: 0x8fd27c, transparent: true, opacity: 0.45, depthWrite: false }));
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(-2.2, 0.535, 0.9);
    patch.scale.set(1.3, 1, 0.9);
    g.add(patch);
    // pond
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0x2f8d98, transparent: true, opacity: 0.92 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(2.15, 0.545, -1.15);
    pond.scale.set(2.25, 1.72, 1);
    g.add(pond);
    const pondInner = new THREE.Mesh(new THREE.CircleGeometry(1, 36), new THREE.MeshBasicMaterial({ color: 0x62c2c9, transparent: true, opacity: 0.35, depthWrite: false }));
    pondInner.rotation.x = -Math.PI / 2;
    pondInner.position.set(2.0, 0.548, -1.25);
    pondInner.scale.set(1.7, 1.2, 1);
    g.add(pondInner);
    for (const [x, z, r] of [
      [2.2, -0.4, 0.42],
      [3.15, -1.6, 0.3],
      [1.15, -1.45, 0.26],
    ] as [number, number, number][]) {
      const ripple = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 5, 26), new THREE.MeshBasicMaterial({ color: 0xd8f6f4, transparent: true, opacity: 0.4, depthWrite: false }));
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.set(x, 0.555, z);
      g.add(ripple);
    }
    // glass dome rim + faint shell
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(5.75, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xd6f8f3, transparent: true, opacity: 0.055, side: THREE.BackSide, depthWrite: false }),
    );
    shell.position.set(0.1, 0.55, -0.2);
    g.add(shell);
    const domeRim = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.045, 6, 60), new THREE.MeshStandardMaterial({ color: "#e9f3ee", roughness: 0.35, metalness: 0.55, transparent: true, opacity: 0.7 }));
    domeRim.rotation.x = Math.PI / 2;
    domeRim.position.set(0.1, 0.6, -0.2);
    g.add(domeRim);
    // little trees & bushes around the edge
    const tree = (x: number, z: number, s: number): void => {
      const t = new THREE.Group();
      t.position.set(x, 0.53, z);
      t.scale.setScalar(s);
      addMesh(t, new THREE.CylinderGeometry(0.14, 0.24, 1.35, 7), std("#7a5233", { roughness: 0.9 }), [0, 0.67, 0]);
      addMesh(t, new THREE.IcosahedronGeometry(0.92, 1), std("#3f8a52", { roughness: 0.95 }), [0, 1.8, 0], [0, 0.3, 0]);
      addMesh(t, new THREE.IcosahedronGeometry(0.66, 1), std("#57a362", { roughness: 0.95 }), [-0.55, 1.6, 0.15], [0.2, 0.5, 0]);
      addMesh(t, new THREE.IcosahedronGeometry(0.56, 1), std("#4a9559", { roughness: 0.95 }), [0.55, 1.55, -0.1], [0, 0.2, 0]);
      g.add(t);
      // the diorama top sits at y≈0.53, so a soft ellipse is added on the lawn instead of the kit's y=0 shadow
      const soft = new THREE.Mesh(
        new THREE.CircleGeometry(0.95 * s, 22),
        new THREE.MeshBasicMaterial({ color: 0x163f36, transparent: true, opacity: 0.16, depthWrite: false }),
      );
      soft.rotation.x = -Math.PI / 2;
      soft.position.set(x, 0.535, z);
      g.add(soft);
    };
    tree(-4.45, 1.95, 1.05);
    tree(4.55, 2.15, 0.92);
    const bushMat = std("#4c9a5c", { roughness: 0.95 });
    for (const [x, z, r] of [
      [-4.55, -1.5, 0.62],
      [-3.4, 2.6, 0.5],
      [0.2, 2.8, 0.55],
      [4.7, -1.9, 0.5],
      [-0.3, -2.95, 0.55],
    ] as [number, number, number][]) {
      addMesh(g, new THREE.IcosahedronGeometry(r, 1), bushMat, [x, 0.53 + r * 0.55, z], [0, x, 0], [1.2, 0.8, 1]);
    }
    // flowers & reeds
    for (const [x, z, c] of [
      [-3.6, 0.2, "#ffd86b"],
      [-1.9, 2.1, "#ff9fb2"],
      [0.4, 1.7, "#fff3c4"],
      [-2.6, -1.6, "#ffd86b"],
      [3.9, -2.2, "#ffd86b"],
      [-4.1, 0.8, "#ffb3c4"],
    ] as [number, number, string][]) {
      addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.3, 5), std("#4f9b52", { roughness: 0.9 }), [x, 0.68, z]);
      addMesh(g, new THREE.SphereGeometry(0.075, 7, 5), std(c, { roughness: 0.7, emissive: c, emissiveIntensity: 0.15 }), [x, 0.86, z]);
    }
    for (const [x, z] of [
      [-0.5, -2.35],
      [-0.8, -2.05],
      [4.3, -0.8],
      [4.55, -1.05],
    ] as [number, number][]) {
      addMesh(g, new THREE.CylinderGeometry(0.025, 0.04, 0.85, 5), std("#6d9e4d", { roughness: 0.9 }), [x, 0.95, z], [0.08, 0, x > 3 ? -0.12 : 0.1]);
      addMesh(g, new THREE.CapsuleGeometry(0.055, 0.2, 3, 6), std("#a67c4f", { roughness: 0.9 }), [x, 1.4, z], [0, 0, x > 3 ? -0.12 : 0.1]);
    }
    // pollen
    const count = 26;
    const pos = new Float32Array(count * 3);
    let seed = 21;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rnd() - 0.5) * 10;
      pos[i * 3 + 1] = 1.2 + rnd() * 3.2;
      pos[i * 3 + 2] = (rnd() - 0.5) * 8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.pollen = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xfff3c0, size: 0.07, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    this.scene.add(this.pollen);
  }

  private buildNodes(): void {
    for (const id of SPECIES_IDS) {
      const def = S3_NODES[id];
      const group = new THREE.Group();
      group.position.set(def.x, 0.55, def.z);
      this.scene.add(group);
      const model = this.makeSpeciesModel(id);
      group.add(model);
      const label = makeLabel(def.name, { height: 0.31, bg: "#fff7e6", color: "#274a45", fontPx: 52, paddingX: 22, paddingY: 11, borderColor: "rgba(39,74,69,.16)" });
      label.position.set(0, 0.24, 0.74);
      group.add(label);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.042, 8, 30), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.035;
      ring.visible = false;
      group.add(ring);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.68, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
      hit.position.set(0, 0.36, 0.06);
      setPickable(hit, () => this.pickSpecies(id), id);
      group.add(hit);
      // population bar
      const trackMat = new THREE.MeshBasicMaterial({ color: 0x173b37, transparent: true, opacity: 0.2, depthWrite: false });
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.14, 0.15), trackMat);
      track.position.set(0.64, 0.59, -0.3);
      group.add(track);
      const fillGeo = new THREE.BoxGeometry(0.2, 1, 0.2);
      fillGeo.translate(0, 0.5, 0);
      const fillMat = new THREE.MeshStandardMaterial({ color: S3_ROLE_COLORS[def.role], emissive: S3_ROLE_COLORS[def.role], emissiveIntensity: 0.35, roughness: 0.55 });
      const barFill = new THREE.Mesh(fillGeo, fillMat);
      barFill.position.set(0.64, 0.02, -0.3);
      barFill.scale.y = 0.16 + 0.95 * def.base;
      barFill.castShadow = true;
      group.add(barFill);
      this.nodeRuntime[id] = { group, ring, ringMat, hit, barFill, barCurrent: def.base, barTarget: def.base };
    }
  }

  private makeSpeciesModel(id: SpeciesId): THREE.Group {
    const g = new THREE.Group();
    if (id === "grass") {
      const cols = ["#4f9b52", "#5fb35f", "#3f8a49", "#73c46b"];
      for (let i = 0; i < 7; i++) {
        const a = i * 1.02;
        const h = 0.44 + (i % 3) * 0.15;
        const r = 0.1 + (i % 2) * 0.11;
        addMesh(g, new THREE.ConeGeometry(0.085, h, 5), std(cols[i % 4], { roughness: 0.9 }), [Math.cos(a) * r, h / 2, Math.sin(a) * r * 0.8], [0, a, i % 2 ? 0.2 : -0.2]);
      }
      addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.32, 5), std("#4f9b52", { roughness: 0.9 }), [0.22, 0.32, 0.1]);
      addMesh(g, new THREE.SphereGeometry(0.08, 7, 5), std("#ffd86b", { roughness: 0.7, emissive: "#ffbf3f", emissiveIntensity: 0.3 }), [0.22, 0.56, 0.1]);
      return g;
    }
    if (id === "rabbit") {
      const fur = std("#f4ead8", { roughness: 0.9 });
      const pink = std("#f3a8a0", { roughness: 0.8 });
      addMesh(g, new THREE.SphereGeometry(0.4, 12, 9), fur, [-0.08, 0.36, 0], undefined, [1.0, 0.95, 0.9]);
      addMesh(g, new THREE.SphereGeometry(0.125, 8, 6), fur, [-0.48, 0.33, 0.02]);
      addMesh(g, new THREE.SphereGeometry(0.27, 12, 9), fur, [0.22, 0.73, 0.1]);
      const earGeo = new THREE.CapsuleGeometry(0.062, 0.26, 4, 8);
      addMesh(g, earGeo, fur, [0.11, 1.04, 0.08], [0, 0, 0.16]);
      addMesh(g, earGeo, fur, [0.33, 1.04, 0.08], [0, 0, -0.16]);
      const innerGeo = new THREE.CapsuleGeometry(0.034, 0.2, 4, 6);
      addMesh(g, innerGeo, pink, [0.12, 1.03, 0.135], [0, 0, 0.16]);
      addMesh(g, innerGeo, pink, [0.32, 1.03, 0.135], [0, 0, -0.16]);
      addMesh(g, new THREE.SphereGeometry(0.15, 8, 6), fur, [0.12, 0.06, 0.24], undefined, [1.2, 0.5, 1.5]);
      addMesh(g, new THREE.SphereGeometry(0.15, 8, 6), fur, [-0.2, 0.06, 0.22], undefined, [1.2, 0.5, 1.5]);
      for (const ex of [0.14, 0.34]) addMesh(g, new THREE.SphereGeometry(0.032, 6, 5), std("#2c2420", { roughness: 0.3 }), [ex, 0.79, 0.34]);
      addMesh(g, new THREE.SphereGeometry(0.03, 6, 5), pink, [0.24, 0.68, 0.36]);
      return g;
    }
    if (id === "fox") {
      const orange = std("#e8813c", { roughness: 0.85 });
      const cream = std("#f8e3c4", { roughness: 0.85 });
      const dark = std("#4a3328", { roughness: 0.8 });
      addMesh(g, new THREE.SphereGeometry(0.42, 12, 9), orange, [-0.06, 0.38, 0], undefined, [1.05, 0.9, 0.9]);
      addMesh(g, new THREE.SphereGeometry(0.13, 8, 6), cream, [0.28, 0.42, 0.32], undefined, [0.9, 1.15, 0.7]);
      addMesh(g, new THREE.SphereGeometry(0.2, 10, 8), orange, [-0.54, 0.46, -0.06], [0.2, 0, 0.7], [1.65, 0.9, 0.9]);
      addMesh(g, new THREE.SphereGeometry(0.11, 8, 6), cream, [-0.83, 0.67, -0.1], [0, 0, 0.7]);
      addMesh(g, new THREE.SphereGeometry(0.27, 12, 9), orange, [0.22, 0.74, 0.12]);
      addMesh(g, new THREE.ConeGeometry(0.13, 0.34, 8), cream, [0.5, 0.68, 0.26], [0, 0, -Math.PI / 2]);
      addMesh(g, new THREE.SphereGeometry(0.035, 6, 5), dark, [0.68, 0.68, 0.3]);
      addMesh(g, new THREE.ConeGeometry(0.1, 0.26, 4), orange, [0.08, 1.02, 0.1], [0, 0.6, 0.14]);
      addMesh(g, new THREE.ConeGeometry(0.1, 0.26, 4), orange, [0.36, 1.02, 0.1], [0, 0.6, -0.18]);
      for (const ex of [0.14, 0.34]) addMesh(g, new THREE.SphereGeometry(0.032, 6, 5), dark, [ex, 0.8, 0.36]);
      addMesh(g, new THREE.SphereGeometry(0.1, 8, 6), dark, [0.15, 0.07, 0.26], undefined, [1.1, 0.6, 1.5]);
      addMesh(g, new THREE.SphereGeometry(0.1, 8, 6), dark, [-0.18, 0.07, 0.24], undefined, [1.1, 0.6, 1.5]);
      return g;
    }
    if (id === "bug") {
      const c1 = std("#8fce5d", { roughness: 0.8 });
      const c2 = std("#c0e06c", { roughness: 0.8 });
      for (let i = 0; i < 4; i++) addMesh(g, new THREE.SphereGeometry(0.17 - i * 0.012, 9, 7), i % 2 ? c2 : c1, [-0.32 + i * 0.2, 0.16 + i * 0.02, 0]).castShadow = true;
      addMesh(g, new THREE.SphereGeometry(0.155, 9, 7), c1, [0.34, 0.22, 0]);
      for (const s of [-1, 1]) {
        addMesh(g, new THREE.CylinderGeometry(0.012, 0.012, 0.22, 5), std("#3f6b33", { roughness: 0.8 }), [0.42, 0.42, s * 0.07], [0, 0, -0.45]);
        addMesh(g, new THREE.SphereGeometry(0.032, 6, 5), std("#2c2420", { roughness: 0.3 }), [0.45, 0.25, s * 0.1]);
      }
      for (let i = 0; i < 3; i++) {
        addMesh(g, new THREE.SphereGeometry(0.03, 5, 4), std("#4a7a38", { roughness: 0.8 }), [-0.28 + i * 0.2, 0.075, 0.14]);
      }
      return g;
    }
    if (id === "bird") {
      const blue = std("#5b9bd5", { roughness: 0.8 });
      const dark = std("#3d7cba", { roughness: 0.8 });
      const belly = std("#e8f1fb", { roughness: 0.85 });
      const orange = std("#f2a33c", { roughness: 0.7 });
      addMesh(g, new THREE.SphereGeometry(0.3, 11, 8), blue, [0, 0.45, 0], undefined, [1.1, 0.95, 0.9]);
      addMesh(g, new THREE.SphereGeometry(0.17, 8, 6), belly, [0.12, 0.38, 0.2], undefined, [0.8, 0.9, 0.55]);
      addMesh(g, new THREE.SphereGeometry(0.2, 10, 8), blue, [0.2, 0.74, 0.08]);
      addMesh(g, new THREE.ConeGeometry(0.075, 0.2, 6), orange, [0.43, 0.72, 0.1], [0, 0, -Math.PI / 2]);
      addMesh(g, new THREE.SphereGeometry(0.16, 8, 6), dark, [-0.04, 0.47, 0.25], undefined, [1.05, 0.5, 0.8]);
      addMesh(g, new THREE.SphereGeometry(0.16, 8, 6), dark, [-0.04, 0.47, -0.25], undefined, [1.05, 0.5, 0.8]);
      addMesh(g, new THREE.ConeGeometry(0.11, 0.32, 6), dark, [-0.4, 0.42, -0.02], [0, 0, Math.PI / 2]);
      for (const s of [-1, 1]) addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.34, 5), orange, [s * 0.1, 0.16, 0.04]);
      for (const ex of [0.25, 0.34]) addMesh(g, new THREE.SphereGeometry(0.03, 6, 5), std("#1f2a36", { roughness: 0.3 }), [ex, 0.8, 0.25]);
      return g;
    }
    if (id === "algae") {
      const cols = ["#3fa37b", "#57bd8e", "#2e8f6d", "#6bcfa1"];
      for (let i = 0; i < 6; i++) {
        const a = i * 1.08;
        const h = 0.32 + (i % 3) * 0.14;
        addMesh(g, new THREE.ConeGeometry(0.06, h, 5), std(cols[i % 4], { roughness: 0.8 }), [Math.cos(a) * 0.22, 0.08 + h / 2, Math.sin(a) * 0.16], [0, a, i % 2 ? 0.18 : -0.18]);
      }
      for (const [x, y, z] of [
        [0.2, 0.42, 0.1],
        [-0.12, 0.56, -0.05],
        [0.06, 0.7, 0.06],
      ] as [number, number, number][]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: 0xd9f8ff, transparent: true, opacity: 0.55, depthWrite: false }));
        b.position.set(x, y, z);
        g.add(b);
      }
      return g;
    }
    // fish
    const small = id === "smallFish";
    const bodyCol = small ? "#f08a4b" : "#4d8fc9";
    const bellyCol = small ? "#ffe0b8" : "#cfe4f7";
    const body = addMesh(g, new THREE.SphereGeometry(small ? 0.26 : 0.34, 12, 9), std(bodyCol, { roughness: 0.7 }), [0, small ? 0.34 : 0.44, 0], undefined, [1.36, 0.76, 0.72]);
    body.castShadow = true;
    addMesh(g, new THREE.SphereGeometry(small ? 0.17 : 0.22, 9, 7), std(bellyCol, { roughness: 0.8 }), [0.08, small ? 0.27 : 0.35, 0.12], undefined, [1.1, 0.65, 0.6]);
    addMesh(g, new THREE.ConeGeometry(small ? 0.14 : 0.18, small ? 0.28 : 0.36, 6), std(bodyCol, { roughness: 0.7 }), [small ? -0.42 : -0.56, small ? 0.34 : 0.44, 0], [0, 0, Math.PI / 2]);
    addMesh(g, new THREE.ConeGeometry(small ? 0.09 : 0.12, small ? 0.18 : 0.24, 5), std(bodyCol, { roughness: 0.7 }), [0, small ? 0.57 : 0.72, 0]);
    const finMat = std(bodyCol, { roughness: 0.7, opacity: 0.88 });
    addMesh(g, new THREE.SphereGeometry(small ? 0.08 : 0.1, 7, 5), finMat, [0.04, small ? 0.24 : 0.32, small ? 0.24 : 0.3], undefined, [1.2, 0.5, 0.6]);
    addMesh(g, new THREE.SphereGeometry(0.04, 7, 5), std("#1f2a36", { roughness: 0.3 }), [small ? 0.26 : 0.34, small ? 0.39 : 0.5, small ? 0.16 : 0.2]);
    const rippleMat = new THREE.MeshBasicMaterial({ color: 0xe6fbfa, transparent: true, opacity: 0.45, depthWrite: false });
    const ripple = new THREE.Mesh(new THREE.TorusGeometry(small ? 0.42 : 0.52, 0.022, 5, 28), rippleMat);
    ripple.rotation.x = Math.PI / 2;
    ripple.position.y = 0.03;
    g.add(ripple);
    return g;
  }

  private buildGapMarker(): void {
    this.gapMarker = new THREE.Group();
    const ringMat = new THREE.SpriteMaterial({ map: makeRingTexture("#ffd36a"), transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false });
    const ring = new THREE.Sprite(ringMat);
    ring.scale.set(1.25, 1.25, 1);
    ring.renderOrder = 18;
    const q = makeLabel("?", { height: 0.5, bg: "#fff2c8", color: "#7a4a06", borderColor: "#edb443", fontPx: 64, paddingX: 22, paddingY: 6, depthTest: false });
    q.position.set(0, 0.62, 0);
    q.renderOrder = 19;
    this.gapMarker.add(ring, q);
    this.gapMarker.visible = false;
    this.scene.add(this.gapMarker);
  }

  private buildHintMarker(): void {
    this.hintMarker = new THREE.Group();
    this.hintRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeRingTexture("#ffe08a"), transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false }));
    this.hintRing.scale.set(1.6, 1.6, 1);
    this.hintRing.renderOrder = 20;
    this.hintTag = makeLabel("看这里", { height: 0.34, bg: "#fff2c8", color: "#7a4a06", borderColor: "#edb443", fontPx: 48, paddingX: 24, paddingY: 12, depthTest: false });
    this.hintTag.position.set(0, 0.84, 0);
    this.hintTag.renderOrder = 21;
    this.hintMarker.add(this.hintRing, this.hintTag);
    this.hintMarker.visible = false;
    this.scene.add(this.hintMarker);
  }

  // ---- links -----------------------------------------------------------------

  private clearLinks(): void {
    for (const l of this.energyLinks) {
      if (l.dot.parent) l.dot.parent.remove(l.dot);
      (l.dot.material as THREE.Material).dispose();
      l.dot.geometry.dispose();
    }
    this.energyLinks = [];
    while (this.linkRoot.children.length) {
      const child = this.linkRoot.children[0];
      this.linkRoot.remove(child);
      disposeThree(child);
    }
  }

  private addLink(from: SpeciesId, to: SpeciesId, style: "active" | "existing"): void {
    const a = S3_NODES[from];
    const b = S3_NODES[to];
    const start = new THREE.Vector3(a.x, 1.72, a.z + 0.08);
    const end = new THREE.Vector3(b.x, 1.72, b.z + 0.08);
    const mid = new THREE.Vector3((a.x + b.x) / 2, 2.62, (a.z + b.z) / 2 + 0.15);
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const color = style === "active" ? 0xffd166 : 0x73cdbd;
    const tubeMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: style === "active" ? 1.05 : 0.4,
      roughness: 0.45,
      metalness: 0.15,
      transparent: style === "existing",
      opacity: style === "existing" ? 0.72 : 1,
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 34, style === "active" ? 0.05 : 0.04, 8, false), tubeMat);
    tube.castShadow = false;
    this.linkRoot.add(tube);
    // arrow head
    const arrowT = 0.84;
    const arrowPos = curve.getPoint(arrowT);
    const tangent = curve.getTangent(arrowT).normalize();
    const arrowMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: style === "active" ? 1.2 : 0.45, roughness: 0.45 });
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(style === "active" ? 0.14 : 0.11, style === "active" ? 0.34 : 0.26, 10), arrowMat);
    arrow.position.copy(arrowPos);
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    arrow.castShadow = false;
    this.linkRoot.add(arrow);
    // energy dot when active
    if (style === "active") {
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xfff6c2, toneMapped: false });
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), dotMat);
      this.linkRoot.add(dot);
      this.energyLinks.push({ curve, dot, offset: this.energyLinks.length * 0.37, speed: 0.34 + (this.energyLinks.length % 3) * 0.05 });
    }
  }

  // ---- interactions -----------------------------------------------------------

  private pickSpecies(id: SpeciesId): void {
    if (this.locked || this.finishing) return;
    const r = this.currentRound();
    if (!r.visible.includes(id)) return;
    if (r.kind === "pop") return;
    if (r.kind === "chain") {
      if (this.phase !== "chain") return;
      if (this.chainPick.includes(id)) {
        this.setFeedback("这一环已经选过啦，点下一个吧。", "info");
        return;
      }
      const expected = r.chain[this.chainPick.length];
      if (id !== expected) {
        this.noteError(this.chainWrongMsg(), "chain-order");
        this.render();
        return;
      }
      this.chainPick.push(id);
      this.ctx.sfx("pop");
      if (this.chainPick.length >= 2) this.addLink(this.chainPick[this.chainPick.length - 2], id, "active");
      this.updateNodeVisuals();
      if (this.chainPick.length === r.chain.length) {
        if (r.ask) {
          this.phase = "reason";
          this.ctx.sfx("success");
          this.setFeedback("食物链连成啦！再选一选：能量最初从哪里来？", "good");
          this.render();
          this.frameCamera();
        } else {
          this.completeRound(r.done, r.tags);
        }
      } else {
        this.ctx.sfx("tap");
        this.setFeedback("对啦！接下来，谁吃它？再点下一个。", "good");
        this.render();
        this.frameCamera();
      }
      return;
    }
    if (r.kind === "fill") {
      if (this.phase !== "fill") return;
      const missing = r.chain[r.missingIdx];
      if (id === missing) {
        this.chainPick = [...r.chain];
        for (let i = 0; i < r.chain.length - 1; i++) this.addLink(r.chain[i], r.chain[i + 1], "active");
        this.ctx.sfx("pop");
        this.updateNodeVisuals();
        this.completeRound(r.done, r.tags);
      } else {
        this.noteError(r.chain.includes(id) ? "这个环节里已经有它啦，找找缺的那一环。" : "把它放进空位，前后能连成“谁被谁吃”吗？再想想。", "fill-wrong");
        this.render();
      }
      return;
    }
    // web
    if (this.phase === "add") {
      if (this.chainPick[0] === id) return;
      this.chainPick.push(id);
      if (this.chainPick.length < 2) {
        this.ctx.sfx("tap");
        this.setFeedback(`先点了“${S3_NODES[id].name}”。再点吃它的生物。`, "info");
        this.updateNodeVisuals();
        this.render();
        this.frameCamera();
        return;
      }
      const first = this.chainPick[0];
      const second = this.chainPick[1];
      this.chainPick = [];
      const exists = r.existing.some(([a, b]) => a === first && b === second);
      if (exists) {
        this.ctx.sfx("tap");
        this.setFeedback("这条线已经连好了，找一条还没有的线。", "info");
        this.updateNodeVisuals();
        this.render();
        return;
      }
      if (first === r.add[0] && second === r.add[1]) {
        this.addLink(first, second, "active");
        this.phase = "question";
        this.ctx.sfx("pop");
        this.setFeedback("新的一条线连上啦！现在数一数：经过狐狸的食物链有几条？", "good");
        this.updateNodeVisuals();
        this.render();
        this.frameCamera();
        return;
      }
      this.noteError("方向或对象不对：狐狸吃鸟，箭头应该从被吃的鸟指向吃它的狐狸。先点鸟，再点狐狸。", "web-pair");
      this.updateNodeVisuals();
      this.render();
      return;
    }
    if (this.phase === "question") {
      this.setFeedback("先回答上面的小问题，再继续哦。", "info");
    }
  }

  private chainWrongMsg(): string {
    const r = this.currentRound();
    if (r.kind !== "chain") return "再想想。";
    if (this.chainPick.length === 0) return "食物链要从被吃的生物开始。谁是被吃的生产者？再点一个试试。";
    return "再想想“谁被谁吃”：箭头从被吃的生物指向吃它的生物。";
  }

  private answerChoice(act: string, i: number): void {
    if (this.locked) return;
    const r = this.currentRound();
    if (r.kind === "chain" && r.ask && this.phase === "reason" && act === "ask") {
      if (i !== r.ask.correct) {
        this.noteError(r.ask.tip, "energy-source");
        this.render();
        this.frameCamera();
        return;
      }
      this.completeRound(r.done, r.tags);
      return;
    }
    if (r.kind === "web" && this.phase === "question" && act === "webq") {
      if (i !== r.question.correct) {
        this.noteError(r.question.tip, "chain-count");
        this.render();
        return;
      }
      this.completeRound(r.done, r.tags);
      return;
    }
    if (r.kind === "pop" && act === "outcome" && this.phase === "outcome") {
      if (i !== r.outcome.correct) {
        this.noteError(r.outcome.tip, "pop-predict");
        this.render();
        return;
      }
      this.phase = "reason";
      this.ctx.sfx("pop");
      this.setBars(r.after);
      this.setFeedback("数量变啦！" + r.changeSummary + "。再说说为什么会这样。", "good");
      this.updateNodeVisuals();
      this.render();
      this.frameCamera();
      return;
    }
    if (r.kind === "pop" && act === "why" && this.phase === "reason") {
      if (i !== r.reason.correct) {
        this.noteError(r.reason.tip, "pop-reason");
        this.render();
        return;
      }
      this.completeRound(r.done, r.tags);
    }
  }

  private setBars(levels: Partial<Record<SpeciesId, number>>): void {
    for (const id of SPECIES_IDS) {
      const rt = this.nodeRuntime[id];
      if (!rt) continue;
      rt.barTarget = levels[id] ?? S3_NODES[id].base;
    }
  }

  private resetBars(): void {
    for (const id of SPECIES_IDS) {
      const rt = this.nodeRuntime[id];
      if (!rt) continue;
      rt.barCurrent = S3_NODES[id].base;
      rt.barTarget = S3_NODES[id].base;
      rt.barFill.scale.y = 0.16 + 0.95 * rt.barCurrent;
    }
  }

  private updateNodeVisuals(): void {
    const r = this.currentRound();
    const expected = this.expectedNext();
    const hintOn = this.hintLevel > 0 && !!expected;
    for (const id of SPECIES_IDS) {
      const rt = this.nodeRuntime[id];
      if (!rt) continue;
      const vis = r.visible.includes(id);
      rt.group.visible = vis;
      let ring = false;
      let color = "#ffd36a";
      if (vis) {
        if (r.kind === "chain" && this.chainPick.includes(id)) {
          ring = true;
          color = "#7be0b0";
        } else if (r.kind === "fill" && this.chainPick.includes(id)) {
          ring = true;
          color = "#7be0b0";
        } else if (r.kind === "web" && this.chainPick[0] === id) {
          ring = true;
          color = "#ffd36a";
        } else if (hintOn && expected === id) {
          ring = true;
          color = "#ffe08a";
        }
      }
      rt.ring.visible = ring;
      rt.ringMat.color.set(color);
    }
    this.updateInteractives();
    // gap marker for fill rounds
    if (r.kind === "fill" && this.phase === "fill") {
      const a = S3_NODES[r.chain[r.missingIdx - 1]];
      const b = S3_NODES[r.chain[r.missingIdx + 1]];
      this.gapMarker.position.set((a.x + b.x) / 2, 2.1, (a.z + b.z) / 2 + 0.2);
      this.gapMarker.visible = true;
    } else {
      this.gapMarker.visible = false;
    }
    // 3D hint marker
    if (hintOn && expected) {
      const n = S3_NODES[expected];
      this.hintMarker.position.set(n.x, 1.95, n.z + 0.1);
      this.hintMarker.visible = true;
    } else {
      this.hintMarker.visible = false;
    }
  }

  private expectedNext(): SpeciesId | null {
    const r = this.currentRound();
    if (r.kind === "chain") {
      if (this.phase === "chain") return r.chain[this.chainPick.length] ?? null;
      return null;
    }
    if (r.kind === "fill") {
      if (this.phase === "fill") return r.chain[r.missingIdx] ?? null;
      return null;
    }
    if (r.kind === "web") {
      if (this.phase === "add") return this.chainPick.length === 0 ? r.add[0] : r.add[1];
      return null;
    }
    return null;
  }

  private updateInteractives(): void {
    const r = this.currentRound();
    this.interactives = [];
    if (r.kind === "pop") return;
    for (const id of r.visible) {
      const rt = this.nodeRuntime[id];
      if (rt) this.interactives.push(rt.hit);
    }
  }

  // ---- round flow --------------------------------------------------------------

  protected setupRound(): void {
    const r = this.currentRound();
    this.chainPick = [];
    this.phase = r.kind === "chain" ? "chain" : r.kind === "fill" ? "fill" : r.kind === "web" ? "add" : "outcome";
    this.clearLinks();
    this.resetBars();
    this.hintMarker.visible = false;
    this.gapMarker.visible = false;
    if (r.kind === "web") {
      for (const [a, b] of r.existing) this.addLink(a, b, "existing");
    }
    this.updateNodeVisuals();
    this.setFeedback("", "info");
    this.render();
    this.frameCamera();
  }

  protected onRoundComplete(): void {
    this.hintMarker.visible = false;
    this.gapMarker.visible = false;
    this.updateNodeVisuals();
    this.render();
    this.frameCamera();
  }

  private render(): void {
    const r = this.currentRound();
    this.setText("[data-badge]", `第 ${this.roundIndex + 1} / ${this.totalRounds} 轮`);
    this.setText("[data-prompt]", r.prompt);
    this.setText("[data-sub]", r.sub);
    const dis = this.locked ? " disabled" : "";
    const names = r.visible.map((id) => S3_NODES[id].name).join("、");
    let html = "";
    if (r.kind === "chain" || r.kind === "fill") {
      const chain = r.kind === "chain" ? r.chain : r.chain;
      const stepsHtml = chain
        .map((id, i) => {
          let state = "";
          let show = S3_NODES[id].name;
          if (r.kind === "chain") {
            if (i < this.chainPick.length) state = `game-chip is-done`;
            else if (i === this.chainPick.length && this.phase === "chain") state = `game-chip is-current`;
            else state = `game-chip is-todo`;
            // future links stay hidden until the child builds them
            if (i >= this.chainPick.length) show = "?";
          } else {
            state = i === r.missingIdx ? (this.phase === "fill" ? "game-chip is-current" : "game-chip is-done") : "game-chip is-todo";
            if (i === r.missingIdx && this.phase === "fill") show = "?";
          }
          return `<span class="${state}">${show}</span>`;
        })
        .join('<span class="sci-arrow">→</span>');
      const pickBtns = SPECIES_IDS.map((id) => {
        const picked = this.chainPick.includes(id);
        const isVisible = r.visible.includes(id);
        if (!isVisible) return "";
        const disabled = this.locked || picked || (r.kind === "chain" && this.phase !== "chain") || (r.kind === "fill" && this.phase !== "fill");
        return `<button class="game-btn soft" data-act="species:${id}"${disabled ? " disabled" : ""}>${S3_NODES[id].name}</button>`;
      }).join("");
      html = `
        <div class="sci-steps" aria-label="食物链顺序">${stepsHtml}</div>
        <div class="sci-row">${pickBtns}</div>`;
      if (r.kind === "chain" && r.ask && this.phase === "reason") {
        html += `<div class="sci-group" data-ask>
          <div class="sci-q">想一想：${r.ask.q}</div>
          <div class="game-options">${r.ask.options.map((o, i) => `<button class="game-choice" data-act="ask:${i}"${dis}>${o}</button>`).join("")}</div>
        </div>`;
      }
      if (r.kind === "fill" && this.phase === "fill") {
        html += `<div class="sci-row"><span class="sci-note">在 3D 场景里点一种生物，或点上面的名字，把它放进“？”空位。</span></div>`;
      }
    } else if (r.kind === "web") {
      const pickBtns = r.visible
        .map((id) => {
          const sel = this.chainPick[0] === id;
          return `<button class="game-btn ${sel ? "on" : "soft"}" data-act="species:${id}" aria-pressed="${sel}"${this.locked || this.phase !== "add" ? " disabled" : ""}>${S3_NODES[id].name}</button>`;
        })
        .join("");
      html = `
        <div class="sci-row">${pickBtns}</div>
        <div class="sci-row"><span class="sci-note">${this.phase === "add" ? "先点被吃的生物，再点吃它的生物。已有 4 条线，新增 1 条。" : "新线加好了，数一数经过狐狸的食物链。"}</span></div>`;
      if (this.phase === "question") {
        html += `<div class="sci-group" data-webq>
          <div class="sci-q">想一想：${r.question.q}</div>
          <div class="game-options">${r.question.options.map((o, i) => `<button class="game-choice" data-act="webq:${i}"${dis}>${o}</button>`).join("")}</div>
        </div>`;
      }
    } else {
      // population reasoning
      const outcomeOptions = r.outcome.options
        .map((o, i) => `<button class="sci-card-choice" data-act="outcome:${i}"${this.phase !== "outcome" || this.locked ? " disabled" : ""}><span class="k">结果 ${"ABC"[i]}</span>${o}</button>`)
        .join("");
      html = `
        <div class="sci-group">
          <div class="sci-q">第一步 · 选结果：${r.outcome.q}</div>
          <div class="sci-cards">${outcomeOptions}</div>
        </div>`;
      if (this.phase === "reason") {
        html += `
          <div class="sci-row"><span class="game-chip on">${r.changeSummary}</span></div>
          <div class="sci-group" data-why>
            <div class="sci-q">第二步 · 说理由：${r.reason.q}</div>
            <div class="game-options">${r.reason.options.map((o, i) => `<button class="game-choice" data-act="why:${i}"${dis}>${o}</button>`).join("")}</div>
          </div>`;
      }
      if (this.phase === "outcome") {
        html += `<div class="sci-row"><span class="sci-note">选对结果后，3D 里的数量条会跟着变化，再说明理由。</span></div>`;
      }
    }
    this.q("[data-ctl]").innerHTML = html + (r.kind === "pop" ? "" : "");
    this.updateInteractives();
    this.frameCamera();
    void names;
  }

  protected onAction(act: string, arg: string, _el: HTMLElement): void {
    if (this.locked) return;
    if (act === "species") {
      this.pickSpecies(arg as SpeciesId);
      return;
    }
    if (act === "ask" || act === "webq" || act === "outcome" || act === "why") {
      this.answerChoice(act, Number(arg));
    }
  }

  protected hintText(level: HintLevel): string {
    return this.currentRound().hints[level - 1];
  }

  protected onHint(level: HintLevel): void {
    const r = this.currentRound();
    this.updateNodeVisuals();
    if (level !== 3 || this.locked) return;
    const expected = this.expectedNext();
    if (expected) {
      this.pulseEl(`[data-act="species:${expected}"]`);
      return;
    }
    if (r.kind === "chain" && r.ask && this.phase === "reason") this.pulseEl(`[data-act="ask:${r.ask.correct}"]`);
    else if (r.kind === "web" && this.phase === "question") this.pulseEl(`[data-act="webq:${r.question.correct}"]`);
    else if (r.kind === "pop" && this.phase === "outcome") this.pulseEl(`[data-act="outcome:${r.outcome.correct}"]`);
    else if (r.kind === "pop" && this.phase === "reason") this.pulseEl(`[data-act="why:${r.reason.correct}"]`);
  }

  update(dt: number, elapsed: number): void {
    if (this.disposed || !this.linkRoot) return;
    // population bars ease toward their targets
    for (const id of SPECIES_IDS) {
      const rt = this.nodeRuntime[id];
      if (!rt) continue;
      if (Math.abs(rt.barCurrent - rt.barTarget) > 0.001) {
        rt.barCurrent = damp(rt.barCurrent, rt.barTarget, 3.2, dt);
        rt.barFill.scale.y = 0.16 + 0.95 * rt.barCurrent;
      }
    }
    // energy dots travel from prey to predator
    for (const l of this.energyLinks) {
      const t = (elapsed * l.speed + l.offset) % 1;
      l.dot.position.copy(l.curve.getPoint(t));
      const s = 0.85 + Math.sin(elapsed * 6 + l.offset * 8) * 0.18;
      l.dot.scale.setScalar(s);
    }
    if (this.hintMarker.visible) {
      const s = 1.55 + Math.sin(elapsed * 4.2) * 0.14;
      this.hintRing.scale.set(s, s, 1);
    }
    if (this.gapMarker.visible) {
      this.gapMarker.position.y = 2.1 + Math.sin(elapsed * 2.6) * 0.07;
    }
    if (this.pollen) {
      this.pollen.position.y = Math.sin(elapsed * 0.4) * 0.12;
      this.pollen.rotation.y = Math.sin(elapsed * 0.08) * 0.08;
    }
  }
}

void makeGlowTexture;
void addClouds;

export const modules: GameModule[] = [
  {
    templateId: "s01",
    missions: S01_MISSIONS,
    create(ctx: GameContext) {
      return new ShadowTheater(ctx);
    },
  },
  {
    templateId: "s02",
    missions: S02_MISSIONS,
    create(ctx: GameContext) {
      return new CircuitCottage(ctx);
    },
  },
  {
    templateId: "s03",
    missions: S03_MISSIONS,
    create(ctx: GameContext) {
      return new EcoStation(ctx);
    },
  },
];
