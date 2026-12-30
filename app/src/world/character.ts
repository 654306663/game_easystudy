import * as THREE from "three";

export interface Explorer {
  root: THREE.Group;
  model: THREE.Group;
  update(dt: number, elapsed: number, moving: boolean, speed: number): void;
}

const flatMat = (color: string, roughness = 0.78) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, flatShading: true });

/**
 * A low-poly explorer built from primitives. It faces +Z by default; the world
 * rotates root.y toward the movement direction. No downloaded model or rig.
 */
export function createExplorer(outfitColor = "#E8795A", hatColor = "#E8B04A"): Explorer {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const skin = flatMat("#F3C9A4");
  const hair = flatMat("#4B352A");
  const cloth = flatMat(outfitColor);
  const trouser = flatMat("#315E63");
  const boot = flatMat("#5A4434");
  const cream = flatMat("#F9F2DF");
  const hat = flatMat(hatColor);
  const pack = flatMat("#D7A45F");
  const packLight = flatMat("#E8BE7C");
  const dark = flatMat("#263832");
  const pink = flatMat("#F19A8F");
  const gold = flatMat("#F3C766", 0.45);

  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = false;
    return m;
  };

  // Blob shadow stays on the ground even when the model bobs.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 28),
    new THREE.MeshBasicMaterial({ color: 0x123b35, transparent: true, opacity: 0.2, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.028;
  root.add(shadow);

  // legs (pivot at hip so they can swing)
  const legL = new THREE.Group();
  const legR = new THREE.Group();
  legL.position.set(-0.17, 0.64, 0);
  legR.position.set(0.17, 0.64, 0);
  const legGeo = new THREE.CapsuleGeometry(0.09, 0.3, 4, 8);
  legL.add(add(legGeo, trouser, 0, -0.25, 0));
  legR.add(add(legGeo, trouser, 0, -0.25, 0));
  const bootGeo = new THREE.CapsuleGeometry(0.105, 0.08, 4, 8);
  const bootL = add(bootGeo, boot, 0, -0.54, 0.06);
  bootL.rotation.x = Math.PI / 2;
  const bootR = add(bootGeo, boot, 0, -0.54, 0.06);
  bootR.rotation.x = Math.PI / 2;
  legL.add(bootL);
  legR.add(bootR);
  model.add(legL, legR);

  // body + scarf + backpack
  const body = add(new THREE.CapsuleGeometry(0.28, 0.42, 6, 12), cloth, 0, 1.07, 0);
  model.add(body);
  const scarf = add(new THREE.TorusGeometry(0.265, 0.062, 8, 18), cream, 0, 1.46, 0);
  scarf.rotation.x = Math.PI / 2;
  model.add(scarf);
  const packMesh = add(new THREE.BoxGeometry(0.46, 0.58, 0.28), pack, 0, 1.1, -0.36);
  model.add(packMesh);
  const packFlap = add(new THREE.BoxGeometry(0.48, 0.18, 0.3), packLight, 0, 1.34, -0.37);
  model.add(packFlap);
  const packPocket = add(new THREE.BoxGeometry(0.26, 0.2, 0.08), packLight, 0, 0.95, -0.52);
  model.add(packPocket);
  const strap = add(new THREE.TorusGeometry(0.24, 0.035, 6, 12, Math.PI), packLight, 0, 1.44, -0.32);
  strap.rotation.x = 0.22;
  model.add(strap);

  // arms
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.position.set(-0.39, 1.32, 0);
  armR.position.set(0.39, 1.32, 0);
  const armGeo = new THREE.CapsuleGeometry(0.078, 0.3, 4, 8);
  const handGeo = new THREE.SphereGeometry(0.095, 10, 8);
  armL.add(add(armGeo, cloth, -0.02, -0.2, 0));
  armR.add(add(armGeo, cloth, 0.02, -0.2, 0));
  armL.add(add(handGeo, skin, -0.02, -0.43, 0));
  armR.add(add(handGeo, skin, 0.02, -0.43, 0));
  model.add(armL, armR);

  // head
  const head = new THREE.Group();
  head.position.y = 1.72;
  const skull = add(new THREE.SphereGeometry(0.37, 20, 16), skin, 0, 0, 0);
  head.add(skull);
  // hair peeking out at the back and sides
  const hairBack = add(new THREE.SphereGeometry(0.375, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hair, 0, 0.03, -0.02);
  hairBack.rotation.x = -0.45;
  head.add(hairBack);
  const fringe = add(new THREE.BoxGeometry(0.34, 0.1, 0.11), hair, -0.07, 0.26, 0.28);
  fringe.rotation.z = 0.14;
  head.add(fringe);
  for (const side of [-1, 1]) {
    const eye = add(new THREE.SphereGeometry(0.054, 10, 8), dark, side * 0.13, 0.025, 0.334);
    eye.scale.set(0.86, 1.12, 0.55);
    head.add(eye);
    const shine = add(new THREE.SphereGeometry(0.017, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffffff" }), side * 0.115, 0.055, 0.368);
    head.add(shine);
    const cheek = add(new THREE.SphereGeometry(0.052, 8, 6), pink, side * 0.245, -0.075, 0.278);
    cheek.scale.set(1.1, 0.68, 0.36);
    head.add(cheek);
  }
  const smile = add(new THREE.TorusGeometry(0.07, 0.018, 6, 12, Math.PI), dark, 0, -0.09, 0.345);
  smile.rotation.z = Math.PI;
  head.add(smile);
  model.add(head);

  // explorer hat
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 0.32, 0);
  hatGroup.rotation.x = -0.06;
  const brim = add(new THREE.CylinderGeometry(0.47, 0.5, 0.06, 22), hat, 0, 0, 0.01);
  const crown = add(new THREE.CylinderGeometry(0.25, 0.31, 0.28, 18), hat, 0, 0.16, 0);
  const band = add(new THREE.TorusGeometry(0.3, 0.034, 6, 20), cream, 0, 0.08, 0);
  band.rotation.x = Math.PI / 2;
  const star = add(new THREE.OctahedronGeometry(0.07, 0), gold, 0.0, 0.23, 0.29);
  star.scale.set(0.9, 1.2, 0.45);
  hatGroup.add(brim, crown, band, star);
  head.add(hatGroup);

  let walkPhase = Math.sin(0);
  return {
    root,
    model,
    update(_dt, elapsed, moving, speed) {
      const intensity = moving ? Math.min(1, speed / 4.2) : 0;
      walkPhase = elapsed * 10.5;
      const swing = Math.sin(walkPhase) * 0.58 * intensity;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      armL.rotation.x = -swing * 0.78;
      armR.rotation.x = swing * 0.78;
      armL.rotation.z = -0.08 - intensity * 0.05;
      armR.rotation.z = 0.08 + intensity * 0.05;
      model.position.y = moving ? Math.abs(Math.sin(walkPhase)) * 0.055 : 0.018 + Math.sin(elapsed * 1.9) * 0.012;
      model.rotation.z = moving ? Math.sin(walkPhase) * 0.018 : 0;
      head.rotation.y = moving ? Math.sin(walkPhase * 0.5) * 0.035 : Math.sin(elapsed * 0.7) * 0.05;
      head.rotation.x = moving ? 0.035 : Math.sin(elapsed * 1.2) * 0.018;
      packMesh.rotation.z = moving ? Math.sin(walkPhase + 0.6) * 0.018 : 0;
    },
  };
}
