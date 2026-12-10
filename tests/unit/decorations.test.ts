import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import type { ScenePath } from "@/core/layout/scene";
import { requiredLibraries } from "@/core/codegen/libraries";
import { centreShift, fitShift, INITIAL_MODEL, isValid, layout, withRel } from "@/landing/hero/engine";

const pathOf = (src: string) => {
  const d = buildDoc(src, approxMeasurer);
  return { d, p: d.scene.items.find((i) => i.kind === "path") as ScenePath };
};
const ys = (p: ScenePath) => p.cmds.flatMap((c) => (c.op === "Z" ? [] : [c.p.y]));

describe("snake / zigzag decorations", () => {
  it("a snake wiggles instead of drawing a straight line", () => {
    const { p } = pathOf("\\begin{tikzpicture}\\draw[decorate, decoration=snake] (0,0) -- (3,0);\\end{tikzpicture}");
    const y = ys(p);
    expect(Math.max(...y)).toBeCloseTo(2.5, 0); // default amplitude 2.5pt
    expect(Math.min(...y)).toBeCloseTo(-2.5, 0);
    expect(p.cmds.at(-1)).toMatchObject({ op: "L", p: { x: expect.closeTo(3 * 28.45274, 1), y: 0 } });
  });

  it("reads amplitude and segment length; zigzag has sharp corners", () => {
    const { p } = pathOf("\\begin{tikzpicture}\\draw[decorate, decoration={zigzag, amplitude=1mm, segment length=5mm}] (0,0) -- (2,0);\\end{tikzpicture}");
    expect(Math.max(...ys(p))).toBeCloseTo(2.845, 1);
    expect(p.cmds.length).toBe(1 + 4 * 4); // M + 4 periods × 4 corners
  });

  it("without `decorate` the decoration key alone changes nothing", () => {
    const { p } = pathOf("\\begin{tikzpicture}\\draw[decoration=snake] (0,0) -- (3,0);\\end{tikzpicture}");
    expect(p.cmds).toHaveLength(2);
  });

  it("asks for the right library", () => {
    const snake = "\\begin{tikzpicture}\\draw[decorate, decoration=snake] (0,0) -- (3,0);\\end{tikzpicture}";
    expect(requiredLibraries(buildDoc(snake, approxMeasurer).diagram, snake)).toContain("decorations.pathmorphing");
    const brace = "\\begin{tikzpicture}\\draw[decorate, decoration={brace}] (0,0) -- (3,0);\\end{tikzpicture}";
    const libs = requiredLibraries(buildDoc(brace, approxMeasurer).diagram, brace);
    expect(libs).toContain("decorations.pathreplacing");
    expect(libs).not.toContain("decorations.pathmorphing");
  });
});

describe("hero demo staircase", () => {
  it("σ above-right of x, then ŷ above-right of σ, fits after re-centring", () => {
    const up = withRel(INITIAL_MODEL, "b", { of: "a", sx: 1, sy: 1, h: 0.5, v: 0.3 });
    expect(isValid(layout(up))).toBe(true);
    const stair = withRel(up, "c", { of: "b", sx: 1, sy: 1, h: 0.5, v: 0.3 });
    expect(isValid(layout(stair))).toBe(false); // the old fixed view refused this
    // While dragging, the view pans just enough; on release it re-centres.
    const s = fitShift(layout(stair), centreShift(layout(up)));
    expect(s).not.toBeNull();
    expect(isValid(layout(stair), s!)).toBe(true);
    expect(isValid(layout(stair), centreShift(layout(stair)))).toBe(true);
    // and the mirror image, going down
    const down = withRel(INITIAL_MODEL, "b", { of: "a", sx: 1, sy: -1, h: 0.5, v: 0.3 });
    const stairDown = withRel(down, "c", { of: "b", sx: 1, sy: -1, h: 0.5, v: 0.3 });
    const sd = fitShift(layout(stairDown), centreShift(layout(down)));
    expect(isValid(layout(stairDown), sd!)).toBe(true);
  });
});
