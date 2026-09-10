/**
 * player/assessment.js – Fragenliste und Bewertung (Schritt 08)
 * ==================================================================
 * Bugfund F06 (App_REVIEW...): "Bewertung nutzt nur bisherige Antwort-
 * ereignisse. Eine richtige Antwort liefert sofort 100 %, unabhängig von
 * übrigen Fragen." Ursache: der Nenner der Prozentrechnung war die Anzahl
 * bisher beantworteter Fragen, nicht die Gesamtzahl im Kurs.
 *
 * collectQuestionIds() läuft zur EXPORT-Zeit (echtes ES-Modul, hier direkt
 * testbar) und liefert die vollständige, hier bewusst noch gleich
 * gewichtete Fragenliste (Gewichtung pro Frage ist Schritt 14). Die Anzahl
 * wird als fester Wert in die Runtime-Konfiguration eingebettet (siehe
 * exporter/scorm-runtime.js#CFG.totalQuestions) - die Laufzeit-Prozent-
 * rechnung dort spiegelt summarizeAssessment() unten, kann dessen Code aber
 * nicht importieren (ES5-String-Laufzeit ohne Modul-System, siehe
 * Datei-Kommentar dort). Wird über tests/assessment-scoring.test.js
 * (node:vm) gegen Drift geprüft.
 *
 * Abhängigkeiten: core/block-types.js
 */

import { BLOCK_TYPES } from "../core/block-types.js";

const QUESTION_TYPES = new Set([
  BLOCK_TYPES.QUIZ, BLOCK_TYPES.QUIZ_MULTI, BLOCK_TYPES.TRUE_FALSE,
  BLOCK_TYPES.LUECKE, BLOCK_TYPES.ZUORDNUNG, BLOCK_TYPES.HOTSPOT,
]);

/**
 * @param {object} course
 * @returns {string[]} stabile block.id's aller bewertbaren Fragen, kursweit,
 *   in Dokumentreihenfolge - NICHT nur die bisher beantworteten.
 */
export function collectQuestionIds(course) {
  const ids = [];
  for (const chapter of course.chapters || []) {
    for (const block of chapter.blocks || []) {
      if (QUESTION_TYPES.has(block.type)) ids.push(block.id);
    }
  }
  return ids;
}

/**
 * Referenzimplementierung der Bewertung (Code-Idee D aus dem Review,
 * angepasst: keine Gewichtung pro Frage, siehe Datei-Kommentar). Reine
 * Funktion, keine API-Aufrufe.
 *
 * @param {string[]} questionIds - Ergebnis von collectQuestionIds()
 * @param {Object<string, {correct: boolean, submitted: boolean}>} answers
 * @param {number|null} passingPercent - null = keine Bestehensgrenze konfiguriert
 * @returns {{rawPercent: number|null, answeredCount: number, totalCount: number,
 *            complete: boolean, passed: boolean|null}}
 *   passed ist null, wenn keine Bestehensgrenze konfiguriert ist (dann ist
 *   "bestanden/nicht bestanden" fachlich nicht anwendbar, siehe Schritt 08-
 *   Vorgabe "vorläufige Punkte, abgegebene Prüfung und bestanden/nicht
 *   bestanden fachlich trennen").
 */
export function summarizeAssessment(questionIds, answers, passingPercent) {
  const total = questionIds.length;
  const answered = questionIds.filter(id => answers[id]?.submitted === true);
  const correct = answered.filter(id => answers[id]?.correct === true).length;

  const rawPercent = answered.length > 0 ? Math.round(correct / total * 100) : null;
  const complete = total > 0 && answered.length === total;

  let passed = null;
  if (passingPercent !== null && complete) {
    passed = (correct / total * 100) >= passingPercent;
  }

  return { rawPercent, answeredCount: answered.length, totalCount: total, complete, passed };
}
