import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { align, type AlignMode } from "@/core/ops/edit";

const SRC = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw, minimum height=1cm] (b) at (3,0.4) {B};
\end{tikzpicture}`;

function run(src: string, mode: AlignMode) {
  const d = buildDoc(src, approxMeasurer);
  const ids = ["a", "b"].map((n) => d.diagram.names.get(n)!);
  const r = align(d, ids, mode);
  if (!Array.isArray(r)) throw new Error(r.error);
  const out = applyEdits(src, r);
  const d2 = buildDoc(out, approxMeasurer);
  const sn = (doc: typeof d, n: string) => doc.scene.nodes.get(doc.diagram.names.get(n)!)!;
  return { out, before: sn(d, "b"), after: sn(d2, "b"), a: sn(d2, "a") };
}

describe("align keeps the other axis", () => {
  it("align left on side-by-side nodes keeps B's height", () => {
    const { out, before, after, a } = run(SRC, "left");
    expect(Math.abs(after.center.y - before.center.y)).toBeLessThan(0.3);
    expect(after.center.x - after.hw).toBeCloseTo(a.center.x - a.hw, 1);
    expect(out).not.toMatch(/at \(3,0\.4\)/);
  });

  it("align right on side-by-side nodes keeps B's height", () => {
    const { after, before, a } = run(SRC, "right");
    expect(Math.abs(after.center.y - before.center.y)).toBeLessThan(0.3);
    expect(after.center.x + after.hw).toBeCloseTo(a.center.x + a.hw, 1);
  });

  it("align bottom on stacked nodes keeps B's x", () => {
    const stacked = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \node[draw, minimum width=2cm] (b) at (0.3,2) {B};
\end{tikzpicture}`;
    const { after, before, a } = run(stacked, "bottom");
    expect(Math.abs(after.center.x - before.center.x)).toBeLessThan(0.3);
    expect(after.center.y - after.hh).toBeCloseTo(a.center.y - a.hh, 1);
  });

  it("still writes a plain positive gap when the nodes don't overlap", () => {
    const { out } = run(SRC, "bottom");
    expect(out).toMatch(/right=[\d.]+cm of a\.south east, anchor=south west/);
  });
});
