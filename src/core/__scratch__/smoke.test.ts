import { it } from "vitest";
import { parseAndLower } from "../tikz/lower";
import { layout } from "../layout/layout";
import { approxMeasurer } from "../layout/measure-approx";
it("smoke", () => {
  const src = String.raw`\tikzset{block/.style={draw, fill=blue!10, minimum width=2cm, minimum height=1cm}}
\begin{tikzpicture}[node distance=1.5cm, >=Stealth]
  \node[block] (a) {Input};
  \node[block, right=1.5cm of a] (b) {Hidden};
  \node[block, below=of b] (c) {Out};
  \draw[->] (a) -- (b);
  \draw[->] (b) to[bend left] node[above] {w} (c);
  \draw (0,0) circle (1);
\end{tikzpicture}`;
  const { diagram } = parseAndLower(src);
  const sc = layout(diagram, approxMeasurer);
  for (const i of sc.items) console.log(i.kind, i.id, i.kind === "node" ? `c=(${(i.center.x/28.45).toFixed(2)},${(i.center.y/28.45).toFixed(2)})cm hw=${(i.hw/28.45).toFixed(2)} draw=${i.style.draw} fill=${i.style.fill}` : `${i.cmds.length} cmds tips=${i.tips.length} stroke=${i.style.draw}`);
});
