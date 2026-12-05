"use client";
/**
 * Code pane (CodeMirror 6). CodeMirror keeps its own state for responsiveness;
 * the store is synced both ways:
 *  - CM edits  → TextEdit[] → store.dispatch(origin "code")
 *  - store edits from elsewhere → CM transaction annotated `fromStore`
 *    (ignored by our listener, which breaks the feedback loop).
 */
import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { linter, lintGutter, setDiagnostics, type Diagnostic as CMDiagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Annotation, EditorState, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, highlightActiveLine, keymap, lineNumbers, type DecorationSet } from "@codemirror/view";
import type { Range } from "@/core/tikz/syntax";
import type { Id, Item } from "@/core/ir";
import type { ParsedDoc } from "@/core/document";
import { useEditor } from "../store";
import { tikzHighlight, tikzLanguage } from "./tikz-lang";

const fromStore = Annotation.define<boolean>();

/* decorations: selection highlight, raw (opaque) blocks, change flash */
const setMarks = StateEffect.define<{ sel: Range[]; raw: Range[] }>();
const addFlash = StateEffect.define<Range[]>();
const clearFlash = StateEffect.define<null>();

function rangesToDeco(ranges: Range[], cls: string, len: number): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const sorted = [...ranges].filter((r) => r.from < r.to && r.to <= len).sort((a, b) => a.from - b.from || a.to - b.to);
  let last = -1;
  for (const r of sorted) {
    if (r.from < last) continue;
    b.add(r.from, r.to, Decoration.mark({ class: cls }));
    last = r.to;
  }
  return b.finish();
}

const marksField = StateField.define<{ sel: DecorationSet; raw: DecorationSet; flash: DecorationSet }>({
  create: () => ({ sel: Decoration.none, raw: Decoration.none, flash: Decoration.none }),
  update(v, tr) {
    let { sel, raw, flash } = v;
    sel = sel.map(tr.changes);
    raw = raw.map(tr.changes);
    flash = flash.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setMarks)) {
        sel = rangesToDeco(e.value.sel, "cm-anchor-sel", tr.state.doc.length);
        raw = rangesToDeco(e.value.raw, "cm-anchor-raw", tr.state.doc.length);
      } else if (e.is(addFlash)) flash = rangesToDeco(e.value, "cm-anchor-flash", tr.state.doc.length);
      else if (e.is(clearFlash)) flash = Decoration.none;
    }
    return { sel, raw, flash };
  },
  provide: (f) => [EditorView.decorations.from(f, (v) => v.raw), EditorView.decorations.from(f, (v) => v.sel), EditorView.decorations.from(f, (v) => v.flash)],
});

export function itemRange(it: Item): Range {
  if (it.type === "node") return it.src.standalone || it.readonly ? it.src.stmt : it.src.spec;
  if (it.type === "edge") return it.src.sole || it.readonly ? it.src.stmt : it.src.conn;
  return it.src.stmt;
}

function itemAt(doc: ParsedDoc, pos: number): Id | null {
  let best: { id: Id; size: number } | null = null;
  for (const it of doc.diagram.items) {
    const r = itemRange(it);
    if (pos >= r.from && pos <= r.to) {
      const size = r.to - r.from;
      if (!best || size < best.size) best = { id: it.id, size };
    }
  }
  return best?.id ?? null;
}

function toCMDiagnostics(doc: ParsedDoc, len: number): CMDiagnostic[] {
  return doc.diagram.diagnostics
    .filter((d) => d.from <= len)
    .map((d) => ({ from: d.from, to: Math.min(Math.max(d.to, d.from), len), severity: d.severity, message: d.message }));
}

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "12.5px", backgroundColor: "var(--code-bg)", color: "var(--ink)" },
  ".cm-content": { fontFamily: "var(--font-geist-mono), ui-monospace, monospace", padding: "10px 0", caretColor: "var(--accent)" },
  ".cm-gutters": { backgroundColor: "var(--code-bg)", color: "var(--muted)", border: "none", borderRight: "1px solid var(--rule)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--ink) 3%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
  "&.cm-focused": { outline: "none" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--accent-soft) !important" },
  ".cm-anchor-sel": { backgroundColor: "color-mix(in srgb, var(--accent) 13%, transparent)", borderRadius: "2px" },
  ".cm-anchor-raw": { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--muted) 10%, transparent) 6px 7px)", borderBottom: "1px dashed var(--muted)" },
  ".cm-anchor-flash": { backgroundColor: "var(--accent)", color: "var(--on-accent)", borderRadius: "2px", transition: "background-color .6s" },
  ".cm-tooltip": { backgroundColor: "var(--paper)", border: "1px solid var(--rule)", color: "var(--ink)" },
});

export function CodePane() {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const st = useEditor.getState();
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: st.source,
        extensions: [
          lineNumbers(),
          history(),
          highlightActiveLine(),
          bracketMatching(),
          indentOnInput(),
          highlightSelectionMatches(),
          lintGutter(),
          linter(null),
          tikzLanguage,
          tikzHighlight,
          marksField,
          theme,
          EditorView.lineWrapping,
          keymap.of([
            // Undo/redo go to the shared store history (canvas + code in one timeline).
            { key: "Mod-z", run: () => (useEditor.getState().undo(), true) },
            { key: "Mod-Shift-z", run: () => (useEditor.getState().redo(), true) },
            { key: "Mod-y", run: () => (useEditor.getState().redo(), true) },
            indentWithTab,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap.filter((k) => !/z|y/i.test(k.key ?? "")),
          ]),
          EditorView.updateListener.of((u) => {
            const s = useEditor.getState();
            if (u.docChanged && !u.transactions.some((t) => t.annotation(fromStore))) {
              const edits: { from: number; to: number; insert: string }[] = [];
              u.changes.iterChanges((fromA, toA, _fb, _tb, inserted) => edits.push({ from: fromA, to: toA, insert: inserted.toString() }));
              s.dispatch(edits, { origin: "code", tx: "typing" });
            }
            if (u.selectionSet && !u.docChanged && u.transactions.some((t) => t.isUserEvent("select"))) {
              const id = itemAt(s.doc, u.state.selection.main.head);
              if (id && !(s.selection.length === 1 && s.selection[0] === id)) s.select([id]);
              else if (!id && s.selection.length) s.select([]);
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    syncDecorations(view);
    return () => view.destroy();
  }, []);

  // Store → CodeMirror
  useEffect(() => {
    let flashTimer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useEditor.subscribe((s, prev) => {
      const view = viewRef.current;
      if (!view) return;
      if (s.lastChange && s.lastChange !== prev.lastChange && s.lastChange.origin !== "code") {
        const cur = view.state.doc.toString();
        if (cur !== s.source) {
          const edits = cur === s.lastChange.before ? s.lastChange.edits : [{ from: 0, to: cur.length, insert: s.source }];
          const sorted = [...edits].sort((a, b) => a.from - b.from);
          const tr = view.state.update({ changes: sorted, annotations: fromStore.of(true) });
          view.dispatch(tr);
          if (s.lastChange.origin === "canvas" || s.lastChange.origin === "command") {
            const flashes = sorted
              .filter((e) => e.insert.length > 0 && e.insert.length < 400)
              .map((e) => {
                const from = tr.changes.mapPos(e.from, -1);
                return { from, to: from + e.insert.length };
              });
            view.dispatch({ effects: addFlash.of(flashes), annotations: fromStore.of(true) });
            clearTimeout(flashTimer);
            flashTimer = setTimeout(() => view.dispatch({ effects: clearFlash.of(null), annotations: fromStore.of(true) }), 900);
            if (flashes[0]) view.dispatch({ effects: EditorView.scrollIntoView(flashes[0].from, { y: "nearest" }), annotations: fromStore.of(true) });
          }
        }
      }
      if (s.doc !== prev.doc || s.selection !== prev.selection) {
        syncDecorations(view);
        if (s.selection !== prev.selection && s.selection.length && !view.hasFocus) {
          const it = s.doc.byId.get(s.selection[0]);
          if (it) view.dispatch({ effects: EditorView.scrollIntoView(itemRange(it).from, { y: "nearest" }), annotations: fromStore.of(true) });
        }
      }
    });
    return () => {
      unsub();
      clearTimeout(flashTimer);
    };
  }, []);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" data-testid="code-pane" />;
}

function syncDecorations(view: EditorView) {
  const s = useEditor.getState();
  const len = view.state.doc.length;
  if (view.state.doc.toString() !== s.source) return;
  const sel = s.selection.map((id) => s.doc.byId.get(id)).filter((x): x is Item => !!x).map(itemRange);
  const raw = s.doc.diagram.items.filter((i) => i.type === "opaque").map((i) => i.src.stmt);
  for (const f of s.doc.diagram.foreachs) raw.push(f.src.stmt);
  view.dispatch({ effects: setMarks.of({ sel, raw }), annotations: fromStore.of(true) });
  view.dispatch(setDiagnostics(view.state, toCMDiagnostics(s.doc, len)));
}
