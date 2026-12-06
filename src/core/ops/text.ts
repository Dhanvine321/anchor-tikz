/**
 * Text-level helpers shared by ops: inserting statements in house style,
 * deleting whole lines cleanly, and editing option lists in place.
 */
import type { ParsedDoc, TextEdit } from "../document";
import { minimalEdit } from "../document";
import type { IRNode, Item } from "../ir";
import type { OptionsSyntax, Range } from "../tikz/syntax";

export const INDENT = "  ";

export function lineStart(src: string, pos: number): number {
  return src.lastIndexOf("\n", pos - 1) + 1;
}

export function lineEnd(src: string, pos: number): number {
  const i = src.indexOf("\n", pos);
  return i < 0 ? src.length : i;
}

export function indentAt(src: string, pos: number): string {
  const ls = lineStart(src, pos);
  return /^[ \t]*/.exec(src.slice(ls))![0];
}

/** Deletes a statement; if it sits alone on its line(s), deletes the lines too. */
export function deleteStatement(src: string, r: Range): TextEdit {
  const ls = lineStart(src, r.from);
  const le = lineEnd(src, r.to);
  const before = src.slice(ls, r.from);
  const after = src.slice(r.to, le);
  if (/^[ \t]*$/.test(before) && /^[ \t]*(%.*)?$/.test(after) && !/%/.test(after)) {
    return { from: ls, to: Math.min(le + 1, src.length), insert: "" };
  }
  // Statement shares the line with something else: remove it plus one adjacent space.
  let to = r.to;
  if (src[to] === " ") to++;
  return { from: r.from, to, insert: "" };
}

type Where = "nodes" | "edges" | "end";

/**
 * Inserts a full statement line into the picture.
 * - "nodes": after the last top-level node statement (nodes are defined before use)
 * - "edges": after the last top-level edge/path statement, else at the end
 */
export function insertStatement(doc: ParsedDoc, text: string, where: Where): TextEdit {
  const src = doc.source;
  const d = doc.diagram;
  const top = d.items.filter((i) => !i.scope && !(i as { readonly?: string }).readonly);
  let anchor: Item | undefined;
  if (where === "nodes") anchor = [...top].reverse().find((i) => i.type === "node" && (i as IRNode).src.standalone);
  else if (where === "edges") anchor = [...top].reverse().find((i) => i.type === "edge" || i.type === "path" || (i.type === "node" && (i as IRNode).src.standalone));
  if (anchor) {
    const end = anchor.src.stmt.to;
    const le = lineEnd(src, end);
    const indent = indentAt(src, anchor.src.stmt.from);
    return { from: le, to: le, insert: `\n${indent}${text}` };
  }
  if (d.picture.form === "bare") {
    const pos = src.length;
    const sep = src.length && !src.endsWith("\n") ? "\n" : "";
    return { from: pos, to: pos, insert: `${sep}${text}\n` };
  }
  // Empty picture: insert before `\end{tikzpicture}`.
  const pos = d.picture.bodyEnd;
  const firstStmt = d.items[0]?.src.stmt.from;
  const indent = firstStmt !== undefined ? indentAt(src, firstStmt) : INDENT;
  const ls = lineStart(src, pos);
  if (ls === pos) return { from: pos, to: pos, insert: `${indent}${text}\n` };
  return { from: pos, to: pos, insert: `\n${indent}${text}\n` };
}

/** Formats an option entry. Values with commas/equals get braces. */
export function optionText(key: string, value?: string | null): string {
  if (value === undefined || value === null || value === "") return key;
  const needsBraces = /[,=]/.test(value) && !/^\{.*\}$/.test(value) && !/\bof\b/.test(value);
  return `${key}=${needsBraces ? `{${value}}` : value}`;
}

/**
 * Sets (value string), toggles on (true) or removes (null) an option key in a
 * `[...]` list. If the list doesn't exist, it is created at `createAt`.
 */
export function setOptionEdits(
  src: string,
  opts: OptionsSyntax | undefined,
  createAt: number,
  key: string,
  value: string | true | null,
  opts2: { removeKeys?: string[]; insertFirst?: boolean } = {},
): TextEdit[] {
  const removeKeys = new Set([key, ...(opts2.removeKeys ?? [])]);
  const newEntry = value === null ? null : value === true ? key : optionText(key, value);
  if (!opts) {
    if (!newEntry) return [];
    return [{ from: createAt, to: createAt, insert: `[${newEntry}]` }];
  }
  const entries = opts.entries;
  const existing = entries.find((e) => e.key === key);
  const edits: TextEdit[] = [];
  if (existing && newEntry) {
    edits.push(...minimalEdit(src, existing.from, existing.to, newEntry));
  }
  // Remove the other entries that conflict (e.g. other shape keys).
  const toRemove = entries.filter((e) => removeKeys.has(e.key) && !(existing && newEntry && e === existing));
  if (toRemove.length && !existing && newEntry) {
    // Swapping one key for another (`above` → `right=3mm`): replace in place.
    edits.push(...minimalEdit(src, toRemove[0].from, toRemove[0].to, newEntry));
    for (const e of toRemove.slice(1)) edits.push(removeEntry(src, opts, e));
    return edits;
  }
  if (toRemove.length) {
    const kept = entries.filter((e) => !toRemove.includes(e));
    if (kept.length === 0 && !(newEntry && !existing)) {
      // Removing everything: drop the whole `[...]`.
      return [{ from: opts.from, to: opts.to, insert: "" }];
    }
    for (const e of toRemove) edits.push(removeEntry(src, opts, e));
  }
  if (!existing && newEntry) {
    if (entries.length === 0) edits.push({ from: opts.inner.from, to: opts.inner.to, insert: newEntry });
    else if (opts2.insertFirst) edits.push({ from: entries[0].from, to: entries[0].from, insert: `${newEntry}, ` });
    else {
      const last = entries[entries.length - 1];
      edits.push({ from: last.to, to: last.to, insert: `, ${newEntry}` });
    }
  }
  return edits;
}

/** Removes one entry and its separating comma. */
export function removeEntry(src: string, opts: OptionsSyntax, e: Range): TextEdit {
  const idx = opts.entries.findIndex((x) => x.from === e.from);
  if (idx > 0) {
    // remove from end of previous entry
    const prev = opts.entries[idx - 1];
    return { from: prev.to, to: e.to, insert: "" };
  }
  const next = opts.entries[idx + 1];
  if (next) return { from: e.from, to: next.from, insert: "" };
  return { from: opts.inner.from, to: opts.inner.to, insert: "" };
}

/** Escapes a node name for use in RegExp. */
export function reEscape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Turns label text into a TikZ-friendly name: `Hidden $\sigma$` → `hidden`. */
export function slugName(text: string): string {
  const cleaned = text
    .replace(/\$([^$]*)\$/g, (_, m: string) => m.replace(/\\([A-Za-z]+)/g, "$1"))
    .replace(/\\[A-Za-z]+/g, " ")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!cleaned.length) return "";
  const first = cleaned[0].toLowerCase();
  const rest = cleaned.slice(1, 3).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
  const name = (first + rest.join("")).slice(0, 16);
  return /^[0-9]/.test(name) ? `n${name}` : name;
}

export function uniqueName(base: string, taken: Set<string>): string {
  const b = base || "node";
  if (!taken.has(b) && base) return b;
  for (let k = base ? 2 : 1; ; k++) if (!taken.has(`${b}${k}`)) return `${b}${k}`;
}
