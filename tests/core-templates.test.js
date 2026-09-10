/**
 * tests/core-templates.test.js – Projektstart-Vorlage (Schritt 10)
 * ====================================================================
 * Die Vorlage muss die drei im Prüfkriterium genannten Inhaltstypen
 * (Text, Bild, Frage) enthalten und ein gegen core/schema.js gültiges
 * Kursobjekt liefern - sonst würde State.setCourse() beim Auswählen der
 * Vorlage im Projektstart-Dialog ein defektes Dokument aktivieren.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createTemplateCourse } from "../core/templates.js";
import { validateCourse } from "../core/schema.js";
import { BLOCK_TYPES } from "../core/block-types.js";

test("createTemplateCourse(): liefert ein gültiges Kursobjekt", () => {
  const course = createTemplateCourse();
  const result = validateCourse(course);
  assert.deepStrictEqual(result.errors, []);
  assert.strictEqual(result.valid, true);
});

test("createTemplateCourse(): genau ein Kapitel mit Text, Bild und Frage", () => {
  const course = createTemplateCourse();
  assert.strictEqual(course.chapters.length, 1);
  const types = course.chapters[0].blocks.map(b => b.type);
  assert.ok(types.includes(BLOCK_TYPES.TEXT), "Text-Block fehlt");
  assert.ok(types.includes(BLOCK_TYPES.IMAGE), "Bild-Block fehlt");
  assert.ok(types.includes(BLOCK_TYPES.QUIZ), "Frage-Block fehlt");
});

test("createTemplateCourse(): Quizfrage hat einen gültigen correct-Index in Options-Reichweite", () => {
  const course = createTemplateCourse();
  const quiz = course.chapters[0].blocks.find(b => b.type === BLOCK_TYPES.QUIZ);
  assert.ok(quiz.options.length > 0);
  assert.ok(quiz.correct >= 0 && quiz.correct < quiz.options.length);
});

test("createTemplateCourse(): zwei Aufrufe liefern unabhängige Objekte mit unterschiedlichen IDs", () => {
  const a = createTemplateCourse();
  const b = createTemplateCourse();
  assert.notStrictEqual(a.id, b.id);
  assert.notStrictEqual(a.chapters[0].id, b.chapters[0].id);
  assert.notStrictEqual(a.chapters[0].blocks[0].id, b.chapters[0].blocks[0].id);
});
