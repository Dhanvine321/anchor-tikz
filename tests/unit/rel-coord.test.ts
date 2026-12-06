import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import type { IRPath } from "@/core/ir";
import { anchorPoint } from "@/core/layout/geometry";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { moveCoord } from "@/core/ops/move";
import { PT_PER } from "@/core/tikz/units";

const CM = PT_PER.cm;

describe("moveCoord on relative coordinates", () => {
  it("rewrites the ++ offset of a force vector, keeping it attached to the anchor", () => {
    const src = String.raw`\begin{tikzpicture}
\node[draw] (m) at (0,0) {$m$};
\draw[->] (m.north) -- ++(0,1.2) node[above] {$\vec{N}$};
\end{tikzpicture}
`;
    const doc = buildDoc(src, approxMeasurer);
    const path = doc.diagram.items.find((i): i is IRPath => i.type === "path")!;
    const tip = path.segments[1] as { to: import("@/core/ir").PointExpr };
    const base = anchorPoint(doc.scene.nodes.get("m")!, "north");
    const edits = moveCoord(doc, tip.to.src!, tip.to, path.scope, { x: base.x + 0.5 * CM, y: base.y + 2 * CM }, base);
    const out = applyEdits(src, edits);
    expect(out).toContain(String.raw`\draw[->] (m.north) -- ++(0.5,2) node[above] {$\vec{N}$};`);
  });

  it("refuses a relative coordinate without a known base", () => {
    const src = String.raw`\begin{tikzpicture}
\draw (0,0) -- ++(1,0);
\end{tikzpicture}
`;
    const doc = buildDoc(src, approxMeasurer);
    const path = doc.diagram.items.find((i): i is IRPath => i.type === "path")!;
    const tip = path.segments[1] as { to: import("@/core/ir").PointExpr };
    expect(moveCoord(doc, tip.to.src!, tip.to, path.scope, { x: 0, y: 0 })).toEqual([]);
  });
});
