import * as THREE from 'three';
import { MAT, makeMat, addBox, addCyl, addSphere, addCone, mergeCharacterGroup } from './mesh.js';
import { pick, SHIRT_COLORS, PANTS_COLORS, SKIN_COLORS, HAIR_COLORS, UNIFORM_BY_ID } from './config.js';

let activeUniform = 'default';
function setActiveUniform(id) { activeUniform = id || 'default'; }

// Characters are merged into a handful of meshes, so extra polygons are cheap.
// Quality mode adds facial detail and smoother curves; performance mode keeps
// the same silhouette with low segment counts and the hair cap still covers the
// crown (the old low-poly cap left a bald spot on top of the head).
let characterQuality = 'quality';
function setCharacterQuality(mode) {
  characterQuality = mode === 'performance' ? 'performance' : 'quality';
}
function getCharacterQuality() { return characterQuality; }

function makeCharacter(kind, opts = {}) {
  const hi = characterQuality === 'quality';
  const seg = (high, low) => (hi ? high : low);
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const skin = makeMat(opts.skin || pick(SKIN_COLORS), { roughness: 0.9 });
  const baseShirt = opts.shirt || pick(SHIRT_COLORS);
  const basePants = opts.pants || pick(PANTS_COLORS);
  const baseApron = opts.apron || (kind === 'player' ? '#2f3833' : (kind === 'staff' ? '#3a3f3b' : '#6b4a36'));
  const uniform = (kind === 'player' || kind === 'staff') && activeUniform !== 'default'
    ? UNIFORM_BY_ID[activeUniform] : null;
  const shirt = makeMat(uniform ? uniform.shirt : baseShirt, { roughness: 0.94 });
  const pants = makeMat(uniform ? uniform.pants : basePants, { roughness: 0.95 });
  const hair = makeMat(opts.hair || pick(HAIR_COLORS), { roughness: 0.98 });
  const apron = makeMat(uniform ? uniform.apron : baseApron, { roughness: 0.95 });
  const shoe = MAT.shoe;

  const leftLeg = new THREE.Group(); leftLeg.position.set(-0.135, 0.68, 0); body.add(leftLeg);
  addCyl(leftLeg, 0.085, 0.075, 0.58, seg(8, 6), pants, 0, -0.29, 0);
  addBox(leftLeg, 0.17, 0.09, 0.27, shoe, 0, -0.61, 0.05);
  if (hi) addBox(leftLeg, 0.175, 0.03, 0.28, MAT.shoe, 0, -0.662, 0.05, 0, { cast: false });
  const rightLeg = new THREE.Group(); rightLeg.position.set(0.135, 0.68, 0); body.add(rightLeg);
  addCyl(rightLeg, 0.085, 0.075, 0.58, seg(8, 6), pants, 0, -0.29, 0);
  addBox(rightLeg, 0.17, 0.09, 0.27, shoe, 0, -0.61, 0.05);
  if (hi) addBox(rightLeg, 0.175, 0.03, 0.28, MAT.shoe, 0, -0.662, 0.05, 0, { cast: false });

  addCyl(body, 0.27, 0.32, 0.64, seg(12, 9), shirt, 0, 1.01, 0);
  addCyl(body, 0.32, 0.32, 0.07, seg(12, 9), apron, 0, 0.72, 0);
  addSphere(body, 0.26, shirt, 0, 1.33, 0, seg(12, 9)).scale.set(1.06, 0.45, 1.06);
  if (hi) {
    // Collar and waistband add a tailored silhouette without extra draw calls.
    addCyl(body, 0.145, 0.16, 0.055, 10, shirt, 0, 1.355, 0, { cast: false });
    addBox(body, 0.4, 0.025, 0.02, makeMat('#ffffff'), 0, 1.325, 0.285, 0, { cast: false });
  }

  if (kind === 'player' || kind === 'staff') {
    addBox(body, 0.44, 0.5, 0.04, apron, 0, 0.96, 0.275, 0, { cast: false });
    addBox(body, 0.44, 0.06, 0.05, apron, 0, 1.22, 0.275, 0, { cast: false });
    if (hi) {
      addBox(body, 0.34, 0.028, 0.012, makeMat('#e8dcc4'), 0, 1.2, 0.298, 0, { cast: false });
      for (let i = 0; i < 2; i++) addSphere(body, 0.018, makeMat('#e8dcc4'), 0.145, 1.08 - i * 0.15, 0.298, 6, { cast: false });
    }
  }
  if (kind === 'player') {
    // Chef double-breasted jacket detail
    for (let i = 0; i < 3; i++) addSphere(body, 0.022, MAT.cream, 0.1, 1.2 - i * 0.14, 0.3, 5, { cast: false });
    addBox(body, 0.16, 0.08, 0.06, makeMat('#b23b32'), 0, 1.35, 0.24, 0, { cast: false });
  }
  if (opts.dress) {
    // Flared skirt for an evening dress, kept in the shirt material so the
    // silhouette stays coherent with the character's outfit.
    addCyl(body, 0.3, 0.52, 0.62, seg(12, 10), shirt, 0, 0.6, 0);
    addCyl(body, 0.52, 0.54, 0.045, seg(12, 10), makeMat(opts.dressTrim || '#2b2b33'), 0, 0.3, 0, { cast: false });
  }
  if (opts.suit) {
    // Crisp shirt front, tie and lapels give the food critic a tailored look.
    addBox(body, 0.18, 0.48, 0.035, makeMat(opts.shirtFront || '#f3ead8'), 0, 1.05, 0.292, 0, { cast: false });
    addBox(body, 0.055, 0.28, 0.04, makeMat(opts.tie || '#5a1f24'), 0, 1.08, 0.31, 0, { cast: false });
    addBox(body, 0.06, 0.44, 0.035, makeMat(opts.lapel || '#20232b'), -0.13, 1.08, 0.292, 0.2, { cast: false });
    addBox(body, 0.06, 0.44, 0.035, makeMat(opts.lapel || '#20232b'), 0.13, 1.08, 0.292, -0.2, { cast: false });
    if (hi) addBox(body, 0.13, 0.04, 0.02, makeMat(opts.tie || '#5a1f24'), 0.13, 1.26, 0.297, 0, { cast: false });
  }
  if (kind === 'staff' && opts.role === 'waiter') {
    addBox(body, 0.09, 0.07, 0.05, makeMat('#1f2320'), 0, 1.34, 0.27, 0, { cast: false });
    addBox(body, 0.1, 0.09, 0.05, makeMat('#e9dcc5'), 0, 1.34, 0.3, 0.78, { cast: false });
    addBox(body, 0.1, 0.09, 0.05, makeMat('#e9dcc5'), 0, 1.34, 0.3, -0.78, { cast: false });
  }
  if (kind === 'staff' && opts.role === 'cook') {
    addCyl(body, 0.23, 0.24, 0.13, seg(12, 10), MAT.white, 0, 1.8, 0);
    addSphere(body, 0.2, MAT.white, 0, 1.9, 0, seg(10, 8)).scale.set(1, 0.35, 1);
  }

  const leftArm = new THREE.Group(); leftArm.position.set(-0.335, 1.27, 0); body.add(leftArm);
  addCyl(leftArm, 0.075, 0.07, 0.5, seg(8, 6), shirt, 0, -0.25, 0);
  addSphere(leftArm, 0.078, skin, 0, -0.53, 0, seg(8, 6));
  if (hi) {
    addCyl(leftArm, 0.083, 0.079, 0.05, 8, shirt, 0, -0.47, 0, { cast: false });
    addSphere(leftArm, 0.032, skin, 0.055, -0.55, 0.025, 6, { cast: false });
  }
  const rightArm = new THREE.Group(); rightArm.position.set(0.335, 1.27, 0); body.add(rightArm);
  addCyl(rightArm, 0.075, 0.07, 0.5, seg(8, 6), shirt, 0, -0.25, 0);
  addSphere(rightArm, 0.078, skin, 0, -0.53, 0, seg(8, 6));
  if (hi) {
    addCyl(rightArm, 0.083, 0.079, 0.05, 8, shirt, 0, -0.47, 0, { cast: false });
    addSphere(rightArm, 0.032, skin, -0.055, -0.55, 0.025, 6, { cast: false });
  }

  if (kind === 'staff' && opts.role === 'waiter') {
    const tray = new THREE.Group();
    tray.position.set(-0.02, -0.56, 0.15);
    tray.rotation.x = Math.PI / 2;
    leftArm.add(tray);
    addCyl(tray, 0.25, 0.25, 0.025, 14, MAT.metal, 0, 0, 0);
    addCyl(tray, 0.05, 0.05, 0.04, 8, MAT.metalDark, 0, 0.03, 0);
  }

  addCyl(body, 0.1, 0.1, 0.12, seg(8, 7), skin, 0, 1.4, 0);
  const head = new THREE.Group(); head.position.set(0, 1.61, 0); body.add(head);
  addSphere(head, 0.27, skin, 0, 0, 0, seg(18, 10)).scale.set(1, 1.04, 1);
  addSphere(head, 0.055, skin, -0.265, -0.01, 0, seg(8, 6)).scale.set(0.7, 1, 1);
  addSphere(head, 0.055, skin, 0.265, -0.01, 0, seg(8, 6)).scale.set(0.7, 1, 1);
  if (hi) {
    const innerEar = makeMat('#c98d6b', { roughness: 0.95 });
    addSphere(head, 0.027, innerEar, -0.272, -0.005, 0.012, 6, { cast: false }).scale.set(0.5, 1, 0.8);
    addSphere(head, 0.027, innerEar, 0.272, -0.005, 0.012, 6, { cast: false }).scale.set(0.5, 1, 0.8);
  }
  // Eyes
  for (const ex of [-0.092, 0.092]) {
    addSphere(head, 0.047, MAT.white, ex, 0.03, 0.235, seg(9, 7), { cast: false });
    addSphere(head, 0.024, makeMat('#1d1712'), ex, 0.03, 0.274, seg(8, 6), { cast: false });
    if (hi) addSphere(head, 0.009, MAT.white, ex + 0.009, 0.041, 0.290, 6, { cast: false });
    addBox(head, 0.07, 0.016, 0.02, hair, ex, 0.115, 0.255, 0, { cast: false, rotZ: ex < 0 ? 0.08 : -0.08 });
    if (hi) addBox(head, 0.075, 0.012, 0.014, makeMat('#3a261c'), ex, 0.075, 0.252, 0, { cast: false, rotZ: ex < 0 ? 0.06 : -0.06 });
  }
  addCone(head, 0.035, 0.08, seg(8, 6), skin, 0, -0.03, 0.275);
  addBox(head, 0.09, 0.018, 0.02, makeMat(opts.lipColor || '#8f4c42'), 0, -0.12, 0.248, 0, { cast: false });
  if (hi) {
    addBox(head, 0.055, 0.012, 0.015, makeMat(opts.lipColor || '#8f4c42'), -0.028, -0.128, 0.255, 0, { cast: false, rotZ: 0.18 });
    addBox(head, 0.055, 0.012, 0.015, makeMat(opts.lipColor || '#8f4c42'), 0.028, -0.128, 0.255, 0, { cast: false, rotZ: -0.18 });
    const blush = makeMat('#d98b78', { roughness: 1 });
    addSphere(head, 0.045, blush, -0.165, -0.035, 0.202, 7, { cast: false }).scale.set(1, 0.45, 0.35);
    addSphere(head, 0.045, blush, 0.165, -0.035, 0.202, 7, { cast: false }).scale.set(1, 0.45, 0.35);
  }

  // Hair / hats. The crown is deliberately lifted so it always covers the top
  // of the head, even in low-poly mode.
  const hairStyle = opts.hairStyle || (kind === 'player' ? 'chef' : (kind === 'staff' ? 'staff' : pick(['short', 'short', 'bun', 'long', 'cap', 'curly'])));
  const hairSeg = seg(16, 9);
  const addCrown = (tint = hair) => {
    const crown = addSphere(head, 0.286, tint, 0, 0.1, -0.055, hairSeg);
    crown.scale.set(1.04, 0.76, 1.04);
    if (hi) {
      const back = addSphere(head, 0.245, tint, 0, 0.06, -0.135, hairSeg);
      back.scale.set(1.02, 0.82, 0.82);
    }
  };
  const addFringe = () => {
    addBox(head, 0.3, 0.075, 0.09, hair, 0, 0.175, 0.2, 0, { cast: false });
    if (hi) {
      addBox(head, 0.13, 0.055, 0.08, hair, -0.1, 0.195, 0.205, 0.12, { cast: false, rotZ: 0.16 });
      addBox(head, 0.1, 0.04, 0.07, hair, 0.115, 0.185, 0.207, -0.1, { cast: false, rotZ: -0.1 });
    }
  };
  if (kind === 'player') {
    addCyl(head, 0.225, 0.235, 0.17, seg(14, 10), MAT.white, 0, 0.3, 0);
    addSphere(head, 0.19, MAT.white, -0.08, 0.44, 0.02, seg(10, 8)).scale.set(1, 0.8, 1);
    addSphere(head, 0.18, MAT.white, 0.08, 0.47, -0.02, seg(10, 8)).scale.set(1, 0.85, 1);
    addSphere(head, 0.15, MAT.white, 0, 0.51, 0.06, seg(10, 8)).scale.set(1, 0.8, 1);
    if (hi) addBox(head, 0.2, 0.02, 0.02, makeMat('#e7e0d2'), 0, 0.388, 0.2, 0, { cast: false });
  } else if (kind === 'staff' && opts.role === 'cook') {
    addCyl(head, 0.235, 0.245, 0.14, seg(14, 10), MAT.white, 0, 0.24, 0);
    addSphere(head, 0.2, MAT.white, 0, 0.325, 0, seg(10, 8)).scale.set(1, 0.55, 1);
    if (hi) {
      addSphere(head, 0.1, MAT.white, -0.08, 0.39, 0.02, 8, { cast: false });
      addSphere(head, 0.09, MAT.white, 0.08, 0.4, -0.02, 8, { cast: false });
      addSphere(head, 0.03, hair, -0.2, 0.08, -0.05, 6, { cast: false });
      addSphere(head, 0.03, hair, 0.2, 0.08, -0.05, 6, { cast: false });
    }
  } else if (hairStyle === 'short') {
    addCrown();
    addFringe();
    if (hi) {
      addBox(head, 0.06, 0.15, 0.05, hair, -0.245, 0.0, 0.12, 0.18, { cast: false });
      addBox(head, 0.06, 0.15, 0.05, hair, 0.245, 0.0, 0.12, -0.18, { cast: false });
    }
  } else if (hairStyle === 'bun') {
    addCrown();
    addFringe();
    addSphere(head, 0.14, hair, 0, 0.265, -0.255, seg(10, 7));
    if (hi) {
      addCyl(head, 0.055, 0.055, 0.05, 8, makeMat('#c9a24a'), 0, 0.255, -0.195, { cast: false });
      addSphere(head, 0.085, hair, 0.06, 0.3, -0.28, 7, { cast: false });
    }
  } else if (hairStyle === 'long') {
    addCrown();
    addFringe();
    addBox(head, 0.09, 0.42, 0.22, hair, -0.225, -0.12, -0.06, 0, { cast: false });
    addBox(head, 0.09, 0.42, 0.22, hair, 0.225, -0.12, -0.06, 0, { cast: false });
    if (hi) {
      addBox(head, 0.24, 0.36, 0.1, hair, 0, -0.16, -0.23, 0, { cast: false });
      addSphere(head, 0.075, hair, -0.235, -0.33, -0.06, 7, { cast: false });
      addSphere(head, 0.075, hair, 0.235, -0.33, -0.06, 7, { cast: false });
    }
  } else if (hairStyle === 'cap') {
    const capColor = opts.capColor || '#b04a3e';
    const capMat = makeMat(capColor);
    addCyl(head, 0.285, 0.297, 0.17, seg(14, 10), capMat, 0, 0.245, 0);
    addSphere(head, 0.283, capMat, 0, 0.325, -0.01, seg(14, 10)).scale.set(1, 0.42, 1);
    addBox(head, 0.3, 0.035, 0.22, capMat, 0, 0.17, 0.27, 0, { cast: false });
    if (hi) {
      addBox(head, 0.05, 0.03, 0.05, makeMat('#7d3029'), 0, 0.4, -0.01, 0, { cast: false });
      addBox(head, 0.24, 0.018, 0.02, makeMat('#7d3029'), 0, 0.245, 0.28, 0, { cast: false });
    }
  } else {
    addCrown();
    const curls = hi ? 12 : 7;
    for (let i = 0; i < curls; i++) {
      const a = i / curls * Math.PI * 2;
      const y = 0.18 + (i % 3) * 0.055;
      const r = hi ? 0.072 : 0.095;
      addSphere(head, r, hair, Math.cos(a) * 0.195, y, Math.sin(a) * 0.135 - 0.02, seg(8, 6), { cast: false });
    }
    addSphere(head, 0.105, hair, 0, 0.305, 0.01, seg(9, 7));
    if (hi) {
      addSphere(head, 0.07, hair, -0.1, 0.29, -0.12, 7, { cast: false });
      addSphere(head, 0.07, hair, 0.1, 0.29, -0.12, 7, { cast: false });
    }
  }

  // Tag clothing meshes so uniforms can be swapped later without rebuilding
  // the character: 1 = shirt, 2 = pants, 3 = apron.
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material === shirt) o.userData.part = 1;
    else if (o.material === pants) o.userData.part = 2;
    else if (o.material === apron) o.userData.part = 3;
  });
  g.userData.outfit = { shirt: baseShirt, pants: basePants, apron: baseApron };
  g.userData.build = { kind, opts: { ...opts } };

  // Collapse each animated group into one vertex-coloured mesh.
  mergeCharacterGroup(leftLeg);
  mergeCharacterGroup(rightLeg);
  mergeCharacterGroup(leftArm);
  mergeCharacterGroup(rightArm);
  mergeCharacterGroup(body, [leftArm, rightArm, leftLeg, rightLeg]);
  g.scale.setScalar(opts.scale || 1);
  // The blob shadow handles grounding; skipping the shadow pass for every
  // little limb, eye and button saves a large number of draw calls.
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  g.userData.anim = { body, head, leftArm, rightArm, leftLeg, rightLeg };
  return g;
}

// Recolour the baked vertex colours for the three uniform parts.
function applyUniformToModel(model, uniformId = activeUniform) {
  const base = model?.userData?.outfit;
  if (!base) return;
  const uniform = uniformId !== 'default' ? UNIFORM_BY_ID[uniformId] : null;
  const palette = {
    1: new THREE.Color(uniform ? uniform.shirt : base.shirt),
    2: new THREE.Color(uniform ? uniform.pants : base.pants),
    3: new THREE.Color(uniform ? uniform.apron : base.apron)
  };
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const part = o.geometry.getAttribute('part');
    const color = o.geometry.getAttribute('color');
    if (!part || !color) return;
    for (let i = 0; i < part.count; i++) {
      const c = palette[part.getX(i)];
      if (!c) continue;
      color.setXYZ(i, c.r, c.g, c.b);
    }
    color.needsUpdate = true;
  });
}

export { makeCharacter, setActiveUniform, applyUniformToModel, setCharacterQuality, getCharacterQuality };
