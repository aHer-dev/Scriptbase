/**
 * exporter/manifest.js – imsmanifest.xml Generator
 * ==================================================
 * Generiert die imsmanifest.xml für SCORM 1.2 oder 2004.
 *
 * Schritt 07 (Bugfund F05): das Standardpaket hat genau EIN SCO
 * (`index.html`, der permanente Player - siehe player/player-runtime.js).
 * Kapitel sind Abschnitte INNERHALB dieser einen Seite, keine eigenen
 * SCOs mehr - vorher bekam jedes Kapitel ein eigenes <item>/<resource>,
 * obwohl die interne Navigation nur die nächste HTML-Datei nachlud, ohne
 * Moodle mitzuteilen, welches SCO gerade aktiv ist.
 *
 * Stabile IDs: die Manifest-ID leitet sich aus course.id ab (nicht aus dem
 * - änderbaren - Kurstitel), damit ein Umbenennen die Identität des Pakets
 * gegenüber einer bereits veröffentlichten Moodle-Aktivität nicht verändert.
 *
 * Welche Variante erzeugt wird, steht in config.js (SCORM.version) und
 * laesst sich pro Kurs ueber course.scorm.version ueberschreiben.
 *
 * Abhängigkeiten: config.js, core/utils.js, scorm/moodle-compat.js
 */

import { APP, SCORM as SCORM_CONFIG } from "../config.js";
import { escapeXML } from "../core/utils.js";
import { getAPIVersion } from "../scorm/moodle-compat.js";

const ENTRY_HREF = "index.html";

/**
 * Baut den XML-String für imsmanifest.xml.
 *
 * @param {object} course
 * @param {string[]} files - alle Paketdateien (paketrelative Pfade,
 *   OHNE ENTRY_HREF selbst - die wird immer automatisch ergänzt), die als
 *   <file>-Abhängigkeiten der einen Resource gelistet werden müssen, damit
 *   Moodle nichts vermisst (shared/*, assets/*, ...).
 * @returns {string}
 */
export function buildManifest(course, files) {
  // Bugfund: exporter/exporter.js#runExport() ruft dies mit Object.keys(files)
  // auf, NACHDEM files["index.html"] bereits gesetzt wurde - ohne dieses
  // Filtern erschiene ENTRY_HREF unten doppelt in den <file>-Referenzen.
  // Hier statt beim Aufrufer behoben, damit der Vertrag ("files OHNE
  // ENTRY_HREF selbst") unabhaengig vom jeweiligen Aufrufer eingehalten wird.
  files = (files || []).filter(f => f !== ENTRY_HREF);
  const version = course?.scorm?.version ?? getAPIVersion();
  // Stabil ueber course.id statt course.title - ein Umbenennen darf die
  // Identitaet des Pakets gegenueber einer bestehenden Moodle-Aktivitaet
  // nicht veraendern.
  const manifestId = `manifest_${course?.id || "course"}`;

  if (version === "1.2") {
    return buildManifest12(course, files, manifestId);
  }
  return buildManifest2004(course, files, manifestId);
}

// ── SCORM 1.2 ──────────────────────────────────────────────────────

function buildManifest12(course, files, manifestId) {
  // passingScore aus config.js wird zur Bestehensgrenze im LMS
  const mastery = masteryScore(course);
  const masteryTag = mastery === null
    ? ""
    : `\n          <adlcp:masteryscore>${mastery}</adlcp:masteryscore>`;

  const fileTags = [ENTRY_HREF, ...files].map(f => `\n      <file href="${escapeXML(f)}"/>`).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${manifestId}" version="1.0"
          xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd
                              http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd
                              http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${escapeXML(course.title || APP.name)}</title>
      <item identifier="ITEM-1" identifierref="RES-1">
        <title>${escapeXML(course.title || APP.name)}</title>${masteryTag}
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormtype="sco" href="${ENTRY_HREF}">${fileTags}
    </resource>
  </resources>
</manifest>`;
}

// ── SCORM 2004 ─────────────────────────────────────────────────────

function buildManifest2004(course, files, manifestId) {
  const mastery = masteryScore(course);

  // In 2004 steckt die Bestehensgrenze in der Sequencing-Regel,
  // nicht mehr in einem eigenen Element wie bei 1.2.
  const sequencing = mastery === null ? "" : `
          <imsss:sequencing>
            <imsss:objectives>
              <imsss:primaryObjective satisfiedByMeasure="true">
                <imsss:minNormalizedMeasure>${(mastery / 100).toFixed(4)}</imsss:minNormalizedMeasure>
              </imsss:primaryObjective>
            </imsss:objectives>
          </imsss:sequencing>`;

  const fileTags = [ENTRY_HREF, ...files].map(f => `\n      <file href="${escapeXML(f)}"/>`).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${manifestId}" version="1.0"
          xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
          xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
          xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
          xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd
                              http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd
                              http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd
                              http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd
                              http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 4th Edition</schemaversion>
  </metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${escapeXML(course.title || APP.name)}</title>
      <item identifier="ITEM-1" identifierref="RES-1">
        <title>${escapeXML(course.title || APP.name)}</title>${sequencing}
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormType="sco" href="${ENTRY_HREF}">${fileTags}
    </resource>
  </resources>
</manifest>`;
}

/**
 * Bestehensgrenze in Prozent – aus config.js, überschreibbar per course.scorm.
 * @returns {number|null}
 */
function masteryScore(course) {
  const raw = course?.scorm?.passingScore ?? SCORM_CONFIG.passingScore;
  if (typeof raw !== "number" || isNaN(raw)) return null;
  return Math.max(0, Math.min(100, Math.round(raw)));
}
