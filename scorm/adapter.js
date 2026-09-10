/**
 * scorm/adapter.js – eine einzige SCORM-Statusabbildung (Schritt 08)
 * ========================================================================
 * Bugfund F06 (App_REVIEW...): "Bei on_quiz_pass überschreibt markCompleted()
 * außerdem das zuvor gemeldete passed mit completed." Ursache: zwei
 * getrennte Funktionen (submitSuccess() und markCompleted()) schrieben
 * nacheinander unterschiedliche Werte in dasselbe Feld. mapStatus() ist die
 * EINZIGE Stelle, die entscheidet, welcher Status als nächstes gilt - der
 * Aufrufer (exporter/scorm-runtime.js) schreibt nur noch, was diese eine
 * Funktion zurückgibt, nie mehr eigene Teilentscheidungen danach.
 *
 * completionStatus/successStatus getrennt (wie SCORM 2004 es ohnehin tut) -
 * für 1.2 mappt der Aufrufer auf das eine cmi.core.lesson_status-Feld
 * (successStatus hat Vorrang, wenn gesetzt: eine bewertete, abgegebene
 * Prüfung ist aussagekräftiger als "irgendwas wurde durchgeklickt").
 *
 * null bedeutet ausdrücklich "nichts schreiben" - das ist der Mechanismus,
 * der ein bereits gemeldetes "passed" beim reinen Wiederansehen (z.B. der
 * Lernende hat in dieser Sitzung noch nichts neu abgegeben) erhält: ohne
 * neue, vollständige Abgabe wird der zuvor im LMS gespeicherte Wert
 * schlicht nicht angefasst.
 *
 * Abhängigkeiten: keine
 */

/**
 * @param {{hasAssessment: boolean, complete: boolean, passed: boolean|null}} input
 *   hasAssessment: hat der Kurs überhaupt bewertete Fragen?
 *   complete: sind alle Fragen abgegeben (siehe player/assessment.js#summarizeAssessment)?
 *   passed: nur aussagekräftig wenn complete === true
 * @returns {{completionStatus: 'completed'|null, successStatus: 'passed'|'failed'|null}}
 */
export function mapStatus({ hasAssessment, complete, passed }) {
  if (!hasAssessment) {
    return { completionStatus: complete ? "completed" : null, successStatus: null };
  }
  if (!complete) {
    return { completionStatus: null, successStatus: null };
  }
  return { completionStatus: "completed", successStatus: passed ? "passed" : "failed" };
}

/**
 * SCORM 1.2 kennt nur EIN Statusfeld (cmi.core.lesson_status) statt
 * getrennter completion_status/success_status wie 2004.
 * @param {{completionStatus: string|null, successStatus: string|null}} mapped
 * @returns {string|null} 'passed'|'failed'|'completed'|null (nichts schreiben)
 */
export function toLegacyLessonStatus({ completionStatus, successStatus }) {
  return successStatus || completionStatus || null;
}
