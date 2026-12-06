import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { detachPath, detachRelations, detachWires, moveNodeLabel, reattachWires, relationsOf, translatePath, wiresOf } from "@/core/ops/connect";
import { moveNode } from "@/core/ops/move";
import { setRelativePlacement } from "@/core/ops/edit";
import { PT_PER } from "@/core/tikz/units";

const CM = PT_PER.cm;
const CIRCUIT = readFileSync("src/templates/circuit/template.tikz", "utf8");
const doc = (s: string) => buildDoc(s, approxMeasurer);

describe("detach / reattach wires", () => {
  it("detaches R1: wires keep their geometry, R1 is no longer referenced", () => {
    const d = doc(CIRCUIT);
    expect(wiresOf(d, "R1")).toBe(2);
    const { edits, ends } = detachWires(d, "R1");
    const out = applyEdits(CIRCUIT, edits);
    expect(out).not.toMatch(/\(R1\.(west|east)\)/);
    expect(ends.map((e) => e.anchor)).toEqual(["west", "east"]);
    // Same picture: every path point is unchanged.
    const before = [...d.scene.paths.values()].flat().map((p) => p.cmds);
    const after = [...doc(out).scene.paths.values()].flat().map((p) => p.cmds);
    expect(JSON.stringify(after).length).toBeGreaterThan(0);
    after.forEach((cmds, i) =>
      cmds.forEach((c, j) => {
        if ("p" in c) {
          const b = before[i][j] as { p: { x: number; y: number } };
          expect(Math.hypot(c.p.x - b.p.x, c.p.y - b.p.y)).toBeLessThan(0.5);
        }
      }),
    );
  });

  it("move then reattach points the wires at the node's new position", () => {
    const d = doc(CIRCUIT);
    const { edits, ends } = detachWires(d, "R1");
    const s1 = applyEdits(CIRCUIT, edits);
    const d1 = doc(s1);
    const c = d1.scene.nodes.get("R1")!.center;
    const s2 = applyEdits(s1, moveNode(d1, "R1", { x: c.x, y: c.y + CM }, { snap: true }));
    const s3 = applyEdits(s2, reattachWires(doc(s2), ends));
    expect(s3).toContain(String.raw`\draw[wire] (V.north) |- (R1.west);`);
    expect(s3).toContain(String.raw`\draw[wire] (R1.east) -| (R2.north);`);
  });

  it("bare node references detach to the border point facing the neighbour", () => {
    const src = String.raw`\begin{tikzpicture}
\node[draw] (a) at (0,0) {A};
\draw (a) -- (3,0);
\end{tikzpicture}
`;
    const d = doc(src);
    const { edits, ends } = detachWires(d, "a");
    const sn = d.scene.nodes.get("a")!;
    expect(ends[0].at.x).toBeCloseTo(sn.center.x + sn.hw, 0);
    expect(applyEdits(src, edits)).toMatch(/\\draw \([\d.]+,0\) -- \(3,0\);/);
  });
});

describe("detachPath / translatePath", () => {
  const FBD = readFileSync("src/templates/free-body/template.tikz", "utf8");
  const mg = (d: ReturnType<typeof doc>) => d.diagram.items.find((i) => i.type === "path" && d.source.slice(i.src.stmt.from, i.src.stmt.to).includes("m\\vec{g}"))!.id;

  it("detaches the weight vector from the block centre, then moves it as a whole", () => {
    const d = doc(FBD);
    expect(translatePath(d, mg(d), { x: CM, y: 0 })).toEqual([]); // still attached
    const s1 = applyEdits(FBD, detachPath(d, mg(d)).edits);
    expect(s1).toContain(String.raw`\draw[force] (0,0) -- ++(0,-1.8) node[below] {$m\vec{g}$};`);
    const d1 = doc(s1);
    const s2 = applyEdits(s1, translatePath(d1, mg(d1), { x: CM, y: -0.5 * CM }));
    expect(s2).toContain(String.raw`\draw[force] (1,-0.5) -- ++(0,-1.8) node[below] {$m\vec{g}$};`);
    // The other forces are untouched.
    expect(s2).toContain(String.raw`\draw[force] (m.north) -- ++(0,1.2)`);
  });
});

describe("relationsOf / detachRelations", () => {
  it("lists R1's position, its wires and the node placed relative to it", () => {
    const d = doc(CIRCUIT);
    expect(relationsOf(d, "R1").map((r) => r.label)).toEqual([
      "Position: above right of V",
      "Label $R_1$ (above)",
      "Wire R1.west – V",
      "Wire R1.east – R2",
      "R2 is placed below right of R1",
    ]);
  });

  it("detaching one relationship leaves the rest, and nothing moves", () => {
    const d = doc(CIRCUIT);
    const rels = relationsOf(d, "R1");
    const out = applyEdits(CIRCUIT, detachRelations(d, [rels[0]]).edits);
    expect(out).toContain("(V.north) |- (R1.west)");
    expect(out).not.toContain("above right=1.5cm and 1.2cm of V");
    const a = d.scene.nodes.get("R1")!.center;
    const b = doc(out).scene.nodes.get("R1")!.center;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
  });

  it("all at once detaches everything; R2 keeps its place", () => {
    const d = doc(CIRCUIT);
    const out = applyEdits(CIRCUIT, detachRelations(d, relationsOf(d, "R1")).edits);
    expect(out).not.toMatch(/R1\.(west|east)|of R1|of V\b.*\(R1\)/);
    const d2 = doc(out);
    for (const n of ["R1", "R2"]) {
      const a = d.scene.nodes.get(n)!.center;
      const b = d2.scene.nodes.get(n)!.center;
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
    }
    expect(relationsOf(d2, "R1")).toEqual([]);
    // The label became its own node, in the same place.
    expect(out).toMatch(/\\node \(R1-label\) at \([-\d.]+,[-\d.]+\) \{\$R_1\$\};/);
    expect(out).not.toContain("label=above:{$R_1$}");
    const a = d.scene.nodes.get("R1#label0")!.center;
    const b = d2.scene.nodes.get("R1-label")!.center;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
  });

  it("an arrow lists the nodes it is attached to", () => {
    const src = String.raw`\begin{tikzpicture}
\node[draw] (m) {m};
\draw[->] (m.north) -- ++(0,1.2);
\end{tikzpicture}
`;
    const d = doc(src);
    const path = d.diagram.items.find((i) => i.type === "path")!;
    expect(relationsOf(d, path.id).map((r) => r.label)).toEqual(["Start at m.north"]);
  });
});

describe("placing a node relative to one written later", () => {
  it("lifts the detached label above R1 so R1 can sit below it", () => {
    const d = doc(CIRCUIT);
    const lab = relationsOf(d, "R1").find((r) => r.kind === "label")!;
    const s1 = applyEdits(CIRCUIT, detachRelations(d, [lab]).edits);
    const d1 = doc(s1);
    const res = setRelativePlacement(d1, "R1", "below", "", "R1-label");
    if (!Array.isArray(res)) throw new Error(res.error);
    const s2 = applyEdits(s1, res);
    expect(s2.indexOf("(R1-label) at")).toBeLessThan(s2.indexOf("(R1) {}"));
    expect(s2).toContain("below=of R1-label");
    const d2 = doc(s2);
    const r1 = d2.scene.nodes.get("R1")!;
    const l = d2.scene.nodes.get("R1-label")!;
    expect(Math.abs(r1.center.x - l.center.x)).toBeLessThan(0.5);
    expect(r1.center.y).toBeLessThan(l.center.y);
    // Wires still reference R1 after it.
    expect(d2.diagram.items.filter((i) => i.type === "opaque")).toEqual([]);
  });

  it("moves the node down instead when the later node depends on things defined after it", () => {
    const src = String.raw`\begin{tikzpicture}
\node[draw] (a) at (0,0) {A};
\node[draw] (b) at (3,0) {B};
\node[draw, right=of b] (c) {C};
\end{tikzpicture}
`;
    const d = doc(src);
    const res = setRelativePlacement(d, "a", "below", "", "c");
    if (!Array.isArray(res)) throw new Error(res.error);
    const out = applyEdits(src, res);
    expect(out.indexOf("(c) {C}")).toBeLessThan(out.indexOf("(a) {A}"));
    expect(out).toContain(String.raw`\node[draw, below=of c] (a) {A};`);
  });

  it("refuses a loop", () => {
    const src = String.raw`\begin{tikzpicture}
\node[draw] (a) at (0,0) {A};
\node[draw, right=of a] (b) {B};
\end{tikzpicture}
`;
    const res = setRelativePlacement(doc(src), "a", "left", "", "b");
    expect(Array.isArray(res)).toBe(false);
  });
});

describe("moveNodeLabel", () => {
  it("rewrites the label position word only", () => {
    const d = doc(CIRCUIT);
    const sn = d.scene.nodes.get("R1")!;
    const out = applyEdits(CIRCUIT, moveNodeLabel(d, "R1", 0, { x: sn.center.x, y: sn.center.y - CM }));
    expect(out).toContain("label=below:{$R_1$}");
  });
});
