import { describe, expect, it } from "vitest";
import { DEFAULT_MLP, generateMlp, normalizeMlp, parseComponent } from "@/core/components/mlp";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";

const wrap = (body: string) => `\\begin{tikzpicture}\n${body}\n\\end{tikzpicture}\n`;

describe("MLP component", () => {
  it("round-trips its parameters through the marker comment", () => {
    const params = { ...DEFAULT_MLP, layers: [2, 5, 3], bias: true, color: "red!20" };
    const src = wrap(generateMlp(params));
    const blocks = parseComponent(src);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe("mlp");
    expect(blocks[0].params).toEqual(normalizeMlp(params));
    const text = src.slice(blocks[0].range.from, blocks[0].range.to);
    expect(text.startsWith("% anchor:component mlp ")).toBe(true);
    expect(text.endsWith("% anchor:end")).toBe(true);
  });

  it("applies an offset to ranges and tolerates CRLF", () => {
    const block = generateMlp({ layers: [2, 2] }).replace(/\n/g, "\r\n");
    const src = `xx\r\n${block}\r\nyy`;
    const [b] = parseComponent(src, 100);
    expect(b.range.from).toBe(104);
    expect(src.slice(b.range.from - 100, b.range.to - 100).endsWith("% anchor:end")).toBe(true);
  });

  it("ignores markers with invalid JSON or no end marker", () => {
    expect(parseComponent("% anchor:component mlp {oops}\n% anchor:end")).toEqual([]);
    expect(parseComponent('% anchor:component mlp {"layers":[1]}\nno end')).toEqual([]);
  });

  it.each([
    [[3, 4, 4, 2], false, true],
    [[2, 3], true, false],
    [[1], false, true],
    [[4, 8, 8, 8, 1], true, true],
  ])("lowers %j (bias=%s, labels=%s) to one node per neuron", (layers, bias, labels) => {
    const doc = buildDoc(wrap(generateMlp({ layers, bias, labels })), approxMeasurer);
    expect(doc.diagram.diagnostics.filter((d) => d.severity !== "info")).toEqual([]);
    expect(doc.diagram.items.filter((i) => i.type === "opaque")).toEqual([]);
    const names = [...doc.diagram.names.keys()];
    const neurons = names.filter((n) => /^n\d+-\d+$/.test(n));
    expect(neurons).toHaveLength(layers.reduce((a, b) => a + b, 0));
    if (bias) expect(names.filter((n) => /^b\d+$/.test(n))).toHaveLength(layers.length - 1);
    const edges = doc.diagram.items.filter((i) => i.type === "edge").length;
    let expected = 0;
    for (let l = 0; l < layers.length - 1; l++) expected += layers[l] * layers[l + 1] + (bias ? layers[l + 1] : 0);
    expect(edges).toBe(expected);
  });

  it("centres every layer on the same horizontal line", () => {
    const doc = buildDoc(wrap(generateMlp({ layers: [3, 4] })), approxMeasurer);
    const ys = (l: number, k: number) => [...Array(k)].map((_, i) => doc.scene.nodes.get(doc.diagram.names.get(`n${l}-${i + 1}`)!)!.center.y);
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(mean(ys(1, 3))).toBeCloseTo(mean(ys(2, 4)), 6);
  });

  it("sanitises parameters", () => {
    const p = normalizeMlp({ layers: [0, 100], spacing: -1, color: "red}\\evil" });
    expect(p.layers).toEqual([1, 32]);
    expect(p.spacing).toBe(0.5);
    expect(p.color).toBe("redevil");
  });
});

