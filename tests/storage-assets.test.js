/**
 * tests/storage-assets.test.js – Unit-Tests fuer storage/assets.js (Schritt 05)
 * ==================================================================================
 * Bugfund F02 (App_REVIEW...): "Speichern großer Kurse scheitert. Reproduziert
 * mit vorhandenem Material." Bilder lagen als eingebettete Data-URI im Kurs -
 * das sprengt localStorage bei realistischen Kursgroessen (23,4 MB Payload im
 * Review). storage/assets.js speichert Bilder stattdessen als Blobs in
 * IndexedDB und referenziert sie per stabiler assetId.
 *
 * Nutzt fake-indexeddb (siehe tests/helpers/indexeddb-node.js) - reine
 * Testabhaengigkeit, nie an die App ausgeliefert.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { resetIndexedDB } from "./helpers/indexeddb-node.js";
import {
  isAssetRef, assetIdFromRef, assetRef, putAsset, getAssetBlob, deleteAsset,
  listAssetIds, collectCourseAssetIds, dataUrlToAsset, getAssetObjectURL,
  convertCourseDataUrisToAssets, extractCourseAssetsForExport,
  resolveBlockAssetsForPreview, resolveChapterAssetsForPreview,
  mimeFromExt, extFromMime,
} from "../storage/assets.js";
import { buildSampleCourse } from "./fixtures/sample-course.js";
import { setDOMPurify, sanitizeCourse } from "../content/sanitize.js";
import { createNodeDOMPurify } from "./helpers/dompurify-node.js";

setDOMPurify(createNodeDOMPurify());

beforeEach(async () => { await resetIndexedDB(); });

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("assetRef()/isAssetRef()/assetIdFromRef() Rundreise", () => {
  const ref = assetRef("abc123");
  assert.strictEqual(ref, "asset:abc123");
  assert.strictEqual(isAssetRef(ref), true);
  assert.strictEqual(isAssetRef("https://example.org/x.png"), false);
  assert.strictEqual(isAssetRef(""), false);
  assert.strictEqual(isAssetRef(null), false);
  assert.strictEqual(assetIdFromRef(ref), "abc123");
});

test("putAsset()/getAssetBlob(): Rundreise mit generierter und fester ID", async () => {
  const blob = new Blob(["hallo"], { type: "text/plain" });
  const id = await putAsset(blob);
  assert.ok(id, "putAsset() sollte eine id zurückgeben");
  const back = await getAssetBlob(id);
  assert.strictEqual(back.type, "text/plain");
  assert.strictEqual(await back.text(), "hallo");

  await putAsset(new Blob(["fest"]), "meine-feste-id");
  const fixed = await getAssetBlob("meine-feste-id");
  assert.strictEqual(await fixed.text(), "fest");
});

test("getAssetBlob(): unbekannte id -> undefined (kein Crash)", async () => {
  assert.strictEqual(await getAssetBlob("nicht-vorhanden"), undefined);
});

test("deleteAsset(): entfernt den Blob", async () => {
  const id = await putAsset(new Blob(["x"]));
  await deleteAsset(id);
  assert.strictEqual(await getAssetBlob(id), undefined);
});

test("listAssetIds(): listet alle gespeicherten IDs", async () => {
  const id1 = await putAsset(new Blob(["a"]));
  const id2 = await putAsset(new Blob(["b"]));
  const ids = await listAssetIds();
  assert.ok(ids.includes(id1) && ids.includes(id2));
});

test("dataUrlToAsset(): Data-URI wird als Blob mit korrektem MIME-Typ gespeichert", async () => {
  const id = await dataUrlToAsset(PNG_1PX);
  const blob = await getAssetBlob(id);
  assert.strictEqual(blob.type, "image/png");
  assert.ok(blob.size > 0);
});

test("getAssetObjectURL(): cached dieselbe URL bei wiederholtem Aufruf", async () => {
  const id = await putAsset(new Blob(["x"], { type: "image/png" }));
  const url1 = await getAssetObjectURL(id);
  const url2 = await getAssetObjectURL(id);
  assert.strictEqual(url1, url2);
  assert.match(url1, /^blob:/);
});

test("getAssetObjectURL(): unbekannte id -> null", async () => {
  assert.strictEqual(await getAssetObjectURL("unbekannt"), null);
});

test("mimeFromExt()/extFromMime(): sind zueinander konsistent", () => {
  assert.strictEqual(mimeFromExt("png"), "image/png");
  assert.strictEqual(extFromMime("image/png"), "png");
  assert.strictEqual(mimeFromExt("unbekannt"), "application/octet-stream");
  assert.strictEqual(extFromMime("application/unbekannt"), "bin");
});

test("collectCourseAssetIds(): findet asset:-Referenzen in Bild- und Hotspot-Bloecken, ignoriert externe URLs", () => {
  const course = {
    chapters: [{
      blocks: [
        { type: "image", src: "asset:img1" },
        { type: "image", src: "https://example.org/extern.png" },
        { type: "hotspot", src: "asset:img2" },
        { type: "text", content: "kein Bild-Feld" },
      ],
    }],
  };
  const ids = collectCourseAssetIds(course).sort();
  assert.deepStrictEqual(ids, ["img1", "img2"]);
});

test("convertCourseDataUrisToAssets(): wandelt eingebettete Data-URIs um, laesst externe URLs unveraendert, mutiert nicht in-place", async () => {
  const course = {
    chapters: [{
      blocks: [
        { type: "image", src: PNG_1PX, alt: "x" },
        { type: "image", src: "https://example.org/extern.png" },
        { type: "hotspot", src: PNG_1PX, hotspots: [] },
      ],
    }],
  };
  const original = JSON.parse(JSON.stringify(course));

  const converted = await convertCourseDataUrisToAssets(course);

  assert.deepStrictEqual(course, original, "Original darf nicht veraendert werden");
  assert.ok(isAssetRef(converted.chapters[0].blocks[0].src));
  assert.strictEqual(converted.chapters[0].blocks[1].src, "https://example.org/extern.png");
  assert.ok(isAssetRef(converted.chapters[0].blocks[2].src));

  // Die umgewandelten Bytes muessen tatsaechlich abrufbar sein
  const blob = await getAssetBlob(assetIdFromRef(converted.chapters[0].blocks[0].src));
  assert.strictEqual(blob.type, "image/png");
});

test("extractCourseAssetsForExport(): schreibt Paketpfade, liefert Blobs, entfernt fehlende Assets statt kaputtem Link", async () => {
  const id = await dataUrlToAsset(PNG_1PX);
  const course = {
    chapters: [{
      blocks: [
        { type: "image", src: assetRef(id) },
        { type: "image", src: assetRef("fehlt-nicht-vorhanden") },
        { type: "image", src: "https://example.org/extern.png" },
      ],
    }],
  };

  // Standard (kein pathPrefix): passend zum SCORM-Einzelseiten-Export
  // (Schritt 07), index.html liegt im Paket-Wurzelverzeichnis.
  const { course: resolved, assetFiles } = await extractCourseAssetsForExport(course);

  const resolvedSrc = resolved.chapters[0].blocks[0].src;
  assert.match(resolvedSrc, /^assets\/[^/]+\.png$/);
  assert.ok(assetFiles[resolvedSrc] instanceof Blob);
  assert.strictEqual(resolved.chapters[0].blocks[1].src, "", "fehlendes Asset -> leerer src, kein kaputter Pfad");
  assert.strictEqual(resolved.chapters[0].blocks[2].src, "https://example.org/extern.png");

  // Original unveraendert
  assert.strictEqual(course.chapters[0].blocks[0].src, assetRef(id));
});

test("extractCourseAssetsForExport(): pathPrefix fuer den mehrseitigen Web-Export (Seiten unter pages/)", async () => {
  const id = await dataUrlToAsset(PNG_1PX);
  const course = { chapters: [{ blocks: [{ type: "image", src: assetRef(id) }] }] };

  const { course: resolved, assetFiles } = await extractCourseAssetsForExport(course, { pathPrefix: "../" });

  const resolvedSrc = resolved.chapters[0].blocks[0].src;
  assert.match(resolvedSrc, /^\.\.\/assets\/[^/]+\.png$/);
  assert.ok(assetFiles[resolvedSrc.replace("../", "")] instanceof Blob);
});

test("resolveBlockAssetsForPreview()/resolveChapterAssetsForPreview(): asset: -> blob:-URL", async () => {
  const id = await dataUrlToAsset(PNG_1PX);
  const chapter = { id: "c1", blocks: [
    { id: "b1", type: "image", src: assetRef(id) },
    { id: "b2", type: "text", content: "unveraendert" },
  ] };

  const resolved = await resolveChapterAssetsForPreview(chapter);
  assert.match(resolved.blocks[0].src, /^blob:/);
  assert.strictEqual(resolved.blocks[1].content, "unveraendert");
  // Original unveraendert
  assert.strictEqual(chapter.blocks[0].src, assetRef(id));
});

test(
  "Regression (Schritt 05, gefunden beim realen ZIP-Import): sanitizeCourse() " +
  "nach convertCourseDataUrisToAssets() darf frische asset:-Referenzen nicht " +
  "wieder leeren - genau diese Reihenfolge nutzt importer/importer.js",
  async () => {
    const course = buildSampleCourse();
    course.chapters[0].blocks[0].src = PNG_1PX; // image-Block der Fixture

    const withAssets = await convertCourseDataUrisToAssets(course);
    assert.ok(isAssetRef(withAssets.chapters[0].blocks[0].src), "Vorbedingung: Umwandlung hat funktioniert");

    const cleaned = sanitizeCourse(withAssets);
    assert.ok(
      isAssetRef(cleaned.chapters[0].blocks[0].src),
      `sanitizeCourse() darf eine gueltige asset:-Referenz nicht entfernen, war aber: "${cleaned.chapters[0].blocks[0].src}"`
    );
  }
);

test("Zusammenspiel: Beispielkurs-Bild als Data-URI durchlaeuft Konvertierung, Vorschau und Export konsistent", async () => {
  const course = buildSampleCourse();
  course.chapters[0].blocks[0].src = PNG_1PX; // image-Block der Fixture

  const converted = await convertCourseDataUrisToAssets(course);
  const preview = await resolveChapterAssetsForPreview(converted.chapters[0]);
  const { course: exported, assetFiles } = await extractCourseAssetsForExport(converted);

  assert.match(preview.blocks[0].src, /^blob:/);
  assert.match(exported.chapters[0].blocks[0].src, /^assets\//);
  assert.strictEqual(Object.keys(assetFiles).length, 1);
});

test("Bugfund: extFromMime() ignoriert MIME-Parameter - ein SVG aus einer Data-URI wurde zu .bin", async () => {
  assert.strictEqual(extFromMime("image/svg+xml;charset=utf-8"), "svg");
  assert.strictEqual(extFromMime("IMAGE/PNG"), "png");

  // Genau so entstehen die Bilder beim Import: Data-URI -> fetch -> Blob.
  const svg = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const id = await putAsset(await (await fetch(svg)).blob());
  const { assetFiles } = await extractCourseAssetsForExport({
    chapters: [{ blocks: [{ type: "image", src: assetRef(id) }] }],
  });
  assert.deepStrictEqual(Object.keys(assetFiles), [`assets/${id}.svg`]);
});
