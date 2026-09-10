/**
 * player/renderer.js – gemeinsame Inhaltsdarstellung (Schritt 07)
 * ====================================================================
 * Baut den reinen Inhaltsbereich eines Kapitels (Titel + Blöcke), ohne
 * jede Chrome (Deckblatt/TOC/Navigation) und ohne umgebendes <html>/<head>
 * - das bleibt Aufgabe des jeweiligen Aufrufers (SCORM-Einzelseiten-Player,
 * Web-Export-Mehrseiten). Ersetzt die bisher getrennten, fast identischen
 * Implementierungen in exporter/exporter.js und exporter/web-exporter.js.
 *
 * Abhängigkeiten: exporter/block-to-html.js, core/utils.js
 */

import { blockToHTML } from "../exporter/block-to-html.js";
import { escapeHTML } from "../core/utils.js";

/**
 * @param {object} chapter
 * @returns {string}
 */
export function renderChapterBody(chapter) {
  const blocksHTML = (chapter.blocks || []).map(blockToHTML).join("\n");
  return `<h1 class="cf-chapter-title">${escapeHTML(chapter.title || "")}</h1>\n${blocksHTML}`;
}
