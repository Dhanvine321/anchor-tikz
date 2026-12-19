import type { ParsedDoc } from "../document";
import type { IRNode } from "../ir";

/**
 * What a node's styles set for one of `keys` (the last one wins, styles used
 * inside styles included), and which of the node's own styles it comes from.
 * The Properties panel shows it where the node sets nothing itself, so a node
 * styled yellow reads "yellow (from box)" instead of an empty Fill.
 */
export function fromStyles(doc: ParsedDoc, n: IRNode, keys: string[]): { key: string; value: string; style: string } | undefined {
  let found: { key: string; value: string; style: string } | undefined;
  const seen = new Set<string>();
  const walk = (name: string, top: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const def of doc.diagram.styles.filter((s) => s.name === name)) {
      for (const o of def.options) {
        if (keys.includes(o.key)) found = { key: o.key, value: o.value ?? "", style: top };
        else if (doc.diagram.styles.some((s) => s.name === o.key)) walk(o.key, top);
      }
    }
  };
  for (const r of n.styleRefs) walk(r, r);
  return found;
}

/**
 * How many objects use a style: directly, or through another style that
 * includes it (`box/.style={base, fill=yellow}` uses `base`).
 */
export function styleUsage(doc: ParsedDoc, name: string): { total: number; via: string[] } {
  // Styles that include `name`, directly or through others.
  const via = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of doc.diagram.styles) {
      if (s.name === name || via.has(s.name)) continue;
      if (s.options.some((o) => o.key === name || via.has(o.key))) {
        via.add(s.name);
        grew = true;
      }
    }
  }
  const names = new Set([name, ...via]);
  const total = doc.diagram.items.filter((i) => "styleRefs" in i && i.styleRefs.some((r) => names.has(r))).length;
  const used = [...via].filter((v) => doc.diagram.items.some((i) => "styleRefs" in i && i.styleRefs.includes(v)));
  return { total, via: used };
}
