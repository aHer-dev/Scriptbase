/**
 * content/sanitize.js – zentrale HTML-/URL-Bereinigung
 * =========================================================
 * Einzige Stelle, die Kursinhalte von gefährlichem HTML befreit: Event-
 * Attribute (onerror, onclick, ...), gefährliche URL-Protokolle
 * (javascript:, data:text/html, ...) und alles ausserhalb einer engen
 * Rich-Text-Positivliste. Wird an allen Ein-/Ausgängen aufgerufen, die Block-
 * Inhalte anfassen: Import (importer/importer.js), Einfügen/Paste
 * (editor/blocks.js), Projekt laden (core/project-io.js), Editor-Rendering
 * (editor/blocks.js) und Export (exporter/block-to-html.js).
 *
 * Nutzt DOMPurify (lokal vendort, siehe vendor/VERSIONS.md). DOMPurify
 * braucht ein DOM: im Browser liefert vendor-loader.js#loadDOMPurify() ein
 * fertiges window.DOMPurify, das per setDOMPurify() hier registriert wird
 * (siehe app.js#initApp()); Tests registrieren stattdessen eine
 * jsdom-gestuetzte Instanz (siehe tests/helpers/dompurify-node.js).
 *
 * Bewusst KEIN eigener HTML-Parser/Regex-Ansatz für die Bereinigung selbst -
 * genau das ist die Klasse von Bug, die F01 verursacht hat (Regex erkennt
 * keine verschachtelten/kodierten Attribute zuverlässig).
 *
 * Abhängigkeiten: core/utils.js (normalizeContent), core/block-types.js
 */

import { normalizeContent, deepClone } from "../core/utils.js";
import { BLOCK_TYPES } from "../core/block-types.js";

let purifyInstance = null;

/** Registriert die zu verwendende DOMPurify-Instanz. Siehe Datei-Kommentar. */
export function setDOMPurify(instance) {
  purifyInstance = instance;
}

function getPurify() {
  if (!purifyInstance) {
    throw new Error(
      "DOMPurify wurde nicht initialisiert - setDOMPurify() muss vor der ersten " +
      "Sanitize-Nutzung aufgerufen werden (siehe app.js#initApp())."
    );
  }
  return purifyInstance;
}

// Erlaubte Ziele für <a href> im Rich Text. Ohne diese Angabe faellt
// DOMPurify auf seine eigene Default-Regex zurueck, und deren "[^a-z]"-Zweig
// laesst einen fuehrenden Slash durch - "//evil.com/x" (schema-relativ, also
// faktisch "https://evil.com/x") blieb dadurch in Fliesstext, Fragen und
// Tabellenzellen erlaubt, obwohl sanitizeUrl() genau das fuer block.src
// bereits blockiert. mailto:/tel: bleiben bewusst erlaubt (waren es ueber die
// DOMPurify-Default-Regex auch bisher schon).
const SAFE_LINK_URL = /^(?:https?:\/\/|mailto:|tel:|\.{1,2}\/|\/(?![/\\])|#)/i;

// Rich-Text-Policy: Formatierung erlaubt, Struktur/Skripte nicht.
const RICH_TEXT_CONFIG = Object.freeze({
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'u', 's', 'sub', 'sup',
                 'ul', 'ol', 'li', 'a', 'code', 'blockquote', 'span'],
  ALLOWED_ATTR: ['href', 'title'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOWED_URI_REGEXP: SAFE_LINK_URL,
});

const PLAIN_TEXT_CONFIG = Object.freeze({ ALLOWED_TAGS: [], ALLOWED_ATTR: [] });

/**
 * Bereinigt Rich-Text-Inhalt (Blockinhalte, Fragen, Antworten, Captions, ...).
 * Wendet zuerst die bestehende normalizeContent()-Rückwandlung an (siehe
 * core/utils.js), damit als Text kodierte Formatierung nicht doppelt escaped wird.
 * @param {*} raw
 * @returns {string}
 */
export function sanitizeRichText(raw) {
  const normalized = normalizeContent(String(raw ?? ""));
  return getPurify().sanitize(normalized, RICH_TEXT_CONFIG);
}

/**
 * Bereinigt reinen Text ohne jede Formatierung (Titel, Labels, Optionswerte).
 * @param {*} raw
 * @returns {string}
 */
export function sanitizePlainText(raw) {
  return getPurify().sanitize(String(raw ?? ""), PLAIN_TEXT_CONFIG);
}

// Erlaubte Schemata für URL-Felder, die NICHT durch Rich-Text laufen
// (block.src, Hotspot-Bilder, ...). Bewusst kein "javascript:", "vbscript:",
// "data:text/html" o.ä. Relative Pfade/Fragmente sind erlaubt (Assets, Anker).
// "blob:" ist zulässig, weil solche URLs nur innerhalb desselben
// Browsing-Kontexts über URL.createObjectURL() entstehen können (siehe
// storage/assets.js#getAssetObjectURL) - sie lassen sich nicht auf beliebige
// externe Ziele fälschen. "asset:<id>" (siehe storage/assets.js) ist das
// interne Verweisformat auf einen in IndexedDB gespeicherten Blob - die id
// ist ein reiner Objektschlüssel (kein Dateipfad, keine URL-Semantik), daher
// ungefährlich unabhängig vom genauen Inhalt. WICHTIG: sanitizeCourse() läuft
// z.B. in importer/importer.js NACH der Asset-Umwandlung - würde sanitizeUrl()
// "asset:" ablehnen, würde jede frisch umgewandelte Bildreferenz sofort
// wieder auf "" zurückgesetzt.
//
// Bugfund: "\.{0,2}\/" erlaubte mit NULL Punkten bereits einen blossen
// fuehrenden Slash - das liess auch "//evil.com/bild.jpg" durch (ein
// Browser interpretiert eine mit "//" beginnende URL als schema-relativ,
// also als "https://evil.com/bild.jpg", nicht als eigenen Pfad). Damit
// liesse sich ein externes Tracking-/Ersatzbild in einen SCORM-Export
// einschleusen, obwohl die Policy ausdruecklich nur relative Pfade/Anker
// erlauben soll. Ein einzelner fuehrender Slash (absoluter Pfad, "/bild.jpg")
// bleibt erlaubt, ein zweiter direkt folgender Slash macht die URL ungueltig.
//
// Nachtrag: der Backslash muss dabei genauso zaehlen. Beim Aufloesen einer
// relativen Referenz gegen eine Basis mit "special scheme" (http/https - der
// Normalfall im Browser wie im LMS) behandelt die URL-Spezifikation "\" wie
// "/", "/\evil.com/x" ist also dieselbe schema-relative URL wie "//evil.com/x"
// und muss ebenso abgelehnt werden.
const SAFE_URL = /^(?:https?:\/\/|data:image\/|blob:|asset:|\.{1,2}\/|\/(?![/\\])|#)/i;

// Relativer Pfad ohne "./"-Vorsatz - "assets/bild.jpg". Genau so schreibt
// storage/assets.js#extractCourseAssetsForExport() die Bildquellen um, seit
// das Paket flach neben index.html liegt (Schritt 07) statt unter pages/ mit
// "../"-Praefix. Keiner der Zweige oben passt darauf, weshalb sanitizeUrl()
// jedes exportierte Bild verworfen hat: die Dateien lagen im ZIP, im HTML
// stand kein einziges <img> (Fund beim Vergleich von beugesehnen_SCORM.zip
// mit dem ScriptBase-Export desselben Kurses).
//
// Die Sperre bleibt streng: der Pfad muss mit einem Buchstaben/Ziffer
// beginnen (schliesst "//evil.com" und "\\evil.com" aus) und darf keinen
// Doppelpunkt enthalten - damit faellt jedes Schema heraus, das ohne "//"
// auskommt ("javascript:", "data:text/html", "vbscript:").
const RELATIVE_PATH = /^[a-z0-9_][^:]*$/i;

/**
 * Prüft/bereinigt eine URL, die direkt als Attribut verwendet wird.
 * @param {*} raw
 * @returns {string} die URL, oder "" bei gefährlichem/unbekanntem Schema
 */
export function sanitizeUrl(raw) {
  // Tab/CR/LF entfernen Browser aus einer URL, BEVOR sie sie interpretieren -
  // "/<TAB>/evil.com" waere sonst faktisch "//evil.com" und haette die
  // Schema-relativ-Sperre oben umgangen. Der bereinigte Wert wird auch
  // zurueckgegeben, damit geprueft und gespeichert dasselbe ist.
  const url = String(raw ?? "").replace(/[\t\n\r]/g, "").trim();
  if (!url) return "";
  return (SAFE_URL.test(url) || RELATIVE_PATH.test(url)) ? url : "";
}

// ── Kursweite Bereinigung ────────────────────────────────────────────────

/**
 * Bereinigt ein ganzes Kursobjekt (alle Kapitel/Blöcke). Mutiert NICHT
 * in-place - gibt eine bereinigte Kopie zurück, damit ein Aufrufer im
 * Fehlerfall (z.B. Schema-Prüfung schlägt danach fehl) das Original behält.
 *
 * @param {object} course - sollte bereits validateCourse()-geprüft sein
 * @returns {object}
 */
export function sanitizeCourse(course) {
  const copy = deepClone(course);
  (copy.chapters || []).forEach(chapter => {
    if (typeof chapter.title === "string") chapter.title = sanitizePlainText(chapter.title);
    (chapter.blocks || []).forEach(sanitizeBlockInPlace);
  });
  return copy;
}

function sanitizeBlockInPlace(block) {
  // Antwort-Feedback (Schritt 14a) quer ueber alle Fragetypen, statt in jedem
  // der sechs case-Zweige einzeln: die Texte stammen beim Import aus einer
  // beliebigen fremden ZIP-Datei und muessen denselben Weg nehmen wie Frage
  // und Antwortoptionen. Ein vergessener Zweig waere eine XSS-Luecke.
  if (block.explanation !== undefined) block.explanation = sanitizeRichText(block.explanation);
  if (Array.isArray(block.optionFeedback)) block.optionFeedback = block.optionFeedback.map(sanitizeRichText);
  // Tipps vor dem zweiten Versuch: dieselbe Herkunft, derselbe Weg.
  if (block.hint !== undefined) block.hint = sanitizeRichText(block.hint);
  if (Array.isArray(block.optionHints)) block.optionHints = block.optionHints.map(sanitizeRichText);
  if (Array.isArray(block.pairHints)) block.pairHints = block.pairHints.map(sanitizeRichText);
  if (Array.isArray(block.hotspots)) {
    block.hotspots = block.hotspots.map(hs =>
      (hs && hs.hint !== undefined ? { ...hs, hint: sanitizeRichText(hs.hint) } : hs));
  }
  // Wertung und Lernbereich (Schritt 14c). Der Lernbereich ist reiner Text:
  // der Export escaped ihn ins Attribut, die Laufzeit escaped ihn erneut.
  // Bewusst nicht sanitizePlainText() - das speicherte "&" als "&amp;" und
  // die Lernrueckmeldung zeigte es doppelt escaped an.
  if (block.area !== undefined) {
    block.area = String(block.area ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  }
  if (block.scoring !== undefined && !["graded", "practice", "optional"].includes(block.scoring)) {
    block.scoring = "graded";
  }
  // Freischaltung (Schritt 14d): eine Kapitel-ID - landet im Export in einem
  // Attribut und als Selektor-Vergleich in der Laufzeit, also nichts anderes.
  if (block.unlockAfter !== undefined
      && !(typeof block.unlockAfter === "string" && /^[\w-]{1,200}$/.test(block.unlockAfter))) {
    delete block.unlockAfter;
  }
  // Merksatz zur Frage (Schritt 14e): eine Block-ID, derselbe Weg wie oben.
  // Ein beim Import nicht aufgeloester Verweis ("@merke:k1") faellt hier
  // bewusst weg - besser kein Verweis als einer, der ins Leere zeigt.
  if (block.recallRef !== undefined
      && !(typeof block.recallRef === "string" && /^[\w-]{1,200}$/.test(block.recallRef))) {
    block.recallRef = "";
  }

  switch (block.type) {
    case BLOCK_TYPES.TEXT:
    case BLOCK_TYPES.AUSWERTUNG:
    case BLOCK_TYPES.HEADING:
    case BLOCK_TYPES.LERNZIELE:
    case BLOCK_TYPES.MERKE:
    case BLOCK_TYPES.ESELSBRUECKE:
    case BLOCK_TYPES.TIPP:
    case BLOCK_TYPES.REFLEXION:
      if (block.content !== undefined) block.content = sanitizeRichText(block.content);
      break;

    case BLOCK_TYPES.IMAGE:
      block.src = sanitizeUrl(block.src);
      if (block.alt !== undefined) block.alt = sanitizePlainText(block.alt);
      if (block.caption !== undefined) block.caption = sanitizeRichText(block.caption);
      break;

    case BLOCK_TYPES.YOUTUBE:
      if (block.title !== undefined) block.title = sanitizePlainText(block.title);
      // block.url durchläuft beim Export extractYoutubeId() (strenge Regex,
      // gibt bei Nichttreffer null zurück) - der Rohwert landet nie im HTML.
      break;

    case BLOCK_TYPES.TABLE:
      if (Array.isArray(block.rows)) {
        block.rows = block.rows.map(row => (row || []).map(cell => sanitizeRichText(cell)));
      }
      break;

    case BLOCK_TYPES.LIST:
      if (Array.isArray(block.items)) block.items = block.items.map(sanitizeRichText);
      break;

    case BLOCK_TYPES.KLINIK:
    case BLOCK_TYPES.INFO:
      if (block.title !== undefined) block.title = sanitizePlainText(block.title);
      if (block.content !== undefined) block.content = sanitizeRichText(block.content);
      break;

    case BLOCK_TYPES.AUFGABE:
      if (block.content !== undefined) block.content = sanitizeRichText(block.content);
      if (block.solution !== undefined) block.solution = sanitizeRichText(block.solution);
      break;

    case BLOCK_TYPES.MUSKEL:
      ["name", "ursprung", "ansatz", "funktion", "innervation"].forEach(key => {
        if (block[key] !== undefined) block[key] = sanitizeRichText(block[key]);
      });
      break;

    case BLOCK_TYPES.QUIZ:
    case BLOCK_TYPES.QUIZ_MULTI:
      if (block.question !== undefined) block.question = sanitizeRichText(block.question);
      if (Array.isArray(block.options)) block.options = block.options.map(sanitizeRichText);
      break;

    case BLOCK_TYPES.TRUE_FALSE:
      if (block.statement !== undefined) block.statement = sanitizeRichText(block.statement);
      break;

    case BLOCK_TYPES.LUECKE:
      if (block.text !== undefined) block.text = sanitizeRichText(block.text);
      if (Array.isArray(block.blanks)) block.blanks = block.blanks.map(sanitizePlainText);
      break;

    case BLOCK_TYPES.ZUORDNUNG:
      // "right" wird beim Export zusaetzlich mit stripHTML() auf reinen Text
      // reduziert (Matching-Wert fuer <option>/data-correct) - hier trotzdem
      // sanitizeRichText wie "left", damit Editor-Rendering und -Speichern
      // (editor/blocks.js#onBlurSave) fuer beide Felder gleich behandelt werden.
      if (Array.isArray(block.pairs)) {
        block.pairs = block.pairs.map(p => ({
          left: sanitizeRichText(p?.left),
          right: sanitizeRichText(p?.right),
        }));
      }
      break;

    case BLOCK_TYPES.HOTSPOT:
      if (block.question !== undefined) block.question = sanitizeRichText(block.question);
      block.src = sanitizeUrl(block.src);
      if (Array.isArray(block.hotspots)) {
        block.hotspots = block.hotspots.map(hs => ({ ...hs, label: sanitizePlainText(hs?.label) }));
      }
      break;

    case BLOCK_TYPES.CHECKLISTE:
      // title wird im Editor contenteditable bearbeitet und beim Export ohne
      // escapeHTML direkt eingesetzt (exporter/block-to-html.js#renderCheckliste)
      // - genau wie items also Rich-Text, nicht Plain-Text.
      if (block.title !== undefined) block.title = sanitizeRichText(block.title);
      if (Array.isArray(block.items)) block.items = block.items.map(sanitizeRichText);
      break;

    // BLOCK_TYPES.DIVIDER: keine Textfelder.
  }
}
