import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc, type ParsedDoc, type TextEdit } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { attachNode } from "@/core/ops/link";
import { moveNode } from "@/core/ops/move";

const CM = 28.45274;
const doc = (s: string) => buildDoc(s, approxMeasurer);
const ok = (r: TextEdit[] | { error: string }): TextEdit[] => {
  if (!Array.isArray(r)) throw new Error(r.error);
  return r;
};
const id = (d: ParsedDoc, text: string) => d.diagram.items.find((i) => i.type === "node" && i.text === text)!.id;
const center = (d: ParsedDoc, text: string) => d.scene.nodes.get(id(d, text))!.center;
// Rounding to 0.01cm (0.1cm when snapping) can move a node by a fraction of a point.
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.6);
const errors = (d: ParsedDoc) => d.diagram.diagnostics.filter((x) => x.severity === "error");
const target = (d: ParsedDoc, text: string) => ({ kind: "node" as const, id: id(d, text), label: text, at: center(d, text) });

const pic = (enc: string) => String.raw`\begin{tikzpicture}[block/.style={draw, minimum width=2cm, minimum height=1cm}]
  \node[block] at (0,0) (data) {Data};
  ${enc}
\end{tikzpicture}`;

describe("a node that still overlaps side by side gets a nudge, not a negative distance", () => {
  it("linking writes right=… with yshift and keeps the node exactly where it was", () => {
    const d = doc(pic(String.raw`\node[block] at (3.51,0.35) {Encoder};`));
    const before = center(d, "Encoder");
    const out = applyEdits(d.source, ok(attachNode(d, id(d, "Encoder"), target(d, "Data"))));
    expect(out).toContain(String.raw`\node[block, right=1.5cm of data, yshift=0.35cm] {Encoder};`);
    const d2 = doc(out);
    expect(errors(d2)).toEqual([]);
    near(center(d2, "Encoder").x, before.x);
    near(center(d2, "Encoder").y, before.y);
  });

  it("linking below and to the side gives a negative yshift", () => {
    const d = doc(pic(String.raw`\node[block] at (3.51,-0.6) {Encoder};`));
    const out = applyEdits(d.source, ok(attachNode(d, id(d, "Encoder"), target(d, "Data"))));
    expect(out).toContain("right=1.5cm of data, yshift=-0.6cm");
  });

  it("one above the other, slightly to the side, gets an xshift", () => {
    const d = doc(pic(String.raw`\node[block] at (0.8,2) {Encoder};`));
    const before = center(d, "Encoder");
    const out = applyEdits(d.source, ok(attachNode(d, id(d, "Encoder"), target(d, "Data"))));
    expect(out).toMatch(/above=[\d.]+cm of data, xshift=0\.8cm/);
    const d2 = doc(out);
    near(center(d2, "Encoder").x, before.x);
    near(center(d2, "Encoder").y, before.y);
  });

  it("a real diagonal (no overlap) is still above right", () => {
    const d = doc(pic(String.raw`\node[block] at (3.5,2) {Encoder};`));
    const out = applyEdits(d.source, ok(attachNode(d, id(d, "Encoder"), target(d, "Data"))));
    expect(out).toMatch(/above right=[\d.]+cm and [\d.]+cm of data\]/);
    expect(out).not.toContain("shift");
  });

  it("level enough to snap is still plain right=", () => {
    const d = doc(pic(String.raw`\node[block] at (3.51,0.3) {Encoder};`));
    const out = applyEdits(d.source, ok(attachNode(d, id(d, "Encoder"), target(d, "Data"))));
    expect(out).toContain(String.raw`\node[block, right=1.5cm of data] {Encoder};`);
  });
});

describe("dragging keeps the nudge in step", () => {
  const REL = pic(String.raw`\node[block, right=1.5cm of data] (enc) {Encoder};`);

  it("dragging up a little writes yshift (same place on screen)", () => {
    const d = doc(REL);
    const c = center(d, "Encoder");
    const want = { x: c.x, y: c.y + 0.5 * CM };
    const out = applyEdits(d.source, moveNode(d, id(d, "Encoder"), want, { snap: true }));
    expect(out).toContain("right=1.5cm of data, yshift=0.5cm");
    const d2 = doc(out);
    near(center(d2, "Encoder").x, want.x);
    near(center(d2, "Encoder").y, want.y);
  });

  it("dragging again updates the yshift instead of adding another", () => {
    const d = doc(pic(String.raw`\node[block, right=1.5cm of data, yshift=0.5cm] (enc) {Encoder};`));
    const c = center(d, "Encoder");
    const out = applyEdits(d.source, moveNode(d, id(d, "Encoder"), { x: c.x, y: c.y + 0.2 * CM }, { snap: true }));
    expect(out).toContain("right=1.5cm of data, yshift=0.7cm]");
    near(center(doc(out), "Encoder").y, c.y + 0.2 * CM);
  });

  it("dragging back level removes the yshift", () => {
    const d = doc(pic(String.raw`\node[block, right=1.5cm of data, yshift=0.5cm] (enc) {Encoder};`));
    const c = center(d, "Encoder");
    const out = applyEdits(d.source, moveNode(d, id(d, "Encoder"), { x: c.x, y: c.y - 0.5 * CM }, { snap: true }));
    expect(out).toContain(String.raw`\node[block, right=1.5cm of data] (enc) {Encoder};`);
  });

  it("dragging clear of the overlap switches to above right and drops the yshift", () => {
    const d = doc(pic(String.raw`\node[block, right=1.5cm of data, yshift=0.5cm] (enc) {Encoder};`));
    const c = center(d, "Encoder");
    const want = { x: c.x, y: c.y + 1.5 * CM };
    const out = applyEdits(d.source, moveNode(d, id(d, "Encoder"), want, { snap: true }));
    expect(out).toMatch(/above right=[\d.]+cm and 1\.5cm of data\] \(enc\)/);
    expect(out).not.toContain("yshift");
    near(center(doc(out), "Encoder").y, want.y);
  });

  it("a shift set by a style is left alone (old behaviour)", () => {
    const src = String.raw`\begin{tikzpicture}[up/.style={yshift=2mm}]
  \node[draw] at (0,0) (a) {A};
  \node[draw, up, right=1cm of a] (b) {B};
\end{tikzpicture}`;
    const d = doc(src);
    const c = center(d, "B");
    const out = applyEdits(d.source, moveNode(d, id(d, "B"), { x: c.x + 0.5 * CM, y: c.y }, { snap: true }));
    expect(out).toContain(String.raw`\node[draw, up, right=1.5cm of a] (b) {B};`);
  });
});
