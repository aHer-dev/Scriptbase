/**
 * core/block-types.js – Block-Definitionen
 * ==========================================
 * Alle verfügbaren Block-Typen + Factory für neue Blöcke.
 * Reine Daten – kein UI, kein DOM.
 *
 * Neuen Block-Typ hinzufügen?
 *   1. Hier in BLOCK_TYPES + DEFAULTS + ALL_BLOCK_TYPES eintragen.
 *   2. editor/blocks.js: Render-Funktion hinzufügen.
 *   3. exporter/exporter.js: HTML-Export-Funktion hinzufügen.
 *
 * Abhängigkeiten: core/utils.js
 */

import { uid, now } from "./utils.js";

// ── Block-Typen (Konstanten gegen Tippfehler) ──────────────────────
export const BLOCK_TYPES = {
  TEXT:         "text",
  HEADING:      "heading",
  IMAGE:        "image",
  YOUTUBE:      "youtube",
  TABLE:        "table",
  LIST:         "list",
  DIVIDER:      "divider",
  // Lern-Boxen
  LERNZIELE:    "lernziele",    // grüne Lernziel-Box am Kapitelstart
  MERKE:        "merke",
  ESELSBRUECKE: "eselsbruecke", // gelb, wie Merke aber eigenes Label
  KLINIK:       "klinik",
  TIPP:         "tipp",
  INFO:         "info",         // hellblaue neutrale Hinweis-Box
  AUFGABE:      "aufgabe",
  MUSKEL:       "muskel",       // strukturiertes Anatomie-Datenblatt
  REFLEXION:    "reflexion",    // Reflexionsfrage am Kapitelende
  // Interaktion
  QUIZ:         "quiz",         // MC, eine richtige Antwort
  QUIZ_MULTI:   "quiz_multi",   // MC, mehrere richtige Antworten
  TRUE_FALSE:   "true_false",   // Wahr / Falsch
  LUECKE:       "luecke",       // Lückentext (___ als Platzhalter)
  ZUORDNUNG:    "zuordnung",    // Matching: links ↔ rechts
  HOTSPOT:      "hotspot",      // Bildklick: Struktur auf Bild anklicken
  CHECKLISTE:   "checkliste",   // Punkte, die der Lernende selbst abhakt
  AUSWERTUNG:   "auswertung",   // Lernrückmeldung: wertet die Fragen des Kurses aus
};

// Wertung einer Frage (Schritt 14c). "graded" zählt zur Punktzahl und ist
// Pflicht, "practice" ist Pflicht ohne Punkte, "optional" weder noch.
// Fehlt das Feld (ältere Kurse), gilt "graded" - siehe player/assessment.js.
export const SCORING = Object.freeze({ GRADED: "graded", PRACTICE: "practice", OPTIONAL: "optional" });

// ── Standard-Daten pro Block-Typ ───────────────────────────────────
const DEFAULTS = {
  [BLOCK_TYPES.TEXT]:         { content: "" },
  [BLOCK_TYPES.HEADING]:      { content: "", level: 2 },
  [BLOCK_TYPES.IMAGE]:        { src: "", alt: "", caption: "", decorative: false },
  [BLOCK_TYPES.YOUTUBE]:      { url: "", title: "" },
  [BLOCK_TYPES.TABLE]:        { rows: [["", ""], ["", ""]] },
  [BLOCK_TYPES.LIST]:         { items: [""], ordered: false },
  [BLOCK_TYPES.DIVIDER]:      {},
  [BLOCK_TYPES.LERNZIELE]:    { content: "" },
  [BLOCK_TYPES.MERKE]:        { content: "" },
  [BLOCK_TYPES.ESELSBRUECKE]: { content: "" },
  [BLOCK_TYPES.KLINIK]:       { title: "", content: "" },
  [BLOCK_TYPES.TIPP]:         { content: "" },
  [BLOCK_TYPES.INFO]:         { title: "", content: "" },
  [BLOCK_TYPES.AUFGABE]:      { content: "", solution: "" },
  [BLOCK_TYPES.MUSKEL]:       { name: "", ursprung: "", ansatz: "", funktion: "", innervation: "" },
  [BLOCK_TYPES.REFLEXION]:    { content: "" },
  // explanation/optionFeedback: Rueckmeldung NACH dem Antworten (Schritt 14a).
  // "explanation" gilt fuer die ganze Frage und erscheint unabhaengig von der
  // Wahl, "optionFeedback" liegt parallel zu "options" und erscheint nur zur
  // tatsaechlich gewaehlten Antwort. Beide leer = kein Feedback, wie bisher.
  // hint/optionHints/pairHints (und hotspots[i].hint): Tipp nach dem ersten
  // Fehlversuch. Ist irgendein Tipp hinterlegt, gibt es einen zweiten Versuch;
  // ohne Tipp bleibt es bei einem Versuch. shuffle: Antworten im Kurs mischen.
  // scoring/area (Schritt 14c): Wertung (siehe SCORING) und Lernbereich, nach
  // dem die Lernrückmeldung zusammenfasst.
  // recallRef (Schritt 14e): Block-ID eines Merksatzes (Merke/Eselsbrücke).
  // Wer die Lösung angesehen hat, bekommt ihn zum Nachlesen angeboten, bevor
  // die Aufgabe noch einmal von vorn beginnt. Leer = kein Verweis.
  [BLOCK_TYPES.QUIZ]:         { question: "", options: ["", "", "", ""], correct: 0, explanation: "", optionFeedback: [], hint: "", optionHints: [], shuffle: false, scoring: SCORING.GRADED, area: "", recallRef: "" },
  [BLOCK_TYPES.QUIZ_MULTI]:   { question: "", options: ["", "", "", ""], correct: [0], explanation: "", optionFeedback: [], hint: "", optionHints: [], shuffle: false, scoring: SCORING.GRADED, area: "", recallRef: "" },
  [BLOCK_TYPES.TRUE_FALSE]:   { statement: "", correct: true, explanation: "", hint: "", scoring: SCORING.GRADED, area: "", recallRef: "" },
  [BLOCK_TYPES.LUECKE]:       { text: "___", blanks: [""], explanation: "", hint: "", scoring: SCORING.GRADED, area: "", recallRef: "" },
  [BLOCK_TYPES.ZUORDNUNG]:    { pairs: [{ left: "", right: "" }, { left: "", right: "" }], explanation: "", hint: "", pairHints: [], scoring: SCORING.GRADED, area: "", recallRef: "" },
  [BLOCK_TYPES.HOTSPOT]:      { question: "", src: "", hotspots: [], correct: "", explanation: "", hint: "", scoring: SCORING.GRADED, area: "", recallRef: "" },
  [BLOCK_TYPES.CHECKLISTE]:   { title: "", items: [""] },
  [BLOCK_TYPES.AUSWERTUNG]:   { content: "" },
};

/** Blocktypen, die als beantwortbare Frage zählen. */
export const QUESTION_BLOCK_TYPES = new Set([
  BLOCK_TYPES.QUIZ, BLOCK_TYPES.QUIZ_MULTI, BLOCK_TYPES.TRUE_FALSE,
  BLOCK_TYPES.LUECKE, BLOCK_TYPES.ZUORDNUNG, BLOCK_TYPES.HOTSPOT,
]);

/**
 * Wertung einer Frage. Unbekannte oder fehlende Werte gelten als "graded" -
 * so rechnen ältere Kurse unverändert weiter.
 * @param {object} block
 * @returns {"graded"|"practice"|"optional"}
 */
export function scoringOf(block) {
  return block?.scoring === SCORING.PRACTICE || block?.scoring === SCORING.OPTIONAL
    ? block.scoring : SCORING.GRADED;
}

// ── UI-Metadaten (für die Block-Palette rechts) ────────────────────
export const ALL_BLOCK_TYPES = [
  // Inhalt
  { type: BLOCK_TYPES.TEXT,         label: "Text",            icon: "type",             group: "inhalt" },
  { type: BLOCK_TYPES.HEADING,      label: "Überschrift",     icon: "heading-1",        group: "inhalt" },
  { type: BLOCK_TYPES.IMAGE,        label: "Bild",            icon: "image",            group: "inhalt" },
  { type: BLOCK_TYPES.YOUTUBE,      label: "YouTube",         icon: "video",            group: "inhalt" },
  { type: BLOCK_TYPES.TABLE,        label: "Tabelle",         icon: "table",            group: "inhalt" },
  { type: BLOCK_TYPES.LIST,         label: "Liste",           icon: "list",             group: "inhalt" },
  { type: BLOCK_TYPES.DIVIDER,      label: "Trenner",         icon: "minus",            group: "inhalt" },
  { type: BLOCK_TYPES.MUSKEL,       label: "Muskeldatenblatt",icon: "activity",         group: "inhalt" },
  // Lern-Boxen
  { type: BLOCK_TYPES.LERNZIELE,    label: "Lernziele",       icon: "target",           group: "lernbox" },
  { type: BLOCK_TYPES.MERKE,        label: "Merke",           icon: "pin",              group: "lernbox" },
  { type: BLOCK_TYPES.ESELSBRUECKE, label: "Eselsbrücke",     icon: "zap",              group: "lernbox" },
  { type: BLOCK_TYPES.KLINIK,       label: "Klinik",          icon: "stethoscope",      group: "lernbox" },
  { type: BLOCK_TYPES.INFO,         label: "Info",            icon: "info",             group: "lernbox" },
  { type: BLOCK_TYPES.TIPP,         label: "Tipp",            icon: "lightbulb",        group: "lernbox" },
  { type: BLOCK_TYPES.AUFGABE,      label: "Aufgabe",         icon: "check-square",     group: "lernbox" },
  { type: BLOCK_TYPES.REFLEXION,    label: "Reflexion",       icon: "message-circle",   group: "lernbox" },
  // Interaktion
  { type: BLOCK_TYPES.QUIZ,         label: "MC (1 richtig)",  icon: "help-circle",      group: "interaktion" },
  { type: BLOCK_TYPES.QUIZ_MULTI,   label: "MC (mehrere)",    icon: "list-checks",      group: "interaktion" },
  { type: BLOCK_TYPES.TRUE_FALSE,   label: "Wahr / Falsch",   icon: "toggle-left",      group: "interaktion" },
  { type: BLOCK_TYPES.LUECKE,       label: "Lückentext",      icon: "underline",        group: "interaktion" },
  { type: BLOCK_TYPES.ZUORDNUNG,    label: "Zuordnung",       icon: "arrow-left-right", group: "interaktion" },
  { type: BLOCK_TYPES.HOTSPOT,      label: "Bildklick",       icon: "crosshair",        group: "interaktion" },
  { type: BLOCK_TYPES.CHECKLISTE,   label: "Checkliste",      icon: "list-todo",        group: "interaktion" },
  { type: BLOCK_TYPES.AUSWERTUNG,   label: "Lernrückmeldung", icon: "chart-column",     group: "interaktion" },
];

// ── Factory ────────────────────────────────────────────────────────

/**
 * Erzeugt einen neuen Block mit Standard-Daten.
 * @param {string} type - einer der BLOCK_TYPES Werte
 * @returns {object} Block-Objekt
 */
export function createBlock(type) {
  if (!(type in DEFAULTS)) {
    throw new Error(`Unbekannter Block-Typ: ${type}`);
  }
  return {
    id: uid("block"),
    type,
    createdAt: now(),
    ...DEFAULTS[type],
  };
}

/**
 * Alt-Text, der tatsächlich ausgegeben werden soll: dekorative Bilder
 * (Schritt 10, Prüfkriterium Bild-Eigenschaften) sind für Screenreader
 * absichtlich leer (alt="" ist die korrekte HTML-Semantik dafür), egal
 * was zuvor als Alt-Text gespeichert war. Zentral hier statt in Editor-
 * UND Export-Renderer einzeln dieselbe Bedingung duplizieren.
 * @param {object} block - Bild-Block
 * @returns {string}
 */
export function effectiveImageAlt(block) {
  return block.decorative ? "" : (block.alt || "");
}

/**
 * Prüft ob ein String ein gültiger Block-Typ ist.
 * @param {string} type
 * @returns {boolean}
 */
export function isValidBlockType(type) {
  return type in DEFAULTS;
}
