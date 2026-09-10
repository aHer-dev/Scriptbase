/**
 * storage/database.js – IndexedDB-Basiszugriff
 * ================================================
 * Duenner Wrapper um die IndexedDB-Callback-API. Kennt drei Object-Stores:
 *   documents  - der aktuelle Kurs (siehe storage/projects.js)
 *   assets     - Bild-Blobs, referenziert per assetId (siehe storage/assets.js)
 *   recovery   - zuletzt fehlgeschlagene/unbekannte Rohdaten (Schritt 02/05)
 *
 * Warum IndexedDB statt localStorage (Schritt 05, Bugfund F02): localStorage
 * ist synchron, string-only und pro Origin auf wenige MB begrenzt - ein
 * Kurs mit eingebetteten Bildern als Data-URI ueberschreitet das schnell
 * (siehe Review: 23,4 MB serialisierter Payload -> QuotaExceededError).
 * IndexedDB speichert Blobs direkt und hat ein deutlich groesseres,
 * browserabhaengiges Kontingent.
 *
 * Abhängigkeiten: keine
 */

const DB_NAME    = "scriptbase";
const DB_VERSION = 1;
export const STORES = Object.freeze({
  DOCUMENTS: "documents",
  ASSETS:    "assets",
  RECOVERY:  "recovery",
});

let dbPromise = null;

/** @returns {Promise<IDBDatabase>} */
function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in globalThis)) {
      reject(new Error("IndexedDB ist in diesem Browser nicht verfügbar."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of Object.values(STORES)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

function runTx(storeName, mode, fn) {
  return openDatabase().then(db => new Promise((resolve, reject) => {
    const tx    = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req   = fn(store);
    tx.oncomplete = () => resolve(req.result);
    tx.onerror    = () => reject(tx.error);
    tx.onabort    = () => reject(tx.error || new Error("IndexedDB-Transaktion abgebrochen."));
  }));
}

/** @returns {Promise<any>} undefined wenn kein Eintrag vorhanden */
export function idbGet(storeName, key) {
  return runTx(storeName, "readonly", store => store.get(key));
}

/** @returns {Promise<void>} */
export function idbSet(storeName, key, value) {
  return runTx(storeName, "readwrite", store => store.put(value, key));
}

/** @returns {Promise<void>} */
export function idbDelete(storeName, key) {
  return runTx(storeName, "readwrite", store => store.delete(key));
}

/** @returns {Promise<IDBValidKey[]>} */
export function idbKeys(storeName) {
  return runTx(storeName, "readonly", store => store.getAllKeys());
}

/**
 * NUR für Tests: schließt die aktuelle Verbindung und löscht die Datenbank
 * vollständig, damit jeder Testfall mit einem leeren Store startet (siehe
 * tests/helpers/indexeddb-node.js). Produktivcode ruft das nie auf.
 * @returns {Promise<void>}
 */
export async function resetForTests() {
  const db = await dbPromise?.catch(() => null);
  db?.close();
  dbPromise = null;
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
    req.onblocked = () => resolve(); // sollte nach db?.close() nicht vorkommen
  });
}
