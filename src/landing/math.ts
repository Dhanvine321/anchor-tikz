import katex from "katex";

/**
 * Render TeX to HTML at build time (server components only). The landing page therefore
 * ships KaTeX's CSS and fonts but none of its JavaScript. `trust: false` means commands
 * like \href or \htmlClass are refused, which is the same policy the editor uses for labels.
 */
export function tex(src: string, displayMode = false): string {
  return katex.renderToString(src, { throwOnError: false, trust: false, displayMode, strict: "ignore" });
}

/** Render a node label written TikZ-style: text with optional $…$ math segments. */
export function texLabel(label: string): string {
  if (!label.includes("$")) return tex(String.raw`\text{${label}}`);
  const inner = label.replace(/\$([^$]*)\$/g, "$1");
  return tex(inner);
}
