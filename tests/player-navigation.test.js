/**
 * tests/player-navigation.test.js – Unit-Tests fuer player/navigation.js (Schritt 07)
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNavList, findIndexById, getAdjacentIds } from "../player/navigation.js";

const course = {
  chapters: [
    { id: "c1", title: "Erstes" },
    { id: "c2", title: "Zweites" },
    { id: "c3", title: "Drittes" },
  ],
};

test("buildNavList(): eine Zeile pro Kapitel mit stabiler id und Index", () => {
  const list = buildNavList(course);
  assert.deepStrictEqual(list, [
    { id: "c1", title: "Erstes", index: 0 },
    { id: "c2", title: "Zweites", index: 1 },
    { id: "c3", title: "Drittes", index: 2 },
  ]);
});

test("findIndexById(): findet die Position ueber die stabile id", () => {
  const list = buildNavList(course);
  assert.strictEqual(findIndexById(list, "c2"), 1);
});

test("findIndexById(): unbekannte/fehlende id -> 0 (sicherer Standard-Einstieg)", () => {
  const list = buildNavList(course);
  assert.strictEqual(findIndexById(list, "nicht-vorhanden"), 0);
  assert.strictEqual(findIndexById(list, null), 0);
});

test("getAdjacentIds(): erstes/letztes/mittleres Kapitel", () => {
  const list = buildNavList(course);
  assert.deepStrictEqual(getAdjacentIds(list, 0), { prevId: null, nextId: "c2" });
  assert.deepStrictEqual(getAdjacentIds(list, 1), { prevId: "c1", nextId: "c3" });
  assert.deepStrictEqual(getAdjacentIds(list, 2), { prevId: "c2", nextId: null });
});

test(
  "Stabile IDs: Umsortieren aendert die id-Zuordnung nicht, nur die Reihenfolge",
  () => {
    const reordered = { chapters: [course.chapters[2], course.chapters[0], course.chapters[1]] };
    const list = buildNavList(reordered);
    assert.strictEqual(list[0].id, "c3");
    assert.strictEqual(findIndexById(list, "c1"), 1, "c1 ist jetzt an Position 1, bleibt aber ueber die id auffindbar");
  }
);
