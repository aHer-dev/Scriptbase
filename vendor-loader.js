/**
 * vendor-loader.js – gemeinsame Ladefunktion fuer lokale Drittbibliotheken
 * ===========================================================================
 * Ersetzt die frueheren getrennten CDN-Lader in exporter/zip-builder.js und
 * importer/importer.js. Laedt ausschliesslich aus vendor/ (siehe
 * vendor/VERSIONS.md fuer die gepinnten Versionen) - nie von einem CDN.
 * Dadurch funktioniert Import/Export auch ohne Internetverbindung.
 *
 * Abhaengigkeiten: keine
 */

const cache = new Map();

/**
 * Laedt ein klassisches <script>-Tag genau einmal nach (Ergebnis wird
 * ueber alle Aufrufer hinweg gecacht, auch bei gleichzeitigen Aufrufen).
 *
 * @param {string} src - Pfad relativ zum index.html (z.B. "vendor/jszip/jszip.min.js")
 * @param {() => any} readGlobal - liest den globalen Namen, den das Script setzt
 * @returns {Promise<any>}
 */
function loadScript(src, readGlobal) {
  const already = readGlobal();
  if (already) return Promise.resolve(already);

  if (cache.has(src)) return cache.get(src);

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => {
      const value = readGlobal();
      if (value) resolve(value);
      else reject(new Error(`${src} geladen, aber erwartetes globales Objekt fehlt.`));
    };
    script.onerror = () => {
      cache.delete(src);
      reject(new Error(`${src} konnte nicht geladen werden.`));
    };
    document.head.appendChild(script);
  });

  cache.set(src, promise);
  return promise;
}

/**
 * Laedt JSZip einmalig aus vendor/ nach.
 * @returns {Promise<any>} window.JSZip-Konstruktor
 */
export function loadJSZip() {
  return loadScript("vendor/jszip/jszip.min.js", () => window.JSZip);
}

/**
 * Laedt Lucide einmalig aus vendor/ nach.
 * @returns {Promise<any>} window.lucide
 */
export function loadLucide() {
  return loadScript("vendor/lucide/lucide.min.js", () => window.lucide);
}

/**
 * Laedt DOMPurify einmalig aus vendor/ nach.
 * @returns {Promise<any>} window.DOMPurify
 */
export function loadDOMPurify() {
  return loadScript("vendor/dompurify/purify.min.js", () => window.DOMPurify);
}
