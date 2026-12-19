/**
 * Layout: IR → Scene. Resolves symbolic placements into absolute geometry in
 * pt using TikZ/PGF semantics (positioning library, anchors, inner/outer sep,
 * edge clipping at node borders, bend/out/in curves, arrow tip shortening).
 *
 * Pure and deterministic; text size comes from an injected TextMeasurer so
 * this module never touches the DOM (and runs in tests / workers).
 */
import type { AnchorRef, Diagram, Direction, Id, IREdge, IRNode, IRPath, IRStyle, PointExpr, Route } from "../ir";
import { parseCoordValue } from "../tikz/parser";
import { evalExpr, parseLength, stripBraces, toPt, type Length } from "../tikz/units";
import { add, anchorPoint, arcCmds, borderAtAngle, borderToward, ellipseCmds, lerp, morphPath, pointAlong, polar, sub } from "./geometry";
import type { PathCmd, Pt, Scene, SceneItem, SceneNode, ScenePath, SceneTip, ShapeKind, TextMeasurer } from "./scene";
import { applyOptions, defaultStyle, expand, inheritedFor, parseNested, type RenderStyle, type StyleEnv, type TipSpec } from "./style";

/** Affine transform [a b c d e f]: p ↦ (a·x + c·y + e, b·x + d·y + f), plus unit vectors. */
export interface Transform {
  m: [number, number, number, number, number, number];
  xUnit: number;
  yUnit: number;
}

const IDENTITY: Transform = { m: [1, 0, 0, 1, 0, 0], xUnit: 28.45274, yUnit: 28.45274 };
const CM = 28.45274;
const DIAG = 0.707107; // positioning: a single distance on a diagonal is split by √2

function apply(t: Transform, p: Pt): Pt {
  const [a, b, c, d, e, f] = t.m;
  return { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
}
function applyLinear(t: Transform, p: Pt): Pt {
  const [a, b, c, d] = t.m;
  return { x: a * p.x + c * p.y, y: b * p.x + d * p.y };
}
function compose(t: Transform, m: [number, number, number, number, number, number]): Transform {
  const [a, b, c, d, e, f] = t.m;
  const [A, B, C, D, E, F] = m;
  return { ...t, m: [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f] };
}

export function lengthPt(l: Length, unitless = CM): number {
  return l.unit === "" ? l.value * unitless : toPt(l);
}

export const OPPOSITE_ANCHOR: Record<string, string> = {
  right: "west",
  left: "east",
  above: "south",
  below: "north",
  "above right": "south west",
  "above left": "south east",
  "below right": "north west",
  "below left": "north east",
};
export const SIDE_ANCHOR: Record<string, string> = {
  right: "east",
  left: "west",
  above: "north",
  below: "south",
  "above right": "north east",
  "above left": "north west",
  "below right": "south east",
  "below left": "south west",
};
export const DIR_VECTOR: Record<Direction, [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  above: [0, 1],
  below: [0, -1],
  "above right": [1, 1],
  "above left": [-1, 1],
  "below right": [1, -1],
  "below left": [-1, -1],
};

export interface LayoutResult extends Scene {
  pictureStyle: RenderStyle;
  /** Coordinate transform per scope id ('' = picture level), for inverse mapping in ops. */
  transforms: Map<string, Transform>;
}

export function invert(t: Transform, p: Pt): Pt {
  const [a, b, c, d, e, f] = t.m;
  const det = a * d - b * c || 1;
  const x = p.x - e;
  const y = p.y - f;
  return { x: (d * x - c * y) / det, y: (-b * x + a * y) / det };
}

export function applyTransform(t: Transform, p: Pt): Pt {
  return apply(t, p);
}

export function layout(d: Diagram, measurer: TextMeasurer): LayoutResult {
  return new Layouter(d, measurer).run();
}

class Layouter {
  readonly env: StyleEnv;
  readonly items: SceneItem[] = [];
  readonly nodes = new Map<Id, SceneNode>();
  readonly paths = new Map<Id, ScenePath[]>();
  readonly scopeTransforms = new Map<Id, Transform>();
  readonly bbox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  pictureStyle: RenderStyle = defaultStyle();
  pictureTransform: Transform = IDENTITY;

  constructor(
    readonly d: Diagram,
    readonly measurer: TextMeasurer,
  ) {
    this.env = { styles: new Map<string, IRStyle>(d.styles.map((s) => [s.name, s])), colors: d.colors };
  }

  run(): LayoutResult {
    const d = this.d;
    // Picture-level settings (node distance, >=, x/y units, shift/scale).
    const ps = defaultStyle();
    applyOptions(ps, expand(d.globalOptions, this.env), this.env, false);
    applyOptions(ps, expand(d.pictureOptions, this.env), this.env, false);
    this.pictureStyle = ps;
    this.pictureTransform = this.transformFrom(IDENTITY, d.pictureOptions);
    for (const sc of d.scopes) {
      const parent = sc.parent ? this.scopeTransforms.get(sc.parent) : this.pictureTransform;
      this.scopeTransforms.set(sc.id, this.transformFrom(parent ?? this.pictureTransform, sc.options));
    }
    for (const it of d.items) {
      try {
        if (it.type === "node") this.layoutNode(it);
        else if (it.type === "edge") this.layoutEdge(it);
        else if (it.type === "path") this.layoutPath(it);
      } catch {
        // Layout must never take the editor down; a broken item just isn't drawn.
      }
    }
    if (!Number.isFinite(this.bbox.minX)) Object.assign(this.bbox, { minX: -CM, minY: -CM, maxX: CM, maxY: CM });
    const nd = ps.nodeDistance ?? [CM, CM];
    const transforms = new Map<string, Transform>(this.scopeTransforms);
    transforms.set("", this.pictureTransform);
    return { items: this.items, nodes: this.nodes, paths: this.paths, bbox: this.bbox, nodeDistance: nd, pictureStyle: ps, transforms };
  }

  transformFrom(base: Transform, opts: { key: string; value?: string }[]): Transform {
    let t = base;
    for (const o of expand(opts, this.env)) {
      const v = o.value;
      if (!v) continue;
      if (o.key === "shift") {
        const inner = stripBraces(v);
        const cv = parseCoordValue(inner, inner.indexOf("(") + 1, inner.lastIndexOf(")"));
        if (cv.kind === "xy") {
          const x = parseLength(cv.x);
          const y = parseLength(cv.y);
          if (x && y) t = compose(t, [1, 0, 0, 1, lengthPt(x, t.xUnit), lengthPt(y, t.yUnit)]);
        }
      } else if (o.key === "xshift") {
        const l = parseLength(v);
        if (l) t = compose(t, [1, 0, 0, 1, lengthPt(l, 1), 0]);
      } else if (o.key === "yshift") {
        const l = parseLength(v);
        if (l) t = compose(t, [1, 0, 0, 1, 0, lengthPt(l, 1)]);
      } else if (o.key === "scale") {
        const k = Number(v);
        if (Number.isFinite(k)) t = compose(t, [k, 0, 0, k, 0, 0]);
      } else if (o.key === "xscale" || o.key === "yscale") {
        const k = Number(v);
        if (Number.isFinite(k)) t = compose(t, o.key === "xscale" ? [k, 0, 0, 1, 0, 0] : [1, 0, 0, k, 0, 0]);
      } else if (o.key === "rotate") {
        const a = ((evalExpr(stripBraces(v))?.value ?? 0) * Math.PI) / 180;
        t = compose(t, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
      } else if (o.key === "x") {
        const l = parseLength(v);
        if (l) t = { ...t, xUnit: lengthPt(l) };
      } else if (o.key === "y") {
        const l = parseLength(v);
        if (l) t = { ...t, yUnit: lengthPt(l) };
      }
    }
    return t;
  }

  transformOf(scope?: Id): Transform {
    return (scope && this.scopeTransforms.get(scope)) || this.pictureTransform;
  }

  grow(p: Pt, rx = 0, ry = 0) {
    this.bbox.minX = Math.min(this.bbox.minX, p.x - rx);
    this.bbox.maxX = Math.max(this.bbox.maxX, p.x + rx);
    this.bbox.minY = Math.min(this.bbox.minY, p.y - ry);
    this.bbox.maxY = Math.max(this.bbox.maxY, p.y + ry);
  }

  /* ── points ──────────────────────────────────────────────────────────── */

  refPoint(r: AnchorRef): Pt {
    const n = this.nodes.get(r.node);
    if (!n) return { x: 0, y: 0 };
    return anchorPoint(n, r.anchor);
  }

  resolve(p: PointExpr | null | undefined, t: Transform, st: { current: Pt; relBase: Pt }): Pt {
    if (!p) return apply(t, { x: 0, y: 0 });
    switch (p.kind) {
      case "xy":
        return apply(t, { x: lengthPt(p.x, t.xUnit), y: lengthPt(p.y, t.yUnit) });
      case "polar": {
        const r = lengthPt(p.radius, t.xUnit);
        return apply(t, polar(p.angle, r));
      }
      case "node":
        return this.refPoint(p.ref);
      case "offset":
        return add(this.refPoint(p.ref), applyLinear(t, { x: lengthPt(p.dx, t.xUnit), y: lengthPt(p.dy, t.yUnit) }));
      case "partway":
        return lerp(this.resolve(p.a, t, st), this.resolve(p.b, t, st), p.t);
      case "sum": {
        let acc = { x: 0, y: 0 };
        for (const term of p.terms) {
          const q = this.resolve(term.p, t, st);
          acc = add(acc, { x: q.x * term.sign * term.scale, y: q.y * term.sign * term.scale });
        }
        return acc;
      }
      case "perp": {
        const a = this.refPoint(p.a);
        const b = this.refPoint(p.b);
        return p.op === "|-" ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
      }
      case "rel": {
        const delta = this.resolveDelta(p.delta, t);
        return add(st.relBase, delta);
      }
      case "shift":
        return add(this.resolve(p.base, t, st), { x: lengthPt(p.dx, 1), y: lengthPt(p.dy, 1) });
      default:
        return st.current;
    }
  }

  resolveDelta(p: PointExpr, t: Transform): Pt {
    if (p.kind === "xy") return applyLinear(t, { x: lengthPt(p.x, t.xUnit), y: lengthPt(p.y, t.yUnit) });
    if (p.kind === "polar") return applyLinear(t, polar(p.angle, lengthPt(p.radius, t.xUnit)));
    return { x: 0, y: 0 };
  }

  /* ── nodes ───────────────────────────────────────────────────────────── */

  nodeStyle(n: IRNode): RenderStyle {
    const st = defaultStyle();
    st.defaultTip = this.pictureStyle.defaultTip;
    for (const h of inheritedFor("node", n.inherited, this.env)) {
      // Scopes' `draw`/`fill` don't switch nodes to drawn; `nodes={...}` from a path does.
      applyOptions(st, h.opts, this.env, false);
    }
    const nodesFromPath = n.inherited
      .filter((h) => h.level === "path")
      .flatMap((h) => h.options.filter((o) => o.key === "nodes").flatMap((o) => parseNested(o.value ?? "")));
    const every = this.env.styles.get("every node");
    if (every) applyOptions(st, expand(every.options, this.env), this.env, true);
    if (nodesFromPath.length) applyOptions(st, expand(nodesFromPath, this.env), this.env, true);
    // Scope/picture-level `every node/.style` in inherited options:
    for (const h of n.inherited) {
      for (const o of h.options) if (o.key === "every node/.style" && o.value) applyOptions(st, expand(parseNested(o.value), this.env), this.env, true);
    }
    // Labels are per node: drop any inherited ones before applying own options.
    st.labels = [];
    st.placeDir = undefined;
    st.anchor = undefined;
    st.shiftX = st.shiftY = 0;
    applyOptions(st, expand(n.options, this.env), this.env, true);
    return st;
  }

  measureNode(st: RenderStyle, text: string, isCoordinate: boolean, explicitShape?: string) {
    const shapeName = isCoordinate ? "coordinate" : (explicitShape ?? st.shape ?? "rectangle");
    const shape: ShapeKind = shapeName === "circle" || shapeName === "ellipse" || shapeName === "diamond" || shapeName === "coordinate" || shapeName === "trapezium" ? shapeName : "rectangle";
    if (shape === "coordinate") return { shape, hw: 0, hh: 0, box: { width: 0, height: 0, depth: 0 } };
    const box = text.trim()
      ? this.measurer.measure(text, { fontSize: st.fontSize, bold: st.bold, italic: st.italic, family: st.family, textWidth: st.textWidth })
      : { width: 0, height: 0, depth: 0 };
    const width = st.textWidth !== undefined ? Math.max(st.textWidth, 0) : box.width;
    const ix = st.innerXSep ?? 0.3333 * st.fontSize;
    const iy = st.innerYSep ?? 0.3333 * st.fontSize;
    const w = width / 2 + ix;
    const h = (box.height + box.depth) / 2 + iy;
    let hw = w;
    let hh = h;
    if (shape === "rectangle") {
      hw = Math.max(w, st.minWidth / 2);
      hh = Math.max(h, st.minHeight / 2);
    } else if (shape === "circle") {
      const r = Math.max(Math.hypot(w, h), st.minWidth / 2, st.minHeight / 2);
      hw = hh = r;
    } else if (shape === "ellipse") {
      hw = Math.max(w * Math.SQRT2, st.minWidth / 2);
      hh = Math.max(h * Math.SQRT2, st.minHeight / 2);
    } else if (shape === "diamond") {
      const r = w + h;
      hw = Math.max(r, st.minWidth / 2);
      hh = Math.max(r, st.minHeight / 2);
    } else if (shape === "trapezium") {
      // Sides slant out from the text box by height / tan(angle): at the bottom
      // for angles under 90°, at the top over 90°. To reach a minimum height or
      // width TikZ scales the whole shape, keeping its angles (its default).
      const run = (deg: number) => (2 * h) / Math.tan((deg * Math.PI) / 180);
      const left0 = run(st.trapeziumLeft ?? 60);
      const right0 = run(st.trapeziumRight ?? 60);
      const widest0 = 2 * w + Math.max(Math.max(left0, 0) + Math.max(right0, 0), Math.max(-left0, 0) + Math.max(-right0, 0));
      const s = Math.max(1, h > 0 ? st.minHeight / (2 * h) : 1, widest0 > 0 ? st.minWidth / widest0 : 1);
      hh = h * s;
      const body = w * s;
      const left = left0 * s;
      const right = right0 * s;
      // East/west anchors sit halfway along the slanted sides.
      hw = body + (Math.abs(left) + Math.abs(right)) / 4;
      return { shape, hw, hh, box: { ...box, width }, trapezium: { w: body, left, right } };
    }
    return { shape, hw, hh, box: { ...box, width } };
  }

  layoutNode(n: IRNode) {
    const st = this.nodeStyle(n);
    const t = this.transformOf(n.scope);
    const m = this.measureNode(st, n.text, n.isCoordinate);
    const outerSep = st.outerSep ?? (st.draw ? 0.5 * st.lineWidth : 0.2);
    const sn: SceneNode = {
      kind: "node",
      id: n.id,
      ownerId: n.id,
      center: { x: 0, y: 0 },
      shape: m.shape,
      hw: m.hw,
      hh: m.hh,
      ...("trapezium" in m && m.trapezium ? { trapezium: m.trapezium } : {}),
      outerSep: m.shape === "coordinate" ? 0 : outerSep,
      rotate: st.rotate,
      style: st,
      text: n.text,
      textBox: m.box,
      isLabel: false,
      readonly: n.readonly,
    };

    let anchorName = st.anchor ?? (st.placeDir ? OPPOSITE_ANCHOR[st.placeDir] : "center");
    let at: Pt;
    const pl = n.placement;
    if (pl.kind === "relative") {
      const r = this.relativeAnchor(pl, st);
      at = r.at;
      // `below=of a.south west, anchor=north west` (alignment ops) overrides the side anchor.
      anchorName = n.options.some((o) => o.key === "anchor") && st.anchor ? st.anchor : r.anchor;
    } else if (pl.kind === "onPath") {
      const owner = this.paths.get(pl.owner)?.[0];
      if (pl.point) at = this.resolve(pl.point, t, { current: { x: 0, y: 0 }, relBase: { x: 0, y: 0 } });
      else at = owner ? (pointAlong(owner.cmds, pl.pos) ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
      // Edge-label nodes use the *unshortened* geometry; good enough for labels.
    } else {
      at = this.resolve(pl.point, t, { current: apply(t, { x: 0, y: 0 }), relBase: apply(t, { x: 0, y: 0 }) });
    }
    at = add(at, { x: st.shiftX, y: st.shiftY });
    const off = anchorPoint({ ...sn, center: { x: 0, y: 0 } }, anchorName);
    sn.center = sub(at, off);
    this.nodes.set(n.id, sn);
    this.items.push(sn);
    this.grow(sn.center, sn.hw + sn.outerSep, sn.hh + sn.outerSep);

    st.labels.forEach((spec, k) => this.layoutLabel(n, sn, spec, k));
  }

  /** Implements the positioning library for `right=1.5cm of a` etc. */
  relativeAnchor(pl: Extract<IRNode["placement"], { kind: "relative" }>, st: RenderStyle): { at: Pt; anchor: string } {
    const target = this.nodes.get(pl.of.node);
    const onGrid = pl.onGrid || st.onGrid;
    const nd = st.nodeDistance ?? this.pictureStyle.nodeDistance ?? [CM, CM];
    const [vx, vy] = DIR_VECTOR[pl.direction];
    const diagonal = vx !== 0 && vy !== 0;
    let dv: number;
    let dh: number;
    if (pl.legacy) {
      // old `below of=`: node distance (first value), √2-split on diagonals
      const d = st.nodeDistance?.[0] ?? this.pictureStyle.nodeDistance?.[0] ?? CM;
      dv = dh = diagonal ? d * DIAG : d;
    } else if (pl.distance && pl.distance.length) {
      const a = lengthPt(pl.distance[0]);
      const b = pl.distance[1] ? lengthPt(pl.distance[1]) : undefined;
      if (b !== undefined) [dv, dh] = [a, b];
      else if (diagonal) dv = dh = a * DIAG;
      else dv = dh = a;
    } else if (diagonal && nd[0] === nd[1]) dv = dh = nd[0] * DIAG;
    else [dv, dh] = nd;
    const shift = { x: vx * dh, y: vy * dv };
    if (!target) return { at: shift, anchor: "center" };
    const refAnchor = pl.of.anchor ?? (onGrid ? "center" : SIDE_ANCHOR[pl.direction]);
    const ref = anchorPoint(target, refAnchor);
    return { at: add(ref, shift), anchor: onGrid ? "center" : OPPOSITE_ANCHOR[pl.direction] };
  }

  layoutLabel(n: IRNode, parent: SceneNode, spec: string, k: number) {
    let s = stripBraces(spec);
    let opts: { key: string; value?: string }[] = [];
    if (s.startsWith("[")) {
      const close = s.indexOf("]");
      opts = parseNested(s.slice(1, close));
      s = s.slice(close + 1);
    }
    let pos = "above";
    const colon = topColon(s);
    if (colon >= 0) {
      pos = s.slice(0, colon).trim();
      s = s.slice(colon + 1);
    }
    const text = stripBraces(s);
    const st = defaultStyle();
    applyOptions(st, expand(opts, this.env), this.env, true);
    const m = this.measureNode(st, text, false);
    const sn: SceneNode = {
      kind: "node",
      id: `${n.id}#label${k}`,
      ownerId: n.id,
      center: { x: 0, y: 0 },
      shape: m.shape,
      hw: m.hw,
      hh: m.hh,
      // Labels are ordinary nodes: their outer sep separates them from the parent's border.
      outerSep: st.outerSep ?? (st.draw ? 0.5 * st.lineWidth : 0.2),
      rotate: 0,
      style: st,
      text,
      textBox: m.box,
      isLabel: true,
      readonly: "Labels move with their node",
    };
    const words: Record<string, number> = { right: 0, "above right": 45, above: 90, "above left": 135, left: 180, "below left": 225, below: 270, "below right": 315, north: 90, south: 270, east: 0, west: 180, "north east": 45, "north west": 135, "south east": 315, "south west": 225 };
    const angle = pos in words ? words[pos] : Number(pos);
    const ang = Number.isFinite(angle) ? angle : 90;
    const parentAnchor = pos in words && !/^-?\d/.test(pos) ? (SIDE_ANCHOR[pos] ?? pos) : String(ang);
    const at = anchorPoint(parent, parentAnchor);
    const opp = (ang + 180) % 360;
    const off = borderAtAngle({ ...sn, center: { x: 0, y: 0 } }, opp);
    sn.center = sub(at, off);
    this.items.push(sn);
    this.nodes.set(sn.id, sn);
    this.grow(sn.center, sn.hw, sn.hh);
  }

  /* ── edges ───────────────────────────────────────────────────────────── */

  pathStyle(inherited: IREdge["inherited"], own: { key: string; value?: string }[], command: string, extra: { key: string; value?: string }[] = [], isEdgeOp = false): RenderStyle {
    const st = defaultStyle();
    st.defaultTip = this.pictureStyle.defaultTip;
    for (const h of inheritedFor("path", inherited, this.env)) applyOptions(st, h.opts, this.env, false);
    const every = this.env.styles.get("every path");
    if (every) applyOptions(st, expand(every.options, this.env), this.env, true);
    applyOptions(st, expand(own, this.env), this.env, true);
    if (command === "draw" || command === "filldraw" || command === "shadedraw" || isEdgeOp) st.draw = true;
    if (command === "fill" || command === "filldraw") st.fillOn = true;
    if (command === "shade" || command === "shadedraw") {
      st.fillOn = true;
      st.fill = "#bfbfbf";
    }
    if (extra.length) applyOptions(st, expand(extra, this.env), this.env, true);
    return st;
  }

  layoutEdge(e: IREdge) {
    const a = this.nodes.get(e.from.node);
    const b = this.nodes.get(e.to.node);
    if (!a || !b) return;
    const isEdgeOp = e.via === "edge";
    const st = this.pathStyle(e.inherited, e.options, e.command, e.connOptions, isEdgeOp);
    const cmds = edgeGeometry(a, b, e.from.anchor, e.to.anchor, e.route);
    if (e.tips) {
      if (!e.tips.start) st.startTip = undefined;
      if (!e.tips.end) st.endTip = undefined;
    }
    this.emitPath(e.id, e.id, cmds, st, e.readonly);
  }

  emitPath(id: Id, ownerId: Id, cmds: PathCmd[], st: RenderStyle, readonly?: string, suffix = "") {
    if (st.decorate && st.decoration) cmds = morphPath(cmds, st.decoration.kind, st.decoration.amplitude, st.decoration.segment);
    const tips: SceneTip[] = [];
    if (st.endTip && st.endTip.kind !== "none") {
      const r = shortenEnd(cmds, st.endTip, st.lineWidth);
      if (r) tips.push(r);
    }
    if (st.startTip && st.startTip.kind !== "none") {
      const r = shortenStart(cmds, st.startTip, st.lineWidth);
      if (r) tips.push(r);
    }
    const sp: ScenePath = { kind: "path", id: id + suffix, ownerId, cmds, style: st, tips, readonly };
    const list = this.paths.get(ownerId) ?? [];
    list.push(sp);
    this.paths.set(ownerId, list);
    this.items.push(sp);
    for (const c of cmds) {
      if (c.op !== "Z") this.grow(c.p);
      if (c.op === "C") {
        this.grow(c.c1);
        this.grow(c.c2);
      }
    }
  }

  /* ── free paths ──────────────────────────────────────────────────────── */

  layoutPath(p: IRPath) {
    const t = this.transformOf(p.scope);
    const st = this.pathStyle(p.inherited, p.options, p.command);
    const cmds: PathCmd[] = [];
    const origin = apply(t, { x: 0, y: 0 });
    const state = { current: origin, relBase: origin };
    let subStart = origin;
    // Assigned inside closures, so TS needs the explicit widening.
    let prevNode = null as { node: SceneNode; anchor?: string } | null;
    const edgeOps: { cmds: PathCmd[]; options: { key: string; value?: string }[] }[] = [];

    const nodeOf = (pe: PointExpr): { node: SceneNode; anchor?: string } | null => {
      if (pe.kind !== "node") return null;
      const n = this.nodes.get(pe.ref.node);
      return n ? { node: n, anchor: pe.ref.anchor } : null;
    };
    // A line ending/starting at a node without an explicit anchor is clipped at its border.
    const endPoint = (pe: PointExpr, from: Pt): Pt => {
      const nn = nodeOf(pe);
      if (nn && !nn.anchor) return borderToward(nn.node, from);
      return this.resolve(pe, t, state);
    };
    const fixStart = (toward: Pt) => {
      if (!prevNode || prevNode.anchor) return;
      const last = cmds[cmds.length - 1];
      if (last && last.op === "M") last.p = borderToward(prevNode.node, toward);
    };
    const target = (pe: PointExpr): Pt => {
      const nn = nodeOf(pe);
      return nn ? anchorPoint(nn.node, nn.anchor) : this.resolve(pe, t, state);
    };
    const advance = (pe: PointExpr, p: Pt) => {
      state.current = p;
      if (!(pe.kind === "rel" && pe.rel === "+")) state.relBase = p;
      prevNode = nodeOf(pe);
    };

    for (const seg of p.segments) {
      switch (seg.kind) {
        case "move": {
          const nn = nodeOf(seg.to);
          const pt = nn ? anchorPoint(nn.node, nn.anchor) : this.resolve(seg.to, t, state);
          cmds.push({ op: "M", p: pt });
          subStart = pt;
          advance(seg.to, pt);
          break;
        }
        case "line": {
          const tgt = target(seg.to);
          fixStart(tgt);
          const from = cmds.length ? lastPoint(cmds) : state.current;
          const end = endPoint(seg.to, prevNode && !prevNode.anchor ? prevNode.node.center : from);
          cmds.push({ op: "L", p: end });
          advance(seg.to, nodeOf(seg.to) ? tgt : end);
          break;
        }
        case "hv":
        case "vh": {
          const tgt = target(seg.to);
          const cur = state.current;
          const corner = seg.kind === "hv" ? { x: cur.x, y: tgt.y } : { x: tgt.x, y: cur.y };
          fixStart(corner);
          cmds.push({ op: "L", p: corner });
          cmds.push({ op: "L", p: endPoint(seg.to, corner) });
          advance(seg.to, tgt);
          break;
        }
        case "curve": {
          const c1 = this.resolve(seg.c1, t, state);
          const c2 = this.resolve(seg.c2, t, state);
          const tgt = target(seg.to);
          fixStart(c1);
          cmds.push({ op: "C", c1, c2, p: endPoint(seg.to, c2) });
          advance(seg.to, tgt);
          break;
        }
        case "to": {
          const tgt = target(seg.to);
          const route = routeFromOptions([...p.options, ...seg.options]);
          const startPt = state.current;
          let sub: PathCmd[];
          const fromNode = prevNode;
          const toNode = nodeOf(seg.to);
          if (fromNode && toNode) sub = edgeGeometry(fromNode.node, toNode.node, fromNode.anchor, toNode.anchor, route);
          else sub = curveBetween(startPt, tgt, route);
          if (seg.isEdge) {
            edgeOps.push({ cmds: sub, options: seg.options });
          } else {
            if (cmds.length && cmds[cmds.length - 1].op === "M" && sub[0].op === "M") cmds[cmds.length - 1] = sub[0];
            cmds.push(...sub.slice(1));
            advance(seg.to, tgt);
          }
          break;
        }
        case "rectangle": {
          const a = state.current;
          const b = target(seg.to);
          cmds.push({ op: "M", p: a }, { op: "L", p: { x: b.x, y: a.y } }, { op: "L", p: b }, { op: "L", p: { x: a.x, y: b.y } }, { op: "Z" });
          advance(seg.to, b);
          break;
        }
        case "grid": {
          const a = state.current;
          const b = target(seg.to);
          const stepOpt = seg.options.find((o) => o.key === "step")?.value;
          const step = stepOpt ? lengthPt(parseLength(stepOpt) ?? { value: 1, unit: "cm" }, t.xUnit) : CM;
          const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
          const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
          if (step > 0.5) {
            for (let x = Math.ceil(x0 / step) * step; x <= x1 + 1e-6; x += step) cmds.push({ op: "M", p: { x, y: y0 } }, { op: "L", p: { x, y: y1 } });
            for (let y = Math.ceil(y0 / step) * step; y <= y1 + 1e-6; y += step) cmds.push({ op: "M", p: { x: x0, y } }, { op: "L", p: { x: x1, y } });
          }
          advance(seg.to, b);
          break;
        }
        case "circle": {
          const r = seg.radius ? lengthPt(seg.radius, t.xUnit) : 0;
          cmds.push(...ellipseCmds(state.current, r, r));
          break;
        }
        case "ellipse": {
          const rx = seg.rx ? lengthPt(seg.rx, t.xUnit) : 0;
          const ry = seg.ry ? lengthPt(seg.ry, t.yUnit) : rx;
          cmds.push(...ellipseCmds(state.current, rx, ry));
          break;
        }
        case "arc": {
          const rx = lengthPt(seg.radius, t.xUnit);
          const ry = seg.radiusY ? lengthPt(seg.radiusY, t.yUnit) : rx;
          if (!cmds.length) cmds.push({ op: "M", p: state.current });
          const r = arcCmds(state.current, seg.start, seg.end, rx, ry);
          cmds.push(...r.cmds);
          state.current = state.relBase = r.end;
          prevNode = null;
          break;
        }
        case "close":
          cmds.push({ op: "Z" });
          state.current = subStart;
          break;
      }
    }
    if (cmds.length > 1 || cmds.some((c) => c.op !== "M")) this.emitPath(p.id, p.id, cmds, st, p.readonly);
    else this.paths.set(p.id, [{ kind: "path", id: p.id, ownerId: p.id, cmds, style: st, tips: [], readonly: p.readonly }]);
    edgeOps.forEach((eo, k) => {
      const est = this.pathStyle(p.inherited, p.options, p.command, eo.options, true);
      this.emitPath(p.id, p.id, eo.cmds, est, p.readonly, `#e${k}`);
    });
  }
}

function topColon(s: string): number {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{" || s[i] === "$") d += s[i] === "$" ? (d % 2 ? -1 : 1) : 1;
    else if (s[i] === "}") d--;
    else if (s[i] === ":" && d === 0) return i;
  }
  return -1;
}

function lastPoint(cmds: PathCmd[]): Pt {
  for (let i = cmds.length - 1; i >= 0; i--) {
    const c = cmds[i];
    if (c.op !== "Z") return c.p;
  }
  return { x: 0, y: 0 };
}

export function routeFromOptions(opts: { key: string; value?: string }[]): Route {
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
  if (out !== null && inn !== null) return { kind: "outIn", out, in: inn, looseness };
  return { kind: "straight" };
}

/** Geometry for a node-to-node connection (sticky edges). */
export function edgeGeometry(a: SceneNode, b: SceneNode, aAnchor: string | undefined, bAnchor: string | undefined, route: Route): PathCmd[] {
  const ca = aAnchor ? anchorPoint(a, aAnchor) : a.center;
  const cb = bAnchor ? anchorPoint(b, bAnchor) : b.center;
  switch (route.kind) {
    case "hv":
    case "vh": {
      const corner = route.kind === "hv" ? { x: ca.x, y: cb.y } : { x: cb.x, y: ca.y };
      const s = aAnchor ? ca : borderToward(a, corner);
      const e = bAnchor ? cb : borderToward(b, corner);
      return [
        { op: "M", p: s },
        { op: "L", p: corner },
        { op: "L", p: e },
      ];
    }
    case "bend":
    case "outIn": {
      const theta = (Math.atan2(cb.y - ca.y, cb.x - ca.x) * 180) / Math.PI;
      let out: number;
      let inn: number;
      let looseness = 1;
      if (route.kind === "bend") {
        out = route.side === "left" ? theta + route.angle : theta - route.angle;
        inn = route.side === "left" ? theta + 180 - route.angle : theta + 180 + route.angle;
      } else {
        out = route.out;
        inn = route.in;
        looseness = route.looseness ?? 1;
      }
      const s = aAnchor ? ca : borderAtAngle(a, out);
      const e = bAnchor ? cb : borderAtAngle(b, inn);
      const L = 0.3915 * Math.hypot(e.x - s.x, e.y - s.y) * looseness;
      return [
        { op: "M", p: s },
        { op: "C", c1: add(s, polar(out, L)), c2: add(e, polar(inn, L)), p: e },
      ];
    }
    default: {
      const s = aAnchor ? ca : borderToward(a, cb);
      const e = bAnchor ? cb : borderToward(b, ca);
      return [
        { op: "M", p: s },
        { op: "L", p: e },
      ];
    }
  }
}

function curveBetween(s: Pt, e: Pt, route: Route): PathCmd[] {
  if (route.kind === "bend" || route.kind === "outIn") {
    const theta = (Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI;
    const out = route.kind === "bend" ? (route.side === "left" ? theta + route.angle : theta - route.angle) : route.out;
    const inn = route.kind === "bend" ? (route.side === "left" ? theta + 180 - route.angle : theta + 180 + route.angle) : route.in;
    const L = 0.3915 * Math.hypot(e.x - s.x, e.y - s.y) * (route.kind === "outIn" ? (route.looseness ?? 1) : 1);
    return [
      { op: "M", p: s },
      { op: "C", c1: add(s, polar(out, L)), c2: add(e, polar(inn, L)), p: e },
    ];
  }
  return [
    { op: "M", p: s },
    { op: "L", p: e },
  ];
}

/* ── arrow tips ───────────────────────────────────────────────────────────── */

export function tipDims(spec: TipSpec, lw: number): { length: number; width: number; shorten: number } {
  const k = spec.scale ?? 1;
  let length: number;
  let width: number;
  let shorten: number;
  switch (spec.kind) {
    case "stealth":
      length = 3 + 4.5 * lw;
      width = 0.75 * length;
      shorten = length * 0.7;
      break;
    case "latex":
      length = 3 + 4.5 * lw;
      width = 0.75 * length;
      shorten = length * 0.9;
      break;
    case "triangle":
    {
      // arrows.meta: Triangle = Stealth[inset=0pt, angle=60:2.7pt +3.6]; `angle=θ:r`
      // puts the back corners at polar (θ/2, r): length = r·cos 30°, width = r.
      const r = 2.7 + 3.6 * lw;
      length = r * Math.cos(Math.PI / 6);
      width = r;
    }
      shorten = length * 0.95;
      break;
    case "bar":
      length = 0;
      width = 2 + 4.5 * lw;
      shorten = 0;
      break;
    case "circle":
      length = 2.39 + 3.19 * lw;
      width = length;
      shorten = length;
      break;
    default:
      // `>`, `to`, `To`: PGF's Computer Modern Rightarrow — length 1.6pt + 2.2lw,
      // width' 2.096774; the line stops lw short of the tip end.
      length = 1.6 + 2.2 * lw;
      width = 2.096774 * length;
      shorten = lw;
  }
  if (spec.length !== undefined) {
    const r = spec.length / (length || 1);
    length = spec.length;
    if (spec.width === undefined) width *= r;
    shorten = spec.kind === "to" || spec.kind === "cmto" ? shorten : length * (shorten / ((length / r) || 1)) * 1;
  }
  if (spec.width !== undefined) width = spec.width;
  length *= k;
  width *= k;
  shorten *= k;
  // Filled meta tips: exact PGF geometry decides where the line stops.
  const g = metaTipGeometry(spec.kind, length, width, lw);
  if (g) shorten = g.shorten;
  return { length, width, shorten };
}

export interface MetaTipGeometry {
  /** Outline in tip-local coordinates: x = 0 at the path's end, pointing +x. */
  kind: "polygon" | "latex";
  points: Pt[];
  /** Latex only: inner length A and half width B of the curve (origin at `back`). */
  A?: number;
  B?: number;
  back?: number;
  /** Stroke width PGF uses for the outline (capped by the tip size). */
  lineWidth: number;
  /** Distance from the path's end back to where the line stops. */
  shorten: number;
}

/**
 * Exact arrows.meta geometry for Stealth / Triangle / Latex (ported from the
 * setup code in pgflibraryarrows.meta.code.tex, miter joins, not harpoon or
 * reversed). PGF draws a filled+stroked outline whose *stroked* extent is
 * exactly length × width; the front and back miters are subtracted here.
 * Verified against dvisvgm output in tests/visual.
 */
export function metaTipGeometry(kind: TipSpec["kind"], L: number, W: number, lw0: number): MetaTipGeometry | null {
  const deg = Math.PI / 180;
  if (kind === "stealth" || kind === "triangle") {
    const inset = kind === "stealth" ? 0.325 * L : 0;
    const lw = Math.min(lw0, 0.25 * (L - inset)); // cap at 1/4 of inset→tip
    const q = L / W;
    const xc = 0.5 * lw * Math.sqrt(4 * q * q + 1); // front miter
    // back miter: half the angle between the side and the inset edge at the back corner
    const a1 = Math.atan2(L, W / 2) / deg;
    const a0 = Math.atan2(inset, W / 2) / deg;
    const half = (a1 - a0) / 2;
    const yc = (0.5 * lw) / Math.tan(half * deg);
    const ang = (a0 + half) * deg;
    let ya = Math.sin(ang) * yc; // back miter
    const yb = Math.cos(ang) * yc; // top miter
    if (inset === 0) ya = 0.5 * lw;
    const ycIn = 0.5 * lw * Math.sqrt(4 * (inset / W) ** 2 + 1); // inset miter
    const A = L - xc - ya;
    const B = W / 2 - yb;
    // PGF origin is the back of the tip; its tip end is at x = L.
    const P = (x: number, y: number): Pt => ({ x: x - L, y });
    const lineEnd = inset + ycIn - 0.25 * lw;
    return {
      kind: "polygon",
      points: inset === 0 ? [P(A + ya, 0), P(ya, B), P(ya, -B)] : [P(A + ya, 0), P(ya, B), P(inset + ycIn, 0), P(ya, -B)],
      lineWidth: lw,
      shorten: L - lineEnd,
    };
  }
  if (kind === "latex") {
    const lw = Math.min(lw0, 0.2 * L);
    const q = L / W;
    const xc = lw * Math.sqrt(9 * q * q + 1);
    const A = L - 0.5 * xc - 0.5 * lw;
    const nx = 0.3 * L;
    const ny = 0.2333333 * W;
    const n = Math.hypot(nx, ny) || 1;
    const B = 0.5 * W - 0.5 * lw * ((ny / n + 1) / (nx / n));
    const tipEnd = L - 0.5 * lw; // from the back
    return { kind: "latex", points: [], A, B, back: -tipEnd, lineWidth: lw, shorten: tipEnd };
  }
  return null;
}

function shortenEnd(cmds: PathCmd[], spec: TipSpec, lw: number): SceneTip | null {
  for (let i = cmds.length - 1; i >= 1; i--) {
    const c = cmds[i];
    if (c.op === "Z" || c.op === "M") return null;
    const end = c.p;
    const prev = c.op === "C" ? c.c2 : lastPointBefore(cmds, i);
    if (!prev) return null;
    const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
    const { shorten } = tipDims(spec, lw);
    const segLen = Math.hypot(end.x - prev.x, end.y - prev.y);
    const s = Math.min(shorten, segLen * 0.9);
    const np = { x: end.x - Math.cos(ang) * s, y: end.y - Math.sin(ang) * s };
    if (c.op === "C") cmds[i] = { ...c, c2: add(c.c2, sub(np, end)), p: np };
    else cmds[i] = { ...c, p: np };
    return { at: end, angle: ang, spec, lineWidth: lw };
  }
  return null;
}

function shortenStart(cmds: PathCmd[], spec: TipSpec, lw: number): SceneTip | null {
  const m = cmds[0];
  const n = cmds[1];
  if (!m || m.op !== "M" || !n || n.op === "Z" || n.op === "M") return null;
  const start = m.p;
  const next = n.op === "C" ? n.c1 : n.p;
  const ang = Math.atan2(start.y - next.y, start.x - next.x);
  const { shorten } = tipDims(spec, lw);
  const segLen = Math.hypot(next.x - start.x, next.y - start.y);
  const s = Math.min(shorten, segLen * 0.9);
  const np = { x: start.x - Math.cos(ang) * s, y: start.y - Math.sin(ang) * s };
  cmds[0] = { op: "M", p: np };
  if (n.op === "C") cmds[1] = { ...n, c1: add(n.c1, sub(np, start)) };
  return { at: start, angle: ang, spec, lineWidth: lw };
}

function lastPointBefore(cmds: PathCmd[], i: number): Pt | null {
  for (let k = i - 1; k >= 0; k--) {
    const c = cmds[k];
    if (c.op !== "Z") return c.p;
  }
  return null;
}
