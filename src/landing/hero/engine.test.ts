import { describe, expect, it } from "vitest";
import {
  INITIAL_MODEL,
  changedRange,
  generate,
  inferRel,
  isValid,
  layout,
  nudgeRel,
  place,
  relToTikz,
  withRel,
} from "./engine";

describe("hero engine", () => {
  it("places right=1.5cm of a border-to-border", () => {
    const b = layout(INITIAL_MODEL);
    expect(b.b.x - b.b.w / 2 - (b.a.x + b.a.w / 2)).toBeCloseTo(1.5);
    expect(b.b.y).toBe(0);
  });

  it("inverts placement: dragging b 0.6cm right gives right=2.1cm of a", () => {
    const boxes = layout(INITIAL_MODEL);
    const rel = inferRel(boxes.a, boxes.b, { x: boxes.b.x + 0.6, y: 0.1 }, "a");
    expect(relToTikz(rel)).toBe("right=2.1cm of a");
  });

  it("switches to a diagonal relation when dragged well above the row", () => {
    const boxes = layout(INITIAL_MODEL);
    const rel = inferRel(boxes.a, boxes.b, { x: boxes.b.x + 0.6, y: 1.3 }, "a");
    expect(relToTikz(rel)).toBe("above right=0.4cm and 2.1cm of a");
    const again = place(boxes.a, boxes.b, rel);
    // Real TikZ includes each node's outer sep (0.2pt) in border-to-border distances.
    expect(again.y).toBeCloseTo(1.3, 1);
  });

  it("a drag changes only the characters of that relationship", () => {
    const before = generate(INITIAL_MODEL).code;
    const rel = { ...INITIAL_MODEL.nodes[1].rel!, h: 2.1 };
    const after = generate(withRel(INITIAL_MODEL, "b", rel)).code;
    const [s, e] = changedRange(before, after)!;
    expect(after.slice(s, e)).toBe("2.1");
  });

  it("nudges walk back from diagonal to aligned", () => {
    let r = INITIAL_MODEL.nodes[1].rel!;
    r = nudgeRel(r, "up");
    expect(relToTikz(r)).toBe("above right=0cm and 1.5cm of a");
    r = nudgeRel(r, "down");
    expect(relToTikz(r)).toBe("right=1.5cm of a");
  });

  it("rejects layouts with overlapping nodes", () => {
    const bad = withRel(INITIAL_MODEL, "b", { of: "a", sx: -1, sy: 0, h: 0.2, v: 0 });
    expect(isValid(layout(bad))).toBe(false);
  });
});
