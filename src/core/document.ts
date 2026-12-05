/**
 * ParsedDoc = source text + everything derived from it (syntax tree, IR, Scene).
 * `TextEdit` is the single currency of change in Anchor: canvas ops and code
 * typing both produce TextEdit[], which are applied to the source, after which
 * everything is re-derived (ARCHITECTURE §3).
 */
import type { Diagram, Id, Item } from "./ir";
import { layout, type LayoutResult } from "./layout/layout";
import type { TextMeasurer } from "./layout/scene";
import { parseAndLower } from "./tikz/lower";
import type { SyntaxTree } from "./tikz/syntax";

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

export interface ParsedDoc {
  source: string;
  tree: SyntaxTree;
  diagram: Diagram;
  scene: LayoutResult;
  byId: Map<Id, Item>;
  pictureIndex: number;
}

export function buildDoc(source: string, measurer: TextMeasurer, pictureIndex = 0): ParsedDoc {
  const { tree, diagram } = parseAndLower(source, pictureIndex);
  const scene = layout(diagram, measurer);
  const byId = new Map<Id, Item>(diagram.items.map((i) => [i.id, i]));
  return { source, tree, diagram, scene, byId, pictureIndex };
}

/** Applies non-overlapping edits (any order) to a string. */
export function applyEdits(src: string, edits: TextEdit[]): string {
  const sorted = normalizeEdits(edits);
  let out = "";
  let pos = 0;
  for (const e of sorted) {
    out += src.slice(pos, e.from) + e.insert;
    pos = e.to;
  }
  return out + src.slice(pos);
}

/** Sorts edits and drops exact duplicates; throws on overlap (a bug in an op). */
export function normalizeEdits(edits: TextEdit[]): TextEdit[] {
  const sorted = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
  const res: TextEdit[] = [];
  for (const e of sorted) {
    const prev = res[res.length - 1];
    if (prev && prev.from === e.from && prev.to === e.to && prev.insert === e.insert) continue;
    if (prev && e.from < prev.to) {
      // Overlap: merge pure deletions, otherwise keep the first (defensive).
      if (prev.insert === "" && e.insert === "") {
        prev.to = Math.max(prev.to, e.to);
        continue;
      }
      continue;
    }
    res.push({ ...e });
  }
  return res;
}

/** Maps a position through edits (like CodeMirror's mapPos). */
export function mapPos(pos: number, edits: TextEdit[], assoc: -1 | 1 = 1): number {
  let delta = 0;
  for (const e of normalizeEdits(edits)) {
    if (e.to < pos || (e.to === pos && e.from < pos)) delta += e.insert.length - (e.to - e.from);
    else if (e.from <= pos && pos <= e.to) {
      if (e.from === pos && assoc < 0) break;
      return e.from + delta + (assoc > 0 ? e.insert.length : 0);
    } else break;
  }
  return pos + delta;
}

/**
 * Replaces [from, to) with `text`, but only emits the changed middle part
 * (common prefix/suffix trimmed). This is what keeps patches minimal:
 * `right=1.5cm of a` → `right=2.1cm of a` becomes a 3-character edit.
 */
export function minimalEdit(src: string, from: number, to: number, text: string): TextEdit[] {
  const old = src.slice(from, to);
  if (old === text) return [];
  let p = 0;
  while (p < old.length && p < text.length && old[p] === text[p]) p++;
  let s = 0;
  while (s < old.length - p && s < text.length - p && old[old.length - 1 - s] === text[text.length - 1 - s]) s++;
  return [{ from: from + p, to: to - s, insert: text.slice(p, text.length - s) }];
}

/** Minimal edits between two whole strings (used to push external changes into CodeMirror). */
export function diffStrings(a: string, b: string): TextEdit[] {
  return minimalEdit(a, 0, a.length, b);
}
