/**
 * xcolor expression parsing: named colours, `blue!30` (tint with white),
 * `red!50!black` (mix), chains `a!30!b!60!c`, and `-red` (complement).
 */

export type RGB = [number, number, number]; // 0..1

const NAMED: Record<string, RGB> = {
  red: [1, 0, 0],
  green: [0, 1, 0],
  blue: [0, 0, 1],
  cyan: [0, 1, 1],
  magenta: [1, 0, 1],
  yellow: [1, 1, 0],
  black: [0, 0, 0],
  white: [1, 1, 1],
  gray: [0.5, 0.5, 0.5],
  darkgray: [0.25, 0.25, 0.25],
  lightgray: [0.75, 0.75, 0.75],
  brown: [0.75, 0.5, 0.25],
  lime: [0.75, 1, 0],
  olive: [0.5, 0.5, 0],
  orange: [1, 0.5, 0],
  pink: [1, 0.75, 0.75],
  purple: [0.75, 0, 0.25],
  teal: [0, 0.5, 0.5],
  violet: [0.5, 0, 0.5],
  // A few popular dvipsnames
  NavyBlue: [0.06, 0.46, 0.91],
  RoyalBlue: [0, 0.5, 1],
  MidnightBlue: [0, 0.44, 0.57],
  ForestGreen: [0, 0.88, 0],
  OliveGreen: [0, 0.6, 0],
  BrickRed: [0.72, 0, 0],
  Maroon: [0.68, 0, 0],
  Orange: [1, 0.39, 0.13],
  Dandelion: [1, 0.71, 0.16],
  Goldenrod: [1, 0.9, 0.16],
  Cerulean: [0.06, 0.89, 1],
  Emerald: [0, 1, 0.5],
  Plum: [0.5, 0, 1],
  Gray: [0.5, 0.5, 0.5],
};

export function isColorName(name: string, custom?: Record<string, RGB>): boolean {
  return name in NAMED || (custom ? name in custom : false);
}

export function parseColor(expr: string, custom?: Record<string, RGB>): RGB | null {
  let e = expr.trim().replace(/^\{|\}$/g, "").trim();
  if (!e) return null;
  let complement = false;
  if (e.startsWith("-")) {
    complement = true;
    e = e.slice(1);
  }
  const parts = e.split("!").map((p) => p.trim());
  const lookup = (n: string): RGB | null => custom?.[n] ?? NAMED[n] ?? null;
  let acc = lookup(parts[0]);
  if (!acc) return null;
  for (let k = 1; k < parts.length; k += 2) {
    const pct = Number(parts[k]);
    if (!Number.isFinite(pct)) return null;
    const other = k + 1 < parts.length ? lookup(parts[k + 1]) : NAMED.white;
    if (!other) return null;
    const p = Math.max(0, Math.min(100, pct)) / 100;
    acc = [0, 1, 2].map((c) => acc![c] * p + other[c] * (1 - p)) as RGB;
  }
  if (complement) acc = acc.map((c) => 1 - c) as RGB;
  return acc;
}

export function rgbToCss([r, g, b]: RGB): string {
  const h = (x: number) =>
    Math.round(Math.max(0, Math.min(1, x)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function colorToCss(expr: string, custom?: Record<string, RGB>): string | null {
  const c = parseColor(expr, custom);
  return c ? rgbToCss(c) : null;
}

/** Parses `\definecolor{name}{RGB|rgb|HTML}{...}` arguments. */
export function defineColor(model: string, spec: string): RGB | null {
  const nums = spec.split(",").map((x) => Number(x.trim()));
  if (model === "rgb" && nums.length === 3 && nums.every(Number.isFinite)) return nums as RGB;
  if (model === "RGB" && nums.length === 3 && nums.every(Number.isFinite)) return nums.map((n) => n / 255) as RGB;
  if (model === "HTML" && /^[0-9a-fA-F]{6}$/.test(spec.trim())) {
    const h = spec.trim();
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
  }
  if (model === "gray" && nums.length === 1) return [nums[0], nums[0], nums[0]];
  return null;
}
