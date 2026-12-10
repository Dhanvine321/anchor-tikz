import { Figure, type FigNode } from "./figure";
import { renderCodeLines } from "./code-view";
import { SectionHeading } from "./marks";
import { Reveal, TypeLines } from "./reveal";

/*
 * One diagram, two files. Positions follow from Anchor's version (node distance 7mm,
 * border to border), and the "other editor" file is that same picture flattened to absolute
 * coordinates, shifted to an arbitrary canvas origin, as exporters typically do.
 */
const H = 0.8;
const NODES: FigNode[] = [
  { id: "x", label: "$x$", x: 0, y: 0, w: 0.8, h: H },
  { id: "lin1", label: "Linear", x: 1.8, y: 0, w: 1.4, h: H },
  { id: "relu", label: "ReLU", x: 3.9, y: 0, w: 1.4, h: H },
  { id: "lin2", label: "Linear", x: 6.0, y: 0, w: 1.4, h: H },
  { id: "yhat", label: "$\\hat{y}$", x: 7.8, y: 0, w: 0.8, h: H },
  { id: "loss", label: "$\\mathcal{L}$", x: 7.8, y: -1.5, w: 0.8, h: H },
  { id: "y", label: "$y$", x: 6.3, y: -1.5, w: 0.8, h: H },
];
const EDGES: Array<[string, string]> = [
  ["x", "lin1"],
  ["lin1", "relu"],
  ["relu", "lin2"],
  ["lin2", "yhat"],
  ["yhat", "loss"],
  ["y", "loss"],
];

const OX = 3.17;
const OY = 1.42;
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

function absoluteVersion(): string {
  const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));
  const lines = ["\\begin{tikzpicture}"];
  for (const n of NODES) {
    lines.push(
      `\\node[draw,rounded corners=2pt,minimum width=${n.w}cm,minimum height=${H}cm] at (${f2(n.x + OX)},${f2(n.y + OY)}) {${n.label}};`,
    );
  }
  for (const [a, b] of EDGES) {
    const p = byId[a];
    const q = byId[b];
    // Endpoints frozen at the borders: move a node and these arrows stay behind.
    const horizontal = p.y === q.y;
    const s = horizontal ? { x: p.x + Math.sign(q.x - p.x) * (p.w / 2), y: p.y } : { x: p.x, y: p.y - H / 2 };
    const t = horizontal ? { x: q.x - Math.sign(q.x - p.x) * (q.w / 2), y: q.y } : { x: q.x, y: q.y + H / 2 };
    lines.push(`\\draw[->,line width=0.4pt] (${f2(s.x + OX)},${f2(s.y + OY)}) -- (${f2(t.x + OX)},${f2(t.y + OY)});`);
  }
  lines.push("\\end{tikzpicture}");
  return lines.join("\n");
}

const ANCHOR_VERSION = `\\tikzset{
  layer/.style={draw, rounded corners=2pt,
    minimum width=14mm, minimum height=8mm},
  io/.style={layer, minimum width=8mm},
}
\\begin{tikzpicture}[node distance=7mm]
  \\node[io] (x) {$x$};
  \\node[layer, right=of x] (lin1) {Linear};
  \\node[layer, right=of lin1] (relu) {ReLU};
  \\node[layer, right=of relu] (lin2) {Linear};
  \\node[io, right=of lin2] (yhat) {$\\hat{y}$};
  \\node[io, below=of yhat] (loss) {$\\mathcal{L}$};
  \\node[io, left=of loss] (y) {$y$};
  \\draw[->] (x) edge (lin1) (lin1) edge (relu)
    (relu) edge (lin2) (lin2) edge (yhat)
    (yhat) edge (loss) (y) edge (loss);
\\end{tikzpicture}`;

export function Problem() {
  const other = absoluteVersion();
  // Every number in the file, units included (so rounded corners=2pt counts too).
  const magicOther = (other.match(/\d+(?:\.\d+)?/g) ?? []).length;
  const linesOther = other.split("\n").length;
  const linesAnchor = ANCHOR_VERSION.split("\n").length;

  return (
    <section id="problem" aria-labelledby="problem-title">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
        <SectionHeading
          id="problem-title"
          num={1}
          eyebrow="The problem"
          title={
            <>
              Same diagram. <span className="text-accent-ink">Very</span> different files.
            </>
          }
          lede="Most visual editors export a snapshot of where things happened to be. Anchor records why they're there: what's next to what, which anchor an arrow leaves from, which style a block shares."
        />

        <Reveal className="mx-auto mb-10 max-w-3xl rounded-lg border border-rule bg-paper px-4 py-6 sm:px-8">
          <Figure
            nodes={NODES}
            edges={EDGES}
            view={{ x: -0.7, y: -2.2, w: 9.2, h: 2.9 }}
            fontSize={2.2}
            title="A small neural-network diagram: x, Linear, ReLU, Linear, y-hat in a row, with the loss below y-hat and the target y to its left."
          />
          <p className="mt-4 text-center font-serif text-[0.95rem] text-ink-2 italic">
            <span className="mr-2 font-mono text-xs text-muted not-italic">Fig. 2</span>
            Both files below compile to exactly this.
          </p>
        </Reveal>

        <div className="grid gap-6 lg:grid-cols-2">
          <Reveal className="min-w-0">
            <div className="h-full overflow-hidden rounded-lg border border-rule bg-code-bg">
              <div className="flex items-center justify-between border-b border-rule bg-paper-2 px-4 py-2.5">
                <h3 className="text-sm font-medium text-ink-2">Other editors</h3>
                <span className="flex items-center gap-2 font-mono text-xs text-ink-2">
                  <span>{linesOther} lines</span>
                  <span className="h-3 w-px bg-rule" aria-hidden />
                  <span className="text-accent-ink">{magicOther} numbers</span>
                </span>
              </div>
              <pre className="max-h-[26rem] overflow-auto py-3 font-mono text-[11px] leading-[1.75] text-ink-2">
                <TypeLines className="block min-w-max pr-4" lines={renderCodeLines(other)} />
              </pre>
              <ul className="space-y-1.5 border-t border-rule px-4 py-3 text-[13px] text-ink-2">
                <li>✗ Move one block and every coordinate after it is wrong.</li>
                <li>✗ Arrows have fixed endpoints; they don&rsquo;t follow anything.</li>
                <li>✗ The same five options, copied onto every line.</li>
              </ul>
            </div>
          </Reveal>
          <Reveal className="min-w-0" delay={0.12}>
            <div className="h-full overflow-hidden rounded-lg border border-ink/70 bg-code-bg shadow-[0_0_0_3px_var(--accent-soft)]">
              <div className="flex items-center justify-between border-b border-rule bg-paper-2 px-4 py-2.5">
                <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
                  <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                  Anchor
                </h3>
                <span className="flex items-center gap-2 font-mono text-xs text-ink-2">
                  <span>{linesAnchor} lines</span>
                  <span className="h-3 w-px bg-rule" aria-hidden />
                  <span className="text-accent-ink">0 coordinates</span>
                </span>
              </div>
              <pre className="max-h-[26rem] overflow-auto py-3 font-mono text-[11px] leading-[1.75]">
                <TypeLines className="block min-w-max pr-4" lines={renderCodeLines(ANCHOR_VERSION)} />
              </pre>
              <ul className="space-y-1.5 border-t border-rule px-4 py-3 text-[13px] text-ink-2">
                <li>
                  <span className="text-accent-ink">✓</span> Named nodes, placed <code className="font-mono text-[12px]">right=of</code> each other.
                </li>
                <li>
                  <span className="text-accent-ink">✓</span> Edges connect nodes, so they follow when things move.
                </li>
                <li>
                  <span className="text-accent-ink">✓</span> Two shared styles. Change the look in one place.
                </li>
              </ul>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
