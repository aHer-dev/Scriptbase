/**
 * storage/projects.js – Kursdokument in IndexedDB (Schritt 05)
 * =================================================================
 * Ersetzt den bisherigen localStorage-Payload aus core/state.js. Ein
 * Dokument hat dieselbe Form wie zuvor ({schemaVersion, activeChapterId,
 * course}), liegt jetzt aber in IndexedDB statt als ein einziger
 * JSON-String in localStorage - das umgeht die dortige Größenbeschränkung
 * (Bugfund F02) und erlaubt, Bilder als separate Blobs zu halten
 * (siehe storage/assets.js).
 *
 * Einzelprojekt-Modell (wie bisher): genau ein aktives Dokument unter
 * einem festen Schlüssel. Mehrere Projekte parallel sind nicht Teil dieses
 * Schritts.
 *
 * Abhängigkeiten: storage/database.js, config.js
 */

import { idbGet, idbSet, idbDelete, STORES } from "./database.js";
import { APP } from "../config.js";

const DOC_KEY = "current";

/** @returns {Promise<{schemaVersion:number, activeChapterId:string|null, course:object}|undefined>} */
export function loadDocument() {
  return idbGet(STORES.DOCUMENTS, DOC_KEY);
}

/** @returns {Promise<void>} */
export function saveDocument(doc) {
  return idbSet(STORES.DOCUMENTS, DOC_KEY, doc);
}

export function deleteDocument() {
  return idbDelete(STORES.DOCUMENTS, DOC_KEY);
}

/**
 * Hebt ein fehlgeschlagenes/unbekanntes Dokument zur Wiederherstellung auf
 * (siehe app.js#showRecoveryView, Schritt 02) - unabhängig vom Hauptdokument,
 * damit ein späterer erfolgreicher Save es nicht überschreibt.
 */
export function saveRecoverySnapshot(payload) {
  return idbSet(STORES.RECOVERY, "last", payload);
}

/**
 * Einmalige Migration aus dem alten localStorage-Format (vor Schritt 05).
 * Läuft nur, wenn IndexedDB noch kein Dokument hat, aber localStorage den
 * alten Schlüssel noch enthält - sonst wäre jeder Start ein Migrationsversuch.
 * Der alte localStorage-Eintrag bleibt bestehen (harmlos, kein Störfaktor),
 * bis die Übernahme nachweislich funktioniert hat.
 *
 * @returns {{schemaVersion:number, activeChapterId:string|null, course:object}|null}
 *          das rohe (noch nicht bereinigte/validierte) Legacy-Dokument, oder
 *          null wenn nichts zu migrieren war.
 */
export function readLegacyLocalStorageDocument() {
  let raw;
  try {
    raw = localStorage.getItem(APP.storageKey);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null; // kaputtes altes JSON - core/state.js behandelt das wie jeden "corrupted"-Fall
  }
}

export function clearLegacyLocalStorageDocument() {
  try { localStorage.removeItem(APP.storageKey); } catch { /* ignore */ }
}
