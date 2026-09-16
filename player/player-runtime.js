/**
 * player/player-runtime.js – Kapitelwechsel innerhalb der einen SCO-Seite
 * ===========================================================================
 * Wird als shared/player.js in die SCORM-ZIP geschrieben (Schritt 07).
 * Ersetzt Datei-zu-Datei-Navigation durch Ein-/Ausblenden von
 * <article class="sb-chapter" data-chapter-id="..." data-index="..."> -
 * Abschnitten auf EINER permanenten Seite, damit die SCORM-API-Sitzung
 * (window.SB, siehe exporter/scorm-runtime.js) über den ganzen Kurs hinweg
 * bestehen bleibt statt bei jedem Kapitelwechsel neu zu starten.
 *
 * Muss NACH shared/scorm.js und shared/progress.js eingebunden werden
 * (nutzt deren window.SB / window.SB_PROGRESS, per Skript-Reihenfolge und
 * "load"-Event-Reihenfolge sichergestellt).
 *
 * Bewusst ES5 ohne Template-Literale – läuft auch in älteren LMS-Browsern.
 */

export const PLAYER_RUNTIME_JS = `// ScriptBase Player Runtime
(function () {
  "use strict";

  function init() {
    var sections = Array.prototype.slice.call(document.querySelectorAll(".sb-chapter[data-chapter-id]"));
    if (!sections.length) return;
    sections.sort(function (a, b) {
      return (parseInt(a.getAttribute("data-index"), 10) || 0) - (parseInt(b.getAttribute("data-index"), 10) || 0);
    });

    var prevBtn = document.getElementById("cf-prev");
    var nextBtn = document.getElementById("cf-next");
    var posEl   = document.getElementById("cf-nav-progress");

    function indexOf(chapterId) {
      for (var i = 0; i < sections.length; i++) {
        if (sections[i].getAttribute("data-chapter-id") === chapterId) return i;
      }
      return -1;
    }

    function showChapter(chapterId) {
      var idx = indexOf(chapterId);
      if (idx === -1) idx = 0;
      var target = sections[idx];

      for (var i = 0; i < sections.length; i++) sections[i].hidden = sections[i] !== target;

      document.body.setAttribute("data-current-chapter", target.getAttribute("data-chapter-id"));
      if (prevBtn) prevBtn.disabled = idx === 0;
      if (nextBtn) nextBtn.disabled = idx === sections.length - 1;
      if (posEl)   posEl.textContent = (idx + 1) + " / " + sections.length;

      if (window.SB_PROGRESS) window.SB_PROGRESS.showChapter(target.getAttribute("data-chapter-id"));
      if (window.SB && window.SB.bookmarkChapter) window.SB.bookmarkChapter(target.getAttribute("data-chapter-id"));

      var main = document.querySelector(".cf-container") || document.body;
      main.scrollTo ? main.scrollTo({ top: 0, behavior: "instant" }) : window.scrollTo(0, 0);

      // Rein informativ, an niemand Bestimmtes gerichtet: in einem echten LMS
      // oder als eigenstaendige Datei geoeffnet hoert niemand zu, das ist ein
      // stiller No-Op. Erlaubt der Reader-Vorschau (editor/reader.js,
      // Schritt 12), ihre aeussere Positionsanzeige synchron zu halten, egal
      // ob ueber ihre eigenen Knoepfe oder direkt im Iframe (TOC/Fusszeile)
      // navigiert wurde - ohne dass player-runtime.js selbst irgendetwas
      // Vorschau-Spezifisches wissen muesste.
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: "sb-status", index: idx, total: sections.length, chapterId: target.getAttribute("data-chapter-id") }, "*");
        }
      } catch (e) { /* cross-origin o.ae. - harmlos ignorieren */ }
    }

    function navigate(delta) {
      var current = indexOf(document.body.getAttribute("data-current-chapter") || "");
      var next = (current === -1 ? 0 : current) + delta;
      if (next < 0 || next >= sections.length) return;
      showChapter(sections[next].getAttribute("data-chapter-id"));
    }

    if (prevBtn) prevBtn.addEventListener("click", function () { navigate(-1); });
    if (nextBtn) nextBtn.addEventListener("click", function () { navigate(1); });

    var tocLinks = document.querySelectorAll(".cf-toc-item[data-chapter-id]");
    for (var t = 0; t < tocLinks.length; t++) {
      (function (link) {
        link.addEventListener("click", function (e) {
          e.preventDefault();
          showChapter(link.getAttribute("data-chapter-id"));
        });
      })(tocLinks[t]);
    }

    document.addEventListener("keydown", function (e) {
      var tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") navigate(1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") navigate(-1);
      else if (e.key === "Escape") {
        // Bugfund (Schritt 12-Regression): editor/reader.js's eigener
        // Escape-Handler haengt nur am Elternfenster-document und bekommt
        // nichts mehr mit, sobald der Fokus (z.B. nach einem Klick in den
        // Iframe-Inhalt) HIER drin liegt - Escape tat dann sichtbar nichts
        // mehr. Ein reales SCORM-Paket oder eine eigenstaendig geoeffnete
        // Datei hoert hierauf nicht (stiller No-Op, wie beim "sb-status"
        // oben), die Reader-Vorschau (Schritt 12) faengt es ab und schliesst.
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "sb-exit-request" }, "*");
          }
        } catch (e2) { /* cross-origin o.ae. - harmlos ignorieren */ }
      }
    });

    // Fuer Spruenge aus der Lernrueckmeldung zu einer Frage in einem anderen
    // Kapitel (exporter/quiz-runtime.js, Schritt 14c).
    window.SB_PLAYER = { showChapter: showChapter };

    // Wiederaufnahme: dieselbe stabile Kapitel-ID wie beim letzten Verlassen,
    // nicht die Listenposition (die kann sich durch Umsortieren verschieben).
    var bookmarked = (window.SB && window.SB.getBookmarkedChapterId) ? window.SB.getBookmarkedChapterId() : null;
    showChapter(bookmarked || sections[0].getAttribute("data-chapter-id"));
  }

  if (document.readyState === "complete") init();
  else window.addEventListener("load", init);
})();
`;
