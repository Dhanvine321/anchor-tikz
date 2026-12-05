/**
 * Lengths and pgfmath-lite expression evaluation.
 *
 * Everything inside the engine is measured in TeX points (pt). We keep the
 * user's *unit* alongside values so patches write `2.1cm` back to someone who
 * wrote `1.5cm`, and `21mm` to someone who wrote `15mm`.
 */

export const PT_PER: Record<string, number> = {
  pt: 1,
  cm: 28.45274,
  mm: 2.845274,
  in: 72.27,
  bp: 72.27 / 72,
  pc: 12,
  sp: 1 / 65536,
  em: 10, // at the default 10pt font
  ex: 4.30554,
};

export type Unit = "cm" | "mm" | "pt" | "in" | "em" | "ex" | "bp" | "";

export interface Length {
  /** Value in the given unit. */
  value: number;
  unit: Unit;
}

/** Unitless numbers in TikZ coordinates are multiples of the x/y vectors (1cm). */
export function toPt(l: Length): number {
  return l.value * (l.unit === "" ? PT_PER.cm : PT_PER[l.unit]);
}

export function fromPt(pt: number, unit: Unit): number {
  return pt / (unit === "" ? PT_PER.cm : PT_PER[unit]);
}

/** Formats a number with ≤ 2 decimals, trimming zeros: 1.50 → "1.5", -0 → "0". */
export function fmt(n: number, decimals = 2): string {
  const f = Number(n.toFixed(decimals));
  return Object.is(f, -0) ? "0" : String(f);
}

export function formatLength(valuePt: number, unit: Unit): string {
  return fmt(fromPt(valuePt, unit)) + unit;
}

/**
 * Parses a length like `1.5cm`, `-2`, `{1+2}`, `.5\textwidth` (unsupported → null).
 * Unitless values return unit ''.
 */
export function parseLength(text: string, vars?: Record<string, number>): Length | null {
  const t = stripBraces(text.trim());
  const m = /^(-?\s*(?:\d+\.?\d*|\.\d+))\s*(cm|mm|pt|in|em|ex|bp|pc|sp)?$/.exec(t);
  if (m) {
    const unit = (m[2] ?? "") as Unit;
    if (unit === ("pc" as Unit) || unit === ("sp" as Unit)) {
      return { value: Number(m[1].replace(/\s/g, "")) * PT_PER[m[2]], unit: "pt" };
    }
    return { value: Number(m[1].replace(/\s/g, "")), unit };
  }
  const v = evalExpr(t, vars);
  if (v === null) return null;
  return { value: v.value, unit: v.unit };
}

export function stripBraces(t: string): string {
  let s = t.trim();
  while (s.startsWith("{") && s.endsWith("}") && balancedInner(s)) s = s.slice(1, -1).trim();
  return s;
}

function balancedInner(s: string): boolean {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{") d++;
    else if (s[i] === "}") {
      d--;
      if (d === 0 && i < s.length - 1) return false;
    }
  }
  return d === 0;
}

/* ── pgfmath-lite ─────────────────────────────────────────────────────────── */

interface Val {
  value: number;
  unit: Unit;
}

const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: (d) => Math.sin((d * Math.PI) / 180),
  cos: (d) => Math.cos((d * Math.PI) / 180),
  tan: (d) => Math.tan((d * Math.PI) / 180),
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  int: Math.trunc,
  exp: Math.exp,
  ln: Math.log,
  max: Math.max,
  min: Math.min,
  mod: (a, b) => a % b,
  atan: (x) => (Math.atan(x) * 180) / Math.PI,
  atan2: (y, x) => (Math.atan2(y, x) * 180) / Math.PI,
  rad: (d) => (d * Math.PI) / 180,
  deg: (r) => (r * 180) / Math.PI,
};

/**
 * Evaluates a small pgfmath subset: numbers with units, + - * / ^, parentheses,
 * functions (degrees, as in pgfmath), `pi`, and `\var` substitution.
 * Returns null for anything it can't handle — the caller then treats the
 * construct as read-only rather than guessing.
 */
export function evalExpr(text: string, vars: Record<string, number> = {}): Val | null {
  const src = text.replace(/\\([A-Za-z]+)/g, (_, n: string) => (n in vars ? `(${vars[n]})` : n === "pi" ? "pi" : `\\${n}`));
  if (src.includes("\\")) return null;
  let i = 0;
  const peek = () => {
    while (src[i] === " ") i++;
    return src[i];
  };
  const unitOf = (): Unit => {
    const m = /^(cm|mm|pt|in|em|ex|bp)(?![A-Za-z])/.exec(src.slice(i));
    if (m) {
      i += m[0].length;
      return m[1] as Unit;
    }
    return "";
  };
  // Unit handling: values with units are converted to pt when they mix.
  const combine = (a: Val, b: Val, f: (x: number, y: number) => number, additive: boolean): Val => {
    if (!additive) {
      // product/quotient: unit comes from whichever side has one
      if (a.unit && b.unit) return { value: f(toPt(a), toPt(b)), unit: "pt" };
      return { value: f(a.value, b.value), unit: a.unit || b.unit };
    }
    if (a.unit === b.unit) return { value: f(a.value, b.value), unit: a.unit };
    return { value: f(toPt(a), toPt(b)), unit: "pt" };
  };
  function primary(): Val | null {
    const c = peek();
    if (c === "(" || c === "{") {
      i++;
      const v = expr();
      const close = peek();
      if (close !== ")" && close !== "}") return null;
      i++;
      return v;
    }
    if (c === "-") {
      i++;
      const v = factor();
      return v && { value: -v.value, unit: v.unit };
    }
    if (c === "+") {
      i++;
      return factor();
    }
    const num = /^(\d+\.?\d*|\.\d+)(e-?\d+)?/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return { value: Number(num[0]), unit: unitOf() };
    }
    const id = /^[A-Za-z]+/.exec(src.slice(i));
    if (id) {
      i += id[0].length;
      if (id[0] === "pi") return { value: Math.PI, unit: "" };
      if (id[0] === "e" && peek() !== "(") return { value: Math.E, unit: "" };
      const fn = FUNCS[id[0]];
      if (!fn || peek() !== "(") return null;
      i++;
      const args: number[] = [];
      for (;;) {
        const a = expr();
        if (!a) return null;
        args.push(a.value);
        const p = peek();
        if (p === ",") {
          i++;
          continue;
        }
        if (p === ")") {
          i++;
          break;
        }
        return null;
      }
      return { value: fn(...args), unit: "" };
    }
    return null;
  }
  function factor(): Val | null {
    let b = primary();
    while (b && peek() === "^") {
      i++;
      const e = primary();
      if (!e) return null;
      b = { value: Math.pow(b.value, e.value), unit: b.unit };
    }
    return b;
  }
  function term(): Val | null {
    let a = factor();
    while (a) {
      const c = peek();
      if (c !== "*" && c !== "/") break;
      i++;
      const b = factor();
      if (!b) return null;
      a = combine(a, b, c === "*" ? (x, y) => x * y : (x, y) => x / y, false);
    }
    return a;
  }
  function expr(): Val | null {
    let a = term();
    while (a) {
      const c = peek();
      if (c !== "+" && c !== "-") break;
      i++;
      const b = term();
      if (!b) return null;
      a = combine(a, b, c === "+" ? (x, y) => x + y : (x, y) => x - y, true);
    }
    return a;
  }
  const v = expr();
  if (!v || peek() !== undefined || !Number.isFinite(v.value)) return null;
  return v;
}
