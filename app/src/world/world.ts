import * as THREE from "three";
import { SUBJECTS, TEMPLATES_BY_ID, TEMPLATES_BY_SUBJECT, ZONE_META, avatarById } from "../core/content";
import type { Stage } from "../core/stage";
import type { Profile, SubjectId, ZoneId } from "../core/types";
import { createGameScene, disposeThree } from "../games/kit";
import type { Animator, Theme } from "./art";
import {
  THEMES,
  MatBank,
  addBush,
  addButterflies,
  addCrates,
  addCrystal,
  addDistantIslets,
  addFlagString,
  addFlower,
  addGardenCluster,
  addGiantLeaves,
  addGinkgo,
  addFireflies,
  addIslandBase,
  addLabBench,
  addLabel,
  addLanternArc,
  addMushroom,
  addPath,
  addPine,
  addRock,
  addRoundTree,
  addStoneLantern,
  addWaterLilies,
  createGearTower,
  createGreenhouse,
  createLighthouse,
  createPagoda,
  makeStarTree,
} from "./art";
import { createExplorer, type Explorer, type ExplorerJump } from "./character";
import { createCharacterExplorer } from "./characterModel";
import { NpcDirector, type NpcSpawn, type NpcZone } from "./npcs";

export interface WorldNearby {
  kind: "subject" | "station" | "hub" | "npc";
  id: string;
  title: string;
  action: string;
}

/** Everything the dialogue modal needs for one conversation turn. */
export interface NpcTalkInfo {
  id: string;
  name: string;
  role: string;
  glyph: string;
  accent: string;
  zone: NpcZone;
  lines: string[];
}

export interface WorldCallbacks {
  onNearby(nearby: WorldNearby | null): void;
  onEnterSubject(subject: SubjectId): void;
  onEnterStation(templateId: string): void;
  onReturnHub(): void;
  onStateDirty(): void;
  onTalkNpc(npc: NpcTalkInfo): void;
}

export interface WorldSnapshot {
  sceneId: ZoneId;
  position: { x: number; z: number };
  facing: number;
}

interface Interactable {
  kind: WorldNearby["kind"];
  id: string;
  title: string;
  action: string;
  pos: { x: number; z: number };
  approach: { x: number; z: number };
  object: THREE.Object3D;
  color: string;
}

interface Obstacle {
  x: number;
  z: number;
  r: number;
}

interface NpcActor {
  spawn: NpcSpawn;
  root: THREE.Group;
  explorer: Explorer;
  marker: THREE.Mesh;
  halo: THREE.Mesh;
  talkCount: number;
  phase: number;
  baseFacing: number;
}

const TAU = Math.PI * 2;
/** The island's linear size is doubled: 2 × the original 12.9-unit radius. */
export const ISLAND_RADIUS = 25.8;
export const ISLAND_WALK_RADIUS = 24.75;
const WALK_RADIUS = ISLAND_WALK_RADIUS;
const JUMP_SPEED = 5.6;
const JUMP_GRAVITY = 16.5;
const JUMP_AIR_TIME = (2 * JUMP_SPEED) / JUMP_GRAVITY;
// The spokes start on the inner promenade and meet the outer loop edging.
const TRAIL_SPOKE_START = ISLAND_RADIUS * 0.53 + 0.78;
const TRAIL_SPOKE_END = ISLAND_RADIUS * 0.805 + 0.1;
const HUB_GATES: { subject: SubjectId; x: number; z: number }[] = [
  { subject: "chinese", x: -8.0, z: -5.2 },
  { subject: "science", x: -5.9, z: -10.7 },
  { subject: "math", x: 5.9, z: -10.7 },
  { subject: "english", x: 8.0, z: -5.2 },
];
const ZONE_STATIONS: [number, number][] = [
  [-7.2, -8.2],
  [0, -12.4],
  [7.2, -8.2],
];
const ZONE_RETURN = { x: -13.8, z: 10.6 };
const ZONE_SPAWN = { x: 0, z: 8.2, facing: Math.PI };
const HUB_SPAWN = { x: 0, z: 8.2, facing: Math.PI };
const HUB_OBSTACLE: Obstacle = { x: 0, z: -2.6, r: 2.35 };
const ZONE_OBSTACLE: Obstacle = { x: 0, z: 0, r: 2.35 };
const ZONE_LANDMARKS: Record<SubjectId, { x: number; z: number; guard: number }> = {
  chinese: { x: 0, z: -17.0, guard: 5.1 },
  math: { x: 0, z: -16.6, guard: 5.1 },
  english: { x: 14.8, z: -3.6, guard: 4.1 },
  science: { x: 0, z: -16.8, guard: 5.1 },
};

function vector2(x: number, z: number): { x: number; z: number } {
  return { x, z };
}

function dist2(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function approachPoint(x: number, z: number, towardX = 0, towardZ = 0, gap = 2.35): { x: number; z: number } {
  const dx = towardX - x;
  const dz = towardZ - z;
  const len = Math.hypot(dx, dz) || 1;
  return { x: x + (dx / len) * gap, z: z + (dz / len) * gap };
}

function clampToIsland(x: number, z: number, obstacle: Obstacle, radius = WALK_RADIUS): { x: number; z: number } {
  const r = Math.hypot(x, z);
  let nx = x;
  let nz = z;
  if (r > radius) {
    nx = (x / r) * radius;
    nz = (z / r) * radius;
  }
  const ox = nx - obstacle.x;
  const oz = nz - obstacle.z;
  const od = Math.hypot(ox, oz);
  const minR = obstacle.r + 0.48;
  if (od < minR) {
    if (od < 0.001) {
      nx = obstacle.x;
      nz = obstacle.z + minR;
    } else {
      nx = obstacle.x + (ox / od) * minR;
      nz = obstacle.z + (oz / od) * minR;
    }
  }
  return { x: nx, z: nz };
}

/** Builds a smooth route around the single central obstacle when needed. */
function routeAround(from: { x: number; z: number }, to: { x: number; z: number }, obstacle: Obstacle): { x: number; z: number }[] {
  const target = clampToIsland(to.x, to.z, obstacle, WALK_RADIUS - 0.15);
  const sx = from.x - obstacle.x;
  const sz = from.z - obstacle.z;
  const ex = target.x - obstacle.x;
  const ez = target.z - obstacle.z;
  const dx = ex - sx;
  const dz = ez - sz;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 0.0001) return [target];
  let t = -(sx * dx + sz * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = sx + dx * t;
  const pz = sz + dz * t;
  const clearance = obstacle.r + 0.62;
  if (Math.hypot(px, pz) >= clearance) return [target];
  // If either endpoint is inside the ring, first push outwards.
  const ring = obstacle.r + 0.96;
  const a0 = Math.atan2(sz, sx);
  const a1 = Math.atan2(ez, ex);
  let delta = a1 - a0;
  while (delta > Math.PI) delta -= TAU;
  while (delta < -Math.PI) delta += TAU;
  const steps = Math.max(2, Math.ceil(Math.abs(delta) / 0.32));
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (delta * i) / steps;
    out.push({ x: obstacle.x + Math.cos(a) * ring, z: obstacle.z + Math.sin(a) * ring });
  }
  out.push(target);
  return out;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + d * t;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isButtonTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest("button, a"));
}

/**
 * 3D world for the hub and four subject zones. Character movement, proximity,
 * click-to-walk, touch joystick, camera orbit and portal/station interaction
 * are all handled here; App owns menus and transitions.
 */
export class WorldEngine {
  scene: THREE.Scene | null = null;
  camera: THREE.PerspectiveCamera | null = null;
  currentZone: ZoneId = "hub";
  inputEnabled = true;
  profile: Profile | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private mats: MatBank | null = null;
  private animators: Animator[] = [];
  private interactables: Interactable[] = [];
  private clickTargets: THREE.Object3D[] = [];
  private explorer: Explorer | null = null;
  private pos = new THREE.Vector2(HUB_SPAWN.x, HUB_SPAWN.z);
  private facing = Math.PI;
  private speed = 0;
  private moving = false;
  private autoPath: { x: number; z: number }[] = [];
  private pendingTarget: Interactable | null = null;
  private nearby: Interactable | null = null;
  private camYaw = 0;
  private camDist = 8.4;
  private camHeight = 5.2;
  private camLook = new THREE.Vector3();
  private camSnap = true;
  private elapsed = 0;
  private lastDirty = 0;
  private obstacle: Obstacle = HUB_OBSTACLE;
  private jumpActive = false;
  private jumpHeight = 0;
  private jumpVelocity = 0;
  private jumpTime = 0;
  private jumpPhase = 0;
  private jumpLanding = 0;
  private jumpCount = 0;
  private npcs: NpcActor[] = [];
  private activeNpcSpawns: NpcSpawn[] = [];
  private readonly npcDirector: NpcDirector;
  private keys = new Set<string>();
  private pointer: { id: number | null; x: number; y: number; lastX: number; lastY: number; dragging: boolean; downAt: number; type: string } = {
    id: null,
    x: 0,
    y: 0,
    lastX: 0,
    lastY: 0,
    dragging: false,
    downAt: 0,
    type: "mouse",
  };
  private joy = { id: null as number | null, x: 0, y: 0 };
  private canvas: HTMLCanvasElement;
  private joystickEl: HTMLElement | null;
  private joystickKnob: HTMLElement | null;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly cleanups: (() => void)[] = [];

  constructor(
    private readonly stage: Stage,
    private readonly callbacks: WorldCallbacks,
  ) {
    this.canvas = stage.canvas;
    this.joystickEl = document.getElementById("joystick");
    this.joystickKnob = document.getElementById("joystick-knob");
    // `?npcSeed=123` makes a session's random villagers reproducible for QA.
    const seedParam = new URLSearchParams(window.location.search).get("npcSeed");
    const seed = seedParam !== null && seedParam.trim() !== "" && Number.isFinite(Number(seedParam)) ? Number(seedParam) : undefined;
    this.npcDirector = new NpcDirector(seed);
    this.bindInputs();
  }

  setProfile(profile: Profile | null): void {
    this.profile = profile;
  }

  /**
   * Swap the selected Blender explorer in place, keeping the current zone,
   * position, camera and all learning state untouched. Used by the HUD's
   * “切换角色” modal; the caller persists the new profile.avatar.
   */
  refreshCharacter(): void {
    if (!this.scene || !this.explorer || !this.profile) return;
    const old = this.explorer;
    this.scene.remove(old.root);
    old.dispose?.();
    const avatar = avatarById(this.profile.avatar);
    const next = createCharacterExplorer(avatar.id);
    this.explorer = next;
    this.scene.add(next.root);
    this.syncExplorerImmediate();
  }

  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.resetJoystick();
      this.pointer.id = null;
      this.pointer.dragging = false;
      this.autoPath = [];
      this.pendingTarget = null;
      if (this.canvas) this.canvas.style.cursor = "grab";
      this.emitNearby(null);
    }
  }

  getSnapshot(): WorldSnapshot {
    return { sceneId: this.currentZone, position: { x: this.pos.x, z: this.pos.y }, facing: this.facing };
  }

  getWorldMetrics(): { zone: ZoneId; islandRadius: number; walkRadius: number; npcCount: number } {
    return { zone: this.currentZone, islandRadius: ISLAND_RADIUS, walkRadius: WALK_RADIUS, npcCount: this.npcs.length };
  }

  getNpcInfo(): { id: string; name: string; role: string; glyph: string; x: number; z: number; zone: NpcZone }[] {
    return this.npcs.map(({ spawn }) => ({
      id: spawn.id,
      name: spawn.name,
      role: spawn.role,
      glyph: spawn.glyph,
      x: spawn.x,
      z: spawn.z,
      zone: spawn.zone,
    }));
  }

  getJumpState(): { active: boolean; height: number; phase: number; landing: number; count: number } {
    return { active: this.jumpActive, height: this.jumpHeight, phase: this.jumpPhase, landing: this.jumpLanding, count: this.jumpCount };
  }

  /** Space / the on-screen jump button call this. Air time is ~0.68 s. */
  jump(): void {
    if (!this.inputEnabled || this.jumpActive || !this.explorer) return;
    this.jumpActive = true;
    this.jumpHeight = 0;
    this.jumpVelocity = JUMP_SPEED;
    this.jumpTime = 0;
    this.jumpPhase = 0;
    this.jumpLanding = 0;
    this.jumpCount += 1;
  }

  private resetJump(): void {
    this.jumpActive = false;
    this.jumpHeight = 0;
    this.jumpVelocity = 0;
    this.jumpTime = 0;
    this.jumpPhase = 0;
    this.jumpLanding = 0;
  }

  private jumpInfo(): ExplorerJump {
    return { height: this.jumpHeight, phase: this.jumpPhase, landing: this.jumpLanding };
  }

  /** Restore the world at a saved zone and optional position. */
  restore(sceneId: ZoneId, position?: { x: number; z: number }, facing?: number): void {
    const zone: ZoneId = ["hub", "chinese", "math", "english", "science"].includes(sceneId) ? sceneId : "hub";
    if (zone === "hub") this.enterHub({ position, facing });
    else this.enterZone(zone, { position, facing });
  }

  enterHub(opts: { position?: { x: number; z: number }; facing?: number } = {}): void {
    this.currentZone = "hub";
    this.buildScene("hub");
    this.resetJump();
    const obstacle = HUB_OBSTACLE;
    const spawn = opts.position ?? vector2(HUB_SPAWN.x, HUB_SPAWN.z);
    const safe = clampToIsland(spawn.x, spawn.z, obstacle, WALK_RADIUS - 0.3);
    this.pos.set(safe.x, safe.z);
    this.facing = opts.facing ?? HUB_SPAWN.facing;
    this.speed = 0;
    this.autoPath = [];
    this.pendingTarget = null;
    this.camYaw = 0;
    this.obstacle = obstacle;
    this.camSnap = true;
    this.syncExplorerImmediate();
    this.emitNearby(null);
  }

  enterZone(subject: SubjectId, opts: { position?: { x: number; z: number }; facing?: number } = {}): void {
    this.currentZone = subject;
    this.buildScene(subject);
    this.resetJump();
    const spawn = opts.position ?? vector2(ZONE_SPAWN.x, ZONE_SPAWN.z);
    const safe = clampToIsland(spawn.x, spawn.z, ZONE_OBSTACLE, WALK_RADIUS - 0.3);
    this.pos.set(safe.x, safe.z);
    this.facing = opts.facing ?? ZONE_SPAWN.facing;
    this.speed = 0;
    this.autoPath = [];
    this.pendingTarget = null;
    this.camYaw = 0;
    this.obstacle = ZONE_OBSTACLE;
    this.camSnap = true;
    this.syncExplorerImmediate();
    this.emitNearby(null);
  }

  /** Quick-travel from the map: character auto-walks through the gate itself. */
  goToSubject(subject: SubjectId): void {
    if (!this.inputEnabled || this.currentZone !== "hub") return;
    const t = this.interactables.find((i) => i.kind === "subject" && i.id === subject);
    if (t) this.goToInteractable(t);
  }

  goToStation(templateId: string): void {
    if (!this.inputEnabled || this.currentZone === "hub") return;
    const t = this.interactables.find((i) => i.kind === "station" && i.id === templateId);
    if (t) this.goToInteractable(t);
  }

  goToHub(): void {
    if (!this.inputEnabled) return;
    if (this.currentZone === "hub") return;
    const t = this.interactables.find((i) => i.kind === "hub");
    if (t) this.goToInteractable(t);
  }

  /** Auto-walk to a villager and open the conversation (used by tests/QA). */
  goToNpc(id: string): void {
    if (!this.inputEnabled) return;
    const t = this.interactables.find((i) => i.kind === "npc" && i.id === id);
    if (t) this.goToInteractable(t);
  }

  interact(): void {
    if (!this.inputEnabled) return;
    if (this.pendingTarget) {
      if (this.distanceToInteract(this.pendingTarget) <= 2.7) this.trigger(this.pendingTarget);
      return;
    }
    if (this.nearby) this.trigger(this.nearby);
  }

  update(dt: number, elapsed: number): void {
    if (!this.scene || !this.camera || !this.explorer) return;
    this.elapsed = elapsed;
    const fixedDt = Math.min(dt, 0.05);
    this.updateMovement(fixedDt);
    this.updateJump(fixedDt);
    this.explorer.root.position.set(this.pos.x, this.jumpHeight, this.pos.y);
    this.explorer.root.rotation.y = this.facing;
    this.explorer.update(fixedDt, elapsed, this.moving, this.speed, this.jumpInfo());
    for (const fn of this.animators) fn(elapsed, fixedDt);
    this.updateNearby();
    this.updateCamera(fixedDt);
  }

  resize(width: number, height: number): void {
    if (!this.camera) return;
    this.camera.aspect = width / height;
    this.camera.fov = this.camera.aspect < 0.74 ? 58 : this.camera.aspect < 1.02 ? 50 : 46;
    this.camera.updateProjectionMatrix();
    this.camSnap = true;
  }

  dispose(): void {
    for (const fn of this.cleanups.splice(0)) {
      try {
        fn();
      } catch {
        /* noop */
      }
    }
    this.destroyScene();
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private bindInputs(): void {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!this.inputEnabled || ev.metaKey || ev.ctrlKey || ev.altKey || isTypingTarget(ev.target)) return;
      const code = ev.code;
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) {
        this.keys.add(code);
        ev.preventDefault();
        return;
      }
      if (code === "KeyE") {
        ev.preventDefault();
        this.interact();
        return;
      }
      if (code === "Enter") {
        if (isButtonTarget(ev.target)) return;
        ev.preventDefault();
        this.interact();
        return;
      }
      if (code === "Space") {
        // Space is the global jump key in the world (including after a HUD or
        // tutorial button was clicked); Enter still activates focused buttons.
        ev.preventDefault();
        if (!ev.repeat) this.jump();
        return;
      }
      if (this.currentZone !== "hub" && ["Digit1", "Digit2", "Digit3"].includes(code)) {
        const idx = Number(code.slice(-1)) - 1;
        const t = TEMPLATES_BY_SUBJECT[this.currentZone][idx];
        if (t) {
          ev.preventDefault();
          this.goToStation(t.id);
        }
      }
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      this.keys.delete(ev.code);
    };
    const onBlur = () => {
      this.keys.clear();
      this.resetJoystick();
      this.pointer.id = null;
      this.pointer.dragging = false;
    };
    const onPointerDown = (ev: PointerEvent) => {
      if (!this.inputEnabled) return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      if (this.pointer.id !== null) return;
      this.pointer = {
        id: ev.pointerId,
        x: ev.clientX,
        y: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        dragging: false,
        downAt: performance.now(),
        type: ev.pointerType,
      };
      this.canvas.style.cursor = "grabbing";
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (!this.inputEnabled || this.pointer.id !== ev.pointerId || this.pointer.id === null) return;
      const total = Math.hypot(ev.clientX - this.pointer.x, ev.clientY - this.pointer.y);
      if (total > 7) this.pointer.dragging = true;
      if (this.pointer.dragging) {
        const dx = ev.clientX - this.pointer.lastX;
        this.camYaw -= dx * (this.pointer.type === "touch" ? 0.0085 : 0.006);
      }
      this.pointer.lastX = ev.clientX;
      this.pointer.lastY = ev.clientY;
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (this.pointer.id !== ev.pointerId || this.pointer.id === null) return;
      const wasDragging = this.pointer.dragging;
      const downAt = this.pointer.downAt;
      this.pointer.id = null;
      this.pointer.dragging = false;
      this.canvas.style.cursor = "grab";
      if (!this.inputEnabled || wasDragging || performance.now() - downAt > 750) return;
      this.handleTap(ev.clientX, ev.clientY);
    };
    const onPointerCancel = (ev: PointerEvent) => {
      if (this.pointer.id === ev.pointerId) {
        this.pointer.id = null;
        this.pointer.dragging = false;
        this.canvas.style.cursor = "grab";
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    this.canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    this.cleanups.push(() => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      this.canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    });
    this.bindJoystick();
  }

  private bindJoystick(): void {
    const el = this.joystickEl;
    if (!el) return;
    const update = (ev: PointerEvent) => {
      if (this.joy.id !== ev.pointerId) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const max = rect.width * 0.33;
      let dx = ev.clientX - cx;
      let dy = ev.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > max) {
        dx = (dx / len) * max;
        dy = (dy / len) * max;
      }
      this.joy.x = dx / max;
      this.joy.y = -dy / max;
      if (this.joystickKnob) this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const onDown = (ev: PointerEvent) => {
      if (!this.inputEnabled || this.joy.id !== null) return;
      ev.preventDefault();
      this.joy.id = ev.pointerId;
      el.setPointerCapture?.(ev.pointerId);
      update(ev);
    };
    const onMove = (ev: PointerEvent) => update(ev);
    const onEnd = (ev: PointerEvent) => {
      if (this.joy.id === ev.pointerId) this.resetJoystick();
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onEnd);
    el.addEventListener("pointercancel", onEnd);
    this.cleanups.push(() => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onEnd);
      el.removeEventListener("pointercancel", onEnd);
    });
  }

  private resetJoystick(): void {
    this.joy.id = null;
    this.joy.x = 0;
    this.joy.y = 0;
    if (this.joystickKnob) this.joystickKnob.style.transform = "translate(0px, 0px)";
  }

  private handleTap(clientX: number, clientY: number): void {
    if (!this.camera || !this.scene) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.clickTargets.length) {
      const hits = this.raycaster.intersectObjects(this.clickTargets, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          const target = obj.userData?.worldTarget as WorldNearby | undefined;
          if (target) {
            const t = this.interactables.find((i) => i.kind === target.kind && i.id === target.id);
            if (t) {
              this.goToInteractable(t);
              return;
            }
          }
          obj = obj.parent;
        }
      }
    }
    const point = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, point)) {
      const target = clampToIsland(point.x, point.z, this.obstacle, WALK_RADIUS - 0.5);
      this.walkToGround(target);
    }
  }

  // -------------------------------------------------------------------------
  // Movement and interaction
  // -------------------------------------------------------------------------

  private updateJump(dt: number): void {
    if (this.jumpLanding > 0) this.jumpLanding = Math.max(0, this.jumpLanding - dt / 0.16);
    if (!this.jumpActive) return;
    this.jumpTime += dt;
    this.jumpVelocity -= JUMP_GRAVITY * dt;
    this.jumpHeight += this.jumpVelocity * dt;
    this.jumpPhase = Math.min(1, this.jumpTime / JUMP_AIR_TIME);
    if (this.jumpHeight <= 0) {
      this.jumpHeight = 0;
      this.jumpActive = false;
      this.jumpVelocity = 0;
      this.jumpPhase = 0;
      this.jumpLanding = 1;
    }
  }

  private updateMovement(dt: number): void {
    let mf = 0;
    let mr = 0;
    if (this.inputEnabled) {
      mf += (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
      mr += (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
      if (Math.hypot(this.joy.x, this.joy.y) > 0.12) {
        mf += this.joy.y * 0.96;
        mr += this.joy.x * 0.96;
      }
    }
    let dirX = 0;
    let dirZ = 0;
    let speed = 0;
    const manual = Math.hypot(mf, mr) > 0.08;
    if (manual) {
      // manual input cancels click-to-walk, allowing children to take over anytime
      this.autoPath = [];
      this.pendingTarget = null;
      const len = Math.hypot(mf, mr);
      const f = mf / len;
      const r = mr / len;
      dirX = -Math.sin(this.camYaw) * f + Math.cos(this.camYaw) * r;
      dirZ = -Math.cos(this.camYaw) * f - Math.sin(this.camYaw) * r;
      speed = 4.1;
    } else if (this.autoPath.length) {
      let target: { x: number; z: number } | null = this.autoPath[0];
      let dx = target.x - this.pos.x;
      let dz = target.z - this.pos.y;
      let length = Math.hypot(dx, dz);
      if (length < 0.2) {
        this.autoPath.shift();
        if (!this.autoPath.length) {
          this.onAutoArrive();
          target = null;
        } else {
          target = this.autoPath[0];
          dx = target.x - this.pos.x;
          dz = target.z - this.pos.y;
          length = Math.hypot(dx, dz);
        }
      }
      if (target && length > 0.0001) {
        dirX = dx / length;
        dirZ = dz / length;
        speed = 4.65;
      }
    }
    if (speed > 0.01) {
      const step = Math.min(speed * dt, 0.35);
      const next = clampToIsland(this.pos.x + dirX * step, this.pos.y + dirZ * step, this.obstacle, WALK_RADIUS);
      const moved = Math.hypot(next.x - this.pos.x, next.z - this.pos.y);
      this.pos.set(next.x, next.z);
      this.speed = moved > 0 ? speed : 0;
      this.moving = true;
      const targetAngle = Math.atan2(dirX, dirZ);
      this.facing = lerpAngle(this.facing, targetAngle, 1 - Math.exp(-13 * dt));
      const now = performance.now();
      if (moved > 0.001 && now - this.lastDirty > 1400) {
        this.lastDirty = now;
        this.callbacks.onStateDirty();
      }
    } else {
      this.speed = 0;
      this.moving = false;
    }
  }

  private walkToGround(target: { x: number; z: number }): void {
    this.pendingTarget = null;
    this.autoPath = routeAround({ x: this.pos.x, z: this.pos.y }, target, this.obstacle);
  }

  private goToInteractable(target: Interactable): void {
    if (!this.inputEnabled) return;
    if (this.distanceToInteract(target) <= 2.2) {
      this.trigger(target);
      return;
    }
    this.pendingTarget = target;
    this.autoPath = routeAround({ x: this.pos.x, z: this.pos.y }, target.approach, this.obstacle);
    if (!this.autoPath.length) this.trigger(target);
  }

  private onAutoArrive(): void {
    const target = this.pendingTarget;
    this.pendingTarget = null;
    this.callbacks.onStateDirty();
    if (target) this.trigger(target);
  }

  private trigger(target: Interactable): void {
    this.autoPath = [];
    this.pendingTarget = null;
    if (target.kind === "subject") {
      this.callbacks.onEnterSubject(target.id as SubjectId);
    } else if (target.kind === "station") {
      this.callbacks.onEnterStation(target.id);
    } else if (target.kind === "hub") {
      this.callbacks.onReturnHub();
    } else {
      const actor = this.npcs.find((n) => n.spawn.id === target.id);
      if (actor) this.talkToNpc(actor);
    }
  }

  private talkToNpc(actor: NpcActor): void {
    const playerName = this.profile?.name || "小探索者";
    const conversations = actor.spawn.conversations;
    if (!conversations.length) return;
    const lines = conversations[actor.talkCount % conversations.length].map((line) => line.replaceAll("{player}", playerName));
    actor.talkCount += 1;
    actor.root.rotation.y = Math.atan2(this.pos.x - actor.spawn.x, this.pos.y - actor.spawn.z);
    this.callbacks.onTalkNpc({
      id: actor.spawn.id,
      name: actor.spawn.name,
      role: actor.spawn.role,
      glyph: actor.spawn.glyph,
      accent: actor.spawn.accent,
      zone: actor.spawn.zone,
      lines,
    });
  }

  private distanceToInteract(t: Interactable): number {
    return Math.min(dist2({ x: this.pos.x, z: this.pos.y }, t.approach), dist2({ x: this.pos.x, z: this.pos.y }, t.pos));
  }

  private findNearby(): Interactable | null {
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const t of this.interactables) {
      const d = this.distanceToInteract(t);
      if (d <= (t.kind === "station" ? 2.25 : 2.7) && d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private updateNearby(): void {
    if (!this.inputEnabled) return;
    const next = this.findNearby();
    if (next === this.nearby) return;
    this.emitNearby(next);
  }

  private emitNearby(t: Interactable | null): void {
    this.nearby = t;
    this.callbacks.onNearby(t ? { kind: t.kind, id: t.id, title: t.title, action: t.action } : null);
  }

  private updateCamera(dt: number): void {
    if (!this.camera) return;
    const aspect = this.camera.aspect;
    const inZone = this.currentZone !== "hub";
    let targetDist: number;
    let targetHeight: number;
    let lookAhead: number;
    let lookY: number;
    if (aspect < 0.74) {
      targetDist = inZone ? 23.2 : 26.4;
      targetHeight = inZone ? 14.6 : 16.2;
      lookAhead = inZone ? 1.2 : 1.0;
      lookY = 1.8;
    } else if (aspect < 1.02) {
      targetDist = inZone ? 18.2 : 20.5;
      targetHeight = inZone ? 11.8 : 12.8;
      lookAhead = 1.4;
      lookY = 1.9;
    } else {
      targetDist = 15.0;
      targetHeight = 8.5;
      lookAhead = 2.0;
      lookY = 2.35;
    }
    this.camDist = this.camSnap ? targetDist : this.camDist + (targetDist - this.camDist) * (1 - Math.exp(-4 * dt));
    this.camHeight = this.camSnap ? targetHeight : this.camHeight + (targetHeight - this.camHeight) * (1 - Math.exp(-4 * dt));
    // Look slightly ahead of the explorer so the island, gates and star tree
    // fill the view instead of the back of the explorer's head.
    const look = new THREE.Vector3(
      this.pos.x - Math.sin(this.camYaw) * lookAhead,
      lookY,
      this.pos.y - Math.cos(this.camYaw) * lookAhead,
    );
    const desired = new THREE.Vector3(
      this.pos.x + Math.sin(this.camYaw) * this.camDist,
      this.camHeight,
      this.pos.y + Math.cos(this.camYaw) * this.camDist,
    );
    if (this.camSnap) {
      this.camera.position.copy(desired);
      this.camLook.copy(look);
      this.camSnap = false;
    } else {
      const k = 1 - Math.exp(-5.2 * dt);
      this.camera.position.lerp(desired, k);
      this.camLook.lerp(look, 1 - Math.exp(-7.4 * dt));
    }
    this.camera.lookAt(this.camLook);
  }

  private syncExplorerImmediate(): void {
    if (!this.explorer) return;
    this.explorer.root.position.set(this.pos.x, this.jumpHeight, this.pos.y);
    this.explorer.root.rotation.y = this.facing;
    this.explorer.update(0, this.elapsed, false, 0, this.jumpInfo());
    this.updateCamera(0.016);
  }

  // -------------------------------------------------------------------------
  // Scene builders
  // -------------------------------------------------------------------------

  private asyncNoop(): void {
    /* placeholder to keep class shape stable during hot reload */
  }

  private destroyScene(): void {
    this.animators = [];
    this.interactables = [];
    this.clickTargets = [];
    this.npcs = [];
    this.activeNpcSpawns = [];
    this.nearby = null;
    this.explorer = null;
    this.mats = null;
    if (this.scene) {
      disposeThree(this.scene);
      this.scene.clear();
    }
    this.scene = null;
    this.camera = null;
    this.keyLight = null;
    this.raycaster = new THREE.Raycaster();
  }

  private buildScene(zone: ZoneId): void {
    this.destroyScene();
    const theme = THEMES[zone];
    const { scene, camera, keyLight } = createGameScene(this.stage, {
      fov: 46,
      skyTop: theme.skyTop,
      skyBottom: theme.skyBottom,
      shadows: true,
      toon: true,
      far: 340,
      skyRadius: 190,
      fogNear: 64,
      fogFar: 192,
      shadowExtent: 27,
      shadowFar: 72,
    });
    this.scene = scene;
    this.camera = camera;
    this.keyLight = keyLight;
    this.mats = new MatBank();
    this.activeNpcSpawns = this.npcDirector.rosterFor(zone);
    addIslandBase(scene, this.mats, theme, this.animators, { radius: ISLAND_RADIUS, waterRadius: 150 });
    addDistantIslets(scene, this.mats, theme, 1.95);
    addWaterLilies(scene, this.mats, 32.4, 15.0, 5);
    addWaterLilies(scene, this.mats, -32.0, -17.2, 4);
    addWaterLilies(scene, this.mats, 30.8, -22.0, 4);
    addWaterLilies(scene, this.mats, 23.2, -27.0, 4);
    addWaterLilies(scene, this.mats, -28.6, -9.6, 4);
    addWaterLilies(scene, this.mats, 16.4, -36.6, 4);
    // Cartoon sun low on the horizon
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(9.0, 40),
      new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.9, fog: false, depthWrite: false, toneMapped: false }),
    );
    sun.position.set(-58, 46, -105);
    sun.lookAt(0, 2, 0);
    scene.add(sun);
    const sunHalo = new THREE.Mesh(
      new THREE.CircleGeometry(15.2, 36),
      new THREE.MeshBasicMaterial({ color: 0xffe7a0, transparent: true, opacity: 0.22, fog: false, depthWrite: false, toneMapped: false }),
    );
    sunHalo.position.copy(sun.position).multiplyScalar(0.99);
    sunHalo.lookAt(0, 2, 0);
    scene.add(sunHalo);
    const avatar = avatarById(this.profile?.avatar);
    this.explorer = createCharacterExplorer(avatar.id);
    scene.add(this.explorer.root);
    if (zone === "hub") this.buildHub(theme);
    else this.buildZone(theme, zone);
    this.spawnNpcs();
  }

  private register(target: Interactable, root: THREE.Object3D): void {
    root.userData.worldTarget = { kind: target.kind, id: target.id };
    root.traverse((o) => {
      o.userData.worldTarget = { kind: target.kind, id: target.id };
    });
    this.clickTargets.push(root);
    this.interactables.push(target);
  }

  private addPortalVisual(kind: "subject" | "hub", subject?: SubjectId): { group: THREE.Group; color: string; accent: string; badge: string; title: string } {
    const group = new THREE.Group();
    const mats = this.mats!;
    const color = subject ? SUBJECTS[subject].color : "#3A7E8D";
    const accent = subject ? SUBJECTS[subject].colorDeep : "#245C68";
    const badge = subject ? SUBJECTS[subject].badge : "岛";
    const title = subject ? `${SUBJECTS[subject].name} · ${SUBJECTS[subject].zoneName}` : "返回 · 星芽广场";
    // The floating sign is kept short so four gates can sit side by side on a
    // phone screen; the subject badge and colour carry the subject name.
    const labelText = subject ? SUBJECTS[subject].zoneName : "星芽广场";
    const cream = mats.std("#F7EFDE");
    const stone = mats.std("#D8CEBA");
    const wood = mats.std("#9B6E4C");
    // platform
    putMesh(group, new THREE.CylinderGeometry(1.78, 2.0, 0.22, 20), stone, 0, 0.11, 0);
    putMesh(group, new THREE.CylinderGeometry(1.2, 1.25, 0.09, 20), mats.std(accent), 0, 0.275, 0);
    // pillars
    for (const sx of [-1.28, 1.28]) {
      putMesh(group, new THREE.CylinderGeometry(0.3, 0.36, 0.34, 10), stone, sx, 0.48, 0);
      putMesh(group, new THREE.CylinderGeometry(0.2, 0.25, 2.55, 10), cream, sx, 1.85, 0);
      putMesh(group, new THREE.TorusGeometry(0.23, 0.065, 6, 14), mats.std(color), sx, 2.26, 0, { rx: Math.PI / 2 });
      putMesh(group, new THREE.SphereGeometry(0.2, 10, 8), mats.std(accent, { roughness: 0.4, metalness: 0.2 }), sx, 3.24, 0);
    }
    // glowing portal ring
    const ring = putMesh(group, new THREE.TorusGeometry(1.38, 0.14, 10, 36), mats.std(color, { roughness: 0.36, metalness: 0.15, emissive: color, emissiveIntensity: 0.35 }), 0, 3.36, 0);
    const discMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    const disc = putMesh(group, new THREE.CircleGeometry(1.24, 32), discMat, 0, 3.36, -0.01, { cast: false });
    disc.renderOrder = 1;
    const halo = putMesh(group, new THREE.TorusGeometry(1.64, 0.035, 6, 40), mats.std(accent, { roughness: 0.5 }), 0, 3.36, -0.04, { cast: false });
    // posters on pillars
    for (const sx of [-1.28, 1.28]) {
      putMesh(group, new THREE.BoxGeometry(0.28, 1.1, 0.035), mats.std(color), sx + (sx > 0 ? -0.36 : 0.36), 1.45, 0.07, { cast: false });
      putMesh(group, new THREE.SphereGeometry(0.09, 8, 6), mats.std("#F6D887", { emissive: "#F6D887", emissiveIntensity: 0.4 }), sx + (sx > 0 ? -0.36 : 0.36), 1.76, 0.1, { cast: false });
    }
    // top crest + ring
    const crest = new THREE.Group();
    crest.position.set(0, 5.05, 0);
    putMesh(crest, new THREE.CylinderGeometry(0.72, 0.72, 0.22, 20), mats.std(accent, { roughness: 0.45, metalness: 0.15 }), 0, 0, 0, { rx: Math.PI / 2 });
    putMesh(crest, new THREE.TorusGeometry(0.72, 0.06, 6, 26), mats.std(color, { roughness: 0.35, metalness: 0.2 }), 0, 0, 0.14);
    group.add(crest);
    // text signs
    addLabel(group, badge, { bg: accent, color: "#FBF4DE", height: 0.72, paddingX: 36, paddingY: 26, radius: 160, fontPx: 110 }, 0, 5.15, 0.25);
    addLabel(group, labelText, { bg: "#FFF9EA", borderColor: color, borderWidth: 5, color: "#173B37", height: 0.58, paddingX: 30, paddingY: 16, radius: 28, fontPx: 64 }, 0, 6.05, 0.35);
    // hover sparkles
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), mats.std("#F5CE6B", { roughness: 0.3, metalness: 0.2 }));
    spark.position.set(1.7, 4.6, 0.4);
    group.add(spark);
    this.animators.push((t) => {
      discMat.opacity = 0.16 + Math.sin(t * 1.6 + (subject ? subject.length : 2)) * 0.055;
      ring.rotation.z = Math.sin(t * 0.5) * 0.06;
      crest.rotation.z = Math.sin(t * 0.8 + 1) * 0.03;
      spark.position.y = 4.6 + Math.sin(t * 2 + 1.3) * 0.18;
      spark.rotation.y = t * 1.2;
      halo.scale.setScalar(1 + Math.sin(t * 1.7) * 0.015);
    });
    void wood;
    return { group, color, accent, badge, title };
  }

  private spawnNpcs(): void {
    const scene = this.scene!;
    const mats = this.mats!;
    this.activeNpcSpawns.forEach((spawn, index) => {
      const explorer = createExplorer(spawn.outfit, spawn.hat);
      const root = explorer.root;
      root.name = `villager-${spawn.id}`;
      root.position.set(spawn.x, 0, spawn.z);
      const baseFacing = Math.atan2(-spawn.x, -spawn.z);
      root.rotation.y = baseFacing;
      explorer.model.name = `npc-model-${spawn.id}`;

      addLabel(
        root,
        `${spawn.name} · ${spawn.role}`,
        {
          bg: "#FFF9EC",
          borderColor: spawn.accent,
          borderWidth: 4,
          color: "#173B37",
          height: 0.38,
          paddingX: 24,
          paddingY: 12,
          radius: 24,
          fontPx: 56,
        },
        0,
        2.82,
        0,
      );
      const marker = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.12, 0),
        mats.std(spawn.accent, { emissive: spawn.accent, emissiveIntensity: 0.65 }),
      );
      marker.name = "npc-marker";
      marker.position.set(0, 3.28, 0);
      marker.castShadow = false;
      root.add(marker);
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.78, 28),
        new THREE.MeshBasicMaterial({ color: spawn.accent, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
      );
      halo.name = "npc-halo";
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.04;
      halo.renderOrder = 1;
      root.add(halo);
      scene.add(root);

      const approach = approachPoint(spawn.x, spawn.z, 0, 0, 2.15);
      this.register(
        {
          kind: "npc",
          id: spawn.id,
          title: `${spawn.name} · ${spawn.role}`,
          action: "聊聊",
          pos: vector2(spawn.x, spawn.z),
          approach,
          object: root,
          color: spawn.accent,
        },
        root,
      );
      const actor: NpcActor = {
        spawn,
        root,
        explorer,
        marker,
        halo,
        talkCount: 0,
        phase: index * 1.37 + spawn.x * 0.11,
        baseFacing,
      };
      this.npcs.push(actor);
      this.animators.push((t, dt) => {
        const d = Math.hypot(this.pos.x - spawn.x, this.pos.y - spawn.z);
        const toward = Math.atan2(this.pos.x - spawn.x, this.pos.y - spawn.z);
        const targetFacing = d < 6.2 ? toward : actor.baseFacing;
        const turn = d < 6.2 ? 7 : 2.4;
        actor.root.rotation.y = lerpAngle(actor.root.rotation.y, targetFacing, 1 - Math.exp(-turn * Math.max(0.001, dt)));
        explorer.update(dt, t + actor.phase, false, 0);
        marker.position.y = 3.28 + Math.sin(t * 2.2 + actor.phase) * 0.09;
        marker.rotation.y = t * 1.1;
        (halo.material as THREE.MeshBasicMaterial).opacity = 0.24 + Math.sin(t * 2.1 + actor.phase) * 0.08 + (d < 3.2 ? 0.1 : 0);
      });
    });
  }

  private addOuterSpokes(theme: Theme, includeNorth = true): void {
    const scene = this.scene!;
    const mats = this.mats!;
    const dirs: [number, number][] = includeNorth
      ? [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ]
      : [
          [1, 0],
          [0, 1],
          [-1, 0],
        ];
    for (const [dx, dz] of dirs) {
      addPath(scene, mats, theme, [dx * TRAIL_SPOKE_START, dz * TRAIL_SPOKE_START], [dx * TRAIL_SPOKE_END, dz * TRAIL_SPOKE_END], 1.2);
    }
  }

  /**
   * Fill the new outer ring with a deterministic mix of trees, bushes, rocks,
   * mushrooms, lanterns and flower beds. Everything is kept clear of paths,
   * landmarks, interactables and the randomly placed villagers so the larger
   * island still reads as an open, walkable space.
   */
  private dressOuterIsland(theme: Theme, zone: ZoneId, landmark?: { x: number; z: number; guard: number }): void {
    const scene = this.scene!;
    const mats = this.mats!;
    let state = (theme.cloudSeed * 7349 + (zone === "hub" ? 3 : zone.length * 131)) >>> 0 || 1;
    const rnd = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const placed: { x: number; z: number; gap: number }[] = [];
    const blocked: { x: number; z: number }[] = this.interactables.map((i) => ({ x: i.pos.x, z: i.pos.z }));
    for (const n of this.activeNpcSpawns) blocked.push({ x: n.x, z: n.z });
    if (zone !== "hub") blocked.push({ x: ZONE_RETURN.x * 0.88, z: ZONE_RETURN.z * 0.88 });

    const canPlace = (x: number, z: number, gap: number): boolean => {
      const r = Math.hypot(x, z);
      if (r < 15.35 || r > ISLAND_RADIUS - 1.8) return false;
      // Leave the outer loop and its cardinal spokes unobstructed.
      if (r > 20.0 && r < 22.1) return false;
      if (Math.abs(x) < 2.4 || Math.abs(z) < 2.4) return false;
      if (landmark && Math.hypot(x - landmark.x, z - landmark.z) < landmark.guard + gap) return false;
      if (blocked.some((b) => Math.hypot(x - b.x, z - b.z) < 2.4 + gap)) return false;
      if (placed.some((p) => Math.hypot(x - p.x, z - p.z) < p.gap + gap)) return false;
      return true;
    };
    const findSpot = (minR: number, maxR: number, gap: number): { x: number; z: number } | null => {
      for (let attempt = 0; attempt < 120; attempt++) {
        const angle = rnd() * TAU;
        const radius = Math.sqrt(minR * minR + rnd() * (maxR * maxR - minR * minR));
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        if (canPlace(x, z, gap)) return { x, z };
      }
      return null;
    };
    const leafPine = zone === "chinese" ? "#6C9A67" : zone === "math" ? "#7B9A5D" : "#4B9570";
    const leafRound = theme.foliage[1] ?? "#5EA977";
    const plantTree = (minR: number, maxR: number, gap: number): void => {
      const spot = findSpot(minR, maxR, gap);
      if (!spot) return;
      placed.push({ ...spot, gap });
      const kind = rnd();
      const scale = 0.78 + rnd() * 0.28;
      if (kind < 0.34) addPine(scene, mats, spot.x, spot.z, scale, leafPine);
      else if (kind < 0.7) addRoundTree(scene, mats, spot.x, spot.z, scale, leafRound);
      else addGinkgo(scene, mats, spot.x, spot.z, scale, "#E2AE4B");
    };
    const plantSmall = (minR: number, maxR: number, gap: number): void => {
      const spot = findSpot(minR, maxR, gap);
      if (!spot) return;
      placed.push({ ...spot, gap });
      const kind = rnd();
      if (kind < 0.25) {
        addBush(scene, mats, spot.x, spot.z, 0.7 + rnd() * 0.35, theme.foliage[1] ?? "#6BAB78");
      } else if (kind < 0.47) {
        addRock(scene, mats, spot.x, spot.z, 0.65 + rnd() * 0.45, theme.rock);
      } else if (kind < 0.67) {
        const count = 2 + Math.floor(rnd() * 3);
        for (let j = 0; j < count; j++) {
          const angle = rnd() * TAU;
          const spread = 0.25 + rnd() * 0.45;
          addMushroom(scene, mats, spot.x + Math.cos(angle) * spread, spot.z + Math.sin(angle) * spread, 0.65 + rnd() * 0.45);
        }
      } else if (kind < 0.82) {
        addStoneLantern(scene, mats, spot.x, spot.z, 0.68 + rnd() * 0.2);
      } else {
        addGardenCluster(scene, mats, spot.x, spot.z, 5 + Math.floor(rnd() * 3), 100 + Math.floor(rnd() * 900));
      }
    };

    for (let i = 0; i < 9; i++) plantTree(22.15, ISLAND_RADIUS - 1.95, 2.0);
    for (let i = 0; i < 5; i++) plantTree(15.55, 19.75, 2.0);
    for (let i = 0; i < 5; i++) plantSmall(22.1, ISLAND_RADIUS - 1.85, 0.95);
    for (let i = 0; i < 7; i++) plantSmall(15.45, 19.8, 0.95);
  }

  private buildHub(theme: Theme): void {
    const scene = this.scene!;
    const mats = this.mats!;
    this.addOuterSpokes(theme, true);
    addPath(scene, mats, theme, [0, 8.8], [0, 0.9], 1.7);
    addPath(scene, mats, theme, [0, 0.9], [0, -11.4], 1.7);
    // portals
    for (const g of HUB_GATES) {
      addPath(scene, mats, theme, [0, 0.9], [g.x * 0.86, g.z * 0.86], 1.55);
      const vis = this.addPortalVisual("subject", g.subject);
      vis.group.position.set(g.x, 0, g.z);
      // Face the arrival plaza so every ring is seen face-on from the spawn.
      vis.group.rotation.y = Math.atan2(HUB_SPAWN.x - g.x, HUB_SPAWN.z - g.z);
      vis.group.scale.setScalar(0.86);
      scene.add(vis.group);
      const approach = vector2(g.x * 0.79, g.z * 0.79);
      this.register(
        {
          kind: "subject",
          id: g.subject,
          title: vis.title,
          action: "进入",
          pos: vector2(g.x, g.z),
          approach,
          object: vis.group,
          color: vis.color,
        },
        vis.group,
      );
    }
    // Central star tree, now framing a larger arrival plaza.
    const starTree = makeStarTree(scene, mats, this.animators, HUB_OBSTACLE.x, HUB_OBSTACLE.z);
    starTree.scale.setScalar(0.74);
    // Inner grove, kept clear of gates, paths, the spawn and the fixed greeters.
    addPine(scene, mats, -12.4, 5.9, 0.84, "#4B9570");
    addRoundTree(scene, mats, 12.4, 5.8, 0.84, "#5EA977");
    addGinkgo(scene, mats, -12.8, -2.8, 0.9);
    addRoundTree(scene, mats, 12.7, -3.0, 0.84, "#69B07A");
    addPine(scene, mats, -13.0, 2.0, 0.72, "#4E9B76");
    addRoundTree(scene, mats, 13.0, 2.2, 0.74, "#66AC79");
    addRoundTree(scene, mats, -10.4, 8.6, 0.72, "#66AC79");
    addRoundTree(scene, mats, 10.4, 8.7, 0.72, "#66AC79");
    addBush(scene, mats, -11.8, 10.8, 0.85, "#6EAF7D");
    addBush(scene, mats, 11.8, 10.9, 0.82, "#6EAD7D");
    addBush(scene, mats, -6.8, 12.4, 0.72, "#6BA97B");
    addBush(scene, mats, 6.9, 12.5, 0.72, "#6BA97B");
    addBush(scene, mats, -12.9, 7.4, 0.78, "#77B184");
    addBush(scene, mats, 12.9, 7.5, 0.76, "#6EAD7D");
    addRock(scene, mats, -12.0, 11.8, 0.85, "#B5B7A3");
    addRock(scene, mats, 12.0, 11.9, 0.8, "#B8B6A5");
    addRock(scene, mats, 11.4, -8.6, 0.7, "#B7B7A3");
    addRock(scene, mats, -11.4, -8.8, 0.7, "#B7B7A3");
    addMushroom(scene, mats, -8.4, 7.2, 0.85);
    addMushroom(scene, mats, 8.4, 7.3, 0.75);
    addMushroom(scene, mats, -10.8, 0.8, 0.6);
    addMushroom(scene, mats, 10.8, 1.0, 0.6);
    addStoneLantern(scene, mats, -5.7, 4.2, 0.72);
    addStoneLantern(scene, mats, 5.7, 4.2, 0.72);
    addGardenCluster(scene, mats, -10.4, 7.4, 6, 11);
    addGardenCluster(scene, mats, 10.5, 7.5, 6, 7);
    addGardenCluster(scene, mats, -7.8, 11.8, 4, 19);
    addGardenCluster(scene, mats, 7.9, 11.9, 4, 23);
    addGardenCluster(scene, mats, -11.8, -6.6, 5, 31);
    addGardenCluster(scene, mats, 11.8, -6.7, 5, 37);
    addGardenCluster(scene, mats, -12.8, 11.9, 3, 5, ["#F4A28E", "#F7E7B6"]);
    addFireflies(scene, [0, -2.6], 18.5, 28, "#FFDFA0", this.animators);
    addButterflies(scene, mats, this.animators, [
      [-7.2, 4.6, 2.4],
      [7.1, 4.8, 2.1],
      [-7.0, -9.6, 2.3],
      [7.0, -9.6, 2.5],
      [-16.4, 12.4, 2.4],
      [16.4, 12.6, 2.3],
    ]);
    this.dressOuterIsland(theme, "hub");
  }

  private addStationVisual(templateId: string, color: string, colorDeep: string, colorSoft: string, icon: string): THREE.Group {
    const group = new THREE.Group();
    const mats = this.mats!;
    const template = TEMPLATES_BY_ID[templateId];
    const cream = mats.std("#F8F0DE");
    const wood = mats.std("#A7764D");
    const stone = mats.std("#D9CEB8");
    // platform and glow ring
    putMesh(group, new THREE.CylinderGeometry(1.82, 2.02, 0.22, 20), stone, 0, 0.11, 0, { receive: true });
    putMesh(group, new THREE.CylinderGeometry(1.32, 1.36, 0.1, 20), mats.std(color), 0, 0.275, 0);
    const glowMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    const glow = putMesh(group, new THREE.RingGeometry(1.42, 1.66, 32), glowMat, 0, 0.065, 0.8, { rx: -Math.PI / 2, cast: false });
    glow.renderOrder = 1;
    // kiosk posts and backboard
    for (const sx of [-1.16, 1.16]) {
      putMesh(group, new THREE.CylinderGeometry(0.12, 0.15, 2.25, 8), wood, sx, 1.35, -0.35);
      putMesh(group, new THREE.SphereGeometry(0.13, 8, 6), mats.std(color), sx, 2.52, -0.35);
    }
    putMesh(group, new THREE.BoxGeometry(2.62, 1.65, 0.18), cream, 0, 1.68, -0.48);
    putMesh(group, new THREE.BoxGeometry(2.78, 0.18, 0.3), mats.std(color), 0, 2.56, -0.34);
    putMesh(group, new THREE.BoxGeometry(2.9, 0.15, 1.06), mats.std(colorDeep), 0, 2.65, 0.02, { rx: -0.1 });
    // stripes on the awning
    for (let i = -2; i <= 2; i++) {
      putMesh(group, new THREE.BoxGeometry(0.28, 0.16, 1.08), cream, i * 0.58, 2.66, 0.03, { rx: -0.1, cast: false });
    }
    // counter
    putMesh(group, new THREE.BoxGeometry(2.2, 0.76, 0.9), wood, 0, 0.75, 0.22);
    putMesh(group, new THREE.BoxGeometry(2.42, 0.14, 1.02), cream, 0, 1.18, 0.22);
    putMesh(group, new THREE.BoxGeometry(2.1, 0.08, 0.06), mats.std(color), 0, 0.72, 0.7, { cast: false });
    // little welcome mat
    putMesh(group, new THREE.BoxGeometry(1.1, 0.035, 0.48), mats.std(colorSoft), 0, 0.31, 0.92, { cast: false, receive: true });
    // sign + floating badge
    addLabel(group, template.title, { bg: colorSoft, borderColor: color, borderWidth: 5, color: "#173B37", height: 0.56, paddingX: 30, paddingY: 16, radius: 28, fontPx: 64 }, 0, 2.07, 0.12);
    addLabel(group, `${template.place} · ${template.band.replace("-", "–")} 年级`, { bg: "#FFF9EC", borderColor: "#E3D5B5", color: "#5C706A", height: 0.31, paddingX: 22, paddingY: 11, radius: 22, fontPx: 45 }, 0, 3.1, 0.1);
    const badge = addLabel(group, icon, { bg: colorDeep, color: "#FFF8E7", height: 0.84, paddingX: 36, paddingY: 24, radius: 150, fontPx: 125 }, 0, 3.9, 0.12);
    // small themed sparkle
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), mats.std("#F6D37A", { roughness: 0.3, metalness: 0.2 }));
    spark.position.set(1.42, 3.36, 0.3);
    group.add(spark);
    const phase = template.stationIndex * 1.4 + templateId.charCodeAt(1);
    this.animators.push((t) => {
      glowMat.opacity = 0.13 + Math.sin(t * 1.8 + phase) * 0.06;
      badge.position.y = 3.9 + Math.sin(t * 1.5 + phase) * 0.09;
      spark.position.y = 3.36 + Math.sin(t * 2.0 + phase) * 0.16;
      spark.rotation.y = t * 1.5;
    });
    return group;
  }

  private buildZone(theme: Theme, subject: SubjectId): void {
    const scene = this.scene!;
    const mats = this.mats!;
    const meta = SUBJECTS[subject];
    const stationTemplates = TEMPLATES_BY_SUBJECT[subject];
    const hubApproach = approachPoint(ZONE_RETURN.x, ZONE_RETURN.z, 0, 0, 2.25);
    this.addOuterSpokes(theme, false);
    addPath(scene, mats, theme, [0, 8.6], [0, 2.8], 1.55);
    addPath(scene, mats, theme, [0, -0.2], [ZONE_RETURN.x * 0.88, ZONE_RETURN.z * 0.88], 1.55);
    // stations
    stationTemplates.forEach((tpl, i) => {
      const [sx, sz] = ZONE_STATIONS[i];
      addPath(scene, mats, theme, [0, -0.2], [sx * 0.9, sz * 0.9], 1.4);
      const g = this.addStationVisual(tpl.id, meta.color, meta.colorDeep, meta.colorSoft, tpl.icon);
      g.position.set(sx, 0, sz);
      g.rotation.y = Math.atan2(-sx, -sz);
      scene.add(g);
      const approach = approachPoint(sx, sz, 0, 0, 2.35);
      this.register(
        {
          kind: "station",
          id: tpl.id,
          title: tpl.title,
          action: "查看",
          pos: vector2(sx, sz),
          approach,
          object: g,
          color: meta.color,
        },
        g,
      );
    });
    // return portal
    const retVis = this.addPortalVisual("hub");
    retVis.group.position.set(ZONE_RETURN.x, 0, ZONE_RETURN.z);
    retVis.group.rotation.y = Math.atan2(-ZONE_RETURN.x, -ZONE_RETURN.z);
    retVis.group.scale.setScalar(0.88);
    scene.add(retVis.group);
    this.register(
      {
        kind: "hub",
        id: "hub",
        title: "星芽广场",
        action: "返回",
        pos: vector2(ZONE_RETURN.x, ZONE_RETURN.z),
        approach: hubApproach,
        object: retVis.group,
        color: meta.color,
      },
      retVis.group,
    );
    // low centre fountain (walk obstacle, kept low so station signs stay visible)
    this.addZoneFountain(theme, meta.color, meta.colorDeep, meta.colorSoft, meta.badge);
    // back/side themed landmark and decor
    if (subject === "chinese") {
      const pagoda = createPagoda(mats, 0, -17.0, 0.9);
      scene.add(pagoda);
      addGinkgo(scene, mats, -12.6, -2.4, 1.05);
      addGinkgo(scene, mats, 12.5, -2.6, 0.98);
      addGinkgo(scene, mats, 12.8, 3.2, 0.82);
      addRoundTree(scene, mats, -12.7, 2.4, 0.86, "#B97A55");
      addStoneLantern(scene, mats, -5.0, 3.2, 0.86);
      addStoneLantern(scene, mats, 5.0, 3.2, 0.86);
      for (const [x, z] of [[-12.8, 4.6], [12.8, 4.6]] as [number, number][]) {
        putMesh(scene, new THREE.CylinderGeometry(0.14, 0.2, 4.3, 8), mats.std("#7E5840"), x, 2.15, z);
        putMesh(scene, new THREE.SphereGeometry(0.18, 8, 6), mats.std("#F0C56A", { roughness: 0.4, metalness: 0.2 }), x, 4.38, z);
      }
      addLanternArc(scene, mats, this.animators, [-12.3, 4.15, 4.6], [12.3, 4.15, 4.6], 8);
      addRoundTree(scene, mats, -9.6, 6.4, 0.74, "#C88B54");
      addGardenCluster(scene, mats, -8.6, 3.2, 6, 31, ["#F5A18B", "#F7E2A3", "#E77C68"]);
      addGardenCluster(scene, mats, 8.8, 3.3, 6, 37, ["#F5A18B", "#F2D27A", "#FFF6E3"]);
      addGardenCluster(scene, mats, -8.4, 11.0, 5, 43, ["#F5A18B", "#F1D58A"]);
      addGardenCluster(scene, mats, 8.4, 11.2, 4, 45, ["#F5A18B", "#F1D58A"]);
      addRock(scene, mats, -12.8, 6.8, 0.8, "#B9AA98");
    } else if (subject === "math") {
      createGearTower(scene, mats, this.animators, 0, -16.6, 0.95);
      addRoundTree(scene, mats, -12.4, -1.8, 0.9, "#DCA63F");
      addRoundTree(scene, mats, 12.3, -2.0, 0.86, "#D8A03A");
      addRoundTree(scene, mats, -11.8, 3.2, 0.76, "#C98933");
      addRoundTree(scene, mats, 11.9, 3.3, 0.72, "#D8A444");
      addCrates(scene, mats, -12.4, 5.8, 0.68);
      addCrates(scene, mats, 12.5, 5.6, 0.6);
      addGardenCluster(scene, mats, -8.4, 2.8, 5, 47, ["#F2C25C", "#F7E4A5", "#E8A94A"]);
      addGardenCluster(scene, mats, 8.5, 3.0, 5, 53, ["#F2C25C", "#F7E4A5", "#F0E5C8"]);
      addGardenCluster(scene, mats, -8.8, 11.2, 4, 59, ["#F3D27E", "#F7ECD2"]);
      addGardenCluster(scene, mats, 8.8, 11.3, 4, 61, ["#F3D27E", "#F7ECD2"]);
      addRock(scene, mats, 7.6, 11.8, 0.75, "#B8AC98");
      // floating arithmetic tokens
      for (const [text, x, y, z] of [["+", -7.3, 5.2, -3.2], ["−", 7.4, 5.0, -3.6], ["×", 9.8, 3.4, 0.4], ["=", -9.8, 3.2, 0.8]] as [string, number, number, number][]) {
        const token = addLabel(scene, text, { bg: "#FFF4D7", color: "#B47E1E", height: 0.58, paddingX: 26, paddingY: 16, radius: 26, fontPx: 80 }, x, y, z);
        this.animators.push((t) => {
          token.position.y = y + Math.sin(t * 1.25 + x) * 0.15;
        });
      }
    } else if (subject === "english") {
      createLighthouse(scene, mats, this.animators, 14.8, -3.6, 0.86);
      // little sailboat out on the water
      const boat = new THREE.Group();
      boat.position.set(-29.6, -1.05, 9.4);
      putMesh(boat, new THREE.BoxGeometry(3.4, 0.55, 1.2), mats.std("#C4874F"), 0, 0.2, 0);
      putMesh(boat, new THREE.BoxGeometry(2.2, 0.45, 0.8), mats.std("#E6BE83"), 0, 0.48, 0);
      putMesh(boat, new THREE.CylinderGeometry(0.07, 0.09, 3.2, 6), mats.std("#7C5B3F"), 0, 2.1, 0);
      putMesh(boat, new THREE.ConeGeometry(1.2, 2.2, 4), mats.std("#FFF6E0"), 0, 2.68, 0, { ry: Math.PI / 4, rz: 0.08, sx: 0.14, sz: 1.0 });
      scene.add(boat);
      this.animators.push((t) => {
        boat.position.y = -1.05 + Math.sin(t * 0.8) * 0.07;
        boat.rotation.z = Math.sin(t * 0.65) * 0.04;
      });
      addRoundTree(scene, mats, -12.0, -2.0, 0.9, "#6DAE8C");
      addRoundTree(scene, mats, 12.0, 3.2, 0.78, "#7FBD99");
      addRoundTree(scene, mats, -12.3, 2.8, 0.78, "#6BA787");
      addBush(scene, mats, 5.9, 11.8, 0.9, "#6BA787");
      addBush(scene, mats, -5.9, 11.8, 0.8, "#70AB8A");
      for (const [x, z] of [[-12.8, 4.4], [12.8, 4.4]] as [number, number][]) {
        putMesh(scene, new THREE.CylinderGeometry(0.12, 0.17, 4.2, 8), mats.std("#F4EFE1"), x, 2.1, z);
        putMesh(scene, new THREE.SphereGeometry(0.17, 8, 6), mats.std("#4F97C4"), x, 4.28, z);
      }
      addFlagString(scene, mats, this.animators, [-12.3, 4.12, 4.4], [12.3, 4.12, 4.4], 11);
      addGardenCluster(scene, mats, -8.6, 3.0, 6, 61, ["#8FCDD8", "#F7EFE0", "#F1D68C"]);
      addGardenCluster(scene, mats, 8.8, 3.2, 6, 67, ["#8FCDD8", "#F7EFE0", "#F1D68C"]);
      addGardenCluster(scene, mats, -8.8, 11.4, 4, 71, ["#9CD5DE", "#FFF6E2"]);
      addGardenCluster(scene, mats, 8.8, 11.5, 4, 73, ["#9CD5DE", "#FFF6E2"]);
      addRock(scene, mats, 6.0, 11.8, 0.6, "#B9B8A8");
      // gulls as simple paper planes gliding above the harbour
      for (let i = 0; i < 4; i++) {
        const gull = new THREE.Group();
        const m = mats.std("#FFF9E8", { roughness: 0.7 });
        putMesh(gull, new THREE.ConeGeometry(0.17, 0.85, 3), m, 0, 0, 0, { rx: Math.PI / 2, rz: i * 0.3 });
        putMesh(gull, new THREE.ConeGeometry(0.15, 0.65, 3), m, 0.22, 0, 0.05, { rx: Math.PI / 2, rz: 1.8 });
        gull.position.set(-8 + i * 4.2, 7.2 + (i % 2) * 0.9, -6 + (i % 3) * 2.8);
        scene.add(gull);
        const gx = gull.position.x;
        const gy = gull.position.y;
        const gz = gull.position.z;
        this.animators.push((t) => {
          gull.position.x = gx + Math.sin(t * 0.36 + i * 1.3) * 1.0;
          gull.position.y = gy + Math.sin(t * 0.8 + i) * 0.14;
          gull.position.z = gz + Math.cos(t * 0.32 + i) * 0.8;
          gull.rotation.y = Math.sin(t * 0.32 + i) * 0.35;
        });
      }
    } else {
      createGreenhouse(scene, mats, this.animators, 0, -16.8, 0.9);
      addGiantLeaves(scene, mats, -12.4, -1.8, 1.05, "#62AA78");
      addGiantLeaves(scene, mats, 12.3, -1.6, 0.98, "#70B47C");
      addLabBench(scene, mats, this.animators, -12.2, 4.2, 0.75);
      addLabBench(scene, mats, this.animators, 12.2, 4.1, 0.75);
      addRoundTree(scene, mats, -12.3, 6.8, 0.72, "#5DA879");
      addRoundTree(scene, mats, 12.3, 6.8, 0.74, "#67AF7D");
      addRock(scene, mats, -5.9, 11.8, 0.85, "#AAB4A2");
      addCrystal(scene, mats, 5.9, 11.7, 0.95, "#9AD5C7");
      addGardenCluster(scene, mats, -8.5, 2.8, 6, 73, ["#F5E3A3", "#F3A991", "#E8F1CD"]);
      addGardenCluster(scene, mats, 8.6, 2.9, 5, 79, ["#F5E3A3", "#F3A991", "#E8F1CD"]);
      addGardenCluster(scene, mats, -8.8, 11.4, 4, 83, ["#F5E3A3", "#F6F1DF"]);
      addGardenCluster(scene, mats, 8.8, 11.5, 4, 85, ["#F5E3A3", "#F6F1DF"]);
      // floating molecule sparkles
      for (const [x, y, z] of [[-9.2, 5.5, -3.0], [9.4, 5.7, -3.4]] as [number, number, number][]) {
        const mol = new THREE.Group();
        mol.position.set(x, y, z);
        const core = mats.std("#F1C866", { roughness: 0.35, metalness: 0.2, emissive: "#F1C866", emissiveIntensity: 0.2 });
        putMesh(mol, new THREE.IcosahedronGeometry(0.3, 1), core, 0, 0, 0);
        putMesh(mol, new THREE.IcosahedronGeometry(0.16, 1), mats.std("#74C5B0"), 0.58, 0.18, 0.1);
        putMesh(mol, new THREE.IcosahedronGeometry(0.16, 1), mats.std("#74C5B0"), -0.5, -0.25, 0.12);
        putMesh(mol, new THREE.CylinderGeometry(0.035, 0.035, 0.62, 6), mats.std("#E8D7B7"), 0.29, 0.09, 0.05, { rz: -0.4, cast: false });
        putMesh(mol, new THREE.CylinderGeometry(0.035, 0.035, 0.54, 6), mats.std("#E8D7B7"), -0.25, -0.12, 0.06, { rz: 0.5, cast: false });
        scene.add(mol);
        this.animators.push((t) => {
          mol.position.y = y + Math.sin(t * 1.1 + x) * 0.16;
          mol.rotation.y = t * 0.35;
        });
      }
    }
    // shared finishing touches for every subject scene
    addFireflies(scene, [0, 0], 17.5, 28, "#FFE3AE", this.animators);
    addButterflies(scene, mats, this.animators, [
      [-7.4, 3.2, 2.2],
      [7.5, 3.1, 2.3],
      [0.8, -9.8, 2.4],
      [-9.6, -5.2, 2.0],
      [-16.2, 12.4, 2.3],
      [16.2, 12.5, 2.2],
    ]);
    this.dressOuterIsland(theme, subject, ZONE_LANDMARKS[subject]);
  }

  private addZoneFountain(theme: Theme, color: string, colorDeep: string, colorSoft: string, badge: string): void {
    const scene = this.scene!;
    const mats = this.mats!;
    const g = new THREE.Group();
    g.position.set(ZONE_OBSTACLE.x, 0, ZONE_OBSTACLE.z);
    // flower-bed rim and low basin
    putMesh(g, new THREE.CylinderGeometry(2.32, 2.48, 0.26, 28), mats.std("#D9D0BC"), 0, 0.13, 0, { receive: true });
    putMesh(g, new THREE.CylinderGeometry(1.72, 1.86, 0.34, 28), mats.std("#EDE4D0"), 0, 0.39, 0, { receive: true });
    const waterMat = mats.std(theme.water, { transparent: true, opacity: 0.86 });
    const water = putMesh(g, new THREE.CircleGeometry(1.54, 32), waterMat, 0, 0.57, 0, { rx: -Math.PI / 2, cast: false, receive: false });
    // central pedestal + floating glowing emblem
    putMesh(g, new THREE.CylinderGeometry(0.44, 0.62, 0.75, 12), mats.std("#D3C7AE"), 0, 0.92, 0);
    putMesh(g, new THREE.CylinderGeometry(0.58, 0.44, 0.16, 12), mats.std(color), 0, 1.36, 0);
    const emblemBadge = addLabel(g, badge, { bg: colorDeep, color: "#FFF8E7", height: 0.66, paddingX: 30, paddingY: 22, radius: 120, fontPx: 100 }, 0, 2.02, 0);
    const orbMat = mats.std(colorSoft, { roughness: 0.25, emissive: color, emissiveIntensity: 0.25 });
    const orb = putMesh(g, new THREE.IcosahedronGeometry(0.36, 1), orbMat, 0, 2.02, -0.12, { cast: false });
    // little ring of coloured petals / stones around the rim
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      putMesh(g, new THREE.SphereGeometry(0.12, 8, 6), mats.std(i % 2 ? color : "#F3D888"), Math.cos(a) * 2.27, 0.32, Math.sin(a) * 2.27, { cast: false, sy: 0.6 });
      if (i % 2 === 0) addFlower(g, mats, Math.cos(a + 0.3) * 2.46, Math.sin(a + 0.3) * 2.46, 0.8, color === "#E8795A" ? "#F7D7A2" : color);
    }
    // rings in the water and a gentle emblem bob
    const ring = putMesh(g, new THREE.TorusGeometry(1.22, 0.035, 6, 36), mats.std("#F6EBD4", { roughness: 0.4 }), 0, 0.59, 0, { rx: Math.PI / 2, cast: false });
    const ring2 = putMesh(g, new THREE.TorusGeometry(0.82, 0.028, 6, 30), mats.std("#F6EBD4", { roughness: 0.4 }), 0, 0.605, 0, { rx: Math.PI / 2, cast: false });
    this.animators.push((t) => {
      waterMat.opacity = 0.8 + Math.sin(t * 0.8) * 0.05;
      const s = 1 + Math.sin(t * 0.9) * 0.025;
      ring.scale.set(s, s, 1);
      const s2 = 1 + Math.sin(t * 0.9 + 1.5) * 0.035;
      ring2.scale.set(s2, s2, 1);
      emblemBadge.position.y = 2.02 + Math.sin(t * 1.5) * 0.08;
      orb.position.y = 2.02 + Math.sin(t * 1.5) * 0.08;
      orb.rotation.y = t * 0.6;
    });
    void water;
    scene.add(g);
  }
}

/** Small local wrapper to keep builder calls terse. */
function putMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: import("./art").PutOptions = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  if (opts.sx !== undefined || opts.sy !== undefined || opts.sz !== undefined) mesh.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? false;
  if (opts.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
  parent.add(mesh);
  return mesh;
}
