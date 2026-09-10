/**
 * core/migrations.js – Schema-Migrationen
 * ===========================================
 * Jeder gespeicherte Kurs traegt eine schemaVersion (config.js#APP.schemaVersion).
 * Fuer jede Version, aus der noch migriert werden kann, steht hier eine
 * Funktion, die das Dokument auf die naechsthoehere Version hebt. migrate()
 * wendet sie nacheinander an, bis die aktuelle Version erreicht ist.
 *
 * Aktuell existiert nur Version 1 (die aktuelle) - der Migrationspfad ist
 * bewusst schon vorbereitet, damit ein kuenftiger Breaking Change nicht
 * wieder ad-hoc geloest werden muss (siehe CONTEXT.md, Architekturprinzip 7).
 *
 * Abhängigkeiten: config.js
 */

import { APP } from "../config.js";

/**
 * migrations[v] hebt ein Dokument von Version v auf v+1 und gibt das neue
 * Dokument zurueck (nicht in-place mutieren - der Aufrufer sichert vorher
 * das Original).
 *
 * Beispiel fuer die naechste Breaking Change:
 *   1: (course) => ({ ...course, schemaVersion: 2, language: course.language ?? 'de' }),
 */
const migrations = {};

export const OLDEST_SUPPORTED_VERSION = 1;

/**
 * Prueft, ob eine schemaVersion ueberhaupt migrierbar sein kann (bekannt und
 * nicht neuer als die App). Sagt nichts darueber aus, ob das Dokument selbst
 * gueltig ist - das prueft core/schema.js.
 * @param {*} version
 * @returns {boolean}
 */
export function isKnownVersion(version) {
  return typeof version === "number" && Number.isFinite(version)
    && version >= OLDEST_SUPPORTED_VERSION && version <= APP.schemaVersion;
}

/**
 * Hebt ein Kursdokument schrittweise auf die aktuelle Schema-Version.
 *
 * @param {object} course
 * @param {number} fromVersion
 * @returns {{course: object, migratedFrom: number|null}} migratedFrom ist
 *          null, wenn keine Migration noetig war (bereits aktuelle Version).
 * @throws {Error} wenn fromVersion nicht migrierbar ist (isKnownVersion() === false)
 *                 oder eine Zwischenstufe keine Migrationsfunktion hat.
 */
export function migrate(course, fromVersion) {
  if (!isKnownVersion(fromVersion)) {
    throw new Error(`Schema-Version ${fromVersion} ist nicht migrierbar (App: ${APP.schemaVersion}).`);
  }

  let migrated = course;
  let v = fromVersion;
  while (v < APP.schemaVersion) {
    const step = migrations[v];
    if (!step) throw new Error(`Keine Migration von Schema-Version ${v} nach ${v + 1} vorhanden.`);
    migrated = step(migrated);
    v++;
  }

  return { course: migrated, migratedFrom: fromVersion === APP.schemaVersion ? null : fromVersion };
}
