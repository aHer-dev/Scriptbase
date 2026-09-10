/**
 * exporter/zip-builder.js – ZIP-Bau via JSZip
 * =============================================
 * Packt eine Datei-Map in eine ZIP und triggert den Download.
 * JSZip kommt lokal aus vendor/ (siehe vendor-loader.js) – kein CDN.
 *
 * Komplett funktional – wird vom Exporter genutzt sobald der Rest steht.
 *
 * Abhängigkeiten: vendor-loader.js
 */

import { loadJSZip } from "../vendor-loader.js";

/**
 * Baut eine ZIP aus einer Pfad → Inhalt-Map und triggert Download.
 *
 * Beispiel:
 *   await buildZip({
 *     "imsmanifest.xml": "<?xml ...",
 *     "pages/01_intro.html": "<!DOCTYPE ...",
 *     "shared/style.css": ":root { ... }",
 *   }, "mein_kurs.zip");
 *
 * @param {Object<string, string|Blob|Uint8Array>} files
 * @param {string} filename - Name der Download-Datei
 */
export async function buildZip(files, filename = "kurs.zip") {
  const JSZip = await loadJSZip();
  const zip = new JSZip();

  for (const [path, content] of Object.entries(files)) {
    zip.file(path, content);
  }

  const blob = await zip.generateAsync({ type: "blob" });
  triggerDownload(blob, filename);
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
