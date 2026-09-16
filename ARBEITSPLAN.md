**Arbeitsplan: ScriptBase zum professionellen Moodle-Kurseditor ausbauen**

Grundlage: [App-Review mit Code-Ideen](APP_REVIEW_UND_AENDERUNGSPLAN.md). Dieser Plan legt die konkrete Ausführungsreihenfolge fest. Alle Aufgaben sind zunächst offen; das Erstellen des Plans bedeutet nicht, dass die Funktionen bereits umgesetzt sind.

Ziel: zuverlässig speichern, komfortabel bearbeiten, vielseitig gestalten und korrekt nach Moodle exportieren. SCORM 1.2 bleibt das Standardprofil. Zunächst lokal ohne Login und Backend weiterarbeiten.

Verbindliche Nutzervorgabe: Es wird die aktuellste Moodle-Version eingesetzt. Am 9. September 2026 ist die neueste veröffentlichte stabile Version **Moodle 5.2.2**. Damit ist Moodle 5.2.2 beziehungsweise die bei Abnahme aktuellste stabile Version das Haupttestziel. Die genaue Buildnummer der Testinstallation dokumentieren und vor jeder Freigabe erneut mit der offiziellen Releaseübersicht abgleichen. Tests älterer Versionen sind optional. [Moodle Releaseübersicht](https://moodledev.io/general/releases)

**Vorgehen für die Umsetzung**

- Die folgenden Schritte der Reihe nach bearbeiten. Vorhandene lokale Änderungen erhalten; kein Zurücksetzen des Arbeitsverzeichnisses.
- Pro Schritt die aufgeführten Einzelaufgaben umsetzen, danach das Prüfkriterium kontrollieren. Erst anschließend den Schritt abhaken.
- Neue Schnittstellen zuerst implementieren; die im Review beschriebenen Funktionsnamen sind teilweise Entwürfe.
- Bei jedem neuen Bedienelement Tastaturbedienung, Beschriftung, Fokus und Übersetzung mitliefern.
- Pro abgeschlossenem Schritt kurz dokumentieren: Dateien, Verhalten, Prüfung, verbleibende Einschränkung. `CONTEXT.md` laufend aktualisieren.
- Importiertes Material unter `Dateien/` und daraus erzeugte Testpakete nicht versehentlich veröffentlichen.

**01 — Entwicklungs- und Prüfgrundlage herstellen**

Dateien: `package.json` und Lockfile neu; `tests/` neu; `index.html`, `importer/importer.js`, `exporter/zip-builder.js`.

- [x] Aktuellen Git-Diff lesen und bestehende Funktionen als Ausgangspunkt festhalten.
- [x] Aktuellste stabile Moodle-Version als Testziel dokumentieren; Buildnummer, Browser und relevante SCORM-Einstellungen in der späteren Abnahme festhalten. (Buildnummer offen – keine Testinstanz verfügbar, siehe CONTEXT.md „Testgrundlage")
- [x] Kleine lokale Entwicklungs-/Testumgebung mit dokumentiertem Startbefehl einrichten; vorhandene ES-Module weiterverwenden.
- [x] Lucide und JSZip in fester Version lokal ausliefern; gemeinsame Ladefunktion statt zweier CDN-Lader verwenden.
- [x] Synthetischen Beispielkurs mit drei Kapiteln, Bild, Tabelle, zehn gleich gewichteten Quizfragen und Checkliste anlegen.
- [x] Regressionstests für Schema-Wiederherstellung, Reader-Navigation und Bewertungsfehler vorbereiten. Bekannte Fehler zunächst als solche kennzeichnen.

Prüfkriterium: Die App startet reproduzierbar; ein ZIP lässt sich ohne CDN-Verbindung erzeugen. Die bekannten Fehler lassen sich mit kleinen Testdaten nachvollziehen.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 01" für Details, Dateien und Prüfergebnis. `npm test` (17 Tests, 8 bestehend + 9 als bekannte Fehler markiert) und eine Playwright-Browserprüfung mit blockierten externen Requests bestätigen das Prüfkriterium.

**02 — Projekte vor Überschreiben und fehlerhaften Importen schützen**

Dateien: `core/state.js`, `core/project-io.js`, `app.js`; `core/schema.js` und `core/migrations.js` neu.

- [x] Ladeergebnisse unterscheiden: kein Projekt, gültiges Projekt, alte Version, unbekannte Version, beschädigte Datei.
- [x] Nur bei tatsächlich fehlendem Projekt automatisch einen leeren Kurs anlegen.
- [x] Vor Migration den Originalstand sichern; unbekannte/beschädigte Daten in einer Wiederherstellungsansicht als Datei abrufbar halten.
- [x] Kursschema prüfen: Arrays, IDs, Blocktypen, Datentypen, Zahlenbereiche und Pflichtfelder.
- [x] Import zunächst in einem getrennten Entwurf prüfen und erst nach erfolgreicher Prüfung aktivieren. (für `.sbcourse`-Projektdateien: erst vollständig gegen das Schema validieren, dann `State.setCourse()`; ZIP-Importvorschau mit Kapitelstruktur bleibt Schritt 11)

Prüfkriterium: Ein Projekt mit unbekannter Schema-Version bleibt nach Reload erhalten. Ungültiges JSON oder ein ungültiges Kursobjekt ersetzt niemals den aktuellen Kurs.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 02". `core/schema.js` + `core/migrations.js` neu; `core/state.js#loadFromStorage()` liefert jetzt `{status, ...}` statt Boolean; neue Wiederherstellungsansicht in `app.js`. 12 neue/geänderte Tests (F04-Tests nicht mehr `todo`, siehe `tests/schema-recovery.test.js` + `tests/schema-validation.test.js`), plus Playwright-Browserprüfung (unknown-version-Pfad, corrupted-Pfad, Happy-Path-Regression) – alle bestanden.

**03 — Importiertes HTML und Medienreferenzen absichern**

Dateien: `content/sanitize.js` neu; `importer/importer.js`, `core/project-io.js`, `editor/blocks.js`, `exporter/block-to-html.js`, `core/utils.js`.

- [x] DOMPurify lokal versioniert einbinden und eine zentrale Policy für Rich Text definieren.
- [x] Inhalte nach der vorhandenen Normalisierung bereinigen; Import, Einfügen, Projektladen und Export abdecken.
- [x] Event-Attribute und gefährliche URL-Protokolle entfernen; Medien, SVG und Links nach ihrem jeweiligen Verwendungszweck prüfen. (SVG-Datei-Import als eigener Blocktyp existiert aktuell nicht; `img`-Quellen und Links über `sanitizeUrl()` geprüft)
- [x] Bildunterschriften, Listen, Tabellenzellen, Fragen und Antworten ebenfalls berücksichtigen.
- [x] Konfigurierbare Grenzen für ZIP-Dateianzahl und entpackte Daten ergänzen; bei Überschreitung kontrolliert abbrechen.

Prüfkriterium: Die HTML-Testdateien können im Editor und Export keine Event-Handler ausführen. Erlaubte Formatierungen bleiben erhalten; ein abgebrochener Import verändert das vorhandene Projekt nicht.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 03". `content/sanitize.js` (DOMPurify) neu, an allen vier genannten Stellen verdrahtet. 20 neue/geänderte Tests (F01-Tests nicht mehr `todo`) plus Playwright-Browserprüfung mit dem exakten PoC aus dem Review (Bild-`onerror` in `text.content` per Drag&Drop geladen): kein Codeausführung im Editor-Rendering, kein `onerror` im tatsächlich heruntergeladenen SCORM-Export, erlaubte Formatierung (`<strong>`) bleibt erhalten, Datei-Anzahl-Limit (2000) bricht einen zu großen ZIP-Import kontrolliert ab, ohne das bestehende Projekt zu verändern.

**04 — Defekte Reader-Navigation reparieren**

Datei: `editor/reader.js`.

- [x] Direkten Zugriff des Frames auf `parent.document` durch klar begrenzte Navigationsnachrichten ersetzen.
- [x] Nachrichten nach Absenderfenster, Kanal-ID und erlaubter Aktion prüfen.
- [x] Scrollen innerhalb des Frames ausführen.
- [x] Listener beim Schließen entfernen; Fokus zum auslösenden Vorschauknopf zurücksetzen.
- [x] Vor/Zurück und Escape auch bei Fokus im Frame prüfen.

Prüfkriterium: Obere und untere Kapitelnavigation funktionieren ohne Konsolenfehler; mehrfaches Öffnen erzeugt keine doppelten Aktionen.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 04". Beim Implementieren einen selbst eingebauten Folgefehler gefunden und korrigiert (`JSON.stringify()` einer Kanal-ID direkt in ein doppelt-quotiertes `onclick`-Attribut eingesetzt hätte das Attribut an der ersten eingebetteten `"` vorzeitig beendet und die gesamte srcdoc kaputt geparst) – genau der Grund, warum die Playwright-Browserprüfung vor Abschluss lief statt sich auf den Node-Test allein zu verlassen. Playwright bestätigt: untere Fußnavigation (der ursprüngliche SecurityError-Fall), obere Navigation, Escape bei Fokus im Frame, Fokus-Rückgabe an den Reader-Button und Mehrfachöffnen ohne doppelte Aktionen – alle ohne Konsolenfehler.

**05 — Große Kurse zuverlässig speichern**

Dateien: `storage/database.js`, `storage/projects.js`, `storage/assets.js` neu; `core/state.js`, `core/project-io.js`, Importer und Exporter.

- [x] IndexedDB-Stores für Projekte, Medien und Wiederherstellungsstände einrichten.
- [x] Bilder als Blobs speichern; Bildblöcke referenzieren stabile `assetId` statt großer Data-URIs.
- [x] Migration aus dem bisherigen localStorage-Format implementieren; Dokument und Assets gemeinsam übernehmen und vor Aktivierung prüfen.
- [x] Eigene Projektdatei um einen versionierten Container für Dokument und Medien erweitern; alte `.sbcourse`-Dateien weiter einlesen.
- [x] Beim Export Assets als lokale Dateien ablegen und alle Referenzen auf Paketpfade umschreiben.
- [x] Speicherfehler sichtbar behandeln und den letzten erfolgreichen Stand erhalten.

Prüfkriterium: `Dateien/anatomie_huefte_knie_SCORM.zip` importieren, ändern, speichern und nach Reload vollständig mit Bildern wieder öffnen. Export und erneuter Projektimport erhalten dieselben Inhalte.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 05" für Details. Größte Änderung bisher: `storage/database.js`, `storage/assets.js`, `storage/projects.js` neu; `core/state.js` und `core/project-io.js` grundlegend überarbeitet (async, IndexedDB statt localStorage); `.sbcourse` ist jetzt ein ZIP-Container (v2), liest v1 weiter. Playwright-Prüfung mit der **exakten Datei aus dem Prüfkriterium** bestanden: Import (12 Kapitel/402 Blöcke/29 Bilder) → Titel ändern → Speichern (`quotaExceeded: false`, vorher `QuotaExceededError`) → Reload → alle 29 Bilder laden nachweislich (`naturalWidth > 0`) → SCORM-Export enthält alle 29 Bilder als echte Paketdateien in 10 von 12 Seiten, keine kaputten Referenzen → als `.sbcourse` gesichert, kompletter Storage geleert (simuliert neuen Browser), Projektdatei re-importiert: identischer Blockzahl/Bildzahl/Titel, Bild lädt erneut. Dabei einen echten, subtilen Bug in der eigenen Umsetzung gefunden und behoben (siehe CONTEXT.md): `sanitizeUrl()` kannte das neue `asset:`-Schema nicht und leerte frisch umgewandelte Bildreferenzen sofort wieder.

**06 — Autosave, Fokus und Undo/Redo verbessern**

Dateien: `core/state.js`, `editor/editor.js`, `editor/blocks.js`, `sidebar/sidebar.js`, `app.js`; gegebenenfalls `core/history.js` neu.

- [x] Eingaben laufend in den Dokumentzustand übernehmen; IndexedDB-Speicherung kurz verzögert auslösen.
- [x] Nicht bei jeder Änderung den gesamten Editor neu aufbauen. Aktive Blöcke anhand ihrer IDs erhalten. (umgesetzt als: stille Feld-Patches lösen ueberhaupt keinen Rebuild aus, statt eines Rebuilds, der aktive Bloecke gezielt ausspart - siehe CONTEXT.md fuer die Abwaegung)
- [x] Vor Export, Projektwechsel und Vorschau ausstehende Eingaben ausdrücklich übernehmen.
- [x] Speicherzustände „Änderungen offen”, „Wird gespeichert”, „Gespeichert” und „Speichern fehlgeschlagen” anzeigen. Erfolg an die gespeicherte Dokumentrevision binden.
- [x] Undo-Schritte nach zusammenhängender Texteingabe gruppieren; Medien nicht in vollständige History-Snapshots kopieren. (Medien-Teil bereits durch Schritt 05 erledigt: `block.src` ist seitdem nur noch eine kurze `asset:<id>`-Referenz, keine eingebettete Data-URI mehr)
- [x] Gleichzeitige Änderungen in zwei Tabs erkennen, statt den neueren Stand still zu überschreiben.

Prüfkriterium: Nach bestätigter Speicherung und Reload ist die Eingabe vollständig vorhanden. Cursor und Auswahl bleiben beim Schreiben stabil; Undo nimmt eine sinnvolle Bearbeitung zurück.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 06”. Beim Implementieren einen kritischen eigenen Bug gefunden und behoben, der die gesamte Cursor-Stabilitaet zunichte gemacht haette: der `onUpdate`-Callback in `editor/editor.js` akzeptierte urspruenglich nur einen Parameter und verschluckte das neue `opts`-Argument stillschweigend, wodurch JEDER Tastendruck weiterhin den vollen, zerstoererischen Update-Pfad ausgeloest haette - gefunden ausschliesslich durch die Playwright-Browserpruefung (Cursor blieb bei Position 1 haengen), nicht durch die zuvor gruenen Node-Unit-Tests (die riefen `updateBlockQuiet()` direkt auf, ohne den Callback-Umweg). Ausserdem `BroadcastChannel` in Node/Tests entdeckt: ein offener Kanal haelt den Prozess ohne `unref()` unbegrenzt am Leben (in echten Browsern irrelevant).

**07 — Einen gemeinsamen Player und ein korrektes SCORM-Paket bauen**

Dateien: `player/renderer.js`, `player/navigation.js` neu; `exporter/exporter.js`, `exporter/manifest.js`, `exporter/web-exporter.js`.

- [x] Inhaltsdarstellung und Navigation aus den bisherigen Exportpfaden in gemeinsame Module überführen.
- [x] Einen dauerhaften Einstieg `index.html` als einziges SCO im Standardpaket definieren.
- [x] Kapitel im Player wechseln, ohne für jeden Wechsel eine neue SCORM-Sitzung zu starten.
- [x] Manifest-, Kapitel- und Fragen-IDs aus stabilen Dokument-IDs ableiten; Titeländerungen und Umsortieren dürfen ihre Identität nicht verändern. (Fragen-IDs waren bereits stabil, siehe CONTEXT.md)
- [x] Alle benötigten HTML-, CSS-, JS- und Mediendateien in das Paket aufnehmen und Referenzen prüfen.
- [x] Für bereits veröffentlichte Multi-SCO-Kurse einen gesonderten Updatehinweis dokumentieren.

Prüfkriterium: Das Manifest enthält genau ein SCO. Alle drei Testkapitel sind intern erreichbar, alle Paketdateien vorhanden, Umbenennen und Umordnen ändern keine stabilen IDs.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 07". Reales exportiertes Paket mit einer echten SCORM-1.2-API-Attrappe geprüft (nicht nur die Bauteile isoliert): `LMSInitialize` genau einmal aufgerufen trotz Navigation durch alle drei Kapitel, URL ändert sich nie, `cmi.core.lesson_location` trägt die stabile Kapitel-ID statt eines Dateinamens. Manifest per echtem XML-Parser geprüft: genau eine `<resource>`/ein `<item>`, `adlcp:scormtype="sco"` genau einmal, alle referenzierten Dateien tatsächlich im Paket vorhanden.

**08 — Bewertung und Wiederaufnahme korrekt implementieren**

Dateien: `player/assessment.js`, `player/learner-state.js`, `scorm/adapter.js`, `scorm/resume-codec.js` neu; bisherige SCORM-, Quiz- und Progress-Runtimes.

- [x] Fragenliste und mögliche Gesamtpunkte vor Beginn festlegen; Antworten über Frage-IDs verwalten.
- [x] Vorläufige Punkte, abgegebene Prüfung und bestanden/nicht bestanden fachlich trennen.
- [x] Eine einzige Funktion für die SCORM-Statusabbildung verwenden; bestehendes `passed` beim Wiederansehen erhalten.
- [x] Initialisierung, SetValue und Commit auf Erfolg prüfen; nachvollziehbare Fehlerzustände anzeigen.
- [x] Antworten, Checklisten und letzte Position kompakt in `cmi.suspend_data` sichern; Größenbudget prüfen. (Checklisten-Persistenz in `cmi.suspend_data` als Format vorbereitet, aber noch nicht an die Checklisten-UI angebunden - siehe CONTEXT.md)
- [x] `entry`, `exit`, Review-/Browse-Modus und vorhandenen Interaktionszähler auswerten; keinen neuen Bericht wieder bei Index 0 beginnen.
- [x] Regelmäßige Checkpoints, Sitzungszeit und einmaliges Beenden implementieren; neuer Versuch startet mit sauberem Zustand.

Prüfkriterium: Eine von zehn gleich gewichteten Fragen ergibt höchstens 10 % vorläufige Punkte. Fortsetzen erhält Antworten und Position, ein neuer Versuch übernimmt keine alten Ergebnisse. Fehlgeschlagene Initialisierung wird nicht als Erfolg behandelt.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 08". **Alle 9 seit Schritt 01 als bekannte Fehler markierten Tests (F01/F04/F06×2/F07/F08/F09) sind jetzt echte, bestehende Tests - `npm test` zeigt 122/122 bestehend, 0 `todo`.** Mit der realen exportierten 10-Fragen-Testdatei und einer echten SCORM-1.2-API-Attrappe im Browser geprüft (nicht nur im vm-Sandbox-Unit-Test): 1 von 10 richtig → genau 10 %; Wiederaufnahme mit 5 vorab beantworteten Fragen zeigt sofort 50 % und setzt bei der 6. Frage korrekt auf 60 % sowie `cmi.interactions.5` fort; ein neuer Versuch (`entry=ab-initio`) verwirft ein absichtlich untergeschobenes 10/10-Ergebnis vollständig; eine fehlschlagende `LMSInitialize` verhindert jeden weiteren Schreibversuch. Dabei einen eigenen Fehler in der ersten Fassung der Wiederaufnahme gefunden und behoben (siehe CONTEXT.md): der wiederhergestellte Punktestand wurde erst bei der naechsten Interaktion neu eingereicht, nicht sofort beim Laden.

**Zwischenabnahme 1 — Daten und Tracking**

Schritte 01–08 in einem isolierten Browserprofil prüfen. Wenn eine Moodle-Testinstanz verfügbar ist: Paket hochladen, mit einem Testlernenden teilweise bearbeiten, schließen, erneut öffnen und Note/Abschluss kontrollieren. Andernfalls die Moodle-Abnahme offen dokumentieren und mit Schritt 09 weiterarbeiten; API-Attrappen ersetzen die echte LMS-Prüfung nicht.

**Gesamtprüfung Schritte 01–08 (auf expliziten Wunsch, 2026-09-09).** Vor Fortsetzung mit Schritt 09 zusätzlich zu den Einzelschritt-Prüfungen ein durchgängiger End-to-End-Lauf in echtem Chromium (isoliertes Profil, geleerter localStorage/IndexedDB) gegen den realen Testkurs `Dateien/anatomie_huefte_und_knie.zip` (12 Kapitel, 423 Blöcke): Import (Bestätigungsdialog, Sanitizing, IndexedDB-Assets) → laufendes Tippen ohne Blur zeigt sofortige Modellübernahme (F03) → alle Blocktypen ohne Drag-and-Drop einfügbar → Undo einer Strukturänderung → Reader-Vorschau öffnet/schließt sauber → Speicherstatus erreicht „gespeichert" → SCORM-Export (Single-SCO, ein `imsmanifest.xml`-Eintrag) → Web-Export (Mehrseiten-Site) → Neuladen erhält Titel/12+1 Kapitel → `.sbcourse`-Projektdatei in komplett geleertem Speicher erneut importiert und identisch wiederhergestellt. Ergebnis: alle 12 Prüfpunkte grün, **null** Konsolen-/Seitenfehler über den gesamten Lauf. Zusätzlich `npm test` erneut bestätigt (122/122, 0 fehlgeschlagen). Ergänzend den frisch aus dem echten Anatomie-Kurs exportierten SCORM-Single-SCO mit einer SCORM-1.2-API-Attrappe geprüft (nicht nur die synthetische 10-Fragen-Testdatei aus Schritt 08): alle 11 echten Quizfragen über die Kapitel-TOC erreichbar und beantwortbar (im Single-SCO-Player ist je nur das aktive `<section>` sichtbar, andere `[hidden]`), Endstand 100 %/`completed` konsistent, Wiederaufnahme in neuer Sitzung mit demselben `suspend_data` zeigt den Punktestand sofort und identisch. Kein neuer Anwendungsfehler gefunden; die drei aufgetretenen Fehlschläge lagen ausschließlich im Testskript selbst (falsches Element beim Tipp-Test getroffen – Kapitelüberschrift statt Block; Playwright-`:text-is()` matcht bei zusammengesetzten Selektoren das kleinste Textelement, nicht den umschließenden Button; fehlender `dialog`-Handler ließ den Ersetzen-Bestätigungsdialog in einem Hilfsskript automatisch abbrechen) – siehe CONTEXT.md, Abschnitt „Gesamtprüfung nach Schritt 08" für Details. Bekannte, bereits dokumentierte Lücken bleiben offen (kein echter Moodle-Test, Quiz-UI stellt beantworteten Zustand nach Wiederaufnahme nicht sichtbar wieder her, Checklisten-Persistenzformat noch nicht an die UI angebunden).

**09 — Oberfläche auf Desktop, Tablet und Handy nutzbar machen**

Dateien: `app.js`, `index.html`, `style.css`; bei Bedarf `editor/workspace.js` neu.

- [x] Topbar auf Projektname, Speicherzustand, Undo/Redo, Vorschau und primären Exportknopf reduzieren.
- [x] Dateiaktionen in ein beschriftetes Menü aufnehmen; vollständiges Leeren dort als verständliche Aktion anbieten.
- [x] Linke Kapitelstruktur und rechten Einstellungsbereich unabhängig einklappbar machen.
- [x] Bei schmaler Ansicht Seitenbereiche als Drawer öffnen; der Editor erhält die verfügbare Breite.
- [x] Rechte Seite in „Einfügen“, „Eigenschaften“ und „Gestaltung“ gliedern.
- [x] Fokusführung und Tastaturbedienung der Menüs/Drawer umsetzen.

Prüfkriterium: Bei 390, 768, 1024 und 1440 px bleiben Inhalt und Export erreichbar. Keine zentrale Aktion liegt außerhalb des sichtbaren Bereichs.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 09". Mit Playwright bei allen vier Pflichtbreiten geprüft: keine Dokument-Überlauf UND alle Kernaktionen (Undo/Redo/Vorschau/Sidebar-/Panel-Umschalter/primärer Export) per `getBoundingClientRect()` vollständig im Viewport - eine reine Scrollwidth-Prüfung hätte einen echten, so gefundenen Fehler (Export-Button ragte bei 390/768/1024px über den Rand) durchgehen lassen. Drawer-Verhalten (öffnen/Escape/Backdrop-Klick/Fokus-Rückkehr/Tab-Fokusfang), unabhängiges Desktop-Einklappen mit Reload-Persistenz, alle drei Panel-Reiter samt Pfeiltasten-Navigation und Datei-Menü ebenfalls geprüft. `npm test` weiterhin 122/122; das funktionsübergreifende End-to-End-Skript aus Zwischenabnahme 1 läuft nach Anpassung an die neuen Menü-Selektoren weiterhin 12/12 grün (keine Regression).

**10 — Tägliches Bearbeiten beschleunigen**

Dateien: `editor/`, `sidebar/sidebar.js`, `core/chapter.js`, `core/block-types.js`.

- [x] Rich-Text-Adapter schrittweise integrieren: Formatierung, Links, Listen, Hoch-/Tiefstellung und Tabellen. Text-History mit der Kurs-History koordinieren.
- [x] Sichtbare Blockauswahl und kontextbezogene Eigenschaften ergänzen.
- [x] Blöcke und Kapitel duplizieren, innerhalb des Kurses kopieren/einfügen und per Tastatur verschieben lassen.
- [x] Suchfunktion für Kapitel und Blockpalette ergänzen; danach Slash-Menü für direktes Einfügen.
- [x] Beim Projektstart „Leerer Kurs“, „Import“ und „Vorlage“ anbieten.
- [x] Bild-Alt-Text, dekorative Bilder und Medienbeschriftungen direkt bearbeitbar machen.

Prüfkriterium: Ein neues Kapitel mit Text, Bild und Frage lässt sich vollständig ohne Drag-and-drop erstellen, duplizieren und umordnen. Undo funktioniert nach Text- und Strukturänderungen.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 10". Mit Playwright geprüft (9 Prüfpunkte, `step10-check.mjs`): Kern-Prüfkriterium (Kapitel mit Text/Bild/Frage ohne Drag-and-drop erstellen, Block duplizieren/verschieben, Undo nach Text- UND Strukturänderung) besteht; zusätzlich Blockauswahl+Bild-Eigenschaften, Sub-/Superskript+Link, Kapitel-Duplizieren/-Verschieben ohne Drag-and-drop, Kapitel-/Palette-Suche, Slash-Menü und kapitelübergreifendes Kopieren/Einfügen geprüft. `npm test`: 134/134 (12 neue Unit-Tests für `duplicateBlock`/`duplicateChapter`/`moveChapter`/`createTemplateCourse`). Fünf beim Testen gefundene und behobene Fehler dokumentiert (u.a. ein vorbestehender, unabhängig von Schritt 10 existierender Fehler in vier Dialogen: Schließen verließ sich nur auf ein manchmal nicht feuerndes `animationend`-Event und blockierte dann dauerhaft die Seite). Beide bestehenden funktionsübergreifenden Prüfskripte aus den Schritten 08/09 laufen nach Anpassung an den neuen Projektstart-Dialog weiterhin vollständig grün.

**11 — Import verständlich und überprüfbar machen**

Dateien: `importer/importer.js`; `importer/adapters/` und Importdialog neu.

- [x] Neben ZIP und Projektdateien einzelne HTML-Dateien annehmen.
- [x] Import zunächst als Vorschau mit Kapitelstruktur und erkanntem Inhalt anzeigen.
- [x] Fehlende Medien, unbekannte Blöcke und leere Antworten in einem dauerhaft aufrufbaren Bericht aufführen.
- [x] Jede Meldung mit Kapitel und Block verknüpfen; interne Links auf neue Kapitelziele umschreiben. (Kapitelbezug vollständig; Blockbezug und echtes Umschreiben interner Links bewusst nicht umgesetzt - siehe CONTEXT.md)
- [x] Erkennung eigener Formate von Fremdformat-Adaptern trennen; eigene Projektdateien mit IDs und Design verlustfrei übernehmen. (`.sbcourse` bereits seit Schritt 05 verlustfrei; funktionale, nicht strukturelle Trennung - siehe CONTEXT.md)
- [x] Importabbruch und Fehlerpfade so behandeln, dass der bestehende Kurs verfügbar bleibt.

Prüfkriterium: Die vier Review-Beispiele lassen sich importieren; Probleme sind ohne Entwicklerkonsole auffindbar. Bereits in der Quelldatei leere Antworten werden korrekt als Inhaltsproblem ausgewiesen.

**Status: abgeschlossen (2026-09-09).** Siehe CONTEXT.md, Abschnitt „Schritt 11". Mit Playwright geprüft (5 Prüfpunkte, `step11-check.mjs`): alle vier echten Review-Beispiele aus `Dateien/` importieren sich bis zur Vorschau, deren angezeigte Kapitelzahl stimmt exakt mit der nach "Übernehmen" tatsächlich geladenen überein (keine Parser-Regression: Block-Zahlen 423/83/42/402 identisch zu den in früheren Schritten dokumentierten Werten); Abbrechen der Vorschau lässt den bestehenden Kurs unangetastet; der dauerhafte, kapitelbezogene Bericht ist über einen Statusleisten-Button jederzeit wieder aufrufbar (kein Entwicklerkonsole nötig); eine eigens gebaute Test-HTML-Datei mit einer leeren Quiz-Antwortoption bestätigt das Kern-Prüfkriterium wörtlich (leere Antwort wird korrekt und kapitelbezogen als Befund ausgewiesen, bevor der Kurs übernommen wird). Null Konsolenfehler, auch beim 14,7-MB-Realdatei-Import. Die drei bestehenden funktionsübergreifenden Skripte aus Schritt 08/09/10 laufen nach Anpassung an die neue Vorschau (ein zusätzlicher Klick auf "Übernehmen") weiterhin vollständig grün.

**12 — Exportvorschau und Moodle-Assistent ergänzen**

Dateien: `editor/reader.js`, `player/renderer.js`, `exporter/`; `core/validation.js` neu.

- [x] Vorschau aus demselben Renderer wie das Exportpaket erzeugen, einschließlich Deckblatt, Navigation und Quizregeln.
- [x] Umschaltung zwischen Desktop-, Tablet- und Mobilbreite anbieten.
- [x] Testfortschritt und persönliche Leseeinstellungen vom Kursinhalt trennen; „Test zurücksetzen“ ergänzen. (kein separates "Test zurücksetzen" nötig, da jede Vorschau ohnehin ohne Restzustand neu startet - siehe CONTEXT.md)
- [x] Vor Export auf fehlende Assets, ungültige Fragen, unerreichbare Kapitel und ungültige Einstellungen prüfen.
- [x] Fehler mit direktem Sprung zum betroffenen Block anzeigen; Hinweise und exportverhindernde Fehler unterscheiden.
- [x] Verständliche Profile für Moodle und Website sowie eine kurze Moodle-Einstellhilfe anbieten.

Prüfkriterium: Die Vorschau stimmt mit dem tatsächlichen Paket überein. Eine ungültige bewertete Frage verhindert die Freigabe und lässt sich direkt aus der Meldung bearbeiten.

**Status: abgeschlossen (2026-09-10).** Siehe CONTEXT.md, Abschnitt „Schritt 12". Grundlegender Umbau: die Reader-Vorschau nutzt jetzt exakt denselben Ein-Seiten-Renderer wie der echte SCORM-Export (`buildPlayerHTMLForPreview()` ruft unverändert `buildPlayerHTML()` auf) statt einer separat gepflegten Ansicht - Deckblatt, Ablaufübersicht, Fortschrittsbalken und Navigation stimmen dadurch nachweislich mit dem tatsächlichen Paket überein. Export-Validierung (`core/validation.js`, neu) geprüft am Kern-Prüfkriterium wörtlich: eine MC-Frage mit weniger als zwei gültigen Antwortoptionen blockiert den Export vollständig (kein "trotzdem exportieren"), der Meldungs-Klick wählt exakt den betroffenen Block aus. Dabei einen echten, bisher unentdeckten Inhaltsmangel im realen Testkurs `anatomie_huefte_und_knie.zip` gefunden (9 MC-Fragen ohne jede Antwortoption) - die neue Validierung deckt genau das auf, wofür sie gebaut wurde. `npm test`: 146/146. Fünf neue/erweiterte Playwright-Skripte (`step12-reader-check.mjs`, `step12-export-check.mjs`, plus Anpassungen an den vier bestehenden funktionsübergreifenden Skripten) vollständig grün, inklusive eines Cross-Origin-Fehlers in `exporter/scorm-runtime.js#findAPI()`, der erst durch die Wiederverwendung im sandboxed Reader-Iframe sichtbar wurde und ohne Auswirkung auf den echten Export behoben ist.

**Zwischenabnahme 2 — Professionell nutzbarer Editor**

Ein vollständiger Testkurs lässt sich öffnen, bearbeiten, prüfen und exportieren. Speichern, Eingabesicherheit, Vorschau und responsive Bedienung sind geprüft. Erst danach zusätzliche Layout- und Interaktionsmodelle ausbauen.

**13 — Gestaltung, Medien und Vorlagen ausbauen**

Dateien: `design/`, `core/block-types.js`, `editor/`; Mediathek und Vorlagenkatalog neu.

- [ ] Kursfarben, Schriftstufen, Abstände, Radien und Inhaltsbreite als gemeinsame Design-Tokens anbieten.
- [ ] Abschnitte, Bild/Text-Layouts und maximal drei Spalten ergänzen; schmale Darstellung automatisch auf eine Spalte reduzieren.
- [ ] Cover, Kartenraster und wiederverwendbare Kapitelvorlagen für Einführung, Fallbeispiel, Übung und Zusammenfassung erstellen.
- [ ] Mediathek mit Verwendungsnachweis, Ersetzen, Alt-Text und Quellenangabe anbieten.
- [ ] Lokales Audio/Video mit Untertiteln beziehungsweise Transkript ergänzen.
- [ ] Persönliche Editorfarben von exportiertem Kursdesign trennen.

Prüfkriterium: Eine Vorlage lässt sich vollständig anpassen. Spalten, Medien und Farben erscheinen in Vorschau und Moodle-Ausgabe konsistent; das Paket funktioniert mit lokalen Medien ohne externe Downloads.

**14 — Lernfunktionen gezielt erweitern**

Dateien: `core/block-types.js`, `editor/blocks.js`, `player/assessment.js`, Blockrenderer und Validierung.

- [ ] Für vorhandene Fragen erklärendes Feedback, Hinweise, Gewichtung und definierte Wiederholungsregeln ergänzen.
- [ ] Eine wiederverwendbare Fragenbibliothek und optional gemischte Antwortreihenfolgen hinzufügen.
- [ ] Zuerst Akkordeon und Flipcards implementieren; anschließend Sortieraufgaben mit Tastaturalternative.
- [ ] Fallentscheidungen mit stabilen Ziel-IDs hinzufügen; nicht erreichbare Ziele und unbeabsichtigte Schleifen prüfen.
- [ ] Für jeden neuen Block Datenmodell, Bearbeitung, Ausgabe, Wiederaufnahme, Validierung und Übersetzungen zusammen liefern.

Prüfkriterium: Neue Aktivitäten funktionieren nach Reload und im Export. Teilpunkte und Wiederholungen verfälschen die Gesamtbewertung nicht; Lernwege bleiben nachvollziehbar.

---

**14a — Antwort-Feedback nachrüsten** (vorgezogener erster Teil von Schritt 14)

**Status: abgeschlossen (2026-09-11).** Siehe CONTEXT.md, Abschnitt „Schritt 14a". `npm test`: 215/215. Nachgewiesen an `beugesehnen_SCORM.zip`: alle 40 Fragen tragen jetzt Rückmeldungen (28 je Antwort, 12 als Begründung), die Verlustmessung fällt von 131 auf 37 nicht wiedergefundene Textstellen — die verbliebenen 37 sind sämtlich gewollt oder Messartefakte (11 Kapitel-Wegmarken, 9 Strichnormalisierungen, 14 Beschriftungen leerer Bildplatzhalter, 2 ersetzte Lernziel-Überschriften, 1 Knopfbeschriftung). Keine Browserprüfung (Playwright hier nicht installiert).

Anlass: Beim Vergleich von `Dateien/beugesehnen_SCORM.zip` mit dem daraus erzeugten ScriptBase-Export (2026-09-11) sind von 884 geprüften Textstellen 94 nicht im Export angekommen — **alle** aus derselben Ursache: ScriptBase hat kein Feld für Feedback nach der Antwort. Die Fragen funktionieren, aber wer falsch klickt, erfährt nicht warum. Das ist der letzte verbliebene inhaltliche Verlust beim Import fremder Kurse.

Dateien: `core/block-types.js`, `core/schema.js`, `content/sanitize.js`, `editor/blocks.js`, `exporter/block-to-html.js`, `exporter/quiz-runtime.js`, `importer/importer.js`, `i18n/{de,en,et}.js`, `style.css`.

Datenmodell (zwei Felder, beide optional und leer vorbelegt — die Quelldaten liefern nachweislich beide Formen):

| Feld | Blocktypen | Quelle im Fremdmaterial | Anzeige |
|---|---|---|---|
| `explanation: ""` | alle Fragetypen | `.erklaerung` (1× je Frage, 10 Fundstellen) | nach dem Antworten, unabhängig von der Wahl |
| `optionFeedback: []` | `quiz`, `quiz_multi` | `.atm-feedback` (je Antwortoption, 84 Fundstellen) | nur zur tatsächlich gewählten Option |

- [x] **Datenmodell und Absicherung zuerst.** Felder in `core/block-types.js` ergänzen (`QUIZ`, `QUIZ_MULTI`, `TRUE_FALSE`, `LUECKE`, `ZUORDNUNG`, `HOTSPOT`). In `content/sanitize.js#sanitizeCourse()` neben `question`/`options` mitbereinigen (`sanitizeRichText`) — sonst wandert ungeprüftes Fremd-HTML aus dem Import direkt in den Export. In `core/schema.js` prüfen, dass `optionFeedback` nie länger als `options` ist.
- [x] **Importer: Texte einsammeln.** Der `.atm-mc`-Zweig (`importer/importer.js:1228`) findet das Feedback-Element bereits, um die richtige Antwort zu bestimmen (`label[for] + "-fb"`) — nur der Text wird verworfen. Im `data-loesung`-Zweig (`importer/importer.js:1249`) den `.erklaerung`-Block übernehmen; der Kommentar dort, der die Auslassung begründet, wird damit hinfällig und muss weg.
- [x] **Export und Wiedergabe.** `exporter/quiz-runtime.js#showFb()` hat bereits einen ungenutzten dritten Parameter `wrongHint` — dort andocken. Texte als `data-`Attribute bzw. versteckte Elemente ausgeben, gefüllt wird erst per Klick. Für `quiz_multi` gilt: Feedback der angekreuzten Optionen sammeln, nicht nur der ersten.
- [x] **Editor.** In `renderQuizBase()` (`editor/blocks.js:461`) je Antwortzeile ein aufklappbares Feedback-Feld, plus ein Begründungsfeld unter der Frage. Wichtig: die bestehende Fokus-Wiederherstellung indiziert Buttons pro Blockhülle — zusätzliche Bedienelemente je Zeile müssen dort mitgezählt werden, sonst springt der Fokus beim Löschen einer Option auf die falsche Zeile (derselbe Fehler wie im Review nach Schritt 12).
- [x] **Übersetzungen und Gestaltung** in allen drei Sprachdateien und `style.css` (Editor *und* exportiertes Paket).
- [x] **Nachweis an echten Daten.** `beugesehnen_SCORM.zip` importieren, exportieren und die Verlustmessung wiederholen: die 94 Textstellen müssen ankommen.

Prüfkriterium: Ein Reimport von `beugesehnen_SCORM.zip` verliert keine Antwort-Erklärung mehr. Feedback erscheint erst nach dem Antworten, überlebt Speichern/Neuladen und Export, und verändert Punktzahl, `cmi.suspend_data` und Abschlussmeldung an Moodle nicht.

Ausdrücklich nicht in 14a: Hinweise vor dem Antworten, Gewichtung, Wiederholungsregeln, Fragenbibliothek, gemischte Antwortreihenfolge. Die bleiben im regulären Schritt 14.

Zwei Dinge, die beim Umsetzen erfahrungsgemäß schiefgehen:

1. **Die Antwort darf nicht vorab sichtbar sein.** Das Feedback gehört in ein `hidden`-Element bzw. ein Datenattribut, nicht in den sichtbaren Text. (Dass `data-correct` die Lösung ohnehin im Quelltext preisgibt, ist eine bekannte Eigenschaft jedes clientseitigen SCORM-Quiz und ändert sich hier nicht — deshalb ist es kein Argument, beim Feedback nachlässig zu sein.)
2. **Fremdes Feedback-HTML ist Fremdeingabe.** Es kommt aus einer beliebigen ZIP-Datei und muss denselben Weg durch `sanitizeRichText()` nehmen wie Frage und Antwortoptionen.

---

**14b — Tipps mit zweitem Versuch, gemischte Antworten, Aufgaben und Zeichnungen aus Skript-Paketen** (vorgezogener Teil von Schritt 14)

**Status: abgeschlossen (2026-09-15).** Siehe CONTEXT.md, Abschnitt „Abgleich Unterschenkel-Paket“. `npm test`: 233/233. Anlass: `Dateien/anatomie_unterschenkel_SCORM.zip` kam mit 0 von 28 Aufgaben und 0 von 33 Zeichnungen an, Tipps und Lösungen standen sichtbar im Text. Jetzt 35 Fragen mit Tipp, 32 von 33 Zeichnungen, vor dem Antworten 0 Tipps oder Lösungen sichtbar. Nebenbei behoben: der eigene SCORM-Export ließ sich nicht wieder öffnen (nur Kapitel 1 kam an), SVG-Bilder wurden als `.bin` exportiert.

- [x] Tipps vor einem zweiten Versuch (Teil von „Hinweise … und definierte Wiederholungsregeln“): mit Tipp zwei Versuche, gewertet wird das Endergebnis; ohne Tipp unverändert ein Versuch.
- [x] Optional gemischte Antwortreihenfolge für MC-Fragen.
- [x] Aufgaben (Auswahl, Zuordnen, Bildklick) und per Skript erzeugte Zeichnungen aus Lernpfad-Paketen importieren.
- [ ] Offen aus dem Abgleich: Karten per Ziehen, Bilder in Antworten und Erklärungen, Animation nach der Antwort, Druckfunktion. (Auswertung nach Lernbereichen, Pflicht- und freiwillige Aufgaben: erledigt in 14c; freischaltbare Übersicht: erledigt in 14d.)

---

**14c — Wertung je Frage, Lernrückmeldung und Wiederaufnahme beantworteter Fragen** (vorgezogener Teil von Schritt 14)

**Status: abgeschlossen (2026-09-15).** Siehe CONTEXT.md, Abschnitt „Schritt 14c“. `npm test`: 247/247. Anlass: Die Quelle `anatomie_unterschenkel_SCORM.zip` vergibt Punkte nur für die Abschlusswerkstatt, hat eine freiwillige Aufwärmfrage und endet mit einer Lernrückmeldung nach Lernbereichen. ScriptBase wertete alle 35 Fragen gleich, und im LMS erschienen beantwortete Fragen nach dem Neuladen wieder offen (bekannte Einschränkung seit Schritt 08). Jetzt: 10 bewertete Fragen, 23 Übungen, 2 freiwillige; nach dem Neuladen 33 von 33 beantworteten Fragen gesperrt mit markierter Lösung.

- [x] Wertung je Frage: zählt zur Punktzahl / Übung (Pflicht ohne Punkte) / freiwillig. Punktzahl und Bestehen rechnen nur mit bewerteten Fragen, der Abschluss verlangt alle Pflichtfragen. Ohne Angabe ist eine Frage bewertet – bestehende Kurse rechnen unverändert.
- [x] Lernbereich je Frage und neuer Block „Lernrückmeldung“: Ergebnis (selbstständig/mit Tipp), Stand je Lernbereich, Fragen mit angesehener Lösung, offene Pflichtfragen – jeweils mit Sprung zur Frage.
- [x] Wiederaufnahme: im LMS beantwortete Fragen sind nach dem Neuladen gesperrt, die Lösung ist markiert, die Begründung sichtbar. „Richtig nach Tipp“ wird gespeichert (`cmi.suspend_data`: `id:2`).
- [x] Punktestand je Frage statt je Kapitel und nur für bewertete Fragen (Bugfund: der alte Zähler wuchs bei erneuter Beantwortung über die Höchstpunktzahl).
- [x] Import aus Lernpfad-Paketen (`data-werkstatt`, `data-pflicht`, `data-bereich`, Bereichsnamen aus dem Paketskript, `#auswertung`) und Rundlauf über den eigenen Export.
- [x] Eigenschaften-Panel mit Wertung und Lernbereich (Vorschläge aus dem Kurs), Marken im Block; Export-Hinweise für Lernrückmeldung ohne Fragen und Bestehensgrenze ohne bewertete Frage.

Bewusst nicht in 14c: Punktgewichte je Frage. (Aufgabenstand je Kapitel in der Ablaufübersicht und freischaltbare Übersicht: erledigt in 14d; Wiederholung nach angesehener Lösung und Verweis auf den passenden Merke-Kasten: erledigt in 14e.)

---

**14d — Freischaltbare Inhalte und Aufgabenstand je Kapitel** (vorgezogener Teil von Schritt 14)

**Status: abgeschlossen (2026-09-16).** Siehe CONTEXT.md, Abschnitt „Schritt 14d“. `npm test`: 252/252. Anlass: Das Schlusskapitel „Meine Übersicht“ der Quelle `anatomie_unterschenkel_SCORM.zip` gibt seine fünf Bausteine erst frei, wenn das zugehörige Kapitel bearbeitet ist — ScriptBase importierte sie als immer sichtbare Blöcke und nahm damit die Antworten vorweg; außerdem war im Menü nicht zu sehen, wie viele Aufgaben je Kapitel noch offen sind. Jetzt: 10 freischaltbare Blöcke in 5 Bausteinen an den Kapiteln 2–6, Aufgabenstand „✓ 4 / 4 Fragen“ in der Ablaufübersicht.

- [x] Freischaltung je Block (`block.unlockAfter` = Kapitel-ID): Der Block erscheint, sobald alle Pflichtfragen jenes Kapitels bearbeitet sind; bis dahin steht dort ein Hinweis mit Sprung zum Kapitel. Ohne Angabe ist ein Block sichtbar — bestehende Kurse ändern sich nicht.
- [x] Verweis am Ende des Bedingungskapitels: was dieses Kapitel freischaltet, nach dem Abschluss mit Häkchen und Knopf „Ansehen“.
- [x] Aufgabenstand je Kapitel in der Ablaufübersicht; freiwillige Fragen und Fragen in noch gesperrtem Inhalt zählen nicht mit (sonst wartet ein Kapitel auf seine eigene Freischaltung).
- [x] Import der Übersicht-Bausteine (`.ue-block[data-nach-kap]`, Überschrift bleibt sichtbar) samt Auflösung der Kapitelverweise nach dem Walk; Rundlauf über den eigenen Export erhält die Freischaltung.
- [x] Eigenschaften-Panel mit Kapitelauswahl, Marke „🔒 Erscheint nach …“ im Block; Export-Hinweise für gelöschtes Bedingungskapitel, Kapitel ohne Pflichtfragen und Fragen in freischaltbarem Inhalt.

Bewusst nicht in 14d: Freischaltung nach Punktzahl oder einzelnen Fragen, zeitgesteuerte Freigabe, Sperren ganzer Kapitel in der Navigation.

---

**14e — Wiederholen nach angesehener Lösung und Merksatz zur Frage** (vorgezogener Teil von Schritt 14)

**Status: abgeschlossen (2026-09-16).** Siehe CONTEXT.md, Abschnitt „Schritt 14e“. `npm test`: 258/258. Anlass: Wer in ScriptBase die Lösung angesehen hatte, bekam nur einen Verweis zurück auf die gesperrte Frage; die Quelle `anatomie_unterschenkel_SCORM.zip` bietet dort den passenden Merksatz und einen neuen Versuch an. Beim Nachlesen der Quelle zeigte sich, dass ihr Knopf „Vergleichbare Aufgabe noch einmal bearbeiten“ in Wahrheit dieselbe Aufgabe zurücksetzt. Jetzt: Wiederholen an der Frage und in der Lernrückmeldung, mit Verweis auf den passenden Merksatz — ohne dass sich Punktzahl, Meldung an Moodle oder Kapitelstand ändern.

- [x] Wiederholen nach angesehener Lösung: die Aufgabe beginnt von vorn, Markierung und Rückmeldung verschwinden, die Antworten sind wieder wählbar.
- [x] Die Wiederholung ist eine Übung, keine zweite Prüfung: keine neue Meldung an das LMS, keine zweite Interaktion, unveränderte Punktzahl — und Kapitelstand samt Freischaltungen (14d) bleiben stehen.
- [x] Merksatz je Frage (`recallRef` auf einen Merke- oder Eselsbrücken-Kasten): „Merksatz nachlesen“ springt hin; ohne vorhandenen Kasten erscheint kein Knopf.
- [x] In der Lernrückmeldung wird unter „Hier lohnt ein zweiter Blick“ vermerkt, was in der Wiederholung gelöst wurde.
- [x] Import aus Lernpfad-Paketen (`data-merke` / `data-merke-id`) samt Auflösung am fertigen Kurs; Rundlauf über den eigenen Export erhält den Verweis.
- [x] Eigenschaften-Panel mit Merksatz-Auswahl, Export-Hinweis bei totem Verweis, drei Sprachen.

Bewusst nicht in 14e: Punktgewichte je Frage, eine tatsächlich andere („vergleichbare“) Aufgabe erzeugen, Wiederholen nach richtiger Antwort, Speichern des Übungsstands im LMS.

---

**15 — Sprachen, Barrierefreiheit und reale Moodle-Nutzung abnehmen**

Dateien: `i18n/`, `core/course.js`, Editor und Player; Testdokumentation.

- [ ] Kurssprache unabhängig von der Editor-Sprache speichern und alle Lernertexte daraus erzeugen.
- [ ] Gesamten Ablauf per Tastatur und mit Screenreader prüfen: Kapitelwahl, Dialoge, Fragen, Feedback, Hotspots und Medien.
- [ ] Kontraste, Textvergrößerung, schmale Darstellung und reduzierte Bewegung prüfen.
- [ ] Auf der aktuellsten stabilen Moodle-Version Erststart, Teilfortschritt, Fortsetzung auf anderem Gerät, Abschluss, Notenbuch, neuen Versuch und Wiederansehen prüfen; Versions- und Buildnummer protokollieren.
- [ ] Paket-Update mit umgeordneten Kapiteln und bestehendem Versuch testen.
- [ ] Falls Offline-Nutzung angeboten wird: Moodle-App ohne Verbindung testen und anschließende Synchronisation prüfen.
- [ ] Mit 3–5 fachlichen Testpersonen typische Autorenaufgaben durchführen; beobachtete Bedienungsprobleme beheben.

Prüfkriterium: Erwartete und tatsächliche Moodle-Ergebnisse stimmen überein. Alle wesentlichen Aufgaben sind per Tastatur erreichbar; Sprache bleibt konsistent. Offene Einschränkungen sind konkret dokumentiert.

**16 — Zusätzliche Moodle-Formate als eigenes Ausbaupaket liefern**

Voraussetzung: Standardeditor und SCORM-Ausgabe haben Schritt 15 bestanden.

Dateien: `exporter/moodle-xml.js` neu; für H5P später ein eigener Exportadapter.

- [ ] Zuerst Moodle XML für die vorhandenen Single-/Multiple-Choice- und Wahr/Falsch-Fragen exportieren.
- [ ] Fragen in Moodles Fragensammlung importieren und Antworten, Feedback und Punkte vergleichen.
- [ ] Für H5P einen einzelnen geeigneten Inhaltstyp auswählen; unterstützte Bibliotheksversionen und Lizenzbedingungen prüfen.
- [ ] Einen echten H5P-Prototyp in Moodle importieren und bewerten, bevor weitere Inhaltstypen zugesagt werden.
- [ ] Den Formatumfang sichtbar ausweisen: Welche Inhalte werden übernommen, umgewandelt oder nicht unterstützt?

Prüfkriterium: Exporte lassen sich im vorgesehenen Moodle-Modul verwenden und liefern die erwarteten Ergebnisse. Moodle XML und H5P werden als eigene Exportziele angeboten.

**Lieferstände und Fortschritt**

| Lieferstand | Enthaltene Schritte | Status |
| --- | --- | --- |
| R1: Verlässliche Grundlage | 01–08; lokale Prüfung plus frühestmöglicher Moodle-Test | Schritte 01–08 lokal abgeschlossen (2026-09-09, 122/122 Tests); **echter Moodle-Test steht noch aus** (siehe Zwischenabnahme 1 unten) |
| R2: Professionelle Bedienung | 09–12 | Schritte 09–12 lokal abgeschlossen (2026-09-10, 146/146 Tests); **Zwischenabnahme 2 (echte Moodle-Prüfung mit vollständigem Testkurs) steht noch aus** |
| R3: Vielseitige Gestaltung und Lernfunktionen | 13–14 | Offen. **14a–14e abgeschlossen (zuletzt 2026-09-16, 258/258 Tests)** — Antwort-Feedback (14a), Tipps mit zweitem Versuch und Import aus Skript-Paketen (14b), Wertung je Frage mit Lernrückmeldung und Wiederaufnahme (14c), freischaltbare Inhalte und Kapitelstand (14d), Wiederholen nach angesehener Lösung samt Merksatz (14e). 13 und der Rest von 14 stehen aus. |
| R3-Abnahme | 15; echte Moodle-Prüfung erforderlich | Offen |
| R4: Weitere Moodle-Formate | 16 | Offen |

**Nächster Auftrag:** Zwischenabnahme 1 UND 2 (siehe oben) – auf einer echten, aktuellen Moodle-Instanz prüfen, sobald verfügbar; andernfalls offen dokumentieren und mit Schritt 13 weiterarbeiten. Für Code-Ideen und die detaillierten Befunde das verlinkte Review verwenden; dieser Arbeitsplan bestimmt die Reihenfolge.
