/**
 * Relationship-aware moving (SPEC §4.2). Given where the user wants a node to
 * be, write the *smallest* change that gets it there while keeping the kind of
 * placement the user chose:
 *   relative  → solve for distance (and direction, if a quadrant was crossed)
 *   absolute  → rewrite the coordinate in the user's own units/form
 *   anchored  → rewrite/insert the offset in `($(a.east)+(dx,dy)$)`
 */
import { minimalEdit, type ParsedDoc, type TextEdit } from "../document";
import type { AnchorRef, Direction, Id, IRNode, PointExpr } from "../ir";
import { anchorPoint } from "../layout/geometry";
import { applyTransform, DIR_VECTOR, invert, OPPOSITE_ANCHOR, SIDE_ANCHOR, type Transform } from "../layout/layout";
import { DIR_WORDS } from "../layout/style";
import type { Pt, SceneNode } from "../layout/scene";
import type { CoordSyntax, OptionEntrySyntax, OptionsSyntax, Range } from "../tikz/syntax";
import { fmt, fromPt, parseLength, PT_PER, type Unit } from "../tikz/units";
import { reEscape, removeEntry, setOptionEdits } from "./text";

const CM = PT_PER.cm;

export interface MoveOptions {
  /** Round distances to 0.1cm and keep nodes aligned within a tolerance. */
  snap: boolean;
}

export function transformFor(doc: ParsedDoc, scope?: Id): Transform {
  return doc.scene.transforms.get(scope ?? "") ?? doc.scene.transforms.get("")!;
}

function fmtLen(pt: number, unit: Unit, unitless = CM, step = 0.01): string {
  const v = unit === "" ? pt / unitless : fromPt(pt, unit);
  const stepped = Math.round(v / step) * step;
  return fmt(stepped) + unit;
}

/** Offset from a node's centre to one of its anchors. */
function anchorOffset(sn: SceneNode, anchor: string): Pt {
  const p = anchorPoint({ ...sn, center: { x: 0, y: 0 } }, anchor);
  return p;
}

export interface RelativeSolution {
  direction: Direction;
  /** [d] or [vertical, horizontal], in pt. */
  distances: number[];
  /** A nudge written next to the direction, e.g. `right=1.5cm of a, yshift=0.4cm` (pt). */
  shift?: { key: "xshift" | "yshift"; d: number };
}

/**
 * Inverse of the positioning library: which direction/distance puts `sn`'s
 * centre at `center` relative to `target`?
 *
 * With `shift`, a node that still overlaps its target side by side (or one
 * above the other) is written as `right=1.5cm of a, yshift=0.4cm` instead of
 * `above right=-0.6cm and 1.5cm of a`: same position, and it reads the way
 * people describe it.
 */
export function solveRelative(sn: SceneNode, center: Pt, target: SceneNode, onGrid: boolean, targetAnchor: string | undefined, opts: MoveOptions & { current?: Direction; shift?: boolean }): RelativeSolution {
  const delta = { x: center.x - target.center.x, y: center.y - target.center.y };
  const tolY = opts.snap ? Math.max(0.25 * CM, Math.min(sn.hh, target.hh) * 0.6) : 0.01 * CM;
  const tolX = opts.snap ? Math.max(0.25 * CM, Math.min(sn.hw, target.hw) * 0.6) : 0.01 * CM;
  let dir: Direction;
  const alignedH = Math.abs(delta.y) <= tolY;
  const alignedV = Math.abs(delta.x) <= tolX;
  if (alignedH && (!alignedV || Math.abs(delta.x) >= Math.abs(delta.y))) dir = delta.x >= 0 ? "right" : "left";
  else if (alignedV) dir = delta.y >= 0 ? "above" : "below";
  else dir = `${delta.y >= 0 ? "above" : "below"} ${delta.x >= 0 ? "right" : "left"}` as Direction;

  const refAnchor = targetAnchor ?? (onGrid ? "center" : SIDE_ANCHOR[dir]);
  const ref = anchorPoint(target, refAnchor);
  const own = onGrid ? { x: 0, y: 0 } : anchorOffset(sn, OPPOSITE_ANCHOR[dir]);
  const at = { x: center.x + own.x, y: center.y + own.y };
  const [vx, vy] = DIR_VECTOR[dir];
  const dh = (at.x - ref.x) * (vx || 1);
  const dv = (at.y - ref.y) * (vy || 1);
  if (vx !== 0 && vy !== 0) {
    // A negative gap means the boxes still overlap on that axis: say it as one side plus a nudge.
    if (opts.shift && !onGrid && !targetAnchor && (dv < 0) !== (dh < 0)) {
      const side = (dv < 0 ? (vx > 0 ? "right" : "left") : vy > 0 ? "above" : "below") as Direction;
      const r = anchorPoint(target, SIDE_ANCHOR[side]);
      const o = anchorOffset(sn, OPPOSITE_ANCHOR[side]);
      const p = { x: center.x + o.x, y: center.y + o.y };
      const [sx, sy] = DIR_VECTOR[side];
      return sx !== 0
        ? { direction: side, distances: [(p.x - r.x) * sx], shift: { key: "yshift", d: p.y - r.y } }
        : { direction: side, distances: [(p.y - r.y) * sy], shift: { key: "xshift", d: p.x - r.x } };
    }
    return { direction: dir, distances: [dv, dh] };
  }
  return { direction: dir, distances: [vx !== 0 ? dh : dv] };
}

const SHIFT_KEYS = ["xshift", "yshift"] as const;

/**
 * The node's own `xshift`/`yshift` entries, if Anchor can rewrite them: plain
 * lengths, all in `list`, no `shift={…}`, and nothing shifted by a style.
 * Returns null when the node is shifted in some other way (leave it alone).
 */
export function ownShift(n: IRNode, sn: SceneNode, list: OptionsSyntax | undefined): { entries: OptionEntrySyntax[]; x: number; y: number } | null {
  if (n.options.some((o) => o.key === "shift")) return null;
  const all = n.src.optionLists.flatMap((l) => l.entries.filter((e) => (SHIFT_KEYS as readonly string[]).includes(e.key)));
  const entries = list ? list.entries.filter((e) => (SHIFT_KEYS as readonly string[]).includes(e.key)) : [];
  if (all.length !== entries.length) return null;
  let x = 0;
  let y = 0;
  for (const e of entries) {
    const l = e.value ? parseLength(e.value) : null;
    if (!l) return null;
    // `xshift=1` means 1pt, unlike coordinates.
    const v = l.unit === "" ? l.value : l.value * PT_PER[l.unit];
    if (e.key === "xshift") x += v;
    else y += v;
  }
  if (Math.abs(x - sn.style.shiftX) > 0.01 || Math.abs(y - sn.style.shiftY) > 0.01) return null;
  return { entries, x, y };
}

/**
 * Edits that set the node's own nudge to `shift` (or remove it), next to the
 * placement entry, which is rewritten to `entryText`.
 */
export function placementWithShift(src: string, list: OptionsSyntax, entry: Range, entryText: string, own: { entries: OptionEntrySyntax[] }, shift: { key: string; text: string } | null): TextEdit[] {
  const edits: TextEdit[] = [];
  const same = shift && own.entries.find((e) => e.key === shift.key);
  edits.push(...minimalEdit(src, entry.from, entry.to, shift && !same ? `${entryText}, ${shift.key}=${shift.text}` : entryText));
  for (const e of own.entries) {
    if (e === same) edits.push(...minimalEdit(src, e.from, e.to, `${shift!.key}=${shift!.text}`));
    else edits.push(removeEntry(src, list, e));
  }
  return edits;
}

/** Text of the `of …` target as written (keeps `a.north` etc.). */
function targetText(entryValue: string): string {
  const m = /\bof\s+(.+)$/s.exec(entryValue);
  return m ? m[1].trim() : "";
}

export function moveNode(doc: ParsedDoc, id: Id, center: Pt, opts: MoveOptions): TextEdit[] {
  const node = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (!node || node.type !== "node" || !sn || node.readonly) return [];
  const src = doc.source;
  const pl = node.placement;

  if (pl.kind === "relative") {
    const target = doc.scene.nodes.get(pl.of.node);
    if (!target || !pl.entry) return [];
    const onGrid = pl.onGrid || sn.style.onGrid;
    const entry = pl.entry;
    const list = node.src.optionLists.find((l) => l.from <= entry.from && entry.to <= l.to);
    const own = pl.legacy ? null : ownShift(node, sn, list);
    const sol = solveRelative(sn, center, target, onGrid, pl.of.anchor, { ...opts, current: pl.direction, shift: !!own });
    const unit: Unit = pl.distance?.[0]?.unit || "cm";
    const step = opts.snap ? (unit === "mm" ? 1 : unit === "pt" ? 1 : 0.1) : 0.01;
    const nd = doc.scene.pictureStyle.nodeDistance ?? [CM, CM];
    let distText: string;
    if (sol.distances.length === 2) {
      distText = `${fmtLen(sol.distances[0], unit, CM, step)} and ${fmtLen(sol.distances[1], unit, CM, step)}`;
    } else {
      const d = sol.distances[0];
      const isH = sol.direction === "left" || sol.direction === "right";
      const ndv = isH ? nd[1] : nd[0];
      // Keep the short `right=of a` form if the user wrote it and the distance still matches.
      distText = !pl.distance && !pl.legacy && Math.abs(d - ndv) < 0.03 * CM ? "" : fmtLen(d, unit, CM, step);
    }
    // Legacy `below of=a` can't carry a distance: upgrade it to positioning + on grid.
    const tgt = pl.legacy ? (pl.entry.value ?? "").replace(/^{|}$/g, "").trim() : targetText(pl.entry.value ?? "");
    const newText = `${sol.direction}=${distText ? distText + " " : ""}of ${tgt}${pl.legacy ? ", on grid" : ""}`;
    if (own && list && (own.entries.length || sol.shift)) {
      const shiftText = sol.shift ? fmtLen(sol.shift.d, unit, CM, step) : null;
      const keep = sol.shift && shiftText && parseFloat(shiftText) !== 0 ? { key: sol.shift.key, text: shiftText } : null;
      return placementWithShift(src, list, entry, newText, own, keep);
    }
    return minimalEdit(src, pl.entry.from, pl.entry.to, newText);
  }

  if (pl.kind === "at") {
    const t = transformFor(doc, node.scope);
    const anchorName = sn.style.anchor ?? (sn.style.placeDir ? OPPOSITE_ANCHOR[sn.style.placeDir] : "center");
    const off = anchorOffset(sn, anchorName);
    const P = { x: center.x + off.x - sn.style.shiftX, y: center.y + off.y - sn.style.shiftY };
    const p = pl.point;
    if (!p) {
      // `\node (a) {A};` — no `at` yet: insert one before the text.
      const local = invert(t, P);
      const at = `at (${fmt(local.x / t.xUnit)},${fmt(local.y / t.yUnit)}) `;
      const pos = node.src.text ? node.src.text.from - 1 : node.src.spec.to;
      return [{ from: pos, to: pos, insert: at }];
    }
    return movePointExpr(doc, p, P, t, node);
  }
  return [];
}

/** Rewrites a coordinate so it resolves to absolute point P. */
export function movePointExpr(doc: ParsedDoc, p: PointExpr, P: Pt, t: Transform, node?: IRNode): TextEdit[] {
  const src = doc.source;
  const co = p.src;
  if (!co) return [];
  if (p.kind === "xy" && co.value.kind === "xy") {
    const local = invert(t, P);
    const xs = fmtLen(local.x, p.x.unit, t.xUnit);
    const ys = fmtLen(local.y, p.y.unit, t.yUnit);
    return [...minimalEdit(src, co.value.xRange.from, co.value.xRange.to, xs), ...minimalEdit(src, co.value.yRange.from, co.value.yRange.to, ys)];
  }
  if (p.kind === "polar" && co.value.kind === "polar") {
    const local = invert(t, P);
    const r = Math.hypot(local.x, local.y);
    const ang = (Math.atan2(local.y, local.x) * 180) / Math.PI;
    return [
      ...minimalEdit(src, co.value.angleRange.from, co.value.angleRange.to, fmt(ang, 1)),
      ...minimalEdit(src, co.value.radiusRange.from, co.value.radiusRange.to, fmtLen(r, p.radius.unit, t.xUnit)),
    ];
  }
  if (p.kind === "node" || p.kind === "offset") {
    const ref = refPointOf(doc, p.ref);
    if (!ref) return [];
    const dx = (P.x - ref.x) / CM;
    const dy = (P.y - ref.y) / CM;
    if (p.kind === "offset" && p.dxRange && p.dyRange) {
      const ux = p.dx.unit;
      const uy = p.dy.unit;
      return [
        ...minimalEdit(src, p.dxRange.from, p.dxRange.to, fmtLen(dx * CM, ux)),
        ...minimalEdit(src, p.dyRange.from, p.dyRange.to, fmtLen(dy * CM, uy)),
      ];
    }
    const refText = refTextOf(doc, p.ref);
    if (Math.abs(dx) < 0.005 && Math.abs(dy) < 0.005) return minimalEdit(src, co.inner.from, co.inner.to, refText);
    return minimalEdit(src, co.inner.from, co.inner.to, `$(${refText})+(${fmt(dx)},${fmt(dy)})$`);
  }
  void node;
  return [];
}

function refPointOf(doc: ParsedDoc, r: AnchorRef): Pt | null {
  const n = doc.scene.nodes.get(r.node);
  return n ? anchorPoint(n, r.anchor) : null;
}

function refTextOf(doc: ParsedDoc, r: AnchorRef): string {
  const n = doc.byId.get(r.node);
  const name = n && n.type === "node" ? (n.name ?? r.node) : r.node;
  return r.anchor ? `${name}.${r.anchor}` : name;
}

/** Moves several nodes by the same delta, skipping relations that stay rigid. */
export function moveNodes(doc: ParsedDoc, moves: { id: Id; center: Pt }[], opts: MoveOptions): TextEdit[] {
  const moving = new Set(moves.map((m) => m.id));
  const edits: TextEdit[] = [];
  for (const m of moves) {
    const n = doc.byId.get(m.id);
    if (n?.type === "node" && n.placement.kind === "relative" && moving.has(n.placement.of.node)) continue;
    if (n?.type === "node" && n.placement.kind === "at" && n.placement.point && (n.placement.point.kind === "node" || n.placement.point.kind === "offset") && moving.has(n.placement.point.ref.node)) continue;
    edits.push(...moveNode(doc, m.id, m.center, opts));
  }
  return edits;
}

/**
 * Moves a path vertex to P. Absolute xy/polar coordinates are rewritten
 * directly; a relative `+(…)`/`++(…)` coordinate keeps its form and gets a
 * new offset from `base` (the point it is relative to).
 */
export function moveCoord(doc: ParsedDoc, co: CoordSyntax, p: PointExpr, scope: Id | undefined, P: Pt, base?: Pt): TextEdit[] {
  const t = transformFor(doc, scope);
  if (!co.rel) return movePointExpr(doc, p, P, t);
  if (p.kind !== "rel" || !base || (p.delta.kind !== "xy" && p.delta.kind !== "polar")) return [];
  // invert(t, Q) must give the local offset L⁻¹(P − base).
  const o = applyTransform(t, { x: 0, y: 0 });
  return movePointExpr(doc, { ...p.delta, src: co }, { x: P.x - base.x + o.x, y: P.y - base.y + o.y }, t);
}

/* ── names and relative placement ─────────────────────────────────────────── */

/** Ensures a node has a name; returns the name and the edits to add it. */
export function ensureName(doc: ParsedDoc, id: Id, preferred?: string): { name: string; edits: TextEdit[] } {
  const n = doc.byId.get(id);
  if (!n || n.type !== "node") return { name: id, edits: [] };
  if (n.name) return { name: n.name, edits: [] };
  const taken = new Set(doc.diagram.names.keys());
  let base = preferred || slug(n.text) || (n.isCoordinate ? "p" : "node");
  if (taken.has(base) || !preferred) {
    let k = 1;
    const b0 = base;
    if (taken.has(base) || base === "node" || base === "p") {
      while (taken.has(`${b0}${k}`)) k++;
      base = `${b0}${k}`;
    }
  }
  const pos = n.src.text ? n.src.text.from - 1 : n.src.spec.to;
  if (n.readonly) return { name: base, edits: [] };
  return { name: base, edits: [{ from: pos, to: pos, insert: `(${base}) ` }] };
}

function slug(text: string): string {
  return text
    .replace(/\$([^$]*)\$/g, (_, m: string) => m.replace(/\\([A-Za-z]+)/g, "$1"))
    .replace(/\\[A-Za-z]+/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase()
    .slice(0, 12)
    .replace(/^[0-9]+/, "");
}

/** Finds a node that `center` lines up with (for the "Place relative to a?" chip). */
export function suggestRelative(doc: ParsedDoc, center: Pt, exclude: Set<Id>, tol = 0.05 * CM): { target: Id; direction: Direction } | null {
  let best: { target: Id; direction: Direction; d: number } | null = null;
  for (const [id, sn] of doc.scene.nodes) {
    if (exclude.has(id) || sn.isLabel || sn.shape === "coordinate") continue;
    const item = doc.byId.get(id);
    if (!item || item.type !== "node" || item.readonly) continue;
    const dx = center.x - sn.center.x;
    const dy = center.y - sn.center.y;
    let direction: Direction | null = null;
    if (Math.abs(dy) <= tol && Math.abs(dx) > tol) direction = dx > 0 ? "right" : "left";
    else if (Math.abs(dx) <= tol && Math.abs(dy) > tol) direction = dy > 0 ? "above" : "below";
    if (!direction) continue;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { target: id, direction, d };
  }
  return best && { target: best.target, direction: best.direction };
}

/** Nodes whose position depends on `id`, directly or through others (`right=of x`, `at (x.east)`). */
export function dependentsOf(doc: ParsedDoc, id: Id): Set<Id> {
  const refOf = (n: IRNode): Id | undefined => {
    const pl = n.placement;
    if (pl.kind === "relative") return pl.of.node;
    if (pl.kind === "at" && pl.point && (pl.point.kind === "node" || pl.point.kind === "offset")) return pl.point.ref.node;
    return undefined;
  };
  const out = new Set<Id>();
  for (const it of doc.diagram.items) {
    if (it.type !== "node" || it.id === id) continue;
    let cur: IRNode | undefined = it;
    for (let depth = 0; cur && depth < 100; depth++) {
      const r = refOf(cur);
      if (!r) break;
      if (r === id) {
        out.add(it.id);
        break;
      }
      const next = doc.byId.get(r);
      cur = next?.type === "node" ? next : undefined;
    }
  }
  return out;
}

/**
 * For a node placed relative to one node but now lined up with a nearer one:
 * the nearer one (for the "Place below B instead?" chip). Never a node that
 * depends on this one, which would make the two refer to each other.
 */
export function suggestReanchor(doc: ParsedDoc, id: Id, tol = 0.05 * CM): { target: Id; direction: Direction } | null {
  const n = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (n?.type !== "node" || n.placement.kind !== "relative" || n.readonly || !sn) return null;
  const current = doc.scene.nodes.get(n.placement.of.node);
  if (!current) return null;
  const exclude = new Set<Id>([id, n.placement.of.node, ...dependentsOf(doc, id)]);
  const s = suggestRelative(doc, sn.center, exclude, tol);
  if (!s) return null;
  const t = doc.scene.nodes.get(s.target)!;
  const dist = (a: SceneNode) => Math.hypot(a.center.x - sn.center.x, a.center.y - sn.center.y);
  return dist(t) < dist(current) ? s : null;
}

/** Converts an absolutely placed node to `dir=d of target` (keeps its position). */
export function makeRelative(doc: ParsedDoc, id: Id, targetId: Id, opts: MoveOptions = { snap: false }): TextEdit[] {
  const node = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  const target = doc.scene.nodes.get(targetId);
  if (!node || node.type !== "node" || !sn || !target || node.readonly || node.placement.kind !== "at") return [];
  const src = doc.source;
  const { name, edits } = ensureName(doc, targetId);
  const sol = solveRelative(sn, sn.center, target, sn.style.onGrid, undefined, { snap: opts.snap });
  // With snapping: round to 0.1cm, and use the picture's node distance when it's that close.
  const step = opts.snap ? 0.1 : 0.01;
  const nd = doc.scene.pictureStyle.nodeDistance ?? [CM, CM];
  let dist: string;
  if (sol.distances.length === 2) dist = `${fmtLen(sol.distances[0], "cm", CM, step)} and ${fmtLen(sol.distances[1], "cm", CM, step)}`;
  else {
    const isH = sol.direction === "left" || sol.direction === "right";
    const ndv = isH ? nd[1] : nd[0];
    dist = opts.snap && Math.abs(sol.distances[0] - ndv) <= 0.1 * CM ? "" : fmtLen(sol.distances[0], "cm", CM, step);
  }
  const entry = `${sol.direction}=${dist ? `${dist} ` : ""}of ${name}`;
  const out: TextEdit[] = [...edits];
  // remove ` at (…)`
  if (node.src.at) {
    const before = src.slice(0, node.src.at.from);
    const m = /\s*\bat\s*$/.exec(before);
    if (m) out.push({ from: node.src.at.from - m[0].length, to: node.src.at.to, insert: "" });
  }
  const firstOpts = node.src.optionLists[0];
  const createAt = firstOpts ? firstOpts.from : createOptionsPos(doc, node);
  out.push(...setOptionEdits(src, firstOpts, createAt, entry.split("=")[0], entry.slice(entry.indexOf("=") + 1)));
  return out;
}

/** Where to create `[...]` for a node without options: right after `\node` / `node`. */
export function createOptionsPos(doc: ParsedDoc, node: IRNode): number {
  const src = doc.source;
  const s = node.src.spec.from;
  const m = /^(\\node|\\coordinate|node|coordinate)/.exec(src.slice(s));
  return m ? s + m[0].length : s;
}

/** Replaces an edge endpoint coordinate with a new node/anchor reference. */
export function reconnectEdge(doc: ParsedDoc, edgeId: Id, end: "from" | "to", ref: AnchorRef): TextEdit[] {
  const e = doc.byId.get(edgeId);
  if (!e || e.type !== "edge" || e.readonly) return [];
  const co = end === "from" ? e.src.fromCoord : e.src.toCoord;
  if (!co) return [];
  const { name, edits } = ensureName(doc, ref.node);
  const text = ref.anchor ? `${name}.${ref.anchor}` : name;
  return [...edits, ...minimalEdit(doc.source, co.inner.from, co.inner.to, text)];
}

export { reEscape };

/* ── labels on paths ──────────────────────────────────────────────────────── */

const LABEL_DIRS = ["right", "above right", "above", "above left", "left", "below left", "below", "below right"] as const;

/**
 * Moves a node that sits on a path (e.g. the label of a force vector) so its
 * centre lands near P, by rewriting its placement key: `node[above=3mm]`.
 * The path itself is untouched. Returns [] for nodes positioned in ways we
 * don't rewrite (explicit `anchor=`, `xshift`/`yshift`).
 */
export function moveLabel(doc: ParsedDoc, id: Id, P: Pt, opts: { snap: boolean }): TextEdit[] {
  const n = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (n?.type !== "node" || n.placement.kind !== "onPath" || !sn) return [];
  if (n.options.some((o) => o.key === "anchor" || o.key === "xshift" || o.key === "yshift" || o.key === "shift")) return [];
  const st = sn.style;
  const curAnchor = st.placeDir ? OPPOSITE_ANCHOR[st.placeDir as Direction] : "center";
  const cur = anchorOffset(sn, curAnchor);
  // The point on the path the node is attached to.
  const ref = { x: sn.center.x + cur.x - st.shiftX, y: sn.center.y + cur.y - st.shiftY };
  const v = { x: P.x - ref.x, y: P.y - ref.y };
  const dirKeys = [...DIR_WORDS];
  // Dropped on the point itself: centre the node there.
  if (Math.hypot(v.x, v.y) < 0.12 * CM) return setOptionEdits(doc.source, n.src.optionLists.find((l) => l.entries.some((e) => DIR_WORDS.has(e.key))), createOptionsPos(doc, n), dirKeys[0], null, { removeKeys: dirKeys });
  const ang = (Math.atan2(v.y, v.x) * 180) / Math.PI;
  const dir = LABEL_DIRS[((Math.round(ang / 45) % 8) + 8) % 8];
  // Gap between the point and the node's facing anchor if its centre were at P.
  const off = anchorOffset(sn, OPPOSITE_ANCHOR[dir as Direction]);
  const g = { x: P.x + off.x - ref.x, y: P.y + off.y - ref.y };
  const gx = dir.includes("left") ? -g.x : g.x;
  const gy = dir.includes("below") ? -g.y : g.y;
  const raw = dir === "left" || dir === "right" ? gx : dir === "above" || dir === "below" ? gy : (gx + gy) / 2;
  const mm = raw / PT_PER.mm;
  const val = opts.snap ? Math.round(mm) : Math.round(mm * 10) / 10;
  const value = val <= 0 ? true : `${fmt(val)}mm`;
  const list = n.src.optionLists.find((l) => l.entries.some((e) => DIR_WORDS.has(e.key))) ?? n.src.optionLists[0];
  return setOptionEdits(doc.source, list, createOptionsPos(doc, n), dir, value, { removeKeys: dirKeys });
}
