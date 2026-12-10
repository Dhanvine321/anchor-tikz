import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { FEATURED_TEMPLATES } from "@/lib/site";
import { SectionHeading } from "./marks";

/* Hand-drawn 240×150 SVG thumbnails in the house style: hairline ink, paper fills, one accent. */

const ink = "var(--ink)";
const serif = { fontFamily: "var(--font-serif)" } as const;
const sans = { fontFamily: "var(--font-sans)" } as const;
const mono = { fontFamily: "var(--font-mono)" } as const;

function Tip({ x, y, angle }: { x: number; y: number; angle: number }) {
  const a = (angle * Math.PI) / 180;
  const L = 5;
  const W = 3.2;
  const bx = x - Math.cos(a) * L;
  const by = y - Math.sin(a) * L;
  return (
    <path
      d={`M${bx - Math.sin(a) * W} ${by + Math.cos(a) * W} L${x} ${y} L${bx + Math.sin(a) * W} ${by - Math.cos(a) * W}`}
      fill="none"
      stroke={ink}
      strokeWidth={1.1}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

function Line({ x1, y1, x2, y2, tip = true }: { x1: number; y1: number; x2: number; y2: number; tip?: boolean }) {
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ink} strokeWidth={1.1} />
      {tip && <Tip x={x2} y={y2} angle={(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI} />}
    </g>
  );
}

function Mlp() {
  const sizes = [3, 4, 4, 2];
  const xs = [40, 93, 146, 199];
  const ys = sizes.map((n) => Array.from({ length: n }, (_, i) => 75 + (i - (n - 1) / 2) * 27));
  return (
    <svg viewBox="0 0 240 150" className="size-full" aria-hidden>
      {ys.slice(0, -1).flatMap((col, l) =>
        col.flatMap((y1, i) =>
          ys[l + 1].map((y2, j) => (
            <line key={`${l}-${i}-${j}`} x1={xs[l]} y1={y1} x2={xs[l + 1]} y2={y2} stroke="var(--ink-2)" strokeWidth={0.55} opacity={0.75} />
          )),
        ),
      )}
      {ys.map((col, l) =>
        col.map((y, i) => (
          <circle
            key={`${l}-${i}`}
            cx={xs[l]}
            cy={y}
            r={9}
            fill={l === 0 ? "var(--paper)" : l === 3 ? "var(--accent-soft)" : "var(--paper-2)"}
            stroke={ink}
            strokeWidth={1.2}
          />
        )),
      )}
      {ys[0].map((y, i) => (
        <text key={i} x={xs[0]} y={y + 4} textAnchor="middle" fontSize={10} fontStyle="italic" style={serif} fill={ink}>
          x{["₁", "₂", "₃"][i]}
        </text>
      ))}
      {ys[3].map((y, i) => (
        <text key={i} x={xs[3]} y={y + 4} textAnchor="middle" fontSize={10} fontStyle="italic" style={serif} fill={ink}>
          y{["₁", "₂"][i]}
        </text>
      ))}
    </svg>
  );
}

function Cuboid({ x, y, w, h, d, label }: { x: number; y: number; w: number; h: number; d: number; label: string }) {
  // Front face at (x, y), depth drawn up and to the right.
  const dx = d * 0.55;
  const dy = -d * 0.45;
  return (
    <g stroke={ink} strokeWidth={1.1} strokeLinejoin="round">
      <path d={`M${x} ${y} l${dx} ${dy} h${w} l${-dx} ${-dy} Z`} fill="var(--paper-3)" />
      <path d={`M${x + w} ${y} l${dx} ${dy} v${h} l${-dx} ${-dy} Z`} fill="var(--paper-2)" />
      <rect x={x} y={y} width={w} height={h} fill="var(--paper)" />
      <text x={x + w / 2} y={130} textAnchor="middle" fontSize={8} style={mono} fill="var(--ink-2)" stroke="none">
        {label}
      </text>
    </g>
  );
}

function Cnn() {
  return (
    <svg viewBox="0 0 240 150" className="size-full" aria-hidden>
      <Cuboid x={16} y={34} w={10} h={74} d={70} label="32×32×3" />
      <Line x1={72} y1={78} x2={92} y2={78} />
      <Cuboid x={96} y={50} w={18} h={52} d={50} label="16×16×32" />
      <Line x1={146} y1={78} x2={164} y2={78} />
      <Cuboid x={168} y={62} w={28} h={34} d={34} label="8×8×64" />
      <text x={82} y={70} textAnchor="middle" fontSize={7.5} style={sans} fill="var(--ink-2)">conv</text>
      <text x={155} y={70} textAnchor="middle" fontSize={7.5} style={sans} fill="var(--ink-2)">pool</text>
    </svg>
  );
}

function Transformer() {
  const boxes = [
    { y: 108, label: "Multi-Head Attention", fill: "var(--accent-soft)" },
    { y: 84, label: "Add & Norm", fill: "var(--paper-2)" },
    { y: 52, label: "Feed Forward", fill: "var(--paper)" },
    { y: 28, label: "Add & Norm", fill: "var(--paper-2)" },
  ];
  const x = 74;
  const w = 112;
  const h = 16;
  return (
    <svg viewBox="0 0 240 150" className="size-full" aria-hidden>
      <rect x={58} y={18} width={164} height={114} rx={6} fill="none" stroke="var(--ink-2)" strokeWidth={0.9} strokeDasharray="3 3" />
      <text x={50} y={78} textAnchor="end" fontSize={10} style={serif} fill={ink}>
        N×
      </text>
      <Line x1={130} y1={146} x2={130} y2={124} />
      {boxes.map((b) => (
        <g key={b.y}>
          <rect x={x} y={b.y} width={w} height={h} rx={3} fill={b.fill} stroke={ink} strokeWidth={1.1} />
          <text x={x + w / 2} y={b.y + 11} textAnchor="middle" fontSize={8.5} style={sans} fill={ink}>
            {b.label}
          </text>
        </g>
      ))}
      <Line x1={130} y1={108} x2={130} y2={100} />
      <Line x1={130} y1={84} x2={130} y2={68} />
      <Line x1={130} y1={52} x2={130} y2={44} />
      <Line x1={130} y1={28} x2={130} y2={8} />
      {/* residual connections */}
      <path d="M130 136 H212 V92 H186" fill="none" stroke="var(--accent)" strokeWidth={1.1} />
      <Tip x={186} y={92} angle={180} />
      <path d="M130 76 H212 V36 H186" fill="none" stroke="var(--accent)" strokeWidth={1.1} />
      <Tip x={186} y={36} angle={180} />
    </svg>
  );
}

function Flowchart() {
  return (
    <svg viewBox="0 0 240 150" className="size-full" aria-hidden style={sans}>
      <rect x={20} y={14} width={64} height={22} rx={11} fill="var(--paper)" stroke={ink} strokeWidth={1.1} />
      <text x={52} y={28.5} textAnchor="middle" fontSize={9} fill={ink}>Start</text>
      <Line x1={52} y1={36} x2={52} y2={52} />
      <rect x={20} y={52} width={64} height={24} rx={2} fill="var(--paper)" stroke={ink} strokeWidth={1.1} />
      <text x={52} y={67} textAnchor="middle" fontSize={9} fill={ink}>Train step</text>
      <Line x1={52} y1={76} x2={52} y2={90} />
      <path d="M52 90 L82 112 L52 134 L22 112 Z" fill="var(--accent-soft)" stroke={ink} strokeWidth={1.1} />
      <text x={52} y={115} textAnchor="middle" fontSize={8.5} fill={ink}>Done?</text>
      <Line x1={82} y1={112} x2={150} y2={112} />
      <text x={112} y={107} textAnchor="middle" fontSize={7.5} fill="var(--ink-2)">yes</text>
      <rect x={150} y={101} width={64} height={22} rx={11} fill="var(--paper)" stroke={ink} strokeWidth={1.1} />
      <text x={182} y={115.5} textAnchor="middle" fontSize={9} fill={ink}>Stop</text>
      <path d="M22 112 H8 V64 H20" fill="none" stroke={ink} strokeWidth={1.1} />
      <Tip x={20} y={64} angle={0} />
      <text x={10} y={92} fontSize={7.5} fill="var(--ink-2)" transform="rotate(-90 10 92)" textAnchor="middle">no</text>
    </svg>
  );
}

function Commutative() {
  const t = (x: number, y: number, s: string, size = 15) => (
    <text x={x} y={y} textAnchor="middle" fontSize={size} fontStyle="italic" style={serif} fill={ink}>
      {s}
    </text>
  );
  return (
    <svg viewBox="0 0 240 150" className="size-full" aria-hidden>
      {t(70, 34, "A")}
      {t(170, 34, "B")}
      {t(70, 128, "C")}
      {t(170, 128, "D")}
      <Line x1={84} y1={29} x2={156} y2={29} />
      <Line x1={84} y1={123} x2={156} y2={123} />
      <Line x1={70} y1={42} x2={70} y2={108} />
      <Line x1={170} y1={42} x2={170} y2={108} />
      <Line x1={82} y1={40} x2={158} y2={112} />
      {t(120, 22, "f", 12)}
      {t(120, 141, "k", 12)}
      {t(60, 80, "g", 12)}
      {t(180, 80, "h", 12)}
      <circle cx={126} cy={72} r={2.5} fill="var(--accent)" />
    </svg>
  );
}

function FreeBody() {
  // Matches the template: a block on a rough floor (30px = 1cm), forces from its anchors.
  const hatch = [-72, -60, -48, -36, -24, -12, 12, 24, 36, 48, 60, 72];
  return (
    <svg viewBox="0 0 240 150" className="size-full" aria-hidden>
      <path d="M45 88 H195" stroke={ink} strokeWidth={1.3} />
      {hatch.map((dx) => (
        <path key={dx} d={`M${120 + dx} 88 l-6 7.5`} stroke={ink} strokeWidth={0.8} />
      ))}
      <rect x={90} y={52} width={60} height={36} fill="var(--paper)" stroke={ink} strokeWidth={1.2} />
      <text x={116} y={74} fontSize={11} fontStyle="italic" style={serif} fill={ink}>m</text>
      <Line x1={120} y1={70} x2={120} y2={130} />
      <Line x1={120} y1={52} x2={120} y2={16} />
      <Line x1={150} y1={70} x2={198} y2={70} />
      <Line x1={90} y1={88} x2={54} y2={88} />
      <circle cx={120} cy={70} r={2.4} fill="var(--accent)" />
      <text x={125} y={132} fontSize={11} fontStyle="italic" style={serif} fill={ink}>mg</text>
      <text x={125} y={22} fontSize={11} fontStyle="italic" style={serif} fill={ink}>N</text>
      <text x={202} y={74} fontSize={11} fontStyle="italic" style={serif} fill={ink}>F</text>
      <text x={40} y={84} fontSize={11} fontStyle="italic" style={serif} fill={ink}>f</text>
    </svg>
  );
}

const THUMBS: Record<string, { svg: ReactNode; caption: string }> = {
  mlp: { svg: <Mlp />, caption: "3–4–4–2, generated with \\foreach" },
  cnn: { svg: <Cnn />, caption: "conv → pool stack with tensor shapes" },
  transformer: { svg: <Transformer />, caption: "attention, add & norm, residuals" },
  flowchart: { svg: <Flowchart />, caption: "decisions, loops, rounded terminals" },
  "commutative-square": { svg: <Commutative />, caption: "objects and arrows in plain TikZ" },
  "free-body": { svg: <FreeBody />, caption: "forces on a block" },
};

export function TemplatesStrip() {
  return (
    <section id="templates" aria-labelledby="templates-title" className="scroll-mt-16">
      <div className="mx-auto max-w-6xl px-4 pt-20 sm:px-6 sm:pt-28">
        <SectionHeading
          id="templates-title"
          num={3}
          eyebrow="Templates"
          title={
            <>
              Start from a figure that&rsquo;s <span className="text-accent-ink">already</span> clean.
            </>
          }
          lede="Every template is plain, commented TikZ you can read and drag. The MLP also has a form for its layer sizes and spacing that you can reopen later."
        />
      </div>
      <div className="strip-fade">
        <ul className="strip-scroll flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-8 sm:px-[max(1.5rem,calc((100vw_-_72rem)/2_+_1.5rem))]">
          {FEATURED_TEMPLATES.map((t, i) => (
            <li key={t.id} className="w-[17rem] shrink-0 snap-start sm:w-[19rem]">
              <Link
                href={`/editor?template=${t.id}`}
                className="group block rounded-lg border border-rule bg-paper transition-[border-color,transform] hover:-translate-y-0.5 hover:border-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <div className="paper-grid relative aspect-[8/5] border-b border-rule p-2" role="img" aria-label={`${t.title} template preview`}>
                  {THUMBS[t.id]?.svg}
                  <span className="absolute top-2.5 left-3 font-mono text-xs text-ink-2">T{i + 1}</span>
                </div>
                <div className="flex items-start justify-between gap-3 p-4">
                  <div>
                    <h3 className="font-medium text-ink">{t.title}</h3>
                    <p className="mt-0.5 text-[13px] text-ink-2">{THUMBS[t.id]?.caption}</p>
                    <p className="mt-2 font-mono text-xs text-ink-2">?template={t.id}</p>
                  </div>
                  <ArrowUpRight
                    className="mt-0.5 size-4 shrink-0 text-ink-2 transition-[color,transform] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent-ink"
                    aria-hidden
                  />
                </div>
              </Link>
            </li>
          ))}
          <li className="flex w-[14rem] shrink-0 snap-start items-center justify-center rounded-lg border border-dashed border-rule p-6 text-center text-sm text-ink-2">
            <span>
              + RNN, autoencoder, attention map, tree, state machine, Venn, ray diagram…
              <br />
              <span className="mt-2 inline-block font-mono text-xs">templates are just .tikz files</span>
            </span>
          </li>
        </ul>
      </div>
    </section>
  );
}
