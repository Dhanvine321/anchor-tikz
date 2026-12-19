import { describe, expect, it } from "vitest";
import { applyEdits, buildDoc } from "@/core/document";
import { approxMeasurer } from "@/core/layout/measure-approx";
import { cleanEdits } from "@/core/codegen/clean";

const build = (s: string) => buildDoc(s, approxMeasurer);
const clean = (s: string) => applyEdits(s, cleanEdits(build(s)));
const CM = 28.45274;
const centres = (s: string) =>
  [...build(s).scene.nodes.values()].filter((n) => !n.isLabel).map((n) => `${n.text}@${(n.center.x / CM).toFixed(2)},${(n.center.y / CM).toFixed(2)}`).sort();

describe("Make it clean never loses code", () => {
  it("keeps full-line and trailing comments", () => {
    const src = String.raw`\begin{tikzpicture}
  % TODO keep this
  \node[draw, minimum width=2cm] at (0,0) {Input};
  \node[draw, minimum width=2cm] (b) at (4,0) {Encoder}; % trailing
  % before the arrow
  \draw[->] (0,-1) -- (4,-1);
  % at the end
\end{tikzpicture}`;
    const out = clean(src);
    expect(out).toContain("% TODO keep this");
    expect(out).toMatch(/\{Encoder\}; % trailing/);
    expect(out).toContain("% before the arrow");
    expect(out).toContain("% at the end");
    // the comment stays right above the node it was written for
    expect(out).toMatch(/% TODO keep this\n\s*\\node[^\n]*\{Input\}/);
    expect(clean(out)).toBe(out);
  });

  it("a node with a comment inside its statement is kept as written", () => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw, % the outline
        fill=red] (a) at (0,0) {A};
\end{tikzpicture}`;
    expect(clean(src)).toContain("% the outline");
    expect(clean(src)).toContain("fill=red] (a) at (0,0) {A};");
  });

  it("keeps a scope wrapper and its shift instead of baking it into nodes", () => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \begin{scope}[xshift=7cm]
    \node[draw] (b) at (0,0) {B};
    \draw plot coordinates {(0,0) (1,1)};
  \end{scope}
\end{tikzpicture}`;
    const out = clean(src);
    expect(out).toContain("\\begin{scope}[xshift=7cm]");
    expect(out).toContain("\\node[draw] (b) at (0,0) {B};");
    expect(out).not.toMatch(/\(b\) at \(7/);
    expect(centres(out)).toEqual(centres(src));
  });

  it("keeps raw blocks in place: nothing is moved above or below them", () => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] (a) at (0,0) {A};
  \draw[->] (a) -- (2,0);
  \begin{axis}[width=4cm]
    \addplot {x^2};
  \end{axis}
  \node[draw] (c) at (0,-2) {C};
\end{tikzpicture}`;
    const out = clean(src);
    const iDraw = out.indexOf("\\draw[->]");
    const iAxis = out.indexOf("\\begin{axis}");
    const iC = out.indexOf("{C};");
    expect(iDraw).toBeGreaterThan(-1);
    expect(iDraw).toBeLessThan(iAxis);
    expect(iAxis).toBeLessThan(iC);
    expect(out).toContain("\\begin{axis}[width=4cm]\n    \\addplot {x^2};\n  \\end{axis}");
  });

  it("keeps a \\foreach body's indentation", () => {
    const src = String.raw`\begin{tikzpicture}
  \foreach \i in {1,2,3} {
    \node[draw] at (\i,0) {\i};
    \draw (\i,0) -- (\i,1);
  }
\end{tikzpicture}`;
    const out = clean(src);
    expect(out).toContain("  \\foreach \\i in {1,2,3} {\n    \\node[draw] at (\\i,0) {\\i};\n    \\draw (\\i,0) -- (\\i,1);\n  }");
  });

  it("leaves a \\tikzset inside the picture where it is", () => {
    const src = String.raw`\begin{tikzpicture}
  \tikzset{box/.style={draw, fill=yellow}}
  \node[box] (a) at (0,0) {A};
  \node[box] (b) at (3,0) {B};
\end{tikzpicture}`;
    const out = clean(src);
    expect(out.indexOf("\\tikzset")).toBeGreaterThan(out.indexOf("\\begin{tikzpicture}"));
    expect(out).toContain("\\tikzset{box/.style={draw, fill=yellow}}");
  });

  it("leaves a \\tikzset before the picture untouched, comments and all", () => {
    const src = String.raw`\tikzset{
  box/.style={draw}, % my box
}
\begin{tikzpicture}
  \node[box] (a) at (0,0) {A};
\end{tikzpicture}`;
    const out = clean(src);
    expect(out.startsWith("\\tikzset{\n  box/.style={draw}, % my box\n}\n")).toBe(true);
  });

  it("doesn't add node distance or on grid to the picture", () => {
    const src = String.raw`\begin{tikzpicture}
  \node[draw] at (0,0) {A};
  \node[draw] at (2.5,0) {B};
  \node[draw] at (5,0) {C};
\end{tikzpicture}`;
    const out = clean(src);
    expect(out).toMatch(/\\begin\{tikzpicture\}\n/);
    expect(out).toContain("\\node[draw, right=2.5cm of a, on grid] (b) {B};");
    expect(centres(out)).toEqual(centres(src));
    expect(clean(out)).toBe(out);
  });

  it("keeps the user's own picture options and styles in place", () => {
    const src = String.raw`\begin{tikzpicture}[node distance=1cm, box/.style={draw}, >=stealth]
  \node[box] (a) at (0,0) {A};
  \node[box, right=of a] (b) {B};
\end{tikzpicture}`;
    const out = clean(src);
    expect(out).toContain("\\begin{tikzpicture}[node distance=1cm, box/.style={draw}, >=stealth]");
    expect(out).not.toContain("\\tikzset");
  });
});
