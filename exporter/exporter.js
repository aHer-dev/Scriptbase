/**
 * exporter/exporter.js – SCORM-Export Koordinator
 * =================================================
 * Generiert HTML pro Kapitel, baut imsmanifest.xml,
 * packt alles in eine SCORM-konforme ZIP, triggert Download.
 *
 * Abhängigkeiten: core/state.js, exporter/manifest.js, exporter/zip-builder.js,
 *                 exporter/scorm-runtime.js, exporter/quiz-runtime.js,
 *                 exporter/block-to-html.js, design/renderer.js, core/utils.js
 */

import * as State from "../core/state.js";
import { buildManifest } from "./manifest.js";
import { buildZip } from "./zip-builder.js";
import { buildScormRuntime } from "./scorm-runtime.js";
import { QUIZ_RUNTIME_JS } from "./quiz-runtime.js";
import { blockToHTML } from "./block-to-html.js";
import { PROGRESS_RUNTIME_JS } from "./progress-runtime.js";
import {
  courseStats, chapterStats, renderHero, renderProgressBar,
  renderChapterList, renderChapterHead, renderScoreFloat, renderPageMeta,
  chromeEnabled,
} from "./page-chrome.js";
import { generateCSS } from "../design/renderer.js";
import { escapeHTML, slugify } from "../core/utils.js";
import { t, getLanguage } from "../i18n.js";

export function initExportButton(button) {
  button.addEventListener("click", runExport);
}

// ── Export orchestrieren ─────────────────────────────────────────────

async function runExport() {
  // Pending contenteditable-Änderungen flushen bevor wir den State lesen
  if (document.activeElement && document.activeElement !== document.body) {
    document.activeElement.blur();
    await new Promise(r => setTimeout(r, 50));
  }

  const course = State.getCourse();
  if (!course) { alert(t('exporter.no_course')); return; }
  if (!course.chapters?.length) { alert(t('exporter.no_chapters')); return; }

  // Prüfe auf leere Interaktionsblöcke und warne
  const warnings = [];
  course.chapters.forEach(ch => {
    (ch.blocks || []).forEach(b => {
      if ((b.type === "quiz" || b.type === "quiz_multi") && b.options?.every(o => !o?.trim()))
        warnings.push(`Kapitel „${ch.title}": MC-Quiz ohne Antwortoptionen`);
      if (b.type === "zuordnung" && b.pairs?.every(p => !p.left?.trim() && !p.right?.trim()))
        warnings.push(`Kapitel „${ch.title}": Zuordnung ohne Paare`);
      if (b.type === "luecke" && b.blanks?.every(bl => !bl?.trim()))
        warnings.push(`Kapitel „${ch.title}": Lückentext ohne Lösungen`);
    });
  });
  if (warnings.length) {
    const proceed = confirm(
      t('exporter.incomplete_blocks') + warnings.join("\n") + t('exporter.proceed_anyway')
    );
    if (!proceed) return;
  }

  // Dateinamen pro Kapitel
  const pages = course.chapters.map((ch, i) => ({
    chapter: ch,
    title:   ch.title,
    href:    `pages/${String(i + 1).padStart(2, "0")}_${slugify(ch.title) || "kapitel"}.html`,
  }));

  const files = {};
  const stats = courseStats(course);

  // HTML-Seite pro Kapitel
  pages.forEach((p, i) => {
    const prev = i > 0                 ? basename(pages[i - 1].href) : null;
    const next = i < pages.length - 1  ? basename(pages[i + 1].href) : null;
    files[p.href] = chapterToHTML(course, p.chapter, {
      prevHref:   prev,
      nextHref:   next,
      pageNum:    i + 1,
      pageTotal:  pages.length,
      pages,
      stats,
    });
  });

  // Shared-Assets
  files["shared/style.css"]   = generateCSS(course);
  // course.scorm darf einzelne Werte aus config.js überschreiben
  files["shared/scorm.js"]    = buildScormRuntime(course.scorm);
  files["shared/quiz.js"]     = QUIZ_RUNTIME_JS;
  files["shared/progress.js"] = PROGRESS_RUNTIME_JS;

  // Manifest
  files["imsmanifest.xml"] = buildManifest(
    course,
    pages.map(p => ({ id: p.chapter.id, title: p.title, href: p.href }))
  );

  // buildZip lädt JSZip vom CDN nach. In abgeschotteten Netzen (Schule,
  // Klinik) schlägt das fehl – ohne Fang bliebe der Klick wirkungslos.
  try {
    await buildZip(files, `${slugify(course.title || "kurs")}.zip`);
  } catch (err) {
    console.error("SCORM-Export fehlgeschlagen:", err);
    alert(t('exporter.zip_failed'));
  }
}

// ── Kapitel → HTML-Seite ─────────────────────────────────────────────

export function chapterToHTML(course, chapter, opts = {}) {
  const { prevHref, nextHref, pageNum, pageTotal, pages = [], stats } = opts;

  const courseTotals = stats ?? courseStats(course);
  const chStats      = chapterStats(chapter);
  const isFirst      = pageNum === 1;

  // Seitenelemente lassen sich pro Kurs im Panel rechts abschalten
  const showHero     = chromeEnabled(course, "hero");
  const showProgress = chromeEnabled(course, "progress") && pageTotal > 1;
  const showToc      = chromeEnabled(course, "toc");
  const showScore    = chromeEnabled(course, "score");

  const blocksHTML = (chapter.blocks || []).map(blockToHTML).join("\n");

  const prevBtn = prevHref
    ? `<a class="cf-nav-btn" href="${prevHref}">${t('exporter.nav_back')}</a>`
    : `<span></span>`;
  const nextBtn = nextHref
    ? `<a class="cf-nav-btn" href="${nextHref}">${t('exporter.nav_next')}</a>`
    : `<span></span>`;

  // Kapiteltitel steht auf Seite 1 unter dem Kurstitel, sonst schon im Kopf.
  // Ohne Deckblatt trägt ihn keiner mehr – dann steht er hier immer.
  const chapterHeading = (!showHero || (isFirst && pageTotal > 1))
    ? `<h2 class="cf-chapter-title">${escapeHTML(chapter.title)}</h2>`
    : "";

  return `<!DOCTYPE html>
<html lang="${escapeHTML(getLanguage())}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHTML(chapter.title)} – ${escapeHTML(course.title || "")}</title>
  <link rel="stylesheet" href="../shared/style.css">
</head>
<body>
  ${renderPageMeta(course, chapter, pageNum, pageTotal, courseTotals)}
  ${showHero ? renderHero(course, chapter, courseTotals, chStats, isFirst) : ""}
  ${showProgress ? renderProgressBar() : ""}
  <main class="cf-container">
    ${showToc ? renderChapterList(pages, chapter.id, !isFirst) : ""}
    ${renderChapterHead(chapter, pageNum, pageTotal, chStats)}
    ${chapterHeading}
    ${blocksHTML}
    <nav class="cf-nav cf-nav--foot">
      ${prevBtn}
      ${pageTotal > 1 ? `<span class="cf-nav-progress">${pageNum} / ${pageTotal}</span>` : `<span></span>`}
      ${nextBtn}
    </nav>
  </main>
  ${showScore ? renderScoreFloat(courseTotals.questions) : ""}
  <script src="../shared/scorm.js"></script>
  <script src="../shared/quiz.js"></script>
  <script src="../shared/progress.js"></script>
</body>
</html>`;
}

// ── Helpers ──────────────────────────────────────────────────────────

function basename(path) {
  return path.split("/").pop();
}
