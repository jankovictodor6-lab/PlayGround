import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { woodTex, darkWoodTex, marbleTex } from './textures.js';
import { environmentTexture } from './scene.js';
import { RESTAURANT_STYLE_BY_ID, DEFAULT_RESTAURANT_STYLE } from './config.js';

/* ============================================================
   MATERIALS / MESH HELPERS
   ============================================================ */
function buildMat(color, opts) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: opts.roughness ?? 0.82,
    metalness: opts.metalness ?? 0.02,
    flatShading: opts.flat ?? true,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    map: opts.map || null,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0.0,
    envMapIntensity: opts.envMapIntensity ?? 0.3,
    side: opts.side ?? THREE.FrontSide
  });
}
// Opaque materials with identical parameters are shared, which keeps shader
// switches and GPU memory low. Transparent materials are not cached because
// effects animate their opacity and later dispose them.
const matCache = new Map();
function makeMat(color, opts = {}) {
  if (opts.transparent) return buildMat(color, opts);
  const key = [
    String(color), opts.roughness ?? 0.82, opts.metalness ?? 0.02,
    opts.flat ?? true, opts.map ? opts.map.uuid : '',
    opts.emissive || '', opts.emissiveIntensity ?? 0, opts.side ?? THREE.FrontSide
  ].join('|');
  let mat = matCache.get(key);
  if (!mat) {
    mat = buildMat(color, opts);
    mat.userData.shared = true;
    matCache.set(key, mat);
  }
  return mat;
}
const MAT = {
  wall: makeMat('#eadbc3', { roughness: 0.95 }),
  wallWarm: makeMat('#e4cfae', { roughness: 0.95 }),
  trim: makeMat('#6e472c', { map: darkWoodTex, roughness: 0.8 }),
  wood: makeMat('#a86b3d', { map: woodTex, roughness: 0.78 }),
  woodDark: makeMat('#5e3b24', { map: darkWoodTex, roughness: 0.8 }),
  woodLight: makeMat('#c98f56', { map: woodTex, roughness: 0.75 }),
  marble: makeMat('#eee6d7', { map: marbleTex, roughness: 0.45, metalness: 0.05 }),
  metal: makeMat('#a9b2ae', { roughness: 0.38, metalness: 0.55 }),
  metalDark: makeMat('#4b5250', { roughness: 0.42, metalness: 0.5 }),
  black: makeMat('#24211e', { roughness: 0.6 }),
  cream: makeMat('#f3e8d2', { roughness: 0.9 }),
  terracotta: makeMat('#c96c4e', { roughness: 0.85 }),
  sage: makeMat('#7f9c82', { roughness: 0.9 }),
  sageDark: makeMat('#4f7058', { roughness: 0.9 }),
  gold: makeMat('#e4b45a', { roughness: 0.35, metalness: 0.6 }),
  brass: makeMat('#c59a4d', { roughness: 0.3, metalness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ color: '#c6e6e3', roughness: 0.08, metalness: 0.12, envMapIntensity: 0.75, transparent: true, opacity: 0.36, side: THREE.DoubleSide }),
  window: new THREE.MeshStandardMaterial({ color: '#a6d0e6', emissive: '#7fb3cc', emissiveIntensity: 0.32, roughness: 0.16, metalness: 0.14, envMapIntensity: 0.65 }),
  fabric: makeMat('#d9c3a1', { roughness: 1 }),
  seat: makeMat('#8c4b3a', { roughness: 1 }),
  plate: makeMat('#f8f3e8', { roughness: 0.35 }),
  steelTop: makeMat('#c4cbc6', { roughness: 0.28, metalness: 0.65 }),
  leaf1: makeMat('#4e7d51', { roughness: 0.95 }),
  leaf2: makeMat('#6b9b62', { roughness: 0.95 }),
  leaf3: makeMat('#3d6645', { roughness: 0.95 }),
  soil: makeMat('#3d2c1e', { roughness: 1 }),
  glowWarm: makeMat('#ffe0ae', { emissive: '#ffb45e', emissiveIntensity: 1.85, roughness: 0.45 }),
  skin1: makeMat('#e8b48d', { roughness: 0.9 }),
  skin2: makeMat('#c98b62', { roughness: 0.9 }),
  skin3: makeMat('#8f5d3c', { roughness: 0.9 }),
  hair1: makeMat('#3a2417', { roughness: 0.95 }),
  hair2: makeMat('#171310', { roughness: 0.95 }),
  hair3: makeMat('#a56a32', { roughness: 0.95 }),
  hair4: makeMat('#d6b070', { roughness: 0.95 }),
  shoe: makeMat('#2c2722', { roughness: 0.7 }),
  pants: makeMat('#3f4854', { roughness: 0.95 }),
  shirt: makeMat('#4f7d86', { roughness: 0.95 }),
  white: makeMat('#f5f0e5', { roughness: 0.9 })
};
const SHADOW = { cast: true, receive: true };

// Each restaurant concept swaps the shared palette. Objects rebuilt after the
// swap pick the new materials up automatically, so switching branches restyles
// the whole room without touching every model function.
const themeMaterialCache = new Map();
function themeMaterialsFor(styleId) {
  const style = RESTAURANT_STYLE_BY_ID[styleId] || RESTAURANT_STYLE_BY_ID[DEFAULT_RESTAURANT_STYLE];
  const cached = themeMaterialCache.get(style.id);
  if (cached) return cached;
  const p = style.palette || {};
  const mats = {
    wall: makeMat(p.wall || '#eadbc3', { roughness: 0.95 }),
    wallWarm: makeMat(p.wallWarm || '#e4cfae', { roughness: 0.95 }),
    trim: makeMat(p.trim || '#6e472c', { map: darkWoodTex, roughness: 0.8 }),
    wood: makeMat(p.wood || '#a86b3d', { map: woodTex, roughness: 0.78 }),
    woodDark: makeMat(p.woodDark || '#5e3b24', { map: darkWoodTex, roughness: 0.8 }),
    woodLight: makeMat(p.woodLight || '#c98f56', { map: woodTex, roughness: 0.75 }),
    marble: makeMat(p.marble || '#eee6d7', { map: marbleTex, roughness: 0.45, metalness: 0.05 }),
    seat: makeMat(p.seat || '#8c4b3a', { roughness: 1 }),
    fabric: makeMat(p.fabric || '#d9c3a1', { roughness: 1 }),
    terracotta: makeMat(p.terracotta || '#c96c4e', { roughness: 0.85 }),
    brass: makeMat(p.brass || '#c59a4d', { roughness: 0.3, metalness: 0.7 })
  };
  themeMaterialCache.set(style.id, mats);
  return mats;
}
function applyRestaurantTheme(styleId) {
  Object.assign(MAT, themeMaterialsFor(styleId));
}

/* Static props are batched by finish (matte / glossy / metal) and their
   material colour is baked into vertex colours. A room full of one-off painted
   props therefore collapses to a handful of draw calls instead of one per
   colour, while keeping the exact same palette. */
const BATCH_MATS = {};
function vertexBatchMaterial(kind) {
  if (BATCH_MATS[kind]) return BATCH_MATS[kind];
  const cfg = kind === 'metal'
    ? { roughness: 0.34, metalness: 0.58, envMapIntensity: 0.55 }
    : kind === 'gloss'
      ? { roughness: 0.48, metalness: 0.08, envMapIntensity: 0.35 }
      : { roughness: 0.9, metalness: 0.02, envMapIntensity: 0.22 };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, flatShading: true, ...cfg
  });
  mat.userData.shared = true;
  BATCH_MATS[kind] = mat;
  return mat;
}
function batchKindFor(mat) {
  if (!mat || !mat.isMeshStandardMaterial) return null;
  if (mat.transparent || mat.map || mat.vertexColors || mat.side !== THREE.FrontSide) return null;
  if (mat.flatShading === false) return null;
  if (mat.emissive && (mat.emissive.r || mat.emissive.g || mat.emissive.b)) return null;
  if (mat.metalness >= 0.42) return 'metal';
  if (mat.roughness < 0.62) return 'gloss';
  return 'matte';
}

// Only surfaces that can plausibly mirror the room get the image-based
// reflection. This keeps the PBR highlight where it reads (metal, brass,
// glass, marble) without paying a cubemap sample on every wall and floor.
// Resolve the materials on every call: switching restaurant concept swaps the
// themed entries of MAT for new instances.
const ENV_MATERIAL_KEYS = ['metal', 'metalDark', 'steelTop', 'gold', 'brass', 'glass', 'window', 'marble', 'plate'];
function applyEnvironmentReflections(enabled) {
  const list = ENV_MATERIAL_KEYS.map((k) => MAT[k]).concat([vertexBatchMaterial('metal')]);
  for (const mat of list) {
    if (!mat) continue;
    const next = enabled ? environmentTexture : null;
    if (mat.envMap !== next) {
      mat.envMap = next;
      mat.needsUpdate = true;
    }
  }
}

// Characters use a cheap painted blob instead of casting hundreds of tiny
// shadow meshes into the shadow map.
const blobCanvas = document.createElement('canvas');
blobCanvas.width = blobCanvas.height = 64;
{
  const ctx = blobCanvas.getContext('2d');
  const grd = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(22,16,12,.62)');
  grd.addColorStop(0.55, 'rgba(22,16,12,.3)');
  grd.addColorStop(1, 'rgba(22,16,12,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
}
const blobTex = new THREE.CanvasTexture(blobCanvas);
blobTex.colorSpace = THREE.SRGBColorSpace;
blobTex.generateMipmaps = false;
blobTex.minFilter = THREE.LinearFilter;
blobTex.magFilter = THREE.LinearFilter;
const BLOB_GEO = new THREE.PlaneGeometry(1.05, 1.05);
BLOB_GEO.userData.shared = true;
const BLOB_MAT = new THREE.MeshBasicMaterial({
  map: blobTex, transparent: true, opacity: 0.85,
  depthWrite: false, color: '#ffffff'
});
// One warm glow sprite texture/material shared by every lamp and pendant.
const haloCanvas = document.createElement('canvas');
haloCanvas.width = haloCanvas.height = 128;
{
  const ctx = haloCanvas.getContext('2d');
  const grd = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,216,156,.82)');
  grd.addColorStop(0.38, 'rgba(255,192,112,.28)');
  grd.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 128, 128);
}
const haloTexture = new THREE.CanvasTexture(haloCanvas);
haloTexture.colorSpace = THREE.SRGBColorSpace;
haloTexture.generateMipmaps = false;
haloTexture.minFilter = THREE.LinearFilter;
const HALO_MAT = new THREE.SpriteMaterial({
  map: haloTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
});
function makeBlobShadow(scale = 1) {
  const m = new THREE.Mesh(BLOB_GEO, BLOB_MAT);
  m.rotation.x = -Math.PI / 2;
  m.scale.setScalar(scale);
  m.renderOrder = 1;
  m.raycast = () => {};
  return m;
}

function addMesh(parent, geo, mat, x = 0, y = 0, z = 0, rotY = 0, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.rotX) m.rotation.x = opts.rotX;
  if (opts.rotZ) m.rotation.z = opts.rotZ;
  parent.add(m);
  return m;
}
// Shared geometry cache: props, furniture and characters repeat the same
// primitive dimensions, so reusing buffers cuts allocations and VRAM use.
const geoCache = new Map();
function cachedGeo(key, build) {
  let geo = geoCache.get(key);
  if (!geo) {
    geo = build();
    geo.userData.shared = true;
    geoCache.set(key, geo);
  }
  return geo;
}
function disposeGeometrySafe(mesh) {
  if (!mesh || !mesh.geometry) return;
  if (mesh.geometry.userData && mesh.geometry.userData.shared) return;
  mesh.geometry.dispose();
}
function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, rotY = 0, opts = {}) {
  const geo = cachedGeo('b|' + w + '|' + h + '|' + d, () => new THREE.BoxGeometry(w, h, d));
  return addMesh(parent, geo, mat, x, y, z, rotY, opts);
}
function addCyl(parent, rt, rb, h, seg, mat, x = 0, y = 0, z = 0, opts = {}) {
  const geo = cachedGeo('c|' + rt + '|' + rb + '|' + h + '|' + seg, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, false));
  return addMesh(parent, geo, mat, x, y, z, 0, opts);
}
function addSphere(parent, r, mat, x = 0, y = 0, z = 0, seg = 10, opts = {}) {
  const geo = cachedGeo('s|' + r + '|' + seg, () => new THREE.SphereGeometry(r, seg, Math.max(5, Math.floor(seg * 0.7))));
  return addMesh(parent, geo, mat, x, y, z, 0, opts);
}
function addCone(parent, r, h, seg, mat, x = 0, y = 0, z = 0, rotY = 0) {
  const geo = cachedGeo('k|' + r + '|' + h + '|' + seg, () => new THREE.ConeGeometry(r, h, seg));
  return addMesh(parent, geo, mat, x, y, z, rotY);
}

/* ---------------- STATIC GEOMETRY BATCHING ----------------
   Dozens of little boxes per table/chair/room add up to hundreds of draw
   calls. Merging them by material (and by shadow flags) keeps the same look
   with a fraction of the submissions. */
function prepareMergeGeo(mesh, rootInv) {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const count = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  const hasColor = !!g.getAttribute('color');
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') g.deleteAttribute(name);
  }
  // Merged buckets can be merged again by their parent group (e.g. props into
  // the room), so keep an existing vertex-colour attribute.
  if (hasColor && mesh.material && mesh.material.vertexColors) {
    const src = g.getAttribute('color');
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = src.getX(i);
      colors[i * 3 + 1] = src.getY(i);
      colors[i * 3 + 2] = src.getZ(i);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  } else {
    g.deleteAttribute('color');
  }
  const local = new THREE.Matrix4().copy(rootInv).multiply(mesh.matrixWorld);
  g.applyMatrix4(local);
  return g;
}
function mergeStaticByMaterial(root, skipGroups = null) {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const remove = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    let p = o;
    while (p && p !== root) {
      if (skipGroups && skipGroups.includes(p)) return;
      p = p.parent;
    }
    const mat = o.material;
    if (!mat || Array.isArray(mat) || mat.transparent) return;
    const kind = batchKindFor(mat);
    const shadowKey = (o.castShadow ? 1 : 0) + '|' + (o.receiveShadow ? 1 : 0) + '|' + (o.renderOrder || 0);
    const key = kind ? 'v|' + kind + '|' + shadowKey : mat.uuid + '|' + shadowKey;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        mat: kind ? vertexBatchMaterial(kind) : mat,
        cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder || 0,
        geos: []
      };
      buckets.set(key, bucket);
    }
    const g = prepareMergeGeo(o, rootInv);
    if (kind || mat.vertexColors) {
      const col = kind ? mat.color : { r: 1, g: 1, b: 1 };
      const n = g.getAttribute('position').count;
      if (kind || !g.getAttribute('color')) {
        const colors = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          colors[i * 3] = col.r;
          colors[i * 3 + 1] = col.g;
          colors[i * 3 + 2] = col.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      }
    }
    bucket.geos.push(g);
    remove.push(o);
  });
  if (!remove.length) return;
  for (const b of buckets.values()) {
    b.merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!b.merged && b.geos.length > 1) b.merged = b.geos[0];
  }
  // Free the temporary per-mesh copies before they leave the scene.
  for (const b of buckets.values()) {
    if (b.merged && b.geos.length > 1) {
      for (const g of b.geos) if (g !== b.merged) g.dispose();
    }
  }
  for (const o of remove) if (o.parent) o.parent.remove(o);
  for (const b of buckets.values()) {
    if (!b.merged) continue;
    const mesh = new THREE.Mesh(b.merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.renderOrder = b.order;
    root.add(mesh);
  }
}

// Characters use vertex colours, so an entire animated group collapses to a
// single mesh while keeping the flat-shaded palette.
const CHAR_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.92, metalness: 0.0, flatShading: true,
  envMapIntensity: 0.24
});
CHAR_MAT.userData.shared = true;
function bakeCharacterGeo(mesh, rootInv) {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const col = (mesh.material && mesh.material.color) ? mesh.material.color : new THREE.Color('#ffffff');
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const part = new Float32Array(n);
  part.fill(mesh.userData.part || 0);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('part', new THREE.BufferAttribute(part, 1));
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'color' && name !== 'part') g.deleteAttribute(name);
  }
  const local = new THREE.Matrix4().copy(rootInv).multiply(mesh.matrixWorld);
  g.applyMatrix4(local);
  return g;
}
function mergeCharacterGroup(root, skipGroups = null) {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const geos = [];
  const remove = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    let p = o;
    while (p && p !== root) {
      if (skipGroups && skipGroups.includes(p)) return;
      p = p.parent;
    }
    geos.push(bakeCharacterGeo(o, rootInv));
    remove.push(o);
  });
  if (!geos.length) return;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (!merged) { for (const g of geos) g.dispose(); return; }
  if (geos.length > 1) for (const g of geos) if (g !== merged) g.dispose();
  for (const o of remove) if (o.parent) o.parent.remove(o);
  const mesh = new THREE.Mesh(merged, CHAR_MAT);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  root.add(mesh);
}


export {
  makeMat, MAT, SHADOW, BLOB_GEO, BLOB_MAT, HALO_MAT, makeBlobShadow,
  addMesh, cachedGeo, disposeGeometrySafe, addBox, addCyl, addSphere, addCone,
  prepareMergeGeo, mergeStaticByMaterial, CHAR_MAT, bakeCharacterGeo, mergeCharacterGroup,
  applyEnvironmentReflections, applyRestaurantTheme
};
