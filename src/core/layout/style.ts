/**
 * Option lists → concrete render style, following TikZ's rules for the subset
 * we support. Styles are expanded recursively; unknown keys are ignored here
 * (lowering already reported them).
 */
import type { Inherited, IRStyle, OptionEntry } from "../ir";
import { colorToCss, isColorName, type RGB } from "../tikz/color";
import { evalExpr, parseLength, stripBraces, toPt } from "../tikz/units";

export type TipKind = "stealth" | "latex" | "to" | "cmto" | "triangle" | "bar" | "circle" | "none";

export interface TipSpec {
  kind: TipKind;
  open?: boolean;
  /** Explicit length/width in pt (otherwise derived from line width). */
  length?: number;
  width?: number;
  scale?: number;
}

export interface RenderStyle {
  draw: boolean;
  fillOn: boolean;
  stroke: string;
  fill: string;
  textColor: string;
  lineWidth: number;
  dash?: number[];
  opacity: number;
  fillOpacity: number;
  drawOpacity: number;
  roundedCorners: number;
  /** `trapezium left/right angle`, degrees (TikZ default 60). */
  trapeziumLeft?: number;
  trapeziumRight?: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  family: "serif" | "sans" | "mono";
  startTip?: TipSpec;
  endTip?: TipSpec;
  // node geometry options
  shape?: string;
  innerXSep?: number;
  innerYSep?: number;
  outerSep?: number;
  minWidth: number;
  minHeight: number;
  textWidth?: number;
  align?: "left" | "center" | "right";
  anchor?: string;
  shiftX: number;
  shiftY: number;
  rotate: number;
  /** `above`/`below left=…` without `of`: anchor + optional shift. */
  placeDir?: string;
  nodeDistance?: [number, number];
  onGrid: boolean;
  labels: string[];
  double: boolean;
  /** `decorate` + `decoration={snake|zigzag, amplitude=…, segment length=…}` (lengths in pt). */
  decorate?: boolean;
  decoration?: { kind: string; amplitude: number; segment: number };
  /** `>=Stealth` — what `>` in arrow specs means. */
  defaultTip?: TipSpec;
  transform: { shiftX: number; shiftY: number; scale: number; xUnit: number; yUnit: number; rotate: number };
  nodesOptions: OptionEntry[];
}

export const LINE_WIDTHS: Record<string, number> = {
  "ultra thin": 0.1,
  "very thin": 0.2,
  thin: 0.4,
  semithick: 0.6,
  thick: 0.8,
  "very thick": 1.2,
  "ultra thick": 1.6,
};

const FONT_SIZES: Record<string, number> = {
  tiny: 5,
  scriptsize: 7,
  footnotesize: 8,
  small: 9,
  normalsize: 10,
  large: 12,
  Large: 14.4,
  LARGE: 17.28,
  huge: 20.74,
  Huge: 24.88,
};

const SHAPES = new Set(["rectangle", "circle", "ellipse", "diamond", "coordinate", "trapezium", "regular polygon", "rounded rectangle"]);

export const TIP_NAMES: Record<string, TipKind> = {
  Stealth: "stealth",
  stealth: "stealth",
  "stealth'": "stealth",
  Latex: "latex",
  latex: "latex",
  "latex'": "latex",
  To: "cmto", // arrows.meta To = Computer Modern Rightarrow; lowercase `to` is the legacy tip
  to: "to",
  ">": "to",
  "<": "to",
  Triangle: "triangle",
  triangle: "triangle",
  "triangle 45": "triangle",
  "open triangle 45": "triangle",
  Bar: "bar",
  "|": "bar",
  Circle: "circle",
  o: "circle",
  "*": "circle",
};

export function defaultStyle(): RenderStyle {
  return {
    draw: false,
    fillOn: false,
    stroke: "#000000",
    fill: "#000000",
    textColor: "#000000",
    lineWidth: 0.4,
    opacity: 1,
    fillOpacity: 1,
    drawOpacity: 1,
    roundedCorners: 0,
    fontSize: 10,
    bold: false,
    italic: false,
    family: "serif",
    minWidth: 0,
    minHeight: 0,
    shiftX: 0,
    shiftY: 0,
    rotate: 0,
    onGrid: false,
    labels: [],
    double: false,
    transform: { shiftX: 0, shiftY: 0, scale: 1, xUnit: 28.45274, yUnit: 28.45274, rotate: 0 },
    nodesOptions: [],
  };
}

export interface StyleEnv {
  styles: Map<string, IRStyle>;
  colors: Record<string, RGB>;
}

/** Recursively expands style references into a flat option list. */
export function expand(opts: OptionEntry[], env: StyleEnv, depth = 0, seen = new Set<string>()): OptionEntry[] {
  if (depth > 12) return opts;
  const out: OptionEntry[] = [];
  for (const o of opts) {
    const st = o.value === undefined ? env.styles.get(o.key) : undefined;
    if (st && !seen.has(st.name)) {
      const next = new Set(seen);
      next.add(st.name);
      out.push(...expand(st.options, env, depth + 1, next));
    } else if (o.key === "style" && o.value) {
      // legacy `style=name`
      const name = stripBraces(o.value);
      const s2 = env.styles.get(name);
      if (s2) out.push(...expand(s2.options, env, depth + 1, seen));
    } else out.push(o);
  }
  return out;
}

/** Splits `-{Stealth[length=3mm]}` / `<->` / `|-latex` into start/end tips. */
export function parseArrowSpec(key: string, defaultTip?: TipSpec): { start?: TipSpec; end?: TipSpec } | null {
  if (!key.includes("-")) return null;
  // find the top-level '-' that separates start and end
  let depth = 0;
  let sep = -1;
  for (let i = 0; i < key.length; i++) {
    const c = key[i];
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    else if (c === "-" && depth === 0) {
      sep = i;
      // prefer a '-' that is followed by a tip or end
      break;
    }
  }
  if (sep < 0) return null;
  const a = key.slice(0, sep).trim();
  const b = key.slice(sep + 1).trim();
  const start = a ? (parseTip(a, defaultTip) ?? undefined) : undefined;
  const end = b ? (parseTip(b, defaultTip) ?? undefined) : undefined;
  if ((a && !start) || (b && !end)) return null;
  return { start, end };
}

function parseTip(t: string, defaultTip?: TipSpec): TipSpec | null {
  let s = stripBraces(t);
  if (s === ">" || s === "<") return defaultTip ? { ...defaultTip } : { kind: "to" };
  // `Stealth[length=3mm, open]` (possibly doubled like `>>`)
  const m = /^([A-Za-z' ]+?|[|o*])\s*(?:\[(.*)\])?$/.exec(s);
  if (!m) {
    if (/^[>]+$/.test(s)) return defaultTip ? { ...defaultTip } : { kind: "to" };
    return null;
  }
  s = m[1].trim();
  const kind = TIP_NAMES[s];
  if (!kind) return null;
  const tip: TipSpec = { kind, open: s.startsWith("open") || s === "o" };
  if (m[2]) {
    for (const part of m[2].split(",")) {
      const [k, v] = part.split("=").map((x) => x.trim());
      if (k === "open") tip.open = true;
      else if (k === "length" && v) {
        const l = parseLength(v.split(/\s+/)[0]);
        if (l) tip.length = toPt(l.unit === "" ? { value: l.value, unit: "pt" } : l);
      } else if (k === "width" && v) {
        const l = parseLength(v.split(/\s+/)[0]);
        if (l) tip.width = toPt(l.unit === "" ? { value: l.value, unit: "pt" } : l);
      } else if (k === "scale" && v) tip.scale = Number(v);
    }
  }
  return tip;
}

function lenPt(v: string | undefined, unitless: "pt" | "cm" = "pt"): number | null {
  if (!v) return null;
  const l = parseLength(v);
  if (!l) return null;
  if (l.unit === "") return unitless === "pt" ? l.value : l.value * 28.45274;
  return toPt(l);
}

export const DIR_WORDS = new Set(["above", "below", "left", "right", "above left", "above right", "below left", "below right"]);

/**
 * Applies options (already style-expanded) onto a style.
 * `enable` = whether `draw`/`fill` keys switch drawing on (false for options
 * inherited from scopes, where they only set colours — TikZ resets path
 * actions at the start of every path).
 */
export function applyOptions(st: RenderStyle, opts: OptionEntry[], env: StyleEnv, enable: boolean): RenderStyle {
  const color = (v: string) => colorToCss(stripBraces(v), env.colors);
  for (const o of opts) {
    const k = o.key;
    const v = o.value;
    if (v === undefined) {
      if (k === "draw") st.draw = enable || st.draw;
      else if (k === "fill") st.fillOn = enable || st.fillOn;
      else if (k in LINE_WIDTHS) st.lineWidth = LINE_WIDTHS[k];
      else if (k === "dashed") st.dash = [3, 3];
      else if (k === "densely dashed") st.dash = [3, 2];
      else if (k === "loosely dashed") st.dash = [3, 6];
      else if (k === "dotted") st.dash = [st.lineWidth, 2];
      else if (k === "densely dotted") st.dash = [st.lineWidth, 1];
      else if (k === "loosely dotted") st.dash = [st.lineWidth, 4];
      else if (k === "dash dot") st.dash = [3, 2, st.lineWidth, 2];
      else if (k === "solid") st.dash = undefined;
      else if (k === "rounded corners") st.roundedCorners = 4;
      else if (k === "sharp corners") st.roundedCorners = 0;
      else if (SHAPES.has(k)) st.shape = k;
      else if (k === "on grid") st.onGrid = true;
      else if (k === "double") st.double = true;
      else if (k === "decorate") st.decorate = true;
      else if (DIR_WORDS.has(k)) st.placeDir = k;
      else if (k === "midway" || k === "sloped" || k === "auto" || k === "swap" || k === "near start" || k === "near end") {
        /* placement handled by lowering */
      } else if (isColorKey(k, env)) {
        // A bare colour may be an expression too: `\fill[gray!40]`, `\draw[red!50!black]`.
        const c = color(k);
        if (c) st.stroke = st.fill = st.textColor = c;
      } else {
        const arrows = parseArrowSpec(k, st.defaultTip);
        if (arrows) {
          st.startTip = arrows.start;
          st.endTip = arrows.end;
        }
      }
      continue;
    }
    switch (k) {
      case "decoration": {
        // `decoration=snake` or `decoration={zigzag, amplitude=1mm, segment length=4mm}`
        const parts = stripBraces(v).split(",").map((x) => x.trim());
        const dec = { ...(st.decoration ?? { kind: "", amplitude: 2.5, segment: 10 }) };
        for (const part of parts) {
          const [pk, pv] = part.split("=").map((x) => x.trim());
          if (pv === undefined) dec.kind = pk;
          else if (pk === "amplitude") dec.amplitude = lenPt(pv) ?? dec.amplitude;
          else if (pk === "segment length") dec.segment = lenPt(pv) ?? dec.segment;
        }
        st.decoration = dec;
        break;
      }
      case "draw": {
        if (v === "none") st.draw = false;
        else {
          const c = color(v);
          if (c) st.stroke = c;
          st.draw = enable || st.draw;
        }
        break;
      }
      case "fill": {
        if (v === "none") st.fillOn = false;
        else {
          const c = color(v);
          if (c) st.fill = c;
          st.fillOn = enable || st.fillOn;
        }
        break;
      }
      case "color": {
        const c = color(v);
        if (c) st.stroke = st.textColor = st.fill = c;
        break;
      }
      case "text": {
        const c = color(v);
        if (c) st.textColor = c;
        break;
      }
      case "line width": {
        const l = lenPt(v);
        if (l !== null) st.lineWidth = l;
        break;
      }
      case "opacity":
        st.opacity = Number(v) || 0;
        break;
      case "fill opacity":
        st.fillOpacity = Number(v) || 0;
        break;
      case "draw opacity":
        st.drawOpacity = Number(v) || 0;
        break;
      case "rounded corners":
        st.roundedCorners = lenPt(v) ?? 4;
        break;
      case "font":
      case "node font": {
        for (const m of v.matchAll(/\\([A-Za-z]+)/g)) {
          const n = m[1];
          if (n in FONT_SIZES) st.fontSize = FONT_SIZES[n];
          else if (n === "bfseries" || n === "bf") st.bold = true;
          else if (n === "itshape" || n === "it") st.italic = true;
          else if (n === "sffamily" || n === "sf") st.family = "sans";
          else if (n === "ttfamily" || n === "tt") st.family = "mono";
        }
        break;
      }
      case "shape":
        st.shape = v;
        break;
      case "inner sep": {
        const l = lenPt(v);
        if (l !== null) st.innerXSep = st.innerYSep = l;
        break;
      }
      case "inner xsep":
        st.innerXSep = lenPt(v) ?? st.innerXSep;
        break;
      case "inner ysep":
        st.innerYSep = lenPt(v) ?? st.innerYSep;
        break;
      case "outer sep":
        st.outerSep = lenPt(v) ?? st.outerSep;
        break;
      case "minimum width":
        st.minWidth = lenPt(v) ?? st.minWidth;
        break;
      case "trapezium left angle":
      case "trapezium right angle":
      case "trapezium angle": {
        const a = Number(v);
        if (Number.isFinite(a) && a > 0 && a < 180) {
          if (k !== "trapezium right angle") st.trapeziumLeft = a;
          if (k !== "trapezium left angle") st.trapeziumRight = a;
        }
        break;
      }
      case "minimum height":
        st.minHeight = lenPt(v) ?? st.minHeight;
        break;
      case "minimum size": {
        const l = lenPt(v);
        if (l !== null) st.minWidth = st.minHeight = l;
        break;
      }
      case "text width":
        st.textWidth = lenPt(v) ?? undefined;
        break;
      case "align":
        if (v === "left" || v === "center" || v === "right") st.align = v;
        else if (v === "flush left") st.align = "left";
        else if (v === "flush right") st.align = "right";
        else if (v === "flush center") st.align = "center";
        break;
      case "anchor":
        st.anchor = v;
        break;
      case "xshift":
        st.shiftX += lenPt(v) ?? 0;
        break;
      case "yshift":
        st.shiftY += lenPt(v) ?? 0;
        break;
      case "rotate":
        st.rotate = evalExpr(stripBraces(v))?.value ?? 0;
        break;
      case "node distance": {
        const parts = v.split(/\s+and\s+/).map((p) => lenPt(p, "cm"));
        if (parts[0] !== null && parts[0] !== undefined) st.nodeDistance = [parts[0], parts[1] ?? parts[0]];
        break;
      }
      case "label":
      case "pin":
        st.labels.push(v);
        break;
      case ">": {
        const t = parseTip(v);
        if (t) st.defaultTip = t;
        break;
      }
      case "nodes":
        st.nodesOptions.push(...parseNested(v));
        break;
      case "x":
        st.transform.xUnit = lenPt(v, "cm") ?? st.transform.xUnit;
        break;
      case "y":
        st.transform.yUnit = lenPt(v, "cm") ?? st.transform.yUnit;
        break;
      case "scale":
        st.transform.scale *= Number(v) || 1;
        break;
      case "dash pattern": {
        const nums = [...v.matchAll(/(on|off)\s+([\d.]+\w*)/g)].map((m) => lenPt(m[2]) ?? 1);
        if (nums.length) st.dash = nums;
        break;
      }
      default:
        if (DIR_WORDS.has(k)) {
          // `above=2pt` (no `of`): anchor opposite + shift
          st.placeDir = k;
          const l = lenPt(v.split(/\s+and\s+/)[0], "cm");
          if (l !== null && !/\bof\b/.test(v)) {
            if (k.includes("above")) st.shiftY += l;
            if (k.includes("below")) st.shiftY -= l;
            if (k.includes("left")) st.shiftX -= l;
            if (k.includes("right")) st.shiftX += l;
          }
        }
    }
  }
  return st;
}

/** Parses `{draw, fill=red}` text into entries (for `nodes={...}`). */
export function parseNested(v: string): OptionEntry[] {
  const inner = stripBraces(v);
  const out: OptionEntry[] = [];
  let depth = 0;
  let start = 0;
  const push = (s: string) => {
    const t = s.trim();
    if (!t) return;
    const eq = topLevelEq(t);
    out.push(eq < 0 ? { key: t } : { key: t.slice(0, eq).trim(), value: t.slice(eq + 1).trim() });
  };
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") depth--;
    else if (c === "," && depth === 0) {
      push(inner.slice(start, i));
      start = i + 1;
    }
  }
  push(inner.slice(start));
  return out;
}

function topLevelEq(t: string): number {
  let d = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "{" || t[i] === "[") d++;
    else if (t[i] === "}" || t[i] === "]") d--;
    else if (t[i] === "=" && d === 0) return i;
  }
  return -1;
}

/** Keys from enclosing *paths* that nodes inherit (colour and font, not actions). */
const NODE_INHERIT_FROM_PATH = new Set(["color", "text", "font", "node font", "opacity", "text opacity"]);

export function inheritedFor(target: "node" | "path", inherited: Inherited[], env: StyleEnv): { opts: OptionEntry[]; level: Inherited["level"] }[] {
  const res: { opts: OptionEntry[]; level: Inherited["level"] }[] = [];
  for (const h of inherited) {
    let opts = expand(h.options, env);
    if (target === "node" && h.level === "path") {
      const nodesOpts = opts.filter((o) => o.key === "nodes").flatMap((o) => parseNested(o.value ?? ""));
      opts = [
        ...opts.filter((o) => NODE_INHERIT_FROM_PATH.has(o.key) || (o.value === undefined && isColorKey(o.key, env))),
        ...expand(nodesOpts, env),
      ];
    }
    res.push({ opts, level: h.level });
  }
  return res;
}

/** A bare option key that is a colour: a name (`red`) or an xcolor expression (`blue!30`). */
export function isColorKey(k: string, env: StyleEnv): boolean {
  return isColorName(k, env.colors) || (k.includes("!") && colorToCss(k, env.colors) !== null);
}
