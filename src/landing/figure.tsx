import { borderPoint, type Box } from "./hero/engine";
import { texLabel } from "./math";

export interface FigNode extends Box {
  id: string;
  label: string;
}

interface Props {
  nodes: FigNode[];
  edges: Array<[string, string]>;
  /** Visible area in cm: x/y of the bottom-left corner, plus size. */
  view: { x: number; y: number; w: number; h: number };
  /** Label font size in cqw. */
  fontSize?: number;
  title: string;
}

/**
 * A static, server-rendered diagram: an SVG for edges plus HTML boxes for nodes (so labels
 * can be real KaTeX). Same geometry rules as the hero (edges leave the border on the
 * centre line), so both halves of the comparison really render the same picture.
 */
export function Figure({ nodes, edges, view, fontSize = 2.6, title }: Props) {
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const vb = `${view.x} ${-(view.y + view.h)} ${view.w} ${view.h}`;
  return (
    <figure
      className="relative w-full [container-type:inline-size]"
      style={{ aspectRatio: `${view.w} / ${view.h}` }}
      aria-label={title}
      role="img"
    >
      <svg viewBox={vb} className="absolute inset-0 size-full" aria-hidden>
        {edges.map(([f, t]) => {
          const a = byId[f];
          const b = byId[t];
          const p0 = borderPoint(a, b);
          const p1 = borderPoint(b, a);
          const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
          const u = { x: (p1.x - p0.x) / len, y: (p1.y - p0.y) / len };
          const n = { x: -u.y, y: u.x };
          const L = 0.13;
          const W = 0.085;
          const bx = p1.x - u.x * L;
          const by = p1.y - u.y * L;
          return (
            <g key={`${f}-${t}`} stroke="currentColor" fill="none" strokeWidth={0.026} strokeLinecap="round" className="text-ink">
              <line x1={p0.x} y1={-p0.y} x2={p1.x} y2={-p1.y} />
              <path
                d={`M${bx + n.x * W} ${-(by + n.y * W)} Q${bx + u.x * L * 0.6} ${-(by + u.y * L * 0.6)} ${p1.x} ${-p1.y} Q${bx + u.x * L * 0.6} ${-(by + u.y * L * 0.6)} ${bx - n.x * W} ${-(by - n.y * W)}`}
                strokeLinejoin="round"
              />
            </g>
          );
        })}
      </svg>
      {nodes.map((n) => (
        <div
          key={n.id}
          className="absolute flex items-center justify-center rounded-[2px] border-[1.25px] border-ink bg-paper leading-none text-ink"
          style={{
            left: `${((n.x - n.w / 2 - view.x) / view.w) * 100}%`,
            top: `${((view.y + view.h - (n.y + n.h / 2)) / view.h) * 100}%`,
            width: `${(n.w / view.w) * 100}%`,
            height: `${(n.h / view.h) * 100}%`,
            fontSize: `${fontSize}cqw`,
          }}
          dangerouslySetInnerHTML={{ __html: texLabel(n.label) }}
        />
      ))}
    </figure>
  );
}
