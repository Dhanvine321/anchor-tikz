import { describe, expect, it } from "vitest";
import { labelHtml, splitLines } from "@/editor/label";

const plain = { bold: false, italic: false, family: "serif" };

describe("node label lines", () => {
  it("splits text on \\\\", () => {
    expect(splitLines(String.raw`one \\ two`)).toEqual(["one ", " two"]);
  });

  it("keeps \\\\ inside math (cases rows) on one label line", () => {
    const text = String.raw`$\hat{y} = \begin{cases} a & \text{if } x \\ b & \text{otherwise} \end{cases}$`;
    expect(splitLines(text)).toEqual([text]);
  });

  it("splits text lines around math that has its own row breaks", () => {
    const lines = splitLines(String.raw`Output \\ $\begin{cases} a \\ b \end{cases}$`);
    expect(lines).toHaveLength(2);
  });

  it("treats \\( \\) and \\[ \\] as math, the same as $ $", () => {
    const dollar = labelHtml(String.raw`Hidden $h_1$`, plain);
    const paren = labelHtml(String.raw`Hidden \(h_1\)`, plain);
    expect(paren).toBe(dollar);
    const display = labelHtml(String.raw`\[\sum_k a_k\]`, plain);
    expect(display).not.toContain("katex-error");
    expect(display).not.toContain("\\[");
  });

  it("keeps \\\\ inside \\( \\) math on one label line", () => {
    const text = String.raw`\(\begin{cases} a \\ b \end{cases}\)`;
    expect(splitLines(text)).toEqual([text]);
    expect(splitLines(String.raw`Out \\ \(x\)`)).toHaveLength(2);
  });

  it("renders a cases label as math, without KaTeX errors", () => {
    const html = labelHtml(String.raw`$\hat{y} = \begin{cases} \sum v_k\,a_k & \text{\footnotesize regression} \\ \operatorname{softmax}(z) & \text{\footnotesize classification} \end{cases}$`, plain);
    expect(html).not.toContain("katex-error");
    expect(html.match(/class="al-line"/g)).toHaveLength(1);
  });
});
