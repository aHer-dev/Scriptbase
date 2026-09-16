/**
 * exporter/quiz-runtime.js – Quiz-Interaktions-Script (als String)
 * =================================================================
 * Wird als shared/quiz.js in die SCORM-ZIP geschrieben.
 * Übernimmt alle Quiz-Typen (MC, Multi, T/F, Lücke, Zuordnung, Hotspot),
 * die Checkliste zum Abhaken und die Lernrückmeldung (Schritt 14c).
 * Nutzt window.SB.track() aus dem SCORM-Runtime für cmi.interactions.
 *
 * Der Code steht in einem Template-Literal: ein Backslash muss hier doppelt
 * stehen, sonst kommt er im Paket nicht an.
 */

export const QUIZ_RUNTIME_JS = `// ScriptBase Quiz Runtime
(function () {
  "use strict";

  // Ergebnis je Frage in dieser Sitzung ("k" + Frage-ID -> {correct, tip}),
  // aus Live-Antworten und - im LMS - der Wiederaufnahme. Die Lernrueckmeldung
  // rechnet damit. Praefix "k": eine ID "__proto__" waere sonst keine eigene
  // Eigenschaft.
  var results = {};

  function scoringOf(quiz) {
    var s = quiz.getAttribute("data-scoring");
    return s === "practice" || s === "optional" ? s : "graded";
  }

  // Das Ergebnis einer Frage steht fest: merken, melden, Auswertung neu zeichnen.
  function settle(quiz, correct, tip, restored) {
    var id = quiz.getAttribute("data-id");
    results["k" + id] = { correct: !!correct, tip: !!(correct && tip) };
    quiz.setAttribute("data-answered", correct ? (tip ? "tip" : "ok") : "wrong");
    // Punktestand-Anzeige in shared/progress.js hört hierauf
    try {
      document.dispatchEvent(new CustomEvent("sb:answer", {
        detail: { id: id, correct: !!correct, tip: !!(correct && tip),
                  graded: scoringOf(quiz) === "graded", restored: !!restored }
      }));
    } catch (e) { /* kein CustomEvent-Konstruktor – Anzeige bleibt dann leer */ }
    paintOffer(quiz);
    repaint();
  }

  function track(quiz, type, response, correct) {
    var tip = !!correct && retried(quiz);
    // In der Wiederholung (Schritt 14e) zaehlt nur der erste Versuch: weder
    // cmi.interactions noch sb:answer duerfen ein zweites Mal laufen.
    if (quiz.getAttribute("data-retry") === "1") { settleRetry(quiz, correct, tip); return; }
    if (window.SB && window.SB.track) window.SB.track(quiz.getAttribute("data-id"), type, response, correct, tip);
    settle(quiz, correct, tip, false);
  }

  // ── Wiederholen nach angesehener Loesung (Schritt 14e) ─────────────
  // Wer die Loesung gesehen hat, kann die Aufgabe noch einmal von vorn
  // bearbeiten. Gewertet bleibt der erste Versuch: die Wiederholung meldet
  // nichts an das LMS, aendert den Punktestand nicht und laesst den
  // Kapitelstand samt Freischaltungen (Schritt 14d) unberuehrt - sie ist eine
  // Uebung, keine zweite Pruefung. Die Quelle verfaehrt ebenso (sie friert die
  // Werkstatt-Punktzahl beim ersten vollstaendigen Durchgang ein).
  // Der Uebungsmodus bleibt danach bestehen: data-retry wird nicht geloescht,
  // sonst meldete der naechste Durchgang doch wieder ans LMS.
  var retries = {};

  function recallTarget(ref) {
    if (!ref) return null;
    var list = document.querySelectorAll(".atm-merke[data-id], .atm-eselsbruecke[data-id]");
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute("data-id") === ref) return list[i];
    return null;
  }

  function removeOffer(quiz) {
    var old = quiz.querySelector(".sb-retry");
    if (old) old.parentNode.removeChild(old);
  }

  // Angebot nur, wo die Loesung angesehen wurde - nach einer richtigen Antwort
  // gaebe es nichts nachzuholen.
  function paintOffer(quiz) {
    removeOffer(quiz);
    var id = quiz.getAttribute("data-id"), seen = results["k" + id];
    if (!seen || seen.correct || quiz.getAttribute("data-retry") === "open") return;
    var again = retries["k" + id], ref = quiz.getAttribute("data-recall");
    var html = again && again.correct ? '<span class="sb-retry-done">✓ In der Wiederholung gelöst.</span> ' : "";
    if (recallTarget(ref)) {
      html += '<button type="button" class="sb-goto" data-sb-recall="' + esc(ref) + '">Merksatz nachlesen</button> ';
    }
    html += '<button type="button" class="sb-goto" data-sb-retry="' + esc(id) + '">↺ ' +
      (again && again.correct ? "Noch einmal üben" : "Aufgabe noch einmal bearbeiten") + "</button>";
    var wrap = document.createElement("p");
    wrap.className = "sb-retry";
    wrap.innerHTML = html;
    quiz.appendChild(wrap);
  }

  function settleRetry(quiz, correct, tip) {
    retries["k" + quiz.getAttribute("data-id")] = { correct: !!correct, tip: !!(correct && tip) };
    quiz.setAttribute("data-retry", "1");
    paintOffer(quiz);
    paintEvaluations();
  }

  // Alles zuruecksetzen, was die Bewertung sichtbar gemacht hat. Die
  // Ereignis-Verdrahtung bleibt dabei erhalten (kein innerHTML-Neuaufbau).
  function resetQuiz(quiz) {
    var i, els, cb;
    quiz.setAttribute("data-retry", "open");
    quiz.removeAttribute("data-tried");
    els = quiz.querySelectorAll(".sb-sol");
    for (i = 0; i < els.length; i++) els[i].parentNode.removeChild(els[i]);
    els = quiz.querySelectorAll(".sb-opt");
    for (i = 0; i < els.length; i++) {
      els[i].disabled = false;
      els[i].className = "sb-opt";
      cb = els[i].querySelector ? els[i].querySelector("input") : null;
      if (cb) { cb.checked = false; cb.disabled = false; }
    }
    els = quiz.querySelectorAll(".sb-hs-dot");
    for (i = 0; i < els.length; i++) { els[i].disabled = false; els[i].className = "sb-hs-dot"; }
    els = quiz.querySelectorAll("select");
    for (i = 0; i < els.length; i++) {
      els[i].disabled = false;
      els[i].selectedIndex = 0;
      els[i].className = els[i].className.replace(/\\s*sb-blank--(ok|err)/g, "");
    }
    var submit = quiz.querySelector(".sb-submit");
    if (submit) submit.disabled = false;
    var fb = quiz.querySelector(".sb-fb");
    if (fb) { fb.hidden = true; fb.className = "sb-fb"; fb.textContent = ""; }
    removeOffer(quiz);
    // "open" nur fuer die Dauer des Zuruecksetzens - ab jetzt gilt wieder
    // "1", damit track() die Wiederholung erkennt.
    quiz.setAttribute("data-retry", "1");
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

  // Gestufte Rueckmeldung: liegt ein Tipp im Paket (.sb-hints), gibt der
  // erste Fehlversuch nur den Tipp und laesst einen zweiten Versuch zu; erst
  // der zweite Fehlversuch zeigt die Loesung. Fragen ohne Tipp behalten
  // genau einen Versuch. Bewertet und an das LMS gemeldet wird nur das
  // Endergebnis - richtig nach einem Tipp zaehlt als richtig.
  // Schluessel: "*" allgemein, sonst Antwortindex, Zeilenindex (Zuordnung)
  // oder Hotspot-ID. Vergleich ueber das Attribut statt ueber einen Selektor,
  // weil Hotspot-IDs beliebige Zeichen enthalten koennen.
  function hintHtml(quiz, keys) {
    var box = quiz.querySelector(".sb-hints");
    if (!box) return "";
    var items = box.querySelectorAll(".sb-hint"), byKey = {}, i;
    for (i = 0; i < items.length; i++) byKey["k" + items[i].getAttribute("data-k")] = items[i].innerHTML;
    for (i = 0; keys && i < keys.length; i++) {
      if (byKey.hasOwnProperty("k" + keys[i])) return byKey["k" + keys[i]];
    }
    return byKey["k*"] || "";
  }

  function firstMiss(quiz) {
    if (!quiz.querySelector(".sb-hints") || quiz.getAttribute("data-tried")) return false;
    quiz.setAttribute("data-tried", "1");
    return true;
  }

  function retried(quiz) {
    return !!(quiz && quiz.getAttribute("data-tried"));
  }

  function showTip(el, html) {
    el.hidden = false;
    el.className = "sb-fb sb-fb--tip";
    el.textContent = "Noch nicht richtig – du hast noch einen Versuch.";
    if (html) {
      var d = document.createElement("span");
      d.className = "sb-fb-detail";
      d.innerHTML = "<strong>Tipp:</strong> " + html;
      el.appendChild(d);
    }
  }

  function appendDetail(el, html) {
    if (!html) return;
    var d = document.createElement("span");
    d.className = "sb-fb-detail";
    d.innerHTML = html;
    el.appendChild(d);
  }

  function showFb(el, correct, quiz, chosen) {
    el.hidden = false;
    el.className = "sb-fb " + (correct ? "sb-fb--ok" : "sb-fb--err");
    // Kopfzeile als textContent, damit sie nie als HTML gedeutet wird. Der
    // Detailtext darf Formatierung behalten - er ist beim Export durch
    // sanitizeRichText() gelaufen (block-to-html.js#renderFeedbackData).
    el.textContent = correct ? "✓ Richtig!"
      : (retried(quiz) ? "✗ Leider falsch – die richtige Lösung ist jetzt markiert." : "✗ Leider falsch.");
    appendDetail(el, feedbackHtml(quiz, chosen));
  }

  // Nach dem zweiten Fehlversuch neben einem Auswahlfeld die richtige Wahl
  // nennen, ohne die eigene Auswahl zu ueberschreiben.
  function showSolution(sel, text) {
    var s = document.createElement("span");
    s.className = "sb-sol";
    s.textContent = "→ " + text;
    sel.parentNode.insertBefore(s, sel.nextSibling);
  }

  // Antwortreihenfolge mischen (data-shuffle). data-i bleibt am Element, die
  // Bewertung haengt also nicht an der angezeigten Position.
  function shuffle(quiz) {
    if (quiz.getAttribute("data-shuffle") !== "1") return;
    var box = quiz.querySelector(".sb-opts");
    if (!box) return;
    var kids = [], i, j, t;
    for (i = 0; i < box.children.length; i++) kids.push(box.children[i]);
    for (i = kids.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = kids[i]; kids[i] = kids[j]; kids[j] = t;
    }
    for (i = 0; i < kids.length; i++) box.appendChild(kids[i]);
  }

  // ── MC, eine richtige Antwort ──────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="quiz"]').forEach(function (quiz) {
    // Leeres/ungueltiges data-correct (siehe block-to-html.js#renderQuiz)
    // ergibt NaN und damit "keine Option ist richtig" - ausdruecklich auf -1
    // normiert, damit das nicht nur zufaellig durch NaN-Vergleiche stimmt.
    var correct = parseInt(quiz.dataset.correct, 10);
    if (isNaN(correct)) correct = -1;
    var fb      = quiz.querySelector(".sb-fb");
    shuffle(quiz);
    quiz.querySelectorAll(".sb-opt").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var idx       = parseInt(btn.dataset.i, 10);
        var isCorrect = idx === correct;
        if (!isCorrect && firstMiss(quiz)) {
          btn.disabled = true;
          btn.classList.add("sb-opt--err");
          showTip(fb, hintHtml(quiz, [idx]));
          return;
        }
        quiz.querySelectorAll(".sb-opt").forEach(function (b) {
          b.disabled = true;
          if (parseInt(b.dataset.i, 10) === correct) b.classList.add("sb-opt--ok");
          else if (b === btn && !isCorrect)           b.classList.add("sb-opt--err");
        });
        showFb(fb, isCorrect, quiz, [idx]);
        track(quiz, "choice", String(idx), isCorrect);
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
    var submit  = quiz.querySelector(".sb-submit");
    shuffle(quiz);
    submit.addEventListener("click", function () {
      var selected = [];
      quiz.querySelectorAll(".sb-opt input:checked").forEach(function (cb) {
        selected.push(parseInt(cb.dataset.i, 10));
      });
      // Ohne jede als richtig hinterlegte Antwort (correct.length === 0,
      // sollte dank Export-Validierung nicht mehr vorkommen) gilt JEDE
      // Abgabe als falsch statt "nichts angekreuzt" faelschlich zu belohnen.
      var isCorrect = correct.length > 0 && correct.length === selected.length &&
        correct.every(function (c) { return selected.indexOf(c) !== -1; });
      var labels = quiz.querySelectorAll(".sb-opt");
      if (!isCorrect && firstMiss(quiz)) {
        var wrong = selected.filter(function (i) { return correct.indexOf(i) === -1; });
        labels.forEach(function (lbl) {
          var i = parseInt(lbl.querySelector("input").dataset.i, 10);
          if (wrong.indexOf(i) !== -1) lbl.classList.add("sb-opt--err");
          else lbl.classList.remove("sb-opt--err");
        });
        showTip(fb, hintHtml(quiz, wrong));
        return;
      }
      labels.forEach(function (lbl) {
        var cb = lbl.querySelector("input");
        cb.disabled = true;
        var i  = parseInt(cb.dataset.i, 10);
        lbl.classList.remove("sb-opt--err");
        if (correct.indexOf(i) !== -1) lbl.classList.add("sb-opt--ok");
        else if (cb.checked)           lbl.classList.add("sb-opt--err");
      });
      submit.disabled = true;
      showFb(fb, isCorrect, quiz, selected);
      track(quiz, "choice", selected.join(","), isCorrect);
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
        if (!isCorrect && firstMiss(quiz)) {
          btn.disabled = true;
          btn.classList.add("sb-opt--err");
          showTip(fb, hintHtml(quiz, null));
          return;
        }
        quiz.querySelectorAll(".sb-opt").forEach(function (b) {
          b.disabled = true;
          if ((b.dataset.val === "true") === correct) b.classList.add("sb-opt--ok");
          else if (b === btn && !isCorrect)           b.classList.add("sb-opt--err");
        });
        showFb(fb, isCorrect, quiz, null);
        track(quiz, "true-false", btn.dataset.val, isCorrect);
      });
    });
  });

  // ── Lückentext ────────────────────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="luecke"]').forEach(function (quiz) {
    var answers = JSON.parse(quiz.dataset.answers);
    var opts    = JSON.parse(quiz.dataset.options || '[]');
    var fb      = quiz.querySelector(".sb-fb");
    var submit  = quiz.querySelector(".sb-submit");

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

    submit.addEventListener("click", function () {
      var sels = quiz.querySelectorAll(".sb-blank");
      var results = [], responses = [], allCorrect = true;
      sels.forEach(function (sel) {
        var i  = parseInt(sel.dataset.i, 10);
        var ok = sel.value.trim().toLowerCase() === (answers[i] || "").trim().toLowerCase();
        results.push(ok);
        if (!ok) allCorrect = false;
        responses.push(sel.value.trim());
      });
      if (!allCorrect && firstMiss(quiz)) {
        sels.forEach(function (sel, n) {
          sel.classList.remove("sb-blank--err");
          if (!results[n]) sel.classList.add("sb-blank--err");
        });
        showTip(fb, hintHtml(quiz, null));
        return;
      }
      var again = retried(quiz);
      sels.forEach(function (sel, n) {
        sel.disabled = true;
        sel.classList.remove("sb-blank--err");
        sel.classList.add(results[n] ? "sb-blank--ok" : "sb-blank--err");
        if (!results[n] && again) showSolution(sel, answers[parseInt(sel.dataset.i, 10)] || "");
      });
      submit.disabled = true;
      showFb(fb, allCorrect, quiz, null);
      track(quiz, "fill-in", responses.join("|"), allCorrect);
    });
  });

  // ── Zuordnung ─────────────────────────────────────────────────────
  document.querySelectorAll('.sb-quiz[data-type="zuordnung"]').forEach(function (quiz) {
    var fb     = quiz.querySelector(".sb-fb");
    var submit = quiz.querySelector(".sb-submit");
    submit.addEventListener("click", function () {
      var sels = quiz.querySelectorAll("select");
      var results = [], wrong = [], responses = [], allCorrect = true;
      sels.forEach(function (sel, n) {
        var ok = sel.value === sel.dataset.correct;
        results.push(ok);
        if (!ok) { allCorrect = false; wrong.push(n); }
        responses.push(sel.value);
      });
      if (!allCorrect && firstMiss(quiz)) {
        sels.forEach(function (sel, n) {
          sel.classList.remove("sb-blank--err");
          if (!results[n]) sel.classList.add("sb-blank--err");
        });
        showTip(fb, hintHtml(quiz, wrong));
        return;
      }
      var again = retried(quiz);
      sels.forEach(function (sel, n) {
        sel.disabled = true;
        sel.classList.remove("sb-blank--err");
        sel.classList.add(results[n] ? "sb-blank--ok" : "sb-blank--err");
        if (!results[n] && again) showSolution(sel, sel.dataset.correct);
      });
      submit.disabled = true;
      showFb(fb, allCorrect, quiz, null);
      track(quiz, "matching", responses.join("|"), allCorrect);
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
        if (!isCorrect && firstMiss(quiz)) {
          dot.disabled = true;
          dot.classList.add("sb-opt--err");
          showTip(fb, hintHtml(quiz, [dot.dataset.id]));
          return;
        }
        quiz.querySelectorAll(".sb-hs-dot").forEach(function (d) {
          d.disabled = true;
          if (d.dataset.id === correct) d.classList.add("sb-opt--ok");
          else if (d === dot && !isCorrect) d.classList.add("sb-opt--err");
        });
        showFb(fb, isCorrect, quiz, null);
        track(quiz, "performance", dot.dataset.id, isCorrect);
      });
    });
  });

  // ── Wiederaufnahme (Schritt 14c) ──────────────────────────────────
  // Im LMS abgegebene Fragen stehen nach dem Neuladen als bearbeitet da:
  // gesperrt, Loesung markiert, Begruendung sichtbar. Vorher erschienen sie
  // wieder offen und liessen sich erneut beantworten - das ueberschrieb die
  // gespeicherte Bewertung. Welche Antwort gewaehlt war, speichert das LMS
  // nicht (cmi.suspend_data ist knapp), nur das Ergebnis.
  function selectValue(sel, value) {
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === value) { sel.selectedIndex = i; return; }
    }
  }

  function markSolution(quiz) {
    var type = quiz.getAttribute("data-type"), correct = quiz.getAttribute("data-correct") || "";
    var els, i;
    if (type === "quiz" || type === "true_false" || type === "hotspot") {
      els = quiz.querySelectorAll(type === "hotspot" ? ".sb-hs-dot" : ".sb-opt");
      for (i = 0; i < els.length; i++) {
        var key = els[i].getAttribute(type === "quiz" ? "data-i" : type === "true_false" ? "data-val" : "data-id");
        els[i].disabled = true;
        if (key === correct) els[i].classList.add("sb-opt--ok");
      }
    } else if (type === "quiz_multi") {
      var list = correct ? correct.split(",") : [];
      els = quiz.querySelectorAll(".sb-opt");
      for (i = 0; i < els.length; i++) {
        var cb = els[i].querySelector("input");
        if (!cb) continue;
        cb.disabled = true;
        cb.checked = list.indexOf(cb.getAttribute("data-i")) !== -1;
        if (cb.checked) els[i].classList.add("sb-opt--ok");
      }
    } else if (type === "luecke" || type === "zuordnung") {
      var answers = [];
      if (type === "luecke") {
        try { answers = JSON.parse(quiz.getAttribute("data-answers") || "[]"); } catch (e) { answers = []; }
      }
      els = quiz.querySelectorAll(type === "luecke" ? ".sb-blank" : "select");
      for (i = 0; i < els.length; i++) {
        selectValue(els[i], type === "luecke"
          ? (answers[parseInt(els[i].getAttribute("data-i"), 10)] || "")
          : (els[i].getAttribute("data-correct") || ""));
        els[i].disabled = true;
        els[i].classList.add("sb-blank--ok");
      }
    }
    var submit = quiz.querySelector(".sb-submit");
    if (submit) submit.disabled = true;
  }

  function showRestored(quiz, saved) {
    var el = quiz.querySelector(".sb-fb");
    if (!el) return;
    el.hidden = false;
    el.className = "sb-fb " + (saved.correct ? "sb-fb--ok" : "sb-fb--err");
    el.textContent = saved.correct
      ? (saved.tip ? "✓ Bereits bearbeitet – mit Tipp gelöst." : "✓ Bereits bearbeitet – richtig gelöst.")
      : "✗ Bereits bearbeitet – die richtige Lösung ist markiert.";
    appendDetail(el, feedbackHtml(quiz, null));
  }

  function restoreAnswered() {
    var saved = window.SB && window.SB.getRestoredAnswers ? window.SB.getRestoredAnswers() : null;
    if (saved) {
      var quizzes = document.querySelectorAll(".sb-quiz[data-id]");
      for (var i = 0; i < quizzes.length; i++) {
        var id = quizzes[i].getAttribute("data-id");
        var entry = Object.prototype.hasOwnProperty.call(saved, id) ? saved[id] : null;
        if (!entry || !entry.submitted || quizzes[i].getAttribute("data-answered")) continue;
        markSolution(quizzes[i]);
        showRestored(quizzes[i], entry);
        settle(quizzes[i], entry.correct, entry.tip, true);
      }
    }
    repaint();
  }

  // ── Lernrueckmeldung (Schritt 14c) ────────────────────────────────
  // Rechnet mit den Fragen dieser Seite: im SCORM-Paket der ganze Kurs (eine
  // Seite, siehe player-runtime.js), im Web-Export nur das jeweilige Kapitel.
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // 0 offen, 1 selbststaendig, 2 mit Tipp, 3 Loesung angesehen
  function statusOf(quiz) {
    var r = results["k" + quiz.getAttribute("data-id")];
    return !r ? 0 : (r.correct ? (r.tip ? 2 : 1) : 3);
  }

  function countStatus(list) {
    var c = [0, 0, 0, 0];
    for (var i = 0; i < list.length; i++) c[statusOf(list[i])]++;
    return c;
  }

  function headingBefore(quiz) {
    for (var el = quiz.previousElementSibling, n = 0; el && n < 30; el = el.previousElementSibling, n++) {
      if (/^H[2-4]$/.test(el.tagName)) return el.textContent.trim();
    }
    return "";
  }

  function questionLabel(quiz) {
    var text = "", q = quiz.querySelector(".sb-q");
    if (q) {
      var copy = q.cloneNode(true), sels = copy.querySelectorAll("select");
      for (var i = 0; i < sels.length; i++) sels[i].parentNode.replaceChild(document.createTextNode("___"), sels[i]);
      text = copy.textContent.replace(/\\s+/g, " ").trim();
    }
    var heading = headingBefore(quiz);
    if (heading && text) text = heading + " – " + text;
    else if (heading) text = heading;
    if (!text) {
      var cell = quiz.querySelector("td");
      text = cell ? cell.textContent.replace(/\\s+/g, " ").trim() + " …" : "Frage";
    }
    return text.length > 100 ? text.slice(0, 97) + "…" : text;
  }

  function jumpItem(quiz, extra) {
    var ch = quiz.closest ? quiz.closest(".sb-chapter") : null;
    var prefix = ch ? "Kapitel " + ((parseInt(ch.getAttribute("data-index"), 10) || 0) + 1) + " · " : "";
    return '<li><button type="button" class="sb-eval-jump" data-sb-jump="' + esc(quiz.getAttribute("data-id")) + '">' +
      esc(prefix + questionLabel(quiz)) + "</button>" + (extra || "") + "</li>";
  }

  // Stand der Wiederholung (Schritt 14e) neben dem Eintrag in der Rueckmeldung.
  function retryNote(quiz) {
    var r = retries["k" + quiz.getAttribute("data-id")];
    return r && r.correct ? ' <span class="sb-retry-done">✓ In der Wiederholung gelöst.</span>' : "";
  }

  function barPart(cls, count, total) {
    return count ? '<span class="' + cls + '" style="width:' + (Math.round(count / total * 1000) / 10) + '%"></span>' : "";
  }

  function legendKey(cls, text) {
    return '<span class="sb-eval-key"><i class="' + cls + '"></i>' + esc(text) + "</span>";
  }

  function areasHtml(all) {
    var names = [], groups = {}, i, name;
    for (i = 0; i < all.length; i++) {
      name = all[i].getAttribute("data-area") || "";
      if (!name) continue;
      if (!groups["k" + name]) { groups["k" + name] = []; names.push(name); }
      groups["k" + name].push(all[i]);
    }
    if (!names.length) return "";
    var h = '<h4 class="sb-eval-h">Deine Lernbereiche</h4>';
    for (i = 0; i < names.length; i++) {
      var list = groups["k" + names[i]], c = countStatus(list);
      h += '<div class="sb-eval-area"><div class="sb-eval-area-name">' + esc(names[i]) + "</div>" +
        '<div class="sb-eval-bar" aria-hidden="true">' + barPart("s1", c[1], list.length) +
        barPart("s2", c[2], list.length) + barPart("s3", c[3], list.length) + "</div>" +
        '<div class="sb-eval-legend">' + legendKey("s1", c[1] + " selbstständig") + legendKey("s2", c[2] + " mit Tipp") +
        legendKey("s3", c[3] + " Lösung angesehen") + (c[0] ? legendKey("s0", c[0] + " noch offen") : "") + "</div></div>";
    }
    return h;
  }

  function evaluationHtml() {
    var found = document.querySelectorAll(".sb-quiz[data-id]"), all = [], graded = [], required = [], i, s;
    if (!found.length) return '<p class="sb-eval-note">Hier gibt es noch keine Fragen zum Auswerten.</p>';
    for (i = 0; i < found.length; i++) {
      all.push(found[i]);
      s = scoringOf(found[i]);
      if (s === "graded") graded.push(found[i]);
      if (s !== "optional") required.push(found[i]);
    }
    // Ohne bewertete Fragen wertet die Rueckmeldung die Pflichtfragen aus.
    var base = graded.length ? graded : (required.length ? required : all);
    var noun = graded.length ? "bewerteten Fragen" : "Fragen";
    var c = countStatus(base), h = "", again = [], open = [];

    if (c[0] > 0) {
      h += '<p class="sb-eval-note">Die Auswertung erscheint hier, sobald du alle ' + base.length + " " + noun +
        " bearbeitet hast (bisher " + (base.length - c[0]) + ").</p>";
    } else {
      h += '<div class="sb-eval-result"><strong>' + (c[1] + c[2]) + " von " + base.length + " " + noun + " gelöst</strong> – " +
        c[1] + " selbstständig, " + c[2] + " nach einem Tipp.</div>";
      h += areasHtml(all);
      for (i = 0; i < base.length; i++) if (statusOf(base[i]) === 3) again.push(jumpItem(base[i], retryNote(base[i])));
      if (again.length) {
        h += '<h4 class="sb-eval-h">Hier lohnt ein zweiter Blick</h4>' +
          "<p>Bei diesen Fragen hast du die Lösung angesehen. Lies dort die Begründung noch einmal – " +
          "du kannst die Aufgabe danach noch einmal bearbeiten, ohne dass sich deine Punktzahl ändert:</p>" +
          '<ul class="sb-eval-list">' + again.join("") + "</ul>";
      }
    }
    for (i = 0; i < required.length; i++) if (!statusOf(required[i])) open.push(jumpItem(required[i]));
    if (open.length) {
      h += '<h4 class="sb-eval-h">Noch offen</h4><p>Diese Pflichtfragen hast du noch nicht bearbeitet:</p>' +
        '<ul class="sb-eval-list">' + open.join("") + "</ul>";
    } else if (required.length) {
      h += '<p class="sb-eval-note">✓ Alle Pflichtfragen sind bearbeitet.</p>';
    }
    return h;
  }

  function paintEvaluations() {
    var boxes = document.querySelectorAll(".sb-eval-out");
    if (!boxes.length) return;
    var html = evaluationHtml();
    for (var i = 0; i < boxes.length; i++) boxes[i].innerHTML = html;
  }

  // ── Kapitelstand und Freischaltung (Schritt 14d) ──────────────────
  // Ein Kapitel ist erledigt, wenn alle Pflichtfragen darin beantwortet sind.
  // Fragen in freischaltbarem Inhalt (.sb-lock) zaehlen nicht mit - sonst
  // koennte ein Kapitel auf seine eigene Freischaltung warten. Ein Kapitel
  // ohne Pflichtfragen (oder eines, das es nicht gibt) gilt als erledigt.
  function chapterElement(id) {
    var list = document.querySelectorAll(".sb-chapter[data-chapter-id]");
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute("data-chapter-id") === id) return list[i];
    return null;
  }

  function chapterProgress(id) {
    var chapter = chapterElement(id), total = 0, done = 0;
    var qs = chapter ? chapter.querySelectorAll(".sb-quiz[data-id]") : [];
    for (var i = 0; i < qs.length; i++) {
      if (scoringOf(qs[i]) === "optional" || (qs[i].closest && qs[i].closest(".sb-lock"))) continue;
      total++;
      if (statusOf(qs[i])) done++;
    }
    return { total: total, done: done, complete: done === total };
  }

  function paintChapters() {
    var i, p, el;
    var items = document.querySelectorAll(".cf-toc-item[data-chapter-id]");
    for (i = 0; i < items.length; i++) {
      el = items[i].querySelector(".cf-toc-tasks");
      if (!el) continue;
      p = chapterProgress(items[i].getAttribute("data-chapter-id"));
      el.textContent = p.total ? (p.complete ? "✓ " : "") + p.done + " / " + p.total + " Fragen" : "";
      el.className = "cf-toc-tasks" + (p.total && p.complete ? " cf-toc-tasks--done" : "");
    }
    var locks = document.querySelectorAll(".sb-lock[data-unlock-after]");
    for (i = 0; i < locks.length; i++) {
      p = chapterProgress(locks[i].getAttribute("data-unlock-after"));
      locks[i].className = "sb-lock" + (p.complete ? "" : " sb-lock--closed");
    }
    var hints = document.querySelectorAll(".sb-unlock-hint[data-unlock-source]");
    for (i = 0; i < hints.length; i++) {
      p = chapterProgress(hints[i].getAttribute("data-unlock-source"));
      hints[i].className = "sb-unlock-hint" + (p.complete ? " sb-unlock-hint--done" : "");
    }
  }

  function repaint() {
    paintEvaluations();
    paintChapters();
  }

  // Sprung aus der Rueckmeldung zur Frage - auch in ein anderes Kapitel
  // (window.SB_PLAYER aus player-runtime.js) - und aus Freischalt-Hinweisen
  // zum Kapitel.
  function quizById(id) {
    var found = document.querySelectorAll(".sb-quiz[data-id]");
    for (var i = 0; i < found.length; i++) if (found[i].getAttribute("data-id") === id) return found[i];
    return null;
  }

  // Zum Element springen - bei Bedarf erst das Kapitel wechseln.
  function goTo(target) {
    if (!target) return;
    var ch = target.closest ? target.closest(".sb-chapter") : null;
    if (ch && window.SB_PLAYER && window.SB_PLAYER.showChapter) window.SB_PLAYER.showChapter(ch.getAttribute("data-chapter-id"));
    target.setAttribute("tabindex", "-1");
    if (target.focus) target.focus();
    if (target.scrollIntoView) target.scrollIntoView({ block: "start" });
  }

  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest ? e.target : null;
    if (!el) return;
    var go = el.closest("[data-sb-goto]");
    if (go) {
      if (window.SB_PLAYER && window.SB_PLAYER.showChapter) window.SB_PLAYER.showChapter(go.getAttribute("data-sb-goto"));
      return;
    }
    // Merksatz nachlesen (Schritt 14e)
    var recall = el.closest("[data-sb-recall]");
    if (recall) { goTo(recallTarget(recall.getAttribute("data-sb-recall"))); return; }
    // Aufgabe noch einmal bearbeiten (Schritt 14e)
    var retry = el.closest("[data-sb-retry]");
    if (retry) {
      var quiz = quizById(retry.getAttribute("data-sb-retry"));
      if (quiz) { resetQuiz(quiz); goTo(quiz); }
      return;
    }
    var btn = el.closest("[data-sb-jump]");
    if (btn) goTo(quizById(btn.getAttribute("data-sb-jump")));
  });

  repaint();
  // window.SB entsteht erst beim "load" (scorm-runtime.js) - die Wiederaufnahme
  // muss danach laufen. shared/scorm.js ist vorher eingebunden, sein
  // load-Listener feuert also zuerst.
  if (document.readyState === "complete") restoreAnswered();
  else window.addEventListener("load", restoreAnswered);
})();
`;
