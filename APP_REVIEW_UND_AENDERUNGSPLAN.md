**ScriptBase: kritisches App-Review und umsetzbarer Änderungsplan**

Stand: 9. September 2026. Bewertet wurde der aktuelle Arbeitsstand einschließlich der bereits vorhandenen, nicht committeten Änderungen. Auftrag: ein professionelles, vielseitig gestaltbares SCORM-Autorentool mit sehr guter Bedienbarkeit und verlässlicher Moodle-Kompatibilität. Dieses Dokument beschreibt vorgeschlagene Änderungen; sie sind noch nicht implementiert.

**Gesamturteil**

ScriptBase hat eine brauchbare Produktbasis: lokale Verarbeitung, 23 Blocktypen, acht Themes, Kapitelverwaltung, Bilder einschließlich importierter SVG-Grafiken, sechs auswertbare Interaktionsarten, Checklisten, Reader, Web-/SCORM-Export, Projektdateien und Undo/Redo. Die Trennung von Daten, Editor, Import und Export ist ein sinnvoller Ausgangspunkt.

Für einen professionellen Einsatz fehlen vor allem verlässliches Speichern, ein konsistenter Lernplayer, nachvollziehbare Bewertung und eine Oberfläche, die auch auf kleineren Bildschirmen funktioniert. Mehr Farben und weitere Blockknöpfe allein lösen diese Probleme nicht. Die empfohlene Reihenfolge lautet: Daten und Tracking absichern → Bearbeiten vereinfachen → Gestaltung und Lernfunktionen ausbauen → weitere Moodle-Formate ergänzen.

**1. Was tatsächlich geprüft wurde**

- Quellcode von App-Shell, State, Kurs-/Blockmodell, Sidebar, Editor, Themes/CSS, Reader, Importer, Projektformat, Exportern und SCORM-Schicht. Die Übersetzungen und der Projektkontext wurden auf Einbindung und Konsistenz geprüft.
- Browserprüfung in einem isolierten Chromium-Profil: Start, vier vorhandene ZIP-Beispiele importieren, Text bearbeiten, Reader-Navigation, SCORM-Download; Ansichten mit 1440, 1024, 768 und 390 Pixel Breite.
- Ausführung der generierten SCORM-Runtime gegen eine kontrollierte API-Attrappe: Initialisierung, Bewertung, Fortsetzung und Sitzungsende.
- Export-ZIP geöffnet, Manifest als XML geparst, alle dort referenzierten Dateien auf Vorhandensein geprüft: bestanden. Das ist noch keine vollständige SCORM-Konformitätsprüfung.
- Ein ungefährlicher lokaler HTML-Test setzte lediglich eine Variable im isolierten Browser und bestätigte die Ausführung eines importierten Event-Handlers. Es wurden keine Daten übertragen.
- Moodle-Dokumentation und aktuelle Primärquellen überprüft. Keine echte Moodle-Instanz, Notenbuchprüfung, Safari-/Firefox-Prüfung oder vollständige Prüfung mit Screenreader durchgeführt. Die Moodle-Freigabe bleibt eine spätere Abnahme.

Die vier Importproben ergaben:

| Datei unter `Dateien/` | Kapitel / Blöcke | Beobachtung |
| --- | --- | --- |
| `anatomie_huefte_und_knie.zip` | 12 / 423 | Import und erneuter Export gelingen. Neun Quizblöcke haben leere Optionen; diese sind bereits in der Eingabedatei leer. Kein Beleg für einen neuen Antwortverlust durch diesen Import. |
| `HNO_Block_4.1_Hoerorgan_SCORM.zip` | 6 / 83 | Import und lokale Speicherung gelingen; vollständige inhaltliche Gleichheit wurde nicht behauptet. |
| `hno_block_4_1_erkrankungen_des_hoerorgans.zip` | 1 / 42 | Import und lokale Speicherung gelingen. |
| `anatomie_huefte_knie_SCORM.zip` | 12 / 402 | Import gelingt, Speicherung scheitert mit `QuotaExceededError`; serialisierter Payload: 23.455.683 Zeichen. |

Die App bezeichnet die Zeichenanzahl derzeit als Bytes; sie ist keine zuverlässige Messung des belegten Browserspeichers. Importiertes Lehrmaterial und Screenshots daraus wurden nicht zusätzlich in das Repository aufgenommen.

**2. Kritische Befunde mit konkreten Ansatzpunkten**

P0 = vor produktiver Freigabe beheben. P1 = Voraussetzung für professionelle Bedienung. P2 = anschließender Funktionsausbau. „Reproduziert“ bedeutet lokale Ausführung; „Codebefund“ bedeutet am Quellcode nachvollzogen, aber noch nicht in Moodle bestätigt.

| ID / Priorität | Befund und praktische Folge | Stelle / Änderungsidee |
| --- | --- | --- |
| F01 / P0 | **Importiertes HTML kann im Editor JavaScript ausführen. Reproduziert.** Eine `.sbcourse` mit einem Bild-`onerror` in `text.content` setzt eine Variable im App-Fenster. Scripts als eigene Elemente zu überspringen schützt nicht vor verschachtelten Event-Attributen. | `core/project-io.js:75`, `editor/blocks.js:83`, `core/utils.js:109`, `exporter/block-to-html.js:40`. Zentrale HTML-Bereinigung, Schema- und URL-Prüfung an allen Eingängen und beim Export. Nach `normalizeContent()` bereinigen: die Funktion dekodiert auch Inline-Tags mit Attributen. |
| F02 / P0 | **Speichern großer Kurse scheitert. Reproduziert mit vorhandenem Material.** Bilder liegen als Data-URIs im Kurs; zusätzlich speichert Undo bis zu 50 vollständige JSON-Snapshots. Die sichtbare Speicherwarnung ist bereits vorhanden und sinnvoll. | `core/state.js:97,208`, `importer/importer.js:264`, `editor/blocks.js:926`. IndexedDB für Dokumente und separate Medien-Blobs; Undo als gruppierte Änderungen ohne kopierte Bilddaten. |
| F03 / P0 | **Text kann trotz Speicheranzeige noch ungesichert sein. Reproduziert.** Während eines fokussierten Textfeldes enthält der State die neue Eingabe nicht, die Statusleiste zeigt weiterhin die letzte Speicherung. Erst `blur` übernimmt den Text. | `editor/blocks.js:893`, `editor/editor.js:88`, `app.js:274`. Eingaben laufend in einen Draft übernehmen, Speicherung verzögert auslösen und vor Projektwechsel/Export explizit abschließen. |
| F04 / P0 | **Unbekannte Schema-Version wird beim Start überschrieben. Reproduziert.** Ein gespeichertes Projekt mit Version 999 wird nach Reload durch „Mein erster Kurs“ ersetzt. | `core/state.js:268`, `app.js:463`. Laden muss zwischen „nicht vorhanden“, „migrierbar“, „inkompatibel“ und „beschädigt“ unterscheiden. Original sichern; bei inkompatiblen Daten Wiederherstellungsansicht statt `setCourse(createCourse())`. |
| F05 / P0 | **Manifest und interne Navigation passen nicht zusammen. Codebefund.** Jedes Kapitel wird ein eigenes SCO, Vor/Zurück lädt jedoch direkt die nächste HTML-Datei. Das teilt Moodle nicht zuverlässig mit, welches SCO jetzt aktiv sein soll. | `exporter/manifest.js:43`, `exporter/exporter.js:70,127`. Standardexport als ein SCO mit dauerhaftem Player und interner Kapitelnavigation. Multi-SCO später als eigener, ausdrücklich getesteter Modus. |
| F06 / P0 | **Bewertung nutzt nur bisherige Antwortereignisse. Reproduziert.** Eine richtige Antwort liefert sofort 100 %, unabhängig von übrigen Fragen. Bei `on_quiz_pass` überschreibt `markCompleted()` außerdem das zuvor gemeldete `passed` mit `completed`; beim Sitzungsende kann `submitSuccess()` es wieder ändern. | `exporter/scorm-runtime.js:89,113,123,231`. Kursweite Fragenliste, stabile Antwort-IDs, definierte Abgabe und eine einzige Funktion für den SCORM-Status. Unbeantwortete Pflichtfragen dürfen die Bestehensprüfung nicht umgehen. |
| F07 / P0 | **Fortsetzung setzt Daten zurück oder verwendet den falschen Kontext. Reproduziert / Codebefund.** Interaktionsindex beginnt immer bei 0; vorhandenes `passed` wird beim Laden zu `completed`. Ein neuer falscher Antwortversuch kann den alten Score ersetzen. | `exporter/scorm-runtime.js:49,190,212,231`, `exporter/progress-runtime.js:51`. `cmi.suspend_data`, `cmi.core.entry`, `cmi.core.exit`, Modus und vorhandene Daten auswerten; Interaktionen anhand `_count` fortführen. |
| F08 / P0 | **API-Fehler werden verschluckt. Reproduziert für fehlgeschlagene Initialisierung.** Auch nach `LMSInitialize() === "false"` schreibt der Player Daten. `set`/`commit` prüfen Rückgabewerte nicht; allein `unload` beendet die Sitzung. | `exporter/scorm-runtime.js:56,68,75,212,271`. Adapter mit geprüftem Initialisierungszustand, Fehlerdiagnose, regelmäßigen Checkpoints und robustem, einmaligem Abschluss. |
| F09 / P1 | **Reader-Fußnavigation ist defekt. Reproduziert.** `sandbox="allow-scripts"` erzeugt einen isolierten Frame; dessen Zugriff auf `parent.document` wirft einen Sicherheitsfehler. Die obere Navigation wechselt das Kapitel, danach scheitert der fremde `scrollTo`-Zugriff. | `editor/reader.js:73,133,160`. Kleine `postMessage`-Schnittstelle mit Absenderprüfung; Scrollen im Frame. Die Sandbox beibehalten. |
| F10 / P1 | **Zentrale Aktionen verschwinden auf kleineren Displays. Reproduziert.** Bei 1024 px endet der Exportknopf bei x≈1178. Bei 390 px ist der Editor nur 48 px breit, rechte Seitenleiste und Topbar werden abgeschnitten. | `style.css:95,233,258,761`, `app.js:68`. Responsive Shell, einklappbare Seitenbereiche, Aktionsmenü und sinnvolle Mindestbreiten. |
| F11 / P1 | **Editor, Reader und Ausgabe unterscheiden sich strukturell. Codebefund / Sichtprüfung.** Der Reader verwendet Web-CSS und einen eigenen Seitenaufbau; das SCORM-Deckblatt und seine Einstellungen sind dort nicht vollständig abgebildet. Reader-Themewechsel ändern sogar das Projekt. | `editor/reader.js:145,259`, `exporter/exporter.js:113`, `exporter/web-exporter.js:117`. Gemeinsamer Inhaltsrenderer und Exportvorschau; persönliche Leseeinstellungen vom Kursdesign trennen. |
| F12 / P1 | **Jede State-Änderung baut den gesamten aktiven Editor neu. Codebefund.** Auch ein Kurstitel-Zeichen erzeugt Snapshot, Persistenz, Sidebar-Neuaufbau, Block-Neuaufbau und Theme-Anwendung. Fokus, Auswahl und große Kurse werden dadurch fragil. | `core/state.js:97`, `editor/editor.js:66,120`, `sidebar/sidebar.js:43`, `design/themes.js:530`. Änderungen nach Themen abonnieren; Blöcke über IDs erhalten; Edit-Transaktionen gruppieren. |
| F13 / P1 | **Import ist eine heuristische Rekonstruktion, kein verlustfreier SCORM-Editor.** Medien ohne Blocktyp werden verworfen, vorhandene Navigation/Titel können als Inhalt zurückbleiben. Die Detaildiagnose liegt überwiegend in der Konsole, der Bericht verschwindet nach acht Sekunden. Einzelne HTML-Dateien werden trotz Projektbeschreibung nicht angenommen. | `importer/importer.js:52,473,566,1395,1538,1571`. Vorschau vor Übernahme, persistenter Importbericht mit Fundstellen, Formatadapter und eigener verlustfreier Projektimport. |
| F14 / P1 | **Barrierefreiheit ist nur teilweise vorhanden. Codebefund.** Kapitelwahl hängt am klickbaren `li`; Bilder haben kein sichtbares Alt-Text-Eingabefeld; Hotspot-Bilder exportieren leeres `alt`; Quizfeedback hat keine Live-Region. Dialoge verwalten den Fokus nicht vollständig. | `sidebar/sidebar.js:58,80`, `editor/blocks.js:101`, `exporter/block-to-html.js:141,225`, `app.js:31`. Semantische Controls, Fokusführung, Alternativtexte, beschriftete Fragen und tastaturbedienbare Alternativen. Der globale `:focus-visible`-Stil existiert bereits. |
| F15 / P1 | **Sprachen, Abhängigkeiten und Dokumentation sind inkonsistent.** Reader/Web-Ausgabe und viele Lernertexte sind fest deutsch; SCORM übernimmt die Editor-Sprache. Lucide lädt `@latest`, ZIP-Bibliothek vom CDN. `CONTEXT.md` nennt sieben Themes, TipTap und veraltete Fertigmeldungen. | `i18n.js:23`, `editor/reader.js:167`, `exporter/web-exporter.js:91`, `exporter/block-to-html.js`, `index.html:9`, `exporter/zip-builder.js:12`, `CONTEXT.md`. Kurssprache separat speichern, Abhängigkeiten lokal versionieren, Projektkontext aktualisieren. |

Weitere relevante Lücken: Projektimport prüft nur grob `chapters`, nicht das vollständige Schema; ZIP-Verarbeitung hat keine erkennbare Gesamtgrößen-/Dateianzahlbegrenzung; beim Umordnen ändern sich die positionsbasierten Manifest-IDs beziehungsweise ihre Kapitelzuordnung. Eine bloße Änderung von `MOODLE.version = "5.x"` beseitigt diese Probleme nicht.

**3. Moodle als verbindliche Produktanforderung**

Empfohlenes Standardprofil: **„Moodle – SCORM 1.2“**, ein SCO, eine nachvollziehbare Gesamtbewertung und zuverlässige Wiederaufnahme. Moodle unterstützt SCORM 2004 im Kern nicht vollständig und entwickelt die native Unterstützung nicht weiter. Ein moderner HTML/CSS/JavaScript-Player mit vielfältigen Layouts bleibt mit SCORM 1.2 vereinbar. [Moodle SCORM FAQ](https://docs.moodle.org/502/en/SCORM_FAQ)

Der Nutzer hat die aktuellste Moodle-Version als Ziel bestätigt. Am Prüfdatum 9. September 2026 ist das **Moodle 5.2.2**. Verbindliche Testbasis ist die jeweils aktuellste veröffentlichte stabile Version; vor jeder Freigabe die Releaseübersicht erneut prüfen und die genaue Buildnummer der Installation dokumentieren. Tests älterer Versionen sind optional. [Moodle Releaseübersicht](https://moodledev.io/general/releases)

| Exportprofil | Zweck | Produktentscheidung |
| --- | --- | --- |
| Moodle / SCORM 1.2 | Kompletter gestalteter Lernkurs, Status, Gesamtpunktzahl, Wiederaufnahme | Verbindlicher Standard. |
| Statische Website | Lesen und Selbsttests ohne LMS | Gleicher Inhalt und gleiche Gestaltung; Fortschritt ausdrücklich gerätelokal. |
| Moodle XML | Fragen in Moodles native Fragensammlung übernehmen | Separater späterer Export für unterstützte Fragetypen, nicht als Ersatz für das Kurslayout. [Moodle XML](https://docs.moodle.org/502/en/Moodle_XML_format) |
| H5P | Ausgewählte interaktive Inhalte als eigenständige Moodle-Aktivität | Eigenes späteres Format mit Content-Type-Zuordnung, Bibliotheksversionen und Importtests. Keine beliebige `.h5p` durch Umbenennen einer ZIP erzeugen. [H5P-Aktivität](https://docs.moodle.org/502/en/H5P_activity) |
| SCORM 2004 / xAPI / cmi5 | Weitere LMS oder zusätzliche Analytik | Erst bei konkretem Zielsystem; keine pauschale Zusage für Moodle ohne passende Integration. |

SCORM-Fragen erzeugen nicht automatisch Einträge in Moodles Fragensammlung. Ein H5P-Inhalt innerhalb eines SCORM-Pakets wird auch nicht automatisch zu einer eigenständig bewerteten Moodle-H5P-Aktivität. Die Datenwege müssen im Produkt klar beschrieben werden.

Für die Moodle-App ein eigenes Prüfprofil ergänzen: SCORM 1.2 kann online und offline laufen, abhängig von Einstellungen und vorherigem Download. Remote-Medien und Pop-ups vermeiden; Offline-Funktion samt späterer Synchronisation tatsächlich testen. Die ab App 5.0 dokumentierte Online-Einbettung mancher SCORM-2004-Pakete ist keine vollständige native SCORM-2004-Unterstützung des Moodle-LMS. [Moodle-App-SCORM-Player](https://docs.moodle.org/502/en/Moodle_app_SCORM_player)

**4. Vorgeschlagene Benutzerführung**

Der Hauptablauf sollte fünf verständliche Schritte haben: **Projekt öffnen → Inhalt bearbeiten → Gestaltung anpassen → Vorschau prüfen → Für Moodle exportieren**. Die Schritte dürfen jederzeit wechselbar sein.

```mermaid
flowchart LR
  A[Projekt und Vorlagen] --> B[Inhalt bearbeiten]
  B --> C[Gestaltung]
  C --> D[Vorschau auf mehreren Geräten]
  D --> E[Qualitätsprüfung]
  E --> F[Moodle ZIP]
  E --> B
```

Die obere Leiste zeigt Projektname, gut sichtbaren Speicherzustand, Undo/Redo, Vorschau und einen primären Exportknopf. „Neues Projekt“, „Öffnen“, „Projektdatei sichern“ und „Web exportieren“ wandern in ein beschriftetes Dateimenü. Das rote X zum vollständigen Leeren gehört nicht als unbeschriftete Standardaktion neben häufig verwendete Funktionen.

Links: durchsuchbare Kapitelstruktur, auf Wunsch Unterkapitel, Duplizieren und Tastaturbefehle zum Verschieben. In der Mitte: eine ruhige Arbeitsfläche mit auswählbaren Blöcken, direktem Einfügen und geringerem vertikalem Abstand. Rechts: Tabs **Einfügen / Eigenschaften / Gestaltung**, jeweils kontextbezogen. „Kurseinstellungen“ erhält einen festen, beschrifteten Einstieg statt eines kleinen Farbpunktes.

Leere Projekte bieten drei konkrete Einstiege: „Leeren Kurs erstellen“, „Datei importieren“, „Vorlage verwenden“. Dazu eine kurze Beispielseite, die sich ausprobieren lässt. Die bestehende KI-Prompt-Vorlage bleibt eine optionale Hilfe, nicht der erforderliche Einstieg.

Unter etwa 1100 px wird die rechte Leiste als Drawer geöffnet; unter etwa 800 px auch die Kapitelstruktur. Auf Smartphones liegt der Schwerpunkt auf Lesen, Prüfen und einfachen Korrekturen, alle wesentlichen Aktionen bleiben erreichbar. Desktop- und Touch-Bedienung erhalten sichtbare Alternativen zum Drag-and-drop.

**5. Vielfalt in der Gestaltung und beim Lernen**

Die folgenden Punkte sind vorgeschlagene Produktfunktionen. Hohe Priorität haben wiederverwendbare Kombinationen bestehender Inhalte, nicht bloß eine größere unstrukturierte Blockpalette.

| Bereich | Konkrete Funktionen | Reihenfolge |
| --- | --- | --- |
| Layout | Abschnitte, 1–3 Spalten, Bild/Text nebeneinander, Kartenraster, Hero/Cover, Zitat, vertikale Schritte/Timeline, responsive Breiten | P1/P2: zuerst Abschnitte, Spalten und Cover |
| Designsystem | Kursfarben, Typografie, Abstände, Radien, Hintergründe, Logo; Presets „Hochschule“, „Klinik“, „Workshop“, „Microlearning“; Vorschau pro Preset | P1/P2 |
| Vorlagen | Kapitelvorlagen für Einführung, Lernziele, Fallbeispiel, Übung und Zusammenfassung; eigene gespeicherte Blockgruppen | P2, hoher Nutzen |
| Medien | Gemeinsame Mediathek, Upload, Ersetzen an allen Verwendungen, Zuschnitt/Fokuspunkt, Bildunterschrift, Alt-Text, Quellen/Lizenz; Audio und lokale Videos mit Untertiteln/Transkript | P1/P2; Mediathek zuerst |
| Rich Text | Verlässliche Listen, Überschriften, Links, Hoch-/Tiefstellung, Tabellenbearbeitung, Suchen/Ersetzen, sauberes Einfügen aus Office/Browser | P1 |
| Bestehende Fragen | Antwortbezogenes Feedback, Erklärungen, Hinweise, Versuchsregeln, Gewichtung, Teilpunkte, Zufallsreihenfolge, Ergebnisübersicht | P1/P2; zunächst korrektes Scoring |
| Neue Lernaktivitäten | Akkordeon, Tabs, Flipcards, Sortierreihenfolge mit Tastaturalternative, Bildbeschriftung, Fallentscheidungen mit Verzweigungen | P2; Akkordeon und Flipcards zuerst |
| Medizinische Lehre | Vergleich normal/pathologisch, strukturierte Fallvignetten, Befundkarten, Bildgalerie mit Vergrößerung, Quellenverzeichnis, Glossar/Abkürzungen | P2 |
| Lernkomfort | Suche im Kurs, Inhaltsübersicht, Fortschritt nach Lernzielen, optionale Notizen, Druckansicht, einstellbare Textgröße, reduzierte Bewegung | P2; Notizen mit klarer Speicherangabe |
| Autoreneffizienz | Block-/Kapitelduplikate, Mehrfachauswahl, Copy/Paste von Blöcken, Slash-Menü, Befehlssuche, Vorlagen, Versionsstände und Wiederherstellung | P1/P2 |
| KI-Unterstützung | Vorhandenen Promptgenerator mit gewünschtem Blockschema ergänzen; später Vorschläge für Lernziele, Feedback, Fragen und Alt-Texte als überprüfbare Entwürfe | P2/P3; Quellenkontrolle und Übernahme einzeln |
| Zusammenarbeit | Zunächst Projektdatei, Version und Kommentare im Dokument; später gemeinsame Bearbeitung mit gesonderter Speicher-/Zugriffsarchitektur | P3 |

Gestaltungsregeln: lange Texte typischerweise 60–80 Zeichen pro Zeile, wenige klare Schriftstufen, konsistente Abstände, ruhige Editorfarben. Kursgestaltung und persönliche Editor-Darstellung getrennt halten. Fachliche Blocktypen sollen nicht an eine einzige Farbfamilie gebunden sein. Jeder neue Block benötigt Editor, Ausgabe, Validierung, Migration und Bedienung per Tastatur.

Bei bewerteten Prüfungen ist das native Moodle-Quiz häufig die bessere spätere Zielausgabe: Die derzeitige SCORM-Lösung enthält die Antworten im ausgelieferten HTML. Das ist für Selbsttests erwartbar, eignet sich aber nicht als Zusicherung geschützter Prüfungsantworten.

**6. Konkrete technische Zielstruktur**

Vanilla JavaScript und die vorhandene Modultrennung können bleiben. Für Versionierung, lokale Bibliotheken und automatisierte Prüfungen ist eine kleine Build-/Testumgebung sinnvoll; ein vollständiger Framework-Umbau ist hierfür nicht erforderlich. Die exportierten Kurse bleiben statische Dateien ohne Editor-Abhängigkeiten oder Backendpflicht.

```text
core/                 Kursmodell, Migrationen, Änderungen, fachliche Validierung
storage/              IndexedDB, Projekte, Assets, Recovery, Versionen
content/              Formatierung und HTML-Bereinigung an Inhaltsgrenzen
editor/               Blockauswahl, Textadapter, Inspector, Einfügen, Shortcuts
design/               Kurs-Tokens, Layout-Presets, CSS
player/               Gemeinsamer Inhaltsrenderer, Navigation, Lernzustand
scorm/                Profile, API-Adapter, Statusabbildung, Resume-Codec
importer/adapters/    Eigene Projekte, eigenes HTML, bekannte Fremdformate
exporter/             Paketaufbau, Manifest, Web, später Moodle XML/H5P
tests/                Fachtests, Import-Fixtures, Browser- und Playerprüfungen
```

Abhängigkeiten bleiben gerichtet: `core` kennt weder DOM noch Editor. DOM-basierte Bereinigung gehört deshalb in `content`, der Speicheradapter in `storage`. Die Koordination erfolgt durch `app.js` beziehungsweise einen Controller. Die bisherigen umfangreichen Runtime-Strings nach Möglichkeit aus normal testbaren Modulen erzeugen.

**Code-Idee A: versioniertes Kursmodell und getrennte Medien**

```js
// Vorgeschlagenes Schema 2; Migration aus Schema 1 ist Teil der Änderung.
const course = {
  id: 'course_stable',
  schemaVersion: 2,
  revision: 1,
  language: 'de',             // unabhängig von der Editor-Sprache
  title: 'Beispielkurs',
  chapters: [],               // bestehende IDs bei Migration erhalten
  assets: { image1: { id: 'image1', mime: 'image/webp', alt: '', license: '' } },
  design: { theme: 'anatomie', tokens: {}, layout: 'reading' },
  assessment: { mode: 'practice', passingPercent: 80 },
  export: { profile: 'moodle-scorm12', completion: 'required-content-and-assessment' }
};
// Bildblock: { id, type: 'image', assetId: 'image1', caption: '', decorative: false }
// Binärdaten separat in IndexedDB; im ZIP z. B. assets/image1.webp.
```

Der ZIP-Exporter ersetzt Medienreferenzen durch Paketpfade und listet die Abhängigkeiten im Manifest. Asset-IDs bleiben stabil; Duplikate lassen sich über Inhalts-Hashes vermeiden. Eigene Projektdateien müssen Dokument **und** alle referenzierten Medien enthalten. Alte JSON-`.sbcourse`-Dateien weiter lesen; für das neue Containerformat einen eindeutigen Versionsheader/Magic verwenden.

Migration in einer Transaktion: Original sichern → Schema prüfen → Data-URIs in Blobs umwandeln → Dokument und Assets gemeinsam speichern → Lesbarkeit prüfen → erst dann neuen Stand aktivieren. Niemals alte Daten löschen, nur weil ein Versionsvergleich scheitert.

**Code-Idee B: Eingaben ohne vollständigen Neuaufbau speichern**

```js
// Neue Schnittstelle, noch nicht vorhanden:
dispatch({
  type: 'block.patch', chapterId, blockId,
  patch: { content: safeHtml },
  historyGroup: `typing:${blockId}`
});

subscribeTo('document:changed', scheduleSave);   // verzögerter IndexedDB-Write
subscribeTo('structure:changed', renderOutline);
subscribeTo('selection:changed', renderInspector);
subscribeTo('design:changed', applyCourseTheme);

await editor.flushPendingEdits();              // vor Export/Projektwechsel
await repository.flush();
```

`dispatch` ist eine Transaktionsschicht um das Kursmodell. Aktive Texteingaben nicht nach jedem Zeichen aus HTML neu aufbauen. Speichern erhält Zustände `dirty`, `saving`, `saved`, `error`; `saved` gilt erst nach erfolgreichem Write für dieselbe Revision. Bei parallelen Tabs einen Revisionskonflikt anzeigen, statt still einen anderen Stand zu überschreiben. History-Gruppen bei Fokus-/Blockwechsel, Pause oder explizitem Befehl abschließen.

Für Rich Text einen gekapselten TipTap-Adapter mit den benötigten Erweiterungen evaluieren; TipTap unterstützt Vanilla JavaScript. Editor-JSON kann langfristig das Formatierungsmodell liefern, die erste sichere Migration darf bereinigtes HTML behalten. Prüfen, welche Zusatzfunktionen frei verfügbar sind; Zusammenarbeit oder KI nicht ungeprüft als kostenlose Standardfunktion einplanen. [TipTap-Dokumentation](https://tiptap.dev/docs/editor/getting-started/overview)

Die aktuelle Toolbar nutzt `document.execCommand`; diese API ist veraltet. Undo/Redo muss zwischen Textbearbeitung und strukturellen Kursaktionen ausdrücklich koordiniert werden. Ein Austausch der Toolbar allein genügt nicht. [MDN execCommand](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand)

**Code-Idee C: sichere Formatierung statt unkontrollierter HTML-Übernahme**

```js
// DOMPurify lokal und mit fester Version einbinden.
function sanitizeRichText(raw) {
  return DOMPurify.sanitize(normalizeContent(String(raw ?? '')), {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'u', 's', 'sub', 'sup',
                   'ul', 'ol', 'li', 'a', 'code', 'blockquote'],
    ALLOWED_ATTR: ['href', 'title'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false
  });
}
```

Dies ist ein Beispiel für Rich Text, keine fertige Policy für sämtliche Medien. Bilder, Tabellen, SVG, Audio/Video und eingebettete Inhalte benötigen eigene, eng definierte Schemata und Renderer. URLs nach Schema/Verwendungszweck prüfen; unbekannte Event-Attribute, gefährliche Protokolle und frei übernommenes CSS entfernen. Überschriftenlevel, Breiten und Hotspot-Koordinaten numerisch begrenzen. Alle Textfelder, Captions und Listen-/Tabellenzellen abdecken. Keine nachträgliche Dekodierung oder ungeprüfte Ergänzung, die die Bereinigung wieder umgeht. [DOMPurify](https://github.com/cure53/DOMPurify)

**Code-Idee D: ein Player, ein Lernzustand, eine Bewertung**

```js
// Vorgeschlagene fachliche Funktion; keine API-Aufrufe im Scoring.
function summarizeAssessment(questions, answers, submitted, passingPercent) {
  const required = questions.filter(q => q.required && q.maxPoints > 0);
  const max = required.reduce((n, q) => n + q.maxPoints, 0);
  const earned = required.reduce((n, q) => {
    const value = answers[q.id]?.points ?? 0;
    return n + Math.max(0, Math.min(q.maxPoints, value));
  }, 0);
  const allAnswered = required.every(q => answers[q.id]?.submitted === true);
  const rawPercent = max ? earned / max * 100 : null;
  return {
    rawPercent,
    complete: submitted && allAnswered,
    passed: max > 0 && submitted && allAnswered && rawPercent >= passingPercent
  };
}
```

Fragen und Punkte vorab validieren; Punkte stammen aus der Bewertungsfunktion, nicht aus ungeprüften DOM-Events. Runden nur für Anzeige/vereinbarte Score-Ausgabe, nicht vor dem Vergleich mit der Bestehensgrenze. Für Kurse ohne Prüfung gelten eigene Inhaltsabschlussregeln.

Die SCORM-1.2-Statusabbildung hat genau einen Verantwortlichen: noch nicht fertig → `incomplete`; fertiger unbewerteter Kurs → `completed`; abgegebene Prüfung → `passed` oder `failed`. Bereits abgeschlossene Versuche beim reinen Wiederansehen nicht herabstufen. `on_page_load` höchstens als ausdrücklich gewähltes Profil für reine Besuchsbestätigung anbieten.

Ein permanentes `index.html` wird als einziges SCO gestartet und behält die API-Sitzung beim Kapitelwechsel. Manifest-, SCO-, Kapitel- und Frage-IDs aus stabilen IDs ableiten, nicht aus Listenposition oder Titel. Beim Ersetzen bereits veröffentlichter Multi-SCO-Pakete die Folgen für bestehende Versuche gesondert behandeln; nicht ungeprüft über einen laufenden Moodle-Kurs exportieren. Moodle ordnet Tracking auch über Manifest-Identifiers zu. [Moodle SCORM FAQ](https://docs.moodle.org/502/en/SCORM_FAQ)

Lernzustand enthält besuchte/abgeschlossene Kapitel, abgegebene Antworten, Checklisten, letzte Position, Kursrevision und gespeicherte Zeit. `cmi.suspend_data` ist die Quelle für die Wiederaufnahme im LMS; lokale Speicherung nur ein klar zugeordneter Cache beziehungsweise Standalone-Modus. Browser-Schlüssel allein nach Kurs-ID reichen für verschiedene Lernende und Versuche nicht.

SCORM-1.2-Interaktionsfelder sind teilweise nur schreibbar. Daher Antworten für die Wiederaufnahme im eigenen kompakten Zustand führen und neue Berichtseinträge bei `cmi.interactions._count` beginnen. Der Moodle-Adapter definiert auch `entry`, `exit` und `suspend_data`; diese sind keine optionalen UI-Details. [Moodle-API-Implementierung](https://raw.githubusercontent.com/moodle/moodle/MOODLE_502_STABLE/public/mod/scorm/datamodels/scorm_12.js)

Für ein portables 1.2-Profil den Resume-Codec auf das Standardbudget von 4096 Zeichen auslegen: kurze IDs/Indizes, Bitsets, begrenzte Antwortdaten und notfalls Kompression; keine Medien, vollständigen Kurstexte oder unbegrenzten Freitextnotizen darin speichern. Größe vor Export und vor Commit prüfen. Bei Überschreitung klare Diagnose oder Kursaufteilung anbieten; keine still abgeschnittenen JSON-Daten. Moodle-Sonderlimits nicht als allgemeine SCORM-Zusage verwenden.

Adapter: API-Suche mit begrenzter Tiefe und abgefangenen Frame-Zugriffen; Rückgabewerte und `LMSGetLastError` prüfen; gültige `lesson_mode`-/`credit`-Werte berücksichtigen. `LMSInitialize` einmal pro Player-Lebenszyklus, Änderungen regelmäßig committen und bei verborgener Seite einen Checkpoint schreiben. `pagehide`/Zurück-Navigation und einen expliziten Beenden-Button berücksichtigen; Terminierung idempotent, BFCache-Wiederkehr gesondert behandeln. Beim Unterbrechen `cmi.core.exit = 'suspend'` setzen. Moodle verwendet diesen Wert zur Bestimmung von `entry = 'resume'`. [Moodle Resume-Logik](https://raw.githubusercontent.com/moodle/moodle/MOODLE_502_STABLE/public/mod/scorm/datamodels/scorm_12lib.php)

**Code-Idee E: Vorschau mit derselben Ausgabe und sicherer Kommunikation**

```js
// Gemeinsamer Renderer mit separat konfigurierter Plattformanbindung.
renderCourse(course, { target: 'preview', tracking: previewAdapter });
renderCourse(course, { target: 'scorm12', tracking: scormAdapter });
renderCourse(course, { target: 'web', tracking: localAdapter });

// Kurzfristige Reparatur des vorhandenen Readers, im Elternfenster:
function onPreviewMessage(event) {
  if (event.source !== iframe.contentWindow) return;
  if (event.data?.channel !== previewChannel) return;
  if (event.data?.type === 'navigate' && [-1, 1].includes(event.data.delta)) {
    navigate(event.data.delta);
  }
}
```

Der Frame sendet nur erlaubte Navigationsnachrichten mit einer pro Öffnung erzeugten Kanal-ID. Wegen des isolierten `srcdoc`-Frames ist die Origin `null`; allein darauf lässt sich kein Vertrauen aufbauen. Absenderfenster, Datenform und erlaubte Aktionen prüfen, keine generische Befehlsausführung. Listener beim Schließen entfernen. Die Prüfung des Fußbuttons und der Tastatur muss auch bei Fokus innerhalb des Frames erfolgen. [MDN postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)

Vorschau erhält Desktop/Tablet/Mobil-Breiten, Kursdesign, Deckblatt, Navigation und dieselben Quizregeln wie die Ausgabe. Persönliche Vorschauthemes oder Textgrößen verändern nicht automatisch den Kurs. Simulation des Lernfortschritts getrennt speichern und per „Test zurücksetzen“ löschen können.

**Code-Idee F: responsive Shell und überschaubare Layouts**

```css
.workspace {
  display: grid;
  grid-template-columns: 16rem minmax(0, 1fr) 19rem;
  min-height: 0;
}
.editor-canvas { min-width: 0; overflow: auto; }
.course-columns {
  display: grid;
  grid-template-columns: repeat(var(--columns, 2), minmax(0, 1fr));
  gap: var(--course-gap, 1.5rem);
}
@media (max-width: 68rem) {
  .workspace { grid-template-columns: 15rem minmax(0, 1fr); }
  /* Inspector wird über einen beschrifteten Drawer geöffnet. */
}
@media (max-width: 50rem) {
  .workspace { grid-template-columns: minmax(0, 1fr); }
  .course-columns { grid-template-columns: minmax(0, 1fr); }
}
```

Die Skizze ersetzt noch keine vollständige Shell: Drawer-Positionierung, Fokus, ausgeblendete Bereiche, Topbar-Menü und `100dvh` müssen gemeinsam implementiert werden. Inhaltslayouts an der verfügbaren Playerbreite ausrichten, nicht an der Fensterbreite der Editor-App. Spaltenmodell zunächst auf Abschnitte mit höchstens drei Spalten begrenzen; beliebige Verschachtelung würde Bedienung, Import und mobile Ausgabe unnötig verkomplizieren.

**7. Umsetzbare Arbeitspakete für den nächsten Agenten**

Aufwände sind relative Größen, keine festen Terminzusagen: S = begrenzter Eingriff, M = mehrere Module, L = Architekturänderung mit Migration/Abnahme. Alle Pakete müssen die bereits vorhandenen lokalen Änderungen erhalten.

| Paket | Konkreter Lieferumfang / Dateien | Abhängigkeit | Fertig, wenn … |
| --- | --- | --- | --- |
| A01 / P0 / M | Minimaler reproduzierbarer Prüfaufbau, lokale feste Bibliotheksversionen, Modul-/Runtime-Prüfungen; `package.json`, Lockfile, `tests/`, Abhängigkeiten | keine | App und ZIP-Funktion ohne CDN erreichbar; Fehlerfälle F01/F04/F06/F09 reproduzierbar. |
| A02 / P0 / M | Schema-Validator, Importgrenzen, HTML-/URL-Bereinigung; `core/schema.js`, `content/sanitize.js`, Projekt-/ZIP-Importer, Blockrenderer | A01 | gefährliche Attribute bleiben bei Import, Paste und Export wirkungslos; gültige Formatierung bleibt erhalten; ungültiger Import ersetzt keinen Kurs. |
| A03 / P0 / S | Nicht destruktiver Start-/Recovery-Pfad; `core/state.js`, `app.js`, `core/project-io.js` | A01 | unbekannte/beschädigte Version bleibt abrufbar; alter Stand wird nicht mit einem leeren Kurs überschrieben. |
| A04 / P0 / L | IndexedDB, Medienablage, atomare Migration, Projektcontainer, Save-Status; `storage/`, State, Import-/Exportpfade | A02, A03 | großes Anatomie-Beispiel speichert und öffnet nach Reload mit intakten Bildern; Simulation eines Write-Fehlers erhält den letzten guten Stand. |
| A05 / P0 / L | Draft-/Transaktionsmodell, gezielte Updates, gruppiertes Undo und Textadapter; `core/state.js`, `editor/`, Sidebar | A01–A04 | Tippen/Formatieren verliert keinen Fokus; Speicheranzeige entspricht der Revision; Undo stellt eine sinnvolle Eingabe oder Strukturaktion wieder her. |
| A06 / P0 / L | Ein-SCO-Player, stabile IDs, gemeinsamer Lernzustand, Scoring, SCORM-Adapter/Resume; `player/`, `scorm/`, Manifest und Export | A01, A02 | alle Player-/Moodle-Fälle aus Abschnitt 8 bestehen; keine 100 % nach einer von zehn Fragen; Wiederaufnahme ohne Ergebnisverlust. |
| A07 / P1 / S→M | Reader sofort per Nachrichten reparieren; danach echte Exportvorschau mit Gerätebreiten | Reparatur nach A01; Vereinheitlichung nach A06 | Fußnavigation, obere Navigation, Escape und Scrollen fehlerfrei; Vorschau entspricht der Paketdarstellung. |
| A08 / P1 / M | Neue Shell, Datei-/Exportmenü, Drawer, sichtbare Undo/Redo-Controls, klare Speicheranzeige | A05; Layoutgerüst früher möglich | 390/768/1024/1440 px nutzbar; Export erreichbar; kein abgeschnittener Fokus. |
| A09 / P1 / M | Einfügen/Inspector, Suche, Duplikate, Copy/Paste, Shortcuts; `editor/`, Sidebar, UI-State | A05, A08 | Lehrende können ein Kapitel ohne Drag-and-drop erstellen, bearbeiten, umordnen und duplizieren. |
| A10 / P1 / M | Importassistent, persistenter Bericht, HTML-Einzeldateien, Adapterstruktur, Originalpfade für Links | A02, A04 | Inhalt vor Übernahme prüfbar; fehlende Medien/Antworten direkt auffindbar; erneuter Eigenprojektimport erhält IDs und Design. |
| A11 / P1 / M | Exportassistent mit Qualitätsprüfung, Trackingprofil und Moodle-Einstellhilfe; `core/validation.js`, Export-UI | A06, A07, A10 | ungültige bewertete Fragen verhindern die Freigabe; Warnungen führen zum betroffenen Block; Paket enthält alle benötigten lokalen Dateien. |
| A12 / P1 / M | Barrierefreiheit und Kurssprache durch alle Renderer; `editor/`, `player/`, `i18n/` | ab A02 laufend; Abnahme nach A08 | Kapitel/Fragen/Dialogs per Tastatur bedienbar; Alt-Texte und Übersetzungen auch im Export; manuelle Prüfung dokumentiert. |
| A13 / P2 / L | Design-Tokens, Mediathek, Abschnitte/Spalten und erste Vorlagen | A04, A07–A09, A12 | gleiche responsive Gestaltung in Editorvorschau und Export; Vorlagen editierbar; Alt-Text/Medienquelle mitgeführt. |
| A14 / P2 / M | Feedback-/Versuchsregeln, Fragebibliothek, Akkordeon/Flipcards; danach Fallverzweigungen | A06, A12, A13 | jede neue Aktivität hat barrierefreie Ausgabe, Validierung, Persistenz und Tests ihrer Bewertungsregeln. |
| A15 / P2 / M→L | Moodle-XML-Prototyp für vorhandene Fragetypen; H5P als getrennte Machbarkeits-/Implementierungsaufgabe | A14, reales Moodle | importierte Moodle-Fragen bzw. H5P-Aktivitäten tatsächlich beantwortbar und wie vorgesehen bewertet. |
| A16 / P1 / S | `CONTEXT.md`, Startanleitung und Test-/Exportdokumentation aktualisieren | laufend, abschließend | dokumentierter Stand entspricht implementierten Funktionen; niemand erhält eine ungetestete Moodle-Zusage. |

Sinnvolle Releases: **R1 Verlässlichkeit** = A01–A07 plus wesentliche Tastatur-/Labelkorrekturen; **R2 professionelle Bedienung** = A08–A12; **R3 vielseitige Gestaltung** = A13–A14; **R4 weitere Moodle-Formate** = A15. A16 gehört zu jedem Release. Die kleinere Reader-Reparatur kann als früher eigenständiger Fix erfolgen.

**8. Verbindliche Abnahmefälle**

| Bereich | Test und erwartetes Ergebnis |
| --- | --- |
| Speichern | Text tippen und nach Speicherbestätigung sofort neu laden: Text vollständig vorhanden. Projektwechsel/Export übernimmt auch das gerade fokussierte Feld. |
| Migration | Alte `.sbcourse` inklusive Data-URI-Bilder laden, migrieren, neu öffnen und exportieren. Bei Fehler bleibt Original wiederherstellbar. Unbekannte Version wird nicht überschrieben. |
| Große Projekte | Vorhandenes 15-MB-ZIP importieren, Bild und Text ändern, speichern, schließen, öffnen. Alle Assets bleiben verfügbar. Undo kopiert keine vollständigen Medien-Payloads. |
| Eingabesicherheit | Event-Handler in verschachteltem HTML, kodierte Inline-Tags mit Attributen, gefährliche Links, SVG/Styles und fehlerhaftes JSON prüfen; keine Ausführung und kein stiller Kursersatz. |
| Ressourcenlimits | Zu viele ZIP-Einträge, zu große entpackte Daten, fehlende Assets und Abbruch mitten im Import: verständliche Meldung, bestehendes Projekt bleibt intakt. |
| Bewertung | Zehn Pflichtfragen, eine richtige Antwort: höchstens 10 % vorläufige Punkte, nicht bestanden/abgeschlossen. Falsche und unbeantwortete Fragen sowie Grenzwerte prüfen. |
| Status | Unbewerteter Kurs: Abschluss nach gewählter Inhaltsregel. Bewerteter Kurs: bestanden/nicht bestanden erst nach definierter Abgabe. `passed` wird bei Wiederansehen nicht zu `completed` oder schlechterem Score. |
| Wiederaufnahme | Kapitel 3, mehrere beantwortete Fragen und Checkliste verlassen; auf einem zweiten Browser/Gerät im selben Moodle-Versuch fortsetzen. Zustand kommt aus Moodle. Neuer Versuch und anderer Lernender erhalten sauberen Zustand. |
| API | Kein Adapter, Initialisierung `false`, fehlerhafter Set/Commit, Session-Abbruch, API in Parent/Opener, unerreichbarer Frame: klare Diagnose, keine falsche Erfolgsmeldung. |
| Moodle | ZIP in der aktuellsten stabilen Moodle-Version mit Testlernenden starten; zum Reviewdatum 5.2.2. Note, Abschluss, Teilfortschritt, Fortsetzung, Versuch 2, Review/Browse und aktuelles/neues Fenster prüfen. Buildnummer dokumentieren und Notenbuchwerte mit erwarteten Werten vergleichen. |
| Moodle-Einstellungen | Dokumentierte Kombinationen für Bewertungsmethode, Maximalnote, Bestehensgrenze, Abschlussstatus und Versuchsregeln testen; insbesondere „Mastery score overrides status“ berücksichtigen. |
| Paket-Update | Kapitel umbenennen/umordnen, IDs prüfen; ersetzte Veröffentlichung mit vorhandenem Versuch testen. Inhaltsrevision und Wiederaufnahme dürfen keine Antworten falschen Fragen zuordnen. |
| Darstellung | Editor und Player bei 390/768/1024/1440 px sowie schmalem Moodle-iframe; Reader entspricht dem Export. Lange Wörter, Tabellen, Bilder und Spalten erzeugen keine abgeschnittenen Hauptaktionen. |
| Barrierefreiheit | Tastatur, sichtbarer Fokus, Screenreader-Fragen/Feedback, Alt-Texte, Kontrast, 200-%-Zoom und Reflow, reduzierte Bewegung. Automatische Prüfungen ergänzen die manuelle Prüfung. |
| Sprache | Deutscher Kurs bleibt deutsch bei englischer Editoroberfläche. Englischer Kurs hat englisches Feedback, Navigation und korrektes `lang`; dasselbe für Estnisch. |
| Offline | Editor ohne CDN; exportierter Kurs ohne Remote-Abhängigkeiten außer ausdrücklich eingebundenen externen Medien. Moodle-App zusätzlich offline starten, beantworten und später synchronisieren, falls dieses Profil angeboten wird. |
| Importtreue | Eigene Projektdatei verlustfrei; Fremd-SCORM nur mit dokumentierter Umwandlung. Zahl/Inhalt der Fragen, Lösungen, Bilder, Links, Kapitel und Lernboxen stichprobenartig mit Quelle vergleichen. |
| Bedienbarkeit | Mit 3–5 fachlichen Autorinnen/Autoren ohne Entwicklererfahrung testen: Kurs aus Vorlage erstellen, Bild ersetzen, Quizfeedback ändern, Kapitel umordnen und Moodle-ZIP erzeugen. Ziel: mindestens 80 % der Aufgaben ohne Hilfestellung; Dauer, Fehlklicks und unverständliche Begriffe erfassen. |

Moodle-Einstellungen beeinflussen Darstellung und Bewertung zusätzlich zum Paket. Der Exportassistent soll passende Hinweise erzeugen, aber nicht behaupten, Moodle-Konfiguration automatisch durch das Manifest gesetzt zu haben. [Moodle SCORM-Einstellungen](https://docs.moodle.org/502/en/SCORM_settings)

Barrierefreiheitsziel ist WCAG 2.2 AA für Editor und Lernplayer, mit zusätzlichem manuellem Test der interaktiven Aufgaben. Keine Konformität allein aus einem automatischen Scanner ableiten. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Für kleine Controls gilt bei WCAG 2.2 AA grundsätzlich ein Ziel von 24 × 24 CSS-Pixeln beziehungsweise die dafür vorgesehenen Abstands-/Ausnahmeregeln. Für die Touch-Gestaltung hier vorzugsweise 44 × 44 px als Produktziel verwenden; 44 px nicht fälschlich als allgemeine AA-Mindestanforderung bezeichnen. [W3C Zielgrößen](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)

**9. Offene Produktentscheidungen und empfohlene Annahmen**

Bestätigte Vorgabe: die aktuellste Moodle-Version. Hauptziel ist damit SCORM 1.2 im Browser auf der jeweils neuesten stabilen Moodle-Version; zum Reviewdatum 5.2.2. Die Bedeutung der Moodle-App/Offline-Nutzung ist noch offen und bleibt ein gesondertes Profil. Eine Freigabe für die konkrete Installation setzt deren Abnahme voraus.

Weiterhin lokal und ohne Login arbeiten. Ein Backend erst einführen, wenn Zusammenarbeit, zentrale Projektablage oder eine konkrete KI-Anbindung es erfordern. Für KI keine geheimen API-Schlüssel in öffentlich ausgelieferte Frontend-Dateien schreiben. Fragen- und Layoutvorschläge bleiben vor Übernahme überprüfbare Entwürfe.

Als erste Umsetzung ist A01 zusammen mit den begrenzten Reparaturen A03 und A07 sinnvoll; danach A02 und die Speichermigration vorbereiten. Die fachliche Player-/Trackingänderung A06 folgt mit eigenen Prüfungen. Neue Blocktypen erst ausbauen, wenn Speicherung, Exportdarstellung und Moodle-Status belastbar sind.
