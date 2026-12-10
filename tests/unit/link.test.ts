import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc, type ParsedDoc, type TextEdit } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { attachNode, attachPathEnd, connectTouching, linkCoordToAnchor, linkCoordToTarget, linkTargets, touchingCount } from "@/core/ops/link";
import { detachRelations, relationsOf } from "@/core/ops/connect";
import { loadTemplate } from "@/editor/templates";

const CM = 28.45274;
const doc = (s: string) => buildDoc(s, approxMeasurer);
const ok = (r: TextEdit[] | { error: string }): TextEdit[] => {
  if (!Array.isArray(r)) throw new Error(r.error);
  return r;
};
const apply = (d: ParsedDoc, r: TextEdit[] | { error: string }) => applyEdits(d.source, ok(r));
const center = (d: ParsedDoc, name: string) => d.scene.nodes.get(d.diagram.names.get(name)!)!.center;
const errors = (d: ParsedDoc) => d.diagram.diagnostics.filter((x) => x.severity === "error");

const AXES = loadTemplate("function-axes")!.source;

describe("Attach to: function on axes", () => {
  it("offers unnamed text and line ends as targets", () => {
    const d = doc(AXES);
    const labels = linkTargets(d, d.diagram.names.get("eq")!).map((t) => t.label);
    expect(labels).toContain('"x"');
    expect(labels).toContain('"y"');
    expect(labels).toContain(`End of "x" line (2.5, 0)`);
    expect(labels).toContain(`End of "y" line (0, 2.5)`);
    // the tick labels come from a loop and can't be named
    expect(labels).not.toContain('"small -2"');
  });

  it("attaches the equation to the axis label $x$, without moving it", () => {
    const d = doc(AXES);
    const eq = d.diagram.names.get("eq")!;
    const before = center(d, "eq");
    const t = linkTargets(d, eq).find((x) => x.label === '"x"')!;
    const out = apply(d, attachNode(d, eq, t));
    const d2 = doc(out);
    expect(errors(d2)).toEqual([]);
    expect(out).toMatch(/node\[right\] \(x\) \{\$x\$\}/); // the axis label got a name
    expect(out).toMatch(/\\node\[blue, right, above(?: left| right)?=[^\]]* of x\] \(eq\)/);
    expect(center(d2, "eq").x).toBeCloseTo(before.x, -1);
    expect(center(d2, "eq").y).toBeCloseTo(before.y, -1);
  });

  it("attaches a point to the tip of the y axis (a named coordinate)", () => {
    const d = doc(AXES);
    const p = d.diagram.names.get("P")!;
    const t = linkTargets(d, p).find((x) => x.kind === "pathEnd" && Math.abs(x.at.y - 2.5 * CM) < 1)!;
    const out = apply(d, attachNode(d, p, t));
    expect(out).toContain("(0,2.5) coordinate (tip)");
    expect(out).toContain("of tip]");
    const d2 = doc(out);
    expect(errors(d2)).toEqual([]);
    expect(center(d2, "P").x).toBeCloseTo(center(d, "P").x, -1);
  });
});

const CIRCUIT = String.raw`\begin{tikzpicture}
\draw (0,0) -- (2,0);
\draw (4,0) -- (6,0);
\node[draw, minimum width=2cm] (R) at (3,0) {R};
\end{tikzpicture}`;

describe("wires", () => {
  it("connects loose wire ends touching a node, moving the node up so it's defined first", () => {
    const d = doc(CIRCUIT);
    const R = d.diagram.names.get("R")!;
    expect(touchingCount(d, R)).toBe(2);
    const out = apply(d, connectTouching(d, R));
    expect(out).toContain(String.raw`\draw (0,0) -- (R.west);`);
    expect(out).toContain(String.raw`\draw (R.east) -- (6,0);`);
    expect(out.indexOf(String.raw`\node[draw`)).toBeLessThan(out.indexOf(String.raw`\draw (0,0)`));
    expect(errors(doc(out))).toEqual([]);
  });

  it("detach then move then connect again", () => {
    const linked = String.raw`\begin{tikzpicture}
\node[draw] (R) at (3,0) {R};
\draw (0,0) -- (R.west);
\end{tikzpicture}`;
    const d = doc(linked);
    const R = d.diagram.names.get("R")!;
    const detached = apply(d, detachRelations(d, relationsOf(d, R)).edits);
    expect(detached).not.toContain("R.west");
    // the node hasn't moved, so its old wire end still touches it
    const d2 = doc(detached);
    expect(apply(d2, connectTouching(d2, R))).toBe(linked);
  });

  it("attaches a line end to the nearest anchor of a node written later", () => {
    const src = String.raw`\begin{tikzpicture}
\draw[->] (0,0) -- (2.6,1);
\node[draw] at (3,1) {B};
\end{tikzpicture}`;
    const d = doc(src);
    const path = d.diagram.items.find((i) => i.type === "path")!.id;
    const B = d.diagram.items.find((i) => i.type === "node")!.id;
    const out = apply(d, attachPathEnd(d, path, "end", { kind: "node", id: B, label: "", at: d.scene.nodes.get(B)!.center }));
    expect(out).toContain(String.raw`\node[draw] at (3,1) (b) {B};`);
    expect(out).toContain("(b.west)");
    expect(out.indexOf("(b) {B}")).toBeLessThan(out.indexOf("(b.west)"));
    expect(errors(doc(out))).toEqual([]);
  });

  it("dropping a wire end on an unnamed node names it", () => {
    const src = String.raw`\begin{tikzpicture}
\node[draw] at (3,0) {Out};
\draw (0,0) -- (2,0);
\end{tikzpicture}`;
    const d = doc(src);
    const node = d.diagram.items.find((i) => i.type === "node")!.id;
    const at = src.indexOf("(2,0)");
    const out = apply(d, linkCoordToAnchor(d, at, node, "west"));
    expect(out).toContain(String.raw`\node[draw] at (3,0) (out) {Out};`);
    expect(out).toContain(String.raw`\draw (0,0) -- (out.west);`);
  });

  it("links a line end to another line's end (named coordinate, defined first)", () => {
    const src = String.raw`\begin{tikzpicture}
\draw[red] (1,1) -- (2.4,0.1);
\draw[->] (0,0) -- (2.5,0);
\end{tikzpicture}`;
    const d = doc(src);
    const red = d.diagram.items.find((i) => i.type === "path")!.id;
    const tip = linkTargets(d, red, { x: 2.5 * CM, y: 0 }).find((t) => t.kind === "pathEnd" && t.end === "end")!;
    const out = apply(d, linkCoordToTarget(d, src.indexOf("(2.4,0.1)"), tip));
    expect(out).toContain(String.raw`\draw[->] (0,0) -- (2.5,0) coordinate (tip);`);
    expect(out).toContain(String.raw`\draw[red] (1,1) -- (tip);`);
    expect(out.indexOf("coordinate (tip)")).toBeLessThan(out.indexOf("-- (tip)"));
    expect(errors(doc(out))).toEqual([]);
  });
});
