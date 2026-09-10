/**
 * tests/schema-recovery.test.js – Regressionstest fuer F04, jetzt IndexedDB-basiert (Schritt 05)
 * =====================================================================================================
 * Befund (APP_REVIEW_UND_AENDERUNGSPLAN.md, F04 / P0):
 * "Unbekannte Schema-Version wird beim Start überschrieben. Reproduziert."
 * Behoben in Schritt 02 (core/schema.js, core/migrations.js, diskriminiertes
 * Ergebnisobjekt statt Boolean). Schritt 05 verlagert die eigentliche
 * Ablage von localStorage nach IndexedDB (Bugfund F02) - loadFromStorage()
 * liest jetzt primär aus IndexedDB und übernimmt einen alten localStorage-
 * Eintrag nur noch einmalig als Migration (siehe storage/projects.js).
 * Diese Datei deckt beide Fälle ab.
 *
 * Reihenfolge wichtig: core/state.js liest `localStorage` (Mode-Default) UND
 * importiert storage/projects.js, das wiederum IndexedDB braucht - beide
 * Shims müssen vor dem (dynamischen!) Import von core/state.js stehen.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installGlobalStorageShims } from "./helpers/storage-shim.js";
import { resetIndexedDB } from "./helpers/indexeddb-node.js";

installGlobalStorageShims();
const State = await import("../core/state.js");
const { APP } = await import("../config.js");
const { isAssetRef } = await import("../storage/assets.js");

beforeEach(async () => {
  await resetIndexedDB();
  localStorage.clear();
  // core/state.js haelt `course` als Modul-Singleton - ohne reset() wuerde
  // ein Kurs aus einem vorherigen Testfall hier weiterleben, obwohl Storage
  // und IndexedDB gerade geleert wurden.
  await State.reset();
});

test("loadFromStorage(): weder IndexedDB noch Legacy-localStorage -> {status: 'empty'}", async () => {
  assert.deepStrictEqual(await State.loadFromStorage(), { status: "empty" });
});

test("loadFromStorage(): gueltiges Dokument in IndexedDB -> {status: 'ok'}", async () => {
  const course = { id: "course_1", title: "Mein Kurs", chapters: [{ id: "c1", title: "K1", order: 0, blocks: [] }] };
  State.setCourse(course); // persistiert async im Hintergrund (schedulePersist())
  await State.flushPersist();

  const result = await State.loadFromStorage();
  assert.strictEqual(result.status, "ok");
  assert.strictEqual(result.migratedFrom, null);
  assert.deepStrictEqual(result.course, course);
});

test("F04: unbekannte Schema-Version in IndexedDB wird als 'unknown-version' erkannt, nicht als 'empty'", async () => {
  const { saveDocument } = await import("../storage/projects.js");
  const original = { id: "course_1", title: "Wichtiger alter Kurs", chapters: [{ id: "c1", title: "X", order: 0, blocks: [] }] };
  await saveDocument({ schemaVersion: 999, activeChapterId: "c1", course: original });

  const result = await State.loadFromStorage();
  assert.strictEqual(result.status, "unknown-version");
  assert.strictEqual(result.schemaVersion, 999);
  assert.notStrictEqual(result.status, "empty");
  assert.strictEqual(State.getCourse(), null, "darf nicht automatisch aktiviert werden");
});

test("F04-Umfeld: strukturell ungueltiges Dokument in IndexedDB -> {status: 'corrupted'}, unangetastet", async () => {
  const { saveDocument, loadDocument } = await import("../storage/projects.js");
  const original = { schemaVersion: APP.schemaVersion, course: { id: "c1", title: "X", chapters: "kein-array" } };
  await saveDocument(original);

  const result = await State.loadFromStorage();
  assert.strictEqual(result.status, "corrupted");
  assert.strictEqual(result.reason, "invalid-schema");
  assert.deepStrictEqual(await loadDocument(), original, "Dokument bleibt durch das reine Laden unveraendert");
});

test("Legacy-Migration: gueltiges altes localStorage-Dokument wird uebernommen, IndexedDB gefuellt, alter Schluessel geloescht", async () => {
  const legacyCourse = { id: "course_old", title: "Alter Kurs", chapters: [{ id: "c1", title: "K1", order: 0, blocks: [] }] };
  localStorage.setItem(APP.storageKey, JSON.stringify({
    schemaVersion: APP.schemaVersion, activeChapterId: "c1", course: legacyCourse,
  }));

  const result = await State.loadFromStorage();
  assert.strictEqual(result.status, "migrated");
  assert.deepStrictEqual(result.course, legacyCourse);
  assert.strictEqual(localStorage.getItem(APP.storageKey), null, "alter Eintrag wird nach erfolgreicher Uebernahme entfernt");

  const { loadDocument } = await import("../storage/projects.js");
  assert.ok(await loadDocument(), "IndexedDB sollte jetzt das uebernommene Dokument enthalten");
});

test("Legacy-Migration: eingebettete Bild-Data-URI wird in ein IndexedDB-Asset umgewandelt", async () => {
  const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const legacyCourse = {
    id: "course_old", title: "Kurs mit Bild",
    chapters: [{ id: "c1", title: "K1", order: 0, blocks: [{ id: "b1", type: "image", src: PNG_1PX, alt: "x" }] }],
  };
  localStorage.setItem(APP.storageKey, JSON.stringify({
    schemaVersion: APP.schemaVersion, activeChapterId: "c1", course: legacyCourse,
  }));

  const result = await State.loadFromStorage();
  assert.strictEqual(result.status, "migrated");
  assert.ok(isAssetRef(result.course.chapters[0].blocks[0].src),
    "Data-URI sollte durch asset:<id> ersetzt worden sein");
});

test("F04: unbekannte Version wird zusaetzlich als Wiederherstellungs-Snapshot in IndexedDB gesichert", async () => {
  const { saveDocument } = await import("../storage/projects.js");
  const { idbGet, STORES } = await import("../storage/database.js");
  const doc = { schemaVersion: 999, course: { id: "c1", title: "X", chapters: [] } };
  await saveDocument(doc);

  await State.loadFromStorage();

  const snapshot = await idbGet(STORES.RECOVERY, "last");
  assert.ok(snapshot, "sollte einen Wiederherstellungs-Snapshot gesichert haben");
  assert.deepStrictEqual(snapshot.doc, doc);
});

test("Legacy-Migration: unbekannte Version im ALTEN localStorage-Format wird nicht automatisch uebernommen", async () => {
  const original = { id: "course_1", title: "X", chapters: [{ id: "c1", title: "K", order: 0, blocks: [] }] };
  localStorage.setItem(APP.storageKey, JSON.stringify({ schemaVersion: 999, course: original }));

  const result = await State.loadFromStorage();
  assert.strictEqual(result.status, "unknown-version");
  // Kein Loeschen/Ueberschreiben bei unbekannter Version, auch nicht im Legacy-Pfad.
  assert.notStrictEqual(localStorage.getItem(APP.storageKey), null);
});
