/**
 * The read-out shown while dragging a node placed relative to another:
 * "1.7cm above, 2cm right of Encoder", plus the lines it measures along.
 * It reads the placement that was just written, so it always matches the code.
 */
import type { ParsedDoc } from "@/core/document";
import type { Id } from "@/core/ir";
import { anchorPoint } from "@/core/layout/geometry";
import { DIR_VECTOR, OPPOSITE_ANCHOR, SIDE_ANCHOR } from "@/core/layout/layout";
import type { Pt, SceneNode } from "@/core/layout/scene";
import { fmt, type Length } from "@/core/tikz/units";

const CM = 28.45274;

export interface RelationView {
  /** The node it is measured from. */
  ref: SceneNode;
  /** Gap lines, edge to edge (one, or two for a diagonal), each with its own distance. */
  legs: { from: Pt; to: Pt; label: string }[];
  /** The `xshift`/`yshift` nudge, drawn dashed. */
  nudge: [Pt, Pt] | null;
  text: string;
  /** Bottom centre of the dragged node, where the sentence goes. */
  under: Pt;
}

/** What people call a node: its text when short and plain, else its name. */
export function callName(doc: ParsedDoc, id: Id): string {
  const n = doc.byId.get(id);
  if (n?.type !== "node") return id;
  const t = n.text.replace(/\$/g, "").replace(/\\([A-Za-z]+)/g, "$1").replace(/[{}]/g, "").trim();
  if (t && t.length <= 18) return t;
  return n.name ?? (t ? `${t.slice(0, 17)}…` : "that node");
}

const cm = (pt: number) => `${fmt(Math.round((Math.abs(pt) / CM) * 100) / 100)}cm`;
const len = (l: Length | undefined, fallback: number) => (l ? (l.unit === "" ? `${fmt(l.value)}cm` : `${fmt(l.value)}${l.unit}`) : cm(fallback));

/**
 * For a node placed at a coordinate: "at (3.5, -1.75) · not tied to any box",
 * so it's clear it won't follow anything. Null for other placements.
 */
export function absoluteText(doc: ParsedDoc, id: Id): { text: string; under: Pt } | null {
  const it = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (it?.type !== "node" || it.placement.kind !== "at" || !sn) return null;
  const p = it.placement.point;
  if (p && p.kind !== "xy") return null;
  const xy = p ? `(${fmt(p.x.value)}${p.x.unit}, ${fmt(p.y.value)}${p.y.unit})` : "(0, 0)";
  return { text: `at ${xy} · not tied to any box`, under: { x: sn.center.x, y: sn.center.y - sn.hh - sn.outerSep } };
}

export function relationView(doc: ParsedDoc, id: Id): RelationView | null {
  const it = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (it?.type !== "node" || it.placement.kind !== "relative" || !sn) return null;
  const pl = it.placement;
  const ref = doc.scene.nodes.get(pl.of.node);
  if (!ref) return null;
  const onGrid = pl.onGrid || sn.style.onGrid;
  const dir = pl.direction;
  const a = anchorPoint(ref, pl.of.anchor ?? (onGrid ? "center" : SIDE_ANCHOR[dir]));
  const b = anchorPoint(sn, onGrid ? "center" : OPPOSITE_ANCHOR[dir]);
  // Where the node would be without its nudge.
  const shift = { x: sn.style.shiftX, y: sn.style.shiftY };
  const b0 = { x: b.x - shift.x, y: b.y - shift.y };
  const [vx, vy] = DIR_VECTOR[dir];
  const nudged = Math.hypot(shift.x, shift.y) > 0.01;

  const nd = doc.scene.pictureStyle.nodeDistance ?? [CM, CM];
  const name = callName(doc, pl.of.node) + (pl.of.anchor ? ` (${pl.of.anchor})` : "");
  let text: string;
  let legs: RelationView["legs"];
  if (vx !== 0 && vy !== 0) {
    // TikZ writes `above right=<vertical> and <horizontal>`: each number goes on its own line.
    const v = len(pl.distance?.[0], nd[0]);
    const h = len(pl.distance?.[1] ?? pl.distance?.[0], nd[1]);
    text = `${v} ${vy > 0 ? "above" : "below"}, ${h} ${vx > 0 ? "right" : "left"} of ${name}`;
    const corner = { x: b0.x, y: a.y };
    legs = [
      { from: a, to: corner, label: h },
      { from: corner, to: b0, label: v },
    ];
  } else {
    const d = len(pl.distance?.[0], vx !== 0 ? nd[1] : nd[0]);
    text = `${d} ${vx > 0 ? "right of" : vx < 0 ? "left of" : vy > 0 ? "above" : "below"} ${name}`;
    legs = [{ from: a, to: b0, label: d }];
  }
  if (nudged) {
    const parts: string[] = [];
    if (Math.abs(shift.y) > 0.01) parts.push(`${cm(shift.y)} ${shift.y > 0 ? "up" : "down"}`);
    if (Math.abs(shift.x) > 0.01) parts.push(`${cm(shift.x)} ${shift.x > 0 ? "right" : "left"}`);
    text += `, nudged ${parts.join(" and ")}`;
  }
  if (onGrid) text += " (centre to centre)";
  return { ref, legs, nudge: nudged ? [b0, b] : null, text, under: { x: sn.center.x, y: sn.center.y - sn.hh - sn.outerSep } };
}
