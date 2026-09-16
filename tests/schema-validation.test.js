/**
 * tests/schema-validation.test.js – core/schema.js + core/migrations.js
 * ==========================================================================
 * Direkte Unit-Tests fuer die in Schritt 02 neu eingefuehrten Module (siehe
 * tests/schema-recovery.test.js fuer die Integration ueber State.loadFromStorage()).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCourse } from "../core/schema.js";
import { migrate, isKnownVersion } from "../core/migrations.js";
import { APP } from "../config.js";
import { buildSampleCourse } from "./fixtures/sample-course.js";

test("validateCourse(): der synthetische Beispielkurs ist gueltig", () => {
  const result = validateCourse(buildSampleCourse());
  assert.deepStrictEqual(result.errors, []);
  assert.strictEqual(result.valid, true);
});

test("validateCourse(): lehnt Nicht-Objekte ab", () => {
  for (const bad of [null, undefined, "kurs", 42, [], true]) {
    const result = validateCourse(bad);
    assert.strictEqual(result.valid, false, `${JSON.stringify(bad)} sollte ungueltig sein`);
  }
});

test("validateCourse(): chapters muss ein Array sein", () => {
  const result = validateCourse({ id: "c1", title: "X", chapters: {} });
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("chapters")));
});

test("validateCourse(): doppelte Kapitel-IDs werden erkannt", () => {
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [
      { id: "dup", title: "A", order: 0, blocks: [] },
      { id: "dup", title: "B", order: 1, blocks: [] },
    ],
  });
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("nicht eindeutig")));
});

test("Bugfund: doppelte Block-IDs werden auch KAPITELUEBERGREIFEND erkannt", () => {
  // Die Eindeutigkeitspruefung lief mit einem pro Kapitel neu angelegten Set
  // und sah zwei gleiche IDs in verschiedenen Kapiteln daher als gueltig an.
  // player/assessment.js#collectQuestionIds() zieht alle Frage-IDs jedoch in
  // EINE flache Liste, und exporter/scorm-runtime.js fuehrt die Antworten
  // unter genau dieser ID: beide Fragen teilten sich sonst einen Antwort-Slot,
  // das Beantworten der einen haette die andere mitbewertet.
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [
      { id: "k1", title: "A", order: 0, blocks: [{ id: "dup", type: "text", content: "a" }] },
      { id: "k2", title: "B", order: 1, blocks: [{ id: "dup", type: "text", content: "b" }] },
    ],
  });
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("nicht eindeutig")));
});

test("validateCourse(): gleiche Block-IDs in verschiedenen Kapiteln sind der EINZIGE neue Fehler", () => {
  // Gegenprobe zum Test darueber: unterschiedliche IDs bleiben gueltig,
  // die schaerfere Regel darf keine normalen Kurse ablehnen.
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [
      { id: "k1", title: "A", order: 0, blocks: [{ id: "b1", type: "text", content: "a" }] },
      { id: "k2", title: "B", order: 1, blocks: [{ id: "b2", type: "text", content: "b" }] },
    ],
  });
  assert.deepStrictEqual(result.errors, []);
  assert.strictEqual(result.valid, true);
});

test("validateCourse(): unbekannter Blocktyp wird abgelehnt", () => {
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [{ id: "c", title: "A", order: 0, blocks: [{ id: "b1", type: "not_a_real_type" }] }],
  });
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("kein bekannter Blocktyp")));
});

test("validateCourse(): quiz.correct ausserhalb der Options-Liste wird abgelehnt", () => {
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [{
      id: "c", title: "A", order: 0,
      blocks: [{ id: "b1", type: "quiz", question: "?", options: ["a", "b"], correct: 5 }],
    }],
  });
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("Options-Liste")));
});

test("validateCourse(): heading.level ausserhalb 1-6 wird abgelehnt", () => {
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [{ id: "c", title: "A", order: 0, blocks: [{ id: "b1", type: "heading", level: 12 }] }],
  });
  assert.strictEqual(result.valid, false);
});

test("validateCourse(): fehlende optionale Felder (design/scorm/pageChrome) sind kein Fehler", () => {
  const result = validateCourse({
    id: "c1", title: "Alter Export ohne neuere Felder",
    chapters: [{ id: "c", title: "A", order: 0, blocks: [] }],
  });
  assert.strictEqual(result.valid, true);
});

test("migrations: aktuelle Version braucht keine Migration (migratedFrom === null)", () => {
  const course = { id: "c1" };
  const result = migrate(course, APP.schemaVersion);
  assert.strictEqual(result.migratedFrom, null);
  assert.strictEqual(result.course, course);
});

test("migrations: eine neuere-als-App Version ist nicht migrierbar", () => {
  assert.throws(() => migrate({}, APP.schemaVersion + 1));
});

test("isKnownVersion(): grenzwertig und unplausible Werte", () => {
  assert.strictEqual(isKnownVersion(APP.schemaVersion), true);
  assert.strictEqual(isKnownVersion(APP.schemaVersion + 1), false);
  assert.strictEqual(isKnownVersion(0), false);
  assert.strictEqual(isKnownVersion(-1), false);
  assert.strictEqual(isKnownVersion("1"), false);
  assert.strictEqual(isKnownVersion(null), false);
  assert.strictEqual(isKnownVersion(undefined), false);
});

test("validateCourse(): mehr Tipps als Antworten bzw. Zeilen werden abgelehnt", () => {
  const course = blocks => ({ id: "c1", title: "X", chapters: [{ id: "c", title: "A", order: 0, blocks }] });
  const quiz = validateCourse(course([
    { id: "b1", type: "quiz", question: "?", options: ["a", "b"], correct: 0, optionHints: ["", "", "zu viel"] },
  ]));
  assert.strictEqual(quiz.valid, false);
  assert.ok(quiz.errors.some(e => e.includes("optionHints")));

  const match = validateCourse(course([
    { id: "b2", type: "zuordnung", pairs: [{ left: "a", right: "b" }], pairHints: ["", "zu viel"] },
  ]));
  assert.strictEqual(match.valid, false);
  assert.ok(match.errors.some(e => e.includes("pairHints")));
});

test("Gegenprobe: kuerzere Tipp-Listen sind gueltig (leere Enden werden weggekuerzt)", () => {
  const result = validateCourse({
    id: "c1", title: "X",
    chapters: [{ id: "c", title: "A", order: 0, blocks: [
      { id: "b1", type: "quiz", question: "?", options: ["a", "b", "c"], correct: 0, optionHints: ["", "Tipp"] },
    ] }],
  });
  assert.strictEqual(result.valid, true);
});
