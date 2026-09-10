/**
 * tests/player-assessment.test.js – Unit-Tests fuer player/assessment.js (Schritt 08)
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { collectQuestionIds, summarizeAssessment } from "../player/assessment.js";
import { buildSampleCourse, SAMPLE_QUESTION_COUNT } from "./fixtures/sample-course.js";

test("collectQuestionIds(): findet alle zehn Fragen des Beispielkurses, kursweit", () => {
  const course = buildSampleCourse();
  const ids = collectQuestionIds(course);
  assert.strictEqual(ids.length, SAMPLE_QUESTION_COUNT);
  assert.strictEqual(new Set(ids).size, ids.length, "IDs sollten eindeutig sein");
});

test("collectQuestionIds(): ignoriert Nicht-Fragen-Bloecke (Bild, Tabelle, Checkliste)", () => {
  const course = buildSampleCourse();
  const ids = collectQuestionIds(course);
  const imageId = course.chapters[0].blocks[0].id;
  const checklistId = course.chapters[2].blocks[0].id;
  assert.ok(!ids.includes(imageId));
  assert.ok(!ids.includes(checklistId));
});

test("F06: eine von zehn richtig beantworteten Fragen ergibt hoechstens 10%, nicht 100%", () => {
  const questionIds = ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10"];
  const answers = { q1: { correct: true, submitted: true } };
  const result = summarizeAssessment(questionIds, answers, 80);
  assert.strictEqual(result.rawPercent, 10);
  assert.notStrictEqual(result.rawPercent, 100);
});

test("summarizeAssessment(): rawPercent ist null, solange nichts beantwortet wurde", () => {
  const result = summarizeAssessment(["q1", "q2"], {}, 80);
  assert.strictEqual(result.rawPercent, null);
  assert.strictEqual(result.complete, false);
});

test("summarizeAssessment(): complete erst wenn ALLE Fragen abgegeben sind", () => {
  const questionIds = ["q1", "q2", "q3"];
  const partial = summarizeAssessment(questionIds, {
    q1: { correct: true, submitted: true }, q2: { correct: false, submitted: true },
  }, 50);
  assert.strictEqual(partial.complete, false);
  assert.strictEqual(partial.passed, null, "vor Abgabe aller Fragen ist bestanden/nicht bestanden nicht anwendbar");

  const full = summarizeAssessment(questionIds, {
    q1: { correct: true, submitted: true }, q2: { correct: false, submitted: true }, q3: { correct: true, submitted: true },
  }, 50);
  assert.strictEqual(full.complete, true);
  assert.strictEqual(full.passed, true); // 2/3 = 67% >= 50%
});

test("summarizeAssessment(): ohne Bestehensgrenze bleibt passed immer null", () => {
  const questionIds = ["q1"];
  const result = summarizeAssessment(questionIds, { q1: { correct: true, submitted: true } }, null);
  assert.strictEqual(result.complete, true);
  assert.strictEqual(result.passed, null);
});

test("summarizeAssessment(): falsche und unbeantwortete Fragen zaehlen nicht als richtig", () => {
  const questionIds = ["q1", "q2", "q3", "q4"];
  const result = summarizeAssessment(questionIds, {
    q1: { correct: true, submitted: true },
    q2: { correct: false, submitted: true },
    // q3, q4 unbeantwortet
  }, 50);
  assert.strictEqual(result.answeredCount, 2);
  assert.strictEqual(result.rawPercent, 25); // 1 von 4 gesamt richtig
});
