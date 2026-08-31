/**
 * exporter/manifest.js – imsmanifest.xml Generator
 * ==================================================
 * Generiert die imsmanifest.xml für SCORM 1.2 oder 2004.
 *
 * Beide Varianten sind funktional. Welche erzeugt wird, steht in
 * config.js (SCORM.version) und laesst sich pro Kurs ueber
 * course.scorm.version ueberschreiben.
 *
 * Abhängigkeiten: config.js, core/utils.js, scorm/moodle-compat.js
 */

import { APP, SCORM as SCORM_CONFIG } from "../config.js";
import { escapeXML, slugify } from "../core/utils.js";
import { getAPIVersion } from "../scorm/moodle-compat.js";

/**
 * Baut den XML-String für imsmanifest.xml.
 *
 * @param {object} course
 * @param {Array<{id: string, title: string, href: string}>} pages
 * @returns {string}
 */
export function buildManifest(course, pages) {
  // course.scorm.version darf config.js ueberstimmen
  const version = course?.scorm?.version ?? getAPIVersion();
  const manifestId = `manifest_${slugify(course.title || "kurs")}`;

  if (version === "1.2") {
    return buildManifest12(course, pages, manifestId);
  }
  return buildManifest2004(course, pages, manifestId);
}

// ── SCORM 1.2 ──────────────────────────────────────────────────────

function buildManifest12(course, pages, manifestId) {
  // passingScore aus config.js wird zur Bestehensgrenze im LMS
  const mastery = masteryScore(course);
  const masteryTag = mastery === null
    ? ""
    : `\n          <adlcp:masteryscore>${mastery}</adlcp:masteryscore>`;

  const items = pages.map((p, i) => `
        <item identifier="ITEM-${i + 1}" identifierref="RES-${i + 1}">
          <title>${escapeXML(p.title)}</title>${masteryTag}
        </item>`).join("");

  const resources = pages.map((p, i) => `
    <resource identifier="RES-${i + 1}" type="webcontent" adlcp:scormtype="sco" href="${escapeXML(p.href)}">
      <file href="${escapeXML(p.href)}"/>
      <file href="shared/style.css"/>
      <file href="shared/scorm.js"/>
      <file href="shared/quiz.js"/>
      <file href="shared/progress.js"/>
    </resource>`).join("");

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
      <title>${escapeXML(course.title || APP.name)}</title>${items}
    </organization>
  </organizations>
  <resources>${resources}
  </resources>
</manifest>`;
}

// ── SCORM 2004 ─────────────────────────────────────────────────────

function buildManifest2004(course, pages, manifestId) {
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

  const items = pages.map((p, i) => `
        <item identifier="ITEM-${i + 1}" identifierref="RES-${i + 1}">
          <title>${escapeXML(p.title)}</title>${sequencing}
        </item>`).join("");

  const resources = pages.map((p, i) => `
    <resource identifier="RES-${i + 1}" type="webcontent" adlcp:scormType="sco" href="${escapeXML(p.href)}">
      <file href="${escapeXML(p.href)}"/>
      <file href="shared/style.css"/>
      <file href="shared/scorm.js"/>
      <file href="shared/quiz.js"/>
      <file href="shared/progress.js"/>
    </resource>`).join("");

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
      <title>${escapeXML(course.title || APP.name)}</title>${items}
    </organization>
  </organizations>
  <resources>${resources}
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
