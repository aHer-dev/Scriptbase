/**
 * tests/core-structure-edit.test.js – Duplizieren/Verschieben ohne Drag&Drop
 * =============================================================================
 * Schritt 10, Prüfkriterium: ein Kapitel mit Text/Bild/Frage lässt sich
 * vollständig ohne Drag-and-drop erstellen, duplizieren und umordnen.
 * Deckt die core/-Funktionen ab, die editor.js und sidebar.js dafür
 * aufrufen (duplicateBlock, duplicateChapter, moveChapter, moveBlock).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createChapter, addBlock, moveBlock, duplicateBlock } from "../core/chapter.js";
import { createBlock } from "../core/block-types.js";
import { createCourse, addChapter, moveChapter, duplicateChapter } from "../core/course.js";

function courseWithTextImageQuizChapter() {
  const course = createCourse("Testkurs");
  const chapter = createChapter("Kapitel 1");
  addBlock(chapter, createBlock("text"));
  addBlock(chapter, createBlock("image"));
  addBlock(chapter, createBlock("quiz"));
  addChapter(course, chapter);
  return { course, chapter };
}

test("duplicateBlock(): neuer Block liegt direkt hinter dem Original, eigene ID", () => {
  const { chapter } = courseWithTextImageQuizChapter();
  const originalId = chapter.blocks[0].id;
  const copy = duplicateBlock(chapter, originalId);

  assert.ok(copy, "duplicateBlock() sollte den neuen Block zurückgeben");
  assert.notStrictEqual(copy.id, originalId, "Duplikat braucht eine eigene ID");
  assert.strictEqual(chapter.blocks.length, 4);
  assert.strictEqual(chapter.blocks[1].id, copy.id, "Duplikat muss direkt hinter dem Original stehen");
  assert.strictEqual(chapter.blocks[0].id, originalId, "Original bleibt unverändert an seiner Stelle");
});

test("duplicateBlock(): Inhalt wird tief kopiert, nicht referenziert", () => {
  const { chapter } = courseWithTextImageQuizChapter();
  const quizBlock = chapter.blocks[2];
  quizBlock.options = ["A", "B"];
  const copy = duplicateBlock(chapter, quizBlock.id);
  copy.options.push("C");
  assert.deepStrictEqual(quizBlock.options, ["A", "B"], "Original darf durch Änderung am Duplikat nicht mitverändert werden");
});

test("duplicateBlock(): unbekannte ID -> null, keine Änderung", () => {
  const { chapter } = courseWithTextImageQuizChapter();
  const before = chapter.blocks.length;
  const result = duplicateBlock(chapter, "nicht-vorhanden");
  assert.strictEqual(result, null);
  assert.strictEqual(chapter.blocks.length, before);
});

test("moveBlock(): verschiebt und bleibt an den Rändern stehen (keine Exception, kein Herausfallen)", () => {
  const { chapter } = courseWithTextImageQuizChapter();
  const [text, image, quiz] = chapter.blocks;

  moveBlock(chapter, image.id, -1);
  assert.deepStrictEqual(chapter.blocks.map(b => b.id), [image.id, text.id, quiz.id]);

  moveBlock(chapter, image.id, -1); // bereits ganz oben -> bleibt oben
  assert.strictEqual(chapter.blocks[0].id, image.id);

  moveBlock(chapter, image.id, 5); // Delta groesser als Laenge -> landet am Ende, kein Crash
  assert.strictEqual(chapter.blocks[chapter.blocks.length - 1].id, image.id);
});

test("duplicateChapter(): neues Kapitel + alle Blöcke bekommen frische IDs", () => {
  const { course, chapter } = courseWithTextImageQuizChapter();
  const originalBlockIds = chapter.blocks.map(b => b.id);

  const copy = duplicateChapter(course, chapter.id);

  assert.ok(copy);
  assert.notStrictEqual(copy.id, chapter.id);
  assert.strictEqual(course.chapters.length, 2);
  assert.strictEqual(course.chapters[1].id, copy.id, "Duplikat muss direkt hinter dem Original stehen");
  assert.strictEqual(copy.blocks.length, 3);
  copy.blocks.forEach((b, i) => {
    assert.notStrictEqual(b.id, originalBlockIds[i], "jeder kopierte Block braucht eine eigene ID (z.B. fuer SCORM-Interaktions-IDs)");
    assert.strictEqual(b.type, chapter.blocks[i].type);
  });
  assert.deepStrictEqual(course.chapters.map(c => c.order), [0, 1], "order wird nach dem Einfuegen neu vergeben");
});

test("duplicateChapter(): Original bleibt beim Bearbeiten des Duplikats unveraendert", () => {
  const { course, chapter } = courseWithTextImageQuizChapter();
  const copy = duplicateChapter(course, chapter.id);
  copy.title = "Kopie - geaendert";
  copy.blocks[0].content = "geaendert";
  assert.strictEqual(chapter.title, "Kapitel 1");
  assert.notStrictEqual(chapter.blocks[0].content, "geaendert");
});

test("moveChapter(): verschiebt und bleibt an den Raendern stehen", () => {
  const course = createCourse("Testkurs");
  const ch1 = createChapter("Eins"); addChapter(course, ch1);
  const ch2 = createChapter("Zwei"); addChapter(course, ch2);
  const ch3 = createChapter("Drei"); addChapter(course, ch3);

  moveChapter(course, ch3.id, -1);
  assert.deepStrictEqual(course.chapters.map(c => c.id), [ch1.id, ch3.id, ch2.id]);
  assert.deepStrictEqual(course.chapters.map(c => c.order), [0, 1, 2], "order folgt der neuen Reihenfolge");

  moveChapter(course, ch1.id, -1); // bereits ganz oben -> bleibt oben, kein Crash
  assert.strictEqual(course.chapters[0].id, ch1.id);
});

test("moveChapter()/duplicateChapter(): unbekannte ID -> keine Aenderung, kein Crash", () => {
  const { course } = courseWithTextImageQuizChapter();
  const before = course.chapters.map(c => c.id);
  moveChapter(course, "nicht-vorhanden", 1);
  assert.deepStrictEqual(course.chapters.map(c => c.id), before);
  assert.strictEqual(duplicateChapter(course, "nicht-vorhanden"), null);
});
