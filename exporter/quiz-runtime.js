/**
 * exporter/quiz-runtime.js – Quiz-Interaktions-Script (als String)
 * =================================================================
 * Wird als shared/quiz.js in die SCORM-ZIP geschrieben.
 * Übernimmt alle Quiz-Typen (MC, Multi, T/F, Lücke, Zuordnung, Hotspot)
 * sowie die Checkliste zum Abhaken.
 * Nutzt window.SB.track() aus dem SCORM-Runtime für cmi.interactions.
 */

export const QUIZ_RUNTIME_JS = `// ScriptBase Quiz Runtime
(function () {
  "use strict";

  function track(id, type, response, correct) {
    if (window.SB && window.SB.track) window.SB.track(id, type, response, correct);
    // Punktestand-Anzeige in shared/progress.js hört hierauf
    try {
      document.dispatchEvent(new CustomEvent("sb:answer", {
        detail: { id: id, type: type, correct: !!correct }
      }));
    } catch (e) { /* kein CustomEvent-Konstruktor – Anzeige bleibt dann leer */ }
  }

  // Rueckmeldung zur Frage (Schritt 14a): die Texte liegen ausgeblendet im
  // Paket (.sb-fbs je Antwort, .sb-exp fuer die ganze Frage) und werden erst
  // hier eingeblendet - vorher stuende die Begruendung unter der Frage.
  // "chosen" ist die Liste der tatsaechlich gewaehlten Antwort-Indizes; bei
  // Fragetypen ohne Antwortliste (Wahr/Falsch, Luecke, Zuordnung, Hotspot)
  // bleibt sie leer und es kommt nur die allgemeine Begruendung.
  function feedbackHtml(quiz, chosen) {
    var parts = [], list = quiz ? quiz.querySelector(".sb-fbs") : null, i, el;
    if (list && chosen) {
      for (i = 0; i < chosen.length; i++) {
        el = list.querySelector('.sb-fb-opt[data-i="' + chosen[i] + '"]');
        if (el) parts.push(el.innerHTML);
      }
    }
    var exp = quiz ? quiz.querySelector(".sb-exp") : null;
    if (exp) parts.push(exp.innerHTML);
    return parts.join(" ");
  }

  function showFb(el, correct, quiz, chosen) {
    el.hidden = false;
    el.className = "sb-fb " + (correct ? "sb-fb--ok" : "sb-fb--err");
    // Kopfzeile als textContent, damit sie nie als HTML gedeutet wird. Der
    // Detailtext darf Formatierung behalten - er ist beim Export durch
    // sanitizeRichText() gelaufen (block-to-html.js#renderFeedbackData).
    el.textContent = correct ? "✓ Richtig!" : "✗ Leider falsch.";
    var detail = feedbackHtml(quiz, chosen);
    if (detail) {
      var d = document.createElement("span");
      d.className = "sb-fb-detail";
      d.innerHTML = detail;
      el.appendChild(d);
    }
  }

  // ── MC, eine richtige Antwort ──────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="quiz"]').forEach(function (quiz) {
    // Leeres/ungueltiges data-correct (siehe block-to-html.js#renderQuiz)
    // ergibt NaN und damit "keine Option ist richtig" - ausdruecklich auf -1
    // normiert, damit das nicht nur zufaellig durch NaN-Vergleiche stimmt.
    var correct = parseInt(quiz.dataset.correct, 10);
    if (isNaN(correct)) correct = -1;
    var fb      = quiz.querySelector(".sb-fb");
    quiz.querySelectorAll(".sb-opt").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var idx       = parseInt(btn.dataset.i, 10);
        var isCorrect = idx === correct;
        quiz.querySelectorAll(".sb-opt").forEach(function (b) {
          b.disabled = true;
          if (parseInt(b.dataset.i, 10) === correct) b.classList.add("sb-opt--ok");
          else if (b === btn && !isCorrect)           b.classList.add("sb-opt--err");
        });
        showFb(fb, isCorrect, quiz, [idx]);
        track(quiz.dataset.id, "choice", String(idx), isCorrect);
      });
    });
  });

  // ── MC, mehrere richtige Antworten ────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="quiz_multi"]').forEach(function (quiz) {
    // Bugfund: "".split(",") ergibt [""], und Number("") ist 0 - nicht NaN.
    // Ein leeres data-correct wurde dadurch bisher als "Option 0 ist
    // richtig" gewertet. Jetzt: leer bleibt leer ([]), keine falsche Rate.
    var correctRaw = quiz.dataset.correct;
    var correct = correctRaw ? correctRaw.split(",").map(Number) : [];
    var fb      = quiz.querySelector(".sb-fb");
    quiz.querySelector(".sb-submit").addEventListener("click", function () {
      var selected = [];
      quiz.querySelectorAll(".sb-opt input:checked").forEach(function (cb) {
        selected.push(parseInt(cb.dataset.i, 10));
      });
      // Ohne jede als richtig hinterlegte Antwort (correct.length === 0,
      // sollte dank Export-Validierung nicht mehr vorkommen) gilt JEDE
      // Abgabe als falsch statt "nichts angekreuzt" faelschlich zu belohnen.
      var isCorrect = correct.length > 0 && correct.length === selected.length &&
        correct.every(function (c) { return selected.indexOf(c) !== -1; });
      quiz.querySelectorAll(".sb-opt").forEach(function (lbl) {
        var cb = lbl.querySelector("input");
        cb.disabled = true;
        var i  = parseInt(cb.dataset.i, 10);
        if (correct.indexOf(i) !== -1) lbl.classList.add("sb-opt--ok");
        else if (cb.checked)           lbl.classList.add("sb-opt--err");
      });
      quiz.querySelector(".sb-submit").disabled = true;
      showFb(fb, isCorrect, quiz, selected);
      track(quiz.dataset.id, "choice", selected.join(","), isCorrect);
    });
  });

  // ── Wahr / Falsch ─────────────────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="true_false"]').forEach(function (quiz) {
    var correct = quiz.dataset.correct === "true";
    var fb      = quiz.querySelector(".sb-fb");
    quiz.querySelectorAll(".sb-opt").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var val       = btn.dataset.val === "true";
        var isCorrect = val === correct;
        quiz.querySelectorAll(".sb-opt").forEach(function (b) {
          b.disabled = true;
          if ((b.dataset.val === "true") === correct) b.classList.add("sb-opt--ok");
          else if (b === btn && !isCorrect)           b.classList.add("sb-opt--err");
        });
        showFb(fb, isCorrect, quiz, null);
        track(quiz.dataset.id, "true-false", btn.dataset.val, isCorrect);
      });
    });
  });

  // ── Lückentext ────────────────────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="luecke"]').forEach(function (quiz) {
    var answers = JSON.parse(quiz.dataset.answers);
    var opts    = JSON.parse(quiz.dataset.options || '[]');
    var fb      = quiz.querySelector(".sb-fb");

    // Fisher-Yates: Optionen zufällig mischen (pro Seitenaufruf neu)
    for (var k = opts.length - 1; k > 0; k--) {
      var r = Math.floor(Math.random() * (k + 1));
      var t = opts[k]; opts[k] = opts[r]; opts[r] = t;
    }

    // Jedes Dropdown mit den gemischten Optionen füllen
    quiz.querySelectorAll(".sb-blank").forEach(function (sel) {
      opts.forEach(function (o) {
        var option = document.createElement("option");
        option.value = o;
        option.textContent = o;
        sel.appendChild(option);
      });
    });

    quiz.querySelector(".sb-submit").addEventListener("click", function () {
      var allCorrect = true;
      var responses  = [];
      quiz.querySelectorAll(".sb-blank").forEach(function (sel) {
        var i        = parseInt(sel.dataset.i, 10);
        var expected = (answers[i] || "").trim().toLowerCase();
        var given    = sel.value.trim().toLowerCase();
        var ok       = given === expected;
        sel.disabled = true;
        sel.classList.add(ok ? "sb-blank--ok" : "sb-blank--err");
        if (!ok) allCorrect = false;
        responses.push(sel.value.trim());
      });
      quiz.querySelector(".sb-submit").disabled = true;
      showFb(fb, allCorrect, quiz, null);
      track(quiz.dataset.id, "fill-in", responses.join("|"), allCorrect);
    });
  });

  // ── Zuordnung ─────────────────────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="zuordnung"]').forEach(function (quiz) {
    var fb = quiz.querySelector(".sb-fb");
    quiz.querySelector(".sb-submit").addEventListener("click", function () {
      var allCorrect = true;
      var responses  = [];
      quiz.querySelectorAll("select").forEach(function (sel) {
        var ok       = sel.value === sel.dataset.correct;
        sel.disabled = true;
        sel.classList.add(ok ? "sb-blank--ok" : "sb-blank--err");
        if (!ok) allCorrect = false;
        responses.push(sel.value);
      });
      quiz.querySelector(".sb-submit").disabled = true;
      showFb(fb, allCorrect, quiz, null);
      track(quiz.dataset.id, "matching", responses.join("|"), allCorrect);
    });
  });

  // ── Checkliste zum Abhaken ────────────────────────────────────────
  // Kein Quiz: keine richtige Antwort, keine Punkte, kein cmi.interactions.
  // Die Haken überleben einen Seitenwechsel, damit niemand von vorn anfängt.
  (function () {
    var lists = document.querySelectorAll(".sb-check[data-id]");
    if (!lists.length) return;

    // Kurs-Kennung: SCORM-Export liefert sie über #cf-meta, der Web-Export
    // über SB_COURSE. Ohne beides bleibt der Haken seitenlokal.
    var meta  = document.getElementById("cf-meta");
    var scope = (meta && meta.getAttribute("data-course"))
      || (typeof SB_COURSE !== "undefined" && SB_COURSE)
      || "local";

    for (var li = 0; li < lists.length; li++) wire(lists[li]);

    function wire(list) {
      var key   = "sb-check-" + scope + "-" + list.getAttribute("data-id");
      var boxes = list.querySelectorAll(".sb-check-box");
      var count = list.querySelector(".sb-check-count");
      var total = boxes.length;

      var saved = [];
      try { saved = JSON.parse(localStorage.getItem(key)) || []; }
      catch (e) { saved = []; }

      function store() {
        var on = [];
        for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) on.push(i);
        try { localStorage.setItem(key, JSON.stringify(on)); }
        catch (e) { /* privater Modus – Haken gelten dann nur für diese Seite */ }
      }

      function paint() {
        var done = 0;
        for (var i = 0; i < boxes.length; i++) {
          var row = boxes[i].parentNode;
          if (boxes[i].checked) { done++; row.className = "sb-check-label sb-check-label--done"; }
          else                  { row.className = "sb-check-label"; }
        }
        if (count) count.textContent = done + " / " + total + " erledigt";
        list.className = done === total && total > 0 ? "sb-check sb-check--done" : "sb-check";
      }

      for (var i = 0; i < boxes.length; i++) {
        var idx = parseInt(boxes[i].getAttribute("data-i"), 10);
        if (saved.indexOf(idx) !== -1) boxes[i].checked = true;
        boxes[i].addEventListener("change", function () { store(); paint(); });
      }
      paint();
    }
  })();

  // ── Hotspot (Bildklick) ───────────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="hotspot"]').forEach(function (quiz) {
    var correct = quiz.dataset.correct;
    var fb      = quiz.querySelector(".sb-fb");
    quiz.querySelectorAll(".sb-hs-dot").forEach(function (dot) {
      dot.addEventListener("click", function () {
        var isCorrect = dot.dataset.id === correct;
        quiz.querySelectorAll(".sb-hs-dot").forEach(function (d) {
          d.disabled = true;
          if (d.dataset.id === correct) d.classList.add("sb-opt--ok");
          else if (d === dot && !isCorrect) d.classList.add("sb-opt--err");
        });
        showFb(fb, isCorrect, quiz, null);
        track(quiz.dataset.id, "performance", dot.dataset.id, isCorrect);
      });
    });
  });
})();
`;
