/**
 * core/validation.js – Export-Validierung
 * ==========================================
 * Schritt 12, Prüfkriterium: "Eine ungültige bewertete Frage verhindert
 * die Freigabe und lässt sich direkt aus der Meldung bearbeiten." Prüft
 * einen Kurs VOR dem Export auf fehlende Assets, ungültige bewertete
 * Fragen, leere Kapitel und ungültige SCORM-Einstellungen - jeder Befund
 * ist an ein konkretes Kapitel und (wo zutreffend) einen konkreten Block
 * verknüpft, damit die aufrufende UI (exporter/exporter.js) direkt dorthin
 * springen kann (editor/selection.js#selectBlock()).
 *
 * "unerreichbare Kapitel": ScriptBase hat noch keine Verzweigungen (das ist
 * Schritt 14 - "Fallentscheidungen mit stabilen Ziel-IDs") - jedes Kapitel
 * ist über Ablaufübersicht/Fuß-Navigation immer erreichbar. Bewusste,
 * dokumentierte Auslegung für den aktuellen Funktionsumfang: ein Kapitel
 * OHNE jeden Block gilt als Inhaltslücke und wird gemeldet, echte
 * Erreichbarkeits-Prüfung folgt, sobald es Verzweigungsziele gibt.
 *
 * Bewusst reine Funktionen ohne Browser-Abhängigkeit (kein i18n.js-Import,
 * wie core/templates.js/core/chapter.js/core/course.js) - Meldungstexte
 * kommen daher als Schlüssel + Parameter zurück, nicht als fertiger Satz;
 * die aufrufende UI übersetzt sie mit t().
 *
 * Abhängigkeiten: core/block-types.js
 */

import { BLOCK_TYPES, QUESTION_BLOCK_TYPES, SCORING, scoringOf } from "./block-types.js";

export const SEVERITY = Object.freeze({ ERROR: "error", WARNING: "warning" });

function stripTags(html) {
  return String(html ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
}

function issue(severity, messageKey, params, chapter, block) {
  return {
    severity,
    messageKey,
    params: params || {},
    chapterId: chapter?.id ?? null,
    chapterTitle: chapter?.title ?? null,
    blockId: block?.id ?? null,
    blockType: block?.type ?? null,
  };
}

/**
 * @param {object} course
 * @returns {Array<object>} Befunde, schwerste zuerst (error vor warning)
 */
export function validateCourseForExport(course) {
  const issues = [];

  if (!course || !course.chapters || course.chapters.length === 0) {
    issues.push(issue(SEVERITY.ERROR, "validation.no_chapters", {}, null, null));
    return issues;
  }

  course.chapters.forEach(chapter => {
    const blocks = chapter.blocks || [];

    if (blocks.length === 0) {
      issues.push(issue(SEVERITY.WARNING, "validation.empty_chapter", { title: chapter.title }, chapter, null));
      return;
    }

    blocks.forEach(block => {
      switch (block.type) {
        case "quiz":
        case "quiz_multi": {
          if (!stripTags(block.question)) {
            issues.push(issue(SEVERITY.ERROR, "validation.quiz_no_question", { title: chapter.title }, chapter, block));
          }
          const filled = (block.options || []).filter(o => stripTags(o));
          if (filled.length < 2) {
            issues.push(issue(SEVERITY.ERROR, "validation.quiz_too_few_options", { title: chapter.title }, chapter, block));
          }
          // Bugfund: bei quiz_multi laesst sich ueber den Umschalt-Marker im
          // Editor (editor/blocks.js) die letzte markierte richtige Antwort
          // abwaehlen - block.correct wird dann [] statt eines Index-Arrays.
          // exporter/quiz-runtime.js interpretierte ein leeres data-correct=""
          // bisher als "Option 0 ist richtig" (stillschweigend falsch, siehe
          // dortiger Bugfund) - hier zuerst verhindern, dass so ein Kurs
          // ueberhaupt exportiert wird.
          if (block.type === "quiz_multi" && (!Array.isArray(block.correct) || block.correct.length === 0)) {
            issues.push(issue(SEVERITY.ERROR, "validation.quiz_multi_no_correct", { title: chapter.title }, chapter, block));
          }
          // Dasselbe fuer die Single-Choice-Frage: block.correct ist hier ein
          // Index. Fehlt er oder zeigt er ins Leere (importierte/beschaedigte
          // Datei), ist die Frage nicht bewertbar - vorher wurde in dem Fall
          // beim Export stillschweigend Option 0 als richtig ausgegeben.
          if (block.type === "quiz") {
            const options = block.options || [];
            const idx = block.correct;
            const valid = Number.isInteger(idx) && idx >= 0 && idx < options.length && !!stripTags(options[idx]);
            if (!valid) {
              issues.push(issue(SEVERITY.ERROR, "validation.quiz_no_correct", { title: chapter.title }, chapter, block));
            }
          }
          break;
        }
        case "true_false": {
          if (!stripTags(block.statement)) {
            issues.push(issue(SEVERITY.ERROR, "validation.true_false_empty", { title: chapter.title }, chapter, block));
          }
          break;
        }
        case "luecke": {
          if (!stripTags(block.text) || !(block.blanks || []).some(b => stripTags(b))) {
            issues.push(issue(SEVERITY.ERROR, "validation.luecke_incomplete", { title: chapter.title }, chapter, block));
          }
          break;
        }
        case "zuordnung": {
          const complete = (block.pairs || []).filter(p => stripTags(p?.left) && stripTags(p?.right));
          if (complete.length < 2) {
            issues.push(issue(SEVERITY.ERROR, "validation.zuordnung_too_few_pairs", { title: chapter.title }, chapter, block));
          }
          break;
        }
        case "hotspot": {
          if (!block.src) {
            issues.push(issue(SEVERITY.ERROR, "validation.hotspot_no_image", { title: chapter.title }, chapter, block));
          } else if (!(block.hotspots || []).length) {
            issues.push(issue(SEVERITY.ERROR, "validation.hotspot_no_marks", { title: chapter.title }, chapter, block));
          } else if (!(block.hotspots || []).some(h => h?.id === block.correct)) {
            // block.correct sollte auf einen tatsaechlich vorhandenen Hotspot
            // zeigen - editor/blocks.js haelt das beim normalen Bearbeiten
            // selbst konsistent, eine importierte/beschaedigte Datei kann
            // das aber unterlaufen; sonst ist die Frage unloesbar.
            issues.push(issue(SEVERITY.ERROR, "validation.hotspot_no_correct", { title: chapter.title }, chapter, block));
          }
          break;
        }
        case "image": {
          if (!block.src) {
            issues.push(issue(SEVERITY.WARNING, "validation.image_missing_src", { title: chapter.title }, chapter, block));
          }
          break;
        }
      }
    });
  });

  if (course.scorm) {
    const { passingScore, completionTrigger } = course.scorm;
    if (passingScore != null && (typeof passingScore !== "number" || passingScore < 0 || passingScore > 100)) {
      issues.push(issue(SEVERITY.ERROR, "validation.invalid_passing_score", { value: String(passingScore) }, null, null));
    }
    const KNOWN_TRIGGERS = ["on_page_load", "on_last_page", "on_quiz_pass"];
    if (completionTrigger != null && !KNOWN_TRIGGERS.includes(completionTrigger)) {
      issues.push(issue(SEVERITY.ERROR, "validation.invalid_completion_trigger", { value: String(completionTrigger) }, null, null));
    }
  }

  // Schritt 14c, Wertung: eine Lernrueckmeldung ohne jede Frage bliebe im Kurs
  // dauerhaft leer; eine Bestehensgrenze ohne bewertete Frage ist nie erreichbar.
  const placed = course.chapters.flatMap(chapter => (chapter.blocks || []).map(block => ({ chapter, block })));
  const questions = placed.filter(({ block }) => QUESTION_BLOCK_TYPES.has(block.type));
  if (questions.length === 0) {
    placed.filter(({ block }) => block.type === BLOCK_TYPES.AUSWERTUNG).forEach(({ chapter, block }) => {
      issues.push(issue(SEVERITY.WARNING, "validation.eval_no_questions", { title: chapter.title }, chapter, block));
    });
  } else if (typeof course.scorm?.passingScore === "number"
      && !questions.some(({ block }) => scoringOf(block) === SCORING.GRADED)) {
    issues.push(issue(SEVERITY.WARNING, "validation.passing_without_graded", { value: String(course.scorm.passingScore) }, null, null));
  }

  // Schritt 14d, Freischaltung: die Bedingung muss ein vorhandenes Kapitel mit
  // Pflichtfragen sein; eine gesperrte Frage ist bis dahin unsichtbar.
  const unlockPairs = new Set();
  placed.filter(({ block }) => block.unlockAfter).forEach(({ chapter, block }) => {
    const source = course.chapters.find(ch => ch.id === block.unlockAfter);
    if (!source) {
      issues.push(issue(SEVERITY.WARNING, "validation.unlock_missing_chapter", { title: chapter.title }, chapter, block));
      return;
    }
    const hasRequired = (source.blocks || []).some(b =>
      QUESTION_BLOCK_TYPES.has(b.type) && scoringOf(b) !== SCORING.OPTIONAL && !b.unlockAfter);
    const pair = `${chapter.id}>${source.id}`;
    if (!hasRequired && !unlockPairs.has(pair)) {
      unlockPairs.add(pair);
      issues.push(issue(SEVERITY.WARNING, "validation.unlock_no_questions", { title: source.title }, chapter, block));
    }
    if (QUESTION_BLOCK_TYPES.has(block.type)) {
      issues.push(issue(SEVERITY.WARNING, "validation.unlock_hides_question", { title: chapter.title }, chapter, block));
    }
  });

  // Schritt 14e, Merksatz zur Frage: der Verweis muss auf einen vorhandenen
  // Merkkasten zeigen, sonst bliebe "Merksatz nachlesen" ohne Ziel. Die
  // Laufzeit blendet den Knopf dann zwar aus - im Editor wäre der Verweis
  // aber unbemerkt tot, etwa nachdem der Kasten gelöscht wurde.
  const recallTargets = new Set(placed
    .filter(({ block }) => block.type === BLOCK_TYPES.MERKE || block.type === BLOCK_TYPES.ESELSBRUECKE)
    .map(({ block }) => block.id));
  placed.filter(({ block }) => block.recallRef).forEach(({ chapter, block }) => {
    if (!recallTargets.has(block.recallRef)) {
      issues.push(issue(SEVERITY.WARNING, "validation.recall_missing", { title: chapter.title }, chapter, block));
    }
  });

  // Fehler vor Hinweisen - die dringlichsten Befunde zuerst sichtbar.
  return issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === SEVERITY.ERROR ? -1 : 1));
}

export function hasBlockingErrors(issues) {
  return issues.some(i => i.severity === SEVERITY.ERROR);
}
