import * as THREE from 'three';
import {
  $, $$, clamp, lerp, damp, rand, pick, dist2, fmtMoney, fmtClock, uid,
  SAVE_KEY, SETTINGS_KEY, GAME_NAME, DEFAULT_RESTAURANT_NAME, MAX_RESTAURANT_NAME, sanitizeRestaurantName,
  RESTAURANT_STYLES, DEFAULT_RESTAURANT_STYLE, restaurantStyle, dishCuisine,
  ROOM, DOOR, PAY, COUNTER_STOOLS, KITCHEN_DEPTH, KITCHEN_ROWS, KITCHEN_EXPANSIONS, KITCHEN_EXPANSION_BY_LEVEL,
  DISHES, DISH_BY_ID, dishesForStyle, PRICE_LEVELS, MACHINES, isStationType,
  BUILD_ITEMS, defaultMenuForStyle, UPGRADES, STAFF_DEFS, STAFF_NAMES, EXPANSIONS, EXPANSION_BY_ID, FRANCHISE,
  UNIFORMS, UNIFORM_BY_ID, SHIRT_COLORS, PANTS_COLORS, SKIN_COLORS, HAIR_COLORS,
  tableSeatsFor, isTableType
} from './config.js';
import { sfx, music, MUSIC_TRACKS } from './sound.js';
import {
  renderer, scene, camera, CAM_VIEW, cameraFitDist, camRig, placeCamera, resetCameraView,
  world, envGroup, applySceneQuality
} from './scene.js';
import { drawSign, drawMenuBoard, redrawChalk, applyTextureQuality } from './textures.js';
import {
  makeMat, makeBlobShadow, addSphere, disposeGeometrySafe, mergeStaticByMaterial,
  applyEnvironmentReflections, applyRestaurantTheme, HALO_MAT
} from './mesh.js';
import {
  buildCounter, buildKitchenDressing, buildFloor, buildWalls,
  makeTableMesh, makeStationMesh, makeDecorMesh, makePlateMesh, makeDish
} from './models.js';
import { buildExpansionStage, disposeExpansionGroup } from './expansion.js';
import { buildOutdoors } from './city.js';
import { makeCharacter, setActiveUniform, applyUniformToModel, setCharacterQuality, getCharacterQuality } from './characters.js';
import { LANGUAGES, DEFAULT_LANGUAGE, setLanguage, tr } from './i18n.js';
import {
  initCloud, cloudConfigured, createCloudCode, connectCloud, disconnectCloud,
  pushCloudSave, pullCloudSave, deleteCloudSave, scheduleCloudSave, getCloudState,
  onCloudChange, setCloudAuto, setPendingRemote, takePendingRemote, clearPendingRemote,
  markCloudDeletePending, cloudDeletePending, clearCloudDeletePending,
  normalizeSyncCode, validSyncCode, formatSyncCode
} from './cloud.js';

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[char]);
}

// The menu keeps a key for every recipe so the save shape stays predictable,
// but only the recipes that belong to the restaurant concept can be served.
function dishMatchesStyle(dish, styleId = state.style) {
  return dishCuisine(dish) === restaurantStyle(styleId).cuisine;
}

function fullDefaultMenu(styleId = DEFAULT_RESTAURANT_STYLE) {
  const defaults = defaultMenuForStyle(styleId);
  const menu = {};
  for (const d of DISHES) menu[d.id] = dishMatchesStyle(d, styleId) ? !!defaults[d.id] : false;
  return menu;
}

const DISH_UNLOCK_MILESTONES = {
  burger: 1, pizza: 1, salad: 1,
  cake: 2, coffee: 2, drink: 2, sundae: 2,
  steak: 3, lasagna: 3, wrap: 3,
  cappuccino: 4, smoothie: 4,
  brownie: 5,
  chicken: 3, ribs: 4, risotto: 4, gnocchi: 4,
  ceviche: 3, mojito: 4, tea: 3, latte: 4,
  tiramisu: 5, acai: 5,
  ramen: 1, yakitori: 1, onigiri: 2, tempura: 3, sushi: 4, matcha: 3,
  mochi: 4, sake: 2, wagyu: 5,
  katsuCurry: 4, gyoza: 2, udon: 3, okonomiyaki: 4, takoyaki: 3, dorayaki: 5,
  croissant: 1, croque: 1, quiche: 2, ratatouille: 3, steakFrites: 4,
  cremeBrulee: 3, macarons: 5, vinRouge: 2, cafeAuLait: 4,
  soupeOignon: 2, boeufBourguignon: 5, confitCanard: 5, saladeNicoise: 3, tarteTatin: 4, eclair: 3
};

function fullDefaultUnlockedDishes(styleId = DEFAULT_RESTAURANT_STYLE) {
  const unlocked = {};
  for (const d of DISHES) {
    unlocked[d.id] = dishMatchesStyle(d, styleId) && (DISH_UNLOCK_MILESTONES[d.id] || 1) <= 1;
  }
  return unlocked;
}

function isDishUnlocked(dishId) {
  const dish = DISH_BY_ID[dishId];
  if (!dishMatchesStyle(dish || {})) return false;
  if (!state.unlockedDishes || typeof state.unlockedDishes !== 'object') return (DISH_UNLOCK_MILESTONES[dishId] || 1) <= 1;
  return !!state.unlockedDishes[dishId];
}

function dishUnlockStars(dishId) {
  return DISH_UNLOCK_MILESTONES[dishId] || 1;
}

const RECIPE_RESEARCH_COST = 75;
const RECIPE_RESEARCH_DAYS = 3;

function ensureRecipeResearch() {
  if (!state.recipeResearch || typeof state.recipeResearch !== 'object') {
    state.recipeResearch = { active: null, remainingDays: 0, learned: {}, stationBonuses: {} };
  }
  if (!state.recipeResearch.learned || typeof state.recipeResearch.learned !== 'object') state.recipeResearch.learned = {};
  if (!state.recipeResearch.stationBonuses || typeof state.recipeResearch.stationBonuses !== 'object') state.recipeResearch.stationBonuses = {};
  return state.recipeResearch;
}

function startRecipeResearch(dishId) {
  recordBugAction('start_recipe_research', { dishId, style: state.style, manageTab: state.manageTab });
  const dish = DISH_BY_ID[dishId];
  if (!dish || !dishMatchesStyle(dish, state.style)) return;
  const research = ensureRecipeResearch();
  if (research.active) {
    toast('Uma pesquisa já está em andamento.', 'gold', '🌐');
    return;
  }
  if (research.learned[dishId]) {
    toast(dish.name + ' já foi aprendida.', 'gold', dish.icon);
    return;
  }
  if (!state.infiniteMoney && state.money < RECIPE_RESEARCH_COST) {
    toast('Caixa insuficiente para iniciar a pesquisa.', 'bad', '🌐');
    sfx.error();
    return;
  }
  if (!state.infiniteMoney) {
    state.money -= RECIPE_RESEARCH_COST;
    state.dayStats.spent += RECIPE_RESEARCH_COST;
  }
  research.active = dishId;
  research.remainingDays = RECIPE_RESEARCH_DAYS;
  snapshotActiveStore();
  writeSave();
  renderManageBody();
  updateHUD(true);
  sfx.click();
  toast('Pesquisa iniciada: ' + dish.name + '.', 'good', '🌐');
}

function advanceRecipeResearch() {
  const research = ensureRecipeResearch();
  if (!research.active) return;
  const dish = DISH_BY_ID[research.active];
  if (!dish) {
    research.active = null;
    research.remainingDays = 0;
    return;
  }
  research.remainingDays = Math.max(0, Math.round(Number(research.remainingDays) || RECIPE_RESEARCH_DAYS) - 1);
  if (research.remainingDays === 0) {
    research.learned[dish.id] = true;
    research.stationBonuses[dish.station] = true;
    state.unlockedDishes[dish.id] = true;
    state.menu[dish.id] = true;
    research.active = null;
    toast(dish.name + ' aprendida: −15% no preparo da estação!', 'good', dish.icon);
  }
}

function evaluateDishUnlocks(options = {}) {
  const stars = clamp(Math.floor(clamp(state.reputation, 1, 5)), 1, 5);
  if (!state.unlockedDishes || typeof state.unlockedDishes !== 'object') state.unlockedDishes = fullDefaultUnlockedDishes();
  let changed = false;
  for (const d of dishesForStyle(state.style)) {
    const shouldUnlock = dishUnlockStars(d.id) <= stars;
    if (shouldUnlock && !state.unlockedDishes[d.id]) {
      state.unlockedDishes[d.id] = true;
      changed = true;
      if (options.notify) toast(d.name + ' foi desbloqueado por reputação!', 'good', d.icon);
    }
  }
  if (changed) {
    snapshotActiveStore();
    writeSave();
  }
  return changed;
}

const state = {
  started: false,
  running: false,
  speed: 1,
  paused: false,
  muted: false,
  musicTrack: 'auto',
  quality: 'quality',
  customerWaitMinutes: 2,
  language: DEFAULT_LANGUAGE,
  restaurantName: DEFAULT_RESTAURANT_NAME,
  style: DEFAULT_RESTAURANT_STYLE,
  franchiseStyle: DEFAULT_RESTAURANT_STYLE,
  expansion: 0,
  kitchen: 0,
  money: 420,
  infiniteMoney: false,
  francos: 0,
  franchises: 0,
  franchisePerks: {},
  franchiseExchanged: 0,
  franchiseConfirm: false,
  stores: [],
  storeIndex: 0,
  storeLabel: 'Matriz',
  uniforms: [],
  uniform: 'default',
  reputation: 2.2,
  day: 1,
  dayTime: 0,
  criticVisits: { 4: false, 5: false },
  recipeResearch: { active: null, remainingDays: 0, learned: {}, stationBonuses: {} },
  dayLength: 120,
  upgrades: { speed: 0, price: 0, marketing: 0 },
  furniture: [],
  staff: [],
  reviews: [],
  stats: { served: 0, angry: 0, earned: 0, spent: 0, built: 0, hired: 0 },
  dayStats: { served: 0, angry: 0, earned: 0, spent: 0, salaries: 0, repStart: 2.2, reviews: [] },
  buildMode: false,
  buildType: null,
  buildCat: 'machines',
  editMode: false,
  editMoving: false,
  editSelected: null,
  editAdvanced: false,
  editWasRunning: false,
  editShowGrid: true,
  menu: fullDefaultMenu(),
  unlockedDishes: fullDefaultUnlockedDishes(),
  prices: {},
  manageTab: 'build',
  closing: false,
  summaryOpen: false,
  spawnTimer: 0.7,
  event: null,
  eventTimer: 28,
  saveTimer: 0,
  elapsed: 0
};

// The start screen picker stores the concept before the player presses Play.
let pendingStartStyle = DEFAULT_RESTAURANT_STYLE;
// Style stored in the current slot, so the picker can explain that continuing
// keeps the saved concept while a new game adopts the chosen one.
let startSavedStyle = null;
// Starting a new game replaces the slot, so the first tap only arms the action.
let newGameArmedUntil = 0;

/* ---------------- BUG ACTION TRACE ---------------- */
const BUG_ACTION_LIMIT = 30;
let bugActionTrace = [];
function recordBugAction(action, details = {}) {
  let safeDetails = {};
  try {
    safeDetails = JSON.parse(JSON.stringify(details), (key, value) => {
      const privateKey = /(^|_)(email|e-mail|password|pass|token|secret|code|cloudCode|syncCode|remoteCode|playerName|ownerName|customerName|staffName|restaurantName|name)$/i.test(key);
      return privateKey ? '[redacted]' : value;
    });
  }
  catch (e) { safeDetails = { details: '[não serializável]' }; }
  bugActionTrace.push({
    at: new Date().toISOString(),
    action: String(action || 'unknown').slice(0, 80),
    details: safeDetails
  });
  if (bugActionTrace.length > BUG_ACTION_LIMIT) bugActionTrace.shift();
}

/* ---------------- SAVE / LOAD ---------------- */
// Bump SAVE_VERSION whenever the persisted shape changes and register the
// matching upgrade step in SAVE_MIGRATIONS. The storage key itself must never
// change: keeping it stable is what lets old saves meet new code.
const SAVE_VERSION = 9;
const APP_VERSION = 'v17';
const SAVE_SLOT_COUNT = 3;
const SAVE_SLOT_KEY = 'sabor-e-cia-save-slot';
const ACTIVE_SLOT_KEY = 'sabor-e-cia-active-slot-v1';
let activeSaveSlot = 1;
let activeSlotRevision = 0;

function slotKey(slot) { return slot === 1 ? SAVE_KEY : `${SAVE_SLOT_KEY}-${slot}-v1`; }
function normalizeSaveSlot(slot) { return clamp(Math.round(Number(slot) || 1), 1, SAVE_SLOT_COUNT); }
function readActiveSlot() {
  try { activeSaveSlot = normalizeSaveSlot(localStorage.getItem(ACTIVE_SLOT_KEY)); }
  catch (e) { activeSaveSlot = 1; }
  return activeSaveSlot;
}
function setActiveSlot(slot) {
  activeSaveSlot = normalizeSaveSlot(slot);
  activeSlotRevision++;
  try { localStorage.setItem(ACTIVE_SLOT_KEY, String(activeSaveSlot)); } catch (e) { /* ignore */ }
}
function slotReadKeys(slot) {
  const key = slotKey(slot);
  return [key, key + '-tmp', key + '-backup', key + '-backup-2'];
}

const SAVE_BACKUP_KEY = () => slotKey(activeSaveSlot) + '-backup';
const SAVE_BACKUP_KEY_2 = () => slotKey(activeSaveSlot) + '-backup-2';
const SAVE_TEMP_KEY = () => slotKey(activeSaveSlot) + '-tmp';
const SAVE_CORRUPT_KEY = () => slotKey(activeSaveSlot) + '-corrupt';
const SAVE_READ_KEYS = () => slotReadKeys(activeSaveSlot);

// Each entry upgrades a save from its key version to key + 1. Steps must be
// additive and defensive: old saves simply lack fields that did not exist yet,
// so every new field needs a default instead of making the whole save invalid.
const SAVE_MIGRATIONS = {
  // v6 kept a single flat restaurant. v7 stores one snapshot per branch.
  6: (data) => {
    if (Array.isArray(data.stores) && data.stores.length) return data;
    return {
      ...data,
      stores: [{ ...data, version: undefined }],
      storeIndex: 0,
      franchises: Math.max(0, Math.round(Number(data.franchises) || 0))
    };
  },
  // v8 adds a player-chosen price tier per dish. Missing entries simply mean
  // "base price", so old branches keep working and only gain the new field.
  7: (data) => {
    if (!Array.isArray(data.stores)) return data;
    return {
      ...data,
      stores: data.stores.map((store) => (
        store && typeof store === 'object'
          ? { ...store, prices: { ...(store.prices || {}) } }
          : store
      ))
    };
  },
  // v9 introduces restaurant concepts. Older stores become the classic house;
  // sanitizeStore also fills the field defensively for cloud saves.
  8: (data) => {
    if (!Array.isArray(data.stores)) return data;
    return {
      ...data,
      stores: data.stores.map((store) => (
        store && typeof store === 'object'
          ? { ...store, style: restaurantStyle(store.style).id }
          : store
      ))
    };
  }
};

function migrateSave(data) {
  const rawVersion = Math.floor(Number(data.version));
  const version = Number.isFinite(rawVersion) && rawVersion > 0 ? rawVersion : 1;
  if (version >= SAVE_VERSION) return data;
  let working = data;
  for (let v = version; v < SAVE_VERSION; v++) {
    const step = SAVE_MIGRATIONS[v];
    if (step) working = step(working) || working;
  }
  return { ...working, version: SAVE_VERSION };
}
function parseStoredSave(raw) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    // A save with no known shape is foreign/corrupt; keep it untouched and
    // let the player start fresh instead of crashing the game.
    if (
      !Array.isArray(data.stores) &&
      !Array.isArray(data.furniture) &&
      !Number.isFinite(Math.floor(Number(data.version)))
    ) return null;
    return migrateSave(data);
  } catch (e) { return null; }
}
function isUsableStoredSave(raw) {
  const data = parseStoredSave(raw);
  if (!data) return false;
  if (Array.isArray(data.stores) && data.stores.length) return true;
  return Array.isArray(data.furniture) || Number.isFinite(Number(data.day));
}
// If the main slot was damaged, promote the newest readable backup so the
// next autosave does not overwrite the only good copy.
function healSaveFromFallback(data, slot = activeSaveSlot) {
  slot = normalizeSaveSlot(slot);
  try {
    const primary = slotKey(slot);
    if (parseStoredSave(localStorage.getItem(primary))) return;
    const damaged = localStorage.getItem(primary);
    if (damaged) localStorage.setItem(primary + '-corrupt', damaged);
    localStorage.setItem(primary, JSON.stringify(data));
  } catch (e) { /* storage can be unavailable in private mode */ }
}
function hasSave() {
  return !!readSave();
}
function readSave(slot = activeSaveSlot) {
  slot = normalizeSaveSlot(slot);
  let invalidPrimary = null;
  const primary = slotKey(slot);
  for (const key of slotReadKeys(slot)) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (e) { return null; }
    if (!raw) continue;
    const data = parseStoredSave(raw);
    if (data) {
      if (key !== primary) healSaveFromFallback(data, slot);
      return data;
    }
    if (key === primary) invalidPrimary = raw;
  }
  if (invalidPrimary) {
    // Preserve the unreadable payload for diagnostics instead of deleting it.
    try { localStorage.setItem(primary + '-corrupt', invalidPrimary); } catch (e) { /* ignore */ }
  }
  return null;
}
// Persist a serialized save with the same backup rotation used by the game.
// Kept separate so a save downloaded from the cloud can replace the local slot
// without needing the full game state to be live.
function persistSaveJSON(json, slot = activeSaveSlot) {
  slot = normalizeSaveSlot(slot);
  // Rotate the last readable save before replacing it. If an update ever
  // writes a broken save, the previous snapshot still opens next time.
  // Backups are best effort: a full storage quota must not block the main
  // save from being written.
  try {
    const primary = slotKey(slot);
    const previous = localStorage.getItem(primary);
    if (previous && previous !== json && isUsableStoredSave(previous)) {
      const backup = localStorage.getItem(primary + '-backup');
      if (backup) localStorage.setItem(primary + '-backup-2', backup);
      localStorage.setItem(primary + '-backup', previous);
    }
  } catch (e) { /* keep going with the primary slot */ }
  // Write through a temp key so a failure never leaves a half-written save.
  const tempKey = slotKey(slot) + '-tmp';
  try { localStorage.setItem(tempKey, json); } catch (e) { /* optional */ }
  localStorage.setItem(slotKey(slot), json);
  try { localStorage.removeItem(tempKey); } catch (e) { /* optional */ }
}
function makeSaveSnapshot() {
  if (!state.started) return null;
  snapshotActiveStore();
  return {
    version: SAVE_VERSION,
    restaurantName: state.restaurantName,
    muted: state.muted,
    francos: Math.round(state.francos),
    franchises: Math.max(0, state.stores.length - 1),
    franchisePerks: { ...state.franchisePerks },
    franchiseExchanged: Math.round(state.franchiseExchanged),
    storeIndex: state.storeIndex,
    stores: state.stores,
    savedAt: Date.now()
  };
}
function writeSave() {
  if (!state.started) return;
  try {
    const data = makeSaveSnapshot();
    if (!data) return;
    persistSaveJSON(JSON.stringify(data));
    state.saveTimer = 0;
    scheduleCloudSave();
  } catch (e) { /* storage can be unavailable in private mode */ }
}
async function deleteSave() {
  const slot = activeSaveSlot;
  try {
    for (const key of [...slotReadKeys(slot), `${slotKey(slot)}-corrupt`]) {
      localStorage.removeItem(key);
    }
  } catch (e) { /* ignore */ }
  // Keep the cloud copy in sync with "Apagar progresso". The sync code lives
  // in this browser, so the deletion can be sent even when the panel itself is
  // closed. If the network is down, remember the intent for the next sync.
  if (cloudConfigured() && getCloudState().code) {
    markCloudDeletePending(slot);
    try {
      const removed = await deleteCloudSave({ slot });
      if (removed) clearCloudDeletePending(slot);
    } catch (e) {
      markCloudDeletePending(slot);
    }
  }
}
function emptyStoreStats() {
  return { served: 0, angry: 0, earned: 0, spent: 0, built: 0, hired: 0 };
}
// A brand-new branch starts from the same base as the main restaurant, with
// the permanent Capital de Giro perk applied. It is independent from every
// other store: only one store is ever loaded into the 3D scene at a time.
function makeFreshStore(label, styleId = DEFAULT_RESTAURANT_STYLE) {
  const style = restaurantStyle(styleId).id;
  return {
    label,
    style,
    expansion: 0,
    kitchen: 0,
    money: 420 + franchisePerkLevel('capital') * 250,
    infiniteMoney: false,
    uniforms: [],
    uniform: 'default',
    reputation: 2.2,
    day: 1,
    dayTime: 0,
    criticVisits: { 4: false, 5: false },
    recipeResearch: { active: null, remainingDays: 0, learned: {}, stationBonuses: {} },
    upgrades: { speed: 0, price: 0, marketing: 0 },
    menu: fullDefaultMenu(style),
    unlockedDishes: fullDefaultUnlockedDishes(style),
    prices: {},
    furniture: INITIAL_LAYOUT.map((d) => ({ id: uid('f'), type: d.type, x: d.x, z: d.z })),
    staff: [],
    reviews: [],
    stats: emptyStoreStats()
  };
}
function sanitizeReviews(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && typeof r.pt === 'string' && typeof r.en === 'string')
    .slice(0, 12)
    .map((r) => ({
      id: r.id || uid('r'),
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 24) : 'Cliente',
      icon: typeof r.icon === 'string' ? r.icon.slice(0, 4) : '💬',
      profilePt: typeof r.profilePt === 'string' ? r.profilePt.slice(0, 20) : 'Cliente',
      profileEn: typeof r.profileEn === 'string' ? r.profileEn.slice(0, 20) : 'Guest',
      tone: ['rave', 'praise', 'mixed', 'complain', 'angry'].includes(r.tone) ? r.tone : 'mixed',
      stars: clamp(Math.round(Number(r.stars) || 3), 1, 5),
      day: Math.max(1, Math.round(Number(r.day) || 1)),
      pt: r.pt.slice(0, 240),
      en: r.en.slice(0, 240)
    }));
}
function sanitizeFurnitureList(list) {
  const legacyType = (type) => (type === 'stove' ? 'grill' : type);
  if (!Array.isArray(list)) return [];
  return list
    .filter((f) => f && BUILD_ITEMS[legacyType(f.type)] && Number.isFinite(f.x) && Number.isFinite(f.z))
    .map((f) => ({
      id: f.id || uid('f'), type: legacyType(f.type), x: f.x, z: f.z,
      rot: Number.isFinite(f.rot) ? f.rot : 0
    }));
}
function sanitizeStore(raw, index) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const styleId = restaurantStyle(r.style).id;
  const uniforms = Array.isArray(r.uniforms) ? r.uniforms.filter((id) => !!UNIFORM_BY_ID[id]) : [];
  const upgrades = {
    speed: clamp(Math.round(r.upgrades?.speed || 0), 0, 5),
    price: clamp(Math.round(r.upgrades?.price || 0), 0, 5),
    marketing: clamp(Math.round(r.upgrades?.marketing || 0), 0, 5)
  };
  const menu = {};
  const defaultMenu = fullDefaultMenu(styleId);
  for (const d of DISHES) {
    menu[d.id] = dishMatchesStyle(d, styleId)
      ? (r.menu && r.menu[d.id] !== undefined ? !!r.menu[d.id] : !!defaultMenu[d.id])
      : false;
  }
  const unlockedDishes = fullDefaultUnlockedDishes(styleId);
  if (r.unlockedDishes && typeof r.unlockedDishes === 'object') {
    for (const d of dishesForStyle(styleId)) {
      if (r.unlockedDishes[d.id] !== undefined) unlockedDishes[d.id] = !!r.unlockedDishes[d.id];
    }
  }
  const reputationForLegacy = clamp(Number(r.reputation) || 2.2, 0.5, 5);
  for (const d of dishesForStyle(styleId)) {
    if (dishUnlockStars(d.id) <= Math.floor(reputationForLegacy)) unlockedDishes[d.id] = true;
  }
  const prices = {};
  for (const d of DISHES) {
    prices[d.id] = clamp(Math.round(Number(r.prices?.[d.id]) || 0), 0, PRICE_LEVELS.length - 1);
  }
  const stats = emptyStoreStats();
  for (const key of Object.keys(stats)) stats[key] = Math.max(0, Number(r.stats?.[key]) || 0);
  const visits = r.criticVisits && typeof r.criticVisits === 'object' ? r.criticVisits : {};
  const researchRaw = r.recipeResearch && typeof r.recipeResearch === 'object' ? r.recipeResearch : {};
  const learned = {};
  if (researchRaw.learned && typeof researchRaw.learned === 'object') {
    for (const d of DISHES) if (researchRaw.learned[d.id]) learned[d.id] = true;
  }
  const stationBonuses = {};
  if (researchRaw.stationBonuses && typeof researchRaw.stationBonuses === 'object') {
    for (const station of Object.keys(MACHINES || {})) {
      if (researchRaw.stationBonuses[station]) stationBonuses[station] = true;
    }
  }
  const activeDish = DISH_BY_ID[researchRaw.active] ? researchRaw.active : null;
  const recipeResearch = {
    active: activeDish,
    remainingDays: activeDish ? clamp(Math.round(Number(researchRaw.remainingDays) || 0), 1, 3) : 0,
    learned,
    stationBonuses
  };
  const label = index === 0
    ? 'Matriz'
    : (typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 24) : 'Filial ' + index);
  return {
    label,
    style: styleId,
    expansion: clamp(Math.round(Number(r.expansion) || 0), 0, EXPANSIONS.length),
    kitchen: clamp(Math.round(Number(r.kitchen) || 0), 0, KITCHEN_EXPANSIONS.length),
    money: Number.isFinite(r.money) ? Math.max(0, r.money) : 420 + franchisePerkLevel('capital') * 250,
    infiniteMoney: !!r.infiniteMoney,
    uniforms,
    uniform: uniforms.includes(r.uniform) ? r.uniform : 'default',
    reputation: clamp(Number(r.reputation) || 2.2, 0.5, 5),
    day: Math.max(1, Math.round(r.day || 1)),
    dayTime: clamp(Number(r.dayTime) || 0, 0, 0.75),
    criticVisits: { 4: !!visits[4], 5: !!visits[5] },
    recipeResearch,
    upgrades,
    menu,
    unlockedDishes,
    prices,
    furniture: sanitizeFurnitureList(r.furniture),
    staff: Array.isArray(r.staff)
      ? r.staff.filter((s) => s && STAFF_DEFS[s.role])
        .map((s) => {
          const def = STAFF_DEFS[s.role];
          return {
            id: s.id || uid('s'), role: s.role,
            name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 24) : pick(STAFF_NAMES),
            personality: typeof s.personality === 'string' ? s.personality : pickStaffPersonality(s.role),
            salary: clamp(Math.round(Number(s.salary) || def.salary), Math.max(1, Math.round(def.salary * 0.7)), Math.round(def.salary * 1.5))
          };
        })
      : [],
    reviews: sanitizeReviews(r.reviews),
    stats
  };
}
function snapshotStore(label = state.storeLabel) {
  return {
    label: label || 'Matriz',
    style: state.style,
    expansion: state.expansion,
    kitchen: state.kitchen,
    money: Math.round(state.money),
    infiniteMoney: !!state.infiniteMoney,
    uniforms: [...state.uniforms],
    uniform: state.uniform,
    reputation: state.reputation,
    day: state.day,
    dayTime: state.dayTime,
    criticVisits: { ...state.criticVisits },
    recipeResearch: {
      active: state.recipeResearch?.active || null,
      remainingDays: Math.max(0, Math.round(Number(state.recipeResearch?.remainingDays) || 0)),
      learned: { ...(state.recipeResearch?.learned || {}) },
      stationBonuses: { ...(state.recipeResearch?.stationBonuses || {}) }
    },
    upgrades: { ...state.upgrades },
    menu: { ...state.menu },
    unlockedDishes: { ...state.unlockedDishes },
    prices: { ...state.prices },
    furniture: state.furniture.map((f) => ({ id: f.id, type: f.type, x: f.x, z: f.z, rot: f.rot || 0 })),
    staff: state.staff.map((s) => ({
      id: s.id, role: s.role, name: s.name,
      personality: s.personality || pickStaffPersonality(s.role),
      salary: staffSalary(s)
    })),
    reviews: (state.reviews || []).map((r) => ({ ...r })),
    stats: { ...state.stats }
  };
}
function snapshotActiveStore() {
  if (!Array.isArray(state.stores)) state.stores = [];
  state.stores[state.storeIndex] = snapshotStore(state.storeLabel);
  state.franchises = Math.max(0, state.stores.length - 1);
}
function hydrateStore(store) {
  state.storeLabel = store.label;
  state.style = restaurantStyle(store.style).id;
  state.expansion = store.expansion;
  state.kitchen = clamp(Math.round(Number(store.kitchen) || 0), 0, KITCHEN_EXPANSIONS.length);
  state.money = store.money;
  state.infiniteMoney = store.infiniteMoney;
  state.uniforms = [...store.uniforms];
  state.uniform = store.uniform;
  state.reputation = store.reputation;
  state.day = store.day;
  state.dayTime = store.dayTime;
  state.criticVisits = { 4: !!store.criticVisits?.[4], 5: !!store.criticVisits?.[5] };
  const research = store.recipeResearch || {};
  state.recipeResearch = {
    active: research.active || null,
    remainingDays: Math.max(0, Math.round(Number(research.remainingDays) || 0)),
    learned: { ...(research.learned || {}) },
    stationBonuses: { ...(research.stationBonuses || {}) }
  };
  criticCooldownUntil = 0;
  state.upgrades = { ...store.upgrades };
  state.menu = { ...store.menu };
  state.unlockedDishes = { ...store.unlockedDishes };
  state.prices = { ...store.prices };
  state.furniture = store.furniture.map((f) => ({ ...f }));
  state.staff = store.staff.map((s) => ({ ...s }));
  state.reviews = (store.reviews || []).map((r) => ({ ...r }));
  state.stats = { ...store.stats };
  state.dayStats = { served: 0, angry: 0, earned: 0, spent: 0, salaries: 0, repStart: state.reputation, reviews: [] };
  state.dayStartRep = state.reputation;
  state.closing = false;
  state.spawnStopped = false;
  state.spawnTimer = 0.7;
  state.summaryOpen = false;
  state.franchiseConfirm = false;
  state.buildMode = false;
  state.buildType = null;
  state.editMode = false;
  state.editMoving = false;
  state.editSelected = null;
  state.editAdvanced = false;
  state.saveTimer = 0;
}
function applySave(data) {
  state.francos = Math.max(0, Math.round(Number(data.francos) || 0));
  state.franchisePerks = {};
  for (const perk of FRANCHISE.perks) {
    const level = clamp(Math.round(Number(data.franchisePerks?.[perk.id]) || 0), 0, perk.max);
    if (level > 0) state.franchisePerks[perk.id] = level;
  }
  state.franchiseExchanged = Math.max(0, Math.round(Number(data.franchiseExchanged) || 0));
  state.franchiseConfirm = false;
  // Audio preferences live in their own settings key. Older saves stored the
  // flag here, so keep it as a fallback when no settings exist yet.
  if (!readSettings() && typeof data.muted === 'boolean') state.muted = !!data.muted;
  state.restaurantName = data.restaurantName
    ? sanitizeRestaurantName(data.restaurantName)
    : state.restaurantName;

  // Version 7 keeps a full snapshot for every store. Legacy saves hold a
  // single flat restaurant, which becomes the main store.
  const stores = Array.isArray(data.stores) && data.stores.length
    ? data.stores.map((raw, i) => sanitizeStore(raw, i))
    : [sanitizeStore({ ...data, label: 'Matriz' }, 0)];
  const franchiseCount = Math.max(0, Math.round(Number(data.franchises) || (stores.length - 1)));
  while (stores.length < franchiseCount + 1) stores.push(makeFreshStore('Filial ' + stores.length));
  if (stores.length > franchiseCount + 1) stores.length = franchiseCount + 1;
  state.stores = stores;
  state.franchises = stores.length - 1;
  state.storeIndex = clamp(Math.round(Number(data.storeIndex) || 0), 0, stores.length - 1);
  hydrateStore(stores[state.storeIndex]);
  state.franchiseStyle = state.style;
}

// Replace the local slot with a save downloaded from the cloud. The game
// restarts from it when already running, otherwise the start screen refreshes.
function adoptCloudSave(data, slot = activeSaveSlot) {
  slot = normalizeSaveSlot(slot);
  if (!data) return false;
  const parsed = parseStoredSave(JSON.stringify(data));
  if (!parsed) {
    toast('O save da nuvem está inválido e não foi aplicado.', 'bad', '☁️');
    return false;
  }
  try {
    persistSaveJSON(JSON.stringify(parsed), slot);
  } catch (e) {
    toast('Não foi possível gravar o save da nuvem neste navegador.', 'bad', '☁️');
    return false;
  }
  if (slot !== activeSaveSlot) return true;
  if (state.started) startGame(true);
  else updateStartInfo();
  return true;
}

/* ---------------- SETTINGS / RESTAURANT NAME ---------------- */
const MUSIC_TRACK_IDS = new Set(MUSIC_TRACKS.map((track) => track.id));
function normalizeMusicTrack(value) {
  return value === 'auto' || MUSIC_TRACK_IDS.has(value) ? value : 'auto';
}
function readSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch (e) { return null; }
}
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      muted: state.muted,
      musicTrack: state.musicTrack,
      quality: state.quality,
      customerWaitMinutes: state.customerWaitMinutes,
      language: state.language,
      restaurantName: state.restaurantName
    }));
  } catch (e) { /* storage can be unavailable in private mode */ }
}
function loadSettings() {
  const data = readSettings();
  if (data) {
    state.muted = !!data.muted;
    state.musicTrack = normalizeMusicTrack(data.musicTrack);
    state.quality = data.quality === 'performance' ? 'performance' : 'quality';
    state.language = LANGUAGES.some((l) => l.id === data.language) ? data.language : DEFAULT_LANGUAGE;
    state.customerWaitMinutes = [1, 2, 5].includes(Number(data.customerWaitMinutes)) ? Number(data.customerWaitMinutes) : 2;
    if (data.restaurantName) state.restaurantName = sanitizeRestaurantName(data.restaurantName);
  } else {
    // First run after the settings split: inherit the old in-save audio flag.
    const save = readSave();
    if (save && typeof save.muted === 'boolean') state.muted = !!save.muted;
  }
  sfx.muted = state.muted;
  music.setMuted(state.muted);
}
let signTimer = 0;
function syncNameInputs(source = null) {
  $$('.restaurant-name-input').forEach((input) => {
    if (input !== source) input.value = state.restaurantName;
  });
  $$('.restaurant-name-count').forEach((el) => {
    el.textContent = `${state.restaurantName.length}/${MAX_RESTAURANT_NAME}`;
  });
}
function applyRestaurantName(value, { source = null, persist = true } = {}) {
  state.restaurantName = sanitizeRestaurantName(value);
  const brand = $('#brandTitle');
  if (brand) {
    brand.textContent = state.restaurantName;
    brand.title = state.restaurantName;
  }
  const manageTitle = $('#manageTitle');
  if (manageTitle) manageTitle.textContent = state.restaurantName;
  document.title = state.started
    ? `${state.restaurantName} — ${GAME_NAME}`
    : `${GAME_NAME} — Simulador de restaurante`;
  syncNameInputs(source);
  clearTimeout(signTimer);
  signTimer = setTimeout(() => drawSign(state.restaurantName, state.style), 90);
  if (persist) {
    saveSettings();
    if (state.started) writeSave();
  }
}

/* ============================================================
   NAVIGATION GRID + A* PATHFINDING
   ============================================================ */
// The grid covers the base room plus the east wing so expansions can open
// new walkable areas without reallocating the pathfinding buffers.
const NAV = { cell: 0.5, minX: -20.55, maxX: 20.55, minZ: -19.35, maxZ: 17.75 };
// Character bodies are wider than a grid cell, so footprints are inflated a
// little. This keeps shoulders and trays from clipping through counters,
// tables and machines while still leaving the designed aisles walkable.
const NAV_CLEARANCE = 0.16;
NAV.cols = Math.round((NAV.maxX - NAV.minX) / NAV.cell);
NAV.rows = Math.round((NAV.maxZ - NAV.minZ) / NAV.cell);
const NAV_N = NAV.cols * NAV.rows;
const navStaff = new Uint8Array(NAV_N);
const navCust = new Uint8Array(NAV_N);
const navStaffTmp = new Uint8Array(NAV_N);
const navCustTmp = new Uint8Array(NAV_N);
const FIXED_BLOCKS = [
  { x1: -5.5, x2: 5.5, z1: -6.45, z2: -5.0 },     // service counter
  { x1: -11.75, x2: -10.0, z1: -9.4, z2: -7.9 },   // fridge
  { x1: 9.7, x2: 11.45, z1: -9.4, z2: -7.8 }       // prep table
];
function getFixedBlocks() {
  const blocks = FIXED_BLOCKS.slice();
  // Bar stools and the potted plants by the entrance are real furniture too:
  // give them footprints so paths never cut through them.
  for (const { x, z } of COUNTER_STOOLS) {
    blocks.push({ x1: x - 0.34, x2: x + 0.34, z1: z - 0.34, z2: z + 0.34 });
  }
  blocks.push({ x1: -3.72, x2: -2.88, z1: 10.78, z2: 11.62 });
  blocks.push({ x1: 2.88, x2: 3.72, z1: 10.78, z2: 11.62 });
  if (state.style === 'french') {
    // Leaning chalkboard against the west wall.
    blocks.push({ x1: -11.75, x2: -11.22, z1: 6.82, z2: 8.38 });
  }
  if (state.kitchen > 0) {
    // Stainless counters against the current far wall of the kitchen.
    const farZ = -9.95 - KITCHEN_DEPTH * state.kitchen;
    blocks.push({ x1: -10.35, x2: -4.05, z1: farZ + 0.3, z2: farZ + 1.35 });
    blocks.push({ x1: 4.05, x2: 10.35, z1: farZ + 0.3, z2: farZ + 1.35 });
  }
  return blocks;
}
const CUSTOMER_MIN_Z = -4.62;

function cellX(ix) { return NAV.minX + (ix + 0.5) * NAV.cell; }
function cellZ(iz) { return NAV.minZ + (iz + 0.5) * NAV.cell; }
function worldToCell(x, z) {
  return {
    ix: clamp(Math.floor((x - NAV.minX) / NAV.cell), 0, NAV.cols - 1),
    iz: clamp(Math.floor((z - NAV.minZ) / NAV.cell), 0, NAV.rows - 1)
  };
}
function inNavBounds(x, z) {
  return x > NAV.minX + 0.1 && x < NAV.maxX - 0.1 && z > NAV.minZ + 0.1 && z < NAV.maxZ - 0.1;
}
function markRect(arr, x, z, hx, hz) {
  const x1 = x - hx, x2 = x + hx, z1 = z - hz, z2 = z + hz;
  for (let iz = 0; iz < NAV.rows; iz++) {
    const cz = cellZ(iz);
    if (cz < z1 || cz > z2) continue;
    for (let ix = 0; ix < NAV.cols; ix++) {
      const cx = cellX(ix);
      if (cx >= x1 && cx <= x2) arr[iz * NAV.cols + ix] = 1;
    }
  }
}
function markCircle(arr, x, z, r) {
  const r2 = r * r;
  for (let iz = 0; iz < NAV.rows; iz++) {
    const cz = cellZ(iz);
    if (Math.abs(cz - z) > r) continue;
    for (let ix = 0; ix < NAV.cols; ix++) {
      const cx = cellX(ix);
      if ((cx - x) ** 2 + (cz - z) ** 2 <= r2) arr[iz * NAV.cols + ix] = 1;
    }
  }
}
function clearWalkRect(arr, x1, x2, z1, z2) {
  for (let iz = 0; iz < NAV.rows; iz++) {
    const cz = cellZ(iz);
    if (cz < z1 || cz > z2) continue;
    for (let ix = 0; ix < NAV.cols; ix++) {
      const cx = cellX(ix);
      if (cx >= x1 && cx <= x2) arr[iz * NAV.cols + ix] = 0;
    }
  }
}
// Walkable footprints of each expansion wing. x starts past 12.25 so the
// base room (up to 11.75) and the wing never touch except at the doorway.
const EXPANSION_ZONES = {
  1: [{ x1: 12.25, x2: 20.05, z1: 0.55, z2: 9.45 }],
  2: [{ x1: 12.25, x2: 20.05, z1: -6.75, z2: 0.55 }],
  3: [{ x1: 12.25, x2: 20.05, z1: 9.6, z2: 17.3 }],
  4: [{ x1: -20.05, x2: -12.25, z1: -2.05, z2: 9.45 }],
  5: [{ x1: -11.75, x2: 11.75, z1: 12.2, z2: 17.3 }]
};
function paintWalkable(arr) {
  arr.fill(1);
  // Base room. The kitchen annex is opened separately below so the walkable
  // grid does not leak into the city backdrop.
  clearWalkRect(arr, -11.75, 11.75, -9.75, 11.75);
  if (state.kitchen >= 1) {
    for (let stage = 1; stage <= state.kitchen; stage++) {
      const z2 = -9.95 - KITCHEN_DEPTH * (stage - 1);
      const z1 = z2 - KITCHEN_DEPTH;
      clearWalkRect(arr, -11.75, 11.75, z1, z2);
    }
  }
  if (state.expansion >= 1) {
    // Doorway cut into the east half-wall.
    clearWalkRect(arr, 11.4, 12.3, 1.2, 6.8);
    for (let stage = 1; stage <= state.expansion; stage++) {
      for (const zone of EXPANSION_ZONES[stage] || []) {
        clearWalkRect(arr, zone.x1, zone.x2, zone.z1, zone.z2);
      }
    }
    // Opening from the veranda into the terrace (stage 3).
    if (state.expansion >= 3) clearWalkRect(arr, 14.3, 18.7, 9.0, 10.1);
    // Doorway into the noble hall (stage 4) and the front plaza (stage 5).
    if (state.expansion >= 4) clearWalkRect(arr, -12.3, -11.4, 1.2, 6.8);
    if (state.expansion >= 5) clearWalkRect(arr, -2.1, 2.1, 11.7, 12.4);
  }
}
function furnitureHalf(f) {
  if (isTableType(f.type)) {
    if (f.type === 'table2') return [0.78, 0.62];
    if (f.type === 'table6') return [1.12, 1.12];
    return [1.06, 1.06];
  }
  if (isStationType(f.type)) return [1.02, 0.92];
  switch (f.type) {
    case 'bench': return [1.08, 0.35];
    case 'fountain': return [0.9, 0.9];
    case 'piano': return [1.05, 0.45];
    case 'aquarium': return [0.95, 0.4];
    case 'fireplace': return [1.0, 0.42];
    case 'wineRack': return [0.85, 0.3];
    case 'chandelier': return [0.45, 0.45];
    case 'gazebo': return [1.15, 1.15];
    case 'torii': return [1.15, 0.38];
    case 'paperLantern': return [0.5, 0.35];
    case 'zenGarden': return [1.05, 0.75];
    case 'flowerCart': return [0.78, 0.42];
    case 'cheeseTrolley': return [0.72, 0.44];
    case 'bistroAwning': return [1.15, 0.4];
    case 'plant': return [0.52, 0.52];
    default: return [0.44, 0.44];
  }
}
function buildBlockedArrays(extra, ignoreId = null) {
  paintWalkable(navStaffTmp);
  paintWalkable(navCustTmp);
  for (const b of getFixedBlocks()) {
    const hx = (b.x2 - b.x1) / 2 + NAV_CLEARANCE;
    const hz = (b.z2 - b.z1) / 2 + NAV_CLEARANCE;
    markRect(navStaffTmp, (b.x1 + b.x2) / 2, (b.z1 + b.z2) / 2, hx, hz);
    markRect(navCustTmp, (b.x1 + b.x2) / 2, (b.z1 + b.z2) / 2, hx, hz);
  }
  const base = ignoreId ? state.furniture.filter((f) => f.id !== ignoreId) : state.furniture;
  const all = extra ? base.concat([extra]) : base;
  for (const f of all) {
    const [hx, hz] = furnitureHalf(f);
    markRect(navStaffTmp, f.x, f.z, hx + NAV_CLEARANCE, hz + NAV_CLEARANCE);
    markRect(navCustTmp, f.x, f.z, hx + NAV_CLEARANCE, hz + NAV_CLEARANCE);
  }
  // Customers never enter the base kitchen, but the garden room to the east
  // is a dining area and stays open even though it shares the same z range.
  for (let iz = 0; iz < NAV.rows; iz++) {
    if (cellZ(iz) >= CUSTOMER_MIN_Z) continue;
    for (let ix = 0; ix < NAV.cols; ix++) {
      if (cellX(ix) < 11.75) navCustTmp[iz * NAV.cols + ix] = 1;
    }
  }
  return { staff: navStaffTmp, cust: navCustTmp };
}
function rebuildNav() {
  const arrays = buildBlockedArrays(null);
  navStaff.set(arrays.staff);
  navCust.set(arrays.cust);
  refreshActorPaths();
}
// A player can move or remove furniture while the staff is walking. Rebuild
// the active move paths so nobody keeps following a route that now crosses a
// newly placed table or machine. Direct door steps stay untouched because they
// intentionally travel through the non-walkable street area.
function refreshActorPaths() {
  if (!runtime || !Array.isArray(runtime.actors)) return;
  for (const actor of runtime.actors) {
    if (!actor || actor.pathDirect || !actor.pathGoal || !actor.path || !actor.path.length) continue;
    const next = findPath(actor.x, actor.z, actor.pathGoal.x, actor.pathGoal.z, actor.pathMode || actor.navMode);
    if (next.length) actor.path = next;
  }
}
function blockedCell(ix, iz, mode, arr) {
  if (ix < 0 || iz < 0 || ix >= NAV.cols || iz >= NAV.rows) return true;
  return arr[iz * NAV.cols + ix] === 1;
}
function blockedWorld(x, z, mode, arr = null) {
  const { ix, iz } = worldToCell(x, z);
  if (mode === 'customer' && z < CUSTOMER_MIN_Z && x < 11.75) return true;
  return blockedCell(ix, iz, mode, arr || (mode === 'customer' ? navCust : navStaff));
}
function nearestWalkable(ix, iz, arr) {
  if (!blockedCell(ix, iz, 'staff', arr)) return { ix, iz };
  for (let r = 1; r < 26; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const nx = ix + dx, nz = iz + dz;
        if (!blockedCell(nx, nz, 'staff', arr)) return { ix: nx, iz: nz };
      }
    }
  }
  return null;
}

class MinHeap {
  constructor() { this.items = []; }
  push(idx, f) {
    const a = this.items;
    a.push({ idx, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    if (!a.length) return null;
    const top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() { return this.items.length; }
}

function findPath(startX, startZ, endX, endZ, mode = 'staff') {
  const arr = mode === 'customer' ? navCust : navStaff;
  const s = worldToCell(startX, startZ);
  const e = worldToCell(endX, endZ);
  let start = blockedCell(s.ix, s.iz, mode, arr) ? nearestWalkable(s.ix, s.iz, arr) : s;
  let end = blockedCell(e.ix, e.iz, mode, arr) ? nearestWalkable(e.ix, e.iz, arr) : e;
  if (!start || !end) return [];
  if (dist2(cellX(end.ix), cellZ(end.iz), endX, endZ) > 0.9) return [];
  if (start.ix === end.ix && start.iz === end.iz) return [{ x: endX, z: endZ }];

  const g = new Float32Array(NAV_N).fill(Infinity);
  const parent = new Int32Array(NAV_N).fill(-1);
  const closed = new Uint8Array(NAV_N);
  const open = new MinHeap();
  const sIdx = start.iz * NAV.cols + start.ix;
  const eIdx = end.iz * NAV.cols + end.ix;
  const h = (ix, iz) => {
    const dx = Math.abs(ix - end.ix), dz = Math.abs(iz - end.iz);
    return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
  };
  g[sIdx] = 0;
  open.push(sIdx, h(start.ix, start.iz));
  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  let found = false;
  let guard = 0;
  while (open.size && guard++ < 12000) {
    const node = open.pop();
    if (!node) break;
    const idx = node.idx;
    if (closed[idx]) continue;
    closed[idx] = 1;
    if (idx === eIdx) { found = true; break; }
    const ix = idx % NAV.cols, iz = (idx / NAV.cols) | 0;
    for (const [dx, dz, cost] of dirs) {
      const nx = ix + dx, nz = iz + dz;
      if (blockedCell(nx, nz, mode, arr)) continue;
      if (dx !== 0 && dz !== 0) {
        if (blockedCell(ix + dx, iz, mode, arr) || blockedCell(ix, iz + dz, mode, arr)) continue;
      }
      const nIdx = nz * NAV.cols + nx;
      if (closed[nIdx]) continue;
      const ng = g[idx] + cost;
      if (ng < g[nIdx]) {
        g[nIdx] = ng;
        parent[nIdx] = idx;
        open.push(nIdx, ng + h(nx, nz));
      }
    }
  }
  if (!found) return [];
  const cells = [];
  let cur = eIdx;
  let safety = 0;
  while (cur !== -1 && safety++ < 5000) {
    cells.push({ x: cellX(cur % NAV.cols), z: cellZ((cur / NAV.cols) | 0) });
    if (cur === sIdx) break;
    cur = parent[cur];
  }
  cells.reverse();
  cells.push({ x: endX, z: endZ });
  return smoothPath(cells, mode, arr);
}

// Mirrors the success rule of beginTaskStep() for a move step. Staff AI checks
// this before claiming a job so a legacy/edited layout with a blocked route is
// skipped instead of looping forever in fail/cancel/retry.
function moveTargetReachable(actor, target, mode = actor.navMode) {
  if (!target) return false;
  if (dist2(actor.x, actor.z, target.x, target.z) < 1.0) return true;
  return findPath(actor.x, actor.z, target.x, target.z, mode).length > 0;
}

function hasLineOfSight(ax, az, bx, bz, mode, arr) {
  const d = dist2(ax, az, bx, bz);
  const steps = Math.max(2, Math.ceil(d / 0.22));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (blockedWorld(lerp(ax, bx, t), lerp(az, bz, t), mode, arr)) return false;
  }
  return true;
}
function smoothPath(points, mode, arr) {
  if (points.length <= 2) return points;
  const out = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && !hasLineOfSight(points[i].x, points[i].z, points[j].x, points[j].z, mode, arr)) j--;
    out.push(points[j]);
    i = j;
  }
  return out;
}

function floodReach(startX, startZ, arr) {
  const s = worldToCell(startX, startZ);
  const seen = new Uint8Array(NAV_N);
  const startCell = blockedCell(s.ix, s.iz, 'staff', arr) ? nearestWalkable(s.ix, s.iz, arr) : s;
  if (!startCell) return seen;
  const queue = new Int32Array(NAV_N);
  let head = 0, tail = 0;
  const sIdx = startCell.iz * NAV.cols + startCell.ix;
  queue[tail++] = sIdx; seen[sIdx] = 1;
  while (head < tail) {
    const idx = queue[head++];
    const ix = idx % NAV.cols, iz = (idx / NAV.cols) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx, nz = iz + dz;
      if (blockedCell(nx, nz, 'staff', arr)) continue;
      const nIdx = nz * NAV.cols + nx;
      if (!seen[nIdx]) { seen[nIdx] = 1; queue[tail++] = nIdx; }
    }
  }
  return seen;
}
function reachable(seen, x, z) {
  const c = worldToCell(x, z);
  return !!seen[c.iz * NAV.cols + c.ix];
}

function seatWorld(table, seat) {
  const rot = table.rot || 0;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  return {
    x: table.x + seat.x * cos + seat.z * sin,
    z: table.z - seat.x * sin + seat.z * cos
  };
}
function stoveFront(stove) {
  const rot = stove.rot || 0;
  return { x: stove.x + 1.35 * Math.sin(rot), z: stove.z + 1.35 * Math.cos(rot) };
}
function tablePlatePos(table, seat) {
  const rot = table.rot || 0;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  return {
    x: table.x + seat.plate[0] * cos + seat.plate[1] * sin,
    z: table.z - seat.plate[0] * sin + seat.plate[1] * cos
  };
}

function validateLayout(candidate, ignoreId = null) {
  const arrays = buildBlockedArrays(candidate || null, ignoreId);
  const custSeen = floodReach(DOOR.x, 10.55, arrays.cust);
  if (!reachable(custSeen, PAY.x, PAY.z)) return { ok: false, reason: 'O caixa precisa ficar acessível.' };
  const baseFurniture = ignoreId ? state.furniture.filter((f) => f.id !== ignoreId) : state.furniture;
  const tables = baseFurniture.filter((f) => isTableType(f.type));
  if (candidate && isTableType(candidate.type)) tables.push(candidate);
  for (const t of tables) {
    for (const seat of t.mesh ? t.mesh.userData.seats : t.seats) {
      const p = seatWorld(t, seat);
      if (!reachable(custSeen, p.x, p.z)) return { ok: false, reason: 'Uma cadeira ficaria sem acesso.' };
    }
  }
  const staffSeen = floodReach(0, -7.0, arrays.staff);
  if (!reachable(staffSeen, 0, 1.0)) return { ok: false, reason: 'A equipe ficaria presa na cozinha.' };
  const stations = baseFurniture.filter((f) => isStationType(f.type));
  if (candidate && isStationType(candidate.type)) stations.push(candidate);
  for (const s of stations) {
    const p = stoveFront(s);
    if (!reachable(staffSeen, p.x, p.z)) return { ok: false, reason: 'Uma máquina ficaria sem acesso.' };
  }
  return { ok: true, reason: '' };
}

/* ============================================================
   FURNITURE + BUILD SYSTEM
   ============================================================ */

const TABLE_SLOTS = [];
[-8, -4, 0, 4, 8].forEach((x) => [0, 4, 8].forEach((z) => TABLE_SLOTS.push({ x, z })));
const STOVE_SLOTS = [-8, -4, 0, 4, 8].map((x) => ({ x, z: KITCHEN_ROWS[0] }));
const DECOR_SLOTS = [];
for (let x = -10; x <= 10; x += 2) for (const z of [-3, 1, 5, 9]) DECOR_SLOTS.push({ x, z });

/* Each kitchen annex opens a new row of machine and decoration slots. */
const KITCHEN_STATION_SLOTS = [];
const KITCHEN_DECOR_SLOTS = [];
for (let stage = 1; stage <= KITCHEN_EXPANSIONS.length; stage++) {
  const z = KITCHEN_ROWS[stage] ?? (-11.8 - KITCHEN_DEPTH * (stage - 1));
  for (const x of [-8, -4, 0, 4, 8]) KITCHEN_STATION_SLOTS.push({ x, z, kitchen: stage });
  KITCHEN_DECOR_SLOTS.push({ x: -10.6, z, kitchen: stage });
  KITCHEN_DECOR_SLOTS.push({ x: 10.6, z, kitchen: stage });
}

/* Expansion slots stay hidden until their wing is open. `exp` is the stage
   required, so the build grid grows gradually with the restaurant. */
const EXPANSION_TABLE_SLOTS = [
  { exp: 1, x: 14, z: 3 }, { exp: 1, x: 18, z: 3 }, { exp: 1, x: 14, z: 7 }, { exp: 1, x: 18, z: 7 },
  { exp: 2, x: 14, z: -1.8 }, { exp: 2, x: 18, z: -1.8 }, { exp: 2, x: 14, z: -5.2 },
  { exp: 3, x: 13.8, z: 11.6 }, { exp: 3, x: 18.2, z: 11.6 }, { exp: 3, x: 13.8, z: 15.4 },
  { exp: 4, x: -17.5, z: 0.5 }, { exp: 4, x: -13.7, z: 0.5 },
  { exp: 4, x: -17.5, z: 4.2 }, { exp: 4, x: -13.7, z: 4.2 },
  { exp: 4, x: -17.5, z: 7.9 }, { exp: 4, x: -13.7, z: 7.9 },
  { exp: 5, x: -8, z: 13.3 }, { exp: 5, x: -4, z: 13.3 }, { exp: 5, x: 4, z: 13.3 }, { exp: 5, x: 8, z: 13.3 },
  { exp: 5, x: -8, z: 16.2 }, { exp: 5, x: 8, z: 16.2 }
];
const EXPANSION_STATION_SLOTS = [
  { exp: 2, x: 18, z: -5.6 },   // bar in the garden room
  { exp: 3, x: 18.2, z: 15.4 }  // dessert island on the terrace
];
const EXPANSION_DECOR_SLOTS = [
  { exp: 1, x: 16, z: 1.5 }, { exp: 1, x: 19.4, z: 8.8 }, { exp: 1, x: 12.75, z: 1.2 }, { exp: 1, x: 12.75, z: 8.6 },
  { exp: 2, x: 16, z: -0.2 }, { exp: 2, x: 19.25, z: -0.25 }, { exp: 2, x: 12.5, z: -6.5 },
  { exp: 3, x: 13.3, z: 13.5 }, { exp: 3, x: 16, z: 13.5 }, { exp: 3, x: 19.4, z: 13.5 },
  { exp: 4, x: -19.5, z: 1.8 }, { exp: 4, x: -19.5, z: 5.8 }, { exp: 4, x: -19.5, z: 8.8 },
  { exp: 4, x: -17.5, z: -1.3 }, { exp: 4, x: -13.7, z: -1.3 },
  { exp: 5, x: -10.6, z: 13.0 }, { exp: 5, x: 10.6, z: 13.0 },
  { exp: 5, x: -10.6, z: 16.6 }, { exp: 5, x: 10.6, z: 16.6 }, { exp: 5, x: 0, z: 16.8 }
];

const interactables = [];
const furnitureGroup = new THREE.Group();
world.add(furnitureGroup);
const expansionGroups = [];
const buildGroup = new THREE.Group();
buildGroup.visible = false;
world.add(buildGroup);
let buildMarkers = [];
let ghostGroup = null;
let ghostType = null;
let ghostSlot = null;
let ghostIgnoreId = null;
let validationCache = new Map();

const ghostMat = new THREE.MeshBasicMaterial({ color: '#74d68d', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide });
const ghostRingMat = new THREE.MeshBasicMaterial({ color: '#74d68d', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
const markerMatValid = new THREE.MeshBasicMaterial({ color: '#74d68d', transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide });
const markerMatBlocked = new THREE.MeshBasicMaterial({ color: '#ff6b5e', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
const markerMatPoor = new THREE.MeshBasicMaterial({ color: '#f5b942', transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide });

const editRing = new THREE.Mesh(
  new THREE.RingGeometry(0.62, 0.78, 36),
  new THREE.MeshBasicMaterial({ color: '#8fe3ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
);
editRing.rotation.x = -Math.PI / 2;
editRing.position.y = 0.05;
editRing.visible = false;
editRing.renderOrder = 6;
world.add(editRing);

const buildGrid = new THREE.GridHelper(24, 24, '#9ab59f', '#8aa08d');
buildGrid.position.set(0, 0.028, 1);
buildGrid.material.transparent = true;
buildGrid.material.opacity = 0.22;
buildGrid.material.depthWrite = false;
buildGroup.add(buildGrid);
function updateBuildGrid() {
  const north = state.kitchen > 0 ? -9.95 - KITCHEN_DEPTH * state.kitchen - 0.2 : -11;
  const south = state.expansion >= 5 ? 17.4 : 13;
  const length = south - north;
  buildGrid.position.z = (south + north) / 2;
  buildGrid.scale.z = length / 24;
  buildGrid.visible = state.editShowGrid;
}

function getBuildSlots(type) {
  let slots;
  if (isTableType(type)) slots = TABLE_SLOTS.concat(EXPANSION_TABLE_SLOTS);
  else if (isStationType(type)) slots = STOVE_SLOTS.concat(EXPANSION_STATION_SLOTS, KITCHEN_STATION_SLOTS);
  else slots = DECOR_SLOTS.concat(EXPANSION_DECOR_SLOTS, KITCHEN_DECOR_SLOTS);
  return slots.filter((s) => (s.exp || 0) <= state.expansion && (s.kitchen || 0) <= state.kitchen);
}
function isSlotOccupied(type, x, z, ignoreId = null) {
  const large = isTableType(type) || isStationType(type);
  for (const f of state.furniture) {
    if (ignoreId && f.id === ignoreId) continue;
    const d = dist2(x, z, f.x, f.z);
    if (large) {
      if (isTableType(f.type) || isStationType(f.type)) { if (d < 2.8) return true; }
      else if (d < 1.5) return true;
    } else {
      // Decorations may sit closer to tables; validateLayout still checks
      // that every chair and station stays reachable.
      if (isTableType(f.type) || isStationType(f.type)) { if (d < 1.7) return true; }
      else if (d < 1.25) return true;
    }
  }
  for (const b of getFixedBlocks()) {
    const cx = clamp(x, b.x1, b.x2), cz = clamp(z, b.z1, b.z2);
    if (dist2(x, z, cx, cz) < 1.05) return true;
  }
  return false;
}
function hasFunds(cost) {
  return state.infiniteMoney || state.money >= cost;
}
function spendMoney(cost) {
  if (state.infiniteMoney) return true;
  if (state.money < cost) return false;
  state.money -= cost;
  return true;
}
function validationKey(type, x, z, ignoreId = null) {
  return type + ':' + x.toFixed(2) + ':' + z.toFixed(2) + ':' + state.furniture.length + ':' + state.money + ':' + buildCost(type) + ':' + (ignoreId || '');
}
function checkPlacement(type, x, z, opts = {}) {
  const item = BUILD_ITEMS[type];
  if (!item) return { ok: false, reason: 'Item inválido.' };
  if ((item.expansion || 0) > state.expansion) {
    return { ok: false, reason: 'Disponível na expansão ' + item.expansion + '.' };
  }
  const slot = getBuildSlots(type).some((s) => Math.abs(s.x - x) < 0.01 && Math.abs(s.z - z) < 0.01);
  if (!slot) return { ok: false, reason: 'Posição fora da grade.' };
  const ignoreId = opts.ignoreId || null;
  if (isSlotOccupied(type, x, z, ignoreId)) return { ok: false, reason: 'Este espaço já está ocupado.' };
  const cost = buildCost(type);
  if (!opts.free && !hasFunds(cost)) return { ok: false, reason: 'Dinheiro insuficiente.' };
  const key = validationKey(type, x, z, ignoreId);
  if (validationCache.has(key)) return validationCache.get(key);
  const candidate = { type, x, z, rot: opts.rot || 0 };
  if (isTableType(type)) candidate.seats = tableSeatsFor(type);
  const res = validateLayout(candidate, ignoreId);
  const out = res.ok ? { ok: true, reason: '' } : { ok: false, reason: res.reason };
  validationCache.set(key, out);
  return out;
}
function nearestSlot(type, x, z) {
  let best = null, bestD = 1.75;
  for (const s of getBuildSlots(type)) {
    const d = dist2(x, z, s.x, s.z);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function makeFurnitureObject(def) {
  const f = { id: def.id || uid('f'), type: def.type, x: def.x, z: def.z, rot: def.rot || 0 };
  let mesh;
  if (isTableType(def.type)) {
    const seats = tableSeatsFor(def.type);
    mesh = makeTableMesh(seats);
    f.seats = seats.map((s, i) => ({
      id: i, side: s.side, x: s.x, z: s.z, rot: s.rot, plate: s.plate,
      customer: null, dish: null, dirty: false, dirtyMesh: null
    }));
    f.mesh = mesh;
    mesh.userData.seats = f.seats;
  } else if (isStationType(def.type)) {
    mesh = makeStationMesh(def.type);
    f.cook = null;
    f.ready = null;
    f.readyMesh = null;
    f.mesh = mesh;
  } else {
    mesh = makeDecorMesh(def.type);
  }
  mesh.position.set(def.x, 0, def.z);
  mesh.rotation.y = f.rot;
  if (isTableType(def.type) || isStationType(def.type)) f.label = createWorldLabel('stove');
  mesh.userData.interactive = { kind: isTableType(def.type) ? 'table' : def.type, ref: f };
  mesh.traverse((o) => { if (o.isMesh) { o.userData.interactive = mesh.userData.interactive; } });
  furnitureGroup.add(mesh);
  f.mesh = mesh;
  interactables.push(mesh);
  applyHaloVisibility(mesh);
  return f;
}

function addFurniture(type, x, z, opts = {}) {
  const item = BUILD_ITEMS[type];
  if (!item) return null;
  const cost = buildCost(type);
  if (!opts.free) {
    if (!hasFunds(cost)) { sfx.error(); toast('Dinheiro insuficiente para comprar ' + item.name + '.', 'bad', '💸'); return null; }
    const check = checkPlacement(type, x, z);
    if (!check.ok) { sfx.error(); toast(check.reason, 'bad', '🚫'); return null; }
    spendMoney(cost);
    state.stats.spent += cost;
    state.dayStats.spent += cost;
  }
  const f = makeFurnitureObject({ type, x, z });
  state.furniture.push(f);
  markShadowsDirty();
  reconcileMenu();
  rebuildNav();
  validationCache.clear();
  if (state.buildMode) refreshBuildMarkers();
  if (!opts.free) {
    state.stats.built++;
    sfx.build();
    spawnBuildDust(x, z);
    if (isStationType(type)) {
      toast(item.name + ' instalada! Ative as receitas no Cardápio.', 'good', item.icon);
      renderManageBody();
    } else {
      toast(item.name + ' adicionada ao restaurante!', 'good', item.icon);
    }
    updateHUD(true);
    writeSave();
  }
  return f;
}

function removeFurnitureObject(f) {
  if (!f) return;
  const idx = state.furniture.indexOf(f);
  if (idx >= 0) state.furniture.splice(idx, 1);
  const ii = interactables.indexOf(f.mesh);
  if (ii >= 0) interactables.splice(ii, 1);
  if (f.mesh) {
    furnitureGroup.remove(f.mesh);
    f.mesh.traverse((o) => { if (o.isMesh) disposeGeometrySafe(o); });
  }
  if (f.label) disposeLabel(f.label);
  markShadowsDirty();
  rebuildNav();
  validationCache.clear();
}

function clearFurniture() {
  for (const f of state.furniture.slice()) removeFurnitureObject(f);
  state.furniture.length = 0;
}

const INITIAL_LAYOUT = [
  { type: 'table', x: -8, z: 0 }, { type: 'table', x: -8, z: 8 },
  { type: 'table', x: 8, z: 0 }, { type: 'table', x: 8, z: 8 },
  { type: 'grill', x: -4, z: KITCHEN_ROWS[0] }, { type: 'oven', x: 4, z: KITCHEN_ROWS[0] },
  { type: 'plant', x: -10, z: 4 }, { type: 'plant', x: 10, z: 4 },
  { type: 'lamp', x: -10, z: -2 }, { type: 'lamp', x: 10, z: -2 }
];
function buildInitialFurniture() {
  for (const def of INITIAL_LAYOUT) {
    const f = makeFurnitureObject({ ...def });
    state.furniture.push(f);
  }
  markShadowsDirty();
  reconcileMenu();
  rebuildNav();
  validationCache.clear();
}

function rebuildFurnitureFromState() {
  for (const f of state.furniture.slice()) removeFurnitureObject(f);
  state.furniture.length = 0;
  for (const def of state.furnitureDefs || []) {
    const f = makeFurnitureObject({ ...def });
    state.furniture.push(f);
  }
  rebuildNav();
  validationCache.clear();
}

/* ---------------- BUILD GHOST + MARKERS ---------------- */
function clearGhost() {
  if (ghostGroup) {
    world.remove(ghostGroup);
    ghostGroup.traverse((o) => { if (o.isMesh) disposeGeometrySafe(o); });
    ghostGroup = null;
  }
  ghostType = null;
  ghostSlot = null;
  ghostIgnoreId = null;
}
function makeGhost(type, ignoreId = null) {
  clearGhost();
  ghostType = type;
  ghostIgnoreId = ignoreId;
  let model;
  if (isTableType(type)) model = makeTableMesh(tableSeatsFor(type));
  else if (isStationType(type)) model = makeStationMesh(type);
  else model = makeDecorMesh(type);
  ghostGroup = new THREE.Group();
  ghostGroup.add(model);
  ghostGroup.traverse((o) => {
    if (o.isMesh) {
      o.material = ghostMat;
      o.castShadow = false;
      o.receiveShadow = false;
      o.renderOrder = 4;
    }
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.12, 32), ghostRingMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.renderOrder = 5;
  ghostGroup.add(ring);
  ghostGroup.visible = false;
  world.add(ghostGroup);
}
function updateGhost(slot) {
  if (!ghostGroup || !state.buildType) return;
  if (!slot) {
    ghostGroup.visible = false;
    ghostSlot = null;
    hideTooltip();
    return;
  }
  ghostGroup.visible = true;
  ghostGroup.position.set(slot.x, 0, slot.z);
  ghostGroup.rotation.y = state.editMoving && state.editSelected ? (state.editSelected.rot || 0) : 0;
  ghostSlot = slot;
  const check = checkPlacement(state.buildType, slot.x, slot.z, { ignoreId: ghostIgnoreId });
  ghostMat.color.set(check.ok ? '#74d68d' : '#ff6b5e');
  ghostRingMat.color.set(check.ok ? '#74d68d' : '#ff6b5e');
}
function refreshBuildMarkers() {
  for (const m of buildMarkers) {
    buildGroup.remove(m);
    disposeGeometrySafe(m);
  }
  buildMarkers = [];
  const editingMove = state.editMode && state.editMoving;
  if (!state.buildType || (!state.buildMode && !editingMove)) return;
  const type = state.buildType;
  const slots = getBuildSlots(type);
  for (const slot of slots) {
    const check = checkPlacement(type, slot.x, slot.z, { ignoreId: ghostIgnoreId });
    let mat = markerMatBlocked;
    if (check.ok) mat = markerMatValid;
    else if (check.reason === 'Dinheiro insuficiente.') mat = markerMatPoor;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(slot.x, 0.032, slot.z);
    m.renderOrder = 2;
    buildGroup.add(m);
    buildMarkers.push(m);
  }
  // A separate tiny inner dot marks the exact snapping point.
  for (const slot of slots) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.08, 10), markerMatValid);
    m.rotation.x = -Math.PI / 2;
    m.position.set(slot.x, 0.04, slot.z);
    m.renderOrder = 3;
    buildGroup.add(m);
    buildMarkers.push(m);
  }
}

function enterBuildMode(type) {
  const item = BUILD_ITEMS[type];
  if (!item) return;
  if (item.style && item.style !== state.style) {
    sfx.error();
    toast('Esta decoração é exclusiva de ' + restaurantStyle(item.style).name + '.', 'bad', item.icon);
    return;
  }
  if ((item.expansion || 0) > state.expansion) {
    sfx.error();
    toast('Disponível ao abrir a expansão ' + item.expansion + '.', 'bad', '🔒');
    return;
  }
  state.buildMode = true;
  state.buildType = type;
  buildGroup.visible = true;
  makeGhost(type);
  refreshBuildMarkers();
  $('#buildBanner').classList.add('show');
  $('#bbIcon').textContent = BUILD_ITEMS[type].icon;
  $('#bbName').textContent = BUILD_ITEMS[type].name;
  document.body.classList.add('building');
  sfx.click();
}
function exitBuildMode() {
  state.buildMode = false;
  state.buildType = null;
  buildGroup.visible = false;
  clearGhost();
  for (const m of buildMarkers) {
    buildGroup.remove(m);
    disposeGeometrySafe(m);
  }
  buildMarkers = [];
  $('#buildBanner').classList.remove('show');
  document.body.classList.remove('building');
  hideTooltip();
  if (returnToEditAfterBuild && !$('#manageModal').classList.contains('hidden')) return;
  if (returnToEditAfterBuild) {
    returnToEditAfterBuild = false;
    enterEditMode();
  }
}
function placeAtPointer(x, z) {
  if (!state.buildMode || !state.buildType) return;
  const slot = nearestSlot(state.buildType, x, z);
  if (!slot) { sfx.error(); toast('Aproxime o cursor de um espaço da grade.', 'bad', '📍'); return; }
  const check = checkPlacement(state.buildType, slot.x, slot.z);
  if (!check.ok) { sfx.error(); toast(check.reason, 'bad', '🚫'); return; }
  addFurniture(state.buildType, slot.x, slot.z);
  // One item per visit keeps accidental double purchases away.
  exitBuildMode();
}

/* ---------------- PAUSED LAYOUT EDITOR ---------------- */
const editUndoStack = [];
let editAddMenuOpen = false;
let returnToEditAfterBuild = false;
function clearBuildMarkers() {
  for (const m of buildMarkers) {
    buildGroup.remove(m);
    disposeGeometrySafe(m);
  }
  buildMarkers = [];
}
function editItemName(f) {
  return BUILD_ITEMS[f.type]?.name || 'Móvel';
}
function editRingSize(f) {
  return isTableType(f.type) || isStationType(f.type) ? 1.9 : 0.95;
}
function updateEditRing() {
  if (!state.editMode || !state.editSelected) {
    editRing.visible = false;
    return;
  }
  const f = state.editSelected;
  editRing.position.set(f.x, 0.05, f.z);
  editRing.scale.setScalar(editRingSize(f));
  editRing.visible = true;
}
function pushEditUndo(action) {
  editUndoStack.push(action);
  if (editUndoStack.length > 20) editUndoStack.shift();
}
function clearEditSelection() {
  state.editSelected = null;
  editRing.visible = false;
}
function selectFurnitureForEdit(f) {
  if (!f) {
    clearEditSelection();
    refreshEditUI();
    return;
  }
  if (state.editMoving) cancelEditMove();
  state.editSelected = f;
  state.buildType = null;
  buildGroup.visible = state.editMode;
  updateEditRing();
  refreshEditUI();
  sfx.click();
}
function refreshEditUI() {
  const bar = $('#editBar');
  if (!bar) return;
  bar.classList.toggle('show', state.editMode);
  bar.setAttribute('aria-hidden', String(!state.editMode));
  const f = state.editSelected;
  const info = $('#editInfo');
  if (info) {
    info.innerHTML = f
      ? `<b>${editItemName(f)}</b><span>Posição ${f.x.toFixed(1)} · ${f.z.toFixed(1)}${state.editMoving ? ' · escolha um espaço verde' : ''}</span>`
      : '<b>Nenhum móvel selecionado</b><span>Toque em uma mesa, máquina ou decoração.</span>';
  }
  const has = !!f;
  for (const id of ['editMove', 'editRotate', 'editRemove', 'editDuplicate']) {
    const btn = $('#' + id);
    if (btn) btn.disabled = !has;
  }
  const topDish = Object.entries(runtime.dishSales || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topStation = topDish ? stationForDish(topDish) : null;
  const duplicateTop = $('#editDuplicateTop');
  if (duplicateTop) duplicateTop.disabled = !topStation || !state.furniture.some((item) => item.type === topStation);
  const advanced = $('#editAdvanced');
  if (advanced) advanced.classList.toggle('hidden', !state.editAdvanced);
  const advBtn = $('#editAdvancedToggle');
  if (advBtn) advBtn.classList.toggle('on', state.editAdvanced);
  const undo = $('#editUndo');
  if (undo) undo.disabled = editUndoStack.length === 0;
  $$('.edit-nudge [data-nudge]').forEach((btn) => { btn.disabled = !has; });
  const editBtn = $('#editBtn');
  if (editBtn) {
    editBtn.classList.toggle('on', state.editMode);
    editBtn.setAttribute('aria-pressed', String(state.editMode));
  }
  const grid = $('#editGridToggle');
  if (grid) {
    grid.classList.toggle('on', state.editShowGrid);
    grid.textContent = state.editShowGrid ? '▦ Grade' : '▢ Grade';
  }
}
function enterEditMode() {
  if (!state.started || state.summaryOpen || state.editMode) return;
  if (state.buildMode) exitBuildMode();
  if (!$('#manageModal').classList.contains('hidden')) closeManage();
  state.editMode = true;
  state.editMoving = false;
  state.editSelected = null;
  state.buildType = null;
  state.editAdvanced = false;
  state.editShowGrid = true;
  editUndoStack.length = 0;
  if (state.started && !state.paused && !state.summaryOpen) {
    state.editWasRunning = true;
    setSpeed(0);
  } else {
    state.editWasRunning = false;
  }
  buildGroup.visible = true;
  updateBuildGrid();
  updateEditRing();
  document.body.classList.add('editing');
  hideTooltip();
  hoverRing.visible = false;
  refreshEditUI();
  sfx.click();
  toast('Modo edição: jogo pausado. Toque em um móvel para mover, girar ou remover.', 'gold', '✏️');
}
function exitEditMode() {
  if (!state.editMode) return;
  if (state.editMoving) cancelEditMove();
  state.editMode = false;
  state.editMoving = false;
  state.buildType = null;
  clearEditSelection();
  clearGhost();
  clearBuildMarkers();
  buildGroup.visible = false;
  $('#buildBanner').classList.remove('show');
  document.body.classList.remove('editing');
  hideTooltip();
  refreshEditUI();
  if (state.editWasRunning) {
    state.editWasRunning = false;
    if (state.started && !state.summaryOpen) setSpeed(1);
  }
  sfx.click();
}
function openEditAddMenu() {
  if (!state.editMode) return;
  if (state.editMoving) cancelEditMove();
  // Open the existing catalog while preserving the paused-editing context.
  // closeManage()/exitBuildMode() decide whether to reopen the editor or resume.
  editAddMenuOpen = true;
  returnToEditAfterBuild = true;
  state.editWasRunning = true;
  exitEditMode();
  openManage('build');
}
function startEditMove() {
  const f = state.editSelected;
  if (!f) return;
  state.editMoving = true;
  state.buildType = f.type;
  buildGroup.visible = true;
  makeGhost(f.type, f.id);
  refreshBuildMarkers();
  $('#buildBanner').classList.add('show');
  $('#bbIcon').textContent = BUILD_ITEMS[f.type]?.icon || '✏️';
  $('#bbName').textContent = editItemName(f);
  hideTooltip();
  refreshEditUI();
  sfx.click();
}
function cancelEditMove() {
  state.editMoving = false;
  state.buildType = null;
  clearGhost();
  clearBuildMarkers();
  buildGroup.visible = state.editMode;
  $('#buildBanner').classList.remove('show');
  hideTooltip();
  refreshEditUI();
}
function placeSelectedAt(x, z) {
  const f = state.editSelected;
  if (!f || !state.editMoving) return;
  const slot = nearestSlot(f.type, x, z);
  if (!slot) { sfx.error(); toast('Aproxime o cursor de um espaço da grade.', 'bad', '📍'); return; }
  const check = checkPlacement(f.type, slot.x, slot.z, { ignoreId: f.id });
  if (!check.ok) { sfx.error(); toast(check.reason, 'bad', '🚫'); return; }
  pushEditUndo({ kind: 'move', id: f.id, x: f.x, z: f.z, rot: f.rot || 0 });
  f.x = slot.x;
  f.z = slot.z;
  f.mesh.position.set(f.x, 0, f.z);
  markShadowsDirty();
  rebuildNav();
  validationCache.clear();
  cancelEditMove();
  updateEditRing();
  refreshEditUI();
  spawnBuildDust(f.x, f.z);
  writeSave();
  sfx.build();
  toast(editItemName(f) + ' movido.', 'good', '✏️');
}
function rotateSelected() {
  const f = state.editSelected;
  if (!f) return;
  const prev = f.rot || 0;
  const next = (prev + Math.PI / 2) % (Math.PI * 2);
  const res = validateLayout({ ...f, rot: next }, f.id);
  if (!res.ok) {
    sfx.error();
    toast(res.reason, 'bad', '🚫');
    return;
  }
  pushEditUndo({ kind: 'rotate', id: f.id, rot: prev });
  f.rot = next;
  f.mesh.rotation.y = next;
  markShadowsDirty();
  rebuildNav();
  validationCache.clear();
  updateEditRing();
  refreshEditUI();
  writeSave();
  sfx.click();
  toast(editItemName(f) + ' girado 90°.', 'gold', '⟳');
}
function removeSelected() {
  const f = state.editSelected;
  if (!f) return;
  pushEditUndo({
    kind: 'remove',
    def: { id: f.id, type: f.type, x: f.x, z: f.z, rot: f.rot || 0 }
  });
  const name = editItemName(f);
  removeFurnitureObject(f);
  clearEditSelection();
  reconcileMenu();
  refreshEditUI();
  updateHUD(true);
  writeSave();
  sfx.build();
  toast(name + ' removido. Use Desfazer para recuperar.', 'gold', '🗑️');
}
function duplicateSelected(preferTopDish = false) {
  let f = preferTopDish ? null : state.editSelected;
  if (!f) {
    const sales = runtime.dishSales || {};
    const bestDish = Object.entries(sales).sort((a, b) => b[1] - a[1])[0]?.[0];
    const station = bestDish ? stationForDish(bestDish) : null;
    f = station ? state.furniture.find((item) => item.type === station) : null;
    if (f) selectFurnitureForEdit(f);
  }
  if (!f) return;
  const slots = getBuildSlots(f.type)
    .filter((s) => Math.abs(s.x - f.x) > 0.01 || Math.abs(s.z - f.z) > 0.01)
    .sort((a, b) => dist2(a.x, a.z, f.x, f.z) - dist2(b.x, b.z, f.x, f.z));
  const target = slots.find((s) => checkPlacement(f.type, s.x, s.z).ok);
  if (!target) {
    sfx.error();
    toast('Não há espaço livre ou caixa suficiente para uma cópia.', 'bad', '🚫');
    return;
  }
  const cost = buildCost(f.type);
  const created = addFurniture(f.type, target.x, target.z);
  if (created) {
    pushEditUndo({ kind: 'add', id: created.id, cost });
    selectFurnitureForEdit(created);
  }
}
function nudgeSelected(dx, dz) {
  const f = state.editSelected;
  if (!f) return;
  const slots = getBuildSlots(f.type);
  let best = null, bestD = Infinity;
  for (const s of slots) {
    const vx = s.x - f.x, vz = s.z - f.z;
    if (dx && vx * dx <= 0.2) continue;
    if (dz && vz * dz <= 0.2) continue;
    if (Math.abs(vx) < 0.01 && Math.abs(vz) < 0.01) continue;
    const d = Math.hypot(vx, vz);
    if (d >= bestD) continue;
    if (!checkPlacement(f.type, s.x, s.z, { ignoreId: f.id }).ok) continue;
    best = s;
    bestD = d;
  }
  if (!best) {
    sfx.error();
    toast('Sem espaço livre nessa direção.', 'bad', '🧱');
    return;
  }
  pushEditUndo({ kind: 'move', id: f.id, x: f.x, z: f.z, rot: f.rot || 0 });
  f.x = best.x;
  f.z = best.z;
  f.mesh.position.set(f.x, 0, f.z);
  markShadowsDirty();
  rebuildNav();
  validationCache.clear();
  updateEditRing();
  refreshEditUI();
  writeSave();
  sfx.click();
}
function undoEdit() {
  const action = editUndoStack.pop();
  if (!action) return;
  let changed = null;
  if (action.kind === 'move' || action.kind === 'rotate') {
    const f = state.furniture.find((x) => x.id === action.id);
    if (f) {
      if (action.kind === 'move') {
        f.x = action.x;
        f.z = action.z;
      } else {
        f.rot = action.rot;
      }
      f.mesh.position.set(f.x, 0, f.z);
      f.mesh.rotation.y = f.rot || 0;
      changed = f;
    }
  } else if (action.kind === 'remove') {
    const f = makeFurnitureObject({ ...action.def });
    state.furniture.push(f);
    changed = f;
    reconcileMenu();
  } else if (action.kind === 'add') {
    const f = state.furniture.find((x) => x.id === action.id);
    if (f) {
      removeFurnitureObject(f);
      if (action.cost) state.money += action.cost;
    }
    if (state.editSelected === f) clearEditSelection();
  }
  markShadowsDirty();
  rebuildNav();
  validationCache.clear();
  if (changed) selectFurnitureForEdit(changed);
  else {
    updateEditRing();
    refreshEditUI();
  }
  updateHUD(true);
  writeSave();
  sfx.click();
  toast('Última alteração desfeita.', 'gold', '↶');
}
function toggleEditGrid() {
  state.editShowGrid = !state.editShowGrid;
  updateBuildGrid();
  refreshEditUI();
  sfx.click();
}
function handleEditClick(x, y) {
  if (state.editMoving) {
    const p = getGroundPoint(x, y);
    if (p) placeSelectedAt(p.x, p.z);
    return;
  }
  const hit = pickInteractive(x, y);
  if (hit && (hit.kind === 'table' || BUILD_ITEMS[hit.kind])) {
    selectFurnitureForEdit(hit.ref);
    return;
  }
  clearEditSelection();
  refreshEditUI();
}

/* ---------------- SMALL FX ---------------- */
function spawnBuildDust(x, z) {
  const group = new THREE.Group();
  group.position.set(x, 0.08, z);
  world.add(group);
  const mats = [makeMat('#d8c7a8', { transparent: true, opacity: 0.7 }), makeMat('#b58c62', { transparent: true, opacity: 0.6 })];
  const particles = state.quality === 'performance' ? 5 : 12;
  for (let i = 0; i < particles; i++) {
    const m = addSphere(group, rand(0.04, 0.12), mats[i % 2], rand(-0.5, 0.5), rand(0, 0.3), rand(-0.5, 0.5), 5, { cast: false });
    m.userData.vel = new THREE.Vector3(rand(-0.6, 0.6), rand(0.4, 1.2), rand(-0.6, 0.6));
    m.userData.life = 0.6;
  }
  effects.push({ group, life: 0.8, maxLife: 0.8, type: 'dust' });
}
const effects = [];

/* ============================================================
   RUNTIME ENTITIES
   ============================================================ */
const runtime = {
  actors: [],
  customers: [],
  staff: [],
  orders: [],
  player: null,
  critics: [],
  dishSales: {},
  customerSeq: 0,
  staffSeq: 0,
  orderSeq: 0,
  effects: [],
  showcase: []
};

function applyUniformToAll() {
  if (runtime.player) applyUniformToModel(runtime.player.root, state.uniform);
  for (const s of runtime.staff) applyUniformToModel(s.root, state.uniform);
  for (const a of runtime.showcase) applyUniformToModel(a.root, state.uniform);
}

function createWorldLabel(kind, extraClass = '') {
  const el = document.createElement('div');
  el.className = 'wlabel ' + kind + (extraClass ? ' ' + extraClass : '');
  el.innerHTML = '<div class="wl-icon">🍽️</div><div class="wl-bar"><i></i></div><div class="wl-txt"></div>';
  $('#labels').appendChild(el);
  return {
    el, icon: el.querySelector('.wl-icon'), bar: el.querySelector('.wl-bar'),
    fill: el.querySelector('.wl-bar i'), txt: el.querySelector('.wl-txt'),
    lastIcon: '', lastTxt: '', lastFill: -1, lastTone: '', visible: true
  };
}
function setLabelObj(L, data) {
  if (!L) return;
  const icon = data.icon ?? '';
  const text = data.text ?? '';
  const fill = data.fill;
  const tone = data.tone ?? '';
  if (L.lastIcon !== icon) { L.icon.textContent = icon; L.lastIcon = icon; }
  if (L.lastTxt !== text) { L.txt.textContent = text; L.lastTxt = text; }
  if (fill == null) {
    if (L.bar.style.display !== 'none') L.bar.style.display = 'none';
  } else {
    if (L.bar.style.display === 'none') L.bar.style.display = '';
    const pct = Math.round(clamp(fill, 0, 1) * 100);
    if (L.lastFill !== pct) { L.fill.style.width = pct + '%'; L.lastFill = pct; }
  }
  if (L.lastTone !== tone) {
    L.fill.className = tone;
    L.lastTone = tone;
  }
  L.el.classList.toggle('tiny', data.tiny === true);
}
function setLabel(actor, data) { setLabelObj(actor.label, data); }
const projectVec = new THREE.Vector3();
function positionLabelAt(L, x, z, height, onScreen) {
  if (!L) return;
  if (!onScreen) {
    if (L.visible) { L.el.classList.add('off'); L.visible = false; }
    return;
  }
  projectVec.set(x, height, z).project(camera);
  const w = window.innerWidth, h = window.innerHeight;
  const px = (projectVec.x * 0.5 + 0.5) * w;
  const py = (-projectVec.y * 0.5 + 0.5) * h;
  const visible = projectVec.z < 1 && projectVec.z > -1 && px > -100 && px < w + 100 && py > -50 && py < h + 50;
  if (!visible) {
    if (L.visible) { L.el.classList.add('off'); L.visible = false; }
    return;
  }
  L.el.style.left = px.toFixed(1) + 'px';
  L.el.style.top = py.toFixed(1) + 'px';
  if (!L.visible) { L.el.classList.remove('off'); L.visible = true; }
}
function positionLabel(actor, height, onScreen) {
  positionLabelAt(actor.label, actor.root.position.x, actor.root.position.z, height, onScreen);
}
function disposeLabel(label) {
  if (label && label.el && label.el.parentNode) label.el.parentNode.removeChild(label.el);
}

/* ============================================================
   CHARACTER MODEL
   ============================================================ */
/* ============================================================
   ACTOR BASE + TASK RUNNER
   ============================================================ */
function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

class Actor {
  constructor(kind, model, opts = {}) {
    this.id = opts.id || uid(kind);
    this.kind = kind;
    this.role = opts.role || null;
    this.root = model;
    this.x = opts.x || 0;
    this.z = opts.z || 0;
    this.baseSpeed = opts.speed || 2.4;
    this.speed = this.baseSpeed;
    this.navMode = opts.navMode || 'staff';
    this.path = [];
    this.task = null;
    this.taskLabel = '';
    this.carry = null;
    this.seated = false;
    this.walkPhase = Math.random() * 10;
    this.moving = false;
    this.working = false;
    this.anim = model.userData.anim;
    this.label = createWorldLabel(kind, opts.labelClass || '');
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = opts.rot || 0;
    this.root.userData.actor = this;
    this.root.userData.interactive = { kind, ref: this };
    this.root.traverse((o) => { if (o.isMesh) o.userData.interactive = this.root.userData.interactive; });
    this.blob = makeBlobShadow(kind === 'customer' ? 0.9 : 0.82);
    this.blob.position.y = 0.018;
    this.root.add(this.blob);
    world.add(this.root);
    interactables.push(this.root);
    runtime.actors.push(this);
  }
  setPosition(x, z) {
    this.x = x; this.z = z;
    this.root.position.x = x; this.root.position.z = z;
  }
  faceDir(dx, dz, dt, force = false) {
    if (!dx && !dz) return;
    const target = Math.atan2(dx, dz);
    this.root.rotation.y = force ? target : angleLerp(this.root.rotation.y, target, Math.min(1, dt * 10));
  }
  update(dt) {
    updateTask(this, dt);
    this.animate(dt);
    // Keep the blob glued to the floor while the body bobs or sits.
    if (this.blob) this.blob.position.y = 0.018 - this.root.position.y;
  }
  animate(dt) {
    const a = this.anim;
    if (!a) return;
    if (this.seated) {
      this.root.position.y = damp(this.root.position.y, -0.13, 12, dt);
      a.leftLeg.rotation.x = damp(a.leftLeg.rotation.x, -1.25, 12, dt);
      a.rightLeg.rotation.x = damp(a.rightLeg.rotation.x, -1.25, 12, dt);
      a.leftArm.rotation.x = damp(a.leftArm.rotation.x, 0.2, 8, dt);
      a.rightArm.rotation.x = damp(a.rightArm.rotation.x, 0.2, 8, dt);
      a.body.position.y = Math.sin(state.elapsed * 1.8 + this.walkPhase) * 0.008;
      return;
    }
    if (this.moving) {
      const swing = Math.sin(this.walkPhase) * 0.65;
      a.leftLeg.rotation.x = damp(a.leftLeg.rotation.x, swing, 18, dt);
      a.rightLeg.rotation.x = damp(a.rightLeg.rotation.x, -swing, 18, dt);
      a.leftArm.rotation.x = damp(a.leftArm.rotation.x, -swing * 0.8, 18, dt);
      a.rightArm.rotation.x = damp(a.rightArm.rotation.x, swing * 0.8, 18, dt);
      this.root.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.035;
      a.body.position.y = 0;
    } else if (this.working) {
      const t = state.elapsed * 11 + this.walkPhase;
      a.leftArm.rotation.x = damp(a.leftArm.rotation.x, -0.7 + Math.sin(t) * 0.5, 12, dt);
      a.rightArm.rotation.x = damp(a.rightArm.rotation.x, -0.7 + Math.cos(t) * 0.5, 12, dt);
      a.leftLeg.rotation.x = damp(a.leftLeg.rotation.x, 0, 10, dt);
      a.rightLeg.rotation.x = damp(a.rightLeg.rotation.x, 0, 10, dt);
      this.root.position.y = damp(this.root.position.y, 0, 10, dt);
      a.body.position.y = Math.sin(t * 0.5) * 0.015;
    } else {
      a.leftArm.rotation.x = damp(a.leftArm.rotation.x, Math.sin(state.elapsed * 1.4 + this.walkPhase) * 0.03, 5, dt);
      a.rightArm.rotation.x = damp(a.rightArm.rotation.x, -Math.sin(state.elapsed * 1.4 + this.walkPhase) * 0.03, 5, dt);
      a.leftLeg.rotation.x = damp(a.leftLeg.rotation.x, 0, 8, dt);
      a.rightLeg.rotation.x = damp(a.rightLeg.rotation.x, 0, 8, dt);
      this.root.position.y = damp(this.root.position.y, 0, 8, dt);
      a.body.position.y = Math.sin(state.elapsed * 1.7 + this.walkPhase) * 0.008;
    }
  }
  remove() {
    cancelTask(this, true);
    if (this.carry) dropCarry(this, false);
    disposeLabel(this.label);
    // Free the per-character merged buffers; shared cached geometry is skipped.
    this.root.traverse((o) => { if (o.isMesh) disposeGeometrySafe(o); });
    const ii = interactables.indexOf(this.root);
    if (ii >= 0) interactables.splice(ii, 1);
    const ai = runtime.actors.indexOf(this);
    if (ai >= 0) runtime.actors.splice(ai, 1);
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}

// Quality switching rebuilds the visible characters in place. Their merged
// geometry is cheap enough to regenerate, and all gameplay state (tasks, carry
// meshes, player ring/chevron, blob shadow) is transferred to the new model.
function rebuildActorModel(actor) {
  const build = actor?.root?.userData?.build;
  if (!build) return;
  const old = actor.root;
  const fresh = makeCharacter(build.kind, build.opts);
  fresh.position.copy(old.position);
  fresh.rotation.copy(old.rotation);
  fresh.scale.copy(old.scale);
  const oldBody = old.userData.anim?.body;
  for (const child of [...old.children]) {
    if (child === oldBody) continue;
    fresh.add(child);
  }
  fresh.userData.actor = actor;
  fresh.userData.interactive = old.userData.interactive || { kind: build.kind, ref: actor };
  fresh.traverse((o) => { if (o.isMesh) o.userData.interactive = fresh.userData.interactive; });
  if (old.parent) {
    old.parent.add(fresh);
    old.parent.remove(old);
  }
  const ii = interactables.indexOf(old);
  if (ii >= 0) interactables[ii] = fresh;
  actor.root = fresh;
  actor.anim = fresh.userData.anim;
  old.traverse((o) => { if (o.isMesh) disposeGeometrySafe(o); });
}
function rebuildCharacterModels() {
  for (const actor of runtime.actors.slice()) rebuildActorModel(actor);
  // Fresh meshes are built with base colours, so restore the equipped uniform
  // on the player, staff and the start-screen showcase.
  applyUniformToAll();
}

function startTask(actor, steps, opts = {}) {
  cancelTask(actor, true);
  actor.task = {
    steps, i: 0, step: null, progress: 0,
    label: opts.label || '', onDone: opts.onDone || null, onCancel: opts.onCancel || null,
    data: opts.data || {}
  };
  beginTaskStep(actor);
}
function beginTaskStep(actor) {
  const t = actor.task;
  if (!t) return;
  if (t.i >= t.steps.length) {
    const done = t.onDone;
    actor.task = null;
    actor.pathGoal = null;
    actor.pathMode = null;
    actor.pathDirect = false;
    actor.taskLabel = '';
    actor.moving = false;
    actor.working = false;
    if (done) done(actor);
    return;
  }
  const step = t.steps[t.i];
  t.step = step;
  t.progress = 0;
  actor.taskLabel = step.label || t.label;
  if (step.type === 'do') {
    step.fn(actor);
    t.i++;
    beginTaskStep(actor);
    return;
  }
  if (step.type === 'move' || step.type === 'direct') {
    const target = typeof step.target === 'function' ? step.target(actor) : step.target;
    if (!target) { failTask(actor, step.failMessage ?? 'Caminho indisponível.'); return; }
    if (step.type === 'direct') {
      actor.path = [{ x: target.x, z: target.z }];
    } else {
      actor.path = findPath(actor.x, actor.z, target.x, target.z, step.mode || actor.navMode);
      if (!actor.path.length) {
        if (dist2(actor.x, actor.z, target.x, target.z) < 1.0) actor.path = [{ x: target.x, z: target.z }];
        else { failTask(actor, step.failMessage ?? 'Caminho bloqueado.'); return; }
      }
    }
    actor.pathGoal = { x: target.x, z: target.z };
    actor.pathMode = step.mode || actor.navMode;
    actor.pathDirect = step.type === 'direct';
    actor.speed = step.speed || actor.baseSpeed;
    actor.moving = true;
    actor.working = false;
    return;
  }
  if (step.type === 'work') {
    actor.moving = false;
    actor.working = true;
    if (step.onStart) step.onStart(actor);
    return;
  }
  if (step.type === 'wait') {
    actor.moving = false;
    actor.working = false;
    return;
  }
  // unknown step -> skip
  t.i++;
  beginTaskStep(actor);
}
function failTask(actor, message) {
  cancelTask(actor, true);
  // Player commands deserve feedback, but autonomous staff tasks are retried
  // on their own; toasting here used to spam "Caminho bloqueado." every think
  // tick whenever an old layout had an unreachable station or table.
  if (message && actor.kind === 'player') toast(message, 'bad', '🚧');
}
function cancelTask(actor, silent = false) {
  const t = actor.task;
  if (!t) { actor.moving = false; actor.working = false; return; }
  if (t.step && t.step.onCancel) t.step.onCancel(actor);
  if (t.onCancel) t.onCancel(actor);
  actor.task = null;
  actor.path = [];
  actor.pathGoal = null;
  actor.pathMode = null;
  actor.pathDirect = false;
  actor.taskLabel = '';
  actor.moving = false;
  actor.working = false;
}
function updateTask(actor, dt) {
  const t = actor.task;
  if (!t) return;
  const step = t.step;
  if (!step) return;
  if (step.abort && step.abort(actor)) {
    cancelTask(actor, true);
    return;
  }
  if (step.type === 'move' || step.type === 'direct') {
    if (!actor.path.length) {
      actor.moving = false;
      t.i++; beginTaskStep(actor); return;
    }
    const pace = staffPace(actor);
    let remaining = actor.speed * dt * pace;
    while (remaining > 0 && actor.path.length) {
      const target = actor.path[0];
      const dx = target.x - actor.x, dz = target.z - actor.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.0001) { actor.path.shift(); continue; }
      const move = Math.min(remaining, d);
      actor.x += (dx / d) * move;
      actor.z += (dz / d) * move;
      actor.faceDir(dx, dz, dt);
      actor.walkPhase += move * 6.2;
      remaining -= move;
      if (move >= d - 0.0001) actor.path.shift();
    }
    actor.root.position.x = actor.x;
    actor.root.position.z = actor.z;
    if (!actor.path.length) {
      actor.moving = false;
      t.i++; beginTaskStep(actor);
    }
    return;
  }
  if (step.type === 'work') {
    t.progress += dt / Math.max(0.05, step.duration || 1) * staffPace(actor);
    if (step.onTick) step.onTick(actor, clamp(t.progress, 0, 1));
    if (t.progress >= 1) {
      if (step.onEnd) step.onEnd(actor);
      t.i++; beginTaskStep(actor);
    }
    return;
  }
  if (step.type === 'wait') {
    t.progress += dt;
    if (step.onTick) step.onTick(actor, clamp(t.progress / Math.max(0.05, step.duration || 1), 0, 1));
    if (t.progress >= (step.duration || 1)) {
      if (step.onEnd) step.onEnd(actor);
      t.i++; beginTaskStep(actor);
    }
  }
}
function taskProgress(actor) {
  if (!actor.task) return null;
  const step = actor.task.step;
  if (!step || (step.type !== 'work' && step.type !== 'wait')) return null;
  return clamp(actor.task.progress / Math.max(0.05, step.duration || 1), 0, 1);
}

/* ============================================================
   GAME ENTITY HELPERS
   ============================================================ */
function ambience() {
  // Every decorative piece adds charm; tables and machines are not decor.
  return state.furniture.filter((f) => !isTableType(f.type) && !isStationType(f.type)).length;
}
const screenVec = new THREE.Vector3();
function screenPos(x, y, z) {
  screenVec.set(x, y, z).project(camera);
  return {
    x: (screenVec.x * 0.5 + 0.5) * window.innerWidth,
    y: (-screenVec.y * 0.5 + 0.5) * window.innerHeight,
    visible: screenVec.z > -1 && screenVec.z < 1
  };
}
function floatText(x, y, z, text, cls = '') {
  const p = screenPos(x, y, z);
  if (!p.visible) return;
  const el = document.createElement('div');
  el.className = 'float-text ' + cls;
  el.textContent = text;
  el.style.left = p.x + 'px';
  el.style.top = p.y + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1550);
}
function floatAtActor(actor, text, cls = '') {
  floatText(actor.root.position.x, 2.35, actor.root.position.z, text, cls);
}
function addMoney(amount, x, z, label) {
  state.money += amount;
  state.stats.earned += amount;
  state.dayStats.earned += amount;
  if (x != null) floatText(x, 2.15, z, label || ('+$' + Math.round(amount)), 'gold');
}
function orderById(id) { return runtime.orders.find((o) => o.id === id); }
function removeOrder(order) {
  if (!order) return;
  const i = runtime.orders.indexOf(order);
  if (i >= 0) runtime.orders.splice(i, 1);
}
function customerById(id) { return runtime.customers.find((c) => c.id === id); }
function tableById(id) { return state.furniture.find((f) => isTableType(f.type) && f.id === id); }
function stationById(id) { return state.furniture.find((f) => isStationType(f.type) && f.id === id); }
function stationForDish(dishId) { return DISH_BY_ID[dishId]?.station || null; }
function stationCount(type) { return state.furniture.filter((f) => f.type === type).length; }
function canMakeDish(dishId) {
  const station = stationForDish(dishId);
  return !!station && stationCount(station) > 0;
}
function enabledDishes() {
  return dishesForStyle(state.style).filter((d) => state.menu[d.id] && canMakeDish(d.id));
}
// Keep the menu honest whenever the kitchen changes (or a save is loaded).
function reconcileMenu() {
  let any = false;
  const cuisine = restaurantStyle(state.style).cuisine;
  for (const d of DISHES) {
    if (dishCuisine(d) !== cuisine) {
      state.menu[d.id] = false;
      continue;
    }
    if (!canMakeDish(d.id) || !isDishUnlocked(d.id)) state.menu[d.id] = false;
    if (state.menu[d.id]) any = true;
  }
  if (!any) {
    const fallback = dishesForStyle(state.style).find((d) => canMakeDish(d.id) && isDishUnlocked(d.id));
    if (fallback) state.menu[fallback.id] = true;
  }
}
function findWaitingOrder() {
  return runtime.orders.filter((o) => o.status === 'waiting').sort((a, b) => a.createdAt - b.createdAt)[0] || null;
}
function orderUrgency(order) {
  const customer = order ? customerById(order.customerId) : null;
  if (!customer) return 0;
  const ratio = customer.maxPatience > 0 ? customer.patience / customer.maxPatience : 0;
  return clamp(1 - ratio, 0, 1);
}
function sortOrdersByUrgency(a, b) {
  const urgency = orderUrgency(b) - orderUrgency(a);
  if (Math.abs(urgency) > 0.0001) return urgency;
  return (a.createdAt || 0) - (b.createdAt || 0);
}
function findWaitingOrderForStation(station) {
  return runtime.orders
    .filter((o) => o.status === 'waiting' && stationForDish(o.dishId) === station.type)
    .sort(sortOrdersByUrgency)[0] || null;
}
function findIdleStation(dishId, exclude = null, accept = null) {
  const need = stationForDish(dishId);
  if (!need) return null;
  return state.furniture.find((f) => f.type === need && f !== exclude && !f.cook && !f.ready && (!accept || accept(f))) || null;
}
function findReadyFor(order) {
  const need = stationForDish(order.dishId);
  return state.furniture.find((f) => f.type === need && f.ready && f.ready.orderId === order.id) || null;
}
function anyReadyDish() {
  return state.furniture.find((f) => isStationType(f.type) && f.ready) || null;
}
function cookDuration(order, actor) {
  const dish = DISH_BY_ID[order.dishId];
  let t = dish.time * UPGRADES.speed.effect(state.upgrades.speed);
  if (state.recipeResearch?.stationBonuses?.[dish.station]) t *= 0.85;
  if (actor && actor.role === 'cook') t *= 0.82;
  if (actor && actor.kind === 'player') t *= 0.94;
  if (isEventActive('blackout')) t *= 1.4;
  if (isEventActive('fresh')) t *= 0.75;
  return Math.max(1.2, t);
}
function dishPriceLevel(dishId) {
  return clamp(Math.round(Number(state.prices?.[dishId]) || 0), 0, PRICE_LEVELS.length - 1);
}
function dishMarkup(dishId) {
  return PRICE_LEVELS[dishPriceLevel(dishId)];
}
function priceFor(dishId) {
  return DISH_BY_ID[dishId].price * UPGRADES.price.effect(state.upgrades.price) * dishMarkup(dishId);
}
// Prices follow the restaurant's stars: one star backs the base price and
// five stars back the top tier. A dish priced above the current star tier is
// still legal, but customers notice it and prefer cheaper alternatives.
function starTier() {
  return clamp(Math.floor(clamp(state.reputation, 1, 5)), 1, 5);
}
function fairPriceLevel() {
  return clamp(starTier() - 1, 0, PRICE_LEVELS.length - 1);
}
function customerPriceTolerance() {
  // Most guests accept the price expected for the current stars; a few are
  // more budget-minded or more willing to splurge.
  const roll = Math.random();
  const shift = roll < 0.1 ? -1 : roll > 0.9 ? 1 : 0;
  return clamp(fairPriceLevel() + shift, 0, PRICE_LEVELS.length - 1);
}
function dishPriceAdvice(dishId) {
  const gap = dishPriceLevel(dishId) - fairPriceLevel();
  if (gap > 1) return { gap, tone: 'high', text: 'muito acima do padrão' };
  if (gap === 1) return { gap, tone: 'warn', text: 'acima do padrão' };
  if (gap < 0) return { gap, tone: 'low', text: 'abaixo do padrão' };
  return { gap, tone: 'fair', text: 'preço justo' };
}
function chooseDishForCustomer(customer) {
  const options = enabledDishes();
  if (!options.length) return null;
  const tolerance = customer?.priceTolerance ?? fairPriceLevel();
  // Customers are not a hard budget: an overpriced plate still sells now and
  // then, but its appeal drops sharply. This keeps a premium menu risky
  // without ever locking the player out of service.
  const weights = options.map((dish) => {
    const level = dishPriceLevel(dish.id);
    const over = Math.max(0, level - tolerance);
    const deal = Math.max(0, tolerance - level);
    return Math.max(0.08, 1 + deal * 0.18 - over * 0.42);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < options.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return options[i];
  }
  return options[options.length - 1];
}
function priceMoodForOrder(order) {
  const level = Number.isFinite(order?.priceLevel) ? order.priceLevel : dishPriceLevel(order?.dishId);
  const tolerance = Number.isFinite(order?.priceTolerance) ? order.priceTolerance : fairPriceLevel();
  const over = Math.max(0, level - tolerance);
  const deal = Math.min(2, Math.max(0, tolerance - level));
  return clamp(1 - over * 0.16 + deal * 0.02, 0.45, 1.06);
}
function updateTableDirty(table) {
  if (!table || !table.seats) return;
  table.dirty = table.seats.some((s) => s.dirty);
}
function makeTableDirtyPlate(table, seat) {
  if (seat.dirtyMesh) return;
  const plate = makePlateMesh(true);
  plate.position.set(seat.plate[0], 0.875, seat.plate[1]);
  plate.rotation.y = rand(-0.4, 0.4);
  table.mesh.add(plate);
  seat.dirtyMesh = plate;
  seat.dirty = true;
  updateTableDirty(table);
}
function cleanTable(table, silent = false) {
  if (!table || !table.seats) return;
  for (const seat of table.seats) {
    if (seat.dirtyMesh) {
      table.mesh.remove(seat.dirtyMesh);
      seat.dirtyMesh.traverse((o) => { if (o.isMesh) disposeGeometrySafe(o); });
      seat.dirtyMesh = null;
    }
    seat.dirty = false;
  }
  updateTableDirty(table);
  if (!silent) {
    sfx.clean();
    floatText(table.x, 1.5, table.z, '✨', 'star');
  }
}
function freeSeat(seat) { if (seat) seat.customer = null; }
function tableHasCustomers(table) {
  return table.seats.some((s) => s.customer);
}
function findFreeSeat() {
  const candidates = [];
  const doorActor = { x: DOOR.x, z: 10.85, navMode: 'customer' };
  for (const table of state.furniture) {
    if (!isTableType(table.type) || table.dirty) continue;
    for (const seat of table.seats) {
      if (seat.customer) continue;
      // A legacy save may contain furniture in an enclosed corner; never seat
      // a guest at a chair the customer pathfinder cannot actually reach.
      if (!moveTargetReachable(doorActor, seatWorld(table, seat), 'customer')) continue;
      candidates.push({ table, seat });
    }
  }
  if (!candidates.length) return null;
  // Favour tables that already have a guest (feels lively), but keep variety.
  const occupiedTables = candidates.filter((c) => tableHasCustomers(c.table));
  return pick(occupiedTables.length && Math.random() < 0.35 ? occupiedTables : candidates);
}
function cleanPoint(table) {
  const free = table.seats.filter((s) => !s.customer);
  const seat = free.length ? pick(free) : table.seats[0];
  return seatWorld(table, seat);
}
function seatFacingRotation(table, seat) {
  const rot = table.rot || 0;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const wx = -seat.x * cos - seat.z * sin;
  const wz = seat.x * sin - seat.z * cos;
  return Math.atan2(wx, wz);
}

/* ---------------- ORDERS / COOKING ---------------- */
function claimOrder(order, stove, actor) {
  order.status = 'cooking';
  order.cookBy = actor.id;
  order.stoveId = stove.id;
  stove.cook = { orderId: order.id, progress: 0, by: actor.id };
}
function releaseCookingOrder(order) {
  if (!order) return;
  for (const f of state.furniture) {
    if (isStationType(f.type) && f.cook && f.cook.orderId === order.id) f.cook = null;
  }
  if (order.status === 'cooking') {
    order.status = 'waiting';
    order.cookBy = null;
    order.stoveId = null;
  }
}
function finishCook(order, stove, actor) {
  if (!order || !runtime.orders.includes(order)) return;
  order.status = 'ready';
  order.cookBy = null;
  stove.cook = null;
  const dish = makeDish(order.dishId);
  const anchor = stove.mesh.userData.readyAnchor || new THREE.Vector3(0, 1.1, 0.12);
  dish.position.copy(anchor);
  dish.rotation.y = rand(-0.3, 0.3);
  stove.mesh.add(dish);
  stove.ready = { orderId: order.id, mesh: dish };
  sfx.ding();
  floatText(stove.x, 2.0, stove.z, 'Pedido pronto!', 'gold');
}
function attachCarry(actor, order, mesh) {
  actor.carry = { orderId: order.id, mesh };
  if (mesh.parent) mesh.parent.remove(mesh);
  mesh.position.set(0.32, 0.98, 0.3);
  mesh.rotation.set(0, 0, 0);
  mesh.scale.setScalar(0.9);
  actor.root.add(mesh);
}
function dropCarry(actor, returnOrder = false) {
  if (!actor || !actor.carry) return;
  const order = orderById(actor.carry.orderId);
  const mesh = actor.carry.mesh;
  if (mesh && mesh.parent) mesh.parent.remove(mesh);
  if (mesh) mesh.traverse((o) => { if (o.isMesh) disposeGeometrySafe(o); });
  actor.carry = null;
  if (returnOrder && order && runtime.orders.includes(order)) {
    order.status = 'waiting';
    order.deliverBy = null;
  }
}
function pickupDishFromStove(stove, actor) {
  if (!stove || !stove.ready) return null;
  const order = orderById(stove.ready.orderId);
  const mesh = stove.ready.mesh;
  stove.ready = null;
  if (!order || !runtime.orders.includes(order)) {
    if (mesh) { if (mesh.parent) mesh.parent.remove(mesh); }
    return null;
  }
  order.status = 'delivering';
  order.deliverBy = actor.id;
  attachCarry(actor, order, mesh);
  return order;
}
function serveDishToCustomer(actor, customer, silent = false) {
  if (!customer || customer.state !== 'waiting') {
    if (actor && actor.carry) dropCarry(actor, false);
    return false;
  }
  const order = customer.order;
  if (!order) return false;
  order.status = 'served';
  removeOrder(order);
  const dishMesh = actor && actor.carry && actor.carry.orderId === order.id ? actor.carry.mesh : null;
  if (actor && actor.carry) actor.carry = null;
  if (dishMesh) {
    if (dishMesh.parent) dishMesh.parent.remove(dishMesh);
    dishMesh.position.set(customer.seat.plate[0], 0.875, customer.seat.plate[1]);
    dishMesh.rotation.set(0, rand(-0.4, 0.4), 0);
    dishMesh.scale.setScalar(1);
    customer.table.mesh.add(dishMesh);
    customer.seat.dish = dishMesh;
  }
  customer.dishId = order.dishId;
  customer.orderPrice = order.price || priceFor(order.dishId);
  customer.priceMarkup = order.markup || 1;
  customer.priceLevel = Number.isFinite(order.priceLevel) ? order.priceLevel : dishPriceLevel(order.dishId);
  customer.priceOver = Math.max(0, customer.priceLevel - (Number.isFinite(order.priceTolerance) ? order.priceTolerance : fairPriceLevel()));
  customer.priceDeal = Math.max(0, (Number.isFinite(order.priceTolerance) ? order.priceTolerance : fairPriceLevel()) - customer.priceLevel);
  // The price the customer expected is locked when the order is placed, so a
  // later menu change cannot retroactively make the meal fair or unfair.
  const priceMood = priceMoodForOrder(order);
  customer.priceMood = priceMood;
  customer.satisfaction = clamp(customer.patience / customer.maxPatience, 0, 1) * priceMood;
  customer.order = null;
  customer.state = 'eating';
  customer.eatTimer = rand(3.7, 6.6);
  if (!silent) {
    sfx.serve();
    const reaction = customer.priceOver > 0
      ? (customer.priceOver > 1 ? '💸 Preço salgado!' : '😐 Meio caro...')
      : customer.priceDeal > 0 ? '😋 Que pechincha!' : pick(['😋', 'Bom apetite!', '❤️', 'Perfeito!']);
    floatAtActor(customer, reaction, customer.priceOver > 0 ? 'bad' : 'star');
  }
  return true;
}
function cancelCustomerOrder(customer) {
  if (!customer) return;
  const order = customer.order;
  customer.order = null;
  if (!order) return;
  releaseCookingOrder(order);
  for (const f of state.furniture) {
    if (isStationType(f.type) && f.ready && f.ready.orderId === order.id) {
      if (f.ready.mesh && f.ready.mesh.parent) f.ready.mesh.parent.remove(f.ready.mesh);
      f.ready = null;
    }
  }
  for (const a of runtime.actors) {
    if (a.carry && a.carry.orderId === order.id) dropCarry(a, false);
  }
  removeOrder(order);
}

/* ============================================================
   CUSTOMER PERSONALITY + GUEST REVIEWS
   ============================================================ */
// Every guest gets a name and a small personality that nudges patience,
// price tolerance and tips. Roughly one in thirty guests also leaves a public
// review built from satisfaction, service speed and how fair the price felt.
const CUSTOMER_NAMES = [
  'Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Felipe', 'Gabriela', 'Hugo',
  'Isabel', 'João', 'Karina', 'Lucas', 'Marina', 'Nelson', 'Olívia', 'Paulo',
  'Rafael', 'Sofia', 'Tiago', 'Vitória', 'Yara', 'Zeca', 'Bianca', 'Caio'
];
const CUSTOMER_PROFILES = {
  regular: {
    id: 'regular', icon: '🙂', labelPt: 'Cliente', labelEn: 'Regular',
    patience: 1, priceShift: 0, tip: 1,
    flavor: {
      positive: { pt: 'Já virou meu lugar favorito.', en: 'It is already my favorite spot.' },
      mixed: { pt: 'Ainda dá para melhorar.', en: 'There is still room to improve.' },
      negative: { pt: 'Esperava mais da casa.', en: 'I expected more from this place.' }
    }
  },
  gourmet: {
    id: 'gourmet', icon: '🍷', labelPt: 'Gourmet', labelEn: 'Foodie',
    patience: 0.92, priceShift: -1, tip: 1.15,
    flavor: {
      positive: { pt: 'A execução do prato me surpreendeu.', en: 'The execution of the dish surprised me.' },
      mixed: { pt: 'Faltou um pouco de técnica no prato.', en: 'The dish lacked a bit of technique.' },
      negative: { pt: 'Não estava à altura da proposta.', en: 'It did not live up to the concept.' }
    }
  },
  family: {
    id: 'family', icon: '👨‍👩‍👧', labelPt: 'Família', labelEn: 'Family',
    patience: 1.12, priceShift: 0, tip: 1.05,
    flavor: {
      positive: { pt: 'As crianças adoraram o espaço.', en: 'The kids loved the space.' },
      mixed: { pt: 'O espaço é bom, mas a espera cansou.', en: 'The space is nice, but the wait wore us out.' },
      negative: { pt: 'Não foi fácil com as crianças.', en: 'It was not easy with the kids.' }
    }
  },
  hurried: {
    id: 'hurried', icon: '⏱️', labelPt: 'Apressado', labelEn: 'In a hurry',
    patience: 0.8, priceShift: 0, tip: 0.9,
    flavor: {
      positive: { pt: 'Entrei, comi e saí no tempo certo.', en: 'I walked in, ate and left right on time.' },
      mixed: { pt: 'Precisava de mais agilidade.', en: 'I needed more speed.' },
      negative: { pt: 'Perdi tempo demais esperando.', en: 'I wasted too much time waiting.' }
    }
  },
  tourist: {
    id: 'tourist', icon: '📷', labelPt: 'Turista', labelEn: 'Tourist',
    patience: 1.05, priceShift: 1, tip: 1.1,
    flavor: {
      positive: { pt: 'O ambiente é charmoso e rende boas fotos.', en: 'The place is charming and makes great photos.' },
      mixed: { pt: 'Bonito, mas esperava mais do atendimento.', en: 'Pretty, but I expected better service.' },
      negative: { pt: 'Não valeu a parada.', en: 'Not worth the stop.' }
    }
  },
  generous: {
    id: 'generous', icon: '😄', labelPt: 'Generoso', labelEn: 'Generous',
    patience: 1, priceShift: 1, tip: 1.3,
    flavor: {
      positive: { pt: 'A casa merece um brinde!', en: 'This place deserves a toast!' },
      mixed: { pt: 'Com alguns ajustes, fica excelente.', en: 'With a few tweaks, it would be excellent.' },
      negative: { pt: 'Fiquei triste com a experiência.', en: 'The experience left me sad.' }
    }
  }
};
const CUSTOMER_PROFILE_LIST = Object.values(CUSTOMER_PROFILES);

function customerProfileLabel(profile) {
  if (!profile) return '';
  return state.language === 'en' ? profile.labelEn : profile.labelPt;
}
function reviewServicePhrase(score, en) {
  if (score >= 0.8) return en ? 'the service was quick and attentive' : 'o atendimento foi rápido e atencioso';
  if (score >= 0.58) return en ? 'the service was friendly' : 'o atendimento foi simpático';
  if (score >= 0.36) return en ? 'the service took a while' : 'o atendimento demorou um pouco';
  return en ? 'I waited far too long to be served' : 'esperei demais para ser atendido';
}
function reviewPricePhrase(over, deal, en) {
  if (over >= 2) return en ? 'the price felt too high for the plate' : 'o preço ficou salgado para o que veio no prato';
  if (over >= 1) return en ? 'the price was a bit steep' : 'o preço estava um pouco salgado';
  if (deal >= 1) return en ? 'the price was a pleasant surprise' : 'o preço foi uma agradável surpresa';
  return en ? 'the price was fair' : 'o preço estava justo';
}
function reviewFoodPhrase(satisfaction, en) {
  if (satisfaction >= 0.74) return en ? 'the food was delicious' : 'a comida estava deliciosa';
  if (satisfaction >= 0.48) return en ? 'the food was good' : 'a comida estava boa';
  if (satisfaction >= 0.3) return en ? 'the food was just okay' : 'a comida estava apenas ok';
  return en ? 'the food was disappointing' : 'a comida deixou a desejar';
}
function capitalizePhrase(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}
function buildCustomerReview(customer) {
  if (!customer) return null;
  const profile = customer.profile || CUSTOMER_PROFILES.regular;
  const satisfaction = clamp(Number(customer.satisfaction) || 0, 0, 1);
  const serviceScore = customer.maxPatience > 0
    ? clamp(customer.patience / customer.maxPatience, 0, 1)
    : 1;
  const priceOver = Math.max(0, Number(customer.priceOver) || 0);
  const priceDeal = Math.max(0, Number(customer.priceDeal) || 0);
  const priceMood = clamp(Number(customer.priceMood) || 1, 0.45, 1.06);
  const priceScore = clamp((priceMood - 0.45) / 0.61, 0, 1);
  const overall = clamp(satisfaction * 0.5 + serviceScore * 0.3 + priceScore * 0.2, 0, 1);
  let tone = 'mixed';
  if (overall >= 0.76 && priceOver < 2) tone = 'rave';
  else if (overall >= 0.58 && priceOver < 2) tone = 'praise';
  else if (overall < 0.26) tone = 'angry';
  else if (overall < 0.42) tone = 'complain';
  const stars = { rave: 5, praise: 4, mixed: 3, complain: 2, angry: 1 }[tone];
  const flavorKey = tone === 'rave' || tone === 'praise' ? 'positive' : (tone === 'mixed' ? 'mixed' : 'negative');
  const flavor = profile.flavor?.[flavorKey] || CUSTOMER_PROFILES.regular.flavor[flavorKey];
  const foodPt = reviewFoodPhrase(satisfaction, false);
  const foodEn = reviewFoodPhrase(satisfaction, true);
  const servicePt = reviewServicePhrase(serviceScore, false);
  const serviceEn = reviewServicePhrase(serviceScore, true);
  const pricePt = reviewPricePhrase(priceOver, priceDeal, false);
  const priceEn = reviewPricePhrase(priceOver, priceDeal, true);
  let pt, en;
  if (tone === 'rave') {
    pt = `${capitalizePhrase(foodPt)}! ${capitalizePhrase(servicePt)} e ${pricePt}. ${flavor.pt}`;
    en = `${capitalizePhrase(foodEn)}! ${capitalizePhrase(serviceEn)} and ${priceEn}. ${flavor.en}`;
  } else if (tone === 'praise') {
    pt = `${capitalizePhrase(foodPt)}. ${capitalizePhrase(servicePt)} e ${pricePt}. ${flavor.pt}`;
    en = `${capitalizePhrase(foodEn)}. ${capitalizePhrase(serviceEn)} and ${priceEn}. ${flavor.en}`;
  } else if (tone === 'mixed') {
    pt = `${capitalizePhrase(foodPt)}, mas ${servicePt} e ${pricePt}. ${flavor.pt}`;
    en = `${capitalizePhrase(foodEn)}, but ${serviceEn} and ${priceEn}. ${flavor.en}`;
  } else if (tone === 'complain') {
    pt = `${capitalizePhrase(foodPt)}. ${capitalizePhrase(servicePt)} e ${pricePt}. ${flavor.pt}`;
    en = `${capitalizePhrase(foodEn)}. ${capitalizePhrase(serviceEn)} and ${priceEn}. ${flavor.en}`;
  } else {
    pt = `${capitalizePhrase(foodPt)}. ${capitalizePhrase(servicePt)}, ${pricePt}. ${flavor.pt}`;
    en = `${capitalizePhrase(foodEn)}. ${capitalizePhrase(serviceEn)}, ${priceEn}. ${flavor.en}`;
  }
  return {
    id: uid('r'),
    name: customer.customerName || (state.language === 'en' ? 'Guest' : 'Cliente'),
    icon: profile.icon || '💬',
    profilePt: profile.labelPt,
    profileEn: profile.labelEn,
    tone, stars,
    day: state.day,
    pt, en
  };
}
function maybeLeaveCustomerReview(customer) {
  if (!customer || isEventActive('critic')) return false;
  if (Math.random() >= 1 / 30) return false;
  const review = buildCustomerReview(customer);
  if (!review) return false;
  state.reviews = [review, ...(state.reviews || [])].slice(0, 12);
  if (!Array.isArray(state.dayStats.reviews)) state.dayStats.reviews = [];
  state.dayStats.reviews.push(review);
  const en = state.language === 'en';
  const body = en ? review.en : review.pt;
  const who = `${review.name} · ${en ? review.profileEn : review.profilePt}`;
  const bad = review.tone === 'complain' || review.tone === 'angry';
  toast(`${who}: ${body}`, bad ? 'bad' : 'good', '💬');
  floatAtActor(customer, '💬 ' + '★'.repeat(review.stars), bad ? 'bad' : 'star');
  return true;
}

class Customer extends Actor {
  constructor(seatInfo) {
    const style = {
      skin: pick(SKIN_COLORS), shirt: pick(SHIRT_COLORS), pants: pick(PANTS_COLORS),
      hair: pick(HAIR_COLORS), hairStyle: pick(['short', 'short', 'bun', 'long', 'cap', 'curly']),
      scale: rand(0.9, 1.04)
    };
    super('customer', makeCharacter('customer', style), {
      x: DOOR.x, z: DOOR.outsideZ, speed: rand(2.4, 2.75), navMode: 'customer', rot: Math.PI
    });
    this.table = seatInfo.table;
    this.seat = seatInfo.seat;
    this.seat.customer = this.id;
    this.state = 'entering';
    this.decideTimer = 0;
    this.patience = 0;
    this.customerName = pick(CUSTOMER_NAMES);
    this.profile = pick(CUSTOMER_PROFILE_LIST);
    this.maxPatience = (38 + state.reputation * 2.5) * patienceMultiplier() * this.profile.patience;
    this.satisfaction = 0.5;
    this.priceTolerance = clamp(customerPriceTolerance() + this.profile.priceShift, 0, PRICE_LEVELS.length - 1);
    this.eatTimer = 0;
    this.order = null;
    this.dishId = null;
    this.paid = false;
    this.leaving = false;
    this.takeOrderAssigned = null;
    this.root.rotation.y = Math.PI;
    runtime.customers.push(this);
    this.enterRestaurant();
  }
  enterRestaurant() {
    const seatPos = seatWorld(this.table, this.seat);
    startTask(this, [
      { type: 'direct', target: { x: DOOR.x, z: 10.85 }, speed: 2.55, label: 'Entrando...' },
      { type: 'move', target: seatPos, mode: 'customer', label: 'Indo à mesa...' },
      { type: 'do', fn: () => this.sitDown() }
    ], { label: 'Entrando...' });
  }
  sitDown() {
    if (!runtime.customers.includes(this)) return;
    this.state = 'deciding';
    this.seated = true;
    const seatPos = seatWorld(this.table, this.seat);
    this.setPosition(seatPos.x, seatPos.z);
    this.root.rotation.y = seatFacingRotation(this.table, this.seat);
    this.decideTimer = rand(1.9, 3.6) * (1 - clamp((state.reputation - 2) * 0.025, 0, 0.15));
    sfx.tone(1568, 0.07, 'sine', 0.035);
    sfx.tone(2093, 0.09, 'sine', 0.025, 0.05);
  }
  placeOrder() {
    if (this.state !== 'deciding' || !runtime.customers.includes(this)) return;
    const options = enabledDishes();
    if (!options.length) { this.leaveAngry(); return; }
    const dish = chooseDishForCustomer(this);
    const markup = dishMarkup(dish.id);
    const priceLevel = dishPriceLevel(dish.id);
    const order = {
      id: uid('o'),
      customerId: this.id,
      tableId: this.table.id,
      seatId: this.seat.id,
      dishId: dish.id,
      price: priceFor(dish.id),
      markup,
      priceLevel,
      priceTolerance: this.priceTolerance,
      priceOver: Math.max(0, priceLevel - this.priceTolerance),
      status: 'waiting',
      createdAt: state.elapsed,
      cookBy: null,
      deliverBy: null,
      stoveId: null
    };
    runtime.orders.push(order);
    this.order = order;
    this.state = 'waiting';
    this.maxPatience = (38 + state.reputation * 2.5) * patienceMultiplier() * (this.profile?.patience || 1);
    this.patience = this.maxPatience;
    this.takeOrderAssigned = null;
    sfx.tone(880, 0.06, 'triangle', 0.035);
  }
  update(dt) {
    super.update(dt);
    if (!state.running || state.summaryOpen) return;
    if (this.state === 'deciding') {
      this.decideTimer -= dt;
      if (this.decideTimer <= 0) this.placeOrder();
    } else if (this.state === 'waiting') {
      this.patience -= dt;
      if (this.patience <= 0) this.leaveAngry();
    } else if (this.state === 'eating') {
      this.eatTimer -= dt;
      if (this.eatTimer <= 0) this.finishEating();
    }
  }
  leaveAngry() {
    if (this.leaving || !runtime.customers.includes(this)) return;
    this.leaving = true;
    this.state = 'angry';
    this.seated = false;
    this.root.position.y = 0;
    cancelTask(this, true);
    cancelCustomerOrder(this);
    freeSeat(this.seat);
    this.seat.dish = null;
    this.table.dirty = this.table.seats.some((s) => s.dirty);
    const gradualWalkoutPenalty = 0.035 + Math.max(0, state.reputation - 4) * 0.012;
    state.reputation = clamp(state.reputation - gradualWalkoutPenalty, 0.5, 5);
    evaluateDishUnlocks({ notify: false });
    state.stats.angry++;
    state.dayStats.angry++;
    sfx.angry();
    floatAtActor(this, '😤', 'bad');
    toast('Um cliente foi embora sem ser atendido. Reputação caiu.', 'bad', '😤');
    this.walkOut();
  }
  finishEating() {
    if (!runtime.customers.includes(this)) return;
    this.state = 'paying';
    this.seated = false;
    this.root.position.y = 0;
    if (this.seat.dish) {
      if (this.seat.dish.parent) this.seat.dish.parent.remove(this.seat.dish);
      this.seat.dish = null;
    }
    makeTableDirtyPlate(this.table, this.seat);
    freeSeat(this.seat);
    const pay = PAY;
    startTask(this, [
      { type: 'move', target: pay, mode: 'customer', label: 'Indo pagar...' },
      {
        type: 'wait', duration: 0.75, label: 'Pagando...',
        onEnd: () => this.payBill()
      },
      { type: 'move', target: { x: DOOR.x, z: 10.9 }, mode: 'customer', label: 'Saindo...' },
      { type: 'direct', target: { x: DOOR.x, z: DOOR.outsideZ + 1.4 }, speed: 2.7, label: 'Até logo!' },
      { type: 'do', fn: () => removeCustomer(this) }
    ], { label: 'Pagando...' });
  }
  payBill() {
    if (this.paid) return;
    this.paid = true;
    if (this.dishId) {
      runtime.dishSales = runtime.dishSales || {};
      runtime.dishSales[this.dishId] = (runtime.dishSales[this.dishId] || 0) + 1;
      if (state.editMode) refreshEditUI();
    }
    const base = this.orderPrice || priceFor(this.dishId);
    const critic = isEventActive('critic');
    const tip = base * (0.08 + 0.32 * this.satisfaction) * (1 + ambience() * 0.012) * (critic ? 1.6 : 1) * tipMultiplier() * (this.profile?.tip || 1);
    const total = Math.max(1, Math.round(base + tip));
    addMoney(total, this.root.position.x, this.root.position.z, '+$' + total);
    state.stats.served++;
    state.dayStats.served++;
    state.reputation = clamp(state.reputation + 0.022 + 0.038 * this.satisfaction + (critic ? 0.03 : 0), 0.5, 5);
    evaluateDishUnlocks({ notify: true });
    sfx.cash();
    const reviewed = maybeLeaveCustomerReview(this);
    if (!reviewed) {
      floatAtActor(this, critic ? '🎩 Crítico encantado!' : pick(['⭐', '★ Reputação!', 'Obrigado!']), 'star');
    }
    this.dishId = null;
  }
  walkOut() {
    startTask(this, [
      { type: 'move', target: { x: DOOR.x, z: 10.9 }, mode: 'customer', label: 'Saindo...' },
      { type: 'direct', target: { x: DOOR.x, z: DOOR.outsideZ + 1.6 }, speed: 2.7, label: 'Até logo!' },
      { type: 'do', fn: () => removeCustomer(this) }
    ], { label: 'Saindo...' });
  }
  remove() {
    freeSeat(this.seat);
    const i = runtime.customers.indexOf(this);
    if (i >= 0) runtime.customers.splice(i, 1);
    super.remove();
  }
}
function removeCustomer(c) {
  if (!c) return;
  freeSeat(c.seat);
  if (c.order) cancelCustomerOrder(c);
  c.remove();
}

/* ============================================================
   CRITIC COUPLE — MILESTONE REVIEWS
   ============================================================ */
// Pedro and Letícia are a scripted duo, not part of the random event pool.
// They visit once when the restaurant reaches four stars and again at five,
// walking through the room and inspecting both the kitchen and the dining area.
const CRITIC_PROFILES = {
  pedro: {
    name: 'Pedro', icon: '🎩',
    style: {
      skin: '#8d5a3b', hair: '#1c140e', hairStyle: 'short',
      shirt: '#252a33', pants: '#1b1f26', apron: '#1b1f26', suit: true, tie: '#7a2b2e',
      lipColor: '#6f3c34', scale: 1.05
    }
  },
  leticia: {
    name: 'Letícia', icon: '💃',
    style: {
      skin: '#f2d5c0', hair: '#2a1b13', hairStyle: 'long',
      shirt: '#15151a', pants: '#15151a', apron: '#15151a', dress: true, dressTrim: '#2c2c35',
      lipColor: '#a8323f', scale: 0.99
    }
  }
};
const CRITIC_MILESTONES = {
  4: {
    stars: 4,
    title: 'Quatro estrelas',
    arrival: 'Pedro e Letícia, críticos gastronômicos, chegaram para avaliar a cozinha e o salão.',
    quote: '“A cozinha tem personalidade e o salão é acolhedor. Ainda há espaço para refinar a experiência — mas o resultado merece quatro estrelas.”',
    note: 'A crítica registrou a evolução do restaurante. Continue se dedicando: cinco estrelas é logo ali.',
    thanks: '',
    reward: 320
  },
  5: {
    stars: 5,
    title: 'Cinco estrelas',
    arrival: 'Pedro e Letícia voltaram. Desta vez, querem ver o restaurante no seu melhor.',
    quote: '“Chegamos com expectativa e saímos encantados. Cada detalhe, do prato ao serviço, conta uma história. Obrigado pelo esforço, chef: cinco estrelas!”',
    note: 'A crítica se rendeu ao seu restaurante.',
    thanks: 'Pedro e Letícia agradecem o carinho e a dedicação de toda a equipe.',
    reward: 780
  }
};
let criticVisit = null;
let criticCooldownUntil = 0;

class Critic extends Actor {
  constructor(profile, offset) {
    super('critic', makeCharacter('critic', profile.style), {
      x: DOOR.x + offset, z: DOOR.outsideZ, speed: 2.8, navMode: 'customer', rot: Math.PI, labelClass: 'critic'
    });
    this.profile = profile;
    this.name = profile.name;
    this.stateText = 'Chegando...';
    runtime.critics.push(this);
  }
  remove() {
    const i = runtime.critics.indexOf(this);
    if (i >= 0) runtime.critics.splice(i, 1);
    super.remove();
  }
}

function findCriticSpot(mode, candidates, avoid = null) {
  for (const p of candidates) {
    if (avoid && dist2(p.x, p.z, avoid.x, avoid.z) < 1.0) continue;
    if (blockedWorld(p.x, p.z, mode)) continue;
    if (!findPath(DOOR.x, 10.8, p.x, p.z, mode).length) continue;
    return p;
  }
  return null;
}

function criticArrived(actor) {
  if (!criticVisit) return;
  if (actor) actor.stateText = 'Pronto para a nota';
  criticVisit.arrived++;
  if (criticVisit.arrived >= 2 && criticVisit.phase === 'enter') {
    criticVisit.phase = 'review';
    criticVisit.timer = 0.7;
  }
}

function startCriticVisit(stars) {
  const def = CRITIC_MILESTONES[stars];
  if (!def || criticVisit) return;
  closeCriticReview();
  const pedro = new Critic(CRITIC_PROFILES.pedro, -0.42);
  const leticia = new Critic(CRITIC_PROFILES.leticia, 0.42);
  const kitchen = findCriticSpot('staff', [
    { x: -3.9, z: -6.75 }, { x: -2.9, z: -6.75 }, { x: 0, z: -6.75 },
    { x: 2.9, z: -6.75 }, { x: 3.9, z: -6.75 }, { x: -4, z: -4.2 }, { x: 0, z: -4.2 }
  ]) || { x: -3.9, z: -6.75 };
  const dining = findCriticSpot('customer', [
    { x: 2.8, z: 2.4 }, { x: 0, z: 2.4 }, { x: -2.8, z: 2.4 },
    { x: 2.8, z: 4.6 }, { x: -2.8, z: 4.6 }, { x: 0, z: 4.6 },
    { x: 2.8, z: 6.4 }, { x: 0, z: 6.4 }
  ]) || { x: 2.8, z: 2.4 };
  const finalPedro = findCriticSpot('staff', [
    { x: -0.8, z: 3.1 }, { x: -1.4, z: 3.1 }, { x: -0.8, z: 4.0 }, { x: 0, z: 4.0 }
  ]) || { x: -0.8, z: 3.1 };
  const finalLeticia = findCriticSpot('customer', [
    { x: 0.8, z: 3.1 }, { x: 1.4, z: 3.1 }, { x: 0.8, z: 4.0 }, { x: 0, z: 4.0 }
  ], finalPedro) || { x: 0.8, z: 3.1 };
  criticVisit = {
    stars, def, pedro, leticia, arrived: 0, phase: 'enter', timer: 0,
    reviewShown: false, reviewPaused: false, resumeSpeed: 1, autoClose: 0,
    finalPedro, finalLeticia, deadline: state.elapsed + 24, leaveDeadline: 0
  };
  toast(def.arrival, 'gold', '🎩');
  sfx.ding();
  // Pedro uses staff navigation so he can step up to the kitchen pass.
  startTask(pedro, [
    { type: 'direct', target: { x: DOOR.x - 0.4, z: 10.8 }, speed: 2.8, label: 'Entrando...' },
    { type: 'move', target: kitchen, mode: 'staff', label: 'Avaliando a cozinha...' },
    { type: 'wait', duration: 3.6, label: 'Avaliando a cozinha...', onEnd: () => { pedro.stateText = 'Cozinha avaliada'; } },
    { type: 'move', target: finalPedro, mode: 'staff', label: 'Voltando ao salão...' },
    { type: 'do', fn: (a) => { a.root.rotation.y = 0; criticArrived(a); } }
  ], { label: 'Avaliando...' });
  // Letícia stays in the dining room and studies the whole front of house.
  startTask(leticia, [
    { type: 'direct', target: { x: DOOR.x + 0.4, z: 10.8 }, speed: 2.8, label: 'Entrando...' },
    { type: 'move', target: dining, mode: 'customer', label: 'Observando o salão...' },
    { type: 'wait', duration: 3.9, label: 'Observando o salão...', onEnd: () => { leticia.stateText = 'Salão avaliado'; } },
    { type: 'move', target: finalLeticia, mode: 'customer', label: 'Voltando ao centro...' },
    { type: 'do', fn: (a) => { a.root.rotation.y = 0; criticArrived(a); } }
  ], { label: 'Observando...' });
}

function showCriticReview(stars, def) {
  const v = criticVisit;
  if (!v || v.reviewShown) return;
  v.reviewShown = true;
  state.criticVisits[stars] = true;
  writeSave();
  const reward = def.reward || 0;
  if (reward > 0) {
    addMoney(reward, null, null);
    toast('Prêmio da crítica: +' + fmtMoney(reward) + ' no caixa!', 'gold', '💰');
  }
  const el = $('#criticReview');
  if (el) {
    $('#crSub').textContent = def.title;
    $('#crStars').innerHTML = '<span class="on">' + '★'.repeat(stars) + '</span>' +
      (stars < 5 ? '<span class="off">' + '★'.repeat(5 - stars) + '</span>' : '');
    $('#crQuote').textContent = def.quote;
    $('#crNote').textContent = def.thanks ? def.note + ' ' + def.thanks : def.note;
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
  }
  sfx.tone(523, 0.18, 'sine', 0.06);
  sfx.tone(659, 0.18, 'sine', 0.05, 0.12);
  sfx.tone(784, 0.28, 'sine', 0.05, 0.24);
  // Pause the simulation while the review card is open so nobody is served
  // (or gets impatient) behind the overlay.
  v.resumeSpeed = state.speed > 0 ? state.speed : 1;
  if (!state.paused) {
    v.reviewPaused = true;
    setSpeed(0);
  }
  clearTimeout(v.autoClose);
  v.autoClose = setTimeout(() => { if (criticVisit === v) closeCriticReview(); }, 9000);
}

function closeCriticReview() {
  const el = $('#criticReview');
  if (el) {
    el.classList.remove('show');
    el.setAttribute('aria-hidden', 'true');
  }
  const v = criticVisit;
  if (!v) return;
  clearTimeout(v.autoClose);
  v.autoClose = 0;
  if (v.reviewPaused) {
    v.reviewPaused = false;
    if (state.started && !state.summaryOpen) setSpeed(v.resumeSpeed || 1);
  }
}

function finishCriticVisit() {
  const v = criticVisit;
  if (!v) return;
  closeCriticReview();
  criticVisit = null;
  criticCooldownUntil = state.elapsed + 28;
  if (v.pedro && runtime.critics.includes(v.pedro)) v.pedro.remove();
  if (v.leticia && runtime.critics.includes(v.leticia)) v.leticia.remove();
}

function checkCriticMilestone() {
  if (!state.started || state.closing || state.summaryOpen || criticVisit) return;
  if (state.elapsed < criticCooldownUntil) return;
  if (state.reputation >= 4 && !state.criticVisits[4]) startCriticVisit(4);
  else if (state.reputation >= 5 && !state.criticVisits[5]) startCriticVisit(5);
}

function updateCriticVisit(dt) {
  const v = criticVisit;
  if (!v) return;
  if (v.phase === 'enter') {
    if (state.elapsed > v.deadline) {
      // Safety net for unusual furniture layouts: bring the pair to the
      // review marks instead of letting the milestone stall forever.
      cancelTask(v.pedro, true);
      cancelTask(v.leticia, true);
      v.pedro.setPosition(v.finalPedro.x, v.finalPedro.z);
      v.leticia.setPosition(v.finalLeticia.x, v.finalLeticia.z);
      v.pedro.root.rotation.y = 0;
      v.leticia.root.rotation.y = 0;
      v.pedro.stateText = 'Pronto para a nota';
      v.leticia.stateText = 'Pronto para a nota';
      v.arrived = 2;
      v.phase = 'review';
      v.timer = 0.4;
    }
    return;
  }
  if (v.phase === 'review') {
    v.timer -= dt;
    if (!v.reviewShown && v.timer <= 0) {
      showCriticReview(v.stars, v.def);
      v.timer = 1.2;
    } else if (v.reviewShown && v.timer <= 0) {
      v.phase = 'leave';
      v.leaveDeadline = state.elapsed + 14;
      closeCriticReview();
      v.pedro.stateText = 'Saindo...';
      v.leticia.stateText = 'Saindo...';
      startTask(v.pedro, [
        { type: 'move', target: { x: DOOR.x - 0.4, z: 10.8 }, mode: 'staff', label: 'Saindo...' },
        { type: 'direct', target: { x: DOOR.x - 0.4, z: DOOR.outsideZ + 1.6 }, speed: 2.6, label: 'Até logo!' },
        { type: 'do', fn: () => { v.pedro.remove(); } }
      ], { label: 'Saindo...' });
      startTask(v.leticia, [
        { type: 'move', target: { x: DOOR.x + 0.4, z: 10.8 }, mode: 'customer', label: 'Saindo...' },
        { type: 'direct', target: { x: DOOR.x + 0.4, z: DOOR.outsideZ + 1.6 }, speed: 2.6, label: 'Até logo!' },
        { type: 'do', fn: () => { v.leticia.remove(); } }
      ], { label: 'Saindo...' });
    }
    return;
  }
  if (v.phase === 'leave') {
    const pedroGone = runtime.critics.indexOf(v.pedro) < 0;
    const leticiaGone = runtime.critics.indexOf(v.leticia) < 0;
    if ((pedroGone && leticiaGone) || state.elapsed > v.leaveDeadline) finishCriticVisit();
  }
}

/* ============================================================
   STAFF AI
   ============================================================ */
class Staff extends Actor {
  constructor(role, name) {
    const def = STAFF_DEFS[role];
    const style = {
      role,
      skin: pick(SKIN_COLORS),
      shirt: role === 'cook' ? '#efe4cf' : '#3d6a74',
      pants: '#303b44',
      hair: pick(HAIR_COLORS),
      hairStyle: pick(['short', 'short', 'bun', 'long'])
    };
    const x = role === 'cook' ? rand(-3.2, 3.2) : rand(-1.5, 2.5);
    const z = role === 'cook' ? -6.8 : -3.6;
    super('staff', makeCharacter('staff', style), {
      x, z, speed: def.speed, navMode: 'staff', role, rot: Math.PI, labelClass: 'staff'
    });
    this.name = name;
    this.def = def;
    this.decideTimer = rand(0.3, 1.1);
    this.wanderTimer = rand(5, 11);
    this.currentTable = null;
    this.stateText = 'Ocioso';
  }
  update(dt) {
    super.update(dt);
    if (!state.running || state.summaryOpen) return;
    if (!this.task) {
      this.decideTimer -= dt;
      this.wanderTimer -= dt;
      if (this.decideTimer <= 0) {
        this.decideTimer = rand(0.45, 0.9);
        this.think();
      }
    }
  }
  think() {
    if (state.closing && runtime.orders.length === 0 && !state.furniture.some((f) => isTableType(f.type) && f.dirty)) return;
    const baristaOnly = this.role === 'barista';
    const barDish = (order) => ['bar', 'dessert'].includes(DISH_BY_ID[order.dishId]?.station);
    const serveFloor = () => {
      const delivery = this.findDeliveryJob(baristaOnly ? barDish : null);
      if (delivery) { this.deliverTask(delivery.order, delivery.stove, delivery.customer); return true; }
      const dirty = this.findDirtyTable();
      if (dirty) { this.cleanTask(dirty.table, dirty.point); return true; }
      const deciding = this.findDecidingCustomer();
      if (deciding) { this.takeOrderTask(deciding); return true; }
      return false;
    };
    // Waiters keep the original priority: serve first, then clean, then cook.
    if (this.role === 'waiter') {
      if (serveFloor()) return;
      const cookJob = this.findCookJob();
      if (cookJob) { this.cookTask(cookJob.order, cookJob.stove); return; }
    } else if (this.role === 'cook') {
      // Cooks stay on the kitchen line; the bar and dessert stations belong
      // to the barista (with waiters and the manager as backup).
      const cookJob = this.findCookJob((order) => !barDish(order));
      if (cookJob) { this.cookTask(cookJob.order, cookJob.stove); return; }
    } else if (baristaOnly) {
      // The barista owns the bar and dessert stations and helps the floor.
      const cookJob = this.findCookJob(barDish);
      if (cookJob) { this.cookTask(cookJob.order, cookJob.stove); return; }
      if (serveFloor()) return;
    } else if (this.role === 'manager') {
      // The manager coordinates: unblock ready dishes, then the kitchen.
      if (serveFloor()) return;
      const cookJob = this.findCookJob();
      if (cookJob) { this.cookTask(cookJob.order, cookJob.stove); return; }
    }
    if (this.wanderTimer <= 0) {
      this.wanderTimer = rand(7, 14);
      this.wander();
    }
  }
  findCookJob(filter = null) {
    const waiting = runtime.orders
      .filter((o) => o.status === 'waiting' && (!filter || filter(o)))
      .sort(sortOrdersByUrgency);
    for (const order of waiting) {
      const stove = findIdleStation(order.dishId, null, (s) => moveTargetReachable(this, stoveFront(s), 'staff'));
      if (stove) return { order, stove };
    }
    return null;
  }
  findDirtyTable() {
    for (const table of state.furniture) {
      if (!isTableType(table.type) || !table.dirty || table.cleanAssigned || tableHasCustomers(table)) continue;
      // Match cleanPoint()'s seat preference, but only return a table if at
      // least one cleaning spot has a real route from the waiter.
      const free = table.seats.filter((s) => !s.customer);
      for (const seat of free.length ? free : table.seats) {
        const point = seatWorld(table, seat);
        if (moveTargetReachable(this, point, 'staff')) return { table, point };
      }
    }
    return null;
  }
  findDeliveryJob(filter = null) {
    const readyJobs = [];
    for (const stove of state.furniture) {
      if (!isStationType(stove.type) || !stove.ready) continue;
      const order = orderById(stove.ready.orderId);
      if (!order || (filter && !filter(order))) continue;
      const customer = customerById(order.customerId);
      if (!customer || customer.state !== 'waiting') continue;
      const front = stoveFront(stove);
      const seat = seatWorld(customer.table, customer.seat);
      if (!moveTargetReachable(this, front, 'staff') || !moveTargetReachable(this, seat, 'staff')) continue;
      readyJobs.push({ order, stove, customer });
    }
    readyJobs.sort((a, b) => sortOrdersByUrgency(a.order, b.order));
    return readyJobs[0] || null;
  }
  findDecidingCustomer() {
    return runtime.customers.find((c) => (
      c.state === 'deciding' && !c.takeOrderAssigned &&
      moveTargetReachable(this, seatWorld(c.table, c.seat), 'staff')
    )) || null;
  }
  wander() {
    let points;
    if (this.role === 'cook') {
      points = [{ x: -3, z: -6.7 }, { x: 3, z: -6.7 }, { x: 0, z: -7.2 }, { x: -5.5, z: -6.8 }, { x: 5.5, z: -6.8 }];
    } else {
      points = [{ x: 0, z: -3.2 }, { x: -4, z: 2 }, { x: 4, z: 2 }, { x: -2, z: 6 }, { x: 2, z: 6 }, { x: 5, z: -3 }];
      if (state.expansion >= 1) points.push({ x: 14, z: 3 }, { x: 18, z: 3 }, { x: 16, z: 6 });
      if (state.expansion >= 2) points.push({ x: 14, z: -2 }, { x: 18, z: -2 });
      if (state.expansion >= 3) points.push({ x: 14, z: 12 }, { x: 18, z: 15 });
    }
    // Idle wandering is cosmetic: never toast or fail a task because a
    // player-built table/machine covers a hangout spot. Try a random order
    // and only walk toward a point that has a real route from here.
    const start = Math.floor(Math.random() * points.length);
    let target = null;
    for (let n = 0; n < points.length; n++) {
      const p = points[(start + n) % points.length];
      if (Math.hypot(this.x - p.x, this.z - p.z) < 0.75) continue;
      if (findPath(this.x, this.z, p.x, p.z, 'staff').length) { target = p; break; }
    }
    if (!target) return;
    startTask(this, [{
      type: 'move', target, mode: 'staff', label: 'Ocioso',
      speed: this.baseSpeed * 0.72, failMessage: ''
    }], {
      label: 'Ocioso'
    });
  }
  cookTask(order, stove) {
    const alive = () => runtime.orders.includes(order) && customerById(order.customerId);
    startTask(this, [
      { type: 'move', target: () => stoveFront(stove), mode: 'staff', label: 'Indo à máquina', abort: () => !alive() },
      {
        type: 'work', duration: cookDuration(order, this), label: 'Cozinhando',
        onStart: (a) => { if (runtime.orders.includes(order) && order.status === 'waiting') claimOrder(order, stove, a); },
        onTick: (a, p) => { if (stove.cook) stove.cook.progress = p; },
        onEnd: (a) => { if (runtime.orders.includes(order)) finishCook(order, stove, a); },
        abort: () => !alive() || order.status !== 'cooking',
        onCancel: () => { if (order.status === 'cooking') releaseCookingOrder(order); }
      }
    ], {
      label: 'Cozinhando',
      onCancel: () => { if (order.status === 'cooking') releaseCookingOrder(order); }
    });
  }
  deliverTask(order, stove, customer) {
    const alive = () => runtime.orders.includes(order) && customer.state === 'waiting' && customer.order === order;
    startTask(this, [
      {
        type: 'move', target: () => stoveFront(stove), mode: 'staff', label: 'Pegando prato',
        abort: () => !alive() || !stove.ready || stove.ready.orderId !== order.id
      },
      { type: 'do', fn: (a) => { if (alive() && stove.ready && stove.ready.orderId === order.id) pickupDishFromStove(stove, a); } },
      { type: 'move', target: () => seatWorld(customer.table, customer.seat), mode: 'staff', label: 'Servindo', abort: () => !alive() },
      {
        type: 'work', duration: 0.42, label: 'Servindo...', abort: () => !alive(),
        onEnd: (a) => { if (alive()) serveDishToCustomer(a, customer); }
      }
    ], {
      label: 'Servindo',
      onCancel: (a) => { if (a.carry) dropCarry(a, true); }
    });
  }
  cleanTask(table, point = null) {
    table.cleanAssigned = this.id;
    this.currentTable = table;
    const targetPoint = point || cleanPoint(table);
    startTask(this, [
      { type: 'move', target: () => targetPoint, mode: 'staff', label: 'Indo limpar', abort: () => !table.dirty },
      {
        type: 'work', duration: 1.7, label: 'Limpando mesa', abort: () => !table.dirty,
        onEnd: () => { cleanTable(table); }
      }
    ], {
      label: 'Limpando',
      onDone: () => { if (table.cleanAssigned === this.id) table.cleanAssigned = null; this.currentTable = null; },
      onCancel: () => { if (table.cleanAssigned === this.id) table.cleanAssigned = null; this.currentTable = null; }
    });
  }
  takeOrderTask(customer) {
    customer.takeOrderAssigned = this.id;
    startTask(this, [
      { type: 'move', target: () => seatWorld(customer.table, customer.seat), mode: 'staff', label: 'Anotando pedido', abort: () => customer.state !== 'deciding' },
      {
        type: 'work', duration: 0.85, label: 'Anotando pedido', abort: () => customer.state !== 'deciding',
        onEnd: () => { if (customer.state === 'deciding') customer.decideTimer = 0.02; }
      }
    ], {
      label: 'Anotando',
      onDone: () => { customer.takeOrderAssigned = null; },
      onCancel: () => { customer.takeOrderAssigned = null; }
    });
  }
}

function roleCount(role) {
  return state.staff.filter((s) => s.role === role).length;
}
// Demand grows with the real number of tables in the dining room, whatever
// their size: the base team covers the four starter tables, every extra pair
// of tables opens another waiter slot and every third extra table opens
// another cook slot. Barista and manager gain one extra slot only in very
// large rooms; a second host would add no bonus, so it stays at 1.
function activeTableCount() {
  return state.furniture.filter((f) => isTableType(f.type)).length;
}
function activeSeatCount() {
  return state.furniture.reduce((sum, f) => {
    if (!isTableType(f.type)) return sum;
    return sum + (Array.isArray(f.seats) ? f.seats.length : tableSeatsFor(f.type).length);
  }, 0);
}
function staffRoleLimit(role) {
  const def = STAFF_DEFS[role];
  if (!def) return 0;
  const base = Math.max(1, def.max || 1);
  const extraTables = Math.max(0, activeTableCount() - 4);
  let limit = base;
  if (role === 'waiter') limit = base + Math.floor(extraTables / 2);
  else if (role === 'cook') limit = base + Math.floor(extraTables / 3);
  else if (role !== 'host') limit = base + Math.floor(extraTables / 12);
  // Removing a table must not turn an existing employee into an over-limit
  // state; the cap can only grow past the team already hired.
  return Math.max(limit, roleCount(role));
}
// A salary above the role's base wage buys faster work and stronger bonuses;
// squeezing it to the minimum makes the employee a little less effective.
// The multiplier is deliberately gentle (0.82x to 1.30x overall) so payroll
// remains a trade-off instead of a no-brainer.
function staffPayFactor(staff) {
  const def = STAFF_DEFS[staff?.role];
  if (!def) return 1;
  const salary = Number(staff?.salary);
  return clamp((Number.isFinite(salary) ? salary : def.salary) / def.salary, 0.7, 1.5);
}
function staffPerformance(staff) {
  return 1 + (staffPayFactor(staff) - 1) * 0.6;
}
function staffPerformanceLabel(staff) {
  const pct = Math.round((staffPerformance(staff) - 1) * 100);
  if (pct === 0) return 'bônus padrão';
  return pct > 0 ? `+${pct}% de bônus` : `${pct}% de bônus`;
}
function rolePayBonus(role) {
  const members = state.staff.filter((s) => s.role === role);
  if (!members.length) return 0;
  return Math.max(...members.map(staffPayFactor));
}
// Specialist bonuses from the expansion staff scale with the best-paid
// member of that role.
function patienceMultiplier() {
  const waitByChoice = { 1: 0.5, 2: 1, 5: 2.5 };
  let mult = (waitByChoice[state.customerWaitMinutes] || 1) * (1 + 0.25 * rolePayBonus('host'));
  if (isEventActive('happyHour')) mult *= 1.2;
  if (isEventActive('rain')) mult *= 1.15;
  return mult;
}
function tipMultiplier() {
  let mult = (1 + 0.15 * rolePayBonus('barista')) * (1 + franchisePerkLevel('charm') * 0.04);
  if (isEventActive('happyHour')) mult *= 1.5;
  return mult;
}
function salaryMultiplier() {
  return 1 - 0.1 * rolePayBonus('manager');
}
function staffPace(actor) {
  if (actor?.kind !== 'staff') return 1;
  return franchiseStaffSpeed() * staffPerformance(actor);
}
function pickStaffPersonality(role) {
  const pools = {
    waiter: ['Atencioso', 'Ágil', 'Caloroso'], cook: ['Criativo', 'Metódico', 'Energia forte'],
    host: ['Sociável', 'Organizado', 'Gentil'], barista: ['Minucioso', 'Animado', 'Tranquilo'],
    manager: ['Estratégico', 'Exigente', 'Diplomático']
  };
  return pick(pools[role] || ['Prestativo', 'Dedicado', 'Confiável']);
}
function staffSalary(staff) {
  const def = STAFF_DEFS[staff.role];
  if (!def) return 0;
  const min = Math.max(1, Math.round(def.salary * 0.7));
  const max = Math.round(def.salary * 1.5);
  return clamp(Math.round(Number(staff.salary) || def.salary), min, max);
}
function staffStatus(staff) {
  const runtimeStaff = runtime.staff.find((s) => s.id === staff.id);
  if (!runtimeStaff) return 'Descansando';
  return runtimeStaff.taskLabel || 'Disponível';
}
function payroll() {
  const total = state.staff.reduce((sum, s) => sum + staffSalary(s), 0);
  return Math.round(total * salaryMultiplier());
}
function hireStaff(role) {
  const def = STAFF_DEFS[role];
  if (!def) return;
  if ((def.expansion || 0) > state.expansion) {
    toast(def.name + ' chega na expansão ' + def.expansion + '.', 'bad', '🔒');
    return;
  }
  const count = state.staff.filter((s) => s.role === role).length;
  const max = staffRoleLimit(role);
  if (count >= max) {
    toast('Limite de ' + max + ' ' + def.name.toLowerCase() + (max > 1 ? 's' : '') + ' atingido.', 'bad', '👥');
    return;
  }
  if (!hasFunds(def.cost)) { sfx.error(); toast('Dinheiro insuficiente para contratar.', 'bad', '💸'); return; }
  spendMoney(def.cost);
  state.stats.spent += def.cost;
  state.dayStats.spent += def.cost;
  const used = new Set(state.staff.map((s) => s.name));
  const available = STAFF_NAMES.filter((n) => !used.has(n));
  const name = pick(available.length ? available : STAFF_NAMES);
  const rec = { id: uid('s'), role, name, personality: pickStaffPersonality(role), salary: def.salary };
  state.staff.push(rec);
  const s = new Staff(role, name);
  s.id = rec.id;
  s.salary = staffSalary(rec);
  runtime.staff.push(s);
  state.stats.hired++;
  sfx.hire();
  spawnBuildDust(s.x, s.z);
  toast(def.name + ' ' + name + ' contratado(a)! Salário: $' + def.salary + '/dia.', 'good', def.icon);
  updateHUD(true);
  renderManageBody();
  writeSave();
}
function fireStaff(staff, silent = false) {
  if (!staff) return;
  for (const t of state.furniture) {
    if (t.cleanAssigned === staff.id) t.cleanAssigned = null;
  }
  for (const c of runtime.customers) {
    if (c.takeOrderAssigned === staff.id) c.takeOrderAssigned = null;
  }
  for (const o of runtime.orders.slice()) {
    if (o.cookBy === staff.id) { releaseCookingOrder(o); }
    if (o.deliverBy === staff.id) { o.status = 'waiting'; o.deliverBy = null; }
  }
  if (staff.carry) dropCarry(staff, true);
  cancelTask(staff, true);
  const si = state.staff.findIndex((s) => s.id === staff.id);
  if (si >= 0) state.staff.splice(si, 1);
  const ri = runtime.staff.indexOf(staff);
  if (ri >= 0) runtime.staff.splice(ri, 1);
  staff.remove();
  if (!silent) {
    sfx.click();
    toast(staff.name + ' foi dispensado(a).', 'bad', '👋');
    renderManageBody();
    updateHUD(true);
    writeSave();
  }
}

/* ============================================================
   PLAYER CHEF
   ============================================================ */
class Player extends Actor {
  constructor() {
    super('player', makeCharacter('player', {
      skin: pick(SKIN_COLORS), hair: pick(HAIR_COLORS), shirt: '#f1e8d6', pants: '#2c3330'
    }), { x: 0, z: 5.6, speed: 3.05, navMode: 'staff', rot: Math.PI, labelClass: 'player' });
    this.role = 'player';
    this.queue = [];
    this.name = 'Chef';
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.48, 24),
      new THREE.MeshBasicMaterial({ color: '#ffd479', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.root.add(ring);
    this.ring = ring;
    const chevron = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.2, 4),
      new THREE.MeshStandardMaterial({ color: '#ffd479', emissive: '#e8a638', emissiveIntensity: 0.6, roughness: 0.4 })
    );
    chevron.rotation.x = Math.PI;
    chevron.position.y = 2.62;
    this.root.add(chevron);
    this.chevron = chevron;
  }
  update(dt) {
    super.update(dt);
    if (!state.running || state.summaryOpen) return;
    if (!this.task && this.queue.length) {
      const next = this.queue.shift();
      next();
    }
    this.chevron.position.y = 2.62 + Math.sin(state.elapsed * 3) * 0.08;
    this.ring.material.opacity = 0.4 + Math.sin(state.elapsed * 2.5) * 0.12;
    if (this.carry) {
      const order = orderById(this.carry.orderId);
      const customer = order ? customerById(order.customerId) : null;
      if (!order || !customer || customer.state !== 'waiting') {
        dropCarry(this, false);
        toast('O pedido foi cancelado — prato descartado.', 'bad', '🍽️');
      }
    }
  }
  request(fn) {
    if (!this.task) { fn(); return; }
    if (this.queue.length < 1) {
      this.queue.push(fn);
      toast('Comando adicionado à fila do chef.', 'gold', '⏳');
    } else {
      toast('O chef já está ocupado. Aguarde um instante.', 'bad', '⏳');
    }
  }
  serveCustomer(customer) {
    if (!customer || !runtime.customers.includes(customer)) return;
    if (customer.state === 'deciding') { this.takeOrder(customer); return; }
    if (customer.state !== 'waiting') {
      if (customer.state === 'eating') toast('Esse cliente já está comendo.', 'gold', '😋');
      else if (customer.state === 'paying') toast('Esse cliente está pagando a conta.', 'gold', '💳');
      else toast('Esse cliente já está de saída.', 'gold', '🚶');
      return;
    }
    const order = customer.order;
    if (!order) return;
    if (this.carry) {
      if (this.carry.orderId === order.id) {
        this.request(() => this.deliverCarried(customer));
      } else {
        toast('Você já está carregando outro prato.', 'bad', '🍽️');
      }
      return;
    }
    const ready = findReadyFor(order);
    if (ready) { this.request(() => this.pickAndServe(ready, customer)); return; }
    if (anyReadyDish()) { toast('Há um prato pronto, mas ele pertence a outro cliente.', 'gold', '🍽️'); return; }
    const stove = findIdleStation(order.dishId);
    if (!stove) {
      const need = MACHINES[stationForDish(order.dishId)];
      toast((need ? need.name : 'A estação') + ' está ocupada. Contrate um cozinheiro!', 'bad', need?.icon || '🔥');
      return;
    }
    this.request(() => this.cookAndServe(order, stove, customer));
  }
  deliverCarried(customer) {
    const alive = () => customer.state === 'waiting' && this.carry;
    startTask(this, [
      { type: 'move', target: () => seatWorld(customer.table, customer.seat), mode: 'staff', label: 'Servindo', abort: () => !alive() },
      {
        type: 'work', duration: 0.35, label: 'Servindo...', abort: () => !alive(),
        onEnd: () => { if (alive()) serveDishToCustomer(this, customer); }
      }
    ], { label: 'Servindo', onCancel: () => { if (this.carry) dropCarry(this, true); } });
  }
  pickAndServe(stove, customer) {
    const alive = () => customer.state === 'waiting' && customer.order;
    startTask(this, [
      {
        type: 'move', target: () => stoveFront(stove), mode: 'staff', label: 'Pegando prato',
        abort: () => !alive() || !stove.ready || stove.ready.orderId !== customer.order.id
      },
      { type: 'do', fn: (a) => { if (alive() && stove.ready && stove.ready.orderId === customer.order.id) pickupDishFromStove(stove, a); } },
      { type: 'move', target: () => seatWorld(customer.table, customer.seat), mode: 'staff', label: 'Servindo', abort: () => !alive() },
      {
        type: 'work', duration: 0.35, label: 'Servindo...', abort: () => !alive(),
        onEnd: (a) => { if (alive()) serveDishToCustomer(a, customer); }
      }
    ], { label: 'Servindo', onCancel: (a) => { if (a.carry) dropCarry(a, true); } });
  }
  cookAndServe(order, stove, customer) {
    const alive = () => runtime.orders.includes(order) && customer.state === 'waiting' && customer.order === order;
    startTask(this, [
      { type: 'move', target: () => stoveFront(stove), mode: 'staff', label: 'Indo à máquina', abort: () => !alive() },
      {
        type: 'work', duration: cookDuration(order, this), label: 'Cozinhando',
        onStart: (a) => { if (alive() && order.status === 'waiting') claimOrder(order, stove, a); },
        onTick: (a, p) => { if (stove.cook) stove.cook.progress = p; },
        onEnd: (a) => { if (alive()) finishCook(order, stove, a); },
        abort: () => !alive() || order.status !== 'cooking',
        onCancel: () => { if (order.status === 'cooking') releaseCookingOrder(order); }
      },
      {
        type: 'do', fn: (a) => {
          if (alive() && stove.ready && stove.ready.orderId === order.id) pickupDishFromStove(stove, a);
        }
      },
      { type: 'move', target: () => seatWorld(customer.table, customer.seat), mode: 'staff', label: 'Servindo', abort: () => !alive() },
      {
        type: 'work', duration: 0.35, label: 'Servindo...', abort: () => !alive(),
        onEnd: (a) => { if (alive()) serveDishToCustomer(a, customer); }
      }
    ], {
      label: 'Servindo',
      onCancel: (a) => {
        if (order.status === 'cooking') releaseCookingOrder(order);
        if (a.carry) dropCarry(a, true);
      }
    });
  }
  cookAtStove(stove) {
    if (!stove || !isStationType(stove.type)) return;
    if (stove.cook) { toast('Esta máquina já está preparando um pedido.', 'gold', '🔥'); return; }
    if (stove.ready) {
      const order = orderById(stove.ready.orderId);
      if (!order) { stove.ready = null; return; }
      this.request(() => {
        startTask(this, [
          { type: 'move', target: () => stoveFront(stove), mode: 'staff', label: 'Pegando prato' },
          { type: 'do', fn: (a) => { if (stove.ready) { pickupDishFromStove(stove, a); toast('Prato na mão! Clique no cliente para servir.', 'gold', '🍽️'); } } }
        ], { label: 'Pegando prato' });
      });
      return;
    }
    const order = findWaitingOrderForStation(stove);
    if (!order) {
      const recipe = MACHINES[stove.type]?.tag || 'desta máquina';
      toast('Nenhum pedido de ' + recipe + ' na fila. Ajuste o cardápio!', 'gold', '📝');
      return;
    }
    const alive = () => runtime.orders.includes(order) && order.status === 'waiting';
    this.request(() => {
      startTask(this, [
        { type: 'move', target: () => stoveFront(stove), mode: 'staff', label: 'Indo à máquina', abort: () => !alive() },
        {
          type: 'work', duration: cookDuration(order, this), label: 'Cozinhando',
          onStart: (a) => { if (alive()) claimOrder(order, stove, a); },
          onTick: (a, p) => { if (stove.cook) stove.cook.progress = p; },
          onEnd: (a) => { if (runtime.orders.includes(order)) finishCook(order, stove, a); },
          abort: () => !runtime.orders.includes(order) || order.status !== 'cooking',
          onCancel: () => { if (order.status === 'cooking') releaseCookingOrder(order); }
        },
        {
          type: 'do', fn: (a) => {
            if (stove.ready) {
              pickupDishFromStove(stove, a);
              const customer = customerById(order.customerId);
              toast('Prato na mão! Clique em ' + (customer ? 'um cliente' : 'um cliente') + ' para servir.', 'gold', '🍽️');
            }
          }
        }
      ], {
        label: 'Cozinhando',
        onCancel: (a) => { if (order.status === 'cooking') releaseCookingOrder(order); if (a.carry) dropCarry(a, true); }
      });
    });
  }
  takeOrder(customer) {
    if (customer.state !== 'deciding') return;
    this.request(() => {
      const alive = () => customer.state === 'deciding';
      startTask(this, [
        { type: 'move', target: () => seatWorld(customer.table, customer.seat), mode: 'staff', label: 'Anotando pedido', abort: () => !alive() },
        {
          type: 'work', duration: 0.7, label: 'Anotando pedido', abort: () => !alive(),
          onEnd: () => { if (alive()) { customer.decideTimer = 0.02; toast('Pedido anotado!', 'good', '📝'); } }
        }
      ], { label: 'Anotando' });
    });
  }
  clean(table) {
    if (!table.dirty) { toast('Esta mesa já está limpa.', 'gold', '✨'); return; }
    this.request(() => {
      startTask(this, [
        { type: 'move', target: () => cleanPoint(table), mode: 'staff', label: 'Indo limpar', abort: () => !table.dirty },
        {
          type: 'work', duration: 1.8, label: 'Limpando mesa', abort: () => !table.dirty,
          onEnd: () => cleanTable(table)
        }
      ], { label: 'Limpando' });
    });
  }
  walkTo(x, z) {
    this.request(() => {
      startTask(this, [{ type: 'move', target: { x, z }, mode: 'staff', label: 'Andando' }], { label: 'Andando' });
    });
  }
}

/* ============================================================
   RANDOM EVENTS
   ============================================================ */
const RANDOM_EVENTS = [
  {
    id: 'rush', name: 'Hora do rush', icon: '🔥', tone: 'gold', duration: 32, weight: 3,
    desc: 'Clientes chegam quase duas vezes mais rápido. Cozinha em ritmo de festa!'
  },
  {
    id: 'critic', name: 'Crítico gastronômico', icon: '🎩', tone: 'gold', duration: 36, weight: 2,
    desc: 'Gorjetas +60% e cada cliente atendido rende reputação extra.'
  },
  {
    id: 'supplier', name: 'Promoção do fornecedor', icon: '🚚', tone: 'good', duration: 45, weight: 2,
    desc: 'Máquinas, mesas e decoração custam 25% menos durante a promoção.'
  },
  {
    id: 'blackout', name: 'Queda de energia', icon: '💡', tone: 'bad', duration: 26, weight: 2,
    desc: 'As máquinas preparam pratos 40% mais devagar. Segure a clientela!'
  },
  {
    id: 'word', name: 'Boca a boca', icon: '🗣️', tone: 'good', instant: true, weight: 2,
    desc: 'A fama cresce de repente e novos clientes aparecem.'
  },
  {
    id: 'tip', name: 'Gorjeta inesperada', icon: '💵', tone: 'gold', instant: true, weight: 2,
    desc: 'Um cliente generoso deixou uma gorjeta caprichada no balcão.'
  },
  {
    id: 'happyHour', name: 'Happy hour', icon: '🍹', tone: 'good', duration: 34, weight: 2,
    desc: 'Gorjetas +50% e clientes mais pacientes durante a promoção do balcão.'
  },
  {
    id: 'fresh', name: 'Ingredientes frescos', icon: '🥬', tone: 'good', duration: 28, weight: 2,
    desc: 'A entrega do dia deixa a cozinha 25% mais rápida por um tempo.'
  },
  {
    id: 'rain', name: 'Chuva na cidade', icon: '🌧️', tone: 'bad', duration: 30, weight: 2,
    desc: 'A chuva espanta parte do movimento, mas quem entra espera com mais calma.'
  },
  {
    id: 'tourists', name: 'Ônibus de turistas', icon: '🚌', tone: 'good', instant: true, weight: 2,
    desc: 'Um ônibus de turistas parou na porta: novos clientes chegam de uma vez.'
  },
  {
    id: 'inspection', name: 'Inspeção surpresa', icon: '📋', tone: 'gold', instant: true, weight: 1,
    desc: 'A fiscalização chegou de surpresa. Mesas limpas rendem elogios; pratos sujos custam reputação.'
  }
];

const eventCardEl = $('#eventCard');
const evIconEl = $('#evIcon');
const evNameEl = $('#evName');
const evTimeEl = $('#evTime');
const evDescEl = $('#evDesc');
const evFillEl = $('#evFill');
const eventCardCache = { show: null, icon: '', name: '', desc: '', tone: '', time: -1, fill: -1 };

function isEventActive(id) {
  return !!(state.event && state.event.id === id && state.event.timeLeft > 0);
}
function buildCost(type) {
  const item = BUILD_ITEMS[type];
  if (!item) return 0;
  return isEventActive('supplier') ? Math.round(item.cost * 0.75) : item.cost;
}
function updateEventCard() {
  if (!eventCardEl) return;
  const ev = state.event;
  const show = !!ev;
  if (eventCardCache.show !== show) {
    eventCardEl.classList.toggle('show', show);
    eventCardCache.show = show;
  }
  if (!ev) return;
  if (eventCardCache.icon !== ev.icon) { evIconEl.textContent = ev.icon; eventCardCache.icon = ev.icon; }
  if (eventCardCache.name !== ev.name) { evNameEl.textContent = ev.name; eventCardCache.name = ev.name; }
  if (eventCardCache.desc !== ev.desc) { evDescEl.textContent = ev.desc; eventCardCache.desc = ev.desc; }
  if (eventCardCache.tone !== ev.tone) { eventCardEl.dataset.tone = ev.tone || ''; eventCardCache.tone = ev.tone; }
  const time = Math.max(0, Math.ceil(ev.timeLeft));
  if (eventCardCache.time !== time) { evTimeEl.textContent = time + 's'; eventCardCache.time = time; }
  const fill = Math.round(clamp(ev.timeLeft / Math.max(1, ev.duration), 0, 1) * 100);
  if (eventCardCache.fill !== fill) { evFillEl.style.width = fill + '%'; eventCardCache.fill = fill; }
}
function pickRandomEvent() {
  const total = RANDOM_EVENTS.reduce((sum, ev) => sum + ev.weight, 0);
  let roll = Math.random() * total;
  for (const ev of RANDOM_EVENTS) {
    roll -= ev.weight;
    if (roll <= 0) return ev;
  }
  return RANDOM_EVENTS[0];
}
function applyInstantEvent(def) {
  if (def.id === 'word') {
    state.reputation = clamp(state.reputation + 0.16, 0.5, 5);
    evaluateDishUnlocks({ notify: true });
    let spawned = 0;
    for (let i = 0; i < 3; i++) if (trySpawnCustomer()) spawned++;
    sfx.ding();
    const arrivals = spawned ? ' e ' + spawned + ' cliente' + (spawned === 1 ? '' : 's') + ' chegaram' : '';
    toast('Boca a boca! Reputação +0,16' + arrivals + '.', 'good', def.icon);
  } else if (def.id === 'tip') {
    const bonus = Math.round(rand(45, 95));
    addMoney(bonus, null, null);
    sfx.cash();
    toast('Gorjeta inesperada: +' + fmtMoney(bonus) + ' no caixa!', 'gold', def.icon);
  } else if (def.id === 'tourists') {
    let spawned = 0;
    for (let i = 0; i < 4; i++) if (trySpawnCustomer()) spawned++;
    sfx.ding();
    if (!spawned) toast('Ônibus de turistas: o salão já estava cheio.', 'gold', def.icon);
    else toast('Ônibus de turistas: ' + spawned + (spawned === 1 ? ' cliente chegou!' : ' clientes chegaram!'), 'good', def.icon);
  } else if (def.id === 'inspection') {
    const dirty = state.furniture.filter((f) => isTableType(f.type) && f.dirty).length;
    if (dirty > 0) {
      state.reputation = clamp(state.reputation - 0.12, 0.5, 5);
      sfx.error();
      toast('Inspeção surpresa: havia mesas sujas. Reputação -0,12.', 'bad', def.icon);
    } else {
      state.reputation = clamp(state.reputation + 0.18, 0.5, 5);
      evaluateDishUnlocks({ notify: true });
      sfx.ding();
      toast('Inspeção surpresa: cozinha impecável! Reputação +0,18.', 'good', def.icon);
    }
  }
}
function triggerRandomEvent() {
  if (!state.started || state.closing || state.summaryOpen || state.spawnStopped) return;
  const def = pickRandomEvent();
  if (def.instant) {
    applyInstantEvent(def);
    state.eventTimer = rand(48, 88);
    return;
  }
  state.event = { ...def, timeLeft: def.duration };
  if (def.tone === 'bad') sfx.error(); else sfx.ding();
  toast(def.name + ' — ' + def.desc, def.tone, def.icon);
  if (def.id === 'supplier') renderManageBody();
  updateEventCard();
}
function resetEventState(nextTimer = rand(50, 90)) {
  state.event = null;
  state.eventTimer = nextTimer;
  updateEventCard();
}
function clearActiveEvent() {
  const wasSupplier = isEventActive('supplier');
  state.event = null;
  state.eventTimer = rand(50, 90);
  updateEventCard();
  if (wasSupplier) renderManageBody();
  if (state.started) toast('O evento terminou. O ritmo normal voltou.', 'gold', '🎲');
}
function updateRandomEvents(dt) {
  if (state.closing || state.summaryOpen) {
    if (state.event) resetEventState(rand(20, 32));
    return;
  }
  if (state.event) {
    state.event.timeLeft -= dt;
    if (state.event.timeLeft <= 0) clearActiveEvent();
    return;
  }
  state.eventTimer -= dt;
  if (state.eventTimer > 0) return;
  if (state.spawnStopped) { state.eventTimer = 8; return; }
  triggerRandomEvent();
}

/* ============================================================
   SPAWNING / DAY CYCLE / GAME LOOP
   ============================================================ */
const MAX_ACTIVE_CUSTOMERS = 24;
function nextSpawnDelay() {
  const repFactor = clamp((state.reputation - 1.5) * 0.9, 0, 4.5);
  const marketing = UPGRADES.marketing.effect(state.upgrades.marketing) * franchiseCustomerFlow();
  const base = clamp(7.2 - repFactor, 3.0, 8.2);
  let delay = clamp((base / marketing) * rand(0.78, 1.22), 1.9, 12);
  if (isEventActive('rush')) delay = Math.max(1.2, delay * 0.5);
  if (isEventActive('rain')) delay = Math.min(16, delay * 1.3);
  return delay;
}
function trySpawnCustomer() {
  if (!state.started || state.closing || state.spawnStopped) return false;
  if (runtime.customers.length >= MAX_ACTIVE_CUSTOMERS) return false;
  const seat = findFreeSeat();
  if (!seat) return false;
  new Customer(seat);
  sfx.tone(1318, 0.07, 'sine', 0.03);
  sfx.tone(1760, 0.09, 'sine', 0.022, 0.05);
  return true;
}
// Fill an empty room two at a time; later arrivals keep a steady one-by-one
// pace so the kitchen can keep up with the fuller dining room.
function spawnCustomerBatch() {
  const batch = runtime.customers.length < 8 ? 2 : 1;
  let spawned = 0;
  for (let i = 0; i < batch; i++) if (trySpawnCustomer()) spawned++;
  return spawned;
}

function updateGame(dt) {
  if (!state.running || state.summaryOpen) return;
  updateRandomEvents(dt);
  updateCriticVisit(dt);
  checkCriticMilestone();
  if (!state.closing) {
    state.dayTime += dt / state.dayLength;
    if (state.dayTime >= 0.84 && !state.spawnStopped) {
      state.spawnStopped = true;
      toast('Últimas mesas do dia — atenda quem já está no salão.', 'gold', '🌙');
    }
    if (state.dayTime >= 1) {
      state.dayTime = 1;
      state.closing = true;
      state.spawnStopped = true;
      $('#closingChip').classList.add('show');
      sfx.tone(392, 0.35, 'sine', 0.05);
      sfx.tone(523, 0.45, 'sine', 0.04, 0.12);
    }
    if (!state.spawnStopped) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        const spawned = spawnCustomerBatch();
        state.spawnTimer = spawned ? nextSpawnDelay() : 1.3;
      }
    }
  }
  for (const c of runtime.customers.slice()) c.update(dt);
  for (const c of runtime.critics.slice()) c.update(dt);
  for (const s of runtime.staff.slice()) s.update(dt);
  if (runtime.player) runtime.player.update(dt);
  for (const f of state.furniture) {
    if (isTableType(f.type)) updateTableDirty(f);
    if (isStationType(f.type) && f.cook) {
      f.steamTimer = (f.steamTimer || 0) - dt;
      if (f.steamTimer <= 0) {
        f.steamTimer = rand(0.18, 0.38);
        spawnSteam(f.x + rand(-0.5, 0.5), 1.35, f.z + rand(-0.25, 0.25));
      }
    }
  }
  state.saveTimer += dt;
  if (state.saveTimer > 8) writeSave();
  if (state.closing && runtime.customers.length === 0 && !state.summaryOpen) endDay();
}

function renderDayReviews() {
  const box = $('#dayReviews');
  if (!box) return;
  const reviews = (state.dayStats?.reviews || []).slice(-3).reverse();
  if (!reviews.length) {
    box.innerHTML = '';
    return;
  }
  const en = state.language === 'en';
  const title = en ? 'What guests said today' : 'O que os clientes disseram hoje';
  box.innerHTML = `<div class="dr-title">${title}</div>` + reviews.map((r) => {
    const body = en ? r.en : r.pt;
    const profile = en ? r.profileEn : r.profilePt;
    const stars = '★'.repeat(r.stars) + '☆'.repeat(5 - r.stars);
    return `<div class="day-review ${r.tone}">
      <div class="dr-head"><span class="dr-name">${escapeHTML(r.icon)} ${escapeHTML(r.name)} · ${escapeHTML(profile)}</span><span class="dr-stars">${stars}</span></div>
      <div class="dr-text">${escapeHTML(body)}</div>
    </div>`;
  }).join('');
}

function endDay() {
  if (state.summaryOpen) return;
  state.summaryOpen = true;
  state.running = false;
  state.closing = true;
  syncMusic();
  finishCriticVisit();
  resetEventState(rand(20, 32));
  const salaries = payroll();
  state.dayStats.salaries = salaries;
  let note = salaries > 0 ? 'A equipe recebeu seus salários. Amanhã é um novo dia!' : 'Sem folha de pagamento hoje. Um novo dia começa amanhã!';
  if (salaries > 0) {
    if (state.infiniteMoney) {
      note = 'Modo de teste: os salários foram cobertos automaticamente. Amanhã é um novo dia!';
    } else if (state.money >= salaries) {
      state.money -= salaries;
    } else {
      const missing = salaries - state.money;
      state.money = 0;
      const victim = runtime.staff[runtime.staff.length - 1];
      if (victim) {
        const name = victim.name;
        fireStaff(victim, true);
        note = 'Faltaram $' + Math.round(missing) + ' para os salários. ' + name + ' pediu demissão.';
      } else {
        note = 'O caixa não cobriu todos os salários. A equipe ficou insatisfeita.';
        state.reputation = clamp(state.reputation - 0.1, 0.5, 5);
        evaluateDishUnlocks({ notify: false });
      }
    }
  }
  const repDelta = state.reputation - state.dayStats.repStart;
  const repPct = clamp(state.reputation / 5, 0, 1) * 100;
  $('#dayKicker').textContent = 'Fim do expediente';
  $('#dayTitle').textContent = 'Dia ' + state.day + ' concluído';
  $('#bigStars').style.width = repPct.toFixed(1) + '%';
  $('#repChange').textContent = (repDelta >= 0 ? '+' : '') + repDelta.toFixed(2) + ' reputação';
  $('#repChange').style.color = repDelta >= 0 ? 'var(--sage)' : 'var(--red)';
  $('#sumServed').textContent = state.dayStats.served;
  $('#sumRevenue').textContent = fmtMoney(state.dayStats.earned);
  $('#sumSalaries').textContent = fmtMoney(salaries);
  $('#sumAngry').textContent = state.dayStats.angry;
  $('#dayNote').textContent = note;
  renderDayReviews();
  $('#dayModal').classList.remove('hidden');
  sfx.day();
  updateHUD(true);
  writeSave();
}

function nextDay() {
  $('#dayModal').classList.add('hidden');
  finishCriticVisit();
  state.summaryOpen = false;
  state.day++;
  advanceRecipeResearch();
  snapshotActiveStore();
  state.dayTime = 0;
  state.closing = false;
  state.spawnStopped = false;
  state.spawnTimer = 0.8;
  resetEventState(rand(18, 30));
  state.dayStats = { served: 0, angry: 0, earned: 0, spent: 0, salaries: 0, repStart: state.reputation, reviews: [] };
  state.running = true;
  state.speed = 1;
  state.paused = false;
  $('#closingChip').classList.remove('show');
  for (const f of state.furniture) {
    if (isTableType(f.type)) cleanTable(f, true);
    if (isStationType(f.type)) { f.cook = null; if (f.ready) { if (f.ready.mesh && f.ready.mesh.parent) f.ready.mesh.parent.remove(f.ready.mesh); f.ready = null; } }
  }
  for (const c of runtime.customers.slice()) removeCustomer(c);
  for (const o of runtime.orders.slice()) removeOrder(o);
  for (const s of runtime.staff) {
    cancelTask(s, true);
    s.setPosition(s.role === 'cook' ? rand(-3, 3) : rand(-1.5, 2.5), s.role === 'cook' ? -6.8 : -3.6);
  }
  if (runtime.player) {
    cancelTask(runtime.player, true);
    if (runtime.player.carry) dropCarry(runtime.player, false);
    runtime.player.setPosition(0, 5.6);
  }
  setSpeed(1);
  updateHUD(true);
  renderAllPanels();
  writeSave();
  toast('Dia ' + state.day + ' começou! Bom serviço.', 'good', '☀️');
  sfx.tone(523, 0.16, 'sine', 0.07);
  sfx.tone(784, 0.25, 'sine', 0.06, 0.1);
}

/* ============================================================
   LABELS / EFFECTS
   ============================================================ */
function updateLabels() {
  if (!state.started) {
    for (const a of runtime.actors) if (a.label) positionLabelAt(a.label, 0, 0, 0, false);
    for (const f of state.furniture) if (f.label) positionLabelAt(f.label, f.x, f.z, 1.5, false);
    return;
  }
  for (const c of runtime.customers) {
    let icon = '🚶', text = 'Chegando', fill = null, tone = '';
    if (c.state === 'deciding') {
      icon = '💭'; text = 'Escolhendo...'; fill = clamp(1 - c.decideTimer / 6, 0, 1); tone = 'good';
    } else if (c.state === 'waiting') {
      icon = DISH_BY_ID[c.order?.dishId || c.dishId || 'burger']?.icon || '🍽️';
      text = 'Aguardando ' + Math.max(0, Math.ceil(c.patience)) + 's';
      fill = c.patience / c.maxPatience;
      tone = fill > 0.5 ? 'good' : fill > 0.25 ? 'warn' : 'bad';
    } else if (c.state === 'eating') {
      icon = '😋'; text = 'Comendo';
    } else if (c.state === 'paying') {
      icon = '💳'; text = 'Pagando';
    } else if (c.state === 'angry') {
      icon = '😤'; text = 'Indo embora';
    }
    setLabel(c, { icon, text, fill, tone, tiny: c.state === 'eating' });
    positionLabel(c, c.seated ? 2.02 : 2.38, true);
  }
  for (const c of runtime.critics) {
    const p = taskProgress(c);
    setLabel(c, {
      icon: c.profile?.icon || '🎩',
      text: c.taskLabel || c.stateText || 'Avaliando...',
      fill: p, tone: 'good'
    });
    positionLabel(c, 2.42, true);
  }
  for (const s of runtime.staff) {
    const p = taskProgress(s);
    setLabel(s, {
      icon: s.role === 'cook' ? '👨‍🍳' : '🤵',
      text: s.taskLabel || 'Ocioso',
      fill: p, tone: 'good'
    });
    positionLabel(s, 2.4, true);
  }
  if (runtime.player) {
    const p = taskProgress(runtime.player);
    setLabel(runtime.player, {
      icon: runtime.player.carry ? '🍽️' : '👨‍🍳',
      text: runtime.player.carry ? 'Prato na mão' : (runtime.player.taskLabel || 'Chef'),
      fill: p, tone: 'good'
    });
    positionLabel(runtime.player, 2.72, true);
  }
  for (const f of state.furniture) {
    if (!f.label) continue;
    if (isStationType(f.type)) {
      if (f.cook) {
        setLabelObj(f.label, { icon: '🔥', text: 'Preparando', fill: f.cook.progress, tone: 'warn' });
        positionLabelAt(f.label, f.x, f.z, 2.1, true);
      } else if (f.ready) {
        setLabelObj(f.label, { icon: '✅', text: 'Pronto!', fill: null });
        positionLabelAt(f.label, f.x, f.z, 2.1, true);
      } else {
        positionLabelAt(f.label, f.x, f.z, 2.1, false);
      }
    } else if (isTableType(f.type)) {
      if (f.dirty) {
        setLabelObj(f.label, { icon: '🧹', text: 'Limpar mesa', fill: null });
        positionLabelAt(f.label, f.x, f.z, 1.55, true);
      } else {
        positionLabelAt(f.label, f.x, f.z, 1.55, false);
      }
    }
  }
}

// One steam geometry for every particle; each puff shares a single material
// so opacity is updated once and allocations drop to almost nothing.
const STEAM_GEO = new THREE.SphereGeometry(0.07, 6, 5);
STEAM_GEO.userData.shared = true;
function spawnSteam(x, y, z) {
  const performance = state.quality === 'performance';
  if (effects.length > (performance ? 12 : 40)) return;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  world.add(g);
  const mat = new THREE.MeshBasicMaterial({ color: '#fff3dd', transparent: true, opacity: 0.26, depthWrite: false });
  const puffs = performance ? 1 : 3;
  for (let i = 0; i < puffs; i++) {
    const m = new THREE.Mesh(STEAM_GEO, mat);
    m.scale.setScalar(rand(0.6, 1.3));
    m.position.set(rand(-0.1, 0.1), rand(0, 0.15), rand(-0.1, 0.1));
    m.userData.vel = new THREE.Vector3(rand(-0.1, 0.1), rand(0.35, 0.7), rand(-0.1, 0.1));
    m.userData.grow = rand(0.6, 1.4);
    g.add(m);
  }
  effects.push({ group: g, mat, life: 1.1, maxLife: 1.1, type: 'steam' });
}
function disposeEffect(e) {
  world.remove(e.group);
  const mats = new Set();
  e.group.traverse((o) => {
    if (!o.isMesh) return;
    disposeGeometrySafe(o);
    if (o.material) mats.add(o.material);
  });
  if (e.mat) mats.add(e.mat);
  for (const m of mats) m.dispose();
}
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.life -= dt;
    const fade = Math.max(0, e.life / e.maxLife);
    if (e.type === 'steam') {
      if (e.mat) e.mat.opacity = 0.26 * fade;
      for (const m of e.group.children) {
        m.position.addScaledVector(m.userData.vel, dt);
        m.scale.addScalar(dt * m.userData.grow);
      }
    } else if (e.type === 'dust') {
      for (const m of e.group.children) {
        if (!m.userData.vel) continue;
        m.position.addScaledVector(m.userData.vel, dt);
        m.userData.vel.y -= dt * 0.5;
        m.material.opacity = Math.max(0, 0.6 * fade);
        m.scale.multiplyScalar(Math.max(0.94, 1 - dt * 0.9));
      }
    }
    if (e.life <= 0) {
      disposeEffect(e);
      effects.splice(i, 1);
    }
  }
}

/* ============================================================
   START / RESET
   ============================================================ */
function resetRuntime() {
  for (const c of runtime.customers.slice()) c.remove();
  for (const c of runtime.critics.slice()) c.remove();
  for (const s of runtime.staff.slice()) s.remove();
  if (runtime.player) runtime.player.remove();
  for (const a of runtime.showcase.slice()) a.remove();
  if (criticVisit) closeCriticReview();
  criticVisit = null;
  runtime.customers = [];
  runtime.critics = [];
  runtime.staff = [];
  runtime.orders = [];
  runtime.dishSales = {};
  runtime.player = null;
  runtime.showcase = [];
  runtime.actors = [];
  for (const e of effects) disposeEffect(e);
  effects.length = 0;
  $('#labels').innerHTML = '';
}
function resetFranchiseProgress() {
  state.francos = 0;
  state.franchises = 0;
  state.franchisePerks = {};
  state.franchiseExchanged = 0;
  state.franchiseConfirm = false;
  state.franchiseStyle = DEFAULT_RESTAURANT_STYLE;
  state.stores = [];
  state.storeIndex = 0;
  state.storeLabel = 'Matriz';
  state.reviews = [];
}
function resetStateToNew(styleId = DEFAULT_RESTAURANT_STYLE) {
  const style = restaurantStyle(styleId).id;
  state.stores = [];
  state.storeIndex = 0;
  state.storeLabel = 'Matriz';
  state.style = style;
  state.franchiseStyle = style;
  state.money = 420 + franchisePerkLevel('capital') * 250;
  state.infiniteMoney = false;
  state.uniforms = [];
  state.uniform = 'default';
  state.reputation = 2.2;
  state.expansion = 0;
  state.kitchen = 0;
  state.day = 1;
  state.dayTime = 0;
  state.criticVisits = { 4: false, 5: false };
  criticCooldownUntil = 0;
  state.upgrades = { speed: 0, price: 0, marketing: 0 };
  state.menu = fullDefaultMenu(style);
  state.unlockedDishes = fullDefaultUnlockedDishes(style);
  state.prices = {};
  state.furniture = [];
  state.staff = [];
  state.reviews = [];
  state.stats = { served: 0, angry: 0, earned: 0, spent: 0, built: 0, hired: 0 };
  state.dayStats = { served: 0, angry: 0, earned: 0, spent: 0, salaries: 0, repStart: 2.2, reviews: [] };
  state.closing = false;
  state.spawnStopped = false;
  state.spawnTimer = 0.7;
  state.summaryOpen = false;
  state.franchiseConfirm = false;
  state.saveTimer = 0;
}
function buildShowcase() {
  const tables = state.furniture.filter((f) => isTableType(f.type));
  tables.slice(0, 3).forEach((t, i) => {
    const seat = t.seats[(i + 1) % t.seats.length];
    seat.customer = 'showcase';
    const seatPos = seatWorld(t, seat);
    const a = new Actor('customer', makeCharacter('customer', {
      skin: pick(SKIN_COLORS), shirt: pick(SHIRT_COLORS), pants: pick(PANTS_COLORS),
      hair: pick(HAIR_COLORS), hairStyle: pick(['short', 'bun', 'long', 'cap', 'curly']),
      scale: rand(0.92, 1.03)
    }), { x: seatPos.x, z: seatPos.z, navMode: 'customer', rot: seatFacingRotation(t, seat) });
    a.seated = true;
    a.root.position.y = -0.13;
    a.label.el.style.display = 'none';
    a.showcase = true;
    runtime.showcase.push(a);
  });
  const w = new Actor('staff', makeCharacter('staff', {
    role: 'waiter', skin: pick(SKIN_COLORS), shirt: '#3d6a74', pants: '#303b44', hair: pick(HAIR_COLORS)
  }), { x: -1.4, z: -3.5, navMode: 'staff', rot: Math.PI, role: 'waiter' });
  w.label.el.style.display = 'none';
  w.showcase = true;
  runtime.showcase.push(w);
}

function startGame(continueSave, opts = {}) {
  const save = continueSave ? readSave() : null;
  const typedName = ($('#restaurantName')?.value || '').trim();
  $('#helpModal').classList.add('hidden');
  $('#settingsModal').classList.add('hidden');
  $('#dayModal').classList.add('hidden');
  if (state.editMode) exitEditMode();
  resetRuntime();
  clearFurniture();
  state.expansion = 0;
  state.kitchen = 0;
  refreshExpansionGeometry();
  if (save) {
    applySave(save);
    applyRestaurantTheme(state.style);
    const defs = state.furniture.map((f) => ({ id: f.id, type: f.type, x: f.x, z: f.z, rot: f.rot || 0 }));
    state.furniture = [];
    if (defs.length) {
      for (const d of defs) state.furniture.push(makeFurnitureObject(d));
      rebuildNav();
    } else {
      buildInitialFurniture();
    }
  } else {
    resetStateToNew(pendingStartStyle);
    applyRestaurantTheme(state.style);
    buildInitialFurniture();
  }
  syncKitchenEnvironment();
  refreshExpansionGeometry();
  rebuildNav();
  updateCameraForExpansion(true);
  reconcileMenu();
  validationCache.clear();
  setActiveUniform(state.uniform);
  runtime.player = new Player();
  for (const rec of state.staff) {
    const s = new Staff(rec.role, rec.name);
    s.id = rec.id;
    s.salary = staffSalary(rec);
    runtime.staff.push(s);
  }
  state.restaurantName = typedName ? sanitizeRestaurantName(typedName) : state.restaurantName;
  state.started = true;
  state.running = true;
  state.speed = 1;
  state.paused = false;
  state.summaryOpen = false;
  state.closing = false;
  state.spawnStopped = false;
  state.spawnTimer = 0.7;
  resetEventState(rand(24, 38));
  state.saveTimer = 0;
  state.dayStartRep = state.reputation;
  state.dayStats = { served: 0, angry: 0, earned: 0, spent: 0, salaries: 0, repStart: state.reputation, reviews: [] };
  if (!save) state.dayTime = 0;
  resetCameraView(false);
  setSpeed(1);
  applyRestaurantName(state.restaurantName, { persist: false });
  $('#closingChip').classList.remove('show');
  $('#pauseChip').classList.remove('show');
  $('#startScreen').classList.add('leaving');
  document.body.classList.add('playing');
  setTimeout(() => { if (state.started) $('#startScreen').classList.add('hidden'); }, 720);
  updateHUD(true);
  renderAllPanels();
  writeSave();
  sfx.muted = state.muted;
  sfx.ensure();
  sfx.click();
  if (opts.franchise) {
    // The franchise toast explains the fresh start; skip the generic welcome.
  } else if (save) toast('Bem-vindo de volta! Dia ' + state.day + ', ' + fmtClock(state.dayTime) + '.', 'gold', '👋');
  else toast('Bem-vindo! Monte sua cozinha e escolha o cardápio no menu Gerenciar.', 'gold', '👨‍🍳');
}

/* ---------------- STORE NETWORK (main unit + franchises) ---------------- */
// Every store is a self-contained snapshot. Only the active one is materialized
// in the 3D scene, so visiting a branch costs one rebuild and releases the
// previous meshes instead of keeping the whole network in memory.
function ensureStoreSnapshots() {
  if (!Array.isArray(state.stores)) state.stores = [];
  if (!state.stores.length) {
    state.storeIndex = 0;
    state.stores[0] = snapshotStore(state.storeLabel || 'Matriz');
  } else {
    const i = clamp(state.storeIndex, 0, state.stores.length - 1);
    state.storeIndex = i;
    state.stores[i] = snapshotStore(state.storeLabel || state.stores[i].label);
  }
  state.franchises = Math.max(0, state.stores.length - 1);
  return state.stores;
}
function enterStore(index, opts = {}) {
  ensureStoreSnapshots();
  const target = state.stores[index];
  if (!target) return false;
  if (!opts.force && index === state.storeIndex && state.started) return false;
  if (state.buildMode) exitBuildMode();
  if (state.editMode) exitEditMode();
  resetRuntime();
  clearFurniture();
  $('#dayModal').classList.add('hidden');
  $('#closingChip').classList.remove('show');
  $('#pauseChip').classList.remove('show');
  state.storeIndex = index;
  hydrateStore(target);
  state.franchiseStyle = state.style;
  applyRestaurantTheme(state.style);
  const defs = state.furniture.map((f) => ({ id: f.id, type: f.type, x: f.x, z: f.z, rot: f.rot || 0 }));
  state.furniture = [];
  if (defs.length) {
    for (const d of defs) state.furniture.push(makeFurnitureObject(d));
  } else {
    buildInitialFurniture();
  }
  syncKitchenEnvironment();
  refreshExpansionGeometry();
  rebuildNav();
  updateCameraForExpansion(true);
  reconcileMenu();
  validationCache.clear();
  setActiveUniform(state.uniform);
  runtime.player = new Player();
  for (const rec of state.staff) {
    const s = new Staff(rec.role, rec.name);
    s.id = rec.id;
    s.salary = staffSalary(rec);
    runtime.staff.push(s);
  }
  state.started = true;
  state.running = true;
  state.summaryOpen = false;
  state.closing = false;
  state.spawnStopped = false;
  state.spawnTimer = 0.7;
  state.dayStartRep = state.reputation;
  state.dayStats = { served: 0, angry: 0, earned: 0, spent: 0, salaries: 0, repStart: state.reputation, reviews: [] };
  resetEventState(rand(24, 38));
  state.saveTimer = 0;
  hudCache.store = null;
  updateHUD(true);
  renderAllPanels();
  writeSave();
  closeStoreMenu();
  if (!opts.silent) {
    toast(`Agora em ${state.storeLabel} · Dia ${state.day} · ${fmtMoney(state.money)}`, 'gold', index === 0 ? '🏠' : '🏷️');
    sfx.click();
  }
  return true;
}
function escapeText(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
function renderStoreMenu() {
  const menu = $('#storeMenu');
  if (!menu) return;
  const stores = ensureStoreSnapshots();
  const items = stores.map((s, i) => {
    const current = i === state.storeIndex;
    const money = s.infiniteMoney ? '∞' : fmtMoney(Math.round(s.money || 0));
    const style = restaurantStyle(s.style);
    return `<button type="button" class="store-item${current ? ' current' : ''}" data-store="${i}" role="menuitem">
      <span class="si-ico">${i === 0 ? '🏠' : '🏷️'}</span>
      <span class="si-main">
        <span class="si-name">${escapeText(s.label)}${current ? ' <em>aqui</em>' : ''}</span>
        <span class="si-meta">${style.icon} ${style.short} · Dia ${s.day} · ${money} · ${(s.reputation || 0).toFixed(1)}★</span>
      </span>
      <span class="si-go">${current ? '●' : '›'}</span>
    </button>`;
  }).join('');
  menu.innerHTML = `<div class="store-menu-head">Sua rede <b>${stores.length}</b> loja${stores.length === 1 ? '' : 's'}</div>
    ${items}
    <button type="button" class="store-item store-manage" data-store-manage="1" role="menuitem">
      <span class="si-ico">🏷️</span><span class="si-main"><span class="si-name">Gerenciar franquia</span><span class="si-meta">Câmbio, vantagens e nova filial</span></span><span class="si-go">›</span>
    </button>`;
}
function openStoreMenu() {
  const menu = $('#storeMenu');
  if (!menu) return;
  renderStoreMenu();
  menu.classList.remove('hidden');
  const chip = $('#storeChip');
  if (chip) { chip.classList.add('open'); chip.setAttribute('aria-expanded', 'true'); }
  sfx.click();
}
function closeStoreMenu() {
  const menu = $('#storeMenu');
  if (menu) menu.classList.add('hidden');
  const chip = $('#storeChip');
  if (chip) { chip.classList.remove('open'); chip.setAttribute('aria-expanded', 'false'); }
}
function toggleStoreMenu() {
  const menu = $('#storeMenu');
  if (!menu) return;
  if (menu.classList.contains('hidden')) openStoreMenu();
  else closeStoreMenu();
}

/* ============================================================
   UI / HUD
   ============================================================ */
const hudCache = { money: null, rep: null, day: null, clock: null, speed: null, muted: null, objective: null, franco: null, store: null };
function toast(text, kind = '', icon = '') {
  const box = $('#toasts');
  while (box.children.length >= 4) box.removeChild(box.firstChild);
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  if (icon) {
    const i = document.createElement('span');
    i.className = 't-ico';
    i.textContent = icon;
    el.appendChild(i);
  }
  const span = document.createElement('span');
  span.textContent = text;
  el.appendChild(span);
  box.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 380);
  }, 3400);
}
function getObjective() {
  if (!state.started) return { title: 'Abra as portas', desc: 'Comece o dia e atenda seus primeiros clientes.', progress: 0 };
  if (state.stats.served === 0) {
    return { title: 'Sirva seu primeiro cliente', desc: 'Clique em um cliente com pedido: o chef cozinha na máquina certa e serve.', progress: 0 };
  }
  if (!state.staff.some((s) => s.role === 'waiter')) {
    return { title: 'Contrate um garçom', desc: 'Garçons servem pratos e limpam mesas automaticamente.', progress: 0.15 };
  }
  if (state.furniture.filter((f) => isTableType(f.type)).length < 5) {
    return { title: 'Expanda o salão', desc: 'Construa uma nova mesa para receber mais clientes.', progress: 0.35 };
  }
  if (enabledDishes().length < 4) {
    return { title: 'Amplie o cardápio', desc: 'Instale novas máquinas e ative receitas em Gerenciar → Cardápio.', progress: 0.5 };
  }
  if (state.reputation < 3) {
    return { title: 'Alcance 3 estrelas', desc: 'Atenda rápido e mantenha a paciência dos clientes.', progress: clamp(state.reputation / 3, 0, 0.95) };
  }
  if (state.day < 3) {
    return { title: 'Sobreviva ao terceiro dia', desc: 'Equilibre salários, melhorias e uma clientela feliz.', progress: clamp(state.day / 3, 0, 0.9) };
  }
  const nextExpansion = EXPANSION_BY_ID[state.expansion + 1];
  if (nextExpansion) {
    const gate = canExpand(nextExpansion.id);
    if (gate.ok) {
      return {
        title: 'Expanda para ' + nextExpansion.name,
        desc: 'Tudo pronto! Abra Gerenciar → Expandir e inaugure a nova ala.',
        progress: 0.9
      };
    }
    const reqs = expansionRequirements(nextExpansion.id);
    const done = reqs.filter((r) => r.ok).length;
    return {
      title: 'Prepare a expansão',
      desc: 'Equipe base no máximo, melhorias e uniformes completos abrem ' + nextExpansion.name + '.',
      progress: clamp(0.55 + 0.35 * (done / reqs.length), 0, 0.89)
    };
  }
  if (allUpgradesMaxed() && state.reputation >= FRANCHISE.minStars) {
    return {
      title: 'Abra sua franquia',
      desc: 'Restaurante completo! Em Gerenciar → Franquia, troque caixa por francos e abra uma nova unidade.',
      progress: 0.99
    };
  }
  const upgradeList = Object.values(UPGRADES);
  const upgradeProgress = upgradeList.reduce((sum, u) => sum + (state.upgrades[u.id] || 0) / u.max, 0) / upgradeList.length;
  return {
    title: 'Maximize as melhorias',
    desc: 'Todas as melhorias no nível máximo liberam a franquia.',
    progress: clamp(0.5 + upgradeProgress * 0.45, 0, 0.98)
  };
}
function updateHUD(force = false) {
  const money = state.infiniteMoney ? '∞' : fmtMoney(Math.round(state.money));
  if (force || hudCache.money !== money) {
    $('#moneyVal').textContent = money;
    hudCache.money = money;
  }
  const storeKey = (state.storeLabel || 'Matriz') + '|' + state.stores.length;
  if (force || hudCache.store !== storeKey) {
    const label = $('#storeVal');
    if (label) label.textContent = state.storeLabel || 'Matriz';
    const chip = $('#storeChip');
    if (chip) {
      const branches = Math.max(0, state.stores.length - 1);
      chip.title = branches > 0
        ? `Trocar de loja · ${state.stores.length} lojas na rede`
        : 'Trocar de loja';
      chip.classList.toggle('network', branches > 0);
    }
    hudCache.store = storeKey;
  }
  const francos = Math.round(state.francos);
  const showFranco = state.franchises > 0 || francos > 0;
  const francoKey = francos + '|' + showFranco;
  if (force || hudCache.franco !== francoKey) {
    const chip = $('#francoChip');
    if (chip) {
      chip.classList.toggle('hidden', !showFranco);
      $('#francoVal').textContent = '₣' + francos;
      chip.title = `Francos de franquia · ${state.franchises} unidade${state.franchises === 1 ? '' : 's'} na rede`;
    }
    hudCache.franco = francoKey;
  }
  const rep = clamp(state.reputation, 0, 5);
  if (force || hudCache.rep !== rep) {
    $('#starFill').style.width = (rep / 5 * 100).toFixed(1) + '%';
    $('#starNum').textContent = rep.toFixed(1);
    hudCache.rep = rep;
  }
  const dayTxt = 'Dia ' + state.day;
  const clock = fmtClock(state.dayTime);
  if (force || hudCache.day !== dayTxt) { $('#dayVal').textContent = dayTxt; hudCache.day = dayTxt; }
  if (force || hudCache.clock !== clock) { $('#clockVal').textContent = clock; hudCache.clock = clock; }
  const sp = state.speed;
  if (force || hudCache.speed !== sp) {
    $$('.speed-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.speed) === sp));
    hudCache.speed = sp;
  }
  if (force || hudCache.muted !== state.muted) {
    $('#soundBtn').textContent = state.muted ? '🔇' : '🔊';
    $('#soundBtn').classList.toggle('muted', state.muted);
    hudCache.muted = state.muted;
  }
  const showPause = state.started && state.paused && !state.summaryOpen;
  $('#pauseChip').classList.toggle('show', showPause);
  const obj = getObjective();
  const key = obj.title + '|' + obj.desc + '|' + obj.progress.toFixed(2);
  if (force || hudCache.objective !== key) {
    $('#objTitle').textContent = obj.title;
    $('#objDesc').textContent = obj.desc;
    $('#objBar').style.width = (obj.progress * 100).toFixed(1) + '%';
    hudCache.objective = key;
  }
  // Keep the build banner in sync when money changes.
  if (state.buildMode && state.buildType) {
    const poor = !hasFunds(buildCost(state.buildType));
    $('#bbName').textContent = BUILD_ITEMS[state.buildType].name;
    $('#buildBanner').classList.toggle('poor', poor);
  }
  updateEventCard();
}

function cardHTML({ icon, name, sub, desc, price, button, tag, disabled, selected, extra, data }) {
  return `<button type="button" class="card${disabled ? ' disabled' : ''}${selected ? ' selected' : ''}" ${data || ''}>
    <div class="card-top">
      <div class="card-ico">${icon}</div>
      <div style="min-width:0"><div class="card-name">${name}</div>${sub ? `<div class="card-sub">${sub}</div>` : ''}</div>
    </div>
    ${tag ? `<span class="card-tag">${tag}</span>` : ''}
    <div class="card-desc">${desc}</div>
    ${extra || ''}
    <div class="card-bottom"><span class="price${price === 'Grátis' ? ' free' : ''}">${price}</span><span class="card-buy">${button}</span></div>
  </button>`;
}

const BUILD_CATS = [
  { id: 'machines', icon: '🍳', label: 'Máquinas', tip: 'Coloque máquinas na cozinha; cada uma prepara receitas específicas.' },
  { id: 'dining', icon: '🍽️', label: 'Salão', tip: 'Mesas de 2, 4 e 6 lugares recebem clientes e geram receita.' },
  { id: 'decor', icon: '🪴', label: 'Decoração', tip: 'Decoração aumenta o charme e as gorjetas. Peças típicas aparecem conforme o estilo da casa.' },
  { id: 'special', icon: '✨', label: 'Especiais', tip: 'Peças exclusivas das expansões deixam o restaurante inesquecível.' }
];
function renderBuildContent() {
  const counts = {};
  for (const f of state.furniture) counts[f.type] = (counts[f.type] || 0) + 1;
  const cat = BUILD_CATS.find((c) => c.id === state.buildCat) || BUILD_CATS[0];
  const items = Object.values(BUILD_ITEMS).filter((item) => item.cat === cat.id && (!item.style || item.style === state.style));
  const html = items.map((item) => {
    const count = counts[item.id] || 0;
    const cost = buildCost(item.id);
    const poor = !hasFunds(cost);
    const locked = (item.expansion || 0) > state.expansion;
    const wing = locked ? EXPANSION_BY_ID[item.expansion] : null;
    const promo = isEventActive('supplier') && cost !== item.cost;
    const sub = locked
      ? `Expansão ${item.expansion} · ${wing ? wing.name : ''}`
      : (isStationType(item.id) ? `${count} instalada${count === 1 ? '' : 's'}` : `${count} no restaurante`);
    return cardHTML({
      icon: item.icon, name: item.name,
      sub,
      desc: locked ? `Desbloqueado ao abrir a expansão ${item.expansion}.` : item.desc,
      price: locked ? 'Bloqueado' : fmtMoney(cost),
      button: locked ? 'Bloqueado' : (poor ? 'Sem caixa' : (isStationType(item.id) ? 'Instalar' : 'Construir')),
      tag: locked ? 'EXPANSÃO ' + item.expansion : (promo ? 'PROMO -25%' : item.tag),
      disabled: locked || poor,
      data: locked ? `data-build-locked="${item.id}"` : `data-build="${item.id}"`
    });
  }).join('');
  return `<p class="manage-section-note">${cat.tip} Escolha um item e clique em um espaço verde do restaurante. Depois de instalar, ative as receitas em <b>Cardápio</b>.</p>
    <div class="build-cats manage-build-cats" role="tablist">
      ${BUILD_CATS.map((c) => `<button class="cat-chip${c.id === cat.id ? ' active' : ''}" data-cat="${c.id}" role="tab">${c.icon} ${c.label}</button>`).join('')}
    </div>
    <div class="manage-grid">${html || '<div class="manage-empty">Nada nesta categoria.</div>'}</div>`;
}

function switchBuildCat(cat) {
  state.buildCat = cat;
  renderManageBody();
  sfx.click();
}

/* ---------------- MENU / RECIPES ---------------- */
function recipeCardHTML(d) {
  const enabled = !!state.menu[d.id];
  const unlocked = isDishUnlocked(d.id);
  const hasStation = canMakeDish(d.id);
  const locked = !unlocked || !hasStation;
  const machine = MACHINES[d.station];
  const stationLabel = !unlocked
    ? `Bloqueado · ${dishUnlockStars(d.id)}★`
    : (!hasStation ? 'sem ' + machine.name : machine.name);
  const level = dishPriceLevel(d.id);
  const markup = Math.round((dishMarkup(d.id) - 1) * 100);
  const advice = dishPriceAdvice(d.id);
  const lockTitle = !unlocked
    ? `Alcance ${dishUnlockStars(d.id)} estrelas para desbloquear`
    : 'Instale uma ' + machine.name + ' para servir esta receita';
  return `<div class="recipe-card${enabled && !locked ? ' active' : ''}${locked ? ' locked' : ''}">
    <button type="button" class="rc-toggle-btn" data-recipe="${d.id}" ${locked ? 'disabled' : ''}
      title="${lockTitle}">
      <div class="rc-ico">${d.icon}</div>
      <div class="rc-main">
        <div class="rc-name">${d.name}<span class="rc-station">${stationLabel}</span></div>
        <div class="rc-meta">${!unlocked ? `Desbloqueie com ${dishUnlockStars(d.id)}★ de reputação` : d.time + 's de preparo'}${unlocked && markup > 0 ? ` · <b class="rc-mark">+${markup}% no preço</b>` : ''}</div>
      </div>
      <span class="rc-toggle"><i></i></span>
    </button>
    <div class="rc-price">
      <span>Preço</span>
      <button type="button" data-price="-1" data-dish="${d.id}" ${locked || level <= 0 ? 'disabled' : ''} title="Baixar preço">−</button>
      <b>${fmtMoney(priceFor(d.id))}</b>
      <button type="button" data-price="1" data-dish="${d.id}" ${locked || level >= PRICE_LEVELS.length - 1 ? 'disabled' : ''} title="Aumentar preço">+</button>
    </div>
    <div class="rc-price-hint ${advice.tone}">${!unlocked ? `Requer ${dishUnlockStars(d.id)}★` : advice.text + ' para ' + starTier() + '★'}</div>
  </div>`;
}
function renderMenuContent() {
  const active = enabledDishes().length;
  const stars = starTier();
  const style = restaurantStyle(state.style);
  const fairPct = Math.round((PRICE_LEVELS[fairPriceLevel()] - 1) * 100);
  const fairText = fairPct > 0 ? `até <b>+${fairPct}%</b> sobre a tabela` : 'somente o preço de tabela';
  return `<p class="manage-section-note">${style.icon} <b>${style.name}</b> · receitas típicas desta casa. Escolha o que servir e use os botões <b>−</b>/<b>+</b> para ajustar o preço de cada receita. Os clientes comparam o preço com as estrelas da casa: <b>5★</b> sustenta o preço máximo e, hoje, <b>${stars}★</b> sustenta ${fairText}. Acima disso, eles preferem pratos mais baratos e deixam menos gorjeta. <b>${active} receita${active === 1 ? '' : 's'}</b> no cardápio agora.</p>
    <div class="recipe-grid">${dishesForStyle(state.style).map(recipeCardHTML).join('')}</div>`;
}
function renderInternetContent() {
  ensureRecipeResearch();
  const research = state.recipeResearch;
  const active = research.active ? DISH_BY_ID[research.active] : null;
  const style = restaurantStyle(state.style);
  const recipes = dishesForStyle(state.style);
  const learnedCount = recipes.filter((d) => !!research.learned[d.id]).length;
  const poor = !state.infiniteMoney && state.money < RECIPE_RESEARCH_COST;

  let html = '<div class="fake-browser">';
  html += '<div class="fake-browser-bar"><div class="fake-browser-dots"><i></i><i></i><i></i></div><div class="fake-browser-address">🔒 receitas.local / ' + String(style.name).toLowerCase().replace(/[^a-zà-ÿ0-9]+/gi, '-') + '</div><div class="fake-browser-menu">⋮</div></div>';
  html += '<div class="fake-browser-page">';
  html += '<div class="recipe-web-head"><div><div class="recipe-web-kicker">CATÁLOGO GASTRONÔMICO</div><h3>' + style.icon + ' Receitas da rede</h3></div><div class="recipe-web-count"><b>' + learnedCount + '/' + recipes.length + '</b><span>aprendidas nesta filial</span></div></div>';
  html += '<label class="recipe-web-search">⌕ <input type="search" id="recipeWebSearch" placeholder="Pesquisar receitas ou estações…" aria-label="Pesquisar receitas"></label>';
  html += '<p class="manage-section-note">Pesquise uma receita por vez. Cada pesquisa leva <b>3 dias</b>, custa <b>' + fmtMoney(RECIPE_RESEARCH_COST) + '</b> e desbloqueia permanentemente o prato nesta filial.</p>';

  if (active) {
    const station = MACHINES[active.station];
    const elapsed = 3 - research.remainingDays;
    const progress = Math.max(0, Math.min(100, (elapsed / 3) * 100));
    html += '<div class="recipe-research-active"><div class="recipe-research-icon">' + active.icon + '</div><div class="recipe-research-info"><div class="card-sub">PESQUISA EM ANDAMENTO</div><div class="card-name">' + active.name + '</div><div class="recipe-progress"><i style="width:' + progress + '%"></i></div></div><div class="recipe-research-status"><b>' + research.remainingDays + ' dia' + (research.remainingDays === 1 ? '' : 's') + '</b><span>restante' + (research.remainingDays === 1 ? '' : 's') + '</span></div></div>';
  }

  html += '<div class="recipe-grid recipe-web-results" id="recipeWebResults">';
  let resultCount = 0;
  for (const d of recipes) {
    const learned = !!research.learned[d.id];
    const station = MACHINES[d.station];
    const inResearch = research.active === d.id;
    const disabled = inResearch || !!research.active || poor || learned;
    let statusText = 'Pesquisar';
    let statusClass = '';
    if (learned) { statusText = '✓ Desbloqueada'; statusClass = ' learned'; }
    else if (inResearch) { statusText = 'Em andamento'; statusClass = ' active'; }
    else if (poor) { statusText = 'Sem saldo'; statusClass = ' locked'; }
    resultCount++;
    html += '<button type="button" class="recipe-web-card' + statusClass + '" data-research-dish="' + d.id + '" data-search-text="' + String(d.name + ' ' + (station?.name || d.station)).replace(/"/g, '&quot;').toLowerCase() + '" ' + (disabled ? 'disabled' : '') + '>';
    html += '<div class="recipe-web-card-top"><div class="recipe-web-ico">' + d.icon + '</div><div class="recipe-web-badge' + (learned ? ' learned' : '') + '">' + (learned ? '−15% estação' : 'NOVA') + '</div></div>';
    html += '<div class="recipe-web-name">' + d.name + '</div><div class="recipe-web-station">' + (station?.name || d.station) + '</div>';
    html += '<div class="recipe-web-benefit">Aprenda em 3 dias · bônus permanente de <b>−15%</b> no preparo</div>';
    html += '<div class="recipe-web-action"><span>' + (learned ? 'Desbloqueada nesta filial' : fmtMoney(RECIPE_RESEARCH_COST)) + '</span><b>' + statusText + '</b></div></button>';
  }
  html += '</div>';
  html += '<p class="recipe-web-empty manage-section-note" id="recipeWebEmpty" style="display:none">Nenhuma receita encontrada nesta filial.</p>';
  if (!resultCount) html += '<p class="manage-section-note">Todas as receitas deste estilo já foram aprendidas nesta filial.</p>';
  html += '</div></div>';
  return html;
}

function toggleRecipe(id) {
  const d = DISH_BY_ID[id];
  if (!d) return;
  if (!isDishUnlocked(id)) {
    sfx.error();
    toast(d.name + ' é desbloqueado com ' + dishUnlockStars(id) + ' estrelas.', 'bad', d.icon);
    return;
  }
  if (!canMakeDish(id)) {
    const machine = MACHINES[d.station];
    sfx.error();
    toast('Instale uma ' + machine.name + ' antes de servir ' + d.name + '.', 'bad', machine.icon);
    return;
  }
  if (state.menu[id]) {
    if (enabledDishes().length <= 1) {
      toast('Deixe pelo menos uma receita no cardápio.', 'gold', '📜');
      return;
    }
    state.menu[id] = false;
    toast(d.name + ' saiu do cardápio.', 'gold', d.icon);
  } else {
    state.menu[id] = true;
    toast(d.name + ' entrou no cardápio!', 'good', d.icon);
  }
  sfx.click();
  renderManageBody();
  writeSave();
}

function changeDishPrice(id, delta) {
  const d = DISH_BY_ID[id];
  if (!d) return;
  if (!isDishUnlocked(id)) {
    sfx.error();
    toast(d.name + ' é desbloqueado com ' + dishUnlockStars(id) + ' estrelas.', 'bad', d.icon);
    return;
  }
  if (!canMakeDish(id)) {
    sfx.error();
    toast('Instale uma ' + MACHINES[d.station].name + ' antes de ajustar o preço de ' + d.name + '.', 'bad', MACHINES[d.station].icon);
    return;
  }
  const current = dishPriceLevel(id);
  const next = clamp(current + delta, 0, PRICE_LEVELS.length - 1);
  if (next === current) { sfx.error(); return; }
  state.prices[id] = next;
  snapshotActiveStore();
  writeSave();
  renderManageBody();
  sfx.click();
}

/* ---------------- UPGRADES ---------------- */
function upgradeCost(key) {
  const up = UPGRADES[key];
  return Math.round(up.base * Math.pow(1.55, state.upgrades[key]));
}
function renderUpgradesContent() {
  const html = Object.values(UPGRADES).map((up) => {
    const lvl = state.upgrades[up.id];
    const max = lvl >= up.max;
    const cost = upgradeCost(up.id);
    const poor = !hasFunds(cost);
    const pips = Array.from({ length: up.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
    return cardHTML({
      icon: up.icon, name: up.name,
      sub: up.effectText(lvl) + (lvl === 0 ? ' · nível inicial' : ''),
      desc: up.desc,
      price: max ? 'Máximo' : fmtMoney(cost),
      button: max ? 'Nível máx.' : (poor ? 'Sem caixa' : 'Melhorar'),
      disabled: max || poor,
      selected: false,
      extra: `<div class="lvl-pips">${pips}</div>`,
      data: `data-upgrade="${up.id}"`
    });
  }).join('');
  return `<p class="manage-section-note">Melhorias valem para o restaurante inteiro e ficam guardadas no salvamento.</p>
    <div class="manage-grid">${html}</div>`;
}

/* ---------------- TEAM ---------------- */
function renderTeamContent() {
  const hireCards = Object.values(STAFF_DEFS).map((def) => {
    const count = state.staff.filter((s) => s.role === def.id).length;
    const max = staffRoleLimit(def.id);
    const locked = (def.expansion || 0) > state.expansion;
    const wing = locked ? EXPANSION_BY_ID[def.expansion] : null;
    const poor = !hasFunds(def.cost);
    return cardHTML({
      icon: def.icon, name: 'Contratar ' + def.name,
      sub: locked ? `Expansão ${def.expansion} · ${wing ? wing.name : ''}` : `${count}/${max} contratados · $${def.salary}/dia`,
      desc: locked ? `Disponível ao abrir a expansão ${def.expansion}.` : def.desc,
      price: locked ? 'Bloqueado' : fmtMoney(def.cost),
      button: locked ? 'Bloqueado' : (count >= max ? 'Limite' : (poor ? 'Sem caixa' : 'Contratar')),
      disabled: locked || count >= max || poor,
      data: `data-hire="${def.id}"`
    });
  }).join('');
  let staffList = '';
  if (!state.staff.length) {
    staffList = '<div class="manage-empty">Nenhum funcionário ainda. Contrate um garçom para automatizar o salão.</div>';
  } else {
    staffList = state.staff.map((s) => {
      const def = STAFF_DEFS[s.role];
      const salary = staffSalary(s);
      const min = Math.max(1, Math.round(def.salary * 0.7));
      const max = Math.round(def.salary * 1.5);
      const perf = staffPerformance(s);
      const bonusClass = perf > 1 ? 'good' : perf < 1 ? 'low' : '';
      return `<div class="staff-row">
        <div class="staff-avatar">${def.icon}</div>
        <div class="staff-meta">
          <div class="staff-name">${escapeHTML(s.name)}</div>
          <div class="staff-role">${def.name} · ${escapeHTML(s.personality || 'Prestativo')} · ${escapeHTML(staffStatus(s))}</div>
          <div class="salary-controls" aria-label="Ajustar salário de ${escapeHTML(s.name)}">
            <button type="button" data-salary="-5" data-staff="${s.id}" ${salary <= min ? 'disabled' : ''}>−</button>
            <span>$${salary}/dia</span>
            <button type="button" data-salary="5" data-staff="${s.id}" ${salary >= max ? 'disabled' : ''}>+</button>
            <em class="salary-bonus ${bonusClass}" title="Salário-base: $${def.salary}/dia">${staffPerformanceLabel(s)}</em>
          </div>
        </div>
        <button type="button" class="fire-btn" data-fire="${s.id}" title="Dispensar">✕</button>
      </div>`;
    }).join('');
  }
  const tables = activeTableCount();
  const seats = activeSeatCount();
  const waiterCap = staffRoleLimit('waiter');
  const cookCap = staffRoleLimit('cook');
  const en = state.language === 'en';
  const tableWord = en ? (tables === 1 ? 'table' : 'tables') : (tables === 1 ? 'mesa' : 'mesas');
  const seatWord = en ? (seats === 1 ? 'seat' : 'seats') : (seats === 1 ? 'lugar' : 'lugares');
  const waiterWord = en ? (waiterCap === 1 ? 'waiter' : 'waiters') : (waiterCap === 1 ? 'garçom' : 'garçons');
  const cookWord = en ? (cookCap === 1 ? 'cook' : 'cooks') : (cookCap === 1 ? 'cozinheiro' : 'cozinheiros');
  const capacityNote = en
    ? `Current capacity with ${tables} ${tableWord} (${seats} ${seatWord}): ${waiterCap} ${waiterWord} and ${cookCap} ${cookWord}. Add tables to unlock more slots.`
    : `Capacidade atual com ${tables} ${tableWord} (${seats} ${seatWord}): ${waiterCap} ${waiterWord} e ${cookCap} ${cookWord}. Adicione mesas para liberar mais vagas.`;
  return `<p class="manage-section-note">Salários são pagos no fim de cada dia. Cada funcionário rende mais quando ganha acima do salário-base: garçons e cozinheiros aceleram, e os bônus de recepção, bar e gerência crescem junto. Equipe atual: <b>${fmtMoney(payroll())}/dia</b>.</p>
    <p class="manage-section-note manage-staff-capacity">${capacityNote}</p>
    <div class="manage-grid">${hireCards}</div>
    <div class="manage-team-list">${staffList}</div>`;
}

/* ---------------- ACHIEVEMENTS ---------------- */
function renderAchievementsContent() {
  const achievements = [
    { icon: '🍽️', name: 'Primeiro serviço', desc: 'Sirva 10 clientes.', current: state.stats.served, target: 10 },
    { icon: '👥', name: 'Equipe completa', desc: 'Contrate 5 funcionários.', current: state.stats.hired, target: 5 },
    { icon: '💰', name: 'Caixa saudável', desc: 'Acumule $2.000.', current: state.money, target: 2000 },
    { icon: '⭐', name: 'Referência local', desc: 'Alcance reputação 4 estrelas.', current: state.reputation, target: 4 },
    { icon: '🌿', name: 'Mais espaço', desc: 'Conclua uma expansão do salão.', current: state.expansion, target: 1 },
    { icon: '🎩', name: 'Crítico satisfeito', desc: 'Receba Pedro ou Letícia.', current: (state.criticVisits?.[4] ? 1 : 0) + (state.criticVisits?.[5] ? 1 : 0), target: 1 }
  ];
  const cards = achievements.map((item) => {
    const progress = clamp(item.current / item.target, 0, 1);
    const percent = Math.round(progress * 100);
    return `<div class="achievement-card ${progress >= 1 ? 'complete' : ''}">
      <div class="achievement-icon">${item.icon}</div>
      <div class="achievement-main"><b>${item.name}</b><span>${item.desc}</span>
        <div class="achievement-progress"><i style="width:${percent}%"></i></div>
      </div>
      <div class="achievement-count">${progress >= 1 ? '✓' : `${Math.floor(item.current)}/${item.target}`}</div>
    </div>`;
  }).join('');
  return `<p class="manage-section-note">Conquistas desta filial. Elas são independentes entre cada loja.</p><div class="achievement-list">${cards}</div>`;
}

/* ---------------- EXPANSIONS ---------------- */
function baseTeamMaxed() {
  return roleCount('waiter') >= (STAFF_DEFS.waiter.max || 3)
    && roleCount('cook') >= (STAFF_DEFS.cook.max || 3);
}
function allUpgradesMaxed() {
  return Object.values(UPGRADES).every((u) => (state.upgrades[u.id] || 0) >= u.max);
}
function allUniformsOwned() {
  return UNIFORMS.every((u) => state.uniforms.includes(u.id));
}
function expansionRequirements(stage) {
  return [
    { ok: state.expansion >= stage - 1, label: stage > 1 ? 'Expansão anterior concluída' : 'Restaurante base em funcionamento' },
    { ok: baseTeamMaxed(), label: `${STAFF_DEFS.waiter.max} garçons e ${STAFF_DEFS.cook.max} cozinheiros contratados` },
    { ok: allUpgradesMaxed(), label: 'Todas as melhorias no nível máximo' },
    { ok: allUniformsOwned(), label: 'Todos os uniformes comprados' }
  ];
}
function canExpand(stage) {
  const exp = EXPANSION_BY_ID[stage];
  if (!exp) return { ok: false, reason: 'Expansão inválida.' };
  if (state.expansion >= stage) return { ok: false, reason: 'Expansão já concluída.' };
  if (state.expansion !== stage - 1) return { ok: false, reason: 'Conclua a expansão anterior primeiro.' };
  const reqs = expansionRequirements(stage);
  if (reqs.some((r) => !r.ok)) return { ok: false, reason: 'Requisitos pendentes.', reqs };
  if (!hasFunds(exp.cost)) return { ok: false, reason: 'Dinheiro insuficiente.', reqs };
  return { ok: true, reason: '', reqs };
}

/* ---------------- KITCHEN EXPANSIONS ---------------- */
function kitchenExpansionRequirements(level) {
  return [
    {
      ok: state.kitchen >= level - 1,
      label: level > 1 ? 'Anexo anterior concluído' : 'Cozinha base em funcionamento'
    }
  ];
}
function canExpandKitchen(level) {
  const exp = KITCHEN_EXPANSION_BY_LEVEL[level];
  if (!exp) return { ok: false, reason: 'Anexo inválido.' };
  if (state.kitchen >= level) return { ok: false, reason: 'Anexo já concluído.' };
  if (state.kitchen !== level - 1) return { ok: false, reason: 'Conclua o anexo anterior primeiro.' };
  const reqs = kitchenExpansionRequirements(level);
  if (reqs.some((r) => !r.ok)) return { ok: false, reason: 'Requisitos pendentes.', reqs };
  if (!hasFunds(exp.cost)) return { ok: false, reason: 'Dinheiro insuficiente.', reqs };
  return { ok: true, reason: '', reqs };
}
function buyKitchenExpansion(level) {
  const exp = KITCHEN_EXPANSION_BY_LEVEL[level];
  const gate = canExpandKitchen(level);
  if (!exp) return;
  if (!gate.ok) {
    sfx.error();
    toast(gate.reason, 'bad', '🔒');
    return;
  }
  spendMoney(exp.cost);
  state.stats.spent += exp.cost;
  state.dayStats.spent += exp.cost;
  state.kitchen = level;
  syncKitchenEnvironment();
  rebuildNav();
  validationCache.clear();
  if (state.buildMode) refreshBuildMarkers();
  updateCameraForExpansion(false);
  sfx.hire();
  sfx.build();
  toast(`${exp.name} inaugurado! Cozinha com ${1 + state.kitchen}× o espaço original.`, 'good', exp.icon);
  updateHUD(true);
  renderManageBody();
  writeSave();
}

/* ---------------- FRANCHISE / PRESTIGE ---------------- */
function franchisePerkLevel(id) {
  return state.franchisePerks[id] || 0;
}
function franchiseRequirements() {
  return [
    { ok: allUpgradesMaxed(), label: 'Todas as melhorias no nível máximo' },
    { ok: state.reputation >= FRANCHISE.minStars, label: `Reputação de ${FRANCHISE.minStars} estrelas` }
  ];
}
function franchiseReady() {
  return franchiseRequirements().every((r) => r.ok);
}
function franchiseDollarsPerFranco() {
  const franchiseDiscount = Math.min(0.5, state.franchises * FRANCHISE.exchangeStep);
  const perkDiscount = franchisePerkLevel('exchange') * 0.08;
  return Math.max(120, Math.round(FRANCHISE.exchangeBase * (1 - franchiseDiscount - perkDiscount)));
}
function francosFor(dollars) {
  return Math.floor(Math.max(0, Number(dollars) || 0) / franchiseDollarsPerFranco());
}
function franchiseSigningBonus() {
  return Math.max(1, Math.round(
    FRANCHISE.bonusBase
    + clamp(state.reputation, 0, 5) * FRANCHISE.bonusPerStar
    + state.expansion * FRANCHISE.bonusPerExpansion
    + state.day * FRANCHISE.bonusPerDay
  ));
}
function franchisePerkCost(perk) {
  return Math.round(perk.base * Math.pow(perk.growth, franchisePerkLevel(perk.id)));
}
function franchiseStaffSpeed() {
  return 1 + franchisePerkLevel('training') * 0.06;
}
function franchiseCustomerFlow() {
  return 1 + franchisePerkLevel('marketing') * 0.05;
}
function transferMainToBranch(rawAmount, targetIndex) {
  ensureStoreSnapshots();

  const sourceIndex = 0;
  const target = Number(targetIndex);
  const amount = Math.floor(Number(rawAmount));

  if (!Number.isFinite(amount) || amount <= 0) {
    toast(state.language === 'en' ? 'Enter a valid amount to transfer.' : 'Digite um valor válido para transferir.', 'bad', '💱');
    return false;
  }
  if (!Number.isInteger(target) || target <= 0 || target >= state.stores.length) {
    toast(state.language === 'en' ? 'Choose a valid branch.' : 'Escolha uma filial válida.', 'bad', '🏷️');
    return false;
  }

  const source = state.stores[sourceIndex];
  const available = source.infiniteMoney ? Infinity : Math.max(0, Math.floor(Number(source.money) || 0));
  if (amount > available) {
    toast(state.language === 'en' ? 'The main store has insufficient cash for this transfer.' : 'Caixa insuficiente na matriz para esta transferência.', 'bad', '💱');
    return false;
  }

  const received = Math.floor(amount * 0.75);
  if (received <= 0) {
    toast(state.language === 'en' ? 'The minimum amount after the fee is $1.' : 'O valor mínimo após a taxa é de $1.', 'bad', '💱');
    return false;
  }

  if (!source.infiniteMoney) source.money = Math.max(0, available - amount);
  const destination = state.stores[target];
  destination.money = Math.max(0, Math.floor(Number(destination.money) || 0) + received);

  state.franchiseExchanged = Math.max(0, Math.round(state.franchiseExchanged + amount));
  state.stores[sourceIndex] = source;
  state.stores[target] = destination;

  if (state.storeIndex === sourceIndex) {
    state.money = source.infiniteMoney ? state.money : source.money;
  } else if (state.storeIndex === target) {
    state.money = destination.money;
  }

  updateHUD(true);
  renderAllPanels();
  writeSave();
  toast(state.language === 'en'
    ? `Conversion sent: ${fmtMoney(amount)} from the main store → ${fmtMoney(received)} at ${destination.label}. Fee: 25%.`
    : `Conversão enviada: ${fmtMoney(amount)} da matriz → ${fmtMoney(received)} em ${destination.label}. Taxa: 25%.`, 'gold', '💱');
  sfx.click();
  return true;
}

function exchangeMoney(amount) {
  if (!franchiseReady() && state.franchises === 0) {
    sfx.error();
    toast(state.language === 'en'
      ? `The exchange unlocks after completing the upgrades and reaching ${FRANCHISE.minStars} stars.`
      : `O câmbio é liberado ao concluir as melhorias e alcançar ${FRANCHISE.minStars} estrelas.`, 'bad', '🔒');
    return;
  }
  const available = Math.floor(Math.max(0, state.money));
  if (available < franchiseDollarsPerFranco()) {
    sfx.error();
    toast('Caixa insuficiente para um câmbio mínimo de ' + fmtMoney(franchiseDollarsPerFranco()) + '.', 'bad', '💱');
    return;
  }
  const value = amount === 'all' ? available : Math.min(available, Math.max(0, Math.round(Number(amount) || 0)));
  const gain = francosFor(value);
  if (gain < 1) {
    sfx.error();
    toast('Junte pelo menos ' + fmtMoney(franchiseDollarsPerFranco()) + ' para trocar por 1 franco.', 'bad', '💱');
    return;
  }
  state.money -= value;
  state.francos += gain;
  state.franchiseExchanged += value;
  sfx.hire();
  toast('Câmbio feito: ' + fmtMoney(value) + ' → ₣' + gain + '.', 'good', '💱');
  updateHUD(true);
  renderManageBody();
  writeSave();
  return gain;
}
function buyFranchisePerk(id) {
  const perk = FRANCHISE.perks.find((p) => p.id === id);
  if (!perk) return;
  const level = franchisePerkLevel(id);
  if (level >= perk.max) { toast('Esta vantagem já está no máximo.', 'gold', '⭐'); return; }
  const cost = franchisePerkCost(perk);
  if (state.francos < cost) { sfx.error(); toast('Francos insuficientes. Faça câmbio ou abra uma nova franquia.', 'bad', '₣'); return; }
  state.francos -= cost;
  state.franchisePerks[id] = level + 1;
  sfx.hire();
  toast(perk.name + ' melhorado para o nível ' + (level + 1) + '!', 'good', perk.icon);
  updateHUD(true);
  renderManageBody();
  writeSave();
}
function requestFranchise() {
  if (!franchiseReady()) {
    sfx.error();
    toast(`Conclua todas as melhorias e alcance ${FRANCHISE.minStars} estrelas para abrir uma franquia.`, 'bad', '🔒');
    return;
  }
  state.franchiseConfirm = true;
  state.franchiseStyle = state.style;
  sfx.click();
  renderManageBody();
}
function cancelFranchise() {
  state.franchiseConfirm = false;
  sfx.click();
  renderManageBody();
}
function openFranchise() {
  if (!franchiseReady() || !state.franchiseConfirm) return;
  const exchangeValue = Math.floor(Math.max(0, state.money));
  const exchangeGain = francosFor(exchangeValue);
  const signingGain = franchiseSigningBonus();
  const totalGain = signingGain + exchangeGain;
  // Snapshot the current unit, invest its cash in the network and add a brand
  // new branch. The main store is never destroyed: it stays one click away.
  ensureStoreSnapshots();
  state.stores[state.storeIndex].money = 0;
  state.money = 0;
  state.francos += totalGain;
  state.franchiseExchanged += exchangeValue;
  const newIndex = state.stores.length;
  const branchStyle = restaurantStyle(state.franchiseStyle);
  state.stores.push(makeFreshStore('Filial ' + newIndex, branchStyle.id));
  state.franchiseConfirm = false;
  const unit = newIndex;
  closeManage();
  enterStore(newIndex, { silent: true });
  toast(`Filial ${unit} aberta! ${branchStyle.icon} ${branchStyle.name} · +₣${totalGain} (₣${signingGain} de bônus + ₣${exchangeGain} de câmbio).`, 'gold', '🏷️');
  openManage('franchise');
  writeSave();
}
// Each unit keeps the concept chosen when it was opened. Restaurant style is
// intentionally not editable mid-game: switching kitchens requires opening a
// brand-new branch with its own style.

function renderExpansionContent() {
  const kitchenCards = KITCHEN_EXPANSIONS.map((exp) => {
    const built = state.kitchen >= exp.level;
    const next = state.kitchen + 1 === exp.level;
    const gate = canExpandKitchen(exp.level);
    const reqs = kitchenExpansionRequirements(exp.level);
    const reqHtml = reqs.map((r) => `<li class="${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '•'} ${r.label}</li>`).join('');
    const unlockHtml = exp.unlocks.map((u) => `<span class="exp-unlock">${u}</span>`).join('');
    const button = built ? 'Concluído' : !next ? 'Bloqueado'
      : gate.ok ? 'Ampliar'
        : (!hasFunds(exp.cost) && reqs.every((r) => r.ok)) ? 'Sem caixa' : 'Requisitos';
    return cardHTML({
      icon: exp.icon, name: exp.name,
      sub: built ? `Cozinha com ${1 + exp.level}× o espaço original`
        : next ? `Anexo ${exp.level} de ${KITCHEN_EXPANSIONS.length}`
          : `Depois de ${KITCHEN_EXPANSION_BY_LEVEL[exp.level - 1].name}`,
      desc: exp.desc,
      price: built ? 'Concluído' : fmtMoney(exp.cost),
      button,
      disabled: built || !next || !gate.ok,
      extra: `<ul class="exp-reqs">${reqHtml}</ul><div class="exp-unlocks">${unlockHtml}</div>`,
      data: next ? `data-kitchen-expand="${exp.level}"` : ''
    });
  }).join('');
  const cards = EXPANSIONS.map((exp) => {
    const built = state.expansion >= exp.id;
    const next = state.expansion + 1 === exp.id;
    const gate = canExpand(exp.id);
    const reqs = expansionRequirements(exp.id);
    const reqHtml = reqs.map((r) => `<li class="${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '•'} ${r.label}</li>`).join('');
    const unlockHtml = exp.unlocks.map((u) => `<span class="exp-unlock">${u}</span>`).join('');
    const button = built ? 'Concluída' : !next ? 'Bloqueada'
      : gate.ok ? 'Expandir'
        : (!hasFunds(exp.cost) && reqs.every((r) => r.ok)) ? 'Sem caixa' : 'Requisitos';
    return cardHTML({
      icon: exp.icon, name: exp.name,
      sub: built ? 'Expansão concluída'
        : next ? `Etapa ${exp.id} de ${EXPANSIONS.length}`
          : `Depois de ${EXPANSION_BY_ID[exp.id - 1].name}`,
      desc: exp.desc,
      price: built ? 'Concluída' : fmtMoney(exp.cost),
      button,
      disabled: built || !next || !gate.ok,
      extra: `<ul class="exp-reqs">${reqHtml}</ul><div class="exp-unlocks">${unlockHtml}</div>`,
      data: next ? `data-expand="${exp.id}"` : ''
    });
  }).join('');
  return `<div class="franchise-section-title">Cozinha · ${1 + state.kitchen}× de espaço</div>
    <p class="manage-section-note">Cada anexo adiciona uma ala inteira atrás da cozinha e cinco novos espaços para máquinas. A cozinha base já conta como 1×; os dois anexos levam o total a 3×.</p>
    <div class="manage-grid exp-grid">${kitchenCards}</div>
    <div class="franchise-section-title">Salão e jardins</div>
    <p class="manage-section-note">Expanda o salão quando a equipe base estiver no máximo, todas as melhorias concluídas e todos os uniformes comprados. Cada etapa abre espaço físico, um funcionário especialista e itens exclusivos.</p>
    <div class="manage-grid exp-grid">${cards}</div>`;
}

/* ---------------- FRANCHISE PANEL ---------------- */
function renderExchangeContent() {
  const reqs = franchiseRequirements();
  const ready = reqs.every((r) => r.ok);
  const rate = franchiseDollarsPerFranco();
  const en = state.language === 'en';
  const canExchange = (ready || state.franchises > 0) && state.money >= rate;
  const exchangeBtn = (value, label) => {
    const amount = value === 'all' ? Math.floor(state.money) : value;
    const gain = francosFor(amount);
    return `<button type="button" class="fr-btn" data-exchange="${value}" ${canExchange && gain > 0 ? '' : 'disabled'}>
      <b>${label}</b><span>${gain > 0 ? '→ ₣' + gain : (en ? 'min. ' : 'mín. ') + fmtMoney(rate)}</span>
    </button>`;
  };
  const exchangeLocked = !ready && state.franchises === 0;
  const stores = ensureStoreSnapshots();
  const mainStore = stores[0] || {};
  const mainMoney = mainStore.infiniteMoney ? Infinity : Math.max(0, Math.floor(Number(mainStore.money) || 0));
  const mainBalance = mainStore.infiniteMoney ? '∞' : fmtMoney(mainMoney);
  const hasBranches = stores.length > 1;
  const branchOptions = stores.slice(1).map((store, offset) => {
    const index = offset + 1;
    return `<option value="${index}">${escapeText(store.label)} · ${store.infiniteMoney ? '∞' : fmtMoney(Math.round(store.money || 0))}</option>`;
  }).join('');
  const transferSection = `
    <div class="franchise-section-title">${en ? 'Main store → branch conversion' : 'Conversão matriz → filial'}</div>
    <div class="franchise-rate exchange-convert">
      <div class="fr-head">
        <div>
          <div class="fr-title">💱 ${en ? 'Currency conversion' : 'Conversão de moeda'}</div>
          <div class="fr-sub">${en
            ? 'Choose any amount from the main store cash. The branch receives 75%; the fee is 25%.'
            : 'Escolha qualquer valor do caixa da matriz. A filial recebe 75%; a taxa é de 25%.'}</div>
        </div>
        <div class="fr-rate">${mainBalance} <span>${en ? 'at main store' : 'na matriz'}</span></div>
      </div>
      <div class="branch-transfer">
        <div class="bt-row">
          <label for="branchTransferAmount">${en ? 'Free amount' : 'Valor livre'} <small>${en ? 'any whole amount' : 'qualquer valor inteiro'}</small></label>
          <div class="bt-inline">
            <input id="branchTransferAmount" class="bt-input" type="number" inputmode="numeric" min="1" step="1" placeholder="${en ? 'e.g. 1000' : 'Ex.: 1000'}" ${hasBranches ? '' : 'disabled'} />
            <button type="button" class="bt-max" data-transfer-max ${hasBranches && Number.isFinite(mainMoney) && mainMoney > 0 ? '' : 'disabled'}>${en ? 'Max' : 'Máx.'}</button>
          </div>
        </div>
        <div class="bt-row">
          <label for="branchTransferTarget">${en ? 'Destination branch' : 'Filial de destino'}</label>
          <select id="branchTransferTarget" class="bt-select" ${hasBranches ? '' : 'disabled'}>
            ${hasBranches ? branchOptions : `<option value="">${en ? 'No branches yet' : 'Nenhuma filial ainda'}</option>`}
          </select>
        </div>
        <div class="bt-preview" id="branchTransferPreview">${hasBranches
          ? (en ? 'Fee: 25% · the branch receives 75% of the amount.' : 'Taxa de 25% · a filial recebe 75% do valor.')
          : (en ? 'Open a branch in the Franchise tab to enable the conversion.' : 'Abra uma filial na aba Franquia para liberar a conversão.')}</div>
        <button type="button" class="bt-send" data-transfer-to-branch disabled>${en ? 'Convert to branch' : 'Converter para filial'}</button>
      </div>
      <div class="fr-note">${en
        ? 'The full amount leaves the main store cash. The 25% conversion fee is retained and 75% arrives at the selected branch.'
        : 'O valor total sai do caixa da matriz. A taxa de conversão de 25% fica retida e 75% chegam à filial escolhida.'}</div>
    </div>`;
  return `
    <div class="franchise-hero">
      <div class="fh-badge">₣</div>
      <div class="fh-main">
        <div class="fh-kicker">${en ? 'Network exchange' : 'Câmbio da rede'}</div>
        <div class="fh-title">${escapeText(state.storeLabel)} · ${en ? 'store' : 'loja'} ${state.storeIndex + 1} ${en ? 'of' : 'de'} ${stores.length}</div>
        <div class="fh-sub">${state.franchises} ${state.franchises === 1 ? (en ? 'branch' : 'filial') : (en ? 'branches' : 'filiais')} ${en ? 'in the network' : 'na rede'} · <b>₣${state.francos}</b> ${en ? 'available' : 'disponíveis'} · ${fmtMoney(state.money)} ${en ? 'cash' : 'em caixa'}</div>
      </div>
    </div>
    ${transferSection}
    <div class="franchise-rate">
      <div class="fr-head">
        <div>
          <div class="fr-title">₣ ${en ? 'Buy francos' : 'Comprar francos'}</div>
          <div class="fr-sub">${en ? 'Use francos to open branches and buy permanent perks.' : 'Use francos para abrir filiais e comprar vantagens permanentes.'}</div>
        </div>
        <div class="fr-rate">${fmtMoney(rate)} <span>→</span> ₣1</div>
      </div>
      <div class="fr-actions">
        ${exchangeLocked
          ? `<div class="fr-locked">🔒 ${en ? 'Complete the upgrades and reach' : 'Conclua as melhorias e alcance'} ${FRANCHISE.minStars} ${en ? 'stars to unlock the exchange.' : 'estrelas para liberar o câmbio.'}</div>`
          : `${exchangeBtn(1000, '$1.000')}${exchangeBtn(5000, '$5.000')}${exchangeBtn('all', (en ? 'All' : 'Tudo') + ' (' + fmtMoney(state.money) + ')')}`}
      </div>
      <div class="fr-note">${en ? 'The exchange turns current cash into permanent francos. Choose how much to convert: keep it for the dining room or invest in the network.' : 'O câmbio troca caixa atual por francos permanentes. Você escolhe quanto converter: guardar para o salão ou investir na rede.'}</div>
    </div>`;
}

function renderFranchiseContent() {
  const reqs = franchiseRequirements();
  const ready = reqs.every((r) => r.ok);
  const exchangeGain = francosFor(state.money);
  const signing = franchiseSigningBonus();
  const stores = ensureStoreSnapshots();
  const currentIdx = state.storeIndex;
  const reqHtml = reqs.map((r) => `<li class="${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '•'} ${r.label}</li>`).join('');
  const storeCards = stores.map((s, i) => {
    const money = s.infiniteMoney ? '∞' : fmtMoney(Math.round(s.money || 0));
    const here = i === currentIdx;
    const style = restaurantStyle(s.style);
    return `<button type="button" class="store-card${here ? ' current' : ''}" data-store="${i}">
      <div class="sc-head">
        <span class="sc-ico">${i === 0 ? '🏠' : '🏷️'}</span>
        <span class="sc-name">${escapeText(s.label)}</span>
        ${here ? '<span class="sc-badge">Aqui</span>' : ''}
      </div>
      <div class="sc-stats"><span>Dia ${s.day}</span><span>${money}</span><span>${(s.reputation || 0).toFixed(1)}★</span></div>
      <div class="sc-sub">${i === 0 ? 'Loja principal' : 'Franquia'} · ${style.icon} ${style.name} · Expansão ${s.expansion}/${EXPANSIONS.length} · ${s.staff.length} func.</div>
      <div class="sc-visit">${here ? 'Você está aqui' : 'Visitar loja →'}</div>
    </button>`;
  }).join('');
  const perkCards = FRANCHISE.perks.map((perk) => {
    const level = franchisePerkLevel(perk.id);
    const max = level >= perk.max;
    const cost = franchisePerkCost(perk);
    const poor = state.francos < cost;
    const pips = Array.from({ length: perk.max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('');
    return cardHTML({
      icon: perk.icon, name: perk.name,
      sub: perk.effectText(level),
      desc: perk.desc,
      price: max ? 'Máximo' : '₣' + cost,
      button: max ? 'Nível máx.' : (poor ? 'Sem francos' : 'Comprar'),
      disabled: max || poor,
      extra: `<div class="lvl-pips">${pips}</div>`,
      data: `data-perk="${perk.id}"`
    });
  }).join('');
  const branchStyle = restaurantStyle(state.franchiseStyle);
  const branchStyleCards = RESTAURANT_STYLES.map((style) => `
    <button type="button" class="style-card${style.id === branchStyle.id ? ' active' : ''}" data-franchise-style="${style.id}">
      <span class="sc-style-ico">${style.icon}</span>
      <b>${style.short}</b>
      <span>${style.tagline}</span>
    </button>`).join('');
  const confirmHtml = state.franchiseConfirm
    ? `<div class="fo-confirm">
        <div class="fo-confirm-title">Escolha o estilo da Filial ${stores.length}</div>
        <div class="fo-confirm-sub">O novo salão nasce com a cozinha típica deste estilo. A loja atual continua disponível na rede.</div>
        <div class="style-pick fo-style-pick" role="group" aria-label="Estilo da nova filial">${branchStyleCards}</div>
        <div class="fo-confirm-actions">
          <button type="button" class="fo-cancel" data-franchise="cancel">Cancelar</button>
          <button type="button" class="fo-danger" data-franchise="confirm">Sim, abrir Filial ${stores.length}</button>
        </div>
      </div>`
    : `<button type="button" class="fo-btn" data-franchise="open" ${ready ? '' : 'disabled'}>
        ${ready ? 'Abrir nova filial' : 'Requisitos pendentes'}
      </button>`;
  return `
    <div class="franchise-hero">
      <div class="fh-badge">🏷️</div>
      <div class="fh-main">
        <div class="fh-kicker">Rede de franquias</div>
        <div class="fh-title">${escapeText(state.storeLabel)} · loja ${currentIdx + 1} de ${stores.length}</div>
        <div class="fh-sub">${state.franchises} ${state.franchises === 1 ? 'filial' : 'filiais'} na rede · <b>₣${state.francos}</b> disponíveis</div>
      </div>
    </div>
    <div class="franchise-section-title">Estilo desta unidade</div>
    <p class="manage-section-note">${restaurantStyle(state.style).icon} <b>${restaurantStyle(state.style).name}</b> · o estilo é definido ao abrir a unidade e fica fixo durante o jogo. Para servir outra cozinha típica, abra uma nova filial e escolha o estilo dela.</p>
    <div class="franchise-section-title">Sua rede de lojas</div>
    <div class="store-list">${storeCards}</div>
    <div class="franchise-section-title">Vantagens permanentes</div>
    <div class="manage-grid">${perkCards}</div>
    <div class="franchise-open${ready ? ' ready' : ''}">
      <div class="fo-head">
        <div class="fo-ico">🏷️</div>
        <div class="fo-main">
          <div class="fo-title">Abrir a Filial ${stores.length}</div>
          <div class="fo-sub">Uma loja nova, independente, com a mesma estrutura inicial.</div>
        </div>
      </div>
      <ul class="fo-reqs">${reqHtml}</ul>
      <div class="fo-bonus">
        <div><span>Bônus de inauguração</span><b>₣${signing}</b></div>
        <div><span>Câmbio do caixa desta loja</span><b>₣${exchangeGain}</b></div>
        <div class="fo-total"><span>Total ao abrir</span><b>₣${signing + exchangeGain}</b></div>
      </div>
      <div class="fo-warn">A nova filial começa do zero. O caixa desta loja é convertido em francos; móveis, equipe e expansões daqui continuam salvos na rede.</div>
      ${confirmHtml}
    </div>`;
}
function refreshExpansionGeometry() {
  for (const g of expansionGroups) {
    world.remove(g);
    disposeExpansionGroup(g);
  }
  expansionGroups.length = 0;
  for (let stage = 1; stage <= state.expansion; stage++) {
    // Stage 1's south railing only opens once the terrace exists.
    const g = buildExpansionStage(stage, world, { verandaGap: state.expansion >= 3 });
    if (g) expansionGroups.push(g);
  }
  applyHaloVisibility();
  markShadowsDirty();
}
function updateCameraForExpansion(instant = false) {
  // East wings pull the focus right; the noble hall (4) and the plaza (5)
  // recentre the view and add distance so both sides stay visible.
  const eastWings = Math.min(state.expansion, 3);
  CAM_VIEW.x = state.expansion >= 4 ? 0 : (eastWings ? 2.2 + (eastWings - 1) * 0.7 : 0);
  CAM_VIEW.z = 3.6 - state.kitchen * 1.7 + (state.expansion >= 5 ? 2.4 : 0);
  CAM_VIEW.dist = 45 + state.expansion * 6 + state.kitchen * 5.5;
  resetCameraView(instant);
}
function buyExpansion(stage) {
  const exp = EXPANSION_BY_ID[stage];
  const gate = canExpand(stage);
  if (!exp) return;
  if (!gate.ok) {
    sfx.error();
    toast(gate.reason, 'bad', '🔒');
    return;
  }
  spendMoney(exp.cost);
  state.stats.spent += exp.cost;
  state.dayStats.spent += exp.cost;
  state.expansion = stage;
  syncKitchenEnvironment();
  refreshExpansionGeometry();
  rebuildNav();
  validationCache.clear();
  if (state.buildMode) refreshBuildMarkers();
  updateCameraForExpansion(false);
  sfx.hire();
  sfx.build();
  toast(exp.name + ' inaugurada! ' + exp.unlocks.join(' · '), 'good', exp.icon);
  updateHUD(true);
  renderManageBody();
  writeSave();
}

/* ---------------- UNIFORMS / TEST TOOLS ---------------- */
function renderUniformsContent() {
  const current = UNIFORM_BY_ID[state.uniform];
  const cards = UNIFORMS.map((u) => {
    const owned = state.uniforms.includes(u.id);
    const equipped = state.uniform === u.id;
    const poor = !owned && !hasFunds(u.cost);
    const swatches = `<div class="uniform-swatches">
      <i style="background:${u.shirt}" title="Camisa"></i>
      <i style="background:${u.apron}" title="Avental"></i>
      <i style="background:${u.pants}" title="Calça"></i>
    </div>`;
    return cardHTML({
      icon: u.icon, name: u.name,
      sub: equipped ? 'Equipado agora' : (owned ? 'Comprado' : 'Uniforme da equipe'),
      desc: u.desc,
      price: owned ? 'Comprado' : fmtMoney(u.cost),
      button: equipped ? 'Equipado' : (owned ? 'Equipar' : (poor ? 'Sem caixa' : 'Comprar')),
      disabled: !owned && poor,
      selected: equipped,
      extra: swatches,
      data: `data-uniform="${u.id}"`
    });
  }).join('');
  const resetBtn = state.uniform !== 'default'
    ? '<button type="button" class="uniform-reset" data-uniform="default">↩ Voltar ao uniforme padrão</button>'
    : '';
  return `<p class="manage-section-note">Personalize o visual do chef e de toda a equipe. O uniforme equipado vale para o salão inteiro e fica salvo. ${current ? 'Equipado: <b>' + current.name + '</b>.' : 'Uniforme padrão equipado.'}</p>
    <div class="manage-grid">${cards}</div>
    ${resetBtn}
    <div class="test-tools">
      <div class="test-tools-title">Ferramentas de teste</div>
      <div class="test-tool${state.infiniteMoney ? ' on' : ''}">
        <div class="tt-main">
          <div class="tt-title">🧪 Dinheiro infinito</div>
          <div class="tt-desc">Modo de teste: compras, melhorias e salários não descontam do caixa. O progresso continua sendo salvo normalmente.</div>
        </div>
        <button type="button" class="switch${state.infiniteMoney ? ' on' : ''}" data-test-money role="switch" aria-checked="${state.infiniteMoney}" title="Ativar ou desativar dinheiro infinito"><i></i></button>
      </div>
    </div>`;
}

function selectUniform(id) {
  if (id === 'default') {
    state.uniform = 'default';
    setActiveUniform(state.uniform);
    applyUniformToAll();
    sfx.click();
    toast('Uniforme padrão equipado.', 'gold', '👕');
    updateHUD(true);
    renderManageBody();
    writeSave();
    return;
  }
  const u = UNIFORM_BY_ID[id];
  if (!u) return;
  const owned = state.uniforms.includes(id);
  if (!owned) {
    if (!hasFunds(u.cost)) { sfx.error(); toast('Dinheiro insuficiente para este uniforme.', 'bad', '💸'); return; }
    spendMoney(u.cost);
    state.stats.spent += u.cost;
    state.dayStats.spent += u.cost;
    state.uniforms.push(id);
    sfx.hire();
    toast('Uniforme ' + u.name + ' comprado e equipado!', 'good', u.icon);
  } else {
    sfx.click();
    toast('Uniforme ' + u.name + ' equipado.', 'gold', u.icon);
  }
  state.uniform = id;
  setActiveUniform(state.uniform);
  applyUniformToAll();
  updateHUD(true);
  renderManageBody();
  writeSave();
}

function toggleInfiniteMoney() {
  state.infiniteMoney = !state.infiniteMoney;
  sfx.click();
  toast(state.infiniteMoney
    ? 'Dinheiro infinito ativado para testes.'
    : 'Dinheiro infinito desativado.', state.infiniteMoney ? 'good' : 'gold', '🧪');
  updateHUD(true);
  renderManageBody();
  writeSave();
}

/* ---------------- MANAGE MODAL ---------------- */
function renderManageBody() {
  const validManageTabs = new Set(['build', 'menu', 'internet', 'upgrades', 'team', 'uniforms', 'expand', 'franchise', 'exchange', 'achievements']);
  if (!validManageTabs.has(state.manageTab)) state.manageTab = 'build';

  const body = $('#manageBody');
  if (!body || $('#manageModal').classList.contains('hidden')) return;
  $$('.manage-tab').forEach((b) => b.classList.toggle('active', b.dataset.mtab === state.manageTab));
  if (state.manageTab === 'build') body.innerHTML = renderBuildContent();
  else if (state.manageTab === 'menu') body.innerHTML = renderMenuContent();
  else if (state.manageTab === 'internet') {
    body.innerHTML = renderInternetContent();
    const search = $('#recipeWebSearch');
    if (search) search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      $$('.recipe-web-card').forEach((card) => {
        const matches = !query || String(card.dataset.searchText || '').includes(query);
        card.style.display = matches ? '' : 'none';
        if (matches) visible++;
      });
      const empty = $('#recipeWebEmpty');
      if (empty) empty.style.display = visible ? 'none' : '';
    });
  }
  else if (state.manageTab === 'upgrades') body.innerHTML = renderUpgradesContent();
  else if (state.manageTab === 'uniforms') body.innerHTML = renderUniformsContent();
  else if (state.manageTab === 'expand') body.innerHTML = renderExpansionContent();
  else if (state.manageTab === 'exchange') {
    body.innerHTML = renderExchangeContent();
    const amountInput = $('#branchTransferAmount');
    const targetSelect = $('#branchTransferTarget');
    const preview = $('#branchTransferPreview');
    const sendButton = body.querySelector('[data-transfer-to-branch]');
    const maxButton = body.querySelector('[data-transfer-max]');
    const updateTransferPreview = () => {
      if (!preview || !sendButton) return;
      const stores = ensureStoreSnapshots();
      const source = stores[0];
      const available = source?.infiniteMoney ? Infinity : Math.max(0, Math.floor(Number(source?.money) || 0));
      const hasBranches = stores.length > 1;
      const en = state.language === 'en';
      if (!hasBranches) {
        preview.textContent = en
          ? 'Open a branch in the Franchise tab to enable the conversion.'
          : 'Abra uma filial na aba Franquia para liberar a conversão.';
        preview.classList.remove('ok');
        preview.classList.add('bad');
        sendButton.disabled = true;
        return;
      }
      const raw = amountInput ? amountInput.value.trim() : '';
      const amount = Math.floor(Number(raw));
      const received = Number.isFinite(amount) && amount > 0 ? Math.floor(amount * 0.75) : 0;
      const target = Number(targetSelect?.value);
      const validTarget = Number.isInteger(target) && target > 0 && target < stores.length;
      const enough = available === Infinity || amount <= available;
      const valid = Number.isFinite(amount) && amount > 0 && received > 0 && enough && validTarget;
      let message;
      if (!raw) {
        message = en
          ? 'Fee: 25% · the branch receives 75% of the amount.'
          : 'Taxa de 25% · a filial recebe 75% do valor.';
      } else if (!Number.isFinite(amount) || amount <= 0) {
        message = en ? 'Enter an amount greater than zero.' : 'Digite um valor maior que zero.';
      } else if (!enough) {
        message = en
          ? `Not enough cash at the main store. Available: ${fmtMoney(available)}.`
          : `Caixa insuficiente na matriz. Disponível: ${fmtMoney(available)}.`;
      } else if (received <= 0) {
        message = en ? 'The minimum amount after the fee is $1.' : 'O valor mínimo após a taxa é de $1.';
      } else if (!validTarget) {
        message = en ? 'Choose a valid branch.' : 'Escolha uma filial válida.';
      } else {
        const after = available === Infinity ? '∞' : fmtMoney(available - amount);
        message = en
          ? `Fee: ${fmtMoney(amount - received)} (25%) · ${fmtMoney(received)} arrives at the branch · main store keeps ${after}.`
          : `Taxa: ${fmtMoney(amount - received)} (25%) · ${fmtMoney(received)} chegam à filial · matriz fica com ${after}.`;
      }
      preview.textContent = message;
      preview.classList.toggle('ok', valid);
      preview.classList.toggle('bad', !valid && raw !== '');
      sendButton.disabled = !valid;
    };
    amountInput?.addEventListener('input', updateTransferPreview);
    targetSelect?.addEventListener('change', updateTransferPreview);
    maxButton?.addEventListener('click', () => {
      if (!amountInput) return;
      const source = ensureStoreSnapshots()[0];
      const available = source?.infiniteMoney ? Infinity : Math.max(0, Math.floor(Number(source?.money) || 0));
      if (!Number.isFinite(available)) return;
      amountInput.value = String(available);
      updateTransferPreview();
    });
    updateTransferPreview();
  }
  else if (state.manageTab === 'franchise') body.innerHTML = renderFranchiseContent();
  else if (state.manageTab === 'achievements') body.innerHTML = renderAchievementsContent();
  else if (state.manageTab === 'team') body.innerHTML = renderTeamContent();
  else body.innerHTML = renderTeamContent();
}
function switchManageTab(tab) {
  recordBugAction('manage_tab', { tab });
  state.manageTab = tab;
  renderManageBody();
  sfx.click();
}
let manageWasRunning = false;
function openManage(tab) {
  recordBugAction('open_manage', { tab: tab || state.manageTab });
  if (tab) state.manageTab = tab;
  if (state.buildMode) exitBuildMode();
  if (state.editMode) exitEditMode();
  $('#manageModal').classList.remove('hidden');
  if (state.started && !state.paused && !state.summaryOpen) {
    manageWasRunning = true;
    setSpeed(0);
  } else {
    manageWasRunning = false;
  }
  renderManageBody();
  sfx.click();
}
function closeManage() {
  recordBugAction('close_manage', { tab: state.manageTab });
  $('#manageModal').classList.add('hidden');
  if (manageWasRunning) {
    manageWasRunning = false;
    if (state.started && !state.summaryOpen) setSpeed(1);
  }
  if (editAddMenuOpen) {
    editAddMenuOpen = false;
    returnToEditAfterBuild = false;
    enterEditMode();
  }
}
function renderAllPanels() {
  renderManageBody();
}

function buyUpgrade(key) {
  const up = UPGRADES[key];
  const lvl = state.upgrades[key];
  if (lvl >= up.max) { toast('Esta melhoria já está no nível máximo.', 'gold', '⭐'); return; }
  const cost = upgradeCost(key);
  if (!hasFunds(cost)) { sfx.error(); toast('Dinheiro insuficiente para esta melhoria.', 'bad', '💸'); return; }
  spendMoney(cost);
  state.upgrades[key]++;
  state.stats.spent += cost;
  state.dayStats.spent += cost;
  sfx.hire();
  toast(up.name + ' melhorado para o nível ' + state.upgrades[key] + '!', 'good', up.icon);
  updateHUD(true);
  renderManageBody();
  writeSave();
}

function setSpeed(speed) {
  state.speed = speed;
  state.paused = speed === 0;
  $$('.speed-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.speed) === speed));
  $('#pauseChip').classList.toggle('show', state.started && state.paused && !state.summaryOpen);
  hudCache.speed = speed;
  if (speed > 0 && state.started) sfx.click();
  syncMusic();
}
function togglePause() {
  if (!state.started || state.summaryOpen) return;
  setSpeed(state.paused ? 1 : 0);
}
function toggleSound() {
  state.muted = !state.muted;
  sfx.muted = state.muted;
  music.setMuted(state.muted);
  if (!state.muted) { sfx.ensure(); sfx.click(); syncMusic({ force: true }); }
  else music.pause();
  updateHUD(true);
  syncSettingsUI();
  saveSettings();
  writeSave();
}

/* ---------------- MUSIC DIRECTOR ---------------- */
// One track scores the start screen and every pause screen; the other ten
// rotate during service so a long shift never repeats the same loop back to
// back. The audio engine generates everything at runtime, so the PWA keeps
// working offline without shipping media files.
const MUSIC_MENU_TRACK = 'menu';
const MUSIC_GAME_TRACKS = MUSIC_TRACKS.filter((track) => track.mode === 'game').map((track) => track.id);
const MUSIC_GAME_LOOPS = 3;
let musicScene = null;
let musicGameIndex = -1;

function desiredMusicScene() {
  if (!state.started) return 'menu';
  if (state.paused || state.summaryOpen) return 'menu';
  return 'game';
}
function playNextGameTrack() {
  if (!MUSIC_GAME_TRACKS.length) return;
  musicGameIndex = (musicGameIndex + 1) % MUSIC_GAME_TRACKS.length;
  music.play(MUSIC_GAME_TRACKS[musicGameIndex]);
}
function setMusicScene(scene, { force = false } = {}) {
  if (!force && musicScene === scene) return;
  musicScene = scene;
  if (scene === 'menu') {
    music.play(MUSIC_MENU_TRACK);
    return;
  }
  if (music.current && MUSIC_GAME_TRACKS.includes(music.current.id)) return;
  playNextGameTrack();
}
function selectedMusicTrack() {
  return state.musicTrack && state.musicTrack !== 'auto' && MUSIC_TRACK_IDS.has(state.musicTrack)
    ? state.musicTrack
    : null;
}
function syncMusic({ force = false } = {}) {
  if (state.muted) { music.pause(); return; }
  // A pick made in Settings wins over the automatic scene/rotation logic.
  const fixed = selectedMusicTrack();
  if (fixed) {
    musicScene = 'fixed';
    music.play(fixed);
    return;
  }
  setMusicScene(desiredMusicScene(), { force });
}
function updateMusicRotation() {
  if (musicScene !== 'game' || state.muted || state.paused || state.summaryOpen) return;
  const loop = music.loopDuration();
  if (loop > 0 && music.elapsed() >= loop * MUSIC_GAME_LOOPS) playNextGameTrack();
}
let installPromptEvent = null;

function isAppInstalled() {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
  return Boolean(standalone || navigator.standalone);
}

function syncInstallUI(noteOverride = '') {
  const button = $('#installAppBtn');
  const note = $('#installAppNote');
  if (!button || !note) return;

  if (isAppInstalled()) {
    button.hidden = true;
    note.textContent = 'O Mini Restaurante 3D já está instalado neste dispositivo.';
    return;
  }

  button.hidden = false;
  note.textContent = noteOverride || (installPromptEvent
    ? 'Seu navegador permite instalar. Toque em “Instalar app” para adicionar o jogo à tela inicial.'
    : 'No Android, se a instalação não iniciar, abra o menu do navegador (⋮) e escolha “Instalar app” ou “Adicionar à tela inicial”.');
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPromptEvent = event;
  syncInstallUI();
});
window.addEventListener('appinstalled', () => {
  installPromptEvent = null;
  syncInstallUI();
});

async function installAppFromSettings() {
  if (!installPromptEvent) {
    syncInstallUI('A instalação direta não está disponível agora. No Android, abra o menu do navegador (⋮) e toque em “Instalar app” ou “Adicionar à tela inicial”.');
    return;
  }

  const promptEvent = installPromptEvent;
  installPromptEvent = null;
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    syncInstallUI(choice?.outcome === 'accepted'
      ? 'Instalação iniciada. Siga a confirmação exibida pelo navegador.'
      : 'Instalação cancelada. Você ainda pode instalar pelo menu do navegador (⋮).');
  } catch (error) {
    console.warn('Não foi possível abrir o prompt de instalação:', error);
    syncInstallUI('Não foi possível abrir a instalação agora. Use o menu do navegador (⋮) e escolha “Instalar app” ou “Adicionar à tela inicial”.');
  }
}

function syncLanguageUI() {
  $$('.lang-option').forEach((btn) => {
    const active = btn.dataset.lang === state.language;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-checked', String(active));
  });
}
function applyLanguage(language, { persist = true } = {}) {
  state.language = LANGUAGES.some((l) => l.id === language) ? language : DEFAULT_LANGUAGE;
  setLanguage(state.language);
  if (persist) saveSettings();
  syncSettingsUI();
  updateHUD(true);
  updateStartInfo();
  renderManageBody();
  // Sign, menu board and chalkboard are painted on canvases, outside the DOM
  // translator, so they are repainted whenever the language changes.
  drawSign(state.restaurantName, state.style);
  drawMenuBoard(state.style);
  redrawChalk();
  if (!$('#dayModal').classList.contains('hidden')) renderDayReviews();
  if (!$('#manageModal').classList.contains('hidden')) renderManageBody();
}
function musicOptionLabel(track) {
  const en = state.language === 'en';
  if (track.id === 'auto') {
    return {
      name: en ? 'Automatic' : 'Automático',
      meta: en ? 'Menu + rotation' : 'Menu + rotação'
    };
  }
  return {
    name: track.name,
    meta: track.mode === 'menu'
      ? (en ? 'Menu and pause' : 'Menu e pausa')
      : (en ? 'Service' : 'Expediente')
  };
}
function renderMusicPicker() {
  const host = $('#musicPicker');
  if (!host) return;
  if (host.dataset.lang !== state.language) {
    const entries = [{ id: 'auto' }, ...MUSIC_TRACKS];
    host.innerHTML = entries.map((track) => {
      const label = musicOptionLabel(track);
      return `<button type="button" class="music-option" data-music="${track.id}" data-no-i18n aria-pressed="false">
        <b>${escapeText(label.name)}</b><span>${escapeText(label.meta)}</span>
      </button>`;
    }).join('');
    host.dataset.lang = state.language;
  }
  const selected = state.musicTrack || 'auto';
  $$('#musicPicker [data-music]').forEach((btn) => {
    const active = btn.dataset.music === selected;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const now = $('#musicNow');
  if (now) {
    const fixed = selectedMusicTrack();
    const track = fixed ? MUSIC_TRACKS.find((t) => t.id === fixed) : null;
    const en = state.language === 'en';
    now.textContent = track
      ? (en ? `Selected: ${track.name}.` : `Selecionada: ${track.name}.`)
      : (en
        ? 'Automatic: menu music on pause and rotation during service.'
        : 'Automático: menu na pausa e rotação no expediente.');
  }
}
function selectMusicTrack(trackId) {
  const next = normalizeMusicTrack(trackId);
  sfx.ensure();
  if (next === state.musicTrack) { sfx.click(); return; }
  state.musicTrack = next;
  saveSettings();
  syncMusic({ force: true });
  syncSettingsUI();
  sfx.click();
}
function syncSettingsUI() {
  const toggle = $('#settingsSoundToggle');
  if (toggle) {
    toggle.classList.toggle('on', !state.muted);
    toggle.setAttribute('aria-checked', String(!state.muted));
  }
  $$('.quality-option').forEach((btn) => {
    const active = btn.dataset.quality === state.quality;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  $$('[data-wait]').forEach((btn) => {
    const wait = Number(btn.dataset.wait);
    const active = wait === state.customerWaitMinutes;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  const waitDesc = $('#customerWaitDesc');
  if (waitDesc) {
    waitDesc.textContent = state.language === 'en'
      ? `Default patience: ${state.customerWaitMinutes} minute${state.customerWaitMinutes === 1 ? '' : 's'}.`
      : `Paciência padrão: ${state.customerWaitMinutes} minuto${state.customerWaitMinutes === 1 ? '' : 's'}.`;
  }
  syncLanguageUI();
  renderMusicPicker();
  const desc = $('#qualityDesc');
  if (desc) {
    desc.textContent = state.language === 'en'
      ? (state.quality === 'performance'
        ? 'Maximum fluidity: adaptive resolution, no shadows, reflections or extra lights.'
        : 'Balanced visual: adaptive resolution, soft shadows, reflections and vivid colors.')
      : (state.quality === 'performance'
        ? 'Máxima fluidez: resolução adaptativa, sem sombras, reflexos ou luzes extras.'
        : 'Visual equilibrado: resolução adaptativa, sombras suaves, reflexos e cores vivas.');
  }
  const bugStatus = $('#bugReportStatus');
  if (bugStatus) {
    bugStatus.textContent = state.language === 'en'
      ? 'Includes the full game state, recent player actions, day, reputation, orders, machines and staff.'
      : 'Inclui estado completo do jogo, últimas ações do jogador, dia, reputação, pedidos, máquinas e equipe.';
  }
}
function openSettings() {
  syncSettingsUI();
  syncCloudUI();
  $('#settingsModal').classList.remove('hidden');
}
function closeSettings() {
  $('#settingsModal').classList.add('hidden');
}

function bugReportText() {
  const en = state.language === 'en';
  const waitingOrders = runtime.orders.filter((o) => o.status === 'waiting');
  const cookingOrders = runtime.orders.filter((o) => o.status === 'cooking');
  const readyOrders = runtime.orders.filter((o) => o.status === 'ready');
  const lateOrders = runtime.orders.filter((o) => {
    if (!['waiting', 'cooking', 'ready'].includes(o.status)) return false;
    const customer = customerById(o.customerId);
    return customer && customer.maxPatience > 0 && customer.patience / customer.maxPatience < 0.35;
  });
  const occupied = state.furniture.filter((f) => isStationType(f.type) && (f.cook || f.ready));
  const idleStaff = runtime.staff.filter((s) => s.taskLabel === 'Ocioso' || s.taskLabel === 'Idle' || s.task === null).map((s) => s.name);
  const topPaid = Object.entries(runtime.dishSales || {}).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([id, count]) => `${DISH_BY_ID[id]?.name || id}:${count}`).join(', ') || 'none';
  const pendingCounts = {};
  for (const o of runtime.orders) {
    if (['waiting', 'cooking', 'ready'].includes(o.status)) pendingCounts[o.dishId] = (pendingCounts[o.dishId] || 0) + 1;
  }
  const topPending = Object.entries(pendingCounts).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([id, count]) => `${DISH_BY_ID[id]?.name || id}:${count}`).join(', ') || 'none';
  const bottlenecks = [];
  if (waitingOrders.length && !state.furniture.some((f) => isStationType(f.type) && !f.cook && !f.ready)) bottlenecks.push(en ? 'all machines busy' : 'todas as máquinas ocupadas');
  if (runtime.orders.some((o) => o.status === 'ready')) bottlenecks.push(en ? 'ready orders awaiting delivery' : 'pratos prontos aguardando entrega');
  if (waitingOrders.length && idleStaff.length === 0) bottlenecks.push(en ? 'waiting but no idle staff available' : 'pedidos pendentes sem equipe ociosa');
  const routeSamples = runtime.staff.map((staff) => {
    const step = staff.task?.step;
    const target = step?.target;
    if (!target) return null;
    const point = typeof target === 'function' ? target(staff) : target;
    if (!point) return null;
    const path = findPath(staff.x, staff.z, point.x, point.z, step.mode || 'staff');
    return `${staff.name}:${staff.taskLabel || 'task'}=${path.length ? 'reachable' : 'blocked'}`;
  }).filter(Boolean).slice(0, 8).join(', ');
  const redactBugState = (value) => {
    if (Array.isArray(value)) return value.map(redactBugState);
    if (!value || typeof value !== 'object') return value;
    const blocked = new Set([
      'cloudCode', 'code', 'syncCode', 'email', 'password', 'token', 'secret', 'remoteCode',
      'restaurantName', 'playerName', 'ownerName', 'customerName', 'staffName', 'name', 'address', 'phone'
    ]);
    const clone = {};
    for (const [key, item] of Object.entries(value)) {
      clone[key] = blocked.has(key) ? '[redacted]' : redactBugState(item);
    }
    return clone;
  };

  let fullStateText = '';
  try {
    fullStateText = JSON.stringify(redactBugState({
      state,
      runtime: {
        orders: runtime.orders,
        customers: runtime.customers,
        staff: runtime.staff,
        dishSales: runtime.dishSales,
        elapsed: runtime.elapsed,
        player: runtime.player ? {
          x: runtime.player.x,
          z: runtime.player.z,
          task: runtime.player.task,
          taskLabel: runtime.player.taskLabel
        } : null
      },
      browser: {
        ua: navigator.userAgent,
        width: innerWidth,
        height: innerHeight,
        pixelRatio: window.devicePixelRatio || 1,
        manageModalHidden: $('#manageModal')?.classList.contains('hidden') ?? null,
        manageTab: state.manageTab,
        internetSearch: $('#recipeWebSearch')?.value || ''
      }
    }), null, 2);
  } catch (e) {
    fullStateText = '{"serialization_error":"' + String(e).replace(/[^a-zA-Z0-9 _.:-]/g, '') + '"}';
  }

  const label = en;
  return [
    label ? 'Mini Restaurante 3D - safe bug report' : 'Mini Restaurante 3D - relatório seguro de bug',
    `Language: ${state.language}`,
    `App version: ${APP_VERSION}`,
    `Save version: ${SAVE_VERSION}`,
    `Day: ${state.day}`,
    `Reputation: ${state.reputation.toFixed(2)}`,
    `Wait preference: ${state.customerWaitMinutes}m`,
    `${en ? 'Late orders' : 'Pedidos atrasados'}: ${lateOrders.length}/${waitingOrders.length + cookingOrders.length + readyOrders.length}`,
    `${en ? 'Occupied machines' : 'Máquinas ocupadas'}: ${occupied.map((f) => `${MACHINES[f.type]?.name || f.type}:${f.ready ? 'ready' : 'busy'}`).join(', ') || 'none'}`,
    `${en ? 'Idle staff' : 'Equipe ociosa'}: ${idleStaff.join(', ') || 'none'}`,
    `${en ? 'Top paid dishes' : 'Pratos mais vendidos pagos'}: ${topPaid}`,
    `${en ? 'Pending dishes' : 'Pratos pendentes'}: ${topPending}`,
    `${en ? 'Kitchen bottlenecks' : 'Gargalos da cozinha'}: ${bottlenecks.join(', ') || 'none'}`,
    `${en ? 'Real task navigation' : 'Navegação das tarefas reais'}: ${routeSamples || 'no active staff target'}`,
    '',
    `${en ? 'Recent player actions (oldest to newest)' : 'Últimas ações do jogador (mais antigas para mais recentes)'}:\n${JSON.stringify(bugActionTrace, null, 2) || '[]'}`,
    '',
    `${en ? 'Full game state snapshot (sensitive fields redacted)' : 'Estado completo do jogo (campos sensíveis mascarados)'}:\n${fullStateText}`,
    '',
    `${en ? 'Reported at' : 'Gerado em'}: ${new Date().toISOString()}`
  ].join('\n');
}

async function copyBugReport() {
  const text = bugReportText();
  const status = $('#bugReportStatus');
  const fallback = $('#bugReportFallback');
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch (e) { /* try legacy copy below */ }
  if (!copied) {
    const input = document.createElement('textarea');
    input.value = text;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    try { copied = document.execCommand('copy') === true; } catch (e) { copied = false; }
    input.remove();
  }
  if (copied) {
    if (fallback) { fallback.value = text; fallback.hidden = true; }
    if (status) status.textContent = state.language === 'en'
      ? 'Safe bug report copied.'
      : 'Relatório seguro copiado.';
    toast(state.language === 'en' ? 'Bug report copied.' : 'Relatório copiado.', 'good', '🩺');
  } else {
    if (fallback) {
      fallback.value = text;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
    }
    if (status) status.textContent = state.language === 'en'
      ? 'Automatic copy failed. Copy the report from the box below.'
      : 'Falha na cópia automática. Copie o relatório da caixa abaixo.';
    toast(state.language === 'en' ? 'Copy manually.' : 'Copie manualmente.', 'bad', '🩺');
  }
}

/* ---------------- CLOUD SAVE UI ---------------- */
let cloudDisconnectArmed = 0;
function cloudStatusText(cloud) {
  switch (cloud.status) {
    case 'disabled': return 'Nuvem não configurada';
    case 'idle': return 'Sincronização desativada';
    case 'connected': return cloud.hasRemote ? 'Sincronizado' : 'Código ativo';
    case 'syncing': return 'Sincronizando…';
    case 'conflict': return 'A nuvem tem um save mais novo';
    case 'error': return cloud.error || 'Falha na sincronização';
    default: return 'Sincronização desativada';
  }
}
function syncCloudUI(cloud = getCloudState()) {
  const status = $('#cloudStatus');
  if (!status) return;
  const desc = $('#cloudDesc');
  const note = $('#cloudNote');
  const createBtn = $('#cloudCreateBtn');
  const syncBtn = $('#cloudSyncBtn');
  const pullBtn = $('#cloudPullBtn');
  const disconnectBtn = $('#cloudDisconnectBtn');
  const dot = $('#cloudDot');
  const autoToggle = $('#cloudAutoToggle');
  const codeRow = $('#cloudCodeRow');
  const codeLabel = $('#cloudCode');
  const joinRow = $('#cloudJoin');
  const joinInput = $('#cloudCodeInput');
  const hasCode = !!cloud.code;
  const busy = cloud.status === 'syncing';
  status.textContent = cloudStatusText(cloud);
  status.dataset.tone = cloud.status;
  if (dot) dot.dataset.tone = cloud.status;
  if (codeRow) codeRow.hidden = !hasCode;
  if (codeLabel) codeLabel.textContent = hasCode ? formatSyncCode(cloud.code) : '';
  if (createBtn) {
    createBtn.hidden = !cloud.configured || hasCode;
    createBtn.disabled = !cloud.configured;
    createBtn.textContent = 'Criar código e ativar';
  }
  if (syncBtn) {
    syncBtn.hidden = !hasCode;
    syncBtn.disabled = busy;
    syncBtn.textContent = cloud.status === 'conflict' ? 'Manter o local' : 'Enviar agora';
  }
  if (pullBtn) {
    pullBtn.hidden = !hasCode;
    pullBtn.disabled = busy;
    pullBtn.textContent = cloud.status === 'conflict' ? 'Usar o da nuvem' : 'Baixar da nuvem';
  }
  if (disconnectBtn) {
    disconnectBtn.hidden = !hasCode;
    disconnectBtn.textContent = cloudDisconnectArmed > Date.now() ? 'Confirmar?' : 'Desativar';
  }
  if (autoToggle) autoToggle.checked = !!cloud.auto;
  if (joinRow) joinRow.hidden = !cloud.configured;
  if (joinInput) {
    joinInput.disabled = !cloud.configured || busy;
    joinInput.placeholder = hasCode
      ? 'Trocar para outro código…'
      : 'Cole um código de sincronização';
  }
  if (desc) {
    desc.textContent = cloud.configured
      ? 'Continue em outro dispositivo com o mesmo código.'
      : 'Configure o Supabase em js/config.js para ativar.';
  }
  if (note) {
    if (!cloud.configured) {
      note.textContent = 'Passo a passo em CLOUD_SAVE.md. Sem configurar, o jogo salva só neste navegador.';
    } else if (cloud.status === 'conflict') {
      note.textContent = 'Escolha qual progresso manter. A outra cópia será substituída.';
    } else if (cloud.status === 'error' && cloud.error) {
      note.textContent = cloud.error;
    } else if (hasCode && cloud.lastSync) {
      const time = new Date(cloud.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      note.textContent = `Última sincronização: ${time}. Guarde o código: ele é a chave do seu save.`;
    } else if (hasCode) {
      note.textContent = 'Guarde o código. Use-o em outro dispositivo para continuar de onde parou.';
    } else {
      note.textContent = 'Crie um código para ativar a nuvem ou use um código que você já tenha.';
    }
  }
}

// Compare the local and cloud copies after a code is created or entered.
async function reconcileCloud() {
  const slot = activeSaveSlot;
  if (cloudDeletePending(slot)) {
    const removed = await deleteCloudSave({ slot }).catch(() => false);
    if (removed) clearCloudDeletePending(slot);
    else throw new Error('Não foi possível apagar o save antigo da nuvem.');
  }
  if (activeSaveSlot !== slot) return;
  const remote = await pullCloudSave({ slot });
  if (activeSaveSlot !== slot) return;
  const local = readSave(slot);
  if (!local) {
    if (remote && adoptCloudSave(remote, slot)) {
      toast('Progresso carregado da nuvem.', 'good', '☁️');
    } else {
      toast('Código ativado. Nenhum save na nuvem ainda.', 'gold', '☁️');
    }
  } else if (remote && (Number(remote.savedAt) || 0) > (Number(local.savedAt) || 0)) {
    setPendingRemote(remote, slot);
    toast('A nuvem tem um save mais novo. Escolha qual manter.', 'gold', '☁️');
  } else {
    const sent = await pushCloudSave({ slot });
    toast(
      sent ? 'Save enviado para a nuvem.' : 'A nuvem tem um save mais novo. Escolha qual manter.',
      sent ? 'good' : 'gold',
      '☁️'
    );
  }
}

// On boot, compare the local slot with the cloud copy so a player who moved to
// another device sees the newest progress on the "Continuar" button. Failures
// are silent: the local save must keep working offline.
async function refreshCloudOnBoot(slot = activeSaveSlot) {
  slot = normalizeSaveSlot(slot);
  const cloud = getCloudState();
  if (!cloud.configured || !cloud.code) return;
  // A reset made while offline leaves the old cloud row behind. Remove it
  // before pulling so an old save cannot replace the fresh local game.
  if (cloudDeletePending(slot)) {
    const removed = await deleteCloudSave({ slot }).catch(() => false);
    if (!removed || activeSaveSlot !== slot) return;
    clearCloudDeletePending(slot);
    const fresh = readSave(slot);
    if (fresh && getCloudState().auto) pushCloudSave({ slot }).catch(() => {});
    return;
  }
  let remote = null;
  try { remote = await pullCloudSave({ slot }); } catch (e) { return; }
  if (activeSaveSlot !== slot) return;
  const local = readSave(slot);
  if (!local) {
    if (remote) adoptCloudSave(remote, slot);
    return;
  }
  if (!remote) {
    if (cloud.auto) pushCloudSave({ slot }).catch(() => {});
    return;
  }
  const remoteAt = Number(remote.savedAt) || 0;
  const localAt = Number(local.savedAt) || 0;
  if (remoteAt > localAt) {
    adoptCloudSave(remote, slot);
  } else if (localAt > remoteAt && cloud.auto) {
    pushCloudSave({ slot }).catch(() => {});
  }
}
async function copyCloudCode() {
  const code = formatSyncCode(getCloudState().code);
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    toast('Código copiado.', 'good', '☁️');
    return;
  } catch (e) { /* fall back to a temporary textarea */ }
  const input = document.createElement('textarea');
  input.value = code;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  input.remove();
  toast(ok ? 'Código copiado.' : 'Copie o código exibido.', ok ? 'good' : 'gold', '☁️');
}
let saveImportSequence = 0;
function exportActiveSave() {
  const slot = activeSaveSlot;
  try {
    const data = state.started ? makeSaveSnapshot() : readSave(slot);
    if (!data) {
      toast('Este arquivo ainda não tem progresso para exportar.', 'gold', '💾');
      return;
    }
    if (activeSaveSlot !== slot) return;

    const json = JSON.stringify(data, null, 2);
    let persisted = true;
    if (state.started) {
      try {
        persistSaveJSON(json, slot);
        scheduleCloudSave();
      } catch (e) { persisted = false; }
    }

    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    link.href = url;
    link.download = `sabor-e-cia-slot-${slot}-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    const message = persisted
      ? `Backup do arquivo ${slot} exportado.`
      : `JSON do arquivo ${slot} exportado; não foi possível atualizar o save local.`;
    const status = $('#backupStatus');
    if (status) status.textContent = message;
    toast(message, persisted ? 'good' : 'gold', '💾');
  } catch (e) {
    const message = 'Não foi possível exportar o save neste navegador.';
    const status = $('#backupStatus');
    if (status) status.textContent = message;
    toast(message, 'bad', '💾');
  }
}
async function importSaveFile(file) {
  if (!file) return;
  const slot = activeSaveSlot;
  const revision = activeSlotRevision;
  const request = ++saveImportSequence;
  const status = $('#backupStatus');
  if (status) status.textContent = `Lendo backup para o arquivo ${slot}…`;

  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo JSON é grande demais.');
    const raw = await file.text();
    if (request !== saveImportSequence || activeSaveSlot !== slot || activeSlotRevision !== revision) {
      if (request === saveImportSequence && status) status.textContent = 'Importação cancelada: o arquivo selecionado mudou.';
      return;
    }
    const parsed = parseStoredSave(raw);
    if (!parsed || !isUsableStoredSave(raw)) {
      throw new Error('Este arquivo não contém um save válido do Mini Restaurante 3D.');
    }

    // No await between the slot check and persistence: the backup can only
    // replace the slot that was active when this import began.
    if (activeSaveSlot !== slot || activeSlotRevision !== revision) return;
    persistSaveJSON(JSON.stringify(parsed), slot);
    if (state.started) startGame(true);
    else updateStartInfo();
    scheduleCloudSave();

    const message = `Backup importado no arquivo ${slot}.`;
    if (status) status.textContent = message;
    toast(message, 'good', '💾');
  } catch (e) {
    if (request !== saveImportSequence) return;
    const message = e.message || 'Não foi possível importar este arquivo JSON.';
    if (status) status.textContent = message;
    toast(message, 'bad', '💾');
  }
}
function setupCloudUI() {
  initCloud();
  syncCloudUI();
  onCloudChange((cloud) => syncCloudUI(cloud));

  $('#cloudCreateBtn')?.addEventListener('click', async () => {
    try {
      createCloudCode();
      const slot = activeSaveSlot;
      const sent = readSave(slot) ? await pushCloudSave({ slot }) : true;
      toast(
        sent ? 'Sincronização ativada. Guarde o código!' : 'Código ativado. A nuvem já tem um save mais novo.',
        sent ? 'good' : 'gold',
        '☁️'
      );
    } catch (e) {
      toast(e.message || 'Não foi possível ativar a nuvem.', 'bad', '☁️');
    }
  });

  let pendingJoin = '';
  const joinCloud = async () => {
    const input = $('#cloudCodeInput');
    const raw = input?.value || '';
    const code = normalizeSyncCode(raw);
    if (!validSyncCode(code)) {
      toast('Código inválido. Confira os 16 caracteres.', 'bad', '☁️');
      return;
    }
    const current = getCloudState().code;
    if (current && current !== code && pendingJoin !== code) {
      pendingJoin = code;
      toast('Clique em "Usar código" de novo para trocar. O código atual sairá deste navegador.', 'gold', '☁️');
      return;
    }
    pendingJoin = '';
    try {
      await connectCloud(raw);
      if (input) input.value = '';
      await reconcileCloud();
    } catch (e) {
      toast(e.message || 'Não foi possível usar esse código.', 'bad', '☁️');
    }
  };
  $('#cloudJoinBtn')?.addEventListener('click', joinCloud);
  $('#cloudCodeInput')?.addEventListener('input', () => { pendingJoin = ''; });
  $('#cloudCodeInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); joinCloud(); }
  });
  $('#cloudCopyBtn')?.addEventListener('click', copyCloudCode);
  $('#exportSaveBtn')?.addEventListener('click', exportActiveSave);
  $('#importSaveBtn')?.addEventListener('click', () => $('#importSaveInput')?.click());
  $('#importSaveInput')?.addEventListener('change', (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    importSaveFile(file).finally(() => { input.value = ''; });
  });

  $('#cloudSyncBtn')?.addEventListener('click', async () => {
    try {
      const slot = activeSaveSlot;
      const keepLocal = getCloudState().status === 'conflict';
      if (keepLocal) takePendingRemote(slot);
      writeSave();
      const sent = await pushCloudSave({ force: keepLocal, slot });
      toast(
        sent ? 'Save enviado para a nuvem.' : 'A nuvem tem um save mais novo. Escolha qual manter.',
        sent ? 'good' : 'gold',
        '☁️'
      );
    } catch (e) {
      toast(e.message || 'Falha ao enviar o save.', 'bad', '☁️');
    }
  });

  $('#cloudPullBtn')?.addEventListener('click', async () => {
    try {
      const slot = activeSaveSlot;
      const pending = takePendingRemote(slot);
      const data = pending || await pullCloudSave({ slot });
      if (!data) { toast('Nenhum save na nuvem ainda.', 'gold', '☁️'); return; }
      if (adoptCloudSave(data, slot)) toast('Progresso carregado da nuvem.', 'good', '☁️');
    } catch (e) {
      toast(e.message || 'Falha ao baixar o save.', 'bad', '☁️');
    }
  });

  $('#cloudDisconnectBtn')?.addEventListener('click', () => {
    if (cloudDisconnectArmed <= Date.now()) {
      cloudDisconnectArmed = Date.now() + 5000;
      syncCloudUI();
      toast('Clique de novo para desativar. O código continua válido na nuvem.', 'gold', '☁️');
      setTimeout(() => {
        if (cloudDisconnectArmed && cloudDisconnectArmed <= Date.now()) {
          cloudDisconnectArmed = 0;
          syncCloudUI();
        }
      }, 5200);
      return;
    }
    cloudDisconnectArmed = 0;
    disconnectCloud();
    toast('Nuvem desativada neste dispositivo. O código continua válido.', 'gold', '☁️');
  });

  $('#cloudAutoToggle')?.addEventListener('change', (e) => setCloudAuto(e.target.checked));

  refreshCloudOnBoot();
}
function syncStartStyleUI() {
  $$('[data-start-style]').forEach((button) => {
    button.classList.toggle('active', button.dataset.startStyle === pendingStartStyle);
    button.setAttribute('aria-pressed', button.dataset.startStyle === pendingStartStyle ? 'true' : 'false');
  });
  const save = readSave();
  const chosen = restaurantStyle(pendingStartStyle);
  const saved = startSavedStyle ? restaurantStyle(startSavedStyle) : null;
  const button = $('#newGameBtn');
  if (button) {
    if (save) {
      const changed = !!saved && saved.id !== chosen.id;
      button.textContent = changed ? `Novo jogo · ${chosen.name}` : 'Novo jogo';
      button.classList.toggle('style-ready', changed);
      button.classList.remove('hidden');
    } else {
      button.textContent = 'Novo jogo';
      button.classList.add('hidden');
      button.classList.remove('style-ready', 'danger-ready');
    }
  }
  const note = $('#startStyleNote');
  if (note) {
    if (save && saved) {
      const changed = saved.id !== chosen.id;
      note.textContent = changed
        ? `Continuar mantém o estilo salvo (${saved.name}). Para jogar no estilo ${chosen.name}, toque em “Novo jogo” — o Slot ${activeSaveSlot} só é substituído depois da confirmação.`
        : `Continuar abre o save no estilo ${saved.name}. “Novo jogo” recomeça do zero no mesmo estilo — o Slot ${activeSaveSlot} só é substituído depois da confirmação.`;
    } else {
      note.textContent = 'Escolha o estilo do seu restaurante novo. Cada filial da rede também pode abrir com a sua própria cozinha típica.';
    }
  }
}
function updateStartInfo() {
  newGameArmedUntil = 0;
  $('#newGameBtn')?.classList.remove('danger-ready');
  const data = readSave();
  startSavedStyle = null;
  if (data) {
    if (data.restaurantName) state.restaurantName = sanitizeRestaurantName(data.restaurantName);
    const stores = Array.isArray(data.stores) ? data.stores : null;
    const active = stores && stores.length
      ? (stores[clamp(Math.round(Number(data.storeIndex) || 0), 0, stores.length - 1)] || stores[0])
      : data;
    const moneyLabel = active.infiniteMoney ? '∞' : fmtMoney(active.money || 0);
    const network = stores ? Math.max(0, stores.length - 1) : (Number(data.franchises) || 0);
    const francoLabel = network > 0 ? ` · ₣${Math.round(Number(data.francos) || 0)} · ${network} ${network === 1 ? 'filial' : 'filiais'}` : '';
    const storeLabel = active.label ? `${active.label} · ` : '';
    const style = restaurantStyle(active.style);
    $('#startSaveInfo').textContent = `Continuar: ${storeLabel}${style.icon} ${style.name} · Dia ${active.day || 1} · ${moneyLabel} · ${(Number(active.reputation) || 2.2).toFixed(1)}★${francoLabel}`;
    startSavedStyle = style.id;
    pendingStartStyle = style.id;
    $('#newGameBtn').classList.remove('hidden');
    $('#playBtn').querySelector('.play-txt').textContent = 'Continuar';
    $('#playBtn').setAttribute('aria-label', 'Continuar save');
  } else {
    $('#startSaveInfo').textContent = 'Um novo restaurante espera por você.';
    $('#newGameBtn').classList.add('hidden');
    $('#playBtn').querySelector('.play-txt').textContent = 'Jogar';
    $('#playBtn').setAttribute('aria-label', 'Jogar');
  }
  syncStartStyleUI();
  applyRestaurantName(state.restaurantName, { persist: false });
}

/* ============================================================
   INTERACTION / INPUT
   ============================================================ */
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hoverRing = new THREE.Mesh(
  new THREE.RingGeometry(0.5, 0.66, 30),
  new THREE.MeshBasicMaterial({ color: '#ffd479', transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false })
);
hoverRing.rotation.x = -Math.PI / 2;
hoverRing.position.y = 0.045;
hoverRing.visible = false;
world.add(hoverRing);
const keys = {};
const pointerState = { down: false, button: 0, startX: 0, startY: 0, lastX: 0, lastY: 0, moved: false, dragging: null, touch: false, touches: new Map(), pinch: null };
let hovered = null;
let hoverCheckTimer = 0;

function setPointerNDC(x, y) {
  pointerNDC.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
}
function getGroundPoint(x, y) {
  setPointerNDC(x, y);
  raycaster.setFromCamera(pointerNDC, camera);
  const out = new THREE.Vector3();
  return raycaster.ray.intersectPlane(groundPlane, out) ? out : null;
}
function pickInteractive(x, y) {
  setPointerNDC(x, y);
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects(interactables, true);
  let first = null;
  let actor = null;
  let actorRank = Infinity;
  const rank = { customer: 0, staff: 1, player: 2, critic: 3 };
  for (const hit of hits) {
    let o = hit.object;
    while (o && !o.userData.interactive) o = o.parent;
    if (!o || !o.userData.interactive) continue;
    const info = o.userData.interactive;
    if (!first) first = info;
    const r = rank[info.kind];
    if (r != null && r < actorRank) { actor = info; actorRank = r; }
  }
  return actor || first;
}
const ttEl = $('#hintTooltip');
function showTooltip(text, sub, x, y) {
  if (!ttEl.firstChild) {
    ttEl.innerHTML = '<b></b><span class="tt-sub"></span>';
  }
  ttEl.querySelector('b').textContent = text;
  const subEl = ttEl.querySelector('.tt-sub');
  subEl.textContent = sub || '';
  subEl.style.display = sub ? '' : 'none';
  ttEl.style.left = x + 'px';
  ttEl.style.top = y + 'px';
  ttEl.classList.add('show');
}
function hideTooltip() { ttEl.classList.remove('show'); }

function tooltipFor(kind, ref) {
  if (!ref) return null;
  if (kind === 'customer') {
    const en = state.language === 'en';
    const who = ref.customerName ? `${ref.customerName} · ${customerProfileLabel(ref.profile)}` : '';
    const withWho = (hint) => (who ? `${who} · ${hint}` : hint);
    if (ref.state === 'waiting') {
      const dish = DISH_BY_ID[ref.order?.dishId];
      return {
        text: (en ? 'Serve ' : 'Servir ') + (dish ? dish.name : (en ? 'order' : 'pedido')),
        sub: withWho(en ? 'Click: chef cooks and serves' : 'Clique: chef cozinha e serve')
      };
    }
    if (ref.state === 'deciding') return { text: en ? 'Take order' : 'Anotar pedido', sub: withWho(en ? 'Customer is choosing' : 'Cliente está escolhendo') };
    if (ref.state === 'eating') return { text: en ? 'Customer eating' : 'Cliente comendo', sub: withWho(en ? 'Wait for the bill' : 'Aguarde a conta') };
    if (ref.state === 'paying') return { text: en ? 'Paying the bill' : 'Pagando a conta', sub: withWho(en ? 'The register says thanks' : 'O caixa agradece') };
    return { text: en ? 'Customer' : 'Cliente', sub: withWho(en ? 'Leaving the restaurant' : 'Saindo do restaurante') };
  }
  if (kind === 'table') {
    if (ref.dirty) return { text: 'Limpar mesa', sub: 'Pratos sujos bloqueiam novos clientes' };
    const waiting = ref.seats.map((s) => customerById(s.customer)).find((c) => c && c.state === 'waiting');
    if (waiting) return { text: 'Servir cliente', sub: 'Há um pedido aguardando nesta mesa' };
    const deciding = ref.seats.map((s) => customerById(s.customer)).find((c) => c && c.state === 'deciding');
    if (deciding) return { text: 'Anotar pedido', sub: 'Cliente está escolhendo' };
    const busy = ref.seats.some((s) => s.customer);
    return { text: busy ? 'Mesa ocupada' : 'Mesa livre', sub: busy ? 'Clientes estão aqui' : 'Aguardando clientes' };
  }
  if (isStationType(kind)) {
    const machine = MACHINES[kind];
    if (ref.cook) return { text: 'Preparando...', sub: Math.round((ref.cook.progress || 0) * 100) + '% concluído' };
    if (ref.ready) return { text: 'Pegar prato', sub: 'Clique para levar ao cliente' };
    const order = findWaitingOrderForStation(ref);
    return {
      text: 'Cozinhar na ' + machine.name,
      sub: order
        ? DISH_BY_ID[order.dishId].icon + ' ' + DISH_BY_ID[order.dishId].name
        : 'Sem pedidos de ' + machine.tag + ' na fila'
    };
  }
  if (kind === 'staff') {
    return { text: ref.name, sub: (STAFF_DEFS[ref.role]?.name || 'Funcionário') + ' · ' + (ref.taskLabel || 'Ocioso') };
  }
  if (kind === 'critic') {
    return { text: ref.name, sub: 'Crítico(a) gastronômico(a) · ' + (ref.taskLabel || 'avaliando o restaurante') };
  }
  if (kind === 'player') return { text: 'Chef', sub: ref.taskLabel || (ref.carry ? 'Carregando um prato' : 'Pronto para agir') };
  if (kind === 'plant') return { text: 'Vaso de planta', sub: '+charme e satisfação' };
  if (kind === 'lamp') return { text: 'Luminária', sub: '+charme e satisfação' };
  return null;
}

function updateHover(x, y) {
  if (!state.started || state.summaryOpen) {
    hovered = null;
    hoverRing.visible = false;
    hideTooltip();
    return;
  }
  if (state.editMode) {
    if (state.editMoving) {
      const p = getGroundPoint(x, y);
      if (p) {
        const slot = nearestSlot(state.buildType, p.x, p.z);
        updateGhost(slot);
        if (slot) {
          const check = checkPlacement(state.buildType, slot.x, slot.z, { ignoreId: ghostIgnoreId });
          showTooltip(
            check.ok ? 'Mover ' + BUILD_ITEMS[state.buildType].name : 'Posição inválida',
            check.ok ? 'Clique para confirmar' : check.reason,
            x, y
          );
        } else {
          hideTooltip();
        }
      } else {
        updateGhost(null);
        hideTooltip();
      }
      hoverRing.visible = false;
      renderer.domElement.style.cursor = 'crosshair';
      return;
    }
    const hit = pickInteractive(x, y);
    if (hit && (hit.kind === 'table' || BUILD_ITEMS[hit.kind])) {
      const f = hit.ref;
      hoverRing.position.set(f.x, 0.045, f.z);
      hoverRing.scale.setScalar(editRingSize(f));
      hoverRing.visible = true;
      showTooltip('Editar ' + editItemName(f), 'Clique para selecionar', x, y);
      renderer.domElement.style.cursor = 'pointer';
    } else {
      hoverRing.visible = false;
      hideTooltip();
      renderer.domElement.style.cursor = 'default';
    }
    return;
  }
  if (state.buildMode) {
    const p = getGroundPoint(x, y);
    if (p) {
      const slot = nearestSlot(state.buildType, p.x, p.z);
      updateGhost(slot);
      if (slot) {
        const check = checkPlacement(state.buildType, slot.x, slot.z);
        showTooltip(
          check.ok ? 'Construir ' + BUILD_ITEMS[state.buildType].name : 'Posição inválida',
          check.ok ? 'Clique para confirmar' : check.reason,
          x, y
        );
      } else {
        hideTooltip();
      }
    } else {
      updateGhost(null);
      hideTooltip();
    }
    hoverRing.visible = false;
    renderer.domElement.style.cursor = 'crosshair';
    return;
  }
  const hit = pickInteractive(x, y);
  if (!hit) {
    hovered = null;
    hoverRing.visible = false;
    hideTooltip();
    renderer.domElement.style.cursor = pointerState.dragging ? 'grabbing' : 'grab';
    return;
  }
  hovered = hit;
  const info = tooltipFor(hit.kind, hit.ref);
  if (info) showTooltip(info.text, info.sub, x, y);
  else hideTooltip();
  renderer.domElement.style.cursor = 'pointer';
  const ref = hit.ref;
  if (hit.kind === 'customer' || hit.kind === 'staff' || hit.kind === 'player') {
    hoverRing.position.set(ref.root.position.x, 0.045, ref.root.position.z);
    hoverRing.scale.setScalar(0.85);
  } else if (ref && ref.x != null) {
    hoverRing.position.set(ref.x, 0.045, ref.z);
    hoverRing.scale.setScalar(hit.kind === 'table' || isStationType(hit.kind) ? 1.5 : 0.7);
  }
  hoverRing.visible = true;
}

function handleClick(x, y) {
  if (!state.started || state.summaryOpen) return;
  if (state.editMode) {
    handleEditClick(x, y);
    return;
  }
  if (state.buildMode) {
    const p = getGroundPoint(x, y);
    if (p) placeAtPointer(p.x, p.z);
    return;
  }
  const hit = pickInteractive(x, y);
  if (hit) {
    const { kind, ref } = hit;
    if (kind === 'customer') {
      if (runtime.player) runtime.player.serveCustomer(ref);
    } else if (kind === 'table') {
      if (ref.dirty) {
        if (runtime.player) runtime.player.clean(ref);
      } else {
        const waiting = ref.seats.map((s) => customerById(s.customer)).find((c) => c && c.state === 'waiting');
        if (waiting && runtime.player) runtime.player.serveCustomer(waiting);
        else {
          const deciding = ref.seats.map((s) => customerById(s.customer)).find((c) => c && c.state === 'deciding');
          if (deciding && runtime.player) runtime.player.serveCustomer(deciding);
          else toast('Esta mesa está ' + (ref.seats.some((s) => s.customer) ? 'ocupada, mas sem pedidos prontos.' : 'livre. Aguardando clientes.'), 'gold', '🍽️');
        }
      }
    } else if (isStationType(kind)) {
      if (runtime.player) runtime.player.cookAtStove(ref);
    } else if (kind === 'staff') {
      toast(ref.name + ' · ' + (STAFF_DEFS[ref.role]?.name || '') + ' · ' + (ref.taskLabel || 'Ocioso'), 'gold', STAFF_DEFS[ref.role]?.icon || '👥');
    } else if (kind === 'critic') {
      toast(ref.name + ' · crítico(a) gastronômico(a) · ' + (ref.taskLabel || 'avaliando o restaurante'), 'gold', ref.profile?.icon || '🎩');
    } else if (kind === 'player') {
      toast('Chef · ' + (ref.taskLabel || (ref.carry ? 'Carregando um prato' : 'Pronto para agir')), 'gold', '👨‍🍳');
    } else if (kind === 'plant' || kind === 'lamp') {
      toast('Decoração do salão: aumenta o charme e as gorjetas.', 'gold', kind === 'plant' ? '🪴' : '💡');
    }
    return;
  }
  const p = getGroundPoint(x, y);
  if (p && runtime.player && p.x > ROOM.minX && p.x < ROOM.maxX && p.z > ROOM.minZ && p.z < ROOM.maxZ) {
    runtime.player.walkTo(p.x, p.z);
  }
}

function updateCamera(dt) {
  if (state.started && !state.editMode) {
    let dx = 0, dz = 0;
    if (keys['KeyW'] || keys['ArrowUp']) dz -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) dz += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) dx -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) dx += 1;
    if (dx || dz) {
      const len = Math.hypot(dx, dz);
      dx /= len; dz /= len;
      const fx = -Math.sin(camRig.yaw), fz = -Math.cos(camRig.yaw);
      const rx = Math.cos(camRig.yaw), rz = -Math.sin(camRig.yaw);
      const speed = 8.2;
      camRig.goal.x += (fx * dz + rx * dx) * speed * dt;
      camRig.goal.z += (fz * dz + rz * dx) * speed * dt;
      camRig.goal.x = clamp(camRig.goal.x, -19, 19);
      camRig.goal.z = clamp(camRig.goal.z, -6 - state.kitchen * 5, 18);
    }
    if (keys['KeyQ']) camRig.goalYaw -= 1.7 * dt;
    if (keys['KeyE']) camRig.goalYaw += 1.7 * dt;
  }
  camRig.yaw = damp(camRig.yaw, camRig.goalYaw, 12, dt);
  camRig.pitch = damp(camRig.pitch, camRig.goalPitch, 12, dt);
  camRig.dist = damp(camRig.dist, camRig.goalDist, 8, dt);
  camRig.target.x = damp(camRig.target.x, camRig.goal.x, 8, dt);
  camRig.target.y = damp(camRig.target.y, camRig.goal.y, 8, dt);
  camRig.target.z = damp(camRig.target.z, camRig.goal.z, 8, dt);
  placeCamera();
}

function setupInput() {
  const el = renderer.domElement;
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    if (!state.started) return;
    el.setPointerCapture?.(e.pointerId);
    pointerState.down = true;
    pointerState.button = e.button;
    pointerState.startX = e.clientX; pointerState.startY = e.clientY;
    pointerState.lastX = e.clientX; pointerState.lastY = e.clientY;
    pointerState.moved = false;
    pointerState.touch = e.pointerType === 'touch';
    pointerState.dragging = (e.button === 2 || e.button === 1) ? (e.button === 2 ? 'orbit' : 'pan') : null;
    if (e.pointerType === 'touch') {
      pointerState.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointerState.touches.size >= 2) {
        const pts = [...pointerState.touches.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pointerState.pinch = { dist: Math.max(dist, 1), base: camRig.goalDist };
        pointerState.dragging = null;
        pointerState.moved = true;
      } else {
        pointerState.dragging = 'pan';
      }
    }
  });
  el.addEventListener('pointermove', (e) => {
    if (!state.started) return;
    const dx = e.clientX - pointerState.lastX;
    const dy = e.clientY - pointerState.lastY;
    if (e.pointerType === 'touch' && pointerState.touches.has(e.pointerId)) {
      pointerState.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointerState.pinch && pointerState.touches.size >= 2) {
        const pts = [...pointerState.touches.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (dist > 1) {
          camRig.goalDist = clamp(pointerState.pinch.base * (pointerState.pinch.dist / dist), camRig.minDist, camRig.maxDist);
        }
        pointerState.moved = true;
        pointerState.lastX = e.clientX; pointerState.lastY = e.clientY;
        return;
      }
    }
    if (pointerState.down && (Math.abs(e.clientX - pointerState.startX) > 5 || Math.abs(e.clientY - pointerState.startY) > 5)) {
      pointerState.moved = true;
      if (pointerState.touch) pointerState.dragging = 'pan';
    }
    if (pointerState.down && pointerState.dragging) {
      if (pointerState.dragging === 'orbit') {
        camRig.goalYaw -= dx * 0.006;
        camRig.goalPitch = clamp(camRig.goalPitch + dy * 0.004, 0.55, 1.18);
      } else {
        const fx = -Math.sin(camRig.yaw), fz = -Math.cos(camRig.yaw);
        const rx = Math.cos(camRig.yaw), rz = -Math.sin(camRig.yaw);
        const scale = 0.018 * (camRig.dist / 29);
        camRig.goal.x -= (rx * dx - fx * dy) * scale;
        camRig.goal.z -= (rz * dx - fz * dy) * scale;
        camRig.goal.x = clamp(camRig.goal.x, -19, 19);
        camRig.goal.z = clamp(camRig.goal.z, -6 - state.kitchen * 5, 18);
      }
    }
    pointerState.lastX = e.clientX; pointerState.lastY = e.clientY;
    updateHover(e.clientX, e.clientY);
  });
  el.addEventListener('pointerup', (e) => {
    if (!state.started) return;
    const wasMoved = pointerState.moved;
    const wasPinch = !!pointerState.pinch;
    if (e.pointerType === 'touch') {
      pointerState.touches.delete(e.pointerId);
      if (pointerState.touches.size < 2) pointerState.pinch = null;
    }
    pointerState.down = pointerState.touches.size > 0;
    if (!pointerState.down) pointerState.dragging = null;
    pointerState.lastX = e.clientX; pointerState.lastY = e.clientY;
    el.releasePointerCapture?.(e.pointerId);
    if (!wasMoved && !wasPinch && (e.button === 0 || pointerState.touch)) {
      handleClick(e.clientX, e.clientY);
      updateHover(e.clientX, e.clientY);
    }
  });
  el.addEventListener('pointercancel', (e) => {
    pointerState.touches.delete(e.pointerId);
    if (pointerState.touches.size < 2) pointerState.pinch = null;
    pointerState.down = pointerState.touches.size > 0;
    pointerState.dragging = null;
  });
  el.addEventListener('pointerleave', () => {
    pointerState.down = false;
    pointerState.dragging = null;
    pointerState.touches.clear();
    pointerState.pinch = null;
    hovered = null;
    hoverRing.visible = false;
    hideTooltip();
  });
  el.addEventListener('wheel', (e) => {
    if (!state.started) return;
    e.preventDefault();
    camRig.goalDist = clamp(camRig.goalDist + e.deltaY * 0.018, camRig.minDist, camRig.maxDist);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
    keys[e.code] = true;
    if (e.code === 'Escape') {
      if ($('#criticReview')?.classList.contains('show')) closeCriticReview();
      else if (state.editMode) {
        if (state.editMoving) cancelEditMove();
        else exitEditMode();
        return;
      }
      else if (!$('#manageModal').classList.contains('hidden')) closeManage();
      else if (state.buildMode) exitBuildMode();
      else if (!$('#helpModal').classList.contains('hidden')) closeHelp();
    }
    if (e.code === 'KeyF' && state.started) {
      e.preventDefault();
      if (state.editMode) exitEditMode();
      else enterEditMode();
      return;
    }
    if (state.editMode) {
      if (e.code === 'KeyR' && state.editSelected) { e.preventDefault(); rotateSelected(); return; }
      if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); removeSelected(); return; }
      if (e.code === 'ArrowLeft') { e.preventDefault(); nudgeSelected(-1, 0); return; }
      if (e.code === 'ArrowRight') { e.preventDefault(); nudgeSelected(1, 0); return; }
      if (e.code === 'ArrowUp') { e.preventDefault(); nudgeSelected(0, -1); return; }
      if (e.code === 'ArrowDown') { e.preventDefault(); nudgeSelected(0, 1); return; }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undoEdit(); return; }
      if (e.code === 'KeyG') { e.preventDefault(); toggleEditGrid(); return; }
      if (e.code === 'KeyP' || e.code === 'KeyB' || e.code === 'KeyM' || /^Digit[0-2]$/.test(e.code)) return;
    }
    if (e.code === 'KeyP') { e.preventDefault(); togglePause(); }
    if (e.code === 'Digit0') setSpeed(0);
    if (e.code === 'Digit1') setSpeed(1);
    if (e.code === 'Digit2') setSpeed(2);
    if (e.code === 'Digit3') setSpeed(3);
    if (e.code === 'KeyB' && state.started) openManage('build');
    if (e.code === 'KeyM' && state.started) openManage();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; pointerState.down = false; pointerState.dragging = null; });
  window.addEventListener('beforeunload', () => { if (state.started) writeSave(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.started) writeSave(); });
}

/* ============================================================
   UI WIRING / BOOT
   ============================================================ */
let helpWasRunning = false;
function openHelp() {
  if (state.editMode) exitEditMode();
  $('#helpModal').classList.remove('hidden');
  if (state.started && !state.paused && !state.summaryOpen) {
    helpWasRunning = true;
    setSpeed(0);
  } else {
    helpWasRunning = false;
  }
}
function closeHelp() {
  $('#helpModal').classList.add('hidden');
  if (helpWasRunning) {
    helpWasRunning = false;
    if (state.started && !state.summaryOpen) setSpeed(1);
  }
}

function setupUI() {
  $('#playBtn').addEventListener('click', () => {
    sfx.ensure();
    startGame(hasSave());
  });
  $('#newGameBtn').addEventListener('click', () => {
    sfx.ensure();
    // Replacing an existing slot is destructive, so require a second tap.
    if (readSave() && Date.now() > newGameArmedUntil) {
      newGameArmedUntil = Date.now() + 6000;
      const style = restaurantStyle(pendingStartStyle);
      const button = $('#newGameBtn');
      if (button) {
        button.textContent = 'Confirmar novo jogo';
        button.classList.add('danger-ready');
      }
      sfx.click();
      toast(`Toque de novo para abrir um restaurante ${style.name} e substituir o progresso do Slot ${activeSaveSlot}.`, 'gold', '⚠️');
      setTimeout(() => {
        if (newGameArmedUntil && Date.now() >= newGameArmedUntil) {
          newGameArmedUntil = 0;
          $('#newGameBtn')?.classList.remove('danger-ready');
          syncStartStyleUI();
        }
      }, 6200);
      return;
    }
    newGameArmedUntil = 0;
    deleteSave();
    resetFranchiseProgress();
    startGame(false);
  });
  $$('[data-start-style]').forEach((button) => button.addEventListener('click', () => {
    pendingStartStyle = restaurantStyle(button.dataset.startStyle).id;
    newGameArmedUntil = 0;
    $('#newGameBtn')?.classList.remove('danger-ready');
    syncStartStyleUI();
    sfx.ensure();
    sfx.click();
  }));
  $$('.save-slot-btn').forEach((b) => b.addEventListener('click', () => {
    const slot = normalizeSaveSlot(Number(b.dataset.saveSlot));
    setActiveSlot(slot);
    clearPendingRemote(slot);
    $$('.save-slot-btn').forEach((btn) => btn.classList.toggle('active', btn === b));
    updateStartInfo();
    refreshCloudOnBoot(slot);
  }));
  $('#helpBtn').addEventListener('click', openHelp);
  $$('.js-open-settings').forEach((b) => b.addEventListener('click', openSettings));
  $('#installAppBtn')?.addEventListener('click', installAppFromSettings);
  syncInstallUI();
  $('#settingsModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeSettings(); });
  $('#settingsSoundToggle').addEventListener('click', toggleSound);
  $('#bugReportBtn')?.addEventListener('click', copyBugReport);
  $('#musicPicker')?.addEventListener('click', (e) => {
    const option = e.target.closest('[data-music]');
    if (option) selectMusicTrack(option.dataset.music);
  });
  $$('.quality-option').forEach((b) => b.addEventListener('click', () => applyQualityMode(b.dataset.quality)));
  $$('[data-wait]').forEach((b) => b.addEventListener('click', () => {
    const minutes = Number(b.dataset.wait);
    if (![1, 2, 5].includes(minutes)) return;
    state.customerWaitMinutes = minutes;
    saveSettings();
    syncSettingsUI();
    sfx.ensure();
    sfx.click();
  }));
  $$('.lang-option').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.lang === state.language) return;
    sfx.ensure();
    sfx.click();
    applyLanguage(b.dataset.lang);
  }));
  $$('.restaurant-name-input').forEach((input) => {
    input.addEventListener('input', () => applyRestaurantName(input.value, { source: input, persist: false }));
    input.addEventListener('change', () => applyRestaurantName(input.value, { persist: true }));
    input.addEventListener('blur', () => {
      const value = input.value.trim() ? input.value : state.restaurantName;
      applyRestaurantName(value, { persist: true });
    });
  });
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.close;
    if (id === 'helpModal') closeHelp();
    else if (id === 'manageModal') closeManage();
    else if (id === 'settingsModal') closeSettings();
    else $('#' + id)?.classList.add('hidden');
  }));
  $('#resetSaveBtn').addEventListener('click', () => {
    if (state.started) pendingStartStyle = state.style;
    deleteSave();
    resetFranchiseProgress();
    closeHelp();
    if (state.started) startGame(false);
    else updateStartInfo();
    toast('Progresso apagado. Um novo restaurante foi aberto.', 'gold', '🧹');
  });
  $$('.speed-btn').forEach((b) => b.addEventListener('click', () => setSpeed(Number(b.dataset.speed))));
  $$('[data-camera]').forEach((b) => b.addEventListener('click', () => {
    if (!state.started || state.editMode) return;
    const action = b.dataset.camera;
    if (action === 'orbit-left') camRig.goalYaw -= Math.PI / 8;
    else if (action === 'orbit-right') camRig.goalYaw += Math.PI / 8;
    else if (action === 'zoom-in') camRig.goalDist = clamp(camRig.goalDist * 0.86, camRig.minDist, camRig.maxDist);
    else if (action === 'zoom-out') camRig.goalDist = clamp(camRig.goalDist * 1.16, camRig.minDist, camRig.maxDist);
    sfx.click();
  }));
  $('#soundBtn').addEventListener('click', toggleSound);
  $('#manageBtn').addEventListener('click', () => { closeStoreMenu(); openManage(); });
  $('#storeChip').addEventListener('click', (e) => { e.stopPropagation(); toggleStoreMenu(); });
  $('#storeMenu').addEventListener('click', (e) => {
    const manage = e.target.closest('[data-store-manage]');
    if (manage) { closeStoreMenu(); openManage('franchise'); return; }
    const store = e.target.closest('[data-store]');
    if (store) { closeStoreMenu(); enterStore(Number(store.dataset.store)); return; }
  });
  document.addEventListener('pointerdown', (e) => {
    const menu = $('#storeMenu');
    if (!menu || menu.classList.contains('hidden')) return;
    if (e.target.closest('#storeMenu') || e.target.closest('#storeChip')) return;
    closeStoreMenu();
  });
  $('#manageModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeManage(); });
  $('#nextDayBtn').addEventListener('click', nextDay);
  $('#crClose')?.addEventListener('click', closeCriticReview);
  $('#criticReview')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeCriticReview(); });
  $('#bbCancel').addEventListener('click', exitBuildMode);
  $('#editBtn')?.addEventListener('click', () => {
    if (state.editMode) exitEditMode();
    else enterEditMode();
  });
  $('#editDone')?.addEventListener('click', exitEditMode);
  $('#editMove')?.addEventListener('click', startEditMove);
  $('#editRotate')?.addEventListener('click', rotateSelected);
  $('#editDuplicate')?.addEventListener('click', () => duplicateSelected(false));
  $('#editDuplicateTop')?.addEventListener('click', () => duplicateSelected(true));
  $('#editRemove')?.addEventListener('click', removeSelected);
  $('#editUndo')?.addEventListener('click', undoEdit);
  $('#editAdd')?.addEventListener('click', openEditAddMenu);
  $('#editGridToggle')?.addEventListener('click', toggleEditGrid);
  $('#editAdvancedToggle')?.addEventListener('click', () => {
    state.editAdvanced = !state.editAdvanced;
    refreshEditUI();
    sfx.click();
  });
  $$('.edit-nudge [data-nudge]').forEach((button) => button.addEventListener('click', () => {
    const [dx, dz] = button.dataset.nudge.split(',').map(Number);
    nudgeSelected(dx, dz);
  }));
  $$('.manage-tab').forEach((b) => b.addEventListener('click', () => switchManageTab(b.dataset.mtab)));
  $('#manageBody').addEventListener('click', (e) => {
    const store = e.target.closest('[data-store]');
    if (store) { enterStore(Number(store.dataset.store)); return; }
    const cat = e.target.closest('[data-cat]');
    if (cat) { switchBuildCat(cat.dataset.cat); return; }
    const lockedBuild = e.target.closest('[data-build-locked]');
    if (lockedBuild) {
      const item = BUILD_ITEMS[lockedBuild.dataset.buildLocked];
      sfx.error();
      toast('Disponível ao abrir a expansão ' + (item ? item.expansion : '?') + '.', 'bad', '🔒');
      return;
    }
    const build = e.target.closest('[data-build]');
    if (build) {
      if (editAddMenuOpen) editAddMenuOpen = false;
      closeManage();
      enterBuildMode(build.dataset.build);
      return;
    }
    const price = e.target.closest('[data-price][data-dish]');
    if (price) { changeDishPrice(price.dataset.dish, Number(price.dataset.price)); return; }
    const recipeResearch = e.target.closest('[data-research-dish]');
    if (recipeResearch) { startRecipeResearch(recipeResearch.dataset.researchDish); return; }
    const recipe = e.target.closest('[data-recipe]');
    if (recipe) { toggleRecipe(recipe.dataset.recipe); return; }
    const upgrade = e.target.closest('[data-upgrade]');
    if (upgrade) { buyUpgrade(upgrade.dataset.upgrade); return; }
    const hire = e.target.closest('[data-hire]');
    if (hire) { hireStaff(hire.dataset.hire); return; }
    const salary = e.target.closest('[data-salary][data-staff]');
    if (salary) {
      const staff = state.staff.find((s) => s.id === salary.dataset.staff);
      if (staff) {
        const def = STAFF_DEFS[staff.role];
        if (def) {
          const min = Math.max(1, Math.round(def.salary * 0.7));
          const max = Math.round(def.salary * 1.5);
          staff.salary = clamp(staffSalary(staff) + Number(salary.dataset.salary), min, max);
          const live = runtime.staff.find((s) => s.id === staff.id);
          if (live) live.salary = staff.salary;
          snapshotActiveStore();
          writeSave();
          updateHUD(true);
          renderManageBody();
          sfx.click();
        }
      }
      return;
    }
    const uniform = e.target.closest('[data-uniform]');
    if (uniform) { selectUniform(uniform.dataset.uniform); return; }
    const testMoney = e.target.closest('[data-test-money]');
    if (testMoney) { toggleInfiniteMoney(); return; }
    const expand = e.target.closest('[data-expand]');
    if (expand) { buyExpansion(Number(expand.dataset.expand)); return; }
    const kitchenExpand = e.target.closest('[data-kitchen-expand]');
    if (kitchenExpand) { buyKitchenExpansion(Number(kitchenExpand.dataset.kitchenExpand)); return; }
    const perk = e.target.closest('[data-perk]');
    if (perk) { buyFranchisePerk(perk.dataset.perk); return; }
    const transfer = e.target.closest('[data-transfer-to-branch]');
    if (transfer) {
      const amountInput = $('#branchTransferAmount');
      const targetSelect = $('#branchTransferTarget');
      if (amountInput && targetSelect) {
        transferMainToBranch(amountInput.value, targetSelect.value);
        renderManageBody();
      }
      return;
    }
    const exchange = e.target.closest('[data-exchange]');
    if (exchange) { exchangeMoney(exchange.dataset.exchange); return; }
    const branchStyle = e.target.closest('[data-franchise-style]');
    if (branchStyle) {
      state.franchiseStyle = restaurantStyle(branchStyle.dataset.franchiseStyle).id;
      sfx.click();
      renderManageBody();
      return;
    }
    const franchise = e.target.closest('[data-franchise]');
    if (franchise) {
      if (franchise.dataset.franchise === 'confirm') openFranchise();
      else if (franchise.dataset.franchise === 'cancel') cancelFranchise();
      else requestFranchise();
      return;
    }
    const fire = e.target.closest('[data-fire]');
    if (fire) {
      const staff = runtime.staff.find((s) => s.id === fire.dataset.fire);
      if (staff) fireStaff(staff);
      else {
        state.staff = state.staff.filter((s) => s.id !== fire.dataset.fire);
        renderManageBody(); updateHUD(true); writeSave();
      }
    }
  });
  setupCloudUI();
  window.addEventListener('pointerdown', () => {
    sfx.ensure();
    if (!state.muted) syncMusic({ force: true });
  }, { once: true });
}

let envKitchenLevel = 0;
let envExpansionLevel = 0;
let envStyle = DEFAULT_RESTAURANT_STYLE;
function clearEnvironmentGroup() {
  for (const child of envGroup.children.slice()) {
    envGroup.remove(child);
    child.traverse((o) => {
      if (o.isMesh && o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    });
  }
}
function buildEnvironment() {
  envKitchenLevel = state.kitchen;
  envExpansionLevel = state.expansion;
  envStyle = state.style;
  applyRestaurantTheme(state.style);
  drawSign(state.restaurantName, state.style);
  drawMenuBoard(state.style);
  buildOutdoors();
  buildFloor(state.kitchen, state.style);
  buildWalls(state.kitchen, state.expansion, state.style);
  buildCounter(state.kitchen, state.style);
  buildKitchenDressing(state.kitchen);
  // The room never moves, so batch it into a handful of material groups.
  mergeStaticByMaterial(envGroup);
}
function rebuildEnvironment() {
  clearEnvironmentGroup();
  buildEnvironment();
  freezeStaticGroup(envGroup);
  applyHaloVisibility();
  markShadowsDirty();
  applyEnvironmentReflections(state.quality === 'quality');
}
function syncKitchenEnvironment() {
  if (envKitchenLevel !== state.kitchen || envExpansionLevel !== state.expansion || envStyle !== state.style) rebuildEnvironment();
  updateBuildGrid();
}
function freezeStaticGroup(group) {
  group.updateMatrixWorld(true);
  group.traverse((o) => { o.matrixAutoUpdate = false; });
}

let lastFrameTime = performance.now();
let orbitTime = 0;
let labelTimer = 0;
let hudTimer = 0;

/* Two explicit render profiles.
   - quality: adaptive resolution calibrated to a pixel budget (sharp on phones,
     never wasteful on large monitors), reflections on shiny materials, point
     lights, sky, fog and soft 2048/1024 shadows cached between layout changes.
   - performance: strips reflections/lights/shadows/fog and runs a lower
     adaptive resolution that can drop to half resolution.
   Both profiles keep adapting resolution to what the GPU can actually hold. */
const QUALITY_DPR_CAP = 2;
const QUALITY_PIXEL_BUDGET = 2.8e6;
const maxDeviceDpr = Math.min(window.devicePixelRatio || 1, QUALITY_DPR_CAP);
function qualityMaxRatio() {
  const pixels = Math.max(1, window.innerWidth * window.innerHeight);
  const budgetRatio = Math.sqrt(QUALITY_PIXEL_BUDGET / pixels);
  // Never render below CSS-native resolution: the budget only limits the
  // supersampling headroom above 1x.
  return Math.max(1, Math.min(maxDeviceDpr, budgetRatio));
}
const QUALITY_RATIOS = (() => {
  const cap = qualityMaxRatio();
  return [0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.35, 1.5, 1.75, 2]
    .map((v) => Math.min(v, cap))
    .filter((v, i, arr) => arr.indexOf(v) === i);
})();
const QUALITY_START_LEVEL = (() => {
  let level = 0;
  for (let i = 0; i < QUALITY_RATIOS.length; i++) {
    if (QUALITY_RATIOS[i] <= 1.5) level = i;
  }
  return level;
})();
const PERFORMANCE_RATIOS = [0.5, 0.62, 0.75, 0.88, 1];
const renderQuality = {
  mode: 'quality',
  qualityRatios: QUALITY_RATIOS,
  performanceRatios: PERFORMANCE_RATIOS,
  ratios: QUALITY_RATIOS,
  level: QUALITY_START_LEVEL,
  emaDt: 1 / 60,
  timer: 0,
  cooldown: 6,
  lowWindows: 0
};
function applyRenderScale() {
  renderer.setPixelRatio(renderQuality.ratios[renderQuality.level]);
}
// The sun never moves and characters use cheap blob shadows, so the shadow
// map only needs to be repainted when the static layout changes (furniture,
// expansions). Caching it removes an entire render pass per frame.
function markShadowsDirty() {
  if (state.quality === 'quality' && renderer.shadowMap.enabled) {
    renderer.shadowMap.needsUpdate = true;
  }
}
// Additive lamp halos cost overdraw for a subtle glow; quality keeps them,
// performance relies on the emissive bulbs instead.
function applyHaloVisibility(root = world) {
  const show = state.quality !== 'performance';
  root.traverse((o) => {
    if (o.isSprite && o.material === HALO_MAT) o.visible = show;
  });
}
let appliedQuality = null;
function applyQualityMode(mode, { persist = true } = {}) {
  const next = mode === 'performance' ? 'performance' : 'quality';
  state.quality = next;
  const performance = next === 'performance';
  document.body.classList.toggle('perf-mode', performance);
  if (appliedQuality !== next) {
    appliedQuality = next;
    renderQuality.mode = next;
    renderQuality.ratios = performance ? PERFORMANCE_RATIOS : QUALITY_RATIOS;
    // Quality starts near the visual sweet spot; performance starts low and
    // climbs only while the frame rate stays near the monitor cap.
    renderQuality.level = performance
      ? Math.min(2, renderQuality.ratios.length - 1)
      : QUALITY_START_LEVEL;
    renderQuality.emaDt = 1 / 60;
    renderQuality.timer = 0;
    renderQuality.cooldown = 6;
    renderQuality.lowWindows = 0;
    applyRenderScale();
    applySceneQuality(next);
    applyEnvironmentReflections(!performance);
    applyTextureQuality(next);
    applyHaloVisibility();
    if (getCharacterQuality() !== next) {
      setCharacterQuality(next);
      rebuildCharacterModels();
    }
  }
  syncSettingsUI();
  if (persist) saveSettings();
}
// The sun is static and characters use blob shadows, so the cached shadow map
// is only repainted when the layout changes. Performance mode skips it.
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

function frame(now) {
  const rawDt = Math.min(1, Math.max(0, (now - lastFrameTime) / 1000));
  const realDt = Math.min(0.05, rawDt);
  lastFrameTime = now;
  state.elapsed += realDt;
  const qualityMode = state.quality === 'quality';
  renderQuality.cooldown = Math.max(0, renderQuality.cooldown - rawDt);
  if (!document.hidden) {
    // Clamp outliers (tab stalls, shader compiles) so one long frame does not
    // trigger a permanent resolution drop.
    const frameDt = Math.min(0.1, rawDt);
    renderQuality.emaDt += (frameDt - renderQuality.emaDt) * 0.05;
    renderQuality.timer += rawDt;
    const sampleWindow = qualityMode ? 1.5 : 1.6;
    if (renderQuality.timer >= sampleWindow && renderQuality.cooldown <= 0) {
      renderQuality.timer = 0;
      const fps = 1 / Math.max(0.001, renderQuality.emaDt);
      const floor = qualityMode ? 50 : 45;
      const ceiling = qualityMode ? 58 : 57;
      const critical = qualityMode ? 42 : 40;
      // Heavy stutter drops a tier after a single window; mild dips need two
      // to avoid reacting to one-off hitches.
      if (fps < critical) renderQuality.lowWindows += 2;
      else if (fps < floor) renderQuality.lowWindows += 1;
      else renderQuality.lowWindows = 0;
      if (renderQuality.lowWindows >= 2 && renderQuality.level > 0) {
        renderQuality.level--;
        renderQuality.lowWindows = 0;
        applyRenderScale();
        renderQuality.cooldown = qualityMode ? 4 : 3.5;
      } else if (fps > ceiling && renderQuality.level < renderQuality.ratios.length - 1) {
        renderQuality.level++;
        renderQuality.lowWindows = 0;
        applyRenderScale();
        renderQuality.cooldown = qualityMode ? 9 : 6;
      }
    }
  }

  // Labels move in screen space. Quality mode updates them at 30 Hz; the
  // performance profile halves that to keep DOM work off the frame budget.
  labelTimer += realDt;
  const labelStep = qualityMode ? 0.033 : 0.05;
  const tickLabels = labelTimer >= labelStep;
  if (tickLabels) labelTimer = 0;
  hudTimer += realDt;
  const tickHud = hudTimer >= 0.1;
  if (tickHud) hudTimer = 0;
  if (state.started) {
    if (state.running && !state.paused && !state.summaryOpen) {
      updateGame(realDt * (state.speed === 1 ? 0.80 : state.speed === 2 ? 1.60 : state.speed === 3 ? 2.40 : 0));
    }
    updateMusicRotation();
    updateCamera(realDt);
    if (tickLabels) updateLabels();
    updateEffects(realDt);
    if (tickHud) updateHUD(false);
  } else {
    orbitTime += realDt;
    camRig.goalYaw = CAM_VIEW.yaw + Math.sin(orbitTime * 0.12) * 0.34;
    camRig.goalDist = cameraFitDist() + Math.sin(orbitTime * 0.075) * 1.1;
    updateCamera(realDt);
    for (const a of runtime.showcase) a.animate(realDt);
    if (tickHud) updateHUD(false);
  }
  renderer.render(scene, camera);
}

function initGame() {
  readActiveSlot();
  loadSettings();
  // Build the showcase and every future character with the saved quality
  // profile so startup does not need a full model rebuild.
  setCharacterQuality(state.quality);
  buildEnvironment();
  freezeStaticGroup(envGroup);
  buildInitialFurniture();
  buildShowcase();
  rebuildNav();
  setupInput();
  setupUI();
  $$('.save-slot-btn').forEach((button) => {
    button.classList.toggle('active', Number(button.dataset.saveSlot) === activeSaveSlot);
  });
  updateStartInfo();
  applyLanguage(state.language, { persist: false });
  applyQualityMode(state.quality, { persist: false });
  renderAllPanels();
  setSpeed(1);
  updateHUD(true);
  resetCameraView(true);
  renderer.setAnimationLoop(frame);
  window.__gameReady = true;
  window.__game = {
    state, runtime, camRig, camera, renderer, scene, THREE, renderQuality,
    startGame, nextDay, setSpeed, trySpawnCustomer, addFurniture, hireStaff, fireStaff,
    buyExpansion, canExpand, expansionRequirements, refreshExpansionGeometry,
    franchiseReady, franchiseRequirements, franchiseDollarsPerFranco, francosFor,
    franchiseSigningBonus, franchisePerkLevel, franchisePerkCost, exchangeMoney,
    buyFranchisePerk, requestFranchise, cancelFranchise, openFranchise, resetFranchiseProgress,
    transferMainToBranch,
    enterStore, ensureStoreSnapshots, renderStoreMenu, openStoreMenu, closeStoreMenu,
    renderFranchiseContent, tipMultiplier, franchiseStaffSpeed, franchiseCustomerFlow,
    staffRoleLimit, activeTableCount, activeSeatCount,
    validateLayout, findPath, getBuildSlots, payroll, removeFurnitureObject,
    rebuildNav, cleanTable, findFreeSeat, writeSave, deleteSave, readSave,
    updateGame, endDay, getObjective, renderDayReviews,
    isTableType, tableSeatsFor, CUSTOMER_PROFILES, CUSTOMER_NAMES,
    buildCustomerReview, maybeLeaveCustomerReview,
    pickInteractive, getGroundPoint, interactables, placeCamera, applyQualityMode, qualityMaxRatio,
    get tables() { return state.furniture.filter((f) => isTableType(f.type)); },
    get stations() { return state.furniture.filter((f) => isStationType(f.type)); },
    get stoves() { return state.furniture.filter((f) => isStationType(f.type)); },
    toggleRecipe, changeDishPrice, priceFor, dishPriceLevel, starTier, fairPriceLevel,
    dishPriceAdvice, chooseDishForCustomer, priceMoodForOrder, staffPerformance, staffPayFactor,
    openManage, closeManage, reconcileMenu, enabledDishes,
    music, syncMusic, playNextGameTrack, desiredMusicScene, selectMusicTrack,
    MUSIC_TRACKS, MUSIC_GAME_TRACKS, get musicScene() { return musicScene; },
    cloudConfigured, createCloudCode, connectCloud, disconnectCloud, pushCloudSave, pullCloudSave,
    getCloudState, adoptCloudSave, formatSyncCode, normalizeSyncCode, validSyncCode,
    triggerRandomEvent, resetEventState, RANDOM_EVENTS, isEventActive, buildCost, nextSpawnDelay, cookDuration,
    CRITIC_MILESTONES, startCriticVisit, checkCriticMilestone, finishCriticVisit,
    get criticVisit() { return criticVisit; },
    get critics() { return runtime.critics; },
    get orders() { return runtime.orders; },
    get customers() { return runtime.customers; },
    get staff() { return runtime.staff; }
  };
}

initGame();

