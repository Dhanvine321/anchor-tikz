import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc, type TextEdit } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { moveNode } from "@/core/ops/move";
import { addEdge, addNode, align, deleteItems, renameNode, setOption } from "@/core/ops/edit";
import { cleanEdits } from "@/core/codegen/clean";
import { parse } from "@/core/tikz/parser";
import { requiredLibraries } from "@/core/codegen/libraries";

const CM = 28.45274;
const doc = (s: string) => buildDoc(s, approxMeasurer);
const apply = (s: string, e: TextEdit[] | { error: string }) => {
  if (!Array.isArray(e)) throw new Error(e.error);
  return applyEdits(s, e);
};

const NN = String.raw`\tikzset{block/.style={draw, minimum width=2cm, minimum height=1cm}}
\begin{tikzpicture}[>=Stealth]
  % three layers
  \node[block] (a) {Input};
  \node[block, right=1.5cm of a] (b) {Hidden};   % keep me
  \node[block, right=1.5cm of b] (c) {Output};
  \draw[->] (a) -- (b);
  \draw[->] (b) -- (c);
\end{tikzpicture}
`;

describe("parser", () => {
  it("never throws on garbage and keeps every statement", () => {
    for (const s of ["", "\\", "\\node", "\\draw (", "[[[", "\\begin{tikzpicture}\\node[draw {x};", "}}}{{{", "\\foreach \\x in {1,...,} {", "%%%\n\\node (a) {A}"]) {
      expect(() => parse(s)).not.toThrow();
      expect(() => doc(s)).not.toThrow();
    }
  });
  it("keeps unsupported statements as opaque blocks", () => {
    const d = doc("\\begin{tikzpicture}\n\\draw plot (\\x,\\x);\n\\node (a) {A};\n\\end{tikzpicture}");
    expect(d.diagram.items.map((i) => i.type)).toEqual(["opaque", "node"]);
  });
  it("lowers node-to-node draws as sticky edges", () => {
    const d = doc(NN);
    const edges = d.diagram.items.filter((i) => i.type === "edge");
    expect(edges).toHaveLength(2);
  });
});

describe("layout", () => {
  it("follows positioning semantics (border to border)", () => {
    const d = doc(NN);
    const a = d.scene.nodes.get("a")!;
    const b = d.scene.nodes.get("b")!;
    // 1cm half-width + 1.5cm + 1cm half-width (+ outer seps)
    expect((b.center.x - a.center.x) / CM).toBeCloseTo(3.5, 1);
    expect(b.center.y).toBeCloseTo(a.center.y, 6);
  });
});

describe("patch mode", () => {
  it("dragging a relative node changes only the distance characters", () => {
    const d = doc(NN);
    const b = d.scene.nodes.get("b")!;
    const edits = moveNode(d, "b", { x: b.center.x + 0.6 * CM, y: b.center.y }, { snap: true });
    expect(edits).toEqual([{ from: expect.any(Number), to: expect.any(Number), insert: "2.1" }]);
    const out = applyEdits(NN, edits);
    expect(out).toContain("right=2.1cm of a] (b) {Hidden};   % keep me");
    expect(out.replace("2.1", "1.5")).toBe(NN);
  });
  it("crossing a quadrant changes the direction", () => {
    const d = doc(NN);
    const b = d.scene.nodes.get("b")!;
    const out = applyEdits(NN, moveNode(d, "b", { x: b.center.x, y: b.center.y + 2 * CM }, { snap: true }));
    expect(out).toMatch(/above right=[\d.]+cm and [\d.]+cm of a/);
  });
  it("moving an absolute node keeps units and form", () => {
    const src = "\\begin{tikzpicture}\n  \\node (a) at (10mm, 5mm) {A};\n\\end{tikzpicture}";
    const d = doc(src);
    const a = d.scene.nodes.get("a")!;
    const out = applyEdits(src, moveNode(d, "a", { x: a.center.x + CM, y: a.center.y }, { snap: false }));
    expect(out).toContain("at (20mm, 5mm)");
  });
  it("adds nodes and edges in house style", () => {
    let s = NN;
    const r = addNode(doc(s), { center: { x: 0, y: -2 * CM }, text: "Bias", shape: "circle" });
    s = applyEdits(s, r.edits);
    expect(s).toContain("\\node[draw, circle] (bias) at (0,-2) {Bias};");
    s = apply(s, addEdge(doc(s), { node: "bias" }, { node: "b" }));
    expect(s).toContain("\\draw[->] (bias) -- (b);");
  });
  it("deleting a node removes its edges and keeps dependents placed", () => {
    const out = apply(NN, deleteItems(doc(NN), ["b"]));
    expect(out).not.toContain("Hidden");
    expect(out).not.toContain("(a) -- (b)");
    expect(out).toMatch(/\\node\[block\] \(c\) at \([\d.-]+,[\d.-]+\) \{Output\}/);
    expect(doc(out).diagram.diagnostics.filter((x) => x.severity === "error")).toHaveLength(0);
  });
  it("renames a node and all its references", () => {
    const out = apply(NN, renameNode(doc(NN), "a", "input"));
    expect(out).toContain("(input) {Input}");
    expect(out).toContain("right=1.5cm of input]");
    expect(out).toContain("(input) -- (b)");
  });
  it("sets options in place", () => {
    const out = apply(NN, setOption(doc(NN), "a", "fill", "blue!20"));
    expect(out).toContain("\\node[block, fill=blue!20] (a) {Input};");
  });
  it("alignment writes relationships", () => {
    const src = "\\begin{tikzpicture}\n  \\node[draw] (a) at (0,0) {A};\n  \\node[draw] (b) at (3,0.2) {B};\n\\end{tikzpicture}";
    const out = apply(src, align(doc(src), ["a", "b"], "middle"));
    expect(out).toMatch(/\\node\[draw, right=[\d.]+cm of a\] \(b\) \{B\};/);
  });
  it("alignment under on grid keeps centre-to-centre spacing", () => {
    const src = "\\begin{tikzpicture}[on grid]\n  \\node[draw, minimum width=2cm] (a) at (0,0) {A};\n  \\node[draw, minimum width=2cm] (b) at (3.5,0.2) {B};\n\\end{tikzpicture}";
    const out = apply(src, align(doc(src), ["a", "b"], "middle"));
    expect(out).toContain("right=3.5cm of a");
    const b = doc(out).scene.nodes.get("b")!;
    expect(b.center.x / 28.4528).toBeCloseTo(3.5, 1);
  });
});

describe("clean mode", () => {
  const messy = String.raw`\begin{tikzpicture}
\node[draw, fill=blue!10, minimum width=2cm] at (0,0) {Input};
\node[draw, fill=blue!10, minimum width=2cm] at (3,0) {Hidden};
\node[draw, fill=blue!10, minimum width=2cm] at (6,0) {Output};
\node[draw, fill=blue!10, minimum width=2cm] at (3,-2) {Loss};
\end{tikzpicture}`;
  it("names nodes, extracts styles and infers positioning", () => {
    const out = apply(messy, cleanEdits(doc(messy)));
    expect(out).toContain("\\begin{tikzpicture}[block/.style={draw, fill=blue!10, minimum width=2cm}]");
    expect(out).toContain("\\node[block] (input) {Input};");
    expect(out).toContain("\\node[block, right=3cm of input, on grid] (hidden) {Hidden};");
    expect(out).toContain("\\node[block, right=3cm of hidden, on grid] (output) {Output};");
    expect(out).toContain(String.raw`\node[block, below=2cm of hidden, on grid] (loss) {Loss};`);
    // nothing picture-wide that would change other code
    expect(out).not.toContain("node distance");
    expect(out).not.toContain("\\tikzset");
  });
  it("preserves positions exactly", () => {
    const before = doc(messy);
    const after = doc(apply(messy, cleanEdits(before)));
    const pos = (d: typeof before) => [...d.scene.nodes.values()].map((n) => [n.text, n.center.x.toFixed(2), n.center.y.toFixed(2)].join()).sort();
    expect(pos(after)).toEqual(pos(before));
  });
  it("is idempotent", () => {
    const once = apply(messy, cleanEdits(doc(messy)));
    const twice = apply(once, cleanEdits(doc(once)));
    expect(twice).toBe(once);
  });
  it("keeps loops and unsupported code verbatim", () => {
    const src = "\\begin{tikzpicture}\n\\foreach \\i in {1,2,3} \\node at (\\i,0) {\\i};\n\\draw plot (\\x,\\x);\n\\end{tikzpicture}";
    const out = apply(src, cleanEdits(doc(src)));
    expect(out).toContain("\\foreach \\i in {1,2,3} \\node at (\\i,0) {\\i};");
    expect(out).toContain("\\draw plot (\\x,\\x);");
  });
  it("reports needed libraries", () => {
    const d = doc(NN);
    expect(requiredLibraries(d.diagram, NN)).toEqual(["arrows.meta", "positioning"]);
  });
});
