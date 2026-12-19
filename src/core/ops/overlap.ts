import type { ParsedDoc } from "../document";
import type { Id } from "../ir";
import type { Pt } from "../layout/scene";

/**
 * Edges whose drawn line passes through node `id`'s box (edges attached to the
 * node itself don't count). Used to warn when a new box lands on an arrow.
 */
export function edgesThrough(doc: ParsedDoc, id: Id): Id[] {
  const sn = doc.scene.nodes.get(id);
  if (!sn || sn.shape === "coordinate") return [];
  // Slightly inside the border, so an arrow just touching the box doesn't count.
  const inset = Math.min(sn.hw, sn.hh) * 0.15;
  const box = { x0: sn.center.x - sn.hw + inset, x1: sn.center.x + sn.hw - inset, y0: sn.center.y - sn.hh + inset, y1: sn.center.y + sn.hh - inset };
  if (box.x0 >= box.x1 || box.y0 >= box.y1) return [];
  const inside = (p: Pt) => p.x > box.x0 && p.x < box.x1 && p.y > box.y0 && p.y < box.y1;
  const out: Id[] = [];
  for (const it of doc.diagram.items) {
    if (it.type !== "edge" || it.from.node === id || it.to.node === id) continue;
    const hit = (doc.scene.paths.get(it.id) ?? []).some((p) => {
      let cur: Pt | null = null;
      for (const c of p.cmds) {
        if (c.op === "M") cur = c.p;
        else if (c.op === "L" && cur) {
          // Sample the segment: boxes are small next to arrows, 24 steps is plenty.
          for (let i = 1; i < 24; i++) if (inside({ x: cur.x + ((c.p.x - cur.x) * i) / 24, y: cur.y + ((c.p.y - cur.y) * i) / 24 })) return true;
          cur = c.p;
        } else if (c.op === "C" && cur) {
          const a = cur;
          for (let i = 1; i < 24; i++) {
            const t = i / 24;
            const u = 1 - t;
            const q = {
              x: u * u * u * a.x + 3 * u * u * t * c.c1.x + 3 * u * t * t * c.c2.x + t * t * t * c.p.x,
              y: u * u * u * a.y + 3 * u * u * t * c.c1.y + 3 * u * t * t * c.c2.y + t * t * t * c.p.y,
            };
            if (inside(q)) return true;
          }
          cur = c.p;
        }
      }
      return false;
    });
    if (hit) out.push(it.id);
  }
  return out;
}
