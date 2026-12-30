import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { AVATARS, normalizeAvatarId } from "../core/content";
import type { AvatarId } from "../core/types";
import { toonGradientMap } from "../games/kit";
import { createExplorer, type Explorer, type ExplorerStats } from "./character";

/**
 * Blender-authored explorers.
 *
 * The GLB files in `public/models/characters` are produced by
 * `tools/blender/build_*.py` using `character_kit.py`. Each is a single
 * vertex-coloured SkinnedMesh (one primitive) with an armature and two baked
 * clips, Idle and Walk. They share one skeleton layout so the same procedural
 * world can swap them without rebuilding a scene.
 */

interface LoadedCharacter {
  gltf: GLTF;
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  triangles: number;
  vertices: number;
}

const OUTLINE_COLOR = "#3A2A22";
const OUTLINE_WIDTH = 0.009;
const SHADOW_RADIUS = 0.7;

const assets = new Map<AvatarId, LoadedCharacter>();
const failed = new Map<AvatarId, string>();
let preloadPromise: Promise<void> | null = null;

function modelUrl(id: AvatarId): string {
  return new URL(`./models/characters/${id}.glb`, document.baseURI).href;
}

function collectSkinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(obj as THREE.SkinnedMesh);
  });
  return meshes;
}

function countTriangles(meshes: THREE.SkinnedMesh[]): { triangles: number; vertices: number } {
  let triangles = 0;
  let vertices = 0;
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    vertices += geometry.attributes.position?.count ?? 0;
    triangles += geometry.index ? geometry.index.count / 3 : (geometry.attributes.position?.count ?? 0) / 3;
  }
  return { triangles, vertices };
}

async function loadOne(id: AvatarId): Promise<void> {
  try {
    const gltf = await new GLTFLoader().loadAsync(modelUrl(id));
    const idle = THREE.AnimationClip.findByName(gltf.animations, "Idle");
    const walk = THREE.AnimationClip.findByName(gltf.animations, "Walk");
    if (!idle || !walk) throw new Error(`missing Idle/Walk clips (got ${gltf.animations.map((a) => a.name).join(", ") || "none"})`);
    const meshes = collectSkinnedMeshes(gltf.scene);
    if (meshes.length !== 1) throw new Error(`expected 1 skinned mesh, found ${meshes.length}`);
    const { triangles, vertices } = countTriangles(meshes);
    assets.set(id, { gltf, idle, walk, triangles, vertices });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    failed.set(id, message);
    // Warn rather than error: the world falls back to the procedural explorer
    // so a failed optional character asset never blocks a lesson.
    console.warn(`[characters] ${id} model unavailable, using fallback: ${message}`);
  }
}

/** Load all four character GLBs once. Safe to call repeatedly. */
export function preloadCharacterAssets(): Promise<void> {
  if (!preloadPromise) {
    preloadPromise = Promise.all(AVATARS.map((a) => loadOne(a.id))).then(() => undefined);
  }
  return preloadPromise;
}

export function characterAssetStatus(): Record<string, { loaded: boolean; error?: string }> {
  const out: Record<string, { loaded: boolean; error?: string }> = {};
  for (const a of AVATARS) out[a.id] = assets.has(a.id) ? { loaded: true } : { loaded: false, error: failed.get(a.id) };
  return out;
}

function addBlobShadow(root: THREE.Group): void {
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(SHADOW_RADIUS, 32),
    new THREE.MeshBasicMaterial({ color: 0x123b35, transparent: true, opacity: 0.2, depthWrite: false }),
  );
  shadow.name = "explorer-shadow";
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.028;
  shadow.renderOrder = -2;
  root.add(shadow);
}

/**
 * Create the selected explorer. The return object satisfies the same contract
 * as the legacy procedural explorer, so the world controller does not care
 * whether a model came from Blender or the fallback.
 */
export function createCharacterExplorer(rawId: unknown): Explorer {
  const id = normalizeAvatarId(rawId);
  const asset = assets.get(id);
  if (!asset) {
    const avatar = AVATARS.find((a) => a.id === id) ?? AVATARS[0];
    const legacy = createExplorer(avatar.color, "#EAB34F");
    legacy.characterId = id;
    return legacy;
  }

  const root = new THREE.Group();
  root.name = `explorer-${id}`;
  const model = cloneSkeleton(asset.gltf.scene) as THREE.Group;
  model.name = `explorer-model-${id}`;
  root.add(model);
  addBlobShadow(root);

  const meshes = collectSkinnedMeshes(model);
  if (!meshes.length) {
    // Extremely defensive: should already have been rejected by loadOne.
    const avatar = AVATARS.find((a) => a.id === id) ?? AVATARS[0];
    const legacy = createExplorer(avatar.color, "#EAB34F");
    legacy.characterId = id;
    return legacy;
  }

  const toon = new THREE.MeshToonMaterial({
    color: 0xffffff,
    vertexColors: true,
    gradientMap: toonGradientMap(),
  });
  toon.name = "explorer-toon";

  const outlineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(OUTLINE_COLOR), side: THREE.BackSide });
  outlineMat.name = "explorer-outline";
  outlineMat.onBeforeCompile = (shader) => {
    // Inflate along the rest normal before skinning. The geometry is shared
    // with the main mesh; only the material differs.
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>\n\ttransformed += normal * ${OUTLINE_WIDTH.toFixed(4)};`,
    );
  };
  outlineMat.customProgramCacheKey = () => "xingya-explorer-outline-glb-v1";

  const outlines: THREE.SkinnedMesh[] = [];
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    mesh.material = toon;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.name = i === 0 ? "explorer-body" : `explorer-body-${i}`;

    const outline = new THREE.SkinnedMesh(mesh.geometry, outlineMat);
    outline.name = i === 0 ? "explorer-outline" : `explorer-outline-${i}`;
    outline.castShadow = false;
    outline.receiveShadow = false;
    outline.frustumCulled = false;
    outline.renderOrder = -1;
    outline.position.copy(mesh.position);
    outline.quaternion.copy(mesh.quaternion);
    outline.scale.copy(mesh.scale);
    mesh.parent?.add(outline);
    outline.bind(mesh.skeleton, mesh.bindMatrix);
    outline.bindMatrixInverse.copy(mesh.bindMatrixInverse);
    outlines.push(outline);
  }

  const main = meshes[0];
  const { triangles, vertices } = countTriangles(meshes);
  const stats: ExplorerStats = {
    triangles,
    vertices,
    bones: main.skeleton.bones.length,
    skinnedMeshes: meshes.length + outlines.length,
    materials: 2,
    byBone: {},
    source: "blender",
  };

  const mixer = new THREE.AnimationMixer(model);
  const idleAction = mixer.clipAction(asset.idle);
  const walkAction = mixer.clipAction(asset.walk);
  idleAction.play();
  walkAction.play();
  idleAction.setEffectiveWeight(1);
  walkAction.setEffectiveWeight(0);
  idleAction.time = 0;
  walkAction.time = 0;
  let moveBlend = 0;

  const explorer: Explorer = {
    root,
    model,
    characterId: id,
    stats,
    mesh: main,
    outline: outlines[0] ?? main,
    skeleton: main.skeleton,
    boneNames: main.skeleton.bones.map((b) => b.name),
    update(dt: number, _elapsed: number, moving: boolean, speed: number): void {
      const clamped = Math.min(0.06, Math.max(0.001, dt));
      const target = moving ? Math.min(1, 0.4 + speed / 5.2) : 0;
      moveBlend += (target - moveBlend) * (1 - Math.exp(-9 * clamped));
      const blend = Math.min(1, Math.max(0, moveBlend));
      idleAction.setEffectiveWeight(1 - blend);
      walkAction.setEffectiveWeight(blend);
      // The Blender Walk clip is one two-step cycle in 0.8 s. Match the old
      // procedural cadence so movement across the island feels unchanged.
      walkAction.timeScale = 0.85 + Math.min(0.55, Math.max(0, speed) * 0.11);
      mixer.update(clamped);
    },
    dispose(): void {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      toon.dispose();
      outlineMat.dispose();
      const shadow = root.getObjectByName("explorer-shadow") as THREE.Mesh | undefined;
      if (shadow) {
        shadow.geometry.dispose();
        (shadow.material as THREE.Material).dispose();
      }
    },
  };
  return explorer;
}
