import * as THREE from 'three';
import { envGroup, addPointLight } from './scene.js';
import { makeMat, MAT, addBox, addCyl, addSphere, addCone, addMesh, mergeStaticByMaterial } from './mesh.js';
import { canvasTexture, noiseOnCanvas, chalkTex } from './textures.js';

/* ============================================================
   CITY BACKDROP
   The restaurant owns the central block. Streets, a plaza and a
   layered skyline sit around it so the view reads as a real city
   without spending draw calls on a whole metropolis.
   ============================================================ */
const cityPavingTex = canvasTexture(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#b4ab9b';
  ctx.fillRect(0, 0, w, h);
  const n = 4, s = w / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = 183 + ((x * 5 + y * 9) % 4) * 5;
      ctx.fillStyle = `rgb(${v},${v - 7},${v - 18})`;
      ctx.fillRect(x * s + 3, y * s + 3, s - 6, s - 6);
      ctx.fillStyle = 'rgba(255,255,255,.06)';
      ctx.fillRect(x * s + 6, y * s + 6, s - 12, 2);
    }
  }
  ctx.strokeStyle = 'rgba(86,76,62,.32)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke();
  }
  noiseOnCanvas(ctx, w, h, 1600, 0.05);
}, 10, 10);

const CITY = {
  ground: makeMat('#758577', { roughness: 1 }),
  paving: makeMat('#ffffff', { map: cityPavingTex, roughness: 1 }),
  path: makeMat('#d9cfba', { roughness: 1 }),
  sidewalk: makeMat('#c8bfab', { roughness: 1 }),
  curb: makeMat('#e1d8c7', { roughness: 1 }),
  asphalt: makeMat('#484c4e', { roughness: 1 }),
  lane: makeMat('#e6d28c', { roughness: 0.9, emissive: '#4c3b13', emissiveIntensity: 0.3 }),
  cross: makeMat('#eae3d5', { roughness: 1 }),
  facades: ['#c9a47d', '#bb8a72', '#d4c0a2', '#9aa8a4', '#b27160', '#cbb488']
    .map((c) => makeMat(c, { roughness: 0.96 })),
  base: makeMat('#8b7765', { roughness: 1 }),
  roof: makeMat('#615a52', { roughness: 1 }),
  parapet: makeMat('#b4a590', { roughness: 0.98 }),
  winWarm: makeMat('#f2cd91', { roughness: 0.4, emissive: '#ffb45e', emissiveIntensity: 0.55 }),
  winCool: makeMat('#90aeb7', { roughness: 0.28, metalness: 0.2, emissive: '#5a7f8c', emissiveIntensity: 0.16 }),
  shop: makeMat('#7db0b7', { roughness: 0.22, metalness: 0.15, emissive: '#386a70', emissiveIntensity: 0.25 }),
  awnings: ['#8d4038', '#3f6f5e', '#a8703c', '#4c5f7a'].map((c) => makeMat(c, { roughness: 0.95 })),
  tank: makeMat('#8d8070', { roughness: 0.95 }),
  concrete: makeMat('#b1a795', { roughness: 1 }),
  dumpster: makeMat('#4d6b58', { roughness: 0.9 }),
  tire: makeMat('#242322', { roughness: 0.95 }),
  cars: ['#a94b42', '#3f6f72', '#d3c3a2', '#41536b', '#c08a3e']
    .map((c) => makeMat(c, { roughness: 0.5, metalness: 0.28 }))
};
const CITY_OPTS = { cast: false, receive: false };

let citySeed = 20261202;
function cityRnd() {
  citySeed = (citySeed * 1664525 + 1013904223) % 4294967296;
  return citySeed / 4294967296;
}

function addCityFacadeWindows(parent, cx, cz, face, span, h) {
  const usable = Math.max(1.8, span - 2.8);
  const cols = Math.max(1, Math.floor(usable / 1.95));
  const gap = cols > 1 ? usable / (cols - 1) : 0;
  const startY = 4.55;
  const floors = Math.max(1, Math.floor((h - startY - 1.3) / 2.5) + 1);
  for (let f = 0; f < floors; f++) {
    const y = startY + f * 2.5;
    for (let i = 0; i < cols; i++) {
      const t = -usable / 2 + i * gap;
      const mat = cityRnd() < 0.42 ? CITY.winWarm : CITY.winCool;
      if (face === 'n') addBox(parent, 1.0, 1.32, 0.1, mat, cx + t, y, cz + 0.05, 0, CITY_OPTS);
      else if (face === 's') addBox(parent, 1.0, 1.32, 0.1, mat, cx + t, y, cz - 0.05, 0, CITY_OPTS);
      else if (face === 'e') addBox(parent, 0.1, 1.32, 1.0, mat, cx + 0.05, y, cz + t, 0, CITY_OPTS);
      else addBox(parent, 0.1, 1.32, 1.0, mat, cx - 0.05, y, cz - t, 0, CITY_OPTS);
    }
  }
}

function addCityBuilding(parent, x, z, w, d, h, face, variant) {
  const facade = CITY.facades[Math.abs(variant) % CITY.facades.length];
  addBox(parent, w, h, d, facade, x, h / 2, z, 0, CITY_OPTS);
  addBox(parent, w + 0.55, 3.7, d + 0.55, CITY.base, x, 1.85, z, 0, CITY_OPTS);
  addBox(parent, w + 0.6, 0.55, d + 0.6, CITY.parapet, x, h - 0.28, z, 0, CITY_OPTS);
  addBox(parent, w - 0.8, 0.22, d - 0.8, CITY.roof, x, h + 0.12, z, 0, CITY_OPTS);

  const awning = variant % 3 === 0;
  const aw = CITY.awnings[(variant + 1) % CITY.awnings.length];
  const sign = (face === 'n' || face === 'e') ? 1 : -1;
  if (face === 'n' || face === 's') {
    addBox(parent, w * 0.64, 1.8, 0.12, CITY.shop, x, 2.05, z + sign * (d / 2 + 0.05), 0, CITY_OPTS);
    addBox(parent, w * 0.16, 2.5, 0.14, MAT.woodDark, x + w * 0.3, 1.25, z + sign * (d / 2 + 0.08), 0, CITY_OPTS);
    if (awning) addBox(parent, w * 0.7, 0.14, 1.05, aw, x, 3.28, z + sign * (d / 2 + 0.52), 0, CITY_OPTS);
    addCityFacadeWindows(parent, x, z + sign * (d / 2), face, w, h);
  } else {
    addBox(parent, 0.12, 1.8, d * 0.64, CITY.shop, x + sign * (w / 2 + 0.05), 2.05, z, 0, CITY_OPTS);
    addBox(parent, 0.14, 2.5, d * 0.16, MAT.woodDark, x + sign * (w / 2 + 0.08), 1.25, z + d * 0.3, 0, CITY_OPTS);
    if (awning) addBox(parent, 1.05, 0.14, d * 0.7, aw, x + sign * (w / 2 + 0.52), 3.28, z, 0, CITY_OPTS);
    addCityFacadeWindows(parent, x + sign * (w / 2), z, face, d, h);
  }

  // A second facade makes the corners read as real volumes when orbiting.
  if (face === 'n' || face === 's') {
    const side = cityRnd() < 0.5 ? 'e' : 'w';
    addCityFacadeWindows(parent, x + (side === 'e' ? w / 2 : -w / 2), z, side, d, h);
  } else {
    const side = cityRnd() < 0.5 ? 'n' : 's';
    addCityFacadeWindows(parent, x, z + (side === 'n' ? d / 2 : -d / 2), side, w, h);
  }

  const roofY = h + 0.3;
  if (h > 12 && cityRnd() < 0.65) {
    const tx = x + (cityRnd() - 0.5) * Math.max(1, w - 4);
    const tz = z + (cityRnd() - 0.5) * Math.max(1, d - 4);
    addCyl(parent, 0.82, 0.82, 1.7, 8, CITY.tank, tx, roofY + 0.85, tz, CITY_OPTS);
    addCyl(parent, 0.92, 0.92, 0.12, 8, MAT.metalDark, tx, roofY + 1.75, tz, CITY_OPTS);
  }
  const units = 1 + Math.floor(cityRnd() * 2);
  for (let i = 0; i < units; i++) {
    addBox(parent, 1.2, 0.55, 1.0, CITY.concrete,
      x + (cityRnd() - 0.5) * Math.max(1, w - 3), roofY + 0.27,
      z + (cityRnd() - 0.5) * Math.max(1, d - 3), 0, CITY_OPTS);
  }
  if (h > 15 && cityRnd() < 0.55) {
    addBox(parent, 0.08, 2.4, 0.08, MAT.metalDark,
      x + (cityRnd() - 0.5) * Math.max(1, w - 3), roofY + 1.2,
      z + (cityRnd() - 0.5) * Math.max(1, d - 3), 0, CITY_OPTS);
  }
}

function addCityCar(parent, x, z, axis, mat) {
  const grp = new THREE.Group();
  grp.position.set(x, -0.02, z);
  grp.rotation.y = axis === 'x' ? 0 : Math.PI / 2;
  parent.add(grp);
  addBox(grp, 3.5, 0.62, 1.62, mat, 0, 0.62, 0, 0, CITY_OPTS);
  addBox(grp, 1.92, 0.6, 1.44, mat, -0.18, 1.12, 0, 0, CITY_OPTS);
  addBox(grp, 1.72, 0.44, 1.28, CITY.winCool, -0.18, 1.16, 0, 0, CITY_OPTS);
  addBox(grp, 0.12, 0.3, 1.7, MAT.metalDark, 1.76, 0.5, 0, 0, CITY_OPTS);
  addBox(grp, 0.12, 0.3, 1.7, MAT.metalDark, -1.76, 0.5, 0, 0, CITY_OPTS);
  for (const wx of [-1.12, 1.12]) {
    for (const wz of [-0.78, 0.78]) {
      const wheel = addCyl(grp, 0.33, 0.33, 0.22, 8, CITY.tire, wx, 0.34, wz, CITY_OPTS);
      wheel.rotation.x = Math.PI / 2;
    }
  }
}

function addCityLamp(parent, x, z, axis = 'z') {
  addCyl(parent, 0.08, 0.12, 4.5, 6, MAT.metalDark, x, 2.25, z, CITY_OPTS);
  if (axis === 'x') {
    addBox(parent, 1.15, 0.1, 0.1, MAT.metalDark, x + 0.55, 4.46, z, 0, CITY_OPTS);
    addBox(parent, 0.62, 0.18, 0.36, MAT.glowWarm, x + 1.12, 4.32, z, 0, CITY_OPTS);
  } else {
    addBox(parent, 0.1, 0.1, 1.15, MAT.metalDark, x, 4.46, z + 0.55, 0, CITY_OPTS);
    addBox(parent, 0.36, 0.18, 0.62, MAT.glowWarm, x, 4.32, z + 1.12, 0, CITY_OPTS);
  }
}

function addCityBench(parent, x, z, rotY = 0) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = rotY;
  parent.add(grp);
  for (let i = 0; i < 3; i++) addBox(grp, 1.9, 0.09, 0.18, MAT.woodLight, 0, 0.55, -0.2 + i * 0.2, 0, CITY_OPTS);
  for (let i = 0; i < 2; i++) addBox(grp, 1.9, 0.13, 0.07, MAT.woodLight, 0, 0.8 + i * 0.17, -0.33, 0, CITY_OPTS);
  addBox(grp, 0.1, 0.55, 0.55, MAT.metalDark, -0.75, 0.28, 0, 0, CITY_OPTS);
  addBox(grp, 0.1, 0.55, 0.55, MAT.metalDark, 0.75, 0.28, 0, 0, CITY_OPTS);
}

function addCityPlanter(parent, x, z, s = 1) {
  addBox(parent, 1.5 * s, 0.7 * s, 1.5 * s, CITY.concrete, x, 0.35 * s, z, 0, CITY_OPTS);
  addBox(parent, 1.28 * s, 0.08, 1.28 * s, MAT.soil, x, 0.71 * s, z, 0, CITY_OPTS);
  addCyl(parent, 0.12 * s, 0.16 * s, 1.1 * s, 5, MAT.woodDark, x, 1.2 * s, z, CITY_OPTS);
  for (let i = 0; i < 3; i++) {
    addSphere(parent, (0.62 - i * 0.08) * s, i % 2 ? MAT.leaf1 : MAT.leaf2,
      x + (cityRnd() - 0.5) * 0.36 * s, (1.55 + i * 0.32) * s, z + (cityRnd() - 0.5) * 0.36 * s, 7, CITY_OPTS);
  }
}

function addBistroSet(parent, x, z, rot = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  const cream = makeMat('#f0dfc2', { roughness: 0.92 });
  addCyl(g, 0.44, 0.44, 0.05, 14, MAT.marble, 0, 0.75, 0);
  addCyl(g, 0.04, 0.04, 0.72, 6, MAT.metalDark, 0, 0.37, 0);
  addCyl(g, 0.27, 0.27, 0.03, 12, MAT.metalDark, 0, 0.02, 0);
  for (const sx of [-0.86, 0.86]) {
    const c = new THREE.Group();
    c.position.set(sx, 0, 0);
    c.rotation.y = Math.PI / 2;
    g.add(c);
    addBox(c, 0.46, 0.06, 0.46, MAT.wood, 0, 0.45, 0);
    addBox(c, 0.42, 0.06, 0.42, MAT.seat, 0, 0.51, 0);
    addBox(c, 0.46, 0.52, 0.06, MAT.wood, 0, 0.72, -0.21);
    addBox(c, 0.38, 0.34, 0.05, MAT.seat, 0, 0.72, -0.17);
    for (const cx of [-0.18, 0.18]) for (const cz of [-0.18, 0.18]) {
      addBox(c, 0.05, 0.45, 0.05, MAT.woodDark, cx, 0.225, cz);
    }
  }
  addCyl(g, 0.035, 0.035, 2.55, 6, MAT.metalDark, 0, 1.27, 0);
  const canopy = addCone(g, 1.72, 0.56, 10, cream, 0, 2.6, 0);
  canopy.castShadow = true;
  addCyl(g, 1.73, 1.73, 0.1, 10, MAT.terracotta, 0, 2.35, 0);
  addCyl(g, 0.05, 0.05, 0.16, 8, MAT.gold, 0, 2.9, 0);
  mergeStaticByMaterial(g);
  return g;
}

function addMenuBoard(parent, x, z, rot = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  const boardMat = new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.92, envMapIntensity: 0.25 });
  for (const side of [-1, 1]) {
    const panel = new THREE.Group();
    panel.position.set(0, 0.62, side * 0.13);
    panel.rotation.x = side * 0.16;
    g.add(panel);
    addBox(panel, 1.02, 1.28, 0.06, MAT.woodDark, 0, 0, 0);
    addMesh(panel, new THREE.PlaneGeometry(0.9, 1.14), boardMat, 0, 0, 0.04 * side, 0, {
      rotX: side < 0 ? Math.PI : 0,
      cast: false
    });
  }
  addBox(g, 1.0, 0.07, 0.3, MAT.woodDark, 0, 0.03, 0, 0, { cast: false });
  mergeStaticByMaterial(g);
  return g;
}

function addCityTree(parent, x, z, s = 1) {
  addBox(parent, 1.7 * s, 0.09, 1.7 * s, CITY.concrete, x, 0.02, z, 0, CITY_OPTS);
  addCyl(parent, 0.2 * s, 0.28 * s, 2.2 * s, 6, MAT.woodDark, x, 1.1 * s, z, CITY_OPTS);
  for (let j = 0; j < 3; j++) {
    addSphere(parent, (1.2 - j * 0.16) * s, j % 2 ? MAT.leaf2 : MAT.leaf3,
      x + (cityRnd() - 0.5) * 0.5 * s, (2.7 + j * 0.55) * s, z + (cityRnd() - 0.5) * 0.5 * s, 8, CITY_OPTS);
  }
}

function buildOutdoors() {
  const g = new THREE.Group();
  envGroup.add(g);

  // A cutaway commercial building surrounds the restaurant. Its planted
  // lobby, exterior walls and roof ring replace the old street/plaza so the
  // game reads as a room inside a real building, not a tabletop on a road.
  const shellMat = makeMat('#8f9b91', { roughness: 0.92 });
  const innerStone = makeMat('#d1c6ad', { roughness: 0.95 });
  const darkTrim = makeMat('#5b5146', { roughness: 0.88 });

  addMesh(g, new THREE.PlaneGeometry(58, 58), innerStone, 0, -0.07, 0, 0, { rotX: -Math.PI / 2, cast: false });
  const lobby = addMesh(g, new THREE.PlaneGeometry(34, 30), CITY.paving, 0, -0.025, 1, 0, { rotX: -Math.PI / 2, cast: false });
  lobby.receiveShadow = true;

  // Outer footprint and recessed entrance.
  addBox(g, 38, 0.18, 36, shellMat, 0, -0.02, 0, 0, CITY_OPTS);
  addBox(g, 0.9, 5.2, 36, shellMat, -18.8, 2.6, 0, 0, CITY_OPTS);
  addBox(g, 0.9, 5.2, 36, shellMat, 18.8, 2.6, 0, 0, CITY_OPTS);
  addBox(g, 38.6, 5.2, 0.9, shellMat, 0, 2.6, -17.8, 0, CITY_OPTS);

  // Front façade is a low cutaway shell so the isometric view stays open,
  // while the door, columns and canopy still clearly read as a building.
  addBox(g, 14.2, 1.15, 0.9, shellMat, -11.7, 0.575, 17.8, 0, CITY_OPTS);
  addBox(g, 14.2, 1.15, 0.9, shellMat, 11.7, 0.575, 17.8, 0, CITY_OPTS);
  addBox(g, 38.6, 0.32, 0.9, shellMat, 0, 4.86, -17.8, 0, CITY_OPTS);
  addBox(g, 38.6, 0.14, 0.75, CITY.parapet, 0, 5.08, -17.8, 0, CITY_OPTS);

  // Vertical exterior piers and the entrance canopy.
  for (const x of [-18.25, -13.1, 13.1, 18.25]) {
    addBox(g, 0.55, 5.35, 0.55, darkTrim, x, 2.675, 17.55, 0, CITY_OPTS);
  }
  addBox(g, 9.2, 0.22, 2.8, darkTrim, 0, 3.25, 16.2, 0, CITY_OPTS);
  addBox(g, 8.6, 0.12, 2.4, CITY.parapet, 0, 3.38, 16.2, 0, CITY_OPTS);

  // Lobby threshold and entry strip lead from the street edge to the doors.
  addBox(g, 5.2, 0.12, 3.6, CITY.concrete, 0, 0.02, 16.0, 0, CITY_OPTS);
  for (let i = -2; i <= 2; i++) {
    addBox(g, 0.06, 0.025, 3.2, MAT.brass, i * 1.02, 0.09, 16.0, 0, CITY_OPTS);
  }

  // Wide window bands make the shell's perimeter unmistakably architectural.
  for (const x of [-18.25, 18.25]) {
    for (const z of [-11.2, -4.8, 2.0, 8.8]) {
      addBox(g, 0.12, 1.55, 2.7, CITY.winCool, x + (x < 0 ? 0.48 : -0.48), 2.55, z, 0, CITY_OPTS);
      addBox(g, 0.18, 0.12, 3.0, darkTrim, x + (x < 0 ? 0.58 : -0.58), 3.35, z, 0, CITY_OPTS);
    }
  }
  for (const x of [-13.2, -6.6, 0, 6.6, 13.2]) {
    addBox(g, 3.8, 1.55, 0.12, CITY.winCool, x, 2.55, -17.25, 0, CITY_OPTS);
  }

  // Perimeter roof/cornice ring: visible as a ceiling edge without hiding
  // the open dining room below.
  addBox(g, 38.2, 0.18, 1.1, darkTrim, 0, 5.02, -17.15, 0, CITY_OPTS);
  // Leave the cutaway entrance open instead of carrying a heavy beam across
  // the foreground edge of the restaurant view.
  for (const x of [-15.7, 15.7]) {
    addBox(g, 6.2, 0.18, 1.1, CITY.parapet, x, 5.02, 17.15, 0, CITY_OPTS);
  }
  addBox(g, 1.2, 0.18, 31.4, darkTrim, -18.1, 5.02, 0, 0, CITY_OPTS);
  addBox(g, 1.2, 0.18, 31.4, darkTrim, 18.1, 5.02, 0, 0, CITY_OPTS);
  addBox(g, 1.0, 0.7, 34.0, CITY.parapet, -18.35, 5.45, 0, 0, CITY_OPTS);
  addBox(g, 1.0, 0.7, 34.0, CITY.parapet, 18.35, 5.45, 0, 0, CITY_OPTS);

  // Lobby columns and planters soften the building/restaurant transition.
  for (const x of [-15.8, 15.8]) {
    addBox(g, 0.7, 3.15, 0.7, CITY.concrete, x, 1.575, 14.2, 0, CITY_OPTS);
    addCityPlanter(g, x, 12.4, 0.9);
  }

  // A warm interior wall band around the lobby makes it feel occupied.
  addBox(g, 30.0, 0.18, 0.18, MAT.woodDark, 0, 2.65, 13.9, 0, CITY_OPTS);
  addBox(g, 0.18, 0.18, 27.4, MAT.woodDark, -16.8, 2.65, 0.2, 0, CITY_OPTS);
  addBox(g, 0.18, 0.18, 27.4, MAT.woodDark, 16.8, 2.65, 0.2, 0, CITY_OPTS);

  // Building sign and small exterior wall sconces remain tied to the entrance.
  addBox(g, 6.8, 1.15, 0.16, MAT.woodDark, 0, 4.15, 17.28, 0, CITY_OPTS);
  addBox(g, 6.45, 0.78, 0.08, MAT.brass, 0, 4.15, 17.39, 0, { cast: false });
  for (const x of [-5.2, 5.2]) {
    addBox(g, 0.12, 0.8, 0.18, MAT.metalDark, x, 3.55, 17.32, 0, CITY_OPTS);
    addBox(g, 0.38, 0.42, 0.18, MAT.glowWarm, x, 3.55, 17.44, 0, { cast: false });
  }
}


export { buildOutdoors };
