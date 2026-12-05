/**
 * Hero mini-engine: a deliberately tiny model of Anchor's real pipeline, used only on the
 * landing page. The real engine (src/core) parses arbitrary TikZ. This one knows a fixed
 * three-node diagram, but it implements the same `positioning` semantics, so what the hero
 * shows is honest:
 *
 *   right=d of a              →  b.west       = a.east       + (d, 0)
 *   above right=v and h of a  →  b.south west = a.north east + (h, v)
 *
 * Distances are measured border-to-border (positioning without `on grid`), in cm, with
 * y pointing up as in TikZ.
 */

export type Sign = -1 | 0 | 1;

/** A positioning-library relation. `h`/`v` are border-to-border gaps in cm. */
export interface Rel {
  of: string;
  sx: Sign;
  sy: Sign;
  h: number;
  v: number;
}

export interface HeroNode {
  id: string;
  /** TeX source of the label, as written in the code. */
  tex: string;
  w: number;
  h: number;
  /** Absent means the node sits at the origin (`\node[block] (a) {...};`). */
  rel?: Rel;
}

export interface HeroModel {
  nodes: HeroNode[];
  edges: Array<[string, string]>;
}

/** Centre-based box in cm. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Vec {
  x: number;
  y: number;
}

/** The visible drawing area in cm (x from left, y from bottom). */
export const VIEW = { x: -0.9, y: -2.2, w: 9.6, h: 4.4 } as const;

export const INITIAL_MODEL: HeroModel = {
  nodes: [
    { id: "a", tex: "$x$", w: 1.2, h: 0.9 },
    {
      id: "b",
      tex: "$\\sigma(Wx+b)$",
      w: 1.9,
      h: 0.9,
      rel: { of: "a", sx: 1, sy: 0, h: 1.5, v: 0 },
    },
    {
      id: "c",
      tex: "$\\hat{y}$",
      w: 1.2,
      h: 0.9,
      rel: { of: "b", sx: 1, sy: 0, h: 1.5, v: 0 },
    },
  ],
  edges: [
    ["a", "b"],
    ["b", "c"],
  ],
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Position of `node` given its reference box: the forward direction of `positioning`. */
export function place(of: Box, node: { w: number; h: number }, rel: Rel): Box {
  return {
    x: of.x + rel.sx * (of.w / 2 + rel.h + node.w / 2),
    y: of.y + rel.sy * (of.h / 2 + rel.v + node.h / 2),
    w: node.w,
    h: node.h,
  };
}

/** Resolve every node to an absolute box. Nodes may only refer to earlier nodes, as in TeX. */
export function layout(model: HeroModel): Record<string, Box> {
  const boxes: Record<string, Box> = {};
  for (const n of model.nodes) {
    if (!n.rel) {
      boxes[n.id] = { x: 0, y: 0, w: n.w, h: n.h };
      continue;
    }
    const of = boxes[n.rel.of];
    boxes[n.id] = of ? place(of, n, n.rel) : { x: 0, y: 0, w: n.w, h: n.h };
  }
  return boxes;
}

/**
 * The inverse direction: which relation puts `node`'s centre closest to `p`?
 * This is what "relationship-aware dragging" means. A drag never produces `at (x,y)`.
 * It produces a new direction and new distances instead.
 *
 * Why thresholds: when the pointer is within half a node-height of the reference row,
 * we keep the node aligned (`right=…`) rather than writing `above right=-0.1cm and …`.
 * This is the same magnetic behaviour the real editor's alignment snapping uses.
 */
export function inferRel(of: Box, node: { w: number; h: number }, p: Vec, ofId: string): Rel {
  const dx = p.x - of.x;
  const dy = p.y - of.y;
  const halfW = (of.w + node.w) / 2;
  const halfH = (of.h + node.h) / 2;
  let sx: Sign = Math.abs(dx) < halfW / 2 ? 0 : (Math.sign(dx) as Sign);
  let sy: Sign = Math.abs(dy) < halfH / 2 ? 0 : (Math.sign(dy) as Sign);
  if (sx === 0 && sy === 0) {
    // Exactly on top of the reference: pick the dominant axis so we never emit "=of" with no direction.
    if (Math.abs(dx) / halfW >= Math.abs(dy) / halfH) sx = dx >= 0 ? 1 : -1;
    else sy = dy >= 0 ? 1 : -1;
  }
  const h = sx === 0 ? 0 : Math.max(0, round1(Math.abs(dx) - halfW));
  const v = sy === 0 ? 0 : Math.max(0, round1(Math.abs(dy) - halfH));
  return { of: ofId, sx, sy, h, v };
}

/** Keyboard nudging works directly on the relation, so every step is one visible 0.1cm change. */
export function nudgeRel(rel: Rel, key: "left" | "right" | "up" | "down", step = 0.1): Rel {
  const r = { ...rel };
  const axis = key === "left" || key === "right" ? "x" : "y";
  const dir: Sign = key === "right" || key === "up" ? 1 : -1;
  const s = axis === "x" ? "sx" : "sy";
  const d = axis === "x" ? "h" : "v";
  const other = axis === "x" ? "sy" : "sx";
  if (r[s] === 0) {
    r[s] = dir;
    r[d] = 0;
  } else if (r[s] === dir) {
    r[d] = round1(r[d] + step);
  } else if (r[d] - step >= -1e-9) {
    r[d] = round1(r[d] - step);
  } else if (r[other] !== 0) {
    // Moving back past zero gap: return to alignment (e.g. "above right" → "right").
    r[s] = 0;
    r[d] = 0;
  }
  return r;
}

/** All boxes inside the view, and no two boxes overlapping. Invalid drags are simply ignored. */
export function isValid(boxes: Record<string, Box>): boolean {
  const list = Object.values(boxes);
  const m = 0.05;
  for (const b of list) {
    if (b.x - b.w / 2 < VIEW.x + m || b.x + b.w / 2 > VIEW.x + VIEW.w - m) return false;
    if (b.y - b.h / 2 < VIEW.y + m || b.y + b.h / 2 > VIEW.y + VIEW.h - m) return false;
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const p = list[i];
      const q = list[j];
      const ox = (p.w + q.w) / 2 - Math.abs(p.x - q.x);
      const oy = (p.h + q.h) / 2 - Math.abs(p.y - q.y);
      if (ox > 1e-6 && oy > 1e-6) return false;
    }
  }
  return true;
}

export function withRel(model: HeroModel, id: string, rel: Rel): HeroModel {
  return { ...model, nodes: model.nodes.map((n) => (n.id === id ? { ...n, rel } : n)) };
}

/* ── Anchors ─────────────────────────────────────────────────────────── */

const fmt = (n: number) => {
  const s = round1(n).toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
};

export function anchorName(sx: Sign, sy: Sign): string {
  const v = sy > 0 ? "north" : sy < 0 ? "south" : "";
  const h = sx > 0 ? "east" : sx < 0 ? "west" : "";
  return [v, h].filter(Boolean).join(" ") || "center";
}

export function anchorPoint(b: Box, sx: number, sy: number): Vec {
  return { x: b.x + (sx * b.w) / 2, y: b.y + (sy * b.h) / 2 };
}

/** Where the straight line between two centres leaves a rectangle: TikZ's rule for `(a) -- (b)`. */
export function borderPoint(b: Box, toward: Vec): Vec {
  const dx = toward.x - b.x;
  const dy = toward.y - b.y;
  if (dx === 0 && dy === 0) return { x: b.x, y: b.y };
  const tx = dx === 0 ? Infinity : b.w / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : b.h / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: b.x + dx * t, y: b.y + dy * t };
}

/* ── Code generation ─────────────────────────────────────────────────── */

export function relToTikz(rel: Rel): string {
  const hx = rel.sx > 0 ? "right" : rel.sx < 0 ? "left" : "";
  const vy = rel.sy > 0 ? "above" : rel.sy < 0 ? "below" : "";
  if (rel.sy === 0) return `${hx}=${fmt(rel.h)}cm of ${rel.of}`;
  if (rel.sx === 0) return `${vy}=${fmt(rel.v)}cm of ${rel.of}`;
  // positioning's diagonal syntax is "<vertical> and <horizontal>".
  return `${vy} ${hx}=${fmt(rel.v)}cm and ${fmt(rel.h)}cm of ${rel.of}`;
}

export interface CodeOut {
  code: string;
  /** 0-based line index of each node's \node statement. */
  lineOf: Record<string, number>;
}

export function generate(model: HeroModel): CodeOut {
  const lines = [
    "\\usetikzlibrary{positioning}",
    "\\tikzset{",
    "  block/.style={draw, rounded corners=2pt,",
    "    minimum width=1.2cm, minimum height=0.9cm},",
    "}",
    "\\begin{tikzpicture}",
  ];
  const lineOf: Record<string, number> = {};
  for (const n of model.nodes) {
    lineOf[n.id] = lines.length;
    const opts = n.rel ? `block, ${relToTikz(n.rel)}` : "block";
    lines.push(`  \\node[${opts}] (${n.id}) {${n.tex}};`);
  }
  for (const [f, t] of model.edges) lines.push(`  \\draw[->] (${f}) -- (${t});`);
  lines.push("\\end{tikzpicture}");
  return { code: lines.join("\n"), lineOf };
}

/**
 * The span of `next` that differs from `prev` (common prefix/suffix). That is enough
 * here because a drag only ever changes one relation. The real editor gets this range
 * for free from its TextEdits.
 */
export function changedRange(prev: string, next: string): [number, number] | null {
  if (prev === next) return null;
  let s = 0;
  while (s < prev.length && s < next.length && prev[s] === next[s]) s++;
  let e = 0;
  while (
    e < prev.length - s &&
    e < next.length - s &&
    prev[prev.length - 1 - e] === next[next.length - 1 - e]
  )
    e++;
  return [s, next.length - e];
}
