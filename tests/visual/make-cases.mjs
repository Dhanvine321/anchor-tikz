// Writes tests/visual/cases/*.tikz. Each case starts with
//   % bbox: xmin ymin xmax ymax      (cm, the frame both renderers draw)
// Text is kept to single letters: glyph regions are masked during comparison.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "cases");
mkdirSync(dir, { recursive: true });

const pic = (opts, body) => `\\begin{tikzpicture}${opts ? `[${opts}]` : ""}\n${body.trim().split("\n").map((l) => `  ${l.trim()}`).join("\n")}\n\\end{tikzpicture}\n`;

const cases = {
  "01-rect-minimum-size": ["-1.5 -1 5 1", pic("", String.raw`
    \node[draw, minimum width=2cm, minimum height=1cm] at (0,0) {A};
    \node[draw, minimum size=1.5cm] at (3,0) {B};`)],
  "02-rect-inner-sep": ["-1 -1 5 1", pic("", String.raw`
    \node[draw, inner sep=6pt] at (0,0) {A};
    \node[draw, inner sep=0pt] at (2,0) {B};
    \node[draw] at (4,0) {C};`)],
  "03-circle": ["-1 -1 5 1", pic("", String.raw`
    \node[draw, circle] at (0,0) {A};
    \node[draw, circle, minimum size=1.4cm] at (2,0) {B};
    \node[draw, circle, inner sep=1pt] at (4,0) {C};`)],
  "04-ellipse": ["-1.5 -1 5 1", pic("", String.raw`
    \node[draw, ellipse, minimum width=2.4cm, minimum height=1.2cm] at (0,0) {A};
    \node[draw, ellipse] at (3,0) {B};`)],
  "05-diamond": ["-1.5 -1.5 5 1.5", pic("", String.raw`
    \node[draw, diamond, minimum size=2cm] at (0,0) {A};
    \node[draw, diamond] at (3,0) {B};`)],
  "06-positioning-right": ["-1.5 -1 8 1", pic("node distance=1cm", String.raw`
    \node[draw, minimum width=1.5cm, minimum height=1cm] (a) {A};
    \node[draw, minimum width=1.5cm, minimum height=1cm, right=1.5cm of a] (b) {B};
    \node[draw, minimum width=1.5cm, minimum height=1cm, right=of b] (c) {C};`)],
  "07-positioning-four-sides": ["-4 -3 4 3", pic("node distance=0.8cm", String.raw`
    \node[draw, minimum size=1cm] (c) {C};
    \node[draw, minimum size=1cm, above=of c] (n) {N};
    \node[draw, minimum size=1cm, below=of c] (s) {S};
    \node[draw, minimum size=1cm, left=1.2cm of c] (w) {W};
    \node[draw, minimum size=1cm, right=0.5cm of c] (e) {E};`)],
  "08-positioning-on-grid": ["-1 -3 5 1", pic("node distance=2cm, on grid", String.raw`
    \node[draw, minimum size=1cm] (a) {A};
    \node[draw, minimum width=2cm, minimum height=0.8cm, right=of a] (b) {B};
    \node[draw, circle, below=of a] (c) {C};`)],
  "09-positioning-diagonal": ["-1 -3 4.5 3", pic("node distance=1cm", String.raw`
    \node[draw, minimum size=1cm] (a) {A};
    \node[draw, minimum size=1cm, above right=of a] (b) {B};
    \node[draw, minimum size=1cm, below right=1.5cm of a] (c) {C};`)],
  "10-positioning-and": ["-1 -3 5 2.5", pic("", String.raw`
    \node[draw, minimum size=1cm] (a) {A};
    \node[draw, minimum size=1cm, below right=0.5cm and 2cm of a] (b) {B};
    \node[draw, minimum size=1cm, above left=0.3cm and 0.2cm of b] (c) {C};`)],
  "11-anchors": ["-1 -1.5 6 1.5", pic("", String.raw`
    \node[draw, minimum width=2cm, minimum height=1cm] (a) at (0,0) {A};
    \node[draw, circle, minimum size=1.2cm] (b) at (4,0) {B};
    \draw (a.north east) -- (b.south west);
    \draw (a.south east) -- (b.north west);
    \draw (a.30) -- (b.150);
    \draw (a.-60) -- (b.-120);`)],
  "12-edge-clipping": ["-1 -2 5 2", pic("", String.raw`
    \node[draw, minimum size=1cm] (a) at (0,0) {A};
    \node[draw, circle, minimum size=1cm] (b) at (4,1.2) {B};
    \node[draw, minimum width=1.6cm, minimum height=0.8cm] (c) at (3.5,-1.3) {C};
    \draw (a) -- (b);
    \draw (a) -- (c);
    \draw (b) -- (c);`)],
  "13-edge-orthogonal": ["-1 -2.5 5 1", pic("", String.raw`
    \node[draw, minimum size=1cm] (a) at (0,0) {A};
    \node[draw, minimum size=1cm] (b) at (3.5,-1.8) {B};
    \node[draw, minimum size=1cm] (c) at (3.5,0) {C};
    \draw (a) |- (b);
    \draw (c) -| (b);`)],
  "14-edge-bend": ["-1 -1.5 5 1.5", pic("", String.raw`
    \node[draw, circle, minimum size=0.8cm] (a) at (0,0) {A};
    \node[draw, circle, minimum size=0.8cm] (b) at (4,0) {B};
    \draw (a) to[bend left] (b);
    \draw (a) to[bend right=45] (b);
    \draw (a) to (b);`)],
  "15-edge-out-in": ["-1 -1.5 5 2", pic("", String.raw`
    \node[draw, minimum size=0.8cm] (a) at (0,0) {A};
    \node[draw, minimum size=0.8cm] (b) at (4,0) {B};
    \draw (a) to[out=90, in=90] (b);
    \draw (a) to[out=-45, in=-135, looseness=1.5] (b);`)],
  "16-tip-default": ["-0.5 -1 5 1", pic("", String.raw`
    \draw[->] (0,0.5) -- (4,0.5);
    \draw[<->] (0,0) -- (4,0);
    \draw[->, thick] (0,-0.5) -- (4,-0.5);`)],
  "17-tip-meta": ["-0.5 -1.2 5 1.2", pic("", String.raw`
    \draw[-Stealth] (0,0.9) -- (4,0.9);
    \draw[-Latex] (0,0.3) -- (4,0.3);
    \draw[-To] (0,-0.3) -- (4,-0.3);
    \draw[-Triangle] (0,-0.9) -- (4,-0.9);`)],
  "18-tip-bar-circle-open": ["-0.5 -1 5 1", pic("", String.raw`
    \draw[|-|] (0,0.6) -- (4,0.6);
    \draw[-{Circle}] (0,0) -- (4,0);
    \draw[-{Stealth[open]}] (0,-0.6) -- (4,-0.6);`)],
  "19-tip-length-width": ["-0.5 -1 5 1", pic("", String.raw`
    \draw[-{Stealth[length=3mm, width=2mm]}] (0,0.4) -- (4,0.4);
    \draw[-{Latex[length=4mm]}, thick] (0,-0.4) -- (4,-0.4);`)],
  "20-line-widths": ["-0.5 -0.5 5 3.5", pic("", String.raw`
    \draw[ultra thin] (0,3) -- (4,3);
    \draw[very thin] (0,2.5) -- (4,2.5);
    \draw[thin] (0,2) -- (4,2);
    \draw[semithick] (0,1.5) -- (4,1.5);
    \draw[thick] (0,1) -- (4,1);
    \draw[very thick] (0,0.5) -- (4,0.5);
    \draw[ultra thick] (0,0) -- (4,0);`)],
  "21-line-width-explicit": ["-0.5 -0.5 5 1.5", pic("", String.raw`
    \draw[line width=2pt] (0,1) -- (4,1);
    \draw[line width=0.5mm] (0,0.5) -- (4,0.5);
    \draw[line width=3pt] (0,0) rectangle (1,0.6);`)],
  "22-dashes": ["-0.5 -0.5 5 2.5", pic("", String.raw`
    \draw[dashed] (0,2) -- (4,2);
    \draw[densely dashed] (0,1.5) -- (4,1.5);
    \draw[loosely dashed] (0,1) -- (4,1);
    \draw[dotted] (0,0.5) -- (4,0.5);
    \draw[dash dot] (0,0) -- (4,0);`)],
  "23-colours": ["-1 -1 7 1", pic("", String.raw`
    \node[draw=red!50!black, fill=blue!30, minimum size=1cm] at (0,0) {A};
    \node[draw=green!60!black, fill=yellow!40, minimum size=1cm, very thick] at (2,0) {B};
    \node[fill=orange, minimum size=1cm] at (4,0) {C};
    \draw[blue, thick] (5,-0.5) -- (6,0.5);`)],
  "24-opacity": ["-1 -1 3 1.5", pic("", String.raw`
    \fill[red, fill opacity=0.5] (0,0) circle (0.8);
    \fill[blue, fill opacity=0.5] (1,0) circle (0.8);
    \draw[opacity=0.4, line width=3pt] (-0.5,1.2) -- (2,1.2);`)],
  "25-scope-shift-scale": ["-0.5 -0.5 6 3", pic("", String.raw`
    \draw (0,0) rectangle (1,1);
    \begin{scope}[shift={(2,0.5)}]
      \draw (0,0) rectangle (1,1);
    \end{scope}
    \begin{scope}[xshift=4cm, scale=1.5]
      \draw (0,0) rectangle (1,1);
    \end{scope}`)],
  "26-rounded-corners": ["-1.5 -1 5 1", pic("", String.raw`
    \node[draw, rounded corners, minimum width=2cm, minimum height=1cm] at (0,0) {A};
    \node[draw, rounded corners=6pt, minimum width=2cm, minimum height=1cm] at (3,0) {B};`)],
  "27-path-rect-circle-ellipse": ["-0.5 -1.5 7 1.5", pic("", String.raw`
    \draw (0,-1) rectangle (2,1);
    \draw (3.5,0) circle (1);
    \draw (5.8,0) ellipse (0.8 and 1.2);`)],
  "28-arc": ["-1.5 -1.5 4 1.5", pic("", String.raw`
    \draw (1,0) arc (0:270:1);
    \draw (3,0) arc[start angle=0, end angle=180, radius=0.5];`)],
  "29-grid": ["-0.5 -0.5 4.5 3.5", pic("", String.raw`
    \draw[step=1cm, gray] (0,0) grid (4,3);
    \draw[thick] (0,0) -- (4,3);`)],
  "30-bezier": ["-0.5 -1.5 5 2", pic("", String.raw`
    \draw (0,0) .. controls (1,2) and (3,-2) .. (4,0);
    \draw[thick] (0,-1) .. controls (2,0) .. (4,-1);`)],
  "31-foreach": ["-0.5 -1 6 1", pic("", String.raw`
    \foreach \x in {0,...,4} \draw (\x*1.2,0) circle (0.4);
    \foreach \x in {0,1,2} \draw (\x*2.4,-0.8) -- (\x*2.4+1,-0.8);`)],
  "32-labels": ["-1.5 -1.5 1.5 1.5", pic("", String.raw`
    \node[draw, minimum size=1cm, label={[draw]above:L}, label={[draw]right:R}] {A};`)],
  "33-edge-labels": ["-1 -1 5 1.2", pic("", String.raw`
    \node[draw, minimum size=0.8cm] (a) at (0,0) {A};
    \node[draw, minimum size=0.8cm] (b) at (4,0) {B};
    \draw[->] (a) -- node[draw, above] {w} (b);`)],
  "34-fill-filldraw": ["-0.5 -0.5 6 1.5", pic("", String.raw`
    \fill[gray!40] (0,0) rectangle (1,1);
    \filldraw[fill=green!30, draw=black, thick] (2,0) rectangle (3,1);
    \filldraw[fill=red!20] (4.5,0.5) circle (0.5);`)],
  "35-block-diagram": ["-1.5 -2.5 9.5 1", pic("node distance=1.2cm, >=Stealth", String.raw`
    \node[draw, minimum width=1.6cm, minimum height=0.9cm, fill=blue!10] (in) {X};
    \node[draw, minimum width=1.6cm, minimum height=0.9cm, fill=blue!10, right=of in] (h) {H};
    \node[draw, circle, minimum size=0.9cm, right=of h] (s) {S};
    \node[draw, minimum width=1.6cm, minimum height=0.9cm, fill=red!10, below=of h] (fb) {F};
    \draw[->] (in) -- (h);
    \draw[->] (h) -- (s);
    \draw[->] (s) |- (fb);
    \draw[->] (fb) -| (in);`)],
  "36-relative-coords": ["-0.5 -0.5 5 2.5", pic("", String.raw`
    \draw (0,0) -- ++(1,0) -- ++(0,1) -- ++(1,1);
    \draw (3,0) -- +(1,0) -- +(1,1) -- cycle;`)],
};

for (const [name, [bbox, body]] of Object.entries(cases)) {
  writeFileSync(join(dir, `${name}.tikz`), `% bbox: ${bbox}\n${body}`);
}
console.log(`wrote ${Object.keys(cases).length} cases`);
