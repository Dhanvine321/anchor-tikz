import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc, type ParsedDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { applyStyle } from "@/core/ops/edit";

const doc = (s: string) => buildDoc(s, approxMeasurer);
const pic = (style: string, node: string) => String.raw`\begin{tikzpicture}[block/.style={${style}}]
  \node (a) at (0,0) {A};
  \node${node} (b) {B};
\end{tikzpicture}`;
const apply = (d: ParsedDoc) => applyEdits(d.source, applyStyle(d, d.diagram.names.get("b")!, "block"));
const look = (d: ParsedDoc) => {
  const sn = d.scene.nodes.get(d.diagram.names.get("b")!)!;
  const { draw, fill, shape, minWidth, minHeight, shiftX, shiftY, labels, roundedCorners } = sn.style as unknown as Record<string, unknown>;
  return { center: sn.center, hw: sn.hw, hh: sn.hh, draw, fill, shape, minWidth, minHeight, shiftX, shiftY, labels, roundedCorners };
};

describe("applying a style drops what it already says", () => {
  it("[draw, below=2cm of a] + block{draw} → [below=2cm of a, block]", () => {
    const d = doc(pic("draw, rounded corners", "[draw, below=2cm of a]"));
    const out = apply(d);
    expect(out).toContain(String.raw`\node[below=2cm of a, block] (b) {B};`);
    expect(look(doc(out))).toEqual(look(doc(applyEdits(d.source, [{ from: d.source.indexOf("below=2cm of a]") + "below=2cm of a".length, to: d.source.indexOf("below=2cm of a]") + "below=2cm of a".length, insert: ", block" }]))));
  });

  it("keeps an entry with a different value (the user's colour wins until the style overrides it)", () => {
    const out = apply(doc(pic("draw, fill=blue!10", "[draw=red, fill=blue!10, below=2cm of a]")));
    expect(out).toContain(String.raw`\node[draw=red, below=2cm of a, block] (b) {B};`);
  });

  it("matches values regardless of spacing", () => {
    const out = apply(doc(pic("minimum width=2cm", "[minimum width = 2cm, below=2cm of a]")));
    expect(out).toContain(String.raw`\node[below=2cm of a, block] (b) {B};`);
  });

  it("keeps options that add up when repeated", () => {
    const out = apply(doc(pic("draw, yshift=1mm, label=above:x", "[yshift=1mm, label=above:x, below=2cm of a]")));
    expect(out).toContain(String.raw`\node[yshift=1mm, label=above:x, below=2cm of a, block] (b) {B};`);
  });

  it("never moves the placement into the style", () => {
    const out = apply(doc(pic("draw, below=2cm of a", "[draw, below=2cm of a]")));
    expect(out).toContain(String.raw`\node[below=2cm of a, block] (b) {B};`);
  });

  it("the picture looks the same as plain appending", () => {
    const d = doc(pic("draw, rounded corners, minimum width=2cm", "[draw, minimum width=2cm, fill=red, below=2cm of a]"));
    const deduped = doc(apply(d));
    const appended = doc(d.source.replace("below=2cm of a]", "below=2cm of a, block]"));
    expect(deduped.source).toContain(String.raw`\node[fill=red, below=2cm of a, block] (b) {B};`);
    expect(look(deduped)).toEqual(look(appended));
  });

  it("does nothing extra when the style is already applied", () => {
    const d = doc(pic("draw", "[draw, block, below=2cm of a]"));
    expect(applyStyle(d, d.diagram.names.get("b")!, "block")).toEqual([]);
  });

  it("a node with no options just gets the style", () => {
    const d = doc(String.raw`\begin{tikzpicture}[block/.style={draw}]
  \node (b) at (0,0) {B};
\end{tikzpicture}`);
    expect(applyEdits(d.source, applyStyle(d, d.diagram.names.get("b")!, "block"))).toContain(String.raw`\node[block] (b) at (0,0) {B};`);
  });
});
