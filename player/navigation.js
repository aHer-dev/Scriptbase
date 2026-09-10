/**
 * player/navigation.js – gemeinsame Kapitel-Navigation (Schritt 07)
 * =====================================================================
 * Reine Funktionen, kein DOM. Wird vom SCORM-/Web-Export UND von den
 * jeweiligen Player-Laufzeitskripten genutzt, damit "welches Kapitel kommt
 * als Naechstes" nur an einer Stelle definiert ist.
 *
 * WICHTIG (Bugfund F05-Umfeld): Identitaet ueber chapter.id, NIE ueber die
 * Listenposition - Umbenennen/Umsortieren darf bestehende Referenzen
 * (Lesezeichen, Bewertungen) nicht veraendern.
 *
 * Abhängigkeiten: keine
 */

/**
 * @param {object} course
 * @returns {Array<{id: string, title: string, index: number}>}
 */
export function buildNavList(course) {
  return (course.chapters || []).map((ch, index) => ({ id: ch.id, title: ch.title || "", index }));
}

/**
 * @param {Array<{id: string}>} navList
 * @param {string|null} chapterId
 * @returns {number} 0, falls chapterId unbekannt/null (sicherer Standard-Einstieg)
 */
export function findIndexById(navList, chapterId) {
  if (!chapterId) return 0;
  const idx = navList.findIndex(item => item.id === chapterId);
  return idx === -1 ? 0 : idx;
}

/**
 * @param {Array<{id: string}>} navList
 * @param {number} currentIndex
 * @returns {{prevId: string|null, nextId: string|null}}
 */
export function getAdjacentIds(navList, currentIndex) {
  return {
    prevId: currentIndex > 0 ? navList[currentIndex - 1].id : null,
    nextId: currentIndex < navList.length - 1 ? navList[currentIndex + 1].id : null,
  };
}
