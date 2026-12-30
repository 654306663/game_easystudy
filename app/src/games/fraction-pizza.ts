import * as THREE from "three";
import { TEMPLATES_BY_ID } from "../core/content";
import type { HintLevel, MissionDef } from "../core/types";
import { BaseGame, DEG, createGameScene, disposeThree, makeLabel } from "./kit";
import type { GameContext, GameModule } from "./kit";

/**
 * M-02 分数披萨店
 * 3–4 年级：初步认识分数、分数单位、同分母比较、同分母加减。
 * 所有比较与加减都基于同一张披萨或两张等大的披萨；不使用等值分数作为目标。
 *
 * 三关：
 *  - m02-m1「平均分一分」：自由切分（不自动吸附），按角度容差核验等分，再取 1 份。
 *  - m02-m2「比一比谁更多」：两张等大的预切披萨，按订单取份，比较同分母分数。
 *  - m02-m3「订单算一算」：在同一张预切披萨上取份、添上或吃掉，完成同分母加减。
 */

const TEMPLATE_ID = "m02";
const OBJECTIVE_ID = TEMPLATES_BY_ID[TEMPLATE_ID].objectiveId;
const PIZZA_Z = 0.35;
const BOARD_RADIUS = 1.4;
const PIZZA_RADIUS = 1.0;

// ---------------------------------------------------------------------------
// Mission and round data
// ---------------------------------------------------------------------------

export const M02_MISSIONS: MissionDef[] = [
  {
    id: "m02-m1",
    templateId: TEMPLATE_ID,
    title: "平均分一分",
    difficulty: 1,
    summary: "把披萨自由切成 2、3、4 等份，核验平均分后取出 1 份。",
    estimatedMinutes: 3,
    objectiveId: OBJECTIVE_ID,
    rounds: 3,
  },
  {
    id: "m02-m2",
    templateId: TEMPLATE_ID,
    title: "比一比谁更多",
    difficulty: 2,
    summary: "在两张同样大的披萨上取份，比较同分母分数的大小。",
    estimatedMinutes: 3,
    objectiveId: OBJECTIVE_ID,
    rounds: 3,
  },
  {
    id: "m02-m3",
    templateId: TEMPLATE_ID,
    title: "订单算一算",
    difficulty: 3,
    summary: "在同一张披萨上取份、添上或吃掉，完成同分母分数加减。",
    estimatedMinutes: 4,
    objectiveId: OBJECTIVE_ID,
    rounds: 3,
  },
];

type Side = "S" | "A" | "B";
type Phase = "cut" | "serve" | "compare" | "step1" | "step2" | "answer" | "done";

interface CutRound {
  kind: "cut";
  customer: string;
  emoji: string;
  denom: number;
}

interface CompareRound {
  kind: "compare";
  denom: number;
  left: { name: string; emoji: string; num: number };
  right: { name: string; emoji: string; num: number };
}

interface CalcRound {
  kind: "calc";
  denom: number;
  a: number;
  b: number;
  sign: "+" | "-";
  answer: { num: number; den: number };
  options: { num: number; den: number }[];
  names?: [string, string];
  emojis?: [string, string];
}

type RoundDef = CutRound | CompareRound | CalcRound;
type CompareKey = "left" | "right" | "equal";

const CUT_ROUNDS: CutRound[] = [
  { kind: "cut", customer: "小狐狸", emoji: "🦊", denom: 2 },
  { kind: "cut", customer: "小熊猫", emoji: "🐼", denom: 3 },
  { kind: "cut", customer: "小兔子", emoji: "🐰", denom: 4 },
];

const COMPARE_ROUNDS: CompareRound[] = [
  { kind: "compare", denom: 4, left: { name: "小狐狸", emoji: "🦊", num: 3 }, right: { name: "小熊猫", emoji: "🐼", num: 2 } },
  { kind: "compare", denom: 5, left: { name: "小兔子", emoji: "🐰", num: 2 }, right: { name: "小老虎", emoji: "🐯", num: 4 } },
  { kind: "compare", denom: 6, left: { name: "小狐狸", emoji: "🦊", num: 3 }, right: { name: "小熊猫", emoji: "🐼", num: 3 } },
];

const CALC_ROUNDS: CalcRound[] = [
  {
    kind: "calc",
    denom: 4,
    a: 1,
    b: 2,
    sign: "+",
    names: ["小狐狸", "小熊猫"],
    emojis: ["🦊", "🐼"],
    answer: { num: 3, den: 4 },
    options: [
      { num: 2, den: 4 },
      { num: 3, den: 4 },
      { num: 3, den: 8 },
    ],
  },
  {
    kind: "calc",
    denom: 4,
    a: 3,
    b: 1,
    sign: "-",
    answer: { num: 2, den: 4 },
    options: [
      { num: 2, den: 4 },
      { num: 3, den: 4 },
      { num: 4, den: 4 },
    ],
  },
  {
    kind: "calc",
    denom: 6,
    a: 2,
    b: 3,
    sign: "+",
    names: ["小兔子", "小老虎"],
    emojis: ["🐰", "🐯"],
    answer: { num: 5, den: 6 },
    options: [
      { num: 5, den: 6 },
      { num: 5, den: 12 },
      { num: 6, den: 6 },
    ],
  },
];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const normDeg = (deg: number): number => ((deg % 360) + 360) % 360;
const angDist = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const fracWords = (num: number, den: number): string => `${den}分之${num}`;
const fracText = (num: number, den: number): string => `${num}/${den}`;
const fracHtml = (num: number, den: number, big = false): string =>
  `<span class="m02-frac${big ? " big" : ""}" role="img" aria-label="${fracWords(num, den)}"><span class="m02-num">${num}</span><span class="m02-den">${den}</span></span>`;

const compareKey = (l: number, r: number): CompareKey => (l > r ? "left" : l < r ? "right" : "equal");

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { cast?: boolean; receive?: boolean; ry?: number; rx?: number; rz?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.rz) mesh.rotation.z = opts.rz;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? false;
  parent.add(mesh);
  return mesh;
}

/** Wooden board under a pizza; optionally a real protractor ring with degree labels. */
function makeBoardTexture(protractor: boolean): THREE.CanvasTexture {
  const S = 768;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  const cx = S / 2;
  const cy = S / 2;
  const R = S * 0.5;
  // Warm wood base
  ctx.fillStyle = "#C89258";
  ctx.fillRect(0, 0, S, S);
  const grad = ctx.createRadialGradient(cx * 0.82, cy * 0.72, R * 0.08, cx, cy, R);
  grad.addColorStop(0, "#E7BC85");
  grad.addColorStop(0.62, "#D5A066");
  grad.addColorStop(1, "#B47C47");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  // Wood rings
  for (let i = 1; i <= 7; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy, (R * i) / 8, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(108, 64, 28, ${0.07 + (i % 2) * 0.035})`;
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, R - 9, 0, Math.PI * 2);
  ctx.strokeStyle = "#7E522B";
  ctx.lineWidth = 18;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, R - 25, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 239, 204, 0.28)";
  ctx.lineWidth = 4;
  ctx.stroke();

  if (protractor) {
    // Logical angle convention: 0° points to the LEFT (9 o'clock) where the
    // ring of the wooden board is never hidden by the pizza or the bottom
    // panel; 90° is the back, 180° the right, 270° the front. The gold "起点"
    // badge therefore stays visible on desktop and portrait phones.
    // CylinderGeometry theta = 270° − logical angle.
    const at = (deg: number, frac: number): [number, number] => {
      const a = deg * DEG;
      return [cx - Math.cos(a) * R * frac, cy - Math.sin(a) * R * frac];
    };
    for (let deg = 0; deg < 360; deg += 15) {
      const major = deg % 45 === 0;
      const [x1, y1] = at(deg, major ? 0.81 : 0.86);
      const [x2, y2] = at(deg, 0.955);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = deg === 0 ? "#9A631B" : major ? "rgba(92, 55, 24, 0.85)" : "rgba(92, 55, 24, 0.55)";
      ctx.lineWidth = major ? 7 : 4;
      ctx.lineCap = "round";
      ctx.stroke();
      if (deg === 0) {
        // "起点" badge
        const [lx, ly] = at(0, 0.855);
        ctx.save();
        ctx.translate(lx, ly);
        ctx.fillStyle = "#8F5E16";
        const w = 104;
        const h = 44;
        const r = 22;
        ctx.beginPath();
        ctx.moveTo(-w / 2 + r, -h / 2);
        ctx.lineTo(w / 2 - r, -h / 2);
        ctx.arc(w / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(-w / 2 + r, h / 2);
        ctx.arc(-w / 2 + r, 0, r, Math.PI / 2, (Math.PI * 3) / 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#FFF7E2";
        ctx.font = '800 27px "PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("起点", 0, 1);
        ctx.restore();
      } else if (deg === 90 || deg === 180 || deg === 270) {
        const [lx, ly] = at(deg, 0.855);
        ctx.save();
        ctx.translate(lx, ly);
        ctx.fillStyle = "#5B3A1B";
        ctx.font = '800 30px "PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${deg}°`, 0, 0);
        ctx.restore();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------
// The game
// ---------------------------------------------------------------------------

export class FractionPizzaGame extends BaseGame {
  private rounds: RoundDef[] = CUT_ROUNDS;
  private roundIdx = 0;
  private phase: Phase = "cut";
  private cuts: number[] = [];
  private selection: Record<Side, Set<number>> = { S: new Set(), A: new Set(), B: new Set() };
  private step1Selected = new Set<number>();
  private roundErrors = 0;
  private tags = new Set<string>();
  private inlineText = "";
  private inlineTone: "info" | "good" | "bad" = "info";
  private wrongPick: string | null = null;
  private correctPick: string | null = null;
  private locked = false;
  private finished = false;
  private hintGuideLevel = 0;
  private pendingTimer = 0;
  private knifeAngle = 25;
  private dragging = false;
  private dragPointer: number | null = null;
  private dragMoved = false;
  private downX = 0;
  private downY = 0;

  private dyn: THREE.Group | null = null;
  private knife!: THREE.Group;
  private aimLine: THREE.Group | null = null;
  private guideGroup: THREE.Group | null = null;
  private sliceGroups: { side: Side; index: number; group: THREE.Group; baseY: number; highlight: THREE.Mesh; glow: THREE.Mesh }[] = [];
  private pizzaTopY = 0.9;
  private started = false;

  private short = false;
  private compact = false;
  private layout = { single: 2.0, pair: 1.42, gap: 1.18, labelH: 0.68 };

  private readonly canvas: HTMLCanvasElement;
  private readonly raycaster = new THREE.Raycaster();
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9);
  private readonly hitPoint = new THREE.Vector3();

  constructor(ctx: GameContext, rounds: RoundDef[] = CUT_ROUNDS) {
    super(ctx);
    this.rounds = rounds;
    const { scene, camera, keyLight } = createGameScene(ctx.stage, {
      cameraPos: [0, 5.8, 10.2],
      lookAt: [0, -0.8, 0.5],
      fov: 40,
      skyTop: "#F6DFB8",
      skyBottom: "#F2D6AE",
      fog: false,
    });
    this.scene = scene;
    this.camera = camera;
    this.canvas = ctx.stage.canvas;
    keyLight.position.set(-5.5, 10.5, 8.5);
    keyLight.target.position.set(0, 0.2, 0);
    keyLight.intensity = 2.15;
    this.camera.aspect = ctx.stage.width / Math.max(1, ctx.stage.height);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  start(): void {
    this.started = true;
    this.buildKitchen();
    this.buildKnife();
    this.updateCameraLayout(this.ctx.stage.width, this.ctx.stage.height);
    this.bindPointer();
    this.setupRound();
    this.ctx.onCleanup(() => {
      window.clearTimeout(this.pendingTimer);
      this.canvas.removeEventListener("pointerdown", this.onPointerDown);
      this.canvas.removeEventListener("pointermove", this.onPointerMove);
      this.canvas.removeEventListener("pointerup", this.onPointerUp);
      this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
      this.canvas.style.cursor = "";
    });
  }

  protected onDispose(): void {
    window.clearTimeout(this.pendingTimer);
    this.canvas.style.cursor = "";
    disposeThree(this.scene);
  }

  update(dt: number, elapsed: number): void {
    if (this.knife.visible) {
      const bob = Math.sin(elapsed * 2.2) * 0.02 * this.layout.single;
      this.knife.position.y = 0.14 + 0.4 * this.layout.single + bob;
    }
  }

  onResize(): void {
    if (!this.started) return;
    this.updateCameraLayout(this.ctx.stage.width, this.ctx.stage.height);
    this.buildRoundVisuals();
    this.renderPanel();
  }

  private get currentRound(): RoundDef | undefined {
    return this.rounds[this.roundIdx];
  }

  private updateCameraLayout(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    this.short = height <= 540 && aspect > 1.15;
    this.compact = !this.short && aspect < 0.85;
    this.camera.aspect = aspect;
    if (this.short) {
      this.camera.fov = 38;
      this.camera.position.set(0, 7.4, 13.8);
      this.camera.lookAt(0, -2.2, 0.85);
      this.layout = { single: 1.8, pair: 1.6, gap: 1.16, labelH: 0.92 };
    } else if (this.compact) {
      this.camera.fov = 44;
      this.camera.position.set(0, 7.2, 12.0);
      this.camera.lookAt(0, -2.1, 0.85);
      const narrow = aspect < 0.62;
      this.layout = { single: 1.5, pair: narrow ? 0.86 : 1.08, gap: 1.18, labelH: 0.72 };
    } else {
      this.camera.fov = 40;
      this.camera.position.set(0, 5.8, 10.2);
      this.camera.lookAt(0, -0.8, 0.5);
      this.layout = { single: 2.0, pair: 1.42, gap: 1.18, labelH: 0.68 };
    }
    this.camera.updateProjectionMatrix();
  }

  private setupRound(): void {
    window.clearTimeout(this.pendingTimer);
    const round = this.currentRound;
    if (!round) return;
    this.phase = round.kind === "cut" ? "cut" : round.kind === "compare" ? "compare" : "step1";
    this.cuts = [];
    this.selection = { S: new Set(), A: new Set(), B: new Set() };
    this.step1Selected = new Set();
    this.roundErrors = 0;
    this.tags = new Set();
    this.inlineText = "";
    this.inlineTone = "info";
    if (round.kind === "compare") {
      this.inlineText = "先按订单把左边的份数和右边的份数都取好，再比较。";
    }
    this.wrongPick = null;
    this.correctPick = null;
    this.locked = false;
    this.finished = false;
    this.hintGuideLevel = 0;
    this.knifeAngle = 25;
    this.buildRoundVisuals();
    this.renderPanel();
  }

  // -------------------------------------------------------------------------
  // Static pizzeria kitchen
  // -------------------------------------------------------------------------

  private std(color: string, roughness = 0.86, metalness = 0): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  private buildKitchen(): void {
    const g = new THREE.Group();
    g.name = "pizzeria";
    this.scene.add(g);
    const wall = this.std("#F3E2C6", 1);
    const woodTop = this.std("#DCA96C", 0.74);
    const woodMid = this.std("#C68B54", 0.8);
    const woodDark = this.std("#A66F40", 0.84);
    const cream = this.std("#FFF4DE", 0.9);
    const terracotta = this.std("#C9784C", 0.9);

    // Wall, wainscot and floor
    const back = new THREE.Mesh(new THREE.PlaneGeometry(22, 10), wall);
    back.position.set(0, 2.2, -4.2);
    back.receiveShadow = true;
    g.add(back);
    addBox(g, 22, 1.7, 0.14, woodMid, 0, -0.55, -4.1, { cast: false, receive: true });
    addBox(g, 22, 0.12, 0.22, woodTop, 0, 0.34, -4.06, { cast: false, receive: true });
    // Soft wall panel accents
    for (const x of [-6.5, -2.4, 2.4, 6.5]) {
      addBox(g, 0.07, 1.5, 0.06, woodDark, x, -0.56, -4.02, { cast: false });
    }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 16), this.std("#8D5E3C", 0.95));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -1.42, -0.6);
    floor.receiveShadow = true;
    g.add(floor);

    // Counter
    addBox(g, 15, 0.26, 5.0, woodTop, 0, -0.13, -0.35, { receive: true });
    addBox(g, 14.4, 1.16, 4.5, woodDark, 0, -0.84, -0.6, { receive: true });
    for (let i = -6; i <= 6; i++) {
      addBox(g, 0.09, 1.0, 0.07, woodMid, i * 1.05, -0.84, 1.67, { cast: false, receive: true });
    }
    addBox(g, 15, 0.16, 0.16, woodMid, 0, 0.04, 2.08, { receive: true });
    // Back splash lip
    addBox(g, 14.6, 0.2, 0.16, woodTop, 0, 0.09, -2.76, { cast: false, receive: true });

    // Chalkboard menu on the back wall
    addBox(g, 3.7, 1.5, 0.12, this.std("#1C4742", 0.92), 0, 0.98, -4.04, { cast: false });
    addBox(g, 3.98, 0.12, 0.18, woodMid, 0, 1.79, -4.0, { cast: false });
    addBox(g, 3.98, 0.12, 0.18, woodMid, 0, 0.17, -4.0, { cast: false });
    addBox(g, 0.12, 1.72, 0.18, woodMid, -1.93, 0.98, -4.0, { cast: false });
    addBox(g, 0.12, 1.72, 0.18, woodMid, 1.93, 0.98, -4.0, { cast: false });
    const title = makeLabel("星芽披萨店", {
      bg: null,
      color: "#FBE8B4",
      height: 0.4,
      fontPx: 88,
      fontWeight: 800,
      paddingX: 8,
      paddingY: 4,
    });
    title.position.set(0, 1.33, -3.95);
    g.add(title);
    const subtitle = makeLabel("今日订单 · 动手做披萨", {
      bg: null,
      color: "#C9E1D2",
      height: 0.22,
      fontPx: 52,
      fontWeight: 600,
      paddingX: 8,
      paddingY: 4,
    });
    subtitle.position.set(0, 0.78, -3.95);
    g.add(subtitle);
    addBox(g, 2.25, 0.02, 0.02, this.std("#D7C79A", 0.9), 0, 1.04, -3.955, { cast: false });

    // Brick oven (left background)
    const ovenX = -5.35;
    const ovenZ = -3.36;
    addBox(g, 3.05, 2.5, 1.2, terracotta, ovenX, 1.24, ovenZ, { receive: true });
    addBox(g, 3.22, 0.18, 1.34, this.std("#A8613B", 0.9), ovenX, 2.47, ovenZ, { cast: false });
    addBox(g, 3.2, 0.35, 1.25, this.std("#8E5A3B", 0.88), ovenX, 0.16, ovenZ, { receive: true });
    const archShape = new THREE.Shape();
    archShape.moveTo(-0.88, 0);
    archShape.lineTo(-0.88, 0.86);
    archShape.absarc(0, 0.86, 0.88, Math.PI, 0, true);
    archShape.lineTo(0.88, 0);
    archShape.closePath();
    const mouth = new THREE.Mesh(new THREE.ShapeGeometry(archShape, 24), new THREE.MeshBasicMaterial({ color: 0x38231a }));
    mouth.position.set(ovenX, 0.58, ovenZ + 0.61);
    g.add(mouth);
    const ember = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 24),
      new THREE.MeshBasicMaterial({ color: 0xf29545, transparent: true, opacity: 0.8 }),
    );
    ember.position.set(ovenX, 0.86, ovenZ + 0.615);
    ember.scale.set(1.05, 0.36, 1);
    g.add(ember);
    const fireLight = new THREE.PointLight(0xffa85c, 9, 5.5, 2);
    fireLight.position.set(ovenX, 1.05, ovenZ + 1.15);
    g.add(fireLight);
    // Bricks hint on oven front corners
    for (let i = 0; i < 4; i++) {
      addBox(g, 0.28, 0.13, 0.05, this.std("#B56A44", 0.92), ovenX - 1.32 + (i % 2) * 0.3, 0.75 + i * 0.46, ovenZ + 0.62, { cast: false });
    }

    // Wall shelves with jars (right background)
    const shelfX = 5.15;
    for (const y of [1.05, 1.72]) {
      addBox(g, 2.7, 0.09, 0.48, woodTop, shelfX, y, -3.9, { cast: false });
    }
    const jarColors = ["#E9D5A6", "#D8875A", "#8FB56E", "#F3E3BC", "#B7D3C2", "#E8B04A"];
    for (let i = 0; i < 6; i++) {
      const row = i < 3 ? 1.05 : 1.72;
      const jx = shelfX - 0.92 + (i % 3) * 0.9;
      const h = 0.34 + ((i * 7) % 3) * 0.06;
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, h, 12), this.std(jarColors[i], 0.6));
      jar.position.set(jx, row + 0.05 + h / 2, -3.88);
      jar.castShadow = false;
      g.add(jar);
      addBox(g, 0.3, 0.05, 0.3, woodDark, jx, row + 0.09 + h, -3.88, { cast: false });
    }
    // Hanging herbs / utensils
    for (let i = 0; i < 3; i++) {
      const ux = 3.35 + i * 0.34;
      addBox(g, 0.035, 0.8, 0.035, this.std("#7D6248", 0.6), ux, 1.35, -4.0, { cast: false });
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), this.std("#B0A18B", 0.45, 0.35));
      tip.position.set(ux, 0.9, -4.0);
      tip.scale.set(1.0, 0.9, 0.35);
      g.add(tip);
    }

    // Pendant lamps (warm)
    for (const lx of [-3.5, 3.5]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 3.2, 6), this.std("#3A2B20", 0.8));
      cord.position.set(lx, 3.55, -1.15);
      g.add(cord);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.46, 0.38, 18, 1, true),
        new THREE.MeshStandardMaterial({ color: "#1F4F4A", roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide }),
      );
      shade.position.set(lx, 1.92, -1.15);
      g.add(shade);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 14, 10),
        new THREE.MeshBasicMaterial({ color: "#FFE2A0" }),
      );
      bulb.position.set(lx, 1.78, -1.15);
      g.add(bulb);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10), this.std("#9B6B3F", 0.5, 0.2));
      cap.position.set(lx, 2.15, -1.15);
      g.add(cap);
      const light = new THREE.PointLight(0xffc57d, 10, 7.5, 2);
      light.position.set(lx, 1.62, -1.05);
      g.add(light);
    }

    // Counter props: basil pots at both edges, plate stack, tomatoes, rolling pin
    for (const px of [-5.9, 5.95]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.36, 14), terracotta);
      pot.position.set(px, 0.18, 0.25);
      pot.castShadow = true;
      g.add(pot);
      for (let i = 0; i < 5; i++) {
        const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2 - i * 0.02, 1), this.std(i % 2 ? "#4E8C5B" : "#6FA96F", 0.9));
        leaf.position.set(px + Math.cos(i * 2.4) * 0.17, 0.46 + i * 0.09, 0.25 + Math.sin(i * 2.4) * 0.14);
        leaf.scale.set(1.15, 0.8, 0.95);
        leaf.castShadow = true;
        g.add(leaf);
      }
    }
    for (let i = 0; i < 5; i++) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.42 - i * 0.012, 0.36, 0.045, 24), cream);
      plate.position.set(5.35, 0.03 + i * 0.05, 0.95);
      plate.castShadow = true;
      g.add(plate);
    }
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.24, 18), this.std("#EFE2C8", 0.5));
    bowl.position.set(-4.3, 0.14, 1.0);
    bowl.castShadow = true;
    g.add(bowl);
    for (let i = 0; i < 5; i++) {
      const tomato = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), this.std(i % 2 ? "#D9583C" : "#E56B48", 0.55));
      tomato.position.set(-4.3 + Math.cos(i * 1.9) * 0.15, 0.3 + (i % 2) * 0.07, 1.0 + Math.sin(i * 1.9) * 0.13);
      tomato.castShadow = true;
      g.add(tomato);
    }
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.9, 12), woodTop);
    pin.rotation.z = Math.PI / 2;
    pin.rotation.y = 0.35;
    pin.position.set(3.95, 0.1, 1.05);
    pin.castShadow = true;
    g.add(pin);

    // Warm floor spot under the prep area
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3), this.std("#B8553F", 0.95));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, -1.41, 0.5);
    rug.receiveShadow = true;
    g.add(rug);
  }

  private buildKnife(): void {
    const knife = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: "#DDE2E4", roughness: 0.28, metalness: 0.72 });
    const handleMat = this.std("#6B4226", 0.62);
    const gold = this.std("#E8B04A", 0.4, 0.4);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.32, 0.74), steel);
    blade.position.set(0, 0.16, -0.13);
    blade.castShadow = true;
    knife.add(blade);
    // tip
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 4), steel);
    tip.rotation.x = -Math.PI / 2;
    tip.position.set(0, 0.16, -0.56);
    tip.castShadow = true;
    knife.add(tip);
    const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.36, 0.09), gold);
    bolster.position.set(0, 0.18, 0.26);
    bolster.castShadow = true;
    knife.add(bolster);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.42, 12), handleMat);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, 0.19, 0.52);
    handle.castShadow = true;
    knife.add(handle);
    const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), gold);
    rivet.position.set(0, 0.265, 0.52);
    knife.add(rivet);
    knife.visible = false;
    this.scene.add(knife);
    this.knife = knife;
  }

  // -------------------------------------------------------------------------
  // Round visuals
  // -------------------------------------------------------------------------

  private buildRoundVisuals(): void {
    if (this.dyn) {
      this.scene.remove(this.dyn);
      disposeThree(this.dyn);
      this.dyn = null;
    }
    this.sliceGroups = [];
    this.aimLine = null;
    this.guideGroup = null;
    const round = this.currentRound;
    if (!round) return;
    const dyn = new THREE.Group();
    this.scene.add(dyn);
    this.dyn = dyn;
    const s = round.kind === "compare" ? this.layout.pair : this.layout.single;
    this.pizzaTopY = 0.12 + 0.28 * s;
    this.aimPlane.constant = -this.pizzaTopY;

    // Cutting guides (ideal positions) shown only when a hint asks for them.
    if (round.kind === "cut" && this.phase === "cut") {
      const guides = new THREE.Group();
      const guideMat = new THREE.MeshBasicMaterial({ color: 0xf2b64d, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false });
      for (let i = 1; i < round.denom; i++) {
        const line = this.makeDashedLine(s, i === 1 ? 1.26 : 1.22, 0.025 * s, 0.1 * s, guideMat);
        line.rotation.y = (270 - (i * 360) / round.denom) * DEG;
        guides.add(line);
      }
      guides.position.set(0, 0.14 + 0.37 * s, PIZZA_Z);
      guides.visible = this.hintGuideLevel >= 2;
      dyn.add(guides);
      this.guideGroup = guides;
    }

    if (round.kind === "cut") {
      const protractor = this.phase === "cut";
      const intervals =
        this.cuts.length === 0
          ? [{ start: 0, end: 360 }]
          : (() => {
              const bounds = [0, ...this.cuts.slice().sort((a, b) => a - b)];
              return bounds.map((b, i) => ({ start: b, end: i + 1 < bounds.length ? bounds[i + 1] : 360 }));
            })();
      this.addPizzaSide(dyn, "S", 0, PIZZA_Z, s, intervals, {
        protractor,
        top: round.customer,
        bottom: `1/${round.denom}`,
        bg: "#FFF7E4",
        border: "#E4B45B",
        // Keep the centre-back "起点" badge and gold reference line visible.
        labelX: 0.82 * s,
      });
      if (this.phase === "cut") {
        // Reference cut at 0° (left side of the board), visible as a gold line and knob.
        const refMat = new THREE.MeshBasicMaterial({ color: 0xd59a28, toneMapped: false });
        const ref = addBox(dyn, 0.028 * s, 0.03 * s, 1.02 * s, refMat, -0.52 * s, 0.14 + 0.36 * s, PIZZA_Z, { cast: false, ry: Math.PI / 2 });
        void ref;
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s, 12, 10), new THREE.MeshBasicMaterial({ color: 0xe8b04a }));
        knob.position.set(-1.06 * s, 0.14 + 0.37 * s, PIZZA_Z);
        dyn.add(knob);
        // Aim line follows the knife angle.
        const aimMat = new THREE.MeshBasicMaterial({ color: 0xffdf8a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
        const aim = this.makeDashedLine(s, 1.3, 0.028 * s, 0.09 * s, aimMat);
        aim.position.set(0, 0.14 + 0.39 * s, PIZZA_Z);
        aim.rotation.y = (270 - this.knifeAngle) * DEG;
        dyn.add(aim);
        this.aimLine = aim;
      }
    } else if (round.kind === "compare") {
      const x = this.layout.gap * s;
      this.addPizzaSide(dyn, "A", -x, PIZZA_Z, s, this.evenIntervals(round.denom), {
        protractor: false,
        top: round.left.name,
        bottom: fracText(round.left.num, round.denom),
        bg: "#FFF7E4",
        border: "#E4B45B",
      });
      this.addPizzaSide(dyn, "B", x, PIZZA_Z, s, this.evenIntervals(round.denom), {
        protractor: false,
        top: round.right.name,
        bottom: fracText(round.right.num, round.denom),
        bg: "#EDF6FB",
        border: "#8DBDD9",
      });
      const labelY = this.labelY(s);
      const labelZ = PIZZA_Z - s * 0.15;
      const same = makeLabel("同样大", {
        bg: "#FBF1D9",
        color: "#725317",
        borderColor: "#E8B04A",
        borderWidth: 3,
        height: this.short ? 0.44 : this.compact ? 0.36 : 0.4,
        paddingX: 22,
        paddingY: 12,
        radius: 24,
        fontPx: 58,
        fontWeight: 800,
      });
      same.position.set(0, labelY, labelZ);
      same.renderOrder = 4;
      dyn.add(same);
    } else {
      const expr = `${round.a}/${round.denom} ${round.sign === "+" ? "+" : "−"} ${round.b}/${round.denom} = ?`;
      this.addPizzaSide(dyn, "S", 0, PIZZA_Z, s, this.evenIntervals(round.denom), {
        protractor: false,
        top: "订单",
        bottom: expr,
        bg: "#FFF7E4",
        border: "#E4B45B",
      });
    }

    this.syncSelection();
    this.updateKnifeTransform();
    this.updateCursor();
  }

  private evenIntervals(denom: number): { start: number; end: number }[] {
    return Array.from({ length: denom }, (_, i) => ({ start: (i * 360) / denom, end: ((i + 1) * 360) / denom }));
  }

  private labelY(s: number): number {
    return 0.35 + s * (this.short ? 0.5 : 0.55);
  }

  private addPizzaSide(
    dyn: THREE.Group,
    side: Side,
    x: number,
    z: number,
    s: number,
    intervals: { start: number; end: number }[],
    label: { protractor: boolean; top: string; bottom: string; bg: string; border: string; labelX?: number },
  ): void {
    // Wooden board
    const boardTex = makeBoardTexture(label.protractor);
    const board = new THREE.Mesh(
      new THREE.CircleGeometry(BOARD_RADIUS * s, 64),
      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.82, metalness: 0 }),
    );
    board.rotation.x = -Math.PI / 2;
    board.position.set(x, 0.02, z);
    board.receiveShadow = true;
    dyn.add(board);

    const pizza = new THREE.Group();
    pizza.position.set(x, 0.12, z);
    pizza.scale.setScalar(s);
    dyn.add(pizza);

    const crustMat = this.std("#D99A54", 0.78);
    const cheeseMat = this.std("#F6CE73", 0.66);
    const rimMat = this.std("#C57E3C", 0.82);
    const pepMat = this.std("#D6583B", 0.62);
    const basilMat = this.std("#528D5D", 0.84);
    const cornMat = this.std("#F4D56C", 0.7);
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffe59a, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc93c, transparent: true, opacity: 1, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const gapDeg = intervals.length > 1 ? 2.4 : 0;
    const wallGeo = new THREE.BoxGeometry(0.035, 0.17, PIZZA_RADIUS * 1.98);

    intervals.forEach((iv, idx) => {
      const slice = new THREE.Group();
      slice.userData.side = side;
      slice.userData.sliceIndex = idx;
      const startDeg = iv.start + gapDeg / 2;
      const lenDeg = Math.max(0.8, iv.end - iv.start - gapDeg);
      // CylinderGeometry theta runs from +Z toward +X. Logical angle a maps to
      // theta = 270° − a, so logical intervals flip and rotate into theta space.
      const start = (270 - (iv.end - gapDeg / 2)) * DEG;
      const len = lenDeg * DEG;
      const segments = Math.max(4, Math.min(18, Math.round(lenDeg / 9)));

      const crust = new THREE.Mesh(new THREE.CylinderGeometry(PIZZA_RADIUS, PIZZA_RADIUS * 1.02, 0.17, segments, 1, false, start, len), crustMat);
      crust.position.y = 0.085;
      crust.castShadow = true;
      crust.receiveShadow = true;
      slice.add(crust);

      // Close the two radial cut faces so each wedge reads as a solid slice.
      if (intervals.length > 1) {
        for (const wallAng of [start, start + len]) {
          const wall = new THREE.Mesh(wallGeo, crustMat);
          wall.position.set(Math.sin(wallAng) * PIZZA_RADIUS * 0.5, 0.085, Math.cos(wallAng) * PIZZA_RADIUS * 0.5);
          wall.rotation.y = wallAng;
          wall.castShadow = true;
          wall.receiveShadow = true;
          slice.add(wall);
        }
      }

      const rim = new THREE.Mesh(new THREE.CylinderGeometry(PIZZA_RADIUS * 0.955, PIZZA_RADIUS * 0.955, 0.05, segments, 1, false, start + 0.007, Math.max(0.01, len - 0.014)), rimMat);
      rim.position.y = 0.185;
      rim.receiveShadow = true;
      slice.add(rim);

      const cheese = new THREE.Mesh(new THREE.CylinderGeometry(PIZZA_RADIUS * 0.9, PIZZA_RADIUS * 0.9, 0.075, segments, 1, false, start + 0.012, Math.max(0.01, len - 0.024)), cheeseMat);
      cheese.position.y = 0.202;
      cheese.receiveShadow = true;
      slice.add(cheese);

      // Toppings, deterministic per slice. A full pizza gets more than a small wedge.
      const count = Math.max(1, Math.min(lenDeg > 300 ? 13 : 5, Math.round(lenDeg / 28)));
      for (let k = 0; k < count; k++) {
        const frac = (k + 0.5) / count;
        const angDeg = iv.start + gapDeg / 2 + lenDeg * (0.14 + 0.72 * frac) + (((k * 37 + idx * 53) % 11) - 5) * 1.1;
        const ang = (270 - angDeg) * DEG;
        const rad = 0.36 + 0.42 * ((((k * 0.618 + idx * 0.37 + 0.19) % 1) + 1) % 1);
        const px = Math.sin(ang) * rad;
        const pz = Math.cos(ang) * rad;
        const kind = k % 3;
        if (kind === 0) {
          const pep = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.035, 14), pepMat);
          pep.position.set(px, 0.258, pz);
          pep.castShadow = false;
          slice.add(pep);
        } else if (kind === 1) {
          const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), basilMat);
          leaf.position.set(px, 0.262, pz);
          leaf.scale.set(1.35, 0.38, 0.8);
          leaf.rotation.y = (k * 1.3 + idx) % 3;
          slice.add(leaf);
        } else {
          const corn = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), cornMat);
          corn.position.set(px, 0.255, pz);
          corn.castShadow = false;
          slice.add(corn);
        }
      }

      const highlight = new THREE.Mesh(
        new THREE.CylinderGeometry(PIZZA_RADIUS * 1.01, PIZZA_RADIUS * 1.01, 0.02, Math.max(6, segments), 1, false, start + 0.005, Math.max(0.01, len - 0.01)),
        highlightMat,
      );
      highlight.position.y = 0.31;
      highlight.visible = false;
      highlight.renderOrder = 3;
      slice.add(highlight);

      // A bright honey-gold ring hugging the crust edge of selected slices.
      // RingGeometry uses its own polar angle; after rotateX(-90°) its world
      // angle φ maps to CylinderGeometry theta as φ = 90° − θ, so the ring
      // span is [90° − (start+len), 90° − start].
      const glow = new THREE.Mesh(
        new THREE.RingGeometry(
          PIZZA_RADIUS * 0.94,
          PIZZA_RADIUS * 1.055,
          Math.max(8, segments),
          1,
          Math.PI / 2 - (start + len) + 0.008,
          Math.max(0.01, len - 0.016),
        ),
        glowMat,
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.35;
      glow.visible = false;
      glow.renderOrder = 4;
      slice.add(glow);

      pizza.add(slice);
      this.sliceGroups.push({ side, index: idx, group: slice, baseY: 0, highlight, glow });
    });

    // Floating two-line label above the pizza.
    const lab = makeLabel(`${label.top}\n${label.bottom}`, {
      bg: label.bg,
      color: "#3E2E12",
      borderColor: label.border,
      borderWidth: 4,
      height: this.layout.labelH,
      paddingX: 26,
      paddingY: 16,
      radius: 26,
      fontPx: 62,
      fontWeight: 800,
    });
    lab.position.set(x + (label.labelX ?? 0), this.labelY(s), z - s * 0.15);
    lab.renderOrder = 3;
    dyn.add(lab);
  }

  /** Dashed radial guide line along +Z, pivoting at the origin. */
  private makeDashedLine(s: number, lengthUnits: number, thickness: number, dash: number, material: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const total = lengthUnits * s;
    const dashLen = dash * s * 1.15;
    const gapLen = dash * s * 0.95;
    let start = 0.1 * s;
    while (start < total) {
      const len = Math.min(dashLen, total - start);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(thickness, thickness, len), material);
      mesh.position.z = start + len / 2;
      g.add(mesh);
      start += dashLen + gapLen;
    }
    return g;
  }

  private syncSelection(): void {
    for (const ref of this.sliceGroups) {
      const selected = this.selection[ref.side].has(ref.index);
      ref.group.position.y = ref.baseY + (selected ? 0.13 : 0);
      ref.highlight.visible = selected;
      ref.glow.visible = selected;
    }
  }

  private updateKnifeTransform(): void {
    const round = this.currentRound;
    const cutting = Boolean(round && round.kind === "cut" && this.phase === "cut" && !this.locked && !this.finished);
    this.knife.visible = cutting;
    if (this.aimLine) this.aimLine.visible = cutting;
    if (!cutting) return;
    const s = this.layout.single;
    const a = this.knifeAngle * DEG;
    const dirX = -Math.cos(a);
    const dirZ = -Math.sin(a);
    this.knife.position.set(dirX * 0.62 * s, 0.14 + 0.4 * s, PIZZA_Z + dirZ * 0.62 * s);
    this.knife.rotation.y = (270 - this.knifeAngle) * DEG;
    this.knife.scale.setScalar(s);
    if (this.aimLine) {
      this.aimLine.position.set(0, 0.14 + 0.39 * s, PIZZA_Z);
      this.aimLine.rotation.y = (270 - this.knifeAngle) * DEG;
    }
  }

  private updateGuides(): void {
    if (this.guideGroup) {
      const round = this.currentRound;
      this.guideGroup.visible = Boolean(round && round.kind === "cut" && this.phase === "cut" && this.hintGuideLevel >= 2);
    }
  }

  private updateCursor(): void {
    if (!this.started) return;
    const round = this.currentRound;
    if (!round || this.finished) {
      this.canvas.style.cursor = "";
      return;
    }
    if (round.kind === "cut" && this.phase === "cut" && !this.locked) this.canvas.style.cursor = "crosshair";
    else this.canvas.style.cursor = this.locked ? "default" : "pointer";
  }

  // -------------------------------------------------------------------------
  // 3D pointer interaction: aim / drag the knife, tap slices
  // -------------------------------------------------------------------------

  private bindPointer(): void {
    this.canvas.addEventListener("pointerdown", this.onPointerDown, { passive: true });
    this.canvas.addEventListener("pointermove", this.onPointerMove, { passive: true });
    this.canvas.addEventListener("pointerup", this.onPointerUp, { passive: true });
    this.canvas.addEventListener("pointercancel", this.onPointerCancel, { passive: true });
  }

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (!this.started || this.locked || this.finished) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    const round = this.currentRound;
    if (!round) return;
    this.dragPointer = ev.pointerId;
    this.downX = ev.clientX;
    this.downY = ev.clientY;
    this.dragMoved = false;
    if (round.kind === "cut" && this.phase === "cut") {
      this.dragging = true;
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {
        /* not supported everywhere */
      }
      this.aimFromEvent(ev);
      this.updateCursor();
    }
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    if (this.dragPointer !== ev.pointerId) return;
    if (Math.hypot(ev.clientX - this.downX, ev.clientY - this.downY) > 6) this.dragMoved = true;
    if (this.dragging) this.aimFromEvent(ev);
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    if (this.dragPointer !== ev.pointerId) return;
    this.dragPointer = null;
    const wasDragging = this.dragging;
    this.dragging = false;
    try {
      this.canvas.releasePointerCapture(ev.pointerId);
    } catch {
      /* noop */
    }
    if (wasDragging || this.dragMoved || this.locked || this.finished) return;
    const round = this.currentRound;
    if (!round || (round.kind === "cut" && this.phase === "cut")) return;
    this.pickSlice(ev);
  };

  private readonly onPointerCancel = (ev: PointerEvent): void => {
    if (this.dragPointer === ev.pointerId) {
      this.dragPointer = null;
      this.dragging = false;
      this.dragMoved = false;
    }
  };

  private aimFromEvent(ev: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndc = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.aimPlane, this.hitPoint)) return;
    const dx = this.hitPoint.x;
    const dz = this.hitPoint.z - PIZZA_Z;
    if (Math.hypot(dx, dz) < 0.02) return;
    const angle = Math.atan2(-dz, -dx) / DEG;
    this.setKnifeAngle(angle);
  }

  private pickSlice(ev: PointerEvent): void {
    if (!this.sliceGroups.length) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndc = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.sliceGroups.map((s) => s.group), true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && typeof obj.userData.sliceIndex !== "number") obj = obj.parent;
      if (!obj) continue;
      const side = obj.userData.side as Side | undefined;
      const index = obj.userData.sliceIndex as number;
      if (side && typeof index === "number") {
        this.handleSliceTap(side, index);
        return;
      }
    }
  }

  private setKnifeAngle(deg: number): void {
    this.knifeAngle = normDeg(deg);
    this.updateKnifeTransform();
    const el = this.ctx.root.querySelector<HTMLElement>(".m02-angle-num");
    if (el) el.textContent = `${Math.round(this.knifeAngle)}°`;
  }

  // -------------------------------------------------------------------------
  // Game logic
  // -------------------------------------------------------------------------

  private inline(text: string, tone: "info" | "good" | "bad" = "info"): void {
    this.inlineText = text;
    this.inlineTone = tone;
  }

  private performCut(): void {
    const round = this.currentRound;
    if (!round || round.kind !== "cut" || this.phase !== "cut" || this.locked || this.finished) return;
    const denom = round.denom;
    if (this.cuts.length >= denom - 1) {
      this.inline(`已经切了 ${denom - 1} 刀。看看是否平均；如果不平均，点“重切”调整刀位。`, "info");
      this.renderPanel();
      return;
    }
    const angle = normDeg(this.knifeAngle);
    if (angle < 5 || angle > 355 || this.cuts.some((c) => angDist(c, angle) < 5)) {
      this.inline("这里已经有刀口了（或离金色起始线太近），把刀转到新的位置再切。", "bad");
      this.ctx.sfx("retry");
      this.renderPanel();
      return;
    }
    this.cuts.push(angle);
    this.cuts.sort((a, b) => a - b);
    this.ctx.sfx("pop");
    this.hintGuideLevel = 0;
    this.buildRoundVisuals();

    if (this.cuts.length < denom - 1) {
      this.inline(`切好第 ${this.cuts.length} 刀。还要再切 ${denom - 1 - this.cuts.length} 刀，才能分成 ${denom} 块。`, "info");
      this.renderPanel();
      return;
    }

    const bounds = [0, ...this.cuts];
    const gaps: number[] = [];
    for (let i = 0; i < bounds.length; i++) {
      const next = i + 1 < bounds.length ? bounds[i + 1] : 360;
      gaps.push(next - bounds[i]);
    }
    const ideal = 360 / denom;
    const maxDev = Math.max(...gaps.map((g) => Math.abs(g - ideal)));
    const tolerance = denom === 2 ? 14 : denom === 3 ? 14 : 13;
    if (maxDev <= tolerance) {
      this.phase = "serve";
      this.selection = { S: new Set(), A: new Set(), B: new Set() };
      this.inline(`切得真平均！每块大约 ${Math.round(ideal)}°。现在按订单取出 1 份吧。`, "good");
      this.ctx.sfx("success");
      this.buildRoundVisuals();
      this.renderPanel();
    } else {
      this.roundErrors += 1;
      this.tags.add("切分不等");
      this.inline(
        `还不太平均：最大的一块约 ${Math.round(Math.max(...gaps))}°，最小的一块约 ${Math.round(Math.min(...gaps))}°，每块应接近 ${Math.round(ideal)}°。点“重切”再来一次。`,
        "bad",
      );
      this.ctx.sfx("retry");
      this.renderPanel();
    }
  }

  private resetCuts(): void {
    const round = this.currentRound;
    if (!round || round.kind !== "cut" || this.phase !== "cut" || this.locked) return;
    this.cuts = [];
    this.knifeAngle = 25;
    this.selection.S.clear();
    this.wrongPick = null;
    this.inline("刀口已经清空。从金色起始线开始，重新摆放刀位吧。", "info");
    this.ctx.sfx("whoosh");
    this.buildRoundVisuals();
    this.renderPanel();
  }

  private confirmServe(): void {
    const round = this.currentRound;
    if (!round || round.kind !== "cut" || this.phase !== "serve" || this.locked) return;
    const count = this.selection.S.size;
    if (count !== 1) {
      this.roundErrors += 1;
      this.tags.add("取份不符");
      this.inline(`订单要 1/${round.denom}，只需取 1 块；现在取了 ${count} 块。调整一下再装盘。`, "bad");
      this.ctx.sfx("retry");
      this.renderPanel();
      return;
    }
    this.succeedRound(`太棒了！${this.rounds[this.roundIdx]?.kind === "cut" ? `1/${round.denom} 装盘送到 ${round.customer} 面前。` : ""}`);
  }

  private addSlice(side: Side): void {
    if (this.locked || this.finished) return;
    const round = this.currentRound;
    if (!round) return;
    const max = this.sliceGroups.filter((s) => s.side === side).length;
    const set = this.selection[side];
    for (let i = 0; i < max; i++) {
      if (!set.has(i)) {
        set.add(i);
        break;
      }
    }
    this.afterSelectionChange();
  }

  private removeSlice(side: Side): void {
    if (this.locked || this.finished) return;
    const set = this.selection[side];
    const arr = Array.from(set).sort((a, b) => a - b);
    if (!arr.length) return;
    set.delete(arr[arr.length - 1]);
    this.afterSelectionChange();
  }

  private afterSelectionChange(): void {
    this.wrongPick = null;
    const round = this.currentRound;
    if (round?.kind === "compare") {
      const ready = this.selection.A.size === round.left.num && this.selection.B.size === round.right.num;
      this.inline(ready ? "两份都按订单取好啦，现在比一比谁的那份多。" : "先把左边和右边都取成订单上的块数，再比较。", "info");
      this.ctx.sfx("tap");
    } else if (round?.kind === "cut") {
      this.inline("", "info");
      this.ctx.sfx("tap");
    } else {
      this.inline("", "info");
      this.ctx.sfx("tap");
    }
    this.syncSelection();
    this.renderPanel();
  }

  private toggleSlice(side: Side, index: number): void {
    const set = this.selection[side];
    if (set.has(index)) set.delete(index);
    else set.add(index);
  }

  private handleSliceTap(side: Side, index: number): void {
    if (this.locked || this.finished) return;
    const round = this.currentRound;
    if (!round) return;
    if (round.kind === "cut") {
      if (this.phase !== "serve") return;
      this.toggleSlice("S", index);
      this.afterSelectionChange();
      return;
    }
    if (round.kind === "compare") {
      this.toggleSlice(side, index);
      this.afterSelectionChange();
      return;
    }
    // calc
    if (this.phase === "step1") {
      this.toggleSlice("S", index);
      this.afterSelectionChange();
    } else if (this.phase === "step2") {
      const set = this.selection.S;
      if (round.sign === "+") {
        this.toggleSlice("S", index);
        this.afterSelectionChange();
      } else {
        // subtraction: only slices from step 1 may be eaten or put back
        if (!this.step1Selected.has(index)) return;
        if (set.has(index)) set.delete(index);
        else set.add(index);
        this.afterSelectionChange();
      }
    }
  }

  private submitCompare(value: string): void {
    const round = this.currentRound;
    if (!round || round.kind !== "compare" || this.locked || this.finished) return;
    const ready = this.selection.A.size === round.left.num && this.selection.B.size === round.right.num;
    if (!ready) return;
    const correct = compareKey(round.left.num, round.right.num);
    if (value === correct) {
      this.correctPick = value;
      this.wrongPick = null;
      this.inline(this.compareExplanation(round), "good");
      this.succeedRound(`比得对！${this.compareExplanation(round)}`);
    } else {
      this.roundErrors += 1;
      this.tags.add("比较方向错误");
      this.wrongPick = value;
      this.inline(this.compareWrongMessage(round, value), "bad");
      this.ctx.sfx("retry");
      this.renderPanel();
    }
  }

  private compareExplanation(round: CompareRound): string {
    const l = round.left.num;
    const r = round.right.num;
    const d = round.denom;
    const cmp = compareKey(l, r);
    if (cmp === "equal") return `分母相同、分子也相同，左边 ${l}/${d} 和右边 ${r}/${d} 一样多。`;
    return `分母都是 ${d}，因为 ${l} ${cmp === "left" ? ">" : "<"} ${r}，所以 ${cmp === "left" ? "左边" : "右边"}多。`;
  }

  private compareWrongMessage(round: CompareRound, picked: string): string {
    const l = round.left.num;
    const r = round.right.num;
    const d = round.denom;
    const cmp = compareKey(l, r);
    const label = picked === "left" ? "左边多" : picked === "right" ? "右边多" : "一样多";
    const correctLabel = cmp === "left" ? "左边多" : cmp === "right" ? "右边多" : "一样多";
    return `你选了“${label}”，再数一数：左边 ${l} 块、右边 ${r} 块，每块都是 1/${d}，所以应该是“${correctLabel}”。`;
  }

  // ---- calc steps ---------------------------------------------------------

  private confirmStep(): void {
    const round = this.currentRound;
    if (!round || round.kind !== "calc" || this.locked || this.finished) return;
    const d = round.denom;
    if (this.phase === "step1") {
      if (this.selection.S.size !== round.a) {
        this.roundErrors += 1;
        this.tags.add("取份不符");
        this.inline(`要先取出 ${fracWords(round.a, d)}，也就是 ${round.a} 块；现在盘里有 ${this.selection.S.size} 块。`, "bad");
        this.ctx.sfx("retry");
        this.renderPanel();
        return;
      }
      this.step1Selected = new Set(this.selection.S);
      this.phase = "step2";
      this.wrongPick = null;
      this.inline(
        round.sign === "+"
          ? `已经取出 ${round.a}/${d}。下一步：再添上 ${round.b}/${d}。`
          : `已经取出 ${round.a}/${d}。下一步：吃掉 ${round.b}/${d}。`,
        "info",
      );
      this.ctx.sfx("success");
      this.renderPanel();
      return;
    }
    if (this.phase === "step2") {
      const set = this.selection.S;
      const ok =
        round.sign === "+"
          ? set.size === round.a + round.b && Array.from(this.step1Selected).every((i) => set.has(i))
          : set.size === round.a - round.b && Array.from(set).every((i) => this.step1Selected.has(i));
      if (!ok) {
        this.roundErrors += 1;
        this.tags.add("取份不符");
        this.inline(
          round.sign === "+"
            ? `要保留刚才的 ${round.a} 块，再添上 ${round.b} 块，让盘里一共有 ${round.a + round.b} 块。现在有 ${set.size} 块。`
            : `要从取出的 ${round.a} 块里吃掉 ${round.b} 块，让盘里剩下 ${round.a - round.b} 块。现在有 ${set.size} 块。`,
          "bad",
        );
        this.ctx.sfx("retry");
        this.renderPanel();
        return;
      }
      this.phase = "answer";
      this.wrongPick = null;
      this.correctPick = null;
      this.inline("操作完成！看看盘里现在有几块，再选出结果。", "info");
      this.ctx.sfx("success");
      this.renderPanel();
    }
  }

  private eatOne(): void {
    const round = this.currentRound;
    if (!round || round.kind !== "calc" || this.phase !== "step2" || this.locked) return;
    const set = this.selection.S;
    const candidates = Array.from(set).filter((i) => this.step1Selected.has(i)).sort((a, b) => a - b);
    if (!candidates.length) return;
    set.delete(candidates[candidates.length - 1]);
    this.afterSelectionChange();
  }

  private restoreOne(): void {
    const round = this.currentRound;
    if (!round || round.kind !== "calc" || this.phase !== "step2" || this.locked) return;
    const set = this.selection.S;
    const candidates = Array.from(this.step1Selected).filter((i) => !set.has(i)).sort((a, b) => a - b);
    if (!candidates.length) return;
    set.add(candidates[0]);
    this.afterSelectionChange();
  }

  private submitAnswer(value: string): void {
    const round = this.currentRound;
    if (!round || round.kind !== "calc" || this.phase !== "answer" || this.locked || this.finished) return;
    const key = `${round.answer.num}/${round.answer.den}`;
    if (value === key) {
      this.correctPick = value;
      this.wrongPick = null;
      const target = round.sign === "+" ? round.a + round.b : round.a - round.b;
      this.inline(
        round.sign === "+"
          ? `算对啦！分母不变，分子相加：${round.a} + ${round.b} = ${target}，所以是 ${target}/${round.denom}。`
          : `算对啦！分母不变，分子相减：${round.a} − ${round.b} = ${target}，所以是 ${target}/${round.denom}。`,
        "good",
      );
      this.succeedRound(`${fracText(round.answer.num, round.answer.den)}，正确！`);
    } else {
      this.roundErrors += 1;
      this.tags.add("运算错误");
      this.wrongPick = value;
      this.inline(
        round.sign === "+"
          ? `再数一数：盘里一共 ${this.selection.S.size} 块，每块是 1/${round.denom}。同分母相加，分母不变，只把分子相加。`
          : `再数一数：盘里还剩 ${this.selection.S.size} 块，每块是 1/${round.denom}。同分母相减，分母不变，只把分子相减。`,
        "bad",
      );
      this.ctx.sfx("retry");
      this.renderPanel();
    }
  }

  private succeedRound(message: string): void {
    if (this.locked || this.finished) return;
    const kind = this.roundErrors > 0 ? "corrected" : "independent";
    this.locked = true;
    this.phase = "done";
    this.inline(message, "good");
    this.wrongPick = null;
    this.ctx.recordEvidence(kind, { errors: this.roundErrors, tags: Array.from(this.tags) });
    this.ctx.sfx("success");
    this.syncSelection();
    this.updateKnifeTransform();
    this.updateCursor();
    this.renderPanel();
    const last = this.roundIdx >= this.rounds.length - 1;
    window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => {
      if (this.disposed || this.finished) return;
      if (last) {
        this.finished = true;
        this.ctx.finish();
      } else {
        this.roundIdx += 1;
        this.setupRound();
        this.ctx.sfx("whoosh");
      }
    }, 1100);
  }

  // -------------------------------------------------------------------------
  // Hints
  // -------------------------------------------------------------------------

  requestHint(level: HintLevel): string {
    const round = this.currentRound;
    if (!round) return "先看看订单上写了什么，再试一次。";
    if (round.kind === "cut") {
      const d = round.denom;
      const ideal = 360 / d;
      if (this.phase === "cut") {
        if (level >= 2) {
          this.hintGuideLevel = level;
          this.updateGuides();
        }
        if (level >= 3 && !this.locked) {
          this.setKnifeAngle(ideal);
          this.updateKnifeTransform();
        }
        if (level === 1) return `订单要 ${d} 等份。先想一想：360° 平均分成 ${d} 份，每份应该是多少度？`;
        if (level === 2) return `从金色起始线开始，每隔 ${Math.round(ideal)}° 切一刀，一共要切 ${d - 1} 刀。金色参考线会帮你找刀位。`;
        const angles = Array.from({ length: d - 1 }, (_, i) => Math.round(ideal * (i + 1)));
        return `看金色参考线：第一刀在 ${angles[0]}°。我已经把刀转到这个位置，按“切一刀”，再依次切在 ${angles.join("°、")}°。`;
      }
      if (level === 1) return `订单要 ${d} 份中的 1 份，你只需要取 1 块。`;
      if (level === 2) return `披萨已经平均切成 ${d} 块，每块都是 1/${d}；取 1 块就是 1/${d}。`;
      return `点任意一块披萨（或按“取 1 份”），再按“送上餐盘”。`;
    }
    if (round.kind === "compare") {
      const l = round.left.num;
      const r = round.right.num;
      const d = round.denom;
      const cmp = compareKey(l, r);
      if (level === 1) return `先按订单把左边取 ${l} 块、右边取 ${r} 块；两份都取好再比较。`;
      if (level === 2) return `两张披萨同样大，都平均分成 ${d} 份，所以分母相同；分子大的那份更多。`;
      if (cmp === "equal") return `左边 ${fracWords(l, d)}、右边 ${fracWords(r, d)}；分子相同、分母也相同，所以一样多。`;
      return `左边取 ${l} 块、右边取 ${r} 块：${l} ${cmp === "left" ? ">" : "<"} ${r}，所以${cmp === "left" ? "左边" : "右边"}多。`;
    }
    // calc
    const { a, b, denom: d, sign } = round;
    if (this.phase === "step1") {
      if (level === 1) return `第一步先取出 ${fracWords(a, d)}：${d} 份里的 ${a} 份，就是 ${a} 块。`;
      if (level === 2) return `在披萨上点 ${a} 块，数一数盘里有几块；每块都是 1/${d}。`;
      return `按 ${a} 次“取 1 份”也可以。取好 ${a} 块后按“确认取份”。`;
    }
    if (this.phase === "step2") {
      if (sign === "+") {
        if (level === 1) return `再添上 ${b} 块，盘里的块数会增加 ${b}。`;
        if (level === 2) return `刚才的 ${a} 块要保留，再点 ${b} 块，盘里一共 ${a + b} 块。`;
        return `按 ${b} 次“添 1 份”，再按“确认添上”。`;
      }
      if (level === 1) return `吃掉 ${b} 块，就是从取出的 ${a} 块里拿走 ${b} 块。`;
      if (level === 2) return `点盘里 ${b} 块把它们拿走，盘里还剩 ${a - b} 块。`;
      return `按 ${b} 次“吃掉 1 份”，再按“确认吃掉”。`;
    }
    const target = sign === "+" ? a + b : a - b;
    if (level === 1) return `现在盘里有 ${this.selection.S.size || target} 块，每块是 1/${d}。数一数一共有几块？`;
    if (level === 2) return `同分母分数相${sign === "+" ? "加" : "减"}，分母不变，只把分子相${sign === "+" ? "加" : "减"}：${a} ${sign} ${b} = ${target}。`;
    return `所以选 ${target}/${d} 就好啦。`;
  }

  // -------------------------------------------------------------------------
  // DOM panel
  // -------------------------------------------------------------------------

  private renderPanel(): void {
    const round = this.currentRound;
    if (!round) return;
    const modeLabel = round.kind === "cut" ? "切分与取份" : round.kind === "compare" ? "同分母比较" : "同分母加减";
    const head = `<div class="m02-head"><span class="game-chip">第 ${this.roundIdx + 1} / ${this.rounds.length} 轮</span><span class="game-chip">${modeLabel}</span></div>`;
    let body = "";
    if (round.kind === "cut") body = this.renderCutBody(round);
    else if (round.kind === "compare") body = this.renderCompareBody(round);
    else body = this.renderCalcBody(round);
    const color = this.inlineTone === "good" ? "#17694c" : this.inlineTone === "bad" ? "#9c3f2a" : "#536762";
    const feedback = `<div class="game-feedback-line" role="status" aria-live="polite" style="color:${color}">${this.inlineText || "&nbsp;"}</div>`;
    this.ctx.root.innerHTML = `<div class="game-panel m02-panel">${head}${body}${feedback}</div>`;
    this.bindPanel();
    this.updateKnifeReadout();
    this.updateCursor();
  }

  private bindPanel(): void {
    this.ctx.root.querySelectorAll<HTMLButtonElement>("[data-angle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.locked || this.phase !== "cut") return;
        this.setKnifeAngle(this.knifeAngle + Number(btn.dataset.angle));
        this.ctx.sfx("tap");
        const el = this.ctx.root.querySelector<HTMLElement>(".m02-angle-num");
        if (el) el.textContent = `${Math.round(this.knifeAngle)}°`;
      });
    });
    this.ctx.root.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.action ?? "";
        const value = btn.dataset.value ?? "";
        switch (action) {
          case "cut":
            this.performCut();
            break;
          case "resetCuts":
            this.resetCuts();
            break;
          case "confirmServe":
            this.confirmServe();
            break;
          case "addS":
            this.addSlice("S");
            break;
          case "removeS":
            this.removeSlice("S");
            break;
          case "addA":
            this.addSlice("A");
            break;
          case "removeA":
            this.removeSlice("A");
            break;
          case "addB":
            this.addSlice("B");
            break;
          case "removeB":
            this.removeSlice("B");
            break;
          case "compare":
            this.submitCompare(value);
            break;
          case "confirmStep":
            this.confirmStep();
            break;
          case "eatOne":
            this.eatOne();
            break;
          case "restoreOne":
            this.restoreOne();
            break;
          case "answer":
            this.submitAnswer(value);
            break;
          default:
            break;
        }
        btn.blur();
      });
    });
  }

  private updateKnifeReadout(): void {
    const el = this.ctx.root.querySelector<HTMLElement>(".m02-angle-num");
    if (el) el.textContent = `${Math.round(this.knifeAngle)}°`;
  }

  private renderCutBody(round: CutRound): string {
    const d = round.denom;
    const order = `<div class="m02-order"><span class="m02-order-emoji">${round.emoji}</span><div><strong>${round.customer}</strong> 要 ${fracHtml(1, d)} 个披萨<small>把一整张披萨平均切成 ${d} 块，再取出 1 块。整体就是这一整张披萨。</small></div></div>`;
    if (this.phase === "cut") {
      const done = this.cuts.length;
      const need = d - 1;
      return `
        ${order}
        <p class="game-prompt">把披萨平均切成 ${d} 份，再取出 1 份。</p>
        <p class="game-sub">从金色起始线开始，每刀都要从圆心切到饼边。点一下或拖动披萨摆放刀位，再按“切一刀”。已切 <strong>${done} / ${need}</strong> 刀。</p>
        <div class="m02-controls">
          <div class="m02-stepper" role="group" aria-label="调整刀位">
            <button type="button" data-angle="-15" aria-label="刀位逆时针转 15 度" ${this.locked ? "disabled" : ""}>↺</button>
            <button type="button" data-angle="-5" aria-label="刀位逆时针微调 5 度" ${this.locked ? "disabled" : ""}>−5°</button>
            <span class="m02-angle"><span class="m02-angle-num">${Math.round(this.knifeAngle)}°</span><small>刀位</small></span>
            <button type="button" data-angle="5" aria-label="刀位顺时针微调 5 度" ${this.locked ? "disabled" : ""}>+5°</button>
            <button type="button" data-angle="15" aria-label="刀位顺时针转 15 度" ${this.locked ? "disabled" : ""}>↻</button>
          </div>
        </div>
        <div class="m02-actions">
          <button type="button" class="game-btn primary" data-action="cut" ${this.locked ? "disabled" : ""}>切一刀</button>
          <button type="button" class="game-btn ghost" data-action="resetCuts" ${this.locked || done === 0 ? "disabled" : ""}>重切</button>
        </div>
        <p class="m02-note"><span class="m02-legend"><i></i> 金色标记是起始刀口</span>　刀口要经过圆心；切满 ${need} 刀会自动检查是否平均。</p>`;
    }
    // serve / done
    const count = this.selection.S.size;
    const dis = this.locked ? "disabled" : "";
    return `
      ${order}
      <p class="game-prompt">切得真平均！现在按订单取出 ${fracHtml(1, d)} 装盘。</p>
      <p class="game-sub">每块都是 1/${d}。点一块披萨，或按“取 1 份”；选好的那块会亮起来，再按“送上餐盘”。</p>
      <div class="m02-controls">
        <div class="m02-stepper" role="group" aria-label="取份">
          <button type="button" class="m02-step-btn" data-action="removeS" aria-label="退回 1 份" ${dis}>−</button>
          <span class="m02-count">已取 <strong>${count}</strong> 块</span>
          <button type="button" class="m02-step-btn" data-action="addS" aria-label="取 1 份" ${dis}>＋</button>
        </div>
        <span class="m02-note">订单：1/${d} = ${d} 份中的 1 份</span>
      </div>
      <div class="m02-actions">
        <button type="button" class="game-btn primary" data-action="confirmServe" ${dis}>送上餐盘</button>
      </div>`;
  }

  private renderCompareBody(round: CompareRound): string {
    const d = round.denom;
    const { left, right } = round;
    const countA = this.selection.A.size;
    const countB = this.selection.B.size;
    const ready = countA === left.num && countB === right.num;
    const dis = this.locked ? "disabled" : "";
    const order = `<div class="m02-order"><span class="m02-order-emoji">⚖️</span><div>${left.emoji} <strong>${left.name}</strong> 要 ${fracHtml(left.num, d)}，${right.emoji} <strong>${right.name}</strong> 要 ${fracHtml(right.num, d)}<small>两张披萨同样大，都平均切成 ${d} 份；先按订单取份，再比较。</small></div></div>`;
    const sideRow = (which: "A" | "B", who: { name: string; emoji: string; num: number }, count: number, label: string) => `
      <div class="m02-side">
        <span class="m02-side-label">${who.emoji} ${label} · ${who.name}　${fracHtml(who.num, d)}</span>
        <div class="game-row" style="gap:5px;flex-wrap:nowrap">
          <button type="button" class="game-btn small ghost" data-action="remove${which}" aria-label="${label}退回 1 份" ${dis || count === 0 ? "disabled" : ""}>−1</button>
          <span class="m02-count">已取 <strong>${count}</strong> / ${who.num}</span>
          <button type="button" class="game-btn small" data-action="add${which}" aria-label="${label}取 1 份" ${dis || count >= d ? "disabled" : ""}>+1</button>
        </div>
      </div>`;
    const cmp = compareKey(left.num, right.num);
    const options: { key: CompareKey; label: string }[] = [
      { key: "left", label: "左边多" },
      { key: "right", label: "右边多" },
      { key: "equal", label: "一样多" },
    ];
    const buttons = options
      .map((o) => {
        const cls = this.correctPick === o.key ? "correct" : this.wrongPick === o.key ? "wrong" : "";
        return `<button type="button" class="m02-answer ${cls}" data-action="compare" data-value="${o.key}" ${!ready || this.locked ? "disabled" : ""}>${o.label}</button>`;
      })
      .join("");
    return `
      ${order}
      <p class="game-prompt">按订单取好两份，再比一比谁的多。</p>
      ${sideRow("A", left, countA, "左边")}
      ${sideRow("B", right, countB, "右边")}
      <div class="m02-answer-row" role="group" aria-label="比较结果">${buttons}</div>
      `;
  }

  private renderCalcBody(round: CalcRound): string {
    const d = round.denom;
    const { a, b, sign } = round;
    const n = this.selection.S.size;
    const expr = `${fracHtml(a, d)} <span aria-hidden="true">${sign === "+" ? "+" : "−"}</span> ${fracHtml(b, d)}`;
    const story =
      sign === "+"
        ? `<div class="m02-order"><span class="m02-order-emoji">${round.emojis?.[0] ?? "🦊"}</span><div>${round.emojis?.[0] ?? "🦊"} <strong>${round.names?.[0] ?? "小狐狸"}</strong> 要 ${fracHtml(a, d)}，${round.emojis?.[1] ?? "🐼"} <strong>${round.names?.[1] ?? "小熊猫"}</strong> 再要 ${fracHtml(b, d)}，一共要多少？<small>都在同一张披萨上取，每块都是 1/${d}。</small></div></div>`
        : `<div class="m02-order"><span class="m02-order-emoji">🍕</span><div>一整张披萨先取出 ${fracHtml(a, d)}，吃掉 ${fracHtml(b, d)}，还剩多少？<small>都是同一张披萨，每块都是 1/${d}。</small></div></div>`;
    const stepIdx = this.phase === "step1" ? 0 : this.phase === "step2" ? 1 : 2;
    const stepNames = [sign === "+" ? `取出 ${a}/${d}` : `取出 ${a}/${d}`, sign === "+" ? `添上 ${b}/${d}` : `吃掉 ${b}/${d}`, "选出结果"];
    const steps = `<div class="m02-steps" aria-label="解题步骤">${stepNames
      .map((name, i) => `<span class="m02-step ${i < stepIdx ? "is-done" : i === stepIdx ? "is-current" : ""}">${i < stepIdx ? "✓" : i + 1} ${name}</span>`)
      .join("")}</div>`;
    const dis = this.locked ? "disabled" : "";
    if (this.phase === "step1") {
      return `
        ${story}
        ${steps}
        <p class="game-prompt">第一步：先取出 ${fracHtml(a, d)}。</p>
        <p class="game-sub">在披萨上点 ${a} 块，或按“取 1 份 / 退回”。每块都是 1/${d}。</p>
        <div class="m02-controls">
          <div class="m02-stepper" role="group" aria-label="取份">
            <button type="button" data-action="removeS" aria-label="退回 1 份" ${dis}>−</button>
            <span class="m02-count">盘里 <strong>${n}</strong> / ${a} 块</span>
            <button type="button" data-action="addS" aria-label="取 1 份" ${dis}>＋</button>
          </div>
          <span class="m02-note">${a} 块就是 ${a}/${d}</span>
        </div>
        <div class="m02-actions">
          <button type="button" class="game-btn primary" data-action="confirmStep" ${dis}>确认取份</button>
        </div>`;
    }
    if (this.phase === "step2") {
      if (sign === "+") {
        return `
          ${story}
          ${steps}
          <p class="game-prompt">第二步：再添上 ${fracHtml(b, d)}。</p>
          <p class="game-sub">第一步取出的 ${a} 块要保留，再点 ${b} 块，让盘里一共有 ${a + b} 块。</p>
          <div class="m02-controls">
            <div class="m02-stepper" role="group" aria-label="添份">
              <button type="button" data-action="removeS" aria-label="退回 1 份" ${dis || n === 0 ? "disabled" : ""}>−</button>
              <span class="m02-count">盘里 <strong>${n}</strong> / ${a + b} 块</span>
              <button type="button" data-action="addS" aria-label="添 1 份" ${dis || n >= d ? "disabled" : ""}>＋</button>
            </div>
            <span class="m02-note">还要添上 ${b} 块</span>
          </div>
          <div class="m02-actions">
            <button type="button" class="game-btn primary" data-action="confirmStep" ${dis}>确认添上</button>
          </div>`;
      }
      return `
        ${story}
        ${steps}
        <p class="game-prompt">第二步：吃掉 ${fracHtml(b, d)}。</p>
        <p class="game-sub">点盘里已经取出的 ${b} 块，把它们拿走；每拿走一块，盘里就少一块。还剩 ${a - b} 块。</p>
        <div class="m02-controls">
          <button type="button" class="game-btn" data-action="eatOne" ${dis || n <= a - b ? "disabled" : ""}>吃掉 1 份</button>
          <button type="button" class="game-btn ghost" data-action="restoreOne" ${dis || n >= a ? "disabled" : ""}>放回 1 份</button>
          <span class="m02-count">盘里 <strong>${n}</strong> / ${a - b} 块</span>
        </div>
        <div class="m02-actions">
          <button type="button" class="game-btn primary" data-action="confirmStep" ${dis}>确认吃掉</button>
        </div>`;
    }
    // answer / done
    const target = sign === "+" ? a + b : a - b;
    const buttons = round.options
      .map((o) => {
        const key = `${o.num}/${o.den}`;
        const cls = this.correctPick === key ? "correct" : this.wrongPick === key ? "wrong" : "";
        return `<button type="button" class="m02-answer ${cls}" data-action="answer" data-value="${key}" aria-label="${fracWords(o.num, o.den)}" ${this.locked ? "disabled" : ""}>${fracHtml(o.num, o.den, true)}</button>`;
      })
      .join("");
    return `
      ${story}
      ${steps}
      <p class="game-prompt">${expr} <span aria-hidden="true">=</span> ？</p>
      <p class="game-sub">现在盘里有 ${target} 块，每块是 1/${d}。选一选：${sign === "+" ? "一共" : "还剩"}多少？</p>
      <div class="m02-answer-row" role="group" aria-label="选择结果">${buttons}</div>
      <p class="m02-note">同分母分数相${sign === "+" ? "加" : "减"}：分母不变，只把分子相${sign === "+" ? "加" : "减"}。</p>`;
  }

  // Exposed for tests / debugging only.
  debugState(): { round: string; phase: Phase; cuts: number[]; knifeAngle: number; locked: boolean; errors: number } {
    return {
      round: this.currentRound?.kind ?? "none",
      phase: this.phase,
      cuts: [...this.cuts],
      knifeAngle: this.knifeAngle,
      locked: this.locked,
      errors: this.roundErrors,
    };
  }
}

export const modules: GameModule[] = [
  {
    templateId: TEMPLATE_ID,
    missions: M02_MISSIONS,
    create(ctx: GameContext) {
      const rounds =
        ctx.mission.id === "m02-m1" ? CUT_ROUNDS : ctx.mission.id === "m02-m2" ? COMPARE_ROUNDS : CALC_ROUNDS;
      return new FractionPizzaGame(ctx, rounds);
    },
  },
];
