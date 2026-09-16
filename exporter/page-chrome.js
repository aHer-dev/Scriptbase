/**
 * exporter/page-chrome.js – Seitenarchitektur für den Export
 * ============================================================
 * Baut das Drumherum einer Kursseite: Deckblatt, Ablaufübersicht,
 * Fortschrittsleiste, Kapitel-Badge, Punktestand.
 *
 * Alles wird aus dem vorhandenen Kurs abgeleitet – keine Pflichtfelder.
 * Optional genutzt, wenn gesetzt: course.description (Untertitel),
 * course.author (Chip), course.label (Kopfzeile), chapter.duration (Zeitangabe).
 *
 * Abhängigkeiten: core/utils.js, i18n.js
 */

import { escapeHTML } from "../core/utils.js";
import { t } from "../i18n.js";
import { SCORING, scoringOf } from "../core/block-types.js";

// Blocktypen, die als beantwortbare Frage zählen
const QUESTION_TYPES = new Set([
  "quiz", "quiz_multi", "true_false", "luecke", "zuordnung", "hotspot",
]);

// Textfelder, die für die Wortzählung herangezogen werden
const TEXT_FIELDS = ["content", "question", "statement", "text", "title", "caption", "solution"];

// ── Sichtbarkeit ─────────────────────────────────────────────────────

/**
 * Ist ein Seitenelement eingeschaltet?
 *
 * Ältere Kurse kennen course.pageChrome nicht – für die gilt weiterhin
 * "alles an", sonst würde ein Re-Export plötzlich nackte Seiten liefern.
 *
 * @param {object} course
 * @param {"hero"|"progress"|"toc"|"score"} key
 * @returns {boolean}
 */
export function chromeEnabled(course, key) {
  return course?.pageChrome?.[key] !== false;
}

// ── Kennzahlen ───────────────────────────────────────────────────────

/**
 * Zählt Wörter und Fragen eines Kapitels und schätzt die Lesezeit.
 * @param {object} chapter
 * @returns {{ words: number, questions: number, graded: number, minutes: number }}
 *   graded: davon zur Punktzahl zählende Fragen (Schritt 14c)
 */
export function chapterStats(chapter) {
  let words = 0;
  let questions = 0;
  let graded = 0;

  for (const block of chapter.blocks || []) {
    if (QUESTION_TYPES.has(block.type)) {
      questions++;
      if (scoringOf(block) === SCORING.GRADED) graded++;
    }

    for (const field of TEXT_FIELDS) {
      if (typeof block[field] === "string") words += countWords(block[field]);
    }
    for (const field of ["items", "options", "blanks"]) {
      if (Array.isArray(block[field])) {
        block[field].forEach(v => { words += countWords(v); });
      }
    }
    if (Array.isArray(block.rows)) {
      block.rows.flat().forEach(cell => { words += countWords(cell); });
    }
    if (Array.isArray(block.pairs)) {
      block.pairs.forEach(p => { words += countWords(p.left) + countWords(p.right); });
    }
  }

  // 200 Wörter pro Minute lesen, 30 s pro Frage bearbeiten
  const minutes = Math.max(1, Math.round(words / 200 + questions * 0.5));
  return { words, questions, graded, minutes };
}

/**
 * Summiert die Kennzahlen aller Kapitel.
 * @param {object} course
 * @returns {{ chapters: number, words: number, questions: number, graded: number, minutes: number }}
 */
export function courseStats(course) {
  const per = (course.chapters || []).map(chapterStats);
  return {
    chapters:  per.length,
    words:     per.reduce((a, s) => a + s.words, 0),
    questions: per.reduce((a, s) => a + s.questions, 0),
    graded:    per.reduce((a, s) => a + s.graded, 0),
    minutes:   per.reduce((a, s) => a + s.minutes, 0),
  };
}

function countWords(value) {
  if (typeof value !== "string" || !value) return 0;
  const plain = value.replace(/<[^>]*>/g, " ").replace(/&[a-z]+;/gi, " ");
  const words = plain.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

// ── Bausteine ────────────────────────────────────────────────────────

/**
 * Deckblatt-Kopf. Auf der ersten Seite ausführlich, danach kompakt.
 *
 * @param {object} course
 * @param {object} chapter
 * @param {object} stats     Ergebnis von courseStats()
 * @param {object} chStats   Ergebnis von chapterStats()
 * @param {boolean} isFirst
 * @returns {string}
 */
export function renderHero(course, chapter, stats, chStats, isFirst) {
  const label = course.label?.trim() || "";
  const lead  = isFirst ? (course.description?.trim() || "") : "";

  // Bewusst ohne Emoji: die rendern je nach System bunt und beißen sich
  // mit der Theme-Farbe. Der Text trägt die Information allein.
  const chips = [];
  if (isFirst) {
    chips.push(chip(t('exporter.chip_minutes', { minutes: stats.minutes })));
    if (stats.chapters > 1) chips.push(chip(t('exporter.chip_chapters', { count: stats.chapters })));
    if (stats.questions > 0) chips.push(chip(t('exporter.chip_questions', { count: stats.questions })));
  } else {
    chips.push(chip(t('exporter.chip_minutes', { minutes: chStats.minutes })));
    if (chStats.questions > 0) chips.push(chip(t('exporter.chip_questions', { count: chStats.questions })));
  }
  if (course.author?.trim()) chips.push(chip(escapeHTML(course.author.trim())));

  // Auf Folgeseiten steht der Kurstitel klein über dem Kapiteltitel
  const eyebrow = !isFirst && course.title
    ? `<p class="cf-hero-eyebrow">${escapeHTML(course.title)}</p>`
    : "";

  const heading = isFirst
    ? escapeHTML(course.title || chapter.title)
    : escapeHTML(chapter.title);

  return `<header class="cf-hero">
    <div class="cf-hero-inner">
      ${label ? `<span class="cf-hero-label">${escapeHTML(label)}</span>` : ""}
      ${eyebrow}
      <h1 class="cf-hero-title">${heading}</h1>
      ${lead ? `<p class="cf-hero-lead">${escapeHTML(lead)}</p>` : ""}
      ${chips.length ? `<div class="cf-hero-meta">${chips.join("")}</div>` : ""}
    </div>
  </header>`;
}

/** Klebende Fortschrittsleiste. Die Werte setzt shared/progress.js. */
export function renderProgressBar() {
  return `<div class="cf-progress">
    <div class="cf-progress-inner">
      <div class="cf-progress-track">
        <div class="cf-progress-fill" id="cf-progress-fill"></div>
      </div>
      <span class="cf-progress-label" id="cf-progress-label"></span>
    </div>
  </div>`;
}

/**
 * Ablaufübersicht mit Sprungzielen. Häkchen setzt shared/progress.js
 * anhand der bereits besuchten Kapitel; den Kapitelwechsel selbst übernimmt
 * player/player-runtime.js über data-chapter-id (Schritt 07: ein
 * permanentes index.html statt einer Datei pro Kapitel - kein href auf eine
 * andere Seite mehr).
 *
 * @param {Array<{chapter: object, title: string}>} pages
 * @param {string} currentId
 * @returns {string}
 */
export function renderChapterList(pages, currentId, compact = false) {
  if (pages.length < 2) return "";

  const items = pages.map((p, i) => `
      <li>
        <a class="cf-toc-item" href="#" data-chapter-id="${escapeHTML(p.chapter.id)}">
          <span class="cf-toc-num">${i + 1}</span>
          <span class="cf-toc-text">${escapeHTML(p.title)}</span>
          <span class="cf-toc-tasks"></span>
          <span class="cf-toc-check" aria-hidden="true">○</span>
        </a>
      </li>`).join("");

  // Auf Seite 1 ist die Liste die Einleitung, danach nur noch Navigation
  const head = compact ? "" : `
    <h2 class="cf-toc-title">${escapeHTML(t('exporter.toc_title'))}</h2>
    <p class="cf-toc-hint">${escapeHTML(t('exporter.toc_hint'))}</p>`;

  return `<nav class="cf-toc${compact ? " cf-toc--compact" : ""}"
       aria-label="${escapeHTML(t('exporter.toc_title'))}">${head}
    <ol class="cf-toc-list">${items}</ol>
  </nav>`;
}

/** Badge-Zeile über dem Kapiteltitel: "Kapitel 2" + geschätzte Dauer. */
export function renderChapterHead(chapter, index, total, chStats) {
  if (total < 2) return "";
  const duration = chapter.duration?.trim()
    || t('exporter.chip_minutes', { minutes: chStats.minutes });
  return `<div class="cf-chapter-head">
    <span class="cf-badge">${escapeHTML(t('exporter.chapter_badge', { num: index }))}</span>
    <span class="cf-chapter-time">${escapeHTML(duration)}</span>
  </div>`;
}

/** Mitlaufender Punktestand unten rechts. Blendet sich selbst ein. */
export function renderScoreFloat(totalQuestions) {
  if (totalQuestions < 1) return "";
  return `<div class="cf-score" id="cf-score" hidden>
    <span class="cf-score-label">${escapeHTML(t('exporter.score_label'))}</span>
    <strong><span id="cf-score-val">0</span> / ${totalQuestions}</strong>
  </div>`;
}

/**
 * Unsichtbarer Datenträger für shared/progress.js. Kursweit statt pro Seite
 * (Schritt 07: eine permanente Seite - "welches Kapitel gerade sichtbar
 * ist" steht stattdessen an jedem <article class="sb-chapter" data-chapter-id
 * data-index"> selbst und wird von player/player-runtime.js gepflegt).
 */
export function renderPageMeta(course, total, stats) {
  return `<div id="cf-meta" hidden
    data-course="${escapeHTML(course.id || "course")}"
    data-total="${total}"
    data-questions-total="${stats.graded ?? stats.questions}"></div>`;
}

// ── Intern ───────────────────────────────────────────────────────────

function chip(text) {
  return `<span class="cf-chip">${text}</span>`;
}
