/** Small local-only persistence layer. No server and no analytics. */

const DB_NAME = "punyanumodana-web";
const DB_VERSION = 1;
const STORE = "files";
const TEMPLATE_KEY = "custom-template";
const ACTIVATION_KEY = "activation-token";
const REF_PREFIX = "ref-";

const memory = new Map();

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB නොමැත"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    let settled = false;
    const finish = (callback, value) => {
      if (settled) {
        if (value && typeof value.close === "function") value.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

async function withStore(mode, callback) {
  const db = await openDatabase();
  let settled = false;
  let transaction;
  try {
    transaction = db.transaction(STORE, mode);
    const store = transaction.objectStore(STORE);
    // Resolve only once the transaction has finished: closing the database
    // while a request is still pending would abort it and leave the caller
    // waiting forever. A transaction that already completed is fine.
    const done = new Promise((resolve, reject) => {
      transaction.oncomplete = () => {
        settled = true;
        resolve();
      };
      transaction.onerror = () => {
        const error = transaction.error || new Error("IndexedDB transaction failed");
        if (settled) return;
        settled = true;
        reject(error);
      };
      transaction.onabort = () => {
        if (settled) return;
        settled = true;
        reject(transaction.error || new Error("IndexedDB transaction aborted"));
      };
    });
    const value = await callback(store);
    if (!settled) await done;
    return value;
  } finally {
    db.close();
  }
}

export async function saveCustomTemplate(blob) {
  memory.set(TEMPLATE_KEY, blob);
  try {
    await withStore("readwrite", (store) => requestResult(store.put(blob, TEMPLATE_KEY)));
    localStorage.setItem("pnm.web.templateMode", "custom");
    return true;
  } catch (error) {
    // Keep the in-memory copy for this session; the generated receipt still works.
    return false;
  }
}

export async function loadCustomTemplate() {
  if (memory.has(TEMPLATE_KEY)) return memory.get(TEMPLATE_KEY);
  try {
    const value = await withStore("readonly", (store) => requestResult(store.get(TEMPLATE_KEY)));
    if (value) memory.set(TEMPLATE_KEY, value);
    return value || null;
  } catch (error) {
    return null;
  }
}

export async function clearCustomTemplate() {
  memory.delete(TEMPLATE_KEY);
  try {
    await withStore("readwrite", (store) => requestResult(store.delete(TEMPLATE_KEY)));
  } catch (error) {
    // Nothing to clear.
  }
}

/**
 * The three reference images stay on the device (IndexedDB) so a poster can be
 * finished after a reload or an iOS storage eviction. They are never uploaded.
 */
export async function saveReferencePhoto(slot, blob) {
  if (!blob) return false;
  const key = REF_PREFIX + slot;
  try {
    await withStore("readwrite", (store) => requestResult(store.put(blob, key)));
    return true;
  } catch (error) {
    return false;
  }
}

export async function loadReferencePhoto(slot) {
  try {
    const value = await withStore("readonly", (store) => requestResult(store.get(REF_PREFIX + slot)));
    return value || null;
  } catch (error) {
    return null;
  }
}

export async function clearReferencePhoto(slot) {
  try {
    await withStore("readwrite", (store) => requestResult(store.delete(REF_PREFIX + slot)));
  } catch (error) {
    // Nothing to clear.
  }
}

/**
 * Redundant activation backup. The token contains only the request key and its
 * public approval; it is still verified cryptographically before use.
 */
export async function saveActivationBackup(token) {
  if (!token) return false;
  memory.set(ACTIVATION_KEY, token);
  try {
    await withStore("readwrite", (store) => requestResult(store.put(token, ACTIVATION_KEY)));
    return true;
  } catch (error) {
    return false;
  }
}

export async function loadActivationBackup() {
  if (memory.has(ACTIVATION_KEY)) return memory.get(ACTIVATION_KEY);
  try {
    const value = await withStore("readonly", (store) => requestResult(store.get(ACTIVATION_KEY)));
    if (value) memory.set(ACTIVATION_KEY, value);
    return value || "";
  } catch (error) {
    return "";
  }
}

export async function clearActivationBackup() {
  memory.delete(ACTIVATION_KEY);
  try {
    await withStore("readwrite", (store) => requestResult(store.delete(ACTIVATION_KEY)));
  } catch (error) {
    // Nothing to clear.
  }
}

const defaults = {
  requestKey: "",
  approval: "",
  region: { left: 0.055, top: 0.548, right: 0.945, bottom: 0.87 },
  templateMode: "builtin",
  installSeen: "0",
  titleVariant: "title1",
  styleVariant: "serene"
};

export function readSetting(key, fallback = "") {
  try {
    const value = localStorage.getItem("pnm.web." + key);
    return value == null ? fallback : value;
  } catch (error) {
    return fallback;
  }
}

export function writeSetting(key, value) {
  try {
    localStorage.setItem("pnm.web." + key, String(value));
    return true;
  } catch (error) {
    return false;
  }
}

export function removeSetting(key) {
  try {
    localStorage.removeItem("pnm.web." + key);
  } catch (error) {
    // Ignore storage restrictions (for example private browsing).
  }
}

export function readRegion() {
  try {
    const parsed = JSON.parse(readSetting("region", ""));
    if (!parsed) return { ...defaults.region };
    const region = {
      left: Number(parsed.left),
      top: Number(parsed.top),
      right: Number(parsed.right),
      bottom: Number(parsed.bottom)
    };
    if (![region.left, region.top, region.right, region.bottom].every(Number.isFinite)) {
      return { ...defaults.region };
    }
    return normalizeRegion(region);
  } catch (error) {
    return { ...defaults.region };
  }
}

export function writeRegion(region) {
  return writeSetting("region", JSON.stringify(normalizeRegion(region)));
}

export function normalizeRegion(region) {
  const minWidth = 0.18;
  const minHeight = 0.07;
  let left = Math.min(Math.max(Number(region.left) || 0, 0), 0.999);
  let top = Math.min(Math.max(Number(region.top) || 0, 0), 0.999);
  let right = Math.min(Math.max(Number(region.right) || 0, 0.001), 1);
  let bottom = Math.min(Math.max(Number(region.bottom) || 0, 0.001), 1);
  if (right - left < minWidth) right = Math.min(1, left + minWidth);
  if (bottom - top < minHeight) bottom = Math.min(1, top + minHeight);
  if (right - left < minWidth) left = Math.max(0, right - minWidth);
  if (bottom - top < minHeight) top = Math.max(0, bottom - minHeight);
  return { left, top, right, bottom };
}

export function defaultRegion() {
  return { ...defaults.region };
}

export function getRequestKey() {
  return readSetting("requestKey", "");
}

export function setRequestKey(value) {
  return writeSetting("requestKey", value);
}

export function getApproval() {
  return readSetting("approval", "");
}

export function setApproval(value) {
  return writeSetting("approval", value);
}

export function getInstallSeen() {
  return readSetting("installSeen", "0") === "1";
}

export function setInstallSeen() {
  writeSetting("installSeen", "1");
}

export function getTemplateMode() {
  return readSetting("templateMode", "builtin");
}

export function setTemplateMode(mode) {
  writeSetting("templateMode", mode);
}

export function getTitleVariant() {
  return readSetting("titleVariant", defaults.titleVariant);
}

export function setTitleVariant(variant) {
  writeSetting("titleVariant", variant);
}

export function getStyleVariant() {
  return readSetting("styleVariant", defaults.styleVariant);
}

export function setStyleVariant(variant) {
  writeSetting("styleVariant", variant);
}

export function supportsPersistentStorage() {
  return "indexedDB" in window && "localStorage" in window;
}
