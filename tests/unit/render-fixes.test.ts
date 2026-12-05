/** Regression tests for renderer bugs found by the visual suite (tests/visual). */
import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { metaTipGeometry, tipDims } from "@/core/layout/layout";

const doc = (s: string) => buildDoc(s, approxMeasurer);
const style = {
  fontSize: 10,
  bold: false,
  italic: false,
  family: "serif",
};

describe("bare colour expressions as option keys", () => {
  it("\\fill[gray!40] fills with 40% gray, not black", () => {
    const d = doc("\\begin{tikzpicture}\\fill[gray!40] (0,0) rectangle (1,1);\\end{tikzpicture}");
    const p = d.scene.items.find((i) => i.kind === "path")!;
    expect(p.style.fill).toBe("#cccccc");
  });
  it("\\draw[red!50!black] strokes dark red", () => {
    const d = doc("\\begin{tikzpicture}\\draw[red!50!black] (0,0) -- (1,1);\\end{tikzpicture}");
    const p = d.scene.items.find((i) => i.kind === "path")!;
    expect(p.style.stroke).toBe("#800000");
  });
});

// Expected numbers below are read from dvisvgm output (tests/visual/refs).
describe("arrows.meta tip geometry matches PGF", () => {
  it("Stealth at 0.4pt: apex, back corner, inset, line end", () => {
    const L = 3 + 4.5 * 0.4;
    const g = metaTipGeometry("stealth", L, 0.75 * L, 0.4)!;
    // TeX (tip-local, back at 0): apex 4.2304, back corner (0.64584, ±1.35075), inset 1.8246
    const back = (p: { x: number }) => p.x + L;
    expect(back(g.points[0])).toBeCloseTo(4.2304, 3);
    expect(back(g.points[1])).toBeCloseTo(0.64584, 3);
    expect(g.points[1].y).toBeCloseTo(1.35075, 3);
    expect(back(g.points[2])).toBeCloseTo(1.8246, 3);
    // line stopped at 110.73561 for a path ending at 113.81097
    expect(g.shorten).toBeCloseTo(113.81097 - 110.73561, 2);
  });
  it("Latex[length=4mm] at 0.8pt: inner length and half width", () => {
    const L = 4 * 2.845274;
    const g = metaTipGeometry("latex", L, 0.75 * L, 0.8)!;
    expect(g.A).toBeCloseTo(9.33186, 3);
    expect(g.B).toBeCloseTo(3.57149, 3);
  });
  it("Triangle uses angle=60:2.7pt+3.6lw (length r·cos30°, width r)", () => {
    const d = tipDims({ kind: "triangle" }, 0.4);
    const g = metaTipGeometry("triangle", d.length, d.width, 0.4)!;
    expect(g.points[0].x + d.length).toBeCloseTo(3.18535, 3);
    expect(g.points[1].y).toBeCloseTo(1.76997, 3);
  });
  it("`->` / To use Computer Modern Rightarrow sizes", () => {
    const d = tipDims({ kind: "to" }, 0.4);
    // TeX path: M-2.07999 2.39998 … → inner length L - lw, half inner width (W - lw)/2
    expect(d.length - 0.4).toBeCloseTo(2.08, 2);
    expect((d.width - 0.4) / 2).toBeCloseTo(2.4, 2);
    expect(d.shorten).toBeCloseTo(0.4, 5);
  });
});

describe("label nodes", () => {
  it("keep an outer sep from their parent (0.4pt gap between drawn borders)", () => {
    const d = doc("\\begin{tikzpicture}\\node[draw, minimum size=1cm, label={[draw]above:L}] {A};\\end{tikzpicture}");
    const parent = [...d.scene.nodes.values()].find((n) => !n.isLabel)!;
    const label = [...d.scene.nodes.values()].find((n) => n.isLabel)!;
    const gap = label.center.y - label.hh - (parent.center.y + parent.hh);
    expect(gap).toBeCloseTo(0.4, 2);
  });
});

describe("approx measurer glyph heights", () => {
  it("uses x-height for lowercase-only text and cap height for capitals", () => {
    expect(approxMeasurer.measure("w", style).height).toBeCloseTo(4.31, 2);
    expect(approxMeasurer.measure("A", style).height).toBeCloseTo(6.83, 2);
    expect(approxMeasurer.measure("b", style).height).toBeCloseTo(6.94, 2);
  });
});
