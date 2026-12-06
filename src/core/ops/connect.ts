/**
 * Detaching and reattaching the wires connected to a node, and moving a
 * node's `label=` around it.
 *
 * "Detach" rewrites every path coordinate that references the node,
 * `(R1.west)`, into the absolute point it currently resolves to, so the wires
 * stay put while the node moves. "Reattach" does the reverse by geometry:
 * any absolute coordinate still sitting on a recorded point becomes the
 * anchor reference again (now pointing at the node's new position).
 */
import { minimalEdit, type ParsedDoc, type TextEdit } from "../document";
import type { Id, IRNode } from "../ir";
import { anchorPoint, borderToward } from "../layout/geometry";
import { applyTransform, invert, lengthPt, type Transform } from "../layout/layout";
import type { Pt } from "../layout/scene";
import type { CoordSyntax, PathItem, PathStatement, Statement } from "../tikz/syntax";
import { fmt, parseLength } from "../tikz/units";
import { transformFor } from "./move";
import { insertStatement, removeEntry, uniqueName } from "./text";
import { setAbsolutePlacement } from "./edit";

/** One detached wire end: which anchor it was, and where it was left. */
export interface DetachedEnd {
  name: string;
  anchor?: string;
  at: Pt;
}

type CoordItem = { kind: "coord" } & CoordSyntax;

/** Visits every path statement outside loops, with its coordinate transform. */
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

/** The path statement an edge/path item came from, if editable. */
function pathStatement(doc: ParsedDoc, id: Id): { items: PathItem[]; t: Transform } | null {
  const it = doc.byId.get(id);
  if (!it || (it.type !== "path" && it.type !== "edge") || it.readonly) return null;
  let found: { items: PathItem[]; t: Transform } | null = null;
  eachPath(doc, (items, t, s) => {
    if (s.from === it.src.stmt.from) found = { items, t };
  });
  return found;
}

/** Names of the nodes an edge/path is attached to. */
export function pathAttachments(doc: ParsedDoc, id: Id): string[] {
  const ps = pathStatement(doc, id);
  if (!ps) return [];
  const names = new Set<string>();
  for (const it of ps.items) if (it.kind === "coord" && !it.rel && it.value.kind === "node") names.add(it.value.name);
  return [...names];
}

/** Absolute point a node-reference coordinate currently resolves to on its path. */
function detachedPoint(doc: ParsedDoc, items: PathItem[], i: number, t: Transform): Pt | null {
  const it = items[i] as CoordItem;
  if (it.value.kind !== "node") return null;
  const n = nodeByName(doc, it.value.name);
  const sn = n && doc.scene.nodes.get(n.id);
  if (!sn) return null;
  if (it.value.anchor) return anchorPoint(sn, it.value.anchor);
  // Bare `(R1)`: the wire meets the border facing its neighbour.
  const prev = findCoord(items, i, -1);
  const next = findCoord(items, i, 1);
  const nb = prev ?? next;
  const other = nb && roughPoint(doc, nb.c, t);
  if (!other) return sn.center;
  const first = nb === next; // this coord comes first in the segment
  const a = first ? sn.center : other;
  const b = first ? other : sn.center;
  const corner = nb.op === "|-" ? { x: a.x, y: b.y } : nb.op === "-|" ? { x: b.x, y: a.y } : other;
  return borderToward(sn, corner);
}

/** Detaches one edge/path from every node it references (fixed points instead). */
export function detachPath(doc: ParsedDoc, id: Id): { edits: TextEdit[]; ends: DetachedEnd[] } {
  const ps = pathStatement(doc, id);
  if (!ps) return { edits: [], ends: [] };
  const edits: TextEdit[] = [];
  const ends: DetachedEnd[] = [];
  ps.items.forEach((it, i) => {
    if (it.kind !== "coord" || it.rel || it.value.kind !== "node") return;
    const at = detachedPoint(doc, ps.items, i, ps.t);
    if (!at) return;
    edits.push(...minimalEdit(doc.source, it.from, it.to, localText(ps.t, at)));
    ends.push({ name: it.value.name, anchor: it.value.anchor, at });
  });
  return { edits, ends };
}

/**
 * Moves a whole free path by `delta` (world pt): every absolute xy coordinate
 * shifts; relative `+`/`++` steps are offsets and stay as they are. Paths
 * still attached to a node are not moved ([]): detach them first.
 */
export function translatePath(doc: ParsedDoc, id: Id, delta: Pt): TextEdit[] {
  const ps = pathStatement(doc, id);
  if (!ps) return [];
  const coords: CoordSyntax[] = [];
  for (const it of ps.items) {
    if (it.kind === "coord") coords.push(it);
    else if (it.kind === "controls") coords.push(it.c1, ...(it.c2 ? [it.c2] : []));
    else if (it.kind === "node" && it.at) return [];
    else if (it.kind === "unknown") return [];
  }
  const abs = coords.filter((c) => !c.rel);
  if (!abs.length || abs.some((c) => !xyWorld(c, ps.t))) return [];
  const edits: TextEdit[] = [];
  for (const c of abs) {
    const p = xyWorld(c, ps.t)!;
    if (c.value.kind !== "xy") continue;
    const l = invert(ps.t, { x: p.x + delta.x, y: p.y + delta.y });
    edits.push(...minimalEdit(doc.source, c.value.xRange.from, c.value.xRange.to, fmt(l.x / ps.t.xUnit)));
    edits.push(...minimalEdit(doc.source, c.value.yRange.from, c.value.yRange.to, fmt(l.y / ps.t.yUnit)));
  }
  return edits;
}

function xyWorld(c: CoordSyntax, t: Transform): Pt | null {
  if (c.rel || c.options || c.value.kind !== "xy") return null;
  const x = parseLength(c.value.x);
  const y = parseLength(c.value.y);
  if (!x || !y) return null;
  return applyTransform(t, { x: lengthPt(x, t.xUnit), y: lengthPt(y, t.yUnit) });
}

function nodeByName(doc: ParsedDoc, name: string): IRNode | undefined {
  const id = doc.diagram.names.get(name);
  const n = id ? doc.byId.get(id) : undefined;
  return n?.type === "node" ? n : undefined;
}

/** Where a coordinate currently resolves (node refs: anchor or centre). */
function roughPoint(doc: ParsedDoc, c: CoordSyntax, t: Transform): Pt | null {
  if (c.rel) return null;
  if (c.value.kind === "node") {
    const n = nodeByName(doc, c.value.name);
    const sn = n && doc.scene.nodes.get(n.id);
    return sn ? anchorPoint(sn, c.value.anchor ?? "center") : null;
  }
  return xyWorld(c, t);
}

function localText(t: Transform, p: Pt): string {
  const l = invert(t, p);
  return `(${fmt(l.x / t.xUnit)},${fmt(l.y / t.yUnit)})`;
}

/** Path coordinates that reference node `id` (outside loops). */
export function wiresOf(doc: ParsedDoc, id: Id): number {
  const n = doc.byId.get(id);
  if (n?.type !== "node" || !n.name) return 0;
  let count = 0;
  eachPath(doc, (items) => {
    for (const it of items) if (it.kind === "coord" && !it.rel && it.value.kind === "node" && it.value.name === n.name) count++;
  });
  return count;
}

export function detachWires(doc: ParsedDoc, id: Id): { edits: TextEdit[]; ends: DetachedEnd[] } {
  const n = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (n?.type !== "node" || !n.name || !sn) return { edits: [], ends: [] };
  const name = n.name;
  const edits: TextEdit[] = [];
  const ends: DetachedEnd[] = [];
  eachPath(doc, (items, t) => {
    items.forEach((it, i) => {
      if (it.kind !== "coord" || it.rel || it.value.kind !== "node" || it.value.name !== name) return;
      const at = detachedPoint(doc, items, i, t) ?? sn.center;
      edits.push(...minimalEdit(doc.source, it.from, it.to, localText(t, at)));
      ends.push({ name, anchor: it.value.anchor, at });
    });
  });
  return { edits, ends };
}

/** Nearest coordinate before/after index i, with the connecting operator. */
function findCoord(items: PathItem[], i: number, dir: -1 | 1): { c: CoordItem; op?: string } | null {
  let op: string | undefined;
  for (let j = i + dir; j >= 0 && j < items.length; j += dir) {
    const it = items[j];
    if (it.kind === "op") op = it.op;
    else if (it.kind === "to") op = "to";
    if (it.kind === "coord") return { c: it, op };
    if (it.kind === "controls" || it.kind === "cycle" || it.kind === "unknown") return null;
  }
  return null;
}

/** Turns absolute coordinates still sitting on detached points back into references. */
export function reattachWires(doc: ParsedDoc, ends: DetachedEnd[]): TextEdit[] {
  const edits: TextEdit[] = [];
  const used = new Set<DetachedEnd>();
  eachPath(doc, (items, t) => {
    for (const it of items) {
      if (it.kind !== "coord") continue;
      const p = xyWorld(it, t);
      if (!p) continue;
      const e = ends.find((e) => !used.has(e) && Math.hypot(e.at.x - p.x, e.at.y - p.y) < 0.6 && nodeByName(doc, e.name));
      if (!e) continue;
      used.add(e);
      edits.push(...minimalEdit(doc.source, it.from, it.to, `(${e.anchor ? `${e.name}.${e.anchor}` : e.name})`));
    }
  });
  return edits;
}

/* ── node labels ─────────────────────────────────────────────────────────── */

const LABEL_WORDS = ["right", "above right", "above", "above left", "left", "below left", "below", "below right"];

/** Top-level `:` (outside braces/brackets), as TikZ splits `pos:text`. */
function topColon(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") depth--;
    else if (ch === ":" && depth === 0) return i;
  }
  return -1;
}

/**
 * Moves the k-th `label=` of a node to the side nearest P:
 * `label=above:{$R_1$}` → `label=right:{$R_1$}`. Labels that come from a
 * style are left alone (returns []).
 */
export function moveNodeLabel(doc: ParsedDoc, id: Id, k: number, P: Pt): TextEdit[] {
  const n = doc.byId.get(id);
  const sn = doc.scene.nodes.get(id);
  if (n?.type !== "node" || !sn || n.readonly) return [];
  const local = n.options.filter((o) => o.key === "label" && o.src?.valueRange);
  const total = sn.style.labels.length;
  const idx = k - (total - local.length);
  const entry = local[idx]?.src;
  if (!entry?.valueRange) return [];
  const ang = (Math.atan2(P.y - sn.center.y, P.x - sn.center.x) * 180) / Math.PI;
  const word = LABEL_WORDS[((Math.round(ang / 45) % 8) + 8) % 8];
  const raw = doc.source.slice(entry.valueRange.from, entry.valueRange.to);
  const wrapped = raw.startsWith("{") && raw.endsWith("}") && topColon(raw) < 0;
  let s = wrapped ? raw.slice(1, -1) : raw;
  let prefix = "";
  if (s.startsWith("[")) {
    const close = s.indexOf("]");
    prefix = s.slice(0, close + 1);
    s = s.slice(close + 1);
  }
  const colon = topColon(s);
  const text = colon >= 0 ? s.slice(colon + 1) : s;
  const inner = `${prefix}${word}:${text}`;
  const out = wrapped || /[,=]/.test(inner.replace(/\{[^}]*\}/g, "")) ? `{${inner}}` : inner;
  return minimalEdit(doc.source, entry.valueRange.from, entry.valueRange.to, out);
}

/* ── relationships, for the "Detach" menu ─────────────────────────────────── */

export type Relation =
  /** This node's own placement (`right=of a`, `at (a.east)`). */
  | { kind: "placement"; node: Id; label: string }
  /** Another node placed relative to this one. */
  | { kind: "dependent"; node: Id; label: string }
  /** A `label=above:{$R_1$}` option: detaching makes it a node of its own. */
  | { kind: "label"; node: Id; k: number; label: string }
  /** One path coordinate that references a node, e.g. `(R1.west)`. */
  | { kind: "ref"; at: number; label: string };

function nameOf(doc: ParsedDoc, id: Id): string {
  const n = doc.byId.get(id);
  return n?.type === "node" && n.name ? n.name : id;
}

function placementText(doc: ParsedDoc, n: IRNode): string | null {
  const p = n.placement;
  if (p.kind === "relative") return `${p.direction} of ${nameOf(doc, p.of.node)}${p.of.anchor ? `.${p.of.anchor}` : ""}`;
  if (p.kind === "at" && p.point && (p.point.kind === "node" || p.point.kind === "offset")) {
    const r = p.point.ref;
    return `at ${nameOf(doc, r.node)}${r.anchor ? `.${r.anchor}` : ""}`;
  }
  return null;
}

/** Everything that ties this object to another one, each detachable on its own. */
export function relationsOf(doc: ParsedDoc, id: Id): Relation[] {
  const it = doc.byId.get(id);
  if (!it) return [];
  const out: Relation[] = [];
  if (it.type === "node") {
    const own = placementText(doc, it);
    if (own && !it.readonly) out.push({ kind: "placement", node: id, label: `Position: ${own}` });
    if (!it.readonly) for (const l of labelEntries(doc, it)) out.push({ kind: "label", node: id, k: l.k, label: `Label ${l.text} (${l.pos})` });
    if (it.name) {
      eachPath(doc, (items) => {
        const refs = items.filter((x): x is CoordItem => x.kind === "coord" && !x.rel && x.value.kind === "node");
        for (const c of refs) {
          if (c.value.kind !== "node" || c.value.name !== it.name) continue;
          const others = [...new Set(refs.map((r) => (r.value as { name: string }).name).filter((nm) => nm !== it.name))];
          const end = `${it.name}${c.value.anchor ? `.${c.value.anchor}` : ""}`;
          out.push({ kind: "ref", at: c.from, label: others.length ? `Wire ${end} – ${others.join(", ")}` : `Line from ${end}` });
        }
      });
      for (const o of doc.diagram.items) {
        if (o.type !== "node" || o.id === id || o.readonly) continue;
        const p = o.placement;
        const ref = p.kind === "relative" ? p.of.node : p.kind === "at" && p.point && (p.point.kind === "node" || p.point.kind === "offset") ? p.point.ref.node : null;
        if (ref === id) out.push({ kind: "dependent", node: o.id, label: `${nameOf(doc, o.id)} is placed ${placementText(doc, o)}` });
      }
    }
  } else if (it.type === "path" || it.type === "edge") {
    const ps = pathStatement(doc, id);
    if (!ps) return [];
    const refs = ps.items.filter((x): x is CoordItem => x.kind === "coord");
    refs.forEach((c, i) => {
      if (c.rel || c.value.kind !== "node") return;
      const where = i === 0 ? "Start" : i === refs.length - 1 ? "End" : "Through";
      out.push({ kind: "ref", at: c.from, label: `${where} at ${c.value.name}${c.value.anchor ? `.${c.value.anchor}` : ""}` });
    });
  }
  return out;
}

/** Detaches the given relationships (all at once is fine: their edits don't overlap). */
export function detachRelations(doc: ParsedDoc, rels: Relation[]): { edits: TextEdit[]; ends: DetachedEnd[] } {
  const edits: TextEdit[] = [];
  const ends: DetachedEnd[] = [];
  const CMpt = 28.45274;
  for (const r of rels) {
    if (r.kind === "label") {
      const n = doc.byId.get(r.node);
      const l = n?.type === "node" ? labelEntries(doc, n).find((x) => x.k === r.k) : undefined;
      const lsn = doc.scene.nodes.get(`${r.node}#label${r.k}`);
      if (!n || n.type !== "node" || !l || !lsn) continue;
      const list = n.src.optionLists.find((o) => o.entries.some((e) => e.from === l.entry.from));
      if (!list) continue;
      edits.push(list.entries.length === 1 ? { from: list.from, to: list.to, insert: "" } : removeEntry(doc.source, list, l.entry));
      const taken = new Set(doc.diagram.names.keys());
      const nm = uniqueName(`${n.name ?? "n"}-label`, taken);
      const opts = l.opts ? `[${l.opts}]` : "";
      edits.push(insertStatement(doc, `\\node${opts} (${nm}) at ${localText(transformFor(doc, n.scope), lsn.center)} {${l.text}};`, "nodes"));
    } else if (r.kind === "placement" || r.kind === "dependent") {
      const sn = doc.scene.nodes.get(r.node);
      if (!sn) continue;
      const res = setAbsolutePlacement(doc, r.node, fmt(sn.center.x / CMpt), fmt(sn.center.y / CMpt));
      if (Array.isArray(res)) edits.push(...res);
    } else {
      eachPath(doc, (items, t) => {
        const i = items.findIndex((x) => x.kind === "coord" && x.from === r.at);
        if (i < 0) return;
        const c = items[i] as CoordItem;
        const at = detachedPoint(doc, items, i, t);
        if (!at || c.value.kind !== "node") return;
        edits.push(...minimalEdit(doc.source, c.from, c.to, localText(t, at)));
        ends.push({ name: c.value.name, anchor: c.value.anchor, at });
      });
    }
  }
  return { edits, ends };
}

/** The node's own `label=` options, with their scene index and parts. */
function labelEntries(doc: ParsedDoc, n: IRNode) {
  const sn = doc.scene.nodes.get(n.id);
  const local = n.options.filter((o) => o.key === "label" && o.src?.valueRange);
  const skip = (sn?.style.labels.length ?? local.length) - local.length;
  return local.map((o, i) => {
    let s = doc.source.slice(o.src!.valueRange!.from, o.src!.valueRange!.to).trim();
    if (s.startsWith("{") && s.endsWith("}") && topColon(s) < 0) s = s.slice(1, -1);
    let opts = "";
    if (s.startsWith("[")) {
      const close = s.indexOf("]");
      opts = s.slice(1, close);
      s = s.slice(close + 1);
    }
    const c = topColon(s);
    const pos = c >= 0 ? s.slice(0, c).trim() : "above";
    let text = (c >= 0 ? s.slice(c + 1) : s).trim();
    if (text.startsWith("{") && text.endsWith("}")) text = text.slice(1, -1);
    return { k: skip + i, entry: o.src!, opts, pos, text };
  });
}
