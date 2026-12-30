import * as THREE from "three";
import { clamp } from "./util";

export type Quality = "high" | "mid" | "low";

/**
 * One WebGL renderer shared by the world and all 3D mini-games. The world or
 * active mini-game owns its Scene/Camera; App drives the render loop.
 */
export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly quality: Quality;
  width = 1;
  height = 1;
  pixelRatio = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const cores = navigator.hardwareConcurrency ?? 8;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const saveData = (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData === true;
    this.quality = cores <= 4 || saveData ? "low" : coarse ? "mid" : "high";
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.quality !== "low",
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = this.quality !== "low";
    this.renderer.shadowMap.type = this.quality === "high" ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.resize();
  }

  resize(): void {
    const width = Math.max(320, window.innerWidth);
    const height = Math.max(320, window.innerHeight);
    this.width = width;
    this.height = height;
    const cap = this.quality === "high" ? 2 : this.quality === "mid" ? 1.5 : 1.25;
    this.pixelRatio = clamp(window.devicePixelRatio || 1, 1, cap);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.render(scene, camera);
  }

  shadowMapSize(): number {
    if (this.quality === "high") return 1024;
    if (this.quality === "mid") return 512;
    return 0;
  }

  dispose(): void {
    try {
      this.renderer.dispose();
    } catch {
      /* noop */
    }
  }
}
