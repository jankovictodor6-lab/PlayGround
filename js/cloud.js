import { SAVE_KEY, SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

/* ============================================================
   SUPABASE CLOUD SAVES
   ------------------------------------------------------------
   Optional cloud backup without OAuth and without our own
   backend. Each player owns a random "sync code"; the save is
   stored in Supabase under that code and can be pulled on any
   device by typing the same code.

   The Supabase anon key and project URL are public by design.
   Row level security is enabled and the table is only reachable
   through the three `security definer` functions documented in
   CLOUD_SAVE.md, so the sync code is the secret.

   When Supabase is not configured, or the network is offline,
   everything falls back to the local save.
   ============================================================ */

const CODE_KEY = 'sabor-e-cia-sync-code-v1';
const CLOUD_PREF_KEY = 'sabor-e-cia-cloud-v1';
const CLOUD_DELETE_KEY = 'sabor-e-cia-cloud-delete-v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 16;
const RPC_TIMEOUT = 15000;

const listeners = new Set();
const state = {
  status: 'disabled', // disabled | idle | connected | syncing | conflict | error
  code: '',
  error: '',
  lastSync: 0,
  auto: true,
  hasRemote: false
};
let pendingRemote = null;
let pendingRemoteSlot = null;
let saveTimer = null;
let busy = false;

function projectUrl() {
  const override = typeof window !== 'undefined' ? window.SABOR_SUPABASE_URL : '';
  return String(override || SUPABASE_URL || '').trim().replace(/\/+$/, '');
}
function anonKey() {
  const override = typeof window !== 'undefined' ? window.SABOR_SUPABASE_ANON_KEY : '';
  return String(override || SUPABASE_ANON_KEY || '').trim();
}
function configured() {
  return !!projectUrl() && !!anonKey();
}

function emit(patch) {
  Object.assign(state, patch);
  const snapshot = getCloudState();
  for (const cb of listeners) {
    try { cb(snapshot); } catch (e) { /* a listener must never break syncing */ }
  }
}
export function getCloudState() {
  return {
    ...state,
    configured: configured(),
    hasPendingRemote: !!pendingRemote
  };
}
export function onCloudChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
export function cloudConfigured() {
  return configured();
}

/* ---------------- SYNC CODES ---------------- */
export function normalizeSyncCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 40);
}
export function formatSyncCode(code) {
  const clean = normalizeSyncCode(code);
  return clean.replace(/(.{4})/g, '$1-').replace(/-$/, '');
}
export function validSyncCode(raw) {
  const code = normalizeSyncCode(raw);
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (CODE_ALPHABET.indexOf(ch) < 0) return false;
  return true;
}
export function newSyncCode() {
  const bytes = new Uint8Array(CODE_LENGTH);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  // 256 is a multiple of 32, so the modulo has no bias.
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(CLOUD_PREF_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && typeof data === 'object') state.auto = data.auto !== false;
  } catch (e) { /* ignore */ }
}
function savePrefs() {
  try {
    localStorage.setItem(CLOUD_PREF_KEY, JSON.stringify({ auto: !!state.auto }));
  } catch (e) { /* ignore */ }
}
function loadCode() {
  try {
    const stored = normalizeSyncCode(localStorage.getItem(CODE_KEY));
    return validSyncCode(stored) ? stored : '';
  } catch (e) { return ''; }
}
function persistCode(code) {
  try {
    if (code) localStorage.setItem(CODE_KEY, code);
    else localStorage.removeItem(CODE_KEY);
  } catch (e) { /* ignore */ }
}
export function setCloudAuto(on) {
  state.auto = !!on;
  savePrefs();
  emit({ auto: state.auto });
}

function activeSlot() {
  try {
    return Math.max(1, Math.min(3, Math.round(Number(localStorage.getItem('sabor-e-cia-active-slot-v1')) || 1)));
  } catch (e) { return 1; }
}
function normalizeSlot(slot) {
  if (slot === undefined || slot === null || slot === '') return activeSlot();
  const parsed = Number(slot);
  if (!Number.isFinite(parsed)) return activeSlot();
  return Math.max(1, Math.min(3, Math.round(parsed)));
}
function cloudRecordKey(code = state.code, slot = activeSlot()) {
  // Slot 1 keeps the original cloud identity for existing players. Additional
  // slots use distinct records under the same player-held sync code.
  return normalizeSlot(slot) === 1 ? code : `${code}-S${normalizeSlot(slot)}`;
}
function pendingDeleteKey(slot = activeSlot()) {
  slot = normalizeSlot(slot);
  return slot === 1 ? CLOUD_DELETE_KEY : `${CLOUD_DELETE_KEY}-slot-${slot}`;
}

/* ---------------- PENDING DELETE ---------------- */
export function markCloudDeletePending(slot = activeSlot()) {
  try { localStorage.setItem(pendingDeleteKey(slot), '1'); } catch (e) { /* ignore */ }
}
export function cloudDeletePending(slot = activeSlot()) {
  try { return localStorage.getItem(pendingDeleteKey(slot)) === '1'; } catch (e) { return false; }
}
export function clearCloudDeletePending(slot = activeSlot()) {
  try { localStorage.removeItem(pendingDeleteKey(slot)); } catch (e) { /* ignore */ }
}

/* ---------------- SUPABASE RPC ---------------- */
async function rpc(name, body) {
  const base = projectUrl();
  const key = anonKey();
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(RPC_TIMEOUT)
    : undefined;
  let res;
  try {
    res = await fetch(`${base}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal
    });
  } catch (e) {
    throw new Error('Sem conexão com a nuvem. Verifique a internet e tente de novo.');
  }
  if (!res.ok) {
    let message = `A nuvem respondeu com erro ${res.status}.`;
    try {
      const data = await res.json();
      if (res.status === 404) {
        message = 'Funções da nuvem não encontradas. Rode o SQL de CLOUD_SAVE.md no Supabase.';
      } else if (data?.message) {
        message = data.message;
      } else if (data?.hint) {
        message = data.hint;
      }
    } catch (e) { /* error body may not be JSON */ }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

/* ---------------- CONNECTION ---------------- */
export function initCloud() {
  loadPrefs();
  state.code = loadCode();
  const status = !configured() ? 'disabled' : (state.code ? 'connected' : 'idle');
  emit({ status, error: '', lastSync: 0, hasRemote: false });
}

export function createCloudCode() {
  if (!configured()) throw new Error('Nuvem não configurada. Veja CLOUD_SAVE.md.');
  const code = newSyncCode();
  state.code = code;
  persistCode(code);
  clearCloudDeletePending();
  emit({ status: 'connected', error: '', lastSync: 0, hasRemote: false });
  return code;
}

// The code itself is the identity, so "connecting" only validates and stores
// it. Network work happens in pullCloudSave()/pushCloudSave().
export async function connectCloud(raw) {
  if (!configured()) throw new Error('Nuvem não configurada. Veja CLOUD_SAVE.md.');
  const code = normalizeSyncCode(raw);
  if (!validSyncCode(code)) {
    throw new Error('Código inválido. Use os 16 caracteres gerados pelo jogo.');
  }
  state.code = code;
  persistCode(code);
  clearPendingRemote();
  emit({ status: 'connected', error: '', lastSync: 0, hasRemote: false });
  return getCloudState();
}

export function disconnectCloud() {
  clearTimeout(saveTimer);
  saveTimer = null;
  pendingRemote = null;
  pendingRemoteSlot = null;
  state.code = '';
  persistCode('');
  emit({
    status: configured() ? 'idle' : 'disabled',
    error: '',
    lastSync: 0,
    hasRemote: false
  });
}

/* ---------------- SYNC ---------------- */
function slotKey(slot = activeSlot()) {
  slot = normalizeSlot(slot);
  return slot === 1 ? SAVE_KEY : `sabor-e-cia-save-slot-${slot}-v1`;
}
function localSaveJSON(slot = activeSlot()) {
  try { return localStorage.getItem(slotKey(slot)); } catch (e) { return null; }
}

// Internal read used while `busy` is already set by the caller.
async function fetchRemote(slot = activeSlot(), code = state.code) {
  const rows = await rpc('cloud_get', { p_code: cloudRecordKey(code, slot) });
  const row = Array.isArray(rows) ? rows[0] : rows;
  return row && row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? row.payload
    : null;
}

export async function pullCloudSave(options = {}) {
  if (!configured()) return null;
  if (!state.code) throw new Error('Ative a sincronização primeiro.');
  if (busy) throw new Error('Já existe uma sincronização em andamento.');
  const slot = normalizeSlot(options.slot);
  const code = state.code;
  busy = true;
  if (activeSlot() === slot) emit({ status: 'syncing', error: '' });
  try {
    const data = await fetchRemote(slot, code);
    // The operation belongs to a code and a slot captured at start. If the
    // player changed either one, this result must not alter UI state.
    if (state.code === code && activeSlot() === slot) {
      emit({ status: 'connected', hasRemote: !!data, error: '' });
    }
    return data;
  } catch (e) {
    if (state.code === code && activeSlot() === slot) {
      emit({ status: 'error', error: e.message || 'Falha ao ler o save da nuvem.' });
    }
    throw e;
  } finally {
    busy = false;
  }
}

export async function pushCloudSave(options = {}) {
  if (!configured()) return false;
  if (!state.code) throw new Error('Ative a sincronização primeiro.');
  const slot = normalizeSlot(options.slot);
  const code = state.code;
  const json = localSaveJSON(slot);
  if (!json) throw new Error('Ainda não há um save local para enviar.');
  let data;
  try { data = JSON.parse(json); } catch (e) { data = null; }
  if (!data || typeof data !== 'object') throw new Error('O save local está inválido.');
  if (busy) return false;
  const force = !!options.force;
  const localAt = Number(data.savedAt) || Date.now();
  busy = true;
  if (activeSlot() === slot) emit({ status: 'syncing', error: '' });
  try {
    const params = {
      p_code: cloudRecordKey(code, slot),
      p_payload: data,
      p_saved_at: localAt
    };
    // Only sent when the player explicitly chooses to keep the local copy.
    // Normal saves respect the server-side "never go back in time" guard.
    if (force) params.p_force = true;
    const effective = Number(await rpc('cloud_put', params));
    if (!force && Number.isFinite(effective) && effective > localAt) {
      // Another device stored a newer save while this one was playing. Keep
      // it and let the player decide instead of silently overwriting it.
      const remote = await fetchRemote(slot, code);
      if (state.code === code) setPendingRemote(remote, slot);
      return false;
    }
    if (state.code === code && activeSlot() === slot) {
      emit({ status: 'connected', lastSync: Date.now(), hasRemote: true, error: '' });
    }
    return true;
  } catch (e) {
    if (state.code === code && activeSlot() === slot) {
      emit({ status: 'error', error: e.message || 'Falha ao enviar o save.' });
    }
    throw e;
  } finally {
    busy = false;
  }
}

export async function deleteCloudSave(options = {}) {
  if (!configured()) return false;
  if (!state.code) return true;
  const code = state.code;
  const slot = normalizeSlot(options.slot);
  const recordKey = cloudRecordKey(code, slot);
  if (activeSlot() === slot) emit({ status: 'syncing', error: '' });
  try {
    await rpc('cloud_delete', { p_code: recordKey });
    if (state.code === code && activeSlot() === slot) {
      emit({ status: 'connected', hasRemote: false, error: '' });
    }
    return true;
  } catch (e) {
    if (e.status === 404) {
      if (activeSlot() === slot) emit({ status: 'connected', hasRemote: false, error: '' });
      return true;
    }
    if (activeSlot() === slot) emit({ status: 'error', error: e.message || 'Falha ao apagar o save da nuvem.' });
    return false;
  }
}

export function setPendingRemote(data, slot = activeSlot()) {
  const requestedSlot = normalizeSlot(slot);
  if (activeSlot() !== requestedSlot) {
    clearPendingRemote();
    return;
  }
  pendingRemote = data && typeof data === 'object' ? data : null;
  pendingRemoteSlot = pendingRemote ? requestedSlot : null;
  clearTimeout(saveTimer);
  saveTimer = null;
  emit({ status: pendingRemote ? 'conflict' : 'connected', error: '' });
}
export function takePendingRemote(slot = activeSlot()) {
  const requestedSlot = normalizeSlot(slot);
  if (pendingRemote && pendingRemoteSlot !== requestedSlot) return null;
  const data = pendingRemote;
  pendingRemote = null;
  pendingRemoteSlot = null;
  if (state.status === 'conflict') emit({ status: 'connected', error: '' });
  return data;
}
export function clearPendingRemote() {
  pendingRemote = null;
  pendingRemoteSlot = null;
  if (state.status === 'conflict') emit({ status: 'connected', error: '' });
}

// Debounced autosave. Only runs while configured, enabled and with a code.
export function scheduleCloudSave(delay = 6000) {
  if (!configured() || !state.auto || !state.code) return;
  const slot = activeSlot();
  if (cloudDeletePending(slot)) return;
  if (state.status === 'conflict' || state.status === 'syncing') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!state.auto || !state.code || state.status === 'conflict') return;
    if (activeSlot() !== slot) return;
    pushCloudSave({ slot }).catch(() => { /* surfaced in the settings panel */ });
  }, delay);
}
