/**
 * tests/exporter-manifest.test.js – Regressionstest fuer F05 (behoben in Schritt 07)
 * ==========================================================================================
 * Befund (APP_REVIEW_UND_AENDERUNGSPLAN.md, F05 / P0):
 * "Manifest und interne Navigation passen nicht zusammen. Codebefund. Jedes
 * Kapitel wird ein eigenes SCO, Vor/Zurück lädt jedoch direkt die nächste
 * HTML-Datei. Das teilt Moodle nicht zuverlässig mit, welches SCO jetzt
 * aktiv sein soll."
 *
 * Schritt 07 macht das Standardpaket zu genau einem SCO (index.html); alle
 * anderen Dateien sind Abhängigkeiten derselben einen Resource. Siehe
 * tests/exporter-player.test.js (falls vorhanden) / CONTEXT.md für die
 * Playwright-Prüfung der tatsächlichen Navigation im gebauten Paket.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildManifest } from "../exporter/manifest.js";
import { buildSampleCourse } from "./fixtures/sample-course.js";

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

test("F05: das Manifest enthaelt genau ein SCO (adlcp:scormtype=\"sco\")", () => {
  const course = buildSampleCourse();
  const xml = buildManifest(course, ["shared/style.css", "shared/scorm.js"]);
  assert.strictEqual(countOccurrences(xml, 'adlcp:scormtype="sco"'), 1);
  assert.strictEqual(countOccurrences(xml, "<resource "), 1);
  assert.strictEqual(countOccurrences(xml, "<item "), 1);
});

test("F05: das eine SCO zeigt auf index.html", () => {
  const course = buildSampleCourse();
  const xml = buildManifest(course, []);
  assert.match(xml, /<resource[^>]+href="index\.html"/);
});

test("F05: alle uebergebenen Paketdateien erscheinen als <file>-Abhaengigkeit der einen Resource", () => {
  const course = buildSampleCourse();
  const files = ["shared/style.css", "shared/scorm.js", "shared/quiz.js", "shared/progress.js", "shared/player.js", "assets/img1.png"];
  const xml = buildManifest(course, files);
  for (const f of files) {
    assert.ok(xml.includes(`<file href="${f}"/>`), `Datei "${f}" fehlt im Manifest`);
  }
  // index.html selbst zaehlt auch als <file>, wird aber nicht separat uebergeben
  assert.ok(xml.includes('<file href="index.html"/>'));
});

test("Stabile IDs: die Manifest-ID haengt an course.id, nicht am (aenderbaren) Kurstitel", () => {
  const course = buildSampleCourse();
  const xmlBefore = buildManifest(course, []);
  course.title = "Ein komplett anderer Titel";
  const xmlAfter = buildManifest(course, []);

  const idBefore = xmlBefore.match(/<manifest identifier="([^"]+)"/)[1];
  const idAfter  = xmlAfter.match(/<manifest identifier="([^"]+)"/)[1];
  assert.strictEqual(idBefore, idAfter, "Umbenennen des Kurses darf die Manifest-ID nicht aendern");
  assert.ok(idBefore.includes(course.id));
});

test("SCORM 2004: ebenfalls genau ein SCO", () => {
  const course = buildSampleCourse();
  course.scorm = { version: "2004" };
  const xml = buildManifest(course, ["shared/style.css"]);
  assert.strictEqual(countOccurrences(xml, 'adlcp:scormType="sco"'), 1);
});

test(
  "Bugfund: buildManifest() dedupliziert index.html, wenn die Aufrufliste es bereits enthaelt " +
  "(exakt der reale Aufrufstil aus exporter.js#runExport(): files[\"index.html\"] wird VOR " +
  "Object.keys(files) gesetzt, siehe Datei-Kommentar dort)",
  () => {
    const course = buildSampleCourse();
    const filesWieInDerProduktion = ["shared/style.css", "shared/scorm.js", "index.html"];
    const xml = buildManifest(course, filesWieInDerProduktion);
    assert.strictEqual(countOccurrences(xml, '<file href="index.html"/>'), 1,
      "index.html darf nur einmal als <file> erscheinen, auch wenn die Aufrufliste es schon enthaelt");
  }
);
