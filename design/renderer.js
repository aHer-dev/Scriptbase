/**
 * design/renderer.js – Theme-Anwendung & CSS-Generator
 * ======================================================
 * - applyPreview(): Setzt CSS-Variablen am :root, sodass das aktuelle
 *   Theme + die Overrides im Editor sichtbar werden (Live-Vorschau).
 * - generateCSS(): Liefert ein komplettes CSS für den Export.
 *
 * Abhängigkeiten: core/state.js, design/themes.js
 */

import * as State from "../core/state.js";
import { getTheme } from "./themes.js";

/**
 * Wendet das aktuelle Theme + Overrides als CSS Custom Properties auf :root an.
 * Wirkt sofort im Editor (Vorschau) – KEIN Export.
 */
export function applyPreview() {
  const course = State.getCourse();
  if (!course) return;

  const theme = getTheme(course.design?.theme);
  const mode = State.getMode();
  const T = theme[mode] ?? theme.dark;
  const overrides = course.design?.overrides ?? {};
  const root = document.documentElement;

  // Editor-UI-Variablen setzen (--ed-*)
  Object.entries(T).forEach(([k, v]) => root.style.setProperty(k, v));
  // Export-Variablen setzen (--cf-*), dann Overrides drüber
  Object.entries(theme.vars).forEach(([k, v]) => root.style.setProperty(k, v));
  Object.entries(overrides).forEach(([k, v]) => root.style.setProperty(k, v));

  // Favicon mit Theme-Akzent aktualisieren
  updateFavicon(T["--ed-accent"]);

  // --cf-* Box-Farben auf --ed-* mappen → Editor-Boxen folgen dem Theme
  const BOX_MAP = [
    ["--cf-merke",    "--ed-merke"],
    ["--cf-merke-bg", "--ed-merke-bg"],
    ["--cf-klinik",   "--ed-klinik"],
    ["--cf-klinik-bg","--ed-klinik-bg"],
    ["--cf-tipp",     "--ed-tipp"],
    ["--cf-tipp-bg",  "--ed-tipp-bg"],
    ["--cf-aufgabe",  "--ed-aufgabe"],
    ["--cf-aufgabe-bg","--ed-aufgabe-bg"],
    ["--cf-quiz",     "--ed-quiz"],
    ["--cf-quiz-bg",  "--ed-quiz-bg"],
  ];
  const merged = { ...theme.vars, ...overrides };
  BOX_MAP.forEach(([cf, ed]) => {
    if (merged[cf]) root.style.setProperty(ed, merged[cf]);
  });
}

/**
 * Erzeugt das komplette CSS für eine exportierte Seite.
 * Wird von exporter/exporter.js verwendet und in shared/style.css der ZIP geschrieben.
 *
 * @param {object} course
 * @returns {string} fertiger CSS-Inhalt
 */
export function generateCSS(course) {
  const theme = getTheme(course.design?.theme);
  const overrides = course.design?.overrides ?? {};
  const merged = { ...theme.vars, ...overrides };

  const varBlock = Object.entries(merged)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n");

  return `:root {\n${varBlock}\n}\n\n${BASE_CSS}`;
}

function updateFavicon(accentColor) {
  if (!accentColor) return;
  const link = document.querySelector("link[rel='icon']");
  if (!link) return;
  const color = accentColor.replace("#", "%23");
  link.href = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 26 26'><rect x='1' y='1' width='11' height='11' rx='3' fill='${color}' opacity='0.9'/><rect x='14' y='1' width='11' height='11' rx='3' fill='${color}' opacity='0.4'/><rect x='1' y='14' width='11' height='11' rx='3' fill='${color}' opacity='0.4'/><rect x='14' y='14' width='11' height='11' rx='3' fill='${color}' opacity='0.15'/></svg>`;
}

// ── Basis-CSS für den Export ──────────────────────────────────────
// Nutzt die CSS-Variablen, die oben aus dem Theme generiert werden.
const BASE_CSS = `
* { box-sizing: border-box; }

body {
  font-family: var(--cf-font);
  font-size: var(--cf-font-size);
  line-height: var(--cf-line-height);
  color: var(--cf-text);
  background: var(--cf-bg);
  margin: 0;
  padding: 0;
}

.cf-nav {
  background: var(--cf-nav-bg);
  color: var(--cf-nav-text);
  padding: 12px 32px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.cf-nav a {
  color: var(--cf-nav-text);
  text-decoration: none;
  padding: 6px 12px;
  border-radius: 4px;
}
.cf-nav a:hover { background: rgba(255,255,255,0.15); }

.cf-container {
  max-width: var(--cf-max-width);
  margin: 0 auto;
  padding: 32px;
}

/* ── Ueberschriften ────────────────────────────────────────────────
   Geometrie aus der Vorlage: h1 mit Unterstrich, h2 mit Balken links.
   h3/h4/strong mischen die Themefarbe ins Dunkle, statt fest #2c4a6b zu
   setzen - sonst kollidiert ein warmes Theme mit dem blauen Restton. */
h1 {
  color: var(--cf-primary);
  border-bottom: 3px solid var(--cf-primary);
  padding-bottom: 8px;
  font-size: 1.8em;
  margin-top: 0;
}
h2 {
  color: var(--cf-primary);
  border-left: 5px solid var(--cf-primary);
  padding-left: 10px;
  font-size: 1.35em;
  margin-top: 1.6em;
}
h3 { color: color-mix(in srgb, var(--cf-primary) 75%, var(--cf-ink, #101820)); font-size: 1.12em; margin-top: 1.3em; }
h4 { color: color-mix(in srgb, var(--cf-primary) 32%, var(--cf-ink, #101820)); font-size: 1em;    margin-top: 1em; }
strong { color: color-mix(in srgb, var(--cf-primary) 55%, var(--cf-ink, #101820)); }

/* Seitenelemente tragen die Balken nicht mit - sie sind kein Fliesstext */
.cf-hero-title, .cf-toc-title, .sb-index-title {
  border: none;
  padding-left: 0;
  padding-bottom: 0;
}
.cf-toc-title { color: var(--cf-text); font-size: 1.15em; margin-top: 0; }
/* Der Kapiteltitel eroeffnet die Seite, also wie ein h1 mit Unterstrich */
.cf-chapter-title {
  color: var(--cf-primary);
  border-left: none;
  border-bottom: 3px solid var(--cf-primary);
  padding: 0 0 8px;
  font-size: 1.8em;
}

img { max-width: 100%; height: auto; }

table { border-collapse: collapse; width: 100%; margin: 16px 0; }
table th, table td { border: 1px solid #e2e8f0; padding: 8px 12px; }
table th { background: rgba(0,0,0,0.04); font-weight: 600; }

iframe { max-width: 100%; }

/* ── Theme-variable Lernboxen ──────────────────────────────────────── */
.atm-merke, .atm-klinik, .atm-tipp, .atm-quiz, .atm-aufgabe {
  border-left: 5px solid;
  padding: 14px 18px;
  margin: 18px 0;
  border-radius: 4px;
}
.atm-merke   { border-color: var(--cf-merke);    background: var(--cf-merke-bg); }
.atm-klinik  { border-color: var(--cf-klinik);   background: var(--cf-klinik-bg); }
.atm-tipp    { border-color: var(--cf-tipp);     background: var(--cf-tipp-bg); }
.atm-quiz    { border-color: var(--cf-quiz);     background: var(--cf-quiz-bg); }
.atm-aufgabe { border-color: var(--cf-aufgabe, var(--cf-tipp)); background: var(--cf-aufgabe-bg, var(--cf-tipp-bg)); }

.atm-merke    > strong:first-child, .atm-eselsbruecke > strong:first-child,
.atm-tipp     > strong:first-child, .atm-quiz         > strong:first-child,
.atm-aufgabe  > strong:first-child {
  display: block;
  margin-bottom: 6px;
  font-weight: 700;
}
/* Der Titel traegt die Boxfarbe, nicht die aus der strong-Regel oben */
.atm-merke       > strong:first-child { color: color-mix(in srgb, var(--cf-merke) 68%, #1a1400); }
.atm-tipp        > strong:first-child { color: color-mix(in srgb, var(--cf-tipp)  75%, #001208); }
.atm-quiz        > strong:first-child { color: var(--cf-quiz); }
.atm-aufgabe     > strong:first-child { color: var(--cf-aufgabe, var(--cf-tipp)); }

/* Klinik: Titel-Überschrift aus der Referenz */
.atm-klinik > strong:first-child, .atm-klinik > h4:first-child {
  display: block;
  margin: 0 0 8px;
  font-size: 0.9em;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--cf-klinik);
}

/* Info-Box */
.atm-info {
  background: #e8f0f8;
  border-left: 5px solid #4682b4;
  padding: 14px 18px;
  border-radius: 4px;
  margin: 18px 0;
}
.atm-info > strong:first-child, .atm-info > h4:first-child {
  display: block;
  color: #2c5a8a;
  margin: 0 0 8px;
  font-weight: 700;
  font-size: 0.95em;
}

/* ── Semantisch fixierte Lernboxen (Farbe unabhängig vom Theme) ─── */

/* Lernziele (grün) */
.atm-lernziele {
  background: #eaf5ee;
  border-left: 5px solid #2c7a5b;
  padding: 14px 18px;
  border-radius: 4px;
  margin: 20px 0;
}
.atm-lernziele > strong:first-child {
  display: block;
  color: #2c7a5b;
  font-weight: 700;
  margin-bottom: 8px;
  font-size: 1em;
}
.atm-lernziele ul { margin: 4px 0; padding-left: 1.4em; }
.atm-lernziele li { margin: 4px 0; }

/* Eselsbrücke (gelb) */
.atm-eselsbruecke {
  background: #fff8dc;
  border-left: 5px solid #d4a017;
  padding: 12px 16px;
  border-radius: 4px;
  margin: 18px 0;
}
.atm-eselsbruecke > strong:first-child { color: #8a6a0a; }

/* Reflexion (blau) */
.atm-reflexion {
  background: #f0f5fa;
  border-left: 5px solid #4682b4;
  padding: 12px 16px;
  border-radius: 4px;
  margin: 18px 0;
}
.atm-reflexion > strong:first-child {
  display: block;
  color: #2c5a8a;
  font-weight: 700;
  margin-bottom: 6px;
}

/* ── Muskeldatenblatt ──────────────────────────────────────────────── */
.atm-muskel {
  background: #f4f7fa;
  border: 1px solid #ccd6e0;
  border-radius: 6px;
  padding: 14px 18px;
  margin: 16px 0;
}
.atm-muskel h4 {
  color: var(--cf-primary, #1e5b8a);
  margin: 0 0 10px;
  font-size: 1.05em;
  font-weight: 700;
}
.atm-muskel dl {
  margin: 0;
  display: grid;
  grid-template-columns: 130px 1fr;
  gap: 4px 12px;
}
.atm-muskel dt { font-weight: 600; color: #2c4a6b; }
.atm-muskel dd { margin: 0; }

/* ── Tabelle (atm-tabelle) ─────────────────────────────────────────── */
table.atm-tabelle { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 0.95em; }
table.atm-tabelle th,
table.atm-tabelle td { border: 1px solid #ccd6e0; padding: 8px 12px; text-align: left; vertical-align: top; }
table.atm-tabelle th { background: var(--cf-primary, #1e5b8a); color: #fff; font-weight: 600; }
table.atm-tabelle tr:nth-child(even) td { background: rgba(0,0,0,0.025); }

/* ── Lösung-Details (Aufgabe) ─────────────────────────────────────── */
details.atm-loesung {
  background: rgba(255,255,255,0.5);
  border: 1px solid var(--cf-aufgabe, var(--cf-tipp));
  border-radius: 4px;
  padding: 10px 14px;
  margin-top: 10px;
}
details.atm-loesung summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--cf-aufgabe, var(--cf-tipp));
  list-style: none;
}
details.atm-loesung summary::-webkit-details-marker { display: none; }
details.atm-loesung summary::before { content: "Lösung anzeigen ▸"; }
details.atm-loesung[open] summary::before { content: "Lösung verbergen ▾"; }
details.atm-loesung[open] summary { margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid rgba(0,0,0,0.1); }

/* ── Text-Block ──────────────────────────────────────────────────── */
.sb-text { margin: 8px 0 16px; line-height: var(--cf-line-height); }
.sb-text p, .sb-text div { margin: 0 0 8px; }
.sb-text strong { font-weight: 600; }

/* ── YouTube-Embed ───────────────────────────────────────────────── */
.sb-video { position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; margin: 16px 0; border-radius: 8px; }
.sb-video iframe { position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: none; }

/* ── Quiz-Blöcke ─────────────────────────────────────────────────── */
/* Selbsttest als umrandete Karte wie in der Vorlage, nicht als Randstreifen */
.sb-quiz { border: 2px solid var(--cf-quiz); background: var(--cf-quiz-bg); padding: 16px 20px; margin: 24px 0; border-radius: 8px; }
.sb-q { margin: 0 0 14px; font-weight: 600; color: color-mix(in srgb, var(--cf-primary) 60%, var(--cf-ink, #101820)); }
.sb-opts { display: flex; flex-direction: column; gap: 8px; }
.sb-opt {
  text-align: left; padding: 10px 14px;
  border: 1.5px solid var(--cf-quiz); border-radius: 6px;
  background: transparent; color: inherit;
  cursor: pointer; font-size: inherit; font-family: inherit;
  transition: background 0.15s;
}
.sb-opt:hover:not(:disabled) { background: rgba(0,0,0,0.06); }
.sb-opt--ok { background: rgba(34,197,94,0.2) !important; border-color: #22c55e !important; }
.sb-opt--err { background: rgba(239,68,68,0.15) !important; border-color: #ef4444 !important; }
.sb-opt:disabled { cursor: default; }
.sb-tf { flex-direction: row; }
.sb-tf .sb-opt { flex: 1; text-align: center; }
.sb-submit {
  margin-top: 10px; padding: 8px 20px;
  background: var(--cf-quiz); color: #fff;
  border: none; border-radius: 6px;
  cursor: pointer; font-size: inherit; font-family: inherit;
}
.sb-submit:hover:not(:disabled) { opacity: 0.85; }
.sb-submit:disabled { opacity: 0.5; cursor: default; }
.sb-fb { margin-top: 12px; padding: 8px 14px; border-radius: 6px; font-weight: 600; }
.sb-fb--ok  { background: rgba(34,197,94,0.2);  color: #16a34a; }
.sb-fb--err { background: rgba(239,68,68,0.15); color: #dc2626; }
/* Tipp nach dem ersten Fehlversuch - bewusst weder gruen noch rot, die
   Frage ist noch offen. */
.sb-fb--tip { background: rgba(234,179,8,0.18); color: #92400e; }
.sb-sol { margin-left: 8px; color: #16a34a; font-weight: 600; }
/* Ziel eines Sprungs aus der Lernrückmeldung (Schritt 14c) */
.sb-quiz:focus { outline: 3px solid var(--cf-quiz); outline-offset: 3px; }
/* Lernrückmeldung (Schritt 14c): Ergebnis, Lernbereiche, Nachlesen, offen */
.sb-eval { border: 2px solid var(--cf-quiz); background: var(--cf-quiz-bg); padding: 16px 20px; margin: 24px 0; border-radius: 8px; }
.sb-eval-intro > :first-child { margin-top: 0; }
.sb-eval-note { margin: 8px 0; opacity: 0.85; }
.sb-eval-result { padding: 10px 14px; border-radius: 6px; background: rgba(34,197,94,0.14); margin: 4px 0 12px; line-height: 1.55; }
.sb-eval-h { margin: 18px 0 8px; font-size: 1em; }
.sb-eval-area { margin: 0 0 12px; }
.sb-eval-area-name { font-weight: 600; margin-bottom: 4px; }
.sb-eval-bar { display: flex; height: 12px; border-radius: 6px; overflow: hidden; background: #e6ebf0; }
.sb-eval-bar span { display: block; height: 100%; }
.sb-eval .s1 { background: #2c7a5b; }
.sb-eval .s2 { background: #7fbf9e; }
.sb-eval .s3 { background: #8aa4bf; }
.sb-eval .s0 { background: #e6ebf0; }
.sb-eval-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 4px; font-size: 0.9em; }
.sb-eval-key i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
.sb-eval-list { margin: 6px 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.sb-eval-jump { width: 100%; text-align: left; padding: 8px 12px; border: 1.5px solid var(--cf-quiz); border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.sb-eval-jump:hover { background: rgba(0,0,0,0.06); }
/* Freischaltbarer Inhalt, Verweis am Kapitelende, Kapitelstand (Schritt 14d).
   Ohne Skript bleibt der Inhalt sichtbar - gesperrt wird erst zur Laufzeit. */
.sb-lock-note { margin: 16px 0; padding: 10px 14px; border: 1.5px dashed rgba(0,0,0,0.25); border-radius: 6px; }
.sb-lock--closed .sb-lock-body { display: none; }
.sb-lock:not(.sb-lock--closed) .sb-lock-note { display: none; }
.sb-unlock-hint { margin: 28px 0 8px; padding: 10px 14px; border-left: 4px solid var(--cf-quiz); background: var(--cf-quiz-bg); border-radius: 4px; }
.sb-unlock-hint p { margin: 0; }
.sb-unlock-done, .sb-unlock-hint--done .sb-unlock-wait { display: none; }
.sb-unlock-hint--done .sb-unlock-done { display: block; }
/* Wiederholen nach angesehener Lösung (Schritt 14e). Erscheint erst zur
   Laufzeit unter der Frage - im Paket selbst steht nichts davon. */
.sb-retry { margin: 10px 0 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sb-retry-done { color: #2c7a5b; font-weight: 600; }
.sb-goto { margin-left: 6px; padding: 2px 10px; border: 1.5px solid var(--cf-quiz); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 0.9em; cursor: pointer; }
.sb-goto:hover { background: rgba(0,0,0,0.06); }
.cf-toc-tasks { padding-left: 8px; font-size: 0.8em; opacity: 0.7; white-space: nowrap; }
.cf-toc-tasks--done { color: #16a34a; opacity: 1; font-weight: 600; }
/* Begruendung/Rueckmeldung (Schritt 14a) - eigener Absatz unter der
   Kopfzeile, in normaler Schriftstaerke, damit "Richtig/Falsch" die
   Kopfzeile bleibt und der erklaerende Text nicht mitschreit. */
.sb-fb-detail { display: block; margin-top: 6px; font-weight: 400; line-height: 1.55; }
.sb-fb-detail p:first-child { margin-top: 0; }
.sb-fb-detail p:last-child  { margin-bottom: 0; }
[hidden] { display: none !important; }
.sb-blank {
  border: 1.5px solid var(--cf-quiz); border-radius: 4px;
  padding: 2px 8px; font-size: inherit; font-family: inherit;
  background: transparent; color: inherit;
}
.sb-blank--ok  { border-color: #22c55e; background: rgba(34,197,94,0.1); }
.sb-blank--err { border-color: #ef4444; background: rgba(239,68,68,0.1); }
select.sb-blank { padding: 4px 8px; cursor: pointer; min-width: 120px; }
.sb-match { width: 100%; border-collapse: collapse; }
.sb-match td { padding: 8px 12px; border-bottom: 1px solid rgba(0,0,0,0.08); }
.sb-match select { padding: 4px 8px; border: 1.5px solid var(--cf-quiz); border-radius: 4px; font-size: inherit; font-family: inherit; background: transparent; color: inherit; cursor: pointer; }
.sb-solution { margin-top: 12px; }
.sb-solution summary { cursor: pointer; color: var(--cf-quiz); font-weight: 600; }
.sb-hs-wrap { position: relative; display: block; }
.sb-hs-dot {
  position: absolute; transform: translate(-50%, -50%);
  width: 28px; height: 28px; border-radius: 50%;
  background: var(--cf-quiz); color: #fff;
  border: 2px solid rgba(255,255,255,0.7);
  cursor: pointer; font-size: 11px; font-weight: 700;
  display: flex; align-items: center; justify-content: center;
  transition: transform 0.15s;
}
.sb-hs-dot:hover:not(:disabled) { transform: translate(-50%,-50%) scale(1.15); }
.sb-hs-dot.sb-opt--ok  { background: #22c55e; }
.sb-hs-dot.sb-opt--err { background: #ef4444; }
.sb-hs-dot:disabled { cursor: default; }

/* ── Checkliste zum Abhaken ──────────────────────────────────────── */
.sb-check {
  /* Grundfarbe statt Tipp-Farbe: der Reader überschreibt --cf-tipp-bg,
     nicht aber --cf-tipp – Rand und Fläche liefen sonst auseinander. */
  border-left: 4px solid var(--cf-primary);
  background: rgba(127,127,127,0.10);
  padding: 16px 20px; margin: 16px 0; border-radius: 0 8px 8px 0;
  transition: border-color 0.2s;
}
.sb-check--done { border-left-color: #22c55e; }
.sb-check-title { margin: 0 0 10px; font-weight: 600; }
.sb-check-list  { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.sb-check-label {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 6px 8px; border-radius: 6px; cursor: pointer;
  transition: background 0.15s, opacity 0.15s;
}
.sb-check-label:hover { background: rgba(0,0,0,0.05); }
.sb-check-box {
  width: 17px; height: 17px; margin: 2px 0 0; flex: 0 0 auto;
  accent-color: var(--cf-primary); cursor: pointer;
}
.sb-check-text { flex: 1; }
.sb-check-label--done .sb-check-text { opacity: 0.55; text-decoration: line-through; }
.sb-check-count { margin: 10px 0 0; font-size: 0.85em; opacity: 0.65; }
.sb-check--done .sb-check-count { opacity: 1; color: #16a34a; font-weight: 600; }
@media print {
  .sb-check-label--done .sb-check-text { text-decoration: none; opacity: 1; }
}

/* ── Nav-Buttons ─────────────────────────────────────────────────── */
.cf-nav-btn { color: var(--cf-nav-text); text-decoration: none; padding: 6px 16px; border-radius: 6px; background: rgba(255,255,255,0.12); transition: background 0.15s; }
.cf-nav-btn:hover { background: rgba(255,255,255,0.22); }
.cf-nav-progress { font-size: 13px; opacity: 0.8; }
.cf-nav--foot { margin-top: 48px; border-radius: 10px; }

/* ── Deckblatt ───────────────────────────────────────────────────── */
.cf-hero {
  /* Zwei Ebenen: Theme-Farbe unten, Licht/Schatten-Verlauf darüber.
     So entsteht Tiefe, ohne eine zweite Farbe im Theme zu brauchen. */
  background: linear-gradient(140deg, rgba(255,255,255,0.16) 0%,
                                      rgba(255,255,255,0) 42%,
                                      rgba(0,0,0,0.42) 100%),
              var(--cf-nav-bg);
  color: var(--cf-nav-text);
  padding: 52px 0 40px;
  border-radius: 0 0 20px 20px;
  position: relative;
  overflow: hidden;
}
/* Zwei dezente Ringe als Tiefenwirkung */
.cf-hero::before, .cf-hero::after {
  content: ''; position: absolute; border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.10); pointer-events: none;
}
.cf-hero::before { right: -70px; top: -90px;    width: 280px; height: 280px; }
.cf-hero::after  { right: 60px;  bottom: -110px; width: 200px; height: 200px; }

.cf-hero-inner { max-width: var(--cf-max-width); margin: 0 auto; padding: 0 32px; position: relative; z-index: 1; }

.cf-hero-label {
  display: inline-block; margin-bottom: 18px; padding: 5px 13px;
  border-radius: 99px; background: rgba(255,255,255,0.14);
  font-size: 11px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase;
}
.cf-hero-eyebrow { margin: 0 0 6px; font-size: 12.5px; letter-spacing: 0.08em;
  text-transform: uppercase; opacity: 0.72; }
.cf-hero-title {
  margin: 0 0 14px; color: inherit; font-weight: 600;
  font-size: clamp(26px, 4.2vw, 40px); line-height: 1.18;
}
.cf-hero-lead { margin: 0; max-width: 620px; font-size: 1.02em; opacity: 0.85; }

.cf-hero-meta { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
.cf-chip {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 12px; border-radius: 99px;
  background: rgba(255,255,255,0.11); border: 1px solid rgba(255,255,255,0.17);
  font-size: 12.5px;
}

/* ── Fortschrittsleiste ──────────────────────────────────────────── */
.cf-progress {
  position: sticky; top: 0; z-index: 50;
  background: var(--cf-bg); border-bottom: 1px solid rgba(0,0,0,0.10);
  padding: 10px 0;
}
.cf-progress-inner {
  max-width: var(--cf-max-width); margin: 0 auto; padding: 0 32px;
  display: flex; align-items: center; gap: 16px;
}
.cf-progress-track {
  flex: 1; height: 7px; border-radius: 99px; overflow: hidden;
  background: rgba(0,0,0,0.10);
}
.cf-progress-fill {
  height: 100%; width: 0%; border-radius: 99px;
  background: var(--cf-primary); transition: width 0.4s ease;
}
.cf-progress-label {
  font-size: 12px; white-space: nowrap; opacity: 0.65;
  font-variant-numeric: tabular-nums;
}

/* ── Ablaufübersicht ─────────────────────────────────────────────── */
.cf-toc {
  margin: 24px 0 32px; padding: 22px 24px;
  background: rgba(0,0,0,0.02); border: 1px solid rgba(0,0,0,0.09);
  border-radius: 10px;
}
.cf-toc--compact { margin: 16px 0 24px; padding: 12px 14px; }
.cf-toc-title { margin: 0 0 4px; font-size: 1.15em; }
.cf-toc-hint  { margin: 0 0 14px; font-size: 0.85em; opacity: 0.6; }
.cf-toc-list  { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
@media (min-width: 640px) { .cf-toc-list { grid-template-columns: 1fr 1fr; } }

.cf-toc-item {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: 8px;
  color: var(--cf-text); text-decoration: none; font-size: 0.9em;
  transition: background 0.15s ease;
}
.cf-toc-item:hover { background: rgba(0,0,0,0.05); }
.cf-toc-item--current { background: rgba(0,0,0,0.06); font-weight: 600; }
.cf-toc-num {
  flex-shrink: 0; width: 26px; height: 26px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--cf-primary); color: #fff; font-size: 11px; font-weight: 700;
}
.cf-toc-text  { flex: 1; }
.cf-toc-check { margin-left: auto; opacity: 0.25; font-size: 15px; }
.cf-toc-item--done .cf-toc-check { opacity: 1; color: var(--cf-tipp, var(--cf-primary)); }

/* ── Kapitel-Badge ───────────────────────────────────────────────── */
.cf-chapter-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.cf-badge {
  padding: 5px 12px; border-radius: 99px;
  background: var(--cf-primary); color: #fff;
  font-size: 11.5px; font-weight: 700; letter-spacing: 0.05em;
}
.cf-chapter-time {
  padding: 5px 12px; border-radius: 99px;
  background: rgba(0,0,0,0.05); font-size: 12px; opacity: 0.75;
}
.cf-chapter-title { margin: 8px 0 16px; }

/* ── Punktestand ─────────────────────────────────────────────────── */
.cf-score {
  position: fixed; right: 20px; bottom: 20px; z-index: 60;
  display: flex; align-items: center; gap: 8px;
  padding: 10px 18px; border-radius: 99px;
  background: var(--cf-primary); color: #fff;
  font-size: 13.5px; box-shadow: 0 4px 18px rgba(0,0,0,0.22);
  transition: transform 0.25s ease;
}
.cf-score-label { opacity: 0.85; }
.cf-score--pulse { transform: scale(1.08); }

@media (max-width: 700px) {
  .cf-hero { padding: 36px 0 28px; }
  .cf-hero-inner, .cf-progress-inner { padding: 0 20px; }
  .cf-container { padding: 24px 20px; }
  .cf-score { right: 12px; bottom: 12px; padding: 8px 14px; font-size: 12.5px; }
}

@media print {
  .cf-progress, .cf-score, .cf-nav, .cf-toc-check { display: none !important; }
  .cf-hero { background: none; color: inherit; border-radius: 0; }
  .cf-hero::before, .cf-hero::after { display: none; }
}
`;

// ── Reader-CSS (nur Web-Export) ───────────────────────────────────────
const READER_CSS = `

/* ═══════════════════════════════════════════════════
   ScriptBase Web Reader
   ═══════════════════════════════════════════════════ */

/* ── Dark Mode ───────────────────────────────────── */
.sb-dark {
  --cf-bg:        #0f1117;
  --cf-text:      #dde1ec;
  /* Ueberschriften und strong mischen gegen --cf-ink. Auf dunklem Grund
     muss das aufhellen statt abdunkeln, sonst verschwindet der Text. */
  --cf-ink:       #eef2f8;
  --cf-nav-bg:    #141620;
  --cf-nav-text:  #dde1ec;
  --cf-merke-bg:  rgba(59,130,246,0.12);
  --cf-klinik-bg: rgba(239,68,68,0.12);
  --cf-tipp-bg:   rgba(245,158,11,0.12);
  --cf-quiz-bg:   rgba(139,92,246,0.12);
}

/* Auf dunklem Grund traegt --cf-primary zu wenig Kontrast fuer
   Ueberschrift und Unterstrich - beide werden aufgehellt. */
.sb-dark h1, .sb-dark h2, .sb-dark .cf-chapter-title {
  color: color-mix(in srgb, var(--cf-primary) 62%, #ffffff);
  border-color: color-mix(in srgb, var(--cf-primary) 62%, #ffffff);
}

/* Die semantisch fixierten Boxen bleiben auch im Dark Mode hell.
   Ihr Text muss deshalb dunkel bleiben, sonst steht Hell auf Hell. */
.sb-dark .atm-lernziele, .sb-dark .atm-eselsbruecke,
.sb-dark .atm-info,      .sb-dark .atm-reflexion,
.sb-dark .atm-muskel {
  color: #1c2530;
}
.sb-dark .atm-lernziele strong, .sb-dark .atm-eselsbruecke strong,
.sb-dark .atm-info strong,      .sb-dark .atm-reflexion strong,
.sb-dark .atm-muskel strong {
  color: #1e3a5b;
}
/* Die Tabelle hat keine eigene Flaeche, ihre Zellen bleiben also hell
   auf dunklem Grund. Nur der Zebraton muss sich umdrehen. */
.sb-dark table.atm-tabelle tr:nth-child(even) td { background: rgba(255,255,255,0.045); }
/* Die Titelzeile behaelt ihre Boxfarbe (schlaegt die Regel darueber) */
.sb-dark .atm-lernziele    > strong:first-child { color: #2c7a5b; }
.sb-dark .atm-eselsbruecke > strong:first-child { color: #8a6a0a; }
.sb-dark .atm-info         > strong:first-child { color: #2c5a8a; }
.sb-dark .atm-reflexion    > strong:first-child { color: #2c5a8a; }

/* ── Light Mode overrides (helle Hintergrundfarben) ── */
.sb-light {
  --cf-merke-bg:  rgba(59,130,246,0.09);
  --cf-klinik-bg: rgba(239,68,68,0.09);
  --cf-tipp-bg:   rgba(245,158,11,0.09);
  --cf-quiz-bg:   rgba(139,92,246,0.09);
}

/* ── Base ────────────────────────────────────────── */
.sb-page {
  min-height: 100vh;
  background: var(--cf-bg);
  color: var(--cf-text);
  font-family: var(--cf-font);
  transition: background 0.25s, color 0.25s;
}

/* ── Progress Bar ────────────────────────────────── */
.sb-progress-bar {
  position: fixed; top: 0; left: 0; right: 0; height: 3px;
  background: rgba(128,128,128,0.15); z-index: 200;
}
.sb-progress-fill {
  height: 100%; width: 0;
  background: var(--cf-primary);
  transition: width 0.5s cubic-bezier(.4,0,.2,1);
}

/* ── Header ──────────────────────────────────────── */
.sb-header {
  position: sticky; top: 3px; z-index: 190;
  background: var(--cf-nav-bg);
  color: var(--cf-nav-text);
  border-bottom: 1px solid rgba(128,128,128,0.1);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}
.sb-header-inner {
  max-width: 1200px; margin: 0 auto;
  padding: 0 24px; height: 54px;
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
}
.sb-header-brand { font-weight: 700; font-size: 16px; letter-spacing: -0.02em; }
.sb-header-home {
  color: var(--cf-nav-text); text-decoration: none;
  font-weight: 600; font-size: 15px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 380px;
  opacity: 0.9;
}
.sb-header-home:hover { opacity: 1; }
.sb-header-right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.sb-header-pager { font-size: 13px; opacity: 0.6; }

/* ── Icon-Buttons ────────────────────────────────── */
.sb-toc-toggle, .sb-theme-btn {
  background: rgba(255,255,255,0.1); border: none;
  color: var(--cf-nav-text);
  width: 34px; height: 34px; border-radius: 8px;
  cursor: pointer; font-size: 15px;
  display: flex; align-items: center; justify-content: center;
  transition: background 0.15s;
}
.sb-toc-toggle:hover, .sb-theme-btn:hover { background: rgba(255,255,255,0.18); }

/* ── Body Layout ─────────────────────────────────── */
.sb-body {
  display: flex;
  max-width: 1200px; margin: 0 auto;
  min-height: calc(100vh - 57px);
}

/* ── TOC Sidebar ─────────────────────────────────── */
.sb-toc {
  width: 244px; flex-shrink: 0;
  padding: 28px 0;
  border-right: 1px solid rgba(128,128,128,0.1);
  position: sticky; top: 57px;
  height: calc(100vh - 57px); overflow-y: auto;
}
.sb-toc-inner { padding: 0 12px; }
.sb-toc-header {
  font-size: 10px; font-weight: 700; letter-spacing: 0.08em;
  text-transform: uppercase; opacity: 0.38;
  margin-bottom: 10px; padding: 0 10px;
}
.sb-toc-item {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: 8px;
  color: inherit; text-decoration: none; font-size: 13.5px;
  margin-bottom: 2px; transition: background 0.12s; line-height: 1.35;
}
.sb-toc-item:hover { background: rgba(128,128,128,0.09); }
.sb-toc-item--active { background: rgba(128,128,128,0.12); font-weight: 600; }
.sb-toc-item--active .sb-toc-num { background: var(--cf-primary); color: #fff; }
.sb-toc-item--done   .sb-toc-num { background: #22c55e; color: #fff; }
.sb-toc-num {
  width: 22px; height: 22px; border-radius: 6px;
  background: rgba(128,128,128,0.14);
  display: flex; align-items: center; justify-content: center;
  font-size: 11px; font-weight: 700; flex-shrink: 0;
  transition: background 0.15s;
}

/* ── Haupt-Inhaltsbereich ────────────────────────── */
.sb-main { flex: 1; min-width: 0; padding: 48px 52px 96px; }
.sb-article { max-width: var(--cf-max-width, 720px); margin: 0 auto; }
.sb-article h1 {
  font-size: clamp(22px, 4vw, 32px);
  margin-bottom: 32px; line-height: 1.2; letter-spacing: -0.02em;
}

/* ── Kapitel-Navigation ──────────────────────────── */
.sb-chapter-nav {
  display: flex; justify-content: space-between; align-items: center;
  max-width: var(--cf-max-width, 720px); margin: 64px auto 0;
  padding-top: 32px; border-top: 1px solid rgba(128,128,128,0.1);
}
.sb-nav-btn {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 10px 22px; border-radius: 10px;
  background: var(--cf-primary); color: #fff;
  text-decoration: none; font-weight: 600; font-size: 14px;
  transition: opacity 0.15s, transform 0.12s;
}
.sb-nav-btn:hover { opacity: 0.88; transform: translateY(-1px); }
.sb-nav-btn--ghost {
  background: transparent; color: var(--cf-text);
  border: 1.5px solid rgba(128,128,128,0.2);
}
.sb-nav-btn--ghost:hover { background: rgba(128,128,128,0.07); transform: none; }

/* ── Index-Seite ─────────────────────────────────── */
.sb-index { max-width: 660px; margin: 0 auto; padding: 64px 24px 96px; }
.sb-index-hero { text-align: center; margin-bottom: 52px; }
.sb-index-title {
  font-size: clamp(28px, 6vw, 52px); font-weight: 800;
  color: var(--cf-primary); margin: 0 0 10px;
  line-height: 1.12; letter-spacing: -0.03em;
}
.sb-index-meta { font-size: 15px; opacity: 0.5; margin: 0; }

.sb-index-chapters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 40px; }
.sb-ch-item {
  display: flex; align-items: center; gap: 16px;
  padding: 16px 20px; border-radius: 14px;
  background: rgba(128,128,128,0.05);
  border: 1.5px solid rgba(128,128,128,0.1);
  color: inherit; text-decoration: none;
  transition: border-color 0.15s, background 0.15s, transform 0.15s;
}
.sb-ch-item:hover {
  border-color: var(--cf-primary);
  background: rgba(128,128,128,0.09);
  transform: translateX(4px);
}
.sb-ch-item--done .sb-ch-num   { background: #22c55e; color: #fff; }
.sb-ch-item--done .sb-ch-arrow { color: #22c55e; }
.sb-ch-num {
  width: 38px; height: 38px; border-radius: 10px;
  background: rgba(128,128,128,0.12);
  display: flex; align-items: center; justify-content: center;
  font-weight: 700; font-size: 14px; flex-shrink: 0;
  transition: background 0.15s;
}
.sb-ch-info { flex: 1; min-width: 0; }
.sb-ch-title { font-weight: 600; font-size: 15px; }
.sb-ch-arrow { opacity: 0.3; font-size: 18px; transition: opacity 0.15s; }
.sb-ch-item:hover .sb-ch-arrow { opacity: 0.7; }

.sb-start-btn {
  display: block; text-align: center;
  padding: 15px 32px; border-radius: 12px;
  background: var(--cf-primary); color: #fff;
  text-decoration: none; font-weight: 700; font-size: 16px;
  transition: opacity 0.15s, transform 0.15s; letter-spacing: 0.01em;
}
.sb-start-btn:hover { opacity: 0.9; transform: translateY(-2px); }

/* ── Responsive ──────────────────────────────────── */
@media (max-width: 800px) {
  .sb-toc {
    position: fixed; left: 0; top: 57px; bottom: 0;
    width: 272px; height: calc(100vh - 57px);
    background: var(--cf-bg);
    border-right: 1px solid rgba(128,128,128,0.15);
    box-shadow: 4px 0 24px rgba(0,0,0,0.12);
    transform: translateX(-100%);
    transition: transform 0.25s cubic-bezier(.4,0,.2,1);
    z-index: 180;
  }
  .sb-toc--open { transform: translateX(0); }
  .sb-main { padding: 28px 20px 64px; }
}
@media (min-width: 801px) { .sb-toc-toggle { display: none; } }
`;

/**
 * CSS für den Web-Export (Reader). Kombiniert Theme-Vars + BASE_CSS + READER_CSS.
 * @param {object} course
 * @returns {string}
 */
export function generateWebCSS(course) {
  return generateCSS(course) + READER_CSS;
}
