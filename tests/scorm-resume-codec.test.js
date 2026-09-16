/**
 * tests/scorm-resume-codec.test.js – Unit-Tests fuer scorm/resume-codec.js (Schritt 08)
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeSuspendData, decodeSuspendData, MAX_SUSPEND_DATA_LENGTH } from "../scorm/resume-codec.js";
import { createLearnerState, recordAnswer, recordChecklist, setLastChapter } from "../player/learner-state.js";

test("encode/decode: Rundreise erhaelt Antworten, Checklisten und letztes Kapitel", () => {
  const state = createLearnerState();
  recordAnswer(state, "q1", { correct: true });
  recordAnswer(state, "q2", { correct: false });
  recordChecklist(state, "chk1", [0, 2, 4]);
  setLastChapter(state, "chapter_abc");

  const { data, overflow } = encodeSuspendData(state);
  assert.strictEqual(overflow, false);
  const decoded = decodeSuspendData(data);

  assert.strictEqual(decoded.lastChapterId, "chapter_abc");
  assert.deepStrictEqual(decoded.answers.q1, { correct: true, submitted: true });
  assert.deepStrictEqual(decoded.answers.q2, { correct: false, submitted: true });
  assert.deepStrictEqual(decoded.checklists.chk1, [0, 2, 4]);
});

test("encode(): unbeantwortete Fragen (submitted=false) werden nicht mit kodiert", () => {
  const state = createLearnerState();
  recordAnswer(state, "q1", { correct: true, submitted: false });
  const { data } = encodeSuspendData(state);
  const decoded = decodeSuspendData(data);
  assert.strictEqual(decoded.answers.q1, undefined);
});

test("decode(): leerer/fremder String -> leerer Zustand, kein Crash", () => {
  assert.deepStrictEqual(decodeSuspendData(""), { answers: {}, checklists: {}, lastChapterId: null });
  assert.deepStrictEqual(decodeSuspendData(null), { answers: {}, checklists: {}, lastChapterId: null });
  assert.deepStrictEqual(decodeSuspendData("irgendwas,anderes"), { answers: {}, checklists: {}, lastChapterId: null });
});

test("Größenbudget: bleibt innerhalb von 4096 Zeichen fuer einen realistischen Kurs (50 Fragen)", () => {
  const state = createLearnerState();
  for (let i = 0; i < 50; i++) {
    recordAnswer(state, `block_${1700000000000 + i}_${"abcde"}`, { correct: i % 2 === 0 });
  }
  setLastChapter(state, "chapter_1700000000000_xyz12");
  const { data, overflow } = encodeSuspendData(state);
  assert.ok(data.length <= MAX_SUSPEND_DATA_LENGTH);
  assert.strictEqual(overflow, false);
});

test("Größenbudget: bei Überschreitung werden zuerst Checklisten weggelassen, sichtbar über overflow/droppedChecklists", () => {
  const state = createLearnerState();
  // Genug Antworten, dass Checklisten das Budget sprengen, Antworten allein aber nicht.
  for (let i = 0; i < 50; i++) {
    recordAnswer(state, `q_${i}_${"x".repeat(30)}`, { correct: true });
  }
  for (let i = 0; i < 50; i++) {
    recordChecklist(state, `c_${i}_${"y".repeat(30)}`, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  }
  const { data, overflow, droppedChecklists } = encodeSuspendData(state);
  assert.ok(data.length <= MAX_SUSPEND_DATA_LENGTH, "das Ergebnis MUSS innerhalb des Budgets bleiben");
  assert.strictEqual(overflow, true);
  assert.strictEqual(droppedChecklists, true);
  // Antworten bleiben trotzdem vollstaendig erhalten - Checklisten sind nicht bewertungsrelevant
  const decoded = decodeSuspendData(data);
  assert.strictEqual(Object.keys(decoded.answers).length, 50);
  assert.strictEqual(Object.keys(decoded.checklists).length, 0);
});

test("Größenbudget: im Extremfall werden Antworten sichtbar gekuerzt statt den String kaputt abzuschneiden", () => {
  const state = createLearnerState();
  for (let i = 0; i < 500; i++) {
    recordAnswer(state, `question_id_number_${i}_${"z".repeat(20)}`, { correct: true });
  }
  const { data, overflow, droppedAnswers } = encodeSuspendData(state);
  assert.ok(data.length <= MAX_SUSPEND_DATA_LENGTH);
  assert.strictEqual(overflow, true);
  assert.ok(droppedAnswers > 0);
  // Das Ergebnis bleibt ein gueltig dekodierbarer String, kein abgeschnittener JSON-Muell.
  const decoded = decodeSuspendData(data);
  assert.ok(Object.keys(decoded.answers).length > 0);
  assert.ok(Object.keys(decoded.answers).length < 500);
});

test("encode/decode: richtig nach einem Tipp (Schritt 14c) bleibt erhalten, aeltere 0/1-Staende lesen sich unveraendert", () => {
  const state = createLearnerState();
  recordAnswer(state, "q1", { correct: true, tip: true });
  recordAnswer(state, "q2", { correct: false, tip: true });
  const { data } = encodeSuspendData(state);
  assert.match(data, /q1:2/);
  assert.match(data, /q2:0/, "ein Tipp ohne richtige Antwort ist kein eigener Zustand");

  const decoded = decodeSuspendData(data);
  assert.deepStrictEqual(decoded.answers.q1, { correct: true, submitted: true, tip: true });
  assert.deepStrictEqual(decoded.answers.q2, { correct: false, submitted: true });
  assert.deepStrictEqual(decodeSuspendData("v1||alt:1|").answers.alt, { correct: true, submitted: true });
});
