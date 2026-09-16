/**
 * importer/importer.js – ZIP-Import
 * ===================================
 * Liest eine SCORM 1.2 ZIP ein und konvertiert den Inhalt in ScriptBase-Kurs-Daten.
 *
 * Ablauf:
 *   1. JSZip dynamisch laden (gleicher Pattern wie exporter/zip-builder.js)
 *   2. ZIP entpacken, alle Dateien in Map
 *   3. imsmanifest.xml parsen → Kurstitel + Kapitelreihenfolge (hrefs)
 *      Fallback: alle .html-Dateien sortiert
 *   4. Pro HTML-Datei: DOMParser → Blöcke via collectBlocks()
 *   5. createCourse() + createChapter() + State.setCourse()
 *
 * Import-Philosophie: verlustarm. Was nicht auf einen Spezial-Block passt,
 * landet als Text-Block – niemals im Nichts. Was bewusst verworfen wird
 * (Navigation, Fortschrittsbalken, Icons), taucht im Import-Report auf.
 *
 * Abhängigkeiten: core/state.js, core/course.js, core/chapter.js, core/block-types.js
 */

import * as State from "../core/state.js";
import { createCourse, addChapter } from "../core/course.js";
import { createChapter } from "../core/chapter.js";
import { createBlock, BLOCK_TYPES, QUESTION_BLOCK_TYPES, SCORING } from "../core/block-types.js";
import { loadProjectFromFile } from "../core/project-io.js";
import { loadJSZip } from "../vendor-loader.js";
import { sanitizeCourse } from "../content/sanitize.js";
import { convertCourseDataUrisToAssets } from "../storage/assets.js";
import { IMPORT_LIMITS } from "../config.js";
import { t } from "../i18n.js";
import { closeOverlay } from "../ui/overlay.js";
import { trimTrailingEmpty } from "../core/utils.js";
import { renderScriptedGraphics, GFX_ATTR } from "./script-graphics.js";

const SVG_NS = "http://www.w3.org/2000/svg";

// ── Public API ──────────────────────────────────────────────────────

/**
 * Verdrahtet den Import-Button mit einem versteckten File-Picker.
 * @param {HTMLButtonElement} button
 */
export function initImportButton(button) {
  button.addEventListener("click", openImportDialog);
}

/** Öffentlicher Zugang für Drag & Drop in app.js */
export function importZipFile(file) {
  return importZip(file);
}

/** Öffnet den Datei-Picker direkt - auch für den Projektstart-Dialog
 *  (app.js, Schritt 10), nicht nur den Topbar-Button. */
export function openImportDialog() {
  const input = document.createElement("input");
  input.type = "file";
  // Schritt 11: neben ZIP/Projektdatei auch einzelne HTML-Dateien annehmen.
  input.accept = ".zip,.sbcourse,application/zip,application/json,.html,.htm,text/html";
  input.onchange = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.name.endsWith(".sbcourse")) {
      loadProjectFromFile(file);
    } else if (/\.html?$/i.test(file.name)) {
      importHtmlFile(file);
    } else {
      importZip(file);
    }
  };
  input.click();
}

/**
 * Hauptfunktion: ZIP einlesen, parsen, als neuen Kurs in State laden.
 * @param {File} file
 */
async function importZip(file) {
  if (State.getCourse()) {
    const ok = confirm(t('importer.replace_confirm', { filename: file.name }));
    if (!ok) return;
  }

  let JSZip;
  try {
    JSZip = await loadJSZip();
  } catch {
    alert(t('importer.jszip_error'));
    return;
  }

  let zip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    alert(t('importer.zip_error', { filename: file.name }));
    return;
  }

  // Alle Dateien in einer flachen Map sammeln
  const fileMap = {};
  zip.forEach((path, entry) => {
    if (!entry.dir) fileMap[path] = entry;
  });

  // Ressourcengrenzen (Schritt 03): vor jeder weiteren Verarbeitung pruefen,
  // damit ein Abbruch das bestehende Projekt garantiert nicht antastet -
  // an dieser Stelle wurde noch nichts aus den Dateien gelesen.
  const fileCount = Object.keys(fileMap).length;
  if (fileCount > IMPORT_LIMITS.maxFiles) {
    alert(t('importer.too_many_files', { filename: file.name, count: fileCount, limit: IMPORT_LIMITS.maxFiles }));
    return;
  }
  // JSZip._data.uncompressedSize ist nicht offiziell dokumentiert, aber seit
  // Jahren stabiler Bestandteil des Zip-Objekts und die einzige Moeglichkeit,
  // die entpackte Groesse ohne vorheriges volles Entpacken abzuschaetzen.
  // Ist sie ausnahmsweise nicht verfuegbar, greift stattdessen die laufende
  // Pruefung waehrend des Entpackens weiter unten.
  const estimatedBytes = Object.values(fileMap)
    .reduce((sum, entry) => sum + (entry._data?.uncompressedSize || 0), 0);
  if (estimatedBytes > IMPORT_LIMITS.maxUncompressedBytes) {
    alert(t('importer.too_large', { filename: file.name, limitMb: Math.round(IMPORT_LIMITS.maxUncompressedBytes / 1048576) }));
    return;
  }

  // Kurstitel + Kapitelliste ermitteln
  let courseTitle = file.name.replace(/\.zip$/i, "");
  let chapters = [];

  const manifestEntry = findManifestEntry(fileMap);
  if (manifestEntry) {
    const xml = new TextDecoder("utf-8").decode(await manifestEntry.async("arraybuffer"));
    const parsed = parseManifest(xml);
    if (parsed.title) courseTitle = parsed.title;
    chapters = parsed.items;
  }

  if (chapters.length === 0) {
    chapters = findHtmlFiles(fileMap).map(href => ({ title: null, href }));
  }

  if (chapters.length === 0) {
    alert(t('importer.no_html', { filename: file.name }));
    return;
  }

  // Kurs aufbauen
  const course  = createCourse(courseTitle);
  const report  = newReport();
  let decodedBytes = 0;
  const unlockRefs = new Map(); // Freischalt-Verweis → Kapitel-ID, siehe resolveUnlockRefs()

  for (const { title: titleHint, href } of chapters) {
    const htmlEntry = resolveFile(fileMap, href);
    if (!htmlEntry) {
      console.warn(`Importer: HTML-Datei nicht gefunden: ${href}`);
      report.missing.push(href);
      noteFinding(report, "error", t('importer.finding_missing_page', { href }));
      continue;
    }
    const htmlBuffer = await htmlEntry.async("arraybuffer");
    const sourceHtml = new TextDecoder("utf-8").decode(htmlBuffer);
    const chapterTitle = titleHint || extractHtmlTitle(sourceHtml) || hrefToTitle(href);
    // Schritt 11: alle Befunde waehrend dieser Seite tragen deren Titel -
    // bei einer spaeter in mehrere Abschnitte zerlegten Einzelseite (siehe
    // "sections" unten) ist das der Titel der GESAMTEN Quellseite, nicht
    // des einzelnen Abschnitts (der steht erst nach dem Walk fest).
    report.currentChapterTitle = chapterTitle;
    // Bilder und Stylesheets vorab aus der ZIP holen – der Block-Walk
    // selbst ist synchron und kann nicht nachladen.
    const assets = await loadAssets(fileMap, sourceHtml, htmlEntry.name, report);
    report.assetBytes += assets.bytes;

    // Zeichnungen, die erst ein Skript des Pakets erzeugt, ebenfalls vorab
    // rendern (siehe importer/script-graphics.js). Zurueck kommt die Seite
    // mit markierten Platzhaltern - aber nur, wenn tatsaechlich welche entstanden.
    const scripted = await renderScriptedGraphics(sourceHtml, src => {
      const entry = resolveAsset(fileMap, src, htmlEntry.name);
      return entry ? entry.async("string") : null;
    });
    if (scripted.failed) noteFinding(report, "warn", t('importer.finding_graphics_failed'));
    assets.graphics = scripted.graphics;
    // Namen der Lernbereiche stehen in manchen Paketen nur im Skript (Schritt 14c).
    assets.scripts = await loadScriptTexts(fileMap, sourceHtml, htmlEntry.name);
    const html = scripted.html;

    // Laufende Groessenpruefung (Schritt 03): die Vorab-Schaetzung oben kann
    // fehlen oder zu niedrig sein; hier zaehlen die tatsaechlich entpackten
    // Bytes. Bei Ueberschreitung sofort abbrechen, OHNE State.setCourse() -
    // das bestehende Projekt bleibt dadurch unangetastet.
    decodedBytes += htmlBuffer.byteLength + assets.bytes;
    if (decodedBytes > IMPORT_LIMITS.maxUncompressedBytes) {
      alert(t('importer.too_large', { filename: file.name, limitMb: Math.round(IMPORT_LIMITS.maxUncompressedBytes / 1048576) }));
      return;
    }

    // Eine Seite mit mehreren Abschnitten kann in Kapitel zerfallen.
    // Nur anbieten, wenn das Paket selbst nur eine Seite mitbringt –
    // sonst mischt man zwei Gliederungsebenen.
    let sections = null;
    if (chapters.length === 1) {
      sections = htmlToChapters(html, report, assets);
      if (sections && !confirm(t('importer.split_confirm', { count: sections.length }))) {
        sections = null;
        resetReport(report);
      }
    }

    if (sections) {
      sections.forEach((sec, i) => {
        const chapter = createChapter(sec.title, i);
        chapter.blocks = sec.blocks;
        addChapter(course, chapter);
        sec.refs.forEach(ref => unlockRefs.set(ref, chapter.id));
      });
      continue;
    }

    const blocks = htmlToBlocks(html, report, assets, chapterTitle);
    const chapter = createChapter(chapterTitle, 0);
    chapter.blocks = blocks;
    addChapter(course, chapter);
  }

  if (course.chapters.length === 0) {
    alert(t('importer.no_chapters'));
    return;
  }

  resolveUnlockRefs(course, unlockRefs, report);
  resolveRecallRefs(course, report);
  detectEmptyAnswers(course, report);
  detectInternalLinks(course, report, chapters.map(c => c.href));

  // Schritt 11: Vorschau vor der Übernahme - der bestehende Kurs (falls
  // vorhanden) bleibt unangetastet, solange hier nicht bestätigt wird.
  const confirmed = await showImportPreview(course, report);
  if (!confirmed) return;

  // Eingebettete Bild-Data-URIs (aus loadAssets(), siehe resolveImageSrc())
  // in IndexedDB-Assets umwandeln, BEVOR der Kurs aktiv wird (Schritt 05,
  // Bugfund F02: sonst landet die komplette Data-URI weiterhin im
  // gespeicherten Dokument und sprengt frueher oder spaeter die Groesse).
  // Der Parser selbst bleibt synchron/unveraendert - diese Umwandlung laeuft
  // erst auf dem fertigen Kursobjekt, nicht waehrend des HTML-Walks.
  let assetCourse;
  try {
    assetCourse = await convertCourseDataUrisToAssets(course);
  } catch (e) {
    console.error("Asset-Umwandlung nach Import fehlgeschlagen:", e);
    alert(t('importer.zip_error', { filename: file.name }));
    return;
  }

  // Bereinigen (F01) unmittelbar bevor der importierte Kurs aktiv wird - der
  // Block-Walk (collectBlocks() etc.) uebernimmt Attribute aus fremdem HTML
  // teils direkt in Blockfelder.
  State.setCourse(sanitizeCourse(assetCourse));
  finishReport(report, course);
  storeLastImportReport(report, course);
}

/**
 * Importiert eine einzelne HTML-Datei ohne ZIP (Schritt 11) - derselbe
 * Block-Walk wie beim ZIP-Import (htmlToChapters()/htmlToBlocks()), nur
 * ohne fileMap: referenzierte Bilder/Stylesheets sind hier zwangsläufig
 * nicht auflösbar (keine Begleitdateien) und laufen über denselben
 * "fehlendes Asset"-Befund wie ein beschädigtes ZIP - kein Sonderfall,
 * kein stiller Verlust.
 * @param {File} file
 */
async function importHtmlFile(file) {
  if (State.getCourse()) {
    const ok = confirm(t('importer.replace_confirm', { filename: file.name }));
    if (!ok) return;
  }

  let html;
  try {
    html = await file.text();
  } catch {
    alert(t('importer.zip_error', { filename: file.name }));
    return;
  }
  if (html.length > IMPORT_LIMITS.maxUncompressedBytes) {
    alert(t('importer.too_large', { filename: file.name, limitMb: Math.round(IMPORT_LIMITS.maxUncompressedBytes / 1048576) }));
    return;
  }

  const report = newReport();
  const assets = emptyAssets();
  const fallbackTitle = file.name.replace(/\.html?$/i, "");
  const courseTitle = extractHtmlTitle(html) || fallbackTitle;
  report.currentChapterTitle = courseTitle;

  const course = createCourse(courseTitle);
  const unlockRefs = new Map();
  const sections = htmlToChapters(html, report, assets);
  if (sections) {
    sections.forEach((sec, i) => {
      const chapter = createChapter(sec.title, i);
      chapter.blocks = sec.blocks;
      addChapter(course, chapter);
      sec.refs.forEach(ref => unlockRefs.set(ref, chapter.id));
    });
  } else {
    const blocks = htmlToBlocks(html, report, assets, courseTitle);
    const chapter = createChapter(courseTitle, 0);
    chapter.blocks = blocks;
    addChapter(course, chapter);
  }

  if (course.chapters.length === 0) {
    alert(t('importer.no_chapters'));
    return;
  }

  resolveUnlockRefs(course, unlockRefs, report);
  resolveRecallRefs(course, report);
  detectEmptyAnswers(course, report);

  const confirmed = await showImportPreview(course, report);
  if (!confirmed) return;

  let assetCourse;
  try {
    assetCourse = await convertCourseDataUrisToAssets(course);
  } catch (e) {
    console.error("Asset-Umwandlung nach Import fehlgeschlagen:", e);
    alert(t('importer.zip_error', { filename: file.name }));
    return;
  }

  State.setCourse(sanitizeCourse(assetCourse));
  finishReport(report, course);
  storeLastImportReport(report, course);
}

// ── ZIP-Hilfsfunktionen ──────────────────────────────────────────────

function findManifestEntry(fileMap) {
  if (fileMap["imsmanifest.xml"]) return fileMap["imsmanifest.xml"];
  return Object.values(fileMap).find(f =>
    f.name.toLowerCase().endsWith("imsmanifest.xml")
  ) ?? null;
}

function findHtmlFiles(fileMap) {
  return Object.keys(fileMap)
    .filter(p => {
      const lower = p.toLowerCase();
      return lower.endsWith(".html") && !lower.includes("scorm_runtime");
    })
    .sort();
}

function resolveFile(fileMap, href) {
  if (!href) return null;
  if (fileMap[href]) return fileMap[href];
  const normalized = href.replace(/^\.?\//, "");
  return fileMap[normalized]
    ?? Object.values(fileMap).find(f => f.name.endsWith(normalized))
    ?? null;
}

// ── Assets aus der ZIP ───────────────────────────────────────────────
//
// Bilder und Stylesheets liegen als eigene Dateien im Paket. Nach dem
// Import ist die ZIP weg, ein relativer Pfad wie "images/ohr.png" zeigt
// dann ins Leere. Deshalb werden Bilder als Data-URI eingebettet und
// externes CSS mitgelesen (sonst verlieren Inline-SVGs ihre Formatierung).

const IMAGE_MIME = {
  png: "image/png",   jpg: "image/jpeg", jpeg: "image/jpeg",
  gif: "image/gif",   svg: "image/svg+xml", webp: "image/webp",
  bmp: "image/bmp",   avif: "image/avif",   ico: "image/x-icon",
};

const MEDIA_EXT = new Set(["mp3", "wav", "ogg", "m4a", "aac", "mp4", "webm", "mov", "avi"]);

function emptyAssets() {
  return { images: {}, css: "", bytes: 0, graphics: {}, scripts: "" };
}

/**
 * Lädt die von einer HTML-Seite referenzierten Assets aus der ZIP.
 *
 * @param {object} fileMap  Pfad → JSZip-Entry
 * @param {string} html     Inhalt der HTML-Datei
 * @param {string} baseHref Pfad der HTML-Datei in der ZIP (für relative Angaben)
 * @param {object} report
 * @returns {Promise<{images: Record<string,string>, css: string, bytes: number}>}
 */
async function loadAssets(fileMap, html, baseHref, report) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = emptyAssets();

  // Externe Stylesheets
  const cssParts = [];
  for (const link of doc.querySelectorAll('link[rel~="stylesheet"][href]')) {
    const href  = link.getAttribute("href");
    const entry = resolveAsset(fileMap, href, baseHref);
    if (!entry) { noteSkipped(report, `<link> ${href}`); continue; }
    try {
      cssParts.push(await entry.async("string"));
    } catch (err) {
      console.warn(`Importer: Stylesheet ${href} nicht lesbar.`, err);
      noteSkipped(report, `<link> ${href}`);
    }
  }
  out.css = cssParts.join("\n");

  // Bilder
  const srcs = new Set();
  doc.querySelectorAll("img[src]").forEach(el => srcs.add(el.getAttribute("src")));
  doc.querySelectorAll("source[srcset]").forEach(el => {
    const first = (el.getAttribute("srcset") || "").split(",")[0]?.trim().split(/\s+/)[0];
    if (first) srcs.add(first);
  });

  for (const src of srcs) {
    if (!src || /^(data:|https?:|\/\/)/i.test(src)) continue;   // schon eingebettet oder extern
    const entry = resolveAsset(fileMap, src, baseHref);
    if (!entry) { noteMissingAsset(report, src); continue; }

    const ext  = fileExtension(src);
    const mime = IMAGE_MIME[ext];
    if (!mime) { noteMissingAsset(report, src); continue; }

    try {
      const base64 = await entry.async("base64");
      out.images[src] = `data:${mime};base64,${base64}`;
      out.bytes += Math.round(base64.length * 0.75);
    } catch (err) {
      console.warn(`Importer: Bild ${src} nicht lesbar.`, err);
      noteMissingAsset(report, src);
    }
  }

  // Medien nur vermerken – ScriptBase hat dafür (noch) keinen Blocktyp
  doc.querySelectorAll("audio[src], video[src], audio source[src], video source[src]")
    .forEach(el => {
      const src = el.getAttribute("src");
      if (src && MEDIA_EXT.has(fileExtension(src))) noteLostMedia(report, src);
    });

  return out;
}

/**
 * Findet eine Asset-Datei in der ZIP – relativ zur HTML-Datei, absolut,
 * und notfalls über den Dateinamen.
 * @returns {object|null} JSZip-Entry
 */
function resolveAsset(fileMap, href, baseHref) {
  if (!href) return null;
  const clean = href.split("#")[0].split("?")[0];
  if (!clean) return null;

  const dir = baseHref.includes("/") ? baseHref.replace(/\/[^/]*$/, "/") : "";
  const candidates = [
    normalizeZipPath(dir + clean),
    normalizeZipPath(clean),
    clean.replace(/^\.?\//, ""),
  ];
  for (const c of candidates) {
    if (c && fileMap[c]) return fileMap[c];
  }

  // Letzter Ausweg: gleicher Dateiname irgendwo im Paket
  const tail = clean.split("/").pop();
  return Object.values(fileMap).find(f => f.name === tail || f.name.endsWith("/" + tail)) ?? null;
}

/** "pages/../images/a.png" → "images/a.png" */
function normalizeZipPath(path) {
  const out = [];
  for (const part of String(path).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

function fileExtension(path) {
  return (path.split("/").pop().split(".").pop() || "").toLowerCase();
}

/** "pages/01_intro.html" → "Intro" */
function hrefToTitle(href) {
  const base = href.split("/").pop().replace(/\.html?$/i, "");
  const cleaned = base.replace(/^[\d_\-]+/, "").replace(/[_\-]/g, " ").trim();
  return cleaned || base;
}

// ── Manifest-Parser (SCORM 1.2 imsmanifest.xml) ──────────────────────

/**
 * Extrahiert Kurstitel und Kapitel-Liste aus dem Manifest.
 * @param {string} xmlString
 * @returns {{ title: string, items: Array<{title: string, href: string}> }}
 */
function parseManifest(xmlString) {
  const doc = new DOMParser().parseFromString(xmlString, "application/xml");

  const title = doc.querySelector("organization > title")?.textContent.trim() ?? "";

  // Ressourcen-Map: identifier → href
  const resourceMap = {};
  doc.querySelectorAll("resource").forEach(res => {
    const id   = res.getAttribute("identifier");
    const href = res.getAttribute("href");
    if (id && href) resourceMap[id] = href;
  });

  const items = [];
  doc.querySelectorAll("item").forEach(item => {
    const ref  = item.getAttribute("identifierref");
    const href = ref ? resourceMap[ref] : null;
    if (!href) return;
    const itemTitle = item.querySelector(":scope > title")?.textContent.trim()
      || hrefToTitle(href);
    items.push({ title: itemTitle, href });
  });

  return { title, items };
}

// ── HTML → Blöcke ────────────────────────────────────────────────────

/**
 * Extrahiert den Seitentitel aus einem HTML-String (für Fallback-Kapiteltitel).
 * @param {string} htmlString
 * @returns {string|null}
 */
function extractHtmlTitle(htmlString) {
  const doc = new DOMParser().parseFromString(htmlString, "text/html");
  return doc.querySelector("title")?.textContent.trim()
    || doc.querySelector("h1")?.textContent.trim()
    || null;
}

/**
 * Parst einen HTML-String und gibt ein Array von Block-Objekten zurück.
 *
 * Bugfund: der Kapiteltitel kommt bei mehrseitigen Paketen aus dem Manifest
 * (oder <title>/Dateiname), waehrend die Seite selbst haeufig zusaetzlich
 * eine eigene <h1> mit demselben Text traegt (siehe htmlToChapters(), die
 * genau das fuer den EINSEITIGEN Zerlege-Pfad schon beruecksichtigt). Ohne
 * Abgleich blieb diese <h1> als normaler Block erhalten - der Titel erschien
 * im Player einmal als generierte Kapitelueberschrift und ein zweites Mal
 * als erster Inhaltsblock. Nur bei TEXTGLEICHEM Treffer entfernen, sonst
 * ginge eine Seite verloren, deren erste Ueberschrift bewusst etwas anderes
 * sagt als der Kapiteltitel.
 * @param {string} htmlString
 * @param {object} [report]
 * @param {object} [assets]
 * @param {string|null} [expectedTitle] - der bereits feststehende Kapiteltitel
 * @returns {object[]}
 */
function htmlToBlocks(htmlString, report = newReport(), assets = emptyAssets(), expectedTitle = null) {
  const prepared = prepareDocument(htmlString, report, assets);
  if (!prepared) return [];
  stripRedundantPageHeading(prepared.root, expectedTitle);
  const blocks = collectChildBlocks(prepared.root, prepared.ctx);
  // Erst am Ende zählen: während des Walks würden verschachtelte Mappings
  // (z. B. .dis-card mit eigenem Körper) ihre Blöcke doppelt melden.
  blocks.forEach(b => countBlock(report, b.type));
  return blocks;
}

/** Vergleichsform für Titelabgleich: Weißraum vereinheitlicht, Groß-/Kleinschreibung ignoriert. */
function normalizeTitleForCompare(s) {
  return (s || "").replace(/\s+/g, " ").trim().toLowerCase();
}

// Wegmarke wie "Anatomie: Hüfte und Knie · Kapitel 3 von 11" - in vielen
// Vorlagen eine kleine graue Zeile ueber der Kapitelueberschrift. Der Player
// erzeugt Kurstitel UND Kapitelposition selbst (siehe player/renderer.js und
// die Kapitel-Kopfzeile im Export), die Zeile stuende danach also doppelt da.
// Schlimmer: nach einem Import stimmt ihre Nummer nicht mehr zwangslaeufig
// mit der tatsaechlichen Kapitelposition ueberein (real beobachtet: "Kapitel 0"
// und "Kapitel 2" auf der dritten Seite von anatomie_huefte_und_knie.zip).
// Bewusst eng gefasst: NUR wenn der gesamte Absatz aus "<kurzer Text>
// <Trennzeichen> Kapitel <Zahl>[ von <Zahl>]" besteht.
const CHAPTER_BREADCRUMB = /^.{1,80}[·•|]\s*kapitel\s+\d+(\s+von\s+\d+)?\.?$/i;

/**
 * Baut einen TEXT-Block - oder gibt null zurück, wenn der Inhalt nur eine
 * Kapitel-Wegmarke ist (siehe CHAPTER_BREADCRUMB). Der Befund landet im
 * Import-Bericht, verschwindet also nicht stillschweigend.
 * @param {string} html
 * @param {object} ctx
 * @returns {object|null}
 */
function textBlockOrSkip(html, ctx) {
  if (CHAPTER_BREADCRUMB.test(normalizeTitleForCompare(stripTags(html)))) {
    noteSkipped(ctx?.report, "Kapitel-Wegmarke");
    return null;
  }
  const block = createBlock(BLOCK_TYPES.TEXT);
  block.content = html;
  return block;
}

/**
 * Entfernt die erste ECHTE Überschrift (h1-h3) aus root, wenn ihr Text exakt
 * dem bereits feststehenden Kapiteltitel entspricht - siehe htmlToBlocks().
 *
 * Bugfund: die erste Überschrift im Dokument ist bei einem von ScriptBase
 * selbst exportierten Paket die Chrome-Zeile `<h2 class="cf-chapter-title">`
 * (bzw. das `<h2 class="cf-toc-title">Ablauf` der Ablauf-Navigation). Ein
 * blosses querySelector("h1, h2, h3") traf also die Chrome-Ueberschrift,
 * entfernte die (die ohnehin herausgefiltert wird) und liess die echte,
 * doppelte `<h1>` weiter unten stehen. Chrome-Ueberschriften - auch solche
 * INNERHALB eines Chrome-Containers wie der TOC-<nav> - werden deshalb
 * uebersprungen.
 * @param {Element} root
 * @param {string|null} expectedTitle
 */
function stripRedundantPageHeading(root, expectedTitle) {
  if (!expectedTitle) return;
  const wanted = normalizeTitleForCompare(expectedTitle);
  for (const heading of root.querySelectorAll("h1, h2, h3")) {
    if (isChromeSelfOrAncestor(heading, root)) continue;
    if (normalizeTitleForCompare(heading.textContent) === wanted) heading.remove();
    return; // nur die erste echte Ueberschrift kann das Titel-Duplikat sein
  }
}

/** true, wenn das Element selbst oder ein Vorfahre (bis root) Chrome ist. */
function isChromeSelfOrAncestor(el, root) {
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    if (isChrome(node, node.tagName.toLowerCase())) return true;
    if (node === root) break;
  }
  return false;
}

/**
 * Zerlegt eine HTML-Seite an ihren Abschnitten in mehrere Kapitel.
 *
 * Viele KI-erzeugte Kurse sind EINE Seite mit <section>-Blöcken, während das
 * Manifest nur ein einziges SCO meldet. Ohne Zerlegung landet alles in einem
 * Riesenkapitel – und damit ohne Ablaufübersicht und ohne Fortschritt, weil
 * beides erst ab zwei Kapiteln entsteht.
 *
 * @param {string} htmlString
 * @param {object} report
 * @param {object} assets
 * @returns {Array<{title: string, blocks: object[]}>|null} null wenn nur ein Abschnitt
 */
function htmlToChapters(htmlString, report = newReport(), assets = emptyAssets()) {
  const prepared = prepareDocument(htmlString, report, assets);
  if (!prepared) return null;
  const { root, ctx } = prepared;

  const sections = findSections(root);
  if (!sections) return null;

  const chapters = [];

  // Alles vor dem ersten Abschnitt gehört zur Einleitung und wandert
  // vor den Inhalt des ersten Kapitels. "Erster" meint den Quelltext -
  // findSections() kann einen eingeblendeten Bereich ans Ende sortiert haben.
  const first = sections.reduce((a, b) => (a.compareDocumentPosition(b) & 2 ? b : a));
  const intro = [];
  for (const child of root.children) {
    if (child === first || child.contains(first)) break;
    intro.push(...collectBlocks(child, ctx));
  }
  const wrapper = first.parentElement;
  if (wrapper && wrapper !== root) {
    for (const child of wrapper.children) {
      if (child === first) break;
      intro.push(...collectBlocks(child, ctx));
    }
  }

  sections.forEach((section, i) => {
    const heading = section.querySelector("h1, h2, h3");
    const title = heading?.textContent.trim() || `Kapitel ${i + 1}`;
    // Die Überschrift wird zum Kapiteltitel – nicht zusätzlich als Block
    const clone = section.cloneNode(true);
    clone.querySelector("h1, h2, h3")?.remove();
    const blocks = collectChildBlocks(clone, ctx);
    // Unter diesen Kennungen verweisen Freischaltungen auf das Kapitel
    // (Schritt 14d, siehe resolveUnlockRefs()): Kapitelnummer eines
    // Lernpfad-Pakets bzw. Kapitel-ID des eigenen Exports.
    const refs = [];
    if (section.getAttribute("data-kap")) refs.push("@kap:" + section.getAttribute("data-kap").trim());
    if (section.getAttribute("data-chapter-id")) refs.push("@id:" + section.getAttribute("data-chapter-id"));
    chapters.push({ title, blocks: i === 0 ? intro.concat(blocks) : blocks, refs });
  });

  chapters.forEach(ch => ch.blocks.forEach(b => countBlock(report, b.type)));
  return chapters.length >= 2 ? chapters : null;
}

/**
 * Sucht die Abschnitte, die sich als eigene Kapitel eignen: die größte
 * Gruppe von <section>-Geschwistern, die jeweils eine Überschrift haben.
 *
 * @param {Element} root
 * @returns {Element[]|null}
 */
function findSections(root) {
  // article.sb-chapter: ScriptBases eigener Ein-Seiten-Export (Schritt 07).
  // Bugfund: ohne ihn kam beim Wiedereinlesen nur das erste Kapitel an - alle
  // weiteren stehen dort als <article hidden> und galten als Bedienelement.
  const candidates = [...root.querySelectorAll("section, article.sb-chapter")]
    .filter(s => s.querySelector("h1, h2, h3") && stripTags(s.innerHTML));
  if (candidates.length < 2) return null;

  const byParent = new Map();
  for (const s of candidates) {
    const key = s.parentElement;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(s);
  }

  let best = null;
  for (const list of byParent.values()) {
    if (!best || list.length > best.length) best = list;
  }
  return best && best.length >= 2 ? togglePanelsLast(best) : null;
}

/**
 * Ein Abschnitt, den ein Knopf per aria-controls ein- und ausblendet (z.B.
 * "Meine Übersicht"), gehört nicht in die Lesereihenfolge, auch wenn er im
 * Quelltext vor den Kapiteln steht - er wandert hinter sie. Steuern die
 * Knöpfe ALLE Abschnitte (Tab-Oberfläche), bleibt die Reihenfolge.
 * @param {Element[]} sections
 * @returns {Element[]}
 */
function togglePanelsLast(sections) {
  const controlled = new Set();
  sections[0].ownerDocument.querySelectorAll("[aria-controls]").forEach(c =>
    c.getAttribute("aria-controls").split(/\s+/).forEach(id => id && controlled.add(id)));
  const isPanel = s => !!s.id && controlled.has(s.id);
  const panels = sections.filter(isPanel);
  if (panels.length === 0 || panels.length === sections.length) return sections;
  return sections.filter(s => !isPanel(s)).concat(panels);
}

/** Gemeinsame Vorarbeit von htmlToBlocks und htmlToChapters. */
function prepareDocument(htmlString, report, assets) {
  const doc = new DOMParser().parseFromString(htmlString, "text/html");

  // Wurzel in Prioritätsreihenfolge suchen.
  // Wichtig: NICHT querySelector("main, article, …, body") – eine Selektor-Liste
  // liefert das erste Element in Dokumentreihenfolge, und <body> ist Vorfahr
  // von allem anderen, gewinnt also immer.
  const root = doc.querySelector("main")
    || doc.querySelector("article")
    || doc.querySelector(".content")
    || doc.querySelector("#content")
    || doc.body;
  if (!root) return null;

  const ctx = {
    // Externe Stylesheets kommen vor dem Dokument-CSS, damit <style>
    // im Dokument wie im Browser das letzte Wort behält.
    css:    extractCssContext(doc, assets.css),
    script: extractScriptText(doc),
    areaNames: extractAreaNames(extractScriptText(doc) + "\n" + (assets.scripts || "")),
    assets,
    report,
  };
  return { root, ctx };
}

/**
 * Walk über die Kindknoten eines Elements.
 *
 * Anders als ein reiner Element-Walk berücksichtigt das auch Text, der direkt
 * im Container steht ("mixed content"). Genau dort ging bisher der Großteil
 * fremder Inhalte verloren: <div class="box">Titel-Div + loser Text</div>.
 *
 * @param {Element} el
 * @param {object} ctx
 * @returns {object[]}
 */
function collectChildBlocks(el, ctx) {
  const out = [];
  let run = [];              // gesammelte Inline-Fragmente
  let lastWasElement = false;

  const flush = () => {
    const html = run.join("").trim();
    run = [];
    lastWasElement = false;
    if (!html || !stripTags(html)) return;
    const block = textBlockOrSkip(html, ctx);
    if (block) out.push(block);
  };

  for (const node of el.childNodes) {
    // Reiner Text
    if (node.nodeType === 3) {
      const txt = node.textContent;
      if (txt.trim()) {
        run.push(escapeHtml(txt));
        lastWasElement = false;
      } else if (run.length) {
        run.push(" ");
      }
      continue;
    }
    if (node.nodeType !== 1) continue;

    // Bedien-Elemente auch dann filtern, wenn sie inline sind
    // (z. B. <span class="quiz-badge">3 Fragen</span>)
    if (isChrome(node, node.tagName.toLowerCase())) {
      noteSkipped(ctx.report, describeEl(node, node.tagName.toLowerCase()));
      continue;
    }

    // Inline-Element ohne Block-Kinder → Teil des laufenden Textes
    if (isInline(node) && !hasBlockChildren(node)) {
      if (lastWasElement) run.push(" ");
      run.push(node.outerHTML);
      lastWasElement = true;
      continue;
    }

    flush();
    out.push(...collectBlocks(node, ctx));
  }
  flush();
  return out;
}

/**
 * Konvertiert ein Element in 0-n Block-Objekte.
 * @param {Element} el
 * @param {object} ctx
 * @returns {object[]}
 */
function collectBlocks(el, ctx) {
  const tag = el.tagName?.toLowerCase();
  if (!tag) return [];

  // ── Chrome: Navigation, Fortschritt, Platzhalter ───────────────
  if (isChrome(el, tag)) {
    noteSkipped(ctx.report, describeEl(el, tag));
    return [];
  }

  // ── Überschriften ──────────────────────────────────────────────
  if (/^h[1-6]$/.test(tag)) {
    const content = el.innerHTML.trim();
    if (!stripTags(content)) return [];
    const block = createBlock(BLOCK_TYPES.HEADING);
    block.content = content;
    block.level   = Math.min(3, parseInt(tag[1], 10));
    return [block];
  }

  // ── Absatz ─────────────────────────────────────────────────────
  if (tag === "p") {
    // Bugfund: anders als beim generischen Container-Walk (collectChildBlocks)
    // lief ein <p> bisher direkt ueber sein rohes innerHTML, OHNE Bedien-
    // elemente darin zu filtern. Ein <button> ist gueltiges Fliesstext-Inhalt
    // eines <p> und damit kein Einzelfall - hier konkret zwei "Auswerten"/
    // "Noch einmal"-Buttons eines Selbsttests, deren Beschriftung nach dem
    // Bereinigen (sanitizeRichText entfernt <button>, behaelt aber den Text)
    // als nackter Text im Kurs uebrig geblieben waere.
    const clone = el.cloneNode(true);
    clone.querySelectorAll("*").forEach(child => {
      if (isChrome(child, child.tagName.toLowerCase())) child.remove();
    });
    const html = clone.innerHTML.trim();
    if (!stripTags(html)) return [];
    const block = textBlockOrSkip(html, ctx);
    return block ? [block] : [];
  }

  // ── Listen ─────────────────────────────────────────────────────
  if (tag === "ul" || tag === "ol") {
    const items = [...el.querySelectorAll(":scope > li")]
      .map(li => li.innerHTML.trim())
      .filter(html => stripTags(html));
    if (items.length === 0) return [];
    const block = createBlock(BLOCK_TYPES.LIST);
    block.items   = items;
    block.ordered = tag === "ol";
    return [block];
  }

  // ── Zuordnungs-Tabelle (Select je Zeile) vor der Standard-Tabelle ──
  if (tag === "table" && isMatchTable(el)) {
    const block = matchTableToZuordnung(el, ctx);
    if (block) return [block];
    // kein verwertbares Paar → als normale Tabelle weiterreichen
  }

  // ── Tabelle ────────────────────────────────────────────────────
  if (tag === "table") {
    const rows = [...el.querySelectorAll("tr")].map(tr =>
      [...tr.querySelectorAll("td, th")].map(cell => cell.innerHTML.trim())
    ).filter(r => r.length > 0);
    if (rows.length === 0) return [];
    const block = createBlock(BLOCK_TYPES.TABLE);
    block.rows = rows;
    return [block];
  }

  // ── Trennlinie ─────────────────────────────────────────────────
  if (tag === "hr") return [createBlock(BLOCK_TYPES.DIVIDER)];

  // ── Bild ───────────────────────────────────────────────────────
  if (tag === "img") {
    const src = resolveImageSrc(el.getAttribute("src"), ctx);
    if (!src) return [];
    const block = createBlock(BLOCK_TYPES.IMAGE);
    block.src = src;
    block.alt = el.getAttribute("alt") || "";
    return [block];
  }

  // ── Figure (Bild + Caption) ────────────────────────────────────
  if (tag === "figure") {
    const img = el.querySelector("img");
    const svg = el.querySelector("svg");
    const gfx = !img && !svg ? scriptedGraphic(el, ctx) : null;
    if (!img && !svg && !gfx) return collectChildBlocks(el, ctx);
    const block = createBlock(BLOCK_TYPES.IMAGE);
    block.src     = img ? resolveImageSrc(img.getAttribute("src"), ctx)
                  : gfx ? gfx.src
                        : svgToDataUri(svg, ctx.css);
    block.alt     = img?.getAttribute("alt") || gfx?.alt || "";
    // Bugfund: <figure class="atm-bild"> traegt Titel und Quellenangabe nicht
    // in <figcaption>, sondern wie die atm-bild-Box in eigenen Elementen. Der
    // atm-bild-Zweig erreicht <figure> nie - die Quellenangaben fielen weg.
    block.caption = el.querySelector("figcaption")?.textContent.trim() || atmImageCaption(el);
    if (!block.src) return [];
    return [block];
  }

  // ── Inline-SVG → Bild mit Data-URI ─────────────────────────────
  // Der häufigste Grund für "Assets fehlen": Grafiken stecken als <svg>
  // direkt im HTML statt als Datei. Wir serialisieren sie mitsamt der
  // relevanten CSS-Regeln zu einem eigenständigen Bild.
  if (tag === "svg") {
    if (isIconSvg(el)) {
      noteSkipped(ctx.report, "<svg> (Icon)");
      return [];
    }
    const src = svgToDataUri(el, ctx.css);
    if (!src) return [];
    const block = createBlock(BLOCK_TYPES.IMAGE);
    block.src = src;
    block.alt = el.querySelector("title")?.textContent.trim()
      || el.getAttribute("aria-label")
      || "";
    return [block];
  }

  // ── Audio / Video ──────────────────────────────────────────────
  // Kein passender Blocktyp. loadAssets() hat den Verlust bereits
  // vermerkt – hier nur nicht nochmal als "Bedienelement" zählen.
  if (tag === "audio" || tag === "video") return [];

  // ── YouTube-iframe ─────────────────────────────────────────────
  if (tag === "iframe") {
    const src = el.getAttribute("src") || "";
    if (!src.includes("youtube.com") && !src.includes("youtu.be")) {
      noteSkipped(ctx.report, "<iframe> (kein YouTube)");
      return [];
    }
    const block = createBlock(BLOCK_TYPES.YOUTUBE);
    block.url   = src;
    block.title = el.getAttribute("title") || "";
    return [block];
  }

  // ── Aufgaben und Zeichnungen skriptgesteuerter Pakete ──────────
  // Vor atm-*: die Gelenkkarte traegt zusaetzlich die Klasse atm-bild.
  const scriptedBlocks = collectScriptedBlocks(el, ctx);
  if (scriptedBlocks) return scriptedBlocks;

  // ── ScriptBase-eigenes Format (atm-*) ──────────────────────────
  const atmBlocks = collectAtmBlocks(el, ctx);
  if (atmBlocks) return atmBlocks;

  // ── Fremde Kurs-Formate ────────────────────────────────────────
  const foreign = collectForeignBlocks(el, ctx);
  if (foreign) return foreign;

  // ── Container → Kinder rekursiv verarbeiten ────────────────────
  if (CONTAINER_TAGS.has(tag)) return collectChildBlocks(el, ctx);

  // ── Unbekanntes Block-Element: Inhalt trotzdem retten ──────────
  const inner = el.innerHTML.trim();
  if (stripTags(inner)) {
    const block = textBlockOrSkip(inner, ctx);
    return block ? [block] : [];
  }
  noteSkipped(ctx.report, describeEl(el, tag));
  return [];
}

/**
 * Übersetzt ein src-Attribut in etwas, das nach dem Import noch funktioniert.
 * Paketinterne Pfade werden durch die eingebettete Data-URI ersetzt; ein
 * Pfad, zu dem keine Datei gefunden wurde, ist wertlos und fällt weg.
 *
 * @param {string|null} raw
 * @param {object} ctx
 * @returns {string} src oder "" wenn unbrauchbar
 */
function resolveImageSrc(raw, ctx) {
  const src = (raw || "").trim();
  if (!src) return "";
  if (/^(data:|https?:|\/\/)/i.test(src)) return src;      // schon eigenständig
  const embedded = ctx.assets?.images?.[src];
  if (embedded) return embedded;
  noteMissingAsset(ctx.report, src);
  return "";
}

// ── ScriptBase-Format (atm-*) ────────────────────────────────────────

/**
 * Erkennt die Klassen aus dem KI-Prompt (importer/prompt-dialog.js).
 * Gibt null zurück, wenn das Element kein atm-Element ist.
 * @returns {object[]|null}
 */
function collectAtmBlocks(el, ctx) {
  const classes = classTokens(el);
  if (!classes.some(c => c.startsWith("atm-"))) return null;

  /** Prüft ein Teilwort, aber nur innerhalb von atm-* Klassen. */
  const atm = sub => classes.some(c => c.startsWith("atm-") && c.includes(sub));

  // Navigation ist reines Bedienzeug und fliegt immer raus
  if (atm("nav")) {
    noteSkipped(ctx.report, "." + classes.find(c => c.startsWith("atm-")));
    return [];
  }

  // Bildbox — atm-bild
  // Die Vorlage kennt zwei Zustaende: die leere Platzhalter-Box mit
  // Suchbegriffen und, als .hat-bild, die fertige Abbildung mit Titel und
  // Quellenangabe. Nur die leere ist wegwerfbar.
  // Exakt geprueft, damit die Teile der Box (.atm-bild-titel, -quelle) nicht
  // selbst als leere Bildbox gelten und ihren Text verlieren.
  if (classes.includes("atm-bild")) {
    const img = el.querySelector("img");
    const gfx = img ? null : scriptedGraphic(el, ctx);
    const src = img ? resolveImageSrc(img.getAttribute("src"), ctx) : gfx?.src || "";
    if (!src) {
      // Bugfund: derselbe Rahmen dient auch als Steckbrief-Kasten (Ueberschrift
      // plus Liste, kein Bild) - der fiel bisher als leerer Platzhalter weg.
      // Die echten Platzhalter der Vorlagen tragen nur Titel und Suchbegriffe.
      if (!img && el.querySelector("h3, h4, h5, ul, ol, table")) return collectChildBlocks(el, ctx);
      notePlaceholder(ctx.report, ".atm-bild");
      return [];
    }
    const block   = createBlock(BLOCK_TYPES.IMAGE);
    block.src     = src;
    block.alt     = img?.getAttribute("alt") || gfx?.alt || "";
    block.caption = atmImageCaption(el);
    if (gfx?.width) block.width = gfx.width;
    return [block];
  }

  // Videobox — atm-video: dasselbe Muster, echter Link statt echtem Bild
  if (classes.includes("atm-video")) {
    const link = [...el.querySelectorAll("a[href]")]
      .map(a => a.getAttribute("href") || "")
      .find(href => /youtube\.com|youtu\.be/i.test(href));
    if (!link) {
      notePlaceholder(ctx.report, ".atm-video");
      return [];
    }
    const block = createBlock(BLOCK_TYPES.YOUTUBE);
    block.url   = link;
    block.title = el.querySelector(".atm-video-titel")?.textContent.trim() || "";
    return [block];
  }

  // Zeitverlauf-Schritt — atm-zeit-schritt (z.B. Heilungsphasen mit Tages-/
  // Wochenangabe: <span class="atm-zeit-zeit">Tag 0 bis 7</span> +
  // <div class="atm-zeit-titel">Phasenname</div> + <p>-Erklaerung).
  // Bugfund: ohne eigene Erkennung faellt der Schritt auf den generischen
  // Container-Walk zurueck - Zeitangabe UND Phasenname werden dabei zu ZWEI
  // eigenstaendigen, gleichrangigen Textbloecken VOR den Erklaerungsabsaetzen,
  // statt wie im Original als EINE zusammengehoerige Kopfzeile ueber dem Text
  // zu erscheinen. Kein Inhaltsverlust, aber die Gliederung des Zeitverlaufs
  // ging verloren. Zeit+Titel werden jetzt zu einer Kapitelunterueberschrift
  // zusammengefasst, der restliche Inhalt (i.d.R. <p>-Absaetze) folgt normal.
  if (atm("zeit-schritt")) {
    const clone = el.cloneNode(true);
    const zeit  = clone.querySelector(".atm-zeit-zeit")?.textContent.trim() || "";
    const titel = clone.querySelector(".atm-zeit-titel")?.textContent.trim() || "";
    clone.querySelector(".atm-zeit-zeit")?.remove();
    clone.querySelector(".atm-zeit-titel")?.remove();
    const headingText = [zeit, titel].filter(Boolean).join(" – ");
    const blocks = [];
    if (headingText) {
      const heading = createBlock(BLOCK_TYPES.HEADING);
      heading.level   = 3;
      heading.content = escapeHtml(headingText);
      blocks.push(heading);
    }
    blocks.push(...collectChildBlocks(clone, ctx));
    return blocks;
  }

  // Karteikarte — <details class="atm-karteikarte"><summary>Frage</summary>Antwort</details>
  // Bugfund: dasselbe Frage/aufklappbare-Antwort-Muster wie die "Mitdenkfrage"
  // (atm-frage + <details class="atm-loesung">) weiter unten, nur mit anderem
  // Klassennamen UND direkt auf dem <details> selbst statt auf einem
  // umschliessenden Container. Ohne eigene Erkennung faellt <details> auf
  // CONTAINER_TAGS zurueck: <summary> UND Antwort erscheinen dann als
  // gleichrangige, IMMER SICHTBARE Textbloecke hintereinander - die Karteikarte
  // verraet ihre Antwort damit sofort, statt sie wie im Original erst nach
  // einem Klick zu zeigen.
  if (atm("karteikarte") && el.tagName.toLowerCase() === "details") {
    const clone   = el.cloneNode(true);
    const summary = clone.querySelector(":scope > summary");
    const question = summary?.innerHTML.trim() || "";
    summary?.remove();
    const solution = clone.innerHTML.trim();
    if (question || stripTags(solution)) {
      const block = createBlock(BLOCK_TYPES.AUFGABE);
      block.content  = question;
      block.solution = solution;
      return [block];
    }
  }

  // Muskeldatenblatt — atm-muskel
  if (atm("muskel")) {
    const block = createBlock(BLOCK_TYPES.MUSKEL);
    block.name  = el.querySelector("h3, h4, h5")?.textContent.trim() || "";
    const FELDER = { ursprung: 1, ansatz: 1, funktion: 1, innervation: 1 };
    const rest = [];
    el.querySelectorAll("dt").forEach(dt => {
      const label = dt.textContent.trim();
      const key   = label.toLowerCase().replace(/[:\s]+$/, "");
      const dd    = dt.nextElementSibling;
      if (!dd || dd.tagName.toLowerCase() !== "dd") return;
      if (FELDER[key]) block[key] = dd.innerHTML.trim();
      // Die Vorlage kennt auch Felder wie "Anteile" oder "Reflex", fuer die
      // der Blocktyp keine Spalte hat. Ohne Auffangen fielen sie lautlos weg.
      else rest.push(`<strong>${escapeHtml(label)}</strong> ${dd.innerHTML.trim()}`);
    });
    if (rest.length === 0) return [block];
    const extra = createBlock(BLOCK_TYPES.TEXT);
    extra.content = rest.join("<br>");
    return [block, extra];
  }

  // Selbsttest-Container — atm-quiz mit .atm-frage darin
  // Der Container buendelt in der Vorlage mehrere Fragen, die ihr eigenes
  // Antwortformat mitbringen. Wird er selbst zur Frage gemacht, faellt das
  // ganze Kapitel auf einen Block mit leeren Optionen zusammen.
  if (atm("quiz") && el.querySelector(".atm-frage")) {
    const blocks = [];
    // Das Wort "Selbsttest" steht in der Vorlage nur im CSS (::before).
    // Ohne Ergaenzung bliebe die Ueberschrift als "zu den Grundlagen" stehen.
    const clone = el.cloneNode(true);
    const head  = clone.querySelector(":scope > h3, :scope > h4");
    if (head) {
      const text  = head.textContent.trim();
      const block = createBlock(BLOCK_TYPES.HEADING);
      block.level   = 3;
      block.content = /^selbsttest/i.test(text) ? text : `Selbsttest ${text}`;
      blocks.push(block);
      head.remove();
    }
    return blocks.concat(collectChildBlocks(clone, ctx));
  }

  // MC (1 richtig) — atm-quiz
  if (atm("quiz") && !atm("quiz-multi")) {
    const block = createBlock(BLOCK_TYPES.QUIZ);
    block.question = el.querySelector("p")?.innerHTML.trim() || "";
    const options  = [...el.querySelectorAll("li")].map(li => li.textContent.trim());
    block.options  = options.length > 0 ? options : ["", "", "", ""];
    const correct  = parseInt(el.getAttribute("data-correct") || "0", 10);
    block.correct  = isNaN(correct) ? 0 : correct;
    return [block];
  }

  // MC (mehrere richtig) — atm-quiz-multi
  if (atm("quiz-multi")) {
    const block = createBlock(BLOCK_TYPES.QUIZ_MULTI);
    block.question = el.querySelector("p")?.innerHTML.trim() || "";
    const options  = [...el.querySelectorAll("li")].map(li => li.textContent.trim());
    block.options  = options.length > 0 ? options : ["", "", "", ""];
    const correct  = (el.getAttribute("data-correct") || "0")
      .split(",").map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
    block.correct  = correct.length > 0 ? correct : [0];
    return [block];
  }

  // Wahr / Falsch — atm-wahr-falsch
  if (atm("wahr-falsch")) {
    const block = createBlock(BLOCK_TYPES.TRUE_FALSE);
    block.statement = el.querySelector("p")?.textContent.trim() || el.textContent.trim();
    block.correct   = (el.getAttribute("data-correct") || "wahr").toLowerCase() === "wahr";
    return [block];
  }

  // Lückentext — atm-luecke
  if (atm("luecke")) {
    const block  = createBlock(BLOCK_TYPES.LUECKE);
    block.text   = el.querySelector("p")?.textContent.trim() || "";
    const blanks = [...el.querySelectorAll("ul li, ol li")].map(li => li.textContent.trim());
    block.blanks = blanks.length > 0 ? blanks : [""];
    return [block];
  }

  // Zuordnung — atm-zuordnung
  if (atm("zuordnung")) {
    const pairs = [...el.querySelectorAll("li[data-links]")].map(li => ({
      left:  li.getAttribute("data-links")  || "",
      right: li.getAttribute("data-rechts") || "",
    }));
    if (pairs.length === 0) return [];
    const block = createBlock(BLOCK_TYPES.ZUORDNUNG);
    block.pairs = pairs;
    return [block];
  }

  // Lern-Boxen. Reihenfolge beachten: spezifischere Muster vor "tipp".
  const LERNBOX_MAP = [
    ["lernziele", BLOCK_TYPES.LERNZIELE],
    ["eselsbr",   BLOCK_TYPES.ESELSBRUECKE],
    ["merke",     BLOCK_TYPES.MERKE],
    ["klinik",    BLOCK_TYPES.KLINIK],
    ["reflexion", BLOCK_TYPES.REFLEXION],
    ["aufgabe",   BLOCK_TYPES.AUFGABE],
    ["info",      BLOCK_TYPES.INFO],
    ["tipp",      BLOCK_TYPES.TIPP],
  ];
  // Bugfund (Rundreise-Fehler): exporter/block-to-html.js stellt diesen
  // Boxen ohne eigenen Titel ein fest verdrahtetes Label als <strong> voran
  // ("Merke", "Zur Reflexion", ...). Nur h3/h4/h5 galt beim Wiedereinlesen
  // als Titelzeile (siehe heading?.remove() unten) - das <strong>-Label
  // blieb also im Inhalt stehen, und der naechste Export zeigte den Titel
  // ein zweites Mal an. Jeder weitere Export/Import-Durchlauf eines von
  // ScriptBase selbst erzeugten Pakets haette das Label so vervielfacht.
  const FIXED_BOX_LABELS = {
    [BLOCK_TYPES.LERNZIELE]:    "lernziele dieses kapitels",
    [BLOCK_TYPES.MERKE]:        "merke",
    [BLOCK_TYPES.ESELSBRUECKE]: "eselsbrücke",
    [BLOCK_TYPES.TIPP]:         "tipp",
    [BLOCK_TYPES.REFLEXION]:    "zur reflexion",
    [BLOCK_TYPES.AUFGABE]:      "aufgabe",
    [BLOCK_TYPES.KLINIK]:       "klinischer bezug",
    [BLOCK_TYPES.INFO]:         "info",
  };
  for (const [pattern, blockType] of LERNBOX_MAP) {
    if (!atm(pattern)) continue;
    const block   = createBlock(blockType);
    // Kennung des Merkkastens (Schritt 14e): die Quelle nummeriert selbst
    // (data-merke-id="k1"), der eigene Export traegt hier die alte Block-ID.
    // Beides wird nach dem Walk in resolveRecallRefs() aufgeloest.
    const code = el.getAttribute("data-merke-id") || el.getAttribute("data-id") || "";
    if (code) block.recallCode = code;
    const clone   = el.cloneNode(true);
    const heading = clone.querySelector("h3, h4, h5");
    // Die Titelzeile der Box baut der Export aus dem Blocktyp neu auf. Bleibt
    // sie zusaetzlich im Inhalt stehen, steht der Titel hinterher doppelt da.
    heading?.remove();
    if ("title" in block && heading) block.title = heading.textContent.trim();
    // Zusaetzlich pruefen, ob das fest verdrahtete Export-Label als <strong>
    // voransteht (siehe FIXED_BOX_LABELS). Bewusst UNABHAENGIG davon, ob oben
    // schon eine Ueberschrift gefunden wurde: nach einem doppelten
    // Export/Import-Durchlauf stehen beide Artefakte nebeneinander
    // ("<strong>Lernziele dieses Kapitels</strong><h3>Lernziele dieses
    // Kapitels</h3>..." - real so in Dateien/anatomie_huefte_und_knie.zip).
    // Eine Kopplung an "kein heading gefunden" liess genau diesen Fall durch.
    const label   = FIXED_BOX_LABELS[blockType];
    const firstEl = clone.firstElementChild;
    if (label && firstEl?.tagName.toLowerCase() === "strong" &&
        normalizeTitleForCompare(firstEl.textContent) === label) {
      firstEl.remove();
    }
    // Kein blosses "p" mehr als Inhalt: das warf bei mehreren Absaetzen
    // alles ausser dem ersten weg.
    const inner = clone.querySelector(".content, .text");
    block.content = (inner?.innerHTML ?? clone.innerHTML).trim();
    // Kaesten ohne Titelfeld bekommen beim Export ein festes Label. Entbehrlich
    // ist nur eine Ueberschrift, die dasselbe sagt - eine eigene ("Am Ende
    // kannst du …", von der die Liste darunter grammatisch abhaengt) ging
    // bisher mit verloren.
    const headingText = heading ? normalizeTitleForCompare(heading.textContent) : "";
    const genericHeading = headingText === label || /^(lern)?ziele? (dieses|des) kapitels:?$/.test(headingText);
    if (heading && !("title" in block) && !genericHeading) {
      block.content = `<p><strong>${heading.innerHTML.trim()}</strong></p>${block.content}`;
    }
    return [block];
  }

  // Warnkasten — atm-achtung ("Zwei Stolpersteine"). Ohne eigene Erkennung
  // zerfiel er in lose Ueberschrift und Liste, der Warnhinweis als solcher
  // ging verloren. Mit Tabelle oder Bild bleibt es beim Container-Walk, weil
  // ein Infokasten nur Fliesstext traegt.
  if (classes.includes("atm-achtung") && !el.querySelector("table, img, figure, svg")) {
    const clone   = el.cloneNode(true);
    const heading = clone.querySelector("h3, h4, h5");
    heading?.remove();
    const block = createBlock(BLOCK_TYPES.INFO);
    block.title   = heading?.textContent.trim() || "";
    block.content = clone.innerHTML.trim();
    return [block];
  }

  // Aufklappbox — <details class="atm-mehr"><summary>Titel</summary>…</details>.
  // Der Titel wurde bisher zu losem Text; als Ueberschrift bleibt die
  // Gliederung erhalten. Der Inhalt (oft eine Tabelle) laeuft normal weiter.
  if (classes.includes("atm-mehr") && el.tagName.toLowerCase() === "details") {
    const clone   = el.cloneNode(true);
    const summary = clone.querySelector(":scope > summary");
    const title   = summary?.textContent.replace(/\s+/g, " ").trim() || "";
    summary?.remove();
    return (title ? [headingBlock(title)] : []).concat(collectChildBlocks(clone, ctx));
  }

  // MC (1 richtig) — altes Format: atm-frage + atm-mc
  if (atm("frage")) {
    const question = el.querySelector(":scope > p")?.innerHTML.trim() || "";
    const mcDiv    = el.querySelector(".atm-mc");
    if (mcDiv) {
      const labels  = [...mcDiv.querySelectorAll("label")];
      const options = labels.map(l => l.textContent.trim());
      // Zu jeder Antwort gehoert eine Rueckmeldung <div id="<label-for>-fb">.
      // Ihre Klasse (atm-richtig/atm-falsch) verraet die Loesung, ihr Text ist
      // die Begruendung - beides aus derselben Suche, damit die id-Ableitung
      // nur an einer Stelle steht.
      const feedbackEls = labels.map(label =>
        mcDiv.querySelector(`#${CSS.escape(`${label.getAttribute("for")}-fb`)}`) || null);
      const correct = feedbackEls.findIndex(fb => fb?.classList.contains("atm-richtig"));
      const block = createBlock(BLOCK_TYPES.QUIZ);
      block.question = question;
      block.options  = options.length > 0 ? options : ["", "", "", ""];
      block.correct  = correct >= 0 ? correct : 0;
      block.optionFeedback = trimTrailingEmpty(feedbackEls.map(fb => fb?.innerHTML.trim() || ""));
      return [block];
    }
    // Zweites, eigenstaendiges MC-Format (typisch fuer Abschlusstests): keine
    // .atm-mc-Huelle, die vier Antworten liegen als direkte <label>-Kinder vor,
    // und die richtige steht als data-loesung="<Index>" auf dem Container
    // selbst (so wertet es auch das eigene <script> der Quelle aus:
    // "labels[loesung].className = ist-richtig" - ein Index in die Label-
    // Liste, kein Abgleich gegen den value des jeweiligen Radio-Inputs).
    // Bugfund: ohne diesen Zweig wurde nur die Fragezeile uebernommen - alle
    // vier Antworten UND die Loesung gingen kommentarlos verloren, aus einer
    // kompletten, bestehbaren Pruefung wurden funktionslose Textzeilen.
    if (el.hasAttribute("data-loesung")) {
      const labels = [...el.querySelectorAll(":scope > label")];
      if (labels.length >= 2) {
        const block = createBlock(BLOCK_TYPES.QUIZ);
        block.question = question;
        block.options  = labels.map(l => l.textContent.trim());
        const idx = parseInt(el.getAttribute("data-loesung"), 10);
        block.correct  = (Number.isInteger(idx) && idx >= 0 && idx < labels.length) ? idx : 0;
        // ".erklaerung" gilt der ganzen Frage, nicht einer einzelnen Antwort -
        // sie wird erst nach dem Antworten eingeblendet (Schritt 14a).
        block.explanation = el.querySelector(":scope > .erklaerung")?.innerHTML.trim() || "";
        return [block];
      }
    }
    // "Mitdenkfrage" ohne Multiple-Choice, aber mit aufklappbarer Loesung
    // (<details class="atm-loesung">...</details>) - Bugfund: bisher wurde
    // NUR die Fragezeile uebernommen, die komplette Loesung ging kommentarlos
    // verloren (kein anderes Feld haette sie aufgefangen, und anders als bei
    // einem fehlenden Bild/Video gab es dafuer nicht einmal einen Hinweis im
    // Import-Bericht). Inhaltlich am naechsten an ScriptBases eigenem
    // AUFGABE-Block (Text + aufklappbare Loesung) - erhaelt damit auch das
    // "erst selbst nachdenken, dann aufdecken" statt beides sofort sichtbar
    // untereinanderzuwerfen.
    const details = el.querySelector("details");
    if (details) {
      const solution = details.innerHTML.trim();
      if (question || stripTags(solution)) {
        const block = createBlock(BLOCK_TYPES.AUFGABE);
        block.content  = question;
        block.solution = solution;
        return [block];
      }
    }
    if (question) {
      const block = createBlock(BLOCK_TYPES.TEXT);
      block.content = question;
      return [block];
    }
    return [];
  }

  return null; // atm-Klasse, aber kein bekanntes Muster → normal weiterlaufen
}

// ── Skriptgesteuerte Pakete: Aufgaben und Zeichnungen ───────────────
//
// Format (z.B. Dateien/anatomie_unterschenkel_SCORM.zip): <div class="aufgabe"
// data-typ="wahl|zuordnen|hotspot" data-kennung data-titel> mit .auftrag,
// .teil/.opt bzw. .karten/.ziele, .hinweis (Tipp nach dem ersten Fehlversuch,
// gezielt per data-wenn / data-wenn-teil) und .erklaerung. Die Antworten sind
// <button> und damit fuer den normalen Walk Bedienelemente - ohne diesen
// Zweig kamen von 28 Aufgaben 0 Fragen an, waehrend Tipps und Loesungen als
// sichtbarer Text unter dem Auftrag standen.

/** @returns {object[]|null} null, wenn das Element nicht zu diesem Format gehoert */
function collectScriptedBlocks(el, ctx) {
  const classes = classTokens(el);
  if (classes.includes("aufgabe") && el.hasAttribute("data-typ")) return lernpfadTaskToBlocks(el, ctx);
  if (classes.includes("infokarte")) return infokarteToBlocks(el, ctx);
  // Leerer Platz, den das Paketskript mit der Auswertung füllt (Schritt 14c)
  if (el.id === "auswertung" && !stripTags(el.innerHTML)) return [createBlock(BLOCK_TYPES.AUSWERTUNG)];
  if (classes.includes("ue-block") && el.hasAttribute("data-nach-kap")) return overviewTileToBlocks(el, ctx);
  if (el.hasAttribute(GFX_ATTR)) {
    const gfx = scriptedGraphic(el, ctx);
    return gfx ? [imageBlockFromGraphic(gfx)] : [];
  }
  return null;
}

const TASK_PARTS = new Set(["auftrag", "teil", "karten", "ziele", "hinweis", "erklaerung"]);

function lernpfadTaskToBlocks(task, ctx) {
  const typ   = task.getAttribute("data-typ");
  const hints = [...task.querySelectorAll(":scope > .hinweis")];
  const clickHost = typ === "hotspot" ? task.querySelector(`[${GFX_ATTR}], [data-schema]`) : null;
  const parts = {
    id:      task.getAttribute("data-id") || task.getAttribute("data-kennung") || "",
    auftrag: task.querySelector(":scope > .auftrag")?.innerHTML.trim() || "",
    hint:    hints.find(h => !h.hasAttribute("data-wenn") && !h.hasAttribute("data-wenn-teil"))?.innerHTML.trim() || "",
    hintWhen: (attr, value) => (value == null ? ""
      : hints.find(h => h.getAttribute(attr) === String(value))?.innerHTML.trim() || ""),
    explanation: taskExplanation(task, ctx),
    clickHost,
    // Alles zwischen Auftrag und Antworten (Zeichnung, Beschriftung,
    // Schrittfolge) steht vor der Frage. Bei Bildklick-Aufgaben IST die
    // Zeichnung die Frage und wird nicht zusaetzlich als Bild ausgegeben.
    stem: [...task.children]
      .filter(child => !classTokens(child).some(c => TASK_PARTS.has(c)))
      .filter(child => !clickHost || !(child === clickHost || child.contains(clickHost)))
      .flatMap(child => collectBlocks(child, ctx)),
  };

  if (task.hasAttribute("data-nach-anim") || task.hasAttribute("data-nach-param")) {
    noteFinding(ctx.report, "info", t('importer.finding_task_animation'));
  }
  if (task.hasAttribute("data-werkstatt")) {
    noteFinding(ctx.report, "info", t('importer.finding_task_evaluation'));
  }

  const head = [task.getAttribute("data-kennung"), task.getAttribute("data-titel")].filter(Boolean).join(" – ");
  const blocks = head ? [headingBlock(head)] : [];
  let out;
  if (typ === "wahl")          out = blocks.concat(choiceTaskToBlocks(task, ctx, parts));
  else if (typ === "zuordnen") out = blocks.concat(matchingTaskToBlocks(task, ctx, parts));
  else if (typ === "hotspot")  out = blocks.concat(clickTaskToBlocks(parts, ctx));
  // Unbekannter Aufgabentyp: Auftrag und Material retten, Tipps/Loesung nicht offenlegen
  else return blocks.concat(parts.auftrag ? [textBlock(parts.auftrag)] : [], parts.stem);

  const scoring = taskScoring(task);
  const area = taskArea(task, ctx);
  // Merksatz zur Aufgabe (Schritt 14e): die Quelle zeigt ihn an, wenn jemand
  // die Loesung gesehen hat, und bietet die Aufgabe danach erneut an.
  const recall = task.getAttribute("data-merke");
  out.filter(b => QUESTION_BLOCK_TYPES.has(b.type)).forEach(b => {
    b.scoring = scoring;
    b.area = area;
    if (recall) b.recallRef = "@r:" + recall;
  });
  return out;
}

/**
 * Wertung wie in der Quelle (Schritt 14c): Punkte gibt es dort nur für die
 * Abschlusswerkstatt (data-werkstatt), data-pflicht="0" ist freiwillig, alle
 * übrigen Aufgaben sind Pflicht ohne Punkte. Ein Paket ganz ohne Werkstatt
 * bewertet jede Pflichtaufgabe - sonst gäbe es dort gar keine Punkte.
 */
function taskScoring(task) {
  if (task.hasAttribute("data-werkstatt")) return SCORING.GRADED;
  if (task.getAttribute("data-pflicht") === "0") return SCORING.OPTIONAL;
  return task.ownerDocument.querySelector(".aufgabe[data-werkstatt]") ? SCORING.PRACTICE : SCORING.GRADED;
}

/** Lernbereich: Kurzcode aus data-bereich, aufgelöst über die Namen im Paketskript. */
function taskArea(task, ctx) {
  const code = (task.getAttribute("data-bereich") || "").trim();
  if (!code) return "";
  if (ctx.areaNames && Object.hasOwn(ctx.areaNames, code)) return ctx.areaNames[code];
  noteFinding(ctx.report, "warn", t('importer.finding_area_unnamed', { code }));
  return code;
}

/**
 * Baustein einer freischaltbaren Übersicht (Schritt 14d), z.B.
 *   <div class="ue-block" data-nach-kap="1"><h4>1 · Gelenk</h4>…</div>
 * Die Überschrift bleibt sichtbar, der Inhalt erscheint erst nach den
 * Pflichtfragen des genannten Kapitels. Den Platzhaltertext (.ue-leer)
 * erzeugt der Player selbst. Die Kapitelnummer bleibt vorerst ein Verweis
 * ("@kap:1") - Kapitel-IDs gibt es erst nach dem Walk.
 */
function overviewTileToBlocks(el, ctx) {
  const ref = "@kap:" + el.getAttribute("data-nach-kap").trim();
  const blocks = collectChildBlocks(el, ctx);
  let leading = true;
  blocks.forEach(block => {
    if (leading && block.type === BLOCK_TYPES.HEADING) return;
    leading = false;
    block.unlockAfter = ref;
  });
  noteFinding(ctx.report, "info", t('importer.finding_unlock_overview'));
  return blocks;
}

/**
 * Freischalt-Verweise ("@kap:1", "@id:<Kapitel-ID des eigenen Exports>") auf
 * die neu angelegten Kapitel umschreiben. Was sich nicht zuordnen lässt, bleibt
 * sichtbar - mit Befund statt still.
 * @param {object} course
 * @param {Map<string, string>} refs Verweis → Kapitel-ID
 * @param {object} report
 */
function resolveUnlockRefs(course, refs, report) {
  for (const chapter of course.chapters) {
    for (const block of chapter.blocks) {
      if (typeof block.unlockAfter !== "string" || !block.unlockAfter.startsWith("@")) continue;
      const id = refs.get(block.unlockAfter);
      if (id) {
        block.unlockAfter = id;
        continue;
      }
      noteFinding(report, "warn", t('importer.finding_unlock_unresolved', { ref: block.unlockAfter.replace(/^@\w+:/, "") }));
      delete block.unlockAfter;
    }
  }
}

/**
 * Merksatz-Verweise (Schritt 14e) auf die neu angelegten Blöcke umschreiben.
 * Der Walk legt die Kennung eines Merkkastens als block.recallCode ab und den
 * Verweis einer Frage als "@r:<kennung>"; Block-IDs entstehen beim Import neu,
 * deshalb die Auflösung erst am fertigen Kurs. Was sich nicht zuordnen lässt,
 * verliert den Verweis - mit Befund statt still.
 * @param {object} course
 * @param {object} report
 */
function resolveRecallRefs(course, report) {
  const byCode = new Map();
  for (const chapter of course.chapters) {
    for (const block of chapter.blocks) {
      if (block.recallCode && !byCode.has(block.recallCode)) byCode.set(block.recallCode, block.id);
    }
  }
  let resolved = 0;
  for (const chapter of course.chapters) {
    for (const block of chapter.blocks) {
      delete block.recallCode;
      if (typeof block.recallRef !== "string" || !block.recallRef.startsWith("@r:")) continue;
      const code = block.recallRef.slice(3);
      const id = byCode.get(code);
      if (id) {
        block.recallRef = id;
        resolved++;
        continue;
      }
      noteFinding(report, "warn", t('importer.finding_recall_unresolved', { ref: code }));
      block.recallRef = "";
    }
  }
  if (resolved > 0) noteFinding(report, "info", t('importer.finding_recall', { count: resolved }));
}

function choiceTaskToBlocks(task, ctx, { id, auftrag, hint, hintWhen, explanation, stem }) {
  const teile = [...task.querySelectorAll(":scope > .teil")];
  const optionImages = [];
  const questions = teile.map((teil, i) => {
    const opts = [...teil.querySelectorAll(".opt")];
    opts.forEach(opt => {
      const gfx = scriptedGraphic(opt, ctx);
      if (gfx) optionImages.push(imageBlockFromGraphic(gfx, labelWithoutGraphic(opt), 40));
    });
    const block = createBlock(BLOCK_TYPES.QUIZ);
    const teilfrage = teil.querySelector(".teilfrage")?.innerHTML.trim() || "";
    block.question = teile.length === 1 ? [auftrag, teilfrage].filter(Boolean).join("<br>") : teilfrage;
    block.options  = opts.map(opt => escapeHtml(labelWithoutGraphic(opt)));
    block.correct  = solutionIndex(opts.map(o => o.getAttribute("data-w")), teil.getAttribute("data-loesung"), id, ctx);
    // data-wenn gilt in der Quelle nur fuer einteilige Aufgaben. data-wenn-teil
    // meint "nur dieser Teil ist falsch, die uebrigen stimmen" ("Die Begruendung
    // stimmt. Welche Bewegung …"). Nach dem Aufteilen wird Teil 1 aber VOR den
    // uebrigen beantwortet - dort passt nur der allgemeine Tipp. Ab Teil 2 sind
    // die vorigen Teile beantwortet, und der gezielte Tipp traegt.
    if (teile.length === 1) {
      block.hint        = hint;
      block.optionHints = trimTrailingEmpty(opts.map(o => hintWhen("data-wenn", o.getAttribute("data-w"))));
    } else if (i === 0) {
      block.hint = hint || hintWhen("data-wenn-teil", 0);
    } else {
      block.hint = hintWhen("data-wenn-teil", i) || hint;
    }
    block.shuffle = !teil.querySelector(".optionen")?.hasAttribute("data-fest");
    // Eine gemeinsame Erklaerung verriete nach Teil 1 bereits Teil 2.
    if (i === teile.length - 1) block.explanation = explanation;
    return block;
  });
  const intro = auftrag && teile.length !== 1 ? [textBlock(auftrag)] : [];
  return intro.concat(stem, optionImages, questions);
}

function matchingTaskToBlocks(task, ctx, { id, auftrag, hint, hintWhen, explanation, stem }) {
  const karten = [...task.querySelectorAll(":scope > .karten .karte")];
  const ziele  = [...task.querySelectorAll(":scope > .ziele .ziel")];
  const zielName = ziel => ziel?.querySelector(".ziel-name")?.textContent.trim() || "";
  const cardImages = [];
  karten.forEach(karte => {
    const gfx = scriptedGraphic(karte, ctx);
    if (gfx) cardImages.push(imageBlockFromGraphic(gfx, labelWithoutGraphic(karte), 40));
  });

  // Eine einzelne Karte ist eine Auswahlfrage - als Zuordnung boete die
  // Auswahlliste nur das eine richtige Ziel an.
  if (karten.length === 1) {
    const karte = karten[0];
    const block = createBlock(BLOCK_TYPES.QUIZ);
    block.question = [auftrag, `<strong>${escapeHtml(labelWithoutGraphic(karte))}</strong>`].filter(Boolean).join("<br>");
    block.options  = ziele.map(z => escapeHtml(zielName(z)));
    block.correct  = solutionIndex(ziele.map(z => z.getAttribute("data-ziel")), karte.getAttribute("data-ziel"), id, ctx);
    block.hint     = hintWhen("data-wenn", karte.getAttribute("data-k")) || hint;
    block.explanation = explanation;
    return stem.concat(cardImages, [block]);
  }

  const block = createBlock(BLOCK_TYPES.ZUORDNUNG);
  block.pairs = karten.map(karte => ({
    left:  escapeHtml(labelWithoutGraphic(karte)),
    right: escapeHtml(zielName(ziele.find(z => z.getAttribute("data-ziel") === karte.getAttribute("data-ziel")))),
  }));
  block.hint        = hint;
  block.pairHints   = trimTrailingEmpty(karten.map(karte => hintWhen("data-wenn", karte.getAttribute("data-k"))));
  block.explanation = explanation;
  const unused = ziele.filter(z => !karten.some(k => k.getAttribute("data-ziel") === z.getAttribute("data-ziel"))).length;
  if (unused > 0) noteFinding(ctx.report, "warn", t('importer.finding_task_unused_targets', { id, count: unused }));
  return (auftrag ? [textBlock(auftrag)] : []).concat(stem, cardImages, [block]);
}

function clickTaskToBlocks({ id, auftrag, hint, hintWhen, explanation, stem, clickHost }, ctx) {
  const gfx   = clickHost ? scriptedGraphic(clickHost, ctx, { hideHotspotNames: true }) : null;
  const spots = gfx ? hotspotsFromSvg(gfx.svg) : [];
  if (spots.length === 0) {
    noteFinding(ctx.report, "warn", t('importer.finding_task_no_graphic', { id }));
    return (auftrag ? [textBlock(auftrag)] : []).concat(stem);
  }
  const block = createBlock(BLOCK_TYPES.HOTSPOT);
  block.question = auftrag;
  block.src      = gfx.src;
  if (gfx.width) block.width = gfx.width;
  block.hotspots = spots.map(spot => {
    const spotHint = hintWhen("data-wenn", spot.id);
    return spotHint ? { ...spot, hint: spotHint } : spot;
  });
  const solution = clickHost.closest(".aufgabe")?.getAttribute("data-loesung");
  block.correct = spots.some(s => s.id === solution) ? solution : null;
  if (!block.correct) noteFinding(ctx.report, "warn", t('importer.finding_task_no_solution', { id }));
  block.hint        = hint;
  block.explanation = explanation;
  return stem.concat([block]);
}

function solutionIndex(keys, solution, id, ctx) {
  const idx = solution == null ? -1 : keys.indexOf(solution);
  if (idx >= 0) return idx;
  noteFinding(ctx.report, "warn", t('importer.finding_task_no_solution', { id }));
  return 0;
}

/**
 * Klickbare Karte mit Infotafeln (.infokarte). Ein Aufdecken per Klick gibt
 * es im Kurs nicht: die Zeichnung kommt mit sichtbaren Beschriftungen, jede
 * Tafel als eigener Infokasten darunter - vorher fiel die ganze Karte als
 * vermeintlich leerer Bildplatzhalter (atm-bild ohne <img>) weg.
 */
function infokarteToBlocks(el, ctx) {
  const blocks = [];
  const gfx = scriptedGraphic(el, ctx);
  if (gfx) blocks.push(imageBlockFromGraphic(gfx));
  el.querySelectorAll(":scope > .info-panel").forEach(panel => {
    const clone   = panel.cloneNode(true);
    const heading = clone.querySelector("h3, h4, h5");
    heading?.remove();
    const block = createBlock(BLOCK_TYPES.INFO);
    block.title   = heading?.textContent.trim() || "";
    block.content = clone.innerHTML.trim();
    if (block.title || stripTags(block.content)) blocks.push(block);
  });
  return blocks;
}

/**
 * SVG eines Platzhalters aus importer/script-graphics.js als Bild-Data-URI.
 * @param {Element} el - der Platzhalter selbst oder ein Element, das ihn enthaelt
 * @param {object} ctx
 * @param {{hideHotspotNames?: boolean}} [opts] - in einer Bildklick-Aufgabe
 *   verriete die Beschriftung der Klickflaechen die Loesung (im Original blendet
 *   CSS sie erst nach dem Treffer ein); ausserhalb sollen sie sichtbar sein.
 * @returns {{svg: Element, src: string, alt: string, width: number|null}|null}
 */
function scriptedGraphic(el, ctx, { hideHotspotNames = false } = {}) {
  const host = el.hasAttribute(GFX_ATTR) ? el : el.querySelector(`[${GFX_ATTR}]`);
  const markup = host ? ctx.assets?.graphics?.[host.getAttribute(GFX_ATTR)] : null;
  if (!markup) return null;
  // <template> parst inert: nichts wird ausgefuehrt oder nachgeladen.
  const tpl = document.createElement("template");
  tpl.innerHTML = markup;
  const svg = tpl.content.querySelector("svg");
  if (!svg) return null;
  svg.querySelectorAll(".hs-name").forEach(label => {
    if (hideHotspotNames) label.remove();
    else label.classList.remove("hs-name");
  });
  // Die Layout-Klasse der Seite (max-width u.a.) darf nicht mit ins Bild:
  // dort verschoebe sie die Zeichnung gegen die Klickpunkte.
  svg.removeAttribute("class");
  if (!svg.hasAttribute("font-family")) svg.setAttribute("font-family", "Segoe UI, Roboto, Helvetica, Arial, sans-serif");
  const src = svgToDataUri(svg, ctx.css);
  return src ? { svg, src, alt: svg.getAttribute("aria-label") || "", width: graphicWidth(host) } : null;
}

/** Klickflaechen (data-hs) einer Zeichnung als Hotspots in Prozent der viewBox. */
function hotspotsFromSvg(svg) {
  const vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return [];
  const pct = (value, min, size) => Math.round(Math.min(100, Math.max(0, (value - min) / size * 100)) * 10) / 10;
  const SHAPES = "ellipse, circle, rect, polygon";
  return [...svg.querySelectorAll("[data-hs]")].map(area => {
    const center = shapeCenter(area.matches(SHAPES) ? area : area.querySelector(SHAPES));
    if (!center) return null;
    return { id: area.getAttribute("data-hs"), x: pct(center[0], vb[0], vb[2]), y: pct(center[1], vb[1], vb[3]), r: 16, label: "" };
  }).filter(Boolean);
}

function shapeCenter(shape) {
  if (!shape) return null;
  const num = name => parseFloat(shape.getAttribute(name));
  let center;
  switch (shape.tagName.toLowerCase()) {
    case "ellipse":
    case "circle":
      center = [num("cx"), num("cy")];
      break;
    case "rect":
      center = [num("x") + num("width") / 2, num("y") + num("height") / 2];
      break;
    case "polygon": {
      const pts = (shape.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
      const xs = pts.filter((_, i) => i % 2 === 0);
      const ys = pts.filter((_, i) => i % 2 === 1);
      center = [xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length];
      break;
    }
    default:
      return null;
  }
  return center.every(Number.isFinite) ? center : null;
}

/** Die Seite zeigt kleine Zeichnungen bewusst schmal - im Kurs sonst bildschirmbreit. */
function graphicWidth(host) {
  const classes = host ? classTokens(host) : [];
  if (classes.includes("schema-mini"))  return 35;
  if (classes.includes("schema-klein")) return 55;
  return null;
}

function labelWithoutGraphic(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll(`svg, [data-schema], [${GFX_ATTR}]`).forEach(node => node.remove());
  return clone.textContent.replace(/\s+/g, " ").trim();
}

function imageBlockFromGraphic(gfx, caption = "", width = gfx.width) {
  const block = createBlock(BLOCK_TYPES.IMAGE);
  block.src     = gfx.src;
  block.alt     = gfx.alt;
  block.caption = caption;
  if (width) block.width = width;
  return block;
}

function headingBlock(text) {
  const block = createBlock(BLOCK_TYPES.HEADING);
  block.level   = 3;
  block.content = escapeHtml(text);
  return block;
}

function textBlock(html) {
  const block = createBlock(BLOCK_TYPES.TEXT);
  block.content = html;
  return block;
}

/**
 * Erklaerung einer Aufgabe als Text. Abbildungen darin erschienen in der
 * Quelle erst nach dem Antworten - als eigene Bildbloecke stuenden sie vorher
 * da und verrieten die Loesung. Sie entfallen, mit Befund im Bericht.
 */
function taskExplanation(task, ctx) {
  const erklaerung = task.querySelector(":scope > .erklaerung");
  if (!erklaerung) return "";
  const clone = erklaerung.cloneNode(true);
  const pictures = clone.querySelectorAll(`figure, img, svg, [data-schema], [${GFX_ATTR}]`);
  if (pictures.length > 0) {
    noteFinding(ctx.report, "warn", t('importer.finding_task_explanation_image', {
      id: task.getAttribute("data-id") || task.getAttribute("data-kennung") || "",
    }));
    pictures.forEach(node => node.remove());
  }
  return clone.innerHTML.trim();
}

/** Titel und Quellenangabe einer Bildbox (.atm-bild-titel / .atm-bild-quelle). */
function atmImageCaption(el) {
  return [".atm-bild-titel", ".atm-bild-quelle"]
    .map(sel => el.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" – ");
}

// ── Fremde Kurs-Formate ──────────────────────────────────────────────

/**
 * Mappt verbreitete Muster aus selbstgebauten Kurs-HTMLs auf Blöcke.
 * Gibt null zurück, wenn kein Muster greift.
 * @returns {object[]|null}
 */
function collectForeignBlocks(el, ctx) {
  const classes = classTokens(el);
  const has = name => classes.includes(name);

  // ── Eigener SCORM-Export (exporter/block-to-html.js) ───────────
  if (has("sb-quiz")) {
    const block = scormExportToBlock(el);
    if (block) return [block];
  }

  // Checkliste aus dem eigenen Export – ohne diesen Zweig würden die
  // Punkte beim Wiedereinlesen zu einer gewöhnlichen Liste
  if (has("sb-check")) {
    const items = [...el.querySelectorAll(".sb-check-text")]
      .map(i => i.innerHTML.trim())
      .filter(Boolean);
    if (items.length > 0) {
      const block = createBlock(BLOCK_TYPES.CHECKLISTE);
      block.title = el.querySelector(".sb-check-title")?.innerHTML.trim() || "";
      block.items = items;
      return [block];
    }
  }

  // Freischaltbarer Inhalt aus dem eigenen Export (Schritt 14d, player/renderer.js).
  // Hinweistext und Knopf erzeugt der Player neu, zurück kommen nur die Blöcke.
  if (has("sb-lock")) {
    const body = el.querySelector(":scope > .sb-lock-body");
    const ref = el.getAttribute("data-unlock-after");
    const blocks = body ? collectChildBlocks(body, ctx) : [];
    if (ref) blocks.forEach(b => { b.unlockAfter = "@id:" + ref; });
    return blocks;
  }

  // Lernrückmeldung aus dem eigenen Export (Schritt 14c) - die Auswertung
  // selbst entsteht erst zur Laufzeit, zurück kommt nur die Einleitung.
  if (has("sb-eval")) {
    const block = createBlock(BLOCK_TYPES.AUSWERTUNG);
    block.content = el.querySelector(".sb-eval-intro")?.innerHTML.trim() || "";
    return [block];
  }

  // ── Einzelfrage: .q-item[data-correct] mit .q-text / .q-option ──
  if (has("q-item") || (el.hasAttribute("data-correct") && el.querySelector(".q-option"))) {
    const question = el.querySelector(".q-text, .question, .q-title")?.innerHTML.trim() || "";
    const options  = [...el.querySelectorAll(".q-option, .option, .answer")]
      .map(o => o.textContent.trim())
      .filter(Boolean);
    if (!question && options.length === 0) return null;

    const raw = (el.getAttribute("data-correct") || "0").trim();
    const idx = raw.split(",").map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));

    if (idx.length > 1) {
      const block = createBlock(BLOCK_TYPES.QUIZ_MULTI);
      block.question = question;
      block.options  = options.length > 0 ? options : ["", "", "", ""];
      block.correct  = idx;
      return [block];
    }
    const block = createBlock(BLOCK_TYPES.QUIZ);
    block.question = question;
    block.options  = options.length > 0 ? options : ["", "", "", ""];
    block.correct  = idx[0] ?? 0;
    return [block];
  }

  // ── Hinweis-Box: .box mit optionalem .box-title ────────────────
  if (has("box") || has("callout") || has("hinweis")) {
    const title = el.querySelector(".box-title, .callout-title, .title")?.textContent.trim() || "";
    const clone = el.cloneNode(true);
    clone.querySelector(".box-title, .callout-title, .title")?.remove();
    const content = clone.innerHTML.trim();
    if (!title && !stripTags(content)) return [];

    const block = createBlock(boxVariantToType(classes));
    if ("title" in block) {
      block.title   = title;
      block.content = content;
    } else {
      block.content = title ? `<strong>${escapeHtml(title)}</strong><br>${content}` : content;
    }
    return [block];
  }

  // ── Akkordeon-Karte: .dis-card / .accordion ────────────────────
  if (has("dis-card") || has("accordion-item")) {
    const out  = [];
    const head = el.querySelector(".dis-head, .accordion-head, .accordion-header");
    const icon = head?.querySelector(".dis-icon")?.textContent.trim() || "";
    const hEl  = head?.querySelector("h2, h3, h4, h5");
    if (hEl) {
      const block = createBlock(BLOCK_TYPES.HEADING);
      block.content = (icon ? icon + " " : "") + hEl.textContent.trim();
      block.level   = 3;
      out.push(block);
    }
    const tagLine = head?.querySelector(".tag-line, .subtitle")?.textContent.trim();
    if (tagLine) {
      const block = createBlock(BLOCK_TYPES.TEXT);
      block.content = `<em>${escapeHtml(tagLine)}</em>`;
      out.push(block);
    }
    const body = el.querySelector(".dis-body-inner, .dis-body, .accordion-body");
    if (body) out.push(...collectChildBlocks(body, ctx));
    return out;
  }

  // ── Attribut-Karte: .attr mit .attr-label ──────────────────────
  if (has("attr") && el.querySelector(".attr-label")) {
    const label = el.querySelector(".attr-label").textContent.trim();
    const clone = el.cloneNode(true);
    clone.querySelector(".attr-label").remove();
    const value = clone.innerHTML.trim();
    if (!stripTags(value)) return [];
    const block = createBlock(BLOCK_TYPES.TEXT);
    block.content = `<strong>${escapeHtml(label)}:</strong> ${value}`;
    return [block];
  }

  // ── Ressourcen-Kacheln: .res-row voller .res-card-Links ────────
  if (has("res-row") || has("link-row") || has("resource-row")) {
    const cards = [...el.querySelectorAll(".res-card, .link-card, a[href]")];
    const items = cards.map(card => {
      const href  = card.getAttribute("href") || "";
      const icon  = card.querySelector(".res-icon")?.textContent.trim() || "";
      const title = card.querySelector(".res-title, .title")?.textContent.trim()
        || card.textContent.trim();
      const sub   = card.querySelector(".res-sub, .subtitle")?.textContent.trim() || "";
      const label = href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(title)}</a>`
        : escapeHtml(title);
      return [icon, label].filter(Boolean).join(" ") + (sub ? ` – ${escapeHtml(sub)}` : "");
    }).filter(s => stripTags(s));
    if (items.length === 0) return [];
    const block = createBlock(BLOCK_TYPES.LIST);
    block.items   = items;
    block.ordered = false;
    return [block];
  }

  // ── Beschreibungspanel eines Klick-Diagramms ───────────────────
  // Der sichtbare Text ist nur ein Platzhalter; die echten Inhalte liegen
  // im <script>. Wir holen sie dort heraus, sonst gehen sie komplett verloren.
  if (has("diagram-info") || has("hotspot-info")) {
    const entries = extractDiagramData(ctx.script);
    if (entries.length === 0) {
      noteSkipped(ctx.report, ".diagram-info (nur Platzhalter)");
      return [];
    }
    const block = createBlock(BLOCK_TYPES.LIST);
    block.items = entries.map(e =>
      `<strong>${escapeHtml(e.title)}</strong> – ${escapeHtml(e.text)}`
    );
    block.ordered = false;
    return [block];
  }

  return null;
}

/**
 * Interaktions-Blöcke aus ScriptBases eigenem SCORM-Export zurücklesen.
 * Der Exporter schreibt .sb-quiz mit data-type; ohne diese Umkehrung könnte
 * ScriptBase seine eigenen Pakete nicht wieder öffnen.
 *
 * @param {Element} el  Element mit Klasse sb-quiz
 * @returns {object|null}
 */
function scormExportToBlock(el) {
  const block = scormExportQuestionToBlock(el);
  if (!block) return null;
  // Schritt 14a: Rueckmeldungen liegen im eigenen Export als ausgeblendete
  // Elemente neben der Frage (block-to-html.js#renderFeedbackData). Ohne
  // diese Gegenrichtung ginge das Feedback bei jedem Export/Import-Rundlauf
  // verloren - genau die Fehlerklasse, die schon die Box-Beschriftungen
  // getroffen hat.
  const perOption = [...el.querySelectorAll(".sb-fbs > .sb-fb-opt")];
  if (perOption.length > 0) {
    const list = [];
    perOption.forEach(fb => {
      const i = parseInt(fb.getAttribute("data-i"), 10);
      if (Number.isInteger(i) && i >= 0) list[i] = fb.innerHTML.trim();
    });
    // Ein lueckenhaftes data-i darf keine Loecher (undefined) hinterlassen.
    block.optionFeedback = trimTrailingEmpty(Array.from(list, v => v || ""));
  }
  const exp = el.querySelector(".sb-exp");
  if (exp) block.explanation = exp.innerHTML.trim();
  readHintData(el, block);
  if (el.getAttribute("data-shuffle") === "1") block.shuffle = true;
  // Wertung und Lernbereich (Schritt 14c, block-to-html.js#assessAttrs)
  const scoring = el.getAttribute("data-scoring");
  if (scoring === SCORING.PRACTICE || scoring === SCORING.OPTIONAL) block.scoring = scoring;
  const area = el.getAttribute("data-area");
  if (area) block.area = area;
  // Merksatz zur Frage (Schritt 14e): im eigenen Export die Block-ID des
  // Merkkastens - beim Wiedereinlesen bekommt der eine neue, deshalb als
  // Verweis merken und in resolveRecallRefs() aufloesen.
  const recall = el.getAttribute("data-recall");
  if (recall) block.recallRef = "@r:" + recall;
  return block;
}

/**
 * Gegenrichtung zu block-to-html.js#renderHintData() - ohne sie gingen die
 * Tipps bei jedem Export/Import-Rundlauf verloren.
 */
function readHintData(el, block) {
  const keyed = [];
  el.querySelectorAll(".sb-hints > .sb-hint").forEach(item => {
    const key  = item.getAttribute("data-k");
    const html = item.innerHTML.trim();
    if (key === "*") block.hint = html;
    else keyed.push([key, html]);
  });
  if (keyed.length === 0) return;

  if (block.type === BLOCK_TYPES.HOTSPOT) {
    block.hotspots = (block.hotspots || []).map(hs => {
      const found = keyed.find(([key]) => key === hs.id);
      return found ? { ...hs, hint: found[1] } : hs;
    });
    return;
  }
  const field = block.type === BLOCK_TYPES.ZUORDNUNG ? "pairHints"
    : (block.type === BLOCK_TYPES.QUIZ || block.type === BLOCK_TYPES.QUIZ_MULTI) ? "optionHints"
    : null;
  if (!field) return;
  // Ein lueckenhaftes data-k darf keine Loecher (undefined) hinterlassen.
  const list = [];
  keyed.forEach(([key, html]) => {
    const i = parseInt(key, 10);
    if (Number.isInteger(i) && i >= 0) list[i] = html;
  });
  block[field] = trimTrailingEmpty(Array.from(list, v => v || ""));
}

function scormExportQuestionToBlock(el) {
  const kind     = el.getAttribute("data-type") || "quiz";
  const raw      = (el.getAttribute("data-correct") || "").trim();
  const question = el.querySelector(".sb-q")?.innerHTML.trim() || "";
  const options  = [...el.querySelectorAll(".sb-opt")].map(o => o.textContent.trim());

  switch (kind) {
    case "quiz": {
      const block = createBlock(BLOCK_TYPES.QUIZ);
      block.question = question;
      block.options  = options.length > 0 ? options : ["", "", "", ""];
      const i = parseInt(raw, 10);
      block.correct  = isNaN(i) ? 0 : i;
      return block;
    }
    case "quiz_multi": {
      const block = createBlock(BLOCK_TYPES.QUIZ_MULTI);
      block.question = question;
      block.options  = options.length > 0 ? options : ["", "", "", ""];
      const idx = raw.split(",").map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
      block.correct  = idx.length > 0 ? idx : [0];
      return block;
    }
    case "true_false": {
      const block = createBlock(BLOCK_TYPES.TRUE_FALSE);
      block.statement = stripTags(question);
      block.correct   = raw !== "false";
      return block;
    }
    case "luecke": {
      // Der Export hat jedes ___ durch ein <select> ersetzt – zurückdrehen
      const q = el.querySelector(".sb-q");
      if (!q) return null;
      const clone = q.cloneNode(true);
      clone.querySelectorAll("select.sb-blank, select")
        .forEach(s => s.replaceWith(clone.ownerDocument.createTextNode("___")));
      const block = createBlock(BLOCK_TYPES.LUECKE);
      block.text  = clone.textContent.replace(/\s+/g, " ").trim();
      let blanks = [];
      try { blanks = JSON.parse(el.getAttribute("data-answers") || "[]"); } catch { /* egal */ }
      block.blanks = Array.isArray(blanks) && blanks.length > 0 ? blanks : [""];
      return block;
    }
    case "zuordnung": {
      const pairs = [...el.querySelectorAll("table tr")].map(tr => {
        const sel = tr.querySelector("select[data-correct]");
        const cells = [...tr.querySelectorAll("td, th")];
        const left  = cells.find(c => !c.querySelector("select"))?.textContent.trim() || "";
        const right = sel?.getAttribute("data-correct")?.trim() || "";
        return left && right ? { left, right } : null;
      }).filter(Boolean);
      if (pairs.length === 0) return null;
      const block = createBlock(BLOCK_TYPES.ZUORDNUNG);
      block.pairs = pairs;
      return block;
    }
    case "hotspot": {
      const img = el.querySelector("img");
      if (!img) return null;
      const block = createBlock(BLOCK_TYPES.HOTSPOT);
      block.question = question;
      block.src      = img.getAttribute("src") || "";
      block.correct  = raw || null;
      block.hotspots = [...el.querySelectorAll(".sb-hs-dot")].map(dot => {
        const style = dot.getAttribute("style") || "";
        return {
          id:    dot.getAttribute("data-id") || uidFallback(),
          x:     parseFloat(style.match(/left\s*:\s*([\d.]+)%/)?.[1] ?? "50"),
          y:     parseFloat(style.match(/top\s*:\s*([\d.]+)%/)?.[1] ?? "50"),
          r:     16,
          label: dot.getAttribute("title") || "",
        };
      });
      const w = el.querySelector(".sb-hs-wrap")?.getAttribute("style")?.match(/width\s*:\s*([\d.]+)%/);
      if (w) block.width = Math.round(parseFloat(w[1]));
      return block;
    }
    default:
      return null;
  }
}

function uidFallback() {
  return "hs-" + Math.random().toString(36).slice(2, 9);
}

/** .box info / bridge / warn / ok → passender ScriptBase-Block. */
function boxVariantToType(classes) {
  if (classes.includes("warn") || classes.includes("warning")) return BLOCK_TYPES.MERKE;
  if (classes.includes("ok")   || classes.includes("success")) return BLOCK_TYPES.TIPP;
  if (classes.includes("klinik") || classes.includes("clinic")) return BLOCK_TYPES.KLINIK;
  if (classes.includes("tipp") || classes.includes("tip"))      return BLOCK_TYPES.TIPP;
  return BLOCK_TYPES.INFO;   // info, bridge und alles Übrige
}

/** Tabelle, in der jede Zeile ein <select data-correct> enthält. */
function isMatchTable(el) {
  return classTokens(el).includes("match-table")
    || el.querySelector("select[data-correct]") !== null;
}

/**
 * Zuordnungs-Tabelle → ZUORDNUNG-Block.
 * Die Antwort-Labels stehen oft nur im <script>; data-correct hält nur den Key.
 */
function matchTableToZuordnung(el, ctx) {
  const labels = extractSelectOptionLabels(ctx.script);
  const pairs = [...el.querySelectorAll("tr")].map(tr => {
    const sel = tr.querySelector("select[data-correct]");
    if (!sel) return null;
    const key = (sel.getAttribute("data-correct") || "").trim();
    // Linke Spalte: die erste Zelle ohne Auswahlfeld
    const labelCell = tr.querySelector(".match-strom")
      || [...tr.querySelectorAll("td, th")].find(c => !c.querySelector("select"));
    const left  = labelCell?.textContent.trim() || "";
    const right = labels[key] || key;
    return left && right ? { left, right } : null;
  }).filter(Boolean);

  if (pairs.length === 0) return null;
  const block = createBlock(BLOCK_TYPES.ZUORDNUNG);
  block.pairs = pairs;
  return block;
}

// ── Daten aus <script> retten ────────────────────────────────────────

/** Inhalt der per <script src> eingebundenen Paketskripte - siehe extractAreaNames(). */
async function loadScriptTexts(fileMap, html, baseHref) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const parts = [];
  for (const script of doc.querySelectorAll("script[src]")) {
    const entry = resolveAsset(fileMap, script.getAttribute("src"), baseHref);
    if (!entry) continue;
    try { parts.push(await entry.async("string")); } catch { /* unlesbar: Lernbereiche dann ohne Namen */ }
  }
  return parts.join("\n");
}

/**
 * Namen der Lernbereiche aus einem Paketskript (Schritt 14c), z.B.
 *   var BEREICHE = { g: "Gelenkgrundlagen", r: "Räumliche Orientierung" };
 * @param {string} script
 * @returns {Object<string, string>} Kurzcode → Name
 */
function extractAreaNames(script) {
  const names = Object.create(null);
  const found = /\b(?:LERN)?BEREICHE\s*=\s*\{([^}]*)\}/i.exec(script || "");
  if (!found) return names;
  for (const m of found[1].matchAll(/["']?([\w-]+)["']?\s*:\s*(["'])((?:(?!\2).)*)\2/g)) {
    names[m[1]] = m[3];
  }
  return names;
}

function extractScriptText(doc) {
  return [...doc.querySelectorAll("script")]
    .map(s => s.textContent || "")
    .join("\n");
}

/**
 * Sucht Objekte der Form  key: { title: '…', text: '…' }
 * (typisch für Klick-Diagramme mit Beschreibungspanel).
 * @returns {Array<{title: string, text: string}>}
 */
function extractDiagramData(script) {
  const out = [];
  const re = /['"]?[\w-]+['"]?\s*:\s*\{\s*title\s*:\s*(['"])(.*?)\1\s*,\s*text\s*:\s*(['"])(.*?)\3/gs;
  let m;
  while ((m = re.exec(script))) out.push({ title: m[2], text: m[4] });
  return out;
}

/**
 * Sucht Options-Listen der Form  { v: 'key', t: 'Label' }  bzw.
 * { value: 'key', text: 'Label' } und liefert eine key→Label-Map.
 * @returns {Record<string, string>}
 */
function extractSelectOptionLabels(script) {
  const map = {};
  const re = /\{\s*(?:v|value)\s*:\s*(['"])(.*?)\1\s*,\s*(?:t|text|label)\s*:\s*(['"])(.*?)\3\s*\}/gs;
  let m;
  while ((m = re.exec(script))) map[m[2]] = m[4];
  return map;
}

// ── Inline-SVG → eigenständiges Bild ─────────────────────────────────

/**
 * Sammelt :root-Variablen und flache Regeln aus allen <style>-Blöcken.
 * @returns {{ vars: Record<string,string>, rules: Array<{sel:string, body:string}> }}
 */
function extractCssContext(doc, externalCss = "") {
  const vars  = {};
  const rules = [];

  // Externes CSS zuerst, danach die <style>-Blöcke des Dokuments –
  // spätere Regeln überschreiben frühere, wie im Browser.
  const sources = [externalCss, ...[...doc.querySelectorAll("style")].map(el => el.textContent || "")];

  sources.forEach(text => {
    if (!text) return;

    let m;
    const rootRe = /:root\s*\{([^}]*)\}/g;
    while ((m = rootRe.exec(text))) {
      const decls = m[1];
      const varRe = /(--[\w-]+)\s*:\s*([^;]+)/g;
      let v;
      while ((v = varRe.exec(decls))) vars[v[1]] = v[2].trim();
    }

    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    while ((m = ruleRe.exec(text))) {
      const sel = m[1].trim();
      if (!sel || sel.startsWith("@") || sel.startsWith(":root")) continue;
      rules.push({ sel, body: m[2].trim() });
    }
  });
  return { vars, rules };
}

/**
 * Entfernt aus einem SVG alles, was ausfuehrt oder nachlaedt. Das Bild landet
 * spaeter als eigene Datei im Paket (assets/*.svg) - direkt aufgerufen liefe
 * darin enthaltenes Skript sonst unter der Adresse des LMS.
 * @param {Element} svg - wird veraendert
 */
function scrubSvg(svg) {
  svg.querySelectorAll("script, foreignObject, iframe, object, embed").forEach(node => node.remove());
  [svg, ...svg.querySelectorAll("*")].forEach(node => {
    [...node.attributes].forEach(({ name, value }) => {
      const lower  = name.toLowerCase();
      const isLink = lower === "href" || lower === "xlink:href";
      if (lower.startsWith("on") || (isLink && !/^\s*(#|data:image\/)/i.test(value))) node.removeAttribute(name);
    });
  });
}

/**
 * Serialisiert ein <svg> samt der auf es zutreffenden CSS-Regeln zu einer
 * Data-URI. Ohne das eingebettete CSS verlieren Beschriftungen Farbe und
 * Schriftgröße, weil die Regeln im <style> des Dokuments stehen.
 *
 * @param {SVGElement} svgEl
 * @param {object} css
 * @returns {string} data:image/svg+xml,…
 */
function svgToDataUri(svgEl, css) {
  if (!svgEl) return "";
  const clone = svgEl.cloneNode(true);
  scrubSvg(clone);
  clone.setAttribute("xmlns", SVG_NS);

  // Feste Maße aus der viewBox ableiten, damit das Bild eine Größe hat
  const vb = clone.getAttribute("viewBox");
  if (vb && (!clone.getAttribute("width") || !clone.getAttribute("height"))) {
    const [, , w, h] = vb.split(/[\s,]+/).map(Number);
    if (w > 0 && h > 0) {
      clone.setAttribute("width",  String(w));
      clone.setAttribute("height", String(h));
    }
  }

  const scoped = buildScopedCss(clone, css);
  if (scoped) {
    const styleEl = document.createElementNS(SVG_NS, "style");
    styleEl.textContent = scoped;
    clone.insertBefore(styleEl, clone.firstChild);
  }

  try {
    const xml = new XMLSerializer().serializeToString(clone);
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  } catch (err) {
    console.warn("Importer: SVG konnte nicht serialisiert werden.", err);
    return "";
  }
}

/** Regeln heraussuchen, deren Klassen im SVG tatsächlich vorkommen. */
function buildScopedCss(svgEl, css) {
  const used = new Set();
  svgEl.querySelectorAll("*").forEach(node => {
    classTokens(node).forEach(c => used.add("." + c));
  });

  const out = [];

  // Schrift von <body> übernehmen. Im Originaldokument erben SVG-Texte sie
  // vom Seitenrumpf; als eigenständiges Bild fiele die Schrift sonst auf den
  // SVG-Standard (Serife) zurück.
  const font = inheritedFontFamily(css);
  if (font) out.push(`svg{font-family:${font};}`);

  if (used.size === 0) return out.join("\n");

  for (const { sel, body } of css.rules) {
    if (/:hover|:focus|:active|::/.test(sel)) continue;
    const parts = sel.split(",")
      .map(s => s.trim())
      .filter(s => {
        const tokens = s.match(/\.[\w-]+/g);
        return tokens && tokens.every(tk => used.has(tk.toLowerCase()));
      });
    if (parts.length === 0) continue;
    const decls = resolveCssVars(body, css.vars).replace(/transition\s*:[^;]*;?/g, "");
    if (decls.trim()) out.push(`${parts.join(",")}{${decls}}`);
  }
  return out.join("\n");
}

/** font-family aus den html/body/:root-Regeln des Quelldokuments. */
function inheritedFontFamily(css) {
  for (const { sel, body } of css.rules) {
    if (!/^(html|body|\*|html\s*,\s*body|body\s*,\s*html)$/i.test(sel.trim())) continue;
    const m = body.match(/(?:^|;)\s*font-family\s*:\s*([^;]+)/i);
    if (m) return resolveCssVars(m[1], css.vars).trim();
  }
  return "";
}

/** var(--x) bzw. var(--x, fallback) durch den Wert aus :root ersetzen. */
function resolveCssVars(decls, vars, depth = 0) {
  if (depth > 4 || !decls.includes("var(")) return decls;
  const replaced = decls.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g,
    (_, name, fallback) => vars[name] ?? fallback ?? "");
  return resolveCssVars(replaced, vars, depth + 1);
}

// ── Element-Klassifikation ───────────────────────────────────────────

const CONTAINER_TAGS = new Set([
  "div", "section", "article", "main", "header", "aside", "nav",
  "figure", "form", "fieldset", "details", "blockquote", "dl", "tbody",
]);

const INLINE_TAGS = new Set([
  "a", "span", "strong", "b", "em", "i", "u", "s", "del", "ins", "mark",
  "small", "sub", "sup", "code", "kbd", "samp", "var", "abbr", "cite",
  "dfn", "q", "time", "br", "wbr", "big", "tt", "font", "label",
]);

/** Reine Bedien-Elemente, die in einem Kurs-Export nichts zu suchen haben. */
const CHROME_TAGS    = new Set(["nav", "footer", "script", "style", "noscript",
                                "select", "option", "button", "input", "textarea"]);
const CHROME_CLASSES = new Set([
  "nav-bar", "nav-inner", "navbar", "progress-track", "progress-fill",
  "progress-label", "score-float", "ue-overview", "ue-list", "ue-check",
  "ue-num", "q-feedback", "placeholder", "chevron", "quiz-badge",
  "match-result", "match-select", "breadcrumb", "toc", "skip-link",
  // Bugfund: Kopf-/Fussnavigation eines verbreiteten Vorlagen-Stils
  // ("scorm-nav" mit Vor-/Zurueck-Links und Kapitel-X-von-Y-Fortschritt) -
  // ohne diese Klassen landeten die rohen Navigationslinks samt Fortschritts-
  // anzeige als normale Text-/Listen-Bloecke IN JEDEM KAPITEL im Kurs, obwohl
  // der Player seine eigene Navigation und seinen eigenen Fortschritt erzeugt.
  "scorm-nav", "nav-btn", "nav-progress", "nav-balken",
  // Seitenchrome aus ScriptBases eigenem Export (exporter/page-chrome.js).
  // Diese Elemente werden beim Export neu erzeugt und dürfen beim
  // Wiedereinlesen nicht als Kursinhalt auftauchen.
  "cf-hero", "cf-hero-inner", "cf-hero-label", "cf-hero-eyebrow",
  "cf-hero-title", "cf-hero-lead", "cf-hero-meta", "cf-chip",
  "cf-progress", "cf-progress-inner", "cf-progress-track",
  "cf-progress-fill", "cf-progress-label",
  "cf-toc", "cf-toc-title", "cf-toc-hint", "cf-toc-list", "cf-toc-item",
  "cf-toc-num", "cf-toc-check",
  "cf-chapter-head", "cf-badge", "cf-chapter-time", "cf-chapter-title",
  "cf-score", "cf-score-label", "cf-nav", "cf-nav-btn", "cf-nav-progress",
  // Lernpfad-Pakete: Kapitel-Metazeile ("Kapitel 1 · ca. 8 Minuten" - Position
  // und Dauer zeigt der Player selbst) und der Platzhaltertext eines noch
  // gesperrten Uebersichts-Bausteins ("Ergaenzt sich nach Kapitel 1").
  "kap-meta", "ue-leer",
  // Freischalt-Hinweis und Verweis am Kapitelende erzeugt der Player selbst (Schritt 14d)
  "sb-lock-note", "sb-unlock-hint",
]);

function isChrome(el, tag) {
  if (CHROME_TAGS.has(tag)) return true;
  const classes = classTokens(el);
  if (classes.some(c => CHROME_CLASSES.has(c))) return true;
  return el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true";
}

/**
 * Klassen-Tokens eines Elements, kleingeschrieben.
 * Nutzt getAttribute, weil el.className bei SVG-Elementen ein
 * SVGAnimatedString ist und kein String.
 * @returns {string[]}
 */
function classTokens(el) {
  const raw = el.getAttribute?.("class") ?? "";
  return String(raw).toLowerCase().split(/\s+/).filter(Boolean);
}

function isInline(node) {
  return INLINE_TAGS.has(node.tagName.toLowerCase());
}

function hasBlockChildren(node) {
  return [...node.children].some(child => {
    const tag = child.tagName.toLowerCase();
    return !INLINE_TAGS.has(tag);
  });
}

/** Kleine SVGs ohne viewBox-Inhalt sind Icons (Chevrons, Pfeile) – kein Bild. */
function isIconSvg(el) {
  const w = parseFloat(el.getAttribute("width")  || "0");
  const h = parseFloat(el.getAttribute("height") || "0");
  if (w > 0 && h > 0 && w <= 32 && h <= 32) return true;
  return el.querySelectorAll("*").length <= 2 && !el.querySelector("text");
}

function describeEl(el, tag) {
  const cls = classTokens(el)[0];
  return cls ? `<${tag}> .${cls}` : `<${tag}>`;
}

// ── String-Helfer ────────────────────────────────────────────────────

function formatKB(bytes) {
  if (bytes < 1048576) return Math.round(bytes / 1024) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Sichtbarer Text eines HTML-Fragments – leer heißt "nichts zu retten". */
function stripTags(html) {
  return String(html).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
}


// ── Leere Antworten (Schritt 11, Prüfkriterium) ─────────────────────
// Läuft NACH dem Block-Walk über den fertigen Kurs - ein einziger, dafür
// vollständiger Durchgang statt Prüfungen an jeder einzelnen Stelle im
// Walk zu verstreuen, die Fragen-artige Blöcke erzeugen kann (eigener
// Export, Fremdformat-Muster, u.a. - siehe scormExportToBlock() und
// collectAtmBlocks()). Deckt damit auch bereits in der Quelldatei leere
// Antworten ab, unabhängig davon, welcher Codepfad den Block erzeugt hat.

function isEmptyAnswerText(raw) {
  return stripTags(raw || "").length === 0;
}

function detectEmptyAnswers(course, report) {
  course.chapters.forEach(chapter => {
    report.currentChapterTitle = chapter.title;
    chapter.blocks.forEach(block => {
      switch (block.type) {
        case BLOCK_TYPES.QUIZ:
        case BLOCK_TYPES.QUIZ_MULTI: {
          const emptyCount = (block.options || []).filter(isEmptyAnswerText).length;
          if (emptyCount > 0) noteEmptyAnswer(report, block.type, t('importer.finding_empty_options', { count: emptyCount }));
          break;
        }
        case BLOCK_TYPES.LUECKE: {
          const emptyCount = (block.blanks || []).filter(isEmptyAnswerText).length;
          if (emptyCount > 0) noteEmptyAnswer(report, block.type, t('importer.finding_empty_blanks', { count: emptyCount }));
          break;
        }
        case BLOCK_TYPES.ZUORDNUNG: {
          const emptyCount = (block.pairs || []).filter(p => isEmptyAnswerText(p?.left) || isEmptyAnswerText(p?.right)).length;
          if (emptyCount > 0) noteEmptyAnswer(report, block.type, t('importer.finding_empty_pairs', { count: emptyCount }));
          break;
        }
      }
    });
  });
  report.currentChapterTitle = null;
}

function noteEmptyAnswer(report, blockType, message) {
  if (!report) return;
  report.emptyAnswers[blockType] = (report.emptyAnswers[blockType] || 0) + 1;
  noteFinding(report, "warn", message);
}

// ── Interne Verweise (Schritt 11) ───────────────────────────────────
// ScriptBase-Kurse sind eine einzelne SCO-Seite (Schritt 07) ohne
// klickbare Kapitel-zu-Kapitel-Links im Inhalt - ein `<a href="02.html">`
// aus einer mehrseitigen Fremdquelle liefe sonst stillschweigend ins
// Leere (sanitizeUrl() lässt ohnehin nur "./"/"../"-Pfade durch, ein
// bloßes "02.html" würde schon dort lautlos zu "" werden, siehe
// content/sanitize.js). Statt eine neue Kapitel-Verweis-Syntax im Reader
// einzuführen (eigenständiges Feature, nicht Umfang dieses Schritts),
// wird der Verweis hier VOR der Bereinigung erkannt und als Befund
// gemeldet - sichtbar statt lautlos verloren.

function collectStrings(value, out) {
  if (typeof value === "string") { out.push(value); return; }
  if (Array.isArray(value)) { value.forEach(v => collectStrings(v, out)); return; }
  if (value && typeof value === "object") { Object.values(value).forEach(v => collectStrings(v, out)); }
}

function detectInternalLinks(course, report, knownHrefs) {
  const hrefSet = new Set((knownHrefs || []).filter(Boolean).map(h => h.split("#")[0]));
  if (hrefSet.size === 0) return;
  course.chapters.forEach(chapter => {
    report.currentChapterTitle = chapter.title;
    const strings = [];
    chapter.blocks.forEach(b => collectStrings(b, strings));
    const seenThisChapter = new Set();
    strings.forEach(s => {
      for (const m of s.matchAll(/href="([^"]+)"/g)) {
        const target = m[1].split("#")[0];
        if (hrefSet.has(target) && !seenThisChapter.has(target)) {
          seenThisChapter.add(target);
          report.internalLinks[target] = (report.internalLinks[target] || 0) + 1;
          noteFinding(report, "info", t('importer.finding_internal_link', { target }));
        }
      }
    });
  });
  report.currentChapterTitle = null;
}

// ── Import-Report ────────────────────────────────────────────────────

function newReport() {
  return {
    byType: {},
    skipped: {},        // bewusst verworfenes Chrome
    placeholders: {},   // leere Autoren-Platzhalter (Bild/Video ohne Inhalt)
    missing: [],        // im ZIP nicht gefundene HTML-Seiten
    missingAssets: {},  // referenziert, aber nicht im Paket
    lostMedia: {},      // Audio/Video – kein passender Blocktyp
    assetBytes: 0,      // Umfang der eingebetteten Bilder
    // Schritt 11: dauerhaft einsehbarer, pro Kapitel verknüpfter Bericht -
    // ergänzt die obigen (rein aggregierten) Zähler, ersetzt sie nicht,
    // damit die bestehende Konsolen-Zusammenfassung unverändert bleibt.
    findings: [],          // [{ severity: 'warn'|'error', chapter, message }]
    currentChapterTitle: null,
    emptyAnswers: {},      // Blocktyp -> Anzahl
    internalLinks: {},     // Ziel-href -> Anzahl
  };
}

/**
 * Merkt einen dauerhaft einsehbaren, kapitelbezogenen Befund vor (Schritt 11,
 * Prüfkriterium: "Probleme sind ohne Entwicklerkonsole auffindbar"). Wird
 * zusätzlich zu den bestehenden aggregierten Zählern aufgerufen, nie
 * stattdessen - siehe Datei-Kommentar zu den einzelnen note*()-Funktionen.
 */
function noteFinding(report, severity, message) {
  if (!report) return;
  report.findings.push({ severity, chapter: report.currentChapterTitle, message });
}

/**
 * Zaehler leeren – nach einer verworfenen Probezerlegung. Auch das Verworfene
 * muss weg, sonst zaehlt der zweite Durchlauf alles ein zweites Mal.
 */
function resetReport(report) {
  if (!report) return;
  report.byType = {};
  report.skipped = {};
  report.placeholders = {};
}

/** Bild referenziert, aber nicht auffindbar oder kein bekanntes Format. */
function noteMissingAsset(report, src) {
  if (!report) return;
  report.missingAssets[src] = (report.missingAssets[src] || 0) + 1;
  noteFinding(report, "warn", t('importer.finding_missing_asset', { src }));
}

/** Medien-Inhalt, für den ScriptBase keinen Blocktyp hat. */
function noteLostMedia(report, src) {
  if (!report) return;
  report.lostMedia[src] = (report.lostMedia[src] || 0) + 1;
  noteFinding(report, "warn", t('importer.finding_lost_media', { src }));
}

function countBlock(report, type) {
  if (!report) return;
  report.byType[type] = (report.byType[type] || 0) + 1;
}

function noteSkipped(report, label) {
  if (!report) return;
  report.skipped[label] = (report.skipped[label] || 0) + 1;
  noteFinding(report, "info", t('importer.finding_skipped', { label }));
}

/**
 * Leerer Autoren-Platzhalter – eine Bild- oder Videobox, die nie gefuellt
 * wurde. Zaehlt getrennt von Bedienelementen, weil hier Inhalt fehlt, den
 * jemand noch nachtragen wollte.
 */
function notePlaceholder(report, label) {
  if (!report) return;
  report.placeholders[label] = (report.placeholders[label] || 0) + 1;
  noteFinding(report, "warn", t('importer.finding_placeholder', { label }));
}

/**
 * Fasst zusammen, was der Import erzeugt und was er verworfen hat.
 * Früher lief beides stumm – fehlende Inhalte fielen erst beim Lesen auf.
 */
function finishReport(report, course) {
  const total = Object.values(report.byType).reduce((a, b) => a + b, 0);

  console.groupCollapsed(`ScriptBase-Import: ${course.chapters.length} Kapitel, ${total} Blöcke`);
  console.table(report.byType);
  if (Object.keys(report.skipped).length) {
    console.info("Bewusst übersprungen (Navigation, Icons, Bedienelemente):");
    console.table(report.skipped);
  }
  if (Object.keys(report.placeholders).length) {
    console.info("Leere Platzhalter der Vorlage (nie gefüllt) – nicht übernommen:");
    console.table(report.placeholders);
  }
  if (Object.keys(report.missingAssets).length) {
    console.warn("Bilder referenziert, aber nicht im Paket gefunden:");
    console.table(report.missingAssets);
  }
  if (Object.keys(report.lostMedia).length) {
    console.warn("Medien ohne passenden Blocktyp – nicht übernommen:");
    console.table(report.lostMedia);
  }
  if (report.missing.length) {
    console.warn("Im ZIP nicht gefunden:", report.missing);
  }
  if (report.assetBytes > 0) {
    console.info(`Eingebettete Bilder: ${(report.assetBytes / 1024).toFixed(0)} KB`);
  }
  console.groupEnd();

  showImportReport(course.chapters.length, total, report);
}

/** Kurze, selbst verschwindende Einblendung unten rechts. */
function showImportReport(chapters, blocks, report) {
  document.getElementById("import-report")?.remove();

  const skippedCount = Object.values(report.skipped).reduce((a, b) => a + b, 0);
  const placeholders = Object.values(report.placeholders).reduce((a, b) => a + b, 0);
  const lostCount    = Object.keys(report.missingAssets).length
                     + Object.keys(report.lostMedia).length;
  const el = document.createElement("div");
  el.id = "import-report";
  el.className = "import-report";
  el.setAttribute("role", "status");
  el.innerHTML = `
    <strong>${escapeHtml(t('importer.report_title'))}</strong>
    <span>${escapeHtml(t('importer.report_body', { chapters, blocks }))}</span>
    ${report.assetBytes ? `<span class="import-report-sub">${escapeHtml(t('importer.report_assets', { size: formatKB(report.assetBytes) }))}</span>` : ""}
    ${lostCount ? `<span class="import-report-warn">${escapeHtml(t('importer.report_lost', { count: lostCount }))}</span>` : ""}
    ${placeholders ? `<span class="import-report-sub">${escapeHtml(t('importer.report_placeholders', { count: placeholders }))}</span>` : ""}
    ${skippedCount ? `<span class="import-report-sub">${escapeHtml(t('importer.report_skipped', { count: skippedCount }))}</span>` : ""}
  `;
  document.body.appendChild(el);

  const close = () => closeOverlay(el, "import-report--closing");
  // Klick oeffnet den vollstaendigen, dauerhaft einsehbaren Bericht
  // (Schritt 11) statt die Einblendung nur wegzuklicken - sie verschwindet
  // ohnehin von selbst; ein Klick ist damit immer "mehr sehen wollen".
  el.addEventListener("click", () => {
    close();
    if (lastImportReport) showImportReportDialog(lastImportReport.report, lastImportReport.courseTitle);
  });
  setTimeout(close, 8000);
}

// ── Import-Vorschau + dauerhaft einsehbarer Bericht (Schritt 11) ────

function severityIcon(sev) {
  return sev === "error" ? "⛔" : sev === "warn" ? "⚠" : "ℹ";
}

/**
 * Fasst gleichlautende Befunde zu einer Zeile zusammen. Jede Kursseite bringt
 * dieselbe Navigation, dieselbe Kapitel-Wegmarke und oft denselben leeren
 * Platzhalter mit - ungebuendelt ergab das bei 11 Kapiteln ueber 40
 * praktisch identische Zeilen, in denen die wenigen echten Probleme untergingen.
 * @param {Array<{severity: string, chapter: ?string, message: string}>} findings
 * @returns {Array<{severity: string, message: string, count: number, chapters: string[]}>}
 */
export function groupFindings(findings) {
  const groups = new Map();
  for (const f of findings) {
    const key = `${f.severity} ${f.message}`;
    let group = groups.get(key);
    if (!group) {
      group = { severity: f.severity, message: f.message, count: 0, chapters: [] };
      groups.set(key, group);
    }
    group.count++;
    if (f.chapter && !group.chapters.includes(f.chapter)) group.chapters.push(f.chapter);
  }
  return Array.from(groups.values());
}

/** Woher der Befund stammt - nur wenn es mehr als ein Vorkommen gibt. */
function findingScopeText(group) {
  if (group.count === 1) return "";
  if (group.chapters.length > 1) {
    return t('importer.finding_scope_multi', { count: group.count, chapters: group.chapters.length });
  }
  return t('importer.finding_scope_repeat', { count: group.count });
}

function renderFindingGroup(group) {
  // Ein einzelnes Vorkommen nennt sein Kapitel wie bisher im Fliesstext;
  // mehrere Vorkommen wuerden die Zeile sonst mit Titeln ueberladen.
  const prefix = group.count === 1 && group.chapters.length === 1
    ? `<strong>${escapeHtml(group.chapters[0])}:</strong> `
    : "";
  const scope = findingScopeText(group);
  // Die vollstaendige Kapitelliste bleibt als Tooltip erhalten - die
  // Zusammenfassung verkuerzt die Anzeige, nicht den Informationsgehalt.
  const titleAttr = group.chapters.length > 1
    ? ` title="${escapeHtml(group.chapters.join(", "))}"`
    : "";
  return `
    <li class="import-finding import-finding--${group.severity}"${titleAttr}>
      <span class="import-finding-icon">${severityIcon(group.severity)}</span>
      <span class="import-finding-text">${prefix}${escapeHtml(group.message)}${
        scope ? `<span class="import-finding-scope">${escapeHtml(scope)}</span>` : ""
      }</span>
    </li>`;
}

function renderFindingsList(findings) {
  const groups = groupFindings(findings);
  if (groups.length === 0) {
    return `<p class="import-findings-empty">${escapeHtml(t('importer.preview_no_findings'))}</p>`;
  }
  // "info" heisst: der Importer hat bewusst und richtig etwas weggelassen.
  // Das ist kein Problem und wird erst auf Nachfrage aufgeklappt, damit
  // Warnungen und Fehler nicht darin untergehen.
  const notable = groups.filter(g => g.severity !== "info");
  const infos   = groups.filter(g => g.severity === "info");

  const notableHtml = notable.length
    ? `<ul class="import-findings-list">${notable.map(renderFindingGroup).join("")}</ul>`
    : `<p class="import-findings-empty">${escapeHtml(t('importer.preview_no_problems'))}</p>`;

  const infoCount = infos.reduce((sum, g) => sum + g.count, 0);
  const infoHtml = infos.length
    ? `<details class="import-findings-info">
         <summary>${escapeHtml(t('importer.findings_info_toggle', { count: infoCount }))}</summary>
         <ul class="import-findings-list">${infos.map(renderFindingGroup).join("")}</ul>
       </details>`
    : "";

  return notableHtml + infoHtml;
}

/**
 * Vorschau VOR der Übernahme (Schritt 11, Prüfkriterium: Probleme müssen
 * ohne Entwicklerkonsole auffindbar sein, bevor sie im Kurs landen).
 * @returns {Promise<boolean>} true = übernehmen, false = abbrechen
 */
function showImportPreview(course, report) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", t('importer.preview_title'));

    const totalBlocks = course.chapters.reduce((sum, c) => sum + c.blocks.length, 0);

    overlay.innerHTML = `
      <div class="confirm-dialog confirm-dialog--wide import-preview">
        <h2 class="confirm-dialog-title">${escapeHtml(t('importer.preview_title'))}</h2>
        <p class="confirm-dialog-text">${escapeHtml(t('importer.preview_summary', { title: course.title, chapters: course.chapters.length, blocks: totalBlocks }))}</p>
        <div class="import-preview-chapters">
          <ol>
            ${course.chapters.map(c => `<li><span>${escapeHtml(c.title)}</span><span class="import-preview-count">${escapeHtml(t('importer.preview_block_count', { count: c.blocks.length }))}</span></li>`).join("")}
          </ol>
        </div>
        <div class="import-preview-findings-header">${escapeHtml(t('importer.preview_findings_label', { count: groupFindings(report.findings).length }))}</div>
        <div class="import-preview-findings">${renderFindingsList(report.findings)}</div>
        <div class="confirm-dialog-actions">
          <button class="btn confirm-cancel">${escapeHtml(t('importer.preview_cancel'))}</button>
          <button class="btn btn-primary confirm-ok">${escapeHtml(t('importer.preview_confirm'))}</button>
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
    overlay.querySelector(".confirm-ok").addEventListener("click", () => close(true));
    document.addEventListener("keydown", onKey);
    overlay.querySelector(".confirm-ok").focus();
  });
}

let lastImportReport = null;

/** Merkt den zuletzt erzeugten Bericht - dauerhaft (bis zum nächsten Import
 *  oder Neuladen) über einen kleinen Statusleisten-Button einsehbar. */
function storeLastImportReport(report, course) {
  lastImportReport = { report, courseTitle: course.title };
  updateReportIndicator();
}

function updateReportIndicator() {
  const statusbar = document.getElementById("statusbar");
  let btn = document.getElementById("btn-import-report");
  if (!lastImportReport) { btn?.remove(); return; }
  if (!btn) {
    btn = document.createElement("button");
    btn.id = "btn-import-report";
    btn.className = "btn-import-report-indicator";
    btn.addEventListener("click", () => showImportReportDialog(lastImportReport.report, lastImportReport.courseTitle));
    statusbar?.appendChild(btn);
  }
  btn.textContent = t('importer.report_reopen_button', { count: groupFindings(lastImportReport.report.findings).length });
  btn.title = t('importer.report_reopen_title');
}

function showImportReportDialog(report, courseTitle) {
  const overlay = document.createElement("div");
  overlay.className = "confirm-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", t('importer.report_reopen_title'));
  overlay.innerHTML = `
    <div class="confirm-dialog confirm-dialog--wide import-preview">
      <h2 class="confirm-dialog-title">${escapeHtml(t('importer.report_reopen_title'))}</h2>
      <p class="confirm-dialog-text">${escapeHtml(t('importer.report_reopen_text', { title: courseTitle }))}</p>
      <div class="import-preview-findings">${renderFindingsList(report.findings)}</div>
      <div class="confirm-dialog-actions">
        <button class="btn btn-primary confirm-ok">${escapeHtml(t('importer.report_close'))}</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  function close() {
    closeOverlay(overlay, "confirm-overlay--closing");
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) { if (e.key === "Escape") close(); }
  overlay.querySelector(".confirm-ok").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", onKey);
  overlay.querySelector(".confirm-ok").focus();
}
