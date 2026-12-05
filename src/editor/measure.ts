/**
 * Browser TextMeasurer: renders a label with KaTeX into an off-screen box at
 * 1px = 1pt and reads width/height/depth relative to the baseline. KaTeX's
 * fonts are Computer Modern–derived, so sizes track real TeX closely.
 */
import type { TextMeasurer, TextMetrics } from "@/core/layout/scene";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { labelHtml } from "./label";

const cache = new Map<string, TextMetrics>();
let host: HTMLDivElement | null = null;

function getHost(): HTMLDivElement {
  if (host) return host;
  host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.className = "anchor-measure";
  Object.assign(host.style, {
    position: "absolute",
    left: "-10000px",
    top: "0",
    visibility: "hidden",
    whiteSpace: "nowrap",
    lineHeight: "normal",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(host);
  return host;
}

export const katexMeasurer: TextMeasurer = {
  measure(text, style) {
    if (typeof document === "undefined") return approxMeasurer.measure(text, style);
    const key = `${text}|${style.fontSize}|${style.bold}|${style.italic}|${style.family}|${style.textWidth ?? ""}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const h = getHost();
    h.style.fontSize = `${style.fontSize}px`;
    h.style.width = style.textWidth ? `${style.textWidth}px` : "auto";
    h.style.whiteSpace = style.textWidth ? "normal" : "nowrap";
    // A zero-size inline-block sits on the baseline, giving us the baseline's y.
    h.innerHTML = `<span class="al-wrap" style="display:inline-block">${labelHtml(text, style)}</span><span style="display:inline-block;width:0;height:0;vertical-align:baseline"></span>`;
    const wrap = h.firstElementChild as HTMLElement;
    const marker = h.lastElementChild as HTMLElement;
    const r = wrap.getBoundingClientRect();
    const baseline = marker.getBoundingClientRect().top;
    // KaTeX struts give exact glyph height/depth; use the content's box.
    const content = wrap.querySelectorAll(".katex-html");
    let top = r.top;
    let bottom = r.bottom;
    if (content.length === 1) {
      const cr = (content[0] as HTMLElement).getBoundingClientRect();
      top = cr.top;
      bottom = cr.bottom;
    }
    const lines = text.split(/\\\\/).length;
    const m: TextMetrics =
      lines > 1
        ? { width: r.width, height: Math.max(0, r.height - 0.3 * style.fontSize), depth: 0.3 * style.fontSize }
        : { width: r.width, height: Math.max(0, baseline - top), depth: Math.max(0, bottom - baseline) };
    if (cache.size > 5000) cache.clear();
    cache.set(key, m);
    return m;
  },
};

export function clearMeasureCache() {
  cache.clear();
}
