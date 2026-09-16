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
import { ALL_BLOCK_TYPES, BLOCK_TYPES, QUESTION_BLOCK_TYPES, SCORING, scoringOf } from "../core/block-types.js";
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
    appendUnlockField(el, chapterId, block);
    return;
  }

  if (QUESTION_BLOCK_TYPES.has(block.type)) {
    buildQuestionProps(el, chapterId, block, label);
    appendUnlockField(el, chapterId, block);
    return;
  }

  el.innerHTML = `
    <h3>${escapeHTML(label)}</h3>
    <p class="page-hint">${t('panel.props.generic_hint')}</p>
  `;
  appendUnlockField(el, chapterId, block);
}

/** Zieht nur Werte nach (z.B. Bild per Drag&Drop ersetzt) - baut die Form
 *  NICHT neu auf, sonst geht der Fokus im gerade bearbeiteten Feld verloren. */
function syncBlockPropsForm(el, block) {
  syncUnlockField(el, block);
  if (QUESTION_BLOCK_TYPES.has(block.type)) { syncQuestionProps(el, block); return; }
  if (block.type !== BLOCK_TYPES.IMAGE) return;
  const altInput = el.querySelector("#prop-image-alt");
  const decorativeBox = el.querySelector("#prop-image-decorative");
  if (!altInput || !decorativeBox) return;
  if (document.activeElement !== altInput) altInput.value = block.alt || "";
  decorativeBox.checked = !!block.decorative;
  altInput.disabled = decorativeBox.checked;
}

// ── Wertung und Lernbereich einer Frage (Schritt 14c) ───────────────

function buildQuestionProps(el, chapterId, block, label) {
  el.innerHTML = `
    <h3>${escapeHTML(label)}</h3>
    <label class="page-field">
      <span class="page-field-label">${t('panel.props.scoring')}</span>
      <select class="page-field-input" id="prop-scoring">
        <option value="${SCORING.GRADED}">${t('panel.props.scoring_graded')}</option>
        <option value="${SCORING.PRACTICE}">${t('panel.props.scoring_practice')}</option>
        <option value="${SCORING.OPTIONAL}">${t('panel.props.scoring_optional')}</option>
      </select>
    </label>
    <p class="page-hint">${t('panel.props.scoring_hint')}</p>
    <label class="page-field">
      <span class="page-field-label">${t('panel.props.area')}</span>
      <input type="text" class="page-field-input" id="prop-area" list="prop-area-options"
             placeholder="${t('panel.props.area_ph')}">
    </label>
    <datalist id="prop-area-options"></datalist>
    <p class="page-hint">${t('panel.props.area_hint')}</p>
    <label class="page-field">
      <span class="page-field-label">${t('panel.props.recall')}</span>
      <select class="page-field-input" id="prop-recall"></select>
    </label>
    <p class="page-hint">${t('panel.props.recall_hint')}</p>
    <p class="page-hint">${t('panel.props.generic_hint')}</p>
  `;
  syncQuestionProps(el, block);

  const select = el.querySelector("#prop-scoring");
  const area   = el.querySelector("#prop-area");
  const recall = el.querySelector("#prop-recall");
  const commit = patch => State.update(c => {
    const b = c.chapters.find(ch => ch.id === chapterId)?.blocks.find(bl => bl.id === block.id);
    if (b) Object.assign(b, patch);
  });
  // Wie beim Alt-Text: tippen patcht still, Verlassen des Felds committet.
  select.addEventListener("change", () => commit({ scoring: select.value }));
  area.addEventListener("input", () => State.updateBlockQuiet(chapterId, block.id, { area: area.value }));
  area.addEventListener("blur", () => commit({ area: area.value.trim() }));
  recall.addEventListener("change", () => commit({ recallRef: recall.value }));
}

/** Merksätze des Kurses als Auswahl (Schritt 14e): Merke- und Eselsbrücken-Kästen. */
function recallOptions(block) {
  const short = html => String(html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const boxes = (State.getCourse()?.chapters || [])
    .flatMap((ch, i) => (ch.blocks || []).map(b => ({ block: b, chapterIndex: i })))
    .filter(({ block: b }) => b.type === BLOCK_TYPES.MERKE || b.type === BLOCK_TYPES.ESELSBRUECKE);
  const options = [["", t('panel.props.recall_none')],
    ...boxes.map(({ block: b, chapterIndex }) =>
      [b.id, t('panel.props.recall_option', { n: chapterIndex + 1, text: short(b.content) || t('panel.props.recall_empty') })])];
  // Ein Verweis auf einen gelöschten Kasten bleibt sichtbar, statt still auf
  // "kein Merksatz" zu springen - sonst wäre der Verlust unbemerkt.
  if (block.recallRef && !boxes.some(({ block: b }) => b.id === block.recallRef)) {
    options.push([block.recallRef, t('panel.props.recall_missing')]);
  }
  return options;
}

function syncQuestionProps(el, block) {
  const select = el.querySelector("#prop-scoring");
  const area   = el.querySelector("#prop-area");
  const list   = el.querySelector("#prop-area-options");
  if (!select || !area || !list) return;
  select.value = scoringOf(block);
  if (document.activeElement !== area) area.value = block.area || "";
  // Vorschläge: alle im Kurs schon vergebenen Lernbereiche - gegen Tippvarianten
  // desselben Bereichs, die die Lernrückmeldung sonst getrennt aufführt.
  const names = [...new Set((State.getCourse()?.chapters || [])
    .flatMap(ch => ch.blocks || [])
    .map(b => (b.area || "").trim())
    .filter(Boolean))].sort((a, b) => a.localeCompare(b));
  list.replaceChildren(...names.map(value => Object.assign(document.createElement("option"), { value })));

  // Merksatz (Schritt 14e). Wie beim Freischalt-Feld nur bei geänderter Liste
  // neu aufbauen, sonst schlösse jede Kursänderung die offene Auswahlliste.
  const recall = el.querySelector("#prop-recall");
  if (!recall) return;
  const options = recallOptions(block);
  const signature = JSON.stringify(options);
  if (recall.dataset.signature !== signature) {
    recall.dataset.signature = signature;
    recall.replaceChildren(...options.map(([value, text]) =>
      Object.assign(document.createElement("option"), { value, textContent: text })));
  }
  recall.value = block.recallRef || "";
}

// ── Freischaltung, für jeden Blocktyp (Schritt 14d) ─────────────────

function appendUnlockField(el, chapterId, block) {
  const wrap = document.createElement("div");
  wrap.className = "prop-unlock";
  wrap.innerHTML = `
    <label class="page-field">
      <span class="page-field-label">${t('panel.props.unlock')}</span>
      <select class="page-field-input" id="prop-unlock"></select>
    </label>
    <p class="page-hint">${t('panel.props.unlock_hint')}</p>
  `;
  el.appendChild(wrap);
  syncUnlockField(el, block);

  const select = wrap.querySelector("#prop-unlock");
  select.addEventListener("change", () => State.update(c => {
    const b = c.chapters.find(ch => ch.id === chapterId)?.blocks.find(bl => bl.id === block.id);
    if (!b) return;
    if (select.value) b.unlockAfter = select.value;
    else delete b.unlockAfter;
  }));
}

function syncUnlockField(el, block) {
  const select = el.querySelector("#prop-unlock");
  if (!select) return;
  const chapters = State.getCourse()?.chapters || [];
  const options = [["", t('panel.props.unlock_always')],
    ...chapters.map((ch, i) => [ch.id, t('panel.props.unlock_after', { n: i + 1, title: ch.title || "" })])];
  if (block.unlockAfter && !chapters.some(ch => ch.id === block.unlockAfter)) {
    options.push([block.unlockAfter, t('panel.props.unlock_missing')]);
  }
  // Nur bei geänderter Liste neu aufbauen - sonst schlösse jede Kursänderung
  // eine gerade geöffnete Auswahlliste.
  const signature = JSON.stringify(options);
  if (select.dataset.signature !== signature) {
    select.dataset.signature = signature;
    select.replaceChildren(...options.map(([value, text]) =>
      Object.assign(document.createElement("option"), { value, textContent: text })));
  }
  select.value = block.unlockAfter || "";
}
