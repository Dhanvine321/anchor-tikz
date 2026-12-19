import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc, type ParsedDoc, type TextEdit } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { attachNode } from "@/core/ops/link";
import { moveNode, suggestReanchor } from "@/core/ops/move";

const CM = 28.45274;
const doc = (s: string) => buildDoc(s, approxMeasurer);
const id = (d: ParsedDoc, name: string) => d.diagram.names.get(name)!;
const center = (d: ParsedDoc, name: string) => d.scene.nodes.get(id(d, name))!.center;
const ok = (r: TextEdit[] | { error: string }): TextEdit[] => {
  if (!Array.isArray(r)) throw new Error(r.error);
  return r;
};
/** Drags `name` so its centre lands at `to` (what the canvas does on a drag). */
const dragTo = (d: ParsedDoc, name: string, to: { x: number; y: number }) => doc(applyEdits(d.source, moveNode(d, id(d, name), to, { snap: true })));

const AB = String.raw`\begin{tikzpicture}[box/.style={draw, minimum width=1cm, minimum height=1cm}]
  \node[box] (a) at (0,0) {A};
  \node[box] (b) at (4,0) {B};
  \node[box, below=2cm of a] (c) {C};
\end{tikzpicture}`;

describe("re-anchor suggestion", () => {
  it("dragging C under B offers B (the tester's case)", () => {
    const d = dragTo(doc(AB), "c", { x: 4 * CM, y: center(doc(AB), "c").y });
    expect(d.source).toMatch(/below right=[^\]]* of a\] \(c\)/); // still relative to a
    expect(suggestReanchor(d, id(d, "c"))).toEqual({ target: id(d, "b"), direction: "below" });
  });

  it("Yes writes a minimal patch, below=… of b, and C stays where it is", () => {
    const d = dragTo(doc(AB), "c", { x: 4 * CM, y: center(doc(AB), "c").y });
    const before = center(d, "c");
    const edits = ok(attachNode(d, id(d, "c"), { kind: "node", id: id(d, "b"), label: "B", at: center(d, "b") }));
    const out = applyEdits(d.source, edits);
    expect(out).toContain(String.raw`\node[box, below=2cm of b] (c) {C};`);
    // only the placement entry changed
    expect(out.replace("below=2cm of b", "X")).toBe(d.source.replace(/below right=[^\]]* of a/, "X"));
    const d2 = doc(out);
    expect(center(d2, "c").x).toBeCloseTo(before.x, 0);
    expect(center(d2, "c").y).toBeCloseTo(before.y, 0);
  });

  it("not offered while the node is still nearest its own reference", () => {
    const d = doc(AB);
    expect(suggestReanchor(d, id(d, "c"))).toBeNull();
  });

  it("not offered when it isn't lined up with anything", () => {
    const d = dragTo(doc(AB), "c", { x: 2.7 * CM, y: -2.5 * CM });
    expect(suggestReanchor(d, id(d, "c"))).toBeNull();
  });

  it("offers the nearest of several lined-up nodes", () => {
    const src = String.raw`\begin{tikzpicture}[box/.style={draw, minimum width=1cm, minimum height=1cm}]
  \node[box] (a) at (0,0) {A};
  \node[box] (far) at (4,4) {Far};
  \node[box] (near) at (4,1) {Near};
  \node[box, below=2cm of a] (c) {C};
\end{tikzpicture}`;
    const d = dragTo(doc(src), "c", { x: 4 * CM, y: -1.5 * CM });
    expect(suggestReanchor(d, id(d, "c"))?.target).toBe(id(d, "near"));
  });

  it("never offers a node that depends on this one (no circular reference)", () => {
    // D sits right of C, so it is always lined up with C and close to it.
    const src = String.raw`\begin{tikzpicture}[box/.style={draw, minimum width=1cm, minimum height=1cm}]
  \node[box] (a) at (0,0) {A};
  \node[box, below=3cm of a] (c) {C};
  \node[box, right=1cm of c] (d) {D};
  \node[box, right=1cm of d] (e) {E};
\end{tikzpicture}`;
    const d = doc(src);
    expect(suggestReanchor(d, id(d, "c"))).toBeNull(); // not D, and not E (relative to D, so to C too)
  });

  it("only for nodes that are already relative", () => {
    const d = doc(String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (c) at (0,-2) {C};
\end{tikzpicture}`);
    expect(suggestReanchor(d, id(d, "c"))).toBeNull();
  });
});
