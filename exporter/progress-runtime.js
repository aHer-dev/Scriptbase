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
 * Der Punktestand hört auf das Event "sb:answer", das exporter/quiz-runtime.js
 * bei jeder beantworteten Frage auslöst.
 *
 * Bewusst ES5 ohne Template-Literale – läuft auch in älteren LMS-Browsern.
 */

export const PROGRESS_RUNTIME_JS = `// ScriptBase Progress Runtime
(function () {
  "use strict";

  var meta = document.getElementById("cf-meta");
  if (!meta) return;

  var courseId  = meta.getAttribute("data-course")  || "course";
  var chapterId = meta.getAttribute("data-chapter") || "chapter";
  var index     = parseInt(meta.getAttribute("data-index"), 10) || 1;
  var total     = parseInt(meta.getAttribute("data-total"), 10) || 1;
  var maxScore  = parseInt(meta.getAttribute("data-questions-total"), 10) || 0;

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

  // Dieses Kapitel gilt ab jetzt als besucht
  if (state.visited.indexOf(chapterId) === -1) state.visited.push(chapterId);

  // Beim Neuladen sind die Fragen dieses Kapitels wieder unbeantwortet –
  // sonst würde erneutes Antworten den Punktestand doppelt hochzählen.
  state.score[chapterId] = 0;
  write(state);

  // ── Fortschrittsleiste ────────────────────────────────────────────
  var fill  = document.getElementById("cf-progress-fill");
  var label = document.getElementById("cf-progress-label");
  var done  = Math.min(state.visited.length, total);
  if (fill)  fill.style.width = Math.round(done / total * 100) + "%";
  if (label) label.textContent = index + " / " + total;

  // ── Häkchen in der Ablaufübersicht ────────────────────────────────
  var items = document.querySelectorAll(".cf-toc-item[data-chapter-id]");
  for (var i = 0; i < items.length; i++) {
    var id = items[i].getAttribute("data-chapter-id");
    if (id === chapterId) {
      items[i].className += " cf-toc-item--current";
    }
    if (state.visited.indexOf(id) !== -1) {
      items[i].className += " cf-toc-item--done";
      var check = items[i].querySelector(".cf-toc-check");
      if (check) check.textContent = "●";
    }
  }

  // ── Punktestand ───────────────────────────────────────────────────
  var box = document.getElementById("cf-score");
  var val = document.getElementById("cf-score-val");
  if (!box || !val || maxScore < 1) return;

  function sum() {
    var s = 0;
    for (var k in state.score) {
      if (Object.prototype.hasOwnProperty.call(state.score, k)) s += state.score[k] || 0;
    }
    return s;
  }

  function paint() {
    val.textContent = String(sum());
    box.hidden = false;
  }

  if (sum() > 0) paint();

  document.addEventListener("sb:answer", function (e) {
    if (!e.detail || !e.detail.correct) { paint(); return; }
    state.score[chapterId] = (state.score[chapterId] || 0) + 1;
    write(state);
    paint();
    box.className = "cf-score cf-score--pulse";
    setTimeout(function () { box.className = "cf-score"; }, 600);
  });
})();
`;
