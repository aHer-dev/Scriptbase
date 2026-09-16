/**
 * tests/helpers/importer-env.js – Browser-Umgebung fuer importer/importer.js
 * ==============================================================================
 * importer/importer.js ist auf einen echten Browser zugeschnitten (DOMParser,
 * document, JSZip via vendor-loader.js, alert/confirm-Dialoge) und hat anders
 * als core/state.js oder content/sanitize.js keine eigene "so testet man
 * das unter Node"-Vorkehrung. Diese Datei baut genau das einmalig zusammen,
 * damit importZipFile()/importHtmlFile() end-to-end (echtes JSZip, echtes
 * DOMPurify, echtes IndexedDB via fake-indexeddb) statt nur in Einzelteilen
 * geprueft werden koennen.
 *
 * WICHTIG zur Reihenfolge: fake-indexeddb/auto prueft beim Laden
 * "typeof window !== 'undefined'" und haengt sich sonst an DAS statt an
 * globalThis (siehe storage/database.js#openDatabase(), das "indexedDB in
 * globalThis" erwartet) - der Re-Export aus indexeddb-node.js MUSS also vor
 * dem Setzen von globalThis.window unten importiert werden.
 */

import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import JSZipPkg from "jszip";
import { installGlobalStorageShims } from "./storage-shim.js";
export { resetIndexedDB } from "./indexeddb-node.js";

/**
 * Installiert eine frische Browser-Umgebung und laedt State/Sanitize/Importer
 * dynamisch (muessen NACH den Globals importiert werden, da i18n.js/state.js
 * beim eigenen Modul-Import bereits document/localStorage lesen).
 * @returns {Promise<{State: object, Importer: object}>}
 */
export async function setupImporterTestEnv() {
  installGlobalStorageShims();

  const dom = new JSDOM(
    '<!doctype html><html><body><div id="statusbar"></div></body></html>',
    { url: "http://localhost/" }
  );
  globalThis.window     = dom.window;
  globalThis.document   = dom.window.document;
  globalThis.DOMParser  = dom.window.DOMParser;
  // importer.js#svgToDataUri() serialisiert Inline-SVGs - ohne diesen Global
  // scheitert der Zweig unter Node und Inline-Grafiken gingen im Test
  // verloren, obwohl sie im Browser korrekt uebernommen werden.
  globalThis.XMLSerializer = dom.window.XMLSerializer;
  // jsdom implementiert CSS.escape (genutzt in importer.js fuer Feedback-IDs);
  // ein einfacher Ersatz reicht als Sicherheitsnetz, falls eine jsdom-Version
  // es doch einmal nicht mitbringt.
  globalThis.CSS = dom.window.CSS ?? {
    escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c),
  };
  // importer.js nutzt bare alert()/confirm() (wie im Browser) - im Test immer
  // "OK", die Aufrufe selbst sind nicht Gegenstand dieser Tests.
  globalThis.alert   = () => {};
  globalThis.confirm = () => true;
  // vendor-loader.js#loadJSZip() prueft zuerst window.JSZip und laedt nur bei
  // Fehlen ein <script>-Tag nach - mit dieser Vorbelegung bleibt das echte
  // (in Produktion vendorte) JSZip unangetastet.
  dom.window.JSZip = JSZipPkg;

  const Sanitize = await import("../../content/sanitize.js");
  Sanitize.setDOMPurify(createDOMPurify(dom.window));

  const State    = await import("../../core/state.js");
  const Importer = await import("../../importer/importer.js");

  // Zeichnungen aus Paket-Skripten (importer/script-graphics.js) rendert der
  // Browser in einem abgeschotteten iframe, den jsdom nicht ausfuehrt. Hier
  // stattdessen ein eigenes JSDOM mit Skriptausfuehrung - dasselbe
  // Render-Dokument, nur eine andere Huelle.
  const Graphics = await import("../../importer/script-graphics.js");
  Graphics.setGraphicsRunner(jsdomGraphicsRunner);

  return { State, Importer };
}

/**
 * Ersatz fuer script-graphics.js#runInSandboxFrame() unter Node.
 * @param {string} srcdoc
 * @param {string} channel
 * @param {number} [timeoutMs]
 * @returns {Promise<object|null>}
 */
export function jsdomGraphicsRunner(srcdoc, channel, timeoutMs = 5000) {
  return new Promise(resolve => {
    const dom = new JSDOM(srcdoc, { runScripts: "dangerously" });
    const timer = setTimeout(() => { dom.window.close(); resolve(null); }, timeoutMs);
    // Ohne Elternfenster ist parent === window: die Nachricht landet hier.
    dom.window.addEventListener("message", e => {
      if (e.data?.channel !== channel) return;
      clearTimeout(timer);
      const graphics = e.data.graphics;
      dom.window.close();
      resolve(graphics);
    });
  });
}

/**
 * Wartet auf die Import-Vorschau (showImportPreview()) und bestaetigt sie -
 * ohne diesen Klick wuerde importZipFile()/importHtmlFile() nie auflösen.
 * @param {"confirm"|"cancel"} [action]
 */
export async function confirmImportPreview(action = "confirm") {
  const selector = action === "confirm" ? ".confirm-ok" : ".confirm-cancel";
  for (let i = 0; i < 1500; i++) {
    const btn = document.querySelector(selector);
    if (btn) { btn.click(); return true; }
    await new Promise(r => setTimeout(r, 5));
  }
  throw new Error(`Import-Vorschau-Button "${selector}" ist nie erschienen.`);
}

/**
 * Baut eine minimale SCORM-1.2-ZIP (Manifest + HTML-Seiten) im Speicher -
 * fuer Tests, die importZipFile() ueber den echten Manifest-Pfad pruefen
 * wollen, ohne eine reale Testdatei in Dateien/ zu brauchen.
 * @param {Array<{title: string, body: string, head?: string}>} pages
 * @param {string} [zipFilename]
 * @param {Object<string, string>} [extraFiles] weitere Paketdateien (Skripte, Stylesheets)
 * @returns {Promise<File>}
 */
export async function buildTestZip(pages, zipFilename = "test.zip", extraFiles = {}) {
  const zip = new JSZipPkg();
  const items = pages.map((p, i) =>
    `<item identifier="item_${i}" identifierref="res_${i}"><title>${p.title}</title></item>`
  ).join("\n");
  const resources = pages.map((p, i) =>
    `<resource identifier="res_${i}" type="webcontent" adlcp:scormtype="sco" href="page_${i}.html"><file href="page_${i}.html"/></resource>`
  ).join("\n");
  zip.file("imsmanifest.xml", `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="test_course" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <organizations default="org_test">
    <organization identifier="org_test">
      <title>Testkurs</title>
      ${items}
    </organization>
  </organizations>
  <resources>
    ${resources}
  </resources>
</manifest>`);
  // p.html: vollstaendiges Dokument unveraendert uebernehmen (z.B. ein eigener Export)
  pages.forEach((p, i) => {
    zip.file(`page_${i}.html`, p.html ?? `<!doctype html><html><head>${p.head || ""}</head><body>${p.body}</body></html>`);
  });
  Object.entries(extraFiles).forEach(([path, content]) => zip.file(path, content));
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return new File([buf], zipFilename, { type: "application/zip" });
}
