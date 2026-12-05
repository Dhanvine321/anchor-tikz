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

type Unit =
  | { kind: "node"; node: IRNode }
  | { kind: "verbatim"; text: string; from: number; scope?: Id }
  | { kind: "edges"; edges: IREdge[]; labels: IRNode[] };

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

  /* 1. units */
  const units: Unit[] = [];
  const seenStmt = new Set<number>();
  const foreachRanges = d.foreachs.map((f) => f.src.stmt);
  const inForeach = (from: number) => foreachRanges.find((r) => r.from <= from && from < r.to);
  const byStmt = new Map<number, Item[]>();
  for (const it of d.items) byStmt.set(it.src.stmt.from, [...(byStmt.get(it.src.stmt.from) ?? []), it]);

  for (const it of d.items) {
    const k = it.src.stmt.from;
    if (seenStmt.has(k)) continue;
    const fr = inForeach(k);
    if (fr) {
      seenStmt.add(k);
      if (!units.some((u) => u.kind === "verbatim" && u.from === fr.from)) units.push({ kind: "verbatim", text: src.slice(fr.from, fr.to), from: fr.from, scope: it.scope });
      continue;
    }
    const group = byStmt.get(k)!;
    const edges = group.filter((g): g is IREdge => g.type === "edge");
    const nodes = group.filter((g): g is IRNode => g.type === "node");
    const labelsOnEdges = nodes.filter((n) => n.placement.kind === "onPath" && edges.some((e) => e.id === (n.placement as { owner: Id }).owner));
    const otherNodes = nodes.filter((n) => !labelsOnEdges.includes(n));
    seenStmt.add(k);
    if (edges.length && otherNodes.length === 0 && edges.every((e) => !e.readonly)) {
      units.push({ kind: "edges", edges, labels: labelsOnEdges });
    } else if (group.length === 1 && it.type === "node" && it.src.standalone && !it.readonly) {
      units.push({ kind: "node", node: it });
    } else {
      units.push({ kind: "verbatim", text: src.slice(it.src.stmt.from, it.src.stmt.to), from: k, scope: it.scope });
    }
  }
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
  const inferred: { dir: string; d: number }[] = [];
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
        inferred.push({ dir: best.dir, d: best.d });
        placements.set(n.id, { opts: [`${best.dir}=@D${fmt(best.d / CM)}@ of ${nameOf(best.ref)}`] });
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

  /* node distance from the most common inferred distances */
  const mode = (xs: number[]) => {
    const c = new Map<string, number>();
    for (const x of xs) c.set(fmt(x / CM), (c.get(fmt(x / CM)) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]))[0]?.[0];
  };
  const h = mode(inferred.filter((i) => i.dir === "right" || i.dir === "left").map((i) => i.d));
  const v = mode(inferred.filter((i) => i.dir === "above" || i.dir === "below").map((i) => i.d));
  const useGrid = inferred.length > 0;
  for (const [id, p] of placements) {
    p.opts = p.opts.map((o) =>
      o.replace(/@D([-\d.]+)@ /, (_, dd: string) => {
        const isH = /^(right|left)=/.test(o);
        const def = isH ? h : v;
        return def === dd ? "" : `${dd}cm `;
      }),
    );
    placements.set(id, p);
  }

  /* 5. emit */
  const lines: string[] = [];
  const I = "  ";
  const pictureOpts: string[] = [];
  const keepPic = d.pictureOptions.filter((o) => !(useGrid && (o.key === "node distance" || o.key === "on grid")));
  if (useGrid) {
    const hh = h ?? v ?? "1";
    const vv = v ?? h ?? "1";
    pictureOpts.push(hh === vv ? `node distance=${hh}cm` : `node distance=${vv}cm and ${hh}cm`, "on grid");
  }
  pictureOpts.push(...keepPic.map(optStr));
  const globalOpts = d.globalOptions.map(optStr);

  const styleLines = [
    ...d.styles.map((s) => {
      const body = s.src.inner ? src.slice(s.src.inner.from, s.src.inner.to).replace(/\s*\n\s*/g, " ").trim() : s.options.map(optStr).join(", ");
      return `${s.name}/.${s.mode === "append" ? "append style" : "style"}={${body}}`;
    }),
    ...ctx.styleDefs.map((s) => `${s.name}/.style={${s.text}}`),
    ...globalOpts,
  ];
  if (styleLines.length) lines.push("\\tikzset{", ...styleLines.map((l, i) => `${I}${l}${i < styleLines.length - 1 ? "," : ""}`), "}");
  lines.push(`\\begin{tikzpicture}${pictureOpts.length ? `[${pictureOpts.join(", ")}]` : ""}`);

  const nodeLine = (n: IRNode) => {
    const p = placements.get(n.id) ?? { opts: [] };
    const opts = [...nodeOptions(n), ...p.opts];
    const cmd = n.isCoordinate ? "\\coordinate" : "\\node";
    const o = opts.length ? `[${opts.join(", ")}]` : "";
    const at = p.at ? ` at ${p.at}` : "";
    const text = n.isCoordinate ? "" : ` {${n.text}}`;
    return `${cmd}${o} (${nameOf(n.id)})${at}${text};`;
  };

  const scopeWrap = (text: string, scope?: Id): string[] => {
    const so = scope ? d.scopes.find((s) => s.id === scope) : undefined;
    const body = text.split("\n").map((l) => l.trim());
    if (!so) return body;
    const opts = so.options.map(optStr);
    return [`\\begin{scope}${opts.length ? `[${opts.join(", ")}]` : ""}`, ...body.map((l) => `${I}${l}`), "\\end{scope}"];
  };

  const edgeUnits = units.filter((u): u is Extract<Unit, { kind: "edges" }> => u.kind === "edges");
  const nodeBlock: string[] = [];
  const emitNodesInOrder = hasVerbatim ? units : [...order, ...units.filter((u) => u.kind === "verbatim")];
  for (const u of emitNodesInOrder) {
    if (u.kind === "node") nodeBlock.push(nodeLine(u.node));
    else if (u.kind === "verbatim") nodeBlock.push(...scopeWrap(u.text, u.scope));
  }
  if (nodeBlock.length) lines.push(...nodeBlock.map((l) => `${I}${l}`));

  // Edges grouped by option set.
  const groups = new Map<string, { opts: string[]; conns: string[]; straightOnly: boolean }>();
  const edgeLines: string[] = [];
  for (const u of edgeUnits) {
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
  function refText(id: Id, anchor?: string) {
    return `${nameOf(id)}${anchor ? `.${anchor}` : ""}`;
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
  if (edgeLines.length) {
    if (nodeBlock.length) lines.push("");
    lines.push(...edgeLines.map((l) => `${I}${l}`));
  }
  lines.push("\\end{tikzpicture}");
  return lines.join("\n") + "\n";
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
 * Edits that replace the picture (and any \tikzset statements before it)
 * with the clean version, leaving the rest of a full document untouched.
 */
export function cleanEdits(doc: ParsedDoc): TextEdit[] {
  const d = doc.diagram;
  const src = doc.source;
  const text = clean(doc);
  const edits: TextEdit[] = [];
  const pic = d.picture;
  if (pic.form === "bare") return [{ from: 0, to: src.length, insert: text }];
  for (const s of d.styles) {
    if ((s.src.where === "tikzset" || s.src.where === "tikzstyle") && s.src.stmt.to <= pic.range.from) {
      const ls = lineStart(src, s.src.stmt.from);
      const end = src.indexOf("\n", s.src.stmt.to);
      const range = { from: ls, to: end < 0 ? s.src.stmt.to : end + 1 };
      if (!edits.some((e) => e.from === range.from)) edits.push({ ...range, insert: "" });
    }
  }
  // Non-style \tikzset entries before the picture are re-emitted too.
  let to = pic.range.to;
  if (src[to] === "\n") to++;
  let from = lineStart(src, pic.range.from);
  // A style statement sharing the picture's first line is absorbed into the replacement.
  for (const e of [...edits]) if (e.to > from) {
    from = Math.min(from, e.from);
    edits.splice(edits.indexOf(e), 1);
  }
  edits.push({ from, to, insert: text });
  return edits;
}
