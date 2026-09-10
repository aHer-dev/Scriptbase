/**
 * exporter/progress-runtime.js – Fortschritts-Script (als String)
 * ================================================================
 * Wird als shared/progress.js in die SCORM-ZIP geschrieben.
 *
 * Aufgaben:
 *   • besuchte Kapitel merken (localStorage, pro Kurs)
 *   • Fortschrittsleiste und Häkchen in der Ablaufübersicht setzen
 *   • Punktestand über alle Kapitel mitführen
 *
 * Schritt 07: es gibt nur noch EINE Seite (ein SCO) mit mehreren Kapitel-
 * Abschnitten - `window.SB_PROGRESS.showChapter(id)` wird bei jedem
 * Kapitelwechsel vom Player erneut aufgerufen (siehe
 * player/player-runtime.js), statt einmalig beim Laden EINER Seite pro
 * Kapitel zu laufen. Da die Kapitel-Abschnitte nicht mehr neu geladen
 * werden (nur ein-/ausgeblendet), bleibt einmal beantworteter Quiz-Zustand
 * sichtbar erhalten - der Punktestand eines Kapitels wird deshalb beim
 * erneuten Anzeigen NICHT mehr auf 0 zurückgesetzt (anders als früher bei
 * echtem Seiten-Neuladen), sonst würde die Anzeige hinter bereits
 * sichtbar beantworteten Fragen zurückfallen.
 *
 * Der Punktestand hört auf das Event "sb:answer", das exporter/quiz-runtime.js
 * bei jeder beantworteten Frage auslöst; welchem Kapitel das zuzurechnen ist,
 * steht in document.body[data-current-chapter] (vom Player gepflegt).
 *
 * Bewusst ES5 ohne Template-Literale – läuft auch in älteren LMS-Browsern.
 */

export const PROGRESS_RUNTIME_JS = `// ScriptBase Progress Runtime
(function () {
  "use strict";

  var meta = document.getElementById("cf-meta");
  if (!meta) return;

  var courseId = meta.getAttribute("data-course") || "course";
  var total    = parseInt(meta.getAttribute("data-total"), 10) || 1;
  var maxScore = parseInt(meta.getAttribute("data-questions-total"), 10) || 0;

  var KEY = "sb-progress-" + courseId;

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
    catch (e) { return {}; }
  }
  function write(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch (e) { /* privater Modus o. Ä. – Fortschritt bleibt dann seitenlokal */ }
  }

  var state = read();
  if (!state.visited || Object.prototype.toString.call(state.visited) !== "[object Array]") {
    state.visited = [];
  }
  if (!state.score) state.score = {};

  // ── Fortschrittsleiste ────────────────────────────────────────────
  var fill  = document.getElementById("cf-progress-fill");
  var label = document.getElementById("cf-progress-label");

  function paintProgress() {
    var done = Math.min(state.visited.length, total);
    if (fill)  fill.style.width = Math.round(done / total * 100) + "%";
    if (label) label.textContent = done + " / " + total;
  }

  // ── Häkchen in der Ablaufübersicht ────────────────────────────────
  function paintToc(currentChapterId) {
    var items = document.querySelectorAll(".cf-toc-item[data-chapter-id]");
    for (var i = 0; i < items.length; i++) {
      var id  = items[i].getAttribute("data-chapter-id");
      var cls = "cf-toc-item";
      if (id === currentChapterId) cls += " cf-toc-item--current";
      if (state.visited.indexOf(id) !== -1) {
        cls += " cf-toc-item--done";
        var check = items[i].querySelector(".cf-toc-check");
        if (check) check.textContent = "●";
      }
      items[i].className = cls;
    }
  }

  // ── Punktestand ───────────────────────────────────────────────────
  var scoreBox = document.getElementById("cf-score");
  var scoreVal = document.getElementById("cf-score-val");

  function sum() {
    var s = 0;
    for (var k in state.score) {
      if (Object.prototype.hasOwnProperty.call(state.score, k)) s += state.score[k] || 0;
    }
    return s;
  }

  function paintScore() {
    if (!scoreBox || !scoreVal || maxScore < 1) return;
    scoreVal.textContent = String(sum());
    scoreBox.hidden = false;
  }
  if (sum() > 0) paintScore();

  // Vom Player bei jedem Kapitelwechsel aufgerufen (siehe
  // player/player-runtime.js) - ersetzt die fruehere einmalige Ausfuehrung
  // beim Laden EINER Seite pro Kapitel.
  window.SB_PROGRESS = {
    showChapter: function (chapterId) {
      if (state.visited.indexOf(chapterId) === -1) state.visited.push(chapterId);
      if (typeof state.score[chapterId] !== "number") state.score[chapterId] = 0;
      write(state);
      paintProgress();
      paintToc(chapterId);
      paintScore();
    }
  };

  document.addEventListener("sb:answer", function (e) {
    var chapterId = document.body.getAttribute("data-current-chapter") || "";
    if (!e.detail || !e.detail.correct) { paintScore(); return; }
    state.score[chapterId] = (state.score[chapterId] || 0) + 1;
    write(state);
    paintScore();
    if (scoreBox) {
      scoreBox.className = "cf-score cf-score--pulse";
      setTimeout(function () { scoreBox.className = "cf-score"; }, 600);
    }
  });
})();
`;
