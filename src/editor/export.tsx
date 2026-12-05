/**
 * Export: TikZ snippet, snippet + preamble, standalone .tex, and SVG/PNG from
 * Anchor's own renderer. (PDF / exact SVG need real TeX; see SPEC §9.5.)
 */
import { renderToStaticMarkup } from "react-dom/server";
import type { ParsedDoc } from "@/core/document";
import { preambleLines, standaloneDocument } from "@/core/codegen/libraries";
import { NodeView, PathView } from "./canvas/render";

/** The picture plus any \tikzset statements that precede it. */
export function snippet(doc: ParsedDoc): string {
  const src = doc.source;
  const pic = doc.diagram.picture;
  if (pic.form === "bare") return `\\begin{tikzpicture}\n${src.trim()}\n\\end{tikzpicture}\n`;
  const pre = doc.diagram.styles
    .filter((s) => (s.src.where === "tikzset" || s.src.where === "tikzstyle") && s.src.stmt.to <= pic.range.from)
    .map((s) => s.src.stmt);
  const uniq = [...new Map(pre.map((r) => [r.from, r])).values()].sort((a, b) => a.from - b.from);
  return [...uniq.map((r) => src.slice(r.from, r.to)), src.slice(pic.range.from, pic.range.to)].join("\n") + "\n";
}

export function withPreamble(doc: ParsedDoc): string {
  return `${preambleLines(doc.diagram, doc.source).join("\n")}\n\n${snippet(doc)}`;
}

export function standalone(doc: ParsedDoc): string {
  return standaloneDocument(doc.diagram, doc.source, snippet(doc));
}

export function download(name: string, data: BlobPart, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fileBase(name: string): string {
  return name.trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").toLowerCase() || "diagram";
}

/** Collects KaTeX CSS from the page, optionally inlining fonts as data URIs. */
async function katexCss(inlineFonts: boolean): Promise<string> {
  let css = "";
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = Array.from(sheet.cssRules);
      if (!rules.some((r) => r.cssText.includes(".katex"))) continue;
      css += rules
        .filter((r) => r.cssText.includes("katex") || r.cssText.includes("KaTeX"))
        .map((r) => r.cssText)
        .join("\n");
    } catch {
      /* cross-origin sheet */
    }
  }
  css = css.replace(/url\((['"]?)(\/[^)'"]+)\1\)/g, (_, q: string, p: string) => `url(${q}${location.origin}${p}${q})`);
  if (!inlineFonts) return css;
  const urls = [...new Set([...css.matchAll(/url\((['"]?)([^)'"]+\.woff2)\1\)/g)].map((m) => m[2]))];
  const map = new Map<string, string>();
  await Promise.all(
    urls.map(async (u) => {
      try {
        const buf = await (await fetch(u)).arrayBuffer();
        let bin = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        map.set(u, `data:font/woff2;base64,${btoa(bin)}`);
      } catch {
        /* skip */
      }
    }),
  );
  // Keep only the woff2 source so the CSS stays self-contained.
  return css.replace(/src:[^;]*;/g, (decl) => {
    const m = /url\((['"]?)([^)'"]+\.woff2)\1\)/.exec(decl);
    return m && map.has(m[2]) ? `src: url(${map.get(m[2])}) format("woff2");` : decl;
  });
}

export async function toSvg(doc: ParsedDoc, opts: { inlineFonts?: boolean; padding?: number } = {}): Promise<{ svg: string; width: number; height: number }> {
  const pad = opts.padding ?? 6;
  const b = doc.scene.bbox;
  const x = b.minX - pad;
  const y = -b.maxY - pad;
  const w = b.maxX - b.minX + 2 * pad;
  const h = b.maxY - b.minY + 2 * pad;
  const body = renderToStaticMarkup(
    <g>
      {doc.scene.items.map((it) => (it.kind === "node" ? <NodeView key={it.id} n={it} /> : <PathView key={it.id} p={it} />))}
    </g>,
  );
  const css = await katexCss(!!opts.inlineFonts);
  const style = `.anchor-label .katex{font-size:1em}.anchor-label{font-family:KaTeX_Main,serif;line-height:normal}${css}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${x} ${y} ${w} ${h}" width="${w}pt" height="${h}pt"><style>${style.replace(/<\/style/gi, "")}</style>${body.replace(/<div /g, '<div xmlns="http://www.w3.org/1999/xhtml" ')}</svg>`;
  return { svg, width: w, height: h };
}

export async function toPng(doc: ParsedDoc, scale = 4): Promise<Blob> {
  const { svg, width, height } = await toSvg(doc, { inlineFonts: true });
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("SVG render failed"));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale * (96 / 72));
  canvas.height = Math.ceil(height * scale * (96 / 72));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))), "image/png"));
}
