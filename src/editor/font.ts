/**
 * Splits a node's `font=` value into a LaTeX size command and the rest
 * (family/series), so size and style can be edited independently:
 * `font=\small\sffamily` → size `\small`, rest `\sffamily`.
 */
import type { ParsedDoc } from "@/core/document";
import type { Id, IRNode } from "@/core/ir";
import { setOption } from "@/core/ops/edit";

/** LaTeX sizes, smallest to largest, with their point sizes at 10pt. "" = normal. */
export const FONT_SIZES: { cmd: string; label: string; pt: number }[] = [
  { cmd: String.raw`\tiny`, label: "tiny", pt: 5 },
  { cmd: String.raw`\scriptsize`, label: "script", pt: 7 },
  { cmd: String.raw`\footnotesize`, label: "footnote", pt: 8 },
  { cmd: String.raw`\small`, label: "small", pt: 9 },
  { cmd: "", label: "normal", pt: 10 },
  { cmd: String.raw`\large`, label: "large", pt: 12 },
  { cmd: String.raw`\Large`, label: "Large", pt: 14.4 },
  { cmd: String.raw`\LARGE`, label: "LARGE", pt: 17.28 },
  { cmd: String.raw`\huge`, label: "huge", pt: 20.74 },
  { cmd: String.raw`\Huge`, label: "Huge", pt: 24.88 },
];

export const FONT_STYLES: { value: string; label: string }[] = [
  { value: "", label: "regular" },
  { value: String.raw`\bfseries`, label: "bold" },
  { value: String.raw`\itshape`, label: "italic" },
  { value: String.raw`\sffamily`, label: "sans" },
  { value: String.raw`\sffamily\bfseries`, label: "sans bold" },
  { value: String.raw`\ttfamily`, label: "mono" },
];

const SIZE_RE = /\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![a-zA-Z])/;

export function splitFont(v: string | undefined): { size: string; rest: string } {
  const s = (v ?? "").trim().replace(/^\{(.*)\}$/, "$1");
  const m = SIZE_RE.exec(s);
  const size = m && m[1] !== "normalsize" ? m[0] : "";
  return { size, rest: (m ? s.replace(m[0], "") : s).trim() };
}

export function joinFont(size: string, rest: string): string | null {
  const v = size + rest;
  return v ? v : null;
}

/** Index in FONT_SIZES nearest to a rendered point size. */
export function sizeIndex(pt: number): number {
  let best = 4;
  FONT_SIZES.forEach((f, i) => {
    if (Math.abs(f.pt - pt) < Math.abs(FONT_SIZES[best].pt - pt)) best = i;
  });
  return best;
}

function ownFont(n: IRNode): string | undefined {
  return n.options.find((o) => o.key === "font")?.value;
}

/** Sets the node's text size, keeping any family/series in its own `font=`. */
export function setFontSize(doc: ParsedDoc, n: IRNode, cmd: string) {
  return setOption(doc, n.id as Id, "font", joinFont(cmd, splitFont(ownFont(n)).rest));
}

export function setFontStyle(doc: ParsedDoc, n: IRNode, rest: string) {
  const own = splitFont(ownFont(n));
  return setOption(doc, n.id as Id, "font", joinFont(own.size, rest));
}

/** One step larger/smaller than the size the node currently renders at. */
export function stepFontSize(doc: ParsedDoc, n: IRNode, delta: 1 | -1) {
  const pt = doc.scene.nodes.get(n.id)?.style.fontSize ?? 10;
  const i = Math.min(FONT_SIZES.length - 1, Math.max(0, sizeIndex(pt) + delta));
  return setFontSize(doc, n, FONT_SIZES[i].cmd);
}
