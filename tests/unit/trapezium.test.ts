import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { anchorPoint } from "@/core/layout/geometry";

const CM = 28.45274;
const d = buildDoc(
  String.raw`\begin{tikzpicture}[io/.style={draw, trapezium, trapezium left angle=70, trapezium right angle=110, fill=orange!15, minimum height=0.8cm}]
  \node[io] (read) at (0,0) {Read data};
  \node[draw, trapezium] (t) at (0,-2) {Plain};
\end{tikzpicture}`,
  approxMeasurer,
);
const node = (name: string) => d.scene.nodes.get(d.diagram.names.get(name)!)!;

// Reference values measured with pdflatex (\pgfpointanchor on the same code).
describe("trapezium is drawn as a trapezium, matching TikZ", () => {
  it("the flowchart's io node: a parallelogram scaled up to its minimum height", () => {
    const n = node("read");
    expect(n.shape).toBe("trapezium");
    expect(n.trapezium!.w / CM).toBeCloseTo(1.527, 1); // top-left corner at x = -1.527
    expect(n.trapezium!.left / CM).toBeCloseTo(0.296, 1); // bottom-left at -1.823
    expect(n.trapezium!.right / CM).toBeCloseTo(-0.296, 1); // top-right at 1.823 (angle over 90°)
    expect(anchorPoint(n, "west").x / CM).toBeCloseTo(-1.675, 1);
    expect(anchorPoint(n, "east").x / CM).toBeCloseTo(1.675, 1);
  });

  it("a default trapezium (60° both sides)", () => {
    const n = node("t");
    expect(n.trapezium!.w / CM).toBeCloseTo(0.524, 1);
    expect(n.trapezium!.left / CM).toBeCloseTo(0.284, 1);
    expect(anchorPoint(n, "west").x / CM).toBeCloseTo(-0.666, 1);
  });
});
