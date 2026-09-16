/**
 * exporter/scorm-runtime.js – SCORM-Tracking-Script
 * ===================================================
 * Wird als shared/scorm.js in die ZIP geschrieben und in das eine
 * permanente index.html eingebunden (Schritt 07: genau ein SCO für den
 * gesamten Kurs, siehe player/player-runtime.js für den Seitenwechsel
 * INNERHALB dieser einen Seite).
 *
 * WICHTIG: Dies ist KEIN normales Modul – der Inhalt ist ein String, der
 * erst im exportierten Kurs im Lerner-Browser läuft (kein Modulsystem dort,
 * ES5 für ältere LMS-Browser). Die fachliche Logik spiegelt bewusst drei
 * echte, direkt getestete ES-Module (Schritt 08) - bei Änderungen IMMER
 * beide Seiten anpassen, sonst drohen sie auseinanderzulaufen:
 *   player/assessment.js  → summarize() hier
 *   scorm/adapter.js      → mapStatus()/updateStatus() hier
 *   scorm/resume-codec.js → encodeSuspendData()/decodeSuspendData() hier
 * tests/assessment-scoring.test.js führt DIESEN String selbst in einer
 * node:vm-Sandbox aus (nicht nur die Module), deckt Drift dadurch ab.
 *
 * Die Schalter aus config.js werden hier tatsächlich ausgewertet:
 *   scoreTracking      Punktestand an das LMS melden?
 *   passingScore       ab wieviel Prozent gilt der Kurs als bestanden?
 *   completionTrigger  wann gilt er als abgeschlossen?
 *   minimumTime        Mindestverweildauer in Sekunden
 *   bookmarking        Lerner an der zuletzt besuchten Seite fortsetzen
 *
 * Bugfunde F06/F07/F08 (Schritt 08):
 *   F06a - Nenner war "bisher beantwortete Fragen" statt der Gesamtzahl im
 *          Kurs (CFG.totalQuestions, aus player/assessment.js#collectQuestionIds()
 *          zur Exportzeit ermittelt) - eine richtige Antwort ergab so sofort 100%.
 *   F06b - markCompleted() und submitSuccess() schrieben nacheinander
 *          unterschiedliche Werte in dasselbe Statusfeld. updateStatus()
 *          ist jetzt die EINZIGE Stelle, die cmi.core.lesson_status setzt.
 *   F07  - cmi.interactions._count wurde ignoriert, neue Berichte begannen
 *          immer bei Index 0. init() liest den Zähler jetzt zuerst.
 *   F08  - eine fehlgeschlagene LMSInitialize wurde nicht geprüft, es wurde
 *          trotzdem weitergeschrieben. init() prüft den Rückgabewert und
 *          schaltet sonst in einen wirkungslosen Standalone-Modus.
 *
 * Abhängigkeiten: config.js
 */

import { SCORM } from "../config.js";

/**
 * Baut den Runtime-Code passend zur Konfiguration.
 *
 * Erkennt SCORM 1.2 (window.API) und 2004 (window.API_1484_11) zur Laufzeit –
 * der Editor kennt die konfigurierte Version, der Lerner-Browser nicht.
 *
 * @param {object} [cfg] Überschreibt einzelne Werte aus config.js
 * @param {{totalQuestions?: number, questionIds?: string[], gradedIds?: string[],
 *          requiredIds?: string[]}} [courseInfo] kursweite, zur Exportzeit
 *   feststehende Fakten - siehe player/assessment.js#assessmentRuntimeInfo()
 * @returns {string} Inhalt für shared/scorm.js
 */
export function buildScormRuntime(cfg = {}, courseInfo = {}) {
  const c = { ...SCORM, ...cfg };
  const totalQuestions = Number.isInteger(courseInfo.totalQuestions) ? courseInfo.totalQuestions : 0;
  // Bugfund (kritisch, gefunden bei der Gesamtpruefung nach Schritt 12):
  // cmi.suspend_data eines FRUEHEREN Exports kann Antworten zu Fragen
  // enthalten, die im AKTUELLEN Kurs nicht mehr existieren (Kurs bearbeitet,
  // Fragen entfernt/ersetzt, aber unter derselben course.id erneut in
  // dieselbe Moodle-Aktivitaet hochgeladen - siehe exporter/manifest.js).
  // Ohne Filterung zaehlt summarize() diese verwaisten Antworten weiterhin
  // mit: score.raw kann ueber 100% steigen oder bei 0 aktuellen Fragen zu
  // Infinity werden. questionIds (die stabilen block.id's aller AKTUELLEN
  // Fragen, siehe player/assessment.js#collectQuestionIds()) grenzt das
  // ein - fehlt es (aeltere Aufrufer/Tests), bleibt das alte, ungefilterte
  // Verhalten erhalten.
  const questionIds = Array.isArray(courseInfo.questionIds) ? courseInfo.questionIds : null;
  // Schritt 14c: Wertung je Frage. gradedIds zaehlen zur Punktzahl (dann ist
  // totalQuestions ihre Anzahl), requiredIds muessen fuer den Abschluss
  // bearbeitet sein. Fehlen beide, ist jede Frage bewertet und Pflicht.
  const gradedIds   = Array.isArray(courseInfo.gradedIds) ? courseInfo.gradedIds : null;
  const requiredIds = Array.isArray(courseInfo.requiredIds) ? courseInfo.requiredIds : null;

  const config = JSON.stringify({
    scoreTracking:     c.scoreTracking !== false,
    passingScore:      typeof c.passingScore === "number" ? c.passingScore : null,
    completionTrigger: c.completionTrigger || "on_page_load",
    minimumTime:       typeof c.minimumTime === "number" ? c.minimumTime : null,
    bookmarking:       c.bookmarking !== false,
    totalQuestions:    totalQuestions,
    questionIds:       questionIds,
    gradedIds:         gradedIds,
    requiredIds:       requiredIds,
  });

  return `// ScriptBase SCORM Runtime
(function () {
  "use strict";

  var CFG = ${config};
  var CHECKPOINT_MS = 30000; // regelmaessige Zwischensicherung waehrend der Sitzung

  var api           = null;
  var apiVersion    = null;
  var initialized   = false;  // F08: LMSInitialize hat TATSAECHLICH "true" geliefert
  var finished      = false;  // "einmaliges Beenden" - mehrfache Trigger duerfen nicht doppelt aufraeumen
  var browseMode    = false;  // review/browse: nur ansehen, nichts fortschreiben
  var answers       = Object.create(null); // questionId -> {correct, submitted} - siehe player/learner-state.js
                              // (prototyplos aus demselben Grund wie VALID_QUESTION_IDS unten)
  var lastChapterId = null;
  var n             = 0;      // naechster freier cmi.interactions-Index (F07: aus _count fortgesetzt)
  var startedAt     = Date.now();
  var statusWritten = null;   // zuletzt TATSAECHLICH geschriebener Status, spart redundante Commits
  var checkpointTimer  = null;
  var minimumTimeTimer = null;

  // null = altes Verhalten, keine Filterung (aeltere Aufrufer/Tests ohne
  // questionIds). Ist die Liste vorhanden, ist sie die alleinige Quelle
  // dafuer, welche Frage-IDs im AKTUELLEN Kurs ueberhaupt existieren.
  // Object.create(null) statt {}: eine Frage-ID "__proto__" waere auf einem
  // normalen Objekt keine eigene Eigenschaft (der geerbte Setter schluckt die
  // Zuweisung), die Frage wuerde also faelschlich als "verwaist" gefiltert.
  // Ohne Prototyp gibt es diesen Sonderfall nicht.
  var VALID_QUESTION_IDS = null;
  if (CFG.questionIds) {
    VALID_QUESTION_IDS = Object.create(null);
    for (var qi = 0; qi < CFG.questionIds.length; qi++) VALID_QUESTION_IDS[CFG.questionIds[qi]] = true;
  }
  function isKnownQuestionId(id) {
    return VALID_QUESTION_IDS === null || Object.prototype.hasOwnProperty.call(VALID_QUESTION_IDS, id);
  }

  // Schritt 14c (spiegelt player/assessment.js#collectAssessmentIds): ohne
  // Liste gilt jede bekannte Frage als bewertet bzw. Pflicht.
  function idSet(list) {
    if (!list) return null;
    var set = Object.create(null);
    for (var i = 0; i < list.length; i++) set[list[i]] = true;
    return set;
  }
  var GRADED_IDS   = idSet(CFG.gradedIds);
  var REQUIRED_IDS = idSet(CFG.requiredIds);
  function inSet(set, id) {
    return set === null ? isKnownQuestionId(id) : Object.prototype.hasOwnProperty.call(set, id);
  }

  // ── API im Window-Tree suchen ────────────────────────────
  // Cross-Origin-sicher: ein Window-Objekt aus einer anderen Origin lässt
  // (ohne allow-same-origin, siehe editor/reader.js-Vorschau, Schritt 12)
  // NUR eine kleine, feste Eigenschaftsliste zu (parent/top/opener/...) -
  // der Zugriff auf ein beliebiges eigenes Feld wie ".API" wirft dort einen
  // SecurityError. Ausserhalb eines Browsers (z.B. node:vm-Sandbox in den
  // Tests) kann schon der Zugriff auf ".parent" selbst scheitern.
  function safeGet(win, prop) {
    try { return win[prop]; } catch (e) { return undefined; }
  }
  function findAPI(win, totalHops) {
    totalHops = totalHops || 0;
    var depth = 0;
    while ((!safeGet(win, "API") && !safeGet(win, "API_1484_11")) && safeGet(win, "parent") && safeGet(win, "parent") !== win && depth < 10 && totalHops < 20) {
      win = win.parent;
      depth++;
      totalHops++;
    }
    var api = safeGet(win, "API");
    if (api) return { api: api, version: "1.2" };
    var api2004 = safeGet(win, "API_1484_11");
    if (api2004) return { api: api2004, version: "2004" };
    // Gesamt-Hop-Zaehler (parent- UND opener-Schritte) begrenzt die Rekursion
    // auch bei zirkulaeren opener-Referenzen (z.B. zwei Popups, die sich
    // gegenseitig als opener referenzieren) - sonst RangeError statt eines
    // kontrollierten "keine API gefunden".
    var opener = safeGet(win, "opener");
    if (opener && opener !== win && totalHops < 20) return findAPI(opener, totalHops + 1);
    return null;
  }

  // F08: Rueckgabewerte pruefen statt sie zu ignorieren - ein fehlgeschlagenes
  // SetValue wird nachvollziehbar geloggt, nicht als Erfolg behandelt.
  function set(key12, key2004, value) {
    if (browseMode) return true; // Review/Browse: absichtlich nichts schreiben
    try {
      var ok = apiVersion === "1.2" ? api.LMSSetValue(key12, String(value)) : api.SetValue(key2004, String(value));
      if (ok !== "true" && ok !== true) {
        console.warn("[SB] SetValue fehlgeschlagen fuer " + (key12 || key2004) + ": Fehler " + getLastError());
        return false;
      }
      return true;
    } catch (e) {
      console.warn("[SB] SetValue-Ausnahme fuer " + (key12 || key2004) + ":", e);
      return false;
    }
  }

  function commit() {
    try {
      var ok = apiVersion === "1.2" ? api.LMSCommit("") : api.Commit("");
      if (ok !== "true" && ok !== true) console.warn("[SB] Commit fehlgeschlagen: Fehler " + getLastError());
      return ok === "true" || ok === true;
    } catch (e) {
      console.warn("[SB] Commit-Ausnahme:", e);
      return false;
    }
  }

  function get(key12, key2004) {
    try {
      return apiVersion === "1.2" ? api.LMSGetValue(key12) : api.GetValue(key2004);
    } catch (e) { return ""; }
  }

  function getLastError() {
    try { return apiVersion === "1.2" ? api.LMSGetLastError() : api.GetLastError(); }
    catch (e) { return "?"; }
  }

  // ── Bewertung (spiegelt player/assessment.js#summarizeAssessment) ──────

  function summarize() {
    var total = CFG.totalQuestions;
    var requiredTotal = CFG.requiredIds ? CFG.requiredIds.length : total;
    var answeredCount = 0, correctCount = 0, requiredAnswered = 0;
    for (var id in answers) {
      if (!Object.prototype.hasOwnProperty.call(answers, id) || !answers[id].submitted) continue;
      if (!isKnownQuestionId(id)) continue; // verwaiste Antwort aus frueherem Export/Kursstand - siehe VALID_QUESTION_IDS
      if (inSet(REQUIRED_IDS, id)) requiredAnswered++;
      if (!inSet(GRADED_IDS, id)) continue; // Uebung oder freiwillig: keine Punkte
      answeredCount++;
      if (answers[id].correct) correctCount++;
    }
    var rawPercent = (total > 0 && answeredCount > 0) ? Math.round(correctCount / total * 100) : null;
    // Abgeschlossen = alle Pflichtfragen abgegeben (bewertete UND Uebungen).
    var complete   = requiredTotal > 0 && requiredAnswered === requiredTotal;
    var passed     = null;
    if (CFG.passingScore !== null && complete && total > 0) passed = (correctCount / total * 100) >= CFG.passingScore;
    return { rawPercent: rawPercent, complete: complete, passed: passed };
  }

  function submitScore(summary) {
    if (!api || !CFG.scoreTracking || summary.rawPercent === null) return;
    set("cmi.core.score.min", "cmi.score.min", 0);
    set("cmi.core.score.max", "cmi.score.max", 100);
    set("cmi.core.score.raw", "cmi.score.raw", summary.rawPercent);
    if (apiVersion !== "1.2") set(null, "cmi.score.scaled", summary.rawPercent / 100);
  }

  // ── Status (spiegelt scorm/adapter.js) ──────────────────────────────
  // EINZIGE Stelle, die den Lesson-/Completion-/Success-Status schreibt
  // (Bugfund F06b: zwei getrennte Funktionen ueberschrieben sich vorher).

  function mapStatus(hasAssessment, complete, passed) {
    if (!hasAssessment) return { completionStatus: complete ? "completed" : null, successStatus: null };
    if (!complete) return { completionStatus: null, successStatus: null };
    return { completionStatus: "completed", successStatus: passed ? "passed" : "failed" };
  }

  function updateStatus(summary) {
    if (!api) return;
    var hasAssessment = CFG.passingScore !== null && CFG.totalQuestions > 0;
    var mapped;
    if (hasAssessment) {
      mapped = mapStatus(true, summary.complete, summary.passed);
    } else {
      var done = CFG.completionTrigger === "on_page_load"
        || (CFG.completionTrigger === "on_time" && CFG.minimumTime !== null && elapsedSeconds() >= CFG.minimumTime)
        || (CFG.completionTrigger === "on_quiz_pass" && summary.complete);
      mapped = mapStatus(false, done, null);
    }

    var legacy = mapped.successStatus || mapped.completionStatus;
    if (!legacy || legacy === statusWritten) return; // null = bewusst nichts schreiben; unveraendert = kein Doppel-Commit

    if (apiVersion === "1.2") {
      set("cmi.core.lesson_status", null, legacy);
    } else {
      if (mapped.completionStatus) set(null, "cmi.completion_status", mapped.completionStatus);
      if (mapped.successStatus)    set(null, "cmi.success_status", mapped.successStatus);
    }
    statusWritten = legacy;
  }

  // ── Verweildauer ─────────────────────────────────────────

  function elapsedSeconds() { return Math.round((Date.now() - startedAt) / 1000); }

  /** SCORM 1.2 will HHHH:MM:SS.SS, 2004 will ISO-8601-Dauer. */
  function sessionTime(seconds) {
    if (apiVersion === "1.2") {
      var h = Math.floor(seconds / 3600);
      var m = Math.floor((seconds % 3600) / 60);
      var s = seconds % 60;
      return pad(h, 4) + ":" + pad(m, 2) + ":" + pad(s, 2) + ".00";
    }
    return "PT" + seconds + "S";
  }

  function pad(v, len) {
    var out = String(v);
    while (out.length < len) out = "0" + out;
    return out;
  }

  // ── Lesezeichen + Wiederaufnahme (spiegelt scorm/resume-codec.js) ───────
  // Eine stabile Kapitel-ID statt eines Dateinamens: es gibt nur noch eine
  // Seite, "wohin springen" ist reine Sichtbarkeits-/DOM-Sache innerhalb
  // dieser Seite (siehe player/player-runtime.js), kein location.replace().
  // Antworten UND letztes Kapitel liegen kompakt in cmi.suspend_data, nicht
  // nur die Position - "Fortsetzen erhält Antworten und Position".

  // SCORM 1.2 begrenzt cmi.suspend_data offiziell auf 4096 Zeichen; manche
  // LMS setzen das strikt durch. Ohne Kuerzung wuerde ein zu langer String
  // entweder von LMSSetValue klanglos abgelehnt (stiller Datenverlust ALLER
  // Antworten, nicht nur der ueberzaehligen) oder abgeschnitten gespeichert
  // werden. MAX_SUSPEND_DATA_LENGTH laesst Sicherheitsabstand fuer Praefix/
  // Kapitel-ID; bei Ueberschreitung werden die AELTESTEN Antworten zuerst
  // verworfen (Einfuegereihenfolge von "answers"), bis es wieder passt -
  // sichtbar im Log statt eines stillen LMS-seitigen Fehlers.
  var MAX_SUSPEND_DATA_LENGTH = 4000;

  function encodeSuspendData() {
    var pairs = [];
    for (var id in answers) {
      if (Object.prototype.hasOwnProperty.call(answers, id) && answers[id].submitted) {
        // 2 = richtig nach einem Tipp (Schritt 14c, spiegelt scorm/resume-codec.js)
        pairs.push(id + ":" + (answers[id].correct ? (answers[id].tip ? 2 : 1) : 0));
      }
    }
    var prefix = "v1|" + (lastChapterId || "") + "|";
    // Bugfund: die alte Schleife brach ab, sobald keine Antwort mehr uebrig
    // war - bei einem ueberlangen Praefix (sehr lange Kapitel-ID) gab sie
    // trotzdem einen zu langen String zurueck, also genau den stillen
    // Datenverlust, den die Kuerzung verhindern soll. Passt nicht einmal das
    // Praefix, faellt lieber das Lesezeichen weg als die ganze Sitzung.
    if (prefix.length + 1 > MAX_SUSPEND_DATA_LENGTH) {
      console.warn("[SB] cmi.suspend_data: Kapitel-ID zu lang fuer das SCORM-1.2-Limit - Lesezeichen wird nicht gesichert.");
      prefix = "v1||";
    }
    // Von der NEUESTEN Antwort rueckwaerts auffuellen: aelteste fallen zuerst
    // raus (Einfuegereihenfolge von "answers"). Einmal messen statt den
    // gesamten String bei jedem verworfenen Eintrag neu zusammenzusetzen -
    // encodeSuspendData() laeuft bei jeder Antwort und alle 30s erneut.
    var budget = MAX_SUSPEND_DATA_LENGTH - prefix.length - 1; // abschliessendes "|"
    var used = 0, keepFrom = pairs.length;
    for (var i = pairs.length - 1; i >= 0; i--) {
      var cost = pairs[i].length + (keepFrom < pairs.length ? 1 : 0); // + Komma
      if (used + cost > budget) break;
      used += cost;
      keepFrom = i;
    }
    if (keepFrom > 0) {
      console.warn("[SB] cmi.suspend_data ueberschritt " + MAX_SUSPEND_DATA_LENGTH + " Zeichen - " + keepFrom + " aelteste Antwort(en) wurden verworfen, um das SCORM-1.2-Limit (4096) einzuhalten.");
    }
    return prefix + pairs.slice(keepFrom).join(",") + "|";
  }

  function decodeSuspendData(raw) {
    answers = Object.create(null);
    lastChapterId = null;
    if (!raw || raw.indexOf("v1|") !== 0) return;
    var parts = raw.split("|");
    lastChapterId = parts[1] || null;
    var answersPart = parts[2] || "";
    if (!answersPart) return;
    var items = answersPart.split(",");
    for (var i = 0; i < items.length; i++) {
      var pair = items[i];
      if (!pair) continue;
      var sep = pair.lastIndexOf(":");
      if (sep === -1) continue;
      var qid = pair.slice(0, sep);
      if (!isKnownQuestionId(qid)) continue; // Frage existiert im aktuellen Kurs nicht mehr
      var value = pair.slice(sep + 1);
      answers[qid] = { correct: value === "1" || value === "2", submitted: true, tip: value === "2" };
    }
  }

  function saveSuspendData() {
    if (!api) return;
    set("cmi.suspend_data", "cmi.suspend_data", encodeSuspendData());
  }

  function bookmarkChapter(chapterId) {
    if (!CFG.bookmarking || !chapterId) return;
    lastChapterId = chapterId;
    saveSuspendData();
  }

  /** @returns {string|null} zuletzt gemerkte Kapitel-ID, oder null wenn keine/deaktiviert. */
  function getBookmarkedChapterId() {
    return CFG.bookmarking ? lastChapterId : null;
  }

  // ── Standalone-Fallback (kein LMS ODER fehlgeschlagene Initialisierung) ─
  // window.SB bleibt nutzbar (Quiz-Runtime ruft es bedingungslos auf), tut
  // aber nichts - kein Datenverlustrisiko durch verschluckte Fehler (F08).
  function makeStandaloneSB() {
    return {
      getBookmarkedChapterId: function () { return null; },
      bookmarkChapter: function () {},
      track: function () {},
    };
  }

  // ── Regelmaessige Zwischensicherung ──────────────────────────────────

  function checkpoint() {
    if (!api || !initialized || finished) return;
    saveSuspendData();
    updateStatus(summarize());
    commit();
  }

  // ── Start / Ende ─────────────────────────────────────────

  function init() {
    var found = findAPI(window);
    if (!found) {
      console.warn("[SB] SCORM-API nicht gefunden – Standalone-Modus.");
      window.SB = makeStandaloneSB();
      return;
    }
    api        = found.api;
    apiVersion = found.version;

    var initResult;
    try {
      initResult = apiVersion === "1.2" ? api.LMSInitialize("") : api.Initialize("");
    } catch (e) {
      initResult = "false";
    }
    // F08: eine fehlgeschlagene Initialisierung wird NICHT als Erfolg
    // behandelt - es folgen keine weiteren SetValue-/Commit-Versuche.
    if (initResult !== "true" && initResult !== true) {
      console.error("[SB] LMSInitialize/Initialize fehlgeschlagen (" + initResult + ") – keine Datenübertragung in dieser Sitzung.");
      api = null;
      window.SB = makeStandaloneSB();
      return;
    }
    initialized = true;

    var mode = get("cmi.core.lesson_mode", "cmi.mode") || "normal";
    browseMode = mode === "browse" || mode === "review";

    var entry = get("cmi.core.entry", "cmi.entry");
    if (entry === "ab-initio") {
      // Neuer Versuch: sauberer Zustand, keine alten Antworten uebernehmen.
      answers = Object.create(null);
      lastChapterId = null;
    } else {
      decodeSuspendData(get("cmi.suspend_data", "cmi.suspend_data"));
    }

    // F07: bestehenden Interaktionszaehler fortsetzen statt immer bei 0 zu beginnen.
    var existingCount = parseInt(get("cmi.interactions._count", "cmi.interactions._count"), 10);
    n = isNaN(existingCount) ? 0 : existingCount;

    if (CFG.passingScore !== null && apiVersion !== "1.2") {
      set(null, "cmi.scaled_passing_score", CFG.passingScore / 100);
    }

    // Nach dem Wiederherstellen aus cmi.suspend_data (oben) sofort erneut
    // einreichen, statt auf die naechste Interaktion zu warten - sonst
    // zeigt das LMS bis dahin einen Score, der nicht zur wiederhergestellten
    // Antwortenzahl passt (nur relevant, falls die vorherige Sitzung vor
    // ihrem letzten Commit unterbrochen wurde).
    var initialSummary = summarize();
    submitScore(initialSummary);
    updateStatus(initialSummary);
    commit();

    if (CFG.completionTrigger === "on_time" && CFG.minimumTime !== null) {
      minimumTimeTimer = setTimeout(function () { updateStatus(summarize()); commit(); }, CFG.minimumTime * 1000);
    }
    checkpointTimer = setInterval(checkpoint, CHECKPOINT_MS);

    // Globales SB-Objekt für Quiz-/Player-Runtime
    window.SB = {
      getBookmarkedChapterId: getBookmarkedChapterId,
      bookmarkChapter: bookmarkChapter,
      // Abgegebene Antworten samt Wiederaufnahme: quiz-runtime.js sperrt diese
      // Fragen beim Laden und zeigt ihre Loesung (Schritt 14c) - vorher
      // erschienen sie nach einem Reload wieder offen.
      getRestoredAnswers: function () { return answers; },
      // tip: richtig erst nach einem Tipp - zaehlt voll, die Lernrueckmeldung
      // unterscheidet es aber (Schritt 14c).
      track: function (id, type, response, correct, tip) {
        if (browseMode) return; // Review/Browse: nur ansehen, nichts veraendern
        answers[id] = { correct: !!correct, submitted: true, tip: !!(correct && tip) };

        var pre = "cmi.interactions." + n + ".";
        var wrote;
        if (apiVersion === "1.2") {
          wrote = set(pre + "id", null, String(id).substring(0, 255))
            && set(pre + "type", null, type)
            && set(pre + "student_response", null, String(response).substring(0, 255))
            && set(pre + "result", null, correct ? "correct" : "wrong");
        } else {
          wrote = set(null, pre + "id", String(id))
            && set(null, pre + "type", type)
            && set(null, pre + "learner_response", String(response))
            && set(null, pre + "result", correct ? "correct" : "incorrect");
        }
        if (wrote) n++;

        var summary = summarize();
        submitScore(summary);
        updateStatus(summary);
        saveSuspendData();
        commit();
      }
    };
  }

  function finish() {
    // "einmaliges Beenden": mehrfach ausloesende Ereignisse (unload UND
    // pagehide koennen beide feuern) duerfen LMSFinish nicht zweimal aufrufen.
    if (!api || !initialized || finished) return;
    finished = true;
    if (checkpointTimer)  clearInterval(checkpointTimer);
    if (minimumTimeTimer) clearTimeout(minimumTimeTimer);
    try {
      var summary = summarize();
      saveSuspendData();
      submitScore(summary);
      updateStatus(summary);
      set("cmi.core.session_time", "cmi.session_time", sessionTime(elapsedSeconds()));
      commit();
      if (apiVersion === "1.2") api.LMSFinish("");
      else                      api.Terminate("");
    } catch (e) { /* ignore */ }
  }

  window.addEventListener("load",     init);
  window.addEventListener("unload",   finish);
  window.addEventListener("pagehide", finish);
})();
`;
}

/** Rückwärtskompatibel: Runtime mit den Werten aus config.js, ohne Fragen (Standalone-Vorschau o.ä.). */
export const SCORM_RUNTIME_JS = buildScormRuntime();
