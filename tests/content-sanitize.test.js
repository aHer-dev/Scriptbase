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

test("Bugfund: sanitizeUrl() erlaubt einen relativen Pfad ohne './'-Vorsatz", () => {
  // extractCourseAssetsForExport() schreibt Bildquellen als "assets/<id>.jpg"
  // um. Kein Zweig von SAFE_URL passte darauf, weshalb renderImage() jedes
  // Bild still verwarf: die Dateien lagen im ZIP, das index.html enthielt
  // kein einziges <img>. Aufgefallen erst beim Vergleich eines fertigen
  // ScriptBase-Exports mit seiner Quelldatei.
  assert.strictEqual(sanitizeUrl("assets/asset_123_abc.jpg"), "assets/asset_123_abc.jpg");
  assert.strictEqual(sanitizeUrl("bilder/x.png"), "bilder/x.png");
  assert.strictEqual(sanitizeUrl("x.jpg"), "x.jpg");
});

test("Gegenprobe: der relative Pfad oeffnet keine schemabehaftete URL", () => {
  // Die neue Freigabe darf nur greifen, solange gar kein Schema im Spiel ist -
  // sonst waere "javascript:..." ueber denselben Zweig wieder erlaubt.
  assert.strictEqual(sanitizeUrl("JaVaScRiPt:alert(1)"), "");
  assert.strictEqual(sanitizeUrl("assets/x.jpg:javascript:alert(1)"), "",
    "ein Doppelpunkt an beliebiger Stelle schliesst den relativen Pfad aus");
  assert.strictEqual(sanitizeUrl("\\\\evil.example/x.png"), "",
    "Backslash-Variante der schema-relativen URL bleibt gesperrt");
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

test("Bugfund: sanitizeUrl() verwirft auch die Backslash-Varianten derselben schema-relativen URL", () => {
  // Beim Aufloesen gegen eine http(s)-Basis behandelt die URL-Spezifikation
  // "\" wie "/" - "/\host/x" ist also dieselbe externe URL wie "//host/x".
  // Die erste Fassung der Sperre pruefte nur auf einen zweiten SLASH und
  // liess damit genau diese klassische Umgehung durch.
  assert.strictEqual(sanitizeUrl("/\\evil.example/tracker.png"), "");
  assert.strictEqual(sanitizeUrl("\\\\evil.example/tracker.png"), "");
  assert.strictEqual(sanitizeUrl("\\/evil.example/tracker.png"), "");
});

test("Bugfund: sanitizeUrl() entfernt Tab/CR/LF vor der Pruefung (Browser tun das auch)", () => {
  // Browser loeschen Tab/CR/LF aus einer URL, BEVOR sie sie interpretieren:
  // "/<TAB>/evil.example" ist fuer sie "//evil.example". Ohne dieselbe
  // Normalisierung vor der Pruefung waere die Sperre trivial zu umgehen.
  assert.strictEqual(sanitizeUrl("/\t/evil.example/x"), "");
  assert.strictEqual(sanitizeUrl("/\n/evil.example/x"), "");
  // Gegenprobe: ein harmloser Pfad bleibt erhalten (ohne die Steuerzeichen).
  assert.strictEqual(sanitizeUrl("/bilder\t/x.jpg"), "/bilder/x.jpg");
});

test("Bugfund: sanitizeRichText() laesst schema-relative Links in <a href> nicht mehr durch", () => {
  // sanitizeUrl() deckt nur Felder ab, die direkt als Attribut gesetzt werden
  // (block.src). Rich-Text-Links liefen ueber DOMPurifys Default-URI-Regex,
  // deren "[^a-z]"-Zweig einen fuehrenden Slash erlaubt - "//evil.example/x"
  // blieb damit in Fliesstext, Fragen und Tabellenzellen erhalten.
  const out = sanitizeRichText('<a href="//evil.example/track">klick</a>');
  assert.ok(!out.includes("evil.example"), `href haette entfernt werden muessen: ${out}`);
  assert.ok(out.includes("klick"), "der Linktext selbst bleibt erhalten");

  const backslash = sanitizeRichText('<a href="/\\evil.example/track">klick</a>');
  assert.ok(!backslash.includes("evil.example"), `Backslash-Variante: ${backslash}`);
});

test("sanitizeRichText(): erlaubte Linkziele bleiben erhalten (https, mailto, relativ, Anker)", () => {
  assert.ok(sanitizeRichText('<a href="https://example.org/a">x</a>').includes("https://example.org/a"));
  assert.ok(sanitizeRichText('<a href="mailto:info@example.org">x</a>').includes("mailto:info@example.org"));
  assert.ok(sanitizeRichText('<a href="../seite.html">x</a>').includes("../seite.html"));
  assert.ok(sanitizeRichText('<a href="#kapitel-2">x</a>').includes("#kapitel-2"));
  assert.ok(!sanitizeRichText('<a href="javascript:alert(1)">x</a>').includes("javascript"));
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

test("sanitizeCourse(): bereinigt Tipps (hint, optionHints, pairHints, Hotspot-Tipps)", () => {
  const evil = '<img src=x onerror=alert(1)><strong>Tipp</strong>';
  const course = {
    id: "c", title: "T",
    chapters: [{ id: "k", title: "K", order: 0, blocks: [
      { id: "q", type: "quiz", question: "?", options: ["a", "b"], correct: 0, hint: evil, optionHints: [evil] },
      { id: "z", type: "zuordnung", pairs: [{ left: "a", right: "b" }], hint: evil, pairHints: [evil] },
      { id: "h", type: "hotspot", question: "?", src: "", correct: "p",
        hotspots: [{ id: "p", x: 1, y: 1, label: "", hint: evil }] },
    ] }],
  };
  const cleaned = sanitizeCourse(course);
  const flat = JSON.stringify(cleaned);
  assert.ok(!flat.includes("onerror"), "kein Tipp darf ein Event-Attribut behalten");
  assert.strictEqual(cleaned.chapters[0].blocks[2].hotspots[0].hint, "<strong>Tipp</strong>",
    "erlaubte Formatierung bleibt, Hotspot-ID und Koordinaten bleiben unberuehrt");
  assert.strictEqual(cleaned.chapters[0].blocks[2].hotspots[0].id, "p");
});
