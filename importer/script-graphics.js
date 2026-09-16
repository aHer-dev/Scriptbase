/**
 * importer/script-graphics.js – Zeichnungen, die erst ein Skript erzeugt
 * ==========================================================================
 * Manche Pakete liefern Abbildungen weder als Datei noch als Inline-SVG,
 * sondern als leeren Platzhalter (<div data-schema="bein" data-param="…">),
 * den ein mitgeliefertes Skript beim Laden mit SVG füllt. Der Importer liest
 * nur das statische HTML - ohne diesen Schritt kam keine einzige solche
 * Zeichnung im Kurs an (Fund: anatomie_unterschenkel_SCORM.zip, 33 von 33).
 *
 * Ablauf: Platzhalter markieren (data-sb-gfx), die Seite samt ihrer Skripte
 * abgeschottet laufen lassen, das entstandene SVG je Markierung einsammeln.
 * Der Importer macht daraus normale Bilder bzw. Bildklick-Fragen.
 *
 * Sicherheit: die Skripte stammen aus einer beliebigen ZIP-Datei. Sie laufen
 * in einem iframe mit sandbox="allow-scripts" OHNE allow-same-origin (opake
 * Herkunft: kein Zugriff auf IndexedDB, Speicher oder das Editor-Dokument)
 * und unter einer CSP ohne Netzwerkzugriff. Zurück kommt nur Markup, das der
 * Importer vor der Verwendung bereinigt (importer.js#scrubSvg).
 */

export const GFX_ATTR = "data-sb-gfx";

const TIMEOUT_MS = 5000;
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:";

// Bewusst eng: nur Attribute, die ausdrücklich eine Grafik ankündigen. Ein
// beliebiges leeres Element mit data-* (Zähler, Rückmeldefelder) soll weder
// eine Render-Runde auslösen noch eine Fehlermeldung "nicht gerendert".
const PLACEHOLDER_ATTR = /^data-(schema|diagramm?|chart|grafik|graphic|svg|zeichnung|abbildung)$/i;

let runner = runInSandboxFrame;

/** Tests ersetzen den iframe (den jsdom nicht ausführt) durch eine eigene Umgebung. */
export function setGraphicsRunner(fn) {
  runner = fn || runInSandboxFrame;
}

/**
 * @param {string} html
 * @param {(src: string) => Promise<string|null>} loadScript liefert den Inhalt einer Skriptdatei aus dem Paket
 * @returns {Promise<{html: string, graphics: Object<string,string>, failed: boolean}>}
 *   html ist nur markiert, wenn tatsächlich Zeichnungen entstanden sind -
 *   Pakete ohne solche Platzhalter laufen byte-genau unverändert weiter.
 */
export async function renderScriptedGraphics(html, loadScript) {
  const unchanged = { html, graphics: {}, failed: false };
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (!doc.body || !doc.querySelector("script")) return unchanged;

  const placeholders = [...doc.body.querySelectorAll("*")].filter(el =>
    el.children.length === 0 && !el.textContent.trim() &&
    [...el.attributes].some(a => PLACEHOLDER_ATTR.test(a.name)));
  if (placeholders.length === 0) return unchanged;

  placeholders.forEach((el, i) => el.setAttribute(GFX_ATTR, String(i)));
  showAllSteps(doc);
  const markedHtml = "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;

  const channel = "sbgfx" + Math.random().toString(36).slice(2);
  let raw = null;
  try {
    raw = await runner(await buildRenderDocument(markedHtml, loadScript, channel), channel, TIMEOUT_MS);
  } catch (err) {
    console.warn("Importer: Zeichnungen konnten nicht gerendert werden.", err);
  }

  const graphics = {};
  if (raw && typeof raw === "object") {
    for (const [key, markup] of Object.entries(raw)) {
      if (/^\d+$/.test(key) && typeof markup === "string" && /^\s*<svg[\s>]/i.test(markup)) graphics[key] = markup;
    }
  }
  if (Object.keys(graphics).length === 0) return { ...unchanged, failed: true };
  return { html: markedHtml, graphics, failed: false };
}

/**
 * Schrittfolgen ("Nächster Abschnitt ▸") decken eine Zeichnung Stück für
 * Stück auf. Der Kurs hat dafür keinen Knopf und zeigt die Schrittliste
 * vollständig - die Zeichnung soll deshalb im passenden Endzustand ankommen.
 */
function showAllSteps(doc) {
  doc.querySelectorAll(".schrittfolge").forEach(box => {
    const steps = box.querySelectorAll(".schrittliste li").length;
    const el = box.querySelector("[data-param]");
    if (!steps || !el) return;
    try {
      const param = JSON.parse(el.getAttribute("data-param") || "{}");
      if (param && typeof param === "object" && "schritt" in param) {
        param.schritt = steps;
        el.setAttribute("data-param", JSON.stringify(param));
      }
    } catch { /* unlesbar: Zeichnung bleibt im Ausgangszustand */ }
  });
}

async function buildRenderDocument(markedHtml, loadScript, channel) {
  const doc = new DOMParser().parseFromString(markedHtml, "text/html");
  for (const script of [...doc.querySelectorAll("script")]) {
    const src = script.getAttribute("src");
    if (!src) continue;
    const code = await Promise.resolve(loadScript(src)).catch(() => null);
    if (typeof code !== "string") { script.remove(); continue; }
    script.removeAttribute("src");
    // Der Serialisierer escaped Skriptinhalt nicht - ein "</script" darin
    // beendete sonst das umschliessende Element vorzeitig.
    script.textContent = code.replace(/<\/script/gi, "<\\/script");
  }
  doc.querySelectorAll("link, iframe, object, embed").forEach(el => el.remove());

  const meta = doc.createElement("meta");
  meta.setAttribute("http-equiv", "Content-Security-Policy");
  meta.setAttribute("content", CSP);
  doc.head.insertBefore(meta, doc.head.firstChild);

  const collector = doc.createElement("script");
  collector.textContent = `(function () {
  function collect() {
    var out = {}, els = document.querySelectorAll("[${GFX_ATTR}]"), i, svg;
    for (i = 0; i < els.length; i++) {
      svg = els[i].querySelector("svg");
      if (svg) out[els[i].getAttribute("${GFX_ATTR}")] = svg.outerHTML;
    }
    parent.postMessage({ channel: ${JSON.stringify(channel)}, graphics: out }, "*");
  }
  window.addEventListener("load", function () { setTimeout(collect, 50); });
})();`;
  doc.body.appendChild(collector);
  return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
}

function runInSandboxFrame(srcdoc, channel, timeoutMs) {
  return new Promise(resolve => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // Nicht display:none - manche Zeichenskripte fragen Maße ab. Nur ausserhalb
    // des sichtbaren Bereichs.
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1024px;height:768px;border:0;";

    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      frame.remove();
      resolve(result);
    };
    // Die opake "null"-Herkunft allein beweist nichts (siehe editor/reader.js):
    // Absenderfenster UND Kanal muessen passen.
    const onMessage = e => {
      if (e.source !== frame.contentWindow) return;
      if (!e.data || e.data.channel !== channel) return;
      finish(e.data.graphics);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    window.addEventListener("message", onMessage);
    frame.srcdoc = srcdoc;
    document.body.appendChild(frame);
  });
}
