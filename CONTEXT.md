# CourseForge – Projekt-Kontext
> Diese Datei am Anfang JEDES neuen Chats einfügen.
> Sie ist die einzige Quelle der Wahrheit für dieses Projekt.

---

## Was ist CourseForge?

Browser-basiertes Autor-Tool für Moodle-Kurse.
- Läuft komplett lokal im Browser (keine Server, kein Backend, kein Login)
- HTML- oder SCORM-ZIP importieren (z.B. KI-Output) ODER komplett neu erstellen
- Inhalte visuell bearbeiten (Texte, Bilder, YouTube, Lern-Boxen)
- Fertige SCORM 1.2 ZIP exportieren → direkt in Moodle hochladbar
- Design anpassbar (Farben, Themes) pro Kurs
- Langfristig stabil: modular, kein Monolith, Moodle-Updates isoliert

## Kernproblem / Use-Case

KI-Tools (z.B. ChatGPT) generieren HTML/SCORM-Kursdateien als Rohdateien.
Nachträgliches Einfügen von Videos, Bildern oder strukturellen Änderungen
in diesen Rohdateien ist mühsam und fehleranfällig.
CourseForge ist der fehlende Schritt dazwischen:
Import → visuell bearbeiten → sauberes SCORM exportieren.

## Zielgruppe

Primär: Medizin-Lehrender (Uni/Klinik), kein Programmierer, arbeitet oft mit KI-generiertem Material
Sekundär: Kolleg:innen die Kurse bearbeiten sollen (muss Laien-bedienbar sein)

---

## Arbeitsgrundlage ab 2026-09-09

Ab hier gilt **`ARBEITSPLAN.md`** als verbindliche Ausführungsreihenfolge (16
Schritte, R1–R4), basierend auf **`APP_REVIEW_UND_AENDERUNGSPLAN.md`** (kritisches
Review + Befunde F01–F15 + Codeideen A–F) und `AGENT_UMSETZUNGSAUFTRAG.md`
(Umsetzungsauftrag für den Agenten). Diese drei Dateien sind absichtlich nicht
in `Dateien/`, da sie Planungsdokumente und kein Lehrmaterial sind.

Zu Beginn dieser Arbeit lagen bereits uncommittete Änderungen an `config.js`,
`core/course.js`, `design/renderer.js`, `design/themes.js`,
`exporter/block-to-html.js`, `i18n/{de,en,et}.js`, `importer/importer.js` und
`style.css` vor (siehe `git diff`) – als Ausgangsstand erhalten, nicht
zurückgesetzt.

Der Abschnitt „Aktueller Stand" unten (Stand 2026-04-30) beschreibt eine
frühere Zwischenphase und ist an zwei Stellen überholt (per Review F15
festgestellt): es sind **8 Themes**, nicht 7 (`design/themes.js`, `THEMES`-Objekt
zählt 8 Einträge); die Formatierungs-Toolbar nutzt weiterhin das veraltete
`document.execCommand` (`editor/format-toolbar.js:31`), **kein** TipTap – TipTap
war eine geplante, nie umgesetzte Entscheidung (siehe „Wichtige Entscheidungen").
Ein TipTap-Adapter ist weiterhin für Schritt 10 vorgesehen.

### Schritt 01 — Entwicklungs- und Prüfgrundlage (abgeschlossen 2026-09-09)

**Dateien:** `package.json`, `package-lock.json` (neu), `scripts/vendor-libs.js`
(neu), `vendor-loader.js` (neu), `vendor/` (neu, siehe `vendor/VERSIONS.md`),
`tests/` (neu, 5 Testdateien + `helpers/` + `fixtures/`), `index.html`,
`app.js`, `exporter/zip-builder.js`, `importer/importer.js`, `core/block-types.js`,
`.gitignore`.

**Verhalten:**
- `npm start` → `python3 -m http.server 8765 --bind 127.0.0.1`; App unter
  `http://127.0.0.1:8765`. `npm test` → `node --test` (Node ≥18, keine
  externen Testabhängigkeiten). `npm run vendor:update` erneuert `vendor/`
  aus den in `package.json` gepinnten Versionen.
- Lucide (`1.43.0`) und JSZip (`3.10.2`) sind fest gepinnt und liegen als
  vendorte Dateien unter `vendor/lucide/` bzw. `vendor/jszip/` – keine
  CDN-Anfrage mehr zur Laufzeit (Browser-Playwright-Test mit geblockten
  externen Requests bestätigt: Boot, Icon-Rendering und SCORM-Export
  funktionieren komplett offline).
- Neues `vendor-loader.js` (Repo-Root) ersetzt die zwei bisherigen,
  duplizierten JSZip-CDN-Lader (`exporter/zip-builder.js` und
  `importer/importer.js` hatten je eine eigene `loadJSZip()`-Funktion mit
  identischem CDN-Fallback) durch eine gemeinsame `loadJSZip()`/`loadLucide()`.
  `app.js#initApp()` ist jetzt async und awaited `loadLucide()`, bevor
  Topbar/Editor/Panel aufgebaut werden (vorher: synchrones `<script>`-Tag in
  `index.html`, das denselben Effekt nur zufällig durch Ladereihenfolge traf).
- **Beim Pinnen von Lucide gefunden und korrigiert:** Das Icon `"youtube"`
  existiert in Lucide 1.43.0 nicht mehr (Marken-Icons wurden aus der
  Bibliothek entfernt). `core/block-types.js` nutzt für den YouTube-Block
  jetzt `icon: "video"`. Alle anderen 25 im Code verwendeten Icon-Namen wurden
  einzeln gegen das gepinnte Bundle geprüft (siehe Playwright-Konsole:
  keine „icon name was not found"-Warnungen mehr).
- `tests/fixtures/sample-course.js`: synthetischer Kurs (3 Kapitel: Bild+Tabelle,
  10 gleich gewichtete MC-Fragen, Checkliste), gebaut aus den echten
  `core/`-Factories.
- `tests/*.test.js`: 17 Tests, davon 8 fest bestehend (Fixture-Konsistenz +
  heutiges Korrektverhalten) und 9 bewusst mit `{ todo: 'Fxx - wird in
  Schritt N behoben' }` markiert – sie reproduzieren real F01 (3×, Event-
  Attribute in Text/Lernbox/Tabellenzellen überleben den Export unverändert),
  F04 (1×, unbekannte Schema-Version ≡ „kein Projekt"), F06 (2×, 1/10 richtig
  ⇒ 100 %; „passed" wird zu „completed" überschrieben), F07 (1×,
  `cmi.interactions._count` wird beim Fortsetzen ignoriert) und F08 (1×,
  fehlgeschlagene `LMSInitialize` wird nicht geprüft). F06–F08 laufen über
  `tests/helpers/scorm-sandbox.js`, das den String aus
  `exporter/scorm-runtime.js` (kein Modul, sondern Laufzeit-Code für den
  exportierten Kurs) in einer `node:vm`-Sandbox mit SCORM-1.2-API-Attrappe
  ausführt. F09 (Reader-Fußnavigation) ist als Quelltext-Platzhaltertest
  markiert – ein `sandbox="allow-scripts"`-iframe-SecurityError lässt sich
  ohne echten Browser nicht zuverlässig reproduzieren; wird in Schritt 04
  durch einen echten Verhaltenstest ersetzt. `npm test` ist grün (Exit 0);
  jeder Fix in einem späteren Schritt entfernt das passende `todo` und macht
  den Test zur echten Regressionssicherung.

**Prüfung:** `npm test` (17/17, 0 unerwartete Fehler) und eine
Playwright-Browserprüfung (Boot, Icon-Rendering, Kapitel anlegen,
SCORM-Export mit blockierten externen Requests) manuell ausgeführt – siehe
Screenshots aus dieser Sitzung (nicht versioniert, da nur Ad-hoc-Beleg).

**Verbleibende Einschränkung:** Es existiert keine erreichbare
Moodle-Testinstanz in dieser Umgebung – die Moodle-Abnahme (siehe
„Testgrundlage" unten) bleibt bis zur Zwischenabnahme 1 offen dokumentiert,
wie in `ARBEITSPLAN.md` für diesen Fall vorgesehen. Reader-Navigation (F09),
Eingabesicherheit (F01/F03) und Bewertungslogik (F06–F08) sind zu diesem
Zeitpunkt absichtlich noch NICHT behoben, nur reproduzierbar gemacht – das
ist Aufgabe der Schritte 02–08.

### Schritt 02 — Projekte vor Überschreiben/fehlerhaften Importen schützen (abgeschlossen 2026-09-09)

**Dateien:** `core/schema.js`, `core/migrations.js` (neu), `core/state.js`,
`core/project-io.js`, `app.js`, `i18n/{de,en,et}.js`, `style.css`.

**Verhalten:**
- `core/schema.js#validateCourse(course)` prüft Struktur (Arrays, eindeutige
  IDs, bekannte Blocktypen) plus ein paar abstuzsichere Zahlenbereiche
  (`heading.level` 1–6, `quiz(_multi).correct` innerhalb der Options-Liste,
  Hotspot-Koordinaten 0–100). Optionale Felder (`design`/`scorm`/`pageChrome`)
  werden nur geprüft, wenn vorhanden – ein älterer, sonst gültiger Export darf
  daran nicht scheitern. Inhaltliche/pädagogische Prüfung (fehlende Assets,
  unbeantwortbare Fragen) bleibt bewusst `core/validation.js` in Schritt 12.
- `core/migrations.js#migrate(course, fromVersion)` hebt ein Dokument
  schrittweise auf `APP.schemaVersion`; aktuell nur Version 1 (= aktuell),
  der Mechanismus ist für den nächsten Breaking Change vorbereitet.
- `core/state.js#loadFromStorage()` liefert jetzt **immer ein Ergebnisobjekt**
  statt eines Booleans: `{status: 'empty'}`, `{status:'ok'|'migrated', course,
  migratedFrom}`, `{status:'unknown-version', raw, schemaVersion}` oder
  `{status:'corrupted', raw, reason, error?, errors?}`. Nur bei `'empty'` legt
  `app.js` automatisch einen neuen Kurs an. **Das behebt F04.**
- Neue Wiederherstellungsansicht (`app.js#showRecoveryView`, wiederverwendet
  die `.confirm-overlay`/`.confirm-dialog`-Optik der bestehenden Lösch-
  Bestätigung): zeigt bei `unknown-version`/`corrupted` eine Erklärung, einen
  aufklappbaren technischen Detailblock (Fehlerliste bzw. Grund) und zwei
  Aktionen – „Rohdaten als Datei sichern" (lädt den unveränderten
  `localStorage`-Rohstring herunter) und „Mit leerem Kurs neu beginnen"
  (erst danach wird `createCourse()` aufgerufen). Fokus liegt initial auf dem
  Download-Button; kein Escape-Shortcut, da es keinen "sicheren" Rückfallwert
  gibt, zu dem Escape sinnvoll zurückkehren könnte. Übersetzt in de/en/et
  (`recovery.*`-Schlüssel). Titel/Text werden vor dem Einfügen in `innerHTML`
  mit `escapeHTML()` behandelt, weil `schemaVersion` aus per Definition nicht
  vertrauenswürdigen (weil unbekannten/beschädigten) Rohdaten stammt.
- `core/project-io.js#loadProjectFromFile()` validiert `.sbcourse`-Dateien
  jetzt vollständig gegen `validateCourse()` (vorher nur ein grobes
  `course?.chapters`-Truthy-Check) und listet konkrete Fehler auf, statt den
  Kurs bei "sieht ungefähr richtig aus" zu übernehmen.

**Prüfung:** `npm test` (31 Tests: 23 bestehend, 8 weiterhin bewusst `todo`
für F01/F06–F09; die vier F04-Tests aus Schritt 01 sind jetzt echte,
bestehende Regressionstests, nicht mehr `todo`) + Playwright-Browserprüfung:
(a) `schemaVersion: 999` im Storage → Wiederherstellungsansicht erscheint,
Originaldaten bleiben im Storage unverändert, Fokus korrekt gesetzt, Download
funktioniert, „neu beginnen" überschreibt erst nach Klick; (b) strukturell
ungültiger Kurs (`chapters` kein Array) → gleiche Ansicht mit
`reason: invalid-schema` in den technischen Details; (c) normaler
Speichern-und-Neuladen-Ablauf (Titel + 2 Kapitel) weiterhin unverändert
funktionsfähig – keine Regression.

**Verbleibende Einschränkung:** Die "Import zunächst in einem getrennten
Entwurf prüfen"-Vorgabe ist für `.sbcourse`-Projektdateien umgesetzt
(validieren vor Aktivieren), NICHT für den ZIP-Importer
(`importer/importer.js`) – dessen Vorschau-/Berichtsystem ist explizit
Schritt 11. `core/schema.js` prüft weiterhin keine HTML-Inhalte auf
Sicherheit (das ist Schritt 03).

### Schritt 03 — Importiertes HTML und Medienreferenzen absichern (abgeschlossen 2026-09-09)

**Dateien:** `content/sanitize.js` (neu), `vendor/dompurify/` (neu vendort,
3.4.15), `editor/blocks.js`, `exporter/block-to-html.js`,
`importer/importer.js`, `core/project-io.js`, `config.js`, `app.js`,
`vendor-loader.js`, `i18n/{de,en,et}.js`, `style.css`.

**Verhalten:**
- `content/sanitize.js` ist die einzige Stelle, die Kursinhalte bereinigt:
  `sanitizeRichText()` (DOMPurify, Positivliste `p br strong em u s sub sup
  ul ol li a code blockquote span`, nur `href`/`title` als Attribute, ruft
  intern weiterhin `normalizeContent()` auf), `sanitizePlainText()` (keine
  Tags), `sanitizeUrl()` (nur `http(s):`, `data:image/`, relative Pfade, `#`
  – block.src/hotspot.src laufen jetzt darüber), sowie `sanitizeCourse()`
  (bereinigt rekursiv alle 23 Blocktypen anhand ihrer tatsächlichen
  Verwendung – z. B. `checkliste.title`/`zuordnung.right` als Rich-Text, weil
  Editor und Export sie schon vorher so behandelt haben, nicht weil das
  "logisch nahegelegen" hätte). DOMPurify braucht ein DOM: im Browser via
  `vendor-loader.js#loadDOMPurify()` (lokal aus `vendor/`, kein CDN), in
  Tests via `tests/helpers/dompurify-node.js` (jsdom – reine Testabhängigkeit,
  wird nie vendort/ausgeliefert). `app.js#initApp()` lädt DOMPurify VOR jedem
  UI-Aufbau und **hält den Start komplett an** (`showFatalError`,
  `app.fatal_sanitizer_missing`), falls das fehlschlägt – anders als bei
  Lucide gibt es hier keinen tolerierbaren Teilausfall.
- **Editor-Rendering** (`editor/blocks.js`): jede der ~20 Stellen, die
  `block.<feld>` per `innerHTML =` in den Editor schreibt, läuft jetzt durch
  `sanitizeRichText()`/`sanitizePlainText()` – unabhängig davon, wie der Wert
  ins Kursmodell gelangt ist (Alt-Daten aus localStorage vor diesem Fix
  eingeschlossen). Das erfüllt das Prüfkriterium wörtlich ("...im Editor UND
  Export...").
- **Einfügen/Paste** (`editor/blocks.js#onBlurSave`, gemeinsamer Commit-Punkt
  für praktisch alle contenteditable-Felder dieser Datei): neue
  `attachRichTextPaste()` ersetzt rohes Browser-Paste durch
  `execCommand('insertHTML', sanitizeRichText(html))` bzw. reines
  `insertText` für Klartext-Zwischenablage – verhindert, dass ein eingefügtes
  `<img onerror>` schon beim Einfügen (vor `blur()`) ausgelöst wird.
  `onBlurSave()` bereinigt zusätzlich beim Commit (deckt auch Drag&Drop von
  HTML ab). `execCommand` ist hier bewusst eine gezielte Übergangslösung
  (Cursor-Insertion), wird mit dem Rich-Text-Adapter in Schritt 10 ersetzt.
- **Projekt laden** (`core/project-io.js#loadProjectFromFile`): nach
  bestandener `validateCourse()`-Prüfung (Schritt 02) zusätzlich
  `sanitizeCourse()`, bevor `State.setCourse()` läuft.
- **Import** (`importer/importer.js#importZip`): `sanitizeCourse()`
  unmittelbar vor `State.setCourse()`. Neu: `config.js#IMPORT_LIMITS`
  (`maxFiles: 2000`, `maxUncompressedBytes: 200 MB`) – Datei-Anzahl wird
  sofort nach dem Einlesen der ZIP geprüft, die Gesamtgröße zusätzlich
  fortlaufend während des Entpackens (JSZips `entry._data.uncompressedSize`
  für eine schnelle Vorabschätzung, echte entpackte Bytes als harte Grenze).
  Bei Überschreitung: Meldung, sofortiger Abbruch, **kein**
  `State.setCourse()` – bestehendes Projekt bleibt unverändert.
- **Export** (`exporter/block-to-html.js`): zweite, unabhängige
  Verteidigungslinie – JEDES Feld, das roh in einen Tag-Body eingesetzt wird
  (auch `quiz.question`/`.options`, Tabellenzellen, Listen-Items, die vorher
  **gar nicht** durch `normalizeContent()` liefen), läuft jetzt durch
  `sanitizeRichText()`. `renderImage()`/`renderHotspot()` geben bei
  gefährlichem `src`-Schema `""` zurück (Bild entfällt), statt es escaped
  weiterzureichen.

**Prüfung:** `npm test` (45 Tests: 40 bestehend, 5 weiterhin `todo` für
F06–F09; alle 7 F01-Tests aus Schritt 01 sind jetzt echte bestehende Tests)
+ Playwright-Browserprüfung mit dem **exakten PoC aus dem Review**
(`.sbcourse` mit `<img onerror>` in `text.content`, per Drag&Drop geladen):
`window.SB_PWNED` bleibt `false`, der Editor zeigt kein `<img>`/`onerror`
mehr, `<strong>` bleibt erhalten, der tatsächlich heruntergeladene
SCORM-Export (ZIP entpackt und geprüft) enthält ebenfalls kein `onerror`.
Zusätzlich: ein reales 2001-Datei-ZIP wird mit korrekter Meldung abgelehnt,
das zuvor aktive Projekt bleibt dabei unverändert (Titel + Kapitelzahl
geprüft).

**Verbleibende Einschränkung:** Kein eigener SVG-Blocktyp existiert aktuell
(SVGs kommen nur als `<img src="...svg">`, laufen über `sanitizeUrl()`/den
Browser-Renderer, nicht über eine SVG-spezifische DOMPurify-Policy mit
`USE_PROFILES: {svg: true}}` – erst relevant, falls ein eigener
SVG-einbettender Blocktyp entsteht). Die Format-Toolbar
(`editor/format-toolbar.js`) nutzt weiterhin `execCommand` für Bold/Italic/etc.
– das ist unverändert Schritt 10.

### Schritt 04 — Defekte Reader-Navigation reparieren (abgeschlossen 2026-09-09)

**Datei:** `editor/reader.js` (vollständig neu strukturiert, gleiche Optik/CSS-Klassen).

**Verhalten:**
- Ersetzt den direkten `onclick="parent.document.getElementById(...).click()"`-
  Zugriff (F09: wirft im `sandbox="allow-scripts"`-iframe ohne
  `allow-same-origin` einen SecurityError, weil das srcdoc-Dokument eine
  opake Origin hat) durch eine schmale `postMessage`-Schnittstelle mit einer
  pro `openReader()`-Aufruf neu erzeugten Kanal-ID (`uid("reader")`).
  Eingehende Nachrichten werden nach drei Kriterien geprüft (die opake
  `"null"`-Origin allein ist nicht vertrauenswürdig, siehe Review
  Code-Idee E): Absenderfenster (`event.source === iframe.contentWindow`),
  passende Kanal-ID, und eine enge Positivliste erlaubter Aktionen
  (`navigate` mit `delta ∈ {-1,1}`, `close`) – kein generischer
  Befehls-/Codeaufruf.
- Scrollen-nach-oben läuft jetzt als Nachricht **vom Elternfenster zum
  Frame** (`iframe.contentWindow.postMessage(...)`), die ein kleines Inline-
  Script im srcdoc mit `window.scrollTo(...)` beantwortet – der vorherige
  `iframe.contentWindow.scrollTo(...)`-Aufruf aus dem Elternfenster wäre aus
  demselben Grund wie oben ein SecurityError gewesen.
- Neues Inline-Script im srcdoc dupliziert die Tastaturlogik (Escape/←/→)
  für den Fall, dass der Fokus im Frame liegt (vorher tot: der `keydown`-
  Listener hing nur auf `document` des Elternfensters, das bei Fokus im
  iframe keine Events mehr bekommt) und sendet dieselben `navigate`/`close`-
  Nachrichten wie die Fußnavigation-Buttons.
- `closeReader()` entfernt jetzt sowohl den `keydown`- als auch den neuen
  `message`-Listener und setzt den Fokus auf den auslösenden Button zurück
  (neuer `triggerEl`, standardmäßig `document.activeElement` beim Öffnen,
  in `initReaderButton` explizit der Reader-Button). `openReader()` schließt
  ein bereits offenes Overlay zuerst (`{ immediate: true }`, ohne
  Fade-Animation/Fokus-Rückgabe), bevor es ein neues aufbaut – verhindert
  doppelte Listener bei schnellem Mehrfachklick.
- **Selbst verursachter Folgefehler beim Implementieren, gefunden durch die
  Playwright-Prüfung (nicht durch den Node-Test):** die Kanal-ID wurde
  zunächst per `JSON.stringify(channelId)` in das doppelt-quotierte
  `onclick="..."`-Attribut eingesetzt – die dabei erzeugten eingebetteten
  `"`-Zeichen beendeten das Attribut vorzeitig und zerschossen das Parsen
  der gesamten srcdoc (beide `<script>`-Blöcke danach ungültig,
  `pageErrors: ["Unexpected end of input"]`, Fußnavigation faktisch
  wirkungslos). Behoben: in HTML-Attributen die rohe (garantiert
  alphanumerische, aus `uid()` stammende) ID in einfachen Anführungszeichen
  einsetzen, `JSON.stringify()` nur innerhalb des `<script>`-Textinhalts
  verwenden, wo keine Attribut-Quotierung im Spiel ist.

**Prüfung:** `npm test` (51 Tests: 47 bestehend, 4 weiterhin `todo` für
F06–F08; die F09-Tests aus Schritt 01 sind jetzt echte bestehende Tests,
als Statik-Prüfung bewusst beibehalten – siehe Testdatei-Kommentar für die
Begründung, warum eine jsdom-Verhaltensprüfung hier unzuverlässig wäre) +
Playwright-Browserprüfung mit einem echten 3-Kapitel-Kurs: untere
Fußnavigation (der ursprünglich defekte Fall) UND obere Navigation
navigieren korrekt weiter; Escape schließt den Reader auch wenn der Fokus
zuvor per Klick in den Frame gesetzt wurde; Fokus kehrt danach nachweislich
zum Reader-Button zurück; zweifaches Öffnen erzeugt genau ein Overlay und
genau eine Navigation pro Klick (keine doppelten Listener); durchgehend
`consoleErrors: []` und `pageErrors: []`.

**Verbleibende Einschränkung:** keine bekannt für diesen Schritt. Die
Reader-Vorschau nutzt weiterhin ein eigenes CSS/Seitenlayout statt des
gemeinsamen Exportrenderers – das bleibt Schritt 07/12 (F11).

### Schritt 05 — Große Kurse zuverlässig speichern (abgeschlossen 2026-09-09)

**Dateien:** `storage/database.js`, `storage/assets.js`, `storage/projects.js`
(alle neu); `core/state.js`, `core/project-io.js` (beide grundlegend
überarbeitet); `importer/importer.js`, `exporter/exporter.js`,
`exporter/web-exporter.js`, `editor/blocks.js`, `editor/reader.js`,
`content/sanitize.js`, `app.js`.

**Verhalten:**
- `storage/database.js`: dünner IndexedDB-Wrapper, drei Object-Stores
  (`documents`, `assets`, `recovery`). `resetForTests()` nur für Tests.
- `storage/assets.js`: Bildblöcke (`image.src`, `hotspot.src`) referenzieren
  jetzt `asset:<id>` statt einer eingebetteten Data-URI; die Bytes liegen als
  Blob in IndexedDB. Kernfunktionen: `putAsset`/`getAssetBlob`/`deleteAsset`,
  `dataUrlToAsset()` (Migration), `getAssetObjectURL()` (gecachte `blob:`-URL
  fürs Editor-Rendering), `convertCourseDataUrisToAssets()` (Kurs-weite
  Umwandlung nach Import/beim Laden alter Projekte), `extractCourseAssetsForExport()`
  (schreibt `../assets/<id>.<ext>`-Pfade für SCORM-/Web-Export und liefert
  die Blobs zum Einpacken), `resolveBlockAssetsForPreview()`/
  `resolveChapterAssetsForPreview()` (für die Reader-Vorschau: `asset:` → `blob:`).
- `core/state.js`: `persist()`/`loadFromStorage()` sind jetzt async und
  schreiben/lesen über `storage/projects.js` (IndexedDB) statt
  `localStorage`. `update()`/`setCourse()`/`undo()`/`redo()`/`setActiveChapter()`
  bleiben bewusst SYNCHRON (Dutzende Aufrufer erwarten Fire-and-Forget) -
  der eigentliche Schreibvorgang läuft in einer verketteten
  `persistChain` im Hintergrund (`schedulePersist()`), die nach Abschluss
  erneut `emit()` auslöst, damit die Statusleiste den tatsächlichen
  Speicherstatus zeigt, nicht nur den Stand zum Zeitpunkt der Änderung.
  Neu: `flushPersist()` (auf die aktuelle Schreib-Kette warten - für Tests
  und künftig Schritt 06 "vor Export/Projektwechsel ausstehende Eingaben
  ausdrücklich übernehmen"). **Einmalige Legacy-Migration:** ist IndexedDB
  leer, aber ein alter `localStorage`-Eintrag vorhanden, wird dieser wie ein
  ganz normales geladenes Dokument behandelt (inkl. Schema-Prüfung/Migration
  aus Schritt 02), zusätzlich laufen seine Bild-Data-URIs durch
  `convertCourseDataUrisToAssets()`; der alte `localStorage`-Eintrag wird
  erst nach erfolgreichem IndexedDB-Schreiben gelöscht ("vor Aktivierung
  prüfen", wie schon in Schritt 02). Bei `unknown-version`/`corrupted`
  (egal ob IndexedDB- oder Legacy-Ursprung) wird zusätzlich ein
  Wiederherstellungs-Snapshot im `recovery`-Store gesichert - die Rohdaten
  bleiben dadurch auch abrufbar, wenn der Download-Moment aus der
  Wiederherstellungsansicht (Schritt 02) verpasst wird.
- `core/project-io.js`: `.sbcourse` ist jetzt standardmäßig ein
  **ZIP-Container (v2)** - `document.json` + `assets/<id>.<ext>` (Asset-IDs
  bleiben unverändert, keine Pfad-Umschreibung nötig, anders als beim
  SCORM-/Web-Export). Format wird an den ersten zwei Bytes ("PK") erkannt,
  nicht an der Dateiendung. Alte v1-Dateien (reines JSON, eingebettete
  Data-URIs) werden weiterhin gelesen und beim Laden automatisch über
  `convertCourseDataUrisToAssets()` migriert.
- `importer/importer.js`: nach dem (unverändert synchronen) HTML-Parsing
  läuft `convertCourseDataUrisToAssets()` einmalig auf dem fertigen
  Kursobjekt - der komplexe rekursive Parser selbst bleibt synchron/
  unangetastet, um das Risiko eines tiefen Async-Umbaus zu vermeiden.
- `exporter/exporter.js` + `exporter/web-exporter.js`: rufen vor dem
  Seitenbau `extractCourseAssetsForExport()` auf und arbeiten danach mit dem
  zurückgegebenen `resolvedCourse` (Original bleibt unverändert).
- `editor/blocks.js`: Bild-Upload (Dateiauswahl UND Drag&Drop) speichert das
  `File` (ist bereits ein `Blob`) direkt per `putAsset()` statt es über
  `FileReader.readAsDataURL()` zu schleifen. Neue `resolveImgSrc()`-Hilfsfunktion
  löst `asset:`-Referenzen beim Rendern asynchron zu einer `blob:`-URL auf
  (Bild bleibt bis dahin ohne `src`, kein kaputtes Symbol).
- `editor/reader.js`: `renderChapter()` ist jetzt async und ruft
  `resolveChapterAssetsForPreview()` auf, bevor `blockToHTML()` läuft - sonst
  wären Bilder in der Vorschau leer geblieben (siehe Bugfund unten). Eine
  Race-Guard-Prüfung verhindert einen veralteten Render, falls währenddessen
  weiternavigiert oder der Reader geschlossen wurde.
- Neue Testabhängigkeiten (nur Tests, nie vendort/ausgeliefert):
  `fake-indexeddb` (IndexedDB unter Node, siehe `tests/helpers/indexeddb-node.js`).

**Beim Implementieren gefundener und behobener Bug (durch die reale
14,7-MB-Testdatei aufgedeckt, nicht durch die zuerst geschriebenen
Unit-Tests):** `content/sanitize.js#sanitizeUrl()` kannte das neue
`asset:`-Schema nicht und leerte frisch von `convertCourseDataUrisToAssets()`
erzeugte Referenzen sofort wieder, weil `importer/importer.js` unmittelbar
danach `sanitizeCourse()` aufruft (Schritt 03), dessen Bild-Bereinigung durch
`sanitizeUrl()` läuft. Ergebnis vor dem Fix: alle 29 Bilder wurden korrekt als
Assets in IndexedDB gespeichert, aber jeder Blockverweis blieb `""`. Behoben
durch Aufnahme von `asset:` in die erlaubten Schemata (die assetId ist ein
reiner IndexedDB-Schlüssel ohne Pfad-/URL-Semantik, daher ungefährlich) plus
einen dedizierten Regressionstest, der genau diese Reihenfolge nachstellt.
Gefunden wurde das erst bei der Playwright-Prüfung mit der echten Datei - die
zuerst geschriebenen Unit-Tests für `convertCourseDataUrisToAssets()` allein
prüften nie die nachgelagerte `sanitizeCourse()`-Stufe.

**Prüfung:** `npm test` (76 Tests: 72 bestehend, 4 weiterhin `todo` für
F06–F08) + ausführliche Playwright-Browserprüfung mit der realen, im
Prüfkriterium genannten Datei `Dateien/anatomie_huefte_knie_SCORM.zip`
(14,7 MB, 12 Kapitel, 402 Blöcke, 29 Bilder) - siehe Status-Zeile in
ARBEITSPLAN.md für die Kurzfassung. Zusätzlich geprüft: normaler
Speichern-und-Neuladen-Ablauf ohne Bilder funktioniert weiterhin (keine
Regression); der Dokument-Anteil in IndexedDB liegt nach dem Import bei
rund 118 KB statt vormals ~23,4 MB in einem einzigen localStorage-Wert.

**Verbleibende Einschränkung:** Verwaiste Assets (z.B. nach dem Ersetzen
eines Bildes) werden nicht automatisch aus IndexedDB entfernt - Garbage
Collection/Verwendungsnachweis ist Schritt 13 ("Mediathek mit
Verwendungsnachweis"). Die Speicherzustände selbst sind weiterhin nur
`ok`/`error` (kein eigenes "wird gespeichert"); Debounce/Batching der
Schreibvorgänge und feinere UI-Zustände sind Schritt 06. Ein
`beforeunload`-Schutz gegen einen Tab-Schluss während eines noch laufenden
Schreibvorgangs existiert noch nicht (ebenfalls Schritt 06: "vor Export,
Projektwechsel und Vorschau ausstehende Eingaben ausdrücklich übernehmen").

### Schritt 06 — Autosave, Fokus und Undo/Redo verbessern (abgeschlossen 2026-09-09)

**Dateien:** `core/state.js`, `editor/editor.js`, `editor/blocks.js`, `app.js`,
`flush-pending.js` (neu), `core/project-io.js`, `exporter/exporter.js`,
`exporter/web-exporter.js`, `editor/reader.js`, `i18n/{de,en,et}.js`, `style.css`.

**Verhalten:**
- **F03 behoben** ("Text kann trotz Speicheranzeige noch ungesichert sein"):
  neues `State.updateBlockQuiet(chapterId, blockId, patch, {historyGroup})` -
  patcht das Kursmodell SOFORT bei jedem `input`-Event (nicht erst bei
  `blur`), OHNE die allgemeinen `subscribe()`-Abonnenten zu benachrichtigen.
  `State.getCourse()` ist dadurch waehrend des Tippens immer aktuell.
- **F12 behoben** ("jede Aenderung baut den gesamten Editor neu"): weil
  `updateBlockQuiet()` KEIN `emit()` ausloest, rendert `editor/editor.js`
  waehrend des Tippens ueberhaupt nicht neu - das kontenteditable-Feld
  bleibt genau das DOM-Element, das der Browser sowieso schon korrekt
  anzeigt. Erst `blur` loest per `onUpdate(patch, {quiet:false})` den
  finalen, voll reaktiven `State.update()` aus (Sidebar/Statusleiste/etc.
  aktualisieren sich dann normal, aber der Fokus ist zu diesem Zeitpunkt
  ohnehin schon woanders).
- `editor/blocks.js#onBlurSave()`: `input` → `fn({quiet:true})`, `blur` →
  bereinigen + `fn({quiet:false})`. Alle ~20 Aufrufer der Datei (Text,
  Tabellen, Quiz-Optionen, Checkliste, Zuordnung, ...) geben ihren Patch
  jetzt inklusive `opts` weiter statt es zu verschlucken.
- **Undo-Gruppierung**: `core/state.js` fuehrt Undo-Gruppen per Schluessel
  (`<blockId>:<Feldname(n)>`) - aufeinanderfolgende stille Patches derselben
  Gruppe teilen sich EINEN Undo-Schnappschuss, solange keine 800 ms Pause
  bzw. kein Gruppenwechsel dazwischenkommt. Der abschliessende
  `blur`-Commit nutzt denselben Gruppenschluessel (kein zusaetzlicher
  Undo-Schritt) und schliesst die Gruppe danach explizit
  (`State.endHistoryGroup()`), damit ein spaeteres erneutes Bearbeiten
  desselben Feldes wieder einen neuen Schritt bekommt. Medien-Snapshots
  sind bereits seit Schritt 05 leicht (nur `asset:<id>`-Referenzen, keine
  eingebetteten Data-URIs mehr in `undoStack`/`redoStack`).
- **Speicherzustaende**: `saveState.status` ist jetzt `'dirty'|'saving'|
  'saved'|'error'` (vorher nur `ok`/nicht `ok`; `ok` bleibt als abwaerts-
  kompatibles Ableitungsfeld erhalten). Ein `revision`/`savedRevision`-Zaehler
  verhindert eine veraltete "gespeichert"-Meldung, falls waehrend eines
  laufenden Schreibvorgangs schon die naechste Aenderung passiert ist - dann
  bleibt der Status bewusst `dirty`. Neuer, von `subscribe()` unabhaengiger
  Kanal `State.subscribeSaveState()`, damit die Statusleiste (`app.js`)
  Uebergaenge auch dann mitbekommt, wenn sich der Kursinhalt selbst gerade
  nicht aendert (z.B. "saving" → "saved" nach Abschluss des verzoegerten
  Schreibvorgangs). Neue i18n-Schluessel `app.status_dirty`/`app.status_saving`.
- **Debounced Persist**: `schedulePersist()` schreibt nicht mehr sofort bei
  jeder Aenderung, sondern erst nach 400 ms Ruhe (`DEBOUNCE_MS`) - viele
  Tastendruecke loesen dadurch nur einen Schreibvorgang aus. Neues
  `State.flushPersist()` erzwingt sofortiges Schreiben (fuer Tests und die
  folgenden Fluesse) und wartet den tatsaechlichen Abschluss ab.
- **Ausstehende Eingaben vor kritischen Aktionen**: neues Root-Modul
  `flush-pending.js` (bewusst NICHT unter `core/`, siehe Architekturprinzip 4
  - `core/` kennt kein DOM) buendelt "blur + `flushPersist()`" zu
  `flushPendingEdits()`. Aufgerufen von `exporter/exporter.js`,
  `exporter/web-exporter.js` (ersetzt dort den vorherigen reinen
  Blur-ohne-Flush-Code) und `editor/reader.js#openReader()` (Vorschau).
  `core/project-io.js#saveProject()` macht dasselbe inline (kein Import aus
  core/ heraus in Richtung Root-Module).
- **Tab-Konflikterkennung**: `core/state.js` eroeffnet einen
  `BroadcastChannel('scriptbase-sync')` und sendet nach jedem erfolgreichen
  Save `{type:'saved', revision}`. Hat ein anderer Tab zu diesem Zeitpunkt
  selbst ungesicherte Aenderungen (`revision !== savedRevision`), wird
  `saveState.conflict = true` gesetzt. **Es wird nichts automatisch
  zusammengefuehrt oder ueberschrieben** - `app.js` zeigt stattdessen eine
  persistente Warnleiste ("in einem anderen Tab geaendert, bitte neu laden")
  mit Reload-/Ausblenden-Button (`State.dismissConflict()`).

**Beim Implementieren gefundener und behobener Bug (durch Playwright
aufgedeckt, nicht durch die zuvor gruenen Node-Unit-Tests):** der
`onUpdate`-Callback in `editor/editor.js#render()` war noch
`(patch) => patchBlock(chapter.id, block.id, patch)` - nur EIN Parameter,
das neue `opts`-Argument aus `editor/blocks.js` wurde dadurch still
verschluckt. Ergebnis: JEDER Tastendruck loeste weiterhin den vollen,
zerstoererischen `State.update()`-Pfad aus (`quiet` blieb immer `false`),
der komplette Editor wurde nach dem ERSTEN Zeichen neu aufgebaut und der
Fokus ging verloren - alle folgenden Zeichen liefen ins Leere. Die
Node-Unit-Tests waren gruen, weil sie `State.updateBlockQuiet()` direkt
aufriefen, ohne den (kaputten) Callback-Umweg ueber `editor.js`/`blocks.js`
zu nehmen. Behoben durch `(patch, opts) => patchBlock(chapter.id, block.id,
patch, opts)`. **Lehre:** ein Node-Test, der eine tiefer liegende Funktion
direkt aufruft, kann eine kaputte Verdrahtung in der UI-Schicht darueber
nicht erkennen - genau dafuer ist die Playwright-Pruefung da.
Zusaetzlich gefunden: ein offener `BroadcastChannel` haelt einen
Node-Prozess ohne `channel.unref()` unbegrenzt am Leben (in echten Browsern
irrelevant, dort gibt es dieses Konzept nicht) - ohne den Fix haengte sich
`npm test` nach Abschluss aller Tests auf, ohne jede Fehlermeldung.

**Prüfung:** `npm test` (86 Tests: 82 bestehend, 4 weiterhin `todo` für
F06–F08) + mehrere Playwright-Browserpruefungen: (a) zehn Zeichen am Stueck
in ein neues Text-Feld getippt, Cursor-Position nach jedem Zeichen geprueft
(1,2,3,...,10 - monoton steigend, kein Zuruecksetzen), Kursmodell zeigt den
vollen Text bereits WAEHREND des Tippens (`getSaveState().status ===
'dirty'`); (b) nach `blur` + `flushPersist()`: Inhalt korrekt uebernommen,
Status `'saved'`; (c) `Strg+Z` bei Fokus AUSSERHALB des Feldes (App-Verhalten
ueberlaesst Ctrl+Z waehrend des Tippens bewusst dem nativen Browser-Undo,
siehe `app.js`) nimmt die GESAMTE Tippsession in einem Schritt zurueck, nicht
zeichenweise; (d) Inhalt ohne jedes `blur` getippt, direkt geflusht und neu
geladen: vollstaendig vorhanden (exakter Wortlaut des Pruefkriteriums); (e)
zwei echte Browser-Tabs (gleicher Origin, gemeinsames IndexedDB/
BroadcastChannel): Tab A speichert waehrend Tab B eine eigene ungesicherte
Aenderung haelt → Tab B zeigt die Konfliktleiste zuverlaessig an.

**Verbleibende Einschränkung:** Die "stille" Rendering-Strategie ist
bewusst grober als eine vollstaendige gekeyte DOM-Rekonziliation ("Aktive
Bloecke anhand ihrer IDs erhalten" aus dem Arbeitsplan-Wortlaut): statt
gezielt NUR das fokussierte Feld beim Rebuild auszusparen, loest ein
stiller Patch ueberhaupt keinen Rebuild aus - andere UI (Sidebar-Titel-
Vorschau etc.) aktualisiert sich dadurch waehrend des Tippens nicht live,
sondern erst bei `blur`. Für die im Kriterium geforderte Cursor-/Auswahl-
Stabilitaet reicht das nachweislich aus; eine feinere, laufend aktualisierte
Rekonziliation waere ein spaeterer Ausbauschritt, kein bekannter Fehler.
Kein Mechanismus verhindert bisher einen Tab-Schluss waehrend eines noch
laufenden Schreibvorgangs (kein `beforeunload`-Hook) - bei einem harten
Abbruch mitten im (kurzen, 400 ms verzoegerten) Schreibfenster koennte der
allerletzte Tastendruck verloren gehen; das reine Schliessen nach Tippen
ohne Absturz ist durch (d) oben abgedeckt.

### Schritt 07 — Gemeinsamer Player, ein SCO pro Paket (abgeschlossen 2026-09-09)

**Dateien:** `player/renderer.js`, `player/navigation.js`, `player/player-runtime.js`
(alle neu); `exporter/exporter.js`, `exporter/manifest.js`,
`exporter/page-chrome.js`, `exporter/scorm-runtime.js`,
`exporter/progress-runtime.js`, `exporter/web-exporter.js`, `storage/assets.js`.

**Verhalten:**
- **F05 behoben** ("Manifest und interne Navigation passen nicht zusammen"):
  das SCORM-Paket hat jetzt genau EIN SCO (`index.html`, permanent). Kapitel
  sind `<article class="sb-chapter" data-chapter-id="..." data-index="...">`-
  Abschnitte INNERHALB dieser einen Seite, die `player/player-runtime.js`
  (neu, als `shared/player.js` ausgeliefert) ein-/ausblendet - keine
  Dateinavigation mehr, die SCORM-API-Sitzung bleibt über den ganzen Kurs
  hinweg bestehen.
- `exporter/manifest.js`: genau eine `<resource type="webcontent"
  adlcp:scormtype="sco" href="index.html">` mit allen anderen Dateien
  (shared/*, assets/*) als `<file>`-Abhängigkeiten. Die Manifest-ID leitet
  sich von `course.id` ab, nicht vom (änderbaren) Kurstitel.
- `exporter/scorm-runtime.js`: Lesezeichen laufen jetzt über eine stabile
  Kapitel-ID (`window.SB.bookmarkChapter(id)`/`getBookmarkedChapterId()`)
  statt eines Dateinamens - kein `location.replace()`-Sprung mehr nötig
  (es gibt nur noch eine Seite). Der bisherige Sitzungsschutz-Umweg über
  `sessionStorage`/`data-index === "1"` (nötig, um Redirect-Schleifen
  zwischen Dateien zu vermeiden) entfällt ersatzlos.
- `exporter/progress-runtime.js`: `window.SB_PROGRESS.showChapter(id)` ist
  jetzt eine wiederholt aufrufbare Funktion (vorher: einmaliger Code beim
  Laden EINER Seite pro Kapitel). Der Punktestand eines Kapitels wird beim
  erneuten Anzeigen bewusst NICHT mehr auf 0 zurückgesetzt (anders als beim
  früheren echten Seiten-Neuladen) - die Kapitel-Abschnitte bleiben ja im
  DOM erhalten, bereits beantwortete Fragen zeigen ihr Ergebnis weiter an;
  ein Reset hätte die Anzeige hinter sichtbar beantwortete Fragen
  zurückfallen lassen.
- `player/renderer.js#renderChapterBody()` ersetzt die bisher fast
  identische, doppelt vorhandene Inhalts-Rendering-Logik in
  `exporter/exporter.js` und `exporter/web-exporter.js`.
  `player/navigation.js` bündelt "welches Kapitel ist benachbart" als reine,
  getestete Funktionen.
- `storage/assets.js#extractCourseAssetsForExport()` bekommt einen
  `pathPrefix`-Parameter (Default `""`): der neue SCORM-Einzelseiten-Export
  hat `assets/` auf derselben Ebene wie `index.html`, der weiterhin
  mehrseitige Web-Export (`exporter/web-exporter.js`, Seiten unter `pages/`)
  übergibt weiterhin `"../"`.
- **Web-Export bleibt bewusst mehrseitig** (eigene HTML-Datei pro Kapitel):
  F05 betrifft ausschließlich SCORM/Moodle-Tracking-Semantik ("SCO"); eine
  reine Website hat keinen Tracking-Begriff, mehrere adressierbare Seiten
  sind dort normal und werden nicht als Fehler behandelt.
- **Update-Hinweis für bereits veröffentlichte Multi-SCO-Kurse** (eigener
  Arbeitsplan-Punkt): ein mit einer älteren ScriptBase-Version exportiertes
  Multi-SCO-Paket, das in einem laufenden Moodle-Kurs bereits Versuche
  gesammelt hat, darf **nicht ungeprüft** durch einen Re-Export im neuen
  Ein-SCO-Format ersetzt werden. Moodle ordnet Tracking auch über
  Manifest-Identifier zu; ein Wechsel der SCO-Struktur kann bestehende
  Versuche/Notenbucheinträge verwaisen lassen oder falsch zuordnen. Empfehlung
  bis zu einer echten Moodle-Abnahme (Schritt 15): ein solches Update zunächst
  in einer Testinstanz mit einer Kopie der Aktivität prüfen, nicht direkt auf
  dem produktiven Kurs.

**Prüfung:** `npm test` (97 Tests, siehe unten) + Playwright-Browserprüfung
**gegen das tatsächlich exportierte, entpackte Paket** (nicht nur gegen
einzelne Bausteine): `imsmanifest.xml` mit einem echten XML-Parser
(`@xmldom/xmldom`) geprüft - genau eine `<resource>`/ein `<item>`, genau
einmal `adlcp:scormtype="sco"`, `href="index.html"`, alle referenzierten
`<file>`-Einträge tatsächlich im ZIP vorhanden. Das entpackte `index.html`
separat mit `python3 -m http.server` ausgeliefert und mit einer echten
SCORM-1.2-API-Attrappe (injiziert vor jedem Seiten-Skript, wie ein echtes
LMS es täte) durch alle drei Kapitel per Fußnavigation geklickt:
`LMSInitialize` **genau einmal** aufgerufen (vorher wäre das E-Learning-
Programm bei getrennten SCOs pro Kapitel mehrfach neu gestartet), die
Browser-URL bleibt durchgehend `index.html`, `cmi.core.lesson_location`
erhält bei jedem Kapitelwechsel die stabile Kapitel-ID. Umbenennen
(Kapiteltitel geändert, dann exportiert) und Umsortieren (per Unit-Test,
`tests/player-navigation.test.js`) ändern nachweislich nicht die
`data-chapter-id`/id-Zuordnung.

**Verbleibende Einschränkung:** Die Editor-Reader-Vorschau
(`editor/reader.js`) nutzt weiterhin ihre eigene, in Schritt 04 reparierte
iframe-Logik statt der neuen `player/`-Module - eine vollständige
Vereinheitlichung aller DREI Wiedergabepfade (Editor-Vorschau, SCORM-Export,
Web-Export) auf ein gemeinsames Player-Modul ist nicht abgeschlossen, nur
SCORM- und Web-Export teilen sich jetzt `player/renderer.js`. Das ist
funktional unauffällig (die Vorschau ist bereits separat in Schritt 04
geprüft und zeigt denselben `blockToHTML()`-Inhalt), aber eine strukturelle
Vereinfachung, die noch aussteht. `exporter/quiz-runtime.js` wurde für
diesen Schritt bewusst nicht angefasst (Fragen-IDs waren schon vorher
stabil über `block.id`) - die eigentliche Bewertungs-/Wiederaufnahmelogik
bleibt Schritt 08.

### Schritt 08 — Bewertung und Wiederaufnahme korrekt implementieren (abgeschlossen 2026-09-09)

**Dateien:** `player/assessment.js`, `player/learner-state.js`, `scorm/adapter.js`,
`scorm/resume-codec.js` (alle neu); `exporter/scorm-runtime.js` (grundlegend
überarbeitet); `exporter/exporter.js`.

**Meilenstein: alle 9 seit Schritt 01 als bekannte Fehler markierten Tests
sind jetzt echte, bestehende Tests.** `npm test`: 122/122 bestehend, 0 `todo`.
F01 (Schritt 03), F04 (Schritt 02), F05 (Schritt 07), F09 (Schritt 04) und
jetzt F06/F07/F08 (dieser Schritt) sind damit alle behoben und mit
Regressionstests abgesichert.

**Architektur-Entscheidung:** `exporter/scorm-runtime.js` bleibt (wie schon
vorher) ein String, der erst im exportierten Kurs im Lerner-Browser läuft -
kein Modulsystem dort, ES5 für ältere LMS-Browser. Die vier neuen Module
sind daher **gespiegelte, aber getrennte Implementierungen**: echte ES-Module
für direkte Unit-Tests (`tests/player-assessment.test.js`,
`tests/scorm-adapter.test.js`, `tests/scorm-resume-codec.test.js`), deren
Algorithmus in `exporter/scorm-runtime.js`s ES5-String von Hand nachgebildet
ist. `tests/assessment-scoring.test.js` führt DIESEN String selbst in einer
`node:vm`-Sandbox aus (nicht nur die Module) und deckt Drift zwischen beiden
Seiten ab. Sauberer wäre ein Build-Schritt, der die echten Module in den
Runtime-String einbindet - das ist eine spätere Verbesserung, kein
Blocker (mit dem bestehenden vanilla-JS/kein-Build-Ansatz bewusst nicht in
diesem Schritt begonnen).

**Verhalten:**
- **F06a behoben** ("eine richtige Antwort ergab sofort 100%"): der Nenner
  der Prozentrechnung ist jetzt `CFG.totalQuestions` - eine zur Exportzeit
  aus `player/assessment.js#collectQuestionIds(course)` ermittelte, feste
  Gesamtzahl aller bewertbaren Fragen im GANZEN Kurs (quiz, quiz_multi,
  true_false, luecke, zuordnung, hotspot) - statt der Anzahl bisher
  beantworteter Fragen. Fragen bleiben bewusst gleich gewichtet (1 Punkt
  je Frage); eine echte Gewichtung pro Frage ist Schritt 14.
- **F06b behoben** ("markCompleted() überschreibt passed mit completed"):
  `updateStatus()` ist jetzt die EINZIGE Stelle, die
  `cmi.core.lesson_status`/`cmi.completion_status`/`cmi.success_status`
  schreibt (spiegelt `scorm/adapter.js#mapStatus()`/`toLegacyLessonStatus()`).
  `null` bedeutet "bewusst nichts schreiben" - das ist der Mechanismus, der
  ein bereits gemeldetes `passed` beim reinen Wiederansehen erhält: ohne
  neue, vollständige Abgabe in dieser Sitzung wird der vom LMS gespeicherte
  Wert schlicht nicht angefasst, nicht durch einen zweiten Aufruf überschrieben.
- **F07 behoben** ("neue Interaktionen beginnen immer bei Index 0"): `init()`
  liest `cmi.interactions._count` und setzt den internen Zähler `n` darauf,
  bevor die erste neue Interaktion geschrieben wird.
- **F08 behoben** ("fehlgeschlagene LMSInitialize wird ignoriert"): der
  Rückgabewert von `LMSInitialize`/`Initialize` wird geprüft; bei allem
  außer `"true"` schaltet die Runtime auf einen wirkungslosen
  Standalone-Modus (kein `api`-Objekt mehr referenziert) - `window.SB`
  bleibt trotzdem nutzbar (Quiz-Runtime ruft es bedingungslos auf), tut aber
  nichts. `set()`/`commit()` prüfen jetzt ebenfalls jeden Rückgabewert und
  loggen nachvollziehbare Warnungen samt `LMSGetLastError()` statt Fehler
  stillschweigend zu verschlucken.
- **cmi.suspend_data / Wiederaufnahme** (neu, nicht nur Bugfix): Antworten
  UND letztes Kapitel liegen kompakt kodiert in `cmi.suspend_data`
  (`scorm/resume-codec.js`-Format: `v1|<kapitelId>|<frageId>:<0/1>,...|`,
  volle stabile IDs statt Positions-Indizes, damit ein Update mit
  umsortierten Kapiteln - Schritt-15-Testfall - Antworten weiterhin richtig
  zuordnet). Bei Überschreiten von 4096 Zeichen werden zuerst Checklisten
  weggelassen (nicht bewertungsrelevant), im Extremfall älteste Antworten
  gekürzt - sichtbar über `overflow`/`droppedChecklists`/`droppedAnswers`,
  nie ein stillschweigend kaputter String.
- **entry/exit, Review-/Browse-Modus**: `cmi.core.entry === "ab-initio"`
  verwirft vorhandene `suspend_data` bewusst (sauberer Zustand für einen
  neuen Versuch); alles andere (insbesondere `"resume"`) stellt Antworten
  und letztes Kapitel wieder her. `cmi.core.lesson_mode` `"review"`/`"browse"`
  schaltet in einen reinen Lesemodus - `set()` schreibt dann gar nichts
  mehr, auch nicht bei einer (im UI weiterhin möglichen) Antwortauswahl.
- **Regelmäßige Checkpoints + einmaliges Beenden**: ein `setInterval` sichert
  `suspend_data`/Status alle 30 Sekunden, unabhängig von neuen Antworten
  (schützt gegen Datenverlust bei Absturz/Verbindungsabbruch vor dem
  nächsten `unload`). `finish()` reagiert jetzt sowohl auf `unload` als auch
  auf `pagehide` (zuverlässiger auf Mobilgeräten/Safari), ein Flag
  verhindert einen doppelten `LMSFinish()`-Aufruf, egal wie oft eines der
  beiden Ereignisse feuert.
- **Wiederaufnahme sofort sichtbar**: beim Implementieren gefunden - direkt
  nach dem Wiederherstellen aus `suspend_data` wurde der Score zunächst NICHT
  neu eingereicht, sondern erst bei der nächsten Interaktion. Behoben: `init()`
  ruft jetzt sofort `submitScore()`/`updateStatus()` mit dem wiederhergestellten
  Stand auf, damit das LMS unmittelbar nach dem Laden einen konsistenten Wert
  sieht statt erst nach der nächsten Antwort.

**Prüfung:** `npm test` (122 Tests, alle bestehend) + Playwright-Browserprüfung
mit einem echten Export (10 gleich gewichtete MC-Fragen, reale, aus dem Paket
gelesene Frage-IDs statt hartkodierter Werte) und einer echten SCORM-1.2-API-
Attrappe: (a) 1 von 10 richtig beantwortet → `cmi.core.score.raw` exakt `10`;
(b) mit vorab in `cmi.suspend_data` hinterlegten 5 Antworten und
`cmi.interactions._count=5` gestartet → sofort `50` sichtbar (nicht erst nach
der nächsten Antwort), nach der 6. Antwort korrekt `60`, geschrieben unter
`cmi.interactions.5` (nicht `.0`); (c) `entry=ab-initio` mit absichtlich
untergeschobenem 10/10-Alt-Ergebnis in `suspend_data` → der neue Versuch
verwirft es vollständig, startet mit leerem `suspend_data`; (d)
`LMSInitialize` liefert `"false"` → auch nach einem Klick auf eine
Quiz-Antwort erfolgt kein einziger `LMSSetValue`-Aufruf.

**Beim Implementieren gefundener und behobener Fehler in der eigenen
Testinfrastruktur (nicht im Produktcode):** die erste Fassung des
Playwright-Verifikationsskripts nutzte `page.addInitScript(fn)` mit einer
Funktion, die über Node-seitige Closure-Variablen auf Testdaten zugreifen
wollte - `addInitScript()` serialisiert die Funktion jedoch und führt sie
isoliert im Browser aus, Node-Closures existieren dort nicht. Ergebnis:
`LMSInitialize` lieferte `undefined` statt des beabsichtigten `"true"`/`"false"`,
alle Scores erschienen als `null`. Behoben durch den offiziellen zweiten
`addInitScript(fn, arg)`-Parameter. Erinnerung: bei jedem
JSON.stringify(NaN) entsteht `null` - ein `null`-Messwert kann ebenso gut
"war nie gesetzt" wie "war NaN" bedeuten und braucht eine bewusste zweite
Prüfung, um den Unterschied nicht zu verschleiern.

**Verbleibende Einschränkung:** Die Quiz-UI (`exporter/quiz-runtime.js`,
unverändert in diesem Schritt) stellt nach einem Reload/einer Wiederaufnahme
bereits beantwortete Fragen weiterhin unbeantwortet dar, obwohl die
Bewertung intern korrekt fortgesetzt wird (siehe oben, alle vier
Playwright-Szenarien bestätigen die Datenebene) - eine visuelle
Wiederherstellung (Buttons deaktivieren, vorheriges Ergebnis anzeigen) fehlt
noch. `window.SB.getRestoredAnswers()` liegt dafür bereits bereit, ist aber
nicht angebunden. Ebenso ist Checklisten-Persistenz nur im
`resume-codec`-Format vorbereitet (`recordChecklist()` in
`player/learner-state.js`), aber noch nicht mit der Checklisten-UI in
`exporter/quiz-runtime.js` verdrahtet. `exporter/quiz-runtime.js` selbst
wurde für diesen Schritt bewusst nicht angefasst.

### Gesamtprüfung nach Schritt 08 (2026-09-09, auf expliziten Nutzerwunsch)

Vor Fortsetzung mit Schritt 09: "mach mal bei 8. schluss und checke ob alles
richtig läuft". Zusätzlich zu den bereits pro Schritt einzeln bestandenen
Prüfungen ein zusammenhängender Lauf über alle acht Schritte hinweg, in
echtem Chromium, gegen den größten verfügbaren realen Testkurs
(`Dateien/anatomie_huefte_und_knie.zip`, 12 Kapitel/423 Blöcke/11
Quizfragen) statt synthetischer Fixtures:

1. `npm test` erneut: **122/122 bestehend, 0 fehlgeschlagen, 0 `todo`**,
   Prozess beendet sich selbst (BroadcastChannel-`.unref()`-Fix aus Schritt 06
   hält weiterhin).
2. End-to-End (Playwright, isoliertes Profil, `localStorage`/IndexedDB vor
   Start geleert): Import mit Bestätigungsdialog → laufendes Tippen ohne
   Blur zeigt sofortige Modellübernahme (F03, Schritt 06) → alle fünf
   Blockgruppen ohne Drag-and-Drop einfügbar → Undo einer Strukturänderung
   → Reader-Vorschau öffnet/schließt sauber (Schritt 04) → Speicherstatus
   erreicht „gespeichert" → SCORM-Export (ein Single-SCO-Eintrag in
   `imsmanifest.xml`, Schritt 07) → Web-Export (Mehrseiten-Site) → Neuladen
   erhält Titel und Kapitelzahl (Schritt 05, IndexedDB) → `.sbcourse`-Datei
   in komplett geleertem Speicher erneut importiert und identisch
   wiederhergestellt (Schritt 05, v2-Containerformat). **12/12 Prüfpunkte
   grün, null Konsolen-/Seitenfehler über den gesamten Lauf.**
3. Ergänzend der frisch aus genau diesem echten Kurs exportierte
   SCORM-Single-SCO mit SCORM-1.2-API-Attrappe geprüft (Schritt-08-Logik
   gegen echten Kursinhalt statt der synthetischen 10-Fragen-Testdatei):
   alle 11 echten Fragen über die Kapitel-TOC erreichbar (im
   Single-SCO-Player ist je nur das aktive `<section class="sb-chapter">`
   sichtbar, alle anderen `[hidden]` - Navigation über
   `.cf-toc-item[data-chapter-id]` statt sequenziellem "weiter"). Alle 11
   beantwortet → `100 %`/`completed` konsistent; Wiederaufnahme in neuer
   Sitzung mit demselben `suspend_data` zeigt denselben Punktestand sofort.

**Kein neuer Fehler im Anwendungscode gefunden.** Drei Fehlschläge traten
ausschließlich im Verifikationsskript selbst auf, alle vor dem
abschließenden grünen Lauf identifiziert und korrigiert - festgehalten,
weil dieselben Fallstricke bei künftigen Playwright-Skripten (Schritt 09+)
sonst erneut Zeit kosten:
- **Falsches Element getroffen:** der erste Klick nach Kapitelwechsel trifft
  im DOM auf `<h1 class="chapter-heading" contenteditable="true">` (den
  Kapiteltitel, committet nur bei `blur`) statt auf einen Block
  (`.block[contenteditable]`, committet auch bei `input` - siehe F03). Beide
  Verhalten sind so beabsichtigt; der Test prüfte schlicht das falsche
  Feld. Selektor auf `#editor .block[contenteditable='true']` präzisiert.
- **Playwright-`:text-is()` in einem zusammengesetzten Selektor:**
  `.insert-palette-btn:text-is("Text")` fand **0** Treffer, obwohl der
  Button exakt `<span>Text</span>` enthält - Playwright wählt für
  `:text-is()` das kleinste Element mit exaktem Text (hier: das `<span>`),
  und dieses trägt nicht die Klasse `.insert-palette-btn`, wodurch der
  zusammengesetzte Selektor leerläuft. Behoben mit
  `.locator(".insert-palette-btn").filter({ hasText: /^Text$/ })`, das auf
  dem vollen Text des äußeren Elements prüft. Nebenbefund: ein reines
  `:has-text("Text")` hätte zusätzlich fälschlich auf „Lückentext"
  angeschlagen (Playwright-Textmatching ist Teilstring- und
  groß-/kleinschreibungsunabhängig) - Grund, künftig immer verankerte
  Regex (`^…$`) statt roher Labels zu verwenden.
- **Fehlender `dialog`-Handler in einem Hilfsskript:** ein Debug-Skript ohne
  `page.on("dialog", ...)` ließ Playwrights Standardverhalten (unbehandelte
  Dialoge automatisch abbrechen) den nativen Bestätigungsdialog "Aktuellen
  Kurs ersetzen mit ...?" auf "Abbrechen" auflösen - der Import lief nie,
  die Kapitelliste blieb leer, das Skript wartete 30 s ins Leere. Kein
  App-Fehler; jedes Playwright-Skript gegen diese App braucht ab jetzt
  standardmäßig einen `dialog`-Handler mit `accept()`.

**Bestätigt weiterhin offen (keine neuen Erkenntnisse, nur erneut
verifiziert dass sie noch zutreffen):** kein echter Moodle-Test möglich
(keine Instanz in dieser Umgebung verfügbar); Quiz-UI stellt beantworteten
Zustand nach Wiederaufnahme nicht sichtbar wieder her; Checklisten-Format
existiert, ist aber nicht an die UI angebunden (siehe oben).

### Schritt 09 — Oberfläche auf Desktop, Tablet und Handy nutzbar machen (abgeschlossen 2026-09-09)

**Dateien:** `app.js` (Topbar/Statusbar grundlegend überarbeitet),
`design/themes.js` (`initDesignPanel` → `initInsertPalette` umbenannt,
neues `initGestaltungPanel`), `ui/layout.js` neu, `ui/tabs.js` neu,
`style.css` (Topbar, Panel-Reiter, Drawer/Einklapp-Mechanik, responsive
Media Queries).

**Topbar reduziert** (Prüfkriterium: Projektname, Speicherzustand,
Undo/Redo, Vorschau, primärer Exportknopf bleiben bei 390/768/1024/1440px
erreichbar): sichtbare Undo/Redo-Icon-Buttons ergänzt (vorher nur
Tastenkürzel) mit laufend aktualisiertem `disabled`-Zustand
(`State.canUndo()`/`canRedo()`); kompakter Speicherstatus (Punkt + kurzes
Label, z.B. „Ungespeichert“) direkt in der Topbar - die ausführliche
Version (Kapitelzahl + Uhrzeit) bleibt zusätzlich in der Fußzeile.
Mode-Toggle, Theme-Farbpunkt, „Kurs leeren“, KI-Prompt, Import und
Web-Export sind aus der Topbar entfernt: Mode/Theme/Paper-Stil/Sprache
leben jetzt im neuen Gestaltung-Reiter (siehe unten), die übrigen vier
in einem neuen, beschrifteten Datei-Menü (`initFileMenu()` in app.js,
gleiche Öffnen/Schließen-Mechanik wie das frühere schwebende
Options-Panel: Escape, Klick außerhalb, Fokus zurück zum Menü-Button).
Bestehende IDs (`btn-import`, `btn-web-export`, `btn-prompt`,
`btn-clear`) bewusst auf die neuen Menüpunkte übertragen statt neu
benannt - Testcode/Automatisierung, der diese IDs anspricht, muss nur
lernen, vorher das Menü zu öffnen, nicht neue Selektoren.

**Sidebar/Panel unabhängig einklappbar + Drawer bei schmaler Ansicht**
(`ui/layout.js`, `toggleSidebar()`/`togglePanel()`, aufgerufen von zwei
neuen Topbar-Buttons `#btn-sidebar-toggle`/`#btn-panel-toggle`): ab
1024px normale Flex-Spalten, die per Klasse auf Breite 0 einklappen
(Zustand in `localStorage` persistiert, übersteht Reload); darunter
(Tablet/Handy) wird der jeweils geöffnete Bereich per Media Query
(`@media (max-width: 1023px)`) zu einem fixierten Overlay-Drawer über
dem Editor (`position:fixed` + `transform:translateX()`) - derselbe
Zustand (`drawer--open`), nur andere Optik, `ui/layout.js` entscheidet
anhand von `matchMedia` welches Verhalten gilt. Schließen auf drei
Wegen: erneuter Klick auf denselben Topbar-Button, Escape, Klick auf die
Backdrop (`.layout-backdrop`) - alle drei geprüft. Einfacher
Tab-Fokusfang während ein Drawer offen ist (Tab am Ende springt zum
ersten fokussierbaren Element zurück und umgekehrt), Fokus kehrt beim
Schließen zum auslösenden Button zurück (wie `editor/reader.js`s
`triggerEl`-Muster).

**Rechte Seite in drei Reiter gegliedert** (`ui/tabs.js`, generisches
WAI-ARIA-Tabs-Muster: `role=tablist/tab/tabpanel`, Pfeiltasten/Home/End
wechseln den Reiter, roving `tabindex`, aktiver Reiter in `localStorage`
gemerkt): **Einfügen** zeigt die bisherige Block-Palette
(`initInsertPalette`, umbenannt von `initDesignPanel` - der alte Name
war nach Einführung eines echten Gestaltung-Reiters irreführend
geworden). **Eigenschaften** zeigt vorerst unverändert die
Kursseiten-Felder (`initPageSettings` - Kopfzeile/Kurzbeschreibung/
Autor/Seitenelemente); *bewusst noch keine kontextbezogene
Block-Auswahl* - das ist Schritt 10, Bullet 2 („Sichtbare Blockauswahl
und kontextbezogene Eigenschaften ergänzen“) und wird denselben Reiter
weiterverwenden. **Gestaltung** (`initGestaltungPanel`, neu) bündelt
Theme-Grid, Dark/Light-Modus, Seiten-Stil (Karte/Flat), Canvas-Breite/
Schriftgröße-Regler und Sprachwahl - vormals ein schwebendes,
über einen Farbpunkt in der Statusbar erreichbares Options-Panel
(`initOptionsPanel()` in app.js), jetzt fester, immer erreichbarer Teil
des rechten Panels. Alle drei Panels rendern sofort beim App-Start
(nicht erst bei Sichtbarwerden ihres Reiters), da sie eigene
`State.subscribe()`-Abonnements halten und unabhängig vom aktiven
Reiter aktuell bleiben müssen.

**Beim Bau gefundener und behobener Fehler (Playwright, nicht im
Produktcode-Review vorab erkannt):**
- **Export-Button überschritt den Viewport bei 390px/768px, obwohl
  `document.documentElement.scrollWidth` keinen Seiten-Overflow
  zeigte:** eine reine Overflow-Prüfung hätte diesen Fehler durchgehen
  lassen - der `<button>` selbst ragte per `getBoundingClientRect()`
  nachweisbar über den rechten Rand hinaus (Flex-Kind mit
  `flex-shrink:0`, Titel-Input konnte nicht genug schrumpfen), ohne dass
  sich das im Dokument-Scrollwidth niederschlug. Deshalb zusätzlich zur
  Overflow-Prüfung geprüft, ob die Kernaktionen selbst per
  `boundingBox()` vollständig im Viewport liegen - das ist die Prüfung,
  die den Fehler tatsächlich fand. Behoben: Export-Button bekommt ein
  Icon (`package`) und blendet ab 900px Breite sein Textlabel aus
  (`.btn-export-label`), zusätzlich Topbar-Gap/Padding leicht verkleinert.
- **Gleicher Fehler auch bei exakt 1024px, obwohl die 900px-Schwelle für
  Icon-only-Labels dort nicht mehr greift:** die volle Beschriftung
  („SCORM exportieren“ + „ScriptBase“ + „Reader“ + „Datei“) brauchte
  ca. 1037px, 13px mehr als verfügbar. Da 1024px eine der vier
  Pflicht-Prüfbreiten ist, keine weitere Schwelle eingeführt, sondern
  Topbar-Gap (12px → 8px) und -Padding (18px → 14px) reduziert - deckt
  die Differenz mit Marge ab, ohne bei 1024/1440px Beschriftung zu
  verlieren.
- **Ursprüngliche 700px-Schwelle für Label-Ausblenden reichte nicht für
  768px** (eine der vier Pflicht-Prüfbreiten): bei voller Beschriftung
  passte dort Titel-Eingabe + primärer Export nicht gleichzeitig.
  Schwelle auf 900px angehoben statt eine weitere einzuführen.
- **Selbst eingebauter Drawer-Schließen-Button kollidierte mit dem
  bestehenden „+“-Button im Sidebar-Header** (per Screenshot gefunden,
  nicht durch reine Geometrie-Assertions - beide bestanden isoliert
  betrachtet ihre eigenen Sichtbarkeits-Prüfungen, überlappten sich
  aber sichtbar um ca. 20px). Kein Geometrie-Assert hätte das ohne
  gezielten Kollisionscheck gefunden; behoben durch ersatzlose
  Entfernung des zusätzlichen Buttons - Schließen funktioniert bereits
  redundant über den auslösenden Topbar-Button, Escape und Backdrop-Klick.

**Prüfung:** `npm test` weiterhin 122/122. Zusätzliches Playwright-Skript
(`step09-check.mjs`, isolierte Browser-Kontexte je Breite) deckt alle
vier Pflichtbreiten (390/768/1024/1440px) mit Overflow- UND
Kernaktions-Sichtbarkeitsprüfung ab, dazu Drawer-Verhalten (öffnen/
Escape/Backdrop/Fokus-Rückkehr), Desktop-Einklappen (unabhängig,
übersteht Reload), alle drei Panel-Reiter (inkl. Pfeiltasten-Navigation
und dass Theme-/Modus-Wechsel im Gestaltung-Reiter tatsächlich den
State ändern), Datei-Menü (öffnen/Escape/Fokus-Rückkehr, alle vier
Aktionen vorhanden) und sichtbare Undo/Redo-Buttons (nicht nur
Tastenkürzel). Zusätzlich das bestehende funktionsübergreifende
End-to-End-Skript aus der Schritt-08-Gesamtprüfung erneut komplett
durchlaufen lassen (mit an das Datei-Menü angepassten Selektoren) -
weiterhin 12/12 grün, keine Regression durch die UI-Umstrukturierung.

**Verbleibende Einschränkung:** Kein Screenreader-Test (das ist
Schritt 15); die ARIA-Tabs/Drawer-Grundlagen (Rollen, `aria-selected`,
Fokus-Handling) sind vorhanden, aber nicht mit echter Screenreader-Software
geprüft. Das leicht überlappende `.block-palette`-Zweispalten-Layout bei
sehr langen Labels wie „MC (mehrere)“ am rechten Panel-Rand ist ein
bereits vor Schritt 09 bestehendes, nicht von diesem Schritt verursachtes
kosmetisches Detail - nicht behoben, da außerhalb des Prüfkriteriums.

### Schritt 10 — Tägliches Bearbeiten beschleunigen (abgeschlossen 2026-09-09)

**Dateien:** `editor/selection.js` neu, `editor/clipboard.js` neu,
`core/templates.js` neu, `ui/overlay.js` neu, `editor/editor.js` (Block-
Aktionen, Slash-Menü, Auswahl-Sync), `editor/blocks.js` (Aktionsleiste,
Bild-Alt-Text), `editor/page-settings.js` (Block-Eigenschaften-Ansicht),
`editor/format-toolbar.js` (Link/Sub-/Superskript), `core/chapter.js`
(`duplicateBlock`), `core/course.js` (`duplicateChapter`, `moveChapter`),
`core/block-types.js` (`effectiveImageAlt`, `decorative`-Feld),
`sidebar/sidebar.js` (Kapitel-Aktionen + Suche), `design/themes.js`
(Palette-Suche), `app.js` (Projektstart-Dialog), `importer/importer.js`
(`openImportDialog` exportiert).

**Rich-Text-Adapter erweitert:** `editor/format-toolbar.js` hatte bereits
Fett/Kursiv/Unterstrichen/Listen (`document.execCommand`, kein neuer
Adapter nötig - "Text-History mit Kurs-History koordinieren" ist bereits
seit Schritt 06 gelöst: `execCommand`-Mutationen lösen ein natives
`input`-Event aus, das genau denselben stillen Patch-Pfad wie normales
Tippen durchläuft, siehe `editor/blocks.js#onBlurSave()`). Neu: Hoch-/
Tiefstellung (`subscript`/`superscript`) sowie Link setzen/entfernen.
Tabellen sind bewusst NICHT als Inline-Rich-Text-Feature ausgebaut - der
bestehende eigenständige Tabellen-Blocktyp deckt das bereits ab; ein
zweites, inline-Tabellen-System wäre Doppelarbeit ohne Mehrwert.

**Sichtbare Blockauswahl + kontextbezogene Eigenschaften:**
`editor/selection.js` (neu, bewusst NICHT Teil von `core/state.js` - reine
UI-Position, weder persistiert noch im Undo-Verlauf, siehe Datei-Kommentar)
verwaltet den ausgewählten Block; `editor/blocks.js` markiert per Klick/
Fokus (`.block-shell--selected`, blauer Rahmen), `editor/editor.js`
synchronisiert die Hervorhebung bei Auswahlwechsel gezielt (kein voller
Re-Render, gleiche Denkweise wie die quiet-Updates aus Schritt 06) und
räumt die Auswahl auf, wenn der Block nicht mehr existiert (Löschen,
Kapitelwechsel, Undo). `editor/page-settings.js` zeigt im Eigenschaften-
Reiter (Schritt 09) bei Auswahl eines Bild-Blocks Alt-Text und "dekorativ"
(Schalter, `core/block-types.js#effectiveImageAlt()` erzwingt dann
zentral `alt=""` sowohl im Editor als auch im Export/Reader-Renderer,
`exporter/block-to-html.js`) statt der Kursseiten-Felder; andere
Blocktypen zeigen vorerst nur Typ-Label + Hinweis (kein leeres Panel).
Bildunterschrift bleibt bewusst nur im Block selbst editierbar (keine
zweite Stelle für dasselbe Feld).

**Duplizieren/Verschieben/Kopieren ohne Drag&Drop:** `core/chapter.js#duplicateBlock()`
und `core/course.js#duplicateChapter()`/`moveChapter()` neu (mit
Unit-Tests, `tests/core-structure-edit.test.js`) - Duplikate bekommen
IMMER frische IDs (auch für jeden verschachtelten Block bei
Kapitel-Duplikaten), sonst wären Kopie und Original für ID-basierten Code
(SCORM-Interaktions-IDs, Undo-Verlauf) "derselbe" Eintrag. Sichtbare,
Tab-erreichbare Buttons (Hoch/Runter/Duplizieren/Löschen) direkt an jedem
Block (`editor/blocks.js`, schwebende Aktionsleiste bei Hover/Fokus/
Auswahl) - `onMoveUp`/`onMoveDown` gab es als Callback in `editor.js`
schon vor Schritt 10, blocks.js hat sie bisher nur nie gerendert.
Dieselben vier Aktionen (plus "Kopieren") jetzt auch für Kapitel im
Sidebar (`sidebar/sidebar.js`). "Innerhalb des Kurses kopieren/einfügen"
(über reines Duplizieren hinaus, das immer nur direkt danebenkopiert):
`editor/clipboard.js` (neu, bewusst eine App-interne Ablage statt der
echten Clipboard-API - keine Berechtigungs-/Async-Hürden, "innerhalb des
Kurses" verlangt ohnehin keine Interoperabilität mit anderen Apps) plus
ein neuer "Zwischenablage"-Eintrag in der Block-Einfüge-Palette (nur
sichtbar, wenn zuvor etwas kopiert wurde) - funktioniert sowohl über die
normale "+"-Einfügezeile als auch über das Slash-Menü, in jedem beliebigen
Kapitel. Bewusst KEIN separater Alt+Pfeiltasten-Tastaturkurzschluss für
Verschieben - die Buttons selbst sind bereits per Tab erreichbar und mit
Enter/Leertaste bedienbar, das erfüllt "ohne Drag-and-drop" und "per
Tastatur" bereits ohne Risiko einer neuen globalen Kurzschluss-Kollision.

**Suche + Slash-Menü:** Kapitel-Suche (`sidebar/sidebar.js`, filtert nach
Titel, behält die echte Kapitelnummer bei) und Block-Palette-Suche
(`design/themes.js#initInsertPalette()`, blendet nicht passende Gruppen
komplett aus) sind rein clientseitige Filter über bereits gerenderte
Elemente. Slash-Menü (`editor/editor.js#initSlashMenu()`): Tippen von "/"
als einzigem Inhalt eines leeren Text-Blocks öffnet dieselbe Block-Palette
(`buildPaletteElement()`, aus der bisherigen "+"-Einfüge-Logik
herausgezogen, jetzt von beiden geteilt) direkt am Cursor; Auswahl ersetzt
den leeren Text-Block an Ort und Stelle, Escape/Klick außerhalb löscht nur
das "/" wieder.

**Projektstart-Dialog:** `core/templates.js` (neu, bewusst OHNE
i18n.js-Import - core/ bleibt browserunabhängige reine Logik, wie
`createChapter()`/`createCourse()`s fest deutsche Default-Titel;
Vorlageninhalt ist Kursinhalt, keine übersetzte UI-Beschriftung, siehe
Datei-Kommentar) liefert ein Kapitel mit Lernziele-, Text-, Bild- und
Frage-Block. `app.js#showProjectStartDialog()` ersetzt das bisherige
stillschweigende Anlegen eines leeren Kurses beim allerersten Start durch
drei Optionen (Leerer Kurs/Import/Vorlage) - kein Escape/Klick-außerhalb
zum Abbrechen, es gibt (anders als beim Leeren-Dialog) keinen bestehenden
Kurs, zu dem man zurückkehren könnte.

**Beim Bau gefundene und behobene Fehler:**
- **Übersehener Grund-Baustein: Klick auf leere Fläche hob die
  Blockauswahl nie wieder auf.** War in der ursprünglichen Planung
  vorgesehen, beim Implementieren aber schlicht vergessen - erst der
  eigene Playwright-Test (`deselected: false`) deckte es auf. Behoben mit
  einem Klick-Listener auf dem Canvas, der die Auswahl aufhebt, wenn das
  Klickziel in keinem `.block-shell` liegt.
- **Neue Block-Aktions-Icons blieben unsichtbar (leere, aber klickbare
  20×20px-Flächen).** Ursache: Lucide 1.43 im vendorten Bundle durchsucht
  bei jedem `createIcons()`-Aufruf tatsächlich immer das GANZE `document`
  - die scheinbare `{nodes:[...]}`-Eingrenzung, die an mehreren bestehenden
  Stellen im Code verwendet wird (`ui/tabs.js`, `editor/reader.js`, u.a.),
  ist im Bundle selbst nicht implementiert und wird als unbekannte Option
  stillschweigend ignoriert; sie "funktioniert" an jenen Stellen nur, weil
  das jeweilige Element zum Aufrufzeitpunkt bereits im Dokument hängt. Der
  neue Aufruf in `editor/blocks.js#renderBlock()` lief dagegen auf einem
  noch NICHT angehängten `actions`-Element (renderBlock() baut nur,
  editor.js hängt den kompletten Block-Shell-Baum erst später an) - fand
  daher nichts. Gefunden nicht durch DOM-Struktur-Assertions (die sahen
  alle korrekt aus, `opacity`/`display`/Position stimmten), sondern erst
  durch einen tatsächlichen Screenshot-Vergleich. Behoben: `createIcons()`
  aus `renderBlock()` entfernt, stattdessen ein einziger zentraler Aufruf
  in `editor.js#render()` NACH `container.appendChild(canvas)`.
- **Rückgängig-Symbol-Button beim Verlinken funktionierte im ersten Anlauf
  nicht wegen zweier separater, sich verdeckender Ursachen:** (1) der
  blockierende `prompt()`-Dialog für die Link-URL konnte in bestimmten
  Browsern die Selection im contenteditable-Feld verwerfen - vorsorglich
  behoben, indem die Selection als `Range` VOR dem `prompt()` gesichert und
  danach ausdrücklich wiederhergestellt wird, bevor `execCommand
  ("createLink")` läuft. (2) Der tatsächliche Fehlschlag beim ersten
  Testlauf lag aber am Testskript selbst: Playwrights `dialog.accept()`
  OHNE Argument liefert bei `prompt()` einen LEEREN String zurück statt des
  im Code vorgegebenen Vorschlagswerts ("https://") - `url.trim()` war
  dadurch leer und der Code brach (korrekt) vor `execCommand` ab. Kein
  App-Fehler; jedes Playwright-Skript mit `prompt()`-Dialogen muss
  `dialog.defaultValue()` explizit durchreichen.
- **`.chapter-item:first-child` per Playwright `.click()` aktivierte das
  Kapitel nicht, per `dispatchEvent(new MouseEvent("click"))` sofort
  doch.** Ursache: `.chapter-item` trägt `draggable="true"` für die
  bestehende Drag&Drop-Umsortierung; Playwrights `.click()` bewegt die
  Maus minimal zur Stabilitätsprüfung, was Chromium hier offenbar als
  Drag-Start statt als Klick wertet. Der Klick-Handler selbst ist
  nachweislich korrekt verdrahtet (siehe dispatchEvent-Erfolg) - ein
  Testartefakt, kein App-Fehler, betrifft nur automatisierte Klicks mit
  Mausbewegung, nicht echte Nutzer:innen. Als bekannte, geringfügige
  Bedienrauheit dennoch notiert: dieselbe Diskrepanz (ganze Zeile
  `draggable`, nicht nur ein Griff wie bei Blöcken,
  `editor/blocks.js`s `.block-drag-handle` setzt `draggable` erst bei
  eigenem `mousedown`) könnte theoretisch auch bei sehr zittriger echter
  Maus-/Trackpad-Bedienung gelegentlich einen Klick statt Auswahl in einen
  Drag verwandeln - nicht behoben (Schritt 10 hat das nicht verursacht,
  außerhalb des Prüfkriteriums), aber als Beobachtung für Schritt 15
  (Barrierefreiheit) vorgemerkt.
- **Vorbestehender, unabhängig gefundener Fehler in vier Dialogen** (zwei
  in `app.js`, je einer in `importer/prompt-dialog.js` und
  `importer/importer.js`): das Schließen verließ sich AUSSCHLIESSLICH auf
  ein `animationend`-Event, das in bestimmten Umgebungen (bestätigt:
  Playwright/headless Chromium beim Testen des neuen Projektstart-Dialogs)
  nicht zuverlässig feuert. Das (unsichtbar gewordene, aber weiterhin
  klickfangende) Overlay blieb dann dauerhaft im DOM und blockierte die
  gesamte Seite - reproduzierbar über `document.elementFromPoint()`, das
  am erwarteten Klickziel stattdessen das Overlay zeigte. Nicht
  Schritt-10-spezifisch (drei der vier Fundstellen existierten schon
  vorher), aber durch den neuen Projektstart-Dialog zum ersten Mal
  tatsächlich auf die Probe gestellt. Behoben mit einer geteilten
  Hilfsfunktion (`ui/overlay.js#closeOverlay()`), die zusätzlich zum
  Event einen 400ms-Timeout-Fallback setzt (deutlich über der längsten
  hier verwendeten Animationsdauer von 180ms) - an allen vier Fundstellen
  eingesetzt.

**Prüfung:** `npm test`: 134/134 (122 zuvor + 8 neue Tests für
`duplicateBlock`/`duplicateChapter`/`moveChapter` + 4 für
`createTemplateCourse()`). Neues Playwright-Skript (`step10-check.mjs`,
9 Prüfpunkte): Projektstart-Dialog liefert bei "Vorlage" tatsächlich
Text/Bild/Frage; ein neues Kapitel lässt sich vollständig ohne
Drag-and-drop mit drei Blöcken befüllen, ein Block duplizieren, per Button
verschieben, und Undo stellt sowohl eine Textänderung als auch die
Strukturänderung (Verschieben) korrekt wieder her (Kern-Prüfkriterium
dieses Schritts); Blockauswahl markiert sichtbar und zeigt/versteckt
Bild-Eigenschaften korrekt inkl. Abwahl bei Klick auf leere Fläche;
Sub-/Superskript und Link funktionieren; Kapitel lassen sich im Sidebar
ohne Drag-and-drop duplizieren/verschieben; beide Suchfilter filtern
korrekt; das Slash-Menü ersetzt einen leeren Text-Block; ein in Kapitel A
kopierter Block lässt sich in Kapitel B einfügen (eigene ID, gleicher
Inhalt). Null Konsolenfehler über alle neun Prüfpunkte. Zusätzlich die
beiden bestehenden funktionsübergreifenden Skripte aus den
Schritt-09/-08-Prüfungen erneut komplett grün (nach Anpassung an den
neuen Projektstart-Dialog: beide mussten "Leerer Kurs" wählen, bevor der
Rest des jeweiligen, vor Schritt 10 geschriebenen Skripts wie zuvor
funktioniert) - keine Regression durch Schritt 10.

**Verbleibende Einschränkung:** Andere Blocktypen als Bild zeigen im
Eigenschaften-Reiter noch keine spezifischen Felder (nur Typ-Label +
Hinweis) - vertretbar, da das Prüfkriterium nur Text/Bild/Frage verlangt
und Text/Frage bereits vollständig direkt im Block editierbar sind;
weitere Blocktyp-Eigenschaften sind eher Schritt 13/14-Umfang. Kein
Screenreader-Test der neuen Auswahl-/Kopier-/Such-Bedienelemente (Schritt
15). Die oben notierte `draggable`-Bedienrauheit im Sidebar bleibt offen.

### Schritt 11 — Import verständlich und überprüfbar machen (abgeschlossen 2026-09-09)

**Dateien:** `importer/importer.js` (Vorschau, dauerhafter Bericht, leere
Antworten, interne Links, HTML-Einzeldatei-Import), i18n-Dateien
(`importer.*`-Schlüssel), `style.css` (`.import-preview*`, `.import-finding*`).
Bewusst KEIN `importer/adapters/`-Verzeichnis angelegt (siehe Bullet 5
unten) und keine tiefe Umstrukturierung des bestehenden, bereits in
Schritt 01 aufgebauten und seither vielfach geprüften HTML-Walk-Parsers
(`collectBlocks()`/`collectAtmBlocks()`/`collectForeignBlocks()`, ~1650
Zeilen) - das Risiko, dort etwas zu zerbrechen, stand in keinem Verhältnis
zum Nutzen für dieses Schritts Prüfkriterium.

**Import-Vorschau vor der Übernahme** (Prüfkriterium: "Probleme sind ohne
Entwicklerkonsole auffindbar"): `importZip()`/`importHtmlFile()` bauen den
Kurs jetzt wie zuvor vollständig auf, rufen aber NICHT mehr sofort
`State.setCourse()` - `showImportPreview()` zeigt zuerst Kapitelliste
(mit echten Blockzahlen) und alle Befunde, mit Abbrechen/Übernehmen.
Bricht der Nutzer ab, bleibt ein eventuell bestehender Kurs unangetastet
(dasselbe Prinzip wie die bereits bestehenden Ressourcengrenzen-Prüfungen
aus Schritt 03, die ebenfalls vor jeder `State.setCourse()`-Zuweisung
abbrechen).

**Dauerhaft einsehbarer, kapitelbezogener Bericht:** `report.findings`
(neu, `{severity, chapter, message}`) läuft PARALLEL zu den bestehenden
aggregierten Zählern (`byType`/`skipped`/`missingAssets`/...) - letztere
blieben unverändert für die bestehende Konsolen-Zusammenfassung
(`finishReport()`), ersteres speist sowohl die neue Vorschau als auch
einen nach der Übernahme dauerhaft (bis zum nächsten Import oder
Neuladen) über einen Statusleisten-Button ("Import-Bericht (N)")
wieder aufrufbaren Dialog (`storeLastImportReport()`,
`showImportReportDialog()`). `report.currentChapterTitle` wird zu Beginn
jeder Kapitel-Verarbeitung gesetzt - alle `note*()`-Funktionen
(`noteMissingAsset`, `noteLostMedia`, `noteSkipped`, `notePlaceholder`,
neu `noteEmptyAnswer`) hängen daran automatisch einen Befund mit
Kapitelbezug an, ohne dass jede der zig Aufrufstellen tief im Parser
einzeln angefasst werden musste. Bewusst nur kapitel-, nicht
blockgenau: eine einzelne HTML-Seite kann beim Parsen nachträglich in
mehrere Kapitel zerfallen ("sections", siehe unten) - der genaue
Ziel-Abschnitt steht erst nach dem Walk fest, der Befund selbst fällt
während des Walks. Echte Block-Granularität wäre eine deutlich tiefere
Änderung an praktisch jeder Stelle im Parser gewesen; als bewusste,
dokumentierte Abstufung des Prüfkriteriums nicht umgesetzt.

**Leere Antworten** (Prüfkriterium, wörtlich genannt):
`detectEmptyAnswers()` läuft NACH dem Block-Walk in einem einzigen
Durchgang über den fertigen Kurs - prüft MC-Fragen (leere Optionen),
Lückentexte (leere Lücken) und Zuordnungsaufgaben (unvollständige Paare)
unabhängig davon, welcher Codepfad im Parser den jeweiligen Block erzeugt
hat (eigener Export via `scormExportToBlock()`, generische
Fremdformat-Muster via `collectAtmBlocks()`, o.a.) - ein einziger
Kontrollpunkt statt Prüfungen an jeder einzelnen Erzeugungsstelle verteilt.
Mit einer eigens für diesen Test gebauten Minimal-HTML-Datei (eine leere
`.sb-opt`-Option) bestätigt: Befund erscheint korrekt kapitelbezogen in
der Vorschau, noch bevor der Kurs übernommen wird.

**Einzelne HTML-Dateien:** `openImportDialog()` akzeptiert jetzt zusätzlich
`.html`/`.htm`; `importHtmlFile()` (neu) nutzt denselben
`htmlToChapters()`/`htmlToBlocks()`-Walk wie der ZIP-Import, nur ohne
`fileMap` (`emptyAssets()`) - referenzierte Bilder ohne Begleitdateien
laufen dadurch automatisch in denselben "fehlendes Asset"-Befund statt
einen Sonderfall zu brauchen.

**Interne Verweise:** ScriptBase-Kurse sind seit Schritt 07 eine einzelne
SCO-Seite ohne klickbare Kapitel-zu-Kapitel-Links im Inhalt - ein
`<a href="02.html">` aus einer mehrseitigen Fremdquelle würde ohnehin
schon von `sanitizeUrl()` lautlos zu einem leeren Attribut (bloße
relative Pfade ohne führenden `./`/`../` sind dort nicht erlaubt, siehe
`content/sanitize.js`). Statt eine neue, im Reader zu unterstützende
Kapitel-Verweis-Syntax einzuführen (eigenständiges Feature, klar
außerhalb dieses Schritts), erkennt `detectInternalLinks()` solche
Verweise VOR der Bereinigung anhand der ursprünglichen Kapitel-Hrefs und
meldet sie als Befund ("Linktext bleibt erhalten, Link selbst entfällt")
- macht einen bisher stillen Verlust sichtbar, ohne ein neues
Navigationskonzept zu bauen.

**Eigene vs. fremde Formate:** `.sbcourse`-Projektdateien liefen schon vor
diesem Schritt über einen komplett separaten, verlustfreien Pfad
(`core/project-io.js#loadProjectFromFile()`, ZIP-Container v2 seit
Schritt 05, IDs/Design bleiben erhalten) - dieser Teil von Bullet 5 war
bereits erfüllt und wurde nicht angefasst. Die Erkennung des EIGENEN
SCORM-EXPORTS beim Re-Import (`.sb-quiz`/`.sb-check`-Marker-Klassen in
`collectForeignBlocks()`, via `scormExportToBlock()`) ist funktional
bereits von generischen Fremdformat-Mustern getrennt, lebt aber bewusst
weiterhin in derselben Datei/Funktion wie die generische Fremdformat-Logik
statt in einem eigenen `importer/adapters/`-Verzeichnis: eine Umbenennung/
Dateiaufteilung des bestehenden, seit Schritt 01 gewachsenen und breit
geprüften Parsers wäre ein reines Umbau-Risiko ohne funktionalen Gewinn
für dieses Schritts Prüfkriterium gewesen. Wichtig zum Verständnis: die
eigene-SCORM-Export-Erkennung ist trotzdem eine VERLUSTBEHAFTETE
Rekonstruktion (IDs/IndexedDB-Assets/Design stecken nicht im exportierten
HTML) - keine Konkurrenz zum verlustfreien `.sbcourse`-Pfad, sondern ein
Sonderfall des ohnehin verlustbehafteten Fremdformat-Imports.

**Prüfung:** `npm test` weiterhin 134/134 (Import hat keine eigene
Unit-Test-Datei - schon vor diesem Schritt nur über echte Browser-Importe
geprüft, siehe unten). Neues Playwright-Skript (`step11-check.mjs`, 5
Prüfpunkte) mit allen vier echten Review-Beispielen aus `Dateien/`
(`anatomie_huefte_und_knie.zip` 12/423, `HNO_Block_4.1_Hoerorgan_SCORM.zip`
6/83, `hno_block_4_1_erkrankungen_des_hoerorgans.zip` 1/42,
`anatomie_huefte_knie_SCORM.zip` 12/402 - alle Zahlen exakt wie in
früheren Schritten dokumentiert, keine Parser-Regression durch diesen
Schritt): Vorschau-Kapitelzahl stimmt in allen vier Fällen exakt mit der
tatsächlich übernommenen Kapitelzahl überein; Abbrechen der Vorschau lässt
den bestehenden (leeren) Kurs unverändert; der dauerhafte Bericht ist über
den Statusleisten-Button erreichbar und wieder schließbar; eine eigens
gebaute Test-HTML-Datei mit einer leeren Quiz-Antwortoption wird
importiert UND die leere Antwort erscheint korrekt kapitelbezogen als
Befund in der Vorschau. Null Konsolenfehler über den gesamten Lauf
(inklusive des 14,7-MB-Realdatei-Imports). Zusätzlich die drei
bestehenden funktionsübergreifenden Skripte aus den Schritten 08/09/10
erneut komplett grün (nach Anpassung an die neue Vorschau: ein Klick auf
"Übernehmen" nach dem Datei-Picker) - keine Regression.

**Verbleibende Einschränkung:** Befunde sind kapitel-, nicht blockgenau
verknüpft (siehe oben). Interne Verweise werden erkannt und gemeldet, aber
nicht durch ein neues Kapitel-Navigationsziel ersetzt - das wäre ein
eigenständiges Reader-Feature. Bullet 5 bleibt funktional, aber nicht
strukturell (kein `importer/adapters/`-Verzeichnis) getrennt - bewusste
Abwägung gegen das Risiko einer Umstrukturierung des breit geprüften
bestehenden Parsers.

### Schritt 12 — Exportvorschau und Moodle-Assistent ergänzen (abgeschlossen 2026-09-10)

**Dateien:** `core/validation.js` neu, `editor/reader.js` (grundlegend
umgebaut), `exporter/exporter.js` (`buildPlayerHTMLForPreview()` neu,
Validierungsdialog), `exporter/scorm-runtime.js` (`findAPI()`
Cross-Origin-sicher gemacht), `player/player-runtime.js` (Status-Sync an
die Vorschau), `storage/assets.js` (`resolveCourseAssetsForPreview()`
neu), `app.js` (Moodle-Einstellhilfe im Datei-Menü), i18n-Dateien.

**Vorschau nutzt jetzt denselben Renderer wie der Export** (Kern des
Prüfkriteriums: "Vorschau stimmt mit dem tatsächlichen Paket überein").
Vorher baute `editor/reader.js` eine eigene, separat gepflegte
Ein-Kapitel-Ansicht (eigenes CSS, eigene Fußnavigation per generiertem
`onclick` + Kanal-ID) - dadurch fehlten Deckblatt, Ablaufübersicht,
Fortschrittsbalken und Punkteanzeige in der Vorschau komplett, obwohl der
echte Export sie längst hatte (Schritt 07). Jetzt lädt der Reader
`exporter/exporter.js#buildPlayerHTMLForPreview()` - ruft intern
UNVERÄNDERT `buildPlayerHTML()` auf (dieselbe Funktion, die auch die
echte SCORM-ZIP befüllt) und bindet die vier `shared/*.js`-Laufzeiten
sowie das CSS nur INLINE statt als externe Dateien ein (ein
`srcdoc`-Iframe hat kein echtes Dateisystem für relative Pfade wie
"shared/style.css"). Kapitelnavigation läuft dadurch GENAU wie im echten
Paket innerhalb des Iframes selbst (`player/player-runtime.js`, TOC-Klick
oder Fuß-Navigation) - die äußere Reader-Leiste ist seither nur noch für
Dinge zuständig, die es im echten Paket nicht gibt (siehe unten).

**Dabei gefundener und behobener Fehler, der die Wiederverwendung erst
möglich machte:** `exporter/scorm-runtime.js#findAPI()` griff beim
Hochlaufen des Fensterbaums ungeschützt auf `win.API`/`win.parent` zu.
Im echten Export (direkt geöffnete Datei oder normal eingebettetes
LMS-Iframe) nie ein Problem - im Reader-Iframe (bewusst
`sandbox="allow-scripts"` OHNE `allow-same-origin`, siehe F09/Schritt 04)
hat das übergeordnete Fenster aus Sicht des Iframes eine fremde Origin;
der Zugriff auf ein beliebiges eigenes Feld wie `.API` (anders als die
feste, kleine Cross-Origin-Positivliste `parent`/`top`/`opener`/...)
wirft dort einen `SecurityError`. Unbehandelt hätte das die gesamte
Vorschau-Seite abgebrochen. Behoben mit einer `safeGet()`-Hülle um jeden
Eigenschaftszugriff in `findAPI()` - wirkt sich auf den echten Export
nicht aus (dort liefert `safeGet` einfach denselben Wert wie zuvor), war
aber Voraussetzung dafür, dieselbe Runtime überhaupt sandboxed laden zu
können. Fund und Fix VOR jeder Playwright-Prüfung durch Nachdenken über
die Cross-Origin-Regeln - beim anschließenden Test bestätigt (`findAPI()`
läuft im Standalone-Modus, kein Fehler).

**"Persönliche Leseeinstellungen" vom Kursinhalt getrennt** (Prüfkriterium
Bullet 3) - UND ein bestehendes Problem dabei behoben: der alte
Theme-Wähler im Reader rief `State.update()` auf und schrieb damit
tatsächlich das ECHTE Kursdesign fest, sobald man in der Vorschau nur
"mal reinschauen" wollte - das Gegenteil von "getrennt". Jetzt ist die
Theme-Vorschau rein lokal (`previewThemeId` in `editor/reader.js`, nie in
`State`) und live: ein Klick schickt nur das neu berechnete CSS
(`design/renderer.js#generateCSS()` mit überschriebenem Theme, auf einem
Schattenobjekt) per `postMessage` an eine kleine, in die Vorschau
eingebettete Bruecke (`PREVIEW_BRIDGE_JS`), die es als zusätzliches
`<style>`-Element einfügt - KEIN `iframe.srcdoc`-Neuladen. Das ist mehr
als Kosmetik: ein Neuladen hätte auch die komplette JS-Ausführung im
Iframe zurückgesetzt und damit jede in der Vorschau bereits beantwortete
Quizfrage stillschweigend verworfen. Schriftgröße läuft über dieselbe
Brücke, aus demselben Grund live statt per Neuladen. "Test zurücksetzen"
separat nicht nötig: die Vorschau startet ohnehin bei jedem Öffnen neu
(kein State bleibt zwischen Sitzungen erhalten, anders als im echten
SCORM-Export mit `cmi.suspend_data`) - es gibt keinen fortbestehenden
Testfortschritt, den man extra zurücksetzen müsste.

**Umschaltung Desktop/Tablet/Handy** (Bullet 2): drei Buttons in der
Reader-Leiste setzen eine CSS-Variable (`--reader-frame-width`) auf dem
Iframe-Wrapper - 100 % Breite (Desktop), 768px (Tablet), 390px (Handy),
dieselben Referenzbreiten wie Schritt 09.

**Export-Validierung** (`core/validation.js`, neu, bewusst reine
Funktionen ohne i18n-Import wie `core/templates.js` - Meldungstexte kommen
als Schlüssel+Parameter zurück, `exporter/exporter.js` übersetzt sie):
prüft vor jedem SCORM-Export auf leere Kapitel (Warnung - Auslegung von
"unerreichbare Kapitel": ScriptBase hat noch keine Verzweigungen,
siehe Schritt 14, daher ist "erreichbar" heute gleichbedeutend mit
"existiert"; ein Kapitel OHNE jeden Block gilt als Inhaltslücke), fehlende
Bilder (Warnung) sowie - **Kern-Prüfkriterium, wörtlich** - ungültige
bewertete Fragen (MC ohne Fragetext oder mit weniger als zwei gültigen
Antwortoptionen, Wahr/Falsch ohne Aussage, Lückentext ohne Text/Lösung,
Zuordnung mit weniger als zwei vollständigen Paaren, Bildklick ohne
Bild/Markierungen) sowie ungültige `course.scorm`-Einstellungen
(Bestehensgrenze außerhalb 0–100, unbekannte Abschlussregel) als
BLOCKIERENDE Fehler. `runExport()` zeigt bei jedem Befund einen Dialog
(`showValidationDialog()`): bei reinen Warnungen mit "Trotzdem
exportieren", bei mindestens einem Fehler OHNE diese Option - der Export
ist dann schlicht nicht möglich, exakt wie im Prüfkriterium gefordert.
Jeder blockbezogene Befund trägt `blockId`+`chapterId` (hier, anders als
beim kapitelweiten Import-Bericht aus Schritt 11, ohne Einschränkung
blockgenau möglich - die Validierung läuft direkt über das bereits fertige
Kursmodell, nicht über einen HTML-Walk mit unbekanntem Zielkapitel) und
einen "Zum Block springen"-Knopf: `jumpToBlock()` aktiviert das
betroffene Kapitel, wählt den Block aus (`editor/selection.js#selectBlock()`,
Schritt 10 - dieselbe sichtbare Hervorhebung wie bei manueller Auswahl)
und scrollt ihn ins Bild. Ersetzt die bisherige Ad-hoc-Prüfung in
`runExport()` (nur leere Interaktionsblöcke, nur ein `confirm()`, kein
Sprung-Ziel, kein Unterschied zwischen Hinweis und Blockade). Bewusst nur
für den SCORM-Export verdrahtet, nicht für `web-exporter.js` - "bewertete
Frage" ist ein SCORM-/LMS-Konzept (Notenübertragung), eine reine Webseite
kennt keine Bewertung.

**Verständliche Profile + Moodle-Hilfe** (Bullet 6): SCORM- und
Web-Export-Button tragen jetzt erklärende Tooltips (was der jeweilige
Export ist und wofür er gedacht ist, nicht nur der Formatname). Neuer
Menüpunkt "Moodle-Einstellhilfe" im Datei-Menü zeigt eine kurze,
statische Schritt-für-Schritt-Anleitung fürs Hochladen in Moodle
(getestet gegen die dokumentierte Zielversion 5.2.2) - kein Ersatz für
die echte Moodle-Abnahme (weiterhin offen, siehe unten), aber genug, um
ohne Suche in der Moodle-Doku loszulegen.

**Beim Testen gefundener echter Inhaltsmangel im vorhandenen
Test-/Reviewmaterial (kein App-Fehler):** der reale Testkurs
`Dateien/anatomie_huefte_und_knie.zip` enthält 9 MC-Fragen mit
inhaltlich vorhandenem Fragetext, aber VIER LEEREN Antwortoptionen (z.B.
"Welche drei Knochen verschmelzen zum Os coxae?" ganz ohne
Auswahlmöglichkeiten) - vor Schritt 12 hat das niemand systematisch
geprüft, die neue Validierung deckt es jetzt zuverlässig auf und
blockiert den Export zu Recht. Für das bestehende funktionsübergreifende
Prüfskript (das die SCORM-Paketstruktur testen will, nicht die
inhaltliche Vollständigkeit dieser speziellen Testdatei) programmatisch
vor dem Export repariert, mit Verweis auf diesen Befund im Skript
dokumentiert.

**Prüfung:** `npm test`: 146/146 (12 neue Tests für
`core/validation.js`, decken u.a. das Kern-Prüfkriterium mit exakter
`blockId`-Verknüpfung ab). Drei neue Playwright-Skripte:
`step12-reader-check.mjs` (9 Prüfpunkte - Deckblatt/Ablaufübersicht/
Fußnavigation sichtbar wie im echten Export, äußere UND direkte
Iframe-Navigation inkl. Positions-Sync, Quiz im Standalone-SCORM-Modus
interaktiv, Theme-Vorschau live ohne den echten Kurs zu ändern UND ohne
laufenden Quizstatus zu verwerfen, Schriftgröße live, Ansichtsbreiten,
Escape+Fokus-Rückkehr, keine Konsolenfehler) und `step12-export-check.mjs`
(5 Prüfpunkte - Kern-Prüfkriterium wörtlich: ungültige Frage blockiert
den Export vollständig und "Zum Block springen" wählt exakt den
richtigen Block aus; vollständig gültiger Kurs exportiert ohne
Unterbrechung; reine Warnungen erlauben "Trotzdem exportieren"; die
Moodle-Einstellhilfe ist erreichbar; keine Konsolenfehler). Alle vier
bestehenden funktionsübergreifenden Skripte aus den Schritten 08–11
liefen nach dem Umbau zunächst gegen zwei eigene Testskript-Annahmen
(siehe unten), nach deren Korrektur wieder vollständig grün - inklusive
des oben beschriebenen echten Inhaltsmangel-Fundes im Realdatensatz.

**Beim Bau/Testen gefundene und behobene Fehler in der eigenen
Test-Infrastruktur (nicht im Produktcode):**
- `tests/reader-navigation.test.js` prüfte per Regex exakte
  Code-Zeilen aus der alten, jetzt bewusst ersetzten Kanal-ID-Architektur
  (F09-Regressionstest aus Schritt 04) - auf die neue Architektur
  angepasst, OHNE die eigentliche F09-Schutzeigenschaft (kein direkter
  `parent.document`-Zugriff, Absenderfenster-Prüfung vor jeder Aktion, enge
  Positivliste erlaubter Nachrichtentypen) aufzuweichen.
- Ein Playwright-Testskript wartete nach dem Schließen eines Overlays nur
  300ms, obwohl der eigene `ui/overlay.js#closeOverlay()`-Fallback aus
  Schritt 10 bis zu 400ms braucht, wenn `animationend` nicht feuert -
  behoben durch Warten auf das tatsächliche Verschwinden
  (`waitForSelector(..., {state:"detached"})`) statt eines geratenen
  festen Timeouts.

**Verbleibende Einschränkung:** Kein Screenreader-Test der neuen
Vorschau-Bedienelemente (Schritt 15). Web-Export bleibt ohne
Validierungsgate (siehe oben, bewusste Auslegung). "Unerreichbare
Kapitel" ist heute gleichbedeutend mit "leeres Kapitel" - eine echte
Erreichbarkeits-Prüfung über Verzweigungen hinweg setzt Schritt 14 voraus.
Kein echter Moodle-Test der neuen Vorschau/Validierung (weiterhin keine
Instanz in dieser Umgebung verfügbar, siehe Zwischenabnahme 1/R3-Abnahme
in ARBEITSPLAN.md).

### Review-Befunde nach Schritt 12 behoben (2026-09-10, Branch `fix/review-findings`)

Kein eigener Arbeitsplan-Schritt, sondern eine gesonderte Review-Runde über
den bis Schritt 12 erreichten Stand, auf explizite Anfrage durchgeführt.
Ergebnis in zwei Commits: zuerst die als kritisch/hoch eingestuften Befunde,
danach drei beim Nachkontrollieren zusätzlich gefundene Lücken.

**Dateien:** `exporter/scorm-runtime.js` (`findAPI()`, `cmi.suspend_data`-
Überlaufschutz), `editor/editor.js` (Fokus-Erhalt bei `render()`),
`editor/reader.js` + `player/player-runtime.js` (Escape-Weiterleitung aus
dem Iframe), `exporter/quiz-runtime.js` + `core/validation.js`
(`quiz_multi`/`hotspot` ohne gültige Lösung), `exporter/exporter.js` +
`exporter/manifest.js` (doppelter `index.html`-Manifesteintrag), i18n-Dateien
(Reader-Bedienleiste), `core/state.js` (Tab-Konflikt blockiert jetzt
tatsächlich, `setCourse()`-Validierung), `content/sanitize.js`
(`sanitizeUrl()` gegen schema-relative URLs).

**Kritisch:**
- SCORM-Bewertung zählte verwaiste Antworten eines früheren Exports mit
  (`score.raw` konnte über 100 % oder `Infinity` werden, fälschlich
  `completed`). `buildScormRuntime()` filtert Antworten jetzt gegen die
  aktuellen `questionIds`; ohne Übergabe weiterhin ungefiltert
  (rückwärtskompatibel).
- Jeder "laute" `State.update()` (z. B. Feldwechsel per Klick) baute den
  Canvas synchron neu auf, WÄHREND der Browser noch den Fokus auf das
  angeklickte Feld legen wollte - dessen Knoten existierte danach bereits
  nicht mehr, Tastatureingaben gingen spurlos verloren. `render()` merkt
  sich jetzt das per `event.relatedTarget` anvisierte Feld/Button vor dem
  Abriss und stellt Fokus (Cursor ans Feldende) gezielt wieder her.

**Hoch:**
- Reader: Escape schloss nicht mehr, wenn der Fokus im Iframe lag
  (Regression aus Schritt 12s Umbau auf den gemeinsamen Player) -
  `player-runtime.js` meldet Escape jetzt per `postMessage` ans
  Elternfenster zurück.
- `quiz_multi` ohne markierte richtige Antwort (`block.correct = []`) wurde
  von der Runtime als "Option 0 ist richtig" fehlinterpretiert
  (`Number("") === 0`). Export-Validierung blockiert das jetzt; die Laufzeit
  härtet zusätzlich ab. Gleiche Härtung für `hotspot` mit `correct` ohne
  passenden Hotspot.
- Reader-Bedienleiste war komplett unübersetzt (hartcodiertes Deutsch auch
  bei englischer/estnischer UI) - jetzt über `i18n/*.js` (`reader.*`-
  Schlüssel).
- `imsmanifest.xml` listete `index.html` doppelt als `<file>`
  (`exporter.js` setzt `files["index.html"]` bereits vor dem
  `buildManifest()`-Aufruf) - dedupliziert.

**Härtung im Zuge der obigen Fixes:**
- `findAPI()`: Gesamt-Hop-Zähler über parent-Walk UND opener-Fallback
  verhindert einen Stack-Overflow bei zirkulären `opener`-Referenzen.
- `cmi.suspend_data`: Überlaufschutz gegen das SCORM-1.2-Limit von 4096
  Zeichen (verwirft älteste Antworten zuerst statt stillen Datenverlusts).

**Beim Nachkontrollieren zusätzlich gefunden (zweiter Commit):**
- Tab-Konflikt (`BroadcastChannel`, Schritt 06) löste bisher nur eine
  dismissable Warnung aus - kein Code verhinderte, dass der Autosave dieses
  Tabs den frischeren Stand des anderen Tabs beim nächsten Debounce-Zyklus
  trotzdem überschrieb. `runPersist()` blockiert Schreibvorgänge jetzt
  während `saveState.conflict`; `dismissConflict()` (bewusste Entscheidung,
  in diesem Tab weiterzuarbeiten) hebt die Blockade auf und sichert
  zurückgehaltene Änderungen sofort nach. Dabei einen zweiten,
  vorbestehenden Bug gefunden: `reset()` setzte `conflict` nie zurück
  (`setSaveState()` behält es über normale Statuswechsel bewusst bei) -
  bisher folgenlos, da nichts darauf gate-te.
- `State.setCourse()` nahm jedes Objekt ungeprüft an - einziger Schreibpfad
  ohne Schema-Prüfung. Validiert jetzt vor der Übernahme; ungültige Objekte
  werden abgelehnt, der bestehende Kurs bleibt erhalten. Alle aktuellen
  Aufrufer übergeben bereits valide Kurse, keine Verhaltensänderung für sie
  - reiner Schutzwall gegen künftige Bugs.
- `sanitizeUrl()`: eine mit `//` beginnende URL wurde bisher wie ein
  absoluter Pfad behandelt, obwohl ein Browser sie als schema-relativ
  interpretiert (faktisch `https://...`). Erlaubte so externe Bilder/Tracker
  in einem SCORM-Export einzuschleusen, obwohl die Policy nur relative
  Pfade/Anker zulassen soll. Ein einzelner führender Slash bleibt erlaubt.

**Prüfung:** `npm test` stieg über die beiden Commits von 146/146 auf
164/164 auf 172/172 (neue/erweiterte Tests: `assessment-scoring`,
`exporter-manifest`, `core-validation`, `reader-navigation`,
`quiz-runtime` neu, `state-tab-conflict` neu mit echten
`BroadcastChannel`-Instanzen, `content-sanitize`). Reader-/Fokus-/
Escape-Fixes zusätzlich mit Playwright in echtem Chromium nachgestellt.

### Zweite Review-Runde über dieselben Fixes (2026-09-11)

Nachkontrolle mit `/code-review` (Effort "high", mehrere parallele
Prüf-Agenten) über genau den Änderungssatz oben. Befund: die kritischen/hohen
Punkte waren behoben, aber **zwei Fixes waren nur an einer von zwei Stellen
gezogen worden** - dieselbe Bugklasse blieb daneben offen. Diese Runde
schließt das plus sechs weitere reale Lücken.

**Dieselbe Bugklasse, andere Stelle (der eigentliche Anlass):**
- `exporter/block-to-html.js#renderQuiz()`: der quiz_multi-Fix ("leeres
  `data-correct` heißt NICHT Option 0") fehlte bei der Single-Choice-Frage
  komplett - `data-correct="${block.correct ?? 0}"` gab ohne hinterlegte
  Lösung stillschweigend Option 0 als richtig aus. Jetzt leer statt geraten,
  dazu die passende Export-Blockade (`validation.quiz_no_correct`, neuer
  i18n-Schlüssel in de/en/et) und eine Härtung in
  `exporter/quiz-runtime.js` (`NaN` → explizit `-1`).
- `content/sanitize.js`: `sanitizeUrl()` blockte `//evil.example/x`, aber
  (a) nicht die Backslash-Varianten (`/\`, `\/`, `\\` - die URL-Spezifikation
  behandelt `\` gegen eine http(s)-Basis wie `/`), (b) nicht URLs mit
  eingestreutem Tab/CR/LF (Browser entfernen die VOR der Interpretation,
  `/<TAB>/evil.example` ist faktisch `//evil.example`) und (c) gar keine
  Rich-Text-Links: `<a href>` lief über DOMPurifys Default-URI-Regex, deren
  `[^a-z]`-Zweig einen führenden Slash erlaubt. Jetzt eigene
  `ALLOWED_URI_REGEXP` (`SAFE_LINK_URL`, mailto:/tel: bleiben erlaubt) und
  Steuerzeichen-Normalisierung vor der Prüfung. Gegen das TATSÄCHLICH
  ausgelieferte `vendor/dompurify/purify.min.js` (3.4.15) verifiziert, nicht
  nur gegen das npm-Paket der Tests.

**Weitere behobene Befunde:**
- `core/schema.js`: Block-ID-Eindeutigkeit wurde pro Kapitel geprüft (Set pro
  `validateChapter()`-Aufruf), nicht kursweit. Zwei gleichnamige Fragen in
  verschiedenen Kapiteln rutschten so durch `setCourse()` und teilten sich
  beim Export einen Antwort-Slot (`answers[id]`) - das Beantworten der einen
  hätte die andere mitbewertet.
- `editor/editor.js`: die neue Fokus-Wiederherstellung merkte sich Buttons
  über ihre Position. Löscht der Klick selbst eine Zeile (Checkliste,
  Hotspot), zeigt derselbe Index danach auf den Löschknopf der NACHBARZEILE -
  ein reflexartiges Enter hätte die falsche Zeile entfernt. Jetzt werden
  Anzahl und Klasse mitgeprüft; passt etwas nicht, gibt es lieber gar keinen
  Fokus als den falschen. Außerdem wird die Block-Hülle per Vergleich statt
  per Attribut-Selektor gesucht (eine `block.id` mit Anführungszeichen hätte
  `querySelector()` mit einer DOMException aus `render()` geworfen).
- `core/state.js` (Tab-Konflikt, zweite Hälfte): erkannt wurde nur, wenn
  dieser Tab im Moment der Fremdspeicherung selbst schon dirty war. Ein zu
  dem Zeitpunkt SAUBERER Tab merkte nichts, war ab da aber veraltet - seine
  erste spätere Änderung (oder ein `flushPersist()` vor Export/Vorschau)
  hätte den frischeren Stand des anderen Tabs still überschrieben. Neues
  `baselineOutdated`-Flag, das `runPersist()` - der eine Durchlass-Punkt -
  zum sichtbaren Konflikt eskaliert.
- `core/state.js#dismissConflict()`: der Kommentar versprach ein SOFORTIGES
  Nachsichern, tatsächlich lief nur ein 400ms-Debounce. Dabei gezeigt, dass
  auch `flushPersist()` hier nicht genügt - es schreibt nur, wenn noch ein
  Debounce-Timer läuft, und genau der ist nach dem blockierten Versuch weg
  (erst der Test hat das aufgedeckt, der erste Fixversuch war wirkungslos).
  Jetzt direkter `runPersist()`-Aufruf.
- `exporter/scorm-runtime.js`: `VALID_QUESTION_IDS`/`answers` waren normale
  Objekte - eine Frage-ID exakt `"__proto__"` wäre dort nie eine eigene
  Eigenschaft geworden (geerbter Setter) und die Frage fälschlich als
  "verwaist" verworfen. Jetzt `Object.create(null)`.
- `exporter/scorm-runtime.js#encodeSuspendData()`: die Kürzungsschleife brach
  ab, sobald keine Antwort mehr übrig war - ein überlanges Präfix (sehr lange
  Kapitel-ID, von `core/schema.js` nicht längenbegrenzt) lieferte trotzdem
  einen zu langen String, also genau den stillen Datenverlust, den die
  Kürzung verhindern soll. Zusätzlich lief sie in O(n²) (kompletter
  Neuaufbau je verworfenem Eintrag) auf einem Pfad, der bei jeder Antwort und
  alle 30s läuft - jetzt einmal messen, einmal zusammensetzen.

**Prüfung:** `npm test` 172/172 → **190/190** (18 neue Tests: Backslash-/
Tab-Umgehung, Rich-Text-Links inkl. Gegenproben, Single-Choice ohne Lösung in
Validierung/Export/Runtime, kapitelübergreifende Block-IDs, `__proto__`-ID,
überlange Kapitel-ID, sauberer Tab mit nachträglicher Eskalation).

**Bewusst NICHT geändert:**
- `State.update()` bekommt weiterhin keine `validateCourse()`-Prüfung. Sie
  liefe bei praktisch jeder Editor-Änderung über den gesamten Kurs - der
  Preis auf dem heißesten Pfad steht in keinem Verhältnis; `setCourse()`
  (Import/Laden) bleibt die sinnvolle Schwelle.
- `findAPI()`s gemeinsamer Hop-Zähler (20) könnte theoretisch eine sehr tief
  verschachtelte, aber nicht-zirkuläre Fensterkette zu früh aufgeben. In
  realen LMS-Einbettungen unrealistisch; der Schutz gegen die zirkuläre
  `opener`-Kette wiegt schwerer.
- Die doppelte `collectQuestionIds()`/`buildScormRuntime()`-Verdrahtung in
  `exporter/exporter.js` (Export und Vorschau) bleibt - reine Wartbarkeit,
  kein Fehlverhalten.

**Verbleibende Einschränkung:** Kein separates Review-Befundedokument
angelegt - Befunde nur in den Commit-Messages und hier festgehalten. Diese
Runde ist rein durch Node-Tests und eine direkte Prüfung des vendored
DOMPurify abgesichert; **keine Browserprüfung**, weil Playwright in dieser
Umgebung nicht installiert ist. Besonders der Fokus-Fix in `editor/editor.js`
ist damit nur logisch, nicht im echten Browser nachgestellt - beim nächsten
Lauf mit Playwright nachholen (Checkliste: Zeile löschen, danach Fokus
prüfen).

### Importer-Bugs an einer realen Fremddatei gefunden und behoben (2026-09-11)

Anlass: Nutzer meldete bei einem bereits importierten Kurs doppelte
Kapitelüberschriften und doppelte Box-Labels ("Zur Reflexion" zweimal). Beide
Bugs im Code bestätigt (siehe unten), zusätzlich anhand einer neuen, echten
Testdatei (`Dateien/beugesehnen_SCORM.zip`, 11 Kapitel, KI-generierter
Ergotherapie-Kurs) tatsächlich end-to-end importiert und geprüft - **nicht
nur gelesen**: `importer/importer.js` hatte bis dahin keine einzige Testdatei
und keinen bekannten Weg, es ohne echten Browser laufen zu lassen. Dafür
`tests/helpers/importer-env.js` neu gebaut (jsdom + echtes JSZip + echtes
DOMPurify + echtes `fake-indexeddb`, treibt `importZipFile()` vollständig
inklusive der Vorschau-Bestätigung durch) - liegt jetzt als wiederverwendbare
Testinfrastruktur vor, nicht nur als Wegwerfskript.

**Gefundene und behobene Bugs (alle in `importer/importer.js`):**
- **Doppelte Kapitelüberschrift:** Bei mehrseitigen Paketen kommt der
  Kapiteltitel aus dem Manifest/`<title>`/Dateinamen, während die Seite
  selbst fast immer zusätzlich eine eigene `<h1>` mit demselben Text trägt
  (der Mehrseiten-Import entfernte sie anders als der bereits bestehende
  Einzelseiten-Zerleger `htmlToChapters()` nicht). `htmlToBlocks()` bekommt
  jetzt den bereits feststehenden Titel als Parameter und entfernt die erste
  `h1-h3`, wenn ihr Text TEXTGLEICH dem Titel entspricht - eine eigenständige
  Überschrift mit anderem Wortlaut bleibt unangetastet.
- **Doppeltes Box-Label bei Reimport eigener Exporte:** `merke`/`tipp`/
  `reflexion`/`lernziele`/`aufgabe`/`eselsbrücke`/`klinik`/`info` ohne eigenen
  Titel bekommen beim Export ein festes `<strong>Label</strong>` vorangestellt
  (siehe `exporter/block-to-html.js`) - beim Wiedereinlesen erkannte der
  Importer nur `h3/h4/h5` als Titelzeile, das `<strong>`-Label blieb im
  content stehen und erschien beim nächsten Export ein zweites Mal. Neue
  `FIXED_BOX_LABELS`-Tabelle erkennt das Label (nur wenn es das GESAMTE erste
  Element ist, exakter Text) und entfernt es.
- **Navigationsleiste als Kursinhalt (neu gefunden, nicht vom Nutzer
  gemeldet):** Ein verbreiteter Vorlagen-Stil nutzt `scorm-nav`/`nav-btn`/
  `nav-progress`/`nav-balken` als Klassennamen für die Vor-/Zurück-Leiste samt
  Fortschrittsbalken - keine dieser Klassen stand in `CHROME_CLASSES` (dort
  nur `nav-bar`/`navbar`/... aus einer anderen Vorlage). Die komplette
  Navigation landete dadurch in JEDEM Kapitel als sichtbarer Text/Link.
- **`<button>` in `<p>` hinterließ nackten Text (neu gefunden):** Der
  `<p>`-Zweig übernahm bisher blind `el.innerHTML` ohne Chrome-Filterung -
  anders als der generische Container-Walk. Zwei "Auswerten"/"Noch
  einmal"-Buttons eines Selbsttests (gültiger Fließtext-Inhalt eines `<p>`)
  wurden von DOMPurify später nur der Tags beraubt, ihr Text blieb als
  Kursinhalt übrig. `<p>` filtert Chrome-Nachfahren jetzt genauso wie der
  Container-Walk.
- **Kompletter Abschlusstest ohne jede Antwortoption (schwerwiegendster Fund,
  neu entdeckt):** Ein zweites MC-Format (typisch für Abschlusstests) ohne
  `.atm-mc`-Hülle - vier `<label>` direkt als Kinder, richtige Antwort als
  `data-loesung="<Index>"` auf dem Fragen-Container selbst (so wertet es auch
  das eigene `<script>` der Quelle aus). Der bestehende `atm("frage")`-Zweig
  griff zwar (Substring-Treffer), erkannte aber weder das Format noch die
  vier Antworten und nahm nur die Fragezeile als Text - **alle zwölf Fragen
  des Abschlusstests der Testdatei landeten ohne jede Antwortoption im Kurs,
  aus einer bestehbaren Prüfung wurden zwölf funktionslose Textzeilen**. Neuer
  Zweig erkennt `data-loesung` und baut daraus einen echten QUIZ-Block; gegen
  die Testdatei stichprobenartig geprüft (`data-loesung="0"` und `="3"` exakt
  gegen den sichtbaren Optionstext verglichen, nicht nur strukturell).
- **"Mitdenkfrage" mit aufklappbarer Lösung ging komplett verloren (neu
  gefunden):** `<div class="atm-frage"><p>Frage</p><details
  class="atm-loesung">Lösung</details></div>` ohne `.atm-mc` nahm bisher NUR
  die Fragezeile, die komplette Lösung verschwand kommentarlos (kein Feld
  hätte sie aufgefangen, anders als bei fehlenden Bildern gab es dafür nicht
  einmal einen Bericht-Eintrag). Wird jetzt als AUFGABE-Block mit `content`
  (Frage) und `solution` (Lösung, weiterhin einklappbar) übernommen - erhält
  damit auch das "erst selbst nachdenken" der Quelle, statt beides sofort
  sichtbar untereinanderzuwerfen.

**Bewusst nicht übernommen:** Die `.erklaerung`-Begründung des neuen
Abschlusstest-Formats wird verworfen, nicht als Text angehängt - ScriptBase
hat noch kein Feld für erklärendes Feedback nach der Antwort (Arbeitsplan
Schritt 14, weiterhin offen); sie roh anzuhängen würde die Antwort direkt
unter der Frage verraten.

**Nachtrag auf ausdrücklichen Wunsch ("bitte lösen und anpassen"):** Von den
oben als "nicht optimal dargestellt" notierten neuen Layout-Mustern zwei
weitere mit echtem Fidelity-Gewinn nachgezogen (die übrigen - `atm-karte`
Kartenraster, `atm-praxis`, `atm-akte`, `atm-auftrag` - degradieren bereits
über den bestehenden Container-Walk zu brauchbarem Heading+Text, kein
zusätzlicher Handlungsbedarf):
- **`atm-zeit-schritt`** (Heilungsphasen-Zeitverlauf: Tag-/Wochenangabe +
  Phasentitel + Erklärung): Zeitangabe (`.atm-zeit-zeit`) und Phasentitel
  (`.atm-zeit-titel`) wurden bisher zu ZWEI eigenständigen, gleichrangigen
  Textblöcken VOR den Erklärungsabsätzen - kein Inhaltsverlust, aber die
  Gliederung ging verloren. Werden jetzt zu einer Kapitelunterüberschrift
  ("Tag 0 bis 7 – Entzündungsphase") zusammengefasst, der Rest folgt normal.
- **`<details class="atm-karteikarte">`** (Frage/Antwort-Karteikarte,
  Auffrischungskapitel): dasselbe Frage+aufklappbare-Antwort-Muster wie die
  bereits behobene "Mitdenkfrage", nur mit anderem Klassennamen direkt auf
  `<details>` statt auf einem umschließenden `atm-frage`-Container - wurde
  von der bestehenden Erkennung nicht erfasst. `<summary>` und Antwort wären
  als zwei-drei gleichrangige, SOFORT SICHTBARE Textblöcke erschienen und
  hätten die Karteikarte damit spoilern verraten. Jetzt wie die Mitdenkfrage
  als AUFGABE-Block mit `content` (Frage) und `solution` (Antwort).

Eigener Flüchtigkeitsfehler beim ersten Entwurf des Karteikarte-Fixes: Zugriff
auf ein nicht existierendes `tag`-Parameter in `collectAtmBlocks(el, ctx)`
(`ReferenceError`, brach den gesamten Import ab) - keiner der 198 zu dem
Zeitpunkt bestehenden Tests deckte den Pfad ab, da noch kein Test dafür
existierte. Nur durch den erneuten End-to-End-Lauf gegen die reale Testdatei
gefunden, VOR dem Commit; `el.tagName.toLowerCase() === "details"` behoben
und zwei neue Tests dafür ergänzt (siehe unten) - Lehre: ein neuer
Codepfad ohne Test bleibt auch bei sonst hoher Testabdeckung unentdeckt,
solange kein Test ihn tatsächlich durchläuft.

**Gegenprobe über ALLE realen Testdateien (auf Nachfrage "prüfe nochmal
gegen") - drei weitere Bugs gefunden:** Bis hierhin war nur gegen die neue
`beugesehnen_SCORM.zip` geprüft worden. Ein Durchlauf über alle fünf Dateien
in `Dateien/` (1268 Blöcke) mit automatischer Prüfung auf Titel-Dubletten,
Label-Dubletten, Bedienelement-Text, leere Quizze, rohe Struktur-Tags und
Exportfehler meldete **32 Befunde** - davon 23 echte, neue Bugs:
- **Label-Entfernung war an "keine Überschrift gefunden" gekoppelt** (11×):
  Nach einem DOPPELTEN Export/Import-Durchlauf stehen beide Artefakte
  nebeneinander (`<strong>Lernziele dieses Kapitels</strong><h3>Lernziele
  dieses Kapitels</h3>` - real so in `anatomie_huefte_und_knie.zip`). Weil
  eine Überschrift gefunden wurde, übersprang der Fix die Label-Prüfung
  komplett. Beide Prüfungen laufen jetzt unabhängig voneinander.
- **Chrome-Überschrift verdeckte die echte Dublette** (1×): Die erste
  Überschrift im Dokument ist bei einem ScriptBase-Eigenexport die
  Chrome-Zeile `<h2 class="cf-chapter-title">` (oder das `<h2>Ablauf` der
  TOC-`<nav>`). `querySelector("h1, h2, h3")` traf also die Chrome-Zeile,
  entfernte die (die ohnehin herausfliegt) und ließ die echte, doppelte
  `<h1>` dahinter stehen. Chrome-Überschriften inklusive solcher in einem
  Chrome-Container werden jetzt übersprungen.
- **Kapitel-Wegmarke in jedem Kapitel** (11×): Die kleine graue Zeile
  "Beugesehnenverletzungen der Hand · Kapitel 3 von 11" über der
  Kapitelüberschrift blieb als Inhaltsblock stehen, obwohl der Player
  Kurstitel UND Kapitelposition selbst erzeugt. Schlimmer: nach einem Import
  stimmt ihre Nummer nicht mehr zwangsläufig ("Kapitel 0" und "Kapitel 2" auf
  der dritten Seite von `anatomie_huefte_und_knie.zip`). Wird jetzt über ein
  bewusst eng gefasstes Muster (gesamter Absatz = kurzer Text + Trennzeichen
  + "Kapitel N[ von M]") verworfen und im Import-Bericht vermerkt.

Verbleibende 9 Befunde sind **kein Importfehler**, sondern der in Schritt 12
bereits dokumentierte Inhaltsmangel der Quelldatei: `anatomie_huefte_und_knie.zip`
enthält 9 MC-Fragen mit Fragetext, aber vier buchstäblich leeren
Antwort-Buttons (`<button class="sb-opt" data-i="0"></button>`) - gegen die
Rohdatei nachgeprüft; die Export-Validierung blockiert sie zu Recht.

Nebenbefund in der eigenen Testumgebung: `svgToDataUri()` scheiterte unter
Node an fehlendem `XMLSerializer` (im Browser vorhanden) - Inline-SVGs wären
im Test lautlos verloren gegangen. In `tests/helpers/importer-env.js` ergänzt;
die HNO-Datei bringt seitdem ihr Inline-SVG korrekt als Bild mit.

**Prüfung:** `tests/importer-html-import.test.js` von 8 auf **14 Tests**
erweitert (neu: Zeitverlauf-Zusammenfassung, Karteikarte-als-Aufgabe inkl.
Prüfung, dass Frage+Antwort in GENAU einem Block bleiben; Chrome-Überschrift
verdeckt Dublette; Label+Überschrift gleichzeitig; Kapitel-Wegmarke inkl.
Gegenprobe, dass ein Fließtext mit derselben Zeichenfolge bleibt). `npm test`:
190 → 198 → 200 → **204**. Abschließender Lauf über alle fünf Realdateien:
**0 Befunde außer den 9 bekannt leeren Quellfragen** (1233 Blöcke). Zusätzlich
beide Male end-to-end gegen die reale
`beugesehnen_SCORM.zip` verifiziert (zuletzt 391 Blöcke nach dem
Zusammenfassen, vorher 411): 0 verbliebene Duplikate-Befunde einer eigens
gebauten automatischen Prüfung, 0 Exportfehler über alle Blöcke einzeln durch
`blockToHTML()` gejagt, alle 12 Abschlusstest-Fragen mit vier echten Optionen
und stichprobenartig gegen die Quelldatei verifizierter richtiger Antwort,
alle drei Karteikarten und alle drei Zeitverlauf-Phasen inhaltlich geprüft.
**Keine Browserprüfung** (Playwright hier nicht installiert) - die
Vorschau-Bestätigung läuft über einen echten Klick auf `.confirm-ok` im
jsdom-DOM, nicht über eine sichtbare gerenderte Seite.

### Export gegen Quelldatei gegengeprüft (2026-09-11)

Erstmals wurde ein fertiges ScriptBase-Paket direkt gegen seine Quelldatei
gehalten: `Dateien/beugesehnen_SCORM.zip` (11 Seiten, Fremdmaterial) gegen den
daraus erzeugten Export `beugesehnenverletzungen_der_hand.zip`. Verglichen
wurden Struktur, Blockzahlen und — entscheidend — jede einzelne Textstelle der
Quelle gegen den Volltext des Exports.

**Vollständig übernommen:** 11 Kapitel in Manifest-Reihenfolge, 40 Fragen mit
132 Antwortoptionen (einschließlich des 12-Fragen-Abschlusstests), 6 Tabellen,
32 Listen, alle Merke-/Klinik-/Lernziel-/Eselsbrücken-/Muskelboxen.

**Ein schwerer Fehler gefunden und behoben (Commit `970334d`):** Der
SCORM-Export enthielt **kein einziges `<img>`**, obwohl alle 9 Bilddateien
(4,1 MB) im ZIP lagen. `sanitizeUrl()` ließ relative Pfade nur mit `./`- oder
`../`-Vorsatz durch; `extractCourseAssetsForExport()` schreibt Bildquellen aber
als `assets/<id>.jpg` ohne Vorsatz, seit das Paket in Schritt 07 flach neben
`index.html` gelegt wurde. `renderImage()` bekam `""` zurück und gab gar nichts
aus — samt `figcaption` und der darin stehenden Quellenangabe. In Moodle hätte
der Kurs null Abbildungen bei voller Dateigröße gezeigt. Der mehrseitige
Web-Export war nie betroffen (`../assets/` passte auf den bestehenden Zweig),
weshalb das über vier Lieferstände hinweg unbemerkt blieb.

**Lehre für künftige Prüfungen:** Ein Export lässt sich nicht daran messen, ob
er fehlerfrei durchläuft. Der Fehler war weder ein Absturz noch eine Warnung —
`sanitizeUrl()` tat genau das, was dasteht, und verwarf still. Erst der
Abgleich „Was ist im Paket, was davon wird referenziert?" machte ihn sichtbar.
Vor jeder Moodle-Abnahme gehört dieser Abgleich wiederholt.

**Verbliebener Verlust — eine einzige Ursache:** Von 884 geprüften Textstellen
kommen 94 nicht an, alle mangels Feedback-Feld (84 Antwort-Erklärungen aus
`.atm-feedback`, 10 aus `.erklaerung` des Abschlusstests). Daraufhin als
**Schritt 14a** im Arbeitsplan konkretisiert und vor Schritt 13 gezogen.
Fehlalarme des Vergleichs, die keine sind: 11 Kapitel-Wegmarken und die
„Auswerten"-Knöpfe werden absichtlich verworfen; die 9 Klinik-Titel wurden nur
wegen der Strichnormalisierung (`–` → `—`) als fehlend gemeldet.

### Import-Vorschau bündelt Befunde (2026-09-11, Commit `0ccbf30`)

Die Vorschau listete jedes Vorkommen einzeln — bei `beugesehnen_SCORM.zip` 45
fast identische Zeilen, weil jede der 11 Seiten dieselbe Navigation und
Wegmarke mitbringt. Gleichlautende Befunde werden jetzt nach Schweregrad und
Wortlaut gebündelt (Anzahl und Kapitelzahl als Zusatz, vollständige
Kapitelliste als Tooltip), und `info`-Befunde — also das, was der Importer
bewusst und richtig weglässt — stecken in einem zugeklappten Bereich. Dieselbe
Datei zeigt dadurch noch **eine** Warnung statt 45 Zeilen. Der Auslöser war
kein Parser-Fehler, sondern dass echte Warnungen im Rauschen untergingen.

### Schritt 14a — Antwort-Feedback nachgerüstet (abgeschlossen 2026-09-11)

Schließt den letzten bekannten Inhaltsverlust beim Import fremder Kurse (siehe
Abschnitt „Export gegen Quelldatei gegengeprüft"): 94 Textstellen gingen
verloren, weil ScriptBase kein Feld für Rückmeldungen nach der Antwort hatte.

**Datenmodell:** zwei optionale, leer vorbelegte Felder. `explanation` gilt der
ganzen Frage (alle sechs Fragetypen) und erscheint unabhängig von der Wahl;
`optionFeedback` liegt parallel zu `options` (nur `quiz`/`quiz_multi`) und
erscheint nur zur tatsächlich gewählten Antwort. Beide entsprechen genau den
zwei Formen, die das Fremdmaterial liefert (`.erklaerung` bzw. `.atm-feedback`).

**Dateien:** `core/block-types.js` (Vorbelegung), `content/sanitize.js`
(Bereinigung quer über alle Typen, vor dem `switch` — ein vergessener Zweig
wäre eine XSS-Lücke, da die Texte aus beliebigen ZIP-Dateien stammen),
`core/schema.js` (`optionFeedback` nie länger als `options`), `core/utils.js`
(`trimTrailingEmpty()`, von Editor und Importer gemeinsam genutzt),
`importer/importer.js` (beide Quellformate plus Rückweg aus dem eigenen
Export), `exporter/block-to-html.js` (`renderFeedbackData()`, in alle sechs
Fragetypen eingehängt), `exporter/quiz-runtime.js`, `editor/blocks.js`,
`design/renderer.js`, `style.css`, alle drei `i18n/`-Dateien.

**Zwei Entwurfsentscheidungen, die Folgefehler vermeiden sollten:**

- Die Texte liegen als eigene, mit `hidden` ausgeblendete Elemente im Paket
  (`.sb-fbs` je Antwort, `.sb-exp` je Frage), nicht im sichtbaren Markup —
  sonst stünde die Begründung unter der Frage, bevor jemand geantwortet hat.
  `quiz-runtime.js#showFb()` setzt die Kopfzeile weiterhin als `textContent`
  und hängt nur den bereits bereinigten Detailtext als `innerHTML` an.
- `importer.js#scormExportToBlock()` liest dieselben Elemente wieder ein. Ohne
  diese Gegenrichtung wäre das Feedback beim ersten Export/Import-Rundlauf
  lautlos verschwunden — exakt die Fehlerklasse, die vorher schon die
  Box-Beschriftungen getroffen hatte.

Im Editor ist das Feedback eine aufklappbare `<details>`-Zeile, bewusst kein
Umschaltknopf: `editor/editor.js` stellt den Fokus über den Index in
`input, textarea, [contenteditable]` beziehungsweise in der `<button>`-Reihe
der Blockhülle wieder her. Ein Knopf je Antwortzeile hätte beide Zählungen
verschoben — derselbe Fehler, der schon im Review nach Schritt 12 auftrat.
`<summary>` ist keines von beidem, und das Textfeld bleibt auch zugeklappt im
DOM, die Reihenfolge damit über jedes Neuzeichnen stabil.

**Prüfung:** `npm test` 210 → **215** (Import beider Quellformate, Gegenprobe
„keine leere Liste ohne Feedback", Export/Re-Import-Rundlauf, Rundlauf mit
Lücke in den Rückmeldungen, Laufzeitanzeige über den echten `blockToHTML()`,
Gegenprobe „vor dem Antworten unsichtbar"). An `beugesehnen_SCORM.zip`
nachgewiesen: alle 40 Fragen tragen Rückmeldungen (28 je Antwort, 12 als
Begründung), die Verlustmessung fällt von 131 auf 37 nicht wiedergefundene
Textstellen. Die verbliebenen 37 sind sämtlich gewollt oder Messartefakte: 11
Kapitel-Wegmarken, 9 Strichnormalisierungen, 14 Beschriftungen der sieben
leeren Bildplatzhalter, 2 durch das feste Label ersetzte Lernziel-Überschriften,
1 Knopfbeschriftung. Blockzahl unverändert 380 (gegen einen `git worktree` auf
HEAD gemessen, statt sie zu schätzen). **Keine Browserprüfung** (Playwright hier
nicht installiert) — die Laufzeitanzeige ist in jsdom mit echten Klicks geprüft.

**Bewusst nicht enthalten:** Hinweise vor dem Antworten, Gewichtung,
Wiederholungsregeln, Fragenbibliothek, gemischte Antwortreihenfolge — die
bleiben im regulären Schritt 14.

### Abgleich Unterschenkel-Paket: Aufgaben, Zeichnungen, Tipps (2026-09-15)

Anlass: Vergleich von `Dateien/anatomie_unterschenkel_SCORM.zip` (Fremdpaket
mit eigenem Lernpfad-Skript) mit dem daraus erzeugten ScriptBase-Export
`unterschenkel_verstehen_vom_gelenk_zur_muskelfunkt.zip`. Stand vorher: **0 von
28 Aufgaben kamen als Frage an** (`data-questions-total="0"`) – die
Antwortknöpfe fehlten, dafür standen 87 Tipps und Lösungen sichtbar unter den
Aufträgen. **0 von 33 Zeichnungen** kamen an (sie entstehen erst per Skript).
Außerdem fehlten die klickbare Gelenkkarte samt fünf Infotafeln, die
Tibialis-Steckbriefe und die Quellenangaben aller `<figure class="atm-bild">`.

**Datenmodell** (`core/block-types.js`, alle optional und leer vorbelegt):
`hint` (alle sechs Fragetypen), `optionHints` (quiz/quiz_multi, parallel zu
`options`), `pairHints` (zuordnung, parallel zu `pairs`), `hotspots[i].hint`
sowie `shuffle` (quiz/quiz_multi). Bereinigung in `content/sanitize.js`,
Längenprüfung in `core/schema.js`.

**Gestufte Rückmeldung** (`exporter/quiz-runtime.js`): Ist mindestens ein Tipp
hinterlegt (`.sb-hints`), zeigt der erste Fehlversuch nur den Tipp (gezielter
vor allgemeinem) und lässt einen zweiten Versuch zu; der zweite Fehlversuch
markiert die Lösung (bei Lücke/Zuordnung steht die richtige Wahl neben der
Zeile) und zeigt die Erklärung. Gemeldet (`SB.track`, `sb:answer`) wird nur das
Endergebnis, **richtig nach einem Tipp zählt als richtig** – wie in der Quelle
(„keine Punktabzüge für Tipps“). Fragen ohne Tipp behalten genau einen Versuch,
bestehende Kurse ändern ihr Verhalten also nicht. `data-shuffle` mischt die
Antworten, bewertet wird weiter über `data-i`.

**Import** (`importer/importer.js`, neu `importer/script-graphics.js`):
- Zeichnungen aus Paket-Skripten: Platzhalter (`data-schema` u.ä.) werden
  markiert, die Seite läuft in einem iframe mit `sandbox="allow-scripts"` ohne
  `allow-same-origin` und unter einer CSP ohne Netzwerk; das entstandene SVG
  wird eingesammelt, durch `scrubSvg()` bereinigt (gilt jetzt für jedes
  importierte SVG) und als Bild übernommen. Seiten ohne solche Platzhalter
  laufen unverändert durch. Tests ersetzen den iframe über
  `setGraphicsRunner()` durch ein JSDOM mit Skriptausführung.
- Lernpfad-Aufgaben (`.aufgabe[data-typ]`): `wahl` → je Teil eine MC-Frage
  (Erklärung nur am letzten Teil, Teil 1 mit dem allgemeinen Tipp, ab Teil 2
  der gezielte `data-wenn-teil`-Tipp – der setzt voraus, dass die übrigen Teile
  schon beantwortet sind); `zuordnen` → Zuordnung, eine einzelne Karte → MC;
  `hotspot` → Bildklick mit Klickpunkten aus der SVG-Geometrie, die
  Beschriftungen der Klickflächen entfernt. Bilder in Antworten und Karten
  stehen als Bildblöcke vor der Frage.
- Weitere Lücken: `.infokarte` → Bild + Infokästen; `atm-bild` ohne Bild, aber
  mit Überschrift/Liste → Inhalt statt Platzhalter; `figure.atm-bild` übernimmt
  Titel und Quellenangabe; `atm-achtung` → Infokasten; `details.atm-mehr` →
  Überschrift + Inhalt; eigene Überschriften in Lernbox-Kästen bleiben (betrifft
  auch 2 Lernziel-Kästen in `beugesehnen_SCORM.zip`); `.kap-meta`/`.ue-leer` als
  Chrome; ein per `aria-controls` eingeblendeter Abschnitt („Meine Übersicht“)
  wandert hinter die Kapitel.

**Zwei eigenständige Bugs dabei gefunden:**
- **ScriptBase konnte seinen eigenen SCORM-Export nicht wieder öffnen** (seit
  Schritt 07): Kapitel 2 ff. stehen dort als `<article class="sb-chapter" hidden>`
  und galten als Bedienelement. `beugesehnenverletzungen_der_handV2.zip` kam als
  1 Kapitel/22 Blöcke zurück – jetzt 11/380, exakt wie die Quelle;
  `unterschenkel_verstehen…zip` 8/281, exakt wie der damalige Import.
- **Jedes importierte SVG wurde als `assets/<id>.bin` exportiert**: `fetch()`
  einer Data-URI liefert `image/svg+xml;charset=utf-8`, und
  `storage/assets.js#extFromMime()` kannte den Typ mit Parameter nicht. Ein LMS
  liefert eine `.bin`-Datei nicht als Bild aus.

**Editor** (`editor/blocks.js`, `style.css`, i18n de/en/et): Tipp-Klappen in
Bernstein je Frage, Antwort, Zuordnungszeile und Klickpunkt; Schalter „Antworten
im Kurs mischen“ als letztes Bedienelement (Fokus-Wiederherstellung zählt per
Index). `feedbackField()` trägt eine Art-Klasse, damit Rückmeldung und Tipp einer
Antwortzeile getrennt gesammelt werden.

**Prüfung:** `npm test` 215 → **233**. Alle 9 Realdateien importiert: beide
HNO-, beide Hüfte/Knie-Dateien und `beugesehnen_SCORM.zip` mit identischen
Kapitel-, Block- und Typzahlen. Unterschenkel: 24 MC + 8 Zuordnungen + 3
Bildklicks = **35 Fragen**, alle mit Tipp; 42 `<img>` gegen 42 Paketdateien
(32 SVG, 0 `.bin`, 0 offene Referenzen, 0 SVG mit Skript), Export-Validierung
ohne Befund. Textabgleich über 552 Textstellen der Quelle: bisheriger Export 65
nicht wiedergefunden und **87 Tipps/Lösungen vor dem Antworten sichtbar**, neuer
Export 24 nicht wiedergefunden und **0 sichtbar**. Die 24 sind gewollt: 7
Kapitel-Metazeilen, 5 „Ziel(e) dieses Kapitels“ (festes Label), 5 Platzhalter
gesperrter Übersichtsbausteine, 4 Teil-1-Tipps (siehe oben), 2
Knopfbeschriftungen, 1 Quellenangabe des verworfenen Erklärungsbildes. Laufzeit
im exportierten Paket in jsdom mit echten Klicks: Tipp → zweiter Versuch →
Lösung und Erklärung, genau ein gemeldetes Ergebnis je Frage. **Keine Browser-
und keine Moodle-Prüfung** (Playwright hier nicht installiert).

**Bewusst nicht übernommen, weiterhin offen** (Kandidaten für Schritt 13/14):
- „Meine Übersicht“ als je Kapitelabschluss freigeschaltete Bausteine samt
  Rückbezug am Kapitelende – jetzt ein normales letztes Kapitel.
- Auswertung der Abschlusswerkstatt: eigene Punktzahl nur aus der Werkstatt,
  Balken je Lernbereich (selbstständig / mit Tipp / Lösung angesehen), „Hier
  lohnt ein zweiter Blick“ mit Wiederholung, „Noch offen“ mit Sprunglinks;
  Status je Aufgabe und Aufgabenstand im Kapitelmenü. ScriptBase bewertet alle
  35 Fragen gleich, auch die freiwillige Aufwärmfrage (`data-pflicht="0"`).
- Karten per Ziehen/Antippen (ScriptBase: Auswahllisten), Bilder in
  Antwortknöpfen, Animation nach der Antwort (7 Aufgaben), schrittweises
  Aufdecken (Schrittfolge jetzt vollständig sichtbar), Aufdecken per Klick in
  der Gelenkkarte, zweispaltige Anordnung, Farbpunkte in Tabellen, Druckfunktion.
- Abbildungen in Erklärungen (Foto S. 481 in C2, Zeichnung in C3): Erklärungen
  sind reiner Text; beide stehen als Befund im Importbericht.

**Konsequenz:** `unterschenkel_verstehen_vom_gelenk_zur_muskelfunkt.zip` ist
veraltet – Quelle neu importieren und neu exportieren. Das neue Paket enthält 35
bewertete Fragen statt 0; Punktzahl und Abschluss einer bereits laufenden
Moodle-Aktivität ändern sich damit, also zuerst in einer Kopie prüfen (siehe
Schritt 07).

### Schritt 14c — Wertung je Frage, Lernrückmeldung, Wiederaufnahme (abgeschlossen 2026-09-15)

**Anlass.** Nächster offener Punkt aus dem Unterschenkel-Abgleich. Die Quelle
(`lernpfad.js`) vergibt Punkte nur für die 8 Aufgaben der Abschlusswerkstatt
(`data-werkstatt`), die Aufwärmfrage ist freiwillig (`data-pflicht="0"`), alle
übrigen Aufgaben sind Pflicht ohne Punkte. Am Ende steht eine Lernrückmeldung
(selbstständig / mit Tipp / Lösung angesehen, drei Lernbereiche aus
`data-bereich`, „noch offen“). ScriptBase nach 14b: alle 35 Fragen bewertet
und Pflicht. Zusätzlich galt seit Schritt 08: nach dem Neuladen im LMS
erschienen beantwortete Fragen wieder offen und ließen sich erneut
beantworten – das überschrieb die gespeicherte Bewertung.

**Datenmodell.** Fragen tragen `scoring` (`graded` | `practice` | `optional`,
Vorgabe `graded`; `core/block-types.js#scoringOf()` wertet fehlende oder
unbekannte Werte als `graded`) und `area` (Klartext, höchstens 80 Zeichen,
Tags entfernt – bewusst nicht `sanitizePlainText()`, das „&“ als `&amp;`
speichert). Neuer Block `auswertung` mit `content` (Einleitung). Export:
`data-scoring` nur abweichend von `graded`, `data-area`; Lernrückmeldung als
`.sb-eval` mit `.sb-eval-intro` und leerem `.sb-eval-out`.

**Bewertung.** `player/assessment.js#collectAssessmentIds()` liefert
`all/graded/required`, `assessmentRuntimeInfo()` die Runtime-Konfiguration.
`scorm-runtime.js#summarize()`: Nenner = bewertete Fragen, `complete` = alle
Pflichtfragen (bewertet + Übung) abgegeben, `passed` nur bei `complete` und
mindestens einer bewerteten Frage. Ohne `gradedIds`/`requiredIds` altes
Verhalten (alle Tests aus Schritt 08 unverändert grün). `cmi.suspend_data`:
`id:2` = richtig nach einem Tipp; ältere Stände mit 0/1 lesen sich unverändert
(gespiegelt in `scorm/resume-codec.js`, `player/learner-state.js`).

**Laufzeit.** `quiz-runtime.js`: jedes Endergebnis läuft über `settle()`
(Ergebnis merken, `sb:answer` mit `tip`, `graded`, `restored`, Rückmeldung neu
zeichnen). `restoreAnswered()` läuft nach `load`, also nach der Initialisierung
von `shared/scorm.js`, liest `SB.getRestoredAnswers()`, sperrt die Frage,
markiert die Lösung und zeigt „Bereits bearbeitet – …“ samt Begründung. Die
gewählte Antwort ist nicht gespeichert, nur das Ergebnis. Die Lernrückmeldung
rechnet mit den Fragen der Seite (SCORM: ganzer Kurs; Web-Export: nur das
Kapitel) und springt über `window.SB_PLAYER.showChapter()` (neu in
`player-runtime.js`) zur Frage. `progress-runtime.js` zählt Punkte je Frage-ID
und nur bewertete. **Bugfund:** der alte Zähler je Kapitel erhöhte sich bei
jeder richtigen Antwort, eine nach dem Neuladen erneut beantwortete Frage
zählte doppelt.

**Editor, Import, Validierung.** Eigenschaften-Panel: Auswahl „Wertung“ und
Feld „Lernbereich“ mit Vorschlägen aus dem Kurs; im Block nur Marken (kein
Bedienelement – die Fokus-Wiederherstellung zählt Felder per Index). Import:
`taskScoring()` (Werkstatt → bewertet, `data-pflicht="0"` → freiwillig, übrige
Aufgaben → Übung, aber nur wenn das Paket überhaupt eine Werkstatt hat),
`taskArea()` mit Namen aus `loadScriptTexts()` + `extractAreaNames()`
(`BEREICHE = { g: "…" }`), leeres `#auswertung` → Lernrückmeldung; eigener
Export liest `data-scoring`, `data-area` und `.sb-eval` zurück. Hinweise beim
Export: Lernrückmeldung ohne Fragen, Bestehensgrenze ohne bewertete Frage.

**Prüfung.** `npm test`: 247/247 (+14). Realdateien gegen den Stand nach 14b:
alle 8 übrigen Pakete identisch in Kapiteln, Blockzahl und Typen (alle Fragen
`graded`). `anatomie_unterschenkel_SCORM.zip`: 217 → 218 Blöcke (+1
Lernrückmeldung im Kapitel Abschlusswerkstatt); 35 Fragen = 10 bewertet (die 8
Werkstatt-Aufgaben, mehrteilige zählen je Teil), 23 Übung, 2 freiwillig
(Einstieg); Lernbereiche 7 / 11 / 15, 2 ohne. Textabgleich Quelle → Export
unverändert: 24 von 552 Stellen fehlen (alle bewusst), 0 Tipps oder Lösungen
vor der Antwort sichtbar. Laufzeit mit SCORM-1.2-Attrappe (Bestehensgrenze
80 %, Abschluss über Fragen): Werkstatt mit 1 Frage falsch und 1 mit Tipp →
`score.raw` 90, Anzeige „9 / 10“, noch kein Status (Übungen offen); nach allen
33 Pflichtfragen `passed`, Aufwärmfrage unbeantwortet; `suspend_data` 955
Zeichen, 33 Interaktionen. Neuladen mit `entry=resume`: 33/33 gesperrt
(31 richtig, 1 mit Tipp, 1 Lösung markiert), Rückmeldung zeichengleich,
„9 / 10“, keine JS-Fehler (außer jsdoms nicht implementiertem `scrollTo`).
Editor-Smoke in jsdom: Marken, Panel schreibt Wertung und „Gelenke & Bänder“.
Keine Browser- oder Moodle-Prüfung.

**Unterschiede zur Quelle (bewusst).** Quelle zählt je Aufgabe (8), ScriptBase
je Frage (10). Die Quelle friert die Werkstatt-Punktzahl ein und bietet zu jeder
angesehenen Lösung „Vergleichbare Aufgabe noch einmal“ samt passendem
Merke-Kasten an – ScriptBase springt zur gesperrten Frage mit Begründung. Die
Quelle stellt auch außerhalb des LMS (localStorage) wieder her, ScriptBase nur
im LMS. 12 Fragen haben einen Tipp und nur zwei Antworten: nach dem Tipp bleibt
nur die richtige übrig – in der Quelle identisch (dort wird die falsche Wahl
ebenfalls gesperrt).

**Offen.** Wiederholung nach angesehener Lösung, Karten per Ziehen, Bilder in
Antworten und Erklärungen, Animation nach der Antwort, Druckfunktion.
(Freischaltbare „Meine Übersicht“ und Aufgabenstand je Kapitel: erledigt in 14d.)

**Konsequenz für laufende Moodle-Aktivitäten.** Ein neu exportiertes
Unterschenkel-Paket bewertet 10 statt 35 Fragen und meldet den Abschluss erst
nach 33 Pflichtfragen. Wird die Quelle neu importiert, entstehen neue
Frage-IDs – Antworten aus früheren Versuchen passen dann nicht mehr und werden
als verwaist verworfen. Nur ein weiterbearbeitetes, schon importiertes Projekt
behält seine IDs. In jedem Fall zuerst in einer Kopie der Aktivität prüfen.

### Schritt 14d — Freischaltbare Inhalte und Kapitelstand (abgeschlossen 2026-09-16)

**Anlass.** Nächster offener Punkt aus dem Unterschenkel-Abgleich. Die Quelle
hat ein Schlusskapitel „Meine Übersicht“, dessen fünf Bausteine
(`.ue-block[data-nach-kap]`) erst erscheinen, wenn das zugehörige Kapitel
bearbeitet ist – ScriptBase importierte sie als immer sichtbare Blöcke, womit
die Übersicht die Antworten vorwegnahm. Zweitens stand in der Ablaufübersicht
nirgends, wie viele Aufgaben in einem Kapitel noch offen sind.

**Datenmodell.** `block.unlockAfter` (Kapitel-ID) an jedem Blocktyp, optional
und bewusst *nicht* in den DEFAULTS – neue Blöcke sind sichtbar, und ältere
Kurse ändern sich nicht. `content/sanitize.js` lässt nur `/^[\w-]{1,200}$/`
durch und entfernt alles andere; eine ID ist kein Text, also auch keine
Rich-Text-Bereinigung.

**Ausgabe.** `player/renderer.js#renderChapterBody(chapter, course)` bekommt den
Kurs als zweites Argument (ohne ihn wie bisher alles sichtbar – ältere Aufrufer
bleiben gültig). Aufeinanderfolgende Blöcke mit derselben Bedingung landen in
*einem* `.sb-lock[data-unlock-after]` mit `.sb-lock-note` (Hinweis plus Knopf
„Zum Kapitel“) und `.sb-lock-body`. Am Ende des Bedingungskapitels erzeugt
`unlockHints()` ein `.sb-unlock-hint[data-unlock-source]` mit `.sb-unlock-wait`
und `.sb-unlock-done` – sonst merkt niemand, dass sich anderswo etwas ergänzt
hat. Beschriftung je Gruppe ist die sichtbare Überschrift davor
(`lockLabels()`), sonst der Kapiteltitel. Zeigt die Bedingung auf ein gelöschtes
Kapitel, bleibt der Block schlicht sichtbar.

**Laufzeit.** `quiz-runtime.js`, Abschnitt „Kapitelstand und Freischaltung“:
`chapterProgress(id)` zählt die Pflichtfragen eines Kapitels – ohne freiwillige
und **ohne Fragen, die selbst in einem `.sb-lock` stehen**, sonst könnte ein
Kapitel auf seine eigene Freischaltung warten. Ein Kapitel ohne Pflichtfragen
gilt als erledigt. `paintChapters()` schreibt `.cf-toc-tasks` in der
Ablaufübersicht („3 / 4 Fragen“, erledigt „✓ 4 / 4 Fragen“), setzt
`sb-lock--closed` und `sb-unlock-hint--done`. `repaint()` läuft nach jedem
`settle()` aus 14c – damit greift die Freischaltung auch bei der Wiederaufnahme
im LMS, ohne eigenen Zustand.

**Editor, Import, Validierung.** Eigenschaften-Panel: Auswahl „Freischalten“ je
Block (Kapitelliste, dazu der Hinweis, was das für Lernende bedeutet); im Block
nur die Marke „🔒 Erscheint nach …“ (`unlockBadge()`, Kapitelname über einen
Callback aus `editor.js`). Import: `overviewTileToBlocks()` lässt die
Überschrift des Bausteins sichtbar und bindet den Rest; die Kapitelnummer bleibt
zunächst ein Verweis (`@kap:1`), weil Kapitel-IDs erst nach dem Walk existieren,
und `resolveUnlockRefs()` schreibt sie danach um – auch `@id:<id>` aus dem
eigenen Export, damit der Rundlauf Export → Import die Freischaltung behält.
Nicht auflösbar heißt sichtbar, aber mit Befund. Validierung:
`unlock_missing_chapter`, `unlock_no_questions` (einmal je Kapitelpaar),
`unlock_hides_question`.

**Prüfung.** `npm test`: 252/252 (+5). Realdateien: nur
`anatomie_unterschenkel_SCORM.zip` trägt die Markierungen (`ue-block`,
`data-nach-kap`), die übrigen 8 Pakete bleiben unverändert (0 freischaltbare
Blöcke). Dort 10 freischaltbare Blöcke in 5 Bausteinen, korrekt an die Kapitel
2–6 gebunden, dazu 5 Hinweise am Kapitelende mit den Beschriftungen „1 · Gelenk“
bis „5 · Zusammenspiel“. Export: 35 Fragen, davon 33 Pflichtfragen; die
Ablaufübersicht zählt 4 / 5 / 3 / 8 / 3 / 10 = 33 (deckt sich mit der Wertung
aus 14c). Lauf mit SCORM-1.2-Attrappe: am Start alle fünf Bausteine zu
(„🔒 Wird freigeschaltet, sobald du alle Pflichtfragen in Kapitel 2 … bearbeitet
hast. Zum Kapitel“), nach der letzten Pflichtfrage in Kapitel 2 öffnet genau der
erste Baustein, der Hinweis wechselt auf „✓ In „Meine Übersicht“ freigeschaltet:
1 · Gelenk.“ und die Ablaufübersicht auf „✓ 4 / 4 Fragen“; nach dem Neuladen mit
`entry=resume` bleibt er offen. Keine JS-Fehler (außer jsdoms nicht
implementiertem `scrollTo`), Validierung ohne Befund. Keine Browser- oder
Moodle-Prüfung.

**Unterschiede zur Quelle (bewusst).** Die Quelle bindet die Freischaltung an
ihre Kapitelnummer im Lernpfad, ScriptBase an die Kapitel-ID – Umsortieren im
Editor zerreißt sie damit nicht. Den Platzhaltertext der Quelle (`.ue-leer`)
übernimmt ScriptBase nicht, sondern erzeugt einen eigenen Hinweis samt Sprung
zum Bedingungskapitel; den Verweis am Kapitelende („was schaltet dieses Kapitel
frei“) hat die Quelle nicht.

**Offen.** Karten per Ziehen, Bilder in Antworten und Erklärungen, Animation
nach der Antwort, Druckfunktion. (Wiederholung nach angesehener Lösung:
erledigt in 14e.)

### Schritt 14e — Wiederholen nach angesehener Lösung, Merksatz zur Frage (abgeschlossen 2026-09-16)

**Anlass.** Der letzte Punkt aus dem Unterschenkel-Abgleich, bei dem die Quelle
Lernenden mehr bot. Dort steht in der Auswertung unter „Hier lohnt ein zweiter
Blick“ zu jeder Aufgabe mit angesehener Lösung der passende Merkkasten und ein
Knopf „Vergleichbare Aufgabe noch einmal bearbeiten“. **Befund beim Nachlesen:**
der Knopf setzt in Wahrheit *dieselbe* Aufgabe zurück (`aufgabeWiederholen()`:
`a.innerHTML = a._orig; initAufgabe(a)`) – „vergleichbar“ ist Etikett, nicht
Funktion. ScriptBase verwies bisher nur zurück auf die gesperrte Frage.

**Wertung (der Kern).** Eine Wiederholung darf die Note nicht verändern. Die
Quelle friert den Werkstatt-Stand beim ersten vollständigen Durchgang ein
(`werkstattPruefen()`: `if (alle && !zustand.ws)`) und meldet `SCORM.punkte()`
nur dort; `aufgabeWiederholen()` löscht diesen Stand nicht. ScriptBase macht es
genauso: `track()` erkennt `data-retry="1"` und leitet auf `settleRetry()` um –
kein `SB.track()`, kein `sb:answer`, also keine zweite `cmi.interactions`-Zeile
und kein veränderter Punktestand. `results` (das gewertete Ergebnis) bleibt
unangetastet; deshalb bleiben auch Kapitelstand und Freischaltungen aus 14d
stehen – sonst ginge eine bereits geöffnete Übersicht beim Wiederholen wieder zu.

**Laufzeit.** `paintOffer()` hängt das Angebot unter jede Frage, deren Ergebnis
„Lösung angesehen“ ist: Knopf „Aufgabe noch einmal bearbeiten“, daneben
„Merksatz nachlesen“, sofern der Kasten auf der Seite liegt. `resetQuiz()` macht
die Bewertung rückgängig, ohne das Markup neu aufzubauen (Klassen, `disabled`,
eingefügte `.sb-sol`, `data-tried`, Rückmeldung) – anders als die Quelle, die
`innerHTML` ersetzt und neu verdrahtet; so bleibt die Ereignis-Verdrahtung
erhalten. Der Übungsmodus bleibt danach bestehen (`data-retry` wird nicht
gelöscht), sonst meldete der nächste Durchgang wieder ans LMS. In der
Lernrückmeldung steht neben der Frage „✓ In der Wiederholung gelöst.“

**Merksatz.** Neues Feld `recallRef` an allen sechs Fragetypen (Block-ID eines
Merke- oder Eselsbrücken-Kastens), im Export `data-recall` an der Frage und
`data-id` am Kasten. Import: die Quelle nummeriert selbst (`data-merke` →
`.atm-merke[data-merke-id]`), der eigene Export trägt dort die alte Block-ID;
beides landet beim Walk als `block.recallCode` bzw. `@r:<kennung>` und wird in
`resolveRecallRefs()` am fertigen Kurs aufgelöst, weil Block-IDs erst beim
Import entstehen. Nicht auflösbar heißt: Verweis entfällt, mit Befund.
Eigenschaften-Panel: Auswahl „Passender Merksatz“; Validierung:
`validation.recall_missing`.

**Prüfung.** `npm test`: 258/258 (+6). `anatomie_unterschenkel_SCORM.zip`:
8 Merkkästen, 10 Fragen mit Merksatz, alle Verweise aufgelöst, keine Kennung
bleibt im Kurs stehen, Validierung ohne Befund. Lauf im exportierten Paket mit
SCORM-1.2-Attrappe: eine bewertete Frage mit Merksatz zweimal falsch → Angebot
erscheint, „Punkte: 0 / 10“, `score.raw` 0, 1 Interaktion; wiederholt und richtig
gelöst → **unverändert** 0 / 10, `score.raw` 0, 1 Interaktion, Vermerk „✓ In der
Wiederholung gelöst.“; der Kapitelstand in der Ablaufübersicht bleibt über den
ganzen Vorgang gleich. Nach allen 10 bewerteten Fragen: 9 / 10, `score.raw` 90,
10 Interaktionen; Rückmeldung „9 von 10 bewerteten Fragen gelöst“ mit dem
Abschnitt „Hier lohnt ein zweiter Blick“ samt Wiederholungsvermerk. Neuladen mit
`entry=resume`: Frage gesperrt, Wiederhol- und Merksatz-Knopf wieder da, 9 / 10.
Keine JS-Fehler. Die übrigen acht Pakete bekommen keinen Merksatz-Verweis und
lassen keine Kennungen zurück. Keine Browser- oder Moodle-Prüfung.

**Unterschiede zur Quelle (bewusst).** ScriptBase bietet die Wiederholung direkt
an der Frage an, nicht nur in der Auswertung, und nennt sie beim Namen
(„Aufgabe noch einmal bearbeiten“) statt „vergleichbare Aufgabe“. Der Merksatz
wird verlinkt, nicht in die Auswertung kopiert. **Der Wiederholungsstand wird
nicht im LMS gespeichert** (`cmi.suspend_data` hält nur das gewertete Ergebnis):
nach dem Neuladen steht die Frage wieder als „bereits bearbeitet, Lösung
markiert“ da und lässt sich erneut wiederholen. Das ist folgerichtig, weil die
Wiederholung die Bewertung ohnehin nicht berührt.

**Offen.** Karten per Ziehen, Bilder in Antworten und Erklärungen, Animation
nach der Antwort, Druckfunktion.

### Testgrundlage / spätere Moodle-Abnahme

- **Verbindliches Testziel:** jeweils aktuellste stabile Moodle-Version;
  Stand 2026-09-09 laut Nutzervorgabe **Moodle 5.2.2**
  ([Releaseübersicht](https://moodledev.io/general/releases)) – vor jeder
  Freigabe erneut prüfen und die tatsächliche Buildnummer der Testinstallation
  hier eintragen (aktuell: **noch keine Testinstanz verfügbar/dokumentiert**).
  Moodle-Standardprofil bleibt **SCORM 1.2**.
- **Browser (lokale Prüfung):** Chromium (Playwright-gesteuert, headless,
  `--no-sandbox`) für automatisierte Boot-/Export-Checks in dieser Umgebung;
  das ursprüngliche Review lief in einem isolierten Chromium-Profil. Firefox/
  Safari/mobile Browser sowie ein Moodle-eingebettetes iframe sind noch nicht
  geprüft (siehe Schritt 15).
- **SCORM-Konfiguration zum jetzigen Stand** (`config.js`): Version 1.2,
  `completionTrigger: 'on_page_load'`, `passingScore: null`,
  `bookmarking: true`, `scoreTracking: true`. Diese Defaults sind für die
  spätere Moodle-Abnahme dokumentiert, nicht als „bereits korrekt getestet"
  zu verstehen (siehe F06–F08).
- Vier reale Beispielpakete liegen unter `Dateien/` (nicht versioniert) und
  dienen als Test-/Importmaterial: `anatomie_huefte_und_knie.zip` (12/423),
  `HNO_Block_4.1_Hoerorgan_SCORM.zip` (6/83),
  `hno_block_4_1_erkrankungen_des_hoerorgans.zip` (1/42),
  `anatomie_huefte_knie_SCORM.zip` (12/402, löste vor Schritt 05 einen
  `QuotaExceededError` beim Speichern aus – Kernbefund F02).

## Aktueller Stand (Stand: 2026-04-30, Phase 6 abgeschlossen)

### Fertig und funktionsfähig

| Modul | Status | Anmerkung |
|---|---|---|
| `core/state.js` | ✅ fertig | Pub/Sub, Persistenz, activeChapterId-Bug gefixt; Mode-State (`getMode`/`setMode`/`subscribeMode`) ergänzt |
| `core/course.js` | ✅ fertig | activeChapterId aus Course-Objekt entfernt (war falsch) |
| `core/chapter.js` | ✅ fertig | |
| `core/block-types.js` | ✅ fertig | 23 Block-Typen: Inhalt (8) + Lern-Boxen (8) + Interaktion (7: quiz, quiz_multi, true_false, luecke, zuordnung, hotspot, checkliste) |
| `core/utils.js` | ✅ fertig | inkl. now() (war anfangs fehlend) |
| `scorm/moodle-compat.js` | ✅ fertig | 1.2 ↔ 2004 Mapping |
| `sidebar/sidebar.js` | ✅ fertig | Kapitel-Liste, CRUD, Drag&Drop |
| `editor/editor.js` | ✅ fertig | Block-CRUD: hinzufügen, löschen, verschieben, inline editieren; `addBlockToActiveChapter(type)` export |
| `editor/blocks.js` | ✅ fertig | Alle 23 Block-Typen: contenteditable Inline-Editing, block-shell mit Toolbar (↑↓✕), neue Interaction-UIs |
| `design/themes.js` | ✅ fertig | 8 Themes (korrigiert, Stand 2026-09-09 – vorher fälschlich als 7 dokumentiert); Block-Palette in 3 Gruppen (Inhalt/Lern-Boxen/Interaktion); ruft `addBlockToActiveChapter` auf |
| `design/renderer.js` | ✅ fertig | applyPreview() liest `theme[mode]` → setzt --ed-* + --cf-* + Overrides |
| `importer/importer.js` | ✅ fertig | JSZip, imsmanifest.xml Parser, HTML→Blöcke, Lern-Boxen per class, MC-Quiz (atm-frage) |
| `importer/prompt-dialog.js` | ✅ fertig | KI-Prompt-Vorlage Modal mit Copy-Button |
| `exporter/manifest.js` | ✅ fertig | SCORM 1.2 und 2004 4th Edition; Bestehensgrenze aus config.js |
| `exporter/scorm-runtime.js` | ✅ fertig | Tracking-Script für exportierte Seiten |
| `exporter/zip-builder.js` | ✅ fertig | JSZip dynamisch geladen |
| `exporter/page-chrome.js` | ✅ fertig | Deckblatt, Ablaufübersicht, Fortschrittsbalken, Punktestand; abschaltbar über `course.pageChrome` |
| `editor/page-settings.js` | ✅ fertig | Panel-Sektion „Kursseite": Kopfzeile/Beschreibung/Autor + Schalter für die Seitenelemente |

### Noch ausstehend (nächste Phasen)

| Modul | Was fehlt | Phase |
|---|---|---|
| Polish | Autosave-Indikator, Keyboard-Shortcuts | Phase 8 |

### Bekannte Fixes die bereits gemacht wurden

- `activeChapterId` lebte doppelt (State-Modul + Course-Objekt) → aus Course-Objekt entfernt
- `core/utils.js` fehlte `now()` → ergänzt
- `setActiveChapter()` persistierte nicht → `persist()` hinzugefügt
- `onDeleteChapter()` setzte aktives Kapitel nicht korrekt neu → gefixt
- `style.css` hatte nur Dark-Mode-Tokens → alle `--ed-*`-Variablen auf CSS Custom Properties umgestellt, hardcodierte Farben entfernt (`--ed-accent-dim`, `--ed-accent-border` ergänzt)

---

## Architektur-Prinzipien (STRIKT einhalten)

1. **Single Source of Truth:** Der Kurs lebt in `core/state.js`. Keine Module-Level-Variablen mit Kurs-Daten irgendwo anders.
2. **activeChapterId gehört NUR ins State-Modul** – NICHT ins course-Objekt. Wird separat im localStorage-Payload gespeichert.
3. **Pub/Sub statt Direkt-Aufrufe:** UI-Module abonnieren den State und rendern bei Änderungen neu. Module rufen sich nicht direkt gegenseitig auf.
4. **Abhängigkeiten nur nach unten:** `core/` darf nichts importieren außer aus `core/`. UI-Module dürfen `core/` importieren, nicht umgekehrt.
5. **SCORM ist isoliert:** SCORM-Code lebt NUR in `scorm/` und `exporter/scorm-runtime.js`. Nichts anderes weiß was von SCORM.
6. **Daten mutieren in place:** `update(course => course.title = 'X')` statt Kopien.
7. **Schema-Versionierung von Anfang an:** Gespeicherte Daten haben eine `schemaVersion`. Bei Breaking Changes wird migriert.
8. **Encoding immer UTF-8:** Überall explizit angeben.
9. **Eine Funktion pro KI-Prompt:** Beim Coden mit KI immer nur eine Funktion auf einmal.

---

## Modulstruktur

```
courseforge/
│
├── index.html              ← Einstiegspunkt, lädt app.js
├── app.js                  ← Koordinator: initialisiert Module, verdrahtet Events
├── config.js               ← ZENTRALE WAHRHEIT für Konfig (SCORM, Design, App)
├── style.css               ← Styling der Editor-App (NICHT der exportierten Kurse)
│
├── core/                   ← Reine Daten + State, KEINE UI, KEINE Imports nach außen
│   ├── state.js            ← Single Source of Truth + Pub/Sub + Persistenz
│   ├── course.js           ← Kurs-Operationen (addChapter, removeChapter, ...)
│   ├── chapter.js          ← Kapitel-Operationen (addBlock, updateBlock, ...)
│   ├── block-types.js      ← Block-Definitionen (Text, Merke, Klinik, YouTube, ...)
│   └── utils.js            ← uid(), now(), escapeHTML(), escapeXML(), slugify()
│
├── scorm/                  ← SCORM-Konstanten & Mapping
│   └── moodle-compat.js    ← Versions-Mapping 1.2 ↔ 2004, Quirks
│
├── editor/                 ← Block-Editor UI
│   ├── editor.js           ← Controller: rendert aktives Kapitel, hört auf State
│   └── blocks.js           ← Render-Funktionen pro Block-Typ (DOM-Elemente)
│
├── sidebar/                ← Kapitel-Manager
│   └── sidebar.js          ← Kapitel-Liste, CRUD, Drag & Drop
│
├── design/                 ← Styling des exportierten Kurses
│   ├── themes.js           ← Theme-Definitionen + Farb-Picker UI + Panel
│   └── renderer.js         ← CSS-Generator + Live-Vorschau (applyPreview)
│
├── importer/               ← ZIP Import
│   └── importer.js         ← ZIP einlesen + HTML parsen (Phase 2)
│
├── exporter/               ← SCORM Export
│   ├── exporter.js         ← Koordiniert Export, generiert HTML pro Kapitel
│   ├── manifest.js         ← imsmanifest.xml Generator (SCORM 1.2 fertig)
│   ├── scorm-runtime.js    ← SCORM-Tracking-Script (String, wird in ZIP geschrieben)
│   └── zip-builder.js      ← Fertige ZIP zusammenbauen (JSZip via CDN)
│
└── CONTEXT.md              ← Diese Datei
```

Seit Schritt 01 (2026-09-09) zusätzlich, außerhalb der App selbst (die App
lädt weiterhin nur `index.html` → `app.js`, kein Build-Schritt):

```
vendor-loader.js          ← gemeinsame Ladefunktion für vendorte Libs (loadJSZip/loadLucide)
vendor/                   ← lokal ausgelieferte, fest gepinnte Lucide/JSZip-Dateien (siehe VERSIONS.md)
package.json, package-lock.json, node_modules/ (git-ignoriert) ← nur für Tests + `npm run vendor:update`
scripts/vendor-libs.js    ← kopiert node_modules/{jszip,lucide} nach vendor/
tests/                    ← node:test; *.test.js, helpers/ (Storage-Shim, SCORM-vm-Sandbox), fixtures/
```

---

## Datenfluss

```
                ┌─────────────────────┐
                │   core/state.js     │  ← Single Source of Truth
                │   (course-Objekt)   │
                └──────────┬──────────┘
                           │ subscribe()
            ┌──────────────┼──────────────┐
            ▼              ▼              ▼
      ┌─────────┐   ┌──────────┐   ┌──────────┐
      │ Sidebar │   │  Editor  │   │  Design  │
      └─────────┘   └──────────┘   └──────────┘
            │              │              │
            └──────────────┼──────────────┘
                           │ update(fn)
                           ▼
                ┌─────────────────────┐
                │   localStorage      │  ← automatisch nach jedem update()
                │   { schemaVersion,  │     UND nach setActiveChapter()
                │     activeChapterId,│
                │     course }        │
                └─────────────────────┘
```

UI-Module schreiben NIE direkt ins course-Objekt. Sie rufen `update(course => ...)` auf.
`activeChapterId` lebt NUR als Modul-Variable in state.js – nie in course.activeChapterId.

---

## Technologie-Stack

- **Sprache:** Vanilla JavaScript (ES Modules)
- **Editor (Stand 2026-09-09):** `editor/format-toolbar.js` nutzt weiterhin
  `document.execCommand` (deprecated). TipTap ist weiterhin die geplante
  Ablösung, aber erst für Schritt 10 vorgesehen – bis dahin nicht als
  „fertig" behandeln.
- **ZIP/Icons:** JSZip 3.10.2 und Lucide 1.43.0, fest gepinnt und lokal unter
  `vendor/` ausgeliefert (`vendor-loader.js`) – kein CDN mehr zur Laufzeit
  (seit Schritt 01, 2026-09-09).
- **SCORM:** 1.2 (Standard), 2004 vorbereitet
- **Styling:** CSS Custom Properties (--cf-primary, --cf-merke, etc.)
- **Persistenz:** localStorage (für später: IndexedDB bei großen Kursen – siehe
  Schritt 05, Kernbefund F02: `QuotaExceededError` bei großen Kursen mit
  Data-URI-Bildern ist bereits reproduziert)
- **Hosting:** Lokal im Browser, kein Backend
- **Tests/Tooling (seit Schritt 01):** `node --test` (Node ≥18, keine
  Zusatzpakete zur Laufzeit); `npm`/`package.json` nur für Tests und das
  Nachziehen der gepinnten Vendor-Bibliotheken, kein Build-Schritt für die App

---

## Implementierungsreihenfolge

1. ✅ **State + Datenmodelle** — fertig
2. ✅ **Sidebar** — fertig (CRUD, Drag&Drop, activeChapter-Bug gefixt)
3. ✅ **Editor read-only** — fertig (alle Block-Typen werden angezeigt)
4. ✅ **UI / Design** — fertig
   - 7 Themes, je `.dark` + `.light` (Glassmorphism)
   - Dark/Light-Mode-Toggle in Topbar (☀️/🌙), persistiert in `localStorage('mode')`, Default: Light
   - Options-Panel (⚙️ unten rechts) mit Theme-Auswahl
   - Rechtes Panel zeigt nur noch Block-Palette
   - Alle `--ed-*` CSS-Variablen theme-gesteuert, keine hardcodierten Farben mehr
5. ✅ **Importer** — fertig (JSZip, Manifest-Parser, HTML→Blöcke, Lern-Boxen, MC-Quiz, KI-Prompt-Dialog)
6. ✅ **Editor bearbeiten** — fertig (Block-CRUD: hinzufügen/löschen/verschieben, Inline-Editing für alle 18 Typen, Layout-Sliders)
7. ⬜ **Exporter** — chapterToHTML + blockToHTML für alle 18 Typen, SCORM-Interaktions-Tracking
8. ⬜ **Polish** — Autosave-Indikator, Keyboard-Shortcuts

---

## Wichtige Entscheidungen

| Thema | Entscheidung | Grund |
|---|---|---|
| Framework | Vanilla JS + ES Modules | Keine Build-Pipeline, läuft direkt im Browser |
| State | Eigenes Mini-Pub/Sub in core/state.js | 30 Zeilen, kein Redux/MobX nötig |
| activeChapterId | Nur im State-Modul, separat neben course gespeichert | course-Objekt = reine Inhaltsdaten |
| Editor-Engine | execCommand heute, TipTap geplant (Schritt 10) | execCommand ist deprecated, aber TipTap noch nicht integriert – nicht vorschnell als erledigt dokumentieren (siehe F15) |
| SCORM Version | 1.2 | Beste Moodle-Kompatibilität |
| Mutation | In-place statt immutable | Einfacher für Solo-Projekt |
| Persistenz | localStorage mit schemaVersion | Auto-Save bei jedem Update (Umstieg auf IndexedDB: Schritt 05) |
| ZIP/Icons | JSZip + Lucide, fest gepinnt, lokal unter `vendor/` | Kein CDN mehr zur Laufzeit, funktioniert auch in abgeschotteten Netzen (Schritt 01, 2026-09-09) |
| Encoding | UTF-8 überall | Umlaute problemlos |
| Design | CSS Custom Properties | Themes einfach austauschbar |
| Tests | Node-Kernmodul `node:test` + `node:vm`, keine Zusatzpakete | Reproduzierbar ohne Internet; `vm`-Sandbox macht die als String vorliegenden SCORM-Runtime-Skripte testbar (Schritt 01) |

---

## Prompt-Vorlage für neue Chats

```
Hier ist mein Projektkontext: [CONTEXT.md einfügen]

Aktuell arbeite ich an: [Modul/Datei]
Hier ist der bisherige Code: [Code einfügen]

Aufgabe (NUR DIESE EINE FUNKTION):
[Genau beschreiben was die eine Funktion machen soll]
```
