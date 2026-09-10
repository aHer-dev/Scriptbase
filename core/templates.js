/**
 * core/templates.js – Kurs-Vorlage für den Projektstart
 * =========================================================
 * Schritt 10: "Beim Projektstart 'Leerer Kurs', 'Import' und 'Vorlage'
 * anbieten." Eine bewusst schlanke Vorlage (kein Vorlagen-Katalog - das
 * wäre Schritt 13/"Gestaltung, Medien und Vorlagen ausbauen") mit genau
 * den Inhaltstypen aus dem Prüfkriterium dieses Schritts (Text, Bild,
 * Frage), damit ein neuer Kurs sofort ein sinnvolles Startgerüst hat statt
 * einer leeren Seite.
 *
 * Bewusst KEIN i18n.js-Import: core/ bleibt reine, browserunabhängige
 * Logik (wie core/chapter.js#createChapter()/core/course.js#createCourse()
 * mit ihren fest deutschen Default-Titeln) - i18n.js liest beim Import
 * synchron `localStorage`/`document`, was hier weder nötig noch sauber
 * testbar wäre. Vorlageninhalt ist Kursinhalt, keine UI-Beschriftung -
 * dieselbe Einordnung wie "Mein erster Kurs" in app.js.
 *
 * Abhängigkeiten: core/course.js, core/chapter.js, core/block-types.js
 */

import { createCourse, addChapter } from "./course.js";
import { createChapter, addBlock } from "./chapter.js";
import { createBlock, BLOCK_TYPES } from "./block-types.js";

/**
 * @returns {object} ein neuer Kurs mit einem beispielhaft befüllten Kapitel
 */
export function createTemplateCourse() {
  const course = createCourse("Neuer Kurs");
  const chapter = createChapter("Einführung");

  const lernziele = createBlock(BLOCK_TYPES.LERNZIELE);
  lernziele.content = "<ul><li>Erstes Lernziel dieses Kapitels …</li><li>Zweites Lernziel …</li></ul>";
  addBlock(chapter, lernziele);

  const text = createBlock(BLOCK_TYPES.TEXT);
  text.content = "Hier beginnt der eigentliche Inhalt dieses Kapitels. Diesen Text durch eigenen Inhalt ersetzen.";
  addBlock(chapter, text);

  addBlock(chapter, createBlock(BLOCK_TYPES.IMAGE));

  const quiz = createBlock(BLOCK_TYPES.QUIZ);
  quiz.question = "Beispielfrage: Was haben Sie in diesem Kapitel gelernt?";
  quiz.options  = ["Richtige Antwort (hier anpassen)", "Falsche Antwort", "Falsche Antwort"];
  quiz.correct  = 0;
  addBlock(chapter, quiz);

  addChapter(course, chapter);
  return course;
}
