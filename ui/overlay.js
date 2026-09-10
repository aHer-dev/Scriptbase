/**
 * ui/overlay.js – Overlay-Schließen mit Fallback
 * ==================================================
 * Kleine geteilte Hilfsfunktion für "Klasse hinzufügen, CSS-Fade-out
 * abwarten, dann aus dem DOM entfernen" - das bisherige Muster an allen
 * vier Fundstellen (app.js x2, importer/prompt-dialog.js,
 * importer/importer.js) verließ sich AUSSCHLIESSLICH auf das
 * "animationend"-Event. Beim Testen von Schritt 10 (Playwright, headless
 * Chromium) feuerte dieses Event nicht zuverlässig - das Overlay blieb
 * unsichtbar, aber weiterhin klickfangend im DOM und blockierte die
 * gesamte Seite dauerhaft. Der Timeout-Fallback hier stellt sicher, dass
 * das Overlay so oder so verschwindet, auch wenn das Event ausbleibt
 * (reduzierte Bewegung, gedrosselte Hintergrund-Tabs, o.ä.).
 *
 * Abhängigkeiten: keine
 */

/**
 * @param {HTMLElement} el
 * @param {string} closingClass - CSS-Klasse mit der Fade-out-Animation
 * @param {number} [fallbackMs] - Sicherheitsnetz, deutlich über der
 *   längsten hier verwendeten Animationsdauer (aktuell max. 180ms)
 */
export function closeOverlay(el, closingClass, fallbackMs = 400) {
  el.classList.add(closingClass);
  const done = () => el.remove();
  el.addEventListener("animationend", done, { once: true });
  setTimeout(done, fallbackMs);
}
