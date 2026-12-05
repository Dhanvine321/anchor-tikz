/**
 * Deterministic text measurer based on rough Computer Modern metrics.
 * Used in tests and as a fallback before fonts load. The browser uses
 * a KaTeX-based measurer (editor/canvas/measure-katex.ts) instead.
 */
import type { TextMeasurer, TextMetrics } from "./scene";

const WIDE = /[MWmw@]/;
const NARROW = /[ilj.,;:!'|()[\]tf]/;
const UPPER = /[A-Z]/;
const DESC = /[gjpqy(),;[\]_]/;

function charWidth(c: string): number {
  if (c === " ") return 0.333;
  if (WIDE.test(c)) return 0.833;
  if (NARROW.test(c)) return 0.278;
  if (UPPER.test(c)) return 0.722;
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
    for (const line of lines) {
      const vis = visibleText(line).trim();
      let w = 0;
      for (const c of vis) w += charWidth(c);
      if (style.bold) w *= 1.1;
      if (style.family === "mono") w = vis.length * 0.525;
      width = Math.max(width, w * em);
      if (DESC.test(vis) || /\\frac|_/.test(line)) anyDesc = true;
    }
    if (style.textWidth !== undefined) width = style.textWidth;
    const lineHeight = 1.2 * em;
    const height = 0.683 * em + (lines.length - 1) * lineHeight;
    const depth = anyDesc ? 0.194 * em : 0;
    return { width, height, depth };
  },
};
