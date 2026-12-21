import * as THREE from 'three';
import { envGroup } from './scene.js';
import { MAT, makeMat, addBox, addCyl, addSphere, addCone, addMesh, HALO_MAT, mergeStaticByMaterial } from './mesh.js';
import { menuBoardTex, artTexA, artTexB, artJpTexA, artJpTexB, artFrTexA, artFrTexB, floorTextureForStyle, kitchenTex, signTex, chalkTex, canvasTexture } from './textures.js';
import { rand, TABLE_SEATS, KITCHEN_DEPTH, KITCHEN_ROWS, COUNTER_STOOLS, restaurantStyle } from './config.js';

function buildFloor(kitchenLevel = 0, styleId = 'classic') {
  const style = restaurantStyle(styleId);
  const floorMap = floorTextureForStyle(style.id);
  floorMap.repeat.set(
    style.floor === 'tatami' ? 4 : (style.floor === 'bistro' ? 6 : 5),
    style.floor === 'tatami' ? 3.7 : (style.floor === 'bistro' ? 5.5 : 4.6)
  );
  const floor = addMesh(envGroup, new THREE.PlaneGeometry(24, 22), new THREE.MeshStandardMaterial({
    map: floorMap, roughness: 0.78, metalness: 0.02
  }), 0, 0, 1, 0, { rotX: -Math.PI / 2, cast: false });
  floor.receiveShadow = true;

  // One continuous plane avoids a visible seam (and z-fighting) where the
  // kitchen annexes meet the base floor. The texture repeat follows the total
  // depth so the checker tiles stay square at every expansion level.
  const kitchenDepth = KITCHEN_DEPTH * (1 + kitchenLevel);
  kitchenTex.repeat.set(6, kitchenDepth / 4);
  const kitchenMat = new THREE.MeshStandardMaterial({
    map: kitchenTex, roughness: 0.72, metalness: 0.05
  });
  const kitchenFloor = addMesh(envGroup, new THREE.PlaneGeometry(24, kitchenDepth), kitchenMat,
    0, 0.012, -5.4 - kitchenDepth / 2, 0, { rotX: -Math.PI / 2, cast: false });
  kitchenFloor.receiveShadow = true;

  // Threshold strip between kitchen and dining
  addBox(envGroup, 24, 0.07, 0.22, MAT.metalDark, 0, 0.035, -5.2, 0, { cast: false });
  // Thresholds between the base kitchen and every new annex.
  for (let stage = 0; stage < kitchenLevel; stage++) {
    addBox(envGroup, 24, 0.07, 0.22, MAT.metalDark, 0, 0.035,
      -9.95 - KITCHEN_DEPTH * stage, 0, { cast: false });
  }

  // Baseboards. The old back baseboard is replaced by the annex side rails
  // once the first kitchen expansion opens the room to the north.
  const annexBackZ = -9.95 - KITCHEN_DEPTH * kitchenLevel;
  if (kitchenLevel === 0) {
    addBox(envGroup, 24, 0.18, 0.12, MAT.trim, 0, 0.09, -9.77, 0, { cast: false });
  } else {
    const extLen = KITCHEN_DEPTH * kitchenLevel;
    const extZ = -9.95 - extLen / 2;
    addBox(envGroup, 0.12, 0.18, extLen, MAT.trim, -11.77, 0.09, extZ, 0, { cast: false });
    addBox(envGroup, 0.12, 0.18, extLen, MAT.trim, 11.77, 0.09, extZ, 0, { cast: false });
    addBox(envGroup, 24, 0.18, 0.12, MAT.trim, 0, 0.09, annexBackZ + 0.18, 0, { cast: false });
  }
  addBox(envGroup, 0.12, 0.18, 22, MAT.trim, -11.77, 0.09, 1, 0, { cast: false });
  addBox(envGroup, 0.12, 0.18, 22, MAT.trim, 11.77, 0.09, 1, 0, { cast: false });
}

function buildWalls(kitchenLevel = 0, expansionLevel = 0, styleId = 'classic') {
  const backZ = -9.95 - KITCHEN_DEPTH * kitchenLevel;
  // Back wall (full height) with wainscoting. When the kitchen grows, this
  // wall moves to the far end of the annex while the old line opens up, so
  // the isometric camera can see the new work area.
  addBox(envGroup, 24.4, 3.35, 0.4, MAT.wall, 0, 1.675, backZ, 0, { cast: false });
  addBox(envGroup, 24.2, 1.08, 0.1, MAT.woodDark, 0, 0.54, backZ + 0.23, 0, { cast: false });
  for (let i = 0; i < 10; i++) {
    addBox(envGroup, 1.75, 0.72, 0.04, MAT.trim, -10.6 + i * 2.35, 0.56, backZ + 0.29, 0, { cast: false });
  }
  addBox(envGroup, 24.2, 0.1, 0.16, MAT.trim, 0, 1.12, backZ + 0.25, 0, { cast: false });
  addBox(envGroup, 24.2, 0.12, 0.14, MAT.trim, 0, 3.2, backZ + 0.25, 0, { cast: false });

  if (kitchenLevel > 0) {
    // The old back wall opens fully into the annex: the kitchen becomes one
    // continuous room with clear aisles between the machine rows. Side walls
    // connect the base room to the far wall of the annex.
    const extLen = KITCHEN_DEPTH * kitchenLevel;
    const extZ = -9.95 - extLen / 2;
    for (const sx of [-11.95, 11.95]) {
      addBox(envGroup, 0.4, 3.35, extLen, MAT.wallWarm, sx, 1.675, extZ, 0, { cast: false });
      addBox(envGroup, 0.1, 1.08, extLen - 0.2, MAT.woodDark, sx + (sx < 0 ? 0.23 : -0.23), 0.54, extZ, 0, { cast: false });
      addBox(envGroup, 0.16, 0.1, extLen - 0.2, MAT.trim, sx + (sx < 0 ? 0.25 : -0.25), 1.12, extZ, 0, { cast: false });
      addBox(envGroup, 0.14, 0.12, extLen - 0.2, MAT.trim, sx + (sx < 0 ? 0.25 : -0.25), 3.2, extZ, 0, { cast: false });
      // A pair of high windows keeps the new wing from feeling like a bunker.
      for (let i = 0; i < kitchenLevel; i++) {
        const wz = -9.95 - KITCHEN_DEPTH * (i + 0.5);
        const win = new THREE.Group();
        win.position.set(sx + (sx < 0 ? 0.23 : -0.23), 2.05, wz);
        envGroup.add(win);
        addBox(win, 0.05, 1.25, 2.1, MAT.window, 0, 0, 0, 0, { cast: false });
        addBox(win, 0.08, 1.4, 0.12, MAT.trim, 0.04, 0, -1.1);
        addBox(win, 0.08, 1.4, 0.12, MAT.trim, 0.04, 0, 1.1);
        addBox(win, 0.08, 0.12, 2.3, MAT.trim, 0.04, 0.66, 0);
        addBox(win, 0.08, 0.12, 2.3, MAT.trim, 0.04, -0.66, 0);
      }
    }
  }

  // Left wall. Once the noble hall opens (expansion 4) a central doorway is
  // cut into it, so the wall is built as two segments around the opening.
  const westGap = expansionLevel >= 4;
  const westSegments = westGap
    ? [{ z: -4.5, len: 11.4 }, { z: 9.5, len: 5.4 }]
    : [{ z: 1, len: 22.4 }];
  for (const seg of westSegments) {
    addBox(envGroup, 0.4, 3.35, seg.len, MAT.wallWarm, -11.95, 1.675, seg.z, 0, { cast: false });
    addBox(envGroup, 0.1, 1.08, seg.len - 0.2, MAT.woodDark, -11.72, 0.54, seg.z, 0, { cast: false });
    addBox(envGroup, 0.16, 0.1, seg.len - 0.2, MAT.trim, -11.7, 1.12, seg.z, 0, { cast: false });
    addBox(envGroup, 0.14, 0.12, seg.len - 0.2, MAT.trim, -11.7, 3.2, seg.z, 0, { cast: false });
  }
  if (westGap) {
    addBox(envGroup, 0.26, 1.3, 0.18, MAT.brass, -11.9, 0.65, 1.15);
    addBox(envGroup, 0.26, 1.3, 0.18, MAT.brass, -11.9, 0.65, 6.85);
    addBox(envGroup, 0.34, 0.1, 0.34, MAT.brass, -11.9, 1.3, 1.15);
    addBox(envGroup, 0.34, 0.1, 0.34, MAT.brass, -11.9, 1.3, 6.85);
    addBox(envGroup, 0.18, 0.07, 5.7, MAT.brass, -11.9, 1.33, 4);
  }

  const westWindows = westGap ? [-2.2] : [-2.2, 5.6];
  westWindows.forEach((z) => {
    const win = new THREE.Group();
    win.position.set(-11.72, 1.95, z);
    envGroup.add(win);
    addBox(win, 0.05, 1.5, 2.5, MAT.window, 0, 0, 0, 0, { cast: false });
    addBox(win, 0.1, 1.66, 0.14, MAT.trim, 0.04, 0, -1.32);
    addBox(win, 0.1, 1.66, 0.14, MAT.trim, 0.04, 0, 1.32);
    addBox(win, 0.1, 0.14, 2.78, MAT.trim, 0.04, 0.79, 0);
    addBox(win, 0.1, 0.14, 2.78, MAT.trim, 0.04, -0.79, 0);
    addBox(win, 0.08, 1.5, 0.08, MAT.trim, 0.05, 0, 0);
    addBox(win, 0.08, 0.08, 2.5, MAT.trim, 0.05, 0, 0);
    addBox(win, 0.16, 0.12, 2.9, MAT.woodDark, 0.14, -0.9, 0);
    // Curtains
    addBox(win, 0.12, 1.9, 0.38, MAT.fabric, 0.16, 0.05, -1.6, 0, { cast: false });
    addBox(win, 0.12, 1.9, 0.38, MAT.fabric, 0.16, 0.05, 1.6, 0, { cast: false });
  });

  // Right side: low half-wall so the isometric view stays open. The gap at
  // z 1.2..6.8 is the doorway that the first expansion turns into a veranda.
  addBox(envGroup, 0.34, 1.15, 11.4, MAT.wallWarm, 11.92, 0.575, -4.5, 0, { cast: false });
  addBox(envGroup, 0.34, 1.15, 5.4, MAT.wallWarm, 11.92, 0.575, 9.5, 0, { cast: false });
  addBox(envGroup, 0.52, 0.12, 11.6, MAT.woodDark, 11.9, 1.18, -4.5, 0, { cast: false });
  addBox(envGroup, 0.52, 0.12, 5.6, MAT.woodDark, 11.9, 1.18, 9.5, 0, { cast: false });
  for (let i = 0; i < 8; i++) {
    const z = -8.4 + i * 2.7;
    if (z > 1.0 && z < 7.0) continue;
    addBox(envGroup, 0.4, 0.12, 0.5, MAT.woodDark, 11.88, 0.9, z, 0, { cast: false });
  }
  // Brass posts frame the opening and make the future expansion readable.
  addBox(envGroup, 0.26, 1.3, 0.18, MAT.brass, 11.9, 0.65, 1.15);
  addBox(envGroup, 0.26, 1.3, 0.18, MAT.brass, 11.9, 0.65, 6.85);
  addBox(envGroup, 0.34, 0.1, 0.34, MAT.brass, 11.9, 1.3, 1.15);
  addBox(envGroup, 0.34, 0.1, 0.34, MAT.brass, 11.9, 1.3, 6.85);
  addBox(envGroup, 0.18, 0.07, 5.7, MAT.brass, 11.9, 1.33, 4);

  // Front low wall + entrance opening
  addBox(envGroup, 9.8, 0.72, 0.34, MAT.wallWarm, -7, 0.36, 11.95, 0, { cast: false });
  addBox(envGroup, 9.8, 0.72, 0.34, MAT.wallWarm, 7, 0.36, 11.95, 0, { cast: false });
  addBox(envGroup, 9.95, 0.12, 0.5, MAT.woodDark, -7, 0.77, 11.94, 0, { cast: false });
  addBox(envGroup, 9.95, 0.12, 0.5, MAT.woodDark, 7, 0.77, 11.94, 0, { cast: false });

  // Door frame
  addBox(envGroup, 0.24, 2.9, 0.34, MAT.woodDark, -2.05, 1.45, 11.9);
  addBox(envGroup, 0.24, 2.9, 0.34, MAT.woodDark, 2.05, 1.45, 11.9);
  addBox(envGroup, 4.34, 0.28, 0.42, MAT.woodDark, 0, 2.86, 11.9);
  addBox(envGroup, 4.34, 0.18, 0.5, MAT.trim, 0, 3.06, 11.9);
  // Open glass doors
  const doorL = new THREE.Group(); doorL.position.set(-2.0, 0, 11.85); doorL.rotation.y = -1.42; envGroup.add(doorL);
  addBox(doorL, 1.9, 2.65, 0.07, MAT.wood, 0.95, 1.36, 0);
  addBox(doorL, 1.52, 2.2, 0.04, MAT.glass, 0.95, 1.4, 0.06, 0, { cast: false });
  addBox(doorL, 0.05, 0.5, 0.12, MAT.brass, 1.72, 1.15, 0.1);
  const doorR = new THREE.Group(); doorR.position.set(2.0, 0, 11.85); doorR.rotation.y = 1.42; envGroup.add(doorR);
  addBox(doorR, 1.9, 2.65, 0.07, MAT.wood, -0.95, 1.36, 0);
  addBox(doorR, 1.52, 2.2, 0.04, MAT.glass, -0.95, 1.4, 0.06, 0, { cast: false });
  addBox(doorR, 0.05, 0.5, 0.12, MAT.brass, -1.72, 1.15, 0.1);

  // Doormat
  const matTex = canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#6e4b32'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,240,210,.35)'; ctx.lineWidth = 4; ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = 'rgba(255,240,210,.55)'; ctx.font = 'bold 25px Georgia'; ctx.textAlign = 'center';
    ctx.fillText('BEM-VINDO', w / 2, h / 2 + 9);
  });
  addMesh(envGroup, new THREE.PlaneGeometry(2.8, 1.4), new THREE.MeshStandardMaterial({ map: matTex, roughness: 1 }), 0, 0.018, 10.9, 0, { rotX: -Math.PI / 2, cast: false });

  // Illuminated house sign between the two side windows.
  const sign = new THREE.Group();
  sign.position.set(-11.66, 2.42, westGap ? -6.3 : 1.7);
  sign.rotation.y = Math.PI / 2;
  envGroup.add(sign);
  addBox(sign, 5.45, 1.5, 0.12, MAT.woodDark, 0, 0, -0.03, 0, { cast: false });
  addBox(sign, 5.15, 1.2, 0.06, MAT.brass, 0, 0, 0.03, 0, { cast: false });
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    emissive: '#ffbf72',
    emissiveMap: signTex,
    emissiveIntensity: 0.72,
    roughness: 0.62,
    metalness: 0.05,
    envMapIntensity: 0.3
  });
  addMesh(sign, new THREE.PlaneGeometry(4.95, 1.02), signMat, 0, 0, 0.07, 0, { cast: false });

  // Warm sconces break up the long wall and echo the pendant lights.
  addSconce(envGroup, -11.58, 2.55, -4.7, Math.PI / 2);
  addSconce(envGroup, -11.58, 2.55, 7.9, Math.PI / 2);

  // Herbs and lanterns along the open half-wall.
  for (const z of [-7.2, -2.4, 2.4, 7.2]) addPlantMesh(envGroup, 11.72, z, 0.42, 1.24);
  for (const z of [-9.2, 9.2]) {
    const lantern = new THREE.Group();
    lantern.position.set(11.74, 1.24, z);
    envGroup.add(lantern);
    addBox(lantern, 0.28, 0.05, 0.28, MAT.brass, 0, 0.02, 0, 0, { cast: false });
    addBox(lantern, 0.24, 0.34, 0.24, MAT.glass, 0, 0.22, 0, 0, { cast: false });
    addBox(lantern, 0.3, 0.05, 0.3, MAT.brass, 0, 0.41, 0, 0, { cast: false });
    addSphere(lantern, 0.075, MAT.glowWarm, 0, 0.2, 0, 7, { cast: false });
    addBox(lantern, 0.05, 0.08, 0.05, MAT.brass, 0, 0.47, 0, 0, { cast: false });
  }

  // Potted plants flanking the entrance
  [[-3.3, 11.2], [3.3, 11.2]].forEach(([x, z]) => addPlantMesh(envGroup, x, z, 1.15));

  buildStyleDressing(styleId, kitchenLevel);
}

function addSconce(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  addBox(g, 0.18, 0.3, 0.1, MAT.brass, 0, -0.04, 0.02, 0, { cast: false });
  const arm = addCyl(g, 0.026, 0.026, 0.4, 6, MAT.brass, 0, 0.1, 0.18, { cast: false });
  arm.rotation.x = Math.PI / 2;
  const shade = addCyl(g, 0.12, 0.17, 0.19, 10, makeMat('#f0c78a', {
    emissive: '#ffb45e', emissiveIntensity: 0.9, roughness: 0.55, side: THREE.DoubleSide
  }), 0, 0.19, 0.34, { cast: false });
  shade.receiveShadow = false;
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 0.21, 0.36);
  halo.scale.set(0.72, 0.72, 1);
  g.add(halo);
  return g;
}

/* ============================================================
   PLANTS / PENDANTS / COUNTER / KITCHEN DRESSING
   ============================================================ */
function addPlantMesh(parent, x, z, scale = 1, y = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  parent.add(g);
  addCyl(g, 0.34, 0.26, 0.48, 10, MAT.terracotta, 0, 0.24, 0);
  addCyl(g, 0.31, 0.31, 0.04, 10, MAT.soil, 0, 0.48, 0);
  const leaves = [
    [0, 0.9, 0, 0.34], [0.28, 0.78, 0.1, 0.27], [-0.26, 0.8, 0.14, 0.26],
    [0.08, 0.72, -0.28, 0.25], [-0.1, 1.12, 0.05, 0.23], [0.22, 1.05, -0.18, 0.2]
  ];
  leaves.forEach(([lx, ly, lz, r], i) => {
    const leaf = addSphere(g, r, i % 3 === 0 ? MAT.leaf3 : (i % 2 ? MAT.leaf2 : MAT.leaf1), lx, ly, lz, 7);
    leaf.scale.set(1.15, 0.82, 1.15);
  });
  addCyl(g, 0.025, 0.025, 0.55, 5, MAT.leaf3, 0, 0.74, 0);
  mergeStaticByMaterial(g);
  return g;
}

function addPendant(parent, x, z, color = '#ffd9a0', lit = true) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  addCyl(g, 0.018, 0.018, 0.95, 5, MAT.metalDark, 0, 2.9, 0);
  addCyl(g, 0.06, 0.06, 0.08, 8, MAT.brass, 0, 3.36, 0);
  const shade = addCyl(g, 0.12, 0.44, 0.42, 14, makeMat('#c9854f', { roughness: 0.65, side: THREE.DoubleSide }), 0, 2.36, 0);
  shade.castShadow = false;
  addCyl(g, 0.43, 0.43, 0.035, 14, MAT.brass, 0, 2.15, 0);
  const bulb = addSphere(g, 0.13, lit ? MAT.glowWarm : makeMat('#d8cfc0'), 0, 2.17, 0, 8, { cast: false });
  bulb.receiveShadow = false;
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 2.17, 0); halo.scale.set(1.4, 1.4, 1);
  g.add(halo);
  return g;
}

function buildCounter(kitchenLevel = 0, styleId = 'classic') {
  const g = new THREE.Group();
  envGroup.add(g);
  const z = -5.75;
  const wallFace = -9.66 - KITCHEN_DEPTH * kitchenLevel;
  addBox(g, 10.6, 0.94, 1.2, MAT.woodDark, 0, 0.47, z);
  addBox(g, 10.9, 0.12, 1.45, MAT.marble, 0, 0.99, z);
  addBox(g, 10.6, 0.06, 1.28, MAT.wood, 0, 0.06, z, 0, { cast: false });
  for (let i = 0; i < 18; i++) {
    addBox(g, 0.32, 0.78, 0.05, MAT.trim, -4.9 + i * 0.58, 0.47, z + 0.63, 0, { cast: false });
  }
  addBox(g, 10.7, 0.07, 0.08, MAT.brass, 0, 0.18, z + 0.68, 0, { cast: false });
  addCyl(g, 0.035, 0.035, 10.6, 6, MAT.brass, 0, 0.14, z + 0.78, { cast: false }).rotation.z = Math.PI / 2;
  // Back prep shelf on the kitchen side
  addBox(g, 10.4, 0.07, 0.55, MAT.steelTop, 0, 1.35, z - 0.55);
  addBox(g, 10.4, 0.5, 0.05, MAT.steelTop, 0, 1.6, z - 0.82);
  // Cash register
  const reg = new THREE.Group(); reg.position.set(3.3, 1.05, z); g.add(reg);
  addBox(reg, 0.72, 0.34, 0.5, MAT.black, 0, 0.17, 0);
  addBox(reg, 0.58, 0.22, 0.36, makeMat('#3b4b46', { roughness: 0.5 }), 0, 0.45, -0.02);
  addBox(reg, 0.4, 0.13, 0.02, makeMat('#9ad7b0', { emissive: '#4e8f68', emissiveIntensity: 0.35 }), 0, 0.5, 0.17);
  addBox(reg, 0.72, 0.06, 0.5, MAT.brass, 0, 0.36, 0);
  for (let i = 0; i < 4; i++) addBox(reg, 0.1, 0.035, 0.08, MAT.cream, -0.24 + i * 0.16, 0.4, 0.22);
  // Bell
  const bell = new THREE.Group(); bell.position.set(1.55, 1.07, z + 0.1); g.add(bell);
  addCyl(bell, 0.15, 0.18, 0.11, 12, MAT.brass, 0, 0.05, 0);
  addSphere(bell, 0.11, MAT.brass, 0, 0.15, 0, 10);
  addCyl(bell, 0.02, 0.02, 0.09, 5, MAT.brass, 0, 0.25, 0);
  // Stack of plates and a little flower vase
  for (let i = 0; i < 4; i++) addCyl(g, 0.27, 0.27, 0.035, 16, MAT.plate, -1.9, 1.08 + i * 0.04, z + 0.05);
  addCyl(g, 0.09, 0.07, 0.24, 8, MAT.terracotta, -3.3, 1.16, z + 0.05);
  addCyl(g, 0.012, 0.012, 0.4, 5, MAT.leaf3, -3.3, 1.45, z + 0.05);
  addSphere(g, 0.09, makeMat('#e8a5a0'), -3.3, 1.66, z + 0.05, 7);
  // Menu board above the counter on the back wall
  const boardMat = new THREE.MeshStandardMaterial({ map: menuBoardTex, roughness: 0.8 });
  addBox(g, 3.5, 2.65, 0.1, MAT.woodDark, -5.5, 2.15, wallFace);
  addMesh(g, new THREE.PlaneGeometry(3.25, 2.42), boardMat, -5.5, 2.15, wallFace + 0.07, 0, { cast: false });
  // Wall clock
  const clock = new THREE.Group(); clock.position.set(7.9, 2.35, wallFace - 0.02); g.add(clock);
  addCyl(clock, 0.52, 0.52, 0.09, 20, MAT.woodDark, 0, 0, 0).rotation.x = Math.PI / 2;
  addCyl(clock, 0.44, 0.44, 0.1, 20, MAT.cream, 0, 0, 0.03).rotation.x = Math.PI / 2;
  addBox(clock, 0.035, 0.3, 0.03, MAT.black, 0, 0.12, 0.1);
  addBox(clock, 0.22, 0.035, 0.03, MAT.black, 0.09, 0, 0.1);
  addCyl(clock, 0.04, 0.04, 0.05, 8, MAT.brass, 0, 0, 0.12).rotation.x = Math.PI / 2;
  // Framed art on the back wall, themed by the restaurant concept.
  const style = restaurantStyle(styleId);
  const artA = style.id === 'japanese' ? artJpTexA : (style.id === 'french' ? artFrTexA : artTexA);
  const artB = style.id === 'japanese' ? artJpTexB : (style.id === 'french' ? artFrTexB : artTexB);
  const artMatA = new THREE.MeshStandardMaterial({ map: artA, roughness: 0.85 });
  const artMatB = new THREE.MeshStandardMaterial({ map: artB, roughness: 0.85 });
  addBox(g, 1.6, 1.95, 0.08, MAT.woodDark, 9.4, 2.2, wallFace - 0.04);
  addMesh(g, new THREE.PlaneGeometry(1.4, 1.75), artMatA, 9.4, 2.2, wallFace + 0.02, 0, { cast: false });
  addBox(g, 1.9, 1.5, 0.08, MAT.woodDark, -9.8, 2.25, wallFace - 0.04);
  addMesh(g, new THREE.PlaneGeometry(1.7, 1.3), artMatB, -9.8, 2.25, wallFace + 0.02, 0, { cast: false });
  buildStyleCounterDetails(styleId, g, z);
  return g;
}

function buildStyleDressing(styleId, kitchenLevel = 0) {
  const style = restaurantStyle(styleId);
  if (style.id === 'classic') return;

  if (style.id === 'japanese') {
    // Noren curtain over the entrance.
    const indigo = makeMat('#283a5e', { roughness: 0.95 });
    addCyl(envGroup, 0.045, 0.045, 4.35, 8, MAT.brass, 0, 2.82, 11.55).rotation.z = Math.PI / 2;
    for (const x of [-1.42, 0, 1.42]) {
      const panel = addBox(envGroup, 1.34, 0.78, 0.035, indigo, x, 2.4, 11.53, 0, { cast: false });
      panel.receiveShadow = false;
    }
    const crest = addCyl(envGroup, 0.17, 0.17, 0.015, 20, makeMat('#c8432f', { roughness: 0.7 }), 0, 2.46, 11.49);
    crest.rotation.x = Math.PI / 2;
    crest.castShadow = false;

    // Two red paper lanterns frame the room.
    const lanternMat = makeMat('#c8432f', { emissive: '#ff5a35', emissiveIntensity: 0.7, roughness: 0.8 });
    for (const x of [-9.7, 9.7]) {
      const lantern = new THREE.Group();
      lantern.position.set(x, 2.05, 9.55);
      envGroup.add(lantern);
      addCyl(lantern, 0.02, 0.02, 0.62, 5, MAT.metalDark, 0, 0.47, 0);
      addCyl(lantern, 0.2, 0.2, 0.06, 12, MAT.black, 0, 0.14, 0);
      const body = addSphere(lantern, 0.34, lanternMat, 0, 0, 0, 14, { cast: false });
      body.scale.set(1, 1.35, 1);
      addCyl(lantern, 0.2, 0.2, 0.06, 12, MAT.black, 0, -0.15, 0);
      addCyl(lantern, 0.014, 0.014, 0.2, 5, MAT.brass, 0, -0.28, 0);
    }

    // Shoji panels on the back wall.
    const paper = makeMat('#f4ecd8', { roughness: 0.92 });
    for (const x of [0.9, 2.9]) {
      const wallZ = -9.66 - KITCHEN_DEPTH * kitchenLevel;
      addBox(envGroup, 1.62, 1.9, 0.06, MAT.woodDark, x, 2.05, wallZ + 0.02, 0, { cast: false });
      addBox(envGroup, 1.44, 1.72, 0.03, paper, x, 2.05, wallZ + 0.06, 0, { cast: false });
      for (let i = 1; i < 3; i++) {
        addBox(envGroup, 0.035, 1.72, 0.035, MAT.woodDark, x - 0.72 + i * 0.48, 2.05, wallZ + 0.08, 0, { cast: false });
      }
      for (let i = 1; i < 4; i++) {
        addBox(envGroup, 1.44, 0.035, 0.035, MAT.woodDark, x, 1.24 + i * 0.43, wallZ + 0.08, 0, { cast: false });
      }
    }

    // Bonsai on the counter.
    const bonsai = new THREE.Group();
    bonsai.position.set(-4.65, 1.02, -5.55);
    envGroup.add(bonsai);
    addCyl(bonsai, 0.2, 0.15, 0.16, 10, MAT.terracotta, 0, 0.08, 0);
    addCyl(bonsai, 0.035, 0.05, 0.28, 6, MAT.woodDark, 0.02, 0.28, 0, { cast: false }).rotation.z = 0.3;
    for (let i = 0; i < 4; i++) {
      const leaf = addSphere(bonsai, 0.14 + i * 0.015, i % 2 ? MAT.leaf2 : MAT.leaf3,
        -0.06 + i * 0.08, 0.42 + (i % 2) * 0.06, (i % 2 ? 0.05 : -0.04), 7, { cast: false });
      leaf.scale.set(1.2, 0.7, 1.1);
    }
  }

  if (style.id === 'french') {
    // Striped bistro awning above the entrance.
    const red = makeMat('#a83a35', { roughness: 0.85 });
    const cream = makeMat('#f2e7d2', { roughness: 0.9 });
    const awning = new THREE.Group();
    awning.position.set(0, 3.18, 11.62);
    awning.rotation.x = -0.16;
    envGroup.add(awning);
    for (let i = 0; i < 10; i++) {
      addBox(awning, 0.62, 0.07, 1.18, i % 2 ? cream : red, -2.79 + i * 0.62, 0, 0, 0, { cast: false });
      addBox(awning, 0.62, 0.16, 0.05, i % 2 ? cream : red, -2.79 + i * 0.62, -0.1, 0.59, 0, { cast: false });
    }
    addBox(awning, 6.3, 0.08, 0.08, MAT.brass, 0, 0.06, -0.6, 0, { cast: false });

    // Chalkboard leaning against the west wall.
    const board = new THREE.Group();
    board.position.set(-11.48, 0, 7.6);
    board.rotation.y = Math.PI / 2;
    envGroup.add(board);
    addBox(board, 1.4, 1.75, 0.07, MAT.woodDark, 0, 1.08, 0);
    addMesh(board, new THREE.PlaneGeometry(1.16, 1.5), new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.95 }),
      0, 1.08, 0.05, 0, { cast: false });
    addBox(board, 0.07, 0.5, 0.42, MAT.woodDark, -0.58, 0.25, 0.16, 0.25);
    addBox(board, 0.07, 0.5, 0.42, MAT.woodDark, 0.58, 0.25, 0.16, -0.25);

    // Wine bottles and a basket of baguettes on the counter.
    const bottleColors = ['#35523c', '#5c2b34', '#3d4c2e', '#6a3d22'];
    for (let i = 0; i < 5; i++) {
      const x = 4.55 + i * 0.29;
      const bottleMat = makeMat(bottleColors[i % bottleColors.length], { roughness: 0.35, metalness: 0.15 });
      addCyl(envGroup, 0.085, 0.085, 0.42, 10, bottleMat, x, 1.24, -5.62);
      addCyl(envGroup, 0.035, 0.05, 0.16, 8, bottleMat, x, 1.52, -5.62);
      addCyl(envGroup, 0.032, 0.032, 0.05, 8, MAT.brass, x, 1.62, -5.62, 0, { cast: false });
    }
    addBox(envGroup, 0.92, 0.18, 0.5, makeMat('#b9894f', { roughness: 0.95 }), -4.6, 1.10, -5.55);
    for (let i = 0; i < 3; i++) {
      addCyl(envGroup, 0.055, 0.045, 0.74, 8, makeMat('#d8b36b', { roughness: 0.92 }),
        -4.82 + i * 0.2, 1.22, -5.56, { cast: false }).rotation.z = Math.PI / 2.6;
    }
  }
}

function buildStyleCounterDetails(styleId, parent, counterZ) {
  const style = restaurantStyle(styleId);
  if (style.id !== 'japanese') return;
  // Glass sushi case with a few pieces.
  const display = new THREE.Group();
  display.position.set(4.65, 1.0, counterZ);
  parent.add(display);
  addBox(display, 1.3, 0.08, 0.62, MAT.woodDark, 0, 0.04, 0);
  addBox(display, 1.22, 0.05, 0.54, MAT.cream, 0, 0.1, 0);
  addBox(display, 1.26, 0.46, 0.58, MAT.glass, 0, 0.32, 0, 0, { cast: false });
  addBox(display, 1.3, 0.05, 0.62, MAT.woodDark, 0, 0.56, 0, 0, { cast: false });
  for (let i = 0; i < 4; i++) {
    addBox(display, 0.24, 0.05, 0.17, makeMat('#f4efe2'), -0.42 + i * 0.28, 0.14, 0, 0, { cast: false });
    addBox(display, 0.2, 0.035, 0.13, makeMat(i % 2 ? '#d96c4a' : '#e59a63'), -0.42 + i * 0.28, 0.17, 0, 0, { cast: false });
  }
}

function buildKitchenDressing(kitchenLevel = 0) {
  const g = new THREE.Group();
  envGroup.add(g);
  const wallZ = -9.7 - KITCHEN_DEPTH * kitchenLevel;
  // Fridge
  const fridge = new THREE.Group(); fridge.position.set(-10.85, 0, -8.55); g.add(fridge);
  addBox(fridge, 1.5, 2.1, 1.15, MAT.metal, 0, 1.05, 0);
  addBox(fridge, 1.54, 0.06, 1.19, MAT.metalDark, 0, 1.22, 0);
  addBox(fridge, 0.06, 0.42, 0.06, MAT.metalDark, 0.6, 1.6, 0.61);
  addBox(fridge, 0.06, 0.55, 0.06, MAT.metalDark, 0.6, 0.72, 0.61);
  addBox(fridge, 0.24, 0.16, 0.02, MAT.cream, -0.3, 1.62, 0.585, 0, { cast: false });
  // Stainless prep table on the right
  const prep = new THREE.Group(); prep.position.set(10.55, 0, -8.5); g.add(prep);
  addBox(prep, 1.5, 0.08, 1.25, MAT.steelTop, 0, 0.92, 0);
  addBox(prep, 1.4, 0.78, 1.15, MAT.metalDark, 0, 0.46, 0);
  for (const sx of [-0.6, 0.6]) for (const sz of [-0.48, 0.48]) addCyl(prep, 0.045, 0.045, 0.78, 6, MAT.metalDark, sx, 0.39, sz);
  addBox(prep, 0.62, 0.06, 0.44, MAT.woodLight, 0.05, 0.99, 0.08);
  addCyl(prep, 0.16, 0.12, 0.09, 10, MAT.metal, -0.35, 1.0, -0.22);
  // Hanging pots and pans on the back wall
  for (let i = 0; i < 4; i++) {
    const px = -6.8 + i * 1.15;
    addCyl(g, 0.025, 0.025, 0.6, 5, MAT.metalDark, px, 2.75, wallZ - 0.02);
    const pan = addCyl(g, 0.26, 0.26, 0.06, 12, MAT.metalDark, px, 2.25, wallZ + 0.08);
    pan.rotation.x = Math.PI / 2;
    addCyl(g, 0.02, 0.02, 0.48, 5, MAT.metalDark, px, 2.25, wallZ + 0.3).rotation.z = Math.PI / 2;
  }
  // Shelf with jars
  addBox(g, 5.2, 0.08, 0.62, MAT.wood, -3.8, 2.05, wallZ);
  addBox(g, 5.2, 0.08, 0.62, MAT.wood, -3.8, 2.68, wallZ);
  for (let i = 0; i < 9; i++) {
    const h = 0.24 + (i % 3) * 0.08;
    addCyl(g, 0.1, 0.1, h, 8, i % 2 ? MAT.cream : makeMat('#b7c9a8'), -6 + i * 0.55, 2.1 + h / 2, wallZ + 0.15);
    addCyl(g, 0.11, 0.11, 0.04, 8, MAT.woodDark, -6 + i * 0.55, 2.11 + h, wallZ + 0.15);
  }
  for (let i = 0; i < 5; i++) addCyl(g, 0.13, 0.13, 0.3, 8, MAT.terracotta, -5.8 + i * 0.8, 2.85, wallZ + 0.15);

  if (kitchenLevel > 0) {
    // Service counters under the relocated wall art give each annex a clear
    // kitchen read and a natural place for the extra machine slots.
    const farZ = -9.95 - KITCHEN_DEPTH * kitchenLevel;
    for (const sx of [-7.2, 7.2]) {
      addBox(g, 6.2, 0.08, 0.95, MAT.steelTop, sx, 0.92, farZ + 0.82);
      addBox(g, 6.0, 0.78, 0.85, MAT.metalDark, sx, 0.46, farZ + 0.82);
      addBox(g, 6.2, 0.07, 0.1, MAT.metalDark, sx, 0.18, farZ + 1.28);
      for (const ox of [-2.6, 2.6]) {
        for (const oz of [-0.32, 0.32]) {
          addCyl(g, 0.045, 0.045, 0.78, 6, MAT.metalDark, sx + ox, 0.39, farZ + 0.82 + oz);
        }
      }
    }
    // Sink and prep details on the left counter, cutting boards on the right.
    addBox(g, 1.1, 0.05, 0.55, MAT.metal, -8.6, 0.97, farZ + 0.82);
    addCyl(g, 0.03, 0.03, 0.42, 6, MAT.metal, -8.6, 1.2, farZ + 1.02);
    addBox(g, 0.06, 0.06, 0.32, MAT.metal, -8.6, 1.4, farZ + 0.88);
    addBox(g, 0.7, 0.05, 0.42, MAT.woodLight, 6.2, 0.98, farZ + 0.82);
    addBox(g, 0.7, 0.05, 0.42, MAT.woodLight, 8.0, 0.98, farZ + 0.82);
    for (let i = 0; i < 4; i++) {
      addCyl(g, 0.12, 0.12, 0.26, 8, i % 2 ? MAT.cream : MAT.terracotta,
        -9.6 + i * 0.42, 1.06, farZ + 0.5);
    }
    // Pendants hang over the centre of every annex work row.
    for (let stage = 1; stage <= kitchenLevel; stage++) {
      const z = KITCHEN_ROWS[stage] ?? (-9.95 - KITCHEN_DEPTH * (stage - 0.5));
      addPendant(envGroup, -6.0, z, '#ffe0b3');
      addPendant(envGroup, 6.0, z, '#ffe0b3');
    }
  }

  // Pendant lamps over dining and counter
  addPendant(envGroup, -6.4, 4.3);
  addPendant(envGroup, 6.4, 4.3);
  addPendant(envGroup, 0, 8.8);
  addPendant(envGroup, 0, -5.75, '#ffe0b3');
  // Cozy rug under the entrance
  const rugTex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9e5f4c'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,235,205,.35)'; ctx.lineWidth = 7;
    ctx.strokeRect(15, 15, w - 30, h - 30);
    ctx.strokeStyle = 'rgba(255,235,205,.18)'; ctx.lineWidth = 3;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,220,180,.16)' : 'rgba(40,20,15,.10)';
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 20 + i * 9, 0, Math.PI * 2); ctx.fill();
    }
  });
  const rug = addMesh(envGroup, new THREE.PlaneGeometry(7, 4.5), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1 }), 0, 0.02, 9.4, 0, { rotX: -Math.PI / 2, cast: false });
  rug.receiveShadow = true;
  // A couple of bar stools by the counter's customer side
  for (const { x, z } of COUNTER_STOOLS) {
    const stool = new THREE.Group(); stool.position.set(x, 0, z); envGroup.add(stool);
    addCyl(stool, 0.3, 0.3, 0.08, 12, MAT.wood, 0, 0.7, 0);
    addCyl(stool, 0.28, 0.28, 0.05, 12, MAT.seat, 0, 0.75, 0);
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2;
      addCyl(stool, 0.03, 0.03, 0.7, 5, MAT.metalDark, Math.cos(a) * 0.2, 0.35, Math.sin(a) * 0.2);
    }
  }
}

/* ============================================================
   FURNITURE MODELS
   ============================================================ */
function makeChairMesh() {
  const g = new THREE.Group();
  addBox(g, 0.58, 0.09, 0.58, MAT.wood, 0, 0.47, 0);
  addBox(g, 0.5, 0.08, 0.5, MAT.seat, 0, 0.53, 0);
  addBox(g, 0.58, 0.62, 0.08, MAT.wood, 0, 0.8, -0.26);
  addBox(g, 0.44, 0.42, 0.05, MAT.seat, 0, 0.8, -0.21);
  for (const sx of [-0.23, 0.23]) for (const sz of [-0.23, 0.23]) {
    addBox(g, 0.07, 0.45, 0.07, MAT.woodDark, sx, 0.225, sz);
  }
  return g;
}

function makeTableMesh(seats = TABLE_SEATS) {
  const g = new THREE.Group();
  const layout = Array.isArray(seats) && seats.length ? seats : TABLE_SEATS;
  const halfX = Math.max(0.5, Math.max(...layout.map((s) => Math.abs(s.x))) - 0.67);
  const halfZ = Math.max(0.5, Math.max(...layout.map((s) => Math.abs(s.z))) - 0.67);
  const width = halfX * 2;
  const depth = halfZ * 2;
  addBox(g, width, 0.11, depth, MAT.wood, 0, 0.78, 0);
  addBox(g, width + 0.1, 0.045, depth + 0.1, MAT.woodDark, 0, 0.71, 0);
  for (const sx of [-halfX * 0.76, halfX * 0.76]) for (const sz of [-halfZ * 0.76, halfZ * 0.76]) {
    addBox(g, 0.1, 0.72, 0.1, MAT.woodDark, sx, 0.36, sz);
  }
  addBox(g, Math.min(0.34, width * 0.45), 0.02, depth * 0.87, MAT.cream, 0, 0.84, 0, 0, { cast: false });
  addCyl(g, 0.07, 0.09, 0.2, 8, MAT.terracotta, 0, 0.9, 0);
  addCyl(g, 0.012, 0.012, 0.35, 5, MAT.leaf3, 0, 1.08, 0);
  addSphere(g, 0.07, makeMat('#e9b3a5'), 0, 1.27, 0, 6);
  addCyl(g, 0.035, 0.035, 0.16, 8, MAT.cream, width * 0.22, 0.9, depth * 0.22);
  addSphere(g, 0.035, MAT.glowWarm, width * 0.22, 1.0, depth * 0.22, 6, { cast: false });
  const seatsList = layout.map((s) => ({ ...s }));
  seatsList.forEach((s) => {
    const chair = makeChairMesh();
    chair.position.set(s.x, 0, s.z);
    chair.rotation.y = s.rot;
    g.add(chair);
  });
  g.userData.seats = seatsList;
  mergeStaticByMaterial(g);
  return g;
}

function makeStoveMesh() {
  const g = new THREE.Group();
  addBox(g, 1.9, 0.9, 1.25, MAT.metalDark, 0, 0.45, 0);
  addBox(g, 1.98, 0.09, 1.33, MAT.black, 0, 0.94, 0);
  addBox(g, 1.92, 0.06, 1.27, MAT.steelTop, 0, 1.0, 0);
  addBox(g, 1.9, 0.55, 0.08, MAT.metal, 0, 1.36, -0.59);
  addBox(g, 1.98, 0.1, 0.7, MAT.metal, 0, 2.2, -0.5);
  addCyl(g, 0.28, 0.34, 0.55, 6, MAT.metal, 0, 2.52, -0.5);
  // Oven door
  addBox(g, 1.55, 0.5, 0.05, makeMat('#333a38', { roughness: 0.4, metalness: 0.35 }), 0, 0.52, 0.63);
  addBox(g, 1.25, 0.32, 0.02, MAT.black, 0, 0.52, 0.66, 0, { cast: false });
  addBox(g, 1.2, 0.05, 0.06, MAT.steelTop, 0, 0.8, 0.67);
  // Knobs
  for (let i = 0; i < 5; i++) {
    addCyl(g, 0.055, 0.055, 0.05, 8, MAT.brass, -0.72 + i * 0.36, 0.86, 0.65).rotation.x = Math.PI / 2;
  }
  // Burners
  for (const bx of [-0.55, 0.55]) for (const bz of [-0.3, 0.3]) {
    addCyl(g, 0.22, 0.22, 0.025, 16, MAT.black, bx, 1.05, bz);
    const ring = addMesh(g, new THREE.TorusGeometry(0.18, 0.02, 5, 16), MAT.brass, bx, 1.07, bz, 0, { rotX: Math.PI / 2, cast: false });
    ring.receiveShadow = false;
  }
  // Pot with steam-ready lid
  addCyl(g, 0.27, 0.24, 0.25, 12, MAT.metal, 0.55, 1.18, 0.3);
  addCyl(g, 0.28, 0.28, 0.035, 12, MAT.metalDark, 0.55, 1.32, 0.3);
  addCyl(g, 0.04, 0.04, 0.08, 6, MAT.black, 0.55, 1.37, 0.3);
  // Hanging utensils
  addBox(g, 0.03, 0.6, 0.03, MAT.metalDark, -0.86, 1.72, -0.64);
  addBox(g, 0.03, 0.6, 0.03, MAT.metalDark, 0.86, 1.72, -0.64);
  addBox(g, 1.75, 0.03, 0.03, MAT.metalDark, 0, 2.0, -0.64);
  g.userData.readyAnchor = new THREE.Vector3(0, 1.1, 0.12);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

/* ---------------- MACHINE MODELS ---------------- */
// Each machine has its own silhouette so the kitchen reads at a glance.
function makeGrillMesh() {
  const g = new THREE.Group();
  const copper = makeMat('#b4714d', { roughness: 0.5, metalness: 0.35 });
  addBox(g, 1.86, 0.84, 1.24, MAT.steelTop, 0, 0.42, 0);
  addBox(g, 1.94, 0.12, 1.32, MAT.metalDark, 0, 0.9, 0);
  addBox(g, 1.78, 0.07, 1.14, MAT.black, 0, 0.98, 0.04);
  // Griddle bars and a pair of burgers already sizzling.
  for (let i = 0; i < 4; i++) addBox(g, 1.68, 0.025, 0.045, MAT.steelTop, 0, 1.02, -0.38 + i * 0.26);
  for (const bx of [-0.42, 0.28]) {
    addCyl(g, 0.17, 0.17, 0.05, 12, makeMat('#6b4630'), bx, 1.06, 0.16);
    addBox(g, 0.3, 0.015, 0.3, makeMat('#d9a45c'), bx, 1.05, 0.16);
  }
  addBox(g, 0.05, 0.02, 0.42, MAT.steelTop, 0.72, 1.05, -0.2);
  addCyl(g, 0.05, 0.05, 0.02, 8, MAT.brass, 0.72, 1.05, -0.44);
  // Back splash + extraction hood.
  addBox(g, 1.9, 0.72, 0.08, MAT.metal, 0, 1.32, -0.58);
  addBox(g, 1.98, 0.16, 0.86, copper, 0, 2.16, -0.4);
  addBox(g, 2.02, 0.05, 0.92, MAT.metalDark, 0, 2.06, -0.4);
  addCyl(g, 0.22, 0.28, 0.34, 8, copper, 0, 2.4, -0.5);
  for (let i = 0; i < 4; i++) addCyl(g, 0.055, 0.055, 0.05, 8, MAT.brass, -0.57 + i * 0.38, 0.86, 0.64).rotation.x = Math.PI / 2;
  g.userData.readyAnchor = new THREE.Vector3(0, 1.1, 0.3);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

function makeOvenMesh() {
  const g = new THREE.Group();
  const brick = makeMat('#b5674a', { roughness: 0.96 });
  const brickDark = makeMat('#8f4c36', { roughness: 0.98 });
  addBox(g, 1.9, 0.72, 1.3, brickDark, 0, 0.36, 0);
  addBox(g, 2.02, 0.1, 1.4, MAT.metalDark, 0, 0.76, 0);
  const dome = addSphere(g, 0.86, brick, 0, 0.9, -0.04, 12);
  dome.scale.set(1.05, 0.95, 0.9);
  addBox(g, 1.0, 0.52, 0.14, MAT.black, 0, 0.5, 0.62);
  addBox(g, 1.16, 0.09, 0.2, brick, 0, 0.28, 0.62);
  addCyl(g, 0.17, 0.2, 0.9, 8, brickDark, 0.5, 1.74, -0.42);
  addCyl(g, 0.22, 0.22, 0.1, 8, MAT.metalDark, 0.5, 2.2, -0.42);
  for (let i = 0; i < 3; i++) {
    const log = addCyl(g, 0.07, 0.07, 0.72, 6, MAT.woodDark, -0.86, 0.86 + i * 0.13, 0.42);
    log.rotation.z = Math.PI / 2;
  }
  // Serving shelf at the oven mouth, where finished plates wait.
  addBox(g, 0.56, 0.06, 0.3, MAT.woodDark, 0, 0.82, 0.88);
  g.userData.readyAnchor = new THREE.Vector3(0, 0.88, 0.9);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

function makePrepMesh() {
  const g = new THREE.Group();
  addBox(g, 1.85, 0.9, 1.15, MAT.metalDark, 0, 0.45, 0);
  addBox(g, 1.98, 0.12, 1.26, MAT.steelTop, 0, 0.96, 0);
  addBox(g, 1.6, 0.06, 0.9, MAT.metal, 0, 0.3, 0);
  addBox(g, 0.82, 0.06, 0.56, MAT.woodLight, -0.36, 1.05, 0.12);
  addCyl(g, 0.26, 0.18, 0.18, 12, MAT.cream, 0.4, 1.09, -0.12);
  for (let i = 0; i < 5; i++) {
    addSphere(g, 0.07, i % 2 ? MAT.leaf2 : MAT.leaf1, 0.4 + rand(-0.12, 0.12), 1.18, -0.12 + rand(-0.12, 0.12), 5);
  }
  for (let i = 0; i < 2; i++) {
    addSphere(g, 0.05, makeMat('#c4432f'), 0.3 + i * 0.18, 1.14, 0.12, 5).scale.set(1, 0.75, 1);
  }
  addBox(g, 0.05, 0.02, 0.28, MAT.metal, -0.52, 1.09, 0.12);
  addBox(g, 0.1, 0.02, 0.06, MAT.woodDark, -0.52, 1.09, 0.28);
  g.userData.readyAnchor = new THREE.Vector3(0, 1.04, 0.36);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

function makeCoffeeMesh() {
  const g = new THREE.Group();
  const copper = makeMat('#a9663f', { roughness: 0.5, metalness: 0.3 });
  addBox(g, 1.55, 0.86, 0.9, copper, 0, 0.43, 0);
  addBox(g, 1.66, 0.09, 1.0, MAT.woodDark, 0, 0.9, 0);
  addBox(g, 0.92, 0.6, 0.55, MAT.metal, -0.26, 1.24, -0.06);
  addBox(g, 0.5, 0.38, 0.03, MAT.cream, -0.26, 1.26, 0.225);
  addBox(g, 0.98, 0.1, 0.6, MAT.metalDark, -0.26, 1.57, -0.06);
  addCyl(g, 0.07, 0.07, 0.14, 8, MAT.brass, -0.48, 0.99, 0.22);
  addCyl(g, 0.07, 0.07, 0.14, 8, MAT.brass, -0.05, 0.99, 0.22);
  addCyl(g, 0.08, 0.06, 0.1, 8, MAT.cream, 0.4, 0.98, 0.2);
  addCyl(g, 0.08, 0.06, 0.1, 8, MAT.cream, 0.4, 0.98, -0.14);
  addCyl(g, 0.18, 0.2, 0.4, 10, MAT.metalDark, 0.55, 1.1, -0.2);
  addCyl(g, 0.1, 0.12, 0.18, 8, makeMat('#6b4a32'), 0.55, 1.38, -0.2);
  addCyl(g, 0.03, 0.03, 0.34, 6, MAT.brass, 0.58, 1.34, 0.08).rotation.z = -0.25;
  g.userData.readyAnchor = new THREE.Vector3(0, 1.0, 0.4);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

function makeBarMesh() {
  const g = new THREE.Group();
  addBox(g, 1.9, 0.94, 1.1, MAT.woodDark, 0, 0.47, 0);
  addBox(g, 2.02, 0.12, 1.22, MAT.marble, 0, 0.99, 0);
  addBox(g, 1.78, 0.06, 0.14, MAT.brass, 0, 0.18, 0.57, 0, { cast: false });
  for (let i = 0; i < 8; i++) addBox(g, 0.08, 0.58, 0.04, MAT.wood, -0.72 + i * 0.21, 0.47, 0.57, 0, { cast: false });
  // Back shelf with bottles.
  addBox(g, 1.7, 0.08, 0.3, MAT.woodDark, 0, 1.35, -0.48);
  addBox(g, 1.7, 0.5, 0.05, MAT.woodDark, 0, 1.62, -0.64);
  const bottleMats = ['#5b7d55', '#b06a3d', '#8c3f48', '#d5b25f'];
  for (let i = 0; i < 6; i++) {
    const x = -0.66 + i * 0.26;
    addCyl(g, 0.055, 0.075, 0.32, 8, makeMat(bottleMats[i % bottleMats.length], { roughness: 0.35 }), x, 1.55, -0.48);
    addCyl(g, 0.025, 0.025, 0.09, 6, MAT.metalDark, x, 1.75, -0.48);
  }
  // Glasses, shaker and a bowl of citrus on the counter.
  for (let i = 0; i < 4; i++) addCyl(g, 0.045, 0.055, 0.14, 8, MAT.glass, -0.55 + i * 0.3, 1.09, 0.22, { cast: false });
  addCyl(g, 0.09, 0.12, 0.24, 8, MAT.metal, 0.62, 1.15, 0.08);
  addCyl(g, 0.12, 0.15, 0.05, 10, MAT.metalDark, 0.62, 1.3, 0.08);
  addCyl(g, 0.25, 0.2, 0.1, 12, MAT.cream, -0.66, 1.09, -0.08);
  for (let i = 0; i < 4; i++) addSphere(g, 0.08, makeMat(i % 2 ? '#e3b73f' : '#9fbf4a'), -0.72 + (i % 2) * 0.12, 1.17 + Math.floor(i / 2) * 0.08, -0.08 + (i % 2) * 0.06, 8);
  g.userData.readyAnchor = new THREE.Vector3(0, 1.08, 0.36);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

function makeDessertMesh() {
  const g = new THREE.Group();
  const cream = makeMat('#f0e3ca', { roughness: 0.75 });
  addBox(g, 1.9, 0.78, 1.15, MAT.metalDark, 0, 0.39, 0);
  addBox(g, 1.98, 0.1, 1.22, MAT.steelTop, 0, 0.82, 0);
  // Glass display case with colourful tubs.
  addBox(g, 1.72, 0.62, 0.9, MAT.glass, 0, 1.2, -0.05, 0, { cast: false });
  addBox(g, 1.72, 0.06, 0.9, MAT.metal, 0, 0.92, -0.05);
  const flavors = ['#f0c2a0', '#7c4c35', '#f1d46b', '#d97a8a'];
  for (let i = 0; i < 4; i++) {
    addCyl(g, 0.16, 0.18, 0.18, 12, makeMat(flavors[i], { roughness: 0.65 }), -0.54 + i * 0.36, 1.07, -0.06);
    addCyl(g, 0.17, 0.17, 0.03, 12, MAT.cream, -0.54 + i * 0.36, 1.17, -0.06);
  }
  // Cones and a caramel drizzle bottle.
  for (let i = 0; i < 3; i++) {
    const cone = addCone(g, 0.08, 0.2, 8, makeMat('#d9a35c'), -0.5 + i * 0.3, 1.02, 0.42);
    cone.rotation.x = Math.PI;
  }
  addCyl(g, 0.07, 0.09, 0.22, 8, makeMat('#a9662f'), 0.62, 1.02, 0.32);
  addCyl(g, 0.03, 0.03, 0.12, 6, MAT.metalDark, 0.62, 1.18, 0.32);
  addCyl(g, 0.14, 0.12, 0.08, 12, MAT.cream, 0.62, 0.94, 0.42);
  g.userData.readyAnchor = new THREE.Vector3(0, 1.08, 0.36);
  g.userData.front = new THREE.Vector3(0, 0, 1.25);
  mergeStaticByMaterial(g);
  return g;
}

function makeStationMesh(type) {
  if (type === 'oven') return makeOvenMesh();
  if (type === 'prep') return makePrepMesh();
  if (type === 'coffee') return makeCoffeeMesh();
  if (type === 'bar') return makeBarMesh();
  if (type === 'dessert') return makeDessertMesh();
  return makeGrillMesh();
}

function makeLampMesh() {
  const g = new THREE.Group();
  addCyl(g, 0.34, 0.42, 0.08, 12, MAT.metalDark, 0, 0.04, 0);
  addCyl(g, 0.035, 0.035, 2.0, 8, MAT.brass, 0, 1.04, 0);
  addCyl(g, 0.1, 0.1, 0.06, 10, MAT.brass, 0, 1.92, 0);
  addCyl(g, 0.24, 0.5, 0.55, 14, makeMat('#d9b77d', { roughness: 0.85, side: THREE.DoubleSide }), 0, 2.2, 0);
  addCyl(g, 0.5, 0.5, 0.035, 14, MAT.brass, 0, 1.94, 0);
  addSphere(g, 0.12, MAT.glowWarm, 0, 2.02, 0, 8, { cast: false });
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 2.05, 0); halo.scale.set(1.7, 1.7, 1);
  g.add(halo);
  mergeStaticByMaterial(g);
  return g;
}

/* ---------------- EXPANSION DECOR ---------------- */
function makeBenchMesh() {
  const g = new THREE.Group();
  const velvet = makeMat('#7c4b43', { roughness: 0.9 });
  addBox(g, 2.1, 0.12, 0.56, MAT.woodDark, 0, 0.42, 0);
  addBox(g, 1.96, 0.14, 0.5, velvet, 0, 0.52, 0);
  addBox(g, 2.0, 0.55, 0.13, velvet, 0, 0.78, -0.24);
  addBox(g, 2.1, 0.09, 0.16, MAT.woodDark, 0, 1.08, -0.24);
  for (const x of [-0.86, 0.86]) {
    addBox(g, 0.08, 0.42, 0.42, MAT.metalDark, x, 0.21, 0);
    addBox(g, 0.3, 0.04, 0.4, MAT.metalDark, x, 0.02, 0);
  }
  mergeStaticByMaterial(g);
  return g;
}

function makeFountainMesh() {
  const g = new THREE.Group();
  const stone = makeMat('#c9bda6', { roughness: 0.92 });
  const water = makeMat('#7fb7c4', { roughness: 0.18, metalness: 0.15, transparent: true, opacity: 0.82 });
  addCyl(g, 0.78, 0.86, 0.28, 16, stone, 0, 0.14, 0);
  addCyl(g, 0.68, 0.68, 0.08, 16, water, 0, 0.28, 0);
  addCyl(g, 0.18, 0.3, 0.72, 10, stone, 0, 0.52, 0);
  addCyl(g, 0.36, 0.24, 0.12, 12, stone, 0, 0.9, 0);
  addCyl(g, 0.28, 0.28, 0.05, 12, water, 0, 0.95, 0);
  addCyl(g, 0.035, 0.035, 0.5, 6, MAT.brass, 0, 1.16, 0);
  addSphere(g, 0.07, MAT.glowWarm, 0, 1.42, 0, 8, { cast: false });
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2;
    addSphere(g, 0.06, water, Math.cos(a) * 0.46, 0.34, Math.sin(a) * 0.46, 6, { cast: false });
  }
  mergeStaticByMaterial(g);
  return g;
}

function makePianoMesh() {
  const g = new THREE.Group();
  const ebony = makeMat('#211a17', { roughness: 0.32, metalness: 0.18 });
  addBox(g, 2.0, 0.32, 0.72, ebony, 0, 0.78, 0);
  addBox(g, 1.82, 0.08, 0.4, makeMat('#f4ead6', { roughness: 0.7 }), 0, 0.98, 0.24);
  for (let i = 0; i < 14; i++) addBox(g, 0.06, 0.025, 0.24, MAT.black, -0.78 + i * 0.12, 1.02, 0.22, 0, { cast: false });
  addBox(g, 1.9, 0.1, 0.7, ebony, 0, 1.08, -0.06);
  addBox(g, 1.82, 0.5, 0.12, ebony, 0, 0.55, -0.42);
  for (const x of [-0.78, 0.78]) {
    addCyl(g, 0.055, 0.075, 0.66, 8, ebony, x, 0.33, 0.05);
    addCyl(g, 0.11, 0.11, 0.04, 10, MAT.brass, x, 0.04, 0.05);
  }
  addBox(g, 0.5, 0.06, 0.22, MAT.woodDark, 0.62, 1.03, -0.26, 0, { cast: false });
  addCyl(g, 0.05, 0.05, 0.18, 8, MAT.brass, 0.62, 1.12, -0.26);
  mergeStaticByMaterial(g);
  return g;
}

function makeAquariumMesh() {
  const g = new THREE.Group();
  addBox(g, 1.7, 0.62, 0.58, MAT.woodDark, 0, 0.31, 0);
  addBox(g, 1.84, 0.08, 0.68, MAT.wood, 0, 0.66, 0);
  addBox(g, 1.62, 0.9, 0.58, MAT.glass, 0, 1.16, 0, 0, { cast: false });
  addBox(g, 1.5, 0.62, 0.46, makeMat('#3b7f92', { roughness: 0.18, transparent: true, opacity: 0.72 }), 0, 1.12, 0);
  addBox(g, 1.58, 0.06, 0.54, MAT.metalDark, 0, 0.72, 0);
  addBox(g, 1.58, 0.06, 0.54, MAT.metalDark, 0, 1.62, 0);
  for (let i = 0; i < 4; i++) {
    const fishMat = makeMat(i % 2 ? '#f2b64c' : '#e46f5e', { roughness: 0.5 });
    addSphere(g, 0.06, fishMat, -0.5 + i * 0.32, 1.2 + (i % 2) * 0.16, 0.06, 7, { cast: false }).scale.set(1.5, 0.8, 0.7);
  }
  for (let i = 0; i < 5; i++) addSphere(g, 0.035, MAT.leaf2, -0.58 + i * 0.26, 0.86, -0.12, 5, { cast: false });
  addSphere(g, 0.06, MAT.glowWarm, 0, 1.64, 0, 6, { cast: false });
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 1.2, 0); halo.scale.set(1.2, 1.2, 1);
  g.add(halo);
  mergeStaticByMaterial(g);
  return g;
}

function makeFireplaceMesh() {
  const g = new THREE.Group();
  const stone = makeMat('#8d8174', { roughness: 0.96 });
  addBox(g, 1.8, 0.16, 0.7, stone, 0, 0.08, 0);
  addBox(g, 1.7, 1.15, 0.52, stone, 0, 0.66, 0);
  addBox(g, 1.06, 0.66, 0.14, MAT.black, 0, 0.48, 0.28);
  addBox(g, 1.9, 0.14, 0.62, MAT.woodDark, 0, 1.28, 0);
  addBox(g, 0.24, 1.55, 0.54, stone, -0.82, 0.78, 0);
  addBox(g, 0.24, 1.55, 0.54, stone, 0.82, 0.78, 0);
  for (let i = 0; i < 3; i++) {
    const log = addCyl(g, 0.07, 0.07, 0.72, 6, MAT.woodDark, 0, 0.26 + i * 0.08, 0.22);
    log.rotation.z = Math.PI / 2;
  }
  addSphere(g, 0.26, MAT.glowWarm, 0, 0.34, 0.24, 8, { cast: false }).scale.set(1.4, 0.7, 0.7);
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 0.5, 0.3); halo.scale.set(1.5, 1.5, 1);
  g.add(halo);
  mergeStaticByMaterial(g);
  return g;
}

function makeWineRackMesh() {
  const g = new THREE.Group();
  addBox(g, 1.5, 1.7, 0.4, MAT.woodDark, 0, 0.85, 0);
  addBox(g, 1.62, 0.1, 0.48, MAT.wood, 0, 1.72, 0);
  for (let row = 0; row < 3; row++) {
    addBox(g, 1.38, 0.06, 0.34, MAT.wood, 0, 0.38 + row * 0.46, 0.06);
    for (let i = 0; i < 4; i++) {
      const bottle = addCyl(g, 0.055, 0.07, 0.3, 8, makeMat(['#6f3f45', '#486b4a', '#b28a3f'][i % 3], { roughness: 0.4 }), -0.5 + i * 0.33, 0.56 + row * 0.46, 0.1);
      bottle.rotation.x = Math.PI / 2;
      addCyl(g, 0.025, 0.025, 0.08, 6, MAT.metalDark, -0.5 + i * 0.33, 0.56 + row * 0.46, 0.26).rotation.x = Math.PI / 2;
    }
  }
  mergeStaticByMaterial(g);
  return g;
}

function makeChandelierMesh() {
  const g = new THREE.Group();
  const crystal = makeMat('#cfeaff', {
    roughness: 0.18, metalness: 0.1, emissive: '#7fb8d8', emissiveIntensity: 0.25, flat: false
  });
  addCyl(g, 0.3, 0.4, 0.14, 12, MAT.brass, 0, 0.07, 0);
  addCyl(g, 0.07, 0.07, 2.0, 8, MAT.brass, 0, 1.07, 0);
  addCyl(g, 0.52, 0.24, 0.12, 12, MAT.brass, 0, 2.08, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * 0.44, z = Math.sin(a) * 0.44;
    addCyl(g, 0.05, 0.05, 0.34, 6, MAT.cream, x, 2.3, z);
    addSphere(g, 0.07, MAT.glowWarm, x, 2.52, z, 6, { cast: false });
    addSphere(g, 0.055, crystal, x * 1.06, 1.95, z * 1.06, 5, { cast: false });
    addCyl(g, 0.015, 0.015, 0.24, 5, MAT.brass, x, 2.14, z);
  }
  addSphere(g, 0.11, MAT.glowWarm, 0, 2.24, 0, 7, { cast: false });
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 2.3, 0); halo.scale.set(1.5, 1.5, 1);
  g.add(halo);
  mergeStaticByMaterial(g);
  return g;
}

function makeGazeboMesh() {
  const g = new THREE.Group();
  for (const x of [-0.95, 0.95]) for (const z of [-0.95, 0.95]) {
    addBox(g, 0.12, 2.1, 0.12, MAT.woodDark, x, 1.05, z);
    addBox(g, 0.3, 0.1, 0.3, MAT.woodDark, x, 0.05, z);
  }
  addCyl(g, 1.42, 1.42, 0.09, 4, MAT.woodDark, 0, 2.12, 0);
  addCone(g, 1.28, 0.7, 4, MAT.terracotta, 0, 2.5, 0);
  addCone(g, 0.14, 0.24, 6, MAT.brass, 0, 2.95, 0);
  // Low railings between the posts, leaving the front open.
  addBox(g, 1.9, 0.08, 0.07, MAT.wood, 0, 0.85, -0.95, 0, { cast: false });
  addBox(g, 0.07, 0.08, 1.9, MAT.wood, -0.95, 0.85, 0, 0, { cast: false });
  addBox(g, 0.07, 0.08, 1.9, MAT.wood, 0.95, 0.85, 0, 0, { cast: false });
  // A small bench inside.
  addBox(g, 0.9, 0.1, 0.32, MAT.wood, 0, 0.5, -0.5, 0, { cast: false });
  addBox(g, 0.8, 0.34, 0.08, MAT.wood, 0, 0.68, -0.64, 0, { cast: false });
  addSphere(g, 0.08, MAT.glowWarm, 0, 2.3, 0, 6, { cast: false });
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(0, 2.28, 0); halo.scale.set(1.6, 1.6, 1);
  g.add(halo);
  mergeStaticByMaterial(g);
  return g;
}

/* ---------------- THEMED DECOR ---------------- */
function makeToriiMesh() {
  const g = new THREE.Group();
  const vermilion = makeMat('#b23a2e', { roughness: 0.72 });
  const vermilionDark = makeMat('#7d241d', { roughness: 0.78 });
  const stone = makeMat('#9b9488', { roughness: 0.96 });
  for (const x of [-0.95, 0.95]) {
    addBox(g, 0.26, 2.02, 0.26, vermilion, x, 1.01, 0);
    addBox(g, 0.38, 0.14, 0.38, stone, x, 0.07, 0);
    addBox(g, 0.34, 0.08, 0.34, stone, x, 0.17, 0);
  }
  // Top lintel and its dark cap, plus the smaller tie beam below.
  addBox(g, 2.7, 0.18, 0.3, vermilion, 0, 2.16, 0);
  addBox(g, 2.98, 0.11, 0.38, vermilionDark, 0, 2.31, 0);
  addBox(g, 0.32, 0.25, 0.32, vermilionDark, 0, 2.31, 0);
  addBox(g, 2.3, 0.14, 0.24, vermilion, 0, 1.7, 0);
  addBox(g, 0.16, 0.58, 0.16, vermilion, 0, 1.94, 0);
  // Gold-edged name plaque hanging from the center.
  addBox(g, 0.36, 0.48, 0.06, MAT.black, 0, 1.9, 0.17);
  addBox(g, 0.3, 0.4, 0.02, MAT.brass, 0, 1.9, 0.21, 0, { cast: false });
  addBox(g, 0.04, 0.2, 0.01, MAT.cream, 0, 1.94, 0.23, 0, { cast: false });
  mergeStaticByMaterial(g);
  return g;
}

function makePaperLanternMesh() {
  const g = new THREE.Group();
  const paper = makeMat('#c8432f', {
    roughness: 0.82, emissive: '#7d1f16', emissiveIntensity: 0.35, side: THREE.DoubleSide
  });
  addCyl(g, 0.3, 0.36, 0.08, 12, MAT.woodDark, 0, 0.04, 0);
  addCyl(g, 0.045, 0.045, 1.72, 8, MAT.woodDark, 0.38, 0.9, 0);
  addBox(g, 0.72, 0.06, 0.1, MAT.woodDark, 0.1, 1.74, 0);
  addCyl(g, 0.015, 0.015, 0.16, 5, MAT.black, -0.18, 1.66, 0);
  const body = addSphere(g, 0.27, paper, -0.18, 1.34, 0, 12, { cast: false });
  body.scale.set(1, 1.2, 1);
  addCyl(g, 0.17, 0.17, 0.06, 12, MAT.black, -0.18, 1.62, 0, { cast: false });
  addCyl(g, 0.17, 0.17, 0.06, 12, MAT.black, -0.18, 1.06, 0, { cast: false });
  for (const y of [1.2, 1.34, 1.48]) {
    addCyl(g, 0.265, 0.265, 0.012, 12, makeMat('#8f2b20'), -0.18, y, 0, { cast: false });
  }
  addCyl(g, 0.012, 0.012, 0.18, 5, MAT.brass, -0.18, 0.96, 0);
  addSphere(g, 0.035, MAT.brass, -0.18, 0.86, 0, 6, { cast: false });
  const halo = new THREE.Sprite(HALO_MAT);
  halo.position.set(-0.18, 1.34, 0); halo.scale.set(1.4, 1.4, 1);
  g.add(halo);
  mergeStaticByMaterial(g);
  return g;
}

function makeZenGardenMesh() {
  const g = new THREE.Group();
  const sand = makeMat('#e8e0cc', { roughness: 0.98 });
  const moss = makeMat('#5d7a4a', { roughness: 0.95 });
  addBox(g, 2.0, 0.16, 1.02, MAT.woodDark, 0, 0.08, 0);
  addBox(g, 1.84, 0.05, 0.86, MAT.wood, 0, 0.17, 0, 0, { cast: false });
  addBox(g, 1.68, 0.05, 0.7, sand, 0, 0.21, 0, 0, { cast: false });
  for (let i = 0; i < 6; i++) {
    addBox(g, 1.52, 0.008, 0.016, makeMat('#d4c8ae'), 0, 0.238, -0.27 + i * 0.108, 0, { cast: false });
  }
  const rockMat = makeMat('#8d8578', { roughness: 0.95 });
  for (const [x, z, r, sy] of [[-0.46, 0.02, 0.16, 0.85], [0.28, -0.18, 0.12, 0.7], [0.5, 0.2, 0.09, 0.65]]) {
    addSphere(g, r, rockMat, x, 0.21 + r * sy * 0.45, z, 7).scale.set(1.1, sy, 0.9);
    addSphere(g, r * 0.8, moss, x + 0.03, 0.22, z - 0.02, 6, { cast: false }).scale.set(1.2, 0.22, 1.1);
  }
  mergeStaticByMaterial(g);
  return g;
}

function makeFlowerCartMesh() {
  const g = new THREE.Group();
  const cartWood = makeMat('#9a6a42', { map: null, roughness: 0.82 });
  addBox(g, 1.16, 0.18, 0.62, cartWood, 0, 0.62, 0);
  addBox(g, 1.02, 0.24, 0.5, MAT.woodDark, 0, 0.43, 0);
  addBox(g, 1.2, 0.06, 0.66, MAT.woodLight, 0, 0.74, 0);
  // Big wooden wheels and a pair of handles.
  for (const x of [-0.46, 0.46]) {
    const wheel = addCyl(g, 0.27, 0.27, 0.09, 12, MAT.woodDark, x, 0.3, 0.2);
    wheel.rotation.z = Math.PI / 2;
    addCyl(g, 0.08, 0.08, 0.1, 8, MAT.brass, x, 0.3, 0.2).rotation.z = Math.PI / 2;
  }
  for (const z of [-0.2, 0.2]) {
    const handle = addCyl(g, 0.025, 0.025, 0.72, 6, MAT.woodDark, -0.72, 0.68, z);
    handle.rotation.z = Math.PI / 2.6;
  }
  // Flower crates filled with colorful blooms.
  const petals = ['#d96a7a', '#f2d98a', '#a8c8e8', '#f0a8c8', '#f6f1e3'];
  for (const [x, z] of [[-0.3, 0], [0.02, -0.1], [0.34, 0.08]]) {
    addBox(g, 0.28, 0.16, 0.24, MAT.wood, x, 0.86, z);
    for (let i = 0; i < 5; i++) {
      addSphere(g, 0.055, makeMat(petals[(i + Math.round(x * 10) + 5) % petals.length]), x + rand(-0.1, 0.1), 0.98 + rand(0, 0.1), z + rand(-0.08, 0.08), 6, { cast: false });
    }
    addSphere(g, 0.02, MAT.leaf2, x + 0.08, 1.0, z, 5, { cast: false });
  }
  mergeStaticByMaterial(g);
  return g;
}

function makeCheeseTrolleyMesh() {
  const g = new THREE.Group();
  addBox(g, 1.24, 0.08, 0.62, MAT.marble, 0, 0.94, 0);
  addBox(g, 1.16, 0.08, 0.55, MAT.woodDark, 0, 0.58, 0);
  for (const x of [-0.5, 0.5]) for (const z of [-0.21, 0.21]) {
    addCyl(g, 0.025, 0.025, 0.34, 6, MAT.brass, x, 0.77, z);
  }
  for (const x of [-0.5, 0.5]) {
    const wheel = addCyl(g, 0.13, 0.13, 0.06, 10, MAT.brass, x, 0.13, 0.24);
    wheel.rotation.z = Math.PI / 2;
  }
  // Cheese wheels, a wedge and a small glass cloche.
  const cheese = makeMat('#e8c45d', { roughness: 0.75 });
  addCyl(g, 0.22, 0.22, 0.16, 14, cheese, -0.3, 1.06, 0.02);
  addCyl(g, 0.17, 0.17, 0.11, 12, makeMat('#f2d99a'), 0.02, 1.03, -0.14);
  const wedge = addCyl(g, 0.14, 0.14, 0.14, 3, makeMat('#d9a45e'), 0.32, 1.05, 0.13);
  wedge.rotation.y = 0.6;
  addCyl(g, 0.12, 0.15, 0.1, 10, makeMat('#e8dfc8'), -0.48, 1.03, -0.14);
  addCyl(g, 0.1, 0.1, 0.012, 10, MAT.cream, -0.48, 1.09, -0.14, { cast: false });
  addBox(g, 0.04, 0.01, 0.16, MAT.leaf2, 0.18, 1.0, 0.2, 0.5, { cast: false });
  mergeStaticByMaterial(g);
  return g;
}

function makeBistroAwningMesh() {
  const g = new THREE.Group();
  const cream = makeMat('#f0e6d5', { roughness: 0.9, side: THREE.DoubleSide });
  const blue = makeMat('#35506f', { roughness: 0.88, side: THREE.DoubleSide });
  for (const x of [-1.02, 1.02]) {
    addBox(g, 0.07, 2.16, 0.07, MAT.brass, x, 1.08, -0.32);
    addBox(g, 0.18, 0.06, 0.18, MAT.metalDark, x, 0.03, -0.32);
  }
  const canopy = new THREE.Group();
  canopy.position.set(0, 2.03, -0.12);
  canopy.rotation.x = -0.16;
  g.add(canopy);
  for (let i = 0; i < 8; i++) {
    addBox(canopy, 0.255, 0.05, 1.02, i % 2 ? cream : blue, -0.8925 + i * 0.255, 0, 0.1, 0, { cast: false });
  }
  for (let i = 0; i < 8; i++) {
    addBox(canopy, 0.255, 0.18, 0.04, i % 2 ? cream : blue, -0.8925 + i * 0.255, -0.11, 0.6, 0, { cast: false });
  }
  addBox(g, 2.16, 0.06, 0.06, MAT.brass, 0, 1.96, 0.48, 0, { cast: false });
  mergeStaticByMaterial(g);
  return g;
}

function makeDecorMesh(type) {
  if (type === 'plant') return addPlantMesh(new THREE.Group(), 0, 0, 1);
  if (type === 'bench') return makeBenchMesh();
  if (type === 'fountain') return makeFountainMesh();
  if (type === 'piano') return makePianoMesh();
  if (type === 'aquarium') return makeAquariumMesh();
  if (type === 'fireplace') return makeFireplaceMesh();
  if (type === 'wineRack') return makeWineRackMesh();
  if (type === 'chandelier') return makeChandelierMesh();
  if (type === 'gazebo') return makeGazeboMesh();
  if (type === 'torii') return makeToriiMesh();
  if (type === 'paperLantern') return makePaperLanternMesh();
  if (type === 'zenGarden') return makeZenGardenMesh();
  if (type === 'flowerCart') return makeFlowerCartMesh();
  if (type === 'cheeseTrolley') return makeCheeseTrolleyMesh();
  if (type === 'bistroAwning') return makeBistroAwningMesh();
  return makeLampMesh();
}

/* ============================================================
   DISH MODELS
   ============================================================ */
function makePlateMesh(dirty = false) {
  const g = new THREE.Group();
  const plateMat = dirty ? makeMat('#d8cebd', { roughness: 0.7 }) : MAT.plate;
  addCyl(g, 0.33, 0.29, 0.035, 18, plateMat, 0, 0.02, 0);
  addCyl(g, 0.27, 0.27, 0.02, 18, dirty ? makeMat('#b9a98f') : makeMat('#fffaf0'), 0, 0.042, 0);
  if (dirty) {
    addSphere(g, 0.09, makeMat('#8d5a3a'), 0.07, 0.06, 0.05, 6).scale.set(1.2, 0.35, 1);
    addBox(g, 0.12, 0.02, 0.05, makeMat('#6f7f45'), -0.08, 0.06, -0.04, 0.4, { cast: false });
    addBox(g, 0.04, 0.02, 0.16, MAT.metal, 0.02, 0.06, 0.02, 0.8, { cast: false });
  }
  // Plates move with customers; the cached static shadow map must not depend
  // on them, so they never cast (the table already grounds the shadow).
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}

function makeDish(dishId) {
  const g = new THREE.Group();
  g.add(makePlateMesh(false));
  if (dishId === 'burger') {
    addCyl(g, 0.21, 0.22, 0.09, 12, makeMat('#d89a4b'), 0, 0.1, 0);
    addCyl(g, 0.22, 0.22, 0.05, 12, makeMat('#5e3b24'), 0, 0.17, 0);
    addBox(g, 0.34, 0.025, 0.3, makeMat('#f2c14e'), 0.01, 0.21, 0, 0.35, { cast: false });
    addBox(g, 0.3, 0.05, 0.3, makeMat('#5d8a44'), 0, 0.24, 0, 0.15, { cast: false });
    addCyl(g, 0.2, 0.23, 0.05, 12, makeMat('#c98038'), 0, 0.28, 0);
    addSphere(g, 0.22, makeMat('#dda057'), 0, 0.33, 0, 12).scale.set(1, 0.45, 1);
    for (let i = 0; i < 5; i++) addSphere(g, 0.012, MAT.cream, rand(-0.12, 0.12), 0.38, rand(-0.1, 0.1), 5, { cast: false });
  } else if (dishId === 'pizza') {
    addCyl(g, 0.29, 0.3, 0.05, 18, makeMat('#d7a65c'), 0, 0.09, 0);
    addCyl(g, 0.25, 0.26, 0.02, 18, makeMat('#b9412f'), 0, 0.13, 0);
    addCyl(g, 0.24, 0.24, 0.02, 18, makeMat('#e8c45d'), 0, 0.145, 0);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      addCyl(g, 0.035, 0.035, 0.015, 8, makeMat('#a83228'), Math.cos(a) * 0.13, 0.165, Math.sin(a) * 0.13);
    }
    for (let i = 0; i < 4; i++) addSphere(g, 0.02, MAT.leaf2, rand(-0.16, 0.16), 0.17, rand(-0.16, 0.16), 5, { cast: false });
  } else if (dishId === 'salad') {
    addCyl(g, 0.3, 0.18, 0.16, 16, makeMat('#e6d9bf'), 0, 0.1, 0);
    addCyl(g, 0.27, 0.27, 0.03, 16, makeMat('#6d8b47'), 0, 0.18, 0);
    for (let i = 0; i < 9; i++) {
      const leaf = addSphere(g, rand(0.05, 0.1), i % 3 ? MAT.leaf2 : MAT.leaf3, rand(-0.17, 0.17), rand(0.2, 0.29), rand(-0.17, 0.17), 6);
      leaf.scale.set(1.4, 0.55, 1.1);
    }
    addSphere(g, 0.04, makeMat('#d64c3e'), 0.08, 0.28, 0.04, 6);
    addSphere(g, 0.035, makeMat('#f0c75e'), -0.08, 0.28, -0.03, 6);
  } else if (dishId === 'cake') {
    addCyl(g, 0.22, 0.24, 0.18, 12, makeMat('#c9854f'), 0, 0.13, 0);
    addCyl(g, 0.225, 0.225, 0.04, 12, makeMat('#f0b0a0'), 0, 0.23, 0);
    addSphere(g, 0.055, makeMat('#b53b34'), 0, 0.28, 0, 7);
    addBox(g, 0.02, 0.08, 0.02, MAT.leaf3, 0, 0.32, 0, 0, { cast: false });
    addSphere(g, 0.03, MAT.leaf2, 0.03, 0.33, 0, 5, { cast: false });
  } else if (dishId === 'drink') {
    addCyl(g, 0.16, 0.13, 0.34, 14, MAT.glass, 0, 0.22, 0, { cast: false });
    addCyl(g, 0.14, 0.12, 0.26, 14, makeMat('#e8c85a', { roughness: 0.3, transparent: true, opacity: 0.85 }), 0, 0.21, 0, { cast: false });
    addCyl(g, 0.018, 0.018, 0.42, 5, makeMat('#d96a5a'), 0.04, 0.35, 0, { cast: false }).rotation.z = -0.16;
    addCyl(g, 0.09, 0.09, 0.025, 12, makeMat('#f2d76a'), -0.14, 0.37, 0, { cast: false }).rotation.z = Math.PI / 2;
    addSphere(g, 0.045, MAT.leaf2, -0.02, 0.39, 0.06, 6, { cast: false });
  } else if (dishId === 'sundae') {
    addCyl(g, 0.17, 0.12, 0.3, 12, MAT.glass, 0, 0.2, 0, { cast: false });
    addSphere(g, 0.14, makeMat('#f0d9b5'), 0, 0.34, 0, 10).scale.set(1, 0.72, 1);
    addSphere(g, 0.11, makeMat('#8c5638'), 0, 0.43, 0, 10).scale.set(1, 0.7, 1);
    addSphere(g, 0.075, makeMat('#f1c75b'), 0.06, 0.49, 0.02, 8).scale.set(1, 0.7, 1);
    addSphere(g, 0.045, makeMat('#b53b34'), 0.04, 0.55, 0.03, 7);
    addCyl(g, 0.012, 0.012, 0.16, 5, MAT.leaf3, 0.04, 0.63, 0.03);
    addBox(g, 0.05, 0.015, 0.18, makeMat('#8a512f'), 0, 0.54, -0.02, 0.4, { cast: false });
  } else if (dishId === 'steak') {
    addCyl(g, 0.3, 0.3, 0.05, 18, makeMat('#3f2a1c'), 0, 0.11, 0);
    const steak = addSphere(g, 0.2, makeMat('#7d3b2c'), 0, 0.19, 0, 10);
    steak.scale.set(1.35, 0.5, 1.0);
    for (let i = 0; i < 3; i++) {
      addBox(g, 0.34, 0.015, 0.03, makeMat('#4a2418'), 0, 0.235, -0.06 + i * 0.06, 0, { cast: false });
    }
    addSphere(g, 0.03, MAT.leaf2, 0.16, 0.23, 0.1, 5, { cast: false });
    addSphere(g, 0.025, makeMat('#d9b24a'), -0.14, 0.22, 0.08, 5, { cast: false });
  } else if (dishId === 'lasagna') {
    addBox(g, 0.42, 0.06, 0.3, makeMat('#d9c79b'), 0, 0.1, 0);
    addBox(g, 0.4, 0.04, 0.28, makeMat('#b9412f'), 0, 0.15, 0);
    addBox(g, 0.4, 0.04, 0.28, makeMat('#e8d5a8'), 0, 0.19, 0);
    addBox(g, 0.4, 0.04, 0.28, makeMat('#b9412f'), 0, 0.23, 0);
    addBox(g, 0.42, 0.05, 0.3, makeMat('#e9b96b'), 0, 0.27, 0);
    for (let i = 0; i < 4; i++) {
      addBox(g, 0.05, 0.02, 0.05, makeMat('#8a512f'), rand(-0.15, 0.15), 0.3, rand(-0.1, 0.1), 0, { cast: false });
    }
    addSphere(g, 0.025, MAT.leaf2, 0.05, 0.31, 0.02, 5, { cast: false });
  } else if (dishId === 'wrap') {
    const wrap = addCyl(g, 0.12, 0.12, 0.42, 12, makeMat('#e8cfa0'), 0, 0.2, 0, { cast: false });
    wrap.rotation.z = Math.PI / 2;
    wrap.rotation.y = 0.4;
    addSphere(g, 0.08, makeMat('#6d8b47'), 0.2, 0.2, 0.05, 6, { cast: false });
    addSphere(g, 0.07, makeMat('#d64c3e'), -0.2, 0.2, -0.03, 6, { cast: false });
    addBox(g, 0.05, 0.02, 0.16, makeMat('#f2e6c8'), 0, 0.27, 0.03, 0.5, { cast: false });
  } else if (dishId === 'cappuccino') {
    addCyl(g, 0.2, 0.2, 0.02, 16, MAT.cream, 0, 0.07, 0, { cast: false });
    addCyl(g, 0.14, 0.11, 0.2, 14, MAT.cream, 0, 0.17, 0);
    addCyl(g, 0.125, 0.125, 0.02, 14, makeMat('#6b4226'), 0, 0.26, 0, { cast: false });
    addSphere(g, 0.1, makeMat('#f5ead6'), 0, 0.28, 0, 10).scale.set(1, 0.5, 1);
    addCyl(g, 0.1, 0.1, 0.012, 12, makeMat('#c9a06a'), 0, 0.3, 0, { cast: false });
    const handle = addMesh(g, new THREE.TorusGeometry(0.07, 0.02, 6, 12, Math.PI * 1.3), MAT.cream, 0.16, 0.18, 0, 0, { rotZ: -Math.PI / 2 });
    handle.castShadow = false;
  } else if (dishId === 'smoothie') {
    addCyl(g, 0.13, 0.11, 0.4, 14, MAT.glass, 0, 0.24, 0, { cast: false });
    addCyl(g, 0.115, 0.1, 0.3, 14, makeMat('#f08a6a', { roughness: 0.3, transparent: true, opacity: 0.9 }), 0, 0.22, 0, { cast: false });
    addCyl(g, 0.02, 0.02, 0.34, 5, makeMat('#e8c85a'), 0.06, 0.44, 0, { cast: false }).rotation.z = -0.2;
    addCyl(g, 0.07, 0.07, 0.02, 12, makeMat('#f2c14e'), -0.12, 0.42, 0, { cast: false }).rotation.z = Math.PI / 2;
    addSphere(g, 0.03, makeMat('#d64c3e'), 0.02, 0.4, 0.08, 5, { cast: false });
  } else if (dishId === 'brownie') {
    addBox(g, 0.28, 0.16, 0.26, makeMat('#4a2c1e'), 0, 0.14, 0, 0.2);
    addBox(g, 0.3, 0.03, 0.28, makeMat('#5e3b24'), 0, 0.23, 0, 0.2, { cast: false });
    addSphere(g, 0.11, makeMat('#f5ead6'), 0.02, 0.3, -0.02, 10).scale.set(1, 0.8, 1);
    addSphere(g, 0.07, makeMat('#8c5638'), 0.02, 0.36, -0.02, 8).scale.set(1, 0.7, 1);
    addBox(g, 0.06, 0.012, 0.16, makeMat('#3a1f14'), 0.1, 0.27, 0.06, 0.6, { cast: false });
  } else if (dishId === 'chicken') {
    const chicken = addSphere(g, 0.19, makeMat('#c9823e'), 0, 0.18, 0, 10);
    chicken.scale.set(1.35, 0.45, 1);
    for (let i = 0; i < 3; i++) addBox(g, 0.25, 0.018, 0.025, makeMat('#65351f'), -0.06 + i * 0.06, 0.24, 0.02, i * 0.3, { cast: false });
    addSphere(g, 0.025, MAT.leaf2, 0.17, 0.22, 0.11, 5, { cast: false });
  } else if (dishId === 'ribs') {
    addCyl(g, 0.3, 0.3, 0.05, 16, makeMat('#4a2c1e'), 0, 0.09, 0);
    for (let i = 0; i < 5; i++) {
      const rib = addBox(g, 0.32, 0.07, 0.035, makeMat('#7d3324'), 0, 0.16, -0.11 + i * 0.055, i * 0.18);
      rib.rotation.y = -0.12 + i * 0.06;
    }
    addBox(g, 0.38, 0.018, 0.12, makeMat('#a94a2c'), 0, 0.21, 0, 0.1, { cast: false });
  } else if (dishId === 'risotto') {
    addCyl(g, 0.3, 0.18, 0.16, 16, makeMat('#e6d9bf'), 0, 0.1, 0);
    for (let i = 0; i < 12; i++) addSphere(g, 0.04, makeMat(i % 3 ? '#dccd9a' : '#8f744f'), rand(-0.16, 0.16), rand(0.18, 0.25), rand(-0.16, 0.16), 6, { cast: false });
    addSphere(g, 0.055, makeMat('#8b6042'), 0.1, 0.27, 0.04, 7);
  } else if (dishId === 'gnocchi') {
    addCyl(g, 0.3, 0.18, 0.16, 16, makeMat('#e6d9bf'), 0, 0.1, 0);
    for (let i = 0; i < 8; i++) addSphere(g, 0.055, makeMat('#dfc38d'), rand(-0.16, 0.16), 0.22, rand(-0.16, 0.16), 7).scale.set(1, 0.7, 1);
    for (let i = 0; i < 5; i++) addSphere(g, 0.022, MAT.leaf3, rand(-0.18, 0.18), 0.27, rand(-0.12, 0.12), 5, { cast: false });
  } else if (dishId === 'ceviche') {
    addCyl(g, 0.3, 0.18, 0.16, 16, makeMat('#dff0ee'), 0, 0.1, 0);
    for (let i = 0; i < 7; i++) addBox(g, 0.09, 0.025, 0.07, makeMat(i % 2 ? '#f2eee1' : '#ef9b91'), rand(-0.16, 0.16), 0.21, rand(-0.13, 0.13), i * 0.25, { cast: false });
    addCyl(g, 0.06, 0.06, 0.012, 12, makeMat('#efcf55'), -0.15, 0.24, -0.12, { cast: false }).rotation.z = Math.PI / 2;
  } else if (dishId === 'mojito') {
    addCyl(g, 0.16, 0.12, 0.36, 14, MAT.glass, 0, 0.22, 0, { cast: false });
    addCyl(g, 0.14, 0.11, 0.27, 14, makeMat('#a2d99b', { transparent: true, opacity: 0.75 }), 0, 0.21, 0, { cast: false });
    for (let i = 0; i < 3; i++) addCyl(g, 0.055, 0.055, 0.018, 12, makeMat('#c9e6cf'), rand(-0.08, 0.08), 0.34, rand(-0.06, 0.06), { cast: false });
    addSphere(g, 0.045, MAT.leaf3, 0.08, 0.39, 0.02, 6, { cast: false });
  } else if (dishId === 'tea') {
    addCyl(g, 0.15, 0.12, 0.34, 14, MAT.glass, 0, 0.21, 0, { cast: false });
    addCyl(g, 0.13, 0.11, 0.25, 14, makeMat('#b77a3e', { transparent: true, opacity: 0.82 }), 0, 0.2, 0, { cast: false });
    addCyl(g, 0.018, 0.018, 0.42, 5, makeMat('#d8c4a1'), 0.06, 0.36, 0, { cast: false }).rotation.z = -0.2;
    addCyl(g, 0.07, 0.07, 0.018, 12, makeMat('#efcf55'), -0.12, 0.36, 0, { cast: false }).rotation.z = Math.PI / 2;
  } else if (dishId === 'latte') {
    addCyl(g, 0.19, 0.19, 0.025, 16, MAT.cream, 0, 0.07, 0, { cast: false });
    addCyl(g, 0.13, 0.11, 0.21, 14, MAT.cream, 0, 0.16, 0);
    addCyl(g, 0.115, 0.115, 0.02, 14, makeMat('#b87a4a'), 0, 0.27, 0, { cast: false });
    addMesh(g, new THREE.TorusGeometry(0.07, 0.018, 6, 12, Math.PI * 1.3), MAT.cream, 0.15, 0.17, 0, 0, { rotZ: -Math.PI / 2 }).castShadow = false;
  } else if (dishId === 'tiramisu') {
    addBox(g, 0.36, 0.06, 0.28, makeMat('#d8c29b'), 0, 0.1, 0);
    addBox(g, 0.34, 0.05, 0.26, makeMat('#5d4030'), 0, 0.15, 0);
    addBox(g, 0.34, 0.05, 0.26, MAT.cream, 0, 0.2, 0);
    addBox(g, 0.36, 0.035, 0.28, makeMat('#c39a72'), 0, 0.24, 0);
    for (let i = 0; i < 5; i++) addBox(g, 0.025, 0.02, 0.025, makeMat('#4a2c1e'), rand(-0.14, 0.14), 0.27, rand(-0.1, 0.1), 0, { cast: false });
  } else if (dishId === 'acai') {
    addCyl(g, 0.28, 0.18, 0.16, 16, makeMat('#d8cbb7'), 0, 0.1, 0);
    addCyl(g, 0.25, 0.25, 0.08, 16, makeMat('#55406f'), 0, 0.2, 0);
    for (let i = 0; i < 5; i++) {
      const berry = addSphere(g, 0.055, makeMat(i % 2 ? '#6b3d91' : '#4d2b69'), -0.12 + i * 0.06, 0.27, rand(-0.07, 0.07), 7);
      berry.scale.set(1, 0.65, 1);
    }
    addBox(g, 0.08, 0.012, 0.16, makeMat('#e8bd55'), 0.08, 0.29, -0.04, 0.3, { cast: false });
  } else if (dishId === 'ramen') {
    addCyl(g, 0.27, 0.21, 0.16, 16, makeMat('#b63b2f'), 0, 0.1, 0);
    addCyl(g, 0.25, 0.25, 0.03, 16, makeMat('#e0b25f'), 0, 0.17, 0, { cast: false });
    for (let i = 0; i < 7; i++) {
      addBox(g, 0.15, 0.012, 0.012, makeMat('#f2d99a'), rand(-0.15, 0.15), 0.19, rand(-0.12, 0.12), rand(0, 1.5), { cast: false });
    }
    addSphere(g, 0.075, MAT.cream, 0.09, 0.2, 0.02, 8).scale.set(1, 0.7, 1);
    addSphere(g, 0.038, makeMat('#e8a33d'), 0.09, 0.225, 0.02, 7).scale.set(1, 0.5, 1);
    addBox(g, 0.16, 0.17, 0.012, makeMat('#2f4034'), -0.1, 0.25, 0.03, 0.4, { cast: false });
    for (let i = 0; i < 4; i++) addCyl(g, 0.018, 0.018, 0.012, 8, makeMat('#6f9a56'), rand(-0.13, 0.13), 0.21, rand(-0.1, 0.1), { cast: false });
    for (let i = 0; i < 2; i++) {
      addCyl(g, 0.008, 0.008, 0.42, 5, MAT.woodDark, 0.06 + i * 0.03, 0.24, 0.13, { cast: false }).rotation.x = Math.PI / 2.6;
    }
  } else if (dishId === 'sushi') {
    for (let i = 0; i < 3; i++) {
      const x = -0.14 + i * 0.14;
      addBox(g, 0.13, 0.055, 0.095, makeMat('#f4efe2'), x, 0.13, 0);
      addBox(g, 0.14, 0.03, 0.105, makeMat(i % 2 ? '#e8836a' : '#ef9b6a'), x, 0.175, 0);
      addBox(g, 0.025, 0.012, 0.105, makeMat('#2f4034'), x, 0.193, 0, 0, { cast: false });
    }
    addCyl(g, 0.055, 0.07, 0.03, 10, makeMat('#3a2a1e'), 0.19, 0.09, 0.13);
    addBox(g, 0.03, 0.025, 0.03, MAT.leaf2, 0.13, 0.13, 0.06, 0.4, { cast: false });
  } else if (dishId === 'yakitori') {
    for (let i = 0; i < 2; i++) {
      const skewer = addCyl(g, 0.008, 0.008, 0.44, 4, MAT.woodDark, -0.07 + i * 0.14, 0.15, 0, { cast: false });
      skewer.rotation.x = Math.PI / 2;
      for (let j = 0; j < 3; j++) {
        addBox(g, 0.085, 0.06, 0.085, makeMat(j % 2 ? '#a9552c' : '#c47a3a'), -0.07 + i * 0.14, 0.16, -0.11 + j * 0.105, 0.3, { cast: false });
      }
    }
    addSphere(g, 0.03, MAT.leaf2, 0.16, 0.14, -0.1, 5, { cast: false });
  } else if (dishId === 'onigiri') {
    for (let i = 0; i < 2; i++) {
      const x = -0.1 + i * 0.2;
      const rice = addSphere(g, 0.115, makeMat('#f6f1e3'), x, 0.16, 0, 3);
      rice.scale.set(1, 0.9, 0.55);
      rice.rotation.y = 0.5;
      addBox(g, 0.1, 0.08, 0.03, makeMat('#2f3d33'), x, 0.11, 0.06, 0, { cast: false });
    }
    addCyl(g, 0.05, 0.06, 0.02, 8, MAT.black, 0.2, 0.09, 0.11);
  } else if (dishId === 'tempura') {
    addCyl(g, 0.3, 0.18, 0.14, 16, makeMat('#e6d9bf'), 0, 0.09, 0);
    for (let i = 0; i < 3; i++) {
      const prawn = addSphere(g, 0.075, makeMat(i % 2 ? '#e8b45a' : '#d99f44'), -0.12 + i * 0.12, 0.2, 0.01, 8);
      prawn.scale.set(1.7, 0.75, 0.9);
      addCyl(g, 0.012, 0.012, 0.08, 5, makeMat('#e8836a'), -0.22 + i * 0.12, 0.2, 0.01, { cast: false }).rotation.z = Math.PI / 2;
    }
    addSphere(g, 0.028, MAT.leaf3, 0.16, 0.18, -0.1, 5, { cast: false });
  } else if (dishId === 'matcha') {
    addCyl(g, 0.19, 0.19, 0.025, 16, MAT.cream, 0, 0.07, 0, { cast: false });
    addCyl(g, 0.13, 0.11, 0.21, 14, MAT.cream, 0, 0.16, 0);
    addCyl(g, 0.115, 0.115, 0.02, 14, makeMat('#8aa85a'), 0, 0.27, 0, { cast: false });
    addSphere(g, 0.08, makeMat('#d8e8bd'), 0, 0.29, 0, 10).scale.set(1, 0.45, 1);
    addMesh(g, new THREE.TorusGeometry(0.07, 0.018, 6, 12, Math.PI * 1.3), MAT.cream, 0.15, 0.17, 0, 0, { rotZ: -Math.PI / 2 }).castShadow = false;
  } else if (dishId === 'mochi') {
    for (let i = 0; i < 3; i++) {
      const mochi = addSphere(g, 0.085, makeMat(['#f4e6e4', '#e8f0d8', '#f6e7c8'][i]), -0.12 + i * 0.12, 0.16, (i % 2) * 0.05 - 0.02, 8);
      mochi.scale.set(1, 0.72, 1);
      addSphere(g, 0.018, makeMat(['#d96a7a', '#8aa85a', '#e8bd55'][i]), -0.12 + i * 0.12, 0.225, (i % 2) * 0.05 - 0.02, 5, { cast: false });
    }
  } else if (dishId === 'sake') {
    addCyl(g, 0.055, 0.085, 0.24, 10, makeMat('#e8e6da'), 0.09, 0.19, 0);
    addCyl(g, 0.025, 0.045, 0.08, 8, makeMat('#e8e6da'), 0.09, 0.35, 0);
    addCyl(g, 0.03, 0.03, 0.022, 8, makeMat('#c8432f'), 0.09, 0.4, 0, { cast: false });
    addCyl(g, 0.075, 0.055, 0.055, 10, makeMat('#f2efe4'), -0.12, 0.115, 0);
    addCyl(g, 0.065, 0.055, 0.012, 10, makeMat('#e9e3cc'), -0.12, 0.145, 0, { cast: false });
  } else if (dishId === 'wagyu') {
    addCyl(g, 0.3, 0.3, 0.045, 18, makeMat('#2f2b28'), 0, 0.1, 0);
    const beef = addSphere(g, 0.19, makeMat('#7a3226'), 0, 0.18, 0, 10);
    beef.scale.set(1.3, 0.45, 0.95);
    for (let i = 0; i < 4; i++) addBox(g, 0.3, 0.016, 0.022, makeMat('#4a1f16'), 0, 0.225, -0.09 + i * 0.06, 0.4, { cast: false });
    addSphere(g, 0.03, MAT.leaf2, 0.15, 0.21, 0.1, 5, { cast: false });
    for (let i = 0; i < 5; i++) addSphere(g, 0.008, MAT.cream, rand(-0.12, 0.12), 0.235, rand(-0.08, 0.08), 4, { cast: false });
  } else if (dishId === 'croissant') {
    const pastry = addMesh(g, new THREE.TorusGeometry(0.15, 0.055, 6, 12, Math.PI * 1.25), makeMat('#d99a4e'), 0, 0.13, 0, 0.5, { rotX: -Math.PI / 2 });
    pastry.scale.set(1, 1, 0.65);
    for (let i = 0; i < 3; i++) addSphere(g, 0.03, makeMat('#e8b45a'), -0.1 + i * 0.1, 0.15, 0.03, 6, { cast: false });
    addCyl(g, 0.05, 0.06, 0.018, 10, makeMat('#f2e6c8'), 0.19, 0.09, 0.12, { cast: false });
  } else if (dishId === 'croque') {
    addBox(g, 0.34, 0.05, 0.23, makeMat('#d9a45e'), 0, 0.13, 0, 0.2);
    addBox(g, 0.32, 0.025, 0.21, makeMat('#e8c78a'), 0, 0.17, 0, 0.2, { cast: false });
    addBox(g, 0.3, 0.035, 0.19, makeMat('#c26a58'), 0, 0.195, 0, 0.2, { cast: false });
    addBox(g, 0.33, 0.045, 0.22, makeMat('#d9a45e'), 0, 0.23, 0, 0.2);
    addSphere(g, 0.1, makeMat('#f4d98a'), 0.02, 0.28, 0, 10).scale.set(1.2, 0.35, 0.9);
    addBox(g, 0.04, 0.012, 0.12, MAT.leaf2, -0.13, 0.27, 0.06, 0.5, { cast: false });
  } else if (dishId === 'quiche') {
    addCyl(g, 0.27, 0.23, 0.11, 18, makeMat('#c98f56'), 0, 0.115, 0);
    addCyl(g, 0.25, 0.25, 0.035, 18, makeMat('#e8c45d'), 0, 0.18, 0, { cast: false });
    addCyl(g, 0.22, 0.22, 0.018, 18, makeMat('#f2d99a'), 0, 0.2, 0, { cast: false });
    for (let i = 0; i < 6; i++) addBox(g, 0.05, 0.015, 0.035, makeMat(i % 2 ? '#b96a4a' : '#6f9a56'), rand(-0.14, 0.14), 0.21, rand(-0.12, 0.12), i, { cast: false });
  } else if (dishId === 'ratatouille') {
    addCyl(g, 0.29, 0.2, 0.1, 18, makeMat('#f2efe4'), 0, 0.1, 0);
    const veg = ['#b9412f', '#6f9a56', '#55406f', '#e8a33d', '#b9412f', '#6f9a56'];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      addCyl(g, 0.055, 0.055, 0.035, 10, makeMat(veg[i % veg.length]), Math.cos(a) * 0.13, 0.18, Math.sin(a) * 0.13)
        .rotation.z = Math.PI / 2;
    }
    addCyl(g, 0.06, 0.06, 0.04, 10, makeMat('#8f3b2e'), 0, 0.19, 0);
    addSphere(g, 0.022, MAT.leaf3, 0.12, 0.16, -0.09, 5, { cast: false });
  } else if (dishId === 'steakFrites') {
    const steak = addSphere(g, 0.18, makeMat('#7d3b2c'), -0.07, 0.18, 0, 10);
    steak.scale.set(1.15, 0.45, 0.95);
    addBox(g, 0.28, 0.013, 0.02, makeMat('#4a2418'), -0.07, 0.215, 0.01, 0.5, { cast: false });
    for (let i = 0; i < 7; i++) {
      addBox(g, 0.026, 0.026, 0.16, makeMat('#e8bd55'), 0.13 + (i % 2) * 0.03, 0.12 + Math.floor(i / 2) * 0.027, -0.06 + i * 0.015, i * 0.4, { cast: false });
    }
    addSphere(g, 0.028, MAT.leaf2, -0.16, 0.22, 0.1, 5, { cast: false });
  } else if (dishId === 'cremeBrulee') {
    addCyl(g, 0.2, 0.14, 0.11, 14, makeMat('#f2efe4'), 0, 0.11, 0);
    addCyl(g, 0.175, 0.175, 0.025, 14, makeMat('#e8c45d'), 0, 0.18, 0, { cast: false });
    addCyl(g, 0.165, 0.165, 0.015, 14, makeMat('#b06a32'), 0, 0.2, 0, { cast: false });
    addSphere(g, 0.022, makeMat('#8f3b2e'), 0.05, 0.21, 0.02, 5, { cast: false });
    addBox(g, 0.02, 0.1, 0.02, MAT.leaf3, -0.1, 0.24, 0.03, 0, { cast: false });
  } else if (dishId === 'macarons') {
    const colors = ['#e89aa8', '#a8c8e8', '#f2d98a'];
    for (let i = 0; i < 3; i++) {
      const x = -0.12 + i * 0.12;
      addCyl(g, 0.065, 0.065, 0.018, 12, makeMat(colors[i]), x, 0.12, 0, { cast: false });
      addCyl(g, 0.055, 0.055, 0.014, 12, makeMat('#f6f1e3'), x, 0.14, 0, { cast: false });
      addCyl(g, 0.065, 0.065, 0.018, 12, makeMat(colors[i]), x, 0.16, 0, { cast: false });
    }
    addBox(g, 0.02, 0.01, 0.14, MAT.leaf3, 0.17, 0.1, 0.05, 0.5, { cast: false });
  } else if (dishId === 'vinRouge') {
    addCyl(g, 0.085, 0.085, 0.012, 12, MAT.glass, 0, 0.075, 0, { cast: false });
    addCyl(g, 0.014, 0.014, 0.14, 6, MAT.glass, 0, 0.15, 0, { cast: false });
    addCyl(g, 0.105, 0.06, 0.14, 12, MAT.glass, 0, 0.27, 0, { cast: false });
    addCyl(g, 0.09, 0.055, 0.09, 12, makeMat('#7d1f2e', { transparent: true, opacity: 0.9 }), 0, 0.25, 0, { cast: false });
    addCyl(g, 0.03, 0.03, 0.045, 6, makeMat('#d8b36b'), 0.16, 0.12, 0.06, { cast: false }).rotation.z = 0.5;
  } else if (dishId === 'cafeAuLait') {
    addCyl(g, 0.2, 0.2, 0.02, 16, MAT.cream, 0, 0.07, 0, { cast: false });
    addCyl(g, 0.14, 0.11, 0.18, 14, makeMat('#efe6d8'), 0, 0.15, 0);
    addCyl(g, 0.125, 0.125, 0.018, 14, makeMat('#c49a6a'), 0, 0.25, 0, { cast: false });
    addSphere(g, 0.08, makeMat('#f6efe0'), 0.02, 0.27, 0, 10).scale.set(1.2, 0.35, 0.8);
    addMesh(g, new THREE.TorusGeometry(0.07, 0.018, 6, 12, Math.PI * 1.3), makeMat('#efe6d8'), 0.16, 0.16, 0, 0, { rotZ: -Math.PI / 2 }).castShadow = false;
  } else if (dishId === 'katsuCurry') {
    addCyl(g, 0.3, 0.25, 0.08, 18, MAT.cream, 0, 0.11, 0);
    addCyl(g, 0.21, 0.21, 0.06, 16, makeMat('#f6f1e3'), -0.09, 0.15, 0, { cast: false });
    addCyl(g, 0.19, 0.19, 0.035, 16, makeMat('#a95e2a'), 0.1, 0.145, 0.02, { cast: false });
    for (let i = 0; i < 4; i++) {
      addBox(g, 0.115, 0.06, 0.14, makeMat('#c9823e'), 0.08, 0.185, -0.09 + i * 0.06, 0.3, { cast: false });
      addBox(g, 0.12, 0.012, 0.145, makeMat('#e8bd7a'), 0.08, 0.217, -0.09 + i * 0.06, 0.3, { cast: false });
    }
    addSphere(g, 0.024, makeMat('#6f9a56'), -0.17, 0.19, -0.12, 5, { cast: false });
    addBox(g, 0.07, 0.015, 0.05, makeMat('#b9412f'), 0.15, 0.2, 0.15, 0.4, { cast: false });
  } else if (dishId === 'gyoza') {
    for (let i = 0; i < 4; i++) {
      const x = -0.17 + i * 0.11;
      const z = (i % 2) * 0.09 - 0.045;
      const dumpling = addSphere(g, 0.085, makeMat(i % 2 ? '#e8c78a' : '#e0b878'), x, 0.15, z, 8, { cast: false });
      dumpling.scale.set(1.34, 0.56, 0.88);
      dumpling.rotation.y = -0.35 + i * 0.2;
      for (let p = 0; p < 3; p++) {
        addBox(g, 0.05, 0.014, 0.025, makeMat('#c98f56'), x + (p - 1) * 0.045, 0.2, z - 0.02, -0.35 + i * 0.2, { cast: false });
      }
    }
    addCyl(g, 0.055, 0.07, 0.025, 10, makeMat('#3f2a1c'), 0.2, 0.09, 0.15, { cast: false });
    addCyl(g, 0.045, 0.05, 0.01, 10, makeMat('#8f3b2e'), 0.2, 0.105, 0.15, { cast: false });
  } else if (dishId === 'udon') {
    addCyl(g, 0.25, 0.18, 0.17, 16, makeMat('#2f3d4a'), 0, 0.1, 0);
    addCyl(g, 0.23, 0.23, 0.025, 16, makeMat('#d9b36b'), 0, 0.18, 0, { cast: false });
    for (let i = 0; i < 6; i++) {
      const noodle = addCyl(g, 0.012, 0.012, 0.27, 5, makeMat('#f2e6c8'), -0.12 + (i % 3) * 0.1, 0.2, -0.06 + Math.floor(i / 3) * 0.1, { cast: false });
      noodle.rotation.z = Math.PI / 2;
      noodle.rotation.y = 0.25 + i * 0.3;
    }
    addSphere(g, 0.065, MAT.cream, 0.08, 0.21, 0.02, 8, { cast: false }).scale.set(1, 0.65, 1);
    addSphere(g, 0.03, makeMat('#e8a33d'), 0.08, 0.23, 0.02, 6, { cast: false }).scale.set(1, 0.5, 1);
    for (let i = 0; i < 4; i++) addCyl(g, 0.014, 0.014, 0.012, 8, makeMat('#6f9a56'), rand(-0.14, 0.14), 0.21, rand(-0.12, 0.12), { cast: false });
    addBox(g, 0.03, 0.13, 0.03, makeMat('#e8836a'), -0.14, 0.24, 0.06, 0.5, { cast: false });
  } else if (dishId === 'okonomiyaki') {
    addCyl(g, 0.25, 0.25, 0.08, 16, makeMat('#a96632'), 0, 0.14, 0);
    addCyl(g, 0.24, 0.24, 0.024, 16, makeMat('#7d3324'), 0, 0.19, 0, { cast: false });
    for (let i = 0; i < 5; i++) {
      addBox(g, 0.24, 0.008, 0.022, MAT.cream, 0, 0.207, -0.12 + i * 0.06, i % 2 ? 0.45 : -0.45, { cast: false });
    }
    for (let i = 0; i < 5; i++) addBox(g, 0.03, 0.01, 0.03, makeMat('#6f9a56'), rand(-0.14, 0.14), 0.215, rand(-0.14, 0.14), i, { cast: false });
    for (let i = 0; i < 4; i++) addBox(g, 0.06, 0.008, 0.04, makeMat('#e8cfa0'), rand(-0.13, 0.13), 0.226, rand(-0.12, 0.12), i * 0.4, { cast: false });
  } else if (dishId === 'takoyaki') {
    addBox(g, 0.52, 0.05, 0.26, makeMat('#2f2b28'), 0, 0.1, 0);
    for (let i = 0; i < 5; i++) {
      const x = -0.18 + (i % 3) * 0.16;
      const z = i < 3 ? -0.055 : 0.055;
      addSphere(g, 0.058, makeMat(i % 2 ? '#b06a32' : '#c9823e'), x, 0.16, z, 8, { cast: false }).scale.set(1, 0.9, 1);
      addBox(g, 0.07, 0.008, 0.012, makeMat('#4a2418'), x, 0.2, z, i * 0.6, { cast: false });
      addBox(g, 0.06, 0.007, 0.01, MAT.cream, x, 0.21, z, -i * 0.5, { cast: false });
    }
    for (let i = 0; i < 4; i++) addBox(g, 0.012, 0.012, 0.015, makeMat('#6f9a56'), rand(-0.2, 0.2), 0.215, rand(-0.08, 0.08), { cast: false });
  } else if (dishId === 'dorayaki') {
    addCyl(g, 0.175, 0.175, 0.045, 16, makeMat('#d99a4e'), 0, 0.12, 0);
    addCyl(g, 0.158, 0.158, 0.04, 16, makeMat('#6b2f2a'), 0, 0.16, 0, { cast: false });
    addCyl(g, 0.175, 0.175, 0.045, 16, makeMat('#d99a4e'), 0, 0.2, 0);
    addCyl(g, 0.045, 0.045, 0.008, 10, makeMat('#b06a32'), 0, 0.225, 0, { cast: false });
    addSphere(g, 0.018, MAT.leaf2, 0.13, 0.11, 0.06, 5, { cast: false });
  } else if (dishId === 'soupeOignon') {
    addCyl(g, 0.26, 0.19, 0.16, 16, makeMat('#e6d9bf'), 0, 0.1, 0);
    addCyl(g, 0.235, 0.235, 0.025, 16, makeMat('#8f5a2e'), 0, 0.18, 0, { cast: false });
    addBox(g, 0.3, 0.055, 0.25, makeMat('#d9a45e'), 0, 0.205, 0, 0.2);
    addSphere(g, 0.15, makeMat('#e8c45d'), 0.01, 0.24, 0.01, 10, { cast: false }).scale.set(1.25, 0.32, 0.95);
    for (let i = 0; i < 3; i++) addBox(g, 0.02, 0.09, 0.02, MAT.leaf3, rand(-0.1, 0.1), 0.28, rand(-0.08, 0.08), i, { cast: false });
  } else if (dishId === 'boeufBourguignon') {
    addCyl(g, 0.28, 0.2, 0.17, 16, makeMat('#3f2a1c'), 0, 0.1, 0);
    addCyl(g, 0.25, 0.25, 0.028, 16, makeMat('#5e2a1e'), 0, 0.185, 0, { cast: false });
    for (let i = 0; i < 5; i++) addSphere(g, 0.065, makeMat('#6b2f24'), rand(-0.15, 0.15), 0.21, rand(-0.14, 0.14), 7).scale.set(1.2, 0.65, 1);
    for (let i = 0; i < 3; i++) {
      const carrot = addCyl(g, 0.025, 0.03, 0.14, 8, makeMat('#d9762e'), -0.12 + i * 0.12, 0.23, 0.1, { cast: false });
      carrot.rotation.z = Math.PI / 2.4;
      carrot.rotation.y = i * 0.6;
    }
    for (let i = 0; i < 4; i++) addSphere(g, 0.035, makeMat('#e8d5a8'), rand(-0.17, 0.17), 0.23, rand(-0.12, 0.12), 6, { cast: false });
    addSphere(g, 0.02, MAT.leaf3, 0.13, 0.245, -0.08, 5, { cast: false });
  } else if (dishId === 'confitCanard') {
    addCyl(g, 0.3, 0.3, 0.045, 18, makeMat('#3f2a1c'), 0, 0.1, 0);
    const duck = addSphere(g, 0.18, makeMat('#9a4a2a'), -0.04, 0.18, 0, 10);
    duck.scale.set(1.4, 0.5, 0.95);
    addCyl(g, 0.035, 0.045, 0.18, 7, makeMat('#e8d5a8'), 0.19, 0.16, 0.04, { cast: false }).rotation.z = -1.0;
    addSphere(g, 0.04, makeMat('#e8d5a8'), 0.26, 0.23, 0.04, 6, { cast: false });
    for (let i = 0; i < 5; i++) addSphere(g, 0.05, makeMat('#d9b36b'), rand(-0.18, 0.14), 0.15, rand(-0.14, 0.14), 6, { cast: false }).scale.set(1, 0.8, 1);
    for (let i = 0; i < 3; i++) addBox(g, 0.14, 0.012, 0.022, makeMat('#5a2418'), -0.05, 0.225, -0.07 + i * 0.07, 0.5, { cast: false });
    addSphere(g, 0.025, MAT.leaf2, 0.12, 0.21, -0.12, 5, { cast: false });
  } else if (dishId === 'saladeNicoise') {
    addCyl(g, 0.3, 0.2, 0.14, 16, makeMat('#dff0ee'), 0, 0.1, 0);
    for (let i = 0; i < 8; i++) {
      const leaf = addSphere(g, rand(0.055, 0.09), i % 3 ? MAT.leaf2 : MAT.leaf3, rand(-0.17, 0.17), rand(0.18, 0.25), rand(-0.16, 0.16), 6, { cast: false });
      leaf.scale.set(1.3, 0.5, 1);
    }
    for (let i = 0; i < 4; i++) addBox(g, 0.08, 0.04, 0.07, makeMat('#e8b09a'), rand(-0.15, 0.15), 0.23, rand(-0.12, 0.12), i, { cast: false });
    for (let i = 0; i < 2; i++) {
      addCyl(g, 0.06, 0.06, 0.025, 12, MAT.cream, -0.13 + i * 0.25, 0.23, -0.09, { cast: false });
      addCyl(g, 0.028, 0.028, 0.012, 10, makeMat('#e8bd55'), -0.13 + i * 0.25, 0.245, -0.09, { cast: false });
    }
    for (let i = 0; i < 3; i++) addSphere(g, 0.026, makeMat('#2f2b28'), rand(-0.17, 0.17), 0.25, rand(-0.1, 0.1), 5, { cast: false });
    for (let i = 0; i < 3; i++) addSphere(g, 0.04, makeMat('#c8432f'), rand(-0.16, 0.16), 0.23, rand(0.08, 0.17), 6, { cast: false });
  } else if (dishId === 'tarteTatin') {
    addCyl(g, 0.3, 0.25, 0.075, 18, makeMat('#c98f56'), 0, 0.11, 0);
    addCyl(g, 0.275, 0.275, 0.035, 18, makeMat('#b06a32'), 0, 0.165, 0, { cast: false });
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      const slice = addCyl(g, 0.065, 0.065, 0.028, 10, makeMat('#d9a45e'), Math.cos(a) * 0.13, 0.19, Math.sin(a) * 0.13);
      slice.rotation.z = 0.25;
      slice.rotation.y = a;
    }
    addSphere(g, 0.06, MAT.cream, 0, 0.24, 0, 9, { cast: false }).scale.set(1, 0.45, 1);
    addSphere(g, 0.018, makeMat('#8f3b2e'), 0.04, 0.26, 0.02, 5, { cast: false });
  } else if (dishId === 'eclair') {
    const pastry = addSphere(g, 0.09, makeMat('#d9a45e'), 0, 0.14, 0, 10);
    pastry.scale.set(2.4, 0.75, 0.9);
    addBox(g, 0.4, 0.025, 0.14, makeMat('#3f2a1c'), 0, 0.195, 0, 0.1, { cast: false });
    addCyl(g, 0.012, 0.012, 0.28, 5, makeMat('#f6f1e3'), 0, 0.18, 0.065, { cast: false }).rotation.z = Math.PI / 2;
    for (let i = 0; i < 3; i++) addSphere(g, 0.018, MAT.brass, -0.1 + i * 0.1, 0.21, 0, 5, { cast: false });
  } else {
    addCyl(g, 0.2, 0.17, 0.2, 14, MAT.cream, 0, 0.15, 0);
    addCyl(g, 0.18, 0.18, 0.02, 14, makeMat('#5a3521'), 0, 0.25, 0);
    const handle = addMesh(g, new THREE.TorusGeometry(0.09, 0.025, 6, 12, Math.PI * 1.3), MAT.cream, 0.22, 0.17, 0, 0, { rotZ: -Math.PI / 2 });
    handle.castShadow = false;
    addCyl(g, 0.34, 0.34, 0.025, 16, MAT.plate, 0, 0.03, 0);
    addCyl(g, 0.26, 0.3, 0.02, 16, MAT.plate, 0, 0.05, 0);
  }
  // Dishes come and go on the tables; excluding them from the cached shadow
  // map keeps shadows correct without repainting it every frame.
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}


export {
  addPlantMesh, addPendant, buildCounter, buildKitchenDressing, buildFloor, buildWalls,
  makeChairMesh, makeTableMesh, makeStoveMesh, makeStationMesh, makeLampMesh, makeDecorMesh,
  makePlateMesh, makeDish
};
