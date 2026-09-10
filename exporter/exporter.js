/**
 * exporter/exporter.js – SCORM-Export Koordinator
 * =================================================
 * Baut das eine permanente index.html (Schritt 07: genau ein SCO, siehe
 * exporter/manifest.js und player/player-runtime.js für den Kapitelwechsel
 * INNERHALB dieser Seite), imsmanifest.xml, packt alles in eine
 * SCORM-konforme ZIP, triggert Download.
 *
 * Abhängigkeiten: core/state.js, exporter/manifest.js, exporter/zip-builder.js,
 *                 exporter/scorm-runtime.js, exporter/quiz-runtime.js,
 *                 exporter/progress-runtime.js, player/renderer.js,
 *                 player/navigation.js, player/player-runtime.js,
 *                 design/renderer.js, core/utils.js, storage/assets.js
 */

import * as State from "../core/state.js";
import { buildManifest } from "./manifest.js";
import { buildZip } from "./zip-builder.js";
import { buildScormRuntime } from "./scorm-runtime.js";
import { QUIZ_RUNTIME_JS } from "./quiz-runtime.js";
import { PROGRESS_RUNTIME_JS } from "./progress-runtime.js";
import { PLAYER_RUNTIME_JS } from "../player/player-runtime.js";
import { renderChapterBody } from "../player/renderer.js";
import { collectQuestionIds } from "../player/assessment.js";
import {
  courseStats, chapterStats, renderHero, renderProgressBar,
  renderChapterList, renderChapterHead, renderScoreFloat, renderPageMeta,
  chromeEnabled,
} from "./page-chrome.js";
import { generateCSS } from "../design/renderer.js";
import { escapeHTML, slugify } from "../core/utils.js";
import { extractCourseAssetsForExport } from "../storage/assets.js";
import { flushPendingEdits } from "../flush-pending.js";
import { t, getLanguage } from "../i18n.js";
import { validateCourseForExport, hasBlockingErrors, SEVERITY } from "../core/validation.js";
import { selectBlock } from "../editor/selection.js";
import { closeOverlay } from "../ui/overlay.js";

export function initExportButton(button) {
  button.addEventListener("click", runExport);
}

// ── Export orchestrieren ─────────────────────────────────────────────

async function runExport() {
  // Pending contenteditable-Änderungen + ausstehende Speicherung übernehmen,
  // bevor wir den State lesen (Schritt 06).
  await flushPendingEdits();

  const course = State.getCourse();
  if (!course) { alert(t('exporter.no_course')); return; }
  if (!course.chapters?.length) { alert(t('exporter.no_chapters')); return; }

  // Schritt 12, Prüfkriterium: fehlende Assets, ungültige bewertete Fragen,
  // leere Kapitel und ungültige Einstellungen prüfen, BEVOR irgendetwas
  // gebaut wird. Eine ungültige bewertete Frage verhindert die Freigabe
  // vollständig (kein "trotzdem exportieren" wie bei reinen Hinweisen).
  const issues = validateCourseForExport(course);
  if (issues.length > 0) {
    const proceed = await showValidationDialog(issues);
    if (!proceed) return;
  }

  // Bild-Assets (asset:<id>, siehe storage/assets.js) zu echten Paketdateien
  // unter assets/ aufloesen und alle Referenzen auf "assets/<id>.<ext>"
  // umschreiben (Schritt 07: alles liegt jetzt im Wurzelverzeichnis des
  // Pakets neben index.html, nicht mehr unter pages/ - daher kein "../"
  // Präfix mehr wie noch bei der Mehrseiten-Variante).
  const { course: resolvedCourse, assetFiles } = await extractCourseAssetsForExport(course, { pathPrefix: "" });

  const files = { ...assetFiles };
  files["shared/style.css"]   = generateCSS(resolvedCourse);
  // course.scorm darf einzelne Werte aus config.js überschreiben
  const questionIds = collectQuestionIds(resolvedCourse);
  files["shared/scorm.js"]    = buildScormRuntime(resolvedCourse.scorm, {
    totalQuestions: questionIds.length,
    questionIds,
  });
  files["shared/quiz.js"]     = QUIZ_RUNTIME_JS;
  files["shared/progress.js"] = PROGRESS_RUNTIME_JS;
  files["shared/player.js"]   = PLAYER_RUNTIME_JS;

  files["index.html"] = buildPlayerHTML(resolvedCourse);

  // Genau ein SCO (Bugfund F05) - alle anderen Dateien sind Abhängigkeiten
  // derselben einen Resource, siehe exporter/manifest.js.
  files["imsmanifest.xml"] = buildManifest(resolvedCourse, Object.keys(files));

  // buildZip lädt JSZip vom CDN nach. In abgeschotteten Netzen (Schule,
  // Klinik) schlägt das fehl – ohne Fang bliebe der Klick wirkungslos.
  try {
    await buildZip(files, `${slugify(resolvedCourse.title || "kurs") || "kurs"}.zip`);
  } catch (err) {
    console.error("SCORM-Export fehlgeschlagen:", err);
    alert(t('exporter.zip_failed'));
  }
}

// ── Export-Validierung (Schritt 12) ─────────────────────────────────

function messageFor(issue) {
  return t(issue.messageKey, issue.params);
}

/**
 * @param {Array} issues aus core/validation.js#validateCourseForExport()
 * @returns {Promise<boolean>} true = Export fortsetzen (nur möglich ohne
 *   Fehler, siehe hasBlockingErrors()), false = abgebrochen
 */
function showValidationDialog(issues) {
  return new Promise(resolve => {
    const blocking = hasBlockingErrors(issues);
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", t(blocking ? 'validation.dialog_title_blocking' : 'validation.dialog_title_warnings'));

    overlay.innerHTML = `
      <div class="confirm-dialog confirm-dialog--wide import-preview">
        <h2 class="confirm-dialog-title">${escapeHTML(t(blocking ? 'validation.dialog_title_blocking' : 'validation.dialog_title_warnings'))}</h2>
        <p class="confirm-dialog-text">${escapeHTML(t(blocking ? 'validation.dialog_text_blocking' : 'validation.dialog_text_warnings'))}</p>
        <div class="import-preview-findings">
          <ul class="import-findings-list">
            ${issues.map((iss, i) => `
              <li class="import-finding import-finding--${iss.severity === SEVERITY.ERROR ? "error" : "warn"}">
                <span class="import-finding-icon">${iss.severity === SEVERITY.ERROR ? "⛔" : "⚠"}</span>
                <span class="import-finding-text">${iss.chapterTitle ? `<strong>${escapeHTML(iss.chapterTitle)}:</strong> ` : ""}${escapeHTML(messageFor(iss))}</span>
                ${iss.blockId ? `<button class="btn btn-small validation-jump-btn" data-index="${i}">${escapeHTML(t('validation.jump_to_block'))}</button>` : ""}
              </li>`).join("")}
          </ul>
        </div>
        <div class="confirm-dialog-actions">
          <button class="btn confirm-cancel">${escapeHTML(t(blocking ? 'validation.close' : 'validation.cancel'))}</button>
          ${blocking ? "" : `<button class="btn btn-primary confirm-ok">${escapeHTML(t('validation.export_anyway'))}</button>`}
        </div>
      </div>`;

    document.body.appendChild(overlay);

    function close(result) {
      closeOverlay(overlay, "confirm-overlay--closing");
      document.removeEventListener("keydown", onKey);
      resolve(result);
    }
    function onKey(e) { if (e.key === "Escape") close(false); }

    overlay.querySelector(".confirm-cancel").addEventListener("click", () => close(false));
    overlay.querySelector(".confirm-ok")?.addEventListener("click", () => close(true));
    overlay.querySelectorAll(".validation-jump-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const iss = issues[parseInt(btn.dataset.index, 10)];
        close(false);
        jumpToBlock(iss);
      });
    });
    document.addEventListener("keydown", onKey);
    overlay.querySelector(".confirm-cancel").focus();
  });
}

/** Springt im Editor zum betroffenen Kapitel/Block (Prüfkriterium: "lässt
 *  sich direkt aus der Meldung bearbeiten"). */
function jumpToBlock(issue) {
  if (!issue.chapterId) return;
  State.setActiveChapter(issue.chapterId);
  if (issue.blockId) {
    selectBlock(issue.blockId);
    setTimeout(() => {
      document.querySelector(`.block-shell[data-block-id="${issue.blockId}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
  }
}

// ── Kurs → einzige Player-Seite ───────────────────────────────────────

/**
 * Baut die eine permanente index.html: Chrome einmalig auf Kursebene, dann
 * ein <article class="sb-chapter"> pro Kapitel (ein-/ausgeblendet von
 * player/player-runtime.js). Stabile IDs (Bugfund F05-Umfeld): jeder
 * Abschnitt trägt chapter.id, nicht seine Listenposition.
 *
 * @param {object} course
 * @returns {string}
 */
export function buildPlayerHTML(course) {
  const stats    = courseStats(course);
  const total    = course.chapters.length;
  const pages    = course.chapters.map(ch => ({ chapter: ch, title: ch.title }));

  const showHero     = chromeEnabled(course, "hero");
  const showProgress = chromeEnabled(course, "progress") && total > 1;
  const showToc      = chromeEnabled(course, "toc");
  const showScore    = chromeEnabled(course, "score");

  const heroChapter = course.chapters[0];
  const sections = course.chapters.map((chapter, i) => {
    const chStats = chapterStats(chapter);
    return `<article class="sb-chapter" data-chapter-id="${escapeHTML(chapter.id)}" data-index="${i}"${i > 0 ? " hidden" : ""}>
    ${renderChapterHead(chapter, i + 1, total, chStats)}
    ${renderChapterBody(chapter)}
  </article>`;
  }).join("\n");

  return `<!DOCTYPE html>
<html lang="${escapeHTML(getLanguage())}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHTML(course.title || "")}</title>
  <link rel="stylesheet" href="shared/style.css">
</head>
<body>
  ${renderPageMeta(course, total, stats)}
  ${showHero ? renderHero(course, heroChapter, stats, chapterStats(heroChapter), true) : ""}
  ${showProgress ? renderProgressBar() : ""}
  <main class="cf-container">
    ${showToc ? renderChapterList(pages, course.chapters[0].id, false) : ""}
    <div id="cf-chapters">
${sections}
    </div>
    <nav class="cf-nav cf-nav--foot">
      <button class="cf-nav-btn" id="cf-prev">${t('exporter.nav_back')}</button>
      ${total > 1 ? `<span class="cf-nav-progress" id="cf-nav-progress"></span>` : `<span></span>`}
      <button class="cf-nav-btn" id="cf-next">${t('exporter.nav_next')}</button>
    </nav>
  </main>
  ${showScore ? renderScoreFloat(stats.questions) : ""}
  <script src="shared/scorm.js"></script>
  <script src="shared/quiz.js"></script>
  <script src="shared/progress.js"></script>
  <script src="shared/player.js"></script>
</body>
</html>`;
}

/**
 * Wie buildPlayerHTML(), aber mit allen shared/*-Dateien inline statt als
 * externe <link>/<script src> - für die Reader-Vorschau (editor/reader.js,
 * Schritt 12, Prüfkriterium: "Vorschau stimmt mit dem tatsächlichen Paket
 * überein"). srcdoc-Iframes haben kein echtes Dateisystem, externe
 * relative Pfade wie "shared/style.css" liefen dort ins Leere - inline
 * ist hier keine Vereinfachung, sondern die einzige Möglichkeit, exakt
 * denselben HTML-Rumpf wie buildPlayerHTML() (unverändert, s.o.) direkt
 * darzustellen. Findet der SCORM-Laufzeit keine LMS-API (Normalfall in
 * der Vorschau), schaltet sie automatisch in einen wirkungslosen
 * Standalone-Modus (siehe exporter/scorm-runtime.js#init()) - Quiz/Fortschritt
 * funktionieren dort weiterhin, nur ohne Datenübertragung.
 * @param {object} course - MUSS bereits aufgelöste Assets haben, siehe
 *   storage/assets.js#resolveCourseAssetsForPreview()
 * @returns {string}
 */
export function buildPlayerHTMLForPreview(course) {
  const css = generateCSS(course);
  const previewQuestionIds = collectQuestionIds(course);
  const scormJs = buildScormRuntime(course.scorm, {
    totalQuestions: previewQuestionIds.length,
    questionIds: previewQuestionIds,
  });
  return buildPlayerHTML(course)
    .replace('<link rel="stylesheet" href="shared/style.css">', `<style>${css}</style>`)
    .replace('<script src="shared/scorm.js"></script>', `<script>${scormJs}<\/script>`)
    .replace('<script src="shared/quiz.js"></script>', `<script>${QUIZ_RUNTIME_JS}<\/script>`)
    .replace('<script src="shared/progress.js"></script>', `<script>${PROGRESS_RUNTIME_JS}<\/script>`)
    .replace('<script src="shared/player.js"></script>', `<script>${PLAYER_RUNTIME_JS}<\/script>`);
}
