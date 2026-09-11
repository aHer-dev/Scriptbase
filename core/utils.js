/**
 * core/utils.js – kleine Helfer
 * ===============================
 * Reine Funktionen, keine Side-Effects.
 *
 * Abhängigkeiten: KEINE
 */

/**
 * Generiert eine eindeutige ID mit Prefix.
 * Format: prefix_<timestamp>_<random5chars>
 *
 * @param {string} prefix - z.B. 'course', 'chapter', 'block'
 * @returns {string}
 */
export function uid(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * ISO-Timestamp für createdAt/updatedAt-Felder.
 * @returns {string}
 */
export function now() {
  return new Date().toISOString();
}

/**
 * Escapt einen String für die sichere Verwendung in HTML-Text.
 * Achtung: NICHT für Attribute geeignet (nutze escapeAttr).
 *
 * @param {*} value
 * @returns {string}
 */
export function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escapt einen String für die sichere Verwendung in HTML-Attributen.
 *
 * @param {*} value
 * @returns {string}
 */
export function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escapt einen String für sichere Verwendung in XML (Element + Attribute).
 *
 * @param {*} value
 * @returns {string}
 */
export function escapeXML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Macht aus einem String einen sicheren Dateinamen / ID.
 * Beispiel: "Hüfte & Knie" → "huefte_knie"
 *
 * @param {string} str
 * @returns {string}
 */
export function slugify(str) {
  return String(str ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 50) || 'kapitel';
}

/**
 * Tiefe Kopie eines Objekts (nur für JSON-serialisierbare Daten).
 *
 * @param {*} obj
 * @returns {*}
 */
export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Konvertiert versehentlich als Text gespeicherte HTML-Inline-Tags zurück zu echtem HTML.
 * Betrifft z.B. &lt;strong&gt; → <strong>, das passiert wenn Inhalt als Plain-Text
 * statt als formatierter Text in den Editor eingefügt wurde.
 * Nur sichere Inline-Tags werden konvertiert; andere &lt;...&gt; Muster bleiben.
 *
 * @param {string} html
 * @returns {string}
 */
export function normalizeContent(html) {
  if (!html || !html.includes("&lt;")) return html;
  return html.replace(
    /&lt;(\/?(strong|em|b|i|u|s|del|ins|mark|code|sub|sup|br\s*\/?)(\s[^<>]*)?)&gt;/gi,
    "<$1>"
  );
}

/**
 * Kürzt eine Liste paralleler Rich-Text-Felder auf ihren letzten gefüllten
 * Eintrag (Schritt 14a: `optionFeedback` liegt parallel zu `options`).
 *
 * Ohne das trüge jede angefasste Frage ein `["","","",""]` mit sich herum, und
 * die Schema-Prüfung „nicht länger als options" sagte nichts mehr aus. Ein
 * leeres contenteditable liefert je nach Browser "" oder "<br>" - deshalb wird
 * für die Leer-Prüfung das Markup entfernt, nicht nur getrimmt.
 *
 * @param {string[]} list
 * @returns {string[]} leer, wenn kein Eintrag Text enthält
 */
export function trimTrailingEmpty(list) {
  let last = -1;
  list.forEach((entry, i) => {
    if (String(entry ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim()) last = i;
  });
  return list.slice(0, last + 1).map(entry => String(entry ?? ""));
}
