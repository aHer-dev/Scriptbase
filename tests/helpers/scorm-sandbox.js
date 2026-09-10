/**
 * tests/helpers/scorm-sandbox.js – SCORM-1.2-API-Attrappe + vm-Sandbox
 * ========================================================================
 * exporter/scorm-runtime.js liefert KEIN Modul, sondern einen JS-String, der
 * erst im exportierten Kurs im Browser ausgefuehrt wird (siehe Datei-Kommentar
 * dort). Um das reale Laufzeitverhalten trotzdem ohne Browser zu pruefen,
 * wird der String hier in einer minimalen node:vm-Sandbox ausgefuehrt, die
 * `window`/`document`/`location`/`sessionStorage` sowie eine kontrollierte
 * SCORM-1.2-API-Attrappe bereitstellt.
 *
 * Das ist bewusst kein Ersatz fuer eine echte Moodle-Pruefung, sondern ein
 * reproduzierbarer Regressionstest fuer die in AGENT_UMSETZUNGSAUFTRAG.md
 * beschriebenen Fehlerfaelle (F06/F07/F08).
 */

import vm from "node:vm";

/**
 * Erstellt eine SCORM-1.2-API-Attrappe, die alle Aufrufe protokolliert.
 * @param {{initReturns?: string}} opts - initReturns: Rueckgabewert von LMSInitialize ("true"/"false")
 */
export function makeMockAPI({ initReturns = "true" } = {}) {
  const data = {};
  const calls = [];
  return {
    data,
    calls,
    LMSInitialize:   () => { calls.push(["LMSInitialize"]); return initReturns; },
    LMSSetValue:     (k, v) => { calls.push(["LMSSetValue", k, v]); data[k] = v; return "true"; },
    LMSGetValue:     (k) => { calls.push(["LMSGetValue", k]); return data[k] ?? ""; },
    LMSCommit:       () => { calls.push(["LMSCommit"]); return "true"; },
    LMSFinish:       () => { calls.push(["LMSFinish"]); return "true"; },
    LMSGetLastError: () => "0",
  };
}

/**
 * Fuehrt den Runtime-String in einer Sandbox aus und simuliert das "load"-Event
 * sofort (ruft init() synchron auf), wie es ein echter Seitenaufruf ausloesen wuerde.
 *
 * setInterval/setTimeout sind bewusst FAKE (kein echtes Timing): sie merken
 * sich nur die Callbacks, damit Tests sie ueber triggerInterval()/
 * triggerTimeout() deterministisch selbst ausloesen koennen, statt echte
 * Millisekunden abzuwarten.
 *
 * @param {string} runtimeCode - Rueckgabewert von buildScormRuntime()
 * @param {object} api - SCORM-API-Attrappe (z.B. aus makeMockAPI())
 * @param {{metaIndex?: string}} [opts]
 * @returns {{window: object, finish: () => void, triggerInterval: () => void,
 *            triggerTimeout: () => void}}
 *   window.SB.track(...) fuer Interaktionen; finish() simuliert
 *   "unload"/"pagehide" (Sitzungsende); triggerInterval() loest den
 *   Checkpoint-Intervall-Callback einmal aus; triggerTimeout() den
 *   minimumTime-Timer.
 */
export function runScormRuntime(runtimeCode, api, opts = {}) {
  const unloadHandlers = [];
  const sessionStore = new Map();
  let intervalFn = null;
  let timeoutFn = null;

  const sandbox = {
    console,
    setTimeout:    (fn) => { timeoutFn = fn; return 1; },
    clearTimeout:  () => {},
    setInterval:   (fn) => { intervalFn = fn; return 1; },
    clearInterval: () => {},
    location: { pathname: "/pages/01_intro.html" },
    sessionStorage: {
      getItem:    k => (sessionStore.has(k) ? sessionStore.get(k) : null),
      setItem:    (k, v) => sessionStore.set(k, String(v)),
      removeItem: k => sessionStore.delete(k),
    },
    document: {
      getElementById: id => id === "cf-meta"
        ? { getAttribute: attr => (attr === "data-index" ? (opts.metaIndex ?? "1") : null) }
        : null,
    },
  };
  sandbox.window = sandbox;
  sandbox.window.parent = sandbox.window;
  sandbox.window.API = api;
  sandbox.window.addEventListener = (type, fn) => {
    if (type === "load") fn();
    else if (type === "unload" || type === "pagehide") unloadHandlers.push(fn);
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(runtimeCode, ctx, { filename: "scorm-runtime.js" });

  return {
    window: sandbox.window,
    finish: () => unloadHandlers.forEach(fn => fn()),
    triggerInterval: () => intervalFn && intervalFn(),
    triggerTimeout:  () => timeoutFn && timeoutFn(),
  };
}
