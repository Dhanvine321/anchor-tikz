/**
 * Clean mode ("Make it clean"): re-emit the picture as idiomatic TikZ.
 *
 * Pipeline (deterministic — same input, same output):
 *  1. Split the picture into units in source order. Loops, opaque blocks and
 *     anything read-only are kept *verbatim* (never dropped).
 *  2. Names: keep user names; derive missing ones from labels (never `n17`).
 *  3. Styles: keep user styles; option sets used ≥ 2 times become new styles.
 *  4. Placement: keep existing relationships. For absolutely placed nodes,
 *     infer `right/below/…=d of x` when they line up with an earlier node.
 *     Inferred distances are centre-to-centre (`on grid`) so the result is
 *     pixel-identical regardless of text widths (SPEC §9.4).
 *  5. Edges grouped by style into `\draw[opts] (a) edge (b) …;` blocks.
 */
import type { ParsedDoc, TextEdit } from "../document";
import type { Statement } from "../tikz/syntax";
import type { Id, IREdge, IRNode, Item, OptionEntry, Route } from "../ir";
import { anchorPoint } from "../layout/geometry";
import { invert, OPPOSITE_ANCHOR } from "../layout/layout";
import type { SceneNode } from "../layout/scene";
import { fmt, PT_PER, type Length } from "../tikz/units";
import { lineStart, optionText, slugName, uniqueName } from "../ops/text";

const CM = PT_PER.cm;
const EPS = 0.01 * CM;
const TRANSFORM_KEYS = new Set(["shift", "xshift", "yshift", "scale", "xscale", "yscale", "rotate", "x", "y", "transform shape"]);
const PLACEMENT_KEYS = new Set(["name", "at", "above", "below", "left", "right", "above left", "above right", "below left", "below right", "anchor", "on grid", "node distance"]);
const DIRECTION_KEYS = new Set(["above", "below", "left", "right", "above left", "above right", "below left", "below right"]);
// Shifts are baked into the emitted `at`, so they must not be emitted again (else applied twice).
const SHIFT_KEYS = new Set(["xshift", "yshift", "shift"]);
const ROUTE_KEYS = new Set(["bend left", "bend right", "out", "in", "looseness"]);

/** Comments that belong to a statement: the lines above it and one at the end of its line. */
interface Notes {
  lead: string[];
  trail?: string;
}

type Unit = (
  | { kind: "node"; node: IRNode }
  | { kind: "verbatim"; text: string; from: number }
  | { kind: "edges"; edges: IREdge[]; labels: IRNode[] }
) & { notes: Notes };

/** True if `text` contains a TeX comment (an unescaped %). */
export function hasComment(text: string): boolean {
  return /(^|[^\\])%/.test(text);
}

/**
 * Splits the whitespace/comments between two statements: a comment on the
 * previous statement's line is its trailing comment, the other comment lines
 * lead the next statement.
 */
function splitGap(gap: string, hasPrev: boolean): { trailPrev?: string; lead: string[] } {
  let rest = gap;
  let trailPrev: string | undefined;
  if (hasPrev) {
    const nl = gap.indexOf("\n");
    const first = nl < 0 ? gap : gap.slice(0, nl);
    if (first.trim().startsWith("%")) trailPrev = first.trim();
    rest = nl < 0 ? "" : gap.slice(nl + 1);
  }
  const lead = rest
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("%"));
  return { trailPrev, lead };
}

/**
 * Verbatim text, re-indented as a whole: the indentation of its first line is
 * replaced by `indent`, and every other line keeps its position relative to it.
 */
function reindent(src: string, from: number, text: string, indent: string): string[] {
  const ls = src.lastIndexOf("\n", from - 1) + 1;
  const lead = src.slice(ls, from);
  const base = /^[ \t]*$/.test(lead) ? lead : "";
  return text.split("\n").map((l, i) => {
    if (i === 0) return indent + l;
    if (!l.trim()) return "";
    return indent + (base && l.startsWith(base) ? l.slice(base.length) : l.replace(/^[ \t]+/, (w) => w.slice(Math.min(w.length, base.length))));
  });
}

interface Ctx {
  doc: ParsedDoc;
  names: Map<Id, string>;
  styleDefs: { name: string; text: string }[];
}

function len(l: Length): string {
  return fmt(l.value) + (l.unit || "");
}

function optStr(o: OptionEntry): string {
  return optionText(o.key, o.value);
}

export function clean(doc: ParsedDoc): string {
  const d = doc.diagram;
  const src = doc.source;
  const ctx: Ctx = { doc, names: new Map(), styleDefs: [] };

  /* 1. units: one per top-level statement, in source order, with its comments.
   * Anything that isn't a plain node or a plain set of edges — scopes, loops,
   * \tikzset, raw code, a statement with a comment inside — is kept verbatim. */
  const pic = doc.tree.pictures[doc.pictureIndex];
  const body: Statement[] = pic?.body ?? [];
  const units: Unit[] = [];
  const itemsOf = new Map<Statement, Item[]>();
  for (const it of d.items) {
    const s = body.find((b) => b.from <= it.src.stmt.from && it.src.stmt.from < Math.max(b.to, b.from + 1));
    if (s) itemsOf.set(s, [...(itemsOf.get(s) ?? []), it]);
  }
  let prevEnd = pic ? pic.bodyStart : 0;
  for (const s of body) {
    const gap = splitGap(src.slice(prevEnd, s.from), units.length > 0);
    if (gap.trailPrev) units[units.length - 1].notes.trail = gap.trailPrev;
    prevEnd = s.to;
    const notes: Notes = { lead: gap.lead };
    const text = src.slice(s.from, s.to);
    const group = itemsOf.get(s) ?? [];
    const verbatim = (): Unit => ({ kind: "verbatim", text, from: s.from, notes });
    if (s.kind !== "path" || !group.length || hasComment(text) || group.some((g) => g.scope)) {
      units.push(verbatim());
      continue;
    }
    const edges = group.filter((g): g is IREdge => g.type === "edge");
    const nodes = group.filter((g): g is IRNode => g.type === "node");
    const labelsOnEdges = nodes.filter((n) => n.placement.kind === "onPath" && edges.some((e) => e.id === (n.placement as { owner: Id }).owner));
    const otherNodes = nodes.filter((n) => !labelsOnEdges.includes(n));
    const only = group[0];
    if (edges.length && otherNodes.length === 0 && edges.every((e) => !e.readonly)) units.push({ kind: "edges", edges, labels: labelsOnEdges, notes });
    else if (group.length === 1 && only.type === "node" && only.src.standalone && !only.readonly) units.push({ kind: "node", node: only, notes });
    else units.push(verbatim());
  }
  // Comments after the last statement.
  const tailGap = splitGap(src.slice(prevEnd, pic ? pic.bodyEnd : src.length), units.length > 0);
  if (tailGap.trailPrev) units[units.length - 1].notes.trail = tailGap.trailPrev;
  const tail = tailGap.lead;
  const hasVerbatim = units.some((u) => u.kind === "verbatim");

  /* 2. names */
  const taken = new Set<string>(d.names.keys());
  for (const it of d.items) if (it.type === "node" && it.name) ctx.names.set(it.id, it.name);
  for (const u of units) {
    if (u.kind !== "node" || u.node.name) continue;
    const base = slugName(u.node.text) || (u.node.isCoordinate ? "p" : "node");
    const nm = uniqueName(base, taken);
    taken.add(nm);
    ctx.names.set(u.node.id, nm);
  }
  const nameOf = (id: Id) => ctx.names.get(id) ?? id;

  /* node visual options (own + inherited scope options, minus placement/transform) */
  const scopeOpts = (scopeId?: Id): OptionEntry[] => {
    const out: OptionEntry[] = [];
    let s = scopeId ? d.scopes.find((x) => x.id === scopeId) : undefined;
    const chain: OptionEntry[][] = [];
    while (s) {
      chain.unshift(s.options.filter((o) => !TRANSFORM_KEYS.has(o.key) && !o.key.includes("/.")));
      s = s.parent ? d.scopes.find((x) => x.id === s!.parent) : undefined;
    }
    for (const c of chain) out.push(...c);
    return out;
  };
  const visual = (n: IRNode): string[] => {
    const rel = n.placement.kind === "relative";
    const own = n.options.filter((o) => {
      if (o.value && /\bof\b/.test(o.value)) return false;
      if (/ of$/.test(o.key)) return false; // legacy `below of=`, re-emitted as positioning
      // `node[above] at (p)` anchors the node: keep it unless positioning replaced it.
      if (!rel && DIRECTION_KEYS.has(o.key) && o.value === undefined) return true;
      return !PLACEMENT_KEYS.has(o.key) && !SHIFT_KEYS.has(o.key);
    });
    const fromScope = scopeOpts(n.scope).flatMap((o) => (o.key === "every node/.style" || o.key === "nodes" ? [] : [o]));
    // keep `anchor=` only when it isn't produced by positioning
    const anchor = n.placement.kind !== "relative" ? n.options.filter((o) => o.key === "anchor") : [];
    return [...fromScope, ...own, ...anchor].map(optStr);
  };

  /* 3. styles: option sets used ≥ 2 times */
  const nodeUnits = units.filter((u): u is Extract<Unit, { kind: "node" }> => u.kind === "node");
  const counts = new Map<string, { opts: string[]; n: number; shape: string; drawn: boolean }>();
  const canon = (o: string[]) => [...o].sort().join(", ");
  const userStyles = new Set(d.styles.map((s) => s.name));
  for (const u of nodeUnits) {
    const vis = visual(u.node).filter((o) => !userStyles.has(o));
    if (vis.length < 2) continue;
    const key = canon(vis);
    const e = counts.get(key) ?? { opts: vis, n: 0, shape: u.node.options.find((o) => ["circle", "ellipse", "diamond"].includes(o.key))?.key ?? "rectangle", drawn: vis.some((v) => v.startsWith("draw")) };
    e.n++;
    counts.set(key, e);
  }
  const extracted = new Map<string, string>(); // canonical set → style name
  const styleNamesTaken = new Set<string>([...userStyles]);
  for (const [key, e] of [...counts.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))) {
    if (e.n < 2) continue;
    const base = e.shape === "circle" ? "neuron" : e.shape === "diamond" ? "decision" : e.shape === "ellipse" ? "terminal" : e.drawn ? "block" : "label";
    const nm = uniqueName(base, styleNamesTaken);
    styleNamesTaken.add(nm);
    extracted.set(key, nm);
    ctx.styleDefs.push({ name: nm, text: e.opts.join(", ") });
  }
  const nodeOptions = (n: IRNode): string[] => {
    const vis = visual(n);
    const user = vis.filter((o) => userStyles.has(o));
    const rest = vis.filter((o) => !userStyles.has(o));
    const st = extracted.get(canon(rest));
    return st ? [...user, st] : vis;
  };

  /* 4. placement */
  const emitted: { id: Id; sn: SceneNode }[] = [];
  const existingRelative = nodeUnits.some((u) => u.node.placement.kind === "relative");
  type Placed = { opts: string[]; at?: string };
  const placements = new Map<Id, Placed>();
  const order = hasVerbatim ? nodeUnits : topoOrder([...nodeUnits].sort((a, b) => readingOrder(doc, a.node.id, b.node.id)));
  const t = doc.scene.transforms.get("")!;
  for (const u of order) {
    const n = u.node;
    const sn = doc.scene.nodes.get(n.id);
    const pl = n.placement;
    if (pl.kind === "relative" && pl.legacy && sn) {
      const t0 = doc.scene.nodes.get(pl.of.node);
      const dx = t0 ? Math.abs(sn.center.x - t0.center.x) / CM : 0;
      const dy = t0 ? Math.abs(sn.center.y - t0.center.y) / CM : 0;
      const diag = pl.direction.includes(" ");
      const dist = diag ? `${fmt(dy)}cm and ${fmt(dx)}cm` : `${fmt(pl.direction === "left" || pl.direction === "right" ? dx : dy)}cm`;
      placements.set(n.id, { opts: [`${pl.direction}=${dist} of ${nameOf(pl.of.node)}`, "on grid"] });
    } else if (pl.kind === "relative") {
      const dist = pl.distance?.length ? `${pl.distance.map(len).join(" and ")} ` : "";
      const tgt = `${nameOf(pl.of.node)}${pl.of.anchor ? `.${pl.of.anchor}` : ""}`;
      const extra = n.options.some((o) => o.key === "on grid") ? ["on grid"] : [];
      const anchor = n.options.filter((o) => o.key === "anchor").map(optStr);
      placements.set(n.id, { opts: [`${pl.direction}=${dist}of ${tgt}`, ...anchor, ...extra] });
    } else if (pl.kind === "at" && pl.point && (pl.point.kind === "node" || pl.point.kind === "offset")) {
      const ref = `${nameOf(pl.point.ref.node)}${pl.point.ref.anchor ? `.${pl.point.ref.anchor}` : ""}`;
      placements.set(n.id, { opts: [], at: pl.point.kind === "node" ? `(${ref})` : `($(${ref})+(${len(pl.point.dx)},${len(pl.point.dy)})$)` });
    } else if (sn) {
      // Infer from geometry against earlier-emitted nodes.
      let best: { dir: string; d: number; ref: Id; score: number } | null = null;
      const special = !!(sn.style.anchor || sn.style.placeDir || sn.style.shiftX || sn.style.shiftY);
      if (!existingRelative && !n.scope && !special) {
        for (const e of emitted) {
          const dx = sn.center.x - e.sn.center.x;
          const dy = sn.center.y - e.sn.center.y;
          let dir: string | null = null;
          let dd = 0;
          if (Math.abs(dy) < EPS && Math.abs(dx) > EPS) {
            dir = dx > 0 ? "right" : "left";
            dd = Math.abs(dx);
          } else if (Math.abs(dx) < EPS && Math.abs(dy) > EPS) {
            dir = dy > 0 ? "above" : "below";
            dd = Math.abs(dy);
          }
          if (!dir) continue;
          // Prefer the nearest node; tie-break: horizontal relations first.
          const score = dd + (dir === "right" || dir === "left" ? 0 : 0.001);
          if (!best || score < best.score) best = { dir, d: dd, ref: e.id, score };
        }
      }
      if (best) {
        // Centre to centre (`on grid`) keeps the position exact whatever the text
        // widths. Set on this node only: picture-wide it would change other code.
        placements.set(n.id, { opts: [`${best.dir}=${fmt(best.d / CM)}cm of ${nameOf(best.ref)}`, ...(sn.style.onGrid ? [] : ["on grid"])] });
      } else {
        const anchorName = sn.style.anchor ?? (sn.style.placeDir ? OPPOSITE_ANCHOR[sn.style.placeDir] : "center");
        const off = anchorPoint({ ...sn, center: { x: 0, y: 0 } }, anchorName);
        const atPt = { x: sn.center.x + off.x, y: sn.center.y + off.y };
        const p = n.placement.kind === "at" && n.placement.point === null && !n.scope && !special ? null : atPt;
        if (p) {
          const l = invert(t, p);
          const x = fmt(l.x / t.xUnit);
          const y = fmt(l.y / t.yUnit);
          placements.set(n.id, { opts: [], at: x === "0" && y === "0" ? undefined : `(${x},${y})` });
        } else if (n.src.at) placements.set(n.id, { opts: [], at: src.slice(n.src.at.from, n.src.at.to) });
        else placements.set(n.id, { opts: [] });
      }
    }
    if (sn) emitted.push({ id: n.id, sn });
  }

  /* 5. emit */
  const lines: string[] = [];
  const I = "  ";
  // The picture's own options (styles included) stay as written; new shared styles join them.
  const newStyles = ctx.styleDefs.map((s) => `${s.name}/.style={${s.text}}`);
  const picInner = pic?.options ? src.slice(pic.options.inner.from, pic.options.inner.to) : "";
  const picKeepRaw = hasComment(picInner) || /\n/.test(picInner);
  const picEntries = picKeepRaw ? [] : (pic?.options?.entries ?? []).map((e) => src.slice(e.from, e.to).trim());
  const bodyStyles: string[] = [];
  let picOptText: string;
  if (picKeepRaw) {
    picOptText = `[${picInner}]`;
    // Options with comments are kept exactly; new styles go in a \tikzset inside the picture.
    if (newStyles.length) bodyStyles.push(`\\tikzset{${newStyles.join(", ")}}`);
  } else {
    const all = [...picEntries, ...newStyles];
    picOptText = all.length ? `[${all.join(", ")}]` : "";
  }
  lines.push(`\\begin{tikzpicture}${picOptText}`);
  lines.push(...bodyStyles.map((l) => `${I}${l}`));

  const nodeLine = (n: IRNode) => {
    const p = placements.get(n.id) ?? { opts: [] };
    const opts = [...nodeOptions(n), ...p.opts];
    const cmd = n.isCoordinate ? "\\coordinate" : "\\node";
    const o = opts.length ? `[${opts.join(", ")}]` : "";
    const at = p.at ? ` at ${p.at}` : "";
    const text = n.isCoordinate ? "" : ` {${n.text}}`;
    return `${cmd}${o} (${nameOf(n.id)})${at}${text};`;
  };

  type EdgesUnit = Extract<Unit, { kind: "edges" }>;
  const edgeUnits = units.filter((u): u is EdgesUnit => u.kind === "edges");

  /** A unit's lines with its comments: the ones above it, and one at the end of its last line. */
  const withNotes = (u: Unit, out: string[]): string[] => {
    if (u.notes.trail && out.length) out[out.length - 1] += ` ${u.notes.trail}`;
    return [...u.notes.lead.map((l) => `${I}${l}`), ...out];
  };
  const unitLines = (u: Unit): string[] => {
    if (u.kind === "node") return withNotes(u, [`${I}${nodeLine(u.node)}`]);
    if (u.kind === "verbatim") return withNotes(u, reindent(src, u.from, u.text, I));
    return withNotes(u, edgeStatements([u]));
  };

  if (hasVerbatim) {
    // Raw code in the picture: every statement stays where it was (drawing order matters).
    for (const u of units) lines.push(...unitLines(u));
  } else {
    const nodeBlock = order.flatMap(unitLines);
    lines.push(...nodeBlock);
    // Edges grouped by option set; one with comments keeps its own statement.
    const plain = edgeUnits.filter((u) => !u.notes.lead.length && !u.notes.trail);
    const noted = edgeUnits.filter((u) => u.notes.lead.length || u.notes.trail);
    const edgeLines = [...edgeStatements(plain), ...noted.flatMap(unitLines)];
    if (edgeLines.length && nodeBlock.length) lines.push("");
    lines.push(...edgeLines);
  }
  lines.push(...tail.map((l) => `${I}${l}`));
  lines.push("\\end{tikzpicture}");
  return lines.join("\n") + "\n";

  /** `\draw` statements for these edge units, grouped by option set. */
  function edgeStatements(us: EdgesUnit[]): string[] {
  const groups = new Map<string, { opts: string[]; conns: string[]; straightOnly: boolean }>();
  const edgeLines: string[] = [];
  for (const u of us) {
    for (const e of u.edges) {
      const scopeO = scopeOpts(e.scope).map(optStr);
      const base = [...scopeO, ...[...e.options, ...e.connOptions].filter((o) => !ROUTE_KEYS.has(o.key)).map(optStr)];
      const cmdOpts = e.command === "path" && e.via !== "edge" ? base : base;
      const routeOpt = routeOption(e.route);
      const from = refText(e.from.node, e.from.anchor);
      const to = refText(e.to.node, e.to.anchor);
      const labels = u.labels
        .filter((l) => (l.placement as { owner: Id }).owner === e.id)
        .map((l) => {
          const lo = l.options.map(optStr);
          return ` node${lo.length ? `[${lo.join(", ")}]` : ""} {${l.text}}`;
        })
        .join("");
      if (e.route.kind === "hv" || e.route.kind === "vh") {
        const o = cmdOpts.length ? `[${cmdOpts.join(", ")}]` : "";
        edgeLines.push(`\\draw${o} (${from}) ${e.route.kind === "hv" ? "|-" : "-|"}${labels} (${to});`);
        continue;
      }
      const key = `${e.command}|${canon(cmdOpts)}`;
      const g = groups.get(key) ?? { opts: cmdOpts, conns: [], straightOnly: true };
      g.conns.push(`(${from}) edge${routeOpt ? `[${routeOpt}]` : ""}${labels} (${to})`);
      if (routeOpt) g.straightOnly = false;
      groups.set(key, g);
    }
  }
  for (const g of groups.values()) {
    const o = g.opts.length ? `[${g.opts.join(", ")}]` : "";
    if (g.conns.length === 1) {
      // A single straight connection reads best as `--`.
      edgeLines.push(`\\draw${o} ${g.conns[0].replace(/ edge(\[[^\]]*\])?/, (m, r?: string) => (r ? ` to${r}` : " --"))};`);
    } else {
      const head = `\\draw${o} `;
      edgeLines.push(head + g.conns.join(`\n${I}${" ".repeat(head.length)}`) + ";");
    }
  }
  return edgeLines.map((l) => `${I}${l}`);
  }
  function refText(id: Id, anchor?: string) {
    return `${nameOf(id)}${anchor ? `.${anchor}` : ""}`;
  }
}

/** Reading order, but never before the nodes a node's placement refers to. */
function topoOrder<T extends { node: IRNode }>(sorted: T[]): T[] {
  const ids = new Set(sorted.map((u) => u.node.id));
  const deps = (n: IRNode): Id[] => {
    const p = n.placement;
    if (p.kind === "relative") return [p.of.node];
    if (p.kind === "at" && p.point && (p.point.kind === "node" || p.point.kind === "offset")) return [p.point.ref.node];
    return [];
  };
  const done = new Set<Id>();
  const out: T[] = [];
  const rest = [...sorted];
  while (rest.length) {
    const i = rest.findIndex((u) => deps(u.node).every((d) => done.has(d) || !ids.has(d)));
    const u = rest.splice(i < 0 ? 0 : i, 1)[0];
    out.push(u);
    done.add(u.node.id);
  }
  return out;
}

function routeOption(r: Route): string {
  switch (r.kind) {
    case "bend":
      return r.angle === 30 ? `bend ${r.side}` : `bend ${r.side}=${fmt(r.angle)}`;
    case "outIn":
      return `out=${fmt(r.out)}, in=${fmt(r.in)}${r.looseness !== undefined ? `, looseness=${fmt(r.looseness)}` : ""}`;
    default:
      return "";
  }
}

function readingOrder(doc: ParsedDoc, a: Id, b: Id): number {
  const A = doc.scene.nodes.get(a);
  const B = doc.scene.nodes.get(b);
  if (!A || !B) return 0;
  if (Math.abs(A.center.y - B.center.y) > EPS) return B.center.y - A.center.y;
  if (Math.abs(A.center.x - B.center.x) > EPS) return A.center.x - B.center.x;
  return 0;
}

/**
 * Edits that replace the picture with the clean version. Everything outside it
 * (a \tikzset before it, the rest of a full document) is left exactly as written.
 */
export function cleanEdits(doc: ParsedDoc): TextEdit[] {
  const src = doc.source;
  const text = clean(doc);
  const pic = doc.diagram.picture;
  if (pic.form === "bare") return [{ from: 0, to: src.length, insert: text }];
  let to = pic.range.to;
  if (src[to] === "\n") to++;
  // Keep anything before `\begin{tikzpicture}` on its line (e.g. `\tikzset{…} \begin{…}`).
  const ls = lineStart(src, pic.range.from);
  const before = src.slice(ls, pic.range.from);
  const from = before.trim() ? pic.range.from : ls;
  return [{ from, to, insert: text }];
}
