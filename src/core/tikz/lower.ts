/**
 * Lowering: syntax tree → IR.
 *
 * Walks statements in source order, like TeX does: a node can only refer to
 * names defined before it. Key decisions:
 *
 * - A `\draw`/`\path` whose points are all *nodes* joined by `--`, `|-`, `-|`,
 *   `to` or `edge` becomes one IREdge per connection. That's what makes edges
 *   "sticky": they reference node ids, not coordinates. Anything else is an
 *   IRPath (whose points may still reference nodes).
 * - `\foreach` is expanded by textual substitution + re-parsing, exactly how
 *   TeX would see it. Generated items are read-only and map back to the loop.
 * - Statements with unsupported path operations (`plot`, `let`, `decorate`…)
 *   become IROpaque, kept verbatim.
 */
import type {
  AnchorRef,
  Diagram,
  Direction,
  Id,
  Inherited,
  IREdge,
  IRForeach,
  IRNode,
  IROpaque,
  IRPath,
  IRScope,
  IRStyle,
  Item,
  OptionEntry,
  Placement,
  PointExpr,
  Route,
  Segment,
} from "../ir";
import { DIRECTIONS } from "../ir";
import { defineColor, parseColor, type RGB } from "./color";
import { parse, parseCoordValue, parseOptionEntries } from "./parser";
import type {
  CoordSyntax,
  CoordValue,
  Diagnostic,
  ForeachStatement,
  NodeSpecSyntax,
  OptionEntrySyntax,
  OptionsSyntax,
  PathItem,
  PathStatement,
  Picture,
  Range,
  Statement,
  SyntaxTree,
} from "./syntax";
import { evalExpr, parseLength, stripBraces, toPt as toPtLen, type Length } from "./units";

export interface LowerResult {
  tree: SyntaxTree;
  diagram: Diagram;
}

export function parseAndLower(source: string, pictureIndex = 0): LowerResult {
  const tree = parse(source);
  return { tree, diagram: lower(tree, pictureIndex) };
}

interface Ctx {
  inherited: Inherited[];
  scope?: Id;
  /** Set while lowering \foreach-generated text. */
  generated?: { reason: string; stmt: Range; prefix: string };
  /** Source the ranges in the current statements refer to. */
  text: string;
}

const MAX_FOREACH_ITEMS = 2000;

class Lowerer {
  readonly items: Item[] = [];
  readonly styles: IRStyle[] = [];
  readonly scopes: IRScope[] = [];
  readonly foreachs: IRForeach[] = [];
  readonly names = new Map<string, Id>();
  readonly ids = new Set<Id>();
  readonly diagnostics: Diagnostic[];
  readonly globalOptions: OptionEntry[] = [];
  readonly colors: Record<string, RGB> = {};
  order = 0;
  expanded = 0;
  readonly source: string;

  constructor(readonly tree: SyntaxTree) {
    this.source = tree.source;
    this.diagnostics = [...tree.diagnostics];
  }

  /* ── ids & names ─────────────────────────────────────────────────────── */

  uniqueId(base: string): Id {
    let id = base;
    let k = 2;
    while (this.ids.has(id)) id = `${base}#${k++}`;
    this.ids.add(id);
    return id;
  }

  resolveName(name: string, at: Range): Id | undefined {
    const id = this.names.get(name);
    if (!id) this.diagnostics.push({ ...at, severity: "warning", message: `No node named '${name}' is defined before this point` });
    return id;
  }

  ref(name: string, anchor: string | undefined, at: Range): AnchorRef | null {
    const id = this.resolveName(name, at);
    return id ? { node: id, anchor } : null;
  }

  /* ── options ─────────────────────────────────────────────────────────── */

  opts(o?: OptionsSyntax): OptionEntry[] {
    if (!o) return [];
    return o.entries.map((e) => ({ key: e.key, value: e.value, src: e }));
  }

  styleNames(): Set<string> {
    return new Set(this.styles.map((s) => s.name));
  }

  styleRefs(entries: OptionEntry[]): string[] {
    const names = this.styleNames();
    return entries.filter((e) => e.value === undefined && names.has(e.key)).map((e) => e.key);
  }

  /** Registers `name/.style={...}` entries; returns the non-style entries. */
  collectStyles(o: OptionsSyntax | undefined, where: IRStyle["src"]["where"], stmt: Range, text: string): OptionEntry[] {
    if (!o) return [];
    const rest: OptionEntry[] = [];
    for (const e of o.entries) {
      const m = /^(.+?)\s*\/\.(style|append style|style \d+ args|style n args|default)$/.exec(e.key);
      if (m && e.valueRange) {
        if (m[2] === "default") continue;
        const inner = innerOfBraced(text, e.valueRange);
        const parsedInner = parseOptionEntries(text, inner.from - 1, inner.to + 1);
        const name = m[1].trim();
        const style: IRStyle = {
          name,
          options: parsedInner.entries.map((x) => ({ key: x.key, value: x.value, src: this.ctxSrc(x) })),
          mode: m[2] === "append style" ? "append" : "style",
          hasArgs: /#\d/.test(e.value ?? ""),
          src: { entry: this.ctxSrc(e), stmt, inner, where },
        };
        // A redefinition replaces the earlier style (last definition wins, as in TeX).
        const idx = this.styles.findIndex((s) => s.name === name);
        if (idx >= 0 && style.mode === "style") this.styles[idx] = style;
        else if (idx >= 0) this.styles[idx] = { ...this.styles[idx], options: [...this.styles[idx].options, ...style.options] };
        else this.styles.push(style);
      } else rest.push({ key: e.key, value: e.value, src: this.ctxSrc(e) });
    }
    return rest;
  }

  // While expanding foreach text, syntax ranges refer to the expanded text, not
  // the document. We drop them so no op can ever patch the wrong characters.
  ctxSrc<T>(x: T): T | undefined {
    return this.currentCtx?.generated ? undefined : x;
  }
  currentCtx?: Ctx;

  /* ── points ──────────────────────────────────────────────────────────── */

  point(co: CoordSyntax, ctx: Ctx): PointExpr {
    const src = ctx.generated ? undefined : co;
    let p = this.coordValue(co.value, co, ctx);
    if (co.options) {
      let dx: Length = { value: 0, unit: "pt" };
      let dy: Length = { value: 0, unit: "pt" };
      for (const e of co.options.entries) {
        if (e.key === "xshift" && e.value) dx = parseLength(e.value) ?? dx;
        if (e.key === "yshift" && e.value) dy = parseLength(e.value) ?? dy;
      }
      p = { kind: "shift", base: p, dx: withPtDefault(dx), dy: withPtDefault(dy), src };
    }
    if (co.rel) p = { kind: "rel", rel: co.rel, delta: p, src };
    return p;
  }

  coordValue(v: CoordValue, co: CoordSyntax | undefined, ctx: Ctx): PointExpr {
    const src = ctx.generated ? undefined : co;
    switch (v.kind) {
      case "xy": {
        const x = parseLength(v.x);
        const y = parseLength(v.y);
        if (!x || !y) return { kind: "unknown", text: `${v.x},${v.y}`, src };
        return { kind: "xy", x, y, src };
      }
      case "polar": {
        const a = evalExpr(stripBraces(v.angle));
        const r = parseLength(v.radius);
        if (!a || !r) return { kind: "unknown", text: `${v.angle}:${v.radius}`, src };
        return { kind: "polar", angle: a.value, radius: r, src };
      }
      case "node": {
        const r = this.ref(v.name, v.anchor, co ?? { from: 0, to: 0 });
        return r ? { kind: "node", ref: r, src } : { kind: "unknown", text: v.name, src };
      }
      case "perp": {
        const a = this.nameAnchor(v.a, co);
        const b = this.nameAnchor(v.b, co);
        return a && b ? { kind: "perp", a, b, op: v.op, src } : { kind: "unknown", text: `${v.a} ${v.op} ${v.b}`, src };
      }
      case "calc":
        return this.calc(ctx.text, v.exprRange, co, ctx);
      default:
        return { kind: "unknown", text: v.text, src };
    }
  }

  nameAnchor(t: string, co: CoordSyntax | undefined): AnchorRef | null {
    const v = parseCoordValue(t, 0, t.length);
    if (v.kind !== "node") return null;
    return this.ref(v.name, v.anchor, co ?? { from: 0, to: 0 });
  }

  /** `($(a)!0.5!(b)$)`, `($(a.east)+(1,0)$)`, `($0.5*(a)+0.5*(b)$)`. */
  calc(text: string, r: Range, co: CoordSyntax | undefined, ctx: Ctx): PointExpr {
    const src = ctx.generated ? undefined : co;
    const terms: { sign: 1 | -1; scale: number; p: PointExpr; sub?: { from: number; to: number; v: CoordValue } }[] = [];
    let i = r.from;
    const ws = () => {
      while (i < r.to && /\s/.test(text[i])) i++;
    };
    const readParen = (): { from: number; to: number } | null => {
      ws();
      if (text[i] !== "(") return null;
      let d = 0;
      for (let j = i; j < r.to; j++) {
        if (text[j] === "(") d++;
        else if (text[j] === ")" && --d === 0) {
          const res = { from: i + 1, to: j };
          i = j + 1;
          return res;
        }
      }
      return null;
    };
    while (i < r.to) {
      ws();
      if (i >= r.to) break;
      let sign: 1 | -1 = 1;
      if (text[i] === "+" || text[i] === "-") {
        sign = text[i] === "-" ? -1 : 1;
        i++;
        ws();
      }
      let scale = 1;
      const m = /^(-?\d*\.?\d+)\s*\*/.exec(text.slice(i, r.to));
      if (m) {
        scale = Number(m[1]);
        i += m[0].length;
      }
      const par = readParen();
      if (!par) return { kind: "unknown", text: text.slice(r.from, r.to), src };
      const v = parseCoordValue(text, par.from, par.to);
      let p = this.coordValue(v, undefined, { ...ctx, generated: ctx.generated ?? undefined });
      ws();
      if (text[i] === "!") {
        const m2 = /^!\s*([-\d.]+)\s*!/.exec(text.slice(i, r.to));
        if (!m2) return { kind: "unknown", text: text.slice(r.from, r.to), src };
        i += m2[0].length;
        const par2 = readParen();
        if (!par2) return { kind: "unknown", text: text.slice(r.from, r.to), src };
        const q = this.coordValue(parseCoordValue(text, par2.from, par2.to), undefined, ctx);
        p = { kind: "partway", a: p, b: q, t: Number(m2[1]) };
      }
      terms.push({ sign, scale, p, sub: { ...par, v } });
    }
    if (terms.length === 1 && terms[0].sign === 1 && terms[0].scale === 1) {
      const t = terms[0].p;
      return { ...t, src } as PointExpr;
    }
    // `(a.east) + (dx,dy)`: an anchored offset we can patch when dragging.
    if (
      terms.length === 2 &&
      terms[0].p.kind === "node" &&
      terms[0].sign === 1 &&
      terms[1].sign === 1 &&
      terms[0].scale === 1 &&
      terms[1].scale === 1 &&
      terms[1].p.kind === "xy" &&
      terms[1].sub?.v.kind === "xy"
    ) {
      const xy = terms[1].sub.v;
      return {
        kind: "offset",
        ref: terms[0].p.ref,
        dx: terms[1].p.x,
        dy: terms[1].p.y,
        src,
        dxRange: ctx.generated ? undefined : xy.xRange,
        dyRange: ctx.generated ? undefined : xy.yRange,
      };
    }
    // `(ring) + (30:2)` from "Arrange in circle": an offset in polar form.
    if (terms.length === 2 && terms[0].p.kind === "node" && terms[1].sign === 1 && terms[1].p.kind === "polar") {
      const pp = terms[1].p;
      const rcm = pp.radius.unit === "" ? pp.radius.value : toPtLen(pp.radius) / 28.45274;
      return {
        kind: "offset",
        ref: terms[0].p.ref,
        dx: { value: Number((Math.cos((pp.angle * Math.PI) / 180) * rcm).toFixed(4)), unit: "" },
        dy: { value: Number((Math.sin((pp.angle * Math.PI) / 180) * rcm).toFixed(4)), unit: "" },
        src,
      };
    }
    return { kind: "sum", terms: terms.map(({ sign, scale, p }) => ({ sign, scale, p })), src };
  }

  /* ── statements ──────────────────────────────────────────────────────── */

  lowerStatements(stmts: Statement[], ctx: Ctx) {
    for (const st of stmts) this.lowerStatement(st, ctx);
  }

  lowerStatement(st: Statement, ctx: Ctx) {
    this.currentCtx = ctx;
    const order = this.order++;
    const stmtRange: Range = ctx.generated ? ctx.generated.stmt : { from: st.from, to: st.to };
    switch (st.kind) {
      case "tikzset": {
        if (st.legacyName) {
          // \tikzstyle{name}=[...] → a style named `name`
          const name = st.legacyName.text;
          const style: IRStyle = {
            name,
            options: st.options.entries.map((x) => ({ key: x.key, value: x.value, src: this.ctxSrc(x) })),
            mode: "style",
            hasArgs: false,
            src: { stmt: stmtRange, inner: st.options.inner, where: "tikzstyle" },
          };
          const idx = this.styles.findIndex((s) => s.name === name);
          if (idx >= 0) this.styles[idx] = style;
          else this.styles.push(style);
        } else {
          const rest = this.collectStyles(st.options, "tikzset", stmtRange, ctx.text);
          this.globalOptions.push(...rest);
        }
        return;
      }
      case "scope": {
        const id = this.uniqueId(ctx.generated ? `${ctx.generated.prefix}scope@${st.from}` : `scope@${st.from}`);
        const own = this.collectStyles(st.options, "scope", stmtRange, ctx.text);
        this.scopes.push({ type: "scope", id, options: own, parent: ctx.scope, src: { stmt: stmtRange, bodyEnd: st.bodyEnd, order, form: st.form } });
        this.lowerStatements(st.body, { ...ctx, scope: id, inherited: [...ctx.inherited, { level: "scope", options: own }] });
        return;
      }
      case "foreach":
        return this.lowerForeach(st, ctx);
      case "opaque": {
        this.opaque(st, st.reason, ctx, order);
        return;
      }
      case "path":
        return this.lowerPath(st, ctx, order);
    }
  }

  opaque(st: Range, reason: string, ctx: Ctx, order: number) {
    const range = ctx.generated ? ctx.generated.stmt : st;
    if (ctx.generated) return; // inside a loop: the loop itself is reported once
    const o: IROpaque = {
      type: "opaque",
      id: this.uniqueId(`opaque@${st.from}`),
      sourceText: ctx.text.slice(st.from, st.to),
      reason,
      scope: ctx.scope,
      src: { stmt: range, order },
    };
    this.collectColorDefs(o.sourceText);
    this.items.push(o);
  }

  collectColorDefs(text: string) {
    for (const m of text.matchAll(/\\definecolor\s*\{([^}]+)\}\s*\{([^}]+)\}\s*\{([^}]+)\}/g)) {
      const c = defineColor(m[2].trim(), m[3]);
      if (c) this.colors[m[1].trim()] = c;
    }
    for (const m of text.matchAll(/\\colorlet\s*\{([^}]+)\}\s*\{([^}]+)\}/g)) {
      const c = parseColor(m[2], this.colors);
      if (c) this.colors[m[1].trim()] = c;
    }
  }

  lowerForeach(st: ForeachStatement, ctx: Ctx) {
    const id = this.uniqueId(ctx.generated ? `${ctx.generated.prefix}foreach@${st.from}` : `foreach@${st.from}`);
    const values = expandForeachList(st.list.text, st.vars.length);
    const fe: IRForeach = { type: "foreach", id, vars: st.vars, values, generated: [], src: { stmt: ctx.generated ? ctx.generated.stmt : { from: st.from, to: st.to }, order: this.order } };
    if (!ctx.generated) this.foreachs.push(fe);
    const bodyText = ctx.text.slice(st.bodyRange.from, st.bodyRange.to);
    const before = this.items.length;
    values.forEach((vals, iter) => {
      if (this.expanded > MAX_FOREACH_ITEMS) return;
      const subst: Record<string, string> = {};
      st.vars.forEach((v, k) => (subst[v] = vals[k] ?? vals[vals.length - 1] ?? ""));
      if (st.count) subst[st.count.name] = String(st.count.from + iter);
      const text = resolveConditionals(substituteVars(bodyText, subst));
      const sub = parse(text);
      const pic = sub.pictures[0];
      this.lowerStatements(pic.body, {
        ...ctx,
        text,
        generated: {
          reason: "Generated by \\foreach: edit the loop in the code pane",
          stmt: ctx.generated ? ctx.generated.stmt : { from: st.from, to: st.to },
          prefix: `${ctx.generated?.prefix ?? ""}fe${st.from}.${iter}:`,
        },
      });
      this.expanded += pic.body.length;
    });
    if (this.expanded > MAX_FOREACH_ITEMS) {
      this.diagnostics.push({ from: st.from, to: st.to, severity: "warning", message: "\\foreach expands to too many items; preview truncated" });
    }
    fe.generated = this.items.slice(before).map((i) => i.id);
  }

  /* ── paths ───────────────────────────────────────────────────────────── */

  lowerPath(st: PathStatement, ctx: Ctx, order: number) {
    const unknown = st.items.find((i) => i.kind === "unknown");
    if (unknown && unknown.kind === "unknown") {
      this.opaque(st, `'${unknown.text.slice(0, 24)}' isn't supported on paths yet`, ctx, order);
      return;
    }
    if (st.command === "clip") {
      this.opaque(st, "\\clip is kept as code", ctx, order);
      return;
    }
    const stmtRange: Range = ctx.generated ? ctx.generated.stmt : { from: st.from, to: st.to };
    const pathOpts = this.opts(st.options);
    const pathInh: Inherited[] = [...ctx.inherited, { level: "path", options: pathOpts }];

    // `\node ...;` / `\coordinate ...;`
    if (st.command === "node" || st.command === "coordinate") {
      const spec = st.items[0] as NodeSpecSyntax;
      const node = this.makeNode(spec, ctx, { stmt: stmtRange, order, standalone: st.items.length === 1, inherited: ctx.inherited, placement: null });
      if (st.items.length > 1) {
        // `\node (a) {A} edge (b);` — continue as a path starting at the node.
        const rest = st.items.slice(1);
        const start: PathItem = { kind: "coord", from: spec.from, to: spec.to, rel: "", inner: spec, value: { kind: "node", name: node.name ?? "", nameRange: spec } };
        this.lowerPathItems({ ...st, command: "path", items: node.name ? [start, ...rest] : rest }, ctx, order, pathOpts, pathInh, stmtRange);
      }
      return;
    }
    this.lowerPathItems(st, ctx, order, pathOpts, pathInh, stmtRange);
  }

  lowerPathItems(st: PathStatement, ctx: Ctx, order: number, pathOpts: OptionEntry[], pathInh: Inherited[], stmtRange: Range) {
    if (this.tryEdges(st, ctx, order, pathOpts, pathInh, stmtRange)) return;

    const id = this.uniqueId(ctx.generated ? `${ctx.generated.prefix}path@${st.from}` : `path@${st.from}`);
    const segments: Segment[] = [];
    const labelNodes: IRNode[] = [];
    let pending: PathItem | null = null;
    let current: PointExpr | null = null;
    let readonly: string | undefined = ctx.generated?.reason;
    const items = st.items;

    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      switch (it.kind) {
        case "coord": {
          const p = this.point(it, ctx);
          if (p.kind === "unknown" || p.kind === "sum" || p.kind === "partway") readonly ??= "Uses coordinates the editor can only display";
          if (!pending) segments.push({ kind: "move", to: p });
          else if (pending.kind === "op") segments.push({ kind: pending.op === "--" ? "line" : pending.op === "|-" ? "hv" : "vh", to: p });
          else if (pending.kind === "to") segments.push({ kind: "to", to: p, options: this.opts(pending.options), isEdge: pending.via === "edge" });
          else if (pending.kind === "controls") {
            segments.push({ kind: "curve", c1: this.point(pending.c1, ctx), c2: pending.c2 ? this.point(pending.c2, ctx) : this.point(pending.c1, ctx), to: p });
          } else if (pending.kind === "rectangle") segments.push({ kind: "rectangle", to: p });
          else if (pending.kind === "grid") segments.push({ kind: "grid", to: p, options: this.opts(pending.options) });
          pending = null;
          if (!(segments.at(-1)?.kind === "to" && (segments.at(-1) as { isEdge: boolean }).isEdge)) current = p;
          break;
        }
        case "op":
        case "to":
        case "controls":
        case "rectangle":
        case "grid":
          pending = it;
          break;
        case "cycle":
          if (pending?.kind === "op" || pending?.kind === "to") segments.push({ kind: "close" });
          pending = null;
          break;
        case "circle":
        case "ellipse": {
          const o = this.opts(it.options);
          const argText = it.arg ? ctx.text.slice(it.arg.from, it.arg.to) : undefined;
          if (it.kind === "circle") {
            const r = argText ? parseLength(argText) : lengthOpt(o, "radius");
            segments.push({ kind: "circle", radius: r ?? undefined, options: o });
          } else {
            let rx: Length | null = lengthOpt(o, "x radius");
            let ry: Length | null = lengthOpt(o, "y radius");
            if (argText) {
              const [a, b] = argText.split(/\s+and\s+/);
              rx = parseLength(a ?? "");
              ry = parseLength(b ?? a ?? "");
            }
            segments.push({ kind: "ellipse", rx: rx ?? undefined, ry: ry ?? undefined, options: o });
          }
          break;
        }
        case "arc": {
          const o = this.opts(it.options);
          let start = numOpt(o, "start angle");
          let end = numOpt(o, "end angle");
          let radius = lengthOpt(o, "radius");
          let radiusY: Length | null = null;
          if (it.arg) {
            const parts = ctx.text.slice(it.arg.from, it.arg.to).split(":");
            if (parts.length === 3) {
              start = evalExpr(parts[0])?.value ?? null;
              end = evalExpr(parts[1])?.value ?? null;
              const [rx, ry] = parts[2].split(/\s+and\s+/);
              radius = parseLength(rx);
              if (ry) radiusY = parseLength(ry);
            }
          }
          const delta = numOpt(o, "delta angle");
          if (start !== null && end === null && delta !== null) end = start + delta;
          if (start === null || end === null || !radius) {
            readonly ??= "Arc parameters the editor can't read";
            break;
          }
          segments.push({ kind: "arc", start, end, radius, radiusY: radiusY ?? undefined });
          break;
        }
        case "node": {
          // Node on a path: between an operator and its target → partway along;
          // otherwise at the current point.
          const nodeOpts = it.options.flatMap((o) => this.opts(o));
          const pos = posFromOptions(nodeOpts);
          let point: PointExpr | null = current;
          if (pending && current) {
            const next = items.slice(k + 1).find((x) => x.kind === "coord");
            if (next && next.kind === "coord") point = { kind: "partway", a: current, b: this.point(next, ctx), t: pos ?? 0.5 };
          }
          const n = this.makeNode(it, ctx, {
            stmt: stmtRange,
            order,
            standalone: false,
            inherited: pathInh,
            placement: { kind: "onPath", owner: id, pos: pos ?? 1, point: point ?? undefined },
          });
          labelNodes.push(n);
          break;
        }
        case "options":
          break;
      }
    }
    const path: IRPath = {
      type: "path",
      id,
      command: st.command,
      options: pathOpts,
      inherited: ctx.inherited,
      styleRefs: this.styleRefs(pathOpts),
      segments,
      readonly,
      scope: ctx.scope,
      src: { stmt: stmtRange, pathOptions: ctx.generated ? undefined : st.options, order },
    };
    // Path is drawn before the nodes on it (TikZ draws nodes on top).
    const firstLabelIdx = this.items.indexOf(labelNodes[0]);
    if (firstLabelIdx >= 0) this.items.splice(firstLabelIdx, 0, path);
    else this.items.push(path);
  }

  /** Returns true if the statement was lowered as node-to-node edges. */
  tryEdges(st: PathStatement, ctx: Ctx, order: number, pathOpts: OptionEntry[], pathInh: Inherited[], stmtRange: Range): boolean {
    if (st.command !== "draw" && st.command !== "path") return false;
    const items = st.items;
    if (items.length < 3 || items[0].kind !== "coord") return false;
    for (const it of items) {
      if (it.kind === "coord") {
        if (it.rel || it.options || it.value.kind !== "node" || !this.names.has(it.value.name)) return false;
      } else if (it.kind === "op") continue;
      else if (it.kind === "to") continue;
      else if (it.kind === "node") continue;
      else return false;
    }
    // Shape check: coord (connector node* coord | coord)*
    type Conn = { op: PathItem; labels: NodeSpecSyntax[]; from: CoordSyntax; to: CoordSyntax };
    const conns: Conn[] = [];
    let current = items[0] as CoordSyntax & { kind: "coord" };
    let lastOp: PathItem | null = null;
    let labels: NodeSpecSyntax[] = [];
    const trailing: { node: NodeSpecSyntax; after: number }[] = [];
    for (let k = 1; k < items.length; k++) {
      const it = items[k];
      if (it.kind === "op" || it.kind === "to") {
        if (lastOp) return false;
        lastOp = it;
        labels = [];
      } else if (it.kind === "node") {
        if (lastOp) labels.push(it);
        else trailing.push({ node: it, after: conns.length - 1 });
      } else if (it.kind === "coord") {
        if (lastOp) {
          conns.push({ op: lastOp, labels, from: current, to: it });
          if (!(lastOp.kind === "to" && lastOp.via === "edge")) current = it;
          lastOp = null;
        } else current = it;
      }
    }
    if (lastOp || conns.length === 0) return false;

    // Tips: `edge` connections are separate paths (own tips); the rest form one path.
    const pathConns = conns.map((c, i) => (c.op.kind === "to" && c.op.via === "edge" ? -1 : i)).filter((i) => i >= 0);
    conns.forEach((c, idx) => {
      const fv = c.from.value as Extract<CoordValue, { kind: "node" }>;
      const tv = c.to.value as Extract<CoordValue, { kind: "node" }>;
      const from = this.ref(fv.name, fv.anchor, c.from)!;
      const to = this.ref(tv.name, tv.anchor, c.to)!;
      const connOptions = c.op.kind === "to" ? this.opts(c.op.options) : [];
      const route = routeFrom(c.op, [...pathOpts, ...connOptions]);
      const id = this.uniqueId(ctx.generated ? `${ctx.generated.prefix}edge@${c.op.from}` : `edge@${c.op.from}`);
      const edge: IREdge = {
        type: "edge",
        id,
        from,
        to,
        route,
        via: c.op.kind === "op" ? c.op.op : (c.op as { via: "to" | "edge" }).via,
        tips: pathConns.includes(idx) && pathConns.length > 1 ? { start: idx === pathConns[0], end: idx === pathConns[pathConns.length - 1] } : undefined,
        command: st.command,
        options: pathOpts,
        connOptions,
        inherited: ctx.inherited,
        styleRefs: this.styleRefs([...pathOpts, ...connOptions]),
        readonly: ctx.generated?.reason,
        scope: ctx.scope,
        src: {
          stmt: stmtRange,
          fromCoord: ctx.generated ? undefined : c.from,
          toCoord: ctx.generated ? undefined : c.to,
          conn: ctx.generated ? stmtRange : { from: c.op.from, to: c.to.to },
          sole: conns.length === 1,
          pathOptions: ctx.generated ? undefined : st.options,
          order,
        },
      };
      this.items.push(edge);
      for (const l of c.labels) {
        const lo = l.options.flatMap((o) => this.opts(o));
        this.makeNode(l, ctx, {
          stmt: stmtRange,
          order,
          standalone: false,
          inherited: [...pathInh, { level: "path", options: connOptions }],
          placement: { kind: "onPath", owner: id, pos: posFromOptions(lo) ?? 0.5 },
        });
      }
      for (const t of trailing.filter((t) => t.after === idx)) {
        this.makeNode(t.node, ctx, { stmt: stmtRange, order, standalone: false, inherited: pathInh, placement: { kind: "onPath", owner: id, pos: 1 } });
      }
    });
    return true;
  }

  /* ── nodes ───────────────────────────────────────────────────────────── */

  makeNode(
    spec: NodeSpecSyntax,
    ctx: Ctx,
    o: { stmt: Range; order: number; standalone: boolean; inherited: Inherited[]; placement: Placement | null },
  ): IRNode {
    const options = spec.options.flatMap((x) => this.opts(x));
    const nameOpt = options.find((e) => e.key === "name" && e.value);
    const name = spec.name?.text || (nameOpt ? stripBraces(nameOpt.value!) : undefined);

    let placement: Placement | null = o.placement;
    let readonly = ctx.generated?.reason;
    const rel = this.relativePlacement(options);
    if (rel) placement = rel;
    else if (spec.at) {
      const p = this.point(spec.at, ctx);
      placement = { kind: "at", point: p };
      if (!["xy", "polar", "node", "offset"].includes(p.kind)) readonly ??= "Placed with an expression the editor can only display";
    } else if (!placement) placement = { kind: "at", point: null };
    if (placement.kind === "onPath") readonly ??= "Placed on a path: move the path's points instead";

    const base = name ?? (spec.isCoordinate ? "coord" : "node");
    const idBase = ctx.generated ? `${ctx.generated.prefix}${base}` : name ? name : `${base}@${spec.from}`;
    const id = this.uniqueId(idBase);
    if (name) this.names.set(name, id);

    const node: IRNode = {
      type: "node",
      id,
      name,
      text: spec.text?.value ?? "",
      isCoordinate: spec.isCoordinate,
      options,
      inherited: o.inherited,
      styleRefs: this.styleRefs(options),
      placement,
      readonly,
      scope: ctx.scope,
      src: {
        stmt: o.stmt,
        spec: ctx.generated ? o.stmt : { from: spec.from, to: spec.to },
        name: ctx.generated ? undefined : spec.name?.range,
        text: ctx.generated ? undefined : spec.text?.inner,
        optionLists: ctx.generated ? [] : spec.options,
        at: ctx.generated ? undefined : spec.at,
        order: o.order,
        standalone: o.standalone,
      },
    };
    this.items.push(node);
    return node;
  }

  relativePlacement(options: OptionEntry[]): Placement | null {
    for (let k = options.length - 1; k >= 0; k--) {
      const e = options[k];
      // Legacy `below of=a` (no positioning library): centre-to-centre at node distance.
      const legacy = /^(.+?) of$/.exec(e.key);
      if (legacy && DIRECTIONS.includes(legacy[1] as Direction) && e.value) {
        const t = stripBraces(e.value);
        const tv = parseCoordValue(t, 0, t.length);
        const id = tv.kind === "node" ? this.names.get(tv.name) : undefined;
        if (tv.kind === "node" && id) return { kind: "relative", direction: legacy[1] as Direction, of: { node: id, anchor: tv.anchor }, onGrid: true, legacy: true, entry: e.src };
        continue;
      }
      if (!DIRECTIONS.includes(e.key as Direction) || !e.value) continue;
      const m = /^(.*?)\s*\bof\s+(.+)$/s.exec(stripBraces(e.value));
      if (!m) continue;
      const distText = m[1].trim();
      const target = m[2].trim();
      const tv = parseCoordValue(target, 0, target.length);
      if (tv.kind !== "node") continue;
      const id = this.names.get(tv.name);
      if (!id) {
        this.diagnostics.push({ ...(e.src ?? { from: 0, to: 0 }), severity: "warning", message: `No node named '${tv.name}' is defined before this point` });
        continue;
      }
      let distance: Length[] | undefined;
      if (distText) {
        const parts = distText.split(/\s+and\s+/).map((p) => parseLength(p));
        if (parts.some((p) => !p)) continue;
        distance = parts as Length[];
      }
      const onGrid = options.some((x) => x.key === "on grid");
      return { kind: "relative", direction: e.key as Direction, distance, of: { node: id, anchor: tv.anchor }, onGrid, entry: e.src };
    }
    return null;
  }

  /* ── entry point ─────────────────────────────────────────────────────── */

  run(pictureIndex: number): Diagram {
    const pic: Picture = this.tree.pictures[Math.min(pictureIndex, this.tree.pictures.length - 1)];
    const ctx: Ctx = { inherited: [], text: this.source };
    this.currentCtx = ctx;
    this.collectColorDefs(this.source.slice(0, pic.from));

    // \tikzset / \tikzstyle *before* the picture (preamble or snippet header).
    if (pic.form === "env" && pic.from > 0) {
      const pre = parse(this.source.slice(0, pic.from));
      for (const st of pre.pictures[0]?.body ?? []) if (st.kind === "tikzset") this.lowerStatement(st, ctx);
    }
    const picOpts = this.collectStyles(pic.options, "picture", pic.options ?? pic, this.source);
    const inherited: Inherited[] = [
      { level: "global", options: this.globalOptions },
      { level: "picture", options: picOpts },
    ];
    this.lowerStatements(pic.body, { ...ctx, inherited });

    return {
      version: 1,
      pictureOptions: picOpts,
      globalOptions: this.globalOptions,
      styles: this.styles,
      scopes: this.scopes,
      foreachs: this.foreachs,
      items: this.items,
      names: this.names,
      declaredLibraries: this.tree.libraryLines.flatMap((l) => l.names),
      colors: this.colors,
      diagnostics: this.diagnostics,
      picture: { range: { from: pic.from, to: pic.to }, bodyStart: pic.bodyStart, bodyEnd: pic.bodyEnd, form: pic.form, options: pic.options },
    };
  }
}

export function lower(tree: SyntaxTree, pictureIndex = 0): Diagram {
  return new Lowerer(tree).run(pictureIndex);
}

/* ── helpers ─────────────────────────────────────────────────────────────── */

function withPtDefault(l: Length): Length {
  // xshift=1 means 1pt in TikZ (unlike coordinates, where 1 means 1cm).
  return l.unit === "" ? { value: l.value, unit: "pt" } : l;
}

function innerOfBraced(text: string, r: Range): Range {
  if (text[r.from] === "{" && text[r.to - 1] === "}") return { from: r.from + 1, to: r.to - 1 };
  return r;
}

function lengthOpt(o: OptionEntry[], key: string): Length | null {
  const e = [...o].reverse().find((x) => x.key === key && x.value);
  return e ? parseLength(e.value!) : null;
}

function numOpt(o: OptionEntry[], key: string): number | null {
  const e = [...o].reverse().find((x) => x.key === key && x.value);
  return e ? (evalExpr(stripBraces(e.value!))?.value ?? null) : null;
}

export function posFromOptions(o: OptionEntry[]): number | null {
  let pos: number | null = null;
  for (const e of o) {
    if (e.key === "midway") pos = 0.5;
    else if (e.key === "near start") pos = 0.25;
    else if (e.key === "near end") pos = 0.75;
    else if (e.key === "very near start") pos = 0.125;
    else if (e.key === "very near end") pos = 0.875;
    else if (e.key === "at start") pos = 0;
    else if (e.key === "at end") pos = 1;
    else if (e.key === "pos" && e.value) pos = Number(e.value);
  }
  return pos;
}

function routeFrom(op: PathItem, opts: OptionEntry[]): Route {
  if (op.kind === "op") return op.op === "|-" ? { kind: "hv" } : op.op === "-|" ? { kind: "vh" } : { kind: "straight" };
  let out: number | null = null;
  let inn: number | null = null;
  let looseness: number | undefined;
  for (const e of opts) {
    if (e.key === "bend left" || e.key === "bend right") {
      const angle = e.value ? Number(e.value) : 30;
      return { kind: "bend", side: e.key === "bend left" ? "left" : "right", angle: Number.isFinite(angle) ? angle : 30 };
    }
    if (e.key === "out" && e.value) out = Number(e.value);
    if (e.key === "in" && e.value) inn = Number(e.value);
    if (e.key === "looseness" && e.value) looseness = Number(e.value);
  }
  if (out !== null && inn !== null && Number.isFinite(out) && Number.isFinite(inn)) return { kind: "outIn", out, in: inn, looseness };
  return { kind: "straight" };
}

/** Expands `1,...,5`, `0,2,...,10`, `a/b, c/d` into value tuples. */
export function expandForeachList(text: string, nVars: number): string[][] {
  const raw = splitTop(text, ",").map((x) => x.trim()).filter((x) => x.length > 0);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "..." && out.length > 0 && i + 1 < raw.length) {
      const a = Number(out[out.length - 1]);
      const prev = out.length >= 2 ? Number(out[out.length - 2]) : NaN;
      const end = Number(raw[i + 1]);
      if (Number.isFinite(a) && Number.isFinite(end)) {
        const step = Number.isFinite(prev) && out.length >= 2 && i >= 2 ? a - prev : end >= a ? 1 : -1;
        if (step !== 0) {
          let v = a + step;
          let guard = 0;
          while ((step > 0 ? v < end - 1e-9 : v > end + 1e-9) && guard++ < 1000) {
            out.push(String(Number(v.toFixed(6))));
            v += step;
          }
        }
        // `a,...,a`: the end value equals the start, which is already in the list.
        if (Number(raw[i + 1]) === Number(out[out.length - 1])) i++;
        continue;
      }
    }
    out.push(raw[i]);
  }
  return out.map((v) => (nVars > 1 ? splitTop(stripBraces(v), "/").map((x) => stripBraces(x.trim())) : [stripBraces(v)]));
}

function splitTop(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Replaces `\x` (not followed by a letter) with its value. */
export function substituteVars(text: string, vars: Record<string, string>): string {
  return text.replace(/\\([A-Za-z]+)(?![A-Za-z])/g, (m, name: string) => (name in vars ? vars[name] : m));
}

/**
 * Evaluates `\ifnum a<op>b … \else … \fi` and `\ifodd n … \fi` once loop variables have been
 * substituted, keeping only the branch TeX would take. Nested conditionals are resolved
 * innermost first. A condition that isn't plain integers is left untouched.
 */
export function resolveConditionals(text: string): string {
  for (let guard = 0; guard < 1000; guard++) {
    const re = /\\(ifnum|ifodd|else|fi)(?![A-Za-z])/g;
    const open: Array<{ kind: string; at: number; condEnd: number; elseAt: number; elseEnd: number }> = [];
    let replaced = false;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const kind = m[1];
      if (kind === "ifnum" || kind === "ifodd") {
        open.push({ kind, at: m.index, condEnd: m.index + m[0].length, elseAt: -1, elseEnd: -1 });
      } else if (kind === "else") {
        const top = open[open.length - 1];
        if (top && top.elseAt < 0) {
          top.elseAt = m.index;
          top.elseEnd = m.index + m[0].length;
        }
      } else {
        const top = open.pop();
        if (!top) continue;
        const rest = text.slice(top.condEnd);
        const cond =
          top.kind === "ifnum" ? /^\s*([+-]?\d+)\s*([<=>])\s*([+-]?\d+)/.exec(rest) : /^\s*([+-]?\d+)/.exec(rest);
        if (!cond) return text;
        const a = Number(cond[1]);
        const truth =
          top.kind === "ifodd" ? Math.abs(a) % 2 === 1 : cond[2] === "=" ? a === Number(cond[3]) : cond[2] === "<" ? a < Number(cond[3]) : a > Number(cond[3]);
        const bodyFrom = top.condEnd + cond[0].length;
        const thenEnd = top.elseAt >= 0 ? top.elseAt : m.index;
        const branch = truth ? text.slice(bodyFrom, thenEnd) : top.elseAt >= 0 ? text.slice(top.elseEnd, m.index) : "";
        text = text.slice(0, top.at) + branch + text.slice(m.index + m[0].length);
        replaced = true;
        break;
      }
    }
    if (!replaced) return text;
  }
  return text;
}

export type { OptionEntrySyntax };
