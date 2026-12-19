/**
 * Building relationships ("Attach to"), the counterpart of Detach.
 *
 * Every link is made from where things are *now*: attaching a node to another
 * writes the `right=… of …` that keeps it exactly where it is (within
 * alignment snapping); attaching a path end writes `(name.anchor)` for the
 * anchor nearest that end. Anything can be a target:
 *  - any node, named or not (an unnamed one gets a name, e.g. `(x)`), including
 *    text on a path like an axis label;
 *  - the start or end of a path, e.g. an axis tip (it gets a named
 *    `coordinate` on that path).
 * TikZ needs a name defined before it's used, so when the target is written
 * later in the code, one of the two statements is moved (see reorderForReference).
 */
import { applyEdits, diffStrings, minimalEdit, type ParsedDoc, type TextEdit } from "../document";
import type { Id, Item } from "../ir";
import { anchorPoint, SNAP_ANCHORS } from "../layout/geometry";
import { applyTransform, lengthPt, type Transform } from "../layout/layout";
import type { Pt, SceneNode } from "../layout/scene";
import { parseAndLower } from "../tikz/lower";
import type { CoordSyntax, PathItem, PathStatement, Statement } from "../tikz/syntax";
import { fmt, parseLength } from "../tikz/units";
import { reorderForReference, replacePlacement, type OpResult } from "./edit";
import { ensureName, makeRelative, ownShift, placementWithShift, solveRelative, transformFor } from "./move";
import { slugName, uniqueName } from "./text";

const CM = 28.45274;

/** Something a node or a path end can be attached to. */
export type LinkTarget =
  | { kind: "node"; id: Id; label: string; at: Pt }
  | { kind: "pathEnd"; path: Id; end: "start" | "end"; label: string; at: Pt };

type CoordItem = { kind: "coord" } & CoordSyntax;

/* ── finding path statements and their ends ─────────────────────────────── */

function eachPath(doc: ParsedDoc, fn: (items: PathItem[], t: Transform, stmt: PathStatement) => void) {
  const pic = doc.tree.pictures[doc.pictureIndex];
  if (!pic) return;
  const scopeOf = new Map<number, Id | undefined>();
  for (const it of doc.diagram.items) if ("scope" in it) scopeOf.set(it.src.stmt.from, it.scope as Id | undefined);
  const walk = (body: Statement[]) => {
    for (const s of body) {
      if (s.kind === "scope") walk(s.body);
      else if (s.kind === "path") fn(s.items, transformFor(doc, scopeOf.get(s.from)), s);
    }
  };
  walk(pic.body);
}

function statementOf(doc: ParsedDoc, id: Id): { items: PathItem[]; t: Transform; stmt: PathStatement } | null {
  const it = doc.byId.get(id);
  if (!it || (it.type !== "path" && it.type !== "edge") || it.readonly) return null;
  let found: { items: PathItem[]; t: Transform; stmt: PathStatement } | null = null;
  eachPath(doc, (items, t, stmt) => {
    if (stmt.from === it.src.stmt.from) found = { items, t, stmt };
  });
  return found;
}

/** The first or last coordinate of a path statement (closed paths have no free end). */
function endCoord(items: PathItem[], end: "start" | "end"): CoordItem | null {
  if (items.some((i) => i.kind === "cycle" || i.kind === "unknown")) return null;
  const coords = items.filter((i): i is CoordItem => i.kind === "coord");
  return (end === "start" ? coords[0] : coords[coords.length - 1]) ?? null;
}

function nodeByName(doc: ParsedDoc, name: string) {
  const id = doc.diagram.names.get(name);
  const n = id ? doc.byId.get(id) : undefined;
  return n?.type === "node" ? n : undefined;
}

/** Where a coordinate resolves, following `+`/`++` steps from the path start. */
function resolvedPoints(doc: ParsedDoc, items: PathItem[], t: Transform): Map<CoordItem, Pt> {
  const out = new Map<CoordItem, Pt>();
  let cur: Pt | null = null;
  for (const it of items) {
    if (it.kind !== "coord") continue;
    let p: Pt | null = null;
    const v = it.value;
    if (v.kind === "node") {
      const n = nodeByName(doc, v.name);
      const sn = n && doc.scene.nodes.get(n.id);
      p = sn ? anchorPoint(sn, v.anchor ?? "center") : null;
    } else if (v.kind === "xy" && !it.options) {
      const x = parseLength(v.x);
      const y = parseLength(v.y);
      if (x && y) {
        const local = { x: lengthPt(x, t.xUnit), y: lengthPt(y, t.yUnit) };
        if (it.rel && cur) {
          const o = applyTransform(t, { x: 0, y: 0 });
          const d = applyTransform(t, local);
          p = { x: cur.x + d.x - o.x, y: cur.y + d.y - o.y };
        } else if (!it.rel) p = applyTransform(t, local);
      }
    }
    if (p) {
      out.set(it, p);
      if (!(it.rel === "+")) cur = p;
    }
  }
  return out;
}

function pathEndPoint(doc: ParsedDoc, id: Id, end: "start" | "end"): Pt | null {
  const ps = statementOf(doc, id);
  if (!ps) return null;
  const c = endCoord(ps.items, end);
  return c ? (resolvedPoints(doc, ps.items, ps.t).get(c) ?? null) : null;
}

/* ── targets ─────────────────────────────────────────────────────────────── */

/** A readable name for a node: its TikZ name, or its text. */
export function displayName(doc: ParsedDoc, id: Id): string {
  const n = doc.byId.get(id);
  if (n?.type !== "node") return id;
  if (n.name) return n.name;
  const t = n.text.replace(/\$/g, "").replace(/\\(?:tfrac|frac)\{([^}]*)\}\{([^}]*)\}/g, "$1/$2").replace(/\\([A-Za-z]+)/g, "$1").replace(/[{}]/g, "").trim();
  return t ? `"${t.length > 18 ? `${t.slice(0, 17)}…` : t}"` : "unnamed node";
}

/**
 * Everything `id` could be attached to, nearest first. Excludes the object
 * itself, its own path labels, nodes made by loops (they can't be named) and
 * labels drawn by `label=` (not addressable in TikZ: detach one first).
 */
export function linkTargets(doc: ParsedDoc, id: Id, from?: Pt): LinkTarget[] {
  const origin = from ?? doc.scene.nodes.get(id)?.center ?? { x: 0, y: 0 };
  const out: LinkTarget[] = [];
  for (const it of doc.diagram.items) {
    if (it.id === id) continue;
    if (it.type === "node") {
      const sn = doc.scene.nodes.get(it.id);
      if (!sn || sn.isLabel || (!it.name && !nameable(it))) continue;
      if (it.placement.kind === "onPath" && it.placement.owner === id) continue;
      out.push({ kind: "node", id: it.id, label: displayName(doc, it.id), at: sn.center });
    } else if (it.type === "path" || it.type === "edge") {
      const ps = statementOf(doc, it.id);
      if (!ps) continue;
      // Name the line by its text if it carries some (an axis labelled $x$ → the "x" line).
      const tag = doc.diagram.items.find((o) => o.type === "node" && o.placement.kind === "onPath" && o.placement.owner === it.id && o.text.trim());
      const what = tag ? `${displayName(doc, tag.id)} line` : it.type === "edge" ? "edge" : "line";
      for (const end of ["start", "end"] as const) {
        const c = endCoord(ps.items, end);
        // Ends already on a node: attach to that node instead.
        if (!c || c.value.kind === "node") continue;
        const p = resolvedPoints(doc, ps.items, ps.t).get(c);
        if (p) out.push({ kind: "pathEnd", path: it.id, end, label: `${end === "start" ? "Start" : "End"} of ${what} (${fmt(p.x / CM, 1)}, ${fmt(p.y / CM, 1)})`, at: p });
      }
    }
  }
  const d = (t: LinkTarget) => Math.hypot(t.at.x - origin.x, t.at.y - origin.y);
  return out.sort((a, b) => d(a) - d(b));
}

/* ── naming a target ─────────────────────────────────────────────────────── */

/** The name to reference a target by, plus the edits that give it one if needed. */
function targetName(doc: ParsedDoc, t: LinkTarget): { name: string; edits: TextEdit[] } | null {
  if (t.kind === "node") {
    const n = doc.byId.get(t.id);
    if (n?.type !== "node") return null;
    if (n.name) return { name: n.name, edits: [] };
    if (!nameable(n)) return null;
    const preferred = slugName(n.text) || undefined;
    // Text on a path (an axis label) is "read-only" for dragging, but can still be named.
    const asEditable = n.readonly ? { ...doc, byId: new Map(doc.byId).set(n.id, { ...n, readonly: undefined }) } : doc;
    return ensureName(asEditable, t.id, preferred && !doc.diagram.names.has(preferred) ? preferred : undefined);
  }
  const ps = statementOf(doc, t.path);
  const c = ps && endCoord(ps.items, t.end);
  if (!ps || !c) return null;
  // Reuse a coordinate already named right after this point.
  const after = ps.items[ps.items.indexOf(c) + 1];
  if (after?.kind === "node" && after.isCoordinate && after.name) return { name: after.name.text, edits: [] };
  const name = uniqueName(t.end === "end" ? "tip" : "start", new Set(doc.diagram.names.keys()));
  return { name, edits: [{ from: c.to, to: c.to, insert: ` coordinate (${name})` }] };
}

/* ── re-parsing after edits (to fix statement order) ─────────────────────── */

/** Position `pos` after applying non-overlapping `edits`. */
function mapPos(pos: number, edits: TextEdit[]): number {
  let out = pos;
  for (const e of edits) if (e.to <= pos && !(e.from === pos && e.to === pos)) out += e.insert.length - (e.to - e.from);
  return out;
}

/** The same item in a re-lowered document (matched by statement and order within it). */
function sameItem(doc: ParsedDoc, doc2: Pick<ParsedDoc, "diagram">, it: Item, edits: TextEdit[]): Item | undefined {
  const siblings = doc.diagram.items.filter((i) => i.src.stmt.from === it.src.stmt.from);
  const k = siblings.indexOf(it);
  const from = mapPos(it.src.stmt.from, edits);
  return doc2.diagram.items.filter((i) => i.src.stmt.from === from)[k];
}

/**
 * Applies `edits` (all computed against `doc`), then, if `subject` now refers
 * to `target` but is written before it, moves one of the two statements.
 */
function withOrder(doc: ParsedDoc, subject: Item, target: Item | undefined, edits: TextEdit[]): OpResult {
  if (!target || target.src.stmt.from <= subject.src.stmt.from) return edits;
  const s1 = applyEdits(doc.source, edits);
  const { tree, diagram } = parseAndLower(s1, doc.pictureIndex);
  const doc2: ParsedDoc = { ...doc, source: s1, tree, diagram, byId: new Map(diagram.items.map((i) => [i.id, i])) };
  const subj2 = sameItem(doc, doc2, subject, edits);
  const tgt2 = sameItem(doc, doc2, target, edits);
  if (!subj2 || !tgt2) return { error: "Couldn't reorder the code for this link." };
  const r = reorderForReference(doc2, subj2, tgt2, []);
  if (!Array.isArray(r)) return r;
  return diffStrings(doc.source, applyEdits(s1, r));
}

function targetItem(doc: ParsedDoc, t: LinkTarget): Item | undefined {
  return doc.byId.get(t.kind === "node" ? t.id : t.path);
}

function asPoint(id: string, at: Pt): SceneNode {
  return { kind: "node", id, ownerId: id, center: at, shape: "coordinate", hw: 0, hh: 0, outerSep: 0, rotate: 0, style: undefined as never, text: "", textBox: { width: 0, height: 0, depth: 0 }, isLabel: false };
}

/* ── operations ──────────────────────────────────────────────────────────── */

/**
 * Places node `id` relative to `target`, keeping it where it is: e.g.
 * `\node[right=1.2cm of x]`. Pass `direction`/`distance` to set them instead.
 */
export function attachNode(doc: ParsedDoc, id: Id, target: LinkTarget, fixed?: { direction: string; distance: string }): OpResult {
  const n = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (n?.type !== "node" || !sn || n.readonly) return { error: "This node's position is set by code." };
  if (n.placement.kind === "onPath") return { error: "This text sits on a line. Detach the line first, or move the line." };
  if (target.kind === "node" && target.id === id) return { error: "A node can't be placed relative to itself." };
  const named = targetName(doc, target);
  if (!named) return { error: "That can't be linked to." };
  const relEntry = n.placement.kind === "relative" ? n.placement.entry : undefined;
  const list = relEntry ? n.src.optionLists.find((l) => l.from <= relEntry.from && relEntry.to <= l.to) : n.src.optionLists[0];
  const own = fixed ? null : ownShift(n, sn, list);
  let entry: string;
  let nudge: { key: string; text: string } | null = null;
  if (fixed) entry = `${fixed.direction}=${fixed.distance.trim() ? `${fixed.distance.trim()} ` : ""}of ${named.name}`;
  else {
    const tsn = target.kind === "node" ? doc.scene.nodes.get(target.id) : asPoint("pt", target.at);
    if (!tsn) return { error: "That can't be linked to." };
    // A node placed with `at` keeps any shift it has, so only nudge one that has none.
    const shift = !!own && (!!relEntry || own.entries.length === 0);
    const sol = solveRelative(sn, sn.center, tsn, sn.style.onGrid, undefined, { snap: true, shift });
    const cm = (pt: number) => `${fmt(Math.round((pt / CM) * 100) / 100)}cm`;
    const dist = sol.distances.length === 2 ? `${cm(sol.distances[0])} and ${cm(sol.distances[1])}` : cm(sol.distances[0]);
    entry = `${sol.direction}=${dist} of ${named.name}`;
    if (sol.shift && parseFloat(cm(sol.shift.d)) !== 0) nudge = { key: sol.shift.key, text: cm(sol.shift.d) };
  }
  const placed =
    relEntry && list && own && (own.entries.length || nudge)
      ? placementWithShift(doc.source, list, relEntry, entry, own, nudge)
      : relEntry
        ? minimalEdit(doc.source, relEntry.from, relEntry.to, entry)
        : replacePlacement(doc, n, nudge ? `${entry}, ${nudge.key}=${nudge.text}` : entry, null);
  return withOrder(doc, n, targetItem(doc, target), [...named.edits, ...placed]);
}

/**
 * The "Place right of …?" chip: `makeRelative`, plus moving a statement when
 * the target is written later in the code (TikZ needs it defined first).
 */
export function placeRelativeTo(doc: ParsedDoc, id: Id, targetId: Id, opts: { snap: boolean }): OpResult {
  const n = doc.byId.get(id);
  const edits = makeRelative(doc, id, targetId, opts);
  if (!n || !edits.length) return edits;
  return withOrder(doc, n, doc.byId.get(targetId), edits);
}

/** The anchor of `sn` to use for a wire end at `p`: a named one if close, else the bare node. */
function anchorFor(sn: SceneNode, p: Pt): string | undefined {
  if (sn.shape === "coordinate") return undefined;
  let best: string | undefined;
  let bd = Infinity;
  for (const a of SNAP_ANCHORS) {
    const d = Math.hypot(anchorPoint(sn, a).x - p.x, anchorPoint(sn, a).y - p.y);
    if (d < bd) {
      bd = d;
      best = a;
    }
  }
  return best === "center" ? undefined : best;
}

/** Points the start or end of path `pathId` at `target` (nearest anchor to where the end is now). */
export function attachPathEnd(doc: ParsedDoc, pathId: Id, end: "start" | "end", target: LinkTarget): OpResult {
  const ps = statementOf(doc, pathId);
  const path = doc.byId.get(pathId);
  const c = ps && endCoord(ps.items, end);
  if (!ps || !c || !path) return { error: "This line's ends are set by code." };
  if (target.kind === "pathEnd" && target.path === pathId) return { error: "A line can't be attached to itself." };
  return linkCoordTo(doc, path, c, resolvedPoints(doc, ps.items, ps.t).get(c) ?? target.at, target);
}

function linkCoordTo(doc: ParsedDoc, path: Item, c: CoordItem, p: Pt, target: LinkTarget): OpResult {
  const named = targetName(doc, target);
  if (!named) return { error: "That can't be linked to." };
  let ref = named.name;
  if (target.kind === "node") {
    const tsn = doc.scene.nodes.get(target.id);
    const a = tsn && anchorFor(tsn, p);
    if (a) ref = `${named.name}.${a}`;
  }
  const edits = [...named.edits, { from: c.from, to: c.to, insert: `(${ref})` }];
  return withOrder(doc, path, targetItem(doc, target), edits);
}

/**
 * Links the path coordinate written at `coordFrom` to an anchor of node
 * `nodeId` (naming the node and fixing the statement order if needed). Used
 * when a dragged wire end is dropped on an anchor.
 */
export function linkCoordToAnchor(doc: ParsedDoc, coordFrom: number, nodeId: Id, anchor?: string): OpResult {
  let hit: { c: CoordItem; stmt: PathStatement } | null = null;
  eachPath(doc, (items, _t, stmt) => {
    const c = items.find((i): i is CoordItem => i.kind === "coord" && i.from === coordFrom);
    if (c) hit = { c, stmt };
  });
  if (!hit) return { error: "That point can't be linked." };
  const { c, stmt } = hit as { c: CoordItem; stmt: PathStatement };
  const path = doc.diagram.items.find((i) => i.src.stmt.from === stmt.from && (i.type === "path" || i.type === "edge"));
  const sn = doc.scene.nodes.get(nodeId);
  if (!path || !sn) return { error: "That point can't be linked." };
  const named = targetName(doc, { kind: "node", id: nodeId, label: "", at: sn.center });
  if (!named) return { error: "That node is made by a loop, so it can't be linked to." };
  const edits = [...named.edits, { from: c.from, to: c.to, insert: `(${anchor ? `${named.name}.${anchor}` : named.name})` }];
  return withOrder(doc, path, doc.byId.get(nodeId), edits);
}

/** Free wire ends (absolute points) touching node `id`: on its border or inside it. */
function touchingEnds(doc: ParsedDoc, id: Id): { c: CoordItem; p: Pt; stmt: PathStatement }[] {
  const sn = doc.scene.nodes.get(id);
  if (!sn) return [];
  const tol = 2;
  const out: { c: CoordItem; p: Pt; stmt: PathStatement }[] = [];
  eachPath(doc, (items, t, stmt) => {
    if (items.some((i) => i.kind === "cycle" || i.kind === "unknown")) return;
    const pts = resolvedPoints(doc, items, t);
    for (const [c, p] of pts) {
      if (c.rel || c.value.kind !== "xy") continue;
      const dx = Math.abs(p.x - sn.center.x) - (sn.hw + sn.outerSep);
      const dy = Math.abs(p.y - sn.center.y) - (sn.hh + sn.outerSep);
      if (dx <= tol && dy <= tol) out.push({ c, p, stmt });
    }
  });
  return out;
}

export function touchingCount(doc: ParsedDoc, id: Id): number {
  const n = doc.byId.get(id);
  return n?.type === "node" && (!!n.name || nameable(n)) && n.placement.kind !== "onPath" ? touchingEnds(doc, id).length : 0;
}

/**
 * Connects every free wire end touching node `id` to it, e.g. after moving a
 * resistor back onto its wires. Ends in statements written before the node
 * are connected too, by moving the node's statement up when it can be.
 */
export function connectTouching(doc: ParsedDoc, id: Id): OpResult {
  const n = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (n?.type !== "node" || !sn) return [];
  const ends = touchingEnds(doc, id);
  if (!ends.length) return { error: "No loose wire ends touch this node." };
  const named = targetName(doc, { kind: "node", id, label: "", at: sn.center });
  if (!named) return { error: "This node is made by a loop, so it can't be linked to." };
  const edits: TextEdit[] = [...named.edits];
  for (const e of ends) {
    const a = anchorFor(sn, e.p);
    edits.push({ from: e.c.from, to: e.c.to, insert: `(${a ? `${named.name}.${a}` : named.name})` });
  }
  // Paths written before the node: lift the node above the first of them.
  const first = ends.reduce((m, e) => Math.min(m, e.stmt.from), Infinity);
  if (first >= n.src.stmt.from) return edits;
  const path = doc.diagram.items.find((i) => i.src.stmt.from === first);
  if (!path) return edits;
  return withOrder(doc, path, n, edits);
}

export { pathEndPoint };

/** Can this unnamed node be given a name? Not if a loop makes it. */
function nameable(n: { readonly?: string; placement: { kind: string } }): boolean {
  return !n.readonly || (n.placement.kind === "onPath" && n.readonly.startsWith("Placed on a path"));
}

/** Links the path coordinate written at `coordFrom` to any target (a node or another line's end). */
export function linkCoordToTarget(doc: ParsedDoc, coordFrom: number, target: LinkTarget): OpResult {
  let hit: { c: CoordItem; stmt: PathStatement; items: PathItem[]; t: Transform } | null = null;
  eachPath(doc, (items, t, stmt) => {
    const c = items.find((i): i is CoordItem => i.kind === "coord" && i.from === coordFrom);
    if (c) hit = { c, stmt, items, t };
  });
  if (!hit) return { error: "That point can't be linked." };
  const { c, stmt, items, t } = hit as { c: CoordItem; stmt: PathStatement; items: PathItem[]; t: Transform };
  const path = doc.diagram.items.find((i) => i.src.stmt.from === stmt.from && (i.type === "path" || i.type === "edge"));
  if (!path) return { error: "That point can't be linked." };
  if (target.kind === "pathEnd" && target.path === path.id) return { error: "A line can't be attached to itself." };
  return linkCoordTo(doc, path, c, resolvedPoints(doc, items, t).get(c) ?? target.at, target);
}
