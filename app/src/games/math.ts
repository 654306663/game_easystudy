/**
 * 星芽岛 · 数学 3D 玩法模块
 *   M-01 果园装箱（math.g12.numberbonds）：3 关，20 以内数的分合、加减混合与逆向。
 *   M-03 几何搭建师（math.g56.volume）：3 关，单位立方体搭建长方体，理解体积与表面积。
 *
 * 约定见 GAME_DEV_GUIDE.md：场景与交互全部程序化生成；3D 操作是主要玩法载体，
 * DOM 只提供等价的步进按钮 / 模式切换 / 表面积问答与无障碍回退。
 */
import * as THREE from "three";
import { TEMPLATES_BY_ID } from "../core/content";
import type { HintLevel, MissionDef } from "../core/types";
import {
  BaseGame,
  DEG,
  addClouds,
  clamp,
  createGameScene,
  damp,
  disposeThree,
  easeOutCubic,
  installTapPicker,
  makeLabel,
  setPickable,
  type GameContext,
  type GameModule,
  type LabelOptions,
} from "./kit";

const M01_OBJECTIVE = TEMPLATES_BY_ID["m01"].objectiveId;
const M03_OBJECTIVE = TEMPLATES_BY_ID["m03"].objectiveId;

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  cast = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addLabel(parent: THREE.Object3D, text: string, opts: LabelOptions, x: number, y: number, z: number): THREE.Sprite {
  const sprite = makeLabel(text, opts);
  sprite.position.set(x, y, z);
  parent.add(sprite);
  return sprite;
}

function swapLabel(parent: THREE.Object3D, old: THREE.Sprite, text: string, opts: LabelOptions, pos: THREE.Vector3): THREE.Sprite {
  const sprite = makeLabel(text, opts);
  sprite.position.copy(pos);
  parent.add(sprite);
  parent.remove(old);
  old.material.map?.dispose();
  old.material.dispose();
  return sprite;
}

const CRATE_LABEL_OPTS: LabelOptions = {
  color: "#3B2A18",
  bg: "#FFF8E8",
  bgAlpha: 0.97,
  borderColor: "#C68A4A",
  borderWidth: 4,
  fontPx: 58,
  height: 0.56,
  paddingX: 26,
  paddingY: 18,
  radius: 22,
};

const FIXED_LABEL_OPTS: LabelOptions = {
  ...CRATE_LABEL_OPTS,
  bg: "#F6E6C9",
  borderColor: "#A9743C",
};

const SIGN_LABEL_OPTS: LabelOptions = {
  color: "#3B2A18",
  bg: "#FFF6E0",
  bgAlpha: 0.97,
  borderColor: "#C68A4A",
  borderWidth: 4,
  fontPx: 72,
  height: 0.78,
  paddingX: 34,
  paddingY: 22,
  radius: 26,
};

function fruitLabel(kind: "apple" | "orange" | "pear"): string {
  return kind === "apple" ? "苹果" : kind === "orange" ? "橙子" : "梨";
}

interface CameraFit {
  contentW: number;
  contentH: number;
  center: THREE.Vector3;
  azimuth: number;
  elevation: number;
  fov: number;
}

/**
 * Frame the 3D content inside the visible area above the bottom DOM panel.
 * The panel height is measured live, so the same camera works on phones,
 * tablets and desktops and tracks panel growth (e.g. quiz options appearing).
 */
function fitCamera(camera: THREE.PerspectiveCamera, root: HTMLElement, w: number, h: number, fit: CameraFit): void {
  if (w <= 0 || h <= 0) return;
  const topEl = document.querySelector<HTMLElement>(".game-top");
  const topRect = topEl ? topEl.getBoundingClientRect() : null;
  let topPx = topRect && topRect.height > 0 ? topRect.bottom + 8 : h * 0.09;
  if (!Number.isFinite(topPx) || topPx < 0 || topPx > h * 0.32) topPx = h * 0.09;
  const rootRect = root.getBoundingClientRect();
  let bottomPx = rootRect.height > 0 && rootRect.top > h * 0.3 ? rootRect.top - 10 : h;
  if (bottomPx - topPx < h * 0.28) {
    topPx = h * 0.08;
    bottomPx = Math.max(h * 0.56, bottomPx);
  }
  const freeH = Math.max(h * 0.28, bottomPx - topPx);
  const centerPx = (topPx + bottomPx) / 2;
  const ndcY = clamp(1 - (2 * centerPx) / h, -0.4, 0.72);
  const tanHalf = Math.tan((fit.fov * DEG) / 2);
  const aspect = w / h;
  const dByH = fit.contentH / ((2 * tanHalf * (freeH * 0.86)) / h);
  const dByW = fit.contentW / (2 * tanHalf * aspect * 0.92);
  const dist = Math.max(dByH, dByW) * 1.03;
  const az = fit.azimuth * DEG;
  const el = fit.elevation * DEG;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  camera.fov = fit.fov;
  camera.aspect = aspect;
  camera.near = 0.1;
  camera.far = 240;
  camera.position.copy(fit.center).addScaledVector(dir, dist);
  camera.lookAt(fit.center.x, fit.center.y - ndcY * dist * tanHalf, fit.center.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

/** Soft, low-poly sun + distant hills shared by both scenes. */
function addSkyDecor(scene: THREE.Scene): void {
  const sun = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.6, 2),
    new THREE.MeshBasicMaterial({ color: 0xfff0b0, fog: false }),
  );
  sun.position.set(-18, 20, -44);
  scene.add(sun);
  const halo = new THREE.Mesh(
    new THREE.IcosahedronGeometry(5.4, 2),
    new THREE.MeshBasicMaterial({ color: 0xffe7a0, transparent: true, opacity: 0.16, fog: false, depthWrite: false }),
  );
  halo.position.copy(sun.position);
  scene.add(halo);
  const hills: [number, number, number, number, number, number][] = [
    [-20, -3.2, -30, 14, 6.5, 0x82b877],
    [8, -2.8, -34, 16, 7.2, 0x79ae70],
    [30, -3.2, -38, 16, 7.5, 0x8cc081],
    [-40, -2.4, -40, 16, 7.2, 0x7eb074],
  ];
  for (const [x, y, z, sx, sy, color] of hills) {
    const hill = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 2),
      new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }),
    );
    hill.position.set(x, y, z);
    hill.scale.set(sx, sy, sx * 0.8);
    scene.add(hill);
  }
}

// ---------------------------------------------------------------------------
// M-01 果园装箱 · content data
// ---------------------------------------------------------------------------

type FruitKind = "apple" | "orange" | "pear";
type OrchardMode = "fill" | "split" | "mixed" | "compare" | "inverse";

interface OrchardRound {
  mode: OrchardMode;
  fruit: FruitKind;
  /** Required final number of fruits in the editable crate. */
  target: number;
  /** Fruits already in the editable crate at round start. */
  start: number;
  /** Fruits on the tree (how many the child may pick). */
  treeAvail: number;
  /** split: fixed left crate + total. */
  leftGiven?: number;
  total?: number;
  /** mixed / inverse: cart capacity (fruits to move away). */
  remove?: number;
  /** mixed / compare / inverse: how many are added from the tree. */
  add?: number;
  sign: string;
  prompt: string;
  learn: string;
  tag: string;
}

const M01_ROUNDS: Record<string, OrchardRound[]> = {
  "m01-m1": [
    {
      mode: "fill",
      fruit: "apple",
      target: 6,
      start: 0,
      treeAvail: 8,
      sign: "要装 6 个",
      prompt: "小刺猬要装 6 个苹果。摘一摘，让箱子里正好有 6 个苹果，再按“确认装好了”。",
      learn: "箱子里正好 6 个苹果，装满一箱！",
      tag: "fill-6",
    },
    {
      mode: "fill",
      fruit: "orange",
      target: 8,
      start: 0,
      treeAvail: 10,
      sign: "要装 8 个",
      prompt: "这次要装 8 个橙子。树上有 10 个，多摘了可以点箱里的橙子放回来。",
      learn: "箱子里正好 8 个橙子，装满一箱！",
      tag: "fill-8",
    },
    {
      mode: "fill",
      fruit: "pear",
      target: 9,
      start: 0,
      treeAvail: 11,
      sign: "要装 9 个",
      prompt: "最后一箱要装 9 个梨。先数一数、再摘一摘，装好后按“确认装好了”。",
      learn: "箱子里正好 9 个梨，装满一箱！",
      tag: "fill-9",
    },
  ],
  "m01-m2": [
    {
      mode: "split",
      fruit: "orange",
      target: 5,
      start: 0,
      treeAvail: 6,
      leftGiven: 7,
      total: 12,
      sign: "一共 12 个",
      prompt: "两箱合起来要装 12 个橙子。左箱已经有 7 个，右箱要装几个？把右箱装好，再按“确认装好了”。",
      learn: "7 + 5 = 12，左箱 7 个、右箱 5 个，合起来正好 12 个！",
      tag: "part-whole-12-7",
    },
    {
      mode: "split",
      fruit: "apple",
      target: 7,
      start: 0,
      treeAvail: 8,
      leftGiven: 8,
      total: 15,
      sign: "一共 15 个",
      prompt: "两箱合起来要装 15 个苹果。左箱已经有 8 个，右箱要装几个？分一分，再确认。",
      learn: "8 + 7 = 15，左箱 8 个、右箱 7 个，合起来正好 15 个！",
      tag: "part-whole-15-8",
    },
    {
      mode: "split",
      fruit: "pear",
      target: 7,
      start: 0,
      treeAvail: 8,
      leftGiven: 9,
      total: 16,
      sign: "一共 16 个",
      prompt: "两箱合起来要装 16 个梨。左箱已经有 9 个，右箱要装几个？装好后按“确认装好了”。",
      learn: "9 + 7 = 16，左箱 9 个、右箱 7 个，合起来正好 16 个！",
      tag: "part-whole-16-9",
    },
  ],
  "m01-m3": [
    {
      mode: "mixed",
      fruit: "apple",
      target: 11,
      start: 14,
      treeAvail: 3,
      remove: 6,
      add: 3,
      sign: "原来 14 个",
      prompt: "箱里原来有 14 个苹果。先运走 6 个，又摘来 3 个。现在箱子里有多少个？先装车运走，再从树上摘来，最后确认。",
      learn: "14 − 6 + 3 = 11，箱里现在有 11 个苹果。",
      tag: "mixed-14-6+3",
    },
    {
      mode: "mixed",
      fruit: "pear",
      target: 13,
      start: 15,
      treeAvail: 5,
      remove: 7,
      add: 5,
      sign: "原来 15 个",
      prompt: "箱里原来有 15 个梨。先运走 7 个，又摘来 5 个。现在箱子里有多少个？",
      learn: "15 − 7 + 5 = 13，箱里现在有 13 个梨。",
      tag: "mixed-15-7+5",
    },
    {
      mode: "compare",
      fruit: "orange",
      target: 16,
      start: 9,
      treeAvail: 8,
      add: 7,
      sign: "一样多",
      prompt: "右箱已经有 9 个橙子，对照箱里有 16 个。右箱再摘几个，就和对照箱一样多？",
      learn: "9 + 7 = 16，再摘 7 个，右箱就和对照箱一样多！",
      tag: "missing-addend-compare",
    },
    {
      mode: "inverse",
      fruit: "apple",
      target: 12,
      start: 7,
      treeAvail: 11,
      remove: 5,
      add: 10,
      sign: "原来 7 个",
      prompt: "箱里原来有 7 个苹果。运走 5 个后，又摘来一些，现在有 12 个。又摘来了几个？先运走 5 个，再摘到箱里正好 12 个。",
      learn: "7 − 5 + 10 = 12，又摘来了 10 个。倒着推：12 + 5 − 7 = 10。",
      tag: "inverse-missing-addend",
    },
  ],
};

const M01_MISSIONS: MissionDef[] = [
  {
    id: "m01-m1",
    templateId: "m01",
    title: "摘果装满箱",
    difficulty: 1,
    summary: "看木牌上的数量摘果装箱：6 个、8 个、9 个，正好装满一箱。",
    estimatedMinutes: 2,
    objectiveId: M01_OBJECTIVE,
    rounds: M01_ROUNDS["m01-m1"].length,
  },
  {
    id: "m01-m2",
    templateId: "m01",
    title: "两箱分一分",
    difficulty: 2,
    summary: "知道总数和左箱的个数，算出右箱要装几个，再动手装好。",
    estimatedMinutes: 2,
    objectiveId: M01_OBJECTIVE,
    rounds: M01_ROUNDS["m01-m2"].length,
  },
  {
    id: "m01-m3",
    templateId: "m01",
    title: "又摘来又运走",
    difficulty: 3,
    summary: "在果园里运走一些、又摘来一些，解决 20 以内加减混合与逆向问题。",
    estimatedMinutes: 3,
    objectiveId: M01_OBJECTIVE,
    rounds: M01_ROUNDS["m01-m3"].length,
  },
];

// ---------------------------------------------------------------------------
// M-01 果园装箱 · 3D props
// ---------------------------------------------------------------------------

const FRUIT_COLORS: Record<FruitKind, number> = { apple: 0xe6523a, orange: 0xf59a2e, pear: 0xd8d257 };

function buildFruit(kind: FruitKind): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: FRUIT_COLORS[kind],
    roughness: 0.55,
    metalness: 0.02,
    flatShading: true,
  });
  if (kind === "pear") {
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), bodyMat);
    body.scale.set(0.9, 1.05, 0.9);
    body.castShadow = true;
    g.add(body);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), bodyMat);
    crown.position.set(0, 0.16, 0);
    crown.castShadow = true;
    g.add(crown);
  } else {
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), bodyMat);
    body.scale.set(1, 0.94, 1);
    body.castShadow = true;
    g.add(body);
  }
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x6b4526, roughness: 0.9 });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.12, 5), stemMat);
  stem.position.y = 0.21;
  stem.rotation.z = 0.16;
  g.add(stem);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x62a94b, roughness: 0.8, flatShading: true });
  const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), leafMat);
  leaf.scale.set(1.35, 0.34, 0.8);
  leaf.position.set(0.085, 0.245, 0.02);
  leaf.rotation.z = -0.35;
  g.add(leaf);
  return g;
}

/** Invisible, slightly larger hit volume so small fruits stay easy to tap on phones. */
function addHitSphere(group: THREE.Group, radius: number): void {
  const hit = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 8, 6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
  );
  hit.name = "hit";
  group.add(hit);
}

function buildWoodTree(scale: number): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.95, flatShading: true });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * scale, 0.26 * scale, 1.8 * scale, 8), trunkMat);
  trunk.position.y = 0.9 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);
  const leafMats = [0x4c9847, 0x57a650, 0x66b25b].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true }),
  );
  const blobs: [number, number, number, number, number][] = [
    [0, 2.36, 0, 1.3, 0],
    [-0.92, 2.06, -0.24, 0.86, 1],
    [0.94, 2.14, -0.2, 0.86, 2],
    [0.06, 3.14, -0.16, 0.75, 1],
  ];
  for (const [bx, by, bz, r, mi] of blobs) {
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r * scale, 1), leafMats[mi]);
    blob.position.set(bx * scale, by * scale, bz * scale);
    blob.rotation.y = bx * 1.3 + by;
    blob.castShadow = true;
    blob.receiveShadow = true;
    g.add(blob);
  }
  const branchMat = trunkMat;
  for (const side of [-1, 1]) {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * scale, 0.1 * scale, 1.1 * scale, 6), branchMat);
    branch.position.set(side * 0.48 * scale, 1.62 * scale, 0);
    branch.rotation.z = side * 0.72;
    branch.castShadow = true;
    g.add(branch);
  }
  return g;
}

/** Fruit slots on the front surface of the main tree canopy (up to 11). */
function treeFruitLocal(i: number): THREE.Vector3 {
  const row = i < 4 ? 0 : i < 8 ? 1 : 2;
  const col = row === 0 ? i : row === 1 ? i - 4 : i - 8;
  const cols = row === 2 ? 3 : 4;
  const x = (col - (cols - 1) / 2) * 0.56;
  const y = [1.92, 2.38, 2.82][row];
  const inside = 1.3 * 1.3 - x * x - (y - 2.36) * (y - 2.36);
  const z = Math.sqrt(Math.max(0.06, inside)) + 0.16;
  return new THREE.Vector3(x, y, z);
}

/** 20 slots (4 x 3 grid, two layers) inside a crate. */
const CRATE_SLOTS: THREE.Vector3[] = (() => {
  const out: THREE.Vector3[] = [];
  for (let layer = 0; layer < 2; layer++) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        if (out.length >= 20) break;
        out.push(new THREE.Vector3((col - 1.5) * 0.46, 0.36 + layer * 0.36, (row - 1) * 0.44));
      }
    }
  }
  return out;
})();

const CART_SLOTS: THREE.Vector3[] = (() => {
  const out: THREE.Vector3[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      out.push(new THREE.Vector3((col - 0.5) * 0.44, 0.76, (row - 1) * 0.4));
    }
  }
  return out;
})();

function buildCrate(variant: "editable" | "fixed"): THREE.Group {
  const g = new THREE.Group();
  const baseColor = variant === "editable" ? 0xbd7f49 : 0xab7240;
  const wood = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.88, flatShading: true });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x8f5c32, roughness: 0.9, flatShading: true });
  const woodLight = new THREE.MeshStandardMaterial({ color: 0xd39a62, roughness: 0.86, flatShading: true });
  // floor
  addBox(g, 2.0, 0.12, 1.5, 0, 0.07, 0, woodDark);
  // corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addBox(g, 0.12, 0.76, 0.12, sx * 0.94, 0.43, sz * 0.69, woodDark);
  }
  // front slats (lower + upper, leaving a viewing gap)
  addBox(g, 1.92, 0.17, 0.08, 0, 0.2, 0.69, woodLight);
  addBox(g, 1.92, 0.15, 0.08, 0, 0.62, 0.69, wood);
  // side slats
  for (const sx of [-1, 1]) {
    addBox(g, 0.08, 0.17, 1.42, sx * 0.94, 0.2, 0, woodLight);
    addBox(g, 0.08, 0.17, 1.42, sx * 0.94, 0.44, 0, wood);
    addBox(g, 0.08, 0.15, 1.42, sx * 0.94, 0.65, 0, woodLight);
  }
  // back slats
  addBox(g, 1.92, 0.18, 0.08, 0, 0.22, -0.69, wood);
  addBox(g, 1.92, 0.18, 0.08, 0, 0.46, -0.69, woodLight);
  addBox(g, 1.92, 0.16, 0.08, 0, 0.67, -0.69, wood);
  // little feet
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addBox(g, 0.16, 0.09, 0.16, sx * 0.9, 0.035, sz * 0.65, woodDark);
  }
  return g;
}

function buildCart(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0xb97a45, roughness: 0.9, flatShading: true });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.92, flatShading: true });
  const metal = new THREE.MeshStandardMaterial({ color: 0x5e554c, roughness: 0.6, metalness: 0.35 });
  // bed
  addBox(g, 1.34, 0.12, 0.98, 0, 0.46, 0, wood);
  // low side walls
  addBox(g, 1.34, 0.16, 0.07, 0, 0.56, 0.47, woodDark);
  addBox(g, 1.34, 0.16, 0.07, 0, 0.56, -0.47, woodDark);
  addBox(g, 0.07, 0.16, 0.98, 0.65, 0.56, 0, woodDark);
  addBox(g, 0.07, 0.16, 0.98, -0.65, 0.56, 0, woodDark);
  // wheels
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.1, 14), metal);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(sx * 0.44, 0.21, sz * 0.4);
      wheel.castShadow = true;
      g.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8), woodDark);
      hub.rotation.x = Math.PI / 2;
      hub.position.set(sx * 0.44, 0.21, sz * 0.4);
      g.add(hub);
    }
  }
  // handle at the left side
  for (const sz of [-1, 1]) {
    addBox(g, 0.08, 0.92, 0.08, -0.74, 0.9, sz * 0.26, woodDark);
  }
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.68, 8), wood);
  grip.rotation.x = Math.PI / 2;
  grip.position.set(-0.74, 1.36, 0);
  grip.castShadow = true;
  g.add(grip);
  return g;
}

function addBackgroundTree(parent: THREE.Object3D, x: number, z: number, scale: number, fruit: FruitKind): void {
  const g = buildWoodTree(scale);
  g.position.set(x, 0, z);
  g.rotation.y = x * 0.37;
  const fruitMat = new THREE.MeshStandardMaterial({ color: FRUIT_COLORS[fruit], roughness: 0.6, flatShading: true });
  const spots: [number, number, number][] = [
    [-0.55, 2.05, 0.86],
    [0.35, 1.9, 0.95],
    [0.72, 2.48, 0.8],
    [-0.2, 2.68, 0.9],
    [0.5, 2.92, 0.68],
    [-0.78, 2.55, 0.72],
  ];
  for (const [fx, fy, fz] of spots) {
    const dot = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), fruitMat);
    dot.position.set(fx * scale, fy * scale, fz * scale);
    g.add(dot);
  }
  parent.add(g);
}

function addFence(parent: THREE.Object3D, z: number, from: number, to: number, step: number, height: number): void {
  const postMat = new THREE.MeshStandardMaterial({ color: 0x9c6a3d, roughness: 0.92, flatShading: true });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb5804c, roughness: 0.9, flatShading: true });
  const count = Math.round((to - from) / step);
  for (let i = 0; i <= count; i++) {
    addBox(parent, 0.15, height, 0.15, from + i * step, height / 2, z, postMat, false);
  }
  const len = to - from;
  addBox(parent, len, 0.1, 0.08, (from + to) / 2, height * 0.42, z, railMat, false);
  addBox(parent, len, 0.1, 0.08, (from + to) / 2, height * 0.8, z, railMat, false);
}

function addTuft(parent: THREE.Object3D, x: number, z: number, scale = 1): void {
  const mat = new THREE.MeshStandardMaterial({ color: 0x5d9f4c, roughness: 1, flatShading: true });
  const g = new THREE.Group();
  const blades: [number, number, number, number][] = [
    [0, 0, 0.22, 0],
    [-0.1, 0.05, 0.17, 0.3],
    [0.11, -0.04, 0.19, -0.32],
    [0.03, 0.12, 0.15, 0.12],
  ];
  for (const [bx, bz, h, rz] of blades) {
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.075, h, 4), mat);
    blade.position.set(bx, h / 2, bz);
    blade.rotation.z = rz;
    g.add(blade);
  }
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  parent.add(g);
}

function addFlower(parent: THREE.Object3D, x: number, z: number, color: number, scale = 1): void {
  const g = new THREE.Group();
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x559a48, roughness: 1 });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.36, 5), stemMat);
  stem.position.y = 0.18;
  g.add(stem);
  const headMat = new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true });
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 0), headMat);
  head.position.y = 0.39;
  head.scale.set(1, 0.6, 1);
  g.add(head);
  const center = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), new THREE.MeshStandardMaterial({ color: 0xffe07a, roughness: 0.7 }));
  center.position.y = 0.43;
  g.add(center);
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  parent.add(g);
}

/** Ground, clearing, dirt patch, fence, flowers and background trees for the orchard. */
function addOrchardBackdrop(root: THREE.Group, fruit: FruitKind): void {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({ color: 0x8ecb72, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);
  const clearing = new THREE.Mesh(
    new THREE.CircleGeometry(9, 44),
    new THREE.MeshStandardMaterial({ color: 0xa6d884, roughness: 1 }),
  );
  clearing.rotation.x = -Math.PI / 2;
  clearing.position.set(0.1, 0.012, 0.9);
  clearing.scale.set(1.3, 0.95, 1);
  clearing.receiveShadow = true;
  root.add(clearing);
  const patch = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshStandardMaterial({ color: 0xd9b981, roughness: 1 }),
  );
  patch.rotation.x = -Math.PI / 2;
  patch.position.set(0.1, 0.022, 0.62);
  patch.scale.set(4.4, 2.35, 1);
  patch.receiveShadow = true;
  root.add(patch);
  // lighter worn spots on the patch
  for (const [sx, sz, sr] of [
    [-1.5, 0.2, 0.55],
    [1.3, -0.25, 0.7],
    [0.2, 0.9, 0.5],
  ] as [number, number, number][]) {
    const spot = new THREE.Mesh(
      new THREE.CircleGeometry(sr, 20),
      new THREE.MeshStandardMaterial({ color: 0xe2c795, roughness: 1 }),
    );
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(sx, 0.026, 0.62 + sz);
    spot.scale.set(1.3, 0.8, 1);
    root.add(spot);
  }
  addFence(root, -8.8, -12, 12, 1.5, 1.15);
  addBackgroundTree(root, -6.8, -6.3, 1.05, fruit);
  addBackgroundTree(root, 6.6, -6.9, 1.15, fruit);
  addBackgroundTree(root, -10.6, -9.4, 1.35, fruit);
  addBackgroundTree(root, 10.8, -10.2, 1.4, fruit);
  addBackgroundTree(root, 13.2, -5.6, 1.2, fruit);
  // soft bushes along the fence
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x5da454, roughness: 1, flatShading: true });
  for (const [bx, bz, br] of [
    [-4.2, -7.6, 0.65],
    [1.8, -7.9, 0.55],
    [5.2, -7.5, 0.7],
    [-8.4, -7.7, 0.8],
    [9.2, -7.9, 0.7],
  ] as [number, number, number][]) {
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 1), bushMat);
    bush.position.set(bx, br * 0.62, bz);
    bush.scale.set(1.25, 0.85, 1);
    bush.castShadow = true;
    root.add(bush);
  }
  const tufts: [number, number, number][] = [
    [-4.4, 1.6, 1.1],
    [4.3, 2.1, 1.2],
    [-3.7, 3.0, 0.9],
    [3.6, 3.1, 1.0],
    [-5.3, -1.1, 1.25],
    [5.0, -1.6, 1.2],
    [-2.7, 3.6, 0.85],
    [2.4, 3.7, 0.9],
    [-6.2, 1.4, 1.2],
    [6.0, 0.6, 1.15],
    [1.4, 2.9, 0.7],
    [-1.9, 3.1, 0.75],
  ];
  for (const [tx, tz, ts] of tufts) addTuft(root, tx, tz, ts);
  const flowers: [number, number, number][] = [
    [-4.9, 2.3, 0xf28aa8],
    [4.6, 2.8, 0xffe07a],
    [-3.3, 3.6, 0xfff4e0],
    [3.1, 3.5, 0xf28aa8],
    [-5.9, 0.2, 0xffe07a],
    [5.6, 0.2, 0xfff4e0],
    [-2.2, -0.3, 0xf28aa8],
    [4.9, -0.6, 0xffe07a],
  ];
  for (const [fx, fz, fc] of flowers) addFlower(root, fx, fz, fc, 1);
}

// ---------------------------------------------------------------------------
// M-01 果园装箱 · game
// ---------------------------------------------------------------------------

const ORCHARD_FIT: CameraFit = {
  contentW: 5.15,
  contentH: 5.0,
  center: new THREE.Vector3(0.08, 2.1, 0.1),
  azimuth: 8,
  elevation: 27,
  fov: 40,
};

class OrchardGame extends BaseGame {
  private rounds: OrchardRound[];
  private roundIdx = 0;
  private round!: OrchardRound;
  private roundGroup: THREE.Group | null = null;
  private interactives: THREE.Object3D[] = [];
  private treeFruits: THREE.Group[] = [];
  private treeWorld: THREE.Vector3[] = [];
  private editableFruits: THREE.Group[] = [];
  private editableWorld: THREE.Vector3[] = [];
  private fixedFruits: THREE.Group[] = [];
  private cartFruits: THREE.Group[] = [];
  private cartWorld: THREE.Vector3[] = [];
  private pendingCrate = new Map<number, number>();
  private pendingTree = new Map<number, number>();
  private pendingCart = new Map<number, number>();
  private picked = 0;
  private removed = 0;
  private errorsThisRound = 0;
  private phase: "play" | "transition" | "finished" = "play";
  private locked = false;
  private clock = 0;
  private timers = new Set<number>();
  private flyers: {
    obj: THREE.Group;
    from: THREE.Vector3;
    to: THREE.Vector3;
    start: number;
    dur: number;
    arc: number;
    onDone: () => void;
  }[] = [];
  private bursts: {
    group: THREE.Group;
    parts: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 }[];
    mats: THREE.MeshBasicMaterial[];
    start: number;
    dur: number;
  }[] = [];
  private pulse: { objs: { obj: THREE.Object3D; base: THREE.Vector3 }[]; until: number } | null = null;
  private signSprite: THREE.Sprite | null = null;
  private editableLabel: THREE.Sprite | null = null;
  private fixedLabel: THREE.Sprite | null = null;
  private cartLabel: THREE.Sprite | null = null;
  private editableLabelPos = new THREE.Vector3();
  private fixedLabelPos = new THREE.Vector3();
  private cartLabelPos = new THREE.Vector3();
  private rootClick: ((ev: MouseEvent) => void) | null = null;
  private elPrompt: HTMLElement | null = null;
  private elLive: HTMLElement | null = null;
  private elFeedback: HTMLElement | null = null;
  private elTip: HTMLElement | null = null;

  constructor(ctx: GameContext, rounds: OrchardRound[]) {
    super(ctx);
    this.rounds = rounds;
    const { scene, camera } = createGameScene(ctx.stage, {
      fov: 40,
      cameraPos: [0.8, 8.5, 15],
      lookAt: [0, 1.5, 0],
      skyTop: "#7ecfe6",
      skyBottom: "#fdf0d2",
    });
    this.scene = scene;
    this.camera = camera;
    addClouds(scene, 6, 11, 30, 7);
    addSkyDecor(scene);
  }

  start(): void {
    this.rootClick = (ev: MouseEvent) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-act]");
      if (!target || !this.ctx.root.contains(target) || target.hasAttribute("disabled")) return;
      const act = target.dataset.act;
      if (act === "listen") {
        this.ctx.sfx("tap");
        this.ctx.speak(this.round.prompt, "zh-CN");
        return;
      }
      if (this.phase !== "play" || !act) return;
      if (act === "pick") this.tryPick();
      else if (act === "return") this.tryReturn();
      else if (act === "cart") this.tryCart();
      else if (act === "confirm") this.confirm();
    };
    this.ctx.root.addEventListener("click", this.rootClick);
    const tapCleanup = installTapPicker(
      this.ctx.stage.canvas,
      () => this.camera,
      () => this.interactives,
      () => {},
      { enabled: () => !this.locked && this.phase === "play", hoverCursor: true },
    );
    this.cleanups.push(tapCleanup);
    this.startRound(0);
  }

  onResize(width: number, height: number): void {
    fitCamera(this.camera, this.ctx.root, width, height, ORCHARD_FIT);
  }

  protected onDispose(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    if (this.rootClick) this.ctx.root.removeEventListener("click", this.rootClick);
    this.rootClick = null;
    this.clearPulse();
    this.flyers = [];
    this.bursts = [];
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
      this.roundGroup = null;
    }
    disposeThree(this.scene);
  }

  // ---- state helpers ------------------------------------------------------

  private get count(): number {
    return this.round.start + this.picked - this.removed;
  }

  private get cartCap(): number {
    return this.round.remove ?? 0;
  }

  private get editableText(): string {
    const r = this.round;
    if (r.mode === "fill") return `已装 ${this.count} 个`;
    if (r.mode === "split" || r.mode === "compare") return `右箱 ${this.count} 个`;
    return `箱里 ${this.count} 个`;
  }

  private later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
  }

  private incPending(map: Map<number, number>, slot: number): void {
    map.set(slot, (map.get(slot) ?? 0) + 1);
  }

  private decPending(map: Map<number, number>, slot: number): void {
    const next = (map.get(slot) ?? 0) - 1;
    if (next <= 0) map.delete(slot);
    else map.set(slot, next);
  }

  // ---- round lifecycle ----------------------------------------------------

  private startRound(index: number): void {
    this.roundIdx = index;
    this.round = this.rounds[index];
    this.picked = 0;
    this.removed = 0;
    this.errorsThisRound = 0;
    this.phase = "play";
    this.locked = false;
    this.pendingCrate.clear();
    this.pendingTree.clear();
    this.pendingCart.clear();
    this.buildScene();
    this.buildUI();
    this.refresh();
    this.layoutCamera();
    const idx = index;
    this.later(() => {
      if (this.roundIdx === idx && this.phase === "play") this.ctx.speak(this.round.prompt, "zh-CN");
    }, 320);
  }

  private layoutCamera(w?: number, h?: number): void {
    fitCamera(this.camera, this.ctx.root, w ?? this.ctx.stage.width, h ?? this.ctx.stage.height, ORCHARD_FIT);
  }

  private buildScene(): void {
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
    }
    this.clearPulse();
    this.roundGroup = new THREE.Group();
    this.scene.add(this.roundGroup);
    const root = this.roundGroup;
    this.interactives = [];
    this.treeFruits = [];
    this.treeWorld = [];
    this.editableFruits = [];
    this.editableWorld = [];
    this.fixedFruits = [];
    this.cartFruits = [];
    this.cartWorld = [];
    this.pendingCrate.clear();
    this.pendingTree.clear();
    this.pendingCart.clear();
    this.flyers = [];
    this.bursts = [];
    this.signSprite = null;
    this.editableLabel = null;
    this.fixedLabel = null;
    this.cartLabel = null;
    const r = this.round;
    const twoCrates = r.mode === "split" || r.mode === "compare";
    const withCart = r.mode === "mixed" || r.mode === "inverse";

    addOrchardBackdrop(root, r.fruit);

    const editableX = twoCrates ? 1.08 : 0.85;
    const editableZ = 0.95;
    const fixedX = -1.18;
    const cartX = -1.5;
    const cartZ = 1.0;
    const treeX = twoCrates ? -0.2 : withCart ? -0.55 : -0.5;
    const treeZ = twoCrates ? -2.45 : -2.25;
    const signX = twoCrates ? 1.28 : 1.3;

    // main fruit tree
    const tree = buildWoodTree(1);
    tree.position.set(treeX, 0, treeZ);
    root.add(tree);
    const avail = Math.min(r.treeAvail, 11);
    for (let i = 0; i < avail; i++) {
      const local = treeFruitLocal(i);
      const fruit = buildFruit(r.fruit);
      fruit.position.copy(local);
      fruit.rotation.y = i * 1.37;
      addHitSphere(fruit, 0.27);
      tree.add(fruit);
      setPickable(fruit, () => this.tryPick());
      this.treeFruits.push(fruit);
      this.treeWorld.push(new THREE.Vector3(treeX + local.x, local.y, treeZ + local.z));
      this.interactives.push(fruit);
      fruit.visible = false;
    }

    // editable crate
    const crate = buildCrate("editable");
    crate.position.set(editableX, 0, editableZ);
    root.add(crate);
    for (let i = 0; i < CRATE_SLOTS.length; i++) {
      const slot = CRATE_SLOTS[i];
      const fruit = buildFruit(r.fruit);
      fruit.position.set(slot.x, slot.y, slot.z);
      fruit.rotation.y = i * 1.13;
      addHitSphere(fruit, 0.26);
      crate.add(fruit);
      setPickable(fruit, () => this.tryCrateTap());
      this.editableFruits.push(fruit);
      this.editableWorld.push(new THREE.Vector3(editableX + slot.x, slot.y, editableZ + slot.z));
      this.interactives.push(fruit);
      fruit.visible = false;
    }

    // fixed crate (left crate for "split", reference crate for "compare")
    if (twoCrates) {
      const fixed = buildCrate("fixed");
      fixed.position.set(fixedX, 0, editableZ);
      root.add(fixed);
      const fixedCount = r.mode === "split" ? (r.leftGiven ?? 0) : r.target;
      for (let i = 0; i < Math.min(fixedCount, CRATE_SLOTS.length); i++) {
        const slot = CRATE_SLOTS[i];
        const fruit = buildFruit(r.fruit);
        fruit.position.set(slot.x, slot.y, slot.z);
        fruit.rotation.y = i * 0.91;
        fixed.add(fruit);
        this.fixedFruits.push(fruit);
      }
      this.fixedLabelPos.set(fixedX, 1.58, editableZ + 0.38);
      this.fixedLabel = addLabel(
        root,
        r.mode === "split" ? `左箱 ${r.leftGiven ?? 0} 个` : `对照箱 ${r.target} 个`,
        FIXED_LABEL_OPTS,
        this.fixedLabelPos.x,
        this.fixedLabelPos.y,
        this.fixedLabelPos.z,
      );
    }

    // handcart (mixed / inverse)
    if (withCart) {
      const cart = buildCart();
      cart.position.set(cartX, 0, cartZ);
      root.add(cart);
      for (let i = 0; i < CART_SLOTS.length; i++) {
        const slot = CART_SLOTS[i];
        const fruit = buildFruit(r.fruit);
        fruit.position.copy(slot);
        fruit.rotation.y = i * 1.21;
        cart.add(fruit);
        this.cartFruits.push(fruit);
        this.cartWorld.push(new THREE.Vector3(cartX + slot.x, slot.y, cartZ + slot.z));
        fruit.visible = false;
      }
      this.cartLabelPos.set(cartX, 1.72, cartZ + 0.2);
      this.cartLabel = addLabel(root, `运走 ${r.remove ?? 0} 个`, FIXED_LABEL_OPTS, this.cartLabelPos.x, this.cartLabelPos.y, this.cartLabelPos.z);
    }

    // editable crate live label
    this.editableLabelPos.set(editableX, 1.58, editableZ + 0.38);
    this.editableLabel = addLabel(root, this.editableText, CRATE_LABEL_OPTS, this.editableLabelPos.x, this.editableLabelPos.y, this.editableLabelPos.z);

    // target sign on a wooden post
    const signZ = -2.62;
    const postMat = new THREE.MeshStandardMaterial({ color: 0x9a673b, roughness: 0.92, flatShading: true });
    addBox(root, 0.1, 3.25, 0.1, signX, 1.62, signZ, postMat, false);
    addBox(root, 0.16, 0.16, 0.16, signX, 3.27, signZ, postMat, false);
    this.signSprite = addLabel(root, r.sign, SIGN_LABEL_OPTS, signX, 3.74, signZ + 0.22);
  }

  private buildUI(): void {
    const r = this.round;
    const withCart = r.mode === "mixed" || r.mode === "inverse";
    const total = this.rounds.length;
    const tip = withCart
      ? "点树上的果子摘进箱子；点箱里的果子或按“装车运走”，把果子放到小车上。也可以按下面的按钮。"
      : "点树上的果子摘进箱子；点箱里的果子可以放回树上。也可以按下面的按钮。";
    const goal =
      r.mode === "fill"
        ? `目标 ${r.target} 个`
        : r.mode === "split"
          ? `合起来 ${r.total} 个`
          : r.mode === "compare"
            ? `对照箱 ${r.target} 个`
            : `原来 ${r.start} 个`;
    const buttons = withCart
      ? `<button type="button" class="game-btn dark m01-btn" data-act="cart">装车运走</button>
         <button type="button" class="game-btn gold m01-btn" data-act="pick">摘来一个</button>
         <button type="button" class="game-btn dark m01-btn" data-act="return">放回一个</button>`
      : `<button type="button" class="game-btn gold m01-btn" data-act="pick">摘一个</button>
         <button type="button" class="game-btn dark m01-btn" data-act="return">放回一个</button>`;
    this.ctx.root.innerHTML = `
      <style>${M01_CSS}</style>
      <div class="game-panel m01-panel">
        <div class="m01-chips">
          <span class="game-chip m01-round-chip">第 ${this.roundIdx + 1} / ${total} 轮</span>
          <span class="game-chip m01-live-chip" data-role="live">已装 0 个</span>
          <span class="game-chip m01-goal-chip">${goal}</span>
          <button type="button" class="game-btn dark m01-listen" data-act="listen" aria-label="再听一遍题目">听题</button>
        </div>
        <div class="game-prompt m01-prompt">${r.prompt}</div>
        <div class="game-row m01-actions">
          ${buttons}
          <button type="button" class="game-btn primary m01-btn m01-confirm" data-act="confirm">确认装好了</button>
        </div>
        <div class="game-feedback-line m01-feedback" role="status" aria-live="polite"></div>
        <div class="game-sub m01-tip">${tip}</div>
      </div>`;
    this.elPrompt = this.ctx.root.querySelector<HTMLElement>(".m01-prompt");
    this.elLive = this.ctx.root.querySelector<HTMLElement>('[data-role="live"]');
    this.elFeedback = this.ctx.root.querySelector<HTMLElement>(".m01-feedback");
    this.elTip = this.ctx.root.querySelector<HTMLElement>(".m01-tip");
  }

  private setFeedback(text: string, tone: "good" | "bad" | "info" | ""): void {
    if (!this.elFeedback) return;
    this.elFeedback.textContent = text;
    this.elFeedback.classList.remove("is-good", "is-bad", "is-info");
    if (tone) this.elFeedback.classList.add(`is-${tone}`);
  }

  private syncVisibility(): void {
    for (let i = 0; i < this.treeFruits.length; i++) {
      this.treeFruits[i].visible = i >= this.picked && !(this.pendingTree.get(i) ?? 0);
    }
    for (let i = 0; i < this.editableFruits.length; i++) {
      this.editableFruits[i].visible = i < this.count && !(this.pendingCrate.get(i) ?? 0);
    }
    for (let i = 0; i < this.fixedFruits.length; i++) this.fixedFruits[i].visible = true;
    for (let i = 0; i < this.cartFruits.length; i++) {
      this.cartFruits[i].visible = i < this.removed && !(this.pendingCart.get(i) ?? 0);
    }
  }

  private refresh(): void {
    this.syncVisibility();
    if (this.editableLabel && this.roundGroup) {
      this.editableLabel = swapLabel(this.roundGroup, this.editableLabel, this.editableText, CRATE_LABEL_OPTS, this.editableLabelPos);
    }
    if (this.elLive) {
      this.elLive.textContent = this.editableText;
      this.elLive.classList.toggle("is-full", this.round.mode !== "mixed" && this.round.mode !== "inverse" && this.count === this.round.target);
    }
    this.updateButtons();
  }

  private updateButtons(): void {
    const play = this.phase === "play";
    const disabled: Record<string, boolean> = {
      pick: !play || this.picked >= this.round.treeAvail || this.count >= CRATE_SLOTS.length,
      return: !play || this.picked <= 0,
      cart: !play || this.cartCap <= 0 || this.removed >= this.cartCap || this.count <= 0,
      confirm: !play,
    };
    this.ctx.root.querySelectorAll<HTMLButtonElement>("[data-act]").forEach((btn) => {
      const act = btn.dataset.act ?? "";
      if (act in disabled) btn.disabled = disabled[act];
    });
  }

  // ---- interactions -------------------------------------------------------

  private info(message: string): void {
    this.setFeedback(message, "info");
    this.ctx.feedback(message, "info");
    this.ctx.sfx("tap");
  }

  private tryPick(): void {
    if (this.phase !== "play") return;
    if (this.picked >= this.round.treeAvail) {
      this.info("树上的果子都摘完啦！可以按“确认装好了”检查一下。");
      return;
    }
    if (this.count >= CRATE_SLOTS.length) {
      this.info("箱子装满啦，先按“确认装好了”检查一下。");
      return;
    }
    const treeSlot = this.picked;
    const crateSlot = this.count;
    this.picked += 1;
    this.incPending(this.pendingCrate, crateSlot);
    const from = this.treeWorld[treeSlot];
    const to = this.editableWorld[crateSlot];
    if (from && to) {
      this.spawnFlyer(this.round.fruit, from, to, 0.36, () => {
        this.decPending(this.pendingCrate, crateSlot);
        this.syncVisibility();
      });
    } else {
      this.decPending(this.pendingCrate, crateSlot);
    }
    this.ctx.sfx("pop");
    this.setFeedback("", "");
    this.refresh();
  }

  private tryReturn(): void {
    if (this.phase !== "play") return;
    if (this.picked <= 0) {
      if (this.round.mode === "compare") {
        this.info("右箱原来的果子先不动，摘树上的果子把右箱补到 16 个吧。");
      } else {
        this.info("箱子里没有可以放回的果子啦。");
      }
      return;
    }
    const oldCount = this.count;
    const crateSlot = oldCount - 1;
    this.picked -= 1;
    const treeSlot = this.picked;
    this.incPending(this.pendingTree, treeSlot);
    const from = this.editableWorld[crateSlot];
    const to = this.treeWorld[treeSlot];
    if (from && to) {
      this.spawnFlyer(this.round.fruit, from, to, 0.32, () => {
        this.decPending(this.pendingTree, treeSlot);
        this.syncVisibility();
      });
    } else {
      this.decPending(this.pendingTree, treeSlot);
    }
    this.ctx.sfx("tap");
    this.setFeedback("", "");
    this.refresh();
  }

  private tryCart(): void {
    if (this.phase !== "play") return;
    const cap = this.cartCap;
    if (cap <= 0) return;
    if (this.removed >= cap) {
      this.info(`小车已经装满 ${cap} 个啦，不能再装喽。`);
      return;
    }
    if (this.count <= 0) {
      this.info("箱子里没有果子可以运走了。");
      return;
    }
    const oldCount = this.count;
    const crateSlot = oldCount - 1;
    this.removed += 1;
    const cartSlot = this.removed - 1;
    this.incPending(this.pendingCart, cartSlot);
    const from = this.editableWorld[crateSlot];
    const to = this.cartWorld[cartSlot];
    if (from && to) {
      this.spawnFlyer(this.round.fruit, from, to, 0.42, () => {
        this.decPending(this.pendingCart, cartSlot);
        this.syncVisibility();
      });
    } else {
      this.decPending(this.pendingCart, cartSlot);
    }
    this.ctx.sfx("whoosh");
    this.setFeedback("", "");
    this.refresh();
  }

  private tryCrateTap(): void {
    if (this.phase !== "play") return;
    if (this.round.mode === "mixed" || this.round.mode === "inverse") this.tryCart();
    else this.tryReturn();
  }

  private evaluate(): { correct: boolean; message: string } {
    const r = this.round;
    const c = this.count;
    const p = this.picked;
    const removed = this.removed;
    const name = fruitLabel(r.fruit);
    switch (r.mode) {
      case "fill": {
        if (c === r.target) return { correct: true, message: r.learn };
        if (c < r.target) {
          return {
            correct: false,
            message: `箱里有 ${c} 个，要装 ${r.target} 个，还差 ${r.target - c} 个。再摘 ${r.target - c} 个试试。`,
          };
        }
        return {
          correct: false,
          message: `箱里有 ${c} 个，比要装的 ${r.target} 个多了 ${c - r.target} 个。点箱里的${name}（或按“放回一个”），放回 ${c - r.target} 个吧。`,
        };
      }
      case "split": {
        const left = r.leftGiven ?? 0;
        const need = r.target;
        const sum = left + c;
        if (c === need) return { correct: true, message: r.learn };
        if (c < need) {
          return {
            correct: false,
            message: `左箱 ${left} 个 + 右箱 ${c} 个 = ${sum} 个，比 ${r.total} 个少 ${(r.total ?? 0) - sum} 个。右箱再摘 ${need - c} 个。`,
          };
        }
        return {
          correct: false,
          message: `左箱 ${left} 个 + 右箱 ${c} 个 = ${sum} 个，比 ${r.total} 个多 ${sum - (r.total ?? 0)} 个。从右箱拿出 ${c - need} 个。`,
        };
      }
      case "compare": {
        const target = r.target;
        if (c === target) return { correct: true, message: r.learn };
        if (c < target) {
          return {
            correct: false,
            message: `右箱 ${c} 个，对照箱 ${target} 个，还差 ${target - c} 个。再摘 ${target - c} 个试试。`,
          };
        }
        return {
          correct: false,
          message: `右箱 ${c} 个，比对照箱的 ${target} 个多了 ${c - target} 个。放回 ${c - target} 个吧。`,
        };
      }
      case "mixed": {
        const rem = r.remove ?? 0;
        const add = r.add ?? 0;
        if (removed !== rem) {
          return {
            correct: false,
            message: `故事里要先运走 ${rem} 个。现在小车上有 ${removed} 个，还差 ${rem - removed} 个要装车。`,
          };
        }
        if (p !== add) {
          if (p < add) {
            return {
              correct: false,
              message: `运走 ${rem} 个啦！故事里又摘来 ${add} 个，现在只摘来 ${p} 个，还差 ${add - p} 个。`,
            };
          }
          return {
            correct: false,
            message: `摘多了：故事里又摘来 ${add} 个，现在摘来 ${p} 个。放回 ${p - add} 个到树上吧。`,
          };
        }
        if (c === r.target) return { correct: true, message: r.learn };
        return { correct: false, message: `箱里有 ${c} 个，目标是 ${r.target} 个，再检查一下。` };
      }
      case "inverse": {
        const rem = r.remove ?? 0;
        if (removed !== rem) {
          return {
            correct: false,
            message: `先按故事把 ${rem} 个${name}装上车运走：现在小车上有 ${removed} 个，还差 ${rem - removed} 个。`,
          };
        }
        if (c === r.target) return { correct: true, message: r.learn };
        if (c < r.target) {
          return {
            correct: false,
            message: `箱里现在有 ${c} 个，比 ${r.target} 个少 ${r.target - c} 个。再摘 ${r.target - c} 个试试。`,
          };
        }
        return {
          correct: false,
          message: `箱里现在有 ${c} 个，比 ${r.target} 个多 ${c - r.target} 个。放回 ${c - r.target} 个试试。`,
        };
      }
      default:
        return { correct: false, message: "再检查一下箱里的数量吧。" };
    }
  }

  private confirm(): void {
    if (this.phase !== "play") return;
    const res = this.evaluate();
    if (!res.correct) {
      this.errorsThisRound += 1;
      this.setFeedback(res.message, "bad");
      this.ctx.feedback(res.message, "info");
      this.ctx.sfx("retry");
      this.refresh();
      return;
    }
    this.phase = "transition";
    this.locked = true;
    this.clearPulse();
    this.setFeedback(res.message, "good");
    this.ctx.feedback("装得正好！", "good");
    this.ctx.sfx("success");
    this.spawnBurst(new THREE.Vector3(0.08, 2.0, 0.7), [0xffd35c, 0xff8a5c, 0x7fd48a, 0xfff4d8], 20);
    this.ctx.recordEvidence(this.errorsThisRound === 0 ? "independent" : "corrected", {
      errors: this.errorsThisRound,
      tags: ["m01-orchard", this.round.mode, this.round.tag],
    });
    this.updateButtons();
    this.later(() => this.advance(), 1150);
  }

  private advance(): void {
    if (this.phase !== "transition") return;
    if (this.roundIdx + 1 < this.rounds.length) {
      this.startRound(this.roundIdx + 1);
      return;
    }
    this.phase = "finished";
    this.locked = true;
    this.ctx.finish();
  }

  // ---- hints --------------------------------------------------------------

  requestHint(level: HintLevel): string {
    if (this.phase !== "play") return "这一轮已经完成啦，继续下一轮吧。";
    const r = this.round;
    const c = this.count;
    let text = "";
    if (r.mode === "fill") {
      if (level === 1) text = `看看木牌：箱子要装 ${r.target} 个。再数一数树上的果子，一颗一颗摘进箱子。`;
      else if (level === 2) text = `摘进 1 个，箱里的数就多 1；放回 1 个，就少 1。装到 ${r.target} 个就停下。`;
      else if (c < r.target) text = `箱里现在有 ${c} 个，还差 ${r.target} − ${c} = ${r.target - c} 个。再摘 ${r.target - c} 个，就正好 ${r.target} 个。`;
      else if (c > r.target) text = `箱里已经有 ${c} 个了，比 ${r.target} 个多 ${c - r.target} 个。先放回 ${c - r.target} 个。`;
      else text = `正好 ${r.target} 个！按“确认装好了”吧。`;
    } else if (r.mode === "split") {
      const left = r.leftGiven ?? 0;
      const need = r.target;
      if (level === 1) text = `木牌上写着“一共 ${r.total} 个”，左箱有 ${left} 个，右箱要装剩下的部分。`;
      else if (level === 2) text = `左箱的个数 + 右箱的个数 = 总数。右箱的个数 = 总数 − 左箱的个数。`;
      else if (c < need) text = `${r.total} − ${left} = ${need}，右箱要装 ${need} 个。现在右箱有 ${c} 个，还差 ${need - c} 个。`;
      else if (c > need) text = `${r.total} − ${left} = ${need}，右箱要装 ${need} 个。现在有 ${c} 个，多了 ${c - need} 个，拿出 ${c - need} 个。`;
      else text = `${left} + ${need} = ${r.total}，右箱正好 ${need} 个，按“确认装好了”吧。`;
    } else if (r.mode === "compare") {
      const target = r.target;
      if (level === 1) text = `让右箱和对照箱一样多。对照箱里有 ${target} 个，右箱原来有 ${r.start} 个。`;
      else if (level === 2) text = `右箱已有 ${r.start} 个，还差 ${target} − ${r.start} 个。`;
      else if (c < target) text = `${target} − ${r.start} = ${r.add}，再摘 ${r.add} 个。现在已摘 ${this.picked} 个，还差 ${target - c} 个。`;
      else if (c > target) text = `右箱现在有 ${c} 个，比对照箱多 ${c - target} 个，放回 ${c - target} 个。`;
      else text = `${r.start} + ${r.add} = ${target}，右箱正好和对照箱一样多，按“确认装好了”吧。`;
    } else if (r.mode === "mixed") {
      const rem = r.remove ?? 0;
      const add = r.add ?? 0;
      if (level === 1) text = "先把故事里的两个动作找出来：运走几个？又摘来几个？小车的牌子和树上的果子会提醒你。";
      else if (level === 2) text = `原有 − 运走 + 又摘来 = 现在。先算 ${r.start} − ${rem}，再加上 ${add}。`;
      else text = `${r.start} − ${rem} = ${r.start - rem}，${r.start - rem} + ${add} = ${r.target}。先装车运走 ${rem} 个，再摘来 ${add} 个，箱里就有 ${r.target} 个。`;
    } else {
      const rem = r.remove ?? 0;
      if (level === 1) text = `先把 ${rem} 个装上车运走。然后看箱里现在有几个，再补到 ${r.target} 个。`;
      else if (level === 2) text = `倒着推：现在的 ${r.target} 个 + 运走的 ${rem} 个 − 原来的 ${r.start} 个 = 又摘来的个数。`;
      else text = `${r.target} + ${rem} − ${r.start} = ${r.add}，又摘来 ${r.add} 个。运走 ${rem} 个后，再摘到箱里正好有 ${r.target} 个。`;
    }
    // 3D 指向：高亮木牌和关键容器
    const focus: THREE.Object3D[] = [];
    if (this.signSprite) focus.push(this.signSprite);
    if (this.editableLabel) focus.push(this.editableLabel);
    if (r.mode === "mixed" || r.mode === "inverse") {
      if (this.cartLabel) focus.push(this.cartLabel);
    } else if (this.fixedLabel) {
      focus.push(this.fixedLabel);
    }
    this.setPulse(focus, 4000);
    return text;
  }

  // ---- animation ----------------------------------------------------------

  private setPulse(objs: THREE.Object3D[], ms: number): void {
    this.clearPulse();
    const list = objs.filter((o) => !!o).map((obj) => ({ obj, base: obj.scale.clone() }));
    if (!list.length) return;
    this.pulse = { objs: list, until: this.clock + ms / 1000 };
  }

  private clearPulse(): void {
    if (!this.pulse) return;
    for (const p of this.pulse.objs) p.obj.scale.copy(p.base);
    this.pulse = null;
  }

  private spawnFlyer(kind: FruitKind, from: THREE.Vector3, to: THREE.Vector3, dur: number, onDone: () => void): void {
    if (!this.roundGroup) return;
    const obj = buildFruit(kind);
    obj.position.copy(from);
    obj.scale.setScalar(0.92);
    this.roundGroup.add(obj);
    this.flyers.push({ obj, from: from.clone(), to: to.clone(), start: this.clock, dur, arc: 0.95, onDone });
  }

  private spawnBurst(at: THREE.Vector3, colors: number[], count: number): void {
    if (!this.roundGroup) return;
    const group = new THREE.Group();
    group.position.copy(at);
    this.roundGroup.add(group);
    const geo = new THREE.OctahedronGeometry(0.075, 0);
    const mats = colors.map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
    const parts: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
    for (let i = 0; i < count; i++) {
      const mat = mats[i % mats.length];
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((Math.random() - 0.5) * 0.7, Math.random() * 0.25, (Math.random() - 0.5) * 0.5);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = 1.2 + Math.random() * 1.9;
      parts.push({
        mesh,
        v: new THREE.Vector3(Math.cos(angle) * speed, 2.3 + Math.random() * 2.2, Math.sin(angle) * speed * 0.6),
        spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      });
      group.add(mesh);
    }
    this.bursts.push({ group, parts, mats, start: this.clock, dur: 1.05 });
  }

  update(dt: number, elapsed: number): void {
    this.clock = elapsed;
    // flying fruits
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      const t = clamp((elapsed - f.start) / f.dur, 0, 1);
      const e = t * t * (3 - 2 * t);
      f.obj.position.lerpVectors(f.from, f.to, e);
      f.obj.position.y += Math.sin(Math.PI * t) * f.arc;
      f.obj.rotation.y += dt * 9;
      f.obj.rotation.x = Math.sin(Math.PI * t) * 0.6;
      const s = 0.92 + 0.14 * Math.sin(Math.PI * t);
      f.obj.scale.setScalar(s);
      if (t >= 1) {
        this.flyers.splice(i, 1);
        this.roundGroup?.remove(f.obj);
        disposeThree(f.obj);
        f.onDone();
      }
    }
    // celebration bursts
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      const t = clamp((elapsed - b.start) / b.dur, 0, 1);
      for (const p of b.parts) {
        p.v.y -= 6.5 * dt;
        p.mesh.position.addScaledVector(p.v, dt);
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
        p.mesh.scale.setScalar(Math.max(0.01, 1 - t * t));
      }
      for (const m of b.mats) m.opacity = 1 - t * t;
      if (t >= 1) {
        this.bursts.splice(i, 1);
        this.roundGroup?.remove(b.group);
        disposeThree(b.group);
      }
    }
    // hint pulse
    if (this.pulse) {
      if (elapsed > this.pulse.until) {
        this.clearPulse();
      } else {
        const k = 1 + 0.07 * Math.sin(elapsed * 7);
        for (const p of this.pulse.objs) p.obj.scale.set(p.base.x * k, p.base.y * k, p.base.z * k);
      }
    }
  }
}

const M01_CSS = `
.m01-panel{display:flex;flex-direction:column;gap:7px;width:100%}
.m01-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.m01-chips .game-chip{white-space:nowrap}
.m01-live-chip{font-weight:700}
.m01-live-chip.is-full{background:#e6f6ec !important;color:#1f7a4d !important;border-color:#8fcfaa !important}
.m01-goal-chip{background:#fff4dc !important;color:#7a4a1c !important}
.m01-listen{margin-left:auto;padding:3px 12px;min-height:30px;font-size:12px;line-height:1.3;border-radius:999px}
.m01-prompt{font-size:16px;line-height:1.5}
.m01-actions{gap:8px}
.m01-btn{flex:1 1 116px;min-height:44px;white-space:nowrap}
.m01-confirm{flex:1.25 1 150px}
.m01-feedback{min-height:1.35em;font-size:13px;line-height:1.45}
.m01-feedback.is-good{color:#1f7a4d;font-weight:600}
.m01-feedback.is-bad{color:#b4452f}
.m01-feedback.is-info{color:#6b5a3e}
.m01-tip{font-size:11.5px;line-height:1.45;opacity:.78}
@media (max-width:420px){
  .m01-prompt{font-size:15px}
  .m01-btn{flex:1 1 96px;min-height:42px;font-size:13px;padding-left:8px;padding-right:8px}
  .m01-confirm{flex:1.4 1 128px}
}
`;

// ---------------------------------------------------------------------------
// M-03 几何搭建师 · content data
// ---------------------------------------------------------------------------

interface BuilderShape {
  L: number;
  W: number;
  H: number;
}

interface BuilderQuestion {
  prompt: string;
  sub: string;
  options: string[];
  answer: number;
  /** Feedback when a wrong option is chosen (without giving the answer away). */
  retry: string;
  explain: string;
  hintL1: string;
  hintL2: string;
  hintL3: string;
  /** Animate the finished cuboid splitting into two halves (4x2x1 -> 2x2x1). */
  split?: boolean;
  tag: string;
}

interface BuilderRound {
  /** Explicit cuboid target (any position / 90 degree rotated footprint accepted). */
  target?: BuilderShape;
  /** Open target: any rectangular prism with this volume, excluding `exclude`. */
  volumeTarget?: number;
  exclude?: BuilderShape;
  prompt: string;
  sub: string;
  signA: string;
  signB: string;
  hintL1: string;
  hintL2: string;
  hintL3: string;
  question?: BuilderQuestion;
  learn: string;
  tag: string;
}

const M03_ROUNDS: Record<string, BuilderRound[]> = {
  "m03-m1": [
    {
      target: { L: 2, W: 2, H: 2 },
      prompt: "先搭一座 2×2×2 的小仓库：长 2 格、宽 2 格、高 2 层。搭好后按“确认搭建”，看看一共用了几个方块。",
      sub: "长 × 宽 × 高 = 2 × 2 × 2。每一层都要铺满，每一列一样高，才是完整的长方体。",
      signA: "蓝图：2 × 2 × 2",
      signB: "一层一层往上叠",
      hintL1: "看看蓝图：长 2、宽 2、高 2。先用“放置方块”铺满第一层。",
      hintL2: "每层有 2×2 = 4 个方块；有 2 层，就是 2 个 4。",
      hintL3: "先铺 2×2 一层（4 个），再在上面同样放 4 个，一共 8 个方块。",
      learn: "2×2×2 一共 8 个方块，体积是 8。",
      tag: "volume-2x2x2",
    },
    {
      target: { L: 2, W: 2, H: 1 },
      prompt: "仓库要矮一层：长 2 格、宽 2 格、高 1 层。搭好后按“确认搭建”，再数一数一共几个方块、体积是多少。",
      sub: "长 × 宽 × 高 = 2 × 2 × 1。只有一层，把底面铺满就好。",
      signA: "蓝图：2 × 2 × 1",
      signB: "矮了一层，体积是多少？",
      hintL1: "只有 1 层，把 2×2 的底面铺满。",
      hintL2: "体积 = 长 × 宽 × 高 = 2 × 2 × 1。",
      hintL3: "2 × 2 × 1 = 4，一共 4 个方块，体积是 4。",
      learn: "2×2×1 一共 4 个方块，体积是 4。",
      tag: "volume-2x2x1",
    },
    {
      volumeTarget: 8,
      exclude: { L: 2, W: 2, H: 2 },
      prompt: "挑战：搭一个体积是 8 的长方体，但形状要和 2×2×2 的正方体不一样！可以是长长的、扁扁的，只要每一层铺满、每一列一样高。",
      sub: "体积 = 8，就是一共用 8 个方块。每一层铺满、每一列一样高，不能缺角；形状不能是 2×2×2。",
      signA: "挑战：体积 = 8",
      signB: "换个形状，不要 2×2×2",
      hintL1: "8 个方块可以怎么摆？试试 4×2×1 或 1×4×2。",
      hintL2: "每一层都要铺满同样多的格子，每一列一样高，不能缺角。",
      hintL3: "可以搭 4×2×1（长 4、宽 2、高 1）：4×2×1 = 8。也可以搭 1×4×2。",
      learn: "",
      tag: "volume-8-any-shape",
    },
  ],
  "m03-m2": [
    {
      target: { L: 3, W: 2, H: 2 },
      prompt: "搭一座长方体仓库：长 3 格、宽 2 格、高 2 层（3×2×2）。搭好后，算一算给它的表面刷漆，一共要刷多少平方分米？",
      sub: "先搭出 3×2×2，再算上、下、前、后、左、右 6 个面的面积之和。",
      signA: "蓝图：3 × 2 × 2",
      signB: "搭好后，算一算表面积",
      hintL1: "先铺满长 3、宽 2 的一层（6 个方块），再往上叠一层。",
      hintL2: "每层 3×2 = 6 个，有 2 层：6×2 = 12 个方块，体积是 12。",
      hintL3: "先铺 3×2 = 6 个，再叠一层 6 个，一共 12 个方块。",
      question: {
        prompt: "3×2×2 的长方体，表面积是多少平方分米？",
        sub: "表面积 = 上、下、前、后、左、右 6 个面的面积之和。",
        options: ["28", "32", "36"],
        answer: 1,
        retry: "再数一数 6 个面：上、下各 3×2，前、后各 3×2，左、右各 2×2。",
        explain: "上、下：3×2×2 = 12；前、后：3×2×2 = 12；左、右：2×2×2 = 8；12 + 12 + 8 = 32（平方分米）。",
        hintL1: "表面积是 6 个面的面积之和：上、下、前、后、左、右。",
        hintL2: "相对的面一样大：上、下各 3×2，前、后各 3×2，左、右各 2×2。",
        hintL3: "(3×2 + 3×2 + 2×2) × 2 = (6 + 6 + 4) × 2 = 32（平方分米）。",
        tag: "surface-full-3x2x2",
      },
      learn: "",
      tag: "build-3x2x2",
    },
    {
      target: { L: 3, W: 2, H: 2 },
      prompt: "仓库的地面不用刷漆，只刷四周的墙和屋顶。还是先搭一个 3×2×2 的长方体，再算一算要刷多少平方分米。",
      sub: "先搭出 3×2×2，再想清楚哪 5 个面要刷。",
      signA: "蓝图：3 × 2 × 2",
      signB: "地面不刷，只刷 5 个面",
      hintL1: "先搭 3×2×2：每层 3×2 个，一共 2 层。",
      hintL2: "每层 6 个，2 层就是 12 个方块。",
      hintL3: "先铺 3×2 = 6 个，再叠 6 个，一共 12 个方块。",
      question: {
        prompt: "只刷四周和屋顶（不刷地面），要刷多少平方分米？",
        sub: "一共 5 个面：顶面 + 前、后、左、右。",
        options: ["20", "26", "32"],
        answer: 1,
        retry: "别把地面算进去：先算 6 个面一共 32，再减去地面 3×2 = 6。",
        explain: "顶面 3×2 = 6；前、后 3×2×2 = 12；左、右 2×2×2 = 8；6 + 12 + 8 = 26（平方分米）。也可以是 32 − 6 = 26。",
        hintL1: "先想清楚哪些面不刷：只有地面不刷，其余 5 个面都要刷。",
        hintL2: "先算 6 个面的总面积 32，再减去地面 3×2 = 6。",
        hintL3: "32 − 6 = 26（平方分米）。",
        tag: "surface-open-bottom",
      },
      learn: "",
      tag: "build-3x2x2-open",
    },
    {
      target: { L: 4, W: 2, H: 2 },
      prompt: "仓库要加长 1 格：搭一个长 4、宽 2、高 2 的长方体（4×2×2），再算一算它的表面积。",
      sub: "长变成 4 了，每层有 4×2 个方块，一共 2 层。",
      signA: "蓝图：4 × 2 × 2",
      signB: "加长 1 格，表面积变了吗？",
      hintL1: "先铺满 4×2 = 8 个的一层，再往上叠 2 层。",
      hintL2: "每层 4×2 = 8 个，2 层就是 8×2 = 16 个方块。",
      hintL3: "先铺 4×2 = 8 个，再叠 8 个，一共 16 个方块。",
      question: {
        prompt: "4×2×2 的长方体，表面积是多少平方分米？",
        sub: "6 个面：上、下、前、后、左、右，一个都别漏掉。",
        options: ["32", "40", "48"],
        answer: 1,
        retry: "上、下各 4×2，前、后各 4×2，左、右各 2×2，检查一下有没有漏掉的面。",
        explain: "上、下：4×2×2 = 16；前、后：4×2×2 = 16；左、右：2×2×2 = 8；16 + 16 + 8 = 40（平方分米）。",
        hintL1: "6 个面都要算：上、下、前、后、左、右。",
        hintL2: "相对的面一样大：上、下各 4×2，前、后各 4×2，左、右各 2×2。",
        hintL3: "(4×2 + 4×2 + 2×2) × 2 = (8 + 8 + 4) × 2 = 40（平方分米）。",
        tag: "surface-full-4x2x2",
      },
      learn: "",
      tag: "build-4x2x2",
    },
  ],
  "m03-m3": [
    {
      target: { L: 4, W: 2, H: 1 },
      prompt: "挑战开始：搭一块长 4、宽 2、高 1 的薄板仓库（4×2×1），再算出它的表面积。",
      sub: "高只有 1 层：先铺 4×2 的底面，再算 6 个面的面积和。",
      signA: "蓝图：4 × 2 × 1",
      signB: "薄薄一层：先搭好，再算表面积",
      hintL1: "高只有 1 层，把 4×2 的底面铺满。",
      hintL2: "体积 = 4×2×1 = 8，一共 8 个方块。",
      hintL3: "先铺两行，每行 4 个，一共 8 个方块。",
      question: {
        prompt: "4×2×1 的长方体，表面积是多少平方分米？",
        sub: "6 个面：上、下、前、后、左、右。",
        options: ["24", "28", "32"],
        answer: 1,
        retry: "上、下各 4×2，前、后各 4×1，左、右各 2×1，再求和。",
        explain: "上、下：4×2×2 = 16；前、后：4×1×2 = 8；左、右：2×1×2 = 4；16 + 8 + 4 = 28（平方分米）。",
        hintL1: "6 个面：上、下，前、后，左、右，分别一样大。",
        hintL2: "上、下各 4×2，前、后各 4×1，左、右各 2×1。",
        hintL3: "(4×2 + 4×1 + 2×1) × 2 = (8 + 4 + 2) × 2 = 28（平方分米）。",
        tag: "surface-full-4x2x1",
      },
      learn: "",
      tag: "build-4x2x1",
    },
    {
      target: { L: 4, W: 2, H: 1 },
      prompt: "再搭一次 4×2×1。它和 2×2×2 的正方体体积都是 8，它们的表面积一样大吗？",
      sub: "搭好后，先算 4×2×1 的表面积，再和 2×2×2 的表面积比一比。",
      signA: "蓝图：4 × 2 × 1",
      signB: "体积都是 8，表面积一样吗？",
      hintL1: "先搭 4×2×1：高 1 层，把 4×2 的底面铺满。",
      hintL2: "每层 4×2 = 8 个，只有 1 层，一共 8 个方块。",
      hintL3: "两行，每行 4 个，一共 8 个方块。",
      question: {
        prompt: "4×2×1 和 2×2×2 的表面积，哪一个更大？",
        sub: "2×2×2 的表面积 = 24 平方分米（6 个面都是 2×2）。先算 4×2×1，再比一比。",
        options: ["4×2×1 更大", "一样大", "2×2×2 更大"],
        answer: 0,
        retry: "先算 4×2×1 的表面积，再和 24 比一比。",
        explain: "4×2×1 的表面积 = (4×2 + 4×1 + 2×1) × 2 = 28；2×2×2 的表面积 = 24。体积相同，表面积不一定相同，4×2×1 更大。",
        hintL1: "先算出 4×2×1 的表面积，再和 24 比一比。",
        hintL2: "上、下各 4×2，前、后各 4×1，左、右各 2×1，算出 6 个面的和。",
        hintL3: "4×2×1 的表面积是 28；28 > 24，所以 4×2×1 更大。",
        tag: "compare-surface-same-volume",
      },
      learn: "",
      tag: "build-4x2x1-compare",
    },
    {
      target: { L: 4, W: 2, H: 1 },
      prompt: "最后一次搭建：还是 4×2×1。搭好后，把它沿长边从中间切开，变成两个 2×2×1 的小长方体。每个小长方体的表面积是多少？",
      sub: "先搭 4×2×1；确认搭建后，仓库会真的沿长边切开。",
      signA: "蓝图：4 × 2 × 1",
      signB: "搭好后，沿长边切成两半",
      hintL1: "先搭 4×2×1：高 1 层，把 4×2 的底面铺满。",
      hintL2: "每层 4×2 = 8 个方块；切开后每半是 2×2×1。",
      hintL3: "两行，每行 4 个，一共 8 个方块。",
      question: {
        prompt: "切开后，每个 2×2×1 的小长方体表面积是多少平方分米？",
        sub: "小长方体：长 2、宽 2、高 1。切出来的新面不算在它的外表面里。",
        options: ["16", "20", "28"],
        answer: 0,
        retry: "切开后每个小长方体是 2×2×1：上、下各 2×2，前、后各 2×1，左、右各 2×1。",
        explain: "每个小长方体是 2×2×1：2×(2×2 + 2×1 + 2×1) = 2×(4 + 2 + 2) = 16（平方分米）。",
        hintL1: "切开后，每个小长方体长 2、宽 2、高 1。",
        hintL2: "2×2×1 的六个面：上、下各 2×2，前、后各 2×1，左、右各 2×1。",
        hintL3: "2×(2×2 + 2×1 + 2×1) = 2×(4 + 2 + 2) = 16（平方分米）。",
        split: true,
        tag: "surface-split-2x2x1",
      },
      learn: "",
      tag: "build-4x2x1-split",
    },
  ],
};

const M03_MISSIONS: MissionDef[] = [
  {
    id: "m03-m1",
    templateId: "m03",
    title: "方块小仓库",
    difficulty: 1,
    summary: "按长、宽、高搭出 2×2×2 和 2×2×1，数出体积，再挑战体积 8 的不同形状。",
    estimatedMinutes: 2,
    objectiveId: M03_OBJECTIVE,
    rounds: M03_ROUNDS["m03-m1"].length,
  },
  {
    id: "m03-m2",
    templateId: "m03",
    title: "长方体刷漆",
    difficulty: 2,
    summary: "搭出 3×2×2、4×2×2 等长方体，通过 6 个面的面积和计算表面积。",
    estimatedMinutes: 3,
    objectiveId: M03_OBJECTIVE,
    rounds: M03_ROUNDS["m03-m2"].length,
  },
  {
    id: "m03-m3",
    templateId: "m03",
    title: "薄板大挑战",
    difficulty: 3,
    summary: "搭出 4×2×1 薄板，比较体积相同时的表面积，并把长方体切开求小长方体的表面积。",
    estimatedMinutes: 3,
    objectiveId: M03_OBJECTIVE,
    rounds: M03_ROUNDS["m03-m3"].length,
  },
];

// ---------------------------------------------------------------------------
// M-03 几何搭建师 · constants & backdrop props
// ---------------------------------------------------------------------------

const GRID = 4;
const MAX_LAYERS = 3;
const CELL = 1.0;
const CUBE_SIZE = 0.94;
/** Top surface of the build pad; cubes sit on this height. */
const PAD_TOP = 0.37;
/** Cubes drop in quickly; while dropping they are not tap targets so they can
 *  never swallow a click meant for a neighbouring cell. */
const CUBE_DROP_TIME = 0.24;
const CUBE_DROP_HEIGHT = 0.85;

function cellX(cell: number): number {
  return (cell % GRID - 1.5) * CELL;
}

function cellZ(cell: number): number {
  return (Math.floor(cell / GRID) - 1.5) * CELL;
}

function cubeY(layer: number): number {
  return PAD_TOP + CUBE_SIZE / 2 + layer * CELL;
}

function addTrafficCone(root: THREE.Object3D, x: number, z: number, scale = 1): void {
  const g = new THREE.Group();
  const orange = new THREE.MeshStandardMaterial({ color: 0xf07b35, roughness: 0.7, flatShading: true });
  const white = new THREE.MeshStandardMaterial({ color: 0xfff4e2, roughness: 0.7, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0xb8571f, roughness: 0.85, flatShading: true });
  addBox(g, 0.5, 0.07, 0.5, 0, 0.035, 0, dark, false);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.72, 10), orange);
  cone.position.y = 0.43;
  cone.castShadow = true;
  g.add(cone);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.175, 0.16, 10), white);
  band.position.y = 0.43;
  g.add(band);
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  root.add(g);
}

function addPaintBucket(root: THREE.Object3D, x: number, z: number, paint: number): void {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xa9b2b8, roughness: 0.45, metalness: 0.45 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.46, 16), metal);
  body.position.y = 0.23;
  body.castShadow = true;
  g.add(body);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.035, 6, 18), metal);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.46;
  g.add(rim);
  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(0.235, 18),
    new THREE.MeshStandardMaterial({ color: paint, roughness: 0.35 }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.455;
  g.add(surface);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.022, 6, 18, Math.PI), metal);
  handle.position.y = 0.46;
  handle.rotation.y = 0.4;
  g.add(handle);
  g.position.set(x, 0, z);
  root.add(g);
}

function addSpareCubes(root: THREE.Object3D, x: number, z: number): void {
  const g = new THREE.Group();
  const colors = [0xd69a52, 0xe4ad65, 0xf0c07a];
  const places: [number, number, number, number][] = [
    [0, 0.31, 0, 0],
    [0, 0.93, 0, 1],
    [0.66, 0.31, 0.08, 2],
    [-0.62, 0.31, 0.1, 1],
  ];
  for (const [px, py, pz, ci] of places) {
    const mat = new THREE.MeshStandardMaterial({ color: colors[ci], roughness: 0.8, flatShading: true });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.58), mat);
    cube.position.set(px, py, pz);
    cube.rotation.y = px * 0.4;
    cube.castShadow = true;
    cube.receiveShadow = true;
    g.add(cube);
  }
  g.position.set(x, 0, z);
  root.add(g);
}

/** Building-site meadow: ground, distant trees, fence, paint buckets and cones. */
function addBuilderBackdrop(root: THREE.Group): void {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({ color: 0x93c777, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);
  const clearing = new THREE.Mesh(
    new THREE.CircleGeometry(9, 44),
    new THREE.MeshStandardMaterial({ color: 0xa9d486, roughness: 1 }),
  );
  clearing.rotation.x = -Math.PI / 2;
  clearing.position.set(0, 0.012, 0.4);
  clearing.scale.set(1.2, 1, 1);
  clearing.receiveShadow = true;
  root.add(clearing);
  const dirt = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshStandardMaterial({ color: 0xd2b27d, roughness: 1 }),
  );
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.set(0, 0.02, 0.2);
  dirt.scale.set(5.1, 4.5, 1);
  dirt.receiveShadow = true;
  root.add(dirt);
  addFence(root, -7.4, -12, 12, 1.5, 1.15);
  addBackgroundTree(root, -6.4, -5.6, 1.0, "apple");
  addBackgroundTree(root, 6.6, -6.0, 1.12, "orange");
  addBackgroundTree(root, -10.2, -8.8, 1.35, "pear");
  addBackgroundTree(root, 10.6, -9.2, 1.4, "apple");
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x5da454, roughness: 1, flatShading: true });
  for (const [bx, bz, br] of [
    [-4.6, -6.5, 0.7],
    [2.4, -6.9, 0.6],
    [5.2, -6.4, 0.72],
    [-8.6, -6.7, 0.8],
  ] as [number, number, number][]) {
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 1), bushMat);
    bush.position.set(bx, br * 0.62, bz);
    bush.scale.set(1.25, 0.85, 1);
    bush.castShadow = true;
    root.add(bush);
  }
  // construction props around (but not blocking) the pad
  addSpareCubes(root, -3.15, -1.55);
  addPaintBucket(root, 3.0, -0.75, 0x8bc6ff);
  addPaintBucket(root, 3.42, -1.28, 0xffe08a);
  addTrafficCone(root, -3.05, 1.85, 0.95);
  addTrafficCone(root, 3.0, 1.95, 0.95);
  const tufts: [number, number, number][] = [
    [-3.9, 2.7, 1.05],
    [3.9, 2.9, 1.05],
    [-4.6, -0.4, 1.15],
    [4.6, 0.5, 1.1],
    [-3.7, -3.1, 1.0],
    [4.1, -3.0, 1.0],
    [-1.6, 3.3, 0.8],
    [1.7, 3.4, 0.8],
  ];
  for (const [tx, tz, ts] of tufts) addTuft(root, tx, tz, ts);
  const flowers: [number, number, number][] = [
    [-4.4, 3.2, 0xf28aa8],
    [4.5, 3.3, 0xffe07a],
    [-5.2, 0.6, 0xfff4e0],
    [5.1, 1.7, 0xf28aa8],
  ];
  for (const [fx, fz, fc] of flowers) addFlower(root, fx, fz, fc, 0.95);
}

// ---------------------------------------------------------------------------
// M-03 几何搭建师 · game
// ---------------------------------------------------------------------------

const BUILDER_FIT: CameraFit = {
  contentW: 7.0,
  contentH: 6.2,
  center: new THREE.Vector3(0.0, 2.25, -0.1),
  // A fairly high, slightly angled view keeps taller columns from hiding
  // the tops of neighbouring cells, so stacking stays easy on touch screens.
  azimuth: 24,
  elevation: 48,
  fov: 40,
};

const M03_SIGN_OPTS: LabelOptions = {
  color: "#33281C",
  bg: "#FFF7E4",
  bgAlpha: 0.97,
  borderColor: "#BC8A4C",
  borderWidth: 4,
  fontPx: 58,
  height: 1.08,
  paddingX: 34,
  paddingY: 22,
  radius: 26,
};

interface CubeEntry {
  group: THREE.Group;
  cell: number;
  layer: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  bornAt: number;
  splitDx: number;
  splitDz: number;
}

interface ShapeInfo {
  L: number;
  W: number;
  H: number;
  volume: number;
  rectangular: boolean;
}

class BuilderGame extends BaseGame {
  private rounds: BuilderRound[];
  private roundIdx = 0;
  private round!: BuilderRound;
  private roundGroup: THREE.Group | null = null;
  private heights: number[] = new Array(GRID * GRID).fill(0);
  private cubeEntries: CubeEntry[] = [];
  private dying: { group: THREE.Group; start: number; baseY: number; baseScale: number }[] = [];
  private placedOrder: number[] = [];
  private mode: "add" | "remove" = "add";
  private phase: "build" | "question" | "transition" | "finished" = "build";
  private errorsThisRound = 0;
  private clock = 0;
  private timers = new Set<number>();
  private cellPlates: THREE.Mesh[] = [];
  private cubeGeo: THREE.BoxGeometry | null = null;
  private cubeEdgeGeo: THREE.EdgesGeometry | null = null;
  private cubeEdgeMat: THREE.LineBasicMaterial | null = null;
  private cubeMats: THREE.MeshStandardMaterial[] = [];
  private ghost: THREE.Group | null = null;
  private ghostMat: THREE.MeshStandardMaterial | null = null;
  private ghostEdgeMat: THREE.LineBasicMaterial | null = null;
  private hoverCell: number | null = null;
  private hoverRay = new THREE.Raycaster();
  private pointerV = new THREE.Vector2();
  private signSprite: THREE.Sprite | null = null;
  private pulse: { objs: { obj: THREE.Object3D; base: THREE.Vector3 }[]; until: number } | null = null;
  private bursts: {
    group: THREE.Group;
    parts: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 }[];
    mats: THREE.MeshBasicMaterial[];
    start: number;
    dur: number;
  }[] = [];
  private rootClick: ((ev: MouseEvent) => void) | null = null;
  private elPrompt: HTMLElement | null = null;
  private elSub: HTMLElement | null = null;
  private elLive: HTMLElement | null = null;
  private elGoal: HTMLElement | null = null;
  private elFeedback: HTMLElement | null = null;
  private elBuild: HTMLElement | null = null;
  private elQuiz: HTMLElement | null = null;
  private elOptions: HTMLElement | null = null;

  constructor(ctx: GameContext, rounds: BuilderRound[]) {
    super(ctx);
    this.rounds = rounds;
    const { scene, camera } = createGameScene(ctx.stage, {
      fov: 40,
      cameraPos: [8.5, 11, 13],
      lookAt: [0, 1.5, 0],
      skyTop: "#7fcfe8",
      skyBottom: "#fdf2d8",
    });
    this.scene = scene;
    this.camera = camera;
    addClouds(scene, 6, 12, 32, 11);
    addSkyDecor(scene);
  }

  start(): void {
    this.rootClick = (ev: MouseEvent) => {
      const el = ev.target as HTMLElement | null;
      if (!el) return;
      // Use a module-specific attribute: the app shell itself carries data-mode
      // on #app, so a generic [data-mode] closest() would walk up past the panel.
      const modeBtn = el.closest<HTMLElement>("[data-m03-mode]");
      if (modeBtn && this.ctx.root.contains(modeBtn) && !modeBtn.hasAttribute("disabled")) {
        this.setMode(modeBtn.dataset.m03Mode === "remove" ? "remove" : "add");
        return;
      }
      const optBtn = el.closest<HTMLElement>("[data-opt]");
      if (optBtn && this.ctx.root.contains(optBtn) && !optBtn.hasAttribute("disabled")) {
        this.answerOption(Number(optBtn.dataset.opt));
        return;
      }
      const actBtn = el.closest<HTMLElement>("[data-act]");
      if (!actBtn || !this.ctx.root.contains(actBtn) || actBtn.hasAttribute("disabled")) return;
      const act = actBtn.dataset.act;
      if (act === "confirm") this.confirmBuild();
      else if (act === "undo") this.undo();
      else if (act === "clear") this.clearAll();
    };
    this.ctx.root.addEventListener("click", this.rootClick);
    const tapCleanup = installTapPicker(
      this.ctx.stage.canvas,
      () => this.camera,
      () => this.activeTargets(),
      () => {},
      { enabled: () => this.phase === "build", hoverCursor: true },
    );
    this.cleanups.push(tapCleanup);
    const canvas = this.ctx.stage.canvas;
    const onMove = (ev: PointerEvent) => {
      if (this.phase !== "build") {
        this.hoverCell = null;
        this.updateGhost();
        return;
      }
      this.hoverCell = this.cellAtEvent(ev);
      this.updateGhost();
    };
    const onDown = (ev: PointerEvent) => {
      if (this.phase !== "build") return;
      this.hoverCell = this.cellAtEvent(ev);
      this.updateGhost();
    };
    const onLeave = () => {
      this.hoverCell = null;
      this.updateGhost();
    };
    canvas.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("pointerdown", onDown, { passive: true });
    canvas.addEventListener("pointerleave", onLeave, { passive: true });
    this.cleanups.push(() => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
    });
    this.startRound(0);
  }

  onResize(width: number, height: number): void {
    fitCamera(this.camera, this.ctx.root, width, height, BUILDER_FIT);
  }

  protected onDispose(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    if (this.rootClick) this.ctx.root.removeEventListener("click", this.rootClick);
    this.rootClick = null;
    this.clearPulse();
    this.bursts = [];
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
      this.roundGroup = null;
    }
    disposeThree(this.scene);
  }

  // ---- lifecycle ----------------------------------------------------------

  private startRound(index: number): void {
    this.roundIdx = index;
    this.round = this.rounds[index];
    this.errorsThisRound = 0;
    this.phase = "build";
    this.mode = "add";
    this.buildScene();
    this.buildUI();
    this.refreshHud();
    this.layoutCamera();
  }

  private layoutCamera(w?: number, h?: number): void {
    const width = w ?? this.ctx.stage.width;
    const height = h ?? this.ctx.stage.height;
    // The iso view of the 4x4 pad extends far towards the camera on tall
    // phone screens; pull back and aim lower there so the near corner of the
    // pad always clears the bottom panel.
    const narrow = width / Math.max(1, height) < 0.9;
    const fit: CameraFit = narrow
      ? { ...BUILDER_FIT, contentW: 6.9, contentH: 9.0, center: new THREE.Vector3(0, 0.9, 0.35) }
      : { ...BUILDER_FIT, contentW: 6.9, contentH: 7.1, center: new THREE.Vector3(0, 1.6, 0.2) };
    fitCamera(this.camera, this.ctx.root, width, height, fit);
  }

  private later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
  }

  private buildScene(): void {
    if (this.roundGroup) {
      this.scene.remove(this.roundGroup);
      disposeThree(this.roundGroup);
    }
    this.clearPulse();
    this.roundGroup = new THREE.Group();
    this.scene.add(this.roundGroup);
    const root = this.roundGroup;
    this.heights = new Array(GRID * GRID).fill(0);
    this.cubeEntries = [];
    this.dying = [];
    this.placedOrder = [];
    this.cellPlates = [];
    this.cubeMats = [];
    this.cubeGeo = null;
    this.cubeEdgeGeo = null;
    this.cubeEdgeMat = null;
    this.ghost = null;
    this.ghostMat = null;
    this.ghostEdgeMat = null;
    this.hoverCell = null;
    this.signSprite = null;
    this.bursts = [];

    addBuilderBackdrop(root);

    // raised wooden pad
    const baseMat = new THREE.MeshStandardMaterial({ color: 0xa8763f, roughness: 0.9, flatShading: true });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x82552b, roughness: 0.92, flatShading: true });
    const pad = addBox(root, 4.9, 0.34, 4.9, 0, 0.17, 0, baseMat);
    pad.receiveShadow = true;

    // 4x4 grid cells (checkerboard) — each plate is also a tap target
    for (let cell = 0; cell < GRID * GRID; cell++) {
      const col = cell % GRID;
      const row = Math.floor(cell / GRID);
      const mat = new THREE.MeshStandardMaterial({
        color: (col + row) % 2 === 0 ? 0xe9d7ad : 0xdfca9d,
        roughness: 0.88,
        flatShading: true,
      });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.06, 0.94), mat);
      plate.position.set(cellX(cell), PAD_TOP - 0.032, cellZ(cell));
      plate.receiveShadow = true;
      plate.userData.cellIndex = cell;
      setPickable(plate, () => this.handleCell(cell));
      root.add(plate);
      this.cellPlates.push(plate);
    }
    // frame around the pad
    for (const s of [-1, 1]) {
      addBox(root, 5.02, 0.11, 0.14, 0, PAD_TOP - 0.015, s * 2.44, darkMat, false);
      addBox(root, 0.14, 0.11, 5.02, s * 2.44, PAD_TOP - 0.015, 0, darkMat, false);
    }
    // little corner posts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) addBox(root, 0.2, 0.46, 0.2, sx * 2.44, 0.23, sz * 2.44, darkMat, false);
    }

    // shared cube assets for this round
    this.cubeGeo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
    this.cubeEdgeGeo = new THREE.EdgesGeometry(this.cubeGeo);
    this.cubeEdgeMat = new THREE.LineBasicMaterial({ color: 0x7c522c, transparent: true, opacity: 0.5 });
    const layerColors: [number, number][] = [
      [0xe4a45a, 0xd99a51],
      [0xefb96c, 0xe6ae62],
      [0xf8cf8d, 0xf0c483],
    ];
    for (let layer = 0; layer < MAX_LAYERS; layer++) {
      for (let parity = 0; parity < 2; parity++) {
        this.cubeMats.push(
          new THREE.MeshStandardMaterial({ color: layerColors[layer][parity], roughness: 0.82, metalness: 0.02, flatShading: true }),
        );
      }
    }

    // translucent placement / removal preview
    this.ghostMat = new THREE.MeshStandardMaterial({
      color: 0xffd35c,
      transparent: true,
      opacity: 0.42,
      roughness: 0.6,
      depthWrite: false,
      flatShading: true,
    });
    this.ghostEdgeMat = new THREE.LineBasicMaterial({ color: 0x8a5a20 });
    const ghost = new THREE.Group();
    const ghostMesh = new THREE.Mesh(this.cubeGeo, this.ghostMat);
    ghost.add(ghostMesh);
    ghost.add(new THREE.LineSegments(this.cubeEdgeGeo, this.ghostEdgeMat));
    ghost.visible = false;
    root.add(ghost);
    this.ghost = ghost;

    // blueprint sign on two posts
    const r = this.round;
    const postMat = new THREE.MeshStandardMaterial({ color: 0x9a6a3f, roughness: 0.92, flatShading: true });
    for (const s of [-1, 1]) addBox(root, 0.11, 3.72, 0.11, 0.35 + s * 1.05, 1.86, -2.95, postMat, false);
    addBox(root, 2.5, 0.1, 0.1, 0.35, 3.68, -2.95, postMat, false);
    this.signSprite = addLabel(root, `${r.signA}\n${r.signB}`, M03_SIGN_OPTS, 0.35, 4.32, -2.88);
    this.updateGhost();
  }

  private buildUI(): void {
    const r = this.round;
    const total = this.rounds.length;
    const goal = r.target ? `目标 ${r.target.L}×${r.target.W}×${r.target.H}` : `目标 体积 ${r.volumeTarget ?? 8}`;
    this.ctx.root.innerHTML = `
      <style>${M03_CSS}</style>
      <div class="game-panel m03-panel">
        <div class="m03-chips">
          <span class="game-chip m03-round-chip">第 ${this.roundIdx + 1} / ${total} 轮</span>
          <span class="game-chip m03-live-chip" data-role="live">已放 0 个方块</span>
          <span class="game-chip m03-goal-chip">${goal}</span>
        </div>
        <div class="game-prompt m03-prompt">${r.prompt}</div>
        <div class="game-sub m03-sub">${r.sub}</div>
        <div class="m03-build">
          <div class="game-row m03-modes" role="group" aria-label="搭建模式">
            <button type="button" class="game-btn m03-mode" data-m03-mode="add" aria-pressed="true">＋ 放置方块</button>
            <button type="button" class="game-btn m03-mode" data-m03-mode="remove" aria-pressed="false">－ 拆除方块</button>
          </div>
          <div class="game-row m03-actions">
            <button type="button" class="game-btn primary m03-confirm" data-act="confirm">确认搭建</button>
            <button type="button" class="game-btn dark m03-act" data-act="undo">撤销一步</button>
            <button type="button" class="game-btn dark m03-act" data-act="clear">清空重搭</button>
          </div>
          <div class="game-sub m03-tip">点格子放方块（自动叠高）；切到“拆除方块”再点方块即可移除。手机上也可以直接点 3D 格子和方块。</div>
        </div>
        <div class="m03-quiz m03-off">
          <div class="game-options m03-options" role="group" aria-label="表面积选项"></div>
        </div>
        <div class="game-feedback-line m03-feedback" role="status" aria-live="polite"></div>
      </div>`;
    this.elPrompt = this.ctx.root.querySelector<HTMLElement>(".m03-prompt");
    this.elSub = this.ctx.root.querySelector<HTMLElement>(".m03-sub");
    this.elLive = this.ctx.root.querySelector<HTMLElement>('[data-role="live"]');
    this.elGoal = this.ctx.root.querySelector<HTMLElement>(".m03-goal-chip");
    this.elFeedback = this.ctx.root.querySelector<HTMLElement>(".m03-feedback");
    this.elBuild = this.ctx.root.querySelector<HTMLElement>(".m03-build");
    this.elQuiz = this.ctx.root.querySelector<HTMLElement>(".m03-quiz");
    this.elOptions = this.ctx.root.querySelector<HTMLElement>(".m03-options");
  }

  private volume(): number {
    let v = 0;
    for (const h of this.heights) v += h;
    return v;
  }

  private setFeedback(text: string, tone: "good" | "bad" | "info" | ""): void {
    if (!this.elFeedback) return;
    this.elFeedback.textContent = text;
    this.elFeedback.classList.remove("is-good", "is-bad", "is-info");
    if (tone) this.elFeedback.classList.add(`is-${tone}`);
  }

  private info(message: string): void {
    this.setFeedback(message, "info");
    this.ctx.sfx("tap");
  }

  private refreshHud(): void {
    const vol = this.volume();
    const buildPhase = this.phase === "build";
    if (this.elLive) {
      this.elLive.textContent = `已放 ${vol} 个方块`;
      this.elLive.classList.toggle("is-full", vol > 0 && this.phase !== "build");
    }
    if (this.elGoal) {
      const r = this.round;
      this.elGoal.textContent = r.target ? `目标 ${r.target.L}×${r.target.W}×${r.target.H}` : `目标 体积 ${r.volumeTarget ?? 8}`;
    }
    this.ctx.root.querySelectorAll<HTMLButtonElement>("[data-m03-mode]").forEach((btn) => {
      const on = btn.dataset.m03Mode === this.mode;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.disabled = !buildPhase;
    });
    this.ctx.root.querySelectorAll<HTMLButtonElement>("[data-act]").forEach((btn) => {
      const act = btn.dataset.act;
      if (act === "confirm") btn.disabled = !buildPhase;
      else if (act === "undo") btn.disabled = !buildPhase || this.placedOrder.length === 0;
      else if (act === "clear") btn.disabled = !buildPhase || vol === 0;
    });
    this.updateGhost();
  }

  // ---- 3D interactions ----------------------------------------------------

  /** Tap targets: every ground plate plus cubes that have finished dropping. */
  private activeTargets(): THREE.Object3D[] {
    const out: THREE.Object3D[] = this.cellPlates.slice();
    for (const entry of this.cubeEntries) {
      if (this.clock - entry.bornAt >= CUBE_DROP_TIME) out.push(entry.group);
    }
    return out;
  }

  private cellAtEvent(ev: PointerEvent): number | null {
    const canvas = this.ctx.stage.canvas;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerV.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this.hoverRay.setFromCamera(this.pointerV, this.camera);
    const hits = this.hoverRay.intersectObjects(this.activeTargets(), true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (typeof obj.userData.cellIndex === "number") return obj.userData.cellIndex as number;
        obj = obj.parent;
      }
    }
    return null;
  }

  private updateGhost(): void {
    const ghost = this.ghost;
    if (!ghost || !this.ghostMat || !this.ghostEdgeMat) return;
    if (this.phase !== "build" || this.hoverCell === null) {
      ghost.visible = false;
      return;
    }
    const cell = this.hoverCell;
    const h = this.heights[cell] ?? 0;
    if (this.mode === "add") {
      if (h >= MAX_LAYERS) {
        ghost.visible = false;
        return;
      }
      ghost.position.set(cellX(cell), cubeY(h), cellZ(cell));
      this.ghostMat.color.setHex(0xffd35c);
      this.ghostMat.opacity = 0.42;
      this.ghostEdgeMat.color.setHex(0x8a5a20);
    } else {
      if (h <= 0) {
        ghost.visible = false;
        return;
      }
      ghost.position.set(cellX(cell), cubeY(h - 1), cellZ(cell));
      this.ghostMat.color.setHex(0xff7a5c);
      this.ghostMat.opacity = 0.4;
      this.ghostEdgeMat.color.setHex(0x9a321c);
    }
    ghost.visible = true;
  }

  private setMode(mode: "add" | "remove"): void {
    if (this.phase !== "build") return;
    if (this.mode === mode) return;
    this.mode = mode;
    this.ctx.sfx("tap");
    this.setFeedback(
      mode === "add"
        ? "放置模式：点网格格子放方块，会自动叠到这一列的最上面。"
        : "拆除模式：点方块拆掉这一列最上面的一块。",
      "info",
    );
    this.refreshHud();
  }

  private handleCell(cell: number): void {
    if (this.phase !== "build") return;
    if (this.mode === "add") this.addCube(cell);
    else this.removeCube(cell);
  }

  private addCube(cell: number): void {
    if (this.phase !== "build") return;
    if (!this.roundGroup || !this.cubeGeo) return;
    const h = this.heights[cell] ?? 0;
    if (h >= MAX_LAYERS) {
      this.info("这一列已经叠到最高 3 层啦，可以换一格，或切到“拆除方块”拆掉一些。");
      return;
    }
    this.heights[cell] = h + 1;
    this.placedOrder.push(cell);
    const layer = h;
    const col = cell % GRID;
    const row = Math.floor(cell / GRID);
    const px = cellX(cell);
    const pz = cellZ(cell);
    const py = cubeY(layer);
    const group = new THREE.Group();
    group.position.set(px, py + CUBE_DROP_HEIGHT, pz);
    group.userData.cellIndex = cell;
    const mat = this.cubeMats[(layer * 2 + ((col + row) % 2)) % this.cubeMats.length];
    const mesh = new THREE.Mesh(this.cubeGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (this.cubeEdgeGeo && this.cubeEdgeMat) {
      const edges = new THREE.LineSegments(this.cubeEdgeGeo, this.cubeEdgeMat);
      // Line raycasting uses a 1-unit threshold, which would make a cube's
      // outline "hit" clicks on neighbouring cells. Outlines are decoration.
      edges.raycast = () => {};
      group.add(edges);
    }
    setPickable(group, () => this.handleCell(cell));
    this.roundGroup.add(group);
    this.cubeEntries.push({ group, cell, layer, baseX: px, baseY: py, baseZ: pz, bornAt: this.clock, splitDx: 0, splitDz: 0 });
    this.ctx.sfx("pop");
    this.setFeedback("", "");
    this.refreshHud();
  }

  private removeCube(cell: number): void {
    if (this.phase !== "build") return;
    const h = this.heights[cell] ?? 0;
    if (h <= 0) {
      this.info("这里还没有方块可以拆。先切到“放置方块”来搭吧。");
      return;
    }
    const idx = this.cubeEntries.findIndex((e) => e.cell === cell && e.layer === h - 1);
    if (idx >= 0) {
      const [entry] = this.cubeEntries.splice(idx, 1);
      this.dying.push({
        group: entry.group,
        start: this.clock,
        baseY: entry.group.position.y,
        baseScale: entry.group.scale.x,
      });
    }
    this.heights[cell] = h - 1;
    for (let i = this.placedOrder.length - 1; i >= 0; i--) {
      if (this.placedOrder[i] === cell) {
        this.placedOrder.splice(i, 1);
        break;
      }
    }
    this.ctx.sfx("whoosh");
    this.setFeedback("", "");
    this.refreshHud();
  }

  private undo(): void {
    if (this.phase !== "build") return;
    if (!this.placedOrder.length) {
      this.info("还没有放方块，先放一块吧。");
      return;
    }
    this.removeCube(this.placedOrder[this.placedOrder.length - 1]);
  }

  private clearAll(): void {
    if (this.phase !== "build" || !this.roundGroup) return;
    for (const entry of this.cubeEntries) {
      this.dying.push({ group: entry.group, start: this.clock, baseY: entry.group.position.y, baseScale: entry.group.scale.x });
    }
    this.cubeEntries = [];
    this.heights.fill(0);
    this.placedOrder = [];
    this.ctx.sfx("whoosh");
    this.setFeedback("场地清空了，重新搭一搭吧。", "info");
    this.refreshHud();
  }

  private analyze(): ShapeInfo {
    let minC = GRID;
    let maxC = -1;
    let minR = GRID;
    let maxR = -1;
    let vol = 0;
    for (let cell = 0; cell < GRID * GRID; cell++) {
      const h = this.heights[cell];
      if (h > 0) {
        const c = cell % GRID;
        const r = Math.floor(cell / GRID);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        vol += h;
      }
    }
    if (vol === 0) return { L: 0, W: 0, H: 0, volume: 0, rectangular: false };
    const L = maxC - minC + 1;
    const W = maxR - minR + 1;
    let H = 0;
    for (let c = minC; c <= maxC; c++) {
      for (let r = minR; r <= maxR; r++) H = Math.max(H, this.heights[r * GRID + c]);
    }
    let rectangular = H > 0;
    for (let c = minC; c <= maxC && rectangular; c++) {
      for (let r = minR; r <= maxR; r++) {
        if (this.heights[r * GRID + c] !== H) {
          rectangular = false;
          break;
        }
      }
    }
    return { L, W, H, volume: vol, rectangular: rectangular && vol === L * W * H };
  }

  // ---- confirm / quiz ----------------------------------------------------

  private confirmBuild(): void {
    if (this.phase !== "build") return;
    const r = this.round;
    const info = this.analyze();
    let correct = false;
    let message = "";
    if (r.target) {
      const t = r.target;
      const wantV = t.L * t.W * t.H;
      if (info.volume === 0) {
        message = "场地还是空的。先用“放置方块”，在网格上搭一搭吧。";
      } else if (info.volume !== wantV) {
        message =
          info.volume < wantV
            ? `现在有 ${info.volume} 个方块。${t.L}×${t.W}×${t.H} = ${wantV} 个方块，还差 ${wantV - info.volume} 个。`
            : `现在有 ${info.volume} 个方块。${t.L}×${t.W}×${t.H} 只要 ${wantV} 个，多了 ${info.volume - wantV} 个，拆掉一些再试试。`;
      } else if (!info.rectangular) {
        message = "方块数对了，但还不是完整的长方体：每一层要铺满，每一列一样高，不能缺角。";
      } else if (info.H !== t.H || !((info.L === t.L && info.W === t.W) || (info.L === t.W && info.W === t.L))) {
        message = `你搭出的是 ${info.L}×${info.W}×${info.H} 的长方体，目标是 ${t.L}×${t.W}×${t.H}。调整一下长、宽、高再确认。`;
      } else {
        correct = true;
      }
    } else if (r.volumeTarget) {
      const want = r.volumeTarget;
      if (info.volume === 0) {
        message = "场地还是空的。先用“放置方块”搭一搭吧。";
      } else if (info.volume !== want) {
        message =
          info.volume < want
            ? `现在有 ${info.volume} 个方块，体积是 ${info.volume}。还差 ${want - info.volume} 个才到 ${want} 个。`
            : `现在有 ${info.volume} 个方块，比体积 ${want} 多了 ${info.volume - want} 个，拆掉一些再试试。`;
      } else if (!info.rectangular) {
        message = `${want} 个方块有了，但还不是完整的长方体：每一层要铺满，每一列一样高，不能缺角。`;
      } else if (r.exclude && info.L === r.exclude.L && info.W === r.exclude.W && info.H === r.exclude.H) {
        message = "这正是 2×2×2 的正方体！换一种形状：让它矮一点、长一点，或者窄一点、高一点，只要还是 8 个方块。";
      } else {
        correct = true;
      }
    }
    if (!correct) {
      this.errorsThisRound += 1;
      this.setFeedback(message, "bad");
      this.ctx.feedback("还差一点，再调整一下试试。", "info");
      this.ctx.sfx("retry");
      this.refreshHud();
      return;
    }
    this.onBuildCorrect(info);
  }

  private onBuildCorrect(info: ShapeInfo): void {
    const r = this.round;
    const q = r.question;
    this.clearPulse();
    this.hoverCell = null;
    this.updateGhost();
    this.ctx.sfx("success");
    this.spawnBurst(new THREE.Vector3(0, 2.3, 0.1), [0xffd35c, 0xff8a5c, 0x7fd48a, 0x8bc6ff], 20);
    if (!q) {
      const learn = r.volumeTarget
        ? `搭出了 ${info.L}×${info.W}×${info.H} 的长方体：${info.L}×${info.W}×${info.H} = ${r.volumeTarget}，体积是 ${r.volumeTarget} 个方块！`
        : r.learn;
      this.phase = "transition";
      this.setFeedback(learn, "good");
      this.ctx.feedback("搭得对！", "good");
      this.ctx.recordEvidence(this.errorsThisRound === 0 ? "independent" : "corrected", {
        errors: this.errorsThisRound,
        tags: ["m03-builder", r.tag],
      });
      this.refreshHud();
      this.later(() => this.advance(), 1250);
      return;
    }
    this.phase = "question";
    this.setFeedback(`搭得对！一共 ${info.volume} 个方块，体积是 ${info.volume}。`, "good");
    this.ctx.feedback("搭得对！接着算一算表面积。", "good");
    this.showQuiz();
    if (q.split) this.startSplit(info);
  }

  private showQuiz(): void {
    const q = this.round.question;
    if (!q) return;
    if (this.elBuild) this.elBuild.classList.add("m03-off");
    if (this.elQuiz) this.elQuiz.classList.remove("m03-off");
    if (this.elPrompt) this.elPrompt.textContent = q.prompt;
    if (this.elSub) this.elSub.textContent = q.sub;
    if (this.elOptions) {
      this.elOptions.innerHTML = q.options
        .map((label, i) => `<button type="button" class="game-choice m03-choice" data-opt="${i}"><span class="m03-opt-key">${"ABC"[i] ?? i + 1}</span><span>${label}</span></button>`)
        .join("");
    }
    this.refreshHud();
    requestAnimationFrame(() => {
      if (!this.disposed) this.layoutCamera();
    });
  }

  private answerOption(index: number): void {
    if (this.phase !== "question") return;
    const q = this.round.question;
    if (!q) return;
    const btns = Array.from(this.ctx.root.querySelectorAll<HTMLButtonElement>(".m03-choice"));
    const btn = btns[index];
    if (!btn || btn.disabled) return;
    if (index === q.answer) {
      btn.classList.add("correct");
      for (const b of btns) b.disabled = true;
      this.phase = "transition";
      this.setFeedback(`答对了！${q.explain}`, "good");
      this.ctx.feedback("答对了！", "good");
      this.ctx.sfx("success");
      this.spawnBurst(new THREE.Vector3(0, 2.5, 0.2), [0xffd35c, 0xff8a5c, 0x7fd48a, 0x8bc6ff], 18);
      this.ctx.recordEvidence(this.errorsThisRound === 0 ? "independent" : "corrected", {
        errors: this.errorsThisRound,
        tags: ["m03-builder", this.round.tag, q.tag],
      });
      this.later(() => this.advance(), 1350);
    } else {
      this.errorsThisRound += 1;
      btn.classList.add("wrong");
      btn.disabled = true;
      this.setFeedback(`还差一点：${q.retry}`, "bad");
      this.ctx.feedback("再想一想，还可以再选一次。", "info");
      this.ctx.sfx("retry");
    }
  }

  private startSplit(info: ShapeInfo): void {
    let minC = GRID;
    let maxC = -1;
    let minR = GRID;
    let maxR = -1;
    for (let cell = 0; cell < GRID * GRID; cell++) {
      if (this.heights[cell] > 0) {
        minC = Math.min(minC, cell % GRID);
        maxC = Math.max(maxC, cell % GRID);
        minR = Math.min(minR, Math.floor(cell / GRID));
        maxR = Math.max(maxR, Math.floor(cell / GRID));
      }
    }
    const alongX = info.L >= info.W;
    const midC = (minC + maxC) / 2;
    const midR = (minR + maxR) / 2;
    for (const entry of this.cubeEntries) {
      entry.splitDx = 0;
      entry.splitDz = 0;
      if (alongX) {
        entry.splitDx = (entry.cell % GRID > midC ? 1 : -1) * 0.62;
      } else {
        entry.splitDz = (Math.floor(entry.cell / GRID) > midR ? 1 : -1) * 0.62;
      }
    }
  }

  private advance(): void {
    if (this.phase !== "transition") return;
    if (this.roundIdx + 1 < this.rounds.length) {
      this.startRound(this.roundIdx + 1);
      return;
    }
    this.phase = "finished";
    this.hoverCell = null;
    this.updateGhost();
    this.ctx.finish();
  }

  // ---- hints --------------------------------------------------------------

  requestHint(level: HintLevel): string {
    const r = this.round;
    if (this.phase === "question" && r.question) {
      this.setPulse(this.focusObjects(), 4200);
      const q = r.question;
      return level === 1 ? q.hintL1 : level === 2 ? q.hintL2 : q.hintL3;
    }
    if (this.phase !== "build") return "这一轮已经完成啦，继续下一轮吧。";
    this.setPulse(this.focusObjects(), 4200);
    return level === 1 ? r.hintL1 : level === 2 ? r.hintL2 : r.hintL3;
  }

  private focusObjects(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    if (this.signSprite) out.push(this.signSprite);
    return out;
  }

  // ---- animation ----------------------------------------------------------

  private setPulse(objs: THREE.Object3D[], ms: number): void {
    this.clearPulse();
    const list = objs.filter((o) => !!o).map((obj) => ({ obj, base: obj.scale.clone() }));
    if (!list.length) return;
    this.pulse = { objs: list, until: this.clock + ms / 1000 };
  }

  private clearPulse(): void {
    if (!this.pulse) return;
    for (const p of this.pulse.objs) p.obj.scale.copy(p.base);
    this.pulse = null;
  }

  private spawnBurst(at: THREE.Vector3, colors: number[], count: number): void {
    if (!this.roundGroup) return;
    const group = new THREE.Group();
    group.position.copy(at);
    this.roundGroup.add(group);
    const geo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const mats = colors.map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
    const parts: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mats[i % mats.length]);
      mesh.position.set((Math.random() - 0.5) * 1.2, Math.random() * 0.4, (Math.random() - 0.5) * 1.0);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = 1.4 + Math.random() * 2.0;
      parts.push({
        mesh,
        v: new THREE.Vector3(Math.cos(angle) * speed, 2.4 + Math.random() * 2.4, Math.sin(angle) * speed * 0.7),
        spin: new THREE.Vector3(Math.random() * 7, Math.random() * 7, Math.random() * 7),
      });
      group.add(mesh);
    }
    this.bursts.push({ group, parts, mats, start: this.clock, dur: 1.1 });
  }

  update(dt: number, elapsed: number): void {
    this.clock = elapsed;
    // falling / splitting cubes
    for (const entry of this.cubeEntries) {
      const g = entry.group;
      const age = elapsed - entry.bornAt;
      if (age < CUBE_DROP_TIME) {
        const e = easeOutCubic(age / CUBE_DROP_TIME);
        g.position.y = entry.baseY + (1 - e) * CUBE_DROP_HEIGHT;
        const s = 0.8 + 0.2 * e;
        g.scale.setScalar(s);
      } else {
        g.position.y = entry.baseY;
        if (g.scale.x !== 1) g.scale.setScalar(1);
      }
      if (entry.splitDx !== 0 || entry.splitDz !== 0) {
        g.position.x = damp(g.position.x, entry.baseX + entry.splitDx, 7, dt);
        g.position.z = damp(g.position.z, entry.baseZ + entry.splitDz, 7, dt);
      } else {
        g.position.x = entry.baseX;
        g.position.z = entry.baseZ;
      }
    }
    // cubes being removed
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      const t = clamp((elapsed - d.start) / 0.24, 0, 1);
      const e = easeOutCubic(t);
      d.group.scale.setScalar(d.baseScale * (1 - e * 0.92));
      d.group.position.y = d.baseY + e * 0.4;
      d.group.rotation.y = e * 0.5;
      if (t >= 1) {
        this.dying.splice(i, 1);
        this.roundGroup?.remove(d.group);
      }
    }
    // celebration bursts
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      const t = clamp((elapsed - b.start) / b.dur, 0, 1);
      for (const p of b.parts) {
        p.v.y -= 7 * dt;
        p.mesh.position.addScaledVector(p.v, dt);
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
        p.mesh.scale.setScalar(Math.max(0.01, 1 - t * t));
      }
      for (const m of b.mats) m.opacity = 1 - t * t;
      if (t >= 1) {
        this.bursts.splice(i, 1);
        this.roundGroup?.remove(b.group);
        disposeThree(b.group);
      }
    }
    // hint pulse
    if (this.pulse) {
      if (elapsed > this.pulse.until) {
        this.clearPulse();
      } else {
        const k = 1 + 0.06 * Math.sin(elapsed * 7);
        for (const p of this.pulse.objs) p.obj.scale.set(p.base.x * k, p.base.y * k, p.base.z * k);
      }
    }
  }
}

const M03_CSS = `
.m03-panel{display:flex;flex-direction:column;gap:7px;width:100%}
.m03-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.m03-chips .game-chip{white-space:nowrap}
.m03-live-chip{font-weight:700;background:#fff4dc !important;color:#7a4a1c !important}
.m03-live-chip.is-full{background:#e6f6ec !important;color:#1f7a4d !important;border-color:#8fcfaa !important}
.m03-goal-chip{background:#eaf4ff !important;color:#2c5a80 !important}
.m03-prompt{font-size:15.5px;line-height:1.5}
.m03-sub{font-size:12px;line-height:1.45;color:#6b5a3e}
.m03-build{display:flex;flex-direction:column;gap:7px}
.m03-off{display:none !important}
.m03-modes{gap:8px}
.m03-mode{flex:1 1 130px;min-height:44px;opacity:.72;white-space:nowrap}
.m03-panel .m03-mode.is-on{opacity:1;background:#2f7d5b;border-color:#236148;color:#fff;font-weight:700;box-shadow:0 2px 0 #1f5a41}
.m03-panel .m03-mode[data-m03-mode="remove"].is-on{background:#b9583a;border-color:#8f4229;color:#fff;box-shadow:0 2px 0 #823a22}
.m03-actions{gap:8px}
.m03-actions .game-btn{flex:1 1 104px;min-height:44px;white-space:nowrap}
.m03-confirm{flex:1.3 1 140px}
.m03-tip{font-size:11.5px;line-height:1.45;opacity:.78}
.m03-feedback{min-height:1.35em;font-size:13px;line-height:1.5}
.m03-feedback.is-good{color:#1f7a4d;font-weight:600}
.m03-feedback.is-bad{color:#b4452f}
.m03-feedback.is-info{color:#6b5a3e}
.m03-options{display:flex;flex-direction:column;gap:7px}
.m03-choice{display:flex;align-items:center;gap:10px;text-align:left;min-height:44px;width:100%;justify-content:flex-start}
.m03-opt-key{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:0 0 22px;border-radius:50%;background:rgba(23,59,55,.1);font-size:12px;font-weight:700}
.m03-choice.correct .m03-opt-key{background:#2f7d5b;color:#fff}
.m03-choice.wrong{opacity:.6;text-decoration:line-through}
@media (max-width:420px){
  .m03-prompt{font-size:14.5px}
  .m03-actions .game-btn{flex:1 1 92px;font-size:13px;padding-left:8px;padding-right:8px}
  .m03-mode{flex:1 1 120px;font-size:13px}
}
`;

// ---------------------------------------------------------------------------
// Module exports
// ---------------------------------------------------------------------------

export const modules: GameModule[] = [
  {
    templateId: "m01",
    missions: M01_MISSIONS,
    create(ctx: GameContext) {
      const rounds = M01_ROUNDS[ctx.mission.id] ?? M01_ROUNDS["m01-m1"];
      return new OrchardGame(ctx, rounds);
    },
  },
  {
    templateId: "m03",
    missions: M03_MISSIONS,
    create(ctx: GameContext) {
      const rounds = M03_ROUNDS[ctx.mission.id] ?? M03_ROUNDS["m03-m1"];
      return new BuilderGame(ctx, rounds);
    },
  },
];
