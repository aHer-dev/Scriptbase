/**
 * editor/page-settings.js – Panel-Sektion „Kursseite"
 * =====================================================
 * Rechte Spalte, unter der Block-Palette.
 *
 * Zwei Dinge, die vorher nur im Code standen, sind hier bedienbar:
 *   1. Kopfzeile, Kurzbeschreibung und Autor – sie füllen das Deckblatt
 *      (exporter/page-chrome.js liest course.label/description/author).
 *   2. Welche Seitenelemente der Export überhaupt baut – Deckblatt,
 *      Fortschrittsbalken, Ablaufübersicht, Punktestand.
 *
 * Abhängigkeiten: core/state.js, i18n.js
 */

import * as State from "../core/state.js";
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
 * @param {HTMLElement} el Container #panel
 */
export function initPageSettings(el) {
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

  el.appendChild(section);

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
