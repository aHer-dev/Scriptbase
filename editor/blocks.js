/**
 * editor/blocks.js – Block-Rendering im Editor
 * ==============================================
 * renderBlock()  → liest Block-Daten, gibt editierbares DOM-Element zurück
 *
 * Abhängigkeiten: core/block-types.js, core/utils.js
 */

import { BLOCK_TYPES, effectiveImageAlt, QUESTION_BLOCK_TYPES, SCORING, scoringOf } from "../core/block-types.js";
import { uid, trimTrailingEmpty } from "../core/utils.js";
import { sanitizeRichText, sanitizeUrl } from "../content/sanitize.js";
import { isAssetRef, assetIdFromRef, assetRef, putAsset, getAssetObjectURL } from "../storage/assets.js";
import { selectBlock, getSelectedBlockId } from "./selection.js";
import { t } from "../i18n.js";

/**
 * Setzt img.src sofort fuer normale URLs; fuer asset:<id>-Referenzen
 * (Schritt 05 - Bilder liegen als Blob in IndexedDB, siehe storage/assets.js)
 * wird die Object-URL async nachgeladen und erst dann gesetzt. Bis dahin
 * bleibt das <img> ohne src (kein kaputtes Bildsymbol; die CSS-Klasse
 * "img-resizable" hat keine feste Groesse, das Layout springt beim Nachladen
 * daher nur minimal).
 */
function resolveImgSrc(imgEl, src) {
  if (!isAssetRef(src)) { imgEl.src = src || ""; return; }
  getAssetObjectURL(assetIdFromRef(src)).then(url => {
    if (url) imgEl.src = url;
  });
}

export function renderBlock(block, chapterId, callbacks = {}) {
  const shell = document.createElement("div");
  shell.className = "block-shell";
  if (getSelectedBlockId() === block.id) shell.classList.add("block-shell--selected");
  shell.dataset.blockId   = block.id;
  shell.dataset.chapterId = chapterId;
  shell.draggable = false;

  // Auswahl (Schritt 10): Klick oder Fokus irgendwo im Block markiert ihn als
  // ausgewaehlt - Grundlage fuer die kontextbezogenen Eigenschaften im
  // rechten Panel (editor/page-settings.js). Die sichtbare Hervorhebung
  // selbst wird nicht hier, sondern von editor.js beim Auswahlwechsel
  // toggled (kein voller Re-Render noetig, siehe initSelectionSync()).
  shell.addEventListener("click", () => selectBlock(block.id));
  shell.addEventListener("focusin", () => selectBlock(block.id));

  const handle = document.createElement("div");
  handle.className = "block-drag-handle";
  handle.title     = t('blocks.drag_title');
  handle.textContent = "⠿";
  handle.addEventListener("mousedown", () => { shell.draggable = true; });
  handle.addEventListener("mouseup",   () => { shell.draggable = false; });

  // Aktionsleiste (Schritt 10, Pruefkriterium: Bloecke ohne Drag-and-drop
  // duplizieren/umordnen lassen) - normale <button>s, damit per Tab
  // erreichbar und mit Enter/Leertaste bedienbar, ganz ohne Maus.
  const actions = document.createElement("div");
  actions.className = "block-actions";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "block-action-btn";
  copyBtn.title = t('blocks.copy_title');
  copyBtn.innerHTML = `<i data-lucide="copy" class="lucide-icon"></i>`;
  copyBtn.addEventListener("click", e => { e.stopPropagation(); callbacks.onCopy?.(); });

  const dupBtn = document.createElement("button");
  dupBtn.type = "button";
  dupBtn.className = "block-action-btn";
  dupBtn.title = t('blocks.duplicate_title');
  dupBtn.innerHTML = `<i data-lucide="copy-plus" class="lucide-icon"></i>`;
  dupBtn.addEventListener("click", e => { e.stopPropagation(); callbacks.onDuplicate?.(); });

  const upBtn = document.createElement("button");
  upBtn.type = "button";
  upBtn.className = "block-action-btn";
  upBtn.title = t('blocks.move_up_title');
  upBtn.innerHTML = `<i data-lucide="chevron-up" class="lucide-icon"></i>`;
  upBtn.addEventListener("click", e => { e.stopPropagation(); callbacks.onMoveUp?.(); });

  const downBtn = document.createElement("button");
  downBtn.type = "button";
  downBtn.className = "block-action-btn";
  downBtn.title = t('blocks.move_down_title');
  downBtn.innerHTML = `<i data-lucide="chevron-down" class="lucide-icon"></i>`;
  downBtn.addEventListener("click", e => { e.stopPropagation(); callbacks.onMoveDown?.(); });

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className   = "block-action-btn block-delete-btn";
  delBtn.title       = t('blocks.delete_title');
  delBtn.innerHTML   = `<i data-lucide="trash-2" class="lucide-icon"></i>`;
  delBtn.addEventListener("click", e => { e.stopPropagation(); callbacks.onDelete?.(); });

  actions.append(copyBtn, dupBtn, upBtn, downBtn, delBtn);
  // KEIN createIcons() hier: "shell" ist an dieser Stelle noch nicht im
  // Dokument (renderBlock() baut nur, editor.js haengt spaeter an) - Lucide
  // 1.43 durchsucht beim Aufruf tatsaechlich immer das ganze `document`
  // (die scheinbare `{nodes:[...]}`-Eingrenzung existiert im vendorten
  // Bundle nicht, siehe vendor/VERSIONS.md-Kontext), findet an noch nicht
  // angehaengten Elementen also nichts. editor.js ruft createIcons() zentral
  // NACH dem Anhaengen des kompletten Canvas auf (siehe render()).

  const inner = renderBlockInner(block, callbacks.onUpdate);
  inner.classList.add("block");
  appendScoringBadges(inner, block);
  inner.dataset.blockId   = block.id;
  inner.dataset.chapterId = chapterId;

  shell.appendChild(handle);
  shell.appendChild(actions);
  const lockBadge = unlockBadge(block, callbacks.chapterLabel);
  if (lockBadge) shell.appendChild(lockBadge);
  shell.appendChild(inner);
  return shell;
}

// ── Inner-Renderer ────────────────────────────────────────────────────

function renderBlockInner(block, onUpdate) {
  switch (block.type) {
    case BLOCK_TYPES.TEXT:       return renderText(block, onUpdate);
    case BLOCK_TYPES.HEADING:    return renderHeading(block, onUpdate);
    case BLOCK_TYPES.IMAGE:      return renderImage(block, onUpdate);
    case BLOCK_TYPES.YOUTUBE:    return renderYoutube(block, onUpdate);
    case BLOCK_TYPES.TABLE:      return renderTable(block, onUpdate);
    case BLOCK_TYPES.LIST:       return renderList(block, onUpdate);
    case BLOCK_TYPES.DIVIDER:    return renderDivider();
    case BLOCK_TYPES.LERNZIELE:    return renderLernbox(block, "lernziele",    t('blocks.lernbox.lernziele'),    onUpdate);
    case BLOCK_TYPES.MERKE:        return renderLernbox(block, "merke",        t('blocks.lernbox.merke'),        onUpdate);
    case BLOCK_TYPES.ESELSBRUECKE: return renderLernbox(block, "eselsbruecke", t('blocks.lernbox.eselsbruecke'), onUpdate);
    case BLOCK_TYPES.KLINIK:       return renderKlinik(block, onUpdate);
    case BLOCK_TYPES.INFO:         return renderInfo(block, onUpdate);
    case BLOCK_TYPES.TIPP:         return renderLernbox(block, "tipp",         t('blocks.lernbox.tipp'),         onUpdate);
    case BLOCK_TYPES.AUFGABE:      return renderAufgabe(block, onUpdate);
    case BLOCK_TYPES.MUSKEL:       return renderMuskel(block, onUpdate);
    case BLOCK_TYPES.REFLEXION:    return renderLernbox(block, "reflexion",    t('blocks.lernbox.reflexion'),    onUpdate);
    case BLOCK_TYPES.QUIZ:       return renderQuizBase(block, false, onUpdate);
    case BLOCK_TYPES.QUIZ_MULTI: return renderQuizBase(block, true,  onUpdate);
    case BLOCK_TYPES.TRUE_FALSE: return renderTrueFalse(block, onUpdate);
    case BLOCK_TYPES.LUECKE:     return renderLuecke(block, onUpdate);
    case BLOCK_TYPES.ZUORDNUNG:  return renderZuordnung(block, onUpdate);
    case BLOCK_TYPES.HOTSPOT:    return renderHotspot(block, onUpdate);
    case BLOCK_TYPES.CHECKLISTE: return renderCheckliste(block, onUpdate);
    case BLOCK_TYPES.AUSWERTUNG: return renderAuswertung(block, onUpdate);
    default: {
      const el = document.createElement("div");
      el.textContent = t('blocks.unknown', { type: block.type });
      return el;
    }
  }
}

// ── Basis-Content-Typen ───────────────────────────────────────────────

function renderText(block, onUpdate) {
  const el = document.createElement("p");
  el.innerHTML       = sanitizeRichText(block.content || "");
  el.contentEditable = "true";
  el.spellcheck      = true;
  withPlaceholder(el, t('blocks.ph.text'));
  onBlurSave(el, (opts) => onUpdate?.({ content: el.innerHTML }, opts));
  return el;
}

function renderHeading(block, onUpdate) {
  const level = Math.max(1, Math.min(3, block.level || 2));
  const el = document.createElement(`h${level}`);
  el.innerHTML       = sanitizeRichText(block.content || "");
  el.contentEditable = "true";
  withPlaceholder(el, t('blocks.ph.heading'));
  onBlurSave(el, (opts) => onUpdate?.({ content: el.innerHTML }, opts));
  return el;
}

function renderImage(block, onUpdate) {
  const el     = document.createElement("figure");
  const setImg = url => onUpdate?.({ src: url });

  if (block.src) {
    makeDragDropZone(el, setImg);

    const imgWrap = document.createElement("div");
    imgWrap.className = "img-resize-wrap";
    const w = block.width || 100;
    imgWrap.style.width = w + "%";

    const img = document.createElement("img");
    resolveImgSrc(img, block.src);
    img.alt       = effectiveImageAlt(block);
    img.className = "img-resizable";
    imgWrap.appendChild(img);

    // Resize-Handle rechts
    const resizeHandle = document.createElement("div");
    resizeHandle.className = "img-resize-handle";
    imgWrap.appendChild(resizeHandle);

    // Width-Label beim Ziehen
    const label = document.createElement("div");
    label.className = "img-resize-label";
    label.textContent = w + "%";
    imgWrap.appendChild(label);

    resizeHandle.addEventListener("mousedown", e => {
      e.preventDefault();
      e.stopPropagation();
      const startX       = e.clientX;
      const containerW   = el.getBoundingClientRect().width;
      const startWidthPx = imgWrap.getBoundingClientRect().width;
      imgWrap.classList.add("img-resize-wrap--dragging");

      const onMove = mv => {
        const delta   = mv.clientX - startX;
        const newW    = Math.round(Math.min(100, Math.max(20, (startWidthPx + delta) / containerW * 100)));
        imgWrap.style.width    = newW + "%";
        label.textContent = newW + "%";
      };
      const onUp = () => {
        imgWrap.classList.remove("img-resize-wrap--dragging");
        const finalW = Math.round(parseFloat(imgWrap.style.width));
        onUpdate?.({ width: finalW });
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });

    el.appendChild(imgWrap);

    const cap = document.createElement("figcaption");
    cap.innerHTML       = sanitizeRichText(block.caption || "");
    cap.contentEditable = "true";
    withPlaceholder(cap, t('blocks.ph.caption'));
    onBlurSave(cap, (opts) => onUpdate?.({ caption: cap.innerHTML }, opts));
    el.appendChild(cap);
  } else {
    el.classList.add("drop-zone");
    makeDragDropZone(el, setImg);
    el.appendChild(buildImageForm(setImg));
  }
  return el;
}

function renderYoutube(block, onUpdate) {
  const el = document.createElement("div");
  const id = block.url ? extractYoutubeId(block.url) : null;
  if (id) {
    const iframe = document.createElement("iframe");
    iframe.width  = "100%";
    iframe.height = "360";
    iframe.src    = `https://www.youtube.com/embed/${id}`;
    iframe.setAttribute("frameborder", "0");
    iframe.setAttribute("allowfullscreen", "");
    iframe.style.cssText = "border-radius:8px;display:block";
    el.appendChild(iframe);
  } else {
    el.appendChild(buildUrlForm("YouTube-URL", block.url || "", url => onUpdate?.({ url })));
  }
  return el;
}

function renderTable(block, onUpdate) {
  const wrap = document.createElement("div");
  wrap.className = "table-wrap";

  const el = document.createElement("table");
  el.className = "editor-table";

  function getRows() {
    return [...el.querySelectorAll("tr")].map(tr =>
      [...tr.querySelectorAll("th,td")].map(c => c.innerHTML)
    );
  }

  function buildCell(content, isHeader) {
    const cell = document.createElement(isHeader ? "th" : "td");
    cell.innerHTML       = sanitizeRichText(content || "");
    cell.contentEditable = "true";
    withPlaceholder(cell, "…");
    onBlurSave(cell, (opts) => onUpdate?.({ rows: getRows() }, opts));
    return cell;
  }

  block.rows.forEach((row, i) => {
    const tr = document.createElement("tr");
    row.forEach(cell => tr.appendChild(buildCell(cell, i === 0)));
    el.appendChild(tr);
  });

  wrap.appendChild(el);

  const controls = document.createElement("div");
  controls.className = "table-controls";

  function tableBtn(label, danger, onClick) {
    const btn = document.createElement("button");
    btn.className   = `btn table-btn${danger ? " table-btn--del" : ""}`;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  controls.appendChild(tableBtn(t('blocks.table.add_row'), false, () => {
    const rows = getRows();
    onUpdate?.({ rows: [...rows, Array(rows[0]?.length || 2).fill("")] });
  }));
  controls.appendChild(tableBtn(t('blocks.table.add_col'), false, () => {
    onUpdate?.({ rows: getRows().map(r => [...r, ""]) });
  }));
  controls.appendChild(tableBtn(t('blocks.table.del_row'), true, () => {
    const rows = getRows();
    if (rows.length > 1) onUpdate?.({ rows: rows.slice(0, -1) });
  }));
  controls.appendChild(tableBtn(t('blocks.table.del_col'), true, () => {
    const rows = getRows();
    if (rows[0]?.length > 1) onUpdate?.({ rows: rows.map(r => r.slice(0, -1)) });
  }));

  wrap.appendChild(controls);
  return wrap;
}

function renderList(block, onUpdate) {
  const el = document.createElement(block.ordered ? "ol" : "ul");
  block.items.forEach(item => {
    const li = document.createElement("li");
    li.innerHTML       = sanitizeRichText(item);
    li.contentEditable = "true";
    onBlurSave(li, opts => {
      const newItems = [...el.querySelectorAll("li")].map(l => l.innerHTML);
      onUpdate?.({ items: newItems }, opts);
    });
    el.appendChild(li);
  });
  return el;
}

function renderDivider() {
  return document.createElement("hr");
}

function renderLernbox(block, cssClass, label, onUpdate) {
  const el = document.createElement("div");
  el.className = `atm-${cssClass}`;
  const lbl = document.createElement("strong");
  lbl.textContent = label;
  const body = document.createElement("div");
  body.innerHTML       = sanitizeRichText(block.content || "");
  body.contentEditable = "true";
  withPlaceholder(body, t('blocks.ph.content'));
  onBlurSave(body, (opts) => onUpdate?.({ content: body.innerHTML }, opts));
  el.appendChild(lbl);
  el.appendChild(body);
  return el;
}

function renderAufgabe(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-aufgabe";
  const lbl = document.createElement("strong");
  lbl.textContent = t('blocks.lernbox.aufgabe');
  const body = document.createElement("div");
  body.innerHTML       = sanitizeRichText(block.content || "");
  body.contentEditable = "true";
  withPlaceholder(body, t('blocks.ph.task'));
  onBlurSave(body, (opts) => onUpdate?.({ content: body.innerHTML }, opts));

  const solLbl = document.createElement("div");
  solLbl.className   = "aufgabe-sol-label";
  solLbl.textContent = t('blocks.solution_label');
  const sol = document.createElement("div");
  sol.innerHTML       = sanitizeRichText(block.solution || "");
  sol.contentEditable = "true";
  sol.className       = "aufgabe-sol-body";
  withPlaceholder(sol, t('blocks.ph.solution'));
  onBlurSave(sol, (opts) => onUpdate?.({ solution: sol.innerHTML }, opts));

  el.appendChild(lbl);
  el.appendChild(body);
  el.appendChild(solLbl);
  el.appendChild(sol);
  return el;
}

function renderKlinik(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-klinik";
  const lbl = document.createElement("strong");
  lbl.textContent = t('blocks.lernbox.klinik');
  const titleInp = document.createElement("input");
  titleInp.className   = "lernbox-title-input";
  titleInp.placeholder = t('blocks.ph.clinical_title');
  titleInp.value       = block.title || "";
  titleInp.addEventListener("blur", (opts) => onUpdate?.({ title: titleInp.value }, opts));
  const body = document.createElement("div");
  body.innerHTML       = sanitizeRichText(block.content || "");
  body.contentEditable = "true";
  withPlaceholder(body, t('blocks.ph.clinical_content'));
  onBlurSave(body, (opts) => onUpdate?.({ content: body.innerHTML }, opts));
  el.appendChild(lbl);
  el.appendChild(titleInp);
  el.appendChild(body);
  return el;
}

function renderInfo(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-info";
  const lbl = document.createElement("strong");
  lbl.textContent = t('blocks.lernbox.info');
  const titleInp = document.createElement("input");
  titleInp.className   = "lernbox-title-input";
  titleInp.placeholder = t('blocks.ph.info_title');
  titleInp.value       = block.title || "";
  titleInp.addEventListener("blur", (opts) => onUpdate?.({ title: titleInp.value }, opts));
  const body = document.createElement("div");
  body.innerHTML       = sanitizeRichText(block.content || "");
  body.contentEditable = "true";
  withPlaceholder(body, t('blocks.ph.info_content'));
  onBlurSave(body, (opts) => onUpdate?.({ content: body.innerHTML }, opts));
  el.appendChild(lbl);
  el.appendChild(titleInp);
  el.appendChild(body);
  return el;
}

function renderMuskel(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-muskel";

  const nameEl = document.createElement("div");
  nameEl.className       = "muskel-name";
  nameEl.innerHTML       = sanitizeRichText(block.name || "");
  nameEl.contentEditable = "true";
  withPlaceholder(nameEl, t('blocks.ph.muscle_name'));
  onBlurSave(nameEl, (opts) => onUpdate?.({ name: nameEl.innerHTML }, opts));
  el.appendChild(nameEl);

  const dl = document.createElement("dl");
  dl.className = "muskel-grid";
  [
    ["ursprung",    t('blocks.muskel.ursprung')],
    ["ansatz",      t('blocks.muskel.ansatz')],
    ["funktion",    t('blocks.muskel.funktion')],
    ["innervation", t('blocks.muskel.innervation')],
  ].forEach(([key, label]) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.innerHTML       = sanitizeRichText(block[key] || "");
    dd.contentEditable = "true";
    withPlaceholder(dd, t('blocks.ph.muskel_field', { label }));
    onBlurSave(dd, (opts) => onUpdate?.({ [key]: dd.innerHTML }, opts));
    dl.appendChild(dt);
    dl.appendChild(dd);
  });
  el.appendChild(dl);
  return el;
}

// ── Interaktions-Blöcke ───────────────────────────────────────────────

/**
 * Aufklappbares Rich-Text-Feld für Antwort-Feedback (Schritt 14a).
 *
 * Bewusst <details>/<summary> statt eines Umschaltknopfes: Die
 * Fokus-Wiederherstellung in editor/editor.js indiziert pro Blockhülle einmal
 * die Felder (`input, textarea, [contenteditable]`) und einmal die <button>.
 * Ein Knopf je Antwortzeile würde beides verschieben; <summary> ist keines von
 * beidem, und das Textfeld bleibt auch zugeklappt im DOM - die Reihenfolge
 * bleibt damit über jedes Neuzeichnen stabil.
 *
 * @param {string} html vorhandener Feedbacktext
 * @param {string} summaryText Beschriftung der Klappe
 * @param {string} placeholder
 * @param {(html: string, opts: object) => void} onSave
 * @returns {HTMLDetailsElement}
 */
function feedbackField(html, summaryText, placeholder, onSave, kind) {
  const details = document.createElement("details");
  details.className = `quiz-fb quiz-fb--${kind}`;
  if (html) details.open = true;

  const summary = document.createElement("summary");
  summary.textContent = summaryText;
  details.appendChild(summary);

  // Die Art steht auch am Textfeld: Speicherfunktionen sammeln ihre Liste per
  // Klasse aus dem DOM, und eine Antwortzeile traegt zwei Klappen
  // (Rueckmeldung und Tipp), die sich dabei nicht vermischen duerfen.
  const text = document.createElement("div");
  text.className       = `quiz-fb-text quiz-fb-text--${kind}`;
  text.innerHTML       = sanitizeRichText(html || "");
  text.contentEditable = "true";
  withPlaceholder(text, placeholder);
  onBlurSave(text, opts => onSave(text.innerHTML, opts));
  details.appendChild(text);
  return details;
}

/**
 * Liest die Texte einer Klappen-Art zeilenweise aus dem DOM statt Indizes zu
 * merken - sonst schreibt ein spaeter verschobener Block in den falschen Eintrag.
 */
function collectFieldList(container, kind) {
  return trimTrailingEmpty([...container.querySelectorAll(`.quiz-fb-text--${kind}`)].map(n => n.innerHTML));
}

/** Begründung zur ganzen Frage - für jeden Fragetyp gleich. */
function appendExplanationField(el, block, onUpdate) {
  el.appendChild(feedbackField(
    block.explanation,
    t('blocks.quiz.explanation'),
    t('blocks.ph.explanation'),
    (html, opts) => onUpdate?.({ explanation: html }, opts),
    "exp"
  ));
}

/** Allgemeiner Tipp vor dem zweiten Versuch - für jeden Fragetyp gleich. */
function appendHintField(el, block, onUpdate) {
  el.appendChild(feedbackField(
    block.hint,
    t('blocks.quiz.hint'),
    t('blocks.ph.hint'),
    (html, opts) => onUpdate?.({ hint: html }, opts),
    "hint"
  ));
}

/** Bewusst als letztes Bedienelement: die Fokus-Wiederherstellung zaehlt Felder per Index. */
function appendShuffleToggle(el, block, onUpdate) {
  const label = document.createElement("label");
  label.className = "quiz-shuffle";
  const box = document.createElement("input");
  box.type    = "checkbox";
  box.checked = !!block.shuffle;
  box.addEventListener("change", () => onUpdate?.({ shuffle: box.checked }));
  label.appendChild(box);
  label.appendChild(document.createTextNode(t('blocks.quiz.shuffle')));
  el.appendChild(label);
}

function renderQuizBase(block, multi, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-quiz";
  el.innerHTML = `<strong>${multi ? t('blocks.quiz.mc_multi') : t('blocks.quiz.mc_single')}</strong>`;

  const q = document.createElement("div");
  q.className       = "quiz-question";
  q.innerHTML       = sanitizeRichText(block.question || "");
  q.contentEditable = "true";
  withPlaceholder(q, t('blocks.ph.question'));
  onBlurSave(q, (opts) => onUpdate?.({ question: q.innerHTML }, opts));
  el.appendChild(q);

  const opts = document.createElement("div");
  opts.className = "quiz-options";
  block.options.forEach((opt, i) => {
    const row        = document.createElement("div");
    row.className    = "quiz-option-row";
    const correctArr = multi ? (block.correct || []) : [block.correct];
    const isCorrect  = correctArr.includes(i);

    const marker = document.createElement("span");
    marker.className  = `quiz-option-marker${isCorrect ? " quiz-option-marker--correct" : ""}`;
    marker.textContent = multi ? (isCorrect ? "☑" : "☐") : (isCorrect ? "◉" : "○");
    marker.title = isCorrect ? t('blocks.quiz.correct_title') : t('blocks.quiz.incorrect_title');
    marker.addEventListener("click", () => {
      if (multi) {
        const cur = [...(block.correct || [])];
        const idx = cur.indexOf(i);
        if (idx === -1) cur.push(i); else cur.splice(idx, 1);
        onUpdate?.({ correct: cur });
      } else {
        onUpdate?.({ correct: i });
      }
    });

    const text = document.createElement("span");
    text.className       = "quiz-option-text";
    text.innerHTML       = sanitizeRichText(opt || "");
    text.contentEditable = "true";
    withPlaceholder(text, t('blocks.ph.option'));
    onBlurSave(text, saveOpts => {
      const newOpts = [...opts.querySelectorAll(".quiz-option-text")].map(t => t.innerHTML);
      onUpdate?.({ options: newOpts }, saveOpts);
    });

    row.appendChild(marker);
    row.appendChild(text);
    row.appendChild(feedbackField(
      (block.optionFeedback || [])[i],
      t('blocks.quiz.option_feedback'),
      t('blocks.ph.option_feedback'),
      (_html, saveOpts) => onUpdate?.({ optionFeedback: collectFieldList(opts, "opt") }, saveOpts),
      "opt"
    ));
    row.appendChild(feedbackField(
      (block.optionHints || [])[i],
      t('blocks.quiz.option_hint'),
      t('blocks.ph.option_hint'),
      (_html, saveOpts) => onUpdate?.({ optionHints: collectFieldList(opts, "opthint") }, saveOpts),
      "opthint"
    ));
    opts.appendChild(row);
  });
  el.appendChild(opts);
  appendExplanationField(el, block, onUpdate);
  appendHintField(el, block, onUpdate);
  appendShuffleToggle(el, block, onUpdate);
  return el;
}

function renderTrueFalse(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-quiz";
  el.innerHTML = `<strong>${t('blocks.quiz.true_false')}</strong>`;

  const stmt = document.createElement("div");
  stmt.className       = "quiz-question";
  stmt.innerHTML       = sanitizeRichText(block.statement || "");
  stmt.contentEditable = "true";
  withPlaceholder(stmt, t('blocks.ph.statement'));
  onBlurSave(stmt, (opts) => onUpdate?.({ statement: stmt.innerHTML }, opts));
  el.appendChild(stmt);

  const btns = document.createElement("div");
  btns.className = "tf-buttons";
  [[t('blocks.quiz.true'), true], [t('blocks.quiz.false'), false]].forEach(([label, val]) => {
    const btn = document.createElement("button");
    btn.className   = `tf-btn${block.correct === val ? " tf-btn--active" : ""}`;
    btn.textContent = label;
    btn.addEventListener("click", (opts) => onUpdate?.({ correct: val }, opts));
    btns.appendChild(btn);
  });
  el.appendChild(btns);
  appendExplanationField(el, block, onUpdate);
  appendHintField(el, block, onUpdate);
  return el;
}

function renderLuecke(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-quiz";
  el.innerHTML = `<strong>${t('blocks.quiz.gap_title')}</strong>`;

  const hint = document.createElement("div");
  hint.className   = "luecke-hint";
  hint.textContent = t('blocks.quiz.gap_hint');
  el.appendChild(hint);

  const textEl = document.createElement("div");
  textEl.className       = "quiz-question";
  textEl.innerHTML       = sanitizeRichText(block.text || "");
  textEl.contentEditable = "true";
  withPlaceholder(textEl, t('blocks.ph.gap_text'));
  onBlurSave(textEl, opts => {
    const t = textEl.innerHTML;
    const blanks = (t.match(/___/g) || []).map((_, i) => block.blanks?.[i] || "");
    onUpdate?.({ text: t, blanks }, opts);
  });
  el.appendChild(textEl);

  const answers = document.createElement("div");
  answers.className = "luecke-answers";
  (block.blanks || []).forEach((ans, i) => {
    const row = document.createElement("div");
    row.className = "luecke-answer-row";
    const lbl = document.createElement("span");
    lbl.textContent = t('blocks.quiz.gap_label', { n: i + 1 });
    const inp = document.createElement("span");
    inp.contentEditable = "true";
    inp.className       = "luecke-answer-input";
    inp.textContent     = ans;
    onBlurSave(inp, opts => {
      const newBlanks = [...answers.querySelectorAll(".luecke-answer-input")]
        .map(x => x.textContent.trim());
      onUpdate?.({ blanks: newBlanks }, opts);
    });
    row.appendChild(lbl);
    row.appendChild(inp);
    answers.appendChild(row);
  });
  el.appendChild(answers);
  appendExplanationField(el, block, onUpdate);
  appendHintField(el, block, onUpdate);
  return el;
}

function renderZuordnung(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-quiz";
  el.innerHTML = `<strong>${t('blocks.quiz.matching')}</strong>`;

  const grid = document.createElement("div");
  grid.className = "zuordnung-grid";
  (block.pairs || []).forEach(pair => {
    const row = document.createElement("div");
    row.className = "zuordnung-row";

    const left = document.createElement("span");
    left.contentEditable = "true";
    left.className       = "zuordnung-cell";
    left.innerHTML       = sanitizeRichText(pair.left || "");
    withPlaceholder(left, t('blocks.ph.left'));

    const arrow = document.createElement("span");
    arrow.className   = "zuordnung-arrow";
    arrow.textContent = "→";

    const right = document.createElement("span");
    right.contentEditable = "true";
    right.className       = "zuordnung-cell";
    right.innerHTML       = sanitizeRichText(pair.right || "");
    withPlaceholder(right, t('blocks.ph.right'));

    const savePairs = opts => {
      const newPairs = [...grid.querySelectorAll(".zuordnung-row")].map(r => {
        const cells = r.querySelectorAll(".zuordnung-cell");
        return { left: cells[0].innerHTML, right: cells[1].innerHTML };
      });
      onUpdate?.({ pairs: newPairs }, opts);
    };
    onBlurSave(left, savePairs);
    onBlurSave(right, savePairs);

    row.appendChild(left);
    row.appendChild(arrow);
    row.appendChild(right);
    row.appendChild(feedbackField(
      (block.pairHints || [])[grid.children.length],
      t('blocks.quiz.pair_hint'),
      t('blocks.ph.option_hint'),
      (_html, saveOpts) => onUpdate?.({ pairHints: collectFieldList(grid, "pairhint") }, saveOpts),
      "pairhint"
    ));
    grid.appendChild(row);
  });
  el.appendChild(grid);
  appendExplanationField(el, block, onUpdate);
  appendHintField(el, block, onUpdate);
  return el;
}

/**
 * Checkliste – Punkte, die der Lernende im Export selbst abhakt.
 *
 * Im Editor sind die Kästchen bewusst nicht klickbar: hier wird der Text
 * geschrieben, abgehakt wird erst im Kurs. Zeilen lassen sich anlegen und
 * entfernen – ohne das bliebe die Liste bei einem Punkt stehen.
 */
function renderCheckliste(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-checkliste";

  const lbl = document.createElement("strong");
  lbl.textContent = t('blocks.checkliste.label');
  el.appendChild(lbl);

  const title = document.createElement("div");
  title.className       = "checkliste-title";
  title.innerHTML       = sanitizeRichText(block.title || "");
  title.contentEditable = "true";
  withPlaceholder(title, t('blocks.ph.checkliste_title'));
  onBlurSave(title, (opts) => onUpdate?.({ title: title.innerHTML }, opts));
  el.appendChild(title);

  const list = document.createElement("div");
  list.className = "checkliste-items";

  const save = opts => onUpdate?.({
    items: [...list.querySelectorAll(".checkliste-text")].map(i => i.innerHTML),
  }, opts);

  const items = block.items?.length ? block.items : [""];
  items.forEach((item, i) => list.appendChild(makeRow(item, i)));

  function makeRow(item, index) {
    const row = document.createElement("div");
    row.className = "checkliste-row";

    const box = document.createElement("span");
    box.className   = "checkliste-box";
    box.textContent = "☐";
    box.title       = t('blocks.checkliste.box_title');

    const text = document.createElement("span");
    text.className       = "checkliste-text";
    text.innerHTML       = sanitizeRichText(item || "");
    text.contentEditable = "true";
    withPlaceholder(text, t('blocks.ph.checkliste_item'));
    onBlurSave(text, save);

    // Enter am Zeilenende legt den nächsten Punkt an – wie in jeder Liste
    text.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.shiftKey) return;
      e.preventDefault();
      text.blur();
      const current = [...list.querySelectorAll(".checkliste-text")].map(i => i.innerHTML);
      const at = [...list.querySelectorAll(".checkliste-row")].indexOf(row) + 1;
      current.splice(at, 0, "");
      onUpdate?.({ items: current });
    });

    const del = document.createElement("button");
    del.className   = "checkliste-del";
    del.textContent = "×";
    del.title       = t('blocks.checkliste.remove_title');
    del.addEventListener("click", () => {
      const rest = [...list.querySelectorAll(".checkliste-text")].map(i => i.innerHTML);
      rest.splice([...list.querySelectorAll(".checkliste-row")].indexOf(row), 1);
      onUpdate?.({ items: rest.length ? rest : [""] });
    });

    row.appendChild(box);
    row.appendChild(text);
    row.appendChild(del);
    return row;
  }

  el.appendChild(list);

  const add = document.createElement("button");
  add.className   = "checkliste-add";
  add.textContent = t('blocks.checkliste.add');
  add.addEventListener("click", () => {
    const current = [...list.querySelectorAll(".checkliste-text")].map(i => i.innerHTML);
    onUpdate?.({ items: [...current, ""] });
  });
  el.appendChild(add);

  return el;
}

/**
 * Freischaltung (Schritt 14d) als Marke über dem Block - außerhalb des
 * Blockinhalts, der bei Text-Blöcken selbst editierbar ist. Bearbeitet wird
 * sie im Eigenschaften-Panel (editor/page-settings.js).
 * @param {object} block
 * @param {(chapterId: string) => string|null} [chapterLabel]
 * @returns {HTMLElement|null}
 */
function unlockBadge(block, chapterLabel) {
  if (!block.unlockAfter) return null;
  const badge = document.createElement("div");
  badge.className = "block-unlock-badge";
  const label = chapterLabel?.(block.unlockAfter);
  badge.textContent = label
    ? t('blocks.unlock_badge', { chapter: label })
    : t('blocks.unlock_badge_missing');
  return badge;
}

/**
 * Lernrückmeldung (Schritt 14c). Im Editor nur Einleitungstext und ein
 * Hinweis, was im Kurs an dieser Stelle erscheint - die Auswertung selbst
 * entsteht erst aus den Antworten der Lernenden (exporter/quiz-runtime.js).
 */
function renderAuswertung(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-auswertung";

  const lbl = document.createElement("strong");
  lbl.textContent = t('blocks.auswertung.label');
  el.appendChild(lbl);

  const intro = document.createElement("div");
  intro.className       = "auswertung-intro";
  intro.innerHTML       = sanitizeRichText(block.content || "");
  intro.contentEditable = "true";
  withPlaceholder(intro, t('blocks.ph.auswertung'));
  onBlurSave(intro, opts => onUpdate?.({ content: intro.innerHTML }, opts));
  el.appendChild(intro);

  const note = document.createElement("p");
  note.className   = "auswertung-note";
  note.textContent = t('blocks.auswertung.note');
  el.appendChild(note);
  return el;
}

/**
 * Wertung und Lernbereich einer Frage als Marke unter dem Typnamen. Bearbeitet
 * werden beide im Eigenschaften-Panel (editor/page-settings.js). Nur Text,
 * keine Bedienelemente - die Fokus-Wiederherstellung zählt Felder per Index.
 */
function appendScoringBadges(inner, block) {
  if (!QUESTION_BLOCK_TYPES.has(block.type)) return;
  const scoring = scoringOf(block);
  const area = (block.area || "").trim();
  if (scoring === SCORING.GRADED && !area) return;

  const wrap = document.createElement("span");
  wrap.className = "quiz-badges";
  const badge = (text, kind) => {
    const b = document.createElement("span");
    b.className   = `quiz-badge quiz-badge--${kind}`;
    b.textContent = text;
    wrap.appendChild(b);
  };
  if (scoring !== SCORING.GRADED) badge(t(`blocks.quiz.scoring_${scoring}`), scoring);
  if (area) badge(area, "area");

  const label = inner.querySelector(":scope > strong");
  if (label) label.after(wrap);
  else inner.prepend(wrap);
}

function renderHotspot(block, onUpdate) {
  const el = document.createElement("div");
  el.className = "atm-quiz";
  el.appendChild(Object.assign(document.createElement("strong"), { textContent: t('blocks.quiz.hotspot') }));

  const q = document.createElement("div");
  q.className       = "quiz-question";
  q.innerHTML       = sanitizeRichText(block.question || "");
  q.contentEditable = "true";
  withPlaceholder(q, t('blocks.ph.hotspot_q'));
  onBlurSave(q, (opts) => onUpdate?.({ question: q.innerHTML }, opts));
  el.appendChild(q);

  if (!block.src) {
    const setImg = url => onUpdate?.({ src: url });
    el.classList.add("drop-zone");
    makeDragDropZone(el, setImg);
    el.appendChild(buildImageForm(setImg));
    appendExplanationField(el, block, onUpdate);
    appendHintField(el, block, onUpdate);
    return el;
  }

  // ── Bild + Hotspot-Editor ────────────────────────────────────────
  let editMode = false;
  let hotspots = JSON.parse(JSON.stringify(block.hotspots || []));
  let correct  = block.correct || null;

  const wrap = document.createElement("div");
  wrap.className = "hotspot-wrap";

  const imgWrap = document.createElement("div");
  imgWrap.className = "img-resize-wrap";
  imgWrap.style.width = (block.width || 100) + "%";

  const img = document.createElement("img");
  resolveImgSrc(img, block.src);
  img.draggable = false;
  img.className = "hotspot-img img-resizable";
  imgWrap.appendChild(img);

  // Resize handle
  const resizeHandle = document.createElement("div");
  resizeHandle.className = "img-resize-handle";
  imgWrap.appendChild(resizeHandle);

  const label = document.createElement("div");
  label.className   = "img-resize-label";
  label.textContent = (block.width || 100) + "%";
  imgWrap.appendChild(label);

  resizeHandle.addEventListener("mousedown", e => {
    e.preventDefault(); e.stopPropagation();
    const startX      = e.clientX;
    const containerW  = el.getBoundingClientRect().width;
    const startWidthPx = imgWrap.getBoundingClientRect().width;
    imgWrap.classList.add("img-resize-wrap--dragging");
    const onMove = mv => {
      const delta = mv.clientX - startX;
      const newW  = Math.round(Math.min(100, Math.max(20, (startWidthPx + delta) / containerW * 100)));
      imgWrap.style.width  = newW + "%";
      label.textContent    = newW + "%";
    };
    const onUp = () => {
      imgWrap.classList.remove("img-resize-wrap--dragging");
      const finalW = Math.round(parseFloat(imgWrap.style.width));
      onUpdate?.({ hotspots, correct, width: finalW });
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup",   onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup",   onUp);
  });

  wrap.appendChild(imgWrap);

  function save() {
    onUpdate?.({ hotspots, correct, width: Math.round(parseFloat(imgWrap.style.width)) });
  }

  function renderDots() {
    imgWrap.querySelectorAll(".hotspot-dot, .hotspot-del").forEach(d => d.remove());
    hotspots.forEach((hs, i) => {
      const dot = document.createElement("div");
      dot.className = "hotspot-dot" + (hs.id === correct ? " hotspot-dot--correct" : "");
      dot.style.cssText = `left:${hs.x}%;top:${hs.y}%`;
      dot.title = hs.label || `Hotspot ${i + 1}`;

      const num = document.createElement("span");
      num.textContent = i + 1;
      dot.appendChild(num);

      let dragged = false;

      if (editMode) {
        dot.style.cursor = "grab";
        dot.addEventListener("mousedown", e => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation();
          dragged = false;
          const startX = e.clientX, startY = e.clientY;
          dot.style.cursor = "grabbing";
          const onMove = mv => {
            const dx = mv.clientX - startX, dy = mv.clientY - startY;
            if (!dragged && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) dragged = true;
            if (!dragged) return;
            const rect = imgWrap.getBoundingClientRect();
            const curX = Math.round(Math.min(100, Math.max(0, (mv.clientX - rect.left) / rect.width  * 100)) * 10) / 10;
            const curY = Math.round(Math.min(100, Math.max(0, (mv.clientY - rect.top)  / rect.height * 100)) * 10) / 10;
            hs.x = curX; hs.y = curY;
            dot.style.left = curX + "%";
            dot.style.top  = curY + "%";
            const delEl = imgWrap.querySelector(`.hotspot-del[data-id="${hs.id}"]`);
            if (delEl) { delEl.style.left = curX + "%"; delEl.style.top = curY + "%"; }
          };
          const onUp = () => {
            dot.style.cursor = "grab";
            if (dragged) { save(); renderDots(); }
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup",   onUp);
          };
          document.addEventListener("mousemove", onMove);
          document.addEventListener("mouseup",   onUp);
        });
      }

      dot.addEventListener("click", e => {
        e.stopPropagation();
        if (editMode && dragged) { dragged = false; return; }
        correct = hs.id;
        save();
        renderDots();
      });

      if (editMode) {
        const del = document.createElement("button");
        del.dataset.id = hs.id;
        del.className   = "hotspot-del";
        del.textContent = "×";
        del.title       = t('blocks.hotspot.remove_title');
        del.style.cssText = `left:${hs.x}%;top:${hs.y}%`;
        del.addEventListener("click", e => {
          e.stopPropagation();
          hotspots = hotspots.filter(h => h.id !== hs.id);
          if (correct === hs.id) correct = hotspots[0]?.id ?? null;
          save();
          renderDots();
        });
        imgWrap.appendChild(del);
      }

      imgWrap.appendChild(dot);
    });
  }

  // Klick auf Bild → Hotspot setzen (nur im Edit-Modus)
  img.addEventListener("click", e => {
    if (!editMode) return;
    if (imgWrap.querySelector(".hotspot-popup")) return; // schon offen
    const rect = imgWrap.getBoundingClientRect();
    const xPct = Math.round(((e.clientX - rect.left) / rect.width  * 100) * 10) / 10;
    const yPct = Math.round(((e.clientY - rect.top)  / rect.height * 100) * 10) / 10;

    const popup = document.createElement("div");
    popup.className = "hotspot-popup";
    popup.style.cssText = `left:${xPct}%;top:${yPct}%`;

    const input = document.createElement("input");
    input.type        = "text";
    input.placeholder = t('blocks.ph.hotspot_label');
    input.className   = "hotspot-popup-input";

    const confirmBtn = document.createElement("button");
    confirmBtn.className   = "hotspot-popup-btn hotspot-popup-btn--confirm";
    confirmBtn.textContent = "✓";
    confirmBtn.title       = t('blocks.hotspot.confirm_title');

    const cancelBtn = document.createElement("button");
    cancelBtn.className   = "hotspot-popup-btn hotspot-popup-btn--cancel";
    cancelBtn.textContent = "×";
    cancelBtn.title       = t('blocks.hotspot.cancel_title');

    popup.appendChild(input);
    popup.appendChild(confirmBtn);
    popup.appendChild(cancelBtn);
    imgWrap.appendChild(popup);
    input.focus();

    const confirm = () => {
      popup.remove();
      const hs = { id: uid("hs"), x: xPct, y: yPct, r: 16, label: input.value.trim() };
      hotspots.push(hs);
      if (!correct) correct = hs.id;
      save();
      renderDots();
    };
    confirmBtn.addEventListener("click", e => { e.stopPropagation(); confirm(); });
    cancelBtn.addEventListener("click",  e => { e.stopPropagation(); popup.remove(); });
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") confirm();
      if (e.key === "Escape") popup.remove();
    });
  });

  renderDots();
  el.appendChild(wrap);

  // ── Toolbar ──────────────────────────────────────────────────────
  const toolbar = document.createElement("div");
  toolbar.className = "hotspot-toolbar";

  const editBtn = document.createElement("button");
  editBtn.className   = "btn btn-small";
  editBtn.textContent = t('blocks.hotspot.edit_btn');
  editBtn.addEventListener("click", () => {
    editMode = !editMode;
    editBtn.textContent = editMode ? t('blocks.hotspot.done_btn') : t('blocks.hotspot.edit_btn');
    wrap.classList.toggle("hotspot-wrap--edit", editMode);
    renderDots();
  });

  const hint = document.createElement("span");
  hint.className = "hotspot-hint";
  hint.textContent = t('blocks.hotspot.hint');

  toolbar.appendChild(editBtn);
  toolbar.appendChild(hint);
  el.appendChild(toolbar);

  appendExplanationField(el, block, onUpdate);
  appendHintField(el, block, onUpdate);
  // Tipp je Punkt: gilt, wenn genau dieser Punkt falsch angeklickt wird.
  hotspots.forEach((hs, i) => {
    el.appendChild(feedbackField(
      hs.hint,
      t('blocks.hotspot.spot_hint', { n: i + 1 }),
      t('blocks.ph.option_hint'),
      (html, saveOpts) => {
        const target = hotspots.find(h => h.id === hs.id);
        if (target) target.hint = html;
        onUpdate?.({ hotspots }, saveOpts);
      },
      "spothint"
    ));
  });
  return el;
}

// ── Helpers ───────────────────────────────────────────────────────────

function withPlaceholder(el, text) {
  el.dataset.placeholder = text;
  const sync = () =>
    el.classList.toggle("is-empty", !el.innerHTML || el.innerHTML === "<br>");
  el.addEventListener("input", sync);
  el.addEventListener("blur",  sync);
  sync();
}

/**
 * Verdrahtet ein contenteditable-Feld fuer sicheres, laufendes Speichern:
 *
 * - "input" (jeder Tastendruck): fn({quiet:true}) patcht das Kursmodell
 *   sofort still (kein Editor-Rebuild, siehe editor/editor.js#patchBlock) -
 *   State.getCourse() ist dadurch immer aktuell, auch ohne blur (behebt F03:
 *   "Text kann trotz Speicheranzeige noch ungesichert sein"). Bewusst OHNE
 *   erneutes sanitizeRichText(): Tippen selbst kann kein gefaehrliches HTML
 *   erzeugen, das deckt bereits attachRichTextPaste() (Einfuegen) und der
 *   Blur-Schritt hier ab - DOMPurify bei jedem Zeichen liefe unnoetig und
 *   koennte den Cursor durch Normalisierung der Zwischenablage-HTML stoeren.
 * - "blur": Bereinigen (deckt auch Drag&Drop von HTML ab, nicht nur Paste)
 *   und finaler, voll reaktiver Commit per fn({quiet:false}) - schliesst die
 *   Undo-Gruppe der vorangegangenen stillen Patches ab.
 *
 * Einziger Ort, an dem alle contenteditable-Felder in dieser Datei ihren
 * Wert committen (siehe F01/F03/F12).
 */
function onBlurSave(el, fn) {
  attachRichTextPaste(el);
  el.addEventListener("input", () => fn({ quiet: true }));
  el.addEventListener("blur", () => {
    if (el.innerHTML === "<br>") el.innerHTML = "";
    el.innerHTML = sanitizeRichText(el.innerHTML);
    fn({ quiet: false });
  });
}

/**
 * Ersetzt das Standard-Paste-Verhalten: HTML aus der Zwischenablage wird vor
 * dem Einfuegen bereinigt statt roh uebernommen (sonst koennte z.B. ein
 * eingefuegtes <img onerror=...> sofort beim Einfuegen ausgeloest werden,
 * lange bevor blur() greift). Nutzt execCommand als gezielte Uebergangs-
 * loesung fuer Cursor-Insertion - wird mit dem Rich-Text-Adapter in
 * Schritt 10 ersetzt, siehe editor/format-toolbar.js fuer denselben Ansatz.
 */
function attachRichTextPaste(el) {
  el.addEventListener("paste", e => {
    e.preventDefault();
    const html = e.clipboardData?.getData("text/html");
    if (html) {
      document.execCommand("insertHTML", false, sanitizeRichText(html));
    } else {
      document.execCommand("insertText", false, e.clipboardData?.getData("text/plain") || "");
    }
  });
}

function buildImageForm(onConfirm) {
  const wrap = document.createElement("div");
  wrap.className = "url-form image-form";

  const hint = document.createElement("div");
  hint.className   = "image-form-hint";
  hint.textContent = t('blocks.ph.image_hint');
  wrap.appendChild(hint);

  const fileInput = document.createElement("input");
  fileInput.type          = "file";
  fileInput.accept        = "image/*";
  fileInput.style.display = "none";
  wrap.appendChild(fileInput);

  const fileBtn = document.createElement("button");
  fileBtn.className   = "btn url-form-btn";
  fileBtn.textContent = t('blocks.image.file_btn');
  fileBtn.addEventListener("click", () => fileInput.click());
  wrap.appendChild(fileBtn);

  fileInput.addEventListener("change", async e => {
    const file = e.target.files[0];
    if (!file) return;
    // Direkt als Asset speichern (Schritt 05) statt als Data-URI durch
    // FileReader zu schleifen - File ist bereits ein Blob, putAsset()
    // legt ihn direkt in IndexedDB ab. Vermeidet, dass grosse Bilder
    // ueberhaupt erst als Base64-String im Speicher/State auftauchen
    // (Bugfund F02).
    const id = await putAsset(file);
    onConfirm(assetRef(id));
  });

  const sep = document.createElement("span");
  sep.className   = "url-form-sep";
  sep.textContent = t('blocks.image.url_sep');
  wrap.appendChild(sep);

  const inp = document.createElement("input");
  inp.className   = "url-form-input";
  inp.type        = "text";
  inp.placeholder = "https://…";
  wrap.appendChild(inp);

  const btn = document.createElement("button");
  btn.className   = "btn url-form-btn";
  btn.textContent = "OK";
  const confirm = () => { const v = sanitizeUrl(inp.value.trim()); if (v) onConfirm(v); };
  btn.addEventListener("click", confirm);
  inp.addEventListener("keydown", e => { if (e.key === "Enter") confirm(); });
  wrap.appendChild(btn);

  return wrap;
}

function buildUrlForm(label, current, onConfirm) {
  const wrap = document.createElement("div");
  wrap.className = "url-form";

  const lbl = document.createElement("span");
  lbl.className   = "url-form-label";
  lbl.textContent = label;

  const inp = document.createElement("input");
  inp.className   = "url-form-input";
  inp.type        = "text";
  inp.placeholder = "https://…";
  inp.value       = current || "";

  const btn = document.createElement("button");
  btn.className   = "url-form-btn btn";
  btn.textContent = "OK";

  const confirm = () => { const v = sanitizeUrl(inp.value.trim()); if (v) onConfirm(v); };
  btn.addEventListener("click", confirm);
  inp.addEventListener("keydown", e => { if (e.key === "Enter") confirm(); });

  wrap.appendChild(lbl);
  wrap.appendChild(inp);
  wrap.appendChild(btn);
  return wrap;
}

function extractYoutubeId(url) {
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function makeDragDropZone(el, onLoad) {
  el.addEventListener("dragenter", e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    el.classList.add("drop-zone--active");
  });
  el.addEventListener("dragover", e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  el.addEventListener("dragleave", e => {
    if (!el.contains(e.relatedTarget)) el.classList.remove("drop-zone--active");
  });
  el.addEventListener("drop", async e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation(); // Block-Reorder-Handler im Canvas nicht auslösen
    el.classList.remove("drop-zone--active");
    const file = [...e.dataTransfer.files].find(f => f.type.startsWith("image/"));
    if (!file) return;
    // Direkt als Asset speichern statt als Data-URI (siehe buildImageForm weiter oben).
    const id = await putAsset(file);
    onLoad(assetRef(id));
  });
}

function isFileDrag(e) {
  return [...(e.dataTransfer?.types || [])].includes("Files");
}
