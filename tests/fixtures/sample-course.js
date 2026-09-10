/**
 * tests/fixtures/sample-course.js – Synthetischer Beispielkurs (Schritt 01)
 * ============================================================================
 * Drei Kapitel, Bild, Tabelle, zehn gleich gewichtete Quizfragen, Checkliste -
 * wie im Arbeitsplan (Schritt 01, Pruefkriterium) gefordert. Gebaut aus den
 * echten Factory-Funktionen (core/course.js, core/chapter.js, core/block-types.js),
 * damit die Fixture selbst schon eine Konsistenzpruefung dieser Module ist.
 *
 * "Gleich gewichtet" heisst hier: zehn "quiz"-Bloecke ohne gesonderte
 * Gewichtung - im aktuellen Datenmodell (vor Schritt 08) zaehlt jede
 * beantwortete Frage im SCORM-Runtime-Score gleich viel.
 *
 * Nur fuer Tests. Keine echten Lerninhalte, keine Veroeffentlichung.
 */

import { createCourse, addChapter } from "../../core/course.js";
import { createChapter, addBlock } from "../../core/chapter.js";
import { createBlock, BLOCK_TYPES } from "../../core/block-types.js";

const QUIZ_QUESTIONS = [
  { q: "Welcher Muskel ist der kraeftigste Huefstrecker?",
    options: ["M. gluteus maximus", "M. sartorius", "M. gracilis", "M. iliopsoas"], correct: 0 },
  { q: "Welcher Nerv verlaeuft dorsal am Hueftgelenk und kann bei Frakturen gefaehrdet sein?",
    options: ["N. ischiadicus", "N. femoralis", "N. obturatorius", "N. peroneus superficialis"], correct: 0 },
  { q: "Wie viele Kondylen besitzt das distale Femur?",
    options: ["Zwei", "Drei", "Eins", "Vier"], correct: 0 },
  { q: "Welches Band verhindert primaer die vordere Translation der Tibia gegenueber dem Femur?",
    options: ["Vorderes Kreuzband (VKB)", "Hinteres Kreuzband (HKB)", "Ligamentum patellae", "Tractus iliotibialis"], correct: 0 },
  { q: "Welcher Meniskus ist beim Kniegelenk haeufiger von Verletzungen betroffen?",
    options: ["Innenmeniskus", "Aussenmeniskus", "Beide gleich haeufig", "Keiner, Menisken reissen nicht"], correct: 0 },
  { q: "Welche Bewegung findet im Hueftgelenk als Kugelgelenk NICHT statt?",
    options: ["Flexion/Extension", "Abduktion/Adduktion", "Rotation", "Translation entlang der Gelenkflaeche"], correct: 3 },
  { q: "Welche Struktur bildet das Acetabulum NICHT mit?",
    options: ["Os ilium", "Os ischii", "Os pubis", "Os sacrum"], correct: 3 },
  { q: "Welcher Muskel zieht als Teil der Pes-anserinus-Gruppe am medialen Knie an?",
    options: ["M. sartorius", "M. biceps femoris", "M. vastus lateralis", "M. popliteus"], correct: 0 },
  { q: "Welche Achse beschreibt die physiologische Beinachse vom Hueftkopf zum oberen Sprunggelenk?",
    options: ["Mikulicz-Linie", "Blumensaat-Linie", "Shenton-Linie", "Koehler-Linie"], correct: 0 },
  { q: "Wodurch wird die Hueftgelenkpfanne hauptsaechlich vergroessert?",
    options: ["Faserknorpelige Gelenklippe (Labrum)", "Zusaetzlicher Knochenkern", "Fettgewebspolster", "Bandscheibenartige Struktur"], correct: 0 },
];

/**
 * Baut den synthetischen Beispielkurs frisch auf (jeder Aufruf: neue IDs).
 * @returns {object} course
 */
export function buildSampleCourse() {
  const course = createCourse("Testkurs: Huefte & Knie (synthetisch)");

  // Kapitel 1: Bild + Tabelle
  const ch1 = createChapter("Grundlagen", 0);
  const image = createBlock(BLOCK_TYPES.IMAGE);
  Object.assign(image, {
    src: "bilder/huefte_uebersicht.jpg",
    alt: "Uebersichtsgrafik der knoechernen Huefte",
    caption: "Abb. 1: Knoecherne Strukturen der Huefte",
  });
  addBlock(ch1, image);

  const table = createBlock(BLOCK_TYPES.TABLE);
  table.rows = [
    ["Struktur", "Funktion"],
    ["Labrum acetabulare", "Vergroessert die Gelenkpfanne"],
    ["Ligamentum capitis femoris", "Fuehrt Gefaesse zum Hueftkopf"],
  ];
  addBlock(ch1, table);
  addChapter(course, ch1);

  // Kapitel 2: zehn gleich gewichtete Quizfragen
  const ch2 = createChapter("Wissenscheck", 1);
  for (const item of QUIZ_QUESTIONS) {
    const quiz = createBlock(BLOCK_TYPES.QUIZ);
    quiz.question = item.q;
    quiz.options  = item.options;
    quiz.correct  = item.correct;
    addBlock(ch2, quiz);
  }
  addChapter(course, ch2);

  // Kapitel 3: Checkliste
  const ch3 = createChapter("Zusammenfassung", 2);
  const checklist = createBlock(BLOCK_TYPES.CHECKLISTE);
  checklist.title = "Vor der Pruefung wiederholt?";
  checklist.items = [
    "Knoecherne Leitstrukturen benennen koennen",
    "Bandapparat von Huefte und Knie beschreiben koennen",
    "Wichtigste Muskelgruppen und ihre Funktion kennen",
  ];
  addBlock(ch3, checklist);
  addChapter(course, ch3);

  return course;
}

export const SAMPLE_QUESTION_COUNT = QUIZ_QUESTIONS.length;
