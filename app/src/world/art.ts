import * as THREE from "three";
import { addClouds, addSoftShadow, makeLabel, makeLabelTexture, toonGradientMap } from "../games/kit";
import type { AvatarId, SubjectId } from "../core/types";

export type Animator = (t: number, dt: number) => void;

export interface Theme {
  skyTop: string;
  skyBottom: string;
  water: string;
  waterDeep: string;
  ground: string;
  groundAccent: string;
  path: string;
  sand: string;
  foliage: string[];
  rock: string;
  glow: string;
  cloudSeed: number;
}

export const THEMES: Record<"hub" | SubjectId, Theme> = {
  hub: {
    skyTop: "#8DD4D0",
    skyBottom: "#FAEDD5",
    water: "#2F8C85",
    waterDeep: "#1F6F6B",
    ground: "#D7E8BC",
    groundAccent: "#C4DAA6",
    path: "#F4E8CD",
    sand: "#EFE1BF",
    foliage: ["#4F9D6E", "#6DB17C", "#8CC58A", "#E3B652"],
    rock: "#B6B7A4",
    glow: "#F4C766",
    cloudSeed: 13,
  },
  chinese: {
    skyTop: "#F4C5A7",
    skyBottom: "#FFF3DF",
    water: "#4E9A90",
    waterDeep: "#347D76",
    ground: "#F1E2C8",
    groundAccent: "#E8D5B5",
    path: "#FBF0DC",
    sand: "#E7D3B1",
    foliage: ["#E4AC49", "#D68B4D", "#C87152", "#8EAE74"],
    rock: "#B6A99A",
    glow: "#F7C66A",
    cloudSeed: 21,
  },
  math: {
    skyTop: "#F5D489",
    skyBottom: "#FFF7E7",
    water: "#3E928C",
    waterDeep: "#2B736F",
    ground: "#F3E6CC",
    groundAccent: "#EAD8B4",
    path: "#FAF0D9",
    sand: "#E8D5AE",
    foliage: ["#D8A13D", "#E4B851", "#B67D31", "#8EAE74"],
    rock: "#B9AE9A",
    glow: "#F5C86A",
    cloudSeed: 31,
  },
  english: {
    skyTop: "#8FCDE9",
    skyBottom: "#F0F9FA",
    water: "#2F87AC",
    waterDeep: "#1F6D8E",
    ground: "#EFE5CE",
    groundAccent: "#E4D7B8",
    path: "#FBF4E3",
    sand: "#E8DABC",
    foliage: ["#6DAF8E", "#8CC7A5", "#5B9C7F", "#E8B24E"],
    rock: "#B7B6A5",
    glow: "#F6D887",
    cloudSeed: 41,
  },
  science: {
    skyTop: "#A6DDB9",
    skyBottom: "#F6FAEC",
    water: "#3F9788",
    waterDeep: "#2A776B",
    ground: "#DDEACB",
    groundAccent: "#CBE0B6",
    path: "#F5F3E0",
    sand: "#E1E1C3",
    foliage: ["#4F9B6B", "#6AB17C", "#8DC790", "#D6B35A"],
    rock: "#ABB3A2",
    glow: "#F2CF77",
    cloudSeed: 51,
  },
};

export class MatBank {
  private map = new Map<string, THREE.MeshToonMaterial>();
  private basicMap = new Map<string, THREE.MeshBasicMaterial>();
  /** Shared 4-step cel-shading ramp for every toon material in this scene. */
  readonly gradient = toonGradientMap();

  std(
    color: string,
    opts: { roughness?: number; metalness?: number; emissive?: string; emissiveIntensity?: number; transparent?: boolean; opacity?: number; side?: THREE.Side } = {},
  ): THREE.MeshToonMaterial {
    // The world is cel-shaded: roughness / metalness are accepted for
    // compatibility with existing callers but intentionally folded away.
    const key = `${color}|${opts.emissive ?? ""}|${opts.emissiveIntensity ?? 0}|${opts.transparent ?? false}|${opts.opacity ?? 1}|${opts.side ?? 0}`;
    let m = this.map.get(key);
    if (!m) {
      m = new THREE.MeshToonMaterial({
        color,
        gradientMap: this.gradient,
        emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        side: opts.side ?? THREE.FrontSide,
      });
      this.map.set(key, m);
    }
    return m;
  }

  basic(color: string, opts: { opacity?: number; side?: THREE.Side; depthWrite?: boolean } = {}): THREE.MeshBasicMaterial {
    const key = `${color}|${opts.opacity ?? 1}|${opts.side ?? 0}|${opts.depthWrite ?? true}`;
    let m = this.basicMap.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        color,
        transparent: opts.opacity !== undefined && opts.opacity < 1,
        opacity: opts.opacity ?? 1,
        side: opts.side ?? THREE.FrontSide,
        depthWrite: opts.depthWrite ?? true,
        toneMapped: false,
      });
      this.basicMap.set(key, m);
    }
    return m;
  }
}

export interface PutOptions {
  cast?: boolean;
  receive?: boolean;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  renderOrder?: number;
}

export function put(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: PutOptions = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  if (opts.sx !== undefined || opts.sy !== undefined || opts.sz !== undefined) {
    mesh.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  }
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? false;
  if (opts.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
  parent.add(mesh);
  return mesh;
}

export function addLabel(
  parent: THREE.Object3D,
  text: string,
  opts: Parameters<typeof makeLabel>[1],
  x: number,
  y: number,
  z: number,
): THREE.Sprite {
  const sp = makeLabel(text, opts);
  sp.position.set(x, y, z);
  parent.add(sp);
  return sp;
}

// ---------------------------------------------------------------------------
// Vegetation and small props
// ---------------------------------------------------------------------------

export function addSoftBlob(scene: THREE.Scene, x: number, z: number, radius: number): void {
  addSoftShadow(scene, x, z, radius);
}

export function addRoundTree(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#5BA875", withShadow = true): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(0.2 * s, 0.3 * s, 1.7 * s, 7), mats.std("#855B3D"), 0, 0.85 * s, 0);
  const clusters = [
    [-0.5, 2.1, 0.1, 0.78, 0],
    [0.48, 2.2, -0.1, 0.86, 0.08],
    [0, 2.85, 0, 1.05, -0.05],
    [-0.1, 2.3, 0.55, 0.66, 0],
  ];
  for (const [dx, dy, dz, r, dzDark] of clusters) {
    put(g, new THREE.IcosahedronGeometry(r * s, 1), mats.std(color), dx * s, dy * s, dz * s, {
      sy: 0.82,
      ry: dzDark * 20,
    });
  }
  put(g, new THREE.IcosahedronGeometry(0.42 * s, 1), mats.std(mixHex(color, "#F6E6A8", 0.3)), 0.36 * s, 3.12 * s, 0.15 * s, { sy: 0.9 });
  parent.add(g);
  if (withShadow && parent instanceof THREE.Scene) addSoftShadow(parent, x, z, 1.15 * s);
  return g;
}

export function addPine(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#4B9570"): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(0.16 * s, 0.25 * s, 1.4 * s, 7), mats.std("#7A5539"), 0, 0.7 * s, 0);
  for (let i = 0; i < 3; i++) {
    put(g, new THREE.ConeGeometry((1.05 - i * 0.22) * s, (1.5 - i * 0.15) * s, 8), mats.std(mixHex(color, "#E5F0D8", i * 0.08)), 0, (1.55 + i * 0.85) * s, 0, { ry: i * 0.5 });
  }
  parent.add(g);
  if (parent instanceof THREE.Scene) addSoftShadow(parent, x, z, 0.95 * s);
  return g;
}

export function addGinkgo(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#E2AE4B"): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(0.22 * s, 0.36 * s, 2.4 * s, 7), mats.std("#7A563B"), 0, 1.2 * s, 0, { rz: 0.03 });
  for (const [dx, dy, dz, r] of [
    [-0.55, 2.9, 0.05, 0.75],
    [0.55, 3.05, 0.1, 0.8],
    [0.05, 3.75, 0, 0.92],
    [-0.15, 3.35, -0.45, 0.65],
    [0.35, 2.85, 0.45, 0.58],
  ]) {
    put(g, new THREE.IcosahedronGeometry(r * s, 1), mats.std(mixHex(color, "#FFF0B5", (dy - 2.8) * 0.12)), dx * s, dy * s, dz * s, { sy: 0.8, rz: 0.2 + dx });
  }
  parent.add(g);
  if (parent instanceof THREE.Scene) addSoftShadow(parent, x, z, 1.0 * s);
  return g;
}

export function addBush(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#6BAB78"): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  for (const [dx, dz, r, tone] of [
    [-0.35, 0.05, 0.52, 0],
    [0.35, 0.1, 0.46, 0.08],
    [0, -0.15, 0.58, -0.04],
  ]) {
    put(g, new THREE.IcosahedronGeometry(r * s, 1), mats.std(mixHex(color, "#D9EDC9", tone)), dx * s, 0.43 * s, dz * s, { sy: 0.78 });
  }
  parent.add(g);
  return g;
}

export function addRock(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#B7BAA8"): THREE.Mesh {
  const m = put(parent, new THREE.DodecahedronGeometry(0.5 * s, 0), mats.std(color), x, 0.27 * s, z, { ry: x * 1.3, rz: z * 0.2, sy: 0.7 });
  m.receiveShadow = true;
  return m;
}

export function addFlower(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#F4A28E"): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(0.025 * s, 0.035 * s, 0.42 * s, 5), mats.std("#5D9C6B"), 0, 0.21 * s, 0, { cast: false });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    put(g, new THREE.SphereGeometry(0.075 * s, 6, 5), mats.std(color), Math.cos(a) * 0.1 * s, 0.46 * s + Math.sin(a) * 0.07 * s, Math.sin(a) * 0.11 * s, { cast: false, sy: 0.6, sz: 0.55 });
  }
  put(g, new THREE.SphereGeometry(0.08 * s, 7, 5), mats.std("#F5CC6B"), 0, 0.48 * s, 0, { cast: false });
  parent.add(g);
  return g;
}

export function addMushroom(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(0.07 * s, 0.1 * s, 0.25 * s, 6), mats.std("#F1E3C8"), 0, 0.125 * s, 0, { cast: false });
  put(g, new THREE.SphereGeometry(0.22 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mats.std("#D9664C"), 0, 0.23 * s, 0, { cast: false, sy: 0.7 });
  for (const [dx, dz] of [[-0.1, 0.05], [0.12, 0.02], [0.01, -0.11]]) {
    put(g, new THREE.SphereGeometry(0.038 * s, 5, 4), mats.std("#FFF4DC"), dx * s, 0.39 * s, dz * s, { cast: false, sy: 0.4 });
  }
  parent.add(g);
  return g;
}

export function addStoneLantern(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const stone = mats.std("#CFC7B5");
  put(g, new THREE.CylinderGeometry(0.34 * s, 0.42 * s, 0.22 * s, 8), stone, 0, 0.11 * s, 0);
  put(g, new THREE.CylinderGeometry(0.13 * s, 0.18 * s, 1.25 * s, 8), stone, 0, 0.82 * s, 0);
  put(g, new THREE.CylinderGeometry(0.42 * s, 0.3 * s, 0.18 * s, 8), stone, 0, 1.48 * s, 0);
  put(g, new THREE.BoxGeometry(0.52 * s, 0.55 * s, 0.52 * s), mats.std("#F4D786", { emissive: "#F3B64E", emissiveIntensity: 0.5 }), 0, 1.84 * s, 0);
  put(g, new THREE.ConeGeometry(0.55 * s, 0.38 * s, 6), mats.std("#B27B50"), 0, 2.29 * s, 0);
  put(g, new THREE.SphereGeometry(0.1 * s, 8, 6), mats.std("#E9BB5D", { roughness: 0.4, metalness: 0.2 }), 0, 2.54 * s, 0);
  parent.add(g);
  return g;
}

export function addCrystal(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#8FCFC1"): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const mat = mats.std(color, { roughness: 0.25, metalness: 0.12, emissive: color, emissiveIntensity: 0.14 });
  put(g, new THREE.OctahedronGeometry(0.55 * s, 0), mat, 0, 0.62 * s, 0, { sy: 1.7, ry: 0.3 });
  put(g, new THREE.OctahedronGeometry(0.3 * s, 0), mat, 0.45 * s, 0.32 * s, 0.15 * s, { sy: 1.5, rz: -0.25 });
  put(g, new THREE.OctahedronGeometry(0.22 * s, 0), mat, -0.35 * s, 0.24 * s, -0.12 * s, { sy: 1.2, rz: 0.35 });
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Hub and zone landmarks
// ---------------------------------------------------------------------------

export function makeStarTree(parent: THREE.Object3D, mats: MatBank, animators: Animator[], x = 0, z = -0.3): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  // round stone planter
  put(g, new THREE.CylinderGeometry(2.55, 2.75, 0.28, 28), mats.std("#D8CFB7"), 0, 0.14, 0, { receive: true });
  put(g, new THREE.CylinderGeometry(2.15, 2.2, 0.16, 28), mats.std("#B9D59C"), 0, 0.34, 0, { receive: true, cast: false });
  put(g, new THREE.TorusGeometry(1.75, 0.11, 8, 30), mats.std("#EFE1BD"), 0, 0.38, 0, { rx: Math.PI / 2, cast: false });
  // trunk
  const trunkG = new THREE.Group();
  put(trunkG, new THREE.CylinderGeometry(0.58, 0.9, 3.9, 9), mats.std("#805A3C"), 0, 2.4, 0, { rz: -0.03 });
  put(trunkG, new THREE.CylinderGeometry(0.22, 0.42, 2.2, 7), mats.std("#8E6544"), -0.82, 4.1, 0, { rz: 0.58 });
  put(trunkG, new THREE.CylinderGeometry(0.21, 0.38, 2.3, 7), mats.std("#8E6544"), 0.86, 4.2, 0, { rz: -0.58 });
  put(trunkG, new THREE.CylinderGeometry(0.16, 0.3, 1.8, 7), mats.std("#8E6544"), 0.1, 4.95, -0.15, { rz: 0.14, rx: -0.28 });
  g.add(trunkG);
  // foliage crown, gently swaying
  const crown = new THREE.Group();
  crown.position.y = 0.0;
  const clusters: [number, number, number, number, string][] = [
    [-1.35, 5.25, 0.1, 1.15, "#4D946D"],
    [1.35, 5.4, -0.1, 1.22, "#579D73"],
    [0.05, 6.35, 0, 1.55, "#77B77D"],
    [-0.8, 6.2, 0.7, 1.0, "#8AC487"],
    [0.85, 6.85, 0.2, 1.05, "#95CA8A"],
    [0.05, 5.2, 0.85, 0.95, "#69AC78"],
    [-0.3, 7.35, -0.2, 0.98, "#A6D193"],
  ];
  for (const [dx, y, dz, r, color] of clusters) {
    put(crown, new THREE.IcosahedronGeometry(r, 1), mats.std(color), dx, y, dz, { sy: 0.87, rz: dx * 0.12 });
  }
  // knowledge orbs in four subject colours
  for (const [dx, y, dz, color] of [
    [-1.35, 5.5, 0.9, "#E8795A"],
    [1.25, 5.75, 0.85, "#E8B04A"],
    [0.5, 6.55, 1.35, "#4F97C4"],
    [-0.55, 6.9, -0.9, "#5BA875"],
  ] as [number, number, number, string][]) {
    const orb = put(crown, new THREE.SphereGeometry(0.24, 12, 9), mats.std(color, { roughness: 0.3, emissive: color, emissiveIntensity: 0.38 }), dx, y, dz);
    animators.push((t) => {
      orb.scale.setScalar(1 + Math.sin(t * 2.1 + dx) * 0.08);
    });
  }
  // top star
  const starMat = mats.std("#F4C766", { roughness: 0.35, metalness: 0.25, emissive: "#F4C766", emissiveIntensity: 0.5 });
  const star = new THREE.Group();
  put(star, new THREE.OctahedronGeometry(0.62, 0), starMat, 0, 0, 0, { sy: 1.35 });
  put(star, new THREE.OctahedronGeometry(0.33, 0), starMat, 0, 0, 0, { sy: 1.35, ry: Math.PI / 4 });
  star.position.set(0.05, 8.55, 0);
  crown.add(star);
  g.add(crown);
  animators.push((t) => {
    crown.rotation.z = Math.sin(t * 0.72) * 0.018;
    crown.rotation.x = Math.sin(t * 0.55 + 1) * 0.012;
    star.rotation.y = t * 0.5;
    star.position.y = 8.55 + Math.sin(t * 1.7) * 0.08;
  });
  // plaque
  addLabel(g, "星芽树", { bg: "#FBF3DF", borderColor: "#D6B16B", color: "#173B37", height: 0.5, paddingX: 26, paddingY: 14, radius: 28 }, 0, 1.04, 2.95);
  // little mushrooms and blooms around planter
  for (const [dx, dz, sc] of [[-2.2, 1.3, 0.8], [2.3, 1.2, 0.7], [2.1, -1.4, 0.6]] as [number, number, number][]) {
    addMushroom(g, mats, dx, dz, sc);
  }
  parent.add(g);
  return g;
}

export function createPagoda(mats: MatBank, x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const cream = mats.std("#F7E8CC");
  const red = mats.std("#D9664C");
  const redDark = mats.std("#B84D3A");
  const wood = mats.std("#9A6A49");
  const gold = mats.std("#EDBF5D", { roughness: 0.4, metalness: 0.25 });
  // stone terrace
  put(g, new THREE.CylinderGeometry(3.5 * scale, 3.8 * scale, 0.35 * scale, 8), mats.std("#D7CBB4"), 0, 0.175 * scale, 0, { receive: true });
  put(g, new THREE.CylinderGeometry(2.85 * scale, 3.0 * scale, 0.35 * scale, 8), cream, 0, 0.5 * scale, 0);
  // three storeys
  for (let i = 0; i < 3; i++) {
    const s = scale * (1 - i * 0.17);
    const baseY = (0.68 + i * 2.02) * scale;
    const w = 3.4 * s;
    put(g, new THREE.BoxGeometry(w, 1.45 * s, w), cream, 0, baseY + 0.72 * s, 0);
    put(g, new THREE.BoxGeometry(w * 0.66, 1.05 * s, 0.06), redDark, 0, baseY + 0.72 * s, w / 2 + 0.035);
    // windows / doors
    put(g, new THREE.BoxGeometry(w * 0.26, 0.72 * s, 0.08), mats.std("#F4C96C", { emissive: "#E8A33D", emissiveIntensity: 0.35 }), 0, baseY + 0.78 * s, w / 2 + 0.07);
    put(g, new THREE.BoxGeometry(0.08, 0.72 * s, w * 0.26), mats.std("#F4C96C", { emissive: "#E8A33D", emissiveIntensity: 0.35 }), w / 2 + 0.07, baseY + 0.78 * s, 0);
    put(g, new THREE.BoxGeometry(0.08, 0.72 * s, w * 0.26), mats.std("#F4C96C", { emissive: "#E8A33D", emissiveIntensity: 0.35 }), -w / 2 - 0.07, baseY + 0.78 * s, 0);
    // layered roof
    put(g, new THREE.ConeGeometry(w * 0.92, 0.95 * s, 4, 1), red, 0, baseY + 1.9 * s, 0, { ry: Math.PI / 4 });
    put(g, new THREE.BoxGeometry(w * 1.02, 0.1 * s, w * 1.02), redDark, 0, baseY + 1.42 * s, 0);
    // corner posts
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      put(g, new THREE.CylinderGeometry(0.09 * s, 0.1 * s, 1.62 * s, 6), wood, sx * w * 0.47, baseY + 0.8 * s, sz * w * 0.47);
    }
    if (i < 2) {
      // tiny dangling lanterns at eaves
      for (const sx of [-1, 1]) {
        put(g, new THREE.CylinderGeometry(0.02, 0.02, 0.34 * s, 4), wood, sx * w * 0.68, baseY + 1.24 * s, 0, { cast: false });
        put(g, new THREE.SphereGeometry(0.19 * s, 10, 8), mats.std("#E7654F", { emissive: "#E7654F", emissiveIntensity: 0.35 }), sx * w * 0.68, baseY + 1.04 * s, 0, { sy: 1.2, cast: false });
      }
    }
  }
  // finial
  put(g, new THREE.CylinderGeometry(0.07 * scale, 0.11 * scale, 1.4 * scale, 7), gold, 0, 7.65 * scale, 0);
  put(g, new THREE.SphereGeometry(0.24 * scale, 10, 8), gold, 0, 8.1 * scale, 0);
  put(g, new THREE.SphereGeometry(0.14 * scale, 10, 8), gold, 0, 8.58 * scale, 0);
  return g;
}

export function addGear(parent: THREE.Object3D, mats: MatBank, animators: Animator[], x: number, y: number, z: number, radius: number, color = "#D9A23A", speed = 0.35, teeth = 12): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const gold = mats.std(color, { roughness: 0.36, metalness: 0.35, emissive: color, emissiveIntensity: 0.06 });
  put(g, new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, 0.34, 24), gold, 0, 0, 0, { rx: Math.PI / 2 });
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    put(g, new THREE.BoxGeometry(radius * 0.27, radius * 0.23, 0.34), gold, Math.cos(a) * radius * 0.86, Math.sin(a) * radius * 0.86, 0, { rz: a });
  }
  put(g, new THREE.CylinderGeometry(radius * 0.34, radius * 0.34, 0.48, 20), mats.std("#B47E1E", { roughness: 0.3, metalness: 0.45 }), 0, 0, 0.02, { rx: Math.PI / 2 });
  put(g, new THREE.CylinderGeometry(radius * 0.17, radius * 0.17, 0.6, 14), mats.std("#F7E7BE"), 0, 0, 0.02, { rx: Math.PI / 2 });
  parent.add(g);
  animators.push((_t, dt) => {
    g.rotation.z += speed * dt;
  });
  return g;
}

export function createGearTower(parent: THREE.Object3D, mats: MatBank, animators: Animator[], x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const wood = mats.std("#9A6A49");
  put(g, new THREE.BoxGeometry(6.8 * scale, 0.35 * scale, 0.5 * scale), wood, 0, 3.2 * scale, -0.1, { receive: true });
  for (const sx of [-1, 1]) {
    put(g, new THREE.BoxGeometry(0.42 * scale, 6.1 * scale, 0.45 * scale), wood, sx * 2.8 * scale, 3.05 * scale, -0.15);
    put(g, new THREE.BoxGeometry(0.32 * scale, 0.45 * scale, 1.5 * scale), wood, sx * 2.8 * scale, 0.22 * scale, 0.4);
  }
  // beams and a star/clock centre
  const gearG = new THREE.Group();
  gearG.position.set(-0.2 * scale, 4.75 * scale, 0.2);
  addGear(gearG, mats, animators, 0, 0, 0, 1.55 * scale, "#E2AE46", 0.32, 12);
  addGear(gearG, mats, animators, 1.95 * scale, 0.1 * scale, 0.1, 0.9 * scale, "#D0902D", -0.46, 10);
  addGear(gearG, mats, animators, -1.9 * scale, -0.55 * scale, 0.15, 0.72 * scale, "#F0C56A", 0.5, 9);
  g.add(gearG);
  // clock
  put(g, new THREE.CylinderGeometry(1.05 * scale, 1.05 * scale, 0.3 * scale, 24), mats.std("#F9EFD9"), 0, 7.45 * scale, 0.12, { rx: Math.PI / 2 });
  put(g, new THREE.TorusGeometry(1.02 * scale, 0.13 * scale, 8, 28), mats.std("#B47E1E", { roughness: 0.4, metalness: 0.3 }), 0, 7.45 * scale, 0.3);
  put(g, new THREE.BoxGeometry(0.1 * scale, 0.68 * scale, 0.05), mats.std("#31483F"), 0, 7.66 * scale, 0.32, { rz: 0.5 });
  put(g, new THREE.BoxGeometry(0.1 * scale, 0.5 * scale, 0.05), mats.std("#31483F"), 0.2 * scale, 7.36 * scale, 0.33, { rz: -1.1 });
  // crates at floor edge
  addCrates(g, mats, -4.6, 0.3, 0.72);
  addCrates(g, mats, 4.6, 0.15, 0.62);
  parent.add(g);
  return g;
}

export function addCrates(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const wood = mats.std("#C9955F");
  const dark = mats.std("#A97544");
  const light = mats.std("#E2B67C");
  const box = (bx: number, by: number, bz: number, sz: number, ry = 0) => {
    const bg = new THREE.Group();
    bg.position.set(bx, by, bz);
    bg.rotation.y = ry;
    put(bg, new THREE.BoxGeometry(0.95 * sz, 0.82 * sz, 0.95 * sz), wood, 0, 0, 0);
    put(bg, new THREE.BoxGeometry(1.0 * sz, 0.1 * sz, 1.0 * sz), dark, 0, 0.41 * sz, 0);
    put(bg, new THREE.BoxGeometry(1.0 * sz, 0.1 * sz, 1.0 * sz), dark, 0, -0.36 * sz, 0);
    put(bg, new THREE.BoxGeometry(0.1 * sz, 0.78 * sz, 1.0 * sz), light, 0, 0, 0);
    g.add(bg);
  };
  box(0, 0.45, 0, s);
  box(0.95 * s, 0.45, 0.1 * s, s, 0.16);
  box(0.45 * s, 1.26 * s, 0, s * 0.88, -0.2);
  parent.add(g);
  return g;
}

export function createLighthouse(parent: THREE.Object3D, mats: MatBank, animators: Animator[], x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  // rocky base
  put(g, new THREE.CylinderGeometry(2.0 * scale, 2.35 * scale, 0.65 * scale, 10), mats.std("#B7B4A2"), 0, 0.325 * scale, 0, { receive: true });
  const towerH = 6.6 * scale;
  const bands = 6;
  for (let i = 0; i < bands; i++) {
    const y0 = 0.62 * scale + (i / bands) * towerH;
    const y1 = 0.62 * scale + ((i + 1) / bands) * towerH;
    const r0 = (1.35 - 0.55 * (i / bands)) * scale;
    const r1 = (1.35 - 0.55 * ((i + 1) / bands)) * scale;
    put(g, new THREE.CylinderGeometry(r1, r0, y1 - y0 + 0.02, 16), mats.std(i % 2 === 0 ? "#F7EFD9" : "#4B8FBE"), 0, (y0 + y1) / 2, 0);
  }
  // door and windows
  put(g, new THREE.BoxGeometry(0.62 * scale, 1.1 * scale, 0.12 * scale), mats.std("#7A543D"), 0, 1.2 * scale, 0.95 * scale);
  put(g, new THREE.BoxGeometry(0.4 * scale, 0.56 * scale, 0.08 * scale), mats.std("#F5D986", { emissive: "#F2C65C", emissiveIntensity: 0.35 }), 0.1 * scale, 4.45 * scale, 0.73 * scale);
  // gallery
  const gy = 0.62 * scale + towerH;
  put(g, new THREE.CylinderGeometry(1.25 * scale, 1.1 * scale, 0.2 * scale, 18), mats.std("#3B6E8C"), 0, gy + 0.1 * scale, 0);
  put(g, new THREE.TorusGeometry(1.17 * scale, 0.055 * scale, 6, 26), mats.std("#F4D277"), 0, gy + 0.62 * scale, 0, { rx: Math.PI / 2 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    put(g, new THREE.CylinderGeometry(0.035 * scale, 0.035 * scale, 0.55 * scale, 4), mats.std("#3B6E8C"), Math.cos(a) * 1.16 * scale, gy + 0.36 * scale, Math.sin(a) * 1.16 * scale, { cast: false });
  }
  // lantern room
  put(g, new THREE.CylinderGeometry(0.74 * scale, 0.86 * scale, 0.22 * scale, 14), mats.std("#3B6E8C"), 0, gy + 0.33 * scale, 0);
  put(g, new THREE.CylinderGeometry(0.62 * scale, 0.66 * scale, 1.1 * scale, 14), mats.std("#FFE8A3", { roughness: 0.3, emissive: "#FFD16B", emissiveIntensity: 1.15 }), 0, gy + 1.0 * scale, 0);
  for (const dx of [-0.42, 0, 0.42]) {
    put(g, new THREE.BoxGeometry(0.06 * scale, 1.12 * scale, 0.06 * scale), mats.std("#3B6E8C"), dx * scale, gy + 1.0 * scale, 0.62 * scale, { cast: false });
  }
  put(g, new THREE.ConeGeometry(0.95 * scale, 0.9 * scale, 16), mats.std("#3B6E8C"), 0, gy + 2.02 * scale, 0);
  put(g, new THREE.SphereGeometry(0.13 * scale, 8, 6), mats.std("#F4C766", { roughness: 0.35, metalness: 0.2 }), 0, gy + 2.55 * scale, 0);
  // sweeping light beams
  const beams = new THREE.Group();
  beams.position.set(0, gy + 1.0 * scale, 0);
  for (const sign of [-1, 1]) {
    const beam = put(beams, new THREE.ConeGeometry(0.65 * scale, 4.6 * scale, 12, 1, true), mats.basic("#FFE8A8", { opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }), sign * 2.7 * scale, 0.1 * scale, 0, { rz: sign * Math.PI / 2, cast: false });
    beam.renderOrder = 1;
  }
  g.add(beams);
  animators.push((t) => {
    beams.rotation.y = Math.sin(t * 0.55) * 0.75;
    beams.rotation.x = Math.sin(t * 0.4 + 0.5) * 0.16;
  });
  parent.add(g);
  return g;
}

export function createGreenhouse(parent: THREE.Object3D, mats: MatBank, animators: Animator[], x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(3.7 * scale, 4.0 * scale, 0.7 * scale, 16), mats.std("#D8D3B8"), 0, 0.35 * scale, 0, { receive: true });
  const glass = mats.std("#BFEBDD", { roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.36, side: THREE.DoubleSide });
  put(g, new THREE.CylinderGeometry(3.25 * scale, 3.25 * scale, 2.3 * scale, 24), glass, 0, 1.85 * scale, 0, { cast: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3.25 * scale, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  dome.position.y = 3.0 * scale;
  dome.castShadow = false;
  g.add(dome);
  const frame = mats.std("#5F8D77", { roughness: 0.45, metalness: 0.35 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    put(g, new THREE.TorusGeometry(3.28 * scale, 0.055 * scale, 6, 24, Math.PI), frame, 0, 3.0 * scale, 0, { ry: a, cast: false });
  }
  put(g, new THREE.TorusGeometry(3.28 * scale, 0.08 * scale, 6, 32), frame, 0, 3.0 * scale, 0, { rx: Math.PI / 2, cast: false });
  put(g, new THREE.TorusGeometry(3.28 * scale, 0.07 * scale, 6, 32), frame, 0, 1.05 * scale, 0, { rx: Math.PI / 2, cast: false });
  // interior plants
  for (const [dx, dz, s, color] of [[-1.5, 0.5, 0.9, "#4C9A6B"], [0.4, -0.8, 1.1, "#75B77B"], [1.6, 0.9, 0.76, "#5FA877"], [-0.4, 1.3, 0.6, "#E5B854"]] as [number, number, number, string][]) {
    put(g, new THREE.CylinderGeometry(0.1 * s, 0.14 * s, 1.8 * s, 6), mats.std("#6B9A5E"), dx * scale, 1.55 * scale, dz * scale);
    put(g, new THREE.IcosahedronGeometry(0.75 * s, 1), mats.std(color), dx * scale, 2.8 * scale, dz * scale, { sy: 0.9, sz: 0.8 });
  }
  put(g, new THREE.CylinderGeometry(0.35 * scale, 0.45 * scale, 0.75 * scale, 8), mats.std("#C9A26A"), 0, 4.55 * scale, 0);
  put(g, new THREE.ConeGeometry(0.88 * scale, 1.5 * scale, 10), mats.std("#6E9D75"), 0, 5.55 * scale, 0);
  animators.push((t) => {
    dome.scale.setScalar(1 + Math.sin(t * 0.9) * 0.006);
  });
  // glowing beaker outside
  put(g, new THREE.CylinderGeometry(0.22 * scale, 0.3 * scale, 0.68 * scale, 10), mats.std("#DFF4EA", { transparent: true, opacity: 0.7, roughness: 0.15 }), -2.7 * scale, 0.95 * scale, 1.7 * scale);
  put(g, new THREE.CylinderGeometry(0.18 * scale, 0.26 * scale, 0.35 * scale, 10), mats.std("#7FD2B1", { roughness: 0.25, emissive: "#62C6A0", emissiveIntensity: 0.3 }), -2.7 * scale, 0.82 * scale, 1.7 * scale, { cast: false });
  parent.add(g);
  return g;
}

export function addGiantLeaves(parent: THREE.Object3D, mats: MatBank, x: number, z: number, s = 1, color = "#62AA78"): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.CylinderGeometry(0.14 * s, 0.26 * s, 2.9 * s, 7), mats.std("#5B9270"), 0, 1.45 * s, 0, { rz: 0.06 });
  for (const [dx, y, dz, len, ry, rz] of [
    [-0.7, 2.5, 0.2, 1.7, 0.3, 0.85],
    [0.75, 2.85, -0.1, 1.75, -0.4, -0.8],
    [0.1, 3.2, 0.45, 1.5, 0.1, 0.25],
    [-0.3, 3.4, -0.45, 1.3, -0.6, 0.5],
  ] as [number, number, number, number, number, number][]) {
    const leaf = put(g, new THREE.SphereGeometry(0.72 * s, 8, 5), mats.std(mixHex(color, "#D7EFB8", y * 0.04)), dx * s, y * s, dz * s, { sy: 0.14, sz: 0.55, ry, rz });
    leaf.castShadow = true;
    void len;
  }
  parent.add(g);
  return g;
}

export function addLabBench(parent: THREE.Object3D, mats: MatBank, animators: Animator[], x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  put(g, new THREE.BoxGeometry(3.6 * scale, 0.22 * scale, 1.3 * scale), mats.std("#DDBF8E"), 0, 1.0 * scale, 0);
  for (const sx of [-1.45, 1.45]) put(g, new THREE.BoxGeometry(0.22 * scale, 1.0 * scale, 1.1 * scale), mats.std("#A27A51"), sx * scale, 0.5 * scale, 0);
  const flask = put(g, new THREE.IcosahedronGeometry(0.48 * scale, 1), mats.std("#8AD6C1", { roughness: 0.2, transparent: true, opacity: 0.8 }), -0.85 * scale, 1.46 * scale, 0);
  const flask2 = put(g, new THREE.IcosahedronGeometry(0.36 * scale, 1), mats.std("#B7E4A5", { roughness: 0.2, transparent: true, opacity: 0.82 }), 0.45 * scale, 1.36 * scale, 0.15);
  put(g, new THREE.CylinderGeometry(0.08 * scale, 0.11 * scale, 0.5 * scale, 8), mats.std("#DFF4EA", { transparent: true, opacity: 0.7, roughness: 0.15 }), -0.85 * scale, 1.95 * scale, 0, { cast: false });
  put(g, new THREE.SphereGeometry(0.28 * scale, 10, 8), mats.std("#6FC2B3", { emissive: "#6FC2B3", emissiveIntensity: 0.25 }), 1.15 * scale, 1.35 * scale, 0, { cast: false, sy: 1.25 });
  put(g, new THREE.CylinderGeometry(0.11 * scale, 0.14 * scale, 0.32 * scale, 8), mats.std("#E8955E"), 1.15 * scale, 1.78 * scale, 0, { cast: false });
  animators.push((t) => {
    flask.position.y = 1.46 * scale + Math.sin(t * 1.6) * 0.035 * scale;
    flask2.position.y = 1.36 * scale + Math.sin(t * 1.3 + 1.2) * 0.03 * scale;
  });
  parent.add(g);
  return g;
}

export function addFlagString(parent: THREE.Object3D, mats: MatBank, animators: Animator[], a: [number, number, number], b: [number, number, number], count = 9): THREE.Group {
  const g = new THREE.Group();
  const colors = ["#E8795A", "#E8B04A", "#4F97C4", "#5BA875", "#F5E6C8"];
  const curvePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const sag = Math.sin(t * Math.PI) * 0.75;
    curvePts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag, a[2] + (b[2] - a[2]) * t));
  }
  const curve = new THREE.CatmullRomCurve3(curvePts);
  const rope = put(g, new THREE.TubeGeometry(curve, 28, 0.024, 4, false), mats.std("#665447"), 0, 0, 0, { cast: false });
  rope.frustumCulled = false;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const p = curve.getPoint(t);
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.46, 3), mats.std(colors[i % colors.length]));
    flag.position.copy(p);
    flag.rotation.x = Math.PI;
    flag.rotation.z = Math.sin(t * 7) * 0.1;
    flag.scale.z = 0.12;
    flag.castShadow = false;
    flag.userData.phase = t * 5;
    g.add(flag);
  }
  animators.push((time) => {
    g.children.forEach((c) => {
      if (c.userData.phase !== undefined) c.rotation.z = Math.sin(time * 1.8 + (c.userData.phase as number)) * 0.12;
    });
  });
  parent.add(g);
  return g;
}

export function addLanternArc(parent: THREE.Object3D, mats: MatBank, animators: Animator[], a: [number, number, number], b: [number, number, number], count = 6): THREE.Group {
  const g = new THREE.Group();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * 0.65, a[2] + (b[2] - a[2]) * t));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const rope = put(g, new THREE.TubeGeometry(curve, 24, 0.022, 4, false), mats.std("#5A4637"), 0, 0, 0, { cast: false });
  rope.frustumCulled = false;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const p = curve.getPoint(t);
    const l = new THREE.Group();
    const body = put(l, new THREE.SphereGeometry(0.28, 12, 9), mats.std("#E96D52", { emissive: "#E96D52", emissiveIntensity: 0.55 }), 0, -0.28, 0, { sy: 1.22, cast: false });
    put(l, new THREE.CylinderGeometry(0.13, 0.16, 0.1, 8), mats.std("#D7A23A", { roughness: 0.4, metalness: 0.3 }), 0, -0.02, 0, { cast: false });
    put(l, new THREE.CylinderGeometry(0.09, 0.13, 0.09, 8), mats.std("#D7A23A", { roughness: 0.4, metalness: 0.3 }), 0, -0.6, 0, { cast: false });
    put(l, new THREE.ConeGeometry(0.07, 0.26, 6), mats.std("#D7A23A"), 0, -0.75, 0, { cast: false });
    l.position.copy(p);
    l.userData.phase = i * 0.8;
    g.add(l);
    void body;
  }
  animators.push((time) => {
    g.children.forEach((c) => {
      if (c.userData.phase !== undefined) c.rotation.z = Math.sin(time * 1.2 + (c.userData.phase as number)) * 0.07;
    });
  });
  parent.add(g);
  return g;
}

export function addDistantIslets(scene: THREE.Scene, mats: MatBank, theme: Theme, spread = 1): void {
  const spots: [number, number, number][] = [
    [-25, -17, 1.3],
    [26, -10, 1.0],
    [18, 25, 1.2],
    [-28, 15, 0.9],
  ];
  for (const [sx, sz, baseScale] of spots) {
    const x = sx * spread;
    const z = sz * spread;
    const s = baseScale * (0.8 + 0.2 * spread);
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    put(g, new THREE.CylinderGeometry(2.4 * s, 3.0 * s, 1.4 * s, 10), mats.std("#7D9981"), 0, -0.7 * s, 0, { cast: false });
    put(g, new THREE.CylinderGeometry(2.3 * s, 2.5 * s, 0.4 * s, 10), mats.std(theme.ground), 0, 0.12 * s, 0, { cast: false });
    addPine(g, mats, -0.7 * s, 0.1 * s, 0.85 * s, theme.foliage[0]);
    addRoundTree(g, mats, 0.8 * s, -0.2 * s, 0.58 * s, theme.foliage[1], false);
    put(g, new THREE.ConeGeometry(3.0 * s, 1.8 * s, 8), mats.std("#A8C4A6", { roughness: 1 }), 0, 3.4 * s, -3.0 * s, { cast: false });
    scene.add(g);
  }
}

export function addFireflies(
  scene: THREE.Scene,
  center: [number, number],
  radius: number,
  count = 36,
  color = "#FFE5A1",
  animators?: Animator[],
): void {
  const positions = new Float32Array(count * 3);
  const seeds: { a: number; r: number; y: number; speed: number; phase: number }[] = [];
  let seed = 17 + Math.round(Math.abs(center[0] * 7 + center[1] * 11 + radius * 3));
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 1.2 + rnd() * Math.max(0.6, radius - 1.2);
    const y = 0.7 + rnd() * 4.6;
    const speed = 0.18 + rnd() * 0.35;
    const phase = rnd() * Math.PI * 2;
    seeds.push({ a, r, y, speed, phase });
    positions[i * 3] = center[0] + Math.cos(a) * r;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = center[1] + Math.sin(a) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color,
    size: 0.24,
    map: glowTexture(),
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    alphaTest: 0.01,
  });
  const points = new THREE.Points(geo, mat);
  points.name = "fireflies";
  points.frustumCulled = false;
  scene.add(points);
  if (animators) {
    animators.push((t) => {
      const arr = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        const s = seeds[i];
        const a = s.a + t * s.speed * 0.55;
        arr.setXYZ(
          i,
          center[0] + Math.cos(a) * s.r * (0.82 + 0.18 * Math.sin(t * 0.5 + s.phase)),
          s.y + Math.sin(t * (0.6 + s.speed) + s.phase) * 0.42,
          center[1] + Math.sin(a) * s.r * (0.82 + 0.18 * Math.sin(t * 0.45 + s.phase)),
        );
      }
      arr.needsUpdate = true;
      mat.opacity = 0.68 + 0.22 * Math.sin(t * 1.3);
    });
  }
}

export function addGardenCluster(parent: THREE.Object3D, mats: MatBank, x: number, z: number, count: number, seed = 1, palette = ["#F4A28E", "#F5D477", "#F3F0E4", "#E58C9D"]): void {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 0.25 + rnd() * 0.85;
    addFlower(parent, mats, x + Math.cos(a) * r, z + Math.sin(a) * r, 0.7 + rnd() * 0.5, palette[Math.floor(rnd() * palette.length)]);
  }
}

// ---------------------------------------------------------------------------
// Cartoon water, shoreline life and moving details
// ---------------------------------------------------------------------------

/**
 * Animated cel-style water overlay: layered ripple rings around several
 * centres, a breathing foam line around the shore, drifting wave bands and
 * twinkling glints. It sits just above the flat toon water discs and is
 * depth-tested behind the island. Pure GLSL, zero downloaded assets.
 */
export function addWaterRipples(scene: THREE.Scene, theme: Theme, animators: Animator[], islandR = 12.9): void {
  const geo = new THREE.CircleGeometry(Math.max(62, islandR * 4.8), 96);
  geo.rotateX(-Math.PI / 2);
  const uniforms = {
    uTime: { value: 0 },
    uAccent: { value: new THREE.Color(mixHex(theme.water, "#B9F2E8", 0.62)) },
    uFoam: { value: new THREE.Color("#F4FFFB") },
    uShallow: { value: new THREE.Color(mixHex(theme.water, "#79D4CB", 0.32)) },
    uIslandR: { value: islandR },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIslandR;
      uniform vec3 uAccent;
      uniform vec3 uFoam;
      uniform vec3 uShallow;
      varying vec3 vWorld;

      float rippleRing(vec2 p, vec2 c, float freq, float speed, float phase, float width) {
        float d = distance(p, c);
        float w = sin(d * freq - uTime * speed + phase);
        float ring = smoothstep(1.0 - width, 1.0, w);
        ring *= 0.55 + 0.45 * sin(d * 0.8 - uTime * 0.55 + phase);
        float fade = (1.0 - smoothstep(uIslandR * 0.16, uIslandR * 0.86, d)) * smoothstep(0.0, 1.0, d);
        return ring * fade;
      }

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec2 p = vWorld.xz;
        float d0 = length(p);
        float outside = smoothstep(uIslandR - 0.7, uIslandR + 1.0, d0);
        float farFade = 1.0 - smoothstep(uIslandR * 2.6, uIslandR * 4.3, d0);
        vec2 pp = p + vec2(0.0001);
        float ang = atan(pp.y, pp.x);

        // Shoreline foam: a wavy band that laps against the beach.
        float band = smoothstep(uIslandR - 0.4, uIslandR + 0.55, d0) * (1.0 - smoothstep(uIslandR + 2.3, uIslandR + 3.8, d0));
        float shoreWave = sin(d0 * 3.1 - uTime * 1.45 + sin(ang * 6.0 + uTime * 0.35) * 0.75);
        float shoreFoam = band * smoothstep(0.35, 0.95, shoreWave) * (0.55 + 0.4 * sin(ang * 13.0 + uTime * 0.55));
        float shoreLine = smoothstep(0.82, 1.0, sin(d0 * 5.4 - uTime * 1.9 + sin(ang * 9.0) * 0.5));
        shoreLine *= smoothstep(uIslandR + 0.15, uIslandR + 0.8, d0) * (1.0 - smoothstep(uIslandR + 1.2, uIslandR + 2.7, d0));

        // Multiple sets of expanding rings drifting across the bay.
        float ripples = 0.0;
        for (int i = 0; i < 7; i++) {
          float fi = float(i);
          float a = fi * 2.399 + 0.5;
          vec2 c = vec2(cos(a), sin(a)) * (uIslandR * 1.30 + uIslandR * 0.33 * sin(fi * 1.7));
          ripples += rippleRing(p, c, 2.15 + fi * 0.17, 1.35 + fi * 0.09, fi * 1.8, 0.17);
          ripples += rippleRing(p, c, 3.4 + fi * 0.2, 0.9 + fi * 0.05, fi * 2.4 + 1.7, 0.1) * 0.55;
        }

        // Broad, slow cel-style wave bands.
        float band1 = sin(p.x * 0.52 + sin(p.y * 0.33 + uTime * 0.35) * 1.6 + uTime * 0.55);
        float band2 = sin(p.y * 0.64 - p.x * 0.22 - uTime * 0.7 + 1.2);
        float bands = smoothstep(0.45, 0.92, band1 * 0.6 + band2 * 0.55) * 0.42;

        // Small sparkling sun glints: one soft round highlight per chosen cell
        // (never a full square cell, which would read as floating paper).
        vec2 gcell = p * 1.35 + vec2(uTime * 0.06, -uTime * 0.04);
        vec2 cell = floor(gcell);
        vec2 gf = fract(gcell) - 0.5;
        gf -= 0.13 * vec2(sin(hash21(cell + 3.1) * 19.0), cos(hash21(cell + 7.7) * 17.0));
        float h = hash21(cell);
        float tw = smoothstep(0.45, 0.98, sin(uTime * 1.7 + h * 41.0) * 0.5 + 0.5);
        float glint = step(0.82, h) * tw * smoothstep(0.095, 0.0, length(gf));

        float mask = outside * farFade;
        float foam = clamp(shoreFoam + shoreLine, 0.0, 1.0);
        float line = clamp(ripples, 0.0, 1.0);
        vec3 col = mix(uAccent, uFoam, clamp(foam + line * 0.85 + glint, 0.0, 1.0));
        col = mix(uShallow, col, clamp(foam + line + bands + glint, 0.0, 1.0));
        float alpha = clamp(foam * 0.88 + line * 0.62 + bands * 0.24 + glint * 0.75, 0.0, 0.94) * mask;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "water-ripples";
  mesh.position.y = -1.218;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  scene.add(mesh);
  animators.push((t) => {
    uniforms.uTime.value = t;
  });
}

/** Cartoon cattails and reed blades around the shoreline, swaying in the breeze. */
export function addShoreReeds(scene: THREE.Scene, mats: MatBank, animators: Animator[], islandR = 12.9): void {
  const spots: [number, number, number][] = [
    [islandR + 0.75, -3.4, 1.0],
    [-islandR - 0.45, 4.6, 0.92],
    [7.1, -islandR - 0.75, 1.04],
    [-7.6, -islandR - 0.55, 0.94],
    [islandR + 0.85, 7.8, 0.86],
    [-islandR - 0.3, -8.2, 0.9],
  ];
  spots.forEach(([x, z, s], idx) => {
    const g = new THREE.Group();
    g.name = "shore-reeds";
    g.position.set(x, -0.18, z);
    const count = 4 + (idx % 2);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + idx * 0.7;
      const px = Math.cos(a) * (i === 0 ? 0.05 : 0.28);
      const pz = Math.sin(a) * (i === 0 ? 0.05 : 0.28);
      const h = (1.05 + 0.32 * ((i + idx) % 3)) * s;
      put(g, new THREE.CylinderGeometry(0.022, 0.034, h, 5), mats.std(i % 2 ? "#4F9B6D" : "#63AE79"), px, h / 2, pz, {
        rz: Math.cos(a) * 0.11,
        rx: Math.sin(a) * 0.09,
        cast: false,
      });
      put(g, new THREE.ConeGeometry(0.075, h * 0.78, 4), mats.std(i % 2 ? "#79BE84" : "#5CA877"), px + 0.08, h * 0.42, pz + 0.03, {
        rz: 0.55 + 0.12 * i,
        rx: 0.18,
        sx: 0.55,
        cast: false,
      });
      put(g, new THREE.CapsuleGeometry(0.055, 0.2, 3, 6), mats.std("#8A5B39"), px + Math.cos(a) * 0.12, h + 0.08, pz + Math.sin(a) * 0.12, {
        rz: Math.cos(a) * 0.11,
        rx: Math.sin(a) * 0.09,
        cast: false,
      });
    }
    scene.add(g);
    const phase = idx * 1.15;
    animators.push((t) => {
      g.rotation.z = Math.sin(t * 1.05 + phase) * 0.04;
      g.rotation.x = Math.sin(t * 0.82 + phase) * 0.028;
    });
  });
}

/** Little koi circling in the lagoon; adds flashes of colour beside the lilies. */
export function addKoi(scene: THREE.Scene, mats: MatBank, animators: Animator[], cx: number, cz: number, radius = 1.8, count = 4): void {
  const colors = ["#F28A4B", "#FFF4E3", "#E8B04A", "#F6A06E"];
  for (let i = 0; i < count; i++) {
    const fish = new THREE.Group();
    fish.name = "koi";
    const col = colors[i % colors.length];
    put(fish, new THREE.SphereGeometry(0.15, 8, 6), mats.std(col), 0, 0, 0, { sx: 1.7, sy: 0.62, sz: 0.72, cast: false });
    // The koi body is long along local X, so the fan tail trails behind it on -X.
    put(fish, new THREE.ConeGeometry(0.12, 0.3, 4), mats.std(mixHex(col, "#FFFFFF", 0.25)), -0.34, 0, 0, { rz: Math.PI / 2, sx: 0.85, sz: 0.55, cast: false });
    put(fish, new THREE.SphereGeometry(0.035, 5, 4), mats.std("#3A302B"), 0.12, 0.035, 0.07, { cast: false });
    const scale = 0.85 + (i % 3) * 0.13;
    fish.scale.setScalar(scale);
    scene.add(fish);
    const phase = i * 1.55;
    const speed = 0.32 + i * 0.045;
    animators.push((t) => {
      const a = t * speed + phase;
      const r = radius * (0.72 + 0.28 * Math.sin(t * 0.37 + i));
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r * 0.72;
      fish.position.set(x, -1.12 + Math.sin(t * 2.1 + i) * 0.035, z);
      // Face along the swimming tangent instead of pointing radially outward.
      fish.rotation.y = -a - Math.PI / 2;
    });
  }
}

/** A small moored rowboat with oars, seat planks, a life ring and local ripples. */
export function addRowboat(scene: THREE.Scene, mats: MatBank, animators: Animator[], x: number, z: number, rot = 0, accent = "#E8795A"): void {
  const g = new THREE.Group();
  g.name = "rowboat";
  g.position.set(x, -1.2, z);
  g.rotation.y = rot;
  g.scale.setScalar(1.22);
  const wood = mats.std("#B87843");
  const woodDark = mats.std("#75492A");
  const woodLight = mats.std("#EDC184");
  put(g, new THREE.SphereGeometry(0.62, 14, 8), wood, 0, 0, 0, { sx: 1.9, sy: 0.36, sz: 0.68, cast: false });
  put(g, new THREE.SphereGeometry(0.56, 12, 6), woodDark, 0, 0.075, 0, { sx: 1.68, sy: 0.24, sz: 0.5, cast: false });
  put(g, new THREE.TorusGeometry(0.58, 0.05, 5, 20), woodLight, 0, 0.11, 0, { rx: Math.PI / 2, sx: 1.9, sy: 0.68, cast: false });
  put(g, new THREE.TorusGeometry(0.55, 0.03, 4, 18), mats.std(accent), 0, 0.08, 0, { rx: Math.PI / 2, sx: 1.86, sy: 0.66, cast: false });
  // Tapered bow and stern so the skiff reads as a boat rather than a saucer.
  put(g, new THREE.ConeGeometry(0.42, 0.72, 6), wood, 0.98, 0.0, 0, { rz: -Math.PI / 2, sx: 0.44, sz: 0.68, cast: false });
  put(g, new THREE.ConeGeometry(0.42, 0.72, 6), wood, -0.98, 0.0, 0, { rz: Math.PI / 2, sx: 0.44, sz: 0.68, cast: false });
  for (const sx of [-0.42, 0.44]) {
    put(g, new THREE.BoxGeometry(0.62, 0.055, 0.46), woodLight, sx, 0.1, 0, { cast: false });
  }
  for (const side of [-1, 1]) {
    put(g, new THREE.CylinderGeometry(0.022, 0.022, 1.45, 5), woodLight, side * 0.28, 0.27, 0.88, { rx: 0.95, rz: side * 0.42, cast: false });
    const blade = put(g, new THREE.CapsuleGeometry(0.06, 0.42, 2, 6), mats.std(accent), side * 0.55, 0.12, 1.5, { rx: 1.1, rz: side * 0.34, sx: 0.5, sy: 1, cast: false });
    void blade;
  }
  put(g, new THREE.TorusGeometry(0.15, 0.045, 5, 12), mats.std(accent), -0.55, 0.16, 0.28, { rx: Math.PI / 2, cast: false });
  put(g, new THREE.TorusGeometry(0.15, 0.045, 5, 12), mats.std("#FFF4DD"), -0.55, 0.16, 0.28, { rx: Math.PI / 2, sx: 0.55, cast: false });
  put(g, new THREE.CylinderGeometry(0.025, 0.03, 0.86, 5), mats.std("#7A5638"), 0.68, 0.45, -0.22, { cast: false });
  put(g, new THREE.SphereGeometry(0.1, 8, 6), mats.std("#FFE1A0", { emissive: "#FFC76B", emissiveIntensity: 0.65 }), 0.68, 0.93, -0.22, { cast: false });
  put(g, new THREE.ConeGeometry(0.16, 0.14, 8), mats.std(accent), 0.68, 1.03, -0.22, { cast: false });
  // Little pennant at the bow so the moored skiff reads clearly from the shore.
  put(g, new THREE.CylinderGeometry(0.018, 0.026, 1.06, 5), mats.std("#7A5638"), -0.74, 0.52, -0.16, { rx: 0.08, rz: 0.1, cast: false });
  put(g, new THREE.ConeGeometry(0.18, 0.38, 3), mats.std("#F3D477"), -0.98, 1.02, -0.19, { rz: -Math.PI / 2, sx: 0.72, cast: false });
  scene.add(g);
  const phase = x * 0.7 + z * 0.3;
  animators.push((t) => {
    g.position.y = -1.2 + Math.sin(t * 0.9 + phase) * 0.055;
    g.rotation.z = Math.sin(t * 0.72 + phase) * 0.045;
    g.rotation.x = Math.sin(t * 0.57 + phase + 1.1) * 0.03;
  });
  // Local rings lapping around the hull.
  for (let i = 0; i < 2; i++) {
    const ringMat = new THREE.MeshBasicMaterial({ color: "#E9FFFA", transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, -1.205, z);
    ring.renderOrder = 3;
    scene.add(ring);
    const delay = i * 1.7;
    animators.push((t) => {
      const p = ((t * 0.5 + delay) % 2.6) / 2.6;
      const s = 1.15 + p * 1.7;
      ring.scale.set(s * 1.5, s * 1.5, 1);
      ringMat.opacity = (1 - p) * 0.46;
    });
  }
}

/** A few butterflies looping around flower beds and gates. */
export function addButterflies(scene: THREE.Scene, mats: MatBank, animators: Animator[], spots: [number, number, number][]): void {
  const palette = ["#FFF0B4", "#F7B5A0", "#A9DFEA", "#F6D27A"];
  const wingGeo = new THREE.CircleGeometry(0.105, 7);
  wingGeo.rotateX(-Math.PI / 2);
  wingGeo.translate(0.1, 0, 0);
  spots.forEach(([cx, cz, r], idx) => {
    const col = palette[idx % palette.length];
    const g = new THREE.Group();
    g.name = "butterfly";
    const wingMat = mats.std(col, { emissive: col, emissiveIntensity: 0.22, side: THREE.DoubleSide });
    const wingL = new THREE.Mesh(wingGeo, wingMat);
    wingL.scale.x = -1;
    const wingR = new THREE.Mesh(wingGeo, wingMat);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.075, 2, 5), mats.std("#4A3528"));
    body.rotation.x = Math.PI / 2;
    g.add(wingL, wingR, body);
    scene.add(g);
    const phase = idx * 1.37 + 0.4;
    const baseY = 1.55 + (idx % 3) * 0.28;
    animators.push((t) => {
      const a = t * 0.42 + phase;
      const rr = r * (0.72 + 0.28 * Math.sin(t * 0.5 + idx));
      const px = cx + Math.cos(a) * rr;
      const pz = cz + Math.sin(a * 0.9) * rr * 0.8;
      const flap = 0.22 + Math.sin(t * 8.5 + phase) * 0.62;
      g.position.set(px, baseY + Math.sin(t * 1.5 + phase) * 0.26, pz);
      g.rotation.y = -a + 0.4;
      wingL.rotation.z = -flap;
      wingR.rotation.z = flap;
    });
  });
}

let _glowTex: THREE.CanvasTexture | null = null;
function glowTexture(): THREE.CanvasTexture {
  if (_glowTex) return _glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.32, "rgba(255,246,214,0.95)");
  grad.addColorStop(0.7, "rgba(255,232,170,0.4)");
  grad.addColorStop(1, "rgba(255,232,170,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _glowTex = tex;
  return tex;
}

export function addIslandBase(
  scene: THREE.Scene,
  mats: MatBank,
  theme: Theme,
  animators: Animator[],
  opts: { radius?: number; waterRadius?: number; showShore?: boolean } = {},
): void {
  const R = opts.radius ?? 12.9;
  const W = opts.waterRadius ?? 70;
  // deep sea and a shallow shelf around the island
  const deepSea = put(scene, new THREE.CircleGeometry(W, 64), mats.std(theme.waterDeep, { roughness: 0.32, metalness: 0.08 }), 0, -1.35, 0, { rx: -Math.PI / 2, cast: false, receive: true });
  deepSea.name = "island-deep-sea";
  put(scene, new THREE.CircleGeometry(W * 0.7, 48), mats.std(theme.water, { roughness: 0.26, metalness: 0.1 }), 0, -1.28, -2, { rx: -Math.PI / 2, cast: false, receive: true });
  const shelf = put(scene, new THREE.RingGeometry(R - 0.15, R + 3.0, 96), mats.std(mixHex(theme.water, "#BCEBE2", 0.32), { roughness: 0.3, metalness: 0.05, transparent: true, opacity: 0.78 }), 0, -1.24, 0, { rx: -Math.PI / 2, cast: false, receive: false });
  shelf.name = "island-shallow-shelf";
  // slow ripple rings
  for (let i = 0; i < 3; i++) {
    const ringMat = mats.std("#C5EBE2", { roughness: 0.5, transparent: true, opacity: 0.25 - i * 0.055 });
    const ring = put(scene, new THREE.RingGeometry(R + 4 + i * 4.2, R + 4.25 + i * 4.2, 96), ringMat, 0, -1.24, 0, { rx: -Math.PI / 2, cast: false });
    const phase = i * 1.3;
    animators.push((t) => {
      const s = 1 + Math.sin(t * 0.45 + phase) * 0.018;
      ring.scale.set(s, s, 1);
    });
  }
  // grassy island slab with earth sides
  put(scene, new THREE.CylinderGeometry(R, R + 1.05, 2.0, 64, 1), mats.std("#6F8F76", { roughness: 0.95 }), 0, -1.0, 0, { receive: true, cast: false });
  put(scene, new THREE.CylinderGeometry(R - 0.04, R + 0.55, 0.45, 64, 1), mats.std(theme.sand, { roughness: 0.95 }), 0, -0.14, 0, { receive: true, cast: false });
  const ground = put(scene, new THREE.CircleGeometry(R - 0.35, 96), mats.std(theme.ground, { roughness: 0.96 }), 0, 0.0, 0, { rx: -Math.PI / 2, receive: true, cast: false });
  ground.name = "island-ground";
  // soft patches of lighter grass
  for (const [x, z, rx, rz, rot, col] of [
    [-5.5, 2.2, 2.7, 1.4, 0.3, 0.12],
    [5.2, -1.8, 3.2, 1.5, -0.4, 0.12],
    [1.8, 6.4, 2.6, 1.2, 0.15, 0.1],
    [-2.2, -5.3, 2.9, 1.3, -0.15, 0.08],
    [-15.5, 8.4, 3.8, 2.0, 0.3, 0.11],
    [15.6, -8.6, 3.9, 2.1, -0.35, 0.11],
    [2.2, 16.8, 3.4, 1.8, 0.12, 0.09],
    [-8.2, -17.0, 3.6, 1.9, -0.18, 0.09],
    [19.4, 6.4, 2.6, 1.5, 0.2, 0.1],
    [-19.2, -4.8, 2.9, 1.6, -0.2, 0.1],
  ] as [number, number, number, number, number, number][]) {
    const patch = put(scene, new THREE.CircleGeometry(1, 28), mats.std(mixHex(theme.ground, theme.groundAccent, 0.75 + col), { roughness: 1 }), x, 0.013, z, { rx: -Math.PI / 2, cast: false, receive: true });
    patch.scale.set(rx, rz, 1);
    patch.rotation.z = rot;
  }
  // Inner promenade around the spawn plaza and an outer loop that gives the
  // enlarged island a clear walking circuit around the landmarks and NPCs.
  const promenade = put(scene, new THREE.RingGeometry(R * 0.53, R * 0.53 + 0.8, 128), mats.std(theme.path, { roughness: 1 }), 0, 0.02, 0, { rx: -Math.PI / 2, receive: true, cast: false });
  promenade.name = "island-promenade";
  const outerTrail = put(scene, new THREE.RingGeometry(R * 0.805, R * 0.805 + 0.58, 128), mats.std(mixHex(theme.path, theme.sand, 0.35), { roughness: 1 }), 0, 0.019, 0, { rx: -Math.PI / 2, receive: true, cast: false });
  outerTrail.name = "island-outer-trail";
  // cartoon water overlay, shoreline life and a moored rowboat
  addWaterRipples(scene, theme, animators, R);
  addShoreReeds(scene, mats, animators, R);
  addKoi(scene, mats, animators, R + 1.7, -R + 5.1, 1.9, 4);
  addRowboat(scene, mats, animators, R * 0.36, -R - 2.0, -0.55);
  addClouds(scene, 9, 14.5, 48, theme.cloudSeed);
}

export function addPath(scene: THREE.Scene, mats: MatBank, theme: Theme, from: [number, number], to: [number, number], width = 1.55): void {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz);
  const g = new THREE.BoxGeometry(width, 0.045, len);
  const mesh = put(scene, g, mats.std(theme.path, { roughness: 1 }), (from[0] + to[0]) / 2, 0.018, (from[1] + to[1]) / 2, { ry: Math.atan2(dx, dz), receive: true, cast: false });
  // little border stones along the path
  const count = Math.max(2, Math.floor(len / 2.2));
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const px = from[0] + dx * t;
    const pz = from[1] + dz * t;
    const nx = (-dz / len) * (width / 2 + 0.14);
    const nz = (dx / len) * (width / 2 + 0.14);
    for (const sign of [-1, 1]) {
      put(scene, new THREE.IcosahedronGeometry(0.12, 0), mats.std("#E4D9BF"), px + nx * sign, 0.075, pz + nz * sign, { cast: false, receive: true, sy: 0.55 });
    }
  }
  void mesh;
}

export function addWaterLilies(scene: THREE.Scene, mats: MatBank, x: number, z: number, count = 4): void {
  let s = Math.abs(x * 7 + z * 3) + 3;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 1.2 + rnd() * 2.2;
    const lx = x + Math.cos(a) * r;
    const lz = z + Math.sin(a) * r;
    const pad = put(scene, new THREE.CircleGeometry(0.34 + rnd() * 0.2, 10), mats.std("#75B58B"), lx, -1.21, lz, { rx: -Math.PI / 2, cast: false, ry: rnd() * 6 });
    if (i % 2 === 0) {
      put(scene, new THREE.IcosahedronGeometry(0.13, 0), mats.std("#F7D7DD"), lx, -1.08, lz, { cast: false, sy: 0.7 });
    }
    void pad;
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function mixHex(a: string, b: string, t: number): string {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  ca.lerp(cb, Math.min(1, Math.max(0, t)));
  return `#${ca.getHexString()}`;
}

export function rgbHex(c: THREE.Color): string {
  return `#${c.getHexString()}`;
}

export function avatarColor(avatar: AvatarId): string {
  switch (avatar) {
    case "explorer":
      return "#E8795A";
    case "sprout":
      return "#5BA875";
    case "story":
      return "#4F97C4";
    case "fox":
    default:
      return "#EE8B5E";
  }
}

export const SOFT_SHADOW_MAT = { color: 0x143f3a, transparent: true, opacity: 0.18, depthWrite: false };
