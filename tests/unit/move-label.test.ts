import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { moveLabel } from "@/core/ops/move";
import { PT_PER } from "@/core/tikz/units";

const CM = PT_PER.cm;
const SRC = String.raw`\begin{tikzpicture}
\draw[->] (0,0) -- ++(2,0) node[above] {$\vec{F}$};
\end{tikzpicture}
`;

function label(src: string) {
  const doc = buildDoc(src, approxMeasurer);
  const n = doc.diagram.items.find((i) => i.type === "node")!;
  return { doc, id: n.id, sn: doc.scene.nodes.get(n.id)! };
}

describe("moveLabel", () => {
  it("moves a path label beside the tip without touching the path", () => {
    const { doc, id, sn } = label(SRC);
    const out = applyEdits(SRC, moveLabel(doc, id, { x: 2 * CM + sn.hw + 0.3 * CM, y: 0 }, { snap: true }));
    expect(out).toContain(String.raw`(0,0) -- ++(2,0) node[right=3mm] {$\vec{F}$}`);
  });

  it("round-trips: the node lands where it was dropped", () => {
    const { doc, id, sn } = label(SRC);
    const target = { x: 2 * CM, y: sn.hh + 0.5 * CM };
    const out = applyEdits(SRC, moveLabel(doc, id, target, { snap: false }));
    expect(out).toContain("node[above=");
    const after = label(out).sn.center;
    expect(Math.abs(after.y - target.y)).toBeLessThan(0.3);
  });

  it("dropping on the point itself removes the direction", () => {
    const { doc, id } = label(SRC);
    const out = applyEdits(SRC, moveLabel(doc, id, { x: 2 * CM, y: 0 }, { snap: true }));
    expect(out).toContain(String.raw`++(2,0) node {$\vec{F}$}`);
  });
});
