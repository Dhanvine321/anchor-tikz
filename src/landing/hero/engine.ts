/**
 * Hero engine: the landing-page demo's adapter onto Anchor's REAL engine.
 *
 * The demo keeps a tiny model (three nodes and their relations) so the UI can
 * stay simple, but the work is done by src/core, the same code as the editor:
 *  - layout():   model → TikZ → core parser + layout (positioning semantics)
 *  - inferRel(): core solveRelative(), the inverse used by editor drags
 *  - borderPoint(): core node-border clipping for sticky edges
 *  - changedRange(): core minimalEdit(), the same minimal-diff the editor uses
 * Labels are KaTeX-rendered on the server, so their sizes are supplied through
 * the same TextMeasurer interface the editor's DOM measurer implements.
 */
import { buildDoc, minimalEdit } from "@/core/document";
import { borderToward } from "@/core/layout/geometry";
import type { SceneNode, TextMeasurer } from "@/core/layout/scene";
import { solveRelative } from "@/core/ops/move";

const CM = 28.45274;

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

/** Label sizes for the demo's measurer: text width so the node is exactly `w` cm wide. */
function heroMeasurer(model: HeroModel): TextMeasurer {
  const widths = new Map(model.nodes.map((n) => [n.tex, n.w]));
  return {
    measure(text, style) {
      const w = widths.get(text) ?? 1.2;
      const inner = 0.3333 * style.fontSize;
      return { width: Math.max(0, w * CM - 2 * inner - 0.4), height: 0.683 * style.fontSize, depth: 0.2 * style.fontSize };
    },
  };
}

/** Resolve every node to an absolute box by running the real parser + layout on the generated TikZ. */
export function layout(model: HeroModel): Record<string, Box> {
  const doc = buildDoc(generate(model).code, heroMeasurer(model));
  const boxes: Record<string, Box> = {};
  for (const n of model.nodes) {
    const sn = doc.scene.nodes.get(n.id);
    if (!sn) continue;
    boxes[n.id] = { x: sn.center.x / CM, y: sn.center.y / CM, w: (2 * (sn.hw + sn.outerSep)) / CM, h: (2 * (sn.hh + sn.outerSep)) / CM };
  }
  return boxes;
}

function asSceneNode(id: string, b: Box): SceneNode {
  return {
    kind: "node",
    id,
    ownerId: id,
    center: { x: b.x * CM, y: b.y * CM },
    shape: "rectangle",
    hw: (b.w / 2) * CM,
    hh: (b.h / 2) * CM,
    outerSep: 0,
    rotate: 0,
    style: undefined as never,
    text: "",
    textBox: { width: 0, height: 0, depth: 0 },
    isLabel: false,
  };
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
  const target = asSceneNode(ofId, of);
  const me = asSceneNode("me", { x: p.x, y: p.y, w: node.w, h: node.h });
  const sol = solveRelative(me, me.center, target, false, undefined, { snap: true });
  const [vx, vy] = sol.direction.includes(" ")
    ? [sol.direction.endsWith("right") ? 1 : -1, sol.direction.startsWith("above") ? 1 : -1]
    : sol.direction === "right"
      ? [1, 0]
      : sol.direction === "left"
        ? [-1, 0]
        : [0, sol.direction === "above" ? 1 : -1];
  const d = sol.distances.map((x) => Math.max(0, round1(x / CM)));
  const [v, h] = d.length === 2 ? d : vx !== 0 ? [0, d[0]] : [d[0], 0];
  return { of: ofId, sx: vx as Sign, sy: vy as Sign, h, v };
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

/**
 * All boxes inside the view, and no two boxes overlapping. Invalid drags are simply ignored.
 * `dy` is the demo's current vertical re-centring offset (see centreShift).
 */
export function isValid(boxes: Record<string, Box>, dy = 0): boolean {
  const list = Object.values(boxes);
  const m = 0.05;
  for (const b of list) {
    if (b.x - b.w / 2 < VIEW.x + m || b.x + b.w / 2 > VIEW.x + VIEW.w - m) return false;
    if (b.y + dy - b.h / 2 < VIEW.y + m || b.y + dy + b.h / 2 > VIEW.y + VIEW.h - m) return false;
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

/** Vertical offset that centres the drawing in the view, so a staircase up or down has room to grow. */
export function centreShift(boxes: Record<string, Box>): number {
  const list = Object.values(boxes);
  if (!list.length) return 0;
  const lo = Math.min(...list.map((b) => b.y - b.h / 2));
  const hi = Math.max(...list.map((b) => b.y + b.h / 2));
  return Math.round((-(lo + hi) / 2) * 100) / 100;
}

/**
 * The vertical offset closest to `current` that keeps every box inside the view,
 * or null if the drawing is taller than the view. Used while dragging, so the
 * view pans only as much as needed (like edge-scrolling).
 */
export function fitShift(boxes: Record<string, Box>, current: number): number | null {
  const list = Object.values(boxes);
  if (!list.length) return current;
  const m = 0.05;
  const lo = Math.min(...list.map((b) => b.y - b.h / 2));
  const hi = Math.max(...list.map((b) => b.y + b.h / 2));
  const min = VIEW.y + m - lo + 1e-6;
  const max = VIEW.y + VIEW.h - m - hi - 1e-6;
  if (min > max) return null;
  return Math.min(max, Math.max(min, current));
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
  const q = borderToward(asSceneNode("b", b), { x: toward.x * CM, y: toward.y * CM });
  return { x: q.x / CM, y: q.y / CM };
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
  const [e] = minimalEdit(prev, 0, prev.length, next);
  return e ? [e.from, e.from + e.insert.length] : null;
}
