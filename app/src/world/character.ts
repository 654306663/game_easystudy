import * as THREE from "three";
import { toonGradientMap } from "../games/kit";

export interface ExplorerStats {
  triangles: number;
  vertices: number;
  bones: number;
  skinnedMeshes: number;
  materials: number;
  byBone: Record<string, number>;
  /** "blender" for GLB assets, "legacy" for the procedural fallback. */
  source?: "blender" | "legacy";
}

/** Per-frame jump overlay: world height, flight phase (0..1) and landing squash. */
export interface ExplorerJump {
  height: number;
  phase: number;
  landing: number;
}

export interface Explorer {
  root: THREE.Group;
  model: THREE.Group;
  update(dt: number, elapsed: number, moving: boolean, speed: number, jump?: ExplorerJump): void;
  /** Debug / test information about the rigged model. */
  stats: ExplorerStats;
  mesh: THREE.SkinnedMesh;
  outline: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  /** Named rest positions for tooling/tests. */
  boneNames: string[];
  /** The selected Blender character / avatar id (set by the model library). */
  characterId?: string;
  /** Release per-instance animation/material resources when switching away. */
  dispose?(): void;
}

type BoneName =
  | "hips"
  | "spine"
  | "chest"
  | "neck"
  | "head"
  | "hat"
  | "lid"
  | "shoulderL"
  | "upperArmL"
  | "forearmL"
  | "handL"
  | "shoulderR"
  | "upperArmR"
  | "forearmR"
  | "handR"
  | "backpack"
  | "thighL"
  | "shinL"
  | "footL"
  | "thighR"
  | "shinR"
  | "footR";

interface Xf {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

interface Part {
  geo: THREE.BufferGeometry;
  color: string;
  bone: BoneName;
  transforms: Xf[];
}

function tint(hex: string, toward: string, t: number): string {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(toward), Math.min(1, Math.max(0, t)));
  return `#${c.getHexString()}`;
}

/**
 * The explorer is a single skinned character:
 *  - 22-bone skeleton (hips → spine → chest → neck → head / arms / legs / hat /
 *    eyelids / backpack), so walk, run, look, blink and pack-sway all come from
 *    real bone transforms rather than sliding boxes;
 *  - geometry is assembled from smooth primitives, tinted per-part with vertex
 *    colours and merged into ONE SkinnedMesh (plus a single inverted-hull
 *    outline SkinnedMesh) for a cartoon cel-shaded look at ~5k triangles.
 * It faces +Z in local space; the world rotates root.y toward the move direction.
 */
export function createExplorer(outfitColor = "#E8795A", hatColor = "#E8B04A"): Explorer {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  // ----- palette -----------------------------------------------------------
  const outfit = outfitColor;
  const outfitDark = tint(outfit, "#351B17", 0.3);
  const outfitLight = tint(outfit, "#FFF4E2", 0.36);
  const skin = "#F3C7A2";
  const skinShade = "#E7B18C";
  const blush = "#F29E8F";
  const hair = "#4B3327";
  const hairLight = "#6D4B35";
  const cream = "#FAF2DF";
  const creamShade = "#E7D9BD";
  const trousers = "#2F5D66";
  const trousersDark = "#244950";
  const boot = "#6E4B35";
  const bootDark = "#4A3225";
  const sole = "#2C241F";
  const hat = hatColor;
  const hatLight = tint(hatColor, "#FFF3C2", 0.42);
  const hatDark = tint(hatColor, "#6B4412", 0.35);
  const band = "#2D746D";
  const bandLight = "#57A69B";
  const pack = "#D5A15B";
  const packLight = "#EFC687";
  const packDark = "#A77340";
  const gold = "#F4CA68";
  const leather = "#8A5B38";
  const eyeWhite = "#FFFDF8";
  const iris = "#6B4A2E";
  const pupil = "#211712";
  const brow = "#3D2A20";
  const mouth = "#8C4B3D";

  // ----- bone hierarchy ----------------------------------------------------
  const bones: THREE.Bone[] = [];
  const boneIndex = new Map<BoneName, number>();
  function bone(name: BoneName, parent: THREE.Bone | null, x: number, y: number, z: number): THREE.Bone {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    bones.push(b);
    boneIndex.set(name, bones.length - 1);
    return b;
  }

  const hips = bone("hips", null, 0, 0.84, 0);
  const spine = bone("spine", hips, 0, 0.1, 0);
  const chest = bone("chest", spine, 0, 0.2, 0);
  const neck = bone("neck", chest, 0, 0.3, 0.01);
  const headB = bone("head", neck, 0, 0.12, 0);
  const hatB = bone("hat", headB, 0, 0.5, 0);
  const lidB = bone("lid", headB, 0, 0.355, 0.305);
  const shoulderL = bone("shoulderL", chest, -0.27, 0.23, 0);
  const upperArmL = bone("upperArmL", shoulderL, -0.1, 0, 0);
  const forearmL = bone("forearmL", upperArmL, 0, -0.26, 0);
  const handL = bone("handL", forearmL, 0, -0.24, 0);
  const shoulderR = bone("shoulderR", chest, 0.27, 0.23, 0);
  const upperArmR = bone("upperArmR", shoulderR, 0.1, 0, 0);
  const forearmR = bone("forearmR", upperArmR, 0, -0.26, 0);
  const handR = bone("handR", forearmR, 0, -0.24, 0);
  const backpackB = bone("backpack", chest, 0, 0.06, -0.22);
  const thighL = bone("thighL", hips, -0.15, -0.02, 0);
  const shinL = bone("shinL", thighL, 0, -0.36, 0);
  const footL = bone("footL", shinL, 0, -0.3, 0);
  const thighR = bone("thighR", hips, 0.15, -0.02, 0);
  const shinR = bone("shinR", thighR, 0, -0.36, 0);
  const footR = bone("footR", shinR, 0, -0.3, 0);

  // ----- part collection ---------------------------------------------------
  const parts: Part[] = [];
  const add = (geo: THREE.BufferGeometry, color: string, boneName: BoneName, ...transforms: Xf[]): void => {
    // Clone so shared primitive geometries can be reused with different
    // transforms without accumulating matrix changes.
    parts.push({ geo: geo.clone(), color, bone: boneName, transforms });
  };
  /** Convenience wrapper: single (pos, rot, scale) part. */
  const put = (
    geo: THREE.BufferGeometry,
    color: string,
    boneName: BoneName,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ): void => add(geo, color, boneName, { pos, rot, scale });

  // ============================ HEAD & FACE =================================
  put(new THREE.SphereGeometry(0.345, 16, 10), skin, "head", [0, 1.82, 0.02], [0, 0, 0], [1, 0.98, 0.94]);
  // Back hair and crown
  put(new THREE.SphereGeometry(0.36, 11, 7), hair, "head", [0, 1.86, -0.065], [0, 0, 0], [1.03, 0.98, 0.82]);
  // Swept fringe locks across the forehead
  const fringeGeo = new THREE.SphereGeometry(0.09, 6, 4);
  put(fringeGeo, hair, "head", [-0.2, 2.005, 0.245], [0.1, -0.2, 0.42], [1.14, 0.62, 0.72]);
  put(fringeGeo, hair, "head", [-0.07, 2.035, 0.27], [0.05, 0, 0.2], [1.08, 0.6, 0.78]);
  put(fringeGeo, hairLight, "head", [0.065, 2.035, 0.27], [0.05, 0, -0.16], [1.05, 0.58, 0.78]);
  put(fringeGeo, hair, "head", [0.2, 2.0, 0.245], [0.1, 0.2, -0.4], [1.0, 0.58, 0.72]);
  // Side tufts in front of the ears
  const sideHairGeo = new THREE.SphereGeometry(0.08, 6, 4);
  put(sideHairGeo, hair, "head", [-0.305, 1.87, 0.12], [0, -0.2, 0.25], [0.55, 1.12, 0.72]);
  put(sideHairGeo, hair, "head", [0.305, 1.87, 0.12], [0, 0.2, -0.25], [0.55, 1.12, 0.72]);
  // Ears
  const earGeo = new THREE.SphereGeometry(0.07, 6, 4);
  for (const s of [-1, 1]) {
    put(earGeo, skin, "head", [s * 0.345, 1.83, 0.01], [0, 0, 0], [0.55, 1.0, 0.7]);
  }
  // Eyes: a tall white sclera, warm brown iris, pupil, highlight, brows and cheeks.
  // The sclera sits almost flush with the face so only a thin white rim shows
  // around the iris (a wide rim reads like spectacles at close range).
  const scleraGeo = new THREE.SphereGeometry(0.073, 10, 7);
  const irisGeo = new THREE.SphereGeometry(0.052, 8, 6);
  const pupilGeo = new THREE.SphereGeometry(0.027, 6, 5);
  const shineGeo = new THREE.SphereGeometry(0.014, 5, 4);
  for (const s of [-1, 1]) {
    put(scleraGeo, eyeWhite, "head", [s * 0.125, 1.84, 0.307], [0, 0, 0], [0.98, 1.08, 0.6]);
    put(irisGeo, iris, "head", [s * 0.122, 1.84, 0.34], [0, 0, 0], [1.0, 1.04, 0.42]);
    put(pupilGeo, pupil, "head", [s * 0.121, 1.84, 0.365], [0, 0, 0], [1, 1, 0.45]);
    put(shineGeo, "#FFFFFF", "head", [s * 0.104, 1.868, 0.378], [0, 0, 0], [1, 1, 0.6]);
    put(new THREE.SphereGeometry(0.03, 5, 4), brow, "head", [s * 0.125, 1.958, 0.325], [0, 0, -s * 0.13], [2.2, 0.4, 0.32]);
    put(new THREE.SphereGeometry(0.058, 6, 4), blush, "head", [s * 0.225, 1.765, 0.288], [0, s * 0.35, 0], [1, 0.55, 0.32]);
  }
  // Eyelids are hinged at the top of the eyes and squash toward the hinge;
  // the `lid` bone opens/closes them for real blinking.
  for (const s of [-1, 1]) {
    put(new THREE.SphereGeometry(0.08, 7, 4), skin, "lid", [s * 0.125, 1.848, 0.312], [0, 0, 0], [1.02, 1.15, 0.62]);
    put(new THREE.TorusGeometry(0.058, 0.007, 3, 6, Math.PI), brow, "lid", [s * 0.125, 1.762, 0.372], [0, 0, Math.PI], [1, 1, 1]);
  }
  // Nose and smile
  put(new THREE.SphereGeometry(0.03, 6, 4), skinShade, "head", [0, 1.795, 0.352], [0, 0, 0], [1, 0.8, 0.85]);
  put(new THREE.TorusGeometry(0.058, 0.013, 3, 10, Math.PI), mouth, "head", [0, 1.735, 0.338], [0, 0, Math.PI], [1, 1, 1]);

  // ============================ EXPLORER HAT ================================
  put(new THREE.CylinderGeometry(0.5, 0.55, 0.055, 20, 1), hat, "hat", [0, 2.085, 0.02], [-0.045, 0, 0], [1, 1, 0.96]);
  put(new THREE.TorusGeometry(0.535, 0.022, 4, 14), hatDark, "hat", [0, 2.088, 0.02], [Math.PI / 2 - 0.045, 0, 0], [1, 0.96, 1]);
  put(new THREE.CylinderGeometry(0.265, 0.325, 0.26, 16, 1), hat, "hat", [0, 2.22, 0.0], [-0.03, 0, 0], [1, 1, 1]);
  put(new THREE.SphereGeometry(0.265, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2), hatLight, "hat", [0, 2.348, 0.0], [-0.03, 0, 0], [1, 0.52, 1]);
  put(new THREE.TorusGeometry(0.312, 0.034, 4, 16), band, "hat", [0, 2.16, 0.0], [Math.PI / 2 - 0.03, 0, 0], [1, 1, 1]);
  // Band knot and ribbon tails
  put(new THREE.SphereGeometry(0.06, 6, 4), bandLight, "hat", [0.275, 2.16, 0.12], [0, 0, 0], [0.8, 1, 0.8]);
  put(new THREE.BoxGeometry(0.07, 0.2, 0.028), band, "hat", [0.345, 2.075, 0.06], [0.3, 0, -0.62]);
  put(new THREE.BoxGeometry(0.06, 0.17, 0.026), bandLight, "hat", [0.39, 2.06, 0.0], [0.25, 0, -0.8]);
  // Golden star pin on the front of the band
  put(new THREE.OctahedronGeometry(0.065, 0), gold, "hat", [0, 2.2, 0.328], [0, 0, 0], [0.9, 1.15, 0.45]);
  put(new THREE.OctahedronGeometry(0.036, 0), cream, "hat", [0, 2.2, 0.352], [0, 0, 0], [0.85, 1.1, 0.35]);

  // ============================ NECK, SCARF =================================
  put(new THREE.CylinderGeometry(0.105, 0.115, 0.16, 10, 1), skin, "neck", [0, 1.49, 0.01]);
  put(new THREE.TorusGeometry(0.175, 0.055, 5, 14), band, "chest", [0, 1.475, 0.015], [Math.PI / 2, 0, 0], [1.12, 1, 1.02]);
  put(new THREE.SphereGeometry(0.06, 7, 5), bandLight, "chest", [0.12, 1.43, 0.205], [0, 0, 0], [1, 0.9, 0.9]);
  put(new THREE.SphereGeometry(0.055, 6, 4), band, "chest", [0.165, 1.335, 0.245], [0.25, 0, -0.35], [0.72, 1.55, 0.42]);
  put(new THREE.SphereGeometry(0.05, 6, 4), bandLight, "chest", [0.235, 1.325, 0.21], [0.22, 0, -0.58], [0.7, 1.45, 0.4]);

  // ============================ JACKET / TORSO ==============================
  const jacketProfile = [
    new THREE.Vector2(0.245, 0.84),
    new THREE.Vector2(0.265, 0.88),
    new THREE.Vector2(0.28, 0.98),
    new THREE.Vector2(0.292, 1.1),
    new THREE.Vector2(0.298, 1.22),
    new THREE.Vector2(0.285, 1.32),
    new THREE.Vector2(0.245, 1.39),
    new THREE.Vector2(0.175, 1.445),
    new THREE.Vector2(0.12, 1.47),
  ];
  put(new THREE.LatheGeometry(jacketProfile, 16), outfit, "chest");
  // Crisp cream V-neck peeking out of the open jacket, framed by two lapels.
  put(new THREE.CircleGeometry(0.13, 3), cream, "chest", [0, 1.375, 0.296], [0, 0, Math.PI / 2], [0.72, 1.1, 1]);
  put(new THREE.BoxGeometry(0.062, 0.2, 0.034), outfitDark, "chest", [-0.105, 1.375, 0.288], [0, -0.22, 0.34]);
  put(new THREE.BoxGeometry(0.062, 0.2, 0.034), outfitDark, "chest", [0.105, 1.375, 0.288], [0, 0.22, -0.34]);
  put(new THREE.BoxGeometry(0.03, 0.28, 0.02), creamShade, "chest", [0, 1.24, 0.283], [0.02, 0, 0]);
  // Button placket + zip pull
  put(new THREE.BoxGeometry(0.024, 0.3, 0.024), creamShade, "chest", [0, 1.18, 0.288], [0.02, 0, 0]);
  put(new THREE.BoxGeometry(0.032, 0.04, 0.03), gold, "chest", [0, 1.335, 0.3], [0, 0, 0]);
  // Two little jacket pockets
  put(new THREE.SphereGeometry(0.075, 6, 4), outfitDark, "chest", [-0.16, 1.045, 0.26], [0, -0.32, 0], [1.0, 0.72, 0.25]);
  put(new THREE.SphereGeometry(0.075, 6, 4), outfitDark, "chest", [0.16, 1.045, 0.26], [0, 0.32, 0], [1.0, 0.72, 0.25]);
  put(new THREE.SphereGeometry(0.06, 5, 4), outfitLight, "chest", [-0.16, 1.075, 0.274], [0, -0.32, 0], [1.05, 0.32, 0.2]);
  put(new THREE.SphereGeometry(0.06, 5, 4), outfitLight, "chest", [0.16, 1.075, 0.274], [0, 0.32, 0], [1.05, 0.32, 0.2]);
  // Chest star badge
  put(new THREE.OctahedronGeometry(0.044, 0), gold, "chest", [-0.16, 1.265, 0.278], [0, -0.25, 0], [0.9, 1.15, 0.4]);
  // Leather belt and buckle
  put(new THREE.TorusGeometry(0.288, 0.032, 4, 14), leather, "chest", [0, 0.925, 0], [Math.PI / 2, 0, 0], [1, 1, 0.93]);
  put(new THREE.BoxGeometry(0.088, 0.078, 0.036), gold, "chest", [0, 0.925, 0.274]);
  put(new THREE.BoxGeometry(0.042, 0.036, 0.024), leather, "chest", [0, 0.925, 0.296]);

  // ============================ ARMS ========================================
  for (const s of [-1, 1] as const) {
    const shoulder = (s < 0 ? "shoulderL" : "shoulderR") as BoneName;
    const upper = (s < 0 ? "upperArmL" : "upperArmR") as BoneName;
    const fore = (s < 0 ? "forearmL" : "forearmR") as BoneName;
    const hand = (s < 0 ? "handL" : "handR") as BoneName;
    put(new THREE.SphereGeometry(0.105, 6, 4), outfit, shoulder, [s * 0.355, 1.36, 0], [0, 0, 0], [1, 0.95, 0.95]);
    put(new THREE.CylinderGeometry(0.082, 0.096, 0.26, 9, 1), outfit, upper, [s * 0.37, 1.205, 0]);
    put(new THREE.SphereGeometry(0.078, 6, 4), outfit, fore, [s * 0.37, 1.11, 0]);
    put(new THREE.CylinderGeometry(0.058, 0.072, 0.17, 9, 1), cream, fore, [s * 0.37, 0.995, 0.005]);
    put(new THREE.SphereGeometry(0.082, 7, 5), skin, hand, [s * 0.37, 0.865, 0.025], [0, 0, 0], [1, 1.05, 0.95]);
    put(new THREE.SphereGeometry(0.034, 5, 4), skinShade, hand, [s * 0.305, 0.86, 0.07], [0, 0, 0], [0.8, 1.1, 1]);
    // A tiny stitched patch on the sleeve
    put(new THREE.SphereGeometry(0.035, 5, 4), gold, upper, [s * 0.435, 1.245, 0.035], [0, 0, 0], [0.5, 1, 0.28]);
  }

  // ============================ HIPS & LEGS =================================
  put(new THREE.SphereGeometry(0.26, 12, 8), trousers, "hips", [0, 0.8, 0], [0, 0, 0], [1.02, 0.72, 0.86]);
  for (const s of [-1, 1] as const) {
    const thigh = (s < 0 ? "thighL" : "thighR") as BoneName;
    const shin = (s < 0 ? "shinL" : "shinR") as BoneName;
    const foot = (s < 0 ? "footL" : "footR") as BoneName;
    put(new THREE.SphereGeometry(0.11, 6, 4), trousers, "hips", [s * 0.15, 0.82, 0], [0, 0, 0], [1, 0.95, 0.95]);
    put(new THREE.CylinderGeometry(0.098, 0.108, 0.26, 9, 1), trousers, thigh, [s * 0.15, 0.67, 0]);
    put(new THREE.TorusGeometry(0.1, 0.024, 4, 8), trousersDark, thigh, [s * 0.15, 0.52, 0], [Math.PI / 2, 0, 0]);
    put(new THREE.SphereGeometry(0.075, 6, 4), cream, shin, [s * 0.15, 0.46, 0.012]);
    put(new THREE.CylinderGeometry(0.062, 0.072, 0.2, 9, 1), cream, shin, [s * 0.15, 0.345, 0]);
    // Hiking boots
    put(new THREE.SphereGeometry(0.1, 8, 6), boot, foot, [s * 0.15, 0.125, 0.055], [0, 0, 0], [1.03, 0.78, 1.55]);
    put(new THREE.SphereGeometry(0.085, 7, 5), boot, foot, [s * 0.15, 0.1, 0.155], [0, 0, 0], [1.02, 0.78, 1.0]);
    put(new THREE.BoxGeometry(0.205, 0.036, 0.34), sole, foot, [s * 0.15, 0.024, 0.06]);
    put(new THREE.TorusGeometry(0.086, 0.026, 4, 8), bootDark, foot, [s * 0.15, 0.2, 0.02], [Math.PI / 2, 0, 0]);
    put(new THREE.BoxGeometry(0.095, 0.014, 0.024), creamShade, foot, [s * 0.15, 0.188, 0.108], [0.35, 0, 0]);
  }

  // ============================ BACKPACK ====================================
  put(new THREE.CapsuleGeometry(0.205, 0.22, 3, 8), pack, "backpack", [0, 1.18, -0.3], [0, 0, 0], [1.06, 1.0, 0.72]);
  put(new THREE.SphereGeometry(0.19, 8, 5), packLight, "backpack", [0, 1.385, -0.385], [0, 0, 0], [1.12, 0.55, 0.55]);
  put(new THREE.SphereGeometry(0.145, 6, 4), packLight, "backpack", [0, 1.035, -0.428], [0, 0, 0], [1.0, 0.85, 0.5]);
  put(new THREE.BoxGeometry(0.06, 0.038, 0.022), gold, "backpack", [0, 1.085, -0.472]);
  put(new THREE.BoxGeometry(0.07, 0.038, 0.022), gold, "backpack", [-0.115, 1.345, -0.452], [0.15, 0, 0]);
  put(new THREE.BoxGeometry(0.07, 0.038, 0.022), gold, "backpack", [0.115, 1.345, -0.452], [0.15, 0, 0]);
  // Bedroll strapped on top
  put(new THREE.CylinderGeometry(0.085, 0.085, 0.54, 12, 1), creamShade, "backpack", [0, 1.535, -0.33], [0, 0, Math.PI / 2]);
  // Over-shoulder straps + front buckles
  for (const s of [-1, 1] as const) {
    put(new THREE.BoxGeometry(0.055, 0.26, 0.022), packDark, "chest", [s * 0.185, 1.235, 0.262], [-0.06, 0, s * 0.04]);
    put(new THREE.BoxGeometry(0.05, 0.045, 0.024), gold, "chest", [s * 0.19, 1.205, 0.282]);
  }

  // ============================ BUILD MERGED GEOMETRY =======================
  let totalTris = 0;
  const prepared: { geo: THREE.BufferGeometry; color: THREE.Color; bone: number }[] = [];
  const trisByBone: Record<string, number> = {};
  const tmpMatrix = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpEuler = new THREE.Euler();
  for (const part of parts) {
    let g = part.geo;
    for (const xf of part.transforms) {
      tmpPos.set(...(xf.pos ?? [0, 0, 0]));
      tmpEuler.set(...(xf.rot ?? [0, 0, 0]), "XYZ");
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(...(xf.scale ?? [1, 1, 1]));
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
      g.applyMatrix4(tmpMatrix);
      if (!g.attributes.normal) g.computeVertexNormals();
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    const nonIndexed = g.index ? g.toNonIndexed() : g;
    const tris = nonIndexed.attributes.position.count / 3;
    totalTris += tris;
    trisByBone[part.bone] = (trisByBone[part.bone] ?? 0) + tris;
    prepared.push({ geo: nonIndexed, color: new THREE.Color(part.color), bone: boneIndex.get(part.bone)! });
  }

  const vertexCount = totalTris * 3;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);
  let vOffset = 0;
  for (const item of prepared) {
    const pos = item.geo.attributes.position.array as Float32Array;
    const nor = item.geo.attributes.normal.array as Float32Array;
    const count = pos.length / 3;
    positions.set(pos, vOffset * 3);
    normals.set(nor, vOffset * 3);
    const c = item.color;
    for (let i = 0; i < count; i++) {
      const vi = vOffset + i;
      colors[vi * 3] = c.r;
      colors[vi * 3 + 1] = c.g;
      colors[vi * 3 + 2] = c.b;
      skinIndices[vi * 4] = item.bone;
      skinWeights[vi * 4] = 1;
    }
    vOffset += count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  merged.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  merged.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();

  // Toon material + inverted-hull outline
  const toon = new THREE.MeshToonMaterial({
    color: 0xffffff,
    vertexColors: true,
    gradientMap: toonGradientMap(),
  });
  toon.name = "explorer-toon";

  const outlineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#2B211C"), side: THREE.BackSide });
  outlineMat.name = "explorer-outline";
  outlineMat.onBeforeCompile = (shader) => {
    // Inflate along the model-space normal before skinning. `normal` is
    // auto-declared by THREE's shader prefix for built-in materials.
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n\ttransformed += normal * 0.012;",
    );
  };
  outlineMat.customProgramCacheKey = () => "xingya-explorer-outline-v1";

  // Blob shadow stays on the ground even when the model bobs.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.66, 32),
    new THREE.MeshBasicMaterial({ color: 0x123b35, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.028;
  root.add(shadow);

  // Assemble scene graph: root bone must live under `model` so its world
  // matrices are updated with the character.
  model.add(hips);
  model.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const mesh = new THREE.SkinnedMesh(merged, toon);
  mesh.name = "explorer-body";
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.bind(skeleton, new THREE.Matrix4());
  model.add(mesh);

  const outline = new THREE.SkinnedMesh(merged, outlineMat);
  outline.name = "explorer-outline";
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.frustumCulled = false;
  outline.renderOrder = -1;
  outline.bind(skeleton, new THREE.Matrix4());
  model.add(outline);

  const stats: ExplorerStats = {
    triangles: totalTris,
    vertices: vertexCount,
    bones: bones.length,
    skinnedMeshes: 2,
    materials: 2,
    byBone: trisByBone,
    source: "legacy",
  };

  // ----- animation state ---------------------------------------------------
  let walkPhase = 0;
  let moveBlend = 0;
  const lidRest = 0.14;
  lidB.scale.y = lidRest;

  return {
    root,
    model,
    stats,
    mesh,
    outline,
    skeleton,
    boneNames: bones.map((b) => b.name),
    update(dt: number, elapsed: number, moving: boolean, speed: number, jump?: ExplorerJump): void {
      const clamped = Math.min(0.06, Math.max(0.001, dt));
      const target = moving ? Math.min(1, 0.4 + speed / 5.2) : 0;
      moveBlend += (target - moveBlend) * (1 - Math.exp(-9 * clamped));
      const w = Math.min(1, Math.max(0, moveBlend));
      if (moving) walkPhase += clamped * (8.4 + Math.min(4.5, speed) * 0.65);
      const ph = walkPhase;
      const swing = Math.sin(ph) * 0.64 * w;
      const breathe = Math.sin(elapsed * 1.8);
      const idle = Math.sin(elapsed * 1.4);
      const idle2 = Math.sin(elapsed * 0.7);

      // whole-body bob & sway
      model.position.y = w * Math.abs(Math.sin(ph)) * 0.062 + (1 - w) * (0.012 + breathe * 0.012);
      model.rotation.z = w * Math.sin(ph) * 0.022;
      model.rotation.x = w * 0.02;

      // hips / spine / chest counter-rotation
      hips.rotation.y = w * Math.sin(ph) * 0.075 + (1 - w) * idle2 * 0.02;
      hips.rotation.z = w * Math.sin(ph) * 0.035 + (1 - w) * idle * 0.012;
      spine.rotation.y = -w * Math.sin(ph) * 0.095 + (1 - w) * -idle2 * 0.025;
      spine.rotation.x = w * 0.055 + (1 - w) * (0.012 + breathe * 0.01);
      spine.rotation.z = -w * Math.sin(ph) * 0.02;
      chest.rotation.y = -w * Math.sin(ph) * 0.05 + (1 - w) * idle * 0.025;
      chest.rotation.x = w * 0.025 + (1 - w) * breathe * 0.018;
      neck.rotation.y = w * Math.sin(ph) * 0.05 + (1 - w) * idle2 * 0.05;
      neck.rotation.x = (1 - w) * Math.sin(elapsed * 1.1) * 0.02;
      // friendly look-around while idle, slight steadying while walking
      headB.rotation.y = w * Math.sin(ph * 0.5 + 0.4) * 0.07 + (1 - w) * (Math.sin(elapsed * 0.62) * 0.12 + idle2 * 0.04);
      headB.rotation.x = w * -0.04 + (1 - w) * Math.sin(elapsed * 1.15) * 0.028;
      headB.rotation.z = w * Math.sin(ph) * 0.022 + (1 - w) * Math.sin(elapsed * 0.9 + 0.6) * 0.025;

      // hat & backpack follow-through
      hatB.rotation.z = w * Math.sin(ph - 0.5) * 0.05 + (1 - w) * Math.sin(elapsed * 1.3 + 0.5) * 0.018;
      hatB.rotation.x = w * Math.sin(ph * 2 - 0.4) * 0.032 + (1 - w) * Math.sin(elapsed * 1.1) * 0.012;
      backpackB.rotation.z = w * Math.sin(ph + 0.7) * 0.058 + (1 - w) * Math.sin(elapsed * 1.2) * 0.016;
      backpackB.rotation.x = w * (0.028 + Math.sin(ph * 2) * 0.027) + (1 - w) * Math.sin(elapsed * 1.4 + 0.8) * 0.012;
      backpackB.position.y = 0.06 + w * Math.abs(Math.sin(ph)) * 0.012;

      // arms swing opposite to legs
      const armAmp = w * swing * 0.88;
      upperArmL.rotation.x = -armAmp + (1 - w) * idle * 0.035;
      upperArmR.rotation.x = armAmp - (1 - w) * idle * 0.035;
      upperArmL.rotation.z = -0.1 - w * 0.04 + (1 - w) * idle * 0.02;
      upperArmR.rotation.z = 0.1 + w * 0.04 - (1 - w) * idle * 0.02;
      shoulderL.rotation.x = w * swing * 0.12;
      shoulderR.rotation.x = -w * swing * 0.12;
      // elbows bend forward, more on the forward-swinging arm
      forearmL.rotation.x = -0.2 - w * Math.max(0, -Math.sin(ph)) * 0.62 - (1 - w) * 0.04 + (1 - w) * idle * 0.04;
      forearmR.rotation.x = -0.2 - w * Math.max(0, Math.sin(ph)) * 0.62 - (1 - w) * 0.04 - (1 - w) * idle * 0.04;
      handL.rotation.x = w * 0.14 * Math.sin(ph + 0.7);
      handR.rotation.x = -w * 0.14 * Math.sin(ph + 0.7);

      // legs
      thighL.rotation.x = swing;
      thighR.rotation.x = -swing;
      thighL.rotation.z = -0.025;
      thighR.rotation.z = 0.025;
      shinL.rotation.x = w * Math.max(0, -Math.sin(ph - 0.35)) * 0.95 + (1 - w) * (0.035 + Math.max(0, -breathe) * 0.02);
      shinR.rotation.x = w * Math.max(0, Math.sin(ph - 0.35)) * 0.95 + (1 - w) * 0.035;
      footL.rotation.x = -(thighL.rotation.x + shinL.rotation.x) * 0.55;
      footR.rotation.x = -(thighR.rotation.x + shinR.rotation.x) * 0.55;

      // Jump overlay: tuck both knees, lift the arms outward and stretch during
      // the flight arc, then squash softly on landing. The shadow stays pinned
      // to the grass while the root is lifted by WorldEngine.
      const phase = Math.min(1, Math.max(0, jump?.phase ?? 0));
      const air = Math.sin(Math.PI * phase);
      const landing = Math.min(1, Math.max(0, jump?.landing ?? 0));
      if (air > 0.001) {
        thighL.rotation.x += 0.52 * air;
        thighR.rotation.x += 0.38 * air;
        shinL.rotation.x += 0.88 * air;
        shinR.rotation.x += 0.7 * air;
        footL.rotation.x -= 0.32 * air;
        footR.rotation.x -= 0.26 * air;
        upperArmL.rotation.z -= 0.82 * air;
        upperArmR.rotation.z += 0.82 * air;
        upperArmL.rotation.x -= 0.28 * air;
        upperArmR.rotation.x -= 0.28 * air;
        forearmL.rotation.x -= 0.28 * air;
        forearmR.rotation.x -= 0.28 * air;
        spine.rotation.x -= 0.08 * air;
      }
      const lift = jump?.height ?? 0;
      model.scale.set(1 + 0.025 * air + 0.035 * landing, 1 + 0.055 * air - 0.085 * landing, 1 + 0.025 * air + 0.035 * landing);
      shadow.position.y = 0.028 - lift;
      shadow.scale.setScalar(1 - Math.min(0.32, lift * 0.28));
      (shadow.material as THREE.MeshBasicMaterial).opacity = 0.22 * (1 - Math.min(0.52, lift * 0.36));

      // natural blink: one blink every ~3.6 s (occasionally a double blink)
      const cycle = elapsed % 3.7;
      let closure = 0;
      if (cycle > 3.42) closure = Math.sin(((cycle - 3.42) / 0.26) * Math.PI);
      else if (cycle > 0.08 && cycle < 0.22) closure = Math.sin(((cycle - 0.08) / 0.14) * Math.PI) * 0.85;
      lidB.scale.y = lidRest + Math.max(0, closure) * (1 - lidRest);
    },
  };
}
