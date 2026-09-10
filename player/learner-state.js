/**
 * player/learner-state.js – kompakter Lernzustand (Schritt 08)
 * =================================================================
 * Definiert die Form dessen, was für eine sinnvolle Wiederaufnahme nötig
 * ist: beantwortete Fragen, abgehakte Checklisten-Punkte, zuletzt
 * besuchtes Kapitel. Wird von scorm/resume-codec.js in cmi.suspend_data
 * kompakt kodiert/dekodiert.
 *
 * Abhängigkeiten: keine
 */

/** @returns {{answers: object, checklists: object, lastChapterId: string|null}} */
export function createLearnerState() {
  return { answers: {}, checklists: {}, lastChapterId: null };
}

/**
 * @param {object} state
 * @param {string} questionId
 * @param {{correct: boolean, submitted?: boolean}} result
 */
export function recordAnswer(state, questionId, { correct, submitted = true }) {
  state.answers[questionId] = { correct: !!correct, submitted: !!submitted };
}

/**
 * @param {object} state
 * @param {string} blockId
 * @param {number[]} checkedIndices
 */
export function recordChecklist(state, blockId, checkedIndices) {
  state.checklists[blockId] = [...checkedIndices].sort((a, b) => a - b);
}

/**
 * @param {object} state
 * @param {string|null} chapterId
 */
export function setLastChapter(state, chapterId) {
  state.lastChapterId = chapterId || null;
}
