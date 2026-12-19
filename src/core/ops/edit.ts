/**
 * Structural edit operations. Each returns TextEdit[] against the current
 * source, or `{ error }` when the edit would produce invalid TikZ (e.g. moving
 * a statement before the node it references): we refuse rather than guess.
 */
import { applyEdits, diffStrings, minimalEdit, type ParsedDoc, type TextEdit } from "../document";
import { parseAndLower } from "../tikz/lower";
import type { AnchorRef, Id, IREdge, IRNode, IRStyle, Item, PointExpr } from "../ir";
import { anchorPoint } from "../layout/geometry";
import { invert } from "../layout/layout";
import type { Pt } from "../layout/scene";
import { parse } from "../tikz/parser";
import type { OptionsSyntax, Range } from "../tikz/syntax";
import { fmt, PT_PER } from "../tikz/units";
import { createOptionsPos, ensureName, moveNodes, transformFor } from "./move";
import { deleteStatement, indentAt, insertStatement, lineEnd, lineStart, optionText, reEscape, removeEntry, setOptionEdits, slugName, uniqueName } from "./text";

const CM = PT_PER.cm;

export type OpResult = TextEdit[] | { error: string };

export const EMPTY_PICTURE = "\\begin{tikzpicture}[node distance=1.5cm, >=Stealth]\n\\end{tikzpicture}\n";

/* ── adding ──────────────────────────────────────────────────────────────── */

export type ShapeChoice = "rectangle" | "circle" | "ellipse" | "diamond" | "text" | "coordinate";

export interface NewNode {
  center: Pt;
  text: string;
  shape: ShapeChoice;
  /** Style names to apply (e.g. ["block"]). */
  styles?: string[];
  extra?: string[];
  name?: string;
}

function cmPoint(doc: ParsedDoc, p: Pt): string {
  const t = transformFor(doc);
  const l = invert(t, p);
  return `(${fmt(l.x / t.xUnit)},${fmt(l.y / t.yUnit)})`;
}

export function addNode(doc: ParsedDoc, n: NewNode): { edits: TextEdit[]; name: string } {
  const taken = new Set(doc.diagram.names.keys());
  const base = n.name ?? (slugName(n.text) || (n.shape === "coordinate" ? "p" : n.shape === "circle" ? "c" : "n"));
  const name = uniqueName(base, taken);
  const opts: string[] = [...(n.styles ?? [])];
  if (n.shape !== "coordinate") {
    if (!n.styles?.length && n.shape !== "text") opts.push("draw");
    if (n.shape === "circle" || n.shape === "ellipse" || n.shape === "diamond") opts.push(n.shape);
  }
  opts.push(...(n.extra ?? []));
  const optText = opts.length ? `[${opts.join(", ")}]` : "";
  const stmt =
    n.shape === "coordinate" ? `\\coordinate (${name}) at ${cmPoint(doc, n.center)};` : `\\node${optText} (${name}) at ${cmPoint(doc, n.center)} {${n.text}};`;
  return { edits: [insertStatement(doc, stmt, "nodes")], name };
}

export interface EdgeSpec {
  arrow?: string; // "->", "-", "<->", "-{Stealth}"
  via?: "--" | "|-" | "-|" | "to[bend left]" | "to[bend right]";
  extra?: string[];
}

export function addEdge(doc: ParsedDoc, from: AnchorRef, to: AnchorRef, spec: EdgeSpec = {}): TextEdit[] {
  const a = ensureName(doc, from.node);
  const b = from.node === to.node ? a : ensureName(doc, to.node, a.name === to.node ? undefined : undefined);
  // Two unnamed nodes might get the same generated name; disambiguate.
  let bName = b.name;
  let bEdits = b.edits;
  if (from.node !== to.node && bName === a.name) {
    const r = ensureName({ ...doc, diagram: { ...doc.diagram, names: new Map([...doc.diagram.names, [a.name, from.node]]) } }, to.node);
    bName = r.name;
    bEdits = r.edits;
  }
  // A new edge looks like the picture's other edges (`\draw[flow]`), else a plain arrow.
  const house = spec.arrow === undefined && !spec.extra?.length ? houseEdgeStyle(doc) : null;
  const opts = house ?? [spec.arrow ?? "->", ...(spec.extra ?? [])].filter((x) => x && x !== "-");
  const ref = (r: AnchorRef, name: string) => (r.anchor ? `${name}.${r.anchor}` : name);
  const via = spec.via ?? "--";
  const stmt = `\\draw${opts.length ? `[${opts.join(", ")}]` : ""} (${ref(from, a.name)}) ${via} (${ref(to, bName)});`;
  return [...a.edits, ...(from.node === to.node ? [] : bEdits), insertStatement(doc, stmt, "edges")];
}

/**
 * The options most of the picture's node-to-node edges use, as written
 * (e.g. `["flow"]`), or null when there are none. Ties go to the latest one.
 */
export function houseEdgeStyle(doc: ParsedDoc): string[] | null {
  const counts = new Map<string, { opts: string[]; n: number; last: number }>();
  for (const it of doc.diagram.items) {
    if (it.type !== "edge" || it.readonly || it.scope) continue;
    const list = it.src.pathOptions;
    const opts = list ? list.entries.map((e) => doc.source.slice(e.from, e.to).trim()) : [];
    const key = opts.join(", ");
    const c = counts.get(key) ?? { opts, n: 0, last: 0 };
    c.n++;
    c.last = it.src.stmt.from;
    counts.set(key, c);
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n || b.last - a.last)[0];
  return best ? best.opts : null;
}

/** Adds a label to an edge, right after its connector: `(a) -- node[midway, above] {label} (b)`. */
export function addEdgeLabel(doc: ParsedDoc, edgeId: Id, text = "label"): TextEdit[] {
  const e = doc.byId.get(edgeId);
  if (!e || e.type !== "edge" || e.readonly) return [];
  const at = e.src.conn.from;
  const m = /^(--|\|-|-\||(?:to|edge)(?:\s*\[[^\]]*\])?)/.exec(doc.source.slice(at));
  if (!m) return [];
  const pos = at + m[0].length;
  return [{ from: pos, to: pos, insert: ` node[midway, above] {${text}}` }];
}

export type PathPoint = { pt: Pt } | { ref: AnchorRef };

export function addPath(doc: ParsedDoc, kind: "line" | "polyline" | "bezier" | "rectangle" | "circle", points: PathPoint[], opts: string[] = []): TextEdit[] {
  const edits: TextEdit[] = [];
  const names = new Map<Id, string>();
  const coord = (p: PathPoint) => {
    if ("pt" in p) return cmPoint(doc, p.pt);
    let name = names.get(p.ref.node);
    if (!name) {
      const r = ensureName(doc, p.ref.node);
      name = r.name;
      names.set(p.ref.node, name);
      edits.push(...r.edits);
    }
    return `(${p.ref.anchor ? `${name}.${p.ref.anchor}` : name})`;
  };
  const o = opts.length ? `[${opts.join(", ")}]` : "";
  let body = "";
  if (kind === "line" || kind === "polyline") body = points.map(coord).join(" -- ");
  else if (kind === "bezier" && points.length >= 4) body = `${coord(points[0])} .. controls ${coord(points[1])} and ${coord(points[2])} .. ${coord(points[3])}`;
  else if (kind === "rectangle" && points.length >= 2) body = `${coord(points[0])} rectangle ${coord(points[1])}`;
  else if (kind === "circle" && points.length >= 2 && "pt" in points[0] && "pt" in points[1]) {
    const r = Math.hypot(points[1].pt.x - points[0].pt.x, points[1].pt.y - points[0].pt.y) / CM;
    body = `${coord(points[0])} circle (${fmt(r)})`;
  }
  if (!body) return [];
  edits.push(insertStatement(doc, `\\draw${o} ${body};`, "edges"));
  return edits;
}

/* ── deleting ────────────────────────────────────────────────────────────── */

function referencesNode(it: Item, id: Id): boolean {
  if (it.type === "edge") return it.from.node === id || it.to.node === id;
  if (it.type === "node") {
    const p = it.placement;
    if (p.kind === "relative") return p.of.node === id;
    if (p.kind === "at" && p.point) return pointRefs(p.point).includes(id);
    if (p.kind === "onPath") return false;
  }
  if (it.type === "path") return it.segments.some((s) => "to" in s && s.to && pointRefs(s.to as PointExpr).includes(id));
  return false;
}

function pointRefs(p: PointExpr): Id[] {
  switch (p.kind) {
    case "node":
    case "offset":
      return [p.ref.node];
    case "partway":
      return [...pointRefs(p.a), ...pointRefs(p.b)];
    case "sum":
      return p.terms.flatMap((t) => pointRefs(t.p));
    case "perp":
      return [p.a.node, p.b.node];
    case "rel":
      return pointRefs(p.delta);
    case "shift":
      return pointRefs(p.base);
    default:
      return [];
  }
}

/** Rewrites a node's placement to an absolute `at (x,y)` at its current position. */
function absolutize(doc: ParsedDoc, n: IRNode): TextEdit[] {
  const sn = doc.scene.nodes.get(n.id);
  if (!sn || n.readonly) return [];
  const src = doc.source;
  const edits: TextEdit[] = [];
  const at = cmPoint(doc, sn.center);
  if (n.placement.kind === "relative" && n.placement.entry) {
    const entry = n.placement.entry;
    const list = n.src.optionLists.find((o) => o.entries.includes(entry));
    if (list) {
      const others = list.entries.filter((e) => e !== (n.placement as { entry: Range }).entry && e.key !== "anchor");
      if (others.length === 0) edits.push({ from: list.from, to: list.to, insert: "" });
      else {
        edits.push(removeEntry(src, list, n.placement.entry));
        const anchorE = list.entries.find((e) => e.key === "anchor");
        if (anchorE) edits.push(removeEntry(src, list, anchorE));
      }
    }
    const pos = n.src.text ? n.src.text.from - 1 : n.src.spec.to;
    edits.push({ from: pos, to: pos, insert: `at ${at} ` });
  } else if (n.placement.kind === "at" && n.src.at) {
    edits.push(...minimalEdit(src, n.src.at.from, n.src.at.to, at));
  }
  return edits;
}

export function deleteItems(doc: ParsedDoc, ids: Id[]): OpResult {
  const src = doc.source;
  const del = new Set(ids);
  // Deleting a node deletes its edges and labels.
  for (const it of doc.diagram.items) {
    if (it.type === "edge" && (del.has(it.from.node) || del.has(it.to.node))) del.add(it.id);
    if (it.type === "node" && it.placement.kind === "onPath" && del.has(it.placement.owner)) del.add(it.id);
  }
  const edits: TextEdit[] = [];
  const stmtDeleted = new Set<number>();
  const byStmt = new Map<number, Item[]>();
  for (const it of doc.diagram.items) {
    const k = it.src.stmt.from;
    byStmt.set(k, [...(byStmt.get(k) ?? []), it]);
  }
  const readonlyHits = [...del].map((id) => doc.byId.get(id)).filter((it) => it && "readonly" in it && it.readonly && !(it.type === "node" && it.placement.kind === "onPath"));
  if (readonlyHits.length && readonlyHits.length === del.size) return { error: "Those objects are generated by code (e.g. \\foreach); edit them in the code pane." };

  for (const [from, items] of byStmt) {
    const targets = items.filter((i) => del.has(i.id) && !("readonly" in i && i.readonly && !(i.type === "node" && i.placement.kind === "onPath")));
    if (!targets.length) continue;
    const stmt = items[0].src.stmt;
    const primary = items.filter((i) => !(i.type === "node" && i.placement.kind === "onPath"));
    const allPrimaryGone = primary.every((i) => del.has(i.id));
    if (allPrimaryGone && primary.length > 0) {
      edits.push(deleteStatement(src, stmt));
      stmtDeleted.add(from);
      continue;
    }
    // Partial: remove individual connections or label nodes.
    const conns = items.filter((i): i is IREdge => i.type === "edge");
    for (const t of targets) {
      if (t.type === "edge") {
        const isLast = conns[conns.length - 1] === t;
        const co = t.src.toCoord;
        if (!co) continue;
        if (t.via === "edge" || isLast) edits.push({ from: trimLeft(src, t.src.conn.from), to: co.to, insert: "" });
        else edits.push({ from: t.src.conn.from, to: co.from, insert: "" });
      } else if (t.type === "node" && !t.src.standalone) {
        edits.push({ from: trimLeft(src, t.src.spec.from), to: t.src.spec.to, insert: "" });
      }
    }
  }
  // Dependents of deleted nodes that survive: make them absolute so nothing dangles.
  for (const it of doc.diagram.items) {
    if (del.has(it.id) || stmtDeleted.has(it.src.stmt.from)) continue;
    if (it.type === "node" && [...del].some((d) => referencesNode(it, d))) edits.push(...absolutize(doc, it));
    if (it.type === "path") {
      for (const s of it.segments) {
        const to = "to" in s ? (s.to as PointExpr) : null;
        if (to && to.kind === "node" && del.has(to.ref.node) && to.src) {
          const sn = doc.scene.nodes.get(to.ref.node);
          if (sn) edits.push(...minimalEdit(src, to.src.inner.from, to.src.inner.to, cmPoint(doc, anchorPoint(sn, to.ref.anchor)).slice(1, -1)));
        }
      }
    }
  }
  return edits;
}

function trimLeft(src: string, pos: number): number {
  let p = pos;
  while (p > 0 && (src[p - 1] === " " || src[p - 1] === "\t")) p--;
  return p;
}

/* ── text & options ─────────────────────────────────────────────────────── */

export function setNodeText(doc: ParsedDoc, id: Id, text: string): TextEdit[] {
  const n = doc.byId.get(id);
  if (!n || n.type !== "node" || !n.src.text || n.readonly && n.placement.kind !== "onPath") return [];
  return minimalEdit(doc.source, n.src.text.from, n.src.text.to, text);
}

function pathOptionsCreatePos(doc: ParsedDoc, stmt: Range): number {
  const m = /^\\[A-Za-z]+/.exec(doc.source.slice(stmt.from));
  return stmt.from + (m ? m[0].length : 0);
}

/** Sets/removes an option on a node, edge (its \draw options) or path. */
export function setOption(doc: ParsedDoc, id: Id, key: string, value: string | true | null, removeKeys: string[] = []): TextEdit[] {
  const it = doc.byId.get(id);
  if (!it || ("readonly" in it && it.readonly && !(it.type === "node" && it.placement.kind === "onPath"))) return [];
  const src = doc.source;
  if (it.type === "node") {
    const list = it.src.optionLists.find((l) => l.entries.some((e) => e.key === key || removeKeys.includes(e.key))) ?? it.src.optionLists[0];
    return setOptionEdits(src, list, createOptionsPos(doc, it), key, value, { removeKeys });
  }
  if (it.type === "edge" || it.type === "path") {
    const list = it.src.pathOptions;
    return setOptionEdits(src, list, pathOptionsCreatePos(doc, it.src.stmt), key, value, { removeKeys });
  }
  return [];
}

/** Options that add up when repeated, so a duplicate still changes the picture. */
const ADDS_UP = new Set(["shift", "xshift", "yshift", "label", "pin", "rotate", "scale", "xscale", "yscale", "append after command", "prefix after command"]);

/**
 * Applies a style to an object: `[draw, below=2cm of a]` + `block` →
 * `[below=2cm of a, block]` when `block` already says `draw`. Only entries the
 * style sets to exactly the same value are dropped; the style comes last, so
 * they had no effect. Anything that adds up when repeated is kept.
 */
export function applyStyle(doc: ParsedDoc, id: Id, name: string): TextEdit[] {
  const base = setOption(doc, id, name, true);
  const it = doc.byId.get(id);
  if (!base.length || it?.type !== "node" || it.readonly) return base;
  const defs = doc.diagram.styles.filter((s) => s.name === name);
  if (defs.length !== 1 || defs[0].mode !== "style" || defs[0].hasArgs) return base;
  const norm = (key: string, value?: string) => `${key.trim()}=${(value ?? "").replace(/\s+/g, " ").trim()}`;
  const provided = new Set(defs[0].options.filter((o) => !ADDS_UP.has(o.key) && !o.key.includes("/.")).map((o) => norm(o.key, o.value)));
  const list = it.src.optionLists.find((l) => l.entries.some((e) => e.key === name)) ?? it.src.optionLists[0];
  if (!list) return base;
  const src = doc.source;
  // Placement stays on the node itself: dragging edits it there.
  const kept = list.entries.filter((e) => PLACEMENT_KEYS.has(e.key) || !provided.has(norm(e.key, e.value)));
  if (kept.length === list.entries.length) return base;
  const text = [...kept.map((e) => src.slice(e.from, e.to)), name].join(", ");
  return minimalEdit(src, list.inner.from, list.inner.to, text);
}

/**
 * Sets a node's size. `size` writes `minimum size` (circles); `w`/`h` write
 * `minimum width`/`minimum height` and replace a local `minimum size`, keeping
 * its value for the side not given. Empty string removes a key.
 */
export function setNodeSize(doc: ParsedDoc, id: Id, s: { w?: string; h?: string; size?: string }): TextEdit[] {
  const it = doc.byId.get(id);
  if (!it || it.type !== "node" || it.readonly) return [];
  if (s.size !== undefined) return setOption(doc, id, "minimum size", s.size || null, ["minimum width", "minimum height"]);
  const val = (k: string) => it.options.find((o) => o.key === k)?.value?.trim();
  const sz = val("minimum size");
  const w = s.w ?? val("minimum width") ?? sz ?? "";
  const h = s.h ?? val("minimum height") ?? sz ?? "";
  // Two option changes on one list: apply the first, re-lower, then the second.
  const first = setOption(doc, id, "minimum width", w || null, ["minimum size"]);
  const mid = applyEdits(doc.source, first);
  const { tree, diagram } = parseAndLower(mid, doc.pictureIndex);
  const doc2: ParsedDoc = { ...doc, source: mid, tree, diagram, byId: new Map(diagram.items.map((i) => [i.id, i])) };
  if (!doc2.byId.has(id)) return first;
  const out = applyEdits(mid, setOption(doc2, id, "minimum height", h || null, ["minimum size"]));
  return diffStrings(doc.source, out);
}

export const SHAPE_KEYS = ["rectangle", "circle", "ellipse", "diamond", "coordinate"];
export const ARROW_KEYS = ["->", "<-", "<->", "-", "-{Stealth}", "{Stealth}-", "{Stealth}-{Stealth}", "-{Latex}", "-latex", "-stealth", "-{To}", "|-|", "-|", "|->"];
export const WIDTH_KEYS = ["ultra thin", "very thin", "thin", "semithick", "thick", "very thick", "ultra thick"];
export const DASH_KEYS = ["solid", "dashed", "densely dashed", "loosely dashed", "dotted", "densely dotted", "loosely dotted", "dash dot"];

/** Toggles one of a mutually exclusive group of bare keys (shape, arrows, width, dash). */
export function setExclusiveKey(doc: ParsedDoc, id: Id, key: string | null, group: string[]): TextEdit[] {
  if (key === null) {
    const it = doc.byId.get(id);
    if (!it) return [];
    const present = itemOptionKeys(it).find((k) => group.includes(k));
    return present ? setOption(doc, id, present, null, group.filter((g) => g !== present)) : [];
  }
  return setOption(doc, id, key, true, group.filter((g) => g !== key));
}

export function itemOptionKeys(it: Item): string[] {
  if (it.type === "node") return it.options.map((o) => o.key);
  if (it.type === "edge") return [...it.options, ...it.connOptions].map((o) => o.key);
  if (it.type === "path") return it.options.map((o) => o.key);
  return [];
}

/* ── styles ──────────────────────────────────────────────────────────────── */

function styleOptionsSyntax(st: IRStyle): OptionsSyntax | null {
  if (!st.src.inner || st.options.some((o) => !o.src)) return null;
  return { from: st.src.inner.from - 1, to: st.src.inner.to + 1, inner: st.src.inner, entries: st.options.map((o) => o.src!) };
}

export function setStyleOption(doc: ParsedDoc, styleName: string, key: string, value: string | true | null, removeKeys: string[] = []): TextEdit[] {
  const st = doc.diagram.styles.find((s) => s.name === styleName);
  if (!st) return [];
  const os = styleOptionsSyntax(st);
  if (!os) return [];
  return setOptionEdits(doc.source, os, os.inner.from, key, value, { removeKeys });
}

/** Replaces a style's whole option text. */
export function setStyleText(doc: ParsedDoc, styleName: string, text: string): TextEdit[] {
  const st = doc.diagram.styles.find((s) => s.name === styleName);
  if (!st?.src.inner) return [];
  return minimalEdit(doc.source, st.src.inner.from, st.src.inner.to, text);
}

export function addStyle(doc: ParsedDoc, name: string, optionsText: string): TextEdit[] {
  const src = doc.source;
  const entry = `${name}/.style={${optionsText}}`;
  const tikzset = doc.diagram.styles.find((s) => s.src.where === "tikzset");
  if (tikzset) {
    const stmt = tikzset.src.stmt;
    const text = src.slice(stmt.from, stmt.to);
    const close = text.lastIndexOf("}");
    const before = text.slice(0, close).replace(/\s+$/, "");
    const indent = indentAt(src, tikzset.src.entry?.from ?? stmt.from + 1) || "  ";
    const pos = stmt.from + before.length;
    const multiline = text.includes("\n");
    return [{ from: pos, to: pos, insert: multiline ? `,\n${indent}${entry}` : `, ${entry}` }];
  }
  const pos = doc.diagram.picture.form === "env" ? lineStart(src, doc.diagram.picture.range.from) : 0;
  return [{ from: pos, to: pos, insert: `\\tikzset{\n  ${entry}\n}\n` }];
}

export function renameStyle(doc: ParsedDoc, from: string, to: string): TextEdit[] {
  const st = doc.diagram.styles.find((s) => s.name === from);
  if (!st?.src.entry) return [];
  const edits: TextEdit[] = [...minimalEdit(doc.source, st.src.entry.keyRange.from, st.src.entry.keyRange.to, `${to}/.${st.mode === "append" ? "append style" : "style"}`)];
  for (const it of doc.diagram.items) {
    const lists: OptionsSyntax[] = it.type === "node" ? it.src.optionLists : (it.type === "edge" || it.type === "path") && it.src.pathOptions ? [it.src.pathOptions] : [];
    for (const l of lists) for (const e of l.entries) if (e.key === from && e.value === undefined) edits.push({ from: e.from, to: e.to, insert: to });
  }
  return edits;
}

/** Visual (non-placement) options of a node as text entries. */
const PLACEMENT_KEYS = new Set(["name", "anchor", "at", "xshift", "yshift", "shift", "above", "below", "left", "right", "above left", "above right", "below left", "below right"]);

export function visualOptions(it: Item): string[] {
  const opts = it.type === "node" ? it.options : it.type === "edge" || it.type === "path" ? it.options : [];
  return opts.filter((o) => !PLACEMENT_KEYS.has(o.key) && !(o.value && /\bof\b/.test(o.value))).map((o) => optionText(o.key, o.value));
}

/**
 * "Extract style": moves a node's visual options into `name/.style={...}`
 * and applies it to every node with the identical option set.
 */
export function extractStyle(doc: ParsedDoc, id: Id, name: string): OpResult {
  const it = doc.byId.get(id);
  if (!it || it.type !== "node") return { error: "Select a node to extract its style." };
  const vis = visualOptions(it);
  if (!vis.length) return { error: "This node has no visual options to extract." };
  const key = canonical(vis);
  const edits: TextEdit[] = [...addStyle(doc, name, vis.join(", "))];
  for (const other of doc.diagram.items) {
    if (other.type !== "node" || other.readonly || canonical(visualOptions(other)) !== key) continue;
    edits.push(...replaceVisual(doc, other, name));
  }
  return edits;
}

function canonical(v: string[]): string {
  return [...v].map((s) => s.replace(/\s+/g, " ")).sort().join("|");
}

function replaceVisual(doc: ParsedDoc, n: IRNode, styleName: string): TextEdit[] {
  const src = doc.source;
  const edits: TextEdit[] = [];
  let first = true;
  for (const list of n.src.optionLists) {
    const keep = list.entries.filter((e) => PLACEMENT_KEYS.has(e.key) || (e.value && /\bof\b/.test(e.value)));
    const parts = [...(first ? [styleName] : []), ...keep.map((e) => src.slice(e.from, e.to))];
    first = false;
    edits.push(...minimalEdit(src, list.inner.from, list.inner.to, parts.join(", ")));
  }
  return edits;
}

/* ── rename ──────────────────────────────────────────────────────────────── */

export function renameNode(doc: ParsedDoc, id: Id, newName: string): OpResult {
  const n = doc.byId.get(id);
  if (!n || n.type !== "node") return [];
  const clean = newName.trim();
  if (!/^[A-Za-z][A-Za-z0-9_\- ]*$/.test(clean)) return { error: "Names should start with a letter and use letters, digits, - or _." };
  if (doc.diagram.names.has(clean) && doc.diagram.names.get(clean) !== id) return { error: `A node named '${clean}' already exists.` };
  if (!n.name) {
    const pos = n.src.text ? n.src.text.from - 1 : n.src.spec.to;
    return [{ from: pos, to: pos, insert: `(${clean}) ` }];
  }
  if (n.readonly) return { error: "This node is generated by code; rename it in the loop." };
  const old = n.name;
  const src = doc.source;
  const { from, to } = doc.diagram.picture.range;
  const text = src.slice(from, to);
  const edits: TextEdit[] = [];
  const name = reEscape(old);
  const patterns = [new RegExp(`(\\(\\s*(?:\\[[^\\]]*\\])?\\s*)(${name})(\\s*(?:\\.[^)]*)?\\))`, "g"), new RegExp(`(\\bof\\s+)(${name})(?=[\\s,\\]}.]|$)`, "g"), new RegExp(`(\\bname\\s*=\\s*)(${name})(?=[\\s,\\]}]|$)`, "g"), new RegExp(`(\\$\\(?\\s*)(${name})(?=\\s*(?:\\.|\\)))`, "g")];
  const seen = new Set<number>();
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const at = from + m.index! + m[1].length;
      if (seen.has(at)) continue;
      seen.add(at);
      edits.push({ from: at, to: at + old.length, insert: clean });
    }
  }
  // Names in preamble-level references aren't touched (outside the picture).
  return edits;
}

/* ── alignment & layout commands ───────────────────────────────────────── */

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";

/**
 * Alignment writes *relationships*: e.g. "align middle" makes each node
 * `right=<gap> of <earlier node>`; "align left" uses
 * `below=<gap> of a.south west, anchor=north west`. References only point to
 * nodes defined earlier in the source, so the result always compiles.
 */
export function align(doc: ParsedDoc, ids: Id[], mode: AlignMode): OpResult {
  const nodes = ids
    .map((id) => doc.byId.get(id))
    .filter((n): n is IRNode => n?.type === "node" && !n.readonly && !!doc.scene.nodes.get(n.id))
    .sort((a, b) => a.src.stmt.from - b.src.stmt.from);
  if (nodes.length < 2) return { error: "Select at least two movable nodes to align." };
  const src = doc.source;
  const edits: TextEdit[] = [];
  const names = new Map<Id, string>();
  const nameOf = (n: IRNode) => {
    if (n.name) return n.name;
    let nm = names.get(n.id);
    if (!nm) {
      const r = ensureName({ ...doc, diagram: { ...doc.diagram, names: new Map([...doc.diagram.names, ...[...names.entries()].map(([k, v]) => [v, k] as [string, Id])]) } }, n.id);
      nm = r.name;
      names.set(n.id, nm);
      edits.push(...r.edits);
    }
    return nm;
  };
  const horizontalAxis = mode === "top" || mode === "middle" || mode === "bottom";
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i];
    const sn = doc.scene.nodes.get(n.id)!;
    // Reference: the nearest earlier-defined selected node along the axis.
    const earlier = nodes.slice(0, i);
    let ref = earlier[0];
    let bestD = Infinity;
    for (const e of earlier) {
      const se = doc.scene.nodes.get(e.id)!;
      const d = horizontalAxis ? Math.abs(se.center.x - sn.center.x) : Math.abs(se.center.y - sn.center.y);
      if (d < bestD) {
        bestD = d;
        ref = e;
      }
    }
    const sr = doc.scene.nodes.get(ref.id)!;
    const refName = nameOf(ref);
    let entry: string;
    let anchor: string | null = null;
    // Under `on grid`, `right=d of a` measures centre to centre; otherwise border to border.
    // (The side modes name explicit anchors, which `on grid` leaves alone, so they keep the border gap.)
    const onGrid = (n.placement.kind === "relative" && n.placement.onGrid) || sn.style.onGrid;
    const centred = onGrid && (mode === "middle" || mode === "center");
    const gapH = (a: typeof sn, b: typeof sn) => Math.abs(a.center.x - b.center.x) - (centred ? 0 : a.hw + a.outerSep + b.hw + b.outerSep);
    const gapV = (a: typeof sn, b: typeof sn) => Math.abs(a.center.y - b.center.y) - (centred ? 0 : a.hh + a.outerSep + b.hh + b.outerSep);
    // Signed: when the nodes overlap along the other axis (side by side, then "align left"),
    // the border gap is negative. TikZ accepts negative distances, and clamping to 0 would move
    // the node along the axis it should keep.
    const fmtcm = (pt: number) => `${fmt(pt / CM)}cm`;
    if (horizontalAxis) {
      const dir = sn.center.x >= sr.center.x ? "right" : "left";
      const gap = fmtcm(gapH(sn, sr));
      if (mode === "middle") entry = `${dir}=${gap} of ${refName}`;
      else {
        const side = mode === "top" ? "north" : "south";
        entry = `${dir}=${gap} of ${refName}.${side} ${dir === "right" ? "east" : "west"}`;
        anchor = `${side} ${dir === "right" ? "west" : "east"}`;
      }
    } else {
      const dir = sn.center.y >= sr.center.y ? "above" : "below";
      const gap = fmtcm(gapV(sn, sr));
      if (mode === "center") entry = `${dir}=${gap} of ${refName}`;
      else {
        const side = mode === "left" ? "west" : "east";
        entry = `${dir}=${gap} of ${refName}.${dir === "below" ? "south" : "north"} ${side}`;
        anchor = `${dir === "below" ? "north" : "south"} ${side}`;
      }
    }
    edits.push(...replacePlacement(doc, n, entry, anchor));
  }
  void src;
  return edits;
}

/** Replaces a node's placement with a positioning entry (+ optional anchor). */
export function replacePlacement(doc: ParsedDoc, n: IRNode, entry: string, anchor: string | null): TextEdit[] {
  const src = doc.source;
  const edits: TextEdit[] = [];
  const [key, ...rest] = entry.split("=");
  const value = rest.join("=");
  // remove `at (...)`
  if (n.src.at) {
    const m = /\s*\bat\s*$/.exec(src.slice(0, n.src.at.from));
    if (m) edits.push({ from: n.src.at.from - m[0].length, to: n.src.at.to, insert: "" });
  }
  const list = n.src.optionLists[0];
  if (!list) {
    const opt = `[${entry}${anchor ? `, anchor=${anchor}` : ""}]`;
    edits.push({ from: createOptionsPos(doc, n), to: createOptionsPos(doc, n), insert: opt });
    return edits;
  }
  const oldRel = n.placement.kind === "relative" ? n.placement.entry : undefined;
  const oldAnchor = list.entries.find((e) => e.key === "anchor");
  const kept = list.entries.filter((e) => e !== oldRel && e !== oldAnchor).map((e) => src.slice(e.from, e.to));
  const parts = [...kept, `${key}=${value}`, ...(anchor ? [`anchor=${anchor}`] : [])];
  edits.push(...minimalEdit(src, list.inner.from, list.inner.to, parts.join(", ")));
  return edits;
}

/** Distribute evenly: computes target centres, then moves each node relationship-aware. */
export function distribute(doc: ParsedDoc, ids: Id[], axis: "h" | "v"): OpResult {
  const sns = ids.map((id) => doc.scene.nodes.get(id)).filter((s): s is NonNullable<typeof s> => !!s && !s.isLabel);
  if (sns.length < 3) return { error: "Select at least three nodes to distribute." };
  const key = axis === "h" ? "x" : "y";
  const half = (s: (typeof sns)[0]) => (axis === "h" ? s.hw : s.hh) + s.outerSep;
  sns.sort((a, b) => a.center[key] - b.center[key]);
  const first = sns[0];
  const last = sns[sns.length - 1];
  const span = last.center[key] + half(last) - (first.center[key] - half(first));
  const total = sns.reduce((acc, s) => acc + 2 * half(s), 0);
  const gap = (span - total) / (sns.length - 1);
  let cursor = first.center[key] + half(first);
  const moves: { id: Id; center: Pt }[] = [];
  for (let i = 1; i < sns.length - 1; i++) {
    const s = sns[i];
    const c = cursor + gap + half(s);
    cursor = c + half(s);
    moves.push({ id: s.id, center: { ...s.center, [key]: c } });
  }
  return moveNodes(doc, moves, { snap: false });
}

/** Arrange nodes on a circle around their centroid: `\coordinate (ring)` + polar offsets. */
export function arrangeInCircle(doc: ParsedDoc, ids: Id[], radiusCm?: number): OpResult {
  const nodes = ids.map((id) => doc.byId.get(id)).filter((n): n is IRNode => n?.type === "node" && !n.readonly);
  if (nodes.length < 3) return { error: "Select at least three nodes to arrange in a circle." };
  const sns = nodes.map((n) => doc.scene.nodes.get(n.id)!);
  const cx = sns.reduce((a, s) => a + s.center.x, 0) / sns.length;
  const cy = sns.reduce((a, s) => a + s.center.y, 0) / sns.length;
  const r = radiusCm ?? Math.max(1, Math.max(...sns.map((s) => Math.hypot(s.center.x - cx, s.center.y - cy))) / CM);
  const taken = new Set(doc.diagram.names.keys());
  const ring = uniqueName("ring", taken);
  const src = doc.source;
  const first = [...nodes].sort((a, b) => a.src.stmt.from - b.src.stmt.from)[0];
  const ls = lineStart(src, first.src.stmt.from);
  const indent = indentAt(src, first.src.stmt.from);
  const edits: TextEdit[] = [{ from: ls, to: ls, insert: `${indent}\\coordinate (${ring}) at ${cmPoint(doc, { x: cx, y: cy })};\n` }];
  // Keep the current angular order, starting at the top.
  const order = nodes
    .map((n, i) => ({ n, a: Math.atan2(sns[i].center.y - cy, sns[i].center.x - cx) }))
    .sort((p, q) => q.a - p.a);
  order.forEach(({ n }, i) => {
    const angle = fmt(90 - (360 * i) / nodes.length, 1);
    const at = `($(${ring})+(${angle}:${fmt(r)})$)`;
    if (n.placement.kind === "at" && n.src.at) edits.push(...minimalEdit(src, n.src.at.from, n.src.at.to, at));
    else edits.push(...absolutizeTo(doc, n, at));
  });
  return edits;
}

function absolutizeTo(doc: ParsedDoc, n: IRNode, at: string): TextEdit[] {
  const src = doc.source;
  const edits: TextEdit[] = [];
  if (n.placement.kind === "relative" && n.placement.entry) {
    const entry = n.placement.entry;
    const list = n.src.optionLists.find((l) => l.entries.includes(entry));
    if (list) edits.push(list.entries.length === 1 ? { from: list.from, to: list.to, insert: "" } : removeEntry(src, list, entry));
  }
  const pos = n.src.text ? n.src.text.from - 1 : n.src.spec.to;
  edits.push({ from: pos, to: pos, insert: `at ${at} ` });
  return edits;
}

/** "Repeat as array": n copies in a row/column, each `right=<gap> of <previous>`. */
export function repeatAsArray(doc: ParsedDoc, id: Id, count: number, direction: "right" | "below" | "left" | "above", gapCm: number): OpResult {
  const n = doc.byId.get(id);
  if (!n || n.type !== "node" || n.readonly || !n.src.standalone) return { error: "Select a single node (not generated by code) to repeat." };
  const src = doc.source;
  const edits: TextEdit[] = [];
  const { name, edits: nameEdits } = ensureName(doc, id);
  edits.push(...nameEdits);
  const vis = visualOptions(n);
  const taken = new Set(doc.diagram.names.keys());
  taken.add(name);
  const base = name.replace(/\d+$/, "") || name;
  let prev = name;
  const lines: string[] = [];
  for (let k = 0; k < Math.min(count, 50); k++) {
    const nm = uniqueName(`${base}${k + 2}`, taken);
    taken.add(nm);
    const opts = [...vis, `${direction}=${fmt(gapCm)}cm of ${prev}`];
    lines.push(`\\node[${opts.join(", ")}] (${nm}) {${n.text}};`);
    prev = nm;
  }
  const le = lineEnd(src, n.src.stmt.to);
  const indent = indentAt(src, n.src.stmt.from);
  edits.push({ from: le, to: le, insert: lines.map((l) => `\n${indent}${l}`).join("") });
  return edits;
}

/* ── grouping & z-order ─────────────────────────────────────────────────── */

function topStatements(doc: ParsedDoc, ids: Id[]): Range[] {
  const seen = new Map<number, Range>();
  for (const id of ids) {
    const it = doc.byId.get(id);
    if (!it || ("readonly" in it && it.readonly && !(it.type === "node" && it.placement.kind === "onPath"))) continue;
    seen.set(it.src.stmt.from, it.src.stmt);
  }
  return [...seen.values()].sort((a, b) => a.from - b.from);
}

function definedIn(doc: ParsedDoc, r: Range): Id[] {
  return doc.diagram.items.filter((i) => i.type === "node" && i.src.stmt.from === r.from).map((i) => i.id);
}

function refsOf(it: Item): Id[] {
  if (it.type === "edge") return [it.from.node, it.to.node];
  if (it.type === "node") {
    const p = it.placement;
    if (p.kind === "relative") return [p.of.node];
    if (p.kind === "at" && p.point) return pointRefs(p.point);
  }
  if (it.type === "path") return it.segments.flatMap((s) => ("to" in s && s.to ? pointRefs(s.to as PointExpr) : []));
  return [];
}

export function group(doc: ParsedDoc, ids: Id[]): OpResult {
  const stmts = topStatements(doc, ids);
  if (stmts.length < 1) return { error: "Nothing to group." };
  const src = doc.source;
  const moved = new Set(stmts.map((s) => s.from));
  const movedNodes = new Set(stmts.flatMap((s) => definedIn(doc, s)));
  const last = stmts[stmts.length - 1];
  // Statements between first and last that reference moved nodes would now come too early.
  for (const it of doc.diagram.items) {
    if (moved.has(it.src.stmt.from) || it.src.stmt.from < stmts[0].from || it.src.stmt.from > last.from) continue;
    if (refsOf(it).some((r) => movedNodes.has(r))) return { error: "Can't group: other statements in between depend on these objects. Group them in code instead." };
  }
  const indent = indentAt(src, stmts[0].from);
  const body = stmts.map((s) => `${indent}  ${src.slice(s.from, s.to)}`).join("\n");
  const block = `${indent}\\begin{scope}\n${body}\n${indent}\\end{scope}`;
  const edits: TextEdit[] = stmts.slice(0, -1).map((s) => deleteStatement(src, s));
  const ls = lineStart(src, last.from);
  const le = lineEnd(src, last.to);
  edits.push({ from: ls, to: le, insert: block });
  return edits;
}

export function zOrder(doc: ParsedDoc, ids: Id[], where: "front" | "back"): OpResult {
  const stmts = topStatements(doc, ids);
  if (!stmts.length) return { error: "Nothing to reorder." };
  const src = doc.source;
  const movedNodes = new Set(stmts.flatMap((s) => definedIn(doc, s)));
  const movedFrom = new Set(stmts.map((s) => s.from));
  const others = doc.diagram.items.filter((i) => !movedFrom.has(i.src.stmt.from) && !i.scope);
  if (where === "front") {
    for (const it of others) if (it.src.stmt.from > stmts[0].from && refsOf(it).some((r) => movedNodes.has(r))) return { error: "Can't bring to front: later statements reference this node (TikZ needs nodes defined before use)." };
  } else {
    const ownRefs = stmts.flatMap((s) => doc.diagram.items.filter((i) => i.src.stmt.from === s.from).flatMap(refsOf));
    if (ownRefs.some((r) => !movedNodes.has(r))) return { error: "Can't send to back: it references nodes defined earlier." };
  }
  const indent = indentAt(src, stmts[0].from);
  const text = stmts.map((s) => `${indent}${src.slice(s.from, s.to)}`).join("\n");
  const edits: TextEdit[] = stmts.map((s) => deleteStatement(src, s));
  if (where === "front") {
    const pos = doc.diagram.picture.bodyEnd;
    edits.push({ from: pos, to: pos, insert: `${text}\n` });
  } else {
    const start = doc.diagram.picture.bodyStart;
    const le = src.indexOf("\n", start);
    const pos = le < 0 ? start : le + 1;
    edits.push({ from: pos, to: pos, insert: `${text}\n` });
  }
  return edits;
}

/* ── clipboard ───────────────────────────────────────────────────────────── */

export function copyText(doc: ParsedDoc, ids: Id[]): string {
  const stmts = topStatements(doc, ids);
  return stmts.map((s) => doc.source.slice(s.from, s.to)).join("\n");
}

/** Pastes TikZ text into the picture, renaming nodes that would clash. */
export function pasteText(doc: ParsedDoc, text: string): TextEdit[] {
  let body = text;
  const env = /\\begin\{tikzpicture\}(?:\s*\[[^\]]*\])?([\s\S]*?)\\end\{tikzpicture\}/.exec(text);
  if (env) body = env[1];
  body = body.trim();
  if (!body) return [];
  const pasted = parse(body);
  const taken = new Set(doc.diagram.names.keys());
  const renames = new Map<string, string>();
  const visit = (stmts: (typeof pasted.pictures)[0]["body"]) => {
    for (const st of stmts) {
      if (st.kind === "path") {
        for (const it of st.items) {
          if (it.kind === "node" && it.name) {
            const nm = it.name.text;
            if (taken.has(nm) && !renames.has(nm)) {
              const nn = uniqueName(nm.replace(/\d+$/, "") || nm, new Set([...taken, ...renames.values()]));
              renames.set(nm, nn);
            }
          }
        }
      } else if (st.kind === "scope") visit(st.body);
    }
  };
  visit(pasted.pictures[0]?.body ?? []);
  for (const [a, b] of renames) {
    const n = reEscape(a);
    body = body
      .replace(new RegExp(`(\\(\\s*)${n}(\\s*(?:\\.[^)]*)?\\))`, "g"), `$1${b}$2`)
      .replace(new RegExp(`(\\bof\\s+)${n}(?=[\\s,\\]}.]|$)`, "g"), `$1${b}`);
  }
  const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
  const ins = insertStatement(doc, lines.join("\n  "), "end");
  return [ins];
}

export { optionText };

/* ── placement editing (Properties panel) ───────────────────────────────── */

/** Sets `dir=dist of target` on a node, replacing whatever placement it had. */
export function setRelativePlacement(doc: ParsedDoc, id: Id, direction: string, distance: string, target: string): OpResult {
  const n = doc.byId.get(id);
  if (!n || n.type !== "node" || n.readonly) return { error: "This node's position is set by code." };
  if (!doc.diagram.names.has(target)) return { error: `No node named '${target}'.` };
  const targetId = doc.diagram.names.get(target)!;
  if (targetId === id) return { error: "A node can't be placed relative to itself." };
  const tgt = doc.byId.get(targetId);
  const entry = `${direction}=${distance.trim() ? `${distance.trim()} ` : ""}of ${target}`;
  const placed: OpResult = n.placement.kind === "relative" && n.placement.entry ? minimalEdit(doc.source, n.placement.entry.from, n.placement.entry.to, entry) : replacePlacement(doc, n, entry, null);
  if (!tgt || tgt.src.stmt.from < n.src.stmt.from || !Array.isArray(placed)) return placed;
  return reorderForReference(doc, n, tgt, placed);
}

/**
 * `n` is about to reference `tgt`, which is written later. TikZ needs a node
 * defined before use, so move one statement: lift `tgt` up to just before `n`
 * (if everything `tgt` depends on is already defined there), or else move `n`
 * down to just after `tgt` (if nothing in between uses `n`).
 */
export function reorderForReference(doc: ParsedDoc, n: Item, tgt: Item, placed: TextEdit[]): OpResult {
  const src = doc.source;
  const nr = n.src.stmt;
  const tr = tgt.src.stmt;
  if (scopeOf(n) || scopeOf(tgt)) return { error: "Both objects need to be outside scopes to reorder them." };
  const stmtItems = (r: Range) => doc.diagram.items.filter((i) => i.src.stmt.from === r.from);
  const defAt = (id: Id) => doc.byId.get(id)?.src.stmt.from ?? Infinity;
  // A statement can define several things (a path and the nodes on it).
  const inTgt = new Set(stmtItems(tr).map((i) => i.id));
  const inN = new Set(stmtItems(nr).map((i) => i.id));
  const tgtRefs = stmtItems(tr).flatMap(refsOf).filter((r) => !inTgt.has(r));
  const canLift = tgtRefs.every((r) => defAt(r) < nr.from);
  const users = doc.diagram.items.filter((i) => i.src.stmt.from > nr.from && i.src.stmt.from <= tr.from && !inN.has(i.id) && refsOf(i).some((r) => inN.has(r)));
  const canSink = !users.length;
  if (!canLift && !canSink) return { error: "That would make the two nodes depend on each other." };
  // Apply the placement change first (it lies inside n's statement), then move.
  const s1 = applyEdits(src, placed);
  const delta = s1.length - src.length;
  const indent = indentAt(src, nr.from);
  let out: string;
  if (canLift) {
    const r = { from: tr.from + delta, to: tr.to + delta };
    const at = lineStart(s1, nr.from);
    out = applyEdits(s1, [deleteStatement(s1, r), { from: at, to: at, insert: `${indent}${s1.slice(r.from, r.to)}\n` }]);
  } else {
    const r = { from: nr.from, to: nr.to + delta };
    const at = lineEnd(s1, tr.to + delta);
    out = applyEdits(s1, [deleteStatement(s1, r), { from: at, to: at, insert: `\n${indent}${s1.slice(r.from, r.to)}` }]);
  }
  return diffStrings(src, out);
}

/** Sets an absolute `at (x,y)` (text values, user units), replacing any relation. */
export function setAbsolutePlacement(doc: ParsedDoc, id: Id, x: string, y: string): OpResult {
  const n = doc.byId.get(id);
  if (!n || n.type !== "node" || n.readonly) return { error: "This node's position is set by code." };
  const src = doc.source;
  const p = n.placement;
  if (p.kind === "at" && p.point?.kind === "xy" && p.point.src?.value.kind === "xy") {
    const v = p.point.src.value;
    return [...minimalEdit(src, v.xRange.from, v.xRange.to, x), ...minimalEdit(src, v.yRange.from, v.yRange.to, y)];
  }
  if (p.kind === "at" && n.src.at) return minimalEdit(src, n.src.at.from, n.src.at.to, `(${x},${y})`);
  return absolutizeTo(doc, n, `(${x},${y})`);
}

function scopeOf(it: Item): Id | undefined {
  return "scope" in it ? (it.scope as Id | undefined) : undefined;
}
