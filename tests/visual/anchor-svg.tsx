/**
 * Renders a case with Anchor's real canvas components (NodeView/PathView from
 * src/editor/canvas/render.tsx) into a standalone SVG covering the case's
 * bbox, with node text blanked. Text sizes come from the deterministic
 * approxMeasurer, so glyph regions are reported as masks to exclude.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { NodeView, PathView } from "@/editor/canvas/render";

export const CM = 28.45274;

export type BBox = [number, number, number, number];

export interface MaskRect {
  /** In pt, picture coordinates (y up). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function readBBox(source: string): BBox {
  const m = /^% bbox: (\S+) (\S+) (\S+) (\S+)/m.exec(source);
  if (!m) throw new Error("case is missing its % bbox header");
  return m.slice(1).map(Number) as BBox;
}

/** Margin around measured text boxes: covers approx-vs-real glyph width differences. */
const TEXT_MARGIN = 2.5;

export function anchorSvg(source: string): { svg: string; masks: MaskRect[]; diagnostics: string[] } {
  const [x0, y0, x1, y1] = readBBox(source);
  const doc = buildDoc(source, approxMeasurer);
  const masks: MaskRect[] = [];
  for (const n of doc.scene.nodes.values()) {
    if (!n.text.trim() || n.shape === "coordinate") continue;
    const hw = n.textBox.width / 2 + TEXT_MARGIN;
    const hh = (n.textBox.height + n.textBox.depth) / 2 + TEXT_MARGIN;
    masks.push({ x0: n.center.x - hw, y0: n.center.y - hh, x1: n.center.x + hw, y1: n.center.y + hh });
  }
  const body = renderToStaticMarkup(
    <g>
      {doc.scene.items.map((it) => (it.kind === "node" ? <NodeView key={it.id} n={{ ...it, text: "" }} /> : <PathView key={it.id} p={it} />))}
    </g>,
  );
  const vb = `${x0 * CM} ${-y1 * CM} ${(x1 - x0) * CM} ${(y1 - y0) * CM}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;
  const diagnostics = doc.diagram.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
  return { svg, masks, diagnostics };
}
