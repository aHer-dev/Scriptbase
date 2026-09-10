/**
 * editor/selection.js – Blockauswahl (Schritt 10)
 * ==================================================
 * Rein clientseitiger UI-Zustand: welcher Block ist gerade "ausgewählt"
 * (sichtbar hervorgehoben + Grundlage für kontextbezogene Eigenschaften
 * im rechten Panel, siehe editor/page-settings.js). Bewusst NICHT Teil von
 * core/state.js: anders als activeChapterId wird das weder persistiert
 * noch im Undo-Verlauf mitgeführt - es ist reine Cursor-artige UI-Position,
 * kein Kursinhalt, und soll sich beim Löschen/Duplizieren/Kapitelwechsel
 * unkompliziert selbst zurücksetzen statt Undo-Sonderfälle zu brauchen.
 *
 * Abhängigkeiten: keine
 */

let selectedBlockId = null;
const listeners = new Set();

export function getSelectedBlockId() {
  return selectedBlockId;
}

export function selectBlock(blockId) {
  if (selectedBlockId === blockId) return;
  const previousId = selectedBlockId;
  selectedBlockId = blockId;
  listeners.forEach(fn => fn(selectedBlockId, previousId));
}

export function clearSelection() {
  selectBlock(null);
}

/** @param {(blockId: string|null, previousBlockId: string|null) => void} fn @returns {() => void} unsubscribe */
export function subscribeSelection(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
