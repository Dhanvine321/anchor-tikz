/**
 * Shape geometry: border points and named/angle anchors, following PGF's
 * definitions for rectangle, circle, ellipse, diamond and coordinate.
 * Outer sep is included in anchors (anchors sit on the *outer* border).
 */
import type { PathCmd, Pt, SceneNode } from "./scene";

const DEG = Math.PI / 180;

export function add(a: Pt, b: Pt): Pt {
  return { x: a.x + b.x, y: a.y + b.y };
}
export function sub(a: Pt, b: Pt): Pt {
  return { x: a.x - b.x, y: a.y - b.y };
}
export function scale(a: Pt, k: number): Pt {
  return { x: a.x * k, y: a.y * k };
}
export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function lerp(a: Pt, b: Pt, t: number): Pt {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
export function polar(angleDeg: number, r: number): Pt {
  return { x: Math.cos(angleDeg * DEG) * r, y: Math.sin(angleDeg * DEG) * r };
}

/** Outer half extents (border + outer sep). */
function outer(n: SceneNode) {
  return { w: n.hw + n.outerSep, h: n.hh + n.outerSep };
}

/** Rotates a local offset by the node's rotation. */
function rot(n: SceneNode, p: Pt): Pt {
  if (!n.rotate) return p;
  const c = Math.cos(n.rotate * DEG);
  const s = Math.sin(n.rotate * DEG);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Local border point in direction `angle` (radians) from the centre. */
function borderLocal(n: SceneNode, angle: number): Pt {
  const { w, h } = outer(n);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  switch (n.shape) {
    case "coordinate":
      return { x: 0, y: 0 };
    case "circle": {
      const r = Math.max(w, h);
      return { x: dx * r, y: dy * r };
    }
    case "ellipse": {
      // intersection of ray with ellipse x²/w² + y²/h² = 1
      const t = 1 / Math.sqrt((dx * dx) / (w * w) + (dy * dy) / (h * h));
      return { x: dx * t, y: dy * t };
    }
    case "diamond": {
      const t = 1 / (Math.abs(dx) / w + Math.abs(dy) / h);
      return { x: dx * t, y: dy * t };
    }
    default: {
      // rectangle
      const tx = Math.abs(dx) > 1e-12 ? w / Math.abs(dx) : Infinity;
      const ty = Math.abs(dy) > 1e-12 ? h / Math.abs(dy) : Infinity;
      const t = Math.min(tx, ty);
      return { x: dx * t, y: dy * t };
    }
  }
}

/** Border point on the line from the centre towards `target`. */
export function borderToward(n: SceneNode, target: Pt): Pt {
  const d = sub(target, n.center);
  if (Math.hypot(d.x, d.y) < 1e-9 || n.shape === "coordinate") return n.center;
  const a = Math.atan2(d.y, d.x) - (n.rotate || 0) * DEG;
  return add(n.center, rot(n, borderLocal(n, a)));
}

/** Border point at angle (degrees), i.e. anchor `a.30`. */
export function borderAtAngle(n: SceneNode, deg: number): Pt {
  return add(n.center, rot(n, borderLocal(n, deg * DEG - (n.rotate || 0) * DEG)));
}

export const COMPASS: Record<string, [number, number]> = {
  center: [0, 0],
  north: [0, 1],
  south: [0, -1],
  east: [1, 0],
  west: [-1, 0],
  "north east": [1, 1],
  "north west": [-1, 1],
  "south east": [1, -1],
  "south west": [-1, -1],
};

/** Named or numeric anchor → absolute point. */
export function anchorPoint(n: SceneNode, anchor: string | undefined): Pt {
  if (!anchor || anchor === "center") return n.center;
  const a = anchor.trim();
  if (/^-?\d+(\.\d+)?$/.test(a)) return borderAtAngle(n, Number(a));
  const { w, h } = outer(n);
  if (a === "base" || a === "mid" || a === "text") {
    const dy = a === "base" ? -(n.textBox.height + n.textBox.depth) / 2 + n.textBox.depth : a === "mid" ? -(n.textBox.height + n.textBox.depth) / 2 + n.textBox.depth + 2.15 : 0;
    return add(n.center, rot(n, { x: 0, y: dy }));
  }
  if (a === "base east" || a === "base west" || a === "mid east" || a === "mid west") {
    const sx = a.endsWith("east") ? 1 : -1;
    const base = anchorPoint(n, a.startsWith("base") ? "base" : "mid");
    return add(base, rot(n, { x: sx * w, y: 0 }));
  }
  const c = COMPASS[a];
  if (!c) return n.center;
  const [sx, sy] = c;
  if (sx === 0 || sy === 0) return add(n.center, rot(n, { x: sx * w, y: sy * h }));
  // Diagonal anchors: corners for rectangles, 45°-ish border points for round shapes.
  if (n.shape === "rectangle" || n.shape === "coordinate") return add(n.center, rot(n, { x: sx * w, y: sy * h }));
  if (n.shape === "diamond") return add(n.center, rot(n, { x: (sx * w) / 2, y: (sy * h) / 2 }));
  const ang = Math.atan2(sy * h, sx * w);
  return add(n.center, rot(n, borderLocal(n, ang)));
}

/** All snap-able anchors for a node. */
export const SNAP_ANCHORS = ["center", "north", "south", "east", "west", "north east", "north west", "south east", "south west"];

/* ── path helpers ─────────────────────────────────────────────────────────── */

/** Cubic Bézier circle/ellipse approximation (4 arcs). */
export function ellipseCmds(c: Pt, rx: number, ry: number): PathCmd[] {
  const k = 0.5522847498;
  return [
    { op: "M", p: { x: c.x + rx, y: c.y } },
    { op: "C", c1: { x: c.x + rx, y: c.y + k * ry }, c2: { x: c.x + k * rx, y: c.y + ry }, p: { x: c.x, y: c.y + ry } },
    { op: "C", c1: { x: c.x - k * rx, y: c.y + ry }, c2: { x: c.x - rx, y: c.y + k * ry }, p: { x: c.x - rx, y: c.y } },
    { op: "C", c1: { x: c.x - rx, y: c.y - k * ry }, c2: { x: c.x - k * rx, y: c.y - ry }, p: { x: c.x, y: c.y - ry } },
    { op: "C", c1: { x: c.x + k * rx, y: c.y - ry }, c2: { x: c.x + rx, y: c.y - k * ry }, p: { x: c.x + rx, y: c.y } },
    { op: "Z" },
  ];
}

/** Arc from current point; returns Bézier segments and the end point. */
export function arcCmds(start: Pt, a0: number, a1: number, rx: number, ry: number): { cmds: PathCmd[]; end: Pt } {
  const center = { x: start.x - rx * Math.cos(a0 * DEG), y: start.y - ry * Math.sin(a0 * DEG) };
  const cmds: PathCmd[] = [];
  const total = a1 - a0;
  const n = Math.max(1, Math.ceil(Math.abs(total) / 90));
  const step = total / n;
  let prev = a0;
  for (let i = 0; i < n; i++) {
    const t0 = prev * DEG;
    const t1 = (prev + step) * DEG;
    const k = (4 / 3) * Math.tan((t1 - t0) / 4);
    const p0 = { x: center.x + rx * Math.cos(t0), y: center.y + ry * Math.sin(t0) };
    const p1 = { x: center.x + rx * Math.cos(t1), y: center.y + ry * Math.sin(t1) };
    cmds.push({
      op: "C",
      c1: { x: p0.x - k * rx * Math.sin(t0), y: p0.y + k * ry * Math.cos(t0) },
      c2: { x: p1.x + k * rx * Math.sin(t1), y: p1.y - k * ry * Math.cos(t1) },
      p: p1,
    });
    prev += step;
  }
  const last = cmds[cmds.length - 1] as { p: Pt };
  return { cmds, end: last.p };
}

export function cubicAt(p0: Pt, c1: Pt, c2: Pt, p1: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
  };
}

/** Point at parameter `pos` along a path (TikZ `pos` semantics: per segment of the last subpath). */
export function pointAlong(cmds: PathCmd[], pos: number): Pt | null {
  // TikZ places `pos` on the *last segment*; for edges there is one logical segment
  // (a line, an |- corner pair, or a curve). We treat the whole command list as that segment.
  const segs: { a: Pt; cmd: PathCmd }[] = [];
  let cur: Pt | null = null;
  let start: Pt | null = null;
  for (const c of cmds) {
    if (c.op === "M") {
      cur = c.p;
      start = c.p;
    } else if (c.op === "Z") {
      if (cur && start) segs.push({ a: cur, cmd: { op: "L", p: start } });
      cur = start;
    } else if (cur) {
      segs.push({ a: cur, cmd: c });
      cur = c.p;
    }
  }
  if (!segs.length) return cur;
  // Orthogonal |- / -| routes: TikZ puts pos=0.5 at the corner.
  if (segs.length === 2 && segs.every((s) => s.cmd.op === "L")) {
    const t = pos * 2;
    const s = t <= 1 ? segs[0] : segs[1];
    const tt = t <= 1 ? t : t - 1;
    return lerp(s.a, (s.cmd as { p: Pt }).p, tt);
  }
  const last = segs[segs.length - 1];
  if (last.cmd.op === "C") return cubicAt(last.a, last.cmd.c1, last.cmd.c2, last.cmd.p, pos);
  return lerp(last.a, (last.cmd as { p: Pt }).p, pos);
}

export function cmdsToSvg(cmds: PathCmd[], f: (p: Pt) => Pt = (p) => p): string {
  const r = (n: number) => Math.round(n * 100) / 100;
  return cmds
    .map((c) => {
      if (c.op === "Z") return "Z";
      if (c.op === "C") {
        const a = f(c.c1);
        const b = f(c.c2);
        const p = f(c.p);
        return `C${r(a.x)} ${r(a.y)} ${r(b.x)} ${r(b.y)} ${r(p.x)} ${r(p.y)}`;
      }
      const p = f(c.p);
      return `${c.op}${r(p.x)} ${r(p.y)}`;
    })
    .join("");
}

/**
 * `decorations.pathmorphing` snake / zigzag: whole periods of the wave along
 * the path, then a straight remainder (as PGF does). Each subpath (after an M)
 * is decorated on its own. Returns the input unchanged for other decorations.
 */
export function morphPath(cmds: PathCmd[], kind: string, amplitude: number, segment: number): PathCmd[] {
  if ((kind !== "snake" && kind !== "zigzag") || segment <= 0.5) return cmds;
  const out: PathCmd[] = [];
  let poly: Pt[] = [];
  let start: Pt | null = null;
  const flush = () => {
    if (poly.length >= 2) out.push(...waveAlong(poly, kind, amplitude, segment));
    else if (poly.length === 1) out.push({ op: "M", p: poly[0] });
    poly = [];
  };
  for (const c of cmds) {
    if (c.op === "M") {
      flush();
      poly = [c.p];
      start = c.p;
    } else if (c.op === "L") poly.push(c.p);
    else if (c.op === "C") {
      const p0 = poly[poly.length - 1] ?? c.p;
      for (let i = 1; i <= 16; i++) {
        const t = i / 16;
        const u = 1 - t;
        poly.push({
          x: u * u * u * p0.x + 3 * u * u * t * c.c1.x + 3 * u * t * t * c.c2.x + t * t * t * c.p.x,
          y: u * u * u * p0.y + 3 * u * u * t * c.c1.y + 3 * u * t * t * c.c2.y + t * t * t * c.p.y,
        });
      }
    } else if (c.op === "Z" && start) poly.push(start);
  }
  flush();
  return out;
}

function waveAlong(poly: Pt[], kind: string, amp: number, seg: number): PathCmd[] {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const total = cum[cum.length - 1];
  const waveLen = Math.floor(total / seg) * seg;
  const at = (s: number): { p: Pt; n: Pt } => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const a = poly[i - 1];
    const b = poly[i];
    const len = cum[i] - cum[i - 1] || 1;
    const t = Math.min(1, Math.max(0, (s - cum[i - 1]) / len));
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    return { p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, n: { x: -dy, y: dx } };
  };
  const out: PathCmd[] = [{ op: "M", p: poly[0] }];
  const steps = kind === "zigzag" ? 4 : 16; // zigzag: corners at quarter periods
  const ds = seg / steps;
  for (let s = ds; s <= waveLen + 1e-6; s += ds) {
    const phase = (s % seg) / seg;
    const off = kind === "zigzag" ? (phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4) : Math.sin(2 * Math.PI * phase);
    const { p, n } = at(s);
    out.push({ op: "L", p: { x: p.x + n.x * amp * off, y: p.y + n.y * amp * off } });
  }
  // Straight remainder along the original path.
  for (let i = 1; i < poly.length; i++) if (cum[i] > waveLen + 1e-6) out.push({ op: "L", p: poly[i] });
  return out;
}
