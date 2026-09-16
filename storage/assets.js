/**
 * storage/assets.js – Medien als Blobs (Schritt 05)
 * =====================================================
 * Bildblöcke referenzieren eine stabile assetId (`asset:<id>`) statt einer
 * eingebetteten Data-URI. Die eigentlichen Bytes liegen als Blob in
 * IndexedDB (siehe storage/database.js).
 *
 * Betroffene Felder: image.src, hotspot.src (die einzigen Blocktypen mit
 * einem Bild-src - siehe core/block-types.js).
 *
 * Abhängigkeiten: storage/database.js, core/utils.js, core/block-types.js
 */

import { idbGet, idbSet, idbDelete, idbKeys, STORES } from "./database.js";
import { uid, deepClone } from "../core/utils.js";
import { BLOCK_TYPES } from "../core/block-types.js";

const ASSET_PREFIX = "asset:";
const SRC_FIELDS_BY_TYPE = {
  [BLOCK_TYPES.IMAGE]:   ["src"],
  [BLOCK_TYPES.HOTSPOT]: ["src"],
};

export function isAssetRef(src) {
  return typeof src === "string" && src.startsWith(ASSET_PREFIX);
}

export function assetIdFromRef(src) {
  return src.slice(ASSET_PREFIX.length);
}

export function assetRef(id) {
  return `${ASSET_PREFIX}${id}`;
}

/** @returns {Promise<Blob|undefined>} */
export function getAssetBlob(id) {
  return idbGet(STORES.ASSETS, id);
}

/** @returns {Promise<string>} die neue assetId */
export async function putAsset(blob, id = uid("asset")) {
  await idbSet(STORES.ASSETS, id, blob);
  return id;
}

export function deleteAsset(id) {
  revokeAssetObjectURL(id);
  return idbDelete(STORES.ASSETS, id);
}

export function listAssetIds() {
  return idbKeys(STORES.ASSETS);
}

/**
 * Sammelt alle assetId's, auf die ein Kurs verweist (ohne etwas zu verändern).
 * @param {object} course
 * @returns {string[]} eindeutige assetIds
 */
export function collectCourseAssetIds(course) {
  const ids = new Set();
  for (const chapter of course.chapters || []) {
    for (const block of chapter.blocks || []) {
      for (const field of SRC_FIELDS_BY_TYPE[block.type] || []) {
        if (isAssetRef(block[field])) ids.add(assetIdFromRef(block[field]));
      }
    }
  }
  return [...ids];
}

/**
 * Wandelt eine Data-URI (z.B. aus einem alten .sbcourse oder ZIP-Import) in
 * ein gespeichertes Asset um.
 * @param {string} dataUrl
 * @returns {Promise<string>} assetId
 */
export async function dataUrlToAsset(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  return putAsset(blob);
}

// ── Anzeige im Editor: Data-URI/Blob → temporäre Object-URL ────────────
// IndexedDB liefert Blobs, <img src> braucht einen String. Object-URLs
// werden pro assetId gecacht, damit ein Block nicht bei jedem Rendern eine
// neue anfordert (das würde alte URLs nie freigeben = Speicherleck).

const objectUrlCache = new Map();

/** @returns {Promise<string|null>} blob:-URL oder null wenn kein Asset gefunden */
export async function getAssetObjectURL(id) {
  if (objectUrlCache.has(id)) return objectUrlCache.get(id);
  const blob = await getAssetBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(id, url);
  return url;
}

export function revokeAssetObjectURL(id) {
  const url = objectUrlCache.get(id);
  if (url) { URL.revokeObjectURL(url); objectUrlCache.delete(id); }
}

// ── Kursweite Konvertierung (Import/Migration) ──────────────────────────

/**
 * Wandelt alle eingebetteten Data-URIs in einem Kurs in Assets um und
 * schreibt `asset:<id>` an ihre Stelle. Externe http(s)-URLs bleiben
 * unverändert (kein Grund, sie lokal zu duplizieren). Mutiert NICHT
 * in-place - gibt eine Kopie zurück, analog zu content/sanitize.js#sanitizeCourse().
 *
 * Verwendet von: importer/importer.js (frisch importierte Bilder kommen als
 * Data-URI aus dem ZIP), core/project-io.js (alte .sbcourse-Dateien, v1).
 *
 * @param {object} course
 * @returns {Promise<object>}
 */
export async function convertCourseDataUrisToAssets(course) {
  const copy = deepClone(course);
  for (const chapter of copy.chapters || []) {
    for (const block of chapter.blocks || []) {
      const fields = SRC_FIELDS_BY_TYPE[block.type];
      if (!fields) continue;
      for (const field of fields) {
        const value = block[field];
        if (typeof value === "string" && value.startsWith("data:")) {
          block[field] = assetRef(await dataUrlToAsset(value));
        }
      }
    }
  }
  return copy;
}

// ── Export: Asset-Referenzen → Paketdateien ─────────────────────────────

const EXT_BY_MIME = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif",
  "image/webp": "webp", "image/svg+xml": "svg",
};
const MIME_BY_EXT = Object.fromEntries(Object.entries(EXT_BY_MIME).map(([m, e]) => [e, m]));

/** @returns {string} MIME-Typ für eine Dateiendung, Fallback "application/octet-stream" */
export function mimeFromExt(ext) {
  return MIME_BY_EXT[ext.toLowerCase()] || "application/octet-stream";
}

/** @returns {string} Dateiendung für einen MIME-Typ, Fallback "bin" */
export function extFromMime(mime) {
  // Bugfund: Blobs aus einer Data-URI tragen Parameter mit ("image/svg+xml;
  // charset=utf-8" - so erzeugt der Importer jedes SVG). Ohne Abschneiden
  // wurde daraus "bin", und das LMS lieferte die Datei nicht als Bild aus.
  return EXT_BY_MIME[String(mime || "").split(";")[0].trim().toLowerCase()] || "bin";
}

/**
 * Löst alle `asset:`-Referenzen eines Kurses zu echten Paketdateien auf.
 * Schreibt die Referenzen im (kopierten!) Kurs auf paketrelative Pfade um.
 * `pathPrefix` passt das an die Verzeichnistiefe des Aufrufers an: die
 * SCORM-Einzelseiten-Export (Schritt 07, index.html im Paket-Wurzel-
 * verzeichnis) braucht keinen Präfix, der mehrseitige Web-Export (Seiten
 * unter pages/) braucht "../", passend zur "../shared/..."-Konvention dort.
 * Fehlt ein Asset (sollte nicht vorkommen, aber IndexedDB kann geleert
 * worden sein), entfällt die Referenz statt eines kaputten Links.
 *
 * @param {object} course
 * @param {{pathPrefix?: string}} [opts]
 * @returns {Promise<{course: object, assetFiles: Object<string, Blob>}>}
 */
export async function extractCourseAssetsForExport(course, { pathPrefix = "" } = {}) {
  const copy = deepClone(course);
  const assetFiles = {};

  for (const chapter of copy.chapters || []) {
    for (const block of chapter.blocks || []) {
      const fields = SRC_FIELDS_BY_TYPE[block.type];
      if (!fields) continue;
      for (const field of fields) {
        const value = block[field];
        if (!isAssetRef(value)) continue;
        const id   = assetIdFromRef(value);
        const blob = await getAssetBlob(id);
        if (!blob) { block[field] = ""; continue; }
        const ext  = extFromMime(blob.type);
        const path = `assets/${id}.${ext}`;
        assetFiles[path] = blob;
        block[field] = `${pathPrefix}${path}`;
      }
    }
  }

  return { course: copy, assetFiles };
}

/**
 * Löst alle `asset:`-Referenzen EINES Blocks zu temporären blob:-URLs auf -
 * für Vorschauen (Reader-Modus, editor/reader.js), die direkt
 * exporter/block-to-html.js ohne den ZIP-Exportpfad nutzen. sanitizeUrl()
 * (content/sanitize.js) kennt das Schema "asset:" bewusst nicht (es ist kein
 * für den fertigen Export gültiges URL-Schema) - deshalb muss vor jedem
 * blockToHTML()-Aufruf außerhalb des eigentlichen Exports hierüber aufgelöst
 * werden, sonst verschwindet das Bild. Mutiert nicht in-place.
 * @param {object} block
 * @returns {Promise<object>}
 */
export async function resolveBlockAssetsForPreview(block) {
  const copy = { ...block };
  for (const field of SRC_FIELDS_BY_TYPE[block.type] || []) {
    if (isAssetRef(copy[field])) {
      copy[field] = await getAssetObjectURL(assetIdFromRef(copy[field])) || "";
    }
  }
  return copy;
}

/**
 * Wie resolveBlockAssetsForPreview(), aber für alle Blöcke eines Kapitels -
 * günstiger als eine ganze (evtl. sehr große) Kurs-Kopie, wenn nur ein
 * Kapitel gerade angezeigt wird (siehe editor/reader.js).
 * @param {object} chapter
 * @returns {Promise<object>}
 */
export async function resolveChapterAssetsForPreview(chapter) {
  return {
    ...chapter,
    blocks: await Promise.all((chapter.blocks || []).map(resolveBlockAssetsForPreview)),
  };
}

/**
 * Wie resolveChapterAssetsForPreview(), aber für den gesamten Kurs - für die
 * Reader-Vorschau seit Schritt 12 (Prüfkriterium: "Vorschau stimmt mit dem
 * tatsächlichen Paket überein"), die denselben Ein-Seiten-Renderer wie der
 * echte Export nutzt (exporter/exporter.js#buildPlayerHTMLForPreview()) und
 * dafür ALLE Kapitel auf einmal statt nur das gerade sichtbare braucht.
 * @param {object} course
 * @returns {Promise<object>}
 */
export async function resolveCourseAssetsForPreview(course) {
  return {
    ...course,
    chapters: await Promise.all((course.chapters || []).map(resolveChapterAssetsForPreview)),
  };
}
