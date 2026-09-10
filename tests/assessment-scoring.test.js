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
