/**
 * Minimal repros for core bugs found while building templates and the corpus.
 * They were found while building templates and the corpus; all are now fixed.
 * one when the bug is fixed.
 */
import { describe, expect, it } from "vitest";
import { cleanEdits } from "@/core/codegen/clean";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { expandForeachList } from "@/core/tikz/lower";

const CM = 28.45274;
const build = (s: string) => buildDoc(s, approxMeasurer);
const clean = (s: string) => applyEdits(s, cleanEdits(build(s)));
const pos = (s: string, text: string) => {
  const n = [...build(s).scene.nodes.values()].find((x) => x.text === text)!;
  return { x: n.center.x / CM, y: n.center.y / CM };
};

describe("known core bugs", () => {
  // \foreach \x in {1,...,1} runs once in TikZ; Anchor expands it to [1, 1].
  it("foreach: {1,...,1} expands to a single value", () => {
    expect(expandForeachList("1,...,1", 1)).toEqual([["1"]]);
  });

  // Bug A — clean.ts sorts nodes into reading order (top to bottom) even when a
  // node keeps an existing relative placement that references a node emitted later.
  // Input:  \node (a) {A}; \node[above=of a] (b) {B};
  // Output: \node[above=of a] (b) {B}; \node (a) {A};   ← forward reference, B moves.
  it("clean: never emits a reference before its target is defined", () => {
    const src = "\\begin{tikzpicture}\n  \\node (a) {A};\n  \\node[above=of a] (b) {B};\n\\end{tikzpicture}\n";
    const out = clean(src);
    expect(out.indexOf("(a) {A}")).toBeLessThan(out.indexOf("of a"));
    expect(pos(out, "B").y).toBeCloseTo(pos(src, "B").y, 2);
  });

  // Bug B — for `at (node)` placements clean.ts drops bare anchoring keys such as
  // `above`/`below left` (they're in PLACEMENT_KEYS), so the label jumps onto the point.
  it("clean: keeps node[above] when the node is placed at another node", () => {
    const src = "\\begin{tikzpicture}\n  \\coordinate (p) at (1,0);\n  \\node[above] at (p) {x};\n\\end{tikzpicture}\n";
    expect(pos(clean(src), "x").y).toBeCloseTo(pos(src, "x").y, 2);
  });

  // Bug C — legacy positioning keys `below of=a` / `right of=a` (very common in
  // older documents, e.g. TeXample-style flowcharts) are not understood: the node
  // renders at the origin instead of node-distance below `a`.
  it("layout: understands legacy `below of=` placement", () => {
    const src = "\\begin{tikzpicture}[node distance=2cm]\n  \\node (a) {A};\n  \\node[below of=a] (b) {B};\n\\end{tikzpicture}\n";
    expect(pos(src, "B").y).toBeCloseTo(-2, 2);
  });

  // Bug D — clean.ts bakes xshift/yshift into the emitted coordinate but also keeps
  // the xshift/yshift options, so the shift is applied twice (a: x 1 → 2).
  it("clean: applies xshift/yshift exactly once", () => {
    const src = "\\begin{tikzpicture}\n  \\node[xshift=1cm] at (0,0) {a};\n  \\node at (5,2) {b};\n\\end{tikzpicture}\n";
    expect(pos(clean(src), "a").x).toBeCloseTo(pos(src, "a").x, 2);
  });
});
