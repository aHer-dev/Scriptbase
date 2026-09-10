/**
 * config.js – ZENTRALE WAHRHEIT
 * ==============================
 * Alle Konfigurations-Werte an einem Ort.
 *
 * Moodle-Update? → Nur diese Datei + scorm/moodle-compat.js anfassen.
 * Farben und Schriften? → design/themes.js, nicht hier.
 *
 * Abhängigkeiten: KEINE – diese Datei darf nichts importieren
 */

export const APP = {
  name: 'ScriptBase',
  version: '0.1.0',
  schemaVersion: 1,                // bei Breaking Changes hochzählen + Migration schreiben
  storageKey: 'scriptbase:current',
  autosave: true,
};

export const SCORM = {
  version: '1.2',                  // '1.2' oder '2004'

  // Wann gilt ein Kapitel als abgeschlossen?
  //   'on_page_load'  sobald die Seite geöffnet wird
  //   'on_quiz_pass'  sobald passingScore erreicht ist
  //   'on_time'       sobald minimumTime verstrichen ist
  completionTrigger: 'on_page_load',

  minimumTime: null,               // null oder Sekunden (nur bei 'on_time')
  passingScore: null,              // null oder 0-100; gesetzt → bestanden/nicht bestanden
  bookmarking: true,               // Lerner an der zuletzt besuchten Seite fortsetzen
  scoreTracking: true,             // Punktestand an das LMS melden
};

// Grenzen fuer den ZIP-Import (Schritt 03). Schuetzen vor sehr grossen oder
// sehr vielen Dateien (versehentlich oder als "Zip Bomb"), nicht vor
// gezielten Angriffen auf JSZip selbst - das bleibt Aufgabe der Bibliothek.
export const IMPORT_LIMITS = {
  maxFiles: 2000,                        // Eintraege insgesamt in der ZIP
  maxUncompressedBytes: 200 * 1024 * 1024, // 200 MB entpackt, ueber alle Kapitel/Assets
};

export const MOODLE = {
  version: '4.x',                  // Ziel-Moodle-Version
  scormPlugin: 'mod_scorm',        // Moodle SCORM Plugin-Name
};

// Farben, Schriften und Box-Töne stehen NICHT hier, sondern pro Theme
// in design/themes.js (die --cf-* Variablen). Hier nur, welches Theme
// ein neuer Kurs bekommt.
export const DESIGN = {
  defaultTheme: 'anatomie',        // muss in design/themes.js existieren
};
