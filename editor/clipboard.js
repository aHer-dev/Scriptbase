/**
 * editor/clipboard.js – Block-Zwischenablage (Schritt 10)
 * ===========================================================
 * "Innerhalb des Kurses kopieren/einfügen" - bewusst eine EIGENE,
 * app-interne Ablage statt der echten Zwischenablage (Clipboard API):
 * keine Berechtigungs-/Async-Hürden, funktioniert konsistent über alle
 * Browser, und "innerhalb des Kurses" verlangt ohnehin nicht, dass sich
 * kopierte Blöcke außerhalb der App einfügen lassen. Ergänzt
 * editor/chapter.js#duplicateBlock() (kopiert IMMER direkt danebem) um
 * den fehlenden Fall "kopieren hier, einfügen an anderer Stelle/Kapitel".
 *
 * Abhängigkeiten: core/utils.js
 */

import { deepClone } from "../core/utils.js";

let clipboardBlock = null;

export function copyBlock(block) {
  clipboardBlock = deepClone(block);
}

/** @returns {object|null} eine frische Kopie (eigene ID muss der Aufrufer vergeben) */
export function getClipboardBlock() {
  return clipboardBlock ? deepClone(clipboardBlock) : null;
}

export function hasClipboardBlock() {
  return clipboardBlock !== null;
}
