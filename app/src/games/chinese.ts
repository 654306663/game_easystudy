import * as THREE from "three";
import { TEMPLATES_BY_ID } from "../core/content";
import type { EvidenceKind, HintLevel, MissionDef } from "../core/types";
import {
  BaseGame,
  addClouds,
  addSoftShadow,
  clamp,
  createGameScene,
  damp,
  disposeThree,
  easeInOutQuad,
  easeOutCubic,
  installTapPicker,
  makeLabel,
  setPickable,
  type GameContext,
  type GameModule,
} from "./kit";

// ============================================================================
// Shared helpers
// ============================================================================

const FONT_STACK = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';

function esc(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function makeGlowTexture(inner = "#fff6cc", outer = "#ffb347", size = 160): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.3, outer);
  grad.addColorStop(0.62, "rgba(255, 176, 80, 0.38)");
  grad.addColorStop(1, "rgba(255, 170, 60, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft golden ring used to point at the next correct 3D object on the L3 hint. */
function makeRingTexture(color = "#ffd166", size = 256): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, size, size);
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, "rgba(255, 209, 102, 0)");
  grad.addColorStop(0.7, "rgba(255, 209, 102, 0.16)");
  grad.addColorStop(1, "rgba(255, 190, 70, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = color;
  g.lineWidth = 13;
  g.shadowColor = color;
  g.shadowBlur = 22;
  g.beginPath();
  g.arc(size / 2, size / 2, size * 0.34, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 5;
  g.shadowBlur = 0;
  g.strokeStyle = "rgba(255, 248, 214, 0.95)";
  g.beginPath();
  g.arc(size / 2, size / 2, size * 0.34, 0, Math.PI * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type ColorRep = THREE.ColorRepresentation;

interface MeshOpts {
  rough?: number;
  metal?: number;
  emissive?: ColorRep;
  emissiveIntensity?: number;
  cast?: boolean;
  receive?: boolean;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  transparent?: boolean;
  opacity?: number;
}

function addPrim(parent: THREE.Object3D, geo: THREE.BufferGeometry, color: ColorRep, x: number, y: number, z: number, opts: MeshOpts = {}): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.rough ?? 0.85,
    metalness: opts.metal ?? 0.02,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });
  if (opts.transparent) {
    mat.transparent = true;
    mat.opacity = opts.opacity ?? 0.6;
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0);
  if (opts.scaleX !== undefined || opts.scaleY !== undefined || opts.scaleZ !== undefined) {
    mesh.scale.set(opts.scaleX ?? 1, opts.scaleY ?? 1, opts.scaleZ ?? 1);
  }
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  parent.add(mesh);
  return mesh;
}

const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, color: ColorRep, x: number, y: number, z: number, opts: MeshOpts = {}): THREE.Mesh =>
  addPrim(parent, new THREE.BoxGeometry(w, h, d), color, x, y, z, opts);
const addCyl = (parent: THREE.Object3D, rt: number, rb: number, h: number, color: ColorRep, x: number, y: number, z: number, opts: MeshOpts = {}, seg = 12): THREE.Mesh =>
  addPrim(parent, new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, opts);
const addSphere = (parent: THREE.Object3D, r: number, color: ColorRep, x: number, y: number, z: number, opts: MeshOpts = {}, ws = 16, hs = 12): THREE.Mesh =>
  addPrim(parent, new THREE.SphereGeometry(r, ws, hs), color, x, y, z, opts);
const addCone = (parent: THREE.Object3D, r: number, h: number, color: ColorRep, x: number, y: number, z: number, opts: MeshOpts = {}, seg = 8): THREE.Mesh =>
  addPrim(parent, new THREE.ConeGeometry(r, h, seg), color, x, y, z, opts);

interface MoveTween {
  obj: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  arc: number;
  done?: () => void;
}

function disposeSprite(sp: THREE.Sprite | null): void {
  if (!sp) return;
  sp.parent?.remove(sp);
  const mat = sp.material as THREE.SpriteMaterial;
  mat.map?.dispose();
  mat.dispose();
}

/** Lightweight additive sparkle burst system (no timers, driven from update). */
class SparkSystem {
  private items: { sp: THREE.Sprite; vel: THREE.Vector3; life: number; max: number; size: number }[] = [];

  constructor(
    private parent: THREE.Object3D,
    private map: THREE.Texture,
    private tint = 0xffe9a8,
  ) {}

  burst(center: THREE.Vector3, count = 8, spread = 1.1, up = 1.6): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.map,
        color: this.tint,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sp = new THREE.Sprite(mat);
      const size = 0.32 + Math.random() * 0.4;
      sp.scale.set(size, size, 1);
      sp.position.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.5, (Math.random() - 0.5) * 0.45));
      this.parent.add(sp);
      const life = 0.62 + Math.random() * 0.5;
      this.items.push({
        sp,
        vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, up * (0.45 + Math.random() * 0.7), (Math.random() - 0.5) * 0.7),
        life,
        max: life,
        size,
      });
    }
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.parent.remove(it.sp);
        it.sp.material.dispose();
        this.items.splice(i, 1);
        continue;
      }
      it.sp.position.addScaledVector(it.vel, dt);
      it.vel.y -= 1.5 * dt;
      const k = it.life / it.max;
      it.sp.scale.setScalar(it.size * (0.4 + 0.6 * k));
      it.sp.material.opacity = Math.min(1, k * 1.5);
    }
  }

  clear(): void {
    for (const it of this.items) {
      this.parent.remove(it.sp);
      it.sp.material.dispose();
    }
    this.items = [];
  }
}

/** Replace the "___" blank with an underlined gap for the DOM prompt. */
function sentenceHtml(sentence: string): string {
  const blank =
    '<span aria-label="空格" style="display:inline-block;min-width:2.1em;border-bottom:3px solid #d99a35;margin:0 .16em;height:1em;vertical-align:-0.08em"></span>';
  return esc(sentence).replace("___", blank);
}

/** Split a sentence into 1-3 readable lines for the 3D sign. */
function wrapSign(text: string, maxChars = 15, singleMax = 9): string[] {
  const clauses = text.match(/[^，。！？；：]+[，。！？；：]?/g) ?? [text];
  if (text.length <= singleMax) return [text];
  // Prefer two balanced lines when possible.
  let best: [string, string] | null = null;
  let bestMax = Infinity;
  let left = "";
  for (let i = 0; i < clauses.length - 1; i++) {
    left += clauses[i];
    const right = clauses.slice(i + 1).join("");
    const m = Math.max(left.length, right.length);
    if (left.length <= maxChars && right.length <= maxChars && m < bestMax) {
      best = [left, right];
      bestMax = m;
    }
  }
  if (best) return best;
  // Otherwise greedily wrap clauses within maxChars.
  const lines: string[] = [];
  let cur = "";
  for (const clause of clauses) {
    if (cur && cur.length + clause.length > maxChars) {
      lines.push(cur);
      cur = clause;
    } else {
      cur += clause;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function signText(text: string): string {
  return text.replace("___", "（　）");
}

// ============================================================================
// C-01 汉字积木坊 — 青 / 包字族，形旁表意
// ============================================================================

interface RadicalInfo {
  name: string;
  meaning: string;
  color: string;
}

const RADICALS: Record<string, RadicalInfo> = {
  "氵": { name: "三点水", meaning: "和水有关", color: "#3f8fc4" },
  "日": { name: "日字旁", meaning: "和太阳、天气有关", color: "#e39a2d" },
  "讠": { name: "言字旁", meaning: "和说话有关", color: "#8a63c2" },
  "忄": { name: "竖心旁", meaning: "和心情有关", color: "#cf5f7e" },
  "扌": { name: "提手旁", meaning: "和手的动作有关", color: "#e07f3c" },
  "足": { name: "足字旁", meaning: "和脚、跑跳有关", color: "#4e9e68" },
  "火": { name: "火字旁", meaning: "和火有关", color: "#d54a33" },
  "饣": { name: "食字旁", meaning: "和吃饭有关", color: "#c9972f" },
  "雨": { name: "雨字头", meaning: "和天气、雨水有关", color: "#5478b8" },
  "米": { name: "米字旁", meaning: "和米、粮食有关", color: "#b99a45" },
};

const PHONETICS: Record<string, { pinyin: string; color: string }> = {
  "青": { pinyin: "qīng", color: "#2f9d86" },
  "包": { pinyin: "bāo", color: "#c07f35" },
};

type BlockRole = "semantic" | "phonetic" | "distractor";
type Structure = "lr" | "tb";

interface C01Round {
  target: string;
  pinyin: string;
  word: string;
  sentence: string;
  clue: string;
  structure: Structure;
  semantic: string;
  phonetic: string;
  /** Glyphs in the order they sit on the rack (first row takes 2, or 3 when there are 5). */
  blocks: string[];
  meaningOptions: string[];
  meaningAnswer: number;
  tags: string[];
}

interface C01RoundInput {
  target: string;
  pinyin: string;
  word: string;
  sentence: string;
  clue: string;
  structure: Structure;
  semantic: string;
  phonetic: string;
  blocks: string[];
  /** Where the correct meaning sits among the three options. */
  meaningOrder: 0 | 1 | 2;
  meaningDistractors?: [string, string];
  tags: string[];
}

function mkC01Round(input: C01RoundInput): C01Round {
  const { semantic, phonetic, blocks } = input;
  const semanticInfo = RADICALS[semantic];
  const phoneticInfo = PHONETICS[phonetic];
  if (!semanticInfo || !phoneticInfo) throw new Error(`C-01 数据缺少部件：${semantic}/${phonetic}`);
  if (!blocks.includes(semantic) || !blocks.includes(phonetic)) throw new Error(`C-01 积木缺少目标部件：${input.target}`);
  if (new Set(blocks).size !== blocks.length) throw new Error(`C-01 积木重复：${input.target}`);
  const distractGlyphs = input.meaningDistractors ?? blocks.filter((g) => g !== semantic && g !== phonetic && RADICALS[g]);
  const wrongMeanings = distractGlyphs.slice(0, 2).map((g) => RADICALS[g].meaning);
  if (wrongMeanings.length < 2) throw new Error(`C-01 缺少字义干扰项：${input.target}`);
  const options = [...wrongMeanings];
  options.splice(input.meaningOrder, 0, semanticInfo.meaning);
  if (new Set(options).size !== 3) throw new Error(`C-01 字义选项重复：${input.target}`);
  return {
    target: input.target,
    pinyin: input.pinyin,
    word: input.word,
    sentence: input.sentence,
    clue: input.clue,
    structure: input.structure,
    semantic,
    phonetic,
    blocks: input.blocks,
    meaningOptions: options,
    meaningAnswer: input.meaningOrder,
    tags: input.tags,
  };
}

const C01_M1: C01Round[] = [
  mkC01Round({
    target: "清",
    pinyin: "qīng",
    word: "清水",
    sentence: "小河里的水真___，能看见水底的鹅卵石。",
    clue: "水很干净、很清澈",
    structure: "lr",
    semantic: "氵",
    phonetic: "青",
    blocks: ["日", "氵", "青", "讠"],
    meaningOrder: 1,
    tags: ["青字族", "左右结构", "形旁表意"],
  }),
  mkC01Round({
    target: "晴",
    pinyin: "qíng",
    word: "晴天",
    sentence: "下过雨，太阳出来了，今天是个大___天。",
    clue: "太阳出来了，天气很好",
    structure: "lr",
    semantic: "日",
    phonetic: "青",
    blocks: ["讠", "青", "氵", "日"],
    meaningOrder: 2,
    tags: ["青字族", "左右结构", "形旁表意"],
  }),
  mkC01Round({
    target: "请",
    pinyin: "qǐng",
    word: "请问",
    sentence: "想请人帮忙，要有礼貌地说：“___你帮我一下，好吗？”",
    clue: "用礼貌的话请人帮忙",
    structure: "lr",
    semantic: "讠",
    phonetic: "青",
    blocks: ["忄", "讠", "日", "青"],
    meaningOrder: 0,
    tags: ["青字族", "左右结构", "形旁表意"],
  }),
  mkC01Round({
    target: "情",
    pinyin: "qíng",
    word: "心情",
    sentence: "今天要去春游，我的心___特别好。",
    clue: "心里的感受、心情",
    structure: "lr",
    semantic: "忄",
    phonetic: "青",
    blocks: ["日", "忄", "氵", "青"],
    meaningOrder: 1,
    tags: ["青字族", "左右结构", "形旁表意"],
  }),
];

const C01_M2: C01Round[] = [
  mkC01Round({
    target: "抱",
    pinyin: "bào",
    word: "抱住",
    sentence: "妹妹摔倒了，哥哥连忙把她___起来。",
    clue: "用手臂围住",
    structure: "lr",
    semantic: "扌",
    phonetic: "包",
    blocks: ["足", "包", "扌", "火"],
    meaningOrder: 2,
    tags: ["包字族", "左右结构", "形旁表意"],
  }),
  mkC01Round({
    target: "饱",
    pinyin: "bǎo",
    word: "吃饱",
    sentence: "小猫咪___了，肚子圆滚滚的，正在晒太阳。",
    clue: "吃得很满足",
    structure: "lr",
    semantic: "饣",
    phonetic: "包",
    blocks: ["包", "火", "饣", "扌"],
    meaningOrder: 0,
    tags: ["包字族", "左右结构", "形旁表意"],
  }),
  mkC01Round({
    target: "跑",
    pinyin: "pǎo",
    word: "跑步",
    sentence: "运动会上，他___得飞快，第一个冲过终点线。",
    clue: "用脚飞快地前进",
    structure: "lr",
    semantic: "足",
    phonetic: "包",
    blocks: ["足", "扌", "包", "饣"],
    meaningOrder: 1,
    tags: ["包字族", "左右结构", "形旁表意"],
  }),
  mkC01Round({
    target: "雹",
    pinyin: "báo",
    word: "冰雹",
    sentence: "夏天的午后，天上突然落下许多小冰粒，原来是下___了。",
    clue: "天上落下的小冰粒",
    structure: "tb",
    semantic: "雨",
    phonetic: "包",
    blocks: ["包", "雨", "扌", "火"],
    meaningOrder: 1,
    tags: ["包字族", "上下结构", "形旁表意"],
  }),
];

const C01_M3: C01Round[] = [
  mkC01Round({
    target: "晴",
    pinyin: "qíng",
    word: "晴朗",
    sentence: "下了几天雨，今天太阳出来了，天空一片___朗。",
    clue: "雨停了，太阳出来了",
    structure: "lr",
    semantic: "日",
    phonetic: "青",
    blocks: ["米", "日", "青", "氵", "讠"],
    meaningOrder: 1,
    meaningDistractors: ["米", "氵"],
    tags: ["青包字族", "综合运用", "形旁表意"],
  }),
  mkC01Round({
    target: "清",
    pinyin: "qīng",
    word: "清泉",
    sentence: "山间的泉水又凉又甜，喝一口，真是___泉。",
    clue: "泉水干净、清澈",
    structure: "lr",
    semantic: "氵",
    phonetic: "青",
    blocks: ["讠", "氵", "米", "日", "青"],
    meaningOrder: 0,
    meaningDistractors: ["讠", "米"],
    tags: ["青包字族", "综合运用", "形旁表意"],
  }),
  mkC01Round({
    target: "抱",
    pinyin: "bào",
    word: "怀抱",
    sentence: "风很大，妈妈把我___在怀里。",
    clue: "用手臂围住",
    structure: "lr",
    semantic: "扌",
    phonetic: "包",
    blocks: ["足", "饣", "包", "扌", "火"],
    meaningOrder: 1,
    meaningDistractors: ["足", "饣"],
    tags: ["青包字族", "综合运用", "形旁表意"],
  }),
  mkC01Round({
    target: "跑",
    pinyin: "pǎo",
    word: "奔跑",
    sentence: "发令枪一响，他像离弦的箭一样___了出去。",
    clue: "用脚飞快地向前冲",
    structure: "lr",
    semantic: "足",
    phonetic: "包",
    blocks: ["扌", "火", "包", "足", "饣"],
    meaningOrder: 1,
    meaningDistractors: ["扌", "火"],
    tags: ["青包字族", "综合运用", "形旁表意"],
  }),
];

const C01_ROUND_SETS: C01Round[][] = [C01_M1, C01_M2, C01_M3];

const C01_OBJECTIVE = TEMPLATES_BY_ID["c01"].objectiveId;

const C01_MISSION_DEFS: MissionDef[] = [
  {
    id: "c01-m1",
    templateId: "c01",
    title: "青字族·左右拼字",
    difficulty: 1,
    summary: "读句子，选出和字义有关的偏旁，和“青”拼成清、晴、请、情，再指出表意部件。",
    estimatedMinutes: 2,
    objectiveId: C01_OBJECTIVE,
    rounds: C01_M1.length,
  },
  {
    id: "c01-m2",
    templateId: "c01",
    title: "包字族·左右与上下",
    difficulty: 2,
    summary: "“包”字族来了新伙伴：抱、饱、跑，还有上下结构的“雹”。读句子，把偏旁放对位置。",
    estimatedMinutes: 3,
    objectiveId: C01_OBJECTIVE,
    rounds: C01_M2.length,
  },
  {
    id: "c01-m3",
    templateId: "c01",
    title: "青包字族·综合挑战",
    difficulty: 3,
    summary: "青、包两个字族混在一起，干扰积木更多了。读句子、辨字义，独立拼出正确的字。",
    estimatedMinutes: 3,
    objectiveId: C01_OBJECTIVE,
    rounds: C01_M3.length,
  },
];

interface C01BlockView {
  glyph: string;
  role: BlockRole;
  group: THREE.Group;
  boxMat: THREE.MeshStandardMaterial;
  home: THREE.Vector3;
  placed: boolean;
  phase: number;
  shakeT: number;
}

function makeGlyphFaceTexture(glyph: string, label: string, color: string): THREE.CanvasTexture {
  const W = 512;
  const H = 560;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, W, H);
  g.fillStyle = color;
  roundRectPath(g, 6, 6, W - 12, H - 12, 48);
  g.fill();
  g.fillStyle = "#fff9ee";
  roundRectPath(g, 32, 32, W - 64, H - 64, 34);
  g.fill();
  g.strokeStyle = "rgba(70,45,20,0.55)";
  g.lineWidth = 6;
  roundRectPath(g, 32, 32, W - 64, H - 64, 34);
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.arc(W - 82, 84, 15, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#2a2119";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `900 ${glyph.length > 1 ? 200 : 250}px ${FONT_STACK}`;
  g.fillText(glyph, W / 2, 246);
  g.fillStyle = "#6b543c";
  g.font = `700 46px ${FONT_STACK}`;
  g.fillText(label, W / 2, 470);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

class C01Game extends BaseGame {
  private root: HTMLElement;
  private rounds: C01Round[];
  private roundIdx = 0;
  private round!: C01Round;
  private phase: "assemble" | "identify" | "meaning" | "complete" = "assemble";
  private locked = false;
  private errors = 0;
  private errorTags = new Set<string>();
  private hintChoice: number | null = null;
  private roundRecorded = false;
  private inlineText = "";
  private inlineTone: "good" | "bad" | "info" | "" = "";
  private interactives: THREE.Object3D[] = [];
  private roundGroup: THREE.Group | null = null;
  private blocks: C01BlockView[] = [];
  private placedGlyphs: (string | undefined)[] = [];
  private slotTargets: THREE.Vector3[] = [];
  private signSprite: THREE.Sprite | null = null;
  private plaqueSprite: THREE.Sprite | null = null;
  private signGlow: THREE.Sprite | null = null;
  private signLight: THREE.PointLight | null = null;
  private signGlowTarget = 0;
  private signLightTarget = 0;
  private hintRings: THREE.Mesh[] = [];
  private tweens: MoveTween[] = [];
  private timers: number[] = [];
  private sparks: SparkSystem | null = null;
  private sparkTex: THREE.Texture | null = null;
  private staticGlowTex: THREE.Texture | null = null;
  private roundGlowTex: THREE.Texture | null = null;
  private dust: THREE.Points | null = null;
  private time = 0;
  private camPos = new THREE.Vector3(0, 6.4, 17.5);
  private camLook = new THREE.Vector3(0, 4.3, 0);

  constructor(ctx: GameContext) {
    super(ctx);
    this.root = ctx.root;
    this.rounds = C01_ROUND_SETS[ctx.mission.difficulty - 1] ?? C01_ROUND_SETS[0];
    const { scene, camera } = createGameScene(ctx.stage, {
      cameraPos: [0, 6.4, 17.5],
      lookAt: [0, 4.3, 0],
      fov: 42,
      skyTop: "#f3c58a",
      skyBottom: "#fbe6c4",
    });
    this.scene = scene;
    this.camera = camera;
  }

  start(): void {
    this.applyCamera();
    this.staticGlowTex = makeGlowTexture();
    this.sparkTex = makeGlowTexture("#fffbe0", "#ffcf7a");
    this.buildStatic();
    this.cleanups.push(
      installTapPicker(this.ctx.stage.canvas, () => this.camera, () => this.interactives, () => {}, {
        enabled: () => !this.locked && !this.disposed,
        hoverCursor: true,
      }),
    );
    this.setupRound();
  }

  onResize(): void {
    this.applyCamera();
  }

  requestHint(level: HintLevel): string {
    const r = this.round;
    if (!r) return "先读一读句子，再开始拼字。";
    this.clearHintRings();
    if (this.roundRecorded || this.phase === "complete") return "这一轮已经完成啦，招牌已经亮起来了。";
    if (this.phase === "assemble") {
      const sem = this.blocks.find((b) => b && b.role === "semantic");
      const pho = this.blocks.find((b) => b && b.role === "phonetic");
      if (!sem || !pho) return "先读句子，再选出合适的部件。";
      if (level === 3) {
        if (!sem.placed) {
          if (!this.locked) this.placeBlock(sem);
          if (!pho.placed) this.showHintRingOnBlock(pho);
          this.renderPanel();
          return `我先帮你把形旁「${r.semantic}」放进字槽；接下来你来找「${r.phonetic}」，把它放进另一个字槽。`;
        }
        this.showHintRingOnBlock(pho);
        return `形旁「${r.semantic}」已经在字槽里了。再点「${r.phonetic}」，把它放进另一个字槽。`;
      }
      if (level === 2) {
        const info = RADICALS[r.semantic];
        return `形旁和字义有关：${info.name}「${r.semantic}」常和「${info.meaning}」有关；「${r.phonetic}」提示读音。把形旁放进字槽。`;
      }
      this.showHintRingAt(this.slotTargets[0].x, this.slotTargets[0].y - 0.58 + 0.04, this.slotTargets[0].z);
      return `先读句子，想想这个字的意思：${r.clue}。再把和这个意思有关的偏旁放进发光的字槽。`;
    }
    if (this.phase === "identify") {
      const sem = this.blocks.find((b) => b && b.role === "semantic");
      if (level === 3) {
        if (sem) this.showHintRingOnBlock(sem);
        return `选「${r.semantic}」：${RADICALS[r.semantic].name}提示「${RADICALS[r.semantic].meaning}」，它就是表意部件。`;
      }
      if (level === 2) {
        return `一个部件提示读音（声旁），另一个部件提示意思（形旁）。「${r.phonetic}」提示读音，那表意部件是哪一个？`;
      }
      return "看看两个字块：哪个和句子的意思有关？点它一下，或者点下面的按钮。";
    }
    if (level === 3) {
      this.hintChoice = r.meaningAnswer;
      this.renderPanel();
      return `选「${RADICALS[r.semantic].meaning}」：${RADICALS[r.semantic].name}「${r.semantic}」提示的就是这个意思。`;
    }
    if (level === 2) {
      return `「${r.semantic}」是${RADICALS[r.semantic].name}，它常和什么有关？想想刚才句子里说的是什么。`;
    }
    return `再看看你刚才点出的形旁「${r.semantic}」：它提示的是什么？`;
  }

  update(dt: number, elapsed: number): void {
    this.time = elapsed;
    const reduce = this.ctx.profile.settings.reduceMotion;
    if (!reduce) {
      this.camera.position.x = this.camPos.x + Math.sin(elapsed * 0.22) * 0.14;
      this.camera.position.y = this.camPos.y + Math.sin(elapsed * 0.31) * 0.04;
      this.camera.lookAt(this.camLook);
    }
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      const e = easeOutCubic(k);
      tw.obj.position.lerpVectors(tw.from, tw.to, e);
      tw.obj.position.y += Math.sin(k * Math.PI) * tw.arc;
      if (k >= 1) {
        tw.obj.position.copy(tw.to);
        this.tweens.splice(i, 1);
        tw.done?.();
      }
    }
    for (const b of this.blocks) {
      if (!b) continue;
      if (b.shakeT > 0) {
        b.shakeT = Math.max(0, b.shakeT - dt);
        const k = b.shakeT / 0.38;
        b.group.position.x = b.home.x + Math.sin(b.shakeT * 46) * 0.09 * k;
        if (b.shakeT === 0) b.group.position.x = b.home.x;
      }
      if (!b.placed) {
        const flying = this.tweens.some((tw) => tw.obj === b.group);
        if (!flying) {
          b.group.position.y = b.home.y + Math.sin(elapsed * 1.7 + b.phase) * 0.028;
          b.group.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.012;
        }
      }
    }
    for (const ring of this.hintRings) {
      if (ring.visible) {
        const s = 1 + 0.09 * Math.sin(elapsed * 5.6);
        ring.scale.set(s, s, 1);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.72 + 0.24 * Math.sin(elapsed * 5.6);
      }
    }
    if (this.signGlow) {
      const m = this.signGlow.material as THREE.SpriteMaterial;
      m.opacity = damp(m.opacity, this.signGlowTarget, 4, dt);
    }
    if (this.signLight) this.signLight.intensity = damp(this.signLight.intensity, this.signLightTarget, 4, dt);
    if (this.dust) {
      this.dust.rotation.y = Math.sin(elapsed * 0.07) * 0.12;
      this.dust.position.y = Math.sin(elapsed * 0.4) * 0.1;
    }
    this.sparks?.update(dt);
  }

  protected onDispose(): void {
    for (const id of this.timers.splice(0)) window.clearTimeout(id);
    this.sparks?.clear();
    disposeThree(this.scene);
    this.sparkTex?.dispose();
    this.sparkTex = null;
    this.staticGlowTex = null;
    this.roundGroup = null;
    this.blocks = [];
    this.interactives = [];
  }

  // ---- scene -----------------------------------------------------------------

  private applyCamera(): void {
    const w = Math.max(1, this.ctx.stage.width);
    const h = Math.max(1, this.ctx.stage.height);
    const portrait = w / h < 0.95;
    this.camera.fov = 42;
    this.camera.aspect = w / h;
    let shift = 0.11;
    if (portrait) {
      // Pull back and lift on phones so both blocks, the trays and the sign stay above the tall bottom panel.
      this.camPos.set(0, 7.4, 21.0);
      this.camLook.set(0, 4.2, 0);
      shift = 0.15;
    } else if (h < 560) {
      // Short landscape phones: the panel can take half the height, so shrink the stage and lift it further.
      this.camPos.set(0, 8.4, 26.0);
      this.camLook.set(0, 3.4, 0);
      shift = 0.14;
    } else {
      this.camPos.set(0, 6.4, 17.5);
      this.camLook.set(0, 4.3, 0);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    // Lift the whole stage so the bottom DOM panel never hides the workbench.
    this.camera.setViewOffset(w, h, 0, Math.round(h * shift), w, h);
    this.camera.updateProjectionMatrix();
  }

  private buildStatic(): void {
    const s = this.scene;
    addBox(s, 36, 0.4, 28, "#5a3a27", 0, -0.22, 1, { cast: false });
    for (let i = -7; i <= 7; i++) addBox(s, 3.2, 0.04, 0.1, "#6b4830", i * 2.1, 0.0, 2.4, { cast: false, receive: false });
    // Back wall with timber frame.
    addBox(s, 32, 14, 0.5, "#895636", 0, 6.2, -3.55, { cast: false });
    for (let i = -8; i <= 8; i++) addBox(s, 0.1, 13.2, 0.05, "#75482e", i * 1.85, 6.2, -3.28, { cast: false });
    addBox(s, 32, 0.34, 0.36, "#5f3a23", 0, 4.95, -3.2, { cast: false });
    addBox(s, 32, 0.34, 0.36, "#5f3a23", 0, 9.1, -3.2, { cast: false });
    addBox(s, 0.5, 14, 0.5, "#5f3a23", -5.8, 6.2, -3.2, { cast: false });
    addBox(s, 0.5, 14, 0.5, "#5f3a23", 5.8, 6.2, -3.2, { cast: false });
    addBox(s, 0.34, 30, 0.34, "#5f3a23", 0, 9.2, -3.15, { cast: false, rotZ: Math.PI / 2 });
    // Side shelves with jars and scrolls.
    const jarColors = ["#cf9a52", "#4d8f9a", "#b45a4a"];
    for (const side of [-1, 1]) {
      const x = side * 6.35;
      for (const yy of [3.0, 4.9, 6.8]) addBox(s, 2.5, 0.16, 1.0, "#6f4529", x, yy, -2.9, { cast: false });
      for (let j = 0; j < 3; j++) addCyl(s, 0.2, 0.28, 0.52, jarColors[j], x - 0.75 + j * 0.75, 3.42, -2.8, { rough: 0.5, cast: false }, 10);
      for (let j = 0; j < 2; j++) addCyl(s, 0.16, 0.2, 0.86, "#e6d3a8", x - 0.55 + j * 1.1, 5.48, -2.85, { rotZ: 0.22, cast: false }, 10);
      addBox(s, 0.66, 0.86, 0.3, "#f0e2bd", x + 0.45, 7.38, -2.8, { cast: false });
      addBox(s, 0.72, 0.08, 0.36, "#7a4a2c", x + 0.45, 7.82, -2.8, { cast: false });
      addBox(s, 0.3, 1.8, 0.3, "#5f3a23", x - 1.25, 3.0, -3.0, { cast: false });
    }
    // Hanging lanterns (small ones stay in frame on phones).
    this.addHangingLantern(s, -3.46, 5.5, -2.3, 0.36);
    this.addHangingLantern(s, 3.46, 5.5, -2.3, 0.36);
    this.addHangingLantern(s, -5.7, 7.0, -2.0, 0.62);
    this.addHangingLantern(s, 5.7, 7.0, -2.0, 0.62);
    // 字匠铺 vertical plaque.
    addBox(s, 0.66, 2.3, 0.14, "#3f2717", -4.34, 6.95, -2.82, { cast: false });
    addBox(s, 0.74, 0.08, 0.2, "#c9963f", -4.34, 8.15, -2.8, { cast: false });
    addBox(s, 0.74, 0.08, 0.2, "#c9963f", -4.34, 5.75, -2.8, { cast: false });
    const shop = makeLabel("字\n匠\n铺", {
      bg: "#3b2416",
      bgAlpha: 0.98,
      color: "#f6d58c",
      borderColor: "#c9963f",
      borderWidth: 5,
      fontPx: 72,
      fontWeight: 800,
      paddingX: 22,
      paddingY: 24,
      height: 1.92,
      radius: 16,
    });
    shop.position.set(-4.34, 6.95, -2.72);
    s.add(shop);
    // Warm dust motes.
    const count = 60;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 11;
      pos[i * 3 + 1] = 1.4 + Math.random() * 7.2;
      pos[i * 3 + 2] = -2.4 + Math.random() * 4.6;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: 0xffe2a8, size: 0.075, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    s.add(dust);
    this.dust = dust;
  }

  private addHangingLantern(parent: THREE.Object3D, x: number, y: number, z: number, radius: number): void {
    addCyl(parent, 0.022, 0.022, 2.2, "#c9a15a", x, y + radius * 1.1 + 1.1, z, { cast: false });
    addSphere(parent, radius, "#c9432f", x, y, z, { emissive: "#ff7a2e", emissiveIntensity: 0.55, rough: 0.5, scaleY: 1.16 }, 14, 10);
    addCyl(parent, radius * 0.42, radius * 0.42, 0.1, "#e0b05a", x, y + radius * 1.12, z, { cast: false, metal: 0.3, rough: 0.5 }, 10);
    addCyl(parent, radius * 0.42, radius * 0.42, 0.1, "#e0b05a", x, y - radius * 1.12, z, { cast: false, metal: 0.3, rough: 0.5 }, 10);
    addCyl(parent, radius * 0.08, radius * 0.16, radius * 1.0, "#d24b34", x, y - radius * 1.6, z, { cast: false }, 8);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.staticGlowTex ?? undefined, color: 0xffc27a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    glow.position.set(x, y, z + 0.08);
    glow.scale.setScalar(radius * 5.4);
    parent.add(glow);
  }

  // ---- round lifecycle -------------------------------------------------------

  private setupRound(): void {
    this.clearRound();
    this.round = this.rounds[this.roundIdx];
    this.phase = "assemble";
    this.locked = false;
    this.errors = 0;
    this.errorTags.clear();
    this.hintChoice = null;
    this.roundRecorded = false;
    this.placedGlyphs = [];
    this.blocks = [];
    this.interactives = [];
    this.tweens = [];
    this.hintRings = [];
    this.inlineText = "";
    this.inlineTone = "";
    const g = new THREE.Group();
    this.roundGroup = g;
    this.scene.add(g);
    this.roundGlowTex = makeGlowTexture("#fff3c2", "#ffb35c");
    this.sparks = this.sparkTex ? new SparkSystem(g, this.sparkTex) : null;
    this.buildRound();
    this.renderPanel();
  }

  private clearRound(): void {
    this.sparks?.clear();
    this.sparks = null;
    this.tweens = [];
    this.blocks = [];
    this.interactives = [];
    this.hintRings = [];
    this.placedGlyphs = [];
    this.signSprite = null;
    this.plaqueSprite = null;
    this.signGlow = null;
    this.signLight = null;
    this.roundGlowTex = null;
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
      this.roundGroup = null;
    }
  }

  private buildRound(): void {
    const g = this.roundGroup;
    if (!g) return;
    const r = this.round;
    const tb = r.structure === "tb";
    const trayZ = -1.34;
    // The semantic part always goes in slot 0 (left / top), the phonetic part in slot 1 (right / bottom).
    const cells: THREE.Vector3[] = tb
      ? [new THREE.Vector3(0, 5.23, trayZ), new THREE.Vector3(0, 4.08, trayZ)]
      : [new THREE.Vector3(-0.64, 4.08, trayZ), new THREE.Vector3(0.64, 4.08, trayZ)];
    this.slotTargets = cells;

    // Tall character cabinet with two trays.
    addBox(g, 2.95, 3.5, 0.95, "#7b4a2c", 0, 1.75, -1.85);
    addBox(g, 3.15, 0.14, 1.05, "#d0a05c", 0, 3.45, -1.82, { rough: 0.55, metal: 0.25 });
    addBox(g, 2.3, 1.7, 0.08, "#8a5738", 0, 1.7, -1.35);
    addBox(g, 2.0, 0.08, 0.03, "#c99754", 0, 2.62, -1.3, { cast: false });
    addBox(g, 2.0, 0.08, 0.03, "#c99754", 0, 0.78, -1.3, { cast: false });
    addSphere(g, 0.09, "#e8c06a", 0, 1.7, -1.29, { metal: 0.5, rough: 0.35, cast: false });
    for (const c of cells) {
      const backZ = -1.64;
      addBox(g, 1.22, 1.22, 0.08, "#33220f", c.x, c.y, backZ, { cast: false });
      addBox(g, 1.34, 0.09, 0.22, "#c99754", c.x, c.y + 0.63, backZ + 0.08, { cast: false, rough: 0.5, metal: 0.25 });
      addBox(g, 1.34, 0.09, 0.22, "#c99754", c.x, c.y - 0.63, backZ + 0.08, { cast: false, rough: 0.5, metal: 0.25 });
      addBox(g, 0.09, 1.24, 0.22, "#c99754", c.x - 0.63, c.y, backZ + 0.08, { cast: false, rough: 0.5, metal: 0.25 });
      addBox(g, 0.09, 1.24, 0.22, "#c99754", c.x + 0.63, c.y, backZ + 0.08, { cast: false, rough: 0.5, metal: 0.25 });
    }
    // Character plaque on the right of the slots.
    addBox(g, 1.34, 1.64, 0.16, "#5b371f", 2.28, 5.15, -1.66, { rough: 0.7 });
    addBox(g, 1.44, 0.09, 0.24, "#d0a05c", 2.28, 6.0, -1.64, { cast: false, rough: 0.5, metal: 0.25 });
    addBox(g, 1.44, 0.09, 0.24, "#d0a05c", 2.28, 4.3, -1.64, { cast: false, rough: 0.5, metal: 0.25 });
    this.plaqueSprite = makeLabel("?", {
      bg: "#fff3cf",
      bgAlpha: 0.98,
      color: "#9a6a2e",
      borderColor: "#c58f3a",
      borderWidth: 5,
      fontPx: 96,
      fontWeight: 900,
      paddingX: 28,
      paddingY: 18,
      height: 1.15,
      radius: 20,
    });
    this.plaqueSprite.position.set(2.28, 5.15, -1.55);
    g.add(this.plaqueSprite);
    // Two-step rack holding the movable blocks.
    addBox(g, 4.35, 2.66, 0.95, "#96613c", 0, 1.33, 0.55);
    addBox(g, 4.52, 0.1, 1.04, "#d0a05c", 0, 2.62, 0.53, { cast: false, rough: 0.55, metal: 0.2 });
    addBox(g, 3.5, 0.46, 0.05, "#a86f45", 0, 2.15, 1.03, { cast: false });
    addBox(g, 2.6, 0.07, 0.03, "#e0b36c", 0, 2.15, 1.06, { cast: false });
    addBox(g, 4.5, 1.48, 0.85, "#7f5032", 0, 0.74, 1.3);
    addBox(g, 4.64, 0.1, 0.95, "#c99754", 0, 1.44, 1.28, { cast: false, rough: 0.55, metal: 0.2 });
    addBox(g, 3.6, 0.42, 0.05, "#93603c", 0, 1.12, 1.74, { cast: false });
    addBox(g, 2.4, 0.06, 0.03, "#e0b36c", 0, 1.12, 1.77, { cast: false });
    // Hanging sentence sign.
    addBox(g, 6.9, 2.0, 0.16, "#6b3f24", 0, 7.0, -2.72, { rough: 0.7 });
    addBox(g, 6.7, 1.8, 0.06, "#3f2414", 0, 7.0, -2.62, { cast: false });
    addBox(g, 7.02, 0.12, 0.24, "#d0a05c", 0, 8.02, -2.7, { cast: false, rough: 0.5, metal: 0.25 });
    addBox(g, 7.02, 0.12, 0.24, "#d0a05c", 0, 5.98, -2.7, { cast: false, rough: 0.5, metal: 0.25 });
    addCyl(g, 0.035, 0.035, 2.2, "#c9a15a", -3.0, 9.0, -2.72, { cast: false });
    addCyl(g, 0.035, 0.035, 2.2, "#c9a15a", 3.0, 9.0, -2.72, { cast: false });
    addCyl(g, 0.028, 0.028, 1.1, "#c9a15a", -3.05, 7.55, -2.72, { cast: false, rotZ: 0.62 });
    addCyl(g, 0.028, 0.028, 1.1, "#c9a15a", 3.05, 7.55, -2.72, { cast: false, rotZ: -0.62 });
    const signGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.roundGlowTex ?? undefined, color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    signGlow.position.set(0, 7.0, -2.56);
    signGlow.scale.set(10.5, 3.9, 1);
    g.add(signGlow);
    this.signGlow = signGlow;
    const light = new THREE.PointLight(0xffd28a, 0, 14, 2);
    light.position.set(0, 6.4, -0.7);
    g.add(light);
    this.signLight = light;
    this.signGlowTarget = 0;
    this.signLightTarget = 0;
    this.updateSign("sentence");
    // Movable component blocks.
    const n = r.blocks.length;
    const upperIdx = n >= 5 ? [0, 1, 2] : [0, 1];
    const lowerIdx = n >= 5 ? [3, 4] : [2, 3];
    const rows: { idx: number; x: number; y: number; z: number }[] = [];
    upperIdx.forEach((bi, k) => rows.push({ idx: bi, x: (k - (upperIdx.length - 1) / 2) * 1.3, y: 3.24, z: 0.55 }));
    lowerIdx.forEach((bi, k) => rows.push({ idx: bi, x: (k - (lowerIdx.length - 1) / 2) * 1.3, y: 2.06, z: 1.3 }));
    for (const row of rows) {
      const glyph = r.blocks[row.idx];
      const role: BlockRole = glyph === r.semantic ? "semantic" : glyph === r.phonetic ? "phonetic" : "distractor";
      const view = this.createBlock(glyph, role, row.idx);
      view.group.position.set(row.x, row.y, row.z);
      view.home.set(row.x, row.y, row.z);
      view.phase = row.idx * 1.7 + 0.4;
      // Upright, front-facing, never rotated or mirrored: the correct writing direction is locked.
      view.group.rotation.set(0, 0, 0);
      setPickable(view.group, () => this.handleBlockPick(row.idx));
      g.add(view.group);
      this.blocks[row.idx] = view;
      this.interactives.push(view.group);
    }
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.75, 44),
        new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      g.add(ring);
      this.hintRings.push(ring);
    }
  }

  private createBlock(glyph: string, role: BlockRole, idx: number): C01BlockView {
    const group = new THREE.Group();
    const color = role === "phonetic" ? PHONETICS[glyph]?.color ?? "#c98a3a" : RADICALS[glyph]?.color ?? "#c98a3a";
    const label = role === "phonetic" ? `${glyph} · ${PHONETICS[glyph]?.pinyin ?? ""}` : RADICALS[glyph]?.name ?? "";
    const boxMat = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.04, 1.16, 0.26), boxMat);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    addBox(group, 1.1, 0.08, 0.31, "#f5dfb4", 0, 0.57, 0, { cast: false, rough: 0.5 });
    addBox(group, 1.1, 0.08, 0.31, "#f5dfb4", 0, -0.57, 0, { cast: false, rough: 0.5 });
    const tex = makeGlyphFaceTexture(glyph, label, color);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.03), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
    face.position.z = 0.135;
    group.add(face);
    return { glyph, role, group, boxMat, home: new THREE.Vector3(), placed: false, phase: idx * 1.4, shakeT: 0 };
  }

  private updateSign(stage: "sentence" | "assembled" | "solved"): void {
    const g = this.roundGroup;
    if (!g) return;
    const r = this.round;
    const filled = stage === "sentence" ? r.sentence : r.sentence.replace("___", r.target);
    const lines = wrapSign(signText(filled));
    if (stage !== "sentence") lines.push(`${r.target} ${r.pinyin} · ${r.word}`);
    const heights = [1.2, 1.26, 1.42, 1.58, 1.66];
    const height = heights[Math.min(lines.length - 1, heights.length - 1)];
    const label = makeLabel(lines.join("\n"), {
      bg: stage === "sentence" ? "#fff8ea" : stage === "assembled" ? "#fff3d2" : "#ffe9a8",
      bgAlpha: 0.99,
      color: "#2a2119",
      borderColor: stage === "sentence" ? "#b9864a" : "#e0a23a",
      borderWidth: 7,
      fontPx: 50,
      fontWeight: 800,
      paddingX: 28,
      paddingY: 18,
      height,
      radius: 22,
      maxWidth: 6.4,
      depthTest: false,
    });
    label.position.set(0, 7.0, -2.44);
    label.renderOrder = 3;
    g.add(label);
    disposeSprite(this.signSprite);
    this.signSprite = label;
    this.signGlowTarget = stage === "sentence" ? 0 : stage === "assembled" ? 0.4 : 0.9;
    this.signLightTarget = stage === "sentence" ? 0 : stage === "assembled" ? 9 : 26;
  }

  private revealPlaque(): void {
    const g = this.roundGroup;
    if (!g) return;
    const r = this.round;
    const sp = makeLabel(`${r.target}\n${r.pinyin}`, {
      bg: "#fff0bf",
      bgAlpha: 0.99,
      color: "#2a2119",
      borderColor: "#e0a23a",
      borderWidth: 6,
      fontPx: 76,
      fontWeight: 800,
      paddingX: 24,
      paddingY: 16,
      height: 1.28,
      radius: 20,
      maxWidth: 1.22,
      depthTest: false,
    });
    sp.position.set(2.28, 5.15, -1.53);
    sp.renderOrder = 3;
    g.add(sp);
    disposeSprite(this.plaqueSprite);
    this.plaqueSprite = sp;
  }

  // ---- interaction -----------------------------------------------------------

  private handleBlockPick(idx: number): void {
    if (this.locked || this.roundRecorded || this.phase === "complete") return;
    const b = this.blocks[idx];
    if (!b) return;
    if (this.phase === "identify") {
      if (!b.placed) {
        this.setInline("这个字块还没有装进字槽。看看已经拼好的两个字块，点出表意部件。", "info");
        this.renderPanel();
        return;
      }
      this.handlePartPick(b.glyph);
      return;
    }
    if (this.phase !== "assemble" || b.placed) return;
    if (b.role === "distractor") {
      const info = RADICALS[b.glyph];
      const msg = `「${b.glyph}」是${info?.name ?? "偏旁"}，常和「${info?.meaning ?? ""}」有关。再读读句子，这里说的是什么？`;
      this.registerError("形旁混淆", msg);
      b.shakeT = 0.38;
      this.ctx.sfx("retry");
      return;
    }
    this.placeBlock(b);
  }

  private placeBlock(b: C01BlockView): void {
    if (b.placed) return;
    const slot = b.role === "semantic" ? 0 : 1;
    const target = this.slotTargets[slot];
    if (!target) return;
    b.placed = true;
    this.placedGlyphs[slot] = b.glyph;
    b.home.copy(target);
    this.clearHintRings();
    this.hintChoice = null;
    const from = b.group.position.clone();
    this.tweens.push({
      obj: b.group,
      from,
      to: target.clone(),
      t: 0,
      dur: 0.36,
      arc: 0.35,
      done: () => {
        b.group.position.copy(target);
        b.group.rotation.set(0, 0, 0);
      },
    });
    this.ctx.sfx("pop");
    if (this.placedGlyphs[0] && this.placedGlyphs[1]) {
      this.locked = true;
      this.inlineText = "两个字块都装进字槽了，拼一拼是什么字？";
      this.inlineTone = "good";
      this.ctx.sfx("success");
      this.updateSign("assembled");
      this.revealPlaque();
      this.sparks?.burst(new THREE.Vector3(0, 4.5, -1.2), 8, 1.8, 1.2);
      this.schedule(() => {
        if (this.disposed || this.roundRecorded) return;
        this.enterPhase("identify");
      }, 720);
    } else {
      const remaining = this.blocks.find((x) => x && !x.placed && x.role !== "distractor");
      this.inlineText = remaining ? `放好了「${b.glyph}」。再找到提示读音的「${remaining.glyph}」，放进另一个字槽。` : "继续找另一个部件。";
      this.inlineTone = "info";
    }
    this.renderPanel();
  }

  private handlePartPick(glyph: string): void {
    if (this.locked || this.phase !== "identify") return;
    const b = this.blocks.find((bb) => bb && bb.placed && bb.glyph === glyph);
    if (!b) return;
    if (b.role === "semantic") {
      this.ctx.sfx("success");
      this.enterPhase("meaning");
      return;
    }
    const r = this.round;
    this.registerError("形旁混淆", `「${r.phonetic}」提示的是读音（声旁），不是意思。再找找哪个部件提示“${r.clue}”相关的意思。`);
    b.shakeT = 0.38;
    this.ctx.sfx("retry");
  }

  private handleMeaningPick(idx: number): void {
    if (this.locked || this.roundRecorded || this.phase !== "meaning") return;
    this.hintChoice = null;
    const r = this.round;
    if (idx === r.meaningAnswer) {
      this.ctx.sfx("success");
      this.completeRound();
      return;
    }
    this.registerError("字义未对应", `「${r.semantic}」是${RADICALS[r.semantic].name}，它提示的意思和这句话对不上。再想想：${r.clue}。`);
    this.ctx.sfx("retry");
  }

  private enterPhase(phase: "identify" | "meaning"): void {
    if (this.roundRecorded) return;
    this.phase = phase;
    this.locked = false;
    this.hintChoice = null;
    this.clearHintRings();
    if (phase === "identify") {
      this.inlineText = "拼好了！接下来，点出提示字义的部件（形旁）。";
      this.inlineTone = "info";
    } else {
      this.inlineText = "找对了表意部件！再选出它提示的意思。";
      this.inlineTone = "good";
    }
    this.renderPanel();
  }

  private completeRound(): void {
    if (this.roundRecorded) return;
    this.roundRecorded = true;
    this.locked = true;
    this.phase = "complete";
    this.clearHintRings();
    this.hintChoice = null;
    const r = this.round;
    const info = RADICALS[r.semantic];
    this.inlineText = `你发现了：「${r.target}」的形旁「${r.semantic}」提示「${info.meaning}」；「${r.phonetic}」提示读音。形旁表意，声旁表音！`;
    this.inlineTone = "good";
    this.ctx.feedback(`「${r.target}」的招牌亮起来了！`, "good");
    this.ctx.sfx("win");
    this.updateSign("solved");
    this.sparks?.burst(new THREE.Vector3(2.28, 5.15, -1.3), 12, 1.9, 1.5);
    this.sparks?.burst(new THREE.Vector3(0, 7.0, -2.0), 10, 4.2, 1.0);
    const tags = [...r.tags, ...this.errorTags];
    const kind: EvidenceKind = this.errors === 0 ? "independent" : "corrected";
    this.ctx.recordEvidence(kind, { errors: this.errors, tags });
    this.renderPanel();
    const isLast = this.roundIdx >= this.rounds.length - 1;
    this.schedule(() => {
      if (this.disposed) return;
      if (isLast) {
        this.ctx.finish();
        return;
      }
      this.roundIdx += 1;
      this.setupRound();
    }, 1150);
  }

  private registerError(tag: string, msg: string): void {
    if (this.roundRecorded) return;
    this.errors += 1;
    this.errorTags.add(tag);
    this.hintChoice = null;
    this.setInline(msg, "bad");
    this.ctx.feedback(msg, "bad");
    this.renderPanel();
  }

  private setInline(text: string, tone: "good" | "bad" | "info"): void {
    this.inlineText = text;
    this.inlineTone = tone;
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.push(id);
  }

  private clearHintRings(): void {
    for (const ring of this.hintRings) ring.visible = false;
  }

  private showHintRingAt(x: number, y: number, z: number): void {
    const ring = this.hintRings.find((r) => !r.visible) ?? this.hintRings[0];
    if (!ring) return;
    ring.visible = true;
    ring.position.set(x, y, z);
  }

  private showHintRingOnBlock(b: C01BlockView): void {
    this.showHintRingAt(b.home.x, b.home.y - 0.58 + 0.04, b.home.z);
  }

  // ---- DOM -------------------------------------------------------------------

  private renderPanel(): void {
    const r = this.round;
    if (!r) return;
    const n = this.rounds.length;
    const stepNames = ["拼字", "找形旁", "选字义"];
    const stepIdx = this.phase === "assemble" ? 0 : this.phase === "identify" ? 1 : this.phase === "meaning" ? 2 : 3;
    const chips = stepNames
      .map((s, i) => `<span class="game-chip"${i === stepIdx ? ' style="font-weight:800"' : ""}>${i === stepIdx ? "▸ " : ""}${i + 1}. ${s}</span>`)
      .join("");
    const sideName = (slot: number): string => {
      if (r.structure === "tb") return slot === 0 ? "上面的" : "下面的";
      return slot === 0 ? "左边的" : "右边的";
    };
    let prompt = "";
    let sub = "";
    let options = "";
    if (this.phase === "assemble") {
      prompt = `<div class="game-prompt">${sentenceHtml(r.sentence)}</div>`;
      sub = `读句子，想想“${esc(r.clue)}”。点 3D 积木或下面的按钮，把两个部件装进字槽。`;
      options = this.blocks
        .map((b, i) => {
          if (!b) return "";
          const label = b.role === "phonetic" ? `${b.glyph} · ${PHONETICS[b.glyph]?.pinyin ?? ""}` : RADICALS[b.glyph]?.name ?? "";
          const disabled = b.placed || this.locked;
          return `<button type="button" class="game-choice" data-block="${i}"${disabled ? " disabled" : ""} aria-label="${esc(b.glyph)}，${esc(label)}${b.placed ? "，已放入" : ""}"><b style="font-size:1.35em">${esc(b.glyph)}</b> <span>${esc(label)}</span>${b.placed ? " ✓" : ""}</button>`;
        })
        .join("");
    } else if (this.phase === "identify") {
      prompt = `<div class="game-prompt">「${esc(r.target)}」拼好了！</div>`;
      sub = "点出表意部件（提示字义的那个部件）：点 3D 字块，或点下面的按钮。";
      options = this.slotTargets
        .map((_, slot) => {
          const glyph = this.placedGlyphs[slot];
          if (!glyph) return "";
          const role: BlockRole = glyph === r.semantic ? "semantic" : "phonetic";
          const name = role === "phonetic" ? `${glyph}（声旁）` : `${glyph}（${RADICALS[glyph]?.name ?? "偏旁"}）`;
          const showHint = this.hintChoice === slot;
          return `<button type="button" class="game-choice" data-part="${esc(glyph)}"${this.locked ? " disabled" : ""}${showHint ? ' style="outline:3px solid #f0b429;outline-offset:2px"' : ""}>${sideName(slot)}「${esc(name)}」</button>`;
        })
        .join("");
    } else if (this.phase === "meaning") {
      prompt = `<div class="game-prompt">「${esc(r.semantic)}」提示了什么？</div>`;
      sub = `选出「${esc(RADICALS[r.semantic]?.name ?? "形旁")}」提示的意思。`;
      options = r.meaningOptions
        .map((opt, i) => {
          const showHint = this.hintChoice === i;
          return `<button type="button" class="game-choice" data-meaning="${i}"${this.locked ? " disabled" : ""}${showHint ? ' style="outline:3px solid #f0b429;outline-offset:2px"' : ""}>${esc(opt)}</button>`;
        })
        .join("");
    } else {
      prompt = `<div class="game-prompt">「${esc(r.target)}」的招牌亮了！</div>`;
      sub = `${esc(r.semantic)}（${esc(RADICALS[r.semantic]?.name ?? "")}）提示“${esc(RADICALS[r.semantic]?.meaning ?? "")}”；${esc(r.phonetic)}提示读音。`;
      options = "";
    }
    const toneStyle = this.inlineTone === "good" ? ' style="color:#17694c"' : this.inlineTone === "bad" ? ' style="color:#9c3f1f"' : "";
    this.root.innerHTML = `<div class="game-panel">
      <div class="game-row" style="align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <span class="game-chip">第 ${this.roundIdx + 1} / ${n} 轮</span>
        <div class="game-row" style="gap:5px;flex-wrap:wrap">${chips}</div>
      </div>
      ${prompt}
      <div class="game-sub">${sub}</div>
      ${options ? `<div class="game-options" role="group" aria-label="操作选项">${options}</div>` : ""}
      <div class="game-feedback-line" role="status" aria-live="polite"${toneStyle}>${esc(this.inlineText) || "&nbsp;"}</div>
    </div>`;
    this.root.querySelectorAll<HTMLButtonElement>("[data-block]").forEach((btn) => {
      btn.addEventListener("click", () => this.handleBlockPick(Number(btn.dataset.block)));
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-part]").forEach((btn) => {
      btn.addEventListener("click", () => this.handlePartPick(btn.dataset.part ?? ""));
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-meaning]").forEach((btn) => {
      btn.addEventListener("click", () => this.handleMeaningPick(Number(btn.dataset.meaning)));
    });
  }
}

// ============================================================================
// C-02 诗词灯阵 — 按诗句顺序点亮灯笼
// ============================================================================

interface C02Round {
  title: string;
  author: string;
  lines: [string, string, string, string];
  /** layout[slot] = which line index hangs on that lantern. Slot order: 左上、右上、左下、右下. */
  layout: [number, number, number, number];
  /** [L1 意象线索, L2 顺序规则]；L3 由本关下一句动态给出。 */
  hints: [string, string];
  tags: string[];
}

interface C02RoundInput {
  title: string;
  author: string;
  lines: [string, string, string, string];
  layout: [number, number, number, number];
  hints: [string, string];
  tags?: string[];
}

function mkC02Round(input: C02RoundInput): C02Round {
  const sorted = [...input.layout].sort((a, b) => a - b);
  if (sorted.join(",") !== "0,1,2,3") throw new Error(`C-02 灯位顺序不是排列：${input.title}`);
  if (input.layout.every((v, i) => v === i)) throw new Error(`C-02 灯位顺序没有打乱：${input.title}`);
  return {
    title: input.title,
    author: input.author,
    lines: input.lines,
    layout: input.layout,
    hints: input.hints,
    tags: input.tags ?? ["诗句排序", "意象理解", input.title],
  };
}

const C02_M1: C02Round[] = [
  mkC02Round({
    title: "春晓",
    author: "孟浩然",
    lines: ["春眠不觉晓，", "处处闻啼鸟。", "夜来风雨声，", "花落知多少。"],
    layout: [2, 0, 3, 1],
    hints: [
      "第一句从“春眠”写起：春天睡觉，不知不觉天就亮了。哪盏灯上写着“不觉晓”？",
      "诗人先写早晨醒来，再写听见鸟叫；然后想起昨夜的风雨，最后才想到落花。按“醒来—听鸟—风雨—落花”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "静夜思",
    author: "李白",
    lines: ["床前明月光，", "疑是地上霜。", "举头望明月，", "低头思故乡。"],
    layout: [1, 3, 0, 2],
    hints: [
      "第一句写诗人看见床前的月光，找一找写着“明月光”的灯。",
      "诗人先看见月光，把它错当成霜；再抬头看月，最后低头想家。按“看见—错认—抬头—低头”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "登鹳雀楼",
    author: "王之涣",
    lines: ["白日依山尽，", "黄河入海流。", "欲穷千里目，", "更上一层楼。"],
    layout: [3, 1, 2, 0],
    hints: [
      "第一句写太阳靠着山慢慢落下，找“白日依山尽”这盏灯。",
      "诗人先写看到的落日和黄河，再写想看得更远，就要再登高一层。按“落日—黄河—想看远—再登楼”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "池上",
    author: "白居易",
    lines: ["小娃撑小艇，", "偷采白莲回。", "不解藏踪迹，", "浮萍一道开。"],
    layout: [2, 0, 1, 3],
    hints: [
      "第一句写一个小孩撑着小船，找一找“小娃撑小艇”。",
      "先写小娃撑船去采白莲，再写他不会藏踪迹，水面浮萍被划开一道。按“撑船—采莲—露踪迹—浮萍开”的顺序点灯。",
    ],
  }),
];

const C02_M2: C02Round[] = [
  mkC02Round({
    title: "望庐山瀑布",
    author: "李白",
    lines: ["日照香炉生紫烟，", "遥看瀑布挂前川。", "飞流直下三千尺，", "疑是银河落九天。"],
    layout: [1, 3, 0, 2],
    hints: [
      "第一句写阳光照在香炉峰上，升起紫色的云烟。找“生紫烟”这盏灯。",
      "诗人先写香炉峰的紫烟，再远远看见瀑布像挂在山前；接着写水流飞泻，最后怀疑是银河从天上落下。按“看山—远看瀑布—写水流—想象银河”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "望天门山",
    author: "李白",
    lines: ["天门中断楚江开，", "碧水东流至此回。", "两岸青山相对出，", "孤帆一片日边来。"],
    layout: [3, 1, 0, 2],
    hints: [
      "第一句写天门山被江水从中间劈开，找“天门中断楚江开”。",
      "诗人先写天门山和楚江，再写碧水到这里回旋；然后写两岸青山相对而出，最后才看见一只孤帆从日边驶来。按“山开—水回—青山出—孤帆来”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "早发白帝城",
    author: "李白",
    lines: ["朝辞白帝彩云间，", "千里江陵一日还。", "两岸猿声啼不住，", "轻舟已过万重山。"],
    layout: [0, 3, 1, 2],
    hints: [
      "第一句写早晨告别彩云间的白帝城，找“朝辞白帝彩云间”。",
      "诗人清晨出发，写江陵千里一日就能到；接着听见两岸猿声不停，最后轻快的小船已越过万重山。按“出发—一日还—猿声—过万重山”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "山行",
    author: "杜牧",
    lines: ["远上寒山石径斜，", "白云生处有人家。", "停车坐爱枫林晚，", "霜叶红于二月花。"],
    layout: [2, 0, 3, 1],
    hints: [
      "第一句写一条石头小路弯弯曲曲伸向深秋的寒山，找“石径斜”这盏灯。",
      "诗人先写远上寒山的小路，再写白云升起的地方有人家；然后停下车来欣赏傍晚的枫林，最后赞叹经霜的枫叶比二月春花还红。按“上山—人家—停车赏枫—赞枫叶”的顺序点灯。",
    ],
  }),
];

const C02_M3: C02Round[] = [
  mkC02Round({
    title: "咏柳",
    author: "贺知章",
    lines: ["碧玉妆成一树高，", "万条垂下绿丝绦。", "不知细叶谁裁出，", "二月春风似剪刀。"],
    layout: [1, 2, 0, 3],
    hints: [
      "第一句把柳树比作用碧玉打扮过的高高少女，找“碧玉妆成”这盏灯。",
      "诗人先写柳树像碧玉打扮过，再写千万条柳枝像绿色丝带；然后问细叶是谁裁出，最后回答是二月春风这把剪刀。按“写柳树—写柳枝—问细叶—答春风”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "晓出净慈寺送林子方",
    author: "杨万里",
    lines: ["毕竟西湖六月中，", "风光不与四时同。", "接天莲叶无穷碧，", "映日荷花别样红。"],
    layout: [3, 0, 2, 1],
    hints: [
      "第一句点明时间是西湖的六月，找“毕竟西湖六月中”。",
      "诗人先说六月西湖的风光和别的季节不同；再写荷叶一直连到天边，最后写荷花在阳光下格外红。按“点时间—说不同—写莲叶—写荷花”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "饮湖上初晴后雨",
    author: "苏轼",
    lines: ["水光潋滟晴方好，", "山色空蒙雨亦奇。", "欲把西湖比西子，", "淡妆浓抹总相宜。"],
    layout: [2, 1, 3, 0],
    hints: [
      "第一句写晴天里西湖的水波一闪一闪，找“水光潋滟晴方好”。",
      "诗人先写晴天水光好看，再写雨天山色也奇妙；然后把西湖比作美女西施，最后说淡妆浓妆都合适。按“晴—雨—比西施—都相宜”的顺序点灯。",
    ],
  }),
  mkC02Round({
    title: "村居",
    author: "高鼎",
    lines: ["草长莺飞二月天，", "拂堤杨柳醉春烟。", "儿童散学归来早，", "忙趁东风放纸鸢。"],
    layout: [1, 3, 2, 0],
    hints: [
      "第一句写二月里青草生长、黄莺飞舞，找“草长莺飞”这盏灯。",
      "诗人先写二月的草和莺，再写杨柳轻拂堤岸像陶醉在春烟里；然后写孩子们放学早早回家，最后写他们趁着东风放风筝。按“写春景—写杨柳—写儿童—放纸鸢”的顺序点灯。",
    ],
  }),
];

const C02_ROUND_SETS: C02Round[][] = [C02_M1, C02_M2, C02_M3];
const C02_OBJECTIVE = TEMPLATES_BY_ID["c02"].objectiveId;

const C02_MISSION_DEFS: MissionDef[] = [
  {
    id: "c02-m1",
    templateId: "c02",
    title: "五言绝句·声声春意",
    difficulty: 1,
    summary: "《春晓》《静夜思》《登鹳雀楼》《池上》：读灯上的诗句，按顺序点亮四盏灯。",
    estimatedMinutes: 2,
    objectiveId: C02_OBJECTIVE,
    rounds: C02_M1.length,
  },
  {
    id: "c02-m2",
    templateId: "c02",
    title: "七言绝句·山河入画",
    difficulty: 2,
    summary: "《望庐山瀑布》《望天门山》《早发白帝城》《山行》：跟着诗人的脚步和目光，把诗句排好。",
    estimatedMinutes: 3,
    objectiveId: C02_OBJECTIVE,
    rounds: C02_M2.length,
  },
  {
    id: "c02-m3",
    templateId: "c02",
    title: "七言绝句·四时风物",
    difficulty: 3,
    summary: "《咏柳》《晓出净慈寺送林子方》《饮湖上初晴后雨》《村居》：在灯阵里理清诗句顺序，体会诗中画面。",
    estimatedMinutes: 3,
    objectiveId: C02_OBJECTIVE,
    rounds: C02_M3.length,
  },
];

interface C02Lantern {
  slot: number;
  lineIdx: number;
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  halo: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  haloBase: number;
  ring: THREE.Sprite;
  ringMat: THREE.SpriteMaterial;
  ringBase: number;
  light: THREE.PointLight;
  bodyLocalY: number;
  phase: number;
  shakeT: number;
  lit: boolean;
  litT: number;
}

interface C02Firefly {
  sp: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  base: THREE.Vector3;
  phase: number;
}

/** Break a single poem line onto two rows of a hanging paper slip without changing its characters. */
function slipRows(line: string): [string, string] {
  const len = line.length;
  if (len >= 7) return [line.slice(0, 4), line.slice(4)];
  if (len >= 5) return [line.slice(0, 2), line.slice(2)];
  return [line, ""];
}

class C02Game extends BaseGame {
  private root: HTMLElement;
  private rounds: C02Round[];
  private roundIdx = 0;
  private round!: C02Round;
  private phase: "pick" | "done" = "pick";
  private locked = false;
  private errors = 0;
  private errorTags = new Set<string>();
  private roundRecorded = false;
  private entered: number[] = [];
  private hintSlot = -1;
  private inlineText = "";
  private inlineTone: "good" | "bad" | "info" | "" = "";
  private lanterns: C02Lantern[] = [];
  private interactives: THREE.Object3D[] = [];
  private roundGroup: THREE.Group | null = null;
  private roundGlowTex: THREE.Texture | null = null;
  private ringTex: THREE.Texture | null = null;
  private staticGlowTex: THREE.Texture | null = null;
  private sparks: SparkSystem | null = null;
  private fireflies: C02Firefly[] = [];
  private ripples: { ring: THREE.Mesh; phase: number }[] = [];
  private timers: number[] = [];
  private portrait = false;
  private camPos = new THREE.Vector3(0, 7.2, 15.0);
  private camLook = new THREE.Vector3(0, 2.6, 0);
  private time = 0;

  constructor(ctx: GameContext) {
    super(ctx);
    this.root = ctx.root;
    this.rounds = C02_ROUND_SETS[ctx.mission.difficulty - 1] ?? C02_ROUND_SETS[0];
    const { scene, camera } = createGameScene(ctx.stage, {
      cameraPos: [0, 7.2, 15.0],
      lookAt: [0, 2.6, 0],
      fov: 44,
      skyTop: "#1d2b4f",
      skyBottom: "#ef9a62",
    });
    this.scene = scene;
    this.camera = camera;
  }

  start(): void {
    this.applyCamera();
    this.staticGlowTex = makeGlowTexture("#fff3c2", "#ff9c44");
    this.buildStatic();
    this.cleanups.push(
      installTapPicker(this.ctx.stage.canvas, () => this.camera, () => this.interactives, () => {}, {
        enabled: () => !this.locked && !this.disposed,
        hoverCursor: true,
      }),
    );
    this.setupRound();
  }

  onResize(): void {
    this.applyCamera();
  }

  requestHint(level: HintLevel): string {
    const r = this.round;
    if (!r) return "先读一读诗句，再点亮灯笼。";
    if (this.roundRecorded || this.phase === "done") return "这一首诗已经全部点亮啦，四盏灯都亮着。";
    const n = this.entered.length;
    if (level === 3) {
      const slot = this.expectedSlot();
      if (slot >= 0) this.showHintOn(slot);
      return `第 ${n + 1} 句是“${r.lines[n]}”，点亮发光的这盏灯。`;
    }
    this.clearHint();
    if (level === 2) return r.hints[1];
    if (n === 0) return r.hints[0];
    return `上一句是“${r.lines[n - 1]}”。在还没点亮的灯里找一找，哪一句接得上？`;
  }

  update(dt: number, elapsed: number): void {
    this.time = elapsed;
    if (!this.ctx.profile.settings.reduceMotion) {
      this.camera.position.x = this.camPos.x + Math.sin(elapsed * 0.2) * 0.16;
      this.camera.position.y = this.camPos.y + Math.sin(elapsed * 0.27) * 0.04;
      this.camera.lookAt(this.camLook);
    }
    for (const l of this.lanterns) {
      let sway = Math.sin(elapsed * 0.72 + l.phase) * 0.026;
      let swayX = Math.sin(elapsed * 0.5 + l.phase * 1.3) * 0.016;
      let y = 8.7;
      if (l.lit) {
        l.litT = Math.min(1, l.litT + dt * 1.8);
        const e = easeOutCubic(l.litT);
        l.bodyMat.emissiveIntensity = 0.22 + 2.05 * e;
        l.haloMat.opacity = (0.68 + 0.12 * Math.sin(elapsed * 2.6 + l.phase)) * e;
        l.halo.scale.setScalar(l.haloBase * (1 + 0.05 * Math.sin(elapsed * 2.2 + l.phase)));
        l.light.intensity = 16 * e;
        y += Math.sin(Math.min(1, l.litT) * Math.PI) * 0.2 + Math.sin(elapsed * 1.5 + l.phase) * 0.025;
      } else {
        l.bodyMat.emissiveIntensity = 0.22 + 0.06 * Math.sin(elapsed * 1.6 + l.phase);
        l.haloMat.opacity = 0;
        l.light.intensity = 0;
      }
      if (l.shakeT > 0) {
        l.shakeT = Math.max(0, l.shakeT - dt);
        const k = l.shakeT / 0.5;
        sway += Math.sin(l.shakeT * 42) * 0.12 * k;
        swayX += Math.sin(l.shakeT * 36 + 1) * 0.05 * k;
        y += Math.abs(Math.sin(l.shakeT * 20)) * 0.06 * k;
      }
      l.group.position.y = y;
      l.group.rotation.z = sway;
      l.group.rotation.x = swayX;
      if (l.ring.visible) {
        l.ringMat.opacity = 0.7 + 0.28 * Math.sin(elapsed * 5.2);
        const s = l.ringBase * (1 + 0.09 * Math.sin(elapsed * 5.2));
        l.ring.scale.set(s, s, 1);
        l.haloMat.opacity = 0.4 + 0.3 * Math.sin(elapsed * 5.2);
      }
    }
    for (const f of this.fireflies) {
      f.sp.position.set(
        f.base.x + Math.sin(elapsed * 0.42 + f.phase) * 0.9,
        f.base.y + Math.sin(elapsed * 0.75 + f.phase * 1.4) * 0.36,
        f.base.z + Math.cos(elapsed * 0.34 + f.phase) * 0.7,
      );
      f.mat.opacity = 0.34 + 0.34 * (0.5 + 0.5 * Math.sin(elapsed * 1.8 + f.phase));
    }
    for (const rp of this.ripples) {
      const k = (elapsed * 0.22 + rp.phase) % 1;
      rp.ring.scale.setScalar(0.7 + k * 1.5);
      (rp.ring.material as THREE.MeshBasicMaterial).opacity = 0.26 * (1 - k);
    }
    this.sparks?.update(dt);
  }

  protected onDispose(): void {
    for (const id of this.timers.splice(0)) window.clearTimeout(id);
    this.sparks?.clear();
    disposeThree(this.scene);
    this.staticGlowTex = null;
    this.roundGlowTex = null;
    this.ringTex = null;
    this.fireflies = [];
    this.ripples = [];
    this.lanterns = [];
    this.interactives = [];
    this.roundGroup = null;
  }

  // ---- scene -----------------------------------------------------------------

  private applyCamera(): void {
    const w = Math.max(1, this.ctx.stage.width);
    const h = Math.max(1, this.ctx.stage.height);
    this.portrait = w / h < 0.95;
    this.camera.fov = 44;
    this.camera.aspect = w / h;
    if (this.portrait) {
      this.camPos.set(0, 7.6, 18.0);
      this.camLook.set(0, 3.6, 0);
    } else {
      this.camPos.set(0, 7.2, 15.0);
      this.camLook.set(0, 2.6, 0);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.setViewOffset(w, h, 0, Math.round(h * 0.09), w, h);
    this.camera.updateProjectionMatrix();
  }

  private buildStatic(): void {
    const s = this.scene;
    // Raised lotus pond (keeps the water inside the visible upper part of the screen).
    addPrim(s, new THREE.PlaneGeometry(80, 54), "#153d50", 0, 1.15, 2, { rotX: -Math.PI / 2, rough: 0.24, metal: 0.55, cast: false, receive: false });
    const waterShine = addPrim(s, new THREE.PlaneGeometry(10, 5), "#2f6f86", 0, 1.16, 0.8, { rotX: -Math.PI / 2, rough: 0.15, metal: 0.7, transparent: true, opacity: 0.22, cast: false, receive: false });
    waterShine.renderOrder = 1;
    // Far hills.
    for (let i = 0; i < 8; i++) {
      const x = -24 + i * 6.8;
      const hh = 5.2 + ((i * 37) % 5);
      addCone(s, 7.4 + (i % 3) * 1.7, hh, i % 2 ? "#22364c" : "#2a4058", x, hh / 2 + 0.6, -25 - (i % 3) * 2, { cast: false, receive: false, rough: 1 }, 5);
    }
    // Moon and stars.
    addSphere(s, 1.5, "#fff3c4", -8.6, 12.2, -24, { emissive: "#fff3c4", emissiveIntensity: 1.25, rough: 1, cast: false, receive: false }, 20, 14);
    const moonGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.staticGlowTex ?? undefined, color: 0xffe2a0, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    moonGlow.position.set(-8.6, 12.2, -23.6);
    moonGlow.scale.set(9.5, 9.5, 1);
    s.add(moonGlow);
    let seed = 11;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const starPos = new Float32Array(120 * 3);
    for (let i = 0; i < 120; i++) {
      starPos[i * 3] = (rnd() - 0.5) * 74;
      starPos[i * 3 + 1] = 9 + rnd() * 32;
      starPos[i * 3 + 2] = -38 + rnd() * 8;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xfff1cf, size: 0.24, transparent: true, opacity: 0.86, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    s.add(new THREE.Points(starGeo, starMat));
    // Distant pagoda silhouette with tiny warm windows.
    const pagoda = new THREE.Group();
    pagoda.position.set(-9.4, 0.8, -15);
    for (let t = 0; t < 5; t++) {
      const w = 3.4 - t * 0.48;
      const y = 2.2 + t * 1.72;
      addBox(pagoda, w * 1.65, 0.32, w * 1.1, "#1f2c3c", 0, y, 0, { cast: false, receive: false });
      addBox(pagoda, w, 1.35, w * 0.8, "#29394c", 0, y + 0.78, 0, { cast: false, receive: false });
      addCone(pagoda, w * 0.98, 0.82, "#1b2838", 0, y + 1.74, 0, { cast: false, receive: false }, 4);
      if (t < 2) {
        addSphere(pagoda, 0.13, "#ffd27a", -w * 0.2, y + 0.62, w * 0.42, { emissive: "#ffc56a", emissiveIntensity: 1.2, cast: false, receive: false }, 8, 6);
        addSphere(pagoda, 0.13, "#ffd27a", w * 0.22, y + 0.62, w * 0.42, { emissive: "#ffc56a", emissiveIntensity: 1.2, cast: false, receive: false }, 8, 6);
      }
    }
    s.add(pagoda);
    // Corridor deck and railing above the pond.
    addBox(s, 30, 0.3, 1.8, "#6a4026", 0, 1.55, -1.75, { rough: 0.85 });
    addBox(s, 30, 0.22, 0.14, "#3d2416", 0, 1.34, -0.86);
    for (let i = -7; i <= 7; i++) addBox(s, 0.08, 0.78, 0.08, "#7d2c22", i * 1.9, 2.08, -1.02, { cast: false });
    addBox(s, 27, 0.09, 0.11, "#9c3a2c", 0, 2.48, -1.02, { cast: false });
    // Red pillars and roof (upper structure; mostly frames the top of the scene).
    for (const px of [-7.0, -3.15, 3.15, 7.0]) {
      addCyl(s, 0.2, 0.25, 6.9, "#8f2b23", px, 1.7 + 3.45, -2.25, { rough: 0.65 }, 10);
      addBox(s, 0.94, 0.2, 0.94, "#5f3a23", px, 1.8, -2.25, { cast: false });
      addBox(s, 0.9, 0.16, 0.9, "#c4924a", px, 8.25, -2.25, { cast: false, rough: 0.55, metal: 0.2 });
    }
    addBox(s, 23, 0.32, 0.34, "#5a2e22", 0, 8.72, 0.15, { rough: 0.8 });
    addBox(s, 23, 0.26, 0.3, "#4d271d", 0, 8.66, -1.9, { rough: 0.8 });
    addBox(s, 24, 0.55, 3.4, "#273841", 0, 9.28, -1.5, { rotX: 0.1, rough: 0.9, cast: false });
    addBox(s, 24, 0.34, 0.34, "#3d5560", 0, 9.64, -0.1, { rough: 0.9, cast: false });
    addBox(s, 2.2, 0.2, 0.5, "#273841", -11.9, 9.72, -1.5, { rotZ: 0.36, cast: false });
    addBox(s, 2.2, 0.2, 0.5, "#273841", 11.9, 9.72, -1.5, { rotZ: -0.36, cast: false });
    // Static warm corridor lanterns at the far ends.
    for (const lx of [-5.7, 5.7]) this.addStaticLantern(s, lx, 6.55, -1.4, 0.34);
    for (const lx of [-9.9, 9.9]) this.addStaticLantern(s, lx, 7.0, -1.4, 0.44);
    // Lotus pads and buds floating on the pond.
    const pads: [number, number, number][] = [
      [-3.5, 2.0, 0.95],
      [-2.2, 3.4, 0.7],
      [2.7, 2.1, 0.98],
      [4.1, 3.7, 0.7],
      [0.9, 2.5, 0.82],
      [-0.9, 4.4, 0.68],
      [3.1, 5.0, 0.62],
      [-4.4, 4.9, 0.6],
      [1.9, 6.2, 0.56],
      [-2.2, 0.4, 0.56],
      [2.0, 0.7, 0.6],
    ];
    for (const [x, z, rr] of pads) {
      addCyl(s, rr, rr, 0.05, rr > 0.75 ? "#2f6a54" : "#3a7a60", x, 1.19, z, { rough: 0.8, cast: false, receive: false }, 14);
      if (rr > 0.7) addCone(s, 0.14, 0.36, "#e88aa8", x + 0.2, 1.34, z + 0.1, { cast: false, receive: false }, 6);
    }
    for (let i = 0; i < 9; i++) addCyl(s, 0.022, 0.036, 1.1 + (i % 3) * 0.4, "#3a6a4a", 5.2 + i * 0.16, 1.7, 3.6 + (i % 2) * 0.3, { cast: false, rotZ: (i % 3 - 1) * 0.08 }, 5);
    // Fireflies over the pond.
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.staticGlowTex ?? undefined, color: 0xffdf8a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const sp = new THREE.Sprite(mat);
      const sBase = 0.2 + Math.random() * 0.12;
      sp.scale.set(sBase, sBase, 1);
      const base = new THREE.Vector3(-4.8 + Math.random() * 9.6, 1.8 + Math.random() * 2.2, 0.2 + Math.random() * 4.2);
      sp.position.copy(base);
      s.add(sp);
      this.fireflies.push({ sp, mat, base, phase: Math.random() * 6.28 });
    }
    // Slow ripple rings on the pond.
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.56, 30),
        new THREE.MeshBasicMaterial({ color: 0xc7e9ef, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(-3.2 + i * 1.7, 1.175, 1.4 + (i % 2) * 1.3);
      s.add(ring);
      this.ripples.push({ ring, phase: i * 0.37 });
    }
  }

  private addStaticLantern(parent: THREE.Object3D, x: number, y: number, z: number, radius: number): void {
    addCyl(parent, 0.018, 0.018, 1.8, "#b98a4c", x, y + radius * 1.1 + 0.9, z, { cast: false });
    addSphere(parent, radius, "#c9432f", x, y, z, { emissive: "#ff7a2e", emissiveIntensity: 0.7, rough: 0.5, scaleY: 1.16 }, 14, 10);
    addCyl(parent, radius * 0.42, radius * 0.42, 0.08, "#e0b05a", x, y + radius * 1.1, z, { cast: false, metal: 0.3, rough: 0.5 }, 10);
    addCyl(parent, radius * 0.42, radius * 0.42, 0.08, "#e0b05a", x, y - radius * 1.1, z, { cast: false, metal: 0.3, rough: 0.5 }, 10);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.staticGlowTex ?? undefined, color: 0xffc27a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    glow.position.set(x, y, z + 0.08);
    glow.scale.setScalar(radius * 5.2);
    parent.add(glow);
  }

  // ---- round lifecycle -------------------------------------------------------

  private setupRound(): void {
    this.clearRound();
    this.round = this.rounds[this.roundIdx];
    this.phase = "pick";
    this.locked = false;
    this.errors = 0;
    this.errorTags.clear();
    this.roundRecorded = false;
    this.entered = [];
    this.hintSlot = -1;
    this.inlineText = "";
    this.inlineTone = "";
    const g = new THREE.Group();
    this.roundGroup = g;
    this.scene.add(g);
    this.roundGlowTex = makeGlowTexture("#fff3c2", "#ff9c44");
    this.ringTex = makeRingTexture("#ffd166");
    this.sparks = new SparkSystem(g, this.roundGlowTex);
    this.buildRound();
    this.renderPanel();
  }

  private clearRound(): void {
    this.sparks?.clear();
    this.sparks = null;
    this.lanterns = [];
    this.interactives = [];
    this.hintSlot = -1;
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
      this.roundGroup = null;
    }
    this.roundGlowTex = null;
    this.ringTex = null;
  }

  private buildRound(): void {
    const g = this.roundGroup;
    if (!g) return;
    const r = this.round;
    const p = this.portrait;
    const X = p ? 1.5 : 2.7;
    const yHigh = p ? 5.9 : 5.2;
    const yLow = p ? 3.3 : 3.2;
    const tagH = p ? 1.18 : 1.25;
    const bodyR = p ? 0.58 : 0.68;
    const hookY = 8.7;
    const hookZ = 0.15;
    const slotPos: [number, number][] = [
      [-X, yHigh],
      [X, yHigh],
      [-X, yLow],
      [X, yLow],
    ];
    // Poem title plaque, centered between the four lanterns.
    const title = makeLabel(`${r.title}\n${r.author}`, {
      bg: "#2c2118",
      bgAlpha: 0.94,
      color: "#ffe6ad",
      borderColor: "#c79a4b",
      borderWidth: 5,
      fontPx: 46,
      fontWeight: 800,
      paddingX: 24,
      paddingY: 18,
      height: p ? 1.02 : 1.0,
      radius: 16,
      maxWidth: 3.1,
    });
    title.position.set(0, p ? 4.6 : 4.2, -1.25);
    g.add(title);
    for (let slot = 0; slot < 4; slot++) {
      const [x, y] = slotPos[slot];
      const lineIdx = r.layout[slot];
      const line = r.lines[lineIdx];
      const phase = slot * 1.37 + 0.5;
      const group = new THREE.Group();
      group.position.set(x, hookY, hookZ);
      const localY = y - hookY;
      // Rope from the overhead beam.
      const ropeLen = -(localY + bodyR * 1.16);
      addCyl(group, 0.02, 0.02, ropeLen, "#b98a4c", 0, (localY + bodyR * 1.16) / 2, 0, { cast: false }, 6);
      // Lantern body with its own emissive material so it can light up.
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xc43a2b, emissive: 0xff7a2e, emissiveIntensity: 0.22, roughness: 0.52, metalness: 0.04 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(bodyR, 16, 12), bodyMat);
      body.scale.set(1, 1.16, 1);
      body.position.set(0, localY, 0);
      body.castShadow = true;
      group.add(body);
      addCyl(group, bodyR * 0.44, bodyR * 0.44, 0.12, "#e0b05a", 0, localY + bodyR * 1.16, 0, { cast: false, metal: 0.3, rough: 0.45 }, 10);
      addCyl(group, bodyR * 0.44, bodyR * 0.44, 0.12, "#e0b05a", 0, localY - bodyR * 1.16, 0, { cast: false, metal: 0.3, rough: 0.45 }, 10);
      addPrim(group, new THREE.TorusGeometry(bodyR * 0.93, 0.026, 6, 24), "#e0b05a", 0, localY + bodyR * 0.48, 0, { rotX: Math.PI / 2, cast: false, metal: 0.3, rough: 0.45 });
      addPrim(group, new THREE.TorusGeometry(bodyR * 0.93, 0.026, 6, 24), "#e0b05a", 0, localY - bodyR * 0.48, 0, { rotX: Math.PI / 2, cast: false, metal: 0.3, rough: 0.45 });
      addCyl(group, bodyR * 0.07, bodyR * 0.17, bodyR * 1.0, "#d24b34", 0, localY - bodyR * 1.16 - bodyR * 0.6, 0, { cast: false }, 8);
      // Halo glow (switched on when the lantern is lit).
      const haloMat = new THREE.SpriteMaterial({ map: this.roundGlowTex ?? undefined, color: 0xffb35c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const halo = new THREE.Sprite(haloMat);
      const haloBase = bodyR * 5.6;
      halo.scale.set(haloBase, haloBase, 1);
      halo.position.set(0, localY, 0.12);
      halo.raycast = () => {};
      group.add(halo);
      // Hint ring around the next expected lantern (L3).
      const ringMat = new THREE.SpriteMaterial({ map: this.ringTex ?? undefined, color: 0xffd166, transparent: true, opacity: 0, visible: false, depthWrite: false, toneMapped: false });
      const ring = new THREE.Sprite(ringMat);
      const ringBase = bodyR * 5.2;
      ring.scale.set(ringBase, ringBase, 1);
      ring.position.set(0, localY, 0.3);
      ring.raycast = () => {};
      group.add(ring);
      // Warm local light.
      const light = new THREE.PointLight(0xffb45e, 0, 7.5, 2);
      light.position.set(0, localY, 0.9);
      group.add(light);
      // Poem slip: two rows, cream paper with ink characters.
      const rows = slipRows(line);
      const tag = makeLabel(rows[1] ? `${rows[0]}\n${rows[1]}` : rows[0], {
        bg: "#fff5df",
        bgAlpha: 0.98,
        color: "#2a2119",
        borderColor: "#a9753a",
        borderWidth: 5,
        fontPx: 50,
        fontWeight: 800,
        paddingX: 18,
        paddingY: 16,
        height: tagH,
        radius: 16,
        depthTest: false,
      });
      tag.position.set(0, localY - 0.02, bodyR + 0.13);
      tag.renderOrder = 4;
      group.add(tag);
      const lantern: C02Lantern = {
        slot,
        lineIdx,
        group,
        bodyMat,
        halo,
        haloMat,
        haloBase,
        ring,
        ringMat,
        ringBase,
        light,
        bodyLocalY: localY,
        phase,
        shakeT: 0,
        lit: false,
        litT: 0,
      };
      setPickable(group, () => this.handleLanternPick(slot));
      g.add(group);
      this.lanterns[slot] = lantern;
      this.interactives.push(group);
    }
  }

  // ---- interaction -----------------------------------------------------------

  private expectedSlot(): number {
    const nextLine = this.entered.length;
    for (const l of this.lanterns) {
      if (l && !l.lit && l.lineIdx === nextLine) return l.slot;
    }
    return -1;
  }

  private handleLanternPick(slot: number): void {
    if (this.locked || this.roundRecorded || this.phase !== "pick") return;
    const l = this.lanterns[slot];
    if (!l) return;
    if (l.lit) {
      this.setInline("这盏灯已经点亮了，找一找还没亮的灯。", "info");
      this.renderPanel();
      return;
    }
    const r = this.round;
    if (l.lineIdx === this.entered.length) {
      this.lightLantern(l);
      return;
    }
    l.shakeT = 0.5;
    const n = this.entered.length;
    const msg = n === 0 ? `还不是第一句。${r.hints[0]}` : `还不是下一句。上一句是“${r.lines[n - 1]}”，接下来诗人写了什么呢？`;
    this.errors += 1;
    this.errorTags.add("顺序混淆");
    this.hintSlot = -1;
    this.setInline(msg, "bad");
    this.ctx.feedback("再读一读，这一句还不是下一句。", "bad");
    this.ctx.sfx("retry");
    this.renderPanel();
  }

  private lightLantern(l: C02Lantern): void {
    if (l.lit || this.roundRecorded) return;
    const r = this.round;
    l.lit = true;
    l.litT = 0;
    this.entered.push(l.slot);
    this.clearHint();
    this.ctx.sfx("success");
    const line = r.lines[l.lineIdx];
    this.sparks?.burst(new THREE.Vector3(l.group.position.x, 8.7 + l.bodyLocalY + 0.1, 0.75), 10, 1.7, 1.3);
    if (this.entered.length >= 4) {
      this.roundRecorded = true;
      this.locked = true;
      this.phase = "done";
      this.inlineText = "四盏灯都亮了！把诗句连起来读一读，想想诗里的画面。";
      this.inlineTone = "good";
      this.ctx.feedback(`《${r.title}》的灯全亮了！`, "good");
      this.ctx.sfx("win");
      // A little finale: sparks around every lantern.
      for (const ll of this.lanterns) {
        if (!ll) continue;
        this.sparks?.burst(new THREE.Vector3(ll.group.position.x, 8.7 + ll.bodyLocalY, 0.6), 8, 1.5, 1.2);
      }
      const tags = [...r.tags, ...this.errorTags];
      const kind: EvidenceKind = this.errors === 0 ? "independent" : "corrected";
      this.ctx.recordEvidence(kind, { errors: this.errors, tags });
      this.renderPanel();
      const isLast = this.roundIdx >= this.rounds.length - 1;
      this.schedule(() => {
        if (this.disposed) return;
        if (isLast) {
          this.ctx.finish();
          return;
        }
        this.roundIdx += 1;
        this.setupRound();
      }, 1200);
      return;
    }
    this.inlineText = `点亮了：${line}`;
    this.inlineTone = "good";
    this.ctx.feedback(`“${line}”点亮了`, "good");
    this.renderPanel();
  }

  private setInline(text: string, tone: "good" | "bad" | "info"): void {
    this.inlineText = text;
    this.inlineTone = tone;
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.push(id);
  }

  private showHintOn(slot: number): void {
    this.clearHint();
    const l = this.lanterns[slot];
    if (!l) return;
    this.hintSlot = slot;
    l.ring.visible = true;
    l.ringMat.visible = true;
  }

  private clearHint(): void {
    this.hintSlot = -1;
    for (const l of this.lanterns) {
      if (!l) continue;
      l.ring.visible = false;
      l.ringMat.visible = false;
    }
  }

  // ---- DOM -------------------------------------------------------------------

  private renderPanel(): void {
    const r = this.round;
    if (!r) return;
    const n = this.rounds.length;
    const slotLabels = ["左上", "右上", "左下", "右下"];
    const litChips = this.entered
      .map((slot, i) => {
        const l = this.lanterns[slot];
        const line = l ? r.lines[l.lineIdx] : "";
        return `<span class="game-chip">${i + 1}. ${esc(line)}</span>`;
      })
      .join("");
    let prompt = "";
    let sub = "";
    let options = "";
    if (this.phase === "done") {
      prompt = `<div class="game-prompt">《${esc(r.title)}》的灯全亮了！</div>`;
      sub = `${esc(r.author)} · 把四句连起来读一读，想想诗里的画面，再说说哪一句最让你看见颜色或听到声音。`;
    } else {
      prompt = `<div class="game-prompt">《${esc(r.title)}》 · ${esc(r.author)}</div>`;
      sub = `按诗句顺序点亮灯笼：下一句是第 ${this.entered.length + 1} / 4 句。点 3D 灯笼，或点下面的按钮。`;
      options = r.layout
        .map((lineIdx, slot) => {
          const lit = this.entered.includes(slot);
          return `<button type="button" class="game-choice" data-slot="${slot}"${lit || this.locked ? " disabled" : ""}>${slotLabels[slot]}｜${lit ? "✓ " : ""}${esc(r.lines[lineIdx])}</button>`;
        })
        .join("");
    }
    const toneStyle = this.inlineTone === "good" ? ' style="color:#17694c"' : this.inlineTone === "bad" ? ' style="color:#9c3f1f"' : "";
    this.root.innerHTML = `<div class="game-panel">
      <div class="game-row" style="align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <span class="game-chip">第 ${this.roundIdx + 1} / ${n} 轮</span>
        <span class="game-chip">已点亮 ${this.entered.length} / 4 句</span>
      </div>
      <div class="game-row" style="gap:6px;flex-wrap:wrap;min-height:1.7em" aria-label="已点亮的诗句">${litChips || '<span class="game-sub">点亮的诗句会按顺序出现在这里</span>'}</div>
      ${prompt}
      <div class="game-sub">${sub}</div>
      ${options ? `<div class="game-options" role="group" aria-label="灯笼选项">${options}</div>` : ""}
      <div class="game-feedback-line" role="status" aria-live="polite"${toneStyle}>${esc(this.inlineText) || "&nbsp;"}</div>
    </div>`;
    this.root.querySelectorAll<HTMLButtonElement>("[data-slot]").forEach((btn) => {
      btn.addEventListener("click", () => this.handleLanternPick(Number(btn.dataset.slot)));
    });
  }
}

// ============================================================================
// C-03 成语飞桥 — 语境选成语，桥板飞入桥面，再说清理由
// ============================================================================

const IDIOMS: Record<string, string> = {
  持之以恒: "长久地坚持下去",
  半途而废: "事情做到一半就停下来，没有坚持到底",
  一蹴而就: "一下子就成功",
  流连忘返: "舍不得离开，忘了回去",
  归心似箭: "想回家的心情非常急切",
  走马观花: "粗略地看一看，不仔细",
  想方设法: "想尽各种办法",
  不假思索: "用不着想，立刻就说或做",
  袖手旁观: "把手揣在袖子里在一旁看着，不帮忙",
  画蛇添足: "做了多余的事，反而把事情弄糟",
  锦上添花: "在美好的事物上再增添美好",
  恰到好处: "正好达到最合适的地步",
  胸有成竹: "做事之前心里已经有了把握",
  手忙脚乱: "做事慌张，没有条理",
  半信半疑: "有点相信，又有点怀疑",
  井底之蛙: "比喻见识短浅的人",
  博学多才: "学问广博，才能多样",
  见多识广: "见过的多，知道的广",
  守株待兔: "死守经验，妄想不劳而获",
  拔苗助长: "违反规律，急于求成，反而把事情弄坏",
  刻舟求剑: "办事拘泥固执，不知道随着情况变化",
  栩栩如生: "形象逼真，像活的一样",
  乱七八糟: "形容混乱，没有条理",
  无精打采: "一点精神也没有",
  鸦雀无声: "非常安静，连乌鸦麻雀的声音都没有",
  人声鼎沸: "人群的声音吵吵嚷嚷，像水在锅里沸腾",
  沸沸扬扬: "像沸腾的水一样喧闹",
  迫不及待: "急迫得不能再等待",
  慢条斯理: "动作缓慢，不慌不忙",
  无动于衷: "心里一点也不受感动，毫无反应",
  川流不息: "像水流一样连续不断",
  门可罗雀: "门前可以张网捕鸟，形容来的人很少",
  断断续续: "时而中断，时而继续",
};

interface C03Round {
  context: string;
  answer: string;
  options: [string, string, string];
  answerIdx: 0 | 1 | 2;
  reasons: [string, string, string];
  reasonAnswer: 0 | 1 | 2;
  hint1: string;
  hint2: string;
  tags: string[];
}

type C03RoundInput = Omit<C03Round, "tags"> & { tags?: string[] };

function mkC03Round(input: C03RoundInput): C03Round {
  const { context, answer, options, answerIdx, reasons, reasonAnswer } = input;
  if (!context.includes("___")) throw new Error(`C-03 语境缺少空格：${answer}`);
  if (options.length !== 3 || new Set(options).size !== 3) throw new Error(`C-03 成语选项重复：${answer}`);
  if (options[answerIdx] !== answer) throw new Error(`C-03 正确项位置不符：${answer}`);
  for (const idiom of [...options, answer]) {
    if (!(idiom in IDIOMS)) throw new Error(`C-03 未收录成语：${idiom}`);
  }
  if (reasons.length !== 3 || new Set(reasons).size !== 3) throw new Error(`C-03 理由重复：${answer}`);
  if (!(reasonAnswer === 0 || reasonAnswer === 1 || reasonAnswer === 2)) throw new Error(`C-03 理由位置非法：${answer}`);
  if (options.some((o) => o === answer && options.filter((x) => x === answer).length > 1)) throw new Error(`C-03 正确项不唯一：${answer}`);
  return { ...input, tags: input.tags ?? ["成语语境", answer, "说明理由"] };
}

const C03_M1: C03Round[] = [
  mkC03Round({
    context: "小明每天放学后都坚持练习跳绳，整整一个月没有间断。他这种___的精神，值得大家学习。",
    answer: "持之以恒",
    options: ["一蹴而就", "持之以恒", "半途而废"],
    answerIdx: 1,
    reasons: [
      "「一蹴而就」是说一下子就成功，正合“每天练习、整整一个月没间断”。",
      "「持之以恒」是长久地坚持下去，正合“每天练习、整整一个月没间断”。",
      "「半途而废」也是“坚持到底”的意思，和「持之以恒」一样合适，选它也可以。",
    ],
    reasonAnswer: 1,
    hint1: "先找句子里的关键词：“每天坚持”“整整一个月没有间断”。",
    hint2: "句子说的是长久坚持，不是一下子成功，也不是做到一半就停下。想一想，哪个成语表示“长久坚持”？",
  }),
  mkC03Round({
    context: "秋天的公园里，枫叶红、银杏黄，我们看了一下午还舍不得离开，真是___。",
    answer: "流连忘返",
    options: ["归心似箭", "走马观花", "流连忘返"],
    answerIdx: 2,
    reasons: [
      "「走马观花」是看得很仔细、舍不得离开，选它更合适。",
      "「流连忘返」是舍不得离开、忘了回去，正合“看了一下午还舍不得走”。",
      "「流连忘返」是急着回家、一刻也不愿多待，正合“舍不得走”。",
    ],
    reasonAnswer: 1,
    hint1: "注意句子里的“看了一下午”“舍不得离开”，这是说看得入迷、不想走。",
    hint2: "“归心似箭”是想回家，“走马观花”是看得粗略；哪个成语表示舍不得离开？",
  }),
  mkC03Round({
    context: "为了做出这道难题，小刚___：先画图，再列式，试了好几种方法，终于找到了答案。",
    answer: "想方设法",
    options: ["想方设法", "不假思索", "袖手旁观"],
    answerIdx: 0,
    reasons: [
      "「不假思索」是认真思考、想尽办法，选它更合适。",
      "「想方设法」是遇到难题就放弃，和“试了好几种方法”意思正好相反。",
      "「想方设法」是想尽各种办法，正合“试了好几种方法、又画图又列式”。",
    ],
    reasonAnswer: 2,
    hint1: "冒号后面写了他“先画图，再列式，试了好几种方法”，说明他在不停地想办法。",
    hint2: "“不假思索”是根本不动脑筋，“袖手旁观”是在旁边看着不帮忙，都不合句意。哪个成语表示“想尽办法”？",
  }),
];

const C03_M2: C03Round[] = [
  mkC03Round({
    context: "这幅画已经画得很好了，他又在旁边硬加了几笔，反而显得乱糟糟的，真是___。",
    answer: "画蛇添足",
    options: ["锦上添花", "恰到好处", "画蛇添足"],
    answerIdx: 2,
    reasons: [
      "「锦上添花」是加了东西反而弄糟，选它更合适。",
      "「画蛇添足」是多做了反而坏事，正合“又硬加几笔，反而显得乱”。",
      "「画蛇添足」是画得越多越好看，正合“硬加了几笔”。",
    ],
    reasonAnswer: 1,
    hint1: "句子里的转折很重要：“已经画得很好了”，可是“硬加了几笔，反而显得乱”。",
    hint2: "多做了不必要的事，反而把事情弄糟，可以用哪个成语？注意“添”是“加上”的意思。",
  }),
  mkC03Round({
    context: "比赛前，她早已把每一个动作练得滚瓜烂熟。站在台上，她___，一点也不紧张。",
    answer: "胸有成竹",
    options: ["胸有成竹", "手忙脚乱", "半信半疑"],
    answerIdx: 0,
    reasons: [
      "「胸有成竹」是事先心里已有把握，正合“练得熟、上台不紧张”。",
      "「胸有成竹」是上台前心里没底、非常紧张，正合“一点也不紧张”。",
      "「手忙脚乱」是事先很有把握、一点也不慌，选它更合适。",
    ],
    reasonAnswer: 0,
    hint1: "句子先说她“练得滚瓜烂熟”，接着说“一点也不紧张”，说明她心里很有把握。",
    hint2: "“手忙脚乱”是慌慌张张，“半信半疑”是又信又疑；哪个成语表示心里已有把握？",
  }),
  mkC03Round({
    context: "他总觉得自己知道的就是全部，从没读过几本书，也不愿意听别人的意见，真是___。",
    answer: "井底之蛙",
    options: ["博学多才", "见多识广", "井底之蛙"],
    answerIdx: 2,
    reasons: [
      "「井底之蛙」比喻见识短浅的人，正合“没读几本书、也不听别人意见”。",
      "「井底之蛙」比喻见识广博的人，正合“知道的就是全部”。",
      "「见多识广」是见识很少的意思，选它更合适。",
    ],
    reasonAnswer: 0,
    hint1: "“从没读过几本书”“不愿意听别人的意见”，这些都在说他的见识怎么样？",
    hint2: "井底的青蛙只能看见井口那么大的天。哪个成语比喻见识短浅的人？",
  }),
  mkC03Round({
    context: "那个农夫捡到一只撞在树桩上的兔子后，就不再耕田，天天坐在树桩旁等，这不就是___吗？",
    answer: "守株待兔",
    options: ["拔苗助长", "守株待兔", "刻舟求剑"],
    answerIdx: 1,
    reasons: [
      "「拔苗助长」是不劳动、等着收获，选它更合适。",
      "「守株待兔」是死守经验、想不劳而获，正合“不耕田，天天等兔子”。",
      "「守株待兔」是勤劳耕作、靠双手收获，正合“不再耕田”。",
    ],
    reasonAnswer: 1,
    hint1: "农夫不再耕田，只是天天守着树桩等兔子——他是在靠运气等收获，还是靠自己劳动？",
    hint2: "“拔苗助长”是急着让苗长高，“刻舟求剑”是不知道变通；哪个成语是“死守经验、想不劳而获”？",
  }),
];

const C03_M3: C03Round[] = [
  mkC03Round({
    context: "画家笔下的那只小猫咪，毛茸茸的，眼睛亮亮的，好像下一秒就要从纸上跳出来，画得真是___。",
    answer: "栩栩如生",
    options: ["无精打采", "栩栩如生", "乱七八糟"],
    answerIdx: 1,
    reasons: [
      "「无精打采」是画得很有精神、像活的一样，选它更合适。",
      "「栩栩如生」是形象逼真、像活的一样，正合“毛茸茸、像要跳出来”。",
      "「栩栩如生」是画得乱七八糟、看不出是什么，正合“眼睛亮亮的”。",
    ],
    reasonAnswer: 1,
    hint1: "“毛茸茸”“眼睛亮亮的”“好像下一秒就要跳出来”，都在夸这只猫画得怎么样？",
    hint2: "“乱七八糟”是乱，“无精打采”是没精神。哪个成语形容画得像活的一样？",
  }),
  mkC03Round({
    context: "老师走进教室，刚才还在说笑的同学们立刻安静下来，教室里___。",
    answer: "鸦雀无声",
    options: ["人声鼎沸", "沸沸扬扬", "鸦雀无声"],
    answerIdx: 2,
    reasons: [
      "「人声鼎沸」是非常安静、没有一点声音，选它更合适。",
      "「鸦雀无声」是声音很吵、像水烧开一样，正合“安静下来”。",
      "「鸦雀无声」是非常安静，正合“立刻安静下来”。",
    ],
    reasonAnswer: 2,
    hint1: "“立刻安静下来”是关键。想一想，哪个成语表示非常安静，连鸟叫声都没有？",
    hint2: "“人声鼎沸”“沸沸扬扬”都是形容声音嘈杂、热闹，和“安静下来”正好相反。",
  }),
  mkC03Round({
    context: "一听到明天要去海边，弟弟连饭都顾不上吃完，就跑去收拾行李，真是___。",
    answer: "迫不及待",
    options: ["迫不及待", "慢条斯理", "无动于衷"],
    answerIdx: 0,
    reasons: [
      "「迫不及待」是急得不能再等，正合“顾不上吃完饭就跑去收拾行李”。",
      "「迫不及待」是慢吞吞、一点也不着急，正合“连饭都顾不上吃完”。",
      "「慢条斯理」是急得一刻也等不了，选它更合适。",
    ],
    reasonAnswer: 0,
    hint1: "弟弟“连饭都顾不上吃完”就跑去收拾行李，说明他急成什么样了？",
    hint2: "“慢条斯理”是慢吞吞，“无动于衷”是一点也不动心；哪个成语表示急得一刻也等不了？",
  }),
  mkC03Round({
    context: "十字路口的车一辆接着一辆，从早到晚没有停过，真是___。",
    answer: "川流不息",
    options: ["门可罗雀", "断断续续", "川流不息"],
    answerIdx: 2,
    reasons: [
      "「川流不息」是车很少、有时有有时没有，正合“一辆接一辆”。",
      "「断断续续」是一直不停、连续不断，选它更合适。",
      "「川流不息」是像水流一样连续不断，正合“一辆接一辆、从没停过”。",
    ],
    reasonAnswer: 2,
    hint1: "“一辆接着一辆”“从早到晚没有停过”，这是说车流怎么样？",
    hint2: "“门可罗雀”是来的人很少，“断断续续”是时断时续；哪个成语表示像水流一样连续不断？",
  }),
];

const C03_ROUND_SETS: C03Round[][] = [C03_M1, C03_M2, C03_M3];
const C03_OBJECTIVE = TEMPLATES_BY_ID["c03"].objectiveId;

const C03_MISSION_DEFS: MissionDef[] = [
  {
    id: "c03-m1",
    templateId: "c03",
    title: "晨光溪谷·初试飞桥",
    difficulty: 1,
    summary: "读清句子里的情景，从三块成语桥板中选出最合适的一块，让断桥一截一截合拢。",
    estimatedMinutes: 2,
    objectiveId: C03_OBJECTIVE,
    rounds: C03_M1.length,
  },
  {
    id: "c03-m2",
    templateId: "c03",
    title: "云雾峡谷·成语辨析",
    difficulty: 2,
    summary: "画蛇添足、胸有成竹、井底之蛙、守株待兔……在相近的成语里，选出最贴合语境的那一个，并说出理由。",
    estimatedMinutes: 3,
    objectiveId: C03_OBJECTIVE,
    rounds: C03_M2.length,
  },
  {
    id: "c03-m3",
    templateId: "c03",
    title: "落霞长峡·说清理由",
    difficulty: 3,
    summary: "四段桥面、四个语境。先选对桥板，再讲清成语的意思和句子的情景为什么相合。",
    estimatedMinutes: 3,
    objectiveId: C03_OBJECTIVE,
    rounds: C03_M3.length,
  },
];

const mixNum = (a: number, b: number, t: number): number => a + (b - a) * t;

interface C03Slot {
  index: number;
  x: number;
  width: number;
  filled: boolean;
  marker: THREE.Mesh;
  markerMat: THREE.MeshBasicMaterial;
  stubL: THREE.Mesh;
  stubR: THREE.Mesh;
}

interface C03Candidate {
  index: number;
  idiom: string;
  group: THREE.Group;
  home: THREE.Vector3;
  homeRot: THREE.Euler;
  phase: number;
  shakeT: number;
  flying: boolean;
  ring: THREE.Sprite;
  ringMat: THREE.SpriteMaterial;
}

interface C03Flight {
  cand: C03Candidate;
  from: THREE.Vector3;
  to: THREE.Vector3;
  fromRot: THREE.Euler;
  toRot: THREE.Euler;
  fromScale: THREE.Vector3;
  toScale: THREE.Vector3;
  t: number;
  dur: number;
  arc: number;
  onDone: () => void;
}

const C03_ACCENTS = ["#c05236", "#3c8a7a", "#bf8a38"];

function makeIdiomFaceTexture(idiom: string, accent: string): THREE.CanvasTexture {
  const W = 1024;
  const H = 448;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#5d3a20";
  roundRectPath(g, 4, 4, W - 8, H - 8, 42);
  g.fill();
  g.fillStyle = accent;
  roundRectPath(g, 20, 20, W - 40, H - 40, 32);
  g.fill();
  g.fillStyle = "#fff6e2";
  roundRectPath(g, 36, 36, W - 72, H - 72, 24);
  g.fill();
  g.strokeStyle = "rgba(70,45,20,0.55)";
  g.lineWidth = 8;
  roundRectPath(g, 36, 36, W - 72, H - 72, 24);
  g.stroke();
  g.fillStyle = accent;
  for (const [cx, cy] of [
    [82, 84],
    [W - 82, 84],
    [82, H - 84],
    [W - 82, H - 84],
  ]) {
    g.beginPath();
    g.arc(cx, cy, 13, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#2a2119";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `900 206px ${FONT_STACK}`;
  g.fillText(idiom, W / 2 + 4, H / 2 + 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

class C03Game extends BaseGame {
  private root: HTMLElement;
  private rounds: C03Round[];
  private roundIdx = 0;
  private round!: C03Round;
  private phase: "pick" | "reason" | "done" = "pick";
  private locked = false;
  private errors = 0;
  private errorTags = new Set<string>();
  private roundRecorded = false;
  private hintCand = -1;
  private hintReason = -1;
  private inlineText = "";
  private inlineTone: "good" | "bad" | "info" | "" = "";
  private candidates: C03Candidate[] = [];
  private interactives: THREE.Object3D[] = [];
  private flights: C03Flight[] = [];
  private slots: C03Slot[] = [];
  private placedPlanks: THREE.Group[] = [];
  private placedCount = 0;
  private roundGroup: THREE.Group | null = null;
  private roundRingTex: THREE.Texture | null = null;
  private staticGlowTex: THREE.Texture | null = null;
  private sparkTex: THREE.Texture | null = null;
  private sparks: SparkSystem | null = null;
  private fox: THREE.Group | null = null;
  private foxActive = false;
  private foxT = 0;
  private foxDone = false;
  private progressLamps: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  private mists: { sp: THREE.Sprite; mat: THREE.SpriteMaterial; baseX: number; phase: number }[] = [];
  private timers: number[] = [];
  private portrait = false;
  private camPos = new THREE.Vector3(0, 6.0, 13.0);
  private camLook = new THREE.Vector3(0, 2.4, 0);
  private time = 0;

  constructor(ctx: GameContext) {
    super(ctx);
    this.root = ctx.root;
    this.rounds = C03_ROUND_SETS[ctx.mission.difficulty - 1] ?? C03_ROUND_SETS[0];
    const { scene, camera } = createGameScene(ctx.stage, {
      cameraPos: [0, 6.0, 13.0],
      lookAt: [0, 2.4, 0],
      fov: 42,
      skyTop: "#7ab6dc",
      skyBottom: "#ffe3b8",
    });
    this.scene = scene;
    this.camera = camera;
  }

  start(): void {
    this.applyCamera();
    this.staticGlowTex = makeGlowTexture("#fff3c2", "#ffb35c");
    this.sparkTex = makeGlowTexture("#fffbe0", "#ffd27a");
    this.buildStatic();
    this.buildBridge();
    this.cleanups.push(
      installTapPicker(this.ctx.stage.canvas, () => this.camera, () => this.interactives, () => {}, {
        enabled: () => !this.locked && !this.disposed,
        hoverCursor: true,
      }),
    );
    this.setupRound();
  }

  onResize(): void {
    this.applyCamera();
    if (this.phase === "pick" && this.flights.length === 0) {
      for (const c of this.candidates) {
        if (!c) continue;
        const p = this.candidateLayout(c.index);
        c.home.set(p.x, p.y, p.z);
        c.homeRot.set(0, p.yaw, 0);
        c.group.position.copy(c.home);
        c.group.rotation.set(0, p.yaw, 0);
      }
    }
  }

  requestHint(level: HintLevel): string {
    const r = this.round;
    if (!r) return "先读一读句子，再选桥板。";
    if (this.roundRecorded || this.phase === "done") return "这一段桥已经合拢了，小狐狸正在过桥呢。";
    if (this.phase === "pick") {
      if (level === 3) {
        this.hintReason = -1;
        this.hintCand = r.answerIdx;
        this.showCandRing(r.answerIdx);
        this.renderPanel();
        return `这一句应该选「${r.answer}」：${IDIOMS[r.answer]}，正合句意。`;
      }
      this.hintCand = -1;
      this.hideCandRings();
      this.renderPanel();
      return level === 2 ? r.hint2 : r.hint1;
    }
    // Reason step
    if (level === 3) {
      this.hintReason = r.reasonAnswer;
      this.renderPanel();
      return `应该选这一项：${r.reasons[r.reasonAnswer]}`;
    }
    this.hintReason = -1;
    this.renderPanel();
    if (level === 2) return `「${r.answer}」的意思是“${IDIOMS[r.answer]}”。再看看句子，哪一项把这个意思和情景对上了？`;
    return "理由要说清两件事：这个成语是什么意思，它为什么和句子里的情景相合。";
  }

  update(dt: number, elapsed: number): void {
    this.time = elapsed;
    if (!this.ctx.profile.settings.reduceMotion) {
      this.camera.position.x = this.camPos.x + Math.sin(elapsed * 0.2) * 0.14;
      this.camera.position.y = this.camPos.y + Math.sin(elapsed * 0.28) * 0.035;
      this.camera.lookAt(this.camLook);
    }
    this.sparks?.update(dt);
    // Board flight.
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      const e = easeInOutQuad(k);
      f.cand.group.position.lerpVectors(f.from, f.to, e);
      f.cand.group.position.y += Math.sin(k * Math.PI) * f.arc;
      f.cand.group.rotation.set(
        mixNum(f.fromRot.x, f.toRot.x, e),
        mixNum(f.fromRot.y, f.toRot.y, e),
        mixNum(f.fromRot.z, f.toRot.z, e),
      );
      f.cand.group.scale.lerpVectors(f.fromScale, f.toScale, e);
      if (k >= 1) {
        f.cand.group.position.copy(f.to);
        f.cand.group.rotation.copy(f.toRot);
        f.cand.group.scale.copy(f.toScale);
        this.flights.splice(i, 1);
        f.onDone();
      }
    }
    // Candidate idle / shake.
    for (const c of this.candidates) {
      if (!c || c.flying) continue;
      if (c.shakeT > 0) {
        c.shakeT = Math.max(0, c.shakeT - dt);
        const k = c.shakeT / 0.45;
        c.group.rotation.z = Math.sin(c.shakeT * 38) * 0.12 * k;
        c.group.rotation.x = Math.sin(c.shakeT * 30 + 1) * 0.05 * k;
        c.group.position.y = c.home.y - Math.abs(Math.sin(c.shakeT * 22)) * 0.09 * k;
        if (c.shakeT === 0) {
          c.group.rotation.set(0, c.homeRot.y, 0);
          c.group.position.y = c.home.y;
        }
      } else {
        c.group.position.y = c.home.y + Math.sin(elapsed * 1.5 + c.phase) * 0.05;
        c.group.rotation.set(0, c.homeRot.y + Math.sin(elapsed * 0.8 + c.phase) * 0.035, Math.sin(elapsed * 0.9 + c.phase * 1.4) * 0.018);
      }
      if (c.ring.visible) {
        c.ringMat.opacity = 0.62 + 0.28 * Math.sin(elapsed * 5.2);
        const s = 1 + 0.06 * Math.sin(elapsed * 5.2);
        c.ring.scale.set(3.5 * s, 2.5 * s, 1);
      }
    }
    // Empty span markers pulse; the current span glows a little stronger.
    for (const sl of this.slots) {
      if (sl.filled) continue;
      const current = this.phase === "pick" && sl.index === this.roundIdx;
      sl.markerMat.opacity = (current ? 0.24 : 0.1) + 0.1 * (0.5 + 0.5 * Math.sin(elapsed * 3.2 + sl.index));
    }
    // Waterfall mist.
    for (const m of this.mists) {
      m.mat.opacity = 0.24 + 0.1 * Math.sin(elapsed * 0.9 + m.phase);
      m.sp.position.x = m.baseX + Math.sin(elapsed * 0.33 + m.phase) * 0.5;
    }
    // Fox waiting, then crossing once the bridge is whole.
    if (this.fox) {
      if (this.foxActive) {
        this.foxT = Math.min(1, this.foxT + dt / 1.7);
        const e = easeInOutQuad(this.foxT);
        this.fox.position.x = -4.55 + e * 9.1;
        this.fox.position.y = 2.05 + Math.abs(Math.sin(this.foxT * Math.PI * 8)) * 0.06;
        if (this.foxT >= 1) {
          this.foxActive = false;
          this.foxDone = true;
          this.fox.position.y = 2.05;
        }
      } else {
        this.fox.position.y = 2.05 + Math.sin(elapsed * 1.7) * 0.015;
      }
    }
  }

  protected onDispose(): void {
    for (const id of this.timers.splice(0)) window.clearTimeout(id);
    for (const f of this.flights) f.cand.flying = true;
    this.flights = [];
    this.sparks?.clear();
    disposeThree(this.scene);
    this.staticGlowTex = null;
    this.roundRingTex = null;
    this.sparkTex?.dispose();
    this.sparkTex = null;
    this.candidates = [];
    this.interactives = [];
    this.placedPlanks = [];
    this.slots = [];
    this.progressLamps = [];
    this.mists = [];
    this.fox = null;
    this.roundGroup = null;
  }

  // ---- scene -----------------------------------------------------------------

  private applyCamera(): void {
    const w = Math.max(1, this.ctx.stage.width);
    const h = Math.max(1, this.ctx.stage.height);
    this.portrait = w / h < 0.95;
    this.camera.aspect = w / h;
    if (this.portrait) {
      this.camera.fov = 44;
      this.camPos.set(0, 4.6, 18.0);
      this.camLook.set(0, 2.7, 0);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.setViewOffset(w, h, 0, Math.round(h * 0.06), w, h);
    } else {
      this.camera.fov = 42;
      this.camPos.set(0, 6.0, 13.0);
      this.camLook.set(0, 2.4, 0);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.setViewOffset(w, h, 0, Math.round(h * 0.08), w, h);
    }
    this.camera.updateProjectionMatrix();
  }

  private buildStatic(): void {
    const s = this.scene;
    addClouds(s, 7, 11, 30, 5);
    // Sun and glow.
    addSphere(s, 1.9, "#ffe6a6", 7.6, 8.9, -19, { emissive: "#ffe2a0", emissiveIntensity: 1.2, rough: 1, cast: false, receive: false }, 20, 14);
    const sunGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.staticGlowTex ?? undefined, color: 0xffd98f, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    sunGlow.position.set(7.6, 8.9, -18.6);
    sunGlow.scale.set(14, 14, 1);
    s.add(sunGlow);
    // Layered far mountains with a few snow caps.
    for (let i = 0; i < 7; i++) {
      const x = -21 + i * 7;
      const hh = 8.5 + ((i * 5) % 4) * 1.7;
      const zz = -19 - (i % 3) * 2;
      addCone(s, 6.6 + (i % 2), hh, i % 2 ? "#7a94ad" : "#8aa2b9", x, -1 + hh / 2, zz, { cast: false, receive: false, rough: 1 }, 6);
      if (i % 2 === 1) addCone(s, 2.4, 2.0, "#eef4f8", x, -1 + hh - 0.85, zz, { cast: false, receive: false, rough: 0.95 }, 6);
      addCone(s, 9, 6.5, "#6d88a2", x + 3.4, -1 + 3.2, zz - 3, { cast: false, receive: false, rough: 1 }, 5);
    }
    // Deep river on the canyon floor (mostly glimpses through mist).
    addPrim(s, new THREE.PlaneGeometry(7, 14), "#2f7f97", 0, -4.4, 0.5, { rotX: -Math.PI / 2, rough: 0.2, metal: 0.5, cast: false, receive: false });
  }

  private buildBridge(): void {
    const s = this.scene;
    const n = this.rounds.length;
    const span = 6 / n;
    // Sandstone cliffs (top surface = y 2.0, level with the bridge deck).
    addBox(s, 9.95, 8.6, 7.2, "#a06e47", -8.025, -2.3, -1.1, { rough: 0.95 });
    addBox(s, 9.95, 8.6, 7.2, "#a06e47", 8.025, -2.3, -1.1, { rough: 0.95 });
    addBox(s, 9.7, 0.08, 6.6, "#b98a58", -8.1, 2.02, -1.3, { rough: 0.95, cast: false });
    addBox(s, 9.7, 0.08, 6.6, "#b98a58", 8.1, 2.02, -1.3, { rough: 0.95, cast: false });
    // Rock relief on the cliff faces.
    for (const side of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        addBox(s, 1.25 + (k % 2) * 0.5, 0.6 + (k % 3) * 0.22, 0.32, k % 2 ? "#8d5f3d" : "#966544", side * (3.85 + k * 1.32), 1.35 - k * 0.26, 2.42, { rough: 1, rotY: side * 0.1 * (k % 2 ? 1 : -1), rotZ: side * 0.05 * ((k % 3) - 1) });
      }
      addBox(s, 1.3, 2.5, 0.7, "#8f5f3c", side * 3.72, 0.65, 2.2, { rough: 1, rotZ: side * 0.03 });
      // A little grass on top of the cliff.
      for (let k = 0; k < 5; k++) addBox(s, 0.78, 0.04, 0.55, k % 2 ? "#8fae5a" : "#a8bf6e", side * (4.2 + k * 1.1), 2.08, 0.4 + (k % 3) * 0.3, { rough: 0.95, cast: false, receive: false, rotY: k * 0.7 });
    }
    // Stone piers under the span boundaries.
    for (let i = 1; i < n; i++) {
      const px = -3 + i * span;
      addBox(s, 0.42, 7.3, 1.0, "#75614d", px, -1.95, 0, { rough: 0.95 });
      addBox(s, 0.68, 0.18, 1.22, "#9b8264", px, 1.86, 0, { rough: 0.9 });
      addBox(s, 0.5, 0.26, 1.02, "#5d4d3e", px, -0.2, 0, { rough: 0.95, cast: false });
      addBox(s, 0.5, 0.2, 1.02, "#5d4d3e", px, -2.6, 0, { rough: 0.95, cast: false });
    }
    // Rope rails and posts across the whole span (the deck is what is missing).
    const postXs: number[] = [];
    for (let i = 0; i <= n; i++) postXs.push(-3 + i * span);
    for (const pz of [-0.64, 0.64]) {
      const pts: THREE.Vector3[] = [];
      postXs.forEach((px, i) => {
        addBox(s, 0.09, 1.06, 0.09, "#5c3a22", px, 2.51, pz, { rough: 0.8, cast: false });
        addSphere(s, 0.06, "#d8ab62", px, 3.06, pz, { metal: 0.4, rough: 0.4, cast: false }, 8, 6);
        pts.push(new THREE.Vector3(px, 2.88, pz));
        if (i < n) pts.push(new THREE.Vector3(px + span / 2, 2.58, pz));
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.024, 6, false), new THREE.MeshStandardMaterial({ color: 0xcaa05e, roughness: 0.7 }));
      rope.castShadow = false;
      s.add(rope);
    }
    // Missing-deck markers and splintered plank stubs for each span.
    this.slots = [];
    for (let i = 0; i < n; i++) {
      const x = -3 + span * (i + 0.5);
      const markerMat = new THREE.MeshBasicMaterial({ color: 0xffe3a6, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const marker = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.7, 0.46), markerMat);
      marker.rotation.x = -Math.PI / 2;
      marker.position.set(x, 1.84, 0);
      s.add(marker);
      const stubL = addBox(s, 0.3, 0.13, 0.78, "#5f3f25", x - (span / 2 - 0.15), 1.93, 0, { rough: 0.85 });
      const stubR = addBox(s, 0.3, 0.13, 0.78, "#5f3f25", x + (span / 2 - 0.15), 1.93, 0, { rough: 0.85 });
      this.slots.push({ index: i, x, width: span, filled: false, marker, markerMat, stubL, stubR });
    }
    // Pine trees behind the bridge on both cliffs.
    const treeSpots: [number, number, number][] = [
      [-5.6, -2.7, 1.0],
      [-7.4, -1.4, 1.2],
      [-4.7, -3.4, 0.85],
      [5.5, -2.9, 1.05],
      [7.2, -1.5, 1.15],
      [4.8, -3.5, 0.85],
    ];
    for (const [tx, tz, ts] of treeSpots) {
      addCyl(s, 0.09 * ts, 0.13 * ts, 1.0 * ts, "#6b4a30", tx, 2.05 + 0.5 * ts, tz, { rough: 0.9, cast: false }, 8);
      addCone(s, 0.78 * ts, 1.25 * ts, "#3f7a52", tx, 2.05 + 1.0 * ts, tz, { rough: 0.95, cast: false }, 7);
      addCone(s, 0.6 * ts, 1.05 * ts, "#4a8a5c", tx, 2.05 + 1.62 * ts, tz, { rough: 0.95, cast: false }, 7);
      addCone(s, 0.42 * ts, 0.85 * ts, "#5a9a68", tx, 2.05 + 2.2 * ts, tz, { rough: 0.95, cast: false }, 7);
    }
    // Waterfall and mist on the far canyon wall.
    const fallMat = new THREE.MeshBasicMaterial({ color: 0xc6ecf0, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 5.4), fallMat);
    fall.position.set(0.35, -0.9, -2.9);
    s.add(fall);
    addBox(s, 0.16, 5.0, 0.04, "#eefbff", 0.2, -0.9, -2.85, { transparent: true, opacity: 0.55, cast: false, receive: false, emissive: "#eefbff", emissiveIntensity: 0.5 });
    addBox(s, 0.12, 4.2, 0.04, "#eefbff", 0.58, -1.2, -2.85, { transparent: true, opacity: 0.42, cast: false, receive: false, emissive: "#eefbff", emissiveIntensity: 0.4 });
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.staticGlowTex ?? undefined, color: 0xdcf1ff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const sp = new THREE.Sprite(mat);
      const bx = -0.1 + i * 0.34;
      sp.position.set(bx, 0.7 + (i % 2) * 0.45, -2.0 + (i % 2) * 0.3);
      sp.scale.set(3.2, 2.2, 1);
      s.add(sp);
      this.mists.push({ sp, mat, baseX: bx, phase: i * 1.4 });
    }
    // Progress lamps on the right cliff edge light up as each span is closed.
    this.progressLamps = [];
    for (let i = 0; i < n; i++) {
      const mesh = addSphere(s, 0.1, "#8a7a5a", 3.48 + i * 0.36, 2.24, 1.05, { emissive: "#ffb347", emissiveIntensity: 0, rough: 0.5, cast: false }, 10, 8);
      this.progressLamps.push({ mesh, mat: mesh.material as THREE.MeshStandardMaterial });
    }
    // Signpost on the far cliff.
    addCyl(s, 0.06, 0.07, 1.25, "#5c3a22", 4.55, 2.05 + 0.62, 1.25, { rough: 0.85, cast: false }, 8);
    addBox(s, 0.92, 0.56, 0.1, "#5b371f", 4.55, 3.32, 1.25, { rough: 0.75 });
    const sign = makeLabel("飞桥", { bg: "#4b2d1c", bgAlpha: 0.96, color: "#ffe6ad", borderColor: "#c79a4b", borderWidth: 4, fontPx: 62, fontWeight: 800, paddingX: 18, paddingY: 10, height: 0.5, radius: 10 });
    sign.position.set(4.55, 3.32, 1.32);
    s.add(sign);
    // A small fox waits on the left cliff, then walks across once the bridge is whole.
    this.fox = this.buildFox();
    this.fox.position.set(-4.55, 2.05, 0.35);
    s.add(this.fox);
  }

  private buildFox(): THREE.Group {
    const fox = new THREE.Group();
    const orange = "#e07a3c";
    const cream = "#f7e3c4";
    const dark = "#4a3320";
    addBox(fox, 0.58, 0.3, 0.28, orange, 0, 0.36, 0, { rough: 0.8, cast: false });
    addBox(fox, 0.2, 0.18, 0.26, cream, 0.1, 0.31, 0, { rough: 0.8, cast: false });
    addBox(fox, 0.3, 0.28, 0.28, orange, 0.36, 0.55, 0, { rough: 0.8, cast: false });
    addBox(fox, 0.16, 0.13, 0.16, cream, 0.55, 0.48, 0, { rough: 0.8, cast: false });
    addCone(fox, 0.07, 0.18, orange, 0.32, 0.78, 0.09, { rough: 0.8, cast: false }, 5);
    addCone(fox, 0.07, 0.18, orange, 0.32, 0.78, -0.09, { rough: 0.8, cast: false }, 5);
    addSphere(fox, 0.028, dark, 0.47, 0.6, 0.13, { cast: false, rough: 0.5 }, 6, 5);
    addSphere(fox, 0.028, dark, 0.47, 0.6, -0.13, { cast: false, rough: 0.5 }, 6, 5);
    for (const [lx, lz] of [
      [-0.2, 0.1],
      [-0.2, -0.1],
      [0.22, 0.1],
      [0.22, -0.1],
    ]) {
      addBox(fox, 0.09, 0.24, 0.09, dark, lx, 0.12, lz, { cast: false });
    }
    addCone(fox, 0.11, 0.46, orange, -0.42, 0.5, 0, { rotZ: -1.05, rough: 0.8, cast: false }, 6);
    addSphere(fox, 0.065, cream, -0.62, 0.68, 0, { cast: false, rough: 0.8 }, 6, 5);
    return fox;
  }

  // ---- round lifecycle -------------------------------------------------------

  private candidateLayout(i: number): { x: number; y: number; z: number; yaw: number } {
    if (this.portrait) return { x: 0, y: 6.35 - i * 1.1, z: 2.6, yaw: (i - 1) * 0.06 };
    return { x: (i - 1) * 2.95, y: 4.3, z: 2.4, yaw: (i - 1) * 0.12 };
  }

  private setupRound(): void {
    this.clearRound();
    this.round = this.rounds[this.roundIdx];
    this.phase = "pick";
    this.locked = false;
    this.errors = 0;
    this.errorTags.clear();
    this.roundRecorded = false;
    this.hintCand = -1;
    this.hintReason = -1;
    this.inlineText = "";
    this.inlineTone = "";
    this.flights = [];
    const g = new THREE.Group();
    this.roundGroup = g;
    this.scene.add(g);
    this.roundRingTex = makeRingTexture("#ffd166");
    this.sparks = this.sparkTex ? new SparkSystem(g, this.sparkTex) : null;
    this.buildRound();
    this.renderPanel();
  }

  private clearRound(): void {
    this.sparks?.clear();
    this.sparks = null;
    for (const c of this.candidates) {
      if (c && c.ring.parent) c.ring.removeFromParent();
    }
    this.candidates = [];
    this.interactives = [];
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
      this.roundGroup = null;
    }
    this.roundRingTex = null;
  }

  private buildRound(): void {
    const g = this.roundGroup;
    if (!g) return;
    const r = this.round;
    this.candidates = [];
    this.interactives = [];
    for (let i = 0; i < 3; i++) {
      const idiom = r.options[i];
      const pos = this.candidateLayout(i);
      const group = new THREE.Group();
      group.position.set(pos.x, pos.y, pos.z);
      // Wooden plank body.
      addBox(group, 2.35, 1.02, 0.2, "#7a4d2b", 0, 0, 0, { rough: 0.72 });
      addBox(group, 2.4, 0.075, 0.24, "#d8ab62", 0, 0.5, 0, { rough: 0.5, metal: 0.25, cast: false });
      addBox(group, 2.4, 0.075, 0.24, "#d8ab62", 0, -0.5, 0, { rough: 0.5, metal: 0.25, cast: false });
      const tex = makeIdiomFaceTexture(idiom, C03_ACCENTS[i % C03_ACCENTS.length]);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 0.94), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
      face.position.z = 0.104;
      group.add(face);
      for (const sx of [-1, 1]) addPrim(group, new THREE.TorusGeometry(0.085, 0.028, 8, 16), "#d8ab62", sx * 1.24, 0, 0, { metal: 0.4, rough: 0.4, cast: false });
      // Hint halo ring (shown only on the L3 hint).
      const ringMat = new THREE.SpriteMaterial({ map: this.roundRingTex ?? undefined, color: 0xffd166, transparent: true, opacity: 0, visible: false, depthWrite: false, toneMapped: false });
      const ring = new THREE.Sprite(ringMat);
      ring.scale.set(3.5, 2.5, 1);
      ring.position.set(0, 0, 0.4);
      ring.raycast = () => {};
      group.add(ring);
      const cand: C03Candidate = {
        index: i,
        idiom,
        group,
        home: new THREE.Vector3(pos.x, pos.y, pos.z),
        homeRot: new THREE.Euler(0, pos.yaw, 0),
        phase: i * 1.6 + 0.4,
        shakeT: 0,
        flying: false,
        ring,
        ringMat,
      };
      group.rotation.set(0, pos.yaw, 0);
      setPickable(group, () => this.handleBoardPick(i));
      g.add(group);
      this.candidates[i] = cand;
      this.interactives.push(group);
    }
  }

  // ---- interaction -----------------------------------------------------------

  private handleBoardPick(idx: number): void {
    if (this.locked || this.roundRecorded || this.phase !== "pick") return;
    const c = this.candidates[idx];
    if (!c || c.flying) return;
    this.hintCand = -1;
    this.hideCandRings();
    const r = this.round;
    if (c.idiom === r.answer) {
      this.launchBoard(c);
      return;
    }
    c.shakeT = 0.45;
    this.errors += 1;
    this.errorTags.add("语境误判");
    const msg = `「${c.idiom}」是“${IDIOMS[c.idiom]}”的意思，和这句话的情景对不上。再读读句子，换一块桥板。`;
    this.setInline(msg, "bad");
    this.ctx.feedback("桥板还合不上，再读读句子的情景。", "bad");
    this.ctx.sfx("retry");
    this.renderPanel();
  }

  private launchBoard(c: C03Candidate): void {
    if (this.locked || this.phase !== "pick" || this.roundRecorded) return;
    const slot = this.slots[this.roundIdx];
    if (!slot || slot.filled) return;
    c.flying = true;
    this.locked = true;
    this.hintCand = -1;
    this.hideCandRings();
    if (c.ring.parent) c.ring.removeFromParent();
    const scale = (slot.width - 0.1) / 2.35;
    const to = new THREE.Vector3(slot.x, 2.0 - 0.09 * scale + 0.012, 0);
    const flight: C03Flight = {
      cand: c,
      from: c.group.position.clone(),
      to,
      fromRot: c.group.rotation.clone(),
      toRot: new THREE.Euler(-Math.PI / 2, 0, 0),
      fromScale: c.group.scale.clone(),
      toScale: new THREE.Vector3(scale, scale, scale),
      t: 0,
      dur: 0.66,
      arc: 1.45,
      onDone: () => this.landBoard(c, slot),
    };
    this.flights.push(flight);
    this.interactives = [];
    this.setInline("桥板飞过去了……", "info");
    this.ctx.sfx("whoosh");
    this.renderPanel();
  }

  private landBoard(c: C03Candidate, slot: C03Slot): void {
    // Keep the landed bridge plank on the bridge, outside the per-round group.
    this.scene.attach(c.group);
    c.group.updateMatrixWorld();
    this.placedPlanks.push(c.group);
    slot.filled = true;
    slot.marker.visible = false;
    slot.markerMat.opacity = 0;
    slot.stubL.visible = false;
    slot.stubR.visible = false;
    this.placedCount += 1;
    this.interactives = [];
    for (const other of this.candidates) {
      if (other && other !== c) other.group.visible = false;
    }
    const lamp = this.progressLamps[slot.index];
    if (lamp) {
      lamp.mat.emissiveIntensity = 1.9;
      lamp.mat.color.set("#ffd27a");
    }
    this.sparks?.burst(new THREE.Vector3(slot.x, 2.2, 0.2), 16, 2.4, 1.5);
    this.ctx.sfx("success");
    if (this.placedCount >= this.slots.length) {
      this.foxActive = true;
      this.foxT = 0;
      this.foxDone = false;
      this.sparks?.burst(new THREE.Vector3(0, 3.4, 0.4), 24, 5.8, 1.8);
      this.ctx.feedback("飞桥合拢啦！小狐狸可以过桥了。", "good");
    }
    this.phase = "reason";
    this.locked = false;
    this.hintReason = -1;
    this.inlineText = `桥板合上了！为什么选「${this.round.answer}」？选一个最合适的理由。`;
    this.inlineTone = "info";
    this.renderPanel();
  }

  private handleReasonPick(idx: number): void {
    if (this.locked || this.roundRecorded || this.phase !== "reason") return;
    const r = this.round;
    this.hintReason = -1;
    if (idx === r.reasonAnswer) {
      this.completeRound();
      return;
    }
    this.errors += 1;
    this.errorTags.add("理由不清");
    const msg = `再想一想：「${r.answer}」的意思是“${IDIOMS[r.answer]}”。哪一个理由把它的意思和句子的情景说对了？`;
    this.setInline(msg, "bad");
    this.ctx.feedback("理由还没说准，再读读这个成语的意思。", "bad");
    this.ctx.sfx("retry");
    this.renderPanel();
  }

  private completeRound(): void {
    if (this.roundRecorded) return;
    this.roundRecorded = true;
    this.locked = true;
    this.phase = "done";
    this.hintReason = -1;
    const r = this.round;
    this.inlineText = `说得对！「${r.answer}」：${IDIOMS[r.answer]}，正合这句话的情景。`;
    this.inlineTone = "good";
    this.ctx.feedback("这一段桥板稳稳合上了！", "good");
    this.ctx.sfx("win");
    this.sparks?.burst(new THREE.Vector3(this.slots[this.roundIdx]?.x ?? 0, 2.3, 0.2), 12, 2.2, 1.3);
    const tags = [...r.tags, ...this.errorTags];
    const kind: EvidenceKind = this.errors === 0 ? "independent" : "corrected";
    this.ctx.recordEvidence(kind, { errors: this.errors, tags });
    this.renderPanel();
    const isLast = this.roundIdx >= this.rounds.length - 1;
    this.schedule(() => {
      if (this.disposed) return;
      if (isLast) {
        this.ctx.finish();
        return;
      }
      this.roundIdx += 1;
      this.setupRound();
    }, 1150);
  }

  private setInline(text: string, tone: "good" | "bad" | "info"): void {
    this.inlineText = text;
    this.inlineTone = tone;
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.push(id);
  }

  private hideCandRings(): void {
    for (const c of this.candidates) {
      if (!c) continue;
      c.ring.visible = false;
      c.ringMat.visible = false;
    }
  }

  private showCandRing(idx: number): void {
    this.hideCandRings();
    const c = this.candidates[idx];
    if (!c) return;
    c.ring.visible = true;
    c.ringMat.visible = true;
  }

  // ---- DOM -------------------------------------------------------------------

  private renderPanel(): void {
    const r = this.round;
    if (!r) return;
    const n = this.rounds.length;
    const total = this.slots.length;
    const stepIdx = this.phase === "pick" ? 0 : this.phase === "reason" ? 1 : 2;
    const stepChips = ["选桥板", "说理由"]
      .map((s, i) => `<span class="game-chip"${i === stepIdx ? ' style="font-weight:800"' : ""}>${i === stepIdx ? "▸ " : ""}${i + 1}. ${s}</span>`)
      .join("");
    let prompt = "";
    let sub = "";
    let options = "";
    if (this.phase === "pick") {
      prompt = `<div class="game-prompt">${sentenceHtml(r.context)}</div>`;
      sub = "读句子，从三块桥板中选出最合适的成语。点 3D 桥板，或点下面的按钮。";
      options = r.options
        .map((idiom, i) => {
          const showHint = this.hintCand === i;
          return `<button type="button" class="game-choice" data-board="${i}"${this.locked ? " disabled" : ""}${showHint ? ' style="outline:3px solid #f0b429;outline-offset:2px"' : ""}>${esc(idiom)}</button>`;
        })
        .join("");
    } else if (this.phase === "reason") {
      const filled = r.context.replace("___", `「${r.answer}」`);
      prompt = `<div class="game-prompt">为什么选「${esc(r.answer)}」？</div>`;
      sub = `再读读句子：“${esc(filled)}”`;
      options = r.reasons
        .map((reason, i) => {
          const showHint = this.hintReason === i;
          return `<button type="button" class="game-choice" data-reason="${i}"${this.locked ? " disabled" : ""}${showHint ? ' style="outline:3px solid #f0b429;outline-offset:2px"' : ""}>${esc(reason)}</button>`;
        })
        .join("");
    } else {
      prompt = `<div class="game-prompt">这一段桥板稳稳合上了！</div>`;
      sub = `「${esc(r.answer)}」：${esc(IDIOMS[r.answer])}。${this.placedCount >= total ? "整座飞桥合拢了，小狐狸正在过桥！" : ""}`;
    }
    const toneStyle = this.inlineTone === "good" ? ' style="color:#17694c"' : this.inlineTone === "bad" ? ' style="color:#9c3f1f"' : "";
    this.root.innerHTML = `<div class="game-panel">
      <div class="game-row" style="align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <span class="game-chip">第 ${this.roundIdx + 1} / ${n} 轮</span>
        <div class="game-row" style="gap:5px;flex-wrap:wrap">${stepChips}<span class="game-chip">已合拢 ${this.placedCount} / ${total} 段</span></div>
      </div>
      ${prompt}
      <div class="game-sub">${sub}</div>
      ${options ? `<div class="game-options" role="group" aria-label="操作选项">${options}</div>` : ""}
      <div class="game-feedback-line" role="status" aria-live="polite"${toneStyle}>${esc(this.inlineText) || "&nbsp;"}</div>
    </div>`;
    this.root.querySelectorAll<HTMLButtonElement>("[data-board]").forEach((btn) => {
      btn.addEventListener("click", () => this.handleBoardPick(Number(btn.dataset.board)));
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-reason]").forEach((btn) => {
      btn.addEventListener("click", () => this.handleReasonPick(Number(btn.dataset.reason)));
    });
  }
}

// ============================================================================
// Module export
// ============================================================================

export const modules: GameModule[] = [
  {
    templateId: "c01",
    missions: C01_MISSION_DEFS,
    create(ctx: GameContext) {
      return new C01Game(ctx);
    },
  },
  {
    templateId: "c02",
    missions: C02_MISSION_DEFS,
    create(ctx: GameContext) {
      return new C02Game(ctx);
    },
  },
  {
    templateId: "c03",
    missions: C03_MISSION_DEFS,
    create(ctx: GameContext) {
      return new C03Game(ctx);
    },
  },
];
