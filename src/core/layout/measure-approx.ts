/**
 * Deterministic text measurer based on Computer Modern (cmr10) metrics.
 * Used in tests, the AI pipeline's checks, and as a fallback before fonts
 * load. The browser uses a KaTeX-based measurer (editor/measure.ts) instead.
 */
import type { TextMeasurer, TextMetrics } from "./scene";

const DESC = /[gjpqy(),;[\]_]/;

/** cmr10 advance widths in em (from the TFM), letters, digits and common punctuation. */
const CMR10: Record<string, number> = {
  A: 0.75, B: 0.708, C: 0.722, D: 0.764, E: 0.681, F: 0.653, G: 0.785, H: 0.75, I: 0.361, J: 0.514, K: 0.778, L: 0.625, M: 0.917,
  N: 0.75, O: 0.778, P: 0.681, Q: 0.778, R: 0.736, S: 0.556, T: 0.722, U: 0.75, V: 0.75, W: 1.028, X: 0.75, Y: 0.75, Z: 0.611,
  a: 0.5, b: 0.556, c: 0.444, d: 0.556, e: 0.444, f: 0.306, g: 0.5, h: 0.556, i: 0.278, j: 0.306, k: 0.528, l: 0.278, m: 0.833,
  n: 0.556, o: 0.5, p: 0.556, q: 0.528, r: 0.392, s: 0.394, t: 0.389, u: 0.556, v: 0.528, w: 0.722, x: 0.528, y: 0.528, z: 0.444,
  " ": 0.333, ".": 0.278, ",": 0.278, ":": 0.278, ";": 0.278, "!": 0.278, "?": 0.472, "'": 0.278, "(": 0.389, ")": 0.389,
  "[": 0.278, "]": 0.278, "-": 0.333, "+": 0.778, "=": 0.778, "/": 0.5, "|": 0.278, "@": 0.778,
};

function charWidth(c: string): number {
  if (c in CMR10) return CMR10[c];
  if (/[0-9]/.test(c)) return 0.5;
  return 0.5;
}

/** Strips TeX markup to approximate what's visible. */
export function visibleText(tex: string): string {
  return tex
    .replace(/\\(textbf|textit|emph|mathrm|mathbf|mathit|text|operatorname|mathcal|mathbb)\s*\{([^}]*)\}/g, "$2")
    .replace(/\\(frac)\{([^}]*)\}\{([^}]*)\}/g, "$2")
    .replace(/\\(alpha|beta|gamma|delta|sigma|theta|lambda|mu|pi|phi|psi|omega|epsilon|eta|rho|tau|chi|xi|zeta|nu|kappa|times|cdot|ldots|dots|cdots|to|rightarrow|in|sum|prod|int|infty|partial|nabla)\b/g, "x")
    .replace(/\\[A-Za-z]+\*?/g, "")
    .replace(/[{}$^_]/g, "")
    .replace(/~/g, " ");
}

export const approxMeasurer: TextMeasurer = {
  measure(text, style): TextMetrics {
    const lines = text.split(/\\\\/);
    const em = style.fontSize;
    let width = 0;
    let anyDesc = false;
    let firstHeight = 0.683;
    lines.forEach((line, li) => {
      const vis = visibleText(line).trim();
      let w = 0;
      for (const c of vis) w += charWidth(c);
      if (style.bold) w *= 1.1;
      if (style.family === "mono") w = vis.length * 0.525;
      width = Math.max(width, w * em);
      if (DESC.test(vis) || /\\frac|_/.test(line)) anyDesc = true;
      if (li === 0) firstHeight = lineHeightOf(vis, line);
    });
    if (style.textWidth !== undefined) width = style.textWidth;
    const lineHeight = 1.2 * em;
    // TeX boxes use real glyph heights: "w" is x-height (0.431em), "A" cap height.
    const height = firstHeight * em + (lines.length - 1) * lineHeight;
    const depth = anyDesc ? 0.194 * em : 0;
    return { width, height, depth };
  },
};

/** Height (em) of a line, from the tallest glyph class present (cmr10 metrics). */
function lineHeightOf(vis: string, raw: string): number {
  if (/\\frac|\^|\\sum|\\int/.test(raw)) return 0.75;
  let h = 0;
  for (const c of vis) {
    if (/[0-9]/.test(c)) h = Math.max(h, 0.644);
    else if (/[bdfhkl]/.test(c)) h = Math.max(h, 0.694);
    else if (c === "t") h = Math.max(h, 0.615);
    else if (/[ij]/.test(c)) h = Math.max(h, 0.669);
    else if (/[a-z]/.test(c)) h = Math.max(h, 0.431);
    else if (c.trim()) h = Math.max(h, 0.683);
  }
  return h || 0.683;
}
