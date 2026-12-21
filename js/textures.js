import * as THREE from 'three';
import { tr } from './i18n.js';
import { renderer } from './scene.js';
import { rand, restaurantStyle, dishesForStyle } from './config.js';

/* ============================================================
   PROCEDURAL TEXTURES
   ============================================================ */
const textureList = [];
function canvasTexture(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  textureList.push(tex);
  return tex;
}
function noiseOnCanvas(ctx, w, h, amount, alpha = 0.04) {
  for (let i = 0; i < amount; i++) {
    const v = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}

const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
  const n = 8, s = w / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = (x + y) % 2 === 0;
    const px = x * s, py = y * s;
    ctx.fillStyle = a ? '#f2e7d2' : '#cb9075';
    ctx.fillRect(px, py, s, s);
    // A soft diagonal glaze gives each tile a little hand-made depth.
    const glaze = ctx.createLinearGradient(px, py, px + s, py + s);
    glaze.addColorStop(0, a ? 'rgba(255,250,238,.20)' : 'rgba(255,232,214,.14)');
    glaze.addColorStop(1, a ? 'rgba(120,84,52,.06)' : 'rgba(74,34,22,.09)');
    ctx.fillStyle = glaze;
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = a ? 'rgba(255,255,255,.16)' : 'rgba(255,236,214,.12)';
    ctx.fillRect(px + 2, py + 2, s - 4, 2);
    ctx.strokeStyle = 'rgba(74,48,32,.24)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, s - 2, s - 2);
  }
  noiseOnCanvas(ctx, w, h, 1400, 0.055);
}, 5, 4.6);

// Japanese houses get woven tatami mats instead of the checkerboard floor.
const tatamiTex = canvasTexture(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#bbae7f';
  ctx.fillRect(0, 0, w, h);
  const cols = 4, rows = 4, cw = w / cols, ch = h / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const px = x * cw, py = y * ch;
    ctx.fillStyle = (x + y) % 2 === 0 ? '#c8bc8d' : '#b9ad7e';
    ctx.fillRect(px, py, cw, ch);
    // Woven straw lines.
    ctx.strokeStyle = 'rgba(92,80,48,.17)';
    ctx.lineWidth = 1;
    for (let i = 4; i < ch; i += 7) {
      ctx.beginPath(); ctx.moveTo(px + 3, py + i); ctx.lineTo(px + cw - 3, py + i); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(58,68,40,.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(px + 3, py + 3, cw - 6, ch - 6);
    ctx.strokeStyle = 'rgba(242,233,198,.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 8, py + 8, cw - 16, ch - 16);
  }
  noiseOnCanvas(ctx, w, h, 1200, 0.05);
}, 4, 3.7);

// French bistros read instantly with a small dark-and-cream checkerboard.
const bistroTex = canvasTexture(512, 512, (ctx, w, h) => {
  const n = 8, s = w / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const px = x * s, py = y * s;
    const light = (x + y) % 2 === 0;
    ctx.fillStyle = light ? '#f0e7d4' : '#35414f';
    ctx.fillRect(px, py, s, s);
    const glaze = ctx.createLinearGradient(px, py, px + s, py + s);
    glaze.addColorStop(0, light ? 'rgba(255,252,240,.20)' : 'rgba(140,166,196,.16)');
    glaze.addColorStop(1, light ? 'rgba(120,102,78,.06)' : 'rgba(14,22,32,.16)');
    ctx.fillStyle = glaze;
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = 'rgba(40,36,30,.20)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 1, py + 1, s - 2, s - 2);
  }
  noiseOnCanvas(ctx, w, h, 900, 0.05);
}, 6, 5.5);
const FLOOR_TEXTURE_BY_STYLE = { checker: floorTex, tatami: tatamiTex, bistro: bistroTex };
const floorTextureForStyle = (styleId) => {
  const style = restaurantStyle(styleId);
  return FLOOR_TEXTURE_BY_STYLE[style.floor] || floorTex;
};

// The facade sign is redrawn whenever the player renames the restaurant.
const SIGN_W = 1024;
const SIGN_H = 288;
const signCanvas = document.createElement('canvas');
signCanvas.width = SIGN_W;
signCanvas.height = SIGN_H;
const signTex = new THREE.CanvasTexture(signCanvas);
signTex.colorSpace = THREE.SRGBColorSpace;
signTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
textureList.push(signTex);
function drawSign(name, styleId = 'classic') {
  const style = restaurantStyle(styleId);
  const skin = style.sign;
  const w = SIGN_W;
  const h = SIGN_H;
  const ctx = signCanvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, skin.bg1);
  grad.addColorStop(1, skin.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = skin.accent;
  ctx.lineWidth = 9;
  ctx.strokeRect(15, 15, w - 30, h - 30);
  ctx.strokeStyle = 'rgba(255,226,170,.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(31, 31, w - 62, h - 62);
  if (style.id === 'japanese') {
    // A soft red sun echoes the paper lanterns in the room.
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#d4452f';
    ctx.beginPath();
    ctx.arc(w * 0.14, h * 0.5, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (style.id === 'french') {
    // Slim tricolour stripe at the bottom edge.
    const stripe = [['#2b4b8f', 0.26], ['#f4efe4', 0.5], ['#b73a3a', 0.74]];
    for (const [color, x] of stripe) {
      ctx.fillStyle = color;
      ctx.fillRect(w * x - 18, h - 34, 36, 6);
    }
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(255,190,90,.85)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = skin.title;
  const label = String(name || 'Mini Restaurante').trim() || 'Mini Restaurante';
  const maxWidth = w * 0.82;
  let size = 118;
  do {
    ctx.font = `italic 700 ${size}px Georgia, "Times New Roman", serif`;
    if (ctx.measureText(label).width <= maxWidth || size <= 34) break;
    size -= 4;
  } while (true);
  ctx.fillText(label, w / 2, h * 0.43);
  ctx.shadowBlur = 14;
  ctx.fillStyle = skin.sub;
  ctx.font = '600 34px "Trebuchet MS", system-ui, sans-serif';
  ctx.fillText(tr(skin.subtitle), w / 2, h * 0.8);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,214,150,.5)';
  ctx.lineWidth = 2;
  for (const x of [w * 0.2, w * 0.8]) {
    ctx.beginPath();
    ctx.moveTo(x - 42, h * 0.8);
    ctx.lineTo(x - 12, h * 0.8);
    ctx.moveTo(x + 12, h * 0.8);
    ctx.lineTo(x + 42, h * 0.8);
    ctx.stroke();
  }
  signTex.needsUpdate = true;
}
drawSign('Mini Restaurante');

function paintChalk(ctx, w, h) {
  ctx.fillStyle = '#25322c';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(245,238,220,.72)';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = 'rgba(245,238,220,.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 26, w - 52, h - 52);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f3ead6';
  ctx.font = 'italic 700 54px Georgia, serif';
  ctx.fillText(tr('Menu'), w / 2, 104);
  ctx.font = '600 34px "Trebuchet MS", system-ui, sans-serif';
  ctx.fillStyle = '#e8c07a';
  ctx.fillText(tr('do dia'), w / 2, 148);
  ctx.strokeStyle = 'rgba(245,238,220,.5)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(60, 178); ctx.lineTo(w - 60, 178); ctx.stroke();
  ctx.fillStyle = '#dfd6c2';
  ctx.font = '500 25px "Trebuchet MS", system-ui, sans-serif';
  ['Sopa da casa', 'Massa fresca', 'Sobremesa', 'Café especial'].forEach((t, i) => {
    ctx.fillText(tr(t), w / 2, 222 + i * 42);
  });
  ctx.fillStyle = '#e8c07a';
  ctx.font = 'italic 600 24px Georgia, serif';
  ctx.fillText(tr('bom apetite!'), w / 2, 398);
}
const chalkTex = canvasTexture(320, 420, paintChalk, 1, 1);
function redrawChalk() {
  const canvas = chalkTex.image;
  if (!canvas) return;
  paintChalk(canvas.getContext('2d'), canvas.width, canvas.height);
  chalkTex.needsUpdate = true;
}

const kitchenTex = canvasTexture(256, 256, (ctx, w, h) => {
  const n = 8, s = w / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = (x + y) % 2 === 0;
    ctx.fillStyle = a ? '#d8dcd4' : '#bcc4bd';
    ctx.fillRect(x * s, y * s, s, s);
    ctx.strokeStyle = 'rgba(70,80,74,.24)';
    ctx.strokeRect(x * s + 1, y * s + 1, s - 2, s - 2);
  }
  noiseOnCanvas(ctx, w, h, 600, 0.06);
}, 6, 1.6);

const woodTex = canvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#9a6238'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = `rgba(${60 + Math.random() * 40},${32 + Math.random() * 22},${14 + Math.random() * 14},${0.10 + Math.random() * 0.22})`;
    ctx.lineWidth = 0.5 + Math.random() * 2.5;
    const x = Math.random() * w;
    ctx.beginPath(); ctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 16) ctx.lineTo(x + Math.sin(y * 0.03 + i) * 4, y);
    ctx.stroke();
  }
  noiseOnCanvas(ctx, w, h, 500, 0.05);
}, 1, 1);

const darkWoodTex = canvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#5e3b24'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 80; i++) {
    ctx.strokeStyle = `rgba(${20 + Math.random() * 30},${12 + Math.random() * 18},${6 + Math.random() * 10},${0.12 + Math.random() * 0.26})`;
    ctx.lineWidth = 0.5 + Math.random() * 2;
    const x = Math.random() * w;
    ctx.beginPath(); ctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 14) ctx.lineTo(x + Math.sin(y * 0.035 + i * 1.7) * 3, y);
    ctx.stroke();
  }
}, 1, 1);

const marbleTex = canvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#e9e2d5'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(110,98,84,${0.05 + Math.random() * 0.13})`;
    ctx.lineWidth = 0.5 + Math.random() * 1.6;
    ctx.beginPath();
    let x = Math.random() * w, y = Math.random() * h;
    ctx.moveTo(x, y);
    for (let j = 0; j < 5; j++) { x += rand(-50, 60); y += rand(-40, 40); ctx.lineTo(x, y); }
    ctx.stroke();
  }
  noiseOnCanvas(ctx, w, h, 500, 0.035);
}, 1, 1);

const menuBoardCanvas = document.createElement('canvas');
menuBoardCanvas.width = 512;
menuBoardCanvas.height = 384;
const menuBoardTex = new THREE.CanvasTexture(menuBoardCanvas);
menuBoardTex.colorSpace = THREE.SRGBColorSpace;
menuBoardTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
textureList.push(menuBoardTex);
function drawMenuBoard(styleId = 'classic') {
  const style = restaurantStyle(styleId);
  const ctx = menuBoardCanvas.getContext('2d');
  const w = menuBoardCanvas.width, h = menuBoardCanvas.height;
  ctx.fillStyle = '#24332c'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 6; ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4e8c8';
  ctx.font = 'bold 34px Georgia';
  ctx.fillText(tr(style.id === 'classic' ? 'MENU DO DIA' : style.name).toUpperCase(), w / 2, 60);
  ctx.strokeStyle = 'rgba(244,232,200,.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(110, 78); ctx.lineTo(w - 110, 78); ctx.stroke();
  ctx.textAlign = 'left'; ctx.font = '22px Georgia';
  const items = dishesForStyle(style.id).slice(0, 5);
  items.forEach((dish, i) => {
    const y = 122 + i * 45;
    const dishName = tr(dish.name);
    const label = dishName.length > 23 ? dishName.slice(0, 22) + '…' : dishName;
    ctx.fillStyle = '#e9dcc0'; ctx.fillText(label, 56, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#f5b942'; ctx.fillText('$' + dish.price, w - 56, y); ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(244,232,200,.55)'; ctx.font = 'italic 18px Georgia';
  ctx.fillText(style.id === 'japanese' ? 'いただきます ♥' : style.id === 'french' ? 'bon appétit ♥' : tr('feito com carinho ♥'), w / 2, h - 30);
  menuBoardTex.needsUpdate = true;
}
drawMenuBoard('classic');

const artTexA = canvasTexture(256, 320, (ctx, w, h) => {
  ctx.fillStyle = '#f3e5cb'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#d27a55'; ctx.beginPath(); ctx.arc(120, 130, 66, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2f6f6a'; ctx.beginPath(); ctx.arc(160, 190, 48, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e9b44c'; ctx.fillRect(50, 220, 150, 22);
  ctx.strokeStyle = '#5c4532'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(40, 80); ctx.lineTo(210, 60); ctx.stroke();
});
const artTexB = canvasTexture(320, 256, (ctx, w, h) => {
  ctx.fillStyle = '#e8ddc6'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#7a8f6d'; ctx.lineWidth = 12;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath(); ctx.arc(80 + i * 40, 128 + Math.sin(i) * 32, 34, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = '#c98668'; ctx.fillRect(40, 190, 240, 12);
});

// Themed framed art keeps the walls in character with each restaurant concept.
const artJpTexA = canvasTexture(256, 320, (ctx, w, h) => {
  ctx.fillStyle = '#f0e7d4'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#c8432f';
  ctx.beginPath(); ctx.arc(88, 96, 50, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a5d6b';
  ctx.beginPath();
  ctx.moveTo(40, 230); ctx.lineTo(128, 130); ctx.lineTo(216, 230); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#eef1ea';
  ctx.beginPath();
  ctx.moveTo(92, 166); ctx.lineTo(128, 130); ctx.lineTo(164, 166);
  ctx.lineTo(150, 166); ctx.lineTo(140, 156); ctx.lineTo(128, 170);
  ctx.lineTo(116, 156); ctx.lineTo(106, 166); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#2f6f6a'; ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(38 + i * 60, 270, 24, Math.PI, 0);
    ctx.stroke();
  }
});
const artJpTexB = canvasTexture(320, 256, (ctx, w, h) => {
  ctx.fillStyle = '#efe6d2'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#4e6b45'; ctx.lineWidth = 11;
  for (const x of [70, 150, 232]) {
    ctx.beginPath(); ctx.moveTo(x, 236); ctx.lineTo(x, 30); ctx.stroke();
  }
  ctx.lineWidth = 6;
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = i % 2 ? '#6f8b57' : '#8aa06a';
    ctx.beginPath(); ctx.moveTo(150, 210 - i * 18); ctx.lineTo(150 + (i % 2 ? 42 : -42), 195 - i * 18); ctx.stroke();
  }
  ctx.fillStyle = '#b23a30';
  ctx.fillRect(236, 172, 34, 34);
  ctx.fillStyle = '#f4e8d2';
  ctx.font = 'bold 22px Georgia'; ctx.textAlign = 'center';
  ctx.fillText('和', 253, 197);
});
const artFrTexA = canvasTexture(256, 320, (ctx, w, h) => {
  ctx.fillStyle = '#f1eadb'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#4b5566'; ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 30); ctx.lineTo(128, 270);
  ctx.moveTo(90, 100); ctx.lineTo(166, 100);
  ctx.moveTo(92, 270); ctx.lineTo(164, 270);
  ctx.moveTo(84, 170); ctx.lineTo(172, 170);
  ctx.stroke();
  ctx.lineWidth = 4;
  for (const y of [128, 152, 196, 220]) {
    ctx.beginPath(); ctx.moveTo(94, y); ctx.lineTo(162, y); ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(128, 134, 18, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#2b4b8f'; ctx.fillRect(44, 270, 44, 8);
  ctx.fillStyle = '#f4efe4'; ctx.fillRect(88, 270, 44, 8);
  ctx.fillStyle = '#b73a3a'; ctx.fillRect(132, 270, 44, 8);
});
const artFrTexB = canvasTexture(320, 256, (ctx, w, h) => {
  ctx.fillStyle = '#efe6d5'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#7a2f35';
  ctx.fillRect(46, 96, 26, 108);
  ctx.fillRect(46, 68, 26, 30);
  ctx.fillStyle = '#c9a24a';
  ctx.fillRect(45, 62, 28, 8);
  ctx.strokeStyle = '#c9a24a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(120, 74); ctx.lineTo(154, 198); ctx.lineTo(188, 74); ctx.stroke();
  ctx.strokeStyle = '#6d4a2f'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(220, 200); ctx.lineTo(250, 84); ctx.stroke();
  ctx.fillStyle = '#d8b36b';
  ctx.beginPath(); ctx.ellipse(246, 100, 16, 34, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4b5566'; ctx.font = 'italic 24px Georgia'; ctx.textAlign = 'center';
  ctx.fillText(tr('BISTRÔ'), 160, 232);
});


/* Anisotropic filtering is one of the cheapest quality knobs to turn: quality
   mode uses 8x for crisp grazing angles, performance mode keeps just enough
   to avoid shimmering on the floor. */
function applyTextureQuality(mode) {
  const max = renderer.capabilities.getMaxAnisotropy();
  const anisotropy = mode === 'performance' ? Math.min(2, max) : Math.min(8, max);
  for (const tex of textureList) {
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
  }
}

export {
  canvasTexture, noiseOnCanvas, floorTex, tatamiTex, bistroTex, floorTextureForStyle,
  kitchenTex, woodTex, darkWoodTex, marbleTex,
  menuBoardTex, drawMenuBoard, artTexA, artTexB, artJpTexA, artJpTexB, artFrTexA, artFrTexB,
  signTex, drawSign, chalkTex, redrawChalk, applyTextureQuality
};
