import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { edgesThrough } from "@/core/ops/overlap";
import { absoluteText } from "@/editor/canvas/relation";

const doc = (s: string) => buildDoc(s, approxMeasurer);
const pic = (extra: string) => String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (6,0) {B};
  \draw[->] (a) -- (b);
${extra}\end{tikzpicture}`;
const id = (d: ReturnType<typeof doc>, n: string) => d.diagram.names.get(n)!;

describe("a new box on top of an arrow", () => {
  it("is noticed", () => {
    const d = doc(pic("  \\node[draw, minimum size=1cm] (n) at (3,0) {};\n"));
    expect(edgesThrough(d, id(d, "n"))).toHaveLength(1);
  });
  it("not when it's clear of the arrow", () => {
    const d = doc(pic("  \\node[draw, minimum size=1cm] (n) at (3,2) {};\n"));
    expect(edgesThrough(d, id(d, "n"))).toEqual([]);
  });
  it("not for the arrow's own ends", () => {
    const d = doc(pic(""));
    expect(edgesThrough(d, id(d, "a"))).toEqual([]);
  });
  it("a curved arrow through the box counts too", () => {
    const d = doc(String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw] (b) at (6,0) {B};
  \draw[->] (a) to[bend left=40] (b);
  \node[draw, minimum size=1cm] (n) at (3,1.1) {};
\end{tikzpicture}`);
    expect(edgesThrough(d, id(d, "n"))).toHaveLength(1);
  });
});

describe("drag read-out for a node at a coordinate", () => {
  it("says where it is and that it's not tied to anything", () => {
    const d = doc(pic("  \\node[draw] (n) at (3.5,-1.75) {N};\n"));
    expect(absoluteText(d, id(d, "n"))?.text).toBe("at (3.5, -1.75) · not tied to any box");
  });
  it("nothing for a relative node", () => {
    const d = doc(pic("  \\node[draw, below=of a] (n) {N};\n"));
    expect(absoluteText(d, id(d, "n"))).toBeNull();
  });
});
