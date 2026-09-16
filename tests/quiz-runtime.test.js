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
import { PROGRESS_RUNTIME_JS } from "../exporter/progress-runtime.js";
import { renderChapterBody } from "../player/renderer.js";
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

// ── Tipp und zweiter Versuch ───────────────────────────────────────────
// Ebenfalls ueber den echten Exportpfad. Zusaetzlich werden die sb:answer-
// Ereignisse gezaehlt: nur das Endergebnis darf die Bewertung erreichen.

function mountWithAnswers(block) {
  const dom = new JSDOM(`<!doctype html><html><body>${blockToHTML(block)}</body></html>`,
    { runScripts: "dangerously" });
  const answers = [];
  dom.window.document.addEventListener("sb:answer", e => answers.push(e.detail));
  return { dom, doc: dom.window.document, answers };
}

const quizWithHint = extra => ({
  id: "q2", type: "quiz",
  question: "Welche Bewegung im OSG?",
  options: ["Dorsalextension", "Plantarflexion", "Knieflexion"],
  correct: 0,
  explanation: "Zug vor der Achse hebt die Fußspitze.",
  hint: "Achte auf die Pfeilrichtung.",
  ...extra,
});

test("Tipp: der erste Fehlversuch zeigt den Tipp, meldet nichts und laesst weiter antworten", () => {
  const { dom, doc, answers } = mountWithAnswers(quizWithHint({}));
  dom.window.eval(QUIZ_RUNTIME_JS);
  const [richtig, falsch] = doc.querySelectorAll(".sb-opt");

  falsch.click();
  const fb = doc.querySelector(".sb-fb");
  assert.match(fb.textContent, /noch einen Versuch/);
  assert.match(fb.textContent, /Pfeilrichtung/);
  assert.ok(!fb.textContent.includes("Fußspitze"), "die Begruendung verraet die Loesung und kommt erst am Ende");
  assert.strictEqual(answers.length, 0, "ein Fehlversuch mit Tipp ist noch kein Ergebnis");
  assert.ok(falsch.disabled && !richtig.disabled, "nur die schon verworfene Antwort ist gesperrt");

  richtig.click();
  assert.match(fb.textContent, /Richtig/);
  assert.match(fb.textContent, /Fußspitze/);
  assert.deepStrictEqual(answers.map(a => a.correct), [true],
    "genau ein Ergebnis - richtig nach einem Tipp zaehlt als richtig");
});

test("Tipp: der zweite Fehlversuch markiert die Loesung und meldet falsch", () => {
  const { dom, doc, answers } = mountWithAnswers(quizWithHint({}));
  dom.window.eval(QUIZ_RUNTIME_JS);
  const opts = doc.querySelectorAll(".sb-opt");
  opts[1].click();
  opts[2].click();
  assert.match(doc.querySelector(".sb-fb").textContent, /Lösung ist jetzt markiert/);
  assert.ok(opts[0].classList.contains("sb-opt--ok"), "die richtige Antwort ist markiert");
  assert.deepStrictEqual(answers.map(a => a.correct), [false]);
});

test("Tipp: ein Tipp zur gewaehlten Antwort hat Vorrang vor dem allgemeinen", () => {
  const { dom, doc } = mountWithAnswers(quizWithHint({ optionHints: ["", "", "Das Knie steht in beiden Umrissen gleich."] }));
  dom.window.eval(QUIZ_RUNTIME_JS);
  doc.querySelectorAll(".sb-opt")[2].click();
  const text = doc.querySelector(".sb-fb").textContent;
  assert.match(text, /Knie steht/);
  assert.ok(!text.includes("Pfeilrichtung"));
});

test("Gegenprobe: ohne Tipp bleibt es bei genau einem Versuch", () => {
  const { dom, doc, answers } = mountWithAnswers(quizWithHint({ hint: "" }));
  dom.window.eval(QUIZ_RUNTIME_JS);
  doc.querySelectorAll(".sb-opt")[1].click();
  assert.match(doc.querySelector(".sb-fb").textContent, /^✗ Leider falsch\./);
  assert.ok(!doc.querySelector(".sb-fb").textContent.includes("markiert"));
  assert.deepStrictEqual(answers.map(a => a.correct), [false]);
  assert.ok([...doc.querySelectorAll(".sb-opt")].every(b => b.disabled));
});

test("Tipps sind vor dem Antworten nicht sichtbar", () => {
  const { doc } = mountWithAnswers(quizWithHint({ optionHints: ["", "Gezielt"] }));
  assert.ok(doc.querySelector(".sb-hints").hidden);
});

test("Zuordnung: gleiche Ziele nur einmal in der Auswahl, Zeilen-Tipp, Loesung nach dem zweiten Versuch", () => {
  const { dom, doc, answers } = mountWithAnswers({
    id: "z1", type: "zuordnung",
    pairs: [
      { left: "Dorsalextension", right: "OSG" },
      { left: "Plantarflexion", right: "OSG" },
      { left: "Knieflexion", right: "Kniegelenk" },
    ],
    pairHints: ["", "", "Das Knie bewegt sich gegenüber dem Oberschenkel."],
  });
  dom.window.eval(QUIZ_RUNTIME_JS);
  const sels = [...doc.querySelectorAll("select")];
  assert.deepStrictEqual([...sels[0].options].map(o => o.value), ["", "Kniegelenk", "OSG"]);

  sels.forEach(s => { s.value = "OSG"; });
  doc.querySelector(".sb-submit").click();
  assert.match(doc.querySelector(".sb-fb").textContent, /Knie bewegt sich/);
  assert.strictEqual(answers.length, 0);
  assert.ok(!sels[2].disabled, "der zweite Versuch muss moeglich sein");

  doc.querySelector(".sb-submit").click();
  assert.match(sels[2].nextSibling.textContent, /Kniegelenk/, "neben der falschen Zeile steht die Loesung");
  assert.strictEqual(sels[2].value, "OSG", "die eigene Wahl bleibt sichtbar");
  assert.deepStrictEqual(answers.map(a => a.correct), [false]);
});

test("Bildklick: Tipp zum angeklickten Punkt, danach richtig", () => {
  const { dom, doc, answers } = mountWithAnswers({
    id: "h1", type: "hotspot", question: "Klicke auf das OSG.", src: "assets/a.svg", correct: "osg",
    hotspots: [
      { id: "osg", x: 30, y: 70, r: 16, label: "" },
      { id: "usg", x: 30, y: 80, r: 16, label: "", hint: "Eine Etage zu tief." },
    ],
  });
  dom.window.eval(QUIZ_RUNTIME_JS);
  const [osg, usg] = doc.querySelectorAll(".sb-hs-dot");
  usg.click();
  assert.match(doc.querySelector(".sb-fb").textContent, /Etage zu tief/);
  osg.click();
  assert.match(doc.querySelector(".sb-fb").textContent, /Richtig/);
  assert.deepStrictEqual(answers.map(a => a.correct), [true]);
});

test("Mischen: die Reihenfolge aendert sich, bewertet wird weiter die gewaehlte Antwort", () => {
  const { dom, doc } = mountWithAnswers(quizWithHint({ hint: "", shuffle: true }));
  dom.window.Math.random = () => 0;   // Fisher-Yates mit j = 0: deterministisch
  dom.window.eval(QUIZ_RUNTIME_JS);
  const order = [...doc.querySelectorAll(".sb-opt")].map(b => b.dataset.i);
  assert.notDeepStrictEqual(order, ["0", "1", "2"]);
  doc.querySelector('.sb-opt[data-i="0"]').click();
  assert.match(doc.querySelector(".sb-fb").textContent, /Richtig/);
});

// ── Schritt 14c: Wertung, Wiederaufnahme, Lernrueckmeldung ──────────────────

async function loaded(dom) {
  if (dom.window.document.readyState !== "complete") {
    await new Promise(resolve => dom.window.addEventListener("load", resolve));
  }
}

test("Wertung: Tipp und Wertung stehen im Antwortereignis und gehen an SB.track", () => {
  assert.doesNotMatch(blockToHTML(quizWithHint({})), /data-scoring|data-area/, "bewertet ist der Normalfall und steht nicht im Paket");
  const { dom, doc, answers } = mountWithAnswers(quizWithHint({ scoring: "practice", area: "Gelenke" }));
  assert.match(doc.querySelector(".sb-quiz").outerHTML, /data-scoring="practice" data-area="Gelenke"/);
  const calls = [];
  dom.window.SB = { track: (...args) => calls.push(args) };
  dom.window.eval(QUIZ_RUNTIME_JS);

  const opts = doc.querySelectorAll(".sb-opt");
  opts[1].click();
  opts[0].click();
  assert.deepStrictEqual(answers.map(a => [a.correct, a.tip, a.graded]), [[true, true, false]]);
  assert.deepStrictEqual(calls.map(c => c[4]), [true], "richtig nach Tipp geht als eigener Zustand an das LMS");
});

test("Wiederaufnahme: abgegebene Fragen erscheinen gesperrt mit markierter Loesung statt wieder offen", async () => {
  const blocks = [
    quizWithHint({ id: "q1" }),
    { id: "z1", type: "zuordnung", pairs: [{ left: "Dorsalextension", right: "OSG" }, { left: "Knieflexion", right: "Kniegelenk" }] },
    { id: "l1", type: "luecke", text: "Das ___ ist ein Scharniergelenk.", blanks: ["OSG"] },
  ];
  const dom = new JSDOM(`<!doctype html><html><body>${blocks.map(blockToHTML).join("")}</body></html>`,
    { runScripts: "dangerously" });
  const doc = dom.window.document;
  const events = [];
  doc.addEventListener("sb:answer", e => events.push(e.detail));
  dom.window.SB = {
    track: () => { throw new Error("eine wiederhergestellte Antwort darf nicht erneut gemeldet werden"); },
    getRestoredAnswers: () => ({ q1: { correct: false, submitted: true }, z1: { correct: true, submitted: true, tip: true } }),
  };
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);

  const [q1, z1, l1] = doc.querySelectorAll(".sb-quiz");
  const opts = q1.querySelectorAll(".sb-opt");
  assert.ok([...opts].every(o => o.disabled), "die Frage laesst sich nicht erneut beantworten");
  assert.ok(opts[0].classList.contains("sb-opt--ok"), "die richtige Antwort ist markiert");
  assert.match(q1.querySelector(".sb-fb").textContent, /Bereits bearbeitet – die richtige Lösung ist markiert/);
  assert.match(q1.querySelector(".sb-fb").textContent, /Fußspitze/, "die Begruendung steht wieder da");

  assert.deepStrictEqual([...z1.querySelectorAll("select")].map(s => [s.value, s.disabled]),
    [["OSG", true], ["Kniegelenk", true]]);
  assert.match(z1.querySelector(".sb-fb").textContent, /mit Tipp gelöst/);

  assert.ok(!l1.querySelector(".sb-submit").disabled, "nicht beantwortete Fragen bleiben offen");
  assert.deepStrictEqual(events.map(e => [e.id, e.correct, e.tip, e.restored]),
    [["q1", false, false, true], ["z1", true, true, true]]);
});

test("Lernrueckmeldung: wartet auf alle bewerteten Fragen, zeigt dann Ergebnis, Lernbereiche, Nachlesen und Offenes", async () => {
  const q = (id, question, scoring, extra = {}) =>
    ({ id, type: "quiz", question, options: ["Richtig", "Falsch"], correct: 0, scoring, area: "Gelenke", ...extra });
  const blocks = [
    q("g1", "Erste bewertete Frage?", "graded", { hint: "Tipp." }),
    q("g2", "Zweite bewertete Frage?", "graded"),
    q("p1", "Uebungsfrage?", "practice", { area: "Muskeln" }),
    q("o1", "Freiwillige Frage?", "optional"),
    { id: "e1", type: "auswertung", content: "<p>Keine Note.</p>" },
  ];
  const dom = new JSDOM(`<!doctype html><html><body>
    <article class="sb-chapter" data-chapter-id="k1" data-index="0"><h2>1.1 Gelenke</h2>
    ${blocks.map(blockToHTML).join("\n")}</article></body></html>`, { runScripts: "dangerously" });
  const doc = dom.window.document;
  const jumps = [];
  dom.window.SB_PLAYER = { showChapter: id => jumps.push(id) };
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);
  const out = () => doc.querySelector(".sb-eval-out");
  const click = (id, i) => doc.querySelector(`.sb-quiz[data-id="${id}"] .sb-opt[data-i="${i}"]`).click();

  assert.match(doc.querySelector(".sb-eval").textContent, /Keine Note/);
  assert.match(out().textContent, /sobald du alle 2 bewerteten Fragen bearbeitet hast \(bisher 0\)/);
  assert.strictEqual(out().querySelectorAll(".sb-eval-jump").length, 3, "offen sind die Pflichtfragen - die freiwillige nicht");

  click("g1", 1); click("g1", 0);   // mit Tipp richtig
  click("g2", 1);                    // ohne Tipp falsch
  const text = out().textContent;
  assert.match(text, /1 von 2 bewerteten Fragen gelöst – 0 selbstständig, 1 nach einem Tipp/);
  assert.match(text, /Deine Lernbereiche.*Gelenke.*1 mit Tipp.*1 Lösung angesehen.*1 noch offen/s);
  assert.match(out().querySelector(".sb-eval-list").textContent, /Kapitel 1 · 1\.1 Gelenke – Zweite bewertete Frage\?/);
  assert.match(text, /Noch offen.*Uebungsfrage/s);

  click("p1", 0);
  assert.match(out().textContent, /Alle Pflichtfragen sind bearbeitet/);
  assert.doesNotMatch(out().textContent, /Freiwillige Frage/, "die freiwillige Frage taucht nie als offen auf");

  out().querySelector(".sb-eval-jump").click();
  assert.deepStrictEqual(jumps, ["k1"]);
  assert.strictEqual(doc.activeElement, doc.querySelector('.sb-quiz[data-id="g2"]'), "der Sprung landet auf der Frage");
});

test("Punktestand: zaehlt je Frage und nur bewertete - eine erneut gemeldete Frage zaehlt nicht doppelt", () => {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="cf-meta" hidden data-course="c1" data-total="1" data-questions-total="2"></div>
    <div class="cf-score" id="cf-score" hidden><strong><span id="cf-score-val">0</span> / 2</strong></div>
  </body></html>`, { runScripts: "dangerously", url: "http://localhost/" });
  dom.window.eval(PROGRESS_RUNTIME_JS);
  const doc = dom.window.document;
  const send = detail => doc.dispatchEvent(new dom.window.CustomEvent("sb:answer", { detail }));

  send({ id: "g1", correct: true, graded: true });
  send({ id: "g1", correct: true, graded: true, restored: true });
  send({ id: "p1", correct: true, graded: false });
  assert.strictEqual(doc.getElementById("cf-score-val").textContent, "1");
  send({ id: "g2", correct: true, graded: true });
  assert.strictEqual(doc.getElementById("cf-score-val").textContent, "2");
  dom.window.close();
});

// ── Schritt 14d: Freischaltung und Kapitelstand ────────────────────────────

test("Freischaltung: Inhalt und Verweis oeffnen sich mit den Pflichtfragen des Kapitels, die Ablaufuebersicht zaehlt mit", async () => {
  const course = { chapters: [
    { id: "k1", title: "Gelenke", blocks: [
      { id: "q1", type: "quiz", question: "Pflicht?", options: ["Ja", "Nein"], correct: 0 },
      { id: "q2", type: "quiz", question: "Freiwillig?", options: ["Ja", "Nein"], correct: 0, scoring: "optional" },
    ] },
    { id: "k2", title: "Meine Übersicht", blocks: [
      { id: "h1", type: "heading", content: "1 · Gelenk", level: 2 },
      { id: "t1", type: "text", content: "<p>Baustein Gelenk</p>", unlockAfter: "k1" },
      { id: "t2", type: "text", content: "<p>Immer da</p>" },
      { id: "t3", type: "text", content: "<p>Verwaist</p>", unlockAfter: "k_geloescht" },
    ] },
  ] };
  assert.doesNotMatch(renderChapterBody(course.chapters[1]), /sb-lock/, "ohne Kurs (aeltere Aufrufer) bleibt alles sichtbar");

  const toc = course.chapters.map(ch => `<a class="cf-toc-item" data-chapter-id="${ch.id}">` +
    `<span class="cf-toc-text">${ch.title}</span><span class="cf-toc-tasks"></span></a>`).join("");
  const body = course.chapters.map((ch, i) =>
    `<article class="sb-chapter" data-chapter-id="${ch.id}" data-index="${i}">${renderChapterBody(ch, course)}</article>`).join("");
  const dom = new JSDOM(`<!doctype html><html><body><nav>${toc}</nav>${body}</body></html>`, { runScripts: "dangerously" });
  const doc = dom.window.document;
  const goto = [];
  dom.window.SB_PLAYER = { showChapter: id => goto.push(id) };
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);

  const lock = doc.querySelector(".sb-lock");
  const hint = doc.querySelector(".sb-unlock-hint");
  const tasks = id => doc.querySelector(`.cf-toc-item[data-chapter-id="${id}"] .cf-toc-tasks`).textContent;
  assert.strictEqual(doc.querySelectorAll(".sb-lock").length, 1, "ein Verweis auf ein fehlendes Kapitel sperrt nichts");
  assert.strictEqual(lock.getAttribute("data-unlock-after"), "k1");
  assert.ok(lock.classList.contains("sb-lock--closed"));
  assert.match(lock.querySelector(".sb-lock-note").textContent, /Kapitel 1 „Gelenke“/);
  assert.match(lock.querySelector(".sb-lock-body").textContent, /Baustein Gelenk/);
  assert.doesNotMatch(lock.querySelector(".sb-lock-body").textContent, /Immer da|1 · Gelenk/, "gesperrt ist nur der markierte Block");
  assert.strictEqual(hint.closest(".sb-chapter").getAttribute("data-chapter-id"), "k1", "der Verweis steht am Ende des Bedingungskapitels");
  assert.match(hint.querySelector(".sb-unlock-wait").textContent, /in „Meine Übersicht“ freigeschaltet: 1 · Gelenk\./);
  assert.ok(!hint.classList.contains("sb-unlock-hint--done"));
  assert.strictEqual(tasks("k1"), "0 / 1 Fragen", "die freiwillige Frage zaehlt nicht");
  assert.strictEqual(tasks("k2"), "");

  doc.querySelector('.sb-quiz[data-id="q1"] .sb-opt[data-i="0"]').click();
  assert.ok(!lock.classList.contains("sb-lock--closed"));
  assert.ok(hint.classList.contains("sb-unlock-hint--done"));
  assert.strictEqual(tasks("k1"), "✓ 1 / 1 Fragen");

  hint.querySelector(".sb-unlock-done .sb-goto").click();
  assert.deepStrictEqual(goto, ["k2"]);
});

test("Freischaltung: im LMS schon beantwortete Pflichtfragen schalten beim Laden frei", async () => {
  const course = { chapters: [
    { id: "k1", title: "A", blocks: [{ id: "q1", type: "true_false", statement: "Aussage", correct: true }] },
    { id: "k2", title: "B", blocks: [{ id: "t1", type: "text", content: "<p>Frei</p>", unlockAfter: "k1" }] },
  ] };
  const body = course.chapters.map((ch, i) =>
    `<article class="sb-chapter" data-chapter-id="${ch.id}" data-index="${i}">${renderChapterBody(ch, course)}</article>`).join("");
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, { runScripts: "dangerously" });
  dom.window.SB = { getRestoredAnswers: () => ({ q1: { correct: false, submitted: true } }) };
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);
  assert.ok(!dom.window.document.querySelector(".sb-lock").classList.contains("sb-lock--closed"),
    "bearbeitet zaehlt - auch eine falsch beantwortete Frage schaltet frei");
});

// ── Schritt 14e: Wiederholen nach angesehener Loesung ──────────────────────
// Der Kern: die Wiederholung ist eine Uebung. Sie darf weder an das LMS
// melden noch den Punktestand, den Kapitelstand oder eine Freischaltung
// veraendern - sonst liesse sich eine Note nachtraeglich hochklicken.

test("Wiederholen: das Angebot erscheint nach angesehener Loesung, meldet nichts und aendert die Punktzahl nicht", async () => {
  const course = { chapters: [
    { id: "k1", title: "A", blocks: [
      { id: "m1", type: "merke", content: "<p>Zuerst die Gruppe finden.</p>" },
      { id: "q1", type: "quiz", question: "Welcher Muskel?", options: ["Tibialis", "Fibularis", "Soleus"], correct: 0, recallRef: "m1" },
    ] },
  ] };
  const body = `<article class="sb-chapter" data-chapter-id="k1" data-index="0">${renderChapterBody(course.chapters[0], course)}</article>`;
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, { runScripts: "dangerously" });
  const doc = dom.window.document;
  const tracked = [], answers = [];
  dom.window.SB = { track: (...a) => tracked.push(a) };
  doc.addEventListener("sb:answer", e => answers.push(e.detail));
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);

  const quiz = doc.querySelector(".sb-quiz");
  assert.strictEqual(quiz.getAttribute("data-recall"), "m1", "der Verweis steht im Export");
  assert.strictEqual(quiz.querySelector(".sb-retry"), null, "vor dem Antworten gibt es nichts zu wiederholen");

  quiz.querySelectorAll(".sb-opt")[1].click();               // falsch -> Loesung angesehen
  assert.strictEqual(tracked.length, 1);
  assert.strictEqual(answers.length, 1);
  assert.ok(quiz.querySelector("[data-sb-retry]"), "das Wiederhol-Angebot erscheint");
  assert.ok(quiz.querySelector("[data-sb-recall]"), "der passende Merksatz wird angeboten");

  quiz.querySelector("[data-sb-retry]").click();
  assert.ok([...quiz.querySelectorAll(".sb-opt")].every(o => !o.disabled), "die Antworten sind wieder waehlbar");
  assert.strictEqual(quiz.querySelector(".sb-opt--ok"), null, "die markierte Loesung ist weg");
  assert.ok(quiz.querySelector(".sb-fb").hidden, "die alte Rueckmeldung ist weg");
  assert.strictEqual(quiz.querySelector("[data-sb-retry]"), null, "waehrend der Bearbeitung kein Angebot");

  quiz.querySelectorAll(".sb-opt")[0].click();               // in der Wiederholung richtig
  assert.strictEqual(tracked.length, 1, "die Wiederholung meldet NICHT an das LMS");
  assert.strictEqual(answers.length, 1, "und loest keine zweite Punktemeldung aus");
  assert.match(quiz.querySelector(".sb-retry").textContent, /In der Wiederholung gelöst/);
});

test("Wiederholen: Kapitelstand und Freischaltung bleiben bestehen - auch nach Wiederaufnahme im LMS", async () => {
  const course = { chapters: [
    { id: "k1", title: "A", blocks: [{ id: "q1", type: "quiz", question: "?", options: ["A", "B"], correct: 0 }] },
    { id: "k2", title: "B", blocks: [{ id: "t1", type: "text", content: "<p>Frei</p>", unlockAfter: "k1" }] },
  ] };
  const toc = `<a class="cf-toc-item" data-chapter-id="k1"><span class="cf-toc-tasks"></span></a>`;
  const body = course.chapters.map((ch, i) =>
    `<article class="sb-chapter" data-chapter-id="${ch.id}" data-index="${i}">${renderChapterBody(ch, course)}</article>`).join("");
  const dom = new JSDOM(`<!doctype html><html><body><nav>${toc}</nav>${body}</body></html>`, { runScripts: "dangerously" });
  const doc = dom.window.document;
  // Im LMS abgegeben und falsch - genau der Fall, der die Wiederholung anbietet.
  dom.window.SB = { getRestoredAnswers: () => ({ q1: { correct: false, submitted: true } }) };
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);

  const quiz = doc.querySelector(".sb-quiz");
  const tasks = () => doc.querySelector(".cf-toc-tasks").textContent;
  assert.ok(quiz.querySelector("[data-sb-retry]"), "auch eine wiederaufgenommene Frage laesst sich wiederholen");
  assert.strictEqual(tasks(), "✓ 1 / 1 Fragen");
  assert.ok(!doc.querySelector(".sb-lock").classList.contains("sb-lock--closed"));

  quiz.querySelector("[data-sb-retry]").click();
  assert.strictEqual(tasks(), "✓ 1 / 1 Fragen", "waehrend der Wiederholung bleibt das Kapitel erledigt");
  assert.ok(!doc.querySelector(".sb-lock").classList.contains("sb-lock--closed"),
    "eine Freischaltung darf durch das Wiederholen nicht wieder zugehen");
});

test("Merksatz: ohne vorhandenen Kasten erscheint kein Verweis, die Wiederholung bleibt moeglich", async () => {
  const course = { chapters: [
    { id: "k1", title: "A", blocks: [
      { id: "q1", type: "quiz", question: "?", options: ["A", "B"], correct: 0, recallRef: "geloescht" },
    ] },
  ] };
  const body = `<article class="sb-chapter" data-chapter-id="k1" data-index="0">${renderChapterBody(course.chapters[0], course)}</article>`;
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, { runScripts: "dangerously" });
  dom.window.eval(QUIZ_RUNTIME_JS);
  await loaded(dom);

  const quiz = dom.window.document.querySelector(".sb-quiz");
  quiz.querySelectorAll(".sb-opt")[1].click();
  assert.ok(quiz.querySelector("[data-sb-retry]"));
  assert.strictEqual(quiz.querySelector("[data-sb-recall]"), null,
    "ein Verweis ins Leere darf keinen Knopf erzeugen");
});
