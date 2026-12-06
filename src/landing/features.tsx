import type { ReactNode } from "react";
import { SectionHeading } from "./marks";
import { FxInView, Reveal } from "./reveal";

/* Each illustration is a 200×120 SVG animated with CSS only (see landing.css), so it costs
   no JavaScript and freezes on a meaningful frame under prefers-reduced-motion. */

const mono = { fontFamily: "var(--font-mono)" } as const;
const serif = { fontFamily: "var(--font-serif)" } as const;

function Box({ x, y, w = 44, h = 26, label, className = "fill-paper" }: { x: number; y: number; w?: number; h?: number; label?: string; className?: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={3} className={className} stroke="var(--ink)" strokeWidth={1.3} />
      {label && (
        <text x={x + w / 2} y={y + h / 2 + 4.5} textAnchor="middle" fontSize={13} fontStyle="italic" style={serif} fill="var(--ink)">
          {label}
        </text>
      )}
    </g>
  );
}

function Arrow({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const L = 6;
  const W = 4;
  const bx = x2 - Math.cos(a) * L;
  const by = y2 - Math.sin(a) * L;
  return (
    <g stroke="var(--ink)" strokeWidth={1.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <path d={`M${bx - Math.sin(a) * W} ${by + Math.cos(a) * W} L${x2} ${y2} L${bx + Math.sin(a) * W} ${by - Math.cos(a) * W}`} />
    </g>
  );
}

const Dot = ({ x, y }: { x: number; y: number }) => (
  <circle cx={x} cy={y} r={3} fill="var(--accent)" stroke="var(--paper)" strokeWidth={1.2} />
);

function IllSemantic() {
  return (
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      <g style={mono} fontSize={10.5}>
        <g className="fx-old fx">
          <text x={16} y={46} fill="var(--ink-2)">
            {"\\node at (3.2,1.7) {B};"}
          </text>
          <line x1={14} y1={42} x2={178} y2={42} pathLength={1} className="fx-strike" stroke="var(--accent)" strokeWidth={1.4} />
        </g>
        <g className="fx-new fx">
          <text x={16} y={80} fill="var(--ink)">
            <tspan fill="var(--tok-command)">\node</tspan>[<tspan fill="var(--tok-option)">right</tspan>=
            <tspan fill="var(--tok-number)">1.5cm</tspan> <tspan fill="var(--tok-option)">of</tspan>{" "}
            <tspan fill="var(--tok-name)">a</tspan>] (<tspan fill="var(--tok-name)">b</tspan>)
          </text>
        </g>
      </g>
    </svg>
  );
}

function IllEdges() {
  return (
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      <Box x={26} y={47} label="a" />
      <g className="fx fx-follow">
        <Arrow x1={70} y1={60} x2={120} y2={60} />
      </g>
      <g className="fx fx-bob">
        <Box x={120} y={47} label="b" />
        <Dot x={120} y={60} />
      </g>
      <Dot x={70} y={60} />
    </svg>
  );
}

function IllExisting() {
  return (
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      <g style={mono} fontSize={10}>
        <text x={14} y={30} fill="var(--tok-comment)">% your file, untouched</text>
        {/* Monospace at 10px advances 6px per character, so the columns line up. */}
        <text x={14} y={52} fill="var(--ink)">
          <tspan fill="var(--tok-command)">\node</tspan>[box, <tspan fill="var(--tok-option)">right</tspan>=
        </text>
        <text x={116} y={52} className="fx-flip-a" fill="var(--accent-ink)">
          1.5
        </text>
        <text x={116} y={52} className="fx-flip-b" fill="var(--accent-ink)">
          2.1
        </text>
        <text x={134} y={52} fill="var(--ink)">
          cm of a]
        </text>
        <text x={14} y={74} fill="var(--ink-2)">
          \pic{'{'}my-macro{'}'};
        </text>
        <line x1={14} y1={78} x2={112} y2={78} stroke="var(--muted)" strokeDasharray="2 2" strokeWidth={1} />
        <text x={118} y={76} fontSize={8.5} fill="var(--muted)">
          raw, kept
        </text>
      </g>
      <g className="fx-slide">
        <rect x={130} y={88} width={26} height={16} rx={2} fill="var(--paper)" stroke="var(--ink)" strokeWidth={1.2} />
      </g>
      <rect x={84} y={88} width={26} height={16} rx={2} fill="var(--paper)" stroke="var(--ink)" strokeWidth={1.2} />
    </svg>
  );
}

function IllStyles() {
  return (
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      <g style={mono} fontSize={10}>
        <text x={16} y={26} fill="var(--ink)">
          <tspan fill="var(--tok-name)">block</tspan>/.style={"{"}fill=
        </text>
        <rect x={121} y={16} width={22} height={13} rx={2} className="fx-fill" stroke="var(--ink)" strokeWidth={1} />
        <text x={147} y={26} fill="var(--ink)">
          {"}"}
        </text>
      </g>
      <path d="M132 32 L132 44 M42 44 L172 44 M42 44 L42 56 M107 44 L107 56 M172 44 L172 56" stroke="var(--muted)" strokeWidth={0.9} strokeDasharray="2 2" fill="none" />
      <Box x={20} y={58} label="" className="fx-fill" />
      <Box x={85} y={58} label="" className="fx-fill" />
      <Box x={150} y={58} w={44} label="" className="fx-fill" />
      <g style={mono} fontSize={9} fill="var(--muted)">
        <text x={42} y={102} textAnchor="middle">block</text>
        <text x={107} y={102} textAnchor="middle">block</text>
        <text x={172} y={102} textAnchor="middle">block</text>
      </g>
    </svg>
  );
}

function IllTemplates() {
  const layers = [
    [36, 60, 84],
    [30, 50, 70, 90],
    [48, 72],
  ];
  const xs = [52, 100, 148];
  const wires: Array<[number, number, number, number]> = [];
  for (let l = 0; l < layers.length - 1; l++)
    for (const a of layers[l]) for (const b of layers[l + 1]) wires.push([xs[l], a, xs[l + 1], b]);
  return (
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      {wires.map(([x1, y1, x2, y2], i) => (
        <line
          key={i}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          pathLength={1}
          className="fx-wire"
          stroke="var(--ink-2)"
          strokeWidth={0.7}
          style={{ animationDelay: `${(i % 12) * 60}ms` }}
        />
      ))}
      {layers.map((ys, l) =>
        ys.map((y) => (
          <circle key={`${l}-${y}`} cx={xs[l]} cy={y} r={7.5} fill={l === 2 ? "var(--accent-soft)" : "var(--paper)"} stroke="var(--ink)" strokeWidth={1.3} />
        )),
      )}
    </svg>
  );
}

function IllSketch() {
  return (
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      <g className="fx-sketch" stroke="var(--ink-2)" strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M24 44 C 40 41, 58 46, 70 43 C 72 54, 69 63, 71 72 C 55 74, 40 71, 25 73 C 22 62, 26 53, 24 44 Z" />
        <path d="M74 58 C 92 55, 108 62, 124 57 M116 51 L125 57 L116 63" />
        <path d="M128 45 C 145 42, 160 47, 176 44 C 178 55, 175 64, 177 73 C 160 75, 144 72, 129 74 C 126 63, 130 54, 128 45 Z" />
      </g>
      <g className="fx-clean">
        <rect x={24} y={44} width={47} height={29} rx={3} fill="var(--paper)" stroke="var(--ink)" strokeWidth={1.3} />
        <rect x={128} y={44} width={48} height={29} rx={3} fill="var(--paper)" stroke="var(--ink)" strokeWidth={1.3} />
        <Arrow x1={71} y1={58.5} x2={128} y2={58.5} />
        <Dot x={71} y={58.5} />
        <Dot x={128} y={58.5} />
      </g>
      <text x={100} y={100} textAnchor="middle" style={mono} fontSize={9} fill="var(--muted)">
        photo → semantic TikZ
      </text>
    </svg>
  );
}

const FEATURES: Array<{ title: string; body: ReactNode; ill: ReactNode; badge?: string }> = [
  {
    title: "Semantic code",
    body: (
      <>
        Named nodes, <code className="font-mono text-[0.85em]">right=of</code> placement and anchors. The TikZ a
        careful human writes, not a coordinate dump.
      </>
    ),
    ill: <IllSemantic />,
  },
  {
    title: "Edges that stick",
    body: "Arrows attach to nodes and anchors, so they reroute when a node moves. Drop an endpoint on a node to connect it.",
    ill: <IllEdges />,
  },
  {
    title: "Edit your existing TikZ",
    body: "Paste hand-written code. A drag changes only the characters of that relationship. Anything Anchor doesn't understand is kept verbatim.",
    ill: <IllExisting />,
  },
  {
    title: "Shared styles",
    body: (
      <>
        Repeated options become <code className="font-mono text-[0.85em]">\tikzset</code> styles. Edit one and every
        node that uses it updates.
      </>
    ),
    ill: <IllStyles />,
  },
  {
    title: "Templates",
    body: "Neural networks first (MLP, CNN, Transformer, RNN), plus flowcharts, commutative diagrams and physics. Parametric and re-editable.",
    ill: <IllTemplates />,
  },
  {
    title: "Sketch-to-TikZ with AI",
    body: "Snap a whiteboard sketch or describe a figure. The result opens in the editor, cleaned up and ready to drag.",
    ill: <IllSketch />,
    badge: "bring your own key",
  },
];

export function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-16 border-t border-rule">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
        <SectionHeading
          id="features-title"
          num={2}
          eyebrow="Features"
          title={
            <>
              A canvas that thinks in <em className="italic">relationships</em>.
            </>
          }
          lede="Everything you do on the canvas is written down the way you'd say it: next to, below, aligned with, the same style as."
        />
        <FxInView className="grid overflow-hidden rounded-lg border border-rule bg-rule [gap:1px] sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <li key={f.title} className="bg-paper" data-fx-card>
              <Reveal delay={(i % 3) * 0.06} className="flex h-full flex-col">
                {/* Phones: a shorter figure; sm+ keeps the 5:3 figure. */}
                <div className="paper-grid relative h-40 border-b border-rule bg-paper-2/40 sm:h-auto sm:aspect-[5/3]">
                  <span className="absolute top-3 left-3.5 font-mono text-[10.5px] text-ink-2">Fig. 3{"abcdef"[i]}</span>
                  {f.ill}
                </div>
                <div className="flex flex-1 flex-col p-4 sm:p-6">
                  <h3 className="flex flex-wrap items-center gap-2 text-[1.05rem] font-semibold text-ink">
                    {f.title}
                    {f.badge && (
                      <span className="rounded-full border border-accent-ink/40 bg-accent-soft px-2 py-0.5 font-mono text-[10px] font-normal text-accent-ink">
                        {f.badge}
                      </span>
                    )}
                  </h3>
                  <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">{f.body}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </FxInView>
      </div>
    </section>
  );
}
