/**
 * editor/editor.js – Block-Editor Controller
 * ============================================
 * Phase 6: Blöcke hinzufügen, löschen, verschieben, inline editieren.
 *
 * Abhängigkeiten: core/state.js, core/chapter.js, editor/blocks.js
 */

import * as State from "../core/state.js";
import { addBlock, removeBlock, moveBlock, duplicateBlock, reorderBlocks, updateBlock } from "../core/chapter.js";
import { createBlock, ALL_BLOCK_TYPES } from "../core/block-types.js";
import { renderBlock } from "./blocks.js";
import { getSelectedBlockId, selectBlock, subscribeSelection } from "./selection.js";
import { copyBlock, getClipboardBlock, hasClipboardBlock } from "./clipboard.js";
import { escapeHTML, uid } from "../core/utils.js";
import { getPaperStyle } from "../design/paper-style.js";
import { t } from "../i18n.js";

let container = null;

// Bugfund (kritisch, Gesamtpruefung): jeder "laute" State.update() - z.B.
// beim Verlassen eines Feldes per Klick auf ein anderes Feld - baut den
// kompletten Canvas synchron neu auf (container.innerHTML = "", siehe
// render() unten). Loeste das der BLUR-Handler des verlassenen Feldes aus,
// geschah der Abriss GENAU in dem Moment, in dem der Browser noch dabei
// war, den Fokus auf das per Klick angezielte, ANDERE Feld zu legen -
// dessen DOM-Knoten existierte zu diesem Zeitpunkt aber schon nicht mehr.
// Der Fokus landete dadurch nirgends (document.activeElement wurde BODY)
// und jeder weitere Tastendruck ging spurlos verloren, ohne jede
// Rueckmeldung (reproduziert: Feld A tippen -> Feld B anklicken -> sofort
// weitertippen -> Text erscheint nirgends).
//
// pendingFocusTarget faengt genau dieses Ziel ab: eine auf `container` im
// CAPTURING (nicht Bubbling) registrierte "blur"-Erfassung laeuft VOR dem
// eigentlichen "blur"-Handler des verlassenen Feldes (der den Rebuild
// ausloest) und merkt sich per event.relatedTarget, WOHIN der Browser den
// Fokus als naechstes legen wollte. render() nutzt das, um nach dem Abriss
// gezielt das entsprechende neue Feld (oder denselben Aktions-Button)
// wiederzufinden und dorthin den Fokus (samt Cursor ans Feldende)
// zurueckzugeben - siehe captureFocusIdentity()/restoreFocusIdentity().
let pendingFocusTarget = null;

export function initEditor(el) {
  container = el;
  renderEmpty();
  State.subscribe(render);
  initLinkOpening(el);
  el.addEventListener("blur", e => { pendingFocusTarget = e.relatedTarget || null; }, true);

  // Auswahl-Hervorhebung ohne vollen Re-Render umsetzen (kein Cursor-/
  // Scroll-Verlust, siehe F03/F12-Vorgeschichte in Schritt 06) - einfach
  // die Klasse am zuvor/neu ausgewählten Shell umschalten.
  subscribeSelection((selectedId, previousId) => {
    if (previousId) container.querySelector(`.block-shell[data-block-id="${previousId}"]`)?.classList.remove("block-shell--selected");
    if (selectedId)  container.querySelector(`.block-shell[data-block-id="${selectedId}"]`)?.classList.add("block-shell--selected");
  });
}

/**
 * Links in Blöcken per Strg/Cmd-Klick oder Mittelklick öffnen.
 *
 * Blockinhalte sind contenteditable – ein normaler Klick setzt dort nur
 * den Cursor, statt dem Link zu folgen. Beim Schreiben will man aber
 * nachsehen können, wohin eine Quelle führt.
 *
 * @param {HTMLElement} el Editor-Container
 */
function initLinkOpening(el) {
  el.addEventListener("click", e => {
    if (!e.ctrlKey && !e.metaKey) return;
    const link = e.target.closest?.("a[href]");
    if (!link || !el.contains(link)) return;
    e.preventDefault();
    openExternally(link.getAttribute("href"));
  });

  // Mittelklick: auxclick, damit der Browser kein Autoscroll startet
  el.addEventListener("auxclick", e => {
    if (e.button !== 1) return;
    const link = e.target.closest?.("a[href]");
    if (!link || !el.contains(link)) return;
    e.preventDefault();
    openExternally(link.getAttribute("href"));
  });
}

function openExternally(href) {
  if (!href) return;
  // Nur echte Ziele öffnen – "#..." und "javascript:" haben hier nichts verloren
  if (!/^(https?:|mailto:)/i.test(href)) return;
  window.open(href, "_blank", "noopener,noreferrer");
}

// ── Rendering ───────────────────────────────────────────────────────

function render(course) {
  if (!container) return;
  if (!course) { renderEmpty(); return; }

  const chapter = State.getActiveChapter();
  if (!chapter) {
    renderEmpty(t('editor.select_chapter'));
    return;
  }

  // Ausgewaehlter Block gehoert nicht (mehr) zu diesem Kapitel - z.B. nach
  // Kapitelwechsel, Loeschen oder Undo. Sonst wuerde das Eigenschaften-Panel
  // (editor/page-settings.js) stillschweigend Felder eines Blocks zeigen,
  // der gar nicht mehr im sichtbaren Kapitel ist.
  const selectedId = getSelectedBlockId();
  if (selectedId && !chapter.blocks.some(b => b.id === selectedId)) selectBlock(null);

  const canvas = document.createElement("div");
  canvas.className = "page-canvas";
  if (getPaperStyle() === "flat") canvas.classList.add("page-canvas--flat");

  // Kapitel-Titel
  const heading = document.createElement("h1");
  heading.className      = "chapter-heading";
  heading.contentEditable = "true";
  heading.spellcheck     = true;
  heading.textContent    = chapter.title;
  heading.addEventListener("blur", e => {
    const newTitle = e.target.textContent.trim() || "Unbenannt";
    State.update(c => {
      const ch = c.chapters.find(x => x.id === chapter.id);
      if (ch) ch.title = newTitle;
    });
  });
  canvas.appendChild(heading);

  // Blöcke + Insert-Linien
  if (chapter.blocks.length === 0) {
    canvas.appendChild(makeInsertLine(chapter.id, 0));
    const empty = document.createElement("div");
    empty.className = "editor-empty";
    empty.innerHTML = t('editor.empty_chapter');
    canvas.appendChild(empty);
  } else {
    chapter.blocks.forEach((block, i) => {
      canvas.appendChild(makeInsertLine(chapter.id, i));
      const shell = renderBlock(block, chapter.id, {
        onDelete:    () => deleteBlock(chapter.id, block.id),
        onMoveUp:    () => shiftBlock(chapter.id, block.id, -1),
        onMoveDown:  () => shiftBlock(chapter.id, block.id, +1),
        onDuplicate: () => duplicateBlockAction(chapter.id, block.id),
        onCopy:      () => copyBlock(block),
        onUpdate:    (patch, opts) => patchBlock(chapter.id, block.id, patch, opts),
        // Freischaltung (Schritt 14d): Marke "Erscheint nach Kapitel N"
        chapterLabel: id => {
          const chapters = State.getCourse()?.chapters || [];
          const i = chapters.findIndex(c => c.id === id);
          return i === -1 ? null : t('blocks.unlock_chapter', { n: i + 1, title: chapters[i].title || "" });
        },
      });
      canvas.appendChild(shell);
    });
    canvas.appendChild(makeInsertLine(chapter.id, chapter.blocks.length));
  }

  setupDragAndDrop(canvas, chapter.id);
  initSlashMenu(canvas, chapter.id);

  // Klick auf leere Fläche (nicht in einem Block) hebt die Blockauswahl
  // wieder auf - sonst bliebe das Eigenschaften-Panel (Schritt 10) auf
  // einem Block "hängen", obwohl der Nutzer sichtbar woanders hinklickt.
  canvas.addEventListener("click", e => {
    if (!e.target.closest(".block-shell")) selectBlock(null);
  });

  // Fokus-Ziel VOR dem Abriss ermitteln (siehe pendingFocusTarget-Kommentar
  // oben) - einmalig konsumieren, damit ein spaeterer, unbeteiligter Rebuild
  // (z.B. Kapitelwechsel) nicht versehentlich einen laengst veralteten Wert
  // wiederverwendet.
  const focusIdentity = captureFocusIdentity(pendingFocusTarget);
  pendingFocusTarget = null;

  container.innerHTML = "";
  container.appendChild(canvas);

  // Erst NACH dem Anhaengen: Lucide durchsucht beim Aufruf das ganze
  // `document`, findet Icons in noch nicht angehaengten Elementen also
  // nicht (siehe editor/blocks.js#renderBlock() fuer den ausfuehrlichen
  // Befund - betraf die neue Block-Aktionsleiste aus Schritt 10).
  window.lucide?.createIcons();

  restoreFocusIdentity(focusIdentity);
}

// ── Fokus ueber einen Rebuild hinweg erhalten (siehe pendingFocusTarget) ──

const FOCUSABLE_SELECTOR = 'input, textarea, [contenteditable="true"]';

/**
 * @param {Element|null} target - das ALTE (moeglicherweise inzwischen
 *   losgeloeste) Element, dem der Fokus als naechstes galt. Ancestor-Bezuege
 *   (closest/querySelectorAll) bleiben auf losgeloesten Teilbaeumen gueltig,
 *   solange nur ihr WURZEL-Knoten aus dem Dokument entfernt wurde (der Fall
 *   bei container.innerHTML = "") - deshalb funktioniert das trotz Abriss.
 * @returns {object|null}
 */
function captureFocusIdentity(target) {
  if (!target || !container.contains(target)) return null;

  if (target.classList?.contains("chapter-heading")) return { kind: "heading" };

  const shell = target.closest(".block-shell");
  if (!shell) return null;
  const blockId = shell.dataset.blockId;

  const fields = Array.from(shell.querySelectorAll(FOCUSABLE_SELECTOR));
  const fieldIndex = fields.indexOf(target);
  if (fieldIndex !== -1) return { kind: "field", blockId, fieldIndex };

  // Kein editierbares Feld, aber vielleicht ein Aktions-Button desselben
  // Blocks (Duplizieren/Kopieren/Loeschen/Verschieben) - auch dahin lohnt
  // sich die Fokus-Rueckgabe.
  const buttons = Array.from(shell.querySelectorAll("button"));
  const buttonIndex = buttons.indexOf(target);
  if (buttonIndex !== -1) {
    // Zusaetzlich Anzahl und Klasse merken: einige Buttons erzeugen/entfernen
    // beim Klick selbst Buttons im gleichen Block (Checklisten-Zeile oder
    // Hotspot loeschen, Zeile hinzufuegen). Danach zeigt derselbe Index auf
    // einen ANDEREN Knopf - ohne diese Probe landete der Fokus dann z.B. auf
    // dem Loeschen-Knopf der Nachbarzeile, wo ein reflexartiges Enter die
    // falsche Zeile entfernt haette.
    return { kind: "button", blockId, buttonIndex, buttonCount: buttons.length, buttonClass: target.className };
  }

  return null;
}

function restoreFocusIdentity(identity) {
  if (!identity) return;

  let target = null;
  if (identity.kind === "heading") {
    target = container.querySelector(".chapter-heading");
  } else {
    // Bewusst per Vergleich statt per Attribut-Selektor: block.id ist laut
    // core/schema.js nur "nicht-leerer String" - ein Anfuehrungszeichen darin
    // (importierte/beschaedigte Datei) wuerde querySelector() mit einer
    // DOMException aus render() herauswerfen.
    const shell = Array.from(container.querySelectorAll(".block-shell"))
      .find(s => s.dataset.blockId === identity.blockId) || null;
    if (shell) {
      if (identity.kind === "field") {
        target = shell.querySelectorAll(FOCUSABLE_SELECTOR)[identity.fieldIndex] || null;
      } else if (identity.kind === "button") {
        const buttons = shell.querySelectorAll("button");
        const candidate = buttons[identity.buttonIndex] || null;
        // Nur zurueckgeben, wenn die Knopfreihe unveraendert ist (siehe
        // captureFocusIdentity) - sonst lieber gar kein Fokus als der falsche.
        target = (buttons.length === identity.buttonCount && candidate?.className === identity.buttonClass)
          ? candidate : null;
      }
    }
  }
  if (!target) return;

  target.focus();
  // Cursor ans Feldende: die urspruengliche, klickpositionsgenaue Platzierung
  // ist nicht mehr rekonstruierbar (der physisch angeklickte DOM-Knoten
  // existiert nach dem Rebuild nicht mehr) - Feldende ist ein sinnvoller,
  // nicht-ueberraschender Kompromiss und in jedem Fall weit besser als der
  // vorherige Zustand (Fokus/Cursor komplett verloren).
  if (target.matches?.('[contenteditable="true"]')) placeCaretAtEnd(target);
  else if (typeof target.setSelectionRange === "function") {
    try { target.setSelectionRange(target.value.length, target.value.length); } catch { /* z.B. type=number/email erlauben keine Selektion */ }
  }
}

function placeCaretAtEnd(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// ── Insert Line ──────────────────────────────────────────────────────

const GROUP_LABELS = () => ({
  inhalt:      t('editor.group.inhalt'),
  lernbox:     t('editor.group.lernbox'),
  interaktion: t('editor.group.interaktion'),
});

/**
 * Baut die Block-Auswahl (Gruppen + Buttons) - geteilt zwischen der
 * "+"-Einfügezeile und dem Slash-Menü (Schritt 10), damit beide dieselbe
 * Liste zeigen und nicht zwei Stellen bei neuen Blocktypen gepflegt werden
 * müssen.
 * @param {(type: string) => void} onPick
 */
function buildPaletteElement(onPick, { onPaste } = {}) {
  const palette = document.createElement("div");
  palette.className = "insert-palette";

  // Zwischenablage (Schritt 10, "innerhalb des Kurses kopieren/einfügen"):
  // nur sichtbar, wenn zuvor per Block-Aktionsleiste etwas kopiert wurde.
  if (onPaste && hasClipboardBlock()) {
    const pasteGroup = document.createElement("div");
    pasteGroup.className = "insert-palette-group";
    const lbl = document.createElement("div");
    lbl.className = "insert-palette-label";
    lbl.textContent = t('editor.group.clipboard');
    pasteGroup.appendChild(lbl);
    const b = document.createElement("button");
    b.className = "insert-palette-btn";
    b.innerHTML = `<i data-lucide="clipboard-paste" class="lucide-icon"></i><span>${t('editor.paste_block')}</span>`;
    b.addEventListener("click", ev => { ev.stopPropagation(); onPaste(); });
    pasteGroup.appendChild(b);
    palette.appendChild(pasteGroup);
  }

  Object.entries(GROUP_LABELS()).forEach(([groupKey, groupLabel]) => {
    const items = ALL_BLOCK_TYPES.filter(t => t.group === groupKey);
    const groupEl = document.createElement("div");
    groupEl.className = "insert-palette-group";

    const lbl = document.createElement("div");
    lbl.className = "insert-palette-label";
    lbl.textContent = groupLabel;
    groupEl.appendChild(lbl);

    items.forEach(({ type, label, icon }) => {
      const b = document.createElement("button");
      b.className = "insert-palette-btn";
      const blockLabel = t(`block.${type}`) || label;
      b.innerHTML = `<i data-lucide="${icon}" class="lucide-icon"></i><span>${blockLabel}</span>`;
      b.addEventListener("click", ev => {
        ev.stopPropagation();
        onPick(type);
      });
      groupEl.appendChild(b);
    });
    palette.appendChild(groupEl);
  });

  return palette;
}

function makeInsertLine(chapterId, insertIndex) {
  const line = document.createElement("div");
  line.className = "insert-line";

  const track = document.createElement("div");
  track.className = "insert-line-track";

  const btn = document.createElement("button");
  btn.className = "insert-line-btn";
  btn.title = t('editor.insert_block_title');
  btn.textContent = "+";

  line.appendChild(track);
  line.appendChild(btn);

  let palette = null;

  btn.addEventListener("click", e => {
    e.stopPropagation();
    if (palette) {
      palette.remove(); palette = null;
      line.classList.remove("insert-line--open");
      line.closest(".page-canvas")?.classList.remove("palette-open");
      return;
    }

    const closePalette = () => {
      palette?.remove();
      palette = null;
      line.classList.remove("insert-line--open");
      line.closest(".page-canvas")?.classList.remove("palette-open");
      document.removeEventListener("click", onOutsideClick, true);
    };
    const onOutsideClick = ev => {
      if (line.contains(ev.target)) return;
      closePalette();
    };

    palette = buildPaletteElement(type => {
      addBlockAtIndex(chapterId, type, insertIndex);
      closePalette();
    }, {
      onPaste: () => {
        insertClipboardBlockAt(chapterId, insertIndex);
        closePalette();
      },
    });

    line.appendChild(palette);
    window.lucide?.createIcons();
    line.classList.add("insert-line--open");
    line.closest(".page-canvas")?.classList.add("palette-open");

    // Close on outside click (capture phase to beat stopPropagation)
    setTimeout(() => document.addEventListener("click", onOutsideClick, true), 0);
  });

  return line;
}

// ── Slash-Menü ─────────────────────────────────────────────────────
// Tippt man "/" als einzigen Inhalt eines leeren Text-Blocks, öffnet sich
// dieselbe Blockauswahl direkt am Cursor (Schritt 10: "Slash-Menü für
// direktes Einfügen"). Auswahl ersetzt den leeren Text-Block an Ort und
// Stelle; Escape/Klick außerhalb löscht nur das "/" wieder.

function initSlashMenu(canvas, chapterId) {
  let open = null; // { palette, textEl }

  function closeSlashMenu({ clearSlash = false } = {}) {
    if (!open) return;
    const { palette, textEl } = open;
    palette.remove();
    document.removeEventListener("click", onOutsideClick, true);
    document.removeEventListener("keydown", onKeydown);
    if (clearSlash && textEl.isConnected && textEl.textContent === "/") {
      textEl.textContent = "";
    }
    open = null;
  }

  function onOutsideClick(e) {
    if (open && !open.palette.contains(e.target)) closeSlashMenu({ clearSlash: true });
  }
  function onKeydown(e) {
    if (e.key === "Escape") { e.stopPropagation(); closeSlashMenu({ clearSlash: true }); }
  }

  canvas.addEventListener("input", e => {
    const el = e.target;
    // Nur Text-Blöcke: renderText() ist die einzige Stelle, die den
    // Blockinhalt direkt in ein <p class="block"> rendert (siehe
    // editor/blocks.js) - andere Typen (Überschrift, Tabellenzelle, ...)
    // sollen "/" als normales Zeichen behandeln.
    if (el.tagName !== "P" || !el.classList.contains("block")) return;
    if (el.textContent !== "/") { closeSlashMenu(); return; }

    const blockId = el.dataset.blockId;
    const rect = el.getBoundingClientRect();

    const palette = buildPaletteElement(type => {
      replaceBlockWithType(chapterId, blockId, type);
      closeSlashMenu();
    }, {
      onPaste: () => {
        replaceBlockWithClipboard(chapterId, blockId);
        closeSlashMenu();
      },
    });
    palette.classList.add("insert-palette--slash");
    palette.style.position = "fixed";
    palette.style.left = `${rect.left}px`;
    palette.style.top  = `${rect.bottom + 4}px`;
    document.body.appendChild(palette);
    window.lucide?.createIcons({ nodes: [palette] });

    open = { palette, textEl: el };
    setTimeout(() => document.addEventListener("click", onOutsideClick, true), 0);
    document.addEventListener("keydown", onKeydown);
  });
}

function replaceBlockWithType(chapterId, blockId, type) {
  replaceBlockWith(chapterId, blockId, createBlock(type));
}

/** Ersetzt den leeren Slash-Block durch den kopierten Block (Schritt 10,
 *  "innerhalb des Kurses kopieren/einfügen"). */
function replaceBlockWithClipboard(chapterId, blockId) {
  const block = getClipboardBlock();
  if (!block) return;
  block.id = uid("block");
  replaceBlockWith(chapterId, blockId, block);
}

function replaceBlockWith(chapterId, blockId, newBlock) {
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    if (!ch) return;
    const idx = ch.blocks.findIndex(b => b.id === blockId);
    if (idx === -1) return;
    ch.blocks.splice(idx, 1, newBlock);
    ch.updatedAt = new Date().toISOString();
  });
  selectBlock(newBlock.id);
}

function addBlockAtIndex(chapterId, type, atIndex) {
  const block = createBlock(type);
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    if (ch) addBlock(ch, block, atIndex);
  });
}

/** Fügt eine Kopie des kopierten Blocks ein (Schritt 10, "innerhalb des
 *  Kurses kopieren/einfügen") - eigene ID, damit zweimaliges Einfügen nicht
 *  zwei Blöcke mit derselben ID erzeugt. */
function insertClipboardBlockAt(chapterId, atIndex) {
  const block = getClipboardBlock();
  if (!block) return;
  block.id = uid("block");
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    if (ch) addBlock(ch, block, atIndex);
  });
  selectBlock(block.id);
}

// ── Drag & Drop ──────────────────────────────────────────────────────

function setupDragAndDrop(canvas, chapterId) {
  let dragSourceId = null;

  canvas.addEventListener("dragstart", e => {
    const shell = e.target.closest(".block-shell");
    if (!shell) return;
    dragSourceId = shell.dataset.blockId;
    shell.classList.add("block-shell--dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragSourceId);
  });

  canvas.addEventListener("dragend", () => {
    canvas.querySelectorAll(".block-shell").forEach(s => {
      s.draggable = false;
      s.classList.remove("block-shell--dragging", "block-shell--drop-above", "block-shell--drop-below");
    });
    dragSourceId = null;
  });

  canvas.addEventListener("dragover", e => {
    if (!dragSourceId) return; // File-Drag → Image-Blöcke selbst behandeln
    const shell = e.target.closest(".block-shell");
    if (!shell || shell.dataset.blockId === dragSourceId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rect = shell.getBoundingClientRect();
    const above = e.clientY < rect.top + rect.height / 2;
    canvas.querySelectorAll(".block-shell--drop-above, .block-shell--drop-below")
      .forEach(s => s.classList.remove("block-shell--drop-above", "block-shell--drop-below"));
    shell.classList.add(above ? "block-shell--drop-above" : "block-shell--drop-below");
  });

  canvas.addEventListener("dragleave", e => {
    if (!dragSourceId) return;
    const shell = e.target.closest(".block-shell");
    if (shell) shell.classList.remove("block-shell--drop-above", "block-shell--drop-below");
  });

  canvas.addEventListener("drop", e => {
    if (!dragSourceId) return; // File-Drop → Image-Block hat stopPropagation
    e.preventDefault();
    const targetShell = e.target.closest(".block-shell");
    if (!targetShell) return;
    const targetId = targetShell.dataset.blockId;
    if (targetId === dragSourceId) return;

    const rect = targetShell.getBoundingClientRect();
    const dropAbove = e.clientY < rect.top + rect.height / 2;

    const allIds = [...canvas.querySelectorAll(".block-shell")]
      .map(s => s.dataset.blockId)
      .filter(id => id !== dragSourceId);
    const targetIdx = allIds.indexOf(targetId);
    allIds.splice(dropAbove ? targetIdx : targetIdx + 1, 0, dragSourceId);

    State.update(course => {
      const ch = course.chapters.find(c => c.id === chapterId);
      if (ch) reorderBlocks(ch, allIds);
    });
  });
}

function renderEmpty(message = t('editor.no_course')) {
  container.innerHTML = `<div class="editor-empty">${escapeHTML(message)}</div>`;
}

// ── Block-CRUD ──────────────────────────────────────────────────────

export function addBlockToActiveChapter(type) {
  const chapter = State.getActiveChapter();
  if (!chapter) return;
  addBlockAtIndex(chapter.id, type, null);
}

function deleteBlock(chapterId, blockId) {
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    if (ch) removeBlock(ch, blockId);
  });
}

function shiftBlock(chapterId, blockId, delta) {
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    if (ch) moveBlock(ch, blockId, delta);
  });
}

function duplicateBlockAction(chapterId, blockId) {
  let newId = null;
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    const copy = ch ? duplicateBlock(ch, blockId) : null;
    if (copy) newId = copy.id;
  });
  if (newId) selectBlock(newId);
}

/**
 * @param {string} chapterId
 * @param {string} blockId
 * @param {object} patch
 * @param {{quiet?: boolean}} [opts] quiet: true während laufender Texteingabe
 *   (editor/blocks.js#onBlurSave, 'input'-Event) - patcht das Kursmodell
 *   sofort (behebt F03), ohne den Editor neu aufzubauen und damit den
 *   Cursor zu verlieren (behebt F12). false (Default, z.B. bei blur) macht
 *   den finalen, voll reaktiven Commit, in derselben Undo-Gruppe wie die
 *   vorangegangenen stillen Patches (siehe core/state.js#updateBlockQuiet).
 */
function patchBlock(chapterId, blockId, patch, { quiet = false } = {}) {
  const historyGroup = `${blockId}:${Object.keys(patch).sort().join(",")}`;
  if (quiet) {
    State.updateBlockQuiet(chapterId, blockId, patch, { historyGroup });
    return;
  }
  State.update(course => {
    const ch = course.chapters.find(c => c.id === chapterId);
    if (ch) updateBlock(ch, blockId, patch);
  }, { historyGroup });
  State.endHistoryGroup();
}
