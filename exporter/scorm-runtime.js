/**
 * exporter/scorm-runtime.js – SCORM-Tracking-Script
 * ===================================================
 * Wird als shared/scorm.js in die ZIP geschrieben und in jede Seite eingebunden.
 *
 * WICHTIG: Dies ist KEIN normales Modul – der Inhalt ist ein String.
 *
 * Die Schalter aus config.js werden hier tatsächlich ausgewertet:
 *   scoreTracking      Punktestand an das LMS melden?
 *   passingScore       ab wieviel Prozent gilt der Kurs als bestanden?
 *   completionTrigger  wann gilt er als abgeschlossen?
 *   minimumTime        Mindestverweildauer in Sekunden
 *   bookmarking        Lerner an der zuletzt besuchten Seite fortsetzen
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
 * @returns {string} Inhalt für shared/scorm.js
 */
export function buildScormRuntime(cfg = {}) {
  const c = { ...SCORM, ...cfg };

  const config = JSON.stringify({
    scoreTracking:     c.scoreTracking !== false,
    passingScore:      typeof c.passingScore === "number" ? c.passingScore : null,
    completionTrigger: c.completionTrigger || "on_page_load",
    minimumTime:       typeof c.minimumTime === "number" ? c.minimumTime : null,
    bookmarking:       c.bookmarking !== false,
  });

  return `// ScriptBase SCORM Runtime
(function () {
  "use strict";

  var CFG = ${config};

  var api        = null;
  var apiVersion = null;
  var results    = [];        // true/false je beantworteter Frage
  var n          = 0;         // laufender cmi.interactions Index
  var startedAt  = Date.now();
  var completed  = false;
  var timer      = null;

  // ── API im Window-Tree suchen ────────────────────────────
  function findAPI(win) {
    var depth = 0;
    while ((!win.API && !win.API_1484_11) && win.parent && win.parent !== win && depth < 10) {
      win = win.parent;
      depth++;
    }
    if (win.API)         return { api: win.API,         version: "1.2" };
    if (win.API_1484_11) return { api: win.API_1484_11, version: "2004" };
    if (win.opener)      return findAPI(win.opener);
    return null;
  }

  function set(key12, key2004, value) {
    try {
      if (apiVersion === "1.2") api.LMSSetValue(key12, String(value));
      else                      api.SetValue(key2004, String(value));
    } catch (e) { /* Feld vom LMS nicht unterstützt */ }
  }

  function commit() {
    try {
      if (apiVersion === "1.2") api.LMSCommit("");
      else                      api.Commit("");
    } catch (e) { /* ignore */ }
  }

  function get(key12, key2004) {
    try {
      return apiVersion === "1.2" ? api.LMSGetValue(key12) : api.GetValue(key2004);
    } catch (e) { return ""; }
  }

  // ── Punktestand ──────────────────────────────────────────

  function percent() {
    if (!results.length) return null;
    var correct = 0;
    for (var k = 0; k < results.length; k++) { if (results[k]) correct++; }
    return Math.round(correct / results.length * 100);
  }

  function submitScore() {
    if (!api || !CFG.scoreTracking) return;
    var raw = percent();
    if (raw === null) return;
    set("cmi.core.score.min", "cmi.score.min", 0);
    set("cmi.core.score.max", "cmi.score.max", 100);
    set("cmi.core.score.raw", "cmi.score.raw", raw);
    if (apiVersion !== "1.2") set(null, "cmi.score.scaled", raw / 100);
    commit();
  }

  /** Bestanden/nicht bestanden – nur wenn eine Bestehensgrenze gesetzt ist. */
  function submitSuccess() {
    if (!api || CFG.passingScore === null) return;
    var raw = percent();
    if (raw === null) return;
    var passed = raw >= CFG.passingScore;
    if (apiVersion === "1.2") set("cmi.core.lesson_status", null, passed ? "passed" : "failed");
    else                      set(null, "cmi.success_status", passed ? "passed" : "failed");
    commit();
  }

  // ── Abschluss ────────────────────────────────────────────

  function elapsedSeconds() {
    return Math.round((Date.now() - startedAt) / 1000);
  }

  function markCompleted() {
    if (completed || !api) return;
    completed = true;
    if (apiVersion === "1.2") set("cmi.core.lesson_status", null, "completed");
    else                      set(null, "cmi.completion_status", "completed");
    commit();
  }

  /** Prüft, ob die konfigurierte Bedingung für "abgeschlossen" erfüllt ist. */
  function checkCompletion() {
    if (completed) return;
    if (CFG.completionTrigger === "on_page_load") { markCompleted(); return; }

    if (CFG.completionTrigger === "on_time") {
      if (CFG.minimumTime === null || elapsedSeconds() >= CFG.minimumTime) markCompleted();
      return;
    }

    if (CFG.completionTrigger === "on_quiz_pass") {
      var raw = percent();
      if (raw === null) return;
      var grenze = CFG.passingScore === null ? 100 : CFG.passingScore;
      if (raw >= grenze) markCompleted();
    }
  }

  // ── Verweildauer ─────────────────────────────────────────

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

  // ── Lesezeichen ──────────────────────────────────────────

  function currentPage() {
    return (location.pathname.split("/").pop() || "");
  }

  function saveBookmark() {
    if (!api || !CFG.bookmarking) return;
    set("cmi.core.lesson_location", "cmi.location", currentPage());
  }

  /**
   * Bringt den Lerner zurück an die zuletzt besuchte Seite.
   * Nur von der ersten Seite aus, und nur einmal pro Sitzung –
   * sonst kämpft der Sprung gegen die Navigation des Lerners.
   */
  function restoreBookmark() {
    if (!api || !CFG.bookmarking) return false;
    var meta = document.getElementById("cf-meta");
    if (!meta || meta.getAttribute("data-index") !== "1") return false;
    try {
      if (sessionStorage.getItem("sb-resumed")) return false;
      sessionStorage.setItem("sb-resumed", "1");
    } catch (e) { /* privater Modus – dann eben ohne Schutz */ }

    var mark = get("cmi.core.lesson_location", "cmi.location");
    if (!mark || mark === currentPage() || !/^[\\w.-]+\\.html$/.test(mark)) return false;
    location.replace(mark);
    return true;
  }

  // ── Start / Ende ─────────────────────────────────────────

  function init() {
    var found = findAPI(window);
    if (!found) {
      console.warn("[SB] SCORM-API nicht gefunden – Standalone-Modus.");
      return;
    }
    api        = found.api;
    apiVersion = found.version;

    try {
      if (apiVersion === "1.2") api.LMSInitialize("");
      else                      api.Initialize("");
    } catch (e) { /* ignore */ }

    if (restoreBookmark()) return;   // Seite wird gleich ersetzt
    saveBookmark();

    if (CFG.passingScore !== null && apiVersion !== "1.2") {
      set(null, "cmi.scaled_passing_score", CFG.passingScore / 100);
    }

    checkCompletion();
    if (CFG.completionTrigger === "on_time" && CFG.minimumTime !== null && !completed) {
      timer = setTimeout(checkCompletion, CFG.minimumTime * 1000);
    }

    // Globales SB-Objekt für das Quiz-Runtime
    window.SB = {
      track: function (id, type, response, correct) {
        results.push(!!correct);
        var pre = "cmi.interactions." + n + ".";
        try {
          if (apiVersion === "1.2") {
            api.LMSSetValue(pre + "id",               String(id).substring(0, 255));
            api.LMSSetValue(pre + "type",             type);
            api.LMSSetValue(pre + "student_response", String(response).substring(0, 255));
            api.LMSSetValue(pre + "result",           correct ? "correct" : "wrong");
          } else {
            api.SetValue(pre + "id",               String(id));
            api.SetValue(pre + "type",             type);
            api.SetValue(pre + "learner_response", String(response));
            api.SetValue(pre + "result",           correct ? "correct" : "incorrect");
          }
          commit();
          n++;
        } catch (e) { /* cmi.interactions nicht unterstützt */ }
        submitScore();
        submitSuccess();
        checkCompletion();
      }
    };
  }

  function finish() {
    if (!api) return;
    if (timer) clearTimeout(timer);
    try {
      saveBookmark();
      submitScore();
      submitSuccess();
      checkCompletion();
      set("cmi.core.session_time", "cmi.session_time", sessionTime(elapsedSeconds()));
      commit();
      if (apiVersion === "1.2") api.LMSFinish("");
      else                      api.Terminate("");
    } catch (e) { /* ignore */ }
  }

  window.addEventListener("load",   init);
  window.addEventListener("unload", finish);
})();
`;
}

/** Rückwärtskompatibel: Runtime mit den Werten aus config.js. */
export const SCORM_RUNTIME_JS = buildScormRuntime();
