/**
 * core/project-io.js – Projekt speichern & laden
 * ================================================
 * Exportiert den aktuellen Kurs als .sbcourse-Datei und importiert diese
 * wieder in den State.
 *
 * Formate:
 *   v1 (alt, vor Schritt 05): reines JSON, Bilder als eingebettete Data-URI.
 *        { sbVersion: 1, exportedAt: "ISO", course: {...} }
 *        Wird weiterhin gelesen (Migration: Data-URIs -> IndexedDB-Assets).
 *   v2 (neu, Schritt 05): ZIP-Container ("versionierter Container für
 *        Dokument und Medien"), document.json + assets/<id>.<ext>. Bilder
 *        bleiben als asset:<id> referenziert - keine Pfad-Umschreibung nötig,
 *        anders als beim SCORM-/Web-Export (siehe storage/assets.js).
 *        .sbcourse bleibt die Dateiendung, wie bei .docx/.pptx ist der
 *        Inhalt ein ZIP.
 *
 * Abhängigkeiten: core/state.js, core/utils.js, core/schema.js,
 *                 content/sanitize.js, storage/assets.js, vendor-loader.js
 */

import * as State from "./state.js";
import { slugify } from "./utils.js";
import { validateCourse } from "./schema.js";
import { sanitizeCourse } from "../content/sanitize.js";
import {
  collectCourseAssetIds, getAssetBlob, putAsset, mimeFromExt, extFromMime,
  convertCourseDataUrisToAssets,
} from "../storage/assets.js";
import { loadJSZip } from "../vendor-loader.js";

const CURRENT_SB_VERSION = 2;
const ZIP_MAGIC = [0x50, 0x4b]; // "PK" - erste zwei Bytes jeder ZIP-Datei

// ── Speichern ─────────────────────────────────────────────────────────

/**
 * Serialisiert den aktuellen Kurs (inkl. referenzierter Bild-Assets) als
 * ZIP-Container und triggert einen Datei-Download.
 * Dateiname: <kurs-slug>.sbcourse
 */
export async function saveProject() {
  // Ausstehende Eingaben ausdruecklich uebernehmen (Schritt 06) - kein Import
  // von flush-pending.js hier: core/ importiert bewusst nichts von ausserhalb
  // (siehe CONTEXT.md Architekturprinzip 4), daher blur()+flushPersist() inline.
  if (document.activeElement && document.activeElement !== document.body) {
    document.activeElement.blur();
    await new Promise(r => setTimeout(r, 50));
  }
  await State.flushPersist();

  const course = State.getCourse();
  if (!course) { alert("Kein Kurs zum Speichern."); return; }

  const JSZip = await loadJSZip().catch(() => null);
  if (!JSZip) { alert("Projektdatei konnte nicht gebaut werden (ZIP-Bibliothek nicht verfügbar)."); return; }

  const zip = new JSZip();
  zip.file("document.json", JSON.stringify({
    sbVersion:  CURRENT_SB_VERSION,
    exportedAt: new Date().toISOString(),
    course,
  }, null, 2));

  for (const id of collectCourseAssetIds(course)) {
    const blob = await getAssetBlob(id);
    if (!blob) continue; // Asset verschwunden (z.B. IndexedDB extern geleert) - Referenz bleibt, Datei fehlt dann eben
    const ext = extFromMime(blob.type);
    zip.file(`assets/${id}.${ext}`, blob);
  }

  const blob = await zip.generateAsync({ type: "blob" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `${slugify(course.title || "kurs") || "kurs"}.sbcourse`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── Laden ─────────────────────────────────────────────────────────────

/**
 * Liest eine .sbcourse-Datei ein (v1 JSON oder v2 ZIP) und lädt den Kurs
 * in den State.
 * @param {File} file
 * @returns {Promise<boolean>} true bei Erfolg
 */
export async function loadProjectFromFile(file) {
  if (State.getCourse()) {
    const ok = confirm(
      `Aktuellen Kurs ersetzen mit "${file.name}"?\n\nNicht gespeicherte Änderungen gehen verloren.`
    );
    if (!ok) return false;
  }

  const isZip = await looksLikeZip(file);

  let course;
  try {
    course = isZip ? await loadV2Container(file) : await loadV1Json(file);
  } catch (e) {
    console.error("Projektdatei konnte nicht gelesen werden:", e);
    alert(`"${file.name}" konnte nicht gelesen werden: ${e.message || e}`);
    return false;
  }
  if (course === null) return false; // Fehlermeldung wurde bereits gezeigt

  // Zuerst vollstaendig pruefen (Arrays, IDs, Blocktypen, Pflichtfelder) -
  // erst nach erfolgreicher Pruefung wird der aktuelle Kurs ersetzt. Ein
  // ungueltiges Objekt darf den bestehenden Kurs nie antasten (Bugfund F04-
  // Umfeld: bisher genuegte ein vorhandenes `chapters`-Feld irgendeiner Form).
  const check = validateCourse(course);
  if (!check.valid) {
    alert(
      `"${file.name}" enthält keinen gültigen Kurs und wurde nicht geladen:\n\n` +
      check.errors.slice(0, 8).join("\n") +
      (check.errors.length > 8 ? `\n… und ${check.errors.length - 8} weitere Probleme.` : "")
    );
    return false;
  }

  // Erst nach bestandener Schema-Pruefung bereinigen (F01): eine Projektdatei
  // ist eine externe Datei wie jede andere und kann Event-Attribute o.ae.
  // enthalten, unabhaengig davon, ob sie strukturell gueltig ist.
  State.setCourse(sanitizeCourse(course));
  return true;
}

// ── v1: reines JSON, Bilder als Data-URI ───────────────────────────────

async function loadV1Json(file) {
  const text = await file.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    alert(`"${file.name}" ist keine gültige .sbcourse-Datei.`);
    return null;
  }
  const course = payload?.course ?? payload;
  if (!course || typeof course !== "object") {
    alert(`"${file.name}" enthält keinen gültigen Kurs.`);
    return null;
  }
  // Alte Data-URI-Bilder vor der Schema-/Sanitize-Prüfung in Assets umwandeln
  // (Bugfund F02-Umfeld: sonst landet die grosse Data-URI direkt wieder im
  // State, statt als separater Blob in IndexedDB).
  return convertCourseDataUrisToAssets(course);
}

// ── v2: ZIP-Container mit document.json + assets/ ──────────────────────

async function loadV2Container(file) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);

  const docEntry = zip.file("document.json");
  if (!docEntry) { alert(`"${file.name}" ist kein gültiges ScriptBase-Projekt (document.json fehlt).`); return null; }

  let payload;
  try {
    payload = JSON.parse(await docEntry.async("string"));
  } catch {
    alert(`"${file.name}" enthält ein beschädigtes document.json.`);
    return null;
  }
  const course = payload?.course;
  if (!course || typeof course !== "object") {
    alert(`"${file.name}" enthält keinen gültigen Kurs.`);
    return null;
  }

  // Alle mitgelieferten Assets in IndexedDB übernehmen, unter ihrer
  // ursprünglichen id - die asset:<id>-Referenzen im Dokument bleiben
  // dadurch gültig, ganz ohne Pfad-Umschreibung.
  const assetFiles = zip.file(/^assets\//);
  for (const entry of assetFiles) {
    const match = entry.name.match(/^assets\/([^/.]+)\.([a-zA-Z0-9]+)$/);
    if (!match) continue;
    const [, id, ext] = match;
    const blob = await entry.async("blob");
    await putAsset(new Blob([blob], { type: mimeFromExt(ext) }), id);
  }

  return course;
}

// ── Helpers ──────────────────────────────────────────────────────────

/** Prüft die ersten Bytes auf die ZIP-Signatur "PK", statt anhand der Endung zu raten. */
async function looksLikeZip(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    return head[0] === ZIP_MAGIC[0] && head[1] === ZIP_MAGIC[1];
  } catch {
    return false;
  }
}
