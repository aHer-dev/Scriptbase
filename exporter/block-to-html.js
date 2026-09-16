/**
 * exporter/block-to-html.js – Block → HTML-String
 * =================================================
 * Wandelt jeden Block-Typ in einen fertigen HTML-String um (für den Export).
 * Kein DOM, nur Strings. Wird von chapterToHTML() verwendet.
 *
 * Sicherheit (F01): jedes Feld, das roh in einen Tag-Body eingesetzt wird,
 * läuft durch sanitizeRichText() (Formatierung erlaubt, Events/Skripte nicht).
 * Das ist eine zweite, unabhängige Verteidigungslinie zusätzlich zur
 * Bereinigung an den Eingängen (Import, Einfügen, Projekt laden) - siehe
 * content/sanitize.js. Felder in HTML-ATTRIBUTEN (z.B. title="...") waren
 * über attr() bereits korrekt escaped und bleiben unverändert; attr() schützt
 * vor Escaping-Bruch, nicht vor gefährlichen URL-Schemata - dafür sanitizeUrl().
 */

import { escapeHTML } from "../core/utils.js";
import { sanitizeRichText, sanitizeUrl } from "../content/sanitize.js";
import { effectiveImageAlt, QUESTION_BLOCK_TYPES, SCORING, scoringOf } from "../core/block-types.js";

export function blockToHTML(block) {
  if (!block?.type) return "";
  switch (block.type) {
    case "text":       return renderText(block);
    case "heading":    return renderHeading(block);
    case "image":      return renderImage(block);
    case "youtube":    return renderYoutube(block);
    case "table":      return renderTable(block);
    case "list":       return renderList(block);
    case "divider":      return `<hr>`;
    case "lernziele":    return renderLernziele(block);
    // data-id (Schritt 14e): macht den Kasten als Sprungziel ansprechbar, wenn
    // eine Frage per recallRef auf ihn verweist.
    case "merke":        return `<div class="atm-merke" data-id="${attr(block.id)}"><strong>Merke</strong>${sanitizeRichText(block.content || "")}</div>`;
    case "eselsbruecke": return `<div class="atm-eselsbruecke" data-id="${attr(block.id)}"><strong>Eselsbrücke</strong>${sanitizeRichText(block.content || "")}</div>`;
    case "klinik":       return renderKlinik(block);
    case "info":         return renderInfoBox(block);
    case "tipp":         return `<div class="atm-tipp"><strong>Tipp</strong>${sanitizeRichText(block.content || "")}</div>`;
    case "aufgabe":      return renderAufgabe(block);
    case "muskel":       return renderMuskel(block);
    case "reflexion":    return `<div class="atm-reflexion"><strong>Zur Reflexion</strong>${sanitizeRichText(block.content || "")}</div>`;
    case "quiz":       return renderQuiz(block);
    case "quiz_multi": return renderQuizMulti(block);
    case "true_false": return renderTrueFalse(block);
    case "luecke":     return renderLuecke(block);
    case "zuordnung":  return renderZuordnung(block);
    case "hotspot":    return renderHotspot(block);
    case "checkliste": return renderCheckliste(block);
    case "auswertung": return renderAuswertung(block);
    default:           return `<!-- unknown block: ${escapeHTML(block.type)} -->`;
  }
}

// ── Inhalt ────────────────────────────────────────────────────────────

function renderText(block) {
  return block.content ? `<div class="sb-text">${sanitizeRichText(block.content)}</div>` : "";
}

function renderHeading(block) {
  if (!block.content) return "";
  const tag = `h${block.level || 2}`;
  return `<${tag}>${sanitizeRichText(block.content)}</${tag}>`;
}

function renderImage(block) {
  const src = sanitizeUrl(block.src);
  if (!src) return "";
  const w     = block.width ? ` style="width:${block.width}%"` : "";
  const cap   = block.caption ? `<figcaption>${sanitizeRichText(block.caption)}</figcaption>` : "";
  return `<figure style="text-align:center"><img src="${attr(src)}" alt="${attr(effectiveImageAlt(block))}"${w}>${cap}</figure>`;
}

function renderYoutube(block) {
  const id = extractYoutubeId(block.url);
  if (!id) return "";
  return `<div class="sb-video"><iframe src="https://www.youtube.com/embed/${id}" title="${attr(block.title || "Video")}" frameborder="0" allowfullscreen></iframe></div>`;
}

function renderTable(block) {
  if (!block.rows?.length) return "";
  const rows = block.rows.map((row, ri) => {
    const tag   = ri === 0 ? "th" : "td";
    const cells = (row || []).map(c => `<${tag}>${sanitizeRichText(c || "")}</${tag}>`).join("");
    return `<tr>${cells}</tr>`;
  });
  return `<table class="atm-tabelle">${rows.join("")}</table>`;
}

function renderList(block) {
  if (!block.items?.length) return "";
  const tag   = block.ordered ? "ol" : "ul";
  const items = block.items.map(i => `<li>${sanitizeRichText(i || "")}</li>`).join("");
  return `<${tag}>${items}</${tag}>`;
}

// ── Lern-Boxen ────────────────────────────────────────────────────────

function renderLernziele(block) {
  if (!block.content) return "";
  return `<div class="atm-lernziele"><strong>Lernziele dieses Kapitels</strong>${sanitizeRichText(block.content)}</div>`;
}

function renderKlinik(block) {
  // Ein importierter Titel bringt das "Klinischer Bezug" schon mit - ohne
  // Abschneiden stuende es zweimal da.
  const eigen = (block.title || "").trim()
    .replace(/^klinischer\s+bezug\s*[—–-]*\s*/i, "");
  const titel = eigen
    ? `<h4>Klinischer Bezug &mdash; ${escapeHTML(eigen)}</h4>`
    : `<strong>Klinischer Bezug</strong>`;
  return `<div class="atm-klinik">${titel}${sanitizeRichText(block.content || "")}</div>`;
}

function renderInfoBox(block) {
  const titel = block.title?.trim()
    ? `<h4>${escapeHTML(block.title)}</h4>`
    : `<strong>Info</strong>`;
  return `<div class="atm-info">${titel}${sanitizeRichText(block.content || "")}</div>`;
}

function renderAufgabe(block) {
  const sol = block.solution?.trim()
    ? `<details class="atm-loesung"><summary></summary><div>${sanitizeRichText(block.solution)}</div></details>`
    : "";
  return `<div class="atm-aufgabe"><strong>Aufgabe</strong>${sanitizeRichText(block.content || "")}${sol}</div>`;
}

function renderMuskel(block) {
  if (!block.name && !block.ursprung && !block.ansatz && !block.funktion && !block.innervation) return "";
  const felder = [
    ["Ursprung",    block.ursprung],
    ["Ansatz",      block.ansatz],
    ["Funktion",    block.funktion],
    ["Innervation", block.innervation],
  ]
    .filter(([, v]) => v?.trim())
    .map(([k, v]) => `<dt>${k}</dt><dd>${sanitizeRichText(v)}</dd>`)
    .join("");
  const name = block.name?.trim()
    ? `<h4>${sanitizeRichText(block.name)}</h4>`
    : "";
  return `<div class="atm-muskel">${name}<dl>${felder}</dl></div>`;
}

// ── Interaktion ───────────────────────────────────────────────────────

/**
 * Versteckte Rueckmeldungen zur Frage (Schritt 14a). Sie stehen als eigene,
 * mit `hidden` ausgeblendete Elemente im Paket - quiz-runtime.js blendet sie
 * erst nach dem Antworten ein. Ausdruecklich NICHT im sichtbaren Text: sonst
 * stuende die Begruendung schon unter der Frage, bevor jemand geantwortet hat.
 *
 * Beide Teile sind zugleich das Format, das importer.js#scormExportToBlock()
 * wieder einliest - ohne diese Gegenrichtung waere das Feedback nach einem
 * Export/Import-Rundlauf erneut verloren.
 * @param {object} block
 * @returns {string} "" wenn nichts hinterlegt ist
 */
function renderFeedbackData(block) {
  const perOption = (block.optionFeedback || [])
    .map((fb, i) => (stripHTML(fb || "").trim()
      ? `<div class="sb-fb-opt" data-i="${i}">${sanitizeRichText(fb)}</div>`
      : ""))
    .join("");
  const parts = [];
  if (perOption) parts.push(`<div class="sb-fbs" hidden>${perOption}</div>`);
  if (stripHTML(block.explanation || "").trim()) {
    parts.push(`<div class="sb-exp" hidden>${sanitizeRichText(block.explanation)}</div>`);
  }
  return parts.join("");
}

/**
 * Versteckte Tipps fuer den zweiten Versuch. data-k="*" ist der allgemeine
 * Tipp, sonst der Schluessel, zu dem der Tipp gehoert (Antwortindex,
 * Zeilenindex der Zuordnung, Hotspot-ID). Existiert dieser Traeger, gibt
 * quiz-runtime.js nach dem ersten Fehlversuch einen Tipp statt der Loesung.
 * @param {object} block
 * @param {Array<[string|number, string]>} [keyed]
 * @returns {string} "" wenn kein Tipp hinterlegt ist
 */
function renderHintData(block, keyed = []) {
  const items = [];
  if (stripHTML(block.hint || "")) {
    items.push(`<div class="sb-hint" data-k="*">${sanitizeRichText(block.hint)}</div>`);
  }
  keyed.forEach(([key, html]) => {
    if (stripHTML(html || "")) items.push(`<div class="sb-hint" data-k="${attr(key)}">${sanitizeRichText(html)}</div>`);
  });
  return items.length ? `<div class="sb-hints" hidden>${items.join("")}</div>` : "";
}

const indexedHints = list => (list || []).map((html, i) => [i, html]);
const shuffleAttr  = block => (block.shuffle ? ' data-shuffle="1"' : "");

function renderQuiz(block) {
  if (!block.options?.length) return "";
  // Wie bei renderQuizMulti: ein fehlender/ungueltiger Index darf nicht
  // stillschweigend "Option 0 ist richtig" bedeuten (`${undefined ?? 0}`
  // ergab genau das). Leer bleibt leer - quiz-runtime.js wertet das als
  // "keine Option richtig", core/validation.js blockiert den Export ohnehin.
  const hasCorrect = Number.isInteger(block.correct) && block.correct >= 0 && block.correct < block.options.length;
  const correct = hasCorrect ? String(block.correct) : "";
  const opts = block.options.map((o, i) =>
    `<button class="sb-opt" data-i="${i}">${sanitizeRichText(o || "")}</button>`
  ).join("");
  return `<div class="sb-quiz" data-type="quiz" data-id="${attr(block.id)}"${assessAttrs(block)} data-correct="${correct}"${shuffleAttr(block)}>
  <p class="sb-q">${sanitizeRichText(block.question || "")}</p>
  <div class="sb-opts">${opts}</div>
  <p class="sb-fb" hidden></p>${renderFeedbackData(block)}${renderHintData(block, indexedHints(block.optionHints))}
</div>`;
}

function renderQuizMulti(block) {
  if (!block.options?.length) return "";
  // Bugfund: [].join(",") ergibt "" - im Player-Skript (quiz-runtime.js)
  // wurde ein leeres data-correct="" bisher als "Option 0 ist richtig"
  // fehlinterpretiert (Number("") === 0), statt als "keine Antwort ist
  // richtig". Fehlt block.correct oder ist es leer/kein Array, bleibt die
  // Referenz jetzt ausdruecklich leer statt auf Index 0 zu raten - core/
  // validation.js verhindert ohnehin, dass so eine Frage ueberhaupt
  // exportiert wird (Export-Blockade), das hier ist nur die zweite
  // Verteidigungslinie.
  const correct = Array.isArray(block.correct) ? block.correct.join(",") : "";
  const opts = block.options.map((o, i) =>
    `<label class="sb-opt"><input type="checkbox" data-i="${i}"> ${sanitizeRichText(o || "")}</label>`
  ).join("");
  return `<div class="sb-quiz" data-type="quiz_multi" data-id="${attr(block.id)}"${assessAttrs(block)} data-correct="${correct}"${shuffleAttr(block)}>
  <p class="sb-q">${sanitizeRichText(block.question || "")}</p>
  <div class="sb-opts">${opts}</div>
  <button class="sb-submit">Prüfen</button>
  <p class="sb-fb" hidden></p>${renderFeedbackData(block)}${renderHintData(block, indexedHints(block.optionHints))}
</div>`;
}

function renderTrueFalse(block) {
  const correct = block.correct === true ? "true" : "false";
  return `<div class="sb-quiz" data-type="true_false" data-id="${attr(block.id)}"${assessAttrs(block)} data-correct="${correct}">
  <p class="sb-q">${sanitizeRichText(block.statement || "")}</p>
  <div class="sb-opts sb-tf">
    <button class="sb-opt" data-val="true">Wahr</button>
    <button class="sb-opt" data-val="false">Falsch</button>
  </div>
  <p class="sb-fb" hidden></p>${renderFeedbackData(block)}${renderHintData(block)}
</div>`;
}

function renderLuecke(block) {
  const blanks      = block.blanks || [];
  const answersJSON = JSON.stringify(blanks).replace(/'/g, "&#39;");
  // Alle einzigartigen Antworten als Auswahlpool für die Dropdowns
  const uniqueOpts  = [...new Set(blanks.filter(Boolean))];
  const optsJSON    = JSON.stringify(uniqueOpts).replace(/'/g, "&#39;");
  let   blankIdx    = 0;
  const textHtml    = sanitizeRichText(block.text || "").replace(/___/g, () => {
    const i = blankIdx++;
    return `<select class="sb-blank" data-i="${i}"><option value="">– wählen –</option></select>`;
  });
  return `<div class="sb-quiz" data-type="luecke" data-id="${attr(block.id)}"${assessAttrs(block)} data-answers='${answersJSON}' data-options='${optsJSON}'>
  <p class="sb-q">${textHtml}</p>
  <button class="sb-submit">Prüfen</button>
  <p class="sb-fb" hidden></p>${renderFeedbackData(block)}${renderHintData(block)}
</div>`;
}

function renderZuordnung(block) {
  if (!block.pairs?.length) return "";
  // Rechte Seite als reinen Text (kein HTML) für option-values und data-correct
  const rights  = block.pairs.map(p => stripHTML(p.right));
  // Mehrere Zeilen duerfen dasselbe Ziel haben ("Dorsalextension" und
  // "Plantarflexion" -> OSG). Ohne Entdoppeln stuende das Ziel mehrfach in
  // jeder Auswahlliste und verriete, welches Ziel mehrfach vorkommt.
  const options = ["<option value=\"\">– wählen –</option>",
    ...[...new Set(rights)].sort().map(r => `<option value="${attr(r)}">${escapeHTML(r)}</option>`)
  ].join("");

  const rows = block.pairs.map((p, i) =>
    `<tr><td>${sanitizeRichText(p.left || "")}</td><td><select data-correct="${attr(rights[i])}">${options}</select></td></tr>`
  ).join("");

  return `<div class="sb-quiz" data-type="zuordnung" data-id="${attr(block.id)}"${assessAttrs(block)}>
  <table class="sb-match">${rows}</table>
  <button class="sb-submit">Prüfen</button>
  <p class="sb-fb" hidden></p>${renderFeedbackData(block)}${renderHintData(block, indexedHints(block.pairHints))}
</div>`;
}

function renderHotspot(block) {
  const src = sanitizeUrl(block.src);
  if (!src) return "";
  const hotspots = block.hotspots || [];
  const wrapW    = block.width ? `width:${block.width}%;` : "width:100%;";
  const dots     = hotspots.map((hs, i) =>
    `<button class="sb-hs-dot" data-id="${attr(hs.id)}" style="left:${hs.x}%;top:${hs.y}%" title="${attr(hs.label || "")}">${i + 1}</button>`
  ).join("");
  return `<div class="sb-quiz" data-type="hotspot" data-id="${attr(block.id)}"${assessAttrs(block)} data-correct="${attr(block.correct || "")}">
  <p class="sb-q">${sanitizeRichText(block.question || "")}</p>
  <div class="sb-hs-wrap" style="${wrapW}margin:0 auto">
    <img src="${attr(src)}" alt="" style="width:100%;display:block;border-radius:6px">
    ${dots}
  </div>
  <p class="sb-fb" hidden></p>${renderFeedbackData(block)}${renderHintData(block, hotspots.map(hs => [hs.id, hs.hint]))}
</div>`;
}

/**
 * Checkliste – der Lernende hakt selbst ab.
 * Kein Quiz: es gibt keine richtige Antwort, also auch keine Punkte
 * und keinen cmi.interactions-Eintrag. Der Haken merkt sich nur, wo
 * jemand steht. Das Abhaken übernimmt shared/quiz.js.
 */
function renderCheckliste(block) {
  const items = (block.items || []).filter(i => stripHTML(i));
  if (items.length === 0) return "";

  const rows = items.map((item, i) => `
    <li class="sb-check-row">
      <label class="sb-check-label">
        <input type="checkbox" class="sb-check-box" data-i="${i}">
        <span class="sb-check-text">${sanitizeRichText(item)}</span>
      </label>
    </li>`).join("");

  const title = block.title?.trim()
    ? `<p class="sb-check-title">${sanitizeRichText(block.title)}</p>`
    : "";

  return `<div class="sb-check" data-id="${attr(block.id)}"${assessAttrs(block)} data-total="${items.length}">
  ${title}
  <ul class="sb-check-list">${rows}
  </ul>
  <p class="sb-check-count" aria-live="polite"></p>
</div>`;
}

/**
 * Lernrückmeldung (Schritt 14c). Fest im Paket steht nur der Einleitungstext;
 * die Auswertung selbst schreibt quiz-runtime.js zur Laufzeit in .sb-eval-out,
 * aus den Antworten dieser Sitzung und - im LMS - der Wiederaufnahme.
 */
function renderAuswertung(block) {
  const intro = stripHTML(block.content || "")
    ? `<div class="sb-eval-intro">${sanitizeRichText(block.content)}</div>`
    : "";
  return `<div class="sb-eval" data-block="${attr(block.id)}">${intro}
  <div class="sb-eval-out" aria-live="polite"></div>
</div>`;
}

/**
 * Wertung und Lernbereich einer Frage (Schritt 14c) sowie der Verweis auf den
 * passenden Merksatz (Schritt 14e) als Attribute. Punktestand, Lernrückmeldung
 * und das Wiederhol-Angebot lesen sie zur Laufzeit, importer.js beim
 * Wiedereinlesen. "graded" ist der Normalfall und wird nicht ausgeschrieben.
 */
function assessAttrs(block) {
  if (!QUESTION_BLOCK_TYPES.has(block.type)) return "";
  const scoring = scoringOf(block);
  const area = String(block.area || "").trim();
  const recall = String(block.recallRef || "").trim();
  return (scoring !== SCORING.GRADED ? ` data-scoring="${scoring}"` : "")
    + (area ? ` data-area="${attr(area)}"` : "")
    + (recall ? ` data-recall="${attr(recall)}"` : "");
}

// ── Helpers ───────────────────────────────────────────────────────────

function stripHTML(html) {
  return String(html || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim();
}

function attr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function extractYoutubeId(url) {
  if (!url) return null;
  for (const re of [/[?&]v=([a-zA-Z0-9_-]{11})/, /youtu\.be\/([a-zA-Z0-9_-]{11})/, /embed\/([a-zA-Z0-9_-]{11})/]) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
}
