import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { addEdge, addEdgeLabel } from "@/core/ops/edit";

const doc = (s: string) => buildDoc(s, approxMeasurer);
const pic = (edges: string) => String.raw`\begin{tikzpicture}[flow/.style={->, thick}]
  \node[draw] (train) at (0,0) {Train};
  \node[draw] (test) at (3,0) {Test};
  \node[draw] (n) at (6,0) {N};
${edges}\end{tikzpicture}`;
const connect = (s: string, a: string, b: string) => {
  const d = doc(s);
  return applyEdits(s, addEdge(d, { node: d.diagram.names.get(a)! }, { node: d.diagram.names.get(b)! }));
};

describe("Edge tool", () => {
  it("uses the picture's edge style", () => {
    const out = connect(pic("  \\draw[flow] (train) -- (test);\n"), "test", "n");
    expect(out).toContain("\\draw[flow] (test) -- (n);");
  });

  it("uses the most common one when they differ", () => {
    const out = connect(pic("  \\draw[flow] (train) -- (test);\n  \\draw[flow] (test) -- (train);\n  \\draw[->, red] (n) -- (test);\n"), "train", "n");
    expect(out).toContain("\\draw[flow] (train) -- (n);");
  });

  it("an arrow when the picture has no edges yet", () => {
    expect(connect(pic(""), "train", "n")).toContain("\\draw[->] (train) -- (n);");
  });

  it("double-click adds a label after the connector", () => {
    const s = pic("  \\draw[flow] (train) -- (test);\n  \\draw[->] (test) to[bend left] (n);\n");
    const d = doc(s);
    const edges = d.diagram.items.filter((i) => i.type === "edge");
    let out = applyEdits(s, addEdgeLabel(d, edges[0].id, "fit"));
    expect(out).toContain("\\draw[flow] (train) -- node[midway, above] {fit} (test);");
    out = applyEdits(s, addEdgeLabel(d, edges[1].id, "eval"));
    expect(out).toContain("\\draw[->] (test) to[bend left] node[midway, above] {eval} (n);");
    expect(doc(out).diagram.items.some((i) => i.type === "node" && i.text === "eval" && i.placement.kind === "onPath")).toBe(true);
  });
});
