/**
 * ui/tabs.js – Generische ARIA-Tableiste
 * =========================================
 * Rendert eine Tab-Leiste + zugehörige Panels nach dem WAI-ARIA
 * "Tabs Pattern": role=tablist/tab/tabpanel, Pfeiltasten wechseln den
 * aktiven Reiter, nur der aktive Tab liegt im Tab-Ring (roving tabindex).
 * Alle Panels werden sofort gerendert (nicht erst beim ersten Sichtbarwerden) -
 * ihre Inhalte abonnieren State.subscribe() und müssen daher unabhängig vom
 * aktiven Reiter aktuell bleiben.
 *
 * Abhängigkeiten: keine
 */

/**
 * @param {HTMLElement} container - wird komplett befüllt
 * @param {{id:string, label:string, icon?:string, render:(panelEl:HTMLElement)=>void}[]} sections
 * @param {{storageKey?:string}} [opts] - wenn gesetzt, wird der aktive Tab dort gemerkt
 */
export function initTabs(container, sections, { storageKey } = {}) {
  const saved = storageKey ? localStorage.getItem(storageKey) : null;
  let active = sections.some(s => s.id === saved) ? saved : sections[0].id;

  const tablist = document.createElement("div");
  tablist.className = "panel-tablist";
  tablist.setAttribute("role", "tablist");

  const panels = document.createElement("div");
  panels.className = "panel-tabpanels";

  const tabEls = {};
  const panelEls = {};
  const ids = sections.map(s => s.id);

  function focusAndActivate(id) {
    setActive(id);
    tabEls[id].focus();
  }

  sections.forEach(({ id, label, icon }) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "panel-tab";
    tab.id = `tab-${id}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `tabpanel-${id}`);
    tab.innerHTML = icon
      ? `<i data-lucide="${icon}" class="lucide-icon"></i><span>${label}</span>`
      : `<span>${label}</span>`;
    tab.addEventListener("click", () => setActive(id));
    tab.addEventListener("keydown", e => {
      const i = ids.indexOf(id);
      if (e.key === "ArrowRight") { e.preventDefault(); focusAndActivate(ids[(i + 1) % ids.length]); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); focusAndActivate(ids[(i - 1 + ids.length) % ids.length]); }
      else if (e.key === "Home") { e.preventDefault(); focusAndActivate(ids[0]); }
      else if (e.key === "End") { e.preventDefault(); focusAndActivate(ids[ids.length - 1]); }
    });
    tablist.appendChild(tab);
    tabEls[id] = tab;

    const panel = document.createElement("div");
    panel.className = "panel-tabpanel";
    panel.id = `tabpanel-${id}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `tab-${id}`);
    panels.appendChild(panel);
    panelEls[id] = panel;
  });

  container.appendChild(tablist);
  container.appendChild(panels);

  function setActive(id) {
    active = id;
    sections.forEach(s => {
      const isActive = s.id === id;
      tabEls[s.id].setAttribute("aria-selected", String(isActive));
      tabEls[s.id].tabIndex = isActive ? 0 : -1;
      panelEls[s.id].hidden = !isActive;
    });
    if (storageKey) localStorage.setItem(storageKey, id);
  }

  sections.forEach(({ id, render }) => render(panelEls[id]));
  setActive(active);
  window.lucide?.createIcons({ nodes: [tablist] });
}
