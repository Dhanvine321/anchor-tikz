import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { relationView } from "@/editor/canvas/relation";

const text = (enc: string, pre = "") => {
  const d = buildDoc(
    String.raw`\begin{tikzpicture}[${pre}block/.style={draw, minimum width=2cm, minimum height=1cm}]
  \node[block] at (0,0) (encoder) {Encoder};
  ${enc}
\end{tikzpicture}`,
    approxMeasurer,
  );
  const id = d.diagram.items.find((i) => i.type === "node" && i.text === "Decoder")!.id;
  return relationView(d, id);
};

describe("drag read-out in plain words", () => {
  it("one direction", () => {
    expect(text(String.raw`\node[block, right=1.5cm of encoder] {Decoder};`)!.text).toBe("1.5cm right of Encoder");
    expect(text(String.raw`\node[block, below=8mm of encoder] {Decoder};`)!.text).toBe("8mm below Encoder");
  });

  it("diagonal: vertical first, then horizontal, with two gap lines", () => {
    const r = text(String.raw`\node[block, above right=1.7cm and 2cm of encoder] {Decoder};`)!;
    expect(r.text).toBe("1.7cm above, 2cm right of Encoder");
    expect(r.legs).toHaveLength(2);
    expect(r.nudge).toBeNull();
  });

  it("each number labels the line it measures: 2cm on the horizontal gap, 1.7cm on the vertical", () => {
    const r = text(String.raw`\node[block, above right=1.7cm and 2cm of encoder] {Decoder};`)!;
    const [h, v] = r.legs;
    expect(h.label).toBe("2cm");
    expect(h.from.y).toBeCloseTo(h.to.y, 6); // horizontal
    expect(Math.abs(h.to.x - h.from.x) / 28.45274).toBeCloseTo(2, 2);
    expect(v.label).toBe("1.7cm");
    expect(v.from.x).toBeCloseTo(v.to.x, 6); // vertical
    expect(Math.abs(v.to.y - v.from.y) / 28.45274).toBeCloseTo(1.7, 2);
  });

  it("below left: the numbers still land on the right lines", () => {
    const r = text(String.raw`\node[block, below left=0.5cm and 3cm of encoder] {Decoder};`)!;
    expect(r.text).toBe("0.5cm below, 3cm left of Encoder");
    expect(Math.abs(r.legs[0].to.x - r.legs[0].from.x) / 28.45274).toBeCloseTo(3, 2);
    expect(Math.abs(r.legs[1].to.y - r.legs[1].from.y) / 28.45274).toBeCloseTo(0.5, 2);
  });

  it("a nudge is spelled out and drawn", () => {
    const r = text(String.raw`\node[block, right=1.5cm of encoder, yshift=0.35cm] {Decoder};`)!;
    expect(r.text).toBe("1.5cm right of Encoder, nudged 0.35cm up");
    expect(r.nudge).not.toBeNull();
  });

  it("default node distance and on grid", () => {
    expect(text(String.raw`\node[block, right=of encoder] {Decoder};`)!.text).toBe("1cm right of Encoder");
    expect(text(String.raw`\node[block, right=2cm of encoder] {Decoder};`, "on grid, ")!.text).toBe("2cm right of Encoder (centre to centre)");
  });

  it("not shown for a node placed at a coordinate", () => {
    expect(text(String.raw`\node[block] at (3,0) {Decoder};`)).toBeNull();
  });
});
