/**
 * editor/page-settings.js – Panel-Reiter „Eigenschaften"
 * =========================================================
 * Zwei Ansichten im selben Reiter, je nachdem ob gerade ein Block
 * ausgewählt ist (editor/selection.js, Schritt 10):
 *
 *   1. Kein Block ausgewählt → Kursseiten-Felder (wie vor Schritt 10):
 *      Kopfzeile/Kurzbeschreibung/Autor fürs Deckblatt, welche
 *      Seitenelemente der Export überhaupt baut.
 *   2. Block ausgewählt → dessen kontextbezogene Eigenschaften. Bisher nur
 *      für Bild ausgebaut (Alt-Text, dekorativ, Prüfkriterium Schritt 10) -
 *      andere Typen zeigen einen knappen Hinweis statt eines leeren Panels.
 *      Bewusst NICHT die Bildunterschrift hier duplizieren: die ist schon
 *      direkt im Block editierbar (editor/blocks.js#renderImage), zwei
 *      Stellen für dasselbe Feld liefen sonst leicht auseinander.
 *
 * Abhängigkeiten: core/state.js, editor/selection.js, core/block-types.js, i18n.js
 */

import * as State from "../core/state.js";
import { getSelectedBlockId, subscribeSelection } from "./selection.js";
import { ALL_BLOCK_TYPES, BLOCK_TYPES } from "../core/block-types.js";
import { escapeHTML } from "../core/utils.js";
import { t } from "../i18n.js";

// Feld → Kursobjekt-Eigenschaft
const FIELDS = [
  { key: "label",       tag: "input",    labelKey: "panel.page.label",       hintKey: "panel.page.label_ph" },
  { key: "description", tag: "textarea", labelKey: "panel.page.description", hintKey: "panel.page.description_ph" },
  { key: "author",      tag: "input",    labelKey: "panel.page.author",      hintKey: "panel.page.author_ph" },
];

// Schalter → course.pageChrome
const TOGGLES = [
  { key: "hero",     labelKey: "panel.page.hero" },
  { key: "progress", labelKey: "panel.page.progress" },
  { key: "toc",      labelKey: "panel.page.toc" },
  { key: "score",    labelKey: "panel.page.score" },
];

/**
 * Hängt die Sektion an das Panel an.
 * @param {HTMLElement} el Container (Reiter "Eigenschaften")
 */
export function initPageSettings(el) {
  const pageSection = buildPageSection();
  const blockSection = document.createElement("div");
  blockSection.className = "panel-section panel-section--block-props";
  blockSection.hidden = true;

  el.appendChild(pageSection.el);
  el.appendChild(blockSection);

  let renderedForBlockId = null;

  function renderForSelection() {
    const blockId = getSelectedBlockId();
    const chapter = blockId ? State.getActiveChapter() : null;
    const block   = chapter?.blocks.find(b => b.id === blockId) ?? null;

    if (!block) {
      blockSection.hidden = true;
      pageSection.el.hidden = false;
      renderedForBlockId = null;
      return;
    }
    pageSection.el.hidden = true;
    blockSection.hidden = false;

    // Nur bei Wechsel des Blocks (oder erstem Aufruf) die Form komplett neu
    // aufbauen. Sonst wuerde jede Aenderung IRGENDWO im Kurs - auch waehrend
    // gerade im Alt-Text-Feld dieses Panels getippt wird (State.subscribe()
    // unten feuert bei jeder Aenderung) - die Eingabefelder zerstoeren und
    // damit Cursor/Fokus verlieren (dieselbe Ursache wie F03/F12, siehe
    // Schritt 06). Bei gleichem Block nur die Werte nachziehen.
    if (renderedForBlockId !== block.id) {
      renderedForBlockId = block.id;
      buildBlockPropsForm(blockSection, chapter.id, block);
    } else {
      syncBlockPropsForm(blockSection, block);
    }
  }

  subscribeSelection(renderForSelection);
  // Blockinhalt kann sich auch aendern, waehrend seine Eigenschaften offen
  // sind (z.B. Bild per Drag&Drop ersetzt) - Ansicht muss dann mitziehen.
  State.subscribe(() => { if (getSelectedBlockId()) renderForSelection(); });
  renderForSelection();

  pageSection.wire();
}

// ── Kursseite (unverändert seit vor Schritt 10) ─────────────────────

function buildPageSection() {
  const section = document.createElement("div");
  section.className = "panel-section panel-section--page";
  section.innerHTML = `
    <h3>${t('panel.page.title')}</h3>
    <div class="page-fields"></div>
    <div class="page-toggles-label">${t('panel.page.elements')}</div>
    <div class="page-toggles"></div>
    <p class="page-hint">${t('panel.page.hint')}</p>
  `;

  const fields = section.querySelector(".page-fields");
  const inputs = {};

  FIELDS.forEach(({ key, tag, labelKey, hintKey }) => {
    const row = document.createElement("label");
    row.className = "page-field";

    const caption = document.createElement("span");
    caption.className   = "page-field-label";
    caption.textContent = t(labelKey);

    const input = document.createElement(tag);
    input.className   = "page-field-input";
    input.placeholder = t(hintKey);
    if (tag === "textarea") input.rows = 2;

    input.addEventListener("input", () => {
      State.update(c => { c[key] = input.value; });
    });

    inputs[key] = input;
    row.appendChild(caption);
    row.appendChild(input);
    fields.appendChild(row);
  });

  const toggles = section.querySelector(".page-toggles");
  const boxes = {};

  TOGGLES.forEach(({ key, labelKey }) => {
    const row = document.createElement("label");
    row.className = "page-toggle";

    const box = document.createElement("input");
    box.type = "checkbox";
    box.addEventListener("change", () => {
      State.update(c => {
        if (!c.pageChrome) c.pageChrome = {};
        c.pageChrome[key] = box.checked;
      });
    });

    const caption = document.createElement("span");
    caption.textContent = t(labelKey);

    boxes[key] = box;
    row.appendChild(box);
    row.appendChild(caption);
    toggles.appendChild(row);
  });

  function wire() {
    // Werte aus dem State nachziehen – aber nie in ein Feld schreiben,
    // in dem gerade jemand tippt, sonst springt der Cursor ans Ende.
    State.subscribe(course => {
      if (!course) return;
      Object.entries(inputs).forEach(([key, input]) => {
        if (document.activeElement !== input) input.value = course[key] || "";
      });
      Object.entries(boxes).forEach(([key, box]) => {
        box.checked = course.pageChrome?.[key] !== false;
      });
    });
  }

  return { el: section, wire };
}

// ── Block-Eigenschaften (Schritt 10) ────────────────────────────────

function blockTypeMeta(type) {
  return ALL_BLOCK_TYPES.find(b => b.type === type) ?? null;
}

function blockTypeLabel(block) {
  const meta = blockTypeMeta(block.type);
  return meta ? (t(`block.${meta.type}`) || meta.label) : block.type;
}

/** Baut die Form komplett neu auf - nur beim Wechsel auf einen anderen Block. */
function buildBlockPropsForm(el, chapterId, block) {
  const label = blockTypeLabel(block);

  if (block.type === BLOCK_TYPES.IMAGE) {
    el.innerHTML = `
      <h3>${escapeHTML(label)}</h3>
      <label class="page-field">
        <span class="page-field-label">${t('panel.props.image_alt')}</span>
        <input type="text" class="page-field-input" id="prop-image-alt"
               placeholder="${t('panel.props.image_alt_ph')}">
      </label>
      <label class="page-toggle">
        <input type="checkbox" id="prop-image-decorative">
        <span>${t('panel.props.image_decorative')}</span>
      </label>
      <p class="page-hint">${t('panel.props.image_decorative_hint')}</p>
    `;

    const altInput       = el.querySelector("#prop-image-alt");
    const decorativeBox  = el.querySelector("#prop-image-decorative");
    altInput.value        = block.alt || "";
    decorativeBox.checked = !!block.decorative;
    altInput.disabled     = decorativeBox.checked;

    // Wie bei Blockinhalten sonst auch (editor/blocks.js#onBlurSave):
    // "input" patcht sofort still (kein Re-Render, Cursor bleibt erhalten),
    // "blur" committet voll (schliesst die Undo-Gruppe ab, Schritt 06).
    altInput.addEventListener("input", () => {
      State.updateBlockQuiet(chapterId, block.id, { alt: altInput.value });
    });
    altInput.addEventListener("blur", () => {
      State.update(c => {
        const b = c.chapters.find(ch => ch.id === chapterId)?.blocks.find(bl => bl.id === block.id);
        if (b) b.alt = altInput.value;
      });
    });
    // Checkbox ist eine atomare Aktion (kein "waehrend des Tippens") -
    // direkt voll committen, wie die uebrigen Panel-Schalter auch.
    decorativeBox.addEventListener("change", () => {
      const decorative = decorativeBox.checked;
      altInput.disabled = decorative;
      State.update(c => {
        const b = c.chapters.find(ch => ch.id === chapterId)?.blocks.find(bl => bl.id === block.id);
        if (b) b.decorative = decorative;
      });
    });
    return;
  }

  el.innerHTML = `
    <h3>${escapeHTML(label)}</h3>
    <p class="page-hint">${t('panel.props.generic_hint')}</p>
  `;
}

/** Zieht nur Werte nach (z.B. Bild per Drag&Drop ersetzt) - baut die Form
 *  NICHT neu auf, sonst geht der Fokus im gerade bearbeiteten Feld verloren. */
function syncBlockPropsForm(el, block) {
  if (block.type !== BLOCK_TYPES.IMAGE) return;
  const altInput = el.querySelector("#prop-image-alt");
  const decorativeBox = el.querySelector("#prop-image-decorative");
  if (!altInput || !decorativeBox) return;
  if (document.activeElement !== altInput) altInput.value = block.alt || "";
  decorativeBox.checked = !!block.decorative;
  altInput.disabled = decorativeBox.checked;
}
