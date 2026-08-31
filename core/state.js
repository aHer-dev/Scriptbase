/**
 * core/state.js – Single Source of Truth
 * =========================================
 * DAS HERZSTÜCK der App. Hier lebt der aktuelle Kurs.
 *
 * Andere Module:
 * - LESEN: getCourse() oder subscribe(fn)
 * - SCHREIBEN: update(course => course.title = 'X')
 * - NIE direkt mutieren ohne update() aufzurufen, sonst keine UI-Updates / kein Save
 *
 * Auto-Persistenz: Bei jedem update() wird in localStorage gespeichert.
 * Schema-Versionierung: gespeicherte Daten haben eine schemaVersion.
 *
 * Abhängigkeiten: config.js
 */

import { APP } from '../config.js';

// ── Interner State ──────────────────────────────────────────────
let course = null;
const listeners = new Set();
let activeChapterId = null;       // welches Kapitel ist gerade im Editor offen?

let mode = localStorage.getItem('mode') || 'light';
const modeListeners = new Set();

// Ergebnis der letzten Speicherung – siehe persist() / getSaveState()
let saveState = {
  ok: true,
  lastSavedAt: null,
  error: null,
  quotaExceeded: false,
  bytes: 0,
};

// ── Undo / Redo ─────────────────────────────────────────────────
const MAX_HISTORY = 50;
const undoStack = [];  // JSON-Snapshots vor jedem update()
const redoStack = [];  // JSON-Snapshots nach undo()

// ── Lese-Funktionen ─────────────────────────────────────────────

/**
 * Gibt den aktuellen Kurs zurück (oder null wenn keiner geladen).
 * @returns {object|null}
 */
export function getCourse() {
  return course;
}

/**
 * Gibt das aktive Kapitel-Objekt zurück (oder null).
 * @returns {object|null}
 */
export function getActiveChapter() {
  if (!course || !activeChapterId) return null;
  return course.chapters.find(ch => ch.id === activeChapterId) || null;
}

/**
 * Gibt die ID des aktiven Kapitels zurück.
 * @returns {string|null}
 */
export function getActiveChapterId() {
  return activeChapterId;
}

// ── Schreib-Funktionen ──────────────────────────────────────────

/**
 * Setzt einen komplett neuen Kurs (z.B. nach Import oder beim Laden).
 * @param {object} newCourse
 */
export function setCourse(newCourse) {
  undoStack.length = 0;
  redoStack.length = 0;
  course = newCourse;
  if (newCourse && newCourse.chapters?.length > 0) {
    activeChapterId = newCourse.chapters[0].id;
  } else {
    activeChapterId = null;
  }
  persist();
  emit();
}

/**
 * Mutiert den Kurs. Die mutator-Funktion bekommt das course-Objekt
 * und darf es direkt verändern.
 *
 * Beispiel:
 *   update(c => c.title = 'Neuer Titel');
 *   update(c => c.chapters.push(newChapter));
 *
 * @param {(course: object) => void} mutator
 */
export function update(mutator) {
  if (!course) {
    console.warn('update() aufgerufen aber kein Kurs geladen');
    return;
  }
  undoStack.push(JSON.stringify({ course, activeChapterId }));
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
  mutator(course);
  course.updatedAt = new Date().toISOString();
  persist();
  emit();
}

export function undo() {
  if (undoStack.length === 0) return false;
  redoStack.push(JSON.stringify({ course, activeChapterId }));
  const snap = JSON.parse(undoStack.pop());
  course = snap.course;
  activeChapterId = snap.activeChapterId;
  persist();
  emit();
  return true;
}

export function redo() {
  if (redoStack.length === 0) return false;
  undoStack.push(JSON.stringify({ course, activeChapterId }));
  const snap = JSON.parse(redoStack.pop());
  course = snap.course;
  activeChapterId = snap.activeChapterId;
  persist();
  emit();
  return true;
}

export function canUndo() { return undoStack.length > 0; }
export function canRedo() { return redoStack.length > 0; }

/**
 * Setzt das aktive Kapitel.
 * @param {string|null} chapterId
 */
export function setActiveChapter(chapterId) {
  activeChapterId = chapterId;
  persist();
  emit();
}

/**
 * Setzt den State zurück (kein Kurs geladen).
 */
export function reset() {
  course = null;
  activeChapterId = null;
  try { localStorage.removeItem(APP.storageKey); } catch (e) { /* ignore */ }
  setSaveState(true, null, 0);
  emit();
}

// ── Mode (dark / light) ─────────────────────────────────────────

export function getMode() {
  return mode;
}

export function setMode(newMode) {
  mode = newMode;
  try { localStorage.setItem('mode', newMode); } catch (e) { /* ignore */ }
  modeListeners.forEach(fn => { try { fn(mode); } catch (e) { console.error('Mode-Subscriber-Fehler:', e); } });
}

export function subscribeMode(fn) {
  modeListeners.add(fn);
  fn(mode);
  return () => modeListeners.delete(fn);
}

// ── Pub/Sub ─────────────────────────────────────────────────────

/**
 * Abonniert State-Änderungen.
 * @param {(course: object|null) => void} fn
 * @returns {() => void} unsubscribe-Funktion
 */
export function subscribe(fn) {
  listeners.add(fn);
  // Sofort einmal mit aktuellem State aufrufen
  fn(course);
  return () => listeners.delete(fn);
}

function emit() {
  listeners.forEach(fn => {
    try { fn(course); }
    catch (e) { console.error('Subscriber-Fehler:', e); }
  });
}

// ── Persistenz ──────────────────────────────────────────────────

/**
 * Schreibt den Kurs nach localStorage und hält fest, ob das geklappt hat.
 *
 * Wichtig: Der Rückgabewert und saveState sind die EINZIGE verlässliche
 * Auskunft darüber, ob gespeichert wurde. course.updatedAt sagt nur, wann
 * zuletzt geändert wurde – wer daraus "gespeichert" ableitet, behauptet
 * bei vollem Speicher etwas Falsches.
 *
 * @returns {boolean} true wenn geschrieben wurde
 */
function persist() {
  if (!APP.autosave) return false;
  if (!course) return false;

  let payload;
  try {
    payload = JSON.stringify({
      schemaVersion: APP.schemaVersion,
      activeChapterId,
      course,
    });
  } catch (e) {
    setSaveState(false, e, 0);
    console.error('Kurs konnte nicht serialisiert werden:', e);
    return false;
  }

  try {
    localStorage.setItem(APP.storageKey, payload);
    setSaveState(true, null, payload.length);
    return true;
  } catch (e) {
    setSaveState(false, e, payload.length);
    console.error('Speichern fehlgeschlagen:', e);
    return false;
  }
}

function setSaveState(ok, error, size) {
  saveState = {
    ok,
    lastSavedAt: ok ? new Date().toISOString() : saveState.lastSavedAt,
    error:       ok ? null : error,
    quotaExceeded: !ok && isQuotaError(error),
    bytes:       size,
  };
}

/** localStorage meldet volle Quota je nach Browser unterschiedlich. */
function isQuotaError(e) {
  if (!e) return false;
  return e.name === 'QuotaExceededError'
    || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || e.code === 22
    || e.code === 1014;
}

/**
 * Zustand der letzten Speicherung.
 * @returns {{ok: boolean, lastSavedAt: string|null, error: Error|null,
 *            quotaExceeded: boolean, bytes: number}}
 */
export function getSaveState() {
  return { ...saveState };
}

/**
 * Lädt einen gespeicherten Kurs aus localStorage.
 * @returns {boolean} true wenn erfolgreich geladen
 */
export function loadFromStorage() {
  try {
    const raw = localStorage.getItem(APP.storageKey);
    if (!raw) return false;

    const parsed = JSON.parse(raw);

    if (parsed.schemaVersion !== APP.schemaVersion) {
      console.warn(
        `Schema-Version ${parsed.schemaVersion} passt nicht zur App-Version ${APP.schemaVersion}.`,
        'Migration nötig – aktuell wird der gespeicherte Kurs ignoriert.'
      );
      return false;
    }

    course = parsed.course;
    activeChapterId = parsed.activeChapterId || (course?.chapters?.[0]?.id ?? null);
    emit();
    return true;
  } catch (e) {
    console.error('Laden aus localStorage fehlgeschlagen:', e);
    return false;
  }
}
