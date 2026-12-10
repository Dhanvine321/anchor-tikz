/**
 * Works out which \usetikzlibrary entries a picture needs, from the IR plus a
 * light scan of option keys. Only libraries actually used are emitted.
 */
import type { Diagram, OptionEntry } from "../ir";

const META_TIPS = /\b(Stealth|Latex|To|Triangle|Circle|Bar|Kite|Square|Rectangle|Straight Barb|Hooks|Bracket)\b/;
const GEOMETRIC = new Set(["diamond", "ellipse", "trapezium", "regular polygon", "star", "isosceles triangle", "kite", "dart", "semicircle", "cylinder"]);

export function requiredLibraries(d: Diagram, source: string): string[] {
  const libs = new Set<string>();
  const allOpts: OptionEntry[] = [...d.pictureOptions, ...d.globalOptions, ...d.styles.flatMap((s) => s.options)];
  for (const it of d.items) {
    if (it.type === "node") {
      allOpts.push(...it.options);
      if (it.placement.kind === "relative") libs.add("positioning");
    } else if (it.type === "edge") allOpts.push(...it.options, ...it.connOptions);
    else if (it.type === "path") allOpts.push(...it.options);
  }
  for (const o of allOpts) {
    const k = o.key;
    const v = o.value ?? "";
    if (META_TIPS.test(k) || (k === ">" && META_TIPS.test(v))) libs.add("arrows.meta");
    if (GEOMETRIC.has(k) || (k === "shape" && GEOMETRIC.has(v))) libs.add("shapes.geometric");
    if (k === "fit") libs.add("fit");
    if (/^(above|below|left|right)( (left|right))?$/.test(k) && /\bof\b/.test(v)) libs.add("positioning");
    if (k === "on grid" || k === "node distance") {
      /* positioning keys but harmless without the library */
    }
    if (k === "pattern") libs.add("patterns");
    if (k === "shadow" || k === "drop shadow") libs.add("shadows");
    if (k === "matrix" || k === "matrix of nodes") libs.add("matrix");
    if (k === "quotes" || /^"/.test(k)) libs.add("quotes");
  }
  if (/\(\s*\$/.test(source) || /\$\s*\)/.test(source)) libs.add("calc");
  if (/\\begin\{pgfonlayer\}|on background layer/.test(source)) libs.add("backgrounds");
  if (/\bfit\s*=/.test(source)) libs.add("fit");
  if (/\bdecorat(e|ion)\b/.test(source)) {
    // snake, zigzag & co. live in pathmorphing; brace & co. in pathreplacing.
    const morph = /\b(snake|zigzag|coil|bumps|saw|random steps|bent)\b/.test(source);
    const replace = /\b(brace|border|waves|expanding waves|ticks)\b/.test(source);
    if (morph) libs.add("decorations.pathmorphing");
    if (replace || !morph) libs.add("decorations.pathreplacing");
  }
  return [...libs].sort();
}

export function preambleLines(d: Diagram, source: string): string[] {
  const libs = requiredLibraries(d, source);
  return ["\\usepackage{tikz}", ...(libs.length ? [`\\usetikzlibrary{${libs.join(", ")}}`] : [])];
}

export function standaloneDocument(d: Diagram, source: string, pictureText: string): string {
  return ["\\documentclass[tikz, border=4pt]{standalone}", ...preambleLines(d, source).filter((l) => !l.startsWith("\\usepackage{tikz}")), "\\usepackage{amsmath}", "\\begin{document}", pictureText.trimEnd(), "\\end{document}", ""].join("\n");
}
