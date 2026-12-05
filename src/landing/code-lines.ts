import { highlightTikz, type TokKind } from "./highlight";

export interface Seg {
  text: string;
  kind: TokKind;
  mark: boolean;
}

/**
 * Split highlighted code into lines of segments, additionally cutting segments at the
 * boundaries of `range` so the characters inside it can be wrapped in a <mark>.
 */
export function codeLines(code: string, range: [number, number] | null = null): Seg[][] {
  const lines: Seg[][] = [[]];
  const cuts = range ? [range[0], range[1]] : [];
  for (const tok of highlightTikz(code)) {
    const end = tok.start + tok.text.length;
    const points = [tok.start, ...cuts.filter((c) => c > tok.start && c < end), end];
    for (let p = 0; p < points.length - 1; p++) {
      const a = points[p];
      const b = points[p + 1];
      const mark = !!range && a >= range[0] && b <= range[1] && range[1] > range[0];
      const parts = code.slice(a, b).split("\n");
      parts.forEach((part, k) => {
        if (k > 0) lines.push([]);
        if (part) lines[lines.length - 1].push({ text: part, kind: tok.kind, mark });
      });
    }
  }
  return lines;
}
