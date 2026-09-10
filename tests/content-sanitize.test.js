/**
 * tests/content-sanitize.test.js – Unit-Tests fuer content/sanitize.js
 * ========================================================================
 * Direkte Tests der Bereinigungsfunktionen selbst (siehe tests/sanitize.test.js
 * fuer die Integration ueber exporter/block-to-html.js = F01-Regressionstest).
 */

import { test, before } from "node:test";
import assert from "node:assert/strict";
import {
  setDOMPurify, sanitizeRichText, sanitizePlainText, sanitizeUrl, sanitizeCourse,
} from "../content/sanitize.js";
import { createNodeDOMPurify } from "./helpers/dompurify-node.js";
import { buildSampleCourse } from "./fixtures/sample-course.js";

before(() => setDOMPurify(createNodeDOMPurify()));

test("sanitizeRichText(): entfernt Event-Attribute, behaelt erlaubte Tags", () => {
  const out = sanitizeRichText('<p>Text <img src=x onerror=alert(1)> <strong>fett</strong></p>');
  assert.ok(!out.includes("onerror"));
  assert.ok(!out.includes("<img"));
  assert.ok(out.includes("<strong>fett</strong>"));
});

test("sanitizeRichText(): entfernt <script> vollstaendig, auch den Inhalt", () => {
  const out = sanitizeRichText('vorher<script>window.pwned=true</script>nachher');
  assert.ok(!out.includes("<script"));
  assert.ok(!out.includes("pwned"));
});

test("sanitizeRichText(): entfernt gefaehrliche href-Schemata, behaelt harmlose Links", () => {
  const dangerous = sanitizeRichText('<a href="javascript:alert(1)">Klick</a>');
  assert.ok(!dangerous.includes("javascript:"));
  const safe = sanitizeRichText('<a href="https://example.org">Quelle</a>');
  assert.ok(safe.includes('href="https://example.org"'));
});

test("sanitizeRichText(): wandelt als Text kodierte Inline-Tags weiterhin zurueck (normalizeContent-Kompatibilitaet)", () => {
  const out = sanitizeRichText("&lt;strong&gt;fett&lt;/strong&gt;");
  assert.strictEqual(out, "<strong>fett</strong>");
});

test("sanitizeRichText(): null/undefined/Zahlen werden nicht zum Absturz gebracht", () => {
  assert.strictEqual(sanitizeRichText(null), "");
  assert.strictEqual(sanitizeRichText(undefined), "");
  assert.strictEqual(sanitizeRichText(42), "42");
});

test("sanitizePlainText(): entfernt jede Formatierung, nicht nur Events", () => {
  const out = sanitizePlainText('<strong>fett</strong> <img src=x onerror=alert(1)>');
  assert.strictEqual(out, "fett ");
});

test("sanitizeUrl(): erlaubt http(s), data:image, relative Pfade, Anker", () => {
  assert.strictEqual(sanitizeUrl("https://example.org/x.png"), "https://example.org/x.png");
  assert.strictEqual(sanitizeUrl("http://example.org"), "http://example.org");
  assert.strictEqual(sanitizeUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  assert.strictEqual(sanitizeUrl("./bilder/x.jpg"), "./bilder/x.jpg");
  assert.strictEqual(sanitizeUrl("/bilder/x.jpg"), "/bilder/x.jpg");
  assert.strictEqual(sanitizeUrl("#anker"), "#anker");
});

test("sanitizeUrl(): verwirft gefaehrliche Schemata", () => {
  assert.strictEqual(sanitizeUrl("javascript:alert(1)"), "");
  assert.strictEqual(sanitizeUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.strictEqual(sanitizeUrl("vbscript:msgbox(1)"), "");
  assert.strictEqual(sanitizeUrl(""), "");
  assert.strictEqual(sanitizeUrl(null), "");
});

test("Bugfund: sanitizeUrl() verwirft schema-relative URLs (doppelter fuehrender Slash)", () => {
  // Ein Browser interpretiert eine mit "//" beginnende URL als schema-relativ
  // (also z.B. als https://evil.example/tracker.png), nicht als eigenen
  // Pfad. Die alte Regel liess mit NULL Punkten bereits einen blossen
  // fuehrenden Slash durch, ohne zwischen einem echten absoluten Pfad
  // ("/x") und einer externen schema-relativen URL ("//host/x") zu
  // unterscheiden.
  assert.strictEqual(sanitizeUrl("//evil.example/tracker.png"), "",
    "schema-relative URL muss verworfen werden");
  assert.strictEqual(sanitizeUrl("///evil.example/x"), "",
    "auch mit mehr als zwei fuehrenden Slashes");
  // Gegenproben: echte absolute/relative Pfade bleiben weiterhin erlaubt.
  assert.strictEqual(sanitizeUrl("/bilder/x.jpg"), "/bilder/x.jpg");
  assert.strictEqual(sanitizeUrl("../bilder/x.jpg"), "../bilder/x.jpg");
  assert.strictEqual(sanitizeUrl("./bilder/x.jpg"), "./bilder/x.jpg");
});

test(
  "sanitizeUrl(): erlaubt asset:<id>-Referenzen (Regression Schritt 05: " +
  "sanitizeCourse() setzte frisch aus Data-URIs erzeugte asset:-Referenzen " +
  "sonst sofort wieder auf '' zurueck, weil das Schema unbekannt war - " +
  "reproduziert mit dem realen anatomie_huefte_knie_SCORM.zip: alle 29 " +
  "Bilder wurden als Assets gespeichert, aber jeder Blockverweis blieb leer)",
  () => {
    assert.strictEqual(sanitizeUrl("asset:img_1234567890_abcde"), "asset:img_1234567890_abcde");
  }
);

test("sanitizeCourse(): mutiert das Original nicht, gibt bereinigte Kopie zurueck", () => {
  const course = buildSampleCourse();
  course.chapters[0].blocks[0].alt = '<img src=x onerror=alert(1)>bösartig';
  const original = JSON.parse(JSON.stringify(course));

  const cleaned = sanitizeCourse(course);

  assert.deepStrictEqual(course, original, "Original darf durch sanitizeCourse() nicht veraendert werden");
  assert.ok(!cleaned.chapters[0].blocks[0].alt.includes("onerror"));
});

test("sanitizeCourse(): saeubert Bild-Alt-Text, Tabellenzellen und alle zehn Quizfragen des Beispielkurses", () => {
  const course = buildSampleCourse();
  course.chapters[0].blocks[0].alt = '<img src=x onerror=alert(1)>';           // image
  course.chapters[0].blocks[1].rows[0][0] = '<img src=x onerror=alert(2)>';    // table
  course.chapters[1].blocks.forEach(q => { q.question += '<img src=x onerror=alert(3)>'; });

  const cleaned = sanitizeCourse(course);
  const flat = JSON.stringify(cleaned);
  assert.ok(!flat.includes("onerror"), "kein onerror sollte irgendwo im bereinigten Kurs uebrig bleiben");
  assert.strictEqual(cleaned.chapters[1].blocks.length, 10);
});
