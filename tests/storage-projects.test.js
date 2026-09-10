/**
 * tests/storage-projects.test.js – Unit-Tests fuer storage/projects.js (Schritt 05)
 * ======================================================================================
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installGlobalStorageShims } from "./helpers/storage-shim.js";
import { resetIndexedDB } from "./helpers/indexeddb-node.js";

installGlobalStorageShims();
const Projects = await import("../storage/projects.js");
const { APP } = await import("../config.js");

beforeEach(async () => {
  await resetIndexedDB();
  localStorage.clear();
});

test("saveDocument()/loadDocument(): Rundreise", async () => {
  const doc = { schemaVersion: APP.schemaVersion, activeChapterId: "c1", course: { id: "x", title: "T", chapters: [] } };
  await Projects.saveDocument(doc);
  const loaded = await Projects.loadDocument();
  assert.deepStrictEqual(loaded, doc);
});

test("loadDocument(): nichts gespeichert -> undefined", async () => {
  assert.strictEqual(await Projects.loadDocument(), undefined);
});

test("deleteDocument(): entfernt das Dokument", async () => {
  await Projects.saveDocument({ schemaVersion: 1, course: {} });
  await Projects.deleteDocument();
  assert.strictEqual(await Projects.loadDocument(), undefined);
});

test("readLegacyLocalStorageDocument(): liest und parst den alten localStorage-Schlüssel", () => {
  const legacy = { schemaVersion: 1, activeChapterId: "c1", course: { id: "old", title: "Alt", chapters: [] } };
  localStorage.setItem(APP.storageKey, JSON.stringify(legacy));
  assert.deepStrictEqual(Projects.readLegacyLocalStorageDocument(), legacy);
});

test("readLegacyLocalStorageDocument(): nichts vorhanden -> null", () => {
  assert.strictEqual(Projects.readLegacyLocalStorageDocument(), null);
});

test("readLegacyLocalStorageDocument(): kaputtes JSON -> null statt Crash", () => {
  localStorage.setItem(APP.storageKey, "{ kaputt");
  assert.strictEqual(Projects.readLegacyLocalStorageDocument(), null);
});

test("clearLegacyLocalStorageDocument(): entfernt den alten Schlüssel", () => {
  localStorage.setItem(APP.storageKey, "{}");
  Projects.clearLegacyLocalStorageDocument();
  assert.strictEqual(localStorage.getItem(APP.storageKey), null);
});
