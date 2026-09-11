/**
 * tests/sanitize.test.js – Regressionstest fuer F01 (behoben in Schritt 03)
 * =============================================================================
 * Befund (APP_REVIEW_UND_AENDERUNGSPLAN.md, F01 / P0):
 * "Importiertes HTML kann im Editor JavaScript ausführen. Reproduziert."
 * exporter/block-to-html.js reichte Blockinhalte nur durch normalizeContent()
 * (core/utils.js) - das wandelt lediglich als Text kodierte Inline-Tags
 * zurueck in echtes HTML, entfernt aber keine Event-Attribute wie `onerror`.
 *
 * Schritt 03 fuehrt content/sanitize.js (DOMPurify-basiert) ein und ruft es
 * an allen Ein-/Ausgaengen auf: Import, Einfuegen (editor/blocks.js), Projekt
 * laden (core/project-io.js) und Export (dieser Test). Diese Faelle waren in
 * Schritt 01 als `todo` markiert und reproduzierten den Bug bewusst; jetzt
 * pruefen sie den Fix. Siehe tests/content-sanitize.test.js fuer direkte
 * Unit-Tests von content/sanitize.js selbst.
 */

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setDOMPurify } from "../content/sanitize.js";
import { createNodeDOMPurify } from "./helpers/dompurify-node.js";

before(() => setDOMPurify(createNodeDOMPurify()));

const PAYLOAD = '<img src="x" onerror="window.SB_PWNED = true">';

test("F01: Event-Attribute in Text-Bloecken werden beim Export entfernt", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "b1", type: "text", content: PAYLOAD });
  assert.ok(!/\bonerror\s*=/i.test(html), "onerror-Attribut darf nicht in den Export gelangen");
  assert.ok(!html.includes("<img"), "das gesamte <img>-Tag ist nicht in der Rich-Text-Positivliste erlaubt");
});

test("F01: Event-Attribute in Lernbox-Inhalten (z.B. 'merke') werden beim Export entfernt", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "b2", type: "merke", content: PAYLOAD });
  assert.ok(!/\bonerror\s*=/i.test(html));
});

test("F01: Tabellenzellen werden jetzt ebenfalls bereinigt (vorher komplett unbehandelt)", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "b3", type: "table", rows: [["Kopf", "Kopf2"], [PAYLOAD, "x"]] });
  assert.ok(!/\bonerror\s*=/i.test(html));
});

test("F01: quiz.question und quiz.options werden bereinigt (vorher komplett unbehandelt)", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({
    id: "b4", type: "quiz", question: PAYLOAD, options: [PAYLOAD, "harmlos", "x", "y"], correct: 1,
  });
  assert.ok(!/\bonerror\s*=/i.test(html));
});

test("F01: erlaubte Formatierung (strong/em/a) bleibt nach der Bereinigung erhalten", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "b5", type: "text", content: 'Wichtig: <strong>immer</strong> pruefen. <a href="https://example.org">Quelle</a>' });
  assert.ok(html.includes("<strong>immer</strong>"));
  assert.ok(html.includes('<a href="https://example.org">Quelle</a>'));
});

test("F01: gefaehrliche URL-Schemata in image.src werden verworfen (Bild entfaellt statt zu rendern)", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "b6", type: "image", src: "javascript:alert(1)", alt: "x" });
  assert.strictEqual(html, "");
});

test("F01: normale http(s)-Bild-URLs funktionieren weiterhin", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "b7", type: "image", src: "https://example.org/bild.jpg", alt: "Beispiel" });
  assert.ok(html.includes('src="https://example.org/bild.jpg"'));
});

// ── Bugfund (Nachtrag): Single-Choice-Frage ohne hinterlegte Loesung ────────
// `data-correct="${block.correct ?? 0}"` gab bei fehlendem/ungueltigem Index
// stillschweigend Option 0 als richtige Antwort aus - dieselbe Luecke, die
// fuer quiz_multi schon geschlossen war.

test("Bugfund: renderQuiz() gibt bei fehlendem block.correct ein LEERES data-correct aus", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "q1", type: "quiz", question: "Frage?", options: ["A", "B"] });
  assert.ok(html.includes('data-correct=""'), `erwartet leeres data-correct, war: ${html}`);
});

test("Bugfund: renderQuiz() verwirft auch einen Index ausserhalb der Optionsliste", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "q2", type: "quiz", question: "Frage?", options: ["A", "B"], correct: 5 });
  assert.ok(html.includes('data-correct=""'), `erwartet leeres data-correct, war: ${html}`);
});

test("Gegenprobe: renderQuiz() gibt einen gueltigen Index unveraendert weiter", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const html = blockToHTML({ id: "q3", type: "quiz", question: "Frage?", options: ["A", "B"], correct: 1 });
  assert.ok(html.includes('data-correct="1"'), html);
});
