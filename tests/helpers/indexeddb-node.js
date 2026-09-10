/**
 * tests/helpers/indexeddb-node.js – IndexedDB unter Node (via fake-indexeddb)
 * ===============================================================================
 * storage/database.js braucht globalThis.indexedDB. fake-indexeddb ist eine
 * reine JS-Implementierung ohne native Abhaengigkeiten - Testabhaengigkeit,
 * wird nie an die App ausgeliefert (siehe package.json/vendor/).
 *
 * Muss vor jedem dynamischen Import von core/state.js oder storage/*.js
 * geladen sein (Modul-Seiteneffekt: setzt globalThis.indexedDB).
 */
import "fake-indexeddb/auto";
export { resetForTests as resetIndexedDB } from "../../storage/database.js";
