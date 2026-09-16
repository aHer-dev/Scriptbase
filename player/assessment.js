/**
 * player/assessment.js – Fragenliste und Bewertung (Schritt 08, 14c)
 * ==================================================================
 * Bugfund F06 (App_REVIEW...): "Bewertung nutzt nur bisherige Antwort-
 * ereignisse. Eine richtige Antwort liefert sofort 100 %, unabhängig von
 * übrigen Fragen." Ursache: der Nenner der Prozentrechnung war die Anzahl
 * bisher beantworteter Fragen, nicht die Gesamtzahl im Kurs.
 *
 * collectQuestionIds()/collectAssessmentIds() laufen zur EXPORT-Zeit (echte
 * ES-Module, hier direkt testbar). Die Listen werden als feste Werte in die
 * Runtime-Konfiguration eingebettet (siehe exporter/scorm-runtime.js#CFG) -
 * die Laufzeit-Prozentrechnung dort spiegelt summarizeAssessment() unten,
 * kann dessen Code aber nicht importieren (ES5-String-Laufzeit ohne
 * Modul-System, siehe Datei-Kommentar dort). Wird über
 * tests/assessment-scoring.test.js (node:vm) gegen Drift geprüft.
 *
 * Schritt 14c: jede Frage hat eine Wertung (core/block-types.js#SCORING).
 * Punktzahl und Bestehen rechnen nur mit bewerteten Fragen, der Abschluss
 * verlangt bewertete UND Übungsfragen, freiwillige zählen für nichts. Ohne
 * gesetzte Wertung ist jede Frage bewertet - ältere Kurse rechnen unverändert.
 *
 * Abhängigkeiten: core/block-types.js
 */

import { QUESTION_BLOCK_TYPES, SCORING, scoringOf } from "../core/block-types.js";

/**
 * @param {object} course
 * @returns {string[]} stabile block.id's aller Fragen, kursweit, in
 *   Dokumentreihenfolge - unabhängig von ihrer Wertung.
 */
export function collectQuestionIds(course) {
  return collectAssessmentIds(course).all;
}

/**
 * @param {object} course
 * @returns {{all: string[], graded: string[], required: string[]}}
 *   graded: zählen zur Punktzahl; required: bewertet oder Übung (Pflicht).
 */
export function collectAssessmentIds(course) {
  const out = { all: [], graded: [], required: [] };
  for (const chapter of course.chapters || []) {
    for (const block of chapter.blocks || []) {
      if (!QUESTION_BLOCK_TYPES.has(block.type)) continue;
      const scoring = scoringOf(block);
      out.all.push(block.id);
      if (scoring === SCORING.GRADED) out.graded.push(block.id);
      if (scoring !== SCORING.OPTIONAL) out.required.push(block.id);
    }
  }
  return out;
}

/**
 * Kursweite Fakten für exporter/scorm-runtime.js#buildScormRuntime().
 * @param {object} course
 */
export function assessmentRuntimeInfo(course) {
  const ids = collectAssessmentIds(course);
  return {
    totalQuestions: ids.graded.length,
    questionIds: ids.all,
    gradedIds: ids.graded,
    requiredIds: ids.required,
  };
}

/**
 * Referenzimplementierung der Bewertung. Reine Funktion, keine API-Aufrufe.
 *
 * @param {string[]} gradedIds - bewertete Fragen (collectAssessmentIds().graded)
 * @param {Object<string, {correct: boolean, submitted: boolean}>} answers
 * @param {number|null} passingPercent - null = keine Bestehensgrenze konfiguriert
 * @param {string[]} [requiredIds] - Pflichtfragen; ohne Angabe die bewerteten
 * @returns {{rawPercent: number|null, answeredCount: number, totalCount: number,
 *            requiredCount: number, requiredAnswered: number,
 *            complete: boolean, passed: boolean|null}}
 *   complete: alle Pflichtfragen abgegeben. passed ist null, wenn keine
 *   Bestehensgrenze konfiguriert ist, noch Pflichtfragen offen sind oder es
 *   keine bewertete Frage gibt (siehe Schritt 08-Vorgabe "vorläufige Punkte,
 *   abgegebene Prüfung und bestanden/nicht bestanden fachlich trennen").
 */
export function summarizeAssessment(gradedIds, answers, passingPercent, requiredIds = gradedIds) {
  const total = gradedIds.length;
  const answered = gradedIds.filter(id => answers[id]?.submitted === true);
  const correct = answered.filter(id => answers[id]?.correct === true).length;

  const rawPercent = answered.length > 0 ? Math.round(correct / total * 100) : null;
  const requiredAnswered = requiredIds.filter(id => answers[id]?.submitted === true).length;
  const complete = requiredIds.length > 0 && requiredAnswered === requiredIds.length;

  let passed = null;
  if (passingPercent !== null && complete && total > 0) {
    passed = (correct / total * 100) >= passingPercent;
  }

  return {
    rawPercent, answeredCount: answered.length, totalCount: total,
    requiredCount: requiredIds.length, requiredAnswered, complete, passed,
  };
}
