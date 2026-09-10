/**
 * tests/helpers/storage-shim.js – Minimaler localStorage/sessionStorage-Ersatz fuer Node
 * ==========================================================================================
 * core/state.js liest beim Modul-Import synchron aus `localStorage` (Zeile 24: der
 * Mode-Default). Ein Test, der core/state.js dynamisch importiert, muss diesen Shim
 * daher VOR dem `import()`-Aufruf installieren - ein statisches `import` wuerde vor
 * jedem Setup-Code ausgefuehrt.
 */

function createStorageShim() {
  const map = new Map();
  return {
    getItem(key)        { return map.has(key) ? map.get(key) : null; },
    setItem(key, value)  { map.set(String(key), String(value)); },
    removeItem(key)      { map.delete(key); },
    clear()              { map.clear(); },
    key(i)               { return Array.from(map.keys())[i] ?? null; },
    get length()          { return map.size; },
  };
}

/** Installiert frische, isolierte Storage-Objekte als globalThis.localStorage/sessionStorage. */
export function installGlobalStorageShims() {
  globalThis.localStorage = createStorageShim();
  globalThis.sessionStorage = createStorageShim();
}
