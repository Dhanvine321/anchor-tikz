import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { setNodeSize } from "@/core/ops/edit";

const pic = (opts: string) => String.raw`\begin{tikzpicture}
\node[${opts}] (a) at (0,0) {};
\end{tikzpicture}
`;
const run = (src: string, s: Parameters<typeof setNodeSize>[2]) => {
  const d = buildDoc(src, approxMeasurer);
  const out = applyEdits(src, setNodeSize(d, "a", s));
  return { out, node: buildDoc(out, approxMeasurer).scene.nodes.get("a")! };
};

describe("setNodeSize", () => {
  it("splits minimum size into width and height for an ellipse", () => {
    const { out, node } = run(pic("draw, ellipse, minimum size=1cm"), { w: "3cm" });
    expect(out).toContain(String.raw`\node[draw, ellipse, minimum width=3cm, minimum height=1cm] (a)`);
    expect(node.hw / node.hh).toBeCloseTo(3, 1);
  });

  it("updates existing width and height in place", () => {
    const { out } = run(pic("draw, ellipse, minimum width=2cm, minimum height=1cm"), { w: "2.5cm", h: "0.8cm" });
    expect(out).toContain("minimum width=2.5cm, minimum height=0.8cm");
  });

  it("writes a single minimum size for circles", () => {
    const { out } = run(pic("draw, circle, minimum width=2cm, minimum height=1cm"), { size: "1.5cm" });
    expect(out).toContain(String.raw`\node[draw, circle, minimum size=1.5cm] (a)`);
  });

  it("adds options to a node that has none", () => {
    const src = String.raw`\begin{tikzpicture}
\node (a) at (0,0) {x};
\end{tikzpicture}
`;
    const { out } = run(src, { w: "2cm", h: "1cm" });
    expect(out).toContain(String.raw`\node[minimum width=2cm, minimum height=1cm] (a)`);
  });
});
