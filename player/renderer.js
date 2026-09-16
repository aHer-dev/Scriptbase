/**
 * player/renderer.js – gemeinsame Inhaltsdarstellung (Schritt 07, 14d)
 * ====================================================================
 * Baut den reinen Inhaltsbereich eines Kapitels (Titel + Blöcke), ohne
 * jede Chrome (Deckblatt/TOC/Navigation) und ohne umgebendes <html>/<head>
 * - das bleibt Aufgabe des jeweiligen Aufrufers (SCORM-Einzelseiten-Player).
 *
 * Schritt 14d: Mit dem Kurs als zweitem Argument werden Freischaltungen
 * ausgegeben (block.unlockAfter = Kapitel-ID). Aufeinanderfolgende Blöcke mit
 * derselben Bedingung stehen in einem .sb-lock, das exporter/quiz-runtime.js
 * öffnet, sobald alle Pflichtfragen jenes Kapitels bearbeitet sind. Am Ende
 * des Bedingungskapitels steht ein Verweis darauf - sonst merkt niemand, dass
 * sich z.B. „Meine Übersicht" gerade ergänzt hat. Zeigt die Bedingung auf ein
 * Kapitel, das es nicht gibt, bleibt der Block schlicht sichtbar. Ohne Kurs
 * (ältere Aufrufer) erscheinen alle Blöcke wie bisher.
 *
 * Abhängigkeiten: exporter/block-to-html.js, core/utils.js
 */

import { blockToHTML } from "../exporter/block-to-html.js";
import { escapeHTML } from "../core/utils.js";

/**
 * @param {object} chapter
 * @param {object} [course]
 * @returns {string}
 */
export function renderChapterBody(chapter, course = null) {
  const title = `<h1 class="cf-chapter-title">${escapeHTML(chapter.title || "")}</h1>`;
  const blocks = chapter.blocks || [];
  if (!course) return `${title}\n${blocks.map(blockToHTML).join("\n")}`;

  const chapters = course.chapters || [];
  const parts = [title];
  let group = null;
  const flush = () => {
    if (group) parts.push(lockHTML(group, chapter, chapters));
    group = null;
  };
  for (const block of blocks) {
    const after = chapters.some(ch => ch.id === block.unlockAfter) ? block.unlockAfter : null;
    if (!after) {
      flush();
      parts.push(blockToHTML(block));
      continue;
    }
    if (group?.after !== after) {
      flush();
      group = { after, html: [] };
    }
    group.html.push(blockToHTML(block));
  }
  flush();
  parts.push(...unlockHints(chapter, chapters));
  return parts.filter(Boolean).join("\n");
}

function lockHTML(group, chapter, chapters) {
  const own = group.after === chapter.id;
  const index = chapters.findIndex(ch => ch.id === group.after);
  const condition = own
    ? "alle Pflichtfragen dieses Kapitels"
    : `alle Pflichtfragen in Kapitel ${index + 1} „${escapeHTML(chapters[index].title || "")}“`;
  const goto = own
    ? ""
    : ` <button type="button" class="sb-goto" data-sb-goto="${escapeHTML(group.after)}">Zum Kapitel</button>`;
  return `<div class="sb-lock" data-unlock-after="${escapeHTML(group.after)}">
  <p class="sb-lock-note">🔒 Wird freigeschaltet, sobald du ${condition} bearbeitet hast.${goto}</p>
  <div class="sb-lock-body">
${group.html.join("\n")}
  </div>
</div>`;
}

/** Verweise am Kapitelende: was dieses Kapitel in anderen Kapiteln freischaltet. */
function unlockHints(chapter, chapters) {
  return chapters
    .filter(target => target.id !== chapter.id)
    .map(target => {
      const labels = lockLabels(target, chapter.id);
      if (labels.length === 0) return "";
      const where = escapeHTML(target.title || "");
      const what = escapeHTML(labels.join(", "));
      return `<div class="sb-unlock-hint" data-unlock-source="${escapeHTML(chapter.id)}">
  <p class="sb-unlock-wait">Sobald du alle Pflichtfragen dieses Kapitels bearbeitet hast, wird in „${where}“ freigeschaltet: ${what}.</p>
  <p class="sb-unlock-done">✓ In „${where}“ freigeschaltet: ${what}. <button type="button" class="sb-goto" data-sb-goto="${escapeHTML(target.id)}">Ansehen</button></p>
</div>`;
    });
}

/** Beschriftung je gesperrter Gruppe: die sichtbare Überschrift davor, sonst der Kapiteltitel. */
function lockLabels(target, sourceId) {
  const labels = [];
  let heading = "";
  let inGroup = false;
  for (const block of target.blocks || []) {
    const locked = block.unlockAfter === sourceId;
    if (locked && !inGroup) labels.push(heading || target.title || "");
    inGroup = locked;
    if (!locked && block.type === "heading") heading = plainText(block.content);
  }
  return [...new Set(labels.filter(Boolean))];
}

function plainText(html) {
  return String(html || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .trim();
}
