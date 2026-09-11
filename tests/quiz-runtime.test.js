/**
 * tests/quiz-runtime.test.js – Regressionstest: quiz_multi ohne markierte
 * richtige Antwort (gefunden bei der kritischen Gesamtpruefung)
 * ============================================================================
 * exporter/quiz-runtime.js liefert wie exporter/scorm-runtime.js keinen
 * normal importierbaren Code, sondern einen String, der erst im
 * exportierten Kurs im Browser laeuft. Anders als die iframe-Sandbox-
 * Sicherheitssemantik (siehe reader-navigation.test.js) laesst sich reine
 * DOM-Interaktion (Klick auf eine Quiz-Antwort) in jsdom aber zuverlaessig
 * ausfuehren - dieser Test tut das wirklich, statt nur den Quelltext zu grep(en).
 *
 * Bugfund: "".split(",") ergibt [""], und Number("") ist 0 - nicht NaN. Ein
 * leeres data-correct="" (block.correct === [] im Editor, z.B. nach Abwaehlen
 * der letzten richtigen Antwort ueber den Umschalt-Marker) wurde dadurch als
 * "Option 0 ist richtig" gewertet, obwohl fachlich KEINE Antwort richtig ist.
 * core/validation.js verhindert seit diesem Fund zwar den Export einer
 * solchen Frage - dieser Test haertet zusaetzlich die Laufzeit selbst ab
 * (zweite Verteidigungslinie, falls z.B. eine aeltere/beschaedigte Datei die
 * Validierung umgeht).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { QUIZ_RUNTIME_JS } from "../exporter/quiz-runtime.js";
import { blockToHTML } from "../exporter/block-to-html.js";
import { setDOMPurify } from "../content/sanitize.js";
import { createNodeDOMPurify } from "./helpers/dompurify-node.js";

// blockToHTML() bereinigt jedes Textfeld - ohne Instanz wirft der erste
// Aufruf. Im Browser erledigt das app.js#initApp().
setDOMPurify(createNodeDOMPurify());

function buildQuizMultiDom(dataCorrect) {
  return new JSDOM(`<!doctype html><html><body>
    <div class="sb-quiz" data-type="quiz_multi" data-id="q1" data-correct="${dataCorrect}">
      <label class="sb-opt"><input type="checkbox" data-i="0"><span>A</span></label>
      <label class="sb-opt"><input type="checkbox" data-i="1"><span>B</span></label>
      <button class="sb-submit">Absenden</button>
      <div class="sb-fb" hidden></div>
    </div>
  </body></html>`, { runScripts: "dangerously" });
}

test("Bugfund: quiz_multi mit leerem data-correct wertet KEINE Auswahl als richtig (weder 0 noch nichts ausgewaehlt)", () => {
  const dom = buildQuizMultiDom("");
  const { window } = dom;
  window.eval(QUIZ_RUNTIME_JS);

  // Fall 1: nichts angekreuzt, direkt absenden
  window.document.querySelector(".sb-submit").click();
  const fb = window.document.querySelector(".sb-fb");
  assert.match(fb.textContent, /falsch/i, "ohne jede definierte richtige Antwort darf 'nichts angekreuzt' NICHT als richtig gelten");
});

test("Bugfund-Gegenprobe: quiz_multi mit leerem data-correct wertet Option 0 ebenfalls als falsch", () => {
  const dom = buildQuizMultiDom("");
  const { window } = dom;
  window.eval(QUIZ_RUNTIME_JS);

  window.document.querySelectorAll('input[type="checkbox"]')[0].checked = true;
  window.document.querySelector(".sb-submit").click();
  const fb = window.document.querySelector(".sb-fb");
  assert.match(fb.textContent, /falsch/i, "Option 0 darf ohne definierte richtige Antwort nicht automatisch als richtig gelten");
});

test("Gegenprobe: gueltiges data-correct funktioniert weiterhin korrekt", () => {
  const dom = buildQuizMultiDom("0,1");
  const { window } = dom;
  window.eval(QUIZ_RUNTIME_JS);

  window.document.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = true; });
  window.document.querySelector(".sb-submit").click();
  const fb = window.document.querySelector(".sb-fb");
  assert.match(fb.textContent, /richtig/i);
});

// ── Dieselbe Luecke bestand bei der Single-Choice-Frage ────────────────────
// Dort stand im Export `data-correct="${block.correct ?? 0}"`: ohne
// hinterlegte richtige Antwort wurde stillschweigend Option 0 ausgegeben und
// jeder Lerner, der die erste Antwort waehlte, als richtig bewertet.

function buildQuizDom(dataCorrect) {
  return new JSDOM(`<!doctype html><html><body>
    <div class="sb-quiz" data-type="quiz" data-id="q1" data-correct="${dataCorrect}">
      <button class="sb-opt" data-i="0">A</button>
      <button class="sb-opt" data-i="1">B</button>
      <div class="sb-fb" hidden></div>
    </div>
  </body></html>`, { runScripts: "dangerously" });
}

test("Bugfund: quiz (Single-Choice) mit leerem data-correct wertet Option 0 NICHT als richtig", () => {
  const dom = buildQuizDom("");
  const { window } = dom;
  window.eval(QUIZ_RUNTIME_JS);

  window.document.querySelectorAll(".sb-opt")[0].click();
  const fb = window.document.querySelector(".sb-fb");
  assert.match(fb.textContent, /falsch/i);
  assert.strictEqual(window.document.querySelector(".sb-opt--ok"), null,
    "ohne definierte richtige Antwort darf keine Option als richtig markiert werden");
});

test("Gegenprobe: quiz (Single-Choice) mit gueltigem data-correct bewertet weiterhin richtig", () => {
  const dom = buildQuizDom("1");
  const { window } = dom;
  window.eval(QUIZ_RUNTIME_JS);

  window.document.querySelectorAll(".sb-opt")[1].click();
  assert.match(window.document.querySelector(".sb-fb").textContent, /richtig/i);
});

// ── Antwort-Feedback (Schritt 14a) ─────────────────────────────────────
// Bewusst ueber den ECHTEN Exportpfad (blockToHTML) statt handgeschriebenem
// Markup: so deckt der Test zugleich ab, dass Export-Format und Laufzeit
// zueinander passen - genau die Naht, an der das Feedback sonst verloren ginge.

/** @param {object} extra Felder zusaetzlich zum Grundgeruest der Frage */
function buildFromExport(extra) {
  const html = blockToHTML({
    id: "q1", type: "quiz",
    question: "Welcher Muskel beugt im DIP?",
    options: ["FDS", "FDP"],
    correct: 1,
    ...extra,
  });
  return new JSDOM(`<!doctype html><html><body>${html}</body></html>`,
    { runScripts: "dangerously" });
}

test("Rueckmeldung zur gewaehlten Antwort und Begruendung erscheinen nach dem Antworten", () => {
  const dom = buildFromExport({
    optionFeedback: ["Nicht ganz - der FDS endet an der Mittelphalanx.", "Richtig!"],
    explanation: "Der FDP ist der einzige aktive DIP-Beuger.",
  });
  const { window } = dom;
  window.eval(QUIZ_RUNTIME_JS);

  window.document.querySelectorAll(".sb-opt")[0].click();   // falsche Antwort
  const fb = window.document.querySelector(".sb-fb");
  assert.match(fb.textContent, /Leider falsch/);
  assert.match(fb.textContent, /FDS endet an der Mittelphalanx/,
    "die Rueckmeldung zur GEWAEHLTEN Antwort muss erscheinen");
  assert.match(fb.textContent, /einzige aktive DIP-Beuger/,
    "die Begruendung zur Frage muss unabhaengig von der Wahl erscheinen");
  assert.ok(!fb.textContent.includes("Richtig!"),
    "die Rueckmeldung zu einer NICHT gewaehlten Antwort darf nicht erscheinen");
});

test("Die Begruendung ist vor dem Antworten nicht sichtbar", () => {
  // Der Kern des Feature: stuende sie schon unter der Frage, waere die
  // Antwort verraten, bevor jemand nachgedacht hat.
  const dom = buildFromExport({
    optionFeedback: ["", "Richtig!"],
    explanation: "Der FDP ist der einzige aktive DIP-Beuger.",
  });
  const doc = dom.window.document;
  dom.window.eval(QUIZ_RUNTIME_JS);

  assert.ok(doc.querySelector(".sb-fb").hidden, "die Feedback-Zeile startet ausgeblendet");
  assert.ok(doc.querySelector(".sb-exp").hidden, "die Begruendung startet ausgeblendet");
  assert.ok(doc.querySelector(".sb-fbs").hidden, "die Antwort-Rueckmeldungen starten ausgeblendet");
});

test("Gegenprobe: eine Frage ohne Feedback erzeugt keine leeren Traeger im Paket", () => {
  const dom = buildFromExport({});
  const doc = dom.window.document;
  assert.strictEqual(doc.querySelector(".sb-fbs"), null);
  assert.strictEqual(doc.querySelector(".sb-exp"), null);

  dom.window.eval(QUIZ_RUNTIME_JS);
  doc.querySelectorAll(".sb-opt")[1].click();
  assert.strictEqual(doc.querySelector(".sb-fb").textContent.trim(), "✓ Richtig!",
    "ohne hinterlegten Text bleibt es bei der Kopfzeile - kein angehaengtes Leerzeichen");
});
