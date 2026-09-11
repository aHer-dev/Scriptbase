/**
 * tests/state-tab-conflict.test.js – Bugfund: Tab-Konflikt blockierte kein
 * Ueberschreiben (gefunden bei der kritischen Gesamtpruefung)
 * ============================================================================
 * core/state.js erkennt ueber BroadcastChannel korrekt, wenn ein anderer Tab
 * fuer dasselbe Projekt bereits gespeichert hat, waehrend dieser Tab selbst
 * noch ungesicherte Aenderungen hat (saveState.conflict = true) - das loeste
 * bisher aber nur eine dismissable Warnung in der Oberflaeche aus. KEIN Code
 * verhinderte, dass der Autosave dieses Tabs beim naechsten Debounce-Zyklus
 * trotzdem weiterlief und den frischeren Stand des anderen Tabs blind
 * ueberschrieb - es gibt nur EINEN Dokument-Slot ohne Versionshistorie, ein
 * ueberschriebener Stand waere unwiederbringlich weg.
 *
 * Node hat seit Version 18 ein natives, globales BroadcastChannel - kein
 * Shim noetig, ein zweiter Kanal mit demselben Namen simuliert hier den
 * "anderen Tab" direkt.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installGlobalStorageShims } from "./helpers/storage-shim.js";
import { resetIndexedDB } from "./helpers/indexeddb-node.js";

installGlobalStorageShims();
const State = await import("../core/state.js");
const Projects = await import("../storage/projects.js");

function sampleCourse() {
  return {
    id: "course_1", title: "Ausgangstitel",
    chapters: [{ id: "c1", title: "K1", order: 0, blocks: [{ id: "b1", type: "text", content: "" }] }],
  };
}

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

/** Simuliert einen erfolgreichen Save eines ANDEREN Tabs fuer dasselbe Projekt. */
async function announceOtherTabSaved() {
  const otherTabChannel = new BroadcastChannel("scriptbase-sync");
  otherTabChannel.unref?.();
  otherTabChannel.postMessage({ type: "saved", tabId: "anderer_tab_simuliert", revision: 0 });
  await delay(20); // BroadcastChannel liefert asynchron
  otherTabChannel.close();
}

beforeEach(async () => {
  await resetIndexedDB();
  await State.reset();
});

test("Vorbedingung: BroadcastChannel-Nachricht eines anderen Tabs setzt conflict, wenn lokal ungesichert", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist(); // eigener Stand zunaechst vollstaendig gesichert
  State.update(c => { c.title = "Lokal geaendert"; }); // jetzt lokal dirty, noch nicht gespeichert

  await announceOtherTabSaved();

  assert.strictEqual(State.getSaveState().conflict, true);
});

test("Bugfund: waehrend eines aktiven Konflikts ueberschreibt der Autosave den gespeicherten Stand NICHT", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist();
  State.update(c => { c.title = "Lokal geaendert, sollte NICHT gespeichert werden"; });

  await announceOtherTabSaved();
  assert.strictEqual(State.getSaveState().conflict, true, "Testvoraussetzung: Konflikt muss aktiv sein");

  // Auch ein expliziter flushPersist() (z.B. durch Export ausgeloest) darf
  // waehrend eines aktiven Konflikts nichts schreiben.
  await State.flushPersist();

  const persisted = await Projects.loadDocument();
  assert.strictEqual(persisted.course.title, "Ausgangstitel",
    "der gespeicherte Stand wurde trotz aktivem Tab-Konflikt ueberschrieben - genau der gemeldete Bug");
});

test("dismissConflict() beendet die Blockade UND sichert die zurueckgehaltene Aenderung nach", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist();
  State.update(c => { c.title = "Nach Dismiss soll das hier gespeichert werden"; });

  await announceOtherTabSaved();
  assert.strictEqual(State.getSaveState().conflict, true);

  State.dismissConflict();
  assert.strictEqual(State.getSaveState().conflict, false);

  await State.flushPersist();
  const persisted = await Projects.loadDocument();
  assert.strictEqual(persisted.course.title, "Nach Dismiss soll das hier gespeichert werden");
});

test("Gegenprobe: ohne Konflikt speichert der Autosave weiterhin ganz normal", async () => {
  State.setCourse(sampleCourse());
  State.update(c => { c.title = "Normal gespeichert"; });
  await State.flushPersist();

  const persisted = await Projects.loadDocument();
  assert.strictEqual(persisted.course.title, "Normal gespeichert");
  assert.strictEqual(State.getSaveState().conflict, false);
});

// ── Bugfund (Nachtrag): ein zur Fremdspeicherung SAUBERER Tab merkte nichts ──
// Die Konflikterkennung griff nur, wenn dieser Tab im Moment der fremden
// "saved"-Nachricht selbst schon ungesicherte Aenderungen hatte. War er
// sauber, blieb conflict false - sein Stand war ab da aber veraltet, und die
// erste spaetere Aenderung haette den frischeren Stand des anderen Tabs
// stillschweigend ueberschrieben.

test("Bugfund: sauberer Tab erkennt den Konflikt nachtraeglich, sobald er selbst schreiben will", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist(); // vollstaendig gesichert, also sauber

  await announceOtherTabSaved();
  assert.strictEqual(State.getSaveState().conflict, false,
    "solange nichts Eigenes offen ist, gibt es noch keinen Konflikt zu melden");

  State.update(c => { c.title = "Darf den fremden Stand nicht ueberschreiben"; });
  await State.flushPersist();

  assert.strictEqual(State.getSaveState().conflict, true,
    "beim ersten eigenen Schreibversuch muss der Konflikt sichtbar werden");
  const persisted = await Projects.loadDocument();
  assert.strictEqual(persisted.course.title, "Ausgangstitel",
    "der fremde, frischere Stand wurde ueberschrieben - genau der nachgemeldete Bug");
});

test("Nach dismissConflict() schreibt der zuvor saubere Tab wieder (kein Dauer-Block)", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist();
  await announceOtherTabSaved();

  State.update(c => { c.title = "Bewusste Entscheidung fuer diesen Tab"; });
  await State.flushPersist(); // laeuft in den Konflikt

  State.dismissConflict();    // sichert laut Zusage SOFORT nach

  // Bewusst weniger lang warten als der Autosave-Debounce (400ms) braucht:
  // mit dem vorherigen schedulePersist() waere hier noch nichts geschrieben,
  // und ein direkt danach geschlossener Tab haette die Aenderung verloren.
  let persisted = null;
  for (let i = 0; i < 15; i++) {
    await delay(20);
    persisted = await Projects.loadDocument();
    if (persisted?.course?.title === "Bewusste Entscheidung fuer diesen Tab") break;
  }
  assert.strictEqual(persisted.course.title, "Bewusste Entscheidung fuer diesen Tab");
  assert.strictEqual(State.getSaveState().conflict, false);
});

// ── Bugfund: State.setCourse() nahm jedes Objekt ungeprueft an ────────────
// (siehe Kommentar dort) - kein Schutzwall gegen kuenftige Aufrufer-/
// Mutator-Bugs, die ein kaputtes Kursobjekt ungebremst nach IndexedDB
// durchgereicht haetten.

test("Bugfund: setCourse() lehnt ein strukturell ungueltiges Kursobjekt ab und behaelt den bisherigen Kurs", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist();

  State.setCourse({ id: "kaputt", chapters: "nicht-mal-ein-array" }); // course.title fehlt, chapters kein Array

  assert.strictEqual(State.getCourse().id, "course_1", "der vorherige, gueltige Kurs muss erhalten bleiben");
});

test("Gegenprobe: ein gueltiges Kursobjekt wird weiterhin ganz normal uebernommen", () => {
  State.setCourse(sampleCourse());
  assert.strictEqual(State.getCourse().id, "course_1");
});

test("Gegenprobe: setCourse(null) ('kein Kurs geladen') bleibt weiterhin erlaubt", () => {
  State.setCourse(sampleCourse());
  State.setCourse(null);
  assert.strictEqual(State.getCourse(), null);
});
