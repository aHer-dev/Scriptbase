/**
 * core/state.js – Single Source of Truth
 * =========================================
 * DAS HERZSTÜCK der App. Hier lebt der aktuelle Kurs.
 *
 * Andere Module:
 * - LESEN: getCourse() oder subscribe(fn)
 * - SCHREIBEN: update(course => course.title = 'X') für strukturelle
 *   Änderungen (Block/Kapitel hinzufügen/entfernen/verschieben) - löst einen
 *   vollen Editor-Rebuild aus. updateBlockQuiet(...) für laufende
 *   Texteingabe (Schritt 06) - siehe dort für die Begründung.
 * - NIE direkt mutieren ohne update()/updateBlockQuiet() aufzurufen, sonst
 *   keine UI-Updates / kein Save.
 *
 * Auto-Persistenz: Änderungen werden verzögert (debounced) asynchron in
 * IndexedDB gespeichert (storage/projects.js, Schritt 05 - vorher
 * localStorage, siehe Bugfund F02). update()/updateBlockQuiet() selbst
 * bleiben bewusst synchron (viele Aufrufer erwarten Fire-and-Forget).
 * Schema-Versionierung: gespeicherte Daten haben eine schemaVersion.
 *
 * Abhängigkeiten: config.js, core/schema.js, core/migrations.js,
 *                 storage/projects.js, storage/assets.js
 */

import { APP } from '../config.js';
import { validateCourse } from './schema.js';
import { migrate, isKnownVersion } from './migrations.js';
import * as Projects from '../storage/projects.js';
import { convertCourseDataUrisToAssets } from '../storage/assets.js';

// ── Interner State ──────────────────────────────────────────────
let course = null;
const listeners = new Set();
let activeChapterId = null;       // welches Kapitel ist gerade im Editor offen?

let mode = localStorage.getItem('mode') || 'light';
const modeListeners = new Set();

// ── Undo / Redo ─────────────────────────────────────────────────
const MAX_HISTORY = 50;
const undoStack = [];  // JSON-Snapshots vor jeder Änderungsgruppe
const redoStack = [];  // JSON-Snapshots nach undo()

// Undo-Gruppen (Schritt 06, Bugfund F12-Umfeld): aufeinanderfolgende
// Änderungen mit demselben Gruppenschlüssel (z.B. "text:<blockId>:<feld>")
// teilen sich EINEN Undo-Schritt, solange die Gruppe nicht wechselt oder
// GROUP_TIMEOUT_MS lang nichts mehr passiert. Ohne das würde jeder
// Tastendruck einen eigenen Undo-Schritt erzeugen.
const GROUP_TIMEOUT_MS = 800;
let currentGroup = null;
let groupTimer = null;

function pushHistorySnapshot() {
  undoStack.push(JSON.stringify({ course, activeChapterId }));
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
}

/** Beginnt bei Bedarf eine neue Undo-Gruppe. groupKey === null → immer neuer Schritt. */
function beginGroup(groupKey) {
  clearTimeout(groupTimer);
  if (groupKey === null || groupKey !== currentGroup) {
    pushHistorySnapshot();
  }
  currentGroup = groupKey;
  if (groupKey !== null) {
    groupTimer = setTimeout(() => { currentGroup = null; }, GROUP_TIMEOUT_MS);
  }
}

/** Schließt die aktuelle Undo-Gruppe ab (z.B. bei blur) - der nächste Patch beginnt neu. */
export function endHistoryGroup() {
  clearTimeout(groupTimer);
  currentGroup = null;
}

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
 *
 * Bugfund: dies war bisher der einzige Schreibpfad ohne jede Struktur-
 * pruefung - validateCourse() lief nur in core/project-io.js#loadProjectFromFile()
 * und beim Start in loadFromStorage(), nicht hier. Alle aktuellen Aufrufer
 * (Importer, project-io.js, App-Start) uebergeben bereits validierte/selbst
 * konstruierte Kurse, diese Pruefung aendert fuer sie nichts - sie ist ein
 * zentraler Schutzwall gegen kuenftige Aufrufer oder Mutator-Bugs, die sonst
 * ein kaputtes Kursobjekt ungebremst bis nach IndexedDB durchreichen wuerden
 * (validateCourse() beim naechsten Start kaeme dafuer zu spaet - der zuvor
 * gute Stand waere dann schon ueberschrieben).
 * @param {object|null} newCourse - null = "kein Kurs geladen"
 */
export function setCourse(newCourse) {
  if (newCourse != null) {
    const { valid, errors } = validateCourse(newCourse);
    if (!valid) {
      console.error('State.setCourse(): ungueltiges Kursobjekt abgelehnt, bestehender Kurs bleibt erhalten.', errors);
      return;
    }
  }
  undoStack.length = 0;
  redoStack.length = 0;
  currentGroup = null;
  course = newCourse;
  if (newCourse && newCourse.chapters?.length > 0) {
    activeChapterId = newCourse.chapters[0].id;
  } else {
    activeChapterId = null;
  }
  markDirty();
  emit();
  schedulePersist();
}

/**
 * Mutiert den Kurs strukturell (Block/Kapitel hinzufügen, entfernen,
 * verschieben, Kurstitel, Theme, ...). Löst einen vollen Editor-Rebuild aus
 * (emit()) - für laufende Texteingabe stattdessen updateBlockQuiet() nutzen,
 * sonst springt der Cursor bei jedem Tastendruck (Bugfund F12).
 *
 * Beispiel:
 *   update(c => c.title = 'Neuer Titel');
 *   update(c => c.chapters.push(newChapter));
 *
 * @param {(course: object) => void} mutator
 * @param {{historyGroup?: string|null}} [opts]
 */
export function update(mutator, { historyGroup = null } = {}) {
  if (!course) {
    console.warn('update() aufgerufen aber kein Kurs geladen');
    return;
  }
  beginGroup(historyGroup);
  mutator(course);
  course.updatedAt = new Date().toISOString();
  markDirty();
  emit();
  schedulePersist();
}

/**
 * Wie update(), aber OHNE die allgemeinen Content-Abonnenten zu
 * benachrichtigen (kein emit(), also kein Editor-Rebuild) - für laufende
 * Texteingabe, deren DOM bereits korrekt ist: das Feld, in das gerade
 * getippt wird, zeigt den neuen Text schon (contenteditable), ein Rebuild
 * würde nur den Cursor verlieren, ohne dass sich am Bildschirminhalt etwas
 * ändern müsste (Bugfund F12). Trotzdem sofort im Kursmodell übernommen -
 * State.getCourse() ist dadurch jederzeit aktuell (behebt F03: "Text kann
 * trotz Speicheranzeige noch ungesichert sein"), inklusive verzögertem
 * Persistieren und gruppiertem Undo.
 *
 * Der Aufrufer sollte beim Verlassen des Feldes (blur) endHistoryGroup()
 * aufrufen und optional ein abschließendes update() mit gleichem
 * historyGroup senden, damit Sidebar/Statusleiste/etc. den finalen Wert
 * mitbekommen (siehe editor/blocks.js#onBlurSave).
 *
 * @param {string} chapterId
 * @param {string} blockId
 * @param {object} patch
 * @param {{historyGroup?: string|null}} [opts]
 * @returns {boolean} true wenn Kapitel/Block gefunden und gepatcht wurden
 */
export function updateBlockQuiet(chapterId, blockId, patch, { historyGroup = null } = {}) {
  if (!course) return false;
  const chapter = course.chapters.find(c => c.id === chapterId);
  const block = chapter?.blocks.find(b => b.id === blockId);
  if (!chapter || !block) return false;

  beginGroup(historyGroup);
  Object.assign(block, patch);
  chapter.updatedAt = new Date().toISOString();
  course.updatedAt = new Date().toISOString();
  markDirty();
  schedulePersist();
  return true;
}

export function undo() {
  if (undoStack.length === 0) return false;
  currentGroup = null;
  redoStack.push(JSON.stringify({ course, activeChapterId }));
  const snap = JSON.parse(undoStack.pop());
  course = snap.course;
  activeChapterId = snap.activeChapterId;
  markDirty();
  emit();
  schedulePersist();
  return true;
}

export function redo() {
  if (redoStack.length === 0) return false;
  currentGroup = null;
  undoStack.push(JSON.stringify({ course, activeChapterId }));
  const snap = JSON.parse(redoStack.pop());
  course = snap.course;
  activeChapterId = snap.activeChapterId;
  markDirty();
  emit();
  schedulePersist();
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
  emit();
  schedulePersist();
}

/**
 * Setzt den State zurück (kein Kurs geladen) und löscht das gespeicherte
 * Dokument (IndexedDB + einen eventuell noch vorhandenen Legacy-Eintrag).
 * Async, weil das Löschen in IndexedDB async ist - aktuell nur von Tests
 * genutzt (kein Produktivpfad ruft reset() auf).
 * @returns {Promise<void>}
 */
export async function reset() {
  course = null;
  activeChapterId = null;
  currentGroup = null;
  try { await Projects.deleteDocument(); } catch (e) { /* ignore */ }
  Projects.clearLegacyLocalStorageDocument();
  revision = savedRevision = 0;
  // setSaveState() behaelt "conflict" ueber normale Statuswechsel hinweg
  // absichtlich bei (ein erfolgreicher Save waehrend eines Konflikts soll
  // die Warnung nicht STILL wegwischen, siehe dortiger Kommentar) - ein
  // vollstaendiger reset() ist aber ein echter Neuanfang, in dem ein
  // Konflikt mit einem "anderen Tab" begrifflich nicht mehr existiert.
  // Ohne dieses Zuruecksetzen blieb ein zuvor gesetztes conflict=true
  // faelschlich ueber reset() hinweg bestehen (aufgefallen an genau
  // diesem Test-Isolationsfall, siehe tests/state-tab-conflict.test.js).
  saveState = { ...saveState, conflict: false };
  baselineOutdated = false;
  setSaveState('saved', null, 0);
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
 * Abonniert State-Änderungen (Editor-relevant: strukturelle Änderungen und
 * das Laden/Wechseln eines Kurses). Feuert NICHT bei jedem Tastendruck
 * während laufender Texteingabe - siehe updateBlockQuiet().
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

// ── Speicherzustand (Schritt 06) ─────────────────────────────────
// status: 'saved' | 'dirty' | 'saving' | 'error'.
// revision zählt jede Änderung (auch stille); savedRevision hält fest,
// WELCHE revision zuletzt tatsächlich geschrieben wurde. "saved" gilt nur,
// wenn beide übereinstimmen - sonst kam während eines laufenden
// Schreibvorgangs schon die nächste Änderung, und eine simple
// Erfolgsmeldung des alten Schreibvorgangs wäre veraltet/falsch.
let revision = 0;
let savedRevision = 0;
let saveState = {
  status: 'saved', revision: 0, savedRevision: 0,
  lastSavedAt: null, error: null, quotaExceeded: false, bytes: 0, conflict: false,
};
const saveStateListeners = new Set();

/** Abonniert NUR Änderungen des Speicherstatus (nicht des Kursinhalts). */
export function subscribeSaveState(fn) {
  saveStateListeners.add(fn);
  fn(getSaveState());
  return () => saveStateListeners.delete(fn);
}

function emitSaveState() {
  const snap = getSaveState();
  saveStateListeners.forEach(fn => { try { fn(snap); } catch (e) { console.error('SaveState-Subscriber-Fehler:', e); } });
}

function markDirty() {
  revision++;
  if (saveState.status !== 'dirty') { saveState = { ...saveState, status: 'dirty' }; emitSaveState(); }
}

function setSaveState(status, error, size) {
  saveState = {
    status,
    revision,
    savedRevision: status === 'saved' ? savedRevision : saveState.savedRevision,
    lastSavedAt: status === 'saved' ? new Date().toISOString() : saveState.lastSavedAt,
    error:       status === 'error' ? error : null,
    quotaExceeded: status === 'error' && isQuotaError(error),
    bytes:       size,
    conflict:    saveState.conflict,
  };
  emitSaveState();
}

/** IndexedDB/localStorage melden volle Quota je nach Browser unterschiedlich. */
function isQuotaError(e) {
  if (!e) return false;
  return e.name === 'QuotaExceededError'
    || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || e.code === 22
    || e.code === 1014;
}

/**
 * Zustand der letzten Speicherung.
 * @returns {{status: 'saved'|'dirty'|'saving'|'error', revision: number,
 *            savedRevision: number, lastSavedAt: string|null, error: Error|null,
 *            quotaExceeded: boolean, bytes: number, conflict: boolean,
 *            ok: boolean}} ok ist eine abwärtskompatible Ableitung (status !== 'error')
 */
export function getSaveState() {
  return { ...saveState, ok: saveState.status !== 'error' };
}

// ── Persistenz ──────────────────────────────────────────────────

// Debounced: mehrere Änderungen kurz hintereinander (laufende Texteingabe)
// lösen nur EINEN Schreibvorgang aus, sobald DEBOUNCE_MS lang nichts mehr
// passiert ist ("IndexedDB-Speicherung kurz verzögert auslösen", Schritt 06).
// persistChain serialisiert die tatsächlichen Schreibvorgänge, damit zwei
// (z.B. durch flushPersist() erzwungene) Writes sich nicht überholen.
const DEBOUNCE_MS = 400;
let debounceTimer = null;
let persistChain = Promise.resolve();

function schedulePersist() {
  if (!APP.autosave || !course) return;
  // Bugfund: ein erkannter Tab-Konflikt (siehe Abschnitt weiter unten) loeste
  // bisher nur eine Warnung aus, blockierte aber keinen einzigen weiteren
  // Schreibvorgang - der Autosave dieses Tabs ueberschrieb den frischeren
  // Stand des anderen Tabs beim naechsten Debounce-Zyklus weiterhin
  // kommentarlos, ob der Mensch die Warnung nun sah oder nicht. Es gibt nur
  // EINEN Dokument-Slot ohne Versionshistorie - ein Ueberschreiben waere
  // unwiederbringlich. runPersist() (siehe dort) ist jetzt der eine
  // Durchlass-Punkt, der das tatsaechlich durchsetzt.
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runPersist, DEBOUNCE_MS);
}

function runPersist() {
  if (!course) return;
  // Bugfund (Nachtrag): der Konflikt wurde bisher NUR erkannt, wenn dieser Tab
  // im Moment der Fremdspeicherung bereits eigene Aenderungen hatte. Ein zu
  // dem Zeitpunkt sauberer Tab merkte nichts - sein Stand war ab da veraltet,
  // und die erste spaetere Aenderung (oder ein flushPersist() vor Export/
  // Vorschau) haette den frischeren Stand des anderen Tabs still ueberschrieben.
  // Deshalb hier, am einzigen Durchlass-Punkt, nachtraeglich eskalieren.
  if (baselineOutdated && !saveState.conflict) {
    saveState = { ...saveState, conflict: true };
    emitSaveState();
  }
  if (saveState.conflict) return persistChain; // siehe Bugfund-Kommentar in schedulePersist()
  const snapshot = { schemaVersion: APP.schemaVersion, activeChapterId, course, atRevision: revision };
  persistChain = persistChain.then(() => persist(snapshot));
  return persistChain;
}

/**
 * Erzwingt sofortiges Schreiben (ohne auf den Debounce zu warten) und
 * wartet, bis alle bisher angestoßenen Speicherungen abgeschlossen sind.
 * Für Aufrufer, die synchron mit einem gesicherten Stand weiterarbeiten
 * müssen: vor Export, Projektwechsel und Vorschau ausstehende Eingaben
 * ausdrücklich übernehmen (Schritt 06); auch von Tests genutzt.
 * @returns {Promise<void>}
 */
export function flushPersist() {
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; runPersist(); }
  return persistChain;
}

/**
 * Schreibt einen Dokument-Snapshot nach IndexedDB und hält fest, ob das
 * geklappt hat.
 *
 * Wichtig: Der einzige verlässliche Weg, "gespeichert" festzustellen, ist
 * getSaveState() - course.updatedAt sagt nur, wann zuletzt geändert wurde.
 * Wer daraus "gespeichert" ableitet, behauptet bei vollem Speicher etwas
 * Falsches.
 */
async function persist(snapshot) {
  setSaveState('saving', null, saveState.bytes);

  let estimatedBytes = 0;
  try {
    estimatedBytes = JSON.stringify(snapshot.course).length;
  } catch (e) {
    setSaveState('error', e, 0);
    return;
  }

  try {
    await Projects.saveDocument(snapshot);
    savedRevision = snapshot.atRevision;
    // Während des Schreibens kann schon die nächste Änderung passiert sein
    // (revision > savedRevision) - dann bleibt der Status "dirty", nicht
    // "saved": eine ältere Erfolgsmeldung darf eine neuere Änderung nicht überdecken.
    setSaveState(revision === savedRevision ? 'saved' : 'dirty', null, estimatedBytes);
    broadcastSaved(snapshot.atRevision);
  } catch (e) {
    console.error('Speichern fehlgeschlagen:', e);
    setSaveState('error', e, estimatedBytes);
  }
}

// ── Tab-übergreifende Konflikterkennung (Schritt 06) ─────────────────
// Zwei offene Tabs mit demselben Projekt würden sich sonst ohne jeden
// Hinweis gegenseitig überschreiben - der zuletzt speichernde Tab gewinnt
// still. BroadcastChannel meldet jeden erfolgreichen Save an andere Tabs;
// hat der eigene Tab zu diesem Zeitpunkt selbst schon Änderungen (dirty),
// ist das ein echter Konflikt, den nur der Mensch auflösen kann - es wird
// NICHTS automatisch zusammengeführt oder überschrieben, nur sichtbar gemacht.
const TAB_ID = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
// true, sobald ein anderer Tab gespeichert hat, waehrend dieser Tab selbst
// nichts Ungesichertes hatte - siehe onmessage und runPersist().
let baselineOutdated = false;
let syncChannel = null;
try {
  if ('BroadcastChannel' in globalThis) {
    syncChannel = new BroadcastChannel('scriptbase-sync');
    // Nur unter Node relevant (z.B. Tests via node:test): ein offener
    // BroadcastChannel haelt den Prozess sonst dauerhaft am Leben, weil
    // Node ihn wie einen aktiven Handle zaehlt. Echte Browser kennen dieses
    // Konzept nicht - unref() existiert dort schlicht nicht (daher `?.`).
    syncChannel.unref?.();
    syncChannel.onmessage = e => {
      if (e.data?.tabId === TAB_ID) return; // eigene Nachricht
      if (e.data?.type === 'saved' && course) {
        const hasLocalChanges = revision !== savedRevision;
        if (hasLocalChanges && !saveState.conflict) {
          saveState = { ...saveState, conflict: true };
          emitSaveState();
        } else if (!hasLocalChanges) {
          // Noch kein Konflikt (hier gibt es nichts, was verloren gehen
          // koennte), aber der eigene Stand ist ab jetzt aelter als der
          // gespeicherte. runPersist() macht daraus einen sichtbaren Konflikt,
          // sobald dieser Tab tatsaechlich schreiben wuerde.
          baselineOutdated = true;
        }
      }
    };
  }
} catch (e) { /* BroadcastChannel optional - ohne bleibt nur die Einzeltab-Sicht */ }

function broadcastSaved(atRevision) {
  try { syncChannel?.postMessage({ type: 'saved', tabId: TAB_ID, revision: atRevision }); }
  catch (e) { /* ignore */ }
}

/**
 * Blendet den Tab-Konflikt-Hinweis aus - eine bewusste, informierte
 * Entscheidung des Menschen, in DIESEM Tab weiterzuarbeiten (die Alternative
 * "Neu laden" bleibt in der Oberflaeche daneben verfuegbar). Da runPersist()
 * waehrend eines aktiven Konflikts keine Schreibvorgaenge mehr ausfuehrt
 * (siehe Bugfund-Kommentar dort), stoesst das Ausblenden - anders als vorher,
 * wo ohnehin nie blockiert wurde - hier ausdruecklich einen neuen
 * Speicherversuch an, falls es inzwischen ungesicherte Aenderungen gibt.
 * Ohne das bliebe der Tab nach einem Dismiss sonst STILL fuer den Rest der
 * Sitzung ungesichert, ohne dass irgendetwas in der Oberflaeche das anzeigt.
 */
export function dismissConflict() {
  if (!saveState.conflict) return;
  saveState = { ...saveState, conflict: false };
  baselineOutdated = false; // sonst wuerde runPersist() den Konflikt sofort neu setzen
  emitSaveState();
  // Direkt runPersist() statt schedulePersist(): der Kommentar oben verspricht
  // ein SOFORTIGES Nachsichern, ein blosser Debounce (400ms) haette den Tab
  // beim unmittelbaren Schliessen/Weiternavigieren trotzdem ungesichert
  // gelassen. flushPersist() taugt hier nicht - es schreibt nur, wenn noch ein
  // Debounce-Timer laeuft, und genau der ist nach dem blockierten Versuch weg.
  if (revision !== savedRevision) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
    runPersist();
  }
}

/**
 * Lädt das gespeicherte Kursdokument (IndexedDB; einmalig auch aus einem
 * alten localStorage-Eintrag, falls IndexedDB noch leer ist - siehe
 * storage/projects.js#readLegacyLocalStorageDocument).
 *
 * Gibt IMMER ein Ergebnisobjekt zurück statt eines nackten Booleans, damit
 * "kein Projekt vorhanden" nicht mit "Projekt vorhanden, aber unbekannte
 * Version/beschädigt" verwechselt werden kann (Bugfund F04).
 *
 * @returns {Promise<
 *   {status: 'empty'} |
 *   {status: 'ok'|'migrated', course: object, migratedFrom: number|null} |
 *   {status: 'unknown-version', raw: string, schemaVersion: *} |
 *   {status: 'corrupted', raw: string, reason: string, error?: string, errors?: string[]}
 * >}
 */
export async function loadFromStorage() {
  let doc;
  try {
    doc = await Projects.loadDocument();
  } catch (e) {
    console.error('Laden aus IndexedDB fehlgeschlagen:', e);
    doc = undefined;
  }

  // Einmalige Übernahme aus dem alten localStorage-Format (vor Schritt 05).
  // Nur wenn IndexedDB wirklich nichts hat - sonst würde ein alter,
  // liegengebliebener localStorage-Eintrag immer wieder neu einziehen.
  let migratingLegacy = false;
  if (doc === undefined) {
    const legacy = Projects.readLegacyLocalStorageDocument();
    if (legacy) { doc = legacy; migratingLegacy = true; }
  }

  if (doc === undefined) return { status: 'empty' };

  const raw = () => { try { return JSON.stringify(doc); } catch { return String(doc); } };

  // Bei jedem "unknown-version"/"corrupted"-Ausgang zusätzlich einen
  // Wiederherstellungs-Snapshot sichern (eigener IndexedDB-Store, siehe
  // storage/database.js#STORES.RECOVERY) - die Rohdaten sollen nicht nur
  // einmalig über app.js#showRecoveryView downloadbar sein, sondern auch
  // dann noch abrufbar bleiben, wenn dieser eine Download-Moment verpasst
  // wurde (Tab geschlossen, Seite neu geladen, ...). Best-effort: schlägt
  // dieser zusätzliche Save fehl, wird trotzdem wie gewohnt geantwortet.
  const giveUp = async (result) => {
    try { await Projects.saveRecoverySnapshot({ savedAt: new Date().toISOString(), doc }); }
    catch (e) { console.error('Wiederherstellungs-Snapshot konnte nicht gesichert werden:', e); }
    return result;
  };

  const schemaVersion = doc?.schemaVersion;
  if (!isKnownVersion(schemaVersion)) {
    console.warn(`Schema-Version ${schemaVersion} ist unbekannt oder neuer als die App (${APP.schemaVersion}).`);
    return giveUp({ status: 'unknown-version', raw: raw(), schemaVersion });
  }

  const preCheck = validateCourse(doc.course);
  if (!preCheck.valid) {
    console.error('Gespeicherter Kurs besteht die Schema-Prüfung nicht:', preCheck.errors);
    return giveUp({ status: 'corrupted', raw: raw(), reason: 'invalid-schema', errors: preCheck.errors });
  }

  let migratedCourse, migratedFrom;
  try {
    ({ course: migratedCourse, migratedFrom } = migrate(doc.course, schemaVersion));
  } catch (e) {
    console.error('Migration fehlgeschlagen:', e);
    return giveUp({ status: 'corrupted', raw: raw(), reason: 'migration-failed', error: String(e) });
  }

  // Legacy-Dokumente (vor Schritt 05) haben Bilder noch als eingebettete
  // Data-URI statt asset:<id> - vor der Aktivierung in IndexedDB-Assets
  // umwandeln (siehe storage/assets.js).
  if (migratingLegacy) {
    try {
      migratedCourse = await convertCourseDataUrisToAssets(migratedCourse);
    } catch (e) {
      console.error('Asset-Migration fehlgeschlagen:', e);
      return giveUp({ status: 'corrupted', raw: raw(), reason: 'asset-migration-failed', error: String(e) });
    }
  }

  const postCheck = validateCourse(migratedCourse);
  if (!postCheck.valid) {
    console.error('Kurs besteht die Schema-Prüfung nach Migration nicht:', postCheck.errors);
    return giveUp({ status: 'corrupted', raw: raw(), reason: 'invalid-after-migration', errors: postCheck.errors });
  }

  course = migratedCourse;
  activeChapterId = doc.activeChapterId || (course?.chapters?.[0]?.id ?? null);
  revision = savedRevision = 0;
  // Frisch aus dem Speicher geladen: der eigene Stand IST der gespeicherte.
  baselineOutdated = false;
  saveState = { status: 'saved', revision: 0, savedRevision: 0, lastSavedAt: new Date().toISOString(), error: null, quotaExceeded: false, bytes: raw().length, conflict: false };
  emit();

  const wasMigrated = migratedFrom !== null || migratingLegacy;
  if (wasMigrated) {
    // Migrierten Stand jetzt in IndexedDB sichern - vor allem für die
    // Legacy-Übernahme wichtig, sonst würde bei jedem Start erneut aus
    // localStorage migriert. Alten localStorage-Eintrag erst NACH
    // erfolgreichem Schreiben entfernen ("vor Aktivierung prüfen").
    try {
      await Projects.saveDocument({ schemaVersion: APP.schemaVersion, activeChapterId, course, atRevision: 0 });
      if (migratingLegacy) Projects.clearLegacyLocalStorageDocument();
    } catch (e) {
      console.error('Konnte migrierten Kurs nicht in IndexedDB sichern:', e);
      // Kurs bleibt trotzdem im Speicher geladen; der alte localStorage-
      // Eintrag bleibt als Fallback für den nächsten Start erhalten.
    }
  }

  return { status: wasMigrated ? 'migrated' : 'ok', course, migratedFrom };
}
