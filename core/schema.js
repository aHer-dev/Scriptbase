/**
 * core/schema.js – Kursschema-Validierung
 * ==========================================
 * Prüft, ob ein Objekt strukturell ein ladbarer Kurs ist: Arrays, IDs,
 * Blocktypen, ein paar kritische Datentypen/Zahlenbereiche und Pflichtfelder.
 *
 * Reine Struktur-/Sicherheitsprüfung ("darf das geladen werden, ohne die
 * App zum Absturz zu bringen oder den State zu verderben?") - KEINE
 * inhaltliche/pädagogische Prüfung ("ist der Kurs vollständig und
 * exportierbar?"). Letzteres ist core/validation.js (Schritt 12).
 *
 * Optionale Felder (design/scorm/pageChrome fehlen z.B. in älteren Exporten)
 * werden nur geprüft WENN vorhanden, nicht erzwungen - core/migrations.js
 * ergänzt fehlende Defaults. Wer harte Fehler will, bekommt sie nur für
 * Felder, ohne die die App tatsächlich nicht sicher weiterarbeiten kann.
 *
 * Abhängigkeiten: core/block-types.js
 */

import { isValidBlockType } from "./block-types.js";

/**
 * @param {*} course
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateCourse(course) {
  const errors = [];
  const fail = msg => errors.push(msg);

  if (!course || typeof course !== "object" || Array.isArray(course)) {
    return { valid: false, errors: ["Kurs ist kein Objekt."] };
  }
  if (typeof course.id !== "string" || !course.id) fail("course.id fehlt oder ist kein String.");
  if (typeof course.title !== "string") fail("course.title fehlt oder ist kein String.");

  if (!Array.isArray(course.chapters)) {
    fail("course.chapters ist kein Array.");
    return { valid: false, errors };
  }

  // Block-IDs muessen KURSWEIT eindeutig sein, nicht nur innerhalb eines
  // Kapitels: player/assessment.js#collectQuestionIds() zieht die IDs aller
  // Kapitel in EINE flache Liste, und exporter/scorm-runtime.js fuehrt
  // Antworten unter genau dieser ID. Zwei gleichnamige Fragen in
  // verschiedenen Kapiteln teilen sich sonst einen Antwort-Slot - das
  // Beantworten der einen wuerde die andere mitbewerten.
  const seenChapterIds = new Set();
  const seenBlockIds = new Set();
  course.chapters.forEach((ch, ci) => validateChapter(ch, ci, seenChapterIds, seenBlockIds, fail));

  if (course.design !== undefined) validateOptionalObject(course.design, "course.design", fail);
  if (course.scorm !== undefined) validateOptionalObject(course.scorm, "course.scorm", fail);
  if (course.pageChrome !== undefined) validateOptionalObject(course.pageChrome, "course.pageChrome", fail);

  return { valid: errors.length === 0, errors };
}

function validateOptionalObject(value, label, fail) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(`${label} ist gesetzt, aber kein Objekt.`);
  }
}

function validateChapter(ch, ci, seenChapterIds, seenBlockIds, fail) {
  const loc = `chapters[${ci}]`;
  if (!ch || typeof ch !== "object") { fail(`${loc} ist kein Objekt.`); return; }

  if (typeof ch.id !== "string" || !ch.id) fail(`${loc}.id fehlt oder ist kein String.`);
  else if (seenChapterIds.has(ch.id)) fail(`${loc}.id "${ch.id}" ist nicht eindeutig.`);
  else seenChapterIds.add(ch.id);

  if (typeof ch.title !== "string") fail(`${loc}.title fehlt oder ist kein String.`);
  if (typeof ch.order !== "number" || !Number.isFinite(ch.order)) fail(`${loc}.order fehlt oder ist keine Zahl.`);

  if (!Array.isArray(ch.blocks)) { fail(`${loc}.blocks ist kein Array.`); return; }

  ch.blocks.forEach((b, bi) => validateBlock(b, `${loc}.blocks[${bi}]`, seenBlockIds, fail));
}

function validateBlock(block, loc, seenBlockIds, fail) {
  if (!block || typeof block !== "object") { fail(`${loc} ist kein Objekt.`); return; }

  if (typeof block.id !== "string" || !block.id) fail(`${loc}.id fehlt oder ist kein String.`);
  else if (seenBlockIds.has(block.id)) fail(`${loc}.id "${block.id}" ist nicht eindeutig.`);
  else seenBlockIds.add(block.id);

  if (!isValidBlockType(block.type)) {
    fail(`${loc}.type "${block.type}" ist kein bekannter Blocktyp.`);
    return; // Feldpruefung pro Typ macht ohne bekannten Typ keinen Sinn
  }

  validateBlockFields(block, loc, fail);
}

/** Prüft nur Felder, deren falscher Wert Renderer/Exporter zum Absturz bringen könnte. */
function validateBlockFields(block, loc, fail) {
  // optionFeedback liegt parallel zu options (Schritt 14a). Ein laengeres
  // Array hiesse, dass Rueckmeldungen zu Antworten existieren, die es nicht
  // gibt - beim Export wuerden sie stillschweigend verschluckt.
  if (Array.isArray(block.optionFeedback) && Array.isArray(block.options) &&
      block.optionFeedback.length > block.options.length) {
    fail(`${loc}.optionFeedback hat mehr Eintraege als options.`);
  }
  if (Array.isArray(block.optionHints) && Array.isArray(block.options) &&
      block.optionHints.length > block.options.length) {
    fail(`${loc}.optionHints hat mehr Eintraege als options.`);
  }
  if (Array.isArray(block.pairHints) && Array.isArray(block.pairs) &&
      block.pairHints.length > block.pairs.length) {
    fail(`${loc}.pairHints hat mehr Eintraege als pairs.`);
  }

  switch (block.type) {
    case "heading":
      if (block.level !== undefined && (!Number.isInteger(block.level) || block.level < 1 || block.level > 6)) {
        fail(`${loc}.level muss eine ganze Zahl zwischen 1 und 6 sein.`);
      }
      break;

    case "quiz":
      if (Array.isArray(block.options) && block.correct !== undefined &&
          (!Number.isInteger(block.correct) || block.correct < 0 || block.correct >= block.options.length)) {
        fail(`${loc}.correct liegt ausserhalb der Options-Liste.`);
      }
      break;

    case "quiz_multi":
      if (Array.isArray(block.options) && Array.isArray(block.correct)) {
        block.correct.forEach((c, i) => {
          if (!Number.isInteger(c) || c < 0 || c >= block.options.length) {
            fail(`${loc}.correct[${i}] liegt ausserhalb der Options-Liste.`);
          }
        });
      }
      break;

    case "hotspot":
      (block.hotspots || []).forEach((hs, i) => {
        if (typeof hs?.x === "number" && (hs.x < 0 || hs.x > 100)) fail(`${loc}.hotspots[${i}].x liegt ausserhalb 0-100.`);
        if (typeof hs?.y === "number" && (hs.y < 0 || hs.y > 100)) fail(`${loc}.hotspots[${i}].y liegt ausserhalb 0-100.`);
      });
      break;
  }
}
