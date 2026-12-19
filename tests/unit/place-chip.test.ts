import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc, type ParsedDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { placeRelativeTo } from "@/core/ops/link";

const doc = (s: string) => buildDoc(s, approxMeasurer);
const byText = (d: ParsedDoc, t: string) => d.diagram.items.find((i) => i.type === "node" && i.text === t)!.id;
const accept = (s: string, node: string, target: string, snap = true) => {
  const d = doc(s);
  const r = placeRelativeTo(d, byText(d, node), byText(d, target), { snap });
  if (!Array.isArray(r)) throw new Error(r.error);
  return applyEdits(s, r);
};
const errors = (s: string) => doc(s).diagram.diagnostics.filter((x) => x.severity === "error");

describe("'Place right of …?' chip", () => {
  it("rounds to 0.1cm with snapping on", () => {
    const out = accept(String.raw`\begin{tikzpicture}
  \node[draw] (train) at (0,0) {Train};
  \node[draw] at (3.1,0) {Test};
\end{tikzpicture}`, "Test", "Train");
    expect(out).toMatch(/\\node\[draw, right=\d+(\.\d)?cm of train\] \{Test\};/);
  });

  it("uses the picture's node distance when it's that close: right=of train", () => {
    const src = String.raw`\begin{tikzpicture}[node distance=0.9cm]
  \node[draw, minimum width=2cm] (train) at (0,0) {Train};
  \node[draw, minimum width=2cm] at (2.95,0) {Test};
\end{tikzpicture}`;
    expect(accept(src, "Test", "Train")).toContain(String.raw`\node[draw, minimum width=2cm, right=of train] {Test};`);
  });

  it("keeps the exact distance with snapping off", () => {
    const out = accept(String.raw`\begin{tikzpicture}
  \node[draw] (train) at (0,0) {Train};
  \node[draw] at (3.1,0) {Test};
\end{tikzpicture}`, "Test", "Train", false);
    expect(out).toMatch(/right=\d+\.\d\dcm of train/);
  });

  it("a target written later in the code is moved before its use, with no blank lines left", () => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] at (3,0) {Test};
  \node[draw] (train) at (0,0) {Train};
\end{tikzpicture}`;
    const out = accept(src, "Test", "Train");
    expect(errors(out)).toEqual([]);
    expect(out.indexOf("{Train}")).toBeLessThan(out.indexOf("of train"));
    expect(out).not.toMatch(/\n\s*\n/);
  });

  it("leaves no blank line where `at (…)` was", () => {
    const out = accept(String.raw`\begin{tikzpicture}
  \node[draw] (train) at (0,0) {Train};
  \node[draw]
    at (3,0) {Test};
\end{tikzpicture}`, "Test", "Train");
    expect(out).not.toMatch(/\n\s*\n/);
  });
});
