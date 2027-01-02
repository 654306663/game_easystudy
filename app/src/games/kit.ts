import * as THREE from "three";
import type { Stage } from "../core/stage";
import type {
  Band,
  EvidenceKind,
  HintLevel,
  MissionDef,
  ObjectiveDef,
  Profile,
  TemplateDef,
} from "../core/types";

// ---------------------------------------------------------------------------
// Contract shared by GameHost and every game module
// ---------------------------------------------------------------------------

export interface GameEvidenceOptions {
  tags?: string[];
  errors?: number;
}

export interface GameContext {
  /** DOM panel owned by the current game (inside the game HUD). */
  root: HTMLElement;
  stage: Stage;
  profile: Profile;
  mission: MissionDef;
  template: TemplateDef;
  objective: ObjectiveDef;
  /** Register listeners/timers/etc. to be cleaned up by the host. */
  onCleanup(fn: () => void): void;
  /** Report the result of one completed round. Call exactly once per round. */
  recordEvidence(kind: EvidenceKind, options?: GameEvidenceOptions): void;
  /** Complete the mission after the last round; App saves and opens results. */
  finish(): void;
  /** Small transient toast. */
  feedback(message: string, tone?: "good" | "bad" | "info"): void;
  sfx(name: import("../core/audio").SfxName): void;
  speak(text: string, lang?: "en-US" | "zh-CN"): boolean;
}

export interface GameInstance {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  start(): void;
  update(dt: number, elapsed: number): void;
  onResize?(width: number, height: number): void;
  requestHint?(level: HintLevel): string;
  dispose(): void;
}

export interface GameModule {
  templateId: string;
  missions: MissionDef[];
  create(ctx: GameContext): GameInstance;
}

// ---------------------------------------------------------------------------
// Small math / animation helpers
// ---------------------------------------------------------------------------

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
export const easeInOutQuad = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));
export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const randRange = (a: number, b: number): number => a + Math.random() * (b - a);
export const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// Scene / sky / lights
// ---------------------------------------------------------------------------

export interface GameSceneOptions {
  cameraPos?: [number, number, number];
  lookAt?: [number, number, number];
  fov?: number;
  skyTop?: string;
  skyBottom?: string;
  fog?: boolean;
  shadows?: boolean;
  /** Cartoon (cel-shaded) light balance for MeshToonMaterial worlds. */
  toon?: boolean;
  /** Camera far plane. Defaults keep the compact mini-game dioramas unchanged. */
  far?: number;
  /** Sky dome radius; enlarge together with far/fog for the expanded island. */
  skyRadius?: number;
  fogNear?: number;
  fogFar?: number;
  /** Half-size of the directional light's shadow frustum. */
  shadowExtent?: number;
  shadowFar?: number;
}

/**
 * 4-step cel-shading ramp shared by the toon-rendered 3D world and the
 * rigged explorer. A fresh tiny DataTexture is returned each call so scene
 * disposal can safely release it along with the materials that use it.
 */
export function toonGradientMap(): THREE.DataTexture {
  const data = new Uint8Array([74, 138, 204, 255]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RedFormat);
  tex.name = "toon-gradient-4";
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function toonMaterial(
  color: string,
  opts: {
    emissive?: string;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    gradientMap?: THREE.DataTexture;
    vertexColors?: boolean;
  } = {},
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: opts.gradientMap ?? toonGradientMap(),
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    vertexColors: opts.vertexColors ?? false,
  });
}

export function makeGradientTexture(top: string, bottom: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top);
  g.addColorStop(0.62, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGameScene(stage: Stage, options: GameSceneOptions = {}): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  keyLight: THREE.DirectionalLight;
} {
  const scene = new THREE.Scene();
  const skyTop = options.skyTop ?? "#9ed9d5";
  const skyBottom = options.skyBottom ?? "#f8ebd2";
  const camera = new THREE.PerspectiveCamera(options.fov ?? 42, stage.width / stage.height, 0.1, options.far ?? 160);
  const pos = options.cameraPos ?? [0, 4.2, 9.2];
  const look = options.lookAt ?? [0, 0.9, 0];
  camera.position.set(...pos);
  camera.lookAt(...look);

  const skyTex = makeGradientTexture(skyTop, skyBottom);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(options.skyRadius ?? 80, 24, 14),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false }),
  );
  sky.frustumCulled = false;
  scene.add(sky);
  if (options.fog !== false) scene.fog = new THREE.Fog(skyBottom, options.fogNear ?? 34, options.fogFar ?? 88);

  const toon = options.toon === true;
  const hemi = new THREE.HemisphereLight(0xfff6e6, 0x3b6e65, toon ? 0.95 : 1.55);
  scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(0xfff0d0, toon ? 2.05 : 2.3);
  keyLight.position.set(-6, 13, 8);
  keyLight.target.position.set(0, 0.4, 0);
  scene.add(keyLight.target);
  const cast = options.shadows !== false && stage.quality !== "low";
  if (cast) {
    keyLight.castShadow = true;
    const size = stage.shadowMapSize();
    keyLight.shadow.mapSize.set(size, size);
    const shadowExtent = options.shadowExtent ?? 12;
    keyLight.shadow.camera.left = -shadowExtent;
    keyLight.shadow.camera.right = shadowExtent;
    keyLight.shadow.camera.top = shadowExtent;
    keyLight.shadow.camera.bottom = -shadowExtent;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = options.shadowFar ?? 40;
    keyLight.shadow.bias = -0.0008;
    keyLight.shadow.normalBias = 0.025;
  }
  scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0xbfe9ff, toon ? 0.55 : 0.75);
  rim.position.set(7, 5, -7);
  scene.add(rim);
  return { scene, camera, keyLight };
}

export function addSoftShadow(scene: THREE.Scene, x: number, z: number, radius: number): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({ color: 0x143f3a, transparent: true, opacity: 0.18, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.025, z);
  scene.add(mesh);
  return mesh;
}

export function addClouds(scene: THREE.Scene, count = 6, y = 9, range = 26, seed = 3): void {
  const mat = new THREE.MeshToonMaterial({
    color: 0xfffdf7,
    gradientMap: toonGradientMap(),
    transparent: true,
    opacity: 0.94,
  });
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const g = new THREE.Group();
    const base = 1 + rnd() * 0.9;
    const blobs = [
      [0, 0, 0, 1.1],
      [1.0, -0.12, 0, 0.8],
      [-1.0, -0.16, 0.1, 0.72],
      [0.3, 0.35, 0.1, 0.72],
      [-0.35, 0.3, -0.05, 0.62],
    ];
    for (const [bx, by, bz, r] of blobs) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r * base, 1), mat);
      m.position.set(bx * base, by * base, bz * base);
      g.add(m);
    }
    const angle = (i / count) * Math.PI * 2 + rnd() * 0.7;
    const radius = 15 + rnd() * range;
    g.position.set(Math.cos(angle) * radius, y + rnd() * 4.5, Math.sin(angle) * radius - 4);
    g.scale.setScalar(0.7 + rnd() * 0.65);
    scene.add(g);
  }
}

// ---------------------------------------------------------------------------
// Text labels and 3D cards
// ---------------------------------------------------------------------------

export interface LabelOptions {
  color?: string;
  bg?: string | null;
  bgAlpha?: number;
  borderColor?: string | null;
  borderWidth?: number;
  fontPx?: number;
  fontWeight?: number;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  lineGap?: number;
  radius?: number;
  /** World-space height of the sprite. */
  height?: number;
  /** Optional fixed world-space width (text is centered inside). */
  maxWidth?: number;
  depthTest?: boolean;
  opacity?: number;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function makeLabelTexture(text: string, opts: LabelOptions = {}): { texture: THREE.CanvasTexture; canvas: HTMLCanvasElement } {
  const fontWeight = opts.fontWeight ?? 800;
  const fontPx = opts.fontPx ?? 64;
  const fontFamily = opts.fontFamily ?? '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
  const lines = String(text).split("\n");
  const probe = document.createElement("canvas").getContext("2d")!;
  const measureFont = `${fontWeight} ${fontPx}px ${fontFamily}`;
  probe.font = measureFont;
  const lineHeight = Math.round(fontPx * 1.25);
  const maxLine = Math.max(1, ...lines.map((l) => probe.measureText(l).width));
  const padX = opts.paddingX ?? (opts.bg ? 34 : 8);
  const padY = opts.paddingY ?? (opts.bg ? 22 : 8);
  const width = Math.ceil(maxLine + padX * 2);
  const height = Math.ceil(lines.length * lineHeight + padY * 2);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  if (opts.bg) {
    ctx.save();
    ctx.globalAlpha = opts.bgAlpha ?? 0.96;
    ctx.fillStyle = opts.bg;
    drawRoundedRect(ctx, 2, 2, width - 4, height - 4, opts.radius ?? Math.min(26, height * 0.3));
    ctx.fill();
    if (opts.borderColor) {
      ctx.globalAlpha = 1;
      ctx.lineWidth = opts.borderWidth ?? 4;
      ctx.strokeStyle = opts.borderColor;
      drawRoundedRect(ctx, 2, 2, width - 4, height - 4, opts.radius ?? Math.min(26, height * 0.3));
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.font = measureFont;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = opts.color ?? "#173B37";
  lines.forEach((line, i) => {
    ctx.fillText(line, width / 2, padY + lineHeight * (i + 0.5) + 2);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, canvas };
}

export function makeLabel(text: string, opts: LabelOptions = {}): THREE.Sprite {
  const { texture } = makeLabelTexture(text, opts);
  const imgW = texture.image?.width ?? 64;
  const imgH = texture.image?.height ?? 64;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: opts.depthTest ?? true,
    opacity: opts.opacity ?? 1,
    toneMapped: false,
  });
  const sp = new THREE.Sprite(mat);
  const h = opts.height ?? 0.54;
  const aspect = imgW / imgH;
  let w = h * aspect;
  if (opts.maxWidth) w = Math.min(w, opts.maxWidth);
  sp.scale.set(w, h, 1);
  return sp;
}

export interface CardOptions {
  width?: number;
  height?: number;
  bg?: string;
  bg2?: string;
  textColor?: string;
  borderColor?: string;
  accent?: string;
  fontPx?: number;
  subtitle?: string;
  angle?: number;
  depth?: number;
  radius?: number;
}

/**
 * A chunky low-poly 3D card: a box for depth plus a crisp imprinted front face.
 * Returned group is centered at origin and faces +Z; its userData is ready for
 * a game to set `onPick`.
 */
export function makeCard(text: string, opts: CardOptions = {}): THREE.Group {
  const width = opts.width ?? 2.5;
  const height = opts.height ?? 1.55;
  const depth = opts.depth ?? 0.16;
  const group = new THREE.Group();
  const bg = opts.bg ?? "#FFFDF7";
  const sideMat = new THREE.MeshStandardMaterial({ color: opts.accent ?? "#E5D8BC", roughness: 0.82 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), sideMat);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  const canvas = document.createElement("canvas");
  const W = 768;
  const H = Math.round(W * (height / width));
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, opts.bg2 ?? bg);
  ctx.fillStyle = grad;
  drawRoundedRect(ctx, 0, 0, W, H, 46);
  ctx.fill();
  if (opts.accent) {
    ctx.fillStyle = opts.accent;
    drawRoundedRect(ctx, 0, 0, 24, H, 20);
    ctx.fill();
  }
  ctx.strokeStyle = opts.borderColor ?? "rgba(23,59,55,0.18)";
  ctx.lineWidth = 8;
  drawRoundedRect(ctx, 7, 7, W - 14, H - 14, 42);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = text.split("\n");
  const isShort = lines.length === 1 && lines[0].length <= 4;
  const fontPx = opts.fontPx ?? (isShort ? Math.min(190, H * 0.48) : Math.min(86, H * 0.25));
  const lineH = fontPx * 1.28;
  const totalH = lines.length * lineH;
  let startY = H / 2 - totalH / 2 + lineH / 2;
  if (opts.subtitle) startY -= H * 0.05;
  ctx.fillStyle = opts.textColor ?? "#173B37";
  ctx.font = `800 ${fontPx}px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif`;
  lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * lineH + 4));
  if (opts.subtitle) {
    ctx.fillStyle = "rgba(23,59,55,0.62)";
    ctx.font = `600 ${Math.max(28, fontPx * 0.38)}px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif`;
    ctx.fillText(opts.subtitle, W / 2, H - H * 0.12);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const frontMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.985, height * 0.985), frontMat);
  front.position.z = depth / 2 + 0.006;
  front.renderOrder = 2;
  group.add(front);
  group.userData.text = text;
  return group;
}

/** Set a clickable object; descendants inherit pickability via userData.onPick. */
export function setPickable(obj: THREE.Object3D, onPick: () => void, id?: string): void {
  obj.userData.onPick = onPick;
  if (id) obj.userData.pickId = id;
}

export interface TapHit {
  object: THREE.Object3D;
  point: THREE.Vector3;
  event: PointerEvent;
}

/**
 * Raycast-based pointer/touch selection with a small click-vs-drag threshold.
 * Returns a cleanup function. Multi-line code comments live in README.
 */
export function installTapPicker(
  canvas: HTMLCanvasElement,
  getCamera: () => THREE.Camera,
  getTargets: () => THREE.Object3D[],
  onPick: (hit: TapHit) => void,
  opts: { enabled?: () => boolean; hoverCursor?: boolean } = {},
): () => void {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downId: number | null = null;
  let downX = 0;
  let downY = 0;
  let downAt = 0;
  const enabled = opts.enabled ?? (() => true);
  const pick = (ev: PointerEvent): TapHit | null => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, getCamera());
    const targets = getTargets().filter((o) => o.visible);
    if (!targets.length) return null;
    const hits = raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (typeof obj.userData.onPick === "function") {
          return { object: obj, point: hit.point, event: ev };
        }
        obj = obj.parent;
      }
    }
    return null;
  };
  const onDown = (ev: PointerEvent) => {
    if (!enabled()) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    downId = ev.pointerId;
    downX = ev.clientX;
    downY = ev.clientY;
    downAt = performance.now();
  };
  const onUp = (ev: PointerEvent) => {
    if (downId !== ev.pointerId || !enabled()) {
      downId = null;
      return;
    }
    const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
    const elapsed = performance.now() - downAt;
    downId = null;
    if (dist > 12 || elapsed > 900) return;
    const hit = pick(ev);
    if (!hit) return;
    let obj: THREE.Object3D | null = hit.object;
    while (obj) {
      const fn = obj.userData.onPick;
      if (typeof fn === "function") {
        fn(hit);
        return;
      }
      obj = obj.parent;
    }
  };
  const onCancel = () => {
    downId = null;
  };
  const onMove = (ev: PointerEvent) => {
    if (!opts.hoverCursor || ev.pointerType !== "mouse" || !enabled()) return;
    const hit = pick(ev);
    canvas.style.cursor = hit ? "pointer" : "grab";
  };
  canvas.addEventListener("pointerdown", onDown, { passive: true });
  canvas.addEventListener("pointerup", onUp, { passive: true });
  canvas.addEventListener("pointercancel", onCancel, { passive: true });
  if (opts.hoverCursor) canvas.addEventListener("pointermove", onMove, { passive: true });
  return () => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onCancel);
    if (opts.hoverCursor) canvas.removeEventListener("pointermove", onMove);
    canvas.style.cursor = "";
  };
}

export function disposeThree(root: THREE.Object3D): void {
  const mats = new Set<THREE.Material>();
  const geos = new Set<THREE.BufferGeometry>();
  const texs = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geos.add(mesh.geometry);
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => mats.add(m));
    else if (mat) mats.add(mat);
  });
  for (const m of mats) {
    for (const value of Object.values(m)) {
      if (value && (value as THREE.Texture).isTexture) texs.add(value as THREE.Texture);
    }
    if ((m as THREE.SpriteMaterial).map) texs.add((m as THREE.SpriteMaterial).map!);
  }
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  texs.forEach((t) => t.dispose());
}

/** A tiny base class that handles common scene/camera cleanup for a game. */
export abstract class BaseGame implements GameInstance {
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  protected cleanups: (() => void)[] = [];
  protected disposed = false;

  constructor(protected ctx: GameContext) {
    ctx.onCleanup(() => {
      if (!this.disposed) this.disposeInternal();
    });
  }

  private disposeInternal(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const fn of this.cleanups.splice(0)) {
      try {
        fn();
      } catch {
        /* noop */
      }
    }
    try {
      this.onDispose();
    } catch {
      /* noop */
    }
  }

  protected onDispose(): void {}

  dispose(): void {
    this.disposeInternal();
  }

  abstract start(): void;
  abstract update(dt: number, elapsed: number): void;
}

// A couple of tiny type guards / UI helpers for game modules.
export type MissionBand = Band;
