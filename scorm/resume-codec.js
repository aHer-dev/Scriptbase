/**
 * scorm/resume-codec.js – Lernzustand kompakt in cmi.suspend_data (Schritt 08)
 * ================================================================================
 * SCORM 1.2 garantiert nur 4096 Zeichen für cmi.suspend_data (siehe Review,
 * Code-Idee D). Ein delimiter-basiertes Format statt JSON spart das
 * Anführungszeichen-/Klammer-Overhead; Frage-/Block-IDs bleiben VOLLSTÄNDIG
 * (keine Positions-Indizes), damit ein Update mit umsortierten Kapiteln
 * (Schritt 15-Testfall) Antworten weiterhin der richtigen Frage zuordnet,
 * statt stillschweigend Positionen zu verwechseln.
 *
 * Format: "v1|<lastChapterId>|<answers>|<checklists>"
 *   answers     = "id1:1,id2:0,id3:2" (Frage-ID:Ergebnis, Komma-getrennt;
 *                 1 richtig, 2 richtig nach einem Tipp, 0 falsch - Schritt 14c.
 *                 Ein aelterer Stand kennt nur 0/1 und liest sich unveraendert.)
 *   checklists  = "id1:0.2.4;id2:1" (Block-ID:punktgetrennte Indizes, Semikolon-getrennt)
 * "|", ",", ";", ":" sind reserviert - IDs aus core/utils.js#uid() enthalten
 * nur [a-z0-9_], kollidieren also nie damit.
 *
 * Bei Überschreiten des Budgets werden zuerst Checklisten weggelassen
 * (nicht bewertungsrelevant), erst danach würden Antworten gekürzt werden -
 * das wird über `overflow`/`droppedAnswers` im Ergebnis sichtbar gemacht,
 * NIE still (Review-Vorgabe: "keine still abgeschnittenen JSON-Daten").
 *
 * Abhängigkeiten: keine
 */

export const MAX_SUSPEND_DATA_LENGTH = 4096;

/**
 * @param {{answers: Object<string,{correct:boolean,submitted:boolean}>,
 *          checklists: Object<string, number[]>, lastChapterId: string|null}} state
 * @returns {{data: string, overflow: boolean, droppedChecklists: boolean, droppedAnswers: number}}
 */
export function encodeSuspendData(state) {
  const answerPairs = Object.entries(state.answers || {})
    .filter(([, v]) => v?.submitted)
    .map(([id, v]) => `${id}:${v.correct ? (v.tip ? 2 : 1) : 0}`);

  const checklistPairs = Object.entries(state.checklists || {})
    .map(([id, idxs]) => `${id}:${idxs.join(".")}`);

  const build = (answers, checklists) =>
    `v1|${state.lastChapterId || ""}|${answers.join(",")}|${checklists.join(";")}`;

  let data = build(answerPairs, checklistPairs);
  let droppedChecklists = false;
  let droppedAnswers = 0;

  if (data.length > MAX_SUSPEND_DATA_LENGTH) {
    droppedChecklists = true;
    data = build(answerPairs, []);
  }

  // Extremfall (sehr viele Fragen): Antworten kuerzen statt abzuschneiden -
  // die neuesten (zuletzt beantworteten) bleiben erhalten, klar markiert
  // ueber droppedAnswers statt eines stillschweigend kaputten Strings.
  while (data.length > MAX_SUSPEND_DATA_LENGTH && answerPairs.length > 0) {
    answerPairs.shift();
    droppedAnswers++;
    data = build(answerPairs, droppedChecklists ? [] : checklistPairs);
  }

  return { data, overflow: droppedChecklists || droppedAnswers > 0, droppedChecklists, droppedAnswers };
}

/**
 * @param {string} raw
 * @returns {{answers: object, checklists: object, lastChapterId: string|null}}
 */
export function decodeSuspendData(raw) {
  const state = { answers: {}, checklists: {}, lastChapterId: null };
  if (!raw || typeof raw !== "string" || !raw.startsWith("v1|")) return state;

  const parts = raw.split("|");
  const [, lastChapterId, answersPart, checklistsPart] = parts;
  state.lastChapterId = lastChapterId || null;

  if (answersPart) {
    for (const pair of answersPart.split(",")) {
      if (!pair) continue;
      const sep = pair.lastIndexOf(":");
      if (sep === -1) continue;
      const id = pair.slice(0, sep);
      const value = pair.slice(sep + 1);
      state.answers[id] = value === "2"
        ? { correct: true, submitted: true, tip: true }
        : { correct: value === "1", submitted: true };
    }
  }

  if (checklistsPart) {
    for (const pair of checklistsPart.split(";")) {
      if (!pair) continue;
      const sep = pair.lastIndexOf(":");
      if (sep === -1) continue;
      const id = pair.slice(0, sep);
      const idxs = pair.slice(sep + 1).split(".").map(Number).filter(n => Number.isInteger(n));
      state.checklists[id] = idxs;
    }
  }

  return state;
}
