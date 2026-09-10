/**
 * ui/layout.js – Ein-/ausklappbare Seitenbereiche + Drawer bei schmaler Ansicht
 * =================================================================================
 * Ab 1024px sind Kapitelliste (#sidebar) und Werkzeugbereich (#panel)
 * unabhängig voneinander einklappbar (Breite -> 0, per Klasse gesteuert,
 * siehe style.css). Darunter (Tablet/Handy) verhält sich der jeweils
 * geöffnete Bereich stattdessen wie ein Overlay-Drawer über dem Editor -
 * derselbe Umschalt-Zustand, nur andere Darstellung per Media Query.
 *
 * Zuständig für: Zustand persistieren (localStorage), Backdrop-Klick,
 * Escape schließt den offenen Drawer, Fokus wandert beim Öffnen hinein und
 * beim Schließen zurück zum auslösenden Button (wie editor/reader.js),
 * einfacher Tab-Fokusfang während ein Drawer offen ist.
 *
 * Abhängigkeiten: keine (reines DOM/CSS, kein State-Zugriff nötig)
 */

const NARROW_QUERY = "(max-width: 1023px)";
const mq = window.matchMedia(NARROW_QUERY);

let sidebarEl, panelEl, backdropEl;
let lastFocusedTrigger = null;

function isNarrow() { return mq.matches; }

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

function closeDrawers({ returnFocus = true } = {}) {
  const wasOpen = sidebarEl.classList.contains("drawer--open") || panelEl.classList.contains("drawer--open");
  sidebarEl.classList.remove("drawer--open");
  panelEl.classList.remove("drawer--open");
  backdropEl.classList.remove("layout-backdrop--visible");
  document.removeEventListener("keydown", onDrawerKeydown);
  if (wasOpen && returnFocus && lastFocusedTrigger) lastFocusedTrigger.focus();
  lastFocusedTrigger = null;
}

function onDrawerKeydown(e) {
  if (e.key === "Escape") { closeDrawers(); return; }
  if (e.key !== "Tab") return;
  const openDrawer = sidebarEl.classList.contains("drawer--open") ? sidebarEl : panelEl;
  const focusable = Array.from(openDrawer.querySelectorAll(FOCUSABLE));
  if (!focusable.length) return;
  const first = focusable[0], last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

function openDrawer(el, triggerBtn) {
  closeDrawers({ returnFocus: false });
  lastFocusedTrigger = triggerBtn ?? null;
  el.classList.add("drawer--open");
  backdropEl.classList.add("layout-backdrop--visible");
  document.addEventListener("keydown", onDrawerKeydown);
  el.querySelector(FOCUSABLE)?.focus();
}

function toggleArea(el, storageKey, triggerBtn, collapsedClass) {
  if (isNarrow()) {
    if (el.classList.contains("drawer--open")) closeDrawers();
    else openDrawer(el, triggerBtn);
  } else {
    const collapsed = el.classList.toggle(collapsedClass);
    localStorage.setItem(storageKey, collapsed ? "1" : "0");
  }
}

export function toggleSidebar(triggerBtn) {
  toggleArea(sidebarEl, "sidebarCollapsed", triggerBtn, "sidebar--collapsed");
}

export function togglePanel(triggerBtn) {
  toggleArea(panelEl, "panelCollapsed", triggerBtn, "panel--collapsed");
}

/** Muss aufgerufen werden, nachdem #sidebar und #panel ihren Inhalt haben. */
export function initLayout() {
  sidebarEl = document.getElementById("sidebar");
  panelEl   = document.getElementById("panel");

  backdropEl = document.createElement("div");
  backdropEl.className = "layout-backdrop";
  backdropEl.addEventListener("click", () => closeDrawers());
  document.getElementById("main").appendChild(backdropEl);

  // Kein eigener "Schließen"-Button im Drawer: der auslösende Topbar-Button
  // schließt beim erneuten Klick (toggleArea() oben), dazu Escape und Klick
  // auf die Backdrop - ein zusätzlicher Button kollidierte hier mit dem
  // bestehenden "+"-Button im Sidebar-Header (per Playwright-Screenshot
  // gefunden, siehe CONTEXT.md Schritt 09).
  sidebarEl.classList.toggle("sidebar--collapsed", localStorage.getItem("sidebarCollapsed") === "1");
  panelEl.classList.toggle("panel--collapsed", localStorage.getItem("panelCollapsed") === "1");

  // Zwischen schmal/breit wechseln: der Drawer-Zustand ist im breiten Modus
  // bedeutungslos (dort gilt eingeklappt/nicht-eingeklappt) - sonst bliebe
  // z.B. eine Drawer-Backdrop nach dem Verbreitern des Fensters sichtbar.
  mq.addEventListener("change", () => closeDrawers({ returnFocus: false }));
}
