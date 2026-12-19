import { describe, expect, it } from "vitest";
import { buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import type { IRNode } from "@/core/ir";
import { fromStyles, styleUsage } from "@/core/ops/inherited";

const SRC = String.raw`\begin{tikzpicture}[base/.style={draw, rounded corners, minimum width=2cm}, box/.style={base, fill=yellow}, plain/.style={draw}]
  \node[box] (a) at (0,0) {A};
  \node[box, fill=red] (b) at (3,0) {B};
  \node[plain] (c) at (6,0) {C};
\end{tikzpicture}`;
const d = buildDoc(SRC, approxMeasurer);
const node = (name: string) => d.byId.get(d.diagram.names.get(name)!) as IRNode;

describe("Properties: values from styles", () => {
  it("finds a value in the node's style", () => {
    expect(fromStyles(d, node("a"), ["fill"])).toEqual({ key: "fill", value: "yellow", style: "box" });
  });
  it("follows styles used inside styles, and names the node's own style", () => {
    expect(fromStyles(d, node("a"), ["rounded corners", "sharp corners"])).toEqual({ key: "rounded corners", value: "", style: "box" });
    expect(fromStyles(d, node("a"), ["minimum width"])?.value).toBe("2cm");
  });
  it("nothing when no style sets it", () => {
    expect(fromStyles(d, node("c"), ["fill"])).toBeUndefined();
  });
});

describe("Styles tab: uses", () => {
  it("counts objects that use a style through another style", () => {
    expect(styleUsage(d, "base")).toEqual({ total: 2, via: ["box"] });
  });
  it("direct uses", () => {
    expect(styleUsage(d, "box")).toEqual({ total: 2, via: [] });
    expect(styleUsage(d, "plain")).toEqual({ total: 1, via: [] });
  });
});
