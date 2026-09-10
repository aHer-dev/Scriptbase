**Umsetzungsauftrag für den nächsten Agenten: ScriptBase**

Lies zuerst `ARBEITSPLAN.md`, anschließend `APP_REVIEW_UND_AENDERUNGSPLAN.md` und den aktuellen Code. Ziel ist ein professionell bedienbarer, vielseitig gestaltbarer SCORM-Editor mit Moodle-Kompatibilität. Der Arbeitsplan enthält die aktuelle Ausführungsreihenfolge mit Einzelaufgaben und Prüfkriterien; der Review liefert Befunde und Code-Ideen. Die Schrittnummern im Arbeitsplan sind eigenständig und entsprechen nicht unmittelbar den Paketnummern A01–A16 des Reviews.

Zum Zeitpunkt des Reviews sind Produktfunktionen noch nicht geändert worden. Im Arbeitsverzeichnis lagen bereits Änderungen an `config.js`, `core/course.js`, `design/renderer.js`, `design/themes.js`, `exporter/block-to-html.js`, den drei Übersetzungen, `importer/importer.js` und `style.css`. Vor Arbeitsbeginn `git status`/`git diff` lesen und diesen Stand erhalten. `Dateien/` enthält bewusst nicht versioniertes Lehrmaterial; keine daraus erzeugten Inhalte, ZIPs oder Screenshots versehentlich veröffentlichen.

Für die konkrete Reihenfolge gilt `ARBEITSPLAN.md`:

1. Mit Schritt 01 beginnen: reproduzierbare Prüfungen und lokale, versionierte Abhängigkeiten. Danach Schritt 02: Projekte vor Überschreiben schützen.
2. Schritte 03–08 abschließen: Eingabesicherheit, Reader-Reparatur, IndexedDB/Assets, Autosave/History, gemeinsamer Player, Bewertung und Wiederaufnahme. Kein bloßes `input → State.update()` einbauen, solange das den ganzen Editor neu rendert.
3. Schritte 09–12 liefern: responsive Oberfläche, effizientes Bearbeiten, Importassistent und tatsächliche Exportvorschau.
4. Schritte 13–15 liefern und abnehmen: Layouts, Medien, Vorlagen, Lernfunktionen, Sprachen, Barrierefreiheit und echte Moodle-Prüfung.
5. Schritt 16 als eigenes Ausbaupaket bearbeiten: Moodle XML und anschließend ein gezielter H5P-Prototyp.

Bestehende Vanilla-JS-Module erhalten. Eine kleine Build-/Testumgebung ist zulässig; Backend oder Framework-Wechsel sind für diese Reparaturen nicht erforderlich.

Die Codeblöcke im Review sind Entwürfe. Nicht vorhandene Funktionen wie `dispatch`, `repository.flush`, `renderCourse` und `previewAdapter` sind vorgeschlagene Schnittstellen und müssen zuerst entworfen/implementiert werden. Übernimm die Beispiele nicht als vermeintlich lauffähigen Patch.

Moodle-Standard bleibt SCORM 1.2. SCORM 2004 ist kein pauschales Upgrade für Moodle. Der Nutzer setzt die aktuellste Moodle-Version ein: verbindliches Testziel ist die neueste stabile Version, am 9. September 2026 Moodle 5.2.2. Vor Freigabe erneut prüfen und die tatsächliche Buildnummer protokollieren; ältere Versionen nur optional testen. Ein-SCO-Umstellung kann bestehende Moodle-Versuche betreffen: keine schon veröffentlichte Aktivität ungeprüft damit überschreiben. H5P und Moodle XML sind spätere eigenständige Exportwege.

Reproduktionspunkte aus dem Review:

- App lokal per `python3 -m http.server 8765 --bind 127.0.0.1` starten; `http://127.0.0.1:8765` in einem isolierten Browserprofil verwenden.
- Großes `Dateien/anatomie_huefte_knie_SCORM.zip`: 12 Kapitel / 402 Blöcke, bisher `QuotaExceededError` beim Speichern.
- `Dateien/anatomie_huefte_und_knie.zip`: 12 Kapitel / 423 Blöcke, neun bereits in der Quelle leere Quizblöcke. Nicht als neue Importregression deklarieren.
- Reader unten „Weiter“: Frame-Sicherheitsfehler; oben „Weiter“: Kapitelwechsel und anschließend Fehler beim Scrollzugriff.
- In ein Textfeld schreiben und vor `blur` State/Storage lesen: Eingabe noch nicht übernommen.
- Isoliert inkompatible Schema-Version speichern, App neu laden: bisher Ersetzung durch „Mein erster Kurs“.
- Runtime mit `on_quiz_pass`/80 testen: erste richtige Antwort liefert 100 %; nach Track ist Status `completed` statt dauerhaft eindeutigem `passed`.
- Wiederaufnahme mit `cmi.interactions._count = 5`: bisher neuer Eintrag ab Index 0. `LMSInitialize = "false"`: bisher trotzdem Schreibversuche.
- 1024-px-Ansicht: Exportknopf endet ungefähr bei x=1178; 390-px-Ansicht: Editorbreite 48 px.

Ergänze sinnvolle Regressionstests für diese Fehler, keine Tests, die nur den neuen Code nacherzählen. Führe pro Änderung die relevanten Tests aus. Für Moodle Notenbuch, Abschluss, Wiederaufnahme und neue Versuche mit echten Testlernenden prüfen, sobald eine Testinstanz verfügbar ist. Bis dahin präzise unterscheiden zwischen Unit-/Browsertest und tatsächlicher Moodle-Abnahme.

Jeder abgeschlossene Umsetzungsschritt liefert: konkrete Änderung, betroffene Dateien, Prüfergebnis, verbleibende Einschränkungen und aktualisierten Projektkontext. Keine neuen Funktionen als fertig oder Moodle-kompatibel markieren, bevor die dazugehörigen Abnahmefälle erfüllt sind.
