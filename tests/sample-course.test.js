/**
 * tests/sample-course.test.js – Konsistenzpruefung der Test-Fixture
 * =====================================================================
 * Kein Bugfix-Regressionstest, sondern die Grundlage dafuer: stellt sicher,
 * dass tests/fixtures/sample-course.js tatsaechlich das liefert, was der
 * Arbeitsplan fuer Schritt 01 verlangt (drei Kapitel, Bild, Tabelle, zehn
 * gleich gewichtete Quizfragen, Checkliste), und dass die dafuer verwendeten
 * core/-Factories konsistent zusammenspielen.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSampleCourse, SAMPLE_QUESTION_COUNT } from "./fixtures/sample-course.js";

test("Beispielkurs: drei Kapitel in der erwarteten Reihenfolge", () => {
  const course = buildSampleCourse();
  assert.strictEqual(course.chapters.length, 3);
  assert.deepStrictEqual(course.chapters.map(c => c.order), [0, 1, 2]);
});

test("Beispielkurs: Kapitel 1 enthaelt Bild und Tabelle", () => {
  const course = buildSampleCourse();
  const types = course.chapters[0].blocks.map(b => b.type);
  assert.ok(types.includes("image"), "Bild-Block fehlt");
  assert.ok(types.includes("table"), "Tabellen-Block fehlt");
});

test(`Beispielkurs: Kapitel 2 enthaelt genau ${SAMPLE_QUESTION_COUNT} gleich gewichtete Quizfragen`, () => {
  const course = buildSampleCourse();
  const quizBlocks = course.chapters[1].blocks.filter(b => b.type === "quiz");
  assert.strictEqual(quizBlocks.length, SAMPLE_QUESTION_COUNT);
  assert.strictEqual(SAMPLE_QUESTION_COUNT, 10);
  for (const q of quizBlocks) {
    assert.strictEqual(q.options.length, 4, `Frage "${q.question}" sollte 4 Optionen haben`);
    assert.ok(q.question.trim().length > 0);
    assert.ok(Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.options.length);
  }
});

test("Beispielkurs: Kapitel 3 enthaelt eine Checkliste mit Punkten", () => {
  const course = buildSampleCourse();
  const checklist = course.chapters[2].blocks.find(b => b.type === "checkliste");
  assert.ok(checklist, "Checklisten-Block fehlt");
  assert.ok(checklist.items.length >= 1);
});

test("Beispielkurs: alle Block- und Kapitel-IDs sind eindeutig", () => {
  const course = buildSampleCourse();
  const chapterIds = course.chapters.map(c => c.id);
  const blockIds = course.chapters.flatMap(c => c.blocks.map(b => b.id));
  assert.strictEqual(new Set(chapterIds).size, chapterIds.length, "doppelte Kapitel-ID");
  assert.strictEqual(new Set(blockIds).size, blockIds.length, "doppelte Block-ID");
});
