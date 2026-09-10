/**
 * flush-pending.js – ausstehende Eingaben vor kritischen Aktionen übernehmen
 * ==============================================================================
 * Schritt 06: "Vor Export, Projektwechsel und Vorschau ausstehende Eingaben
 * ausdrücklich übernehmen." Löst blur auf dem aktuell fokussierten Feld aus
 * (der finale, voll reaktive Commit läuft dann synchron, siehe
 * editor/blocks.js#onBlurSave) und wartet anschließend auf den tatsächlichen
 * IndexedDB-Schreibvorgang (core/state.js#flushPersist()).
 *
 * Liegt bewusst NICHT unter core/ (core/ kennt kein DOM, siehe CONTEXT.md
 * Architekturprinzip 4) - wird von exporter/, editor/reader.js und
 * core/project-io.js gleichermaßen gebraucht, daher hier auf Root-Ebene wie
 * i18n.js/vendor-loader.js.
 *
 * Abhängigkeiten: core/state.js
 */

import { flushPersist } from "./core/state.js";

/** @returns {Promise<void>} */
export async function flushPendingEdits() {
  if (document.activeElement && document.activeElement !== document.body) {
    document.activeElement.blur();
    await new Promise(r => setTimeout(r, 50));
  }
  await flushPersist();
}
