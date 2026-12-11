import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { resolveConditionals } from "@/core/tikz/lower";

describe("\\ifnum inside \\foreach", () => {
  it("keeps only the branch TeX would take", () => {
    expect(resolveConditionals(String.raw`\ifnum2=2 A\else B\fi`).trim()).toBe("A");
    expect(resolveConditionals(String.raw`\ifnum2=3 A\else B\fi`).trim()).toBe("B");
    expect(resolveConditionals(String.raw`\ifnum 1<3 A\fi`).trim()).toBe("A");
    expect(resolveConditionals(String.raw`\ifnum 4>3 A\else B\fi`).trim()).toBe("A");
    expect(resolveConditionals(String.raw`\ifnum 1=2 A\fi`).trim()).toBe("");
    expect(resolveConditionals(String.raw`\ifodd 3 odd\else even\fi`).trim()).toBe("odd");
  });

  it("resolves nested conditionals", () => {
    const t = String.raw`\ifnum1=1 \ifnum2=3 X\else Y\fi\else Z\fi`;
    expect(resolveConditionals(t).trim()).toBe("Y");
  });

  it("leaves a condition it can't evaluate untouched", () => {
    const t = String.raw`\ifnum\x=1 A\fi`;
    expect(resolveConditionals(t)).toBe(t);
  });

  it("draws one cell per iteration in a k-fold grid", () => {
    const src = String.raw`\begin{tikzpicture}
\foreach \r in {1,...,3} {
  \foreach \c in {1,...,3} {
    \ifnum\r=\c
      \node[draw] at (\c,-\r) {Validation};
    \else
      \node at (\c,-\r) {Training};
    \fi
  }
}
\end{tikzpicture}`;
    const items = buildDoc(src, approxMeasurer).diagram.items;
    const cells = items.filter((i) => i.type === "node");
    expect(cells).toHaveLength(9);
    expect(cells.filter((n) => n.type === "node" && n.text === "Validation")).toHaveLength(3);
    expect(items.filter((i) => i.type === "opaque")).toHaveLength(0);
  });
});
