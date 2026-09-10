/**
 * tests/helpers/dompurify-node.js – DOMPurify unter Node (via jsdom)
 * ======================================================================
 * content/sanitize.js braucht eine DOMPurify-Instanz, die an ein DOM
 * gebunden ist. Im Browser liefert vendor-loader.js#loadDOMPurify() ein
 * fertiges window.DOMPurify; unter Node fehlt das reale window, daher
 * hier ein jsdom-Fenster als Ersatz (nur Testabhängigkeit, siehe
 * package.json - wird nie an die App ausgeliefert, vendor/ enthält kein jsdom).
 */

import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";

/** @returns {ReturnType<typeof createDOMPurify>} eine einsatzbereite DOMPurify-Instanz */
export function createNodeDOMPurify() {
  const { window } = new JSDOM("");
  return createDOMPurify(window);
}
