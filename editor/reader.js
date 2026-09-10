/**
 * editor/reader.js – Reader-Modus
 * =================================
 * Vollbild-Overlay das den Kurs interaktiv durcharbeiten lässt.
 *
 * Schritt 12 (Prüfkriterium: "Vorschau stimmt mit dem tatsächlichen Paket
 * überein"): die Vorschau lädt seit diesem Schritt exakt denselben
 * Ein-Seiten-Renderer wie der echte SCORM-Export
 * (exporter/exporter.js#buildPlayerHTMLForPreview(), ruft intern
 * unveraendert buildPlayerHTML() auf - inklusive Deckblatt, Ablaufübersicht,
 * Fortschrittsbalken und SCORM-Bewertungsregeln) statt einer eigenen,
 * separat gepflegten Ein-Kapitel-Ansicht. Navigation zwischen Kapiteln
 * passiert dadurch GENAU wie im echten Paket innerhalb des Iframes selbst
 * (player/player-runtime.js, TOC-Klick oder Fuss-Navigation) - die äußere
 * Reader-Leiste hier ist bewusst NUR NOCH für Dinge zuständig, die es im
 * echten Paket nicht gibt: Verlassen, Themenvorschau, Schriftgröße,
 * Ansichtsbreite. Diese "persönlichen Leseeinstellungen" wirken rein
 * lokal auf die laufende Vorschau (per postMessage, ohne Neuladen - ein
 * Neuladen würde begonnene Quiz-Antworten in der Vorschau verwerfen) und
 * verändern NIE den echten Kurs (anders als vor Schritt 12: der
 * Theme-Wähler rief früher State.update() auf und schrieb damit
 * tatsächlich das Kursdesign fest).
 *
 * Navigation zum Elternfenster (Schritt 04, Bugfund F09): das iframe hat
 * bewusst sandbox="allow-scripts" OHNE allow-same-origin (der Lerninhalt
 * bleibt vom Editor isoliert). Dadurch hat das srcdoc-Dokument eine opake
 * Origin - direkter Zugriff wie `parent.document...` oder
 * `iframe.contentWindow.document...` wirft dort einen SecurityError. Die
 * gesamte Kommunikation läuft über postMessage in beide Richtungen: vom
 * Elternfenster hinein (Navigation/Schriftgröße/Theme-Vorschau, siehe
 * PREVIEW_BRIDGE_JS unten - nimmt bewusst JEDEN Absender an, das Iframe
 * selbst hat ohnehin keine privilegierten Rechte) und vom Iframe heraus
 * (Positions-Sync, geprüft über event.source - siehe player-runtime.js).
 *
 * Abhängigkeiten: core/state.js, core/utils.js, exporter/exporter.js,
 *                 design/renderer.js, design/themes.js, storage/assets.js
 */

import * as State       from "../core/state.js";
import { buildPlayerHTMLForPreview } from "../exporter/exporter.js";
import { resolveCourseAssetsForPreview } from "../storage/assets.js";
import { flushPendingEdits } from "../flush-pending.js";
import { generateCSS } from "../design/renderer.js";
import { getAllThemes }  from "../design/themes.js";
import { deepClone } from "../core/utils.js";
import { t } from "../i18n.js";

// Kleine Bruecke INNERHALB der Vorschau-Seite (Schritt 12): nimmt
// Nachrichten vom Elternfenster an, um live (ohne Neuladen, siehe
// Datei-Kommentar) zu navigieren, die Schriftgröße zu setzen oder eine
// Theme-Vorschau als zusätzliches Stylesheet einzublenden. Bewusst ohne
// Absender-Prüfung - das Iframe selbst hat keine privilegierten Rechte,
// im schlimmsten Fall würde jemand die eigene Vorschau verstellen.
const PREVIEW_BRIDGE_JS = `(function(){
  "use strict";
  window.addEventListener("message", function (e) {
    if (!e.data) return;
    if (e.data.type === "sb-navigate" && (e.data.delta === 1 || e.data.delta === -1)) {
      var btn = document.getElementById(e.data.delta === 1 ? "cf-next" : "cf-prev");
      if (btn && !btn.disabled) btn.click();
    } else if (e.data.type === "sb-set-font-size" && typeof e.data.px === "number") {
      document.documentElement.style.fontSize = e.data.px + "px";
    } else if (e.data.type === "sb-set-theme-css" && typeof e.data.css === "string") {
      var el = document.getElementById("sb-preview-theme-override");
      if (!el) {
        el = document.createElement("style");
        el.id = "sb-preview-theme-override";
        document.head.appendChild(el);
      }
      el.textContent = e.data.css;
    }
  });
})();`;

const VIEWPORT_WIDTHS = { desktop: null, tablet: "768px", mobile: "390px" };

let overlay         = null;
let fontSize         = parseInt(localStorage.getItem("readerFontSize") || "16");
let previewViewport  = "desktop";
let previewThemeId   = null;  // null = echtes Kursdesign, sonst nur lokale Vorschau
let messageHandler   = null;
let triggerEl        = null;   // Button, zu dem der Fokus beim Schließen zurückkehrt

// ── Einstiegspunkt ────────────────────────────────────────────────────

export function initReaderButton(topbarEl) {
  const btn = document.createElement("button");
  btn.className   = "reader-brand-btn";
  btn.id          = "btn-reader";
  btn.title       = t('reader.title');
  btn.innerHTML   = `<i data-lucide="book-open" class="reader-brand-icon"></i><span>Reader</span>`;
  btn.addEventListener("click", () => openReader(btn));

  // Direkt nach dem Brand-Block einfügen (links neben dem Titel-Input)
  const brand = topbarEl.querySelector(".topbar-brand");
  brand ? brand.after(btn) : topbarEl.prepend(btn);

  window.lucide?.createIcons({ nodes: [btn] });
  return btn;
}

// ── Overlay öffnen ────────────────────────────────────────────────────

async function openReader(trigger) {
  const course = State.getCourse();
  if (!course?.chapters?.length) { alert(t('reader.no_course')); return; }

  // Mehrfaches Öffnen darf keine doppelten Listener/Aktionen erzeugen -
  // ein vorheriges Overlay wird zuerst sauber geschlossen.
  if (overlay) closeReader({ immediate: true });

  // triggerEl VOR dem Flush erfassen: flushPendingEdits() ruft blur() auf,
  // danach wäre document.activeElement nicht mehr das ausloesende Element.
  triggerEl = trigger ?? document.activeElement;

  // Vorschau soll denselben, vollstaendig uebernommenen Stand zeigen wie ein
  // Export (Schritt 06: "vor ... Vorschau ausstehende Eingaben ausdruecklich
  // uebernehmen").
  await flushPendingEdits();
  if (!State.getCourse()?.chapters?.length) return; // waehrenddessen z.B. Kurs geleert

  // Jede Öffnung startet frisch von den echten Kurseinstellungen - eine in
  // einer vorherigen Sitzung nur lokal ausprobierte Theme-Vorschau darf
  // nicht "kleben bleiben" und wie eine echte Einstellung wirken.
  previewViewport = "desktop";
  previewThemeId  = null;

  overlay = document.createElement("div");
  overlay.className = "reader-overlay";
  overlay.innerHTML = `
    <div class="reader-bar" id="reader-bar">
      <button class="reader-exit" id="reader-exit" title="${t('reader.exit_title')}">
        ← <span class="reader-exit-label">${t('reader.exit_label')}</span>
      </button>
      <div class="reader-nav">
        <button class="reader-nav-btn" id="reader-prev" title="${t('reader.prev_title')}">‹</button>
        <span class="reader-pos" id="reader-pos"></span>
        <button class="reader-nav-btn" id="reader-next" title="${t('reader.next_title')}">›</button>
      </div>
      <div class="reader-controls">
        <div class="reader-viewport-toggle" id="reader-viewport-toggle" role="group" aria-label="${t('reader.viewport_group')}">
          <button class="reader-viewport-btn reader-viewport-btn--active" data-viewport="desktop" title="${t('reader.viewport_desktop')}">🖥</button>
          <button class="reader-viewport-btn" data-viewport="tablet" title="${t('reader.viewport_tablet')}">📱</button>
          <button class="reader-viewport-btn" data-viewport="mobile" title="${t('reader.viewport_mobile')}">📲</button>
        </div>
        <div class="reader-themes" id="reader-themes"></div>
        <div class="reader-font-ctrl">
          <button class="reader-font-btn" id="reader-font-sm" title="${t('reader.font_smaller')}">A−</button>
          <button class="reader-font-btn" id="reader-font-lg" title="${t('reader.font_larger')}">A+</button>
        </div>
      </div>
    </div>
    <div class="reader-frame-wrap" id="reader-frame-wrap">
      <iframe class="reader-iframe" id="reader-iframe" sandbox="allow-scripts"></iframe>
    </div>
  `;

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add("reader-overlay--visible"));

  // Tastatur auf Elternseite (funktioniert, solange der Fokus dort liegt;
  // liegt er im Iframe, navigiert player-runtime.js dort bereits selbst und
  // meldet Escape zusaetzlich per "sb-exit-request" hierher zurueck - siehe
  // messageHandler unten und den Datei-Kommentar in player-runtime.js).
  overlay._keyHandler = e => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.key === "Escape")                            closeReader();
    else if (e.key === "ArrowRight" || e.key === "PageDown") sendToFrame({ type: "sb-navigate", delta: 1 });
    else if (e.key === "ArrowLeft"  || e.key === "PageUp")   sendToFrame({ type: "sb-navigate", delta: -1 });
  };
  document.addEventListener("keydown", overlay._keyHandler);

  // Zwei eingehende Nachrichtentypen vom Iframe: Positions-Sync (siehe
  // player/player-runtime.js#showChapter()) und, seit dem Bugfund unten,
  // eine Escape-Austrittsanfrage. event.source-Prüfung reicht hier (keine
  // Kanal-ID nötig, player-runtime.js kennt kein Reader-spezifisches
  // Konzept - es ist derselbe Code wie im echten Export).
  messageHandler = e => {
    const iframe = document.getElementById("reader-iframe");
    if (!iframe || e.source !== iframe.contentWindow) return;
    if (e.data?.type === "sb-exit-request") {
      // Bugfund (Schritt 12-Regression): der Escape-Handler auf der
      // Elternseite (overlay._keyHandler unten) griff nur, solange der
      // Fokus dort lag. Lag er im Iframe (z.B. nach einem Klick in den
      // Kursinhalt), tat Escape sichtbar nichts mehr - player-runtime.js
      // meldet Escape jetzt zusaetzlich per postMessage, siehe dort.
      closeReader();
      return;
    }
    if (e.data?.type !== "sb-status") return;
    const posEl = document.getElementById("reader-pos");
    if (posEl) posEl.textContent = `${e.data.index + 1} / ${e.data.total}`;
    document.getElementById("reader-prev").disabled = e.data.index === 0;
    document.getElementById("reader-next").disabled = e.data.index === e.data.total - 1;
  };
  window.addEventListener("message", messageHandler);

  document.getElementById("reader-exit").addEventListener("click", () => closeReader());
  document.getElementById("reader-prev").addEventListener("click", () => sendToFrame({ type: "sb-navigate", delta: -1 }));
  document.getElementById("reader-next").addEventListener("click", () => sendToFrame({ type: "sb-navigate", delta: 1 }));
  document.getElementById("reader-font-sm").addEventListener("click", () => changeFontSize(-1));
  document.getElementById("reader-font-lg").addEventListener("click", () => changeFontSize(1));

  overlay.querySelectorAll(".reader-viewport-btn").forEach(btn => {
    btn.addEventListener("click", () => setViewport(btn.dataset.viewport));
  });

  renderThemeDots();
  await renderPlayerPreview();
}

// ── Overlay schließen ─────────────────────────────────────────────────

function closeReader({ immediate = false } = {}) {
  if (!overlay) return;
  document.removeEventListener("keydown", overlay._keyHandler);
  if (messageHandler) { window.removeEventListener("message", messageHandler); messageHandler = null; }

  const toRemove = overlay;
  overlay = null;

  const finish = () => {
    toRemove.remove();
    // Fokus zurueck zum ausloesenden Vorschauknopf, statt ihn verloren
    // gehen zu lassen (z.B. fuer Tastatur-/Screenreader-Nutzung wichtig).
    triggerEl?.focus?.();
    triggerEl = null;
  };

  if (immediate) { finish(); return; }
  toRemove.classList.remove("reader-overlay--visible");
  setTimeout(finish, 220);
}

function sendToFrame(message) {
  const iframe = document.getElementById("reader-iframe");
  iframe?.contentWindow?.postMessage(message, "*");
}

// ── Kurs im Iframe rendern (Schritt 12: derselbe Renderer wie der Export) ──

async function renderPlayerPreview() {
  const course = State.getCourse();
  if (!course || !overlay) return;

  const resolved = await resolveCourseAssetsForPreview(course);
  if (!overlay) return; // waehrenddessen geschlossen

  const previewCourse = previewThemeId && previewThemeId !== resolved.design?.theme
    ? { ...resolved, design: { ...resolved.design, theme: previewThemeId } }
    : resolved;

  const html = buildPlayerHTMLForPreview(previewCourse)
    .replace("</body>", `<script>${PREVIEW_BRIDGE_JS}<\/script>\n</body>`);

  const iframe = document.getElementById("reader-iframe");
  if (!iframe) return;
  iframe.srcdoc = html;

  // Anfangs-Schriftgröße/Position: erst nach dem Laden anwendbar (die
  // Bruecke muss existieren, srcdoc laedt asynchron).
  iframe.addEventListener("load", () => {
    sendToFrame({ type: "sb-set-font-size", px: fontSize });
  }, { once: true });

  const total = course.chapters.length;
  document.getElementById("reader-pos").textContent = `1 / ${total}`;
  document.getElementById("reader-prev").disabled = true;
  document.getElementById("reader-next").disabled = total <= 1;
}

// ── Ansichtsbreite (Schritt 12) ─────────────────────────────────────

function setViewport(mode) {
  if (!VIEWPORT_WIDTHS.hasOwnProperty(mode)) return;
  previewViewport = mode;
  const wrap = document.getElementById("reader-frame-wrap");
  if (wrap) wrap.style.setProperty("--reader-frame-width", VIEWPORT_WIDTHS[mode] || "");
  overlay?.querySelectorAll(".reader-viewport-btn").forEach(btn => {
    btn.classList.toggle("reader-viewport-btn--active", btn.dataset.viewport === mode);
  });
}

// ── Theme-Dots (Schritt 12: reine Vorschau, ändert NIE den echten Kurs) ──

function renderThemeDots() {
  const container = document.getElementById("reader-themes");
  if (!container) return;
  const course  = State.getCourse();
  const current = previewThemeId ?? course?.design?.theme ?? "akademie";
  const themes  = getAllThemes();

  container.innerHTML = themes.map(th => `
    <button
      class="reader-theme-dot${th.id === current ? " reader-theme-dot--active" : ""}"
      data-theme="${th.id}"
      title="${t('reader.theme_dot_title', { name: th.name })}"
      style="background:${th.vars["--cf-primary"]}">
    </button>`).join("");

  container.querySelectorAll(".reader-theme-dot").forEach(btn => {
    btn.addEventListener("click", () => {
      previewThemeId = btn.dataset.theme;
      renderThemeDots();
      const course = State.getCourse();
      if (!course) return;
      const css = generateCSS({ ...deepClone(course), design: { ...course.design, theme: previewThemeId } });
      sendToFrame({ type: "sb-set-theme-css", css });
    });
  });
}

// ── Schriftgröße (Schritt 12: live per postMessage, kein Neuladen) ────

function changeFontSize(delta) {
  fontSize = Math.min(22, Math.max(12, fontSize + delta));
  localStorage.setItem("readerFontSize", fontSize);
  sendToFrame({ type: "sb-set-font-size", px: fontSize });
}
