/**
 * tests/core-validation.test.js – Export-Validierung (Schritt 12)
 * ===================================================================
 * Prüfkriterium wörtlich: "Eine ungültige bewertete Frage verhindert die
 * Freigabe [...]". Deckt die reine Prüf-Logik ab; dass ein Klick auf den
 * Befund tatsächlich zum Block springt, prüft die Playwright-Suite
 * (step12-export-check.mjs), das braucht einen echten Editor/DOM.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCourseForExport, hasBlockingErrors, SEVERITY } from "../core/validation.js";
import { createCourse, addChapter } from "../core/course.js";
import { createChapter, addBlock } from "../core/chapter.js";
import { createBlock, BLOCK_TYPES } from "../core/block-types.js";

function courseWith(...blocks) {
  const course = createCourse("Testkurs");
  const chapter = createChapter("Kapitel 1");
  blocks.forEach(b => addBlock(chapter, b));
  addChapter(course, chapter);
  return course;
}

test("Schritt 14c: Lernrueckmeldung ohne Fragen und Bestehensgrenze ohne bewertete Frage -> Warnungen", () => {
  const leer = courseWith(createBlock(BLOCK_TYPES.AUSWERTUNG));
  assert.ok(validateCourseForExport(leer)
    .some(i => i.messageKey === "validation.eval_no_questions" && i.severity === SEVERITY.WARNING));

  const practice = Object.assign(createBlock(BLOCK_TYPES.TRUE_FALSE), { statement: "Aussage", scoring: "practice" });
  const course = courseWith(practice);
  course.scorm = { passingScore: 80 };
  const issues = validateCourseForExport(course);
  assert.ok(issues.some(i => i.messageKey === "validation.passing_without_graded"));
  assert.strictEqual(hasBlockingErrors(issues), false);

  practice.scoring = "graded";
  assert.ok(!validateCourseForExport(course).some(i => i.messageKey === "validation.passing_without_graded"));
});

test("Schritt 14d: Freischaltung - geloeschtes Kapitel, Kapitel ohne Pflichtfragen, gesperrte Frage -> Warnungen", () => {
  const course = createCourse("Testkurs");
  const k1 = createChapter("Kapitel 1");
  const k2 = createChapter("Kapitel 2");
  addBlock(k1, Object.assign(createBlock(BLOCK_TYPES.TEXT), { content: "Nur Text" }));
  addBlock(k2, Object.assign(createBlock(BLOCK_TYPES.TEXT), { content: "Gesperrt", unlockAfter: k1.id }));
  addBlock(k2, Object.assign(createBlock(BLOCK_TYPES.TEXT), { content: "Auch gesperrt", unlockAfter: k1.id }));
  addBlock(k2, Object.assign(createBlock(BLOCK_TYPES.TEXT), { content: "Verwaist", unlockAfter: "chapter_geloescht" }));
  addBlock(k2, Object.assign(createBlock(BLOCK_TYPES.TRUE_FALSE), { statement: "Aussage", unlockAfter: k1.id }));
  addChapter(course, k1);
  addChapter(course, k2);

  const issues = validateCourseForExport(course);
  const keys = issues.map(i => i.messageKey);
  assert.ok(keys.includes("validation.unlock_missing_chapter"));
  assert.strictEqual(keys.filter(k => k === "validation.unlock_no_questions").length, 1, "einmal je Kapitelpaar, nicht je Block");
  assert.ok(keys.includes("validation.unlock_hides_question"));
  assert.strictEqual(hasBlockingErrors(issues), false);
});

test("kein Kurs / keine Kapitel -> Fehler", () => {
  const course = createCourse("Leer");
  const issues = validateCourseForExport(course);
  assert.ok(issues.some(i => i.messageKey === "validation.no_chapters" && i.severity === SEVERITY.ERROR));
  assert.strictEqual(hasBlockingErrors(issues), true);
});

test("leeres Kapitel -> Warnung, kein Fehler", () => {
  const course = createCourse("Testkurs");
  addChapter(course, createChapter("Leeres Kapitel"));
  const issues = validateCourseForExport(course);
  assert.ok(issues.some(i => i.messageKey === "validation.empty_chapter" && i.severity === SEVERITY.WARNING));
  assert.strictEqual(hasBlockingErrors(issues), false);
});

test("gültige MC-Frage (>=2 gefüllte Optionen) -> kein Befund", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Frage?";
  quiz.options = ["Richtig", "Falsch", "", ""];
  const issues = validateCourseForExport(courseWith(quiz));
  assert.deepStrictEqual(issues, []);
});

test("MC-Frage ohne Fragetext -> Fehler, auch wenn die Optionen gefüllt sind", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "   ";
  quiz.options = ["Richtig", "Falsch", "", ""];
  const issues = validateCourseForExport(courseWith(quiz));
  assert.ok(issues.some(i => i.messageKey === "validation.quiz_no_question" && i.severity === SEVERITY.ERROR));
  assert.strictEqual(hasBlockingErrors(issues), true);
});

test("Prüfkriterium wörtlich: MC-Frage mit weniger als zwei gültigen Optionen blockiert den Export und ist blockgenau verknüpft", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Frage?";
  quiz.options = ["Nur eine Option", "", "", ""];
  const course = courseWith(quiz);
  const issues = validateCourseForExport(course);

  const found = issues.find(i => i.messageKey === "validation.quiz_too_few_options");
  assert.ok(found, "Befund fuer die ungueltige Frage fehlt");
  assert.strictEqual(found.severity, SEVERITY.ERROR);
  assert.strictEqual(found.blockId, quiz.id, "Befund muss auf den genauen Block verweisen (Sprung-Ziel)");
  assert.strictEqual(found.chapterId, course.chapters[0].id);
  assert.strictEqual(hasBlockingErrors(issues), true, "eine ungueltige bewertete Frage MUSS den Export blockieren");
});

test("Wahr/Falsch ohne Aussage -> Fehler", () => {
  const tf = createBlock(BLOCK_TYPES.TRUE_FALSE);
  tf.statement = "  ";
  const issues = validateCourseForExport(courseWith(tf));
  assert.ok(issues.some(i => i.messageKey === "validation.true_false_empty" && i.severity === SEVERITY.ERROR));
});

test("Lückentext ohne Lösung -> Fehler; mit Lösung -> kein Befund", () => {
  const luecke = createBlock(BLOCK_TYPES.LUECKE);
  luecke.text = "Das Herz hat ___ Kammern.";
  luecke.blanks = [""];
  let issues = validateCourseForExport(courseWith(luecke));
  assert.ok(issues.some(i => i.messageKey === "validation.luecke_incomplete"));

  luecke.blanks = ["vier"];
  issues = validateCourseForExport(courseWith(luecke));
  assert.deepStrictEqual(issues, []);
});

test("Zuordnung mit weniger als zwei vollständigen Paaren -> Fehler", () => {
  const z = createBlock(BLOCK_TYPES.ZUORDNUNG);
  z.pairs = [{ left: "A", right: "1" }, { left: "B", right: "" }];
  const issues = validateCourseForExport(courseWith(z));
  assert.ok(issues.some(i => i.messageKey === "validation.zuordnung_too_few_pairs" && i.severity === SEVERITY.ERROR));
});

test("Bildklick ohne Bild bzw. ohne Markierungen -> Fehler", () => {
  const h1 = createBlock(BLOCK_TYPES.HOTSPOT);
  h1.src = "";
  assert.ok(validateCourseForExport(courseWith(h1)).some(i => i.messageKey === "validation.hotspot_no_image"));

  const h2 = createBlock(BLOCK_TYPES.HOTSPOT);
  h2.src = "asset:abc";
  h2.hotspots = [];
  assert.ok(validateCourseForExport(courseWith(h2)).some(i => i.messageKey === "validation.hotspot_no_marks"));
});

test("Bild ohne Quelle -> nur Warnung, kein Fehler", () => {
  const img = createBlock(BLOCK_TYPES.IMAGE);
  img.src = "";
  const issues = validateCourseForExport(courseWith(img));
  assert.ok(issues.some(i => i.messageKey === "validation.image_missing_src" && i.severity === SEVERITY.WARNING));
  assert.strictEqual(hasBlockingErrors(issues), false);
});

test("ungültige SCORM-Einstellungen (passingScore/completionTrigger) -> Fehler", () => {
  const course = courseWith(createBlock(BLOCK_TYPES.TEXT));
  course.scorm = { passingScore: 150 };
  assert.ok(validateCourseForExport(course).some(i => i.messageKey === "validation.invalid_passing_score"));

  course.scorm = { completionTrigger: "on_unknown_thing" };
  assert.ok(validateCourseForExport(course).some(i => i.messageKey === "validation.invalid_completion_trigger"));

  course.scorm = { passingScore: 70, completionTrigger: "on_quiz_pass" };
  assert.deepStrictEqual(validateCourseForExport(course), []);
});

test("Fehler stehen vor Warnungen in der Ergebnisliste", () => {
  const course = createCourse("X");
  addChapter(course, createChapter("Leer 1")); // -> warning, wird zuerst erzeugt
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.options = ["nur eine", "", "", ""];
  const ch2 = createChapter("Kapitel mit Fehler");
  addBlock(ch2, quiz);
  addChapter(course, ch2); // -> error, entsteht NACH der Warnung

  const issues = validateCourseForExport(course);
  const lastErrorIdx  = issues.map(i => i.severity).lastIndexOf(SEVERITY.ERROR);
  const firstWarnIdx  = issues.map(i => i.severity).indexOf(SEVERITY.WARNING);
  assert.ok(lastErrorIdx !== -1 && firstWarnIdx !== -1, "Testaufbau sollte beide Schweregrade erzeugen");
  assert.ok(lastErrorIdx < firstWarnIdx, "trotz späterer Entstehung muss der Fehler vor der Warnung stehen");
});

// ── Bugfund: quiz_multi ohne markierte richtige Antwort ────────────────
// editor/blocks.js laesst per Umschalt-Marker die letzte markierte richtige
// Antwort abwaehlen (block.correct wird []). exporter/quiz-runtime.js
// interpretierte data-correct="" bisher als "Option 0 ist richtig", weil
// Number("") === 0. Ohne diese Validierung waere so eine Frage exportierbar
// gewesen, obwohl fachlich keine Antwort mehr als richtig definiert ist.

test("quiz_multi mit gefuelltem correct-Array -> kein Befund", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ_MULTI);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = [0];
  const issues = validateCourseForExport(courseWith(quiz));
  assert.deepStrictEqual(issues, []);
});

test("Bugfund: quiz_multi mit leerem correct-Array ([]) -> Fehler, blockiert Export", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ_MULTI);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = []; // letzte richtige Antwort im Editor abgewaehlt
  const issues = validateCourseForExport(courseWith(quiz));
  assert.ok(issues.some(i => i.messageKey === "validation.quiz_multi_no_correct" && i.severity === SEVERITY.ERROR));
  assert.strictEqual(hasBlockingErrors(issues), true);
});

test("quiz_multi mit fehlendem/kaputtem correct (kein Array) -> ebenfalls Fehler", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ_MULTI);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = undefined;
  const issues = validateCourseForExport(courseWith(quiz));
  assert.ok(issues.some(i => i.messageKey === "validation.quiz_multi_no_correct"));
});

test("einfache quiz (Single-Choice) braucht KEIN correct-Array - keine Regression", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = 0; // Zahl, kein Array - wie bei Single-Choice vorgesehen
  const issues = validateCourseForExport(courseWith(quiz));
  assert.deepStrictEqual(issues, []);
});

// ── Bugfund (Nachtrag): dieselbe Luecke bestand bei Single-Choice ──────────
// Die quiz_multi-Pruefung oben wurde ergaenzt, weil ein leeres data-correct
// in der Runtime als "Option 0 ist richtig" galt. exporter/block-to-html.js
// hatte fuer die Single-Choice-Frage mit `${block.correct ?? 0}` exakt
// denselben Fehler - dort aber unbemerkt geblieben.

test("Bugfund: quiz ohne correct -> Fehler (statt beim Export still Option 0 zu waehlen)", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = undefined;
  const issues = validateCourseForExport(courseWith(quiz));
  assert.ok(issues.some(i => i.messageKey === "validation.quiz_no_correct" && i.severity === SEVERITY.ERROR));
  assert.strictEqual(hasBlockingErrors(issues), true);
});

test("Bugfund: quiz mit correct ausserhalb der Optionsliste -> Fehler", () => {
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = 7;
  const issues = validateCourseForExport(courseWith(quiz));
  assert.ok(issues.some(i => i.messageKey === "validation.quiz_no_correct"));
});

test("Bugfund: quiz, dessen correct auf eine LEERE Option zeigt -> Fehler", () => {
  // Index existiert zwar, die Antwort ist aber leer - die Frage waere
  // unloesbar, obwohl sie genug gefuellte Optionen hat.
  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Frage?";
  quiz.options = ["A", "B", "", ""];
  quiz.correct = 2;
  const issues = validateCourseForExport(courseWith(quiz));
  assert.ok(issues.some(i => i.messageKey === "validation.quiz_no_correct"));
});

// ── Bugfund: hotspot mit correct, das auf keinen vorhandenen Hotspot zeigt ──

test("hotspot mit gueltigem correct (zeigt auf vorhandenen Hotspot) -> kein Befund", () => {
  const hs = createBlock(BLOCK_TYPES.HOTSPOT);
  hs.src = "asset:abc";
  hs.hotspots = [{ id: "hs1", x: 10, y: 10, r: 16, label: "A" }];
  hs.correct = "hs1";
  const issues = validateCourseForExport(courseWith(hs));
  assert.deepStrictEqual(issues, []);
});

test("Bugfund: hotspot, dessen correct auf keinen vorhandenen Hotspot zeigt -> Fehler", () => {
  const hs = createBlock(BLOCK_TYPES.HOTSPOT);
  hs.src = "asset:abc";
  hs.hotspots = [{ id: "hs1", x: 10, y: 10, r: 16, label: "A" }];
  hs.correct = "hs_geloescht"; // z.B. aus einer beschaedigten/importierten Datei
  const issues = validateCourseForExport(courseWith(hs));
  assert.ok(issues.some(i => i.messageKey === "validation.hotspot_no_correct" && i.severity === SEVERITY.ERROR));
});

test("Schritt 14e: Merksatz-Verweis auf einen geloeschten Kasten -> Warnung, aber keine Blockade", () => {
  const merke = Object.assign(createBlock(BLOCK_TYPES.MERKE), { content: "<p>Zuerst die Gruppe finden.</p>" });
  const frage = Object.assign(createBlock(BLOCK_TYPES.QUIZ),
    { question: "Welche Gruppe?", options: ["Extensoren", "Flexoren"], correct: 0, recallRef: merke.id });
  const course = courseWith(merke, frage);
  assert.ok(!validateCourseForExport(course).some(i => i.messageKey === "validation.recall_missing"),
    "ein Verweis auf einen vorhandenen Merkkasten ist in Ordnung");

  frage.recallRef = "geloescht";
  const issues = validateCourseForExport(course);
  assert.ok(issues.some(i => i.messageKey === "validation.recall_missing" && i.severity === SEVERITY.WARNING));
  assert.strictEqual(hasBlockingErrors(issues), false, "ein toter Verweis blockiert den Export nicht");

  frage.recallRef = "";
  assert.ok(!validateCourseForExport(course).some(i => i.messageKey === "validation.recall_missing"),
    "ohne Verweis gibt es nichts zu melden");
});
