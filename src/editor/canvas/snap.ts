/**
 * Snapping: alignment guides (centres and edges of other nodes), grid, and
 * node anchors. Thresholds are in screen pixels, converted via zoom.
 */
import type { AnchorRef, Id } from "@/core/ir";
import { anchorPoint, SNAP_ANCHORS } from "@/core/layout/geometry";
import type { Pt, Scene, SceneNode } from "@/core/layout/scene";

export const CM = 28.45274;

export interface Guide {
  axis: "x" | "y";
  value: number;
  from: number;
  to: number;
}

/** Snaps a moving node's centre to other nodes' centres/edges, else to the grid. */
export function snapCenter(scene: Scene, moving: Set<Id>, sn: SceneNode, c: Pt, zoom: number, grid: number | null): { c: Pt; guides: Guide[] } {
  const thr = 6 / zoom;
  const mine = {
    x: [c.x, c.x - sn.hw - sn.outerSep, c.x + sn.hw + sn.outerSep],
    y: [c.y, c.y - sn.hh - sn.outerSep, c.y + sn.hh + sn.outerSep],
  };
  let bx: { d: number; v: number; n: SceneNode; edge: boolean } | null = null;
  let by: { d: number; v: number; n: SceneNode; edge: boolean } | null = null;
  for (const n of scene.nodes.values()) {
    if (moving.has(n.id) || moving.has(n.ownerId) || n.isLabel) continue;
    const xs = [n.center.x, n.center.x - n.hw - n.outerSep, n.center.x + n.hw + n.outerSep];
    const ys = [n.center.y, n.center.y - n.hh - n.outerSep, n.center.y + n.hh + n.outerSep];
    for (let i = 0; i < 3; i++)
      for (const x of xs) {
        // centre↔centre first; edges only snap to edges
        if ((i === 0) !== (x === n.center.x)) continue;
        const d = x - mine.x[i];
        if (Math.abs(d) < thr && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v: x, n, edge: i !== 0 };
      }
    for (let i = 0; i < 3; i++)
      for (const y of ys) {
        if ((i === 0) !== (y === n.center.y)) continue;
        const d = y - mine.y[i];
        if (Math.abs(d) < thr && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v: y, n, edge: i !== 0 };
      }
  }
  // A node placed at a coordinate: lining up edges of different-sized boxes gives
  // odd centres like (-2.25,-1.36). Prefer the grid when it's within reach too.
  if (grid) {
    if (bx?.edge && Math.abs(Math.round(c.x / grid) * grid - c.x) < thr) bx = null;
    if (by?.edge && Math.abs(Math.round(c.y / grid) * grid - c.y) < thr) by = null;
  }
  const out = { ...c };
  const guides: Guide[] = [];
  if (bx) {
    out.x += bx.d;
    guides.push({ axis: "x", value: bx.v, from: Math.min(out.y, bx.n.center.y) - 20, to: Math.max(out.y, bx.n.center.y) + 20 });
  } else if (grid) out.x = Math.round(out.x / grid) * grid;
  if (by) {
    out.y += by.d;
    guides.push({ axis: "y", value: by.v, from: Math.min(out.x, by.n.center.x) - 20, to: Math.max(out.x, by.n.center.x) + 20 });
  } else if (grid) out.y = Math.round(out.y / grid) * grid;
  return { c: out, guides };
}

export interface AnchorHit {
  ref: AnchorRef;
  at: Pt;
  label: string;
}

/** Anchors of nodes near p (for display), and the one to snap to, if any. */
export function nearAnchors(scene: Scene, p: Pt, zoom: number, names: (id: Id) => string, exclude?: Id): { shown: AnchorHit[]; snap: AnchorHit | null; overNode: SceneNode | null } {
  const shown: AnchorHit[] = [];
  let snap: AnchorHit | null = null;
  let best = 9 / zoom;
  let overNode: SceneNode | null = null;
  const reach = 48 / zoom;
  for (const n of scene.nodes.values()) {
    if (n.isLabel || n.id === exclude) continue;
    const inside = Math.abs(p.x - n.center.x) <= n.hw + n.outerSep && Math.abs(p.y - n.center.y) <= n.hh + n.outerSep;
    if (inside) overNode = n;
    if (Math.abs(p.x - n.center.x) > n.hw + reach || Math.abs(p.y - n.center.y) > n.hh + reach) continue;
    const anchors = n.shape === "coordinate" ? ["center"] : SNAP_ANCHORS;
    for (const a of anchors) {
      const at = anchorPoint(n, a);
      const hit: AnchorHit = { ref: { node: n.id, anchor: a === "center" ? undefined : a }, at, label: `${names(n.id)}${a === "center" ? "" : `.${a}`}` };
      shown.push(hit);
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d < best) {
        best = d;
        snap = hit;
      }
    }
  }
  return { shown, snap, overNode };
}
