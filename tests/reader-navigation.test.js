/**
 * tests/reader-navigation.test.js – Regressionstest fuer F09 (behoben in Schritt 04)
 * =========================================================================================
 * Befund (APP_REVIEW_UND_AENDERUNGSPLAN.md, F09 / P1):
 * "Reader-Fußnavigation ist defekt. Reproduziert." Das iframe hat
 * sandbox="allow-scripts" (bewusst, ohne allow-same-origin), wodurch sein
 * srcdoc-Dokument eine opake Origin bekommt. Der per onclick="parent.document...."
 * erzeugte Zugriff auf das Elternfenster wirft dort einen SecurityError.
 *
 * Schritt 04 ersetzt das durch eine postMessage-Schnittstelle mit Kanal-ID.
 * Schritt 12 baut die Vorschau auf denselben Ein-Seiten-Renderer wie der
 * echte Export um (buildPlayerHTMLForPreview()) - Kapitelnavigation läuft
 * seither INNERHALB des Iframes selbst (player/player-runtime.js, exakt wie
 * im echten Paket), die Kanal-ID entfällt für den einzigen verbleibenden
 * eingehenden Nachrichtentyp (reiner Positions-Status vom Iframe, das
 * geteilte player-runtime.js kennt kein Reader-eigenes Kanal-Konzept). Die
 * eigentliche F09-Eigenschaft - niemals direkt auf parent.document zugreifen,
 * eingehende Nachrichten nach Absenderfenster prüfen, nur eine enge
 * Positivliste ausführen - bleibt unverändert bestehen, nur anders verdrahtet;
 * die Tests unten prüfen das an die neue Form angepasst.
 *
 * Die tatsaechliche Frame-/Fokus-/Scroll-Interaktion ist nur in einem echten
 * Browser sinnvoll pruefbar (jsdom bildet iframe-Sandbox-Sicherheitsfehler
 * nicht zuverlaessig nach - ein jsdom-Test koennte faelschlich gruen sein);
 * diese Datei bleibt daher bewusst ein Statik-Test, ergaenzt um eine reale
 * Playwright-Pruefung (siehe CONTEXT.md, Schritt 04 und Schritt 12).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const readerSrc = readFileSync(join(__dirname, "../editor/reader.js"), "utf8");

test("F09: Reader-Fussnavigation greift nicht mehr direkt auf parent.document zu", () => {
  // Nicht per reiner Substring-Suche (Datei-Kommentare erwaehnen den alten
  // Fehler absichtlich zu Dokumentationszwecken) - geprueft wird das exakte
  // gefaehrliche Aufrufmuster aus dem urspruenglichen onclick-Handler.
  assert.ok(!readerSrc.includes("parent.document.getElementById"),
    "reader.js darf nicht mehr direkt auf parent.document zugreifen");
});

test("Schritt 12: Kapitelnavigation läuft über denselben Renderer wie der Export, nicht mehr über generierte onclick-Handler mit Kanal-ID", () => {
  assert.ok(readerSrc.includes("buildPlayerHTMLForPreview"),
    "reader.js muss denselben Ein-Seiten-Renderer wie der echte Export nutzen (Prüfkriterium Schritt 12)");
  // Die alte, pro Navigation generierte onclick-Kette mit eingebetteter
  // Kanal-ID gibt es nicht mehr - Navigation passiert jetzt intern im
  // Iframe (player-runtime.js), die äußere Leiste stößt sie per
  // sb-navigate-Nachricht nur noch an.
  assert.ok(!readerSrc.includes("window.parent.postMessage({channel:'"),
    "die alte, pro Klick generierte channel-Nachricht darf nicht wiederkehren");
});

test("F09: eingehende Nachrichten werden nach Absenderfenster geprueft, bevor irgendetwas ausgefuehrt wird", () => {
  assert.match(readerSrc, /e\.source\s*!==\s*iframe\.contentWindow/);
});

test("F09: nur eine enge Positivliste von Aktionen wird ausgefuehrt (kein generisches eval/Aufruf)", () => {
  // Vom Iframe hereinkommend wird nur genau ein Nachrichtentyp akzeptiert -
  // alles andere fällt durch das "return" davor.
  assert.match(readerSrc, /e\.data\?\.type !== "sb-status"/);
  // Die Bruecke INS Iframe (PREVIEW_BRIDGE_JS) akzeptiert ihrerseits nur
  // eine feste, kurze Liste bekannter Typen - kein generisches eval/Function().
  assert.ok(!readerSrc.includes("eval(") && !readerSrc.includes("new Function("),
    "keine generische Codeausführung in der Vorschau-Bruecke");
  assert.match(readerSrc, /e\.data\.type === "sb-navigate"/);
  assert.match(readerSrc, /e\.data\.type === "sb-set-font-size"/);
  assert.match(readerSrc, /e\.data\.type === "sb-set-theme-css"/);
});

test("F09-Kontext: das <iframe>-Tag selbst behaelt sandbox=\"allow-scripts\" ohne allow-same-origin", () => {
  // Die richtige, sichere Grundeinstellung - AGENT_UMSETZUNGSAUFTRAG.md
  // verlangt ausdruecklich, die Sandbox beizubehalten. Leitplanke gegen eine
  // "Reparatur" per allow-same-origin, die den eigentlichen Fehler nur
  // unsichtbar machen wuerde statt ihn zu beheben. Geprueft wird nur das
  // <iframe>-Tag selbst (nicht die gesamte Datei), weil der Datei-Kommentar
  // "allow-same-origin" absichtlich zu Dokumentationszwecken erwaehnt.
  const iframeTag = readerSrc.match(/<iframe\b[^>]*>/)?.[0];
  assert.ok(iframeTag, "kein <iframe>-Tag gefunden");
  assert.match(iframeTag, /sandbox="allow-scripts"/);
  assert.doesNotMatch(iframeTag, /allow-same-origin/);
});

test("Schliessen entfernt sowohl den keydown- als auch den message-Listener", () => {
  assert.match(readerSrc, /removeEventListener\("keydown"/);
  assert.match(readerSrc, /removeEventListener\("message"/);
});

test("Schliessen setzt den Fokus auf das ausloesende Element zurueck", () => {
  assert.match(readerSrc, /triggerEl\?\.focus\?\.\(\)/);
});

test("Mehrfaches Oeffnen schliesst ein vorhandenes Overlay zuerst (keine doppelten Listener)", () => {
  assert.match(readerSrc, /if \(overlay\) closeReader\(\{ ?immediate: ?true ?\}\)/);
});

// ── Bugfund (Schritt 12-Regression, gefunden bei der kritischen ────────────
// Gesamtpruefung): editor/reader.js's Escape-Handler haengt nur am
// Elternfenster-document. Seit Schritt 12 laeuft die Kapitelnavigation
// INNERHALB des Iframes ueber das geteilte player/player-runtime.js - lag
// der Fokus dort (z.B. nach einem Klick in den Kursinhalt), tat Escape
// sichtbar nichts mehr (nachgestellt mit Playwright in echtem Chromium,
// siehe CONTEXT.md). player-runtime.js meldet Escape jetzt zusaetzlich per
// postMessage("sb-exit-request") an das Elternfenster zurueck.

test("Bugfund: player-runtime.js meldet Escape per sb-exit-request ans Elternfenster", () => {
  const playerSrc = readFileSync(join(__dirname, "../player/player-runtime.js"), "utf8");
  assert.match(playerSrc, /e\.key === "Escape"/);
  assert.match(playerSrc, /type: "sb-exit-request"/);
});

test("Bugfund: reader.js schliesst den Reader bei sb-exit-request vom Iframe", () => {
  assert.match(readerSrc, /e\.data\?\.type === "sb-exit-request"/);
  // Muss VOR der bestehenden sb-status-Weiche behandelt werden (sonst faellt
  // sb-exit-request durch das "return" der sb-status-Pruefung).
  const exitIdx = readerSrc.indexOf('e.data?.type === "sb-exit-request"');
  const statusIdx = readerSrc.indexOf('e.data?.type !== "sb-status"');
  assert.ok(exitIdx > -1 && statusIdx > -1 && exitIdx < statusIdx,
    "sb-exit-request muss vor der sb-status-Weiche geprueft werden");
});
