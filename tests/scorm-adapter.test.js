/**
 * tests/scorm-adapter.test.js – Unit-Tests fuer scorm/adapter.js (Schritt 08)
 * ================================================================================
 * Bugfund F06: markCompleted() ueberschrieb ein bereits gemeldetes "passed"
 * mit "completed", weil zwei getrennte Funktionen nacheinander schrieben.
 * mapStatus() ist die einzige Stelle, die das entscheidet.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mapStatus, toLegacyLessonStatus } from "../scorm/adapter.js";

test("ohne Bewertung: completed sobald complete=true, sonst nichts", () => {
  assert.deepStrictEqual(mapStatus({ hasAssessment: false, complete: true, passed: null }),
    { completionStatus: "completed", successStatus: null });
  assert.deepStrictEqual(mapStatus({ hasAssessment: false, complete: false, passed: null }),
    { completionStatus: null, successStatus: null });
});

test("mit Bewertung, aber noch nicht abgegeben: nichts schreiben (kein verfruehtes completed/passed)", () => {
  assert.deepStrictEqual(mapStatus({ hasAssessment: true, complete: false, passed: null }),
    { completionStatus: null, successStatus: null });
});

test("F06: mit Bewertung UND abgegeben: passed/failed, niemals nachtraeglich blosses 'completed'", () => {
  assert.deepStrictEqual(mapStatus({ hasAssessment: true, complete: true, passed: true }),
    { completionStatus: "completed", successStatus: "passed" });
  assert.deepStrictEqual(mapStatus({ hasAssessment: true, complete: true, passed: false }),
    { completionStatus: "completed", successStatus: "failed" });
});

test("toLegacyLessonStatus(): successStatus hat Vorrang vor completionStatus (SCORM 1.2, ein Feld)", () => {
  assert.strictEqual(toLegacyLessonStatus({ completionStatus: "completed", successStatus: "passed" }), "passed");
  assert.strictEqual(toLegacyLessonStatus({ completionStatus: "completed", successStatus: "failed" }), "failed");
  assert.strictEqual(toLegacyLessonStatus({ completionStatus: "completed", successStatus: null }), "completed");
  assert.strictEqual(toLegacyLessonStatus({ completionStatus: null, successStatus: null }), null);
});

test(
  "F06: ein bereits bestandener Kurs wird beim reinen Wiederansehen (nichts neu abgegeben) nicht herabgestuft",
  () => {
    // Die Sitzung startet z.B. nach einem Neuladen wieder mit complete=false
    // (nichts wurde DIESE Sitzung abgegeben) - mapStatus() liefert dann
    // bewusst {null, null}, der Aufrufer schreibt in diesem Fall NICHTS,
    // wodurch der vom LMS bereits gespeicherte "passed"-Wert unangetastet bleibt.
    const result = mapStatus({ hasAssessment: true, complete: false, passed: null });
    assert.strictEqual(toLegacyLessonStatus(result), null, "null => Aufrufer darf nicht schreiben, alter Wert bleibt bestehen");
  }
);
