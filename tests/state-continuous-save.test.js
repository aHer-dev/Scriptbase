/**
 * tests/state-continuous-save.test.js – Schritt 06 (Autosave, Fokus, Undo/Redo)
 * ===================================================================================
 * Bugfund F03 (App_REVIEW...): "Text kann trotz Speicheranzeige noch ungesichert
 * sein. Reproduziert." Ein fokussiertes Textfeld übernahm den State erst bei
 * blur - vor Export/Projektwechsel konnte dadurch die letzte Eingabe verloren
 * gehen. Bugfund F12: "Jede State-Änderung baut den gesamten aktiven Editor
 * neu." Beide zusammen bedeuten: kontinuierliches Übernehmen ist nötig, darf
 * aber keinen vollen Editor-Rebuild pro Tastendruck auslösen (Cursor-Verlust).
 *
 * core/state.js#updateBlockQuiet() löst genau das: Modell sofort aktuell
 * (behebt F03), aber ohne subscribe()-Benachrichtigung (kein Rebuild, siehe
 * editor/editor.js - der DOM-Test dafür ist in tests/reader-navigation.test.js-
 * Stil hier nicht sinnvoll nachstellbar, siehe stattdessen die Playwright-
 * Browserprüfung in CONTEXT.md, Schritt 06).
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installGlobalStorageShims } from "./helpers/storage-shim.js";
import { resetIndexedDB } from "./helpers/indexeddb-node.js";

installGlobalStorageShims();
const State = await import("../core/state.js");

function sampleCourse() {
  return {
    id: "course_1", title: "T",
    chapters: [{ id: "c1", title: "K1", order: 0, blocks: [{ id: "b1", type: "text", content: "" }] }],
  };
}

beforeEach(async () => {
  await resetIndexedDB();
  await State.reset();
});

test("F03: updateBlockQuiet() aktualisiert das Kursmodell sofort, ohne auf blur zu warten", () => {
  State.setCourse(sampleCourse());
  State.updateBlockQuiet("c1", "b1", { content: "Hallo" });
  assert.strictEqual(State.getCourse().chapters[0].blocks[0].content, "Hallo");
});

test("F12: updateBlockQuiet() benachrichtigt subscribe() NICHT (kein Editor-Rebuild pro Tastendruck)", () => {
  State.setCourse(sampleCourse());
  let calls = 0;
  State.subscribe(() => { calls++; });
  const before = calls;
  State.updateBlockQuiet("c1", "b1", { content: "H" });
  State.updateBlockQuiet("c1", "b1", { content: "He" });
  State.updateBlockQuiet("c1", "b1", { content: "Hel" });
  assert.strictEqual(calls, before, "subscribe() darf durch stille Patches nicht erneut feuern");
});

test("updateBlockQuiet(): unbekanntes Kapitel/Block -> false, kein Crash", () => {
  State.setCourse(sampleCourse());
  assert.strictEqual(State.updateBlockQuiet("nope", "b1", { content: "x" }), false);
  assert.strictEqual(State.updateBlockQuiet("c1", "nope", { content: "x" }), false);
});

test("Undo-Gruppierung: mehrere stille Patches derselben Gruppe erzeugen EINEN Undo-Schritt", () => {
  State.setCourse(sampleCourse());
  State.updateBlockQuiet("c1", "b1", { content: "H" },   { historyGroup: "b1:content" });
  State.updateBlockQuiet("c1", "b1", { content: "He" },  { historyGroup: "b1:content" });
  State.updateBlockQuiet("c1", "b1", { content: "Hel" }, { historyGroup: "b1:content" });

  assert.strictEqual(State.getCourse().chapters[0].blocks[0].content, "Hel");
  assert.strictEqual(State.undo(), true);
  assert.strictEqual(
    State.getCourse().chapters[0].blocks[0].content, "",
    "ein einziger Undo-Schritt sollte die GESAMTE Tippsession zuruecknehmen, nicht nur das letzte Zeichen"
  );
});

test("Undo-Gruppierung: eine ANDERE Gruppe (z.B. anderes Feld) beginnt einen neuen Undo-Schritt", () => {
  State.setCourse(sampleCourse());
  State.update(c => { c.chapters[0].blocks[0].content = ""; });
  State.updateBlockQuiet("c1", "b1", { content: "Hallo" }, { historyGroup: "b1:content" });
  State.endHistoryGroup(); // z.B. blur
  State.updateBlockQuiet("c1", "b1", { content: "Hallo Welt" }, { historyGroup: "b1:content" });

  assert.strictEqual(State.undo(), true);
  assert.strictEqual(
    State.getCourse().chapters[0].blocks[0].content, "Hallo",
    "nach endHistoryGroup() sollte eine neue Bearbeitungssitzung einen eigenen Undo-Schritt bekommen"
  );
});

test("update() mit historyGroup gruppiert sich korrekt mit vorangegangenen stillen Patches (Blur-Commit)", () => {
  const { updateBlock } = { updateBlock: (ch, id, patch) => Object.assign(ch.blocks.find(b => b.id === id), patch) };
  State.setCourse(sampleCourse());
  State.updateBlockQuiet("c1", "b1", { content: "H" },  { historyGroup: "b1:content" });
  State.updateBlockQuiet("c1", "b1", { content: "He" }, { historyGroup: "b1:content" });
  // Finaler Commit bei blur - editor/editor.js#patchBlock nutzt denselben Gruppenschluessel
  State.update(c => updateBlock(c.chapters[0], "b1", { content: "Hello" }), { historyGroup: "b1:content" });

  assert.strictEqual(State.getCourse().chapters[0].blocks[0].content, "Hello");
  assert.strictEqual(State.undo(), true);
  assert.strictEqual(
    State.getCourse().chapters[0].blocks[0].content, "",
    "der finale blur-Commit sollte KEINEN zusaetzlichen Undo-Schritt erzeugen"
  );
  assert.strictEqual(State.undo(), false, "es sollte nur EIN Undo-Schritt fuer die gesamte Session vorhanden sein");
});

test("Speicherzustand: dirty direkt nach Aenderung, saved nach abgeschlossenem Schreibvorgang", async () => {
  State.setCourse(sampleCourse());
  State.updateBlockQuiet("c1", "b1", { content: "x" });
  assert.strictEqual(State.getSaveState().status, "dirty");

  await State.flushPersist();
  assert.strictEqual(State.getSaveState().status, "saved");
  assert.strictEqual(State.getSaveState().ok, true, "ok bleibt als abwaertskompatibles Feld erhalten");
});

test("Speicherzustand: revision und savedRevision stimmen nach erfolgreichem Save ueberein", async () => {
  State.setCourse(sampleCourse());
  State.updateBlockQuiet("c1", "b1", { content: "x" });
  await State.flushPersist();
  const save = State.getSaveState();
  assert.strictEqual(save.revision, save.savedRevision);
});

test("flushPersist(): erzwingt sofortiges Schreiben statt auf den Debounce zu warten", async () => {
  const { loadDocument } = await import("../storage/projects.js");
  State.setCourse(sampleCourse());
  State.updateBlockQuiet("c1", "b1", { content: "sofort da?" });
  // Ohne flushPersist() waere der Write noch verzoegert (DEBOUNCE_MS) - hier
  // wird direkt gewartet, kein Timing-Raten mit setTimeout im Test noetig.
  await State.flushPersist();
  const doc = await loadDocument();
  assert.strictEqual(doc.course.chapters[0].blocks[0].content, "sofort da?");
});

test("subscribeSaveState(): feuert bei Statuswechseln, unabhaengig von subscribe()", async () => {
  State.setCourse(sampleCourse());
  await State.flushPersist(); // sauberer "saved"-Ausgangspunkt

  const statuses = [];
  State.subscribeSaveState(s => statuses.push(s.status));
  State.updateBlockQuiet("c1", "b1", { content: "y" });
  await State.flushPersist();

  assert.ok(statuses.includes("dirty"));
  assert.ok(statuses.includes("saving"));
  assert.strictEqual(statuses.at(-1), "saved");
});
