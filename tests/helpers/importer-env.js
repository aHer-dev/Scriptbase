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

  return { State, Importer };
}

/**
 * Wartet auf die Import-Vorschau (showImportPreview()) und bestaetigt sie -
 * ohne diesen Klick wuerde importZipFile()/importHtmlFile() nie auflösen.
 * @param {"confirm"|"cancel"} [action]
 */
export async function confirmImportPreview(action = "confirm") {
  const selector = action === "confirm" ? ".confirm-ok" : ".confirm-cancel";
  for (let i = 0; i < 500; i++) {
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
 * @param {Array<{title: string, body: string}>} pages
 * @returns {Promise<File>}
 */
export async function buildTestZip(pages, zipFilename = "test.zip") {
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
  pages.forEach((p, i) => {
    zip.file(`page_${i}.html`, `<!doctype html><html><body>${p.body}</body></html>`);
  });
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return new File([buf], zipFilename, { type: "application/zip" });
}
