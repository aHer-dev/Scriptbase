/**
 * tests/importer-html-import.test.js – Regressionstests fuer importer/importer.js
 * ====================================================================================
 * Gefunden beim Debuggen einer realen SCORM-Datei (beugesehnen_SCORM.zip,
 * Dateien/): der Importer hatte trotz seiner Groesse/Komplexitaet bisher
 * KEINE eigene Testdatei. Diese Tests laufen ueber den echten oeffentlichen
 * Einstieg importZipFile() (nicht ueber interne, unexportierte Funktionen) -
 * echtes JSZip, echtes DOMPurify, echtes fake-indexeddb (siehe
 * tests/helpers/importer-env.js).
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  setupImporterTestEnv, confirmImportPreview, buildTestZip, resetIndexedDB,
} from "./helpers/importer-env.js";

const { State, Importer } = await setupImporterTestEnv();

beforeEach(async () => {
  // Ueberbleibsel einer vorherigen Vorschau (falls ein Test sie nicht
  // vollstaendig ausraeumt) duerfen den naechsten Test nicht verwirren -
  // #statusbar bleibt, den braucht updateReportIndicator() in app.js-Faellen.
  document.body.innerHTML = '<div id="statusbar"></div>';
  await resetIndexedDB();
  await State.reset();
});

/** Importiert ein ZIP end-to-end und wartet auf den fertig geladenen Kurs. */
async function importAndConfirm(zip) {
  const done = Importer.importZipFile(zip);
  await confirmImportPreview();
  await done;
  // convertCourseDataUrisToAssets()/State.setCourse() haengen noch ein
  // Mikrotask-Ende dran (siehe Importer-Pipeline) - kurz nachwarten statt
  // sofort zu lesen.
  await new Promise(r => setTimeout(r, 20));
  return State.getCourse();
}

test("Bugfund: seiteneigene <h1> verschwindet, wenn sie dem Manifest-Kapiteltitel entspricht", async () => {
  const zip = await buildTestZip([
    { title: "Erstes Kapitel", body: "<h1>Erstes Kapitel</h1><p>Inhalt A</p>" },
    { title: "Zweites Kapitel", body: "<h1>Zweites Kapitel</h1><p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  assert.strictEqual(course.chapters.length, 2);
  assert.strictEqual(course.chapters[0].title, "Erstes Kapitel");
  const headings = course.chapters[0].blocks.filter(b => b.type === "heading");
  assert.deepStrictEqual(headings, [], "die zum Kapiteltitel redundante <h1> haette entfernt werden muessen");
  assert.ok(course.chapters[0].blocks.some(b => b.type === "text" && b.content.includes("Inhalt A")));
});

test("Gegenprobe: eine <h1>, die NICHT dem Kapiteltitel entspricht, bleibt erhalten", async () => {
  const zip = await buildTestZip([
    { title: "Kapitelname", body: "<h1>Ein ganz anderer Text</h1><p>Inhalt</p>" },
    { title: "Zweites Kapitel", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const headings = course.chapters[0].blocks.filter(b => b.type === "heading");
  assert.strictEqual(headings.length, 1, "eine eigenstaendige Ueberschrift darf nicht verworfen werden");
  assert.strictEqual(headings[0].content, "Ein ganz anderer Text");
});

test("Bugfund: scorm-nav/nav-btn/nav-progress/nav-balken werden als Chrome gefiltert", async () => {
  const nav = `<div class="scorm-nav">
    <a class="nav-btn" href="a.html">Zurueck</a>
    <span class="nav-progress">Kapitel 1 von 2<span class="nav-balken"><i style="width:50%"></i></span></span>
    <a class="nav-btn" href="b.html">Weiter</a>
  </div>`;
  const zip = await buildTestZip([
    { title: "Kapitel A", body: `${nav}<p>Echter Inhalt</p>` },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const flat = JSON.stringify(course.chapters[0].blocks);
  assert.ok(!flat.includes("nav-btn") && !flat.includes("Zurueck") && !flat.includes("Weiter"),
    "Navigationslinks duerfen nicht als Kursinhalt landen");
  assert.ok(!flat.includes("Kapitel 1 von 2"), "die Fortschrittsanzeige der Vorlage darf nicht als Kursinhalt landen");
  assert.ok(flat.includes("Echter Inhalt"), "echter Inhalt neben der Navigation muss erhalten bleiben");
});

test("Bugfund: ein <button> innerhalb eines <p> hinterlaesst keinen nackten Text", async () => {
  // <button> ist gueltiger Inhalt eines <p> (Phrasing Content) - der reine
  // Tag-Element-Filter beim generischen Container-Walk erreicht ein <p> nicht,
  // weil dessen Handler bisher blind das gesamte innerHTML uebernahm.
  const zip = await buildTestZip([
    { title: "Kapitel A", body: '<p>Vorher <button type="button">Auswerten</button> nachher</p>' },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const flat = JSON.stringify(course.chapters[0].blocks);
  assert.ok(!flat.includes("Auswerten"), "der Button-Text darf nicht als sichtbarer Kursinhalt uebrig bleiben");
  assert.ok(flat.includes("Vorher") && flat.includes("nachher"), "der umgebende echte Text muss erhalten bleiben");
});

test("Bugfund: atm-test-frage mit data-loesung wird zu einem echten, korrekt bewerteten Quiz-Block", async () => {
  const frage = `<div class="atm-test-frage" data-loesung="2">
    <p>Welche Antwort ist richtig?</p>
    <label><input type="radio" name="t1" value="0"> Falsch A</label>
    <label><input type="radio" name="t1" value="1"> Falsch B</label>
    <label><input type="radio" name="t1" value="2"> Richtig</label>
    <label><input type="radio" name="t1" value="3"> Falsch C</label>
    <div class="erklaerung">Begruendung, die nicht sichtbar Teil der Frage werden darf.</div>
  </div>`;
  const zip = await buildTestZip([
    { title: "Test", body: `<div class="atm-test">${frage}</div>` },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const quiz = course.chapters[0].blocks.find(b => b.type === "quiz");
  assert.ok(quiz, "atm-test-frage haette einen Quiz-Block ergeben muessen");
  assert.strictEqual(quiz.question, "Welche Antwort ist richtig?");
  assert.deepStrictEqual(quiz.options, ["Falsch A", "Falsch B", "Richtig", "Falsch C"]);
  assert.strictEqual(quiz.correct, 2);
  // Bis Schritt 14a wurde ".erklaerung" verworfen, weil es kein Feld dafuer
  // gab. Jetzt landet sie in "explanation" - dem Feld, das erst NACH dem
  // Antworten eingeblendet wird. Weiterhin gilt: sie darf nicht in die Frage
  // oder eine Antwortoption geraten, sonst stuende die Loesung sofort da.
  assert.strictEqual(quiz.explanation, "Begruendung, die nicht sichtbar Teil der Frage werden darf.");
  assert.ok(!quiz.question.includes("Begruendung"), "die Erklaerung gehoert nicht in den Fragetext");
  assert.ok(!quiz.options.some(o => o.includes("Begruendung")), "die Erklaerung gehoert in keine Antwortoption");
});

test("Antwort-Feedback aus .atm-mc landet je Antwort im Block", async () => {
  // Das Quellformat haengt an jedes <label for="x"> ein <div id="x-fb"> mit
  // der Begruendung; dessen Klasse (atm-richtig/atm-falsch) bestimmt zugleich
  // die Loesung. Vor Schritt 14a wurde nur die Klasse gelesen, der Text fiel
  // weg - bei der realen Datei 84 Textstellen.
  const frage = `<div class="atm-frage">
    <p>Welcher Muskel beugt im DIP?</p>
    <div class="atm-mc">
      <label for="a1">FDS</label>
      <div class="atm-feedback atm-falsch" id="a1-fb">Nicht ganz - der FDS endet an der Mittelphalanx.</div>
      <label for="a2">FDP</label>
      <div class="atm-feedback atm-richtig" id="a2-fb">Richtig! Der FDP zieht bis zur Endphalanx.</div>
    </div>
  </div>`;
  const zip = await buildTestZip([
    { title: "Test", body: frage },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const quiz = course.chapters[0].blocks.find(b => b.type === "quiz");
  assert.ok(quiz, "atm-frage mit atm-mc haette einen Quiz-Block ergeben muessen");
  assert.strictEqual(quiz.correct, 1, "die atm-richtig-Klasse bestimmt weiterhin die Loesung");
  assert.deepStrictEqual(quiz.optionFeedback, [
    "Nicht ganz - der FDS endet an der Mittelphalanx.",
    "Richtig! Der FDP zieht bis zur Endphalanx.",
  ]);
  assert.ok(!quiz.options.some(o => o.includes("Nicht ganz")),
    "die Rueckmeldung darf nicht in den Antworttext geraten");
});

test("Gegenprobe: eine Frage ganz ohne Rueckmeldungen speichert keine leere Liste", async () => {
  // Sonst truege jede importierte Frage ein ["","","",""] mit sich herum und
  // die Schema-Pruefung "nicht laenger als options" saegte nichts mehr aus.
  const zip = await buildTestZip([
    { title: "Test", body: `<div class="atm-quiz" data-correct="1">
      <p>Frage ohne Feedback?</p><ul><li>A</li><li>B</li></ul></div>` },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const quiz = course.chapters[0].blocks.find(b => b.type === "quiz");
  assert.deepStrictEqual(quiz.optionFeedback, []);
  assert.strictEqual(quiz.explanation, "");
});

test("Bugfund: atm-frage mit <details>-Loesung (Mitdenkfrage) wird zu Aufgabe mit Loesung statt verworfen zu werden", async () => {
  const frage = `<div class="atm-frage">
    <p>Warum ist der Himmel blau?</p>
    <details class="atm-loesung"><summary></summary>
      <p>Wegen der Rayleigh-Streuung.</p>
    </details>
  </div>`;
  const zip = await buildTestZip([
    { title: "Kapitel A", body: frage },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const aufgabe = course.chapters[0].blocks.find(b => b.type === "aufgabe");
  assert.ok(aufgabe, "die Mitdenkfrage haette als Aufgabe-Block ankommen muessen");
  assert.ok(aufgabe.content.includes("Warum ist der Himmel blau?"));
  assert.ok(aufgabe.solution.includes("Rayleigh-Streuung"), "die Loesung darf nicht verloren gehen");
});

test("Bugfund: ein re-importiertes Merke-Label (<strong>Merke</strong>) wird nicht verdoppelt", async () => {
  // Simuliert exporter/block-to-html.js#blockToHTML() fuer type "merke":
  // <div class="atm-merke"><strong>Merke</strong>Inhalt</div>
  const zip = await buildTestZip([
    { title: "Kapitel A", body: "<div class=\"atm-merke\"><strong>Merke</strong>Wichtiger Hinweis.</div>" },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const merke = course.chapters[0].blocks.find(b => b.type === "merke");
  assert.ok(merke);
  assert.ok(!/^<strong>\s*Merke\s*<\/strong>/i.test(merke.content),
    `das Label haette entfernt werden muessen, blieb aber im content: ${merke.content}`);
  assert.ok(merke.content.includes("Wichtiger Hinweis"));
});

test("Bugfund: atm-zeit-schritt (Zeitverlauf) buendelt Zeit+Titel zu einer Ueberschrift statt sie zu zerstueckeln", async () => {
  const schritt = `<div class="atm-zeit">
    <div class="atm-zeit-schritt warn">
      <span class="atm-zeit-zeit">Tag 0 bis 7</span>
      <div class="atm-zeit-titel">Entzuendungsphase</div>
      <p>Erklaerender Text zur ersten Phase.</p>
    </div>
    <div class="atm-zeit-schritt">
      <span class="atm-zeit-zeit">Woche 2 bis 3</span>
      <div class="atm-zeit-titel">Proliferationsphase</div>
      <p>Erklaerender Text zur zweiten Phase.</p>
    </div>
  </div>`;
  const zip = await buildTestZip([
    { title: "Kapitel A", body: schritt },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const headings = course.chapters[0].blocks.filter(b => b.type === "heading");
  assert.strictEqual(headings.length, 2, "jeder Zeitschritt sollte GENAU eine zusammengefasste Ueberschrift ergeben");
  assert.strictEqual(headings[0].content, "Tag 0 bis 7 – Entzuendungsphase");
  assert.strictEqual(headings[1].content, "Woche 2 bis 3 – Proliferationsphase");
  const flat = JSON.stringify(course.chapters[0].blocks);
  assert.ok(flat.includes("Erklaerender Text zur ersten Phase"));
  assert.ok(flat.includes("Erklaerender Text zur zweiten Phase"));
});

test("Bugfund: <details class=\"atm-karteikarte\"> (Frage/Antwort-Karte) wird zu Aufgabe statt die Antwort sofort zu zeigen", async () => {
  const karte = `<details class="atm-karteikarte">
    <summary>Wie heisst der Knochen?</summary>
    <p>Os naviculare.</p>
  </details>`;
  const zip = await buildTestZip([
    { title: "Kapitel A", body: karte },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const aufgabe = course.chapters[0].blocks.find(b => b.type === "aufgabe");
  assert.ok(aufgabe, "die Karteikarte haette als Aufgabe-Block ankommen muessen");
  assert.ok(aufgabe.content.includes("Wie heisst der Knochen?"));
  assert.ok(aufgabe.solution.includes("Os naviculare"));
  // Kein anderer Block darf die Antwort zusaetzlich unabhaengig sichtbar machen
  assert.strictEqual(course.chapters[0].blocks.length, 1, "Frage und Antwort muessen in EINEM Block zusammenbleiben");
});

test("Bugfund: die Chrome-Ueberschrift verdeckt nicht mehr die echte doppelte Ueberschrift dahinter", async () => {
  // So sieht eine von ScriptBase selbst exportierte Seite aus: zuerst die
  // Chrome-Zeile <h2 class="cf-chapter-title">, danach - als Altlast eines
  // frueheren Imports - nochmal dieselbe Ueberschrift als echter Inhalt.
  // Ein blosses querySelector("h1,h2,h3") traf die Chrome-Zeile und liess
  // die echte Dublette stehen.
  const zip = await buildTestZip([
    {
      title: "Willkommen im Modul",
      body: '<h2 class="cf-chapter-title">Willkommen im Modul</h2><h1>Willkommen im Modul</h1><p>Inhalt A</p>',
    },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const headings = course.chapters[0].blocks.filter(b => b.type === "heading");
  assert.deepStrictEqual(headings, [], "die echte Titel-Dublette hinter der Chrome-Zeile haette wegfallen muessen");
  assert.ok(course.chapters[0].blocks.some(b => b.content?.includes("Inhalt A")));
});

test("Bugfund: Export-Label wird auch dann entfernt, wenn zusaetzlich eine Ueberschrift in der Box steht", async () => {
  // Doppelter Export/Import-Durchlauf: <strong>-Label UND <h3> stehen
  // nebeneinander (real so in Dateien/anatomie_huefte_und_knie.zip). Die
  // Label-Pruefung war faelschlich an "keine Ueberschrift gefunden" gekoppelt.
  const box = '<div class="atm-lernziele"><strong>Lernziele dieses Kapitels</strong>'
    + "<h3>Lernziele dieses Kapitels</h3><ul><li>Erstes Lernziel</li></ul></div>";
  const zip = await buildTestZip([
    { title: "Kapitel A", body: box },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const lernziele = course.chapters[0].blocks.find(b => b.type === "lernziele");
  assert.ok(lernziele);
  assert.ok(!/Lernziele dieses Kapitels/i.test(lernziele.content),
    `weder Label noch Ueberschrift duerfen im Inhalt bleiben: ${lernziele.content}`);
  assert.ok(lernziele.content.includes("Erstes Lernziel"));
});

test("Bugfund: Kapitel-Wegmarke (\"Kurs · Kapitel 3 von 11\") landet nicht als Inhalt im Kurs", async () => {
  const zip = await buildTestZip([
    {
      title: "Die Beugesehnen",
      body: '<p style="color:#888">Beugesehnenverletzungen der Hand · Kapitel 3 von 11</p><p>Echter Inhalt</p>',
    },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const flat = JSON.stringify(course.chapters[0].blocks);
  assert.ok(!flat.includes("Kapitel 3 von 11"),
    "der Player erzeugt Kurstitel und Kapitelposition selbst - die Wegmarke waere doppelt");
  assert.ok(flat.includes("Echter Inhalt"));
});

test("Gegenprobe: ein Fliesstext, der zufaellig ein Kapitel nennt, bleibt erhalten", async () => {
  const zip = await buildTestZip([
    {
      title: "Kapitel A",
      body: "<p>Die Grundlagen dazu stehen · Kapitel 3 von 11 · und werden dort ausfuehrlich erklaert.</p>",
    },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const flat = JSON.stringify(course.chapters[0].blocks);
  assert.ok(flat.includes("ausfuehrlich erklaert"),
    "nur ein Absatz, der AUSSCHLIESSLICH aus der Wegmarke besteht, darf entfallen");
});

test("Gegenprobe: eine echte inhaltliche <strong>Merke</strong>-Passage (kein Export-Label) bleibt erhalten", async () => {
  // Nur ein Label ALS EINZIGES ERSTES ELEMENT wird entfernt - Fliesstext,
  // der zufaellig mit einem fett gedruckten "Merke" beginnt, aber danach im
  // selben Element weitertext, darf nicht verstuemmelt werden.
  const zip = await buildTestZip([
    { title: "Kapitel A", body: "<div class=\"atm-merke\"><strong>Merke:</strong> das hier ist Teil des Satzes.</div>" },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const merke = course.chapters[0].blocks.find(b => b.type === "merke");
  assert.ok(merke.content.includes("Merke"), "ein Doppelpunkt-Satzanfang ist kein Export-Label und darf nicht verschwinden");
});

test("Gleichlautende Befunde werden zu einer Zeile gebuendelt", () => {
  // Bugfund an beugesehnen_SCORM.zip: jede der 11 Seiten meldet dieselbe
  // Navigation und dieselbe Kapitel-Wegmarke, die Vorschau zeigte daraufhin
  // ueber 40 fast identische Zeilen - die wenigen echten Warnungen gingen
  // darin unter.
  const groups = Importer.groupFindings([
    { severity: "info", chapter: "Start",     message: "Navigation" },
    { severity: "info", chapter: "Start",     message: "Navigation" },
    { severity: "info", chapter: "Heilung",   message: "Navigation" },
    { severity: "warn", chapter: "Heilung",   message: "Leerer Platzhalter" },
    { severity: "warn", chapter: null,        message: "Seite fehlt" },
  ]);

  assert.equal(groups.length, 3, "drei verschiedene Meldungen, nicht fuenf Zeilen");

  const nav = groups.find(g => g.message === "Navigation");
  assert.equal(nav.count, 3, "alle Vorkommen werden gezaehlt");
  assert.deepEqual(nav.chapters, ["Start", "Heilung"],
    "jedes Kapitel nur einmal - zwei Treffer in 'Start' bleiben ein Kapitel");

  const ohneKapitel = groups.find(g => g.message === "Seite fehlt");
  assert.deepEqual(ohneKapitel.chapters, [], "ein Befund ohne Kapitelbezug darf keinen leeren Titel einschleusen");
});

test("Gegenprobe: gleicher Text mit anderem Schweregrad bleibt getrennt", () => {
  const groups = Importer.groupFindings([
    { severity: "warn",  chapter: "A", message: "Bild fehlt" },
    { severity: "error", chapter: "A", message: "Bild fehlt" },
  ]);
  assert.equal(groups.length, 2, "eine Warnung darf nicht mit einem Fehler verschmelzen");
});

test("Rundlauf: Feedback ueberlebt Export und Wiedereinlesen des eigenen Pakets", async () => {
  // Dieselbe Fehlerklasse, die schon die Box-Beschriftungen getroffen hat:
  // ein Feld, das der Export schreibt, aber der eigene Importer nicht wieder
  // liest, verschwindet beim ersten Export/Import-Zyklus lautlos.
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const exportiert = blockToHTML({
    id: "q1", type: "quiz",
    question: "Welcher Muskel beugt im DIP?",
    options: ["FDS", "FDP"],
    correct: 1,
    optionFeedback: ["Nicht ganz - der FDS endet an der Mittelphalanx.", "Richtig!"],
    explanation: "Der FDP ist der einzige aktive DIP-Beuger.",
  });
  const zip = await buildTestZip([
    { title: "Test", body: exportiert },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const quiz = course.chapters[0].blocks.find(b => b.type === "quiz");
  assert.ok(quiz, "das eigene sb-quiz haette wieder als Quiz-Block ankommen muessen");
  assert.strictEqual(quiz.correct, 1);
  assert.deepStrictEqual(quiz.options, ["FDS", "FDP"],
    "die versteckten Rueckmeldungen duerfen nicht als Antwortoptionen mitgelesen werden");
  assert.deepStrictEqual(quiz.optionFeedback, [
    "Nicht ganz - der FDS endet an der Mittelphalanx.",
    "Richtig!",
  ]);
  assert.strictEqual(quiz.explanation, "Der FDP ist der einzige aktive DIP-Beuger.");
});

test("Rundlauf: eine Luecke in den Rueckmeldungen verschiebt die uebrigen nicht", async () => {
  // Nur die zweite Antwort hat eine Rueckmeldung - der Export schreibt dann
  // ausschliesslich data-i="1". Wuerde der Importer die Eintraege einfach der
  // Reihe nach einsammeln, landete der Text bei Antwort 0.
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const zip = await buildTestZip([
    { title: "Test", body: blockToHTML({
      id: "q1", type: "quiz",
      question: "Frage?", options: ["A", "B", "C"], correct: 2,
      optionFeedback: ["", "Nur hierzu gibt es einen Hinweis.", ""],
    }) },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]);
  const course = await importAndConfirm(zip);

  const quiz = course.chapters[0].blocks.find(b => b.type === "quiz");
  assert.deepStrictEqual(quiz.optionFeedback, ["", "Nur hierzu gibt es einen Hinweis."]);
});

// ── Aufgaben und Zeichnungen aus skriptgesteuerten Paketen ──────────────
// Nachgebaut nach Dateien/anatomie_unterschenkel_SCORM.zip: Antworten sind
// <button>, Zeichnungen entstehen erst per Skript. Vor diesem Zweig kamen von
// 28 Aufgaben 0 Fragen an - dafuer Tipps und Loesungen als sichtbarer Text.

const SCHEMA_JS = `(function () {
  function render(el) {
    var name = el.getAttribute("data-schema"), p = {};
    try { p = JSON.parse(el.getAttribute("data-param") || "{}"); } catch (e) { p = {}; }
    if (name === "karte") {
      el.innerHTML = '<svg class="schema-svg" viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schema: Testkarte">' +
        '<rect x="0" y="0" width="200" height="100" fill="#eee"></rect>' +
        '<g class="hs" data-hs="links"><ellipse cx="50" cy="50" rx="20" ry="10" class="hs-flaeche"></ellipse><text class="hs-name" x="50" y="50">Links-Name</text></g>' +
        '<g class="hs" data-hs="rechts"><ellipse cx="150" cy="25" rx="20" ry="10" class="hs-flaeche"></ellipse><text class="hs-name" x="150" y="25">Rechts-Name</text></g>' +
        '<script>alert(1)<\\/script></svg>';
    } else {
      el.innerHTML = '<svg viewBox="0 0 100 50" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schema: ' + name + '">' +
        '<circle cx="10" cy="10" r="5" onclick="alert(2)"></circle><text x="5" y="40">Schritt ' + (p.schritt || 0) + '</text></svg>';
    }
  }
  var els = document.querySelectorAll("[data-schema]");
  for (var i = 0; i < els.length; i++) render(els[i]);
})();`;

const TASKS_BODY = `<main>
<h1>Aufgaben</h1>
<div class="aufgabe" data-id="A1" data-typ="hotspot" data-loesung="links" data-kennung="A1" data-titel="Klickprobe">
  <p class="auftrag">Klicke auf links.</p>
  <div class="schema-klein" data-schema="karte" data-param='{"modus":"aufgabe"}'></div>
  <div class="hinweis">Allgemeiner Tipp A1.</div>
  <div class="hinweis" data-wenn="rechts">Das ist rechts.</div>
  <div class="erklaerung">Links ist richtig.</div>
</div>
<div class="aufgabe" data-id="B1" data-typ="wahl" data-kennung="B1" data-titel="Einteilig" data-nach-anim='{"key":"osg","von":0,"bis":20}'>
  <p class="auftrag">Welche Bewegung?</p>
  <div data-schema="bein"></div>
  <div class="teil" data-loesung="de">
    <div class="optionen" data-fest>
      <button class="opt" data-w="pf">Plantarflexion</button>
      <button class="opt" data-w="de">Dorsalextension</button>
    </div>
  </div>
  <div class="hinweis">Allgemein B1.</div>
  <div class="hinweis" data-wenn="pf">Pfeil beachten.</div>
  <div class="erklaerung">Dorsalextension. <figure class="atm-bild"><img src="bild.png" alt="x"></figure></div>
</div>
<div class="aufgabe" data-id="C1" data-typ="wahl" data-kennung="C1" data-titel="Zweiteilig" data-werkstatt>
  <p class="auftrag">Zwei Bilder.</p>
  <div class="teil" data-loesung="b">
    <p class="teilfrage">1. Welches Bild?</p>
    <div class="optionen" data-fest>
      <button class="opt bild" data-w="a"><div data-schema="bein"></div>Bild A</button>
      <button class="opt bild" data-w="b"><div data-schema="bein"></div>Bild B</button>
    </div>
  </div>
  <div class="teil" data-loesung="x">
    <p class="teilfrage">2. Welcher Muskel?</p>
    <div class="optionen">
      <button class="opt" data-w="x">Muskel X</button>
      <button class="opt" data-w="y">Muskel Y</button>
    </div>
  </div>
  <div class="hinweis">Allgemein C1.</div>
  <div class="hinweis" data-wenn-teil="1">Tipp zu Teil 2.</div>
  <div class="hinweis" data-wenn-teil="0">Deine Wahl in Teil 2 stimmt schon.</div>
  <div class="erklaerung">Bild B und Muskel X.</div>
</div>
<div class="aufgabe" data-id="D1" data-typ="zuordnen" data-kennung="D1" data-titel="Zuordnen">
  <p class="auftrag">Ordne zu.</p>
  <div class="karten">
    <button class="karte" data-ziel="osg">Dorsalextension</button>
    <button class="karte" data-ziel="osg">Plantarflexion</button>
    <button class="karte" data-ziel="knie" data-k="kn">Knieflexion</button>
  </div>
  <div class="ziele">
    <div class="ziel" data-ziel="knie"><span class="ziel-name">Kniegelenk</span></div>
    <div class="ziel" data-ziel="osg"><span class="ziel-name">OSG</span></div>
  </div>
  <div class="hinweis">Allgemein D1.</div>
  <div class="hinweis" data-wenn="kn">Knie-Tipp.</div>
  <div class="erklaerung">OSG und Knie.</div>
</div>
<div class="aufgabe" data-id="E1" data-typ="zuordnen" data-kennung="E1" data-titel="Eine Karte">
  <p class="auftrag">Wohin gehört die Karte?</p>
  <div class="karten"><button class="karte" data-ziel="b2">M. fibularis tertius</button></div>
  <div class="ziele">
    <div class="ziel" data-ziel="b1"><span class="ziel-name">Bereich 1</span></div>
    <div class="ziel" data-ziel="b2"><span class="ziel-name">Bereich 2</span></div>
  </div>
  <div class="hinweis">Nicht vom Namen täuschen lassen.</div>
  <div class="erklaerung">Bereich 2.</div>
</div>
</main>
<script src="schema.js"></script>`;

/** Wie importAndConfirm(), liest aber vorher den Text der Import-Vorschau mit. */
async function importCapturingPreview(zip) {
  const done = Importer.importZipFile(zip);
  for (let i = 0; i < 1500 && !document.querySelector(".confirm-ok"); i++) {
    await new Promise(r => setTimeout(r, 5));
  }
  const previewText = document.querySelector(".confirm-overlay")?.textContent || "";
  document.querySelector(".confirm-ok").click();
  await done;
  await new Promise(r => setTimeout(r, 20));
  return { course: State.getCourse(), previewText };
}

test("Lernpfad-Aufgaben werden zu echten Fragen mit Tipps statt zu sichtbarem Loesungstext", async () => {
  const zip = await buildTestZip(
    [{ title: "Aufgaben", body: TASKS_BODY }, { title: "Kapitel B", body: "<p>Inhalt B</p>" }],
    "aufgaben.zip", { "schema.js": SCHEMA_JS });
  const { course, previewText } = await importCapturingPreview(zip);
  const blocks = course.chapters[0].blocks;
  const ofType = type => blocks.filter(b => b.type === type);
  const quizzes = ofType("quiz");

  // Bildklick: Zeichnung aus dem Skript, Klickflaechen aus deren Geometrie
  const spot = ofType("hotspot")[0];
  assert.ok(spot, "die Bildklick-Aufgabe haette ein Hotspot-Block werden muessen");
  assert.strictEqual(spot.question, "Klicke auf links.");
  assert.strictEqual(spot.correct, "links");
  assert.deepStrictEqual(spot.hotspots.map(h => [h.id, h.x, h.y]), [["links", 25, 50], ["rechts", 75, 25]]);
  assert.strictEqual(spot.hotspots[1].hint, "Das ist rechts.");
  assert.strictEqual(spot.hint, "Allgemeiner Tipp A1.");
  assert.strictEqual(spot.explanation, "Links ist richtig.");
  const { getAssetBlob, assetIdFromRef } = await import("../storage/assets.js");
  const svg = await (await getAssetBlob(assetIdFromRef(spot.src))).text();
  assert.ok(!svg.includes("Links-Name") && !svg.includes("Rechts-Name"),
    "die Beschriftung der Klickflaechen verriete die Loesung");
  assert.ok(!/<script|alert\(/i.test(svg), "Skript aus der Quelle darf nicht ins Bild");

  // Auswahl, einteilig
  const b1 = quizzes.find(q => q.question.includes("Welche Bewegung?"));
  assert.deepStrictEqual(b1.options, ["Plantarflexion", "Dorsalextension"]);
  assert.strictEqual(b1.correct, 1);
  assert.strictEqual(b1.hint, "Allgemein B1.");
  assert.deepStrictEqual(b1.optionHints, ["Pfeil beachten."]);
  assert.strictEqual(b1.shuffle, false, "data-fest: die Reihenfolge ist gewollt");
  assert.strictEqual(b1.explanation, "Dorsalextension.");

  // Auswahl, zweiteilig: je Teil eine Frage, Erklaerung erst am Ende
  const c1a = quizzes.find(q => q.question === "1. Welches Bild?");
  const c1b = quizzes.find(q => q.question === "2. Welcher Muskel?");
  assert.deepStrictEqual(c1a.options, ["Bild A", "Bild B"]);
  assert.strictEqual(c1a.correct, 1);
  assert.strictEqual(c1a.hint, "Allgemein C1.");
  assert.strictEqual(c1a.explanation, "", "die gemeinsame Erklaerung verriete Teil 2 schon nach Teil 1");
  assert.strictEqual(c1b.hint, "Tipp zu Teil 2.");
  assert.strictEqual(c1b.shuffle, true);
  assert.strictEqual(c1b.explanation, "Bild B und Muskel X.");
  const captionsBefore = blocks.slice(0, blocks.indexOf(c1a)).filter(b => b.type === "image").map(b => b.caption);
  assert.ok(captionsBefore.includes("Bild A") && captionsBefore.includes("Bild B"),
    "die Bilder der Antwortoptionen stehen vor der Frage");

  // Zuordnen: mehrere Karten -> Zuordnung, eine Karte -> Auswahl
  assert.deepStrictEqual(ofType("zuordnung")[0].pairs, [
    { left: "Dorsalextension", right: "OSG" },
    { left: "Plantarflexion", right: "OSG" },
    { left: "Knieflexion", right: "Kniegelenk" },
  ]);
  assert.deepStrictEqual(ofType("zuordnung")[0].pairHints, ["", "", "Knie-Tipp."]);
  const e1 = quizzes.find(q => q.question.includes("M. fibularis tertius"));
  assert.deepStrictEqual(e1.options, ["Bereich 1", "Bereich 2"]);
  assert.strictEqual(e1.correct, 1);

  // Nichts davon darf als sichtbarer Text vor der Antwort stehen
  const visible = JSON.stringify(ofType("text").concat(ofType("info")));
  assert.ok(!/Allgemein|Links ist richtig|Bild B und Muskel X/.test(visible),
    "Tipps und Erklaerungen gehoeren in die Frage, nicht in den Fliesstext");
  assert.ok(ofType("heading").some(h => h.content === "A1 – Klickprobe"));

  // Was nicht uebernommen werden kann, steht im Bericht
  assert.match(previewText, /Aufgabe B1: Abbildung in der Erklärung/);
  assert.match(previewText, /Bewegung bzw\. Hervorhebung/);
  assert.match(previewText, /Wertung der Quelle übernommen/);
  // C1 traegt data-werkstatt: seine Teile zaehlen, alle uebrigen Aufgaben sind Uebung
  assert.deepStrictEqual([c1a.scoring, c1b.scoring], ["graded", "graded"]);
  assert.deepStrictEqual([spot.scoring, b1.scoring, e1.scoring], ["practice", "practice", "practice"]);
});

test("Zeichnungen und Bildrahmen: Skript-SVG als Bild mit Quellenangabe, Gelenkkarte als Bild plus Infokaesten", async () => {
  const body = `<main>
    <p class="kap-meta">Kapitel 1 · ca. 8 Minuten</p>
    <figure class="atm-bild">
      <div data-schema="querschnitt" data-param='{"modus":"info"}'></div>
      <div class="atm-bild-titel">Schema: vier Gruppen</div>
      <div class="atm-bild-quelle">Eigene Schemazeichnung</div>
    </figure>
    <div class="infokarte atm-bild">
      <div class="schema-klein" data-schema="karte" data-param='{"modus":"info"}'></div>
      <div class="infoknoepfe"><button type="button" data-hs="links">Links</button></div>
      <div class="info-panel" data-hs="links"><h4>Linker Bereich</h4><p>Erklärung links.</p></div>
      <div class="info-panel" data-hs="rechts"><h4>Rechter Bereich</h4><p>Erklärung rechts.</p></div>
    </div>
    <div class="atm-bild" style="text-align:left"><h4>M. tibialis anterior</h4><ul><li>ventrale Gruppe</li></ul></div>
    <div class="atm-achtung"><h4>Zwei Stolpersteine</h4><ul><li>Fibularis tertius</li></ul></div>
    <details class="atm-mehr"><summary>Begriffe zum Nachschlagen</summary>
      <table class="atm-tabelle"><tr><th>Begriff</th><th>Bedeutung</th></tr><tr><td>OSG</td><td>oberes Sprunggelenk</td></tr></table>
    </details>
  </main><script src="schema.js"></script>`;
  const zip = await buildTestZip(
    [{ title: "Bilder", body }, { title: "Kapitel B", body: "<p>Inhalt B</p>" }],
    "bilder.zip", { "schema.js": SCHEMA_JS });
  const course = await importAndConfirm(zip);
  const blocks = course.chapters[0].blocks;
  const flat = JSON.stringify(blocks);

  const images = blocks.filter(b => b.type === "image");
  assert.strictEqual(images.length, 2, "Schema im Bildrahmen und die Gelenkkarte");
  assert.strictEqual(images[0].caption, "Schema: vier Gruppen – Eigene Schemazeichnung");
  assert.strictEqual(images[0].alt, "Schema: querschnitt");
  assert.ok(images.every(img => img.src.startsWith("asset:")));

  const { getAssetBlob, assetIdFromRef } = await import("../storage/assets.js");
  const karte  = await (await getAssetBlob(assetIdFromRef(images[1].src))).text();
  const schema = await (await getAssetBlob(assetIdFromRef(images[0].src))).text();
  assert.ok(karte.includes("Links-Name"), "ausserhalb einer Aufgabe bleiben die Beschriftungen sichtbar");
  assert.ok(!/<script|onclick|alert\(/i.test(karte + schema), "Skript und Event-Attribute duerfen nicht ins Bild");

  assert.deepStrictEqual(blocks.filter(b => b.type === "info").map(b => b.title),
    ["Linker Bereich", "Rechter Bereich", "Zwei Stolpersteine"]);
  assert.ok(!flat.includes("ca. 8 Minuten"), "die Kapitel-Metazeile erzeugt der Player selbst");
  assert.ok(flat.includes("ventrale Gruppe"), "ein Bildrahmen mit Ueberschrift und Liste ist Inhalt, kein leerer Platzhalter");
  assert.ok(blocks.some(b => b.type === "heading" && b.content === "Begriffe zum Nachschlagen"));
  assert.ok(blocks.some(b => b.type === "table"), "die Tabelle in der Aufklappbox bleibt eine Tabelle");
});

test("Rundlauf: Tipps und Mischen ueberstehen Export und erneuten Import", async () => {
  const { blockToHTML } = await import("../exporter/block-to-html.js");
  const body = [
    blockToHTML({ id: "q1", type: "quiz", question: "Frage?", options: ["A", "B", "C"], correct: 0,
      hint: "Allgemeiner Tipp.", optionHints: ["", "Tipp zu B."], shuffle: true }),
    blockToHTML({ id: "z1", type: "zuordnung", pairs: [{ left: "L1", right: "R" }, { left: "L2", right: "R" }],
      hint: "Zuordnungs-Tipp.", pairHints: ["", "Zeile 2."] }),
    blockToHTML({ id: "h1", type: "hotspot", question: "Wo?", src: "https://example.org/a.png", correct: "p1",
      hotspots: [{ id: "p1", x: 10, y: 20, r: 16, label: "" },
                 { id: "p2", x: 30, y: 40, r: 16, label: "", hint: "Falscher Punkt." }] }),
  ].join("\n");
  const zip = await buildTestZip([{ title: "Test", body }, { title: "Kapitel B", body: "<p>Inhalt B</p>" }]);
  const course = await importAndConfirm(zip);
  const [quiz, match, spot] = ["quiz", "zuordnung", "hotspot"]
    .map(type => course.chapters[0].blocks.find(b => b.type === type));

  assert.strictEqual(quiz.hint, "Allgemeiner Tipp.");
  assert.deepStrictEqual(quiz.optionHints, ["", "Tipp zu B."]);
  assert.strictEqual(quiz.shuffle, true);
  assert.deepStrictEqual(quiz.options, ["A", "B", "C"], "versteckte Tipps duerfen nicht als Antworten mitgelesen werden");
  assert.strictEqual(match.hint, "Zuordnungs-Tipp.");
  assert.deepStrictEqual(match.pairHints, ["", "Zeile 2."]);
  assert.strictEqual(spot.hotspots.find(h => h.id === "p2").hint, "Falscher Punkt.");
  assert.strictEqual(spot.hotspots.find(h => h.id === "p1").hint, undefined);
});

test("Bugfund: der eigene Ein-Seiten-Export kommt beim Wiedereinlesen mit allen Kapiteln an", async () => {
  const { buildPlayerHTML } = await import("../exporter/exporter.js");
  const { createCourse, addChapter } = await import("../core/course.js");
  const { createChapter } = await import("../core/chapter.js");
  const { createBlock } = await import("../core/block-types.js");
  const source = createCourse("Rundlauf");
  ["Erstes", "Zweites", "Drittes"].forEach((title, i) => {
    const chapter = createChapter(title, i);
    const text = createBlock("text");
    text.content = `Inhalt ${title}`;
    chapter.blocks = [text];
    addChapter(source, chapter);
  });
  const zip = await buildTestZip([{ title: "Rundlauf", html: buildPlayerHTML(source) }]);
  const course = await importAndConfirm(zip);

  assert.deepStrictEqual(course.chapters.map(c => c.title), ["Erstes", "Zweites", "Drittes"],
    "vorher kam nur das erste Kapitel an - die uebrigen stehen im Export als <article hidden>");
  assert.ok(course.chapters[2].blocks.some(b => b.type === "text" && b.content.includes("Inhalt Drittes")));
});

test("Ein per Knopf eingeblendeter Bereich wandert hinter die Kapitel", async () => {
  const html = `<!doctype html><html><body>
    <header><button aria-controls="uebersicht">Meine Übersicht</button><button aria-controls="menue">Menü</button></header>
    <main>
      <section id="uebersicht" hidden><h2>Meine Übersicht</h2><p>Zusammenfassung</p></section>
      <section class="kapitel"><h1>Einstieg</h1><p>Start</p></section>
      <section class="kapitel"><h1>Kapitel Eins</h1><p>Eins</p></section>
    </main></body></html>`;
  const course = await importAndConfirm(await buildTestZip([{ title: "Paket", html }]));

  assert.deepStrictEqual(course.chapters.map(c => c.title), ["Einstieg", "Kapitel Eins", "Meine Übersicht"]);
  assert.ok(!JSON.stringify(course.chapters[0].blocks).includes("Zusammenfassung"),
    "der Bereich darf nicht zusaetzlich in der Einleitung des ersten Kapitels landen");
});

test("Bugfund: eine eigene Ueberschrift im Lernziel-Kasten bleibt erhalten, ein wiederholtes Label nicht", async () => {
  const body = `<div class="atm-lernziele"><h3>Am Ende kannst du …</h3><ul><li>Gelenke zuordnen,</li></ul></div>
    <div class="atm-lernziele"><h3>Ziel dieses Kapitels</h3><ul><li>Gruppen erkennen.</li></ul></div>`;
  const course = await importAndConfirm(await buildTestZip([
    { title: "Ziele", body },
    { title: "Kapitel B", body: "<p>Inhalt B</p>" },
  ]));
  const [eigen, generisch] = course.chapters[0].blocks.filter(b => b.type === "lernziele");

  assert.match(eigen.content, /^<p><strong>Am Ende kannst du …<\/strong><\/p>/,
    "ohne die Ueberschrift haengt die Liste darunter grammatisch in der Luft");
  assert.ok(!generisch.content.includes("Ziel dieses Kapitels"),
    "eine Ueberschrift, die nur das feste Export-Label wiederholt, entfaellt weiterhin");
});

// ── Schritt 14c: Wertung und Lernrueckmeldung ──────────────────────────────
// Wie in anatomie_unterschenkel_SCORM.zip: Punkte nur fuer die
// Abschlusswerkstatt, data-pflicht="0" freiwillig, alles andere Uebung. Die
// Namen der Lernbereiche stehen nur im Paketskript.

const SCORING_BODY = `<main>
<h1>Werkstatt</h1>
<div class="aufgabe" data-id="E0" data-typ="wahl" data-bereich="" data-pflicht="0" data-kennung="Einstieg" data-titel="Aufwaermen">
  <p class="auftrag">Aufwärmfrage?</p>
  <div class="teil" data-loesung="a"><div class="optionen"><button class="opt" data-w="a">Ja</button><button class="opt" data-w="b">Nein</button></div></div>
</div>
<div class="aufgabe" data-id="A1" data-typ="wahl" data-bereich="g" data-kennung="A1" data-titel="Uebung">
  <p class="auftrag">Übungsfrage?</p>
  <div class="teil" data-loesung="a"><div class="optionen"><button class="opt" data-w="a">Ja</button><button class="opt" data-w="b">Nein</button></div></div>
</div>
<div class="aufgabe" data-id="F1" data-typ="zuordnen" data-bereich="r" data-werkstatt data-kennung="F1" data-titel="Werkstatt">
  <p class="auftrag">Ordne zu.</p>
  <div class="karten"><button class="karte" data-ziel="x">Karte 1</button><button class="karte" data-ziel="y">Karte 2</button></div>
  <div class="ziele"><div class="ziel" data-ziel="x"><span class="ziel-name">X</span></div><div class="ziel" data-ziel="y"><span class="ziel-name">Y</span></div></div>
</div>
<div class="aufgabe" data-id="F2" data-typ="wahl" data-bereich="q" data-werkstatt data-kennung="F2" data-titel="Unbekannter Bereich">
  <p class="auftrag">Werkstattfrage?</p>
  <div class="teil" data-loesung="b"><div class="optionen"><button class="opt" data-w="a">Ja</button><button class="opt" data-w="b">Nein</button></div></div>
</div>
<h2>Deine Lernrückmeldung</h2>
<div id="auswertung"></div>
</main>
<script src="lernpfad.js"></script>`;

const LERNPFAD_JS = `(function () {
  var BEREICHE = { g: "Gelenkgrundlagen", r: "Räumliche Orientierung", f: "Funktionsverständnis" };
})();`;

test("Wertung und Lernbereiche: Werkstatt zaehlt, Uebung ist Pflicht ohne Punkte, freiwillig zaehlt nicht", async () => {
  const zip = await buildTestZip(
    [{ title: "Werkstatt", body: SCORING_BODY }, { title: "Kapitel B", body: "<p>Inhalt B</p>" }],
    "wertung.zip", { "lernpfad.js": LERNPFAD_JS });
  const { course, previewText } = await importCapturingPreview(zip);
  const blocks = course.chapters[0].blocks;
  const byQuestion = text => blocks.find(b => (b.question || "").includes(text));

  assert.strictEqual(byQuestion("Aufwärmfrage").scoring, "optional");
  assert.strictEqual(byQuestion("Aufwärmfrage").area, "");
  assert.strictEqual(byQuestion("Übungsfrage").scoring, "practice");
  assert.strictEqual(byQuestion("Übungsfrage").area, "Gelenkgrundlagen");
  const match = blocks.find(b => b.type === "zuordnung");
  assert.strictEqual(match.scoring, "graded");
  assert.strictEqual(match.area, "Räumliche Orientierung", "der Name steht nur im Paketskript");
  assert.strictEqual(byQuestion("Werkstattfrage").area, "q", "ohne Namen bleibt der Kurzcode statt gar nichts");

  assert.ok(blocks.some(b => b.type === "auswertung"), "der leere Auswertungsplatz wird zur Lernrückmeldung");
  assert.match(previewText, /Wertung der Quelle übernommen/);
  assert.match(previewText, /Lernbereich „q“/);
});

test("Rundlauf: Wertung, Lernbereich und Lernrückmeldung ueberstehen Export und erneuten Import", async () => {
  const { buildPlayerHTML } = await import("../exporter/exporter.js");
  const { createCourse, addChapter } = await import("../core/course.js");
  const { createChapter } = await import("../core/chapter.js");
  const { createBlock } = await import("../core/block-types.js");
  const source = createCourse("Wertung");
  const quiz = (question, scoring, area) =>
    Object.assign(createBlock("quiz"), { question, options: ["A", "B"], correct: 0, scoring, area });
  const first = createChapter("Fragen", 0);
  first.blocks = [quiz("Bewertet?", "graded", "Gelenke & Bänder"), quiz("Übung?", "practice", ""), quiz("Freiwillig?", "optional", "")];
  const second = createChapter("Rückmeldung", 1);
  second.blocks = [Object.assign(createBlock("auswertung"), { content: "<p>Keine Note.</p>" })];
  addChapter(source, first);
  addChapter(source, second);

  const html = buildPlayerHTML(source);
  assert.match(html, /data-questions-total="1"/, "der Punktestand zaehlt nur bewertete Fragen");
  assert.match(html, /<span id="cf-score-val">0<\/span> \/ 1</);

  const course = await importAndConfirm(await buildTestZip([{ title: "Wertung", html }]));
  const questions = course.chapters[0].blocks.filter(b => b.type === "quiz");
  assert.deepStrictEqual(questions.map(q => q.scoring), ["graded", "practice", "optional"]);
  assert.strictEqual(questions[0].area, "Gelenke & Bänder");
  const evalBlock = course.chapters[1].blocks.find(b => b.type === "auswertung");
  assert.ok(evalBlock, "die Lernrückmeldung kommt als eigener Block zurück");
  assert.match(evalBlock.content, /Keine Note/);
});

// ── Schritt 14d: freischaltbare Übersicht ──────────────────────────────────

test("Freischaltbare Uebersicht: Bausteine erscheinen erst nach den Pflichtaufgaben ihres Kapitels", async () => {
  const html = `<!doctype html><html><body>
    <header><button aria-controls="uebersicht-bereich">Meine Übersicht</button></header>
    <main>
      <section id="uebersicht-bereich" hidden>
        <h2>Meine Übersicht</h2>
        <div class="ue-raster">
          <div class="ue-block" data-nach-kap="1">
            <h4>1 · Gelenk</h4>
            <p class="ue-leer">Ergänzt sich nach Kapitel 1 „Gelenkdetektiv“.</p>
            <div class="ue-inhalt"><p><strong>OSG:</strong> Scharnier.</p></div>
          </div>
          <div class="ue-block" data-nach-kap="9"><h4>9 · Fehlt</h4><div class="ue-inhalt"><p>Ohne Kapitel.</p></div></div>
        </div>
      </section>
      <section class="kapitel" data-kap="0" hidden><h1>Einstieg</h1><p>Start</p></section>
      <section class="kapitel" data-kap="1" hidden><h1>Gelenkdetektiv</h1><p>Inhalt</p></section>
    </main></body></html>`;
  const { course, previewText } = await importCapturingPreview(await buildTestZip([{ title: "Paket", html }]));

  assert.deepStrictEqual(course.chapters.map(c => c.title), ["Einstieg", "Gelenkdetektiv", "Meine Übersicht"]);
  const blocks = course.chapters[2].blocks;
  const gelenk = blocks.find(b => b.type === "text" && b.content.includes("Scharnier"));
  assert.strictEqual(gelenk.unlockAfter, course.chapters[1].id, "Kapitelnummer 1 wird zur Kapitel-ID von „Gelenkdetektiv“");
  assert.strictEqual(blocks.find(b => b.type === "heading" && b.content.includes("Gelenk")).unlockAfter, undefined,
    "die Überschrift des Bausteins bleibt sichtbar");
  assert.ok(!JSON.stringify(blocks).includes("Ergänzt sich"), "den Platzhaltertext erzeugt der Player selbst");
  assert.strictEqual(blocks.find(b => (b.content || "").includes("Ohne Kapitel")).unlockAfter, undefined,
    "ein Verweis ins Leere sperrt nichts");
  assert.match(previewText, /Freischaltbare Übersicht übernommen/);
  assert.match(previewText, /Kapitel „9“/);
});

test("Rundlauf: Freischaltung und Kapitelstand ueberstehen Export und erneuten Import", async () => {
  const { buildPlayerHTML } = await import("../exporter/exporter.js");
  const { createCourse, addChapter } = await import("../core/course.js");
  const { createChapter } = await import("../core/chapter.js");
  const { createBlock } = await import("../core/block-types.js");
  const source = createCourse("Freischaltung");
  const first = createChapter("Gelenke", 0);
  first.blocks = [Object.assign(createBlock("quiz"), { question: "Frage?", options: ["A", "B"], correct: 0 })];
  const second = createChapter("Übersicht", 1);
  second.blocks = [
    Object.assign(createBlock("heading"), { content: "1 · Gelenk" }),
    Object.assign(createBlock("text"), { content: "<p>Baustein</p>", unlockAfter: first.id }),
  ];
  addChapter(source, first);
  addChapter(source, second);

  const html = buildPlayerHTML(source);
  assert.match(html, /class="sb-lock" data-unlock-after="/);
  assert.match(html, /class="sb-unlock-hint"/);
  assert.match(html, /class="cf-toc-tasks"/);

  const course = await importAndConfirm(await buildTestZip([{ title: "Freischaltung", html }]));
  const text = course.chapters[1].blocks.find(b => b.type === "text");
  assert.ok(text, "der gesperrte Block kommt als normaler Block zurück");
  assert.strictEqual(text.unlockAfter, course.chapters[0].id, "der Verweis zeigt auf das neu angelegte erste Kapitel");
  assert.ok(!JSON.stringify(course).includes("freigeschaltet"), "Hinweis und Verweis erzeugt der Player neu");
});

// ── Schritt 14e: Merksatz zur Aufgabe ──────────────────────────────────────

test("Merksatz: data-merke der Quelle wird zum Verweis auf den Merkkasten", async () => {
  const body = `<main>
    <h1>Muskelgruppen</h1>
    <div class="atm-merke" data-merke-id="k2">Zuerst die Gruppe finden, dann den Muskel.</div>
    <div class="aufgabe" data-id="F1" data-typ="wahl" data-kennung="F1" data-titel="Gruppe" data-merke="k2">
      <p class="auftrag">Welche Gruppe?</p>
      <div class="teil" data-loesung="ex">
        <div class="optionen" data-fest>
          <button class="opt" data-w="ex">Extensoren</button>
          <button class="opt" data-w="fl">Flexoren</button>
        </div>
      </div>
    </div>
    <div class="aufgabe" data-id="F2" data-typ="wahl" data-kennung="F2" data-titel="Ohne" data-merke="k_fehlt">
      <p class="auftrag">Und hier?</p>
      <div class="teil" data-loesung="ja">
        <div class="optionen" data-fest>
          <button class="opt" data-w="ja">Ja</button>
          <button class="opt" data-w="nein">Nein</button>
        </div>
      </div>
    </div>
  </main>`;
  const { course, previewText } = await importCapturingPreview(await buildTestZip([{ title: "Merksatz", body }]));
  const blocks = course.chapters.flatMap(c => c.blocks);
  const merke = blocks.find(b => b.type === "merke");
  const mitMerksatz = blocks.find(b => b.type === "quiz" && b.question.includes("Welche Gruppe"));
  const ohne = blocks.find(b => b.type === "quiz" && b.question.includes("Und hier"));

  assert.strictEqual(mitMerksatz.recallRef, merke.id, "der Verweis zeigt auf den neu angelegten Merkkasten");
  assert.strictEqual(ohne.recallRef, "", "ein Verweis ins Leere wird entfernt statt tot mitgeschleppt");
  assert.ok(!JSON.stringify(course).includes("recallCode"), "die Kennung der Quelle bleibt nicht im Kurs stehen");
  assert.match(previewText, /Merksatz zu 1 Aufgabe/);
  assert.match(previewText, /Merksatz „k_fehlt“/);
});

test("Rundlauf: der Merksatz-Verweis uebersteht Export und erneuten Import", async () => {
  const { buildPlayerHTML } = await import("../exporter/exporter.js");
  const { createCourse, addChapter } = await import("../core/course.js");
  const { createChapter } = await import("../core/chapter.js");
  const { createBlock } = await import("../core/block-types.js");
  const source = createCourse("Merksatz");
  const chapter = createChapter("Muskeln", 0);
  const merke = Object.assign(createBlock("merke"), { content: "<p>Zuerst die Gruppe.</p>" });
  chapter.blocks = [merke, Object.assign(createBlock("quiz"),
    { question: "Welche Gruppe?", options: ["Extensoren", "Flexoren"], correct: 0, recallRef: merke.id })];
  addChapter(source, chapter);

  const html = buildPlayerHTML(source);
  assert.match(html, /class="atm-merke" data-id="/, "der Kasten ist im Paket als Sprungziel ansprechbar");
  assert.match(html, /data-recall="/, "die Frage traegt den Verweis");

  const course = await importAndConfirm(await buildTestZip([{ title: "Merksatz", html }]));
  const back = course.chapters.flatMap(c => c.blocks);
  const kasten = back.find(b => b.type === "merke");
  const frage = back.find(b => b.type === "quiz");
  assert.strictEqual(frage.recallRef, kasten.id, "der Verweis zeigt auf den neu angelegten Kasten");
  assert.ok(!JSON.stringify(course).includes("recallCode"));
});
