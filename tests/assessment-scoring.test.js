/**
 * tests/assessment-scoring.test.js – Regressionstests F06/F07/F08 (behoben in Schritt 08)
 * ================================================================================================
 * exporter/scorm-runtime.js liefert keinen Code, der sich normal importieren
 * und aufrufen laesst - buildScormRuntime() gibt einen JS-String zurueck, der
 * erst im exportierten Kurs im Lerner-Browser laeuft (window.SB.track() etc.).
 * tests/helpers/scorm-sandbox.js fuehrt diesen String in einer node:vm-Sandbox
 * mit einer protokollierenden SCORM-1.2-API-Attrappe aus, damit sich das
 * tatsaechliche Verhalten hier reproduzieren laesst - siehe die konkreten
 * Reproduktionsschritte in AGENT_UMSETZUNGSAUFTRAG.md.
 *
 * Diese Tests waren in Schritt 01 als `todo` markiert (reproduzierten die
 * Bugs bewusst) und pruefen jetzt den Fix aus Schritt 08. Siehe auch
 * tests/player-assessment.test.js, tests/scorm-adapter.test.js,
 * tests/scorm-resume-codec.test.js für die direkten Unit-Tests der
 * gespiegelten ES-Module.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { buildScormRuntime } from "../exporter/scorm-runtime.js";
import { makeMockAPI, runScormRuntime } from "./helpers/scorm-sandbox.js";

test(
  "F06a: eine richtige Antwort von zehn Fragen ergibt hoechstens 10% vorlaeufige Punktzahl, nicht 100%",
  () => {
    const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 80 }, { totalQuestions: 10 });
    const api = makeMockAPI();
    const { window } = runScormRuntime(runtimeCode, api);

    window.SB.track("q1", "choice", "0", true); // 1 von zehn Fragen, richtig

    const raw = Number(api.data["cmi.core.score.raw"]);
    assert.strictEqual(raw, 10);
  }
);

test(
  "F06b: eine bestandene Pruefung (\"passed\") wird NICHT anschliessend mit \"completed\" ueberschrieben",
  () => {
    const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 50 }, { totalQuestions: 1 });
    const api = makeMockAPI();
    const { window } = runScormRuntime(runtimeCode, api);

    window.SB.track("q1", "choice", "0", true); // einzige Frage, richtig, 100% >= 50%

    assert.strictEqual(api.data["cmi.core.lesson_status"], "passed");
  }
);

test("F06-Umfeld: eine nicht bestandene, aber vollstaendig abgegebene Pruefung wird 'failed'", () => {
  const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 80 }, { totalQuestions: 2 });
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);

  window.SB.track("q1", "choice", "0", true);
  window.SB.track("q2", "choice", "0", false); // 50% < 80%

  assert.strictEqual(api.data["cmi.core.lesson_status"], "failed");
});

test("F06-Umfeld: vor vollstaendiger Abgabe wird kein passed/failed gemeldet", () => {
  const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 50 }, { totalQuestions: 3 });
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);

  window.SB.track("q1", "choice", "0", true);
  window.SB.track("q2", "choice", "0", true); // erst 2 von 3 - noch nicht komplett

  assert.notStrictEqual(api.data["cmi.core.lesson_status"], "passed");
  assert.notStrictEqual(api.data["cmi.core.lesson_status"], "failed");
});

test(
  "F07: neue Interaktionen setzen bei Wiederaufnahme den vorhandenen cmi.interactions._count fort",
  () => {
    const runtimeCode = buildScormRuntime({}, { totalQuestions: 10 });
    const api = makeMockAPI();
    api.data["cmi.interactions._count"] = "5"; // vorherige Sitzung meldete schon 5 Interaktionen
    const { window } = runScormRuntime(runtimeCode, api);

    window.SB.track("q6", "choice", "0", true);

    assert.strictEqual(api.data["cmi.interactions.5.id"], "q6",
      "naechster Eintrag sollte bei Index 5 fortsetzen, nicht bei 0 ueberschreiben");
    assert.strictEqual(api.data["cmi.interactions.0.id"], undefined,
      "Index 0 darf nicht erneut ueberschrieben werden");
  }
);

test(
  "F08: fehlgeschlagene LMSInitialize wird nicht ignoriert - keine weiteren Schreibversuche",
  () => {
    const runtimeCode = buildScormRuntime({ completionTrigger: "on_page_load" }, { totalQuestions: 0 });
    const api = makeMockAPI({ initReturns: "false" });
    const { window } = runScormRuntime(runtimeCode, api);

    const wroteAnything = api.calls.some(c => c[0] === "LMSSetValue" || c[0] === "LMSCommit");
    assert.strictEqual(wroteAnything, false,
      "nach fehlgeschlagener LMSInitialize() darf kein weiterer Wert gesetzt/committet werden");

    // window.SB muss trotzdem existieren (Quiz-Runtime ruft es bedingungslos
    // auf) und darf beim Aufruf nicht selbst crashen.
    assert.doesNotThrow(() => window.SB.track("q1", "choice", "0", true));
    assert.strictEqual(api.calls.some(c => c[0] === "LMSSetValue"), false);
  }
);

test("Wiederaufnahme: cmi.suspend_data mit vorherigen Antworten wird gelesen und fortgesetzt", () => {
  const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 50 }, { totalQuestions: 2 });
  const api = makeMockAPI();
  api.data["cmi.suspend_data"] = "v1|chapter_alt|q1:1|";
  api.data["cmi.core.entry"] = "resume";
  const { window } = runScormRuntime(runtimeCode, api);

  assert.strictEqual(window.SB.getBookmarkedChapterId(), "chapter_alt");

  // Die zweite (und letzte) Frage jetzt live beantworten - der Score muss
  // die WIEDERHERGESTELLTE erste Antwort mitzaehlen, nicht bei 0 neu beginnen.
  window.SB.track("q2", "choice", "0", true);
  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 100);
  assert.strictEqual(api.data["cmi.core.lesson_status"], "passed");
});

test("Neuer Versuch (cmi.core.entry = 'ab-initio') uebernimmt keine alten Antworten", () => {
  const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 50 }, { totalQuestions: 2 });
  const api = makeMockAPI();
  api.data["cmi.suspend_data"] = "v1|chapter_alt|q1:1,q2:1|"; // altes Ergebnis: 100%
  api.data["cmi.core.entry"] = "ab-initio";
  api.data["cmi.core.lesson_status"] = "passed"; // Moodle setzt dies bei einem neuen Versuch idR selbst zurueck; hier bewusst stehen gelassen, um zu zeigen, dass unsere Seite nichts daraus uebernimmt
  const { window } = runScormRuntime(runtimeCode, api);

  assert.strictEqual(window.SB.getBookmarkedChapterId(), null, "kein altes Lesezeichen bei neuem Versuch");

  window.SB.track("q1", "choice", "0", false); // im neuen Versuch diesmal falsch
  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 0, "keine Uebernahme der alten Antworten in die neue Bewertung");
});

test("Review-/Browse-Modus: es wird nichts geschrieben, auch nicht bei einer Antwort", () => {
  const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 50 }, { totalQuestions: 1 });
  const api = makeMockAPI();
  api.data["cmi.core.lesson_mode"] = "review";
  const before = api.calls.length;
  const { window } = runScormRuntime(runtimeCode, api);
  window.SB.track("q1", "choice", "0", true);

  const setValueCalls = api.calls.slice(before).filter(c => c[0] === "LMSSetValue");
  assert.strictEqual(setValueCalls.length, 0, "Review-Modus darf keine Werte schreiben");
});

test("Regelmaessige Checkpoints: cmi.suspend_data wird auch ohne Beenden periodisch aktualisiert", () => {
  const runtimeCode = buildScormRuntime({}, { totalQuestions: 1 });
  const api = makeMockAPI();
  const { window, triggerInterval } = runScormRuntime(runtimeCode, api);
  window.SB.track("q1", "choice", "0", true);
  const afterTrack = api.data["cmi.suspend_data"];

  window.SB.bookmarkChapter("chapter_neu"); // simuliert einen Kapitelwechsel ohne neue Antwort
  triggerInterval(); // ein Checkpoint-Intervall vergeht

  assert.ok(api.data["cmi.suspend_data"].includes("chapter_neu"));
  assert.notStrictEqual(api.data["cmi.suspend_data"], afterTrack);
});

test("Einmaliges Beenden: mehrere unload/pagehide-Ereignisse rufen LMSFinish nur einmal auf", () => {
  const runtimeCode = buildScormRuntime({}, { totalQuestions: 0 });
  const api = makeMockAPI();
  const { finish } = runScormRuntime(runtimeCode, api);
  // finish() loest bereits BEIDE registrierten Listener aus (unload UND
  // pagehide, siehe tests/helpers/scorm-sandbox.js) - ein zweiter Aufruf
  // haertet zusaetzlich gegen z.B. eine erneute Navigation ab.
  finish();
  finish();
  const finishCalls = api.calls.filter(c => c[0] === "LMSFinish");
  assert.strictEqual(finishCalls.length, 1);
});

// ── Bugfund (kritisch, Gesamtpruefung nach Schritt 12): verwaiste Antworten ──
// aus einem FRUEHEREN Export duerfen nicht in die Bewertung des AKTUELLEN
// Kurses einfliessen. Ohne questionIds-Filterung (siehe Datei-Kommentar in
// exporter/scorm-runtime.js) zaehlte summarize() blind ALLE Eintraege aus
// answers/suspend_data mit - unabhaengig davon, ob die Frage im aktuellen
// Kurs ueberhaupt noch existiert.

test("Bugfund: alte Antworten zu inzwischen entfernten Fragen ergeben KEIN Ergebnis ueber 100%", () => {
  // Kurs wurde von 10 auf 2 Fragen gekuerzt, aber unter derselben course.id
  // erneut hochgeladen - Moodle liefert das ALTE suspend_data des Lerners.
  const oldAnswers = Array.from({ length: 10 }, (_, i) => `q_alt_${i}:1`).join(",");
  const runtimeCode = buildScormRuntime(
    { completionTrigger: "on_quiz_pass", passingScore: 50 },
    { totalQuestions: 2, questionIds: ["q_neu_0", "q_neu_1"] }
  );
  const api = makeMockAPI();
  api.data["cmi.core.entry"] = "resume";
  api.data["cmi.suspend_data"] = `v1||${oldAnswers}|`;
  runScormRuntime(runtimeCode, api);

  const raw = Number(api.data["cmi.core.score.raw"]);
  assert.ok(raw === undefined || Number.isNaN(raw) || raw <= 100,
    `score.raw darf nie ueber 100% liegen, war aber ${api.data["cmi.core.score.raw"]}`);
  assert.notStrictEqual(api.data["cmi.core.lesson_status"], "completed",
    "ohne jede aktuelle Antwort darf der Kurs nicht als abgeschlossen gelten");
});

test("Bugfund: werden ALLE Fragen entfernt, liefert score.raw kein Infinity", () => {
  const runtimeCode = buildScormRuntime(
    { completionTrigger: "on_quiz_pass", passingScore: 50 },
    { totalQuestions: 0, questionIds: [] }
  );
  const api = makeMockAPI();
  api.data["cmi.core.entry"] = "resume";
  api.data["cmi.suspend_data"] = "v1||q_alt_0:1,q_alt_1:1,q_alt_2:1|";
  runScormRuntime(runtimeCode, api);

  assert.notStrictEqual(api.data["cmi.core.score.raw"], "Infinity");
  assert.notStrictEqual(api.data["cmi.core.score.raw"], "NaN");
});

test("Bugfund-Gegenprobe: gueltige Antworten (bekannte questionIds) werden weiterhin korrekt gezaehlt", () => {
  const runtimeCode = buildScormRuntime(
    { completionTrigger: "on_quiz_pass", passingScore: 50 },
    { totalQuestions: 2, questionIds: ["q1", "q2"] }
  );
  const api = makeMockAPI();
  api.data["cmi.core.entry"] = "resume";
  api.data["cmi.suspend_data"] = "v1||q1:1|";
  const { window } = runScormRuntime(runtimeCode, api);

  window.SB.track("q2", "choice", "0", true);
  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 100);
  assert.strictEqual(api.data["cmi.core.lesson_status"], "passed");
});

test("Rueckwaertskompatibel: ohne questionIds (aeltere Aufrufer) bleibt das bisherige, ungefilterte Verhalten erhalten", () => {
  const runtimeCode = buildScormRuntime({ completionTrigger: "on_quiz_pass", passingScore: 50 }, { totalQuestions: 1 });
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);
  window.SB.track("irgendeine_id", "choice", "0", true);
  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 100);
});

test("Bugfund: findAPI() ueberlebt eine zirkulaere window.opener-Referenz ohne Absturz", () => {
  // Zwei Popups, die sich gegenseitig als opener referenzieren, keine der
  // beiden hat eine SCORM-API - vorher: unbegrenzte Rekursion -> RangeError,
  // window.SB blieb komplett undefiniert (auch der Standalone-Fallback griff nicht).
  const runtimeCode = buildScormRuntime({}, { totalQuestions: 0 });
  const noop = () => {};
  const winA = { location: { pathname: "/a" }, console, setTimeout: noop, setInterval: noop };
  const winB = { location: { pathname: "/b" }, console, setTimeout: noop, setInterval: noop };
  winA.window = winA; winA.parent = winA; winA.opener = winB;
  winB.window = winB; winB.parent = winB; winB.opener = winA;
  // addEventListener("load", fn) muss fn sofort ausloesen (wie tests/helpers/
  // scorm-sandbox.js es fuer den Regelfall tut), sonst laeuft init() nie.
  winA.addEventListener = (type, fn) => { if (type === "load") fn(); };
  const ctx = vm.createContext(winA);
  assert.doesNotThrow(() => vm.runInContext(runtimeCode, ctx, { filename: "scorm-runtime.js" }));
  assert.ok(winA.SB, "window.SB muss trotz zirkulaerer opener-Kette existieren (Standalone-Fallback)");
});

test("Bugfund: cmi.suspend_data ueberschreitet nie das SCORM-1.2-Limit von 4096 Zeichen", () => {
  const ids = Array.from({ length: 300 }, (_, i) => `frage_mit_langer_id_${i}`);
  const runtimeCode = buildScormRuntime({}, { totalQuestions: ids.length, questionIds: ids });
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);
  for (const id of ids) window.SB.track(id, "choice", "0", true);

  const suspendData = api.data["cmi.suspend_data"];
  assert.ok(suspendData.length <= 4096, `cmi.suspend_data ist ${suspendData.length} Zeichen lang, erlaubt sind 4096`);
});

test("Bugfund: auch eine ueberlange Kapitel-ID sprengt cmi.suspend_data nicht", () => {
  // Die erste Fassung der Kuerzung verwarf nur Antworten und gab zurueck,
  // sobald keine mehr uebrig war - das Praefix ("v1|<Kapitel-ID>|") selbst
  // wurde nie geprueft. core/schema.js begrenzt die Laenge einer Kapitel-ID
  // nicht, ein importierter Kurs kann sie also beliebig lang mitbringen.
  const runtimeCode = buildScormRuntime({}, { totalQuestions: 1, questionIds: ["q1"] });
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);

  window.SB.bookmarkChapter("k".repeat(5000));
  window.SB.track("q1", "choice", "0", true);

  const suspendData = api.data["cmi.suspend_data"];
  assert.ok(suspendData.length <= 4096, `cmi.suspend_data ist ${suspendData.length} Zeichen lang, erlaubt sind 4096`);
});

test("Bugfund: eine Frage-ID '__proto__' gilt nicht faelschlich als verwaist", () => {
  // VALID_QUESTION_IDS/answers waren gewoehnliche Objekte: "obj['__proto__'] = true"
  // legt dort KEINE eigene Eigenschaft an (der geerbte Setter schluckt die
  // Zuweisung), hasOwnProperty() meldete die ID daher als unbekannt und die
  // Antwort waere als "Antwort zu einer geloeschten Frage" verworfen worden.
  const runtimeCode = buildScormRuntime(
    { completionTrigger: "on_quiz_pass", passingScore: 50 },
    { totalQuestions: 1, questionIds: ["__proto__"] }
  );
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);

  window.SB.track("__proto__", "choice", "0", true);

  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 100);
  assert.ok(api.data["cmi.suspend_data"].includes("__proto__:1"));
});

// ── Schritt 14c: Wertung je Frage und "richtig nach Tipp" ─────────────────

test("Wertung: nur bewertete Fragen ergeben Punkte, Uebungen sind trotzdem Pflicht fuer bestanden", () => {
  const runtimeCode = buildScormRuntime(
    { completionTrigger: "on_quiz_pass", passingScore: 50 },
    { totalQuestions: 2, questionIds: ["g1", "g2", "p1", "o1"], gradedIds: ["g1", "g2"], requiredIds: ["g1", "g2", "p1"] }
  );
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);

  window.SB.track("p1", "choice", "0", true);
  window.SB.track("o1", "choice", "0", true);
  assert.strictEqual(api.data["cmi.core.score.raw"], undefined, "Uebung und freiwillige Frage bringen keine Punkte");

  window.SB.track("g1", "choice", "0", true);
  window.SB.track("g2", "choice", "0", false);
  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 50, "Nenner sind die zwei bewerteten Fragen, nicht alle vier");
  assert.strictEqual(api.data["cmi.core.lesson_status"], "passed");
});

test("Wertung: fehlt die Uebung noch, wird trotz voller Punktzahl kein bestanden gemeldet", () => {
  const runtimeCode = buildScormRuntime(
    { completionTrigger: "on_quiz_pass", passingScore: 50 },
    { totalQuestions: 1, questionIds: ["g1", "p1"], gradedIds: ["g1"], requiredIds: ["g1", "p1"] }
  );
  const api = makeMockAPI();
  const { window } = runScormRuntime(runtimeCode, api);
  window.SB.track("g1", "choice", "0", true);
  assert.strictEqual(Number(api.data["cmi.core.score.raw"]), 100);
  assert.notStrictEqual(api.data["cmi.core.lesson_status"], "passed");
});

test("Tipp: richtig nach einem Tipp wird als 2 gespeichert und beim Fortsetzen wiederhergestellt", () => {
  const info = { totalQuestions: 2, questionIds: ["q1", "q2"], gradedIds: ["q1", "q2"], requiredIds: ["q1", "q2"] };
  const first = makeMockAPI();
  runScormRuntime(buildScormRuntime({}, info), first).window.SB.track("q1", "choice", "0", true, true);
  assert.match(first.data["cmi.suspend_data"], /q1:2/);

  const second = makeMockAPI();
  second.data["cmi.core.entry"] = "resume";
  second.data["cmi.suspend_data"] = first.data["cmi.suspend_data"];
  const { window } = runScormRuntime(buildScormRuntime({}, info), second);
  const restored = window.SB.getRestoredAnswers();
  assert.strictEqual(restored.q1.correct, true);
  assert.strictEqual(restored.q1.tip, true);
  assert.strictEqual(Number(second.data["cmi.core.score.raw"]), 50, "richtig nach Tipp zaehlt voll");
});
