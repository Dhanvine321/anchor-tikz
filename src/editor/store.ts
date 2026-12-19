/**
 * Editor state (Zustand). The document is the *source string*; everything else
 * (syntax tree, IR, Scene) is derived by `buildDoc`. `dispatch` is the only way
 * the document changes, from the canvas, the code pane, or commands alike, so
 * undo/redo naturally covers both (ARCHITECTURE §9).
 */
"use client";
import { create } from "zustand";
import { applyEdits, buildDoc, diffStrings, mapPos, type ParsedDoc, type TextEdit } from "@/core/document";
import type { Id } from "@/core/ir";
import type { OpResult } from "@/core/ops/edit";
import { katexMeasurer } from "./measure";

export type Tool = "select" | "node" | "rect" | "circle" | "edge" | "line" | "bezier" | "pan";
export type Origin = "canvas" | "code" | "command" | "load";

interface Snapshot {
  source: string;
  selection: Id[];
}

export interface Change {
  edits: TextEdit[];
  origin: Origin;
  seq: number;
  /** Source the edits apply to. */
  before: string;
}

export interface Hint {
  id: Id;
  target: Id;
  label: string;
  /** "reanchor": the node is already relative; Yes re-places it relative to `target`. */
  kind?: "reanchor";
  /** Identifies the suggestion so a dismissed one isn't offered again. */
  key?: string;
}

export interface EditorState {
  source: string;
  doc: ParsedDoc;
  selection: Id[];
  past: Snapshot[];
  future: Snapshot[];
  tx: { tag: string; time: number } | null;
  lastChange: Change | null;
  tool: Tool;
  snap: boolean;
  view: { zoom: number; panX: number; panY: number };
  projectId: string;
  projectName: string;
  toast: { msg: string; kind: "info" | "error"; seq: number } | null;
  editingLabel: Id | null;
  hint: Hint | null;
  cursor: { x: number; y: number } | null;
  pictureIndex: number;
  dialog: null | "templates" | "export" | "settings" | "ai" | "mlp" | "import" | "shortcuts" | "projects";

  load(source: string, opts?: { name?: string; id?: string; keepHistory?: boolean; pictureIndex?: number }): void;
  dispatch(edits: TextEdit[], meta: { origin: Origin; tx?: string; select?: Id[] | ((doc: ParsedDoc) => Id[]) }): void;
  /** Applies edits computed against `base` (used by drags: always from the drag-start source). */
  dispatchFrom(base: string, edits: TextEdit[], meta: { origin: Origin; tx: string }): void;
  run(result: OpResult, meta?: { tx?: string; select?: Id[] | ((doc: ParsedDoc) => Id[]); ok?: string }): boolean;
  undo(): void;
  redo(): void;
  select(ids: Id[], mode?: "replace" | "add" | "toggle"): void;
  setTool(t: Tool): void;
  setView(v: Partial<EditorState["view"]>): void;
  notify(msg: string, kind?: "info" | "error"): void;
  set(p: Partial<EditorState>): void;
  rebuild(): void;
}

const HISTORY_LIMIT = 300;
let seq = 0;

function build(source: string, pictureIndex = 0): ParsedDoc {
  return buildDoc(source, katexMeasurer, pictureIndex);
}

/** Keeps selection stable across reparses (ids of unnamed items include offsets). */
function remapSelection(sel: Id[], edits: TextEdit[], next: ParsedDoc): Id[] {
  const out: Id[] = [];
  for (const id of sel) {
    if (next.byId.has(id)) {
      out.push(id);
      continue;
    }
    const m = /^(.*)@(\d+)(#\d+)?$/.exec(id);
    if (m) {
      const mapped = `${m[1]}@${mapPos(Number(m[2]), edits, 1)}${m[3] ?? ""}`;
      if (next.byId.has(mapped)) out.push(mapped);
    }
  }
  return out;
}

export const useEditor = create<EditorState>((set, get) => ({
  source: "",
  doc: build(""),
  selection: [],
  past: [],
  future: [],
  tx: null,
  lastChange: null,
  tool: "select",
  snap: true,
  view: { zoom: 1.6, panX: 400, panY: 300 },
  projectId: "",
  projectName: "Untitled diagram",
  toast: null,
  editingLabel: null,
  hint: null,
  cursor: null,
  pictureIndex: 0,
  dialog: null,

  load(source, opts = {}) {
    const prev = get();
    const doc = build(source, opts.pictureIndex ?? 0);
    set({
      source,
      doc,
      selection: [],
      past: opts.keepHistory ? [...prev.past, { source: prev.source, selection: prev.selection }].slice(-HISTORY_LIMIT) : [],
      future: [],
      tx: null,
      pictureIndex: opts.pictureIndex ?? 0,
      lastChange: { edits: diffStrings(prev.source, source), origin: "load", seq: ++seq, before: prev.source },
      projectName: opts.name ?? prev.projectName,
      projectId: opts.id ?? prev.projectId,
      hint: null,
      editingLabel: null,
    });
  },

  dispatch(edits, meta) {
    if (!edits.length) return;
    const s = get();
    let next: string;
    try {
      next = applyEdits(s.source, edits);
    } catch {
      s.notify("That edit couldn't be applied.", "error");
      return;
    }
    if (next === s.source) return;
    const doc = build(next, s.pictureIndex);
    const now = Date.now();
    const coalesce = meta.tx && s.tx && s.tx.tag === meta.tx && now - s.tx.time < (meta.tx === "typing" ? 800 : 60_000);
    const past = coalesce ? s.past : [...s.past, { source: s.source, selection: s.selection }].slice(-HISTORY_LIMIT);
    const selection = meta.select ? (typeof meta.select === "function" ? meta.select(doc) : meta.select) : remapSelection(s.selection, edits, doc);
    set({
      source: next,
      doc,
      past,
      future: [],
      tx: meta.tx ? { tag: meta.tx, time: now } : null,
      selection: selection.filter((id) => doc.byId.has(id)),
      lastChange: { edits, origin: meta.origin, seq: ++seq, before: s.source },
    });
  },

  dispatchFrom(base, edits, meta) {
    const s = get();
    const next = edits.length ? applyEdits(base, edits) : base;
    if (next === s.source) return;
    const doc = build(next, s.pictureIndex);
    const now = Date.now();
    const continuing = s.tx && s.tx.tag === meta.tx;
    const past = continuing ? s.past : [...s.past, { source: s.source, selection: s.selection }].slice(-HISTORY_LIMIT);
    const change = diffStrings(s.source, next);
    set({
      source: next,
      doc,
      past,
      future: [],
      tx: { tag: meta.tx, time: now },
      selection: remapSelection(s.selection, change, doc).filter((id) => doc.byId.has(id)),
      lastChange: { edits: change, origin: meta.origin, seq: ++seq, before: s.source },
    });
  },

  run(result, meta = {}) {
    if (!Array.isArray(result)) {
      get().notify(result.error, "error");
      return false;
    }
    if (!result.length) return false;
    get().dispatch(result, { origin: "command", tx: meta.tx, select: meta.select });
    if (meta.ok) get().notify(meta.ok);
    return true;
  },

  undo() {
    const s = get();
    const prev = s.past[s.past.length - 1];
    if (!prev) return;
    const doc = build(prev.source, s.pictureIndex);
    set({
      source: prev.source,
      doc,
      past: s.past.slice(0, -1),
      future: [{ source: s.source, selection: s.selection }, ...s.future],
      selection: prev.selection.filter((id) => doc.byId.has(id)),
      tx: null,
      lastChange: { edits: diffStrings(s.source, prev.source), origin: "command", seq: ++seq, before: s.source },
    });
  },

  redo() {
    const s = get();
    const next = s.future[0];
    if (!next) return;
    const doc = build(next.source, s.pictureIndex);
    set({
      source: next.source,
      doc,
      past: [...s.past, { source: s.source, selection: s.selection }],
      future: s.future.slice(1),
      selection: next.selection.filter((id) => doc.byId.has(id)),
      tx: null,
      lastChange: { edits: diffStrings(s.source, next.source), origin: "command", seq: ++seq, before: s.source },
    });
  },

  select(ids, mode = "replace") {
    const s = get();
    let sel: Id[];
    if (mode === "replace") sel = ids;
    else if (mode === "add") sel = [...new Set([...s.selection, ...ids])];
    else {
      const cur = new Set(s.selection);
      for (const id of ids) {
        if (cur.has(id)) cur.delete(id);
        else cur.add(id);
      }
      sel = [...cur];
    }
    set({ selection: sel, hint: null });
  },

  setTool(tool) {
    set({ tool, hint: null });
  },
  setView(v) {
    set({ view: { ...get().view, ...v } });
  },
  notify(msg, kind = "info") {
    set({ toast: { msg, kind, seq: ++seq } });
  },
  set(p) {
    set(p);
  },
  rebuild() {
    const s = get();
    set({ doc: build(s.source, s.pictureIndex) });
  },
}));

export function selectedItems(s: EditorState) {
  return s.selection.map((id) => s.doc.byId.get(id)).filter((x) => !!x);
}
