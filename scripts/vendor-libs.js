/**
 * scripts/vendor-libs.js – Drittbibliotheken lokal ausliefern
 * ==============================================================
 * Kopiert die in package.json fest gepinnten Versionen von JSZip und
 * Lucide aus node_modules/ nach vendor/. Die App laedt zur Laufzeit
 * NUR aus vendor/ (siehe vendor-loader.js, index.html) – nie von einem CDN.
 *
 * Aufruf: npm run vendor:update
 * Voraussetzung: node_modules/ vorhanden (npm install).
 *
 * Abhaengigkeiten: nur Node-Builtins (kein npm-Paket zur Laufzeit noetig).
 */

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const LIBS = [
  {
    name: "jszip",
    pkgDir: "node_modules/jszip",
    files: [
      { from: "dist/jszip.min.js", to: "vendor/jszip/jszip.min.js" },
      { from: "LICENSE.markdown",  to: "vendor/jszip/LICENSE.markdown" },
    ],
  },
  {
    name: "lucide",
    pkgDir: "node_modules/lucide",
    files: [
      { from: "dist/umd/lucide.min.js", to: "vendor/lucide/lucide.min.js" },
      { from: "LICENSE",                to: "vendor/lucide/LICENSE" },
    ],
  },
  {
    name: "dompurify",
    pkgDir: "node_modules/dompurify",
    files: [
      { from: "dist/purify.min.js", to: "vendor/dompurify/purify.min.js" },
      { from: "LICENSE",            to: "vendor/dompurify/LICENSE" },
      { from: "LICENSE-MPL",        to: "vendor/dompurify/LICENSE-MPL" },
    ],
  },
];
// jsdom ist absichtlich NICHT hier: nur Test-Abhaengigkeit (siehe
// tests/helpers/dompurify-node.js), wird nie an die App ausgeliefert.

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function main() {
  const pkgJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const lines = [
    "# Vendor-Bibliotheken",
    "",
    "Automatisch erzeugt von `npm run vendor:update` (scripts/vendor-libs.js).",
    "Nicht von Hand bearbeiten. Versionen stehen in package.json/package-lock.json.",
    "",
    "| Bibliothek | Version | Datei | SHA-256 |",
    "| --- | --- | --- | --- |",
  ];

  for (const lib of LIBS) {
    const pkg = JSON.parse(readFileSync(join(ROOT, lib.pkgDir, "package.json"), "utf8"));
    const pinned = pkgJson.devDependencies?.[lib.name];
    if (pinned && pinned !== pkg.version) {
      throw new Error(
        `${lib.name}: package.json will ${pinned}, node_modules hat ${pkg.version}. ` +
        `"npm install" ausfuehren, bevor vendor:update laeuft.`
      );
    }
    for (const file of lib.files) {
      const from = join(ROOT, lib.pkgDir, file.from);
      const to   = join(ROOT, file.to);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
      console.log(`${lib.name}@${pkg.version}: ${file.from} -> ${file.to}`);
      if (file.to.endsWith(".js")) {
        lines.push(`| ${lib.name} | ${pkg.version} | ${file.to} | ${sha256(to)} |`);
      }
    }
  }

  lines.push("", `Zuletzt aktualisiert: ${new Date().toISOString()}`, "");
  writeFileSync(join(ROOT, "vendor/VERSIONS.md"), lines.join("\n"));
  console.log("vendor/VERSIONS.md geschrieben.");
}

main();
