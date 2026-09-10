/**
 * app.js – Koordinator
 * =====================
 * Initialisiert alle UI-Module in der richtigen Reihenfolge,
 * verbindet Top-Bar und Status-Bar mit dem State.
 *
 * Hier KEINE Business-Logik – nur Verdrahtung.
 *
 * Abhängigkeiten: alle UI-Module + core/state.js + core/course.js
 */

import { APP } from "./config.js";
import * as State from "./core/state.js";
import { createCourse } from "./core/course.js";

import { initSidebar }      from "./sidebar/sidebar.js";
import { initEditor }       from "./editor/editor.js";
import { initInsertPalette, initGestaltungPanel } from "./design/themes.js";
import { initPageSettings } from "./editor/page-settings.js";
import { initImportButton, openImportDialog } from "./importer/importer.js";
import { initPromptButton } from "./importer/prompt-dialog.js";
import { createTemplateCourse } from "./core/templates.js";
import { initExportButton }    from "./exporter/exporter.js";
import { initWebExportButton } from "./exporter/web-exporter.js";
import { saveProject, loadProjectFromFile } from "./core/project-io.js";
import { importZipFile } from "./importer/importer.js";
import { initFormatToolbar } from "./editor/format-toolbar.js";
import { initReaderButton } from "./editor/reader.js";
import { t } from "./i18n.js";
import { loadLucide, loadDOMPurify } from "./vendor-loader.js";
import { escapeHTML } from "./core/utils.js";
import { setDOMPurify } from "./content/sanitize.js";
import { initTabs } from "./ui/tabs.js";
import { initLayout, toggleSidebar, togglePanel } from "./ui/layout.js";
import { closeOverlay } from "./ui/overlay.js";

// ── Clear / Reset Dialog ───────────────────────────────────────────
function showClearDialog() {
  const overlay = document.createElement("div");
  overlay.className = "confirm-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", t('app.clear_title'));

  overlay.innerHTML = `
    <div class="confirm-dialog">
      <div class="confirm-dialog-icon">⚠</div>
      <h2 class="confirm-dialog-title">${t('app.clear_title')}</h2>
      <p class="confirm-dialog-text">${t('app.clear_text').replace(/\n/g, '<br>')}</p>
      <div class="confirm-dialog-actions">
        <button class="btn confirm-cancel">${t('app.clear_cancel')}</button>
        <button class="btn btn-danger confirm-ok">${t('app.clear_confirm')}</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);

  function close() {
    closeOverlay(overlay, "confirm-overlay--closing");
  }

  overlay.querySelector(".confirm-cancel").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", function onKey(e) {
    if (e.key === "Escape") { close(); document.removeEventListener("keydown", onKey); }
  });

  overlay.querySelector(".confirm-ok").addEventListener("click", () => {
    State.setCourse(createCourse(""));
    close();
  });
}

// ── Moodle-Einstellhilfe (Schritt 12) ───────────────────────────────
// Kurze, statische Anleitung - kein Ersatz für die echte Moodle-Abnahme
// (siehe ARBEITSPLAN.md, Zwischenabnahme 1/R3-Abnahme), aber genug, um ein
// SCORM-Paket ohne Suchen in der Moodle-Doku hochladen zu können.
function showMoodleGuide() {
  const overlay = document.createElement("div");
  overlay.className = "confirm-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", t('exporter.moodle_guide_title'));

  overlay.innerHTML = `
    <div class="confirm-dialog confirm-dialog--wide">
      <h2 class="confirm-dialog-title">${escapeHTML(t('exporter.moodle_guide_title'))}</h2>
      <p class="confirm-dialog-text" style="text-align:left; white-space:pre-line;">${escapeHTML(t('exporter.moodle_guide_text'))}</p>
      <div class="confirm-dialog-actions">
        <button class="btn btn-primary confirm-ok">${escapeHTML(t('validation.close'))}</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  function close() { closeOverlay(overlay, "confirm-overlay--closing"); }
  overlay.querySelector(".confirm-ok").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", function onKey(e) {
    if (e.key === "Escape") { close(); document.removeEventListener("keydown", onKey); }
  });
}

// ── Projektstart-Dialog (Schritt 10) ────────────────────────────────
// Ersetzt das bisherige stillschweigende Anlegen eines leeren Kurses beim
// allerersten Start (kein gespeichertes Projekt gefunden): "Leerer Kurs",
// "Import" und "Vorlage" zur Wahl. Kein Escape/Klick-außerhalb zum
// Abbrechen - anders als beim Leeren-Dialog gibt es hier keinen
// bestehenden Kurs, zu dem man "zurück" könnte (wie showRecoveryView()).
function showProjectStartDialog() {
  const overlay = document.createElement("div");
  overlay.className = "confirm-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", t('start.title'));

  overlay.innerHTML = `
    <div class="confirm-dialog confirm-dialog--wide">
      <h2 class="confirm-dialog-title">${t('start.title')}</h2>
      <p class="confirm-dialog-text">${t('start.text')}</p>
      <div class="start-options">
        <button class="start-option" data-choice="empty">
          <i data-lucide="file" class="lucide-icon"></i>
          <strong>${t('start.option_empty_title')}</strong>
          <span>${t('start.option_empty_text')}</span>
        </button>
        <button class="start-option" data-choice="import">
          <i data-lucide="upload" class="lucide-icon"></i>
          <strong>${t('start.option_import_title')}</strong>
          <span>${t('start.option_import_text')}</span>
        </button>
        <button class="start-option" data-choice="template">
          <i data-lucide="layout-template" class="lucide-icon"></i>
          <strong>${t('start.option_template_title')}</strong>
          <span>${t('start.option_template_text')}</span>
        </button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  window.lucide?.createIcons({ nodes: [overlay] });

  function close() {
    closeOverlay(overlay, "confirm-overlay--closing");
  }

  overlay.querySelector('[data-choice="empty"]').addEventListener("click", () => {
    State.setCourse(createCourse("Mein erster Kurs"));
    close();
  });
  overlay.querySelector('[data-choice="import"]').addEventListener("click", () => {
    close();
    openImportDialog();
  });
  overlay.querySelector('[data-choice="template"]').addEventListener("click", () => {
    State.setCourse(createTemplateCourse());
    close();
  });

  overlay.querySelector('[data-choice="empty"]').focus();
}

// ── Wiederherstellungsansicht (F04: unbekannte Schema-Version / beschädigt) ─
// Wird gezeigt statt automatisch einen leeren Kurs anzulegen, sobald
// State.loadFromStorage() "unknown-version" oder "corrupted" meldet. Der
// bestehende Storage-Eintrag bleibt bis zu einer bewussten Nutzerentscheidung
// unverändert; die Rohdaten lassen sich vorher als Datei sichern.
function showRecoveryView(loaded) {
  const isUnknown = loaded.status === "unknown-version";
  const title = isUnknown ? t('recovery.title_unknown_version') : t('recovery.title_corrupted');
  const text  = isUnknown
    ? t('recovery.text_unknown_version', { version: loaded.schemaVersion, appVersion: APP.schemaVersion })
    : t('recovery.text_corrupted');

  const details = isUnknown
    ? `schemaVersion: ${JSON.stringify(loaded.schemaVersion)}`
    : [
        `reason: ${loaded.reason}`,
        loaded.error ? `error: ${loaded.error}` : null,
        loaded.errors ? `errors:\n${loaded.errors.join("\n")}` : null,
      ].filter(Boolean).join("\n\n");

  const overlay = document.createElement("div");
  overlay.className = "confirm-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", title);

  // title/text koennen Werte aus den (per Definition nicht vertrauenswuerdigen -
  // sie sind ja gerade unbekannt/beschaedigt) gespeicherten Rohdaten enthalten
  // (z.B. schemaVersion). escapeHTML() verhindert, dass genau die Ansicht, die
  // beschaedigte Daten auffangen soll, selbst zu einer HTML-Einfallstelle wird.
  overlay.innerHTML = `
    <div class="confirm-dialog confirm-dialog--wide">
      <div class="confirm-dialog-icon">⚠</div>
      <h2 class="confirm-dialog-title">${escapeHTML(title)}</h2>
      <p class="confirm-dialog-text">${escapeHTML(text)}</p>
      <p class="confirm-dialog-text">${escapeHTML(t('recovery.hint'))}</p>
      <details class="confirm-dialog-details">
        <summary>${escapeHTML(t('recovery.details_toggle'))}</summary>
        <pre></pre>
      </details>
      <div class="confirm-dialog-actions">
        <button class="btn recovery-download">${escapeHTML(t('recovery.btn_download'))}</button>
        <button class="btn btn-danger recovery-start-empty">${escapeHTML(t('recovery.btn_start_empty'))}</button>
      </div>
    </div>`;

  // Als textContent statt innerHTML - unabhaengig vom Inhalt sicher.
  overlay.querySelector(".confirm-dialog-details pre").textContent = details;

  document.body.appendChild(overlay);

  const downloadBtn = overlay.querySelector(".recovery-download");
  downloadBtn.addEventListener("click", () => downloadRawRecovery(loaded.raw));
  overlay.querySelector(".recovery-start-empty").addEventListener("click", () => {
    overlay.remove();
    State.setCourse(createCourse("Mein erster Kurs"));
  });

  // Kein Escape-Shortcut: anders als beim Loeschen-Dialog gibt es hier keinen
  // "sicheren" vorherigen Zustand, zu dem Escape sinnvoll zurueckkehren koennte.
  downloadBtn.focus();
}

/** Vollflächiger, blockierender Fehlerhinweis - für nicht behebbare Startfehler. */
function showFatalError(message) {
  document.body.innerHTML = "";
  const el = document.createElement("div");
  el.className = "fatal-error";
  el.setAttribute("role", "alert");
  el.innerHTML = `<p>${escapeHTML(message)}</p>`;
  document.body.appendChild(el);
}

function downloadRawRecovery(raw) {
  const blob = new Blob([raw], { type: "application/json" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `scriptbase-wiederherstellung-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── Datei-Menü (Topbar) ─────────────────────────────────────────────
// Bündelt die selteneren Datei-Aktionen (Schritt 09, Prüfkriterium: Topbar
// auf Projektname/Speicherzustand/Undo-Redo/Vorschau/primären Export
// reduziert) - dieselbe Öffnen/Schließen-Mechanik wie zuvor beim
// schwebenden Options-Panel (Escape, Klick außerhalb, Fokus zurück zum
// auslösenden Button).
function initFileMenu(triggerBtn) {
  const menu = document.createElement("div");
  menu.className = "file-menu";
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  menu.innerHTML = `
    <button class="file-menu-item" role="menuitem" id="btn-prompt" title="${t('app.btn_prompt_title')}">${t('app.btn_prompt_text')}</button>
    <button class="file-menu-item" role="menuitem" id="btn-import" title="${t('app.btn_import_title')}">${t('app.btn_import_text')}</button>
    <button class="file-menu-item" role="menuitem" id="btn-web-export" title="${t('app.btn_web_export_title')}">${t('app.btn_web_export')}</button>
    <button class="file-menu-item" role="menuitem" id="btn-moodle-guide">${t('exporter.moodle_guide_menu')}</button>
    <div class="file-menu-divider"></div>
    <button class="file-menu-item file-menu-item--danger" role="menuitem" id="btn-clear" title="${t('app.btn_clear_title')}">${t('app.btn_clear_title')}</button>
  `;
  document.body.appendChild(menu);

  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    triggerBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", onKeydown);
    document.removeEventListener("click", onOutsideClick, true);
  }
  function onKeydown(e) { if (e.key === "Escape") { close(); triggerBtn.focus(); } }
  function onOutsideClick(e) { if (!menu.contains(e.target) && e.target !== triggerBtn) close(); }

  function open() {
    const r = triggerBtn.getBoundingClientRect();
    menu.style.top   = `${r.bottom + 6}px`;
    menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    menu.hidden = false;
    triggerBtn.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", onKeydown);
    setTimeout(() => document.addEventListener("click", onOutsideClick, true), 0);
    menu.querySelector(".file-menu-item").focus();
  }

  triggerBtn.addEventListener("click", () => (menu.hidden ? open() : close()));

  menu.querySelector("#btn-clear").addEventListener("click", () => { close(); showClearDialog(); });
  menu.querySelector("#btn-moodle-guide").addEventListener("click", () => { close(); showMoodleGuide(); });
  initPromptButton(menu.querySelector("#btn-prompt"));
  initImportButton(menu.querySelector("#btn-import"));
  initWebExportButton(menu.querySelector("#btn-web-export"));
  // Menü nach jeder Aktion schließen, ohne die eigentlichen Handler
  // (Dialoge/Datei-Picker) zu verändern - die öffnen sich weiterhin selbst.
  menu.querySelectorAll(".file-menu-item").forEach(btn => {
    if (btn.id === "btn-clear") return; // eigener Handler oben schließt schon
    btn.addEventListener("click", close);
  });
}

// ── Top-Bar ────────────────────────────────────────────────────────
function initTopbar() {
  const topbar = document.getElementById("topbar");
  topbar.innerHTML = `
    <button class="btn btn-icon" id="btn-sidebar-toggle" title="${t('app.btn_sidebar_toggle_title')}"
            aria-label="${t('app.btn_sidebar_toggle_title')}" aria-expanded="true" aria-controls="sidebar">
      <i data-lucide="panel-left" class="lucide-icon"></i>
    </button>
    <div class="topbar-brand">
      <svg class="logo-svg" width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
        <rect x="1"  y="1"  width="11" height="11" rx="3" fill="var(--ed-accent)" opacity="0.9"/>
        <rect x="14" y="1"  width="11" height="11" rx="3" fill="var(--ed-accent)" opacity="0.4"/>
        <rect x="1"  y="14" width="11" height="11" rx="3" fill="var(--ed-accent)" opacity="0.4"/>
        <rect x="14" y="14" width="11" height="11" rx="3" fill="var(--ed-accent)" opacity="0.15"/>
      </svg>
      <span class="logo-wordmark">ScriptBase</span>
    </div>
    <div class="topbar-history">
      <button class="btn btn-icon" id="btn-undo" title="${t('app.undo')}" aria-label="${t('app.undo')}">
        <i data-lucide="undo-2" class="lucide-icon"></i>
      </button>
      <button class="btn btn-icon" id="btn-redo" title="${t('app.redo')}" aria-label="${t('app.redo')}">
        <i data-lucide="redo-2" class="lucide-icon"></i>
      </button>
    </div>
    <input type="text" class="topbar-title" id="course-title" placeholder="${t('app.title_placeholder')}" />
    <span class="topbar-save-status" id="topbar-save-status" role="status">
      <span class="save-dot" id="topbar-save-dot"></span>
      <span class="save-label" id="topbar-save-label"></span>
    </span>
    <div class="topbar-actions">
      <button class="btn btn-icon" id="btn-panel-toggle" title="${t('app.btn_panel_toggle_title')}"
              aria-label="${t('app.btn_panel_toggle_title')}" aria-expanded="true" aria-controls="panel">
        <i data-lucide="panel-right" class="lucide-icon"></i>
      </button>
      <button class="btn" id="btn-file-menu" title="${t('app.btn_menu_title')}" aria-haspopup="true" aria-expanded="false">
        <i data-lucide="menu" class="lucide-icon"></i><span class="btn-file-menu-label">${t('app.btn_menu_text')}</span>
      </button>
      <button class="btn btn-primary" id="btn-export" title="${t('app.btn_scorm_export_title')}">
        <i data-lucide="package" class="lucide-icon"></i><span class="btn-export-label">${t('app.btn_scorm_export')}</span>
      </button>
    </div>
  `;

  // Kurstitel-Input mit State verbinden
  const titleInput = document.getElementById("course-title");
  titleInput.addEventListener("input", e => {
    State.update(c => { c.title = e.target.value; });
  });

  // Bei State-Änderung: Titel im Input nachziehen
  State.subscribe(course => {
    if (course && document.activeElement !== titleInput) {
      titleInput.value = course.title || "";
    }
  });

  // Sidebar-/Panel-Umschalter (Schritt 09) - Verhalten (einklappen vs.
  // Drawer) entscheidet ui/layout.js anhand der Fensterbreite.
  const btnSidebarToggle = document.getElementById("btn-sidebar-toggle");
  const btnPanelToggle   = document.getElementById("btn-panel-toggle");
  btnSidebarToggle.addEventListener("click", () => toggleSidebar(btnSidebarToggle));
  btnPanelToggle.addEventListener("click", () => togglePanel(btnPanelToggle));

  // Sichtbare Undo/Redo-Buttons - Tastenkürzel (Ctrl+Z/Y) bleiben zusätzlich
  // über initUndoRedo() erhalten, beide Wege nutzen dieselben State-Funktionen.
  const btnUndo = document.getElementById("btn-undo");
  const btnRedo = document.getElementById("btn-redo");
  btnUndo.addEventListener("click", () => { if (State.undo()) showUndoToast(t('app.undo')); });
  btnRedo.addEventListener("click", () => { if (State.redo()) showUndoToast(t('app.redo')); });
  function syncUndoRedo() {
    btnUndo.disabled = !State.canUndo();
    btnRedo.disabled = !State.canRedo();
  }
  State.subscribe(syncUndoRedo);
  syncUndoRedo();

  // Kompakter Speicherstatus in der Topbar (die ausführliche Version mit
  // Kapitelzahl/Uhrzeit bleibt zusätzlich in der Fußzeile, initStatusbar()).
  const saveStatusEl = document.getElementById("topbar-save-status");
  const saveDot      = document.getElementById("topbar-save-dot");
  const saveLabel    = document.getElementById("topbar-save-label");
  function syncSaveStatus() {
    const save = State.getSaveState();
    const TEXT_BY_STATUS = {
      saved:  t('app.status_compact_saved'),
      dirty:  t('app.status_compact_dirty'),
      saving: t('app.status_compact_saving'),
      error:  t('app.status_compact_error'),
    };
    const label = TEXT_BY_STATUS[save.status] || TEXT_BY_STATUS.saved;
    saveLabel.textContent = label;
    saveDot.className = `save-dot save-dot--${save.status}`;
    saveStatusEl.title = label;
  }
  State.subscribe(syncSaveStatus);
  State.subscribeSaveState(syncSaveStatus);
  syncSaveStatus();

  // Buttons verdrahten
  initFileMenu(document.getElementById("btn-file-menu"));
  initReaderButton(topbar);
  initExportButton(document.getElementById("btn-export"));
}

// ── Layout-Einstellungen (Canvas-Breite + Schriftgröße) ────────────
function initLayoutSettings() {
  const width    = parseInt(localStorage.getItem("canvasWidth")    || "880");
  const fontSize = parseInt(localStorage.getItem("editorFontSize") || "14");
  applyCanvasWidth(width);
  applyEditorFontSize(fontSize);
}

function applyCanvasWidth(px) {
  document.documentElement.style.setProperty("--ed-canvas-width", px + "px");
  localStorage.setItem("canvasWidth", px);
}

function applyEditorFontSize(px) {
  document.documentElement.style.setProperty("--ed-base-size", px + "px");
  localStorage.setItem("editorFontSize", px);
}

// ── Status-Bar ─────────────────────────────────────────────────────
// Theme/Paper-Stil/Canvas-Breite/Schriftgröße/Sprache/Modus lebten hier
// früher in einem schwebenden Options-Panel (Farbpunkt-Button) - seit
// Schritt 09 fester "Gestaltung"-Reiter im rechten Panel (siehe
// design/themes.js#initGestaltungPanel, verdrahtet in initApp()).
function initStatusbar() {
  const statusbar = document.getElementById("statusbar");
  statusbar.innerHTML = `
    <span id="status-text">${t('app.status_ready')}</span>
    <button class="btn-project-save" id="btn-project-save" title="${t('app.btn_save_title')}">${t('app.btn_save_text')}</button>
  `;
  document.getElementById("btn-project-save").addEventListener("click", saveProject);

  const statusText = document.getElementById("status-text");

  // Speicherzustand (Schritt 06: "dirty"/"saving"/"saved"/"error" statt nur
  // ok/nicht-ok) haengt vom Kursinhalt UND vom Speicherstatus ab, die sich
  // unabhaengig voneinander aendern koennen (z.B. wird "saving" -> "saved"
  // erst durch den abgeschlossenen, verzoegerten Schreibvorgang ausgeloest,
  // ohne dass sich der Kursinhalt in diesem Moment aendert) - daher zwei
  // Abonnements, die beide denselben Renderer aufrufen.
  function renderStatus() {
    const course = State.getCourse();
    if (!course) {
      statusText.textContent = t('app.status_no_course');
      statusText.classList.remove("status-text--error");
      hideSaveWarning();
      renderTabConflict(false);
      return;
    }
    const n    = course.chapters?.length ?? 0;
    const save = State.getSaveState();

    const TEXT_BY_STATUS = {
      saved:  () => t('app.status_chapters', { n, time: formatTime(save.lastSavedAt) }),
      dirty:  () => t('app.status_dirty',  { n }),
      saving: () => t('app.status_saving', { n }),
      error:  () => t('app.status_unsaved', { n }),
    };
    statusText.textContent = (TEXT_BY_STATUS[save.status] || TEXT_BY_STATUS.saved)();
    statusText.classList.toggle("status-text--error", save.status === "error");

    if (save.status === "error") showSaveWarning(save);
    else hideSaveWarning();

    renderTabConflict(save.conflict === true);
  }

  State.subscribe(renderStatus);
  State.subscribeSaveState(renderStatus);
}

function formatTime(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

/** Bytes lesbar machen – unter 1 MB in KB, sonst in MB. */
function formatBytes(bytes) {
  if (!bytes) return "0 KB";
  if (bytes < 1048576) return Math.round(bytes / 1024) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}

// ── Warnung bei fehlgeschlagener Speicherung ───────────────────────
// Autosave kann scheitern (voller localStorage, privater Modus). Ohne
// sichtbaren Hinweis merkt man das erst, wenn beim Neuladen alles weg ist.

function showSaveWarning(save) {
  let el = document.getElementById("save-warning");
  if (!el) {
    el = document.createElement("div");
    el.id = "save-warning";
    el.className = "save-warning";
    el.setAttribute("role", "alert");
    el.innerHTML = `
      <div class="save-warning-text">
        <strong class="save-warning-title"></strong>
        <span class="save-warning-body"></span>
      </div>
      <button class="btn btn-primary save-warning-btn"></button>
    `;
    el.querySelector(".save-warning-btn").addEventListener("click", saveProject);
    document.body.appendChild(el);
  }

  el.querySelector(".save-warning-title").textContent = t('app.save_failed_title');
  el.querySelector(".save-warning-body").textContent = save.quotaExceeded
    ? t('app.save_failed_quota', { size: formatBytes(save.bytes) })
    : t('app.save_failed_generic');
  el.querySelector(".save-warning-btn").textContent = t('app.save_failed_action');
  el.hidden = false;
}

function hideSaveWarning() {
  const el = document.getElementById("save-warning");
  if (el) el.hidden = true;
}

// ── Tab-Konflikt-Hinweis (Schritt 06) ───────────────────────────────
// Zwei offene Tabs mit demselben Projekt wuerden sich sonst ohne Hinweis
// gegenseitig ueberschreiben (siehe core/state.js, BroadcastChannel-Teil).
// Es wird nichts automatisch zusammengefuehrt - nur sichtbar gemacht, damit
// der Mensch entscheidet (neu laden empfohlen).
function renderTabConflict(show) {
  let el = document.getElementById("tab-conflict-warning");
  if (!show) { if (el) el.hidden = true; return; }

  if (!el) {
    el = document.createElement("div");
    el.id = "tab-conflict-warning";
    el.className = "save-warning";
    el.setAttribute("role", "alert");
    el.innerHTML = `
      <div class="save-warning-text">
        <strong class="save-warning-title">${escapeHTML(t('app.tab_conflict_text'))}</strong>
      </div>
      <button class="btn tab-conflict-dismiss">${escapeHTML(t('app.tab_conflict_dismiss'))}</button>
      <button class="btn btn-primary save-warning-btn">${escapeHTML(t('app.tab_conflict_reload'))}</button>
    `;
    el.querySelector(".save-warning-btn").addEventListener("click", () => location.reload());
    el.querySelector(".tab-conflict-dismiss").addEventListener("click", () => {
      State.dismissConflict();
    });
    document.body.appendChild(el);
  }
  el.hidden = false;
}

// ── App-Start ──────────────────────────────────────────────────────
// ── Undo / Redo (Ctrl+Z / Ctrl+Y) ─────────────────────────────────
function initUndoRedo() {
  document.addEventListener("keydown", e => {
    if (e.target.isContentEditable) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key === "z" && !e.shiftKey) {
      e.preventDefault();
      const ok = State.undo();
      if (ok) showUndoToast(t('app.undo'));
    } else if (ctrl && (e.key === "y" || (e.key === "z" && e.shiftKey))) {
      e.preventDefault();
      const ok = State.redo();
      if (ok) showUndoToast(t('app.redo'));
    }
  });
}

let toastTimer = null;
function showUndoToast(label) {
  let toast = document.getElementById("undo-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "undo-toast";
    toast.className = "undo-toast";
    document.body.appendChild(toast);
  }
  toast.textContent = label;
  toast.classList.add("undo-toast--visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("undo-toast--visible"), 1400);
}

// ── Drag & Drop (global) ───────────────────────────────────────────
function initDragDrop() {
  const overlay = document.createElement("div");
  overlay.id = "drop-overlay";
  overlay.className = "drop-overlay";
  overlay.innerHTML = `
    <div class="drop-overlay__box">
      <div class="drop-overlay__icon">↓</div>
      <div class="drop-overlay__text" id="drop-overlay-text">${t('app.drop_hint')}</div>
    </div>`;
  document.body.appendChild(overlay);

  let dragCounter = 0;

  document.addEventListener("dragenter", e => {
    const file = e.dataTransfer?.items?.[0];
    if (!file) return;
    dragCounter++;
    const name = (e.dataTransfer.items[0]?.type || "").toLowerCase();
    const isSbcourse = [...(e.dataTransfer.items || [])].some(
      item => item.kind === "file"
    );
    if (!isSbcourse) return;
    overlay.classList.add("drop-overlay--active");
  });

  document.addEventListener("dragleave", e => {
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      overlay.classList.remove("drop-overlay--active");
    }
  });

  document.addEventListener("dragover", e => e.preventDefault());

  document.addEventListener("drop", async e => {
    e.preventDefault();
    dragCounter = 0;
    overlay.classList.remove("drop-overlay--active");

    const file = e.dataTransfer?.files?.[0];
    if (!file) return;

    if (file.name.endsWith(".sbcourse")) {
      await loadProjectFromFile(file);
    } else if (file.name.endsWith(".zip")) {
      await importZipFile(file);
    }
  });
}

async function initApp() {
  console.log(`${APP.name} v${APP.version} startet`);

  // Icon-Bibliothek zuerst laden: initTopbar()/initEditor()/initTabs()
  // rufen window.lucide.createIcons() auf und erwarten sie bereits vorhanden.
  // Kommt lokal aus vendor/ (siehe vendor-loader.js) - kein CDN, kein Timing-
  // Risiko mehr wie bei der bisherigen synchronen <script>-Einbindung.
  try {
    await loadLucide();
  } catch (e) {
    console.warn("Icon-Bibliothek (Lucide) konnte nicht geladen werden – Icons bleiben leer.", e);
  }

  // DOMPurify ist Voraussetzung für sicheres Rendern (F01). Anders als bei
  // Lucide gibt es hier keinen tolerierbaren Teilausfall: ohne Sanitizer
  // dürfen keine Kursinhalte gerendert werden - das würde die behobene
  // XSS-Lücke wieder öffnen. content/sanitize.js wirft beim ersten Aufruf
  // ohnehin einen Fehler ohne setDOMPurify(), das hier ist der bewusste,
  // früh sichtbare Abbruch statt eines kryptischen Folgefehlers.
  try {
    setDOMPurify(await loadDOMPurify());
  } catch (e) {
    console.error("Sicherheits-Bibliothek (DOMPurify) konnte nicht geladen werden.", e);
    showFatalError(t('app.fatal_sanitizer_missing'));
    return;
  }

  // Reihenfolge wichtig: Erst UI aufbauen, dann State laden
  initLayoutSettings();
  initTopbar();
  initSidebar(document.getElementById("sidebar"));
  initEditor(document.getElementById("editor"));

  // Rechtes Panel als drei Reiter (Schritt 09, Prüfkriterium: rechte Seite
  // in Einfügen/Eigenschaften/Gestaltung gegliedert). Eigenschaften zeigt
  // vorerst die Kursseiten-Felder - Schritt 10 ergänzt kontextbezogene
  // Block-Eigenschaften im selben Reiter, sobald es eine Blockauswahl gibt.
  initTabs(document.getElementById("panel"), [
    { id: "insert",     label: t('panel.tabs.insert'),     icon: "plus",               render: initInsertPalette },
    { id: "properties", label: t('panel.tabs.properties'), icon: "sliders-horizontal", render: initPageSettings },
    { id: "design",     label: t('panel.tabs.design'),     icon: "palette",            render: initGestaltungPanel },
  ], { storageKey: "panelActiveTab" });

  initStatusbar();
  initLayout();

  initUndoRedo();
  initFormatToolbar();
  initDragDrop();

  // Gespeicherten Kurs laden. loadFromStorage() unterscheidet "kein Projekt",
  // "geladen/migriert" und "unbekannte Version/beschädigt" (F04) - nur im
  // ersten Fall darf automatisch ein leerer Kurs entstehen.
  const loaded = await State.loadFromStorage();
  switch (loaded.status) {
    case "empty":
      console.log("Kein gespeicherter Kurs gefunden – Projektstart-Dialog");
      showProjectStartDialog();
      break;
    case "ok":
    case "migrated":
      console.log("Gespeicherten Kurs geladen:", loaded.course.title);
      if (loaded.status === "migrated") {
        console.log(`Kurs von Schema-Version ${loaded.migratedFrom} auf ${APP.schemaVersion} migriert.`);
      }
      break;
    case "unknown-version":
    case "corrupted":
      showRecoveryView(loaded);
      break;
  }
}

initApp();
