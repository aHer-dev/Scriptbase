/**
 * editor/format-toolbar.js – Schwebende Formatierungsleiste
 * ===========================================================
 * Erscheint bei Textauswahl in contenteditable-Feldern.
 * Tastaturkürzel (Strg+B / I / U) funktionieren auch ohne Toolbar.
 */

import { t } from "../i18n.js";

export function initFormatToolbar() {
  const toolbar = document.createElement("div");
  toolbar.id        = "format-toolbar";
  toolbar.className = "format-toolbar";
  toolbar.hidden    = true;
  toolbar.innerHTML = `
    <button class="fmt-btn" data-cmd="bold"                title="${t('toolbar.bold')}"><b>B</b></button>
    <button class="fmt-btn" data-cmd="italic"              title="${t('toolbar.italic')}"><i>I</i></button>
    <button class="fmt-btn" data-cmd="underline"           title="${t('toolbar.underline')}"><u>U</u></button>
    <span class="fmt-sep"></span>
    <button class="fmt-btn" data-cmd="subscript"           title="${t('toolbar.subscript')}">X<sub>2</sub></button>
    <button class="fmt-btn" data-cmd="superscript"         title="${t('toolbar.superscript')}">X<sup>2</sup></button>
    <span class="fmt-sep"></span>
    <button class="fmt-btn" data-cmd="insertUnorderedList" title="${t('toolbar.list_ul')}">≡</button>
    <button class="fmt-btn" data-cmd="insertOrderedList"   title="${t('toolbar.list_ol')}">1.</button>
    <span class="fmt-sep"></span>
    <button class="fmt-btn" id="fmt-link-btn"              title="${t('toolbar.link')}">🔗</button>
  `;
  document.body.appendChild(toolbar);

  // mousedown NICHT auf Toolbar: Fokus bleibt im contenteditable
  toolbar.addEventListener("mousedown", e => e.preventDefault());

  toolbar.querySelectorAll("[data-cmd]").forEach(btn => {
    btn.addEventListener("mousedown", e => {
      e.preventDefault();
      document.execCommand(btn.dataset.cmd, false, null);
    });
  });

  // Link: bereits verlinkte Auswahl -> aufheben; sonst URL abfragen und
  // verlinken. Dieselbe prompt()-Konvention wie beim Kapitel-Umbenennen
  // (sidebar/sidebar.js) statt einer neuen Mini-Dialog-Komponente nur
  // hierfür. Sanitizing/Protokoll-Prüfung übernimmt DOMPurify beim
  // nächsten blur() ohnehin zentral (content/sanitize.js, "href" ist dort
  // bewusst erlaubt - dieselbe Bereinigung gilt für jeden Rich-Text-Link,
  // egal ob getippt, eingefügt oder hier erzeugt).
  toolbar.querySelector("#fmt-link-btn").addEventListener("mousedown", e => {
    e.preventDefault();
    const sel = window.getSelection();
    const anchorEl = sel?.anchorNode
      ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)
      : null;
    const existingLink = anchorEl?.closest?.("a");

    if (existingLink) {
      document.execCommand("unlink", false, null);
      return;
    }

    // Auswahl sichern, BEVOR der blockierende prompt() den Fokus übernimmt -
    // manche Browser leeren die Selection, sobald der native Dialog
    // erscheint; execCommand("createLink") liefe danach sonst ins Leere
    // (gefunden beim Testen von Schritt 10: Link erschien im Dialog-Log,
    // aber nie im Blockinhalt).
    const range = sel?.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
    const url = prompt(t('toolbar.link_prompt'), "https://");
    if (!url || !url.trim()) return;
    if (range) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    document.execCommand("createLink", false, url.trim());
  });

  function reposition() {
    const sel    = window.getSelection();
    const active = document.activeElement;
    if (!active?.isContentEditable || !sel || sel.isCollapsed || sel.rangeCount === 0) {
      toolbar.hidden = true;
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect.width) { toolbar.hidden = true; return; }

    toolbar.hidden = false;
    requestAnimationFrame(() => {
      const tb   = toolbar.getBoundingClientRect();
      let   left = rect.left + rect.width / 2 - tb.width / 2;
      let   top  = rect.top  - tb.height - 8;
      left = Math.max(8, Math.min(left, window.innerWidth - tb.width - 8));
      top  = Math.max(8, top);
      toolbar.style.left = left + "px";
      toolbar.style.top  = top  + "px";
    });
  }

  document.addEventListener("mouseup", reposition);
  document.addEventListener("keyup", e => { if (e.shiftKey) reposition(); });

  // Toolbar-Klick: Fokus behalten, Befehl ausführen → kein Schließen
  // Alles andere: sofort schließen — mouseup öffnet neu falls Auswahl entsteht
  document.addEventListener("mousedown", e => {
    if (toolbar.contains(e.target)) return;
    toolbar.hidden = true;
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") toolbar.hidden = true;
  });
}
