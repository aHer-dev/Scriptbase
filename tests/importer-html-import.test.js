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
